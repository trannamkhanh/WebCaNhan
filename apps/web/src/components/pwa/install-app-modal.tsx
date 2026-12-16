"use client";

import React, { useEffect, useId, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Share,
  ShieldCheck,
  Smartphone,
  X,
} from "lucide-react";

export const ANDROID_APK_DOWNLOAD_URL =
  "https://github.com/trannamkhanh/WebCaNhan/releases/latest/download/nook.apk";

export interface InstallAppModalProps {
  open: boolean;
  onClose: () => void;
  canPromptNativeInstall?: boolean;
  installingApp?: boolean;
  onTriggerNativeInstall?: () => void;
}

function detectStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  const mediaStandalone =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone =
    typeof navigator !== "undefined" &&
    "standalone" in navigator &&
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return mediaStandalone || iosStandalone;
}

function detectPlatformHint(): "ios" | "android" | "desktop" {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "desktop";
}

export function InstallAppModal({
  open,
  onClose,
  canPromptNativeInstall = false,
  installingApp = false,
  onTriggerNativeInstall,
}: InstallAppModalProps) {
  const titleId = useId();
  const [isStandalone, setIsStandalone] = useState(false);
  const [platform, setPlatform] = useState<"ios" | "android" | "desktop">(
    "desktop"
  );

  useEffect(() => {
    if (!open) return;
    setIsStandalone(detectStandaloneMode());
    setPlatform(detectPlatformHint());

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/50"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-[24px] border border-[var(--border-strong)] bg-[var(--surface)] p-5 shadow-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]">
              <Smartphone className="h-5 w-5" strokeWidth={1.7} />
            </div>
            <div>
              <h2
                id={titleId}
                className="font-editorial text-lg font-semibold tracking-tight text-[var(--text)]"
              >
                Cài ứng dụng nook. (Miễn phí)
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Mở toàn màn hình trên điện thoại &amp; tự đồng bộ khi web cập nhật.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại cài ứng dụng"
            className="ui-btn-ghost h-8 w-8 shrink-0 p-0"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {isStandalone && (
          <div
            role="status"
            className="mt-4 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium"
            style={{
              backgroundColor: "var(--status-ok-bg)",
              borderColor: "var(--status-ok-border)",
              color: "var(--status-ok)",
            }}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.8} />
            <span>
              Bạn đang mở nook. ở chế độ ứng dụng độc lập toàn màn hình.
            </span>
          </div>
        )}

        <div className="mt-4 space-y-3">
          {/* Option 1: Direct Browser PWA Install (Android & iOS) */}
          <section className="bento-tile bento-lavender space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold uppercase tracking-[0.05em]">
                Cách 1 · Cài trực tiếp từ trình duyệt (Android &amp; iPhone)
              </div>
              <span className="rounded-full border border-current/25 px-2 py-0.5 text-[10.5px] font-semibold">
                Khuyên dùng
              </span>
            </div>

            <p className="bento-muted text-xs leading-relaxed">
              Không hiện cảnh báo cài đặt, không tốn dung lượng bộ nhớ và dùng
              được trên cả iPhone lẫn Android.
            </p>

            {canPromptNativeInstall && onTriggerNativeInstall ? (
              <button
                type="button"
                disabled={installingApp}
                onClick={onTriggerNativeInstall}
                className="ui-btn-primary h-10 w-full px-4 text-xs"
              >
                <Download className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                <span>
                  {installingApp
                    ? "Đang mở hộp thoại cài đặt..."
                    : "Cài đặt ứng dụng ngay"}
                </span>
              </button>
            ) : (
              <div className="space-y-2 rounded-xl border border-current/15 bg-[var(--surface)]/80 p-3 text-xs text-[var(--text)]">
                {platform === "ios" ? (
                  <ol className="list-decimal space-y-1 pl-4 leading-relaxed text-[var(--text-muted)]">
                    <li>
                      Mở <strong className="text-[var(--text)]">nookdesk.app</strong>{" "}
                      bằng trình duyệt <strong className="text-[var(--text)]">Safari</strong>.
                    </li>
                    <li>
                      Chạm biểu tượng{" "}
                      <span className="inline-flex items-center gap-0.5 font-semibold text-[var(--text)]">
                        <Share className="h-3 w-3" /> Chia sẻ
                      </span>{" "}
                      ở thanh dưới cùng.
                    </li>
                    <li>
                      Chọn{" "}
                      <strong className="text-[var(--text)]">
                        Thêm vào Màn hình chính
                      </strong>{" "}
                      → bấm <strong className="text-[var(--text)]">Thêm</strong>.
                    </li>
                  </ol>
                ) : (
                  <div className="space-y-2 text-[var(--text-muted)]">
                    <div>
                      <strong className="text-[var(--text)]">Android (Chrome / Brave):</strong>{" "}
                      Bấm nút menu <strong className="text-[var(--text)]">⋮</strong> góc
                      trên phải → chọn{" "}
                      <strong className="text-[var(--text)]">
                        Cài đặt ứng dụng / Thêm vào màn hình chính
                      </strong>
                      .
                    </div>
                    <div>
                      <strong className="text-[var(--text)]">iPhone / iPad (Safari):</strong>{" "}
                      Bấm nút <strong className="text-[var(--text)]">Chia sẻ</strong> →
                      chọn{" "}
                      <strong className="text-[var(--text)]">
                        Thêm vào Màn hình chính
                      </strong>
                      .
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Option 2: Direct Android APK Download */}
          <section className="bento-tile bento-forest-soft space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold uppercase tracking-[0.05em]">
                Cách 2 · Tải tệp cài đặt Android (nook.apk)
              </div>
              <span className="rounded-full border border-current/25 px-2 py-0.5 font-mono text-[10.5px] font-semibold">
                Android
              </span>
            </div>

            <p className="bento-muted text-xs leading-relaxed">
              Tệp ứng dụng Android chính thức đã ký xác thực với{" "}
              <code className="font-mono">nookdesk.app</code>, mở toàn màn hình
              không hiện thanh địa chỉ và tự cập nhật tính năng mới.
            </p>

            <a
              href={ANDROID_APK_DOWNLOAD_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="ui-btn-outline h-10 w-full justify-center bg-[var(--surface)] px-4 text-xs font-semibold text-[var(--text)]"
            >
              <Download className="h-4 w-4 shrink-0" strokeWidth={1.8} />
              <span>Tải tệp nook.apk cho Android</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-65" />
            </a>

            <p className="bento-muted text-[11px] leading-relaxed">
              Lưu ý: khi cài tệp <code className="font-mono">.apk</code> lần đầu
              ngoài cửa hàng, hãy chọn{" "}
              <strong className="text-current">
                Cho phép cài từ nguồn này
              </strong>{" "}
              trên Android rồi bấm Cài đặt.
            </p>
          </section>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3 text-[11px] text-[var(--text-subtle)]">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
            <span>Miễn phí trọn đời · Không quảng cáo</span>
          </span>
          <Link
            href="/privacy"
            onClick={onClose}
            className="underline underline-offset-2 transition-colors hover:text-[var(--text)]"
          >
            Chính sách quyền riêng tư
          </Link>
        </div>
      </div>
    </div>
  );
}
