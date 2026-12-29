import React from 'react';
import { Trash2, X } from 'lucide-react';
import { useBackLayer } from '../useBackLayer';

interface ImageViewerProps {
  image: string;
  onClose: () => void;
  /** Shown only while the photo is still being edited. */
  onRemove?: () => void;
}

export const ImageViewer: React.FC<ImageViewerProps> = ({ image, onClose, onRemove }) => {
  useBackLayer(onClose);
  return (
  <div
    className="fixed inset-0 bg-black z-[60] flex flex-col justify-center items-center"
    role="dialog"
    aria-modal="true"
    aria-label="Photo"
    onClick={onClose}
  >
    {onRemove && (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onRemove();
        }}
        className="absolute top-4 left-4 z-[70] bg-red-600 text-white px-4 py-2 rounded-full shadow-lg flex items-center gap-2 hover:bg-red-700 transition-colors"
      >
        <Trash2 className="w-4 h-4" />
        <span className="text-sm font-medium">Remove</span>
      </button>
    )}
    <button
      type="button"
      onClick={onClose}
      aria-label="Close photo"
      className="absolute top-4 right-4 z-[70] text-white bg-black/60 p-2 rounded-full"
    >
      <X className="w-6 h-6" />
    </button>
    <img
      src={`data:image/jpeg;base64,${image}`}
      alt="Full size"
      className="max-w-full max-h-full object-contain p-1"
      onClick={(e) => e.stopPropagation()}
    />
  </div>
);
};
