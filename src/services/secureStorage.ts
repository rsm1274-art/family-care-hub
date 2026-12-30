import { cryptoService } from './cryptoService';

// Records written before encryption existed are plain JSON arrays. Records
// written since are envelopes produced by cryptoService.encrypt. Telling them
// apart lets the first unlock after the update migrate transparently.
export const isEncrypted = (raw: string): boolean => {
  try {
    const parsed = JSON.parse(raw);
    return (
      parsed !== null &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      (parsed.v === 1 || parsed.v === 2) &&
      typeof parsed.iv === 'string' &&
      typeof parsed.data === 'string'
    );
  } catch {
    return false;
  }
};

/**
 * Read a value written by saveSecure, transparently upgrading pre-encryption
 * records.
 *
 * Throws if the vault is locked or the payload fails authentication. That is
 * deliberate: callers persist whatever this returns, so answering "no data"
 * on a failed read would overwrite intact records with an empty list.
 */
export const loadSecure = async <T>(key: string, fallback: T): Promise<T> => {
  const raw = localStorage.getItem(key);
  if (raw === null || raw === '') return fallback;

  if (!isEncrypted(raw)) {
    // Legacy plaintext. Returned as-is; the caller's next save seals it.
    return JSON.parse(raw) as T;
  }

  return JSON.parse(await cryptoService.decrypt(raw)) as T;
};

// Split from the write so callers can encrypt, then discard the result if a
// newer save has superseded it, rather than racing stale data onto disk.
export const sealSecure = async (value: unknown): Promise<string> =>
  cryptoService.encrypt(JSON.stringify(value));

/**
 * Writes every entry or none, in one step. Running out of space halfway would
 * otherwise leave a person saved without their medications.
 */
export const commitAll = (entries: Record<string, string>): void => {
  const previous = Object.keys(entries).map((key) => [key, localStorage.getItem(key)] as const);
  try {
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  } catch (e) {
    // Clear first: the old values are certain to fit once the new ones are gone.
    for (const [key] of previous) localStorage.removeItem(key);
    for (const [key, value] of previous) if (value !== null) localStorage.setItem(key, value);
    throw e;
  }
};

export const saveSecure = async (key: string, value: unknown): Promise<void> => {
  commitAll({ [key]: await sealSecure(value) });
};

/**
 * Checks whether persistent storage is currently granted by the browser.
 */
export const checkStoragePersistence = async (): Promise<boolean> => {
  if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persisted === 'function') {
    try {
      return await navigator.storage.persisted();
    } catch {
      return false;
    }
  }
  return false;
};

/**
 * Requests persistent storage from the browser to prevent eviction on cache pressure.
 */
export const requestPersistentStorage = async (): Promise<boolean> => {
  if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
    try {
      return await navigator.storage.persist();
    } catch {
      return false;
    }
  }
  return false;
};
