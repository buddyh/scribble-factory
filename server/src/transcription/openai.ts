import { providerFetch, throwProviderError } from '../providers/http.ts';
import { ProviderError } from '../providers/types.ts';
import type { TranscriptionProvider } from './types.ts';

const ENDPOINT = 'https://api.openai.com/v1/audio/transcriptions';
const LABEL = 'ChatGPT';
const MODEL = 'gpt-transcribe';

export const openaiTranscription: TranscriptionProvider = {
  id: 'openai',
  label: LABEL,
  envVar: 'OPENAI_API_KEY',
  modelLabel: MODEL,

  async transcribe({ apiKey, audio, filename, mimeType, signal, trace }): Promise<string> {
    const form = new FormData();
    // Uint8Array.from re-homes the bytes onto a plain ArrayBuffer, which is what
    // BlobPart requires; the clips are small enough that the copy is free.
    form.append('file', new Blob([Uint8Array.from(audio)], { type: mimeType }), filename);
    form.append('model', MODEL);
    // Context steers the model toward the vocabulary this app actually hears.
    form.append(
      'prompt',
      'A child or parent describing a picture they want drawn as a coloring page.',
    );
    form.append('languages[]', 'en');

    trace?.({
      endpoint: ENDPOINT,
      method: 'POST',
      headers: { Authorization: 'Bearer [redacted]', 'Content-Type': 'multipart/form-data' },
      // The audio bytes themselves are not logged, only their shape.
      body: {
        file: `<${filename}, ${mimeType}, ${audio.byteLength} bytes>`,
        model: MODEL,
        prompt: 'A child or parent describing a picture they want drawn as a coloring page.',
        'languages[]': 'en',
      },
    });

    // Content-Type is deliberately unset so fetch generates the multipart boundary.
    const response = await providerFetch('openai', LABEL, ENDPOINT, {
      method: 'POST',
      signal,
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
    });

    if (!response.ok) await throwProviderError('openai', LABEL, response);

    const payload = (await response.json()) as { text?: string };
    if (typeof payload.text !== 'string') {
      throw new ProviderError('openai', `${LABEL} returned no transcript.`, 502);
    }
    return payload.text.trim();
  },
};
