import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { isVariantName, type PageVariantStore } from '../printable.ts';
import type { PageStore } from '../storage.ts';

interface IdParams {
  id: string;
}

export function registerGalleryRoutes(
  app: FastifyInstance,
  store: PageStore,
  variants: PageVariantStore,
): void {
  app.get('/api/pages', () => ({ pages: store.list() }));

  app.get(
    '/api/pages/:id/image',
    async (request: FastifyRequest<{ Params: IdParams }>, reply: FastifyReply) => {
      const record = store.get(request.params.id);
      if (!record) return reply.code(404).send({ error: 'That page is gone.' });

      const path = store.pathFor(record);
      try {
        await stat(path);
      } catch {
        return reply.code(404).send({ error: 'That page is no longer on disk.' });
      }

      // Records are immutable once written, so the file can be cached hard.
      return reply
        .header('Content-Type', record.mimeType)
        .header('Cache-Control', 'private, max-age=31536000, immutable')
        .header('Content-Disposition', `inline; filename="coloring-page-${record.id}.${record.file.split('.').pop()}"`)
        .send(createReadStream(path));
    },
  );

  /**
   * Derived copies: `print` goes to paper, `thumb` fills a gallery tile. Both
   * are greyscale with a true-white background, which is the difference between
   * a printer starting immediately and sitting on "Receiving data".
   */
  app.get(
    '/api/pages/:id/:variant(print|thumb)',
    async (
      request: FastifyRequest<{ Params: IdParams & { variant: string } }>,
      reply: FastifyReply,
    ) => {
      const record = store.get(request.params.id);
      if (!record) return reply.code(404).send({ error: 'That page is gone.' });

      const variant = request.params.variant;
      if (!isVariantName(variant)) {
        return reply.code(404).send({ error: 'Not found.' });
      }

      const source = store.pathFor(record);
      try {
        await stat(source);
      } catch {
        return reply.code(404).send({ error: 'That page is no longer on disk.' });
      }

      let path: string;
      try {
        path = await variants.ensure(record, source, variant);
      } catch (error) {
        // Never block printing on the optimiser: fall back to the original.
        request.log.warn({ err: error, variant }, 'variant render failed, serving original');
        return reply
          .header('Content-Type', record.mimeType)
          .header('Cache-Control', 'private, max-age=31536000, immutable')
          .send(createReadStream(source));
      }

      return reply
        .header('Content-Type', 'image/png')
        .header('Cache-Control', 'private, max-age=31536000, immutable')
        .send(createReadStream(path));
    },
  );

  app.patch(
    '/api/pages/:id',
    async (
      request: FastifyRequest<{ Params: IdParams; Body: { favorite?: unknown } }>,
      reply: FastifyReply,
    ) => {
      const favorite = request.body?.favorite;
      if (typeof favorite !== 'boolean') {
        return reply.code(400).send({ error: 'favorite must be true or false.' });
      }
      const record = await store.setFavorite(request.params.id, favorite);
      if (!record) return reply.code(404).send({ error: 'That page is gone.' });
      return reply.send({ page: record });
    },
  );

  app.delete(
    '/api/pages/:id',
    async (request: FastifyRequest<{ Params: IdParams }>, reply: FastifyReply) => {
      const removed = await store.remove(request.params.id);
      if (!removed) return reply.code(404).send({ error: 'That page is gone.' });
      await variants.remove(request.params.id);
      return reply.code(204).send();
    },
  );
}
