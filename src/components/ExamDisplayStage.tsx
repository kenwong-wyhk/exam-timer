import { useEffect, useState, type FormEvent } from 'react';
import { Check, Pause, Pencil, Play, SkipForward, Square, Volume2, X } from 'lucide-react';
import type {
  AnnouncementState,
  ExamItem,
  ExtensionNotice,
  ResolvedLanguage,
  TimerSession,
} from '../types';
import { computeMinutesBetween } from '../lib/csvParser';
import {
  formatClockTime,
  formatCountdown,
  formatExamBoardLabels,
} from '../lib/languageUtils';
import { getTimerMetrics, type UrgencyLevel } from '../lib/timerEngine';
import { applyQuickExamEdit } from '../lib/uxHelpers';

interface ExamDisplayStageProps {
  exam: ExamItem | null;
  session: TimerSession;
  dualMode?: boolean;
  secondaryExam?: ExamItem | null;
  secondarySession?: TimerSession | null;
  nowMs: number;
  announcement: AnnouncementState;
  theme: 'dark' | 'light';
  clockFormat: '24h' | '12h';
  resolvedLanguage: ResolvedLanguage;
  secondaryResolvedLanguage?: ResolvedLanguage;
  extensionNotice?: ExtensionNotice | null;
  /** When false (default), hides live announcement script banner on screen */
  showAnnouncementCaptions?: boolean;
  projectorMode: boolean;
  /** When true (Pop-Out Student Window or Projector Mode), hides ALL invigilator controls */
  studentOnly?: boolean;
  onSkipPause?: () => void;
  onPauseResumeSpeech?: () => void;
  onStopCurrentSpeaking?: () => void;
  onStopSpeaking?: () => void;
  onQuickEditExam?: (exam: ExamItem) => void;
}

function getStatusPill(
  session: TimerSession,
  urgencyLevel: UrgencyLevel,
  isDark: boolean,
  isChinese: boolean,
): { label: string; className: string } | null {
  if (session.phase === 'IDLE' || session.phase === 'PRE_EXAM') {
    return null;
  }
  if (session.isPaused) {
    return {
      label: isChinese
        ? '計時已暫停 · 完結時間將順延'
        : 'TIMER PAUSED — END TIME WILL BE EXTENDED',
      className: isDark
        ? 'bg-[#EFBD2D] text-[#001836] border-[#FCE28A]'
        : 'bg-[#C59436] text-white border-[#8A5600]',
    };
  }
  if (session.phase === 'READING') {
    return {
      label: isChinese ? '閱讀時間 · 切勿作答' : 'READING TIME — DO NOT WRITE',
      className: isDark
        ? 'bg-[#004898] text-white border-[#7BB4F8]'
        : 'bg-[#004898] text-white border-[#003570]',
    };
  }
  if (session.phase === 'FINISHED' || urgencyLevel === 'ended') {
    return {
      label: isChinese
        ? '考試完結 · 停止作答 · 請放下所有文具'
        : 'TIME IS UP — STOP WORKING · PENS DOWN',
      className: 'bg-[#D7000F] text-white border-[#FF8A92]',
    };
  }
  if (session.phase === 'WRITING' && urgencyLevel === 'critical-5') {
    return {
      label: isChinese ? '最後 5 分鐘 · FINAL 5 MIN' : 'FINAL 5 MINUTES',
      className: isDark
        ? 'bg-[#D7000F]/35 text-[#FFD6D9] border-[#FF5A65]/80'
        : 'bg-[#D7000F] text-white border-[#D7000F]',
    };
  }
  if (session.phase === 'WRITING' && urgencyLevel === 'warning-15') {
    return {
      label: isChinese ? '最後 15 分鐘 · FINAL 15 MIN' : 'FINAL 15 MINUTES',
      className: isDark
        ? 'bg-[#C59436]/30 text-[#FCE28A] border-[#EFBD2D]/70'
        : 'bg-[#FEF4D6] text-[#8A5600] border-[#8A5600]',
    };
  }
  return null;
}

function getCountdownColor(
  session: TimerSession,
  urgencyLevel: UrgencyLevel,
  isDark: boolean,
): string {
  if (
    session.phase === 'FINISHED' ||
    urgencyLevel === 'ended' ||
    urgencyLevel === 'critical-5'
  ) {
    return isDark ? 'text-[#FF5A65]' : 'text-[#D7000F]';
  }
  if (session.isPaused) {
    return isDark ? 'text-[#FCE28A]' : 'text-[#8A5600]';
  }
  if (session.phase === 'WRITING' && urgencyLevel === 'warning-15') {
    return isDark ? 'text-[#EFBD2D]' : 'text-[#8A5600]';
  }
  if (session.phase === 'READING' || session.phase === 'PRE_EXAM') {
    return isDark ? 'text-[#7BB4F8]' : 'text-[#004898]';
  }
  return isDark ? 'text-white' : 'text-black';
}

function getProgressFill(
  session: TimerSession,
  urgencyLevel: UrgencyLevel,
  isDark: boolean,
): string {
  if (
    session.phase === 'FINISHED' ||
    urgencyLevel === 'ended' ||
    urgencyLevel === 'critical-5'
  ) {
    return 'bg-[#D7000F]';
  }
  if (session.isPaused) {
    return isDark ? 'bg-[#EFBD2D]' : 'bg-[#8A5600]';
  }
  if (session.phase === 'WRITING' && urgencyLevel === 'warning-15') {
    return isDark ? 'bg-[#EFBD2D]' : 'bg-[#B47800]';
  }
  if (session.phase === 'READING') {
    return isDark ? 'bg-[#7BB4F8]' : 'bg-[#004898]';
  }
  return isDark ? 'bg-[#3B8CE8]' : 'bg-[#004898]';
}

interface IndependentCountdownTileProps {
  exam: ExamItem;
  session: TimerSession;
  nowMs: number;
  isDark: boolean;
  projectorMode: boolean;
  boardIndex: 1 | 2;
  isChinese: boolean;
}

/**
 * Compact top-half countdown tile used ONLY when Dual Boards have different durations,
 * keeping Real Time + Remaining Time cleanly inside the top 50% vertical half.
 */
function IndependentCountdownTile({
  exam,
  session,
  nowMs,
  isDark,
  projectorMode,
  boardIndex,
  isChinese,
}: IndependentCountdownTileProps) {
  const metrics = getTimerMetrics(session, exam, nowMs);
  const { formLabel, subjectLabel } = formatExamBoardLabels(exam);
  const statusPill = getStatusPill(session, metrics.urgencyLevel, isDark, isChinese);
  const countdownColor = getCountdownColor(session, metrics.urgencyLevel, isDark);
  const progressFill = getProgressFill(session, metrics.urgencyLevel, isDark);

  const marker15Pct =
    session.phase === 'WRITING' && metrics.phaseTotalMs > 15 * 60_000
      ? ((metrics.phaseTotalMs - 15 * 60_000) / metrics.phaseTotalMs) * 100
      : null;
  const marker5Pct =
    session.phase === 'WRITING' && metrics.phaseTotalMs > 5 * 60_000
      ? ((metrics.phaseTotalMs - 5 * 60_000) / metrics.phaseTotalMs) * 100
      : null;

  const accentBorder =
    boardIndex === 1
      ? isDark
        ? 'border-t-[#3B8CE8]'
        : 'border-t-[#004898]'
      : isDark
        ? 'border-t-[#EFBD2D]'
        : 'border-t-[#C59436]';

  return (
    <div
      className={`flex flex-col items-center justify-center rounded-2xl border border-t-4 ${accentBorder} ${
        projectorMode ? 'px-4 py-[1.6vh] sm:px-6' : 'px-3 py-2.5'
      } ${
        isDark
          ? 'bg-[#001633]/80 border-[#1C4D8C]'
          : 'bg-[#F5F8FC] border-[#D5E1EF]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-center gap-2 mb-1 w-full">
        <span
          className={`font-bold truncate max-w-full leading-normal py-0.5 ${
            projectorMode ? 'projector-label' : 'text-xs sm:text-sm'
          } ${
            boardIndex === 1
              ? isDark
                ? 'text-[#9EC6F5]'
                : 'text-[#004898]'
              : isDark
                ? 'text-[#FCE28A]'
                : 'text-[#8A5600]'
          }`}
        >
          {formLabel ? `${formLabel} · ${subjectLabel}` : subjectLabel}
        </span>
        {statusPill && (
          <span
            className={`rounded-full border font-bold uppercase tracking-wide transition-colors duration-300 ${
              projectorMode
                ? 'px-3.5 py-0.5 text-sm sm:text-base lg:text-lg'
                : 'px-2.5 py-0.5 text-[11px]'
            } ${statusPill.className}`}
          >
            {statusPill.label}
          </span>
        )}
      </div>

      <div
        data-testid={`board-countdown-${boardIndex}`}
        className={`tabular-nums font-wyhk-display font-extrabold select-none transition-colors duration-300 ${
          projectorMode ? 'countdown-dual-col-projector' : 'countdown-dual-col'
        } ${countdownColor}`}
      >
        {formatCountdown(metrics.phaseRemainingMs)}
      </div>

      <div
        className={`relative w-full overflow-hidden rounded-full ${
          projectorMode ? 'mt-1.5 h-3 sm:h-3.5' : 'mt-1.5 h-2'
        } ${isDark ? 'bg-[#002452]' : 'bg-[#DDE7F3]'}`}
      >
        <div
          className={`h-full rounded-full transition-all duration-300 ${progressFill}`}
          style={{ width: `${metrics.progressPercent}%` }}
        />
        {marker15Pct !== null && (
          <div
            className={`absolute top-0 bottom-0 w-1.5 bg-[#EFBD2D] ring-1 ${
              isDark ? 'ring-black/40' : 'ring-white/80'
            }`}
            style={{ left: `${marker15Pct}%` }}
          />
        )}
        {marker5Pct !== null && (
          <div
            className={`absolute top-0 bottom-0 w-1.5 bg-[#D7000F] ring-1 ${
              isDark ? 'ring-black/40' : 'ring-white/80'
            }`}
            style={{ left: `${marker5Pct}%` }}
          />
        )}
      </div>
    </div>
  );
}

interface ExamBoardCardProps {
  exam: ExamItem | null;
  session: TimerSession;
  nowMs: number;
  isDark: boolean;
  clockFormat: '24h' | '12h';
  projectorMode: boolean;
  isDual: boolean;
  boardIndex: 1 | 2;
  studentOnly: boolean;
  isChinese: boolean;
  onQuickEditExam?: (exam: ExamItem) => void;
}

function toInputHHMM(value: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : value;
}

function ExamBoardCard({
  exam,
  session,
  nowMs,
  isDark,
  clockFormat,
  projectorMode,
  isDual,
  boardIndex,
  studentOnly,
  isChinese,
  onQuickEditExam,
}: ExamBoardCardProps) {
  const allowInlineEdit = Boolean(!projectorMode && !studentOnly && onQuickEditExam && exam);
  const canEditSchedule = session.phase === 'IDLE';
  const [isEditing, setIsEditing] = useState(false);
  const [formDraft, setFormDraft] = useState('');
  const [subjectDraft, setSubjectDraft] = useState('');
  const [startDraft, setStartDraft] = useState('');
  const [endDraft, setEndDraft] = useState('');
  const [editError, setEditError] = useState('');

  useEffect(() => {
    setIsEditing(false);
    setEditError('');
  }, [exam?.id, allowInlineEdit]);

  const metrics = getTimerMetrics(session, exam, nowMs);
  const startText =
    metrics.displayStartTimeMs !== null
      ? formatClockTime(metrics.displayStartTimeMs, clockFormat, false)
      : '--:--';
  const endText =
    metrics.displayEndTimeMs !== null
      ? formatClockTime(metrics.displayEndTimeMs, clockFormat, false)
      : '--:--';
  const adjustmentMins = Math.round(session.totalAdjustmentMs / 60_000);
  const pausedMins = Math.round((session.totalPausedMs ?? 0) / 60_000);

  if (!exam) {
    return (
      <div
        className={`flex items-center justify-center rounded-2xl border border-dashed p-6 text-sm h-full ${
          isDark
            ? 'border-[#1D5396] bg-[#001430]/50 text-[#89B3E6]'
            : 'border-[#C5D5E8] bg-[#F5F8FC] text-slate-500'
        }`}
      >
        {studentOnly
          ? isChinese
            ? '等待試場設定⋯⋯'
            : 'Standby'
          : boardIndex === 2
            ? 'Select a second exam for Board 2'
            : 'No exam selected'}
      </div>
    );
  }

  const { formLabel, subjectLabel } = formatExamBoardLabels(exam);
  const subjectLen = subjectLabel.length;

  const openEditor = () => {
    setFormDraft(exam.form);
    setSubjectDraft(subjectLabel);
    setStartDraft(toInputHHMM(exam.scheduledStart));
    setEndDraft(toInputHHMM(exam.scheduledEnd));
    setEditError('');
    setIsEditing(true);
  };

  const handleSaveEdit = (e: FormEvent) => {
    e.preventDefault();
    if (!onQuickEditExam) return;
    const res = applyQuickExamEdit(
      exam,
      {
        form: formDraft,
        subjectLabel: subjectDraft,
        scheduledStart: startDraft,
        scheduledEnd: endDraft,
      },
      canEditSchedule,
    );
    if (!res.ok) {
      setEditError(res.error);
      return;
    }
    onQuickEditExam(res.exam);
    setIsEditing(false);
  };

  const liveDuration = canEditSchedule ? computeMinutesBetween(startDraft, endDraft) : null;

  const dualAccentBorder = isDual
    ? boardIndex === 1
      ? isDark
        ? 'border-t-4 border-t-[#3B8CE8]'
        : 'border-t-4 border-t-[#004898]'
      : isDark
        ? 'border-t-4 border-t-[#EFBD2D]'
        : 'border-t-4 border-t-[#C59436]'
    : '';

  const formSizeClass = projectorMode
    ? isDual
      ? 'board-form-projector-dual'
      : 'board-form-projector-single'
    : isDual
      ? 'board-form-console-dual'
      : 'board-form-console-single';

  const subjectSizeClass = projectorMode
    ? isDual
      ? subjectLen > 28
        ? 'board-subject-projector-dual-lg'
        : subjectLen > 16
          ? 'board-subject-projector-dual-md'
          : 'board-subject-projector-dual'
      : subjectLen > 32
        ? 'board-subject-projector-single-lg'
        : subjectLen > 20
          ? 'board-subject-projector-single-md'
          : 'board-subject-projector-single'
    : isDual
      ? subjectLen > 28
        ? 'board-subject-console-dual-lg'
        : 'board-subject-console-dual'
      : subjectLen > 32
        ? 'board-subject-console-single-lg'
        : 'board-subject-console-single';

  const timeSizeClass = projectorMode
    ? isDual
      ? 'board-time-projector-dual'
      : 'board-time-projector-single'
    : isDual
      ? 'board-time-console-dual'
      : 'board-time-console-single';

  const endTimeColorClass =
    session.phase === 'FINISHED' ||
    metrics.urgencyLevel === 'ended' ||
    metrics.urgencyLevel === 'critical-5'
      ? isDark
        ? 'text-[#FF5A65]'
        : 'text-[#D7000F]'
      : session.phase === 'WRITING' && metrics.urgencyLevel === 'warning-15'
        ? isDark
          ? 'text-[#EFBD2D]'
          : 'text-[#8A5600]'
        : isDark
          ? 'text-white'
          : 'text-black';

  const editInputCls = `w-full rounded-lg border px-2.5 py-1.5 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#EFBD2D] ${
    isDark
      ? 'bg-[#001028] border-[#2868B5] text-white placeholder:text-[#7DA4D4]'
      : 'bg-white border-[#B8CDE6] text-black placeholder:text-slate-400'
  }`;

  return (
    <div
      data-testid={`exam-board-${boardIndex}`}
      className={`relative flex flex-col items-center justify-center text-center rounded-2xl border h-full ${dualAccentBorder} ${
        projectorMode
          ? isDual
            ? 'px-[2vw] py-[1.8vh]'
            : 'px-[3vw] py-[2vh]'
          : 'px-5 py-4 sm:px-7 sm:py-5'
      } ${
        isDark
          ? 'bg-[#00142E]/92 border-[#1C4D8C]'
          : 'bg-[#F5F8FC] border-[#D5E1EF]'
      }`}
    >
      {allowInlineEdit && !isEditing && (
        <button
          type="button"
          onClick={openEditor}
          data-testid={`quick-edit-board-${boardIndex}`}
          aria-label={`Edit Board ${boardIndex} exam info`}
          title="Edit exam info"
          className={`absolute top-2.5 right-2.5 inline-flex h-7 w-7 items-center justify-center rounded-lg border transition cursor-pointer ${
            isDark
              ? 'bg-[#002452]/80 border-[#2868B5]/60 text-[#9EC6F5] hover:bg-[#00397A] hover:text-white'
              : 'bg-white/90 border-[#C5D5E8] text-[#004898]/75 hover:bg-[#EBF2FA] hover:text-[#004898]'
          }`}
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
      )}

      {allowInlineEdit && isEditing ? (
        <form
          onSubmit={handleSaveEdit}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setIsEditing(false);
            }
          }}
          data-testid={`quick-edit-form-${boardIndex}`}
          className="w-full max-w-xl mx-auto text-left space-y-2.5"
        >
          <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-2">
            <div>
              <label
                htmlFor={`quick-form-${boardIndex}`}
                className={`block text-[11px] font-bold uppercase tracking-wider mb-1 ${
                  isDark ? 'text-[#9EC4F0]' : 'text-[#004898]'
                }`}
              >
                Form
              </label>
              <input
                id={`quick-form-${boardIndex}`}
                type="text"
                value={formDraft}
                onChange={(e) => {
                  setEditError('');
                  setFormDraft(e.target.value);
                }}
                placeholder="e.g. F5"
                className={editInputCls}
              />
            </div>
            <div>
              <label
                htmlFor={`quick-subject-${boardIndex}`}
                className={`block text-[11px] font-bold uppercase tracking-wider mb-1 ${
                  isDark ? 'text-[#9EC4F0]' : 'text-[#004898]'
                }`}
              >
                Subject / Paper
              </label>
              <input
                id={`quick-subject-${boardIndex}`}
                type="text"
                autoFocus
                value={subjectDraft}
                onChange={(e) => {
                  setEditError('');
                  setSubjectDraft(e.target.value);
                }}
                placeholder="Subject / Paper name"
                className={editInputCls}
              />
            </div>
          </div>

          {canEditSchedule ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor={`quick-start-${boardIndex}`}
                  className={`text-xs font-semibold ${
                    isDark ? 'text-[#9EC4F0]' : 'text-slate-600'
                  }`}
                >
                  Start:
                </label>
                <input
                  id={`quick-start-${boardIndex}`}
                  type="time"
                  value={startDraft}
                  onChange={(e) => {
                    setEditError('');
                    setStartDraft(e.target.value);
                  }}
                  className={`rounded-lg border px-2 py-1 text-xs font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#EFBD2D] ${
                    isDark
                      ? 'bg-[#001028] border-[#2868B5] text-white'
                      : 'bg-white border-[#B8CDE6] text-black'
                  }`}
                />
              </div>
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor={`quick-end-${boardIndex}`}
                  className={`text-xs font-semibold ${
                    isDark ? 'text-[#9EC4F0]' : 'text-slate-600'
                  }`}
                >
                  End:
                </label>
                <input
                  id={`quick-end-${boardIndex}`}
                  type="time"
                  value={endDraft}
                  onChange={(e) => {
                    setEditError('');
                    setEndDraft(e.target.value);
                  }}
                  className={`rounded-lg border px-2 py-1 text-xs font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-[#EFBD2D] ${
                    isDark
                      ? 'bg-[#001028] border-[#2868B5] text-white'
                      : 'bg-white border-[#B8CDE6] text-black'
                  }`}
                />
              </div>
              {liveDuration !== null && liveDuration > 0 && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                    isDark
                      ? 'bg-[#00295C] text-[#FCE28A]'
                      : 'bg-[#EBF2FA] text-[#004898]'
                  }`}
                >
                  {liveDuration} min
                </span>
              )}
            </div>
          ) : (
            <div
              className={`text-xs ${isDark ? 'text-[#9EC4F0]' : 'text-slate-600'}`}
            >
              <span className="font-semibold tabular-nums">
                {startText} – {endText}
              </span>{' '}
              <span className="opacity-75">
                (Start/End locked after start — use ±1m / ±5m)
              </span>
            </div>
          )}

          {editError && (
            <p className="text-xs font-semibold text-[#FF6B74]">{editError}</p>
          )}

          <div className="flex items-center justify-end gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                isDark
                  ? 'bg-[#00295C] hover:bg-[#003A7D] text-[#D7E8FC]'
                  : 'bg-white hover:bg-[#EBF2FA] text-[#004898] border border-[#C5D5E8]'
              }`}
            >
              <X className="h-3.5 w-3.5" />
              Cancel
            </button>
            <button
              type="submit"
              data-testid={`quick-save-board-${boardIndex}`}
              className="inline-flex items-center gap-1 rounded-lg bg-[#004898] hover:bg-[#0058B8] px-3 py-1 text-xs font-bold text-white transition cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              Save
            </button>
          </div>
        </form>
      ) : (
        /* Clean Centered Exam Details: Form, Subject, Start – End Time */
        <div
          className={`w-full flex flex-col items-center justify-center ${
            projectorMode
              ? isDual
                ? 'gap-[1.2vh] min-h-0'
                : 'gap-[1.4vh] min-h-0'
              : 'space-y-1.5 sm:space-y-2'
          }`}
        >
          <div className="flex flex-wrap items-baseline justify-center gap-x-3 gap-y-1">
            <div
              className={`font-wyhk-display font-bold tracking-tight ${formSizeClass} ${
                isDual
                  ? boardIndex === 1
                    ? isDark
                      ? 'text-[#7BB4F8]'
                      : 'text-[#004898]'
                    : isDark
                      ? 'text-[#EFBD2D]'
                      : 'text-[#8A5600]'
                  : isDark
                    ? 'text-[#EFBD2D]'
                    : 'text-[#004898]'
              }`}
            >
              {formLabel || exam.examType}
            </div>
            <span
              className={`font-semibold tabular-nums ${
                projectorMode ? 'projector-duration' : 'text-sm sm:text-base xl:text-lg'
              } ${isDark ? 'text-[#89B3E6]' : 'text-slate-600'}`}
            >
              · {exam.duration} min
              {exam.readingTime > 0 ? ` + ${exam.readingTime}m reading` : ''}
              {adjustmentMins !== 0 && session.phase !== 'IDLE'
                ? ` (${adjustmentMins > 0 ? `+${adjustmentMins}` : adjustmentMins}m)`
                : ''}
              {pausedMins > 0 && session.phase !== 'IDLE'
                ? ` · +${pausedMins}m paused`
                : ''}
            </span>
          </div>

          <div
            className={`font-bold break-words ${
              projectorMode ? 'pb-0.5' : 'leading-normal pb-0.5'
            } ${subjectSizeClass} ${isDark ? 'text-white' : 'text-black'}`}
            title={exam.subject}
          >
            {subjectLabel}
          </div>

          <div
            data-testid={boardIndex === 2 ? 'end-time-display-2' : 'end-time-display'}
            className={`tabular-nums font-wyhk-display font-bold flex flex-wrap items-baseline justify-center gap-x-2.5 ${
              projectorMode ? 'pt-[0.3vh]' : 'pt-0.5'
            } ${timeSizeClass} ${isDark ? 'text-[#CFE4FF]' : 'text-slate-800'}`}
          >
            {session.phase === 'IDLE' && metrics.displayStartTimeMs !== null && (
              <span
                className={`font-sans font-semibold uppercase tracking-wider ${
                  projectorMode ? 'projector-label' : 'text-xs sm:text-sm'
                } ${isDark ? 'text-[#89B3E6]' : 'text-slate-500'}`}
              >
                {isChinese ? '預定' : 'Scheduled'}
              </span>
            )}
            <span data-testid={boardIndex === 2 ? 'start-time-display-2' : 'start-time-display'}>
              {startText}
            </span>
            <span className="opacity-45">–</span>
            <span className={endTimeColorClass}>{endText}</span>
          </div>
        </div>
      )}
    </div>
  );
}

export function ExamDisplayStage({
  exam,
  session,
  dualMode = false,
  secondaryExam = null,
  secondarySession = null,
  nowMs,
  announcement,
  theme,
  clockFormat,
  resolvedLanguage,
  secondaryResolvedLanguage,
  extensionNotice = null,
  showAnnouncementCaptions = false,
  projectorMode,
  studentOnly = false,
  onSkipPause,
  onPauseResumeSpeech,
  onStopCurrentSpeaking,
  onStopSpeaking,
  onQuickEditExam,
}: ExamDisplayStageProps) {
  const isDark = theme === 'dark';
  const metrics = getTimerMetrics(session, exam, nowMs);
  const isChinese = resolvedLanguage !== 'en';
  const isBoard2Chinese = (secondaryResolvedLanguage ?? resolvedLanguage) !== 'en';

  const activeDual = Boolean(dualMode && secondaryExam && secondarySession);
  const metrics2 = activeDual
    ? getTimerMetrics(secondarySession!, secondaryExam, nowMs)
    : null;

  const hasIndependentCountdowns = Boolean(
    activeDual &&
      metrics2 &&
      (secondarySession!.phase !== session.phase ||
        secondarySession!.isPaused !== session.isPaused ||
        Math.abs(metrics2.phaseRemainingMs - metrics.phaseRemainingMs) > 1500),
  );

  const wallClockText = formatClockTime(nowMs, clockFormat, true);
  const countdownText = formatCountdown(metrics.phaseRemainingMs);
  const statusPill = getStatusPill(session, metrics.urgencyLevel, isDark, isChinese);
  const countdownColorClass = getCountdownColor(session, metrics.urgencyLevel, isDark);
  const progressFillClass = getProgressFill(session, metrics.urgencyLevel, isDark);

  const marker15Pct =
    session.phase === 'WRITING' && metrics.phaseTotalMs > 15 * 60_000
      ? ((metrics.phaseTotalMs - 15 * 60_000) / metrics.phaseTotalMs) * 100
      : null;
  const marker5Pct =
    session.phase === 'WRITING' && metrics.phaseTotalMs > 5 * 60_000
      ? ((metrics.phaseTotalMs - 5 * 60_000) / metrics.phaseTotalMs) * 100
      : null;

  const isAnnouncing = Boolean(showAnnouncementCaptions && announcement.activeCueId);
  const showExtensionBanner = Boolean(
    extensionNotice && nowMs < extensionNotice.expiresAtMs,
  );

  const wallClockClass = projectorMode
    ? hasIndependentCountdowns
      ? 'clock-projector-dual-split'
      : 'clock-projector'
    : hasIndependentCountdowns
      ? 'clock-hero-dual-split'
      : 'clock-hero';

  const countdownHeading =
    session.phase === 'IDLE'
      ? isChinese
        ? '考試時間'
        : 'Exam Duration'
      : session.phase === 'PRE_EXAM'
        ? isChinese
          ? '距離開考'
          : 'Starts In'
        : session.phase === 'READING'
          ? isChinese
            ? '閱讀時間尚餘'
            : 'Reading Time'
          : isChinese
            ? '尚餘時間'
            : 'Remaining Time';

  const anyFinished =
    session.phase === 'FINISHED' ||
    Boolean(activeDual && secondarySession?.phase === 'FINISHED');
  const anyPaused =
    session.isPaused ||
    Boolean(activeDual && secondarySession?.isPaused);

  return (
    <div
      className={`relative overflow-hidden flex flex-col ${
        projectorMode
          ? 'h-screen h-dvh w-full px-[3vw] py-[2vh] gap-[2vh]'
          : 'flex-1 justify-between gap-4 lg:gap-5 rounded-2xl border px-5 py-4 sm:px-8 sm:py-6 shadow-xs'
      } ${
        isDark
          ? projectorMode
            ? 'stage-surface-dark text-white'
            : `stage-surface-dark text-white ${
                session.phase === 'FINISHED' ? 'border-[#D7000F]/80' : 'border-[#194A87]'
              }`
          : projectorMode
            ? 'stage-surface-light text-black'
            : `stage-surface-light text-black ${
                session.phase === 'FINISHED' ? 'border-[#D7000F]/80' : 'border-[#D0DCEB]'
              }`
      }`}
    >
      {/* Subtle WYHK Top Hairline Accent — phase-responsive (Finished Red / Paused Gold / Standard Royal Blue + Cross Red) */}
      {anyFinished ? (
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-1.5 bg-[#D7000F] transition-colors duration-300"
          aria-hidden="true"
        />
      ) : anyPaused ? (
        <div
          className={`pointer-events-none absolute inset-x-0 top-0 h-1.5 transition-colors duration-300 ${
            isDark ? 'bg-[#EFBD2D]' : 'bg-[#C59436]'
          }`}
          aria-hidden="true"
        />
      ) : (
        <div className="pointer-events-none absolute inset-x-0 top-0 flex h-1" aria-hidden="true">
          <div className="h-full flex-1 bg-[#004898]" />
          <div className="h-full w-24 sm:w-40 bg-[#D7000F]" />
        </div>
      )}

      {/* Temporary Student-Facing Extension Confirmation Strip (Overlays cleanly, zero layout jump) */}
      {showExtensionBanner && extensionNotice && (
        <div
          data-testid="extension-notice-banner"
          className={`pointer-events-none absolute inset-x-[3vw] top-[1.8vh] z-20 mx-auto max-w-4xl rounded-xl border-2 px-5 py-2.5 text-center font-bold shadow-xl ${
            projectorMode ? 'text-base sm:text-xl lg:text-2xl' : 'text-xs sm:text-sm'
          } ${
            isDark
              ? 'bg-emerald-900/95 border-emerald-400 text-emerald-50'
              : 'bg-emerald-50/98 border-emerald-600 text-emerald-950'
          }`}
        >
          {extensionNotice.message}
        </div>
      )}

      {/* TOP 50% (in Projector/Pop-Out): Real-Time Clock + Remaining Time */}
      <div
        data-testid="projector-top-half"
        className={
          projectorMode
            ? 'flex-1 basis-1/2 min-h-0 flex flex-col items-center justify-center w-full'
            : 'flex-1 flex flex-col items-center justify-center w-full'
        }
      >
        {projectorMode ? (
          <>
            {/* ROW 1: REAL TIME */}
            <div className="text-center">
              <div
                className={`font-semibold uppercase tracking-[0.22em] projector-label mb-0.5 ${
                  isDark ? 'text-[#8AB4E8]' : 'text-[#004898]/75'
                }`}
              >
                {isChinese ? '現時時間' : 'Current Time'}
              </div>
              <div
                data-testid="wall-clock"
                className={`tabular-nums font-wyhk-display font-extrabold select-none ${wallClockClass} ${
                  isDark ? 'text-[#CFE4FF]' : 'text-[#004898]'
                }`}
              >
                {wallClockText}
              </div>
            </div>

            {/* ROW 2A: SHARED REMAINING TIME (Single Mode or Dual Same-Duration Mode) */}
            {!hasIndependentCountdowns && (
              <div className="flex flex-col items-center w-full mt-[1.2vh] max-w-6xl">
                <div className="flex flex-wrap items-center justify-center gap-3 mb-0.5">
                  <span
                    className={`font-semibold uppercase tracking-[0.22em] projector-label ${
                      isDark ? 'text-[#8AB4E8]' : 'text-slate-600'
                    }`}
                  >
                    {countdownHeading}
                  </span>
                  {statusPill && (
                    <span
                      data-testid="status-pill"
                      className={`rounded-full border font-bold uppercase tracking-wide transition-colors duration-300 px-4 py-0.5 projector-label ${statusPill.className}`}
                    >
                      {statusPill.label}
                    </span>
                  )}
                </div>

                <div
                  data-testid="main-countdown"
                  className={`tabular-nums font-wyhk-display font-extrabold select-none transition-colors duration-300 countdown-projector ${countdownColorClass}`}
                >
                  {countdownText}
                </div>

                {/* Ultra-clean Progress Bar */}
                <div className="mt-[1.4vh] w-full">
                  <div
                    className={`relative w-full overflow-hidden rounded-full h-3.5 sm:h-4 ${
                      isDark ? 'bg-[#00132C]' : 'bg-[#E3ECF6]'
                    }`}
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${progressFillClass}`}
                      style={{ width: `${metrics.progressPercent}%` }}
                    />
                    {marker15Pct !== null && (
                      <div
                        title="15 minutes remaining"
                        className={`absolute top-0 bottom-0 w-1.5 bg-[#EFBD2D] ring-1 ${
                          isDark ? 'ring-black/40' : 'ring-white/80'
                        }`}
                        style={{ left: `${marker15Pct}%` }}
                      />
                    )}
                    {marker5Pct !== null && (
                      <div
                        title="5 minutes remaining"
                        className={`absolute top-0 bottom-0 w-1.5 bg-[#D7000F] ring-1 ${
                          isDark ? 'ring-black/40' : 'ring-white/80'
                        }`}
                        style={{ left: `${marker5Pct}%` }}
                      />
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* ROW 2B: DUAL INDEPENDENT REMAINING TIMES (kept inside Top 50% right above Exam Info!) */}
            {hasIndependentCountdowns && exam && secondaryExam && secondarySession && (
              <div className="grid grid-cols-1 md:grid-cols-2 w-full mt-[1.2vh] gap-[2vw]">
                <IndependentCountdownTile
                  exam={exam}
                  session={session}
                  nowMs={nowMs}
                  isDark={isDark}
                  projectorMode={projectorMode}
                  boardIndex={1}
                  isChinese={isChinese}
                />
                <IndependentCountdownTile
                  exam={secondaryExam}
                  session={secondarySession}
                  nowMs={nowMs}
                  isDark={isDark}
                  projectorMode={projectorMode}
                  boardIndex={2}
                  isChinese={isBoard2Chinese}
                />
              </div>
            )}
          </>
        ) : (
          <>
            {/* Compact Invigilator Console Top: Shared Remaining vs Independent Dual Countdowns */}
            {!hasIndependentCountdowns ? (
              <div className="w-full">
                <div className="grid grid-cols-1 sm:grid-cols-2 items-center gap-3 sm:gap-6 w-full">
                  <div
                    className={`flex flex-col items-center justify-center text-center sm:border-r sm:pr-6 ${
                      isDark ? 'sm:border-[#1C4D8C]' : 'sm:border-[#D5E1EF]'
                    }`}
                  >
                    <div
                      className={`text-xs sm:text-sm font-semibold uppercase tracking-[0.2em] mb-1 ${
                        isDark ? 'text-[#8AB4E8]' : 'text-[#004898]/75'
                      }`}
                    >
                      {isChinese ? '現時時間' : 'Current Time'}
                    </div>
                    <div
                      data-testid="wall-clock"
                      className={`tabular-nums font-wyhk-display font-extrabold select-none ${wallClockClass} ${
                        isDark ? 'text-[#CFE4FF]' : 'text-[#004898]'
                      }`}
                    >
                      {wallClockText}
                    </div>
                  </div>

                  <div className="flex flex-col items-center justify-center text-center">
                    <div className="flex flex-wrap items-center justify-center gap-2 mb-1">
                      <span
                        className={`text-xs sm:text-sm font-semibold uppercase tracking-[0.2em] ${
                          isDark ? 'text-[#8AB4E8]' : 'text-slate-600'
                        }`}
                      >
                        {countdownHeading}
                      </span>
                      {statusPill && (
                        <span
                          data-testid="status-pill"
                          className={`rounded-full border font-bold uppercase tracking-wide transition-colors duration-300 px-2.5 py-0.5 text-xs ${statusPill.className}`}
                        >
                          {statusPill.label}
                        </span>
                      )}
                    </div>

                    <div
                      data-testid="main-countdown"
                      className={`tabular-nums font-wyhk-display font-extrabold select-none transition-colors duration-300 countdown-hero ${countdownColorClass}`}
                    >
                      {countdownText}
                    </div>
                  </div>
                </div>

                {/* Full-width Progress Bar */}
                <div className="mt-4 w-full">
                  <div
                    className={`relative w-full overflow-hidden rounded-full h-2.5 sm:h-3 ${
                      isDark ? 'bg-[#00132C]' : 'bg-[#E3ECF6]'
                    }`}
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${progressFillClass}`}
                      style={{ width: `${metrics.progressPercent}%` }}
                    />
                    {marker15Pct !== null && (
                      <div
                        title="15 minutes remaining"
                        className={`absolute top-0 bottom-0 w-1.5 bg-[#EFBD2D] ring-1 ${
                          isDark ? 'ring-black/40' : 'ring-white/80'
                        }`}
                        style={{ left: `${marker15Pct}%` }}
                      />
                    )}
                    {marker5Pct !== null && (
                      <div
                        title="5 minutes remaining"
                        className={`absolute top-0 bottom-0 w-1.5 bg-[#D7000F] ring-1 ${
                          isDark ? 'ring-black/40' : 'ring-white/80'
                        }`}
                        style={{ left: `${marker5Pct}%` }}
                      />
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-baseline justify-center gap-x-3 gap-y-0.5 mb-2.5">
                  <span
                    className={`text-xs sm:text-sm font-semibold uppercase tracking-[0.2em] ${
                      isDark ? 'text-[#8AB4E8]' : 'text-[#004898]/75'
                    }`}
                  >
                    {isChinese ? '現時時間' : 'Current Time'}
                  </span>
                  <div
                    data-testid="wall-clock"
                    className={`tabular-nums font-wyhk-display font-extrabold select-none ${wallClockClass} ${
                      isDark ? 'text-[#CFE4FF]' : 'text-[#004898]'
                    }`}
                  >
                    {wallClockText}
                  </div>
                </div>

                {exam && secondaryExam && secondarySession && (
                  <div className="grid grid-cols-1 md:grid-cols-2 w-full gap-3">
                    <IndependentCountdownTile
                      exam={exam}
                      session={session}
                      nowMs={nowMs}
                      isDark={isDark}
                      projectorMode={projectorMode}
                      boardIndex={1}
                      isChinese={isChinese}
                    />
                    <IndependentCountdownTile
                      exam={secondaryExam}
                      session={secondarySession}
                      nowMs={nowMs}
                      isDark={isDark}
                      projectorMode={projectorMode}
                      boardIndex={2}
                      isChinese={isBoard2Chinese}
                    />
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>

      {/* BOTTOM 50% (in Projector/Pop-Out): Exam Info Board(s) — Form, Subject, Start – End Time */}
      <div
        data-testid="projector-bottom-half"
        className={`${
          projectorMode
            ? `flex-1 basis-1/2 min-h-0 grid w-full ${
                dualMode ? 'grid-cols-1 md:grid-cols-2 gap-[2vw]' : 'grid-cols-1'
              }`
            : `flex-1 grid gap-3.5 ${
                dualMode
                  ? 'grid-cols-1 md:grid-cols-2'
                  : 'grid-cols-1 w-full'
              }`
        }`}
      >
        <ExamBoardCard
          exam={exam}
          session={session}
          nowMs={nowMs}
          isDark={isDark}
          clockFormat={clockFormat}
          projectorMode={projectorMode}
          isDual={dualMode}
          boardIndex={1}
          studentOnly={studentOnly}
          isChinese={isChinese}
          onQuickEditExam={!projectorMode && !studentOnly ? onQuickEditExam : undefined}
        />

        {dualMode && (
          <ExamBoardCard
            exam={secondaryExam}
            session={secondarySession ?? session}
            nowMs={nowMs}
            isDark={isDark}
            clockFormat={clockFormat}
            projectorMode={projectorMode}
            isDual={dualMode}
            boardIndex={2}
            studentOnly={studentOnly}
            isChinese={isBoard2Chinese}
            onQuickEditExam={!projectorMode && !studentOnly ? onQuickEditExam : undefined}
          />
        )}
      </div>

      {/* Live Announcement Banner (Overlays bottom cleanly in Projector Mode — zero layout jump!) */}
      {isAnnouncing && (
        <div
          data-testid="announcement-banner"
          className={`${
            projectorMode
              ? 'absolute inset-x-[3vw] bottom-[2.5vh] z-20 rounded-2xl border-2 px-6 py-4 sm:px-8 sm:py-5'
              : 'mt-5 rounded-xl border-2 px-5 py-4 sm:px-7 sm:py-5'
          } transition-all ${
            isDark
              ? 'bg-[#004898]/98 border-[#EFBD2D] shadow-2xl shadow-black/60'
              : 'bg-[#F0F5FC]/98 border-[#004898] shadow-xl'
          }`}
        >
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Volume2
                  className={`h-5 w-5 shrink-0 ${
                    announcement.isLingering || announcement.isPaused ? '' : 'animate-gentle-pulse'
                  } ${isDark ? 'text-[#EFBD2D]' : 'text-[#004898]'}`}
                />
                {/* Prominent Subject Target Badge in Dual Mode (ALWAYS shown even in studentOnly!) */}
                {announcement.targetSubject && (
                  <span
                    data-testid="announcement-target-badge"
                    className={`rounded-full px-3 py-0.5 font-extrabold uppercase tracking-wide ${
                      projectorMode ? 'text-sm sm:text-base lg:text-lg' : 'text-xs'
                    } ${
                      isDark
                        ? 'bg-[#EFBD2D] text-[#001836]'
                        : 'bg-[#D7000F] text-white'
                    }`}
                  >
                    {isChinese
                      ? `只適用於：${announcement.targetSubject}`
                      : `FOR ${announcement.targetSubject} ONLY`}
                  </span>
                )}
                <span
                  className={`font-bold uppercase tracking-wider ${
                    projectorMode ? 'text-sm sm:text-base' : 'text-xs sm:text-sm'
                  } ${isDark ? 'text-[#FCE28A]' : 'text-[#004898]'}`}
                >
                  {announcement.isChimePlaying
                    ? isChinese
                      ? '提示音'
                      : 'Chime...'
                    : studentOnly
                      ? isChinese
                        ? '試場宣布'
                        : 'Announcement'
                      : announcement.activeLabel || 'Announcement'}
                </span>
                {!studentOnly && announcement.isPaused && (
                  <span className="inline-flex items-center rounded-full bg-amber-500 px-2.5 py-0.5 text-xs font-bold text-slate-950">
                    Speech Paused
                  </span>
                )}
                {!studentOnly && announcement.pauseRemainingSec > 0 && (
                  <span
                    className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${
                      isDark
                        ? 'bg-[#EFBD2D]/25 text-[#FCE28A] border border-[#EFBD2D]'
                        : 'bg-[#FEF4D6] text-[#8A5600] border border-[#C59436]'
                    }`}
                  >
                    Pause: {Math.ceil(announcement.pauseRemainingSec)}s
                  </span>
                )}
                {!studentOnly && announcement.queuedCueIds.length > 0 && (
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      isDark ? 'bg-white/15 text-white' : 'bg-[#004898]/15 text-[#004898]'
                    }`}
                  >
                    +{announcement.queuedCueIds.length} queued
                  </span>
                )}
              </div>

              {!studentOnly && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {announcement.pauseRemainingSec > 0 && onSkipPause && (
                    <button
                      type="button"
                      onClick={onSkipPause}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                        isDark
                          ? 'bg-[#EFBD2D] text-[#001836] hover:bg-[#F6D365]'
                          : 'bg-[#C59436] text-white hover:bg-[#AE7E24]'
                      }`}
                    >
                      <SkipForward className="h-3.5 w-3.5" />
                      Skip Pause
                    </button>
                  )}
                  {!announcement.isLingering && onPauseResumeSpeech && (
                    <button
                      type="button"
                      onClick={onPauseResumeSpeech}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                        isDark
                          ? 'bg-white/15 text-white hover:bg-white/25'
                          : 'bg-[#004898]/15 text-[#004898] hover:bg-[#004898]/25'
                      }`}
                    >
                      {announcement.isPaused ? (
                        <>
                          <Play className="h-3 w-3 fill-current" />
                          Resume Speech
                        </>
                      ) : (
                        <>
                          <Pause className="h-3 w-3" />
                          Pause Speech
                        </>
                      )}
                    </button>
                  )}
                  {announcement.queuedCueIds.length > 0 && onStopCurrentSpeaking && (
                    <button
                      type="button"
                      onClick={onStopCurrentSpeaking}
                      title="Skip only this announcement and play the next queued announcement"
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                        isDark
                          ? 'bg-[#002B5E] text-white hover:bg-[#00397A] border border-white/25'
                          : 'bg-white text-[#004898] hover:bg-[#E1ECF8] border border-[#004898]/35'
                      }`}
                    >
                      <SkipForward className="h-3 w-3" />
                      Skip Current
                    </button>
                  )}
                  {onStopSpeaking && (
                    <button
                      type="button"
                      onClick={onStopSpeaking}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#D7000F] px-2.5 py-1 text-xs font-bold text-white hover:bg-[#B8000D] transition cursor-pointer"
                    >
                      <Square className="h-3 w-3" />
                      Stop Audio
                    </button>
                  )}
                </div>
              )}
            </div>

            <p
              className={`font-semibold leading-relaxed pb-0.5 line-clamp-3 ${
                projectorMode
                  ? 'text-xl sm:text-2xl lg:text-3xl'
                  : 'text-sm sm:text-lg'
              } ${isDark ? 'text-white' : 'text-black'}`}
            >
              {announcement.isChimePlaying
                ? isChinese
                  ? '考生請留意⋯⋯'
                  : 'Attention candidates...'
                : announcement.currentSegmentText || announcement.displayText}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
