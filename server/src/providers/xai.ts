import type { Orientation } from '../prompt.ts';
import { providerFetch, throwProviderError } from './http.ts';
import { ProviderError, type GeneratedImage, type ImageProvider, type ModelOption } from './types.ts';

const ENDPOINT = 'https://api.x.ai/v1/images/generations';
const LABEL = 'Grok';

const MODELS: readonly ModelOption[] = [
  {
    id: 'grok-imagine-image-2.0',
    label: 'Grok Imagine 2.0',
    blurb: 'Current flagship. The everyday pick.',
  },
  {
    id: 'grok-imagine-image-quality',
    label: 'Grok Imagine Quality',
    blurb: 'Highest fidelity, costs the most.',
  },
  {
    id: 'grok-imagine-image',
    label: 'Grok Imagine',
    blurb: 'Cheapest and fastest of the three.',
  },
];

const ASPECT_RATIO: Record<Orientation, string> = {
  portrait: '3:4',
  landscape: '4:3',
  square: '1:1',
};

interface ImagesResponse {
  data?: { b64_json?: string; mime_type?: string }[];
}

export const xaiProvider: ImageProvider = {
  id: 'xai',
  label: LABEL,
  envVar: 'XAI_API_KEY',
  models: MODELS,
  defaultModel: 'grok-imagine-image-2.0',

  async generate({ apiKey, prompt, model, orientation, signal, trace }): Promise<GeneratedImage> {
    const body = {
      model,
      prompt,
      n: 1,
      // Default is a temporary storage URL; base64 avoids a second round trip
      // and a link that expires out from under the gallery.
      response_format: 'b64_json',
      // xAI takes aspect_ratio + resolution rather than an OpenAI-style size.
      aspect_ratio: ASPECT_RATIO[orientation],
      resolution: '2k',
      // `quality` is only accepted by grok-imagine-image-2.0.
      ...(model === 'grok-imagine-image-2.0' ? { quality: 'medium' } : {}),
    };
    const headers = { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' };

    trace?.({
      endpoint: ENDPOINT,
      method: 'POST',
      headers: { ...headers, Authorization: 'Bearer [redacted]' },
      body,
    });

    const response = await providerFetch('xai', LABEL, ENDPOINT, {
      method: 'POST',
      signal,
      headers,
      body: JSON.stringify(body),
    });

    if (!response.ok) await throwProviderError('xai', LABEL, response);

    const payload = (await response.json()) as ImagesResponse;
    const item = payload.data?.[0];
    if (typeof item?.b64_json !== 'string' || item.b64_json === '') {
      throw new ProviderError('xai', `${LABEL} returned no image data.`, 502);
    }
    return { base64: item.b64_json, mimeType: item.mime_type ?? 'image/png' };
  },
};
