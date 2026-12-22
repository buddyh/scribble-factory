import type { Job } from '../hooks/useJobs.ts';
import { Eyebrow } from './Eyebrow.tsx';
import { Icon } from './Icon.tsx';

const STATUS_LABEL: Record<Job['status'], string> = {
  drawing: 'Drawing…',
  done: 'Ready',
  error: 'Did not work',
  stopped: 'Stopped',
};

const STATUS_TONE: Record<Job['status'], string> = {
  drawing: 'text-accent-deep',
  done: 'text-ink',
  error: 'text-ink-soft',
  stopped: 'text-ink-soft',
};

function elapsed(job: Job, now: number): string {
  const end = job.finishedAt ?? now;
  const seconds = Math.max(0, Math.round((end - job.startedAt) / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
}

/**
 * Everything currently drawing, plus what has just finished.
 *
 * Several drawings can run at once, so the queue is the only place that shows
 * the whole picture -- the single result sheet can only ever show one. Finished
 * jobs stay listed until dismissed so a page that arrived while the child was
 * busy asking for the next one does not vanish unseen.
 */
export function QueuePanel({
  jobs,
  now,
  onOpen,
  onStop,
  onDismiss,
  onClearFinished,
}: {
  jobs: Job[];
  now: number;
  onOpen: (job: Job) => void;
  onStop: (id: string) => void;
  onDismiss: (id: string) => void;
  onClearFinished: () => void;
}): React.ReactElement | null {
  if (jobs.length === 0) return null;

  const drawing = jobs.filter((job) => job.status === 'drawing').length;
  const finished = jobs.length - drawing;

  return (
    <section
      className="flex flex-col gap-3 rounded-sm border-2 border-ink/15 bg-paper/60 p-4"
      aria-label="Drawing queue"
      data-print="hide"
    >
      <div className="flex items-baseline justify-between gap-3">
        <Eyebrow tone="accent">
          {drawing > 0 ? `${drawing} drawing` : 'Queue'}
          {finished > 0 ? ` · ${finished} finished` : ''}
        </Eyebrow>
        {finished > 0 ? (
          <button
            type="button"
            onClick={onClearFinished}
            className="text-xs text-ink-soft underline decoration-dotted underline-offset-4 transition-colors duration-150 hover:text-accent-deep"
          >
            Clear finished
          </button>
        ) : null}
      </div>

      <ul className="flex flex-col gap-2">
        {jobs.map((job) => (
          <li
            key={job.id}
            className="flex items-center gap-3 rounded-sm border border-ink/10 bg-white/70 px-3 py-2"
          >
            <span className={`shrink-0 ${STATUS_TONE[job.status]}`} aria-hidden="true">
              <Icon
                className="size-5"
                name={
                  job.status === 'drawing'
                    ? 'spiral'
                    : job.status === 'done'
                      ? 'check'
                      : job.status === 'error'
                        ? 'alert'
                        : 'stop'
                }
              />
            </span>

            <span className="min-w-0 flex-1">
              <span className="block truncate font-display text-ink">{job.subject}</span>
              <span className={`block font-micro text-xs ${STATUS_TONE[job.status]}`}>
                {STATUS_LABEL[job.status]} · {elapsed(job, now)}
                {job.error ? ` · ${job.error}` : ''}
              </span>
            </span>

            {job.status === 'done' && job.page ? (
              <button
                type="button"
                onClick={() => onOpen(job)}
                className="shrink-0 rounded-sm border-2 border-accent-deep px-3 py-1 font-display text-sm font-bold text-accent-deep transition-colors duration-150 hover:bg-accent-deep hover:text-white"
              >
                Open
              </button>
            ) : job.status === 'drawing' ? (
              <button
                type="button"
                onClick={() => onStop(job.id)}
                className="shrink-0 text-xs text-ink-soft underline decoration-dotted underline-offset-4 transition-colors duration-150 hover:text-accent-deep"
              >
                Stop waiting
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onDismiss(job.id)}
                aria-label={`Dismiss ${job.subject}`}
                className="shrink-0 text-ink-soft transition-colors duration-150 hover:text-accent-deep"
              >
                <Icon name="close" className="size-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
