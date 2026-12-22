/**
 * The pure half of the colouring canvas: turns a line-art bitmap into regions
 * a bucket can fill, with no DOM and no canvas, so it runs under plain tests.
 *
 * A pixel darker than LINE_THRESHOLD is ink. Everything else belongs to a
 * region, found once per page with a scanline flood fill and labelled with a
 * positive integer. A fill also covers ink within HALO_PASSES of its region,
 * so it reaches under the soft anti-aliased edge of a line instead of leaving
 * a pale rim inside it.
 */

export const LINE_THRESHOLD = 170;
const HALO_PASSES = 2;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Regions {
  width: number;
  height: number;
  /** Region id per pixel; 0 for ink. */
  labels: Int32Array;
  /** Bounding box per region id (index 0 unused), padded to include its halo. */
  boxes: Box[];
}

function luminance(data: Uint8ClampedArray, i: number): number {
  const a = (data[i + 3] ?? 255) / 255;
  // Transparent pixels read as white paper, not black.
  const r = (data[i] ?? 255) * a + 255 * (1 - a);
  const g = (data[i + 1] ?? 255) * a + 255 * (1 - a);
  const b = (data[i + 2] ?? 255) * a + 255 * (1 - a);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Marks ink pixels with 1. */
export function inkMask(data: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (let p = 0; p < mask.length; p++) {
    if (luminance(data, p * 4) < LINE_THRESHOLD) mask[p] = 1;
  }
  return mask;
}

/**
 * The visible line layer: warm ink whose opacity follows how dark the source
 * pixel was, so it sits on top of the colour and keeps the original's soft
 * edges. Paper-white pixels come out fully transparent.
 */
export function lineOverlay(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p++) {
    const i = p * 4;
    const darkness = 255 - luminance(data, i);
    out[i] = 38;
    out[i + 1] = 32;
    out[i + 2] = 26;
    // Light grey speckle stays invisible; real lines go fully opaque quickly.
    out[i + 3] = darkness < 24 ? 0 : Math.min(255, (darkness - 24) * 1.6);
  }
  return out;
}

export function findRegions(mask: Uint8Array, width: number, height: number): Regions {
  const labels = new Int32Array(width * height);
  const boxes: Box[] = [{ x: 0, y: 0, w: 0, h: 0 }];
  const extents: [number, number, number, number][] = [];
  const stack: number[] = [];
  let next = 1;

  for (let start = 0; start < labels.length; start++) {
    if (mask[start] || labels[start]) continue;
    const id = next++;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    stack.push(start);

    while (stack.length > 0) {
      const seed = stack.pop() as number;
      if (labels[seed]) continue;
      const y = (seed / width) | 0;
      const row = y * width;
      let left = seed - row;
      let right = left;
      while (left > 0 && !mask[row + left - 1] && !labels[row + left - 1]) left--;
      while (right < width - 1 && !mask[row + right + 1] && !labels[row + right + 1]) right++;

      for (let x = left; x <= right; x++) labels[row + x] = id;
      if (left < minX) minX = left;
      if (right > maxX) maxX = right;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      // Seed one pixel per open run in the rows above and below.
      for (const ny of [y - 1, y + 1]) {
        if (ny < 0 || ny >= height) continue;
        const nrow = ny * width;
        let open = false;
        for (let x = left; x <= right; x++) {
          const free = !mask[nrow + x] && !labels[nrow + x];
          if (free && !open) stack.push(nrow + x);
          open = free;
        }
      }
    }
    extents.push([minX, minY, maxX, maxY]);
  }

  for (const [x0, y0, x1, y1] of extents) {
    // Padded by the halo so a fill's box already covers the line edge it reaches.
    const minX = Math.max(0, x0 - HALO_PASSES);
    const minY = Math.max(0, y0 - HALO_PASSES);
    const maxX = Math.min(width - 1, x1 + HALO_PASSES);
    const maxY = Math.min(height - 1, y1 + HALO_PASSES);
    boxes.push({ x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 });
  }

  return { width, height, labels, boxes };
}

/**
 * Which pixels of `box` a fill of region `id` covers: the region itself, plus
 * ink within HALO_PASSES steps of it. Computed per fill rather than stored, so
 * a line shared by two regions reaches into whichever one is being painted.
 */
export function coverage(regions: Regions, id: number, box: Box): Uint8Array {
  const { width, labels } = regions;
  const out = new Uint8Array(box.w * box.h);
  for (let y = 0; y < box.h; y++) {
    const row = (box.y + y) * width + box.x;
    for (let x = 0; x < box.w; x++) if (labels[row + x] === id) out[y * box.w + x] = 1;
  }
  for (let pass = 0; pass < HALO_PASSES; pass++) {
    const prev = out.slice();
    for (let y = 0; y < box.h; y++) {
      const row = (box.y + y) * width + box.x;
      for (let x = 0; x < box.w; x++) {
        const i = y * box.w + x;
        if (prev[i] || labels[row + x] !== 0) continue;
        if (
          (x > 0 && prev[i - 1]) ||
          (x < box.w - 1 && prev[i + 1]) ||
          (y > 0 && prev[i - box.w]) ||
          (y < box.h - 1 && prev[i + box.w])
        ) {
          out[i] = 1;
        }
      }
    }
  }
  return out;
}

/**
 * The region under a tap. A small finger on a line still means the space next
 * to it, so ink looks outward up to `reach` pixels for the nearest region.
 */
export function regionAt(regions: Regions, x: number, y: number, reach = 8): number {
  const { width, height, labels } = regions;
  const cx = Math.round(x);
  const cy = Math.round(y);
  if (cx < 0 || cy < 0 || cx >= width || cy >= height) return 0;
  const here = cy * width + cx;
  if (labels[here]) return labels[here];

  for (let r = 1; r <= reach; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const id = labels[ny * width + nx];
        if (id) return id;
      }
    }
  }
  return 0;
}

/**
 * Paints region `id` into `pixels`, an RGBA buffer covering `box` of the page.
 * Returns how many pixels changed.
 */
export function fillRegion(
  regions: Regions,
  id: number,
  pixels: Uint8ClampedArray,
  box: Box,
  rgb: readonly [number, number, number],
): number {
  let changed = 0;
  const covered = coverage(regions, id, box);
  for (let j = 0; j < covered.length; j++) {
    if (!covered[j]) continue;
    const i = j * 4;
    pixels[i] = rgb[0];
    pixels[i + 1] = rgb[1];
    pixels[i + 2] = rgb[2];
    pixels[i + 3] = 255;
    changed++;
  }
  return changed;
}

/** Writes an alpha mask of region `id` over `box`: opaque inside, clear outside. */
export function regionMask(regions: Regions, id: number, box: Box): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(box.w * box.h * 4);
  const covered = coverage(regions, id, box);
  for (let j = 0; j < covered.length; j++) if (covered[j]) out[j * 4 + 3] = 255;
  return out;
}

/** Scales a page so its long side fits `maxSide`, never enlarging it. */
export function fitSize(width: number, height: number, maxSide: number): { w: number; h: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { w: Math.max(1, Math.round(width * scale)), h: Math.max(1, Math.round(height * scale)) };
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
