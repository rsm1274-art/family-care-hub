import { VAULT_KEYS } from './cryptoService';

export const STORAGE_KEY_PEOPLE = 'fch_secure_people';
export const STORAGE_KEY_MEDS = 'fch_secure_meds';
export const STORAGE_KEY_DOCS = 'fch_secure_documents';
export const RECORD_KEYS = [STORAGE_KEY_PEOPLE, STORAGE_KEY_MEDS, STORAGE_KEY_DOCS];

export const SETTINGS_KEY = 'fch_settings';
export const LAST_BACKUP_KEY = 'fch_last_backup';

/**
 * Every localStorage key this app owns. Never use localStorage.clear():
 * localStorage is shared by every project hosted on the same github.io origin.
 */
export const ownedKeys = (): string[] =>
  Object.keys(localStorage).filter((key) => key.startsWith('fch_') || VAULT_KEYS.includes(key));

/** Removes the vault, records and settings. Photos are separate: see clearPhotos. */
export const eraseAllData = (): void => {
  for (const key of ownedKeys()) localStorage.removeItem(key);
};
