import { useEffect } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchPages } from '../api/client.ts';
import type { ColoringPage } from '../api/types.ts';
import { ColorApp } from './ColorApp.tsx';
import { startedPageIds } from './progress.ts';

vi.mock('../api/client.ts', () => ({ fetchPages: vi.fn(), describeError: String }));
vi.mock('./progress.ts', () => ({ startedPageIds: vi.fn() }));
const pendingSave = vi.hoisted(() => ({ promise: undefined as Promise<void> | undefined }));
vi.mock('./ColorScreen.tsx', () => ({
  ColorScreen: ({ page, onClose, onProgressSaved }: {
    page: ColoringPage; onClose: () => void; onProgressSaved?: () => void;
  }) => {
    useEffect(() => {
      const pending = pendingSave.promise;
      return () => { if (pending) void pending.then(() => onProgressSaved?.()); };
    }, [onProgressSaved]);
    return <div><h1>Coloring {page.subject}</h1><button onClick={onClose}>All pages</button></div>;
  },
}));

const page: ColoringPage = {
  id: 'cat', subject: 'a cat', createdAt: '2026-10-11T12:00:00Z', prompt: 'line art',
  provider: 'gemini', model: 'gemini-3.1-flash-image', detail: 'kid', style: 'classic',
  orientation: 'portrait', file: 'cat.png', mimeType: 'image/png', bytes: 100, favorite: false,
};

beforeEach(() => {
  pendingSave.promise = undefined;
  window.history.replaceState(null, '', '/color');
  vi.mocked(fetchPages).mockResolvedValue({ pages: [page] });
  vi.mocked(startedPageIds).mockResolvedValue(new Set());
});
afterEach(cleanup);

describe('tablet page navigation', () => {
  it('opens a picked page and uses browser back to return to the picker', async () => {
    render(<ColorApp />);
    fireEvent.click(await screen.findByRole('button', { name: /a cat/ }));
    expect(window.location.pathname).toBe('/color/cat');
    expect(screen.getByRole('heading', { name: 'Coloring a cat' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'All pages' }));
    await screen.findByRole('heading', { name: 'Pick a page to color' });
    expect(window.location.pathname).toBe('/color');
  });

  it('keeps a direct link inside the app even when browser history has earlier entries', async () => {
    window.history.pushState(null, '', '/somewhere-else');
    window.history.pushState(null, '', '/color/cat');
    const back = vi.spyOn(window.history, 'back');
    render(<ColorApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'All pages' }));
    expect(back).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe('/color');
    expect(screen.getByRole('heading', { name: 'Pick a page to color' })).toBeTruthy();
  });

  it('opens the picker for a malformed URL escape instead of crashing', async () => {
    window.history.replaceState(null, '', '/color/%E0%A4%A');
    render(<ColorApp />);
    expect(await screen.findByRole('button', { name: /a cat/ })).toBeTruthy();
  });

  it('puts started pictures before favorites and loads the gallery without polling', async () => {
    vi.mocked(fetchPages).mockResolvedValue({ pages: [
      { ...page, id: 'favorite', subject: 'a dog', favorite: true }, page,
    ] });
    vi.mocked(startedPageIds).mockResolvedValue(new Set(['cat']));
    render(<ColorApp />);
    await screen.findByText('Keep going');
    await waitFor(() => expect(screen.getAllByRole('button')[0]?.textContent).toBe('a cat'));
    expect(fetchPages).toHaveBeenCalledTimes(1);
  });
  it.each(['All pages', 'browser Back'])('refreshes badges after a quick exit with %s finishes saving', async (exit) => {
    let finishSave!: () => void;
    pendingSave.promise = new Promise<void>((resolve) => { finishSave = resolve; });
    vi.mocked(fetchPages).mockResolvedValue({ pages: [
      { ...page, id: 'favorite', subject: 'a dog', favorite: true }, page,
    ] });
    render(<ColorApp />);
    fireEvent.click(await screen.findByRole('button', { name: /a cat/ }));
    if (exit === 'All pages') fireEvent.click(screen.getByRole('button', { name: 'All pages' }));
    else act(() => window.history.back());
    await screen.findByRole('heading', { name: 'Pick a page to color' });
    expect(screen.queryByText('Keep going')).toBeNull();
    vi.mocked(startedPageIds).mockResolvedValue(new Set(['cat']));
    await act(async () => finishSave());
    await screen.findByText('Keep going');
    expect(screen.getAllByRole('button')[0]?.textContent).toBe('a cat');
  });

});
