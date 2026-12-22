import { useEffect, useState } from 'react';

import { fetchPrinters } from '../api/client.ts';
import type { PrintersResponse } from '../api/types.ts';

/**
 * The printer attached to the machine running the server, if any.
 *
 * Loaded once per mount and never polled. A missing or failed answer simply
 * means server-side printing is unavailable and the UI falls back to the
 * browser's own print dialog — it is never an error worth showing.
 */
export function useHomePrinter(): { name: string; label: string } | undefined {
  const [printers, setPrinters] = useState<PrintersResponse>();

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    fetchPrinters(controller.signal)
      .then((result) => {
        if (active) setPrinters(result);
      })
      .catch(() => {
        if (active) setPrinters({ printers: [], preferred: undefined });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  if (!printers || printers.printers.length === 0) return undefined;

  const chosen =
    printers.printers.find((printer) => printer.name === printers.preferred) ??
    printers.printers.find((printer) => printer.isDefault) ??
    printers.printers[0];

  return chosen ? { name: chosen.name, label: chosen.label } : undefined;
}
