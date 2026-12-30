import React, { useMemo, useState } from 'react';
import { Loader2, Unlock } from 'lucide-react';
import {
  adoptIds, applyChanges, avoidIdClashes, bundleFor, findChanges, findLookalike, findShared, placeBundle,
  type Change, type Choice, type Records, type Shown,
} from '../services/sharedRecord';
import { openShare, ShareFileError, type OpenedShare } from '../services/shareFile';
import { Field, inputClass, TextField } from './Field';
import { Modal } from './Modal';

interface ReceiveRecordProps {
  file: Parameters<typeof openShare>[0];
  records: Records;
  onSave: (records: Records, message: string) => void;
  onClose: () => void;
}

/** Opens a shared file, shows what would change, and saves only on approval. */
export const ReceiveRecord: React.FC<ReceiveRecordProps> = ({ file, records, onSave, onClose }) => {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState<OpenedShare | null>(null);

  const unlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      setOpened(await openShare(file, password));
    } catch (e) {
      setError(e instanceof ShareFileError ? e.message : 'The file could not be opened.');
    } finally {
      setBusy(false);
    }
  };

  if (opened) return <Review opened={opened} records={records} onSave={onSave} onClose={onClose} />;

  return (
    <Modal title="Open a Shared Record" onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => void unlock(e)}>
        <p className="text-sm text-mutedText">Enter the password from the person who sent this file. It is not your PIN.</p>
        <TextField
          label="File password"
          value={password}
          onChange={(e) => { setPassword(e.target.value); setError(''); }}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
        />
        {error && <p role="alert" className="text-sm text-danger font-medium">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full bg-accent text-white font-bold py-3 rounded-lg hover:opacity-90 flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Unlock className="w-4 h-4" />}
          {busy ? 'Opening…' : 'Open File'}
        </button>
      </form>
    </Modal>
  );
};

const Review: React.FC<Omit<ReceiveRecordProps, 'file'> & { opened: OpenedShare }> = ({ opened, records, onSave, onClose }) => {
  const { person } = opened.bundle;
  const shared = findShared(records.people, person);
  // '' means "add as a new profile".
  const [matchId, setMatchId] = useState((shared ?? findLookalike(records.people, person))?.id ?? '');
  const [choices, setChoices] = useState<Record<string, Choice>>({});

  const { local, incoming, changes } = useMemo(() => {
    const incoming = avoidIdClashes(records, opened.bundle, matchId || undefined);
    const mine = matchId ? bundleFor(records, matchId) : null;
    const local = mine && adoptIds(mine, incoming);
    return { local, incoming, changes: local ? findChanges(local, incoming) : [] };
  }, [records, opened, matchId]);

  const choiceFor = (change: Change): Choice | null => choices[change.key] ?? change.suggested;
  const undecided = changes.filter((change) => !choiceFor(change)).length;
  const sentOn = new Date(opened.sharedAt);

  const save = () => {
    if (undecided > 0) return;
    if (!local) {
      onSave(placeBundle(records, incoming), `${person.name} was added.`);
      return;
    }
    const picked = Object.fromEntries(changes.map((change) => [change.key, choiceFor(change)!]));
    const merged = applyChanges(local, incoming, picked);
    onSave(placeBundle(records, merged, matchId), `${merged.person.name} is up to date.`);
  };

  return (
    <Modal title={local ? 'Review Changes' : 'Add This Profile'} onClose={onClose}>
      <div className="space-y-4 text-sm text-mainText">
        <div>
          <p className="text-base font-bold">{person.name}</p>
          <p className="text-mutedText">
            Born {person.dob || 'not recorded'}
            {!Number.isNaN(sentOn.getTime()) && <>. File made {sentOn.toLocaleString()}</>}
          </p>
        </div>

        {!shared && records.people.length > 0 && (
          <Field label="Is this someone already on this device?">
            <select
              value={matchId}
              onChange={(e) => { setMatchId(e.target.value); setChoices({}); }}
              className={inputClass}
            >
              <option value="">No, add as a new profile</option>
              {records.people.map((p) => (
                <option key={p.id} value={p.id}>Yes, same person as {p.name}{p.dob && ` (${p.dob})`}</option>
              ))}
            </select>
          </Field>
        )}

        {!local && (
          <p>
            Includes {incoming.medications.length} medication(s) and {incoming.documents.length} document(s).
            Check the details with the sender before you rely on them.
          </p>
        )}
        {local && changes.length === 0 && <p>This file has nothing new. Your record already includes it.</p>}
        {changes.length > 0 && (
          <p className="text-mutedText">Nothing is saved until you tap Save. Your choices become your copy of the record.</p>
        )}

        <ul className="space-y-3">
          {changes.map((change) => (
            <ChangeRow
              key={`${matchId}/${change.key}`}
              change={change}
              choice={choiceFor(change)}
              onChoose={(choice) => setChoices((prev) => ({ ...prev, [change.key]: choice }))}
            />
          ))}
        </ul>

        {undecided > 0 && <p role="status" className="font-semibold">{undecided} item(s) still need your choice.</p>}
        <button
          onClick={save}
          disabled={undecided > 0}
          className="w-full bg-accent text-white font-bold py-3 rounded-lg hover:opacity-90 disabled:opacity-60"
        >
          {!local ? 'Add Profile' : changes.length > 0 ? 'Save' : 'Done'}
        </button>
      </div>
    </Modal>
  );
};

const Value: React.FC<{ label: string; shown: Shown; showPhoto: boolean }> = ({ label, shown, showPhoto }) => (
  <span className="min-w-0 break-words">
    <span className="text-mutedText">{label}: </span>
    <strong>{shown.text ?? 'Not in the record'}</strong>
    {showPhoto && (shown.photo
      ? <img src={`data:image/jpeg;base64,${shown.photo}`} alt={`${label} photo`} className="mt-2 max-h-40 rounded-lg border border-borderColor" />
      : shown.text !== null && <span className="block text-mutedText">No photo</span>)}
  </span>
);

const ChangeRow: React.FC<{ change: Change; choice: Choice | null; onChoose: (choice: Choice) => void }> = ({
  change, choice, onChoose,
}) => {
  const { mine, theirs, combined, conflict } = change;
  const showPhoto = mine.photo !== theirs.photo;
  const reason = conflict
    ? 'These do not match. Choose which is right.'
    : theirs.text === null ? 'They removed this.' : mine.text === null ? 'They added this.' : 'They updated this.';

  const option = (value: Choice, content: React.ReactNode) => (
    <label className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer ${choice === value ? 'border-accent bg-accent/10' : 'border-borderColor'}`}>
      <input
        type="radio"
        name={change.key}
        checked={choice === value}
        onChange={() => onChoose(value)}
        className="mt-1 shrink-0 accent-accent"
      />
      {content}
    </label>
  );

  return (
    <li>
      <fieldset className={`rounded-lg border p-3 space-y-2 ${conflict ? 'border-amber-500/60' : 'border-borderColor'}`}>
        <legend className="px-1 font-bold">{change.title}</legend>
        <p className="text-mutedText">{reason}</p>
        {option('theirs', <Value label="Theirs" shown={theirs} showPhoto={showPhoto} />)}
        {option('mine', <Value label="Mine" shown={mine} showPhoto={showPhoto} />)}
        {combined !== undefined && option('both', <Value label="Both" shown={{ text: combined }} showPhoto={false} />)}
      </fieldset>
    </li>
  );
};
