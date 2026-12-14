import { memo, useMemo, useState } from 'react';
import {
  ChevronDown,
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
  resolveAutoScheduleStart,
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
  preCueLeadMinutes?: number;
  hasFiredPreCue?: boolean;
  isPopupOpen?: boolean;
  onSetAdjustTarget: (target: AdjustTarget) => void;
  onStartNow: () => void;
  onStartFromPreExam?: () => void;
  onAutoScheduleStart: () => void;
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
  preLeadMinutes: number,
): string {
  const plan = resolveAutoScheduleStart(examScheduledStart, nowMs, preLeadMinutes);
  return formatHHMMFromMs(plan.targetStartMs);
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
  preCueLeadMinutes,
  hasFiredPreCue = false,
  isPopupOpen = false,
  onSetAdjustTarget,
  onStartNow,
  onStartFromPreExam,
  onAutoScheduleStart,
  onArmPreExam,
  onPauseResume,
  onAdjustMinutes,
  onRequestReset,
  onEnterFullscreen,
  onOpenProjectorWindow,
}: InvigilatorControlsProps) {
  const effectivePreLeadMin = preCueLeadMinutes ?? (hasPreCues ? 1 : 0);
  const [showPreExamPanel, setShowPreExamPanel] = useState(false);
  const [scheduledTime, setScheduledTime] = useState<string>(() =>
    getDefaultScheduledTime(nowMs, exam?.scheduledStart, effectivePreLeadMin),
  );
  const [scheduleError, setScheduleError] = useState<string>('');

  const autoPlan = useMemo(
    () => resolveAutoScheduleStart(exam?.scheduledStart, nowMs, effectivePreLeadMin),
    [exam?.scheduledStart, nowMs, effectivePreLeadMin],
  );
  const soonestStartMs = getNextCleanScheduleStartMs(nowMs, 5_000, effectivePreLeadMin);
  const timetableStartIsFuture = autoPlan.source === 'planned';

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
      preCheckTimeMs: previewStartMs - effectivePreLeadMin * 60_000,
    };
  }, [exam, scheduledTime, nowMs, effectivePreLeadMin]);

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
    setScheduledTime(
      formatHHMMFromMs(getNextCleanScheduleStartMs(nowMs, 5_000, effectivePreLeadMin)),
    );
  };

  const nudgeScheduledTime = (deltaMinutes: number) => {
    setScheduleError('');
    let baseMs = getNextCleanScheduleStartMs(nowMs, 5_000, effectivePreLeadMin);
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

  const autoStartTimeLabel = formatClockTime(autoPlan.targetStartMs, clockFormat, false);
  const autoCheckPagesLabel =
    autoPlan.checkPagesAtMs !== null
      ? formatClockTime(autoPlan.checkPagesAtMs, clockFormat, false)
      : null;
  const autoScheduleTitle = autoPlan.isLateStart
    ? autoCheckPagesLabel
      ? `Planned ${exam?.scheduledStart ? formatScheduleTime(exam.scheduledStart, clockFormat) : ''} start passed — click to arm next ready start at ${autoStartTimeLabel} (Check Pages at ${autoCheckPagesLabel})`
      : `Planned ${exam?.scheduledStart ? formatScheduleTime(exam.scheduledStart, clockFormat) : ''} start passed — click to arm next ready start at ${autoStartTimeLabel}`
    : autoCheckPagesLabel
      ? `Click to arm planned ${autoStartTimeLabel} start (announces Check Pages at ${autoCheckPagesLabel})`
      : `Click to arm planned ${autoStartTimeLabel} start`;

  let preExamTelemetryText: string | null = null;
  if (session.phase === 'PRE_EXAM' && !isAnyPaused && session.preExamEndMs !== null) {
    const startClock = formatClockTime(session.preExamEndMs, clockFormat, false);
    if (effectivePreLeadMin > 0) {
      const checkPagesAtMs = session.preExamEndMs - effectivePreLeadMin * 60_000;
      if (hasFiredPreCue || nowMs >= checkPagesAtMs) {
        preExamTelemetryText = `Check Pages announced · Exam starts at ${startClock}`;
      } else {
        const checkPagesClock = formatClockTime(checkPagesAtMs, clockFormat, false);
        preExamTelemetryText = `Check Pages at ${checkPagesClock} · Exam starts at ${startClock}`;
      }
    } else {
      preExamTelemetryText = `Scheduled start at ${startClock}`;
    }
  }

  return (
    <div className="cq-controls instrument-frame overflow-hidden">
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
          <span className="hidden @[560px]:inline text-[11px] font-semibold opacity-90">
            End time extends automatically while paused
          </span>
        </div>
      )}

      {/* Dedicated Pre-Exam Scheduled Start Telemetry Strip (invigilator-only confirmation of Check Pages + Start time) */}
      {preExamTelemetryText && (
        <div
          data-testid="pre-exam-schedule-strip"
          role="status"
          aria-live="polite"
          className="flex items-center justify-between gap-2 border-b border-status-info-border bg-status-info-bg px-3.5 py-1.5 text-xs font-bold tabular-nums text-status-info-text"
        >
          <span className="inline-flex items-center gap-1.5">
            <Timer className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {preExamTelemetryText}
          </span>
          <span className="hidden @[560px]:inline text-[11px] font-semibold opacity-90">
            Use ±1m / ±5m to adjust start time
          </span>
        </div>
      )}

      <div className="p-2.5 sm:px-3 sm:py-2.5 space-y-2.5">
        <div className="flex flex-col gap-2 @[580px]:flex-row @[580px]:flex-wrap @[580px]:items-center @[580px]:justify-between @[580px]:gap-1.5">
          {/* Left: Primary Timer Actions (zero DOM/visual order divergence; balanced rows on mobile, single row on 1024px+) */}
          {isIdle ? (
            <div className="grid grid-cols-1 @[360px]:grid-cols-2 gap-2 @[520px]:flex @[520px]:flex-wrap @[520px]:items-center">
              <button
                type="button"
                disabled={!exam}
                onClick={onStartNow}
                data-testid="start-now-btn"
                className="btn-instrument inline-flex min-h-10 items-center justify-center gap-1.5 bg-success hover:bg-success-hover px-3.5 @[580px]:px-5 py-2 text-xs sm:text-sm font-bold text-success-on disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                <Play className="h-4 w-4 fill-current shrink-0" aria-hidden="true" />
                {exam && exam.readingTime > 0 ? 'Start Reading Now' : 'Start Exam Now'}
              </button>

              {/* Automated One-Click Schedule Start + Optional Custom Time Chevron */}
              <div
                role="group"
                aria-label="Schedule exam start"
                className="inline-flex min-h-10 items-stretch overflow-hidden rounded-control border border-secondary-btn-border bg-secondary-btn divide-x divide-secondary-btn-border"
              >
                <button
                  type="button"
                  disabled={!exam}
                  onClick={() => {
                    setShowPreExamPanel(false);
                    setScheduleError('');
                    onAutoScheduleStart();
                  }}
                  data-testid="arm-pre-exam-toggle"
                  title={autoScheduleTitle}
                  className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 px-3 @[580px]:px-3.5 py-2 text-xs sm:text-sm font-bold text-secondary-btn-text hover:bg-secondary-btn-hover transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  <Timer className="h-4 w-4 shrink-0 text-gold-text" aria-hidden="true" />
                  <span>Schedule Start</span>
                  {exam && (
                    <span className="hidden @[500px]:inline text-xs font-semibold tabular-nums text-ink-muted">
                      · {autoStartTimeLabel}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  disabled={!exam}
                  aria-expanded={showPreExamPanel}
                  aria-label="Choose custom start time"
                  title="Choose a custom start time or +15m delay (E.2)"
                  data-testid="schedule-custom-toggle"
                  onClick={() => {
                    setScheduledTime(
                      getDefaultScheduledTime(nowMs, exam?.scheduledStart, effectivePreLeadMin),
                    );
                    setScheduleError('');
                    setShowPreExamPanel((v) => !v);
                  }}
                  className={`inline-flex min-h-10 w-9 shrink-0 items-center justify-center transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                    showPreExamPanel
                      ? 'bg-brand text-brand-on'
                      : 'text-ink-secondary hover:bg-secondary-btn-hover hover:text-ink'
                  }`}
                >
                  <ChevronDown
                    aria-hidden="true"
                    className={`h-4 w-4 transition-transform ${showPreExamPanel ? 'rotate-180' : ''}`}
                  />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5 @[760px]:gap-2">
              {isAnyActive && (
                <button
                  type="button"
                  onClick={onPauseResume}
                  data-testid="pause-resume-btn"
                  className={`btn-instrument inline-flex min-h-10 flex-1 @[580px]:flex-none items-center justify-center gap-1.5 px-2.5 @[760px]:px-4 py-2 text-xs @[760px]:text-sm font-bold cursor-pointer whitespace-nowrap ${
                    isAnyPaused
                      ? 'bg-success hover:bg-success-hover text-success-on'
                      : 'bg-pause-btn hover:bg-pause-btn-hover text-pause-btn-text'
                  }`}
                >
                  {isAnyPaused ? (
                    <>
                      <Play className="h-4 w-4 fill-current shrink-0" aria-hidden="true" />
                      Resume
                    </>
                  ) : (
                    <>
                      <Pause className="h-4 w-4 shrink-0" aria-hidden="true" />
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
                  className="btn-instrument inline-flex min-h-10 items-center gap-1.5 border border-status-success-border bg-status-success-bg px-3 py-2 text-xs @[760px]:text-sm font-bold text-status-success-text hover:opacity-90 cursor-pointer whitespace-nowrap"
                >
                  <Play className="h-3.5 w-3.5 fill-current shrink-0" aria-hidden="true" />
                  Start Now
                </button>
              )}

              {/* Dual Target Switcher (sits neatly beside Pause on mobile Row 1 and inline on desktop) */}
              {isAnyActive && dualMode && (
                <div
                  role="group"
                  aria-label="Time adjustment target board"
                  className="inline-flex shrink-0 items-center overflow-hidden rounded-control border border-edge-strong bg-surface-muted divide-x divide-edge-subtle text-xs font-bold"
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
                        : val === 'board1'
                          ? 'bg-brand text-brand-on'
                          : 'bg-ink text-canvas';
                    return (
                      <button
                        key={val}
                        type="button"
                        aria-pressed={adjustTarget === val}
                        aria-label={titleText}
                        title={titleText}
                        onClick={() => onSetAdjustTarget(val)}
                        className={`inline-flex min-h-10 items-center px-2 @[760px]:px-2.5 py-1.5 transition-colors cursor-pointer ${
                          adjustTarget === val
                            ? activeCls
                            : 'text-ink-secondary hover:bg-surface-hover hover:text-ink'
                        }`}
                      >
                        <span className="hidden @[940px]:inline">{fullLabel}</span>
                        <span className="@[940px]:hidden">{shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Live Time Adjustments (min-w protects all 4 buttons from clipping at 320-390px) */}
              {isAnyActive && (
                <div
                  role="group"
                  aria-label="Live time adjustment"
                  className="inline-flex min-w-[184px] flex-1 @[580px]:min-w-0 @[580px]:flex-none items-center justify-center overflow-hidden rounded-control border border-edge-strong bg-surface-muted divide-x divide-edge-subtle"
                >
                  {[-5, -1, 1, 5].map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      onClick={() => onAdjustMinutes(delta)}
                      data-testid={`adjust-${delta > 0 ? `plus-${delta}` : `minus-${Math.abs(delta)}`}`}
                      aria-label={`${delta > 0 ? 'Add' : 'Deduct'} ${Math.abs(delta)} minute${Math.abs(delta) === 1 ? '' : 's'} on ${adjustTargetDesc}`}
                      title={`${delta > 0 ? 'Add' : 'Deduct'} ${Math.abs(delta)} minute${Math.abs(delta) === 1 ? '' : 's'} on ${adjustTargetDesc}`}
                      className={`inline-flex min-h-10 flex-1 @[580px]:flex-none shrink-0 items-center justify-center gap-0.5 px-1.5 @[760px]:px-2.5 py-1.5 text-xs font-bold tabular-nums whitespace-nowrap transition-colors cursor-pointer ${
                        delta < 0
                          ? 'text-danger-text hover:bg-status-crit-bg'
                          : 'text-success-text hover:bg-status-success-bg'
                      }`}
                    >
                      {delta < 0 ? (
                        <Minus className="h-3 w-3 shrink-0" aria-hidden="true" />
                      ) : (
                        <Plus className="h-3 w-3 shrink-0" aria-hidden="true" />
                      )}
                      {Math.abs(delta)}m
                    </button>
                  ))}
                </div>
              )}

              {/* Subtle safety divider separating live adjustments from destructive Reset */}
              {isAnyActive && (
                <span
                  aria-hidden="true"
                  className="hidden @[580px]:block h-5 w-px bg-edge-strong"
                />
              )}

              <button
                type="button"
                onClick={onRequestReset}
                data-testid="reset-btn"
                className="btn-instrument inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 border border-secondary-btn-border bg-secondary-btn px-2.5 @[760px]:px-3 py-2 text-xs @[760px]:text-sm font-bold text-danger-text hover:border-status-crit-border hover:bg-status-crit-bg cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Reset
              </button>
            </div>
          )}

          {/* Right: Projector Display Controls (container-width aware labels: 1 row even at 1024px & 1280px) */}
          <div className="grid grid-cols-2 gap-1.5 @[580px]:flex @[580px]:items-center @[760px]:gap-2">
            <button
              type="button"
              onClick={onOpenProjectorWindow}
              data-testid="popout-projector-btn"
              title={
                isPopupOpen
                  ? 'Student Display window is open — click to bring it to the front'
                  : 'Opens a student-only display window you can drag onto an extended projector screen'
              }
              className={`btn-instrument inline-flex min-h-10 items-center justify-center gap-1.5 px-2 @[760px]:px-3 py-2 text-xs @[760px]:text-sm font-semibold cursor-pointer whitespace-nowrap ${secondaryBtn}`}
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
                  <span className="hidden @[880px]:inline">Pop-Out Display</span>
                  <span className="@[880px]:hidden">Pop-Out</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onEnterFullscreen}
              data-testid="fullscreen-btn"
              title="Full-Screen Projector Mode hides all invigilator controls and reminders"
              className="btn-instrument inline-flex min-h-10 items-center justify-center gap-1.5 bg-brand hover:bg-brand-hover px-2.5 @[760px]:px-3.5 py-2 text-xs @[760px]:text-sm font-bold text-brand-on cursor-pointer whitespace-nowrap"
            >
              <Maximize2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden @[880px]:inline">Full-Screen Projector</span>
              <span className="@[880px]:hidden">Projector</span>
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
              <button
                type="button"
                onClick={() => nudgeScheduledTime(15)}
                title="Push start time forward by 15 minutes (Handbook E.2 delay)"
                className="btn-instrument inline-flex min-h-9 items-center border border-secondary-btn-border bg-secondary-btn hover:bg-secondary-btn-hover px-2.5 py-1 text-xs font-bold tabular-nums text-secondary-btn-text cursor-pointer"
              >
                +15m Delay (E.2)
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
              className={`mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-control border px-3 py-1.5 text-xs ${
                schedulePreview.passed ||
                (effectivePreLeadMin > 0 && schedulePreview.diffMs < effectivePreLeadMin * 60_000)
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
              ) : effectivePreLeadMin > 0 &&
                schedulePreview.diffMs < effectivePreLeadMin * 60_000 ? (
                <span>
                  Under {effectivePreLeadMin} min left — Check Pages ([PRE-{effectivePreLeadMin}])
                  will be skipped. Use{' '}
                  <strong>
                    Next Ready ({formatClockTime(soonestStartMs, clockFormat, false)})
                  </strong>{' '}
                  for Check Pages at{' '}
                  {formatClockTime(
                    soonestStartMs - effectivePreLeadMin * 60_000,
                    clockFormat,
                    false,
                  )}
                  .
                </span>
              ) : (
                <span className="font-bold tabular-nums">
                  {effectivePreLeadMin > 0 && (
                    <>
                      Check Pages at{' '}
                      {formatClockTime(schedulePreview.preCheckTimeMs, clockFormat, false)} ·{' '}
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
