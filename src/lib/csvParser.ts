import type { ExamItem } from '../types';
import { normalizeLanguageInput } from './languageUtils';
import { isSpeakingExam } from './venueUtils';

export interface CsvImportResult {
  exams: ExamItem[];
  errors: string[];
  warnings: string[];
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

/**
 * Normalizes common Excel / Google Sheets date formats to ISO "YYYY-MM-DD":
 * - "2026-12-03" -> "2026-12-03"
 * - "2026/12/3" -> "2026-12-03"
 * - "3/12/2026" or "03/12/2026" (HK/UK DD/MM/YYYY) -> "2026-12-03"
 * - "3-Dec-26" / "03-Dec-2026" / "3 Dec 2026" -> "2026-12-03"
 */
export function normalizeExcelDate(raw: string): string {
  const s = raw.trim();
  if (!s) return '';

  const pad2 = (n: number) => String(n).padStart(2, '0');
  const expandYear = (y: number) => (y < 100 ? 2000 + y : y);
  const validYmd = (y: number, m: number, d: number) =>
    y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31;

  // YYYY-MM-DD or YYYY/M/D
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (validYmd(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
  }

  // DD/MM/YYYY or D/M/YY (HK/UK convention; falls back to MM/DD if second number > 12)
  m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/.exec(s);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = expandYear(Number(m[3]));
    const [d, mo] = b > 12 && a <= 12 ? [b, a] : [a, b];
    if (validYmd(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
  }

  // "3-Dec-26", "03-Dec-2026", "3 Dec 2026"
  m = /^(\d{1,2})[\s-]+([A-Za-z]+)[\s-]+(\d{2,4})$/.exec(s);
  if (m) {
    const d = Number(m[1]);
    const mo = MONTH_NAME_MAP[m[2].toLowerCase()];
    const y = expandYear(Number(m[3]));
    if (mo && validYmd(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
  }

  // "Dec 3, 2026" or "December 3 2026"
  m = /^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{2,4})$/.exec(s);
  if (m) {
    const mo = MONTH_NAME_MAP[m[1].toLowerCase()];
    const d = Number(m[2]);
    const y = expandYear(Number(m[3]));
    if (mo && validYmd(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
  }

  return s;
}

/**
 * Normalizes common Excel / Google Sheets time strings to "HH:MM":
 * - "08:15", "8:15", "8:15:00" -> "08:15"
 * - "8:15 AM", "8:15:00 am", "1:30 PM", "12:00 am", "12:45 pm" -> "08:15", "13:30", "00:00", "12:45"
 */
export function normalizeExcelTime(raw: string): string {
  const s = raw.trim();
  if (!s) return '';

  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm|a\.m\.|p\.m\.)?$/i.exec(s);
  if (!m) return s;

  let h = Number(m[1]);
  const min = Number(m[2]);
  const period = m[3]?.toLowerCase().replace(/\./g, '');

  if (min < 0 || min > 59) return s;
  if (period) {
    if (h < 1 || h > 12) return s;
    if (period === 'am') {
      h = h === 12 ? 0 : h;
    } else if (period === 'pm') {
      h = h === 12 ? 12 : h + 12;
    }
  } else if (h < 0 || h > 23) {
    return s;
  }

  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/**
 * Computes positive duration in minutes between two time strings (returns null if invalid).
 */
export function computeMinutesBetween(startTime: string, endTime: string): number | null {
  const parse = (val: string) => {
    const norm = normalizeExcelTime(val);
    const m = /^(\d{1,2}):(\d{2})$/.exec(norm);
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
  };
  const s = parse(startTime);
  const e = parse(endTime);
  if (s === null || e === null || e <= s) return null;
  return e - s;
}

/**
 * RFC-4180 style CSV/TSV line parser supporting quoted delimiters and escaped quotes ("").
 */
export function parseCsvLine(line: string, delimiter: ',' | '\t' = ','): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function detectDelimiter(sampleLine: string): ',' | '\t' {
  // Excel/Google Sheets clipboard paste separates columns with tab characters
  if (sampleLine.includes('\t')) {
    const tabCount = (sampleLine.match(/\t/g) ?? []).length;
    const commaCount = (sampleLine.match(/,/g) ?? []).length;
    if (tabCount >= 2 && tabCount >= commaCount / 2) {
      return '\t';
    }
  }
  return ',';
}

/**
 * Parses CSV or Excel/Google Sheets TSV text into ExamItem entries.
 *
 * Accepts BOTH:
 * - Minimal 4-column CSV/TSV: subject,exam_type,duration,reading_time[,materials,notes,language]
 * - Full timetable CSV/TSV (Excel/Google Sheets):
 *   form,date,exam_day,start_time,end_time,subject,duration,reading_time,venue,exam_type,language,materials,notes
 */
export function parseExamsCsv(
  csvText: string,
  knownExamTypes?: string[],
): CsvImportResult {
  const rawLines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0 && !l.trim().startsWith('#'));

  if (rawLines.length === 0) {
    return { exams: [], errors: ['CSV input is empty.'], warnings: [] };
  }

  const delimiter = detectDelimiter(rawLines[0]);
  const firstCols = parseCsvLine(rawLines[0], delimiter).map((c) =>
    c.toLowerCase().replace(/\s+/g, '_'),
  );
  const hasHeader =
    firstCols.includes('subject') ||
    firstCols.includes('subject_name') ||
    firstCols.includes('exam_paper') ||
    firstCols.includes('exam_type') ||
    firstCols.includes('duration');

  let colMap = {
    subject: 0,
    examType: 1,
    duration: 2,
    readingTime: 3,
    materials: 4,
    notes: 5,
    language: 6,
    form: -1,
    examDate: -1,
    examDay: -1,
    scheduledStart: -1,
    scheduledEnd: -1,
    venue: -1,
  };

  let startIndex = 0;
  if (hasHeader) {
    startIndex = 1;
    const findIdx = (names: string[]) => firstCols.findIndex((c) => names.includes(c));
    colMap = {
      subject: findIdx(['subject', 'subject_name', 'exam_paper', 'paper', 'name', 'title']),
      examType: findIdx(['exam_type', 'examtype', 'type', 'script']),
      duration: findIdx(['duration', 'duration_minutes', 'duration_min', 'minutes']),
      readingTime: findIdx(['reading_time', 'readingtime', 'reading_minutes', 'reading']),
      materials: findIdx(['materials', 'stationery', 'desk_items']),
      notes: findIdx(['notes', 'note', 'remarks']),
      language: findIdx(['language', 'lang', 'medium']),
      form: findIdx(['form', 'level', 'grade', 'class_level']),
      examDate: findIdx(['date', 'exam_date', 'examdate']),
      examDay: findIdx(['exam_day', 'day', 'examday']),
      scheduledStart: findIdx(['start_time', 'start', 'scheduled_start']),
      scheduledEnd: findIdx(['end_time', 'end', 'scheduled_end']),
      venue: findIdx(['venue', 'room', 'location']),
    };

    if (
      colMap.subject === -1 ||
      (colMap.duration === -1 && (colMap.scheduledStart === -1 || colMap.scheduledEnd === -1))
    ) {
      return {
        exams: [],
        errors: [
          'CSV header must include "subject" and either "duration" or "start_time"/"end_time" columns.',
        ],
        warnings: [],
      };
    }
  }

  const knownTypeSet = knownExamTypes
    ? new Set(knownExamTypes.map((t) => t.toLowerCase()))
    : null;

  const exams: ExamItem[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];

  for (let i = startIndex; i < rawLines.length; i++) {
    const rowNum = i + 1;
    const cols = parseCsvLine(rawLines[i], delimiter);
    const get = (idx: number) => (idx >= 0 && idx < cols.length ? cols[idx] : '');

    const subject = get(colMap.subject);
    const examType = get(colMap.examType) || 'English Written (Calculator)';
    const durationRaw = get(colMap.duration);
    const readingRaw = get(colMap.readingTime);
    const materials = get(colMap.materials);
    const notes = get(colMap.notes);
    const languageRaw = get(colMap.language);
    const form = get(colMap.form);
    const examDate = normalizeExcelDate(get(colMap.examDate));
    const examDay = get(colMap.examDay);
    const scheduledStart = normalizeExcelTime(get(colMap.scheduledStart));
    const scheduledEnd = normalizeExcelTime(get(colMap.scheduledEnd));
    const venue = get(colMap.venue);

    if (!subject) {
      errors.push(`Row ${rowNum}: Missing subject name.`);
      continue;
    }

    if (isSpeakingExam({ subject, examType })) {
      warnings.push(
        `Row ${rowNum} ("${subject}"): Skipped Speaking / Oral examination (not timed by Exam Timer).`,
      );
      continue;
    }

    let duration = durationRaw === '' ? NaN : Number(durationRaw);
    if (!Number.isFinite(duration) && scheduledStart && scheduledEnd) {
      const computed = computeMinutesBetween(scheduledStart, scheduledEnd);
      if (computed !== null) duration = computed;
    }

    if (!Number.isFinite(duration) || duration <= 0) {
      errors.push(
        `Row ${rowNum} ("${subject}"): Invalid duration "${durationRaw}". Must be a positive number.`,
      );
      continue;
    }

    const readingTime = readingRaw === '' ? 0 : Number(readingRaw);
    if (!Number.isFinite(readingTime) || readingTime < 0) {
      errors.push(
        `Row ${rowNum} ("${subject}"): Invalid reading time "${readingRaw}". Must be 0 or positive.`,
      );
      continue;
    }

    if (knownTypeSet && !knownTypeSet.has(examType.toLowerCase())) {
      warnings.push(
        `Row ${rowNum} ("${subject}"): Unknown exam_type "${examType}" (does not match an existing script; will fall back unless a script is added).`,
      );
    }

    exams.push({
      id: `exam-csv-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      subject,
      examType,
      duration,
      readingTime,
      materials,
      notes,
      language: normalizeLanguageInput(languageRaw),
      voiceURI: '',
      form,
      examDate,
      examDay,
      scheduledStart,
      scheduledEnd,
      venue,
    });
  }

  return { exams, errors, warnings };
}

/**
 * Exports exams to an Excel-friendly UTF-8 CSV containing full timetable metadata.
 */
export function exportExamsToCsv(exams: ExamItem[], includeBom = true): string {
  const escape = (val: string | number) => {
    const str = String(val ?? '');
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const header =
    'form,date,exam_day,start_time,end_time,subject,duration,reading_time,venue,exam_type,language,materials,notes';
  const rows = exams.map((e) =>
    [
      e.form,
      e.examDate,
      e.examDay,
      e.scheduledStart,
      e.scheduledEnd,
      e.subject,
      e.duration,
      e.readingTime,
      e.venue,
      e.examType,
      e.language,
      e.materials,
      e.notes,
    ]
      .map(escape)
      .join(','),
  );
  const body = [header, ...rows].join('\n');
  return includeBom ? `\uFEFF${body}` : body;
}
