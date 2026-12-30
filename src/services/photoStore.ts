// Encrypted photos, one IndexedDB entry each. localStorage allows about 5 MB
// for the whole site; IndexedDB is usually limited only by free disk space.
// This module sees ciphertext only. Encryption happens in recordPhotos.ts.

// Named for the app because github.io projects share one origin.
const DB_NAME = 'family-care-hub';
const STORE = 'photos';
// Safari can leave an open request unanswered. Unlocking must not hang on it.
const TIMEOUT_MS = 8000;

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      reject(new Error('Photo storage did not respond.'));
    }, TIMEOUT_MS);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => {
      clearTimeout(timer);
      reject(request.error);
    };
    request.onsuccess = () => {
      clearTimeout(timer);
      if (expired) request.result.close();
      else resolve(request.result);
    };
  });

/**
 * Runs one transaction and resolves after it commits. Opens a fresh connection
 * each time: phones drop idle connections while the app is in the background.
 */
const run = async <T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => T,
  entryCount = 1,
): Promise<T> => {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      // Strict: the records that point at a photo are written right after this.
      const tx = db.transaction(STORE, mode, { durability: 'strict' });
      const result = work(tx.objectStore(STORE));
      // A stalled write would otherwise hold up saving, and so locking, forever.
      const timer = setTimeout(() => {
        reject(new Error('Photo storage did not respond.'));
        try {
          tx.abort();
        } catch {
          // Already finished.
        }
      }, TIMEOUT_MS + entryCount * 250);
      tx.oncomplete = () => {
        clearTimeout(timer);
        resolve(result);
      };
      tx.onabort = () => {
        clearTimeout(timer);
        reject(tx.error ?? new Error('Photo storage failed.'));
      };
    });
  } finally {
    db.close();
  }
};

/** Writes every entry or none. */
export const putPhotos = (entries: Record<string, string>): Promise<void> =>
  run('readwrite', (store) => {
    for (const [id, sealed] of Object.entries(entries)) store.put(sealed, id);
  }, Object.keys(entries).length);

/** Returns the entries that exist. Missing ids are simply absent. */
export const getPhotos = async (ids: string[]): Promise<Record<string, string>> => {
  if (ids.length === 0) return {};
  const requests = await run('readonly', (store) => ids.map((id) => [id, store.get(id)] as const), ids.length);
  const found: Record<string, string> = {};
  for (const [id, request] of requests) {
    if (typeof request.result === 'string') found[id] = request.result;
  }
  return found;
};

export const deletePhotos = async (ids: string[]): Promise<void> => {
  if (ids.length === 0) return;
  await run('readwrite', (store) => {
    for (const id of ids) store.delete(id);
  });
};

export const clearPhotos = (): Promise<void> =>
  run('readwrite', (store) => {
    store.clear();
  });
