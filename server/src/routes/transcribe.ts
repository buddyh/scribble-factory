import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import type { ActivityLog, ProviderCall } from '../activity.ts';
import type { AppConfig } from '../config.ts';
import { GenerationGuard, GuardRejection } from '../guard.ts';
import { ProviderError } from '../providers/types.ts';
import { isTranscriptionProviderId, transcriptionProviders } from '../transcription/index.ts';

/** Containers both providers accept, mapped to the extension they expect to see. */
const EXTENSIONS: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'mp4',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/flac': 'flac',
};

/** MediaRecorder reports `audio/webm;codecs=opus`; only the base type matters. */
function baseMimeType(value: string | undefined): string {
  return (value ?? 'audio/webm').split(';')[0]?.trim().toLowerCase() || 'audio/webm';
}

export function registerTranscribeRoute(
  app: FastifyInstance,
  config: AppConfig,
  activity: ActivityLog,
): void {
  // Speech-to-text is billed per call, so it gets the same shape of spend guard
  // as image generation, with its own budget.
  const guard = new GenerationGuard(config.transcribeGuard, {
    concurrent: 'Still listening to the last one. Give it a second.',
    daily: "That's all the talking for today. Try typing instead!",
    hourly: 'Lots of talking! Try typing, or try the mic again soon.',
  });

  app.post('/api/transcribe', async (request: FastifyRequest, reply: FastifyReply) => {
    const upload = await request.file();
    if (!upload) {
      return reply.code(400).send({ error: 'No recording was uploaded.' });
    }

    // The provider arrives as a multipart field alongside the audio.
    const providerField = upload.fields?.provider;
    const providerId =
      providerField && !Array.isArray(providerField) && providerField.type === 'field'
        ? providerField.value
        : undefined;

    if (!isTranscriptionProviderId(providerId)) {
      return reply.code(400).send({ error: 'Pick a voice service in settings first.' });
    }
    const provider = transcriptionProviders[providerId];

    const apiKey = config.keys[provider.id];
    if (!apiKey) {
      return reply.code(400).send({
        error: `${provider.label} has no API key. Set ${provider.envVar} in your .env and restart.`,
      });
    }

    const audio = await upload.toBuffer();
    if (audio.byteLength === 0) {
      return reply.code(400).send({ error: "I didn't hear anything. Try holding the mic longer." });
    }

    const mimeType = baseMimeType(upload.mimetype);
    const extension = EXTENSIONS[mimeType] ?? 'webm';

    // Claim a spend slot only once the request is known-good.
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

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.providerTimeoutMs);

    let call: ProviderCall | undefined;
    const startedAt = Date.now();

    try {
      const text = await provider.transcribe({
        apiKey,
        audio,
        filename: `recording.${extension}`,
        mimeType,
        signal: controller.signal,
        trace: (outbound) => {
          call = outbound;
        },
      });

      if (text === '') {
        return reply
          .code(422)
          .send({ error: "I couldn't make out any words. Try again a bit closer to the mic." });
      }
      activity.record({
        kind: 'transcribe',
        ok: true,
        ms: Date.now() - startedAt,
        provider: provider.id,
        model: provider.modelLabel,
        ...(call ? { call } : {}),
        status: 200,
        result: text,
      });

      return reply.send({ text });
    } catch (error) {
      if (error instanceof ProviderError) {
        request.log.warn({ provider: error.provider, err: error }, 'transcription failed');
        activity.record({
          kind: 'transcribe',
          ok: false,
          ms: Date.now() - startedAt,
          provider: provider.id,
          model: provider.modelLabel,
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
  });
}
