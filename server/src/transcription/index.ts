import { openaiTranscription } from './openai.ts';
import {
  TRANSCRIPTION_PROVIDER_IDS,
  type TranscriptionProvider,
  type TranscriptionProviderId,
} from './types.ts';
import { xaiTranscription } from './xai.ts';

export const transcriptionProviders: Record<TranscriptionProviderId, TranscriptionProvider> = {
  openai: openaiTranscription,
  xai: xaiTranscription,
};

export const orderedTranscriptionProviders: readonly TranscriptionProvider[] =
  TRANSCRIPTION_PROVIDER_IDS.map((id) => transcriptionProviders[id]);

export function isTranscriptionProviderId(value: unknown): value is TranscriptionProviderId {
  return (
    typeof value === 'string' && (TRANSCRIPTION_PROVIDER_IDS as readonly string[]).includes(value)
  );
}

export * from './types.ts';
