import type { Document, Medication, Person, RemovedRecord, Version } from '../types';
import { isSealedFile, openFile, PasswordFileError, sealFile, type SealedFile } from './passwordFile';
import type { Bundle } from './sharedRecord';

// One person's record, encrypted with a password the sender chooses. It has
// nothing to do with either device's PIN or vault key, so it gives the receiver
// this record and nothing else.

export const SHARE_FILE_FORMAT = 'family-care-hub-share';
const VERSION = 2;

export type OpenedShare = { bundle: Bundle; sharedAt: string };

export const sealShare = (bundle: Bundle, password: string): Promise<string> =>
  sealFile(SHARE_FILE_FORMAT, VERSION, {
    sharedAt: new Date().toISOString(),
    person: bundle.person,
    // Photo ids point into this device's own storage and mean nothing elsewhere.
    medications: bundle.medications.map((m) => ({ ...m, labelPhotoId: undefined })),
    documents: bundle.documents.map((d) => ({ ...d, frontPhotoId: undefined })),
  }, password);

export const isSealedShare = (json: unknown): json is SealedFile => isSealedFile(json, SHARE_FILE_FORMAT);

/** Throws PasswordFileError on a wrong password or a file that cannot be trusted. */
export const openShare = async (file: SealedFile, password: string): Promise<OpenedShare> => {
  const text = await openFile(file, VERSION, password);
  try {
    return parseContent(JSON.parse(text));
  } catch {
    throw new PasswordFileError('That share file is damaged. Ask for it to be sent again.');
  }
};

// --- Checking what came out ---------------------------------------------------
// A password proves who made the file, not that every field is well formed. A
// value of the wrong type stored in a record would crash every later render.

type Raw = Record<string, unknown>;
const object = (value: unknown): Raw => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected an object.');
  return value as Raw;
};
const list = (value: unknown): Raw[] => {
  if (!Array.isArray(value)) throw new Error('Expected a list.');
  return value.map(object);
};
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const id = (value: unknown): string => {
  if (typeof value !== 'string' || value === '' || value.length > 100) throw new Error('Bad id.');
  return value;
};
const photo = (value: unknown): string | undefined =>
  typeof value === 'string' && /^[A-Za-z0-9+/]+=*$/.test(value) ? value : undefined;
const version = (value: unknown): Version => {
  const { at, seen } = object(value);
  if (!Array.isArray(seen)) throw new Error('Bad version.');
  return { at: id(at), seen: seen.map(id) };
};
const optionalVersion = (value: unknown) => (value === undefined ? undefined : version(value));

const parseContent = (json: unknown): OpenedShare => {
  const raw = object(json);
  const p = object(raw.person);
  const personId = id(p.id);
  const versions = Object.entries(object(p.versions ?? {})).map(([group, value]) => [group, version(value)] as const);
  const person: Person = {
    id: personId,
    name: text(p.name) || 'Unnamed',
    dob: text(p.dob),
    bloodType: text(p.bloodType),
    insuranceProvider: text(p.insuranceProvider),
    policyNumber: text(p.policyNumber),
    medicalConditions: text(p.medicalConditions),
    allergies: text(p.allergies),
    primaryPhysician: text(p.primaryPhysician),
    physicianContact: text(p.physicianContact),
    emergencyContactName: text(p.emergencyContactName),
    emergencyContactPhone: text(p.emergencyContactPhone),
    versions: Object.fromEntries(versions),
    removed: list(p.removed ?? []).map((r): RemovedRecord => {
      if (r.kind !== 'medication' && r.kind !== 'document') throw new Error('Bad deletion.');
      return { kind: r.kind, id: id(r.id), ...version(r) };
    }),
  };
  const medications = list(raw.medications).map((m): Medication => ({
    id: id(m.id), personId, name: text(m.name) || 'Unnamed medication', dosage: text(m.dosage),
    frequency: text(m.frequency), labelPhotoData: photo(m.labelPhotoData), version: optionalVersion(m.version),
  }));
  const documents = list(raw.documents).map((d): Document => ({
    id: id(d.id), personId, type: d.type === 'Insurance' || d.type === 'ID' ? d.type : 'Other',
    frontPhotoData: photo(d.frontPhotoData), version: optionalVersion(d.version),
  }));
  return { bundle: { person, medications, documents }, sharedAt: text(raw.sharedAt) };
};
