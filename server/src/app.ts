import { existsSync } from 'node:fs';

import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';

import { ActivityLog } from './activity.ts';
import type { AppConfig } from './config.ts';
import { GenerationGuard } from './guard.ts';
import { isHostAllowed } from './hosts.ts';
import { PageVariantStore } from './printable.ts';
import { PrintQueue } from './printer.ts';
import { registerConfigRoutes } from './routes/config.ts';
import { registerGalleryRoutes } from './routes/gallery.ts';
import { registerActivityRoutes } from './routes/activity.ts';
import { registerGenerateRoute } from './routes/generate.ts';
import { registerPrintRoutes } from './routes/print.ts';
import { registerTranscribeRoute } from './routes/transcribe.ts';
import { PageStore } from './storage.ts';

export async function buildApp(config: AppConfig): Promise<FastifyInstance> {
  // Annotated so Fastify's overloads resolve to the plain HTTP server rather
  // than the HTTP/2 variant.
  const options: FastifyServerOptions = {
    logger: {
      level: process.env.LOG_LEVEL ?? 'info',
      // Pretty output is opt-in via the dev script, so a plain `npm start` never
      // depends on a dev-only transport being installed.
      ...(process.env.NODE_ENV === 'development'
        ? {
            transport: {
              target: 'pino-pretty',
              options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' },
            },
          }
        : {}),
    },
    // The audio upload path needs headroom over the default 1 MB body cap.
    bodyLimit: config.maxUploadBytes,
  };
  const app = Fastify(options);

  // Refuse requests addressed to a host name this install does not use. See
  // hosts.ts for why. Runs first, before any route or static file.
  app.addHook('onRequest', async (request, reply) => {
    if (!isHostAllowed(request.hostname, config.allowedHosts)) {
      request.log.warn({ host: request.host }, 'request refused: host not in ALLOWED_HOSTS');
      return reply.code(403).send({ error: 'This server does not answer to that address.' });
    }
  });

  await app.register(multipart, {
    limits: { fileSize: config.maxUploadBytes, files: 1 },
  });

  const store = await PageStore.open(config.dataDir);
  const variants = await PageVariantStore.open(config.dataDir);
  const guard = new GenerationGuard(config.guard);
  const printQueue = new PrintQueue();
  const activity = await ActivityLog.open(config.dataDir);

  registerConfigRoutes(app, config);
  registerGenerateRoute(app, config, store, guard, activity);
  registerGalleryRoutes(app, store, variants);
  registerPrintRoutes(app, config, store, variants, printQueue, activity);
  registerTranscribeRoute(app, config, activity);

  registerActivityRoutes(app, activity);

  app.get('/api/health', () => ({ ok: true }));

  // In production the built client is served from the same origin, which keeps
  // the whole thing to one port behind Caddy. In dev, Vite serves it instead.
  const hasWebBuild = existsSync(config.webDist);
  if (hasWebBuild) {
    await app.register(fastifyStatic, { root: config.webDist, index: ['index.html'] });
  }

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith('/api/')) {
      return reply.code(404).send({ error: 'Not found.' });
    }
    if (hasWebBuild) {
      // Single-page app: every non-API path renders the client.
      return reply.type('text/html').sendFile('index.html');
    }
    return reply
      .code(404)
      .type('text/plain')
      .send('The web client has not been built yet. Run `npm run build`.');
  });

  return app;
}
