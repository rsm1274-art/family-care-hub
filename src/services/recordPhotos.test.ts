import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Document, Medication } from '../types';
import { cryptoService } from './cryptoService';
import { clearPhotos, getPhotos, putPhotos } from './photoStore';
import { attachPhotos, detachPhotos, forgetPhotos, photosCommitted, referencedPhotoIds } from './recordPhotos';

const med = (id: string, extra: Partial<Medication> = {}): Medication =>
  ({ id, personId: '1', name: id, dosage: '', frequency: '', ...extra });
const doc = (id: string, extra: Partial<Document> = {}): Document => ({ id, personId: '1', type: 'ID', ...extra });

const save = async (medications: Medication[], documents: Document[] = []) => {
  const stored = await detachPhotos({ medications, documents });
  photosCommitted(stored.photoIds);
  return stored;
};

beforeEach(async () => {
  localStorage.clear();
  forgetPhotos();
  await clearPhotos();
  await cryptoService.setupPin('123456');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('record photos', () => {
  it('stores photos encrypted, outside the records, and brings them back', async () => {
    const stored = await save([med('a', { labelPhotoData: 'PHOTO-A' })], [doc('b', { frontPhotoData: 'PHOTO-B' })]);
    expect(JSON.stringify(stored)).not.toContain('PHOTO');
    const raw = await getPhotos(stored.photoIds);
    expect(Object.keys(raw)).toHaveLength(2);
    expect(JSON.stringify(raw)).not.toContain('PHOTO');

    forgetPhotos(); // lock
    const loaded = await attachPhotos(stored);
    loaded.adopt();
    expect(loaded.medications[0].labelPhotoData).toBe('PHOTO-A');
    expect(loaded.documents[0].frontPhotoData).toBe('PHOTO-B');
    expect(loaded.unavailable).toBe(0);
  });

  it('does not store a photo again when it has not changed, even across overlapping saves', async () => {
    const records = [med('a', { labelPhotoData: 'PHOTO' })];
    const [one, two] = await Promise.all([
      detachPhotos({ medications: records, documents: [] }),
      detachPhotos({ medications: records, documents: [] }),
    ]);
    expect(one.photoIds).toEqual(two.photoIds);
    forgetPhotos();
    const loaded = await attachPhotos(one);
    loaded.adopt();
    expect((await save(loaded.medications)).photoIds).toEqual(one.photoIds);
  });

  it('deletes a removed photo only after the records no longer name it', async () => {
    const { photoIds } = await save([med('a', { labelPhotoData: 'PHOTO' })]);
    const next = await detachPhotos({ medications: [med('a')], documents: [] });
    expect(Object.keys(await getPhotos(photoIds))).toHaveLength(1);
    photosCommitted(next.photoIds);
    await vi.waitFor(async () => expect(await getPhotos(photoIds)).toEqual({}));
  });

  it('opens the records and keeps the reference when a photo is missing or damaged', async () => {
    const stored = await save([med('a', { labelPhotoData: 'A' }), med('b', { labelPhotoData: 'B' })]);
    forgetPhotos();
    const [first] = stored.photoIds;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await putPhotos({ [first]: '{"v":2,"iv":"AAAAAAAAAAAAAAAA","data":"AAAAAAAAAAAAAAAAAAAAAAAAAAAA"}' });

    const loaded = await attachPhotos(stored);
    loaded.adopt();
    expect(loaded.unavailable).toBe(1);
    expect(loaded.medications[0]).toMatchObject({ name: 'a', labelPhotoId: first });
    expect(loaded.medications[1].labelPhotoData).toBe('B');

    await save(loaded.medications);
    expect(referencedPhotoIds()).toContain(first);
    expect(Object.keys(await getPhotos([first]))).toHaveLength(1);
  });

  it('keeps photos inline when IndexedDB is unavailable, then moves them later', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('indexedDB', { open: () => { throw new Error('blocked'); } });
    const stored = await save([med('a', { labelPhotoData: 'PHOTO' })]);
    expect(stored.medications[0].labelPhotoData).toBe('PHOTO');
    vi.unstubAllGlobals();

    const loaded = await attachPhotos(stored);
    loaded.adopt();
    expect(loaded.hasInline).toBe(true);
    expect((await save(loaded.medications)).medications[0].labelPhotoData).toBeUndefined();
  });
});
