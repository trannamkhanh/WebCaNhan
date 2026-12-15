"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  LogOut,
  Moon,
  ShieldAlert,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
import { useTheme } from "@/components/layout/theme-provider";
import { ParticleCanvas } from "@/components/ui/particle-canvas";
import { buildAndroidExternalBrowserUrl } from "@/lib/auth/browser-env";
import { useAuth } from "./auth-provider";

function GoogleGlyph() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-4 w-4 shrink-0"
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

export function LoginScreen() {
  const { theme, toggleTheme } = useTheme();
  const {
    status,
    user,
    errorMessage,
    signInWithGoogle,
    signInWithGoogleRedirect,
    signOutUser,
    enterDemoPreview,
    inAppBrowserName,
    mobilePlatform,
  } = useAuth();
  const [submittingMode, setSubmittingMode] = useState<
    "popup" | "redirect" | null
  >(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [clipboardFallbackUrl, setClipboardFallbackUrl] = useState<
    string | null
  >(null);
  const copyTimerRef = useRef<number | null>(null);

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

  const currentUrl = typeof window !== "undefined" ? window.location.href : "";
  const androidExternalBrowserUrl =
    inAppBrowserName && mobilePlatform === "android"
      ? buildAndroidExternalBrowserUrl(currentUrl)
      : null;

  return (
    <div className="relative flex min-h-[100dvh] flex-col items-center justify-center bg-[var(--bg)] px-4 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))] text-[var(--text)]">
      <ParticleCanvas intensity="full" />

      <div className="fixed right-4 top-[max(1rem,env(safe-area-inset-top))] z-20 sm:right-6 sm:top-6">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={
            theme === "dark"
              ? "Chuyển sang giao diện sáng"
              : "Chuyển sang giao diện tối"
          }
          title={theme === "dark" ? "Giao diện sáng" : "Giao diện tối"}
          className="ui-btn-outline h-10 w-10 p-0 sm:h-9 sm:w-9"
        >
          {theme === "dark" ? (
            <Sun className="h-4 w-4" strokeWidth={1.7} />
          ) : (
            <Moon className="h-4 w-4" strokeWidth={1.7} />
          )}
        </button>
      </div>

      <main className="relative z-10 w-full max-w-md">
        <div className="bento-tile rounded-[26px] border border-[var(--border-strong)] bg-[var(--surface)] p-7 shadow-xs sm:p-8">
          <div className="mb-5 flex items-baseline justify-between">
            <div className="font-editorial text-[28px] font-bold tracking-[-0.04em] text-[var(--text)]">
              nook<span className="text-[var(--text-subtle)]">.</span>
            </div>
            <span className="rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
              Không gian riêng
            </span>
          </div>

          <div
            aria-hidden="true"
            className="mb-5 grid grid-cols-4 gap-1.5"
          >
            <span
              className="truncate rounded-full border px-2 py-1 text-center text-[10px] font-medium"
              style={{
                backgroundColor: "var(--w-cream-bg)",
                borderColor: "var(--w-cream-line)",
                color: "var(--w-cream-ink)",
              }}
            >
              Ghi chú
            </span>
            <span
              className="truncate rounded-full border px-2 py-1 text-center text-[10px] font-medium"
              style={{
                backgroundColor: "var(--w-lavender-bg)",
                borderColor: "var(--w-lavender-line)",
                color: "var(--w-lavender-ink)",
              }}
            >
              Lịch trình
            </span>
            <span
              className="truncate rounded-full border px-2 py-1 text-center text-[10px] font-medium"
              style={{
                backgroundColor: "var(--w-butter-bg)",
                borderColor: "var(--w-butter-line)",
                color: "var(--w-butter-ink)",
              }}
            >
              Từ vựng
            </span>
            <span
              className="truncate rounded-full border px-2 py-1 text-center font-mono text-[10px] font-medium"
              style={{
                backgroundColor: "var(--w-jet-bg)",
                borderColor: "var(--w-jet-line)",
                color: "var(--w-jet-ink)",
              }}
            >
              Đồ án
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
              <div className="flex items-start gap-3 rounded-2xl border border-[var(--w-cream-line)] bg-[var(--w-cream-bg)] p-3.5 text-[var(--w-cream-ink)]">
                <SlidersHorizontal
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.7}
                />
                <div className="space-y-1 text-xs leading-relaxed text-[var(--w-cream-muted)]">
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
                className="ui-btn-primary h-11 w-full px-4 text-sm"
              >
                <span>Xem thử giao diện</span>
                <ArrowRight className="h-4 w-4" strokeWidth={1.7} />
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
                className="ui-btn-outline h-11 w-full px-4 text-sm"
              >
                <LogOut className="h-4 w-4" strokeWidth={1.7} />
                <span>Đăng xuất</span>
              </button>
            </div>
          )}

          {status === "signed_out" && (
            <div className="space-y-5">
              <div className="space-y-1.5">
                <h1 className="font-editorial text-xl font-semibold tracking-tight text-[var(--text)]">
                  Đăng nhập để tiếp tục
                </h1>
                <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                  Ghi chú, lịch trình, tiện ích hàng ngày và lộ trình ôn luyện
                  TOEIC trong một không gian gọn nhẹ.
                </p>
              </div>

              {inAppBrowserName && (
                <div
                  role="alert"
                  className="space-y-3 rounded-2xl border p-3.5"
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

                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void handleCopyUrl();
                      }}
                      className="ui-btn-outline h-11 w-full px-3.5 text-xs"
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
                        className="ui-btn-outline h-11 w-full px-3.5 text-xs"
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
                        Trình duyệt không hỗ trợ sao chép tự động. Hãy chạm vào
                        ô bên dưới để chọn và sao chép đường dẫn:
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
                  className="rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed"
                  style={{
                    backgroundColor: "var(--status-err-bg)",
                    borderColor: "var(--status-err-border)",
                    color: "var(--status-err)",
                  }}
                >
                  {errorMessage}
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => {
                    void handleGoogleSignIn();
                  }}
                  disabled={submitting}
                  className="ui-btn-primary h-11 w-full px-4 text-sm"
                >
                  {submittingMode === "popup" ? (
                    <>
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        strokeWidth={1.7}
                      />
                      <span>Đang mở đăng nhập...</span>
                    </>
                  ) : (
                    <>
                      <GoogleGlyph />
                      <span>Tiếp tục với Google</span>
                    </>
                  )}
                </button>

                {signInWithGoogleRedirect && (
                  <button
                    type="button"
                    onClick={() => {
                      void handleGoogleRedirectSignIn();
                    }}
                    disabled={submitting}
                    className="ui-btn-outline h-10 w-full px-4 text-xs"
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
                      <span>Hoặc đăng nhập chuyển trang</span>
                    )}
                  </button>
                )}
              </div>

              <p className="text-xs leading-relaxed text-[var(--text-subtle)]">
                Chỉ những tài khoản Gmail được chủ không gian cấp quyền mới có
                thể truy cập.
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
