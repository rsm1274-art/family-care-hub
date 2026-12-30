import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cryptoService } from './cryptoService';
import { clearPhotos, getPhotos, putPhotos } from './photoStore';
import { rekeyVault } from './rekey';
import { loadSecure, saveSecure } from './secureStorage';
import { STORAGE_KEY_DOCS, STORAGE_KEY_MEDS, STORAGE_KEY_PEOPLE } from './storageKeys';
import { unwrapDek } from './vault';

const OLD = '123456';
const NEW = '835162';
let oldCode: string;
const dump = () => JSON.stringify(Object.entries(localStorage).sort());

beforeEach(async () => {
  localStorage.clear();
  await clearPhotos();
  oldCode = await cryptoService.setupPin(OLD);
  await putPhotos({ p1: await cryptoService.encrypt('PHOTO') });
  await saveSecure(STORAGE_KEY_PEOPLE, [{ id: '1', name: 'Ada' }]);
  await saveSecure(STORAGE_KEY_MEDS, [{ id: 'm', labelPhotoId: 'p1' }, { id: 'n', labelPhotoId: 'gone' }]);
  await saveSecure(STORAGE_KEY_DOCS, []);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('locks an old backup, with its old PIN or code, out of everything saved since', async () => {
  const oldSlot = JSON.parse(localStorage.getItem('fch_vault')!).slots.pin;
  const newCode = await rekeyVault(NEW);

  const oldKey = await unwrapDek(oldSlot, OLD);
  cryptoService.openWithKey(oldKey);
  await expect(loadSecure(STORAGE_KEY_PEOPLE, [])).rejects.toThrow();

  cryptoService.lock();
  expect(await cryptoService.unlock(OLD)).toBe(false);
  expect(await cryptoService.unlockWithRecovery(oldCode)).toBe(false);
  expect(await cryptoService.unlockWithRecovery(newCode)).toBe(true);
  expect(await cryptoService.unlock(NEW)).toBe(true);
  expect(await loadSecure(STORAGE_KEY_PEOPLE, [])).toEqual([{ id: '1', name: 'Ada' }]);
});

it('moves photos to the new key, and keeps the reference to one that is missing', async () => {
  await rekeyVault(NEW);
  const [moved, missing] = await loadSecure<{ labelPhotoId: string }[]>(STORAGE_KEY_MEDS, []);
  const photos = await getPhotos([moved.labelPhotoId]);
  expect(await cryptoService.decrypt(photos[moved.labelPhotoId])).toBe('PHOTO');
  expect(missing.labelPhotoId).toBe('gone');
  await vi.waitFor(async () => expect(await getPhotos(['p1'])).toEqual({}));
});

it('changes nothing if photo storage is unavailable', async () => {
  const before = dump();
  vi.stubGlobal('indexedDB', { open: () => { throw new Error('blocked'); } });
  await expect(rekeyVault(NEW)).rejects.toThrow();
  vi.unstubAllGlobals();
  expect(dump()).toBe(before);
  expect(Object.keys(await getPhotos(['p1']))).toEqual(['p1']);
});

it.each([
  ['the app locks', () => cryptoService.lock()],
  ['the records change', () => localStorage.setItem(STORAGE_KEY_DOCS, 'newer')],
])('changes nothing if %s partway', async (_label, interrupt) => {
  const running = rekeyVault(NEW);
  running.catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 20));
  interrupt();
  const before = dump();
  await expect(running).rejects.toThrow();
  expect(dump()).toBe(before);
  cryptoService.lock();
  expect(await cryptoService.unlock(OLD)).toBe(true);
  expect(Object.keys(await getPhotos(['p1']))).toEqual(['p1']);
});
