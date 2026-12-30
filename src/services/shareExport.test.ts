import { describe, it, expect } from 'vitest';
import { applyShareImport, downloadOrShareFile, isShareExport, SHARE_FORMAT, type ShareExport } from './shareExport';
import type { Person } from '../types';

const MOM: Person = {
  id: 'existing', name: 'Mom', dob: '1990-01-01', bloodType: 'O+', insuranceProvider: '', policyNumber: '',
  medicalConditions: '', allergies: '', primaryPhysician: '', physicianContact: '',
};

// The unencrypted file that versions before 1.4 produced.
const OLD_FILE: ShareExport = {
  format: SHARE_FORMAT, version: 1, exportedAt: '2026-12-01T00:00:00Z',
  people: [{
    name: 'Dad', dob: '1950-01-01', bloodType: 'A+', insuranceProvider: '', policyNumber: '', medicalConditions: '',
    allergies: 'penicillin', primaryPhysician: '', physicianContact: '',
    medications: [{ name: 'Lisinopril', dosage: '10mg', frequency: 'Daily', labelPhotoBase64: 'aGVsbG8=' }],
    documents: [{ type: 'Insurance', frontImageBase64: null }],
  }],
};

describe('files from before v1.4', () => {
  it('are recognised, and other files are not', () => {
    expect(isShareExport(OLD_FILE)).toBe(true);
    expect(isShareExport({ fch_secure_people: '[]' })).toBe(false);
    expect(isShareExport(null)).toBe(false);
    expect(isShareExport('a string')).toBe(false);
    expect(isShareExport({ format: SHARE_FORMAT })).toBe(false);
  });

  it('are added beside existing people, with their items filed under them', () => {
    const result = applyShareImport(OLD_FILE, [MOM], [], []);
    const dad = result.people[1];
    expect(result.people.map((p) => p.name)).toEqual(['Mom', 'Dad']);
    expect(result.medications[0]).toMatchObject({ personId: dad.id, labelPhotoData: 'aGVsbG8=' });
    expect(result.documents[0].personId).toBe(dad.id);
    expect(result.counts).toEqual({ people: 1, medications: 1, documents: 1 });
  });

  it('drops values of the wrong type instead of storing them', () => {
    const file = {
      format: SHARE_FORMAT, version: 1, exportedAt: '',
      people: [null, { name: { evil: 1 }, allergies: 5, medications: 'x', documents: [{ type: 'Nope', frontImageBase64: {} }] }],
    } as unknown as ShareExport;
    const result = applyShareImport(file, [], [], []);
    expect(result.people).toHaveLength(1);
    expect(result.people[0]).toMatchObject({ name: 'Unnamed', allergies: '' });
    expect(result.medications).toEqual([]);
    expect(result.documents[0]).toMatchObject({ type: 'Other', frontPhotoData: undefined });
  });
});

describe('downloadOrShareFile', () => {
  it('falls back to download when Web Share API is not available', async () => {
    expect(await downloadOrShareFile('test.json', '{"test":true}')).toBe('downloaded');
  });
});
