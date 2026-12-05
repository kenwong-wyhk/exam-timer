export type ResolvedLanguage = 'en' | 'zh-HK' | 'zh-CN';
export type ExamLanguage = 'auto' | ResolvedLanguage;

export interface ExamItem {
  id: string;
  subject: string;
  examType: string;
  duration: number; // writing duration in minutes
  readingTime: number; // optional reading time in minutes (0 if none)
  materials: string; // optional desk items for {materials} placeholder (e.g. E.6)
  notes: string; // optional notes for {notes}
  language: ExamLanguage; // 'auto' inherits from script or detects Putonghua
  voiceURI: string; // optional per-exam voice override
  // Timetable metadata (optional for custom/minimal imports)
  form: string; // e.g. "F1", "F2", "F3", "F4", "F5"
  examDate: string; // ISO date e.g. "2026-12-03"
  examDay: string; // e.g. "Day 1"
  scheduledStart: string; // e.g. "08:15"
  scheduledEnd: string; // e.g. "09:30"
  venue: string; // e.g. "Hall", "IHC", "Rm 3W - Rm 3K..."
}

export interface ConfigMetadata {
  schoolName: string;
  termName: string;
  updatedAt: string; // ISO timestamp for comparing published config freshness
}

export interface ScriptConfig {
  examType: string;
  defaultLanguage: ResolvedLanguage;
  preferredVoiceURI: string; // per-script voice override ('' = auto)
  rawScript: string;
}

export type TriggerKind =
  | 'PRE'
  | 'READING_START'
  | 'START'
  | 'REMAIN'
  | 'END'
  | 'MANUAL';

export type CueStage = 'pre' | 'reading' | 'writing' | 'end' | 'post';

export interface ParsedCue {
  id: string;
  lineNumber: number;
  triggerKind: TriggerKind;
  minutesOffset?: number;
  triggerTag: string; // e.g. "[PRE-1]", "[START]", "[REMAIN-15]", "[MANUAL]"
  label: string;
  templateText: string;
  stage: CueStage;
}

export interface ScriptParseWarning {
  lineNumber: number;
  line: string;
  message: string;
}

export interface ParsedScriptResult {
  cues: ParsedCue[];
  warnings: ScriptParseWarning[];
}

export type CueStatus = 'pending' | 'queued' | 'speaking' | 'done' | 'skipped';

export type SpeechSegment =
  | { type: 'speak'; text: string }
  | { type: 'pause'; seconds: number };

export type ChimeStyle = 'two-tone' | 'gentle-bell' | 'soft-chime';

export interface VoiceSettings {
  defaultVoiceURI: string;
  voiceByLanguage: Record<ResolvedLanguage, string>;
  rate: number; // 0.7 - 1.3
  pitch: number; // 0.5 - 1.5
  volume: number; // 0 - 1
  chimeEnabled: boolean;
  chimeVolume: number; // 0 - 1
  chimeStyle: ChimeStyle;
  muted: boolean; // Quick silent mode for Listening / Dictation or live-mic reading
  preferOfflineVoices: boolean; // Prioritize local OS voices (localService === true)
}

export interface AppPreferences {
  theme: 'dark' | 'light';
  clockFormat: '24h' | '12h';
  showInvigilatorReminders: boolean;
  showAnnouncementCaptions: boolean;
  emergencyContact: string;
}

export interface PersistedAppData {
  version: number;
  configMeta: ConfigMetadata;
  exams: ExamItem[];
  scripts: ScriptConfig[];
  voiceSettings: VoiceSettings;
  preferences: AppPreferences;
  selectedExamId: string | null;
}

export type ExamPhase = 'IDLE' | 'PRE_EXAM' | 'READING' | 'WRITING' | 'FINISHED';

export interface TimerSession {
  phase: ExamPhase;
  isPaused: boolean;
  examId: string | null;
  armedAtMs: number | null;
  preExamEndMs: number | null;
  readingStartMs: number | null;
  readingEndMs: number | null;
  writingStartMs: number | null;
  writingEndMs: number | null;
  pausedAtMs: number | null;
  totalAdjustmentMs: number;
  totalPausedMs?: number;
  firedCueIds: string[];
  skippedCueIds: string[];
}

export interface PersistedLiveSession {
  savedAtMs: number;
  session: TimerSession;
  session2: TimerSession;
  dualMode: boolean;
  secondaryExamId: string | null;
  adjustTarget: 'both' | 'board1' | 'board2';
}

export interface AnnouncementState {
  activeCueId: string | null;
  activeLabel: string | null;
  /** Shown as a prominent student-facing target pill in Dual Mode (e.g. "Form 5 · NCS Chin. 1 (Reading)") */
  targetSubject: string | null;
  displayText: string;
  currentSegmentText: string;
  pauseRemainingSec: number;
  pauseTotalSec: number;
  queuedCueIds: string[];
  isChimePlaying: boolean;
  isPaused: boolean;
  isLingering: boolean;
  /** Invigilator-only alert surfaced when TTS errors or times out */
  lastError: string | null;
}

export interface ExtensionNotice {
  message: string;
  expiresAtMs: number;
}

export interface ProjectorSyncPayload {
  sentAtMs: number;
  virtualNowMs: number;
  speedMultiplier: number;
  theme: 'dark' | 'light';
  clockFormat: '24h' | '12h';
  exam: ExamItem | null;
  session: TimerSession;
  dualMode: boolean;
  secondaryExam: ExamItem | null;
  secondarySession: TimerSession | null;
  announcement: AnnouncementState;
  resolvedLanguage: ResolvedLanguage;
  secondaryResolvedLanguage?: ResolvedLanguage;
  extensionNotice?: ExtensionNotice | null;
  showAnnouncementCaptions?: boolean;
}
