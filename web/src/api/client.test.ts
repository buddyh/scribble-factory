import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  ApiError,
  deletePage,
  describeError,
  fetchConfig,
  generatePage,
  setFavorite,
  transcribe,
} from './client.ts';
import type { GenerateRequest } from './types.ts';

/**
 * The invariant these protect is a billing one: this client must issue exactly
 * one HTTP request per call, whatever comes back. An automatic retry against a
 * paid image endpoint would silently multiply the cost of every failure.
 */

const payload: GenerateRequest = {
  subject: 'a happy cat',
  provider: 'gemini',
  model: 'gemini-3.1-flash-image',
  detail: 'kid',
  style: 'classic',
  orientation: 'portrait',
};

function stub(responder: () => Promise<Response> | Response): ReturnType<typeof vi.fn> {
  const spy = vi.fn(responder);
  vi.stubGlobal('fetch', spy);
  return spy;
}

function json(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('never retries', () => {
  it.each([500, 502, 503, 504, 429, 400])('makes exactly one request on HTTP %i', async (status) => {
    const spy = stub(() => json({ error: 'nope' }, { status }));

    await expect(generatePage(payload)).rejects.toThrow(ApiError);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('makes exactly one request when the network fails outright', async () => {
    const spy = stub(() => Promise.reject(new TypeError('Failed to fetch')));

    await expect(generatePage(payload)).rejects.toThrow(/Can't reach/);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['config', () => fetchConfig()],
    ['delete', () => deletePage('abc')],
    ['favourite', () => setFavorite('abc', true)],
  ])('does not retry the %s call either', async (_name, call) => {
    const spy = stub(() => json({ error: 'nope' }, { status: 500 }));

    await expect(call()).rejects.toThrow(ApiError);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('error translation', () => {
  it("surfaces the server's message", async () => {
    stub(() => json({ error: 'That is all the drawing for today.' }, { status: 429 }));

    await expect(generatePage(payload)).rejects.toThrow('That is all the drawing for today.');
  });

  it('carries the status and Retry-After through', async () => {
    stub(() =>
      json({ error: 'slow down' }, { status: 429, headers: { 'Retry-After': '90' } }),
    );

    const error = (await generatePage(payload).catch((cause: unknown) => cause)) as ApiError;
    expect(error.status).toBe(429);
    expect(error.retryAfterSeconds).toBe(90);
  });

  it('leaves retryAfterSeconds undefined when the header is absent or junk', async () => {
    stub(() => json({ error: 'x' }, { status: 429, headers: { 'Retry-After': 'soon' } }));

    const error = (await generatePage(payload).catch((cause: unknown) => cause)) as ApiError;
    expect(error.retryAfterSeconds).toBeUndefined();
  });

  it('never renders a raw HTML body at the user', async () => {
    stub(
      () =>
        new Response('<html><body><h1>502 Bad Gateway</h1></body></html>', {
          status: 502,
          headers: { 'Content-Type': 'text/html' },
        }),
    );

    const error = (await fetchConfig().catch((cause: unknown) => cause)) as ApiError;
    expect(error.message).not.toContain('<html>');
    expect(error.message).toBe('Something went wrong (502).');
  });

  it('reports an unreadable success body rather than returning undefined', async () => {
    stub(() => new Response('not json at all', { status: 200 }));

    await expect(fetchConfig()).rejects.toThrow(/unreadable/);
  });

  it('treats 204 as success with no body', async () => {
    stub(() => new Response(null, { status: 204 }));

    await expect(deletePage('abc')).resolves.toBeUndefined();
  });
});

describe('cancellation', () => {
  it('reports a caller abort as cancelled, not as a failure', async () => {
    const controller = new AbortController();
    stub(() => {
      controller.abort();
      return Promise.reject(new DOMException('aborted', 'AbortError'));
    });

    const error = await generatePage(payload, controller.signal).catch(
      (cause: unknown) => cause,
    );
    expect(describeError(error)).toBe('Cancelled.');
  });
});

describe('request shapes', () => {
  it('sends generation as JSON to the generate endpoint', async () => {
    const spy = stub(() => json({ page: {} }));

    await generatePage(payload);

    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/generate');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual(payload);
  });

  it('puts the provider field before the file so the server sees it', async () => {
    const spy = stub(() => json({ text: 'hello' }));

    await transcribe(new Blob(['audio'], { type: 'audio/webm' }), 'openai');

    const [, init] = spy.mock.calls[0] as [string, RequestInit];
    const form = init.body as FormData;
    // The server reads fields streamed before the file part; order is load-bearing.
    expect([...form.keys()]).toEqual(['provider', 'file']);
    expect(form.get('provider')).toBe('openai');
  });

  it('never lets the browser serve a cached gallery', async () => {
    const spy = stub(() => json({ pages: [] }));

    await fetchConfig();

    const [, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(init.cache).toBe('no-store');
  });
});

describe('describeError', () => {
  it('always produces a renderable sentence', () => {
    expect(describeError(new ApiError('boom', 500))).toBe('boom');
    expect(describeError(new Error('raw'))).toBe('raw');
    expect(describeError('a string')).toBe('Something went wrong.');
    expect(describeError(undefined)).toBe('Something went wrong.');
    expect(describeError(new Error(''))).toBe('Something went wrong.');
  });
});
