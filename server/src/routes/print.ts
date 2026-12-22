import { stat } from 'node:fs/promises';

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import type { ActivityLog } from '../activity.ts';
import type { AppConfig } from '../config.ts';
import { GenerationGuard, GuardRejection } from '../guard.ts';
import { PRINT_OPTIONS, PrinterError, type PrintQueue } from '../printer.ts';
import type { PageVariantStore } from '../printable.ts';
import type { PageStore } from '../storage.ts';

interface IdParams {
  id: string;
}

/**
 * Printing straight from the server, so a phone never has to go through its own
 * print dialog — the one place iOS quietly ignores the print stylesheet and
 * prints the whole page instead of the artwork.
 */
export function registerPrintRoutes(
  app: FastifyInstance,
  config: AppConfig,
  store: PageStore,
  variants: PageVariantStore,
  queue: PrintQueue,
  activity: ActivityLog,
): void {
  // Paper and toner are finite too, so the same shape of guard applies here.
  const guard = new GenerationGuard(config.printGuard, {
    concurrent: 'The printer is already busy. Give it a second.',
    daily: "That's a lot of printing for one day! Ask a grown-up.",
    hourly: 'The printer needs a breather. Try again in a little while.',
  });

  app.get('/api/printers', async () => {
    const printers = await queue.list();
    return {
      printers,
      // Explicit config wins; otherwise whatever CUPS calls the default.
      preferred:
        config.printerName ?? printers.find((printer) => printer.isDefault)?.name ?? printers[0]?.name,
    };
  });

  app.post(
    '/api/pages/:id/print-job',
    async (
      request: FastifyRequest<{ Params: IdParams; Body: { printer?: unknown; copies?: unknown } }>,
      reply: FastifyReply,
    ) => {
      const record = store.get(request.params.id);
      if (!record) return reply.code(404).send({ error: 'That page is gone.' });

      const printers = await queue.list();
      if (printers.length === 0) {
        return reply
          .code(503)
          .send({ error: 'No printer is set up on the machine running this.' });
      }

      const requested = request.body?.printer;
      const printer =
        typeof requested === 'string' && requested !== ''
          ? requested
          : (config.printerName ??
            printers.find((item) => item.isDefault)?.name ??
            printers[0]!.name);

      const copies = typeof request.body?.copies === 'number' ? request.body.copies : 1;

      const source = store.pathFor(record);
      try {
        await stat(source);
      } catch {
        return reply.code(404).send({ error: 'That page is no longer on disk.' });
      }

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

      const startedAt = Date.now();

      try {
        // A Letter PDF, not the PNG. The printer takes PDF as a passthrough
        // but has no PNG path at all, so a PNG would be rasterised here into a
        // multi-megabyte URF bitmap and crawl over the network.
        const file = await variants.ensurePrintPdf(record, source);

        const result = await queue.submit({
          file,
          printer,
          orientation: record.orientation,
          copies,
          title: `Colouring page — ${record.subject}`,
        });

        activity.record({
          kind: 'print',
          ok: true,
          ms: Date.now() - startedAt,
          provider: printer,
          subject: record.subject,
          call: {
            endpoint: '/usr/bin/lp',
            method: 'exec',
            headers: {},
            body: { printer, copies, file, options: PRINT_OPTIONS },
          },
          result: `job ${result.jobId}`,
        });

        return reply.send({
          jobId: result.jobId,
          printer: result.printer,
          label: printers.find((item) => item.name === result.printer)?.label ?? result.printer,
        });
      } catch (error) {
        if (error instanceof PrinterError) {
          request.log.warn({ err: error, printer }, 'print job failed');
          activity.record({
            kind: 'print',
            ok: false,
            ms: Date.now() - startedAt,
            provider: printer,
            subject: record.subject,
            status: error.statusCode,
            error: error.message,
          });
          return reply.code(error.statusCode).send({ error: error.message });
        }
        throw error;
      } finally {
        release();
      }
    },
  );
}
