import { useCallback, useEffect, useState } from 'react';

import { thumbUrlFor, type ColoringPage } from '../api/types.ts';
import { ErrorNote } from '../components/ErrorNote.tsx';
import { Eyebrow } from '../components/Eyebrow.tsx';
import { Icon } from '../components/Icon.tsx';
import { useGallery } from '../hooks/useGallery.ts';
import { ColorScreen } from './ColorScreen.tsx';
import { startedPageIds } from './progress.ts';

/**
 * The tablet colouring app, at /color. Picks a page from the pile, then colours
 * it on screen. Navigation goes through the history API so the tablet's own
 * back button returns from a picture to the pile.
 */

function pageIdFromPath(): string | undefined {
  const match = /^\/color\/([^/]+)\/?$/.exec(window.location.pathname);
  try {
    return match?.[1] ? decodeURIComponent(match[1]) : undefined;
  } catch {
    // A malformed shared link must still leave the page picker usable.
    return undefined;
  }
}

export function ColorApp(): React.ReactElement {
  const gallery = useGallery();
  const [openId, setOpenId] = useState(pageIdFromPath);
  const [started, setStarted] = useState<Set<string>>(new Set());

  const refreshStarted = useCallback(() => {
    void startedPageIds().then(setStarted);
  }, []);

  useEffect(() => {
    refreshStarted();
    const onPop = () => {
      setOpenId(pageIdFromPath());
      refreshStarted();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [refreshStarted]);

  const open = (page: ColoringPage) => {
    window.history.pushState({ fromColorPicker: true }, '', `/color/${encodeURIComponent(page.id)}`);
    setOpenId(page.id);
  };

  const close = () => {
    if (window.history.state?.fromColorPicker === true) {
      window.history.back();
    } else {
      window.history.replaceState(null, '', '/color');
      setOpenId(undefined);
      refreshStarted();
    }
  };

  const current = openId ? gallery.pages.find((p) => p.id === openId) : undefined;

  if (openId && current) {
    return <ColorScreen key={current.id} page={current} onClose={close} onProgressSaved={refreshStarted} />;
  }

  return (
    <PagePicker
      pages={gallery.pages}
      started={started}
      loading={gallery.loading}
      error={gallery.error}
      onReload={gallery.reload}
      onOpen={open}
    />
  );
}

function PagePicker({
  pages,
  started,
  loading,
  error,
  onReload,
  onOpen,
}: {
  pages: ColoringPage[];
  started: Set<string>;
  loading: boolean;
  error: string | undefined;
  onReload: () => void;
  onOpen: (page: ColoringPage) => void;
}): React.ReactElement {
  // Pictures already under way first, then favourites, then newest.
  const ordered = [...pages].sort(
    (a, b) =>
      Number(started.has(b.id)) - Number(started.has(a.id)) ||
      Number(b.favorite) - Number(a.favorite),
  );

  return (
    <main className="mx-auto w-full max-w-[72rem] px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-16">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow tone="desk">Scribble Factory</Eyebrow>
          <h1 className="mt-2 text-4xl text-on-desk sm:text-5xl">Pick a page to color</h1>
        </div>
        <a
          href="/"
          className="pressable-quiet flex items-center gap-2 rounded-full border-2 border-ink-faint bg-paper px-5 py-3 font-display text-lg text-ink"
        >
          <Icon name="wand" className="size-5" />
          Make a new page
        </a>
      </header>

      {loading && <p className="text-on-desk-soft">Finding the pages…</p>}
      {error && <ErrorNote message={error} onRetry={onReload} tone="desk" />}
      {!loading && !error && pages.length === 0 && (
        <p className="text-on-desk-soft">No pages yet. Make one first, then come back to color it.</p>
      )}

      <ul className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
        {ordered.map((page) => (
          <li key={page.id} className="paper-tilt relative">
            <button
              type="button"
              onClick={() => onOpen(page)}
              className="block w-full overflow-hidden rounded-md border-2 border-transparent bg-paper shadow-sm transition-colors duration-150 hover:border-accent active:border-accent"
            >
              <img
                src={thumbUrlFor(page)}
                alt={page.subject}
                loading="lazy"
                decoding="async"
                className={[
                  'w-full bg-paper object-contain',
                  page.orientation === 'landscape'
                    ? 'aspect-4/3'
                    : page.orientation === 'square'
                      ? 'aspect-square'
                      : 'aspect-3/4',
                ].join(' ')}
              />
              <span className="block truncate px-3 py-2 text-left text-sm text-ink">{page.subject}</span>
            </button>
            {started.has(page.id) && (
              <span className="pointer-events-none absolute top-2 left-2 flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 font-display text-xs text-white">
                <Icon name="brush" className="size-3.5" strokeWidth={2.4} />
                Keep going
              </span>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
