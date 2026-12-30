import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ViewState } from './types';
import type { AppState, Person, Medication, Document, SettingsState } from './types';
import { PinPad } from './components/PinPad';
import { BackupModal } from './components/BackupModal';
import { Dashboard } from './components/Dashboard';
import { PersonDetail } from './components/PersonDetail';
import { PersonForm, type PersonInput } from './components/PersonForm';
import { MedicationForm, type MedicationInput } from './components/MedicationForm';
import { DocumentForm } from './components/DocumentForm';
import { EmergencyInfo } from './components/EmergencyInfo';
import { ImageViewer } from './components/ImageViewer';
import { ReceiveRecord } from './components/ReceiveRecord';
import { ShareRecord } from './components/ShareRecord';
import { Settings } from './components/Settings';
import { Terms } from './components/Terms';
import { AlertTriangle, X } from 'lucide-react';
import { cryptoService } from './services/cryptoService';
import { isEncrypted, loadSecure, sealSecure, commitAll, checkStoragePersistence, requestPersistentStorage } from './services/secureStorage';
import { needsMigration, migrateToV2 } from './services/migrateVault';
import { RecoveryCodeModal } from './components/RecoveryCodeModal';
import { RecoverAccess } from './components/RecoverAccess';
import { applyShareImport, isShareExport } from './services/shareExport';
import { isSealedShare } from './services/shareFile';
import { editMedication, editPerson, removeDocument, removeMedication, type Records } from './services/sharedRecord';
import { rekeyVault } from './services/rekey';
import { pinProblem } from './services/pinRules';
import { clearPhotos } from './services/photoStore';
import { attachPhotos, detachPhotos, forgetPhotos, photosCommitted } from './services/recordPhotos';
import { loadSettings, saveSettings } from './services/settingsStorage';
import {
  eraseAllData, LAST_BACKUP_KEY, RECORD_KEYS, STORAGE_KEY_DOCS, STORAGE_KEY_MEDS, STORAGE_KEY_PEOPLE,
} from './services/storageKeys';
import { VAULT_STORAGE_KEY } from './services/vaultTypes';
import { useAutoLock } from './useAutoLock';
import { useBackLayer } from './useBackLayer';

/** How long locking waits for a save before warning instead. */
const SAVE_WAIT_MS = 15_000;

const RECORD_LABELS: Record<string, string> = {
  [STORAGE_KEY_PEOPLE]: 'profiles', [STORAGE_KEY_MEDS]: 'medications', [STORAGE_KEY_DOCS]: 'documents',
};

/** The one dialog open, if any. */
type Dialog =
  | { kind: 'person'; id?: string }
  | { kind: 'medication'; id?: string }
  | { kind: 'document' }
  | { kind: 'emergency' }
  | { kind: 'backup' }
  | { kind: 'share'; id?: string }
  | { kind: 'receive'; file: React.ComponentProps<typeof ReceiveRecord>['file'] }
  | { kind: 'image'; image: string };

/** Blocks editing and Back while everything is re-encrypted. */
const RekeyNotice: React.FC = () => {
  useBackLayer(() => {});
  return (
    <div role="alert" className="fixed inset-0 z-[90] bg-black/85 flex items-center justify-center p-6 text-center text-white font-semibold">
      Encrypting your records again. Keep the app open.
    </div>
  );
};

const App: React.FC = () => {
  const [state, setState] = useState<AppState>(() => ({
    view: ViewState.LOCKED,
    people: [],
    medications: [],
    documents: [],
    activePersonId: null,
    isSetup: false,
    settings: loadSettings(),
  }));
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const closeDialog = () => setDialog(null);

  // Set after setup, migration, or recovery; cleared once the user confirms
  // they have saved it. Never persisted.
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  // Open while locked: entering a recovery code, or choosing a PIN after a restore.
  const [recovery, setRecovery] = useState<'code' | 'restored' | null>(null);
  const [rekeying, setRekeying] = useState(false);
  const [weakPin, setWeakPin] = useState(false);
  const [persistentStorageGranted, setPersistentStorageGranted] = useState(false);
  const [backupReminder, setBackupReminder] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [photosUnavailable, setPhotosUnavailable] = useState(0);

  // Check persistent storage status on mount
  useEffect(() => {
    void checkStoragePersistence().then(setPersistentStorageGranted);
  }, []);

  // Screens share one page, so a new screen would open at the old scroll position.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [state.view]);

  // Held here rather than read inside Settings, which would make that component
  // impure. Lazy initialiser so the read happens once, not on every render.
  const [lastBackup, setLastBackup] = useState<string | null>(
    () => localStorage.getItem(LAST_BACKUP_KEY),
  );

  // Apply global theme classes
  useEffect(() => {
    const root = document.documentElement;
    
    // Theme
    if (state.settings.theme === 'light') {
      root.classList.add('light-mode');
    } else {
      root.classList.remove('light-mode');
    }

    // Contrast
    if (state.settings.highContrast) {
      root.classList.add('high-contrast');
    } else {
      root.classList.remove('high-contrast');
    }

    // Text Size
    if (state.settings.largeText) {
      root.classList.add('large-text');
    } else {
      root.classList.remove('large-text');
    }
  }, [state.settings]);

  // Encryption is async, so a slow save can finish after a newer one. Each run
  // claims a generation and drops its result if it has since been superseded,
  // rather than racing stale records onto disk.
  const saveGeneration = useRef(0);
  const pendingSave = useRef<Promise<void>>(Promise.resolve());
  // What is already on disk. Moving between screens re-runs the effect below,
  // and must not re-encrypt every photo or overwrite a newer copy.
  const savedRecords = useRef<Records | null>(null);

  // Persist data changes when unlocked. Writing only after everything is sealed
  // keeps people, medications and documents from diverging on a mid-save failure.
  useEffect(() => {
    if (state.view === ViewState.LOCKED || !cryptoService.isUnlocked()) return;

    const { people, medications, documents } = state;
    const saved = savedRecords.current;
    if (saved?.people === people && saved.medications === medications && saved.documents === documents) return;

    const generation = ++saveGeneration.current;
    let cancelled = false;

    pendingSave.current = (async () => {
      try {
        const sealedPeople = await sealSecure(people);
        const stored = await detachPhotos({ medications, documents });
        const sealedMeds = await sealSecure(stored.medications);
        const sealedDocs = await sealSecure(stored.documents);

        // Superseded by a newer save, or unmounted mid-encrypt. Writing now
        // would put stale ciphertext on disk under a key that may no longer
        // be the session key.
        if (cancelled || generation !== saveGeneration.current) return;

        commitAll({
          [STORAGE_KEY_PEOPLE]: sealedPeople, [STORAGE_KEY_MEDS]: sealedMeds, [STORAGE_KEY_DOCS]: sealedDocs,
        });
        photosCommitted(stored.photoIds);
        savedRecords.current = { people, medications, documents };
        setSaveFailed(false);
      } catch (e) {
        // Usually the browser's storage limit. The screen still shows the edit,
        // so the user has to be told it will not survive a lock or reload.
        console.error('Failed to save to local storage', e);
        if (!cancelled && generation === saveGeneration.current) setSaveFailed(true);
      }
    })();

    return () => { cancelled = true; };
    // `state` as a whole would re-run this on settings changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.people, state.medications, state.documents, state.view]);

  // --- LOCKING ---
  const lockNow = useCallback(() => {
    saveGeneration.current++; // drops any save still encrypting
    cryptoService.lock();
    forgetPhotos();
    savedRecords.current = null;
    setDialog(null);
    setRecovery(null);
    // If it was not confirmed, the next unlock issues another.
    setRecoveryCode(null);
    setWeakPin(false);
    setBackupReminder(null);
    setSaveFailed(false);
    setState((prev) => ({
      ...prev,
      view: ViewState.LOCKED,
      people: [],
      medications: [],
      documents: [],
      activePersonId: null,
    }));
  }, []);

  const lockAfterSaving = async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stalled = new Promise<true>((resolve) => { timer = setTimeout(() => resolve(true), SAVE_WAIT_MS); });
    const timedOut = await Promise.race([pendingSave.current, stalled]);
    clearTimeout(timer);
    // Same as a failed save: say so, and let the user decide whether to lose it.
    if (timedOut) setSaveFailed(true);
    else lockNow();
  };

  const handleLock = () => {
    if (!saveFailed) void lockAfterSaving();
    else if (window.confirm('Your latest changes are not saved. Locking will lose them. Lock anyway?')) lockNow();
  };

  // Covers every screen that can appear while the vault is open, including the
  // recovery ones. A failed save means memory holds the only copy, so do not
  // discard it unasked. Re-encrypting must not be cut off either.
  const mayBeOpen = state.view !== ViewState.LOCKED || recovery !== null || recoveryCode !== null;
  useAutoLock(mayBeOpen && !saveFailed && !rekeying, () => {
    if (cryptoService.isUnlocked()) void lockAfterSaving();
  });

  // Another tab changed the records. This tab's copy is now out of date and its
  // next save would overwrite the newer one, so make it reload them.
  useEffect(() => {
    const watched = [...RECORD_KEYS, VAULT_STORAGE_KEY];
    const onStorage = (e: StorageEvent) => {
      if (cryptoService.isUnlocked() && (e.key === null || watched.includes(e.key))) lockNow();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [lockNow]);

  const handleErase = async () => {
    const answer = window.prompt(
      'This permanently deletes every record, photo and key on this device. It cannot be undone.\n\nType ERASE to continue.',
    );
    if (answer?.trim().toUpperCase() !== 'ERASE') return;
    await pendingSave.current;
    // Before locking: once the setup screen shows, someone could start a restore
    // that this would then wipe. If it fails, what remains is ciphertext whose
    // key is erased next.
    await clearPhotos().catch((e) => console.error('Could not clear photos', e));
    lockNow();
    eraseAllData();
    window.location.reload();
  };

  // Decrypt records on unlock. Pre-encryption plaintext is read transparently
  // and sealed by the save effect that this state change triggers.
  const handleUnlock = async (pin: string, wasSetup: boolean): Promise<boolean> => {
    // Request persistent storage on unlock / setup
    void requestPersistentStorage().then(granted => setPersistentStorageGranted(granted));

    if (wasSetup) {
      // App owns setupPin because it returns the recovery code to display.
      setRecoveryCode(await cryptoService.setupPin(pin));
      return loadRecords(true);
    }
    if (needsMigration()) {
      try {
        setRecoveryCode(await migrateToV2(pin, RECORD_KEYS));
      } catch (e) {
        // Wrong PIN is by far the likeliest cause; either way migrateToV2 is
        // all-or-nothing, so storage is untouched. PinPad shows the error.
        console.error("Migration failed", e);
        cryptoService.lock();
        return false;
      }
      setWeakPin(pinProblem(pin) !== null);
      return loadRecords(true); // v1 did not store documents
    }

    if (!(await loadRecords())) return false;
    setWeakPin(pinProblem(pin) !== null);
    if (cryptoService.recoveryUnconfirmed()) {
      // The app closed while the last code was on screen, so it may be lost.
      try {
        setRecoveryCode(await cryptoService.replaceRecoveryCode());
      } catch (e) {
        console.error('Could not issue a new recovery code', e); // retried on the next unlock
      }
    }
    return true;
  };

  // Shared by the unlock path and by recovery, which also lands with an open
  // vault but a still-locked view.
  const loadRecords = async (mayLackRecords = false): Promise<boolean> => {
    // Every save writes all three lists. A missing one was lost, and showing it
    // as empty could be read as "takes no medications".
    const missing = RECORD_KEYS.filter((key) => !localStorage.getItem(key)).map((key) => RECORD_LABELS[key]);
    if (!mayLackRecords && missing.length > 0 && !window.confirm(
      `Some data is missing: ${missing.join(', ')}. This can happen if the browser removed it or a backup was incomplete. ` +
      'If you continue, the missing part will be empty. To look for a better backup first, choose Cancel.',
    )) {
      lockNow();
      return false;
    }

    let loaded: Records;
    let photosNeedMoving: boolean;

    // False when something is missing or still plaintext, so the save effect
    // writes it in encrypted form.
    const allSealed = RECORD_KEYS.every((key) => isEncrypted(localStorage.getItem(key) ?? ''));

    try {
      const people = await loadSecure<Person[]>(STORAGE_KEY_PEOPLE, []);
      const medications = await loadSecure<Medication[]>(STORAGE_KEY_MEDS, []);
      const documents = await loadSecure<Document[]>(STORAGE_KEY_DOCS, []);
      const attached = await attachPhotos({ medications, documents });
      attached.adopt();
      loaded = { people, medications: attached.medications, documents: attached.documents };
      photosNeedMoving = attached.hasInline;
      setPhotosUnavailable(attached.unavailable);
    } catch (e) {
      // Do NOT fall through to the dashboard with empty lists: the save effect
      // would immediately overwrite intact records with them. Stay locked.
      console.error("Failed to decrypt stored records", e);
      // Locking is the load-bearing part: it makes the save effect below bail,
      // so nothing overwrites the records we could not read. The return is
      // defence in depth.
      lockNow();
      alert(
        "Your data could not be decrypted and has been left untouched. " +
        "Reload and try again, or restore from a backup."
      );
      return false;
    }

    savedRecords.current = allSealed && !photosNeedMoving ? loaded : null;
    setState(prev => ({ ...prev, view: ViewState.DASHBOARD, ...loaded }));
    return true;
  };

  // The code is shown once. Dismissing it is what actually opens the app on
  // the recovery path, where the view is still locked. If auto-lock fired while
  // the code was on screen, fall through to the PIN prompt instead.
  const handleRecoveryCodeSaved = async () => {
    cryptoService.confirmRecoveryCode();
    setRecoveryCode(null);
    if (state.view === ViewState.LOCKED && cryptoService.isUnlocked()) await loadRecords();
  };

  /** Changes the PIN, the recovery code and the data key together. Throws if nothing changed. */
  const handleRekey = async (pin: string): Promise<void> => {
    await pendingSave.current;
    if (saveFailed) throw new Error('The latest changes are not saved yet.');
    const wasOpen = state.view !== ViewState.LOCKED;
    setRekeying(true);
    try {
      setRecoveryCode(await rekeyVault(pin));
      setRecovery(null);
      setWeakPin(false);
      setBackupReminder('Your old backups do not match the new PIN and key. Make a new backup.');
      // Photos have new ids, so what is in memory is out of date.
      if (wasOpen) await loadRecords(true);
    } finally {
      setRekeying(false);
    }
  };

  // --- BACKUP ---
  const openBackup = () => setDialog({ kind: 'backup' });
  const handleBackedUp = () => {
    const stampedAt = new Date().toISOString();
    try {
      localStorage.setItem(LAST_BACKUP_KEY, stampedAt);
    } catch (e) {
      console.error('Could not record the backup date', e);
    }
    setLastBackup(stampedAt);
    setBackupReminder(null);
  };

  // --- SHARING ONE PERSON'S RECORD ---
  const handleOpenShareFile = async (file: File): Promise<void> => {
    let json: unknown;
    try {
      json = JSON.parse(await file.text());
    } catch {
      alert('That file is not a Family Care Hub share file.');
      return;
    }
    // The app may have locked while the file was being read.
    if (!cryptoService.isUnlocked()) return;
    if (isSealedShare(json)) {
      setDialog({ kind: 'receive', file: json });
      return;
    }
    // Unencrypted files made before v1.4. They carry no ids, so everyone in
    // them is added as a new profile.
    if (!isShareExport(json)) {
      alert('That file is not a Family Care Hub share file.');
      return;
    }
    const { counts, ...records } = applyShareImport(json, state.people, state.medications, state.documents);
    const names = records.people.slice(state.people.length).map((p) => p.name).join(', ');
    if (!window.confirm(
      `This is an older share file with no password, so the app cannot tell whether someone changed it. Open it only if you know who sent it.\n\n` +
      `Add ${counts.people} new profile(s) (${names}), with ${counts.medications} medication(s)?`,
    )) return;
    setState(prev => ({ ...prev, ...records }));
    setBackupReminder(`Added ${counts.people} profile(s). Backup recommended.`);
  };

  const handleReceived = (records: Records, message: string) => {
    setState(prev => ({ ...prev, ...records }));
    setBackupReminder(`${message} Backup recommended.`);
    closeDialog();
  };

  const handleSelectPerson = (id: string) => {
    setState(prev => ({ ...prev, view: ViewState.PERSON_DETAIL, activePersonId: id }));
  };

  const goTo = (view: ViewState) => setState(prev => ({ ...prev, view }));

  const handleBack = () => {
    setDialog(null);
    setState(prev => ({ ...prev, view: ViewState.DASHBOARD, activePersonId: null }));
  };

  const handleUpdateSettings = (settings: SettingsState) => {
    saveSettings(settings);
    setState(prev => ({ ...prev, settings }));
  };

  // --- Record editing ---
  const activePerson = state.people.find(p => p.id === state.activePersonId);

  const handleSavePerson = (id: string | undefined, input: PersonInput) => {
    setState(prev => ({
      ...prev,
      people: id
        ? prev.people.map(p => (p.id === id ? editPerson(p, input) : p))
        : [...prev.people, { id: crypto.randomUUID(), ...input }],
    }));
    setBackupReminder(id ? 'Profile updated. Backup recommended.' : 'Profile created. Backup recommended.');
    closeDialog();
  };

  const handleDeletePerson = (person: Person) => {
    if (!window.confirm(`Delete ${person.name} and all of their medications and documents? This cannot be undone.`)) return;
    setState(prev => ({
      ...prev,
      view: ViewState.DASHBOARD,
      activePersonId: null,
      people: prev.people.filter(p => p.id !== person.id),
      medications: prev.medications.filter(m => m.personId !== person.id),
      documents: prev.documents.filter(d => d.personId !== person.id),
    }));
    closeDialog();
  };

  const handleSaveMedication = (personId: string, id: string | undefined, input: MedicationInput) => {
    setState(prev => ({
      ...prev,
      medications: id
        ? prev.medications.map(m => (m.id === id
          // A new photo replaces one that could not be loaded.
          ? editMedication(m, { ...input, labelPhotoId: input.labelPhotoData ? undefined : m.labelPhotoId })
          : m))
        : [...prev.medications, { id: crypto.randomUUID(), personId, ...input }],
    }));
    setBackupReminder(id ? 'Medication updated. Backup recommended.' : 'Medication added. Backup recommended.');
    closeDialog();
  };

  const handleDeleteMedication = (medication: Medication) => {
    if (!window.confirm(`Delete ${medication.name}? This cannot be undone.`)) return;
    setState(prev => ({ ...prev, ...removeMedication(prev, medication.id) }));
    closeDialog();
  };

  const handleSaveDocument = (personId: string, input: Omit<Document, 'id' | 'personId'>) => {
    setState(prev => ({
      ...prev,
      documents: [...prev.documents, { id: crypto.randomUUID(), personId, ...input }],
    }));
    setBackupReminder('Document added. Backup recommended.');
    closeDialog();
  };

  const handleDeleteDocument = (id: string) => {
    if (!window.confirm('Delete this document? This cannot be undone.')) return;
    setState(prev => ({ ...prev, ...removeDocument(prev, id) }));
  };

  // Back button. Dialogs add their own layers on top of these. The dashboard and
  // the PIN screen have none, so Back leaves the app from there.
  useBackLayer(handleBack, state.view === ViewState.PERSON_DETAIL);
  useBackLayer(() => goTo(ViewState.DASHBOARD), state.view === ViewState.SETTINGS || state.view === ViewState.TERMS);
  useBackLayer(() => goTo(ViewState.SETTINGS), state.view === ViewState.TERMS);

  // --- Renders ---

  // Outranks everything, including the dashboard: after setup or a migration
  // the vault is already open and the view has moved on, but the code still
  // has to be seen exactly once.
  if (recoveryCode) {
    return <RecoveryCodeModal code={recoveryCode} onConfirmed={handleRecoveryCodeSaved} />;
  }

  // Raised above the "Add" button in the bottom-right corner.
  const toasts = (
    <div className="fixed bottom-24 left-4 right-4 sm:left-auto sm:right-6 sm:max-w-md z-40 space-y-3">
      {backupReminder && !saveFailed && state.view !== ViewState.LOCKED && (
        <div role="status" className="bg-surface border border-accent/40 shadow-2xl rounded-2xl p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-mainText">{backupReminder}</p>
            <p className="text-xs text-mutedText">Save a copy with its own password</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={openBackup}
              className="px-3 py-1.5 bg-accent hover:opacity-90 text-white rounded-lg text-xs font-bold"
            >
              Backup
            </button>
            <button onClick={() => setBackupReminder(null)} className="p-1.5 text-mutedText hover:text-mainText" aria-label="Dismiss">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {weakPin && state.view !== ViewState.LOCKED && (
        <div role="status" className="bg-surface border border-amber-500/40 shadow-2xl rounded-2xl p-4 flex items-center justify-between gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
          <p className="text-sm font-semibold text-mainText">Your PIN is easy to guess. Change it in Settings.</p>
          <button onClick={() => setWeakPin(false)} className="p-1.5 text-mutedText hover:text-mainText shrink-0" aria-label="Dismiss">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {photosUnavailable > 0 && state.view !== ViewState.LOCKED && (
        <div role="status" className="bg-surface border border-amber-500/40 shadow-2xl rounded-2xl p-4 flex items-center justify-between gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
          <p className="text-sm font-semibold text-mainText">
            {photosUnavailable} photo(s) could not be loaded. Your other records are complete. Lock and unlock to try again.
          </p>
          <button onClick={() => setPhotosUnavailable(0)} className="p-1.5 text-mutedText hover:text-mainText shrink-0" aria-label="Dismiss">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );

  if (state.view === ViewState.LOCKED) {
    if (recovery) {
      return (
        <RecoverAccess
          restored={recovery === 'restored'}
          onNewPin={handleRekey}
          onCancel={() => setRecovery(null)}
          onErase={handleErase}
        />
      );
    }
    return (
      <>
        <PinPad
          onUnlock={handleUnlock}
          onForgotPin={() => setRecovery('code')}
          onRestored={() => setRecovery('restored')}
        />
        {toasts}
      </>
    );
  }

  const editingPerson = dialog?.kind === 'person' ? state.people.find(p => p.id === dialog.id) : undefined;
  const editingMedication = dialog?.kind === 'medication' ? state.medications.find(m => m.id === dialog.id) : undefined;

  return (
    <div className="min-h-dvh bg-primary text-mainText font-sans selection:bg-accent selection:text-white">
      {saveFailed && (
        <div role="alert" className="sticky top-0 z-[80] bg-red-700 text-white p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <p className="text-sm font-semibold">
            Your latest changes are NOT saved. This device may be out of storage for the app.
            Delete some photos and try again before you close or lock it.
          </p>
        </div>
      )}

      {state.view === ViewState.DASHBOARD && (
        <Dashboard
          people={state.people}
          onAddPerson={() => setDialog({ kind: 'person' })}
          onSelectPerson={handleSelectPerson}
          onOpenSettings={() => goTo(ViewState.SETTINGS)}
          onBackup={openBackup}
          onLock={handleLock}
        />
      )}

      {state.view === ViewState.PERSON_DETAIL && activePerson && (
        <PersonDetail
          person={activePerson}
          medications={state.medications.filter(m => m.personId === activePerson.id)}
          documents={state.documents.filter(d => d.personId === activePerson.id)}
          onBack={handleBack}
          onBackup={openBackup}
          onShare={() => setDialog({ kind: 'share', id: activePerson.id })}
          onEdit={() => setDialog({ kind: 'person', id: activePerson.id })}
          onAddMedication={() => setDialog({ kind: 'medication' })}
          onEditMedication={(id) => setDialog({ kind: 'medication', id })}
          onAddDocument={() => setDialog({ kind: 'document' })}
          onDeleteDocument={handleDeleteDocument}
          onViewImage={(image) => setDialog({ kind: 'image', image })}
          onShowEmergencyInfo={() => setDialog({ kind: 'emergency' })}
        />
      )}

      {state.view === ViewState.SETTINGS && (
        <Settings
          settings={state.settings}
          onUpdateSettings={handleUpdateSettings}
          onBack={() => goTo(ViewState.DASHBOARD)}
          onOpenTerms={() => goTo(ViewState.TERMS)}
          onRekey={handleRekey}
          onLock={handleLock}
          onErase={handleErase}
          lastBackup={lastBackup}
          onShareRecord={() => setDialog({ kind: 'share' })}
          onOpenShareFile={(file) => void handleOpenShareFile(file)}
          persistentStorageGranted={persistentStorageGranted}
        />
      )}

      {state.view === ViewState.TERMS && <Terms onBack={() => goTo(ViewState.SETTINGS)} />}

      {dialog?.kind === 'person' && (
        <PersonForm
          person={editingPerson}
          theme={state.settings.theme}
          onSave={(input) => handleSavePerson(editingPerson?.id, input)}
          onDelete={() => editingPerson && handleDeletePerson(editingPerson)}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'medication' && activePerson && (
        <MedicationForm
          medication={editingMedication}
          onSave={(input) => handleSaveMedication(activePerson.id, editingMedication?.id, input)}
          onDelete={() => editingMedication && handleDeleteMedication(editingMedication)}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'document' && activePerson && (
        <DocumentForm onSave={(input) => handleSaveDocument(activePerson.id, input)} onClose={closeDialog} />
      )}
      {dialog?.kind === 'emergency' && activePerson && (
        <EmergencyInfo person={activePerson} medications={state.medications} onClose={closeDialog} />
      )}
      {dialog?.kind === 'image' && <ImageViewer image={dialog.image} onClose={closeDialog} />}

      {dialog?.kind === 'backup' && (
        <BackupModal
          waitForSave={() => pendingSave.current}
          unsaved={saveFailed}
          peopleNames={state.people.map(p => p.name)}
          onSaved={handleBackedUp}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'share' && <ShareRecord records={state} personId={dialog.id} onClose={closeDialog} />}
      {dialog?.kind === 'receive' && (
        <ReceiveRecord file={dialog.file} records={state} onSave={handleReceived} onClose={closeDialog} />
      )}

      {rekeying && <RekeyNotice />}
      {toasts}
    </div>
  );
};

export default App;
