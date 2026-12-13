import type { ExamItem, ExamLanguage, ResolvedLanguage, ScriptConfig } from '../types';

const PUTONGHUA_PATTERNS = [
  /putonghua/i,
  /mandarin/i,
  /\bpth\b/i,
  /普通話/,
  /普通话/,
];

const CHINESE_CHAR_PATTERN = /[\u4e00-\u9fff]/;

/**
 * Checks whether an exam subject or exam type indicates a Putonghua exam/test.
 */
export function isPutonghuaExamText(subject: string, examType: string): boolean {
  const combined = `${subject} ${examType}`;
  return PUTONGHUA_PATTERNS.some((pattern) => pattern.test(combined));
}

/**
 * Resolves the spoken announcement language for a given exam & script.
 *
 * Rules:
 * 1. Explicit exam language setting ('en' | 'zh-HK' | 'zh-CN') always wins.
 * 2. When exam language is 'auto':
 *    - If subject or examType clearly indicates Putonghua (e.g. "Putonghua", "普通話", "PTH"),
 *      use Putonghua ('zh-CN').
 *    - Otherwise, if the script explicitly defaults to 'zh-HK' or 'en', use that
 *      (Putonghua is only selected when explicitly set or detected as a Putonghua exam).
 *    - Fallback to Cantonese ('zh-HK') if script contains Chinese characters, else English ('en').
 */
export function resolveExamLanguage(
  exam: Pick<ExamItem, 'subject' | 'examType' | 'language'> | null | undefined,
  script: Pick<ScriptConfig, 'defaultLanguage' | 'rawScript'> | null | undefined,
): ResolvedLanguage {
  if (exam && exam.language && exam.language !== 'auto') {
    return exam.language;
  }

  if (exam && isPutonghuaExamText(exam.subject, exam.examType)) {
    return 'zh-CN';
  }

  if (script) {
    if (script.defaultLanguage === 'zh-CN') {
      return exam && !isPutonghuaExamText(exam.subject, exam.examType) ? 'zh-HK' : 'zh-CN';
    }
    return script.defaultLanguage;
  }

  if (exam && CHINESE_CHAR_PATTERN.test(exam.subject)) {
    return 'zh-HK';
  }

  return 'en';
}

export function getLanguageDisplayName(lang: ExamLanguage): string {
  switch (lang) {
    case 'auto':
      return 'Auto (Exam / Script)';
    case 'en':
      return 'English';
    case 'zh-HK':
      return 'Cantonese (zh-HK)';
    case 'zh-CN':
      return 'Putonghua (zh-CN)';
  }
}

export function normalizeLanguageInput(raw: string | undefined): ExamLanguage {
  const value = (raw ?? '').trim().toLowerCase();
  if (!value || value === 'auto') return 'auto';
  if (value === 'en' || value.startsWith('en-') || value.includes('english')) return 'en';
  if (
    value === 'zh-cn' ||
    value === 'zh_cn' ||
    value === 'pth' ||
    value.includes('putonghua') ||
    value.includes('mandarin') ||
    value.includes('普通話') ||
    value.includes('普通话')
  ) {
    return 'zh-CN';
  }
  if (
    value === 'zh-hk' ||
    value === 'zh_hk' ||
    value === 'zh' ||
    value === 'yue' ||
    value.includes('cantonese') ||
    value.includes('廣東話') ||
    value.includes('粵語') ||
    value.includes('中文') ||
    value.includes('chinese')
  ) {
    return 'zh-HK';
  }
  return 'auto';
}

const WYHK_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * Formats an ISO date ("2026-12-03") per WYHK Style Guide Section 6.1:
 * e.g., "3 Dec 2026" (or "3 Dec" when omitYear = true).
 */
export function formatWyhkDate(isoDate: string, omitYear = false): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return isoDate;
  const year = m[1];
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  const monthName = WYHK_MONTHS[monthIdx];
  if (!monthName) return isoDate;
  return omitYear ? `${day} ${monthName}` : `${day} ${monthName} ${year}`;
}

/**
 * Parses a "HH:MM" schedule string onto the local calendar day of `refMs`.
 */
export function parseScheduleTimeToTodayMs(hhmm: string | undefined, refMs: number): number | null {
  if (!hhmm) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  const d = new Date(refMs);
  d.setHours(h, min, 0, 0);
  return d.getTime();
}

/**
 * Shifts a "HH:MM" time string by `deltaMinutes`, returning normalized "HH:MM" or null if invalid.
 */
export function addMinutesToScheduleTime(hhmm: string | undefined, deltaMinutes: number): string | null {
  if (!hhmm || !Number.isFinite(deltaMinutes)) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  const total = ((h * 60 + min + Math.round(deltaMinutes)) % 1440 + 1440) % 1440;
  const outH = Math.floor(total / 60);
  const outM = total % 60;
  return `${String(outH).padStart(2, '0')}:${String(outM).padStart(2, '0')}`;
}

/**
 * Formats a "HH:MM" schedule time string according to clockFormat (WYHK Section 6.1: "8:15 am").
 */
export function formatScheduleTime(hhmm: string, clockFormat: '24h' | '12h'): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return hhmm;
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (clockFormat === '12h') {
    const period = hours >= 12 ? 'pm' : 'am';
    const h12 = hours % 12 === 0 ? 12 : hours % 12;
    return `${h12}:${pad(minutes)} ${period}`;
  }
  return `${pad(hours)}:${pad(minutes)}`;
}

/**
 * Formats a timestamp for display on screen (WYHK Section 6.1 default: "8:15 am" / "8:15:00 am").
 */
export function formatClockTime(
  ms: number,
  clockFormat: '24h' | '12h',
  includeSeconds = false,
): string {
  const d = new Date(ms);
  const hours = d.getHours();
  const minutes = d.getMinutes();
  const seconds = d.getSeconds();
  const pad = (n: number) => String(n).padStart(2, '0');

  if (clockFormat === '12h') {
    const period = hours >= 12 ? 'pm' : 'am';
    const h12 = hours % 12 === 0 ? 12 : hours % 12;
    return includeSeconds
      ? `${h12}:${pad(minutes)}:${pad(seconds)} ${period}`
      : `${h12}:${pad(minutes)} ${period}`;
  }

  return includeSeconds
    ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(hours)}:${pad(minutes)}`;
}

/**
 * Formats a timestamp specifically for natural TTS reading in English, Cantonese, or Putonghua.
 * - zh-HK / zh-CN (12h): 凌晨12時36分, 上午8時零5分, 中午12時45分, 下午2時正
 * - zh-HK / zh-CN (24h): 8時15分, 8時零5分, 12時正
 * - en (12h WYHK §6.1): "8:15 am"
 * - en (24h): "08:15"
 */
export function formatSpokenTime(
  ms: number,
  lang: ResolvedLanguage,
  clockFormat: '24h' | '12h',
): string {
  const d = new Date(ms);
  const hours = d.getHours();
  const minutes = d.getMinutes();

  if (lang === 'zh-HK' || lang === 'zh-CN') {
    const minPart =
      minutes === 0
        ? '正'
        : minutes < 10
          ? `零${minutes}分`
          : `${minutes}分`;

    if (clockFormat === '12h') {
      const period =
        hours === 0
          ? '凌晨'
          : hours < 12
            ? '上午'
            : hours === 12
              ? '中午'
              : '下午';
      const h12 = hours % 12 === 0 ? 12 : hours % 12;
      return `${period}${h12}時${minPart}`;
    }
    return `${hours}時${minPart}`;
  }

  const pad = (n: number) => String(n).padStart(2, '0');
  if (clockFormat === '12h') {
    const period = hours >= 12 ? 'pm' : 'am';
    const h12 = hours % 12 === 0 ? 12 : hours % 12;
    return `${h12}:${pad(minutes)} ${period}`;
  }
  return `${pad(hours)}:${pad(minutes)}`;
}

/**
 * Formats a remaining duration in milliseconds as H:MM:SS (if >= 1 hour) or MM:SS.
 * Uses ceiling to avoid displaying 00:00 while fractional seconds remain.
 */
export function formatCountdown(ms: number): string {
  const clampedMs = Math.max(0, ms);
  const totalSeconds = Math.ceil(clampedMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');

  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

/**
 * Expands WYHK form code ("F1".."F6") to "Form 1".."Form 6" and trims redundant
 * leading form prefix from subject name for clean blackboard presentation.
 */
export function formatExamBoardLabels(exam: Pick<ExamItem, 'form' | 'subject'>): {
  formLabel: string;
  subjectLabel: string;
} {
  const rawForm = (exam.form || '').trim();
  const formMatch = /^F(\d+)$/i.exec(rawForm);
  const formLabel = formMatch ? `Form ${formMatch[1]}` : rawForm;

  let subjectLabel = exam.subject.trim();
  if (rawForm) {
    const prefixRegex = new RegExp(`^${rawForm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+`, 'i');
    subjectLabel = subjectLabel.replace(prefixRegex, '').trim() || subjectLabel;
  }

  return { formLabel, subjectLabel };
}

const ZH_FORM_NUMERALS: Record<string, string> = {
  '1': '中一',
  '2': '中二',
  '3': '中三',
  '4': '中四',
  '5': '中五',
  '6': '中六',
};

/**
 * Produces a natural TTS-friendly spoken exam name so Cantonese/Putonghua voices do not mangle
 * English timetable abbreviations (e.g., "F5 NCS Chin. 1 (Reading)" -> "中五非華語中文卷一").
 */
export function formatSpokenSubjectName(
  exam: Pick<ExamItem, 'form' | 'subject'>,
  lang: ResolvedLanguage,
): string {
  const { formLabel, subjectLabel } = formatExamBoardLabels(exam);

  if (lang === 'zh-HK' || lang === 'zh-CN') {
    const formMatch = /^F(\d+)$/i.exec((exam.form || '').trim());
    const zhForm = formMatch ? (ZH_FORM_NUMERALS[formMatch[1]] ?? exam.form) : exam.form;
    let s = subjectLabel;

    if (!CHINESE_CHAR_PATTERN.test(s)) {
      const isNcs = /\bNCS\b/i.test(s);
      if (/\bChin\.?\s*1\b/i.test(s)) {
        s = isNcs ? '非華語中文卷一' : '中文卷一';
      } else if (/\bChin\.?\s*2\b/i.test(s)) {
        s = isNcs ? '非華語中文卷二' : '中文卷二';
      } else if (/Chinese History/i.test(s)) {
        s = '中國歷史';
      } else if (/Putonghua/i.test(s)) {
        s = /Oral/i.test(s) ? '普通話口試' : '普通話筆試';
      } else {
        s = s
          .replace(/\bNCS\b/gi, '非華語')
          .replace(/\bChin\./gi, '中文')
          .replace(/\bEng\./gi, '英文')
          .replace(/\bMaths\./gi, '數學');
      }
    }
    return `${zhForm}${s}`.trim();
  }

  // English expansion: remove abbreviations that trigger awkward TTS pauses
  const expanded = subjectLabel
    .replace(/\bMaths\.\s*/gi, 'Mathematics ')
    .replace(/\bEng\.\s*/gi, 'English ')
    .replace(/\bChin\.\s*/gi, 'Chinese ')
    .replace(/\bNCS\b/g, 'Non-Chinese Speaking')
    .replace(/\s+/g, ' ')
    .trim();

  return formLabel ? `${formLabel} ${expanded}` : expanded;
}

export type CalculatorPolicy = 'allowed' | 'forbidden' | 'neutral';

export function getCalculatorPolicy(exam: Pick<ExamItem, 'examType' | 'notes'> | null): CalculatorPolicy {
  if (!exam) return 'neutral';
  const combined = `${exam.examType} ${exam.notes}`.toLowerCase();
  if (
    combined.includes('no calculator') ||
    combined.includes('no calculators') ||
    combined.includes('listening') ||
    combined.includes('dictation') ||
    combined.includes('oral') ||
    combined.includes('speaking') ||
    combined.includes('chinese written')
  ) {
    return 'forbidden';
  }
  if (combined.includes('calculator')) {
    return 'allowed';
  }
  return 'neutral';
}

export function isCalculatorMismatch(
  exam1: Pick<ExamItem, 'examType' | 'notes'> | null,
  exam2: Pick<ExamItem, 'examType' | 'notes'> | null,
): boolean {
  const p1 = getCalculatorPolicy(exam1);
  const p2 = getCalculatorPolicy(exam2);
  return (p1 === 'allowed' && p2 === 'forbidden') || (p1 === 'forbidden' && p2 === 'allowed');
}

const STD_CLASS_LETTERS = ['W', 'Y', 'H', 'K'] as const;
const F1_CLASS_LETTERS = ['W', 'Y', 'C', 'H', 'K'] as const;

function expandVenueTokensLower(venueStr: string): Set<string> {
  const tokens = new Set<string>();
  const parts = venueStr
    .split(/[,;]|\s+\/\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    const rangeMatch = part.match(
      /^Rm\.?\s*(\d+)([WYCHK])\s*(?:-|–|—|\bto\b)\s*(?:Rm\.?\s*)?(\d+)([WYCHK])$/i,
    );
    if (rangeMatch && rangeMatch[1] === rangeMatch[3]) {
      const form = rangeMatch[1];
      const order: readonly string[] = form === '1' ? F1_CLASS_LETTERS : STD_CLASS_LETTERS;
      const i1 = order.indexOf(rangeMatch[2].toUpperCase());
      const i2 = order.indexOf(rangeMatch[4].toUpperCase());
      if (i1 !== -1 && i2 !== -1 && i1 <= i2) {
        for (let i = i1; i <= i2; i++) {
          tokens.add(`rm ${form}${order[i].toLowerCase()}`);
        }
        continue;
      }
    }
    tokens.add(part.replace(/^Rm\.?\s+/i, 'Rm ').toLowerCase());
  }
  return tokens;
}

function venuesShareAnyRoom(venueA: string, venueB: string): boolean {
  const a = venueA.trim().toLowerCase();
  const b = venueB.trim().toLowerCase();
  if (!a || !b) return true;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const setA = expandVenueTokensLower(venueA);
  const setB = expandVenueTokensLower(venueB);
  for (const room of setA) {
    if (setB.has(room)) return true;
  }
  return false;
}

/**
 * Finds the best concurrent exam sharing the same date, start time, and venue
 * (e.g., F1 Chin. 1 <-> F2 Chin. 1, F1 NCS Chin. 1 <-> F2 NCS Chin. 1,
 * F1 Geography <-> F2 IVE in Rm 3W-1Y, or F4 Chin. 1 <-> F4 NCS Chin. 1 in Rm 4Y/4K).
 *
 * Returns null if no concurrent exam shares the venue (or time slot when venues are omitted).
 */
export function findConcurrentExam(
  primary: ExamItem | null,
  allExams: ExamItem[],
): ExamItem | null {
  if (!primary || !primary.examDate || !primary.scheduledStart) return null;

  const isNcs = (ex: ExamItem) => /\bNCS\b/i.test(ex.subject);
  const normVenue = (v: string) => v.trim().toLowerCase();
  const baseSubject = (ex: ExamItem) =>
    formatExamBoardLabels(ex)
      .subjectLabel.replace(/\bNCS\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();

  const pVenue = normVenue(primary.venue);
  const pNcs = isNcs(primary);
  const pBase = baseSubject(primary);

  const sameSlot = allExams.filter((e) => {
    if (e.id === primary.id) return false;
    if (e.examDate !== primary.examDate || e.scheduledStart !== primary.scheduledStart) {
      return false;
    }
    const cVenue = normVenue(e.venue);
    // If both exams specify venues, require exact or overlapping venue (don't pair different buildings/floors)
    if (pVenue && cVenue) {
      return venuesShareAnyRoom(primary.venue, e.venue);
    }
    return true;
  });

  if (sameSlot.length === 0) return null;

  let best: ExamItem | null = null;
  let bestScore = -Infinity;

  for (const cand of sameSlot) {
    let score = 0;
    const cVenue = normVenue(cand.venue);

    // 1. Venue alignment (exact same venue slightly ahead of overlapping room subset)
    if (pVenue && cVenue) {
      if (pVenue === cVenue) {
        score += 600;
      } else if (venuesShareAnyRoom(primary.venue, cand.venue)) {
        score += 500;
      }
    }

    // 2. Match stream strongly: Regular Chin <-> Regular Chin; NCS Chin <-> NCS Chin
    if (pNcs === isNcs(cand)) {
      score += 200;
    }

    // 3. Pair across Forms in shared multi-form rooms (e.g., F1 <-> F2 in Rm 3W-1Y)
    if (primary.form && cand.form && primary.form !== cand.form) {
      score += 50;
    }

    // 4. Matching base subject (e.g., Chin. 1 <-> Chin. 1, Maths. 1 <-> Maths. 1)
    if (pBase && baseSubject(cand) === pBase) {
      score += 20;
    }

    // 5. Same duration tiebreaker
    if (primary.duration === cand.duration) {
      score += 10;
    }

    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return best;
}
