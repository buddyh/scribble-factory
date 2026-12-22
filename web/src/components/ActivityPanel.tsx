import { useCallback, useEffect, useState } from 'react';

import { clearActivity, describeError, fetchActivity } from '../api/client.ts';
import type { ActivityEvent } from '../api/types.ts';
import { ErrorNote } from './ErrorNote.tsx';
import { Eyebrow } from './Eyebrow.tsx';
import { Icon } from './Icon.tsx';

const KIND_LABEL: Record<ActivityEvent['kind'], string> = {
  generate: 'Draw',
  transcribe: 'Voice',
  print: 'Print',
};

function when(iso: string): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime())
    ? iso
    : at.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
      });
}

function CopyButton({ text, label }: { text: string; label: string }): React.ReactElement {
  const [copied, setCopied] = useState(false);

  function copy(): void {
    // The clipboard API needs a secure context, which the LAN URL is not.
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      })
      .catch(() => setCopied(false));
  }

  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex items-center gap-1 rounded-sm border border-ink-faint px-2 py-0.5 font-micro text-[0.65rem] tracking-wider uppercase text-ink-soft transition-colors duration-150 hover:border-accent hover:text-accent-deep"
    >
      <Icon name={copied ? 'check' : 'download'} className="size-3" />
      {copied ? 'Copied' : label}
    </button>
  );
}

function Block({ title, body }: { title: string; body: string }): React.ReactElement {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <span className="font-micro text-[0.65rem] tracking-wider text-ink-soft uppercase">
          {title}
        </span>
        <CopyButton text={body} label="Copy" />
      </div>
      <pre className="max-h-64 overflow-auto rounded-sm bg-desk-deep/60 p-3 font-micro text-[0.7rem] leading-relaxed whitespace-pre-wrap text-ink">
        {body}
      </pre>
    </div>
  );
}

function Entry({ event }: { event: ActivityEvent }): React.ReactElement {
  const [open, setOpen] = useState(false);

  return (
    <li className="rounded-md border-2 border-ink-faint">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-3 py-2 text-left"
      >
        <span
          aria-hidden="true"
          className={`size-2 shrink-0 rounded-full ${event.ok ? 'bg-good' : 'bg-accent'}`}
        />
        <span className="font-micro text-[0.65rem] tracking-wider text-ink-soft uppercase">
          {KIND_LABEL[event.kind]}
        </span>
        <span className="min-w-0 flex-1 truncate text-sm text-ink">
          {event.subject ?? event.result ?? event.error ?? event.provider}
        </span>
        <span className="shrink-0 font-micro text-[0.65rem] text-ink-faint">
          {(event.ms / 1000).toFixed(1)}s
        </span>
        <Icon
          name="again"
          className={`size-4 shrink-0 text-ink-faint transition-transform duration-150 ${open ? 'rotate-90' : ''}`}
        />
      </button>

      {open ? (
        <div className="flex flex-col gap-3 border-t-2 border-ink-faint px-3 py-3">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-micro text-[0.7rem]">
            <dt className="text-ink-soft">When</dt>
            <dd className="text-ink">{when(event.at)}</dd>
            <dt className="text-ink-soft">Provider</dt>
            <dd className="text-ink">
              {event.provider}
              {event.model ? ` · ${event.model}` : ''}
            </dd>
            {event.options ? (
              <>
                <dt className="text-ink-soft">Settings</dt>
                <dd className="text-ink">
                  {Object.entries(event.options)
                    .map(([key, value]) => `${key}=${value}`)
                    .join('  ')}
                </dd>
              </>
            ) : null}
            <dt className="text-ink-soft">Outcome</dt>
            <dd className={event.ok ? 'text-good' : 'text-accent-deep'}>
              {event.ok ? 'ok' : 'failed'}
              {event.status === undefined ? '' : ` · HTTP ${event.status}`}
            </dd>
          </dl>

          {event.error ? (
            <p className="rounded-sm bg-accent-wash px-3 py-2 text-sm text-ink">{event.error}</p>
          ) : null}

          {event.prompt ? <Block title="Full prompt sent" body={event.prompt} /> : null}

          {event.call ? (
            <Block
              title="API request"
              body={[
                `${event.call.method} ${event.call.endpoint}`,
                ...Object.entries(event.call.headers).map(([key, value]) => `${key}: ${value}`),
                '',
                JSON.stringify(event.call.body, null, 2),
              ].join('\n')}
            />
          ) : null}

          {event.result ? <Block title="Response" body={event.result} /> : null}
        </div>
      ) : null}
    </li>
  );
}

/**
 * Every outbound call this server has made, with the whole prompt and the
 * literal request body. Loaded when the panel is opened and on demand after
 * that — never polled.
 */
export function ActivityPanel({ open }: { open: boolean }): React.ReactElement {
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [error, setError] = useState<string>();
  const [loaded, setLoaded] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Fetch only while the sheet is actually showing, and only when asked.
  // State is set from the promise callbacks rather than synchronously in the
  // effect body, which would cascade an extra render.
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    let active = true;

    fetchActivity(50, controller.signal)
      .then((result) => {
        if (active) setEvents(result.events);
      })
      .catch((cause: unknown) => {
        if (active && !controller.signal.aborted) setError(describeError(cause));
      })
      .finally(() => {
        if (active) setLoaded(true);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [open, attempt]);

  const load = useCallback(() => {
    setError(undefined);
    setLoaded(false);
    setAttempt((n) => n + 1);
  }, []);

  function handleClear(): void {
    clearActivity()
      .then(() => setEvents([]))
      .catch((cause: unknown) => setError(describeError(cause)));
  }

  return (
    <section>
      <div className="mb-3 flex items-end justify-between gap-3">
        <Eyebrow>Activity log</Eyebrow>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={load}
            className="font-micro text-[0.65rem] tracking-wider text-ink-soft uppercase underline underline-offset-4 hover:text-accent-deep"
          >
            Refresh
          </button>
          {events.length > 0 ? (
            <button
              type="button"
              onClick={handleClear}
              className="font-micro text-[0.65rem] tracking-wider text-ink-soft uppercase underline underline-offset-4 hover:text-accent-deep"
            >
              Clear
            </button>
          ) : null}
        </div>
      </div>

      <p className="mb-3 text-sm text-ink-soft">
        Every call this server makes, with the full prompt and the exact request body. API keys are
        never recorded.
      </p>

      {error ? <ErrorNote message={error} onRetry={load} /> : null}

      {!loaded && events.length === 0 && !error ? (
        <p className="py-4 text-sm text-ink-soft">Loading…</p>
      ) : events.length === 0 && !error ? (
        <p className="py-4 text-sm text-ink-soft">Nothing yet. Draw a page and it will show here.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {events.map((event) => (
            <Entry key={event.id} event={event} />
          ))}
        </ul>
      )}
    </section>
  );
}
