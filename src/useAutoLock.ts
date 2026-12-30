import { useEffect, useEffectEvent } from 'react';

export const AUTO_LOCK_MS = 5 * 60 * 1000;

/**
 * Calls onIdle after AUTO_LOCK_MS without input. Also checks the clock when the
 * app returns to view, because phones pause timers in the background.
 */
export const useAutoLock = (enabled: boolean, onIdle: () => void): void => {
  const handleIdle = useEffectEvent(onIdle);

  useEffect(() => {
    if (!enabled) return;
    let lastActive = Date.now();

    const check = () => {
      if (Date.now() - lastActive < AUTO_LOCK_MS) return;
      lastActive = Date.now(); // tries again later if the app could not lock
      handleIdle();
    };
    const markActive = () => {
      check(); // The first tap after a long sleep must lock, not extend the session.
      lastActive = Date.now();
    };

    const events = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;
    const options = { capture: true, passive: true };
    events.forEach((name) => window.addEventListener(name, markActive, options));
    document.addEventListener('visibilitychange', check);
    const timer = setInterval(check, 10_000);

    return () => {
      events.forEach((name) => window.removeEventListener(name, markActive, options));
      document.removeEventListener('visibilitychange', check);
      clearInterval(timer);
    };
  }, [enabled]);
};
