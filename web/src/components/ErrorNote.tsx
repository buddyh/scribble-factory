import { Icon } from './Icon.tsx';

/**
 * Every failure in the app surfaces through this one component, so an error is
 * always a calm sentence with an obvious next step — never a stack trace, and
 * never a toast that vanishes before it is read.
 */
export function ErrorNote({
  message,
  onRetry,
  retryLabel = 'Try again',
  onDismiss,
  tone = 'paper',
}: {
  message: string;
  onRetry?: (() => void) | undefined;
  retryLabel?: string;
  onDismiss?: (() => void) | undefined;
  tone?: 'paper' | 'desk';
}): React.ReactElement {
  return (
    <div
      role="alert"
      className={[
        'flex items-start gap-3 rounded-md border-2 border-accent/35 px-4 py-3',
        tone === 'paper' ? 'bg-accent-wash text-ink' : 'bg-paper text-ink shadow-sm',
      ].join(' ')}
    >
      <Icon name="alert" className="mt-0.5 size-5 shrink-0 text-accent-deep" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="text-sm leading-snug">{message}</p>
        {onRetry || onDismiss ? (
          <div className="flex flex-wrap gap-2">
            {onRetry ? (
              <button
                type="button"
                onClick={onRetry}
                className="rounded-sm border-2 border-accent-deep px-3 py-1 font-display text-sm font-bold text-accent-deep transition-colors duration-150 hover:bg-accent-deep hover:text-white"
              >
                {retryLabel}
              </button>
            ) : null}
            {onDismiss ? (
              <button
                type="button"
                onClick={onDismiss}
                className="rounded-sm px-3 py-1 text-sm text-ink-soft underline underline-offset-4 hover:text-ink"
              >
                Dismiss
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
