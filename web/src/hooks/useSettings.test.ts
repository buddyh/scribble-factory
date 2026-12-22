import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_SETTINGS, useSettings } from './useSettings.ts';

const KEY = 'scribble-factory:settings:v1';

beforeEach(() => {
  window.localStorage.clear();
});

describe('useSettings', () => {
  it('starts from the defaults when nothing is stored', () => {
    const { result } = renderHook(() => useSettings());
    expect(result.current.settings).toEqual(DEFAULT_SETTINGS);
  });

  it('restores what was stored', () => {
    window.localStorage.setItem(KEY, JSON.stringify({ ...DEFAULT_SETTINGS, provider: 'xai' }));

    const { result } = renderHook(() => useSettings());
    expect(result.current.settings.provider).toBe('xai');
  });

  it.each([
    ['corrupt json', '{ not json'],
    ['a bare string', '"hello"'],
    ['null', 'null'],
    ['an array', '[1,2,3]'],
  ])('falls back to the defaults for %s rather than rendering nothing', (_name, stored) => {
    window.localStorage.setItem(KEY, stored);

    const { result } = renderHook(() => useSettings());
    expect(result.current.settings).toEqual(DEFAULT_SETTINGS);
  });

  it('fills gaps in a partial record written by an older build', () => {
    window.localStorage.setItem(KEY, JSON.stringify({ provider: 'openai' }));

    const { result } = renderHook(() => useSettings());
    expect(result.current.settings.provider).toBe('openai');
    expect(result.current.settings.detail).toBe(DEFAULT_SETTINGS.detail);
    expect(result.current.settings.voiceEnabled).toBe(DEFAULT_SETTINGS.voiceEnabled);
    expect(result.current.settings.models).toEqual({});
  });

  it('persists an update', () => {
    const { result } = renderHook(() => useSettings());

    act(() => result.current.update({ detail: 'toddler' }));

    expect(result.current.settings.detail).toBe('toddler');
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? '{}').detail).toBe('toddler');
  });

  it('remembers a model per provider so switching back keeps the pick', () => {
    const { result } = renderHook(() => useSettings());

    act(() => result.current.setModelFor('openai', 'gpt-image-1-mini'));
    act(() => result.current.setModelFor('xai', 'grok-imagine-image'));

    expect(result.current.settings.models).toEqual({
      openai: 'gpt-image-1-mini',
      xai: 'grok-imagine-image',
    });
  });

  it('still works when localStorage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });

    const { result } = renderHook(() => useSettings());
    expect(result.current.settings).toEqual(DEFAULT_SETTINGS);

    // Persistence is a nicety; the app must not crash without it.
    expect(() => act(() => result.current.update({ style: 'cute' }))).not.toThrow();
    expect(result.current.settings.style).toBe('cute');
  });
});
