import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { cryptoService } from './services/cryptoService';
import { drive, DriveError, type SyncFiles } from './services/sync/googleDrive';
import {
  newLink, readInvite, readLink, SyncError, syncRound, unlink, writeInvite, writeLink, type SyncState,
} from './services/sync/syncEngine';

const POLL_MS = 60_000;
const AFTER_EDIT_MS = 2_000;

export type SyncRoundHost = {
  state: SyncState;
  commit: (next: SyncState, recordsChanged: boolean) => Promise<boolean>;
};

interface DriveSyncOptions {
  unlocked: boolean;
  /** A form is open. Applying remote changes under it would let it undo them. */
  dialogOpen: boolean;
  /** Changes after each successful save. */
  saveCount: number;
  /** Waits for any save in progress, then starts a round. Null if one cannot run now. */
  beginRound: () => Promise<SyncRoundHost | null>;
  /** Builds the sync state after a new link is written. */
  onLinked: () => Promise<void>;
  onUnlinked: () => void;
}

const messageFor = (error: unknown): string => {
  if (error instanceof SyncError || error instanceof DriveError) return error.message;
  return 'Sync did not finish. Your records are saved on this device.';
};

export const useDriveSync = (options: DriveSyncOptions) => {
  const { unlocked, dialogOpen, saveCount, beginRound, onLinked, onUnlinked } = options;
  const [linked, setLinked] = useState(() => readLink() !== null);
  const [connected, setConnected] = useState(() => drive.isConnected());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const running = useRef(false);
  const queued = useRef(false);
  const picked = useRef<SyncFiles | null>(null);

  const syncNow = async (): Promise<void> => {
    if (running.current) {
      queued.current = true;
      return;
    }
    if (!readLink()) return;
    if (!drive.isConnected()) {
      setConnected(false);
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      // A round stops early if the user edits during it. Try again a few times,
      // then leave it for the next save, dialog close or timer.
      for (let attempt = 0; attempt < 3; attempt++) {
        const round = await beginRound();
        const link = readLink();
        if (!round || !link) break;
        if (await syncRound(drive, link, round.state, round.commit)) {
          setError(null);
          setLastSynced(new Date().toISOString());
          break;
        }
      }
    } catch (e) {
      if (!cryptoService.isUnlocked()) return; // locked partway: nothing to report
      console.error('Sync failed', e);
      if (e instanceof DriveError && e.kind === 'signed-out') {
        setConnected(false);
      } else {
        setError(messageFor(e));
        const link = readLink();
        // Never synced and cannot: do not leave this device tied to those files.
        if (e instanceof SyncError && link && link.syncedClock === undefined && !link.dropInvite) {
          unlink();
          setLinked(false);
          onUnlinked();
        }
      }
    } finally {
      running.current = false;
      setBusy(false);
      if (queued.current) {
        queued.current = false;
        void syncNow();
      }
    }
  };

  const syncFromEffect = useEffectEvent(() => void syncNow());
  const active = unlocked && linked && connected;

  // On connecting, unlocking or closing a form; every minute; and on return to the app.
  useEffect(() => {
    if (!active || dialogOpen) return;
    const start = setTimeout(syncFromEffect, 0);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') syncFromEffect();
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') syncFromEffect();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(start);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [active, dialogOpen]);

  useEffect(() => {
    if (!active || saveCount === 0) return;
    const timer = setTimeout(syncFromEffect, AFTER_EDIT_MS);
    return () => clearTimeout(timer);
  }, [active, saveCount]);

  // Loaded ahead of the tap: browsers block a sign-in window that opens late.
  useEffect(() => {
    if (linked && unlocked) drive.preload();
  }, [linked, unlocked]);

  /** Runs a Google step, returning an error message or null. */
  const attempt = async (work: () => Promise<void>): Promise<string | null> => {
    setBusy(true);
    try {
      await work();
      setError(null);
      return null;
    } catch (e) {
      console.error('Google Drive step failed', e);
      setError(messageFor(e));
      return messageFor(e);
    } finally {
      setBusy(false);
    }
  };

  return {
    linked,
    connected,
    busy,
    error,
    lastSynced,
    clearError: () => setError(null),
    syncNow: () => void syncNow(),

    /** Signs in. The first time, also finds or creates the shared files. */
    connect: () =>
      attempt(async () => {
        await drive.connect();
        if (!readLink()) {
          writeLink(newLink((await drive.find()) ?? (await drive.create())));
          await onLinked();
          setLinked(true);
        }
        setConnected(true);
      }),

    disconnect: () => {
      drive.disconnect();
      unlink();
      setLinked(false);
      setConnected(false);
      setLastSynced(null);
      setError(null);
      onUnlinked();
    },

    /** Returns the one-time code, or null if it failed. */
    createInvite: async (): Promise<string | null> => {
      let created: string | null = null;
      await attempt(async () => {
        const link = readLink();
        if (!link) return;
        const { code, slot } = await cryptoService.createInvite();
        await writeInvite(drive, link, slot);
        created = code;
      });
      return created;
    },

    /** First step of joining. Returns an error message, or null when both files were chosen. */
    chooseFiles: async (): Promise<string | null> => {
      let cancelled = false;
      const failure = await attempt(async () => {
        await drive.connect();
        picked.current = await drive.pick();
        cancelled = picked.current === null;
        setConnected(true);
      });
      return failure ?? (cancelled ? 'No files were selected.' : null);
    },

    /** Second step. Returns this device's new recovery code. */
    join: async (code: string, pin: string): Promise<{ recoveryCode: string } | { error: string }> => {
      const files = picked.current;
      if (!files) return { error: 'Choose the shared files first.' };
      try {
        const invite = await readInvite(drive, files);
        if (!invite) return { error: 'There is no open invite. Ask the other caregiver to create a new one.' };
        let recoveryCode: string;
        try {
          recoveryCode = await cryptoService.joinWithInvite(invite, code, pin);
        } catch {
          return { error: 'That invite code did not match. Check it and try again.' };
        }
        writeLink({ ...newLink(files), dropInvite: true });
        setLinked(true);
        return { recoveryCode };
      } catch (e) {
        console.error('Join failed', e);
        return { error: messageFor(e) };
      }
    },
  };
};

export type DriveSync = ReturnType<typeof useDriveSync>;
