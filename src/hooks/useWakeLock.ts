import { useEffect, useRef, useState } from 'react';

export type WakeLockStatus = 'active' | 'inactive' | 'unsupported';

/**
 * Keeps the classroom laptop / projector screen awake while an exam timer is active.
 * Automatically re-acquires the lock if the user switches tabs and returns.
 */
export function useWakeLock(shouldKeepAwake: boolean): WakeLockStatus {
  const isSupported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  const [status, setStatus] = useState<WakeLockStatus>(isSupported ? 'inactive' : 'unsupported');
  const sentinelRef = useRef<WakeLockSentinel | null>(null);

  useEffect(() => {
    if (!isSupported) {
      setStatus('unsupported');
      return;
    }

    let cancelled = false;

    const releaseLock = async () => {
      if (sentinelRef.current) {
        try {
          await sentinelRef.current.release();
        } catch {
          // Ignore release failures
        }
        sentinelRef.current = null;
      }
      if (!cancelled) setStatus('inactive');
    };

    const requestLock = async () => {
      if (!shouldKeepAwake || cancelled || !navigator.wakeLock) return;
      if (sentinelRef.current && !sentinelRef.current.released) return;
      try {
        const sentinel = await navigator.wakeLock.request('screen');
        if (cancelled) {
          await sentinel.release();
          return;
        }
        sentinelRef.current = sentinel;
        setStatus('active');
        sentinel.addEventListener('release', () => {
          sentinelRef.current = null;
          if (!cancelled) setStatus('inactive');
        });
      } catch {
        if (!cancelled) setStatus('inactive');
      }
    };

    if (shouldKeepAwake) {
      void requestLock();
    } else {
      void releaseLock();
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && shouldKeepAwake) {
        void requestLock();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      void releaseLock();
    };
  }, [isSupported, shouldKeepAwake]);

  return status;
}
