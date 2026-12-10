# Mobile Auth, Responsive UI & PWA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix mobile Google sign-in across all phone browsers/in-app WebViews, add installable PWA metadata/icons/viewport, and redesign `nook.`'s shell and all 7 views to fit 360px–430px phones comfortably while preserving desktop UX.

**Architecture:** Isolate browser/platform detection and auth error mapping in `lib/auth/browser-env.ts`, wire COOP headers + `/__/auth/*` rewrites in `next.config.ts`, upgrade `AuthProvider` and `LoginScreen` for popup + automatic redirect fallback + in-app browser guidance, add PWA manifest/icons/viewport/CSS ergonomics, introduce a `< lg` bottom tab bar + "Thêm" bottom sheet in `AppShell`, and optimize all 7 feature views for portrait phone widths.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Tailwind CSS v4, Firebase Auth v13 (`signInWithPopup`, `signInWithRedirect`, `getRedirectResult`), Lucide React, Vitest + React Testing Library.

**Spec:** `D:\AppCaNhan\docs\superpowers\specs\2026-12-10-mobile-auth-pwa-design.md`

## Global Constraints
- Flat monochrome Zinc aesthetic (`--bg`, `--surface`, `--surface-muted`, `--border`, `--text`, `--accent`, status tokens only); zero gradients, zero emojis, Lucide icons `strokeWidth={1.65}`–`1.75`.
- Natural Vietnamese user-facing copy free of technical jargon (`Firebase`, `Firestore`, `OAuth`, `COOP`, `ITP`, `WebView`, `SDK`, `API`, `Vercel`, `Render`, `Gemini`).
- Desktop (`lg:` / `xl:`) layout and keyboard shortcuts (`Ctrl+K`, `Ctrl+S`, `Escape`) remain intact.
- Mobile bottom nav tab labels (`Ghi chú`, `Đánh giá`, `Từ vựng`, `Nghe`, `Thêm`) must NOT collide with desktop sidebar button queries in `src/app/page.test.tsx` (`"Webcam"`, `/^Luyện nghe$/i`, `/^Đánh giá năng lực$/i`).
- Keep existing 9 `useAuth()` test mocks working without breakage (guard optional new context fields cleanly where consumed).
- Zero new runtime npm dependencies in `apps/web/package.json`; zero edits to `firebase/firestore.rules`.
- All commands run in Windows PowerShell 5.1 inside `D:\AppCaNhan\apps\web` (use `;` instead of `&&`).

## Review Focus
1. **Silent ITP / Private-Mode Redirect Loop:** After `signInWithRedirect` returns to the app, `getRedirectResult` resolves `null` and `onAuthStateChanged` emits `null` while `sessionStorage` still holds a fresh `nook_google_redirect_pending` timestamp → `AuthProvider` must clear the marker and show a Vietnamese recovery hint instead of silently resetting to `signed_out` (tested in Task 1).
2. **In-App Browser Copy Fallback & Safe Android Intent URL:** In Zalo/Messenger on iOS/Android where `navigator.clipboard` may be unavailable or URL is non-HTTPS (`http://localhost`), `buildAndroidExternalBrowserUrl` must reject non-HTTPS schemes and `LoginScreen` must degrade gracefully without throwing (tested in Task 1).
3. **Mobile Bottom Nav & Sheet Escape / State Sync:** Switching to `Thời tiết` / `Webcam` / `Chuyển đổi file` via the `"Thêm"` sheet must highlight the `"Thêm"` tab as active, close the sheet on navigation or `Escape`, and never collide with `page.test.tsx` desktop queries (tested in Task 3).
4. **Notes/Calendar Mobile Pane Auto-Sync:** Deep-linking from `CommandPalette` (`noteId` / `new-note` vs `dateMs` / `new-event`) or clicking `"Xem ghi chú nguồn"` on an event must automatically switch the `< xl` segmented pane (`Ghi chú` vs `Lịch`) so the user lands on the right pane (tested in Task 4).
5. **Webcam Mobile Camera Toggle Safety:** Toggling front/back camera (`facingMode: "user" | "environment"`) while recording or counting down must be disabled/guarded and cleanly stop any prior `MediaStream` without hardware leaks (tested in Task 5).

---

### Task 1: Mobile Google Sign-In Overhaul, Browser Detection & Next.js Headers/Rewrites

**Files:**
- Create: `apps/web/src/lib/auth/browser-env.ts`
- Create: `apps/web/src/lib/auth/browser-env.test.ts`
- Modify: `apps/web/next.config.ts`
- Modify: `apps/web/src/components/auth/auth-provider.tsx`
- Create: `apps/web/src/components/auth/auth-provider.test.tsx`
- Modify: `apps/web/src/components/auth/login-screen.tsx`
- Create: `apps/web/src/components/auth/login-screen.test.tsx`

**Interfaces:**
- Produces (`apps/web/src/lib/auth/browser-env.ts`):
  - `export type MobilePlatform = "ios" | "android" | "desktop";`
  - `export interface InAppBrowserInfo { isInApp: boolean; appName: string | null; }`
  - `export function detectInAppBrowser(userAgent: string): InAppBrowserInfo`
  - `export function detectMobilePlatform(userAgent: string, maxTouchPoints?: number): MobilePlatform`
  - `export function isStandalonePwa(win?: Window): boolean`
  - `export function buildAndroidExternalBrowserUrl(currentUrl: string): string | null`
  - `export function shouldFallbackToRedirect(errorCode: string): boolean`
  - `export function mapAuthErrorMessageVi(errorCode: string): string`
- Produces (`apps/web/src/components/auth/auth-provider.tsx`):
  - Extends `AuthContextValue` with optional-safe runtime fields always populated by `AuthProvider`:
    - `signInWithGoogleRedirect?: () => Promise<void>`
    - `inAppBrowserName?: string | null`
    - `mobilePlatform?: MobilePlatform`
  - Exports `REDIRECT_PENDING_STORAGE_KEY = "nook_google_redirect_pending"` and `REDIRECT_PENDING_TTL_MS = 5 * 60 * 1000`.

- [ ] **Step 1: Write failing unit tests for `browser-env.ts`**
  In `apps/web/src/lib/auth/browser-env.test.ts`, assert:
  - `detectInAppBrowser` identifies Zalo (`"Zalo"`), Messenger (`"Messenger"`), Facebook (`"Facebook"`), Instagram (`"Instagram"`), TikTok (`"TikTok"`), Line (`"Line"`), Telegram (`"Telegram"`), generic Android `; wv)` (`"ứng dụng khác"`), and returns `{ isInApp: false, appName: null }` for standard iOS Safari, Android Chrome, Android Brave, and Desktop Chrome.
  - `detectMobilePlatform` returns `"ios"` for iPhone/iPad (and iPadOS Macintosh with `maxTouchPoints > 1`), `"android"` for Android UA, `"desktop"` for Windows/macOS.
  - `buildAndroidExternalBrowserUrl("https://nook-desk.vercel.app/?tab=1")` returns `"intent://nook-desk.vercel.app/?tab=1#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end"`, and returns `null` for `http://localhost:3000`, `javascript:alert(1)`, or invalid URLs.
  - `shouldFallbackToRedirect` returns `true` for `"auth/popup-blocked"`, `"auth/operation-not-supported-in-this-environment"`, `"auth/web-storage-unsupported"` and `false` for `"auth/popup-closed-by-user"` and `"auth/network-request-failed"`.
  - `mapAuthErrorMessageVi` returns natural Vietnamese messages containing zero banned jargon (`Firebase`, `OAuth`, `WebView`, `ITP`, `COOP`, `SDK`).

- [ ] **Step 2: Run test to verify it fails**
  Run: `Set-Location D:\AppCaNhan\apps\web; npx vitest run src/lib/auth/browser-env.test.ts`
  Expected: FAIL (module not found).

- [ ] **Step 3: Implement `apps/web/src/lib/auth/browser-env.ts` and update `apps/web/next.config.ts`**
  - Implement all pure functions in `browser-env.ts`.
  - Update `apps/web/next.config.ts`:
    - Add `headers()` returning `Cross-Origin-Opener-Policy: same-origin-allow-popups` for `source: "/:path*"`.
    - Add `rewrites()` proxying `/__/auth/:path*` → `https://${projectId}.firebaseapp.com/__/auth/:path*` and `/__/firebase/init.json` → `https://${projectId}.firebaseapp.com/__/firebase/init.json` when `process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim()` matches `/^[a-z0-9-]+$/i`.

- [ ] **Step 4: Write failing tests for `AuthProvider` and `LoginScreen`**
  - In `apps/web/src/components/auth/auth-provider.test.tsx`, mock `firebase/auth`, `firebase/firestore`, `@/lib/firebase/client`, `@/lib/firebase/allowlist-client` and test:
    1. Waits for `getRedirectResult` to settle before transitioning to `signed_out`.
    2. When `signInWithPopup` throws `{ code: "auth/popup-blocked" }`, automatically sets `sessionStorage[REDIRECT_PENDING_STORAGE_KEY]` and calls `signInWithRedirect`.
    3. When `getRedirectResult` resolves `null` with `auth.currentUser === null` and a fresh `nook_google_redirect_pending` timestamp in `sessionStorage`, clears the key and sets a helpful Vietnamese `errorMessage` (Review Focus #1).
    4. When `signInWithPopup` rejects with `auth/popup-closed-by-user` within `< 1500ms` on a mobile UA, sets a helpful Vietnamese hint instead of silent no-op; on desktop UA, remains silent.
    5. Calling `signInWithGoogleRedirect()` directly sets the `sessionStorage` marker and calls `signInWithRedirect`.
  - In `apps/web/src/components/auth/login-screen.test.tsx`, test:
    1. When `inAppBrowserName` is `"Zalo"`, renders the in-app warning banner with `"Sao chép đường dẫn"` button (copies URL cleanly and falls back gracefully if `navigator.clipboard` is missing — Review Focus #2) and renders `"Mở bằng trình duyệt ngoài"` link only on `"android"` with `https://` URL.
    2. Renders `"Tiếp tục với Google"` and fallback `"Đăng nhập chuyển trang"` button wired to `signInWithGoogleRedirect`.

- [ ] **Step 5: Implement `auth-provider.tsx` and `login-screen.tsx` updates**
  - Update `auth-provider.tsx`:
    - Detect `inAppBrowserName` and `mobilePlatform` inside `useEffect` (client-only, avoiding SSR hydration mismatch).
    - Coordinate `getRedirectResult(auth)` and `onAuthStateChanged(auth, ...)` with a `redirectSettled` guard so `status` stays `"loading"` until both initial auth callback and redirect result settle; handle stale/aborted runs cleanly via `authRunIdRef`.
    - Implement `signInWithGoogleRedirect` and automatic fallback from `signInWithPopup` when `shouldFallbackToRedirect(code)` is true; handle fast mobile `< 1500ms` popup auto-close with a Vietnamese hint.
  - Update `login-screen.tsx`:
    - Use `min-h-[100dvh]`, safe-area top/bottom padding, `h-11` buttons.
    - Show the monochrome In-App Browser warning box when `inAppBrowserName` is truthy (with Copy Link + copied feedback + Android external browser link when applicable).
    - Show subtle secondary button `"Hoặc đăng nhập chuyển trang"` calling `signInWithGoogleRedirect` when available.

- [ ] **Step 6: Verify Task 1 tests and commit**
  Run: `Set-Location D:\AppCaNhan\apps\web; npx vitest run src/lib/auth/browser-env.test.ts src/components/auth/auth-provider.test.tsx src/components/auth/login-screen.test.tsx; npx tsc --noEmit`
  Expected: All new tests PASS, 0 TS errors.
  Commit: `git add apps/web/next.config.ts apps/web/src/lib/auth/browser-env.ts apps/web/src/lib/auth/browser-env.test.ts apps/web/src/components/auth/auth-provider.tsx apps/web/src/components/auth/auth-provider.test.tsx apps/web/src/components/auth/login-screen.tsx apps/web/src/components/auth/login-screen.test.tsx; git commit -m "feat(auth): support mobile redirect fallback, COOP headers, and in-app browser guidance"`

---

### Task 2: PWA Manifest, Monochrome PNG App Icons, Mobile Viewport, Safe-Area CSS & Touch-Friendly ParticleCanvas

**Files:**
- Create: `apps/web/public/icons/icon-192.png`
- Create: `apps/web/public/icons/icon-512.png`
- Create: `apps/web/public/icons/icon-maskable-512.png`
- Create: `apps/web/src/app/manifest.ts`
- Create: `apps/web/src/app/manifest.test.ts`
- Modify: `apps/web/src/app/layout.tsx`
- Modify: `apps/web/src/app/globals.css`
- Modify: `apps/web/src/components/ui/particle-canvas.tsx`

**Interfaces:**
- Produces (`apps/web/src/app/manifest.ts`): `export default function manifest(): MetadataRoute.Manifest`
- Produces (`apps/web/src/app/layout.tsx`): `export const viewport: Viewport`
- Produces (`apps/web/src/app/globals.css`): utility classes `.no-scrollbar`, `.pb-safe`, `.pt-safe`, mobile `< 640px` `font-size: 16px` input anti-zoom rule, `@media (hover: none)` hover-lift suppression.

- [ ] **Step 1: Generate crisp lossless PNG PWA icons matching `src/app/icon.svg`**
  Generate `apps/web/public/icons/icon-192.png` (192×192), `apps/web/public/icons/icon-512.png` (512×512), and `apps/web/public/icons/icon-maskable-512.png` (512×512 with full-bleed `#09090B` background and safe-zone centered `n.` glyph `#FAFAFA` + `#60A5FA` dot) using a one-off Node zlib PNG generator script (do NOT commit any temporary script). Verify exact PNG signature and IHDR width/height bytes.

- [ ] **Step 2: Write failing test for `manifest.ts`**
  In `apps/web/src/app/manifest.test.ts`, assert `manifest()` returns:
  - `short_name: "nook."`, `display: "standalone"`, `start_url: "/"`, `lang: "vi"`, `background_color: "#fafafa"`, `theme_color: "#18181b"`.
  - `icons` includes `/icons/icon-192.png` (`192x192`), `/icons/icon-512.png` (`512x512`), `/icons/icon-maskable-512.png` (`512x512`, `purpose: "maskable"`), and `/icon.svg`.
  - All referenced `/icons/*.png` files exist on disk under `apps/web/public`.

- [ ] **Step 3: Run test to verify it fails**
  Run: `Set-Location D:\AppCaNhan\apps\web; npx vitest run src/app/manifest.test.ts`
  Expected: FAIL.

- [ ] **Step 4: Implement `manifest.ts`, `layout.tsx`, `globals.css`, and `particle-canvas.tsx`**
  - Create `apps/web/src/app/manifest.ts`.
  - Update `apps/web/src/app/layout.tsx`: export `viewport: Viewport` (`width: "device-width"`, `initialScale: 1`, `viewportFit: "cover"`, light/dark `themeColor`); add `appleWebApp: { capable: true, statusBarStyle: "default", title: "nook." }` and `formatDetection: { telephone: false }` to `metadata`.
  - Update `apps/web/src/app/globals.css`:
    - `overflow-x: clip;` and `-webkit-tap-highlight-color: transparent;` on `html, body`.
    - `.no-scrollbar` hiding scrollbar cross-browser.
    - `@media (max-width: 639px)` setting `font-size: 16px` on `.ui-input` (prevents iOS Safari auto-zoom).
    - `@media (hover: none)` disabling `:hover` translateY/translateX shifts on `.ui-card-interactive`, `.ui-btn-primary`, `.ui-btn-outline`, `.ui-option-hover`.
  - Update `apps/web/src/components/ui/particle-canvas.tsx`:
    - Check `isTouchCompact = window.matchMedia?.("(pointer: coarse)")?.matches || width < 768`.
    - When `isTouchCompact`, cap particle count to `intensity === "full" ? 28 : 20` and render a single crisp static frame (re-drawn on resize/theme change) instead of running a continuous 60fps `requestAnimationFrame` loop; keep desktop physics 100% intact.

- [ ] **Step 5: Verify tests and commit**
  Run: `Set-Location D:\AppCaNhan\apps\web; npx vitest run src/app/manifest.test.ts src/components/ui/particle-physics.test.ts; npx tsc --noEmit`
  Expected: PASS, 0 TS errors.
  Commit: `git add apps/web/public/icons apps/web/src/app/manifest.ts apps/web/src/app/manifest.test.ts apps/web/src/app/layout.tsx apps/web/src/app/globals.css apps/web/src/components/ui/particle-canvas.tsx; git commit -m "feat(pwa): add web manifest, app icons, mobile viewport, and touch CSS ergonomics"`

---

### Task 3: Mobile Navigation Shell (Bottom Bar + "Thêm" Sheet + Compact Top Bar) & Mobile Dialogs

**Files:**
- Modify: `apps/web/src/components/layout/app-shell.tsx`
- Create: `apps/web/src/components/layout/app-shell.test.tsx`
- Modify: `apps/web/src/components/layout/pomodoro-widget.tsx`
- Modify: `apps/web/src/components/layout/command-palette.tsx`
- Modify: `apps/web/src/components/auth/member-dialog.tsx`

**Interfaces:**
- Consumes: `AppShellProps` (unchanged public signature so `page.tsx` stays compatible).
- Produces:
  - Fixed `< lg` bottom navigation `<nav aria-label="Điều hướng nhanh trên điện thoại">` with 5 tabs: `Ghi chú` (`work-notes`), `Đánh giá` (`toeic-eval`), `Từ vựng` (`toeic-vocab`), `Nghe` (`toeic-listening`), `Thêm` (opens bottom sheet `role="dialog"` `aria-label="Tiện ích và tài khoản"`).
  - Inside `"Thêm"` sheet: `Thời tiết` (with temp badge), `Webcam`, `Chuyển đổi file`, optional 1-tap `"Cài lên màn hình chính"` button when `beforeinstallprompt` event is captured, user email/role card, `Thành viên` (if `isOwner`), and `Đăng xuất`.
  - Desktop sidebar (`hidden lg:block`) and existing `page.test.tsx` queries remain 100% intact.

- [ ] **Step 1: Write failing tests in `apps/web/src/components/layout/app-shell.test.tsx`**
  Test:
  1. Bottom navigation renders `Ghi chú`, `Đánh giá`, `Từ vựng`, `Nghe`, `Thêm` tabs with live badges (`sidebarEventCount`, `latestToeicScore`, `vocabDueCount`).
  2. Clicking `Ghi chú` / `Đánh giá` / `Nghe` invokes `onNavigate` with `"work-notes"` / `"toeic-eval"` / `"toeic-listening"`.
  3. Clicking `Thêm` opens the bottom sheet (`role="dialog"`, `name="Tiện ích và tài khoản"`), shows `Thời tiết` (with `weatherTempLabel`), `Webcam`, `Chuyển đổi file`, `Thành viên` (when `isOwner=true`), and `Đăng xuất`; selecting `Thời tiết` calls `onNavigate("work-weather")` and closes the sheet; pressing `Escape` closes the sheet (Review Focus #3).
  4. When `activeView` is `"work-weather"`, `"work-webcam"`, or `"work-converter"`, the `Thêm` tab reports `aria-current="page"` (or active styling indicator) and shows the secondary view title cleanly in the mobile header.
  5. When a synthetic `beforeinstallprompt` event fires on `window`, the `"Thêm"` sheet displays `"Cài lên màn hình chính"` and invokes `prompt()` on click.

- [ ] **Step 2: Run test to verify it fails**
  Run: `Set-Location D:\AppCaNhan\apps\web; npx vitest run src/components/layout/app-shell.test.tsx`
  Expected: FAIL.

- [ ] **Step 3: Implement mobile shell & dialog refinements**
  - Update `apps/web/src/components/layout/app-shell.tsx`:
    - Mobile top bar (`h-13 lg:h-12`, safe-area top padding): on `< sm`, show `nook.` compact badge/title + active page label (no cramped `Cá nhân >` breadcrumb prefix); on `sm+`, show `group > label`. Keep desktop sidebar (`hidden lg:block`) unchanged. Remove redundant mobile hamburger button (replaced cleanly by the fixed bottom bar + `"Thêm"` bottom sheet).
    - Add fixed `< lg` bottom nav bar with safe-area bottom inset (`pb-[env(safe-area-inset-bottom)]`) and 5 touch-friendly tabs (`min-h-[56px]`, crisp active top border indicator).
    - Add `"Thêm"` bottom sheet (`fixed inset-0 z-50 flex items-end lg:hidden`, backdrop click + `Escape` to close, `rounded-t-2xl`, `max-h-[82dvh] overflow-y-auto`, safe-area bottom padding) + capture `beforeinstallprompt` cleanly for 1-tap PWA install.
    - Add bottom spacer padding on `<main>`: `px-3.5 pt-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-8 lg:py-6`.
  - Update `apps/web/src/components/layout/pomodoro-widget.tsx`:
    - Compact `< sm` pill (`h-9 sm:h-8 px-2 sm:px-2.5 gap-1.5 sm:gap-2`) and safe-area mobile sheet styling (`max-h-[82dvh] overflow-y-auto`, `h-10 sm:h-9` action buttons).
  - Update `apps/web/src/components/layout/command-palette.tsx` and `apps/web/src/components/auth/member-dialog.tsx`:
    - Mobile-friendly vertical alignment & height (`max-h-[84dvh]`, `items-end sm:items-center` on `MemberDialog` with `rounded-t-2xl sm:rounded-[10px]`, `pt-4 sm:pt-[12vh]` on `CommandPalette`, `min-h-10` touch rows).

- [ ] **Step 4: Verify Task 3 + full layout/page tests and commit**
  Run: `Set-Location D:\AppCaNhan\apps\web; npx vitest run src/components/layout/app-shell.test.tsx src/components/layout/pomodoro-widget.test.tsx src/components/layout/command-palette.test.tsx src/components/auth/member-dialog.test.tsx src/app/page.test.tsx; npx tsc --noEmit`
  Expected: ALL PASS, 0 TS errors.
  Commit: `git add apps/web/src/components/layout/app-shell.tsx apps/web/src/components/layout/app-shell.test.tsx apps/web/src/components/layout/pomodoro-widget.tsx apps/web/src/components/layout/command-palette.tsx apps/web/src/components/auth/member-dialog.tsx; git commit -m "feat(ui): add mobile bottom navigation bar, More sheet, and touch-friendly dialogs"`

---

### Task 4: Mobile Responsive Work Views A (`NotesCalendarView` & `WeatherView`)

**Files:**
- Modify: `apps/web/src/components/work/notes-calendar-view.tsx`
- Modify: `apps/web/src/components/work/notes-calendar-view.test.tsx`
- Modify: `apps/web/src/components/work/weather-view.tsx`
- Modify: `apps/web/src/components/work/weather-view.test.tsx`

**Interfaces:**
- Consumes: existing `NotesCalendarViewProps` and `WeatherViewProps`.
- Produces:
  - In `NotesCalendarView`: `< xl` segmented pane switcher (`role="tablist"`, `aria-label="Chuyển giữa ghi chú và lịch"`) with tabs `"Ghi chú"` and `"Lịch"`, switching pane visibility via Tailwind responsive classes (`hidden xl:block` on inactive mobile pane so desktop 2-column grid is unchanged and state is preserved).
  - In `WeatherView`: mobile-only stacked 5-day forecast list (`sm:hidden`) paired with existing desktop table (`hidden sm:block`).

- [ ] **Step 1: Add failing mobile tests to `notes-calendar-view.test.tsx` and `weather-view.test.tsx`**
  - In `notes-calendar-view.test.tsx`:
    1. Renders mobile pane switcher (`Ghi chú` / `Lịch`) with `aria-selected="true"` on `Ghi chú` by default; clicking `Lịch` toggles `aria-selected="true"` on `Lịch` and sets `hidden xl:block` on the notes column.
    2. Deep-linking with `pendingAction="new-event"` or `initialSelectedDateMs` switches mobile pane to `Lịch`; deep-linking with `pendingAction="new-note"` or `initialSelectedNoteId` switches mobile pane to `Ghi chú` (Review Focus #4).
  - In `weather-view.test.tsx`:
    1. Renders mobile 5-day forecast card list (`data-testid="weather-mobile-forecast"`) alongside desktop forecast table with all 5 forecast days present and zero missing data.

- [ ] **Step 2: Run tests to verify new assertions fail**
  Run: `Set-Location D:\AppCaNhan\apps\web; npx vitest run src/components/work/notes-calendar-view.test.tsx src/components/work/weather-view.test.tsx`
  Expected: New assertions FAIL.

- [ ] **Step 3: Implement mobile optimizations in `notes-calendar-view.tsx` and `weather-view.tsx`**
  - `notes-calendar-view.tsx`:
    - Add `mobilePane` state (`"notes" | "calendar"`, default `"notes"`), `< xl` 2-tab segmented switcher showing note count & selected-day event count.
    - Auto-switch `mobilePane` inside deep-link effect (`noteId`/`new-note` → `"notes"`, `dateMs`/`new-event` → `"calendar"`) and when jumping to source note from an event (`setMobilePane("notes")`).
    - Apply `mobilePane === "notes" ? "space-y-4 xl:col-span-5" : "hidden space-y-4 xl:col-span-5 xl:block"` and mirror for calendar pane (`xl:col-span-7`).
    - Tighten mobile spacing (`p-3.5 sm:p-4`), wrap 7-day week view grid in `overflow-x-auto` (`min-w-[560px]`), use `min-h-[46px] sm:min-h-[68px]` on month day cells, make Event Create/Edit dialog bottom-sheet on mobile (`items-end sm:items-center`, `max-h-[88dvh] overflow-y-auto`, `rounded-t-2xl sm:rounded-[10px]`).
  - `weather-view.tsx`:
    - City preset strip: `flex flex-nowrap gap-2 overflow-x-auto pb-1 no-scrollbar sm:flex-wrap sm:pb-0` with `shrink-0` buttons.
    - KPI cards: tighter mobile padding (`p-3.5 sm:p-4`), responsive temperature size (`text-2xl sm:text-3xl`).
    - 5-day forecast: add `data-testid="weather-mobile-forecast"` vertical stacked rows (`divide-y divide-[var(--border)] sm:hidden`) and wrap desktop table in `hidden overflow-x-auto sm:block`.

- [ ] **Step 4: Verify tests and commit**
  Run: `Set-Location D:\AppCaNhan\apps\web; npx vitest run src/components/work/notes-calendar-view.test.tsx src/components/work/weather-view.test.tsx; npx tsc --noEmit`
  Expected: ALL PASS, 0 TS errors.
  Commit: `git add apps/web/src/components/work/notes-calendar-view.tsx apps/web/src/components/work/notes-calendar-view.test.tsx apps/web/src/components/work/weather-view.tsx apps/web/src/components/work/weather-view.test.tsx; git commit -m "feat(work): optimize Notes, Calendar, and Weather layouts for mobile screens"`

---

### Task 5: Mobile Responsive Work Views B (`WebcamView` & `ConverterView`)

**Files:**
- Modify: `apps/web/src/components/work/webcam-view.tsx`
- Modify: `apps/web/src/components/work/webcam-view.test.tsx`
- Modify: `apps/web/src/components/work/converter-view.tsx`
- Modify: `apps/web/src/components/work/converter-view.test.tsx`

**Interfaces:**
- Consumes: existing `WebcamView` and `ConverterView` contracts.
- Produces:
  - In `WebcamView`: `"Đổi camera"` toggle button switching `facingMode` (`"user"` ↔ `"environment"`) while updating camera stream cleanly (stopping prior stream, disabled while recording/counting down/starting).
  - In `ConverterView`: single-row horizontally scrollable 6-tab pill rail on `< sm`, keeping `sm:grid-cols-3 lg:grid-cols-6` on larger screens, plus mobile-friendly full-width action buttons.

- [ ] **Step 1: Add failing mobile tests to `webcam-view.test.tsx` and `converter-view.test.tsx`**
  - In `webcam-view.test.tsx`:
    1. Clicking `"Đổi camera"` toggles `facingMode` from `"user"` to `"environment"` and requests `getUserMedia` with `{ video: { facingMode: { ideal: "environment" } }, audio: false }` while stopping the previous stream; button is disabled while recording or counting down (Review Focus #5).
  - In `converter-view.test.tsx`:
    1. All 6 converter tabs render inside a scrollable tablist (`role="tablist"`) with `shrink-0` mobile support and switching tabs still works cleanly.

- [ ] **Step 2: Run tests to verify new assertions fail**
  Run: `Set-Location D:\AppCaNhan\apps\web; npx vitest run src/components/work/webcam-view.test.tsx src/components/work/converter-view.test.tsx`
  Expected: New test FAILS.

- [ ] **Step 3: Implement mobile optimizations in `webcam-view.tsx` and `converter-view.tsx`**
  - `webcam-view.tsx`:
    - Add `facingMode` state (`"user" | "environment"`, default `"user"`), preserve existing `deviceId` exact selection when user picks a specific device in the dropdown, and when clicking `"Đổi camera"` clear `selectedDeviceId`, toggle `facingMode`, and restart camera if active (reusing existing `startCamera` request-cancellation & stream-cleanup discipline!). Disable `"Đổi camera"` while `isStarting || isCountingDown || isRecording || isPreparingRecording`.
    - Portrait viewfinder on mobile: `aspect-[3/4] sm:aspect-video` on viewfinder container.
    - Mobile-friendly card padding (`p-3.5 sm:p-5`), responsive 2-col primary action layout on `< sm` (`grid grid-cols-2 gap-2 sm:flex sm:flex-wrap`), `h-10 sm:h-9` touch targets.
  - `converter-view.tsx`:
    - Change 6-tab bar container to `mt-4 flex gap-1 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-1 no-scrollbar sm:grid sm:grid-cols-3 lg:grid-cols-6` with `shrink-0 whitespace-nowrap` on each tab button.
    - Responsive card padding (`p-3.5 sm:p-5`), compact dropzone padding (`px-4 py-6 sm:px-6 sm:py-8`), full-width primary submit buttons on mobile (`w-full sm:w-auto h-10 sm:h-9`), ensure file queues and OCR preview wrap cleanly with zero horizontal overflow.

- [ ] **Step 4: Verify tests and commit**
  Run: `Set-Location D:\AppCaNhan\apps\web; npx vitest run src/components/work/webcam-view.test.tsx src/components/work/converter-view.test.tsx src/components/work/signature-pad.test.tsx; npx tsc --noEmit`
  Expected: ALL PASS, 0 TS errors.
  Commit: `git add apps/web/src/components/work/webcam-view.tsx apps/web/src/components/work/webcam-view.test.tsx apps/web/src/components/work/converter-view.tsx apps/web/src/components/work/converter-view.test.tsx; git commit -m "feat(work): optimize Webcam portrait camera switching and Converter mobile tabs"`

---

### Task 6: Mobile Responsive TOEIC Views (`EvalView`, `ExamNavigator`, `MistakeNotebookPanel`, `ProgressChartsPanel`, `VocabView`, `VocabIoModal`, `ListeningView`)

**Files:**
- Modify: `apps/web/src/components/toeic/eval-view.tsx`
- Modify: `apps/web/src/components/toeic/exam-navigator.tsx`
- Modify: `apps/web/src/components/toeic/mistake-notebook-panel.tsx`
- Modify: `apps/web/src/components/toeic/progress-charts-panel.tsx`
- Modify: `apps/web/src/components/toeic/vocab-view.tsx`
- Modify: `apps/web/src/components/toeic/vocab-io-modal.tsx`
- Modify: `apps/web/src/components/toeic/listening-view.tsx`
- Modify: `apps/web/src/components/toeic/listening-view.test.tsx`
- Modify: `apps/web/src/components/toeic/vocab-view.test.tsx`

**Interfaces:**
- Consumes: existing TOEIC component props and test queries (preserve all accessible names, roles, and test behavior).
- Produces:
  - In `ListeningView`: mobile-only collapsible `"Chọn bài nghe"` selector button (`aria-expanded`, `lg:hidden`) positioned above the Audio Player, toggling the drill list visibility on mobile while keeping the desktop 2-column sidebar (`lg:block`) always visible.
  - In `VocabView`: touch-safe flashcard pointer handler (ignores `pointerType === "touch"` for 3D tilt) + horizontally scrollable tier tab bar on `< sm`.

- [ ] **Step 1: Add failing mobile tests to `listening-view.test.tsx` and `vocab-view.test.tsx`**
  - In `listening-view.test.tsx`:
    1. Renders mobile collapsible drill picker toggle button (`name: /Chọn bài nghe/i`, `aria-expanded="false"` by default); clicking expands it (`aria-expanded="true"`), and selecting another drill collapses it back (`aria-expanded="false"`).
  - In `vocab-view.test.tsx`:
    1. Tier tablist renders all 5 tabs (`450`, `600`, `750`, `900+`, `Từ của tôi`) with `shrink-0` class inside a scrollable mobile container, and touch pointer move (`pointerType: "touch"`) does not throw or break card flip.

- [ ] **Step 2: Run tests to verify new assertions fail**
  Run: `Set-Location D:\AppCaNhan\apps\web; npx vitest run src/components/toeic/listening-view.test.tsx src/components/toeic/vocab-view.test.tsx`
  Expected: New assertions FAIL.

- [ ] **Step 3: Implement mobile refinements across TOEIC components**
  - `eval-view.tsx`:
    - Responsive padding (`p-3.5 sm:p-5`), horizontal scrollable sub-tabs on `< sm` (`flex overflow-x-auto no-scrollbar sm:inline-grid sm:grid-cols-3`) with `shrink-0`.
    - Compact mobile runner sticky bar (`top-13 lg:top-12`, tighter padding `p-3 sm:p-4`, single compact top row with `Câu X/Y` + timer + exit on mobile).
    - Touch-friendly A/B/C/D options (`min-h-12 px-3.5 py-3`), responsive Prev/Flag/Next action bar, bottom-sheet pre-submit confirmation modal on mobile.
  - `exam-navigator.tsx`:
    - Horizontal scrollable filter pills on `< sm`, `h-9 sm:h-8` question grid buttons.
  - `mistake-notebook-panel.tsx`:
    - Responsive padding (`p-3.5 sm:p-5`), horizontal scrollable filter pills on `< sm`, full-width review CTA on mobile (`w-full sm:w-auto h-10 sm:h-9`), `min-h-11` answer options.
  - `progress-charts-panel.tsx`:
    - Change KPI strip from `grid-cols-1` to `grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4`, tighter mobile card padding (`p-3.5 sm:p-4`), larger touch hit target on SVG data markers (`<circle r={12} fill="transparent">` or larger interactive area without altering existing `role="button"` accessible names).
  - `vocab-view.tsx` & `vocab-io-modal.tsx`:
    - Tier tab bar: `flex gap-1 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-1 no-scrollbar sm:inline-grid sm:grid-cols-5` with `shrink-0 whitespace-nowrap` buttons.
    - Skip 3D pointer tilt when `e.pointerType === "touch"`.
    - Flashcard padding `p-4 sm:p-6`, `min-h-[240px] sm:min-h-[270px]`, `min-h-12` SRS rating buttons (`Chưa nhớ` / `Hơi nhớ` / `Đã thuộc`), centered mobile prev/next bar.
    - Bottom-sheet mobile styling (`items-end sm:items-center`, `max-h-[88dvh] overflow-y-auto`, `rounded-t-2xl sm:rounded-[10px]`) on Add Custom Word modal and `VocabIoModal`.
  - `listening-view.tsx`:
    - Add `mobileDrillPickerOpen` state (`false` by default).
    - Reorder mobile DOM/flex order (`order-2 lg:order-1` for sidebar drill list + history; `order-1 lg:order-2` for player + dictation + MCQ) AND render a compact `lg:hidden` `"Chọn bài nghe"` collapsible header bar above the player that toggles the drill list cleanly and collapses upon drill selection!
    - Keep all existing desktop sidebar/history DOM present for `lg:` and jsdom tests without breaking `page.test.tsx` or `listening-view.test.tsx`.
    - Touch-friendly audio transport & MP3 Lab A–B controls (`h-10 sm:h-9`, clean wrapping, zero overflow at 360px).

- [ ] **Step 4: Verify all TOEIC tests & full suite and commit**
  Run: `Set-Location D:\AppCaNhan\apps\web; npx vitest run src/components/toeic/ src/app/page.test.tsx; npx tsc --noEmit`
  Expected: ALL PASS, 0 TS errors.
  Commit: `git add apps/web/src/components/toeic/; git commit -m "feat(toeic): optimize Eval, Mistake Notebook, Analytics, Vocab, and Listening for mobile"`
