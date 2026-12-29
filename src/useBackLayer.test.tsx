import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { useBackLayer } from './useBackLayer';

// happy-dom does not simulate history traversal, so model just what is used.
let entries: unknown[];
let index: number;
const go = (delta: number) => {
  index += delta;
  setTimeout(() => window.dispatchEvent(new Event('popstate')), 0);
};
const settle = () => vi.advanceTimersByTime(10);

beforeEach(() => {
  vi.useFakeTimers();
  entries = [null];
  index = 0;
  vi.stubGlobal('history', {
    get state() { return entries[index]; },
    pushState: (state: unknown) => { entries = [...entries.slice(0, ++index), state]; },
    go,
  });
});
afterEach(() => {
  cleanup();
  settle();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('Back closes only the top layer', () => {
  const bottom = vi.fn();
  renderHook(() => useBackLayer(bottom));
  settle();
  const onTop = vi.fn(() => top.unmount());
  const top = renderHook(() => useBackLayer(onTop));
  settle();
  expect(index).toBe(2);

  go(-1);
  settle();
  expect(onTop).toHaveBeenCalledTimes(1);
  expect(bottom).not.toHaveBeenCalled();
  expect(index).toBe(1);
});

it('closing a layer on screen removes its history entry without calling onBack', () => {
  const onBack = vi.fn();
  const layer = renderHook(() => useBackLayer(onBack));
  settle();
  expect(index).toBe(1);
  layer.unmount();
  settle();
  expect(index).toBe(0);
  expect(onBack).not.toHaveBeenCalled();
});

it('a layer that stays open gets its entry back', () => {
  renderHook(() => useBackLayer(() => {}));
  settle();
  go(-1);
  settle();
  expect(index).toBe(1);
});
