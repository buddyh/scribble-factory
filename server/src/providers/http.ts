import { ProviderError } from './types.ts';

/** Pulls the most human-readable string a provider's error body offers. */
function extractMessage(body: unknown): string | undefined {
  if (typeof body === 'string') return body.trim() || undefined;
  if (typeof body !== 'object' || body === null) return undefined;

  const record = body as Record<string, unknown>;
  const error = record.error ?? record;

  if (typeof error === 'string') return error.trim() || undefined;
  if (typeof error === 'object' && error !== null) {
    const message = (error as Record<string, unknown>).message;
    if (typeof message === 'string' && message.trim() !== '') return message.trim();
  }
  if (typeof record.detail === 'string' && record.detail.trim() !== '') return record.detail.trim();
  return undefined;
}

/**
 * Turns a non-2xx provider response into a ProviderError whose message is safe
 * and useful to show in the UI. Status is mapped so the client can tell a setup
 * problem (bad key) from a transient one (rate limit) from a rejected prompt.
 */
export async function throwProviderError(
  provider: string,
  label: string,
  response: Response,
): Promise<never> {
  const raw = await response.text().catch(() => '');
  let parsed: unknown = raw;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    /* leave as text */
  }
  const detail = extractMessage(parsed);

  if (response.status === 401 || response.status === 403) {
    throw new ProviderError(
      provider,
      `${label} rejected the API key. Check the key in your .env and that the account has image access.`,
      502,
    );
  }
  if (response.status === 429) {
    throw new ProviderError(
      provider,
      `${label} is rate limiting us right now. Wait a moment and try again.`,
      429,
    );
  }
  if (response.status === 400 && detail) {
    throw new ProviderError(provider, `${label} could not draw that: ${detail}`, 400);
  }

  throw new ProviderError(
    provider,
    detail
      ? `${label} failed (HTTP ${response.status}): ${detail}`
      : `${label} failed (HTTP ${response.status}).`,
    502,
  );
}

/** Wraps fetch so aborts and socket errors surface as ProviderError too. */
export async function providerFetch(
  provider: string,
  label: string,
  url: string,
  init: RequestInit,
): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ProviderError(provider, `${label} took too long to answer. Try again.`, 504);
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new ProviderError(provider, `Could not reach ${label}: ${reason}`, 502);
  }
}
