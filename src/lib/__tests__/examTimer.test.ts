import { describe, expect, it } from 'vitest';
import {
  computeMinutesBetween,
  exportExamsToCsv,
  normalizeExcelDate,
  normalizeExcelTime,
  parseExamsCsv,
} from '../csvParser';
import {
  classifyExamMaterialKind,
  exportScriptToJson,
  importScriptFileContent,
  parseScript,
  parseSpeechSegments,
  resolvePaperTerminology,
  stripPauseTagsForDisplay,
  substitutePlaceholders,
} from '../scriptParser';
import {
  addMinutesToScheduleTime,
  findConcurrentExam,
  formatClockTime,
  formatExamBoardLabels,
  formatSpokenSubjectName,
  formatSpokenTime,
  formatWyhkDate,
  isCalculatorMismatch,
  resolveExamLanguage,
} from '../languageUtils';
import { buildSmartAnnouncement, getDualCueHintBadge } from '../dualAnnouncementUtils';
import {
  AnnouncementController,
  resolveVoiceForExam,
  splitTextIntoSpeechChunks,
} from '../speechEngine';
import {
  adjustSessionTime,
  createIdleSession,
  getTimerMetrics,
  pauseSession,
  resumeSession,
  startExamSession,
  syncLateSecondarySession,
  tickSession,
  wouldAdjustmentEndSession,
} from '../timerEngine';
import {
  applyQuickExamEdit,
  formatDocumentTitle,
  formatPausedDuration,
  formatRelativeCountdown,
  getLocalIsoDate,
  getNextCleanScheduleStartMs,
  getNextRecommendedCueId,
  getPreExamLeadMinutes,
  resolveAutoScheduleStart,
  shouldDefaultToClockSchedule,
} from '../uxHelpers';
import {
  buildPreconfiguredOfflineHtml,
  clearLiveSession,
  exportBackupJson,
  loadDeviceVenue,
  loadLiveSession,
  mergeHostedConfigUpdate,
  saveDeviceVenue,
  saveLiveSession,
  validateAndNormalizeBackup,
} from '../storage';
import {
  buildVenueSessionsForDay,
  examMatchesVenue,
  expandVenueString,
  extractVenueGroups,
  findActiveVenuesOnDate,
  findNextDateForVenue,
  getSessionTimeStatus,
  getVenueFloorLabel,
  getVenueMapColumn,
  getVenueRoomCode,
  isSpeakingExam,
  pickRecommendedSessionForTime,
} from '../venueUtils';
import {
  CHINESE_WRITTEN_SCRIPT,
  createStarterAppData,
  DEFAULT_VOICE_SETTINGS,
  STANDARD_WRITTEN_SCRIPT,
  STARTER_EXAMS,
  STARTER_SCRIPTS,
} from '../../data/starterData';
import type { ExamItem } from '../../types';

function makeVoice(name: string, lang: string, localService = true): SpeechSynthesisVoice {
  return {
    voiceURI: `${name}-${lang}-${localService ? 'local' : 'online'}`,
    name,
    lang,
    localService,
    default: false,
  };
}

describe('WYHK 2026-27 Mid-Year Timetable Integrity (F1–F5)', () => {
  it('contains all 91 official timed papers across F1–F5 with accurate Start/End durations (excluding Speaking & Oral)', () => {
    expect(STARTER_EXAMS).toHaveLength(91);
    expect(STARTER_EXAMS.some((e) => isSpeakingExam(e))).toBe(false);

    const byForm = (form: string) => STARTER_EXAMS.filter((e) => e.form === form);
    expect(byForm('F1')).toHaveLength(16);
    expect(byForm('F2')).toHaveLength(16);
    expect(byForm('F3')).toHaveLength(17);
    expect(byForm('F4')).toHaveLength(20);
    expect(byForm('F5')).toHaveLength(22);

    for (const exam of STARTER_EXAMS) {
      const computed = computeMinutesBetween(exam.scheduledStart, exam.scheduledEnd);
      expect(computed, `${exam.subject} (${exam.scheduledStart}-${exam.scheduledEnd})`).toBe(
        exam.duration,
      );
      expect(
        STARTER_SCRIPTS.some((s) => s.examType === exam.examType),
        `Missing script for examType "${exam.examType}" on ${exam.subject}`,
      ).toBe(true);
    }
  });

  it('enforces Handbook Section D (No Calculator for F1 Maths) and Putonghua-only zh-CN routing', () => {
    const f1Maths = STARTER_EXAMS.filter((e) => e.form === 'F1' && e.subject.includes('Maths'));
    expect(f1Maths).toHaveLength(2);
    for (const m of f1Maths) {
      expect(m.examType).toBe('English Written (No Calculator)');
    }

    const f2Maths = STARTER_EXAMS.filter((e) => e.form === 'F2' && e.subject.includes('Maths'));
    expect(f2Maths).toHaveLength(2);
    for (const m of f2Maths) {
      expect(m.examType).toBe('English Written (Calculator)');
    }

    const chineseScript = STARTER_SCRIPTS.find((s) => s.examType === 'Chinese Written')!;
    for (const exam of STARTER_EXAMS) {
      const resolved = resolveExamLanguage(exam, chineseScript);
      if (exam.subject.includes('Putonghua')) {
        expect(resolved, exam.subject).toBe('zh-CN');
      } else {
        expect(resolved, exam.subject).not.toBe('zh-CN');
      }
    }
  });
});

describe('CSV Import & Export', () => {
  it('parses full timetable CSV and auto-computes duration from start_time/end_time when omitted', () => {
    const csv = [
      'form,date,exam_day,start_time,end_time,subject,duration,reading_time,venue,exam_type,language,materials,notes',
      'F1,2026-12-17,Day 13,08:15,09:45,Physics Paper 1,,0,"Hall, Zone 1",English Written (Calculator),en,"Answer Book, Graph Paper",Calc allowed',
      'F2,2026-12-17,Day 13,10:00,10:45,Putonghua (Written),45,5,Rm 2W,Chinese Written,zh-CN,Answer Sheet,PTH',
    ].join('\n');

    const res = parseExamsCsv(csv);
    expect(res.errors).toHaveLength(0);
    expect(res.exams).toHaveLength(2);
    expect(res.exams[0]).toMatchObject({
      form: 'F1',
      examDate: '2026-12-17',
      examDay: 'Day 13',
      scheduledStart: '08:15',
      scheduledEnd: '09:45',
      subject: 'Physics Paper 1',
      duration: 90,
      venue: 'Hall, Zone 1',
      materials: 'Answer Book, Graph Paper',
      language: 'en',
    });
    expect(res.exams[1]).toMatchObject({
      subject: 'Putonghua (Written)',
      readingTime: 5,
      language: 'zh-CN',
    });
  });

  it('parses minimal 4-column CSV and round-trips Excel UTF-8 export cleanly', () => {
    const csv = [
      'subject,exam_type,duration,reading_time',
      'Chemistry Paper 1,English Written (Calculator),75,0',
      'Broken Exam,English Written (Calculator),-10,0',
    ].join('\n');

    const res = parseExamsCsv(csv);
    expect(res.exams).toHaveLength(1);
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0]).toContain('Broken Exam');

    const roundTrip = parseExamsCsv(exportExamsToCsv(res.exams));
    expect(roundTrip.errors).toHaveLength(0);
    expect(roundTrip.exams[0].subject).toBe('Chemistry Paper 1');
  });
});

describe('Script Parser, Placeholders & Inline Pauses', () => {
  it('parses starter WYHK English Calculator script with zero warnings and accurate stages', () => {
    const parsed = parseScript(STANDARD_WRITTEN_SCRIPT);
    expect(parsed.warnings).toHaveLength(0);
    expect(parsed.cues.map((c) => c.triggerTag)).toEqual([
      '[MANUAL]',
      '[MANUAL]',
      '[MANUAL]',
      '[PRE-1]',
      '[START]',
      '[REMAIN-15]',
      '[REMAIN-5]',
      '[END]',
      '[MANUAL]',
    ]);
    expect(parsed.cues[0].stage).toBe('pre');
    expect(parsed.cues[8].stage).toBe('post');
  });

  it('substitutes all placeholders with language-aware start/end time formatting', () => {
    const startMs = new Date(2026, 11, 10, 8, 15, 0).getTime();
    const endMs = new Date(2026, 11, 10, 9, 30, 0).getTime();

    const f1Math = STARTER_EXAMS.find((e) => e.subject === 'F1 Maths. 1 (Conventional)')!;
    const enResolved = substitutePlaceholders(
      'This is {subject} ({exam_type}), {duration} min. Start: {start_time}, End: {end_time}. Items: {materials}.',
      {
        exam: f1Math,
        startTimeMs: startMs,
        endTimeMs: endMs,
        currentTimeMs: startMs,
        resolvedLanguage: 'en',
        clockFormat: '24h',
      },
    );
    expect(enResolved).toContain('F1 Maths. 1 (Conventional)');
    expect(enResolved).toContain('08:15');
    expect(enResolved).toContain('09:30');
    expect(enResolved).toContain('one Question-Answer Book');

    // WYHK Style Guide Section 6.1 formatting checks
    expect(formatClockTime(startMs, '12h', false)).toBe('8:15 am');
    expect(formatWyhkDate('2026-12-03')).toBe('3 Dec 2026');
    expect(formatWyhkDate('2026-12-03', true)).toBe('3 Dec');

    // Exam board label formatting & concurrent venue auto-pairing
    expect(formatExamBoardLabels(f1Math)).toEqual({
      formLabel: 'Form 1',
      subjectLabel: 'Maths. 1 (Conventional)',
    });
    const f1Geo = STARTER_EXAMS.find((e) => e.subject === 'F1 Geography')!;
    const pairedF1Geo = findConcurrentExam(f1Geo, STARTER_EXAMS);
    expect(pairedF1Geo?.subject).toBe('F2 Ignatian Values Education');

    const f4Chin1 = STARTER_EXAMS.find((e) => e.subject === 'F4 Chin. 1 (Reading)')!;
    const pairedF4Chin = findConcurrentExam(f4Chin1, STARTER_EXAMS);
    expect(pairedF4Chin?.subject).toBe('F4 NCS Chin. 1 (Reading)');

    const f5Chin1 = STARTER_EXAMS.find((e) => e.subject === 'F5 Chin. 1 (Reading)')!;
    expect(findConcurrentExam(f5Chin1, STARTER_EXAMS)).toBeNull();

    const f1Chin = STARTER_EXAMS.find((e) => e.subject === 'F1 Chin. 1 (Reading)')!;
    const zhResolved = substitutePlaceholders(
      '根據時鐘，現在時間是{start_time}。考試的完結時間為{end_time}。桌上應有{materials}。',
      {
        exam: f1Chin,
        startTimeMs: startMs,
        endTimeMs: endMs,
        currentTimeMs: startMs,
        resolvedLanguage: 'zh-HK',
        clockFormat: '24h',
      },
    );
    expect(zhResolved).toBe('根據時鐘，現在時間是8時15分。考試的完結時間為9時30分。桌上應有試題答題簿一本。');
  });

  it('dynamically adapts {paper}, {papers}, {paper_and_answer}, and {answer_book} to Question-Answer Book vs Question Paper (Single & Dual Mode)', () => {
    expect(classifyExamMaterialKind('one Question-Answer Book')).toBe('qab');
    expect(classifyExamMaterialKind('one Question-Answer Book and one Rough Work Sheet')).toBe('qab');
    expect(classifyExamMaterialKind('試題答題簿一本')).toBe('qab');
    expect(classifyExamMaterialKind('試題答題簿一本及閱讀能力考材一本')).toBe('qab');
    expect(
      classifyExamMaterialKind('a question paper, one Multiple-Choice Answer Sheet and one Rough Work Sheet'),
    ).toBe('qp_mc');
    expect(classifyExamMaterialKind('試卷一份及寫作答題簿一本')).toBe('qp_book');
    expect(classifyExamMaterialKind('試卷一份及答題紙一張')).toBe('qp_sheet');
    expect(classifyExamMaterialKind('試卷一份及作答紙／答題簿')).toBe('qp_general');
    expect(classifyExamMaterialKind('one Dictation Answer Sheet')).toBe('sheet_only');
    expect(classifyExamMaterialKind('')).toBe('generic');

    const tStart = new Date(2026, 11, 10, 8, 15, 0).getTime();
    const enCues = parseScript(STANDARD_WRITTEN_SCRIPT).cues;
    const zhCues = parseScript(CHINESE_WRITTEN_SCRIPT).cues;

    // 1. English Question-Answer Book exam (F1 Geography): ZERO "question paper" anywhere in E.5, E.6, PRE-1, REMAIN-5, END
    const f1Geo = STARTER_EXAMS.find((e) => e.subject === 'F1 Geography')!;
    const sGeo = startExamSession(f1Geo, tStart, { cues: enCues }).session;
    const renderEn = (cueLabelMatch: string, ex: ExamItem, sess = sGeo, companion: ExamItem | null = null) => {
      const cue = enCues.find((c) => c.label.includes(cueLabelMatch))!;
      return buildSmartAnnouncement({
        cue,
        board: 1,
        dualMode: Boolean(companion),
        exam1: ex,
        exam2: companion,
        session1: sess,
        session2: companion ? startExamSession(companion, tStart, { cues: enCues }).session : null,
        lang1: 'en',
        lang2: 'en',
        nowMs: tStart,
        clockFormat: '12h',
      }).resolvedText;
    };

    const geoE5 = renderEn('E.5', f1Geo);
    const geoE6 = renderEn('E.6 Check Desk Items', f1Geo);
    const geoPre1 = renderEn('E.6 Check Pages', f1Geo);
    const geoRem5 = renderEn('G.1 5 Min Remaining', f1Geo);
    const geoEnd = renderEn('G.2 Stop Working', f1Geo);

    for (const txt of [geoE5, geoE6, geoPre1, geoRem5, geoEnd]) {
      expect(txt.toLowerCase()).not.toContain('question paper');
    }
    expect(geoE5).toContain('The Question-Answer Books will be distributed now.');
    expect(geoE5).toContain('Do not turn over your Question-Answer Books');
    expect(geoE6).toContain('You should have on your desk one Question-Answer Book.');
    expect(geoE6).toContain('Do not turn over the question-answer book');
    expect(geoPre1).toContain('Check your question-answer book');
    expect(geoPre1).toContain('front cover of the question-answer book.');
    expect(geoRem5).toContain('on the question-answer book, as well as any supplementary answer sheets.');
    expect(geoEnd).toContain('Close your question-answer book.');
    expect(geoEnd).toContain('put them in your question-answer book.');

    // 2. English Question Paper + Multiple-Choice Answer Sheet (F1 Maths. 2)
    const f1Mc = STARTER_EXAMS.find((e) => e.subject === 'F1 Maths. 2 (Multiple Choice)')!;
    const mcE5 = renderEn('E.5', f1Mc);
    const mcE6 = renderEn('E.6 Check Desk Items', f1Mc);
    const mcPre1 = renderEn('E.6 Check Pages', f1Mc);
    const mcEnd = renderEn('G.2 Stop Working', f1Mc);
    expect(mcE5).toContain('The Question Papers will be distributed now.');
    expect(mcE6).toContain('Do not turn over the question paper');
    expect(mcPre1).toContain('front cover of the question paper and Multiple-Choice Answer Sheet.');
    expect(mcEnd).toContain('Close your question paper and Multiple-Choice Answer Sheet.');

    // 3. Chinese Question-Answer Book (F1 Chin. 1 Reading) vs Separate Paper + Answer Book (F4 Chin. 2 Writing) vs Putonghua
    const renderZh = (cueLabelMatch: string, ex: ExamItem, lg: 'zh-HK' | 'zh-CN' = 'zh-HK') => {
      const cue = zhCues.find((c) => c.label.includes(cueLabelMatch))!;
      return buildSmartAnnouncement({
        cue,
        board: 1,
        dualMode: false,
        exam1: ex,
        exam2: null,
        session1: startExamSession(ex, tStart, { cues: zhCues }).session,
        session2: null,
        lang1: lg,
        lang2: lg,
        nowMs: tStart,
        clockFormat: '12h',
      }).resolvedText;
    };

    const f1Chin1 = STARTER_EXAMS.find((e) => e.subject === 'F1 Chin. 1 (Reading)')!;
    expect(renderZh('E.5', f1Chin1)).toContain('現在分發試題答題簿。');
    expect(renderZh('E.6 核對試卷', f1Chin1)).toContain('學生切勿翻閱桌上的試題答題簿。');
    expect(renderZh('E.6 檢查頁數', f1Chin1)).toContain('在試題答題簿封面之適當位置');
    expect(renderZh('G.1 尚餘 5 分鐘', f1Chin1)).toContain('檢查試題答題簿，以及所有補充答題紙');
    expect(renderZh('G.2 停止作答', f1Chin1)).toContain('合上試題答題簿。');
    expect(renderZh('G.2 停止作答', f1Chin1)).toContain('將補充答題紙放入試題答題簿內。');

    const f4Chin2 = STARTER_EXAMS.find((e) => e.subject === 'F4 Chin. 2 (Writing)')!;
    expect(renderZh('E.5', f4Chin2)).toContain('現在分發試卷。');
    expect(renderZh('E.6 檢查頁數', f4Chin2)).toContain('在試卷及答題簿封面之適當位置');
    expect(renderZh('G.2 停止作答', f4Chin2)).toContain('合上試卷及答題簿。');
    expect(renderZh('G.2 停止作答', f4Chin2)).toContain('將補充答題紙放入答題簿內。');

    const f1Pth = STARTER_EXAMS.find((e) => e.subject === 'F1 Putonghua (Written)')!;
    expect(renderZh('E.6 檢查頁數', f1Pth, 'zh-CN')).toContain('在試卷及答題紙封面之適當位置');
    expect(renderZh('G.2 停止作答', f1Pth, 'zh-CN')).toContain('合上試卷及答題紙。');

    // 4. Dual Mode with MIXED paper kinds (QAB + Question Paper MC) uses inclusive phrasing
    const mixedE5 = renderEn('E.5', f1Geo, sGeo, f1Mc);
    const mixedE6 = renderEn('E.6 Check Desk Items', f1Geo, sGeo, f1Mc);
    const mixedPre1 = renderEn('E.6 Check Pages', f1Geo, sGeo, f1Mc);
    expect(mixedE5).toContain('The examination papers will be distributed now.');
    expect(mixedE6).toContain('Do not turn over the examination paper');
    expect(mixedPre1).toContain('front cover of the question paper, question-answer book and answer sheet.');

    // Dual Mode with SAME QAB kind (F1 Geography + F2 IVE) keeps crisp Question-Answer Book phrasing
    const f2Ive = STARTER_EXAMS.find((e) => e.subject === 'F2 Ignatian Values Education')!;
    expect(renderEn('E.5', f1Geo, sGeo, f2Ive)).toContain('The Question-Answer Books will be distributed now.');
    expect(resolvePaperTerminology('試題答題簿一本', 'zh-HK', '試卷一份及寫作答題簿一本').paper).toBe(
      '試卷或試題答題簿',
    );

    // 5. Empty materials fallback produces natural complete English & Chinese phrasing
    const blankMatExam: ExamItem = { ...f1Geo, materials: '' };
    const blankE6 = substitutePlaceholders('You should have on your desk {materials}.', {
      exam: blankMatExam,
      startTimeMs: tStart,
      endTimeMs: tStart + 60 * 60_000,
      currentTimeMs: tStart,
      resolvedLanguage: 'en',
      clockFormat: '12h',
    });
    expect(blankE6).toBe('You should have on your desk a question paper and an answer sheet.');
  });

  it('extracts inline [PAUSE:Xs] segments and strips tags for display banner', () => {
    const text = 'Stop working. [PAUSE:10] Close your paper. [PAUSE:3] Insert sheets.';
    const segments = parseSpeechSegments(text);
    expect(segments).toEqual([
      { type: 'speak', text: 'Stop working.' },
      { type: 'pause', seconds: 10 },
      { type: 'speak', text: 'Close your paper.' },
      { type: 'pause', seconds: 3 },
      { type: 'speak', text: 'Insert sheets.' },
    ]);
    expect(stripPauseTagsForDisplay(text)).toBe('Stop working. Close your paper. Insert sheets.');
  });

  it('supports .json and .txt script import/export round-trip', () => {
    const json = exportScriptToJson(STARTER_SCRIPTS[0]);
    const imported = importScriptFileContent(json, 'standard.json', 'Fallback');
    expect(imported.examType).toBe('English Written (Calculator)');
    expect(imported.defaultLanguage).toBe('en');
    expect(parseScript(imported.rawScript).cues.length).toBeGreaterThanOrEqual(8);
  });
});

describe('Language & Voice Resolution (Putonghua only for Putonghua exams)', () => {
  const mockVoices = [
    makeVoice('Microsoft George', 'en-GB'),
    makeVoice('Microsoft HiuGaai', 'zh-HK'),
    makeVoice('Microsoft Xiaoxiao', 'zh-CN'),
  ];
  const chineseScript = STARTER_SCRIPTS.find((s) => s.examType === 'Chinese Written')!;

  it('uses Cantonese (zh-HK) for regular Chinese exams and Putonghua (zh-CN) only for Putonghua exams', () => {
    const f1Chin = STARTER_EXAMS.find((e) => e.subject === 'F1 Chin. 1 (Reading)')!;
    const f1Pth = STARTER_EXAMS.find((e) => e.subject === 'F1 Putonghua (Written)')!;
    const regularChinese: ExamItem = { ...f1Chin, language: 'auto' };
    const putonghuaAuto: ExamItem = { ...f1Pth, language: 'auto' };

    const langChi = resolveExamLanguage(regularChinese, chineseScript);
    const langPth = resolveExamLanguage(putonghuaAuto, chineseScript);

    expect(langChi).toBe('zh-HK');
    expect(langPth).toBe('zh-CN');

    const scriptWithCantoneseVoice = {
      ...chineseScript,
      preferredVoiceURI: mockVoices[1].voiceURI,
    };

    const chiVoice = resolveVoiceForExam({
      voices: mockVoices,
      resolvedLanguage: langChi,
      exam: regularChinese,
      script: scriptWithCantoneseVoice,
      voiceSettings: DEFAULT_VOICE_SETTINGS,
    });
    expect(chiVoice.voice?.lang).toBe('zh-HK');

    const pthVoice = resolveVoiceForExam({
      voices: mockVoices,
      resolvedLanguage: langPth,
      exam: putonghuaAuto,
      script: scriptWithCantoneseVoice,
      voiceSettings: DEFAULT_VOICE_SETTINGS,
    });
    expect(pthVoice.voice?.lang).toBe('zh-CN');
  });

  it('keeps complete sentences unbroken and splits oversized cloud-voice sentences cleanly at commas', () => {
    const enCues = parseScript(STANDARD_WRITTEN_SCRIPT).cues;
    const enChunksCloud = splitTextIntoSpeechChunks(
      stripPauseTagsForDisplay(enCues[0].templateText),
      'en',
      false,
    );
    expect(enChunksCloud.length).toBeGreaterThan(3);
    for (const c of enChunksCloud) {
      expect(c.length).toBeLessThanOrEqual(200);
    }

    const zhCues = parseScript(CHINESE_WRITTEN_SCRIPT).cues;
    const zhChunksCloud = splitTextIntoSpeechChunks(
      stripPauseTagsForDisplay(zhCues[0].templateText),
      'zh-HK',
      false,
    );
    expect(zhChunksCloud.length).toBeGreaterThan(3);
    for (const c of zhChunksCloud) {
      expect(c.length).toBeLessThanOrEqual(55);
    }

    // Normal 40-char Chinese sentence stays completely unbroken (no mid-sentence stop!)
    const normalZh = '如你帶備任何電子器材或任何可發出聲響的物品，一律必須關掉及放在手提包內或座椅下。';
    expect(splitTextIntoSpeechChunks(normalZh, 'zh-HK', false)).toEqual([normalZh]);

    // Local OS voices keep even the 75-char penalty sentence completely unbroken
    const longPenaltyZh =
      '考生請留意，派發試卷後，若在你的桌上、抽屜內、身上或衣服內發現任何違規物品，或在開考後，你被發現未有關掉電子器材，你將被扣分、降級，甚至取消全部考試成績。';
    expect(splitTextIntoSpeechChunks(longPenaltyZh, 'zh-HK', true)).toEqual([longPenaltyZh]);

    // Cloud voices split the 75-char sentence into 2 balanced clauses at a natural comma
    const cloudSplit = splitTextIntoSpeechChunks(longPenaltyZh, 'zh-HK', false);
    expect(cloudSplit).toHaveLength(2);
    expect(cloudSplit[0].endsWith('，')).toBe(true);
    expect(cloudSplit.join('')).toBe(longPenaltyZh);

    // Chinese E.7 START script splits cleanly per complete sentence so trailing words are never clipped
    const zhStartText = '根據時鐘，現在時間是上午12時40分。考試的完結時間為上午1時40分。考生可以開始作答。';
    const zhStartChunks = splitTextIntoSpeechChunks(zhStartText, 'zh-HK', false);
    expect(zhStartChunks).toEqual([
      '根據時鐘，現在時間是上午12時40分。',
      '考試的完結時間為上午1時40分。',
      '考生可以開始作答。',
    ]);

    // Chinese E.5 post-pause segment splits into 2 complete sentences so "未宣布開考前切勿開始書寫。" is never truncated
    const zhE5Tail = '考生不得翻閱桌上的試卷。未宣布開考前切勿開始書寫。';
    expect(splitTextIntoSpeechChunks(zhE5Tail, 'zh-HK', false)).toEqual([
      '考生不得翻閱桌上的試卷。',
      '未宣布開考前切勿開始書寫。',
    ]);
    expect(splitTextIntoSpeechChunks(zhE5Tail, 'zh-HK', true)).toEqual([
      '考生不得翻閱桌上的試卷。',
      '未宣布開考前切勿開始書寫。',
    ]);
  });

  it('plays all Chinese START chunks including 考生可以開始作答。 without calling speechSynthesis.pause()', async () => {
    const spokenTexts: string[] = [];
    let pauseCalled = 0;
    let cancelCalled = 0;

    class MockUtterance {
      text: string;
      lang = '';
      voice: SpeechSynthesisVoice | null = null;
      rate = 1;
      pitch = 1;
      volume = 1;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    const origSynth = window.speechSynthesis;
    const origUtt = window.SpeechSynthesisUtterance;

    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      configurable: true,
      value: MockUtterance,
    });
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        speaking: false,
        pending: false,
        paused: false,
        getVoices: () => [],
        pause: () => {
          pauseCalled++;
        },
        resume: () => {},
        cancel: () => {
          cancelCalled++;
        },
        speak: (u: MockUtterance) => {
          spokenTexts.push(u.text);
          setTimeout(() => u.onend?.(), 15);
        },
      },
    });

    try {
      const ctrl = new AnnouncementController();
      await new Promise<void>((resolve) => {
        ctrl.enqueue({
          cueId: 'test-zh-start',
          label: 'E.7 宣布開考',
          resolvedText:
            '根據時鐘，現在時間是上午12時40分。考試的完結時間為上午1時40分。考生可以開始作答。',
          lang: 'zh-HK',
          voice: null,
          settings: { ...DEFAULT_VOICE_SETTINGS, chimeEnabled: false },
          onComplete: () => resolve(),
        });
      });

      expect(pauseCalled).toBe(0);
      expect(cancelCalled).toBe(0);
      expect(spokenTexts.join('')).toContain('考生可以開始作答。');
      expect(spokenTexts.length).toBeGreaterThanOrEqual(1);
    } finally {
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: origSynth });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', {
        configurable: true,
        value: origUtt,
      });
    }
  });
});

describe('Drift-Free Timing Engine & Live Adjustments', () => {
  const readingScript = STARTER_SCRIPTS.find((s) => s.examType === 'Written with Reading Time')!;
  const readingCues = parseScript(readingScript.rawScript).cues;
  const readingExam: ExamItem = {
    ...STARTER_EXAMS.find((e) => e.subject === 'F4 Eng. 1 (Reading)')!,
    examType: 'Written with Reading Time',
    readingTime: 10,
    duration: 90,
  };

  it('runs PRE_EXAM -> READING -> WRITING -> FINISHED with exact cue triggers', () => {
    const t0 = new Date(2026, 11, 4, 8, 10, 0).getTime();

    let res = startExamSession(readingExam, t0, { preExamMs: 5 * 60_000, cues: readingCues });
    expect(res.session.phase).toBe('PRE_EXAM');
    expect(res.cuesToFire).toHaveLength(0);

    res = tickSession(res.session, t0 + 4 * 60_000, readingCues);
    expect(res.cuesToFire.map((c) => c.triggerTag)).toEqual(['[PRE-1]']);

    res = tickSession(res.session, t0 + 5 * 60_000, readingCues);
    expect(res.session.phase).toBe('READING');
    expect(res.cuesToFire.map((c) => c.triggerTag)).toEqual(['[READING_START]']);

    res = tickSession(res.session, t0 + 15 * 60_000, readingCues);
    expect(res.session.phase).toBe('WRITING');
    expect(res.cuesToFire.map((c) => c.triggerTag)).toEqual(['[START]']);

    res = tickSession(res.session, t0 + 90 * 60_000, readingCues);
    expect(res.cuesToFire.map((c) => c.triggerTag)).toEqual(['[REMAIN-15]']);

    // Live +5m adjustment after [REMAIN-15] played: shifts End Time without re-firing [REMAIN-15]
    const tAdjust = t0 + 91 * 60_000;
    const prevEnd = res.session.writingEndMs!;
    res = adjustSessionTime(res.session, 5, tAdjust, readingCues);
    expect(res.session.writingEndMs).toBe(prevEnd + 5 * 60_000);
    expect(res.cuesToFire).toHaveLength(0);

    res = tickSession(res.session, prevEnd + 5 * 60_000 - 15 * 60_000, readingCues);
    expect(res.cuesToFire).toHaveLength(0);

    res = tickSession(res.session, prevEnd + 5 * 60_000 - 5 * 60_000, readingCues);
    expect(res.cuesToFire.map((c) => c.triggerTag)).toEqual(['[REMAIN-5]']);

    res = tickSession(res.session, prevEnd + 5 * 60_000, readingCues);
    expect(res.session.phase).toBe('FINISHED');
    expect(res.cuesToFire.map((c) => c.triggerTag)).toEqual(['[END]']);
  });

  it('pauses, resumes, and skips jumped-over cues cleanly on live -5m deduction', () => {
    const t0 = new Date(2026, 11, 10, 8, 15, 0).getTime();
    const mathExam = STARTER_EXAMS.find((e) => e.subject === 'F1 Maths. 1 (Conventional)')!; // 75m
    const mathCues = parseScript(STARTER_SCRIPTS[1].rawScript).cues;

    const started = startExamSession(mathExam, t0, { cues: mathCues });
    const paused = pauseSession(started.session, t0 + 10 * 60_000);
    const resumed = resumeSession(paused, t0 + 13 * 60_000);
    expect(resumed.writingEndMs).toBe(t0 + 78 * 60_000);
    expect(getTimerMetrics(resumed, mathExam, t0 + 13 * 60_000).phaseRemainingMs).toBe(65 * 60_000);

    const adjusted = adjustSessionTime(started.session, -5, t0 + 58 * 60_000, mathCues);
    const remain15Cue = mathCues.find((c) => c.triggerTag === '[REMAIN-15]')!;
    expect(adjusted.cuesToFire).toHaveLength(0);
    expect(adjusted.session.skippedCueIds).toContain(remain15Cue.id);
  });
});

describe('Backup & Pre-Configured Offline HTML Packaging', () => {
  it('exports and restores full 91-exam configuration cleanly', () => {
    const starter = createStarterAppData();
    expect(starter.preferences.showAnnouncementCaptions).toBe(false);
    expect(starter.preferences.showInvigilatorReminders).toBe(false);
    const json = exportBackupJson(starter);
    const restored = validateAndNormalizeBackup(JSON.parse(json));
    expect(restored.exams).toHaveLength(91);
    expect(restored.scripts).toHaveLength(starter.scripts.length);
    expect(restored.configMeta.termName).toBe('2026-27 Mid-Year Examination (Dec 2026)');
    expect(restored.preferences.showAnnouncementCaptions).toBe(false);
    expect(restored.preferences.showInvigilatorReminders).toBe(false);

    // v2 saved data migrates showInvigilatorReminders to default-off, while v3 respects explicit true
    const legacyV2 = {
      ...JSON.parse(json),
      version: 2,
      preferences: { ...starter.preferences, showInvigilatorReminders: true },
    };
    expect(validateAndNormalizeBackup(legacyV2).preferences.showInvigilatorReminders).toBe(false);

    const explicitV3 = {
      ...JSON.parse(json),
      version: 3,
      voiceSettings: { ...starter.voiceSettings, rate: 0.95 },
      preferences: { ...starter.preferences, showInvigilatorReminders: true },
    };
    const restoredV3 = validateAndNormalizeBackup(explicitV3);
    expect(restoredV3.preferences.showInvigilatorReminders).toBe(true);
    // Legacy untouched 0.95 default rate upgrades cleanly to 1.00x
    expect(restoredV3.voiceSettings.rate).toBe(1.0);

    // Explicit custom rate on v3 (0.85) and explicit 0.95 on v4 are preserved
    expect(
      validateAndNormalizeBackup({
        ...explicitV3,
        voiceSettings: { ...starter.voiceSettings, rate: 0.85 },
      }).voiceSettings.rate,
    ).toBe(0.85);
    expect(
      validateAndNormalizeBackup({
        ...explicitV3,
        version: 4,
        voiceSettings: { ...starter.voiceSettings, rate: 0.95 },
      }).voiceSettings.rate,
    ).toBe(0.95);
    expect(starter.voiceSettings.rate).toBe(1.0);

    // v5 cached configs automatically drop Speaking & Oral papers (e.g. Eng. 4 Speaking & Putonghua Oral)
    // on upgrade to v6 while keeping Putonghua (Written) and other written papers
    const f1PthWritten = STARTER_EXAMS.find((e) => e.subject === 'F1 Putonghua (Written)')!;
    const legacyV5WithSpeakingAndOral = {
      ...JSON.parse(json),
      version: 5,
      exams: [
        STARTER_EXAMS[0],
        {
          ...STARTER_EXAMS[0],
          id: 'wyhk-2627-f4-21',
          subject: 'F4 Eng. 4 (Speaking)',
          examType: 'English Oral / Speaking',
          venue: "G/F classrooms, Innovator's Hub",
        },
        {
          ...STARTER_EXAMS[0],
          id: 'wyhk-2627-f3-09',
          subject: 'F3 Putonghua (Oral) -3W',
          examType: 'Chinese / Putonghua Oral',
          venue: 'Rm 5W',
          language: 'zh-CN',
        },
        f1PthWritten,
      ],
    };
    const migratedV6 = validateAndNormalizeBackup(legacyV5WithSpeakingAndOral);
    expect(migratedV6.exams.map((e) => e.id)).toEqual([STARTER_EXAMS[0].id, f1PthWritten.id]);

    // v6 cached configs automatically upgrade untouched built-in Dec 2026 venues to v7
    // while preserving any teacher's custom manual venue override
    const f5M1 = STARTER_EXAMS.find((e) => e.id === 'wyhk-2627-f5-22')!;
    const f5M2 = STARTER_EXAMS.find((e) => e.id === 'wyhk-2627-f5-23')!;
    const legacyV6Venues = {
      ...JSON.parse(json),
      version: 6,
      exams: [
        { ...f5M1, venue: 'Hall' },
        { ...f5M2, venue: 'Rm 5W (Custom Override)' },
      ],
    };
    const migratedV7 = validateAndNormalizeBackup(legacyV6Venues);
    expect(migratedV7.version).toBe(8);
    expect(migratedV7.exams.find((e) => e.id === 'wyhk-2627-f5-22')?.venue).toBe('IHC');
    expect(migratedV7.exams.find((e) => e.id === 'wyhk-2627-f5-23')?.venue).toBe(
      'Rm 5W (Custom Override)',
    );

    // v7 cached configs automatically upgrade hardcoded "question paper" / "試卷" script wording to v8 dynamic placeholders
    // while preserving custom teacher-added cues and untouched v8 scripts
    const legacyV7Scripts = {
      ...JSON.parse(json),
      version: 7,
      scripts: [
        {
          examType: 'English Written (Calculator)',
          defaultLanguage: 'en',
          preferredVoiceURI: '',
          rawScript:
            '[MANUAL:E.5 Distribute Papers] The Question Papers will be distributed now. Do not turn over your Question Papers and do not start writing.\n[MANUAL:E.6 Check Desk Items] You should have on your desk {materials}. Do not turn over the question paper and do not start writing.\n[PRE-1:E.6 Check Pages] Check your question paper to make sure no missing questions. Close the question paper after checking. Write name on the front cover of the question paper and answer sheet.\n[END:G.2 Stop Working] Close your Question Paper and Answer Sheet. If you have supplementary answer sheets, put them in your Answer Book.\n[MANUAL:Custom Room Note] Keep coats under chairs.',
        },
        {
          examType: 'Chinese Written',
          defaultLanguage: 'zh-HK',
          preferredVoiceURI: '',
          rawScript:
            '[MANUAL:E.5 分發試卷] 現在分發試卷。考生不得翻閱桌上的試卷。\n[MANUAL:E.6 核對試卷] 每一學生桌上應有{materials}。學生切勿翻閱桌上的試卷。\n[PRE-1:E.6 檢查頁數] 請檢查試卷有無漏印題目。檢查完畢後，請合上試卷。首先在試卷及答題卷封面之適當位置填寫姓名。\n[END:G.2 停止作答] 合上試卷及答題卷。將補充答題紙放入試題答題簿內。',
        },
      ],
    };
    const migratedV8 = validateAndNormalizeBackup(legacyV7Scripts);
    expect(migratedV8.version).toBe(8);
    const migEn = migratedV8.scripts[0].rawScript;
    expect(migEn).toContain('The {papers} will be distributed now.');
    expect(migEn).toContain('Do not turn over the {paper}');
    expect(migEn).toContain('front cover of the {paper_and_answer}.');
    expect(migEn).toContain('Close your {paper_and_answer}.');
    expect(migEn).toContain('put them in your {answer_book}.');
    expect(migEn).toContain('[MANUAL:Custom Room Note] Keep coats under chairs.');

    const migZh = migratedV8.scripts[1].rawScript;
    expect(migZh).toContain('現在分發{papers}。');
    expect(migZh).toContain('學生切勿翻閱桌上的{paper}。');
    expect(migZh).toContain('在{paper_and_answer}封面之適當位置');
    expect(migZh).toContain('合上{paper_and_answer}。');
    expect(migZh).toContain('將補充答題紙放入{answer_book}內。');

    // Explicit v8 scripts are never overwritten by the v7 migration
    const explicitV8 = validateAndNormalizeBackup({
      ...legacyV7Scripts,
      version: 8,
    });
    expect(explicitV8.scripts[0].rawScript).toContain('The Question Papers will be distributed now.');
  });

  it('embeds escaped JSON config into standalone offline HTML and strips extension DOM nodes', () => {
    const starter = createStarterAppData();
    starter.exams[0].notes = 'Test </script> escape safety';
    const extStyle = document.createElement('style');
    extStyle.className = 'darkreader';
    document.head.appendChild(extStyle);
    try {
      const html = buildPreconfiguredOfflineHtml(starter);
      expect(html).toContain('id="embedded-exam-config"');
      expect(html).not.toContain('Test </script> escape safety');
      expect(html).toContain('Test <\\/script> escape safety');
      expect(html).not.toContain('class="darkreader"');
    } finally {
      extStyle.remove();
    }
  });
});

describe('P0 & P1 Audit Regression Suite', () => {
  it('fixes IDLE rolling clock, READING false gold, PRE_EXAM adjustment inflation, and preserves MANUAL cues', () => {
    const f4Eng1 = STARTER_EXAMS.find((e) => e.subject === 'F4 Eng. 1 (Reading)')!;
    const examWithReading: ExamItem = { ...f4Eng1, readingTime: 10, duration: 90 };
    const t803 = new Date(2026, 11, 4, 8, 3, 0).getTime();
    const idleMetrics = getTimerMetrics(
      {
        phase: 'IDLE',
        isPaused: false,
        examId: examWithReading.id,
        armedAtMs: null,
        preExamEndMs: null,
        readingStartMs: null,
        readingEndMs: null,
        writingStartMs: null,
        writingEndMs: null,
        pausedAtMs: null,
        totalAdjustmentMs: 0,
        firedCueIds: [],
        skippedCueIds: [],
      },
      examWithReading,
      t803,
    );

    // Fixed timetable 8:15 am – 9:45 am (NOT 8:03 am – 9:33 am) and full 90m writing duration (NOT 10m reading)
    expect(formatClockTime(idleMetrics.displayStartTimeMs!, '12h', false)).toBe('8:15 am');
    expect(formatClockTime(idleMetrics.displayEndTimeMs!, '12h', false)).toBe('9:45 am');
    expect(idleMetrics.phaseRemainingMs).toBe(90 * 60_000);

    // READING final 30s stays 'normal' (never turns gold like Final 15m writing)
    const readingCues = parseScript(
      STARTER_SCRIPTS.find((s) => s.examType === 'Written with Reading Time')!.rawScript,
    ).cues;
    const e4Cue = readingCues[0];
    const started = startExamSession(examWithReading, t803, {
      preExamMs: 5 * 60_000,
      cues: readingCues,
      preservedFiredCueIds: [e4Cue.id],
    });
    // Preserves MANUAL E.4 cue spoken during IDLE
    expect(started.session.firedCueIds).toContain(e4Cue.id);

    // Delaying PRE_EXAM by +5m must NOT inflate totalAdjustmentMs (writing duration unchanged)
    const delayed = adjustSessionTime(started.session, 5, t803 + 30_000, readingCues);
    expect(delayed.session.totalAdjustmentMs).toBe(0);
    expect(delayed.session.preExamEndMs).toBe(started.session.preExamEndMs! + 5 * 60_000);

    // Enter READING and verify last 30s urgency is 'normal'
    const inReading = tickSession(delayed.session, delayed.session.preExamEndMs!, readingCues);
    expect(inReading.session.phase).toBe('READING');
    const readingEndMetrics = getTimerMetrics(
      inReading.session,
      examWithReading,
      inReading.session.readingEndMs! - 30_000,
    );
    expect(readingEndMetrics.urgencyLevel).toBe('normal');
  });

  it('syncs late-enabled Board 2 to writingStartMs with pause compensation and detects destructive -5m clamping', () => {
    const f5Chin1 = STARTER_EXAMS.find((e) => e.subject === 'F5 Chin. 1 (Reading)')!; // 90m
    const f5Ncs1 = STARTER_EXAMS.find((e) => e.subject === 'F5 NCS Chin. 1 (Reading)')!; // 60m
    const zhCues = parseScript(CHINESE_WRITTEN_SCRIPT).cues;

    const tArmed = new Date(2026, 11, 3, 8, 10, 0).getTime();
    let res1 = startExamSession(f5Chin1, tArmed, { preExamMs: 5 * 60_000, cues: zhCues });
    // Enter WRITING at 08:15
    res1 = tickSession(res1.session, tArmed + 5 * 60_000, zhCues);
    // Pause for 3 minutes (08:25 -> 08:28)
    const paused1 = pauseSession(res1.session, tArmed + 15 * 60_000);
    const resumed1 = resumeSession(paused1, tArmed + 18 * 60_000);
    expect(resumed1.totalPausedMs).toBe(3 * 60_000);

    // Enable Board 2 at 08:30 -> must anchor to 08:15 + 60m + 3m pause = 09:18 (NOT 08:10 + 60m = 09:10!)
    const tSync = tArmed + 20 * 60_000;
    const synced2 = syncLateSecondarySession(resumed1, f5Ncs1, tSync, zhCues);
    expect(synced2.phase).toBe('WRITING');
    expect(synced2.writingStartMs).toBe(resumed1.writingStartMs);
    expect(synced2.writingEndMs).toBe(resumed1.writingStartMs! + 63 * 60_000);

    // Destructive -5m clamping detection when only 3m remain
    expect(wouldAdjustmentEndSession(synced2, -5, synced2.writingEndMs! - 3 * 60_000)).toBe(true);
    expect(wouldAdjustmentEndSession(synced2, -1, synced2.writingEndMs! - 3 * 60_000)).toBe(false);
  });

  it('persists live sessions and merges hosted config updates without overwriting room voice/theme settings', () => {
    const store = new Map<string, string>();
    const origStorage = window.localStorage;
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
        clear: () => store.clear(),
      },
    });

    try {
      const starter = createStarterAppData();
      const t0 = Date.now();
      const activeSess = startExamSession(starter.exams[0], t0, {
        cues: parseScript(STARTER_SCRIPTS[0].rawScript).cues,
      }).session;

      saveLiveSession({
        savedAtMs: t0,
        session: activeSess,
        session2: {
          ...activeSess,
          phase: 'IDLE',
          examId: null,
        },
        dualMode: false,
        secondaryExamId: null,
        adjustTarget: 'both',
      });

      const restoredLive = loadLiveSession(starter.exams, t0 + 5000);
      expect(restoredLive).not.toBeNull();
      expect(restoredLive?.session.phase).toBe('WRITING');
      clearLiveSession();
      expect(loadLiveSession(starter.exams, t0 + 5000)).toBeNull();

      // Non-destructive hosted config merge preserves local room theme & voice calibration
      const roomLocal = {
        ...starter,
        preferences: { ...starter.preferences, theme: 'light' as const },
        voiceSettings: { ...starter.voiceSettings, volume: 0.65, rate: 0.85 },
      };
      const serverUpdate = {
        ...starter,
        configMeta: { ...starter.configMeta, termName: '2026-27 Final Exam (Updated)' },
        preferences: { ...starter.preferences, theme: 'dark' as const },
        voiceSettings: { ...starter.voiceSettings, volume: 1.0, rate: 1.0 },
      };
      const merged = mergeHostedConfigUpdate(roomLocal, serverUpdate);
      expect(merged.configMeta.termName).toBe('2026-27 Final Exam (Updated)');
      expect(merged.preferences.theme).toBe('light');
      expect(merged.voiceSettings.volume).toBe(0.65);
      expect(merged.voiceSettings.rate).toBe(0.85);
    } finally {
      Object.defineProperty(window, 'localStorage', { configurable: true, value: origStorage });
    }
  });

  it('prefers offline local OS voices, falls back on cloud error, and surfaces TTS errors loudly', async () => {
    const localHk = makeVoice('Microsoft Tracy', 'zh-HK', true);
    const onlineHk = makeVoice('Microsoft HiuGaai Online (Natural)', 'zh-HK', false);
    const f1Chin = STARTER_EXAMS.find((e) => e.subject === 'F1 Chin. 1 (Reading)')!;
    const zhScript = STARTER_SCRIPTS.find((s) => s.examType === 'Chinese Written')!;

    // Default preferOfflineVoices: true chooses local OS voice over online cloud voice
    const resolvedOffline = resolveVoiceForExam({
      voices: [onlineHk, localHk],
      resolvedLanguage: 'zh-HK',
      exam: f1Chin,
      script: zhScript,
      voiceSettings: { ...DEFAULT_VOICE_SETTINGS, preferOfflineVoices: true },
    });
    expect(resolvedOffline.voice?.voiceURI).toBe(localHk.voiceURI);
    expect(resolvedOffline.exactLanguageMatch).toBe(true);

    // When online voice is explicitly chosen, fallbackVoice resolves to local OS voice
    const resolvedOnline = resolveVoiceForExam({
      voices: [onlineHk, localHk],
      resolvedLanguage: 'zh-HK',
      exam: f1Chin,
      script: zhScript,
      voiceSettings: {
        ...DEFAULT_VOICE_SETTINGS,
        voiceByLanguage: { ...DEFAULT_VOICE_SETTINGS.voiceByLanguage, 'zh-HK': onlineHk.voiceURI },
      },
    });
    expect(resolvedOnline.voice?.voiceURI).toBe(onlineHk.voiceURI);
    expect(resolvedOnline.fallbackVoice?.voiceURI).toBe(localHk.voiceURI);

    // Mock cloud failure -> automatic fallback to local OS voice succeeds; double failure surfaces lastError
    const attemptedVoices: string[] = [];
    class MockUtt {
      text: string;
      lang = '';
      voice: SpeechSynthesisVoice | null = null;
      rate = 1;
      pitch = 1;
      volume = 1;
      onend: (() => void) | null = null;
      onerror: ((ev: { error: string }) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }
    const origSynth = window.speechSynthesis;
    const origUtt = window.SpeechSynthesisUtterance;
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: MockUtt });
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        speaking: false,
        pending: false,
        paused: false,
        getVoices: () => [onlineHk, localHk],
        pause: () => {},
        resume: () => {},
        cancel: () => {},
        speak: (u: MockUtt) => {
          attemptedVoices.push(u.voice?.name ?? 'none');
          if (u.voice && !u.voice.localService) {
            setTimeout(() => u.onerror?.({ error: 'network' }), 10);
          } else if (u.text.includes('FAIL_ALL')) {
            setTimeout(() => u.onerror?.({ error: 'synthesis-failed' }), 10);
          } else {
            setTimeout(() => u.onend?.(), 10);
          }
        },
      },
    });

    try {
      const ctrl = new AnnouncementController();
      await new Promise<void>((resolve) => {
        ctrl.enqueue({
          cueId: 'cloud-fallback-test',
          label: 'Fallback Test',
          resolvedText: '考試時間尚餘 15 分鐘。',
          lang: 'zh-HK',
          voice: onlineHk,
          fallbackVoice: localHk,
          lingerMs: 0,
          settings: { ...DEFAULT_VOICE_SETTINGS, chimeEnabled: false },
          onComplete: () => resolve(),
        });
      });
      expect(attemptedVoices).toEqual([onlineHk.name, localHk.name]);
      expect(ctrl.getState().lastError).toBeNull();

      // Now test hard failure -> surfaces lastError instead of silently succeeding
      const errMsg = await new Promise<string>((resolve) => {
        ctrl.enqueue({
          cueId: 'hard-fail-test',
          label: 'G.2 Stop Working',
          resolvedText: 'FAIL_ALL',
          lang: 'en',
          voice: localHk,
          lingerMs: 0,
          settings: { ...DEFAULT_VOICE_SETTINGS, chimeEnabled: false },
          onError: (msg) => resolve(msg),
        });
      });
      expect(errMsg).toContain('G.2 Stop Working');
      expect(ctrl.getState().lastError).toContain('G.2 Stop Working');
    } finally {
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: origSynth });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: origUtt });
    }
  });

  it('protects abbreviations in speech chunking, formats Chinese noon/midnight/zero-min naturally, and detects Section D calculator conflicts', () => {
    const abbrevText =
      'If you have notes, pieces of paper, books and dictionaries etc., put them in your bag. Attention F5 Chin. 1 and F1 Maths. 1 candidates.';
    const chunks = splitTextIntoSpeechChunks(abbrevText, 'en', false);
    expect(chunks.some((c) => c.startsWith(','))).toBe(false);
    expect(chunks.join(' ')).toContain('dictionaries etc., put them');
    expect(chunks.join(' ')).toContain('F5 Chin. 1 and F1 Maths. 1');

    // Chinese noon, midnight, and single-digit minutes
    const tNoon = new Date(2026, 11, 3, 12, 0, 0).getTime();
    const tNoon45 = new Date(2026, 11, 3, 12, 45, 0).getTime();
    const tMidnight36 = new Date(2026, 11, 3, 0, 36, 0).getTime();
    const t805 = new Date(2026, 11, 3, 8, 5, 0).getTime();
    expect(formatSpokenTime(tNoon, 'zh-HK', '12h')).toBe('中午12時正');
    expect(formatSpokenTime(tNoon45, 'zh-HK', '12h')).toBe('中午12時45分');
    expect(formatSpokenTime(tMidnight36, 'zh-HK', '12h')).toBe('凌晨12時36分');
    expect(formatSpokenTime(t805, 'zh-HK', '12h')).toBe('上午8時零5分');

    // Natural spoken subject names for Cantonese & English Dual-Board announcements
    const f5Ncs = STARTER_EXAMS.find((e) => e.subject === 'F5 NCS Chin. 1 (Reading)')!;
    const f1Math = STARTER_EXAMS.find((e) => e.subject === 'F1 Maths. 1 (Conventional)')!;
    const f2Math = STARTER_EXAMS.find((e) => e.subject === 'F2 Maths. 1 (Conventional)')!;
    expect(formatSpokenSubjectName(f5Ncs, 'zh-HK')).toBe('中五非華語中文卷一');
    expect(formatSpokenSubjectName(f1Math, 'en')).toContain('Form 1 Mathematics 1');

    // Section D calculator mismatch detection
    expect(isCalculatorMismatch(f1Math, f2Math)).toBe(true);
    expect(isCalculatorMismatch(f5Ncs, f5Ncs)).toBe(false);

    // Inline duration sync helper
    expect(addMinutesToScheduleTime('08:15', 75)).toBe('09:30');
    expect(addMinutesToScheduleTime('10:30', 135)).toBe('12:45');
  });

  it('parses Excel TSV pastes, Excel reformatted dates/times, flags unknown exam_type warnings, and eliminates duplicate E.6 wording', () => {
    expect(normalizeExcelDate('3/12/2026')).toBe('2026-12-03');
    expect(normalizeExcelDate('03-Dec-26')).toBe('2026-12-03');
    expect(normalizeExcelDate('2026/12/3')).toBe('2026-12-03');
    expect(normalizeExcelTime('8:15:00 AM')).toBe('08:15');
    expect(normalizeExcelTime('1:30 PM')).toBe('13:30');
    expect(normalizeExcelTime('12:45 pm')).toBe('12:45');

    const excelTsv = [
      'form\tdate\texam_day\tstart_time\tend_time\tsubject\tduration\treading_time\tvenue\texam_type\tlanguage',
      'F1\t3/12/2026\tDay 1\t8:15:00 AM\t9:15:00 AM\tF1 Test Paper\t\t0\tHall\tTypo Script Type\ten',
    ].join('\n');

    const res = parseExamsCsv(
      excelTsv,
      STARTER_SCRIPTS.map((s) => s.examType),
    );
    expect(res.errors).toHaveLength(0);
    expect(res.exams).toHaveLength(1);
    expect(res.exams[0]).toMatchObject({
      examDate: '2026-12-03',
      scheduledStart: '08:15',
      scheduledEnd: '09:15',
      duration: 60,
    });
    expect(res.warnings).toHaveLength(1);
    expect(res.warnings[0]).toContain('Typo Script Type');

    // Verify no duplicate "question paper and one Question-Answer Book" or "試卷一份及試題答題簿一本"
    const enE6 = parseScript(STANDARD_WRITTEN_SCRIPT).cues.find((c) => c.label.includes('E.6 Check Desk Items'))!;
    expect(enE6.templateText).not.toContain('a question paper and {materials}');
    const zhE6 = parseScript(CHINESE_WRITTEN_SCRIPT).cues.find((c) => c.label.includes('E.6 核對試卷'))!;
    expect(zhE6.templateText).not.toContain('試卷一份及{materials}');

    // Speaking and Oral rows (including Putonghua Oral) are skipped on CSV import; Written Putonghua & NCS kept
    const speakingFilterCsv = [
      'form,date,exam_day,start_time,end_time,subject,duration,reading_time,venue,exam_type,language,materials,notes',
      "F4,2026-12-16,Day 12,13:00,16:30,F4 Eng. 4 (Speaking),210,0,\"G/F classrooms, Innovator's Hub\",English Oral / Speaking,en,speaking materials,Oral",
      'F3,2026-12-08,Day 5,10:00,12:00,F3 Putonghua (Oral) -3W,120,0,Rm 5W,Chinese / Putonghua Oral,zh-CN,口試資料,Oral',
      'F1,2026-12-04,Day 2,08:15,09:15,F1 Non-Chinese Speaking Chin. 1 (Reading),60,0,Rm 3W,Chinese Written,zh-HK,試題答題簿一本,',
      'F1,2026-12-14,Day 10,08:15,08:45,F1 Putonghua (Written),30,0,Rm 3W,Chinese Written,zh-CN,試卷一份,',
    ].join('\n');
    const speakingRes = parseExamsCsv(speakingFilterCsv, STARTER_SCRIPTS.map((s) => s.examType));
    expect(speakingRes.errors).toEqual([]);
    expect(speakingRes.exams.map((e) => e.subject)).toEqual([
      'F1 Non-Chinese Speaking Chin. 1 (Reading)',
      'F1 Putonghua (Written)',
    ]);
    expect(speakingRes.warnings.filter((w) => w.includes('Skipped Speaking / Oral examination'))).toHaveLength(2);
  });

  it('smartly addresses BOTH exams by default in Dual Mode and ONLY calls attention when rules, materials, or end times differ', () => {
    const tStart = new Date(2026, 11, 10, 8, 15, 0).getTime();
    const enNoCalcCues = parseScript(
      STARTER_SCRIPTS.find((s) => s.examType === 'English Written (No Calculator)')!.rawScript,
    ).cues;
    const zhCues = parseScript(CHINESE_WRITTEN_SCRIPT).cues;

    // Case 1: F1 Maths. 1 (No Calc, 75m) + F2 Maths. 1 (Calc, 75m) — ONLY E.4 calculator rule differs!
    const f1Math = STARTER_EXAMS.find((e) => e.subject === 'F1 Maths. 1 (Conventional)')!;
    const f2Math = STARTER_EXAMS.find((e) => e.subject === 'F2 Maths. 1 (Conventional)')!;
    const sF1 = startExamSession(f1Math, tStart, { cues: enNoCalcCues }).session;
    const sF2 = startExamSession(f2Math, tStart, { cues: enNoCalcCues }).session;

    const e4Cue = enNoCalcCues.find((c) => c.label.includes('E.4'))!;
    const e5Cue = enNoCalcCues.find((c) => c.label.includes('E.5'))!;
    const e6Cue = enNoCalcCues.find((c) => c.label.includes('E.6 Check Desk Items'))!;
    const startCue = enNoCalcCues.find((c) => c.triggerKind === 'START')!;
    const endCue = enNoCalcCues.find((c) => c.triggerKind === 'END')!;

    // E.4 splits ONLY the calculator rule, keeping seat/phone/bags shared for BOTH exams
    const smartE4 = buildSmartAnnouncement({
      cue: e4Cue,
      board: 1,
      dualMode: true,
      exam1: f1Math,
      exam2: f2Math,
      session1: sF1,
      session2: sF2,
      lang1: 'en',
      lang2: 'en',
      nowMs: tStart,
      clockFormat: '12h',
    });
    expect(smartE4.targetSubject).toBeNull();
    expect(smartE4.coveredBothBoards).toBe(true);
    expect(smartE4.resolvedText.startsWith('Check that you have taken the correct seat.')).toBe(true);
    expect(smartE4.resolvedText).toContain('Attention Form 2 Mathematics 1 (Conventional) candidates: if you intend to use a calculator');
    expect(smartE4.resolvedText).toContain('Attention Form 1 Mathematics 1 (Conventional) candidates: please note that no calculators are permitted');
    expect(
      getDualCueHintBadge({
        cue: e4Cue,
        board: 1,
        dualMode: true,
        exam1: f1Math,
        exam2: f2Math,
        session1: sF1,
        session2: sF2,
        lang1: 'en',
        lang2: 'en',
      }),
    ).toBe('Both · Split Calc');

    // E.5, E.6 (same materials), START, END all address BOTH exams with ZERO "Attention Form..." prefix
    for (const sharedCue of [e5Cue, e6Cue, startCue, endCue]) {
      const res = buildSmartAnnouncement({
        cue: sharedCue,
        board: 1,
        dualMode: true,
        exam1: f1Math,
        exam2: f2Math,
        session1: sF1,
        session2: sF2,
        lang1: 'en',
        lang2: 'en',
        nowMs: tStart,
        clockFormat: '12h',
      });
      expect(res.targetSubject).toBeNull();
      expect(res.coveredBothBoards).toBe(true);
      expect(res.resolvedText).not.toContain('Attention Form');
    }

    // Case 2: F5 Chin. 1 (90m, 2 booklets) + F5 NCS Chin. 1 (60m, 1 booklet)
    const f5Chin = STARTER_EXAMS.find((e) => e.subject === 'F5 Chin. 1 (Reading)')!;
    const f5Ncs = STARTER_EXAMS.find((e) => e.subject === 'F5 NCS Chin. 1 (Reading)')!;
    const sC1 = startExamSession(f5Chin, tStart, { cues: zhCues }).session;
    const sC2 = startExamSession(f5Ncs, tStart, { cues: zhCues }).session;

    const zhE4 = zhCues.find((c) => c.label.includes('E.4'))!;
    const zhE6 = zhCues.find((c) => c.label.includes('E.6 核對試卷'))!;
    const zhStart = zhCues.find((c) => c.triggerKind === 'START')!;
    const zhEnd = zhCues.find((c) => c.triggerKind === 'END')!;

    // E.4 identical rules -> NO subject callout, audience is both
    const resZhE4 = buildSmartAnnouncement({
      cue: zhE4,
      board: 1,
      dualMode: true,
      exam1: f5Chin,
      exam2: f5Ncs,
      session1: sC1,
      session2: sC2,
      lang1: 'zh-HK',
      lang2: 'zh-HK',
      nowMs: tStart,
      clockFormat: '12h',
    });
    expect(resZhE4.targetSubject).toBeNull();
    expect(resZhE4.resolvedText).not.toContain('非華語');

    // E.6 materials differ -> calls attention ONLY for the differing booklets in ONE announcement
    const resZhE6 = buildSmartAnnouncement({
      cue: zhE6,
      board: 1,
      dualMode: true,
      exam1: f5Chin,
      exam2: f5Ncs,
      session1: sC1,
      session2: sC2,
      lang1: 'zh-HK',
      lang2: 'zh-HK',
      nowMs: tStart,
      clockFormat: '12h',
    });
    expect(resZhE6.targetSubject).toBeNull();
    expect(resZhE6.resolvedText).toContain('中五中文卷一考生請留意，你桌上應有試題答題簿一本及閱讀能力考材一本');
    expect(resZhE6.resolvedText).toContain('中五非華語中文卷一考生請留意，你桌上應有試題答題簿一本');

    // E.7 START finish times differ -> ONE combined start announcement calling attention ONLY for the 2 end times
    const resZhStart = buildSmartAnnouncement({
      cue: zhStart,
      board: 1,
      dualMode: true,
      exam1: f5Chin,
      exam2: f5Ncs,
      session1: sC1,
      session2: sC2,
      lang1: 'zh-HK',
      lang2: 'zh-HK',
      nowMs: tStart,
      clockFormat: '12h',
    });
    expect(resZhStart.targetSubject).toBeNull();
    expect(resZhStart.coveredBothBoards).toBe(true);
    expect(resZhStart.resolvedText).toContain('中五中文卷一考生請留意，考試的完結時間為上午9時45分');
    expect(resZhStart.resolvedText).toContain('中五非華語中文卷一考生請留意，考試的完結時間為上午9時15分');
    expect(resZhStart.resolvedText).toContain('考生可以開始作答。');

    // Board 2 END (9:15 am while Board 1 has 30m left) -> targeted strictly to NCS!
    const resNcsEnd = buildSmartAnnouncement({
      cue: zhEnd,
      board: 2,
      dualMode: true,
      exam1: f5Chin,
      exam2: f5Ncs,
      session1: sC1,
      session2: sC2,
      lang1: 'zh-HK',
      lang2: 'zh-HK',
      nowMs: tStart + 60 * 60_000,
      clockFormat: '12h',
    });
    expect(resNcsEnd.targetSubject).toBe('Form 5 · NCS Chin. 1 (Reading)');
    expect(resNcsEnd.resolvedText.startsWith('中五非華語中文卷一考生請留意。')).toBe(true);
  });

  it('pairs concurrent exams accurately across streams, forms, and venues (F1 Chin <-> F2 Chin, F1 NCS <-> F2 NCS, Hall NCS)', () => {
    const bySubj = (subject: string) => STARTER_EXAMS.find((e) => e.subject === subject)!;
    const pairOf = (subject: string) =>
      findConcurrentExam(bySubj(subject), STARTER_EXAMS)?.subject ?? null;

    // Shared F1/F2 rooms: regular Chin matches regular Chin, NCS matches NCS (both directions!)
    expect(pairOf('F1 Chin. 1 (Reading)')).toBe('F2 Chin. 1 (Reading)');
    expect(pairOf('F2 Chin. 1 (Reading)')).toBe('F1 Chin. 1 (Reading)');
    expect(pairOf('F1 NCS Chin. 1 (Reading)')).toBe('F2 NCS Chin. 1 (Reading)');
    expect(pairOf('F2 NCS Chin. 1 (Reading)')).toBe('F1 NCS Chin. 1 (Reading)');
    expect(pairOf('F1 Chin. 2 (Writing)')).toBe('F2 Chin. 2 (Writing)');
    expect(pairOf('F2 Chin. 2 (Writing)')).toBe('F1 Chin. 2 (Writing)');
    expect(pairOf('F1 NCS Chin. 2 (Writing)')).toBe('F2 NCS Chin. 2 (Writing)');
    expect(pairOf('F2 NCS Chin. 2 (Writing)')).toBe('F1 NCS Chin. 2 (Writing)');

    // Other shared F1/F2 rooms, F3/F4 NCS overlapping classrooms, and IHC M1/M2 pairs
    expect(pairOf('F1 Geography')).toBe('F2 Ignatian Values Education');
    expect(pairOf('F1 Maths. 1 (Conventional)')).toBe('F2 Maths. 1 (Conventional)');
    expect(pairOf('F3 Chin. 1 (Reading)')).toBe('F3 NCS Chin. 1 (Reading)');
    expect(pairOf('F3 Chin. 2 (Writing)')).toBe('F3 NCS Chin. 2 (Writing)');
    expect(pairOf('F4 Chin. 1 (Reading)')).toBe('F4 NCS Chin. 1 (Reading)');
    expect(pairOf('F4 Chin. 2 (Writing)')).toBe('F4 NCS Chin. 2 (Writing)');
    expect(pairOf('F5 Mathematics (M1)')).toBe('F5 Mathematics (M2)');

    // Separate venues do NOT falsely cross-pair: F5 Chin (Hall) vs F5 NCS Chin (Rm 5H-5K),
    // F1 Putonghua (Rm 2W-1Y) vs F2 Putonghua (Rm 3W-3K), and solo-venue exams
    expect(pairOf('F5 Chin. 1 (Reading)')).toBeNull();
    expect(pairOf('F5 Chin. 2 (Writing)')).toBeNull();
    expect(pairOf('F1 Putonghua (Written)')).toBeNull();
    expect(pairOf('F2 Putonghua (Written)')).toBeNull();
    expect(pairOf('F3 History')).toBeNull();
    expect(pairOf('F4 Information & Communication Technology')).toBeNull();
  });
});

describe('UX Helpers & Workflow Ergonomics', () => {
  it('formats local ISO dates, relative countdowns, and paused durations accurately', () => {
    const localMorning = new Date(2026, 11, 3, 0, 15, 0).getTime();
    expect(getLocalIsoDate(localMorning)).toBe('2026-12-03');

    expect(formatRelativeCountdown(-2000)).toBe('now');
    expect(formatRelativeCountdown(5000)).toBe('now');
    expect(formatRelativeCountdown(30_000)).toBe('in <1m');
    expect(formatRelativeCountdown(5 * 60_000)).toBe('in 5m');
    expect(formatRelativeCountdown(60 * 60_000)).toBe('in 1h');
    expect(formatRelativeCountdown(75 * 60_000)).toBe('in 1h 15m');

    expect(formatPausedDuration(null, localMorning)).toBe('00:00');
    expect(formatPausedDuration(localMorning, localMorning + 134_000)).toBe('02:14');
    expect(formatPausedDuration(localMorning, localMorning + 3903_000)).toBe('1:05:03');
  });

  it('guides the invigilator through pre-exam, active timed, and post-exam cues', () => {
    const cues = parseScript(STANDARD_WRITTEN_SCRIPT).cues;
    const e4 = cues.find((c) => c.label.includes('E.4'))!;
    const e5 = cues.find((c) => c.label.includes('E.5'))!;
    const e6 = cues.find((c) => c.label.includes('E.6 Check Desk Items'))!;
    const remain15 = cues.find((c) => c.triggerTag === '[REMAIN-15]')!;
    const g5 = cues.find((c) => c.stage === 'post')!;

    const f1Math = STARTER_EXAMS.find((e) => e.subject === 'F1 Maths. 1 (Conventional)')!;
    const idle0 = createIdleSession(f1Math.id);
    expect(getNextRecommendedCueId(idle0, cues)).toBe(e4.id);

    const idle1 = { ...idle0, firedCueIds: [e4.id] };
    expect(getNextRecommendedCueId(idle1, cues)).toBe(e5.id);

    const idle2 = { ...idle0, firedCueIds: [e4.id, e5.id] };
    expect(getNextRecommendedCueId(idle2, cues)).toBe(e6.id);

    const t0 = new Date(2026, 11, 10, 8, 15, 0).getTime();
    const writing = startExamSession(f1Math, t0, { cues }).session;
    expect(getNextRecommendedCueId(writing, cues)).toBe(remain15.id);

    const finished = tickSession(writing, t0 + 75 * 60_000, cues).session;
    expect(finished.phase).toBe('FINISHED');
    expect(getNextRecommendedCueId(finished, cues)).toBe(g5.id);
  });

  it('detects whether timetable scheduledStart is in the future and formats live browser tab titles', () => {
    const t800 = new Date(2026, 11, 4, 8, 0, 0).getTime();
    const t815 = new Date(2026, 11, 4, 8, 15, 0).getTime();
    const t820 = new Date(2026, 11, 4, 8, 20, 0).getTime();

    expect(shouldDefaultToClockSchedule('08:15', t800)).toBe(true);
    expect(shouldDefaultToClockSchedule('08:15', t815)).toBe(false);
    expect(shouldDefaultToClockSchedule('08:15', t820)).toBe(false);
    expect(shouldDefaultToClockSchedule('', t800)).toBe(false);

    const readingExam: ExamItem = {
      ...STARTER_EXAMS.find((e) => e.subject === 'F4 Eng. 1 (Reading)')!,
      readingTime: 10,
      duration: 90,
    };
    const cues = parseScript(
      STARTER_SCRIPTS.find((s) => s.examType === 'Written with Reading Time')!.rawScript,
    ).cues;

    expect(formatDocumentTitle(readingExam, createIdleSession(readingExam.id), t800)).toBe(
      'F4 Eng. 1 (Reading) — Exam Timer',
    );
    expect(formatDocumentTitle(null, createIdleSession(null), t800)).toBe('Exam Timer');

    const preSess = startExamSession(readingExam, t800, {
      preExamMs: 5 * 60_000,
      cues,
    }).session;
    expect(formatDocumentTitle(readingExam, preSess, t800)).toBe(
      'Starts in 05:00 · F4 Eng. 1 (Reading) — Exam Timer',
    );

    const readingSess = tickSession(preSess, t800 + 5 * 60_000, cues).session;
    expect(formatDocumentTitle(readingExam, readingSess, t800 + 5 * 60_000)).toBe(
      'Reading 10:00 · F4 Eng. 1 (Reading) — Exam Timer',
    );

    const writingSess = tickSession(readingSess, t800 + 15 * 60_000, cues).session;
    expect(formatDocumentTitle(readingExam, writingSess, t800 + 15 * 60_000)).toBe(
      '1:30:00 · F4 Eng. 1 (Reading) — Exam Timer',
    );

    const pausedSess = pauseSession(writingSess, t800 + 25 * 60_000);
    expect(formatDocumentTitle(readingExam, pausedSess, t800 + 30 * 60_000)).toBe(
      'PAUSED 1:20:00 · F4 Eng. 1 (Reading) — Exam Timer',
    );

    const finishedSess = tickSession(writingSess, t800 + 105 * 60_000, cues).session;
    expect(formatDocumentTitle(readingExam, finishedSess, t800 + 105 * 60_000)).toBe(
      'TIME IS UP · F4 Eng. 1 (Reading) — Exam Timer',
    );
  });

  it('picks clean :00 start time leaving full minute for Check Pages ([PRE-1]) and fires PRE-1 + START cleanly', () => {
    const t081700 = new Date(2026, 11, 4, 8, 17, 0).getTime();
    const t081722 = new Date(2026, 11, 4, 8, 17, 22).getTime();
    const t081755 = new Date(2026, 11, 4, 8, 17, 55).getTime();
    const t081756 = new Date(2026, 11, 4, 8, 17, 56).getTime();

    const expected0818 = new Date(2026, 11, 4, 8, 18, 0).getTime();
    const expected0819 = new Date(2026, 11, 4, 8, 19, 0).getTime();
    const expected0820 = new Date(2026, 11, 4, 8, 20, 0).getTime();

    expect(getNextCleanScheduleStartMs(t081700)).toBe(expected0819);
    expect(getNextCleanScheduleStartMs(t081722)).toBe(expected0819);
    expect(getNextCleanScheduleStartMs(t081755)).toBe(expected0819);
    expect(getNextCleanScheduleStartMs(t081756)).toBe(expected0820);

    const cues = parseScript(STANDARD_WRITTEN_SCRIPT).cues;
    const pre1Cue = cues.find((c) => c.triggerTag === '[PRE-1]')!;
    const startCue = cues.find((c) => c.triggerTag === '[START]')!;
    const exam = STARTER_EXAMS.find((e) => e.subject === 'F1 Maths. 1 (Conventional)')!;

    const targetStartMs = getNextCleanScheduleStartMs(t081722);
    const armed = startExamSession(exam, t081722, {
      preExamMs: targetStartMs - t081722,
      cues,
    });
    expect(armed.session.phase).toBe('PRE_EXAM');
    expect(armed.cuesToFire).toHaveLength(0);
    expect(armed.session.skippedCueIds).not.toContain(pre1Cue.id);

    const atCheckPages = tickSession(armed.session, expected0818, cues);
    expect(atCheckPages.session.phase).toBe('PRE_EXAM');
    expect(atCheckPages.cuesToFire.map((c) => c.id)).toEqual([pre1Cue.id]);

    const atStart = tickSession(atCheckPages.session, expected0819, cues);
    expect(atStart.session.phase).toBe('WRITING');
    expect(atStart.cuesToFire.map((c) => c.id)).toEqual([startCue.id]);
  });

  it('applies quick inline exam edits in IDLE and protects Start/End/Duration once running', () => {
    const f4Chem = STARTER_EXAMS.find((e) => e.subject === 'F4 Chemistry')!;

    // 1. IDLE: edits Form ("Form 4" -> "F4"), Subject, Start/End, and auto-recomputes duration
    const idleOk = applyQuickExamEdit(
      f4Chem,
      {
        form: 'Form 4',
        subjectLabel: 'Chemistry Paper 1 (Extended)',
        scheduledStart: '09:00',
        scheduledEnd: '10:45',
      },
      true,
    );
    expect(idleOk.ok).toBe(true);
    if (idleOk.ok) {
      expect(idleOk.exam.form).toBe('F4');
      expect(idleOk.exam.subject).toBe('F4 Chemistry Paper 1 (Extended)');
      expect(idleOk.exam.scheduledStart).toBe('09:00');
      expect(idleOk.exam.scheduledEnd).toBe('10:45');
      expect(idleOk.exam.duration).toBe(105);
      expect(idleOk.exam.examType).toBe(f4Chem.examType);
      expect(idleOk.exam.language).toBe(f4Chem.language);
    }

    // Also avoids duplicating Form prefix if user typed "F4 Chemistry" into Subject field
    const noDupPrefix = applyQuickExamEdit(
      f4Chem,
      {
        form: 'F4',
        subjectLabel: 'F4 Chemistry Paper 1',
        scheduledStart: '08:15',
        scheduledEnd: '09:45',
      },
      true,
    );
    expect(noDupPrefix.ok && noDupPrefix.exam.subject).toBe('F4 Chemistry Paper 1');

    // 2. Validation in IDLE
    const emptySubj = applyQuickExamEdit(
      f4Chem,
      { form: 'F4', subjectLabel: '   ', scheduledStart: '08:15', scheduledEnd: '09:45' },
      true,
    );
    expect(emptySubj.ok).toBe(false);

    const invalidTimes = applyQuickExamEdit(
      f4Chem,
      { form: 'F4', subjectLabel: 'Chemistry', scheduledStart: '10:00', scheduledEnd: '09:30' },
      true,
    );
    expect(invalidTimes.ok).toBe(false);

    // 3. Running (!IDLE): updates Form/Subject safely while locking Start/End/Duration
    const liveRes = applyQuickExamEdit(
      f4Chem,
      {
        form: 'F5',
        subjectLabel: 'Chemistry (Updated Room Paper)',
        scheduledStart: '11:00',
        scheduledEnd: '13:00',
      },
      false,
    );
    expect(liveRes.ok).toBe(true);
    if (liveRes.ok) {
      expect(liveRes.exam.form).toBe('F5');
      expect(liveRes.exam.subject).toBe('F5 Chemistry (Updated Room Paper)');
      expect(liveRes.exam.scheduledStart).toBe(f4Chem.scheduledStart);
      expect(liveRes.exam.scheduledEnd).toBe(f4Chem.scheduledEnd);
      expect(liveRes.exam.duration).toBe(f4Chem.duration);
    }
  });
});

describe('Venue & Date-First Room Schedule', () => {
  it('expands WYHK classroom ranges, official floor aliases, and C-room codes accurately', () => {
    expect(expandVenueString('Rm 3W - Rm 3K, Rm 2W - Rm 2K, Rm 1W - Rm 1Y')).toEqual([
      'Rm 3W',
      'Rm 3Y',
      'Rm 3H',
      'Rm 3K',
      'Rm 2W',
      'Rm 2Y',
      'Rm 2H',
      'Rm 2K',
      'Rm 1W',
      'Rm 1Y',
    ]);
    expect(expandVenueString('Rm 1W - Rm 1K')).toEqual([
      'Rm 1W',
      'Rm 1Y',
      'Rm 1C',
      'Rm 1H',
      'Rm 1K',
    ]);
    expect(expandVenueString('2/F classrooms, IHC')).toEqual([
      'Rm 5K',
      'Rm 5H',
      'Rm 5Y',
      'Rm 5W',
      'Rm 4K',
      'Rm 4H',
      'Rm 4Y',
      'Rm 4W',
      'IHC',
    ]);
    expect(expandVenueString("G/F classrooms, Innovator's Hub")).toEqual([
      'Rm 3K',
      'Rm 3H',
      'Rm 3Y',
      'Rm 3W',
      'Rm 2K',
      'Rm 2H',
      'Rm 2Y',
      'Rm 2W',
      "Innovator's Hub",
    ]);
    expect(expandVenueString('1/F classrooms')).toEqual([
      'Rm 6H',
      'Rm 6Y',
      'Rm 6K',
      'Rm 1K',
      'Rm 1H',
      'Rm 1C',
      'Rm 1Y',
      'Rm 1W',
    ]);
    expect(expandVenueString('C16')).toEqual(['Rm 6K']);
    expect(expandVenueString('Rm C05')).toEqual(['Rm 3W']);
    expect(getVenueRoomCode('Rm 6K')).toBe('C16');
    expect(getVenueFloorLabel('Rm 6K')).toBe('1/F');
    expect(getVenueRoomCode('Rm 3W')).toBe('C05');
    expect(getVenueFloorLabel('Rm 3W')).toBe('G/F');
    expect(getVenueMapColumn('Rm 2W')).toBe(7);
    expect(getVenueMapColumn('Rm 3K')).toBe(0);
    expect(getVenueMapColumn('Rm 6K')).toBe(2);
    expect(getVenueMapColumn('Rm 1W')).toBe(7);

    expect(examMatchesVenue({ venue: '2/F classrooms, IHC' }, 'Rm 4H')).toBe(true);
    expect(examMatchesVenue({ venue: '2/F classrooms, IHC' }, 'Rm 2H')).toBe(false);
    expect(examMatchesVenue({ venue: '2/F classrooms, IHC' }, 'ihc')).toBe(true);
    expect(examMatchesVenue({ venue: "G/F classrooms, Innovator's Hub" }, 'Rm 2H')).toBe(true);
    expect(examMatchesVenue({ venue: 'Rm 5W' }, 'Rm 5Y')).toBe(false);
  });

  it('groups venues strictly top-to-bottom (2/F -> 1/F -> G/F) and left-to-right (C08->C01) with zero Speaking/Innovator venues', () => {
    const groups = extractVenueGroups(STARTER_EXAMS);
    expect(groups.map((g) => g.label)).toEqual([
      'Main Venues',
      '2/F Classrooms',
      '1/F Classrooms',
      'G/F Classrooms',
    ]);
    expect(groups[0].venues).toEqual(['Hall', 'IHC']);
    expect(groups[1].venues).toEqual([
      'Rm 5K',
      'Rm 5H',
      'Rm 5Y',
      'Rm 5W',
      'Rm 4K',
      'Rm 4H',
      'Rm 4Y',
      'Rm 4W',
    ]);
    expect(groups[2].venues).toEqual(['Rm 1Y', 'Rm 1W']);
    expect(groups[3].venues).toEqual([
      'Rm 3K',
      'Rm 3H',
      'Rm 3Y',
      'Rm 3W',
      'Rm 2K',
      'Rm 2H',
      'Rm 2Y',
      'Rm 2W',
    ]);

    const customExams: ExamItem[] = [
      { ...STARTER_EXAMS[0], id: 'c1', venue: 'Rm 6K, Rm 1C' },
      { ...STARTER_EXAMS[0], id: 'c2', venue: 'Rm 7A, Rm 301' },
    ];
    const customGroups = extractVenueGroups(customExams);
    expect(customGroups).toEqual([
      { label: '1/F Classrooms', venues: ['Rm 6K', 'Rm 1C'] },
      { label: 'Other Venues', venues: ['Rm 301', 'Rm 7A'] },
    ]);

    expect(
      isSpeakingExam({ subject: 'F4 Eng. 4 (Speaking)', examType: 'English Oral / Speaking' }),
    ).toBe(true);
    expect(
      isSpeakingExam({ subject: 'F5 Eng. 4 (Speaking)', examType: 'English Written (No Calculator)' }),
    ).toBe(true);
    expect(
      isSpeakingExam({ subject: 'F1 NCS Chin. 1 (Reading)', examType: 'Chinese Written' }),
    ).toBe(false);
    expect(
      isSpeakingExam({ subject: 'Non-Chinese Speaking Chin. 1', examType: 'Chinese Written' }),
    ).toBe(false);
    expect(
      isSpeakingExam({ subject: 'F3 Putonghua (Oral) -3W', examType: 'Chinese / Putonghua Oral' }),
    ).toBe(true);
    expect(
      isSpeakingExam({ subject: 'F1 Putonghua (Written)', examType: 'Chinese Written' }),
    ).toBe(false);
    expect(
      isSpeakingExam({ subject: 'F1 Moral Education', examType: 'English Written (No Calculator)' }),
    ).toBe(false);
  });

  it('builds chronological room sessions on Rm 3W (2026-12-03 & 2026-12-04) without mixing Regular and NCS', () => {
    const dec03 = buildVenueSessionsForDay(STARTER_EXAMS, 'Rm 3W', '2026-12-03');
    expect(dec03.length).toBeGreaterThan(0);
    for (let i = 1; i < dec03.length; i++) {
      expect(dec03[i].scheduledStart >= dec03[i - 1].scheduledStart).toBe(true);
    }
    for (const sess of dec03) {
      expect(examMatchesVenue(sess.primaryExam, 'Rm 3W')).toBe(true);
      if (sess.secondaryExam) {
        expect(examMatchesVenue(sess.secondaryExam, 'Rm 3W')).toBe(true);
      }
    }

    // 2026-12-04 08:15: Rm 3W has F1/F2 Chin. 1 (Dual Regular) + F1 NCS Chin. 1 (Solo NCS),
    // while Rm 3K hosts BOTH Dual Regular and Dual NCS (since F2 NCS Chin. is in Rm 3K only)
    const rm3wDec04Morning = buildVenueSessionsForDay(STARTER_EXAMS, 'Rm 3W', '2026-12-04').filter(
      (s) => s.scheduledStart === '08:15',
    );
    expect(rm3wDec04Morning).toHaveLength(2);
    const regularCard3W = rm3wDec04Morning.find((s) => s.streamLabel === 'Regular');
    const ncsCard3W = rm3wDec04Morning.find((s) => s.streamLabel === 'NCS');
    expect(regularCard3W?.isDual).toBe(true);
    expect(regularCard3W?.primaryExam.subject).toBe('F1 Chin. 1 (Reading)');
    expect(regularCard3W?.secondaryExam?.subject).toBe('F2 Chin. 1 (Reading)');
    expect(ncsCard3W?.isDual).toBe(false);
    expect(ncsCard3W?.primaryExam.subject).toBe('F1 NCS Chin. 1 (Reading)');

    const rm3kDec04Morning = buildVenueSessionsForDay(STARTER_EXAMS, 'Rm 3K', '2026-12-04').filter(
      (s) => s.scheduledStart === '08:15',
    );
    expect(rm3kDec04Morning).toHaveLength(2);
    const ncsCard3K = rm3kDec04Morning.find((s) => s.streamLabel === 'NCS');
    expect(ncsCard3K?.isDual).toBe(true);
    expect(ncsCard3K?.primaryExam.subject).toBe('F1 NCS Chin. 1 (Reading)');
    expect(ncsCard3K?.secondaryExam?.subject).toBe('F2 NCS Chin. 1 (Reading)');
  });

  it('handles multi-paper Hall, IHC, and F4 classroom schedules (2026-12-09, 12-12, 12-16) cleanly', () => {
    // 2026-12-09 at 10:30: F5 Chemistry is solo in Hall; F4 Chin. 2 + F4 NCS Chin. 2 pair in Rm 4Y & Rm 4K
    const hallDec09_1030 = buildVenueSessionsForDay(STARTER_EXAMS, 'Hall', '2026-12-09').filter(
      (s) => s.scheduledStart === '10:30',
    );
    expect(hallDec09_1030).toHaveLength(1);
    expect(hallDec09_1030[0].isDual).toBe(false);
    expect(hallDec09_1030[0].primaryExam.subject).toBe('F5 Chemistry');

    for (const room of ['Rm 4Y', 'Rm 4K']) {
      const f4Chin2Slot = buildVenueSessionsForDay(STARTER_EXAMS, room, '2026-12-09').filter(
        (s) => s.scheduledStart === '10:30',
      );
      expect(f4Chin2Slot).toHaveLength(1);
      expect(f4Chin2Slot[0].isDual).toBe(true);
      expect(f4Chin2Slot[0].primaryExam.subject).toBe('F4 Chin. 2 (Writing)');
      expect(f4Chin2Slot[0].secondaryExam?.subject).toBe('F4 NCS Chin. 2 (Writing)');
    }

    // Saturday Hall exams on 2026-12-12 (08:15 has F4 History, F5 Geography, F5 BAFS)
    const dec12Hall = buildVenueSessionsForDay(STARTER_EXAMS, 'Hall', '2026-12-12');
    expect(dec12Hall.length).toBeGreaterThan(0);
    for (const s of dec12Hall) {
      expect(examMatchesVenue(s.primaryExam, 'Hall')).toBe(true);
    }

    // 2026-12-16 at 10:00: F5 M1 & M2 share IHC (moved from Hall)
    const ihcDec16_1000 = buildVenueSessionsForDay(STARTER_EXAMS, 'IHC', '2026-12-16').filter(
      (s) => s.scheduledStart === '10:00',
    );
    expect(ihcDec16_1000).toHaveLength(1);
    expect(ihcDec16_1000[0].isDual).toBe(true);
    expect(ihcDec16_1000[0].primaryExam.subject).toBe('F5 Mathematics (M1)');
    expect(ihcDec16_1000[0].secondaryExam?.subject).toBe('F5 Mathematics (M2)');
  });

  it('isolates room-specific exceptions: Rm 5W excludes Putonghua Oral (2026-12-08), F1/F2 Putonghua split (2026-12-14), and Rm 4Y/4K vs Rm 4W (2026-12-09)', () => {
    const rm5wDec08 = buildVenueSessionsForDay(STARTER_EXAMS, 'Rm 5W', '2026-12-08');
    const rm5yDec08 = buildVenueSessionsForDay(STARTER_EXAMS, 'Rm 5Y', '2026-12-08');
    const rm3wDec14 = buildVenueSessionsForDay(STARTER_EXAMS, 'Rm 3W', '2026-12-14');
    const rm2wDec14 = buildVenueSessionsForDay(STARTER_EXAMS, 'Rm 2W', '2026-12-14');
    const hasPutonghua = (sessions: ReturnType<typeof buildVenueSessionsForDay>) =>
      sessions.some(
        (s) =>
          s.primaryExam.subject.includes('Putonghua') ||
          Boolean(s.secondaryExam?.subject.includes('Putonghua')),
      );
    expect(hasPutonghua(rm5wDec08)).toBe(false);
    expect(hasPutonghua(rm5yDec08)).toBe(false);
    // 2026-12-14 08:15: F2 Putonghua is in Rm 3W-3K; F1 Putonghua is in Rm 2W-2K, 1W-1Y
    expect(rm3wDec14.find((s) => s.scheduledStart === '08:15')?.primaryExam.subject).toBe(
      'F2 Putonghua (Written)',
    );
    expect(rm3wDec14.find((s) => s.scheduledStart === '08:15')?.isDual).toBe(false);
    expect(rm2wDec14.find((s) => s.scheduledStart === '08:15')?.primaryExam.subject).toBe(
      'F1 Putonghua (Written)',
    );
    expect(rm2wDec14.find((s) => s.scheduledStart === '08:15')?.isDual).toBe(false);

    // 2026-12-03 08:15: F5 NCS Chin. 1 is in Rm 5H-5K (not Hall or Rm 5W)
    const rm5hDec03 = buildVenueSessionsForDay(STARTER_EXAMS, 'Rm 5H', '2026-12-03').find(
      (s) => s.scheduledStart === '08:15',
    );
    const rm5wDec03 = buildVenueSessionsForDay(STARTER_EXAMS, 'Rm 5W', '2026-12-03').find(
      (s) => s.scheduledStart === '08:15',
    );
    expect(rm5hDec03?.isDual).toBe(true);
    expect(rm5hDec03?.secondaryExam?.subject).toBe('F5 NCS Chin. 1 (Reading)');
    expect(rm5wDec03?.isDual).toBe(false);
    expect(rm5wDec03?.primaryExam.subject).toBe('F3 Eng. 1 (Comprehension and Usage)');

    const rm4y0815 = buildVenueSessionsForDay(STARTER_EXAMS, 'Rm 4Y', '2026-12-09').find(
      (s) => s.scheduledStart === '08:15',
    );
    const rm4k0815 = buildVenueSessionsForDay(STARTER_EXAMS, 'Rm 4K', '2026-12-09').find(
      (s) => s.scheduledStart === '08:15',
    );
    const rm4w0815 = buildVenueSessionsForDay(STARTER_EXAMS, 'Rm 4W', '2026-12-09').find(
      (s) => s.scheduledStart === '08:15',
    );
    expect(rm4y0815?.isDual).toBe(true);
    expect(rm4y0815?.secondaryExam?.subject).toBe('F4 NCS Chin. 1 (Reading)');
    expect(rm4k0815?.isDual).toBe(true);
    expect(rm4k0815?.primaryExam.subject).toBe('F4 Chin. 1 (Reading)');
    expect(rm4k0815?.secondaryExam?.subject).toBe('F4 NCS Chin. 1 (Reading)');

    expect(rm4w0815?.isDual).toBe(false);
    expect(rm4w0815?.primaryExam.subject).toBe('F4 Chin. 1 (Reading)');
  });

  it('handles empty days (Rm 3W on 2026-12-05) and finds next venue date & active venues', () => {
    expect(buildVenueSessionsForDay(STARTER_EXAMS, 'Rm 3W', '2026-12-05')).toEqual([]);
    expect(findNextDateForVenue(STARTER_EXAMS, 'Rm 3W', '2026-12-05')).toBe('2026-12-07');

    const activeDec05 = findActiveVenuesOnDate(STARTER_EXAMS, '2026-12-05');
    expect(activeDec05).toContain('Hall');
    expect(activeDec05).not.toContain('Rm 3W');

    const hallDec05 = buildVenueSessionsForDay(STARTER_EXAMS, 'Hall', '2026-12-05');
    expect(hallDec05.some((s) => s.isDual && s.primaryExam.subject === 'F4 Physics' && s.secondaryExam?.subject === 'F5 Physics')).toBe(
      true,
    );
  });

  it('recommends active/upcoming sessions based on local time and classifies statuses', () => {
    const sessions = buildVenueSessionsForDay(STARTER_EXAMS, 'Rm 3W', '2026-12-07');
    expect(sessions.length).toBeGreaterThanOrEqual(2);
    const today = '2026-12-07';

    // 07:45 before morning exam -> picks first session (upcoming)
    const ms0745 = new Date(2026, 11, 7, 7, 45, 0).getTime();
    expect(pickRecommendedSessionForTime(sessions, ms0745, today)?.id).toBe(sessions[0].id);
    expect(getSessionTimeStatus(sessions[0], ms0745, today)).toBe('upcoming');

    // 08:30 during morning exam -> picks first session (now)
    const ms0830 = new Date(2026, 11, 7, 8, 30, 0).getTime();
    expect(pickRecommendedSessionForTime(sessions, ms0830, today)?.id).toBe(sessions[0].id);
    expect(getSessionTimeStatus(sessions[0], ms0830, today)).toBe('now');

    // 09:30 after morning exam (ends 09:15) & before second exam (10:00) -> skips finished and picks next session
    const ms0930 = new Date(2026, 11, 7, 9, 30, 0).getTime();
    expect(getSessionTimeStatus(sessions[0], ms0930, today)).toBe('finished');
    expect(pickRecommendedSessionForTime(sessions, ms0930, today)?.id).toBe(sessions[1].id);
    expect(getSessionTimeStatus(sessions[1], ms0930, today)).toBe('upcoming');

    // Viewing a future date relative to todayIso='2026-12-01' -> picks first session as upcoming
    const msDec01 = new Date(2026, 11, 1, 14, 0, 0).getTime();
    expect(getSessionTimeStatus(sessions[0], msDec01, '2026-12-01')).toBe('upcoming');
    expect(pickRecommendedSessionForTime(sessions, msDec01, '2026-12-01')?.id).toBe(sessions[0].id);
  });

  it('persists and clears assigned device venue independently in localStorage', () => {
    const store = new Map<string, string>();
    const prevStorage = window.localStorage;
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    });

    try {
      expect(loadDeviceVenue()).toBeNull();
      saveDeviceVenue('  Rm 3W  ');
      expect(loadDeviceVenue()).toBe('Rm 3W');
      saveDeviceVenue(null);
      expect(loadDeviceVenue()).toBeNull();
    } finally {
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        value: prevStorage,
      });
    }
  });

  it('automates Schedule Start: arms planned start when on time for Check Pages, or falls back to next ready time when late', () => {
    const standardCues = parseScript(STANDARD_WRITTEN_SCRIPT).cues;
    const chineseCues = parseScript(CHINESE_WRITTEN_SCRIPT).cues;
    const customPre2Cues = parseScript(
      `[PRE-2:E.6 Check Pages] Check your paper.\n[START] Begin.`,
    ).cues;
    const multiPreCues = parseScript(
      `[PRE-5:Prepare Seats] Take your seats.\n[PRE-1:E.6 Check Pages] Check pages.\n[START] Begin.`,
    ).cues;
    const oralNoPreCues = parseScript(`[START] Begin speaking.\n[END] Stop.`).cues;

    expect(getPreExamLeadMinutes(standardCues)).toBe(1);
    expect(getPreExamLeadMinutes(chineseCues)).toBe(1);
    expect(getPreExamLeadMinutes(customPre2Cues)).toBe(2);
    expect(getPreExamLeadMinutes(multiPreCues)).toBe(1);
    expect(getPreExamLeadMinutes(oralNoPreCues)).toBe(0);

    const t = (h: number, m: number, s = 0) => new Date(2026, 11, 4, h, m, s).getTime();

    // 1. On time (08:10:00 for 08:15 exam, PRE-1) -> arms planned 08:15, Check Pages at 08:14
    const onTimePlan = resolveAutoScheduleStart('08:15', t(8, 10, 0), 1);
    expect(onTimePlan).toEqual({
      targetStartMs: t(8, 15, 0),
      checkPagesAtMs: t(8, 14, 0),
      preLeadMinutes: 1,
      source: 'planned',
      isLateStart: false,
    });

    const exam = STARTER_EXAMS.find((e) => e.subject === 'F1 Maths. 1 (Conventional)')!;
    const pre1Cue = standardCues.find((c) => c.triggerTag === '[PRE-1]')!;
    const startCue = standardCues.find((c) => c.triggerTag === '[START]')!;

    const armedOnTime = startExamSession(exam, t(8, 10, 0), {
      preExamMs: onTimePlan.targetStartMs - t(8, 10, 0),
      cues: standardCues,
    });
    expect(armedOnTime.session.phase).toBe('PRE_EXAM');
    expect(armedOnTime.cuesToFire).toHaveLength(0);
    const firedPre = tickSession(armedOnTime.session, t(8, 14, 0), standardCues);
    expect(firedPre.cuesToFire.map((c) => c.id)).toEqual([pre1Cue.id]);
    const firedStart = tickSession(firedPre.session, t(8, 15, 0), standardCues);
    expect(firedStart.session.phase).toBe('WRITING');
    expect(firedStart.cuesToFire.map((c) => c.id)).toEqual([startCue.id]);

    // 2. Exact Check Pages moment (08:14:00 for 08:15 exam) -> still on time, fires PRE-1 immediately & starts 08:15
    const boundaryPlan = resolveAutoScheduleStart('08:15', t(8, 14, 0), 1);
    expect(boundaryPlan.source).toBe('planned');
    expect(boundaryPlan.isLateStart).toBe(false);
    expect(boundaryPlan.targetStartMs).toBe(t(8, 15, 0));
    const armedAtBoundary = startExamSession(exam, t(8, 14, 0), {
      preExamMs: boundaryPlan.targetStartMs - t(8, 14, 0),
      cues: standardCues,
    });
    expect(armedAtBoundary.cuesToFire.map((c) => c.id)).toEqual([pre1Cue.id]);

    // 3. Missed Check Pages by 1s (08:14:01 for 08:15 exam) -> late start, next ready 08:16 (Check Pages 08:15)
    const justLatePlan = resolveAutoScheduleStart('08:15', t(8, 14, 1), 1);
    expect(justLatePlan).toEqual({
      targetStartMs: t(8, 16, 0),
      checkPagesAtMs: t(8, 15, 0),
      preLeadMinutes: 1,
      source: 'next-ready',
      isLateStart: true,
    });

    // 4. Late after planned start (08:17:22 and 08:17:56 for 08:15 exam)
    const latePlan = resolveAutoScheduleStart('08:15', t(8, 17, 22), 1);
    expect(latePlan).toEqual({
      targetStartMs: t(8, 19, 0),
      checkPagesAtMs: t(8, 18, 0),
      preLeadMinutes: 1,
      source: 'next-ready',
      isLateStart: true,
    });
    const lateBoundaryPlan = resolveAutoScheduleStart('08:15', t(8, 17, 56), 1);
    expect(lateBoundaryPlan.targetStartMs).toBe(t(8, 20, 0));
    expect(lateBoundaryPlan.checkPagesAtMs).toBe(t(8, 19, 0));

    // 5. Custom [PRE-2] lead time: on time at 08:12 -> 08:15; late at 08:13:10 -> Check Pages 08:14, Start 08:16
    expect(resolveAutoScheduleStart('08:15', t(8, 12, 0), 2)).toEqual({
      targetStartMs: t(8, 15, 0),
      checkPagesAtMs: t(8, 13, 0),
      preLeadMinutes: 2,
      source: 'planned',
      isLateStart: false,
    });
    expect(resolveAutoScheduleStart('08:15', t(8, 13, 10), 2)).toEqual({
      targetStartMs: t(8, 16, 0),
      checkPagesAtMs: t(8, 14, 0),
      preLeadMinutes: 2,
      source: 'next-ready',
      isLateStart: true,
    });

    // 6. Zero-PRE script (Oral): on time at 08:10 -> 08:15; late at 08:17:22 -> 08:18 (no Check Pages offset)
    expect(resolveAutoScheduleStart('08:15', t(8, 10, 0), 0)).toEqual({
      targetStartMs: t(8, 15, 0),
      checkPagesAtMs: null,
      preLeadMinutes: 0,
      source: 'planned',
      isLateStart: false,
    });
    expect(resolveAutoScheduleStart('08:15', t(8, 17, 22), 0)).toEqual({
      targetStartMs: t(8, 18, 0),
      checkPagesAtMs: null,
      preLeadMinutes: 0,
      source: 'next-ready',
      isLateStart: true,
    });
  });
});


