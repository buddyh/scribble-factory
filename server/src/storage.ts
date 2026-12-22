import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { DetailLevel, Orientation, PageStyle } from './prompt.ts';
import type { ImageProviderId } from './providers/types.ts';

export interface PageRecord {
  id: string;
  createdAt: string;
  /** What was actually asked for, in the kid's words. */
  subject: string;
  /** The full composed prompt, kept so a page can be explained or re-run later. */
  prompt: string;
  provider: ImageProviderId;
  model: string;
  detail: DetailLevel;
  style: PageStyle;
  orientation: Orientation;
  file: string;
  mimeType: string;
  bytes: number;
  favorite: boolean;
}

export type NewPage = Omit<PageRecord, 'id' | 'createdAt' | 'file' | 'bytes' | 'favorite'>;

const INDEX_FILE = 'index.json';
const PAGES_DIR = 'pages';

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
};

function extensionFor(mimeType: string): string {
  return EXTENSIONS[mimeType.toLowerCase()] ?? 'png';
}

/** Sortable-by-time id that is also safe to use directly as a filename. */
function newId(): string {
  return `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
}

export class PageStore {
  readonly dataDir: string;
  readonly pagesDir: string;
  private readonly indexPath: string;
  private records: PageRecord[] = [];
  /** Serialises index writes so concurrent saves cannot interleave. */
  private writeChain: Promise<void> = Promise.resolve();

  private constructor(dataDir: string) {
    this.dataDir = dataDir;
    this.pagesDir = join(dataDir, PAGES_DIR);
    this.indexPath = join(dataDir, INDEX_FILE);
  }

  static async open(dataDir: string): Promise<PageStore> {
    const store = new PageStore(dataDir);
    await mkdir(store.pagesDir, { recursive: true });
    store.records = await store.readIndex();
    return store;
  }

  private async readIndex(): Promise<PageRecord[]> {
    let raw: string;
    try {
      raw = await readFile(this.indexPath, 'utf8');
    } catch {
      return [];
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as PageRecord[]) : [];
    } catch {
      // A corrupt index must not take the app down, and must not silently eat
      // the record of pages already on disk — move it aside and carry on.
      await rename(this.indexPath, `${this.indexPath}.corrupt-${Date.now()}`).catch(() => {});
      return [];
    }
  }

  /**
   * Atomic replace, so a crash mid-write cannot leave a truncated index.
   *
   * The leading `.catch` matters: the chain exists only to serialise writes, so
   * a rejection from the previous one must not be inherited. Without it a single
   * transient failure — a full disk, a backup tool touching permissions — would
   * leave `writeChain` permanently rejected and every later save would fail
   * without even attempting to write, for the life of the process.
   */
  private persist(): Promise<void> {
    const snapshot = JSON.stringify(this.records, null, 2);
    const attempt = this.writeChain.catch(() => undefined).then(async () => {
      const tmp = `${this.indexPath}.tmp`;
      await writeFile(tmp, snapshot, 'utf8');
      await rename(tmp, this.indexPath);
    });
    this.writeChain = attempt;
    return attempt;
  }

  /** Newest first. */
  list(): readonly PageRecord[] {
    return this.records;
  }

  get(id: string): PageRecord | undefined {
    return this.records.find((record) => record.id === id);
  }

  pathFor(record: PageRecord): string {
    return join(this.pagesDir, record.file);
  }

  async save(page: NewPage, image: Uint8Array): Promise<PageRecord> {
    const id = newId();
    const record: PageRecord = {
      ...page,
      id,
      createdAt: new Date().toISOString(),
      file: `${id}.${extensionFor(page.mimeType)}`,
      bytes: image.byteLength,
      favorite: false,
    };

    await writeFile(join(this.pagesDir, record.file), image);
    this.records.unshift(record);
    await this.persist();
    return record;
  }

  async setFavorite(id: string, favorite: boolean): Promise<PageRecord | undefined> {
    const record = this.get(id);
    if (!record) return undefined;
    record.favorite = favorite;
    await this.persist();
    return record;
  }

  async remove(id: string): Promise<boolean> {
    const index = this.records.findIndex((record) => record.id === id);
    if (index === -1) return false;
    const [record] = this.records.splice(index, 1);
    await this.persist();
    if (record) await rm(join(this.pagesDir, record.file), { force: true });
    return true;
  }
}
