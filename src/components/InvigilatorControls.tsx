import { useMemo, useState } from 'react';
import {
  Clock,
  Columns2,
  ExternalLink,
  Maximize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Timer,
} from 'lucide-react';
import type { ExamItem, TimerSession } from '../types';
import {
  addMinutesToScheduleTime,
  formatScheduleTime,
  formatWyhkDate,
} from '../lib/languageUtils';
import { isSessionActive } from '../lib/timerEngine';

export type AdjustTarget = 'both' | 'board1' | 'board2';

interface InvigilatorControlsProps {
  exam: ExamItem | null;
  allExams: ExamItem[];
  session: TimerSession;
  dualMode: boolean;
  secondaryExam: ExamItem | null;
  secondarySession: TimerSession | null;
  suggestedConcurrentExam: ExamItem | null;
  adjustTarget: AdjustTarget;
  nowMs: number;
  theme: 'dark' | 'light';
  clockFormat: '24h' | '12h';
  hasPreCues: boolean;
  onToggleDualMode: () => void;
  onSelectSecondaryExam: (examId: string) => void;
  onSetAdjustTarget: (target: AdjustTarget) => void;
  onStartNow: () => void;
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

function getDefaultScheduledTime(nowMs: number, examScheduledStart?: string): string {
  if (examScheduledStart && /^\d{1,2}:\d{2}$/.test(examScheduledStart)) {
    const [h, m] = examScheduledStart.split(':').map(Number);
    const candidate = new Date(nowMs);
    candidate.setHours(h, m, 0, 0);
    if (candidate.getTime() > nowMs + 15_000) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }
  const target = new Date(nowMs + 5 * 60_000);
  const roundedMin = Math.ceil(target.getMinutes() / 5) * 5;
  target.setMinutes(roundedMin, 0, 0);
  return formatHHMMFromMs(target.getTime());
}

export function InvigilatorControls({
  exam,
  allExams,
  session,
  dualMode,
  secondaryExam,
  secondarySession,
  suggestedConcurrentExam,
  adjustTarget,
  nowMs,
  theme,
  clockFormat,
  hasPreCues,
  onToggleDualMode,
  onSelectSecondaryExam,
  onSetAdjustTarget,
  onStartNow,
  onArmPreExam,
  onPauseResume,
  onAdjustMinutes,
  onRequestReset,
  onEnterFullscreen,
  onOpenProjectorWindow,
}: InvigilatorControlsProps) {
  const isDark = theme === 'dark';
  const [showPreExamPanel, setShowPreExamPanel] = useState(false);
  const [preMode, setPreMode] = useState<'countdown' | 'clock'>('countdown');
  const [preMinutes, setPreMinutes] = useState<number>(2);
  const [scheduledTime, setScheduledTime] = useState<string>(() =>
    getDefaultScheduledTime(nowMs, exam?.scheduledStart),
  );
  const [scheduleError, setScheduleError] = useState<string>('');
  const [board2FormFilter, setBoard2FormFilter] = useState<string>('ALL');
  const [board2DateFilter, setBoard2DateFilter] = useState<string>('ALL');

  const availableForms = useMemo(() => {
    const set = new Set<string>();
    for (const e of allExams) {
      if (e.form) set.add(e.form);
    }
    return Array.from(set).sort();
  }, [allExams]);

  const availableBoard2Dates = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of allExams) {
      if (board2FormFilter !== 'ALL' && e.form !== board2FormFilter) continue;
      if (e.examDate && !map.has(e.examDate)) {
        const pretty = formatWyhkDate(e.examDate, true);
        map.set(e.examDate, e.examDay ? `${pretty} (${e.examDay})` : pretty);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [allExams, board2FormFilter]);

  const board2Options = useMemo(() => {
    return allExams.filter((e) => {
      if (exam && e.id === exam.id) return false;
      if (board2FormFilter !== 'ALL' && e.form !== board2FormFilter) return false;
      if (board2DateFilter !== 'ALL' && e.examDate !== board2DateFilter) return false;
      return true;
    });
  }, [allExams, exam, board2FormFilter, board2DateFilter]);

  const handleArmSubmit = () => {
    setScheduleError('');
    if (preMode === 'countdown') {
      const mins = Math.max(0.5, Number(preMinutes) || 2);
      onArmPreExam(Math.round(mins * 60_000));
      setShowPreExamPanel(false);
      return;
    }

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
        'Scheduled start time has already passed. Use "+15m Delay (E.2)" or "Next Minute" below.',
      );
      return;
    }
    onArmPreExam(diffMs, targetMs);
    setShowPreExamPanel(false);
  };

  const applyE2DelayPreset = () => {
    setScheduleError('');
    const baseSched = exam?.scheduledStart
      ? addMinutesToScheduleTime(exam.scheduledStart, 15)
      : null;
    if (baseSched) {
      const [h, m] = baseSched.split(':').map(Number);
      const candidate = new Date(nowMs);
      candidate.setHours(h, m, 0, 0);
      if (candidate.getTime() > nowMs + 10_000) {
        setScheduledTime(baseSched);
        return;
      }
    }
    const next15 = new Date(nowMs + 15 * 60_000);
    next15.setSeconds(0, 0);
    setScheduledTime(formatHHMMFromMs(next15.getTime()));
  };

  const applyNextMinutePreset = () => {
    setScheduleError('');
    const nextMin = new Date(nowMs + 60_000);
    nextMin.setSeconds(0, 0);
    if (nextMin.getTime() - nowMs < 15_000) {
      nextMin.setMinutes(nextMin.getMinutes() + 1);
    }
    setScheduledTime(formatHHMMFromMs(nextMin.getTime()));
  };

  const isBoard1Active = isSessionActive(session);
  const isBoard2Active = Boolean(dualMode && isSessionActive(secondarySession));
  const isAnyActive = isBoard1Active || isBoard2Active;
  const isAnyPaused =
    (isBoard1Active && session.isPaused) ||
    (isBoard2Active && Boolean(secondarySession?.isPaused));
  const isIdle = session.phase === 'IDLE' && (!dualMode || !secondarySession || secondarySession.phase === 'IDLE');

  const cardBg = isDark
    ? 'bg-[#001D44] border-[#1A5CA8]/70'
    : 'bg-white border-[#C5D5E8]';

  const secondaryBtn = isDark
    ? 'bg-[#002D63] hover:bg-[#003C82] text-white border border-[#2868B5]'
    : 'bg-[#F0F5FB] hover:bg-[#E1ECF8] text-[#004898] border border-[#B8CDE6]';

  return (
    <div className={`rounded-2xl border p-4 sm:p-5 shadow-xs space-y-3 ${cardBg}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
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
                  setScheduledTime(getDefaultScheduledTime(nowMs, exam?.scheduledStart));
                  setScheduleError('');
                  setShowPreExamPanel((v) => !v);
                }}
                data-testid="arm-pre-exam-toggle"
                title="Start a countdown before the exam begins or schedule an automatic start time"
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition cursor-pointer disabled:opacity-40 ${
                  showPreExamPanel ? 'bg-[#004898] text-white' : secondaryBtn
                }`}
              >
                <Timer className="h-4 w-4" />
                {hasPreCues ? 'Schedule Start' : 'Countdown to Start'}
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
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => onSetAdjustTarget(val)}
                          className={`rounded-lg px-2 py-1 transition cursor-pointer ${
                            adjustTarget === val
                              ? 'bg-[#004898] text-white'
                              : isDark
                                ? 'text-[#9EC4F0] hover:text-white'
                                : 'text-[#004898]/75 hover:text-[#004898]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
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

        {/* Right: Dual Boards Toggle + Projector Display Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleDualMode}
            data-testid="toggle-dual-boards-btn"
            title="Show two concurrent exams side-by-side (e.g. Form 1 + Form 2 in the same venue)"
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-bold transition cursor-pointer ${
              dualMode
                ? 'bg-[#C59436] hover:bg-[#AE7E24] text-white border border-[#EFBD2D]'
                : secondaryBtn
            }`}
          >
            <Columns2 className="h-4 w-4" />
            {dualMode ? 'Dual Boards: ON' : 'Dual Boards (2 Exams)'}
          </button>

          <button
            type="button"
            onClick={onOpenProjectorWindow}
            data-testid="popout-projector-btn"
            title="Opens a student-only display window you can drag onto an extended projector screen"
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold transition cursor-pointer ${secondaryBtn}`}
          >
            <ExternalLink className="h-4 w-4" />
            Pop-Out Display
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

      {/* Dual Board 2 Exam Picker Bar (Visible when Dual Boards is ON) */}
      {dualMode && (
        <div
          data-testid="dual-board-config-bar"
          className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 ${
            isDark
              ? 'bg-[#001430] border-[#C59436]/55'
              : 'bg-[#FDF9EE] border-[#C59436]/60'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider shrink-0 ${
                isDark ? 'text-[#EFBD2D]' : 'text-[#8A5600]'
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" />
              Board 2 Exam:
            </span>

            {availableForms.length > 0 && (
              <select
                aria-label="Filter Board 2 by Form"
                value={board2FormFilter}
                onChange={(e) => {
                  setBoard2FormFilter(e.target.value);
                  setBoard2DateFilter('ALL');
                }}
                className={`rounded-lg border px-2 py-1.5 text-xs font-bold cursor-pointer ${
                  isDark
                    ? 'bg-[#00285C] border-[#2868B5] text-white'
                    : 'bg-white border-[#C5D5E8] text-[#004898]'
                }`}
              >
                <option value="ALL">All Forms</option>
                {availableForms.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            )}

            {availableBoard2Dates.length > 0 && (
              <select
                aria-label="Filter Board 2 by Date"
                value={board2DateFilter}
                onChange={(e) => setBoard2DateFilter(e.target.value)}
                className={`rounded-lg border px-2 py-1.5 text-xs font-semibold cursor-pointer ${
                  isDark
                    ? 'bg-[#00285C] border-[#2868B5] text-white'
                    : 'bg-white border-[#C5D5E8] text-black'
                }`}
              >
                <option value="ALL">All Days</option>
                {availableBoard2Dates.map(([iso, label]) => (
                  <option key={iso} value={iso}>
                    {label}
                  </option>
                ))}
              </select>
            )}

            <select
              aria-label="Select Board 2 Exam"
              data-testid="secondary-exam-selector"
              value={secondaryExam?.id ?? ''}
              onChange={(e) => onSelectSecondaryExam(e.target.value)}
              className={`min-w-[200px] flex-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                isDark
                  ? 'bg-[#00285C] border-[#2868B5] text-white'
                  : 'bg-white border-[#C5D5E8] text-black'
              }`}
            >
              {secondaryExam && !board2Options.some((o) => o.id === secondaryExam.id) && (
                <option value={secondaryExam.id}>
                  {secondaryExam.examDate ? `[${formatWyhkDate(secondaryExam.examDate, true)}] ` : ''}
                  {secondaryExam.subject} ({secondaryExam.duration}m)
                </option>
              )}
              {board2Options.map((item) => {
                const datePrefix = item.examDate ? formatWyhkDate(item.examDate, true) : '';
                const timePrefix = item.scheduledStart
                  ? formatScheduleTime(item.scheduledStart, clockFormat)
                  : '';
                const slot = [datePrefix, timePrefix].filter(Boolean).join(' ');
                return (
                  <option key={item.id} value={item.id}>
                    {slot ? `[${slot}] ` : ''}
                    {item.subject} ({item.duration}m
                    {item.venue ? ` • ${item.venue.split(',')[0]}` : ''})
                  </option>
                );
              })}
            </select>
          </div>

          {suggestedConcurrentExam && suggestedConcurrentExam.id !== secondaryExam?.id && (
            <button
              type="button"
              onClick={() => onSelectSecondaryExam(suggestedConcurrentExam.id)}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold bg-[#004898] hover:bg-[#0058B8] text-white cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#EFBD2D]" />
              Pair Concurrent: {suggestedConcurrentExam.subject}
            </button>
          )}
        </div>
      )}

      {/* Expandable Pre-Exam Countdown / Scheduled Start Configurator */}
      {isIdle && showPreExamPanel && (
        <div
          className={`rounded-xl border p-4 ${
            isDark
              ? 'bg-[#001430] border-[#1D5396]'
              : 'bg-[#F5F8FC] border-[#C5D5E8]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPreMode('countdown')}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                  preMode === 'countdown'
                    ? 'bg-[#004898] text-white'
                    : isDark
                      ? 'bg-[#00295C] text-[#C4DCF8]'
                      : 'bg-white text-[#004898] border border-[#C5D5E8]'
                }`}
              >
                Countdown Minutes
              </button>
              <button
                type="button"
                onClick={() => setPreMode('clock')}
                className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                  preMode === 'clock'
                    ? 'bg-[#004898] text-white'
                    : isDark
                      ? 'bg-[#00295C] text-[#C4DCF8]'
                      : 'bg-white text-[#004898] border border-[#C5D5E8]'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                Scheduled Start Time
              </button>
            </div>

            {preMode === 'countdown' ? (
              <div className="flex flex-wrap items-center gap-2">
                {[1, 2, 5, 10].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPreMinutes(m)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold tabular-nums cursor-pointer ${
                      preMinutes === m
                        ? 'bg-[#004898] text-white'
                        : isDark
                          ? 'bg-[#00295C] text-[#D7E8FC] hover:bg-[#003A7D]'
                          : 'bg-white text-[#004898] border border-[#C5D5E8] hover:bg-[#EBF2FA]'
                    }`}
                  >
                    {m}m
                  </button>
                ))}
                <input
                  type="number"
                  min={0.5}
                  max={60}
                  step={0.5}
                  value={preMinutes}
                  onChange={(e) => setPreMinutes(Number(e.target.value))}
                  className={`w-20 rounded-lg border px-2.5 py-1 text-xs font-semibold tabular-nums ${
                    isDark
                      ? 'bg-[#001028] border-[#2868B5] text-white'
                      : 'bg-white border-[#B8CDE6] text-black'
                  }`}
                />
                <span className="text-xs opacity-80">min before start</span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs font-semibold opacity-80">Start at:</label>
                <input
                  type="time"
                  value={scheduledTime}
                  onChange={(e) => setScheduledTime(e.target.value)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold tabular-nums ${
                    isDark
                      ? 'bg-[#001028] border-[#2868B5] text-white'
                      : 'bg-white border-[#B8CDE6] text-black'
                  }`}
                />
                {exam?.scheduledStart && (
                  <button
                    type="button"
                    onClick={() => {
                      setScheduleError('');
                      setScheduledTime(exam.scheduledStart);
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
                  onClick={applyE2DelayPreset}
                  title="Handbook E.2 delayed start (+15 minutes)"
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                    isDark
                      ? 'bg-[#C59436]/25 hover:bg-[#C59436]/40 text-[#FCE28A] border border-[#C59436]/60'
                      : 'bg-[#FEF4D6] hover:bg-[#FDE9B0] text-[#8A5600] border border-[#C59436]'
                  }`}
                >
                  +15m Delay (E.2)
                </button>
                <button
                  type="button"
                  onClick={applyNextMinutePreset}
                  title="Snap start to the next clean :00 minute boundary"
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                    isDark
                      ? 'bg-[#00295C] hover:bg-[#003A7D] text-[#D7E8FC] border border-[#2868B5]'
                      : 'bg-white hover:bg-[#EBF2FA] text-[#004898] border border-[#C5D5E8]'
                  }`}
                >
                  Next Min (:00)
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleArmSubmit}
              data-testid="confirm-arm-pre-exam-btn"
              className="rounded-lg bg-[#004898] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#0058B8] cursor-pointer"
            >
              Start Countdown
            </button>
          </div>
          {scheduleError && (
            <p className="mt-2 text-xs font-semibold text-[#FF6B74]">{scheduleError}</p>
          )}
          <p className={`mt-2 text-xs ${isDark ? 'text-[#9EC4F0]' : 'text-slate-600'}`}>
            Starts a pre-exam countdown and unlocks browser audio immediately. Scheduled pre-exam cues (such as Check Pages 1 min before start) will play automatically before the exam begins.
          </p>
        </div>
      )}
    </div>
  );
}
