import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clearPinAttempts, countPinAttempt, pinProblem, pinWait } from './pinRules';

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => { vi.useRealTimers(); });

it.each(['000000', '123456', '654321', '567890', '121212', '123123', '112233', '12345', 'abcdef'])('refuses %s', (pin) => {
  expect(pinProblem(pin)).not.toBeNull();
});
it.each(['835162', '100200', '246801'])('accepts %s', (pin) => {
  expect(pinProblem(pin)).toBeNull();
});

it('allows a few mistakes, then waits longer each time, up to a limit', () => {
  for (let i = 0; i < 4; i++) countPinAttempt();
  expect(pinWait()).toBe(0);
  countPinAttempt();
  expect(pinWait()).toBe(30_000);
  vi.advanceTimersByTime(30_000);
  expect(pinWait()).toBe(0);
  countPinAttempt();
  expect(pinWait()).toBe(60_000);
  for (let i = 0; i < 50; i++) countPinAttempt();
  expect(pinWait()).toBe(15 * 60_000);
  clearPinAttempts();
  expect(pinWait()).toBe(0);
});
