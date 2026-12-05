import type { ExamItem, ExamPhase, ParsedCue, TimerSession } from '../types';
import { parseScheduleTimeToTodayMs } from './languageUtils';

export interface SessionTransitionResult {
  session: TimerSession;
  cuesToFire: ParsedCue[];
}

export type UrgencyLevel = 'normal' | 'warning-15' | 'critical-5' | 'ended';

export interface TimerMetrics {
  effectiveNowMs: number;
  phaseRemainingMs: number;
  phaseTotalMs: number;
  progressPercent: number;
  displayStartTimeMs: number | null;
  displayEndTimeMs: number | null;
  writingElapsedMs: number;
  urgencyLevel: UrgencyLevel;
}

export function createIdleSession(examId: string | null): TimerSession {
  return {
    phase: 'IDLE',
    isPaused: false,
    examId,
    armedAtMs: null,
    preExamEndMs: null,
    readingStartMs: null,
    readingEndMs: null,
    writingStartMs: null,
    writingEndMs: null,
    pausedAtMs: null,
    totalAdjustmentMs: 0,
    totalPausedMs: 0,
    firedCueIds: [],
    skippedCueIds: [],
  };
}

function addUnique(list: string[], ids: string[]): string[] {
  if (ids.length === 0) return list;
  const set = new Set(list);
  for (const id of ids) set.add(id);
  return Array.from(set);
}

export function isSessionActive(session: TimerSession | null | undefined): boolean {
  if (!session) return false;
  return (
    session.phase === 'PRE_EXAM' ||
    session.phase === 'READING' ||
    session.phase === 'WRITING'
  );
}

/**
 * Starts (or arms) an exam session at `nowMs`.
 * - Preserves any `preservedFiredCueIds` (e.g. MANUAL E.4/E.5/E.6 cues already spoken in IDLE).
 * - If `preExamMs > 0`, enters `PRE_EXAM` countdown before Reading/Writing starts.
 * - Otherwise immediately enters `READING` (if readingTime > 0) or `WRITING`.
 */
export function startExamSession(
  exam: ExamItem,
  nowMs: number,
  options: { preExamMs?: number; cues: ParsedCue[]; preservedFiredCueIds?: string[] },
): SessionTransitionResult {
  const preExamMs = Math.max(0, options.preExamMs ?? 0);
  const readingMs = Math.max(0, exam.readingTime) * 60_000;
  const writingMs = Math.max(1, exam.duration) * 60_000;
  const { cues } = options;

  const validCueIdSet = new Set(cues.map((c) => c.id));
  const preservedFired = (options.preservedFiredCueIds ?? []).filter((id) =>
    validCueIdSet.has(id),
  );
  const preservedSet = new Set(preservedFired);

  const skippedCueIds: string[] = [];
  const firedCueIds: string[] = [...preservedFired];
  const cuesToFire: ParsedCue[] = [];

  if (preExamMs > 0) {
    const preExamEndMs = nowMs + preExamMs;
    const readingStartMs = readingMs > 0 ? preExamEndMs : null;
    const readingEndMs = readingMs > 0 ? preExamEndMs + readingMs : null;
    const writingStartMs = readingEndMs ?? preExamEndMs;
    const writingEndMs = writingStartMs + writingMs;

    // Sort PRE cues descending by minutesOffset (e.g., PRE-5 before PRE-1)
    const preCues = cues
      .filter((c) => c.triggerKind === 'PRE' && c.minutesOffset !== undefined)
      .sort((a, b) => (b.minutesOffset ?? 0) - (a.minutesOffset ?? 0));

    for (const cue of preCues) {
      if (preservedSet.has(cue.id)) continue;
      const triggerOffsetMs = (cue.minutesOffset ?? 0) * 60_000;
      if (triggerOffsetMs > preExamMs + 1500) {
        skippedCueIds.push(cue.id);
      } else if (preExamMs <= triggerOffsetMs + 1500) {
        firedCueIds.push(cue.id);
        cuesToFire.push(cue);
      }
    }

    // Mark REMAIN cues that exceed total writing duration as skipped
    for (const cue of cues) {
      if (
        cue.triggerKind === 'REMAIN' &&
        !preservedSet.has(cue.id) &&
        (cue.minutesOffset ?? 0) * 60_000 >= writingMs
      ) {
        skippedCueIds.push(cue.id);
      }
    }

    return {
      session: {
        phase: 'PRE_EXAM',
        isPaused: false,
        examId: exam.id,
        armedAtMs: nowMs,
        preExamEndMs,
        readingStartMs,
        readingEndMs,
        writingStartMs,
        writingEndMs,
        pausedAtMs: null,
        totalAdjustmentMs: 0,
        totalPausedMs: 0,
        firedCueIds: addUnique([], firedCueIds),
        skippedCueIds,
      },
      cuesToFire,
    };
  }

  // Immediate start: skip unplayed PRE cues (keep any already-played PRE cue as Done)
  for (const cue of cues) {
    if (cue.triggerKind === 'PRE' && !preservedSet.has(cue.id)) {
      skippedCueIds.push(cue.id);
    }
    if (
      cue.triggerKind === 'REMAIN' &&
      !preservedSet.has(cue.id) &&
      (cue.minutesOffset ?? 0) * 60_000 >= writingMs
    ) {
      skippedCueIds.push(cue.id);
    }
  }

  if (readingMs > 0) {
    const readingStartMs = nowMs;
    const readingEndMs = nowMs + readingMs;
    const writingStartMs = readingEndMs;
    const writingEndMs = writingStartMs + writingMs;

    const readingStartCues = cues.filter((c) => c.triggerKind === 'READING_START');
    for (const cue of readingStartCues) {
      if (!preservedSet.has(cue.id)) {
        firedCueIds.push(cue.id);
        cuesToFire.push(cue);
      }
    }

    return {
      session: {
        phase: 'READING',
        isPaused: false,
        examId: exam.id,
        armedAtMs: nowMs,
        preExamEndMs: nowMs,
        readingStartMs,
        readingEndMs,
        writingStartMs,
        writingEndMs,
        pausedAtMs: null,
        totalAdjustmentMs: 0,
        totalPausedMs: 0,
        firedCueIds: addUnique([], firedCueIds),
        skippedCueIds,
      },
      cuesToFire,
    };
  }

  // Direct into WRITING
  const writingStartMs = nowMs;
  const writingEndMs = nowMs + writingMs;

  const startCues = cues.filter((c) => c.triggerKind === 'START');
  for (const cue of startCues) {
    if (!preservedSet.has(cue.id)) {
      firedCueIds.push(cue.id);
      cuesToFire.push(cue);
    }
  }

  for (const cue of cues) {
    if (cue.triggerKind === 'READING_START' && !preservedSet.has(cue.id)) {
      skippedCueIds.push(cue.id);
    }
  }

  return {
    session: {
      phase: 'WRITING',
      isPaused: false,
      examId: exam.id,
      armedAtMs: nowMs,
      preExamEndMs: nowMs,
      readingStartMs: null,
      readingEndMs: null,
      writingStartMs,
      writingEndMs,
      pausedAtMs: null,
      totalAdjustmentMs: 0,
      totalPausedMs: 0,
      firedCueIds: addUnique([], firedCueIds),
      skippedCueIds,
    },
    cuesToFire,
  };
}

/**
 * Syncs a late-enabled or switched Board 2 accurately to Board 1's active phase boundaries
 * (aligned to `preExamEndMs` / `readingStartMs` / `writingStartMs`, NOT `armedAtMs` with `preMs=0`).
 * Marks already-passed cues as skipped so enabling Board 2 mid-exam does not blast old cues.
 */
export function syncLateSecondarySession(
  primarySession: TimerSession,
  secondaryExam: ExamItem,
  nowMs: number,
  secondaryCues: ParsedCue[],
): TimerSession {
  if (primarySession.phase === 'IDLE') {
    return createIdleSession(secondaryExam.id);
  }

  const effectiveNow =
    primarySession.isPaused && primarySession.pausedAtMs !== null
      ? primarySession.pausedAtMs
      : nowMs;

  if (primarySession.phase === 'PRE_EXAM' && primarySession.preExamEndMs !== null) {
    const remainingPreMs = Math.max(0, primarySession.preExamEndMs - effectiveNow);
    const res = startExamSession(secondaryExam, effectiveNow, {
      preExamMs: remainingPreMs,
      cues: secondaryCues,
    });
    const base: TimerSession = {
      ...res.session,
      armedAtMs: primarySession.armedAtMs ?? effectiveNow,
    };
    return primarySession.isPaused ? pauseSession(base, effectiveNow) : base;
  }

  // Board 1 is already in READING, WRITING, or FINISHED: anchor Board 2 to Board 1's exam start
  const anchorStart =
    primarySession.readingStartMs ?? primarySession.writingStartMs ?? effectiveNow;
  const readingMs = Math.max(0, secondaryExam.readingTime) * 60_000;
  const writingMs = Math.max(1, secondaryExam.duration) * 60_000;

  // Include any elapsed pause compensation that Board 1 already received so clocks align
  const pauseCompensation = primarySession.totalPausedMs ?? 0;

  const readingStartMs = readingMs > 0 ? anchorStart : null;
  const readingEndMs = readingMs > 0 ? anchorStart + readingMs : null;
  const writingStartMs = readingEndMs ?? anchorStart;
  const writingEndMs = writingStartMs + writingMs + pauseCompensation;

  let phase: ExamPhase = 'WRITING';
  if (readingEndMs !== null && effectiveNow < readingEndMs) {
    phase = 'READING';
  } else if (effectiveNow >= writingEndMs) {
    phase = 'FINISHED';
  }

  const skippedCueIds: string[] = [];
  for (const cue of secondaryCues) {
    if (cue.triggerKind === 'PRE') {
      skippedCueIds.push(cue.id);
    } else if (cue.triggerKind === 'READING_START' && (readingStartMs === null || phase !== 'READING')) {
      skippedCueIds.push(cue.id);
    } else if (cue.triggerKind === 'START' && (phase === 'WRITING' || phase === 'FINISHED')) {
      skippedCueIds.push(cue.id);
    } else if (cue.triggerKind === 'REMAIN' && cue.minutesOffset !== undefined) {
      const triggerAt = writingEndMs - cue.minutesOffset * 60_000;
      if (effectiveNow >= triggerAt || cue.minutesOffset * 60_000 >= writingMs) {
        skippedCueIds.push(cue.id);
      }
    } else if (cue.triggerKind === 'END' && phase === 'FINISHED') {
      skippedCueIds.push(cue.id);
    }
  }

  const synced: TimerSession = {
    phase,
    isPaused: false,
    examId: secondaryExam.id,
    armedAtMs: primarySession.armedAtMs ?? anchorStart,
    preExamEndMs: primarySession.preExamEndMs ?? anchorStart,
    readingStartMs,
    readingEndMs,
    writingStartMs,
    writingEndMs,
    pausedAtMs: null,
    totalAdjustmentMs: 0,
    totalPausedMs: pauseCompensation,
    firedCueIds: [],
    skippedCueIds,
  };

  return primarySession.isPaused && phase !== 'FINISHED'
    ? pauseSession(synced, effectiveNow)
    : synced;
}

export function pauseSession(session: TimerSession, nowMs: number): TimerSession {
  if (
    session.isPaused ||
    session.phase === 'IDLE' ||
    session.phase === 'FINISHED'
  ) {
    return session;
  }
  return {
    ...session,
    isPaused: true,
    pausedAtMs: nowMs,
  };
}

export function resumeSession(session: TimerSession, nowMs: number): TimerSession {
  if (!session.isPaused || session.pausedAtMs === null) {
    return session;
  }
  const pausedDelta = Math.max(0, nowMs - session.pausedAtMs);

  const shift = (ts: number | null, shouldShift: boolean) =>
    ts !== null && shouldShift ? ts + pausedDelta : ts;

  const inPre = session.phase === 'PRE_EXAM';
  const inReading = session.phase === 'READING';
  const inWriting = session.phase === 'WRITING';

  return {
    ...session,
    isPaused: false,
    pausedAtMs: null,
    totalPausedMs: (session.totalPausedMs ?? 0) + (inWriting ? pausedDelta : 0),
    preExamEndMs: shift(session.preExamEndMs, inPre),
    readingStartMs: shift(session.readingStartMs, inPre),
    readingEndMs: shift(session.readingEndMs, inPre || inReading),
    writingStartMs: shift(session.writingStartMs, inPre || inReading),
    writingEndMs: shift(session.writingEndMs, inPre || inReading || inWriting),
  };
}

/**
 * Checks whether applying `deltaMinutes` would immediately finish a running WRITING session.
 */
export function wouldAdjustmentEndSession(
  session: TimerSession,
  deltaMinutes: number,
  nowMs: number,
): boolean {
  if (session.phase !== 'WRITING' || session.writingEndMs === null || deltaMinutes >= 0) {
    return false;
  }
  const effectiveNow = session.isPaused && session.pausedAtMs !== null ? session.pausedAtMs : nowMs;
  return session.writingEndMs + deltaMinutes * 60_000 <= effectiveNow + 1000;
}

/**
 * Dynamically adjusts the active phase's remaining time by `deltaMinutes` (e.g. -5, -1, +1, +5).
 * Updates End Time and recalculates upcoming triggers WITHOUT re-firing already played cues.
 * Note: Only WRITING adjustments alter `totalAdjustmentMs` (delaying PRE_EXAM does NOT change exam duration).
 */
export function adjustSessionTime(
  session: TimerSession,
  deltaMinutes: number,
  nowMs: number,
  cues: ParsedCue[],
): SessionTransitionResult {
  if (session.phase === 'IDLE' || session.phase === 'FINISHED') {
    return { session, cuesToFire: [] };
  }

  const effectiveNow = session.isPaused && session.pausedAtMs !== null ? session.pausedAtMs : nowMs;
  const requestedDeltaMs = deltaMinutes * 60_000;

  let nextSession = { ...session };
  const firedSet = new Set(session.firedCueIds);
  const skippedSet = new Set(session.skippedCueIds);

  if (session.phase === 'PRE_EXAM' && session.preExamEndMs !== null) {
    const newPreEnd = Math.max(effectiveNow, session.preExamEndMs + requestedDeltaMs);
    const actualDelta = newPreEnd - session.preExamEndMs;
    const newRemaining = newPreEnd - effectiveNow;

    nextSession = {
      ...nextSession,
      preExamEndMs: newPreEnd,
      readingStartMs: session.readingStartMs !== null ? session.readingStartMs + actualDelta : null,
      readingEndMs: session.readingEndMs !== null ? session.readingEndMs + actualDelta : null,
      writingStartMs: session.writingStartMs !== null ? session.writingStartMs + actualDelta : null,
      writingEndMs: session.writingEndMs !== null ? session.writingEndMs + actualDelta : null,
    };

    for (const cue of cues) {
      if (cue.triggerKind !== 'PRE' || cue.minutesOffset === undefined || firedSet.has(cue.id)) {
        continue;
      }
      const triggerMs = cue.minutesOffset * 60_000;
      if (actualDelta < 0 && newRemaining < triggerMs - 10_000) {
        skippedSet.add(cue.id);
      } else if (actualDelta > 0 && newRemaining > triggerMs) {
        skippedSet.delete(cue.id);
      }
    }
  } else if (session.phase === 'READING' && session.readingEndMs !== null) {
    const newReadingEnd = Math.max(effectiveNow, session.readingEndMs + requestedDeltaMs);
    const actualDelta = newReadingEnd - session.readingEndMs;

    nextSession = {
      ...nextSession,
      readingEndMs: newReadingEnd,
      writingStartMs: session.writingStartMs !== null ? session.writingStartMs + actualDelta : null,
      writingEndMs: session.writingEndMs !== null ? session.writingEndMs + actualDelta : null,
    };
  } else if (session.phase === 'WRITING' && session.writingEndMs !== null) {
    const newWritingEnd = Math.max(effectiveNow, session.writingEndMs + requestedDeltaMs);
    const actualDelta = newWritingEnd - session.writingEndMs;
    const newRemaining = newWritingEnd - effectiveNow;

    nextSession = {
      ...nextSession,
      writingEndMs: newWritingEnd,
      totalAdjustmentMs: session.totalAdjustmentMs + actualDelta,
    };

    for (const cue of cues) {
      if (cue.triggerKind !== 'REMAIN' || cue.minutesOffset === undefined || firedSet.has(cue.id)) {
        continue;
      }
      const triggerMs = cue.minutesOffset * 60_000;
      if (actualDelta < 0 && newRemaining < triggerMs - 10_000) {
        skippedSet.add(cue.id);
      } else if (actualDelta > 0 && newRemaining > triggerMs) {
        skippedSet.delete(cue.id);
      }
    }
  }

  nextSession.skippedCueIds = Array.from(skippedSet);

  if (!nextSession.isPaused) {
    return tickSession(nextSession, nowMs, cues);
  }
  return { session: nextSession, cuesToFire: [] };
}

/**
 * Pure drift-free tick evaluated against timestamp `nowMs`.
 * Handles all phase transitions and cue triggers accurately even after tab throttling.
 */
export function tickSession(
  session: TimerSession,
  nowMs: number,
  cues: ParsedCue[],
): SessionTransitionResult {
  if (session.phase === 'IDLE' || session.phase === 'FINISHED' || session.isPaused) {
    return { session, cuesToFire: [] };
  }

  let phase: ExamPhase = session.phase;
  const firedSet = new Set(session.firedCueIds);
  const skippedSet = new Set(session.skippedCueIds);
  const cuesToFire: ParsedCue[] = [];

  const canFire = (cue: ParsedCue) => !firedSet.has(cue.id) && !skippedSet.has(cue.id);
  const fire = (cue: ParsedCue) => {
    firedSet.add(cue.id);
    cuesToFire.push(cue);
  };

  // 1. PRE_EXAM phase checks & transition
  if (phase === 'PRE_EXAM' && session.preExamEndMs !== null) {
    const preRemainingMs = session.preExamEndMs - nowMs;
    const preCues = cues
      .filter((c) => c.triggerKind === 'PRE' && c.minutesOffset !== undefined)
      .sort((a, b) => (b.minutesOffset ?? 0) - (a.minutesOffset ?? 0));

    for (const cue of preCues) {
      if (canFire(cue) && preRemainingMs <= (cue.minutesOffset ?? 0) * 60_000) {
        fire(cue);
      }
    }

    if (nowMs >= session.preExamEndMs) {
      if (session.readingEndMs !== null) {
        phase = 'READING';
        for (const cue of cues.filter((c) => c.triggerKind === 'READING_START')) {
          if (canFire(cue)) fire(cue);
        }
      } else {
        phase = 'WRITING';
        for (const cue of cues.filter((c) => c.triggerKind === 'READING_START')) {
          if (canFire(cue)) skippedSet.add(cue.id);
        }
        for (const cue of cues.filter((c) => c.triggerKind === 'START')) {
          if (canFire(cue)) fire(cue);
        }
      }
    }
  }

  // 2. READING phase transition
  if (phase === 'READING' && session.readingEndMs !== null) {
    if (nowMs >= session.readingEndMs) {
      phase = 'WRITING';
      for (const cue of cues.filter((c) => c.triggerKind === 'START')) {
        if (canFire(cue)) fire(cue);
      }
    }
  }

  // 3. WRITING phase checks & transition
  if (phase === 'WRITING' && session.writingEndMs !== null) {
    const writingRemainingMs = session.writingEndMs - nowMs;
    const remainCues = cues
      .filter((c) => c.triggerKind === 'REMAIN' && c.minutesOffset !== undefined)
      .sort((a, b) => (b.minutesOffset ?? 0) - (a.minutesOffset ?? 0));

    for (const cue of remainCues) {
      if (canFire(cue) && writingRemainingMs <= (cue.minutesOffset ?? 0) * 60_000) {
        fire(cue);
      }
    }

    if (nowMs >= session.writingEndMs) {
      phase = 'FINISHED';
      for (const cue of cues.filter((c) => c.triggerKind === 'END')) {
        if (canFire(cue)) fire(cue);
      }
    }
  }

  const changed =
    phase !== session.phase ||
    cuesToFire.length > 0 ||
    skippedSet.size !== session.skippedCueIds.length;

  if (!changed) {
    return { session, cuesToFire: [] };
  }

  return {
    session: {
      ...session,
      phase,
      firedCueIds: addUnique(session.firedCueIds, cuesToFire.map((c) => c.id)),
      skippedCueIds: Array.from(skippedSet),
    },
    cuesToFire,
  };
}

/**
 * Returns the exact wall-clock trigger timestamp for a scheduled cue if applicable.
 */
export function getCueScheduledTimestamp(
  cue: ParsedCue,
  session: TimerSession,
): number | null {
  if (session.phase === 'IDLE') return null;

  switch (cue.triggerKind) {
    case 'PRE':
      if (session.preExamEndMs === null || cue.minutesOffset === undefined) return null;
      return session.preExamEndMs - cue.minutesOffset * 60_000;
    case 'READING_START':
      return session.readingStartMs;
    case 'START':
      return session.writingStartMs;
    case 'REMAIN':
      if (session.writingEndMs === null || cue.minutesOffset === undefined) return null;
      return session.writingEndMs - cue.minutesOffset * 60_000;
    case 'END':
      return session.writingEndMs;
    case 'MANUAL':
      return null;
  }
}

/**
 * Finds the next upcoming timed cue for rehearsal fast-jump or countdown previews.
 */
export function getNextPendingTimedCue(
  session: TimerSession,
  cues: ParsedCue[],
): { cue: ParsedCue; triggerAtMs: number } | null {
  if (session.phase === 'IDLE' || session.phase === 'FINISHED') return null;

  const firedSet = new Set(session.firedCueIds);
  const skippedSet = new Set(session.skippedCueIds);

  let best: { cue: ParsedCue; triggerAtMs: number } | null = null;
  for (const cue of cues) {
    if (cue.triggerKind === 'MANUAL' || firedSet.has(cue.id) || skippedSet.has(cue.id)) {
      continue;
    }
    const ts = getCueScheduledTimestamp(cue, session);
    if (ts === null) continue;
    if (!best || ts < best.triggerAtMs) {
      best = { cue, triggerAtMs: ts };
    }
  }
  return best;
}

/**
 * Computes display metrics for the main countdown, progress bar, start/end times, and urgency colors.
 */
export function getTimerMetrics(
  session: TimerSession,
  exam: ExamItem | null,
  nowMs: number,
): TimerMetrics {
  const effectiveNowMs =
    session.isPaused && session.pausedAtMs !== null ? session.pausedAtMs : nowMs;

  if (!exam) {
    return {
      effectiveNowMs,
      phaseRemainingMs: 0,
      phaseTotalMs: 0,
      progressPercent: 0,
      displayStartTimeMs: null,
      displayEndTimeMs: null,
      writingElapsedMs: 0,
      urgencyLevel: 'normal',
    };
  }

  const writingDurationMs = Math.max(1, exam.duration) * 60_000;

  if (session.phase === 'IDLE') {
    // Show fixed official timetable start/end times in IDLE instead of drifting Date.now()
    const schedStartMs = parseScheduleTimeToTodayMs(exam.scheduledStart, effectiveNowMs);
    const schedEndMs =
      parseScheduleTimeToTodayMs(exam.scheduledEnd, effectiveNowMs) ??
      (schedStartMs !== null ? schedStartMs + writingDurationMs : null);
    return {
      effectiveNowMs,
      phaseRemainingMs: writingDurationMs,
      phaseTotalMs: writingDurationMs,
      progressPercent: 0,
      displayStartTimeMs: schedStartMs,
      displayEndTimeMs: schedEndMs,
      writingElapsedMs: 0,
      urgencyLevel: 'normal',
    };
  }

  if (session.phase === 'PRE_EXAM' && session.preExamEndMs !== null && session.armedAtMs !== null) {
    const remaining = Math.max(0, session.preExamEndMs - effectiveNowMs);
    const total = Math.max(1000, session.preExamEndMs - session.armedAtMs);
    const progress = Math.min(100, Math.max(0, ((total - remaining) / total) * 100));
    return {
      effectiveNowMs,
      phaseRemainingMs: remaining,
      phaseTotalMs: total,
      progressPercent: progress,
      displayStartTimeMs: session.writingStartMs,
      displayEndTimeMs: session.writingEndMs,
      writingElapsedMs: 0,
      urgencyLevel: 'normal',
    };
  }

  if (
    session.phase === 'READING' &&
    session.readingStartMs !== null &&
    session.readingEndMs !== null
  ) {
    const remaining = Math.max(0, session.readingEndMs - effectiveNowMs);
    const total = Math.max(1000, session.readingEndMs - session.readingStartMs);
    const progress = Math.min(100, Math.max(0, ((total - remaining) / total) * 100));
    return {
      effectiveNowMs,
      phaseRemainingMs: remaining,
      phaseTotalMs: total,
      progressPercent: progress,
      displayStartTimeMs: session.writingStartMs,
      displayEndTimeMs: session.writingEndMs,
      writingElapsedMs: 0,
      // Keep READING distinctly blue — never flash 15m writing gold during reading time
      urgencyLevel: 'normal',
    };
  }

  if (
    session.phase === 'WRITING' &&
    session.writingStartMs !== null &&
    session.writingEndMs !== null
  ) {
    const remaining = Math.max(0, session.writingEndMs - effectiveNowMs);
    const total = Math.max(1000, session.writingEndMs - session.writingStartMs);
    const progress = Math.min(100, Math.max(0, ((total - remaining) / total) * 100));
    const writingElapsedMs = Math.max(0, effectiveNowMs - session.writingStartMs);

    let urgencyLevel: UrgencyLevel = 'normal';
    if (remaining <= 0) {
      urgencyLevel = 'ended';
    } else if (remaining <= 5 * 60_000) {
      urgencyLevel = 'critical-5';
    } else if (remaining <= 15 * 60_000) {
      urgencyLevel = 'warning-15';
    }

    return {
      effectiveNowMs,
      phaseRemainingMs: remaining,
      phaseTotalMs: total,
      progressPercent: progress,
      displayStartTimeMs: session.writingStartMs,
      displayEndTimeMs: session.writingEndMs,
      writingElapsedMs,
      urgencyLevel,
    };
  }

  // FINISHED
  const totalElapsed =
    session.writingStartMs !== null && session.writingEndMs !== null
      ? Math.max(0, session.writingEndMs - session.writingStartMs)
      : writingDurationMs;

  return {
    effectiveNowMs,
    phaseRemainingMs: 0,
    phaseTotalMs: totalElapsed,
    progressPercent: 100,
    displayStartTimeMs: session.writingStartMs,
    displayEndTimeMs: session.writingEndMs,
    writingElapsedMs: totalElapsed,
    urgencyLevel: 'ended',
  };
}
