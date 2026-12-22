import { deflateSync } from 'node:zlib';

/**
 * A minimal PDF writer for exactly one thing: a single bilevel image on a page.
 *
 * This is hand-rolled rather than done with a PDF library because the library
 * we were using silently re-encoded a single-channel greyscale PNG as 8-bit
 * `/DeviceRGB`. For a black-and-white line drawing that is three times the data
 * and hands the printer a colour image to process — undoing every greyscale
 * optimisation upstream of it.
 *
 * What goes out now is `/DeviceGray` at `/BitsPerComponent 1`: one bit per dot,
 * black or white, which is precisely what a laser drum consumes. The printer
 * does no colour conversion, no halftoning, and — because the image is rendered
 * at the device's own resolution — no scaling either.
 */

/** US Letter in PostScript points. */
export const LETTER_SHORT = 612;
export const LETTER_LONG = 792;
/** Half an inch, comfortably inside what any laser can physically reach. */
export const PAGE_MARGIN = 36;

export interface BilevelImage {
  /** Packed 1-bit rows, MSB first, each row padded to a byte boundary. */
  data: Buffer;
  width: number;
  height: number;
}

/**
 * Packs 8-bit greyscale samples into 1-bit rows.
 *
 * In `/DeviceGray` a set bit is white, so anything at or above the threshold
 * becomes 1. Rows are byte-aligned, which is what the PDF image model expects.
 */
export function packBilevel(
  grey: Uint8Array,
  width: number,
  height: number,
  threshold = 128,
): Buffer {
  const rowBytes = Math.ceil(width / 8);
  const packed = Buffer.alloc(rowBytes * height);

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * rowBytes;
    const sourceStart = y * width;
    for (let x = 0; x < width; x += 1) {
      if ((grey[sourceStart + x] ?? 255) >= threshold) {
        packed[rowStart + (x >> 3)]! |= 0x80 >> (x & 7);
      }
    }
  }
  return packed;
}

function streamObject(dict: string, body: Buffer): Buffer {
  return Buffer.concat([
    Buffer.from(`${dict}\nstream\n`, 'latin1'),
    body,
    Buffer.from('\nendstream\nendobj\n', 'latin1'),
  ]);
}

/**
 * Builds a one-page PDF with the image centred inside the page margin.
 * Offsets are tracked as bytes written so the xref table is exact.
 */
export function buildBilevelPdf(image: BilevelImage, landscape: boolean): Buffer {
  const pageWidth = landscape ? LETTER_LONG : LETTER_SHORT;
  const pageHeight = landscape ? LETTER_SHORT : LETTER_LONG;

  const usableWidth = pageWidth - PAGE_MARGIN * 2;
  const usableHeight = pageHeight - PAGE_MARGIN * 2;
  const scale = Math.min(usableWidth / image.width, usableHeight / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  const x = (pageWidth - drawWidth) / 2;
  const y = (pageHeight - drawHeight) / 2;

  const compressed = deflateSync(image.data, { level: 9 });
  const content = Buffer.from(
    `q\n${drawWidth.toFixed(3)} 0 0 ${drawHeight.toFixed(3)} ${x.toFixed(3)} ${y.toFixed(3)} cm\n/Im0 Do\nQ\n`,
    'latin1',
  );

  const objects: Buffer[] = [
    Buffer.from('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n', 'latin1'),
    Buffer.from('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n', 'latin1'),
    Buffer.from(
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] ` +
        `/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
      'latin1',
    ),
    streamObject(
      `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} ` +
        `/ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /FlateDecode /Length ${compressed.length} >>`,
      compressed,
    ),
    streamObject(`5 0 obj\n<< /Length ${content.length} >>`, content),
  ];

  const header = Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1');
  const offsets: number[] = [];
  let position = header.length;
  for (const object of objects) {
    offsets.push(position);
    position += object.length;
  }

  const xrefRows = offsets
    .map((offset) => `${offset.toString().padStart(10, '0')} 00000 n \n`)
    .join('');
  const xref = Buffer.from(
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${xrefRows}` +
      `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${position}\n%%EOF\n`,
    'latin1',
  );

  return Buffer.concat([header, ...objects, xref]);
}
