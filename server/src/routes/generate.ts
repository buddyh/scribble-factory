import { Buffer } from 'node:buffer';

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import type { ActivityLog, ProviderCall } from '../activity.ts';
import type { AppConfig } from '../config.ts';
import { GenerationGuard, GuardRejection } from '../guard.ts';
import { coerceDetail, coerceOrientation, coerceStyle } from '../options.ts';
import { buildColoringPagePrompt, EmptySubjectError } from '../prompt.ts';
import { imageProviders, isImageProviderId, resolveModel } from '../providers/index.ts';
import { ProviderError } from '../providers/types.ts';
import type { PageStore } from '../storage.ts';

interface GenerateBody {
  subject?: unknown;
  provider?: unknown;
  model?: unknown;
  detail?: unknown;
  style?: unknown;
  orientation?: unknown;
}

export function registerGenerateRoute(
  app: FastifyInstance,
  config: AppConfig,
  store: PageStore,
  guard: GenerationGuard,
  activity: ActivityLog,
): void {
  app.get('/api/usage', () => guard.stats());

  app.post(
    '/api/generate',
    async (request: FastifyRequest<{ Body: GenerateBody }>, reply: FastifyReply) => {
      const body = request.body ?? {};

      if (!isImageProviderId(body.provider)) {
        return reply.code(400).send({ error: 'Pick a drawing service first.' });
      }
      const provider = imageProviders[body.provider];

      const apiKey = config.keys[provider.id];
      if (!apiKey) {
        return reply.code(400).send({
          error: `${provider.label} has no API key. Set ${provider.envVar} in your .env and restart.`,
        });
      }

      if (typeof body.subject !== 'string') {
        return reply.code(400).send({ error: 'Tell me what to draw first.' });
      }

      const detail = coerceDetail(body.detail);
      const style = coerceStyle(body.style);
      const orientation = coerceOrientation(body.orientation);
      const model = resolveModel(provider, body.model);

      let prompt: string;
      let subject: string;
      try {
        subject = body.subject.replace(/\s+/g, ' ').trim();
        prompt = buildColoringPagePrompt({
          subject,
          detail,
          style,
          orientation,
          unfilteredDetail: config.allowUnfilteredDetail,
        });
      } catch (error) {
        if (error instanceof EmptySubjectError) {
          return reply.code(400).send({ error: error.message });
        }
        throw error;
      }

      // Claim a spend slot only once the request is known-good, so a malformed
      // body never counts against the daily budget.
      let release: () => void;
      try {
        release = guard.acquire();
      } catch (error) {
        if (error instanceof GuardRejection) {
          return reply
            .code(error.statusCode)
            .header('Retry-After', String(error.retryAfterSeconds))
            .send({ error: error.message, retryAfterSeconds: error.retryAfterSeconds });
        }
        throw error;
      }

      // Image generation runs long; the timeout keeps a stalled upstream from
      // pinning a connection open forever.
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), config.providerTimeoutMs);

      // Captured before the call so a failure still has the request to show.
      let call: ProviderCall | undefined;
      const startedAt = Date.now();
      const options = { detail, style, orientation };

      try {
        const image = await provider.generate({
          apiKey,
          prompt,
          model,
          orientation,
          signal: controller.signal,
          trace: (outbound) => {
            call = outbound;
          },
        });

        const bytes = Buffer.from(image.base64, 'base64');
        if (bytes.byteLength === 0) {
          return reply.code(502).send({ error: `${provider.label} returned an empty image.` });
        }

        const record = await store.save(
          {
            subject,
            prompt,
            provider: provider.id,
            model,
            detail,
            style,
            orientation,
            mimeType: image.mimeType,
          },
          bytes,
        );

        activity.record({
          kind: 'generate',
          ok: true,
          ms: Date.now() - startedAt,
          provider: provider.id,
          model,
          subject,
          prompt,
          options,
          ...(call ? { call } : {}),
          status: 200,
          result: `${record.mimeType}, ${bytes.byteLength} bytes, saved as ${record.file}`,
        });

        return reply.send({ page: record });
      } catch (error) {
        if (error instanceof ProviderError) {
          request.log.warn({ provider: error.provider, err: error }, 'image generation failed');
          activity.record({
            kind: 'generate',
            ok: false,
            ms: Date.now() - startedAt,
            provider: provider.id,
            model,
            subject,
            prompt,
            options,
            ...(call ? { call } : {}),
            status: error.statusCode,
            error: error.message,
          });
          return reply.code(error.statusCode).send({ error: error.message });
        }
        throw error;
      } finally {
        clearTimeout(timer);
        release();
      }
    },
  );
}
