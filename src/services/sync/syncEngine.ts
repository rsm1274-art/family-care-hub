import { cryptoService } from '../cryptoService';
import { getPhotos, putPhotos } from '../photoStore';
import { isEncrypted, loadSecure } from '../secureStorage';
import type { VaultSlot } from '../vaultTypes';
import type { Drive, SyncFiles } from './googleDrive';
import {
  createReplica, forUpload, markSynced, merge, sameItems,
  type Conflict, type Items, type Replica, type StoredRecords,
} from './replica';

/** Which Drive files this device syncs with, and what it last saw there. Not secret. */
const LINK_KEY = 'fch_sync_link';
/** The replica and any unread conflicts, encrypted like the records. */
export const SYNC_STATE_KEY = 'fch_secure_sync';

export type SyncLink = SyncFiles & {
  device: string;
  recordsRevision?: string;
  photosRevision?: string;
  /** Photo ids in the Drive file as of photosRevision. */
  photoIds?: string[];
  /** The replica clock at the last upload. A higher clock means unsent edits. */
  syncedClock?: number;
  /** Set by a device that has just joined, to remove the used invite. */
  dropInvite?: boolean;
};

export type SyncState = { replica: Replica; conflicts: Conflict[]; revived: string[] };

/** An error whose message can be shown as is. */
export class SyncError extends Error {}

export const readLink = (): SyncLink | null => {
  try {
    const link = JSON.parse(localStorage.getItem(LINK_KEY) ?? 'null');
    return link?.records && link.photos && link.device ? link : null;
  } catch {
    return null;
  }
};
export const writeLink = (link: SyncLink): void => localStorage.setItem(LINK_KEY, JSON.stringify(link));
export const newLink = (files: SyncFiles): SyncLink => ({ ...files, device: crypto.randomUUID().slice(0, 8) });
export const unlink = (): void => {
  localStorage.removeItem(LINK_KEY);
  localStorage.removeItem(SYNC_STATE_KEY);
};

/** Loads the sync state, or starts one from the records if this device just linked. */
export const loadSyncState = async (link: SyncLink, records: StoredRecords): Promise<SyncState> => {
  // Unreadable sync history must not keep someone out of their records. Starting
  // over is safe: the next sync reports any differences it finds.
  const saved = await loadSecure<SyncState | null>(SYNC_STATE_KEY, null).catch((e) => {
    console.error('Sync history could not be read', e);
    return null;
  });
  return saved ?? { replica: createReplica(records, link.device), conflicts: [], revived: [] };
};

// --- Records file -----------------------------------------------------------
// { v, data, invite? }: `data` is encrypted with the vault key. `invite` is that
// key wrapped by a one-time 160-bit code that is never stored here.

type RecordsFile = { v: 1; data?: string; invite?: VaultSlot };

const parseRecordsFile = (text: string): RecordsFile => {
  if (text.trim() === '') return { v: 1 }; // just created
  let file: RecordsFile;
  try {
    file = JSON.parse(text);
  } catch {
    throw new SyncError('The shared records file is damaged. Nothing on this device was changed.');
  }
  if (file?.v !== 1) throw new SyncError('Another caregiver has a newer version of this app. Reload to update.');
  return file;
};

const openItems = async (file: RecordsFile): Promise<Items> => {
  if (!file.data) return {};
  try {
    return JSON.parse(await cryptoService.decrypt(file.data));
  } catch {
    throw new SyncError(
      'The files in this Google Drive belong to a different Family Care Hub setup, so nothing was synced. ' +
        'To join that setup, erase this device and choose "Join another caregiver" on the first screen.',
    );
  }
};

export const readInvite = async (drive: Drive, files: SyncFiles): Promise<VaultSlot | null> =>
  parseRecordsFile(await drive.read(files.records)).invite ?? null;

export const writeInvite = async (drive: Drive, link: SyncLink, invite: VaultSlot): Promise<void> => {
  const file = parseRecordsFile(await drive.read(link.records));
  if (!file.data) throw new SyncError('Wait for the first sync to finish, then create the invite.');
  await openItems(file); // never hand out a key that does not fit the file
  await drive.write(link.records, JSON.stringify({ ...file, invite }));
};

// --- Photos file ------------------------------------------------------------
// { id: encrypted photo }. Entries never change, so merging is a simple union.

const parsePhotosFile = (text: string): Record<string, string> => {
  if (text.trim() === '') return {};
  try {
    const photos = Object.entries(JSON.parse(text) as Record<string, unknown>);
    return Object.fromEntries(photos.filter((entry): entry is [string, string] => typeof entry[1] === 'string' && isEncrypted(entry[1])));
  } catch {
    return {}; // devices that hold the photos will upload them again
  }
};

const photoIdsIn = (items: Items): string[] => [
  ...new Set(
    Object.values(items)
      .flatMap((item) => [item.fields?.labelPhotoId, item.fields?.frontPhotoId])
      .filter((id) => id !== undefined),
  ),
];

/**
 * One round: download, merge, save here, then upload.
 *
 * `commit` saves the merged state on this device. It returns false if the
 * records changed meanwhile, and the round then stops with nothing uploaded.
 * Saving before uploading matters: conflicts are stored with that save, so a
 * failed upload cannot make one disappear.
 *
 * Returns true if finished, false if it should run again.
 */
export const syncRound = async (
  drive: Drive,
  link: SyncLink,
  state: SyncState,
  commit: (next: SyncState, recordsChanged: boolean) => Promise<boolean>,
): Promise<boolean> => {
  // Read before the content: a change in between is then seen as new next time.
  const recordsRevision = await drive.revision(link.records);
  const photosRevision = await drive.revision(link.photos);
  if (
    recordsRevision === link.recordsRevision &&
    photosRevision === link.photosRevision &&
    state.replica.clock === link.syncedClock &&
    !link.dropInvite
  ) {
    return true;
  }

  const file = parseRecordsFile(await drive.read(link.records));
  const remote = await openItems(file);
  const merged = merge(state.replica, remote);
  let next: SyncState = {
    replica: { ...state.replica, items: merged.items, clock: merged.clock },
    conflicts: [...state.conflicts, ...merged.conflicts],
    revived: [...state.revived, ...merged.revived],
  };

  // Fetch photos before saving, so new records arrive with their pictures.
  const needed = photoIdsIn(merged.items);
  const local = await getPhotos(needed);
  let remotePhotos: Record<string, string> | null = null;
  let remoteIds = link.photoIds ?? [];
  if (photosRevision !== link.photosRevision || needed.some((id) => !(id in local) && remoteIds.includes(id))) {
    remotePhotos = parsePhotosFile(await drive.read(link.photos));
    remoteIds = Object.keys(remotePhotos);
    const arriving = Object.fromEntries(
      Object.entries(remotePhotos).filter(([id]) => needed.includes(id) && !(id in local)),
    );
    if (Object.keys(arriving).length > 0) await putPhotos(arriving);
  }

  if (!(await commit(next, !sameItems(state.replica.items, merged.items)))) return false;

  // Upload photos before the records that name them.
  let uploadedPhotosRevision = photosRevision;
  if (needed.some((id) => id in local && !remoteIds.includes(id))) {
    remotePhotos ??= parsePhotosFile(await drive.read(link.photos));
    const all = { ...remotePhotos, ...local };
    const photos = Object.fromEntries(Object.entries(all).filter(([id]) => needed.includes(id)));
    uploadedPhotosRevision = await drive.write(link.photos, JSON.stringify(photos));
    remoteIds = Object.keys(photos);
  }

  const upload = forUpload(merged.items);
  let uploadedRecordsRevision = recordsRevision;
  if (!file.data || link.dropInvite || !sameItems(remote, merged.items)) {
    const data = await cryptoService.encrypt(JSON.stringify(upload));
    const invite = link.dropInvite ? undefined : file.invite;
    uploadedRecordsRevision = await drive.write(link.records, JSON.stringify({ v: 1, data, invite }));
  }

  next = { ...next, replica: markSynced(next.replica, upload) };
  const finished = await commit(next, false);
  // Written even if the user edited meanwhile: their edit has a higher clock.
  if (readLink()?.records === link.records) {
    writeLink({
      records: link.records,
      photos: link.photos,
      device: link.device,
      recordsRevision: uploadedRecordsRevision,
      photosRevision: uploadedPhotosRevision,
      photoIds: remoteIds,
      syncedClock: merged.clock,
    });
  }
  return finished;
};
