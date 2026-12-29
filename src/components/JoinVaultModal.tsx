import React, { useEffect, useState } from 'react';
import { Cloud, Loader2, X } from 'lucide-react';
import { drive, FILE_NAMES } from '../services/sync/googleDrive';
import { useBackLayer } from '../useBackLayer';

interface JoinVaultModalProps {
  busy: boolean;
  /** Signs in and opens Google's file picker. Returns an error message, or null. */
  onChooseFiles: () => Promise<string | null>;
  /** Returns an error message, or null on success. */
  onJoin: (code: string, pin: string) => Promise<string | null>;
  onCancel: () => void;
}

/**
 * Lets a caregiver on a fresh device join a vault another caregiver already
 * created, instead of creating a separate one that could never be merged.
 */
export const JoinVaultModal: React.FC<JoinVaultModalProps> = ({
  busy,
  onChooseFiles,
  onJoin,
  onCancel,
}) => {
  useBackLayer(onCancel);
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [filesChosen, setFilesChosen] = useState(false);
  const [error, setError] = useState('');
  const [joining, setJoining] = useState(false);

  // Loaded ahead of the tap: browsers block a sign-in window that opens late.
  useEffect(() => drive.preload(), []);

  const handleChoose = async () => {
    setError('');
    const failure = await onChooseFiles();
    if (failure) setError(failure);
    else setFilesChosen(true);
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!/^\d{6}$/.test(pin)) {
      setError('Choose a 6-digit PIN.');
      return;
    }
    if (pin !== confirmPin) {
      setError('PINs do not match.');
      return;
    }

    setJoining(true);
    try {
      const result = await onJoin(code, pin);
      if (result) setError(result);
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-6">
      <div className="w-full max-w-sm rounded-lg border border-borderColor bg-surface p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-mainText">Join Another Caregiver</h2>
          <button onClick={onCancel} className="text-mutedText hover:text-mainText" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        {!filesChosen ? (
          <>
            <ol className="mb-4 list-decimal space-y-2 pl-5 text-sm text-mutedText">
              <li>Ask the other caregiver to share their "Family Care Hub Data" folder with you in Google Drive, as an <strong>Editor</strong>.</li>
              <li>Tap the button below and sign in to Google.</li>
              <li>Select <strong>both</strong> files: {FILE_NAMES.records} and {FILE_NAMES.photos}.</li>
            </ol>
            {error && <p role="alert" className="mb-3 text-sm text-danger">{error}</p>}
            <button
              onClick={() => void handleChoose()}
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded bg-accent py-2 font-bold text-white disabled:opacity-60"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Cloud className="w-4 h-4" />}
              Choose the Shared Files
            </button>
          </>
        ) : (
          <form onSubmit={handleJoin} className="space-y-4">
            <p className="text-sm text-mutedText">
              Enter the invite code the other caregiver shared with you, then choose your own
              6-digit PIN for this device.
            </p>
            <div>
              <label htmlFor="join-code" className="mb-1 block text-sm text-mutedText">Invite code</label>
              <input
                id="join-code"
                type="text"
                required
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="XXXX-XXXX-XXXX-…"
                className="w-full rounded border border-borderColor bg-primary p-3 font-mono text-sm text-mainText focus:border-accent focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="join-pin" className="mb-1 block text-sm text-mutedText">Choose a 6-digit PIN</label>
              <input
                id="join-pin"
                type="password"
                inputMode="numeric"
                maxLength={6}
                required
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                className="w-full rounded border border-borderColor bg-primary p-3 text-mainText focus:border-accent focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="join-confirm" className="mb-1 block text-sm text-mutedText">Confirm PIN</label>
              <input
                id="join-confirm"
                type="password"
                inputMode="numeric"
                maxLength={6}
                required
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
                className="w-full rounded border border-borderColor bg-primary p-3 text-mainText focus:border-accent focus:outline-none"
              />
            </div>

            {error && <p className="text-sm text-danger">{error}</p>}

            <button
              type="submit"
              disabled={joining || busy}
              className="flex w-full items-center justify-center gap-2 rounded bg-accent py-2 font-bold text-white disabled:opacity-60"
            >
              {joining ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              {joining ? 'Joining…' : 'Join'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
