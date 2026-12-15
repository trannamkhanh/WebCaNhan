"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, Loader2, MailCheck, RefreshCw, X } from "lucide-react";

export interface EmailVerificationBannerProps {
  email: string;
  onResend: () => Promise<void>;
  onRefresh: () => Promise<boolean>;
}

export function EmailVerificationBanner({
  email,
  onResend,
  onRefresh,
}: EmailVerificationBannerProps) {
  const [dismissed, setDismissed] = useState(false);
  const [resending, setResending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [sentNotice, setSentNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  if (dismissed) {
    return null;
  }

  const handleResend = async () => {
    setErrorNotice(null);
    setResending(true);
    try {
      await onResend();
      setSentNotice(`Đã gửi lại liên kết xác minh tới ${email}.`);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setSentNotice(null);
        timerRef.current = null;
      }, 6000);
    } catch (err) {
      setErrorNotice(
        err instanceof Error
          ? err.message
          : "Không thể gửi lại email xác minh lúc này."
      );
    } finally {
      setResending(false);
    }
  };

  const handleRefresh = async () => {
    setErrorNotice(null);
    setRefreshing(true);
    try {
      const verified = await onRefresh();
      if (!verified) {
        setSentNotice(
          "Hệ thống chưa thấy email được xác minh. Hãy bấm liên kết trong hộp thư (kể cả Spam) rồi kiểm tra lại."
        );
      }
    } catch {
      setErrorNotice("Không thể kiểm tra trạng thái xác minh lúc này.");
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div
      role="status"
      className="bento-tile bento-cream flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 text-xs"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <MailCheck className="h-4 w-4 shrink-0" strokeWidth={1.8} />
        <div className="min-w-0">
          <span className="font-semibold">Email chưa xác minh</span>
          <span className="bento-muted">
            {" "}
            — hãy xác minh{" "}
            <span className="font-mono font-medium">{email}</span> để bảo vệ tài
            khoản và dễ khôi phục mật khẩu khi cần.
          </span>
          {sentNotice && (
            <p className="mt-0.5 font-medium text-[var(--status-ok)]">
              {sentNotice}
            </p>
          )}
          {errorNotice && (
            <p className="mt-0.5 font-medium text-[var(--status-err)]">
              {errorNotice}
            </p>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            void handleResend();
          }}
          disabled={resending || refreshing}
          className="ui-btn-outline h-8 rounded-full px-3 text-xs"
        >
          {resending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.8} />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} />
          )}
          <span>Gửi lại</span>
        </button>

        <button
          type="button"
          onClick={() => {
            void handleRefresh();
          }}
          disabled={resending || refreshing}
          className="ui-btn-primary h-8 rounded-full px-3 text-xs"
        >
          {refreshing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.8} />
          ) : (
            <Check className="h-3.5 w-3.5" strokeWidth={2} />
          )}
          <span>Đã xác minh</span>
        </button>

        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Ẩn nhắc xác minh email"
          className="ui-btn-ghost h-8 w-8 rounded-full p-0"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.8} />
        </button>
      </div>
    </div>
  );
}
