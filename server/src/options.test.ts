import { describe, expect, it } from 'vitest';

import {
  coerceDetail,
  coerceOrientation,
  coerceStyle,
  DETAIL_CHOICES,
  ORIENTATION_CHOICES,
  STYLE_CHOICES,
} from './options.ts';
import { DETAIL_LEVELS, ORIENTATIONS, PAGE_STYLES } from './prompt.ts';

describe('choice lists', () => {
  it.each([
    ['detail', DETAIL_CHOICES, DETAIL_LEVELS],
    ['style', STYLE_CHOICES, PAGE_STYLES],
    ['orientation', ORIENTATION_CHOICES, ORIENTATIONS],
  ])('offers every %s the prompt builder understands', (_name, choices, declared) => {
    // TypeScript stops an unknown id being offered; this catches the other
    // direction — a level the prompt supports that the UI silently never shows.
    expect(choices.map((choice) => choice.id).sort()).toEqual([...declared].sort());
  });

  it.each([
    ['detail', DETAIL_CHOICES],
    ['style', STYLE_CHOICES],
    ['orientation', ORIENTATION_CHOICES],
  ])('gives every %s choice a label, hint and icon to render', (_name, choices) => {
    for (const choice of choices) {
      expect(choice.label).not.toBe('');
      expect(choice.hint).not.toBe('');
      expect(choice.icon).not.toBe('');
    }
  });
});

describe('coercion', () => {
  it('passes known values through', () => {
    expect(coerceDetail('toddler')).toBe('toddler');
    expect(coerceStyle('pattern')).toBe('pattern');
    expect(coerceOrientation('landscape')).toBe('landscape');
  });

  it.each([undefined, null, '', 'nonsense', 42, {}, []])(
    'falls back to a safe default for %p',
    (value) => {
      expect(coerceDetail(value)).toBe('kid');
      expect(coerceStyle(value)).toBe('classic');
      expect(coerceOrientation(value)).toBe('portrait');
    },
  );
});
