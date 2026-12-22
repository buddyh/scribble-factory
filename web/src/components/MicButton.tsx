import '../styles/machine.css';
import { Icon, WobbleRing } from './Icon.tsx';
import type { VoiceStatus } from '../hooks/useVoiceCapture.ts';

/** Three ink dots instead of a rotating spinner, which DESIGN.md rules out. */
function InkDots(): React.ReactElement {
  return (
    <span className="flex items-center gap-1">
      {[0, 1, 2].map((index) => (
        <span
          key={index}
          className="machine-dot size-1.5 rounded-full bg-current"
          style={{ animationDelay: `${index * 0.16}s` }}
        />
      ))}
    </span>
  );
}

/**
 * Tap to start, tap again to stop. Deliberately not press-and-hold: on a phone a
 * held button fights with scroll and text selection, and a five-year-old lets go
 * halfway through the sentence.
 *
 * The ring expands with live microphone loudness, so it is visible proof the mic
 * is actually hearing them.
 */
export function MicButton({
  status,
  level,
  onStart,
  onStop,
  disabled,
}: {
  status: VoiceStatus;
  level: number;
  onStart: () => void;
  onStop: () => void;
  disabled: boolean;
}): React.ReactElement {
  const recording = status === 'recording';
  const busy = status === 'requesting' || status === 'transcribing';

  const label = recording
    ? 'Stop recording'
    : busy
      ? status === 'requesting'
        ? 'Waiting for the microphone'
        : 'Turning your words into text'
      : 'Say what to draw';

  return (
    <div className="relative flex size-14 shrink-0 items-center justify-center">
      {recording ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-1.5 text-accent transition-transform duration-75 ease-out"
          style={{ transform: `scale(${1 + Math.min(level, 1) * 0.32})` }}
        >
          <WobbleRing className="machine-ring size-full" />
        </span>
      ) : null}

      <button
        type="button"
        onClick={recording ? onStop : onStart}
        disabled={disabled || busy}
        aria-label={label}
        aria-pressed={recording}
        className={[
          'pressable relative flex size-14 items-center justify-center rounded-full border-2 transition-colors duration-150',
          recording
            ? 'border-accent-deep bg-accent text-white'
            : 'pressable-quiet border-ink-faint bg-paper text-ink hover:border-accent hover:text-accent-deep',
          disabled || busy ? 'cursor-not-allowed opacity-50' : '',
        ].join(' ')}
      >
        {busy ? (
          <InkDots />
        ) : (
          <Icon name={recording ? 'stop' : 'mic'} className="size-6" strokeWidth={2.2} />
        )}
      </button>
    </div>
  );
}
