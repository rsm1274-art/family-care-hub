import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ViewState } from './types';
import type { AppState, Person, Medication, Document, SettingsState } from './types';
import { PinPad } from './components/PinPad';
import { Dashboard } from './components/Dashboard';
import { PersonDetail } from './components/PersonDetail';
import { PersonForm, type PersonInput } from './components/PersonForm';
import { MedicationForm, type MedicationInput } from './components/MedicationForm';
import { DocumentForm } from './components/DocumentForm';
import { EmergencyInfo } from './components/EmergencyInfo';
import { ImageViewer } from './components/ImageViewer';
import { Modal } from './components/Modal';
import { Settings } from './components/Settings';
import { Terms } from './components/Terms';
import { AlertTriangle, X, Download, CloudOff } from 'lucide-react';
import { cryptoService } from './services/cryptoService';
import { isEncrypted, loadSecure, sealSecure, commitSealed, checkStoragePersistence, requestPersistentStorage } from './services/secureStorage';
import { needsMigration, migrateToV2 } from './services/migrateVault';
import { RecoveryCodeModal } from './components/RecoveryCodeModal';
import { RecoverAccess } from './components/RecoverAccess';
import { buildShareExport, applyShareImport, isShareExport, downloadOrShareFile } from './services/shareExport';
import { buildBackup } from './services/backup';
import { clearPhotos } from './services/photoStore';
import { attachPhotos, detachPhotos, forgetPhotos, photosCommitted, referencedPhotoIds } from './services/recordPhotos';
import { loadSettings, saveSettings } from './services/settingsStorage';
import {
  eraseAllData, LAST_BACKUP_KEY, RECORD_KEYS, STORAGE_KEY_DOCS, STORAGE_KEY_MEDS, STORAGE_KEY_PEOPLE,
} from './services/storageKeys';
import { VAULT_STORAGE_KEY } from './services/vaultTypes';
import { absorb, toRecords, type Conflict, type StoredRecords } from './services/sync/replica';
import { loadSyncState, readLink, SYNC_STATE_KEY, type SyncState } from './services/sync/syncEngine';
import { syncAvailable } from './services/sync/config';
import { useDriveSync, type SyncRoundHost } from './useDriveSync';
import { JoinVaultModal } from './components/JoinVaultModal';
import { InviteCodeModal } from './components/InviteCodeModal';
import { SyncReview } from './components/SyncReview';
import { useAutoLock } from './useAutoLock';
import { useBackLayer } from './useBackLayer';

type Records = Pick<AppState, 'people' | 'medications' | 'documents'>;

/** The one dialog open over the profile pages, if any. */
type Dialog =
  | { kind: 'person'; id?: string }
  | { kind: 'medication'; id?: string }
  | { kind: 'document' }
  | { kind: 'emergency' }
  | { kind: 'image'; image: string };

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
  const [showRecovery, setShowRecovery] = useState(false);
  const [persistentStorageGranted, setPersistentStorageGranted] = useState(false);
  const [backupReminder, setBackupReminder] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [photosUnavailable, setPhotosUnavailable] = useState(0);
  const [showJoinVault, setShowJoinVault] = useState(false);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [showSharePicker, setShowSharePicker] = useState(false);
  // Counts saves, so a sync can follow each one.
  const [saveCount, setSaveCount] = useState(0);
  const [syncNotes, setSyncNotes] = useState<Pick<SyncState, 'conflicts' | 'revived'>>({ conflicts: [], revived: [] });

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

  // Edit history for merging with other caregivers. Null unless sync is on.
  const syncState = useRef<SyncState | null>(null);
  // Raised when notes are dismissed, so a sync already running cannot restore them.
  const notesGeneration = useRef(0);
  const applySyncState = (next: SyncState | null) => {
    syncState.current = next;
    setSyncNotes({ conflicts: next?.conflicts ?? [], revived: next?.revived ?? [] });
  };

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
        // Stamps the edit now, so an offline change keeps its real time.
        const nextSync = syncState.current && {
          ...syncState.current,
          replica: absorb(syncState.current.replica, {
            people, medications: stored.medications, documents: stored.documents,
          }),
        };
        const sealedSync = nextSync && (await sealSecure(nextSync));

        // Superseded by a newer save, or unmounted mid-encrypt. Writing now
        // would put stale ciphertext on disk under a key that may no longer
        // be the session key.
        if (cancelled || generation !== saveGeneration.current) return;

        commitSealed(STORAGE_KEY_PEOPLE, sealedPeople);
        commitSealed(STORAGE_KEY_MEDS, sealedMeds);
        commitSealed(STORAGE_KEY_DOCS, sealedDocs);
        if (nextSync && sealedSync) {
          commitSealed(SYNC_STATE_KEY, sealedSync);
          // Notes may have been dismissed while this was encrypting.
          syncState.current = { ...nextSync, conflicts: syncState.current?.conflicts ?? [], revived: syncState.current?.revived ?? [] };
        }
        photosCommitted(stored.photoIds);
        savedRecords.current = { people, medications, documents };
        setSaveFailed(false);
        setSaveCount((count) => count + 1);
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
    syncState.current = null;
    setSyncNotes({ conflicts: [], revived: [] });
    setDialog(null);
    setShowSharePicker(false);
    setBackupReminder(null);
    setSaveFailed(false);
    setInviteCode(null);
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
    await pendingSave.current;
    lockNow();
  };

  const handleLock = () => {
    if (saveFailed && !window.confirm('Your latest changes are not saved. Locking will lose them. Lock anyway?')) return;
    void lockAfterSaving();
  };

  // A failed save means memory holds the only copy, so do not discard it unasked.
  useAutoLock(state.view !== ViewState.LOCKED && !saveFailed, () => void lockAfterSaving());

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
    } else if (needsMigration()) {
      try {
        setRecoveryCode(await migrateToV2(pin, RECORD_KEYS));
      } catch (e) {
        // Wrong PIN is by far the likeliest cause; either way migrateToV2 is
        // all-or-nothing, so storage is untouched. PinPad shows the error.
        console.error("Migration failed", e);
        cryptoService.lock();
        return false;
      }
    }

    return loadRecords();
  };

  // Shared by the unlock path and by recovery, which also lands with an open
  // vault but a still-locked view.
  const loadRecords = async (): Promise<boolean> => {
    let loaded: Records;
    let photosNeedMoving: boolean;

    // False when something is missing or still plaintext, so the save effect
    // writes it in encrypted form.
    const allSealed = RECORD_KEYS.every((key) => isEncrypted(localStorage.getItem(key) ?? ''));

    try {
      const people = await loadSecure<Person[]>(STORAGE_KEY_PEOPLE, []);
      const medications = await loadSecure<Medication[]>(STORAGE_KEY_MEDS, []);
      const documents = await loadSecure<Document[]>(STORAGE_KEY_DOCS, []);
      const link = readLink();
      applySyncState(link && (await loadSyncState(link, { people, medications, documents })));
      const attached = await attachPhotos({ medications, documents });
      attached.adopt();
      loaded = { people, medications: attached.medications, documents: attached.documents };
      photosNeedMoving = attached.hasInline;
      setPhotosUnavailable(attached.unavailable);
    } catch (e) {
      // Do NOT fall through to the dashboard with empty lists: the save effect
      // would immediately overwrite intact records with them. Stay locked.
      console.error("Failed to decrypt stored records", e);
      // lock() is the load-bearing part: it makes the save effect below bail,
      // so nothing overwrites the records we could not read. The return is
      // defence in depth.
      cryptoService.lock();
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
    setRecoveryCode(null);
    if (state.view === ViewState.LOCKED && cryptoService.isUnlocked()) await loadRecords();
  };

  // --- GLOBAL BACKUP FUNCTION ---
  const handleBackup = async () => {
    await pendingSave.current;
    // The backup is a copy of what is on disk, which is missing the failed edit.
    if (saveFailed && !window.confirm('Your latest changes are not saved, so this backup will not include them. Continue?')) return;
    const { backup, missingPhotos } = await buildBackup(referencedPhotoIds());
    if (missingPhotos > 0 && !window.confirm(`${missingPhotos} photo(s) could not be read and will not be in this backup. Continue?`)) return;
    const date = new Date().toISOString().slice(0, 10);
    const outcome = await downloadOrShareFile(
      `FamilyCare_Backup_${date}.json`,
      JSON.stringify(backup, null, 2),
      'application/json',
      'Family Care Hub Encrypted Backup'
    );
    // Closing the share sheet saves nothing, so it must not count as a backup.
    if (outcome === 'dismissed') return;

    const stampedAt = new Date().toISOString();
    try {
      localStorage.setItem(LAST_BACKUP_KEY, stampedAt);
    } catch (e) {
      console.error('Could not record the backup date', e);
    }
    setLastBackup(stampedAt);
    setBackupReminder(null);

    if (outcome === 'downloaded') {
      alert("Backup saved to your Downloads folder.");
    }
  };

  // --- SHAREABLE EXPORT (unlocked, portable to another device/app) ---
  // Unlike handleBackup above, this file is NOT sealed by this device's
  // vault -- it's plain JSON so a sibling's phone can
  // open it without knowing this device's PIN.
  const [shareSelection, setShareSelection] = useState<Set<string>>(new Set());
  const [sharing, setSharing] = useState(false);
  const [importingShare, setImportingShare] = useState(false);

  const openSharePicker = () => {
    setShareSelection(new Set(state.people.map(p => p.id)));
    setShowSharePicker(true);
  };

  const toggleSharePerson = (id: string) => {
    setShareSelection(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const handleShareExport = async () => {
    if (sharing || shareSelection.size === 0) return;
    setSharing(true);
    try {
      const share = buildShareExport(state.people, state.medications, state.documents, Array.from(shareSelection));
      const dataStr = JSON.stringify(share, null, 2);
      const date = new Date().toISOString().slice(0, 10);
      const filename = `FamilyCare_Share_${date}.json`;

      const outcome = await downloadOrShareFile(
        filename,
        dataStr,
        'application/json',
        'Family Care Hub Shared Records'
      );

      setShowSharePicker(false);
      if (outcome === 'downloaded') {
        alert("Share file saved to your Downloads folder! Anyone with the app can import it -- no PIN needed.");
      }
    } finally {
      setSharing(false);
    }
  };

  const handleImportShare = async (file: File): Promise<void> => {
    setImportingShare(true);
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      if (!isShareExport(json)) {
        alert('That file is not a Family Care Hub share file.');
        return;
      }
      const result = applyShareImport(json, state.people, state.medications, state.documents);
      setState(prev => ({
        ...prev,
        people: result.people,
        medications: result.medications,
        documents: result.documents,
      }));
      setBackupReminder(`Imported ${result.counts.people} people. Backup recommended.`);
      alert(`Imported ${result.counts.people} people, ${result.counts.medications} medications, and ${result.counts.documents} documents.`);
    } catch (e) {
      if (e instanceof SyntaxError) {
        alert('That file is not a valid backup file.');
      } else {
        console.error('Share import failed', e);
        alert('Import failed.');
      }
    } finally {
      setImportingShare(false);
    }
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

  // --- SYNC (through the caregivers' own Google Drive; no server of ours) ---
  const loadStoredRecords = async (): Promise<StoredRecords> => ({
    people: await loadSecure<Person[]>(STORAGE_KEY_PEOPLE, []),
    medications: await loadSecure<Medication[]>(STORAGE_KEY_MEDS, []),
    documents: await loadSecure<Document[]>(STORAGE_KEY_DOCS, []),
  });

  const beginSyncRound = async (): Promise<SyncRoundHost | null> => {
    await pendingSave.current;
    const started = syncState.current;
    // After a failed save the disk is behind the screen. Do not spread that.
    if (!started || saveFailed || !cryptoService.isUnlocked()) return null;
    const generation = saveGeneration.current;
    const notes = notesGeneration.current;
    // Normally a no-op: each save already recorded its changes.
    const replica = absorb(started.replica, await loadStoredRecords());

    const commit = async (next: SyncState, recordsChanged: boolean): Promise<boolean> => {
      const sealedSync = await sealSecure(next);
      const stale = () =>
        generation !== saveGeneration.current || notes !== notesGeneration.current || !cryptoService.isUnlocked();

      if (!recordsChanged) {
        if (stale()) return false;
        commitSealed(SYNC_STATE_KEY, sealedSync);
        applySyncState(next);
        return true;
      }

      const records = toRecords(next.replica.items);
      const sealed = {
        [STORAGE_KEY_PEOPLE]: await sealSecure(records.people),
        [STORAGE_KEY_MEDS]: await sealSecure(records.medications),
        [STORAGE_KEY_DOCS]: await sealSecure(records.documents),
      };
      const attached = await attachPhotos(records);
      // From here on nothing is awaited, so no edit can land in between. An open
      // form still holds the old values and would write them back when saved.
      if (stale() || formOpen.current) return false;
      for (const [key, value] of Object.entries(sealed)) commitSealed(key, value);
      commitSealed(SYNC_STATE_KEY, sealedSync);
      attached.adopt();
      const loaded = { people: records.people, medications: attached.medications, documents: attached.documents };
      savedRecords.current = loaded;
      setPhotosUnavailable(attached.unavailable);
      applySyncState(next);
      setState(prev => {
        const personGone = prev.view === ViewState.PERSON_DETAIL && !loaded.people.some(p => p.id === prev.activePersonId);
        return { ...prev, ...loaded, ...(personGone && { view: ViewState.DASHBOARD, activePersonId: null }) };
      });
      return true;
    };
    return { state: { ...started, replica }, commit };
  };

  const handleLinked = async () => {
    await pendingSave.current;
    const link = readLink();
    if (!link) return;
    applySyncState(await loadSyncState(link, await loadStoredRecords()));
  };

  const formIsOpen = dialog !== null;
  const formOpen = useRef(false);
  useEffect(() => {
    formOpen.current = formIsOpen;
  }, [formIsOpen]);

  const sync = useDriveSync({
    unlocked: state.view !== ViewState.LOCKED,
    dialogOpen: formIsOpen,
    saveCount,
    beginRound: beginSyncRound,
    onLinked: handleLinked,
    onUnlinked: () => applySyncState(null),
  });

  // Removes notes the user has dealt with, keeping any others. The in-memory part
  // is synchronous, so an edit made right after this saves the shorter list.
  const keepSyncNotes = async (conflicts: Conflict[], revived: string[]) => {
    if (!syncState.current) return;
    notesGeneration.current++;
    applySyncState({ ...syncState.current, conflicts, revived });
    try {
      await pendingSave.current;
      const latest: SyncState | null = syncState.current;
      const sealed = await sealSecure(latest);
      if (latest && syncState.current === latest) commitSealed(SYNC_STATE_KEY, sealed);
    } catch (e) {
      console.error('Could not save sync notes', e);
    }
  };

  const handleUseOther = (conflict: Conflict) => {
    void keepSyncNotes(syncNotes.conflicts.filter(c => c !== conflict), syncNotes.revived);
    const change = <T extends { id: string }>(records: T[]): T[] =>
      records.map(r => (r.id === conflict.id ? { ...r, [conflict.field]: conflict.other } : r));
    setState(prev => ({ ...prev, [conflict.collection]: change<{ id: string }>(prev[conflict.collection]) }));
  };

  const handleInviteCaregiver = async () => {
    const code = await sync.createInvite();
    if (code) setInviteCode(code);
  };

  const handleJoinVault = async (code: string, pin: string): Promise<string | null> => {
    const result = await sync.join(code, pin);
    if ('error' in result) return result.error;
    setShowJoinVault(false);
    setRecoveryCode(result.recoveryCode);
    return null;
  };

  // --- Record editing ---
  const activePerson = state.people.find(p => p.id === state.activePersonId);

  const handleSavePerson = (id: string | undefined, input: PersonInput) => {
    setState(prev => ({
      ...prev,
      people: id
        ? prev.people.map(p => (p.id === id ? { ...p, ...input } : p))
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
          ? { ...m, ...input, labelPhotoId: input.labelPhotoData ? undefined : m.labelPhotoId }
          : m))
        : [...prev.medications, { id: crypto.randomUUID(), personId, ...input }],
    }));
    setBackupReminder(id ? 'Medication updated. Backup recommended.' : 'Medication added. Backup recommended.');
    closeDialog();
  };

  const handleDeleteMedication = (medication: Medication) => {
    if (!window.confirm(`Delete ${medication.name}? This cannot be undone.`)) return;
    setState(prev => ({ ...prev, medications: prev.medications.filter(m => m.id !== medication.id) }));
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
    setState(prev => ({ ...prev, documents: prev.documents.filter(d => d.id !== id) }));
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

  if (inviteCode) {
    return <InviteCodeModal code={inviteCode} onClose={() => setInviteCode(null)} />;
  }

  // Raised above the "Add" button in the bottom-right corner.
  const toasts = (
    <div className="fixed bottom-24 left-4 right-4 sm:left-auto sm:right-6 sm:max-w-md z-40 space-y-3">
      {backupReminder && !saveFailed && state.view !== ViewState.LOCKED && (
        <div role="status" className="bg-surface border border-accent/40 shadow-2xl rounded-2xl p-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-mainText">{backupReminder}</p>
            <p className="text-xs text-mutedText">Save an encrypted copy in 1 tap</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => void handleBackup()}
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

      {sync.linked && state.view !== ViewState.LOCKED && state.view !== ViewState.SETTINGS && (!sync.connected || sync.error) && (
        <div role="status" className="bg-surface border border-amber-500/40 shadow-2xl rounded-2xl p-4 flex items-center justify-between gap-3">
          <CloudOff className="w-5 h-5 text-amber-500 shrink-0" />
          <p className="flex-1 text-sm font-semibold text-mainText">
            {sync.connected ? sync.error : 'Sync is paused. Reconnect to share changes.'}
          </p>
          <button
            onClick={() => (sync.connected ? sync.syncNow() : void sync.connect())}
            disabled={sync.busy}
            className="px-3 py-1.5 bg-accent text-white rounded-lg text-xs font-bold shrink-0 disabled:opacity-60"
          >
            {sync.connected ? 'Retry' : 'Reconnect'}
          </button>
        </div>
      )}
    </div>
  );

  if (state.view === ViewState.LOCKED) {
    if (showRecovery) {
      return (
        <RecoverAccess
          onRecovered={(code) => { setShowRecovery(false); setRecoveryCode(code); }}
          onCancel={() => setShowRecovery(false)}
          onErase={handleErase}
        />
      );
    }
    return (
      <>
        <PinPad
          onUnlock={handleUnlock}
          onForgotPin={() => setShowRecovery(true)}
          onJoinVault={() => setShowJoinVault(true)}
          cloudSyncAvailable={syncAvailable}
        />
        {showJoinVault && (
          <JoinVaultModal
            busy={sync.busy}
            onChooseFiles={sync.chooseFiles}
            onJoin={handleJoinVault}
            onCancel={() => setShowJoinVault(false)}
          />
        )}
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
          onBackup={() => void handleBackup()}
          onLock={handleLock}
        />
      )}

      {state.view === ViewState.PERSON_DETAIL && activePerson && (
        <PersonDetail
          person={activePerson}
          medications={state.medications.filter(m => m.personId === activePerson.id)}
          documents={state.documents.filter(d => d.personId === activePerson.id)}
          onBack={handleBack}
          onBackup={() => void handleBackup()}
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
          onNewRecoveryCode={setRecoveryCode}
          onLock={handleLock}
          onErase={handleErase}
          lastBackup={lastBackup}
          onOpenSharePicker={openSharePicker}
          onImportShare={handleImportShare}
          importingShare={importingShare}
          persistentStorageGranted={persistentStorageGranted}
          sync={syncAvailable ? sync : null}
          onInviteCaregiver={() => void handleInviteCaregiver()}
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

      {!dialog && !showSharePicker && syncNotes.conflicts.length + syncNotes.revived.length > 0 && (
        <SyncReview
          conflicts={syncNotes.conflicts}
          revived={syncNotes.revived}
          records={state}
          onUseOther={handleUseOther}
          onDone={() => void keepSyncNotes([], [])}
        />
      )}

      {showSharePicker && (
        <Modal title="Share Records" onClose={() => setShowSharePicker(false)}>
            <p className="text-sm text-mutedText mb-4">
              Choose who to include. This file is <strong>not locked to your PIN</strong> --
              anyone with the app can open it. Only the selected people's medications and
              documents go in the file.
            </p>
            <div className="space-y-2 max-h-64 overflow-y-auto mb-5">
              {state.people.map(p => (
                <label
                  key={p.id}
                  className="flex items-center gap-3 p-3 rounded-lg border border-borderColor hover:bg-surface-hover cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={shareSelection.has(p.id)}
                    onChange={() => toggleSharePerson(p.id)}
                    className="w-4 h-4 accent-accent"
                  />
                  <span className="text-mainText">{p.name}</span>
                </label>
              ))}
            </div>
            <button
              onClick={handleShareExport}
              disabled={sharing || shareSelection.size === 0}
              className="w-full bg-accent text-white font-bold py-3 rounded-lg hover:opacity-90 transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              {sharing ? 'Preparing…' : `Share (${shareSelection.size} of ${state.people.length})`}
            </button>
        </Modal>
      )}

      {toasts}
    </div>
  );
};

export default App;
