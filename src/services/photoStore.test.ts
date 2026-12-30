import { afterEach, expect, it, vi } from 'vitest';
import { putPhotos } from './photoStore';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// A write that never finished used to keep the app from locking.
it('gives up on a write that never completes', async () => {
  vi.useFakeTimers();
  const abort = vi.fn();
  const db = { transaction: () => ({ objectStore: () => ({ put: () => {} }), abort }), close: () => {} };
  vi.stubGlobal('indexedDB', {
    open: () => {
      const request = { result: db, onsuccess: () => {} };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  });
  const result = expect(putPhotos({ a: 'x' })).rejects.toThrow(/did not respond/);
  await vi.advanceTimersByTimeAsync(10_000);
  await result;
  expect(abort).toHaveBeenCalled();
});
