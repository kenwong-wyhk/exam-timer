import { memo, useEffect, useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  FileText,
  Pause,
  Phone,
  Play,
  ShieldAlert,
  SkipForward,
  SlidersHorizontal,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AnnouncementState,
  CueStatus,
  ExamItem,
  ParsedCue,
  ResolvedLanguage,
  TimerSession,
} from '../types';
import {
  formatClockTime,
  getCalculatorPolicy,
  isCalculatorMismatch,
} from '../lib/languageUtils';
import { getDualCueHintBadge, haveSameWritingEnd } from '../lib/dualAnnouncementUtils';
import { getCueScheduledTimestamp, getTimerMetrics } from '../lib/timerEngine';
import { getNextRecommendedCueId } from '../lib/uxHelpers';

interface CueTimelinePanelProps {
  exam: ExamItem | null;
  cues: ParsedCue[];
  session: TimerSession;
  dualMode?: boolean;
  secondaryExam?: ExamItem | null;
  secondaryCues?: ParsedCue[];
  secondarySession?: TimerSession | null;
  secondaryResolvedLanguage?: ResolvedLanguage;
  announcement: AnnouncementState;
  resolvedLanguage: ResolvedLanguage;
  clockFormat: '24h' | '12h';
  theme: 'dark' | 'light';
  isMuted?: boolean;
  onUnmute?: () => void;
  onSpeakCueNow: (cue: ParsedCue, board: 1 | 2) => void;
  onPauseResumeSpeech: () => void;
  onSkipPause: () => void;
  onStopSpeech: () => void;
  onOpenScriptsSettings: () => void;
}

function stripSectionPrefix(label: string): string {
  return label.replace(/^[A-Z]\.\d+(?:\s*[-–]\s*[A-Z]?\.\d+)?\s+/i, '').trim();
}

function getCueStatus(
  cue: ParsedCue,
  session: TimerSession,
  announcement: AnnouncementState,
  cueIdPrefix?: string,
): CueStatus {
  const fullId = cueIdPrefix ? `${cueIdPrefix}-${cue.id}` : cue.id;
  const isActiveDirect =
    (announcement.activeCueId === fullId ||
      (!cueIdPrefix && announcement.activeCueId === cue.id)) &&
    !announcement.isLingering;
  if (isActiveDirect) return 'speaking';
  if (announcement.queuedCueIds.includes(fullId)) return 'queued';
  if (session.firedCueIds.includes(cue.id)) return 'done';
  if (session.skippedCueIds.includes(cue.id)) return 'skipped';
  return 'pending';
}

function getCompactCueMeta(
  cue: ParsedCue,
  scheduledMs: number | null,
  clockFormat: '24h' | '12h',
): { text: string; isEnd: boolean } | null {
  if (scheduledMs !== null) {
    return {
      text: formatClockTime(scheduledMs, clockFormat, false),
      isEnd: cue.triggerKind === 'END',
    };
  }
  if (cue.triggerKind === 'MANUAL') return null;
  switch (cue.triggerKind) {
    case 'PRE':
      return { text: `-${cue.minutesOffset ?? 0}m`, isEnd: false };
    case 'READING_START':
      return { text: 'Read', isEnd: false };
    case 'START':
      return { text: 'Start', isEnd: false };
    case 'REMAIN':
      return { text: `-${cue.minutesOffset ?? 0}m`, isEnd: false };
    case 'END':
      return { text: 'End', isEnd: true };
    default:
      return null;
  }
}

export const CueTimelinePanel = memo(function CueTimelinePanel({
  exam,
  cues,
  session,
  dualMode = false,
  secondaryExam = null,
  secondaryCues = [],
  secondarySession = null,
  secondaryResolvedLanguage = 'en',
  announcement,
  resolvedLanguage,
  clockFormat,
  isMuted = false,
  onUnmute,
  onSpeakCueNow,
  onPauseResumeSpeech,
  onSkipPause,
  onStopSpeech,
  onOpenScriptsSettings,
}: CueTimelinePanelProps) {
  const [selectedBoard, setSelectedBoard] = useState<1 | 2>(1);

  const hasSeparateBoardCues = Boolean(
    dualMode &&
      exam &&
      secondaryExam &&
      secondarySession &&
      (resolvedLanguage !== secondaryResolvedLanguage ||
        !haveSameWritingEnd(session, exam, secondarySession, secondaryExam)),
  );

  const activeBoard: 1 | 2 = hasSeparateBoardCues ? selectedBoard : 1;
  const viewCues = activeBoard === 2 ? secondaryCues : cues;
  const viewSession = activeBoard === 2 ? secondarySession ?? session : session;
  const cuePrefix = activeBoard === 2 ? 'board2' : undefined;

  const recommendedCueId = getNextRecommendedCueId(viewSession, viewCues);

  const isBoard1Speaking = Boolean(
    announcement.activeCueId &&
      !announcement.isLingering &&
      !announcement.activeCueId.startsWith('board2-') &&
      !announcement.activeCueId.startsWith('test-'),
  );
  const isBoard2Speaking = Boolean(
    announcement.activeCueId &&
      !announcement.isLingering &&
      announcement.activeCueId.startsWith('board2-'),
  );

  const doneCount = viewCues.filter((c) => viewSession.firedCueIds.includes(c.id)).length;

  const stageGroups: Array<{ key: string; label: string; items: ParsedCue[] }> = [
    {
      key: 'pre',
      label: 'Pre-Exam',
      items: viewCues.filter((c) => c.stage === 'pre'),
    },
    {
      key: 'exam',
      label: 'In-Exam',
      items: viewCues.filter(
        (c) => c.stage === 'reading' || c.stage === 'writing' || c.stage === 'end',
      ),
    },
    {
      key: 'post',
      label: 'Post-Exam',
      items: viewCues.filter((c) => c.stage === 'post'),
    },
  ].filter((g) => g.items.length > 0);

  const calcMismatch = Boolean(dualMode && exam && secondaryExam && isCalculatorMismatch(exam, secondaryExam));
  const calcPolicy = exam ? getCalculatorPolicy(exam) : 'neutral';
  const materialsDiffer = Boolean(
    dualMode &&
      exam &&
      secondaryExam &&
      exam.materials.trim() &&
      secondaryExam.materials.trim() &&
      exam.materials.trim() !== secondaryExam.materials.trim(),
  );

  return (
    <div className="instrument-frame h-full flex flex-col overflow-hidden">
      {/* Compact Precision Header */}
      <div className="flex shrink-0 items-center justify-between gap-2 px-3.5 py-2.5 border-b border-edge-subtle">
        <div className="flex items-center gap-2 min-w-0">
          <Volume2 className="h-4 w-4 shrink-0 text-gold-text" aria-hidden="true" />
          <h2 className="text-xs font-bold tracking-[0.12em] uppercase truncate text-ink">
            Announcements
          </h2>
          <span className="rounded-tag border border-edge-subtle bg-surface-muted px-2 py-0.5 text-[11px] font-bold tabular-nums shrink-0 text-ink-secondary">
            {doneCount}/{viewCues.length}
          </span>
          {announcement.queuedCueIds.length > 0 && (
            <span className="rounded-tag border border-status-warn-border bg-status-warn-bg px-2 py-0.5 text-[11px] font-bold shrink-0 text-status-warn-text">
              +{announcement.queuedCueIds.length} queued
            </span>
          )}
        </div>

        {isMuted && (
          <span
            data-testid="cue-panel-muted-chip"
            className="inline-flex items-center gap-1 rounded-tag border border-status-crit-border bg-status-crit-bg px-2 py-0.5 text-[11px] font-bold shrink-0 text-status-crit-text"
          >
            <VolumeX className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>Muted</span>
            {onUnmute && (
              <button
                type="button"
                data-inline-link=""
                onClick={onUnmute}
                className="underline underline-offset-2 font-extrabold hover:opacity-80 cursor-pointer"
              >
                Unmute
              </button>
            )}
          </span>
        )}
      </div>

      <div className="flex-1 min-h-0 flex flex-col">
        {/* Dual-Board Switcher — ONLY shown when the 2 exams have different end times or languages */}
        {hasSeparateBoardCues && secondaryExam && secondarySession && (
          <div
            role="group"
            aria-label="Select announcement cue board"
            className="grid shrink-0 grid-cols-2 border-b border-edge-subtle bg-surface-muted text-xs font-bold"
          >
            <button
              type="button"
              aria-pressed={activeBoard === 1}
              data-testid="cue-board-tab-1"
              onClick={() => setSelectedBoard(1)}
              className={`flex min-h-10 items-center justify-center gap-1.5 border-b-2 px-3 py-2 min-w-0 transition cursor-pointer ${
                activeBoard === 1
                  ? 'border-board1-border bg-surface text-brand-text'
                  : 'border-transparent text-ink-muted hover:bg-surface-hover hover:text-ink'
              }`}
              title={`Board 1: ${exam?.subject ?? 'Primary'}`}
            >
              <span className="truncate">B1: {exam?.subject ?? 'Primary'}</span>
              {isBoard1Speaking && (
                <Volume2
                  aria-label="Board 1 speaking"
                  className="h-3.5 w-3.5 shrink-0 animate-gentle-pulse"
                />
              )}
            </button>
            <button
              type="button"
              aria-pressed={activeBoard === 2}
              data-testid="cue-board-tab-2"
              onClick={() => setSelectedBoard(2)}
              className={`flex min-h-10 items-center justify-center gap-1.5 border-b-2 border-l border-l-edge-subtle px-3 py-2 min-w-0 transition cursor-pointer ${
                activeBoard === 2
                  ? 'border-b-board2-border bg-surface text-gold-text'
                  : 'border-b-transparent text-ink-muted hover:bg-surface-hover hover:text-ink'
              }`}
              title={`Board 2: ${secondaryExam.subject}`}
            >
              <span className="truncate">B2: {secondaryExam.subject}</span>
              {isBoard2Speaking && (
                <Volume2
                  aria-label="Board 2 speaking"
                  className="h-3.5 w-3.5 shrink-0 animate-gentle-pulse"
                />
              )}
            </button>
          </div>
        )}

        {/* Flat Chronological Single-Column Cue List with Subtle Stage Micro-Headers & Bounded Scroll */}
        {viewCues.length === 0 ? (
          <p className="px-3.5 py-3 text-xs text-ink-muted">
            No valid announcement cues found.{' '}
            <button
              type="button"
              data-inline-link=""
              onClick={onOpenScriptsSettings}
              className="font-bold underline underline-offset-2 text-brand-text hover:opacity-80 cursor-pointer"
            >
              Edit Scripts
            </button>
          </p>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-edge">
            {stageGroups.map((group) => (
              <div key={group.key} className="divide-y divide-edge-subtle">
                {stageGroups.length > 1 && (
                  <div className="bg-surface-muted/70 px-3.5 py-1 text-[11px] font-bold uppercase tracking-[0.12em] text-ink-muted">
                    {group.label}
                  </div>
                )}
                {group.items.map((cue) => {
                  const status = getCueStatus(cue, viewSession, announcement, cuePrefix);
                  const isThisCueActive = status === 'speaking';
                  const isThisCuePaused = isThisCueActive && announcement.isPaused;
                  const isUpNext = status === 'pending' && cue.id === recommendedCueId;
                  const scheduledMs = getCueScheduledTimestamp(cue, viewSession);
                  const cleanLabel = stripSectionPrefix(cue.label);
                  const compactMeta = getCompactCueMeta(cue, scheduledMs, clockFormat);
                  const dualHint = getDualCueHintBadge({
                    cue,
                    board: activeBoard,
                    dualMode,
                    exam1: exam,
                    exam2: secondaryExam,
                    session1: session,
                    session2: secondarySession,
                    lang1: resolvedLanguage,
                    lang2: secondaryResolvedLanguage,
                  });

                  const activeBadgeLabel = isThisCueActive
                    ? announcement.isChimePlaying
                      ? 'Chime...'
                      : isThisCuePaused
                        ? 'Paused'
                        : 'Speaking'
                    : null;

                  return (
                    <div
                      key={`${activeBoard}-${cue.id}`}
                      data-testid={`cue-row-${cue.id}`}
                      className={`flex items-center justify-between gap-x-2 gap-y-2 px-3.5 py-2 transition-colors ${
                        isThisCueActive ? 'flex-wrap bg-surface-active' : ''
                      } ${
                        !isThisCueActive && isUpNext
                          ? 'bg-surface-hover'
                          : !isThisCueActive && status === 'done'
                            ? 'bg-surface-muted/45'
                            : !isThisCueActive
                              ? 'hover:bg-surface-hover/60'
                              : ''
                      }`}
                    >
                      <div className={isThisCueActive ? 'min-w-[140px] flex-1' : 'min-w-0 flex-1'}>
                        <div className="flex items-center gap-2 min-w-0">
                          {isThisCueActive ? (
                            <span
                              aria-hidden="true"
                              className="voice-meter text-gold-text"
                              data-paused={isThisCuePaused ? 'true' : 'false'}
                            >
                              <span />
                              <span />
                              <span />
                            </span>
                          ) : status === 'done' ? (
                            <CheckCircle2
                              aria-label="Done"
                              className="h-3.5 w-3.5 shrink-0 text-success-text"
                            />
                          ) : status === 'skipped' ? (
                            <SkipForward
                              aria-label="Skipped"
                              className="h-3.5 w-3.5 shrink-0 text-ink-muted"
                            />
                          ) : isUpNext ? (
                            <span
                              aria-hidden="true"
                              className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center"
                            >
                              <span className="h-2 w-2 rounded-[2px] bg-gold-text" />
                            </span>
                          ) : null}

                          <span
                            className={`text-xs xl:text-[13px] leading-5 font-semibold truncate ${
                              status === 'done' ? 'text-ink-muted' : 'text-ink'
                            }`}
                            title={cleanLabel}
                          >
                            {cleanLabel}
                          </span>

                          {isUpNext && !activeBadgeLabel && (
                            <span className="rounded-tag border border-status-warn-border bg-status-warn-bg px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide shrink-0 text-status-warn-text">
                              Next
                            </span>
                          )}

                          {status === 'queued' && (
                            <span className="text-[11px] font-bold text-brand-text shrink-0">
                              Queued
                            </span>
                          )}

                          {activeBadgeLabel ? (
                            <span
                              className={`rounded-tag px-1.5 py-0.5 text-[11px] font-bold shrink-0 ${
                                isThisCuePaused
                                  ? 'bg-gold-btn text-gold-btn-text'
                                  : 'bg-status-warn-bg text-status-warn-text'
                              }`}
                            >
                              {activeBadgeLabel}
                            </span>
                          ) : (
                            compactMeta && (
                              <span
                                className={`text-[11px] font-semibold tabular-nums shrink-0 ${
                                  compactMeta.isEnd ? 'text-danger-text' : 'text-ink-muted'
                                }`}
                              >
                                {compactMeta.text}
                              </span>
                            )
                          )}
                        </div>

                        {dualHint && (
                          <span
                            data-testid={`dual-hint-${cue.id}`}
                            className={`mt-1 inline-block rounded-tag border px-1.5 py-0.5 text-[11px] font-bold ${
                              dualHint.includes('Only')
                                ? 'border-status-warn-border bg-status-warn-bg text-status-warn-text'
                                : 'border-status-success-border bg-status-success-bg text-status-success-text'
                            }`}
                          >
                            {dualHint}
                          </span>
                        )}
                      </div>

                      {/* Accessible Play / Pause / Stop Controls (wraps cleanly on active transport) */}
                      <div className="ml-auto flex items-center gap-1.5 shrink-0">
                        {isThisCueActive ? (
                          <>
                            {announcement.pauseRemainingSec > 0 && (
                              <button
                                type="button"
                                onClick={onSkipPause}
                                title="Skip compliance pause"
                                aria-label={`Skip ${Math.ceil(announcement.pauseRemainingSec)} second compliance pause`}
                                className="btn-instrument inline-flex min-h-9 items-center gap-0.5 bg-gold-btn hover:bg-gold-btn-hover px-2 py-1 text-xs font-bold text-gold-btn-text tabular-nums cursor-pointer"
                              >
                                <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                                {Math.ceil(announcement.pauseRemainingSec)}s
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={onPauseResumeSpeech}
                              data-testid={`cue-pause-resume-${cue.id}`}
                              title={isThisCuePaused ? 'Resume announcement' : 'Pause announcement'}
                              aria-label={
                                isThisCuePaused ? 'Resume announcement' : 'Pause announcement'
                              }
                              className={`btn-instrument inline-flex h-11 w-11 lg:h-9 lg:w-9 items-center justify-center cursor-pointer ${
                                isThisCuePaused
                                  ? 'bg-success hover:bg-success-hover text-success-on'
                                  : 'bg-pause-btn hover:bg-pause-btn-hover text-pause-btn-text'
                              }`}
                            >
                              {isThisCuePaused ? (
                                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                              ) : (
                                <Pause className="h-4 w-4" aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={onStopSpeech}
                              data-testid={`cue-stop-${cue.id}`}
                              title="Stop announcement"
                              aria-label="Stop announcement"
                              className="btn-instrument inline-flex h-11 w-11 lg:h-9 lg:w-9 items-center justify-center bg-danger hover:bg-danger-hover text-danger-on cursor-pointer"
                            >
                              <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onSpeakCueNow(cue, activeBoard)}
                            data-testid={`speak-now-${cue.id}`}
                            aria-label={`Play ${cleanLabel}`}
                            title={status === 'done' ? 'Replay announcement' : 'Play announcement'}
                            className={`btn-instrument inline-flex h-11 w-11 lg:h-9 lg:w-9 items-center justify-center cursor-pointer ${
                              status === 'done'
                                ? 'border border-edge-strong bg-surface-muted hover:bg-brand text-ink-muted hover:text-brand-on'
                                : isUpNext
                                  ? 'bg-brand hover:bg-brand-hover text-brand-on'
                                  : 'border border-secondary-btn-border bg-secondary-btn hover:bg-brand text-secondary-btn-text hover:text-brand-on'
                            }`}
                          >
                            <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}

        {/* Invigilator-Only Exam Materials & Script Footer — pinned cleanly below scrollable cues */}
        {exam && (
          <div className="mt-auto shrink-0 border-t border-edge bg-surface-muted/55 px-3.5 py-2.5 space-y-2 text-xs">
            <div className="flex items-start gap-2">
              <FileText
                className="h-3.5 w-3.5 shrink-0 mt-0.5 text-brand-text"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                  Desk Materials
                </div>
                {materialsDiffer && secondaryExam ? (
                  <div className="space-y-0.5 text-ink-secondary leading-snug">
                    <div className="truncate" title={exam.materials}>
                      <span className="font-bold text-board1-accent">B1:</span> {exam.materials}
                    </div>
                    <div className="truncate" title={secondaryExam.materials}>
                      <span className="font-bold text-board2-accent">B2:</span>{' '}
                      {secondaryExam.materials}
                    </div>
                  </div>
                ) : (
                  <div
                    className="font-semibold text-ink-secondary leading-snug"
                    title={exam.materials}
                  >
                    {exam.materials.trim() || 'Default question paper & answer sheet'}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-edge-subtle">
              <div className="flex flex-wrap items-center gap-1.5">
                {calcMismatch ? (
                  <span className="inline-flex items-center gap-1 rounded-tag border border-status-warn-border bg-status-warn-bg px-2 py-0.5 text-[11px] font-bold text-status-warn-text">
                    <Calculator className="h-3 w-3" aria-hidden="true" />
                    Split Calc
                  </span>
                ) : calcPolicy !== 'neutral' ? (
                  <span
                    className={`inline-flex items-center gap-1 rounded-tag border px-2 py-0.5 text-[11px] font-bold ${
                      calcPolicy === 'allowed'
                        ? 'border-status-success-border bg-status-success-bg text-status-success-text'
                        : 'border-status-crit-border bg-status-crit-bg text-status-crit-text'
                    }`}
                  >
                    <Calculator className="h-3 w-3" aria-hidden="true" />
                    {calcPolicy === 'allowed' ? 'Calc OK' : 'No Calc'}
                  </span>
                ) : null}
              </div>

              <button
                type="button"
                onClick={onOpenScriptsSettings}
                className="btn-instrument inline-flex min-h-8 items-center gap-1 px-2 py-1 text-xs font-semibold text-brand-text hover:bg-surface-hover cursor-pointer"
              >
                <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                Edit Script
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

interface InvigilatorRemindersStripProps {
  exam: ExamItem | null;
  session: TimerSession;
  dualMode?: boolean;
  secondaryExam?: ExamItem | null;
  secondarySession?: TimerSession | null;
  nowMs: number;
  theme: 'dark' | 'light';
  emergencyContact: string;
}

export const InvigilatorRemindersStrip = memo(function InvigilatorRemindersStrip({
  exam,
  session,
  dualMode = false,
  secondaryExam = null,
  secondarySession = null,
  nowMs,
  emergencyContact,
}: InvigilatorRemindersStripProps) {
  const [f1Acknowledged, setF1Acknowledged] = useState<boolean>(false);

  const isSessionIdleForReset =
    session.phase === 'IDLE' && (!secondarySession || secondarySession.phase === 'IDLE');

  useEffect(() => {
    if (isSessionIdleForReset) {
      setF1Acknowledged(false);
    }
  }, [isSessionIdleForReset]);

  const metrics1 = getTimerMetrics(session, exam, nowMs);
  const metrics2 =
    dualMode && secondaryExam && secondarySession
      ? getTimerMetrics(secondarySession, secondaryExam, nowMs)
      : null;

  const writingElapsedMin =
    Math.max(metrics1.writingElapsedMs, metrics2?.writingElapsedMs ?? 0) / 60_000;
  const anyBoardWriting =
    session.phase === 'WRITING' || (dualMode && secondarySession?.phase === 'WRITING');
  const anyBoardFinished =
    session.phase === 'FINISHED' || (dualMode && secondarySession?.phase === 'FINISHED');

  return (
    <section
      aria-label="Invigilator-only handbook reminders"
      data-testid="invigilator-reminders"
      className="instrument-frame border-status-warn-border! px-4 py-3 text-xs text-ink-secondary"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-xs text-ink">
          <ShieldAlert className="h-4 w-4 text-gold-text shrink-0" aria-hidden="true" />
          <span>Invigilator-Only Notes (Not shown on Student Projector)</span>
        </div>
        {emergencyContact && (
          <span className="inline-flex items-center gap-1 font-bold text-danger-text">
            <Phone className="h-3.5 w-3.5" aria-hidden="true" />
            {emergencyContact}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-edge-subtle">
        <div
          className={`px-2.5 py-2 rounded-control ${
            anyBoardWriting && writingElapsedMin >= 14 && !f1Acknowledged
              ? 'bg-status-warn-bg text-status-warn-text font-semibold'
              : ''
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="font-bold text-ink">F.1 (+15m):</span> Attendance Record Card for
              janitor &amp; clear vacant seats (F.2).
            </div>
            <label className="inline-flex min-h-6 items-center gap-1.5 shrink-0 cursor-pointer text-xs font-semibold">
              <input
                type="checkbox"
                checked={f1Acknowledged}
                onChange={(e) => setF1Acknowledged(e.target.checked)}
                className="h-4 w-4"
              />
              Done
            </label>
          </div>
        </div>
        <div
          className={`px-2.5 py-2 rounded-control ${
            anyBoardWriting && writingElapsedMin >= 30
              ? 'bg-status-info-bg text-status-info-text font-semibold'
              : ''
          }`}
        >
          <span className="font-bold text-ink">E.3 (+30m):</span> Late &gt;30 min must be warned
          script may not be accepted. 1 toilet pass (C.5).
        </div>
        <div
          className={`px-2.5 py-2 rounded-control ${
            anyBoardFinished ? 'bg-status-success-bg text-status-success-text font-semibold' : ''
          }`}
        >
          <span className="font-bold text-ink">G.3–G.5:</span> Collect scripts in ascending class
          number order &amp; verify count before Dismissal.
        </div>
      </div>
    </section>
  );
});
