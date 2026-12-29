import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { AUTO_LOCK_MS, useAutoLock } from './useAutoLock';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('fires once after the idle period', () => {
  const onIdle = vi.fn();
  renderHook(() => useAutoLock(true, onIdle));
  vi.advanceTimersByTime(AUTO_LOCK_MS - 1000);
  expect(onIdle).not.toHaveBeenCalled();
  vi.advanceTimersByTime(60_000);
  expect(onIdle).toHaveBeenCalledTimes(1);
});

it('input resets the clock', () => {
  const onIdle = vi.fn();
  renderHook(() => useAutoLock(true, onIdle));
  vi.advanceTimersByTime(AUTO_LOCK_MS - 20_000);
  window.dispatchEvent(new Event('pointerdown'));
  vi.advanceTimersByTime(AUTO_LOCK_MS - 20_000);
  expect(onIdle).not.toHaveBeenCalled();
});

it('locks on the first tap after the phone slept with timers paused', () => {
  const onIdle = vi.fn();
  renderHook(() => useAutoLock(true, onIdle));
  vi.setSystemTime(Date.now() + AUTO_LOCK_MS + 1); // clock moves, timers do not
  window.dispatchEvent(new Event('pointerdown'));
  expect(onIdle).toHaveBeenCalledTimes(1);
});

it('does nothing while disabled', () => {
  const onIdle = vi.fn();
  renderHook(() => useAutoLock(false, onIdle));
  vi.advanceTimersByTime(AUTO_LOCK_MS * 2);
  expect(onIdle).not.toHaveBeenCalled();
});
