import React, { useState } from 'react';
import { Camera, Maximize2 } from 'lucide-react';
import { ImageViewer } from './ImageViewer';
import { Scanner } from './Scanner';

interface PhotoFieldProps {
  label: string;
  photo: string | null;
  onChange: (photo: string | null) => void;
}

export const PhotoField: React.FC<PhotoFieldProps> = ({ label, photo, onChange }) => {
  const [scanning, setScanning] = useState(false);
  const [viewing, setViewing] = useState(false);

  return (
    <div className="mb-5">
      {photo ? (
        <button
          type="button"
          onClick={() => setViewing(true)}
          className="relative block w-full h-40 bg-black rounded-xl overflow-hidden border border-borderColor shadow-md"
        >
          <img src={`data:image/jpeg;base64,${photo}`} alt="Captured" className="w-full h-full object-cover" />
          <span className="absolute bottom-2 right-2 text-xs text-white bg-black/60 px-2 py-1 rounded flex items-center gap-1">
            <Maximize2 className="w-3 h-3" /> Tap to view or remove
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setScanning(true)}
          className="w-full h-32 border-2 border-dashed border-borderColor rounded-xl flex flex-col items-center justify-center text-mutedText hover:text-accent hover:border-accent transition-colors bg-surface-hover/30"
        >
          <span className="p-3 bg-surface-hover rounded-full mb-2">
            <Camera className="w-6 h-6" />
          </span>
          <span className="text-sm font-medium">{label}</span>
        </button>
      )}

      {scanning && (
        <Scanner
          onResult={(image) => {
            onChange(image);
            setScanning(false);
          }}
          onCancel={() => setScanning(false)}
        />
      )}
      {viewing && photo && (
        <ImageViewer
          image={photo}
          onClose={() => setViewing(false)}
          onRemove={() => {
            onChange(null);
            setViewing(false);
          }}
        />
      )}
    </div>
  );
};
