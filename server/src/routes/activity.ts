import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import type { ActivityLog } from '../activity.ts';

/**
 * Read access to the call log. Everything here is already redacted at write
 * time, so there is nothing sensitive to gate — but it is still local-only by
 * virtue of the whole app being on the tailnet.
 */
export function registerActivityRoutes(app: FastifyInstance, activity: ActivityLog): void {
  app.get(
    '/api/activity',
    (request: FastifyRequest<{ Querystring: { limit?: string } }>) => {
      const requested = Number.parseInt(request.query.limit ?? '', 10);
      const limit = Number.isFinite(requested) ? requested : 50;
      return { events: activity.list(limit) };
    },
  );

  app.delete('/api/activity', async (_request: FastifyRequest, reply: FastifyReply) => {
    await activity.clear();
    return reply.code(204).send();
  });
}
