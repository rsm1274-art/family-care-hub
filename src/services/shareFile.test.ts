import { describe, it, expect } from 'vitest';
import type { Person } from '../types';
import type { Bundle } from './sharedRecord';
import { PasswordFileError, passwordProblem } from './passwordFile';
import { isSealedShare, openShare, sealShare } from './shareFile';
import { deriveKek } from './vault';
import { toBase64 } from './base64';

const DAD: Person = {
  id: 'dad', name: 'Robert Smith', dob: '1950-01-01', bloodType: 'A+', insuranceProvider: '', policyNumber: '',
  medicalConditions: '', allergies: 'penicillin', primaryPhysician: '', physicianContact: '',
};
const BUNDLE: Bundle = {
  person: DAD,
  medications: [{ id: 'm1', personId: 'dad', name: 'Lisinopril', dosage: '10mg', frequency: 'Daily', labelPhotoData: 'aGVsbG8=', labelPhotoId: 'local-id' }],
  documents: [{ id: 'd1', personId: 'dad', type: 'ID' }],
};
const PASSWORD = 'copper lantern Tuesday';

/** A file with the right password but contents this app would never write. */
const sealRaw = async (content: unknown) => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKek(PASSWORD, salt, 600_000);
  const additionalData = new TextEncoder().encode('family-care-hub-share/2');
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, new TextEncoder().encode(JSON.stringify(content)));
  return { format: 'family-care-hub-share' as const, version: 2, iterations: 600_000, salt: toBase64(salt), iv: toBase64(iv), data: toBase64(new Uint8Array(data)) };
};

describe('share files', () => {
  it('open with the password and hide everything without it', async () => {
    const text = await sealShare(BUNDLE, PASSWORD);
    for (const secret of ['Robert', 'penicillin', 'Lisinopril', 'aGVsbG8', PASSWORD]) expect(text).not.toContain(secret);

    const file = JSON.parse(text);
    expect(isSealedShare(file)).toBe(true);
    const { bundle, sharedAt } = await openShare(file, ` ${PASSWORD} `);
    expect(bundle.person).toMatchObject(DAD);
    expect(bundle.medications[0]).toMatchObject({ name: 'Lisinopril', labelPhotoData: 'aGVsbG8=' });
    expect(bundle.medications[0].labelPhotoId).toBeUndefined();
    expect(Number.isNaN(Date.parse(sharedAt))).toBe(false);
    await expect(openShare(file, 'copper lantern tuesday')).rejects.toThrow(PasswordFileError);
  });

  it('refuse altered data and doctored settings', async () => {
    const file = JSON.parse(await sealShare(BUNDLE, PASSWORD));
    const flipped = (file.data[0] === 'A' ? 'B' : 'A') + file.data.slice(1);
    await expect(openShare({ ...file, data: flipped }, PASSWORD)).rejects.toThrow(PasswordFileError);
    await expect(openShare({ ...file, iterations: 1e12 }, PASSWORD)).rejects.toThrow(/damaged/);
    await expect(openShare({ ...file, iterations: 1 }, PASSWORD)).rejects.toThrow(/damaged/);
    await expect(openShare({ ...file, version: 3 }, PASSWORD)).rejects.toThrow(/newer version/);
  });

  it('refuse malformed contents, and drop fields of the wrong type', async () => {
    await expect(openShare(await sealRaw({ person: { id: 'x' } }), PASSWORD)).rejects.toThrow(/damaged/);
    const { bundle } = await openShare(await sealRaw({
      person: { id: 'x', name: { evil: 1 }, allergies: 5 },
      medications: [{ id: 'm', personId: 'someone-else', name: 'A', labelPhotoData: '"><script>' }], documents: [],
    }), PASSWORD);
    expect(bundle.person).toMatchObject({ name: 'Unnamed', allergies: '' });
    expect(bundle.medications[0]).toMatchObject({ personId: 'x', labelPhotoData: undefined });
  });
});

describe('passwordProblem', () => {
  it.each(['short', '1950-01-01 1234', 'aaaaaaaaaaaaaa', 'robertsmith1950', '      abc      ', 'password1234', 'Qwerty-12345'])('refuses %j', (password) => {
    expect(passwordProblem(password, [DAD.name])).not.toBeNull();
  });
  it('accepts a few unrelated words', () => {
    expect(passwordProblem(PASSWORD, [DAD.name])).toBeNull();
  });
});
