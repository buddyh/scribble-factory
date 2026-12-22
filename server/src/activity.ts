import { randomBytes } from 'node:crypto';
import { appendFile, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * A record of every outbound call this server makes, kept so it is possible to
 * see exactly what was sent — the whole composed prompt, the literal request
 * body, the endpoint, and what came back — without adding a print statement and
 * reproducing the problem.
 *
 * Written as append-only JSONL so a crash cannot corrupt earlier entries, and
 * compacted once the file grows past a few megabytes.
 *
 * API keys are never recorded. Adapters hand over already-redacted headers, and
 * `assertNoSecrets` is a second line of defence over the serialised event.
 */

export type ActivityKind = 'generate' | 'transcribe' | 'print';

/** The literal HTTP call an adapter made, with credentials already removed. */
export interface ProviderCall {
  endpoint: string;
  method: string;
  headers: Record<string, string>;
  /** Exact JSON body, or a description of the multipart fields. */
  body: unknown;
}

export interface ActivityEvent {
  id: string;
  at: string;
  kind: ActivityKind;
  ok: boolean;
  /** Wall-clock duration of the whole operation. */
  ms: number;
  provider: string;
  model?: string;
  /** What the user asked for, in their words. */
  subject?: string;
  /** The complete composed prompt, exactly as sent. */
  prompt?: string;
  /** Chosen page settings, for reproducing a result. */
  options?: Record<string, string>;
  /** The outbound HTTP call itself. */
  call?: ProviderCall;
  /** Upstream HTTP status, when there was one. */
  status?: number;
  /** Short description of what came back. */
  result?: string;
  error?: string;
}

const FILE = 'activity.jsonl';
/** Kept in memory and served to the UI. */
const MAX_EVENTS = 300;
/** Compact the file past this size rather than letting it grow forever. */
const MAX_BYTES = 8 * 1024 * 1024;

/** Shapes that must never appear in a log line, whatever the caller passed. */
const SECRET_PATTERNS = [/AIza[A-Za-z0-9_-]{20,}/, /sk-[A-Za-z0-9_-]{20,}/, /xai-[A-Za-z0-9]{20,}/];

export function assertNoSecrets(serialised: string): string {
  let safe = serialised;
  for (const pattern of SECRET_PATTERNS) {
    safe = safe.replace(new RegExp(pattern, 'g'), '[redacted]');
  }
  return safe;
}

export class ActivityLog {
  private readonly path: string;
  private events: ActivityEvent[] = [];
  private bytes = 0;
  /** Serialises appends so concurrent writes cannot interleave a line. */
  private chain: Promise<void> = Promise.resolve();

  private constructor(path: string) {
    this.path = path;
  }

  static async open(dataDir: string): Promise<ActivityLog> {
    const log = new ActivityLog(join(dataDir, FILE));
    await log.load();
    return log;
  }

  private async load(): Promise<void> {
    let raw: string;
    try {
      raw = await readFile(this.path, 'utf8');
      this.bytes = (await stat(this.path)).size;
    } catch {
      return;
    }

    const events: ActivityEvent[] = [];
    for (const line of raw.split('\n')) {
      if (line.trim() === '') continue;
      try {
        events.push(JSON.parse(line) as ActivityEvent);
      } catch {
        // A torn final line from an unclean shutdown; skip it rather than fail.
      }
    }
    this.events = events.slice(-MAX_EVENTS);
  }

  /** Newest first, which is the order anyone wants to read it in. */
  list(limit = 50): ActivityEvent[] {
    return this.events.slice(-Math.max(1, Math.min(limit, MAX_EVENTS))).reverse();
  }

  record(event: Omit<ActivityEvent, 'id' | 'at'>): ActivityEvent {
    const full: ActivityEvent = {
      ...event,
      id: randomBytes(6).toString('hex'),
      at: new Date().toISOString(),
    };

    this.events.push(full);
    if (this.events.length > MAX_EVENTS) this.events = this.events.slice(-MAX_EVENTS);

    const line = `${assertNoSecrets(JSON.stringify(full))}\n`;
    this.chain = this.chain
      .catch(() => undefined)
      .then(async () => {
        await appendFile(this.path, line, 'utf8');
        this.bytes += Buffer.byteLength(line);
        if (this.bytes > MAX_BYTES) await this.compact();
      })
      // Logging must never take a request down with it.
      .catch(() => undefined);

    return full;
  }

  /** Rewrites the file from what is in memory, atomically. */
  private async compact(): Promise<void> {
    const body = this.events.map((event) => assertNoSecrets(JSON.stringify(event))).join('\n');
    const tmp = `${this.path}.tmp`;
    await writeFile(tmp, `${body}\n`, 'utf8');
    await rename(tmp, this.path);
    this.bytes = Buffer.byteLength(body) + 1;
  }

  async clear(): Promise<void> {
    this.events = [];
    this.bytes = 0;
    this.chain = this.chain
      .catch(() => undefined)
      .then(() => writeFile(this.path, '', 'utf8'))
      .catch(() => undefined);
    await this.chain;
  }
}
