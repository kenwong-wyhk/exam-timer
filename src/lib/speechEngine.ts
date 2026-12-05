import type {
  AnnouncementState,
  ChimeStyle,
  ExamItem,
  ResolvedLanguage,
  ScriptConfig,
  VoiceSettings,
} from '../types';
import { parseSpeechSegments, stripPauseTagsForDisplay } from './scriptParser';

export interface VoiceGroup {
  groupLabel: string;
  voices: SpeechSynthesisVoice[];
}

export interface QueuedAnnouncement {
  cueId: string;
  label: string;
  /** Prominent student-facing exam target badge when Dual Mode targets one board */
  targetSubject?: string | null;
  resolvedText: string;
  lang: ResolvedLanguage;
  voice: SpeechSynthesisVoice | null;
  fallbackVoice?: SpeechSynthesisVoice | null;
  settings: VoiceSettings;
  /** If true, replays even if this exact cueId is currently active */
  forceReplay?: boolean;
  /** If true (e.g. [END]), uses a crisp shorter chime so "Stop working" fires promptly */
  fastChime?: boolean;
  /** Post-speech banner linger in ms (default 4500ms) */
  lingerMs?: number;
  onComplete?: () => void;
  onError?: (errorMessage: string) => void;
}

export const INITIAL_ANNOUNCEMENT_STATE: AnnouncementState = {
  activeCueId: null,
  activeLabel: null,
  targetSubject: null,
  displayText: '',
  currentSegmentText: '',
  pauseRemainingSec: 0,
  pauseTotalSec: 0,
  queuedCueIds: [],
  isChimePlaying: false,
  isPaused: false,
  isLingering: false,
  lastError: null,
};

/**
 * Groups OS/browser SpeechSynthesisVoices cleanly by language for dropdown selectors.
 */
export function groupVoicesByLanguage(voices: SpeechSynthesisVoice[]): VoiceGroup[] {
  const buckets: Record<string, SpeechSynthesisVoice[]> = {
    'English': [],
    'Cantonese (zh-HK)': [],
    'Putonghua / Mandarin (zh-CN)': [],
    'Chinese — Taiwan (zh-TW)': [],
    'Other Languages': [],
  };

  for (const v of voices) {
    const lang = v.lang.toLowerCase();
    const name = v.name.toLowerCase();
    if (lang.startsWith('en')) {
      buckets['English'].push(v);
    } else if (
      lang.startsWith('zh-hk') ||
      lang.startsWith('yue') ||
      name.includes('cantonese') ||
      name.includes('hong kong') ||
      name.includes('hiugaai') ||
      name.includes('hiumaan') ||
      name.includes('wanlung') ||
      name.includes('sin-ji') ||
      name.includes('sinji')
    ) {
      buckets['Cantonese (zh-HK)'].push(v);
    } else if (
      lang.startsWith('zh-cn') ||
      lang.startsWith('zh-sg') ||
      lang === 'zh' ||
      name.includes('putonghua') ||
      name.includes('mandarin') ||
      name.includes('china')
    ) {
      buckets['Putonghua / Mandarin (zh-CN)'].push(v);
    } else if (lang.startsWith('zh-tw') || name.includes('taiwan')) {
      buckets['Chinese — Taiwan (zh-TW)'].push(v);
    } else {
      buckets['Other Languages'].push(v);
    }
  }

  return Object.entries(buckets)
    .filter(([, list]) => list.length > 0)
    .map(([groupLabel, list]) => ({
      groupLabel,
      voices: list.sort((a, b) => {
        // Show local offline OS voices first in each group
        if (a.localService !== b.localService) {
          return a.localService ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
      }),
    }));
}

function scoreVoiceForLanguage(
  voice: SpeechSynthesisVoice,
  target: ResolvedLanguage,
  preferOffline = true,
): number {
  const lang = voice.lang.toLowerCase().replace('_', '-');
  const name = voice.name.toLowerCase();
  const isNatural = name.includes('natural') || name.includes('neural') ? 3 : 0;
  const isCloud = !voice.localService || name.includes('online') || name.includes('google');
  // In exam halls (often offline/flaky Wi-Fi), prefer reliable local OS voices by default
  const serviceBonus = preferOffline
    ? voice.localService && !isCloud
      ? 15
      : 0
    : isCloud || isNatural > 0
      ? 5
      : 0;

  if (target === 'zh-HK') {
    if (lang === 'zh-hk' || lang.startsWith('yue')) return 100 + serviceBonus + isNatural;
    if (
      name.includes('cantonese') ||
      name.includes('hong kong') ||
      name.includes('hiugaai') ||
      name.includes('hiumaan') ||
      name.includes('wanlung') ||
      name.includes('sin-ji') ||
      name.includes('sinji')
    ) {
      return 95 + serviceBonus + isNatural;
    }
    if (lang.startsWith('zh-tw')) return 20;
    return 0;
  }

  if (target === 'zh-CN') {
    if (lang === 'zh-cn') return 100 + serviceBonus + isNatural;
    if (lang === 'zh-sg' || lang === 'zh') return 85 + serviceBonus + isNatural;
    if (name.includes('putonghua') || name.includes('mandarin') || name.includes('china')) {
      return 90 + serviceBonus + isNatural;
    }
    if (lang.startsWith('zh-tw')) return 30;
    return 0;
  }

  // English
  if (lang === 'en-gb' || lang === 'en-hk') return 100 + serviceBonus + isNatural;
  if (lang === 'en-us') return 95 + serviceBonus + isNatural;
  if (lang.startsWith('en')) return 85 + serviceBonus + isNatural;
  return 0;
}

/**
 * Finds the best offline local OS voice for a given language as an automatic fallback
 * if a selected cloud/online voice fails during an offline examination.
 */
export function findLocalFallbackVoice(
  voices: SpeechSynthesisVoice[],
  target: ResolvedLanguage,
  excludeVoiceURI?: string,
): SpeechSynthesisVoice | null {
  let best: SpeechSynthesisVoice | null = null;
  let bestScore = 0;
  for (const v of voices) {
    if (!v.localService) continue;
    if (excludeVoiceURI && v.voiceURI === excludeVoiceURI) continue;
    const score = scoreVoiceForLanguage(v, target, true);
    if (score >= 80 && score > bestScore) {
      bestScore = score;
      best = v;
    }
  }
  return best;
}

/**
 * Checks whether at least one matching OS/browser voice exists for a language.
 */
export function hasVoiceForLanguage(
  voices: SpeechSynthesisVoice[],
  target: ResolvedLanguage,
): { hasAny: boolean; hasLocal: boolean } {
  let hasAny = false;
  let hasLocal = false;
  for (const v of voices) {
    if (scoreVoiceForLanguage(v, target, true) >= 80) {
      hasAny = true;
      if (v.localService) hasLocal = true;
    }
  }
  return { hasAny, hasLocal };
}

/**
 * Selects the best available SpeechSynthesisVoice for a resolved language,
 * respecting explicit exam overrides, compatible script overrides, offline preference,
 * and per-language preferences.
 */
export function resolveVoiceForExam(params: {
  voices: SpeechSynthesisVoice[];
  resolvedLanguage: ResolvedLanguage;
  exam: ExamItem | null;
  script: ScriptConfig | null;
  voiceSettings: VoiceSettings;
}): {
  voice: SpeechSynthesisVoice | null;
  exactLanguageMatch: boolean;
  fallbackVoice: SpeechSynthesisVoice | null;
} {
  const { voices, resolvedLanguage, exam, script, voiceSettings } = params;
  const preferOffline = voiceSettings.preferOfflineVoices !== false;

  if (voices.length === 0) {
    return { voice: null, exactLanguageMatch: false, fallbackVoice: null };
  }

  const byUri = (uri: string | undefined) =>
    uri ? voices.find((v) => v.voiceURI === uri) ?? null : null;

  const withFallback = (voice: SpeechSynthesisVoice | null, exactLanguageMatch: boolean) => ({
    voice,
    exactLanguageMatch,
    fallbackVoice:
      voice && !voice.localService
        ? findLocalFallbackVoice(voices, resolvedLanguage, voice.voiceURI)
        : null,
  });

  // 1. Explicit per-exam voice override
  const examVoice = byUri(exam?.voiceURI);
  if (examVoice) {
    return withFallback(
      examVoice,
      scoreVoiceForLanguage(examVoice, resolvedLanguage, preferOffline) >= 80,
    );
  }

  // 2. Per-script voice override — ONLY if compatible with resolved language
  const scriptVoice = byUri(script?.preferredVoiceURI);
  if (scriptVoice && scoreVoiceForLanguage(scriptVoice, resolvedLanguage, preferOffline) >= 80) {
    return withFallback(scriptVoice, true);
  }

  // 3. Configured preferred voice for this language
  const langPrefVoice = byUri(voiceSettings.voiceByLanguage[resolvedLanguage]);
  if (langPrefVoice) {
    return withFallback(
      langPrefVoice,
      scoreVoiceForLanguage(langPrefVoice, resolvedLanguage, preferOffline) >= 80,
    );
  }

  // 4. Auto-match best OS/browser voice for target language (local OS voices preferred by default)
  let bestVoice: SpeechSynthesisVoice | null = null;
  let bestScore = 0;
  for (const v of voices) {
    const score = scoreVoiceForLanguage(v, resolvedLanguage, preferOffline);
    if (score > bestScore) {
      bestScore = score;
      bestVoice = v;
    }
  }
  if (bestVoice && bestScore >= 80) {
    return withFallback(bestVoice, true);
  }

  // 5. Global default voice fallback (only if explicitly chosen by user)
  const defaultVoice = byUri(voiceSettings.defaultVoiceURI);
  if (defaultVoice) {
    return withFallback(
      defaultVoice,
      scoreVoiceForLanguage(defaultVoice, resolvedLanguage, preferOffline) >= 80,
    );
  }

  return {
    voice: null,
    exactLanguageMatch: false,
    fallbackVoice: null,
  };
}

/**
 * Splits a single unusually long sentence into balanced natural clauses when it exceeds `maxLen`.
 */
function splitOversizedSentence(
  sentence: string,
  maxLen: number,
  lang: ResolvedLanguage,
): string[] {
  const result: string[] = [];
  let remaining = sentence.trim();

  while (remaining.length > maxLen) {
    const numParts = Math.ceil(remaining.length / maxLen);
    const idealLen = Math.ceil(remaining.length / numParts);

    const findBestBreak = (regex: RegExp): number => {
      let bestIdx = -1;
      let bestDist = Infinity;
      regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(remaining)) !== null) {
        const endIdx = m.index + m[0].length;
        if (endIdx <= 4 || endIdx > maxLen) continue;
        const dist = Math.abs(endIdx - idealLen);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = endIdx;
        }
      }
      return bestIdx;
    };

    // 1. Major clause punctuation (comma / semicolon)
    let breakAt = findBestBreak(/[,，;；]/g);
    // 2. Secondary punctuation (colon / Chinese enumeration comma)
    if (breakAt === -1) {
      breakAt = findBestBreak(/[:：、]/g);
    }
    // 3. Word boundary space (English)
    if (breakAt === -1 && lang === 'en') {
      const spaceIdx = remaining.lastIndexOf(' ', maxLen);
      if (spaceIdx > 4) breakAt = spaceIdx + 1;
    }
    // 4. Last-resort slice
    if (breakAt === -1) {
      breakAt = maxLen;
    }

    const head = remaining.slice(0, breakAt).trim();
    if (head) result.push(head);
    remaining = remaining.slice(breakAt).trim();
  }

  if (remaining) result.push(remaining);
  return result;
}

const ABBREV_DOT_PLACEHOLDER = '\uE000';
const ABBREV_REGEX =
  /\b(etc|Chin|Eng|Maths|Math|Mr|Mrs|Ms|Dr|No|Rm|St|Fig|Vol|e\.g|i\.e|a\.m|p\.m)\.(?=\s*[,;:\u4e00-\u9fff0-9a-zA-Z(])/gi;

/**
 * Splits text into natural, complete-sentence speech chunks while protecting abbreviations
 * (`etc.`, `Chin.`, `Eng.`, `Maths.`, `Mr.`, `e.g.`) from triggering mid-sentence splits.
 */
export function splitTextIntoSpeechChunks(
  text: string,
  lang: ResolvedLanguage,
  isLocalVoice = false,
): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];

  const maxLen = isLocalVoice
    ? lang === 'en'
      ? 360
      : 140
    : lang === 'en'
      ? 200
      : 55;

  // For Chinese (Cantonese / Putonghua), always speak one complete sentence per utterance
  // instead of packing multiple sentences together. Cloud/neural voices (e.g. Google Cantonese,
  // Edge HiuGaai/WanLung) and Windows TTS frequently clip the trailing 3-5 characters when
  // multiple Chinese sentences are combined in a single utterance.
  const keepEachSentenceSeparate = lang !== 'en';

  if (!keepEachSentenceSeparate && normalized.length <= maxLen) return [normalized];

  // Protect abbreviation periods before sentence splitting
  const protectedText = normalized
    .replace(/\b(e\.g\.|i\.e\.|a\.m\.|p\.m\.)/gi, (m) =>
      m.replace(/\./g, ABBREV_DOT_PLACEHOLDER),
    )
    .replace(ABBREV_REGEX, (_match, word: string) => `${word}${ABBREV_DOT_PLACEHOLDER}`);

  // Split ONLY on true sentence terminators (followed by whitespace, CJK, or end-of-string)
  const rawParts = protectedText
    .split(/(?<=[.!?。！？])\s*/)
    .map((s) => s.replaceAll(ABBREV_DOT_PLACEHOLDER, '.').trim())
    .filter(Boolean);

  // Merge any orphaned leading punctuation fragment back into previous sentence
  const sentenceParts: string[] = [];
  for (const part of rawParts) {
    if (/^[,;:.，；：]/.test(part) && sentenceParts.length > 0) {
      sentenceParts[sentenceParts.length - 1] += part;
    } else {
      sentenceParts.push(part);
    }
  }

  const chunks: string[] = [];
  const joinLen = lang === 'en' ? 1 : 0;

  for (const sentence of sentenceParts) {
    if (sentence.length <= maxLen) {
      const last = chunks[chunks.length - 1];
      if (!keepEachSentenceSeparate && last && last.length + joinLen + sentence.length <= maxLen) {
        chunks[chunks.length - 1] = lang === 'en' ? `${last} ${sentence}` : `${last}${sentence}`;
      } else {
        chunks.push(sentence);
      }
    } else {
      chunks.push(...splitOversizedSentence(sentence, maxLen, lang));
    }
  }

  return chunks;
}

/**
 * Synthesizes a clean, gentle exam-hall pre-announcement chime using Web Audio API.
 * Requires no external audio files and works 100% offline.
 */
class ChimeSynthesizer {
  private ctx: AudioContext | null = null;

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioCtx();
    }
    return this.ctx;
  }

  public unlock(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    try {
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // Ignore unlock error in restricted environments
    }
  }

  public async play(style: ChimeStyle, volume: number, fast = false): Promise<void> {
    const ctx = this.getContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return;
      }
    }

    const gainLevel = Math.max(0.02, Math.min(1, volume)) * 0.35;
    const now = ctx.currentTime + 0.02;

    const playTone = (
      freq: number,
      startOffset: number,
      duration: number,
      peakGain: number,
      type: OscillatorType = 'sine',
    ) => {
      const osc = ctx.createOscillator();
      const harmonic = ctx.createOscillator();
      const gain = ctx.createGain();
      const harmonicGain = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);

      harmonic.type = 'sine';
      harmonic.frequency.setValueAtTime(freq * 2, now + startOffset);
      harmonicGain.gain.setValueAtTime(0.18, now + startOffset);

      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);

      osc.connect(gain);
      harmonic.connect(harmonicGain);
      harmonicGain.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + startOffset);
      harmonic.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.05);
      harmonic.stop(now + startOffset + duration + 0.05);
    };

    let totalDurationMs = 1100;
    if (fast) {
      // Crisp, prompt single bell for [END] so "Time is up. Stop working." fires immediately
      playTone(783.99, 0, 0.55, gainLevel * 1.05, 'triangle');
      totalDurationMs = 450;
    } else if (style === 'two-tone') {
      playTone(659.25, 0, 0.65, gainLevel);
      playTone(523.25, 0.32, 0.85, gainLevel * 0.95);
      totalDurationMs = 1150;
    } else if (style === 'gentle-bell') {
      playTone(783.99, 0, 1.1, gainLevel, 'triangle');
      totalDurationMs = 1100;
    } else {
      playTone(523.25, 0, 0.45, gainLevel * 0.85);
      playTone(659.25, 0.22, 0.5, gainLevel * 0.9);
      playTone(783.99, 0.44, 0.75, gainLevel);
      totalDurationMs = 1200;
    }

    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, totalDurationMs);
    });
  }
}

type SpeakResult = 'ok' | 'error' | 'timeout' | 'aborted';

/**
 * Manages FIFO announcement playback with Web Audio chimes, offline-first Web Speech API chunking,
 * automatic local fallback, pause/resume/skip-current controls, post-speech linger, and loud error reporting.
 */
export class AnnouncementController {
  private chime = new ChimeSynthesizer();
  private queue: QueuedAnnouncement[] = [];
  private isProcessing = false;
  private runToken = 0;
  private itemToken = 0;
  private state: AnnouncementState = { ...INITIAL_ANNOUNCEMENT_STATE };
  private listeners = new Set<(state: AnnouncementState) => void>();
  private skipPauseResolver: (() => void) | null = null;
  private lingerTimerId: number | null = null;
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private retainedUtterances = new Set<SpeechSynthesisUtterance>();
  private activeAbortFinish: (() => void) | null = null;
  private isUserPaused = false;
  private resumeWaiters: Array<() => void> = [];

  public subscribe(listener: (state: AnnouncementState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getState(): AnnouncementState {
    return this.state;
  }

  private emit(partial: Partial<AnnouncementState>): void {
    this.state = {
      ...this.state,
      ...partial,
      queuedCueIds: this.queue.map((item) => item.cueId),
    };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private clearLingerTimer(): void {
    if (this.lingerTimerId !== null) {
      window.clearTimeout(this.lingerTimerId);
      this.lingerTimerId = null;
    }
  }

  private releasePauseWaiters(): void {
    const list = this.resumeWaiters.splice(0);
    for (const fn of list) fn();
  }

  public unlockAudio(): void {
    this.chime.unlock();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.getVoices();
        if (window.speechSynthesis.paused && !this.isUserPaused) {
          window.speechSynthesis.resume();
        }
      } catch {
        // Ignore browser-specific quirks
      }
    }
  }

  public dismissError(): void {
    if (this.state.lastError !== null) {
      this.emit({ lastError: null });
    }
  }

  public enqueue(item: QueuedAnnouncement): void {
    this.clearLingerTimer();

    // If the banner was merely lingering after completion, allow re-enqueuing cleanly
    const isActivelySpeakingSame =
      this.state.activeCueId === item.cueId && !this.state.isLingering;

    if (isActivelySpeakingSame) {
      if (!item.forceReplay) return;
      // Replay requested (e.g. invigilator clicked Speak Now again after turning on PA)
      this.queue.unshift(item);
      this.stopCurrent();
      return;
    }

    if (this.queue.some((q) => q.cueId === item.cueId)) {
      return;
    }

    this.queue.push(item);
    this.emit({ isLingering: false });
    if (!this.isProcessing) {
      void this.processQueue();
    }
  }

  public skipCurrentPause(): void {
    if (this.skipPauseResolver) {
      const fn = this.skipPauseResolver;
      this.skipPauseResolver = null;
      fn();
    }
  }

  public pauseSpeech(): void {
    if (!this.isProcessing || this.isUserPaused) return;
    this.isUserPaused = true;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        if (window.speechSynthesis.speaking) {
          window.speechSynthesis.pause();
        }
      } catch {
        // Ignore
      }
    }
    this.emit({ isPaused: true });
  }

  public resumeSpeech(): void {
    if (!this.isUserPaused) return;
    this.isUserPaused = false;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
      } catch {
        // Ignore
      }
    }
    this.emit({ isPaused: false });
    this.releasePauseWaiters();
  }

  /**
   * Stops ONLY the currently speaking announcement while keeping queued announcements (e.g. Board 2).
   */
  public stopCurrent(): void {
    this.clearLingerTimer();
    this.itemToken++;
    this.isUserPaused = false;
    this.releasePauseWaiters();
    this.activeUtterance = null;
    if (this.activeAbortFinish) {
      const abortFn = this.activeAbortFinish;
      this.activeAbortFinish = null;
      abortFn();
    }
    if (this.skipPauseResolver) {
      const fn = this.skipPauseResolver;
      this.skipPauseResolver = null;
      fn();
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    if (!this.isProcessing && this.queue.length > 0) {
      void this.processQueue();
    } else if (!this.isProcessing) {
      this.emit({
        activeCueId: null,
        activeLabel: null,
        targetSubject: null,
        displayText: '',
        currentSegmentText: '',
        pauseRemainingSec: 0,
        pauseTotalSec: 0,
        isChimePlaying: false,
        isPaused: false,
        isLingering: false,
      });
    }
  }

  public stopAll(): void {
    this.clearLingerTimer();
    this.runToken++;
    this.itemToken++;
    this.queue = [];
    this.isProcessing = false;
    this.isUserPaused = false;
    this.releasePauseWaiters();
    this.activeUtterance = null;
    if (this.activeAbortFinish) {
      const abortFn = this.activeAbortFinish;
      this.activeAbortFinish = null;
      abortFn();
    }
    if (this.skipPauseResolver) {
      const fn = this.skipPauseResolver;
      this.skipPauseResolver = null;
      fn();
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    this.emit({
      activeCueId: null,
      activeLabel: null,
      targetSubject: null,
      displayText: '',
      currentSegmentText: '',
      pauseRemainingSec: 0,
      pauseTotalSec: 0,
      isChimePlaying: false,
      isPaused: false,
      isLingering: false,
    });
  }

  private async waitWhileUserPaused(runTok: number, itemTok: number): Promise<void> {
    while (this.isUserPaused && runTok === this.runToken && itemTok === this.itemToken) {
      await new Promise<void>((resolve) => {
        this.resumeWaiters.push(resolve);
      });
    }
  }

  private async processQueue(): Promise<void> {
    if (this.isProcessing) return;
    this.isProcessing = true;
    const runTok = this.runToken;
    let lastFinishedItem: QueuedAnnouncement | null = null;
    let lastShownText = '';

    while (this.queue.length > 0 && runTok === this.runToken) {
      this.clearLingerTimer();
      const next = this.queue.shift()!;
      const itemTok = ++this.itemToken;
      const cleanDisplay = stripPauseTagsForDisplay(next.resolvedText);
      const segments = parseSpeechSegments(next.resolvedText);

      // Silent / Muted Mode: skip chime & voice synthesis, show clean visual caption briefly
      if (next.settings.muted) {
        lastFinishedItem = next;
        lastShownText = cleanDisplay;
        this.emit({
          activeCueId: next.cueId,
          activeLabel: next.label,
          targetSubject: next.targetSubject ?? null,
          displayText: cleanDisplay,
          currentSegmentText: cleanDisplay,
          pauseRemainingSec: 0,
          pauseTotalSec: 0,
          isChimePlaying: false,
          isPaused: false,
          isLingering: true,
        });
        next.onComplete?.();
        if (this.queue.length > 0) {
          await new Promise<void>((resolve) => window.setTimeout(resolve, 2500));
        }
        continue;
      }

      this.emit({
        activeCueId: next.cueId,
        activeLabel: next.label,
        targetSubject: next.targetSubject ?? null,
        displayText: cleanDisplay,
        currentSegmentText: '',
        pauseRemainingSec: 0,
        pauseTotalSec: 0,
        isChimePlaying: next.settings.chimeEnabled,
        isPaused: false,
        isLingering: false,
      });

      // 1. Optional Web Audio pre-announcement chime
      if (next.settings.chimeEnabled) {
        await this.chime.play(
          next.settings.chimeStyle,
          next.settings.chimeVolume,
          Boolean(next.fastChime),
        );
        if (runTok !== this.runToken) return;
        if (itemTok !== this.itemToken) continue;
        this.emit({ isChimePlaying: false });
      } else {
        await new Promise<void>((resolve) => window.setTimeout(resolve, 40));
        if (runTok !== this.runToken) return;
        if (itemTok !== this.itemToken) continue;
      }

      // 2. Walk through speak & pause segments in order
      let currentVoice = next.voice;
      let hadError = false;
      let errorDetail = '';

      for (const segment of segments) {
        if (runTok !== this.runToken) return;
        if (itemTok !== this.itemToken) break;

        await this.waitWhileUserPaused(runTok, itemTok);
        if (runTok !== this.runToken) return;
        if (itemTok !== this.itemToken) break;

        if (segment.type === 'pause') {
          await this.runPause(segment.seconds, runTok, itemTok);
        } else {
          const isLocalVoice = Boolean(currentVoice?.localService);
          const chunks = splitTextIntoSpeechChunks(segment.text, next.lang, isLocalVoice);
          for (let i = 0; i < chunks.length; i++) {
            const chunk = chunks[i];
            if (runTok !== this.runToken) return;
            if (itemTok !== this.itemToken) break;

            await this.waitWhileUserPaused(runTok, itemTok);
            if (runTok !== this.runToken) return;
            if (itemTok !== this.itemToken) break;

            lastShownText = chunk;
            this.emit({
              currentSegmentText: chunk,
              pauseRemainingSec: 0,
              pauseTotalSec: 0,
            });

            let result = await this.speakChunk(chunk, next, currentVoice, runTok, itemTok);
            if (runTok !== this.runToken) return;
            if (itemTok !== this.itemToken) break;

            // Automatic fallback from cloud voice to local OS voice if cloud TTS fails offline
            if (
              (result === 'error' || result === 'timeout') &&
              next.fallbackVoice &&
              currentVoice?.voiceURI !== next.fallbackVoice.voiceURI
            ) {
              currentVoice = next.fallbackVoice;
              result = await this.speakChunk(chunk, next, currentVoice, runTok, itemTok);
              if (runTok !== this.runToken) return;
              if (itemTok !== this.itemToken) break;
            }

            if (result === 'error' || result === 'timeout') {
              hadError = true;
              errorDetail =
                result === 'timeout'
                  ? `Voice audio timed out on "${next.label}" — please read aloud manually.`
                  : `Voice audio failed on "${next.label}" — please check speakers or read aloud manually.`;
              break;
            }

            if (i < chunks.length - 1) {
              await this.waitForSpeechIdle(runTok, itemTok);
            }
          }
          if (hadError) break;
        }
      }

      if (runTok !== this.runToken) return;
      if (itemTok !== this.itemToken) continue;

      if (hadError) {
        this.emit({ lastError: errorDetail });
        next.onError?.(errorDetail);
      } else {
        lastFinishedItem = next;
        next.onComplete?.();
      }
    }

    if (runTok === this.runToken) {
      this.isProcessing = false;
      this.isUserPaused = false;
      this.activeUtterance = null;

      const lingerMs = lastFinishedItem?.lingerMs ?? 4500;
      if (lastFinishedItem && lingerMs > 0 && lastShownText) {
        // Keep final caption visible briefly so candidates looking up can read short alerts
        this.emit({
          currentSegmentText: lastShownText,
          pauseRemainingSec: 0,
          pauseTotalSec: 0,
          isChimePlaying: false,
          isPaused: false,
          isLingering: true,
        });
        this.lingerTimerId = window.setTimeout(() => {
          this.lingerTimerId = null;
          if (runTok === this.runToken && !this.isProcessing) {
            this.emit({
              activeCueId: null,
              activeLabel: null,
              targetSubject: null,
              displayText: '',
              currentSegmentText: '',
              pauseRemainingSec: 0,
              pauseTotalSec: 0,
              isChimePlaying: false,
              isPaused: false,
              isLingering: false,
            });
          }
        }, lingerMs);
      } else {
        this.emit({
          activeCueId: null,
          activeLabel: null,
          targetSubject: null,
          displayText: '',
          currentSegmentText: '',
          pauseRemainingSec: 0,
          pauseTotalSec: 0,
          isChimePlaying: false,
          isPaused: false,
          isLingering: false,
        });
      }
    }
  }

  private async waitForSpeechIdle(runTok: number, itemTok: number): Promise<void> {
    const start = Date.now();
    await new Promise<void>((resolve) => window.setTimeout(resolve, 25));
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    while (runTok === this.runToken && itemTok === this.itemToken && Date.now() - start < 250) {
      if (!window.speechSynthesis.speaking && !window.speechSynthesis.pending) {
        return;
      }
      await new Promise<void>((resolve) => window.setTimeout(resolve, 25));
    }
  }

  private async runPause(seconds: number, runTok: number, itemTok: number): Promise<void> {
    let remainingMs = Math.round(seconds * 1000);
    let lastTickMs = Date.now();
    let lastEmittedWholeSec = Math.ceil(remainingMs / 1000);

    this.emit({
      pauseTotalSec: seconds,
      pauseRemainingSec: lastEmittedWholeSec,
    });

    await new Promise<void>((resolve) => {
      let finished = false;
      let timerId: number | null = null;

      const done = () => {
        if (finished) return;
        finished = true;
        if (timerId !== null) window.clearInterval(timerId);
        if (this.skipPauseResolver === done) {
          this.skipPauseResolver = null;
        }
        resolve();
      };

      this.skipPauseResolver = done;

      timerId = window.setInterval(() => {
        if (runTok !== this.runToken || itemTok !== this.itemToken) {
          done();
          return;
        }
        const now = Date.now();
        if (!this.isUserPaused) {
          remainingMs = Math.max(0, remainingMs - (now - lastTickMs));
        }
        lastTickMs = now;

        // Emit only when whole second changes (1x/sec instead of 10x/sec localStorage thrashing)
        const wholeSec = Math.ceil(remainingMs / 1000);
        if (wholeSec !== lastEmittedWholeSec) {
          lastEmittedWholeSec = wholeSec;
          this.emit({ pauseRemainingSec: wholeSec });
        }

        if (remainingMs <= 0) {
          done();
        }
      }, 200);
    });

    if (runTok === this.runToken && itemTok === this.itemToken) {
      this.emit({ pauseRemainingSec: 0, pauseTotalSec: 0 });
    }
  }

  private async speakChunk(
    chunk: string,
    item: QueuedAnnouncement,
    voice: SpeechSynthesisVoice | null,
    runTok: number,
    itemTok: number,
  ): Promise<SpeakResult> {
    if (
      typeof window === 'undefined' ||
      !('speechSynthesis' in window) ||
      typeof SpeechSynthesisUtterance === 'undefined'
    ) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 1200));
      return 'ok';
    }

    return new Promise<SpeakResult>((resolve) => {
      let settled = false;
      let drainTimer: number | null = null;
      const isCloudVoice = !voice?.localService;

      const utterance = new SpeechSynthesisUtterance(chunk);
      utterance.lang = voice?.lang || (item.lang === 'en' ? 'en-GB' : item.lang);
      if (voice) {
        utterance.voice = voice;
      }
      utterance.rate = item.settings.rate;
      utterance.pitch = item.settings.pitch;
      utterance.volume = item.settings.volume;

      const finish = (res: SpeakResult) => {
        if (settled) return;
        settled = true;
        if (drainTimer !== null) {
          window.clearTimeout(drainTimer);
          drainTimer = null;
        }
        window.clearTimeout(watchdog);
        if (this.activeAbortFinish === abortThisChunk) {
          this.activeAbortFinish = null;
        }
        // Keep utterance referenced briefly after onend so Chromium GC cannot tear down
        // trailing audio frames still draining to Windows/macOS speakers.
        this.retainedUtterances.add(utterance);
        window.setTimeout(() => {
          this.retainedUtterances.delete(utterance);
        }, 1500);
        if (this.activeUtterance === utterance) {
          this.activeUtterance = null;
        }
        resolve(res);
      };

      const abortThisChunk = () => finish('aborted');
      this.activeAbortFinish = abortThisChunk;

      utterance.onend = () => {
        if (runTok !== this.runToken || itemTok !== this.itemToken) {
          finish('aborted');
          return;
        }
        // Cloud / neural voices (e.g. Edge Online Natural, Google Cantonese) may fire `onend`
        // slightly before audio buffers finish draining the final syllables.
        const drainStart = Date.now();
        const settleMs = isCloudVoice ? 150 : 60;
        const checkDrain = () => {
          if (settled) return;
          if (runTok !== this.runToken || itemTok !== this.itemToken) {
            finish('aborted');
            return;
          }
          const stillSpeaking =
            typeof window !== 'undefined' &&
            'speechSynthesis' in window &&
            window.speechSynthesis.speaking;
          if (stillSpeaking && Date.now() - drainStart < 600) {
            drainTimer = window.setTimeout(checkDrain, 40);
            return;
          }
          finish('ok');
        };
        drainTimer = window.setTimeout(checkDrain, settleMs);
      };
      utterance.onerror = (ev: SpeechSynthesisErrorEvent) => {
        if (runTok !== this.runToken || itemTok !== this.itemToken) {
          finish('aborted');
          return;
        }
        const errCode = ev?.error;
        if (errCode === 'canceled' || errCode === 'interrupted') {
          finish('aborted');
          return;
        }
        finish('error');
      };

      const msPerChar = item.lang === 'en' ? 180 : 750;
      const estimatedMs = Math.max(
        15_000,
        Math.min(90_000, (chunk.length * msPerChar) / Math.max(0.5, item.settings.rate)),
      );
      const watchdog = window.setTimeout(() => {
        if (this.isUserPaused) {
          // Do not fail watchdog while invigilator intentionally paused speech
          return;
        }
        if (runTok === this.runToken && itemTok === this.itemToken) {
          try {
            window.speechSynthesis.cancel();
          } catch {
            // Ignore
          }
          finish('timeout');
        } else {
          finish('aborted');
        }
      }, estimatedMs);

      this.activeUtterance = utterance;
      try {
        if (window.speechSynthesis.paused && !this.isUserPaused) {
          window.speechSynthesis.resume();
        }
        window.speechSynthesis.speak(utterance);
      } catch {
        finish('error');
      }
    });
  }
}

export const announcementController = new AnnouncementController();
