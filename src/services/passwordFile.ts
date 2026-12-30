import { fromBase64, toBase64 } from './base64';
import { deriveKek } from './vault';
import { PBKDF2_ITERATIONS } from './vaultTypes';

// A file encrypted with a password the user chooses. Share files and backups
// both use it. It has no link to the PIN or to this device's vault key.

/** The message can be shown as is. */
export class PasswordFileError extends Error {}

export type SealedFile = {
  format: string;
  version: number;
  salt: string;
  iterations: number;
  iv: string;
  data: string;
};

export const MIN_PASSWORD_LENGTH = 12;

/** Different keyboards can encode the same accented letter differently. */
const normalizePassword = (password: string): string => password.normalize('NFKC').trim();

const COMMON = /password|passw0rd|qwerty|letmein|iloveyou|welcome|abcdef|familycare|carehub/g;

/**
 * Whoever gets the file can guess at it offline for as long as they like, so
 * the obvious guesses are refused. Returns what to fix, or null if acceptable.
 */
export const passwordProblem = (password: string, peopleNames: string[]): string | null => {
  const value = normalizePassword(password);
  if (value.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters. Three or four unrelated words work well.`;
  if (/^[\d\s\-/.()+]+$/.test(value)) return 'Use words or letters, not only numbers.';
  if (new Set(value.toLowerCase()).size < 6) return 'That password repeats too few characters.';
  const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const whole = plain(value);
  const tooLittleLeft = (rest: string) => rest !== whole && rest.replace(/\d/g, '').length < 6;
  if (tooLittleLeft(whole.replace(COMMON, ''))) return 'That password is too easy to guess. Use unrelated words.';
  const names = peopleNames.flatMap((name) => name.split(/\s+/)).map(plain).filter((part) => part.length >= 3);
  if (tooLittleLeft(names.reduce((left, name) => left.replaceAll(name, ''), whole))) {
    return "Do not build the password from a person's name.";
  }
  return null;
};

// Authenticated along with the data, so the header cannot be altered.
const header = (format: string, version: number) => new TextEncoder().encode(`${format}/${version}`);

export const sealFile = async (format: string, version: number, content: unknown, password: string): Promise<string> => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKek(normalizePassword(password), salt, PBKDF2_ITERATIONS);
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: header(format, version) }, key, new TextEncoder().encode(JSON.stringify(content)),
  );
  const file: SealedFile = {
    format, version, salt: toBase64(salt), iterations: PBKDF2_ITERATIONS,
    iv: toBase64(iv), data: toBase64(new Uint8Array(data)),
  };
  return JSON.stringify(file);
};

export const isSealedFile = (json: unknown, format: string): json is SealedFile =>
  !!json && typeof json === 'object' && (json as SealedFile).format === format;

/** Returns the decrypted JSON text. Throws PasswordFileError otherwise. */
export const openFile = async (file: SealedFile, version: number, password: string): Promise<string> => {
  if (file.version !== version) {
    throw new PasswordFileError('This file is from a newer version of the app. Reload to update, then try again.');
  }
  const { format, salt, iv, data, iterations } = file;
  if (
    typeof salt !== 'string' || typeof iv !== 'string' || typeof data !== 'string' ||
    // Bounded so a doctored file cannot freeze the app.
    !Number.isInteger(iterations) || iterations < PBKDF2_ITERATIONS || iterations > 5_000_000
  ) {
    throw new PasswordFileError('That file is damaged.');
  }
  try {
    const key = await deriveKek(normalizePassword(password), fromBase64(salt), iterations);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(iv), additionalData: header(format, version) }, key, fromBase64(data),
    );
    return new TextDecoder().decode(plain);
  } catch {
    throw new PasswordFileError('That password did not open the file. Check it and try again. Capital letters matter.');
  }
};
