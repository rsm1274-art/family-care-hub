import type { Document, Medication, Person, RemovedRecord, Version } from '../types';
import { fromBase64, toBase64 } from './base64';
import type { Bundle } from './sharedRecord';
import { deriveKek } from './vault';
import { PBKDF2_ITERATIONS } from './vaultTypes';

// One person's record, encrypted with a password the sender chooses. It has
// nothing to do with either device's PIN or vault key, so it gives the receiver
// this record and nothing else.

export const SHARE_FILE_FORMAT = 'family-care-hub-share';
const VERSION = 2;

/** The message can be shown as is. */
export class ShareFileError extends Error {}

type SealedShare = {
  format: typeof SHARE_FILE_FORMAT;
  version: number;
  salt: string;
  iterations: number;
  iv: string;
  data: string;
};

export type OpenedShare = { bundle: Bundle; sharedAt: string };

export const MIN_PASSWORD_LENGTH = 12;

/** Different keyboards can encode the same accented letter differently. */
const normalizePassword = (password: string): string => password.normalize('NFKC').trim();

/**
 * Whoever gets the file can guess at it offline for as long as they like, so
 * the obvious guesses are refused. Returns what to fix, or null if acceptable.
 */
export const passwordProblem = (password: string, person: Person): string | null => {
  const value = normalizePassword(password);
  if (value.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters. Three or four unrelated words work well.`;
  if (/^[\d\s\-/.()+]+$/.test(value)) return 'Use words or letters, not only numbers.';
  if (new Set(value.toLowerCase()).size < 6) return 'That password repeats too few characters.';
  const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const names = person.name.split(/\s+/).map(plain).filter((part) => part.length >= 3);
  const rest = names.reduce((left, name) => left.replaceAll(name, ''), plain(value));
  if (names.length > 0 && rest !== plain(value) && rest.replace(/\d/g, '').length < 6) {
    return "Do not build the password from the person's name.";
  }
  return null;
};

// Authenticated along with the data, so the header cannot be altered.
const header = (version: number) => new TextEncoder().encode(`${SHARE_FILE_FORMAT}/${version}`);

export const sealShare = async (bundle: Bundle, password: string): Promise<string> => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKek(normalizePassword(password), salt, PBKDF2_ITERATIONS);
  // Photo ids point into this device's own storage and mean nothing elsewhere.
  const content = {
    sharedAt: new Date().toISOString(),
    person: bundle.person,
    medications: bundle.medications.map((m) => ({ ...m, labelPhotoId: undefined })),
    documents: bundle.documents.map((d) => ({ ...d, frontPhotoId: undefined })),
  };
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: header(VERSION) }, key, new TextEncoder().encode(JSON.stringify(content)),
  );
  const file: SealedShare = {
    format: SHARE_FILE_FORMAT, version: VERSION, salt: toBase64(salt), iterations: PBKDF2_ITERATIONS,
    iv: toBase64(iv), data: toBase64(new Uint8Array(data)),
  };
  return JSON.stringify(file);
};

export const isSealedShare = (json: unknown): json is SealedShare =>
  !!json && typeof json === 'object' && (json as SealedShare).format === SHARE_FILE_FORMAT;

/** Throws ShareFileError on a wrong password or a file that cannot be trusted. */
export const openShare = async (file: SealedShare, password: string): Promise<OpenedShare> => {
  if (file.version !== VERSION) throw new ShareFileError('This file is from a newer version of the app. Reload to update, then try again.');
  const { salt, iv, data, iterations } = file;
  if (
    typeof salt !== 'string' || typeof iv !== 'string' || typeof data !== 'string' ||
    // Bounded so a doctored file cannot freeze the app.
    !Number.isInteger(iterations) || iterations < PBKDF2_ITERATIONS || iterations > 5_000_000
  ) {
    throw new ShareFileError('That share file is damaged. Ask for it to be sent again.');
  }
  let text: string;
  try {
    const key = await deriveKek(normalizePassword(password), fromBase64(salt), iterations);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(iv), additionalData: header(VERSION) }, key, fromBase64(data),
    );
    text = new TextDecoder().decode(plain);
  } catch {
    throw new ShareFileError('That password did not open the file. Check it and try again. Capital letters matter.');
  }
  try {
    return parseContent(JSON.parse(text));
  } catch {
    throw new ShareFileError('That share file is damaged. Ask for it to be sent again.');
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
