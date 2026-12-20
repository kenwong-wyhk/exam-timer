# Exam Timer (WYHK)

Offline-capable examination timer, synchronized student projector display, and automated bilingual announcement console built for **Wah Yan College, Hong Kong (WYHK)** classrooms and the School Hall.

Built with **React 19**, **TypeScript**, **Vite 6** (`vite-plugin-singlefile` bundles the entire app into a single self-contained `dist/index.html`), **Tailwind CSS v4**, and **Vitest**.

> **Privacy Notice:** The [`Doc/`](./Doc) folder contains internal school reference documents (examination timetables, Chief Invigilator's Handbook, and WYHK Visual Identity Style Guide). **Keep this GitHub repository Private**, or strip `Doc/*.pdf` from history before ever making it public.

---

## Key Capabilities

- **Venue-First Room & Slot Picker:** Classroom laptops save their assigned room once (`Rm 4K`, `Hall`, `IHC`, mapped across `2/F`, `1/F`, and `G/F` corridors with `Stairs A`) and automatically surface that room's exam sessions for the selected day — including auto-paired concurrent exams.
- **One-Click Automated `Schedule Start`:** Clicking **`Schedule Start`** immediately arms a pre-exam countdown targeting the exam's planned start time so **Check Pages (`[PRE-1]`)** announces on time before **`[START]`**. If starting late (past the planned Check Pages window), it automatically calculates the next clean ready `:00` start time and arms immediately. An attached `▾` chevron provides custom start-time editing and `+15m Delay (E.2)`.
- **Dual-Board Mode & Smart Combined Audio:** Runs two concurrent exams on one display (including split durations with independent countdowns and per-board `Both / Board 1 / Board 2` `±1m`/`±5m` adjustments). Announcements address both exams together by default and automatically adapt only when rules, desk materials, or end times differ (`Both · Split Calc`, `Both · Split Items`, `Both · 2 End Times`, `Board 1 Only` / `Board 2 Only`).
- **Offline-First Trilingual TTS & Chimes:** Routes English (`en`), Cantonese (`zh-HK`, default for Chinese exams), and Putonghua (`zh-CN`, Putonghua exams/tests only), paired with a Web Audio API chime synthesizer and sentence-level Chinese chunking to prevent Chromium/Edge tail-word truncation.
- **Material-Aware Script Terminology:** Dynamic placeholders (`{paper}`, `{papers}`, `{paper_and_answer}`, `{answer_book}`) automatically switch between *Question-Answer Book* (`試題答題簿`) and *Question Paper* (`試卷`) based on each exam's `Desk Materials`.
- **Student-Only Projector Purity:** Both **Pop-Out Display (`#projector`)** and **Full-Screen Projector** use an exact vertical **50/50 split** (Current Time + Remaining Time on top; centered Exam Board(s) on bottom) and strictly hide all invigilator controls, notes, voice warnings, and audio errors.
- **Zero-Code Deployment & Crash Recovery:** Works straight from `file://` USB sticks or a school intranet server (`exam-config.json` auto-update), keeps screens awake via Wake Lock API, and auto-recovers live running sessions across accidental refreshes (`F5`) for up to 8 hours.

---

## Quick Start (Developers)

**Prerequisites:** Node.js 20+ (tested on Node 20–26) and npm.

```bash
git clone https://github.com/kenwong-wyhk/exam-timer.git
cd exam-timer
npm install
```

### Common Scripts

```bash
npm run dev        # Start local Vite dev server
npm run typecheck  # Type-check with tsc --noEmit
npm test           # Run Vitest regression suite (38 tests)
npm run test:watch # Run Vitest in watch mode
npm run build      # Type-check + build single-file dist/index.html & dist/exam-config.json
npm run preview    # Preview the built dist/ bundle locally
```

> **Windows PowerShell 5.1 note:** Use `; if ($LASTEXITCODE -eq 0) { ... }` instead of `&&`.  
> **Node v26 note:** Vitest prints a harmless `ExperimentalWarning: localStorage is not available` notice; persistence tests mock `window.localStorage` in memory.

---

## Deployment & Zero-Code School Updates

The app is designed so exam coordinators do **not** need a developer or build step to update timetables or scripts each term.

### Option 1 — School Intranet / Web Server (Recommended)
1. Run `npm run build` and host `dist/index.html` alongside `dist/exam-config.json` in the same folder on any static web server.
2. To publish timetable or script edits later without touching code:
   - Open **Settings → Timetable & Exams** (or **Scripts**), edit or paste from Excel/Google Sheets, then go to **Settings → Publish, Rehearsal & Backup → Export `exam-config.json`**.
   - Replace `exam-config.json` next to `index.html` on the server.
   - Exam-room laptops automatically detect newer `configMeta.updatedAt` timestamps on next open and prompt to load updates while preserving each laptop's saved room, theme, and voice settings.

### Option 2 — Standalone Offline HTML (USB / Zero Server)
1. Open the built `dist/index.html` locally in Chrome or Edge.
2. Edit the timetable/scripts in **Settings**, then click **Settings → Publish, Rehearsal & Backup → Download Pre-Configured Offline HTML**.
3. Copy the generated `SchoolExamTimer-<term>.html` file onto USB sticks and double-click on any offline classroom laptop (no internet or manual import required).

### Updating Built-In Starter Data in Code (New Academic Year / Term)
If baking a new term's timetable directly into the repository:
1. Update [`src/data/wyhk2627Timetable.ts`](./src/data/wyhk2627Timetable.ts) (or add a new term module imported by [`src/data/starterData.ts`](./src/data/starterData.ts)).
2. Update `DEFAULT_CONFIG_META.termName` and `updatedAt` in [`src/data/starterData.ts`](./src/data/starterData.ts).
3. If changing persisted defaults or migrating existing browsers' `localStorage`, bump `APP_DATA_VERSION` (currently `8`) in [`src/data/starterData.ts`](./src/data/starterData.ts), add a non-destructive migration in `validateAndNormalizeBackup` ([`src/lib/storage.ts`](./src/lib/storage.ts)), sync [`public/exam-config.json`](./public/exam-config.json), and add a test in [`src/lib/__tests__/examTimer.test.ts`](./src/lib/__tests__/examTimer.test.ts).

---

## Exam-Day Invigilator Workflow (Summary)

For printable classroom desk instructions, see [`INVIGILATOR_HANDBOOK.md`](./INVIGILATOR_HANDBOOK.md) and the A4 print-ready HTML guide at [`Doc/Exam_Timer_Invigilator_Handbook.html`](./Doc/Exam_Timer_Invigilator_Handbook.html).

1. **Select Room & Session:** Choose the venue once (saved on that laptop), confirm the exam date, and pick the session slot (Dual Boards pair automatically when two exams share the room).
2. **Audio Check:** Verify the language badge (`English` / `Cantonese (zh-HK)` / `Putonghua (zh-CN)`) and click **Test Audio**. For Listening/Dictation or live microphone rooms, toggle **Sound ON → Muted**.
3. **Project to Students:**
   - *Extended Dual Screen (Recommended):* Click **Pop-Out Display**, drag the student window to the projector monitor, and press `F` or `F11`.
   - *Single / Mirrored Screen:* Click **Full-Screen Projector** (`Esc` to exit).
4. **Pre-Exam & Start:** Play manual pre-exam cues (**Checking Belongings**, **Distribute Papers**, **Check Desk Items**) in the right-hand **Announcements** panel, then click **`Schedule Start`** (1-click auto-arms Check Pages + Start) or **`Start Exam Now`**.
5. **Live Adjustments & Dismissal:** Use **Pause / Resume** (auto-extends end time) or **`±1m` / `±5m`** (supports `Both` / `Board 1` / `Board 2` targeting). After `TIME IS UP`, play **Dismissal** once scripts are collected.

---

## Script Syntax & Dynamic Placeholders

Scripts are editable in **Settings → Scripts** (and support `.txt`/`.json` import/export). Each cue line begins with a trigger tag:

| Tag | Behavior |
| :--- | :--- |
| `[MANUAL:Label]` | Invigilator-triggered cue (defaults for `E.4`, `E.5`, `E.6`, `G.5`) |
| `[PRE-N:Label]` | Auto-plays `N` minutes before start during `PRE_EXAM` (e.g., `[PRE-1:E.6 Check Pages]`) |
| `[READING_START:Label]` | Auto-plays when Reading Time begins (`readingTime > 0`) |
| `[START:Label]` | Auto-plays when writing begins |
| `[REMAIN-N:Label]` | Auto-plays when `N` minutes remain (`[REMAIN-15]`, `[REMAIN-5]`) |
| `[END:Label]` | Auto-plays at `00:00` (locks persistent `TIME IS UP` state) |
| `[PAUSE:Xs]` | Inline silent compliance pause (e.g., `[PAUSE:10]`, skippable mid-speech) |

**Supported placeholders:** `{subject}`, `{exam_type}`, `{duration}`, `{reading_time}`, `{start_time}`, `{end_time}`, `{materials}`, `{notes}`, plus material-aware paper terms `{paper}`, `{papers}`, `{paper_and_answer}`, and `{answer_book}`.

---

## Architecture & Repository Map

```text
exam-timer/
├── index.html                           # Entry HTML + offline inline SVG favicon + embedded config slot
├── public/
│   └── exam-config.json                 # Hosted/bundled JSON snapshot (synced with starterData.ts)
├── src/
│   ├── App.tsx                          # Top-level state, venue/date controls, 200ms timer loop, #projector routing
│   ├── index.css                        # WYHK semantic Dark/Light tokens, container queries, display type scales
│   ├── types.ts                         # Shared TypeScript interfaces
│   ├── components/
│   │   ├── ExamDisplayStage.tsx         # Console & 50/50 Projector stage (clock, countdowns, dual boards, overlays)
│   │   ├── ProjectorWindowView.tsx      # Pop-Out student-only display (#projector) + 12s stale-link badge
│   │   ├── InvigilatorControls.tsx      # Start Now, 1-click Schedule Start, Pause, ±m, Reset, Projector actions
│   │   ├── CueTimelinePanel.tsx         # Announcements sidebar (Pre/In/Post cues, Desk Materials, optional notes)
│   │   ├── VenueSchedulePanel.tsx       # Floor-mapped Room Picker & Day Exam Slots dialog
│   │   ├── ConfirmModal.tsx             # Native <dialog> confirmation modal (focus-safe Cancel default)
│   │   ├── SetupModal.tsx               # Settings modal shell (WAI-ARIA tabs)
│   │   └── setup/
│   │       ├── ExamsManagerTab.tsx      # Paginated timetable manager, inline row editor, Excel/CSV import/export
│   │       ├── ScriptsManagerTab.tsx    # Script editor, quick-insert tag chips, live parser validation
│   │       ├── VoiceAudioTab.tsx        # Per-language voice picker, offline-first preference, chime & delivery sliders
│   │       └── RehearsalBackupTab.tsx   # Publish (JSON/USB HTML), 10x/60x Rehearsal simulator, display preferences
│   ├── data/
│   │   ├── starterData.ts               # 7 starter scripts, default preferences, APP_DATA_VERSION = 8
│   │   └── wyhk2627Timetable.ts         # Pre-loaded 91 exams (2026–27 Mid-Year Examination, Dec 2026)
│   ├── hooks/
│   │   ├── useModalDialog.ts            # Native <dialog> showModal(), Escape/backdrop close, focus restore
│   │   ├── useVoices.ts                 # Reactive Web Speech voice list loader
│   │   └── useWakeLock.ts               # Screen Wake Lock API manager with visibility re-acquire
│   └── lib/
│       ├── timerEngine.ts               # Pure drift-free timer transitions, phase metrics, late Board 2 sync
│       ├── speechEngine.ts              # Offline-first voice matching, Web Audio chimes, FIFO AnnouncementController
│       ├── dualAnnouncementUtils.ts     # Smart Dual-Board announcement merger & hint badges
│       ├── scriptParser.ts              # Line parser, placeholder & material-aware terminology substitution
│       ├── languageUtils.ts             # WYHK §6.1 formatting, spoken Chinese times, scored findConcurrentExam
│       ├── venueUtils.ts                # Floor/corridor room map, venue session grouping, time-status picker
│       ├── uxHelpers.ts                 # Automated Schedule Start planner, relative countdowns, quick inline edit
│       ├── csvParser.ts                 # CSV & Excel/Sheets TSV importer/exporter with date/time normalization
│       ├── storage.ts                   # localStorage persistence, v1–v8 migrations, 8h recovery, offline HTML packager
│       ├── projectorSync.ts             # BroadcastChannel + 800ms localStorage fallback polling (for file://)
│       ├── themeUtils.ts                # Synchronizes data-theme, color-scheme, and theme-color meta
│       └── __tests__/examTimer.test.ts  # 38 Vitest unit & regression tests
├── AGENTS.md                            # Non-negotiable product/design rules & coding conventions
├── HANDOFF.md                           # Historical milestone handoff notes
├── INVIGILATOR_HANDBOOK.md              # Editable Markdown teacher quick-reference guide
└── Doc/                                 # Internal WYHK reference PDFs & printable A4 invigilator HTML handbook
```

---

## Persistence, Sync & Schema Versioning

| Storage Key | Purpose |
| :--- | :--- |
| `school-exam-timer:data:v2` | Persisted timetable, scripts, voice settings, and UI preferences (`APP_DATA_VERSION = 8`) |
| `school-exam-timer:live-session:v1` | Running timer recovery snapshot (auto-restores across refreshes for up to 8 hours) |
| `school-exam-timer:device-venue:v1` | Laptop's assigned room/venue (kept independent of timetable imports) |

- **Pop-Out Sync (`#projector`):** Uses `BroadcastChannel` for instant updates plus `800ms` `localStorage` fallback polling so the Pop-Out window stays synchronized even when launched directly from `file://`.
- **Schema Migrations (`v1`–`v8`):** Managed centrally in `validateAndNormalizeBackup` ([`src/lib/storage.ts`](./src/lib/storage.ts)), preserving custom room settings and teacher edits when upgrading older saved configs.

---

## Design & Engineering Guardrails

Before modifying UI or timer behavior, review **[`AGENTS.md`](./AGENTS.md)** — it documents the user-approved product rules, including:
- Minimal `Exam Timer` header title and `Settings` button label; official WYHK palette (`#004898`, `#D7000F`, `#C59436`/`#EFBD2D`, `#8A5600` light AA+ amber) and WYHK Style Guide §6.1 date/time formatting (`8:15 am`, `3 Dec 2026`).
- Exact 50/50 vertical split in Full-Screen Projector and `#projector` with zero `line-clamp` clipping on subject headings.
- Strict invigilator-only privacy on student displays and script-free main-screen cue controls.
- Complete-sentence Cantonese/Putonghua TTS chunking and `1.00x` default speech rate for Chromium/Edge reliability.

---

## Venue PC Audio & Offline Checklist

- **Browser:** Microsoft Edge or Google Chrome (Chromium) on Windows 10/11 or macOS.
- **Offline Voices:** For guaranteed offline Cantonese and Putonghua announcements without Wi-Fi, install the **Chinese (Traditional, Hong Kong SAR)** (`zh-HK`) and **Chinese (Simplified, China)** (`zh-CN`) Speech Packs in *Windows Settings → Time & Language → Speech*. When online, Edge Natural / Chrome Google voices also work automatically and fall back to local OS voices on network errors.
- **Pre-Exam Rehearsal:** Use **Settings → Publish, Rehearsal & Backup** (`10x` / `60x` Fast-Forward + `Jump 2s Before Next Cue`) to test a full exam sequence in seconds; a built-in safety modal prompts you to return to `1x (Real Time)` before starting a live exam.
