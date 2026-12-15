# nook. Bento UI v3 (Option 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement task-by-task.

**Goal:** Deliver Option 3 — upgrade `nook.` to a cohesive flat-color Tactile Bento Card System (Light & Dark, zero gradients, editorial `Lora` serif + `Be Vietnam Pro` + `JetBrains Mono`) and ship a live interactive Bento `"Hôm nay"` landing dashboard wired to all real user data.

**Architecture:** Establish flat Bento palette variables and `.bento-*` utility surfaces in `globals.css` + `Lora` in `layout.tsx`, build pure aggregation helpers + `TodayDashboardView` consuming existing Firestore subcollections (zero new rules/indexes), integrate `"work-today"` into `AppShell`/`CommandPalette`/`HomePage`, then apply cohesive Bento signature surfaces across Personal Work views and TOEIC/Login views without altering any business logic or breaking existing test contracts.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Tailwind CSS v4, `next/font/google` (`Lora`), Lucide React, Firebase Firestore client, Vitest + Testing Library. Zero new runtime dependencies.

**Spec:** `D:\AppCaNhan\docs\superpowers\specs\2026-12-15-bento-ui-v3-design.md`

## Global Constraints

- **ZERO gradients** anywhere (`linear-gradient`, `radial-gradient`, `bg-gradient-*` strictly forbidden).
- **ZERO emojis** in visible UI strings.
- Natural Vietnamese user-facing copy free of internal backend jargon (`Firestore`, `Firebase`, `API`, `SDK`, `Vercel`, `Render`, `JSON`, `Zod`).
- Zero new runtime npm dependencies in `apps/web/package.json`; zero changes to `firebase/firestore.rules` or `firebase/firestore.indexes.json`.
- Never import `firebase-admin` or server-only modules (`github-server.ts`, `doc-assistant-server.ts`) inside `"use client"` files.
- Full Light AND Dark mode contrast on every `.bento-*` surface; respect `prefers-reduced-motion` and `@media (hover: none)`.
- Keep mobile bottom nav strictly at 5 tabs (`Hôm nay`, `Ghi chú`, `Đánh giá`, `Từ vựng`, `Thêm`) and preserve desktop sidebar accessible-name queries (`page.test.tsx`).
- Local repo strictly under `D:\AppCaNhan`. Windows PowerShell 5.1 shell (`;` instead of `&&`).

## Review Focus

1. **Dark Mode Contrast & Zero Gradients:** Every `.bento-*` card MUST maintain crisp readable text/muted/border tokens in BOTH `[data-theme="light"]` and `[data-theme="dark"]` with zero CSS gradients or hardcoded white-only/black-only text collisions. Pinned in Task 1 + Task 4 checks.
2. **Today Dashboard Live/Demo Safety & Abort Hygiene:** `TodayDashboardView` MUST run completely locally in Demo Mode (zero Firestore writes, zero live GitHub network calls), isolate Firestore snapshot errors per collection in Live Mode, abort in-flight weather/GitHub fetches on unmount or user change, and keep interactive checklist toggles atomic via `saveNoteWithCalendarBatch`. Pinned in Task 2 tests.
3. **5-Tab Mobile Bar & Existing Test Compatibility:** Moving `"work-today"` (`Hôm nay`) to default landing view and mobile Tab 1 (`Hôm nay`, `Ghi chú`, `Đánh giá`, `Từ vựng`, `Thêm` with `Luyện nghe` inside `"Thêm"`) MUST preserve desktop sidebar button names (`Webcam`, `Luyện nghe`, `Đánh giá năng lực`, `Ghi chú & Lịch`, `Dự án`) and keep all `HomePage` + `CommandPalette` integration tests green. Pinned in Task 2 tests.
4. **Long-Form Readability in Inner Views:** Applying Bento surfaces across Notes, Projects, Weather, Webcam, Converter, Vocab, Eval, and Listening MUST keep text editors, exam passages, forms, and modals crisp, accessible, and free of any broken ARIA/text/test selectors. Pinned in Task 3 + Task 4 tests.

---

### Task 1: Typography (`Lora`), Warm Paper & Flat Bento Surface Tokens (`layout.tsx`, `globals.css`, `domain.ts`)

**Files:**
- Modify: `apps/web/src/app/layout.tsx`
- Modify: `apps/web/src/app/globals.css`
- Modify: `apps/web/src/types/domain.ts`
- Create: `apps/web/src/lib/today/summary.ts`
- Create: `apps/web/src/lib/today/summary.test.ts`

**Interfaces:**
- Produces:
  - `NavViewId` extended with `"work-today"`
  - `Lora` `--font-lora` + `.font-editorial`
  - Flat Bento tokens & classes in `globals.css`: `.bento-tile`, `.bento-cream`, `.bento-crimson`, `.bento-butter`, `.bento-lavender`, `.bento-forest`, `.bento-forest-soft`, `.bento-jet`, `.bento-sky`, `.bento-peach` (all light + dark theme aware, zero gradients)
  - In `apps/web/src/lib/today/summary.ts`:
    - `TodayDotCell { dateKey: string; isPast: boolean; isToday: boolean; isTarget: boolean }`
    - `computeProjectCountdown(project: ProjectDoc | null, now?: Date): { daysLeft: number | null; weekdaysLeft: number | null; targetLabel: string | null; dots: TodayDotCell[] }`
    - `extractTodayChecklistNote(notes: readonly NoteDoc[]): { note: NoteDoc | null; items: Array<{ lineIndex: number; text: string; checked: boolean }> }`
    - `selectUpcomingEvents(events: readonly CalendarEventDoc[], now?: Date, daysAhead?: number, maxItems?: number): ExpandedCalendarOccurrence[]`
    - `computeDiagnosticSkillPercentages(record: DiagnosticRecord | null): Array<{ skill: DiagnosticSkill; label: string; pct: number }>`
    - `countTodayPomodoroSessions(sessions: readonly PomodoroSessionDoc[], now?: Date): number`
    - `countDueInterviewCards(cards: readonly InterviewCardDoc[], nowMs?: number): number`
    - `formatTodayDateHeaderVi(now?: Date): string`

- [ ] **Step 1 (TDD RED):** Write `apps/web/src/lib/today/summary.test.ts` testing all pure helpers (countdown dots/days/weekdays, checklist extraction from pinned/latest note, upcoming recurring + one-off event selection, TOEIC skill percentages, today Pomodoro count, due interview cards count, Vietnamese date formatting).
- [ ] **Step 2:** Run `npx vitest run src/lib/today/summary.test.ts` and confirm RED failure.
- [ ] **Step 3 (GREEN):** Update `layout.tsx`, `globals.css`, `domain.ts`, and implement `apps/web/src/lib/today/summary.ts`.
- [ ] **Step 4:** Verify `npx vitest run src/lib/today/summary.test.ts`, `npx tsc --noEmit`, `npm run lint`.
- [ ] **Step 5:** Commit as `feat(ui): add Lora serif, flat Bento surface tokens, and Today summary helpers`.

---

### Task 2: Live Bento `"Hôm nay"` Dashboard + `AppShell`, `CommandPalette`, and `HomePage` Wiring

**Files:**
- Create: `apps/web/src/components/work/today-dashboard-view.tsx`
- Create: `apps/web/src/components/work/today-dashboard-view.test.tsx`
- Modify: `apps/web/src/components/layout/app-shell.tsx`
- Modify: `apps/web/src/components/layout/app-shell.test.tsx`
- Modify: `apps/web/src/components/layout/command-palette.tsx`
- Modify: `apps/web/src/components/layout/command-palette.test.tsx`
- Modify: `apps/web/src/app/page.tsx`
- Modify: `apps/web/src/app/page.test.tsx`

**Interfaces:**
- Consumes: `@/lib/today/summary`, `@/lib/notes/checklist`, `@/lib/notes/sync`, `@/lib/projects/helpers`, `@/lib/projects/github-types`, `@/lib/toeic/srs`, `@/lib/weather/open-meteo`, `@/data/toeic-vocab`, `@/data/interview-cards`, `@/components/auth/auth-provider`.
- Produces:
  - `TodayDashboardView` (`onNavigate`, `onOpenProjectSubTab`, `onTogglePomodoro`, `onSelectNote`, `onTodayEventCountChange?`, `onOpenTaskCountChange?`, `onVocabDueCountChange?`, `onLatestToeicScoreChange?`, `onWeatherTempLabelChange?`)
  - Default `HomePage` landing view `"work-today"` with full deep-links from Bento tiles to every tab.

- [ ] **Step 1 (TDD RED):** Write `today-dashboard-view.test.tsx` (renders all 8 Bento tiles in Demo Mode, toggles checklist items & updates remaining counter, flips TOEIC flashcard & cycles words, triggers `onTogglePomodoro`, jumps to Notes/Projects/Vocab/Eval/Weather/Webcam, handles Live Mode Firestore listener error isolation + abort cleanup, zero banned jargon) and update `app-shell.test.tsx`, `command-palette.test.tsx`, `page.test.tsx`.
- [ ] **Step 2:** Run focused vitest and confirm RED failure.
- [ ] **Step 3 (GREEN):** Implement `today-dashboard-view.tsx` and wire `app-shell.tsx`, `command-palette.tsx`, and `page.tsx`.
- [ ] **Step 4:** Verify focused tests (`today-dashboard-view.test.tsx`, `app-shell.test.tsx`, `command-palette.test.tsx`, `page.test.tsx`), `npx tsc --noEmit`, `npm run lint`.
- [ ] **Step 5:** Commit as `feat(today): add live Bento Today dashboard and wire AppShell navigation`.

---

### Task 3: Cohesive Flat Bento Surfaces Across Personal Work Views

**Files:**
- Modify: `apps/web/src/components/work/notes-calendar-view.tsx`
- Modify: `apps/web/src/components/work/projects-view.tsx`
- Modify: `apps/web/src/components/work/project-kanban-panel.tsx`
- Modify: `apps/web/src/components/work/project-resources-panel.tsx`
- Modify: `apps/web/src/components/work/project-github-panel.tsx`
- Modify: `apps/web/src/components/work/weather-view.tsx`
- Modify: `apps/web/src/components/work/webcam-view.tsx`
- Modify: `apps/web/src/components/work/interview-prep-panel.tsx`
- Modify: `apps/web/src/components/work/converter-view.tsx`
- Modify: `apps/web/src/components/work/doc-assistant-panel.tsx`

**Goals (zero behavior regressions, 100% existing tests green):**
- `NotesCalendarView`: `.bento-cream` warm paper note editor with `.font-editorial` title input, `.bento-lavender` right-hand calendar card, `.bento-butter` selected-day event callout header.
- `ProjectsView` & sub-panels: `.bento-crimson` project header card with `.font-editorial` title, 4 color-coded Kanban columns (`.bento-cream`, `.bento-sky`, `.bento-lavender`, `.bento-forest-soft`), `.bento-jet` GitHub repo summary card, `.bento-cream` resource citation toolbar accent.
- `WeatherView`: `.bento-jet` current-weather hero with lime sun-arc SVG + `.bento-sky` forecast cards.
- `WebcamView` & `InterviewPrepPanel`: crisp `22px` `.bento-tile` camera studio frame + `.bento-butter` / `.bento-cream` interview flashcard surface.
- `ConverterView` & `DocAssistantPanel`: crisp `22px` `.bento-tile` converter shell + `.bento-cream` editorial summary output card.

- [ ] **Step 1:** Update styling classes across Personal Work views while keeping ALL existing accessible roles, labels, IDs, and handlers 100% intact.
- [ ] **Step 2:** Run all work component tests: `npx vitest run src/components/work --maxWorkers=2`, `npx tsc --noEmit`, `npm run lint`.
- [ ] **Step 3:** Commit as `feat(ui): apply cohesive flat Bento card system across Personal Work views`.

---

### Task 4: Cohesive Flat Bento Surfaces Across TOEIC Views, Pomodoro Widget & Login Screen

**Files:**
- Modify: `apps/web/src/components/toeic/vocab-view.tsx`
- Modify: `apps/web/src/components/toeic/eval-view.tsx`
- Modify: `apps/web/src/components/toeic/listening-view.tsx`
- Modify: `apps/web/src/components/toeic/mistake-notebook-panel.tsx`
- Modify: `apps/web/src/components/toeic/progress-charts-panel.tsx`
- Modify: `apps/web/src/components/auth/login-screen.tsx`
- Modify: `apps/web/src/components/layout/pomodoro-widget.tsx`

**Goals (zero behavior regressions, 100% existing tests green):**
- `VocabView`: signature `.bento-butter` active flashcard with `.font-editorial` word display + `.bento-lavender` progress bar card + `.bento-peach` review summary pill.
- `EvalView` + `MistakeNotebookPanel` + `ProgressChartsPanel`: `.bento-lavender` latest diagnostic score hero card + `.bento-crimson` / `.bento-cream` mistake highlight summary while keeping exam questions and reading passages on calm crisp `--surface`!
- `ListeningView`: `.bento-jet` monospace audio playback console (A–B loop & speed) + calm crisp question cards.
- `LoginScreen`: warm paper editorial Bento welcome card (`rounded-[26px]`, `.font-editorial` headline, flat tactile mini-feature tiles in cream/lavender/butter/jet, zero gradients).
- `PomodoroWidget`: crisp pill button & `20px` popover matching the warm Bento header.

- [ ] **Step 1:** Update styling classes across TOEIC, Login, and Pomodoro components keeping ALL existing accessible names, roles, and handlers intact.
- [ ] **Step 2:** Run full verification in `D:\AppCaNhan\apps\web`: `npm run lint`, `npx tsc --noEmit`, `npx vitest run --maxWorkers=2`, `npm run build` — verify zero gradients in `apps/web/src` and 100% tests green!
- [ ] **Step 3:** Commit as `feat(ui): apply cohesive flat Bento surfaces across TOEIC, Pomodoro, and Login`.
