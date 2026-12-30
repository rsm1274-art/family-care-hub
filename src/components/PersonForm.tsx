import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { Person } from '../types';
import { Field, inputClass, TextField } from './Field';
import { Modal } from './Modal';

export type PersonInput = Omit<Person, 'id' | 'versions' | 'removed'>;

const EMPTY: PersonInput = {
  name: '',
  dob: '',
  bloodType: '',
  insuranceProvider: '',
  policyNumber: '',
  medicalConditions: '',
  allergies: '',
  primaryPhysician: '',
  physicianContact: '',
  emergencyContactName: '',
  emergencyContactPhone: '',
};

const BLOOD_TYPES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

interface PersonFormProps {
  person?: Person;
  theme: 'light' | 'dark';
  onSave: (input: PersonInput) => void;
  onDelete: () => void;
  onClose: () => void;
}

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <fieldset className="border-t border-borderColor pt-4 space-y-4">
    <legend className="sr-only">{title}</legend>
    <h4 aria-hidden="true" className="text-sm font-semibold text-mainText">{title}</h4>
    {children}
  </fieldset>
);

export const PersonForm: React.FC<PersonFormProps> = ({ person, theme, onSave, onDelete, onClose }) => {
  const [form, setForm] = useState<PersonInput>(() => {
    const initial = { ...EMPTY };
    for (const key of Object.keys(EMPTY) as (keyof PersonInput)[]) initial[key] = person?.[key] ?? '';
    return initial;
  });

  const change = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  const bind = (name: keyof PersonInput) => ({ name, value: form[name], onChange: change });

  return (
    <Modal title={person ? 'Edit Profile' : 'New Profile'} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(form);
        }}
      >
        <TextField label="Full Name" required {...bind('name')} placeholder="e.g. Alex Smith" />
        <div className="grid grid-cols-2 gap-4">
          <TextField label="Date of Birth" type="date" required {...bind('dob')} style={{ colorScheme: theme }} />
          <Field label="Blood Type">
            <select {...bind('bloodType')} className={inputClass}>
              <option value="">Unknown</option>
              {BLOOD_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
            </select>
          </Field>
        </div>
        <TextField label="Known Allergies" {...bind('allergies')} placeholder='e.g. Penicillin. Enter "None" if none' />
        <Field label="Medical Conditions">
          <textarea {...bind('medicalConditions')} className={`${inputClass} resize-none h-20`} placeholder="e.g. Asthma, Diabetes Type 2" />
        </Field>

        <Section title="Emergency Contact">
          <TextField label="Contact Name" {...bind('emergencyContactName')} placeholder="e.g. Sam Smith (son)" />
          <TextField label="Contact Phone" type="tel" {...bind('emergencyContactPhone')} placeholder="(555) 123-4567" />
        </Section>
        <Section title="Primary Care Physician">
          <TextField label="Doctor Name" {...bind('primaryPhysician')} placeholder="Dr. Jane Doe" />
          <TextField label="Doctor Phone" type="tel" {...bind('physicianContact')} placeholder="(555) 123-4567" />
        </Section>
        <Section title="Insurance Details">
          <TextField label="Provider" {...bind('insuranceProvider')} placeholder="e.g. Blue Cross" />
          <TextField label="Policy Number" {...bind('policyNumber')} placeholder="e.g. XJ-9922-00" />
        </Section>

        <button type="submit" className="w-full bg-accent text-white font-bold py-3 rounded-lg hover:opacity-90">
          {person ? 'Save Changes' : 'Create Secure Profile'}
        </button>
        {person && (
          <button type="button" onClick={onDelete} className="w-full text-danger font-semibold py-2 flex items-center justify-center gap-2">
            <Trash2 className="w-4 h-4" /> Delete Profile
          </button>
        )}
      </form>
    </Modal>
  );
};
