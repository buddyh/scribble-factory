import type { ProviderCall } from '../activity.ts';

export const TRANSCRIPTION_PROVIDER_IDS = ['openai', 'xai'] as const;
export type TranscriptionProviderId = (typeof TRANSCRIPTION_PROVIDER_IDS)[number];

export interface TranscriptionRequest {
  apiKey: string;
  audio: Uint8Array;
  /** Filename with a real extension — both providers sniff the container from it. */
  filename: string;
  mimeType: string;
  signal: AbortSignal;
  /** See ImageGenerationRequest.trace. */
  trace?: (call: ProviderCall) => void;
}

export interface TranscriptionProvider {
  id: TranscriptionProviderId;
  label: string;
  envVar: string;
  /** Shown in settings so it is obvious which model does the listening. */
  modelLabel: string;
  transcribe(request: TranscriptionRequest): Promise<string>;
}
