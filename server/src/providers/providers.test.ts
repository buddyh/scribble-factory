import { afterEach, describe, expect, it, vi } from 'vitest';

import { geminiProvider } from './gemini.ts';
import { imageProviders, isImageProviderId, resolveModel } from './index.ts';
import { openaiProvider } from './openai.ts';
import { ProviderError, type ImageProvider } from './types.ts';
import { xaiProvider } from './xai.ts';

/**
 * These lock in the request and response shapes that were verified against each
 * live API. If a provider changes its contract, the mock stops matching what the
 * adapter sends and these fail — which is the point.
 */

interface Captured {
  url: string;
  init: RequestInit;
}

function mockFetch(status: number, body: unknown): { calls: Captured[] } {
  const calls: Captured[] = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(
      new Response(typeof body === 'string' ? body : JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  });
  return { calls };
}

function bodyOf(captured: Captured): Record<string, unknown> {
  return JSON.parse(String(captured.init.body)) as Record<string, unknown>;
}

const request = {
  apiKey: 'test-key',
  prompt: 'line art of a cat',
  orientation: 'portrait' as const,
  signal: new AbortController().signal,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('gemini provider', () => {
  it('posts to the interactions endpoint with the key header', async () => {
    const { calls } = mockFetch(200, {
      steps: [
        { type: 'thought', content: [] },
        { type: 'model_output', content: [{ type: 'image', data: 'QUJD', mime_type: 'image/jpeg' }] },
      ],
    });

    const image = await geminiProvider.generate({
      ...request,
      model: 'gemini-3.1-flash-image',
    });

    expect(image).toEqual({ base64: 'QUJD', mimeType: 'image/jpeg' });

    const call = calls[0]!;
    expect(call.url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    expect((call.init.headers as Record<string, string>)['x-goog-api-key']).toBe('test-key');

    const body = bodyOf(call);
    expect(body.model).toBe('gemini-3.1-flash-image');
    expect(body.input).toEqual([{ type: 'text', text: 'line art of a cat' }]);
    // The live API rejects response_format.mime_type outright.
    expect(body.response_format).toEqual({
      type: 'image',
      aspect_ratio: '3:4',
      image_size: '2K',
    });
  });

  it('asks for 1K on the lite model, which cannot do more', async () => {
    const { calls } = mockFetch(200, {
      steps: [{ content: [{ type: 'image', data: 'QQ==' }] }],
    });

    await geminiProvider.generate({ ...request, model: 'gemini-3.1-flash-lite-image' });

    expect((bodyOf(calls[0]!).response_format as { image_size: string }).image_size).toBe('1K');
  });

  it('maps orientation onto the aspect ratio', async () => {
    const { calls } = mockFetch(200, { steps: [{ content: [{ type: 'image', data: 'QQ==' }] }] });

    await geminiProvider.generate({
      ...request,
      orientation: 'landscape',
      model: 'gemini-3.1-flash-image',
    });

    expect((bodyOf(calls[0]!).response_format as { aspect_ratio: string }).aspect_ratio).toBe('4:3');
  });

  it('explains a text-only answer instead of reporting a parse failure', async () => {
    mockFetch(200, {
      steps: [{ content: [{ type: 'text', text: "I can't draw that." }] }],
    });

    await expect(
      geminiProvider.generate({ ...request, model: 'gemini-3.1-flash-image' }),
    ).rejects.toThrow(/answered with words.*can't draw that/i);
  });
});

describe('openai provider', () => {
  it('sends a size rather than an aspect ratio and reads b64_json', async () => {
    const { calls } = mockFetch(200, { data: [{ b64_json: 'WFla' }], output_format: 'png' });

    const image = await openaiProvider.generate({ ...request, model: 'gpt-image-2' });

    expect(image).toEqual({ base64: 'WFla', mimeType: 'image/png' });

    const call = calls[0]!;
    expect(call.url).toBe('https://api.openai.com/v1/images/generations');
    expect((call.init.headers as Record<string, string>).Authorization).toBe('Bearer test-key');

    const body = bodyOf(call);
    expect(body.size).toBe('1024x1536');
    expect(body.output_format).toBe('png');
    expect(body.background).toBe('opaque');
    expect(body.n).toBe(1);
    // response_format was a dall-e-only parameter and is now invalid.
    expect(body).not.toHaveProperty('response_format');
  });

  it('maps each orientation to a supported size', async () => {
    for (const [orientation, size] of [
      ['portrait', '1024x1536'],
      ['landscape', '1536x1024'],
      ['square', '1024x1024'],
    ] as const) {
      const { calls } = mockFetch(200, { data: [{ b64_json: 'QQ==' }] });
      await openaiProvider.generate({ ...request, orientation, model: 'gpt-image-2' });
      expect(bodyOf(calls[0]!).size).toBe(size);
      vi.unstubAllGlobals();
    }
  });
});

describe('xai provider', () => {
  it('requests base64 with an aspect ratio and resolution', async () => {
    const { calls } = mockFetch(200, {
      data: [{ b64_json: 'QUJD', mime_type: 'image/png' }],
    });

    const image = await xaiProvider.generate({ ...request, model: 'grok-imagine-image-2.0' });

    expect(image).toEqual({ base64: 'QUJD', mimeType: 'image/png' });

    const body = bodyOf(calls[0]!);
    expect(calls[0]!.url).toBe('https://api.x.ai/v1/images/generations');
    expect(body.response_format).toBe('b64_json');
    expect(body.aspect_ratio).toBe('3:4');
    expect(body.resolution).toBe('2k');
    // xAI has no `size` parameter at all.
    expect(body).not.toHaveProperty('size');
    expect(body.quality).toBe('medium');
  });

  it('omits quality for the models that do not accept it', async () => {
    const { calls } = mockFetch(200, { data: [{ b64_json: 'QQ==' }] });

    await xaiProvider.generate({ ...request, model: 'grok-imagine-image' });

    expect(bodyOf(calls[0]!)).not.toHaveProperty('quality');
  });
});

describe('upstream error handling', () => {
  const providers: [string, ImageProvider, string][] = [
    ['gemini', geminiProvider, 'gemini-3.1-flash-image'],
    ['openai', openaiProvider, 'gpt-image-2'],
    ['xai', xaiProvider, 'grok-imagine-image-2.0'],
  ];

  it.each(providers)('%s turns a 401 into a key-setup message', async (_id, provider, model) => {
    mockFetch(401, { error: { message: 'invalid key' } });
    await expect(provider.generate({ ...request, model })).rejects.toThrow(/rejected the API key/i);
  });

  it.each(providers)('%s surfaces a 429 as a rate limit', async (_id, provider, model) => {
    mockFetch(429, { error: { message: 'slow down' } });

    const failure = await provider.generate({ ...request, model }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ProviderError);
    expect((failure as ProviderError).statusCode).toBe(429);
  });

  it.each(providers)('%s passes a 400 explanation through', async (_id, provider, model) => {
    mockFetch(400, { error: { message: 'prompt was rejected' } });

    const failure = await provider.generate({ ...request, model }).catch((error: unknown) => error);
    expect((failure as ProviderError).statusCode).toBe(400);
    expect((failure as ProviderError).message).toContain('prompt was rejected');
  });

  it.each(providers)('%s does not crash on a non-JSON error body', async (_id, provider, model) => {
    mockFetch(502, '<html>gateway blew up</html>');
    await expect(provider.generate({ ...request, model })).rejects.toThrow(ProviderError);
  });

  it.each(providers)('%s reports an empty payload rather than returning it', async (_id, provider, model) => {
    mockFetch(200, {});
    await expect(provider.generate({ ...request, model })).rejects.toThrow(ProviderError);
  });

  it('reports an unreachable host without leaking a raw stack', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('ECONNREFUSED')));
    await expect(
      openaiProvider.generate({ ...request, model: 'gpt-image-2' }),
    ).rejects.toThrow(/Could not reach ChatGPT/);
  });

  it('reports a timeout as a timeout', async () => {
    vi.stubGlobal('fetch', () => {
      const error = new Error('aborted');
      error.name = 'AbortError';
      return Promise.reject(error);
    });

    const failure = await openaiProvider
      .generate({ ...request, model: 'gpt-image-2' })
      .catch((error: unknown) => error);
    expect((failure as ProviderError).statusCode).toBe(504);
  });
});

describe('registry', () => {
  it('recognises only the three known providers', () => {
    expect(isImageProviderId('gemini')).toBe(true);
    expect(isImageProviderId('openai')).toBe(true);
    expect(isImageProviderId('xai')).toBe(true);
    expect(isImageProviderId('midjourney')).toBe(false);
    expect(isImageProviderId(undefined)).toBe(false);
  });

  it('falls back to the default model when asked for an unknown one', () => {
    expect(resolveModel(geminiProvider, 'not-a-model')).toBe(geminiProvider.defaultModel);
    expect(resolveModel(geminiProvider, undefined)).toBe(geminiProvider.defaultModel);
    expect(resolveModel(geminiProvider, 'gemini-3-pro-image')).toBe('gemini-3-pro-image');
  });

  it('never lets a provider default to a model it does not list', () => {
    for (const provider of Object.values(imageProviders)) {
      expect(provider.models.map((model) => model.id)).toContain(provider.defaultModel);
    }
  });
});
