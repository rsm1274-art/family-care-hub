import React from 'react';
import type { Person } from '../types';
import { Plus, User, ChevronRight, Settings, Download, Lock } from 'lucide-react';
import { Logo } from './Logo';

interface DashboardProps {
  people: Person[];
  onAddPerson: () => void;
  onSelectPerson: (id: string) => void;
  onOpenSettings: () => void;
  onBackup: () => void;
  onLock: () => void;
}

export const Dashboard: React.FC<DashboardProps> = ({ people, onAddPerson, onSelectPerson, onOpenSettings, onBackup, onLock }) => {
  return (
    <div className="p-4 space-y-6 pb-24">
      {/* Backup.

          Colours come from the danger token rather than a fixed bg-red-100:
          the palette swaps under .light-mode, so a hardcoded pale pink left
          near-white body text sitting on near-white in dark mode. This is the
          same translucent treatment the stale-backup notice in Settings uses.

          `relative` anchors the backup button, which the app used to float over
          this box from the root element. */}
      <div className="backup-summary relative rounded-lg border border-danger/40 bg-danger/10 p-4">
        {/* Clears the button's 36px circle plus its 48px right offset, so
            longer copy wraps instead of running underneath it. */}
        <div className="pr-24">
          <h3 className="text-lg font-bold text-mainText">Backup</h3>
          {/* mainText, not mutedText: over the tinted box mutedText measured
              3.83:1 in light mode, under the 4.5:1 AA floor. Size and weight
              carry the hierarchy instead of colour. */}
          <p className="text-sm text-mainText">Download an encrypted copy of your records so nothing is lost.</p>
        </div>
        {/* top-1/2 with the -50% shift centres against the box whatever height
            the text wraps to, rather than pinning a measured offset. */}
        <button
          onClick={onBackup}
          className="absolute right-12 top-1/2 -translate-y-1/2 p-2 bg-surface/80 hover:bg-surface border border-borderColor rounded-full text-accent shadow-sm backdrop-blur-sm transition-all hover:scale-105"
          title="Download Backup"
          aria-label="Download Backup"
        >
          <Download className="w-5 h-5" />
        </button>
      </div>

      <header className="flex justify-between items-center mb-6">
        <div className="flex items-center gap-3">
          <Logo className="w-11 h-11" />
          <div>
            <h2 className="text-2xl font-bold text-mainText">Family Care Hub</h2>
            <p className="text-mutedText text-sm">Encrypted Local Storage</p>
          </div>
        </div>
        <div className="flex shrink-0">
          <button
            onClick={onLock}
            className="p-2 text-mutedText hover:text-mainText hover:bg-surface-hover rounded-full transition-colors"
            aria-label="Lock"
          >
            <Lock className="w-6 h-6" />
          </button>
          <button
            onClick={onOpenSettings}
            className="p-2 text-mutedText hover:text-mainText hover:bg-surface-hover rounded-full transition-colors"
            aria-label="Settings"
          >
            <Settings className="w-6 h-6" />
          </button>
        </div>
      </header>

      {people.length === 0 ? (
        <div className="text-center py-12 bg-surface/50 rounded-xl border border-borderColor border-dashed">
          <User className="w-12 h-12 text-mutedText mx-auto mb-3" />
          <p className="text-mutedText">No profiles found.</p>
          <button 
            onClick={onAddPerson}
            className="mt-4 text-accent font-medium hover:underline"
          >
            Add your first family member
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {people.map((person) => (
            <button
              key={person.id}
              onClick={() => onSelectPerson(person.id)}
              className="bg-surface p-4 rounded-xl border border-borderColor flex items-center justify-between hover:bg-surface-hover transition-all active:scale-95 text-left group shadow-sm"
            >
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-full bg-gradient-to-br from-blue-600 to-blue-800 flex items-center justify-center text-white font-bold text-lg shadow-inner">
                  {person.name.charAt(0)}
                </div>
                <div>
                  <h3 className="font-semibold text-mainText text-lg">{person.name}</h3>
                  <p className="text-mutedText text-sm">{person.insuranceProvider || 'No Insurance'}</p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-mutedText group-hover:text-mainText" />
            </button>
          ))}
        </div>
      )}

      <button
        onClick={onAddPerson}
        aria-label="Add family member"
        className="fixed bottom-6 right-6 w-14 h-14 bg-accent hover:opacity-90 rounded-full flex items-center justify-center shadow-lg shadow-sky-900/20 transition-transform hover:scale-105 active:scale-90"
      >
        <Plus className="w-8 h-8 text-white" />
      </button>
    </div>
  );
};