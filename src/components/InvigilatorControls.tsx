import { useMemo, useState } from 'react';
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
import {
  formatClockTime,
  formatScheduleTime,
} from '../lib/languageUtils';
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

export function InvigilatorControls({
  exam,
  session,
  dualMode,
  secondaryExam,
  secondarySession,
  adjustTarget,
  nowMs,
  theme,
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
  const isDark = theme === 'dark';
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

  const cardBg = isDark
    ? 'bg-[#001D44] border-[#1A5CA8]/70'
    : 'bg-white border-[#C5D5E8]';

  const secondaryBtn = isDark
    ? 'bg-[#002D63] hover:bg-[#003C82] text-white border border-[#2868B5]'
    : 'bg-[#F0F5FB] hover:bg-[#E1ECF8] text-[#004898] border border-[#B8CDE6]';

  return (
    <div className={`rounded-2xl border p-3 sm:p-3.5 shadow-xs space-y-2.5 ${cardBg}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Left: Primary Timer Actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          {isIdle ? (
            <>
              <button
                type="button"
                disabled={!exam}
                onClick={onStartNow}
                data-testid="start-now-btn"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-600 disabled:opacity-40 cursor-pointer"
              >
                <Play className="h-4 w-4 fill-current" />
                {exam && exam.readingTime > 0 ? 'Start Reading Now' : 'Start Exam Now'}
              </button>

              <button
                type="button"
                disabled={!exam}
                onClick={() => {
                  setScheduledTime(
                    getDefaultScheduledTime(nowMs, exam?.scheduledStart, hasPreCues),
                  );
                  setScheduleError('');
                  setShowPreExamPanel((v) => !v);
                }}
                data-testid="arm-pre-exam-toggle"
                title="Schedule an automatic start time (announces Check Pages 1 min before start)"
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition cursor-pointer disabled:opacity-40 ${
                  showPreExamPanel ? 'bg-[#004898] text-white' : secondaryBtn
                }`}
              >
                <Timer className="h-4 w-4" />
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
                  className={`inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-white shadow-sm transition cursor-pointer ${
                    isAnyPaused
                      ? 'bg-emerald-700 hover:bg-emerald-600'
                      : 'bg-[#B8821B] hover:bg-[#A17014]'
                  }`}
                >
                  {isAnyPaused ? (
                    <>
                      <Play className="h-4 w-4 fill-current" />
                      Resume
                    </>
                  ) : (
                    <>
                      <Pause className="h-4 w-4" />
                      Pause
                    </>
                  )}
                </button>
              )}

              {pausedBadgeText && (
                <span
                  data-testid="paused-duration-badge"
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold tabular-nums ${
                    isDark
                      ? 'bg-[#C59436]/20 border-[#EFBD2D]/70 text-[#FCE28A]'
                      : 'bg-[#FEF4D6] border-[#C59436] text-[#8A5600]'
                  }`}
                >
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  {pausedBadgeText}
                </span>
              )}

              {session.phase === 'PRE_EXAM' && onStartFromPreExam && (
                <button
                  type="button"
                  onClick={onStartFromPreExam}
                  data-testid="start-from-pre-exam-btn"
                  title="Skip remaining pre-exam wait and start the examination immediately"
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-bold transition cursor-pointer ${
                    isDark
                      ? 'bg-emerald-600/25 border-emerald-400/70 text-emerald-100 hover:bg-emerald-600/40'
                      : 'bg-emerald-50 border-emerald-600 text-emerald-900 hover:bg-emerald-100'
                  }`}
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Start Now
                </button>
              )}

              {/* Live Time Adjustments (+ Dual Target Switcher when Dual Mode active) */}
              {isAnyActive && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {dualMode && (
                    <div
                      className={`inline-flex items-center rounded-xl border p-1 text-[11px] font-bold ${
                        isDark
                          ? 'bg-[#001430] border-[#1D5396]'
                          : 'bg-[#F0F5FB] border-[#C5D5E8]'
                      }`}
                    >
                      {(
                        [
                          ['both', 'Both'],
                          ['board1', 'Board 1'],
                          ['board2', 'Board 2'],
                        ] as const
                      ).map(([val, label]) => {
                        const activeCls =
                          val === 'board2'
                            ? 'bg-[#C59436] text-white'
                            : 'bg-[#004898] text-white';
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() => onSetAdjustTarget(val)}
                            className={`rounded-lg px-2 py-1 transition cursor-pointer ${
                              adjustTarget === val
                                ? activeCls
                                : isDark
                                  ? 'text-[#9EC4F0] hover:text-white'
                                  : 'text-[#004898]/75 hover:text-[#004898]'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div
                    className={`inline-flex items-center rounded-xl border p-1 gap-1 ${
                      isDark
                        ? 'bg-[#001430] border-[#1D5396]'
                        : 'bg-[#F0F5FB] border-[#C5D5E8]'
                    }`}
                    aria-label="Live time adjustment"
                  >
                    {[-5, -1, 1, 5].map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        onClick={() => onAdjustMinutes(delta)}
                        data-testid={`adjust-${delta > 0 ? `plus-${delta}` : `minus-${Math.abs(delta)}`}`}
                        title={`${delta > 0 ? 'Add' : 'Deduct'} ${Math.abs(delta)} minute${Math.abs(delta) === 1 ? '' : 's'} on ${adjustTargetDesc}`}
                        className={`inline-flex items-center gap-0.5 rounded-lg px-2.5 py-1.5 text-xs font-bold tabular-nums transition cursor-pointer ${
                          delta < 0
                            ? isDark
                              ? 'text-[#FF7A82] hover:bg-[#D7000F]/25'
                              : 'text-[#D7000F] hover:bg-[#FDE8EA]'
                            : isDark
                              ? 'text-emerald-300 hover:bg-emerald-500/20'
                              : 'text-emerald-800 hover:bg-emerald-100'
                        }`}
                      >
                        {delta < 0 ? (
                          <Minus className="h-3 w-3" />
                        ) : (
                          <Plus className="h-3 w-3" />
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
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-sm font-bold transition cursor-pointer ${
                  isDark
                    ? 'bg-[#D7000F]/25 text-[#FFD1D4] hover:bg-[#D7000F]/40 border border-[#D7000F]/70'
                    : 'bg-[#FDF0F1] text-[#D7000F] hover:bg-[#FADCE0] border border-[#D7000F]/50'
                }`}
              >
                <RotateCcw className="h-4 w-4" />
                Reset
              </button>
            </>
          )}
        </div>

        {/* Right: Projector Display Controls */}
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
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold transition cursor-pointer ${secondaryBtn}`}
          >
            {isPopupOpen ? (
              <span
                className="h-2 w-2 rounded-full bg-emerald-400 shrink-0"
                aria-hidden="true"
              />
            ) : (
              <ExternalLink className="h-4 w-4" />
            )}
            {isPopupOpen ? 'Pop-Out Live' : 'Pop-Out Display'}
          </button>

          <button
            type="button"
            onClick={onEnterFullscreen}
            data-testid="fullscreen-btn"
            title="Full-Screen Projector Mode hides all invigilator controls and reminders"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#004898] hover:bg-[#0058B8] px-4 py-2 text-xs sm:text-sm font-bold text-white border border-white/20 shadow-xs transition cursor-pointer"
          >
            <Maximize2 className="h-4 w-4" />
            Full-Screen Projector
          </button>
        </div>
      </div>

      {/* Expandable Scheduled Start Configurator (Check Pages at next :00, Start at next-next :00) */}
      {isIdle && showPreExamPanel && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleArmSubmit();
          }}
          className={`rounded-xl border p-3.5 ${
            isDark
              ? 'bg-[#001430] border-[#1D5396]'
              : 'bg-[#F5F8FC] border-[#C5D5E8]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 opacity-75 shrink-0" />
                <label
                  htmlFor="schedule-start-time-input"
                  className="text-xs font-semibold opacity-85"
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
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold tabular-nums ${
                  isDark
                    ? 'bg-[#001028] border-[#2868B5] text-white'
                    : 'bg-white border-[#B8CDE6] text-black'
                }`}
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
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                    isDark
                      ? 'bg-[#002E63] hover:bg-[#004088] text-[#EFBD2D] border border-[#2868B5]'
                      : 'bg-white hover:bg-[#EBF2FA] text-[#004898] border border-[#004898]/40'
                  }`}
                >
                  Timetable ({formatScheduleTime(exam.scheduledStart, clockFormat)})
                </button>
              )}
              <button
                type="button"
                data-testid="next-ready-preset-btn"
                onClick={applyNextReadyPreset}
                title="Announce Check Pages at the next :00 and start the exam at the next-next :00"
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                  isDark
                    ? 'bg-[#00295C] hover:bg-[#003A7D] text-[#EFBD2D] border border-[#2868B5]'
                    : 'bg-white hover:bg-[#EBF2FA] text-[#004898] border border-[#004898]/40'
                }`}
              >
                Next Ready ({formatClockTime(soonestStartMs, clockFormat, false)})
              </button>
              <button
                type="button"
                onClick={() => nudgeScheduledTime(1)}
                title="Push start time forward by 1 minute"
                className={`rounded-lg px-2 py-1 text-[11px] font-bold tabular-nums cursor-pointer ${
                  isDark
                    ? 'bg-[#00295C] hover:bg-[#003A7D] text-[#D7E8FC] border border-[#2868B5]'
                    : 'bg-white hover:bg-[#EBF2FA] text-[#004898] border border-[#C5D5E8]'
                }`}
              >
                +1m
              </button>
              <button
                type="button"
                onClick={() => nudgeScheduledTime(5)}
                title="Push start time forward by 5 minutes"
                className={`rounded-lg px-2 py-1 text-[11px] font-bold tabular-nums cursor-pointer ${
                  isDark
                    ? 'bg-[#00295C] hover:bg-[#003A7D] text-[#D7E8FC] border border-[#2868B5]'
                    : 'bg-white hover:bg-[#EBF2FA] text-[#004898] border border-[#C5D5E8]'
                }`}
              >
                +5m
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="submit"
                data-testid="confirm-arm-pre-exam-btn"
                className="rounded-lg bg-[#004898] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#0058B8] cursor-pointer"
              >
                Start Countdown
              </button>
              <button
                type="button"
                onClick={() => setShowPreExamPanel(false)}
                aria-label="Close schedule drawer"
                className={`rounded-lg p-1.5 cursor-pointer ${
                  isDark
                    ? 'text-[#9EC4F0] hover:bg-[#00295C] hover:text-white'
                    : 'text-slate-500 hover:bg-[#EBF2FA] hover:text-[#004898]'
                }`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {schedulePreview && (
            <div
              data-testid="schedule-preview-strip"
              className={`mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-1.5 text-xs ${
                schedulePreview.passed || (hasPreCues && schedulePreview.diffMs < 60_000)
                  ? isDark
                    ? 'bg-amber-950/35 border-[#EFBD2D]/40 text-[#FCE28A]'
                    : 'bg-[#FEF4D6] border-[#C59436]/60 text-[#8A5600]'
                  : isDark
                    ? 'bg-[#00214B] border-[#2868B5]/60 text-[#CFE4FF]'
                    : 'bg-white border-[#C5D5E8] text-[#00326E]'
              }`}
            >
              {schedulePreview.passed ? (
                <span>
                  Selected time has passed — click{' '}
                  <strong>Next Ready ({formatClockTime(soonestStartMs, clockFormat, false)})</strong>.
                </span>
              ) : hasPreCues && schedulePreview.diffMs < 60_000 ? (
                <span>
                  Under 1 min left — Check Pages ([PRE-1]) will be skipped. Use{' '}
                  <strong>Next Ready ({formatClockTime(soonestStartMs, clockFormat, false)})</strong> for
                  Check Pages at {formatClockTime(soonestStartMs - 60_000, clockFormat, false)}.
                </span>
              ) : (
                <span className="font-bold tabular-nums">
                  {hasPreCues && (
                    <>Check Pages at {formatClockTime(schedulePreview.pre1TimeMs, clockFormat, false)} · </>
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
            <p className="mt-2 text-xs font-semibold text-[#FF6B74]">{scheduleError}</p>
          )}
        </form>
      )}
    </div>
  );
}

