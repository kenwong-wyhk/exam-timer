import { memo, useMemo, useState } from 'react';
import {
  Clock,
  ExternalLink,
  Maximize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer,
  X,
} from 'lucide-react';
import type { ExamItem, TimerSession } from '../types';
import { formatClockTime, formatScheduleTime } from '../lib/languageUtils';
import { getTimerMetrics, isSessionActive } from '../lib/timerEngine';
import {
  formatPausedDuration,
  formatRelativeCountdown,
  getNextCleanScheduleStartMs,
} from '../lib/uxHelpers';

export type AdjustTarget = 'both' | 'board1' | 'board2';

interface InvigilatorControlsProps {
  exam: ExamItem | null;
  session: TimerSession;
  dualMode: boolean;
  secondaryExam: ExamItem | null;
  secondarySession: TimerSession | null;
  adjustTarget: AdjustTarget;
  nowMs: number;
  theme: 'dark' | 'light';
  clockFormat: '24h' | '12h';
  hasPreCues: boolean;
  isPopupOpen?: boolean;
  onSetAdjustTarget: (target: AdjustTarget) => void;
  onStartNow: () => void;
  onStartFromPreExam?: () => void;
  onArmPreExam: (preExamMs: number, exactTargetStartMs?: number) => void;
  onPauseResume: () => void;
  onAdjustMinutes: (delta: number) => void;
  onRequestReset: () => void;
  onEnterFullscreen: () => void;
  onOpenProjectorWindow: () => void;
}

function formatHHMMFromMs(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function getDefaultScheduledTime(
  nowMs: number,
  examScheduledStart: string | undefined,
  hasPreCues: boolean,
): string {
  const minLeadMs = hasPreCues ? 65_000 : 15_000;
  if (examScheduledStart && /^\d{1,2}:\d{2}$/.test(examScheduledStart)) {
    const [h, m] = examScheduledStart.split(':').map(Number);
    const candidate = new Date(nowMs);
    candidate.setHours(h, m, 0, 0);
    if (candidate.getTime() > nowMs + minLeadMs) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }
  return formatHHMMFromMs(getNextCleanScheduleStartMs(nowMs));
}

export const InvigilatorControls = memo(function InvigilatorControls({
  exam,
  session,
  dualMode,
  secondaryExam,
  secondarySession,
  adjustTarget,
  nowMs,
  clockFormat,
  hasPreCues,
  isPopupOpen = false,
  onSetAdjustTarget,
  onStartNow,
  onStartFromPreExam,
  onArmPreExam,
  onPauseResume,
  onAdjustMinutes,
  onRequestReset,
  onEnterFullscreen,
  onOpenProjectorWindow,
}: InvigilatorControlsProps) {
  const [showPreExamPanel, setShowPreExamPanel] = useState(false);
  const [scheduledTime, setScheduledTime] = useState<string>(() =>
    getDefaultScheduledTime(nowMs, exam?.scheduledStart, hasPreCues),
  );
  const [scheduleError, setScheduleError] = useState<string>('');

  const soonestStartMs = getNextCleanScheduleStartMs(nowMs);

  const timetableStartIsFuture = useMemo(() => {
    if (!exam?.scheduledStart || !/^\d{1,2}:\d{2}$/.test(exam.scheduledStart)) {
      return false;
    }
    const [h, m] = exam.scheduledStart.split(':').map(Number);
    const candidate = new Date(nowMs);
    candidate.setHours(h, m, 0, 0);
    const minLeadMs = hasPreCues ? 65_000 : 15_000;
    return candidate.getTime() > nowMs + minLeadMs;
  }, [exam?.scheduledStart, nowMs, hasPreCues]);

  const schedulePreview = useMemo(() => {
    if (!exam) return null;
    const readingMs = Math.max(0, exam.readingTime) * 60_000;
    const writingMs = Math.max(1, exam.duration) * 60_000;

    const [hStr, mStr] = scheduledTime.split(':');
    const hours = Number(hStr);
    const mins = Number(mStr);
    if (!Number.isFinite(hours) || !Number.isFinite(mins)) return null;

    const target = new Date(nowMs);
    target.setHours(hours, mins, 0, 0);
    const targetMs = target.getTime();
    const diffMs = targetMs - nowMs;

    if (diffMs <= 5000) {
      return { passed: true as const };
    }

    const previewStartMs = targetMs;
    const writingStartMs = previewStartMs + readingMs;
    const writingEndMs = writingStartMs + writingMs;

    return {
      passed: false as const,
      diffMs,
      previewStartMs,
      writingStartMs,
      writingEndMs,
      pre1TimeMs: previewStartMs - 60_000,
    };
  }, [exam, scheduledTime, nowMs]);

  const handleArmSubmit = () => {
    setScheduleError('');
    const [hStr, mStr] = scheduledTime.split(':');
    const hours = Number(hStr);
    const mins = Number(mStr);
    if (!Number.isFinite(hours) || !Number.isFinite(mins)) {
      setScheduleError('Enter a valid start time (HH:MM).');
      return;
    }
    const target = new Date(nowMs);
    target.setHours(hours, mins, 0, 0);
    const targetMs = target.getTime();
    const diffMs = targetMs - nowMs;
    if (diffMs <= 5000) {
      setScheduleError(
        'Scheduled start time has already passed. Click "Next Ready" to pick the soonest start.',
      );
      return;
    }
    onArmPreExam(diffMs, targetMs);
    setShowPreExamPanel(false);
  };

  const applyNextReadyPreset = () => {
    setScheduleError('');
    setScheduledTime(formatHHMMFromMs(getNextCleanScheduleStartMs(nowMs)));
  };

  const nudgeScheduledTime = (deltaMinutes: number) => {
    setScheduleError('');
    let baseMs = getNextCleanScheduleStartMs(nowMs);
    const [hStr, mStr] = scheduledTime.split(':');
    const hours = Number(hStr);
    const mins = Number(mStr);
    if (Number.isFinite(hours) && Number.isFinite(mins)) {
      const candidate = new Date(nowMs);
      candidate.setHours(hours, mins, 0, 0);
      if (candidate.getTime() > nowMs + 5_000) {
        baseMs = candidate.getTime();
      }
    }
    const next = new Date(baseMs + deltaMinutes * 60_000);
    next.setSeconds(0, 0);
    setScheduledTime(formatHHMMFromMs(next.getTime()));
  };

  const isBoard1Active = isSessionActive(session);
  const isBoard2Active = Boolean(dualMode && isSessionActive(secondarySession));
  const isAnyActive = isBoard1Active || isBoard2Active;
  const pausedBoard1 = isBoard1Active && session.isPaused;
  const pausedBoard2 = isBoard2Active && Boolean(secondarySession?.isPaused);
  const isAnyPaused = pausedBoard1 || pausedBoard2;
  const isIdle =
    session.phase === 'IDLE' &&
    (!dualMode || !secondarySession || secondarySession.phase === 'IDLE');

  const activePausedSession = pausedBoard1
    ? session
    : pausedBoard2
      ? secondarySession ?? null
      : null;
  const activePausedExam = pausedBoard1 ? exam : pausedBoard2 ? secondaryExam : null;

  let pausedBadgeText: string | null = null;
  if (activePausedSession && activePausedSession.pausedAtMs !== null) {
    const pausedDuration = formatPausedDuration(activePausedSession.pausedAtMs, nowMs);
    const metrics = getTimerMetrics(activePausedSession, activePausedExam, nowMs);
    const pausedDeltaMs = Math.max(0, nowMs - activePausedSession.pausedAtMs);
    const projectedEndMs =
      metrics.displayEndTimeMs !== null ? metrics.displayEndTimeMs + pausedDeltaMs : null;
    pausedBadgeText = projectedEndMs
      ? `Paused ${pausedDuration} · Est. End ${formatClockTime(projectedEndMs, clockFormat, false)}`
      : `Paused ${pausedDuration}`;
  }

  const adjustTargetDesc =
    dualMode && secondaryExam
      ? adjustTarget === 'board1'
        ? 'Board 1 only'
        : adjustTarget === 'board2'
          ? 'Board 2 only'
          : 'both boards'
      : 'active timer';

  const secondaryBtn =
    'border border-secondary-btn-border bg-secondary-btn hover:bg-secondary-btn-hover text-secondary-btn-text';

  return (
    <div className="instrument-frame overflow-hidden">
      {/* Dedicated Paused Telemetry Strip — never pushes Reset or Projector actions onto an orphan row */}
      {pausedBadgeText && (
        <div
          data-testid="paused-duration-badge"
          role="status"
          aria-live="polite"
          className="flex items-center justify-between gap-2 border-b border-status-warn-border bg-status-warn-bg px-3.5 py-1.5 text-xs font-bold tabular-nums text-status-warn-text"
        >
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {pausedBadgeText}
          </span>
          <span className="hidden sm:inline text-[11px] font-semibold opacity-90">
            End time extends automatically while paused
          </span>
        </div>
      )}

      <div className="p-3 sm:px-3.5 sm:py-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Left: Primary Timer Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {isIdle ? (
              <>
                <button
                  type="button"
                  disabled={!exam}
                  onClick={onStartNow}
                  data-testid="start-now-btn"
                  className="btn-instrument inline-flex min-h-11 items-center gap-2 bg-success hover:bg-success-hover px-5 py-2.5 text-sm font-bold text-success-on disabled:opacity-40 cursor-pointer"
                >
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  {exam && exam.readingTime > 0 ? 'Start Reading Now' : 'Start Exam Now'}
                </button>

                <button
                  type="button"
                  disabled={!exam}
                  aria-expanded={showPreExamPanel}
                  onClick={() => {
                    setScheduledTime(
                      getDefaultScheduledTime(nowMs, exam?.scheduledStart, hasPreCues),
                    );
                    setScheduleError('');
                    setShowPreExamPanel((v) => !v);
                  }}
                  data-testid="arm-pre-exam-toggle"
                  title="Schedule an automatic start time (announces Check Pages 1 min before start)"
                  className={`btn-instrument inline-flex min-h-11 items-center gap-2 px-4 py-2.5 text-sm font-bold cursor-pointer disabled:opacity-40 ${
                    showPreExamPanel ? 'bg-brand text-brand-on' : secondaryBtn
                  }`}
                >
                  <Timer className="h-4 w-4" aria-hidden="true" />
                  Schedule Start
                </button>
              </>
            ) : (
              <>
                {isAnyActive && (
                  <button
                    type="button"
                    onClick={onPauseResume}
                    data-testid="pause-resume-btn"
                    className={`btn-instrument inline-flex min-h-10 items-center gap-1.5 px-4 py-2 text-sm font-bold cursor-pointer ${
                      isAnyPaused
                        ? 'bg-success hover:bg-success-hover text-success-on'
                        : 'bg-pause-btn hover:bg-pause-btn-hover text-pause-btn-text'
                    }`}
                  >
                    {isAnyPaused ? (
                      <>
                        <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                        Resume
                      </>
                    ) : (
                      <>
                        <Pause className="h-4 w-4" aria-hidden="true" />
                        Pause
                      </>
                    )}
                  </button>
                )}

                {session.phase === 'PRE_EXAM' && onStartFromPreExam && (
                  <button
                    type="button"
                    onClick={onStartFromPreExam}
                    data-testid="start-from-pre-exam-btn"
                    title="Skip remaining pre-exam wait and start the examination immediately"
                    className="btn-instrument inline-flex min-h-10 items-center gap-1.5 border border-status-success-border bg-status-success-bg px-3 py-2 text-xs sm:text-sm font-bold text-status-success-text hover:opacity-90 cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    Start Now
                  </button>
                )}

                {/* Live Time Adjustments (+ Compact Dual Target Switcher when Dual Mode active) */}
                {isAnyActive && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {dualMode && (
                      <div
                        role="group"
                        aria-label="Time adjustment target board"
                        className="inline-flex items-center overflow-hidden rounded-control border border-edge-strong bg-surface-muted divide-x divide-edge-subtle text-xs font-bold"
                      >
                        {(
                          [
                            ['both', 'Both', 'Both', 'Adjust both boards'],
                            ['board1', 'Board 1', 'B1', 'Adjust Board 1 only'],
                            ['board2', 'Board 2', 'B2', 'Adjust Board 2 only'],
                          ] as const
                        ).map(([val, fullLabel, shortLabel, titleText]) => {
                          const activeCls =
                            val === 'board2'
                              ? 'bg-gold-btn text-gold-btn-text'
                              : 'bg-brand text-brand-on';
                          return (
                            <button
                              key={val}
                              type="button"
                              aria-pressed={adjustTarget === val}
                              aria-label={titleText}
                              title={titleText}
                              onClick={() => onSetAdjustTarget(val)}
                              className={`inline-flex min-h-10 items-center px-2.5 py-1.5 transition-colors cursor-pointer ${
                                adjustTarget === val
                                  ? activeCls
                                  : 'text-ink-secondary hover:bg-surface-hover hover:text-ink'
                              }`}
                            >
                              <span className="hidden 2xl:inline">{fullLabel}</span>
                              <span className="2xl:hidden">{shortLabel}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div
                      role="group"
                      aria-label="Live time adjustment"
                      className="inline-flex items-center overflow-hidden rounded-control border border-edge-strong bg-surface-muted divide-x divide-edge-subtle"
                    >
                      {[-5, -1, 1, 5].map((delta) => (
                        <button
                          key={delta}
                          type="button"
                          onClick={() => onAdjustMinutes(delta)}
                          data-testid={`adjust-${delta > 0 ? `plus-${delta}` : `minus-${Math.abs(delta)}`}`}
                          aria-label={`${delta > 0 ? 'Add' : 'Deduct'} ${Math.abs(delta)} minute${Math.abs(delta) === 1 ? '' : 's'} on ${adjustTargetDesc}`}
                          title={`${delta > 0 ? 'Add' : 'Deduct'} ${Math.abs(delta)} minute${Math.abs(delta) === 1 ? '' : 's'} on ${adjustTargetDesc}`}
                          className={`inline-flex min-h-10 items-center gap-0.5 px-2 xl:px-2.5 py-1.5 text-xs font-bold tabular-nums transition-colors cursor-pointer ${
                            delta < 0
                              ? 'text-danger-text hover:bg-status-crit-bg'
                              : 'text-success-text hover:bg-status-success-bg'
                          }`}
                        >
                          {delta < 0 ? (
                            <Minus className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <Plus className="h-3 w-3" aria-hidden="true" />
                          )}
                          {Math.abs(delta)}m
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={onRequestReset}
                  data-testid="reset-btn"
                  className="btn-instrument inline-flex min-h-10 items-center gap-1.5 border border-secondary-btn-border bg-secondary-btn px-3 py-2 text-xs sm:text-sm font-bold text-danger-text hover:border-status-crit-border hover:bg-status-crit-bg cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Reset
                </button>
              </>
            )}
          </div>

          {/* Right: Projector Display Controls (compact labels on 1280px laptops so the entire deck stays 1 row!) */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenProjectorWindow}
              data-testid="popout-projector-btn"
              title={
                isPopupOpen
                  ? 'Student Display window is open — click to bring it to the front'
                  : 'Opens a student-only display window you can drag onto an extended projector screen'
              }
              className={`btn-instrument inline-flex min-h-10 items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-semibold cursor-pointer ${secondaryBtn}`}
            >
              {isPopupOpen ? (
                <span
                  className="h-2 w-2 rounded-[2px] bg-success shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              {isPopupOpen ? (
                <span>Pop-Out Live</span>
              ) : (
                <>
                  <span className="hidden min-[1360px]:inline">Pop-Out Display</span>
                  <span className="min-[1360px]:hidden">Pop-Out</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onEnterFullscreen}
              data-testid="fullscreen-btn"
              title="Full-Screen Projector Mode hides all invigilator controls and reminders"
              className="btn-instrument inline-flex min-h-10 items-center gap-1.5 bg-brand hover:bg-brand-hover px-3.5 py-2 text-xs sm:text-sm font-bold text-brand-on cursor-pointer"
            >
              <Maximize2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden min-[1360px]:inline">Full-Screen Projector</span>
              <span className="min-[1360px]:hidden">Projector</span>
            </button>
          </div>
        </div>

      {/* Expandable Scheduled Start Configurator — flat hairline shelf (zero nested cards) */}
      {isIdle && showPreExamPanel && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleArmSubmit();
          }}
          className="border-t border-edge-subtle pt-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-ink-muted shrink-0" aria-hidden="true" />
                <label
                  htmlFor="schedule-start-time-input"
                  className="text-xs font-semibold text-ink-secondary"
                >
                  Start at:
                </label>
              </div>
              <input
                id="schedule-start-time-input"
                type="time"
                value={scheduledTime}
                onChange={(e) => {
                  setScheduleError('');
                  setScheduledTime(e.target.value);
                }}
                className="min-h-9 rounded-control border border-input-border bg-input px-2.5 py-1 text-xs font-semibold tabular-nums text-ink"
              />
              {exam?.scheduledStart && timetableStartIsFuture && (
                <button
                  type="button"
                  onClick={() => {
                    setScheduleError('');
                    const [h, m] = exam.scheduledStart.split(':').map(Number);
                    setScheduledTime(
                      `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
                    );
                  }}
                  className="btn-instrument inline-flex min-h-9 items-center border border-secondary-btn-border bg-secondary-btn hover:bg-secondary-btn-hover px-2.5 py-1 text-xs font-bold text-gold-text cursor-pointer"
                >
                  Timetable ({formatScheduleTime(exam.scheduledStart, clockFormat)})
                </button>
              )}
              <button
                type="button"
                data-testid="next-ready-preset-btn"
                onClick={applyNextReadyPreset}
                title="Announce Check Pages at the next :00 and start the exam at the next-next :00"
                className="btn-instrument inline-flex min-h-9 items-center border border-secondary-btn-border bg-secondary-btn hover:bg-secondary-btn-hover px-2.5 py-1 text-xs font-bold text-gold-text cursor-pointer"
              >
                Next Ready ({formatClockTime(soonestStartMs, clockFormat, false)})
              </button>
              <button
                type="button"
                onClick={() => nudgeScheduledTime(1)}
                title="Push start time forward by 1 minute"
                className="btn-instrument inline-flex min-h-9 items-center border border-secondary-btn-border bg-secondary-btn hover:bg-secondary-btn-hover px-2.5 py-1 text-xs font-bold tabular-nums text-secondary-btn-text cursor-pointer"
              >
                +1m
              </button>
              <button
                type="button"
                onClick={() => nudgeScheduledTime(5)}
                title="Push start time forward by 5 minutes"
                className="btn-instrument inline-flex min-h-9 items-center border border-secondary-btn-border bg-secondary-btn hover:bg-secondary-btn-hover px-2.5 py-1 text-xs font-bold tabular-nums text-secondary-btn-text cursor-pointer"
              >
                +5m
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="submit"
                data-testid="confirm-arm-pre-exam-btn"
                className="btn-instrument inline-flex min-h-9 items-center bg-brand hover:bg-brand-hover px-4 py-1.5 text-xs font-bold text-brand-on cursor-pointer"
              >
                Start Countdown
              </button>
              <button
                type="button"
                onClick={() => setShowPreExamPanel(false)}
                aria-label="Close schedule drawer"
                className="btn-instrument inline-flex h-9 w-9 items-center justify-center text-ink-muted hover:bg-surface-hover hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {schedulePreview && (
            <div
              role="status"
              aria-live="polite"
              data-testid="schedule-preview-strip"
              className={`mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[6px] border px-3 py-1.5 text-xs ${
                schedulePreview.passed || (hasPreCues && schedulePreview.diffMs < 60_000)
                  ? 'border-status-warn-border bg-status-warn-bg text-status-warn-text'
                  : 'border-status-info-border bg-status-info-bg text-status-info-text'
              }`}
            >
              {schedulePreview.passed ? (
                <span>
                  Selected time has passed — click{' '}
                  <strong>
                    Next Ready ({formatClockTime(soonestStartMs, clockFormat, false)})
                  </strong>
                  .
                </span>
              ) : hasPreCues && schedulePreview.diffMs < 60_000 ? (
                <span>
                  Under 1 min left — Check Pages ([PRE-1]) will be skipped. Use{' '}
                  <strong>
                    Next Ready ({formatClockTime(soonestStartMs, clockFormat, false)})
                  </strong>{' '}
                  for Check Pages at {formatClockTime(soonestStartMs - 60_000, clockFormat, false)}.
                </span>
              ) : (
                <span className="font-bold tabular-nums">
                  {hasPreCues && (
                    <>
                      Check Pages at {formatClockTime(schedulePreview.pre1TimeMs, clockFormat, false)}{' '}
                      ·{' '}
                    </>
                  )}
                  Starts {formatClockTime(schedulePreview.previewStartMs, clockFormat, false)} (
                  {formatRelativeCountdown(schedulePreview.diffMs)}) · Exam:{' '}
                  {formatClockTime(schedulePreview.writingStartMs, clockFormat, false)} –{' '}
                  {formatClockTime(schedulePreview.writingEndMs, clockFormat, false)}
                </span>
              )}
            </div>
          )}

          {scheduleError && (
            <p role="alert" className="mt-2 text-xs font-semibold text-danger-text">
              {scheduleError}
            </p>
          )}
        </form>
      )}
      </div>
    </div>
  );
});
