import { useEffect, useState } from 'react';

import '../styles/machine.css';

/**
 * The generating animation: a pencil travels a doodle's outline while the line
 * appears behind it, doodle after doodle, until the real page arrives.
 *
 * There is no progress bar. The server cannot tell us how far along a generation
 * is, so a bar would be a lie; an elapsed counter and a rotating status line are
 * honest about "this takes a while" without pretending to know more.
 */

interface Doodle {
  /** The outline the pencil traces. Carries pathLength=1 so timing is uniform. */
  lead: string;
  /** Details drawn in after the lead, purely for charm. */
  extras: string[];
  confetti: [number, number][];
}

const DOODLES: Doodle[] = [
  {
    lead: 'M100 18 L122.4 74.6 L183 78.4 L136.2 116.8 L151.6 175.4 L100 143.2 L48.4 175.4 L63.8 116.8 L17 78.4 L77.6 74.6 Z',
    extras: ['M88 96 h24', 'M94 112 q6 8 12 0'],
    confetti: [
      [30, 40],
      [172, 46],
      [160, 168],
    ],
  },
  {
    lead: 'M36 108 L100 50 L164 108 L164 174 L36 174 Z',
    extras: ['M84 174 L84 128 L116 128 L116 174', 'M126 78 L126 52 L148 52 L148 96', 'M52 122 h22 v22 h-22 z'],
    confetti: [
      [24, 60],
      [178, 74],
      [100, 26],
    ],
  },
  {
    lead: 'M26 100 C56 44 132 44 156 100 C132 156 56 156 26 100 Z',
    extras: ['M156 100 L190 66 L190 134 Z', 'M62 86 a7 7 0 1 0 0.1 0', 'M96 74 q14 26 0 52'],
    confetti: [
      [34, 40],
      [168, 40],
      [40, 164],
    ],
  },
  {
    lead: 'M100 20 C132 56 142 102 138 142 L62 142 C58 102 68 56 100 20 Z',
    extras: [
      'M62 114 L28 158 L62 148 Z',
      'M138 114 L172 158 L138 148 Z',
      'M100 80 m-17 0 a17 17 0 1 0 34 0 a17 17 0 1 0 -34 0',
      'M80 142 C88 168 92 178 100 188 C108 178 112 168 120 142',
    ],
    confetti: [
      [30, 46],
      [174, 52],
      [154, 178],
    ],
  },
  {
    lead: 'M100 46 C142 46 168 78 168 116 C168 156 138 178 100 178 C62 178 32 156 32 116 C32 78 58 46 100 46 Z',
    extras: [
      'M48 66 L38 24 L78 50 Z',
      'M152 66 L162 24 L122 50 Z',
      'M76 108 a6 6 0 1 0 0.1 0',
      'M124 108 a6 6 0 1 0 0.1 0',
      'M100 128 l-8 8 h16 z',
      'M100 136 q0 12 -14 14 M100 136 q0 12 14 14',
      'M20 118 h34 M20 132 h34 M146 118 h34 M146 132 h34',
    ],
    confetti: [
      [22, 168],
      [180, 166],
      [100, 194],
    ],
  },
];

const STATUS_LINES = [
  'Sharpening the pencils…',
  'Mixing up the blackest ink…',
  'Drawing the big shapes first…',
  'Tracing all the outlines…',
  'Rubbing out the smudges…',
  'Checking every line joins up…',
  'Leaving lots of white to colour…',
  'Almost ready to print…',
];

const DOODLE_MS = 4200;
const STATUS_MS = 3400;

export function DrawingMachine({ subject }: { subject: string }): React.ReactElement {
  const [doodleIndex, setDoodleIndex] = useState(0);
  const [statusIndex, setStatusIndex] = useState(0);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const doodleTimer = setInterval(() => {
      setDoodleIndex((current) => (current + 1) % DOODLES.length);
    }, DOODLE_MS);
    const statusTimer = setInterval(() => {
      // Holds on the last line rather than looping back to "sharpening the
      // pencils", which would read as if it had started over.
      setStatusIndex((current) => Math.min(current + 1, STATUS_LINES.length - 1));
    }, STATUS_MS);
    const tick = setInterval(() => setSeconds((value) => value + 1), 1000);

    return () => {
      clearInterval(doodleTimer);
      clearInterval(statusTimer);
      clearInterval(tick);
    };
  }, []);

  const doodle = DOODLES[doodleIndex] ?? DOODLES[0]!;
  const status = STATUS_LINES[statusIndex] ?? STATUS_LINES[0]!;

  return (
    <div className="flex flex-col items-center gap-6 px-6 py-10 sm:py-14">
      <div className="relative w-full max-w-[19rem]">
        <svg
          // Remounting on each doodle restarts the CSS animations from zero.
          key={doodleIndex}
          viewBox="-10 -10 220 220"
          className="w-full text-ink"
          fill="none"
          stroke="currentColor"
          strokeWidth={5}
          strokeLinecap="round"
          strokeLinejoin="round"
          role="img"
          aria-label="Drawing your page"
        >
          <path
            d={doodle.lead}
            pathLength={1}
            className="machine-stroke"
            style={{ ['--machine-duration' as string]: '2.6s' }}
          />
          {doodle.extras.map((extra, index) => (
            <path
              key={extra}
              d={extra}
              pathLength={1}
              strokeWidth={4}
              className="machine-stroke"
              style={{
                ['--machine-duration' as string]: '0.8s',
                ['--machine-delay' as string]: `${2.4 + index * 0.35}s`,
              }}
            />
          ))}

          {doodle.confetti.map(([x, y], index) => (
            <g
              key={`${x}-${y}`}
              className="machine-confetti"
              style={{
                ['--machine-delay' as string]: `${1 + index * 0.5}s`,
                transformOrigin: `${x}px ${y}px`,
              }}
              stroke={
                ['var(--color-accent)', 'var(--color-crayon-teal)', 'var(--color-crayon-marigold)'][
                  index % 3
                ]
              }
              strokeWidth={4}
            >
              <path d={`M${x - 7} ${y} h14`} />
              <path d={`M${x} ${y - 7} v14`} />
            </g>
          ))}

          {/* The pencil rides the same path the line is drawing along. */}
          <g
            className="machine-pencil"
            style={{
              offsetPath: `path("${doodle.lead}")`,
              ['--machine-duration' as string]: '2.6s',
            }}
          >
            <g transform="translate(-2 -30) rotate(24)" stroke="var(--color-ink)" strokeWidth={4}>
              <path d="M6 0 L14 0 L14 20 L10 27 L6 20 Z" fill="var(--color-crayon-marigold)" />
              <path d="M6 20 L14 20" />
              <path d="M10 27 L10 22" stroke="var(--color-accent)" strokeWidth={5} />
            </g>
          </g>
        </svg>
      </div>

      <div className="flex flex-col items-center gap-2 text-center">
        <p key={status} className="machine-status font-display text-xl text-ink sm:text-2xl">
          {status}
        </p>
        <p className="max-w-[26rem] text-sm text-ink-soft">
          Drawing <span className="font-bold text-ink">{subject}</span>
        </p>
        <p className="eyebrow text-ink-soft/80" aria-live="off">
          {seconds}s · usually 15-45s
        </p>
      </div>

      {/* One polite announcement for screen readers instead of a chatty live region. */}
      <span className="sr-only" role="status">
        Drawing your coloring page. This usually takes under a minute.
      </span>
    </div>
  );
}
