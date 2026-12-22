import { createHash } from 'node:crypto';

import sharp from 'sharp';

import type { Orientation } from '../prompt.ts';
import { ProviderError, type GeneratedImage, type ImageProvider, type ModelOption } from './types.ts';

/**
 * A stand-in image provider that draws a simple outline picture locally.
 *
 * It makes no network call and costs nothing, so the whole app (queue, pile,
 * printing, tablet colouring) can be tried without an API key, and tests and
 * demos never spend credits. It is off unless MOCK_IMAGES=1 is set.
 *
 * The picture is chosen from a hash of the prompt, so the same request always
 * gives the same page.
 */

const LABEL = 'Practice drawer';

const MODELS: readonly ModelOption[] = [
  {
    id: 'mock-outline',
    label: 'Practice shapes',
    blurb: 'Draws simple shapes on this machine. No API key, no cost.',
  },
];

const SIZE: Record<Orientation, { width: number; height: number }> = {
  portrait: { width: 1200, height: 1600 },
  landscape: { width: 1600, height: 1200 },
  square: { width: 1400, height: 1400 },
};

const STROKE = 'fill="#fff" stroke="#000" stroke-width="14" stroke-linejoin="round" stroke-linecap="round"';

function star(cx: number, cy: number, outer: number, inner: number): string {
  const points: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    points.push(`${(cx + radius * Math.cos(angle)).toFixed(1)},${(cy + radius * Math.sin(angle)).toFixed(1)}`);
  }
  return `<polygon points="${points.join(' ')}" ${STROKE}/>`;
}

function flower(cx: number, cy: number, r: number): string {
  const petals: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    const angle = (i * Math.PI) / 3;
    const px = cx + r * Math.cos(angle);
    const py = cy + r * Math.sin(angle);
    petals.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${(r * 0.6).toFixed(1)}" ${STROKE}/>`);
  }
  return `${petals.join('')}<circle cx="${cx}" cy="${cy}" r="${(r * 0.55).toFixed(1)}" ${STROKE}/>`;
}

function house(cx: number, cy: number, w: number): string {
  const h = w * 0.75;
  const left = cx - w / 2;
  const top = cy - h / 4;
  return [
    `<rect x="${left}" y="${top}" width="${w}" height="${h}" ${STROKE}/>`,
    `<polygon points="${left - w * 0.08},${top} ${cx},${top - h * 0.7} ${left + w * 1.08},${top}" ${STROKE}/>`,
    `<rect x="${cx - w * 0.12}" y="${top + h * 0.45}" width="${w * 0.24}" height="${h * 0.55}" ${STROKE}/>`,
    `<rect x="${left + w * 0.1}" y="${top + h * 0.15}" width="${w * 0.22}" height="${w * 0.22}" ${STROKE}/>`,
    `<rect x="${left + w * 0.68}" y="${top + h * 0.15}" width="${w * 0.22}" height="${w * 0.22}" ${STROKE}/>`,
  ].join('');
}

function smiley(cx: number, cy: number, r: number): string {
  return [
    `<circle cx="${cx}" cy="${cy}" r="${r}" ${STROKE}/>`,
    `<circle cx="${cx - r * 0.35}" cy="${cy - r * 0.2}" r="${r * 0.1}" fill="#000"/>`,
    `<circle cx="${cx + r * 0.35}" cy="${cy - r * 0.2}" r="${r * 0.1}" fill="#000"/>`,
    `<path d="M ${cx - r * 0.45} ${cy + r * 0.2} Q ${cx} ${cy + r * 0.65} ${cx + r * 0.45} ${cy + r * 0.2}" fill="none" stroke="#000" stroke-width="14" stroke-linecap="round"/>`,
  ].join('');
}

const SUBJECTS = [
  (cx: number, cy: number, s: number) => star(cx, cy, s * 0.42, s * 0.18),
  (cx: number, cy: number, s: number) => flower(cx, cy, s * 0.2),
  (cx: number, cy: number, s: number) => house(cx, cy, s * 0.55),
  (cx: number, cy: number, s: number) => smiley(cx, cy, s * 0.36),
];

/** Builds the SVG for a prompt. Exported for tests. */
export function mockSvg(prompt: string, orientation: Orientation): string {
  const { width, height } = SIZE[orientation];
  const digest = createHash('sha256').update(prompt).digest();
  const short = Math.min(width, height);
  const main = SUBJECTS[digest[0]! % SUBJECTS.length]!(width / 2, height / 2, short);

  // A few small background shapes so regions vary from page to page.
  const extras: string[] = [];
  const count = 2 + (digest[1]! % 3);
  for (let i = 0; i < count; i += 1) {
    const x = 0.15 + (digest[2 + i]! / 255) * 0.7;
    const top = i % 2 === 0;
    const y = top ? 0.12 : 0.88;
    const r = short * 0.06;
    extras.push(
      digest[6 + i]! % 2 === 0
        ? star(width * x, height * y, r, r * 0.45)
        : `<circle cx="${(width * x).toFixed(1)}" cy="${(height * y).toFixed(1)}" r="${r.toFixed(1)}" ${STROKE}/>`,
    );
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="#fff"/>`,
    main,
    ...extras,
    '</svg>',
  ].join('');
}

export const mockProvider: ImageProvider = {
  id: 'mock',
  label: LABEL,
  envVar: 'MOCK_IMAGES',
  models: MODELS,
  defaultModel: 'mock-outline',

  async generate({ prompt, orientation, signal, trace }): Promise<GeneratedImage> {
    trace?.({
      endpoint: 'local://mock-outline',
      method: 'LOCAL',
      headers: {},
      body: { orientation, note: 'Drawn on this machine. No network call.' },
    });
    if (signal.aborted) {
      throw new ProviderError('mock', `${LABEL} took too long to answer. Try again.`, 504);
    }
    const png = await sharp(Buffer.from(mockSvg(prompt, orientation))).png().toBuffer();
    return { base64: png.toString('base64'), mimeType: 'image/png' };
  },
};
