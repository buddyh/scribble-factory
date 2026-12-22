import type { Orientation } from '../prompt.ts';
import { providerFetch, throwProviderError } from './http.ts';
import { ProviderError, type GeneratedImage, type ImageProvider, type ModelOption } from './types.ts';

const ENDPOINT = 'https://api.openai.com/v1/images/generations';
const LABEL = 'ChatGPT';

const MODELS: readonly ModelOption[] = [
  {
    id: 'gpt-image-2',
    label: 'GPT Image 2',
    blurb: 'Newest and best at following instructions.',
  },
  {
    id: 'gpt-image-1.5',
    label: 'GPT Image 1.5',
    blurb: 'Previous generation. Retires December 2026.',
  },
  {
    id: 'gpt-image-1-mini',
    label: 'GPT Image 1 Mini',
    blurb: 'Cheapest option. Retires December 2026.',
  },
];

const SIZE: Record<Orientation, string> = {
  portrait: '1024x1536',
  landscape: '1536x1024',
  square: '1024x1024',
};

interface ImagesResponse {
  data?: { b64_json?: string }[];
  output_format?: string;
}

export const openaiProvider: ImageProvider = {
  id: 'openai',
  label: LABEL,
  envVar: 'OPENAI_API_KEY',
  models: MODELS,
  defaultModel: 'gpt-image-2',

  async generate({ apiKey, prompt, model, orientation, signal, trace }): Promise<GeneratedImage> {
    const body = {
      model,
      prompt,
      size: SIZE[orientation],
      // Flat line art gains nothing from `high`, which costs several times more
      // and takes far longer.
      quality: 'medium',
      background: 'opaque',
      output_format: 'png',
      n: 1,
    };
    const headers = { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' };

    trace?.({
      endpoint: ENDPOINT,
      method: 'POST',
      headers: { ...headers, Authorization: 'Bearer [redacted]' },
      body,
    });

    const response = await providerFetch('openai', LABEL, ENDPOINT, {
      method: 'POST',
      signal,
      headers,
      body: JSON.stringify(body),
    });

    if (!response.ok) await throwProviderError('openai', LABEL, response);

    const payload = (await response.json()) as ImagesResponse;
    // The gpt-image family returns base64 by default; there is no url variant.
    const base64 = payload.data?.[0]?.b64_json;
    if (typeof base64 !== 'string' || base64 === '') {
      throw new ProviderError('openai', `${LABEL} returned no image data.`, 502);
    }
    return { base64, mimeType: `image/${payload.output_format ?? 'png'}` };
  },
};
