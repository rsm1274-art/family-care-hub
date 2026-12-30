import type { Document, Medication } from '../types';
import { createVault, cryptoService, sealWith } from './cryptoService';
import { deletePhotos, getPhotos, putPhotos } from './photoStore';
import { forgetPhotos } from './recordPhotos';
import { commitAll, loadSecure } from './secureStorage';
import { RECORD_KEYS, STORAGE_KEY_DOCS, STORAGE_KEY_MEDS } from './storageKeys';
import { generateDek } from './vault';
import { VAULT_STORAGE_KEY } from './vaultTypes';

/**
 * Re-encrypts everything on this device under a brand new data key, with a new
 * PIN slot and a new recovery code. Without this, someone holding an old backup
 * and its old PIN would also hold the key to everything saved since.
 *
 * All or nothing. The new photos are stored under new ids first, then the
 * records and the vault switch over in one step. The caller must have no save in
 * flight, must block editing, and must reload the records afterwards.
 */
export const rekeyVault = async (pin: string): Promise<string> => {
  const oldKey = cryptoService.sessionKey();
  const before = RECORD_KEYS.map((key) => localStorage.getItem(key));
  const records = new Map<string, unknown>();
  for (const [i, key] of RECORD_KEYS.entries()) {
    if (before[i]) records.set(key, await loadSecure(key, null));
  }
  const medications = (records.get(STORAGE_KEY_MEDS) ?? []) as Medication[];
  const documents = (records.get(STORAGE_KEY_DOCS) ?? []) as Document[];

  const newKey = await generateDek();
  const newIds = new Map<string, string>();
  const newPhotos: Record<string, string> = {};
  const oldIds = [...medications.map((m) => m.labelPhotoId), ...documents.map((d) => d.frontPhotoId)]
    .filter((id) => id !== undefined);
  // If photo storage does not answer, this throws and nothing changes. Going on
  // would leave those photos under a key that is about to be discarded.
  for (const [id, sealed] of Object.entries(await getPhotos([...new Set(oldIds)]))) {
    let photo: string;
    try {
      photo = await cryptoService.decrypt(sealed);
    } catch (e) {
      if (!cryptoService.isUnlocked()) throw e;
      console.error('A damaged photo could not be re-encrypted', e);
      continue;
    }
    const newId = crypto.randomUUID();
    newIds.set(id, newId);
    newPhotos[newId] = await sealWith(newKey, photo);
  }
  const moved = (id: string | undefined) => (id && newIds.get(id)) ?? id;
  if (records.has(STORAGE_KEY_MEDS)) {
    records.set(STORAGE_KEY_MEDS, medications.map((m) => ({ ...m, labelPhotoId: moved(m.labelPhotoId) })));
  }
  if (records.has(STORAGE_KEY_DOCS)) {
    records.set(STORAGE_KEY_DOCS, documents.map((d) => ({ ...d, frontPhotoId: moved(d.frontPhotoId) })));
  }

  const { descriptor, recoveryCode } = await createVault(newKey, pin);
  const entries: Record<string, string> = { [VAULT_STORAGE_KEY]: JSON.stringify(descriptor) };
  for (const [key, value] of records) entries[key] = await sealWith(newKey, JSON.stringify(value));

  const drop = (ids: Iterable<string>) =>
    deletePhotos([...ids]).catch((e) => console.error('Could not delete unused photos', e));
  try {
    if (newIds.size > 0) await putPhotos(newPhotos);
    // Nothing is awaited from here to the switch.
    const unchanged = RECORD_KEYS.every((key, i) => localStorage.getItem(key) === before[i]);
    if (!unchanged || !cryptoService.isUnlocked() || cryptoService.sessionKey() !== oldKey) {
      throw new Error('The app was locked or the records changed. Nothing was re-encrypted.');
    }
    commitAll(entries);
  } catch (e) {
    void drop(newIds.values());
    throw e;
  }
  cryptoService.openWithKey(newKey);
  forgetPhotos();
  void drop(newIds.keys());
  return recoveryCode;
};
