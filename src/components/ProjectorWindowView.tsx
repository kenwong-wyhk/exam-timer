import { useEffect, useState } from 'react';
import { Maximize2, Minimize2, WifiOff } from 'lucide-react';
import type { ProjectorSyncPayload } from '../types';
import { subscribeProjectorReceiver } from '../lib/projectorSync';
import { INITIAL_ANNOUNCEMENT_STATE } from '../lib/speechEngine';
import { createIdleSession } from '../lib/timerEngine';
import { useWakeLock } from '../hooks/useWakeLock';
import { ExamDisplayStage } from './ExamDisplayStage';

/**
 * Pure student-facing Projector Display Window opened via "#projector".
 * Styled to Wah Yan College, Hong Kong Visual Identity with ZERO invigilator controls or notes.
 */
export function ProjectorWindowView() {
  const [payload, setPayload] = useState<ProjectorSyncPayload | null>(null);
  const [lastReceivedAtMs, setLastReceivedAtMs] = useState<number>(0);
  const [localNow, setLocalNow] = useState<number>(() => Date.now());
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  useWakeLock(true);

  useEffect(() => {
    document.title = 'Exam Hall Display — Wah Yan College, Hong Kong';
    const unsubscribe = subscribeProjectorReceiver((next) => {
      setPayload(next);
      setLastReceivedAtMs(Date.now());
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setLocalNow(Date.now());
    }, 200);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  };

  const interpolatedNowMs = payload
    ? payload.virtualNowMs +
      Math.max(0, localNow - payload.sentAtMs) * (payload.speedMultiplier || 1)
    : localNow;

  const isStale =
    lastReceivedAtMs > 0 && localNow - lastReceivedAtMs > 12_000;

  const theme = payload?.theme ?? 'dark';

  return (
    <div
      className={`relative h-screen h-dvh w-full overflow-hidden ${
        theme === 'dark' ? 'bg-[#00204A]' : 'bg-white'
      }`}
    >
      <ExamDisplayStage
        exam={payload?.exam ?? null}
        session={payload?.session ?? createIdleSession(null)}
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
          data-testid="projector-stale-indicator"
          className="fixed top-3 right-3 z-30 inline-flex items-center gap-1.5 rounded-lg border border-[#EFBD2D] bg-[#001836]/95 px-3 py-1.5 text-xs font-bold text-[#FCE28A] shadow-lg"
        >
          <WifiOff className="h-3.5 w-3.5" />
          Console Disconnected
        </div>
      )}

      <button
        type="button"
        onClick={() => void toggleFullscreen()}
        title={isFullscreen ? 'Exit Full Screen' : 'Enter Full Screen on Projector'}
        className={`fixed bottom-4 right-4 z-30 inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-opacity duration-300 cursor-pointer ${
          isFullscreen ? 'opacity-0 hover:opacity-85' : 'opacity-75 hover:opacity-100'
        } ${
          theme === 'dark'
            ? 'bg-[#004898] text-white border border-white/30'
            : 'bg-[#004898] text-white border border-[#003570]'
        }`}
      >
        {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
        {isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
      </button>
    </div>
  );
}
