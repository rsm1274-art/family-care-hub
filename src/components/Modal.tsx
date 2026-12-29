import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { useBackLayer } from '../useBackLayer';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({ title, onClose, children }) => {
  useBackLayer(onClose);
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  // Move focus in on open and back out on close, unless a field autofocused.
  useEffect(() => {
    const opener = document.activeElement;
    const panel = panelRef.current;
    if (panel && !panel.contains(opener)) panel.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="bg-surface p-6 rounded-2xl w-full max-w-md border border-borderColor shadow-2xl max-h-[90dvh] overflow-y-auto outline-none"
      >
        <div className="flex justify-between items-center mb-4">
          <h3 id={titleId} className="text-xl font-bold text-mainText">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="p-2 -mr-2 text-mutedText hover:text-mainText">
            <X className="w-6 h-6" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};
