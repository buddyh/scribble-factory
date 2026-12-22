import { useEffect, useRef } from 'react';

import type { AppConfigResponse } from '../api/types.ts';
import type { Settings } from '../hooks/useSettings.ts';
import type { VoiceCapture } from '../hooks/useVoiceCapture.ts';
import { ChoiceRow } from './ChoiceRow.tsx';
import { ErrorNote } from './ErrorNote.tsx';
import { Icon } from './Icon.tsx';
import { MicButton } from './MicButton.tsx';

const IDEAS = [
  'a dinosaur riding a skateboard',
  'a friendly dragon having a tea party',
  'an astronaut cat on the moon',
  'a robot walking three puppies',
  'a treehouse with a rope swing',
  'a mermaid and a very silly crab',
  'a monster truck jumping over a shark',
  'a unicorn baking a birthday cake',
];

export function ComposeForm({
  config,
  settings,
  subject,
  onSubjectChange,
  onSettingsChange,
  onSubmit,
  voice,
  voiceAvailable,
  busy,
  canGenerate,
}: {
  config: AppConfigResponse;
  settings: Settings;
  subject: string;
  onSubjectChange: (next: string) => void;
  onSettingsChange: (patch: Partial<Settings>) => void;
  onSubmit: () => void;
  voice: VoiceCapture;
  voiceAvailable: boolean;
  busy: boolean;
  canGenerate: boolean;
}): React.ReactElement {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Grow with the text rather than scrolling inside a fixed box — on a phone the
  // whole request should be visible at once.
  useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${Math.min(node.scrollHeight, 260)}px`;
  }, [subject]);

  const trimmed = subject.trim();
  const ready = trimmed !== '' && canGenerate && !busy;

  function handleSubmit(event: React.FormEvent): void {
    event.preventDefault();
    if (ready) onSubmit();
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>): void {
    // Enter sends; Shift+Enter makes a new line. Matches every chat box a kid
    // has already used.
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (ready) onSubmit();
    }
  }

  function surpriseMe(): void {
    const next = IDEAS[Math.floor(Math.random() * IDEAS.length)] ?? IDEAS[0]!;
    onSubjectChange(next);
    textareaRef.current?.focus();
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <label htmlFor="subject" className="sr-only">
          What should I draw?
        </label>
        <div className="flex items-end gap-3">
          <textarea
            id="subject"
            ref={textareaRef}
            value={subject}
            onChange={(event) => onSubjectChange(event.target.value)}
            onKeyDown={handleKeyDown}
            rows={2}
            maxLength={600}
            disabled={busy}
            placeholder="A dinosaur riding a skateboard…"
            autoComplete="off"
            className="min-h-[4.5rem] flex-1 resize-none rounded-md border-2 border-ink-faint bg-transparent px-4 py-3 font-display text-[clamp(1.5rem,5vw,2.25rem)] leading-snug font-bold text-ink transition-colors duration-150 placeholder:font-normal placeholder:text-ink-faint focus:border-accent focus:outline-none disabled:opacity-60"
          />
          {voiceAvailable ? (
            <MicButton
              status={voice.status}
              level={voice.level}
              onStart={voice.start}
              onStop={voice.stop}
              disabled={busy}
            />
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={surpriseMe}
            disabled={busy}
            className="inline-flex items-center gap-1.5 text-sm text-ink-soft underline decoration-dotted underline-offset-4 transition-colors duration-150 hover:text-accent-deep disabled:opacity-50"
          >
            <Icon name="again" className="size-4" />
            Surprise me
          </button>
          {trimmed.length > 0 ? (
            <span className="eyebrow text-ink-faint">{trimmed.length}/600</span>
          ) : null}
        </div>

        {voice.error ? (
          <ErrorNote message={voice.error} onDismiss={voice.clearError} />
        ) : null}
      </div>

      <div className="flex flex-col gap-5">
        <ChoiceRow
          label="How much detail"
          name="detail"
          choices={config.detailLevels}
          value={settings.detail}
          onChange={(detail) => onSettingsChange({ detail })}
          disabled={busy}
        />
        <ChoiceRow
          label="Style"
          name="style"
          choices={config.styles}
          value={settings.style}
          onChange={(style) => onSettingsChange({ style })}
          disabled={busy}
        />
        <ChoiceRow
          label="Page shape"
          name="orientation"
          choices={config.orientations}
          value={settings.orientation}
          onChange={(orientation) => onSettingsChange({ orientation })}
          disabled={busy}
        />
      </div>

      <button
        type="submit"
        disabled={!ready}
        className="pressable flex w-full items-center justify-center gap-3 rounded-md bg-accent px-6 py-4 font-display text-[clamp(1.25rem,4.5vw,1.6rem)] font-bold text-white transition-colors duration-150 hover:bg-accent-deep disabled:cursor-not-allowed disabled:bg-ink-faint disabled:text-ink-soft disabled:shadow-none"
      >
        <Icon name="wand" className="size-6" strokeWidth={2.2} />
        Draw it
      </button>
    </form>
  );
}
