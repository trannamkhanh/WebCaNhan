# Batch A — Defense & Interview Studio + Academic Document Assistant Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver Teleprompter + Presentation Timer and Defense/Interview SRS Flashcards inside `WebcamView`, plus local-extraction Document Summarizer & Report/Email Style Polisher as Tab 7 (`Trợ lý tài liệu`) inside `ConverterView`.

**Architecture:** Add `InterviewCardDoc` types and strictly isolated `users/{uid}/interviewCards/{cardId}` Firestore rules (via `firestore-rules-author`), build pure testable engines (`lib/interview/srs.ts`, `lib/webcam/teleprompter.ts`, `lib/converter/doc-text-extract.ts`, `lib/converter/doc-assistant-server.ts`), expose authenticated `POST /api/converter/assist`, and compose focused modular UI panels (`teleprompter-panel.tsx`, `interview-prep-panel.tsx`, `doc-assistant-panel.tsx`) into `WebcamView` and `ConverterView` with responsive desktop/mobile support.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Tailwind CSS v4, Firebase Firestore, `@google/genai` (`interactions.create`, `gemini-3.5-flash-lite`), `pdfjs-dist`, `jszip`, `zod`, Lucide React, Vitest + React Testing Library.

**Spec:** `D:\AppCaNhan\docs\superpowers\specs\2026-12-10-academic-batch-a-design.md`

## Global Constraints
- Flat monochrome Zinc aesthetic (`--bg`, `--surface`, `--surface-muted`, `--border`, `--text`, `--accent`, status tokens only); zero gradients, zero emojis, Lucide icons `strokeWidth={1.65}`–`1.75`.
- Natural Vietnamese user-facing copy free of technical jargon (`Gemini`, `Firestore`, `Firebase`, `API`, `SDK`, `Vercel`, `Render`, `JSON`, `Zod`).
- Zero new runtime npm dependencies in `apps/web/package.json`.
- Zero new Firestore composite indexes.
- All `firebase/firestore.rules` modifications MUST be authored by `firestore-rules-author` subagent.
- Preserve all 392 existing Vitest tests (including `webcam-view.test.tsx`, `converter-view.test.tsx`, `page.test.tsx`).
- All commands run in Windows PowerShell 5.1 inside `D:\AppCaNhan\apps\web` (use `;` instead of `&&`).

## Review Focus
1. **Firestore Rule Parity & Immutability (`interviewCards`):** Client writes to `users/{uid}/interviewCards/{cardId}` must never violate `hasOnlyAllowedFields`, `keyPoints <= 8`, `question 1..600`, `answer 1..4000`, or mutate `createdAt` on update — even when reviewing a starter card for the second time (tested in Task 1 & Task 3 + live probes).
2. **Teleprompter Animation & Timer Cleanup:** Unmounting `WebcamView`, switching to the Interview tab, or resetting must cancel `requestAnimationFrame` and `setInterval` cleanly with zero stray ticks or state updates after unmount (tested in Task 2).
3. **Scanned PDF & Oversized Text Boundary:** Uploading an image-only scanned PDF (`< 40` selectable chars) into Document Summarizer must return a helpful Vietnamese message directing the user to Tab 6 (`Trích chữ (OCR)`) rather than sending blank text to `/api/converter/assist`, and large `.docx`/`.pdf` files must truncate gracefully at `24,000` chars with a clear notice (tested in Task 4 & Task 5).
4. **LLM Output Sanitization & Custom Vocab Batch Parity:** `/api/converter/assist` must tolerate markdown-fenced JSON, validate & clamp all returned fields (stripping empty bullets/terms), and saving extracted glossary terms to `users/{uid}/customVocab` must conform 100% to `isValidCustomVocab` (deduping empty/long words, chunking `<= 100` per batch, preserving valid `tier: 750`) (tested in Task 4 & Task 5).
5. **Existing `WebcamView` & `ConverterView` Regression Safety:** Default active tab in `WebcamView` stays `Camera & Thuyết trình` (all 20 existing `webcam-view.test.tsx` tests pass unchanged); `ConverterView` Tab 1–6 behavior stays intact while Tab 6 OCR gains a non-intrusive `"Đưa sang Tóm tắt"` handoff button (tested in Task 2 & Task 5).

---

### Task 1: Domain Types, Firestore Rules (`interviewCards`), Starter Deck & Interview SRS Engine

**Files:**
- Modify: `apps/web/src/types/domain.ts`
- Modify: `firebase/firestore.rules` (**MANDATORY: authored via `firestore-rules-author` subagent**)
- Create: `apps/web/src/data/interview-cards.ts`
- Create: `apps/web/src/lib/interview/srs.ts`
- Create: `apps/web/src/lib/interview/srs.test.ts`

**Interfaces:**
- Produces (`apps/web/src/types/domain.ts`):
  - `export type InterviewCategory = "defense" | "architecture" | "database" | "frontend_backend" | "behavioral_en";`
  - `export type InterviewCardStatus = "new" | "learning" | "mastered";`
  - `export interface InterviewCardDoc { id: string; category: InterviewCategory; question: string; answer: string; keyPoints: string[]; isCustom: boolean; status: InterviewCardStatus; correctCount: number; wrongCount: number; nextReviewAt: number; lastReviewedAt: number; createdAt: number; updatedAt: number; }`
- Produces (`apps/web/src/data/interview-cards.ts`):
  - `export interface StarterInterviewCard { id: string; category: InterviewCategory; question: string; answer: string; keyPoints: string[]; }`
  - `export const INTERVIEW_CATEGORY_LABELS_VI: Record<InterviewCategory, string>`
  - `export const STARTER_INTERVIEW_CARDS: readonly StarterInterviewCard[]` (20 realistic capstone defense & IT interview cards across all 5 categories).
- Produces (`apps/web/src/lib/interview/srs.ts`):
  - `export type InterviewSrsRating = "again" | "good" | "easy";`
  - `export function toDefaultInterviewCardDoc(starter: StarterInterviewCard, nowMs?: number): InterviewCardDoc`
  - `export function scheduleInterviewCardReview(card: InterviewCardDoc, rating: InterviewSrsRating, nowMs: number): InterviewCardDoc`
  - `export function countDueInterviewCards(cards: readonly InterviewCardDoc[], nowMs: number): number`
  - `export function selectInterviewQueue(cards: readonly InterviewCardDoc[], nowMs: number): InterviewCardDoc[]`
  - `export function mergeInterviewCards(starters: readonly StarterInterviewCard[], persisted: readonly InterviewCardDoc[], nowMs?: number): InterviewCardDoc[]`
  - `export function normalizeInterviewCardDoc(docId: string, raw: Record<string, unknown>): InterviewCardDoc | null`
  - `export function buildInterviewCardFirestorePayload(card: InterviewCardDoc): InterviewCardDoc`

- [ ] **Step 1:** Delegate `firebase/firestore.rules` update to mandatory `firestore-rules-author` subagent to add `isValidInterviewCard(cardId)` and `match /interviewCards/{cardId}` inside `match /users/{uid}`.
- [ ] **Step 2:** Write failing unit tests in `apps/web/src/lib/interview/srs.test.ts` covering: starter deck integrity (20 unique IDs, all 5 categories represented, all lengths within Firestore rule bounds), `scheduleInterviewCardReview` intervals (`again` 10m, `good` 1d→3d mastered, `easy` 7d→14d mastered, preserving immutable `createdAt`), `selectInterviewQueue` ordering (due → learning → new → mastered), `mergeInterviewCards` overriding starter cards with persisted review state while appending custom cards, and `normalizeInterviewCardDoc` clamping & validation.
- [ ] **Step 3:** Implement `domain.ts` additions, `apps/web/src/data/interview-cards.ts`, and `apps/web/src/lib/interview/srs.ts`.
- [ ] **Step 4:** Verify `npx vitest run src/lib/interview/srs.test.ts; npx tsc --noEmit` and commit.

---

### Task 2: Teleprompter & Presentation Timer + `WebcamView` 2-Tab Studio Shell

**Files:**
- Create: `apps/web/src/lib/webcam/teleprompter.ts`
- Create: `apps/web/src/lib/webcam/teleprompter.test.ts`
- Create: `apps/web/src/components/work/teleprompter-panel.tsx`
- Create: `apps/web/src/components/work/teleprompter-panel.test.tsx`
- Modify: `apps/web/src/components/work/webcam-view.tsx`
- Modify: `apps/web/src/components/work/webcam-view.test.tsx`

**Interfaces:**
- Produces (`apps/web/src/lib/webcam/teleprompter.ts`):
  - `export type TeleprompterFontSize = "sm" | "md" | "lg";`
  - `export const TELEPROMPTER_TIMER_PRESETS: readonly number[]` (`[3, 5, 7, 10, 15]`)
  - `export const MIN_TELEPROMPTER_SPEED = 12;`
  - `export const MAX_TELEPROMPTER_SPEED = 120;`
  - `export const DEFAULT_TELEPROMPTER_SPEED = 36;`
  - `export function clampTeleprompterSpeed(value: number): number`
  - `export function computePresentationRemainingSeconds(targetEndAtMs: number, nowMs: number): number`
  - `export function formatPresentationClock(totalSeconds: number): string`
  - `export function computeScrollDeltaPx(speedPxPerSec: number, deltaMs: number): number`
- Produces (`apps/web/src/components/work/teleprompter-panel.tsx`):
  - `export interface TeleprompterStateProps`: exposes controlled/callback props (`script`, `onScriptChange`, `isScrolling`, `onToggleScrolling`, `onResetScroll`, `speed`, `onSpeedChange`, `fontSize`, `onFontSizeChange`, `mirrorText`, `onToggleMirrorText`, `overlayMode`, `onOverlayModeChange`, `scrollContainerRef`) so `WebcamView` can render either the side/below teleprompter pane OR the subtle dark monochrome viewfinder overlay near the camera lens!
  - Note loader: fetches user's notes (up to 50 via single-field `orderBy("updatedAt", "desc")`, or demo notes in Demo Mode) when the teleprompter panel is expanded so user can select any note to load as script in 1 click.
  - Presentation countdown timer (`3p / 5p / 7p / 10p / 15p`, start/pause/reset, amber `< 60s` warning, completion status banner, clean interval teardown on unmount).

- [ ] **Step 1:** Write failing unit tests in `teleprompter.test.ts` and component tests in `teleprompter-panel.test.tsx` (script editing, speed clamp, note script import in Demo Mode, countdown timer tick + `< 60s` warning + completion + cleanup on unmount — Review Focus #2).
- [ ] **Step 2:** Implement `teleprompter.ts` and `teleprompter-panel.tsx`.
- [ ] **Step 3:** Update `WebcamView` to add a clean 2-tab header (`Camera & Thuyết trình` | `Ôn Phản biện & Phỏng vấn` — Tab 2 renders a clean placeholder slot wired in Task 3), integrate `TeleprompterPanel` (collapsed or expandable toggle button `"Máy nhắc chữ & Bấm giờ"` so default camera UX stays uncluttered and all 20 existing `webcam-view.test.tsx` tests pass 100%!), plus render the subtle top-center dark monochrome teleprompter overlay inside the camera viewfinder when `overlayMode === "overlay"` and script is non-empty.
- [ ] **Step 4:** Add integration test in `webcam-view.test.tsx` verifying toggling `"Máy nhắc chữ & Bấm giờ"`, overlay display, and switching tabs; verify `npx vitest run src/lib/webcam/ src/components/work/webcam-view.test.tsx src/components/work/teleprompter-panel.test.tsx; npx tsc --noEmit` and commit.

---

### Task 3: Defense & Interview SRS Flashcards Panel (`InterviewPrepPanel`)

**Files:**
- Create: `apps/web/src/components/work/interview-prep-panel.tsx`
- Create: `apps/web/src/components/work/interview-prep-panel.test.tsx`
- Modify: `apps/web/src/components/work/webcam-view.tsx`

**Interfaces:**
- Consumes: `STARTER_INTERVIEW_CARDS`, `INTERVIEW_CATEGORY_LABELS_VI`, `scheduleInterviewCardReview`, `selectInterviewQueue`, `countDueInterviewCards`, `mergeInterviewCards`, `normalizeInterviewCardDoc`, `buildInterviewCardFirestorePayload` from Task 1.
- Produces: `export function InterviewPrepPanel()` rendered inside `WebcamView` Tab 2 (`Ôn Phản biện & Phỏng vấn`).

- [ ] **Step 1:** Write failing component tests in `interview-prep-panel.test.tsx` covering:
  1. Renders starter deck summary counts, category filter pills (`Tất cả` + 5 categories), and interactive flashcard (flipping shows answer + key points + 3 SRS rating buttons: `Chưa thuộc`, `Nhớ sơ`, `Trả lời tự tin`).
  2. Rating a card in Live mode writes an exact schema-compliant payload to `users/{uid}/interviewCards/{cardId}` preserving `createdAt` across consecutive reviews (Review Focus #1).
  3. Creating a custom question via `"+ Thêm câu hỏi"` modal adds it cleanly (both Live Firestore and Demo Mode), editing updates it while preserving `createdAt`, and deleting removes custom cards (starter cards cannot be deleted, only reset/re-rated).
- [ ] **Step 2:** Implement `apps/web/src/components/work/interview-prep-panel.tsx` with flat monochrome Zinc cards, horizontal scrollable category filter rail (`no-scrollbar`), touch-friendly `min-h-12` SRS buttons, search filter, list/card view toggle, and mobile bottom-sheet modal (`pb-safe sm:pb-0`) for Add/Edit custom Q&A.
- [ ] **Step 3:** Wire `<InterviewPrepPanel />` into `WebcamView` Tab 2 (`Ôn Phản biện & Phỏng vấn`).
- [ ] **Step 4:** Verify `npx vitest run src/components/work/interview-prep-panel.test.tsx src/components/work/webcam-view.test.tsx src/app/page.test.tsx; npx tsc --noEmit` and commit.

---

### Task 4: Academic Document Assistant API (`/api/converter/assist`) & Local Text Extractor

**Files:**
- Create: `apps/web/src/lib/converter/doc-text-extract.ts`
- Create: `apps/web/src/lib/converter/doc-text-extract.test.ts`
- Create: `apps/web/src/lib/converter/doc-assistant-server.ts`
- Create: `apps/web/src/lib/converter/doc-assistant-server.test.ts`
- Create: `apps/web/src/app/api/converter/assist/route.ts`

**Interfaces:**
- Produces (`apps/web/src/lib/converter/doc-text-extract.ts`):
  - `export const MAX_ASSIST_TEXT_CHARS = 24_000;`
  - `export const MAX_ASSIST_FILE_BYTES = 15 * 1024 * 1024;`
  - `export const MAX_ASSIST_PDF_PAGES = 25;`
  - `export interface ExtractedDocText { text: string; sourceName: string; truncated: boolean; pageCount?: number; }`
  - `export function extractTextFromDocxXml(xml: string): string`
  - `export async function extractLocalDocumentText(file: File): Promise<ExtractedDocText>` (supports `.txt`, `.md`, `.docx` via `jszip`, `.pdf` via `pdfjs-dist`; throws clear Vietnamese error when PDF is image-scanned `< 40` chars directing to Tab 6 OCR — Review Focus #3).
- Produces (`apps/web/src/lib/converter/doc-assistant-server.ts`):
  - `export type DocAssistMode = "summarize" | "polish";`
  - `export type DocPolishStyle = "academic_vi" | "email_vi" | "academic_en" | "email_en";`
  - `export interface DocSummaryResult { mode: "summarize"; title: string; overview: string; keyPoints: string[]; actionItems: string[]; glossary: Array<{ term: string; meaningVi: string }>; }`
  - `export interface DocPolishResult { mode: "polish"; revisedText: string; summaryVi: string; edits: Array<{ original: string; improved: string; reasonVi: string }>; }`
  - `export async function handleDocAssistRequest(req: Request, deps?: DocAssistRouteDeps): Promise<Response>`
  - `export function formatSummaryAsNoteMarkdown(summary: DocSummaryResult): string` (formats overview + keyPoints + `- [ ]` checklist items cleanly for Notes!).

- [ ] **Step 1:** Write failing unit tests in `doc-text-extract.test.ts` (DOCX XML paragraph/run/entity decoding, `.txt`/`.md` reading, truncation at `MAX_ASSIST_TEXT_CHARS`, unsupported extension rejection, scanned PDF `< 40` char OCR redirect error — Review Focus #3) and `doc-assistant-server.test.ts` (401/403 auth gating, 400 validation on short/oversized text, markdown-fenced JSON parsing & field clamping for both `"summarize"` and `"polish"` modes, 429/503 friendly Vietnamese zero-jargon error mapping — Review Focus #4).
- [ ] **Step 2:** Implement `doc-text-extract.ts`, `doc-assistant-server.ts`, and `apps/web/src/app/api/converter/assist/route.ts` (`runtime = "nodejs"`, `maxDuration = 60`).
- [ ] **Step 3:** Verify `npx vitest run src/lib/converter/doc-text-extract.test.ts src/lib/converter/doc-assistant-server.test.ts; npx tsc --noEmit` and commit.

---

### Task 5: Document Assistant UI (`DocAssistantPanel`) in `ConverterView` + OCR Handoff + `CommandPalette` Shortcuts

**Files:**
- Create: `apps/web/src/components/work/doc-assistant-panel.tsx`
- Create: `apps/web/src/components/work/doc-assistant-panel.test.tsx`
- Modify: `apps/web/src/components/work/converter-view.tsx`
- Modify: `apps/web/src/components/work/converter-view.test.tsx`
- Modify: `apps/web/src/components/layout/command-palette.tsx`

**Interfaces:**
- Consumes: `extractLocalDocumentText`, `MAX_ASSIST_TEXT_CHARS`, `DocSummaryResult`, `DocPolishResult`, `DocPolishStyle`, `formatSummaryAsNoteMarkdown` from Task 4; `saveNoteWithCalendarBatch` from `lib/notes/sync.ts`.
- Produces:
  - `export interface DocAssistantPanelProps { initialText?: string; initialTitle?: string; seedToken?: number; }`
  - `ConverterView` Tab 7 (`id: "doc-assist"`, label `"Trợ lý tài liệu"`, Lucide `Sparkles` icon) + `"Đưa sang Tóm tắt"` button in Tab 6 OCR output actions that seeds `DocAssistantPanel` and switches to Tab 7.
  - 1-click **"Lưu vào Ghi chú"** (writes summary + `- [ ]` action items via `saveNoteWithCalendarBatch`) and 1-click **"Lưu thuật ngữ vào Từ vựng"** (chunked `<= 100` `writeBatch` to `users/{uid}/customVocab` matching `isValidCustomVocab` with `tier: 750`, `topic: "Tài liệu"`, `isCustom: true` — Review Focus #4).

- [ ] **Step 1:** Write failing tests in `doc-assistant-panel.test.tsx` (both `Tóm tắt tài liệu` and `Soát báo cáo & Email` sub-modes, Demo Mode guard, local file upload & truncation banner, Save Summary to Notes calling `saveNoteWithCalendarBatch`, Save Glossary to `customVocab` writing exact `isValidCustomVocab` schema via `writeBatch`, Apply Revised Text into textarea) and add Tab 7 + OCR handoff test to `converter-view.test.tsx`.
- [ ] **Step 2:** Implement `doc-assistant-panel.tsx`, integrate Tab 7 + OCR handoff into `converter-view.tsx`, and add concise keywords/entries in `command-palette.tsx` (`"Máy nhắc chữ & Ôn phản biện"`, `"Tóm tắt tài liệu & Soát báo cáo"`).
- [ ] **Step 3:** Verify `npx vitest run src/components/work/doc-assistant-panel.test.tsx src/components/work/converter-view.test.tsx src/components/layout/command-palette.test.tsx src/app/page.test.tsx; npx tsc --noEmit` and commit.
