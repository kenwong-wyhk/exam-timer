import type { ExamItem, ExamLanguage } from '../types';

const F1_F2_ROOMS = 'Rm 3W - Rm 3K, Rm 2W - Rm 2K, Rm 1W - Rm 1Y';
const F1_LOWER_ROOMS = 'Rm 2W - Rm 2K, Rm 1W - Rm 1Y';
const F2_GF_ROOMS = 'Rm 3W - Rm 3K, Rm 2W - Rm 2K';
const F2_3_ROOMS = 'Rm 3W - Rm 3K';
const F3_ROOMS = 'Rm 5W - Rm 5K';
const F3_NCS_ROOMS = 'Rm 5H - Rm 5K';
const F4_ROOMS = 'Rm 4W - Rm 4K';
const F4_NCS_ROOMS = 'Rm 4Y, Rm 4K';
const FLAG_RAISING_NOTE = 'Flag Raising Ceremony starts at 8:10.';
const F1_MATH_NOTE = 'NO calculators allowed for Form 1 Mid-Year Mathematics (Handbook Section D).';

type CompactExamRow = [
  id: string,
  form: string,
  examDate: string,
  examDay: string,
  scheduledStart: string,
  scheduledEnd: string,
  subject: string,
  duration: number,
  venue: string,
  examType: string,
  language: ExamLanguage,
  materials?: string,
  notes?: string,
  readingTime?: number,
];

function buildExam(row: CompactExamRow): ExamItem {
  const [
    id,
    form,
    examDate,
    examDay,
    scheduledStart,
    scheduledEnd,
    subject,
    duration,
    venue,
    examType,
    language,
    materials = '',
    notes = '',
    readingTime = 0,
  ] = row;

  const defaultMaterials =
    language === 'zh-HK' || language === 'zh-CN'
      ? '試卷一份及答題簿／答題紙'
      : subject.includes('Multiple Choice')
        ? 'a question paper and one Multiple-Choice Answer Sheet'
        : 'one Question-Answer Book';

  return {
    id,
    form,
    examDate,
    examDay,
    scheduledStart,
    scheduledEnd,
    subject,
    duration,
    readingTime,
    venue,
    examType,
    language,
    materials: materials || defaultMaterials,
    notes,
    voiceURI: '',
  };
}

/**
 * Complete Wah Yan College, Hong Kong 2026-27 Mid-Year Examination Timetable (Dec 2026)
 * Generated directly from the official Form 1–5 timetable PDFs and Chief Invigilator's Handbook A.
 */
const RAW_TIMETABLE_ROWS: CompactExamRow[] = [
  // ===================== FORM 1 (16 papers) =====================
  ['wyhk-2627-f1-01', 'F1', '2026-12-03', 'Day 1', '08:15', '09:00', 'F1 Geography', 45, F1_F2_ROOMS, 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f1-02', 'F1', '2026-12-04', 'Day 2', '08:15', '09:15', 'F1 Chin. 1 (Reading)', 60, F1_F2_ROOMS, 'Chinese Written', 'zh-HK', '試題答題簿一本', FLAG_RAISING_NOTE],
  ['wyhk-2627-f1-03', 'F1', '2026-12-04', 'Day 2', '08:15', '09:15', 'F1 NCS Chin. 1 (Reading)', 60, F1_F2_ROOMS, 'Chinese Written', 'zh-HK', '試題答題簿一本', FLAG_RAISING_NOTE],
  ['wyhk-2627-f1-04', 'F1', '2026-12-04', 'Day 2', '10:00', '11:00', 'F1 Chin. 2 (Writing)', 60, F1_F2_ROOMS, 'Chinese Written', 'zh-HK', '試卷一份及作答紙／答題簿'],
  ['wyhk-2627-f1-05', 'F1', '2026-12-04', 'Day 2', '10:00', '11:00', 'F1 NCS Chin. 2 (Writing)', 60, F1_F2_ROOMS, 'Chinese Written', 'zh-HK', '試卷一份及作答紙／答題簿'],
  ['wyhk-2627-f1-06', 'F1', '2026-12-07', 'Day 4', '08:15', '09:15', 'F1 Eng. 2 (Writing)', 60, F1_F2_ROOMS, 'English Written (No Calculator)', 'en'],
  ['wyhk-2627-f1-07', 'F1', '2026-12-07', 'Day 4', '10:00', '10:45', 'F1 Citizenship, Economics and Society', 45, F1_F2_ROOMS, 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f1-08', 'F1', '2026-12-09', 'Day 6', '08:15', '09:15', 'F1 Integrated Science', 60, F1_F2_ROOMS, 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f1-09', 'F1', '2026-12-10', 'Day 7', '08:15', '09:30', 'F1 Maths. 1 (Conventional)', 75, F1_F2_ROOMS, 'English Written (No Calculator)', 'en', 'one Question-Answer Book and one Rough Work Sheet', F1_MATH_NOTE],
  ['wyhk-2627-f1-10', 'F1', '2026-12-10', 'Day 7', '10:15', '11:15', 'F1 Maths. 2 (Multiple Choice)', 60, F1_F2_ROOMS, 'English Written (No Calculator)', 'en', 'a question paper, one Multiple-Choice Answer Sheet and one Rough Work Sheet', F1_MATH_NOTE],
  ['wyhk-2627-f1-11', 'F1', '2026-12-11', 'Day 8', '08:15', '09:00', 'F1 Ignatian Values Education', 45, F1_F2_ROOMS, 'English Written (No Calculator)', 'en', '', FLAG_RAISING_NOTE],
  ['wyhk-2627-f1-12', 'F1', '2026-12-14', 'Day 10', '08:15', '08:45', 'F1 Putonghua (Written)', 30, F1_LOWER_ROOMS, 'Chinese Written', 'zh-CN', '試卷一份及答題紙一張', 'Putonghua examination — announcements spoken in Putonghua (zh-CN).'],
  ['wyhk-2627-f1-13', 'F1', '2026-12-14', 'Day 10', '09:30', '10:10', 'F1 Eng. 3 (Dictation)', 40, 'Hall', 'English Listening / Dictation', 'en', 'one Dictation Answer Sheet'],
  ['wyhk-2627-f1-14', 'F1', '2026-12-15', 'Day 11', '08:15', '09:15', 'F1 Eng. 1 (Comprehension and Usage)', 60, F1_LOWER_ROOMS, 'English Written (No Calculator)', 'en'],
  ['wyhk-2627-f1-15', 'F1', '2026-12-15', 'Day 11', '10:00', '11:00', 'F1 History', 60, F1_LOWER_ROOMS, 'English Written (No Calculator)', 'en'],
  ['wyhk-2627-f1-16', 'F1', '2026-12-16', 'Day 12', '08:15', '09:15', 'F1 Chinese History', 60, F1_F2_ROOMS, 'Chinese Written', 'zh-HK', '試題答題簿一本'],

  // ===================== FORM 2 (16 papers) =====================
  ['wyhk-2627-f2-01', 'F2', '2026-12-03', 'Day 1', '08:15', '09:00', 'F2 Ignatian Values Education', 45, F1_F2_ROOMS, 'English Written (No Calculator)', 'en'],
  ['wyhk-2627-f2-02', 'F2', '2026-12-04', 'Day 2', '08:15', '09:15', 'F2 Chin. 1 (Reading)', 60, F1_F2_ROOMS, 'Chinese Written', 'zh-HK', '試題答題簿一本', FLAG_RAISING_NOTE],
  ['wyhk-2627-f2-03', 'F2', '2026-12-04', 'Day 2', '08:15', '09:15', 'F2 NCS Chin. 1 (Reading)', 60, 'Rm 3K', 'Chinese Written', 'zh-HK', '試題答題簿一本', FLAG_RAISING_NOTE],
  ['wyhk-2627-f2-04', 'F2', '2026-12-04', 'Day 2', '10:00', '11:00', 'F2 Chin. 2 (Writing)', 60, F1_F2_ROOMS, 'Chinese Written', 'zh-HK', '試卷一份及作答紙／答題簿'],
  ['wyhk-2627-f2-05', 'F2', '2026-12-04', 'Day 2', '10:00', '11:00', 'F2 NCS Chin. 2 (Writing)', 60, 'Rm 3K', 'Chinese Written', 'zh-HK', '試卷一份及作答紙／答題簿'],
  ['wyhk-2627-f2-06', 'F2', '2026-12-07', 'Day 4', '08:15', '09:15', 'F2 Eng. 2 (Writing)', 60, F1_F2_ROOMS, 'English Written (No Calculator)', 'en'],
  ['wyhk-2627-f2-07', 'F2', '2026-12-07', 'Day 4', '10:00', '10:45', 'F2 Citizenship, Economics and Society', 45, F1_F2_ROOMS, 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f2-08', 'F2', '2026-12-09', 'Day 6', '08:15', '09:15', 'F2 History', 60, F1_F2_ROOMS, 'English Written (No Calculator)', 'en'],
  ['wyhk-2627-f2-09', 'F2', '2026-12-09', 'Day 6', '10:00', '11:00', 'F2 Eng. 1 (Comprehension and Usage)', 60, F2_3_ROOMS, 'English Written (No Calculator)', 'en'],
  ['wyhk-2627-f2-10', 'F2', '2026-12-10', 'Day 7', '08:15', '09:30', 'F2 Maths. 1 (Conventional)', 75, F1_F2_ROOMS, 'English Written (Calculator)', 'en', 'one Question-Answer Book and one Rough Work Sheet'],
  ['wyhk-2627-f2-11', 'F2', '2026-12-10', 'Day 7', '10:15', '11:15', 'F2 Maths. 2 (Multiple Choice)', 60, F1_F2_ROOMS, 'English Written (Calculator)', 'en', 'a question paper, one Multiple-Choice Answer Sheet and one Rough Work Sheet'],
  ['wyhk-2627-f2-12', 'F2', '2026-12-11', 'Day 8', '08:15', '09:00', 'F2 Geography', 45, F1_F2_ROOMS, 'English Written (Calculator)', 'en', '', FLAG_RAISING_NOTE],
  ['wyhk-2627-f2-13', 'F2', '2026-12-14', 'Day 10', '08:15', '08:45', 'F2 Putonghua (Written)', 30, F2_3_ROOMS, 'Chinese Written', 'zh-CN', '試卷一份及答題紙一張', 'Putonghua examination — announcements spoken in Putonghua (zh-CN).'],
  ['wyhk-2627-f2-14', 'F2', '2026-12-14', 'Day 10', '09:30', '10:30', 'F2 Integrated Science', 60, F2_GF_ROOMS, 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f2-15', 'F2', '2026-12-15', 'Day 11', '08:15', '08:55', 'F2 Eng. 3 (Dictation)', 40, 'Hall', 'English Listening / Dictation', 'en', 'one Dictation Answer Sheet'],
  ['wyhk-2627-f2-16', 'F2', '2026-12-16', 'Day 12', '08:15', '09:15', 'F2 Chinese History', 60, F1_F2_ROOMS, 'Chinese Written', 'zh-HK', '試題答題簿一本'],

  // ===================== FORM 3 (17 papers) =====================
  ['wyhk-2627-f3-01', 'F3', '2026-12-03', 'Day 1', '08:15', '09:30', 'F3 Eng. 1 (Comprehension and Usage)', 75, F3_ROOMS, 'English Written (No Calculator)', 'en'],
  ['wyhk-2627-f3-02', 'F3', '2026-12-03', 'Day 1', '10:15', '11:00', 'F3 Eng. 3 (Listening)', 45, F3_ROOMS, 'English Listening / Dictation', 'en'],
  ['wyhk-2627-f3-03', 'F3', '2026-12-04', 'Day 2', '08:15', '09:00', 'F3 Ignatian Values Education', 45, F3_ROOMS, 'English Written (No Calculator)', 'en', '', FLAG_RAISING_NOTE],
  ['wyhk-2627-f3-04', 'F3', '2026-12-07', 'Day 4', '08:15', '09:15', 'F3 Chin. 1 (Reading)', 60, F3_ROOMS, 'Chinese Written', 'zh-HK', '試題答題簿一本'],
  ['wyhk-2627-f3-05', 'F3', '2026-12-07', 'Day 4', '08:15', '09:15', 'F3 NCS Chin. 1 (Reading)', 60, F3_NCS_ROOMS, 'Chinese Written', 'zh-HK', '試題答題簿一本'],
  ['wyhk-2627-f3-06', 'F3', '2026-12-07', 'Day 4', '10:00', '11:15', 'F3 Eng. 2 (Writing)', 75, F3_ROOMS, 'English Written (No Calculator)', 'en'],
  ['wyhk-2627-f3-07', 'F3', '2026-12-08', 'Day 5', '08:15', '09:15', 'F3 Chin. 2 (Writing)', 60, F3_ROOMS, 'Chinese Written', 'zh-HK', '試卷一份及作答紙／答題簿'],
  ['wyhk-2627-f3-08', 'F3', '2026-12-08', 'Day 5', '08:15', '09:15', 'F3 NCS Chin. 2 (Writing)', 60, F3_NCS_ROOMS, 'Chinese Written', 'zh-HK', '試卷一份及作答紙／答題簿'],
  ['wyhk-2627-f3-10', 'F3', '2026-12-09', 'Day 6', '08:15', '09:15', 'F3 History', 60, F3_ROOMS, 'English Written (No Calculator)', 'en'],
  ['wyhk-2627-f3-11', 'F3', '2026-12-09', 'Day 6', '10:00', '11:00', 'F3 Chinese History', 60, F3_ROOMS, 'Chinese Written', 'zh-HK', '試題答題簿一本'],
  ['wyhk-2627-f3-12', 'F3', '2026-12-10', 'Day 7', '08:15', '09:45', 'F3 Maths. 1 (Conventional)', 90, F3_ROOMS, 'English Written (Calculator)', 'en', 'one Question-Answer Book and one Rough Work Sheet'],
  ['wyhk-2627-f3-13', 'F3', '2026-12-10', 'Day 7', '10:30', '11:30', 'F3 Maths. 2 (Multiple Choice)', 60, F3_ROOMS, 'English Written (Calculator)', 'en', 'a question paper, one Multiple-Choice Answer Sheet and one Rough Work Sheet'],
  ['wyhk-2627-f3-14', 'F3', '2026-12-11', 'Day 8', '08:15', '09:00', 'F3 Chemistry', 45, F3_ROOMS, 'English Written (Calculator)', 'en', '', FLAG_RAISING_NOTE],
  ['wyhk-2627-f3-15', 'F3', '2026-12-11', 'Day 8', '09:45', '10:30', 'F3 Citizenship, Economics and Society', 45, F3_ROOMS, 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f3-16', 'F3', '2026-12-14', 'Day 10', '08:15', '09:00', 'F3 Biology', 45, F3_ROOMS, 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f3-18', 'F3', '2026-12-15', 'Day 11', '08:15', '09:00', 'F3 Physics', 45, F3_ROOMS, 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f3-20', 'F3', '2026-12-16', 'Day 12', '08:15', '09:15', 'F3 Geography', 60, F3_ROOMS, 'English Written (Calculator)', 'en'],

  // ===================== FORM 4 (20 papers) =====================
  ['wyhk-2627-f4-01', 'F4', '2026-12-03', 'Day 1', '08:15', '09:15', 'F4 Ignatian Values Education', 60, F4_ROOMS, 'English Written (No Calculator)', 'en'],
  ['wyhk-2627-f4-02', 'F4', '2026-12-03', 'Day 1', '10:00', '11:30', 'F4 Biology', 90, F4_ROOMS, 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f4-03', 'F4', '2026-12-04', 'Day 2', '08:15', '09:45', 'F4 Eng. 1 (Reading)', 90, 'Hall', 'English Written (No Calculator)', 'en', 'one Question-Answer Book and one Reading Passages Booklet', FLAG_RAISING_NOTE],
  ['wyhk-2627-f4-04', 'F4', '2026-12-04', 'Day 2', '10:30', '12:30', 'F4 Eng. 2 (Writing)', 120, 'Hall', 'English Written (No Calculator)', 'en'],
  ['wyhk-2627-f4-05', 'F4', '2026-12-05', 'Day 3', '08:15', '09:45', 'F4 Physics', 90, 'Hall', 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f4-06', 'F4', '2026-12-07', 'Day 4', '08:15', '10:35', 'F4 Eng. 3 (Listening & Integrated Skills)', 140, F4_ROOMS, 'English Listening / Dictation', 'en', 'one Question-Answer Book and one Data File'],
  ['wyhk-2627-f4-07', 'F4', '2026-12-09', 'Day 6', '08:15', '09:45', 'F4 Chin. 1 (Reading)', 90, F4_ROOMS, 'Chinese Written', 'zh-HK', '試題答題簿一本及閱讀能力考材一本'],
  ['wyhk-2627-f4-08', 'F4', '2026-12-09', 'Day 6', '08:15', '09:15', 'F4 NCS Chin. 1 (Reading)', 60, F4_NCS_ROOMS, 'Chinese Written', 'zh-HK', '試題答題簿一本'],
  ['wyhk-2627-f4-09', 'F4', '2026-12-09', 'Day 6', '10:30', '12:00', 'F4 Chin. 2 (Writing)', 90, F4_ROOMS, 'Chinese Written', 'zh-HK', '試卷一份及寫作答題簿一本'],
  ['wyhk-2627-f4-10', 'F4', '2026-12-09', 'Day 6', '10:30', '11:30', 'F4 NCS Chin. 2 (Writing)', 60, F4_NCS_ROOMS, 'Chinese Written', 'zh-HK', '試卷一份及寫作答題簿一本'],
  ['wyhk-2627-f4-11', 'F4', '2026-12-10', 'Day 7', '08:15', '09:45', 'F4 Maths. 1 (Conventional)', 90, 'Hall', 'English Written (Calculator)', 'en', 'one Question-Answer Book and one Rough Work Sheet'],
  ['wyhk-2627-f4-12', 'F4', '2026-12-10', 'Day 7', '10:30', '11:30', 'F4 Maths. 2 (Multiple Choice)', 60, 'Hall', 'English Written (Calculator)', 'en', 'a question paper, one Multiple-Choice Answer Sheet and one Rough Work Sheet'],
  ['wyhk-2627-f4-13', 'F4', '2026-12-11', 'Day 8', '08:15', '09:15', 'F4 Citizenship and Social Development', 60, 'Hall', 'English Written (Calculator)', 'en', '', FLAG_RAISING_NOTE],
  ['wyhk-2627-f4-14', 'F4', '2026-12-11', 'Day 8', '10:00', '11:00', 'F4 Information & Communication Technology', 60, 'IHC', 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f4-15', 'F4', '2026-12-12', 'Day 9', '08:15', '09:45', 'F4 History', 90, 'Hall', 'English Written (No Calculator)', 'en'],
  ['wyhk-2627-f4-16', 'F4', '2026-12-12', 'Day 9', '10:30', '11:45', 'F4 Business, Accounting and Financial Studies', 75, 'Hall', 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f4-17', 'F4', '2026-12-14', 'Day 10', '08:15', '09:45', 'F4 Chinese History', 90, 'IHC', 'Chinese Written', 'zh-HK', '試題答題簿一本'],
  ['wyhk-2627-f4-18', 'F4', '2026-12-14', 'Day 10', '10:30', '11:45', 'F4 Economics', 75, 'IHC', 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f4-19', 'F4', '2026-12-15', 'Day 11', '08:15', '09:45', 'F4 Chemistry', 90, 'IHC', 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f4-20', 'F4', '2026-12-15', 'Day 11', '10:30', '12:00', 'F4 Geography', 90, 'IHC', 'English Written (Calculator)', 'en'],

  // ===================== FORM 5 (22 papers) =====================
  ['wyhk-2627-f5-01', 'F5', '2026-12-03', 'Day 1', '08:15', '09:45', 'F5 Chin. 1 (Reading)', 90, 'Hall', 'Chinese Written', 'zh-HK', '試題答題簿一本及閱讀能力考材一本'],
  ['wyhk-2627-f5-02', 'F5', '2026-12-03', 'Day 1', '08:15', '09:15', 'F5 NCS Chin. 1 (Reading)', 60, F3_NCS_ROOMS, 'Chinese Written', 'zh-HK', '試題答題簿一本'],
  ['wyhk-2627-f5-03', 'F5', '2026-12-03', 'Day 1', '10:30', '12:45', 'F5 Chin. 2 (Writing)', 135, 'Hall', 'Chinese Written', 'zh-HK', '試卷一份及寫作答題簿一本'],
  ['wyhk-2627-f5-04', 'F5', '2026-12-03', 'Day 1', '10:30', '11:30', 'F5 NCS Chin. 2 (Writing)', 60, F3_NCS_ROOMS, 'Chinese Written', 'zh-HK', '試卷一份及寫作答題簿一本'],
  ['wyhk-2627-f5-05', 'F5', '2026-12-04', 'Day 2', '08:15', '09:45', 'F5 Eng. 1 (Reading)', 90, 'Hall', 'English Written (No Calculator)', 'en', 'one Question-Answer Book and one Reading Passages Booklet', FLAG_RAISING_NOTE],
  ['wyhk-2627-f5-06', 'F5', '2026-12-04', 'Day 2', '10:30', '12:30', 'F5 Eng. 2 (Writing)', 120, 'Hall', 'English Written (No Calculator)', 'en'],
  ['wyhk-2627-f5-07', 'F5', '2026-12-05', 'Day 3', '08:15', '09:45', 'F5 Physics', 90, 'Hall', 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f5-08', 'F5', '2026-12-07', 'Day 4', '08:15', '10:35', 'F5 Eng. 3 (Listening & Integrated Skills)', 140, 'Hall', 'English Listening / Dictation', 'en', 'one Question-Answer Book and one Data File'],
  ['wyhk-2627-f5-09', 'F5', '2026-12-09', 'Day 6', '08:15', '09:35', 'F5 Citizenship and Social Development', 80, 'Hall', 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f5-10', 'F5', '2026-12-09', 'Day 6', '10:30', '12:00', 'F5 Chemistry', 90, 'Hall', 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f5-11', 'F5', '2026-12-10', 'Day 7', '08:15', '09:55', 'F5 Economics', 100, 'IHC', 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f5-12', 'F5', '2026-12-10', 'Day 7', '10:40', '12:10', 'F5 Biology', 90, 'IHC', 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f5-13', 'F5', '2026-12-11', 'Day 8', '08:15', '09:15', 'F5 Maths. 2 (Multiple Choice)', 60, 'Hall', 'English Written (Calculator)', 'en', 'a question paper, one Multiple-Choice Answer Sheet and one Rough Work Sheet', FLAG_RAISING_NOTE],
  ['wyhk-2627-f5-14', 'F5', '2026-12-11', 'Day 8', '10:00', '11:45', 'F5 Maths. 1 (Conventional)', 105, 'Hall', 'English Written (Calculator)', 'en', 'one Question-Answer Book and one Rough Work Sheet'],
  ['wyhk-2627-f5-15', 'F5', '2026-12-12', 'Day 9', '08:15', '09:45', 'F5 Geography', 90, 'Hall', 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f5-16', 'F5', '2026-12-12', 'Day 9', '08:15', '09:45', 'F5 Business, Accounting and Financial Studies', 90, 'Hall', 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f5-17', 'F5', '2026-12-12', 'Day 9', '10:30', '12:15', 'F5 History', 105, 'Hall', 'English Written (No Calculator)', 'en'],
  ['wyhk-2627-f5-18', 'F5', '2026-12-14', 'Day 10', '08:15', '09:45', 'F5 Chinese History', 90, 'IHC', 'Chinese Written', 'zh-HK', '試題答題簿一本'],
  ['wyhk-2627-f5-19', 'F5', '2026-12-14', 'Day 10', '10:30', '12:00', 'F5 Information & Communication Technology', 90, 'IHC', 'English Written (Calculator)', 'en'],
  ['wyhk-2627-f5-21', 'F5', '2026-12-16', 'Day 12', '08:15', '09:15', 'F5 Ignatian Values Education', 60, 'Hall', 'English Written (No Calculator)', 'en'],
  ['wyhk-2627-f5-22', 'F5', '2026-12-16', 'Day 12', '10:00', '11:30', 'F5 Mathematics (M1)', 90, 'IHC', 'English Written (Calculator)', 'en', 'one Question-Answer Book and one Rough Work Sheet'],
  ['wyhk-2627-f5-23', 'F5', '2026-12-16', 'Day 12', '10:00', '11:30', 'F5 Mathematics (M2)', 90, 'IHC', 'English Written (Calculator)', 'en', 'one Question-Answer Book and one Rough Work Sheet'],
];

/**
 * Official Dec 2026 timetable venue updates applied when migrating cached v1–v6 browser configs to v7.
 * Only replaces venues that still match the previous built-in assignment (preserving custom manual edits).
 */
export const V7_TIMETABLE_VENUE_MIGRATIONS: Record<
  string,
  { oldVenue: string; newVenue: string }
> = {
  'wyhk-2627-f1-12': { oldVenue: F1_F2_ROOMS, newVenue: F1_LOWER_ROOMS },
  'wyhk-2627-f1-14': { oldVenue: F1_F2_ROOMS, newVenue: F1_LOWER_ROOMS },
  'wyhk-2627-f1-15': { oldVenue: F1_F2_ROOMS, newVenue: F1_LOWER_ROOMS },
  'wyhk-2627-f2-03': { oldVenue: F1_F2_ROOMS, newVenue: 'Rm 3K' },
  'wyhk-2627-f2-05': { oldVenue: F1_F2_ROOMS, newVenue: 'Rm 3K' },
  'wyhk-2627-f2-09': { oldVenue: F1_F2_ROOMS, newVenue: F2_3_ROOMS },
  'wyhk-2627-f2-13': { oldVenue: F1_F2_ROOMS, newVenue: F2_3_ROOMS },
  'wyhk-2627-f2-14': { oldVenue: F1_F2_ROOMS, newVenue: F2_GF_ROOMS },
  'wyhk-2627-f3-05': { oldVenue: F3_ROOMS, newVenue: F3_NCS_ROOMS },
  'wyhk-2627-f3-08': { oldVenue: F3_ROOMS, newVenue: F3_NCS_ROOMS },
  'wyhk-2627-f4-08': { oldVenue: 'Rm 4K', newVenue: F4_NCS_ROOMS },
  'wyhk-2627-f4-09': { oldVenue: 'Hall', newVenue: F4_ROOMS },
  'wyhk-2627-f4-10': { oldVenue: 'Hall', newVenue: F4_NCS_ROOMS },
  'wyhk-2627-f5-02': { oldVenue: 'Hall', newVenue: F3_NCS_ROOMS },
  'wyhk-2627-f5-04': { oldVenue: 'Hall', newVenue: F3_NCS_ROOMS },
  'wyhk-2627-f5-22': { oldVenue: 'Hall', newVenue: 'IHC' },
  'wyhk-2627-f5-23': { oldVenue: 'Hall', newVenue: 'IHC' },
};

export const WYHK_2627_MIDYEAR_EXAMS: ExamItem[] = RAW_TIMETABLE_ROWS.map(buildExam);
