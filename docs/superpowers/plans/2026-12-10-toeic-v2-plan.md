# `nook.` Batch 2 (TOEIC v2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade the TOEIC section of `nook.` into a complete exam-ready study assistant featuring a Mistake Notebook (SRS), SVG Progress Analytics, 10-Q Weakness Drills, Timed Mini (20-Q) & Half (40-Q) Mock Tests with Question Flagging, Word-Level Dictation Diff, CSV/Anki Vocab Import/Export, and Multi-Accent (`US / UK / AU / CA`) Gemini 3.8 TTS audio.

**Architecture:** Preserve the 7-item monochrome Zinc sidebar (`Hướng 1`) by placing `Luyện & Thi thử` / `Sổ lỗi sai` / `Tiến bộ` as sub-tabs inside `EvalView`, adding a new strictly isolated `users/{uid}/toeicMistakes/{mistakeId}` subcollection queried without composite indexes, extending `/api/toeic/generate-test` (`maxDuration = 60`) for 10-Q weakness drills and 20-Q mock batches, and adding `/api/toeic/tts` (`Cách A`) powered by `gemini-3.8-flash-lite-tts` via `@google/genai` Interactions API with browser Blob URL caching and multi-accent Web Speech fallback.

**Tech Stack:** Next.js 15 (App Router), React 19, TypeScript 5, Tailwind CSS 4, Firebase Auth & Cloud Firestore (Spark \$0/month), `@google/genai` 3.8.0 (Interactions API), `zod` 4, `lucide-react`, Vitest 5 + Testing Library.

**Spec:** `D:\AppCaNhan\docs\superpowers\specs\2026-12-10-toeic-v2-design.md`

---

## Global Constraints

- **Cost & Infrastructure:** Strictly \$0/month (Vercel Hobby + Firebase Spark + existing `GEMINI_API_KEY`; zero Cloud Storage writes, zero new Firestore composite indexes, zero new npm dependencies).
- **Mandatory Security Rules Rule:** All modifications to `D:\AppCaNhan\firebase\firestore.rules` MUST be authored by the `firestore-rules-author` specialist subagent — never edited directly by the main agent or a generic implementer.
- **Backward Compatibility:** All existing v1 `toeicDiagnostics`, `vocabProgress`, `customVocab`, and `listeningSessions` docs and all 247 existing Vitest tests MUST remain 100% compatible and green.
- **Gemini Model Policy:** NEVER use deprecated `gemini-2.5-*` models; use `@google/genai` `client.interactions.create` with `store: false` and `gemini-3.8-flash-lite-tts` (overrideable via `GEMINI_TTS_MODEL`) for `/api/toeic/tts`.
- **UI & Copy Discipline:** Strictly flat monochrome Zinc surfaces (`var(--surface)`, `var(--surface-2)`, `var(--border)`, `var(--text)`, `var(--text-muted)`, `var(--accent)`, `var(--status-*)`), ZERO gradients, ZERO emojis, Lucide icons (`strokeWidth={1.65}` or `1.7`), and natural Vietnamese copy free of banned technical jargon (`Gemini`, `TTS`, `PCM`, `WAV`, `LCS`, `Firestore`, `API`, `model`, `Vercel`, `Render`, `Blob`).
- **Resource & Lifecycle Hygiene:** Revoke every temporary/cached `Blob` URL, pause/clean up `<audio>` elements, clear countdown timers, cancel in-flight `AbortController` requests, and guard async callbacks against unmount/stale session IDs.
- **Shell & Repo:** All project code lives under `D:\AppCaNhan` on branch `feat/toeic-v2`; Windows PowerShell 5.1 syntax (`;` instead of `&&`). Never commit `.superpowers/` files or secrets.

---

## Review Focus

1. **Gemini 3.8 TTS verbatim transcript, 2-speaker parsing & fallback safety:** `parseScriptToSpeechTurns` strips speaker prefixes (`Sophie:`, `Daniel:`) and never injects prompt instructions into `TextContent.text` (putting style/speaker strictly in `speech_metadata` annotations); `tts-client` falls back to Web Speech (`en-US`/`en-GB`/`en-AU`/`en-CA`) on `429`/5xx/network error, does NOT fall back on user `AbortError`, and revokes all cached `Blob` URLs on cleanup. *(Pinned in Task 3)*
2. **Half Mock 2-batch resilience & single-fire exam auto-submit:** If Half Mock batch 2 fails/rate-limits, batch 1's 20 questions are retained with a 1-click CTA to start Mini Mock 20-Q immediately; during timed exams, multiple interval ticks past `00:00` trigger auto-submit **EXACTLY ONCE** (`autoSubmitHandledRef`). *(Pinned in Task 2 & Task 7)*
3. **Single-skill `weakness_10` isolation from `0..990` TOEIC band metrics:** Completing a 10-Q weakness drill contributes to that skill's accuracy, Sổ lỗi sai, and weak subtopics, but NEVER alters `Score Trend` (`0..990`), `latestScore`, `bestScore`, `scoreDelta`, `gapToTarget`, or the `AppShell` sidebar badge, and `buildFallbackReport` never flags untouched `0/0` skills as weaknesses. *(Pinned in Task 2 & Task 7)*
4. **Dictation LCS fairness, performance cap & hidden transcript invariant:** Punctuation/case/curly-apostrophe normalization (`don't` == `don’t`), adjacent substitution pairing (`wrong` vs `missing`+`extra`), 600-token safety cap with `truncated: true` notice; Mode A dictation never reveals transcript before grading or explicit toggle. *(Pinned in Task 4)*
5. **CSV / Anki import safety, chunked batch writes & Excel formula neutralization:** RFC 4180 quoted fields, Anki `#separator:tab` comments & basic HTML stripping, `customWords`-only default deduplication + optional `skipStarterDuplicates`, `<= 100`-doc Firestore `writeBatch` chunking, and `^[=+\-@\t\r]` neutralization on CSV export. *(Pinned in Task 5)*

---

## File Structure Map

| Task | Files Created / Modified | Primary Responsibility |
|---|---|---|
| Task 1 | Modify: `apps/web/src/types/domain.ts`, `firebase/firestore.rules` | v2 TOEIC domain types & strict Firestore Security Rules |
| Task 2 | Create: `lib/toeic/mistakes.ts`, `analytics.ts`, `exam-timer.ts` (+ tests); Modify: `lib/toeic/scoring.ts`, `scoring-and-gemini.test.ts` | Mistake SRS engine, single-skill-safe analytics & fallback scoring, drift-resistant exam timer |
| Task 3 | Modify: `lib/toeic/gemini.ts`, `app/api/toeic/generate-test/route.ts`, `analyze/route.ts`, `scoring-and-gemini.test.ts`; Create: `lib/toeic/tts-server.ts`, `app/api/toeic/tts/route.ts`, `lib/toeic/tts-client.ts` (+ tests) | `weakness_10` / `mock_batch_20` generation, `maxDuration = 60`, Gemini 3.8 TTS server + client cache & fallback |
| Task 4 | Create: `lib/toeic/dictation.ts` (+ test); Modify: `components/toeic/listening-view.tsx`, `listening-view.test.tsx` | LCS word-level dictation diff, Mode A/B dictation UI & automatic mistake capture |
| Task 5 | Create: `lib/toeic/vocab-io.ts`, `components/toeic/vocab-io-modal.tsx` (+ tests); Modify: `components/toeic/vocab-view.tsx`, `vocab-view.test.tsx` | CSV & Anki parser/exporter, preview/import/export modal, chunked Firestore writes |
| Task 6 | Create: `components/toeic/mistake-notebook-panel.tsx`, `progress-charts-panel.tsx`, `exam-navigator.tsx` (+ tests) | SRS Mistake review/browse UI, zero-dependency SVG analytics charts, exam question grid + flagging |
| Task 7 | Modify: `components/toeic/eval-view.tsx`, `eval-view.test.tsx`, `app/page.tsx`, `app/page.test.tsx` | Integrated `EvalView` v2 (sub-tabs, 4 exam modes, timer, flagging, multi-accent TTS, mistake auto-capture) & `HomePage` Demo sync |

---

### Task 1: Domain Types & Firestore Security Rules

**Files:**
- Modify: `D:\AppCaNhan\apps\web\src\types\domain.ts`
- Modify: `D:\AppCaNhan\firebase\firestore.rules` *(MANDATORY: delegate strictly to `firestore-rules-author` subagent)*

**Interfaces:**
- Produces in `apps/web/src/types/domain.ts`:
  - `export type ToeicAccent = "US" | "UK" | "AU" | "CA";`
  - `export type DiagnosticTestSource = "baseline" | "generated" | "weakness" | "mock_mini" | "mock_half";`
  - `export type MistakeSource = "diagnostic" | "listening";`
  - `export type MistakeStatus = "learning" | "mastered";`
  - `DiagnosticQuestion.accent?: ToeicAccent;`
  - `DiagnosticRecord`: `testSource: DiagnosticTestSource; timedMode?: boolean; durationSeconds?: number | null; timeLimitSeconds?: number | null; flaggedCount?: number; focusSkill?: DiagnosticSkill | null; focusSubtopic?: string | null;`
  - `export interface ToeicMistakeDoc { id: string; source: MistakeSource; skill: DiagnosticSkill; subtopic: string; prompt: string; passage: string | null; audioUrl: string | null; audioScript: string | null; accent: ToeicAccent | null; options: [string, string, string, string]; correctIndex: number; lastChosenIndex: number | null; explanationVi: string; status: MistakeStatus; correctStreak: number; wrongCount: number; nextReviewAt: number; lastReviewedAt: number; createdAt: number; updatedAt: number; }`
- Produces in `firebase/firestore.rules`:
  - Backward-compatible extension of `isValidToeicDiagnostic(testId)` allowing `testSource in ['baseline', 'generated', 'weakness', 'mock_mini', 'mock_half']` and optional `'timedMode'`, `'durationSeconds'`, `'timeLimitSeconds'`, `'flaggedCount'`, `'focusSkill'`, `'focusSubtopic'`.
  - New `isValidToeicMistake(mistakeId)` and `match /toeicMistakes/{mistakeId}` under `/users/{uid}` with `isAuthorizedUser(uid)`, exact 18 allowed fields, compact checks (`options is list && options.size() == 4`, no unrolled loops), `areImmutableFieldsUnchanged(['createdAt'])` on update.

- [ ] **Step 1:** Dispatch `firestore-rules-author` to update `D:\AppCaNhan\firebase\firestore.rules` matching Spec §3.2 verbatim (keeping rules expression count well below Firebase limits and 100% backward-compatible with v1 `toeicDiagnostics`).
- [ ] **Step 2:** Update `D:\AppCaNhan\apps\web\src\types\domain.ts` with all types/fields in Interfaces above.
- [ ] **Step 3:** Verify zero regressions: `Set-Location "D:\AppCaNhan\apps\web"; npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx vitest run` — Expected: 0 errors, 247/247 passing.
- [ ] **Step 4:** Commit on `feat/toeic-v2`: `git add apps/web/src/types/domain.ts firebase/firestore.rules; git commit -m "feat: add TOEIC v2 domain types and Firestore rules for mistakes and mock tests"`.

---

### Task 2: Mistake SRS Engine, Progress Analytics, Exam Timer & Single-Skill Scoring Fix

**Files:**
- Create: `D:\AppCaNhan\apps\web\src\lib\toeic\mistakes.ts`
- Create: `D:\AppCaNhan\apps\web\src\lib\toeic\mistakes.test.ts`
- Create: `D:\AppCaNhan\apps\web\src\lib\toeic\analytics.ts`
- Create: `D:\AppCaNhan\apps\web\src\lib\toeic\analytics.test.ts`
- Create: `D:\AppCaNhan\apps\web\src\lib\toeic\exam-timer.ts`
- Create: `D:\AppCaNhan\apps\web\src\lib\toeic\exam-timer.test.ts`
- Modify: `D:\AppCaNhan\apps\web\src\lib\toeic\scoring.ts`
- Modify: `D:\AppCaNhan\apps\web\src\lib\toeic\scoring-and-gemini.test.ts`

**Interfaces:**
- Consumes: `DiagnosticQuestion`, `DiagnosticRecord`, `DiagnosticSkill`, `DiagnosticTestSource`, `ListeningDrill`, `ListeningQuestion`, `ToeicAccent`, `ToeicMistakeDoc`, `MistakeSource` from `@/types/domain`; `DIAGNOSTIC_SKILLS`, `SKILL_LABELS_VI` from `@/lib/toeic/scoring`.
- Produces:
  - `lib/toeic/mistakes.ts`:
    - `export type MistakeReviewRating = "again" | "good";`
    - `export function buildMistakeId(source: MistakeSource, questionId: string, prompt: string): string` (`mk_<8-char fnv1a hex>`)
    - `export function buildMistakeFromDiagnosticQuestion(question: DiagnosticQuestion, chosenIndex: number | null, existing: ToeicMistakeDoc | undefined, nowMs: number): ToeicMistakeDoc`
    - `export function buildMistakeFromListeningQuestion(drill: ListeningDrill, question: ListeningQuestion, chosenIndex: number | null, existing: ToeicMistakeDoc | undefined, nowMs: number): ToeicMistakeDoc`
    - `export function scheduleMistakeReview(prev: ToeicMistakeDoc, rating: MistakeReviewRating, nowMs: number, chosenIndex?: number | null): ToeicMistakeDoc` (`again`: `learning`, streak 0, `wrongCount + 1`, `+10m`; `good`: streak 1 -> `+1d`, streak 2 -> `+3d`, streak >= 3 -> `mastered` `+7d` or `+14d` if already mastered)
    - `export function countDueMistakes(mistakes: readonly ToeicMistakeDoc[], nowMs: number): number`
    - `export function selectMistakeReviewQueue(mistakes: readonly ToeicMistakeDoc[], nowMs: number): ToeicMistakeDoc[]` (due items ordered by earliest `nextReviewAt`, tie-broken by highest `wrongCount` then newest `updatedAt`)
    - `export function mergeMistakeLists(existing: readonly ToeicMistakeDoc[], incoming: readonly ToeicMistakeDoc[]): ToeicMistakeDoc[]`
    - `export async function upsertMistakesToFirestore(uid: string, mistakes: readonly ToeicMistakeDoc[]): Promise<void>` (writes exact Firestore-valid 18-field payloads in chunks of `<= 100` via `writeBatch`)
  - `lib/toeic/analytics.ts`:
    - `export function isFullBandTestSource(source: DiagnosticTestSource): boolean` (`true` for `"baseline" | "generated" | "mock_mini" | "mock_half"`, `false` for `"weakness"`)
    - `export function getTestSourceLabelVi(source: DiagnosticTestSource): string` (`"Đề chuẩn"`, `"Đề tạo mới"`, `"Luyện điểm yếu"`, `"Mini Mock"`, `"Half Mock"`)
    - `export interface ScoreTrendPoint { id: string; dateLabel: string; fullDateLabel: string; estimatedScore: number; totalCorrect: number; totalQuestions: number; testSource: DiagnosticTestSource; sourceLabelVi: string; createdAt: number; }`
    - `export interface SkillAnalyticsItem { skill: DiagnosticSkill; labelVi: string; averagePercent: number | null; latestPercent: number | null; totalCorrect: number; totalQuestions: number; testedAttempts: number; }`
    - `export interface WeakSubtopicItem { skill: DiagnosticSkill; subtopic: string; missCount: number; }`
    - `export interface ToeicAnalyticsSummary { scoreTrend: ScoreTrendPoint[]; skillBreakdown: SkillAnalyticsItem[]; weakSubtopics: WeakSubtopicItem[]; latestScore: number | null; bestScore: number | null; scoreDelta: number | null; totalAttempts: number; bandAttempts: number; gapToTarget: number | null; }`
    - `export function buildToeicAnalytics(records: readonly DiagnosticRecord[], mistakes: readonly ToeicMistakeDoc[], targetScore: number): ToeicAnalyticsSummary`
  - `lib/toeic/exam-timer.ts`:
    - `export type ExamModeKey = "diagnostic_16" | "weakness_10" | "mock_mini" | "mock_half";`
    - `export type ExamUrgencyLevel = "normal" | "warning" | "critical";`
    - `export interface ExamModePreset { mode: ExamModeKey; labelVi: string; questionCount: number; defaultTimeLimitSeconds: number; timedByDefault: boolean; testSource: DiagnosticTestSource; }`
    - `export const EXAM_MODE_PRESETS: Record<ExamModeKey, ExamModePreset>` (`16q/720s untimed default`, `10q/480s timed`, `20q/900s timed`, `40q/1800s timed`)
    - `export function computeExamRemainingSeconds(targetEndAtMs: number, nowMs: number): number`
    - `export function formatExamClockMMSS(totalSeconds: number): string`
    - `export function getExamUrgencyLevel(remainingSeconds: number): ExamUrgencyLevel` (`<= 30s` critical, `<= 120s` warning, else normal)

- [ ] **Step 1 (RED):** Write failing tests in `mistakes.test.ts`, `analytics.test.ts`, `exam-timer.test.ts`, and add single-skill `buildFallbackReport` tests in `scoring-and-gemini.test.ts`:
  - `mistakes.test.ts`: deterministic `buildMistakeId` deduplication preserving `createdAt` and incrementing `wrongCount`; `scheduleMistakeReview` progression (`again` +10m, `good` 1d -> 3d -> mastered 7d -> mastered 14d); `selectMistakeReviewQueue` due ordering; `buildMistakeFromListeningQuestion` attaching `audioUrl` & joined `audioScript`; `upsertMistakesToFirestore` exact 18-field schema & `<= 100` batch chunking.
  - `analytics.test.ts` *(pins Review Focus #3)*: verifies `weakness` records are EXCLUDED from `scoreTrend`, `latestScore`, `bestScore`, `scoreDelta`, `gapToTarget` while INCLUDED in `totalAttempts`, the single tested skill's accuracy (without dragging untouched `0/0` skills to `0%`), and `weakSubtopics` ranking (top 6 deduplicated by normalized `skill + subtopic`).
  - `exam-timer.test.ts` *(pins Review Focus #2)*: verifies drift-resistant `computeExamRemainingSeconds`, `formatExamClockMMSS`, and urgency thresholds (`121 -> normal`, `120 -> warning`, `31 -> warning`, `30 -> critical`, `0 -> critical`).
  - `scoring-and-gemini.test.ts` *(pins Review Focus #3)*: verifies `buildFallbackReport` for a single-skill `weakness` graded result (`grammar: 7/10`, other 3 skills `0/0`) never lists untouched `0/0` skills in `weaknesses` or `strengths` and focuses `recommendedFocus` on `"grammar"`.
- [ ] **Step 2:** Run focused Vitest to verify RED: `Set-Location "D:\AppCaNhan\apps\web"; npx vitest run src/lib/toeic/mistakes.test.ts src/lib/toeic/analytics.test.ts src/lib/toeic/exam-timer.test.ts src/lib/toeic/scoring-and-gemini.test.ts`.
- [ ] **Step 3 (GREEN):** Implement `mistakes.ts`, `analytics.ts`, `exam-timer.ts`, and update `scoring.ts` (`rankSkillsByAccuracy` / `buildFallbackReport` filtering to tested skills with `total > 0`, falling back cleanly if all `total === 0`).
- [ ] **Step 4:** Run full verification: `Set-Location "D:\AppCaNhan\apps\web"; npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx vitest run`.
- [ ] **Step 5:** Commit on `feat/toeic-v2`: `git add apps/web/src/lib/toeic/mistakes.ts apps/web/src/lib/toeic/mistakes.test.ts apps/web/src/lib/toeic/analytics.ts apps/web/src/lib/toeic/analytics.test.ts apps/web/src/lib/toeic/exam-timer.ts apps/web/src/lib/toeic/exam-timer.test.ts apps/web/src/lib/toeic/scoring.ts apps/web/src/lib/toeic/scoring-and-gemini.test.ts; git commit -m "feat: add mistake SRS engine, single-skill-safe progress analytics, and exam timer"`.

---

### Task 3: Extended Test Generation API & Multi-Accent Gemini 3.8 TTS Route + Client Audio Cache

**Files:**
- Modify: `D:\AppCaNhan\apps\web\src\lib\toeic\gemini.ts`
- Modify: `D:\AppCaNhan\apps\web\src\app\api\toeic\generate-test\route.ts`
- Modify: `D:\AppCaNhan\apps\web\src\app\api\toeic\analyze\route.ts`
- Modify: `D:\AppCaNhan\apps\web\src\lib\toeic\scoring-and-gemini.test.ts`
- Create: `D:\AppCaNhan\apps\web\src\lib\toeic\tts-server.ts`
- Create: `D:\AppCaNhan\apps\web\src\app\api\toeic\tts\route.ts`
- Create: `D:\AppCaNhan\apps\web\src\lib\toeic\tts-server.test.ts`
- Create: `D:\AppCaNhan\apps\web\src\lib\toeic\tts-client.ts`
- Create: `D:\AppCaNhan\apps\web\src\lib\toeic\tts-client.test.ts`

**Interfaces:**
- Consumes: `verifyAllowedRequest`, `AuthError` from `@/lib/firebase/admin`; `DiagnosticQuestion`, `DiagnosticSkill`, `ToeicAccent` from `@/types/domain`; `@google/genai` `GoogleGenAI` (`interactions.create`).
- Produces:
  - `lib/toeic/gemini.ts` (strictly backward-compatible with v1 calls!):
    - `export type GenerateTestMode = "diagnostic_16" | "weakness_10" | "mock_batch_20";`
    - `export interface GenerateTestOptions { mode?: GenerateTestMode; focusSkill?: DiagnosticSkill; focusSubtopic?: string; batchIndex?: 1 | 2; }`
    - `parseGeneratedTestJson(rawText: string, mode?: GenerateTestMode, expectedFocusSkill?: DiagnosticSkill): DiagnosticQuestion[]` (accepts optional `accent` in `"US" | "UK" | "AU" | "CA"` on listening questions; auto-rotates `US/UK/AU/CA` for listening items if omitted; enforces `16` = 4/skill, `weakness_10` = 10 of `expectedFocusSkill`, `mock_batch_20` = 20 = 5/skill).
    - `generateMiniTestWithGemini(targetScore: number, deps?: GeminiDeps, options?: GenerateTestOptions): Promise<DiagnosticQuestion[]>`
    - `handleGenerateTestRequest` accepts `{ targetScore, mode?, focusSkill?, focusSubtopic?, batchIndex? }`, requires `focusSkill` when `mode === "weakness_10"`, returns `200` with `Cache-Control: no-store`.
    - Both `generate-test/route.ts` and `analyze/route.ts` export `export const runtime = "nodejs"; export const maxDuration = 60;`.
  - `lib/toeic/tts-server.ts` & `app/api/toeic/tts/route.ts` (`runtime = "nodejs"`, `maxDuration = 60`):
    - `export const DEFAULT_GEMINI_TTS_MODEL = "gemini-3.8-flash-lite-tts";`
    - `export function resolveGeminiTtsModel(): string` (`process.env.GEMINI_TTS_MODEL?.trim() || DEFAULT_GEMINI_TTS_MODEL`)
    - `export function parseScriptToSpeechTurns(script: string, accent: ToeicAccent): { input: Array<{ type: "text"; text: string; annotations: Array<{ type: "speech_metadata"; speaker: string; style: string }> }>; speakers: Array<{ speaker: string; voice: string; language: string }> }`
    - `export function wrapPcm16MonoToWav(pcmBuffer: Buffer, sampleRate?: number): Buffer` (44-byte RIFF WAV header fallback if response is headerless `audio/l16`/`audio/pcm`)
    - `export async function synthesizeToeicSpeechWithGemini(text: string, accent: ToeicAccent, deps?: TtsServerDeps): Promise<{ audioBytes: Uint8Array; mimeType: string }>`
    - `export async function handleTtsRequest(req: Request, deps?: TtsRouteDeps): Promise<Response>` (`200` binary audio with `Cache-Control: no-store` & `X-Toeic-Accent`, `401/403` auth, `400` validation, `429`/`503` natural Vietnamese JSON error free of jargon).
  - `lib/toeic/tts-client.ts`:
    - `export const TOEIC_ACCENTS: readonly ToeicAccent[] = ["US", "UK", "AU", "CA"];`
    - `export const ACCENT_LABELS_VI: Record<ToeicAccent, string>`
    - `export const ACCENT_SHORT_LABELS: Record<ToeicAccent, string>`
    - `export const ACCENT_BCP47: Record<ToeicAccent, string>` (`en-US`, `en-GB`, `en-AU`, `en-CA`)
    - `export interface ToeicAudioCache { get: (accent: ToeicAccent, text: string) => string | undefined; set: (accent: ToeicAccent, text: string, url: string) => void; revokeAll: () => void; size: () => number; }`
    - `export function createToeicAudioCache(): ToeicAudioCache`
    - `export type SynthesizeSpeechOutcome = { mode: "audio_url"; url: string; fromCache: boolean } | { mode: "web_speech"; lang: string; fallbackReasonVi?: string } | { mode: "aborted" };`
    - `export async function synthesizeOrFallbackSpeech(params: { text: string; accent: ToeicAccent; isDemoMode: boolean; getIdToken?: () => Promise<string>; cache: ToeicAudioCache; signal?: AbortSignal; fetchImpl?: typeof fetch; }): Promise<SynthesizeSpeechOutcome>`
    - `export function speakWithWebSpeechFallback(text: string, accent: ToeicAccent, rate?: number, callbacks?: { onEnd?: () => void; onError?: (msg: string) => void }): () => void`

- [ ] **Step 1 (RED):** Write failing tests in `scoring-and-gemini.test.ts`, `tts-server.test.ts`, and `tts-client.test.ts`:
  - `scoring-and-gemini.test.ts`: `weakness_10` (requires `focusSkill`, validates 10 items of single skill, rejects wrong skill mix), `mock_batch_20` (validates 20 items = 5/skill + listening accents), and confirms existing v1 `diagnostic_16` tests pass unchanged.
  - `tts-server.test.ts` *(pins Review Focus #1)*: verifies `parseScriptToSpeechTurns` strips `"Sophie:"` / `"Daniel:"` from verbatim `text` and maps 2 speakers into `speech_metadata` + `generation_config.speech_config.speakers`, verifies single-narrator scripts have zero prompt prefix inside `text`, verifies `gemini-3.8-flash-lite-tts` default + `GEMINI_TTS_MODEL` override, verifies `audio/wav` passthrough AND `audio/l16;rate=24000` -> valid 44-byte RIFF WAV header wrapping, verifies `401` auth / `400` validation / `429` rate limit / `503` upstream Vietnamese error copy with ZERO banned jargon (`Gemini`, `TTS`, `PCM`, `WAV`, `model`).
  - `tts-client.test.ts` *(pins Review Focus #1)*: verifies memory cache hit avoids duplicate `fetch`, Demo Mode skips network and returns `web_speech` with exact BCP-47 `en-US`/`en-GB`/`en-AU`/`en-CA`, `429`/`503`/network error degrades cleanly to `web_speech` with Vietnamese `fallbackReasonVi`, `AbortError` returns `{ mode: "aborted" }` (NOT `web_speech`), and `cache.revokeAll()` revokes every created Blob URL.
- [ ] **Step 2:** Run focused Vitest to verify RED.
- [ ] **Step 3 (GREEN):** Implement changes in `gemini.ts`, `generate-test/route.ts`, `analyze/route.ts`, `tts-server.ts`, `app/api/toeic/tts/route.ts`, and `tts-client.ts`.
- [ ] **Step 4:** Run full verification: `Set-Location "D:\AppCaNhan\apps\web"; npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx vitest run`.
- [ ] **Step 5:** Commit on `feat/toeic-v2`: `git add apps/web/src/lib/toeic/gemini.ts apps/web/src/app/api/toeic/generate-test/route.ts apps/web/src/app/api/toeic/analyze/route.ts apps/web/src/lib/toeic/scoring-and-gemini.test.ts apps/web/src/lib/toeic/tts-server.ts apps/web/src/app/api/toeic/tts/route.ts apps/web/src/lib/toeic/tts-server.test.ts apps/web/src/lib/toeic/tts-client.ts apps/web/src/lib/toeic/tts-client.test.ts; git commit -m "feat: add weakness/mock test generation modes and multi-accent Gemini 3.8 TTS route"`.

---

### Task 4: Word-Level Dictation Diff Engine & Upgraded `ListeningView`

**Files:**
- Create: `D:\AppCaNhan\apps\web\src\lib\toeic\dictation.ts`
- Create: `D:\AppCaNhan\apps\web\src\lib\toeic\dictation.test.ts`
- Modify: `D:\AppCaNhan\apps\web\src\components\toeic\listening-view.tsx`
- Modify: `D:\AppCaNhan\apps\web\src\components\toeic\listening-view.test.tsx`

**Interfaces:**
- Consumes: `buildMistakeFromListeningQuestion`, `upsertMistakesToFirestore` from `@/lib/toeic/mistakes`; `ToeicMistakeDoc` from `@/types/domain`.
- Produces:
  - `lib/toeic/dictation.ts`:
    - `export const MAX_DICTATION_TOKENS = 600;`
    - `export type DictationTokenStatus = "correct" | "wrong" | "missing" | "extra";`
    - `export interface DictationDiffToken { status: DictationTokenStatus; expected?: string; actual?: string; }`
    - `export interface DictationGradeResult { tokens: DictationDiffToken[]; accuracyPercent: number; totalExpected: number; correctCount: number; wrongCount: number; missingCount: number; extraCount: number; missedWords: string[]; truncated: boolean; }`
    - `export function normalizeDictationToken(raw: string): string`
    - `export function tokenizeDictation(text: string): Array<{ display: string; norm: string }>`
    - `export function gradeDictation(referenceText: string, userText: string): DictationGradeResult`
  - `ListeningViewProps` (optional, strictly backward-compatible!):
    - `export interface ListeningViewProps { onRecordDemoMistakes?: (mistakes: ToeicMistakeDoc[]) => void; }`
    - Mode A: collapsible **"Chép chính tả & chấm từng từ"** card (does NOT reveal hidden transcript until graded or user toggles transcript; displays color-coded word tokens + accuracy % + missed-word chips + **Thử lại**); automatically upserts any missed drill questions into `users/{uid}/toeicMistakes` (or invokes `onRecordDemoMistakes` in Demo Mode) non-blockingly when all questions of a drill are answered!
    - Mode B (MP3 Lab): collapsible **"Chấm chính tả với bản chép mẫu"** card allowing optional reference transcript paste, word-level diff grading, and 1-click **"Chèn kết quả vào ghi chú"**.

- [ ] **Step 1 (RED):** Write failing tests in `dictation.test.ts` and `listening-view.test.tsx`:
  - `dictation.test.ts` *(pins Review Focus #4)*: exact match `100%`, punctuation/case/smart-apostrophe equivalence (`Don’t!` == `don't`), substitution (`wrong` pairing expected+actual), missing & extra words, empty input `0%`, and `> 600`-token cap setting `truncated: true` without throwing.
  - `listening-view.test.tsx`: Mode A dictation grades user input against drill transcript without leaking transcript beforehand and displays word diff & accuracy; Mode A answering a drill question wrong triggers non-blocking mistake capture (`upsertMistakesToFirestore` in auth mode / `onRecordDemoMistakes` in Demo Mode) without breaking score persistence; Mode B MP3 Lab grades against pasted reference transcript and appends summary to notes; ALL 4 existing tests stay green!
- [ ] **Step 2:** Run focused Vitest to verify RED.
- [ ] **Step 3 (GREEN):** Implement `dictation.ts` and update `listening-view.tsx`.
- [ ] **Step 4:** Run full verification: `Set-Location "D:\AppCaNhan\apps\web"; npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx vitest run`.
- [ ] **Step 5:** Commit on `feat/toeic-v2`: `git add apps/web/src/lib/toeic/dictation.ts apps/web/src/lib/toeic/dictation.test.ts apps/web/src/components/toeic/listening-view.tsx apps/web/src/components/toeic/listening-view.test.tsx; git commit -m "feat: add word-level dictation grader and automatic mistake capture in ListeningView"`.

---

### Task 5: CSV & Anki Vocab Import/Export & `VocabView` Integration

**Files:**
- Create: `D:\AppCaNhan\apps\web\src\lib\toeic\vocab-io.ts`
- Create: `D:\AppCaNhan\apps\web\src\lib\toeic\vocab-io.test.ts`
- Create: `D:\AppCaNhan\apps\web\src\components\toeic\vocab-io-modal.tsx`
- Create: `D:\AppCaNhan\apps\web\src\components\toeic\vocab-io-modal.test.tsx`
- Modify: `D:\AppCaNhan\apps\web\src\components\toeic\vocab-view.tsx`
- Modify: `D:\AppCaNhan\apps\web\src\components\toeic\vocab-view.test.tsx`

**Interfaces:**
- Consumes: `VocabTier`, `VocabWord` from `@/types/domain`; `TOEIC_STARTER_VOCAB` from `@/data/toeic-vocab`.
- Produces:
  - `lib/toeic/vocab-io.ts`:
    - `export const MAX_VOCAB_IMPORT_ROWS = 200;`
    - `export const MAX_VOCAB_IMPORT_BYTES = 1_048_576;`
    - `export interface ParsedCustomVocabDraft { word: string; meaningVi: string; ipa: string; pos: string; tier: VocabTier; topic: string; exampleEn: string; exampleVi: string; }`
    - `export interface VocabImportPreview { validItems: ParsedCustomVocabDraft[]; duplicateCount: number; starterOverlapCount: number; invalidCount: number; cappedCount: number; formatDetected: "csv" | "anki_tsv"; errors: string[]; }`
    - `export function parseVocabImportText(rawText: string, options: { defaultTier: VocabTier; existingCustomWords: Iterable<string>; existingStarterWords?: Iterable<string>; skipStarterDuplicates?: boolean }): VocabImportPreview`
    - `export function exportVocabToCsv(words: readonly VocabWord[]): string` (UTF-8 BOM `\uFEFF`, RFC 4180 quoting, spreadsheet formula injection neutralization for `^[=+\-@\t\r]`)
    - `export function exportVocabToAnkiTsv(words: readonly VocabWord[]): string` (`#separator:tab\n#html:false\n` + 3 tab-separated columns `Front\tBack\tTags`)
  - `components/toeic/vocab-io-modal.tsx`:
    - `export interface VocabIoModalProps { open: boolean; onClose: () => void; defaultTier: VocabTier; customWords: readonly VocabWord[]; activePoolWords: readonly VocabWord[]; allWords: readonly VocabWord[]; existingStarterWords: readonly string[]; onImportWords: (items: ParsedCustomVocabDraft[]) => Promise<void>; }`
    - Clean modal (closes on `Escape` / backdrop / X), monochrome Zinc, zero gradients/emojis, natural Vietnamese copy:
      - Tab `Nhập danh sách`: `.csv`/`.tsv`/`.txt` upload (`<= 1 MB`) OR textarea paste, default tier selector, optional checkbox **"Bỏ qua từ đã có trong bộ 120 từ cơ bản"** (shown when `starterOverlapCount > 0`), live preview table, and **Nhập X từ vào Từ của tôi**.
      - Tab `Xuất danh sách`: scope (`Từ của tôi`, `Mốc đang xem`, `Tất cả từ`) + **Tải CSV (Excel)** & **Tải Anki (.txt)** with `URL.revokeObjectURL` cleanup!
  - `VocabView`: adds **"Nhập / Xuất"** button next to `"+ Thêm từ"`, mounts `<VocabIoModal />`, persists imported words via chunked Firestore `writeBatch` (`<= 100` docs/batch, exact `isValidCustomVocab` schema) or local state in Demo Mode!

- [ ] **Step 1 (RED):** Write failing tests in `vocab-io.test.ts`, `vocab-io-modal.test.tsx`, and `vocab-view.test.tsx`:
  - `vocab-io.test.ts` *(pins Review Focus #5)*: RFC 4180 CSV with quoted commas/doubled quotes/BOM; Anki `.txt` TSV with `#separator:tab`, `#html:true`, `<b>`/`<br>` HTML stripping & entity unescaping; `existingCustomWords` dedupe + `starterOverlapCount` + `skipStarterDuplicates` toggle; 200-row cap (`cappedCount`); CSV export BOM & `=CMD()` / `+SUM()` / `-1` / `@A1` formula neutralization; Anki TSV export collapsing tabs/newlines.
  - `vocab-io-modal.test.tsx`: paste/file validation (`> 1 MB` rejected), toggle `skipStarterDuplicates`, live counts, export triggers `URL.createObjectURL` + `URL.revokeObjectURL`, `Escape` closes modal.
  - `vocab-view.test.tsx`: opening `"Nhập / Xuất"` and importing 2 CSV rows commits exact `isValidCustomVocab` payloads via `writeBatch` (and local state in Demo Mode) while ALL 10 existing `vocab-view.test.tsx` tests pass!
- [ ] **Step 2:** Run focused Vitest to verify RED.
- [ ] **Step 3 (GREEN):** Implement `vocab-io.ts`, `vocab-io-modal.tsx`, and update `vocab-view.tsx`.
- [ ] **Step 4:** Run full verification: `Set-Location "D:\AppCaNhan\apps\web"; npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx vitest run`.
- [ ] **Step 5:** Commit on `feat/toeic-v2`: `git add apps/web/src/lib/toeic/vocab-io.ts apps/web/src/lib/toeic/vocab-io.test.ts apps/web/src/components/toeic/vocab-io-modal.tsx apps/web/src/components/toeic/vocab-io-modal.test.tsx apps/web/src/components/toeic/vocab-view.tsx apps/web/src/components/toeic/vocab-view.test.tsx; git commit -m "feat: add CSV and Anki vocabulary import/export to VocabView"`.

---

### Task 6: Mistake Notebook Panel, SVG Progress Charts & Exam Navigator Components

**Files:**
- Create: `D:\AppCaNhan\apps\web\src\components\toeic\mistake-notebook-panel.tsx`
- Create: `D:\AppCaNhan\apps\web\src\components\toeic\mistake-notebook-panel.test.tsx`
- Create: `D:\AppCaNhan\apps\web\src\components\toeic\progress-charts-panel.tsx`
- Create: `D:\AppCaNhan\apps\web\src\components\toeic\progress-charts-panel.test.tsx`
- Create: `D:\AppCaNhan\apps\web\src\components\toeic\exam-navigator.tsx`
- Create: `D:\AppCaNhan\apps\web\src\components\toeic\exam-navigator.test.tsx`

**Interfaces:**
- Consumes: `ToeicMistakeDoc`, `DiagnosticSkill`, `ToeicAccent` from `@/types/domain`; `scheduleMistakeReview`, `countDueMistakes`, `selectMistakeReviewQueue`, `type MistakeReviewRating` from `@/lib/toeic/mistakes`; `type ToeicAnalyticsSummary` from `@/lib/toeic/analytics`; `ACCENT_LABELS_VI`, `TOEIC_ACCENTS`, `createToeicAudioCache`, `synthesizeOrFallbackSpeech`, `speakWithWebSpeechFallback` from `@/lib/toeic/tts-client`; `SKILL_LABELS_VI` from `@/lib/toeic/scoring`.
- Produces:
  - `MistakeNotebookPanelProps`:
    - `{ mistakes: readonly ToeicMistakeDoc[]; loading: boolean; isDemoMode: boolean; getIdToken?: () => Promise<string>; onReviewMistake: (updated: ToeicMistakeDoc) => Promise<void>; onDeleteMistake: (mistakeId: string) => Promise<void>; onStartWeaknessDrill: (skill: DiagnosticSkill, subtopic: string) => void; }`
    - Summary pills (`Cần ôn hôm nay`, `Đang ôn`, `Đã vững`), skill & status filters, interactive SRS retry card mode (4 options, explanation reveal, audio playback via static `audioUrl` OR multi-accent `tts-client` for `audioScript`, cleanup of audio & cache on unmount!), expandable browse list, delete button, and **"Luyện 10 câu chủ điểm này"** CTA.
  - `ProgressChartsPanelProps`:
    - `{ analytics: ToeicAnalyticsSummary; targetScore: number; onStartWeaknessDrill: (skill: DiagnosticSkill, subtopic: string) => void; onStartFirstTest: () => void; }`
    - Clean empty state when `totalAttempts === 0`; 4 KPI cards; monochrome SVG Score Trend line chart (`viewBox="0 0 640 220"`, dashed target line, single-point safe, clickable/hoverable data points with detail readout); 4-skill horizontal accuracy bars (handling `null` untested skills cleanly with `"Chưa kiểm tra"`); Top 6 weak subtopics with **"Luyện 10 câu"** button.
  - `ExamNavigatorProps`:
    - `{ questionIds: readonly string[]; currentIndex: number; answers: Record<string, number>; flaggedIds: ReadonlySet<string>; onSelectIndex: (index: number) => void; }`
    - Filter pills (`Tất cả`, `Chưa làm`, `Đã đánh dấu`), numbered buttons `1..N` with accessible `aria-label` reflecting answered & flagged state, highlighting current/answered/flagged clearly in monochrome Zinc + amber flag accent.

- [ ] **Step 1 (RED):** Write failing tests in `mistake-notebook-panel.test.tsx`, `progress-charts-panel.test.tsx`, and `exam-navigator.test.tsx`:
  - `mistake-notebook-panel.test.tsx`: renders due/learning/mastered counts, filters by skill & status, runs interactive SRS review card (wrong choice calls `onReviewMistake` with `wrongCount + 1`, right choice advances `correctStreak`), triggers `onStartWeaknessDrill(skill, subtopic)`, deletes mistake, and cleans up TTS audio cache on unmount.
  - `progress-charts-panel.test.tsx`: empty state CTA, renders SVG polyline for multi-point 4-skill history + dashed target line, handles single-point history without `NaN` SVG coordinates, renders `"Chưa kiểm tra"` for `null` skills, triggers `onStartWeaknessDrill` from top weak subtopics.
  - `exam-navigator.test.tsx`: renders 1..N buttons, filters by `Chưa làm` and `Đã đánh dấu`, calls `onSelectIndex` on click, exposes accessible answered/flagged labels.
- [ ] **Step 2:** Run focused Vitest to verify RED.
- [ ] **Step 3 (GREEN):** Implement all 3 components cleanly with monochrome Zinc styling, zero gradients, zero emojis, natural Vietnamese copy.
- [ ] **Step 4:** Run full verification: `Set-Location "D:\AppCaNhan\apps\web"; npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx vitest run`.
- [ ] **Step 5:** Commit on `feat/toeic-v2`: `git add apps/web/src/components/toeic/mistake-notebook-panel.tsx apps/web/src/components/toeic/mistake-notebook-panel.test.tsx apps/web/src/components/toeic/progress-charts-panel.tsx apps/web/src/components/toeic/progress-charts-panel.test.tsx apps/web/src/components/toeic/exam-navigator.tsx apps/web/src/components/toeic/exam-navigator.test.tsx; git commit -m "feat: add MistakeNotebookPanel, SVG ProgressChartsPanel, and ExamNavigator components"`.

---

### Task 7: Integrated `EvalView` v2 & `HomePage` Cross-View Wiring

**Files:**
- Modify: `D:\AppCaNhan\apps\web\src\components\toeic\eval-view.tsx`
- Modify: `D:\AppCaNhan\apps\web\src\components\toeic\eval-view.test.tsx`
- Modify: `D:\AppCaNhan\apps\web\src\app\page.tsx`
- Modify: `D:\AppCaNhan\apps\web\src\app\page.test.tsx`

**Interfaces:**
- Consumes: Task 2 (`mistakes.ts`, `analytics.ts`, `exam-timer.ts`), Task 3 (`tts-client.ts`, extended `/api/toeic/generate-test` & `/api/toeic/tts`), Task 4 (`ListeningViewProps.onRecordDemoMistakes`), Task 6 (`MistakeNotebookPanel`, `ProgressChartsPanel`, `ExamNavigator`).
- Produces:
  - Extended `EvalViewProps` (strictly optional/backward-compatible):
    - `demoMistakes?: readonly ToeicMistakeDoc[];`
    - `onDemoMistakesChange?: (next: ToeicMistakeDoc[]) => void;`
  - Inside `EvalView`:
    - Top sub-tabs: **`Luyện & Thi thử`** (default), **`Sổ lỗi sai`** (due badge), **`Tiến bộ`**.
    - Subscribes to `users/{uid}/toeicMistakes` using ONLY `orderBy("updatedAt", "desc")` + `limit(200)` (zero composite index!), and seeds 2 realistic Demo Mode mistakes if none exist yet in Demo Mode.
    - 4 exam launchers in `Luyện & Thi thử`:
      1. **Đánh giá 16 câu** (baseline default instant + generated 16-Q + optional 12m timer — keeping all 5 existing `eval-view.test.tsx` tests 100% green!)
      2. **Luyện điểm yếu 10 câu (8 phút)** — auto-picks top weak skill/subtopic or user selects manually; saves `testSource: "weakness"`, `aiStatus: "ready"` with deterministic single-skill summary + optional **"Phân tích chuyên sâu"** button.
      3. **Mini Mock 20 câu (15 phút)** — 1 call to `mode: "mock_batch_20"`.
      4. **Half Mock 40 câu (30 phút)** — 2 sequential `mock_batch_20` calls (`batchIndex: 1`, `batchIndex: 2`) with progress (`Đang tạo phần 1/2...`), **Hủy** (`AbortController`), ID deduplication (`p1_`/`p2_`), and Batch-1 retention banner (**"Bắt đầu Mini Mock 20 câu ngay"**) if Batch 2 fails!
    - Active timed exam room: sticky countdown header (`MM:SS`, urgency colors, answered/flagged counters), `<ExamNavigator />`, **"Đánh dấu phân vân"** toggle per question, pre-submit inline review prompt when unanswered/flagged items remain, and **single-fire auto-submit** (`autoSubmitHandledRef`) when timer hits `00:00`!
    - Multi-accent (`US / UK / AU / CA`) audio playback on generated/weakness/mock listening questions via `synthesizeOrFallbackSpeech` + `<audio>` element + speed (`0.8x / 1.0x / 1.2x`), with session cache revoked on unmount/reset and seamless Web Speech fallback!
    - Non-blocking auto-capture of every missed question into `users/{uid}/toeicMistakes` (or `onDemoMistakesChange` in Demo Mode) right after saving `DiagnosticRecord`.
    - Strict 4-skill filtering for `onLatestScoreChange` sidebar badge (`isFullBandTestSource`) and history display (`weakness` shows `X/10 · Kỹ năng`).
  - Inside `HomePage` (`apps/web/src/app/page.tsx`):
    - Holds `demoMistakes` state (reset on `currentUid` change/sign-out) shared between `<ListeningView onRecordDemoMistakes={...} />` and `<EvalView demoMistakes={...} onDemoMistakesChange={...} />`.

- [ ] **Step 1 (RED):** Add failing integration tests in `eval-view.test.tsx` and `page.test.tsx`:
  - `eval-view.test.tsx`:
    - Switches across `Luyện & Thi thử`, `Sổ lỗi sai`, and `Tiến bộ` sub-tabs.
    - *(Pins Review Focus #2)* Timed exam countdown auto-submits **EXACTLY ONCE** even across multiple ticks past `00:00`; flagging questions updates navigator and shows pre-submit review banner; Half Mock Batch 2 failure retains Batch 1's 20 questions with **"Bắt đầu Mini Mock 20 câu ngay"** CTA.
    - *(Pins Review Focus #3)* Submitting a `weakness_10` drill saves `testSource: "weakness"`, upserts mistakes to `toeicMistakes`, and does NOT overwrite `onLatestScoreChange` sidebar badge with the single-skill score!
    - *(Pins Review Focus #1)* Generated listening question plays multi-accent `US/UK/AU/CA` audio via `/api/toeic/tts` (and falls back cleanly on `429`), revoking cached Blob URLs on unmount.
    - ALL 5 existing `eval-view.test.tsx` tests stay 100% green!
  - `page.test.tsx`: verifies a missed Listening drill question in Demo Mode flows cleanly into `EvalView` → `Sổ lỗi sai` when navigating from *Luyện nghe* to *Đánh giá năng lực*.
- [ ] **Step 2:** Run focused Vitest to verify RED.
- [ ] **Step 3 (GREEN):** Implement updates in `eval-view.tsx` and `page.tsx`.
- [ ] **Step 4:** Run FULL verification including production Next.js build:
  `Set-Location "D:\AppCaNhan\apps\web"; npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx tsc --noEmit; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npx vitest run; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build`
- [ ] **Step 5:** Commit on `feat/toeic-v2`: `git add apps/web/src/components/toeic/eval-view.tsx apps/web/src/components/toeic/eval-view.test.tsx apps/web/src/app/page.tsx apps/web/src/app/page.test.tsx; git commit -m "feat: integrate TOEIC v2 sub-tabs, timed mocks, flagging, multi-accent TTS, and mistake capture"`.

---

## Final Release & Live Verification Gate (Post-Task 7)

1. Final Whole-Branch Review (`research`, `Model: "pro"`) over `feat/toeic-v2` + 1 Fix Wave (if needed) + scoped re-review.
2. Fresh verification run: `npm run lint`, `npx tsc --noEmit`, `npx vitest run`, `npm run build`.
3. Deploy `firebase/firestore.rules` to `nook-workspace-bc92f` via `firebase-admin/security-rules` and run live positive + negative Firestore client probes (v1 `toeicDiagnostics`, v2 `weakness`/`mock_mini`/`mock_half`, `toeicMistakes` create/`orderBy("updatedAt", "desc")` query/update/delete, plus `PERMISSION_DENIED` on invalid schema, immutable `createdAt` mutation, and cross-UID access).
4. Merge `feat/toeic-v2` into `main`, push `origin/main`, wait for Vercel production `READY` on https://nook-desk.vercel.app.
5. Run live authenticated E2E probes on:
   - `POST https://nook-desk.vercel.app/api/toeic/tts` (`401` unauth; `200 audio/wav` for `US` and `UK` accents!)
   - `POST https://nook-desk.vercel.app/api/toeic/generate-test` (`mode: "weakness_10"`, `focusSkill: "grammar"` -> `200` with 10 valid grammar questions!)
   - Check Vercel `get_runtime_logs` for 0 production errors.
