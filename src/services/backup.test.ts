import { beforeEach, describe, expect, it } from 'vitest';
import { buildBackup, parseBackup, restoreBackup } from './backup';
import { cryptoService } from './cryptoService';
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
    const file = JSON.stringify(buildBackup());
    expect(file).not.toContain('Ada');

    cryptoService.lock();
    eraseAllData();
    expect(cryptoService.isSetup()).toBe(false);

    restoreBackup(file);
    expect(await cryptoService.unlock(PIN)).toBe(true);
    expect(await loadSecure(STORAGE_KEY_PEOPLE, [])).toEqual(PEOPLE);
  });

  it('skips the nulls that older backups wrote for missing keys', async () => {
    await cryptoService.setupPin(PIN);
    await saveSecure(STORAGE_KEY_PEOPLE, PEOPLE);
    const old = { ...buildBackup(), [STORAGE_KEY_DOCS]: null, secure_health_salt: null };

    restoreBackup(JSON.stringify(old));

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
  ])('refuses %s and leaves existing data alone', (_label, file) => {
    localStorage.setItem(STORAGE_KEY_PEOPLE, 'existing');
    expect(() => restoreBackup(file)).toThrow();
    expect(localStorage.getItem(STORAGE_KEY_PEOPLE)).toBe('existing');
  });

  it('ignores keys that do not belong to this app', () => {
    const parsed = parseBackup(JSON.stringify({ [STORAGE_KEY_PEOPLE]: '[]', other: 'x' }));
    expect(Object.keys(parsed)).toEqual([STORAGE_KEY_PEOPLE]);
  });

  it('erases only this app\'s keys', () => {
    localStorage.setItem('another_project', 'keep');
    localStorage.setItem(STORAGE_KEY_PEOPLE, '[]');
    eraseAllData();
    expect(localStorage.getItem('another_project')).toBe('keep');
    expect(localStorage.getItem(STORAGE_KEY_PEOPLE)).toBeNull();
  });
});
