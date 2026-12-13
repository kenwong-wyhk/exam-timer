import type {
  CueStage,
  ExamItem,
  ParsedCue,
  ParsedScriptResult,
  ResolvedLanguage,
  ScriptConfig,
  ScriptParseWarning,
  SpeechSegment,
  TriggerKind,
} from '../types';
import { formatSpokenTime, normalizeLanguageInput } from './languageUtils';

const LINE_TRIGGER_REGEX = /^\[([A-Za-z0-9_-]+)(?::([^\]]+))?\]\s*(.+)$/;
const PAUSE_TAG_REGEX = /\[PAUSE(?::(\d+(?:\.\d+)?)s?)?\]/gi;

function defaultLabelForTrigger(kind: TriggerKind, minutes?: number): string {
  switch (kind) {
    case 'PRE':
      return `${minutes ?? 0} min before start`;
    case 'READING_START':
      return 'Reading time begins';
    case 'START':
      return 'Start of writing';
    case 'REMAIN':
      return `${minutes ?? 0} min remaining`;
    case 'END':
      return 'Time is up';
    case 'MANUAL':
      return 'Manual announcement';
  }
}

function parseTriggerToken(token: string): {
  kind: TriggerKind;
  minutesOffset?: number;
  normalizedTag: string;
} | null {
  const upper = token.trim().toUpperCase();

  if (upper === 'READING_START') {
    return { kind: 'READING_START', normalizedTag: '[READING_START]' };
  }
  if (upper === 'START') {
    return { kind: 'START', normalizedTag: '[START]' };
  }
  if (upper === 'END') {
    return { kind: 'END', normalizedTag: '[END]' };
  }
  if (upper === 'MANUAL') {
    return { kind: 'MANUAL', normalizedTag: '[MANUAL]' };
  }

  const preMatch = /^PRE-(\d+(?:\.\d+)?)$/.exec(upper);
  if (preMatch) {
    const mins = Number(preMatch[1]);
    if (Number.isFinite(mins) && mins > 0) {
      return { kind: 'PRE', minutesOffset: mins, normalizedTag: `[PRE-${mins}]` };
    }
  }

  const remainMatch = /^REMAIN-(\d+(?:\.\d+)?)$/.exec(upper);
  if (remainMatch) {
    const mins = Number(remainMatch[1]);
    if (Number.isFinite(mins) && mins > 0) {
      return { kind: 'REMAIN', minutesOffset: mins, normalizedTag: `[REMAIN-${mins}]` };
    }
  }

  return null;
}

/**
 * Parses a human-readable line-based script into ordered cues and warnings.
 *
 * Supported formats:
 *   [PRE-5] text...
 *   [PRE-1:E.6 Check Pages] text...
 *   [READING_START] text...
 *   [START] text...
 *   [REMAIN-15] text...
 *   [END] text...
 *   [MANUAL] text...
 *   [MANUAL:E.4 Checking Belongings] text...
 *
 * Blank lines and lines starting with `#` or `//` are ignored as comments.
 */
export function parseScript(rawScript: string): ParsedScriptResult {
  const lines = rawScript.split(/\r?\n/);
  const cues: ParsedCue[] = [];
  const warnings: ScriptParseWarning[] = [];
  const tagCounts: Record<string, number> = {};
  let seenEndOrWriting = false;
  let seenEnd = false;

  lines.forEach((rawLine, index) => {
    const lineNumber = index + 1;
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) {
      return;
    }

    const match = LINE_TRIGGER_REGEX.exec(trimmed);
    if (!match) {
      warnings.push({
        lineNumber,
        line: trimmed,
        message: 'Line must begin with a valid trigger tag such as [PRE-5], [READING_START], [START], [REMAIN-15], [END], or [MANUAL].',
      });
      return;
    }

    const [, rawTrigger, rawLabel, text] = match;
    const parsed = parseTriggerToken(rawTrigger);
    if (!parsed) {
      warnings.push({
        lineNumber,
        line: trimmed,
        message: `Unrecognized trigger "[${rawTrigger}]". Use [PRE-X], [READING_START], [START], [REMAIN-X], [END], or [MANUAL].`,
      });
      return;
    }

    const countKey = `${parsed.kind}:${parsed.minutesOffset ?? ''}`;
    const occurrence = tagCounts[countKey] ?? 0;
    tagCounts[countKey] = occurrence + 1;

    if (parsed.kind === 'START' || parsed.kind === 'REMAIN') {
      seenEndOrWriting = true;
    }
    if (parsed.kind === 'END') {
      seenEndOrWriting = true;
      seenEnd = true;
    }

    let stage: CueStage;
    switch (parsed.kind) {
      case 'PRE':
        stage = 'pre';
        break;
      case 'READING_START':
        stage = 'reading';
        break;
      case 'START':
      case 'REMAIN':
        stage = 'writing';
        break;
      case 'END':
        stage = 'end';
        break;
      case 'MANUAL':
        stage = seenEnd ? 'post' : seenEndOrWriting ? 'writing' : 'pre';
        break;
    }

    const label = rawLabel?.trim() || defaultLabelForTrigger(parsed.kind, parsed.minutesOffset);
    const id = `${parsed.kind.toLowerCase()}-${parsed.minutesOffset ?? '0'}-${occurrence}`;

    cues.push({
      id,
      lineNumber,
      triggerKind: parsed.kind,
      minutesOffset: parsed.minutesOffset,
      triggerTag: parsed.normalizedTag,
      label,
      templateText: text.trim(),
      stage,
    });
  });

  return { cues, warnings };
}

export type ExamMaterialKind =
  | 'qab'
  | 'qp_mc'
  | 'qp_book'
  | 'qp_sheet'
  | 'qp_general'
  | 'sheet_only'
  | 'generic';

export interface PaperTerminology {
  kind: ExamMaterialKind;
  /** Singular primary exam document (e.g. "question-answer book", "question paper", "試題答題簿", "試卷") */
  paper: string;
  /** Plural distribution label (e.g. "Question-Answer Books", "Question Papers", "試題答題簿", "試卷") */
  papers: string;
  /** Combined item(s) students write details on & close (e.g. "question-answer book", "question paper and answer sheet") */
  paperAndAnswer: string;
  /** Container where supplementary answer sheets are placed at [END] */
  answerBook: string;
}

/**
 * Classifies an exam's `materials` string so announcement scripts automatically match
 * whether candidates have a Question-Answer Book, a separate Question Paper + Answer Sheet/Book,
 * a Multiple-Choice paper, or a single Answer Sheet.
 */
export function classifyExamMaterialKind(materials: string): ExamMaterialKind {
  const raw = materials.trim();
  if (!raw) return 'generic';

  const hasQab = /question[\s-]*answer\s*book|q\.?\s*a\.?\s*b\.?|試題答題簿|試題答題本/i.test(raw);
  const hasQp = /question\s*paper|試卷|題目紙/i.test(raw);

  if (hasQab && hasQp) {
    return 'generic';
  }
  if (hasQab) {
    return 'qab';
  }
  if (hasQp) {
    if (/multiple[\s-]*choice|\bmc\b|多項選擇題/i.test(raw)) {
      return 'qp_mc';
    }
    const hasAnswerBook = /answer\s*book|答題簿/i.test(raw);
    const hasAnswerSheet = /answer\s*sheet|作答紙|答題紙/i.test(raw);
    if (hasAnswerBook && !hasAnswerSheet) {
      return 'qp_book';
    }
    if (hasAnswerSheet && !hasAnswerBook) {
      return 'qp_sheet';
    }
    return 'qp_general';
  }

  if (/answer\s*sheet|dictation\s*sheet|答題紙|默書紙/i.test(raw)) {
    return 'sheet_only';
  }
  if (/answer\s*book|答題簿/i.test(raw)) {
    return 'qp_book';
  }

  return 'generic';
}

/**
 * Resolves language-appropriate document wording (`{paper}`, `{papers}`, `{paper_and_answer}`,
 * `{answer_book}`) from the active exam's Desk Materials (and an optional Dual-Board companion exam
 * when an announcement addresses both boards simultaneously).
 */
export function resolvePaperTerminology(
  materials: string,
  lang: ResolvedLanguage,
  companionMaterials?: string | null,
): PaperTerminology {
  const kind1 = classifyExamMaterialKind(materials);
  const kind2 =
    companionMaterials !== undefined && companionMaterials !== null
      ? classifyExamMaterialKind(companionMaterials)
      : kind1;

  // Dual-Board shared announcement with mixed paper types (e.g. one QAB + one Question Paper)
  if (kind1 !== kind2) {
    const involvesQab = kind1 === 'qab' || kind2 === 'qab';
    if (lang === 'en') {
      return involvesQab
        ? {
            kind: 'generic',
            paper: 'examination paper',
            papers: 'examination papers',
            paperAndAnswer: 'question paper, question-answer book and answer sheet',
            answerBook: 'question-answer book or answer book',
          }
        : {
            kind: 'qp_general',
            paper: 'question paper',
            papers: 'Question Papers',
            paperAndAnswer: 'question paper and answer sheet',
            answerBook: 'answer book',
          };
    }
    return involvesQab
      ? {
          kind: 'generic',
          paper: '試卷或試題答題簿',
          papers: '試卷及試題答題簿',
          paperAndAnswer: '試卷、試題答題簿及答題卷',
          answerBook: '答題簿或試題答題簿',
        }
      : {
          kind: 'qp_general',
          paper: '試卷',
          papers: '試卷',
          paperAndAnswer: '試卷及答題卷',
          answerBook: '答題簿',
        };
  }

  if (lang === 'en') {
    switch (kind1) {
      case 'qab':
        return {
          kind: 'qab',
          paper: 'question-answer book',
          papers: 'Question-Answer Books',
          paperAndAnswer: 'question-answer book',
          answerBook: 'question-answer book',
        };
      case 'qp_mc':
        return {
          kind: 'qp_mc',
          paper: 'question paper',
          papers: 'Question Papers',
          paperAndAnswer: 'question paper and Multiple-Choice Answer Sheet',
          answerBook: 'answer book',
        };
      case 'qp_book':
        return {
          kind: 'qp_book',
          paper: 'question paper',
          papers: 'Question Papers',
          paperAndAnswer: 'question paper and answer book',
          answerBook: 'answer book',
        };
      case 'qp_sheet':
      case 'qp_general':
        return {
          kind: kind1,
          paper: 'question paper',
          papers: 'Question Papers',
          paperAndAnswer: 'question paper and answer sheet',
          answerBook: 'answer book',
        };
      case 'sheet_only':
        return {
          kind: 'sheet_only',
          paper: 'answer sheet',
          papers: 'examination papers',
          paperAndAnswer: 'answer sheet',
          answerBook: 'answer sheet',
        };
      default:
        return {
          kind: 'generic',
          paper: 'examination paper',
          papers: 'examination papers',
          paperAndAnswer: 'examination paper and answer sheet',
          answerBook: 'answer book',
        };
    }
  }

  // Cantonese (zh-HK) & Putonghua (zh-CN)
  switch (kind1) {
    case 'qab':
      return {
        kind: 'qab',
        paper: '試題答題簿',
        papers: '試題答題簿',
        paperAndAnswer: '試題答題簿',
        answerBook: '試題答題簿',
      };
    case 'qp_mc':
      return {
        kind: 'qp_mc',
        paper: '試卷',
        papers: '試卷',
        paperAndAnswer: '試卷及多項選擇題答題紙',
        answerBook: '答題卷',
      };
    case 'qp_book':
      return {
        kind: 'qp_book',
        paper: '試卷',
        papers: '試卷',
        paperAndAnswer: '試卷及答題簿',
        answerBook: '答題簿',
      };
    case 'qp_sheet':
      return {
        kind: 'qp_sheet',
        paper: '試卷',
        papers: '試卷',
        paperAndAnswer: '試卷及答題紙',
        answerBook: '答題卷',
      };
    case 'qp_general':
      return {
        kind: 'qp_general',
        paper: '試卷',
        papers: '試卷',
        paperAndAnswer: '試卷及答題卷',
        answerBook: '答題簿',
      };
    case 'sheet_only':
      return {
        kind: 'sheet_only',
        paper: '答題紙',
        papers: '試卷',
        paperAndAnswer: '答題紙',
        answerBook: '答題紙',
      };
    default:
      return {
        kind: 'generic',
        paper: '試卷',
        papers: '試卷',
        paperAndAnswer: '試卷及答題卷',
        answerBook: '試題答題簿',
      };
  }
}

export interface PlaceholderContext {
  exam: ExamItem;
  /** Optional second exam when an announcement addresses both Dual-Board exams simultaneously */
  companionExam?: ExamItem | null;
  startTimeMs: number;
  endTimeMs: number;
  currentTimeMs: number;
  resolvedLanguage: ResolvedLanguage;
  clockFormat: '24h' | '12h';
}

/**
 * Replaces dynamic placeholders ({subject}, {exam_type}, {duration}, {reading_time},
 * {start_time}, {end_time}, {materials}, {paper}, {papers}, {paper_and_answer},
 * {answer_book}, {notes}, {current_time}).
 */
export function substitutePlaceholders(template: string, ctx: PlaceholderContext): string {
  const defaultMaterials =
    ctx.resolvedLanguage === 'en' ? 'a question paper and an answer sheet' : '試卷一份及答題卷';
  const materialsValue = ctx.exam.materials.trim() || defaultMaterials;
  const companionMaterials = ctx.companionExam
    ? ctx.companionExam.materials.trim() || defaultMaterials
    : undefined;
  const terminology = resolvePaperTerminology(
    materialsValue,
    ctx.resolvedLanguage,
    companionMaterials,
  );
  const startTimeStr = formatSpokenTime(ctx.startTimeMs, ctx.resolvedLanguage, ctx.clockFormat);
  const endTimeStr = formatSpokenTime(ctx.endTimeMs, ctx.resolvedLanguage, ctx.clockFormat);
  const currentTimeStr = formatSpokenTime(ctx.currentTimeMs, ctx.resolvedLanguage, ctx.clockFormat);

  const replacements: Record<string, string> = {
    subject: ctx.exam.subject,
    exam_type: ctx.exam.examType,
    duration: String(ctx.exam.duration),
    reading_time: String(ctx.exam.readingTime),
    start_time: startTimeStr,
    end_time: endTimeStr,
    current_time: currentTimeStr,
    materials: materialsValue,
    paper: terminology.paper,
    papers: terminology.papers,
    paper_and_answer: terminology.paperAndAnswer,
    answer_book: terminology.answerBook,
    notes: ctx.exam.notes.trim(),
  };

  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (full, key: string) => {
    const normalized = key.toLowerCase();
    return Object.prototype.hasOwnProperty.call(replacements, normalized)
      ? replacements[normalized]
      : full;
  });
}

/**
 * Parses inline [PAUSE:Xs] tags into alternating speak and pause segments.
 */
export function parseSpeechSegments(resolvedText: string): SpeechSegment[] {
  const segments: SpeechSegment[] = [];
  let lastIndex = 0;

  PAUSE_TAG_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PAUSE_TAG_REGEX.exec(resolvedText)) !== null) {
    const before = resolvedText.slice(lastIndex, match.index).trim();
    if (before) {
      segments.push({ type: 'speak', text: before });
    }
    const seconds = match[1] ? Math.max(0.5, Math.min(120, Number(match[1]))) : 3;
    segments.push({ type: 'pause', seconds });
    lastIndex = match.index + match[0].length;
  }

  const tail = resolvedText.slice(lastIndex).trim();
  if (tail) {
    segments.push({ type: 'speak', text: tail });
  }

  return segments;
}

/**
 * Produces clean display text (removing inline [PAUSE:Xs] control tags) for the Projector Banner.
 */
export function stripPauseTagsForDisplay(resolvedText: string): string {
  return resolvedText
    .replace(PAUSE_TAG_REGEX, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Imports a script from a uploaded .txt or .json file payload.
 */
export function importScriptFileContent(
  content: string,
  fileName: string,
  fallbackExamType: string,
): {
  examType: string;
  defaultLanguage?: ResolvedLanguage;
  preferredVoiceURI?: string;
  rawScript: string;
} {
  const trimmed = content.trim();
  const isJson = fileName.toLowerCase().endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[');

  if (isJson) {
    const parsed = JSON.parse(trimmed) as unknown;

    // Case 1: Array of cue objects [{ trigger, label?, text }]
    if (Array.isArray(parsed)) {
      const lines = parsed
        .map((item) => formatJsonCueLine(item))
        .filter((line): line is string => Boolean(line));
      if (lines.length === 0) {
        throw new Error('JSON array contains no valid cue entries with "trigger" and "text".');
      }
      return {
        examType: fallbackExamType,
        rawScript: lines.join('\n'),
      };
    }

    // Case 2: Structured ScriptConfig object
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      const examType =
        typeof obj.examType === 'string' && obj.examType.trim()
          ? obj.examType.trim()
          : fallbackExamType;

      const rawLang =
        typeof obj.defaultLanguage === 'string'
          ? normalizeLanguageInput(obj.defaultLanguage)
          : typeof obj.language === 'string'
            ? normalizeLanguageInput(obj.language)
            : 'auto';

      const defaultLanguage = rawLang === 'auto' ? undefined : rawLang;
      const preferredVoiceURI =
        typeof obj.preferredVoiceURI === 'string' ? obj.preferredVoiceURI : undefined;

      if (typeof obj.rawScript === 'string' && obj.rawScript.trim()) {
        return { examType, defaultLanguage, preferredVoiceURI, rawScript: obj.rawScript };
      }
      if (typeof obj.script === 'string' && obj.script.trim()) {
        return { examType, defaultLanguage, preferredVoiceURI, rawScript: obj.script };
      }
      if (Array.isArray(obj.cues)) {
        const lines = obj.cues
          .map((item) => formatJsonCueLine(item))
          .filter((line): line is string => Boolean(line));
        if (lines.length === 0) {
          throw new Error('JSON "cues" array contains no valid entries.');
        }
        return { examType, defaultLanguage, preferredVoiceURI, rawScript: lines.join('\n') };
      }
    }

    throw new Error('Invalid JSON script format. Expected { rawScript }, { script }, or { cues: [...] }.');
  }

  // Plain .txt format
  return {
    examType: fallbackExamType,
    rawScript: content,
  };
}

function formatJsonCueLine(item: unknown): string | null {
  if (!item || typeof item !== 'object') return null;
  const obj = item as Record<string, unknown>;
  const rawTrigger = typeof obj.trigger === 'string' ? obj.trigger.trim() : '';
  const text = typeof obj.text === 'string' ? obj.text.trim() : '';
  const label = typeof obj.label === 'string' ? obj.label.trim() : '';
  if (!rawTrigger || !text) return null;

  const cleanTrigger = rawTrigger.replace(/^\[|\]$/g, '');
  const tag = label ? `[${cleanTrigger}:${label}]` : `[${cleanTrigger}]`;
  return `${tag} ${text}`;
}

export function exportScriptToJson(script: ScriptConfig): string {
  const { cues } = parseScript(script.rawScript);
  return JSON.stringify(
    {
      examType: script.examType,
      defaultLanguage: script.defaultLanguage,
      preferredVoiceURI: script.preferredVoiceURI,
      rawScript: script.rawScript,
      cues: cues.map((c) => ({
        trigger: c.triggerTag,
        label: c.label,
        text: c.templateText,
      })),
    },
    null,
    2,
  );
}
