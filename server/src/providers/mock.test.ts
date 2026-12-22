import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';

import { mockProvider, mockSvg } from './mock.ts';

const request = {
  apiKey: 'enabled',
  prompt: 'a happy cat',
  model: 'mock-outline',
  orientation: 'portrait' as const,
  signal: new AbortController().signal,
};

describe('mock image provider', () => {
  it('draws a real PNG of the requested shape without touching the network', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    try {
      const image = await mockProvider.generate(request);
      expect(image.mimeType).toBe('image/png');
      const meta = await sharp(Buffer.from(image.base64, 'base64')).metadata();
      expect(meta.format).toBe('png');
      expect(meta.width).toBe(1200);
      expect(meta.height).toBe(1600);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('follows the orientation', async () => {
    const image = await mockProvider.generate({ ...request, orientation: 'landscape' });
    const meta = await sharp(Buffer.from(image.base64, 'base64')).metadata();
    expect(meta.width).toBeGreaterThan(meta.height!);
  });

  it('gives the same page for the same prompt and varies across prompts', () => {
    expect(mockSvg('a cat', 'square')).toBe(mockSvg('a cat', 'square'));
    const pages = new Set(['a cat', 'a dog', 'a shark', 'a castle', 'a rocket'].map((p) => mockSvg(p, 'square')));
    expect(pages.size).toBeGreaterThan(1);
  });

  it('reports what it did to the activity trace', async () => {
    const trace = vi.fn();
    await mockProvider.generate({ ...request, trace });
    expect(trace).toHaveBeenCalledWith(expect.objectContaining({ endpoint: 'local://mock-outline' }));
  });

  it('stops when the request was already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(mockProvider.generate({ ...request, signal: controller.signal })).rejects.toMatchObject({
      statusCode: 504,
    });
  });
});
