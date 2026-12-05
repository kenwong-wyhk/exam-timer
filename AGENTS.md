# AGENTS.md — Exam Timer (WYHK)

Offline-capable examination timer and automated bilingual announcement web app for **Wah Yan College, Hong Kong (WYHK)** classroom projectors and the School Hall. Built with React 19, TypeScript, Vite 6 (`vite-plugin-singlefile` outputs a single self-contained `dist/index.html`), Tailwind CSS v4, and Vitest (`jsdom`).

## Commands

Run from the repository root (`npm install` first on a new machine):

```bash
npm run dev        # Local Vite dev server
npm run typecheck  # TypeScript check (tsc --noEmit)
npm test           # Vitest unit/regression suite (vitest run)
npm run build      # Type-check + build single-file dist/index.html + dist/exam-config.json
npm run preview    # Serve built dist/ locally
```

> **Windows PowerShell 5.1 note:** Avoid `&&` chaining; use `; if ($LASTEXITCODE -eq 0) { ... }`.  
> **Node v26 note:** Vitest prints a harmless `ExperimentalWarning: localStorage is not available` notice; persistence tests mock `window.localStorage` in memory.

## Non-Negotiable Product & Design Rules

Preserve these user-approved decisions unless the user explicitly asks to change them:

1. **Minimal Header & Branding**
   - Header title must stay **`Exam Timer`** — **no** school badge, **no** motto, **no** `"WYHK"` prefix.
   - Settings modal button in the header is labeled **`Settings`** (not `"Manage Timetable"`).
   - Official WYHK palette: Royal Blue `#004898`, Cross Red `#D7000F`, Heraldic Gold `#C59436` / `#EFBD2D` (Light Mode AA+ amber `#8A5600`), Black `#000000`, White `#FFFFFF`.
   - Date & time format follows WYHK Style Guide §6.1: `8:15 am`, `3 Dec 2026`.

2. **Display Stage & 50/50 Projector Split**
   - In **Full-Screen Projector** and **Pop-Out Display (`#projector`)** modes, use an exact vertical 50/50 split (`h-screen h-dvh`, `flex-1 basis-1/2`, zero vertical overflow):
     - **Top 50%:** Current Time + Remaining Time (or dual independent countdown tiles when Board 1 & Board 2 durations differ).
     - **Bottom 50%:** Centered Exam Info Board(s) (`Form · Duration`, `Subject`, `Start – End Time`).
   - Do **not** put `line-clamp-*` (`overflow: hidden`) on the exam subject heading (`ExamBoardCard`), as Segoe UI Bold descenders (`g`, `y`, `p`, `()`) clip at large display sizes. Keep `overflow: visible` and generous line-height (`1.24` in projector mode).
   - Keep `IDLE` (standby with fixed timetable start/end), `READING` (`DO NOT WRITE`, normal non-gold color), `PAUSED`, and persistent `FINISHED` (`TIME IS UP — STOP WORKING · PENS DOWN`) states unmistakable from across the hall.

3. **Invigilator-Only Privacy**
   - Never display invigilator controls, the Announcement Cues panel, `exam.notes`, voice warnings, audio error banners, `test-*` cues, or handbook reminders (`F.1 +15m`, `E.3 +30m`, `G.3–G.5`, `General Office: 2597 8506 (Zero)`) on Full-Screen Projector or `#projector`.

4. **Main-Screen Cue Panel**
   - **No static script paragraphs** on the main screen (invigilators edit scripts inside **Settings → Scripts** and have physical handbooks).
   - Display **4 cue buttons per row** on desktop (`lg:grid-cols-4`) with compact **Play / Pause / Resume / Stop** (plus inline **Skip Pause**).
   - Strip handbook section prefixes (`E.4`, `G.1`, etc.) from displayed cue labels.
   - Pre-exam button is labeled **`Schedule Start`** (not `"Arm Pre-Exam"`) with submit button **`Start Countdown`** and `+15m Delay (E.2)` / `Next Min (:00)` presets.
   - `E.4`, `E.5`, `E.6` (desk items), and `G.5` default to `[MANUAL]`.

5. **Defaults & `localStorage` Migrations (`APP_DATA_VERSION = 4`)**
   - `preferences.showAnnouncementCaptions`: default **`false`** (toggleable in Settings → Publish, Rehearsal & Backup).
   - `preferences.showInvigilatorReminders`: default **`false`** (migrated from `v1`/`v2` on `v3+`; toggleable in Settings).
   - `voiceSettings.rate`: default **`1.0`** (migrated untouched `0.95` from `v1`–`v3` on `v4+`).
   - `voiceSettings.preferOfflineVoices`: default **`true`**.
   - `voiceSettings.muted`: default **`false`** (header quick toggle `Sound ON` / `Muted`).
   - Whenever changing a persisted default, bump `APP_DATA_VERSION` in `src/data/starterData.ts`, add a migration in `validateAndNormalizeBackup` (`src/lib/storage.ts`), update `public/exam-config.json`, and cover it in `src/lib/__tests__/examTimer.test.ts`.

6. **Quick Form & Day Filters**
   - `quickFormFilter` and `quickDateFilter` in `src/App.tsx` are **independent**: selecting Day first and then Form (or vice versa) must **never** reset the other filter, and `availableDates` always lists all timetable dates. If a combination has 0 matches, display `No <Form> exams on <Date> — Loaded: ...`.

7. **Concurrent Exam Pairing (`findConcurrentExam`)**
   - Uses scored matching in `src/lib/languageUtils.ts`: same date/start time + exact/overlapping venue (`+1000` / `+500`), same NCS stream (`+100`), different Form (`+50`), matching base subject (`+20`), same duration (`+10`).
   - Regular Chinese pairs across forms (`F1 Chin. 1 ↔ F2 Chin. 1`); NCS pairs across forms (`F1 NCS Chin. 1 ↔ F2 NCS Chin. 1`); solo-venue exams return `null`.
   - Always clear stale `secondaryExamId` when disabling Dual Boards or switching exams in single mode.

8. **Language Routing & TTS Reliability**
   - English (`en`) for EMI; Cantonese (`zh-HK`) default for Chinese; **Putonghua (`zh-CN`) ONLY for Putonghua exams/tests**.
   - `splitTextIntoSpeechChunks` (`src/lib/speechEngine.ts`) always keeps **one complete sentence per utterance for Chinese (`zh-HK` / `zh-CN`)** split on `。！？` (never mid-sentence unless exceeding `maxLen`, in which case split cleanly at commas) to prevent Chromium/Edge neural & Google Cantonese tail-word truncation.
   - Retain finished `SpeechSynthesisUtterance` references briefly (`1500ms`) and wait briefly after `onend` for `speechSynthesis.speaking` to drain (`150ms` cloud / `60ms` local) before advancing.
   - Protect abbreviations (`etc.`, `Chin.`, `Eng.`, `Maths.`, `Mr.`, `e.g.`, `a.m.`, `p.m.`) from causing mid-sentence splits in English.
   - Keep default speech rate at `1.00x` (`rate < 1.0` triggers tail-clipping in Chromium/Edge cloud voices).

9. **Smart Dual-Board Announcements (`src/lib/dualAnnouncementUtils.ts`)**
   - Default audience is **BOTH exams** with no subject prefix/callout unless rules, desk materials, or finish times actually differ:
     - Opposite calculator rules → unified `E.4` (`Both · Split Calc`)
     - Differing desk materials → unified `E.6` (`Both · Split Items`)
     - Differing finish times → unified `[START]` (`Both · 2 End Times`); `[REMAIN-*]`, `[END]`, and `G.5` target only the relevant board (`Board 1 Only` / `Board 2 Only`).

## Key Files

| Path | Responsibility |
| :--- | :--- |
| `src/App.tsx` | Top-level state, quick Form/Day filters, timer tick loop, Dual-Board orchestration, keyboard/confirm guards, `#projector` routing |
| `src/components/ExamDisplayStage.tsx` | Main & Full-Screen Projector stage (50/50 split, dual countdown tiles, centered exam boards, urgency colors, optional captions) |
| `src/components/ProjectorWindowView.tsx` | Pop-Out student-only display window (`#projector`) + 12s console-disconnected indicator |
| `src/components/InvigilatorControls.tsx` | Start / Schedule Start / Pause / `±1m, ±5m` / Reset / Dual Boards / Pop-Out / Full-Screen controls |
| `src/components/CueTimelinePanel.tsx` | 4-column script-free Play/Pause/Stop cue panel + optional invigilator-only notes footer |
| `src/components/SetupModal.tsx` & `src/components/setup/*` | Settings modal tabs: Timetable & Exams (CSV/TSV import), Scripts, Voice & Audio, Publish / Rehearsal / Backup |
| `src/lib/timerEngine.ts` | Pure drift-free timer state transitions, `IDLE`/`PRE_EXAM`/`READING`/`WRITING`/`FINISHED` metrics, late Board 2 sync |
| `src/lib/speechEngine.ts` | Offline-first voice resolution, Web Audio chime synthesizer, sentence chunking, FIFO `AnnouncementController` |
| `src/lib/dualAnnouncementUtils.ts` | Pure smart Dual-Board announcement builder & hint badges |
| `src/lib/languageUtils.ts` | WYHK §6.1 formatting, Chinese spoken times, calculator policy detection, scored `findConcurrentExam` |
| `src/lib/scriptParser.ts` | `[TRIGGER:Label]` line parser, placeholder substitution, inline `[PAUSE:Xs]` segmentation |
| `src/lib/storage.ts` | `localStorage` persistence, 8h live-session recovery, `v1–v4` migrations, non-destructive hosted config merge, offline HTML packager |
| `src/lib/projectorSync.ts` | `BroadcastChannel` + `800ms` `localStorage` fallback polling (required for `file://` builds) |
| `src/lib/csvParser.ts` | CSV & Excel/Sheets TSV auto-detection, date/time normalization, unknown `exam_type` warnings |
| `src/data/starterData.ts` | 7 starter scripts, default preferences (`APP_DATA_VERSION = 4`) |
| `src/data/wyhk2627Timetable.ts` | Pre-loaded 97 exams (WYHK 2026–27 Mid-Year Examination, Dec 2026) |
| `public/exam-config.json` | Hosted/bundled JSON snapshot (must stay synced with `starterData.ts` defaults & version) |
| `src/lib/__tests__/examTimer.test.ts` | 23 Vitest regression tests covering timer, language, chunking, Dual-Board, pairing, and migrations |
| `INVIGILATOR_HANDBOOK.md` | Teacher invigilator quick-reference guide (editable Markdown) |
| `Doc/Exam_Timer_Invigilator_Handbook.html` | Print / Save-as-PDF A4 teacher invigilator desk handbook |
| `Doc/*.pdf` | Reference school PDFs (timetables, invigilator handbook, WYHK style guide) — **keep repo Private** |
