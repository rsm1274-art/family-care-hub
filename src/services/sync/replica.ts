import type { Document, Medication, Person } from '../../types';

// The mergeable copy of the records. Pure data and functions: no storage, no
// network, no React.
//
// Every field carries the stamp of its last edit, and a deleted record leaves a
// tombstone. Merging keeps the newest stamp per field, so two caregivers who
// edit different fields both keep their changes. Merging the same data twice,
// or in another order, gives the same result. That matters because Google Drive
// has no atomic update: if two uploads collide and one is lost, the device that
// lost still holds newer stamps and puts its edits back on its next sync.

export type StoredRecords = { people: Person[]; medications: Medication[]; documents: Document[] };
export type Collection = keyof StoredRecords;
const COLLECTIONS: Collection[] = ['people', 'medications', 'documents'];

/** Sortable as plain text: zero-padded time, then the device. '' predates sync. */
type Stamp = string;

export type Item = {
  /** Absent once deleted. */
  fields?: Record<string, string>;
  at: Record<string, Stamp>;
  deletedAt?: Stamp;
  /**
   * Local only, never uploaded: for each field edited since the last sync, the
   * stamp the edit replaced. Tells "you both changed this" from "only I did".
   */
  replaced?: Record<string, Stamp>;
};

/** Keyed "collection/id". The prefix also stops numeric ids being reordered. */
export type Items = Record<string, Item>;
export type Replica = { v: 1; device: string; clock: number; items: Items };

/** `kept` is what the records now say; `other` is the value that lost. */
export type Conflict = {
  collection: Collection;
  id: string;
  field: string;
  kept: string;
  other: string;
  /** Both values were kept, joined together. */
  combined: boolean;
};

export type MergeResult = {
  items: Items;
  clock: number;
  conflicts: Conflict[];
  /** Names of people deleted on one device but kept because of edits on the other. */
  revived: string[];
};

/** Losing one of these could hurt someone, so concurrent edits are joined. */
const COMBINED_FIELDS = new Set(['allergies', 'medicalConditions']);
/** Marks fields that existed before sync was turned on. Matches no real stamp. */
const NEVER_SYNCED = 'never';

const parseKey = (key: string) => {
  const slash = key.indexOf('/');
  return { collection: key.slice(0, slash) as Collection, id: key.slice(slash + 1) };
};

const makeStamp = (clock: number, device: string): Stamp => `${String(clock).padStart(15, '0')}-${device}`;

/**
 * Later than both the wall clock and every stamp seen so far, so an edit made
 * after seeing another device's change always wins, even if this clock is slow.
 */
const tick = (clock: number): number => Math.max(Date.now(), clock + 1);

const newestClock = (items: Items): number => {
  let newest = 0;
  for (const item of Object.values(items)) {
    for (const stamp of [...Object.values(item.at), item.deletedAt ?? '']) {
      newest = Math.max(newest, Number(stamp.slice(0, 15)) || 0);
    }
  }
  return newest;
};

/** Missing, undefined and '' all mean "blank". */
const fieldsOf = (record: object): Record<string, string> => {
  const fields: Record<string, string> = {};
  for (const [name, value] of Object.entries(record)) {
    if (name !== 'id' && typeof value === 'string' && value !== '') fields[name] = value;
  }
  return fields;
};

const recordsByKey = (records: StoredRecords): Map<string, Record<string, string>> => {
  const map = new Map<string, Record<string, string>>();
  for (const collection of COLLECTIONS) {
    for (const record of records[collection]) map.set(`${collection}/${record.id}`, fieldsOf(record));
  }
  return map;
};

/** Starts tracking existing records. They lose to anything already edited in sync. */
export const createReplica = (records: StoredRecords, device: string): Replica => {
  const items: Items = {};
  for (const [key, fields] of recordsByKey(records)) {
    const names = Object.keys(fields);
    items[key] = {
      fields,
      at: Object.fromEntries(names.map((name) => [name, ''])),
      replaced: Object.fromEntries(names.map((name) => [name, NEVER_SYNCED])),
    };
  }
  return { v: 1, device, clock: 0, items };
};

/**
 * Stamps whatever changed since the replica was last updated. Safe to repeat:
 * with no changes it returns the same object.
 */
export const absorb = (replica: Replica, records: StoredRecords): Replica => {
  const clock = tick(replica.clock);
  const stamp = makeStamp(clock, replica.device);
  const current = recordsByKey(records);
  const items: Items = { ...replica.items };
  let changed = false;

  for (const [key, fields] of current) {
    const item = replica.items[key];
    const before = item?.fields ?? {};
    // After a deletion, every field counts as new.
    const names = new Set([...Object.keys(before), ...Object.keys(fields)]);
    const edited = [...names].filter((name) => before[name] !== fields[name]);
    if (edited.length === 0 && item?.fields) continue;

    changed = true;
    const at = { ...item?.at };
    const replaced = { ...item?.replaced };
    for (const name of edited) {
      if (item) replaced[name] ??= at[name] ?? '';
      at[name] = stamp;
    }
    items[key] = { fields, at, replaced };
  }

  for (const [key, item] of Object.entries(replica.items)) {
    if (!item.fields || current.has(key)) continue;
    changed = true;
    // `at` stays: it records which edits the person deleting had seen.
    items[key] = { at: item.at, deletedAt: stamp };
  }

  return changed ? { ...replica, clock, items } : replica;
};

const splitList = (value = ''): string[] => value.split(/[,;\n]+/).map((part) => part.trim()).filter(Boolean);

/** Joins two free-text lists without repeats. "None" gives way to a real entry. */
export const combineLists = (a: string | undefined, b: string | undefined): string => {
  const seen = new Set<string>();
  const parts = [...splitList(a), ...splitList(b)].filter((part) => {
    const id = part.toLowerCase();
    return seen.has(id) ? false : seen.add(id);
  });
  const real = parts.filter((part) => !/^(none|no known.*|nka|nkda|n\/a)\.?$/i.test(part));
  return (real.length > 0 ? real : parts.slice(0, 1)).join(', ');
};

const newer = (a: Stamp = '', b: Stamp = ''): Stamp => (a >= b ? a : b);
const newerOfEach = (a: Item, b: Item): Record<string, Stamp> => {
  const at = { ...a.at };
  for (const [name, stamp] of Object.entries(b.at)) at[name] = newer(at[name], stamp);
  return at;
};

/** Whether `item` holds an edit that the person who made `tombstone` never saw. */
const hasUnseenEdit = (item: Item, tombstone: Item): boolean =>
  Object.entries(item.at).some(([name, stamp]) => stamp > (tombstone.at[name] ?? ''));

/**
 * Merges another device's items into this one's. Conflicts are judged from this
 * device's side, so only the device that syncs second reports them.
 */
export const merge = (local: Replica, remote: Items): MergeResult => {
  let clock = Math.max(local.clock, newestClock(remote));
  const nextStamp = (): Stamp => {
    clock = tick(clock);
    return makeStamp(clock, local.device);
  };
  const items: Items = {};
  const conflicts: Conflict[] = [];

  const mergeLive = (key: string, ours: Item, theirs: Item): Item => {
    const fields: Record<string, string> = {};
    const at: Record<string, Stamp> = {};
    const replaced: Record<string, Stamp> = {};

    for (const name of new Set([...Object.keys(ours.at), ...Object.keys(theirs.at)])) {
      const mine = ours.fields?.[name];
      const other = theirs.fields?.[name];
      const mineAt = ours.at[name] ?? '';
      const otherAt = theirs.at[name] ?? '';
      const base = ours.replaced?.[name];

      const keepMine = mineAt !== otherAt ? mineAt > otherAt : (mine ?? '') >= (other ?? '');
      let value = keepMine ? mine : other;
      at[name] = newer(mineAt, otherAt);
      // We have now seen theirs, so the same conflict is not reported twice.
      if (keepMine && base !== undefined) replaced[name] = otherAt;

      // Both sides changed this field since they last agreed.
      // An earlier upload of our own does not count as someone else's change.
      const bothChanged =
        base !== undefined && otherAt !== base && !otherAt.endsWith(`-${local.device}`) &&
        (otherAt !== mineAt || otherAt === '');
      if (bothChanged && mine !== other) {
        const combined = COMBINED_FIELDS.has(name) && Boolean(mine) && Boolean(other);
        if (combined) {
          value = combineLists(other, mine);
          if (value !== other || !keepMine) at[name] = nextStamp();
          delete replaced[name];
        }
        conflicts.push({
          ...parseKey(key), field: name, kept: value ?? '', other: (keepMine ? other : mine) ?? '', combined,
        });
      }
      if (value) fields[name] = value;
    }
    return Object.keys(replaced).length > 0 ? { fields, at, replaced } : { fields, at };
  };

  for (const key of new Set([...Object.keys(local.items), ...Object.keys(remote)])) {
    const ours = local.items[key];
    const theirs = remote[key];
    // Absent is not deleted. A deletion always leaves a tombstone.
    if (!ours || !theirs) items[key] = ours ?? theirs;
    else if (ours.fields && theirs.fields) items[key] = mergeLive(key, ours, theirs);
    else if (!ours.fields && !theirs.fields) {
      items[key] = { at: newerOfEach(ours, theirs), deletedAt: newer(ours.deletedAt, theirs.deletedAt) };
    } else {
      const [live, tombstone] = ours.fields ? [ours, theirs] : [theirs, ours];
      items[key] = hasUnseenEdit(live, tombstone) ? live : tombstone;
    }
  }

  // Deleting a person also deletes their medications and documents, all with
  // one stamp. If the other device had changed anything about that person, undo
  // the whole deletion: half a medical record is worse than one kept too long.
  const revived: string[] = [];
  for (const key of Object.keys(items)) {
    const { collection, id } = parseKey(key);
    if (collection !== 'people') continue;
    const pair = [local.items[key], remote[key]];
    const tombstone = pair.find((item) => item && !item.fields);
    const live = pair.find((item) => item?.fields);
    if (!tombstone || !live) continue;

    const kept = Object.values(items).some((item) => item.fields?.personId === id);
    if (!items[key].fields && !kept) continue;

    let restored = false;
    for (const other of Object.keys(items)) {
      if (items[other].fields) continue;
      const versions = [local.items[other], remote[other]];
      const source = versions.find((item) => item?.fields);
      if (!source?.fields || !versions.some((item) => item?.deletedAt === tombstone.deletedAt)) continue;
      const [name] = Object.keys(source.fields);
      // One newer stamp is enough to outrank the tombstone on every device.
      items[other] = { ...source, at: { ...newerOfEach(source, items[other]), [name]: nextStamp() } };
      restored = true;
    }
    if (restored || !items[key].fields) revived.push(items[key].fields?.name ?? live.fields?.name ?? '');
  }

  return { items, clock, conflicts, revived };
};

/** The items without local-only bookkeeping, ready to upload. */
export const forUpload = (items: Items): Items =>
  Object.fromEntries(
    Object.entries(items).map(([key, { fields, at, deletedAt }]) => [
      key,
      fields ? { fields, at } : { at, deletedAt },
    ]),
  );

/** Clears "edited since the last sync" for every edit that `uploaded` contains. */
export const markSynced = (replica: Replica, uploaded: Items): Replica => {
  const items: Items = {};
  for (const [key, item] of Object.entries(replica.items)) {
    const replaced = Object.fromEntries(
      Object.entries(item.replaced ?? {}).filter(([name]) => uploaded[key]?.at[name] !== item.at[name]),
    );
    const next = { ...item };
    if (Object.keys(replaced).length > 0) next.replaced = replaced;
    else delete next.replaced;
    items[key] = next;
  }
  return { ...replica, items };
};

const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, inner) =>
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1)))
      : inner,
  );

/** Compares shared content, ignoring key order and local-only bookkeeping. */
export const sameItems = (a: Items, b: Items): boolean => canonical(forUpload(a)) === canonical(forUpload(b));

const REQUIRED: Record<Collection, Record<string, string>> = {
  people: {
    name: '', dob: '', bloodType: '', insuranceProvider: '', policyNumber: '', medicalConditions: '',
    allergies: '', primaryPhysician: '', physicianContact: '',
  },
  medications: { personId: '', name: '', dosage: '', frequency: '' },
  documents: { personId: '', type: 'Other' },
};

/** Turns the live items back into the app's records. */
export const toRecords = (items: Items): StoredRecords => {
  const records: Record<Collection, unknown[]> = { people: [], medications: [], documents: [] };
  for (const [key, item] of Object.entries(items)) {
    const { collection, id } = parseKey(key);
    if (item.fields && collection in records) records[collection].push({ ...REQUIRED[collection], ...item.fields, id });
  }
  return records as StoredRecords;
};
