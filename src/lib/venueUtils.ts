import type { ExamItem } from '../types';
import {
  addMinutesToScheduleTime,
  parseScheduleTimeToTodayMs,
  resolveExamLanguage,
} from './languageUtils';

export interface VenueGroup {
  label: string;
  venues: string[];
}

export interface VenueExamSession {
  id: string;
  primaryExam: ExamItem;
  secondaryExam: ExamItem | null;
  scheduledStart: string;
  scheduledEnd: string;
  isDual: boolean;
  /** Disambiguator shown when multiple sessions run at the same time slot in this venue (e.g. 'Regular', 'NCS'). */
  streamLabel: string | null;
}

export type SessionTimeStatus = 'now' | 'upcoming' | 'finished' | 'unscheduled';

const STANDARD_CLASS_ORDER = ['W', 'Y', 'H', 'K'] as const;
const F1_CLASS_ORDER = ['W', 'Y', 'C', 'H', 'K'] as const;

export type WyhkFloor = 'G/F' | '1/F' | '2/F';

interface WyhkClassroomInfo {
  canonical: string;
  floor: WyhkFloor;
  roomCode: string | null;
  sortOrder: number;
  mapColumn: number | null;
}

/**
 * Official WYHK Classroom Arrangement for 2026-2027 (left-to-right building layout,
 * with Staircase A between mapColumn 5 and 6; 6K moved to C16 on First Floor).
 * Floors are NEVER guessed from leading form digits.
 */
const WYHK_CLASSROOM_ENTRIES: WyhkClassroomInfo[] = [
  // Ground Floor (G/F): C08 (leftmost) -> C01 (rightmost)
  { canonical: 'Rm 3K', floor: 'G/F', roomCode: 'C08', sortOrder: 1, mapColumn: 0 },
  { canonical: 'Rm 3H', floor: 'G/F', roomCode: 'C07', sortOrder: 2, mapColumn: 1 },
  { canonical: 'Rm 3Y', floor: 'G/F', roomCode: 'C06', sortOrder: 3, mapColumn: 2 },
  { canonical: 'Rm 3W', floor: 'G/F', roomCode: 'C05', sortOrder: 4, mapColumn: 3 },
  { canonical: 'Rm 2K', floor: 'G/F', roomCode: 'C04', sortOrder: 5, mapColumn: 4 },
  { canonical: 'Rm 2H', floor: 'G/F', roomCode: 'C03', sortOrder: 6, mapColumn: 5 },
  { canonical: 'Rm 2Y', floor: 'G/F', roomCode: 'C02', sortOrder: 7, mapColumn: 6 },
  { canonical: 'Rm 2W', floor: 'G/F', roomCode: 'C01', sortOrder: 8, mapColumn: 7 },

  // First Floor (1/F): C18 (leftmost) -> C11 (rightmost)
  { canonical: 'Rm 6H', floor: '1/F', roomCode: 'C18', sortOrder: 11, mapColumn: 0 },
  { canonical: 'Rm 6Y', floor: '1/F', roomCode: 'C17', sortOrder: 12, mapColumn: 1 },
  { canonical: 'Rm 6K', floor: '1/F', roomCode: 'C16', sortOrder: 13, mapColumn: 2 },
  { canonical: 'Rm 1K', floor: '1/F', roomCode: 'C15', sortOrder: 14, mapColumn: 3 },
  { canonical: 'Rm 1H', floor: '1/F', roomCode: 'C14', sortOrder: 15, mapColumn: 4 },
  { canonical: 'Rm 1C', floor: '1/F', roomCode: 'C13', sortOrder: 16, mapColumn: 5 },
  { canonical: 'Rm 1Y', floor: '1/F', roomCode: 'C12', sortOrder: 17, mapColumn: 6 },
  { canonical: 'Rm 1W', floor: '1/F', roomCode: 'C11', sortOrder: 18, mapColumn: 7 },
  // Legacy 6W alias if referenced in older CSVs (no C-room code after 6K moved to C16)
  { canonical: 'Rm 6W', floor: '1/F', roomCode: null, sortOrder: 19, mapColumn: null },

  // Second Floor (2/F): C28 (leftmost) -> C21 (rightmost)
  { canonical: 'Rm 5K', floor: '2/F', roomCode: 'C28', sortOrder: 21, mapColumn: 0 },
  { canonical: 'Rm 5H', floor: '2/F', roomCode: 'C27', sortOrder: 22, mapColumn: 1 },
  { canonical: 'Rm 5Y', floor: '2/F', roomCode: 'C26', sortOrder: 23, mapColumn: 2 },
  { canonical: 'Rm 5W', floor: '2/F', roomCode: 'C25', sortOrder: 24, mapColumn: 3 },
  { canonical: 'Rm 4K', floor: '2/F', roomCode: 'C24', sortOrder: 25, mapColumn: 4 },
  { canonical: 'Rm 4H', floor: '2/F', roomCode: 'C23', sortOrder: 26, mapColumn: 5 },
  { canonical: 'Rm 4Y', floor: '2/F', roomCode: 'C22', sortOrder: 27, mapColumn: 6 },
  { canonical: 'Rm 4W', floor: '2/F', roomCode: 'C21', sortOrder: 28, mapColumn: 7 },
];

const CLASSROOM_BY_CANONICAL_LOWER = new Map<string, WyhkClassroomInfo>(
  WYHK_CLASSROOM_ENTRIES.map((entry) => [entry.canonical.toLowerCase(), entry]),
);

const CLASSROOM_BY_CODE_LOWER = new Map<string, WyhkClassroomInfo>(
  WYHK_CLASSROOM_ENTRIES.filter((entry) => entry.roomCode !== null).map((entry) => [
    entry.roomCode!.toLowerCase(),
    entry,
  ]),
);

const FLOOR_ALIAS_ROOMS: Record<WyhkFloor, string[]> = {
  'G/F': WYHK_CLASSROOM_ENTRIES.filter((e) => e.floor === 'G/F' && e.roomCode !== null).map(
    (e) => e.canonical,
  ),
  '1/F': WYHK_CLASSROOM_ENTRIES.filter((e) => e.floor === '1/F' && e.roomCode !== null).map(
    (e) => e.canonical,
  ),
  '2/F': WYHK_CLASSROOM_ENTRIES.filter((e) => e.floor === '2/F' && e.roomCode !== null).map(
    (e) => e.canonical,
  ),
};

const FLOOR_GROUP_ORDER: WyhkFloor[] = ['2/F', '1/F', 'G/F'];

const MAIN_VENUE_PRIORITY: Record<string, number> = {
  Hall: 0,
  IHC: 1,
};

function lookupClassroomInfo(venue: string): WyhkClassroomInfo | undefined {
  const clean = venue.trim().replace(/^Rm\.?\s+/i, 'Rm ').toLowerCase();
  const byCanonical = CLASSROOM_BY_CANONICAL_LOWER.get(clean);
  if (byCanonical) return byCanonical;
  const codeMatch = venue.trim().match(/^(?:Rm\.?\s*)?(C\d{2})$/i);
  if (codeMatch) {
    return CLASSROOM_BY_CODE_LOWER.get(codeMatch[1].toLowerCase());
  }
  return undefined;
}

/**
 * Returns the physical WYHK room code (e.g. 'C16' for 'Rm 6K', 'C05' for 'Rm 3W') or null if unmapped.
 */
export function getVenueRoomCode(venue: string): string | null {
  return lookupClassroomInfo(venue)?.roomCode ?? null;
}

/**
 * Returns the official WYHK floor ('G/F', '1/F', '2/F') for a mapped classroom or null if unmapped.
 */
export function getVenueFloorLabel(venue: string): WyhkFloor | null {
  return lookupClassroomInfo(venue)?.floor ?? null;
}

/**
 * Returns the 0..7 left-to-right column index on the WYHK building plan (0..5 left of Staircase A,
 * 6..7 right of Staircase A), or null for non-classroom/unmapped venues.
 */
export function getVenueMapColumn(venue: string): number | null {
  return lookupClassroomInfo(venue)?.mapColumn ?? null;
}

/**
 * Returns true for Speaking / Oral examinations (e.g., Eng. 4 Speaking, Putonghua Oral),
 * which are run by oral examiners with stopwatches rather than the classroom projector timer.
 * Preserves Non-Chinese Speaking (NCS) written papers and Putonghua (Written) papers.
 */
export function isSpeakingExam(
  exam: Pick<ExamItem, 'subject' | 'examType'>,
): boolean {
  if (/\b(speaking|oral)\b/i.test(exam.examType)) return true;
  const stripped = exam.subject.replace(/non-chinese\s+speaking/gi, '');
  return /\b(speaking|oral)\b/i.test(stripped) || /口試/.test(stripped);
}

function normalizeRoomToken(raw: string): string {
  return raw.trim().replace(/^Rm\.?\s+/i, 'Rm ');
}

/**
 * Expand a timetable venue string (supporting WYHK classroom ranges, official floor aliases, and C-room codes)
 * into canonical individual venue names.
 *
 * Examples:
 * - "Rm 3W - Rm 3K, Rm 2W - Rm 2K, Rm 1W - Rm 1Y" -> ["Rm 3W", ..., "Rm 1Y"]
 * - "2/F classrooms, IHC" -> ["Rm 4W".."Rm 4K", "Rm 5W".."Rm 5K", "IHC"]
 * - "G/F classrooms, Innovator's Hub" -> ["Rm 2W".."Rm 2K", "Rm 3W".."Rm 3K", "Innovator's Hub"]
 * - "C16" -> ["Rm 6K"]
 */
export function expandVenueString(venueStr?: string | null): string[] {
  if (!venueStr || !venueStr.trim()) return [];

  const parts = venueStr
    .split(/[,;]|\s+\/\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const result: string[] = [];

  const pushUnique = (token: string) => {
    const clean = token.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
  };

  for (const part of parts) {
    // 1. WYHK classroom range: "Rm 3W - Rm 3K", "Rm 1W - Rm 1K", "Rm 1W - 1Y"
    const wyhkRangeMatch = part.match(
      /^Rm\.?\s*(\d+)([WYCHK])\s*(?:-|–|—|\bto\b)\s*(?:Rm\.?\s*)?(\d+)([WYCHK])$/i,
    );
    if (wyhkRangeMatch) {
      const form1 = wyhkRangeMatch[1];
      const letter1 = wyhkRangeMatch[2].toUpperCase();
      const form2 = wyhkRangeMatch[3];
      const letter2 = wyhkRangeMatch[4].toUpperCase();

      if (form1 === form2) {
        const order: readonly string[] =
          form1 === '1' ? F1_CLASS_ORDER : STANDARD_CLASS_ORDER;
        const idx1 = order.indexOf(letter1);
        const idx2 = order.indexOf(letter2);
        if (idx1 !== -1 && idx2 !== -1 && idx1 <= idx2) {
          for (let i = idx1; i <= idx2; i++) {
            const candidate = `Rm ${form1}${order[i]}`;
            const mapped = CLASSROOM_BY_CANONICAL_LOWER.get(candidate.toLowerCase());
            pushUnique(mapped?.canonical ?? candidate);
          }
          continue;
        }
      }
    }

    // 2. Explicit WYHK floor classroom aliases ONLY ("G/F classrooms", "1/F classrooms", "2/F classrooms")
    const floorAliasMatch = part.match(/^(G|1|2)\/F\s+classrooms?$/i);
    if (floorAliasMatch) {
      const rawFloor = floorAliasMatch[1].toUpperCase();
      const floorKey: WyhkFloor =
        rawFloor === 'G' ? 'G/F' : rawFloor === '1' ? '1/F' : '2/F';
      for (const room of FLOOR_ALIAS_ROOMS[floorKey]) {
        pushUnique(room);
      }
      continue;
    }

    // 3. Physical WYHK room code ("C16", "Rm C05")
    const roomCodeMatch = part.match(/^(?:Rm\.?\s*)?(C\d{2})$/i);
    if (roomCodeMatch) {
      const entry = CLASSROOM_BY_CODE_LOWER.get(roomCodeMatch[1].toLowerCase());
      if (entry) {
        pushUnique(entry.canonical);
        continue;
      }
    }

    // 4. Numeric room range fallback: "Rm 101 - Rm 104"
    const numericRangeMatch = part.match(
      /^Rm\.?\s*(\d{2,3})\s*(?:-|–|—)\s*(?:Rm\.?\s*)?(\d{2,3})$/i,
    );
    if (numericRangeMatch) {
      const startNum = Number.parseInt(numericRangeMatch[1], 10);
      const endNum = Number.parseInt(numericRangeMatch[2], 10);
      if (Number.isFinite(startNum) && Number.isFinite(endNum) && startNum <= endNum && endNum - startNum <= 20) {
        for (let n = startNum; n <= endNum; n++) {
          pushUnique(`Rm ${n}`);
        }
        continue;
      }
    }

    // 5. Single token
    if (/^Rm\.?\s+\S+/i.test(part)) {
      const normalized = normalizeRoomToken(part);
      const mapped = CLASSROOM_BY_CANONICAL_LOWER.get(normalized.toLowerCase());
      pushUnique(mapped?.canonical ?? normalized);
    } else {
      pushUnique(part);
    }
  }

  return result;
}

/**
 * Returns true if the given exam takes place in targetVenue.
 */
export function examMatchesVenue(exam: Pick<ExamItem, 'venue'>, targetVenue: string): boolean {
  const target = targetVenue.trim().toLowerCase();
  if (!target) return false;
  return expandVenueString(exam.venue).some((v) => v.toLowerCase() === target);
}

/**
 * Extracts and groups all unique venues across the timetable using the official WYHK 2026-27 floor map:
 * - Main Venues (Hall, IHC)
 * - 2/F Classrooms (C21-C28: Rm 4W-5K)
 * - 1/F Classrooms (C11-C18: Rm 1W-1K, Rm 6K, Rm 6Y, Rm 6H)
 * - G/F Classrooms (C01-C08: Rm 2W-3K)
 * - Other Venues (unmapped rooms — never guessed)
 */
export function extractVenueGroups(exams: ExamItem[]): VenueGroup[] {
  const seen = new Map<string, string>();
  for (const exam of exams) {
    for (const venue of expandVenueString(exam.venue)) {
      const key = venue.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, venue);
      }
    }
  }

  const mainVenues: string[] = [];
  const floorMap = new Map<WyhkFloor, Array<{ venue: string; sortOrder: number }>>();
  const otherVenues: string[] = [];

  for (const venue of seen.values()) {
    const canonicalMain = Object.keys(MAIN_VENUE_PRIORITY).find(
      (k) => k.toLowerCase() === venue.toLowerCase(),
    );
    if (canonicalMain !== undefined) {
      mainVenues.push(venue);
      continue;
    }

    const mapped = CLASSROOM_BY_CANONICAL_LOWER.get(venue.toLowerCase());
    if (mapped) {
      const list = floorMap.get(mapped.floor) ?? [];
      list.push({ venue: mapped.canonical, sortOrder: mapped.sortOrder });
      floorMap.set(mapped.floor, list);
      continue;
    }

    otherVenues.push(venue);
  }

  mainVenues.sort((a, b) => {
    const pa = MAIN_VENUE_PRIORITY[Object.keys(MAIN_VENUE_PRIORITY).find((k) => k.toLowerCase() === a.toLowerCase()) ?? ''] ?? 99;
    const pb = MAIN_VENUE_PRIORITY[Object.keys(MAIN_VENUE_PRIORITY).find((k) => k.toLowerCase() === b.toLowerCase()) ?? ''] ?? 99;
    return pa !== pb ? pa - pb : a.localeCompare(b);
  });

  const groups: VenueGroup[] = [];
  if (mainVenues.length > 0) {
    groups.push({ label: 'Main Venues', venues: mainVenues });
  }

  for (const floor of FLOOR_GROUP_ORDER) {
    const entries = floorMap.get(floor);
    if (entries && entries.length > 0) {
      entries.sort((a, b) => a.sortOrder - b.sortOrder);
      groups.push({
        label: `${floor} Classrooms`,
        venues: entries.map((e) => e.venue),
      });
    }
  }

  if (otherVenues.length > 0) {
    otherVenues.sort((a, b) => a.localeCompare(b));
    groups.push({ label: 'Other Venues', venues: otherVenues });
  }

  return groups;
}

function isNcsExam(exam: Pick<ExamItem, 'subject'>): boolean {
  return /\bNCS\b/i.test(exam.subject);
}

function getBaseSubjectKey(exam: Pick<ExamItem, 'subject' | 'form'>): string {
  let s = exam.subject.trim();
  if (exam.form) {
    const escapedForm = exam.form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp(`^${escapedForm}\\s+`, 'i'), '');
  } else {
    s = s.replace(/^F[1-6]\s+/i, '');
  }
  s = s.replace(/\bNCS\b\s*/gi, '').trim();
  return s.toLowerCase();
}

function parseFormRank(form?: string): number {
  const m = (form ?? '').match(/F(\d+)/i);
  return m ? Number.parseInt(m[1], 10) : 99;
}

function compareSlotExamsCanonical(a: ExamItem, b: ExamItem): number {
  const ncsDiff = Number(isNcsExam(a)) - Number(isNcsExam(b));
  if (ncsDiff !== 0) return ncsDiff;
  const formDiff = parseFormRank(a.form) - parseFormRank(b.form);
  if (formDiff !== 0) return formDiff;
  return a.subject.localeCompare(b.subject) || a.id.localeCompare(b.id);
}

function scoreSlotPair(a: ExamItem, b: ExamItem): number {
  let score = 0;
  const langA = resolveExamLanguage(a, null);
  const langB = resolveExamLanguage(b, null);
  if (langA === langB) score += 120;
  if (isNcsExam(a) === isNcsExam(b)) score += 100;
  if (getBaseSubjectKey(a) === getBaseSubjectKey(b)) score += 60;
  if ((a.form ?? '') !== (b.form ?? '')) score += 40;
  if (a.duration === b.duration && a.readingTime === b.readingTime) score += 25;
  return score;
}

/**
 * Finds the best pairing of 2+ exams occurring at the same start time inside one venue.
 * Guarantees Regular vs NCS exams do not cross-pair when full pairs exist in each stream,
 * and groups coherent pairs when odd counts share a venue (e.g. Hall with 3 papers).
 */
function pairSlotExams(exams: ExamItem[]): Array<[ExamItem, ExamItem | null]> {
  const sorted = exams.slice().sort(compareSlotExamsCanonical);
  if (sorted.length <= 1) {
    return sorted.map((e) => [e, null]);
  }
  if (sorted.length === 2) {
    return [[sorted[0], sorted[1]]];
  }

  // Exact maximum-weight matching for small slot buckets (typical n <= 6)
  if (sorted.length <= 6) {
    let bestScore = -1;
    let bestPairs: Array<[number, number | null]> = [];

    const solve = (remaining: number[], accScore: number, accPairs: Array<[number, number | null]>) => {
      if (remaining.length === 0) {
        if (accScore > bestScore) {
          bestScore = accScore;
          bestPairs = accPairs.slice();
        }
        return;
      }
      if (remaining.length === 1) {
        solve([], accScore, [...accPairs, [remaining[0], null]]);
        return;
      }

      const first = remaining[0];
      const rest = remaining.slice(1);

      // Option A: pair `first` with one of `rest`
      for (let i = 0; i < rest.length; i++) {
        const partner = rest[i];
        const nextRemaining = rest.filter((_, idx) => idx !== i);
        const pairWeight = scoreSlotPair(sorted[first], sorted[partner]);
        solve(nextRemaining, accScore + pairWeight, [...accPairs, [first, partner]]);
      }

      // Option B (only meaningful for odd counts): leave `first` solo
      if (remaining.length % 2 === 1) {
        solve(rest, accScore, [...accPairs, [first, null]]);
      }
    };

    solve(
      sorted.map((_, idx) => idx),
      0,
      [],
    );

    // Order pairs deterministically: Dual boards first (ordered by canonical primary exam), then Solo
    return bestPairs
      .map(([i, j]): [ExamItem, ExamItem | null] => {
        if (j === null) return [sorted[i], null];
        const pair = [sorted[i], sorted[j]].sort(compareSlotExamsCanonical);
        return [pair[0], pair[1]];
      })
      .sort((p1, p2) => {
        const dualDiff = Number(p2[1] !== null) - Number(p1[1] !== null);
        if (dualDiff !== 0) return dualDiff;
        return compareSlotExamsCanonical(p1[0], p2[0]);
      });
  }

  // Greedy fallback if more than 6 exams share the exact same slot
  const remaining = sorted.slice();
  const output: Array<[ExamItem, ExamItem | null]> = [];
  while (remaining.length >= 2) {
    const first = remaining.shift()!;
    let bestIdx = 0;
    let bestPartnerScore = -1;
    for (let i = 0; i < remaining.length; i++) {
      const s = scoreSlotPair(first, remaining[i]);
      if (s > bestPartnerScore) {
        bestPartnerScore = s;
        bestIdx = i;
      }
    }
    const partner = remaining.splice(bestIdx, 1)[0];
    const pair = [first, partner].sort(compareSlotExamsCanonical);
    output.push([pair[0], pair[1]]);
  }
  if (remaining.length === 1) {
    output.push([remaining[0], null]);
  }
  return output;
}

function getEffectiveEndTime(primary: ExamItem, secondary: ExamItem | null): string {
  const candidates: Array<{ hhmm: string; minutes: number }> = [];
  for (const exam of secondary ? [primary, secondary] : [primary]) {
    const hhmm =
      exam.scheduledEnd?.trim() ||
      addMinutesToScheduleTime(exam.scheduledStart, exam.duration) ||
      '';
    const match = hhmm.match(/^(\d{1,2}):(\d{2})$/);
    if (match) {
      candidates.push({
        hhmm,
        minutes: Number.parseInt(match[1], 10) * 60 + Number.parseInt(match[2], 10),
      });
    }
  }
  if (candidates.length === 0) return primary.scheduledEnd ?? '';
  candidates.sort((a, b) => b.minutes - a.minutes);
  return candidates[0].hhmm;
}

function parseHhmmMinutes(hhmm?: string): number {
  const m = (hhmm ?? '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return 9999;
  return Number.parseInt(m[1], 10) * 60 + Number.parseInt(m[2], 10);
}

/**
 * Builds ordered room exam sessions (Solo or paired Dual Boards) for a single venue & date.
 */
export function buildVenueSessionsForDay(
  exams: ExamItem[],
  venue: string,
  isoDate: string,
): VenueExamSession[] {
  if (!venue.trim() || !isoDate.trim()) return [];

  const matching = exams.filter(
    (exam) => exam.examDate === isoDate && examMatchesVenue(exam, venue),
  );
  if (matching.length === 0) return [];

  const buckets = new Map<string, ExamItem[]>();
  for (const exam of matching) {
    const slotKey = (exam.scheduledStart ?? '').trim() || `__unscheduled_${exam.id}`;
    const list = buckets.get(slotKey) ?? [];
    list.push(exam);
    buckets.set(slotKey, list);
  }

  const sortedSlotKeys = Array.from(buckets.keys()).sort((a, b) => {
    const minA = a.startsWith('__unscheduled_') ? 9999 : parseHhmmMinutes(a);
    const minB = b.startsWith('__unscheduled_') ? 9999 : parseHhmmMinutes(b);
    return minA !== minB ? minA - minB : a.localeCompare(b);
  });

  const sessions: VenueExamSession[] = [];

  for (const slotKey of sortedSlotKeys) {
    const slotExams = buckets.get(slotKey) ?? [];
    const pairs = pairSlotExams(slotExams);
    const hasNcsSibling = pairs.some(([p, s]) => isNcsExam(p) || (s ? isNcsExam(s) : false));

    for (const [primary, secondary] of pairs) {
      let streamLabel: string | null = null;
      if (pairs.length > 1) {
        const primaryNcs = isNcsExam(primary);
        const secondaryNcs = secondary ? isNcsExam(secondary) : primaryNcs;
        if (primaryNcs && secondaryNcs) {
          streamLabel = 'NCS';
        } else if (!primaryNcs && !secondaryNcs && hasNcsSibling) {
          streamLabel = 'Regular';
        }
      }

      const scheduledStart = primary.scheduledStart ?? '';
      const scheduledEnd = getEffectiveEndTime(primary, secondary);

      sessions.push({
        id: secondary ? `${primary.id}__${secondary.id}` : primary.id,
        primaryExam: primary,
        secondaryExam: secondary,
        scheduledStart,
        scheduledEnd,
        isDual: secondary !== null,
        streamLabel,
      });
    }
  }

  return sessions;
}

/**
 * Classifies a venue session relative to current local time & date.
 */
export function getSessionTimeStatus(
  session: Pick<VenueExamSession, 'scheduledStart' | 'scheduledEnd' | 'primaryExam' | 'secondaryExam'>,
  nowMs: number,
  todayIso: string,
): SessionTimeStatus {
  const examDate = session.primaryExam.examDate;
  if (examDate && todayIso) {
    if (examDate < todayIso) return 'finished';
    if (examDate > todayIso) return 'upcoming';
  }

  const startMs = parseScheduleTimeToTodayMs(session.scheduledStart, nowMs);
  if (startMs === null) return 'unscheduled';

  const endHhmm =
    session.scheduledEnd ||
    addMinutesToScheduleTime(
      session.scheduledStart,
      Math.max(session.primaryExam.duration, session.secondaryExam?.duration ?? 0),
    );
  const endMs = endHhmm ? parseScheduleTimeToTodayMs(endHhmm, nowMs) : null;

  if (nowMs < startMs) return 'upcoming';
  if (endMs !== null && nowMs >= endMs) return 'finished';
  return 'now';
}

/**
 * Selects the best session to auto-load when entering a venue on a given date:
 * 1. Currently running session ('now')
 * 2. Next upcoming session ('upcoming')
 * 3. First session if past date, or latest session if all sessions today have ended.
 */
export function pickRecommendedSessionForTime(
  sessions: VenueExamSession[],
  nowMs: number,
  todayIso: string,
): VenueExamSession | null {
  if (sessions.length === 0) return null;

  const statuses = sessions.map((s) => getSessionTimeStatus(s, nowMs, todayIso));

  const nowIdx = statuses.findIndex((st) => st === 'now');
  if (nowIdx !== -1) return sessions[nowIdx];

  const upcomingIdx = statuses.findIndex((st) => st === 'upcoming');
  if (upcomingIdx !== -1) return sessions[upcomingIdx];

  const examDate = sessions[0].primaryExam.examDate;
  if (examDate && todayIso && examDate < todayIso) {
    return sessions[0];
  }

  return sessions[sessions.length - 1] ?? sessions[0];
}

/**
 * Finds the earliest date >= fromIsoDate where the specified venue hosts an exam.
 */
export function findNextDateForVenue(
  exams: ExamItem[],
  venue: string,
  fromIsoDate: string,
): string | null {
  if (!venue.trim()) return null;
  const dates = Array.from(
    new Set(
      exams
        .filter((e) => e.examDate && examMatchesVenue(e, venue))
        .map((e) => e.examDate as string),
    ),
  ).sort();

  return dates.find((d) => d >= fromIsoDate) ?? null;
}

/**
 * Returns all individual venues hosting at least one exam on the specified date,
 * ordered consistently with extractVenueGroups (Main -> Floor Classrooms -> Other).
 */
export function findActiveVenuesOnDate(exams: ExamItem[], isoDate: string): string[] {
  if (!isoDate.trim()) return [];
  const dayExams = exams.filter((e) => e.examDate === isoDate && e.venue);
  if (dayExams.length === 0) return [];
  return extractVenueGroups(dayExams).flatMap((g) => g.venues);
}
