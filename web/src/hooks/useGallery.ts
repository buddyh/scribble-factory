import { useCallback, useEffect, useState } from 'react';

import { deletePage, describeError, fetchPages, setFavorite } from '../api/client.ts';
import type { ColoringPage } from '../api/types.ts';

export interface GalleryState {
  pages: ColoringPage[];
  error: string | undefined;
  loading: boolean;
  /** Prepends a freshly generated page without refetching the whole list. */
  add: (page: ColoringPage) => void;
  toggleFavorite: (page: ColoringPage) => void;
  remove: (page: ColoringPage) => void;
  reload: () => void;
}

/**
 * Owns the saved pages. Loaded once on mount; afterwards the list is maintained
 * locally by the same actions that changed it on the server, so a page never
 * polls and a mutation never triggers a full refetch.
 */
export function useGallery(): GalleryState {
  const [pages, setPages] = useState<ColoringPage[]>([]);
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    fetchPages(controller.signal)
      .then((result) => {
        if (active) setPages(result.pages);
      })
      .catch((cause: unknown) => {
        if (!active || controller.signal.aborted) return;
        setError(describeError(cause));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [attempt]);

  const add = useCallback((page: ColoringPage) => {
    setPages((current) => [page, ...current.filter((existing) => existing.id !== page.id)]);
  }, []);

  const toggleFavorite = useCallback((page: ColoringPage) => {
    const next = !page.favorite;
    // Optimistic, then reverted if the server disagrees — a starred page is not
    // worth a spinner.
    setPages((current) =>
      current.map((item) => (item.id === page.id ? { ...item, favorite: next } : item)),
    );
    setFavorite(page.id, next).catch((cause: unknown) => {
      setPages((current) =>
        current.map((item) => (item.id === page.id ? { ...item, favorite: page.favorite } : item)),
      );
      setError(describeError(cause));
    });
  }, []);

  const remove = useCallback((page: ColoringPage) => {
    setPages((current) => current.filter((item) => item.id !== page.id));
    deletePage(page.id).catch((cause: unknown) => {
      // Put it back where it was rather than silently losing it from the list.
      setPages((current) =>
        [page, ...current].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      );
      setError(describeError(cause));
    });
  }, []);

  // Loading and error are reset here rather than inside the effect: setting
  // state synchronously in an effect body cascades an extra render.
  const reload = useCallback(() => {
    setLoading(true);
    setError(undefined);
    setAttempt((n) => n + 1);
  }, []);

  return { pages, error, loading, add, toggleFavorite, remove, reload };
}
