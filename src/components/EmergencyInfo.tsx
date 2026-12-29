import React from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { Medication, Person } from '../types';
import { buildEmergencyText } from '../services/emergencyInfo';
import { Modal } from './Modal';

interface EmergencyInfoProps {
  person: Person;
  medications: Medication[];
  onClose: () => void;
}

export const EmergencyInfo: React.FC<EmergencyInfoProps> = ({ person, medications, onClose }) => {
  const text = buildEmergencyText(person, medications);
  return (
    <Modal title="Emergency Info" onClose={onClose}>
      {/* White plate regardless of theme: scanners need the light quiet zone. */}
      <div className="bg-white p-4 rounded-xl">
        <QRCodeSVG value={text} size={288} className="w-full max-w-72 h-auto mx-auto" title={`Emergency QR code for ${person.name}`} />
      </div>
      <p className="text-sm text-mutedText mt-3 text-center">
        Scan with any phone camera. The code is not encrypted and holds the text below.
      </p>
      <p className="mt-3 whitespace-pre-wrap break-words rounded-lg border border-borderColor bg-primary p-3 text-sm text-mainText">
        {text}
      </p>
    </Modal>
  );
};
