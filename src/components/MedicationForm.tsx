import React, { useState } from 'react';
import { Save, Trash2 } from 'lucide-react';
import type { Medication } from '../types';
import { TextField } from './Field';
import { Modal } from './Modal';
import { PhotoField } from './PhotoField';

export type MedicationInput = Omit<Medication, 'id' | 'personId'>;

interface MedicationFormProps {
  medication?: Medication;
  onSave: (input: MedicationInput) => void;
  onDelete: () => void;
  onClose: () => void;
}

export const MedicationForm: React.FC<MedicationFormProps> = ({ medication, onSave, onDelete, onClose }) => {
  const [form, setForm] = useState({
    name: medication?.name ?? '',
    dosage: medication?.dosage ?? '',
    frequency: medication?.frequency ?? '',
  });
  const [photo, setPhoto] = useState<string | null>(medication?.labelPhotoData ?? null);

  const change = (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  return (
    <Modal title={medication ? 'Edit Medication' : 'Add Medication'} onClose={onClose}>
      <PhotoField label="Add Photo of Label" photo={photo} onChange={setPhoto} />
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ ...form, labelPhotoData: photo ?? undefined });
        }}
      >
        <TextField label="Medication Name" name="name" required value={form.name} onChange={change} placeholder="e.g. Lisinopril" />
        <TextField label="Dosage" name="dosage" value={form.dosage} onChange={change} placeholder="e.g. 10mg" />
        <TextField label="Frequency" name="frequency" value={form.frequency} onChange={change} placeholder="e.g. Once daily" />
        <button type="submit" className="w-full bg-accent text-white font-bold py-3 rounded-lg hover:opacity-90 flex items-center justify-center gap-2">
          <Save className="w-4 h-4" /> {medication ? 'Update Medication' : 'Save Medication'}
        </button>
        {medication && (
          <button type="button" onClick={onDelete} className="w-full text-danger font-semibold py-2 flex items-center justify-center gap-2">
            <Trash2 className="w-4 h-4" /> Delete Medication
          </button>
        )}
      </form>
    </Modal>
  );
};
