# nook. — Mobile Auth Overhaul, Responsive Redesign & PWA Design Spec

**Date:** 2026-12-10  
**Scope:** Fix mobile Google sign-in failures across all mobile browsers/WebViews, redesign navigation and all 7 views to fit 360px–430px phone screens natively, and add installable PWA support (`manifest.ts`, PNG icons, safe-area viewport).  
**Stack Cost Constraint:** Strictly \$0/month (no paid services, no new runtime npm dependencies).

---

## 1. Goals, Non-Goals & Anti-Goals

### Goals
1. **Reliable Mobile Google Sign-In across all mobile browsers:**
   - Detect embedded in-app browsers (Zalo, Messenger, Facebook, Instagram, TikTok, Line, WeChat, Telegram, generic Android WebView) and show a clear Vietnamese guide to open in Safari/Chrome with 1-tap **Sao chép đường dẫn** and (on Android) **Mở bằng trình duyệt ngoài**.
   - Add `Cross-Origin-Opener-Policy: same-origin-allow-popups` response header in Next.js config so `signInWithPopup` works smoothly on mobile Safari, Chrome, and Brave.
   - Pre-wire validated `/__/auth/:path*` and `/__/firebase/init.json` reverse-proxy rewrites in `next.config.ts` (without changing active `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, preventing `redirect_uri_mismatch`).
   - Handle `getRedirectResult(auth)` properly alongside `onAuthStateChanged` without flashing `signed_out` before redirect settles.
   - Automatically fall back from `signInWithPopup` to `signInWithRedirect` when popup is blocked or unsupported (`auth/popup-blocked`, `auth/operation-not-supported-in-this-environment`, `auth/web-storage-unsupported`), AND expose an explicit 1-tap **"Đăng nhập chuyển trang"** fallback button on `LoginScreen`.
   - Track a timestamped `sessionStorage` pending-redirect marker so silent third-party-storage bounce-backs (Safari ITP / Brave Shields / Private Mode) and premature mobile popup auto-closes (`< 1500ms`) surface actionable Vietnamese recovery hints instead of silent nothingness.
2. **Installable Mobile PWA ("Thêm vào màn hình chính"):**
   - Standard Next.js `app/manifest.ts` (`display: "standalone"`, `short_name: "nook."`, monochrome theme/background colors) + crisp `192×192`, `512×512`, and maskable `512×512` PNG icons generated from `icon.svg`.
   - `export const viewport: Viewport` with `viewportFit: "cover"` and light/dark `themeColor`, plus `appleWebApp` metadata.
   - Touch-friendly CSS (`overflow-x: clip`, safe-area inset helpers, 16px input font-size on `< 640px` to prevent iOS auto-zoom, `@media (hover: none)` hover-lift suppression, coarse-pointer/narrow-screen low-power static `ParticleCanvas`).
3. **Thumb-First Mobile UI across Navigation Shell & All 7 Views:**
   - Desktop layout (`lg:` / `xl:`) remains intact and unchanged.
   - Mobile (`< lg`): Fixed bottom navigation bar with 5 crisp monochrome tabs (`Ghi chú`, `Đánh giá`, `Từ vựng`, `Nghe`, `Thêm`) + live badges + safe-area bottom padding, opening a clean **"Thêm"** bottom sheet for `Thời tiết`, `Webcam`, `Chuyển đổi file`, account card, `Thành viên` (owner only), `Đăng xuất`, and optional 1-tap **"Cài lên màn hình chính"** when the browser emits `beforeinstallprompt`.
   - Slim, uncrowded mobile top bar (`h-13 lg:h-12`), safe-area mobile dialogs/popovers (`PomodoroWidget`, `CommandPalette`, `MemberDialog`, Event modal, `VocabIoModal`, Add Word modal).
   - Dedicated mobile ergonomic layouts across all 7 views (`NotesCalendarView`, `WeatherView`, `WebcamView`, `ConverterView`, `EvalView` + `ExamNavigator` + `MistakeNotebookPanel` + `ProgressChartsPanel`, `VocabView`, `ListeningView`).

### Non-Goals
- No changes to Firestore security rules (`firebase/firestore.rules`) or data schemas.
- No offline-first service worker caching (keeps Firebase Auth/Firestore & live API responses fresh and avoids stale-bundle bugs).
- No native iOS/Android wrappers.

### Anti-Goals
- Never break desktop (`>= 1024px`) layout, keyboard shortcuts (`Ctrl+K`, `Ctrl+S`), or any of the existing 338 tests.
- Never show gradients, emojis, or technical jargon (`Firebase`, `OAuth`, `WebView`, `ITP`, `COOP`, `PWA`, `SDK`, `popup`) in visible Vietnamese UI copy where plain Vietnamese works better (exception: familiar user terms like `Safari`, `Chrome`, `Zalo`, `Messenger`, `Google`, `TOEIC`, `PDF`, `Word`, `MP3`, `CSV`, `Anki`, `Webcam`, `Pomodoro`).
- Never change `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` blindly in client code without OAuth redirect URI registration.

---

## 2. Approaches Considered

1. **Approach A — Comprehensive Mobile Auth + Thumb-First Bottom Nav + Responsive 7-View Pass + PWA (Selected):**
   - Covers every mobile auth failure path cleanly without requiring immediate Google Cloud Console edits (while pre-wiring `/__/auth/*` rewrites for future same-origin option), introduces a native-feeling bottom tab bar + "Thêm" sheet on `< lg`, optimizes all 7 views for 360px–430px screens, and adds manifest + 192/512 PNG icons.
2. **Approach B — Hamburger Drawer Tweaks + Redirect-Only Auth (Rejected):**
   - Leaves top-left drawer awkward for one-handed phone use and breaks iOS Safari / Brave login if redirect-only hits cross-origin ITP without OAuth Console changes.
3. **Approach C — Separate Mobile Route Tree (`/m/*`) (Rejected):**
   - Duplicates 7 feature views, splits state/deep-links, and doubles maintenance burden.

---

## 3. Global Constraints
- Flat monochrome Zinc aesthetic (`--bg`, `--surface`, `--surface-muted`, `--border`, `--text`, `--accent`, status tokens only); **zero gradients**, **zero emojis**, Lucide icons `strokeWidth={1.65}`–`1.75`.
- Natural Vietnamese user-facing copy free of internal technical jargon (`Firebase`, `Firestore`, `OAuth`, `COOP`, `ITP`, `WebView`, `SDK`, `API`, `Vercel`, `Render`, `Gemini`).
- Preserve existing desktop (`lg:` / `xl:`) UX and all 338 existing Vitest tests (note `page.test.tsx` queries desktop sidebar buttons `/^Luyện nghe$/i`, `/^Đánh giá năng lực$/i`, `"Webcam"` — mobile bottom nav uses concise labels `Ghi chú`, `Đánh giá`, `Từ vựng`, `Nghe`, `Thêm` so there is zero accessible-name collision!).
- Preserve all existing `useAuth()` mocks across 9 test files: new `AuthContextValue` fields (`signInWithGoogleRedirect`, `inAppBrowserName`, `mobilePlatform`) are always populated by `AuthProvider` and safely guarded in consumers.
- Zero new runtime dependencies in `apps/web/package.json`.
- Zero edits to `firebase/firestore.rules`.
- Local repo strictly under `D:\AppCaNhan`.
