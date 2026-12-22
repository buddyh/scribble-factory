import { chmod, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { PageStore, type NewPage } from './storage.ts';

const dirs: string[] = [];

async function tempStore(): Promise<PageStore> {
  const dir = await mkdtemp(join(tmpdir(), 'scribble-test-'));
  dirs.push(dir);
  return PageStore.open(dir);
}

const page: NewPage = {
  subject: 'a happy cat',
  prompt: 'draw a happy cat, line art only',
  provider: 'gemini',
  model: 'gemini-3.1-flash-image',
  detail: 'kid',
  style: 'classic',
  orientation: 'portrait',
  mimeType: 'image/png',
};

afterEach(() => {
  dirs.length = 0;
});

describe('PageStore', () => {
  it('writes the image and returns a complete record', async () => {
    const store = await tempStore();
    const bytes = Buffer.from('fake-png-bytes');

    const record = await store.save(page, bytes);

    expect(record.id).toMatch(/^[a-z0-9]+-[0-9a-f]{8}$/);
    expect(record.file).toBe(`${record.id}.png`);
    expect(record.bytes).toBe(bytes.byteLength);
    expect(record.favorite).toBe(false);
    expect(record.subject).toBe('a happy cat');
    await expect(readFile(store.pathFor(record))).resolves.toEqual(bytes);
  });

  it('picks the file extension from the mime type', async () => {
    const store = await tempStore();
    const jpeg = await store.save({ ...page, mimeType: 'image/jpeg' }, Buffer.from('a'));
    const odd = await store.save({ ...page, mimeType: 'image/heif' }, Buffer.from('a'));

    expect(jpeg.file.endsWith('.jpg')).toBe(true);
    // Unknown types fall back to png rather than producing an extensionless file.
    expect(odd.file.endsWith('.png')).toBe(true);
  });

  it('lists newest first and survives a reopen', async () => {
    const store = await tempStore();
    const first = await store.save({ ...page, subject: 'first' }, Buffer.from('1'));
    const second = await store.save({ ...page, subject: 'second' }, Buffer.from('2'));

    expect(store.list().map((item) => item.id)).toEqual([second.id, first.id]);

    const reopened = await PageStore.open(store.dataDir);
    expect(reopened.list().map((item) => item.id)).toEqual([second.id, first.id]);
    expect(reopened.get(first.id)?.subject).toBe('first');
  });

  it('toggles favourite and persists it', async () => {
    const store = await tempStore();
    const record = await store.save(page, Buffer.from('1'));

    await store.setFavorite(record.id, true);
    const reopened = await PageStore.open(store.dataDir);
    expect(reopened.get(record.id)?.favorite).toBe(true);
  });

  it('reports a missing id rather than throwing', async () => {
    const store = await tempStore();
    await expect(store.setFavorite('nope', true)).resolves.toBeUndefined();
    await expect(store.remove('nope')).resolves.toBe(false);
    expect(store.get('nope')).toBeUndefined();
  });

  it('removes the record and its file', async () => {
    const store = await tempStore();
    const record = await store.save(page, Buffer.from('1'));

    await expect(store.remove(record.id)).resolves.toBe(true);
    expect(store.list()).toHaveLength(0);
    const files = await readdir(store.pagesDir);
    expect(files).not.toContain(record.file);
  });

  it('recovers from a corrupt index instead of failing to start', async () => {
    const store = await tempStore();
    await store.save(page, Buffer.from('1'));
    await writeFile(join(store.dataDir, 'index.json'), '{ this is not json');

    const reopened = await PageStore.open(store.dataDir);
    expect(reopened.list()).toEqual([]);

    // The damaged file is kept for inspection rather than deleted.
    const files = await readdir(store.dataDir);
    expect(files.some((name) => name.startsWith('index.json.corrupt-'))).toBe(true);
  });

  // Root ignores directory permissions, so the write below would not fail.
  it.skipIf(process.getuid?.() === 0)('recovers once a failing index write starts succeeding again', async () => {
    const store = await tempStore();
    const record = await store.save(page, Buffer.from('1'));

    // Make the index unwritable, so the next persist genuinely fails.
    await chmod(store.dataDir, 0o500);
    await expect(store.setFavorite(record.id, true)).rejects.toThrow();

    await chmod(store.dataDir, 0o700);

    // The write chain must not have inherited that rejection: a later,
    // perfectly healthy write has to be attempted rather than failing forever.
    await expect(store.setFavorite(record.id, true)).resolves.toBeDefined();

    const reopened = await PageStore.open(store.dataDir);
    expect(reopened.get(record.id)?.favorite).toBe(true);
  });

  it('keeps every record when saves are issued concurrently', async () => {
    const store = await tempStore();
    await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        store.save({ ...page, subject: `page ${index}` }, Buffer.from(`img${index}`)),
      ),
    );

    expect(store.list()).toHaveLength(12);
    const reopened = await PageStore.open(store.dataDir);
    expect(reopened.list()).toHaveLength(12);
  });
});
