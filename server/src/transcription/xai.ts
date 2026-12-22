import { providerFetch, throwProviderError } from '../providers/http.ts';
import { ProviderError } from '../providers/types.ts';
import type { TranscriptionProvider } from './types.ts';

const ENDPOINT = 'https://api.x.ai/v1/stt';
const LABEL = 'Grok';

export const xaiTranscription: TranscriptionProvider = {
  id: 'xai',
  label: LABEL,
  envVar: 'XAI_API_KEY',
  // xAI's speech-to-text is a single fixed-model service: the endpoint takes no
  // `model` field, so there is nothing to choose here.
  modelLabel: 'xAI Speech to Text',

  async transcribe({ apiKey, audio, filename, mimeType, signal, trace }): Promise<string> {
    const form = new FormData();
    // Uint8Array.from re-homes the bytes onto a plain ArrayBuffer, which is what
    // BlobPart requires; the clips are small enough that the copy is free.
    form.append('file', new Blob([Uint8Array.from(audio)], { type: mimeType }), filename);
    form.append('language', 'en');
    // Punctuation and capitalisation, so the transcript reads as a sentence.
    form.append('format', 'true');

    trace?.({
      endpoint: ENDPOINT,
      method: 'POST',
      headers: { Authorization: 'Bearer [redacted]', 'Content-Type': 'multipart/form-data' },
      // xAI's speech-to-text takes no model parameter at all.
      body: {
        file: `<${filename}, ${mimeType}, ${audio.byteLength} bytes>`,
        language: 'en',
        format: 'true',
      },
    });

    const response = await providerFetch('xai', LABEL, ENDPOINT, {
      method: 'POST',
      signal,
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
    });

    if (!response.ok) await throwProviderError('xai', LABEL, response);

    const payload = (await response.json()) as { text?: string };
    if (typeof payload.text !== 'string') {
      throw new ProviderError('xai', `${LABEL} returned no transcript.`, 502);
    }
    return payload.text.trim();
  },
};
