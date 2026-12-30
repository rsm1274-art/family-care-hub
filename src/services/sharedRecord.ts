import type { Document, Medication, Person, RemovedRecord, Version } from '../types';

// Compares and merges one person's record with a copy sent by someone else.
// Pure data and functions: no storage, no encryption, no React.
//
// There is no server and no shared clock. Instead, every value carries a stamp
// for its last edit plus the stamps it replaced. If their value has seen my
// stamp, they changed what I sent them. If neither has seen the other's, we both
// changed it, and only a person can say which is right.

export type Bundle = { person: Person; medications: Medication[]; documents: Document[] };
export type Records = { people: Person[]; medications: Medication[]; documents: Document[] };

type Fields = Record<string, string>;
/** `fields` is null for something deleted. */
type Entry = { fields: Fields | null; version: Version };

/** Fields that only make sense together change together. */
const PERSON_GROUPS: Record<string, { label: string; fields: (keyof Person & string)[] }> = {
  name: { label: 'Name', fields: ['name'] },
  dob: { label: 'Date of birth', fields: ['dob'] },
  bloodType: { label: 'Blood type', fields: ['bloodType'] },
  allergies: { label: 'Allergies', fields: ['allergies'] },
  medicalConditions: { label: 'Medical conditions', fields: ['medicalConditions'] },
  physician: { label: 'Doctor', fields: ['primaryPhysician', 'physicianContact'] },
  emergencyContact: { label: 'Emergency contact', fields: ['emergencyContactName', 'emergencyContactPhone'] },
  insurance: { label: 'Insurance', fields: ['insuranceProvider', 'policyNumber'] },
};
// A medication is one unit. Merging its fields separately could pair one
// person's dosage with the other's frequency, which nobody prescribed.
const MEDICATION_FIELDS = ['name', 'dosage', 'frequency', 'labelPhotoData'] as const;
const DOCUMENT_FIELDS = ['type', 'frontPhotoData'] as const;
const COMBINABLE = new Set(['person/allergies', 'person/medicalConditions']);

// --- Versions ---------------------------------------------------------------

const MAX_SEEN = 100;

const newStamp = (): string => crypto.randomUUID();

/** Short content fingerprint (cyrb53). Not for security: the file is encrypted. */
const fingerprint = (text: string): string => {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
};

const pick = (record: object, names: readonly string[]): Fields => {
  const fields: Fields = {};
  for (const name of names) {
    const value = (record as Record<string, unknown>)[name];
    fields[name] = typeof value === 'string' ? value : '';
  }
  return fields;
};

const sameFields = (a: Fields | null, b: Fields | null): boolean => JSON.stringify(a) === JSON.stringify(b);
const normal = (value: string): string => value.trim().replace(/\s+/g, ' ').toLowerCase();
const isBlank = (fields: Fields): boolean => Object.values(fields).every((value) => value === '');

/**
 * A value never edited since this feature arrived has no stamp, so its content
 * serves as one. Both copies then agree on where they started.
 */
const UNEDITED = 'c-';
const versionOf = (version: Version | undefined, fields: Fields): Version =>
  version ?? { at: UNEDITED + fingerprint(JSON.stringify(fields)), seen: [] };

const hasSeen = (version: Version, stamp: string): boolean => version.seen.includes(stamp);

const withHistory = (at: string, ...versions: (Version | undefined)[]): Version => {
  const seen = new Set(versions.flatMap((v) => (v ? [...v.seen, v.at] : [])));
  seen.delete(at);
  // Dropping the oldest can only cause an extra question, never a silent merge.
  return { at, seen: [...seen].slice(-MAX_SEEN) };
};

const replacing = (...versions: (Version | undefined)[]): Version => withHistory(newStamp(), ...versions);

// --- Recording local edits ----------------------------------------------------

export const editPerson = (person: Person, input: Partial<Person>): Person => {
  const next = { ...person, ...input };
  const versions = { ...person.versions };
  for (const [group, { fields }] of Object.entries(PERSON_GROUPS)) {
    const before = pick(person, fields);
    if (!sameFields(before, pick(next, fields))) versions[group] = replacing(versionOf(versions[group], before));
  }
  return { ...next, versions };
};

export const editMedication = (medication: Medication, input: Partial<Medication>): Medication => {
  const next = { ...medication, ...input };
  const before = pick(medication, MEDICATION_FIELDS);
  if (sameFields(before, pick(next, MEDICATION_FIELDS))) return next;
  return { ...next, version: replacing(versionOf(medication.version, before)) };
};

const noteRemoved = (person: Person, removed: RemovedRecord): Person => ({
  ...person,
  removed: [...(person.removed ?? []).filter((r) => r.id !== removed.id), removed],
});

export const removeMedication = (records: Records, id: string): Records => {
  const gone = records.medications.find((m) => m.id === id);
  if (!gone) return records;
  const version = replacing(versionOf(gone.version, pick(gone, MEDICATION_FIELDS)));
  return {
    ...records,
    medications: records.medications.filter((m) => m.id !== id),
    people: records.people.map((p) => (p.id === gone.personId ? noteRemoved(p, { kind: 'medication', id, ...version }) : p)),
  };
};

export const removeDocument = (records: Records, id: string): Records => {
  const gone = records.documents.find((d) => d.id === id);
  if (!gone) return records;
  const version = replacing(versionOf(gone.version, pick(gone, DOCUMENT_FIELDS)));
  return {
    ...records,
    documents: records.documents.filter((d) => d.id !== id),
    people: records.people.map((p) => (p.id === gone.personId ? noteRemoved(p, { kind: 'document', id, ...version }) : p)),
  };
};

// --- Bundles --------------------------------------------------------------------

/** One person and everything filed under them. Nobody else's records. */
export const bundleFor = (records: Records, personId: string): Bundle | null => {
  const person = records.people.find((p) => p.id === personId);
  if (!person) return null;
  return {
    person,
    medications: records.medications.filter((m) => m.personId === personId),
    documents: records.documents.filter((d) => d.personId === personId),
  };
};

/** Puts a bundle into the records, in place of `replacesId` if given. */
export const placeBundle = (records: Records, bundle: Bundle, replacesId?: string): Records => ({
  people: replacesId
    ? records.people.map((p) => (p.id === replacesId ? bundle.person : p))
    : [...records.people, bundle.person],
  medications: [...records.medications.filter((m) => m.personId !== replacesId), ...bundle.medications],
  documents: [...records.documents.filter((d) => d.personId !== replacesId), ...bundle.documents],
});

const toEntries = ({ person, medications, documents }: Bundle): Map<string, Entry> => {
  const entries = new Map<string, Entry>();
  for (const [group, { fields: names }] of Object.entries(PERSON_GROUPS)) {
    const fields = pick(person, names);
    entries.set(`person/${group}`, { fields, version: versionOf(person.versions?.[group], fields) });
  }
  for (const removed of person.removed ?? []) {
    entries.set(`${removed.kind}/${removed.id}`, { fields: null, version: { at: removed.at, seen: removed.seen } });
  }
  for (const med of medications) {
    const fields = pick(med, MEDICATION_FIELDS);
    entries.set(`medication/${med.id}`, { fields, version: versionOf(med.version, fields) });
  }
  for (const doc of documents) {
    const fields = pick(doc, DOCUMENT_FIELDS);
    entries.set(`document/${doc.id}`, { fields, version: versionOf(doc.version, fields) });
  }
  return entries;
};

const splitKey = (key: string) => {
  const slash = key.indexOf('/');
  return { kind: key.slice(0, slash) as 'person' | RemovedRecord['kind'], id: key.slice(slash + 1) };
};

const fromEntries = (local: Bundle, entries: Map<string, Entry>): Bundle => {
  const person: Person = { ...local.person, versions: {}, removed: [] };
  const medications: Medication[] = [];
  const documents: Document[] = [];
  for (const [key, { fields, version }] of entries) {
    const { kind, id } = splitKey(key);
    if (kind === 'person') {
      Object.assign(person, fields);
      person.versions![id] = version;
    } else if (!fields) {
      person.removed!.push({ kind, id, ...version });
    } else if (kind === 'medication') {
      const current = local.medications.find((m) => m.id === id);
      const kept = current && sameFields(pick(current, MEDICATION_FIELDS), fields);
      medications.push({
        id, personId: person.id, name: fields.name, dosage: fields.dosage, frequency: fields.frequency,
        labelPhotoData: fields.labelPhotoData || undefined,
        // Still points at a photo that could not be loaded this session.
        labelPhotoId: kept ? current.labelPhotoId : undefined,
        version,
      });
    } else {
      const current = local.documents.find((d) => d.id === id);
      const kept = current && sameFields(pick(current, DOCUMENT_FIELDS), fields);
      documents.push({
        id, personId: person.id, type: fields.type as Document['type'],
        frontPhotoData: fields.frontPhotoData || undefined,
        frontPhotoId: kept ? current.frontPhotoId : undefined,
        version,
      });
    }
  }
  return { person, medications, documents };
};

// --- Comparing --------------------------------------------------------------------

type Relation = 'same' | 'mine-newer' | 'theirs-newer' | 'conflict';

const hasPhoto = ({ fields }: Entry): boolean => Boolean(fields?.labelPhotoData || fields?.frontPhotoData);

const relate = (mine: Entry | undefined, theirs: Entry | undefined): Relation => {
  if (!theirs) return 'mine-newer';
  if (!mine) return theirs.fields ? 'theirs-newer' : 'same';
  if (sameFields(mine.fields, theirs.fields)) return 'same';
  if (mine.version.at === theirs.version.at) {
    // One edit, two contents: a photo that could not load when it was shared.
    return hasPhoto(theirs) && !hasPhoto(mine) ? 'theirs-newer' : 'same';
  }
  const theySawMine = hasSeen(theirs.version, mine.version.at);
  const iSawTheirs = hasSeen(mine.version, theirs.version.at);
  if (theySawMine && !iSawTheirs) return 'theirs-newer';
  if (iSawTheirs && !theySawMine) return 'mine-newer';
  return 'conflict';
};

export type Choice = 'mine' | 'theirs' | 'both';

/** What one side has. `text` is null when that side does not have the item. */
export type Shown = { text: string | null; photo?: string };

export type Change = {
  key: string;
  title: string;
  mine: Shown;
  theirs: Shown;
  /** Both sides changed it, or their histories do not connect. */
  conflict: boolean;
  /** Preselected answer. Null means the user has to choose. */
  suggested: Choice | null;
  /** Both texts joined, for allergies and conditions only. */
  combined?: string;
};

const NOTHING = /^(none|none known|nothing|no known (drug |food |medical )?(allergies|allergy|conditions)|nka|nkda|n\/a)\.?$/i;

/**
 * Keeps both texts whole. Splitting them into items to remove repeats is not
 * safe: in "Penicillin (rash, hives)" the comma does not separate allergies. The
 * only text dropped is an exact "none", or one that the other begins with.
 */
export const combineTexts = (a: string, b: string): string => {
  const [mine, theirs] = [a.trim(), b.trim()];
  if (NOTHING.test(theirs)) return mine;
  if (NOTHING.test(mine)) return theirs;
  const startsWith = (long: string, short: string) => {
    const [whole, start] = [normal(long), normal(short)];
    return whole === start || (whole.startsWith(start) && /^\s*[,;]/.test(whole.slice(start.length)));
  };
  if (startsWith(mine, theirs)) return mine;
  if (startsWith(theirs, mine)) return theirs;
  return `${mine}; ${theirs}`;
};

const combinedText = (key: string, mine: Entry | undefined, theirs: Entry | undefined): string | undefined => {
  if (!COMBINABLE.has(key)) return undefined;
  const [a] = Object.values(mine?.fields ?? {});
  const [b] = Object.values(theirs?.fields ?? {});
  return a && b ? combineTexts(a, b) : undefined;
};

const describe = (key: string, entry: Entry | undefined): Shown => {
  if (!entry?.fields) return { text: null };
  const { kind } = splitKey(key);
  const { labelPhotoData, frontPhotoData, ...text } = entry.fields;
  if (kind === 'document') return { text: text.type, photo: frontPhotoData || undefined };
  const words = Object.values(text).filter(Boolean).join(', ');
  return { text: words || '(blank)', photo: labelPhotoData || undefined };
};

const titleOf = (key: string, mine: Entry | undefined, theirs: Entry | undefined): string => {
  const { kind, id } = splitKey(key);
  if (kind === 'person') return PERSON_GROUPS[id].label;
  if (kind === 'document') return 'Document';
  return `Medication: ${mine?.fields?.name || theirs?.fields?.name || 'Unnamed'}`;
};

const suggest = (relation: Relation, mine: Entry | undefined, theirs: Entry | undefined): Choice | null => {
  if (relation === 'theirs-newer') return 'theirs';
  // Someone who never filled a field in is not disagreeing with the other.
  if (mine?.fields && isBlank(mine.fields) && mine.version.at.startsWith(UNEDITED)) return 'theirs';
  if (theirs?.fields && isBlank(theirs.fields) && theirs.version.at.startsWith(UNEDITED)) return 'mine';
  return null;
};

/** Everything the user should see before the incoming copy is merged. */
export const findChanges = (local: Bundle, incoming: Bundle): Change[] => {
  const ours = toEntries(local);
  const changes: Change[] = [];
  for (const [key, theirs] of toEntries(incoming)) {
    const mine = ours.get(key);
    const relation = relate(mine, theirs);
    if (relation === 'same' || relation === 'mine-newer') continue;
    changes.push({
      key,
      title: titleOf(key, mine, theirs),
      mine: describe(key, mine),
      theirs: describe(key, theirs),
      conflict: relation === 'conflict',
      suggested: suggest(relation, mine, theirs),
      combined: combinedText(key, mine, theirs),
    });
  }
  return changes;
};

/**
 * Merges the incoming copy. Every change needs a choice; a missing one throws
 * rather than deciding for the user.
 */
export const applyChanges = (local: Bundle, incoming: Bundle, choices: Record<string, Choice>): Bundle => {
  const result = toEntries(local);
  for (const [key, theirs] of toEntries(incoming)) {
    const mine = result.get(key);
    const relation = relate(mine, theirs);

    if (relation === 'same') {
      // Same value reached separately. Both sides pick the same stamp.
      const at = mine && mine.version.at > theirs.version.at ? mine.version.at : theirs.version.at;
      result.set(key, { fields: (mine ?? theirs).fields, version: withHistory(at, mine?.version, theirs.version) });
    } else if (relation === 'mine-newer') {
      result.set(key, { fields: mine!.fields, version: withHistory(mine!.version.at, mine!.version, theirs.version) });
    } else {
      const choice = choices[key];
      const combined = combinedText(key, mine, theirs);
      if (choice === 'theirs') {
        result.set(key, { fields: theirs.fields, version: withHistory(theirs.version.at, mine?.version, theirs.version) });
      } else if (choice === 'mine') {
        // A new stamp, so this decision outranks theirs when sent back.
        result.set(key, { fields: mine?.fields ?? null, version: replacing(mine?.version, theirs.version) });
      } else if (choice === 'both' && combined !== undefined) {
        const [name] = Object.keys(theirs.fields!);
        result.set(key, { fields: { [name]: combined }, version: replacing(mine?.version, theirs.version) });
      } else {
        throw new Error(`No choice made for ${key}.`);
      }
    }
  }
  return fromEntries(local, result);
};

// --- Matching people -----------------------------------------------------------------

/** The local person with the same id, unless name and birth date both say otherwise. */
export const findShared = (people: Person[], incoming: Person): Person | undefined =>
  people.find((p) => p.id === incoming.id && (normal(p.name) === normal(incoming.name) || p.dob === incoming.dob));

/** A likely match entered separately on both devices. Only ever a suggestion. */
export const findLookalike = (people: Person[], incoming: Person): Person | undefined =>
  people.find((p) => normal(p.name) === normal(incoming.name) && p.dob === incoming.dob);

/**
 * Gives a separately entered local record the incoming ids, so this and later
 * shares line up. Identical entries pair up first. After that, a medication pairs
 * by name only if each side has just one: with a morning and an evening dose of
 * the same drug, guessing could match the wrong two and lose one.
 */
export const adoptIds = (local: Bundle, incoming: Bundle): Bundle => {
  const pairUp = <T extends { id: string }>(mine: T[], theirs: T[], keyOf: (item: T) => string | null): T[] => {
    const theirIds = new Set(theirs.map((item) => item.id));
    const myIds = new Set(mine.map((item) => item.id));
    const freeMine = mine.filter((item) => !theirIds.has(item.id));
    const freeTheirs = theirs.filter((item) => !myIds.has(item.id));
    return mine.map((item) => {
      const key = keyOf(item);
      if (key === null || !freeMine.includes(item)) return item;
      const matches = freeTheirs.filter((other) => keyOf(other) === key);
      const rivals = freeMine.filter((other) => keyOf(other) === key);
      return matches.length === 1 && rivals.length === 1 ? { ...item, id: matches[0].id } : item;
    });
  };
  const personId = incoming.person.id;
  const sameDose = pairUp(local.medications, incoming.medications,
    (m) => JSON.stringify([m.name, m.dosage, m.frequency].map(normal)));
  return {
    person: { ...local.person, id: personId },
    medications: pairUp(sameDose, incoming.medications, (m) => normal(m.name)).map((m) => ({ ...m, personId })),
    documents: pairUp(local.documents, incoming.documents,
      (d) => (d.frontPhotoData ? `${d.type}/${d.frontPhotoData}` : null)).map((d) => ({ ...d, personId })),
  };
};

/** Replaces any id already used by someone else on this device. */
export const avoidIdClashes = (records: Records, incoming: Bundle, replacesId?: string): Bundle => {
  const usedPeople = new Set(records.people.filter((p) => p.id !== replacesId).map((p) => p.id));
  const usedItems = new Set(
    [...records.medications, ...records.documents].filter((r) => r.personId !== replacesId).map((r) => r.id),
  );
  const personId = usedPeople.has(incoming.person.id) ? crypto.randomUUID() : incoming.person.id;
  const refile = <T extends { id: string }>(item: T): T => ({
    ...item, personId, id: usedItems.has(item.id) ? crypto.randomUUID() : item.id,
  });
  return {
    person: { ...incoming.person, id: personId },
    medications: incoming.medications.map(refile),
    documents: incoming.documents.map(refile),
  };
};
