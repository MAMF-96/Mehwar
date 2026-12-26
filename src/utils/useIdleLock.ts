import { useEffect, useState } from 'react';

const LOCK_AFTER_MS = 10 * 60_000;
const WARN_AFTER_MS = 9 * 60_000;
const ACTIVITY = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;

/** Locks after ten minutes without input, but not during long work. Returns true during the last minute. */
export function useIdleLock(onLock: () => void, busy = false): boolean {
  const [warning, setWarning] = useState(false);
  useEffect(() => {
    setWarning(false);
    if (busy) return;
    let last = Date.now();
    // Compares clock times: timers stop while the computer sleeps.
    const check = () => {
      const idle = Date.now() - last;
      if (idle >= LOCK_AFTER_MS) {
        last = Date.now();
        setWarning(false);
        onLock();
        return true;
      }
      setWarning(idle >= WARN_AFTER_MS);
      return false;
    };
    // The first input after a long sleep must lock, not count as activity.
    const onActivity = () => {
      if (check()) return;
      last = Date.now();
      setWarning(false);
    };
    const timer = setInterval(check, 5_000);
    ACTIVITY.forEach((type) => window.addEventListener(type, onActivity, { capture: true, passive: true }));
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      ACTIVITY.forEach((type) => window.removeEventListener(type, onActivity, { capture: true }));
      document.removeEventListener('visibilitychange', check);
    };
  }, [onLock, busy]);
  return warning;
}
