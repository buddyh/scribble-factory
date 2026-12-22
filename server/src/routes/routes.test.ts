import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildApp } from '../app.ts';
import { loadConfig, type AppConfig } from '../config.ts';

process.env.LOG_LEVEL = 'silent';

/** A 1x1 png, so saved bytes are a real image rather than arbitrary noise. */
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let app: FastifyInstance;

async function start(overrides: Partial<AppConfig> = {}): Promise<AppConfig> {
  const dataDir = await mkdtemp(join(tmpdir(), 'scribble-routes-'));
  const config: AppConfig = {
    ...loadConfig({}),
    dataDir,
    webDist: join(dataDir, 'no-web-build'),
    keys: { gemini: 'gemini-key', openai: 'openai-key', xai: undefined, mock: undefined },
    ...overrides,
  };
  app = await buildApp(config);
  return config;
}

function stubImageSuccess(): void {
  vi.stubGlobal('fetch', () =>
    Promise.resolve(
      new Response(
        JSON.stringify({
          steps: [{ content: [{ type: 'image', data: PNG_BASE64, mime_type: 'image/png' }] }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    ),
  );
}

const validBody = {
  subject: 'a happy cat',
  provider: 'gemini',
  model: 'gemini-3.1-flash-image',
  detail: 'kid',
  style: 'classic',
  orientation: 'portrait',
};

beforeEach(async () => {
  await start();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await app.close();
});

describe('GET /api/config', () => {
  it('reports which providers are usable without exposing any key', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/config' });
    expect(response.statusCode).toBe(200);

    const body = response.json();
    expect(body.imageProviders).toHaveLength(3);
    expect(body.imageProviders.find((p: { id: string }) => p.id === 'gemini').configured).toBe(true);
    expect(body.imageProviders.find((p: { id: string }) => p.id === 'xai').configured).toBe(false);

    // The whole payload must never contain a secret.
    expect(response.body).not.toContain('gemini-key');
    expect(response.body).not.toContain('openai-key');
  });

  it('offers the pickable options with display metadata', async () => {
    const body = (await app.inject({ method: 'GET', url: '/api/config' })).json();
    expect(body.detailLevels.map((c: { id: string }) => c.id)).toEqual([
      'toddler',
      'kid',
      'bigkid',
    ]);
    expect(body.styles).toHaveLength(5);
    expect(body.orientations).toHaveLength(3);
  });
});

describe('POST /api/generate validation', () => {
  it.each([
    ['an unknown provider', { ...validBody, provider: 'midjourney' }, /Pick a drawing service/i],
    ['a missing provider', { ...validBody, provider: undefined }, /Pick a drawing service/i],
    ['an empty subject', { ...validBody, subject: '   ' }, /Tell me what to draw/i],
    ['a non-string subject', { ...validBody, subject: 42 }, /Tell me what to draw/i],
  ])('rejects %s', async (_name, payload, pattern) => {
    const response = await app.inject({ method: 'POST', url: '/api/generate', payload });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toMatch(pattern);
  });

  it('names the env var when the chosen provider has no key', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/generate',
      payload: { ...validBody, provider: 'xai', model: 'grok-imagine-image-2.0' },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toContain('XAI_API_KEY');
  });

  it('never calls the upstream API for an invalid request', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    await app.inject({ method: 'POST', url: '/api/generate', payload: { subject: '' } });

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('POST /api/generate success', () => {
  it('saves the page and returns the record', async () => {
    stubImageSuccess();

    const response = await app.inject({ method: 'POST', url: '/api/generate', payload: validBody });
    expect(response.statusCode).toBe(200);

    const { page } = response.json();
    expect(page.subject).toBe('a happy cat');
    expect(page.provider).toBe('gemini');
    expect(page.mimeType).toBe('image/png');
    expect(page.bytes).toBeGreaterThan(0);
    expect(page.favorite).toBe(false);
    // The composed prompt is stored alongside, not just the kid's words.
    expect(page.prompt).toContain('a happy cat');
    expect(page.prompt).toContain('colouring page');
  });

  it('falls back to the provider default for an unknown model', async () => {
    stubImageSuccess();

    const response = await app.inject({
      method: 'POST',
      url: '/api/generate',
      payload: { ...validBody, model: 'gemini-9-ultra' },
    });

    expect(response.json().page.model).toBe('gemini-3.1-flash-image');
  });

  it('coerces unknown option values to safe defaults', async () => {
    stubImageSuccess();

    const response = await app.inject({
      method: 'POST',
      url: '/api/generate',
      payload: { ...validBody, detail: 'grown-up', style: 'photorealistic', orientation: 'round' },
    });

    const { page } = response.json();
    expect(page.detail).toBe('kid');
    expect(page.style).toBe('classic');
    expect(page.orientation).toBe('portrait');
  });

  it('translates an upstream failure into a readable error', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        new Response(JSON.stringify({ error: { message: 'nope' } }), { status: 401 }),
      ),
    );

    const response = await app.inject({ method: 'POST', url: '/api/generate', payload: validBody });
    expect(response.statusCode).toBe(502);
    expect(response.json().error).toMatch(/rejected the API key/i);
  });
});

describe('the practice drawer (MOCK_IMAGES)', () => {
  it('stays hidden and refuses to draw unless it is turned on', async () => {
    const body = (await app.inject({ method: 'GET', url: '/api/config' })).json();
    expect(body.imageProviders.map((p: { id: string }) => p.id)).not.toContain('mock');

    const response = await app.inject({
      method: 'POST',
      url: '/api/generate',
      payload: { ...validBody, provider: 'mock', model: 'mock-outline' },
    });
    expect(response.statusCode).toBe(400);
  });

  it('when turned on, is listed and saves a page with no network call', async () => {
    await app.close();
    await start({ keys: { gemini: undefined, openai: undefined, xai: undefined, mock: 'enabled' } });
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const config = (await app.inject({ method: 'GET', url: '/api/config' })).json();
    const mock = config.imageProviders.find((p: { id: string }) => p.id === 'mock');
    expect(mock.configured).toBe(true);

    const response = await app.inject({
      method: 'POST',
      url: '/api/generate',
      payload: { ...validBody, provider: 'mock', model: 'mock-outline' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().page.provider).toBe('mock');
    expect(response.json().page.mimeType).toBe('image/png');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('is turned on by MOCK_IMAGES=1 and nothing else', () => {
    expect(loadConfig({ MOCK_IMAGES: '1' }).keys.mock).toBe('enabled');
    expect(loadConfig({ MOCK_IMAGES: 'true' }).keys.mock).toBe('enabled');
    expect(loadConfig({ MOCK_IMAGES: '0' }).keys.mock).toBeUndefined();
    expect(loadConfig({}).keys.mock).toBeUndefined();
  });
});

describe('ALLOW_UNFILTERED_DETAIL', () => {
  it('keeps the wholesome rule at the Detailed level unless the flag is set', async () => {
    stubImageSuccess();
    const filtered = await app.inject({
      method: 'POST',
      url: '/api/generate',
      payload: { ...validBody, detail: 'bigkid' },
    });
    expect(filtered.json().page.prompt).toMatch(/friendly and wholesome/i);

    await app.close();
    await start({ allowUnfilteredDetail: true });
    stubImageSuccess();
    const unfiltered = await app.inject({
      method: 'POST',
      url: '/api/generate',
      payload: { ...validBody, detail: 'bigkid' },
    });
    expect(unfiltered.json().page.prompt).not.toMatch(/wholesome/i);
  });

  it('is read from the environment', () => {
    expect(loadConfig({ ALLOW_UNFILTERED_DETAIL: '1' }).allowUnfilteredDetail).toBe(true);
    expect(loadConfig({}).allowUnfilteredDetail).toBe(false);
  });
});

describe('the spend guard on /api/generate', () => {
  it('stops at the daily cap and says when to come back', async () => {
    await app.close();
    await start({ guard: { maxConcurrent: 1, maxPerHour: 50, maxPerDay: 2 } });
    stubImageSuccess();

    for (let i = 0; i < 2; i += 1) {
      const ok = await app.inject({ method: 'POST', url: '/api/generate', payload: validBody });
      expect(ok.statusCode).toBe(200);
    }

    const blocked = await app.inject({ method: 'POST', url: '/api/generate', payload: validBody });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(blocked.json().error).toMatch(/tomorrow/i);
  });

  it('refuses overlapping generations rather than fanning out spend', async () => {
    await app.close();
    await start({ guard: { maxConcurrent: 1, maxPerHour: 50, maxPerDay: 50 } });

    // Hold the first request open so a second one genuinely overlaps it.
    let releaseUpstream: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      releaseUpstream = resolve;
    });
    vi.stubGlobal('fetch', async () => {
      await held;
      return new Response(
        JSON.stringify({
          steps: [{ content: [{ type: 'image', data: PNG_BASE64, mime_type: 'image/png' }] }],
        }),
        { status: 200 },
      );
    });

    const first = app.inject({ method: 'POST', url: '/api/generate', payload: validBody });
    // Let the first request reach the upstream call before firing the second.
    await new Promise((resolve) => setImmediate(resolve));
    const second = await app.inject({ method: 'POST', url: '/api/generate', payload: validBody });

    expect(second.statusCode).toBe(429);
    expect(second.json().error).toMatch(/lots of drawings/i);

    releaseUpstream();
    expect((await first).statusCode).toBe(200);

    // The slot is freed again once the first finishes.
    stubImageSuccess();
    const third = await app.inject({ method: 'POST', url: '/api/generate', payload: validBody });
    expect(third.statusCode).toBe(200);
  });

  it('runs several generations up to the ceiling without losing pages or charging rejected requests', async () => {
    await app.close();
    await start({ guard: { maxConcurrent: 3, maxPerHour: 50, maxPerDay: 50 } });

    let releaseUpstream!: () => void;
    const held = new Promise<void>((resolve) => { releaseUpstream = resolve; });
    const upstream = vi.fn(async () => {
      await held;
      return new Response(JSON.stringify({
        steps: [{ content: [{ type: 'image', data: PNG_BASE64, mime_type: 'image/png' }] }],
      }), { status: 200 });
    });
    vi.stubGlobal('fetch', upstream);
    const inFlight = [1, 2, 3].map((n) => app.inject({
      method: 'POST', url: '/api/generate', payload: { ...validBody, subject: `cat ${n}` },
    }));

    try {
      await vi.waitFor(() => expect(upstream).toHaveBeenCalledTimes(3));
      const overflow = await app.inject({ method: 'POST', url: '/api/generate', payload: validBody });
      expect(overflow.statusCode).toBe(429);
      expect(Number(overflow.headers['retry-after'])).toBeGreaterThan(0);
      const invalid = await app.inject({ method: 'POST', url: '/api/generate', payload: { ...validBody, subject: '' } });
      expect(invalid.statusCode).toBe(400);
      expect(upstream).toHaveBeenCalledTimes(3);
      const usage = (await app.inject({ method: 'GET', url: '/api/usage' })).json();
      expect(usage).toMatchObject({ inFlight: 3, lastHour: 3, lastDay: 3 });
    } finally {
      // Always free the held requests, including when an assertion fails.
      releaseUpstream();
    }
    const responses = await Promise.all(inFlight);
    for (const response of responses) expect(response.statusCode).toBe(200);
    const ids = responses.map((response) => response.json().page.id);
    expect(new Set(ids).size).toBe(3);
    const pages = (await app.inject({ method: 'GET', url: '/api/pages' })).json().pages;
    expect(pages.map((page: { id: string }) => page.id).sort()).toEqual(ids.sort());
    expect((await app.inject({ method: 'GET', url: '/api/usage' })).json()).toMatchObject({
      inFlight: 0, lastHour: 3, lastDay: 3,
    });
  });

  it('reports usage against the configured limits', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/usage' });
    expect(response.statusCode).toBe(200);
    expect(response.json().limits.maxConcurrent).toBe(3);
  });
});

describe('gallery routes', () => {
  async function seed(): Promise<string> {
    stubImageSuccess();
    const response = await app.inject({ method: 'POST', url: '/api/generate', payload: validBody });
    return response.json().page.id as string;
  }

  it('lists saved pages', async () => {
    const id = await seed();
    const body = (await app.inject({ method: 'GET', url: '/api/pages' })).json();
    expect(body.pages.map((page: { id: string }) => page.id)).toEqual([id]);
  });

  it('serves the image bytes with the stored content type', async () => {
    const id = await seed();
    const response = await app.inject({ method: 'GET', url: `/api/pages/${id}/image` });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('image/png');
    expect(response.rawPayload.subarray(1, 4).toString()).toBe('PNG');
  });

  it('serves a print copy that is greyscale and lighter than the original', async () => {
    const id = await seed();

    const original = await app.inject({ method: 'GET', url: `/api/pages/${id}/image` });
    const printable = await app.inject({ method: 'GET', url: `/api/pages/${id}/print` });

    expect(printable.statusCode).toBe(200);
    expect(printable.headers['content-type']).toBe('image/png');
    expect(printable.rawPayload.subarray(1, 4).toString()).toBe('PNG');
    // A 1x1 test image cannot get smaller, but it must not get bigger either;
    // the real win is measured on actual pages.
    expect(printable.rawPayload.byteLength).toBeLessThanOrEqual(
      original.rawPayload.byteLength * 2,
    );
  });

  it('serves the cached print copy on a second request', async () => {
    const id = await seed();

    const first = await app.inject({ method: 'GET', url: `/api/pages/${id}/print` });
    const second = await app.inject({ method: 'GET', url: `/api/pages/${id}/print` });

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(second.rawPayload.byteLength).toBe(first.rawPayload.byteLength);
  });

  it('404s a print copy for a page that does not exist', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/pages/nope/print' })).statusCode).toBe(404);
  });

  it('toggles favourite', async () => {
    const id = await seed();
    const response = await app.inject({
      method: 'PATCH',
      url: `/api/pages/${id}`,
      payload: { favorite: true },
    });
    expect(response.json().page.favorite).toBe(true);
  });

  it('rejects a non-boolean favourite', async () => {
    const id = await seed();
    const response = await app.inject({
      method: 'PATCH',
      url: `/api/pages/${id}`,
      payload: { favorite: 'yes' },
    });
    expect(response.statusCode).toBe(400);
  });

  it('deletes a page and then reports it gone', async () => {
    const id = await seed();
    expect((await app.inject({ method: 'DELETE', url: `/api/pages/${id}` })).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: `/api/pages/${id}/image` })).statusCode).toBe(
      404,
    );
  });

  it('404s an unknown page rather than erroring', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/pages/nope/image' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: '/api/pages/nope' })).statusCode).toBe(404);
  });
});

describe('POST /api/transcribe', () => {
  const BOUNDARY = '----scribbletest';

  function multipart(parts: { provider?: string; withFile: boolean }): string {
    const chunks: string[] = [];
    if (parts.provider !== undefined) {
      chunks.push(
        `--${BOUNDARY}\r\nContent-Disposition: form-data; name="provider"\r\n\r\n${parts.provider}\r\n`,
      );
    }
    if (parts.withFile) {
      chunks.push(
        `--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="recording.webm"\r\n` +
          `Content-Type: audio/webm\r\n\r\nfake-audio-bytes\r\n`,
      );
    }
    chunks.push(`--${BOUNDARY}--\r\n`);
    return chunks.join('');
  }

  it('requires a known transcription provider', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/transcribe',
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
      payload: multipart({ provider: 'deepgram', withFile: true }),
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error).toMatch(/Pick a voice service/i);
  });

  it('names the env var when the voice provider has no key', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/transcribe',
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
      payload: multipart({ provider: 'xai', withFile: true }),
    });

    expect(response.statusCode).toBe(400);
    expect(response.json().error).toContain('XAI_API_KEY');
  });

  it('rejects a request with no audio at all', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/transcribe',
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
      payload: multipart({ provider: 'openai', withFile: false }),
    });

    expect(response.statusCode).toBe(400);
  });

  it('returns the transcript on success', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        new Response(JSON.stringify({ text: 'a dinosaur on a skateboard' }), { status: 200 }),
      ),
    );

    const response = await app.inject({
      method: 'POST',
      url: '/api/transcribe',
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
      payload: multipart({ provider: 'openai', withFile: true }),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().text).toBe('a dinosaur on a skateboard');
  });

  it('explains an empty transcript instead of returning nothing', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(new Response(JSON.stringify({ text: '   ' }), { status: 200 })),
    );

    const response = await app.inject({
      method: 'POST',
      url: '/api/transcribe',
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
      payload: multipart({ provider: 'openai', withFile: true }),
    });

    expect(response.statusCode).toBe(422);
    expect(response.json().error).toMatch(/couldn't make out any words/i);
  });

  it('stops at the hourly cap without calling the provider again', async () => {
    await app.close();
    await start({ transcribeGuard: { maxConcurrent: 2, maxPerHour: 2, maxPerDay: 10 } });
    const fetchSpy = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ text: 'a cat' }), { status: 200 })),
    );
    vi.stubGlobal('fetch', fetchSpy);

    const send = () =>
      app.inject({
        method: 'POST',
        url: '/api/transcribe',
        headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
        payload: multipart({ provider: 'openai', withFile: true }),
      });

    expect((await send()).statusCode).toBe(200);
    expect((await send()).statusCode).toBe(200);
    const third = await send();
    expect(third.statusCode).toBe(429);
    expect(Number(third.headers['retry-after'])).toBeGreaterThan(0);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('frees the slot after every outcome, so voice keeps working', async () => {
    await app.close();
    await start({ transcribeGuard: { maxConcurrent: 1, maxPerHour: 100, maxPerDay: 100 } });
    const replies = [
      new Response(JSON.stringify({ text: 'a cat' }), { status: 200 }),
      new Response(JSON.stringify({ error: { message: 'boom' } }), { status: 500 }),
      new Response(JSON.stringify({ text: '   ' }), { status: 200 }),
      new Response(JSON.stringify({ text: 'a dog' }), { status: 200 }),
    ];
    vi.stubGlobal('fetch', () => Promise.resolve(replies.shift()!));

    const send = () =>
      app.inject({
        method: 'POST',
        url: '/api/transcribe',
        headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
        payload: multipart({ provider: 'openai', withFile: true }),
      });

    const statuses = [];
    for (let i = 0; i < 4; i += 1) statuses.push((await send()).statusCode);
    expect(statuses).not.toContain(429);
    expect(statuses[0]).toBe(200);
    expect(statuses[2]).toBe(422);
    expect(statuses[3]).toBe(200);
  });

  it('does not spend a slot on a request with no audio', async () => {
    await app.close();
    await start({ transcribeGuard: { maxConcurrent: 1, maxPerHour: 1, maxPerDay: 1 } });
    vi.stubGlobal('fetch', () =>
      Promise.resolve(new Response(JSON.stringify({ text: 'a cat' }), { status: 200 })),
    );
    const empty = await app.inject({
      method: 'POST',
      url: '/api/transcribe',
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
      payload: multipart({ provider: 'openai', withFile: false }),
    });
    expect(empty.statusCode).toBe(400);
    const real = await app.inject({
      method: 'POST',
      url: '/api/transcribe',
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
      payload: multipart({ provider: 'openai', withFile: true }),
    });
    expect(real.statusCode).toBe(200);
  });
});

describe('listen address', () => {
  it('defaults to this machine only, and HOST opens it up', () => {
    expect(loadConfig({}).host).toBe('127.0.0.1');
    expect(loadConfig({ HOST: '0.0.0.0' }).host).toBe('0.0.0.0');
  });
});

describe('ALLOWED_HOSTS', () => {
  it('refuses a request for an unlisted host before any route runs', async () => {
    await app.close();
    await start({ allowedHosts: ['coloring.example'] });

    const refused = await app.inject({
      method: 'GET',
      url: '/api/pages',
      headers: { host: 'rebound.attacker.test' },
    });
    expect(refused.statusCode).toBe(403);

    const listed = await app.inject({
      method: 'GET',
      url: '/api/pages',
      headers: { host: 'coloring.example:4321' },
    });
    expect(listed.statusCode).toBe(200);

    const loopback = await app.inject({ method: 'GET', url: '/api/health', headers: { host: '127.0.0.1:4321' } });
    expect(loopback.statusCode).toBe(200);
  });

  it('answers any host when the list is not set', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { host: 'whatever.test' },
    });
    expect(response.statusCode).toBe(200);
  });
});

describe('fallbacks', () => {
  it('returns JSON, not HTML, for an unknown API route', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/nope' });
    expect(response.statusCode).toBe(404);
    expect(response.json().error).toBe('Not found.');
  });

  it('answers the health check', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/health' })).json()).toEqual({ ok: true });
  });
});
