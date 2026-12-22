import { useCallback, useEffect, useState } from 'react';

import { describeError, fetchConfig } from '../api/client.ts';
import type { AppConfigResponse } from '../api/types.ts';

export interface ConfigState {
  config: AppConfigResponse | undefined;
  error: string | undefined;
  loading: boolean;
  /** Explicit user-triggered retry. Nothing reloads config on its own. */
  reload: () => void;
}

/**
 * Loads the server capability document exactly once per mount. There is no
 * polling and no retry loop: if it fails the UI shows a message with a button,
 * and a person decides whether to try again.
 */
export function useConfig(): ConfigState {
  const [config, setConfig] = useState<AppConfigResponse>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    fetchConfig(controller.signal)
      .then((next) => {
        if (!active) return;
        setConfig(next);
      })
      .catch((cause: unknown) => {
        if (!active || controller.signal.aborted) return;
        setError(describeError(cause));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [attempt]);

  // Loading and error are reset here rather than inside the effect: setting
  // state synchronously in an effect body cascades an extra render.
  const reload = useCallback(() => {
    setLoading(true);
    setError(undefined);
    setAttempt((n) => n + 1);
  }, []);

  return { config, error, loading, reload };
}
