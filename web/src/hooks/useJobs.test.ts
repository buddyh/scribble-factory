import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ColoringPage, GenerateRequest } from '../api/types.ts';
import { generatePage } from '../api/client.ts';
import { useJobs } from './useJobs.ts';

vi.mock('../api/client.ts', () => ({
  generatePage: vi.fn(),
  describeError: (cause: unknown) => cause instanceof Error ? cause.message : 'Failed',
}));

const request: GenerateRequest = {
  subject: 'a cat', provider: 'gemini', model: 'gemini-3.1-flash-image',
  detail: 'kid', style: 'classic', orientation: 'portrait',
};
const page: ColoringPage = {
  ...request, id: 'cat', createdAt: '2026-10-11T12:00:00Z', prompt: 'line art',
  file: 'cat.png', mimeType: 'image/png', bytes: 100, favorite: false,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

beforeEach(() => { vi.mocked(generatePage).mockReset(); });
afterEach(cleanup);

describe('drawing jobs', () => {
  it('keeps overlapping requests and out-of-order results attached to their own rows', async () => {
    const first = deferred<{ page: ColoringPage }>();
    const second = deferred<{ page: ColoringPage }>();
    vi.mocked(generatePage).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const complete = vi.fn();
    const settled = vi.fn();
    const { result } = renderHook(() => useJobs(complete, settled));
    act(() => {
      result.current.start(request);
      result.current.start({ ...request, subject: 'a dog' });
    });
    expect(result.current.active).toHaveLength(2);
    const signals = vi.mocked(generatePage).mock.calls.map((call) => call[1]);
    expect(signals[0]).not.toBe(signals[1]);
    await act(async () => second.resolve({ page: { ...page, id: 'dog', subject: 'a dog' } }));
    expect(result.current.jobs.map((job) => job.status)).toEqual(['drawing', 'done']);
    expect(result.current.jobs[1]?.page?.id).toBe('dog');
    await act(async () => first.resolve({ page }));
    expect(result.current.active).toHaveLength(0);
    expect(result.current.jobs[0]?.page).toEqual(page);
    expect(complete).toHaveBeenCalledTimes(2);
    expect(settled).toHaveBeenCalledTimes(2);
  });

  it('deduplicates submit events in the same turn but permits a later deliberate repeat', async () => {
    vi.mocked(generatePage).mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useJobs());
    let first = '';
    act(() => {
      first = result.current.start(request);
      expect(result.current.start({ ...request })).toBe(first);
    });
    expect(generatePage).toHaveBeenCalledTimes(1);
    await act(async () => { await Promise.resolve(); });
    act(() => { expect(result.current.start(request)).not.toBe(first); });
    expect(generatePage).toHaveBeenCalledTimes(2);
  });

  it('stops only the requested job and ignores a success that arrives after stop', async () => {
    const first = deferred<{ page: ColoringPage }>();
    const second = deferred<{ page: ColoringPage }>();
    vi.mocked(generatePage).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const complete = vi.fn();
    const { result } = renderHook(() => useJobs(complete));
    act(() => {
      result.current.start(request);
      result.current.start({ ...request, subject: 'a dog' });
    });
    const id = result.current.jobs[0]!.id;
    act(() => result.current.stop(id));
    expect(vi.mocked(generatePage).mock.calls[0]?.[1]?.aborted).toBe(true);
    expect(vi.mocked(generatePage).mock.calls[1]?.[1]?.aborted).toBe(false);
    await act(async () => first.resolve({ page }));
    expect(result.current.jobs[0]?.status).toBe('stopped');
    expect(complete).not.toHaveBeenCalled();
    await act(async () => second.resolve({ page: { ...page, id: 'dog' } }));
    const completed = result.current.jobs[1]!;
    act(() => result.current.stop(completed.id));
    expect(result.current.jobs[1]?.status).toBe('done');
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it('shows a rejection once without retrying or disturbing other jobs', async () => {
    const first = deferred<{ page: ColoringPage }>();
    vi.mocked(generatePage).mockReturnValueOnce(first.promise).mockReturnValue(new Promise(() => {}));
    const settled = vi.fn();
    const { result } = renderHook(() => useJobs(undefined, settled));
    act(() => {
      result.current.start(request);
      result.current.start({ ...request, subject: 'a dog' });
    });
    await act(async () => first.reject(new Error('Too many drawings (429)')));
    expect(result.current.jobs[0]?.error).toBe('Too many drawings (429)');
    expect(result.current.active).toHaveLength(1);
    expect(generatePage).toHaveBeenCalledTimes(2);
    expect(settled).toHaveBeenCalledTimes(1);
    act(() => result.current.dismiss(result.current.active[0]!.id));
    expect(result.current.jobs).toHaveLength(2);
    act(() => result.current.clearFinished());
    expect(result.current.jobs).toHaveLength(1);
    expect(result.current.jobs[0]?.status).toBe('drawing');
  });

  it('aborts all requests on unmount and never publishes their late results', async () => {
    const pending = deferred<{ page: ColoringPage }>();
    vi.mocked(generatePage).mockReturnValue(pending.promise);
    const complete = vi.fn();
    const settled = vi.fn();
    const { result, unmount } = renderHook(() => useJobs(complete, settled));
    act(() => {
      result.current.start(request);
      result.current.start({ ...request, subject: 'a dog' });
    });
    unmount();
    for (const [, signal] of vi.mocked(generatePage).mock.calls) expect(signal?.aborted).toBe(true);
    await act(async () => pending.resolve({ page }));
    expect(complete).not.toHaveBeenCalled();
    expect(settled).not.toHaveBeenCalled();
  });
});
