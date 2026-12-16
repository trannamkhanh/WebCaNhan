"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  Copy,
  ExternalLink,
  FolderKanban,
  GitBranch,
  GraduationCap,
  Layers,
  Loader2,
  LogOut,
  Mail,
  Moon,
  RotateCw,
  ShieldAlert,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Timer,
  Video,
  Wrench,
} from "lucide-react";
import { ThemePresetButton } from "@/components/layout/theme-preset-button";
import { useTheme } from "@/components/layout/theme-provider";
import { InstallAppModal } from "@/components/pwa/install-app-modal";
import { ParticleCanvas } from "@/components/ui/particle-canvas";
import { buildAndroidExternalBrowserUrl } from "@/lib/auth/browser-env";
import { useAuth } from "./auth-provider";
import { EmailAuthModal, type EmailAuthMode } from "./email-auth-modal";

type PreviewTabId = "today" | "projects" | "toeic" | "tools";

interface PreviewTask {
  id: string;
  label: string;
  time: string;
  done: boolean;
}

const INITIAL_PREVIEW_TASKS: PreviewTask[] = [
  {
    id: "t1",
    label: "Chốt sơ đồ kiến trúc chương 2 đồ án",
    time: "14:00",
    done: true,
  },
  {
    id: "t2",
    label: "Luyện 10 câu Part 5 ngữ pháp từ loại",
    time: "20:30",
    done: false,
  },
  {
    id: "t3",
    label: "Nén PDF báo cáo tiến độ tuần 6",
    time: "21:30",
    done: false,
  },
];

const PREVIEW_TABS: {
  id: PreviewTabId;
  label: string;
  meta: string;
  dotVar: string;
  activeDotVar: string;
  bentoClass: string;
}[] = [
  {
    id: "today",
    label: "Hôm nay",
    meta: "3 việc",
    dotVar: "var(--dot-today)",
    activeDotVar: "var(--dot-today)",
    bentoClass: "bento-cream",
  },
  {
    id: "projects",
    label: "Đồ án cá nhân",
    meta: "Tự đặt",
    dotVar: "var(--dot-projects)",
    activeDotVar: "var(--w-crimson-dot-on)",
    bentoClass: "bento-crimson",
  },
  {
    id: "toeic",
    label: "TOEIC",
    meta: "750+",
    dotVar: "var(--dot-eval)",
    activeDotVar: "var(--dot-eval)",
    bentoClass: "bento-lavender",
  },
  {
    id: "tools",
    label: "Tiện ích",
    meta: "7 công cụ",
    dotVar: "var(--dot-converter)",
    activeDotVar: "var(--dot-converter)",
    bentoClass: "bento-forest-soft",
  },
];

const TOEIC_SKILLS = [
  { label: "Nghe hiểu", value: 78 },
  { label: "Ngữ pháp", value: 70 },
  { label: "Từ vựng", value: 84 },
  { label: "Đọc hiểu", value: 74 },
];

const COUNTDOWN_DOTS = Array.from({ length: 14 }, (_, index) => index < 9);

function GoogleGlyph() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="ui-btn-glyph h-4 w-4 shrink-0"
      fill="none"
    >
      <path
        d="M21.35 12.23c0-.72-.06-1.41-.18-2.08H12v3.94h5.25a4.49 4.49 0 0 1-1.95 2.95v2.45h3.15c1.84-1.7 2.9-4.2 2.9-7.26Z"
        fill="currentColor"
        opacity="0.88"
      />
      <path
        d="M12 21.75c2.63 0 4.84-.87 6.45-2.36l-3.15-2.45c-.87.58-1.99.93-3.3.93-2.54 0-4.69-1.71-5.46-4.02H3.28v2.52A9.75 9.75 0 0 0 12 21.75Z"
        fill="currentColor"
        opacity="0.72"
      />
      <path
        d="M6.54 13.85a5.86 5.86 0 0 1 0-3.7V7.63H3.28a9.76 9.76 0 0 0 0 8.74l3.26-2.52Z"
        fill="currentColor"
        opacity="0.58"
      />
      <path
        d="M12 6.13c1.43 0 2.71.49 3.72 1.46l2.79-2.79C16.83 3.24 14.63 2.25 12 2.25a9.75 9.75 0 0 0-8.72 5.38l3.26 2.52C7.31 7.84 9.46 6.13 12 6.13Z"
        fill="currentColor"
      />
    </svg>
  );
}

function BentoDotsCluster() {
  return (
    <span aria-hidden="true" className="inline-flex items-center gap-1">
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: "var(--dot-today)" }}
      />
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: "var(--dot-projects)" }}
      />
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: "var(--dot-eval)" }}
      />
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: "var(--dot-converter)" }}
      />
    </span>
  );
}

function SunArcGlyph() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 48 26"
      className="h-6 w-11 shrink-0"
      fill="none"
    >
      <path
        d="M6 22 A18 18 0 0 1 42 22"
        stroke="currentColor"
        strokeOpacity="0.22"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M6 22 A18 18 0 0 1 32 7"
        stroke="var(--dot-weather)"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <circle cx="32" cy="7" r="3" fill="var(--dot-weather)" />
    </svg>
  );
}

export function LoginScreen() {
  const { theme, toggleTheme } = useTheme();
  const {
    status,
    user,
    errorMessage,
    signInWithGoogle,
    signInWithGoogleRedirect,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    signOutUser,
    enterDemoPreview,
    inAppBrowserName,
    mobilePlatform,
  } = useAuth();
  const [submittingMode, setSubmittingMode] = useState<
    "popup" | "redirect" | null
  >(null);
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [emailModalMode, setEmailModalMode] = useState<EmailAuthMode>("signin");
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<
    (Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
    }) | null
  >(null);
  const [installingApp, setInstallingApp] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [clipboardFallbackUrl, setClipboardFallbackUrl] = useState<
    string | null
  >(null);
  const copyTimerRef = useRef<number | null>(null);

  // Interactive landing preview state (purely client-side visual preview)
  const [previewTab, setPreviewTab] = useState<PreviewTabId>("today");
  const [previewTasks, setPreviewTasks] = useState<PreviewTask[]>(
    INITIAL_PREVIEW_TASKS
  );
  const [flashcardFlipped, setFlashcardFlipped] = useState(false);
  const [pomodoroActive, setPomodoroActive] = useState(false);

  useEffect(() => {
    const onBeforeInstallPrompt = (event: Event) => {
      const promptEvt = event as Event & {
        prompt?: () => Promise<void>;
        userChoice?: Promise<{ outcome: "accepted" | "dismissed" }>;
      };
      if (typeof promptEvt.prompt === "function") {
        event.preventDefault();
        setDeferredInstallPrompt(
          promptEvt as Event & {
            prompt: () => Promise<void>;
            userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
          }
        );
      }
    };
    const onAppInstalled = () => {
      setDeferredInstallPrompt(null);
      setInstallingApp(false);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const handleTriggerNativeInstall = async () => {
    const promptEvt = deferredInstallPrompt;
    if (!promptEvt || installingApp) return;
    setInstallingApp(true);
    try {
      await promptEvt.prompt();
      await promptEvt.userChoice;
    } catch {
      // Ignore prompt cancellation.
    } finally {
      setDeferredInstallPrompt(null);
      setInstallingApp(false);
    }
  };

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  const submitting = submittingMode !== null;

  const handleGoogleSignIn = async () => {
    setSubmittingMode("popup");
    try {
      await signInWithGoogle();
    } finally {
      setSubmittingMode(null);
    }
  };

  const handleGoogleRedirectSignIn = async () => {
    if (!signInWithGoogleRedirect) return;
    setSubmittingMode("redirect");
    try {
      await signInWithGoogleRedirect();
    } finally {
      setSubmittingMode(null);
    }
  };

  const handleCopyUrl = async () => {
    const currentUrl =
      typeof window !== "undefined" ? window.location.href : "";
    if (!currentUrl) return;

    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(currentUrl);
        setClipboardFallbackUrl(null);
        setCopiedUrl(true);
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = window.setTimeout(() => {
          setCopiedUrl(false);
          copyTimerRef.current = null;
        }, 2000);
        return;
      }
    } catch {
      // Fall back to inline copyable field when Clipboard API is restricted.
    }

    setCopiedUrl(false);
    setClipboardFallbackUrl(currentUrl);
  };

  const togglePreviewTask = (taskId: string) => {
    setPreviewTasks((prev) =>
      prev.map((task) =>
        task.id === taskId ? { ...task, done: !task.done } : task
      )
    );
  };

  const openEmailModal = (mode: EmailAuthMode) => {
    setEmailModalMode(mode);
    setEmailModalOpen(true);
  };

  const canUseEmailAuth = Boolean(
    signInWithEmail && signUpWithEmail && sendPasswordReset
  );

  const remainingPreviewCount = previewTasks.filter((t) => !t.done).length;
  const currentUrl = typeof window !== "undefined" ? window.location.href : "";
  const androidExternalBrowserUrl =
    inAppBrowserName && mobilePlatform === "android"
      ? buildAndroidExternalBrowserUrl(currentUrl)
      : null;

  // Compact centered Bento status shell for non-signed-out states (avoids landing flash on reload)
  if (status !== "signed_out") {
    return (
      <div className="relative flex min-h-[100dvh] flex-col items-center justify-center bg-[var(--bg)] px-4 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))] text-[var(--text)]">
        <ParticleCanvas intensity="full" />

        <div className="fixed right-4 top-[max(1rem,env(safe-area-inset-top))] z-20 flex items-center gap-2 sm:right-6 sm:top-6">
          <ThemePresetButton compact rounded="full" />
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={
              theme === "dark"
                ? "Chuyển sang giao diện sáng"
                : "Chuyển sang giao diện tối"
            }
            title={theme === "dark" ? "Giao diện sáng" : "Giao diện tối"}
            className="ui-btn-outline h-10 w-10 rounded-full p-0 sm:h-9 sm:w-9"
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4" strokeWidth={1.7} />
            ) : (
              <Moon className="h-4 w-4" strokeWidth={1.7} />
            )}
          </button>
        </div>

        <main className="relative z-10 w-full max-w-md">
          <div className="bento-tile rounded-[26px] border border-[var(--border-strong)] bg-[var(--surface)] p-7 sm:p-8">
            <div className="mb-5 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="font-editorial text-[26px] font-bold tracking-[-0.04em] text-[var(--text)]">
                  nook<span className="text-[var(--text-subtle)]">.</span>
                </div>
                <BentoDotsCluster />
              </div>
              <span className="rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                Không gian riêng
              </span>
            </div>

            {status === "loading" && (
              <div className="space-y-4 py-4">
                <div className="flex items-center gap-2.5 text-sm text-[var(--text-muted)]">
                  <Loader2
                    className="h-4 w-4 animate-spin text-[var(--text)]"
                    strokeWidth={1.7}
                  />
                  <span>Đang kiểm tra phiên đăng nhập...</span>
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-subtle)]">
                  Vui lòng chờ trong giây lát để xác nhận quyền truy cập không
                  gian làm việc.
                </p>
              </div>
            )}

            {status === "unconfigured" && (
              <div className="space-y-5">
                <div className="bento-cream flex items-start gap-3 rounded-2xl p-3.5">
                  <SlidersHorizontal
                    className="mt-0.5 h-4 w-4 shrink-0"
                    strokeWidth={1.7}
                  />
                  <div className="bento-muted space-y-1 text-xs leading-relaxed">
                    <p className="font-semibold text-[var(--w-cream-ink)]">
                      Chưa cấu hình biến môi trường đăng nhập
                    </p>
                    <p>
                      Ứng dụng đang thiếu thông tin kết nối tài khoản trong tệp
                      cấu hình cục bộ. Bạn có thể bổ sung tệp{" "}
                      <code className="rounded bg-[var(--surface)] px-1 py-0.5 font-mono text-[11px] text-[var(--text)]">
                        .env.local
                      </code>{" "}
                      hoặc xem trước giao diện ngay bên dưới.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={enterDemoPreview}
                  className="ui-btn-cta h-11 w-full px-5 text-sm"
                >
                  <span>Xem thử giao diện</span>
                  <ArrowRight
                    className="ui-btn-arrow h-4 w-4"
                    strokeWidth={1.8}
                  />
                </button>
              </div>
            )}

            {status === "denied" && (
              <div className="space-y-5">
                <div
                  role="alert"
                  className="flex items-start gap-3 rounded-2xl border p-3.5"
                  style={{
                    backgroundColor: "var(--status-warn-bg)",
                    borderColor: "var(--status-warn-border)",
                  }}
                >
                  <ShieldAlert
                    className="mt-0.5 h-4 w-4 shrink-0"
                    style={{ color: "var(--status-warn)" }}
                    strokeWidth={1.7}
                  />
                  <div className="min-w-0 space-y-1.5 text-xs leading-relaxed">
                    <p
                      className="font-semibold"
                      style={{ color: "var(--status-warn)" }}
                    >
                      Tài khoản chưa được cấp quyền truy cập
                    </p>
                    {user?.email && (
                      <p className="break-all font-mono text-[12px] text-[var(--text)]">
                        {user.email}
                      </p>
                    )}
                    <p className="text-[var(--text-muted)]">
                      {errorMessage ||
                        "Địa chỉ Gmail này đang chờ chủ không gian thêm vào danh sách thành viên được phép truy cập."}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    void signOutUser();
                  }}
                  className="ui-btn-outline h-11 w-full rounded-full px-4 text-sm"
                >
                  <LogOut className="h-4 w-4" strokeWidth={1.7} />
                  <span>Đăng xuất</span>
                </button>
              </div>
            )}
          </div>
        </main>
      </div>
    );
  }

  // Signed-out Landing Page: Mẫu 2 — Yasir Crisp Browser Stage + Flat Bento Palette + Single-Viewport Fit
  return (
    <div className="relative flex min-h-[100dvh] flex-col bg-[var(--bg)] px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] text-[var(--text)] sm:px-6 lg:px-8">
      <ParticleCanvas intensity="full" />

      <div className="relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col">
        {/* Minimal Floating Capsule Navbar */}
        <header className="flex items-center justify-between gap-3 py-1.5 sm:py-2">
          <div className="flex items-center gap-2.5">
            <span className="font-editorial text-[22px] font-bold tracking-[-0.04em] text-[var(--text)] sm:text-[24px]">
              nook<span className="text-[var(--text-subtle)]">.</span>
            </span>
            <span className="hidden items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 sm:inline-flex">
              <BentoDotsCluster />
            </span>
          </div>

          <nav
            aria-label="Khám phá không gian"
            className="hidden items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] p-1 md:flex"
          >
            {PREVIEW_TABS.map((tab) => {
              const active = previewTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPreviewTab(tab.id)}
                  aria-pressed={active}
                  className={`ui-btn-pill px-3.5 py-1 text-xs ${
                    active
                      ? `${tab.bentoClass} font-semibold`
                      : "border-transparent bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full"
                    style={{
                      backgroundColor: active ? tab.activeDotVar : tab.dotVar,
                    }}
                  />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <ThemePresetButton compact rounded="full" />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                theme === "dark"
                  ? "Chuyển sang giao diện sáng"
                  : "Chuyển sang giao diện tối"
              }
              title={theme === "dark" ? "Giao diện sáng" : "Giao diện tối"}
              className="ui-btn-outline group h-9 w-9 rounded-full p-0"
            >
              {theme === "dark" ? (
                <Sun
                  className="h-4 w-4 transition-transform duration-200 group-hover:rotate-12"
                  strokeWidth={1.7}
                />
              ) : (
                <Moon
                  className="h-4 w-4 transition-transform duration-200 group-hover:-rotate-12"
                  strokeWidth={1.7}
                />
              )}
            </button>

            {canUseEmailAuth && (
              <button
                type="button"
                onClick={() => openEmailModal("signup")}
                disabled={submitting}
                className="ui-btn-outline hidden h-9 rounded-full px-3.5 text-xs sm:inline-flex"
              >
                <span>Đăng ký</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                void handleGoogleSignIn();
              }}
              disabled={submitting}
              className="ui-btn-cta h-9 px-4 text-xs"
            >
              <span>Đăng nhập</span>
              <ArrowRight
                className="ui-btn-arrow h-3.5 w-3.5"
                strokeWidth={1.9}
              />
            </button>
          </div>
        </header>

        <main className="my-auto flex flex-col items-center py-2 sm:py-3">
          {/* Crisp Centered Two-Tone Hero */}
          <div className="mx-auto flex w-full max-w-4xl flex-col items-center text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-0.5 text-[11px] text-[var(--text-muted)]">
              <BentoDotsCluster />
              <span className="font-mono font-semibold text-[var(--text)]">
                nook.
              </span>
              <span aria-hidden="true">·</span>
              <span>Không gian làm việc &amp; luyện thi riêng tư</span>
            </div>

            <h1 className="font-editorial mt-3 text-[28px] leading-[1.1] font-bold tracking-[-0.036em] sm:text-[36px] lg:text-[42px] lg:leading-[1.08]">
              <span className="text-[var(--text-muted)]">
                Mọi đầu việc hàng ngày,
              </span>
              <br />
              <span className="text-[var(--text)]">
                gói gọn trong một góc bàn làm việc.
              </span>
            </h1>

            <p className="mt-2.5 max-w-2xl text-xs leading-relaxed text-[var(--text-muted)] sm:text-sm">
              Ghi chú tự nhận lịch, theo dõi đồ án cá nhân cùng GitHub, lộ trình
              ôn luyện TOEIC 4 kỹ năng và bộ tiện ích xử lý tài liệu ngay trên
              trình duyệt.
            </p>

            {/* In-App Browser Warning & Auth Error Alerts (always above the fold) */}
            {(inAppBrowserName || errorMessage) && (
              <div className="mt-3.5 w-full max-w-md space-y-2.5 text-left">
                {inAppBrowserName && (
                  <div
                    role="alert"
                    className="space-y-3 rounded-2xl border p-4"
                    style={{
                      backgroundColor: "var(--status-warn-bg)",
                      borderColor: "var(--status-warn-border)",
                    }}
                  >
                    <div className="flex items-start gap-3">
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0"
                        style={{ color: "var(--status-warn)" }}
                        strokeWidth={1.7}
                      />
                      <div className="min-w-0 space-y-1 text-xs leading-relaxed">
                        <p
                          className="font-semibold"
                          style={{ color: "var(--status-warn)" }}
                        >
                          Đang mở trong {inAppBrowserName}
                        </p>
                        <p className="text-[var(--text-muted)]">
                          Ứng dụng này không hỗ trợ đăng nhập Google trực tiếp.
                          Hãy sao chép đường dẫn và mở bằng Safari hoặc Chrome.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <button
                        type="button"
                        onClick={() => {
                          void handleCopyUrl();
                        }}
                        className="ui-btn-outline h-10 flex-1 rounded-xl px-3.5 text-xs"
                      >
                        {copiedUrl ? (
                          <>
                            <Check
                              className="h-3.5 w-3.5 shrink-0"
                              strokeWidth={1.7}
                            />
                            <span>Đã sao chép đường dẫn</span>
                          </>
                        ) : (
                          <>
                            <Copy
                              className="h-3.5 w-3.5 shrink-0"
                              strokeWidth={1.7}
                            />
                            <span>Sao chép đường dẫn</span>
                          </>
                        )}
                      </button>

                      {androidExternalBrowserUrl && (
                        <a
                          href={androidExternalBrowserUrl}
                          className="ui-btn-outline h-10 flex-1 rounded-xl px-3.5 text-xs"
                        >
                          <ExternalLink
                            className="h-3.5 w-3.5 shrink-0"
                            strokeWidth={1.7}
                          />
                          <span>Mở bằng trình duyệt ngoài</span>
                        </a>
                      )}
                    </div>

                    {clipboardFallbackUrl && (
                      <div className="space-y-1.5">
                        <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                          Trình duyệt không hỗ trợ sao chép tự động. Hãy chạm
                          vào ô bên dưới để chọn và sao chép đường dẫn:
                        </p>
                        <input
                          type="text"
                          readOnly
                          value={clipboardFallbackUrl}
                          aria-label="Đường dẫn trang web"
                          onFocus={(e) => e.currentTarget.select()}
                          onClick={(e) => e.currentTarget.select()}
                          className="ui-input h-10 px-2.5 font-mono text-[11px]"
                        />
                      </div>
                    )}
                  </div>
                )}

                {errorMessage && (
                  <div
                    role="alert"
                    className="rounded-2xl border px-4 py-3 text-xs leading-relaxed"
                    style={{
                      backgroundColor: "var(--status-err-bg)",
                      borderColor: "var(--status-err-border)",
                      color: "var(--status-err)",
                    }}
                  >
                    {errorMessage}
                  </div>
                )}
              </div>
            )}

            {/* Primary Tactile CTA Buttons */}
            <div className="mt-4 flex w-full flex-col items-center justify-center gap-2 sm:w-auto sm:flex-row sm:gap-2.5">
              <button
                type="button"
                onClick={() => {
                  void handleGoogleSignIn();
                }}
                disabled={submitting}
                className="ui-btn-cta h-11 w-full px-5 text-sm sm:w-auto"
              >
                {submittingMode === "popup" ? (
                  <>
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      strokeWidth={1.8}
                    />
                    <span>Đang mở đăng nhập...</span>
                  </>
                ) : (
                  <>
                    <GoogleGlyph />
                    <span>Tiếp tục với Google</span>
                    <ArrowRight
                      className="ui-btn-arrow h-4 w-4"
                      strokeWidth={1.9}
                    />
                  </>
                )}
              </button>

              {canUseEmailAuth && (
                <button
                  type="button"
                  onClick={() => openEmailModal("signin")}
                  disabled={submitting}
                  className="ui-btn-outline h-11 w-full rounded-full px-5 text-xs sm:w-auto sm:text-sm"
                >
                  <Mail className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                  <span>Dùng Email &amp; Mật khẩu</span>
                </button>
              )}

              {!canUseEmailAuth && signInWithGoogleRedirect && (
                <button
                  type="button"
                  onClick={() => {
                    void handleGoogleRedirectSignIn();
                  }}
                  disabled={submitting}
                  className="ui-btn-outline h-11 w-full rounded-full px-5 text-xs sm:w-auto"
                >
                  {submittingMode === "redirect" ? (
                    <>
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        strokeWidth={1.7}
                      />
                      <span>Hoặc đăng nhập chuyển trang</span>
                    </>
                  ) : (
                    <>
                      <span>Hoặc đăng nhập chuyển trang</span>
                      <ArrowRight
                        className="ui-btn-arrow h-3.5 w-3.5 opacity-60"
                        strokeWidth={1.7}
                      />
                    </>
                  )}
                </button>
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11.5px] text-[var(--text-subtle)]">
              <span>
                Tự đăng ký miễn phí · 5 lượt AI/ngày cho tài khoản thường.
              </span>
              {canUseEmailAuth && signInWithGoogleRedirect && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      void handleGoogleRedirectSignIn();
                    }}
                    disabled={submitting}
                    className="inline-flex items-center gap-1 font-medium text-[var(--text-muted)] underline-offset-4 transition-colors hover:text-[var(--text)] hover:underline disabled:opacity-45"
                  >
                    {submittingMode === "redirect" && (
                      <Loader2
                        className="h-3 w-3 animate-spin"
                        strokeWidth={1.8}
                      />
                    )}
                    <span>Hoặc đăng nhập chuyển trang</span>
                  </button>
                </>
              )}
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setInstallModalOpen(true)}
                className="inline-flex items-center gap-1 font-medium text-[var(--text-muted)] underline-offset-4 transition-colors hover:text-[var(--text)] hover:underline"
              >
                <Smartphone className="h-3 w-3 shrink-0" strokeWidth={1.8} />
                <span>Tải app (Android / iOS)</span>
              </button>
            </div>
          </div>

          {/* Signature Browser-Framed Interactive Bento Workspace Stage */}
          <section
            aria-label="Xem trước không gian làm việc nook"
            className="mt-4 w-full rounded-[24px] border border-[var(--border-strong)] bg-[var(--surface-muted)] p-1.5 sm:mt-5 sm:p-2"
          >
            <div className="overflow-hidden rounded-[18px] border border-[var(--border)] bg-[var(--bg)]">
              {/* Minimal Browser Window Bar */}
              <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-3.5 py-2">
                <div className="flex items-center gap-1.5" aria-hidden="true">
                  <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[var(--border-strong)]" />
                </div>

                <div className="truncate rounded-full border border-[var(--border)] bg-[var(--bg)] px-3 py-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                  nookdesk.app
                </div>

                <span className="hidden text-[11px] font-medium text-[var(--text-subtle)] sm:inline">
                  Bấm thử các thẻ bên dưới
                </span>
              </div>

              {/* Embedded Interactive Workspace (Matches nook. Mẫu A Sidebar + Bento Tiles) */}
              <div className="grid grid-cols-1 gap-2.5 p-2.5 sm:p-3 md:grid-cols-12">
                {/* Mini Floating Bento Sidebar */}
                <aside className="rounded-[16px] border border-[var(--border)] bg-[var(--surface)] p-2 md:col-span-3 md:p-2.5">
                  <div className="mb-2 hidden items-center justify-between px-2 md:flex">
                    <span className="font-editorial text-sm font-bold tracking-[-0.04em] text-[var(--text)]">
                      nook<span className="text-[var(--text-subtle)]">.</span>
                    </span>
                    <span className="rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                      Ctrl K
                    </span>
                  </div>

                  <div
                    role="tablist"
                    aria-label="Phân hệ xem trước"
                    className="no-scrollbar flex gap-1.5 overflow-x-auto md:flex-col md:overflow-visible"
                  >
                    {PREVIEW_TABS.map((tab) => {
                      const active = previewTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setPreviewTab(tab.id)}
                          className={`flex shrink-0 items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-all duration-150 md:w-full ${
                            active
                              ? `${tab.bentoClass} font-semibold md:translate-x-0.5`
                              : "border-transparent bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)] md:hover:translate-x-0.5"
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <span
                              aria-hidden="true"
                              className="h-2 w-2 rounded-full"
                              style={{
                                backgroundColor: active
                                  ? tab.activeDotVar
                                  : tab.dotVar,
                              }}
                            />
                            <span>{tab.label}</span>
                          </span>
                          <span className="font-mono text-[10px] opacity-75">
                            {tab.meta}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </aside>

                {/* Live Interactive Bento Tiles Canvas */}
                <div className="space-y-2.5 md:col-span-9 md:min-h-[248px]">
                  {previewTab === "today" && (
                    <>
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        {/* Bento Cream: Interactive Checklist */}
                        <div className="bento-tile bento-cream p-3.5 sm:col-span-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Calendar className="h-4 w-4" strokeWidth={1.7} />
                              <span className="text-sm font-bold">
                                Việc cần làm hôm nay
                              </span>
                            </div>
                            <span className="bento-muted font-mono text-xs font-medium">
                              Còn {remainingPreviewCount} việc
                            </span>
                          </div>

                          <div className="mt-2.5 space-y-1.5">
                            {previewTasks.map((task) => (
                              <button
                                key={task.id}
                                type="button"
                                onClick={() => togglePreviewTask(task.id)}
                                aria-pressed={task.done}
                                className="ui-option-hover flex w-full items-center justify-between gap-3 px-2.5 py-1.5 text-left text-xs text-[var(--text)]"
                              >
                                <span className="flex min-w-0 items-center gap-2.5">
                                  <span
                                    aria-hidden="true"
                                    className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors"
                                    style={{
                                      borderColor: task.done
                                        ? "var(--status-ok)"
                                        : "var(--border-strong)",
                                      backgroundColor: task.done
                                        ? "var(--status-ok-bg)"
                                        : "transparent",
                                      color: "var(--status-ok)",
                                    }}
                                  >
                                    {task.done && (
                                      <Check
                                        className="h-3 w-3"
                                        strokeWidth={2.5}
                                      />
                                    )}
                                  </span>
                                  <span
                                    className={`truncate ${
                                      task.done
                                        ? "line-through opacity-55"
                                        : "font-medium"
                                    }`}
                                  >
                                    {task.label}
                                  </span>
                                </span>
                                <span className="shrink-0 font-mono text-[11px] text-[var(--text-subtle)]">
                                  {task.time}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Bento Sky: Weather Snapshot */}
                        <div className="bento-tile-interactive bento-sky flex flex-col justify-between p-3.5">
                          <div className="bento-muted font-mono text-[11px] uppercase tracking-wide">
                            Thời tiết · Đà Nẵng
                          </div>
                          <div className="my-2 flex items-end justify-between gap-2">
                            <span className="font-editorial text-3xl font-bold tabular-nums">
                              26°C
                            </span>
                            <SunArcGlyph />
                          </div>
                          <div className="bento-muted text-xs">
                            Mưa phùn nhẹ · Độ ẩm 84%
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {/* Bento Lavender: TOEIC Progress */}
                        <div className="bento-tile-interactive bento-lavender p-3.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="flex items-center gap-1.5 font-bold">
                              <GraduationCap
                                className="h-3.5 w-3.5"
                                strokeWidth={1.8}
                              />
                              <span>Tiến độ TOEIC mục tiêu 750</span>
                            </span>
                            <span className="font-mono font-bold tabular-nums">
                              745 / 990
                            </span>
                          </div>
                          <div
                            className="mt-2.5 h-2 w-full overflow-hidden rounded-full"
                            style={{
                              backgroundColor: "var(--w-lavender-bar-bg)",
                            }}
                          >
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: "75%",
                                backgroundColor: "var(--w-lavender-bar-fg)",
                              }}
                            />
                          </div>
                          <p className="bento-muted mt-2 text-xs">
                            Sổ lỗi sai hôm nay: 6 câu cần ôn theo lịch lặp.
                          </p>
                        </div>

                        {/* Bento Crimson: Personal Project Countdown */}
                        <div className="bento-tile-interactive bento-crimson p-3.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="flex items-center gap-1.5 font-bold">
                              <FolderKanban
                                className="h-3.5 w-3.5"
                                strokeWidth={1.8}
                              />
                              <span>Đồ án cá nhân</span>
                            </span>
                            <span className="font-mono font-bold">
                              Tự đặt hạn
                            </span>
                          </div>
                          <div
                            aria-hidden="true"
                            className="mt-2.5 flex items-center gap-1.5"
                          >
                            {COUNTDOWN_DOTS.map((done, idx) => (
                              <span
                                key={idx}
                                className="h-2 flex-1 rounded-full"
                                style={{
                                  backgroundColor: done
                                    ? "var(--w-crimson-dot-on)"
                                    : "var(--w-crimson-dot)",
                                }}
                              />
                            ))}
                          </div>
                          <p className="bento-muted mt-2 text-xs">
                            Tự đặt tên đồ án, thời hạn hoàn thành và theo dõi
                            các cột mốc theo tiến độ riêng.
                          </p>
                        </div>
                      </div>
                    </>
                  )}

                  {previewTab === "projects" && (
                    <div className="space-y-2.5">
                      <div className="bento-tile bento-crimson p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <FolderKanban
                              className="h-4 w-4"
                              strokeWidth={1.8}
                            />
                            <span className="text-sm font-bold">
                              Đồ án cá nhân
                            </span>
                          </div>
                          <span className="bento-muted font-mono text-xs font-semibold">
                            Tên &amp; hạn tự đặt
                          </span>
                        </div>

                        <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5 text-xs text-[var(--text)]">
                            <div className="font-mono text-[10px] font-semibold uppercase text-[var(--text-subtle)]">
                              Cần làm
                            </div>
                            <p className="mt-1 font-medium">
                              Tự đặt tên đồ án &amp; hạn hoàn thành
                            </p>
                          </div>
                          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5 text-xs text-[var(--text)]">
                            <div className="font-mono text-[10px] font-semibold uppercase text-[var(--text-subtle)]">
                              Đang làm
                            </div>
                            <p className="mt-1 font-medium">
                              Chia nhỏ đầu việc theo lộ trình riêng
                            </p>
                          </div>
                          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5 text-xs text-[var(--text)]">
                            <div
                              className="font-mono text-[10px] font-semibold uppercase"
                              style={{ color: "var(--status-ok)" }}
                            >
                              Hoàn tất
                            </div>
                            <p className="mt-1 font-medium">
                              Đồng bộ hạn chót Kanban sang Lịch
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="bento-tile bento-jet p-3.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-2 font-mono font-semibold">
                            <GitBranch
                              className="h-3.5 w-3.5"
                              style={{ color: "var(--w-jet-accent)" }}
                              strokeWidth={1.8}
                            />
                            <span>GitHub · nhánh main</span>
                          </span>
                          <span className="bento-muted font-mono text-[11px]">
                            Chỉ đọc
                          </span>
                        </div>
                        <div className="mt-2 space-y-1 font-mono text-xs">
                          <div className="truncate">
                            <span style={{ color: "var(--w-jet-accent)" }}>
                              [ok]
                            </span>{" "}
                            feat: tích hợp kho trích dẫn chuẩn IEEE &amp; APA
                          </div>
                          <div className="bento-muted truncate">
                            <span style={{ color: "var(--w-jet-accent)" }}>
                              [ok]
                            </span>{" "}
                            fix: tự động giữ mốc hạn khi cập nhật thẻ Kanban
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {previewTab === "toeic" && (
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                      {/* Bento Lavender: 4-Skill Profile */}
                      <div className="bento-tile bento-lavender p-3.5 sm:col-span-7">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2 text-sm font-bold">
                            <GraduationCap
                              className="h-4 w-4"
                              strokeWidth={1.8}
                            />
                            <span>Hồ sơ 4 kỹ năng TOEIC</span>
                          </span>
                          <span className="font-mono text-xs font-bold">
                            Mục tiêu 750+
                          </span>
                        </div>

                        <div className="mt-2.5 grid grid-cols-2 gap-2">
                          {TOEIC_SKILLS.map((skill) => (
                            <div
                              key={skill.label}
                              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5 text-xs text-[var(--text)]"
                            >
                              <div className="flex items-center justify-between font-semibold">
                                <span>{skill.label}</span>
                                <span className="font-mono tabular-nums">
                                  {skill.value}%
                                </span>
                              </div>
                              <div
                                className="mt-2 h-1.5 w-full overflow-hidden rounded-full"
                                style={{
                                  backgroundColor: "var(--w-lavender-bar-bg)",
                                }}
                              >
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${skill.value}%`,
                                    backgroundColor: "var(--w-lavender-bar-fg)",
                                  }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Bento Butter: Interactive Flashcard */}
                      <div className="bento-tile bento-butter flex flex-col justify-between p-3.5 sm:col-span-5">
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="bento-muted font-mono text-[10px] font-semibold uppercase tracking-wide">
                              Từ vựng Band 750
                            </span>
                            <BookOpen
                              className="bento-muted h-3.5 w-3.5"
                              strokeWidth={1.8}
                            />
                          </div>
                          <div className="mt-2.5 text-lg font-bold leading-snug">
                            {flashcardFlipped
                              ? "tuân thủ quy định, tiêu chuẩn"
                              : "comply with (v)"}
                          </div>
                          <p className="bento-muted mt-1 text-xs leading-relaxed">
                            {flashcardFlipped
                              ? "All teams must comply with the updated schedule."
                              : "Thử bấm nút bên dưới để lật nghĩa và ví dụ."}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => setFlashcardFlipped((v) => !v)}
                          className="ui-btn-pill mt-3 w-full py-2 text-xs font-semibold"
                          style={{
                            backgroundColor: "var(--w-butter-btn)",
                            color: "var(--w-butter-btn-fg)",
                            borderColor: "transparent",
                          }}
                        >
                          <RotateCw className="h-3.5 w-3.5" strokeWidth={1.9} />
                          <span>
                            {flashcardFlipped ? "Xem từ gốc" : "Lật thẻ mẫu"}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  {previewTab === "tools" && (
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      {/* Bento Forest Soft: File Converter & OCR */}
                      <div className="bento-tile-interactive bento-forest-soft flex flex-col justify-between p-3.5">
                        <div>
                          <div className="flex items-center justify-between">
                            <Layers className="h-4 w-4" strokeWidth={1.8} />
                            <span className="bento-muted font-mono text-[10px] uppercase">
                              7 công cụ
                            </span>
                          </div>
                          <div className="mt-2.5 text-sm font-bold">
                            PDF ↔ Word &amp; OCR
                          </div>
                          <p className="bento-muted mt-1 text-xs leading-relaxed">
                            Nén, tách, gộp PDF, chèn chữ ký, trích chữ ảnh chụp
                            và tóm tắt tài liệu học thuật.
                          </p>
                        </div>
                        <div className="bento-muted mt-2.5 flex items-center gap-1 font-mono text-[11px]">
                          <Wrench className="h-3 w-3" strokeWidth={1.8} />
                          <span>Xử lý gọn trong trình duyệt</span>
                        </div>
                      </div>

                      {/* Bento Peach: Webcam & Teleprompter */}
                      <div className="bento-tile-interactive bento-peach flex flex-col justify-between p-3.5">
                        <div>
                          <div className="flex items-center justify-between">
                            <Video className="h-4 w-4" strokeWidth={1.8} />
                            <span className="bento-muted font-mono text-[10px] uppercase">
                              Thuyết trình
                            </span>
                          </div>
                          <div className="mt-2.5 text-sm font-bold">
                            Webcam &amp; Nhắc chữ
                          </div>
                          <p className="bento-muted mt-1 text-xs leading-relaxed">
                            Lật gương, lưới căn khung, chạy kịch bản bảo vệ và
                            bộ 20 câu ôn phản biện đồ án.
                          </p>
                        </div>
                        <div className="bento-muted mt-2.5 font-mono text-[11px]">
                          Tự tắt camera khi chuyển tab
                        </div>
                      </div>

                      {/* Bento Butter: Interactive Pomodoro Pill */}
                      <div className="bento-tile-interactive bento-butter flex flex-col justify-between p-3.5">
                        <div>
                          <div className="flex items-center justify-between">
                            <Timer className="h-4 w-4" strokeWidth={1.8} />
                            <span className="bento-muted font-mono text-[10px] uppercase">
                              Tập trung
                            </span>
                          </div>
                          <div className="mt-2.5 font-editorial text-2xl font-bold tabular-nums">
                            {pomodoroActive ? "24:59" : "25:00"}
                          </div>
                          <p className="bento-muted mt-1 text-xs leading-relaxed">
                            {pomodoroActive
                              ? "Phiên tập trung đang chạy xuyên suốt các tab."
                              : "Đồng hồ Pomodoro gắn ngay thanh tiêu đề."}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPomodoroActive((v) => !v)}
                          className="ui-btn-pill mt-2.5 w-full py-2 text-xs font-semibold"
                          style={{
                            backgroundColor: "var(--w-butter-btn)",
                            color: "var(--w-butter-btn-fg)",
                            borderColor: "transparent",
                          }}
                        >
                          <span>
                            {pomodoroActive ? "Tạm dừng mẫu" : "Chạy thử 25:00"}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        </main>
      </div>

      {canUseEmailAuth && signInWithEmail && signUpWithEmail && sendPasswordReset && (
        <EmailAuthModal
          open={emailModalOpen}
          initialMode={emailModalMode}
          onClose={() => setEmailModalOpen(false)}
          onSignInWithEmail={signInWithEmail}
          onSignUpWithEmail={signUpWithEmail}
          onSendPasswordReset={sendPasswordReset}
          onGoogleSignIn={handleGoogleSignIn}
        />
      )}

      <InstallAppModal
        open={installModalOpen}
        onClose={() => setInstallModalOpen(false)}
        canPromptNativeInstall={deferredInstallPrompt !== null}
        installingApp={installingApp}
        onTriggerNativeInstall={() => {
          void handleTriggerNativeInstall();
        }}
      />
    </div>
  );
}
