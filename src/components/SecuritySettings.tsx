import React, { useState } from 'react';
import { KeyRound, Loader2, Lock, ShieldCheck, Trash2 } from 'lucide-react';
import { cryptoService } from '../services/cryptoService';
import { clearPinAttempts, countPinAttempt, describeWait, pinProblem, pinWait } from '../services/pinRules';
import { TextField } from './Field';
import { Modal } from './Modal';

interface SecuritySettingsProps {
  /** Re-encrypts everything under this PIN and shows a new recovery code. */
  onRekey: (pin: string) => Promise<void>;
  onLock: () => void;
  onErase: () => void;
}

type Task = 'pin' | 'recovery';

export const SecuritySettings: React.FC<SecuritySettingsProps> = ({ onRekey, onLock, onErase }) => {
  const [task, setTask] = useState<Task | null>(null);
  const rowClass = 'w-full flex items-center gap-3 p-3 rounded-xl text-left font-medium text-mainText hover:bg-surface-hover transition-colors';

  return (
    <div className="bg-surface rounded-2xl p-6 shadow-sm border border-borderColor">
      <h2 className="text-lg font-bold text-mainText mb-2">PIN & Security</h2>
      <p className="text-sm text-mutedText mb-3">The app locks itself after 5 minutes without use.</p>
      <button onClick={onLock} className={rowClass}><Lock className="w-5 h-5 text-mutedText" /> Lock Now</button>
      <button onClick={() => setTask('pin')} className={rowClass}><KeyRound className="w-5 h-5 text-mutedText" /> Change PIN</button>
      <button onClick={() => setTask('recovery')} className={rowClass}><ShieldCheck className="w-5 h-5 text-mutedText" /> Get a New Recovery Code</button>
      <button onClick={onErase} className={`${rowClass} text-danger!`}><Trash2 className="w-5 h-5" /> Erase All Data on This Device</button>

      {task && <PinTask task={task} onClose={() => setTask(null)} onRekey={onRekey} />}
    </div>
  );
};

interface PinTaskProps {
  task: Task;
  onClose: () => void;
  onRekey: (pin: string) => Promise<void>;
}

const PinTask: React.FC<PinTaskProps> = ({ task, onClose, onRekey }) => {
  const [pins, setPins] = useState({ current: '', next: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const pinField = (label: string, name: keyof typeof pins) => (
    <TextField
      label={label}
      type="password"
      inputMode="numeric"
      maxLength={6}
      required
      value={pins[name]}
      onChange={(e) => setPins((prev) => ({ ...prev, [name]: e.target.value.replace(/\D/g, '') }))}
    />
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError('');
    if (task === 'pin') {
      const problem = pinProblem(pins.next);
      if (problem) return setError(problem);
      if (pins.next !== pins.confirm) return setError('The new PINs do not match.');
    }
    if (pinWait() > 0) return setError(describeWait(pinWait()));
    setBusy(true);
    try {
      countPinAttempt();
      if (!(await cryptoService.verifyPin(pins.current))) {
        setError('The current PIN is not correct.');
      } else {
        clearPinAttempts();
        await onRekey(task === 'pin' ? pins.next : pins.current);
        onClose();
      }
    } catch (err) {
      console.error('Security change failed', err);
      setError('That did not work. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={task === 'pin' ? 'Change PIN' : 'New Recovery Code'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-mutedText">
          {task === 'pin' ? 'You will also get a new recovery code. ' : 'The new code replaces the old one. '}
          Everything on this device is encrypted again with a new key, so keep the app open until it finishes.
          Backups you already saved do not change. Delete old ones and make a new backup.
        </p>
        {pinField('Current PIN', 'current')}
        {task === 'pin' && pinField('New PIN', 'next')}
        {task === 'pin' && pinField('Confirm New PIN', 'confirm')}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <button type="submit" disabled={busy} className="w-full bg-accent text-white font-bold py-3 rounded-lg flex items-center justify-center gap-2 disabled:opacity-60">
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          {task === 'pin' ? 'Change PIN' : 'Create New Code'}
        </button>
      </form>
    </Modal>
  );
};
