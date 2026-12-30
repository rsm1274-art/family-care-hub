// Slows guessing on the PIN screen and refuses the PINs people try first. This
// does not protect a copied file; backups have their own password for that.

const COMMON = new Set(['112233', '123321', '159753', '147258', '258369', '147852', '789456', '456789', '696969', '102030', '131313']);

/** Returns what is wrong with a new PIN, or null if acceptable. */
export const pinProblem = (pin: string): string | null => {
  if (!/^\d{6}$/.test(pin)) return 'Enter exactly 6 digits.';
  const digits = [...pin].map(Number);
  const steps = digits.slice(1).map((digit, i) => (digit - digits[i] + 10) % 10);
  const inSequence = steps.every((step) => step === steps[0]) && [0, 1, 9].includes(steps[0]);
  const repeats = pin === pin.slice(0, 2).repeat(3) || pin === pin.slice(0, 3).repeat(2);
  return inSequence || repeats || COMMON.has(pin) ? 'That PIN is too easy to guess. Choose another.' : null;
};

const KEY = 'fch_pin_attempts';
const FREE_ATTEMPTS = 5;
const FIRST_WAIT_MS = 30_000;
const MAX_WAIT_MS = 15 * 60_000;

type Attempts = { count: number; until: number };

const read = (): Attempts => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '');
    if (Number.isInteger(saved.count) && Number.isFinite(saved.until)) return saved;
  } catch {
    // Absent or damaged: start over.
  }
  return { count: 0, until: 0 };
};

/** Milliseconds until another PIN may be tried. */
export const pinWait = (): number =>
  // Capped in case the phone's clock has since been set back.
  Math.min(MAX_WAIT_MS, Math.max(0, read().until - Date.now()));

/**
 * Call before checking a PIN, then clearPinAttempts if it was right. Counting
 * first means closing the app mid-check does not earn a free guess.
 */
export const countPinAttempt = (): void => {
  const count = read().count + 1;
  const wait = count < FREE_ATTEMPTS ? 0 : Math.min(MAX_WAIT_MS, FIRST_WAIT_MS * 2 ** (count - FREE_ATTEMPTS));
  try {
    localStorage.setItem(KEY, JSON.stringify({ count, until: Date.now() + wait }));
  } catch {
    // Storage is full. Never keep the owner out over this.
  }
};

export const clearPinAttempts = (): void => localStorage.removeItem(KEY);

export const describeWait = (ms: number): string => {
  const seconds = Math.ceil(ms / 1000);
  return `Too many wrong PINs. Try again in ${seconds > 90 ? `${Math.ceil(seconds / 60)} minutes` : `${seconds} seconds`}.`;
};
