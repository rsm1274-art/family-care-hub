import type { Document, Medication } from '../types';
import { cryptoService } from './cryptoService';
import { deletePhotos, getPhotos, putPhotos } from './photoStore';

// The app works with photos inline on each record. On disk, a record holds only
// a photo id, and the encrypted photo sits in photoStore under that id. This
// module converts between the two.

type PhotoRecords = { medications: Medication[]; documents: Document[] };

/** Photos stored or being stored this session, by content. Cleared on lock. */
const known = new Map<string, { id: string; stored: Promise<boolean> }>();
/** Ids named by the records currently on disk. */
let referenced: string[] = [];

export const forgetPhotos = (): void => {
  known.clear();
  referenced = [];
};

export const referencedPhotoIds = (): string[] => referenced;

const store = async (id: string, photo: string): Promise<boolean> => {
  try {
    await putPhotos({ [id]: await cryptoService.encrypt(photo) });
    return true;
  } catch (e) {
    console.error('Photo storage is unavailable', e);
    return false;
  }
};

/**
 * Stores any new photo and returns its id, or null if it could not be stored.
 * `known` is filled before the write starts, so overlapping saves share one
 * write rather than storing the photo twice.
 */
const idFor = async (photo: string): Promise<string | null> => {
  let entry = known.get(photo);
  if (!entry) {
    const id = crypto.randomUUID();
    entry = { id, stored: store(id, photo) };
    known.set(photo, entry);
  }
  if (await entry.stored) return entry.id;
  if (known.get(photo) === entry) known.delete(photo); // retry on the next save
  return null;
};

/**
 * Splits photos out of the records. The photos are safely stored before this
 * resolves, so the caller can write records that point at them. If IndexedDB is
 * unavailable, the photo stays inline, as it was before v1.1.
 */
export const detachPhotos = async (records: PhotoRecords) => {
  const ids = new Set<string>();
  const detach = async (photo: string | undefined, currentId: string | undefined) => {
    const id = photo ? await idFor(photo) : currentId;
    if (id) ids.add(id);
    return id ? { photo: undefined, id } : { photo, id: undefined };
  };

  const medications: Medication[] = [];
  for (const med of records.medications) {
    const { photo, id } = await detach(med.labelPhotoData, med.labelPhotoId);
    medications.push({ ...med, labelPhotoData: photo, labelPhotoId: id });
  }
  const documents: Document[] = [];
  for (const doc of records.documents) {
    const { photo, id } = await detach(doc.frontPhotoData, doc.frontPhotoId);
    documents.push({ ...doc, frontPhotoData: photo, frontPhotoId: id });
  }
  return { medications, documents, photoIds: [...ids] };
};

/** Call once records naming exactly these ids are on disk. Deletes photos no longer used. */
export const photosCommitted = (photoIds: string[]): void => {
  const inUse = new Set(photoIds);
  const unused = new Set(referenced.filter((id) => !inUse.has(id)));
  for (const [photo, { id }] of known) {
    if (inUse.has(id)) continue;
    unused.add(id);
    known.delete(photo);
  }
  referenced = photoIds;
  // A failure leaves unreachable ciphertext behind, not a broken record.
  deletePhotos([...unused]).catch((e) => console.error('Could not delete old photos', e));
};

/**
 * Puts photos back on the records. Call adopt() on the result to use it. A photo that cannot be read
 * keeps its id and is counted in `unavailable`: the medical text must open even
 * then, and the next save must not drop the reference.
 */
export const attachPhotos = async (records: PhotoRecords) => {
  const ids = [
    ...records.medications.map((med) => med.labelPhotoId),
    ...records.documents.map((doc) => doc.frontPhotoId),
  ].filter((id) => id !== undefined);
  const hasInline =
    records.medications.some((med) => med.labelPhotoData) || records.documents.some((doc) => doc.frontPhotoData);

  let sealed: Record<string, string> = {};
  try {
    sealed = await getPhotos(ids);
  } catch (e) {
    console.error('Photo storage could not be read', e);
  }

  const photoIds = [...new Set(ids)];
  const photos = new Map<string, string>();
  for (const [id, value] of Object.entries(sealed)) {
    try {
      const photo = await cryptoService.decrypt(value);
      photos.set(id, photo);
    } catch (e) {
      console.error('A photo could not be decrypted', e);
    }
  }

  return {
    medications: records.medications.map((med): Medication => {
      const photo = med.labelPhotoId && photos.get(med.labelPhotoId);
      return photo ? { ...med, labelPhotoData: photo, labelPhotoId: undefined } : med;
    }),
    documents: records.documents.map((doc): Document => {
      const photo = doc.frontPhotoId && photos.get(doc.frontPhotoId);
      return photo ? { ...doc, frontPhotoData: photo, frontPhotoId: undefined } : doc;
    }),
    /** True for records saved before v1.1, which need one save to move their photos. */
    hasInline,
    unavailable: photoIds.filter((id) => !photos.has(id)).length,
    /**
     * Makes these the current photos. Separate, and synchronous, so a sync can
     * switch records and photos in one step or abandon both. Photos that only
     * the previous records used are deleted.
     */
    adopt: () => {
      for (const [id, photo] of photos) known.set(photo, { id, stored: Promise.resolve(true) });
      photosCommitted(photoIds);
    },
  };
};
