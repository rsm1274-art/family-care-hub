import { beforeEach, describe, expect, it } from 'vitest';
import { buildBackup, isSealedBackup, parseBackup, restoreBackup, restoreSealedBackup, sealBackup } from './backup';
import { cryptoService } from './cryptoService';
import { clearPhotos, getPhotos, putPhotos } from './photoStore';
import { loadSecure, saveSecure } from './secureStorage';
import { eraseAllData, STORAGE_KEY_DOCS, STORAGE_KEY_PEOPLE } from './storageKeys';

const PIN = '123456';
const PEOPLE = [{ id: '1', name: 'Ada' }];

describe('backup', () => {
  beforeEach(() => {
    localStorage.clear();
    cryptoService.lock();
  });

  it('round-trips through erase and restore', async () => {
    await cryptoService.setupPin(PIN);
    await saveSecure(STORAGE_KEY_PEOPLE, PEOPLE);
    const file = JSON.stringify((await buildBackup([])).backup);
    expect(file).not.toContain('Ada');

    cryptoService.lock();
    eraseAllData();
    expect(cryptoService.isSetup()).toBe(false);

    await restoreBackup(file);
    expect(await cryptoService.unlock(PIN)).toBe(true);
    expect(await loadSecure(STORAGE_KEY_PEOPLE, [])).toEqual(PEOPLE);
  });

  it('skips the nulls that older backups wrote for missing keys', async () => {
    await cryptoService.setupPin(PIN);
    await saveSecure(STORAGE_KEY_PEOPLE, PEOPLE);
    const old = { ...(await buildBackup([])).backup, [STORAGE_KEY_DOCS]: null, secure_health_salt: null };

    await restoreBackup(JSON.stringify(old));

    // setItem(key, null) would have stored the string "null".
    expect(localStorage.getItem(STORAGE_KEY_DOCS)).toBeNull();
    expect(localStorage.getItem('secure_health_salt')).toBeNull();
  });

  it.each([
    ['invalid JSON', 'not json'],
    ['unrelated JSON', '{"a":1}'],
    ['an array', '[]'],
    ['a share file', '{"format":"family-care-hub-export","people":[]}'],
    ['ciphertext without its keys', JSON.stringify({ [STORAGE_KEY_PEOPLE]: '{"v":2,"iv":"a","data":"b"}' })],
  ])('refuses %s and leaves existing data alone', async (_label, file) => {
    localStorage.setItem(STORAGE_KEY_PEOPLE, 'existing');
    await expect(restoreBackup(file)).rejects.toThrow();
    expect(localStorage.getItem(STORAGE_KEY_PEOPLE)).toBe('existing');
  });

  it('carries photos, and reports any it could not read', async () => {
    await cryptoService.setupPin(PIN);
    await saveSecure(STORAGE_KEY_PEOPLE, PEOPLE);
    const sealed = await cryptoService.encrypt('PHOTO');
    await putPhotos({ p1: sealed });

    const { backup, missingPhotos } = await buildBackup(['p1', 'gone']);
    expect(missingPhotos).toBe(1);
    await clearPhotos();
    await restoreBackup(JSON.stringify(backup));

    expect(await getPhotos(['p1'])).toEqual({ p1: sealed });
    expect(localStorage.getItem('fch_photos')).toBeNull();
  });

  it('refuses a backup whose photos are not encrypted entries', async () => {
    const file = JSON.stringify({ [STORAGE_KEY_PEOPLE]: '[]', fch_photos: { p1: 'junk' } });
    await expect(restoreBackup(file)).rejects.toThrow(/damaged/);
  });

  describe('with a password', () => {
    const PASSWORD = 'copper lantern tuesday';
    const makeFile = async () => {
      await cryptoService.setupPin(PIN);
      await saveSecure(STORAGE_KEY_PEOPLE, PEOPLE);
      return JSON.parse(await sealBackup((await buildBackup([])).backup, PASSWORD));
    };

    it('needs only the password, and shows nothing a PIN could open', async () => {
      const file = await makeFile();
      expect(isSealedBackup(file)).toBe(true);
      expect(JSON.stringify(file)).not.toMatch(/fch_vault|slots|wrappedDek/);
      cryptoService.lock();
      eraseAllData();

      await restoreSealedBackup(file, PASSWORD);
      expect(cryptoService.isUnlocked()).toBe(true);
      expect(await loadSecure(STORAGE_KEY_PEOPLE, [])).toEqual(PEOPLE);
      // If the app closes before a new PIN is chosen, the old one still works.
      cryptoService.lock();
      expect(await cryptoService.unlock(PIN)).toBe(true);
    });

    it('changes nothing when the password is wrong', async () => {
      const file = await makeFile();
      cryptoService.lock();
      localStorage.setItem(STORAGE_KEY_PEOPLE, 'existing');
      await expect(restoreSealedBackup(file, 'copper lantern monday')).rejects.toThrow(/did not open/);
      expect(localStorage.getItem(STORAGE_KEY_PEOPLE)).toBe('existing');
      expect(cryptoService.isUnlocked()).toBe(false);
      expect(() => parseBackup(JSON.stringify(file))).toThrow(/password/);
    });
  });

  it('ignores keys that do not belong to this app', () => {
    const parsed = parseBackup(JSON.stringify({ [STORAGE_KEY_PEOPLE]: '[]', other: 'x' }));
    expect(Object.keys(parsed.entries)).toEqual([STORAGE_KEY_PEOPLE]);
  });

  it('erases only this app\'s keys', () => {
    localStorage.setItem('another_project', 'keep');
    localStorage.setItem(STORAGE_KEY_PEOPLE, '[]');
    eraseAllData();
    expect(localStorage.getItem('another_project')).toBe('keep');
    expect(localStorage.getItem(STORAGE_KEY_PEOPLE)).toBeNull();
  });
});
