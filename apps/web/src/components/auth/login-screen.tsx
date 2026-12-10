"use client";

import React, { useState } from "react";
import {
  ArrowRight,
  Loader2,
  LogOut,
  Moon,
  ShieldAlert,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
import { useTheme } from "@/components/layout/theme-provider";
import { ParticleCanvas } from "@/components/ui/particle-canvas";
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
    signOutUser,
    enterDemoPreview,
  } = useAuth();
  const [submitting, setSubmitting] = useState(false);

  const handleGoogleSignIn = async () => {
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-[var(--bg)] px-4 py-10 text-[var(--text)]">
      <ParticleCanvas intensity="full" />

      <div className="fixed right-4 top-4 z-20 sm:right-6 sm:top-6">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={
            theme === "dark"
              ? "Chuyển sang giao diện sáng"
              : "Chuyển sang giao diện tối"
          }
          title={theme === "dark" ? "Giao diện sáng" : "Giao diện tối"}
          className="ui-btn-outline h-9 w-9 p-0"
        >
          {theme === "dark" ? (
            <Sun className="h-4 w-4" strokeWidth={1.7} />
          ) : (
            <Moon className="h-4 w-4" strokeWidth={1.7} />
          )}
        </button>
      </div>

      <main className="relative z-10 w-full max-w-md">
        <div className="ui-card-interactive p-7 sm:p-8">
          <div className="mb-6 flex items-baseline justify-between">
            <div className="text-[26px] font-bold tracking-[-0.045em] text-[var(--text)]">
              nook<span className="text-[var(--text-subtle)]">.</span>
            </div>
            <span className="rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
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
              <div className="flex items-start gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3.5">
                <SlidersHorizontal
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text)]"
                  strokeWidth={1.7}
                />
                <div className="space-y-1 text-xs leading-relaxed text-[var(--text-muted)]">
                  <p className="font-semibold text-[var(--text)]">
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
                className="ui-btn-primary h-10 w-full px-4 text-sm"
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
                className="flex items-start gap-3 rounded-lg border p-3.5"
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
                className="ui-btn-outline h-10 w-full px-4 text-sm"
              >
                <LogOut className="h-4 w-4" strokeWidth={1.7} />
                <span>Đăng xuất</span>
              </button>
            </div>
          )}

          {status === "signed_out" && (
            <div className="space-y-5">
              <div className="space-y-1.5">
                <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">
                  Đăng nhập để tiếp tục
                </h1>
                <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                  Ghi chú, lịch trình, tiện ích hàng ngày và lộ trình ôn luyện
                  TOEIC trong một không gian gọn nhẹ.
                </p>
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className="rounded-lg border px-3.5 py-2.5 text-xs leading-relaxed"
                  style={{
                    backgroundColor: "var(--status-err-bg)",
                    borderColor: "var(--status-err-border)",
                    color: "var(--status-err)",
                  }}
                >
                  {errorMessage}
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  void handleGoogleSignIn();
                }}
                disabled={submitting}
                className="ui-btn-primary h-10 w-full px-4 text-sm"
              >
                {submitting ? (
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
