import React, { useState } from 'react';
import { Loader2, Lock, Send } from 'lucide-react';
import type { Bundle, Records } from '../services/sharedRecord';
import { bundleFor } from '../services/sharedRecord';
import { MIN_PASSWORD_LENGTH, passwordProblem, sealShare } from '../services/shareFile';
import { downloadOrShareFile } from '../services/shareExport';
import { Field, inputClass, TextField } from './Field';
import { Modal } from './Modal';

interface ShareRecordProps {
  records: Records;
  /** Preselected when opened from someone's page. */
  personId?: string;
  onClose: () => void;
}

const unavailablePhotos = ({ medications, documents }: Bundle): number =>
  medications.filter((m) => m.labelPhotoId).length + documents.filter((d) => d.frontPhotoId).length;

/** Sends one person's record as a password-protected file. */
export const ShareRecord: React.FC<ShareRecordProps> = ({ records, personId, onClose }) => {
  const [selected, setSelected] = useState(personId ?? records.people[0]?.id ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Encrypting takes a moment, and browsers open the share sheet only right
  // after a tap. So the file is made first and sent with a second tap.
  const [file, setFile] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<'shared' | 'downloaded' | null>(null);

  const bundle = bundleFor(records, selected);
  if (!bundle) {
    return (
      <Modal title="Share a Record" onClose={onClose}>
        <p className="text-sm text-mutedText">Add a profile first. Then you can share it.</p>
      </Modal>
    );
  }
  const { person, medications, documents } = bundle;
  const missing = unavailablePhotos(bundle);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = passwordProblem(password, person);
    setError(problem ?? '');
    if (problem || busy) return;
    setBusy(true);
    try {
      setFile(await sealShare(bundle, password));
    } catch (e) {
      console.error('Could not create the share file', e);
      setError('The file could not be created. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    if (!file) return;
    // No name in the filename: it stays readable in messages and downloads.
    // Android's share sheet accepts .txt but not .json.
    const result = await downloadOrShareFile(
      `FamilyCare_Share_${new Date().toISOString().slice(0, 10)}.txt`, file, 'text/plain', 'Family Care Hub record',
    );
    if (result !== 'dismissed') setOutcome(result);
  };

  if (file) {
    return (
      <Modal title="Send the File" onClose={onClose}>
        <div className="space-y-4 text-sm text-mainText">
          <p>The file holds {person.name}'s record and no one else's.</p>
          <button
            onClick={() => void send()}
            className="w-full bg-accent text-white font-bold py-3 rounded-lg hover:opacity-90 flex items-center justify-center gap-2"
          >
            <Send className="w-4 h-4" /> {outcome ? 'Send Again' : 'Send File'}
          </button>
          {outcome === 'downloaded' && (
            <p role="status">The file is in your Downloads folder. Attach it to a message or email.</p>
          )}
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
            <p><strong>Give them the password separately.</strong> Call them or tell them in person. Do not put it in the same message as the file.</p>
            <p className="font-mono text-base break-words select-all" aria-label="Password">{password.trim()}</p>
            <p>The app does not save this password.</p>
          </div>
          <p className="text-mutedText">
            They open Family Care Hub, go to Settings, and tap <strong>Open a Shared Record</strong>.
          </p>
          {outcome && (
            <button onClick={onClose} className="w-full py-3 rounded-lg border border-borderColor font-semibold">Done</button>
          )}
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Share a Record" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => void create(e)}>
        {personId ? (
          <p className="text-mainText font-semibold">{person.name}</p>
        ) : (
          <Field label="Whose record">
            <select value={selected} onChange={(e) => setSelected(e.target.value)} className={inputClass}>
              {records.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        )}
        <p className="text-sm text-mutedText">
          Includes the full profile, {medications.length} medication(s) and {documents.length} document(s), with photos.
          The person who opens it keeps a copy that you cannot take back.
        </p>
        {missing > 0 && (
          <p role="alert" className="text-sm text-danger">
            {missing} photo(s) could not be loaded and will not be included. Lock and unlock the app to try again.
          </p>
        )}
        <TextField
          label="Password for this file"
          value={password}
          onChange={(e) => { setPassword(e.target.value); setError(''); }}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Three or four unrelated words"
        />
        <p className="text-xs text-mutedText">
          At least {MIN_PASSWORD_LENGTH} characters. Do not reuse your PIN or another password. Anyone who has both the file and the password can read the record.
        </p>
        {error && <p role="alert" className="text-sm text-danger font-medium">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full bg-accent text-white font-bold py-3 rounded-lg hover:opacity-90 flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
          {busy ? 'Encrypting…' : 'Create Encrypted File'}
        </button>
      </form>
    </Modal>
  );
};
