import { VAULT_KEYS, LEGACY_SALT_KEY, LEGACY_VALIDATION_KEY } from './cryptoService';
import { VAULT_STORAGE_KEY } from './vaultTypes';
import { isEncrypted } from './secureStorage';
import { eraseAllData, ownedKeys, RECORD_KEYS, SETTINGS_KEY } from './storageKeys';

/** Thrown for a file we refuse to restore. The message is safe to show. */
export class BackupError extends Error {}

/**
 * The encrypted backup: ciphertext exactly as stored, plus the wrapped keys
 * needed to open it. Without VAULT_KEYS a restore lands in setup mode and the
 * records can never be decrypted.
 */
export const buildBackup = (): Record<string, string> => {
  const backup: Record<string, string> = {};
  for (const key of [...RECORD_KEYS, ...VAULT_KEYS, SETTINGS_KEY]) {
    const value = localStorage.getItem(key);
    if (value !== null) backup[key] = value;
  }
  return backup;
};

const parses = (value: string): boolean => {
  try {
    JSON.parse(value);
    return true;
  } catch {
    return false;
  }
};

const hasPinSlot = (vault: string | undefined): boolean => {
  if (!vault || !parses(vault)) return false;
  return !!JSON.parse(vault)?.slots?.pin;
};

/** Validates a backup file and returns only the entries that belong to this app. */
export const parseBackup = (fileText: string): Record<string, string> => {
  let json: unknown;
  try {
    json = JSON.parse(fileText);
  } catch {
    throw new BackupError('That file is not a Family Care Hub backup.');
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    throw new BackupError('That file is not a Family Care Hub backup.');
  }
  if ('format' in json) {
    throw new BackupError('That is a share file, not a backup. Set up a PIN, then import it from Settings.');
  }

  // Older backups wrote null for keys that did not exist. Skip those.
  const entries: Record<string, string> = {};
  for (const key of [...RECORD_KEYS, ...VAULT_KEYS, SETTINGS_KEY]) {
    const value = (json as Record<string, unknown>)[key];
    if (typeof value === 'string' && value !== '') entries[key] = value;
  }

  const records = RECORD_KEYS.filter((key) => key in entries).map((key) => entries[key]);
  if (records.length === 0) throw new BackupError('That file is not a Family Care Hub backup.');
  if (!records.every(parses)) throw new BackupError('That backup file is damaged.');

  const hasKeys =
    hasPinSlot(entries[VAULT_STORAGE_KEY]) ||
    (LEGACY_SALT_KEY in entries && LEGACY_VALIDATION_KEY in entries);
  if (records.some(isEncrypted) && !hasKeys) {
    throw new BackupError('That backup is missing its encryption keys and cannot be opened.');
  }
  return entries;
};

/** Replaces this app's data with a backup, or leaves everything as it was. */
export const restoreBackup = (fileText: string): void => {
  const entries = parseBackup(fileText); // throws before anything is touched
  const previous = ownedKeys().map((key) => [key, localStorage.getItem(key) ?? ''] as const);

  eraseAllData();
  try {
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  } catch {
    eraseAllData();
    for (const [key, value] of previous) localStorage.setItem(key, value);
    throw new BackupError('There is not enough storage on this device to restore that backup.');
  }
};
