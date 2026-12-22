import { thumbUrlFor, type ColoringPage } from '../api/types.ts';
import { Eyebrow } from './Eyebrow.tsx';
import { ErrorNote } from './ErrorNote.tsx';
import { Icon } from './Icon.tsx';

/**
 * Everything made so far, newest first. On a phone it is a swipeable strip so it
 * never buries the compose form; from tablet up it becomes a grid.
 */
export function Gallery({
  pages,
  error,
  loading,
  onOpen,
  onToggleFavorite,
  onReload,
}: {
  pages: ColoringPage[];
  error: string | undefined;
  loading: boolean;
  onOpen: (page: ColoringPage) => void;
  onToggleFavorite: (page: ColoringPage) => void;
  onReload: () => void;
}): React.ReactElement | null {
  if (loading) return null;

  if (error) {
    return (
      <div className="desk-well w-full" data-print="hide">
        <section className="mx-auto w-full max-w-[56rem] px-4 py-10">
          <ErrorNote message={error} onRetry={onReload} tone="desk" />
        </section>
      </div>
    );
  }

  if (pages.length === 0) return null;

  return (
    <div className="desk-well w-full" data-print="hide">
      <section className="mx-auto w-full max-w-[56rem] px-4 py-12">
        <div className="mb-4 flex items-end justify-between gap-4">
          <Eyebrow tone="desk">The pile · {pages.length}</Eyebrow>
          <a
            href="/color"
            className="flex items-center gap-1.5 font-display text-sm text-on-desk-soft underline-offset-4 hover:text-accent-deep hover:underline"
          >
            <Icon name="brush" className="size-4" />
            Color them on a tablet
          </a>
        </div>

        <ul className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-4 sm:overflow-visible sm:px-0 lg:grid-cols-4">
          {pages.map((page) => (
            <li
              key={page.id}
              className="paper-tilt relative w-[44vw] max-w-[11rem] shrink-0 snap-start sm:w-auto sm:max-w-none"
            >
              <button
                type="button"
                onClick={() => onOpen(page)}
                className="group block w-full overflow-hidden rounded-md border-2 border-transparent bg-paper shadow-sm transition-colors duration-150 hover:border-accent"
              >
                <img
                  src={thumbUrlFor(page)}
                  alt={page.subject}
                  loading="lazy"
                  decoding="async"
                  // Keyed off the stored shape and contained, not cropped: filling
                  // a fixed 3:4 tile would cut the sides off every landscape page
                  // and misrepresent the choice that made it.
                  className={[
                    'w-full bg-paper object-contain',
                    page.orientation === 'landscape'
                      ? 'aspect-4/3'
                      : page.orientation === 'square'
                        ? 'aspect-square'
                        : 'aspect-3/4',
                  ].join(' ')}
                />
                <span className="block truncate px-2 py-1.5 text-left text-xs text-ink">
                  {page.subject}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onToggleFavorite(page)}
                aria-label={page.favorite ? `Unstar ${page.subject}` : `Star ${page.subject}`}
                aria-pressed={page.favorite}
                className={[
                  'absolute top-1.5 right-1.5 flex size-8 items-center justify-center rounded-full border-2 backdrop-blur-none transition-colors duration-150',
                  page.favorite
                    ? 'border-accent bg-accent text-white'
                    : 'border-ink-faint bg-paper/90 text-ink-soft hover:text-accent-deep',
                ].join(' ')}
              >
                <Icon name="star" className="size-4" strokeWidth={2.2} />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
