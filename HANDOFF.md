# Project Handoff — Exam Timer

Read **[AGENTS.md](./AGENTS.md)** first for full architecture, commands, and non-negotiable UI/UX rules.

## Current Status (Ready to Use / Deploy)

- **Build output:** `npm run build` generates a standalone offline single-file app at `dist/index.html` (~534 kB) plus `dist/exam-config.json` (`dist/` is gitignored and regenerated on build).
- **Pre-loaded data:** 97 exams (`2026-27 Mid-Year Examination (Dec 2026)`) and 7 bilingual scripts (`English` / `Cantonese zh-HK` / `Putonghua zh-CN`).
- **Schema version:** `APP_DATA_VERSION = 4` (`localStorage` key `school-exam-timer:data:v2`, live-session recovery key `school-exam-timer:live-session:v1` with 8h TTL).
- **Teacher documentation:**
  - Printable A4 PDF-ready desk guide: `Doc/Exam_Timer_Invigilator_Handbook.html`
  - Editable Markdown copy: `INVIGILATOR_HANDBOOK.md`
- **Verification baseline:** `npm run typecheck` (0 errors), `npm test` (23/23 passing), `npm run build` (clean single-file output).

## Most Recent Changes Landed

1. **Scored Concurrent Pairing (`findConcurrentExam`):** Pairs same-stream exams across shared multi-form rooms (`F1 Chin. 1/2 ↔ F2 Chin. 1/2`, `F1 NCS Chin. 1/2 ↔ F2 NCS Chin. 1/2`), keeps Hall/overlapping-room pairs intact, returns `null` for solo venues, and clears stale `secondaryExamId` when turning Dual Boards off or switching exams.
2. **Independent Quick Form & Day Filters:** Selecting Day first and then Form (or vice versa) preserves both filters; `availableDates` always shows all dates; empty combinations show `No <Form> exams on <Date> — Loaded: ...`.
3. **Default-Off Invigilator Notes & Captions:** Both `showAnnouncementCaptions` and `showInvigilatorReminders` default to `false` (with `v2 → v3` migration for existing browsers) and remain toggleable in **Settings → Publish, Rehearsal & Backup**.
4. **Cantonese TTS Tail-Cutoff Mitigation & `1.00x` Default Rate:** Chinese (`zh-HK` / `zh-CN`) speaks one complete sentence per utterance (`。！？`), holds finished `SpeechSynthesisUtterance` references for 1.5s, waits briefly after `onend` for audio drain, and uses `rate: 1.0` default (`v1–v3` untouched `0.95` auto-migrates to `1.0` on `v4`).
5. **UI Polish:** Renamed header button `"Manage Timetable"` → `"Settings"`, enlarged main and projector font scales (preserving exact 50/50 projector split with zero overflow), and removed `line-clamp` (`overflow: hidden`) from exam subject headings so descenders (`g`, `y`, `p`, `()`) never clip.
6. **Teacher Invigilator Handbooks:** Added non-technical guides (`INVIGILATOR_HANDBOOK.md` and `Doc/Exam_Timer_Invigilator_Handbook.html`).

## Known Minor Note / Potential Next Improvements

- **Cantonese voice check on target PCs:** On Windows machines without the local `zh-HK` Windows Speech Pack (`Microsoft Tracy`), Chrome (`Google 粵語（香港）`) or Edge (`Microsoft HiuGaai / WanLung Online (Natural)`) provide cloud Cantonese voices when online; for strict offline use, install the Windows **Chinese (Traditional, Hong Kong SAR)** speech pack on venue PCs.
- **Board 2 inline filter bar:** In `src/components/InvigilatorControls.tsx`, the secondary Board 2 Form picker (`board2FormFilter`) still resets `board2DateFilter` to `'ALL'` (main top-bar filters in `src/App.tsx` are already independent). Update if teachers report needing independent filters on Board 2 as well.
- **Privacy:** `Doc/` contains internal school PDFs (timetables, handbook, style guide). Keep the GitHub repository **Private** (or remove/ignore `Doc/*.pdf` before making it public).

## Quick Onboarding for the Next Agent

```bash
git clone <private-repo-url>
cd exam-timer
npm install
npm run typecheck
npm test
npm run build
```
