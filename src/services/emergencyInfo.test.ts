import { describe, expect, it } from 'vitest';
import type { Medication, Person } from '../types';
import { buildEmergencyText } from './emergencyInfo';

const person: Person = {
  id: '1', name: 'Ada Lovelace', dob: '1950-01-02', bloodType: 'O+', insuranceProvider: '', policyNumber: 'SECRET-POLICY',
  medicalConditions: 'Asthma', allergies: 'Penicillin', primaryPhysician: 'Dr Babbage', physicianContact: '555-0100',
  emergencyContactName: 'Byron', emergencyContactPhone: '555-0199',
};
const med = (id: string, personId = '1', extra: Partial<Medication> = {}): Medication =>
  ({ id, personId, name: `Med${id}`, dosage: '10mg', frequency: 'Daily', ...extra });
const bytes = (value: string) => new TextEncoder().encode(value).length;

describe('buildEmergencyText', () => {
  it('includes what a paramedic needs', () => {
    const text = buildEmergencyText(person, [med('A')]);
    for (const part of ['Ada Lovelace', 'O+', 'ALLERGIES: Penicillin', 'Asthma', 'Byron 555-0199', 'Dr Babbage 555-0100', 'MedA, 10mg, Daily']) {
      expect(text).toContain(part);
    }
    expect(text).not.toContain('SECRET-POLICY');
  });

  it("leaves out photos and other people's medications", () => {
    const text = buildEmergencyText(person, [med('A', '1', { labelPhotoData: 'PHOTO' }), med('B', '2')]);
    expect(text).not.toContain('PHOTO');
    expect(text).not.toContain('MedB');
  });

  it('says so when allergies were never entered', () => {
    expect(buildEmergencyText({ ...person, allergies: '' }, [])).toContain('ALLERGIES: Not recorded');
  });

  it('stays within QR capacity and flags anything cut, even for multi-byte text', () => {
    const long = '薬'.repeat(5000);
    const text = buildEmergencyText(
      {
        ...person, name: long, dob: long, bloodType: long, allergies: long, medicalConditions: long,
        primaryPhysician: long, physicianContact: long, emergencyContactName: long, emergencyContactPhone: long,
      },
      Array.from({ length: 100 }, (_, i) => med(String(i))),
    );
    expect(bytes(text)).toBeLessThan(2000);
    expect(text).toContain('[MORE - SEE APP]');
    expect(text).toMatch(/\+\d+ MORE NOT SHOWN/);
  });
});
