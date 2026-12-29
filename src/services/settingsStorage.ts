import type { SettingsState } from '../types';
import { SETTINGS_KEY } from './storageKeys';

const DEFAULTS: SettingsState = { theme: 'dark', highContrast: false, largeText: false };

/** Display settings are not sensitive, so they are stored unencrypted. */
export const loadSettings = (): SettingsState => {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null');
    return {
      theme: saved?.theme === 'light' ? 'light' : DEFAULTS.theme,
      highContrast: saved?.highContrast === true,
      largeText: saved?.largeText === true,
    };
  } catch {
    return DEFAULTS;
  }
};

export const saveSettings = (settings: SettingsState): void => {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch (e) {
    console.error('Failed to save settings', e);
  }
};
