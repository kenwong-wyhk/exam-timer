import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Columns2,
  EyeOff,
  FileEdit,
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
import { formatRelativeCountdown, getNextRecommendedCueId } from '../lib/uxHelpers';

interface CueTimelinePanelProps {
  exam: ExamItem | null;
  cues: ParsedCue[];
  session: TimerSession;
  dualMode?: boolean;
  secondaryExam?: ExamItem | null;
  secondaryCues?: ParsedCue[];
  secondarySession?: TimerSession | null;
  secondaryResolvedLanguage?: ResolvedLanguage;
  nowMs: number;
  announcement: AnnouncementState;
  resolvedLanguage: ResolvedLanguage;
  clockFormat: '24h' | '12h';
  theme: 'dark' | 'light';
  isCollapsed: boolean;
  isMuted?: boolean;
  onUnmute?: () => void;
  nextPendingTimedCue?: { cue: ParsedCue; triggerAtMs: number } | null;
  onToggleCollapse: () => void;
  onSpeakCueNow: (cue: ParsedCue, board: 1 | 2) => void;
  onPauseResumeSpeech: () => void;
  onSkipPause: () => void;
  onStopSpeech: () => void;
  onOpenScriptsSettings: () => void;
  showInvigilatorReminders: boolean;
  emergencyContact: string;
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

export function CueTimelinePanel({
  exam,
  cues,
  session,
  dualMode = false,
  secondaryExam = null,
  secondaryCues = [],
  secondarySession = null,
  secondaryResolvedLanguage = 'en',
  nowMs,
  announcement,
  resolvedLanguage,
  clockFormat,
  theme,
  isCollapsed,
  isMuted = false,
  onUnmute,
  nextPendingTimedCue = null,
  onToggleCollapse,
  onSpeakCueNow,
  onPauseResumeSpeech,
  onSkipPause,
  onStopSpeech,
  onOpenScriptsSettings,
  showInvigilatorReminders,
  emergencyContact,
}: CueTimelinePanelProps) {
  const isDark = theme === 'dark';
  const [selectedBoard, setSelectedBoard] = useState<1 | 2>(1);
  const [f1Acknowledged, setF1Acknowledged] = useState<boolean>(false);

  const isSessionIdleForReset =
    session.phase === 'IDLE' && (!secondarySession || secondarySession.phase === 'IDLE');

  useEffect(() => {
    if (isSessionIdleForReset) {
      setF1Acknowledged(false);
    }
  }, [isSessionIdleForReset]);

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

  const doneCount = viewCues.filter((c) => viewSession.firedCueIds.includes(c.id)).length;

  const stageGroups: Array<{ key: string; title: string; items: ParsedCue[] }> = [
    {
      key: 'pre',
      title: 'Before Start',
      items: viewCues.filter((c) => c.stage === 'pre'),
    },
    {
      key: 'exam',
      title: 'During Exam',
      items: viewCues.filter(
        (c) => c.stage === 'reading' || c.stage === 'writing' || c.stage === 'end',
      ),
    },
    {
      key: 'post',
      title: 'After Collection',
      items: viewCues.filter((c) => c.stage === 'post'),
    },
  ].filter((g) => g.items.length > 0);

  return (
    <div
      className={`rounded-2xl border shadow-xs ${
        isDark
          ? 'bg-[#001D44] border-[#1A5CA8]/70'
          : 'bg-white border-[#C5D5E8]'
      }`}
    >
      {/* Header / Collapse Toggle */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 px-5 py-3 ${
          isCollapsed
            ? ''
            : `border-b ${isDark ? 'border-[#1A4E8C]' : 'border-[#D7E3F0]'}`
        }`}
      >
        <button
          type="button"
          onClick={onToggleCollapse}
          data-testid="toggle-cue-panel-btn"
          className="flex flex-wrap items-center gap-2.5 text-left cursor-pointer"
        >
          <Volume2 className={`h-4 w-4 ${isDark ? 'text-[#EFBD2D]' : 'text-[#004898]'}`} />
          <h2
            className={`text-sm font-bold tracking-wide uppercase ${
              isDark ? 'text-white' : 'text-[#004898]'
            }`}
          >
            Announcement Cues
          </h2>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${
              isDark
                ? 'bg-[#003471] text-[#D7E8FC]'
                : 'bg-[#EBF2FA] text-[#004898]'
            }`}
          >
            {doneCount} / {viewCues.length} Done
          </span>
          {nextPendingTimedCue && session.phase !== 'IDLE' && (
            <span
              data-testid="next-auto-cue-pill"
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${
                isDark
                  ? 'bg-[#002B5E] border-[#3B82D6]/60 text-[#FCE28A]'
                  : 'bg-[#EBF2FA] border-[#004898]/35 text-[#004898]'
              }`}
            >
              <Clock className="h-3 w-3 shrink-0" />
              Next: {stripSectionPrefix(nextPendingTimedCue.cue.label)} ·{' '}
              {formatClockTime(nextPendingTimedCue.triggerAtMs, clockFormat, false)} (
              {formatRelativeCountdown(nextPendingTimedCue.triggerAtMs - nowMs)})
            </span>
          )}
          <span
            className={`hidden sm:inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
              isDark
                ? 'bg-[#001430] text-[#9EC4F0] border border-[#1D5396]'
                : 'bg-[#F5F8FC] text-slate-600 border border-[#C5D5E8]'
            }`}
          >
            <EyeOff className="h-3 w-3" />
            Hidden in Projector
          </span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {isMuted && (
            <span
              data-testid="cue-panel-muted-chip"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold ${
                isDark
                  ? 'bg-[#D7000F]/25 border-[#FF5A65]/70 text-[#FFD6D9]'
                  : 'bg-[#FDF0F1] border-[#D7000F]/60 text-[#D7000F]'
              }`}
            >
              <VolumeX className="h-3.5 w-3.5 shrink-0" />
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

          <button
            type="button"
            onClick={onOpenScriptsSettings}
            data-testid="edit-scripts-shortcut-btn"
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
              isDark
                ? 'bg-[#002B5E] hover:bg-[#00397A] text-[#CFE4FF] border border-[#2868B5]'
                : 'bg-[#F0F5FB] hover:bg-[#E1ECF8] text-[#004898] border border-[#C5D5E8]'
            }`}
          >
            <FileEdit className="h-3.5 w-3.5" />
            Edit Scripts
          </button>

          <button
            type="button"
            onClick={onToggleCollapse}
            className="inline-flex items-center gap-1 text-xs font-semibold opacity-80 hover:opacity-100 cursor-pointer"
          >
            {isCollapsed ? 'Show' : 'Hide'}
            {isCollapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {!isCollapsed && (
        <div className="p-4 sm:p-5 space-y-4">
          {/* Dual-Board Switcher — ONLY shown when the 2 exams have different durations or languages */}
          {hasSeparateBoardCues && secondaryExam && secondarySession && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 rounded-xl border p-1 bg-black/10 border-current/15">
                <button
                  type="button"
                  data-testid="cue-board-tab-1"
                  onClick={() => setSelectedBoard(1)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    activeBoard === 1
                      ? 'bg-[#004898] text-white shadow-xs'
                      : isDark
                        ? 'text-[#9EC4F0] hover:text-white'
                        : 'text-[#004898] hover:bg-[#EBF2FA]'
                  }`}
                >
                  <Columns2 className="h-3.5 w-3.5" />
                  <span>
                    Board 1: {exam?.subject ?? 'Primary'} ({cues.filter((c) => session.firedCueIds.includes(c.id)).length}/{cues.length})
                  </span>
                  {isBoard1Speaking && (
                    <Volume2
                      aria-label="Board 1 speaking"
                      className="h-3.5 w-3.5 text-[#EFBD2D] animate-gentle-pulse"
                    />
                  )}
                </button>
                <button
                  type="button"
                  data-testid="cue-board-tab-2"
                  onClick={() => setSelectedBoard(2)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    activeBoard === 2
                      ? 'bg-[#C59436] text-white shadow-xs'
                      : isDark
                        ? 'text-[#FCE28A] hover:text-white'
                        : 'text-[#8A5600] hover:bg-[#FEF4D6]'
                  }`}
                >
                  <Columns2 className="h-3.5 w-3.5" />
                  <span>
                    Board 2: {secondaryExam.subject} ({secondaryCues.filter((c) => secondarySession.firedCueIds.includes(c.id)).length}/{secondaryCues.length})
                  </span>
                  {isBoard2Speaking && (
                    <Volume2
                      aria-label="Board 2 speaking"
                      className="h-3.5 w-3.5 animate-gentle-pulse"
                    />
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Compact Play / Pause Cue Buttons (Zero script walls on main screen!) */}
          {viewCues.length === 0 ? (
            <p className={`text-sm ${isDark ? 'text-[#9EC4F0]' : 'text-slate-600'}`}>
              No valid announcement cues found. Click <strong>Edit Scripts</strong> above to configure cues.
            </p>
          ) : (
            <div className="space-y-3.5">
              {stageGroups.map((group) => (
                <div key={group.key} className="space-y-2">
                  <h3
                    className={`text-[11px] font-bold uppercase tracking-wider ${
                      isDark ? 'text-[#9EC4F0]' : 'text-[#004898]'
                    }`}
                  >
                    {group.title}
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    {group.items.map((cue) => {
                      const status = getCueStatus(cue, viewSession, announcement, cuePrefix);
                      const isThisCueActive = status === 'speaking';
                      const isThisCuePaused = isThisCueActive && announcement.isPaused;
                      const isUpNext = status === 'pending' && cue.id === recommendedCueId;
                      const scheduledMs = getCueScheduledTimestamp(cue, viewSession);
                      const cleanLabel = stripSectionPrefix(cue.label);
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

                      return (
                        <div
                          key={`${activeBoard}-${cue.id}`}
                          data-testid={`cue-row-${cue.id}`}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition ${
                            isThisCueActive
                              ? isDark
                                ? 'bg-[#00387A] border-[#EFBD2D] shadow-xs'
                                : 'bg-[#EBF2FA] border-[#004898] shadow-xs'
                              : isUpNext
                                ? isDark
                                  ? 'bg-[#00214B] border-[#3B8CE8] shadow-xs'
                                  : 'bg-[#F5F9FF] border-[#004898] shadow-xs'
                                : status === 'done'
                                  ? isDark
                                    ? 'bg-[#001532]/70 border-[#143D70]'
                                    : 'bg-[#F8FAFD] border-[#DCE6F2]'
                                  : isDark
                                    ? 'bg-[#001635] border-[#1A4E8C]'
                                    : 'bg-white border-[#D3E0EE]'
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1">
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                  cue.triggerKind === 'MANUAL'
                                    ? isDark
                                      ? 'bg-[#C59436]/25 text-[#FCE28A] border border-[#C59436]/60'
                                      : 'bg-[#FEF4D6] text-[#8A5600] border border-[#C59436]/60'
                                    : cue.triggerKind === 'END'
                                      ? isDark
                                        ? 'bg-[#D7000F]/30 text-[#FFD1D4] border border-[#D7000F]/70'
                                        : 'bg-[#FDF0F1] text-[#D7000F] border border-[#D7000F]/50'
                                      : isDark
                                        ? 'bg-[#004898] text-white border border-[#3B82D6]'
                                        : 'bg-[#EBF2FA] text-[#004898] border border-[#004898]/40'
                                }`}
                              >
                                {cue.triggerTag}
                              </span>

                              {isUpNext && (
                                <span
                                  data-testid={`up-next-badge-${cue.id}`}
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${
                                    isDark
                                      ? 'bg-[#3B8CE8]/25 text-[#9EC6F5] border border-[#3B8CE8]/60'
                                      : 'bg-[#004898] text-white'
                                  }`}
                                >
                                  Up Next
                                </span>
                              )}

                              {dualHint && (
                                <span
                                  data-testid={`dual-hint-${cue.id}`}
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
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

                              {scheduledMs !== null && (
                                <span
                                  className={`inline-flex items-center gap-0.5 text-[11px] tabular-nums ${
                                    isDark ? 'text-[#9EC4F0]' : 'text-slate-500'
                                  }`}
                                >
                                  <Clock className="h-3 w-3" />
                                  {formatClockTime(scheduledMs, clockFormat, false)}
                                </span>
                              )}

                              {status === 'done' && (
                                <CheckCircle2
                                  aria-label="Done"
                                  className={`h-3.5 w-3.5 shrink-0 ${
                                    isDark ? 'text-emerald-400' : 'text-emerald-600'
                                  }`}
                                />
                              )}
                              {status === 'skipped' && (
                                <SkipForward
                                  aria-label="Skipped"
                                  className="h-3.5 w-3.5 shrink-0 opacity-50"
                                />
                              )}
                              {status === 'queued' && (
                                <span className="text-[10px] font-bold text-[#7BB4F8]">
                                  Queued
                                </span>
                              )}
                            </div>

                            <div
                              className={`text-xs sm:text-[13px] font-bold truncate ${
                                status === 'done' ? 'opacity-80' : ''
                              }`}
                              title={cleanLabel}
                            >
                              {cleanLabel}
                            </div>
                          </div>

                          {/* Play / Pause (+ Stop when active) Buttons */}
                          <div className="flex items-center gap-1 shrink-0">
                            {isThisCueActive ? (
                              <>
                                {announcement.pauseRemainingSec > 0 && (
                                  <button
                                    type="button"
                                    onClick={onSkipPause}
                                    title="Skip compliance pause"
                                    className="inline-flex items-center gap-0.5 rounded-lg bg-[#C59436] hover:bg-[#AE7E24] px-2 py-1.5 text-[11px] font-bold text-white tabular-nums transition cursor-pointer"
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
                                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                                    isThisCuePaused
                                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                      : 'bg-[#EFBD2D] hover:bg-[#F6D365] text-[#001836]'
                                  }`}
                                >
                                  {isThisCuePaused ? (
                                    <>
                                      <Play className="h-3.5 w-3.5 fill-current" />
                                      Resume
                                    </>
                                  ) : (
                                    <>
                                      <Pause className="h-3.5 w-3.5" />
                                      Pause
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={onStopSpeech}
                                  data-testid={`cue-stop-${cue.id}`}
                                  title="Stop announcement"
                                  aria-label="Stop announcement"
                                  className="inline-flex items-center justify-center rounded-lg bg-[#D7000F] hover:bg-[#B8000D] p-1.5 text-white transition cursor-pointer"
                                >
                                  <Square className="h-3.5 w-3.5 fill-current" />
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onSpeakCueNow(cue, activeBoard)}
                                data-testid={`speak-now-${cue.id}`}
                                title={status === 'done' ? 'Replay announcement' : 'Play announcement'}
                                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                                  status === 'done'
                                    ? isDark
                                      ? 'bg-[#002452] hover:bg-[#004898] text-[#CFE4FF] border border-[#2868B5]/70'
                                      : 'bg-white hover:bg-[#004898] text-[#004898] hover:text-white border border-[#B8CDE6]'
                                    : isDark
                                      ? 'bg-[#004898] hover:bg-[#0058B8] text-white border border-[#3B82D6]'
                                      : 'bg-[#004898] hover:bg-[#0058B8] text-white'
                                }`}
                              >
                                <Play className="h-3.5 w-3.5 fill-current" />
                                Play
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

          {/* Invigilator-Only Handbook Reminders (Strictly never projected!) */}
          {showInvigilatorReminders && (
            <div
              data-testid="invigilator-reminders"
              className={`rounded-xl border px-4 py-3 text-xs ${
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
          )}
        </div>
      )}
    </div>
  );
}
