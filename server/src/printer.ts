import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import type { Orientation } from './prompt.ts';

/**
 * Sends a finished page straight to a printer attached to this machine.
 *
 * Printing from a phone browser means handing control to the OS print dialog,
 * which re-renders the page its own way — iOS in particular ignores much of the
 * print stylesheet and adds its own furniture. Going through CUPS here skips all
 * of that: the server already holds a print-ready greyscale copy, so the phone
 * just asks for it to come out of the printer down the hall.
 *
 * It also lets us override two Brother defaults that are wrong for this job:
 * colour mode (RGB by default — pointless for line art, and it puts the printer
 * on its slow path) and duplex (2-sided by default, which is not what anyone
 * wants for a colouring page).
 */

export interface PrinterInfo {
  name: string;
  /** Human-facing description if CUPS knows one, else the queue name. */
  label: string;
  isDefault: boolean;
  ready: boolean;
  status: string;
}

export interface PrintRequest {
  file: string;
  printer: string;
  orientation: Orientation;
  copies: number;
  title: string;
}

export interface PrintResult {
  jobId: string;
  printer: string;
}

export class PrinterError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 502) {
    super(message);
    this.name = 'PrinterError';
    this.statusCode = statusCode;
  }
}

export type CommandRunner = (
  file: string,
  args: string[],
) => Promise<{ stdout: string; stderr: string }>;

const run = promisify(execFile);

const defaultRunner: CommandRunner = (file, args) =>
  run(file, args, { timeout: 20_000, maxBuffer: 1024 * 1024 });

/** Queue names CUPS accepts; anything else is rejected before it reaches lp. */
const SAFE_NAME = /^[A-Za-z0-9._-]+$/;

const MAX_COPIES = 5;

/**
 * The lp options every job carries, exported so the activity log can show them.
 *
 * These are IPP attribute names, not PPD option names, because this is an IPP
 * Everywhere / AirPrint queue. The distinction is not cosmetic: `Duplex=None`
 * was silently dropped — CUPS logged "Defaulting to printer's sides setting" —
 * so single-sided was never actually requested and the device's own duplex
 * setting won. `sides=one-sided` is the name it honours. CUPS maps these back
 * to PPD options for classic queues, so they are the portable choice.
 */
export const PRINT_OPTIONS = [
  'media=Letter',
  // Was ColorModel=Gray, which CUPS turned into the weaker `auto-monochrome`.
  'print-color-mode=monochrome',
  'sides=one-sided',
  // Pinned so a quality setting on the printer's own panel cannot quietly
  // quadruple the rasterisation work without the app knowing.
  'print-quality=4',
  'orientation-requested=3',
] as const;

export class PrintQueue {
  private readonly runner: CommandRunner;

  constructor(runner: CommandRunner = defaultRunner) {
    this.runner = runner;
  }

  /** Empty list means printing from the server is simply not available here. */
  async list(): Promise<PrinterInfo[]> {
    let stdout: string;
    try {
      ({ stdout } = await this.runner('/usr/bin/lpstat', ['-p', '-d']));
    } catch {
      return [];
    }

    const printers: PrinterInfo[] = [];
    let defaultName = '';

    for (const line of stdout.split('\n')) {
      // lpstat has several shapes for the same printer depending on what it is
      // doing, and they do not share a grammar:
      //   printer NAME is idle.  enabled since ...
      //   printer NAME now printing NAME-227.  enabled since ...
      //   printer NAME is disabled since ...
      // Matching only the "is <word>" form makes a busy printer disappear from
      // the list entirely, which silently disables printing exactly when
      // somebody is using it.
      const printer = /^printer\s+(\S+)\s+(.*)$/.exec(line.trim());
      if (printer) {
        const [, name, rest] = printer;
        const detail = rest ?? '';
        const disabled = /\bdisabled\b/i.test(detail);
        const status = /now printing/i.test(detail)
          ? 'printing'
          : (/^is\s+(\w+)/.exec(detail)?.[1]?.toLowerCase() ?? 'unknown');

        printers.push({
          name: name!,
          label: name!.replace(/_/g, ' ').trim(),
          isDefault: false,
          // Busy is fine — the job just queues. Disabled is not.
          ready: !disabled,
          status,
        });
        continue;
      }
      const fallback = /^system default destination:\s*(\S+)/.exec(line.trim());
      if (fallback) defaultName = fallback[1] ?? '';
    }

    return printers.map((printer) => ({ ...printer, isDefault: printer.name === defaultName }));
  }

  async defaultPrinter(): Promise<PrinterInfo | undefined> {
    const printers = await this.list();
    return printers.find((printer) => printer.isDefault) ?? printers[0];
  }

  /**
   * Submits the file to CUPS. The printer name is checked against the live queue
   * list rather than trusted, and the command is run without a shell, so a
   * client cannot smuggle arguments through it.
   */
  async submit(request: PrintRequest): Promise<PrintResult> {
    if (!SAFE_NAME.test(request.printer)) {
      throw new PrinterError('That printer name is not one I recognise.', 400);
    }

    const printers = await this.list();
    if (printers.length === 0) {
      throw new PrinterError('No printer is set up on the machine running this.', 503);
    }

    const target = printers.find((printer) => printer.name === request.printer);
    if (!target) {
      throw new PrinterError(`There is no printer called ${request.printer}.`, 400);
    }
    if (!target.ready) {
      throw new PrinterError(`${target.label} is paused or offline right now.`, 503);
    }

    const copies = Math.min(Math.max(Math.trunc(request.copies) || 1, 1), MAX_COPIES);

    // Options come from the shared list so what runs and what the activity log
    // shows can never drift apart. No fit-to-page: the PDF is already exact
    // Letter geometry with its own margin, and refitting risks a second rescale.
    const args = [
      '-d',
      request.printer,
      '-n',
      String(copies),
      '-t',
      request.title.slice(0, 80),
      ...PRINT_OPTIONS.flatMap((option) => ['-o', option]),
      request.file,
    ];

    let stdout: string;
    try {
      ({ stdout } = await this.runner('/usr/bin/lp', args));
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new PrinterError(`The printer would not take the job: ${reason}`);
    }

    // lp answers "request id is Brother_HL_L3280CDW_series-224 (1 file(s))".
    const jobId = /request id is (\S+)/.exec(stdout)?.[1] ?? 'unknown';
    return { jobId, printer: request.printer };
  }
}
