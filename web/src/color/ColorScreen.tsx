import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { imageUrlFor, type ColoringPage } from '../api/types.ts';
import { Icon, type IconName } from '../components/Icon.tsx';
import { ColoringBoard } from './board.ts';
import { clearProgress, loadProgress, saveProgress } from './progress.ts';

type Tool = 'fill' | 'brush' | 'eraser';

/** Crayon box. Ordered round the colour wheel, then skin and earth tones, then neutrals. */
const PALETTE = [
  '#e53935', '#f4511e', '#fb8c00', '#fdd835', '#c0ca33', '#7cb342',
  '#2e9e4f', '#00897b', '#29b6f6', '#1e66d0', '#283593', '#7e57c2',
  '#8e24aa', '#ec407a', '#f8bbd0', '#ffcc80', '#f1c27d', '#c68642',
  '#8d5524', '#6d4c41', '#9e9e9e', '#212121', '#ffffff',
];

/** Brush diameters, in screen pixels at the current zoom. */
const SIZES = [
  { id: 'small', px: 10, dot: 8 },
  { id: 'medium', px: 24, dot: 14 },
  { id: 'large', px: 52, dot: 22 },
] as const;

const TOOLS: { id: Tool; label: string; icon: IconName }[] = [
  { id: 'fill', label: 'Fill', icon: 'bucket' },
  { id: 'brush', label: 'Brush', icon: 'brush' },
  { id: 'eraser', label: 'Eraser', icon: 'eraser' },
];

const MAX_ZOOM = 6;
/** A tap that wanders further than this (screen px) was a drag, not a tap. */
const TAP_SLOP = 14;
/** A stroke this young when a second finger lands was really the start of a pinch. */
const PINCH_GRACE_MS = 220;
const AUTOSAVE_MS = 1200;

interface View {
  scale: number;
  x: number;
  y: number;
}

type Gesture =
  | { kind: 'idle' }
  | { kind: 'tap'; startX: number; startY: number; moved: boolean }
  | { kind: 'draw'; startedAt: number }
  | {
      kind: 'pinch';
      startDist: number;
      startMid: { x: number; y: number };
      startView: View;
    }
  /** After a pinch, ignore the remaining finger until every finger lifts. */
  | { kind: 'settling' };

export function ColorScreen({
  page,
  onClose,
  onProgressSaved,
}: {
  page: ColoringPage;
  onClose: () => void;
  onProgressSaved?: () => void;
}): React.ReactElement {
  const stageRef = useRef<HTMLDivElement>(null);
  const colorRef = useRef<HTMLCanvasElement>(null);
  const linesRef = useRef<HTMLCanvasElement>(null);
  const boardRef = useRef<ColoringBoard | undefined>(undefined);

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [tool, setTool] = useState<Tool>('fill');
  const [color, setColor] = useState('#e53935');
  const [sizeId, setSizeId] = useState<(typeof SIZES)[number]['id']>('medium');
  const [insideLines, setInsideLines] = useState(true);
  const [canUndo, setCanUndo] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [view, setViewState] = useState<View>({ scale: 1, x: 0, y: 0 });
  const [fit, setFit] = useState({ w: 0, h: 0, left: 0, top: 0 });
  const [pageSize, setPageSize] = useState({ w: 0, h: 0 });

  // Pointer handlers read the view between renders, so it is mirrored in a ref.
  const viewRef = useRef(view);
  const setView = useCallback((next: View) => {
    viewRef.current = next;
    setViewState(next);
  }, []);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<Gesture>({ kind: 'idle' });
  const saveTimer = useRef<number | undefined>(undefined);

  // ---- loading -------------------------------------------------------------

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const colorCanvas = colorRef.current;
      const lineCanvas = linesRef.current;
      if (!colorCanvas || !lineCanvas) return;
      try {
        const saved = await loadProgress(page.id);
        if (cancelled) return;
        const board = await ColoringBoard.create(colorCanvas, lineCanvas, imageUrlFor(page), saved?.image);
        if (cancelled) return;
        boardRef.current = board;
        setPageSize({ w: board.width, h: board.height });
        setStatus('ready');
      } catch {
        if (!cancelled) setStatus('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [page]);

  // ---- saving --------------------------------------------------------------

  const saveNow = useCallback(async () => {
    window.clearTimeout(saveTimer.current);
    saveTimer.current = undefined;
    const board = boardRef.current;
    if (!board) return;
    const image = await board.colorLayer();
    await saveProgress({
      pageId: page.id,
      image,
      width: board.width,
      height: board.height,
      updatedAt: new Date().toISOString(),
    });
    // The picker may already be visible after a quick exit or browser Back.
    onProgressSaved?.();
  }, [page.id, onProgressSaved]);

  const changed = useCallback(() => {
    setCanUndo(boardRef.current?.canUndo ?? false);
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => void saveNow(), AUTOSAVE_MS);
  }, [saveNow]);

  // Flush a pending save when leaving the screen or backgrounding the tab.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden' && saveTimer.current !== undefined) void saveNow();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      if (saveTimer.current !== undefined) void saveNow();
    };
  }, [saveNow]);

  // ---- layout --------------------------------------------------------------

  // Fit the page inside the stage, letterboxed; zoom then scales from there.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage || !pageSize.w) return undefined;
    const measure = () => {
      const pad = 16;
      const sw = stage.clientWidth - pad * 2;
      const sh = stage.clientHeight - pad * 2;
      const scale = Math.min(sw / pageSize.w, sh / pageSize.h);
      const w = Math.floor(pageSize.w * scale);
      const h = Math.floor(pageSize.h * scale);
      setFit({ w, h, left: (stage.clientWidth - w) / 2, top: (stage.clientHeight - h) / 2 });
      setView({ scale: 1, x: 0, y: 0 });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [pageSize, setView]);

  // ---- input ---------------------------------------------------------------

  /** Screen point to page pixel. getBoundingClientRect already includes the zoom transform. */
  const toPage = (clientX: number, clientY: number) => {
    const canvas = colorRef.current;
    const board = boardRef.current;
    if (!canvas || !board) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * board.width,
      y: ((clientY - rect.top) / rect.height) * board.height,
    };
  };

  /** Brush diameter in page pixels, so a "medium" brush looks medium at any zoom. */
  const brushSize = () => {
    const canvas = colorRef.current;
    const board = boardRef.current;
    const px = SIZES.find((s) => s.id === sizeId)?.px ?? 24;
    if (!canvas || !board) return px;
    return (px * board.width) / canvas.getBoundingClientRect().width;
  };

  const startPinch = () => {
    const [a, b] = [...pointers.current.values()];
    const stage = stageRef.current?.getBoundingClientRect();
    if (!a || !b || !stage) return;
    gesture.current = {
      kind: 'pinch',
      startDist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      startMid: { x: (a.x + b.x) / 2 - stage.left, y: (a.y + b.y) / 2 - stage.top },
      startView: viewRef.current,
    };
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const board = boardRef.current;
    if (!board) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const g = gesture.current;

    if (pointers.current.size === 1) {
      if (tool === 'fill') {
        gesture.current = { kind: 'tap', startX: event.clientX, startY: event.clientY, moved: false };
      } else {
        const p = toPage(event.clientX, event.clientY);
        board.beginStroke(p.x, p.y, {
          color: tool === 'eraser' ? '#ffffff' : color,
          size: brushSize(),
          insideLines,
        });
        gesture.current = { kind: 'draw', startedAt: performance.now() };
      }
      return;
    }

    if (pointers.current.size === 2) {
      if (g.kind === 'draw') {
        if (performance.now() - g.startedAt < PINCH_GRACE_MS) board.cancelStroke();
        else {
          board.endStroke();
          changed();
        }
      }
      startPinch();
    }
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const g = gesture.current;
    const board = boardRef.current;

    if (g.kind === 'draw' && board) {
      // Coalesced events keep fast strokes smooth on tablets that batch input.
      const native = event.nativeEvent;
      const events = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [];
      for (const e of events.length ? events : [native]) {
        const p = toPage(e.clientX, e.clientY);
        board.moveStroke(p.x, p.y);
      }
    } else if (g.kind === 'tap') {
      if (Math.hypot(event.clientX - g.startX, event.clientY - g.startY) > TAP_SLOP) g.moved = true;
    } else if (g.kind === 'pinch') {
      const [a, b] = [...pointers.current.values()];
      const stage = stageRef.current?.getBoundingClientRect();
      if (!a || !b || !stage) return;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2 - stage.left, y: (a.y + b.y) / 2 - stage.top };
      const { startView, startMid, startDist } = g;
      const scale = Math.min(MAX_ZOOM, Math.max(1, (startView.scale * dist) / startDist));
      // Keep the point that was under the fingers under the fingers.
      const contentX = (startMid.x - startView.x) / startView.scale;
      const contentY = (startMid.y - startView.y) / startView.scale;
      setView({ scale, x: mid.x - contentX * scale, y: mid.y - contentY * scale });
    }
  };

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.delete(event.pointerId)) return;
    const g = gesture.current;
    const board = boardRef.current;
    const remaining = pointers.current.size;

    if (g.kind === 'draw' && remaining === 0 && board) {
      board.endStroke();
      changed();
    } else if (g.kind === 'tap' && remaining === 0 && board && !g.moved && event.type === 'pointerup') {
      const p = toPage(event.clientX, event.clientY);
      if (board.fill(p.x, p.y, color)) changed();
    } else if (g.kind === 'pinch') {
      // Snap back to the whole page when zoomed nearly all the way out.
      if (viewRef.current.scale < 1.05) setView({ scale: 1, x: 0, y: 0 });
      gesture.current = remaining === 0 ? { kind: 'idle' } : { kind: 'settling' };
      return;
    }
    if (remaining === 0) gesture.current = { kind: 'idle' };
  };

  // ---- actions -------------------------------------------------------------

  const undo = () => {
    boardRef.current?.undo();
    changed();
  };

  const startOver = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      window.setTimeout(() => setConfirmClear(false), 3000);
      return;
    }
    setConfirmClear(false);
    boardRef.current?.clear();
    changed();
    void clearProgress(page.id);
  };

  const savePicture = async () => {
    const board = boardRef.current;
    const lines = linesRef.current;
    if (!board || !lines) return;
    const blob = await board.picture(lines);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${page.subject.slice(0, 40).replace(/[^\w -]+/g, '').trim() || 'my-picture'}.png`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const showSizes = tool !== 'fill';
  const zoomed = view.scale > 1.01;

  return (
    <div className="color-app fixed inset-0 flex flex-col bg-desk text-on-desk select-none landscape:flex-row">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="flex items-center gap-2 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
          <ToolbarButton icon="back" label="All pages" onClick={onClose} />
          <h1 className="min-w-0 flex-1 truncate px-1 font-display text-xl">{page.subject}</h1>
          {zoomed && (
            <ToolbarButton icon="fit" label="Whole page" onClick={() => setView({ scale: 1, x: 0, y: 0 })} />
          )}
          <ToolbarButton icon="undo" label="Undo" onClick={undo} disabled={!canUndo} />
          <ToolbarButton
            icon={confirmClear ? 'check' : 'trash'}
            label={confirmClear ? 'Tap again to start over' : 'Start over'}
            onClick={startOver}
            tone={confirmClear ? 'accent' : 'quiet'}
          />
          <ToolbarButton icon="download" label="Save picture" onClick={() => void savePicture()} />
        </header>

        {/* Stage */}
        <div
          ref={stageRef}
          className="relative min-h-0 flex-1 touch-none overflow-hidden"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div
            className="absolute top-0 left-0 origin-top-left"
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
          >
            <div
              className="relative overflow-hidden rounded-sm bg-paper shadow-[var(--shadow-sheet)]"
              style={{
                width: fit.w || undefined,
                height: fit.h || undefined,
                marginLeft: fit.left,
                marginTop: fit.top,
              }}
            >
              <canvas ref={colorRef} className="absolute inset-0 size-full" />
              <canvas ref={linesRef} className="pointer-events-none absolute inset-0 size-full" />
            </div>
          </div>

          {status !== 'ready' && (
            <div className="absolute inset-0 flex items-center justify-center p-6 text-center font-display text-2xl text-on-desk-soft">
              {status === 'loading' ? 'Getting the page ready…' : 'That page would not open. Go back and pick another.'}
            </div>
          )}
        </div>
      </div>

      {/* Tool dock: along the bottom in portrait, down the side in landscape. */}
      <aside className="flex shrink-0 flex-col gap-3 border-ink-faint/60 bg-desk-deep px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] landscape:w-[15.5rem] landscape:overflow-y-auto landscape:border-l-2 portrait:border-t-2">
        <div className="flex gap-2" role="radiogroup" aria-label="Tool">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={tool === t.id}
              onClick={() => setTool(t.id)}
              className={[
                'flex flex-1 flex-col items-center gap-1 rounded-md border-2 px-2 py-2 font-display text-sm transition-colors',
                tool === t.id
                  ? 'pressable border-accent bg-accent text-white'
                  : 'pressable-quiet border-ink-faint bg-paper text-ink',
              ].join(' ')}
            >
              <Icon name={t.icon} className="size-7" />
              {t.label}
            </button>
          ))}
        </div>

        {showSizes && (
          <div className="flex items-center gap-2">
            <div className="flex flex-1 gap-2" role="radiogroup" aria-label="Brush size">
              {SIZES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={sizeId === s.id}
                  aria-label={`${s.id} brush`}
                  onClick={() => setSizeId(s.id)}
                  className={[
                    'flex h-12 flex-1 items-center justify-center rounded-md border-2',
                    sizeId === s.id ? 'border-accent bg-accent-wash' : 'border-ink-faint bg-paper',
                  ].join(' ')}
                >
                  <span
                    className="rounded-full bg-ink"
                    style={{ width: s.dot, height: s.dot, backgroundColor: tool === 'brush' ? color : undefined }}
                  />
                </button>
              ))}
            </div>
            <button
              type="button"
              aria-pressed={insideLines}
              onClick={() => setInsideLines((v) => !v)}
              className={[
                'h-12 shrink-0 rounded-md border-2 px-3 font-display text-sm leading-tight',
                insideLines ? 'border-accent bg-accent-wash text-accent-deep' : 'border-ink-faint bg-paper text-ink-soft',
              ].join(' ')}
            >
              {insideLines ? 'Inside lines' : 'Anywhere'}
            </button>
          </div>
        )}

        {tool !== 'eraser' && (
          <div
            className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-2 landscape:grid-cols-4"
            role="radiogroup"
            aria-label="Colour"
          >
            {PALETTE.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                aria-label={c}
                onClick={() => setColor(c)}
                className={[
                  'aspect-square rounded-full border-[3px] transition-transform duration-100',
                  color === c ? 'scale-110 border-ink' : 'border-ink-faint/70',
                ].join(' ')}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}

function ToolbarButton({
  icon,
  label,
  onClick,
  disabled,
  tone = 'quiet',
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: 'quiet' | 'accent';
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={[
        'flex size-12 shrink-0 items-center justify-center rounded-full border-2 transition-colors disabled:opacity-35',
        tone === 'accent'
          ? 'pressable border-accent bg-accent text-white'
          : 'pressable-quiet border-ink-faint bg-paper text-ink',
      ].join(' ')}
    >
      <Icon name={icon} className="size-6" />
    </button>
  );
}
