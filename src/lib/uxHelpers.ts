import type { ExamItem, ParsedCue, TimerSession } from '../types';
import { computeMinutesBetween } from './csvParser';
import { formatCountdown, parseScheduleTimeToTodayMs } from './languageUtils';
import { getNextPendingTimedCue, getTimerMetrics } from './timerEngine';

/**
 * Formats a local calendar date as YYYY-MM-DD without UTC timezone shift.
 */
export function getLocalIsoDate(nowMs: number): string {
  const d = new Date(nowMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Formats a short relative countdown label (e.g. "now", "in <1m", "in 5m", "in 1h 15m").
 */
export function formatRelativeCountdown(diffMs: number): string {
  const clamped = Math.max(0, diffMs);
  if (clamped <= 5_000) {
    return 'now';
  }
  if (clamped < 60_000) {
    return 'in <1m';
  }
  if (clamped < 3_600_000) {
    return `in ${Math.ceil(clamped / 60_000)}m`;
  }
  const totalMins = Math.ceil(clamped / 60_000);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return m === 0 ? `in ${h}h` : `in ${h}h ${m}m`;
}

/**
 * Formats how long the timer has currently been paused (MM:SS or H:MM:SS).
 */
export function formatPausedDuration(pausedAtMs: number | null, nowMs: number): string {
  if (pausedAtMs === null) {
    return '00:00';
  }
  const elapsedSec = Math.max(0, Math.floor((nowMs - pausedAtMs) / 1000));
  const hours = Math.floor(elapsedSec / 3600);
  const minutes = Math.floor((elapsedSec % 3600) / 60);
  const seconds = elapsedSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');

  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

/**
 * Returns the cue ID most relevant to play/watch next based on the current exam phase.
 */
export function getNextRecommendedCueId(
  session: TimerSession,
  cues: ParsedCue[],
): string | null {
  const firedSet = new Set(session.firedCueIds);
  const skippedSet = new Set(session.skippedCueIds);
  const isPending = (c: ParsedCue) => !firedSet.has(c.id) && !skippedSet.has(c.id);

  if (session.phase === 'IDLE') {
    return (
      cues.find((c) => c.stage === 'pre' && c.triggerKind === 'MANUAL' && isPending(c))?.id ??
      null
    );
  }

  if (
    session.phase === 'PRE_EXAM' ||
    session.phase === 'READING' ||
    session.phase === 'WRITING'
  ) {
    return getNextPendingTimedCue(session, cues)?.cue.id ?? null;
  }

  if (session.phase === 'FINISHED') {
    return cues.find((c) => c.stage === 'post' && isPending(c))?.id ?? null;
  }

  return null;
}

/**
 * Returns true if the exam's timetable start time is more than 15 seconds ahead today.
 */
export function shouldDefaultToClockSchedule(
  examScheduledStart: string | undefined,
  nowMs: number,
): boolean {
  const startMs = parseScheduleTimeToTodayMs(examScheduledStart, nowMs);
  return startMs !== null && startMs > nowMs + 15_000;
}

/**
 * Returns the lead time (in minutes before exam start) needed for the Check Pages
 * pre-exam cue. Prioritizes an explicit Check Pages / 檢查頁數 `[PRE-N]` cue when
 * present, otherwise uses the closest positive `[PRE-N]` cue offset (or `0` when
 * the script has no pre-exam cues).
 */
export function getPreExamLeadMinutes(cues: ParsedCue[]): number {
  const preCues = cues.filter(
    (c) => c.triggerKind === 'PRE' && c.minutesOffset !== undefined && c.minutesOffset > 0,
  );
  if (preCues.length === 0) return 0;

  const checkPagesCue = preCues.find((c) => /check\s*pages?|檢查頁數/i.test(c.label));
  if (checkPagesCue?.minutesOffset) {
    return checkPagesCue.minutesOffset;
  }

  return Math.min(...preCues.map((c) => c.minutesOffset!));
}

/**
 * Returns the soonest clean `:00` start timestamp that leaves a full `preLeadMinutes`
 * window (default 1 min for `[PRE-1]` Check Pages): Check Pages triggers at the next `:00`,
 * and the exam starts `preLeadMinutes` minutes after that. If fewer than
 * `minLeadToCheckPagesMs` (default 5s) remain before the next `:00`, advances by one
 * more minute so the `:00` boundary is not missed mid-click.
 */
export function getNextCleanScheduleStartMs(
  nowMs: number,
  minLeadToCheckPagesMs = 5_000,
  preLeadMinutes = 1,
): number {
  const leadMin = Math.max(0, Math.round(preLeadMinutes));
  const floorMin = new Date(nowMs);
  floorMin.setSeconds(0, 0);
  const nextMinuteMs = floorMin.getTime() + 60_000;
  const checkPagesAtMs =
    nextMinuteMs - nowMs < minLeadToCheckPagesMs ? nextMinuteMs + 60_000 : nextMinuteMs;
  return checkPagesAtMs + leadMin * 60_000;
}

export interface AutoSchedulePlan {
  targetStartMs: number;
  checkPagesAtMs: number | null;
  preLeadMinutes: number;
  /** 'planned' when arming the exam's timetable start time on schedule; 'next-ready' when late or unscheduled */
  source: 'planned' | 'next-ready';
  /** True when the exam had a timetable start time today that was already too late for Check Pages */
  isLateStart: boolean;
}

/**
 * Resolves the exact target start timestamp for one-click automated `Schedule Start`:
 * - On time: uses the exam's planned `scheduledStart` when enough time remains to
 *   announce Check Pages (`preLeadMinutes` before planned start; or >= 5s if no PRE cues).
 * - Starting late (or unscheduled): automatically picks the next clean ready time via
 *   `getNextCleanScheduleStartMs` so Check Pages announces at the next `:00` and the
 *   exam starts cleanly `preLeadMinutes` later.
 */
export function resolveAutoScheduleStart(
  examScheduledStart: string | undefined,
  nowMs: number,
  preLeadMinutes: number,
  minLeadToCheckPagesMs = 5_000,
): AutoSchedulePlan {
  const leadMin = Math.max(0, Math.round(preLeadMinutes));
  const leadMs = leadMin * 60_000;
  const plannedMs = parseScheduleTimeToTodayMs(examScheduledStart, nowMs);

  if (plannedMs !== null) {
    const requiredLeadMs = leadMin > 0 ? leadMs : minLeadToCheckPagesMs;
    if (plannedMs - nowMs >= requiredLeadMs) {
      return {
        targetStartMs: plannedMs,
        checkPagesAtMs: leadMin > 0 ? plannedMs - leadMs : null,
        preLeadMinutes: leadMin,
        source: 'planned',
        isLateStart: false,
      };
    }
  }

  const nextStartMs = getNextCleanScheduleStartMs(nowMs, minLeadToCheckPagesMs, leadMin);
  return {
    targetStartMs: nextStartMs,
    checkPagesAtMs: leadMin > 0 ? nextStartMs - leadMs : null,
    preLeadMinutes: leadMin,
    source: 'next-ready',
    isLateStart: plannedMs !== null,
  };
}

/**
 * Formats a live browser tab title showing current countdown & phase at a glance.
 */
export function formatDocumentTitle(
  exam: ExamItem | null,
  session: TimerSession,
  nowMs: number,
): string {
  const metrics = getTimerMetrics(session, exam, nowMs);
  const cd = formatCountdown(metrics.phaseRemainingMs);

  switch (session.phase) {
    case 'IDLE':
      return exam ? `${exam.subject} — Exam Timer` : 'Exam Timer';
    case 'FINISHED':
      return exam ? `TIME IS UP · ${exam.subject} — Exam Timer` : 'TIME IS UP — Exam Timer';
    case 'PRE_EXAM':
      return `Starts in ${cd} · ${exam?.subject ?? 'Exam'} — Exam Timer`;
    case 'READING':
      return `${session.isPaused ? 'PAUSED ' : 'Reading '}${cd} · ${exam?.subject ?? 'Exam'} — Exam Timer`;
    case 'WRITING':
      return `${session.isPaused ? 'PAUSED ' : ''}${cd} · ${exam?.subject ?? 'Exam'} — Exam Timer`;
  }
}

export interface QuickExamEditDraft {
  form: string;
  subjectLabel: string;
  scheduledStart: string;
  scheduledEnd: string;
}

export type QuickExamEditResult =
  | { ok: true; exam: ExamItem }
  | { ok: false; error: string };

/**
 * Applies a quick inline edit from the console board card without touching `examType`,
 * `language`, or script routing. Schedule fields (`scheduledStart`, `scheduledEnd`, `duration`)
 * are updated only when `canEditSchedule` is true (`IDLE`), protecting live auto-announcements.
 */
export function applyQuickExamEdit(
  exam: ExamItem,
  draft: QuickExamEditDraft,
  canEditSchedule: boolean,
): QuickExamEditResult {
  const cleanForm = draft.form.trim().replace(/^Form\s+(\d+)$/i, 'F$1');
  const rawSubject = draft.subjectLabel.trim();
  if (!rawSubject) {
    return { ok: false, error: 'Please enter a subject or paper name.' };
  }

  let nextSubject = rawSubject;
  if (cleanForm) {
    const escapedForm = cleanForm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const stripped =
      rawSubject.replace(new RegExp(`^${escapedForm}\\s+`, 'i'), '').trim() || rawSubject;
    nextSubject = `${cleanForm} ${stripped}`;
  }

  if (!canEditSchedule) {
    return {
      ok: true,
      exam: {
        ...exam,
        form: cleanForm,
        subject: nextSubject,
      },
    };
  }

  const start = draft.scheduledStart.trim();
  const end = draft.scheduledEnd.trim();
  const computedDuration = computeMinutesBetween(start, end);
  if (computedDuration === null || computedDuration <= 0) {
    return { ok: false, error: 'End time must be after start time.' };
  }

  return {
    ok: true,
    exam: {
      ...exam,
      form: cleanForm,
      subject: nextSubject,
      scheduledStart: start,
      scheduledEnd: end,
      duration: computedDuration,
    },
  };
}

