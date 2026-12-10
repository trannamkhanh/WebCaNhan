# Design Specification — `nook.` Batch 2 (TOEIC v2)

**Date:** 2026-12-10  
**Project:** `nook.` (`D:\AppCaNhan`, live at `https://nook-desk.vercel.app`)  
**Scope:** Batch 2 — Upgrading the TOEIC section into an exam-ready study assistant (Mistake Notebook SRS, Progress Analytics, Weakness 10-Q Drill, Timed Mini/Half Mock Tests with Question Flagging, Word-Level Dictation Diff, CSV/Anki Vocab Import/Export, and Multi-Accent Neural Audio US/UK/AU/CA).  
**Selected Approach:** **Hướng 1 + Cách A** (approved by user) — keep the clean 7-item sidebar, integrate Mistake Notebook & Progress Analytics as sub-tabs inside `EvalView`, support timed 16/20/40-Q mocks + 10-Q weakness drills, and generate US/UK/AU/CA neural audio via Vercel `/api/toeic/tts` using the existing Gemini API key with client caching and Web Speech fallback.

---

## 1. Intent, Goals, Non-Goals & Anti-Goals

### Intent & Why
Batch 1 (`Work v2`) elevated personal productivity across Notes, Calendar, Converter, Webcam, Search, and Pomodoro. Batch 2 brings the `TOEIC` half of `nook.` to the same daily-driver standard: turning mistakes into spaced-repetition review cards, visualizing score growth over time, simulating timed exam pressure with flagging, grading dictation down to individual words, bulk-loading vocabulary decks (CSV/Anki), and replacing robotic browser voices on generated listening questions with clear US/UK/AU/CA audio.

### Goals
1. **Mistake Notebook (SRS):** Automatically capture every missed question from both `EvalView` (diagnostics, weakness drills, mock tests) and `ListeningView` (Mode A drills) with Vietnamese explanations into Firestore `users/{uid}/toeicMistakes/{mistakeId}` and review them on an SRS schedule.
2. **Progress Analytics:** Render clean, zero-dependency monochrome SVG charts tracking estimated TOEIC score over time, accuracy across the 4 skills (`listening`, `grammar`, `vocabulary`, `reading`), and top recurring weak subtopics with direct 1-click drill launch.
3. **Targeted Weakness Drill (10 questions):** Generate a focused 10-question practice set targeting a specific skill and subtopic (pre-selected from the user's top weakness or chosen manually).
4. **Timed Mini & Half Mock Tests with Flagging:** Support realistic timed sessions (**Mini Mock: 20 questions / 15 min**, **Half Mock: 40 questions / 30 min** via 2 sequential 20-question batches) alongside the existing **16-question diagnostic** and **10-question weakness drill**, complete with drift-resistant countdown, question navigator grid, **Flag for review**, unanswered/flagged filter, pre-submit review prompt, and single-fire auto-submit on timeout.
5. **Word-Level Dictation Grading:** Provide an LCS word-level diff grader highlighting exact, wrong, missing, and extra words with accuracy percentage and missed-word chips across both `ListeningView` Mode A (using hidden drill transcript) and Mode B (MP3 Lab with optional pasted reference transcript).
6. **CSV & Anki Vocabulary Import / Export:** Import `.csv` / `.tsv` / `.txt` (Anki export) decks with live preview, deduplication, and safe chunked Firestore batch writes; export UTF-8 BOM CSV (formula-injection safe) and Anki-ready `.txt` TSV decks.
7. **Multi-Accent Neural Audio (`US / UK / AU / CA`):** Synthesize natural multi-accent audio on-demand via authenticated `POST /api/toeic/tts` (`gemini-3.8-flash-lite-tts` via `@google/genai` `interactions.create` + `speech_metadata` annotations + `speech_config`, supporting both single-narrator and 2-speaker Part 3 dialogues, returning `audio/wav`), cached in browser memory per session, with automatic Web Speech fallback when rate-limited or in Demo Mode.

### Non-Goals
- Full 200-question 2-hour live-generated exam in one request (exceeds \$0/month Gemini output tokens and Vercel timeout; Half Mock 40-Q + Mini Mock 20-Q delivers authentic exam workflow safely within free tier).
- Binary `.apkg` SQLite Anki archive unpacking (users export standard Anki `.txt` / `.tsv` or `.csv`, keeping bundle size small and zero SQLite WASM overhead).
- Storing generated TTS audio files permanently in Cloud Storage / Firestore (session memory cache only, staying \$0/month on Firebase Spark).
- Adding an 8th sidebar navigation item (explicitly kept at 7 items per Hướng 1).

### Anti-Goals (Failure Conditions)
- Breaking any existing v1 `toeicDiagnostics`, `vocabProgress`, `customVocab`, or `listeningSessions` documents or Firestore queries (strictly backward-compatible; **zero new Firestore composite indexes**).
- Leaking technical jargon (`Gemini`, `TTS`, `PCM`, `WAV`, `LCS`, `Firestore`, `API`, `model`, `Vercel`) in user-facing Vietnamese text or error alerts.
- Visual drift away from `nook.`'s flat monochrome Zinc aesthetic (zero gradients, zero emojis, consistent Lucide `1.65–1.75px` stroke icons).
- Leaking Blob URLs, audio elements, timers, or firing duplicate auto-submit / duplicate Firestore writes when timers expire or tabs switch.

---

## 2. Approaches Considered

### Layout & Exam Scope
- **Hướng 1 (Selected):** Keep 7 sidebar items; place `Luyện & Thi thử` / `Sổ lỗi sai` / `Tiến bộ` as clean sub-tabs inside `EvalView`; provide 16-Q Diagnostic, 10-Q Weakness Drill, 20-Q Mini Mock (15m), and 40-Q Half Mock (30m, 2×20 batches).
  - *Why chosen:* Preserves minimalist sidebar navigation, keeps all evaluation/mistake/analytics workflows interconnected (1-click jump from weak subtopic or mistake card to 10-Q drill), and fits comfortably within Vercel 60s + Gemini free-tier token limits.
- **Hướng 2 (Rejected):** Add an 8th sidebar item for Mistakes & Analytics.
  - *Trade-off:* Adds navigation clutter and splits tightly coupled analytics → weakness drill transitions across views.

### Multi-Accent Audio Engine
- **Cách A (Selected):** Authenticated Vercel API route `POST /api/toeic/tts` calling `@google/genai` `client.interactions.create` with `gemini-3.8-flash-lite-tts` (`GEMINI_TTS_MODEL` overrideable, default `audio/wav` unary output, verbatim `TextContent` + `speech_metadata` annotations + `generation_config.speech_config` supporting both single-narrator and 2-speaker dialogues), cached in browser memory (`Map<string, string>`), with seamless multi-accent Web Speech fallback (`en-US`, `en-GB`, `en-AU`, `en-CA`).
  - *Why chosen:* Aligns with the repo's Interactions API + Gemini 3.8+ standard (avoiding deprecated `gemini-2.5-*-tts` shutting down Dec 18, 2026), reuses existing `GEMINI_API_KEY` on Vercel with zero new secrets, avoids 50-second Render Free cold starts, and degrades gracefully under free-tier RPM limits.
- **Cách B (Rejected):** Python `edge-tts` endpoint on Render Free (`services/converter`).
  - *Trade-off:* 30–50s sleep cold-start latency, requires modifying/redeploying Render Docker container, and depends on an unofficial third-party WebSocket endpoint prone to datacenter IP blocks.

---

## 3. Data Model & Firestore Security Rules

### 3.1 Domain Types (`apps/web/src/types/domain.ts`)
- Add:
  ```ts
  export type ToeicAccent = "US" | "UK" | "AU" | "CA";
  export type DiagnosticTestSource =
    | "baseline"
    | "generated"
    | "weakness"
    | "mock_mini"
    | "mock_half";
  ```
- Extend `DiagnosticQuestion` (optional, backward-compatible):
  - `accent?: ToeicAccent;`
- Extend `DiagnosticRecord` (optional fields, backward-compatible with v1 docs):
  - `testSource: DiagnosticTestSource;`
  - `timedMode?: boolean;`
  - `durationSeconds?: number | null;`
  - `timeLimitSeconds?: number | null;`
  - `flaggedCount?: number;`
  - `focusSkill?: DiagnosticSkill | null;`
  - `focusSubtopic?: string | null;`
- Add `ToeicMistakeDoc`:
  ```ts
  export type MistakeSource = "diagnostic" | "listening";
  export type MistakeStatus = "learning" | "mastered";

  export interface ToeicMistakeDoc {
    id: string;
    source: MistakeSource;
    skill: DiagnosticSkill;
    subtopic: string;
    prompt: string;
    passage: string | null;
    audioUrl: string | null;
    audioScript: string | null;
    accent: ToeicAccent | null;
    options: [string, string, string, string];
    correctIndex: number;
    lastChosenIndex: number | null;
    explanationVi: string;
    status: MistakeStatus;
    correctStreak: number;
    wrongCount: number;
    nextReviewAt: number;
    lastReviewedAt: number;
    createdAt: number;
    updatedAt: number;
  }
  ```

### 3.2 Firestore Security Rules (`firebase/firestore.rules`)
> **Implementation Mandate:** All changes to `firebase/firestore.rules` MUST be authored by the `firestore-rules-author` specialist subagent.

1. **Extend `isValidToeicDiagnostic(testId)`** (backward-compatible with existing v1 docs):
   - Expand `allowedFields` with optional: `'timedMode'`, `'durationSeconds'`, `'timeLimitSeconds'`, `'flaggedCount'`, `'focusSkill'`, `'focusSubtopic'`.
   - Expand `data.testSource in ['baseline', 'generated', 'weakness', 'mock_mini', 'mock_half']`.
   - Validate optional fields when present:
     - `timedMode`: `bool`
     - `durationSeconds`: `null` or `number` in `0..7200`
     - `timeLimitSeconds`: `null` or `number` in `60..7200`
     - `flaggedCount`: `number` in `0..200`
     - `focusSkill`: `null` or in `['listening', 'grammar', 'vocabulary', 'reading']`
     - `focusSubtopic`: `null` or `string` `<= 160` chars
   - Existing `missedItems` cap of `50` already covers Half Mock (max `40` questions).
2. **Add `isValidToeicMistake(mistakeId)` & `/users/{uid}/toeicMistakes/{mistakeId}`:**
   - Strictly isolated under `isAuthorizedUser(uid)` for `read`, `create`, `update` (`areImmutableFieldsUnchanged(['createdAt'])`), and `delete`.
   - Allowed & required fields: exact 18 fields of `ToeicMistakeDoc` (with `id` optional matching `mistakeId`, `createdAt` immutable on update).
   - Compact rules (avoiding expression limits):
     - `source in ['diagnostic', 'listening']`
     - `skill in ['listening', 'grammar', 'vocabulary', 'reading']`
     - `subtopic`: string `1..160`
     - `prompt`: string `1..1000`
     - `passage`: `null` or string `<= 4000`
     - `audioUrl`: `null` or string `<= 500` starting with `'/audio/'` or `'https://'`
     - `audioScript`: `null` or string `<= 3000`
     - `accent`: `null` or in `['US', 'UK', 'AU', 'CA']`
     - `options`: `list` with `options.size() == 4`
     - `correctIndex`: number `0..3`
     - `lastChosenIndex`: `null` or number `0..3`
     - `explanationVi`: string `1..1500`
     - `status in ['learning', 'mastered']`
     - `correctStreak`: number `0..1000`
     - `wrongCount`: number `1..1000`
     - `nextReviewAt`, `lastReviewedAt`, `createdAt`, `updatedAt`: numbers `>= 0`
3. **Zero Composite Indexes:**
   - Query `users/{uid}/toeicMistakes` using ONLY `orderBy("updatedAt", "desc")` + `limit(200)` (single-field auto-indexed). Filter due/skill/status and sort review queues in JS.

---

## 4. Feature Designs

### 4.1 Mistake Notebook (SRS) (`src/lib/toeic/mistakes.ts`, `src/components/toeic/mistake-notebook-panel.tsx`)
- **Deterministic ID (`buildMistakeId`):** `mk_${fnv1aHex(source + '|' + questionId + '|' + normalizedPrompt.slice(0, 120))}` so missing the same baseline or drill question again updates the existing record (`wrongCount + 1`, `correctStreak = 0`, `status = "learning"`, `nextReviewAt = now + 10m`, `lastChosenIndex = chosen`) instead of duplicating cards.
- **Auto-Capture:**
  - `EvalView` submit: builds `ToeicMistakeDoc` entries for every missed item (`chosen !== correctIndex`) and upserts them via Firestore `writeBatch` (capped at 40 docs/test, well below Firestore's 500-write batch limit; merges with existing loaded mistakes to preserve `createdAt` and increment `wrongCount`). Runs non-blockingly right after primary `DiagnosticRecord` save succeeds.
  - `ListeningView` Mode A completion: builds `ToeicMistakeDoc` entries for every missed drill question (attaching `audioUrl: drill.audioUrl`, `audioScript` from `drill.transcript`, `subtopic: "Part " + drill.part + " — " + drill.title`) and upserts them cleanly via Firestore `writeBatch` (or Demo Mode local callback/store).
  - **Cross-View Demo Mode / Live Sharing:** In authenticated mode, both `EvalView` and `ListeningView` read/write `users/{uid}/toeicMistakes`. In Demo Mode, share a lightweight in-memory session callback or seeded demo mistakes in `HomePage` / `EvalView` so Demo Mode users can immediately preview the Mistake Notebook and see mistakes added from `ListeningView`!
- **SRS Review Engine (`scheduleMistakeReview`):**
  - Rating `"again"` (chose wrong answer on retry, or clicked "Ôn lại sớm"): `status = "learning"`, `correctStreak = 0`, `wrongCount + 1`, `nextReviewAt = now + 10 minutes`.
  - Rating `"good"` (chose correct answer on retry):
    - `nextStreak = prev.correctStreak + 1`
    - `nextStreak === 1` → `status = "learning"`, `nextReviewAt = now + 1 day`
    - `nextStreak === 2` → `status = "learning"`, `nextReviewAt = now + 3 days`
    - `nextStreak >= 3` → `status = "mastered"`, `nextReviewAt = now + (prev.status === "mastered" ? 14 days : 7 days)`
- **Review & Browse UI (`MistakeNotebookPanel`):**
  - Top summary pills: `Cần ôn hôm nay`, `Đang ôn`, `Đã vững`, plus **"Bắt đầu ôn (X câu đến hạn)"** button.
  - Filter row: skill (`Tất cả`, `Nghe hiểu`, `Ngữ pháp`, `Từ vựng`, `Đọc hiểu`) + status (`Tất cả`, `Đến hạn`, `Đã vững`).
  - Interactive Review Mode: displays question prompt, optional passage, audio player (for listening mistakes: plays `audioUrl` if static, or calls multi-accent TTS helper if `audioScript` only), 4 options A–D; upon answering, immediately grades, reveals Vietnamese explanation & previous wrong choice, updates SRS in Firestore, and advances with **Câu tiếp theo**.
  - Browse List: expandable cards with correct answer, explanation, wrong-count badge (`Sai X lần`), next review time, **Luyện 10 câu chủ điểm này** button, and **Xóa** button.

### 4.2 Progress Analytics (`src/lib/toeic/analytics.ts`, `src/components/toeic/progress-charts-panel.tsx`)
- **Single-Skill (`weakness`) Isolation Ruling *(Builder-check call)*:**
  - `weakness_10` tests only 1 skill (leaving the other 3 skills `0/0`), so including it in `0..990` full-TOEIC band trajectories or the `AppShell` sidebar score badge would distort band estimates and falsely flag untested skills at `0%`.
  - Therefore:
    1. **4-skill band metrics** (`Score Trend` SVG chart, `latestScore`, `bestScore`, `scoreDelta`, `gapToTarget`, and `EvalView` → `onLatestScoreChange` sidebar badge) filter strictly to 4-skill records (`testSource` in `["baseline", "generated", "mock_mini", "mock_half"]`).
    2. **Per-skill accuracy bars** aggregate for each skill ONLY records where `skillScores[skill].total > 0` (so `weakness` drills contribute to the skill they actually tested without polluting the other 3 skills; "gần nhất" per skill picks the latest record with `total > 0` for that skill).
    3. **Weak subtopics & Total attempts** include ALL records (`weakness` included) plus `toeicMistakes`.
    4. `buildFallbackReport` and `findStrongestAndWeakest` filter to skills with `total > 0` so single-skill `weakness` summaries never mislabel untouched skills as weaknesses.
    5. History cards for `testSource === "weakness"` highlight `{totalCorrect}/{totalQuestions} câu · {focusSkill}` rather than a `0..990` full-exam band.
- **Pure Aggregation (`buildToeicAnalytics(records, mistakes, targetScore)`):**
  - Chronological score points from 4-skill records (`createdAt` asc, up to last 20 attempts): `{ id, dateLabel, fullDateLabel, estimatedScore, totalCorrect, totalQuestions, testSource, sourceLabelVi }`.
  - Per-skill aggregate accuracy across all records with `total > 0` vs latest record with `total > 0` (`listening`, `grammar`, `vocabulary`, `reading`).
  - Top weak subtopics (ranked by combined miss count from `mistakes` + `records.missedItems`, deduplicated by normalized `skill + subtopic`, top 6 returned with `{ skill, subtopic, missCount }`).
  - Summary KPIs: `latestScore`, `bestScore`, `scoreDelta` (latest minus previous 4-skill score), `totalAttempts` (all records) + `bandAttempts` (4-skill count), `gapToTarget`.
- **Zero-Dependency Monochrome SVG UI (`ProgressChartsPanel`):**
  - Clean empty state when `records.length === 0` with CTA to start first test.
  - **KPI row (4 cards):** Điểm gần nhất, Điểm cao nhất, Tổng lượt làm bài, Khoảng cách mục tiêu.
  - **Score Trend SVG Line Chart:** `viewBox="0 0 640 220"`, Y-axis `0..990` gridlines (`300 / 600 / 900`), dashed target-score line with label, crisp polyline + interactive clickable/hoverable dots showing date, test mode, and score. Handles single-point history gracefully (centered dot + callout).
  - **4-Skill Accuracy Bars:** horizontal comparison bars (total average % + latest test % badge) for all 4 skills.
  - **Top Weak Subtopics Card:** lists up to 6 weak subtopics with miss counts and a direct **"Luyện 10 câu"** button firing `onStartWeaknessDrill(skill, subtopic)`.

### 4.3 Weakness 10-Q Drill & Timed Mock Tests (`lib/toeic/gemini.ts`, `lib/toeic/exam-timer.ts`, `components/toeic/exam-navigator.tsx`, `eval-view.tsx`)
- **Extended `POST /api/toeic/generate-test` (`export const maxDuration = 60;`):**
  - Request schema (`zod`):
    ```ts
    {
      targetScore: number (450..990),
      mode?: "diagnostic_16" | "weakness_10" | "mock_batch_20" (default "diagnostic_16"),
      focusSkill?: "listening" | "grammar" | "vocabulary" | "reading",
      focusSubtopic?: string (max 160),
      batchIndex?: 1 | 2
    }
    ```
    - Requires `focusSkill` when `mode === "weakness_10"` (`400` Vietnamese validation error otherwise).
  - Also export `export const maxDuration = 60;` on `/api/toeic/analyze/route.ts` for reliability.
  - Server prompt & validation (`parseGeneratedTestJson(rawText, mode, expectedFocusSkill?)`):
    - `"diagnostic_16"`: 16 questions (4 per skill), backward-compatible with v1 tests!
    - `"weakness_10"`: 10 questions, all with `skill === focusSkill`, unique IDs, 4 distinct options, Vietnamese explanations, `audioScript` (+ `accent` cycling `US/UK/AU/CA`) for `listening`, `passage` for `reading`.
    - `"mock_batch_20"`: 20 questions (5 per skill), unique IDs prefixed cleanly by batch (`b1-`/`b2-` or unique per batch), `audioScript` + `accent` (`US/UK/AU/CA`) for all 5 listening questions, `passage` for all 5 reading questions.
  - **Half Mock (40 questions / 30 min) Client Orchestration:**
    - Calls `POST /api/toeic/generate-test` twice sequentially (`batchIndex: 1`, then `batchIndex: 2`) using an `AbortController` with live status (`Đang tạo phần 1/2 (0 → 20 câu)...` → `Đang tạo phần 2/2 (20 → 40 câu)...`) and a **Hủy** button.
    - Deduplicates IDs safely if model repeats any ID across batches (prefixing `p1_` / `p2_`).
    - If Batch 2 fails (`429`/network), does NOT discard Batch 1: displays a clear Vietnamese notice offering **"Bắt đầu Mini Mock 20 câu ngay"** with the 20 already-generated questions!
- **Exam Timer (`src/lib/toeic/exam-timer.ts`):**
  - Presets: `diagnostic_16` (untimed by default, optional `720s` toggle), `weakness_10` (`480s` = 8m), `mock_mini` (`900s` = 15m), `mock_half` (`1800s` = 30m).
  - Pure drift-resistant helpers: `computeExamRemainingSeconds(targetEndAtMs, nowMs)`, `formatExamClockMMSS(totalSeconds)`, `getExamUrgencyLevel(remainingSeconds)` (`"normal" | "warning" | "critical"` for `<= 120s` / `<= 30s`).
  - **Single-fire auto-submit:** guarded by `autoSubmitHandledRef` per exam session so multiple interval ticks past `0` NEVER submit twice; resets cleanly on new test or retake.
- **Question Navigator & Flagging (`src/components/toeic/exam-navigator.tsx`):**
  - Displays grid of question numbers `1..N` with distinct accessible states (`aria-label` noting answered & flagged status), filter pills (`Tất cả`, `Chưa làm`, `Đã đánh dấu`), and jump-to-question click handler.
  - Each question card has a **"Đánh dấu phân vân"** toggle button (`Flag` icon).
  - Manual **Nộp bài** when `unansweredCount > 0 || flaggedCount > 0` opens a lightweight inline confirmation banner (`"Còn X câu chưa chọn · Y câu đánh dấu phân vân"`) with two buttons: **"Rà lại câu đánh dấu / chưa làm"** and **"Nộp bài ngay"**.
  - On submit: skips Gemini 4-week full coaching call for `weakness_10`? Wait — **important call:**
    - For `diagnostic_16`, `mock_mini`, and `mock_half`: saves `DiagnosticRecord` first (exact v1 resilience invariant!) and triggers `/api/toeic/analyze` (with deterministic fallback on 429).
    - For `weakness_10`: grades deterministically, saves `DiagnosticRecord` with `testSource: "weakness"`, `aiStatus: "ready"` (using deterministic focused summary `buildFallbackReport` tailored to single-skill drill so 10-Q drills are instant and save Gemini quota!), AND upserts missed items to Sổ lỗi sai! (User still has a **Phân tích chuyên sâu** button if they want to request Gemini coaching on demand.)

### 4.4 Multi-Accent Neural Audio (`US / UK / AU / CA`) (`src/lib/toeic/tts-server.ts`, `src/app/api/toeic/tts/route.ts`, `src/lib/toeic/tts-client.ts`)
- **Server Route (`POST /api/toeic/tts`, `runtime = "nodejs"`, `maxDuration = 60`):**
  - Auth: `verifyAllowedRequest(req)` (`401` / `403` on failure).
  - Body validation (`zod`):
    - `text`: trimmed string `2..1500` chars
    - `accent`: `"US" | "UK" | "AU" | "CA"` (default `"US"`)
  - Model resolution *(Builder-check call aligned with repo Interactions API + Gemini 3.8 TTS policy)*:
    - `process.env.GEMINI_TTS_MODEL?.trim() || "gemini-3.8-flash-lite-tts"` (drop-in switchable to `"gemini-3.8-flash-tts"` via env var; NEVER uses deprecated `gemini-2.5-*-tts`).
  - **Verbatim Transcript + `speech_metadata` + Multi-Speaker Dialogue Parsing (`parseScriptToSpeechTurns`):**
    - Because Gemini 3.8 TTS treats `TextContent.text` strictly as a verbatim spoken transcript, prompt instructions and speaker labels MUST NOT appear inside `text`!
    - `parseScriptToSpeechTurns(script, accent)` parses lines matching `/^([A-Za-z][A-Za-z0-9 ._-]{0,24}):\s*(.+)$/` (e.g., `"Sophie: ...\nDaniel: ..."` or `"Woman: ...\nMan: ..."`):
      - If 2+ labeled turns are found (Part 3 dialogues): maps unique speakers (capped at 2 distinct voice slots, cycling if >2) to `Speaker1` / `Speaker2` with complementary prebuilt voices (e.g., `Kore` + `Puck` for `US`, `Aoede` + `Fenrir` for `UK`, `Zephyr` + `Orus` for `AU`, `Leda` + `Charon` for `CA`), strips the `"Name:"` prefix from `text`, and attaches `annotations: [{ type: "speech_metadata", speaker: slotId, style: accentStyle }]` on EVERY turn.
      - If single-narrator script (Part 2 / Part 4): emits 1 `TextContent` block with `text` verbatim and `annotations: [{ type: "speech_metadata", speaker: "Narrator", style: accentStyle }]`.
  - **Accent & Language Configuration (`generation_config.speech_config`):**
    - `US` (Mỹ): `language: "en-US"`, primary voice `"Kore"`, secondary `"Puck"`, style `"Clear General American English accent, steady TOEIC listening exam pace"`
    - `UK` (Anh): `language: "en-GB"`, primary voice `"Fenrir"`, secondary `"Aoede"`, style `"Clear Standard British English (RP) accent, steady TOEIC listening exam pace"`
    - `AU` (Úc): `language: "en-AU"`, primary voice `"Aoede"`, secondary `"Orus"`, style `"Clear natural Australian English accent, steady TOEIC listening exam pace"`
    - `CA` (Canada): `language: "en-CA"`, primary voice `"Charon"`, secondary `"Leda"`, style `"Clear natural Canadian English accent, steady TOEIC listening exam pace"`
  - Calls `client.interactions.create({ model, store: false, input: textBlocks, response_format: { type: "audio", mime_type: "audio/wav" }, generation_config: { speech_config: { speakers } } })`.
  - Extracts audio from `interaction.output_audio` (fallback scan over `interaction.steps` `model_output` items where `item.type === "audio"` and `item.data` is present):
    - If `mime_type` is `audio/wav`, `audio/mpeg`, `audio/mp3`, or `audio/ogg`: returns decoded binary directly with that `Content-Type`.
    - If `mime_type` is headerless PCM (`audio/l16` or `audio/pcm`): parses `rate=(\d+)` (default `24000`) and wraps with `wrapPcm16MonoToWav(pcmBuffer, sampleRate)` returning `Content-Type: audio/wav`.
  - Always sets `Cache-Control: no-store` and `X-Toeic-Accent: <accent>`.
  - Maps `429` / quota / upstream errors to natural Vietnamese JSON errors (`429` / `503`) with zero tech jargon.
- **Client Audio Manager (`src/lib/toeic/tts-client.ts`):**
  - `ACCENT_LABELS_VI`: `{ US: "Anh – Mỹ (US)", UK: "Anh – Anh (UK)", AU: "Anh – Úc (AU)", CA: "Anh – Canada (CA)" }`, BCP-47 fallback codes `{ US: "en-US", UK: "en-GB", AU: "en-AU", CA: "en-CA" }`.
  - `createToeicAudioCache()` (in-memory `Map<string, string>` of `Blob` URLs with `.get`, `.set`, `.revokeAll()`).
  - `synthesizeOrFallbackSpeech({ text, accent, isDemoMode, getIdToken, cache, signal })`:
    - Checks memory cache first (`${accent}:${text}`) → returns `{ mode: "audio_url", url, fromCache: true }`.
    - In Demo Mode or missing `getIdToken` → returns `{ mode: "web_speech", lang }` immediately.
    - Calls `POST /api/toeic/tts` with `Authorization: Bearer <token>` and `signal`:
      - On `200` with `audio/*` blob → stores `URL.createObjectURL(blob)` in cache, returns `{ mode: "audio_url", url, fromCache: false }`.
      - On `AbortError` → rethrows/returns `{ mode: "aborted" }` cleanly without triggering Web Speech.
      - On `429` / `5xx` / network failure → gracefully returns `{ mode: "web_speech", lang, fallbackReasonVi: "Đang dùng giọng trình duyệt dự phòng" }` so the user is NEVER blocked mid-exam!
  - Listening question cards in `EvalView` (for generated / weakness / mock tests) and `MistakeNotebookPanel` display an accent selector (`US / UK / AU / CA`, defaulting to question's assigned `accent` or rotating `US → UK → AU → CA` across listening questions!) and play through an `<audio>` element with speed control (`0.8x / 1.0x / 1.2x`), loading spinner while synthesizing, and strict audio pause + `cache.revokeAll()` on unmount/test reset!

### 4.5 Word-Level Dictation Diff (`src/lib/toeic/dictation.ts` + `ListeningView`)
- **Pure LCS Word Diff Engine (`src/lib/toeic/dictation.ts`):**
  - `normalizeDictationToken(raw: string): string`: lowercases, converts curly apostrophes (`’` → `'`), strips leading/trailing punctuation (`.,!?;:"()[]`), keeps internal contractions (`don't`, `o'clock`) and hyphenated words cleanly.
  - `tokenizeDictation(text: string): Array<{ display: string; norm: string }>`: splits on whitespace, skips pure-punctuation tokens.
  - `gradeDictation(referenceText: string, userText: string): DictationGradeResult`:
    - Computes exact LCS dynamic-programming alignment (bounded safely up to `600` tokens per side to prevent O(N²) lag on huge pasted transcripts — trims gracefully beyond 600 tokens with a `truncated: true` notice).
    - Pairs adjacent `delete` (from reference) + `insert` (from user) runs into `"wrong"` tokens (`{ status: "wrong", expected, actual }`), remaining deletes into `"missing"` (`{ status: "missing", expected }`), remaining inserts into `"extra"` (`{ status: "extra", actual }`), and matches into `"correct"` (`{ status: "correct", expected, actual }`).
    - Returns `{ tokens, accuracyPercent, totalExpected, correctCount, wrongCount, missingCount, extraCount, missedWords, truncated }`.
- **UI in `ListeningView`:**
  - **Mode A (Bài nghe chuẩn):** Adds collapsible **"Chép chính tả & chấm từng từ"** card right under the audio player. Uses the drill's joined `transcript` lines (stripping speaker prefixes like `"Speaker A:"`) as hidden reference text (never revealing transcript before user clicks **Chấm chính tả** or toggles **Xem transcript**!). Shows inline color-coded token view (emerald = đúng, red strikethrough + expected = sai, amber underline = thiếu, zinc muted strikethrough = dư), accuracy badge (`Đúng X/Y từ · Z%`), and missed-words pill strip.
  - **Mode B (MP3 Lab):** Adds an optional collapsible **"Chấm chính tả với bản chép mẫu"** textarea where the user can paste reference English text, click **Chấm chính tả**, inspect the exact word-level diff, and optionally append `"Kết quả chép chính tả: X% (thiếu: ...)"` to their saved session notes.

### 4.6 CSV & Anki Vocab Import / Export (`src/lib/toeic/vocab-io.ts` + `VocabView`)
- **Pure Parser & Serializer (`src/lib/toeic/vocab-io.ts`):**
  - `MAX_VOCAB_IMPORT_ROWS = 200;`
  - `MAX_VOCAB_IMPORT_BYTES = 1_048_576;` (1 MB)
  - `parseVocabImportText(rawText: string, options: { defaultTier: VocabTier; existingCustomWords: Iterable<string>; existingStarterWords?: Iterable<string>; skipStarterDuplicates?: boolean }): VocabImportPreview`:
    - Strips UTF-8 BOM (`\uFEFF`), ignores blank lines and Anki metadata comments (`#separator:`, `#html:`, `#notetype:`, `#deck:`, `#columns:`).
    - Auto-detects delimiter: `\t` (Anki `.tsv`/`.txt`) vs `,` (RFC 4180 CSV with full `"quoted, ""escaped"" field"` support!).
    - Strips basic HTML markup (`<br>`, `<b>`, `</b>`, `<i>`, `</i>`, `<div>`, etc.) cleanly and unescapes `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&#39;`.
    - Detects optional header row (matching aliases: `word`/`front`/`term`/`từ`, `meaning`/`meaningvi`/`back`/`definition`/`nghĩa`, `ipa`/`pronunciation`/`phiên âm`, `pos`/`part of speech`/`từ loại`, `tier`/`level`/`mốc`, `topic`/`chủ đề`, `exampleen`/`example`/`ví dụ`, `examplevi`/`dịch ví dụ`). If no header row, assumes column order `[word, meaningVi, ipa?, pos?, tier?, topic?, exampleEn?, exampleVi?]`.
    - Validates every row against Firestore `isValidCustomVocab` limits (trimming/clamping optional fields, rejecting rows missing `word` or `meaningVi`), deduplicates against `existingCustomWords` (`Từ của tôi` ONLY by default — preserving personal deck freedom per `VocabView`'s custom-homonym contract!) and within the uploaded file (case-insensitive trimmed `word`), AND reports `starterOverlapCount` (`existingStarterWords`) with an optional toggle **`skipStarterDuplicates` (default `false`)** so users re-importing an `"Tất cả từ"` export can skip the 120 built-in words in 1 click! Caps accepted rows at `200`.
    - Returns `{ validItems, duplicateCount, starterOverlapCount, invalidCount, cappedCount, formatDetected: "csv" | "anki_tsv", errors: string[] }`.
  - `exportVocabToCsv(words: VocabWord[]): string`:
    - Prepends UTF-8 BOM (`\uFEFF`), headers `word,meaningVi,ipa,pos,tier,topic,exampleEn,exampleVi`, neutralizes spreadsheet formula injection (`^[=+\-@\t\r]` prefixed with `'`), and RFC 4180 quotes fields cleanly.
  - `exportVocabToAnkiTsv(words: VocabWord[]): string`:
    - Emits `#separator:tab\n#html:false\n` followed by 3 tab-separated columns (`Front`, `Back`, `Tags`) with tabs/newlines collapsed to spaces so Anki Desktop/AnkiDroid imports cleanly in 1 step!
- **UI in `VocabView` (`Nhập / Xuất` modal):**
  - Button **"Nhập / Xuất"** alongside `"+ Thêm từ"` in the top toolbar.
  - Modal has two tabs:
    - **Nhập danh sách:** file upload (`.csv`, `.tsv`, `.txt`, `<= 1 MB`) OR paste text area + default tier picker (`450 / 600 / 750 / 900+`) + live preview counts (`Hợp lệ`, `Trùng lặp`, `Không hợp lệ`) + preview of first 6 rows + **Nhập X từ vào Từ của tôi** button (chunked Firestore `writeBatch` of `<= 100` docs per commit; local state in Demo Mode!).
    - **Xuất danh sách:** scope selector (`Từ của tôi`, `Mốc đang xem`, `Tất cả từ`) + **Tải CSV (Excel)** and **Tải Anki (.txt)** with safe Blob URL download & `URL.revokeObjectURL` cleanup!

---

## 5. Architecture & File Layout

| Area | New / Modified Files | Responsibility |
|---|---|---|
| Domain & Security | `apps/web/src/types/domain.ts`, `firebase/firestore.rules` | `ToeicAccent`, `DiagnosticTestSource`, `ToeicMistakeDoc`, extended `DiagnosticRecord`, strict Firestore rules |
| Mistake SRS & Analytics | `apps/web/src/lib/toeic/mistakes.ts`, `analytics.ts`, `exam-timer.ts` (+ `.test.ts`) | Deterministic mistake IDs, SRS scheduling, score/skill/subtopic analytics, drift-resistant exam timer |
| Dictation & Vocab IO | `apps/web/src/lib/toeic/dictation.ts`, `vocab-io.ts` (+ `.test.ts`) | LCS word-level diff, CSV/Anki parser & safe exporter |
| Server AI & Multi-Accent TTS | `apps/web/src/lib/toeic/gemini.ts`, `tts-server.ts`, `tts-client.ts`, `app/api/toeic/generate-test/route.ts`, `analyze/route.ts`, `tts/route.ts` (+ `.test.ts`) | `weakness_10` & `mock_batch_20` generation, `maxDuration = 60`, Gemini 3.8 Interactions TTS (`audio/wav`, multi-speaker + PCM fallback), client cache & Web Speech fallback |
| TOEIC UI Components | `components/toeic/mistake-notebook-panel.tsx`, `progress-charts-panel.tsx`, `exam-navigator.tsx`, `eval-view.tsx`, `listening-view.tsx`, `vocab-view.tsx`, `app/page.tsx` (+ `.test.tsx`) | Integrated Mistake Notebook, SVG charts, timed mock + flagging + multi-accent playback, dictation grader, CSV/Anki modal |

---

## 6. Testing, Verification & Release Plan
- Strict TDD for all new pure logic modules (`mistakes`, `analytics`, `exam-timer`, `dictation`, `vocab-io`, `tts-server`, `tts-client`, extended `gemini`), API routes, and UI components.
- Regression safety: ALL existing 247 Vitest tests must remain green alongside new TOEIC v2 suites.
- Mandatory verification before live release:
  1. `npm run lint`, `npx tsc --noEmit`, `npx vitest run`, `npm run build`
  2. Deploy updated `firebase/firestore.rules` via `firebase-admin/security-rules` + live positive & negative client probes covering v1 `toeicDiagnostics`, v2 `weakness`/`mock_mini`/`mock_half` records, and `toeicMistakes` create/query/update/delete + cross-UID & invalid-schema rejections!
  3. Merge `feat/toeic-v2` into `main`, push to GitHub, wait for Vercel `READY`, and run live authenticated E2E probes on `https://nook-desk.vercel.app/api/toeic/tts` (verifying `401` unauth + `200 audio/wav` for `US`/`UK` accents!) and `/api/toeic/generate-test` (`weakness_10`), plus zero Vercel runtime errors!

---

## 7. Left to the Builder
- Exact SVG spacing, hover/focus tooltip positioning, and responsive breakpoints within `nook.`'s flat monochrome Zinc design tokens (`var(--surface)`, `var(--surface-2)`, `var(--border)`, `var(--text)`, `var(--text-muted)`, `var(--accent)`, `var(--status-*)`).
- Exact file chunking of helper sub-components if `eval-view.tsx` or `vocab-view.tsx` benefit from extracting clean sub-panels (e.g., `vocab-io-modal.tsx`).
- Exact copy refinements provided all visible Vietnamese strings stay natural and completely free of banned technical jargon.
