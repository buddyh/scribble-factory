/**
 * Colouring progress lives on the tablet, in IndexedDB: one PNG of the colour
 * layer per page. Each kid's tablet keeps its own work, nothing goes back to
 * the server, and every call fails soft — a tablet in a private tab or with
 * storage cleared still colours, it just starts fresh next time.
 */

const DB_NAME = 'scribble-color';
const STORE = 'progress';

export interface Progress {
  pageId: string;
  /** The colour layer only; the lines are always re-drawn from the page. */
  image: Blob;
  width: number;
  height: number;
  updatedAt: string;
}

let dbPromise: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: 'pageId' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB unavailable'));
  });
  dbPromise.catch(() => {
    dbPromise = undefined;
  });
  return dbPromise;
}

function run<T>(mode: IDBTransactionMode, body: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const request = body(db.transaction(STORE, mode).objectStore(STORE));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
      }),
  );
}

export async function loadProgress(pageId: string): Promise<Progress | undefined> {
  try {
    return await run<Progress | undefined>('readonly', (s) => s.get(pageId));
  } catch {
    return undefined;
  }
}

export async function saveProgress(progress: Progress): Promise<void> {
  try {
    await run('readwrite', (s) => s.put(progress));
  } catch {
    // Losing autosave is better than interrupting a kid mid-picture.
  }
}

export async function clearProgress(pageId: string): Promise<void> {
  try {
    await run('readwrite', (s) => s.delete(pageId));
  } catch {
    // Nothing to clear.
  }
}

/** Page ids that have colouring in progress. */
export async function startedPageIds(): Promise<Set<string>> {
  try {
    const keys = await run<IDBValidKey[]>('readonly', (s) => s.getAllKeys());
    return new Set(keys.map(String));
  } catch {
    return new Set();
  }
}
