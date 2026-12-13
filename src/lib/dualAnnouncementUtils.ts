import type { ExamItem, ParsedCue, ResolvedLanguage, TimerSession } from '../types';
import {
  formatExamBoardLabels,
  formatSpokenSubjectName,
  formatSpokenTime,
  getCalculatorPolicy,
  isCalculatorMismatch,
} from './languageUtils';
import { substitutePlaceholders } from './scriptParser';
import { getTimerMetrics } from './timerEngine';

export interface SmartDualAnnouncement {
  /** Final text (including inline [PAUSE:Xs] tags) ready for TTS */
  resolvedText: string;
  /** Non-null ONLY when the entire announcement applies exclusively to one exam in Dual Mode */
  targetSubject: string | null;
  /** True when both boards were handled in a single smart combined announcement */
  coveredBothBoards: boolean;
}

export function formatBoardTargetBadge(exam: ExamItem): string {
  const { formLabel, subjectLabel } = formatExamBoardLabels(exam);
  return formLabel ? `${formLabel} · ${subjectLabel}` : subjectLabel;
}

export function isE4BelongingsCue(cue: ParsedCue): boolean {
  if (cue.triggerKind !== 'MANUAL') return false;
  return /E\.4|belonging|檢查個人物品/i.test(cue.label) ||
    /mobile phone|手提電話/i.test(cue.templateText);
}

export function isE6DeskItemsCue(cue: ParsedCue): boolean {
  if (cue.triggerKind !== 'MANUAL') return false;
  return (
    cue.templateText.includes('{materials}') ||
    /E\.6.*(desk|item|核對試卷)/i.test(cue.label)
  );
}

export function isDismissalCue(cue: ParsedCue): boolean {
  return (
    cue.stage === 'post' ||
    /G\.5|dismiss|離場/i.test(cue.label)
  );
}

export function haveSameWritingEnd(
  session1: TimerSession,
  exam1: ExamItem | null,
  session2: TimerSession | null,
  exam2: ExamItem | null,
): boolean {
  if (!exam1 || !exam2 || !session2) return true;
  if (session1.writingEndMs !== null && session2.writingEndMs !== null) {
    return Math.abs(session1.writingEndMs - session2.writingEndMs) <= 1500;
  }
  return exam1.duration === exam2.duration && exam1.readingTime === exam2.readingTime;
}

/**
 * Returns a short badge label indicating how a cue behaves in Dual Mode
 * (e.g., "Split Calc", "Split Items", "2 End Times", or null for normal shared/single cues).
 */
export function getDualCueHintBadge(params: {
  cue: ParsedCue;
  board: 1 | 2;
  dualMode: boolean;
  exam1: ExamItem | null;
  exam2: ExamItem | null;
  session1: TimerSession;
  session2: TimerSession | null;
  lang1: ResolvedLanguage;
  lang2: ResolvedLanguage;
}): string | null {
  const { cue, board, dualMode, exam1, exam2, session1, session2, lang1, lang2 } = params;
  if (!dualMode || !exam1 || !exam2 || !session2) return null;

  if (lang1 !== lang2) {
    return board === 1 ? 'Board 1 Only' : 'Board 2 Only';
  }

  const sameEnd = haveSameWritingEnd(session1, exam1, session2, exam2);

  if (isE4BelongingsCue(cue) && isCalculatorMismatch(exam1, exam2)) {
    return 'Both · Split Calc';
  }
  if (
    isE6DeskItemsCue(cue) &&
    exam1.materials.trim() &&
    exam2.materials.trim() &&
    exam1.materials.trim() !== exam2.materials.trim()
  ) {
    return 'Both · Split Items';
  }
  if (cue.triggerKind === 'START' && !sameEnd) {
    return 'Both · 2 End Times';
  }
  if (
    !sameEnd &&
    (cue.triggerKind === 'REMAIN' || cue.triggerKind === 'END' || isDismissalCue(cue))
  ) {
    return board === 1 ? 'Board 1 Only' : 'Board 2 Only';
  }
  if (
    cue.triggerKind === 'READING_START' &&
    exam1.readingTime !== exam2.readingTime
  ) {
    return board === 1 ? 'Board 1 Only' : 'Board 2 Only';
  }

  return null;
}

/**
 * Builds a smart announcement for either Single Mode or Dual-Board Mode:
 * - In Dual Mode, defaults to addressing BOTH exams without redundant subject prefixes.
 * - ONLY calls attention to specific exam(s) when a rule, desk material, or finish time differs:
 *   - E.4 with opposite calculator policies -> ONE unified E.4 calling attention ONLY for the calculator rule.
 *   - E.6 with different desk materials -> ONE unified E.6 calling attention ONLY for the differing materials.
 *   - E.7 [START] with different finish times -> ONE unified [START] calling attention ONLY for the 2 finish times.
 *   - [REMAIN-X] / [END] / G.5 Dismissal when finish times differ -> prefixed + targeted strictly to the active board.
 */
export function buildSmartAnnouncement(params: {
  cue: ParsedCue;
  board: 1 | 2;
  dualMode: boolean;
  exam1: ExamItem;
  exam2: ExamItem | null;
  session1: TimerSession;
  session2: TimerSession | null;
  lang1: ResolvedLanguage;
  lang2: ResolvedLanguage;
  nowMs: number;
  clockFormat: '24h' | '12h';
}): SmartDualAnnouncement {
  const {
    cue,
    board,
    dualMode,
    exam1,
    exam2,
    session1,
    session2,
    lang1,
    lang2,
    nowMs,
    clockFormat,
  } = params;

  const targetExam = board === 2 && exam2 ? exam2 : exam1;
  const targetSession = board === 2 && session2 ? session2 : session1;
  const targetLang = board === 2 && exam2 ? lang2 : lang1;

  const renderFor = (
    ex: ExamItem,
    sess: TimerSession,
    lg: ResolvedLanguage,
    companionEx: ExamItem | null = null,
  ) => {
    const m = getTimerMetrics(sess, ex, nowMs);
    const startTimeMs = m.displayStartTimeMs ?? nowMs;
    const endTimeMs = m.displayEndTimeMs ?? nowMs + ex.duration * 60_000;
    return {
      text: substitutePlaceholders(cue.templateText, {
        exam: ex,
        companionExam: companionEx,
        startTimeMs,
        endTimeMs,
        currentTimeMs: nowMs,
        resolvedLanguage: lg,
        clockFormat,
      }),
      startTimeMs,
      endTimeMs,
    };
  };

  const renderedTarget = renderFor(targetExam, targetSession, targetLang);

  // Single Mode (or Dual Mode without a second exam)
  if (!dualMode || !exam2 || !session2) {
    return {
      resolvedText: renderedTarget.text,
      targetSubject: null,
      coveredBothBoards: false,
    };
  }

  const companionExam = board === 2 ? exam1 : exam2;
  const renderedShared = renderFor(targetExam, targetSession, targetLang, companionExam);

  const prefixSingle = (text: string, ex: ExamItem, lg: ResolvedLanguage): SmartDualAnnouncement => {
    const spoken = formatSpokenSubjectName(ex, lg);
    const prefix =
      lg === 'en' ? `Attention ${spoken} candidates. ` : `${spoken}考生請留意。`;
    return {
      resolvedText: `${prefix}${text}`,
      targetSubject: formatBoardTargetBadge(ex),
      coveredBothBoards: false,
    };
  };

  // Mixed-language room: target each board separately in its own language
  if (lang1 !== lang2) {
    return prefixSingle(renderedTarget.text, targetExam, targetLang);
  }

  const lang = lang1;
  const name1 = formatSpokenSubjectName(exam1, lang);
  const name2 = formatSpokenSubjectName(exam2, lang);
  const sameEnd = haveSameWritingEnd(session1, exam1, session2, exam2);

  // 1. E.4 Checking Belongings — ONLY split the calculator rule when policies actually conflict
  if (isE4BelongingsCue(cue)) {
    if (!isCalculatorMismatch(exam1, exam2)) {
      return {
        resolvedText: renderedShared.text,
        targetSubject: null,
        coveredBothBoards: true,
      };
    }

    const calcExam = getCalculatorPolicy(exam1) === 'allowed' ? exam1 : exam2;
    const noCalcExam = calcExam.id === exam1.id ? exam2 : exam1;
    const calcName = formatSpokenSubjectName(calcExam, lang);
    const noCalcName = formatSpokenSubjectName(noCalcExam, lang);

    const splitCalcClause =
      lang === 'en'
        ? `Attention ${calcName} candidates: if you intend to use a calculator during the examination, put the calculator on your desk. Remove the calculator cover and place it inside your bag or under the chair. Check your calculator now to make sure that no writings or markings have been made on the calculator. [PAUSE:3] Attention ${noCalcName} candidates: please note that no calculators are permitted for your examination. If you have brought a calculator, place it inside your bag.`
        : `${calcName}考生請留意，如你需要在考試中使用計算機，請將計算機放在桌上，除下計算機蓋放進手提包內或座椅下，並檢查計算機沒有任何字跡。[PAUSE:3] ${noCalcName}考生請留意，是次考試不可使用計算機，如帶備計算機請放進手提包內。`;

    const calcAllowRegex =
      /If you intend to use a calculator[\s\S]*?on the calculator\./i;
    const noCalcRegex =
      /Please note that no calculators are permitted[\s\S]*?inside your bag\./i;

    let merged = renderedShared.text;
    if (calcAllowRegex.test(merged)) {
      merged = merged.replace(calcAllowRegex, splitCalcClause);
    } else if (noCalcRegex.test(merged)) {
      merged = merged.replace(noCalcRegex, splitCalcClause);
    } else {
      merged = `${splitCalcClause} [PAUSE:3] ${merged}`;
    }

    return {
      resolvedText: merged,
      targetSubject: null,
      coveredBothBoards: true,
    };
  }

  // 2. E.6 Check Desk Items — ONLY call attention when desk materials actually differ
  if (isE6DeskItemsCue(cue)) {
    const mat1 = exam1.materials.trim();
    const mat2 = exam2.materials.trim();
    if (!mat1 || !mat2 || mat1 === mat2) {
      return {
        resolvedText: renderedShared.text,
        targetSubject: null,
        coveredBothBoards: true,
      };
    }

    const splitMaterialsClause =
      lang === 'en'
        ? `Attention ${name1} candidates: you should have on your desk ${mat1}. [PAUSE:2] Attention ${name2} candidates: you should have on your desk ${mat2}.`
        : `${name1}考生請留意，你桌上應有${mat1}。[PAUSE:2] ${name2}考生請留意，你桌上應有${mat2}。`;

    const enDeskRegex = /You should have on your desk[^.]*\./i;
    const zhDeskRegex = /每一學生桌上應有[^。]*。/;

    let merged = renderedShared.text;
    if (lang === 'en' && enDeskRegex.test(merged)) {
      merged = merged.replace(enDeskRegex, splitMaterialsClause);
    } else if (lang !== 'en' && zhDeskRegex.test(merged)) {
      merged = merged.replace(zhDeskRegex, splitMaterialsClause);
    } else {
      merged = `${splitMaterialsClause} [PAUSE:2] ${merged}`;
    }

    return {
      resolvedText: merged,
      targetSubject: null,
      coveredBothBoards: true,
    };
  }

  // 3. E.7 [START] — Address BOTH exams; ONLY call attention for differing finishing times
  if (cue.triggerKind === 'START') {
    if (sameEnd) {
      return {
        resolvedText: renderedShared.text,
        targetSubject: null,
        coveredBothBoards: true,
      };
    }

    const r1 = renderFor(exam1, session1, lang, exam2);
    const r2 = renderFor(exam2, session2, lang, exam1);
    const endSpoken1 = formatSpokenTime(r1.endTimeMs, lang, clockFormat);
    const endSpoken2 = formatSpokenTime(r2.endTimeMs, lang, clockFormat);

    const splitEndClause =
      lang === 'en'
        ? `Attention ${name1} candidates: your finishing time is ${endSpoken1}. Attention ${name2} candidates: your finishing time is ${endSpoken2}.`
        : `${name1}考生請留意，考試的完結時間為${endSpoken1}。${name2}考生請留意，考試的完結時間為${endSpoken2}。`;

    const enEndRegex = /The finishing time is[^.]*\./i;
    const zhEndRegex = /考試的完結時間為[^。]*。/;

    let merged = r1.text;
    if (lang === 'en' && enEndRegex.test(merged)) {
      merged = merged.replace(enEndRegex, splitEndClause);
    } else if (lang !== 'en' && zhEndRegex.test(merged)) {
      merged = merged.replace(zhEndRegex, splitEndClause);
    } else {
      merged = `${r1.text} ${splitEndClause}`;
    }

    return {
      resolvedText: merged,
      targetSubject: null,
      coveredBothBoards: true,
    };
  }

  // 4. [READING_START] — Shared if both have the same reading time; targeted if reading times differ
  if (cue.triggerKind === 'READING_START') {
    if (exam1.readingTime === exam2.readingTime) {
      return {
        resolvedText: renderedShared.text,
        targetSubject: null,
        coveredBothBoards: true,
      };
    }
    return prefixSingle(renderedTarget.text, targetExam, targetLang);
  }

  // 5. [REMAIN-X], [END], and G.5 Dismissal — Shared when finish times match; targeted ONLY when finish times differ
  if (
    cue.triggerKind === 'REMAIN' ||
    cue.triggerKind === 'END' ||
    isDismissalCue(cue)
  ) {
    if (sameEnd) {
      return {
        resolvedText: renderedShared.text,
        targetSubject: null,
        coveredBothBoards: true,
      };
    }
    return prefixSingle(renderedTarget.text, targetExam, targetLang);
  }

  // 6. All other shared cues (E.5 Distribute Papers, [PRE-1] Check Pages, custom shared MANUAL cues)
  return {
    resolvedText: renderedShared.text,
    targetSubject: null,
    coveredBothBoards: true,
  };
}
