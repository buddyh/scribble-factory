import { geminiProvider } from './gemini.ts';
import { openaiProvider } from './openai.ts';
import { mockProvider } from './mock.ts';
import { IMAGE_PROVIDER_IDS, type ImageProvider, type ImageProviderId } from './types.ts';
import { xaiProvider } from './xai.ts';

export const imageProviders: Record<ImageProviderId, ImageProvider> = {
  gemini: geminiProvider,
  openai: openaiProvider,
  xai: xaiProvider,
  mock: mockProvider,
};

/** Presentation order in the picker. */
export const orderedImageProviders: readonly ImageProvider[] = IMAGE_PROVIDER_IDS.map(
  (id) => imageProviders[id],
);

export function isImageProviderId(value: unknown): value is ImageProviderId {
  return typeof value === 'string' && (IMAGE_PROVIDER_IDS as readonly string[]).includes(value);
}

/** Falls back to the provider default rather than failing on an unknown model. */
export function resolveModel(provider: ImageProvider, requested: unknown): string {
  if (typeof requested === 'string' && provider.models.some((model) => model.id === requested)) {
    return requested;
  }
  return provider.defaultModel;
}

export * from './types.ts';
