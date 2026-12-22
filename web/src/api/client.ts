import type {
  ActivityEvent,
  AppConfigResponse,
  ColoringPage,
  GenerateRequest,
  PrintersResponse,
  PrintJobResult,
  TranscriptionProviderId,
  UsageStats,
} from './types.ts';

/**
 * The single HTTP layer for the app. Two rules hold everywhere in this file, and
 * they are the reason it exists rather than sprinkling `fetch` through the
 * components:
 *
 *  1. Every request is bounded — by an explicit timeout, and by a caller-supplied
 *     AbortSignal so an unmount or a cancel actually stops the work.
 *  2. Nothing in here ever retries. Not on network error, not on 5xx, not on
 *     timeout. A failed call surfaces to the user and stops dead; only a
 *     deliberate press starts another one. Generation costs real money, so an
 *     automatic retry is a bug, not a resilience feature.
 */

export class ApiError extends Error {
  readonly status: number;
  readonly retryAfterSeconds: number | undefined;

  constructor(message: string, status: number, retryAfterSeconds?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** Thrown when the caller aborted deliberately; callers ignore rather than display it. */
export class AbortedError extends Error {
  constructor() {
    super('Cancelled.');
    this.name = 'AbortedError';
  }
}

const DEFAULT_TIMEOUT_MS = 20_000;
/** Image generation legitimately takes a long time; nothing else may. */
const GENERATE_TIMEOUT_MS = 210_000;
const TRANSCRIBE_TIMEOUT_MS = 90_000;

interface RequestOptions {
  method?: string;
  body?: BodyInit | undefined;
  headers?: Record<string, string>;
  timeoutMs?: number;
  signal?: AbortSignal | undefined;
}

/** Pulls the server's `error` string out of a response, whatever shape it is. */
async function messageFrom(response: Response): Promise<string> {
  const fallback = `Something went wrong (${response.status}).`;
  try {
    const text = await response.text();
    if (text.trim() === '') return fallback;
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed === 'object' && parsed !== null) {
        const value = (parsed as { error?: unknown }).error;
        if (typeof value === 'string' && value.trim() !== '') return value;
      }
    } catch {
      // A non-JSON body means something other than our API answered (a proxy,
      // an offline page). Never render that raw HTML at the user.
    }
    return fallback;
  } catch {
    return fallback;
  }
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, headers, timeoutMs = DEFAULT_TIMEOUT_MS, signal } = options;

  // The timeout and the caller's signal both have to be able to stop the request.
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const composite = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      ...(headers === undefined ? {} : { headers }),
      ...(body === undefined ? {} : { body }),
      signal: composite,
      // The gallery must never render a stale list after a delete.
      cache: 'no-store',
    });
  } catch (error) {
    if (signal?.aborted) throw new AbortedError();
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new ApiError('That took too long. Check the server and try again.', 408);
    }
    throw new ApiError("Can't reach the Scribble Factory server.", 0);
  }

  if (!response.ok) {
    const retryAfterHeader = response.headers.get('Retry-After');
    const retryAfter = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : Number.NaN;
    throw new ApiError(
      await messageFrom(response),
      response.status,
      Number.isFinite(retryAfter) ? retryAfter : undefined,
    );
  }

  if (response.status === 204) return undefined as T;

  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError('The server sent something unreadable.', 502);
  }
}

export function fetchConfig(signal?: AbortSignal): Promise<AppConfigResponse> {
  return request<AppConfigResponse>('/api/config', { signal });
}

export function fetchUsage(signal?: AbortSignal): Promise<UsageStats> {
  return request<UsageStats>('/api/usage', { signal });
}

export function fetchActivity(
  limit = 50,
  signal?: AbortSignal,
): Promise<{ events: ActivityEvent[] }> {
  return request<{ events: ActivityEvent[] }>(`/api/activity?limit=${limit}`, { signal });
}

export function clearActivity(signal?: AbortSignal): Promise<void> {
  return request<void>('/api/activity', { method: 'DELETE', signal });
}

export function fetchPrinters(signal?: AbortSignal): Promise<PrintersResponse> {
  return request<PrintersResponse>('/api/printers', { signal });
}

/**
 * Asks the server to print the page on a printer attached to it. One request,
 * no retry — a second sheet must be a second deliberate press.
 */
export function printPage(
  id: string,
  printer: string | undefined,
  signal?: AbortSignal,
): Promise<PrintJobResult> {
  return request<PrintJobResult>(`/api/pages/${encodeURIComponent(id)}/print-job`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(printer ? { printer } : {}),
    timeoutMs: 45_000,
    signal,
  });
}

export function fetchPages(signal?: AbortSignal): Promise<{ pages: ColoringPage[] }> {
  return request<{ pages: ColoringPage[] }>('/api/pages', { signal });
}

export function generatePage(
  payload: GenerateRequest,
  signal?: AbortSignal,
): Promise<{ page: ColoringPage }> {
  return request<{ page: ColoringPage }>('/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    timeoutMs: GENERATE_TIMEOUT_MS,
    signal,
  });
}

export function transcribe(
  audio: Blob,
  provider: TranscriptionProviderId,
  signal?: AbortSignal,
): Promise<{ text: string }> {
  const form = new FormData();
  // The provider field must precede the file: the server reads fields seen
  // before the file part while streaming the upload.
  form.append('provider', provider);
  form.append('file', audio, 'recording.webm');
  return request<{ text: string }>('/api/transcribe', {
    method: 'POST',
    body: form,
    timeoutMs: TRANSCRIBE_TIMEOUT_MS,
    signal,
  });
}

export function setFavorite(
  id: string,
  favorite: boolean,
  signal?: AbortSignal,
): Promise<{ page: ColoringPage }> {
  return request<{ page: ColoringPage }>(`/api/pages/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ favorite }),
    signal,
  });
}

export function deletePage(id: string, signal?: AbortSignal): Promise<void> {
  return request<void>(`/api/pages/${encodeURIComponent(id)}`, { method: 'DELETE', signal });
}

/** Turns any thrown value into a sentence safe to render. */
export function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof AbortedError) return error.message;
  if (error instanceof Error && error.message.trim() !== '') return error.message;
  return 'Something went wrong.';
}
