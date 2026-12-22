import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { PageVariantStore } from './printable.ts';
import type { PageRecord } from './storage.ts';

/** A colour image with an off-white background, like the models actually emit. */
async function sourceImage(dir: string, width: number, height: number): Promise<string> {
  const path = join(dir, 'source.png');
  const png = await sharp({
    create: { width, height, channels: 3, background: { r: 254, g: 254, b: 250 } },
  })
    .png()
    .toBuffer();
  await writeFile(path, png);
  return path;
}

function record(overrides: Partial<PageRecord> = {}): PageRecord {
  return {
    id: 'test-page',
    createdAt: new Date().toISOString(),
    subject: 'a cat',
    prompt: 'p',
    provider: 'gemini',
    model: 'gemini-3.1-flash-image',
    detail: 'kid',
    style: 'classic',
    orientation: 'portrait',
    file: 'source.png',
    mimeType: 'image/png',
    bytes: 1,
    favorite: false,
    ...overrides,
  };
}

async function scratch(): Promise<{ dir: string; store: PageVariantStore }> {
  const dir = await mkdtemp(join(tmpdir(), 'scribble-variants-'));
  return { dir, store: await PageVariantStore.open(dir) };
}

describe('raster variants', () => {
  it('converts to greyscale and forces the background to true white', async () => {
    const { dir, store } = await scratch();
    const source = await sourceImage(dir, 400, 600);

    const out = await store.ensure(record(), source, 'print');
    const image = sharp(out);

    const meta = await image.metadata();
    expect(meta.channels).toBe(1);

    // 254-ish grey would make a laser lay toner across the whole sheet.
    const { data } = await image.raw().toBuffer({ resolveWithObject: true });
    expect(data[0]).toBe(255);
  });

  it('makes the thumbnail much smaller than the print copy', async () => {
    const { dir, store } = await scratch();
    const source = await sourceImage(dir, 1800, 2400);

    const print = await sharp(await store.ensure(record(), source, 'print')).metadata();
    const thumb = await sharp(await store.ensure(record(), source, 'thumb')).metadata();

    expect(print.height).toBe(1700);
    expect(thumb.height).toBe(520);
  });

  it('never enlarges an image that is already small', async () => {
    const { dir, store } = await scratch();
    const source = await sourceImage(dir, 300, 400);

    const meta = await sharp(await store.ensure(record(), source, 'print')).metadata();
    expect(meta.height).toBe(400);
  });
});

describe('the print PDF', () => {
  it('builds a portrait US Letter page', async () => {
    const { dir, store } = await scratch();
    const source = await sourceImage(dir, 1200, 1600);

    const path = await store.ensurePrintPdf(record(), source);
    const doc = await PDFDocument.load(await readFile(path));

    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect(Math.round(width)).toBe(612);
    expect(Math.round(height)).toBe(792);
  });

  it('turns the page for a landscape drawing', async () => {
    const { dir, store } = await scratch();
    const source = await sourceImage(dir, 1600, 1200);

    const path = await store.ensurePrintPdf(record({ orientation: 'landscape' }), source);
    const { width, height } = (await PDFDocument.load(await readFile(path))).getPage(0).getSize();

    expect(Math.round(width)).toBe(792);
    expect(Math.round(height)).toBe(612);
  });

  it('is a real PDF, which is the only format this printer takes directly', async () => {
    const { dir, store } = await scratch();
    const source = await sourceImage(dir, 800, 1000);

    const bytes = await readFile(await store.ensurePrintPdf(record(), source));
    // A PNG here would be rasterised by CUPS into a multi-megabyte URF bitmap.
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('embeds a genuinely black-and-white image, not a colour one', async () => {
    const { dir, store } = await scratch();
    const source = await sourceImage(dir, 800, 1000);

    const text = (await readFile(await store.ensurePrintPdf(record(), source))).toString('latin1');

    // The regression this replaces: pdf-lib re-encoded a greyscale PNG as 8-bit
    // /DeviceRGB, tripling the data and handing the printer a colour image.
    expect(text).toContain('/ColorSpace /DeviceGray');
    expect(text).toContain('/BitsPerComponent 1');
    expect(text).not.toContain('/DeviceRGB');
  });

  it('renders at the printer\'s own resolution so it never upscales', async () => {
    const { dir, store } = await scratch();
    // 3:4, the same aspect as the margin box, so it fills both dimensions.
    const source = await sourceImage(dir, 1200, 1600);

    const text = (await readFile(await store.ensurePrintPdf(record(), source))).toString('latin1');
    const size = /\/Width (\d+) \/Height (\d+)/.exec(text);

    // The box is 7.5 x 10 inches; at 600 dpi that is exactly 4500 x 6000 dots.
    // Sending fewer made the printer interpolate every page up by nearly 4x.
    expect(Number(size?.[1])).toBe(4500);
    expect(Number(size?.[2])).toBe(6000);
  });

  it('fits a differently-shaped drawing without cropping it', async () => {
    const { dir, store } = await scratch();
    // Wider than the box, so width constrains and height comes up short.
    const source = await sourceImage(dir, 800, 1000);

    const text = (await readFile(await store.ensurePrintPdf(record(), source))).toString('latin1');
    const size = /\/Width (\d+) \/Height (\d+)/.exec(text);

    expect(Number(size?.[1])).toBe(4500);
    expect(Number(size?.[2])).toBe(5625);
    // Aspect ratio preserved: 800/1000 === 4500/5625.
    expect(Number(size?.[1]) / Number(size?.[2])).toBeCloseTo(0.8, 5);
  });

  it('caches, so a reprint does not rebuild the page', async () => {
    const { dir, store } = await scratch();
    const source = await sourceImage(dir, 800, 1000);

    const first = await store.ensurePrintPdf(record(), source);
    const before = await stat(first);
    const second = await store.ensurePrintPdf(record(), source);

    expect(second).toBe(first);
    expect((await stat(second)).mtimeMs).toBe(before.mtimeMs);
  });

  it('builds one file when asked concurrently', async () => {
    const { dir, store } = await scratch();
    const source = await sourceImage(dir, 800, 1000);

    const paths = await Promise.all(
      Array.from({ length: 5 }, () => store.ensurePrintPdf(record(), source)),
    );
    expect(new Set(paths).size).toBe(1);
  });

  it('removes the PDF along with the rasters', async () => {
    const { dir, store } = await scratch();
    const source = await sourceImage(dir, 800, 1000);

    const pdf = await store.ensurePrintPdf(record(), source);
    await store.ensure(record(), source, 'thumb');

    await store.remove('test-page');

    await expect(stat(pdf)).rejects.toThrow();
    await expect(stat(store.pathFor('test-page', 'thumb'))).rejects.toThrow();
  });
});
