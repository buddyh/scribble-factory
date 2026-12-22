import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ColoringBoard } from './board.ts';

const SIDE = 25;
let contexts: ReturnType<typeof makeContext>[];

function makeContext(canvas: HTMLCanvasElement) {
  return {
    canvas, fillRect: vi.fn(), putImageData: vi.fn(), drawImage: vi.fn(),
    beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), clearRect: vi.fn(),
    getImageData: vi.fn(() => {
      const pixels = new Uint8ClampedArray(SIDE * SIDE * 4);
      for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
        const i = (y * SIDE + x) * 4;
        // A small white region surrounded by ink wider than the snap radius.
        const value = x >= 11 && x <= 13 && y >= 11 && y <= 13 ? 255 : 0;
        pixels.set([value, value, value, 255], i);
      }
      return new ImageData(pixels, SIDE, SIDE);
    }),
  };
}

beforeEach(() => {
  contexts = [];
  vi.stubGlobal('ImageData', class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  });
  vi.stubGlobal('Image', class {
    naturalWidth = SIDE;
    naturalHeight = SIDE;
    onload?: () => void;
    set src(_value: string) { queueMicrotask(() => this.onload?.()); }
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const ctx = makeContext(this);
    contexts.push(ctx);
    return ctx as unknown as CanvasRenderingContext2D;
  });
});
afterEach(() => vi.unstubAllGlobals());

async function board(): Promise<ColoringBoard> {
  const result = await ColoringBoard.create(document.createElement('canvas'), document.createElement('canvas'), '/fixture.png');
  vi.clearAllMocks();
  return result;
}

describe('inside-lines stroke starts', () => {
  it.each([
    ['brush outside the page', -20, 12, '#e53935'],
    ['eraser outside the page', -20, 12, '#ffffff'],
    ['brush on thick ink', 0, 0, '#e53935'],
    ['eraser on thick ink', 0, 0, '#ffffff'],
  ])('ignores %s even when dragged into a region', async (_name, x, y, color) => {
    const drawing = await board();
    drawing.beginStroke(x, y, { color, size: 10, insideLines: true });
    drawing.moveStroke(12, 12);
    drawing.endStroke();
    expect(drawing.canUndo).toBe(false);
    for (const ctx of contexts) {
      expect(ctx.stroke).not.toHaveBeenCalled();
      expect(ctx.getImageData).not.toHaveBeenCalled();
    }
  });

  it('does not undo an earlier stroke when an ignored start becomes a pinch', async () => {
    const drawing = await board();
    drawing.beginStroke(12, 12, { color: '#e53935', size: 10, insideLines: false });
    drawing.endStroke();
    expect(drawing.canUndo).toBe(true);
    drawing.beginStroke(-20, 12, { color: '#e53935', size: 10, insideLines: true });
    drawing.cancelStroke();
    expect(drawing.canUndo).toBe(true);
  });

  it('still permits an unrestricted stroke when inside-lines is explicitly disabled', async () => {
    const drawing = await board();
    drawing.beginStroke(-20, 12, { color: '#e53935', size: 10, insideLines: false });
    drawing.moveStroke(12, 12);
    expect(drawing.canUndo).toBe(true);
    expect(contexts[1]?.stroke).toHaveBeenCalledTimes(2);
  });
});
