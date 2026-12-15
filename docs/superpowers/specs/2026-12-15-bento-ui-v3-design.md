# nook. — Option 3: Tactile Flat-Color Bento Dashboard & App-Wide Card System Design Spec

**Date:** 2026-12-15  
**Approved Direction:** Option 3 (`Cách 3`) from interactive preview `bento-preview-3-options.html` — combine a live flat-color **Bento `"Hôm nay"` Dashboard** as the landing screen with a cohesive **Tactile Bento Card System** (`20–22px` rounded corners, editorial serif + sans + monospace contrast, flat solid pastel/rich widget surfaces in both Light and Dark themes) across all inner tabs.

**Stack Cost Constraint:** Strictly \$0/month — zero new runtime npm dependencies (`Lora` loaded via built-in `next/font/google`), zero Firestore rules changes, zero new composite indexes.

---

## 1. Visual Language & Tokens (`globals.css` + `layout.tsx`)
- **Typography:** Add Vietnamese-supported editorial serif `Lora` (`--font-lora`, `.font-editorial`) alongside `Be Vietnam Pro` (`--font-be-vietnam`) and `JetBrains Mono` (`--font-jetbrains-mono`).
- **Canvas & Base Cards (Zero Gradients):**
  - Light canvas `--bg: #f3f2ee`, sidebar `--surface-muted: #eceae4`, cards `--surface: #ffffff`, borders `#e2dfd7` / `#cfc9bd`, crisp charcoal ink `#161618`.
  - Dark canvas `--bg: #0c0c0e`, sidebar `#121215`, cards `#16161a`, borders `#2a2a31` / `#3e3e48`, crisp light ink `#f4f4f6`.
  - `.ui-card` / `.ui-card-interactive` upgraded to `border-radius: 20px`; `.ui-btn-*` and `.ui-input` to `border-radius: 12px`.
- **Flat Bento Widget Surfaces (Light + Dark tuned, zero gradients, high contrast):**
  - `.bento-tile` (`border-radius: 22px`, subtle `-2px` hover lift disabled under `prefers-reduced-motion` and `@media (hover: none)`)
  - `.bento-cream` (`#faf5e8` / `#242018` dark) — editorial paper surface for Today checklist, Note editor, Kanban Ý tưởng, Document summary
  - `.bento-crimson` (`#a81e46` / `#6b1530` dark) — capstone countdown & project hero
  - `.bento-butter` (`#fbe774` / `#3b3312` dark) — TOEIC & Interview flashcards, upcoming reminder pill
  - `.bento-lavender` (`#ddd4fc` / `#26203d` dark) — Calendar panel, TOEIC score/skills card, Kanban Chờ duyệt
  - `.bento-forest` (`#0d5e3a` / `#0f3d28` dark) & `.bento-forest-soft` (`#e6f4ec` / `#132c20` dark) — Pomodoro card & Kanban Xong
  - `.bento-jet` (`#141517` / `#131418` dark) with lime accent `#a3e635` — GitHub terminal, Weather hero, Listening audio deck
  - `.bento-sky` (`#dceaf9` / `#17273b` dark) — Upcoming schedule, Kanban Đang làm, Weather 7-day strip
  - `.bento-peach` (`#fca27e` / `#452418` dark) — Streak / Defense SRS companion card

---

## 2. Live Bento `"Hôm nay"` Dashboard (`TodayDashboardView` + `work-today`)
- New default `NavViewId`: `"work-today"` (`Hôm nay`), placed in `"Tổng quan"` group at the top of Desktop Sidebar and as Tab 1 of the 5-button Mobile Bottom Bar (`Hôm nay`, `Ghi chú`, `Đánh giá`, `Từ vựng`, `Thêm`; `"Luyện nghe"` joins `"Dự án"`, `"Thời tiết"`, `"Webcam"`, `"Chuyển đổi file"` in the `"Thêm"` bottom sheet, keeping mobile bottom nav strictly at 5 tabs).
- Pure data aggregation helpers (`apps/web/src/lib/today/summary.ts`) + live component (`apps/web/src/components/work/today-dashboard-view.tsx`) working in BOTH Demo Mode and Live Firestore (simple single-collection subscriptions/reads with zero composite indexes):
  1. **Hôm nay (`.bento-cream`):** Live checklist items from pinned/latest note (interactive toggle persisted to Firestore or Demo state!) + today's events count + jump to `work-notes`.
  2. **Đếm ngược Dự án (`.bento-crimson`):** Active project countdown days, 28-day dot calendar matrix, top 3 open Kanban milestones + jump to `work-projects`.
  3. **Từ vựng TOEIC (`.bento-butter`):** Live due flashcard from starter + custom vocab with interactive `Lật thẻ` & `Tiếp` + jump to `toeic-vocab`.
  4. **GitHub Đồ án (`.bento-jet`):** Active project's linked `githubRepo` with live/demo commit + PR readout + jump to `work-projects` (`github` sub-tab).
  5. **Năng lực TOEIC (`.bento-lavender`):** Latest estimated score vs target + 4 horizontal skill percentage bars + jump to `toeic-eval`.
  6. **Thời tiết (`.bento-jet` + sun arc SVG):** Live Open-Meteo current forecast for saved city + jump to `work-weather`.
  7. **Tập trung Pomodoro (`.bento-forest`):** Today's completed focus sessions count + 1-tap toggle syncing directly with the persistent header Pomodoro timer.
  8. **Sắp tới & Ôn phản biện (`.bento-sky` & `.bento-peach`):** Next 7 days upcoming events + due Interview/Defense SRS cards count with 1-tap jumps to `work-notes` and `work-webcam`.

---

## 3. Cohesive Bento Surfaces Across Inner Views
- Apply tactile `.bento-tile` + flat color signature cards across existing inner views while keeping long-form text editors, exam passages, and form inputs clean and calm for long study sessions:
  - **Work Views:** `NotesCalendarView` (cream editor + lavender calendar + butter day header), `ProjectsView`/`ProjectKanbanPanel`/`ProjectGitHubPanel` (crimson project header, 4 pastel Kanban columns, jet GitHub header), `WeatherView` (jet hero + sky forecast), `WebcamView` (cream/butter interview card & clean 22px studio frames), `ConverterView` (cream document summary paper card).
  - **TOEIC Views & Login:** `VocabView` (butter active flashcard + lavender progress + peach streak), `EvalView` (lavender score hero + crimson/cream mistake cards, calm white/dark exam passages), `ListeningView` (jet audio player console), `LoginScreen` (tactile warm paper Bento card).
- **Zero breaking regressions** to accessible roles/labels/test assertions across existing unit/component/integration tests.

---

## 4. Global Constraints
- **ZERO gradients** anywhere in CSS or JSX (`linear-gradient`, `radial-gradient`, `bg-gradient-*` forbidden).
- **ZERO emojis** in visible UI strings.
- **Natural Vietnamese copy** free of internal backend jargon (`Firestore`, `Firebase`, `API`, `SDK`, `Vercel`, `Render`, `JSON`, `Zod`).
- **Zero new runtime npm dependencies**; **zero Firestore rules or index changes**.
- **Full Light & Dark theme support** with crisp readable contrast on every colored surface.
- **Local repo strictly under `D:\AppCaNhan`.**
