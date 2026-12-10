# nook. — Batch A: Defense & Interview Studio + Academic Document Assistant Design Spec

**Date:** 2026-12-10  
**Scope:** Two high-impact personal upgrades on `nook.` for capstone defense, HK2 preparation, internship interviews, and academic report writing:
1. **Defense & Interview Practice Studio** (integrated cleanly inside `Webcam` view via 2 tabs: `Camera & Thuyết trình` with Teleprompter + Presentation Timer + Note script import + Viewfinder overlay, and `Ôn Phản biện & Phỏng vấn` with SRS flashcards persisted in `users/{uid}/interviewCards`).
2. **Academic Document Assistant** (integrated cleanly as Tab 7 `Trợ lý tài liệu` inside `ConverterView` with instant local PDF/DOCX/TXT/MD text extraction, 1-tap OCR → Summarize handoff, structured summarization saving directly into Notes & Custom Vocab, and academic/email style polishing in Vietnamese & English).

**Stack Cost Constraint:** Strictly \$0/month (reuses existing Firebase Spark Firestore, existing Vercel serverless route + `@google/genai` `gemini-3.5-flash-lite`, existing `pdfjs-dist` & `jszip` — **zero new runtime dependencies**).

---

## 1. Goals, Non-Goals & Anti-Goals

### Goals
1. **Teleprompter & Presentation Timer (`WebcamView` Tab 1):**
   - Load any existing note from `users/{uid}/notes` (or demo notes in Demo Mode) into the teleprompter script in 1 click, or type/paste directly.
   - Smooth auto-scroll (`Play`/`Pause`, `Về đầu`, adjustable speed `12–120 px/s`, font sizes `Nhỏ / Vừa / Lớn`, optional horizontal mirror flip, and toggle between **Khung riêng** side/below panel and **Phủ trên camera** subtle dark monochrome top overlay right below the camera lens).
   - Drift-resistant presentation countdown timer (`3p / 5p / 7p / 10p / 15p`) with amber `< 60s` warning and completion cue while recording `.webm`.
2. **Defense & Interview SRS Flashcards (`WebcamView` Tab 2 + `users/{uid}/interviewCards`):**
   - Built-in 20-card starter deck across 5 categories (`Bảo vệ đồ án`, `Kiến trúc & API`, `Cơ sở dữ liệu`, `Web & Git`, `Phỏng vấn EN`).
   - Full SRS scheduling (`Chưa thuộc` → 10p, `Nhớ sơ` → 1d/3d, `Trả lời tự tin` → 7d/14d) with live Firestore persistence under `users/{uid}/interviewCards/{cardId}` (strictly isolated by `isAuthorizedUser(uid)`, zero composite indexes) and full Demo Mode support.
   - Create, edit, and delete custom capstone/interview Q&A cards via a mobile-friendly bottom-sheet/dialog.
3. **Academic Document Summarizer & Style Polisher (`ConverterView` Tab 7 `Trợ lý tài liệu` + `POST /api/converter/assist`):**
   - Extract text 100% locally in browser from `.pdf` (`pdfjs-dist`), `.docx` (`jszip` parsing `word/document.xml`), `.txt`, `.md` (capped at `24,000` chars), plus direct paste AND 1-tap **"Đưa sang Tóm tắt"** button on Tab 6 OCR output.
   - `mode: "summarize"`: returns concise title, executive overview, 3–8 key points, 0–8 actionable checklist items (`- [ ]`), and 0–10 technical/English glossary terms (`term` + `meaningVi`).
   - 1-click **"Lưu vào Ghi chú"** (via `saveNoteWithCalendarBatch`) and 1-click **"Lưu thuật ngữ vào Từ vựng"** (chunked `writeBatch` to `users/{uid}/customVocab` matching `isValidCustomVocab`).
   - `mode: "polish"`: 4 style presets (`Báo cáo học thuật (Việt)`, `Email công việc / GVHD (Việt)`, `Báo cáo học thuật (Anh)`, `Email chuyên nghiệp (Anh)`), returning revised text, overall feedback, and item-by-item before/after/reason diffs.

### Non-Goals
- No new top-level navigation views in `AppShell` (keeps the 7 desktop sidebar links and 5 mobile bottom nav tabs clean and uncrowded; `page.test.tsx` queries remain 100% intact).
- No server-side file storage or Render dependency for `.docx`/`.pdf` text extraction (all local in browser).
- No Batch B features yet (Kanban HK2 Project workspace, Bookmarks, GitHub PR tracker).

### Anti-Goals
- Never break any existing 392 unit/component tests or existing desktop/mobile UX.
- Never show gradients, emojis, or technical jargon (`Gemini`, `Firestore`, `Firebase`, `API`, `SDK`, `Render`, `Vercel`, `JSON`, `Zod`) in visible Vietnamese UI text.
- Never allow unauthenticated/non-allowlisted requests to call `/api/converter/assist`.
- Never write `firebase/firestore.rules` directly in the main agent — delegate strictly to `firestore-rules-author`.

---

## 2. Approaches Considered

1. **Approach A — Integrate Cleanly Inside `WebcamView` (2 Tabs) & `ConverterView` (Tab 7) (Selected):**
   - Zero navigation bloat on mobile bottom bar & desktop sidebar; keeps practice tools right beside camera recording and document assistant right beside OCR/PDF tools; modular sub-components (`teleprompter-panel.tsx`, `interview-prep-panel.tsx`, `doc-assistant-panel.tsx`) prevent file sprawl.
2. **Approach B — Add 2 New Top-Level Sidebar Views (Rejected):**
   - Crowds sidebar to 9 items and breaks the clean 4-Work / 3-TOEIC balance and mobile "Thêm" sheet ergonomics.

---

## 3. Global Constraints
- Flat monochrome Zinc aesthetic (`--bg`, `--surface`, `--surface-muted`, `--border`, `--text`, `--accent`, status tokens only); **zero gradients**, **zero emojis**, Lucide icons `strokeWidth={1.65}`–`1.75`.
- Natural Vietnamese user-facing copy free of internal technical jargon (`Gemini`, `Firestore`, `Firebase`, `API`, `SDK`, `Vercel`, `Render`, `JSON`, `Zod`).
- Zero new runtime npm dependencies in `apps/web/package.json`.
- Zero new Firestore composite indexes (`users/{uid}/interviewCards` fetched via collection subscription + client-side sorting/filtering).
- All Firestore security rule changes authored by mandatory `firestore-rules-author` subagent and verified live via positive + negative client probes.
- Mobile-first ergonomics (`min-h-10`/`h-10 sm:h-9`, `.no-scrollbar` horizontal pill rails, bottom-sheet modals with `pb-safe sm:pb-0`).
- Local repo strictly under `D:\AppCaNhan`.
