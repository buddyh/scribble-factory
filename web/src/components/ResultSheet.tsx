import { useRef, useState } from 'react';

import { describeError, printPage } from '../api/client.ts';
import { imageUrlFor, printUrlFor, type ColoringPage } from '../api/types.ts';
import { ErrorNote } from './ErrorNote.tsx';
import { Icon } from './Icon.tsx';

const PROVIDER_NAMES: Record<ColoringPage['provider'], string> = {
  gemini: 'Gemini',
  openai: 'ChatGPT',
  xai: 'Grok',
  mock: 'Practice drawer',
};

function SheetAction({
  icon,
  label,
  onClick,
  primary = false,
  active = false,
  href,
  disabled = false,
}: {
  icon: React.ComponentProps<typeof Icon>['name'];
  label: string;
  onClick?: () => void;
  primary?: boolean;
  active?: boolean;
  href?: string;
  disabled?: boolean;
}): React.ReactElement {
  const className = [
    'pressable flex flex-1 items-center justify-center gap-2 rounded-md border-2 px-4 py-3 font-display text-base font-bold transition-colors duration-150',
    primary
      ? 'border-accent-deep bg-accent text-white hover:bg-accent-deep'
      : 'pressable-quiet ' +
        (active
          ? 'border-accent bg-accent-wash text-accent-deep'
          : 'border-ink-faint bg-paper text-ink hover:border-accent hover:text-accent-deep'),
  ].join(' ');

  if (href) {
    return (
      <a href={href} download className={className}>
        <Icon name={icon} className="size-5" strokeWidth={2.2} />
        {label}
      </a>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`${className} disabled:cursor-not-allowed disabled:opacity-60`}
    >
      <Icon name={icon} className="size-5" strokeWidth={2.2} />
      {label}
    </button>
  );
}

/**
 * The finished page, on the sheet. The `data-print` hooks are what the print
 * stylesheet keys off: this artwork is the only thing that reaches the paper.
 */
type PrintState = 'idle' | 'sending' | 'sent';

export function ResultSheet({
  page,
  onAgain,
  onToggleFavorite,
  onDelete,
  homePrinter,
}: {
  page: ColoringPage;
  onAgain: () => void;
  onToggleFavorite: () => void;
  onDelete: () => void;
  /** Name and label of the printer attached to the server, if there is one. */
  homePrinter: { name: string; label: string } | undefined;
}): React.ReactElement {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [printState, setPrintState] = useState<PrintState>('idle');
  const [printError, setPrintError] = useState<string>();
  const [sentTo, setSentTo] = useState<string>();
  // Synchronous, so an impatient double tap cannot queue two sheets.
  const printingRef = useRef(false);

  function sendToPrinter(): void {
    if (printingRef.current || !homePrinter) return;
    printingRef.current = true;
    setPrintError(undefined);
    setPrintState('sending');

    printPage(page.id, homePrinter.name)
      .then((result) => {
        setSentTo(result.label);
        setPrintState('sent');
      })
      .catch((cause: unknown) => {
        // No retry: a failed print waits for another deliberate press.
        setPrintError(describeError(cause));
        setPrintState('idle');
      })
      .finally(() => {
        printingRef.current = false;
      });
  }
  // Shown and printed from the light copy; Save still hands over the original.
  const source = printUrlFor(page);
  const original = imageUrlFor(page);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1" data-print="hide">
        <h2 className="font-display text-[clamp(1.5rem,5.5vw,2.1rem)] text-ink">{page.subject}</h2>
        <p className="eyebrow text-ink-soft">
          {PROVIDER_NAMES[page.provider]} · {page.model}
        </p>
      </div>

      <img
        src={source}
        alt={`Coloring page of ${page.subject}`}
        data-print="art"
        className="w-full rounded-md border-2 border-ink-faint bg-paper"
      />

      {printError ? (
        <div data-print="hide">
          <ErrorNote message={printError} onDismiss={() => setPrintError(undefined)} />
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2" data-print="hide">
        {homePrinter ? (
          <SheetAction
            icon={printState === 'sent' ? 'check' : 'print'}
            label={
              printState === 'sending'
                ? 'Sending…'
                : printState === 'sent'
                  ? 'Sent to the printer'
                  : `Print on ${homePrinter.label}`
            }
            onClick={sendToPrinter}
            primary
            disabled={printState === 'sending'}
          />
        ) : (
          <SheetAction icon="print" label="Print" onClick={() => window.print()} primary />
        )}
        <SheetAction icon="download" label="Save" href={original} />
      </div>

      {homePrinter ? (
        <div className="-mt-2 flex flex-wrap items-center gap-x-3 gap-y-1" data-print="hide">
          {printState === 'sent' ? (
            <p className="text-sm text-good">
              On its way to {sentTo ?? homePrinter.label}. Press again for another copy.
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => window.print()}
            className="text-sm text-ink-soft underline decoration-dotted underline-offset-4 transition-colors duration-150 hover:text-accent-deep"
          >
            Print from this device instead
          </button>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2" data-print="hide">
        <SheetAction icon="wand" label="Draw another" onClick={onAgain} />
        <SheetAction
          icon="star"
          label={page.favorite ? 'Starred' : 'Star it'}
          onClick={onToggleFavorite}
          active={page.favorite}
        />
      </div>

      <div data-print="hide">
        {confirmingDelete ? (
          <div className="flex flex-wrap items-center gap-3 rounded-md border-2 border-accent/35 bg-accent-wash px-4 py-3">
            <p className="flex-1 text-sm text-ink">Throw this page away?</p>
            <button
              type="button"
              onClick={onDelete}
              className="rounded-sm border-2 border-accent-deep px-3 py-1 font-display text-sm font-bold text-accent-deep transition-colors duration-150 hover:bg-accent-deep hover:text-white"
            >
              Throw away
            </button>
            <button
              type="button"
              onClick={() => setConfirmingDelete(false)}
              className="rounded-sm px-3 py-1 text-sm text-ink-soft underline underline-offset-4 hover:text-ink"
            >
              Keep it
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            className="inline-flex items-center gap-1.5 text-sm text-ink-soft underline decoration-dotted underline-offset-4 transition-colors duration-150 hover:text-accent-deep"
          >
            <Icon name="trash" className="size-4" />
            Throw this page away
          </button>
        )}
      </div>
    </div>
  );
}
