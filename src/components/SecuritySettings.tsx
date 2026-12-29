import React, { useState } from 'react';
import { KeyRound, Loader2, Lock, ShieldCheck, Trash2 } from 'lucide-react';
import { cryptoService } from '../services/cryptoService';
import { TextField } from './Field';
import { Modal } from './Modal';

interface SecuritySettingsProps {
  onNewRecoveryCode: (code: string) => void;
  onLock: () => void;
  onErase: () => void;
}

type Task = 'pin' | 'recovery';

export const SecuritySettings: React.FC<SecuritySettingsProps> = ({ onNewRecoveryCode, onLock, onErase }) => {
  const [task, setTask] = useState<Task | null>(null);
  const [notice, setNotice] = useState('');

  const open = (next: Task) => {
    setNotice('');
    setTask(next);
  };
  const rowClass = 'w-full flex items-center gap-3 p-3 rounded-xl text-left font-medium text-mainText hover:bg-surface-hover transition-colors';

  return (
    <div className="bg-surface rounded-2xl p-6 shadow-sm border border-borderColor">
      <h2 className="text-lg font-bold text-mainText mb-2">PIN & Security</h2>
      <p className="text-sm text-mutedText mb-3">The app locks itself after 5 minutes without use.</p>
      {notice && <p role="status" className="text-sm text-mainText mb-2">{notice}</p>}
      <button onClick={onLock} className={rowClass}><Lock className="w-5 h-5 text-mutedText" /> Lock Now</button>
      <button onClick={() => open('pin')} className={rowClass}><KeyRound className="w-5 h-5 text-mutedText" /> Change PIN</button>
      <button onClick={() => open('recovery')} className={rowClass}><ShieldCheck className="w-5 h-5 text-mutedText" /> Get a New Recovery Code</button>
      <button onClick={onErase} className={`${rowClass} text-danger!`}><Trash2 className="w-5 h-5" /> Erase All Data on This Device</button>

      {task && (
        <PinTask
          task={task}
          onClose={() => setTask(null)}
          onPinChanged={() => {
            setTask(null);
            setNotice('PIN changed. Older backups still open with the old PIN, so save a new backup.');
          }}
          onNewRecoveryCode={onNewRecoveryCode}
        />
      )}
    </div>
  );
};

interface PinTaskProps {
  task: Task;
  onClose: () => void;
  onPinChanged: () => void;
  onNewRecoveryCode: (code: string) => void;
}

const PinTask: React.FC<PinTaskProps> = ({ task, onClose, onPinChanged, onNewRecoveryCode }) => {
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
      if (pins.next.length !== 6) return setError('The new PIN must be 6 digits.');
      if (pins.next !== pins.confirm) return setError('The new PINs do not match.');
    }
    setBusy(true);
    try {
      if (!(await cryptoService.verifyPin(pins.current))) {
        setError('The current PIN is not correct.');
      } else if (task === 'pin') {
        await cryptoService.changePin(pins.next);
        onPinChanged();
      } else {
        onNewRecoveryCode(await cryptoService.regenerateRecoveryCode());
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
        {task === 'recovery' && (
          <p className="text-sm text-mutedText">
            The new code replaces the old one on this device. Backups you already saved still use the old code.
          </p>
        )}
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
