import { describe, expect, it, vi } from 'vitest';

import { PrinterError, PrintQueue, type CommandRunner } from './printer.ts';

const LPSTAT_OUTPUT = `printer Brother_HL_L3280CDW_series is idle.  enabled since Fri Aug 14 19:35:44 2026
	Connected to printer.
printer Old_Canon is disabled since Mon Dec 26 16:57:14 2022
	Paused
system default destination: Brother_HL_L3280CDW_series
`;

function runner(overrides: Partial<Record<string, string>> = {}): {
  fn: CommandRunner;
  calls: { file: string; args: string[] }[];
} {
  const calls: { file: string; args: string[] }[] = [];
  const fn: CommandRunner = (file, args) => {
    calls.push({ file, args });
    if (file.endsWith('lpstat')) {
      return Promise.resolve({ stdout: overrides.lpstat ?? LPSTAT_OUTPUT, stderr: '' });
    }
    return Promise.resolve({
      stdout: overrides.lp ?? 'request id is Brother_HL_L3280CDW_series-224 (1 file(s))\n',
      stderr: '',
    });
  };
  return { fn, calls };
}

const base = {
  file: '/data/print/abc.png',
  printer: 'Brother_HL_L3280CDW_series',
  orientation: 'portrait' as const,
  copies: 1,
  title: 'Colouring page',
};

describe('listing printers', () => {
  it('parses queues and marks the system default', async () => {
    const { fn } = runner();
    const printers = await new PrintQueue(fn).list();

    expect(printers).toHaveLength(2);
    expect(printers[0]).toMatchObject({
      name: 'Brother_HL_L3280CDW_series',
      label: 'Brother HL L3280CDW series',
      isDefault: true,
      ready: true,
    });
    // A disabled queue is listed but must not be offered as usable.
    expect(printers[1]).toMatchObject({ name: 'Old_Canon', ready: false, isDefault: false });
  });

  it('still lists a printer that is busy printing', async () => {
    // The regression that made printing silently unavailable: lpstat drops the
    // "is <state>" grammar entirely while a job is running.
    const busy = `printer Brother_HL_L3280CDW_series now printing Brother_HL_L3280CDW_series-227.  enabled since Fri Aug 14 19:58:03 2026
	Waiting for job to complete.
system default destination: Brother_HL_L3280CDW_series
`;
    const { fn } = runner({ lpstat: busy });
    const printers = await new PrintQueue(fn).list();

    expect(printers).toHaveLength(1);
    expect(printers[0]).toMatchObject({
      name: 'Brother_HL_L3280CDW_series',
      ready: true,
      status: 'printing',
    });
  });

  it('accepts a job for a printer that is mid-job', async () => {
    const busy = `printer Brother_HL_L3280CDW_series now printing Brother_HL_L3280CDW_series-227.  enabled since Fri Aug 14 19:58:03 2026
system default destination: Brother_HL_L3280CDW_series
`;
    const { fn } = runner({ lpstat: busy });
    await expect(new PrintQueue(fn).submit(base)).resolves.toMatchObject({
      printer: 'Brother_HL_L3280CDW_series',
    });
  });

  it.each([
    ['idle', 'printer P is idle.  enabled since Mon', true, 'idle'],
    ['disabled', 'printer P is disabled since Mon Dec 26 16:57:14 2022 -', false, 'disabled'],
    ['printing', 'printer P now printing P-9.  enabled since Mon', true, 'printing'],
    ['stopped', 'printer P is stopped.  enabled since Mon', true, 'stopped'],
  ])('reads the %s form', async (_name, line, ready, status) => {
    const { fn } = runner({ lpstat: `${line}\nsystem default destination: P\n` });
    const printers = await new PrintQueue(fn).list();

    expect(printers).toHaveLength(1);
    expect(printers[0]).toMatchObject({ name: 'P', ready, status, isDefault: true });
  });

  it('reports no printers rather than throwing when lpstat is unavailable', async () => {
    const fn: CommandRunner = () => Promise.reject(new Error('lpstat: command not found'));
    await expect(new PrintQueue(fn).list()).resolves.toEqual([]);
  });
});

describe('submitting a job', () => {
  it('overrides the two Brother defaults that are wrong for colouring pages', async () => {
    const { fn, calls } = runner();
    const result = await new PrintQueue(fn).submit(base);

    expect(result).toEqual({ jobId: 'Brother_HL_L3280CDW_series-224', printer: base.printer });

    const lp = calls.find((call) => call.file.endsWith('lp'))!;
    const args = lp.args.join(' ');
    // IPP attribute names, not PPD ones: on an IPP Everywhere queue CUPS
    // silently drops `Duplex=None` and falls back to the printer's own setting.
    expect(args).toContain('sides=one-sided');
    expect(args).toContain('print-color-mode=monochrome');
    expect(args).toContain('print-quality=4');
    expect(args).toContain('media=Letter');
    expect(args).not.toContain('Duplex=None');
    expect(args).not.toContain('ColorModel=Gray');
    // The file is a PDF with exact Letter geometry and its own margin, so
    // asking CUPS to refit it would only risk a second rescale.
    expect(args).not.toContain('fit-to-page');
    expect(lp.args.at(-1)).toBe('/data/print/abc.png');
  });

  it('never asks CUPS to rotate, because the PDF page box already has', async () => {
    const { fn, calls } = runner();
    const queue = new PrintQueue(fn);

    // A landscape drawing is delivered as a landscape Letter page. Rotating on
    // top of that would turn it back the wrong way.
    for (const orientation of ['portrait', 'landscape'] as const) {
      await queue.submit({ ...base, orientation });
      expect(calls.at(-1)!.args.join(' ')).toContain('orientation-requested=3');
    }
  });

  it('clamps copies to something a child cannot run away with', async () => {
    const { fn, calls } = runner();
    const queue = new PrintQueue(fn);

    await queue.submit({ ...base, copies: 999 });
    expect(calls.at(-1)!.args).toContain('5');

    await queue.submit({ ...base, copies: 0 });
    expect(calls.at(-1)!.args[calls.at(-1)!.args.indexOf('-n') + 1]).toBe('1');
  });

  it('refuses a printer that is not in the live queue list', async () => {
    const { fn, calls } = runner();

    await expect(new PrintQueue(fn).submit({ ...base, printer: 'Someone_Elses' })).rejects.toThrow(
      /no printer called/i,
    );
    // Nothing was ever handed to lp.
    expect(calls.some((call) => call.file.endsWith('lp'))).toBe(false);
  });

  it('refuses a name that could carry shell metacharacters', async () => {
    const { fn, calls } = runner();

    const failure = await new PrintQueue(fn)
      .submit({ ...base, printer: 'HL; rm -rf ~' })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(PrinterError);
    expect((failure as PrinterError).statusCode).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('refuses a paused printer', async () => {
    const { fn } = runner();
    await expect(new PrintQueue(fn).submit({ ...base, printer: 'Old_Canon' })).rejects.toThrow(
      /paused or offline/i,
    );
  });

  it('says so when there is no printer at all', async () => {
    const fn: CommandRunner = () => Promise.resolve({ stdout: '', stderr: '' });
    const failure = await new PrintQueue(fn).submit(base).catch((error: unknown) => error);

    expect((failure as PrinterError).statusCode).toBe(503);
  });

  it('turns an lp failure into a readable message', async () => {
    const fn: CommandRunner = (file) =>
      file.endsWith('lpstat')
        ? Promise.resolve({ stdout: LPSTAT_OUTPUT, stderr: '' })
        : Promise.reject(new Error('lp: Destination is not accepting jobs'));

    await expect(new PrintQueue(fn).submit(base)).rejects.toThrow(/would not take the job/i);
  });

  it('still resolves when lp does not report a job id', async () => {
    const { fn } = runner({ lp: 'something unexpected\n' });
    await expect(new PrintQueue(fn).submit(base)).resolves.toMatchObject({ jobId: 'unknown' });
  });

  it('never invokes a shell', async () => {
    const { fn, calls } = runner();
    await new PrintQueue(fn).submit(base);

    for (const call of calls) {
      expect(call.file).toMatch(/^\/usr\/bin\/(lp|lpstat)$/);
    }
    expect(vi.isMockFunction(fn)).toBe(false);
  });
});
