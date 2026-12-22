import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ActivityLog, assertNoSecrets } from './activity.ts';

async function open(): Promise<{ dir: string; log: ActivityLog }> {
  const dir = await mkdtemp(join(tmpdir(), 'scribble-activity-'));
  return { dir, log: await ActivityLog.open(dir) };
}

const event = {
  kind: 'generate' as const,
  ok: true,
  ms: 1200,
  provider: 'gemini',
  model: 'gemini-3.1-flash-image',
  subject: 'a shark',
  prompt: 'Create a black-and-white line-art colouring page of: a shark',
};

/** Wait for the log's internal write chain to settle. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 30));

describe('recording', () => {
  it('keeps the full prompt verbatim', async () => {
    const { log } = await open();
    log.record(event);

    const [entry] = log.list();
    expect(entry?.prompt).toBe(event.prompt);
    expect(entry?.id).toMatch(/^[0-9a-f]{12}$/);
    expect(entry?.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('keeps the outbound request body', async () => {
    const { log } = await open();
    log.record({
      ...event,
      call: {
        endpoint: 'https://generativelanguage.googleapis.com/v1beta/interactions',
        method: 'POST',
        headers: { 'x-goog-api-key': '[redacted]' },
        body: { model: 'gemini-3.1-flash-image', response_format: { image_size: '2K' } },
      },
    });

    const [entry] = log.list();
    expect(entry?.call?.endpoint).toContain('/v1beta/interactions');
    expect(entry?.call?.body).toMatchObject({ model: 'gemini-3.1-flash-image' });
  });

  it('returns newest first', async () => {
    const { log } = await open();
    log.record({ ...event, subject: 'first' });
    log.record({ ...event, subject: 'second' });

    expect(log.list().map((entry) => entry.subject)).toEqual(['second', 'first']);
  });

  it('records failures with their error, not just successes', async () => {
    const { log } = await open();
    log.record({ ...event, ok: false, status: 429, error: 'rate limited' });

    const [entry] = log.list();
    expect(entry?.ok).toBe(false);
    expect(entry?.error).toBe('rate limited');
    expect(entry?.status).toBe(429);
  });

  it('survives a restart', async () => {
    const { dir, log } = await open();
    log.record(event);
    await settle();

    const reopened = await ActivityLog.open(dir);
    expect(reopened.list()[0]?.prompt).toBe(event.prompt);
  });

  it('ignores a torn final line from an unclean shutdown', async () => {
    const { dir, log } = await open();
    log.record(event);
    await settle();
    await writeFile(join(dir, 'activity.jsonl'), `${JSON.stringify({ ...event, id: 'a', at: 'b' })}\n{"partial`, 'utf8');

    const reopened = await ActivityLog.open(dir);
    expect(reopened.list()).toHaveLength(1);
  });

  it('honours the requested limit', async () => {
    const { log } = await open();
    for (let i = 0; i < 10; i += 1) log.record({ ...event, subject: `page ${i}` });

    expect(log.list(3)).toHaveLength(3);
    expect(log.list(3)[0]?.subject).toBe('page 9');
  });

  it('clears on request', async () => {
    const { dir, log } = await open();
    log.record(event);
    await settle();

    await log.clear();
    expect(log.list()).toEqual([]);
    expect(await readFile(join(dir, 'activity.jsonl'), 'utf8')).toBe('');
  });
});

describe('secret redaction', () => {
  it.each([
    ['google', 'AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz123456'],
    ['openai', 'sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz1234567890'],
    ['xai', 'xai-AbCdEfGhIjKlMnOpQrStUvWxYz1234567890'],
  ])('strips a leaked %s key', (_name, key) => {
    expect(assertNoSecrets(`Authorization: Bearer ${key}`)).not.toContain(key);
    expect(assertNoSecrets(`Authorization: Bearer ${key}`)).toContain('[redacted]');
  });

  it('never writes a key to disk even if one reaches record()', async () => {
    const { dir, log } = await open();
    log.record({
      ...event,
      call: {
        endpoint: 'https://api.openai.com/v1/images/generations',
        method: 'POST',
        // A careless adapter passing the real header.
        headers: { Authorization: 'Bearer sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz1234567890' },
        body: {},
      },
    });
    await settle();

    const written = await readFile(join(dir, 'activity.jsonl'), 'utf8');
    expect(written).not.toContain('sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz1234567890');
    expect(written).toContain('[redacted]');
  });
});
