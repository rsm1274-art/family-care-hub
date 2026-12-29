import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cryptoService } from '../cryptoService';
import { clearPhotos, getPhotos, putPhotos } from '../photoStore';
import type { Drive } from './googleDrive';
import { absorb, createReplica, toRecords, type StoredRecords } from './replica';
import { newLink, readInvite, readLink, SyncError, syncRound, writeInvite, writeLink, type SyncState } from './syncEngine';

const files = new Map<string, { text: string; revision: number }>();
const fakeDrive: Drive = {
  revision: async (id) => String(files.get(id)!.revision),
  read: async (id) => files.get(id)!.text,
  write: async (id, text) => {
    const revision = files.get(id)!.revision + 1;
    files.set(id, { text, revision });
    return String(revision);
  },
};
const MOM = {
  id: 'mom', name: 'Mom', dob: '', bloodType: '', insuranceProvider: '', policyNumber: '', medicalConditions: '',
  allergies: 'Penicillin', primaryPhysician: '', physicianContact: '',
};
const withPhoto: StoredRecords = {
  people: [MOM],
  medications: [{ id: 'm', personId: 'mom', name: 'Pill', dosage: '', frequency: '', labelPhotoId: 'p1' }],
  documents: [],
};
const stateFor = (records: StoredRecords, device: string): SyncState =>
  ({ replica: createReplica(records, device), conflicts: [], revived: [] });

let state: SyncState;
const commit = async (next: SyncState) => {
  state = next;
  return true;
};
const round = (custom = commit) => syncRound(fakeDrive, readLink()!, state, custom);

beforeEach(async () => {
  localStorage.clear();
  await clearPhotos();
  files.clear();
  files.set('R', { text: '', revision: 1 });
  files.set('P', { text: '', revision: 1 });
  await cryptoService.setupPin('123456');
  writeLink(newLink({ records: 'R', photos: 'P' }));
  await putPhotos({ p1: await cryptoService.encrypt('PHOTO') });
  state = stateFor(withPhoto, readLink()!.device);
});

afterEach(() => { vi.restoreAllMocks(); });

describe('syncRound', () => {
  it('uploads only encrypted data, then rests when nothing changed', async () => {
    expect(await round()).toBe(true);
    const text = files.get('R')!.text + files.get('P')!.text;
    for (const secret of ['Mom', 'Penicillin', 'PHOTO', 'Pill']) expect(text).not.toContain(secret);

    const read = vi.spyOn(fakeDrive, 'read');
    await round();
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();
  });

  it('delivers records and photos to a second device', async () => {
    await round();
    await clearPhotos();
    writeLink(newLink({ records: 'R', photos: 'P' }));
    state = stateFor({ people: [], medications: [], documents: [] }, 'other');
    await round();
    expect(toRecords(state.replica.items)).toEqual(withPhoto);
    expect(await cryptoService.decrypt((await getPhotos(['p1'])).p1)).toBe('PHOTO');
  });

  it('uploads nothing when the user edits during the round', async () => {
    const before = files.get('R')!.text;
    expect(await round(async () => false)).toBe(false);
    expect(files.get('R')!.text).toBe(before);
  });

  it('keeps a conflict when the upload after it fails, and reports it once', async () => {
    await round();
    const mine = state;
    const myLink = readLink()!; // each device has its own
    const theirs = absorb({ ...mine.replica, device: 'other' }, { ...withPhoto, people: [{ ...MOM, bloodType: 'A+' }] });
    state = { ...mine, replica: theirs };
    await round();
    writeLink(myLink);
    const later = { ...mine.replica, clock: Date.now() + 1000 };
    state = { ...mine, replica: absorb(later, { ...withPhoto, people: [{ ...MOM, bloodType: 'O+' }] }) };

    const write = vi.spyOn(fakeDrive, 'write').mockRejectedValueOnce(new Error('offline'));
    await expect(round()).rejects.toThrow();
    write.mockRestore();
    expect(state.conflicts).toHaveLength(1);
    await round();
    expect(state.conflicts).toHaveLength(1);
  });

  it('refuses files that belong to another vault, without touching them', async () => {
    await round();
    const before = files.get('R')!.text;
    await cryptoService.setupPin('123456'); // a new key
    writeLink(newLink({ records: 'R', photos: 'P' }));
    await expect(round()).rejects.toThrow(SyncError);
    expect(files.get('R')!.text).toBe(before);
  });

  it('keeps an invite through other syncs until the new device removes it', async () => {
    await round();
    const { code, slot } = await cryptoService.createInvite();
    await writeInvite(fakeDrive, readLink()!, slot);
    state = { ...state, replica: absorb(state.replica, { ...withPhoto, people: [{ ...MOM, bloodType: 'O-' }] }) };
    await round();

    const invite = await readInvite(fakeDrive, { records: 'R', photos: 'P' });
    await cryptoService.joinWithInvite(invite!, code, '654321');
    writeLink({ ...newLink({ records: 'R', photos: 'P' }), dropInvite: true });
    state = stateFor({ people: [], medications: [], documents: [] }, 'new');
    await round();
    expect(toRecords(state.replica.items).people[0].bloodType).toBe('O-');
    expect(await readInvite(fakeDrive, { records: 'R', photos: 'P' })).toBeNull();
    expect(readLink()!.dropInvite).toBeUndefined();
  });
});
