import { coverage, findRegions, fitSize, hexToRgb, inkMask, lineOverlay, regionAt, regionMask, type Box, type Regions } from './paint.ts';

/**
 * The imperative half of the colouring canvas. Two stacked canvases at the
 * page's working resolution: colour underneath, lines on top. Because the line
 * layer is always drawn over the colour, neither the bucket nor the brush can
 * ever paint over a line — the kid can scribble and the drawing survives.
 */

/** Long side of the working bitmap. Big enough to look crisp on a 10" tablet,
 *  small enough that a Fire tablet labels the page in well under a second. */
const MAX_SIDE = 1600;
/** Undo snapshots are raw pixels; this caps their total memory. */
const UNDO_BUDGET_BYTES = 64 * 1024 * 1024;

export interface StrokeOptions {
  color: string;
  /** Diameter in page pixels. */
  size: number;
  /** Clip the stroke to the region it started in. */
  insideLines: boolean;
}

interface Snapshot {
  box: Box;
  pixels: ImageData;
}

interface ActiveStroke {
  options: StrokeOptions;
  last: { x: number; y: number };
  /** Set when the stroke is clipped to a region. */
  clip?: { box: Box; mask: HTMLCanvasElement; scratch: HTMLCanvasElement };
}

function canvasOf(w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser cannot draw on a canvas.');
  return ctx;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('That page would not load.'));
    img.src = url;
  });
}

function intersect(a: Box, b: Box): Box | undefined {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.w, b.x + b.w) - x;
  const h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : undefined;
}

export class ColoringBoard {
  readonly width: number;
  readonly height: number;
  private readonly color: CanvasRenderingContext2D;
  private readonly regions: Regions;
  private undoStack: Snapshot[] = [];
  private stroke: ActiveStroke | undefined;

  private constructor(
    colorCanvas: HTMLCanvasElement,
    lineCanvas: HTMLCanvasElement,
    source: ImageData,
  ) {
    this.width = source.width;
    this.height = source.height;
    for (const canvas of [colorCanvas, lineCanvas]) {
      canvas.width = this.width;
      canvas.height = this.height;
    }

    this.color = context(colorCanvas);
    this.color.fillStyle = '#ffffff';
    this.color.fillRect(0, 0, this.width, this.height);
    this.color.lineCap = 'round';
    this.color.lineJoin = 'round';

    const overlay = lineOverlay(source.data, this.width, this.height);
    context(lineCanvas).putImageData(new ImageData(overlay, this.width, this.height), 0, 0);

    this.regions = findRegions(inkMask(source.data, this.width, this.height), this.width, this.height);
  }

  /** Loads a page and, if there is one, the colouring saved for it. */
  static async create(
    colorCanvas: HTMLCanvasElement,
    lineCanvas: HTMLCanvasElement,
    imageUrl: string,
    saved?: Blob,
  ): Promise<ColoringBoard> {
    const img = await loadImage(imageUrl);
    const { w, h } = fitSize(img.naturalWidth, img.naturalHeight, MAX_SIDE);
    const ctx = context(canvasOf(w, h));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const board = new ColoringBoard(colorCanvas, lineCanvas, ctx.getImageData(0, 0, w, h));
    if (saved) {
      try {
        const bitmap = await createImageBitmap(saved);
        board.color.drawImage(bitmap, 0, 0, w, h);
        bitmap.close();
      } catch {
        // A damaged save just means a fresh page.
      }
    }
    return board;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  /** Bucket fill. Returns false when the tap did not land on a fillable area. */
  fill(x: number, y: number, color: string): boolean {
    const id = regionAt(this.regions, x, y);
    const box = this.regions.boxes[id];
    if (!id || !box) return false;
    const pixels = this.color.getImageData(box.x, box.y, box.w, box.h);
    this.pushUndo({ box, pixels: new ImageData(pixels.data.slice(), box.w, box.h) });

    const [r, g, b] = hexToRgb(color);
    const covered = coverage(this.regions, id, box);
    for (let j = 0; j < covered.length; j++) {
      if (!covered[j]) continue;
      const i = j * 4;
      pixels.data[i] = r;
      pixels.data[i + 1] = g;
      pixels.data[i + 2] = b;
      pixels.data[i + 3] = 255;
    }
    this.color.putImageData(pixels, box.x, box.y);
    return true;
  }

  beginStroke(x: number, y: number, options: StrokeOptions): void {
    this.stroke = undefined;
    const id = options.insideLines ? regionAt(this.regions, x, y, 4) : 0;
    const box = id ? this.regions.boxes[id] : undefined;
    // An ink or margin start must not silently disable the selected constraint.
    if (options.insideLines && !box) return;
    this.stroke = { options, last: { x, y } };

    if (box) {
      const mask = canvasOf(box.w, box.h);
      context(mask).putImageData(new ImageData(regionMask(this.regions, id, box), box.w, box.h), 0, 0);
      this.stroke.clip = { box, mask, scratch: canvasOf(box.w, box.h) };
      this.snapshot(box);
    } else {
      this.snapshot({ x: 0, y: 0, w: this.width, h: this.height });
    }
    this.segment(x, y, x, y);
  }

  moveStroke(x: number, y: number): void {
    if (!this.stroke) return;
    const { last } = this.stroke;
    this.segment(last.x, last.y, x, y);
    this.stroke.last = { x, y };
  }

  endStroke(): void {
    this.stroke = undefined;
  }

  /** Abandons the stroke in progress, as if it never started — used when a
   *  second finger lands and the touch turns out to be a pinch. */
  cancelStroke(): void {
    if (!this.stroke) return;
    this.stroke = undefined;
    this.undo();
  }

  undo(): void {
    const last = this.undoStack.pop();
    if (last) this.color.putImageData(last.pixels, last.box.x, last.box.y);
  }

  clear(): void {
    this.snapshot({ x: 0, y: 0, w: this.width, h: this.height });
    this.color.fillStyle = '#ffffff';
    this.color.fillRect(0, 0, this.width, this.height);
  }

  /** The colour layer alone, for autosave. */
  colorLayer(): Promise<Blob> {
    return this.toBlob(this.color.canvas);
  }

  /** Colour and lines together, for saving the finished picture. */
  picture(lineCanvas: HTMLCanvasElement): Promise<Blob> {
    const out = canvasOf(this.width, this.height);
    const ctx = context(out);
    ctx.drawImage(this.color.canvas, 0, 0);
    ctx.drawImage(lineCanvas, 0, 0);
    return this.toBlob(out);
  }

  private toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not save.'))), 'image/png');
    });
  }

  private segment(x0: number, y0: number, x1: number, y1: number): void {
    const stroke = this.stroke;
    if (!stroke) return;
    const { color, size } = stroke.options;

    const draw = (ctx: CanvasRenderingContext2D, ox: number, oy: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = size;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0 - ox, y0 - oy);
      // A zero-length line with round caps still paints a dot on a tap.
      ctx.lineTo(x1 - ox + (x0 === x1 && y0 === y1 ? 0.01 : 0), y1 - oy);
      ctx.stroke();
    };

    if (!stroke.clip) {
      draw(this.color, 0, 0);
      return;
    }

    // Paint just this segment's rectangle on a scratch canvas, cut it to the
    // region's shape, then copy it across. Cost scales with the segment, not
    // with the size of the region — the sky can be huge.
    const { box, mask, scratch } = stroke.clip;
    const pad = size / 2 + 2;
    const seg = intersect(
      {
        x: Math.floor(Math.min(x0, x1) - pad),
        y: Math.floor(Math.min(y0, y1) - pad),
        w: Math.ceil(Math.abs(x1 - x0) + pad * 2) + 1,
        h: Math.ceil(Math.abs(y1 - y0) + pad * 2) + 1,
      },
      box,
    );
    if (!seg) return;
    const lx = seg.x - box.x;
    const ly = seg.y - box.y;

    const sctx = context(scratch);
    sctx.globalCompositeOperation = 'source-over';
    sctx.clearRect(lx, ly, seg.w, seg.h);
    draw(sctx, box.x, box.y);
    sctx.globalCompositeOperation = 'destination-in';
    sctx.drawImage(mask, lx, ly, seg.w, seg.h, lx, ly, seg.w, seg.h);
    sctx.globalCompositeOperation = 'source-over';
    this.color.drawImage(scratch, lx, ly, seg.w, seg.h, seg.x, seg.y, seg.w, seg.h);
  }

  private snapshot(box: Box): void {
    this.pushUndo({ box, pixels: this.color.getImageData(box.x, box.y, box.w, box.h) });
  }

  private pushUndo(snapshot: Snapshot): void {
    this.undoStack.push(snapshot);
    let bytes = this.undoStack.reduce((sum, s) => sum + s.pixels.data.byteLength, 0);
    while (bytes > UNDO_BUDGET_BYTES && this.undoStack.length > 1) {
      bytes -= (this.undoStack.shift() as Snapshot).pixels.data.byteLength;
    }
  }
}
