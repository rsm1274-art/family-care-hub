import React, { useState } from 'react';
import { Download, Loader2, Lock } from 'lucide-react';
import { buildBackup, sealBackup } from '../services/backup';
import { MIN_PASSWORD_LENGTH, passwordProblem } from '../services/passwordFile';
import { referencedPhotoIds } from '../services/recordPhotos';
import { downloadOrShareFile } from '../services/shareExport';
import { Modal } from './Modal';
import { PasswordField } from './PasswordField';

interface BackupModalProps {
  /** Resolves once the latest edits are on disk, which is what gets backed up. */
  waitForSave: () => Promise<void>;
  /** The latest edits could not be saved, so the backup will lack them. */
  unsaved: boolean;
  peopleNames: string[];
  onSaved: () => void;
  onClose: () => void;
}

export const BackupModal: React.FC<BackupModalProps> = ({ waitForSave, unsaved, peopleNames, onSaved, onClose }) => {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Two steps for the same reason as in ShareRecord: the share sheet opens only
  // right after a tap.
  const [made, setMade] = useState<{ file: string; missingPhotos: number } | null>(null);
  const [outcome, setOutcome] = useState<'shared' | 'downloaded' | null>(null);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = passwordProblem(password, peopleNames);
    setError(problem ?? '');
    if (problem || busy) return;
    setBusy(true);
    try {
      await waitForSave();
      const { backup, missingPhotos } = await buildBackup(referencedPhotoIds());
      setMade({ file: await sealBackup(backup, password), missingPhotos });
    } catch (e) {
      console.error('Backup failed', e);
      setError('The backup could not be created. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!made) return;
    const result = await downloadOrShareFile(
      `FamilyCare_Backup_${new Date().toISOString().slice(0, 10)}.txt`, made.file, 'text/plain', 'Family Care Hub backup',
    );
    // Closing the share sheet saves nothing, so it must not count as a backup.
    if (result === 'dismissed') return;
    setOutcome(result);
    onSaved();
  };

  const buttonClass = 'w-full bg-accent text-white font-bold py-3 rounded-lg hover:opacity-90 flex items-center justify-center gap-2 disabled:opacity-60';

  if (made) {
    return (
      <Modal title="Save the Backup" onClose={onClose}>
        <div className="space-y-4 text-sm text-mainText">
          {made.missingPhotos > 0 && (
            <p role="alert" className="text-danger">
              {made.missingPhotos} photo(s) could not be read and are not in this backup.
            </p>
          )}
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
            <p><strong>Write this password down</strong> or put it in a password manager. Keep it apart from the backup file.</p>
            <p className="font-mono text-base break-words select-all" aria-label="Password">{password.trim()}</p>
            <p>The app does not save it. Without it, no one can open this backup.</p>
          </div>
          <button onClick={() => void save()} className={buttonClass}>
            <Download className="w-4 h-4" /> {outcome ? 'Save Again' : 'Save Backup File'}
          </button>
          {outcome === 'downloaded' && <p role="status">The backup is in your Downloads folder.</p>}
          {outcome && (
            <button onClick={onClose} className="w-full py-3 rounded-lg border border-borderColor font-semibold">Done</button>
          )}
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Back Up Everything" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => void create(e)}>
        <p className="text-sm text-mutedText">
          Includes everyone's records and photos. You need this password to restore it, on this phone or another.
        </p>
        {unsaved && (
          <p role="alert" className="text-sm text-danger">Your latest changes are not saved, so this backup will not include them.</p>
        )}
        <PasswordField
          label="Backup password"
          value={password}
          onChange={(value) => { setPassword(value); setError(''); }}
          placeholder="Three or four unrelated words"
        />
        <p className="text-xs text-mutedText">
          At least {MIN_PASSWORD_LENGTH} characters. Do not use your PIN. You can use the same password for every backup.
        </p>
        {error && <p role="alert" className="text-sm text-danger font-medium">{error}</p>}
        <button type="submit" disabled={busy} className={buttonClass}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
          {busy ? 'Encrypting…' : 'Create Encrypted Backup'}
        </button>
      </form>
    </Modal>
  );
};
