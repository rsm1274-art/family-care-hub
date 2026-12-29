import type { Document, Medication, Person } from '../types';

/**
 * A shareable export is plain JSON, not sealed by this device's vault --
 * unlike the locked backup (see App.tsx handleBackup), it is meant to be
 * opened by someone else's app (a sibling's phone, the desktop app). The
 * shape matches the Family Care Hub desktop app's household export exactly,
 * so files move freely between the two.
 */

export const SHARE_FORMAT = 'family-care-hub-export';
export const SHARE_VERSION = 1;

export interface ShareMedication {
  name: string;
  dosage: string;
  frequency: string;
  labelPhotoBase64: string | null;
}

export interface ShareDocument {
  type: Document['type'];
  frontImageBase64: string | null;
}

export interface SharePerson {
  name: string;
  dob: string;
  bloodType: string;
  insuranceProvider: string;
  policyNumber: string;
  medicalConditions: string;
  allergies: string;
  primaryPhysician: string;
  physicianContact: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  medications: ShareMedication[];
  documents: ShareDocument[];
}

export interface ShareExport {
  format: typeof SHARE_FORMAT;
  version: typeof SHARE_VERSION;
  exportedAt: string;
  people: SharePerson[];
}

export function isShareExport(data: unknown): data is ShareExport {
  return (
    !!data &&
    typeof data === 'object' &&
    (data as Record<string, unknown>).format === SHARE_FORMAT &&
    Array.isArray((data as Record<string, unknown>).people)
  );
}

/** Builds a shareable export containing only the chosen people. */
export function buildShareExport(
  people: Person[],
  medications: Medication[],
  documents: Document[],
  personIds: string[]
): ShareExport {
  const selected = people.filter((p) => personIds.includes(p.id));
  return {
    format: SHARE_FORMAT,
    version: SHARE_VERSION,
    exportedAt: new Date().toISOString(),
    people: selected.map((p) => ({
      name: p.name,
      dob: p.dob,
      bloodType: p.bloodType,
      insuranceProvider: p.insuranceProvider,
      policyNumber: p.policyNumber,
      medicalConditions: p.medicalConditions,
      allergies: p.allergies,
      primaryPhysician: p.primaryPhysician,
      physicianContact: p.physicianContact,
      emergencyContactName: p.emergencyContactName ?? '',
      emergencyContactPhone: p.emergencyContactPhone ?? '',
      medications: medications
        .filter((m) => m.personId === p.id)
        .map((m) => ({
          name: m.name,
          dosage: m.dosage,
          frequency: m.frequency,
          labelPhotoBase64: m.labelPhotoData ?? null,
        })),
      documents: documents
        .filter((d) => d.personId === p.id)
        .map((d) => ({
          type: d.type,
          frontImageBase64: d.frontPhotoData ?? null,
        })),
    })),
  };
}

export interface ApplyShareResult {
  people: Person[];
  medications: Medication[];
  documents: Document[];
  counts: { people: number; medications: number; documents: number };
}

// The file comes from outside this app, so its field types are not guaranteed.
// A non-string stored in a record would crash every later render of it.
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const list = <T>(value: T[] | undefined): T[] =>
  Array.isArray(value) ? value.filter((item) => !!item && typeof item === 'object') : [];

/** Adds everyone in a shareable export as new people -- never overwrites. */
export function applyShareImport(
  data: ShareExport,
  existingPeople: Person[],
  existingMedications: Medication[],
  existingDocuments: Document[]
): ApplyShareResult {
  const newPeople: Person[] = [];
  const newMedications: Medication[] = [];
  const newDocuments: Document[] = [];

  for (const sp of list(data.people)) {
    const personId = crypto.randomUUID();
    newPeople.push({
      id: personId,
      name: text(sp.name) || 'Unnamed',
      dob: text(sp.dob),
      bloodType: text(sp.bloodType),
      insuranceProvider: text(sp.insuranceProvider),
      policyNumber: text(sp.policyNumber),
      medicalConditions: text(sp.medicalConditions),
      allergies: text(sp.allergies),
      primaryPhysician: text(sp.primaryPhysician),
      physicianContact: text(sp.physicianContact),
      emergencyContactName: text(sp.emergencyContactName),
      emergencyContactPhone: text(sp.emergencyContactPhone),
    });

    for (const sm of list(sp.medications)) {
      newMedications.push({
        id: crypto.randomUUID(),
        personId,
        name: text(sm.name) || 'Unnamed medication',
        dosage: text(sm.dosage),
        frequency: text(sm.frequency),
        labelPhotoData: text(sm.labelPhotoBase64) || undefined,
      });
    }

    for (const sd of list(sp.documents)) {
      newDocuments.push({
        id: crypto.randomUUID(),
        personId,
        type: (['Insurance', 'ID', 'Other'] as const).includes(sd.type) ? sd.type : 'Other',
        frontPhotoData: text(sd.frontImageBase64) || undefined,
      });
    }
  }

  return {
    people: [...existingPeople, ...newPeople],
    medications: [...existingMedications, ...newMedications],
    documents: [...existingDocuments, ...newDocuments],
    counts: {
      people: newPeople.length,
      medications: newMedications.length,
      documents: newDocuments.length,
    },
  };
}

/**
 * Downloads the content as a file, or opens the OS share sheet on supported mobile browsers
 * (allowing 1-tap save to iCloud Drive, Google Drive, AirDrop, etc.).
 */
export async function downloadOrShareFile(
  filename: string,
  content: string,
  mimeType = 'application/json',
  title?: string
): Promise<'shared' | 'downloaded' | 'dismissed'> {
  const blob = new Blob([content], { type: mimeType });

  if (
    typeof navigator !== 'undefined' &&
    typeof File !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function'
  ) {
    try {
      const file = new File([blob], filename, { type: mimeType });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: title || filename,
          text: title || filename,
        });
        return 'shared';
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        return 'dismissed';
      }
      // If sharing fails for other reasons, fall through to download
    }
  }

  // Fallback to standard anchor download
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}
