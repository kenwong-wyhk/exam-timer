import { memo, useEffect, useState, type FormEvent } from 'react';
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
      className:
        'bg-status-paused-bg text-status-paused-text border-status-paused-border',
    };
  }
  if (session.phase === 'READING') {
    return {
      label: isChinese ? '閱讀時間 · 切勿作答' : 'READING TIME — DO NOT WRITE',
      className: 'bg-brand text-brand-on border-board1-border',
    };
  }
  if (session.phase === 'FINISHED' || urgencyLevel === 'ended') {
    return {
      label: isChinese
        ? '考試完結 · 停止作答 · 請放下所有文具'
        : 'TIME IS UP — STOP WORKING · PENS DOWN',
      className: 'bg-danger text-danger-on border-status-crit-border',
    };
  }
  if (session.phase === 'WRITING' && urgencyLevel === 'critical-5') {
    return {
      label: isChinese ? '最後 5 分鐘 · FINAL 5 MIN' : 'FINAL 5 MINUTES',
      className: 'bg-danger text-danger-on border-status-crit-border',
    };
  }
  if (session.phase === 'WRITING' && urgencyLevel === 'warning-15') {
    return {
      label: isChinese ? '最後 15 分鐘 · FINAL 15 MIN' : 'FINAL 15 MINUTES',
      className: 'bg-status-warn-bg text-status-warn-text border-status-warn-border',
    };
  }
  return null;
}

function getCountdownColor(session: TimerSession, urgencyLevel: UrgencyLevel): string {
  if (
    session.phase === 'FINISHED' ||
    urgencyLevel === 'ended' ||
    urgencyLevel === 'critical-5'
  ) {
    return 'text-countdown-crit';
  }
  if (session.isPaused) {
    return 'text-countdown-paused';
  }
  if (session.phase === 'WRITING' && urgencyLevel === 'warning-15') {
    return 'text-countdown-warn';
  }
  if (session.phase === 'READING' || session.phase === 'PRE_EXAM') {
    return 'text-countdown-reading';
  }
  return 'text-countdown-normal';
}

function getProgressFill(session: TimerSession, urgencyLevel: UrgencyLevel): string {
  if (
    session.phase === 'FINISHED' ||
    urgencyLevel === 'ended' ||
    urgencyLevel === 'critical-5'
  ) {
    return 'bg-progress-crit';
  }
  if (session.isPaused) {
    return 'bg-progress-paused';
  }
  if (session.phase === 'WRITING' && urgencyLevel === 'warning-15') {
    return 'bg-progress-warn';
  }
  if (session.phase === 'READING') {
    return 'bg-progress-reading';
  }
  return 'bg-progress-fill';
}

interface ProgressBarProps {
  percent: number;
  fillClass: string;
  marker15Pct: number | null;
  marker5Pct: number | null;
  heightClass: string;
  label: string;
}

function ExamProgressBar({
  percent,
  fillClass,
  marker15Pct,
  marker5Pct,
  heightClass,
  label,
}: ProgressBarProps) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      className={`relative w-full rounded-[2px] border border-edge-subtle bg-progress-track ${heightClass}`}
    >
      <div className="h-full w-full overflow-hidden rounded-[2px]">
        <div
          className={`h-full w-full origin-left transition-transform duration-300 ${fillClass}`}
          style={{ transform: `scaleX(${clamped / 100})` }}
        />
      </div>
      {marker15Pct !== null && (
        <div
          aria-hidden="true"
          title="15 minutes remaining"
          className="absolute -top-1 -bottom-1 w-[2.5px] rounded-[1px] bg-wyhk-gold"
          style={{ left: `${marker15Pct}%` }}
        />
      )}
      {marker5Pct !== null && (
        <div
          aria-hidden="true"
          title="5 minutes remaining"
          className="absolute -top-1 -bottom-1 w-[2.5px] rounded-[1px] bg-wyhk-red"
          style={{ left: `${marker5Pct}%` }}
        />
      )}
    </div>
  );
}

interface IndependentCountdownTileProps {
  exam: ExamItem;
  session: TimerSession;
  nowMs: number;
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
  projectorMode,
  boardIndex,
  isChinese,
}: IndependentCountdownTileProps) {
  const metrics = getTimerMetrics(session, exam, nowMs);
  const { formLabel, subjectLabel } = formatExamBoardLabels(exam);
  const statusPill = getStatusPill(session, metrics.urgencyLevel, isChinese);
  const countdownColor = getCountdownColor(session, metrics.urgencyLevel);
  const progressFill = getProgressFill(session, metrics.urgencyLevel);

  const marker15Pct =
    session.phase === 'WRITING' && metrics.phaseTotalMs > 15 * 60_000
      ? ((metrics.phaseTotalMs - 15 * 60_000) / metrics.phaseTotalMs) * 100
      : null;
  const marker5Pct =
    session.phase === 'WRITING' && metrics.phaseTotalMs > 5 * 60_000
      ? ((metrics.phaseTotalMs - 5 * 60_000) / metrics.phaseTotalMs) * 100
      : null;

  const boardTitle = formLabel ? `${formLabel} · ${subjectLabel}` : subjectLabel;

  return (
    <div
      className={`grid h-full grid-rows-[minmax(1.75rem,auto)_1fr_auto] items-center justify-items-center ${
        projectorMode
          ? `grid-rows-[minmax(2.25rem,auto)_1fr_auto] rounded-frame border px-4 py-[1.4vh] sm:px-6 ${
              boardIndex === 1
                ? 'border-board1-border bg-board1-tint'
                : 'border-board2-border bg-board2-tint'
            }`
          : 'px-4 py-3.5 sm:px-6 sm:py-4'
      }`}
    >
      <div className="flex flex-wrap items-center justify-center gap-2 w-full">
        <span
          className={`inline-flex items-center gap-2 font-semibold truncate max-w-full leading-normal py-0.5 ${
            projectorMode ? 'projector-label' : 'text-xs sm:text-sm'
          } ${boardIndex === 1 ? 'text-board1-accent' : 'text-board2-accent'}`}
          title={boardTitle}
        >
          <span
            aria-hidden="true"
            className={`inline-block h-2 w-2 rounded-[2px] shrink-0 ${
              boardIndex === 1 ? 'bg-board1-accent' : 'bg-board2-accent'
            }`}
          />
          <span className="truncate">{boardTitle}</span>
        </span>
        {statusPill && (
          <span
            role="status"
            aria-live="polite"
            className={`rounded-tag border font-bold uppercase tracking-wide transition-colors duration-300 ${
              projectorMode
                ? 'px-3 py-0.5 text-sm sm:text-base lg:text-lg'
                : 'px-2 py-0.5 text-[11px]'
            } ${statusPill.className}`}
          >
            {statusPill.label}
          </span>
        )}
      </div>

      <div
        data-testid={`board-countdown-${boardIndex}`}
        className={`my-1 tabular-nums font-wyhk-display font-extrabold select-none transition-colors duration-300 ${
          projectorMode ? 'countdown-dual-col-projector' : 'countdown-dual-col'
        } ${countdownColor}`}
      >
        {formatCountdown(metrics.phaseRemainingMs)}
      </div>

      <div className="mt-2 w-full">
        <ExamProgressBar
          percent={metrics.progressPercent}
          fillClass={progressFill}
          marker15Pct={marker15Pct}
          marker5Pct={marker5Pct}
          heightClass={projectorMode ? 'h-2.5 sm:h-3' : 'h-1.5'}
          label={`${boardTitle} progress`}
        />
      </div>
    </div>
  );
}

interface ExamBoardCardProps {
  exam: ExamItem | null;
  session: TimerSession;
  nowMs: number;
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
        className={`flex items-center justify-center p-6 text-sm h-full text-ink-muted ${
          projectorMode ? 'rounded-frame border border-dashed border-edge bg-surface-muted/60' : ''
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
      ? 'text-countdown-crit'
      : session.phase === 'WRITING' && metrics.urgencyLevel === 'warning-15'
        ? 'text-countdown-warn'
        : 'text-ink';

  const editInputCls =
    'w-full min-h-9 rounded-control border border-input-border bg-input px-2.5 py-1.5 text-xs sm:text-sm font-semibold text-ink placeholder:text-ink-muted';

  const containerCls = projectorMode
    ? `rounded-frame border ${
        isDual
          ? boardIndex === 1
            ? 'border-board1-border bg-board1-tint px-[2vw] py-[1.8vh]'
            : 'border-board2-border bg-board2-tint px-[2vw] py-[1.8vh]'
          : 'border-edge bg-surface-muted px-[3vw] py-[2vh]'
      }`
    : isDual
      ? 'px-4 py-4 sm:px-6 sm:py-5'
      : 'px-4 py-5 sm:px-6 sm:py-6';

  return (
    <div
      data-testid={`exam-board-${boardIndex}`}
      className={`relative flex flex-col items-center justify-center text-center h-full ${containerCls}`}
    >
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
                className="block text-xs font-bold uppercase tracking-wider mb-1 text-brand-text"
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
                className="block text-xs font-bold uppercase tracking-wider mb-1 text-brand-text"
              >
                Subject / Paper
              </label>
              <input
                id={`quick-subject-${boardIndex}`}
                type="text"
                required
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
                  className="text-xs font-semibold text-ink-secondary"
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
                  className="min-h-9 rounded-control border border-input-border bg-input px-2 py-1 text-xs font-semibold tabular-nums text-ink"
                />
              </div>
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor={`quick-end-${boardIndex}`}
                  className="text-xs font-semibold text-ink-secondary"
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
                  className="min-h-9 rounded-control border border-input-border bg-input px-2 py-1 text-xs font-semibold tabular-nums text-ink"
                />
              </div>
              {liveDuration !== null && liveDuration > 0 && (
                <span className="rounded-tag bg-status-info-bg px-2.5 py-0.5 text-xs font-bold tabular-nums text-status-info-text">
                  {liveDuration} min
                </span>
              )}
            </div>
          ) : (
            <div className="text-xs text-ink-muted">
              <span className="font-semibold tabular-nums text-ink-secondary">
                {startText} – {endText}
              </span>{' '}
              (Start/End locked after start — use ±1m / ±5m)
            </div>
          )}

          {editError && (
            <p role="alert" className="text-xs font-semibold text-danger-text">
              {editError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="btn-instrument inline-flex min-h-9 items-center gap-1 border border-secondary-btn-border bg-secondary-btn px-3 py-1 text-xs font-semibold text-secondary-btn-text hover:bg-secondary-btn-hover cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Cancel
            </button>
            <button
              type="submit"
              data-testid={`quick-save-board-${boardIndex}`}
              className="btn-instrument inline-flex min-h-9 items-center gap-1 bg-brand hover:bg-brand-hover px-3.5 py-1 text-xs font-bold text-brand-on cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Save
            </button>
          </div>
        </form>
      ) : (
        /* Clean Optically Centered Exam Details: Form, Subject, Start – End Time
           Dual boards use a 3-track vertical grid so Form & Start–End align on matching datums across columns */
        <>
          {allowInlineEdit && (
            <button
              type="button"
              onClick={openEditor}
              data-testid={`quick-edit-board-${boardIndex}`}
              aria-label={`Edit Board ${boardIndex} exam info`}
              title="Edit exam info"
              className="btn-instrument absolute top-2 right-2 inline-flex min-h-8 items-center gap-1 border border-transparent px-2 py-1 text-xs font-semibold text-ink-muted hover:border-edge-strong hover:bg-surface hover:text-ink cursor-pointer"
            >
              <Pencil className="h-3 w-3" aria-hidden="true" />
              <span>Edit</span>
            </button>
          )}
          <div
            className={`w-full ${
              projectorMode
                ? isDual
                  ? 'grid h-full grid-rows-[auto_1fr_auto] items-center justify-items-center gap-[1vh] min-h-0'
                  : 'flex flex-col items-center justify-center gap-[1.3vh] min-h-0'
                : isDual
                  ? 'grid h-full grid-rows-[auto_1fr_auto] items-center justify-items-center gap-2 pt-4'
                  : 'flex flex-col items-center justify-center space-y-1.5 sm:space-y-2'
            }`}
          >
            <div className="flex flex-wrap items-baseline justify-center gap-x-2.5 gap-y-0.5">
              <div
                className={`font-wyhk-display font-bold tracking-tight ${formSizeClass} ${
                  isDual
                    ? boardIndex === 1
                      ? 'text-board1-accent'
                      : 'text-board2-accent'
                    : 'text-gold-text'
                }`}
              >
                {formLabel || exam.examType}
              </div>
              <span
                className={`font-semibold tabular-nums text-ink-muted ${
                  projectorMode ? 'projector-duration' : 'text-sm sm:text-base xl:text-lg'
                }`}
              >
                · {exam.duration} min
                {exam.readingTime > 0 ? ` + ${exam.readingTime}m reading` : ''}
                {adjustmentMins !== 0 && session.phase !== 'IDLE'
                  ? ` (${adjustmentMins > 0 ? `+${adjustmentMins}` : adjustmentMins}m)`
                  : ''}
                {pausedMins > 0 && session.phase !== 'IDLE' ? ` · +${pausedMins}m paused` : ''}
              </span>
            </div>

            <div
              className={`font-bold break-words text-ink ${
                projectorMode ? 'pb-0.5' : 'leading-normal pb-0.5'
              } ${subjectSizeClass}`}
              title={exam.subject}
            >
              {subjectLabel}
            </div>

            <div
              data-testid={boardIndex === 2 ? 'end-time-display-2' : 'end-time-display'}
              className={`tabular-nums font-wyhk-display font-bold flex flex-wrap items-baseline justify-center gap-x-2.5 text-ink-secondary ${
                projectorMode ? 'pt-[0.3vh]' : 'pt-0.5'
              } ${timeSizeClass}`}
            >
              {session.phase === 'IDLE' && metrics.displayStartTimeMs !== null && (
                <span
                  className={`font-sans font-semibold uppercase tracking-wider text-ink-muted ${
                    projectorMode ? 'projector-label' : 'text-xs sm:text-sm'
                  }`}
                >
                  {isChinese ? '預定' : 'Scheduled'}
                </span>
              )}
              <span data-testid={boardIndex === 2 ? 'start-time-display-2' : 'start-time-display'}>
                {startText}
              </span>
              <span aria-hidden="true" className="text-ink-muted">
                –
              </span>
              <span className={endTimeColorClass}>{endText}</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export const ExamDisplayStage = memo(function ExamDisplayStage({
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
  const statusPill = getStatusPill(session, metrics.urgencyLevel, isChinese);
  const countdownColorClass = getCountdownColor(session, metrics.urgencyLevel);
  const progressFillClass = getProgressFill(session, metrics.urgencyLevel);

  const marker15Pct =
    session.phase === 'WRITING' && metrics.phaseTotalMs > 15 * 60_000
      ? ((metrics.phaseTotalMs - 15 * 60_000) / metrics.phaseTotalMs) * 100
      : null;
  const marker5Pct =
    session.phase === 'WRITING' && metrics.phaseTotalMs > 5 * 60_000
      ? ((metrics.phaseTotalMs - 5 * 60_000) / metrics.phaseTotalMs) * 100
      : null;

  const isAnnouncing = Boolean(showAnnouncementCaptions && announcement.activeCueId);
  const showExtensionBanner = Boolean(extensionNotice && nowMs < extensionNotice.expiresAtMs);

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
    session.isPaused || Boolean(activeDual && secondarySession?.isPaused);

  return (
    <div
      data-theme={theme}
      className={`stage-surface relative overflow-hidden flex flex-col text-ink ${
        projectorMode
          ? 'h-screen h-dvh w-full px-[3vw] py-[2vh] gap-[2vh]'
          : `cq-stage instrument-frame flex-1 justify-between ${
              anyFinished ? 'border-wyhk-red!' : ''
            }`
      }`}
    >
      {/* Precision Phase Telemetry Accent Bar — flush top edge */}
      {anyFinished ? (
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-wyhk-red transition-colors duration-300"
          aria-hidden="true"
        />
      ) : anyPaused ? (
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-status-paused-bg transition-colors duration-300"
          aria-hidden="true"
        />
      ) : (
        <div className="pointer-events-none absolute inset-x-0 top-0 flex h-[3px]" aria-hidden="true">
          <div className="h-full flex-1 bg-wyhk-blue" />
          <div className="h-full w-20 sm:w-32 bg-wyhk-red" />
        </div>
      )}

      {/* TOP 50% (in Projector/Pop-Out): Real-Time Clock + Remaining Time */}
      <div
        data-testid="projector-top-half"
        className={
          projectorMode
            ? 'flex-1 basis-1/2 min-h-0 flex flex-col items-center justify-center w-full'
            : hasIndependentCountdowns
              ? 'flex-1 flex flex-col w-full'
              : 'flex-1 flex flex-col items-center justify-center w-full px-5 py-5 sm:px-8 sm:py-6'
        }
      >
        {projectorMode ? (
          <>
            {/* ROW 1: REAL TIME */}
            <div className="text-center">
              <div className="font-semibold uppercase tracking-[0.2em] projector-label mb-0.5 text-ink-muted">
                {isChinese ? '現時時間' : 'Current Time'}
              </div>
              <div
                data-testid="wall-clock"
                className={`tabular-nums font-wyhk-display font-extrabold select-none text-clock-text ${wallClockClass}`}
              >
                {wallClockText}
              </div>
            </div>

            {/* ROW 2A: SHARED REMAINING TIME */}
            {!hasIndependentCountdowns && (
              <div className="flex flex-col items-center w-full mt-[1.2vh] max-w-6xl">
                <div className="flex flex-wrap items-center justify-center gap-3 mb-0.5">
                  <span className="font-semibold uppercase tracking-[0.2em] projector-label text-ink-muted">
                    {countdownHeading}
                  </span>
                  {statusPill && (
                    <span
                      role="status"
                      aria-live="polite"
                      data-testid="status-pill"
                      className={`rounded-tag border font-bold uppercase tracking-wide transition-colors duration-300 px-3.5 py-0.5 projector-label ${statusPill.className}`}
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

                <div className="mt-[1.8vh] w-full">
                  <ExamProgressBar
                    percent={metrics.progressPercent}
                    fillClass={progressFillClass}
                    marker15Pct={marker15Pct}
                    marker5Pct={marker5Pct}
                    heightClass="h-2.5 sm:h-3"
                    label="Examination time progress"
                  />
                </div>
              </div>
            )}

            {/* ROW 2B: DUAL INDEPENDENT REMAINING TIMES (stays 2-col down to 520px for 200% zoom safety) */}
            {hasIndependentCountdowns && exam && secondaryExam && secondarySession && (
              <div className="grid grid-cols-1 min-[520px]:grid-cols-2 items-stretch w-full mt-[1.2vh] gap-[2vw]">
                <IndependentCountdownTile
                  exam={exam}
                  session={session}
                  nowMs={nowMs}
                  projectorMode={projectorMode}
                  boardIndex={1}
                  isChinese={isChinese}
                />
                <IndependentCountdownTile
                  exam={secondaryExam}
                  session={secondarySession}
                  nowMs={nowMs}
                  projectorMode={projectorMode}
                  boardIndex={2}
                  isChinese={isBoard2Chinese}
                />
              </div>
            )}
          </>
        ) : (
          <>
            {/* Precision Invigilator Chronometer Stage */}
            {!hasIndependentCountdowns ? (
              <div className="w-full">
                <div className="grid grid-cols-1 @[500px]:grid-cols-2 items-center gap-4 @[500px]:gap-8 w-full">
                  <div className="flex flex-col items-center justify-center text-center @[500px]:border-r @[500px]:border-edge @[500px]:pr-8">
                    <div className="text-xs font-semibold uppercase tracking-[0.18em] mb-1.5 text-ink-muted">
                      {isChinese ? '現時時間' : 'Current Time'}
                    </div>
                    <div
                      data-testid="wall-clock"
                      className={`tabular-nums font-wyhk-display font-bold select-none text-clock-text ${wallClockClass}`}
                    >
                      {wallClockText}
                    </div>
                  </div>

                  <div className="flex flex-col items-center justify-center text-center">
                    <div className="flex flex-wrap items-center justify-center gap-2 mb-1.5">
                      <span className="text-xs font-semibold uppercase tracking-[0.18em] text-ink-muted">
                        {countdownHeading}
                      </span>
                      {statusPill && (
                        <span
                          role="status"
                          aria-live="polite"
                          data-testid="status-pill"
                          className={`rounded-tag border font-bold uppercase tracking-wide transition-colors duration-300 px-2.5 py-0.5 text-xs ${statusPill.className}`}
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

                <div className="mt-5 w-full">
                  <ExamProgressBar
                    percent={metrics.progressPercent}
                    fillClass={progressFillClass}
                    marker15Pct={marker15Pct}
                    marker5Pct={marker5Pct}
                    heightClass="h-2"
                    label="Examination time progress"
                  />
                </div>
              </div>
            ) : (
              <>
                {/* Flush Top Wall-Clock Band + Edge-Aligned Dual Countdowns (vertical divider meets boards below) */}
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 px-5 py-3 w-full border-b border-edge-subtle bg-surface-muted/35">
                  <span className="text-xs font-semibold uppercase tracking-[0.18em] text-ink-muted">
                    {isChinese ? '現時時間' : 'Current Time'}
                  </span>
                  <div
                    data-testid="wall-clock"
                    className={`tabular-nums font-wyhk-display font-extrabold select-none text-clock-text ${wallClockClass}`}
                  >
                    {wallClockText}
                  </div>
                </div>

                {exam && secondaryExam && secondarySession && (
                  <div className="flex-1 grid grid-cols-1 @[520px]:grid-cols-2 items-stretch w-full divide-y @[520px]:divide-y-0 @[520px]:divide-x divide-edge">
                    <IndependentCountdownTile
                      exam={exam}
                      session={session}
                      nowMs={nowMs}
                      projectorMode={projectorMode}
                      boardIndex={1}
                      isChinese={isChinese}
                    />
                    <IndependentCountdownTile
                      exam={secondaryExam}
                      session={secondarySession}
                      nowMs={nowMs}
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

      {/* BOTTOM 50% (in Projector/Pop-Out): Exam Info Board(s) — Flat divider-split in Console (zero nested cards!), crisp cards in full-bleed Projector */}
      <div
        data-testid="projector-bottom-half"
        className={
          projectorMode
            ? `flex-1 basis-1/2 min-h-0 grid w-full ${
                dualMode ? 'grid-cols-1 min-[520px]:grid-cols-2 gap-[2vw]' : 'grid-cols-1'
              }`
            : `flex-1 grid border-t border-edge bg-surface-muted/55 ${
                dualMode
                  ? 'grid-cols-1 @[520px]:grid-cols-2 divide-y @[520px]:divide-y-0 @[520px]:divide-x divide-edge'
                  : 'grid-cols-1 w-full'
              }`
        }
      >
        <ExamBoardCard
          exam={exam}
          session={session}
          nowMs={nowMs}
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

      {/* Projector Mode Unified Overlay Stack (zero vertical overlap between extension toast and captions) */}
      {projectorMode && (showExtensionBanner || isAnnouncing) && (
        <div className="pointer-events-none absolute inset-x-[3vw] bottom-[2vh] z-20 flex flex-col items-center gap-2">
          {showExtensionBanner && extensionNotice && (
            <div
              role="status"
              aria-live="polite"
              data-testid="extension-notice-banner"
              className="max-w-4xl rounded-control border border-status-success-border bg-status-success-bg px-4 py-2 text-center text-base sm:text-xl lg:text-2xl font-bold text-status-success-text"
            >
              {extensionNotice.message}
            </div>
          )}

          {isAnnouncing && (
            <div
              role="status"
              aria-live="polite"
              data-testid="announcement-banner"
              className="pointer-events-auto w-full rounded-frame border-2 border-status-info-border bg-status-info-bg px-6 py-3.5 sm:px-8 sm:py-4 text-ink"
            >
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Volume2
                    aria-hidden="true"
                    className={`h-5 w-5 shrink-0 text-gold-text ${
                      announcement.isLingering || announcement.isPaused ? '' : 'animate-gentle-pulse'
                    }`}
                  />
                  {announcement.targetSubject && (
                    <span
                      data-testid="announcement-target-badge"
                      className="rounded-tag bg-gold-btn px-2.5 py-0.5 text-sm sm:text-base lg:text-lg font-extrabold uppercase tracking-wide text-gold-btn-text"
                    >
                      {isChinese
                        ? `只適用於：${announcement.targetSubject}`
                        : `FOR ${announcement.targetSubject} ONLY`}
                    </span>
                  )}
                  <span className="text-sm sm:text-base font-bold uppercase tracking-wider text-brand-text">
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
                </div>

                <p className="text-lg sm:text-2xl lg:text-3xl font-semibold leading-snug pb-0.5 line-clamp-2 text-ink">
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
      )}

      {/* Console Mode Non-Shifting Floating Snackbar (never covers Current Time, End Time, or shifts controls) */}
      {!projectorMode && showExtensionBanner && extensionNotice && (
        <div className="pointer-events-none fixed bottom-3 inset-x-3 sm:left-auto sm:right-4 z-40 flex justify-center sm:justify-end">
          <div
            role="status"
            aria-live="polite"
            data-testid="extension-notice-banner"
            className="max-w-md rounded-control border border-status-success-border bg-status-success-bg px-3.5 py-2 text-center sm:text-left text-xs font-bold leading-snug text-status-success-text shadow-lg"
          >
            {extensionNotice.message}
          </div>
        </div>
      )}

      {/* Console Mode Live Announcement Banner (anchored cleanly when captions toggled ON) */}
      {!projectorMode && isAnnouncing && (
        <div
          role="status"
          aria-live="polite"
          data-testid="announcement-banner"
          className="border-t border-status-info-border bg-status-info-bg px-4 py-3 sm:px-6 sm:py-3.5 text-ink"
        >
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Volume2
                  aria-hidden="true"
                  className={`h-5 w-5 shrink-0 text-gold-text ${
                    announcement.isLingering || announcement.isPaused ? '' : 'animate-gentle-pulse'
                  }`}
                />
                {announcement.targetSubject && (
                  <span
                    data-testid="announcement-target-badge"
                    className="rounded-tag bg-gold-btn px-2.5 py-0.5 text-xs font-extrabold uppercase tracking-wide text-gold-btn-text"
                  >
                    {isChinese
                      ? `只適用於：${announcement.targetSubject}`
                      : `FOR ${announcement.targetSubject} ONLY`}
                  </span>
                )}
                <span className="text-xs sm:text-sm font-bold uppercase tracking-wider text-brand-text">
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
                  <span className="inline-flex items-center rounded-tag bg-gold-btn px-2.5 py-0.5 text-xs font-bold text-gold-btn-text">
                    Speech Paused
                  </span>
                )}
                {!studentOnly && announcement.pauseRemainingSec > 0 && (
                  <span className="inline-flex items-center rounded-tag border border-status-warn-border bg-status-warn-bg px-2.5 py-0.5 text-xs font-bold tabular-nums text-status-warn-text">
                    Pause: {Math.ceil(announcement.pauseRemainingSec)}s
                  </span>
                )}
                {!studentOnly && announcement.queuedCueIds.length > 0 && (
                  <span className="inline-flex items-center rounded-tag border border-edge bg-surface px-2.5 py-0.5 text-xs font-bold text-ink-secondary">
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
                      className="btn-instrument inline-flex min-h-8 items-center gap-1 bg-gold-btn hover:bg-gold-btn-hover px-2.5 py-1 text-xs font-bold text-gold-btn-text cursor-pointer"
                    >
                      <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                      Skip Pause
                    </button>
                  )}
                  {!announcement.isLingering && onPauseResumeSpeech && (
                    <button
                      type="button"
                      onClick={onPauseResumeSpeech}
                      className="btn-instrument inline-flex min-h-8 items-center gap-1 border border-secondary-btn-border bg-secondary-btn hover:bg-secondary-btn-hover px-2.5 py-1 text-xs font-bold text-secondary-btn-text cursor-pointer"
                    >
                      {announcement.isPaused ? (
                        <>
                          <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                          Resume Speech
                        </>
                      ) : (
                        <>
                          <Pause className="h-3 w-3" aria-hidden="true" />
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
                      className="btn-instrument inline-flex min-h-8 items-center gap-1 border border-secondary-btn-border bg-secondary-btn hover:bg-secondary-btn-hover px-2.5 py-1 text-xs font-bold text-secondary-btn-text cursor-pointer"
                    >
                      <SkipForward className="h-3 w-3" aria-hidden="true" />
                      Skip Current
                    </button>
                  )}
                  {onStopSpeaking && (
                    <button
                      type="button"
                      onClick={onStopSpeaking}
                      className="btn-instrument inline-flex min-h-8 items-center gap-1 bg-danger hover:bg-danger-hover px-2.5 py-1 text-xs font-bold text-danger-on cursor-pointer"
                    >
                      <Square className="h-3 w-3" aria-hidden="true" />
                      Stop Audio
                    </button>
                  )}
                </div>
              )}
            </div>

            <p className="text-sm sm:text-lg font-semibold leading-relaxed pb-0.5 line-clamp-3 text-ink">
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
});
