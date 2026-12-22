import type { ProviderCall } from '../activity.ts';
import type { Orientation } from '../prompt.ts';

/** `mock` draws locally and is listed only when MOCK_IMAGES=1. */
export const IMAGE_PROVIDER_IDS = ['gemini', 'openai', 'xai', 'mock'] as const;
export type ImageProviderId = (typeof IMAGE_PROVIDER_IDS)[number];

export interface ModelOption {
  id: string;
  label: string;
  /** One line shown under the model name in the settings panel. */
  blurb: string;
}

export interface ImageGenerationRequest {
  apiKey: string;
  prompt: string;
  model: string;
  orientation: Orientation;
  signal: AbortSignal;
  /**
   * Called with the exact outbound request just before it is sent, credentials
   * already stripped. Fired even when the call then fails, because that is
   * precisely when someone wants to see what was sent.
   */
  trace?: (call: ProviderCall) => void;
}

export interface GeneratedImage {
  base64: string;
  mimeType: string;
}

export interface ImageProvider {
  id: ImageProviderId;
  label: string;
  /** Env var this provider's key is read from, surfaced in setup errors. */
  envVar: string;
  models: readonly ModelOption[];
  defaultModel: string;
  generate(request: ImageGenerationRequest): Promise<GeneratedImage>;
}

/**
 * An upstream failure that already carries a message fit to show a user.
 * Routes translate this straight into a JSON error body.
 */
export class ProviderError extends Error {
  readonly statusCode: number;
  readonly provider: string;

  constructor(provider: string, message: string, statusCode = 502) {
    super(message);
    this.name = 'ProviderError';
    this.provider = provider;
    this.statusCode = statusCode;
  }
}
