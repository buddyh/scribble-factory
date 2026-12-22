import type { DetailLevel, Orientation, PageStyle } from './prompt.ts';

/**
 * Display metadata for the pickable options. It lives on the server so the
 * choices and their labels have exactly one source of truth — the client renders
 * whatever `/api/config` hands it rather than keeping a parallel copy that can
 * drift out of sync with the prompt rules.
 */
export interface Choice<T extends string> {
  id: T;
  label: string;
  hint: string;
  /** Name of an icon the client knows how to draw. */
  icon: string;
}

export const DETAIL_CHOICES: readonly Choice<DetailLevel>[] = [
  { id: 'toddler', label: 'Little', hint: 'Ages 2-4 · big chunky shapes', icon: 'blob' },
  { id: 'kid', label: 'Just right', hint: 'Ages 5-8 · a simple scene', icon: 'star' },
  { id: 'bigkid', label: 'Detailed', hint: 'Most detail · a richer scene', icon: 'sparkle' },
];

export const STYLE_CHOICES: readonly Choice<PageStyle>[] = [
  { id: 'classic', label: 'Classic', hint: 'Traditional colouring book', icon: 'book' },
  { id: 'cute', label: 'Cute', hint: 'Big eyes, extra squishy', icon: 'heart' },
  { id: 'storybook', label: 'Storybook', hint: 'Warm hand-drawn feel', icon: 'moon' },
  { id: 'bold', label: 'Bold', hint: 'Thick lines, poster style', icon: 'bolt' },
  { id: 'pattern', label: 'Patterns', hint: 'Doodles and mandalas', icon: 'spiral' },
];

export const ORIENTATION_CHOICES: readonly Choice<Orientation>[] = [
  { id: 'portrait', label: 'Portrait', hint: 'Tall page', icon: 'portrait' },
  { id: 'landscape', label: 'Landscape', hint: 'Wide page', icon: 'landscape' },
  { id: 'square', label: 'Square', hint: 'Square page', icon: 'square' },
];

function pick<T extends string>(choices: readonly Choice<T>[], value: unknown, fallback: T): T {
  return choices.some((choice) => choice.id === value) ? (value as T) : fallback;
}

export const coerceDetail = (value: unknown): DetailLevel => pick(DETAIL_CHOICES, value, 'kid');
export const coerceStyle = (value: unknown): PageStyle => pick(STYLE_CHOICES, value, 'classic');
export const coerceOrientation = (value: unknown): Orientation =>
  pick(ORIENTATION_CHOICES, value, 'portrait');
