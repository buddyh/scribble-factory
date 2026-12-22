import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import sharp from 'sharp';

import {
  buildBilevelPdf,
  LETTER_LONG,
  LETTER_SHORT,
  packBilevel,
  PAGE_MARGIN,
} from './pdf.ts';
import type { PageRecord } from './storage.ts';

/**
 * Derived copies of a page.
 *
 * The models return full-colour rasters around 1800x2400 — 1.5 MB or more of
 * 24-bit sRGB for a drawing that is, by construction, black lines on white
 * paper. A printer has to take that in and rasterise it as a full-page contone
 * photo on the colour path, which is what leaves it sitting on "Receiving data"
 * for minutes; a phone loading a grid of them has the same problem for the same
 * reason.
 *
 * Every variant therefore does three things:
 *
 *  - greyscale, because there is no colour in the drawing to begin with, and it
 *    puts a mono printer back on its fast path;
 *  - a white point pulled down so near-white becomes true white. JPEG output
 *    (Gemini) leaves the background around 254, and a laser will happily lay a
 *    faint wash of toner across the whole sheet reproducing it;
 *  - a resize appropriate to the use.
 */

export const VARIANTS = {
  /** Goes to paper. 1700px on the long edge is ~200 DPI on Letter. */
  print: { dir: 'print', edge: 1700 },
  /** Gallery tiles, which are never larger than about 180 CSS px. */
  thumb: { dir: 'thumb', edge: 520 },
} as const;

export type VariantName = keyof typeof VARIANTS;

export function isVariantName(value: unknown): value is VariantName {
  return typeof value === 'string' && value in VARIANTS;
}

/** Anything above this fraction of full brightness is forced to paper white. */
const WHITE_POINT = 0.92;

/**
 * Render the page at the printer's own dot pitch. Sending 154 DPI made the
 * printer interpolate every page up by nearly 4x — 1.5 million samples turned
 * into 24 million — on an embedded controller. At 600 DPI it scales by nothing.
 */
const DEVICE_DPI = 600;

export class PageVariantStore {
  private readonly dataDir: string;
  /** De-duplicates concurrent renders of the same page and variant. */
  private readonly inFlight = new Map<string, Promise<string>>();

  private constructor(dataDir: string) {
    this.dataDir = dataDir;
  }

  static async open(dataDir: string): Promise<PageVariantStore> {
    const store = new PageVariantStore(dataDir);
    await Promise.all(
      Object.values(VARIANTS).map((variant) =>
        mkdir(join(dataDir, variant.dir), { recursive: true }),
      ),
    );
    return store;
  }

  pathFor(id: string, variant: VariantName): string {
    return join(this.dataDir, VARIANTS[variant].dir, `${id}.png`);
  }

  /** Renders on first use and caches; later requests reuse the file. */
  async ensure(record: PageRecord, sourcePath: string, variant: VariantName): Promise<string> {
    const target = this.pathFor(record.id, variant);

    try {
      await stat(target);
      return target;
    } catch {
      // Not built yet.
    }

    const key = `${variant}:${record.id}`;
    const existing = this.inFlight.get(key);
    if (existing) return existing;

    const work = this.render(sourcePath, target, variant).finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, work);
    return work;
  }

  private async render(
    sourcePath: string,
    target: string,
    variant: VariantName,
  ): Promise<string> {
    const { edge } = VARIANTS[variant];
    const buffer = await sharp(sourcePath)
      // Composite onto white first: an alpha channel is dead weight in the
      // file, and a transparent background can come out black on some print
      // pipelines rather than as paper.
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .greyscale()
      .linear(1 / WHITE_POINT, 0)
      .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
      // `greyscale()` alone still writes three identical channels; this is what
      // actually makes the file single-channel, cutting it to a third.
      .toColourspace('b-w')
      .png({ compressionLevel: 9, palette: false })
      .toBuffer();

    await writeFile(target, buffer);
    return target;
  }

  /**
   * The file that is actually handed to `lp`, as a US Letter PDF.
   *
   * This is not cosmetic. An AirPrint printer's PPD lists which formats it will
   * take directly and what each costs. On a Brother HL-L3280CDW:
   *
   *   image/urf         cost 10   (and PNG can only reach the printer this way)
   *   image/jpeg        cost 0    passthrough, 16 MB cap
   *   application/pdf   cost 0    passthrough, 64 MB cap
   *
   * PNG is not a format it accepts, so CUPS rasterises it on this machine into
   * a full-page 600 DPI URF bitmap — measured at 8.2 MB from a 256 KB PNG, a
   * 32x blowup, all of which then crawls over Wi-Fi. A PDF is passed through
   * untouched and the printer rasterises internally, which is what its hardware
   * is for. Measured: 51x less data across the wire.
   *
   * Building the page here also makes the layout exact — real Letter geometry
   * with a real margin — rather than leaving it to `fit-to-page` to guess.
   */
  async ensurePrintPdf(record: PageRecord, sourcePath: string): Promise<string> {
    const target = join(this.dataDir, VARIANTS.print.dir, `${record.id}.pdf`);

    try {
      await stat(target);
      return target;
    } catch {
      // Not built yet.
    }

    const key = `pdf:${record.id}`;
    const existing = this.inFlight.get(key);
    if (existing) return existing;

    const work = this.renderPdf(record, sourcePath, target).finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, work);
    return work;
  }

  private async renderPdf(
    record: PageRecord,
    sourcePath: string,
    target: string,
  ): Promise<string> {
    const landscape = record.orientation === 'landscape';
    const pageWidth = landscape ? LETTER_LONG : LETTER_SHORT;
    const pageHeight = landscape ? LETTER_SHORT : LETTER_LONG;
    const usableWidth = pageWidth - PAGE_MARGIN * 2;
    const usableHeight = pageHeight - PAGE_MARGIN * 2;

    const source = sharp(sourcePath).flatten({ background: { r: 255, g: 255, b: 255 } });
    const { width = 1, height = 1 } = await source.metadata();

    // Fit inside the margin box, then express that box in device dots so the
    // printer receives exactly the pixels it will lay down.
    const scale = Math.min(usableWidth / width, usableHeight / height);
    const pixelWidth = Math.max(1, Math.round(((width * scale) / 72) * DEVICE_DPI));
    const pixelHeight = Math.max(1, Math.round(((height * scale) / 72) * DEVICE_DPI));

    const { data } = await source
      .greyscale()
      .linear(1 / WHITE_POINT, 0)
      .resize({ width: pixelWidth, height: pixelHeight, fit: 'fill' })
      .toColourspace('b-w')
      .raw()
      .toBuffer({ resolveWithObject: true });

    const packed = packBilevel(data, pixelWidth, pixelHeight);
    await writeFile(
      target,
      buildBilevelPdf({ data: packed, width: pixelWidth, height: pixelHeight }, landscape),
    );
    return target;
  }

  async remove(id: string): Promise<void> {
    await Promise.all([
      ...(Object.keys(VARIANTS) as VariantName[]).map((variant) =>
        rm(this.pathFor(id, variant), { force: true }),
      ),
      rm(join(this.dataDir, VARIANTS.print.dir, `${id}.pdf`), { force: true }),
    ]);
  }
}
