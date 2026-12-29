import type { Medication, Person } from '../types';

// A QR code tops out near 2,900 bytes and gets hard to scan well before that.
// Exceeding the limit makes the QR library throw, so the text is capped.
const MAX_BYTES = 800;
const MAX_FIELD_BYTES = 160;

const byteLength = (value: string): number => new TextEncoder().encode(value).length;

// Measured in bytes, not characters: accented and non-Latin text uses 2-4 each.
const clip = (value: string, max = MAX_FIELD_BYTES): string => {
  const clean = value.replace(/\s+/g, ' ').trim();
  if (byteLength(clean) <= max) return clean;
  let kept = '';
  for (const char of clean) {
    if (byteLength(kept + char) > max) break;
    kept += char;
  }
  return `${kept}... [MORE - SEE APP]`;
};

// Clipped separately so a long name can never push the phone number out.
const contact = (name = '', phone = ''): string =>
  [clip(name, 80), clip(phone, 40)].filter(Boolean).join(' ');

/**
 * Plain text a paramedic can read on any phone, most urgent facts first.
 * Unknown allergies say "Not recorded" rather than being left out: a missing
 * line could be read as "no allergies". Anything cut for space says so.
 */
export const buildEmergencyText = (person: Person, medications: Medication[]): string => {
  const lines = [
    'EMERGENCY MEDICAL INFO',
    `Name: ${clip(person.name) || 'Not recorded'}`,
    `DOB: ${clip(person.dob, 20) || 'Not recorded'}`,
    `Blood type: ${clip(person.bloodType, 20) || 'Not recorded'}`,
    `ALLERGIES: ${clip(person.allergies) || 'Not recorded'}`,
    `Conditions: ${clip(person.medicalConditions) || 'Not recorded'}`,
    `Emergency contact: ${contact(person.emergencyContactName, person.emergencyContactPhone) || 'Not recorded'}`,
    `Doctor: ${contact(person.primaryPhysician, person.physicianContact) || 'Not recorded'}`,
  ];

  const meds = medications
    .filter((med) => med.personId === person.id)
    .map((med) => `- ${clip([med.name, med.dosage, med.frequency].filter(Boolean).join(', '))}`);
  if (meds.length === 0) return [...lines, 'Medications: None recorded'].join('\n');

  let output = [...lines, `Medications (${meds.length}):`].join('\n');
  for (const [index, med] of meds.entries()) {
    const next = `${output}\n${med}`;
    if (byteLength(next) > MAX_BYTES) {
      return `${output}\n+${meds.length - index} MORE NOT SHOWN - SEE APP`;
    }
    output = next;
  }
  return output;
};
