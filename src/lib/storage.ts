import {
  APP_DATA_VERSION,
  createStarterAppData,
  DEFAULT_CONFIG_META,
  DEFAULT_PREFERENCES,
  DEFAULT_VOICE_SETTINGS,
} from '../data/starterData';
import { V7_TIMETABLE_VENUE_MIGRATIONS } from '../data/wyhk2627Timetable';
import type {
  ConfigMetadata,
  ExamItem,
  PersistedAppData,
  PersistedLiveSession,
  ScriptConfig,
  TimerSession,
} from '../types';
import { normalizeLanguageInput } from './languageUtils';
import { isSpeakingExam } from './venueUtils';

export const STORAGE_KEY = 'school-exam-timer:data:v2';
export const LIVE_SESSION_KEY = 'school-exam-timer:live-session:v1';
export const DEVICE_VENUE_KEY = 'school-exam-timer:device-venue:v1';
const LIVE_SESSION_MAX_AGE_MS = 8 * 60 * 60_000; // 8 hours

/**
 * Reads an optional embedded JSON config injected inside <script id="embedded-exam-config">
 * when a teacher exports a Pre-Configured Standalone Offline HTML from the Web GUI.
 */
export function readEmbeddedConfig(): PersistedAppData | null {
  if (typeof document === 'undefined') return null;
  try {
    const el = document.getElementById('embedded-exam-config');
    const raw = el?.textContent?.trim();
    if (!raw) return null;
    return validateAndNormalizeBackup(JSON.parse(raw));
  } catch {
    return null;
  }
}

function parseIsoMs(iso: string | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function loadAppData(): PersistedAppData {
  const embedded = readEmbeddedConfig();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return embedded ?? createStarterAppData();
    }
    const stored = validateAndNormalizeBackup(JSON.parse(raw) as unknown);
    // If an administrator distributed a newer pre-configured HTML file, merge timetable/scripts while keeping room voice/theme
    if (
      embedded &&
      parseIsoMs(embedded.configMeta.updatedAt) > parseIsoMs(stored.configMeta.updatedAt)
    ) {
      return mergeHostedConfigUpdate(stored, embedded);
    }
    return stored;
  } catch {
    return embedded ?? createStarterAppData();
  }
}

export function saveAppData(data: PersistedAppData): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (err) {
    console.warn('Unable to persist exam timer data to localStorage:', err);
  }
}

export function loadDeviceVenue(): string | null {
  try {
    const raw = window.localStorage.getItem(DEVICE_VENUE_KEY);
    const trimmed = raw?.trim();
    return trimmed ? trimmed : null;
  } catch {
    return null;
  }
}

export function saveDeviceVenue(venue: string | null): void {
  try {
    const trimmed = venue?.trim();
    if (trimmed) {
      window.localStorage.setItem(DEVICE_VENUE_KEY, trimmed);
    } else {
      window.localStorage.removeItem(DEVICE_VENUE_KEY);
    }
  } catch (err) {
    console.warn('Unable to persist device venue to localStorage:', err);
  }
}

/**
 * Persists active exam timer session(s) so an accidental F5/refresh or tab discard
 * does not wipe a running examination.
 */
export function saveLiveSession(live: PersistedLiveSession): void {
  try {
    window.localStorage.setItem(LIVE_SESSION_KEY, JSON.stringify(live));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearLiveSession(): void {
  try {
    window.localStorage.removeItem(LIVE_SESSION_KEY);
  } catch {
    // Ignore
  }
}

function isValidTimerSession(val: unknown): val is TimerSession {
  if (!val || typeof val !== 'object') return false;
  const s = val as Record<string, unknown>;
  return (
    (s.phase === 'IDLE' ||
      s.phase === 'PRE_EXAM' ||
      s.phase === 'READING' ||
      s.phase === 'WRITING' ||
      s.phase === 'FINISHED') &&
    typeof s.isPaused === 'boolean' &&
    Array.isArray(s.firedCueIds) &&
    Array.isArray(s.skippedCueIds)
  );
}

/**
 * Restores a persisted live session if saved within the last 8 hours and still relevant.
 */
export function loadLiveSession(
  exams: ExamItem[],
  nowMs = Date.now(),
): PersistedLiveSession | null {
  try {
    const raw = window.localStorage.getItem(LIVE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    const savedAtMs = typeof parsed.savedAtMs === 'number' ? parsed.savedAtMs : 0;
    if (nowMs - savedAtMs > LIVE_SESSION_MAX_AGE_MS || savedAtMs <= 0) {
      clearLiveSession();
      return null;
    }
    if (!isValidTimerSession(parsed.session) || !isValidTimerSession(parsed.session2)) {
      return null;
    }
    const examIds = new Set(exams.map((e) => e.id));
    if (parsed.session.examId && !examIds.has(parsed.session.examId)) {
      return null;
    }
    const secondaryExamId =
      typeof parsed.secondaryExamId === 'string' && examIds.has(parsed.secondaryExamId)
        ? parsed.secondaryExamId
        : null;
    const dualMode = Boolean(parsed.dualMode && secondaryExamId);
    const adjustTarget =
      parsed.adjustTarget === 'board1' || parsed.adjustTarget === 'board2'
        ? parsed.adjustTarget
        : 'both';

    return {
      savedAtMs,
      session: parsed.session,
      session2: parsed.session2,
      dualMode,
      secondaryExamId,
      adjustTarget,
    };
  } catch {
    return null;
  }
}

/**
 * Merges a hosted `exam-config.json` or distributed offline HTML update into the local room setup:
 * updates timetable (`exams`), `scripts`, and `configMeta` while PRESERVING room-specific
 * `voiceSettings` and `preferences` (theme, volume, calibrated OS voices).
 */
export function mergeHostedConfigUpdate(
  current: PersistedAppData,
  incoming: PersistedAppData,
): PersistedAppData {
  const stillHasSelected =
    current.selectedExamId !== null &&
    incoming.exams.some((e) => e.id === current.selectedExamId);
  return {
    ...current,
    version: APP_DATA_VERSION,
    configMeta: { ...incoming.configMeta },
    exams: incoming.exams,
    scripts: incoming.scripts,
    selectedExamId: stillHasSelected
      ? current.selectedExamId
      : incoming.selectedExamId ?? incoming.exams[0]?.id ?? null,
  };
}

/**
 * Fetches an external `./exam-config.json` when served from a school intranet / web server.
 * Silently returns null when opened offline via `file://` or if no external file is hosted.
 */
export async function fetchHostedExamConfig(): Promise<PersistedAppData | null> {
  if (typeof window === 'undefined') return null;
  if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') {
    return null;
  }
  try {
    const res = await fetch(`./exam-config.json?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') ?? '';
    if (!ct.includes('json') && !ct.includes('text/plain')) {
      return null;
    }
    const parsed = (await res.json()) as unknown;
    return validateAndNormalizeBackup(parsed);
  } catch {
    return null;
  }
}

export function isConfigNewer(
  candidate: PersistedAppData,
  current: PersistedAppData,
): boolean {
  return parseIsoMs(candidate.configMeta.updatedAt) > parseIsoMs(current.configMeta.updatedAt);
}

const V8_SCRIPT_PHRASE_MIGRATIONS: ReadonlyArray<[string, string]> = [
  // English built-in phrases
  ['The Question Papers will be distributed now.', 'The {papers} will be distributed now.'],
  ['The examination papers will be distributed now.', 'The {papers} will be distributed now.'],
  ['Do not turn over your Question Papers', 'Do not turn over your {papers}'],
  ['Do not turn over your papers and do not start writing', 'Do not turn over your {papers} and do not start writing'],
  ['Do not turn over your papers until instructed', 'Do not turn over the {paper} until instructed'],
  ['Do not turn over the question paper', 'Do not turn over the {paper}'],
  ['Check your question paper to make sure', 'Check your {paper} to make sure'],
  ['Check your examination paper to make sure', 'Check your {paper} to make sure'],
  ['Close the question paper after checking.', 'Close the {paper} after checking.'],
  ['Close the paper after checking.', 'Close the {paper} after checking.'],
  ['you may read the question paper,', 'you may read the {paper},'],
  ['You may read the question paper,', 'You may read the {paper},'],
  ['front cover of the question paper and answer sheet.', 'front cover of the {paper_and_answer}.'],
  [
    'on the question paper, answer sheet and supplementary answer sheet.',
    'on the {paper_and_answer}, as well as any supplementary answer sheets.',
  ],
  ['on all answer sheets.', 'on the {paper_and_answer}.'],
  ['Close your Question Paper and Answer Sheet.', 'Close your {paper_and_answer}.'],
  ['put them in your Answer Book.', 'put them in your {answer_book}.'],
  // Chinese built-in phrases
  ['現在分發試卷。', '現在分發{papers}。'],
  ['考生不得翻閱桌上的試卷。', '考生不得翻閱桌上的{paper}。'],
  ['學生切勿翻閱桌上的試卷。', '學生切勿翻閱桌上的{paper}。'],
  ['請檢查試卷有無漏印題目。', '請檢查{paper}有無漏印題目。'],
  ['檢查完畢後，請合上試卷。', '檢查完畢後，請合上{paper}。'],
  ['在試卷及答題卷封面之適當位置', '在{paper_and_answer}封面之適當位置'],
  ['檢查試卷、答題卷及所有補充答題紙', '檢查{paper_and_answer}，以及所有補充答題紙'],
  ['合上試卷及答題卷。', '合上{paper_and_answer}。'],
  ['將補充答題紙放入試題答題簿內。', '將補充答題紙放入{answer_book}內。'],
];

/**
 * Non-destructively upgrades v1–v7 saved scripts that still contain legacy hardcoded
 * "question paper" / "試卷" phrases to dynamic material-aware placeholders while preserving
 * all custom user cues and edits.
 */
function migrateV7ScriptToV8(rawScript: string): string {
  if (/\{(?:paper|papers|paper_and_answer|answer_book)\}/i.test(rawScript)) {
    return rawScript;
  }
  let next = rawScript;
  for (const [legacyPhrase, dynamicPhrase] of V8_SCRIPT_PHRASE_MIGRATIONS) {
    if (next.includes(legacyPhrase)) {
      next = next.split(legacyPhrase).join(dynamicPhrase);
    }
  }
  return next;
}

export function validateAndNormalizeBackup(raw: unknown): PersistedAppData {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Backup JSON must be an object.');
  }
  const obj = raw as Record<string, unknown>;
  const starter = createStarterAppData();
  const rawVersion = typeof obj.version === 'number' ? obj.version : 1;

  const rawMeta = (obj.configMeta && typeof obj.configMeta === 'object'
    ? obj.configMeta
    : {}) as Record<string, unknown>;

  const configMeta: ConfigMetadata = {
    schoolName:
      typeof rawMeta.schoolName === 'string' && rawMeta.schoolName.trim()
        ? rawMeta.schoolName.trim()
        : DEFAULT_CONFIG_META.schoolName,
    termName:
      typeof rawMeta.termName === 'string' && rawMeta.termName.trim()
        ? rawMeta.termName.trim()
        : DEFAULT_CONFIG_META.termName,
    updatedAt:
      typeof rawMeta.updatedAt === 'string' && rawMeta.updatedAt.trim()
        ? rawMeta.updatedAt
        : typeof obj.exportedAt === 'string' && obj.exportedAt.trim()
          ? obj.exportedAt
          : DEFAULT_CONFIG_META.updatedAt,
  };

  const normalizedExams: ExamItem[] = Array.isArray(obj.exams)
    ? obj.exams
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item, idx) => ({
          id:
            typeof item.id === 'string' && item.id.trim()
              ? item.id
              : `exam-imported-${Date.now()}-${idx}`,
          subject: typeof item.subject === 'string' ? item.subject.trim() : `Exam ${idx + 1}`,
          examType:
            typeof item.examType === 'string' && item.examType.trim()
              ? item.examType.trim()
              : 'English Written (Calculator)',
          duration:
            typeof item.duration === 'number' && Number.isFinite(item.duration) && item.duration > 0
              ? item.duration
              : 60,
          readingTime:
            typeof item.readingTime === 'number' &&
            Number.isFinite(item.readingTime) &&
            item.readingTime >= 0
              ? item.readingTime
              : 0,
          materials: typeof item.materials === 'string' ? item.materials : '',
          notes: typeof item.notes === 'string' ? item.notes : '',
          language: normalizeLanguageInput(
            typeof item.language === 'string' ? item.language : 'auto',
          ),
          voiceURI: typeof item.voiceURI === 'string' ? item.voiceURI : '',
          form: typeof item.form === 'string' ? item.form.trim() : '',
          examDate: typeof item.examDate === 'string' ? item.examDate.trim() : '',
          examDay: typeof item.examDay === 'string' ? item.examDay.trim() : '',
          scheduledStart:
            typeof item.scheduledStart === 'string' ? item.scheduledStart.trim() : '',
          scheduledEnd: typeof item.scheduledEnd === 'string' ? item.scheduledEnd.trim() : '',
          venue: typeof item.venue === 'string' ? item.venue.trim() : '',
        }))
    : starter.exams;

  // Migrate v1-v5 saved configs to v6: exclude Speaking & Oral exams (not timed by the Exam Timer)
  const v6Exams =
    rawVersion < 6
      ? normalizedExams.filter((e) => !isSpeakingExam(e))
      : normalizedExams;

  // Migrate v1-v6 saved configs to v7: apply updated official Dec 2026 venue assignments
  // for built-in WYHK papers whose venues were not manually customized
  const migratedExams =
    rawVersion < 7
      ? v6Exams.map((exam) => {
          const patch = V7_TIMETABLE_VENUE_MIGRATIONS[exam.id];
          if (patch && exam.venue.trim().toLowerCase() === patch.oldVenue.toLowerCase()) {
            return { ...exam, venue: patch.newVenue };
          }
          return exam;
        })
      : v6Exams;
  const exams = migratedExams.length > 0 ? migratedExams : starter.exams;

  const normalizedScripts: ScriptConfig[] = Array.isArray(obj.scripts)
    ? obj.scripts
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => {
          const langNorm = normalizeLanguageInput(
            typeof item.defaultLanguage === 'string' ? item.defaultLanguage : 'en',
          );
          const rawScript = typeof item.rawScript === 'string' ? item.rawScript : '';
          return {
            examType:
              typeof item.examType === 'string' && item.examType.trim()
                ? item.examType.trim()
                : 'English Written (Calculator)',
            defaultLanguage: langNorm === 'auto' ? 'en' : langNorm,
            preferredVoiceURI:
              typeof item.preferredVoiceURI === 'string' ? item.preferredVoiceURI : '',
            rawScript: rawVersion < 8 ? migrateV7ScriptToV8(rawScript) : rawScript,
          };
        })
        .filter((s) => s.examType.length > 0)
    : starter.scripts;
  const scripts = normalizedScripts;

  const rawVoice = (obj.voiceSettings && typeof obj.voiceSettings === 'object'
    ? obj.voiceSettings
    : {}) as Record<string, unknown>;
  const rawVoiceByLang = (rawVoice.voiceByLanguage && typeof rawVoice.voiceByLanguage === 'object'
    ? rawVoice.voiceByLanguage
    : {}) as Record<string, unknown>;

  const clamp = (val: unknown, min: number, max: number, fallback: number) =>
    typeof val === 'number' && Number.isFinite(val) ? Math.min(max, Math.max(min, val)) : fallback;

  const clampedRate = clamp(rawVoice.rate, 0.7, 1.3, DEFAULT_VOICE_SETTINGS.rate);
  // Migrate untouched v1-v3 default rate (0.95) to 1.00x (avoids Chromium/Edge Cantonese tail-clipping);
  // preserve custom rates and any explicit v4+ rate choice.
  const normalizedRate =
    rawVersion < 4 && Math.abs(clampedRate - 0.95) < 0.001
      ? DEFAULT_VOICE_SETTINGS.rate
      : clampedRate;

  const voiceSettings = {
    defaultVoiceURI:
      typeof rawVoice.defaultVoiceURI === 'string'
        ? rawVoice.defaultVoiceURI
        : DEFAULT_VOICE_SETTINGS.defaultVoiceURI,
    voiceByLanguage: {
      en: typeof rawVoiceByLang.en === 'string' ? rawVoiceByLang.en : '',
      'zh-HK': typeof rawVoiceByLang['zh-HK'] === 'string' ? rawVoiceByLang['zh-HK'] : '',
      'zh-CN': typeof rawVoiceByLang['zh-CN'] === 'string' ? rawVoiceByLang['zh-CN'] : '',
    },
    rate: normalizedRate,
    pitch: clamp(rawVoice.pitch, 0.5, 1.5, DEFAULT_VOICE_SETTINGS.pitch),
    volume: clamp(rawVoice.volume, 0, 1, DEFAULT_VOICE_SETTINGS.volume),
    chimeEnabled:
      typeof rawVoice.chimeEnabled === 'boolean'
        ? rawVoice.chimeEnabled
        : DEFAULT_VOICE_SETTINGS.chimeEnabled,
    chimeVolume: clamp(rawVoice.chimeVolume, 0, 1, DEFAULT_VOICE_SETTINGS.chimeVolume),
    chimeStyle:
      rawVoice.chimeStyle === 'gentle-bell' ||
      rawVoice.chimeStyle === 'soft-chime' ||
      rawVoice.chimeStyle === 'two-tone'
        ? rawVoice.chimeStyle
        : DEFAULT_VOICE_SETTINGS.chimeStyle,
    muted: typeof rawVoice.muted === 'boolean' ? rawVoice.muted : false,
    preferOfflineVoices:
      typeof rawVoice.preferOfflineVoices === 'boolean'
        ? rawVoice.preferOfflineVoices
        : DEFAULT_VOICE_SETTINGS.preferOfflineVoices,
  };

  const rawPref = (obj.preferences && typeof obj.preferences === 'object'
    ? obj.preferences
    : {}) as Record<string, unknown>;

  const preferences = {
    theme: rawPref.theme === 'light' ? ('light' as const) : ('dark' as const),
    clockFormat: rawPref.clockFormat === '24h' ? ('24h' as const) : ('12h' as const),
    // Migrate v1/v2 saved data (where invigilator notes defaulted on) to the new default-off setting; v3+ respects user choice
    showInvigilatorReminders:
      rawVersion >= 3 && typeof rawPref.showInvigilatorReminders === 'boolean'
        ? rawPref.showInvigilatorReminders
        : DEFAULT_PREFERENCES.showInvigilatorReminders,
    showAnnouncementCaptions:
      typeof rawPref.showAnnouncementCaptions === 'boolean'
        ? rawPref.showAnnouncementCaptions
        : DEFAULT_PREFERENCES.showAnnouncementCaptions,
    emergencyContact:
      typeof rawPref.emergencyContact === 'string'
        ? rawPref.emergencyContact
        : DEFAULT_PREFERENCES.emergencyContact,
  };

  const selectedExamId =
    typeof obj.selectedExamId === 'string' && exams.some((e) => e.id === obj.selectedExamId)
      ? obj.selectedExamId
      : exams[0]?.id ?? null;

  return {
    version: APP_DATA_VERSION,
    configMeta,
    exams,
    scripts: scripts.length > 0 ? scripts : starter.scripts,
    voiceSettings,
    preferences,
    selectedExamId,
  };
}

export function exportBackupJson(data: PersistedAppData): string {
  const stamped: PersistedAppData = {
    ...data,
    configMeta: {
      ...data.configMeta,
      updatedAt: new Date().toISOString(),
    },
  };
  return JSON.stringify(stamped, null, 2);
}

/**
 * Checks whether the app is currently running from the bundled single-file HTML build
 * (as opposed to Vite dev server with external `/src/main.tsx` script references).
 */
export function isRunningStandaloneBundle(): boolean {
  if (typeof document === 'undefined') return false;
  const scripts = Array.from(document.querySelectorAll('script[src]'));
  return !scripts.some((s) => (s.getAttribute('src') ?? '').includes('/src/main.tsx'));
}

/**
 * Packages the currently running single-file HTML app together with the teacher's latest
 * timetable, scripts, and settings embedded in `<script id="embedded-exam-config">`.
 * Strips common browser-extension DOM mutations before serializing.
 */
export function buildPreconfiguredOfflineHtml(data: PersistedAppData): string {
  const cloned = document.documentElement.cloneNode(true) as HTMLElement;
  const rootEl = cloned.querySelector('#root');
  if (rootEl) {
    rootEl.innerHTML = '';
  }

  // Strip common browser extension injections (Grammarly, Dark Reader, extension scripts/styles)
  const extensionSelectors = [
    'grammarly-desktop-integration',
    'grammarly-extension',
    '[data-grammarly-shadow-root]',
    'style.darkreader',
    'meta[name="darkreader"]',
    'script[src^="chrome-extension://"]',
    'script[src^="moz-extension://"]',
    'link[href^="chrome-extension://"]',
    'link[href^="moz-extension://"]',
  ];
  for (const selector of extensionSelectors) {
    for (const node of Array.from(cloned.querySelectorAll(selector))) {
      node.remove();
    }
  }
  cloned.removeAttribute('data-darkreader-mode');
  cloned.removeAttribute('data-darkreader-scheme');

  let configScript = cloned.querySelector('#embedded-exam-config');
  if (!configScript) {
    configScript = document.createElement('script');
    configScript.id = 'embedded-exam-config';
    configScript.setAttribute('type', 'application/json');
    const head = cloned.querySelector('head');
    if (head) head.appendChild(configScript);
  }

  const safeJson = exportBackupJson(data).replace(/<\/script/gi, '<\\/script');
  configScript.textContent = safeJson;

  return `<!doctype html>\n${cloned.outerHTML}`;
}
