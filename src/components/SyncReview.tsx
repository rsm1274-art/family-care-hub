import React from 'react';
import type { Conflict, StoredRecords } from '../services/sync/replica';
import { Modal } from './Modal';

const FIELD_LABELS: Record<string, string> = {
  name: 'Name', dob: 'Date of birth', bloodType: 'Blood type', insuranceProvider: 'Insurance provider',
  policyNumber: 'Policy number', medicalConditions: 'Medical conditions', allergies: 'Allergies',
  primaryPhysician: 'Doctor', physicianContact: 'Doctor phone', emergencyContactName: 'Emergency contact',
  emergencyContactPhone: 'Emergency contact phone', dosage: 'Dosage', frequency: 'Frequency', type: 'Document type',
};
const isPhoto = (field: string) => field.includes('Photo');

interface SyncReviewProps {
  conflicts: Conflict[];
  revived: string[];
  records: StoredRecords;
  onUseOther: (conflict: Conflict) => void;
  onDone: () => void;
}

/** Shown when two caregivers changed the same thing, so neither value is lost silently. */
export const SyncReview: React.FC<SyncReviewProps> = ({ conflicts, revived, records, onUseOther, onDone }) => {
  const titleOf = ({ collection, id }: Conflict): string => {
    if (collection === 'people') return records.people.find((p) => p.id === id)?.name ?? 'A deleted profile';
    const record = records[collection].find((r) => r.id === id);
    const owner = records.people.find((p) => p.id === record?.personId)?.name;
    const name = collection === 'medications' ? records.medications.find((m) => m.id === id)?.name : 'Document';
    return record ? `${name}${owner ? ` (${owner})` : ''}` : 'A deleted entry';
  };

  return (
    <Modal title="Check These Changes" onClose={onDone}>
      {conflicts.length > 0 && (
        <p className="text-sm text-mutedText mb-4">Two caregivers changed the same detail. Check that each one is right.</p>
      )}
      <ul className="space-y-3">
        {conflicts.map((conflict) => (
          <li
            key={`${conflict.collection}/${conflict.id}/${conflict.field}/${conflict.other}`}
            className="rounded-lg border border-borderColor bg-primary p-3 text-sm text-mainText"
          >
            <p className="font-bold">{titleOf(conflict)}: {isPhoto(conflict.field) ? 'Photo' : FIELD_LABELS[conflict.field] ?? conflict.field}</p>
            {isPhoto(conflict.field) ? (
              <p>Both caregivers changed the photo. The newer one was kept.</p>
            ) : (
              <>
                <p className="break-words">{conflict.combined ? 'Combined' : 'Now'}: <strong>{conflict.kept || '(blank)'}</strong></p>
                <p className="break-words text-mutedText">
                  {conflict.combined ? 'One caregiver entered' : 'Other caregiver entered'}: {conflict.other || '(blank)'}
                </p>
                <button onClick={() => onUseOther(conflict)} className="mt-2 text-accent font-semibold underline">
                  Use “{conflict.other || 'blank'}” instead
                </button>
              </>
            )}
          </li>
        ))}
        {revived.map((name) => (
          <li key={`revived/${name}`} className="rounded-lg border border-borderColor bg-primary p-3 text-sm text-mainText">
            <strong>{name}</strong> was deleted by one caregiver while another was making changes, so the
            profile was kept. Delete it again if you no longer need it.
          </li>
        ))}
      </ul>
      <button onClick={onDone} className="mt-5 w-full bg-accent text-white font-bold py-3 rounded-lg">Done</button>
    </Modal>
  );
};
