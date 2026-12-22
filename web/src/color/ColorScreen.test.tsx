import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ColoringPage } from '../api/types.ts';
import { ColoringBoard } from './board.ts';
import { ColorScreen } from './ColorScreen.tsx';
import { saveProgress } from './progress.ts';

vi.mock('./board.ts', () => ({ ColoringBoard: { create: vi.fn() } }));
vi.mock('./progress.ts', () => ({
  loadProgress: vi.fn().mockResolvedValue(undefined),
  saveProgress: vi.fn().mockResolvedValue(undefined),
  clearProgress: vi.fn().mockResolvedValue(undefined),
}));

const page: ColoringPage = {
  id: 'cat', subject: 'a cat', createdAt: '2026-10-11T12:00:00Z', prompt: 'line art',
  provider: 'gemini', model: 'gemini-3.1-flash-image', detail: 'kid', style: 'classic',
  orientation: 'portrait', file: 'cat.png', mimeType: 'image/png', bytes: 100, favorite: false,
};

const board = {
  width: 800, height: 600, canUndo: true,
  fill: vi.fn().mockReturnValue(true), beginStroke: vi.fn(), moveStroke: vi.fn(),
  endStroke: vi.fn(), cancelStroke: vi.fn(), undo: vi.fn(),
  colorLayer: vi.fn().mockResolvedValue(new Blob(['color'], { type: 'image/png' })),
};

beforeEach(() => {
  vi.mocked(ColoringBoard.create).mockResolvedValue(board as unknown as ColoringBoard);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('PointerEvent', class extends MouseEvent {
    readonly pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
    }
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600,
    toJSON: () => ({}),
  });
  Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value: vi.fn() });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

async function ready(strict = false): Promise<HTMLElement> {
  const content = <ColorScreen page={page} onClose={() => {}} />;
  const { container } = render(strict ? <StrictMode>{content}</StrictMode> : content);
  await act(async () => { await Promise.resolve(); });
  expect(screen.queryByText('Getting the page ready…')).toBeNull();
  return container.querySelector('canvas')!.parentElement!.parentElement!.parentElement!;
}

describe('tablet tools and gestures', () => {
  it('initializes one board under StrictMode and saves a filled page on leaving', async () => {
    const stage = await ready(true);
    expect(ColoringBoard.create).toHaveBeenCalledTimes(1);
    fireEvent.pointerDown(stage, { pointerId: 1, clientX: 30, clientY: 40 });
    fireEvent.pointerUp(stage, { pointerId: 1, clientX: 30, clientY: 40 });
    expect(board.fill).toHaveBeenCalledWith(30, 40, '#e53935');
    cleanup();
    await act(async () => { await Promise.resolve(); });
    expect(saveProgress).toHaveBeenCalledWith(expect.objectContaining({ pageId: 'cat', width: 800, height: 600 }));
  });

  it('passes inside-lines brush settings and exposes undo', async () => {
    const stage = await ready();
    fireEvent.click(screen.getByRole('radio', { name: 'Brush' }));
    fireEvent.pointerDown(stage, { pointerId: 1, clientX: 30, clientY: 40 });
    fireEvent.pointerMove(stage, { pointerId: 1, clientX: 50, clientY: 60 });
    fireEvent.pointerUp(stage, { pointerId: 1, clientX: 50, clientY: 60 });
    expect(board.beginStroke).toHaveBeenCalledWith(30, 40, { color: '#e53935', size: 24, insideLines: true });
    expect(board.moveStroke).toHaveBeenCalledWith(50, 60);
    expect(board.endStroke).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(board.undo).toHaveBeenCalledTimes(1);
  });

  it('treats a second finger as a pinch and prevents the remaining finger from painting', async () => {
    const stage = await ready();
    fireEvent.click(screen.getByRole('radio', { name: 'Brush' }));
    fireEvent.pointerDown(stage, { pointerId: 1, clientX: 30, clientY: 40 });
    fireEvent.pointerDown(stage, { pointerId: 2, clientX: 100, clientY: 100 });
    expect(board.cancelStroke).toHaveBeenCalledTimes(1);
    fireEvent.pointerMove(stage, { pointerId: 2, clientX: 200, clientY: 200 });
    fireEvent.pointerUp(stage, { pointerId: 2, clientX: 200, clientY: 200 });
    fireEvent.pointerMove(stage, { pointerId: 1, clientX: 60, clientY: 60 });
    fireEvent.pointerUp(stage, { pointerId: 1, clientX: 60, clientY: 60 });
    expect(board.moveStroke).not.toHaveBeenCalled();
    expect(board.fill).not.toHaveBeenCalled();
  });
  it('notifies the picker only after pending PNG encoding and progress storage finish', async () => {
    let finishEncoding!: (image: Blob) => void;
    let finishStorage!: () => void;
    const encoded = new Promise<Blob>((resolve) => { finishEncoding = resolve; });
    const stored = new Promise<void>((resolve) => { finishStorage = resolve; });
    board.colorLayer.mockReturnValueOnce(encoded);
    vi.mocked(saveProgress).mockReturnValueOnce(stored);
    const notify = vi.fn();
    const { container } = render(<ColorScreen page={page} onClose={() => {}} onProgressSaved={notify} />);
    await act(async () => { await Promise.resolve(); });
    const stage = container.querySelector('canvas')!.parentElement!.parentElement!.parentElement!;
    fireEvent.pointerDown(stage, { pointerId: 1, clientX: 30, clientY: 40 });
    fireEvent.pointerUp(stage, { pointerId: 1, clientX: 30, clientY: 40 });
    cleanup();
    expect(notify).not.toHaveBeenCalled();
    expect(saveProgress).not.toHaveBeenCalled();
    await act(async () => finishEncoding(new Blob(['color'], { type: 'image/png' })));
    expect(saveProgress).toHaveBeenCalledTimes(1);
    expect(notify).not.toHaveBeenCalled();
    await act(async () => finishStorage());
    expect(notify).toHaveBeenCalledTimes(1);
  });

});
