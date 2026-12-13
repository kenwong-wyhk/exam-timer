import type {
  AppPreferences,
  ConfigMetadata,
  ExamItem,
  PersistedAppData,
  ScriptConfig,
  VoiceSettings,
} from '../types';
import { WYHK_2627_MIDYEAR_EXAMS } from './wyhk2627Timetable';

export const ENGLISH_CALC_SCRIPT = `# WYHK Chief Invigilator's Handbook A — English Written (Calculator Permitted)
# Pre-exam cues (E.4, E.5, E.6 Part 1) default to [MANUAL] so the invigilator triggers them when the room is ready.
# Inline [PAUSE:Xs] inserts silent compliance pauses without speaking the tag aloud.

[MANUAL:E.4 Checking Belongings] Check that you have taken the correct seat. Put all the stationery you need to use on your desk. If you have brought a pencil case, put it in your bag or under your chair. [PAUSE:3] If you intend to use a calculator during the examination, put the calculator on your desk. Remove the calculator cover and place it inside your bag or under the chair. Check your calculator now to make sure that no writings or markings have been made on the calculator. [PAUSE:3] If you have brought a mobile phone, take out the phone now. [PAUSE:3] Check to see if it has been switched off. If not, switch it off now. [PAUSE:3] You should also ensure that the alarm function of the phone has been turned off and no sound will be emitted. [PAUSE:15] Now place the phone under your chair in a position clearly visible to the invigilators. [PAUSE:3] If you have brought any electronic devices or articles that can emit sound, switch them off now and put them in your bag. [PAUSE:3] If you have notes, pieces of paper, books and dictionaries etc., put them in your bag. Zip up your bag and put it under your chair. Do not leave your bag in the aisle. Please note that if you are found to have any unauthorised materials on your desk or in the drawer of your desk, on your body or in your clothing or any electronic devices switched on during the examination, you will receive a mark penalty, subject downgrading or even be disqualified from the examination. [PAUSE:3] Put up your hand if you have any questions.

[MANUAL:E.5 Distribute Papers] The Question Papers will be distributed now. Make sure you have put away all unauthorised articles; otherwise you will be penalised. [PAUSE:10] Do not turn over your Question Papers and do not start writing until you are told to do so.

[MANUAL:E.6 Check Desk Items] You should have on your desk {materials}. Put up your hand if you do not. [PAUSE:3] Do not turn over the question paper and do not start writing until you are told to do so.

[PRE-1:E.6 Check Pages] Check your question paper to make sure that there are no missing questions. Words like 'End of Paper' or 'End of Section' should appear after the last question. [PAUSE:10] Close the question paper after checking. After the announcement of the start of the examination, you should first write your Name, Class and Class number in the boxes provided on the front cover of the question paper and answer sheet.

[START:E.7 Start Examination] According to the clock, the time is {start_time}. The finishing time is {end_time}. You may now start.

[REMAIN-15:G.1 15 Min Remaining] You have 15 minutes left.

[REMAIN-5:G.1 5 Min Remaining] You have 5 minutes left. Make sure you have written your name, class and class number on the question paper, answer sheet and supplementary answer sheet. Cross out all unwanted materials. You will not be allowed to write anything after the "Time is up" announcement.

[END:G.2 Stop Working] The time now is {end_time}. Time is up. Stop working. Put down all your stationery. [PAUSE:10] Do not pack your personal belongings until you are told to do so. Close your Question Paper and Answer Sheet. You must not work on your answers now, otherwise you will receive a mark penalty. [PAUSE:3] If you have supplementary answer sheets, put them in your Answer Book.

[MANUAL:G.5 Dismissal] You may now pack your personal belongings. You may now leave.`;

export const ENGLISH_NO_CALC_SCRIPT = `# WYHK Chief Invigilator's Handbook A — English Written (No Calculator)
# Omits calculator permission per Section D (Form 1 Mid-Year Mathematics & all language examinations).

[MANUAL:E.4 Checking Belongings] Check that you have taken the correct seat. Put all the stationery you need to use on your desk. If you have brought a pencil case, put it in your bag or under your chair. [PAUSE:3] Please note that no calculators are permitted for this examination. If you have brought a calculator, place it inside your bag. [PAUSE:3] If you have brought a mobile phone, take out the phone now. [PAUSE:3] Check to see if it has been switched off. If not, switch it off now. [PAUSE:3] You should also ensure that the alarm function of the phone has been turned off and no sound will be emitted. [PAUSE:15] Now place the phone under your chair in a position clearly visible to the invigilators. [PAUSE:3] If you have brought any electronic devices or articles that can emit sound, switch them off now and put them in your bag. [PAUSE:3] If you have notes, pieces of paper, books and dictionaries etc., put them in your bag. Zip up your bag and put it under your chair. Do not leave your bag in the aisle. Please note that if you are found to have any unauthorised materials on your desk or in the drawer of your desk, on your body or in your clothing or any electronic devices switched on during the examination, you will receive a mark penalty, subject downgrading or even be disqualified from the examination. [PAUSE:3] Put up your hand if you have any questions.

[MANUAL:E.5 Distribute Papers] The Question Papers will be distributed now. Make sure you have put away all unauthorised articles; otherwise you will be penalised. [PAUSE:10] Do not turn over your Question Papers and do not start writing until you are told to do so.

[MANUAL:E.6 Check Desk Items] You should have on your desk {materials}. Put up your hand if you do not. [PAUSE:3] Do not turn over the question paper and do not start writing until you are told to do so.

[PRE-1:E.6 Check Pages] Check your question paper to make sure that there are no missing questions. Words like 'End of Paper' or 'End of Section' should appear after the last question. [PAUSE:10] Close the question paper after checking. After the announcement of the start of the examination, you should first write your Name, Class and Class number in the boxes provided on the front cover of the question paper and answer sheet.

[START:E.7 Start Examination] According to the clock, the time is {start_time}. The finishing time is {end_time}. You may now start.

[REMAIN-15:G.1 15 Min Remaining] You have 15 minutes left.

[REMAIN-5:G.1 5 Min Remaining] You have 5 minutes left. Make sure you have written your name, class and class number on the question paper, answer sheet and supplementary answer sheet. Cross out all unwanted materials. You will not be allowed to write anything after the "Time is up" announcement.

[END:G.2 Stop Working] The time now is {end_time}. Time is up. Stop working. Put down all your stationery. [PAUSE:10] Do not pack your personal belongings until you are told to do so. Close your Question Paper and Answer Sheet. You must not work on your answers now, otherwise you will receive a mark penalty. [PAUSE:3] If you have supplementary answer sheets, put them in your Answer Book.

[MANUAL:G.5 Dismissal] You may now pack your personal belongings. You may now leave.`;

export const ENGLISH_LISTENING_SCRIPT = `# WYHK — English Listening / Dictation Examination (No Calculator)

[MANUAL:E.4 Checking Belongings] Check that you have taken the correct seat. Put all the stationery you need to use on your desk. If you have brought a pencil case, put it in your bag or under your chair. [PAUSE:3] Please note that no calculators are permitted for this examination. If you have brought a calculator, place it inside your bag. [PAUSE:3] If you have brought a mobile phone, take out the phone now. [PAUSE:3] Check to see if it has been switched off. If not, switch it off now. [PAUSE:3] You should also ensure that the alarm function of the phone has been turned off and no sound will be emitted. [PAUSE:15] Now place the phone under your chair in a position clearly visible to the invigilators. [PAUSE:3] If you have brought any electronic devices or articles that can emit sound, switch them off now and put them in your bag. [PAUSE:3] If you have notes, pieces of paper, books and dictionaries etc., put them in your bag. Zip up your bag and put it under your chair. Do not leave your bag in the aisle. Please note that if you are found to have any unauthorised materials on your desk or in the drawer of your desk, on your body or in your clothing or any electronic devices switched on during the examination, you will receive a mark penalty, subject downgrading or even be disqualified from the examination. [PAUSE:3] Put up your hand if you have any questions.

[MANUAL:E.5 Distribute Papers] The examination papers will be distributed now. Make sure you have put away all unauthorised articles; otherwise you will be penalised. [PAUSE:10] Do not turn over your papers and do not start writing until you are told to do so.

[MANUAL:E.6 Check Desk Items] You should have on your desk {materials}. Put up your hand if you do not. [PAUSE:3] Do not turn over your papers until instructed by the recording or the invigilator.

[PRE-1:E.6 Check Pages] Check your examination paper to make sure that there are no missing pages. [PAUSE:10] Close the paper after checking. Please remain completely silent for the audio recording.

[START:E.7 Start Listening / Dictation] According to the clock, the time is {start_time}. The finishing time is {end_time}. The {subject} examination will now begin.

[REMAIN-15:G.1 15 Min Remaining] You have 15 minutes left.

[REMAIN-5:G.1 5 Min Remaining] You have 5 minutes left. Make sure you have written your name, class and class number on all answer sheets. You will not be allowed to write anything after the "Time is up" announcement.

[END:G.2 Stop Working] The time now is {end_time}. Time is up. Stop working. Put down all your stationery. [PAUSE:10] Do not pack your personal belongings until you are told to do so. Close your Question Paper and Answer Sheet. You must not work on your answers now, otherwise you will receive a mark penalty.

[MANUAL:G.5 Dismissal] You may now pack your personal belongings. You may now leave.`;

export const WRITTEN_WITH_READING_SCRIPT = `# WYHK — English Written with Reading Time (No Calculator)

[MANUAL:E.4 Checking Belongings] Check that you have taken the correct seat. Put all the stationery you need to use on your desk. If you have brought a pencil case, put it in your bag or under your chair. [PAUSE:3] Please note that no calculators are permitted for this examination. If you have brought a calculator, place it inside your bag. [PAUSE:3] If you have brought a mobile phone, take out the phone now. [PAUSE:3] Check to see if it has been switched off. If not, switch it off now. [PAUSE:3] You should also ensure that the alarm function of the phone has been turned off and no sound will be emitted. [PAUSE:15] Now place the phone under your chair in a position clearly visible to the invigilators. [PAUSE:3] If you have brought any electronic devices or articles that can emit sound, switch them off now and put them in your bag. [PAUSE:3] If you have notes, pieces of paper, books and dictionaries etc., put them in your bag. Zip up your bag and put it under your chair. Do not leave your bag in the aisle. Please note that if you are found to have any unauthorised materials on your desk or in the drawer of your desk, on your body or in your clothing or any electronic devices switched on during the examination, you will receive a mark penalty, subject downgrading or even be disqualified from the examination. [PAUSE:3] Put up your hand if you have any questions.

[MANUAL:E.5 Distribute Papers] The Question Papers will be distributed now. Make sure you have put away all unauthorised articles; otherwise you will be penalised. [PAUSE:10] Do not turn over your Question Papers and do not start writing until you are told to do so.

[MANUAL:E.6 Check Desk Items] You should have on your desk {materials}. Put up your hand if you do not. [PAUSE:3] Do not turn over the question paper and do not start writing until you are told to do so.

[PRE-1:E.6 Check Pages] Check your question paper to make sure that there are no missing questions. Words like 'End of Paper' or 'End of Section' should appear after the last question. [PAUSE:10] Close the question paper after checking. During reading time, you may read the question paper, but you must not write anything until the start of writing is announced.

[READING_START:Reading Time Begins] This is the {subject} examination. You now have {reading_time} minutes of reading time. You may read the question paper, but do not start writing until you are told to do so.

[START:E.7 Start Writing] Reading time is over. According to the clock, the time is {start_time}. The finishing time is {end_time}. First write your Name, Class and Class number on the front cover of the question paper and answer sheet. You may now start.

[REMAIN-15:G.1 15 Min Remaining] You have 15 minutes left.

[REMAIN-5:G.1 5 Min Remaining] You have 5 minutes left. Make sure you have written your name, class and class number on the question paper, answer sheet and supplementary answer sheet. Cross out all unwanted materials. You will not be allowed to write anything after the "Time is up" announcement.

[END:G.2 Stop Working] The time now is {end_time}. Time is up. Stop working. Put down all your stationery. [PAUSE:10] Do not pack your personal belongings until you are told to do so. Close your Question Paper and Answer Sheet. You must not work on your answers now, otherwise you will receive a mark penalty. [PAUSE:3] If you have supplementary answer sheets, put them in your Answer Book.

[MANUAL:G.5 Dismissal] You may now pack your personal belongings. You may now leave.`;

export const CHINESE_WRITTEN_SCRIPT = `# 香港華仁書院 主考員手冊 A — 中文科試卷宣布稿
# 預設使用廣東話 (zh-HK)；若考試科目設為「普通話」(zh-CN) 或科目名稱含普通話，計時器會自動切換至普通話語音。

[MANUAL:E.4 檢查個人物品] 請確定你是根據獲編配的座位就座。請將你需要使用的文具放在桌上；如帶備筆袋，應將筆袋放在手提包內或座椅下。[PAUSE:3] 如你帶備手提電話，你現在必須關掉你的手提電話。[PAUSE:3] 你亦須確保已關掉電話的響鬧功能及電話不會發出聲響。[PAUSE:15] 現在請將電話放在座椅下的當眼處，讓監考員清楚看見。[PAUSE:3] 如你帶備任何電子器材或任何可發出聲響的物品，一律必須關掉及放在手提包內或座椅下。[PAUSE:3] 如你帶備筆記、紙張、書籍及字典等，請放在手提包內。[PAUSE:3] 請將手提包拉上拉鍊或扣好，然後放在座椅下。切勿將手提包放於通道旁邊。考生請留意，派發試卷後，若在你的桌上、抽屜內、身上或衣服內發現任何違規物品，或在開考後，你被發現未有關掉電子器材，你將被扣分、降級，甚至取消全部考試成績。如有疑問，請舉手。

[MANUAL:E.5 分發試卷] 現在分發試卷。請確定你沒有任何違規物品，否則會被扣分。[PAUSE:10] 考生不得翻閱桌上的試卷。未宣布開考前切勿開始書寫。

[MANUAL:E.6 核對試卷] 每一學生桌上應有{materials}。如有欠缺，請舉手。[PAUSE:3] 學生切勿翻閱桌上的試卷。未宣布開考前切勿開始書寫。

[PRE-1:E.6 檢查頁數] 請檢查試卷有無漏印題目。最後一題之後應印有「試卷完」或「該部分完」等字。[PAUSE:10] 檢查完畢後，請合上試卷。宣布開考後，你須首先在試卷及答題卷封面之適當位置填寫姓名、班別及學號。

[START:E.7 宣布開考] 根據時鐘，現在時間是{start_time}。考試的完結時間為{end_time}。考生可以開始作答。

[REMAIN-15:G.1 尚餘 15 分鐘] 考試時間尚餘 15 分鐘。

[REMAIN-5:G.1 尚餘 5 分鐘] 考試時間尚餘 5 分鐘。檢查試卷、答題卷及所有補充答題紙是否已填上姓名、班別及學號。將不要的字句及圖形劃去。考試完結時，宣布停止作答後，考生一概不得書寫。

[END:G.2 停止作答] 現在時間是{end_time}。考試現已完結。停止作答。請放下所有文具。[PAUSE:10] 考生須安坐靜候，待得到指示後才可收拾個人物件。合上試卷及答題卷。你不得繼續作答，否則會被扣分。[PAUSE:3] 若你有補充答題紙，將補充答題紙放入試題答題簿內。

[MANUAL:G.5 離場宣布] 請收拾自己的個人物品。現在可以離開試場。`;

export const ENGLISH_ORAL_SCRIPT = `# WYHK — English Oral / Speaking Examination Session

[MANUAL:E.4 Checking Belongings] Welcome to the {subject} examination. Switch off all mobile phones and electronic devices completely, ensure all alarms are disabled, and place them inside your bag. [PAUSE:3] Keep all notes, books and unauthorised materials inside your bag. Please remain quiet in the waiting and preparation areas and follow the examiners' instructions at all times.

[START:Start Speaking Session] According to the clock, the time is {start_time}. The {subject} session is scheduled until {end_time}. The session will now begin.

[REMAIN-15:15 Min Remaining] 15 minutes remaining in this speaking examination session.

[REMAIN-5:5 Min Remaining] 5 minutes remaining in this speaking examination session.

[END:End Speaking Session] The time now is {end_time}. Time is up. The {subject} session has now concluded. Please return all speaking materials to the invigilator.

[MANUAL:G.5 Dismissal] You may now pack your personal belongings. You may now leave.`;

export const CHINESE_ORAL_SCRIPT = `# 香港華仁書院 — 中文／普通話口試宣布稿

[MANUAL:E.4 檢查個人物品] 歡迎參加{subject}考試。請立即關掉所有手提電話及電子器材，並確保已關掉響鬧功能，然後放進手提包內。[PAUSE:3] 請將所有筆記、書籍及其他物品收好。在候試及備試期間，請保持安靜，並遵從監考員及主考員的指示。

[START:開始口試時段] 根據時鐘，現在時間是{start_time}。是次{subject}時段將於{end_time}完結。口試現在開始。

[REMAIN-15:尚餘 15 分鐘] 是次口試時段尚餘 15 分鐘。

[REMAIN-5:尚餘 5 分鐘] 是次口試時段尚餘 5 分鐘。

[END:口試時段完結] 現在時間是{end_time}。是次{subject}時段現已完結。請將所有口試資料交還監考員。

[MANUAL:G.5 離場宣布] 請收拾自己的個人物品。現在可以離開試場。`;

// Keep alias export for backwards compatibility with earlier imports/tests
export const STANDARD_WRITTEN_SCRIPT = ENGLISH_CALC_SCRIPT;

export const STARTER_SCRIPTS: ScriptConfig[] = [
  {
    examType: 'English Written (Calculator)',
    defaultLanguage: 'en',
    preferredVoiceURI: '',
    rawScript: ENGLISH_CALC_SCRIPT,
  },
  {
    examType: 'English Written (No Calculator)',
    defaultLanguage: 'en',
    preferredVoiceURI: '',
    rawScript: ENGLISH_NO_CALC_SCRIPT,
  },
  {
    examType: 'English Listening / Dictation',
    defaultLanguage: 'en',
    preferredVoiceURI: '',
    rawScript: ENGLISH_LISTENING_SCRIPT,
  },
  {
    examType: 'Written with Reading Time',
    defaultLanguage: 'en',
    preferredVoiceURI: '',
    rawScript: WRITTEN_WITH_READING_SCRIPT,
  },
  {
    examType: 'Chinese Written',
    defaultLanguage: 'zh-HK',
    preferredVoiceURI: '',
    rawScript: CHINESE_WRITTEN_SCRIPT,
  },
  {
    examType: 'English Oral / Speaking',
    defaultLanguage: 'en',
    preferredVoiceURI: '',
    rawScript: ENGLISH_ORAL_SCRIPT,
  },
  {
    examType: 'Chinese / Putonghua Oral',
    defaultLanguage: 'zh-HK',
    preferredVoiceURI: '',
    rawScript: CHINESE_ORAL_SCRIPT,
  },
];

export const STARTER_EXAMS: ExamItem[] = WYHK_2627_MIDYEAR_EXAMS;

export const DEFAULT_CONFIG_META: ConfigMetadata = {
  schoolName: 'Wah Yan College, Hong Kong',
  termName: '2026-27 Mid-Year Examination (Dec 2026)',
  updatedAt: '2026-12-13T01:00:00.000Z',
};

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  defaultVoiceURI: '',
  voiceByLanguage: {
    en: '',
    'zh-HK': '',
    'zh-CN': '',
  },
  rate: 1.0,
  pitch: 1.0,
  volume: 1.0,
  chimeEnabled: true,
  chimeVolume: 0.7,
  chimeStyle: 'two-tone',
  muted: false,
  preferOfflineVoices: true,
};

export const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'dark',
  clockFormat: '12h',
  showInvigilatorReminders: false,
  showAnnouncementCaptions: false,
  emergencyContact: 'General Office: 2597 8506 (Zero)',
};

export const APP_DATA_VERSION = 7;

export function createStarterAppData(): PersistedAppData {
  return {
    version: APP_DATA_VERSION,
    configMeta: { ...DEFAULT_CONFIG_META },
    exams: STARTER_EXAMS.map((e) => ({ ...e })),
    scripts: STARTER_SCRIPTS.map((s) => ({ ...s })),
    voiceSettings: {
      ...DEFAULT_VOICE_SETTINGS,
      voiceByLanguage: { ...DEFAULT_VOICE_SETTINGS.voiceByLanguage },
    },
    preferences: { ...DEFAULT_PREFERENCES },
    selectedExamId: STARTER_EXAMS[0]?.id ?? null,
  };
}
