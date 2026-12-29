import React, { useEffect } from 'react';
import { Cloud, CloudOff, Loader2, RefreshCw, UserPlus } from 'lucide-react';
import { drive } from '../services/sync/googleDrive';
import type { DriveSync } from '../useDriveSync';

interface SyncSettingsProps {
  sync: DriveSync;
  onInvite: () => void;
}

const buttonClass =
  'flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-lg border border-borderColor text-mainText hover:bg-surface-hover transition-colors disabled:opacity-60';

export const SyncSettings: React.FC<SyncSettingsProps> = ({ sync, onInvite }) => {
  // Loaded ahead of the tap: browsers block a sign-in window that opens late.
  useEffect(() => drive.preload(), []);
  const { linked, connected, busy, error, lastSynced } = sync;
  const spinner = <Loader2 className="w-4 h-4 animate-spin" />;

  return (
    <div className="bg-surface rounded-2xl p-6 shadow-sm border border-borderColor">
      <h2 className="text-lg font-bold text-mainText mb-3 flex items-center gap-2">
        {linked && connected ? <Cloud className="w-5 h-5 text-emerald-500" /> : <CloudOff className="w-5 h-5 text-mutedText" />}
        Sync with Other Caregivers
      </h2>
      <p className="text-sm text-mainText/80 leading-relaxed mb-4">
        Keeps records the same on every caregiver's device, through a folder in your Google Drive.
        Records are encrypted before they leave this device. Google can see the files and who has
        access, but cannot read what is in them.
      </p>

      {error && <p role="alert" className="text-sm text-danger mb-3">{error}</p>}

      {!linked && (
        <button onClick={() => void sync.connect()} disabled={busy} className={buttonClass}>
          {busy ? spinner : <Cloud className="w-4 h-4" />} Connect Google Drive
        </button>
      )}

      {linked && (
        <>
          <p role="status" className="text-sm text-mutedText mb-3">
            {!connected
              ? 'Paused. Google asks you to reconnect after the app reloads, and about once an hour.'
              : busy
                ? 'Syncing…'
                : lastSynced
                  ? `Last synced: ${new Date(lastSynced).toLocaleTimeString()}`
                  : 'Waiting for the first sync.'}
          </p>
          <div className="flex flex-wrap gap-2">
            {connected ? (
              <>
                <button onClick={sync.syncNow} disabled={busy} className={buttonClass}>
                  {busy ? spinner : <RefreshCw className="w-4 h-4" />} Sync Now
                </button>
                <button onClick={onInvite} disabled={busy || !lastSynced} className={buttonClass}>
                  <UserPlus className="w-4 h-4" /> Invite a Caregiver
                </button>
              </>
            ) : (
              <button onClick={() => void sync.connect()} disabled={busy} className={buttonClass}>
                {busy ? spinner : <Cloud className="w-4 h-4" />} Reconnect
              </button>
            )}
            <button
              onClick={() => {
                if (window.confirm('Stop syncing on this device? Records stay here and in Google Drive, but changes will no longer be shared.')) {
                  sync.disconnect();
                }
              }}
              className={buttonClass}
            >
              <CloudOff className="w-4 h-4" /> Stop Syncing
            </button>
          </div>
        </>
      )}
    </div>
  );
};
