import { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, WifiOff } from 'lucide-react';
import type { ProjectorSyncPayload } from '../types';
import { subscribeProjectorReceiver } from '../lib/projectorSync';
import { INITIAL_ANNOUNCEMENT_STATE } from '../lib/speechEngine';
import { createIdleSession } from '../lib/timerEngine';
import { useWakeLock } from '../hooks/useWakeLock';
import { ExamDisplayStage } from './ExamDisplayStage';

const EMPTY_IDLE_SESSION = createIdleSession(null);

/**
 * Pure student-facing Projector Display Window opened via "#projector".
 * Styled to Wah Yan College, Hong Kong Visual Identity with ZERO invigilator controls or notes.
 */
export function ProjectorWindowView() {
  const [payload, setPayload] = useState<ProjectorSyncPayload | null>(null);
  const [lastReceivedAtMs, setLastReceivedAtMs] = useState<number>(0);
  const [localNow, setLocalNow] = useState<number>(() => Date.now());
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [controlsVisible, setControlsVisible] = useState<boolean>(false);
  const hideTimerRef = useRef<number | null>(null);
  const speedRef = useRef<number>(1);
  speedRef.current = payload?.speedMultiplier || 1;

  useWakeLock(true);

  const theme = payload?.theme ?? 'dark';

  // Sync root document theme, native color-scheme, and theme-color meta
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#060e1b' : '#f3f5f8');
    }
  }, [theme]);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
    }
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      setControlsVisible(false);
    }, 2500);
  }, []);

  useEffect(() => {
    document.title = 'Exam Hall Display — Wah Yan College, Hong Kong';
    const unsubscribe = subscribeProjectorReceiver((next) => {
      setPayload(next);
      setLastReceivedAtMs(Date.now());
    });
    return unsubscribe;
  }, []);

  // Quantize re-renders to 1Hz at 1x speed (keeps 200ms fluidity during rehearsal fast-forward)
  useEffect(() => {
    let lastSec = Math.floor(Date.now() / 1000);
    const interval = window.setInterval(() => {
      const now = Date.now();
      const sec = Math.floor(now / 1000);
      if (speedRef.current > 1 || sec !== lastSec) {
        lastSec = sec;
        setLocalNow(now);
      }
    }, 200);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      const nextFs = Boolean(document.fullscreenElement);
      setIsFullscreen(nextFs);
      if (nextFs) {
        revealControls();
      } else {
        setControlsVisible(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [revealControls]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleFullscreen]);

  const interpolatedNowMs = payload
    ? payload.virtualNowMs +
      Math.max(0, localNow - payload.sentAtMs) * (payload.speedMultiplier || 1)
    : localNow;

  const isStale = lastReceivedAtMs > 0 && localNow - lastReceivedAtMs > 12_000;

  return (
    <main
      aria-label="Student Examination Display"
      data-theme={theme}
      onMouseMove={isFullscreen ? revealControls : undefined}
      onTouchStart={isFullscreen ? revealControls : undefined}
      className="relative h-screen h-dvh w-full overflow-hidden bg-canvas"
    >
      <ExamDisplayStage
        exam={payload?.exam ?? null}
        session={payload?.session ?? EMPTY_IDLE_SESSION}
        dualMode={payload?.dualMode ?? false}
        secondaryExam={payload?.secondaryExam ?? null}
        secondarySession={payload?.secondarySession ?? null}
        nowMs={interpolatedNowMs}
        announcement={payload?.announcement ?? INITIAL_ANNOUNCEMENT_STATE}
        theme={theme}
        clockFormat={payload?.clockFormat ?? '12h'}
        resolvedLanguage={payload?.resolvedLanguage ?? 'en'}
        secondaryResolvedLanguage={payload?.secondaryResolvedLanguage}
        extensionNotice={payload?.extensionNotice ?? null}
        showAnnouncementCaptions={payload?.showAnnouncementCaptions ?? false}
        projectorMode={true}
        studentOnly={true}
      />

      {isStale && (
        <div
          role="status"
          aria-live="polite"
          data-testid="projector-stale-indicator"
          className="fixed top-3 right-3 z-30 inline-flex items-center gap-1.5 rounded-[4px] border border-status-warn-border bg-status-warn-bg px-3 py-1.5 text-xs font-bold text-status-warn-text"
        >
          <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
          Console Disconnected
        </div>
      )}

      <button
        type="button"
        onClick={() => void toggleFullscreen()}
        onFocus={() => {
          if (isFullscreen) revealControls();
        }}
        onMouseEnter={() => {
          if (isFullscreen) {
            if (hideTimerRef.current !== null) {
              window.clearTimeout(hideTimerRef.current);
              hideTimerRef.current = null;
            }
            setControlsVisible(true);
          }
        }}
        onMouseLeave={isFullscreen ? revealControls : undefined}
        title={isFullscreen ? 'Exit Full Screen (Esc / F)' : 'Enter Full Screen on Projector (F)'}
        className={`btn-instrument fixed bottom-4 right-4 z-30 inline-flex min-h-9 items-center gap-1.5 border border-edge-strong bg-brand hover:bg-brand-hover px-3 py-1.5 text-xs font-semibold text-brand-on cursor-pointer focus-visible:opacity-100 focus-visible:pointer-events-auto ${
          isFullscreen
            ? controlsVisible
              ? 'opacity-95 pointer-events-auto'
              : 'opacity-0 pointer-events-none hover:opacity-90 hover:pointer-events-auto'
            : 'opacity-85 hover:opacity-100 pointer-events-auto'
        }`}
      >
        {isFullscreen ? (
          <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        {isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
      </button>
    </main>
  );
}
