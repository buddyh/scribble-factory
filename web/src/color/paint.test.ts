import { describe, expect, it } from 'vitest';

import { fillRegion, findRegions, fitSize, hexToRgb, inkMask, regionAt, regionMask } from './paint.ts';

/** Builds an RGBA buffer from rows where '#' is ink and '.' is paper. */
function bitmap(rows: string[]): { data: Uint8ClampedArray; width: number; height: number } {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const data = new Uint8ClampedArray(width * height * 4);
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      const i = (y * width + x) * 4;
      const v = ch === '#' ? 0 : 255;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    });
  });
  return { data, width, height };
}

// A box drawn inside the page: an outside region and an inside region.
const BOXED = [
  '.........',
  '.#######.',
  '.#.....#.',
  '.#.....#.',
  '.#######.',
  '.........',
];

function regionsOf(rows: string[]) {
  const { data, width, height } = bitmap(rows);
  return findRegions(inkMask(data, width, height), width, height);
}

describe('findRegions', () => {
  it('separates the inside of a closed shape from the outside', () => {
    const regions = regionsOf(BOXED);
    const outside = regionAt(regions, 0, 0, 0);
    const inside = regionAt(regions, 4, 2, 0);
    expect(outside).toBeGreaterThan(0);
    expect(inside).toBeGreaterThan(0);
    expect(inside).not.toBe(outside);
    // Interior is x 2-6, y 2-3; the box pads by the two-pixel halo.
    expect(regions.boxes[inside]).toEqual({ x: 0, y: 0, w: 9, h: 6 });
  });

  it('labels every paper pixel and no ink pixel', () => {
    const regions = regionsOf(BOXED);
    BOXED.forEach((row, y) =>
      [...row].forEach((ch, x) => {
        const label = regions.labels[y * regions.width + x];
        if (ch === '#') expect(label).toBe(0);
        else expect(label).toBeGreaterThan(0);
      }),
    );
  });

  it('lets a gap in the line join two areas into one', () => {
    const leaky = [...BOXED];
    leaky[1] = '.###.###.';
    const regions = regionsOf(leaky);
    expect(regionAt(regions, 4, 2, 0)).toBe(regionAt(regions, 0, 0, 0));
  });

  it('handles concave shapes that need seeds on both sides of a run', () => {
    const regions = regionsOf(['.#.#.', '.#.#.', '.....']);
    const id = regionAt(regions, 0, 0, 0);
    expect(regionAt(regions, 2, 0, 0)).toBe(id);
    expect(regionAt(regions, 4, 0, 0)).toBe(id);
  });
});

describe('regionAt', () => {
  it('snaps a tap on a line to the nearest region', () => {
    const regions = regionsOf(BOXED);
    expect(regionAt(regions, 1, 1)).toBeGreaterThan(0);
  });

  it('returns 0 off the page', () => {
    expect(regionAt(regionsOf(BOXED), -3, 2)).toBe(0);
  });
});

describe('fillRegion', () => {
  it('paints only the chosen region, plus the line pixels hugging it', () => {
    const regions = regionsOf(BOXED);
    const inside = regionAt(regions, 4, 2, 0);
    const box = { x: 0, y: 0, w: regions.width, h: regions.height };
    const pixels = new Uint8ClampedArray(box.w * box.h * 4);
    fillRegion(regions, inside, pixels, box, [200, 10, 20]);

    const painted = (x: number, y: number) => pixels[(y * box.w + x) * 4 + 3] === 255;
    expect(painted(4, 2)).toBe(true);
    expect(painted(0, 0)).toBe(false);
    // The halo reaches the outline, which a fill of either side covers.
    expect(painted(4, 1)).toBe(true);
    expect(painted(1, 2)).toBe(true);
  });

  it('respects a sub-box of the page', () => {
    const regions = regionsOf(BOXED);
    const inside = regionAt(regions, 4, 2, 0);
    const box = regions.boxes[inside];
    if (!box) throw new Error('missing box');
    const pixels = new Uint8ClampedArray(box.w * box.h * 4);
    const changed = fillRegion(regions, inside, pixels, box, [1, 2, 3]);
    expect(changed).toBeGreaterThanOrEqual(10);
  });
});

describe('regionMask', () => {
  it('is opaque inside the region and clear outside it', () => {
    const regions = regionsOf(BOXED);
    const outside = regionAt(regions, 0, 0, 0);
    const box = { x: 0, y: 0, w: regions.width, h: regions.height };
    const mask = regionMask(regions, outside, box);
    expect(mask[3]).toBe(255);
    expect(mask[(2 * box.w + 4) * 4 + 3]).toBe(0);
  });
});

describe('helpers', () => {
  it('fits the long side without enlarging', () => {
    expect(fitSize(1792, 2400, 1600)).toEqual({ w: 1195, h: 1600 });
    expect(fitSize(800, 600, 1600)).toEqual({ w: 800, h: 600 });
  });

  it('parses hex colours', () => {
    expect(hexToRgb('#ff8000')).toEqual([255, 128, 0]);
  });
});
