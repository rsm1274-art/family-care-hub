import React, { useState } from 'react';
import { Save } from 'lucide-react';
import type { Document } from '../types';
import { Field, inputClass } from './Field';
import { Modal } from './Modal';
import { PhotoField } from './PhotoField';

interface DocumentFormProps {
  onSave: (input: Omit<Document, 'id' | 'personId'>) => void;
  onClose: () => void;
}

export const DocumentForm: React.FC<DocumentFormProps> = ({ onSave, onClose }) => {
  const [type, setType] = useState<Document['type']>('Insurance');
  const [photo, setPhoto] = useState<string | null>(null);

  return (
    <Modal title="Add Document" onClose={onClose}>
      <PhotoField label="Add Photo of Card or Document" photo={photo} onChange={setPhoto} />
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (photo) onSave({ type, frontPhotoData: photo });
        }}
      >
        <Field label="Type">
          <select value={type} onChange={(e) => setType(e.target.value as Document['type'])} className={inputClass}>
            <option value="Insurance">Insurance card</option>
            <option value="ID">ID</option>
            <option value="Other">Other</option>
          </select>
        </Field>
        <p className="text-sm text-mutedText">Add the back of a card as a second document.</p>
        <button
          type="submit"
          disabled={!photo}
          className="w-full bg-accent text-white font-bold py-3 rounded-lg hover:opacity-90 flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <Save className="w-4 h-4" /> Save Document
        </button>
      </form>
    </Modal>
  );
};
