import React, { useState, useEffect, useEffectEvent, useRef } from 'react';
import { cryptoService } from '../services/cryptoService';
import { needsMigration } from '../services/migrateVault';
import { BackupError, isSealedBackup, restoreBackup } from '../services/backup';
import type { SealedFile } from '../services/passwordFile';
import { clearPinAttempts, countPinAttempt, describeWait, pinProblem, pinWait } from '../services/pinRules';
import { Delete, KeyRound, Upload } from 'lucide-react';
import { Logo } from './Logo';
import { RestoreBackup } from './RestoreBackup';

interface PinPadProps {
  /**
   * `wasSetup` is true when this call created the vault, so App knows to run
   * setupPin and surface the recovery code rather than treating it as an
   * ordinary unlock. Resolves false when the PIN was not accepted -- App
   * verifies it itself on the migration path, where unlock() cannot.
   */
  onUnlock: (pin: string, wasSetup: boolean) => Promise<boolean>;
  onForgotPin: () => void;
  /** A password-protected backup is in place and open. It needs a new PIN. */
  onRestored: () => void;
}

export const PinPad: React.FC<PinPadProps> = ({ onUnlock, onForgotPin, onRestored }) => {
  const [pin, setPin] = useState<string>('');
  const [isSetupMode, setIsSetupMode] = useState<boolean>(!cryptoService.isSetup());
  const [confirmPin, setConfirmPin] = useState<string | null>(null);
  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [backupFile, setBackupFile] = useState<SealedFile | null>(null);
  // Time left before another PIN may be tried.
  const [wait, setWait] = useState(pinWait);
  const waiting = wait > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setWait(pinWait()), 1000);
    return () => clearInterval(timer);
  }, [waiting]);
  
  // Ref for the hidden file input
  const fileInputRef = useRef<HTMLInputElement>(null);

  // --- RESTORE FUNCTIONALITY ---
  const handleRestore = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // lets the same file be chosen again after an error
    if (!file) return;
    setError('');

    const text = await file.text();
    try {
      const json: unknown = JSON.parse(text);
      if (isSealedBackup(json)) {
        setBackupFile(json);
        return;
      }
    } catch {
      // restoreBackup explains what is wrong with it.
    }

    // Backups made before v1.5 open with the PIN from back then.
    if (!window.confirm("Restoring a backup will overwrite any current data. Are you sure?")) {
      return;
    }

    try {
      await restoreBackup(text);
    } catch (e) {
      setError(e instanceof BackupError ? e.message : 'Failed to restore that backup.');
      return;
    }
    alert('Backup restored. Unlock it with the PIN you used when the backup was made.');
    window.location.reload();
  };

  const handleNumberClick = (num: number) => {
    if (pin.length >= 6 || loading || pinWait() > 0) return;
    const next = `${pin}${num}`;
    setPin(next);
    setError('');
    if (next.length === 6) handleSubmit(next);
  };

  const handleDelete = () => {
    if (loading) return;
    setPin(prev => prev.slice(0, -1));
  };

  // Takes the PIN as an argument: the state update for the last digit has not
  // been applied yet when this runs.
  const handleSubmit = (pin: string) => {
    if (isSetupMode && !confirmPin) {
      const problem = pinProblem(pin);
      if (problem) {
        setError(problem);
        setPin('');
        return;
      }
    }
    if (!isSetupMode) countPinAttempt();
    setLoading(true);
    setTimeout(async () => {
      try {
        if (isSetupMode) {
          if (!confirmPin) {
            setConfirmPin(pin);
            setPin('');
            setLoading(false);
            return;
          }
          if (pin !== confirmPin) {
            setError("PINs do not match. Try again.");
            setConfirmPin(null);
            setPin('');
            return;
          }
          // App owns setupPin: it returns the recovery code, which has to be
          // displayed, and this component has nowhere to put it.
          setIsSetupMode(false);
          await onUnlock(pin, true);
        } else {
          // On a v1 vault unlock() always fails -- there is no v2 pin slot yet.
          // App migrates instead, and the migration verifies the PIN itself.
          if (!needsMigration() && !(await cryptoService.unlock(pin))) {
            setError("Invalid PIN.");
            setPin('');
            setWait(pinWait());
            return;
          }
          const pinIsRight = cryptoService.isUnlocked();
          if (pinIsRight) clearPinAttempts();
          if (!(await onUnlock(pin, false))) {
            setError(pinIsRight ? 'Your records were not opened.' : 'Invalid PIN.');
            setPin('');
            setWait(pinWait());
          } else {
            clearPinAttempts();
          }
        }
      } catch {
        setError("Security Error.");
      } finally {
        setLoading(false);
      }
    }, 100);
  };

  // Physical keyboards. Skipped while typing in a field.
  const handleKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^\d$/.test(e.key)) handleNumberClick(Number(e.key));
    else if (e.key === 'Backspace') handleDelete();
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => handleKey(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-primary text-mainText p-6">
      <div className="mb-8 flex flex-col items-center">
        <Logo className="w-20 h-20 mb-4" />
        <h1 className="text-2xl font-bold mb-2 text-mainText">
          {isSetupMode 
            ? (confirmPin ? "Confirm Master PIN" : "Create Master PIN") 
            : "Family Care Hub Login"}
        </h1>
        
        {isSetupMode ? (
           <div className="flex flex-col items-center gap-4 w-full max-w-xs">
             {/* Informational, not a danger warning: forgetting the PIN is now
                 survivable. Losing the PIN *and* the recovery code is not, and
                 that is the part still worth saying up front. */}
             <div className="bg-accent/10 border border-accent/30 rounded-lg p-4 w-full">
               <div className="flex items-center justify-center gap-2 mb-2 text-accent">
                 <KeyRound className="w-5 h-5" />
                 <span className="font-bold text-sm uppercase tracking-wider">Recovery Code</span>
               </div>
               <p className="text-mutedText text-xs text-center leading-relaxed">
                 <strong className="text-mainText">You will get a one-time recovery code next.</strong><br/>
                 It is the only way back in if you forget this PIN, so save it
                 somewhere safe.
               </p>
             </div>

             {/* RESTORE BUTTON - Only shows in setup mode */}
             <div className="w-full border-t border-borderColor pt-4 flex flex-col items-center">
                <p className="text-xs text-mutedText mb-2">Did you lose your data?</p>
                <input 
                  type="file" 
                  accept=".txt,.json,text/plain,application/json"
                  aria-label="Backup file"
                  ref={fileInputRef}
                  onChange={(e) => void handleRestore(e)}
                  className="hidden" 
                />
                <button 
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-2 text-sm text-accent font-medium px-4 py-2 rounded-full hover:bg-surface-hover transition-colors"
                >
                  <Upload className="w-4 h-4" />
                  Restore from Backup
                </button>
             </div>
           </div>
        ) : (
          <p className="text-mutedText text-sm text-center max-w-xs">
            Enter your 6-digit PIN to decrypt your health records.
          </p>
        )}
      </div>

      {/* PIN Dots */}
      <div className="flex gap-4 mb-8" role="status" aria-label={`${pin.length} of 6 digits entered`}>
        {[...Array(6)].map((_, i) => (
          <div 
            key={i} 
            className={`w-4 h-4 rounded-full transition-all duration-200 ${
              i < pin.length ? 'bg-accent scale-110' : 'bg-surface-hover'
            }`}
          />
        ))}
      </div>

      {(waiting || error) && (
        <div role="alert" className="mb-6 text-danger font-medium text-center max-w-xs">
          {waiting ? describeWait(wait) : error}
        </div>
      )}

      {/* Numpad */}
      <div className="grid grid-cols-3 gap-6 w-full max-w-xs justify-items-center">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
          <button
            key={num}
            onClick={() => handleNumberClick(num)}
            className="h-16 w-16 rounded-full bg-surface hover:bg-surface-hover active:bg-accent active:text-white flex items-center justify-center text-2xl font-semibold transition-colors text-mainText border border-borderColor shadow-sm"
          >
            {num}
          </button>
        ))}
        <div /> {/* Spacer */}
        <button
          onClick={() => handleNumberClick(0)}
          className="h-16 w-16 rounded-full bg-surface hover:bg-surface-hover active:bg-accent active:text-white flex items-center justify-center text-2xl font-semibold transition-colors text-mainText border border-borderColor shadow-sm"
        >
          0
        </button>
        <button
          onClick={handleDelete}
          aria-label="Delete last digit"
          className="h-16 w-16 rounded-full bg-transparent text-mutedText hover:text-mainText flex items-center justify-center transition-colors"
        >
          <Delete className="w-8 h-8" />
        </button>
      </div>

      {!isSetupMode && (
        <button onClick={onForgotPin} className="mt-4 text-sm text-mutedText underline">
          Forgot your PIN?
        </button>
      )}
      {backupFile && (
        <RestoreBackup file={backupFile} onRestored={onRestored} onClose={() => setBackupFile(null)} />
      )}
    </div>
  );
};
