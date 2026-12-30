import React, { useState } from 'react';
import { Loader2, Unlock } from 'lucide-react';
import { BackupError, restoreSealedBackup } from '../services/backup';
import { PasswordFileError, type SealedFile } from '../services/passwordFile';
import { Modal } from './Modal';
import { PasswordField } from './PasswordField';

/** Asks for the backup's password, then replaces this device's data with it. */
export const RestoreBackup: React.FC<{ file: SealedFile; onRestored: () => void; onClose: () => void }> = ({
  file, onRestored, onClose,
}) => {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const restore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await restoreSealedBackup(file, password);
      onRestored();
    } catch (e) {
      setError(e instanceof PasswordFileError || e instanceof BackupError ? e.message : 'The backup could not be restored.');
      setBusy(false);
    }
  };

  return (
    // Closing halfway through a restore would leave its outcome unseen.
    <Modal title="Restore a Backup" onClose={() => { if (!busy) onClose(); }}>
      <form className="space-y-4" onSubmit={(e) => void restore(e)}>
        <p className="text-sm text-mutedText">Enter the password you chose for this backup. Next, you will choose a new PIN.</p>
        <PasswordField label="Backup password" value={password} onChange={(value) => { setPassword(value); setError(''); }} />
        {error && <p role="alert" className="text-sm text-danger font-medium">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full bg-accent text-white font-bold py-3 rounded-lg flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Unlock className="w-4 h-4" />}
          {busy ? 'Restoring…' : 'Restore'}
        </button>
      </form>
    </Modal>
  );
};
