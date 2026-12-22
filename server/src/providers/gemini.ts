import type { Orientation } from '../prompt.ts';
import { providerFetch, throwProviderError } from './http.ts';
import { ProviderError, type GeneratedImage, type ImageProvider, type ModelOption } from './types.ts';

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const LABEL = 'Gemini';

const MODELS: readonly ModelOption[] = [
  {
    id: 'gemini-3.1-flash-image',
    label: 'Gemini 3.1 Flash Image',
    blurb: 'Fast and sharp. The everyday pick.',
  },
  {
    id: 'gemini-3-pro-image',
    label: 'Gemini 3 Pro Image',
    blurb: 'Slower and pricier, best at busy scenes.',
  },
  {
    id: 'gemini-3.1-flash-lite-image',
    label: 'Gemini 3.1 Flash Lite Image',
    blurb: 'Cheapest and quickest, 1K output only.',
  },
];

const ASPECT_RATIO: Record<Orientation, string> = {
  portrait: '3:4',
  landscape: '4:3',
  square: '1:1',
};

/** Lite tops out at 1K; the others render at 2K for crisper printed lines. */
function imageSizeFor(model: string): string {
  return model.includes('lite') ? '1K' : '2K';
}

interface InteractionContentBlock {
  type?: string;
  data?: string;
  mime_type?: string;
  text?: string;
}

interface InteractionResponse {
  steps?: { type?: string; content?: InteractionContentBlock[] }[];
}

/**
 * Walks the interaction's steps for the first image block. The API interleaves
 * thought steps with model output, and a prompt the safety filter dislikes comes
 * back as a completed interaction carrying only text — so a missing image block
 * is an expected outcome, not a parse bug.
 */
function extractImage(payload: InteractionResponse): GeneratedImage | undefined {
  for (const step of payload.steps ?? []) {
    for (const block of step.content ?? []) {
      if (block.type === 'image' && typeof block.data === 'string' && block.data !== '') {
        return { base64: block.data, mimeType: block.mime_type ?? 'image/png' };
      }
    }
  }
  return undefined;
}

function extractText(payload: InteractionResponse): string | undefined {
  for (const step of payload.steps ?? []) {
    for (const block of step.content ?? []) {
      if (typeof block.text === 'string' && block.text.trim() !== '') return block.text.trim();
    }
  }
  return undefined;
}

export const geminiProvider: ImageProvider = {
  id: 'gemini',
  label: LABEL,
  envVar: 'GEMINI_API_KEY',
  models: MODELS,
  defaultModel: 'gemini-3.1-flash-image',

  async generate({ apiKey, prompt, model, orientation, signal, trace }): Promise<GeneratedImage> {
    const body = {
      model,
      input: [{ type: 'text', text: prompt }],
      // `mime_type` is rejected by this endpoint; the model picks the format.
      response_format: {
        type: 'image',
        aspect_ratio: ASPECT_RATIO[orientation],
        image_size: imageSizeFor(model),
      },
    };
    const headers = { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' };

    trace?.({
      endpoint: ENDPOINT,
      method: 'POST',
      headers: { ...headers, 'x-goog-api-key': '[redacted]' },
      body,
    });

    const response = await providerFetch('gemini', LABEL, ENDPOINT, {
      method: 'POST',
      signal,
      headers,
      body: JSON.stringify(body),
    });

    if (!response.ok) await throwProviderError('gemini', LABEL, response);

    const payload = (await response.json()) as InteractionResponse;
    const image = extractImage(payload);
    if (!image) {
      const text = extractText(payload);
      throw new ProviderError(
        'gemini',
        text
          ? `${LABEL} answered with words instead of a drawing: ${text}`
          : `${LABEL} did not return a drawing. Try rewording the request.`,
        502,
      );
    }
    return image;
  },
};
