# nook Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and verify `nook`, a deployed multi-user NoSQL personal workspace and TOEIC study web app on zero-credit-card free tiers (Next.js/Vercel + Firebase Auth & Firestore + Python FastAPI Render converter + Gemini TOEIC coaching).

**Architecture:** A monorepo at `D:\AppCaNhan` containing `apps/web` (Next.js App Router, TypeScript, Tailwind CSS, Firebase client/admin SDKs, `@google/genai`, Vitest), `services/converter` (Dockerized Python FastAPI with `pdf2docx`, PyMuPDF, LibreOffice headless, PyJWT, pytest), and `firebase/` (Firestore Security Rules & indexes). Authenticated users access private `/users/{uid}/...` Firestore trees gated by a single-source-of-truth `/allowlist/{emailLower}` collection; browser uploads for PDF â†” Word go directly to Render using 120-second HS256 tokens minted by Vercel so Vercel's 4.5 MB body limit is never hit.

**Tech Stack:** Next.js 15 (App Router, TypeScript), Tailwind CSS v4, Lucide React, Zod, Vitest, Firebase Auth & Firestore (Spark free), `firebase-admin`, `@google/genai >= 3.8.0` (`gemini-4-hydrogen`), `pdf-lib`, `pdfjs-dist`, Python 3.12, FastAPI, `pdf2docx`, PyMuPDF (`pymupdf`), LibreOffice headless, `edge-tts` (build-time audio generation), pytest.

**Spec:** `D:\AppCaNhan\docs\superpowers\specs\2026-12-10-nook-design.md`

## Global Constraints

- **Zero credit card:** All runtime dependencies must run on Vercel Hobby, Firebase Spark, Render Free Docker (512 MB RAM), Gemini API free tier, and Open-Meteo (no Firebase Blaze Functions/Storage, no Google Cloud Billing).
- **Gemini SDK & model floor:** Use `@google/genai >= 3.8.0` with `client.interactions.create({ model: process.env.GEMINI_MODEL || "gemini-4-hydrogen", store: false, ... })`; never use `@google/generative-ai` or deprecated `gemini-2.5-*` / `gemini-2.0-*` / `gemini-1.5-*` models.
- **UI visual & copy discipline:** Flat monochrome Zinc palette (`shadcn/ui` Dashboard + `Origin UI`), **zero gradients**, **zero emojis**, Lucide 1.65â€“1.75px stroke icons, `nook.` typographic wordmark, Antigravity-style interactive cursor particle `<canvas>`, tactile micro-hover interactions, and natural Vietnamese UI labels free of "AI", "Gemini", "Firestore", "Render", "Open-Meteo", or "Python Server" stack jargon.
- **Security rules delegation:** `firebase/firestore.rules` MUST be authored via the `firestore-rules-author` specialist subagent, never hand-written directly by the main agent.
- **Converter limits & hygiene:** Max upload `15 MB` (`15 * 1024 * 1024` bytes), digital-text PDFs only (`SCANNED_PDF_UNSUPPORTED` HTTP 422 for image-only scans), `asyncio.Lock` single-job guard on Render, temp directory deleted in `finally`, Vietnamese fonts bundled in Docker (`fonts-noto`, `fonts-dejavu`, `fonts-liberation`).
- **Allowlist single source of truth:** `/allowlist/{emailLower}` in Firestore + `OWNER_EMAIL` bootstrap enforced identically in Firestore rules and Vercel Firebase Admin verification.
- **Shell environment:** Commands run on Windows PowerShell 5.1 (use `;` instead of `&&`).

## Review Focus

1. **Vietnamese multi-line note parsing vs non-time numbers & unlinked lines (2B):** Notes mixing times with prices/quantities (`"15/12 mua 20 cĂ¡i bĂ¡nh 250k"`, `"25:99 invalid"`, `"9h30 há»p"`, `"mai 8h sĂ¡ng"`) must extract only valid timed entries, never treat prices/counts as times, and must not resurrect lines present in `ignoredLineKeys` on re-save. *(Pinned in Task 4)*
2. **Scanned image-only PDFs & >15 MB uploads (1A):** Uploading a >15 MB file must fail immediately on the client before network transfer, and uploading an image-only PDF to Render must return HTTP `422` (`SCANNED_PDF_UNSUPPORTED`) with clear Vietnamese UI feedback while deleting temp files. *(Pinned in Tasks 7 & 8)*
3. **Allowlist case normalization & auth boundaries (4A):** Mixed-case Google emails (`Minh@Gmail.com`) must match lowercase `/allowlist/minh@gmail.com`; uninvited authenticated users receive `403`, missing/expired tokens receive `401`, and cross-user `/users/{otherUid}` paths are denied. *(Pinned in Tasks 2 & 3)*
4. **Gemini rate limit / malformed JSON during TOEIC test submission:** Deterministic 4-skill grading and Firestore persistence must complete before calling `/api/toeic/analyze`; when Gemini returns `429` or malformed JSON, the user retains their saved score, sees deterministic fallback advice, and can retry analysis. *(Pinned in Task 11)*
5. **Local MP3 Aâ€“B loop bounds & Webcam hardware cleanup:** Invalid loop ranges (`end <= start` or `end > duration`) must be rejected/clamped without freezing playback, and leaving the Webcam view must invoke `track.stop()` on all active `MediaStreamTrack`s immediately. *(Pinned in Tasks 6 & 10)*

---

## File Structure

- `firebase/firestore.rules` â€” Strict per-user isolation + `/allowlist/{emailLower}` + `OWNER_EMAIL` rules.
- `firebase/firestore.indexes.json` â€” Indexes for `/events` (`startAt`), `/vocabProgress` (`nextReviewAt`), `/toeicDiagnostics` (`createdAt`).
- `services/converter/` â€” Independent Render Free Docker microservice (`app/auth.py`, `app/convert.py`, `app/main.py`, `requirements.txt`, `Dockerfile`, `tests/test_converter.py`).
- `scripts/generate-toeic-audio.py` â€” Build-time neural TTS (`edge-tts`) generator writing static US/UK/AU MP3 files into `apps/web/public/audio/`.
- `apps/web/` â€” Next.js App Router frontend + Vercel API routes:
  - `src/types/domain.ts` â€” All shared TypeScript interfaces across features.
  - `src/lib/firebase/{client.ts,admin.ts}` & `src/lib/converter-token.ts` â€” Firebase Web/Admin initialization, allowlist verification, short-lived HS256 token minting.
  - `src/app/api/{converter/token,toeic/analyze,toeic/generate-test}/route.ts` â€” Authenticated server routes.
  - `src/components/ui/particle-canvas.tsx`, `src/components/layout/{theme-provider.tsx,app-shell.tsx}` â€” Monochrome flat UI shell, theme toggle, interactive cursor particle `<canvas>`.
  - `src/components/auth/{auth-provider.tsx,login-screen.tsx,member-dialog.tsx}` â€” Google Sign-In, allowlist gate, Owner member management dialog.
  - `src/lib/notes/{time-parser.ts,sync.ts}`, `src/lib/calendar/reminders.ts`, `src/components/work/notes-calendar-view.tsx` â€” Multi-line timed note sync + calendar + in-tab reminders.
  - `src/lib/weather/open-meteo.ts`, `src/components/work/weather-view.tsx` â€” Open-Meteo client & weather screen.
  - `src/lib/webcam/stream.ts`, `src/components/work/webcam-view.tsx` â€” Flippable webcam controls, snapshot, strict cleanup.
  - `src/lib/converter/{client-pdf.ts,remote-client.ts}`, `src/components/work/converter-view.tsx` â€” Client PDF/image tools + Render remote converter client.
  - `src/data/{toeic-vocab.ts,toeic-listening.ts,toeic-baseline-test.ts}` â€” Original TOEIC content banks.
  - `src/lib/toeic/{srs.ts,ab-loop.ts,scoring.ts,gemini.ts}` â€” Pure SRS, Aâ€“B loop, deterministic grader, `@google/genai` client.
  - `src/components/toeic/{vocab-view.tsx,listening-view.tsx,eval-view.tsx}` â€” TOEIC UI screens.
- `README.md` â€” Complete Vietnamese local dev & free-tier deployment walkthrough.

---

### Task 1: Monorepo Scaffold, Domain Types, Theme & `nook.` Shell with Cursor Particles

**Files:**
- Create: `.gitignore`
- Create: `apps/web/package.json`
- Create: `apps/web/next.config.ts`
- Create: `apps/web/tsconfig.json`
- Create: `apps/web/vitest.config.ts`
- Create: `apps/web/.env.example`
- Create: `apps/web/src/types/domain.ts`
- Create: `apps/web/src/app/globals.css`
- Create: `apps/web/src/app/layout.tsx`
- Create: `apps/web/src/app/page.tsx`
- Create: `apps/web/src/components/ui/particle-canvas.tsx`
- Create: `apps/web/src/components/layout/theme-provider.tsx`
- Create: `apps/web/src/components/layout/app-shell.tsx`
- Test: `apps/web/src/components/ui/particle-physics.test.ts`

**Interfaces:**
- Consumes: none
- Produces:
  - `apps/web/src/types/domain.ts`: `NavViewId`, `UserProfile`, `NoteDoc`, `ParsedScheduleLine`, `CalendarEventDoc`, `AllowlistEntry`, `VocabTier` (`450 | 600 | 750 | 900`), `VocabWord`, `VocabProgress`, `ListeningDrill`, `ListeningSessionDoc`, `DiagnosticSkill` (`"listening" | "grammar" | "vocabulary" | "reading"`), `DiagnosticQuestion`, `DiagnosticReport`, `DiagnosticRecord`.
  - `apps/web/src/components/layout/theme-provider.tsx`: `ThemeProvider`, `useTheme(): { theme: "light" | "dark"; toggleTheme: () => void }`.
  - `apps/web/src/components/ui/particle-canvas.tsx`: `ParticleCanvas({ intensity }: { intensity: "full" | "subtle" })`, pure `stepParticle(particle, cursor, bounds)` exported for unit tests.
  - `apps/web/src/components/layout/app-shell.tsx`: `AppShell({ activeView, onNavigate, sidebarEventCount, weatherTempLabel, userEmail, isOwner, onOpenMembers, onSignOut, children })`.

- [ ] **Step 1: Initialize git repo and scaffold `apps/web` dependencies**

Create `.gitignore` (ignoring `node_modules`, `.next`, `.env*`, `!.env.example`, `__pycache__`, `.venv`, `.pytest_cache`), `apps/web/package.json` (Next.js 15, React 19, TypeScript, Tailwind CSS v4, `lucide-react`, `zod`, `firebase`, `firebase-admin`, `@google/genai` `>=3.8.0`, `jose`, `pdf-lib`, `pdfjs-dist`, `jszip`, devDeps: `vitest`, `@vitejs/plugin-react`, `jsdom`, `@testing-library/react`), `tsconfig.json`, `next.config.ts`, `vitest.config.ts`, and `.env.example` (documenting `NEXT_PUBLIC_FIREBASE_*`, `FIREBASE_SERVICE_ACCOUNT_JSON`, `OWNER_EMAIL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `CONVERTER_BASE_URL`, `CONVERTER_SHARED_SECRET`). Run `git init` at repo root and `npm install` inside `apps/web`.

- [ ] **Step 2: Create `apps/web/src/types/domain.ts` with all shared domain interfaces**

Define exact types listed in `Produces` so all subsequent tasks share identical property names (`ignoredLineKeys: string[]`, `sourceNoteId: string | null`, `sourceLineKey: string | null`, `reminderMinutes: 0 | 5 | 10 | 15 | 30 | null`, `toeicTargetScore: number`, `aiStatus: "pending" | "ready" | "failed"`).

- [ ] **Step 3: Write failing test for particle spring physics**

```ts
// apps/web/src/components/ui/particle-physics.test.ts
import { describe, expect, it } from "vitest";
import { stepParticle } from "./particle-canvas";

describe("stepParticle", () => {
  it("repels particle away from nearby cursor and springs back when cursor leaves", () => {
    const p = { x: 100, y: 100, bx: 100, by: 100, vx: 0, vy: 0, angle: 0, driftAngle: 0, driftSpeed: 0 };
    const pushed = stepParticle(p, { x: 110, y: 100, vx: 0, vy: 0, active: true }, { width: 800, height: 600 });
    expect(pushed.x).toBeLessThan(100);
    const settled = stepParticle(pushed, { x: -9999, y: -9999, vx: 0, vy: 0, active: false }, { width: 800, height: 600 });
    expect(Math.abs(settled.x - settled.bx)).toBeLessThan(Math.abs(pushed.x - pushed.bx) + 5);
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `cd D:\AppCaNhan\apps\web; npx vitest run src/components/ui/particle-physics.test.ts`
Expected: FAIL because `particle-canvas.tsx` does not exist.

- [ ] **Step 5: Implement `globals.css`, `ThemeProvider`, `ParticleCanvas`, `AppShell`, `layout.tsx`, and placeholder `page.tsx`**

Implement flat monochrome Zinc CSS tokens (`[data-theme="light"]` / `[data-theme="dark"]`, zero gradients, zero emojis, micro-hover classes matching `ui-design-v3.html`), `ParticleCanvas` respecting `prefers-reduced-motion`, and `AppShell` with the `nook.` wordmark, `CĂ¡ nhĂ¢n` (`Ghi chĂº & Lá»‹ch`, `Thá»i tiáº¿t`, `Webcam`, `Chuyá»ƒn Ä‘á»•i file`) & `TOEIC` (`ÄĂ¡nh giĂ¡ nÄƒng lá»±c`, `Tá»« vá»±ng`, `Luyá»‡n nghe`) navigation groups, mobile drawer, and slim breadcrumb bar.

- [ ] **Step 6: Run unit test and typecheck**

Run: `cd D:\AppCaNhan\apps\web; npx vitest run src/components/ui/particle-physics.test.ts; npx tsc --noEmit`
Expected: PASS and zero TypeScript errors.

- [ ] **Step 7: Commit**

```powershell
git add .
git commit -m "feat: scaffold nook monorepo, domain types, flat shell and particle canvas"
```

---

### Task 2: Firebase Security Rules, Admin Auth & Allowlist Verification + Converter Token API (4A)

**Files:**
- Create: `firebase/firestore.rules` *(MUST delegate authoring to `firestore-rules-author` subagent)*
- Create: `firebase/firestore.indexes.json`
- Create: `apps/web/src/lib/firebase/client.ts`
- Create: `apps/web/src/lib/firebase/admin.ts`
- Create: `apps/web/src/lib/converter-token.ts`
- Create: `apps/web/src/app/api/converter/token/route.ts`
- Test: `apps/web/src/lib/auth/access-control.test.ts`

**Interfaces:**
- Consumes: `AllowlistEntry` from `src/types/domain.ts`.
- Produces:
  - `apps/web/src/lib/firebase/client.ts`: `getFirebaseAuth()`, `getFirestoreDb()`, `isFirebaseConfigured(): boolean`.
  - `apps/web/src/lib/firebase/admin.ts`: `normalizeEmail(email: string): string`, `isEmailAllowed(email: string, ownerEmail: string, checkAllowlistDoc: (emailLower: string) => Promise<boolean>): Promise<{ allowed: boolean; isOwner: boolean }>`, `verifyAllowedRequest(req: Request): Promise<{ uid: string; email: string; isOwner: boolean }>` (throws `AuthError` with `status: 401 | 403`).
  - `apps/web/src/lib/converter-token.ts`: `mintConverterToken(payload: { uid: string; email: string }, secret: string, ttlSeconds?: number): Promise<string>`, `verifyConverterToken(token: string, secret: string): Promise<{ uid: string; email: string }>`.
  - `POST /api/converter/token`: returns `200 { token: string, expiresIn: 120, converterBaseUrl: string }` or `401`/`403`.

- [ ] **Step 1: Delegate `firebase/firestore.rules` authoring to `firestore-rules-author` subagent**

Invoke `firestore-rules-author` with exact requirements: deny all by default; helper `isOwner()` matching configured owner email (lowercased); helper `isAllowedUser()` checking `request.auth != null && request.auth.token.email_verified == true && (isOwner() || (exists(/databases/$(database)/documents/allowlist/$(request.auth.token.email.lower())) && get(/databases/$(database)/documents/allowlist/$(request.auth.token.email.lower())).data.enabled == true))`; `/allowlist/{emailLower}` readable by signed-in user for their own lowercased email doc (`request.auth.token.email.lower() == emailLower`) or by `isOwner()`, writable ONLY by `isOwner()`; `/users/{uid}` and all subcollections (`notes`, `events`, `vocabProgress`, `customVocab`, `listeningSessions`, `toeicDiagnostics`) readable/writable ONLY when `isAllowedUser() && request.auth.uid == uid`. Also create `firebase/firestore.indexes.json`.

- [ ] **Step 2: Write failing tests for allowlist case-normalization, 401/403 boundaries, and converter HS256 JWT minting**

```ts
// apps/web/src/lib/auth/access-control.test.ts
import { describe, expect, it } from "vitest";
import { isEmailAllowed, normalizeEmail } from "../firebase/admin";
import { mintConverterToken, verifyConverterToken } from "../converter-token";

describe("allowlist & converter token", () => {
  it("matches mixed-case Gmail against lowercase allowlist and owner", async () => {
    expect(normalizeEmail("  Minh@Gmail.COM ")).toBe("minh@gmail.com");
    const ownerRes = await isEmailAllowed("Owner@Gmail.com", "owner@gmail.com", async () => false);
    expect(ownerRes).toEqual({ allowed: true, isOwner: true });

    const memberRes = await isEmailAllowed("Friend@Gmail.COM", "owner@gmail.com", async (e) => e === "friend@gmail.com");
    expect(memberRes).toEqual({ allowed: true, isOwner: false });

    const deniedRes = await isEmailAllowed("stranger@gmail.com", "owner@gmail.com", async () => false);
    expect(deniedRes).toEqual({ allowed: false, isOwner: false });
  });

  it("mints and verifies 120s HS256 converter JWT and rejects tampered secret", async () => {
    const token = await mintConverterToken({ uid: "u1", email: "minh@gmail.com" }, "super-secret-key-32-chars-minimum", 120);
    const verified = await verifyConverterToken(token, "super-secret-key-32-chars-minimum");
    expect(verified).toEqual({ uid: "u1", email: "minh@gmail.com" });
    await expect(verifyConverterToken(token, "wrong-secret-key-32-chars-minimum")).rejects.toThrow();
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd D:\AppCaNhan\apps\web; npx vitest run src/lib/auth/access-control.test.ts`
Expected: FAIL with missing module errors.

- [ ] **Step 4: Implement `client.ts`, `admin.ts`, `converter-token.ts`, and `POST /api/converter/token`**

Use `jose` (`SignJWT` / `jwtVerify` HS256) in `converter-token.ts` so it shares standard HS256 format with Python `PyJWT`. In `admin.ts`, initialize `firebase-admin` lazily from `FIREBASE_SERVICE_ACCOUNT_JSON` (supporting raw JSON or base64-encoded JSON), verify Bearer ID token (`401` if missing/invalid), and check `isEmailAllowed` against Firestore `/allowlist/{emailLower}` (`403` if denied).

- [ ] **Step 5: Run tests and typecheck**

Run: `cd D:\AppCaNhan\apps\web; npx vitest run src/lib/auth/access-control.test.ts; npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 6: Commit**

```powershell
git add firebase apps/web/src/lib/firebase apps/web/src/lib/converter-token.ts apps/web/src/app/api/converter apps/web/src/lib/auth
git commit -m "feat: add Firestore security rules, allowlist verification and converter token route"
```

---

### Task 3: Google Sign-In Flow, Allowlist Gate & Owner Member Management Dialog (4A)

**Files:**
- Create: `apps/web/src/lib/firebase/allowlist-client.ts`
- Create: `apps/web/src/components/auth/auth-provider.tsx`
- Create: `apps/web/src/components/auth/login-screen.tsx`
- Create: `apps/web/src/components/auth/member-dialog.tsx`
- Modify: `apps/web/src/app/page.tsx`
- Test: `apps/web/src/lib/firebase/allowlist-client.test.ts`

**Interfaces:**
- Consumes: `getFirebaseAuth`, `getFirestoreDb`, `isFirebaseConfigured` (Task 2); `ParticleCanvas`, `AppShell` (Task 1).
- Produces:
  - `apps/web/src/components/auth/auth-provider.tsx`: `AuthProvider`, `useAuth(): { status: "loading" | "unconfigured" | "signed_out" | "denied" | "ready"; user: { uid: string; email: string; displayName: string; photoURL: string | null } | null; isOwner: boolean; getIdToken: () => Promise<string>; signInWithGoogle: () => Promise<void>; signOutUser: () => Promise<void> }`.
  - `apps/web/src/lib/firebase/allowlist-client.ts`: `validateEmailInput(raw: string): string | null`, `addAllowedEmail(email: string)`, `removeAllowedEmail(email: string)`, `subscribeAllowlist(cb)`.

- [ ] **Step 1: Write failing test for email validation & normalization in member dialog helper**

```ts
// apps/web/src/lib/firebase/allowlist-client.test.ts
import { describe, expect, it } from "vitest";
import { validateEmailInput } from "./allowlist-client";

describe("validateEmailInput", () => {
  it("normalizes valid emails and rejects malformed values", () => {
    expect(validateEmailInput("  Friend.Toeic@Gmail.COM ")).toBe("friend.toeic@gmail.com");
    expect(validateEmailInput("not-an-email")).toBeNull();
    expect(validateEmailInput("")).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd D:\AppCaNhan\apps\web; npx vitest run src/lib/firebase/allowlist-client.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `allowlist-client.ts`, `auth-provider.tsx`, `login-screen.tsx`, `member-dialog.tsx`, and wire `page.tsx`**

On sign-in, `AuthProvider` ensures `/users/{uid}` profile exists (default `toeicTargetScore: 650`), verifies access via `/allowlist/{emailLower}` (or `NEXT_PUBLIC_OWNER_EMAIL` fallback check + server confirmation), renders `LoginScreen` over `ParticleCanvas(intensity="full")` when signed out or denied (showing clear Vietnamese denied message without developer jargon), and exposes `MemberDialog` only when `isOwner === true`. When Firebase env vars are not yet configured locally, provide a clean Vietnamese setup checklist screen (plus optional local preview banner so the UI can still be inspected safely during dev).

- [ ] **Step 4: Run tests and typecheck**

Run: `cd D:\AppCaNhan\apps\web; npx vitest run; npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/firebase/allowlist-client* apps/web/src/components/auth apps/web/src/app/page.tsx
git commit -m "feat: add Google sign-in, allowlist gate and owner member management dialog"
```

---

### Task 4: Tab 1 â€” Multi-Line Note Time Parser, Batched Note-to-Calendar Sync (2B) & In-Tab Reminders (3A)

**Files:**
- Create: `apps/web/src/lib/notes/time-parser.ts`
- Create: `apps/web/src/lib/notes/sync.ts`
- Create: `apps/web/src/lib/calendar/reminders.ts`
- Create: `apps/web/src/components/work/notes-calendar-view.tsx`
- Modify: `apps/web/src/app/page.tsx`
- Test: `apps/web/src/lib/notes/time-parser.test.ts`
- Test: `apps/web/src/lib/notes/sync.test.ts`
- Test: `apps/web/src/lib/calendar/reminders.test.ts`

**Interfaces:**
- Consumes: `NoteDoc`, `ParsedScheduleLine`, `CalendarEventDoc` (Task 1); `getFirestoreDb` (Task 2); `useAuth` (Task 3).
- Produces:
  - `parseNoteScheduleLines(content: string, referenceDate: Date, ignoredLineKeys?: string[]): ParsedScheduleLine[]`
  - `computeEventSyncOps(noteId: string, parsedLines: ParsedScheduleLine[], existingLinked: CalendarEventDoc[]): { toUpsert: Omit<CalendarEventDoc, "createdAt" | "updatedAt">[]; toDeleteIds: string[] }`
  - `saveNoteWithCalendarBatch(uid: string, note: NoteDoc, existingLinked: CalendarEventDoc[], referenceDate: Date): Promise<void>`
  - `deleteNoteWithCalendarBatch(uid: string, noteId: string, existingLinkedIds: string[]): Promise<void>`
  - `findDueReminders(events: CalendarEventDoc[], now: Date, firedIds: Set<string>): CalendarEventDoc[]`
  - `NotesCalendarView` component.

- [ ] **Step 1: Write failing tests covering multi-line parsing, Review Focus #1 (prices/counts/invalid times/ignoredLineKeys), sync diffing, and in-tab reminders**

```ts
// apps/web/src/lib/notes/time-parser.test.ts
import { describe, expect, it } from "vitest";
import { parseNoteScheduleLines } from "./time-parser";

describe("parseNoteScheduleLines", () => {
  const ref = new Date(2026, 11, 10, 8, 0, 0); // 10/12/2026 08:00 local

  it("extracts multiple timed lines including Vietnamese relative dates and skips non-time numbers", () => {
    const content = [
      "09:00 Há»p chá»‘t tiáº¿n Ä‘á»™ team",
      "14h30 Ná»™p bĂ¡o cĂ¡o tuáº§n",
      "mai 8h sĂ¡ng KhĂ¡m rÄƒng",
      "15/12 19:00 Ä‚n tá»‘i nhĂ³m â€” dá»± kiáº¿n 250k cho 20 ngÆ°á»i",
      "Mua 20 cĂ¡i bĂ¡nh giĂ¡ 250k",
      "25:99 Giá» khĂ´ng há»£p lá»‡"
    ].join("\n");

    const parsed = parseNoteScheduleLines(content, ref, []);
    expect(parsed).toHaveLength(4);
    expect(parsed[0]).toMatchObject({ timeLabel: "09:00", title: "Há»p chá»‘t tiáº¿n Ä‘á»™ team", muted: false });
    expect(parsed[1].startAt.getHours()).toBe(14);
    expect(parsed[1].startAt.getMinutes()).toBe(30);
    expect(parsed[2].startAt.getDate()).toBe(11);
    expect(parsed[2].startAt.getHours()).toBe(8);
    expect(parsed[3].startAt.getDate()).toBe(15);
    expect(parsed[3].startAt.getHours()).toBe(19);
  });

  it("marks lines present in ignoredLineKeys as muted so they do not resurrect on re-save", () => {
    const first = parseNoteScheduleLines("09:00 Há»p team\n14:00 Ná»™p bĂ¡o cĂ¡o", ref, []);
    const second = parseNoteScheduleLines("09:00 Há»p team\n14:00 Ná»™p bĂ¡o cĂ¡o\n19:00 Há»c TOEIC", ref, [first[0].lineKey]);
    expect(second.find((x) => x.lineKey === first[0].lineKey)?.muted).toBe(true);
    expect(second.filter((x) => !x.muted)).toHaveLength(2);
  });
});
```

Also write `sync.test.ts` verifying `computeEventSyncOps` inserts new lines, updates changed times/titles using deterministic `eventId` (`note_${noteId}_${shortHash}`), and deletes removed or muted lines; and `reminders.test.ts` verifying `findDueReminders` triggers once within `[startAt - reminderMinutes, startAt]` and ignores already-fired or `reminderMinutes: null` events.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cd D:\AppCaNhan\apps\web; npx vitest run src/lib/notes src/lib/calendar`
Expected: FAIL.

- [ ] **Step 3: Implement `time-parser.ts`, `sync.ts`, `reminders.ts`, and `notes-calendar-view.tsx`**

Support Vietnamese relative dates (`hĂ´m nay`, `mai` / `ngĂ y mai`, `má»‘t` / `ngĂ y kia`, `dd/mm`, `tomorrow`) and time tokens (`HH:MM`, `HhMM`, `Hh`, `H am/pm`, `Hh sĂ¡ng/chiá»u/tá»‘i`), rejecting hours `> 23`, minutes `> 59`, and numbers suffixed with currency/units (`k`, `Ä‘`, `vnÄ‘`, `cĂ¡i`, `%`). Use Firestore `writeBatch` in `sync.ts` for atomic multi-event projection. Build `NotesCalendarView` with real-time `onSnapshot` subscriptions for notes & events, live extracted rows with 1-click "Bá» khá»i lá»‹ch" (`ignoredLineKeys`), Month/Week/Agenda calendar views, standalone event modal, and 30-second in-tab reminder polling with optional browser `Notification.requestPermission()`.

- [ ] **Step 4: Run tests and typecheck**

Run: `cd D:\AppCaNhan\apps\web; npx vitest run; npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/notes apps/web/src/lib/calendar apps/web/src/components/work/notes-calendar-view.tsx apps/web/src/app/page.tsx
git commit -m "feat: add multi-line timed notes sync to calendar and in-tab reminders"
```

---

### Task 5: Tab 1 â€” Weather Module (Open-Meteo + Saved City)

**Files:**
- Create: `apps/web/src/lib/weather/open-meteo.ts`
- Create: `apps/web/src/components/work/weather-view.tsx`
- Modify: `apps/web/src/app/page.tsx`
- Test: `apps/web/src/lib/weather/open-meteo.test.ts`

**Interfaces:**
- Consumes: `UserProfile` (Task 1); `getFirestoreDb` (Task 2); `useAuth` (Task 3).
- Produces:
  - `mapWmoCodeVi(code: number): string`
  - `searchCities(query: string): Promise<Array<{ name: string; country: string; lat: number; lon: number }>>`
  - `fetchWeatherForecast(lat: number, lon: number): Promise<WeatherForecast>`
  - `WeatherView` component (also notifies parent of current temperature string for sidebar badge).

- [ ] **Step 1: Write failing test for WMO weather code mapper and forecast parsing**

```ts
// apps/web/src/lib/weather/open-meteo.test.ts
import { describe, expect, it } from "vitest";
import { mapWmoCodeVi, normalizeOpenMeteoResponse } from "./open-meteo";

describe("open-meteo mapper", () => {
  it("maps WMO codes to concise Vietnamese labels and parses 5-day forecast", () => {
    expect(mapWmoCodeVi(0)).toBe("Trá»i quang");
    expect(mapWmoCodeVi(61)).toBe("MÆ°a nháº¹");
    const parsed = normalizeOpenMeteoResponse({
      current: { temperature_2m: 29.4, apparent_temperature: 32.1, relative_humidity_2m: 72, wind_speed_10m: 11.2, weather_code: 2 },
      daily: { time: ["2026-12-10"], temperature_2m_min: [25.2], temperature_2m_max: [31.4], precipitation_probability_max: [35], weather_code: [2] }
    });
    expect(parsed.current.tempC).toBe(29);
    expect(parsed.daily[0].rainChance).toBe(35);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd D:\AppCaNhan\apps\web; npx vitest run src/lib/weather/open-meteo.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `open-meteo.ts` and `weather-view.tsx`**

Use `https://api.open-meteo.com/v1/forecast` and `https://geocoding-api.open-meteo.com/v1/search` with Vietnamese UI labels (no mention of Open-Meteo in visible UI copy), default presets (`TP. Há»“ ChĂ­ Minh`, `HĂ  Ná»™i`), city search input, browser geolocation opt-in button, and Firestore persistence on `/users/{uid}`.

- [ ] **Step 4: Run tests and typecheck**

Run: `cd D:\AppCaNhan\apps\web; npx vitest run; npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/weather apps/web/src/components/work/weather-view.tsx apps/web/src/app/page.tsx
git commit -m "feat: add Open-Meteo weather view with saved user location"
```

---

### Task 6: Tab 1 â€” Mirror Webcam Utility with Strict Stream Cleanup

**Files:**
- Create: `apps/web/src/lib/webcam/stream.ts`
- Create: `apps/web/src/components/work/webcam-view.tsx`
- Modify: `apps/web/src/app/page.tsx`
- Test: `apps/web/src/lib/webcam/stream.test.ts`

**Interfaces:**
- Consumes: `AppShell` navigation mount/unmount lifecycle.
- Produces:
  - `getFlipTransform(flipH: boolean, flipV: boolean): string`
  - `stopMediaStream(stream: { getTracks(): Array<{ stop(): void }> } | null): void`
  - `WebcamView` component.

- [ ] **Step 1: Write failing test for flip transform and Review Focus #5 (guaranteed MediaStreamTrack cleanup)**

```ts
// apps/web/src/lib/webcam/stream.test.ts
import { describe, expect, it, vi } from "vitest";
import { getFlipTransform, stopMediaStream } from "./stream";

describe("webcam helpers", () => {
  it("builds exact scale transform and stops every media track safely", () => {
    expect(getFlipTransform(true, false)).toBe("scaleX(-1) scaleY(1)");
    expect(getFlipTransform(true, true)).toBe("scaleX(-1) scaleY(-1)");

    const stopA = vi.fn();
    const stopB = vi.fn();
    stopMediaStream({ getTracks: () => [{ stop: stopA }, { stop: stopB }] });
    expect(stopA).toHaveBeenCalledTimes(1);
    expect(stopB).toHaveBeenCalledTimes(1);
    expect(() => stopMediaStream(null)).not.toThrow();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd D:\AppCaNhan\apps\web; npx vitest run src/lib/webcam/stream.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `stream.ts` and `webcam-view.tsx`**

Require explicit click on `"Báº­t camera"` (never auto-start on load), support horizontal flip (default ON for mirror feel or toggleable), vertical flip, rule-of-thirds grid, camera device picker (`enumerateDevices`), flipped PNG canvas download (`ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1)`), and `useEffect` cleanup calling `stopMediaStream` on unmount, tab hide, or `"Táº¯t camera"`.

- [ ] **Step 4: Run tests and typecheck**

Run: `cd D:\AppCaNhan\apps\web; npx vitest run; npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/webcam apps/web/src/components/work/webcam-view.tsx apps/web/src/app/page.tsx
git commit -m "feat: add mirror webcam view with snapshot export and strict track cleanup"
```

---

### Task 7: Python FastAPI File Converter Microservice (Render Free Docker â€” 1A)

**Files:**
- Create: `services/converter/app/__init__.py`
- Create: `services/converter/app/auth.py`
- Create: `services/converter/app/convert.py`
- Create: `services/converter/app/main.py`
- Create: `services/converter/requirements.txt`
- Create: `services/converter/Dockerfile`
- Create: `services/converter/.env.example`
- Test: `services/converter/tests/test_converter.py`

**Interfaces:**
- Consumes: HS256 JWT minted by `POST /api/converter/token` (`CONVERTER_SHARED_SECRET`).
- Produces:
  - `GET /health` â†’ `200 { "status": "ok" }`
  - `POST /convert/pdf-to-docx` (Bearer JWT, multipart `file` â‰¤ 15 MB `.pdf`) â†’ `200` `.docx` binary or `401` / `413` (`FILE_TOO_LARGE`) / `422` (`SCANNED_PDF_UNSUPPORTED` / `INVALID_FILE`).
  - `POST /convert/docx-to-pdf` (Bearer JWT, multipart `file` â‰¤ 15 MB `.docx`) â†’ `200` `.pdf` binary or `401` / `413` / `422`.

- [ ] **Step 1: Set up Python virtualenv & `requirements.txt` inside `services/converter`**

Pin `fastapi`, `uvicorn[standard]`, `python-multipart`, `PyJWT`, `pdf2docx`, `pymupdf`, `python-docx`, `pytest`, `httpx` in `requirements.txt`. Create `.venv` inside `services/converter` and install packages.

- [ ] **Step 2: Write failing pytest tests covering JWT auth, 15 MB cap, Review Focus #2 (scanned image-only PDF HTTP 422 + temp dir cleanup), and digital PDF â†’ DOCX conversion**

```python
# services/converter/tests/test_converter.py
import io, os, time, jwt, fitz
from fastapi.testclient import TestClient
from app.main import create_app

SECRET = "test-converter-secret-32-chars-min"

def make_token():
    return jwt.encode({"uid": "u1", "email": "minh@gmail.com", "exp": int(time.time()) + 120}, SECRET, algorithm="HS256")

def make_digital_pdf_bytes() -> bytes:
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), "Bao cao tuan - Noi dung tieng Viet kiem thu chuyen doi PDF sang Word.")
    return doc.tobytes()

def make_scanned_pdf_bytes() -> bytes:
    doc = fitz.open()
    doc.new_page() # blank/image-only page with zero text layer
    return doc.tobytes()

def test_rejects_missing_auth_and_oversized_and_scanned_pdf():
    client = TestClient(create_app(shared_secret=SECRET, allowed_origin="*"))
    assert client.get("/health").status_code == 200
    assert client.post("/convert/pdf-to-docx", files={"file": ("a.pdf", make_digital_pdf_bytes(), "application/pdf")}).status_code == 401

    headers = {"Authorization": f"Bearer {make_token()}"}
    scanned = client.post("/convert/pdf-to-docx", headers=headers, files={"file": ("scan.pdf", make_scanned_pdf_bytes(), "application/pdf")})
    assert scanned.status_code == 422
    assert scanned.json()["detail"]["code"] == "SCANNED_PDF_UNSUPPORTED"

    oversized = client.post("/convert/pdf-to-docx", headers=headers, files={"file": ("big.pdf", b"0" * (15 * 1024 * 1024 + 10), "application/pdf")})
    assert oversized.status_code == 413

def test_converts_digital_pdf_to_docx_and_cleans_temp_dir(monkeypatch, tmp_path):
    monkeypatch.setenv("CONVERTER_TMP_ROOT", str(tmp_path))
    client = TestClient(create_app(shared_secret=SECRET, allowed_origin="*"))
    headers = {"Authorization": f"Bearer {make_token()}"}
    resp = client.post("/convert/pdf-to-docx", headers=headers, files={"file": ("report.pdf", make_digital_pdf_bytes(), "application/pdf")})
    assert resp.status_code == 200
    assert "wordprocessingml.document" in resp.headers["content-type"]
    assert len(resp.content) > 500
    assert list(tmp_path.iterdir()) == []
```

- [ ] **Step 3: Run pytest to verify it fails**

Run: `cd D:\AppCaNhan\services\converter; .\.venv\Scripts\python.exe -m pytest -v`
Expected: FAIL because `app.main` does not exist.

- [ ] **Step 4: Implement `auth.py`, `convert.py`, `main.py`, and `Dockerfile`**

In `convert.py`: check selectable text density via `fitz` (raising `ScannedPdfError` â†’ HTTP `422` `SCANNED_PDF_UNSUPPORTED` when total extracted characters < 10 across pages), guard conversions with a module-level `asyncio.Lock()`, execute `pdf2docx` and `soffice --headless --convert-to pdf` in a thread executor inside a unique `tempfile.TemporaryDirectory`, read output bytes, and guarantee temp directory cleanup in `finally`. In `Dockerfile`, base on `python:3.12-slim` and install `libreoffice-writer`, `fonts-noto`, `fonts-dejavu`, `fonts-liberation`.

- [ ] **Step 5: Run pytest to verify all tests pass**

Run: `cd D:\AppCaNhan\services\converter; .\.venv\Scripts\python.exe -m pytest -v`
Expected: PASS.

- [ ] **Step 6: Commit**

```powershell
git add services/converter
git commit -m "feat: add Python FastAPI PDF/Word converter microservice with Docker and tests"
```

---

### Task 8: Tab 1 â€” Client-Side PDF/Image Tools & Remote Converter UI Integration (1A)

**Files:**
- Create: `apps/web/src/lib/converter/client-pdf.ts`
- Create: `apps/web/src/lib/converter/remote-client.ts`
- Create: `apps/web/src/components/work/converter-view.tsx`
- Modify: `apps/web/src/app/page.tsx`
- Test: `apps/web/src/lib/converter/converter.test.ts`

**Interfaces:**
- Consumes: `POST /api/converter/token` (Task 2); `useAuth().getIdToken` (Task 3); Render endpoints (Task 7).
- Produces:
  - `MAX_REMOTE_BYTES = 15 * 1024 * 1024`
  - `parsePageRange(expr: string, maxPages: number): number[]`
  - `mergePdfBytes(buffers: Uint8Array[]): Promise<Uint8Array>`
  - `splitPdfBytes(buffer: Uint8Array, pageNumbers1Based: number[]): Promise<Uint8Array>`
  - `imagesToPdfBytes(images: Array<{ bytes: Uint8Array; mime: "image/png" | "image/jpeg" }>): Promise<Uint8Array>`
  - `prewarmConverter(baseUrl: string): Promise<boolean>`
  - `convertRemoteFile(kind: "pdf-to-docx" | "docx-to-pdf", file: File, getIdToken: () => Promise<string>): Promise<Blob>`
  - `ConverterView` component.

- [ ] **Step 1: Write failing tests for Merge/Split PDF, page-range parser, and Review Focus #2 (client-side >15 MB guard + `SCANNED_PDF_UNSUPPORTED` Vietnamese error mapping)**

```ts
// apps/web/src/lib/converter/converter.test.ts
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { mergePdfBytes, parsePageRange, splitPdfBytes } from "./client-pdf";
import { mapConverterErrorVi, validateRemoteFileSize } from "./remote-client";

describe("client & remote converter helpers", () => {
  it("merges and splits real PDF byte buffers accurately", async () => {
    const docA = await PDFDocument.create(); docA.addPage();
    const docB = await PDFDocument.create(); docB.addPage(); docB.addPage();
    const merged = await mergePdfBytes([await docA.save(), await docB.save()]);
    const loadedMerged = await PDFDocument.load(merged);
    expect(loadedMerged.getPageCount()).toBe(3);

    expect(parsePageRange("1, 3", 3)).toEqual([1, 3]);
    const split = await splitPdfBytes(merged, [2, 3]);
    expect((await PDFDocument.load(split)).getPageCount()).toBe(2);
  });

  it("blocks files over 15 MB client-side and maps scanned PDF errors to Vietnamese", () => {
    expect(validateRemoteFileSize(15 * 1024 * 1024 + 1)).toMatch(/15 MB/);
    expect(validateRemoteFileSize(1024)).toBeNull();
    expect(mapConverterErrorVi("SCANNED_PDF_UNSUPPORTED")).toMatch(/scan|bĂ´i Ä‘en/i);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd D:\AppCaNhan\apps\web; npx vitest run src/lib/converter/converter.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `client-pdf.ts`, `remote-client.ts`, and `converter-view.tsx`**

Use `pdf-lib` for Images â†’ PDF, Merge PDF, and Split PDF; use `pdfjs-dist` canvas rendering (+ `jszip` when multi-page) for PDF â†’ Images. In `ConverterView`, fire non-blocking `prewarmConverter` on mount, show gentle Vietnamese wake-up hint if a PDF â†” Word conversion runs >5s, and keep all UI copy clean (no "Render" / "Python Server" developer jargon).

- [ ] **Step 4: Run tests and typecheck**

Run: `cd D:\AppCaNhan\apps\web; npx vitest run; npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/lib/converter apps/web/src/components/work/converter-view.tsx apps/web/src/app/page.tsx
git commit -m "feat: add client-side PDF/image converter tools and remote PDF/Word integration"
```

---

### Task 9: Tab 2 â€” Target-Score TOEIC Vocabulary Bank (120 Words) & Lightweight SRS

**Files:**
- Create: `apps/web/src/data/toeic-vocab.ts`
- Create: `apps/web/src/lib/toeic/srs.ts`
- Create: `apps/web/src/components/toeic/vocab-view.tsx`
- Modify: `apps/web/src/app/page.tsx`
- Test: `apps/web/src/lib/toeic/srs.test.ts`

**Interfaces:**
- Consumes: `VocabTier`, `VocabWord`, `VocabProgress` (Task 1); `getFirestoreDb` (Task 2); `useAuth` (Task 3).
- Produces:
  - `TOEIC_STARTER_VOCAB: VocabWord[]` (120 original words: 30 each for `450`, `600`, `750`, `900`).
  - `scheduleNextReview(prev: VocabProgress | undefined, rating: "again" | "good" | "easy", now: Date, wordId: string, tier: VocabTier): VocabProgress`
  - `countDueToday(words: VocabWord[], progressMap: Record<string, VocabProgress>, now: Date): number`
  - `buildQuickQuiz(pool: VocabWord[], count?: number): Array<{ word: VocabWord; options: string[]; correctIndex: number }>`
  - `VocabView` component (accepts optional `initialTier` for deep-linking from Eval report).

- [ ] **Step 1: Write failing tests for starter bank coverage, SRS intervals, and 10-question quick quiz generation**

```ts
// apps/web/src/lib/toeic/srs.test.ts
import { describe, expect, it } from "vitest";
import { TOEIC_STARTER_VOCAB } from "../../data/toeic-vocab";
import { buildQuickQuiz, countDueToday, scheduleNextReview } from "./srs";

describe("TOEIC vocab bank and SRS", () => {
  it("contains 30 original words per tier (120 total) with unique IDs", () => {
    expect(TOEIC_STARTER_VOCAB).toHaveLength(120);
    for (const tier of [450, 600, 750, 900] as const) {
      expect(TOEIC_STARTER_VOCAB.filter((w) => w.tier === tier)).toHaveLength(30);
    }
    expect(new Set(TOEIC_STARTER_VOCAB.map((w) => w.id)).size).toBe(120);
  });

  it("schedules 10m / 1d / 7d intervals and builds 10-question quiz without duplicate distractors", () => {
    const now = new Date(2026, 11, 10, 9, 0, 0);
    const again = scheduleNextReview(undefined, "again", now, "w1", 750);
    expect(again.status).toBe("learning");
    expect(again.nextReviewAt.getTime() - now.getTime()).toBe(10 * 60 * 1000);

    const easy = scheduleNextReview(again, "easy", now, "w1", 750);
    expect(easy.status).toBe("mastered");
    expect(easy.nextReviewAt.getTime() - now.getTime()).toBe(7 * 24 * 60 * 60 * 1000);

    expect(countDueToday(TOEIC_STARTER_VOCAB.slice(0, 5), { [TOEIC_STARTER_VOCAB[0].id]: easy }, now)).toBe(4);
    const quiz = buildQuickQuiz(TOEIC_STARTER_VOCAB.filter((w) => w.tier === 600), 10);
    expect(quiz).toHaveLength(10);
    quiz.forEach((q) => expect(new Set(q.options).size).toBe(4));
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd D:\AppCaNhan\apps\web; npx vitest run src/lib/toeic/srs.test.ts`
Expected: FAIL.

- [ ] **Step 3: Author `toeic-vocab.ts`, `srs.ts`, and `vocab-view.tsx`**

Author 120 authentic, original TOEIC business/workplace words (30 per tier with accurate IPA, part of speech, Vietnamese meaning, natural TOEIC sentence, topic). Implement `VocabView` with Origin UI tier tabs (`450`, `600`, `750`, `900+`, `Tá»« cá»§a tĂ´i`), 3D hover-tilt & click-flip flashcard, Web Speech pronunciation (US/UK toggle), SRS buttons persisting to `/users/{uid}/vocabProgress/{wordId}`, 10-question quick quiz, and "+ ThĂªm tá»«" modal writing to `/users/{uid}/customVocab/{wordId}`.

- [ ] **Step 4: Run tests and typecheck**

Run: `cd D:\AppCaNhan\apps\web; npx vitest run; npx tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add apps/web/src/data/toeic-vocab.ts apps/web/src/lib/toeic/srs* apps/web/src/components/toeic/vocab-view.tsx apps/web/src/app/page.tsx
git commit -m "feat: add 120-word target-score TOEIC vocabulary bank, SRS and flashcard studio"
```

---

### Task 10: Tab 2 â€” Dual-Mode TOEIC Listening & Build-Time Neural MP3 Drills

**Files:**
- Create: `scripts/generate-toeic-audio.py`
- Create: `apps/web/public/audio/*.mp3` *(generated by script: 6 built-in listening drills + 4 baseline diagnostic listening clips)*
- Create: `apps/web/src/data/toeic-listening.ts`
- Create: `apps/web/src/lib/toeic/ab-loop.ts`
- Create: `apps/web/src/components/toeic/listening-view.tsx`
- Modify: `apps/web/src/app/page.tsx`
- Test: `apps/web/src/lib/toeic/ab-loop.test.ts`

**Interfaces:**
- Consumes: `ListeningDrill`, `ListeningSessionDoc` (Task 1); `getFirestoreDb` (Task 2); `useAuth` (Task 3).
- Produces:
  - `TOEIC_LISTENING_DRILLS: ListeningDrill[]` (6 original Part 2â€“4 drills linked to `/audio/drill-*.mp3`).
  - `validateLoopRange(startSec: number, endSec: number, durationSec: number): { valid: boolean; startSec: number; endSec: number }`
  - `computeAbLoopTime(currentSec: number, loop: { startSec: number; endSec: number } | null): number | null`
  - `ListeningView` component.

- [ ] **Step 1: Write failing tests for Review Focus #5 (Aâ€“B loop bounds clamping/rejection) and drill dataset integrity**

```ts
// apps/web/src/lib/toeic/ab-loop.test.ts
import { describe, expect, it } from "vitest";
import { computeAbLoopTime, validateLoopRange } from "./ab-loop";

describe("A-B loop logic", () => {
  it("rejects inverted ranges and clamps upper bound to audio duration", () => {
    expect(validateLoopRange(15, 10, 60).valid).toBe(false);
    expect(validateLoopRange(10, 10, 60).valid).toBe(false);
    expect(validateLoopRange(10, 90, 60)).toEqual({ valid: true, startSec: 10, endSec: 60 });
    expect(computeAbLoopTime(24.1, { startSec: 12, endSec: 24 })).toBe(12);
    expect(computeAbLoopTime(18, { startSec: 12, endSec: 24 })).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd D:\AppCaNhan\apps\web; npx vitest run src/lib/toeic/ab-loop.test.ts`
Expected: FAIL.

- [ ] **Step 3: Author `toeic-listening.ts`, `ab-loop.ts`, `scripts/generate-toeic-audio.py` and generate static neural MP3s**

Write 6 original Part 2â€“4 listening drills (with accent tags US/UK/AU, speaker lines, 2â€“3 MCQ questions each, Vietnamese explanations). Run `scripts/generate-toeic-audio.py` using `edge-tts` (`en-US-AndrewNeural`, `en-GB-SoniaNeural`, `en-AU-NatashaNeural`, `en-US-JennyNeural`) to synthesize `apps/web/public/audio/drill-1.mp3`..`drill-6.mp3` and `diag-l1.mp3`..`diag-l4.mp3` (for Task 11's baseline test) and verify every MP3 exists and is non-empty.

- [ ] **Step 4: Implement `listening-view.tsx`**

Build dual-mode switcher (`BĂ i táº­p sáºµn` / `Tá»± náº¡p MP3`): Mode A uses HTML5 `<audio>` playing `/audio/drill-*.mp3` with `0.8x`/`1.0x`/`1.2x` speed, scrubbable timeline, MCQ grading, collapsible transcript & Vietnamese explanation, saving scores to `/users/{uid}/listeningSessions`; Mode B accepts local MP3/WAV/M4A via `URL.createObjectURL` (revoked on change/unmount), speed `0.5xâ€“1.5x`, `Â±5s`, validated Aâ€“B loop, and dictation scratchpad saving text notes to Firestore.

- [ ] **Step 5: Run tests and verify static MP3 assets exist**

Run: `cd D:\AppCaNhan\apps\web; npx vitest run; npx tsc --noEmit; (Get-ChildItem public\audio\*.mp3).Count`
Expected: PASS and `10` MP3 files present.

- [ ] **Step 6: Commit**

```powershell
git add scripts/generate-toeic-audio.py apps/web/public/audio apps/web/src/data/toeic-listening.ts apps/web/src/lib/toeic/ab-loop* apps/web/src/components/toeic/listening-view.tsx apps/web/src/app/page.tsx
git commit -m "feat: add dual-mode TOEIC listening practice with neural MP3 drills and A-B loop"
```

---

### Task 11: Tab 2 â€” TOEIC Diagnostic Engine, Gemini Coaching API (`@google/genai >= 3.8.0`) & Deployment Guide

**Files:**
- Create: `apps/web/src/data/toeic-baseline-test.ts`
- Create: `apps/web/src/lib/toeic/scoring.ts`
- Create: `apps/web/src/lib/toeic/gemini.ts`
- Create: `apps/web/src/app/api/toeic/analyze/route.ts`
- Create: `apps/web/src/app/api/toeic/generate-test/route.ts`
- Create: `apps/web/src/components/toeic/eval-view.tsx`
- Modify: `apps/web/src/app/page.tsx`
- Create: `README.md`
- Test: `apps/web/src/lib/toeic/scoring-and-gemini.test.ts`

**Interfaces:**
- Consumes: `DiagnosticQuestion`, `DiagnosticReport`, `DiagnosticRecord` (Task 1); `verifyAllowedRequest` (Task 2); `useAuth` (Task 3); `diag-l1.mp3`..`diag-l4.mp3` (Task 10); `onNavigate` to jump straight to `toeic-vocab` (with recommended tier) or `toeic-listening`.
- Produces:
  - `TOEIC_BASELINE_TEST: DiagnosticQuestion[]` (16 questions: 4 listening + 4 grammar + 4 vocabulary + 4 reading).
  - `gradeDiagnosticTest(questions: DiagnosticQuestion[], answers: Record<string, number>): { totalCorrect: number; totalQuestions: number; estimatedScore: number; skillScores: Record<DiagnosticSkill, { correct: number; total: number }>; missedItems: Array<{ questionId: string; skill: DiagnosticSkill; subtopic: string; chosen: number | null; correct: number }> }`
  - `buildFallbackReport(graded, targetScore: number): DiagnosticReport`
  - `analyzeWithGemini(input, clientOverride?): Promise<DiagnosticReport>` (uses `@google/genai` `client.interactions.create({ model: process.env.GEMINI_MODEL || "gemini-4-hydrogen", store: false, ... })` + Zod validation).
  - `generateMiniTestWithGemini(targetScore: number, clientOverride?): Promise<DiagnosticQuestion[]>`
  - `POST /api/toeic/analyze` & `POST /api/toeic/generate-test`.
  - `EvalView` component & root `README.md`.

- [ ] **Step 1: Write failing tests for 4-skill grading, band estimation, and Review Focus #4 (Gemini 429/malformed JSON graceful fallback)**

```ts
// apps/web/src/lib/toeic/scoring-and-gemini.test.ts
import { describe, expect, it } from "vitest";
import { TOEIC_BASELINE_TEST } from "../../data/toeic-baseline-test";
import { buildFallbackReport, gradeDiagnosticTest } from "./scoring";
import { parseGeminiReportJson } from "./gemini";

describe("TOEIC diagnostic scoring & Gemini resilience", () => {
  it("grades 16 baseline questions across 4 skills and bounds score within 100..990", () => {
    expect(TOEIC_BASELINE_TEST).toHaveLength(16);
    const perfectAnswers = Object.fromEntries(TOEIC_BASELINE_TEST.map((q) => [q.id, q.correctIndex]));
    const perfect = gradeDiagnosticTest(TOEIC_BASELINE_TEST, perfectAnswers);
    expect(perfect.totalCorrect).toBe(16);
    expect(perfect.estimatedScore).toBeLessThanOrEqual(990);
    expect(perfect.estimatedScore).toBeGreaterThanOrEqual(850);

    const empty = gradeDiagnosticTest(TOEIC_BASELINE_TEST, {});
    expect(empty.totalCorrect).toBe(0);
    expect(empty.estimatedScore).toBeGreaterThanOrEqual(100);
    expect(empty.missedItems).toHaveLength(16);
  });

  it("rejects malformed Gemini JSON cleanly and produces valid deterministic fallback report", () => {
    expect(() => parseGeminiReportJson("not valid json")).toThrow();
    const graded = gradeDiagnosticTest(TOEIC_BASELINE_TEST, {});
    const fallback = buildFallbackReport(graded, 750);
    expect(fallback.studyPlan).toHaveLength(4);
    expect([450, 600, 750, 900]).toContain(fallback.recommendedTier);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd D:\AppCaNhan\apps\web; npx vitest run src/lib/toeic/scoring-and-gemini.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `toeic-baseline-test.ts`, `scoring.ts`, `gemini.ts`, and both `/api/toeic/*` routes**

Before writing `gemini.ts`, check the latest `@google/genai` Interactions API structured output parameter syntax via the `gemini-api` docs/MCP if available. Use `client.interactions.create({ model: process.env.GEMINI_MODEL || "gemini-4-hydrogen", store: false, ... })` with strict Zod validation in `parseGeminiReportJson` and `parseGeneratedTestJson`; return `429` cleanly when Gemini rate-limits.

- [ ] **Step 4: Implement `eval-view.tsx` and write Vietnamese deployment guide in `README.md`**

In `EvalView`: display target score selector (`450`/`600`/`750`/`900+`, synced to `/users/{uid}.toeicTargetScore`), monochrome KPI cards, 4-skill horizontal bars, Strengths/Weaknesses, 4-week study plan table with quick-jump buttons to `Tá»« vá»±ng` (pre-selecting recommended tier) and `Luyá»‡n nghe`, test history list, and distraction-free 16-question runner (`Äá» chuáº©n` using static `/audio/diag-l*.mp3`, or `Táº¡o Ä‘á» má»›i` calling `/api/toeic/generate-test` with Web Speech fallback). On submit, ALWAYS grade deterministically and write `/users/{uid}/toeicDiagnostics/{id}` FIRST (`aiStatus: "pending"`), then invoke `/api/toeic/analyze` and update the doc (`aiStatus: "ready"` or `"failed"` with fallback report + `"Thá»­ phĂ¢n tĂ­ch láº¡i"` button). Write `README.md` with step-by-step Vietnamese deployment instructions for Firebase Spark, Vercel Hobby, Gemini AI Studio free key, and Render Free Docker.

- [ ] **Step 5: Run complete verification suite (Web tests + Production Next.js build + Python pytest)**

Run:
```powershell
cd D:\AppCaNhan\apps\web; npx vitest run; npm run build
cd D:\AppCaNhan\services\converter; .\.venv\Scripts\python.exe -m pytest -v
```
Expected: All Vitest tests PASS, `next build` exits 0 with zero errors, all pytest tests PASS.

- [ ] **Step 6: Commit**

```powershell
git add apps/web README.md
git commit -m "feat: add TOEIC diagnostic evaluation, Gemini coaching routes and deployment guide"
```
