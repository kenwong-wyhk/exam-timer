import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Pause,
  Phone,
  Play,
  ShieldAlert,
  SkipForward,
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
import { formatClockTime } from '../lib/languageUtils';
import {
  getDualCueHintBadge,
  haveSameWritingEnd,
} from '../lib/dualAnnouncementUtils';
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

export function CueTimelinePanel({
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
  theme,
  isMuted = false,
  onUnmute,
  onSpeakCueNow,
  onPauseResumeSpeech,
  onSkipPause,
  onStopSpeech,
  onOpenScriptsSettings,
}: CueTimelinePanelProps) {
  const isDark = theme === 'dark';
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

  const stageGroups: Array<{ key: string; items: ParsedCue[] }> = [
    {
      key: 'pre',
      items: viewCues.filter((c) => c.stage === 'pre'),
    },
    {
      key: 'exam',
      items: viewCues.filter(
        (c) => c.stage === 'reading' || c.stage === 'writing' || c.stage === 'end',
      ),
    },
    {
      key: 'post',
      items: viewCues.filter((c) => c.stage === 'post'),
    },
  ].filter((g) => g.items.length > 0);

  return (
    <div
      className={`h-full flex flex-col rounded-2xl border shadow-xs ${
        isDark
          ? 'bg-[#001D44] border-[#1A5CA8]/70'
          : 'bg-white border-[#C5D5E8]'
      }`}
    >
      {/* Compact Header */}
      <div
        className={`flex items-center justify-between gap-2 px-3 py-2.5 border-b ${
          isDark ? 'border-[#1A4E8C]' : 'border-[#D7E3F0]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Volume2
            className={`h-3.5 w-3.5 shrink-0 ${isDark ? 'text-[#EFBD2D]' : 'text-[#004898]'}`}
          />
          <h2
            className={`text-xs font-bold tracking-wider uppercase truncate ${
              isDark ? 'text-white' : 'text-[#004898]'
            }`}
          >
            Announcements
          </h2>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums shrink-0 ${
              isDark
                ? 'bg-[#003471] text-[#D7E8FC]'
                : 'bg-[#EBF2FA] text-[#004898]'
            }`}
          >
            {doneCount}/{viewCues.length}
          </span>
          {announcement.queuedCueIds.length > 0 && (
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${
                isDark ? 'bg-white/15 text-[#FCE28A]' : 'bg-[#004898]/15 text-[#004898]'
              }`}
            >
              +{announcement.queuedCueIds.length} queued
            </span>
          )}
        </div>

        {isMuted && (
          <span
            data-testid="cue-panel-muted-chip"
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-bold shrink-0 ${
              isDark
                ? 'bg-[#D7000F]/25 border-[#FF5A65]/70 text-[#FFD6D9]'
                : 'bg-[#FDF0F1] border-[#D7000F]/60 text-[#D7000F]'
            }`}
          >
            <VolumeX className="h-3 w-3 shrink-0" />
            <span>Muted</span>
            {onUnmute && (
              <button
                type="button"
                onClick={onUnmute}
                className="underline underline-offset-2 font-extrabold hover:opacity-80 cursor-pointer"
              >
                Unmute
              </button>
            )}
          </span>
        )}
      </div>

      <div className="p-2.5 space-y-2 flex-1">
        {/* Dual-Board Switcher — ONLY shown when the 2 exams have different end times or languages */}
        {hasSeparateBoardCues && secondaryExam && secondarySession && (
          <div
            className={`grid grid-cols-2 gap-1 rounded-lg border p-0.5 text-[11px] font-bold ${
              isDark
                ? 'bg-[#001430] border-[#1A4E8C]'
                : 'bg-[#F5F8FC] border-[#C5D5E8]'
            }`}
          >
            <button
              type="button"
              data-testid="cue-board-tab-1"
              onClick={() => setSelectedBoard(1)}
              className={`flex items-center justify-center gap-1 rounded-md px-2 py-1 min-w-0 transition cursor-pointer ${
                activeBoard === 1
                  ? 'bg-[#004898] text-white shadow-xs'
                  : isDark
                    ? 'text-[#9EC4F0] hover:text-white'
                    : 'text-[#004898] hover:bg-[#EBF2FA]'
              }`}
              title={`Board 1: ${exam?.subject ?? 'Primary'}`}
            >
              <span className="truncate">B1: {exam?.subject ?? 'Primary'}</span>
              {isBoard1Speaking && (
                <Volume2
                  aria-label="Board 1 speaking"
                  className="h-3 w-3 shrink-0 text-[#EFBD2D] animate-gentle-pulse"
                />
              )}
            </button>
            <button
              type="button"
              data-testid="cue-board-tab-2"
              onClick={() => setSelectedBoard(2)}
              className={`flex items-center justify-center gap-1 rounded-md px-2 py-1 min-w-0 transition cursor-pointer ${
                activeBoard === 2
                  ? 'bg-[#C59436] text-white shadow-xs'
                  : isDark
                    ? 'text-[#FCE28A] hover:text-white'
                    : 'text-[#8A5600] hover:bg-[#FEF4D6]'
              }`}
              title={`Board 2: ${secondaryExam.subject}`}
            >
              <span className="truncate">B2: {secondaryExam.subject}</span>
              {isBoard2Speaking && (
                <Volume2
                  aria-label="Board 2 speaking"
                  className="h-3 w-3 shrink-0 animate-gentle-pulse"
                />
              )}
            </button>
          </div>
        )}

        {/* Compact Chronological Single-Column Cue List */}
        {viewCues.length === 0 ? (
          <p className={`px-1 py-2 text-xs ${isDark ? 'text-[#9EC4F0]' : 'text-slate-600'}`}>
            No valid announcement cues found.{' '}
            <button
              type="button"
              onClick={onOpenScriptsSettings}
              className="font-bold underline underline-offset-2 hover:opacity-80 cursor-pointer"
            >
              Edit Scripts
            </button>
          </p>
        ) : (
          <div>
            {stageGroups.map((group, groupIndex) => (
              <div
                key={group.key}
                className={
                  groupIndex > 0
                    ? `mt-2 pt-2 border-t ${
                        isDark ? 'border-[#1A4E8C]/70' : 'border-[#DCE6F2]'
                      }`
                    : ''
                }
              >
                <div className="space-y-1.5">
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
                          : null
                      : null;

                    return (
                      <div
                        key={`${activeBoard}-${cue.id}`}
                        data-testid={`cue-row-${cue.id}`}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 xl:px-3 xl:py-2 transition ${
                          isThisCueActive
                            ? isDark
                              ? 'bg-[#00387A] border-[#EFBD2D] shadow-xs'
                              : 'bg-[#EBF2FA] border-[#004898] shadow-xs'
                            : isUpNext
                              ? isDark
                                ? 'bg-[#002657] border-[#3B8CE8] shadow-xs'
                                : 'bg-[#F0F6FF] border-[#004898] shadow-xs'
                              : status === 'done'
                                ? isDark
                                  ? 'bg-[#001532]/70 border-[#143D70]'
                                  : 'bg-[#F8FAFD] border-[#DCE6F2]'
                                : isDark
                                  ? 'bg-[#001635] border-[#1A4E8C]'
                                  : 'bg-white border-[#D3E0EE]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {isThisCueActive ? (
                              <Volume2
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  isThisCuePaused ? '' : 'animate-gentle-pulse'
                                } ${isDark ? 'text-[#EFBD2D]' : 'text-[#004898]'}`}
                              />
                            ) : status === 'done' ? (
                              <CheckCircle2
                                aria-label="Done"
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  isDark ? 'text-emerald-400' : 'text-emerald-600'
                                }`}
                              />
                            ) : status === 'skipped' ? (
                              <SkipForward
                                aria-label="Skipped"
                                className="h-3 w-3 shrink-0 opacity-50"
                              />
                            ) : isUpNext ? (
                              <span
                                aria-hidden="true"
                                className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                                  isDark ? 'bg-[#EFBD2D]' : 'bg-[#004898]'
                                }`}
                              />
                            ) : null}

                            <span
                              className={`text-xs xl:text-[13px] font-semibold truncate ${
                                status === 'done' ? 'opacity-65' : ''
                              }`}
                              title={cleanLabel}
                            >
                              {cleanLabel}
                            </span>

                            {status === 'queued' && (
                              <span className="text-[10px] font-bold text-[#7BB4F8] shrink-0">
                                Queued
                              </span>
                            )}

                            {activeBadgeLabel ? (
                              <span
                                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${
                                  isThisCuePaused
                                    ? 'bg-amber-500 text-slate-950'
                                    : isDark
                                      ? 'bg-white/15 text-[#FCE28A]'
                                      : 'bg-[#004898]/15 text-[#004898]'
                                }`}
                              >
                                {activeBadgeLabel}
                              </span>
                            ) : (
                              compactMeta && (
                                <span
                                  className={`text-[10px] font-semibold tabular-nums shrink-0 ${
                                    compactMeta.isEnd
                                      ? isDark
                                        ? 'text-[#FF8A92]'
                                        : 'text-[#D7000F]'
                                      : isDark
                                        ? 'text-[#9EC4F0]'
                                        : 'text-slate-500'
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
                              className={`mt-0.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                dualHint.includes('Only')
                                  ? isDark
                                    ? 'bg-[#EFBD2D]/20 text-[#FCE28A] border border-[#EFBD2D]/50'
                                    : 'bg-[#FEF4D6] text-[#8A5600] border border-[#C59436]'
                                  : isDark
                                    ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40'
                                    : 'bg-emerald-50 text-emerald-800 border border-emerald-400'
                              }`}
                            >
                              {dualHint}
                            </span>
                          )}
                        </div>

                        {/* Compact Play / Pause / Stop Controls */}
                        <div className="flex items-center gap-1 shrink-0">
                          {isThisCueActive ? (
                            <>
                              {announcement.pauseRemainingSec > 0 && (
                                <button
                                  type="button"
                                  onClick={onSkipPause}
                                  title="Skip compliance pause"
                                  className="inline-flex items-center gap-0.5 rounded-lg bg-[#C59436] hover:bg-[#AE7E24] px-1.5 py-1 text-[10px] font-bold text-white tabular-nums transition cursor-pointer"
                                >
                                  <SkipForward className="h-3 w-3" />
                                  {Math.ceil(announcement.pauseRemainingSec)}s
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={onPauseResumeSpeech}
                                data-testid={`cue-pause-resume-${cue.id}`}
                                title={isThisCuePaused ? 'Resume announcement' : 'Pause announcement'}
                                aria-label={isThisCuePaused ? 'Resume announcement' : 'Pause announcement'}
                                className={`inline-flex h-7 w-7 xl:h-8 xl:w-8 items-center justify-center rounded-lg transition cursor-pointer ${
                                  isThisCuePaused
                                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                    : 'bg-[#EFBD2D] hover:bg-[#F6D365] text-[#001836]'
                                }`}
                              >
                                {isThisCuePaused ? (
                                  <Play className="h-3.5 w-3.5 fill-current" />
                                ) : (
                                  <Pause className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={onStopSpeech}
                                data-testid={`cue-stop-${cue.id}`}
                                title="Stop announcement"
                                aria-label="Stop announcement"
                                className="inline-flex h-7 w-7 xl:h-8 xl:w-8 items-center justify-center rounded-lg bg-[#D7000F] hover:bg-[#B8000D] text-white transition cursor-pointer"
                              >
                                <Square className="h-3.5 w-3.5 fill-current" />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onSpeakCueNow(cue, activeBoard)}
                              data-testid={`speak-now-${cue.id}`}
                              aria-label={`Play ${cleanLabel}`}
                              title={status === 'done' ? 'Replay announcement' : 'Play announcement'}
                              className={`inline-flex h-7 w-7 xl:h-8 xl:w-8 items-center justify-center rounded-lg transition cursor-pointer ${
                                status === 'done'
                                  ? isDark
                                    ? 'bg-[#002452] hover:bg-[#004898] text-[#CFE4FF] border border-[#2868B5]/70'
                                    : 'bg-white hover:bg-[#004898] text-[#004898] hover:text-white border border-[#B8CDE6]'
                                  : isUpNext
                                    ? isDark
                                      ? 'bg-[#004898] hover:bg-[#0058B8] text-white ring-1 ring-[#EFBD2D]/70 border border-[#5A9FEF]'
                                      : 'bg-[#004898] hover:bg-[#0058B8] text-white ring-1 ring-[#004898]/40'
                                    : isDark
                                      ? 'bg-[#004898] hover:bg-[#0058B8] text-white border border-[#3B82D6]'
                                      : 'bg-[#004898] hover:bg-[#0058B8] text-white'
                              }`}
                            >
                              <Play className="h-3.5 w-3.5 fill-current" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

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

export function InvigilatorRemindersStrip({
  exam,
  session,
  dualMode = false,
  secondaryExam = null,
  secondarySession = null,
  nowMs,
  theme,
  emergencyContact,
}: InvigilatorRemindersStripProps) {
  const isDark = theme === 'dark';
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
    <div
      data-testid="invigilator-reminders"
      className={`rounded-2xl border px-4 py-3 text-xs ${
        isDark
          ? 'bg-[#001430]/90 border-[#C59436]/50 text-[#D7E8FC]'
          : 'bg-[#FDF9EE] border-[#C59436]/60 text-slate-800'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-[11px]">
          <ShieldAlert
            className={`h-3.5 w-3.5 ${isDark ? 'text-[#EFBD2D]' : 'text-[#8A5600]'}`}
          />
          <span>Invigilator-Only Notes (Not shown on Student Projector)</span>
        </div>
        {emergencyContact && (
          <span
            className={`inline-flex items-center gap-1 font-bold ${
              isDark ? 'text-[#FF7A82]' : 'text-[#D7000F]'
            }`}
          >
            <Phone className="h-3 w-3" />
            {emergencyContact}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
        <div
          className={`rounded-lg px-2.5 py-1.5 border ${
            anyBoardWriting && writingElapsedMin >= 14 && !f1Acknowledged
              ? isDark
                ? 'bg-[#C59436]/25 border-[#EFBD2D] text-white font-semibold'
                : 'bg-[#FEF3D1] border-[#C59436] text-black font-semibold'
              : isDark
                ? 'bg-[#001D44] border-[#1A4E8C]'
                : 'bg-white border-[#E5D3A3]'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="font-bold">F.1 (+15m):</span> Attendance Record Card for janitor &amp; clear vacant seats (F.2).
            </div>
            <label className="inline-flex items-center gap-1 shrink-0 cursor-pointer text-[11px]">
              <input
                type="checkbox"
                checked={f1Acknowledged}
                onChange={(e) => setF1Acknowledged(e.target.checked)}
                className="accent-emerald-500"
              />
              Done
            </label>
          </div>
        </div>
        <div
          className={`rounded-lg px-2.5 py-1.5 border ${
            anyBoardWriting && writingElapsedMin >= 30
              ? isDark
                ? 'bg-[#004898]/60 border-[#5A9FEF] text-white font-semibold'
                : 'bg-[#EBF2FA] border-[#004898] text-[#00326E] font-semibold'
              : isDark
                ? 'bg-[#001D44] border-[#1A4E8C]'
                : 'bg-white border-[#E5D3A3]'
          }`}
        >
          <span className="font-bold">E.3 (+30m):</span> Late &gt;30 min must be warned script may not be accepted. 1 toilet pass (C.5).
        </div>
        <div
          className={`rounded-lg px-2.5 py-1.5 border ${
            anyBoardFinished
              ? isDark
                ? 'bg-emerald-600/25 border-emerald-400 text-emerald-100 font-semibold'
                : 'bg-emerald-50 border-emerald-600 text-emerald-950 font-semibold'
              : isDark
                ? 'bg-[#001D44] border-[#1A4E8C]'
                : 'bg-white border-[#E5D3A3]'
          }`}
        >
          <span className="font-bold">G.3–G.5:</span> Collect scripts in ascending class number order &amp; verify count before Dismissal.
        </div>
      </div>
    </div>
  );
}

