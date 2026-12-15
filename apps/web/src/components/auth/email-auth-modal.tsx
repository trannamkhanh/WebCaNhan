"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  Sparkles,
  User as UserIcon,
  X,
} from "lucide-react";
import { validateEmailInput } from "@/lib/firebase/allowlist-client";

export type EmailAuthMode = "signin" | "signup" | "reset";

export interface EmailAuthModalProps {
  open: boolean;
  initialMode?: EmailAuthMode;
  onClose: () => void;
  onSignInWithEmail: (email: string, password: string) => Promise<void>;
  onSignUpWithEmail: (
    email: string,
    password: string,
    displayName: string
  ) => Promise<void>;
  onSendPasswordReset: (email: string) => Promise<void>;
  onGoogleSignIn: () => Promise<void>;
}

function ModalGoogleGlyph() {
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

export function EmailAuthModal({
  open,
  initialMode = "signin",
  onClose,
  onSignInWithEmail,
  onSignUpWithEmail,
  onSendPasswordReset,
  onGoogleSignIn,
}: EmailAuthModalProps) {
  const titleId = useId();
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const [mode, setMode] = useState<EmailAuthMode>(initialMode);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [resetSentEmail, setResetSentEmail] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setErrorText(null);
    setResetSentEmail(null);
    setShowPassword(false);
    setPassword("");
    setConfirmPassword("");

    const timer = window.setTimeout(() => {
      if (initialMode === "signup") {
        nameInputRef.current?.focus();
      } else {
        emailInputRef.current?.focus();
      }
    }, 20);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, initialMode]);

  if (!open) {
    return null;
  }

  const switchMode = (nextMode: EmailAuthMode) => {
    setMode(nextMode);
    setErrorText(null);
    setResetSentEmail(null);
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorText(null);

    const validEmail = validateEmailInput(email);
    if (!validEmail) {
      setErrorText("Vui lòng nhập địa chỉ email hợp lệ.");
      return;
    }

    if (mode === "reset") {
      setSubmitting(true);
      try {
        await onSendPasswordReset(validEmail);
        setResetSentEmail(validEmail);
      } catch (err) {
        setErrorText(
          err instanceof Error
            ? err.message
            : "Không thể gửi yêu cầu đặt lại mật khẩu lúc này."
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (password.length < 6) {
      setErrorText("Mật khẩu cần có ít nhất 6 ký tự.");
      return;
    }

    if (mode === "signup") {
      if (password !== confirmPassword) {
        setErrorText("Mật khẩu nhập lại chưa khớp. Vui lòng kiểm tra lại.");
        return;
      }

      setSubmitting(true);
      try {
        await onSignUpWithEmail(validEmail, password, displayName.trim());
        onClose();
      } catch (err) {
        setErrorText(
          err instanceof Error
            ? err.message
            : "Không thể tạo tài khoản lúc này. Vui lòng thử lại."
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      await onSignInWithEmail(validEmail, password);
      onClose();
    } catch (err) {
      setErrorText(
        err instanceof Error
          ? err.message
          : "Email hoặc mật khẩu chưa chính xác."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleShortcut = async () => {
    onClose();
    await onGoogleSignIn();
  };

  const headingText =
    mode === "signup"
      ? "Tạo tài khoản nook."
      : mode === "reset"
        ? "Đặt lại mật khẩu"
        : "Đăng nhập bằng Email";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div
        className="fixed inset-0 bg-black/55"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bento-tile relative z-10 max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[26px] rounded-b-none border border-[var(--border-strong)] bg-[var(--surface)] p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:rounded-[26px] sm:p-6"
      >
        {/* Top Brand & Close Row */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="font-editorial text-[22px] font-bold tracking-[-0.04em] text-[var(--text)]">
              nook<span className="text-[var(--text-subtle)]">.</span>
            </span>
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
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại tài khoản"
            className="ui-btn-ghost h-8 w-8 rounded-full p-0"
          >
            <X className="h-4 w-4" strokeWidth={1.8} />
          </button>
        </div>

        {/* Mode Switcher or Back Button */}
        {mode !== "reset" ? (
          <div
            role="tablist"
            aria-label="Chế độ tài khoản Email"
            className="mt-4 grid grid-cols-2 gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "signin"}
              onClick={() => switchMode("signin")}
              className={`ui-btn-pill py-1.5 text-xs ${
                mode === "signin"
                  ? "bento-cream font-semibold"
                  : "border-transparent bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
              }`}
            >
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: "var(--dot-today)" }}
              />
              <span>Đăng nhập</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "signup"}
              onClick={() => switchMode("signup")}
              className={`ui-btn-pill py-1.5 text-xs ${
                mode === "signup"
                  ? "bento-lavender font-semibold"
                  : "border-transparent bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
              }`}
            >
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: "var(--dot-eval)" }}
              />
              <span>Đăng ký mới</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => switchMode("signin")}
            className="ui-btn-ghost mt-3 h-8 px-2.5 text-xs text-[var(--text-muted)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.8} />
            <span>Quay lại đăng nhập</span>
          </button>
        )}

        <div className="mt-4">
          <h2
            id={titleId}
            className="font-editorial text-lg font-bold tracking-tight text-[var(--text)]"
          >
            {headingText}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
            {mode === "signup"
              ? "Tạo tài khoản miễn phí để lưu riêng ghi chú, lịch trình, đồ án và tiến độ TOEIC của bạn."
              : mode === "reset"
                ? "Nhập địa chỉ email đã đăng ký để nhận liên kết đặt lại mật khẩu."
                : "Nhập email và mật khẩu để mở không gian làm việc cá nhân của bạn."}
          </p>
        </div>

        {/* Reset Success State */}
        {mode === "reset" && resetSentEmail ? (
          <div className="mt-4 space-y-4">
            <div className="bento-forest-soft flex items-start gap-3 rounded-2xl p-4">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0"
                strokeWidth={1.9}
              />
              <div className="space-y-1 text-xs leading-relaxed">
                <p className="font-semibold">
                  Đã gửi liên kết đặt lại mật khẩu
                </p>
                <p className="bento-muted">
                  Nếu <span className="font-mono font-medium">{resetSentEmail}</span>{" "}
                  đã được đăng ký, bạn sẽ nhận được email hướng dẫn trong ít phút
                  (nhớ kiểm tra cả mục Thư rác / Spam).
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => switchMode("signin")}
              className="ui-btn-cta h-11 w-full text-sm"
            >
              <span>Quay lại đăng nhập</span>
              <ArrowRight className="ui-btn-arrow h-4 w-4" strokeWidth={1.9} />
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-3.5" noValidate>
            {mode === "signup" && (
              <div className="space-y-1.5">
                <label
                  htmlFor="auth-display-name"
                  className="block text-xs font-medium text-[var(--text-muted)]"
                >
                  Tên hiển thị
                </label>
                <div className="relative">
                  <UserIcon
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]"
                    strokeWidth={1.7}
                  />
                  <input
                    ref={nameInputRef}
                    id="auth-display-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Ví dụ: Minh Anh"
                    maxLength={80}
                    autoComplete="name"
                    disabled={submitting}
                    className="ui-input h-10 pl-9 pr-3 text-sm"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-[var(--text-muted)]"
              >
                Địa chỉ email
              </label>
              <div className="relative">
                <Mail
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]"
                  strokeWidth={1.7}
                />
                <input
                  ref={emailInputRef}
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (errorText) setErrorText(null);
                  }}
                  placeholder="ban@email.com"
                  autoComplete="email"
                  disabled={submitting}
                  className="ui-input h-10 pl-9 pr-3 text-sm"
                />
              </div>
            </div>

            {mode !== "reset" && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="auth-password"
                    className="block text-xs font-medium text-[var(--text-muted)]"
                  >
                    Mật khẩu
                  </label>
                  {mode === "signin" && (
                    <button
                      type="button"
                      onClick={() => switchMode("reset")}
                      className="text-xs font-medium text-[var(--text-muted)] underline-offset-4 transition-colors hover:text-[var(--text)] hover:underline"
                    >
                      Quên mật khẩu?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <KeyRound
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]"
                    strokeWidth={1.7}
                  />
                  <input
                    id="auth-password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (errorText) setErrorText(null);
                    }}
                    placeholder={
                      mode === "signup"
                        ? "Tối thiểu 6 ký tự"
                        : "Nhập mật khẩu"
                    }
                    autoComplete={
                      mode === "signup" ? "new-password" : "current-password"
                    }
                    disabled={submitting}
                    className="ui-input h-10 pl-9 pr-10 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                    className="absolute right-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--text-subtle)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
                  >
                    {showPassword ? (
                      <EyeOff className="h-3.5 w-3.5" strokeWidth={1.8} />
                    ) : (
                      <Eye className="h-3.5 w-3.5" strokeWidth={1.8} />
                    )}
                  </button>
                </div>
              </div>
            )}

            {mode === "signup" && (
              <div className="space-y-1.5">
                <label
                  htmlFor="auth-confirm-password"
                  className="block text-xs font-medium text-[var(--text-muted)]"
                >
                  Nhập lại mật khẩu
                </label>
                <div className="relative">
                  <KeyRound
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]"
                    strokeWidth={1.7}
                  />
                  <input
                    id="auth-confirm-password"
                    type={showPassword ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (errorText) setErrorText(null);
                    }}
                    placeholder="Nhập lại giống mật khẩu trên"
                    autoComplete="new-password"
                    disabled={submitting}
                    className="ui-input h-10 pl-9 pr-3 text-sm"
                  />
                </div>
              </div>
            )}

            {mode === "signup" && (
              <div className="bento-forest-soft flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-xs">
                <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
                <span>
                  Vào dùng ngay sau khi đăng ký · gồm <strong>5 lượt AI/ngày</strong>{" "}
                  miễn phí.
                </span>
              </div>
            )}

            {errorText && (
              <div
                role="alert"
                className="rounded-2xl border px-3.5 py-2.5 text-xs leading-relaxed"
                style={{
                  backgroundColor: "var(--status-err-bg)",
                  borderColor: "var(--status-err-border)",
                  color: "var(--status-err)",
                }}
              >
                {errorText}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="ui-btn-cta h-11 w-full text-sm"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.8} />
                  <span>
                    {mode === "signup"
                      ? "Đang tạo tài khoản..."
                      : mode === "reset"
                        ? "Đang gửi liên kết..."
                        : "Đang đăng nhập..."}
                  </span>
                </>
              ) : (
                <>
                  <span>
                    {mode === "signup"
                      ? "Tạo tài khoản miễn phí"
                      : mode === "reset"
                        ? "Gửi liên kết đặt lại mật khẩu"
                        : "Đăng nhập bằng Email"}
                  </span>
                  <ArrowRight
                    className="ui-btn-arrow h-4 w-4"
                    strokeWidth={1.9}
                  />
                </>
              )}
            </button>
          </form>
        )}

        {/* Quick Google Alternative */}
        {mode !== "reset" && (
          <div className="mt-4 space-y-3">
            <div className="flex items-center gap-3 text-[11px] text-[var(--text-subtle)]">
              <span className="h-px flex-1 bg-[var(--border)]" />
              <span>hoặc</span>
              <span className="h-px flex-1 bg-[var(--border)]" />
            </div>

            <button
              type="button"
              onClick={() => {
                void handleGoogleShortcut();
              }}
              disabled={submitting}
              className="ui-btn-outline h-10 w-full rounded-full px-4 text-xs"
            >
              <ModalGoogleGlyph />
              <span>Đăng nhập nhanh bằng Google</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
