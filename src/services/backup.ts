import { VAULT_KEYS, LEGACY_SALT_KEY, LEGACY_VALIDATION_KEY } from './cryptoService';
import { VAULT_STORAGE_KEY } from './vaultTypes';
import { isEncrypted } from './secureStorage';
import { deletePhotos, getPhotos, putPhotos } from './photoStore';
import { eraseAllData, ownedKeys, RECORD_KEYS, SETTINGS_KEY } from './storageKeys';

/** Encrypted photos by id. Exists only in backup files, never in localStorage. */
const PHOTOS_KEY = 'fch_photos';

/** Thrown for a file we refuse to restore. The message is safe to show. */
export class BackupError extends Error {}

/**
 * The encrypted backup: ciphertext exactly as stored, plus the wrapped keys
 * needed to open it. Without VAULT_KEYS a restore lands in setup mode and the
 * records can never be decrypted. `missingPhotos` counts photos that could not
 * be read; the caller must tell the user rather than imply a full backup.
 */
export const buildBackup = async (photoIds: string[]) => {
  const backup: Record<string, string | Record<string, string>> = {};
  for (const key of [...RECORD_KEYS, ...VAULT_KEYS, SETTINGS_KEY]) {
    const value = localStorage.getItem(key);
    if (value !== null) backup[key] = value;
  }
  let photos: Record<string, string> = {};
  try {
    photos = await getPhotos(photoIds);
  } catch (e) {
    console.error('Photos could not be read for the backup', e);
  }
  backup[PHOTOS_KEY] = photos;
  return { backup, missingPhotos: photoIds.filter((id) => !(id in photos)).length };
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
export const parseBackup = (fileText: string) => {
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

  // Absent from backups made before v1.1, which hold photos inside the records.
  const photos = (json as Record<string, unknown>)[PHOTOS_KEY] ?? {};
  if (
    typeof photos !== 'object' || Array.isArray(photos) ||
    !Object.values(photos).every((value) => typeof value === 'string' && isEncrypted(value))
  ) {
    throw new BackupError('That backup file is damaged.');
  }
  return { entries, photos: photos as Record<string, string> };
};

/** Replaces this app's data with a backup, or leaves everything as it was. */
export const restoreBackup = async (fileText: string): Promise<void> => {
  const { entries, photos } = parseBackup(fileText); // throws before anything is touched

  // Photos first, so the restored records never point at something missing.
  if (Object.keys(photos).length > 0) {
    try {
      await putPhotos(photos);
    } catch (e) {
      console.error('Photo restore failed', e);
      throw new BackupError('The photos in that backup could not be saved. This device may be low on storage.');
    }
  }

  const previous = ownedKeys().map((key) => [key, localStorage.getItem(key) ?? ''] as const);

  eraseAllData();
  try {
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  } catch {
    eraseAllData();
    for (const [key, value] of previous) localStorage.setItem(key, value);
    await deletePhotos(Object.keys(photos)).catch(() => {});
    throw new BackupError('There is not enough storage on this device to restore that backup.');
  }
};
