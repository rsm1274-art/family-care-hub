import { useEffect, useEffectEvent } from 'react';

// Makes the system Back button close the top screen or dialog, not the app.
//
// Each open layer owns one browser history entry, numbered by depth. Entries
// are added when a layer opens rather than re-added after each Back press:
// Chrome skips entries created without a tap, so re-adding one would make a
// second press in a row leave the app.

type Layer = { onBack: () => void };

const layers: Layer[] = [];
let syncQueued = false;
/** True while waiting for the popstate of a history.go() made here. */
let rewinding = false;
let rewindTimer: ReturnType<typeof setTimeout> | undefined;
let listening = false;

const depth = (): number => {
  const value = (history.state as { fchDepth?: unknown } | null)?.fchDepth;
  return typeof value === 'number' ? value : 0;
};

const sync = (): void => {
  syncQueued = false;
  if (rewinding) return; // runs again when the rewind lands
  const current = depth();
  for (let next = current + 1; next <= layers.length; next++) {
    history.pushState({ fchDepth: next }, '');
  }
  if (current > layers.length) {
    rewinding = true;
    rewindTimer = setTimeout(finishRewind, 1000); // in case popstate never comes
    history.go(layers.length - current);
  }
};

const finishRewind = (): void => {
  clearTimeout(rewindTimer);
  rewinding = false;
  queueSync();
};

// Deferred so that swapping one layer for another in a single render, or
// closing several at once, settles before history is touched.
const queueSync = (): void => {
  if (syncQueued) return;
  syncQueued = true;
  setTimeout(sync, 0);
};

const onPopState = (): void => {
  if (rewinding) return finishRewind();
  // Usually one layer; more if the user picked an older entry from the list.
  for (const layer of layers.slice(depth()).reverse()) layer.onBack();
  queueSync(); // restores the entry if a layer chose to stay open
};

/** While `active`, the Back button calls onBack instead of leaving the app. */
export const useBackLayer = (onBack: () => void, active = true): void => {
  const handleBack = useEffectEvent(onBack);

  useEffect(() => {
    if (!listening) {
      listening = true;
      history.scrollRestoration = 'manual'; // App handles scroll position
      window.addEventListener('popstate', onPopState);
    }
    queueSync(); // also clears entries left over from before a reload
    if (!active) return;

    const layer: Layer = { onBack: () => handleBack() };
    layers.push(layer);
    return () => {
      layers.splice(layers.indexOf(layer), 1);
      queueSync();
    };
  }, [active]);
};
