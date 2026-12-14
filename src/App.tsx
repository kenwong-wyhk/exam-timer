import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  Download,
  FastForward,
  Info,
  Layers,
  MapPin,
  Minimize2,
  Moon,
  Pause,
  Play,
  RefreshCw,
  Settings,
  ShieldCheck,
  SkipForward,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AnnouncementState,
  AppPreferences,
  ConfigMetadata,
  ExamItem,
  ExtensionNotice,
  ParsedCue,
  PersistedAppData,
  ResolvedLanguage,
  ScriptConfig,
  TimerSession,
  VoiceSettings,
} from './types';
import { createStarterAppData } from './data/starterData';
import { syncDocumentTheme } from './lib/themeUtils';
import {
  findConcurrentExam,
  formatClockTime,
  formatScheduleTime,
  formatSpokenSubjectName,
  formatWyhkDate,
  getLanguageDisplayName,
  resolveExamLanguage,
} from './lib/languageUtils';
import {
  buildSmartAnnouncement,
  formatBoardTargetBadge,
  haveSameWritingEnd,
  isDismissalCue,
} from './lib/dualAnnouncementUtils';
import { parseScript } from './lib/scriptParser';
import {
  announcementController,
  INITIAL_ANNOUNCEMENT_STATE,
  resolveVoiceForExam,
} from './lib/speechEngine';
import {
  clearLiveSession,
  fetchHostedExamConfig,
  isConfigNewer,
  loadAppData,
  loadDeviceVenue,
  loadLiveSession,
  mergeHostedConfigUpdate,
  saveAppData,
  saveDeviceVenue,
  saveLiveSession,
} from './lib/storage';
import {
  adjustSessionTime,
  createIdleSession,
  getNextPendingTimedCue,
  getTimerMetrics,
  isSessionActive,
  pauseSession,
  resumeSession,
  startExamSession,
  tickSession,
  wouldAdjustmentEndSession,
} from './lib/timerEngine';
import {
  isProjectorRoute,
  openProjectorPopupWindow,
  ProjectorBroadcaster,
} from './lib/projectorSync';
import {
  formatDocumentTitle,
  getLocalIsoDate,
  getPreExamLeadMinutes,
  resolveAutoScheduleStart,
} from './lib/uxHelpers';
import {
  buildVenueSessionsForDay,
  extractVenueGroups,
  findNextDateForVenue,
  getVenueFloorLabel,
  getVenueRoomCode,
  pickRecommendedSessionForTime,
  type VenueExamSession,
} from './lib/venueUtils';
import { useVoices } from './hooks/useVoices';
import { useWakeLock } from './hooks/useWakeLock';
import { ExamDisplayStage } from './components/ExamDisplayStage';
import {
  InvigilatorControls,
  type AdjustTarget,
} from './components/InvigilatorControls';
import {
  CueTimelinePanel,
  InvigilatorRemindersStrip,
} from './components/CueTimelinePanel';
import { VenueSchedulePanel } from './components/VenueSchedulePanel';
import { ConfirmModal } from './components/ConfirmModal';
import { SetupModal, type SetupTabId } from './components/SetupModal';
import { ProjectorWindowView } from './components/ProjectorWindowView';

interface ClockAnchor {
  anchorRealMs: number;
  anchorVirtualMs: number;
  speedMultiplier: number;
}

interface PendingConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
  onConfirm: () => void;
}

function sanitizeAnnouncementForStudents(ann: AnnouncementState): AnnouncementState {
  if (ann.activeCueId?.startsWith('test-')) {
    return INITIAL_ANNOUNCEMENT_STATE;
  }
  return {
    ...ann,
    lastError: null,
  };
}

function ExamTimerConsole() {
  // Boot once from localStorage / embedded HTML config + recover any live session after accidental reload
  const initialBoot = useMemo(() => {
    const data = loadAppData();
    const live = loadLiveSession(data.exams);
    const hasRecoverable = Boolean(
      live &&
        (live.session.phase !== 'IDLE' ||
          (live.dualMode && live.session2.phase !== 'IDLE')),
    );

    const bootNowMs = Date.now();
    const bootTodayIso = getLocalIsoDate(bootNowMs);
    const allDates = Array.from(
      new Set(
        data.exams
          .map((e) => e.examDate)
          .filter((d): d is string => Boolean(d)),
      ),
    ).sort();

    const groups = extractVenueGroups(data.exams);
    const allVenues = groups.flatMap((g) => g.venues);
    const rawSavedVenue = loadDeviceVenue();
    const matchedVenue = rawSavedVenue
      ? (allVenues.find((v) => v.toLowerCase() === rawSavedVenue.toLowerCase()) ?? null)
      : null;

    const initialVenueDate = (() => {
      if (allDates.includes(bootTodayIso)) return bootTodayIso;
      if (matchedVenue) {
        const nextForVenue = findNextDateForVenue(data.exams, matchedVenue, bootTodayIso);
        if (nextForVenue) return nextForVenue;
        const firstForVenue = findNextDateForVenue(data.exams, matchedVenue, '');
        if (firstForVenue) return firstForVenue;
      }
      return allDates.find((d) => d >= bootTodayIso) ?? allDates[0] ?? bootTodayIso;
    })();

    if (hasRecoverable && live) {
      const nextSelected =
        live.session.examId && data.exams.some((e) => e.id === live.session.examId)
          ? live.session.examId
          : data.selectedExamId;
      const recoveredExam = data.exams.find((e) => e.id === nextSelected) ?? null;
      return {
        data: { ...data, selectedExamId: nextSelected },
        session: live.session,
        session2: live.session2,
        dualMode: live.dualMode,
        secondaryExamId: live.secondaryExamId,
        adjustTarget: live.adjustTarget,
        recovered: true,
        selectedVenue: matchedVenue,
        initialVenueDate: recoveredExam?.examDate || initialVenueDate,
        initialVenuePopover: 'closed' as const,
      };
    }

    // Boot/refresh when idle: always start from the Venue Picker while preloading & highlighting any remembered room
    if (matchedVenue) {
      const daySessions = buildVenueSessionsForDay(
        data.exams,
        matchedVenue,
        initialVenueDate,
      );
      const recommended = pickRecommendedSessionForTime(
        daySessions,
        bootNowMs,
        bootTodayIso,
      );
      if (recommended) {
        return {
          data: { ...data, selectedExamId: recommended.primaryExam.id },
          session: createIdleSession(recommended.primaryExam.id),
          session2: createIdleSession(recommended.secondaryExam?.id ?? null),
          dualMode: recommended.isDual,
          secondaryExamId: recommended.secondaryExam?.id ?? null,
          adjustTarget: 'both' as AdjustTarget,
          recovered: false,
          selectedVenue: matchedVenue,
          initialVenueDate,
          initialVenuePopover: allVenues.length > 0 ? ('rooms' as const) : ('closed' as const),
        };
      }
    }

    return {
      data,
      session: createIdleSession(data.selectedExamId),
      session2: createIdleSession(null),
      dualMode: false,
      secondaryExamId: null as string | null,
      adjustTarget: 'both' as AdjustTarget,
      recovered: false,
      selectedVenue: matchedVenue,
      initialVenueDate,
      initialVenuePopover: allVenues.length > 0 ? ('rooms' as const) : ('closed' as const),
    };
  }, []);

  const [appData, setAppData] = useState<PersistedAppData>(() => initialBoot.data);
  const [session, setSession] = useState<TimerSession>(() => initialBoot.session);

  // Dual-Board (2 concurrent exams in the same venue) state
  const [dualMode, setDualMode] = useState<boolean>(() => initialBoot.dualMode);
  const [secondaryExamId, setSecondaryExamId] = useState<string | null>(
    () => initialBoot.secondaryExamId,
  );
  const [session2, setSession2] = useState<TimerSession>(() => initialBoot.session2);
  const [adjustTarget, setAdjustTarget] = useState<AdjustTarget>(() => initialBoot.adjustTarget);
  const [recoveredNotice, setRecoveredNotice] = useState<boolean>(() => initialBoot.recovered);

  const [announcement, setAnnouncement] = useState<AnnouncementState>(
    () => INITIAL_ANNOUNCEMENT_STATE,
  );
  const [extensionNotice, setExtensionNotice] = useState<ExtensionNotice | null>(null);
  const [isProjectorFullscreen, setIsProjectorFullscreen] = useState(false);
  const [fsControlsVisible, setFsControlsVisible] = useState(false);
  const fsHideTimerRef = useRef<number | null>(null);
  const [setupModalOpen, setSetupModalOpen] = useState(false);
  const [setupInitialTab, setSetupInitialTab] = useState<SetupTabId>('exams');
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showFactoryResetConfirm, setShowFactoryResetConfirm] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmState | null>(null);
  const [popupNotice, setPopupNotice] = useState<string>('');
  const popupNoticeTimerRef = useRef<number | null>(null);
  const [isPopupOpen, setIsPopupOpen] = useState<boolean>(false);
  const popupWindowRef = useRef<Window | null>(null);
  const [hostedUpdate, setHostedUpdate] = useState<PersistedAppData | null>(null);

  // Venue & Date-first mode state (device-local room laptop assignment + floating pop-out)
  const [selectedVenue, setSelectedVenue] = useState<string | null>(
    () => initialBoot.selectedVenue,
  );
  const [selectedVenueDate, setSelectedVenueDate] = useState<string>(
    () => initialBoot.initialVenueDate,
  );
  const [venuePopover, setVenuePopover] = useState<'closed' | 'rooms' | 'slots'>(
    () => initialBoot.initialVenuePopover,
  );

  // Virtual clock anchor for drift-free Date.now() timing + rehearsal fast-forward
  const clockAnchorRef = useRef<ClockAnchor>({
    anchorRealMs: Date.now(),
    anchorVirtualMs: Date.now(),
    speedMultiplier: 1,
  });
  const [speedMultiplier, setSpeedMultiplierState] = useState<number>(1);
  const [isClockOffset, setIsClockOffset] = useState<boolean>(false);
  const [virtualNowMs, setVirtualNowMs] = useState<number>(() => Date.now());

  const getVirtualNow = useCallback((): number => {
    const { anchorRealMs, anchorVirtualMs, speedMultiplier: speed } = clockAnchorRef.current;
    return anchorVirtualMs + (Date.now() - anchorRealMs) * speed;
  }, []);

  const { voices, isSupported: isSpeechSupported } = useVoices();

  const todayIso = getLocalIsoDate(virtualNowMs);

  const availableDates = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of appData.exams) {
      if (e.examDate && !map.has(e.examDate)) {
        const pretty = formatWyhkDate(e.examDate, true);
        const dayText = e.examDay ? `${pretty} (${e.examDay})` : pretty;
        map.set(e.examDate, e.examDate === todayIso ? `${dayText} · Today` : dayText);
      }
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [appData.exams, todayIso]);

  const hasTodayInTimetable = useMemo(
    () => availableDates.some(([iso]) => iso === todayIso),
    [availableDates, todayIso],
  );

  const venueGroups = useMemo(
    () => extractVenueGroups(appData.exams),
    [appData.exams],
  );

  const validSelectedVenue = useMemo(() => {
    if (!selectedVenue) return null;
    for (const group of venueGroups) {
      const found = group.venues.find(
        (v) => v.toLowerCase() === selectedVenue.toLowerCase(),
      );
      if (found) return found;
    }
    return null;
  }, [selectedVenue, venueGroups]);

  const venueSessions = useMemo<VenueExamSession[]>(() => {
    if (!validSelectedVenue) return [];
    return buildVenueSessionsForDay(
      appData.exams,
      validSelectedVenue,
      selectedVenueDate,
    );
  }, [appData.exams, validSelectedVenue, selectedVenueDate]);

  const activeExam = useMemo<ExamItem | null>(
    () =>
      appData.exams.find((e) => e.id === appData.selectedExamId) ??
      appData.exams[0] ??
      null,
    [appData.exams, appData.selectedExamId],
  );

  const suggestedConcurrentExam = useMemo(
    () => findConcurrentExam(activeExam, appData.exams),
    [activeExam, appData.exams],
  );

  const secondaryExam = useMemo<ExamItem | null>(() => {
    if (!dualMode) return null;
    if (secondaryExamId && secondaryExamId !== activeExam?.id) {
      const found = appData.exams.find((e) => e.id === secondaryExamId);
      if (found) return found;
    }
    return suggestedConcurrentExam;
  }, [dualMode, secondaryExamId, activeExam, appData.exams, suggestedConcurrentExam]);

  const activeScript = useMemo<ScriptConfig | null>(() => {
    if (!activeExam) return appData.scripts[0] ?? null;
    return (
      appData.scripts.find(
        (s) => s.examType.toLowerCase() === activeExam.examType.toLowerCase(),
      ) ??
      appData.scripts[0] ??
      null
    );
  }, [activeExam, appData.scripts]);

  const secondaryScript = useMemo<ScriptConfig | null>(() => {
    if (!secondaryExam) return null;
    return (
      appData.scripts.find(
        (s) => s.examType.toLowerCase() === secondaryExam.examType.toLowerCase(),
      ) ??
      appData.scripts[0] ??
      null
    );
  }, [secondaryExam, appData.scripts]);

  const parsedScript = useMemo(
    () => parseScript(activeScript?.rawScript ?? ''),
    [activeScript],
  );

  const parsedSecondaryScript = useMemo(
    () => parseScript(secondaryScript?.rawScript ?? ''),
    [secondaryScript],
  );

  const resolvedLanguage = useMemo(
    () => resolveExamLanguage(activeExam, activeScript),
    [activeExam, activeScript],
  );

  const resolvedSecondaryLanguage = useMemo(
    () => resolveExamLanguage(secondaryExam, secondaryScript),
    [secondaryExam, secondaryScript],
  );

  const resolvedVoiceInfo = useMemo(
    () =>
      resolveVoiceForExam({
        voices,
        resolvedLanguage,
        exam: activeExam,
        script: activeScript,
        voiceSettings: appData.voiceSettings,
      }),
    [voices, resolvedLanguage, activeExam, activeScript, appData.voiceSettings],
  );

  const resolvedSecondaryVoiceInfo = useMemo(
    () =>
      resolveVoiceForExam({
        voices,
        resolvedLanguage: resolvedSecondaryLanguage,
        exam: secondaryExam,
        script: secondaryScript,
        voiceSettings: appData.voiceSettings,
      }),
    [voices, resolvedSecondaryLanguage, secondaryExam, secondaryScript, appData.voiceSettings],
  );

  const isBoard1Active = isSessionActive(session);
  const isBoard2Active = Boolean(dualMode && isSessionActive(session2));
  const isAnyBoardActive = isBoard1Active || isBoard2Active;
  const isAnyPaused =
    (isBoard1Active && session.isPaused) || (isBoard2Active && session2.isPaused);
  const isRehearsalActive = speedMultiplier > 1 || isClockOffset;

  // Hold Wake Lock while console is open with an exam or in Full-Screen (prevents sleep during IDLE E.4/E.5 too!)
  const wakeLockStatus = useWakeLock(Boolean(activeExam) || isProjectorFullscreen);

  // Guard accidental tab close / F5 reload whenever any exam board is active
  useEffect(() => {
    if (!isAnyBoardActive) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = 'An examination timer is currently running. Are you sure you want to leave?';
      return e.returnValue;
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isAnyBoardActive]);

  // Persist live session state so accidental F5 / tab discard recovers cleanly
  useEffect(() => {
    const hasActiveOrDone =
      session.phase !== 'IDLE' ||
      session.firedCueIds.length > 0 ||
      (dualMode && (session2.phase !== 'IDLE' || session2.firedCueIds.length > 0));
    if (hasActiveOrDone) {
      saveLiveSession({
        savedAtMs: Date.now(),
        session,
        session2,
        dualMode,
        secondaryExamId: secondaryExam?.id ?? secondaryExamId,
        adjustTarget,
      });
    } else {
      clearLiveSession();
    }
  }, [session, session2, dualMode, secondaryExam, secondaryExamId, adjustTarget]);

  // Check for newer hosted ./exam-config.json on school intranet/web server
  useEffect(() => {
    let active = true;
    void fetchHostedExamConfig().then((hosted) => {
      if (!active || !hosted) return;
      if (isConfigNewer(hosted, loadAppData())) {
        setHostedUpdate(hosted);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Persist appData cleanly to localStorage
  useEffect(() => {
    saveAppData(appData);
  }, [appData]);

  // Sync root document theme, native browser color-scheme, and theme-color meta from --ui-canvas
  useEffect(() => {
    syncDocumentTheme(appData.preferences.theme);
  }, [appData.preferences.theme]);

  // Subscribe to AnnouncementController updates
  useEffect(() => {
    return announcementController.subscribe((next) => {
      setAnnouncement(next);
    });
  }, []);

  // Broadcaster for Pop-Out Student Projector Window
  const broadcasterRef = useRef<ProjectorBroadcaster | null>(null);
  useEffect(() => {
    broadcasterRef.current = new ProjectorBroadcaster();
    return () => {
      broadcasterRef.current?.close();
      broadcasterRef.current = null;
    };
  }, []);

  // Keep latest values in refs for zero-stale-closure interval ticking
  const stateRef = useRef({
    session,
    session2,
    dualMode,
    activeExam,
    secondaryExam,
    cues: parsedScript.cues,
    cues2: parsedSecondaryScript.cues,
    resolvedLanguage,
    resolvedSecondaryLanguage,
    resolvedVoiceInfo,
    resolvedSecondaryVoiceInfo,
    voiceSettings: appData.voiceSettings,
    preferences: appData.preferences,
    announcement,
    extensionNotice,
  });
  stateRef.current = {
    session,
    session2,
    dualMode,
    activeExam,
    secondaryExam,
    cues: parsedScript.cues,
    cues2: parsedSecondaryScript.cues,
    resolvedLanguage,
    resolvedSecondaryLanguage,
    resolvedVoiceInfo,
    resolvedSecondaryVoiceInfo,
    voiceSettings: appData.voiceSettings,
    preferences: appData.preferences,
    announcement,
    extensionNotice,
  };

  const enqueueSmartCue = useCallback(
    (params: {
      cue: ParsedCue;
      board: 1 | 2;
      nowMs: number;
      overrideSession1?: TimerSession;
      overrideSession2?: TimerSession | null;
      forceReplay?: boolean;
    }) => {
      const {
        dualMode: isDual,
        activeExam: exam1,
        secondaryExam: exam2,
        session: cur1,
        session2: cur2,
        resolvedLanguage: lang1,
        resolvedSecondaryLanguage: lang2,
        resolvedVoiceInfo: vInfo1,
        resolvedSecondaryVoiceInfo: vInfo2,
        voiceSettings,
        preferences,
      } = stateRef.current;

      if (!exam1) return null;

      const s1 = params.overrideSession1 ?? cur1;
      const s2 = params.overrideSession2 !== undefined ? params.overrideSession2 : cur2;

      const smart = buildSmartAnnouncement({
        cue: params.cue,
        board: params.board,
        dualMode: isDual,
        exam1,
        exam2: isDual ? exam2 : null,
        session1: s1,
        session2: isDual ? s2 : null,
        lang1,
        lang2,
        nowMs: params.nowMs,
        clockFormat: preferences.clockFormat,
      });

      const isBoard2Voice = params.board === 2 && Boolean(exam2);
      const lang = isBoard2Voice ? lang2 : lang1;
      const vInfo = isBoard2Voice ? vInfo2 : vInfo1;
      const cueIdPrefix = params.board === 2 ? 'board2' : undefined;

      announcementController.enqueue({
        cueId: cueIdPrefix ? `${cueIdPrefix}-${params.cue.id}` : params.cue.id,
        label: smart.targetSubject
          ? `${smart.targetSubject} — ${params.cue.label.replace(/^[A-Z]\.\d+(?:\s*[-–]\s*[A-Z]?\.\d+)?\s+/i, '').trim()}`
          : params.cue.label.replace(/^[A-Z]\.\d+(?:\s*[-–]\s*[A-Z]?\.\d+)?\s+/i, '').trim(),
        targetSubject: smart.targetSubject,
        resolvedText: smart.resolvedText,
        lang,
        voice: vInfo.voice,
        fallbackVoice: vInfo.fallbackVoice,
        settings: voiceSettings,
        forceReplay: params.forceReplay ?? false,
        fastChime: params.cue.triggerKind === 'END',
      });

      return smart;
    },
    [],
  );

  // 200ms drift-free timer tick + dual-session tick + live projector broadcast
  // Quantizes React clock re-renders to 1Hz at 1x speed while preserving 200ms cue precision.
  useEffect(() => {
    let lastRenderedSecond = Math.floor(getVirtualNow() / 1000);
    const intervalId = window.setInterval(() => {
      const now = getVirtualNow();

      const popupOpen = Boolean(popupWindowRef.current && !popupWindowRef.current.closed);
      if (popupWindowRef.current?.closed) {
        popupWindowRef.current = null;
        setIsPopupOpen(false);
      }

      const {
        session: cur1,
        session2: cur2,
        dualMode: isDual,
        activeExam: exam1,
        secondaryExam: exam2,
        cues: cues1,
        cues2,
        resolvedLanguage: lang1,
        resolvedSecondaryLanguage: lang2,
        preferences,
        announcement: ann,
        extensionNotice: extNotice,
      } = stateRef.current;

      // Clear expired student extension notice
      let extExpired = false;
      if (extNotice && now >= extNotice.expiresAtMs) {
        extExpired = true;
        setExtensionNotice(null);
      }

      const res1 = tickSession(cur1, now, cues1);
      if (res1.session !== cur1) {
        stateRef.current.session = res1.session;
        setSession(res1.session);
      }

      let next2 = cur2;
      let cuesToFire2: ParsedCue[] = [];
      if (isDual && exam2) {
        const res2 = tickSession(cur2, now, cues2);
        next2 = res2.session;
        cuesToFire2 = res2.cuesToFire;
        if (next2 !== cur2) {
          stateRef.current.session2 = next2;
          setSession2(next2);
        }
      }

      const sameWritingEnd = haveSameWritingEnd(res1.session, exam1, next2, exam2);
      const sameLang = lang1 === lang2;
      const sameReadingPhase = Boolean(
        isDual && exam2 && res1.session.readingEndMs === next2.readingEndMs,
      );

      let board1CoveredStart = false;

      // Board 1 cues (smartly addresses BOTH exams unless a rule/finish time differs)
      if (exam1 && res1.cuesToFire.length > 0) {
        for (const cue of res1.cuesToFire) {
          const smart = enqueueSmartCue({
            cue,
            board: 1,
            nowMs: now,
            overrideSession1: res1.session,
            overrideSession2: next2,
          });
          if (cue.triggerKind === 'START' && smart?.coveredBothBoards) {
            board1CoveredStart = true;
          }
        }
      }

      // Board 2 cues — ONLY speak separately when NOT already covered by Board 1's shared/combined announcement
      if (isDual && exam2 && cuesToFire2.length > 0) {
        for (const cue of cuesToFire2) {
          if (sameLang && cue.triggerKind === 'PRE') continue;
          if (sameLang && cue.triggerKind === 'START' && board1CoveredStart) continue;
          if (sameLang && cue.triggerKind === 'READING_START' && sameReadingPhase) continue;
          if (
            sameLang &&
            sameWritingEnd &&
            (cue.triggerKind === 'REMAIN' || cue.triggerKind === 'END')
          ) {
            continue;
          }
          enqueueSmartCue({
            cue,
            board: 2,
            nowMs: now,
            overrideSession1: res1.session,
            overrideSession2: next2,
          });
        }
      }

      const anyChanged =
        res1.session !== cur1 ||
        next2 !== cur2 ||
        res1.cuesToFire.length > 0 ||
        cuesToFire2.length > 0 ||
        extExpired;

      const currentSec = Math.floor(now / 1000);
      if (
        clockAnchorRef.current.speedMultiplier > 1 ||
        anyChanged ||
        currentSec !== lastRenderedSecond
      ) {
        lastRenderedSecond = currentSec;
        setVirtualNowMs(now);
      }

      broadcasterRef.current?.publish(
        {
          sentAtMs: Date.now(),
          virtualNowMs: now,
          speedMultiplier: clockAnchorRef.current.speedMultiplier,
          theme: preferences.theme,
          clockFormat: preferences.clockFormat,
          exam: exam1,
          session: res1.session,
          dualMode: isDual,
          secondaryExam: isDual ? exam2 : null,
          secondarySession: isDual ? next2 : null,
          announcement: sanitizeAnnouncementForStudents(ann),
          resolvedLanguage: lang1,
          secondaryResolvedLanguage: isDual ? lang2 : undefined,
          extensionNotice: extNotice && now < extNotice.expiresAtMs ? extNotice : null,
          showAnnouncementCaptions: preferences.showAnnouncementCaptions,
        },
        anyChanged,
        popupOpen,
      );
    }, 200);

    return () => window.clearInterval(intervalId);
  }, [enqueueSmartCue, getVirtualNow]);

  // Immediate broadcast whenever non-tick state changes
  useEffect(() => {
    const now = getVirtualNow();
    broadcasterRef.current?.publish(
      {
        sentAtMs: Date.now(),
        virtualNowMs: now,
        speedMultiplier: clockAnchorRef.current.speedMultiplier,
        theme: appData.preferences.theme,
        clockFormat: appData.preferences.clockFormat,
        exam: activeExam,
        session,
        dualMode,
        secondaryExam: dualMode ? secondaryExam : null,
        secondarySession: dualMode ? session2 : null,
        announcement: sanitizeAnnouncementForStudents(announcement),
        resolvedLanguage,
        secondaryResolvedLanguage: dualMode ? resolvedSecondaryLanguage : undefined,
        extensionNotice:
          extensionNotice && now < extensionNotice.expiresAtMs ? extensionNotice : null,
        showAnnouncementCaptions: appData.preferences.showAnnouncementCaptions,
      },
      true,
    );
  }, [
    activeExam,
    announcement,
    appData.preferences.clockFormat,
    appData.preferences.showAnnouncementCaptions,
    appData.preferences.theme,
    dualMode,
    extensionNotice,
    getVirtualNow,
    resolvedLanguage,
    resolvedSecondaryLanguage,
    secondaryExam,
    session,
    session2,
    speedMultiplier,
  ]);

  // Dynamic browser tab title showing live countdown & phase
  const pageTitle = formatDocumentTitle(activeExam, session, virtualNowMs);
  useEffect(() => {
    document.title = pageTitle;
  }, [pageTitle]);

  // Cleanup fullscreen auto-reveal & popup-notice timers on unmount
  useEffect(() => {
    return () => {
      if (fsHideTimerRef.current !== null) {
        window.clearTimeout(fsHideTimerRef.current);
      }
      if (popupNoticeTimerRef.current !== null) {
        window.clearTimeout(popupNoticeTimerRef.current);
      }
    };
  }, []);

  // Sync browser Fullscreen exit with isProjectorFullscreen state
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsProjectorFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const hasConfirmModalOpen =
    showResetConfirm || showFactoryResetConfirm || pendingConfirm !== null;
  const hasAnyModalOpen = setupModalOpen || hasConfirmModalOpen;

  const keydownStateRef = useRef<{
    isProjectorFullscreen: boolean;
    setupModalOpen: boolean;
    hasConfirmModalOpen: boolean;
    hasAnyModalOpen: boolean;
    venuePopoverOpen: boolean;
    handleExitFullscreen: () => void;
    handleEnterFullscreen: () => void;
  }>({
    isProjectorFullscreen: false,
    setupModalOpen: false,
    hasConfirmModalOpen: false,
    hasAnyModalOpen: false,
    venuePopoverOpen: false,
    handleExitFullscreen: () => {},
    handleEnterFullscreen: () => {},
  });

  // Keyboard shortcuts (Escape / F — disabled while any modal is open, attached once)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }

      const st = keydownStateRef.current;
      if (e.key === 'Escape') {
        if (st.isProjectorFullscreen) {
          st.handleExitFullscreen();
        }
      } else if (
        (e.key === 'f' || e.key === 'F') &&
        !st.hasAnyModalOpen &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        e.preventDefault();
        if (st.isProjectorFullscreen) {
          st.handleExitFullscreen();
        } else {
          st.handleEnterFullscreen();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // --- Rehearsal / Virtual Clock Helpers ---

  const handleSetSpeedMultiplier = (nextSpeed: number) => {
    const realNow = Date.now();
    const currentVirtual = getVirtualNow();
    clockAnchorRef.current = {
      anchorRealMs: realNow,
      anchorVirtualMs: currentVirtual,
      speedMultiplier: nextSpeed,
    };
    setSpeedMultiplierState(nextSpeed);
    if (nextSpeed > 1) setIsClockOffset(true);
  };

  const handleResetClockToRealTime = () => {
    const realNow = Date.now();
    clockAnchorRef.current = {
      anchorRealMs: realNow,
      anchorVirtualMs: realNow,
      speedMultiplier: 1,
    };
    setSpeedMultiplierState(1);
    setIsClockOffset(false);
    setVirtualNowMs(realNow);
  };

  // --- Timer Actions ---

  const executeStartBoth = (preExamMs: number, exactTargetStartMs?: number, useRealNow = false) => {
    if (!activeExam) return;
    announcementController.unlockAudio();
    const now = useRealNow ? Date.now() : getVirtualNow();
    const effectivePreMs =
      exactTargetStartMs !== undefined ? Math.max(0, exactTargetStartMs - now) : preExamMs;

    // Preserve MANUAL / already-played cues from IDLE or PRE_EXAM so E.4/E.5/E.6/PRE-1 stay Done
    const res1 = startExamSession(activeExam, now, {
      preExamMs: effectivePreMs,
      cues: parsedScript.cues,
      preservedFiredCueIds:
        session.phase === 'IDLE' || session.phase === 'PRE_EXAM' ? session.firedCueIds : [],
    });
    stateRef.current.session = res1.session;
    setSession(res1.session);

    let res2Session: TimerSession | null = null;
    let res2Cues: ParsedCue[] = [];
    if (dualMode && secondaryExam) {
      const res2 = startExamSession(secondaryExam, now, {
        preExamMs: effectivePreMs,
        cues: parsedSecondaryScript.cues,
        preservedFiredCueIds:
          session2.phase === 'IDLE' || session2.phase === 'PRE_EXAM'
            ? session2.firedCueIds
            : [],
      });
      res2Session = res2.session;
      res2Cues = res2.cuesToFire;
      stateRef.current.session2 = res2.session;
      setSession2(res2.session);
    }

    const sameLang = resolvedLanguage === resolvedSecondaryLanguage;
    let coveredStartBoth = false;
    let coveredReadingBoth = false;

    for (const cue of res1.cuesToFire) {
      const smart = enqueueSmartCue({
        cue,
        board: 1,
        nowMs: now,
        overrideSession1: res1.session,
        overrideSession2: res2Session,
      });
      if (cue.triggerKind === 'START' && smart?.coveredBothBoards) {
        coveredStartBoth = true;
      }
      if (cue.triggerKind === 'READING_START' && smart?.coveredBothBoards) {
        coveredReadingBoth = true;
      }
    }

    // Only speak Board 2 separately if NOT already handled in Board 1's smart combined announcement
    if (dualMode && secondaryExam && res2Session && res2Cues.length > 0) {
      for (const cue of res2Cues) {
        if (
          cue.triggerKind !== 'PRE' &&
          cue.triggerKind !== 'START' &&
          cue.triggerKind !== 'READING_START'
        ) {
          continue;
        }
        if (sameLang && cue.triggerKind === 'PRE') continue;
        if (sameLang && cue.triggerKind === 'START' && coveredStartBoth) continue;
        if (sameLang && cue.triggerKind === 'READING_START' && coveredReadingBoth) continue;
        enqueueSmartCue({
          cue,
          board: 2,
          nowMs: now,
          overrideSession1: res1.session,
          overrideSession2: res2Session,
        });
      }
    }
  };

  const guardRehearsalBeforeAction = (actionLabel: string, onRun: (useRealNow: boolean) => void) => {
    if (!isRehearsalActive) {
      onRun(false);
      return;
    }
    setPendingConfirm({
      title: 'Rehearsal Mode Is Still Active',
      message: `The timer is currently running on a simulated rehearsal clock (${speedMultiplier}x speed). Starting a live examination or projecting in Rehearsal Mode will show accelerated or shifted clock times to students.\n\nSwitch back to Real Clock (1x) before ${actionLabel}?`,
      confirmLabel: 'Switch to Real Clock (1x) & Continue',
      destructive: false,
      secondaryAction: {
        label: 'Continue in Rehearsal Mode',
        onClick: () => {
          setPendingConfirm(null);
          onRun(false);
        },
      },
      onConfirm: () => {
        setPendingConfirm(null);
        handleResetClockToRealTime();
        onRun(true);
      },
    });
  };

  const handleStartNow = () => {
    guardRehearsalBeforeAction('starting the exam', (useRealNow) =>
      executeStartBoth(0, undefined, useRealNow),
    );
  };

  const handleStartFromPreExam = () => {
    setPendingConfirm({
      title: 'Start Examination Immediately?',
      message:
        'Skip the remaining pre-exam countdown and begin the examination now? Already played pre-exam cues will remain marked Done.',
      confirmLabel: activeExam && activeExam.readingTime > 0 ? 'Start Reading Now' : 'Start Exam Now',
      destructive: false,
      onConfirm: () => {
        setPendingConfirm(null);
        executeStartBoth(0);
      },
    });
  };

  const handleArmPreExam = (preExamMs: number, exactTargetStartMs?: number) => {
    guardRehearsalBeforeAction('scheduling the exam start', (useRealNow) =>
      executeStartBoth(preExamMs, exactTargetStartMs, useRealNow),
    );
  };

  const handleAutoScheduleStart = () => {
    if (!activeExam) return;
    guardRehearsalBeforeAction('scheduling the exam start', (useRealNow) => {
      const now = useRealNow ? Date.now() : getVirtualNow();
      const lead1 = getPreExamLeadMinutes(parsedScript.cues);
      const lead2 =
        dualMode && secondaryExam ? getPreExamLeadMinutes(parsedSecondaryScript.cues) : 0;
      const leadMin = lead1 > 0 && lead2 > 0 ? Math.min(lead1, lead2) : Math.max(lead1, lead2);
      const plan = resolveAutoScheduleStart(activeExam.scheduledStart, now, leadMin);
      executeStartBoth(Math.max(0, plan.targetStartMs - now), plan.targetStartMs, useRealNow);
    });
  };

  const handlePauseResume = () => {
    const now = getVirtualNow();
    const shouldResume = isAnyPaused;

    if (isBoard1Active) {
      const next1 = shouldResume ? resumeSession(session, now) : pauseSession(session, now);
      stateRef.current.session = next1;
      setSession(next1);
    }

    if (dualMode && secondaryExam && isBoard2Active) {
      const next2 = shouldResume ? resumeSession(session2, now) : pauseSession(session2, now);
      stateRef.current.session2 = next2;
      setSession2(next2);
    }
  };

  const applyAdjustMinutes = (delta: number) => {
    const now = getVirtualNow();
    const adjustB1 = !dualMode || adjustTarget === 'both' || adjustTarget === 'board1';
    const adjustB2 = Boolean(
      dualMode && secondaryExam && (adjustTarget === 'both' || adjustTarget === 'board2'),
    );

    let nextSession1 = session;
    let res1Cues: ParsedCue[] = [];
    if (adjustB1) {
      const res1 = adjustSessionTime(session, delta, now, parsedScript.cues);
      nextSession1 = res1.session;
      res1Cues = res1.cuesToFire;
      stateRef.current.session = nextSession1;
      setSession(nextSession1);
    }

    let nextSession2 = session2;
    let res2Cues: ParsedCue[] = [];
    if (adjustB2) {
      const res2 = adjustSessionTime(session2, delta, now, parsedSecondaryScript.cues);
      nextSession2 = res2.session;
      res2Cues = res2.cuesToFire;
      stateRef.current.session2 = nextSession2;
      setSession2(nextSession2);
    }

    const sameWritingEnd = haveSameWritingEnd(
      nextSession1,
      activeExam,
      nextSession2,
      secondaryExam,
    );
    const sameLang = resolvedLanguage === resolvedSecondaryLanguage;

    if (activeExam && res1Cues.length > 0) {
      for (const cue of res1Cues) {
        enqueueSmartCue({
          cue,
          board: 1,
          nowMs: now,
          overrideSession1: nextSession1,
          overrideSession2: nextSession2,
        });
      }
    }

    // Fire Board 2's triggered cues on adjustment when not already covered by Board 1
    if (adjustB2 && secondaryExam && res2Cues.length > 0) {
      for (const cue of res2Cues) {
        if (sameLang && sameWritingEnd && adjustB1) continue;
        enqueueSmartCue({
          cue,
          board: 2,
          nowMs: now,
          overrideSession1: nextSession1,
          overrideSession2: nextSession2,
        });
      }
    }

    // Show temporary hall-readable confirmation strip on positive WRITING extensions
    if (delta > 0) {
      const parts: string[] = [];
      if (adjustB1 && activeExam && nextSession1.phase === 'WRITING' && nextSession1.writingEndMs) {
        const endStr = formatClockTime(nextSession1.writingEndMs, appData.preferences.clockFormat, false);
        parts.push(
          resolvedLanguage === 'en'
            ? `${dualMode ? `${formatBoardTargetBadge(activeExam)}: ` : ''}Time Extended +${delta} min — New End Time: ${endStr}`
            : `${dualMode ? `${formatBoardTargetBadge(activeExam)}：` : ''}考試時間延長 ${delta} 分鐘 — 新完結時間：${endStr}`,
        );
      }
      if (
        adjustB2 &&
        secondaryExam &&
        !sameWritingEnd &&
        nextSession2.phase === 'WRITING' &&
        nextSession2.writingEndMs
      ) {
        const endStr2 = formatClockTime(nextSession2.writingEndMs, appData.preferences.clockFormat, false);
        parts.push(
          resolvedSecondaryLanguage === 'en'
            ? `${formatBoardTargetBadge(secondaryExam)}: +${delta} min — New End Time: ${endStr2}`
            : `${formatBoardTargetBadge(secondaryExam)}：延長 ${delta} 分鐘 — 新完結時間：${endStr2}`,
        );
      }
      if (parts.length > 0) {
        setExtensionNotice({
          message: parts.join('   |   '),
          expiresAtMs: now + 8000,
        });
      }
    }
  };

  const handleAdjustMinutes = (delta: number) => {
    const now = getVirtualNow();
    const adjustB1 = !dualMode || adjustTarget === 'both' || adjustTarget === 'board1';
    const adjustB2 = Boolean(
      dualMode && secondaryExam && (adjustTarget === 'both' || adjustTarget === 'board2'),
    );

    const wouldEndB1 = adjustB1 && wouldAdjustmentEndSession(session, delta, now);
    const wouldEndB2 = adjustB2 && wouldAdjustmentEndSession(session2, delta, now);

    if (wouldEndB1 || wouldEndB2) {
      const names = [
        wouldEndB1 && activeExam ? activeExam.subject : null,
        wouldEndB2 && secondaryExam ? secondaryExam.subject : null,
      ]
        .filter(Boolean)
        .join(' and ');
      setPendingConfirm({
        title: `Reduce by ${Math.abs(delta)}m and End Exam Immediately?`,
        message: `Deducting ${Math.abs(delta)} minute(s) leaves no time remaining on ${names || 'this exam'}. This will immediately finish the countdown and announce "Time is up / Stop working".`,
        confirmLabel: 'End Exam Now',
        destructive: true,
        onConfirm: () => {
          setPendingConfirm(null);
          applyAdjustMinutes(delta);
        },
      });
      return;
    }

    applyAdjustMinutes(delta);
  };

  const handleConfirmReset = () => {
    announcementController.stopAll();
    const idle1 = createIdleSession(activeExam?.id ?? null);
    const idle2 = createIdleSession(secondaryExam?.id ?? null);
    stateRef.current.session = idle1;
    stateRef.current.session2 = idle2;
    setSession(idle1);
    setSession2(idle2);
    setExtensionNotice(null);
    setRecoveredNotice(false);
    handleResetClockToRealTime();
    setShowResetConfirm(false);
  };

  const executeSpeakCueNow = (cue: ParsedCue, board: 1 | 2) => {
    const targetExam = board === 2 ? secondaryExam : activeExam;
    const targetSess = board === 2 ? session2 : session;
    if (!targetExam) return;

    announcementController.unlockAudio();
    const now = getVirtualNow();
    const alreadyFired = targetSess.firedCueIds.includes(cue.id);
    const nextSession: TimerSession = alreadyFired
      ? targetSess
      : {
          ...targetSess,
          firedCueIds: [...targetSess.firedCueIds, cue.id],
          skippedCueIds: targetSess.skippedCueIds.filter((id) => id !== cue.id),
        };
    if (!alreadyFired) {
      if (board === 2) {
        stateRef.current.session2 = nextSession;
        setSession2(nextSession);
      } else {
        stateRef.current.session = nextSession;
        setSession(nextSession);
      }
    }

    const smart = enqueueSmartCue({
      cue,
      board,
      nowMs: now,
      overrideSession1: board === 1 ? nextSession : session,
      overrideSession2: board === 2 ? nextSession : session2,
      forceReplay: true,
    });

    // If a smart combined cue covered BOTH boards (e.g. E.4/E.5/E.6/same-end cues), mark matching cue Done on the other board too
    if (dualMode && secondaryExam && smart?.coveredBothBoards) {
      const otherCues = board === 1 ? parsedSecondaryScript.cues : parsedScript.cues;
      const otherSess = board === 1 ? stateRef.current.session2 : stateRef.current.session;
      const matchingOther = otherCues.find(
        (c) =>
          c.triggerKind === cue.triggerKind &&
          c.stage === cue.stage &&
          (c.label === cue.label || c.minutesOffset === cue.minutesOffset),
      );
      if (matchingOther && !otherSess.firedCueIds.includes(matchingOther.id)) {
        const updatedOther: TimerSession = {
          ...otherSess,
          firedCueIds: [...otherSess.firedCueIds, matchingOther.id],
          skippedCueIds: otherSess.skippedCueIds.filter((id) => id !== matchingOther.id),
        };
        if (board === 1) {
          stateRef.current.session2 = updatedOther;
          setSession2(updatedOther);
        } else {
          stateRef.current.session = updatedOther;
          setSession(updatedOther);
        }
      }
    }
  };

  const handleSpeakCueNow = (cue: ParsedCue, board: 1 | 2 = 1) => {
    const targetExam = board === 2 ? secondaryExam : activeExam;
    const targetSess = board === 2 ? session2 : session;
    if (!targetExam) return;

    // Guard 1: Clicking Play on [START] while IDLE would say "You may now start" without starting timer!
    if (cue.triggerKind === 'START' && targetSess.phase === 'IDLE') {
      setPendingConfirm({
        title: 'Start Exam Timer & Announce Start?',
        message: `The timer is still in STANDBY (not started). Playing ${cue.triggerTag} alone would tell candidates to begin without starting the countdown.\n\nStart the exam timer now and play ${cue.triggerTag}?`,
        confirmLabel: 'Start Timer & Announce',
        destructive: false,
        secondaryAction: {
          label: 'Play Audio Only',
          onClick: () => {
            setPendingConfirm(null);
            executeSpeakCueNow(cue, board);
          },
        },
        onConfirm: () => {
          setPendingConfirm(null);
          handleStartNow();
        },
      });
      return;
    }

    // Guard 2: Confirm before manually triggering [END] or Dismissal (G.5) while exam is actively WRITING
    const isDismissal = isDismissalCue(cue);
    if (
      (cue.triggerKind === 'END' || isDismissal) &&
      (targetSess.phase === 'WRITING' || targetSess.phase === 'READING')
    ) {
      const remMs = getTimerMetrics(targetSess, targetExam, getVirtualNow()).phaseRemainingMs;
      if (remMs > 15_000) {
        const remMins = Math.ceil(remMs / 60_000);
        setPendingConfirm({
          title: `Play "${cue.label}" During Active Exam?`,
          message: `${targetExam.subject} still has approximately ${remMins} minute(s) remaining. Playing this announcement early may cause candidates to stop writing or leave early.`,
          confirmLabel: 'Play Anyway',
          destructive: true,
          onConfirm: () => {
            setPendingConfirm(null);
            executeSpeakCueNow(cue, board);
          },
        });
        return;
      }
    }

    // Guard 3: Remind invigilator if Audio is Muted before manually playing a cue
    if (appData.voiceSettings.muted) {
      setPendingConfirm({
        title: 'Audio Is Currently Muted',
        message: `Silent Mode is ON, so playing "${cue.label}" will not emit chime or spoken audio over the speakers.\n\nUnmute audio and speak this announcement now?`,
        confirmLabel: 'Unmute & Play',
        destructive: false,
        secondaryAction: {
          label: 'Keep Muted (Mark Done)',
          onClick: () => {
            setPendingConfirm(null);
            executeSpeakCueNow(cue, board);
          },
        },
        onConfirm: () => {
          setPendingConfirm(null);
          const unmutedVoiceSettings = { ...stateRef.current.voiceSettings, muted: false };
          stateRef.current.voiceSettings = unmutedVoiceSettings;
          handleUpdateVoiceSettings(unmutedVoiceSettings);
          executeSpeakCueNow(cue, board);
        },
      });
      return;
    }

    executeSpeakCueNow(cue, board);
  };

  // --- Rehearsal Jump (watches BOTH Board 1 & Board 2) ---

  const nextPendingTimedCue = useMemo(() => {
    const c1 = getNextPendingTimedCue(session, parsedScript.cues);
    const c2 =
      dualMode && secondaryExam
        ? getNextPendingTimedCue(session2, parsedSecondaryScript.cues)
        : null;
    if (c1 && c2) return c1.triggerAtMs <= c2.triggerAtMs ? c1 : c2;
    return c1 ?? c2;
  }, [session, parsedScript.cues, dualMode, secondaryExam, session2, parsedSecondaryScript.cues]);

  const handleJumpToNextCue = () => {
    if (!nextPendingTimedCue) return;
    announcementController.unlockAudio();
    const realNow = Date.now();
    const currentVirtual = getVirtualNow();
    const targetVirtual = Math.max(currentVirtual, nextPendingTimedCue.triggerAtMs - 2000);
    clockAnchorRef.current = {
      anchorRealMs: realNow,
      anchorVirtualMs: targetVirtual,
      speedMultiplier: clockAnchorRef.current.speedMultiplier,
    };
    setIsClockOffset(true);
    setVirtualNowMs(targetVirtual);
  };

  const nextPendingAnyCue = useMemo(
    () =>
      parsedScript.cues.find(
        (c) => !session.firedCueIds.includes(c.id) && !session.skippedCueIds.includes(c.id),
      ) ?? null,
    [parsedScript.cues, session.firedCueIds, session.skippedCueIds],
  );

  const handleTestNextAnnouncement = () => {
    if (!nextPendingAnyCue) return;
    handleSpeakCueNow(nextPendingAnyCue, 1);
  };

  // --- Voice Test Helpers ---

  const executeTestLanguageVoice = (lang: ResolvedLanguage) => {
    announcementController.unlockAudio();
    const { voice, fallbackVoice } = resolveVoiceForExam({
      voices,
      resolvedLanguage: lang,
      exam: null,
      script: null,
      voiceSettings: appData.voiceSettings,
    });
    const sampleText =
      lang === 'en'
        ? 'Attention candidates. This is a School Exam Timer audio test. You may begin when instructed.'
        : lang === 'zh-HK'
          ? '考生請留意。現在進行廣東話考試計時器音響測試。'
          : '考生请注意。现在进行普通话考试计时器音响测试。';

    announcementController.stopAll();
    announcementController.enqueue({
      cueId: `test-voice-${lang}-${Date.now()}`,
      label: `Audio Test — ${getLanguageDisplayName(lang)}`,
      resolvedText: sampleText,
      lang,
      voice,
      fallbackVoice,
      settings: { ...appData.voiceSettings, muted: false },
      lingerMs: 1500,
    });
  };

  const executeTestActiveExamVoice = () => {
    if (!activeExam) {
      executeTestLanguageVoice('en');
      return;
    }
    announcementController.unlockAudio();
    const spokenSubj = formatSpokenSubjectName(activeExam, resolvedLanguage);
    const sampleText =
      resolvedLanguage === 'en'
        ? `Audio test for ${spokenSubj}. Duration: ${activeExam.duration} minutes.`
        : resolvedLanguage === 'zh-HK'
          ? `${spokenSubj}廣東話音響測試。考試時間為${activeExam.duration}分鐘。`
          : `${spokenSubj}普通话音响测试。考试时间为${activeExam.duration}分钟。`;

    announcementController.stopAll();
    announcementController.enqueue({
      cueId: `test-active-${Date.now()}`,
      label: `Audio Test — ${getLanguageDisplayName(resolvedLanguage)}`,
      resolvedText: sampleText,
      lang: resolvedLanguage,
      voice: resolvedVoiceInfo.voice,
      fallbackVoice: resolvedVoiceInfo.fallbackVoice,
      settings: { ...appData.voiceSettings, muted: false },
      lingerMs: 1500,
    });
  };

  const handleTestLanguageVoice = (lang: ResolvedLanguage) => {
    if (isAnyBoardActive) {
      setPendingConfirm({
        title: 'Play Test Audio During Active Exam?',
        message: 'An examination timer is currently running. Playing test audio will emit sound over the room speakers and cancel any active announcement.',
        confirmLabel: 'Play Test Audio',
        destructive: true,
        onConfirm: () => {
          setPendingConfirm(null);
          executeTestLanguageVoice(lang);
        },
      });
      return;
    }
    executeTestLanguageVoice(lang);
  };

  const handleTestActiveExamVoice = () => {
    if (isAnyBoardActive) {
      setPendingConfirm({
        title: 'Play Test Audio During Active Exam?',
        message: 'An examination timer is currently running. Playing test audio will emit sound over the room speakers and cancel any active announcement.',
        confirmLabel: 'Play Test Audio',
        destructive: true,
        onConfirm: () => {
          setPendingConfirm(null);
          executeTestActiveExamVoice();
        },
      });
      return;
    }
    executeTestActiveExamVoice();
  };

  // --- Exam Switching & Data Mutations ---

  const applyExamSwitch = (examId: string) => {
    announcementController.stopAll();
    setAppData((prev) => ({ ...prev, selectedExamId: examId }));
    const idle1 = createIdleSession(examId);
    stateRef.current.session = idle1;
    setSession(idle1);
    setExtensionNotice(null);
    setRecoveredNotice(false);

    if (dualMode) {
      const nextPrimary = appData.exams.find((e) => e.id === examId) ?? null;
      const paired =
        findConcurrentExam(nextPrimary, appData.exams) ??
        appData.exams.find((e) => e.id !== examId) ??
        null;
      setSecondaryExamId(paired?.id ?? null);
      const idle2 = createIdleSession(paired?.id ?? null);
      stateRef.current.session2 = idle2;
      setSession2(idle2);
    } else {
      setSecondaryExamId(null);
    }
  };

  const handleSelectExam = (examId: string) => {
    if (examId === activeExam?.id) return;
    if (!isAnyBoardActive) {
      applyExamSwitch(examId);
    } else {
      setPendingConfirm({
        title: 'Switch Exam During Active Session?',
        message:
          'An examination timer is currently active (Board 1 or Board 2). Switching to another subject will stop and reset the current countdown(s).',
        confirmLabel: 'Switch Exam',
        destructive: true,
        onConfirm: () => {
          setPendingConfirm(null);
          applyExamSwitch(examId);
        },
      });
    }
  };

  const applyVenueSession = (
    venueSession: VenueExamSession,
    loadMode: 'auto' | 'primaryOnly' | 'secondaryOnly' = 'auto',
  ) => {
    const nextPrimaryId =
      loadMode === 'secondaryOnly' && venueSession.secondaryExam
        ? venueSession.secondaryExam.id
        : venueSession.primaryExam.id;
    const nextDual =
      loadMode === 'auto' && venueSession.isDual && venueSession.secondaryExam !== null;
    const nextSecondaryId =
      nextDual && venueSession.secondaryExam ? venueSession.secondaryExam.id : null;

    announcementController.stopAll();
    setAppData((prev) => ({ ...prev, selectedExamId: nextPrimaryId }));
    setDualMode(nextDual);
    setSecondaryExamId(nextSecondaryId);

    const idle1 = createIdleSession(nextPrimaryId);
    stateRef.current.session = idle1;
    setSession(idle1);

    const idle2 = createIdleSession(nextSecondaryId);
    stateRef.current.session2 = idle2;
    setSession2(idle2);
    setAdjustTarget('both');
    setExtensionNotice(null);
    setRecoveredNotice(false);
  };

  const handleLoadVenueSession = (
    venueSession: VenueExamSession,
    loadMode: 'auto' | 'primaryOnly' | 'secondaryOnly' = 'auto',
  ) => {
    const targetPrimaryId =
      loadMode === 'secondaryOnly' && venueSession.secondaryExam
        ? venueSession.secondaryExam.id
        : venueSession.primaryExam.id;
    const targetDual =
      loadMode === 'auto' && venueSession.isDual && venueSession.secondaryExam !== null;
    const targetSecondaryId =
      targetDual && venueSession.secondaryExam ? venueSession.secondaryExam.id : null;

    if (
      activeExam?.id === targetPrimaryId &&
      dualMode === targetDual &&
      secondaryExamId === targetSecondaryId
    ) {
      setVenuePopover('closed');
      return;
    }

    if (!isAnyBoardActive) {
      applyVenueSession(venueSession, loadMode);
      setVenuePopover('closed');
    } else {
      setPendingConfirm({
        title: 'Switch Room Session During Active Exam?',
        message:
          'An examination timer is currently running (Board 1 or Board 2). Loading another session will stop and reset the current countdown(s).',
        confirmLabel: 'Load Session',
        destructive: true,
        onConfirm: () => {
          setPendingConfirm(null);
          applyVenueSession(venueSession, loadMode);
          setVenuePopover('closed');
        },
      });
    }
  };

  const handleSelectVenue = (nextVenue: string) => {
    setSelectedVenue(nextVenue);
    saveDeviceVenue(nextVenue);
    setVenuePopover('slots');

    if (!isAnyBoardActive && session.phase === 'IDLE') {
      const daySessions = buildVenueSessionsForDay(
        appData.exams,
        nextVenue,
        selectedVenueDate,
      );
      const rec = pickRecommendedSessionForTime(
        daySessions,
        getVirtualNow(),
        todayIso,
      );
      if (rec) {
        applyVenueSession(rec, 'auto');
      }
    }
  };

  const handleSelectVenueDate = (nextDate: string) => {
    setSelectedVenueDate(nextDate);
    setVenuePopover(validSelectedVenue ? 'slots' : 'rooms');

    if (!isAnyBoardActive && session.phase === 'IDLE' && validSelectedVenue) {
      const daySessions = buildVenueSessionsForDay(
        appData.exams,
        validSelectedVenue,
        nextDate,
      );
      const rec = pickRecommendedSessionForTime(
        daySessions,
        getVirtualNow(),
        todayIso,
      );
      if (rec) {
        applyVenueSession(rec, 'auto');
      }
    }
  };

  const touchMeta = (meta: ConfigMetadata): ConfigMetadata => ({
    ...meta,
    updatedAt: new Date().toISOString(),
  });

  const handleUpdateConfigMeta = (next: ConfigMetadata) => {
    setAppData((prev) => ({ ...prev, configMeta: touchMeta(next) }));
  };

  const handleSaveExam = (exam: ExamItem) => {
    setAppData((prev) => {
      const exists = prev.exams.some((e) => e.id === exam.id);
      const nextExams = exists
        ? prev.exams.map((e) => (e.id === exam.id ? exam : e))
        : [...prev.exams, exam];

      const hasScript = prev.scripts.some(
        (s) => s.examType.toLowerCase() === exam.examType.toLowerCase(),
      );
      const isZhNew =
        exam.language === 'zh-HK' ||
        exam.language === 'zh-CN' ||
        /[\u4e00-\u9fff]|chinese|中文|普通話|putonghua/i.test(exam.examType);
      const nextScripts = hasScript
        ? prev.scripts
        : [
            ...prev.scripts,
            {
              examType: exam.examType,
              defaultLanguage:
                exam.language === 'auto' ? (isZhNew ? 'zh-HK' : 'en') : exam.language,
              preferredVoiceURI: '',
              rawScript: isZhNew
                ? `[PRE-1:檢查頁數] 請檢查試卷有無漏印題目。[PAUSE:10] 檢查完畢後，請合上試卷。\n[START:宣布開考] 根據時鐘，現在時間是{start_time}。考試的完結時間為{end_time}。考生可以開始作答。\n[REMAIN-15:尚餘 15 分鐘] 考試時間尚餘 15 分鐘。\n[REMAIN-5:尚餘 5 分鐘] 考試時間尚餘 5 分鐘。\n[END:停止作答] 現在時間是{end_time}。考試現已完結。停止作答。請放下所有文具。\n[MANUAL:G.5 離場宣布] 請收拾自己的個人物品。現在可以離開試場。`
                : `[PRE-1] Check your question paper to make sure there are no missing pages. [PAUSE:10] Close the question paper after checking.\n[START] According to the clock, the time is {start_time}. The finishing time is {end_time}. You may now start.\n[REMAIN-15] You have 15 minutes left.\n[REMAIN-5] You have 5 minutes left.\n[END] The time now is {end_time}. Time is up. Stop working. Put down all your stationery.\n[MANUAL:G.5 Dismissal] You may now pack your personal belongings. You may now leave.`,
            },
          ];

      return {
        ...prev,
        configMeta: touchMeta(prev.configMeta),
        exams: nextExams,
        scripts: nextScripts,
        selectedExamId: prev.selectedExamId ?? exam.id,
      };
    });
  };

  const handleBulkUpdateExams = (examIds: string[], patch: Partial<ExamItem>) => {
    const idSet = new Set(examIds);
    setAppData((prev) => ({
      ...prev,
      configMeta: touchMeta(prev.configMeta),
      exams: prev.exams.map((e) => (idSet.has(e.id) ? { ...e, ...patch } : e)),
    }));
  };

  const handleDeleteExam = (examId: string) => {
    setAppData((prev) => {
      const nextExams = prev.exams.filter((e) => e.id !== examId);
      const nextSelected =
        prev.selectedExamId === examId ? nextExams[0]?.id ?? null : prev.selectedExamId;
      return {
        ...prev,
        configMeta: touchMeta(prev.configMeta),
        exams: nextExams,
        selectedExamId: nextSelected,
      };
    });
    if (session.examId === examId) {
      announcementController.stopAll();
      const idle = createIdleSession(null);
      stateRef.current.session = idle;
      setSession(idle);
    }
    if (session2.examId === examId || secondaryExamId === examId) {
      const idle2 = createIdleSession(null);
      stateRef.current.session2 = idle2;
      setSession2(idle2);
      setSecondaryExamId(null);
    }
  };

  const handleDeleteExams = (examIds: string[]) => {
    const idSet = new Set(examIds);
    setAppData((prev) => {
      const nextExams = prev.exams.filter((e) => !idSet.has(e.id));
      const nextSelected =
        prev.selectedExamId && idSet.has(prev.selectedExamId)
          ? nextExams[0]?.id ?? null
          : prev.selectedExamId;
      return {
        ...prev,
        configMeta: touchMeta(prev.configMeta),
        exams: nextExams,
        selectedExamId: nextSelected,
      };
    });
    if (session.examId && idSet.has(session.examId)) {
      announcementController.stopAll();
      const idle = createIdleSession(null);
      stateRef.current.session = idle;
      setSession(idle);
    }
    if ((session2.examId && idSet.has(session2.examId)) || (secondaryExamId && idSet.has(secondaryExamId))) {
      const idle2 = createIdleSession(null);
      stateRef.current.session2 = idle2;
      setSession2(idle2);
      setSecondaryExamId(null);
    }
  };

  const handleBulkImportExams = (imported: ExamItem[], replaceExisting: boolean) => {
    setAppData((prev) => {
      const nextExams = replaceExisting ? imported : [...prev.exams, ...imported];
      const nextSelected = replaceExisting
        ? imported[0]?.id ?? null
        : prev.selectedExamId ?? imported[0]?.id ?? null;
      return {
        ...prev,
        configMeta: touchMeta(prev.configMeta),
        exams: nextExams,
        selectedExamId: nextSelected,
      };
    });
    if (replaceExisting) {
      announcementController.stopAll();
      setDualMode(false);
      setSecondaryExamId(null);
      const idle1 = createIdleSession(imported[0]?.id ?? null);
      const idle2 = createIdleSession(null);
      stateRef.current.session = idle1;
      stateRef.current.session2 = idle2;
      setSession(idle1);
      setSession2(idle2);
    }
  };

  const handleUpdateScript = (script: ScriptConfig) => {
    setAppData((prev) => ({
      ...prev,
      configMeta: touchMeta(prev.configMeta),
      scripts: prev.scripts.map((s) => (s.examType === script.examType ? script : s)),
    }));
  };

  const handleAddScript = (script: ScriptConfig) => {
    setAppData((prev) => ({
      ...prev,
      configMeta: touchMeta(prev.configMeta),
      scripts: [...prev.scripts, script],
    }));
  };

  const handleDeleteScript = (examType: string) => {
    setAppData((prev) => ({
      ...prev,
      configMeta: touchMeta(prev.configMeta),
      scripts: prev.scripts.filter((s) => s.examType !== examType),
    }));
  };

  const handleUpdateVoiceSettings = (next: VoiceSettings) => {
    setAppData((prev) => ({ ...prev, voiceSettings: next }));
  };

  const handleUpdatePreferences = (next: AppPreferences) => {
    setAppData((prev) => ({ ...prev, preferences: next }));
  };

  const applyHostedConfigMerge = (incoming: PersistedAppData) => {
    announcementController.stopAll();
    const merged = mergeHostedConfigUpdate(appData, incoming);
    setAppData(merged);
    setDualMode(false);
    setSecondaryExamId(null);
    const idle1 = createIdleSession(merged.selectedExamId);
    const idle2 = createIdleSession(null);
    stateRef.current.session = idle1;
    stateRef.current.session2 = idle2;
    setSession(idle1);
    setSession2(idle2);
    setHostedUpdate(null);
  };

  const handleLoadHostedUpdate = () => {
    if (!hostedUpdate) return;
    if (isAnyBoardActive) {
      setPendingConfirm({
        title: 'Load Server Timetable Update During Active Exam?',
        message: `Loading "${hostedUpdate.configMeta.termName}" will stop and reset the currently running exam timer. Your room's local voice & theme settings will be preserved.`,
        confirmLabel: 'Stop Timer & Load Update',
        destructive: true,
        onConfirm: () => {
          setPendingConfirm(null);
          applyHostedConfigMerge(hostedUpdate);
        },
      });
      return;
    }
    applyHostedConfigMerge(hostedUpdate);
  };

  const handleImportBackup = (data: PersistedAppData) => {
    announcementController.stopAll();
    setAppData(data);
    setDualMode(false);
    setSecondaryExamId(null);
    const idle1 = createIdleSession(data.selectedExamId);
    const idle2 = createIdleSession(null);
    stateRef.current.session = idle1;
    stateRef.current.session2 = idle2;
    setSession(idle1);
    setSession2(idle2);
    setHostedUpdate(null);
  };

  const handleConfirmFactoryReset = () => {
    announcementController.stopAll();
    const fresh = createStarterAppData();
    setAppData(fresh);
    setDualMode(false);
    setSecondaryExamId(null);
    const idle1 = createIdleSession(fresh.selectedExamId);
    const idle2 = createIdleSession(null);
    stateRef.current.session = idle1;
    stateRef.current.session2 = idle2;
    setSession(idle1);
    setSession2(idle2);
    setExtensionNotice(null);
    setRecoveredNotice(false);
    handleResetClockToRealTime();
    setShowFactoryResetConfirm(false);
  };

  const revealFsControls = useCallback(() => {
    setFsControlsVisible(true);
    if (fsHideTimerRef.current !== null) {
      window.clearTimeout(fsHideTimerRef.current);
    }
    fsHideTimerRef.current = window.setTimeout(() => {
      fsHideTimerRef.current = null;
      setFsControlsVisible(false);
    }, 2500);
  }, []);

  const executeEnterFullscreen = () => {
    setVenuePopover('closed');
    setIsProjectorFullscreen(true);
    revealFsControls();
    void document.documentElement.requestFullscreen?.().catch(() => {});
  };

  const handleEnterFullscreen = () => {
    guardRehearsalBeforeAction('entering Full-Screen Projector Mode', () =>
      executeEnterFullscreen(),
    );
  };

  const handleExitFullscreen = () => {
    setIsProjectorFullscreen(false);
    setFsControlsVisible(false);
    if (fsHideTimerRef.current !== null) {
      window.clearTimeout(fsHideTimerRef.current);
      fsHideTimerRef.current = null;
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
  };

  keydownStateRef.current = {
    isProjectorFullscreen,
    setupModalOpen,
    hasConfirmModalOpen,
    hasAnyModalOpen,
    venuePopoverOpen: venuePopover !== 'closed',
    handleExitFullscreen,
    handleEnterFullscreen,
  };

  const handleOpenProjectorWindow = () => {
    if (popupWindowRef.current && !popupWindowRef.current.closed) {
      popupWindowRef.current.focus();
      setIsPopupOpen(true);
      setPopupNotice('');
      return;
    }
    const win = openProjectorPopupWindow();
    if (!win) {
      popupWindowRef.current = null;
      setIsPopupOpen(false);
      setPopupNotice(
        'Pop-up was blocked by the browser. Allow pop-ups for this page or use Full-Screen Projector Mode.',
      );
      if (popupNoticeTimerRef.current !== null) {
        window.clearTimeout(popupNoticeTimerRef.current);
      }
      popupNoticeTimerRef.current = window.setTimeout(() => {
        popupNoticeTimerRef.current = null;
        setPopupNotice('');
      }, 6000);
    } else {
      popupWindowRef.current = win;
      setIsPopupOpen(true);
      setPopupNotice('');
    }
  };

  const isDark = appData.preferences.theme === 'dark';
  const preLead1 = getPreExamLeadMinutes(parsedScript.cues);
  const preLead2 =
    dualMode && secondaryExam ? getPreExamLeadMinutes(parsedSecondaryScript.cues) : 0;
  const preCueLeadMinutes =
    preLead1 > 0 && preLead2 > 0 ? Math.min(preLead1, preLead2) : Math.max(preLead1, preLead2);
  const hasPreCues = preCueLeadMinutes > 0;
  const hasFiredPreCue =
    parsedScript.cues.some(
      (c) => c.triggerKind === 'PRE' && session.firedCueIds.includes(c.id),
    ) ||
    Boolean(
      dualMode &&
        parsedSecondaryScript.cues.some(
          (c) => c.triggerKind === 'PRE' && session2.firedCueIds.includes(c.id),
        ),
    );
  const minuteNowMs = Math.floor(virtualNowMs / 60_000) * 60_000;

  // Stable ref-backed callbacks so React.memo children (SetupModal, VenueSchedulePanel, CueTimelinePanel, etc.)
  // do NOT re-render on every clock tick!
  const handlersRef = useRef({
    handleUpdateConfigMeta,
    handleSaveExam,
    handleBulkUpdateExams,
    handleDeleteExam,
    handleDeleteExams,
    handleSelectExam,
    handleBulkImportExams,
    handleUpdateScript,
    handleAddScript,
    handleDeleteScript,
    handleUpdateVoiceSettings,
    handleTestLanguageVoice,
    handleTestActiveExamVoice,
    handleSetSpeedMultiplier,
    handleJumpToNextCue,
    handleTestNextAnnouncement,
    handleResetClockToRealTime,
    handleUpdatePreferences,
    handleImportBackup,
    handleSelectVenue,
    handleSelectVenueDate,
    handleLoadVenueSession,
    handleStartNow,
    handleStartFromPreExam,
    handleArmPreExam,
    handleAutoScheduleStart,
    handlePauseResume,
    handleAdjustMinutes,
    handleEnterFullscreen,
    handleOpenProjectorWindow,
    handleSpeakCueNow,
    handleConfirmReset,
    handleConfirmFactoryReset,
  });
  handlersRef.current = {
    handleUpdateConfigMeta,
    handleSaveExam,
    handleBulkUpdateExams,
    handleDeleteExam,
    handleDeleteExams,
    handleSelectExam,
    handleBulkImportExams,
    handleUpdateScript,
    handleAddScript,
    handleDeleteScript,
    handleUpdateVoiceSettings,
    handleTestLanguageVoice,
    handleTestActiveExamVoice,
    handleSetSpeedMultiplier,
    handleJumpToNextCue,
    handleTestNextAnnouncement,
    handleResetClockToRealTime,
    handleUpdatePreferences,
    handleImportBackup,
    handleSelectVenue,
    handleSelectVenueDate,
    handleLoadVenueSession,
    handleStartNow,
    handleStartFromPreExam,
    handleArmPreExam,
    handleAutoScheduleStart,
    handlePauseResume,
    handleAdjustMinutes,
    handleEnterFullscreen,
    handleOpenProjectorWindow,
    handleSpeakCueNow,
    handleConfirmReset,
    handleConfirmFactoryReset,
  };

  const stableHandlers = useMemo(
    () => ({
      closeSetup: () => setSetupModalOpen(false),
      closeVenue: () => setVenuePopover('closed'),
      requestReset: () => setShowResetConfirm(true),
      cancelReset: () => setShowResetConfirm(false),
      requestFactoryReset: () => setShowFactoryResetConfirm(true),
      cancelFactoryReset: () => setShowFactoryResetConfirm(false),
      cancelPendingConfirm: () => setPendingConfirm(null),
      openScriptsSettings: () => {
        setSetupInitialTab('scripts');
        setSetupModalOpen(true);
      },
      skipPause: () => announcementController.skipCurrentPause(),
      pauseResumeSpeech: () => {
        if (stateRef.current.announcement.isPaused) announcementController.resumeSpeech();
        else announcementController.pauseSpeech();
      },
      stopCurrentSpeaking: () => announcementController.stopCurrent(),
      stopSpeaking: () => announcementController.stopAll(),
      unmute: () =>
        handlersRef.current.handleUpdateVoiceSettings({
          ...stateRef.current.voiceSettings,
          muted: false,
        }),
      selectExamFromSetup: (id: string) => {
        handlersRef.current.handleSelectExam(id);
        setSetupModalOpen(false);
      },
      updateConfigMeta: (next: ConfigMetadata) => handlersRef.current.handleUpdateConfigMeta(next),
      saveExam: (exam: ExamItem) => handlersRef.current.handleSaveExam(exam),
      bulkUpdateExams: (ids: string[], patch: Partial<ExamItem>) =>
        handlersRef.current.handleBulkUpdateExams(ids, patch),
      deleteExam: (id: string) => handlersRef.current.handleDeleteExam(id),
      deleteExams: (ids: string[]) => handlersRef.current.handleDeleteExams(ids),
      bulkImportExams: (exams: ExamItem[], replace: boolean) =>
        handlersRef.current.handleBulkImportExams(exams, replace),
      updateScript: (script: ScriptConfig) => handlersRef.current.handleUpdateScript(script),
      addScript: (script: ScriptConfig) => handlersRef.current.handleAddScript(script),
      deleteScript: (examType: string) => handlersRef.current.handleDeleteScript(examType),
      updateVoiceSettings: (next: VoiceSettings) =>
        handlersRef.current.handleUpdateVoiceSettings(next),
      testLanguageVoice: (lang: ResolvedLanguage) =>
        handlersRef.current.handleTestLanguageVoice(lang),
      testActiveExamVoice: () => handlersRef.current.handleTestActiveExamVoice(),
      setSpeedMultiplier: (speed: number) => handlersRef.current.handleSetSpeedMultiplier(speed),
      jumpToNextCue: () => handlersRef.current.handleJumpToNextCue(),
      testNextAnnouncement: () => handlersRef.current.handleTestNextAnnouncement(),
      resetClockToRealTime: () => handlersRef.current.handleResetClockToRealTime(),
      updatePreferences: (next: AppPreferences) =>
        handlersRef.current.handleUpdatePreferences(next),
      importBackup: (data: PersistedAppData) => handlersRef.current.handleImportBackup(data),
      selectVenue: (v: string) => handlersRef.current.handleSelectVenue(v),
      selectVenueDate: (d: string) => handlersRef.current.handleSelectVenueDate(d),
      loadVenueSession: (
        s: VenueExamSession,
        m?: 'auto' | 'primaryOnly' | 'secondaryOnly',
      ) => handlersRef.current.handleLoadVenueSession(s, m),
      startNow: () => handlersRef.current.handleStartNow(),
      startFromPreExam: () => handlersRef.current.handleStartFromPreExam(),
      armPreExam: (preMs: number, exactMs?: number) =>
        handlersRef.current.handleArmPreExam(preMs, exactMs),
      autoScheduleStart: () => handlersRef.current.handleAutoScheduleStart(),
      pauseResume: () => handlersRef.current.handlePauseResume(),
      adjustMinutes: (delta: number) => handlersRef.current.handleAdjustMinutes(delta),
      enterFullscreen: () => handlersRef.current.handleEnterFullscreen(),
      openProjectorWindow: () => handlersRef.current.handleOpenProjectorWindow(),
      speakCueNow: (cue: ParsedCue, board: 1 | 2) =>
        handlersRef.current.handleSpeakCueNow(cue, board),
      confirmReset: () => handlersRef.current.handleConfirmReset(),
      confirmFactoryReset: () => handlersRef.current.handleConfirmFactoryReset(),
    }),
    [],
  );

  // Missing OS voice pack diagnostics (Invigilator-only!)
  const missingVoiceLabels = useMemo(() => {
    if (!isSpeechSupported || voices.length === 0 || appData.voiceSettings.muted) return [];
    const list: string[] = [];
    if (activeExam && !resolvedVoiceInfo.exactLanguageMatch) {
      list.push(`${getLanguageDisplayName(resolvedLanguage)} (${activeExam.subject})`);
    }
    if (
      dualMode &&
      secondaryExam &&
      !resolvedSecondaryVoiceInfo.exactLanguageMatch &&
      resolvedSecondaryLanguage !== resolvedLanguage
    ) {
      list.push(`${getLanguageDisplayName(resolvedSecondaryLanguage)} (${secondaryExam.subject})`);
    }
    return list;
  }, [
    isSpeechSupported,
    voices.length,
    appData.voiceSettings.muted,
    activeExam,
    resolvedVoiceInfo.exactLanguageMatch,
    resolvedLanguage,
    dualMode,
    secondaryExam,
    resolvedSecondaryVoiceInfo.exactLanguageMatch,
    resolvedSecondaryLanguage,
  ]);

  // Invigilator-only exam.notes alert strip (never shown to students!)
  const activeExamNotes = useMemo(() => {
    const items: Array<{ label: string; note: string }> = [];
    if (activeExam?.notes.trim()) {
      items.push({ label: activeExam.subject, note: activeExam.notes.trim() });
    }
    if (
      dualMode &&
      secondaryExam?.notes.trim() &&
      secondaryExam.notes.trim() !== activeExam?.notes.trim()
    ) {
      items.push({ label: secondaryExam.subject, note: secondaryExam.notes.trim() });
    }
    return items;
  }, [activeExam, dualMode, secondaryExam]);

  // --- Full-Screen Projector Mode (Distraction-free, zero invigilator reminders/clutter) ---
  if (isProjectorFullscreen) {
    return (
      <main
        aria-label="Full-Screen Student Examination Display"
        onMouseMove={revealFsControls}
        onTouchStart={revealFsControls}
        className="relative h-screen h-dvh w-full overflow-hidden bg-canvas"
      >
        <ExamDisplayStage
          exam={activeExam}
          session={session}
          dualMode={dualMode}
          secondaryExam={secondaryExam}
          secondarySession={dualMode ? session2 : null}
          nowMs={virtualNowMs}
          announcement={sanitizeAnnouncementForStudents(announcement)}
          theme={appData.preferences.theme}
          clockFormat={appData.preferences.clockFormat}
          resolvedLanguage={resolvedLanguage}
          secondaryResolvedLanguage={dualMode ? resolvedSecondaryLanguage : undefined}
          extensionNotice={extensionNotice}
          showAnnouncementCaptions={appData.preferences.showAnnouncementCaptions}
          projectorMode={true}
          studentOnly={true}
        />

        {/* Auto-fading subtle hover/focus controls (Escape / F also exits) */}
        <div
          onFocus={revealFsControls}
          onMouseEnter={() => {
            if (fsHideTimerRef.current !== null) {
              window.clearTimeout(fsHideTimerRef.current);
              fsHideTimerRef.current = null;
            }
            setFsControlsVisible(true);
          }}
          onMouseLeave={revealFsControls}
          className={`instrument-frame fixed bottom-4 right-4 z-30 flex items-center gap-2 px-3 py-2 text-ink transition-opacity duration-300 hover:opacity-100 hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto ${
            fsControlsVisible
              ? 'opacity-95 pointer-events-auto'
              : 'opacity-0 pointer-events-none'
          }`}
        >
          {isAnyBoardActive && (
            <button
              type="button"
              onClick={handlePauseResume}
              className="btn-instrument inline-flex min-h-9 items-center gap-1 px-2.5 py-1 text-xs font-semibold text-ink hover:bg-surface-hover cursor-pointer"
            >
              {isAnyPaused ? (
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {isAnyPaused ? 'Resume' : 'Pause'}
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              handleUpdatePreferences({
                ...appData.preferences,
                theme: isDark ? 'light' : 'dark',
              })
            }
            aria-label={`Switch to ${isDark ? 'Light' : 'Dark'} theme`}
            className="btn-instrument inline-flex min-h-9 items-center gap-1 px-2.5 py-1 text-xs font-semibold text-ink hover:bg-surface-hover cursor-pointer"
          >
            {isDark ? (
              <Sun className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Theme
          </button>
          <button
            type="button"
            onClick={handleExitFullscreen}
            data-testid="exit-fullscreen-btn"
            className="btn-instrument inline-flex min-h-9 items-center gap-1 bg-brand hover:bg-brand-hover px-2.5 py-1 text-xs font-bold text-brand-on cursor-pointer"
          >
            <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            Exit Projector (Esc)
          </button>
        </div>
      </main>
    );
  }

  const validRoomCode = validSelectedVenue ? getVenueRoomCode(validSelectedVenue) : null;
  const validRoomFloor = validSelectedVenue ? getVenueFloorLabel(validSelectedVenue) : null;
  const validRoomMeta = [validRoomCode, validRoomFloor].filter(Boolean).join(' · ');

  // --- Standard Invigilator Main View ---
  return (
    <div className="min-h-screen min-h-dvh flex flex-col bg-canvas text-ink">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Top Invigilator Navigation Bar — Clean, Minimal WYHK Header (sticky only on lg+ desktop) */}
      <header className="lg:sticky lg:top-0 z-30 shrink-0 border-b-2 border-wyhk-red bg-header text-header-text">
        <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center justify-between gap-x-2.5 gap-y-2 px-3 py-2 sm:px-6 lg:flex-nowrap">
          {/* Minimal Brand Title + Active Language Indicator */}
          <div className="flex min-w-0 shrink-0 items-center gap-2">
            <h1 className="text-base sm:text-lg font-extrabold tracking-tight whitespace-nowrap text-header-text">
              Exam Timer
            </h1>
            <span
              data-testid="active-language-badge"
              title={
                resolvedVoiceInfo.voice
                  ? `Voice: ${resolvedVoiceInfo.voice.name} (${resolvedVoiceInfo.voice.lang}) — ${resolvedVoiceInfo.voice.localService ? 'Offline OS' : 'Online'}`
                  : isSpeechSupported
                    ? `No exact ${resolvedLanguage} voice pack installed`
                    : 'TTS Unavailable'
              }
              className={`rounded-tag border px-1.5 sm:px-2 py-0.5 text-[11px] font-bold shrink-0 ${
                resolvedLanguage === 'zh-CN'
                  ? 'border-status-warn-border bg-status-warn-bg text-status-warn-text'
                  : resolvedLanguage === 'zh-HK'
                    ? 'border-status-success-border bg-status-success-bg text-status-success-text'
                    : 'border-header-btn-border bg-header-btn text-header-btn-text'
              }`}
            >
              {getLanguageDisplayName(resolvedLanguage)}
            </span>
            {wakeLockStatus === 'active' && (
              <span
                title="Screen Wake Lock active"
                className={`hidden md:inline-flex items-center gap-1 text-[11px] font-bold shrink-0 ${
                  isDark ? 'text-wyhk-gold' : 'text-success-text'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden xl:inline">Awake</span>
              </span>
            )}
          </div>

          <span className="hidden lg:block h-5 w-px shrink-0 bg-header-edge" aria-hidden="true" />

          {/* Single Clean Venue + Date + Exam Slots Controls (preserves strict DOM === visual order) */}
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 w-full sm:w-auto lg:flex-1 lg:flex-nowrap">
            {venueGroups.length > 0 ? (
              <>
                <button
                  type="button"
                  data-testid="venue-selector"
                  onClick={() =>
                    setVenuePopover((prev) => (prev === 'rooms' ? 'closed' : 'rooms'))
                  }
                  title={
                    validSelectedVenue
                      ? `${validSelectedVenue}${validRoomMeta ? ` (${validRoomMeta})` : ''} — Click to change room / venue`
                      : 'Select this room or venue'
                  }
                  aria-expanded={venuePopover === 'rooms'}
                  className={`btn-instrument inline-flex min-h-9 sm:min-h-10 items-center gap-1.5 border px-2.5 xl:px-3 py-1.5 text-xs sm:text-sm font-extrabold cursor-pointer whitespace-nowrap shrink-0 ${
                    venuePopover === 'rooms'
                      ? 'border-status-paused-border bg-gold-btn text-gold-btn-text'
                      : 'border-header-btn-border bg-header-btn hover:bg-header-btn-hover text-header-btn-text'
                  }`}
                >
                  <MapPin
                    aria-hidden="true"
                    className={`h-3.5 w-3.5 shrink-0 ${
                      venuePopover === 'rooms'
                        ? ''
                        : isDark
                          ? 'text-wyhk-gold'
                          : 'text-brand-text'
                    }`}
                  />
                  <span>{validSelectedVenue ?? 'Select Venue'}</span>
                  {validRoomCode && (
                    <span className="hidden xl:inline text-[11px] font-semibold opacity-85">
                      ({validRoomCode})
                    </span>
                  )}
                  <ChevronDown
                    aria-hidden="true"
                    className={`h-3.5 w-3.5 shrink-0 opacity-85 transition-transform ${
                      venuePopover === 'rooms' ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {(availableDates.length > 0 || selectedVenueDate) && (
                  <select
                    aria-label="Select Exam Date"
                    data-testid="venue-date-selector"
                    value={selectedVenueDate}
                    onChange={(e) => handleSelectVenueDate(e.target.value)}
                    className="min-h-9 sm:min-h-10 min-w-[132px] max-w-full flex-1 sm:flex-none rounded-control border border-header-btn-border bg-header-btn px-2 xl:px-2.5 py-1.5 text-xs sm:text-sm font-semibold text-header-btn-text cursor-pointer"
                  >
                    {selectedVenueDate &&
                      !availableDates.some(([iso]) => iso === selectedVenueDate) && (
                        <option value={selectedVenueDate}>
                          {formatWyhkDate(selectedVenueDate, true)}
                          {selectedVenueDate === todayIso ? ' · Today (No Exams)' : ''}
                        </option>
                      )}
                    {availableDates.map(([iso, label]) => (
                      <option key={iso} value={iso}>
                        {label}
                      </option>
                    ))}
                  </select>
                )}

                {hasTodayInTimetable && selectedVenueDate !== todayIso && (
                  <button
                    type="button"
                    onClick={() => handleSelectVenueDate(todayIso)}
                    data-testid="venue-header-today-btn"
                    title="Jump to today's examinations"
                    className="btn-instrument inline-flex min-h-9 sm:min-h-10 items-center border border-status-paused-border bg-gold-btn hover:bg-gold-btn-hover px-2.5 xl:px-3 py-1.5 text-xs font-bold text-gold-btn-text cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Today
                  </button>
                )}

                {validSelectedVenue && (
                  <button
                    type="button"
                    data-testid="venue-slots-toggle-btn"
                    onClick={() =>
                      setVenuePopover((prev) => (prev === 'slots' ? 'closed' : 'slots'))
                    }
                    title="View or switch exam slots in this venue"
                    aria-expanded={venuePopover === 'slots'}
                    className={`btn-instrument inline-flex min-h-9 sm:min-h-10 items-center gap-1.5 border px-2.5 xl:px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 ${
                      venuePopover === 'slots'
                        ? 'border-status-paused-border bg-gold-btn text-gold-btn-text'
                        : 'border-header-btn-border bg-header-btn hover:bg-header-btn-hover text-header-btn-text'
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {venueSessions.length === 0
                        ? 'No exams'
                        : `${venueSessions.length} ${venueSessions.length === 1 ? 'slot' : 'slots'}`}
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className={`h-3.5 w-3.5 shrink-0 opacity-85 transition-transform ${
                        venuePopover === 'slots' ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                )}
              </>
            ) : (
              <>
                <label htmlFor="quick-exam-select" className="sr-only">
                  Select Exam
                </label>
                <select
                  id="quick-exam-select"
                  data-testid="exam-selector"
                  value={activeExam?.id ?? ''}
                  onChange={(e) => handleSelectExam(e.target.value)}
                  className="min-h-9 sm:min-h-10 min-w-0 max-w-full flex-1 rounded-control border border-header-btn-border bg-header-btn px-3 py-1.5 text-xs sm:text-sm font-semibold text-header-btn-text cursor-pointer"
                >
                  {appData.exams.map((exam) => {
                    const datePrefix = exam.examDate ? formatWyhkDate(exam.examDate, true) : '';
                    const timePrefix = exam.scheduledStart
                      ? formatScheduleTime(exam.scheduledStart, appData.preferences.clockFormat)
                      : '';
                    const slot = [datePrefix, timePrefix].filter(Boolean).join(' ');
                    return (
                      <option key={exam.id} value={exam.id}>
                        {slot ? `[${slot}] ` : ''}
                        {exam.subject} ({exam.duration}m
                        {exam.readingTime > 0 ? ` +${exam.readingTime}m` : ''})
                      </option>
                    );
                  })}
                </select>
              </>
            )}
          </div>

          <span className="hidden lg:block h-5 w-px shrink-0 bg-header-edge" aria-hidden="true" />

          {/* Right Quick Actions — Row 1 right on <lg, flush right on lg+ */}
          <div className="flex shrink-0 items-center gap-1.5 xl:gap-2">
            {/* Quick Silent / Mute Audio Toggle — Muted label ALWAYS visible for exam-hall safety */}
            <button
              type="button"
              data-testid="mute-audio-toggle-btn"
              aria-pressed={appData.voiceSettings.muted}
              aria-label={
                appData.voiceSettings.muted
                  ? 'Unmute voice announcements and chimes'
                  : 'Mute voice announcements and chimes'
              }
              onClick={() => {
                const nextMuted = !appData.voiceSettings.muted;
                if (nextMuted) announcementController.stopAll();
                handleUpdateVoiceSettings({
                  ...appData.voiceSettings,
                  muted: nextMuted,
                });
              }}
              title={
                appData.voiceSettings.muted
                  ? 'Audio is muted (Silent Mode ON). Click to unmute voice announcements & chime.'
                  : 'Mute all voice announcements & chimes (useful for Listening/Dictation exams or live microphone)'
              }
              className={`btn-instrument inline-flex min-h-9 min-w-9 sm:min-h-10 sm:min-w-10 items-center justify-center gap-1.5 border px-2 sm:px-2.5 xl:px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap ${
                appData.voiceSettings.muted
                  ? 'border-status-crit-border bg-danger text-danger-on hover:bg-danger-hover'
                  : 'border-header-btn-border bg-header-btn hover:bg-header-btn-hover text-header-btn-text'
              }`}
            >
              {appData.voiceSettings.muted ? (
                <>
                  <VolumeX className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Muted</span>
                </>
              ) : (
                <>
                  <Volume2
                    aria-hidden="true"
                    className={`h-4 w-4 shrink-0 ${isDark ? 'text-wyhk-gold' : 'text-brand-text'}`}
                  />
                  <span className="hidden xl:inline">Sound ON</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleTestActiveExamVoice}
              title={
                isAnyBoardActive
                  ? 'Exam active — click requires confirmation before playing test audio'
                  : 'Test chime & announcement voice for active exam'
              }
              className={`btn-instrument inline-flex min-h-9 sm:min-h-10 items-center gap-1.5 border border-header-btn-border bg-header-btn hover:bg-header-btn-hover px-2 sm:px-2.5 xl:px-3 py-1.5 text-xs font-bold text-header-btn-text cursor-pointer whitespace-nowrap ${
                isAnyBoardActive ? 'opacity-70' : ''
              }`}
            >
              <span className="hidden xl:inline">Test Audio</span>
              <span className="xl:hidden">Test</span>
            </button>

            <button
              type="button"
              onClick={() =>
                handleUpdatePreferences({
                  ...appData.preferences,
                  theme: isDark ? 'light' : 'dark',
                })
              }
              data-testid="theme-toggle-btn"
              aria-label={`Switch to ${isDark ? 'WYHK Classic White (Light)' : 'WYHK Royal Blue (Dark)'} mode`}
              title={`Switch to ${isDark ? 'WYHK Classic White' : 'WYHK Royal Blue'} Mode`}
              className={`btn-instrument inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center border border-header-btn-border bg-header-btn hover:bg-header-btn-hover cursor-pointer shrink-0 ${
                isDark ? 'text-wyhk-gold' : 'text-brand-text'
              }`}
            >
              {isDark ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setVenuePopover('closed');
                setSetupInitialTab('exams');
                setSetupModalOpen(true);
              }}
              data-testid="open-setup-btn"
              className="btn-instrument inline-flex min-h-9 sm:min-h-10 items-center gap-1.5 border border-header-btn-border bg-header-btn hover:bg-header-btn-hover px-2.5 sm:px-3 py-1.5 text-xs sm:text-sm font-bold text-header-btn-text cursor-pointer whitespace-nowrap shrink-0"
            >
              <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Settings</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container — Equal left/right edges locked to header */}
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-[1600px] flex-1 flex flex-col gap-3 px-3 py-3 sm:px-6 sm:py-3.5 focus:outline-none"
      >
        {/* Recovered Live Session Notice (Invigilator-only) */}
        {recoveredNotice && (
          <div
            role="status"
            aria-live="polite"
            data-testid="recovered-session-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-status-success-border bg-status-success-bg px-4 py-2.5 text-xs sm:text-sm text-status-success-text"
          >
            <div className="font-semibold">
              Recovered active exam session automatically after page reload. Click any button to
              unlock browser audio if needed.
            </div>
            <button
              type="button"
              onClick={() => {
                announcementController.unlockAudio();
                setRecoveredNotice(false);
              }}
              className="btn-instrument inline-flex min-h-9 items-center bg-success hover:bg-success-hover px-3 py-1.5 text-xs font-bold text-success-on cursor-pointer"
            >
              Unlock Audio &amp; Dismiss
            </button>
          </div>
        )}

        {/* TTS Audio Failure Alert (Invigilator-only — never silently swallowed!) */}
        {announcement.lastError && (
          <div
            role="alert"
            data-testid="tts-error-banner"
            className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-status-crit-border bg-danger px-4 py-3 text-xs sm:text-sm text-danger-on"
          >
            <div className="flex items-center gap-2 font-bold">
              <AlertTriangle className="h-5 w-5 shrink-0 text-wyhk-gold" aria-hidden="true" />
              <span>AUDIO FAILURE — ANNOUNCE MANUALLY: {announcement.lastError}</span>
            </div>
            <button
              type="button"
              onClick={() => announcementController.dismissError()}
              className="btn-instrument inline-flex min-h-9 items-center gap-1 bg-danger-hover border border-danger-btn-border px-3 py-1 text-xs font-bold text-danger-on hover:opacity-90 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Dismiss
            </button>
          </div>
        )}

        {/* Missing OS Voice Pack Warning (Invigilator-only) */}
        {missingVoiceLabels.length > 0 && (
          <div
            data-testid="missing-voice-pack-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-status-warn-border bg-status-warn-bg px-4 py-2.5 text-xs text-status-warn-text"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                <strong>OS Voice Pack Not Detected:</strong> No matching speech voice installed for{' '}
                <strong>{missingVoiceLabels.join(', ')}</strong>. Announcements may be silent or use
                the wrong accent — install Windows Speech Packs or read live on the microphone.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setSetupInitialTab('voice');
                setSetupModalOpen(true);
              }}
              className="btn-instrument inline-flex min-h-9 items-center bg-gold-btn hover:bg-gold-btn-hover px-3 py-1.5 text-xs font-bold text-gold-btn-text cursor-pointer"
            >
              Check Voices
            </button>
          </div>
        )}

        {/* Exam-Specific Invigilator Notes Strip (Invigilator-only!) */}
        {activeExamNotes.length > 0 && (
          <div
            data-testid="exam-notes-banner"
            className="flex flex-wrap items-center gap-2 rounded-control border border-status-info-border bg-status-info-bg px-3.5 py-2 text-xs text-status-info-text"
          >
            <Info className="h-4 w-4 shrink-0 text-brand-text" aria-hidden="true" />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {activeExamNotes.map((item) => (
                <span key={item.label}>
                  <strong>{item.label} Note:</strong> {item.note}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Hosted exam-config.json Update Notice (Invigilator-only) */}
        {hostedUpdate && (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-status-success-border bg-status-success-bg px-4 py-3 text-xs sm:text-sm text-status-success-text"
          >
            <div className="font-semibold">
              Updated timetable available on server:{' '}
              <strong>{hostedUpdate.configMeta.termName}</strong> ({hostedUpdate.exams.length}{' '}
              exams). Room voice &amp; theme settings will be kept.
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleLoadHostedUpdate}
                className="btn-instrument inline-flex min-h-9 items-center gap-1 bg-success hover:bg-success-hover px-3 py-1.5 text-xs font-bold text-success-on cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Load Update
              </button>
              <button
                type="button"
                onClick={() => setHostedUpdate(null)}
                className="btn-instrument inline-flex min-h-9 items-center px-2.5 py-1.5 text-xs font-semibold hover:underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Rehearsal Active Warning Strip (Invigilator-only) */}
        {isRehearsalActive && (
          <div
            data-testid="rehearsal-active-banner"
            className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-status-warn-border bg-status-warn-bg px-4 py-3 text-xs sm:text-sm text-status-warn-text"
          >
            <div className="flex items-center gap-2 font-bold">
              <FastForward className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                REHEARSAL MODE ACTIVE ({speedMultiplier}x speed) — Virtual clock is active for
                testing.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {nextPendingTimedCue && (
                <button
                  type="button"
                  onClick={handleJumpToNextCue}
                  className="btn-instrument inline-flex min-h-9 items-center gap-1 bg-gold-btn hover:bg-gold-btn-hover px-3 py-1 text-xs font-bold text-gold-btn-text cursor-pointer"
                >
                  <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                  Jump to {nextPendingTimedCue.cue.triggerTag}
                </button>
              )}
              <button
                type="button"
                onClick={handleResetClockToRealTime}
                className="btn-instrument inline-flex min-h-9 items-center gap-1 bg-brand hover:bg-brand-hover px-3 py-1 text-xs font-bold text-brand-on cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Return to Real Clock (1x)
              </button>
            </div>
          </div>
        )}

        {popupNotice && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center justify-between gap-2 rounded-control border border-status-warn-border bg-status-warn-bg px-4 py-2.5 text-xs font-semibold text-status-warn-text"
          >
            <span>{popupNotice}</span>
            <button
              type="button"
              onClick={() => setPopupNotice('')}
              aria-label="Dismiss pop-up notice"
              className="btn-instrument inline-flex h-8 w-8 items-center justify-center hover:bg-surface-hover cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Two-Column Zero-Scroll Invigilator Cockpit
            Proportionally capped sidebar (min(rem, vw)) protects 1024px & 200% text zoom;
            tighter gap-3 inside Stage+Controls vs wider lg:gap-5 to Sidebar creates clear spatial rhythm. */}
        <div className="stage-enter grid flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_min(19.5rem,30vw)] xl:grid-cols-[minmax(0,1fr)_min(22.5rem,28vw)] 2xl:grid-cols-[minmax(0,1fr)_min(24.5rem,27vw)] gap-4 lg:gap-5 lg:items-stretch">
          <div className="min-w-0 flex flex-col gap-3">
            {/* Primary Display Stage (Real Time + Remaining Time + 1 or 2 Exam Boards) */}
            <ExamDisplayStage
              exam={activeExam}
              session={session}
              dualMode={dualMode}
              secondaryExam={secondaryExam}
              secondarySession={dualMode ? session2 : null}
              nowMs={virtualNowMs}
              announcement={announcement}
              theme={appData.preferences.theme}
              clockFormat={appData.preferences.clockFormat}
              resolvedLanguage={resolvedLanguage}
              secondaryResolvedLanguage={dualMode ? resolvedSecondaryLanguage : undefined}
              extensionNotice={extensionNotice}
              showAnnouncementCaptions={appData.preferences.showAnnouncementCaptions}
              projectorMode={false}
              studentOnly={false}
              onSkipPause={stableHandlers.skipPause}
              onPauseResumeSpeech={stableHandlers.pauseResumeSpeech}
              onStopCurrentSpeaking={stableHandlers.stopCurrentSpeaking}
              onStopSpeaking={stableHandlers.stopSpeaking}
              onQuickEditExam={stableHandlers.saveExam}
            />

            {/* Invigilator Controls */}
            <InvigilatorControls
              exam={activeExam}
              session={session}
              dualMode={dualMode}
              secondaryExam={secondaryExam}
              secondarySession={dualMode ? session2 : null}
              adjustTarget={adjustTarget}
              nowMs={virtualNowMs}
              theme={appData.preferences.theme}
              clockFormat={appData.preferences.clockFormat}
              hasPreCues={hasPreCues}
              preCueLeadMinutes={preCueLeadMinutes}
              hasFiredPreCue={hasFiredPreCue}
              isPopupOpen={isPopupOpen}
              onSetAdjustTarget={setAdjustTarget}
              onStartNow={stableHandlers.startNow}
              onStartFromPreExam={stableHandlers.startFromPreExam}
              onAutoScheduleStart={stableHandlers.autoScheduleStart}
              onArmPreExam={stableHandlers.armPreExam}
              onPauseResume={stableHandlers.pauseResume}
              onAdjustMinutes={stableHandlers.adjustMinutes}
              onRequestReset={stableHandlers.requestReset}
              onEnterFullscreen={stableHandlers.enterFullscreen}
              onOpenProjectorWindow={stableHandlers.openProjectorWindow}
            />

            {appData.preferences.showInvigilatorReminders && (
              <InvigilatorRemindersStrip
                exam={activeExam}
                session={session}
                dualMode={dualMode}
                secondaryExam={secondaryExam}
                secondarySession={dualMode ? session2 : null}
                nowMs={minuteNowMs}
                theme={appData.preferences.theme}
                emergencyContact={appData.preferences.emergencyContact}
              />
            )}
          </div>

          {/* Right-Hand Compact Announcements Sidebar (viewport-bounded on lg+ so controls never fall below fold) */}
          <aside
            aria-label="Announcement Cues"
            className="min-w-0 flex flex-col lg:max-h-[calc(100dvh-5.5rem)]"
          >
            <CueTimelinePanel
              exam={activeExam}
              cues={parsedScript.cues}
              session={session}
              dualMode={dualMode}
              secondaryExam={secondaryExam}
              secondaryCues={parsedSecondaryScript.cues}
              secondarySession={dualMode ? session2 : null}
              secondaryResolvedLanguage={resolvedSecondaryLanguage}
              announcement={announcement}
              resolvedLanguage={resolvedLanguage}
              clockFormat={appData.preferences.clockFormat}
              theme={appData.preferences.theme}
              isMuted={appData.voiceSettings.muted}
              onUnmute={stableHandlers.unmute}
              onSpeakCueNow={stableHandlers.speakCueNow}
              onPauseResumeSpeech={stableHandlers.pauseResumeSpeech}
              onSkipPause={stableHandlers.skipPause}
              onStopSpeech={stableHandlers.stopSpeaking}
              onOpenScriptsSettings={stableHandlers.openScriptsSettings}
            />
          </aside>
        </div>
      </main>

      {/* Native Top-Layer Invigilator-Only Room & Exam Slot Picker (zero mobile header overlap) */}
      <VenueSchedulePanel
        isOpen={venueGroups.length > 0 && venuePopover !== 'closed'}
        mode={validSelectedVenue ? venuePopover === 'closed' ? 'rooms' : venuePopover : 'rooms'}
        exams={appData.exams}
        venueGroups={venueGroups}
        selectedVenue={validSelectedVenue}
        selectedDate={selectedVenueDate}
        sessions={venueSessions}
        todayIso={todayIso}
        nowMs={minuteNowMs}
        activeExamId={activeExam?.id ?? null}
        dualMode={dualMode}
        secondaryExamId={secondaryExam?.id ?? null}
        theme={appData.preferences.theme}
        clockFormat={appData.preferences.clockFormat}
        onSelectVenue={stableHandlers.selectVenue}
        onSelectDate={stableHandlers.selectVenueDate}
        onSwitchMode={setVenuePopover}
        onClose={stableHandlers.closeVenue}
        onLoadSession={stableHandlers.loadVenueSession}
      />

      {/* Setup & Configuration Modal (memoized with stable props — zero re-renders during timer ticks!) */}
      <SetupModal
        isOpen={setupModalOpen}
        initialTab={setupInitialTab}
        activeExamType={activeScript?.examType ?? null}
        appData={appData}
        voices={voices}
        isSpeechSupported={isSpeechSupported}
        speedMultiplier={speedMultiplier}
        nextPendingCue={nextPendingTimedCue}
        canTestNextAnnouncement={Boolean(nextPendingAnyCue)}
        onClose={stableHandlers.closeSetup}
        onUpdateConfigMeta={stableHandlers.updateConfigMeta}
        onSaveExam={stableHandlers.saveExam}
        onBulkUpdateExams={stableHandlers.bulkUpdateExams}
        onDeleteExam={stableHandlers.deleteExam}
        onDeleteExams={stableHandlers.deleteExams}
        onSelectExam={stableHandlers.selectExamFromSetup}
        onBulkImportExams={stableHandlers.bulkImportExams}
        onUpdateScript={stableHandlers.updateScript}
        onAddScript={stableHandlers.addScript}
        onDeleteScript={stableHandlers.deleteScript}
        onUpdateVoiceSettings={stableHandlers.updateVoiceSettings}
        onTestLanguageVoice={stableHandlers.testLanguageVoice}
        onTestActiveExamVoice={stableHandlers.testActiveExamVoice}
        onSetSpeedMultiplier={stableHandlers.setSpeedMultiplier}
        onJumpToNextCue={stableHandlers.jumpToNextCue}
        onTestNextAnnouncement={stableHandlers.testNextAnnouncement}
        onResetClockToRealTime={stableHandlers.resetClockToRealTime}
        onUpdatePreferences={stableHandlers.updatePreferences}
        onImportBackup={stableHandlers.importBackup}
        onRequestFactoryReset={stableHandlers.requestFactoryReset}
      />

      {/* Confirm Reset Exam Timer Modal */}
      <ConfirmModal
        isOpen={showResetConfirm}
        title="Reset Exam Timer?"
        message="This will stop the active countdown, cancel any current voice announcement, return the clock to real time (1x), and clear all completed announcement statuses for this session."
        confirmLabel="Reset Timer"
        theme={appData.preferences.theme}
        onConfirm={stableHandlers.confirmReset}
        onCancel={stableHandlers.cancelReset}
      />

      {/* Generic Safety Guard Confirmation Modal */}
      <ConfirmModal
        isOpen={pendingConfirm !== null}
        title={pendingConfirm?.title ?? ''}
        message={pendingConfirm?.message ?? ''}
        confirmLabel={pendingConfirm?.confirmLabel ?? 'Confirm'}
        destructive={pendingConfirm?.destructive ?? true}
        secondaryAction={pendingConfirm?.secondaryAction}
        theme={appData.preferences.theme}
        onConfirm={() => pendingConfirm?.onConfirm()}
        onCancel={stableHandlers.cancelPendingConfirm}
      />

      {/* Confirm Factory Reset Modal */}
      <ConfirmModal
        isOpen={showFactoryResetConfirm}
        title="Restore Built-In WYHK 2026–27 Defaults?"
        message="This replaces your current timetable, scripts, and voice settings with the built-in WYHK 2026–27 Mid-Year Examination configuration (91 papers). Consider exporting exam-config.json first."
        confirmLabel="Restore Defaults"
        theme={appData.preferences.theme}
        onConfirm={stableHandlers.confirmFactoryReset}
        onCancel={stableHandlers.cancelFactoryReset}
      />
    </div>
  );
}

export default function App() {
  const [projectorWindow, setProjectorWindow] = useState<boolean>(() => isProjectorRoute());

  useEffect(() => {
    const onHashChange = () => setProjectorWindow(isProjectorRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return projectorWindow ? <ProjectorWindowView /> : <ExamTimerConsole />;
}
