/**
 * One inline SVG icon set, drawn in the same language as the pages the app
 * makes: 24px grid, 2px strokes, round caps and joins, no fills. Emoji are
 * banned as UI icons (DESIGN.md section 5), and nothing may load from a CDN
 * because the tailnet has no route to the internet.
 */

export type IconName =
  | 'mic'
  | 'stop'
  | 'wand'
  | 'print'
  | 'download'
  | 'star'
  | 'trash'
  | 'sliders'
  | 'close'
  | 'refresh'
  | 'check'
  | 'alert'
  | 'again'
  | 'blob'
  | 'sparkle'
  | 'book'
  | 'heart'
  | 'moon'
  | 'bolt'
  | 'spiral'
  | 'portrait'
  | 'landscape'
  | 'square'
  | 'bucket'
  | 'brush'
  | 'eraser'
  | 'undo'
  | 'back'
  | 'palette'
  | 'fit';

const PATHS: Record<IconName, string> = {
  mic: 'M12 3.5a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0v-5a3 3 0 0 1 3-3ZM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7',
  stop: 'M7.5 7.5h9v9h-9z',
  wand: 'M4 20 15 9M17.5 3v4M15.5 5h4M5 4v3M3.5 5.5h3M19 15v3M17.5 16.5h3M13.5 7.5l3 3',
  print:
    'M7 9V4h10v5M7 18H5.5A1.5 1.5 0 0 1 4 16.5v-5A1.5 1.5 0 0 1 5.5 10h13a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5H17M7 14h10v6H7z',
  download: 'M12 3.5v11M7.5 10.5 12 15l4.5-4.5M4.5 17.5v2a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-2',
  star: 'm12 3.5 2.7 5.7 6.05.8-4.42 4.06 1.12 6.14L12 17.1l-5.45 3.1 1.12-6.14L3.25 10l6.05-.8z',
  trash: 'M4.5 6.5h15M9.5 6.5V4h5v2.5M6.5 6.5 7.5 20h9l1-13.5M10 10v6M14 10v6',
  sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M8 14.5v5',
  close: 'm6 6 12 12M18 6 6 18',
  refresh: 'M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  alert: 'M12 4.5 21 19H3zM12 10v4M12 16.5v.5',
  again: 'M4.5 12a7.5 7.5 0 1 0 2.4-5.5M4.5 4.5V11h6.5',
  blob: 'M12 4c4.5 0 8 3 8 7s-3 9-8 9-8-5-8-9 3.5-7 8-7Z',
  sparkle: 'M12 3v6M12 15v6M3 12h6M15 12h6M6.5 6.5 10 10M14 14l3.5 3.5M17.5 6.5 14 10M10 14l-3.5 3.5',
  book: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H11v17H6.5A2.5 2.5 0 0 0 4 22zM20 5.5A2.5 2.5 0 0 0 17.5 3H13v17h4.5a2.5 2.5 0 0 1 2.5 2z',
  heart: 'M12 20s-7.5-4.6-7.5-9.4A4.1 4.1 0 0 1 12 8a4.1 4.1 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20Z',
  moon: 'M19 14.5A8 8 0 0 1 9.5 5a8 8 0 1 0 9.5 9.5Z',
  bolt: 'M13.5 3 5 13.5h6L10.5 21 19 10.5h-6z',
  spiral: 'M12 12a2 2 0 1 1 2.5 1.9A4.5 4.5 0 1 1 8 9.5 7 7 0 1 1 19 15',
  portrait: 'M7 3.5h10a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1Z',
  landscape: 'M4.5 7h15a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z',
  square: 'M5.5 5.5h13a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1Z',
  bucket:
    'M10.5 3.5 18 11l-6.5 6.5a2 2 0 0 1-2.8 0L4 12.8a2 2 0 0 1 0-2.8zM6 11h11.5M8 5.5 6 3.5M20 15s1.5 2 1.5 3a1.5 1.5 0 0 1-3 0c0-1 1.5-3 1.5-3Z',
  brush:
    'M19.5 4.5 11 13M9.5 13.5c-2 0-3.5 1.5-3.5 3.5 0 1.5-1 2.5-2.5 2.5 1 1 2.5 1.5 4 1.5 2.8 0 4.5-1.8 4.5-4.2 0-1.8-1-3.3-2.5-3.3Z',
  eraser: 'M8.5 20 3.8 15.3a1.5 1.5 0 0 1 0-2.1L13.2 3.8a1.5 1.5 0 0 1 2.1 0l4.9 4.9a1.5 1.5 0 0 1 0 2.1L11 20zM8.5 20H20M8 9l7 7',
  undo: 'M9 14 4.5 9.5 9 5M4.5 9.5H14a5.5 5.5 0 0 1 0 11h-3',
  back: 'M14.5 5.5 8 12l6.5 6.5',
  palette:
    'M12 3.5a8.5 8.5 0 0 0 0 17c1.4 0 2-1 2-2s-1-1.5-1-2.5 1-1.5 2-1.5h2.5a3 3 0 0 0 3-3c0-4.4-3.8-8-8.5-8ZM7.5 11.5h.01M10 7.5h.01M14.5 7.5h.01',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
};

export function isIconName(value: string): value is IconName {
  return value in PATHS;
}

interface IconProps {
  name: IconName;
  className?: string;
  strokeWidth?: number;
}

export function Icon({ name, className, strokeWidth = 2 }: IconProps): React.ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/**
 * The recording ring — the second of the two places DESIGN.md allows a
 * hand-drawn stroke. Its radius wanders between 43 and 48 so it reads as a
 * circle someone drew, not one a browser rendered; a plain scaling disc here
 * would be the same mic pulse every voice UI ships.
 */
export function WobbleRing({ className }: { className?: string }): React.ReactElement {
  return (
    <svg viewBox="0 0 100 100" fill="none" aria-hidden="true" focusable="false" className={className}>
      <path
        d="M50.0 3.5C60.5 3.7 73.1 11.3 81.0 19.0C88.9 26.8 97.3 39.6 97.4 50.0C97.5 60.4 89.4 73.7 81.5 81.5C73.6 89.4 60.4 97.0 50.0 96.9C39.6 96.8 27.3 88.5 19.3 80.7C11.3 72.9 2.4 60.4 2.2 50.0C2.0 39.6 10.1 25.8 18.0 18.0C26.0 10.3 39.5 3.3 50.0 3.5Z"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * The hand-drawn underline that sits beneath every eyebrow — one of the two
 * signature elements in DESIGN.md. Deliberately wobbly so it reads as drawn
 * rather than as a border.
 */
export function WobbleRule({ className }: { className?: string }): React.ReactElement {
  return (
    <svg
      viewBox="0 0 120 6"
      fill="none"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path
        d="M1 4.2c11-2 21.5-2.6 32.5-1.4 11 1.2 21 2.3 32 1.1 11-1.2 21.5-2.5 32.5-.9"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
