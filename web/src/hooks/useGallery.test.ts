import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ColoringPage } from '../api/types.ts';
import { useGallery } from './useGallery.ts';

vi.mock('../api/client.ts', () => ({
  fetchPages: vi.fn(),
  setFavorite: vi.fn(),
  deletePage: vi.fn(),
  describeError: (error: unknown) => (error instanceof Error ? error.message : 'oops'),
}));

const { deletePage, fetchPages, setFavorite } = await import('../api/client.ts');

function page(id: string, overrides: Partial<ColoringPage> = {}): ColoringPage {
  return {
    id,
    createdAt: `2026-08-14T10:0${id}:00.000Z`,
    subject: `page ${id}`,
    prompt: 'p',
    provider: 'gemini',
    model: 'gemini-3.1-flash-image',
    detail: 'kid',
    style: 'classic',
    orientation: 'portrait',
    file: `${id}.png`,
    mimeType: 'image/png',
    bytes: 10,
    favorite: false,
    ...overrides,
  };
}

beforeEach(() => {
  vi.mocked(fetchPages).mockResolvedValue({ pages: [page('2'), page('1')] });
  vi.mocked(setFavorite).mockResolvedValue({ page: page('1', { favorite: true }) });
  vi.mocked(deletePage).mockResolvedValue(undefined);
});

describe('useGallery', () => {
  it('loads once on mount and does not poll', async () => {
    const { result } = renderHook(() => useGallery());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.pages).toHaveLength(2);
    expect(fetchPages).toHaveBeenCalledTimes(1);

    // Give any stray interval a chance to fire.
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(fetchPages).toHaveBeenCalledTimes(1);
  });

  it('prepends a new page without refetching the list', async () => {
    const { result } = renderHook(() => useGallery());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.add(page('3')));

    expect(result.current.pages[0]?.id).toBe('3');
    expect(fetchPages).toHaveBeenCalledTimes(1);
  });

  it('does not duplicate a page that is added twice', async () => {
    const { result } = renderHook(() => useGallery());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.add(page('3')));
    act(() => result.current.add(page('3')));

    expect(result.current.pages.filter((item) => item.id === '3')).toHaveLength(1);
  });

  it('shows a favourite immediately and keeps it when the server agrees', async () => {
    const { result } = renderHook(() => useGallery());
    await waitFor(() => expect(result.current.loading).toBe(false));

    const target = result.current.pages[1]!;
    act(() => result.current.toggleFavorite(target));

    expect(result.current.pages[1]?.favorite).toBe(true);
    await waitFor(() => expect(setFavorite).toHaveBeenCalledWith('1', true));
    expect(result.current.pages[1]?.favorite).toBe(true);
  });

  it('rolls the favourite back when the server rejects it', async () => {
    vi.mocked(setFavorite).mockRejectedValue(new Error('server said no'));

    const { result } = renderHook(() => useGallery());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.toggleFavorite(result.current.pages[1]!));
    expect(result.current.pages[1]?.favorite).toBe(true);

    await waitFor(() => expect(result.current.pages[1]?.favorite).toBe(false));
    expect(result.current.error).toBe('server said no');
  });

  it('restores a deleted page when the delete fails', async () => {
    vi.mocked(deletePage).mockRejectedValue(new Error('could not delete'));

    const { result } = renderHook(() => useGallery());
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => result.current.remove(result.current.pages[0]!));
    expect(result.current.pages).toHaveLength(1);

    // A failed delete must not silently lose the page from the list.
    await waitFor(() => expect(result.current.pages).toHaveLength(2));
    expect(result.current.error).toBe('could not delete');
  });

  it('surfaces a load failure instead of showing an empty gallery', async () => {
    vi.mocked(fetchPages).mockRejectedValue(new Error('offline'));

    const { result } = renderHook(() => useGallery());

    await waitFor(() => expect(result.current.error).toBe('offline'));
    expect(result.current.pages).toEqual([]);
  });

  it('refetches only when reload is called explicitly', async () => {
    const { result } = renderHook(() => useGallery());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fetchPages).toHaveBeenCalledTimes(1);

    act(() => result.current.reload());

    await waitFor(() => expect(fetchPages).toHaveBeenCalledTimes(2));
  });
});
