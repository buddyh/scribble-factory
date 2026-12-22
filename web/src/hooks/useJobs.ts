import { useCallback, useEffect, useRef, useState } from 'react';

import { describeError, generatePage } from '../api/client.ts';
import type { ColoringPage, GenerateRequest } from '../api/types.ts';

export type JobStatus = 'drawing' | 'done' | 'error' | 'stopped';

export interface Job {
  id: string;
  subject: string;
  status: JobStatus;
  startedAt: number;
  finishedAt: number | undefined;
  page: ColoringPage | undefined;
  error: string | undefined;
}

export interface JobsState {
  jobs: Job[];
  /** Jobs still on the wire, oldest first. */
  active: Job[];
  /** Starts a drawing; duplicate submit events in the same turn share one id. */
  start: (request: GenerateRequest) => string;
  /** Aborts one job. Other jobs keep running. */
  stop: (id: string) => void;
  /** Drops a finished job from the list. Running jobs are left alone. */
  dismiss: (id: string) => void;
  /** Drops every finished job, leaving whatever is still drawing. */
  clearFinished: () => void;
}

let counter = 0;
function nextId(): string {
  counter += 1;
  return `job-${counter}-${Date.now().toString(36)}`;
}

/**
 * Owns every in-flight and recently finished drawing.
 *
 * The app used to hold a single `inFlightRef` plus one AbortController, which
 * made concurrency impossible two ways: a second request was refused outright,
 * and a shared controller meant stopping one drawing would have aborted
 * whichever request happened to own the ref. Here each job carries its own
 * controller in a ref-held map, so starting a new drawing never disturbs one
 * already running and stopping one never touches its siblings.
 *
 * The server's GenerationGuard remains the real spend limit: it caps how many
 * may run at once and enforces the hourly and daily budgets. A request over the
 * ceiling comes back as a 429 and lands here as a failed job, which is the
 * honest outcome -- it is refused, not queued behind the others.
 */
export function useJobs(
  onComplete?: (page: ColoringPage) => void,
  onSettled?: () => void,
): JobsState {
  const [jobs, setJobs] = useState<Job[]>([]);
  const controllers = useRef(new Map<string, AbortController>());
  const completeRef = useRef(onComplete);
  const settledRef = useRef(onSettled);
  const submissions = useRef(new Map<string, string>());
  // Kept in a ref so a caller passing a fresh closure each render does not
  // re-create `start`, which would churn every dependent callback in the app.
  useEffect(() => {
    completeRef.current = onComplete;
    settledRef.current = onSettled;
  }, [onComplete, onSettled]);

  // Abort everything still running if the app unmounts.
  useEffect(() => {
    const running = controllers.current;
    return () => {
      for (const controller of running.values()) controller.abort();
      running.clear();
    };
  }, []);

  const settle = useCallback((id: string, patch: Partial<Job>) => {
    setJobs((existing) =>
      existing.map((job) =>
        job.id === id ? { ...job, ...patch, finishedAt: patch.finishedAt ?? Date.now() } : job,
      ),
    );
    controllers.current.delete(id);
  }, []);

  const start = useCallback(
    (request: GenerateRequest): string => {
      // React has not cleared the input yet if Enter and submit arrive in the
      // same turn. Distinct requests can overlap; a duplicate event cannot spend twice.
      const signature = JSON.stringify(request);
      const duplicate = submissions.current.get(signature);
      if (duplicate) return duplicate;
      const id = nextId();
      submissions.current.set(signature, id);
      queueMicrotask(() => submissions.current.delete(signature));
      const controller = new AbortController();
      controllers.current.set(id, controller);

      setJobs((existing) => [
        ...existing,
        {
          id,
          subject: request.subject,
          status: 'drawing',
          startedAt: Date.now(),
          finishedAt: undefined,
          page: undefined,
          error: undefined,
        },
      ]);

      generatePage(request, controller.signal)
        .then((result) => {
          if (controller.signal.aborted) return;
          settle(id, { status: 'done', page: result.page });
          completeRef.current?.(result.page);
        })
        .catch((cause: unknown) => {
          // A deliberate stop is not a failure; `stop` has already marked it.
          if (controller.signal.aborted) return;
          settle(id, { status: 'error', error: describeError(cause) });
        })
        .finally(() => {
          if (!controller.signal.aborted) settledRef.current?.();
        });

      return id;
    },
    [settle],
  );

  const stop = useCallback(
    (id: string) => {
      const controller = controllers.current.get(id);
      if (!controller) return;
      controller.abort();
      settle(id, { status: 'stopped' });
    },
    [settle],
  );

  const dismiss = useCallback((id: string) => {
    setJobs((existing) => existing.filter((job) => job.id !== id || job.status === 'drawing'));
  }, []);

  const clearFinished = useCallback(() => {
    setJobs((existing) => existing.filter((job) => job.status === 'drawing'));
  }, []);

  return {
    jobs,
    active: jobs.filter((job) => job.status === 'drawing'),
    start,
    stop,
    dismiss,
    clearFinished,
  };
}
