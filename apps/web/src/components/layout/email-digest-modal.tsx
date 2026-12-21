"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  AlertCircle,
  Bell,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock,
  FolderKanban,
  Loader2,
  Mail,
  Send,
  X,
} from "lucide-react";
import { useOptionalAuth } from "@/components/auth/auth-provider";
import {
  DEFAULT_DIGEST_PREFERENCES,
  type DigestPreferences,
} from "@/lib/digest/types";

export interface EmailDigestModalProps {
  open: boolean;
  onClose: () => void;
  userEmail: string;
}

const HOUR_PRESETS = [6, 7, 8, 12, 18, 20, 21] as const;
const ALL_HOURS = Array.from({ length: 24 }, (_, i) => i);

function formatHourLabel(hour: number): string {
  const safe = Math.max(0, Math.min(23, Math.trunc(hour)));
  return `${String(safe).padStart(2, "0")}:00`;
}

function formatDayKeyVi(dayKey: string | null): string | null {
  if (!dayKey) return null;
  const parts = dayKey.split("-");
  if (parts.length !== 3) return dayKey;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function EmailDigestModal({
  open,
  onClose,
  userEmail,
}: EmailDigestModalProps) {
  const titleId = useId();
  const hourSelectId = useId();
  const auth = useOptionalAuth();
  const isDemoMode = !auth || auth.isDemoMode || !auth.user;

  const [prefs, setPrefs] = useState<DigestPreferences>(
    DEFAULT_DIGEST_PREFERENCES
  );
  const [resendConfigured, setResendConfigured] = useState<boolean>(true);
  const [customDomainReady, setCustomDomainReady] = useState<boolean>(true);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const loadPreferences = useCallback(async () => {
    if (isDemoMode || !auth) return;
    setLoading(true);
    setErrorMessage(null);
    try {
      const token = await auth.getIdToken();
      if (!token) return;
      const res = await fetch("/api/digest/preferences", {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        preferences?: DigestPreferences;
        resendConfigured?: boolean;
        customDomainReady?: boolean;
        error?: string;
      };
      if (!mountedRef.current) return;
      if (!res.ok) {
        setErrorMessage(
          data.error || "Chưa thể tải cấu hình nhắc việc qua email lúc này."
        );
        return;
      }
      if (data.preferences) {
        setPrefs(data.preferences);
      }
      if (typeof data.resendConfigured === "boolean") {
        setResendConfigured(data.resendConfigured);
      }
      if (typeof data.customDomainReady === "boolean") {
        setCustomDomainReady(data.customDomainReady);
      }
    } catch {
      if (mountedRef.current) {
        setErrorMessage("Chưa thể tải cấu hình nhắc việc qua email lúc này.");
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, [auth, isDemoMode]);

  useEffect(() => {
    if (!open) return;
    setStatusMessage(null);
    setErrorMessage(null);
    if (!isDemoMode) {
      void loadPreferences();
    }
  }, [open, isDemoMode, loadPreferences]);

  const updatePreferences = async (patch: Partial<DigestPreferences>) => {
    const prev = prefs;
    const next: DigestPreferences = { ...prev, ...patch };
    setPrefs(next);
    setStatusMessage(null);
    setErrorMessage(null);

    const chosenHourText = formatHourLabel(next.sendHourVn);

    if (isDemoMode || !auth) {
      setStatusMessage(
        next.enabled
          ? `Đã bật xem thử nhắc lịch lúc ${chosenHourText} hằng ngày (chế độ xem thử cục bộ).`
          : "Đã tắt nhắc lịch tự động (chế độ xem thử cục bộ)."
      );
      return;
    }

    setSaving(true);
    try {
      const token = await auth.getIdToken();
      if (!token) {
        setPrefs(prev);
        setErrorMessage("Phiên đăng nhập đã hết hạn. Vui lòng tải lại trang.");
        return;
      }
      const res = await fetch("/api/digest/preferences", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          enabled: next.enabled,
          sendHourVn: next.sendHourVn,
          includeCalendar: next.includeCalendar,
          includeProjects: next.includeProjects,
          includeToeic: next.includeToeic,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        preferences?: DigestPreferences;
        nextRun?: "today" | "tomorrow";
        resendConfigured?: boolean;
        customDomainReady?: boolean;
        error?: string;
      };
      if (!mountedRef.current) return;
      if (!res.ok) {
        setPrefs(prev);
        setErrorMessage(
          data.error || "Không thể lưu cấu hình nhắc lịch lúc này."
        );
        return;
      }
      if (data.preferences) {
        setPrefs(data.preferences);
      }
      if (typeof data.resendConfigured === "boolean") {
        setResendConfigured(data.resendConfigured);
      }
      if (typeof data.customDomainReady === "boolean") {
        setCustomDomainReady(data.customDomainReady);
      }
      if (!next.enabled) {
        setStatusMessage("Đã tắt tự động gửi email nhắc lịch hằng ngày.");
      } else if (data.nextRun === "today") {
        setStatusMessage(
          `Đã lưu — bản tin tự động tiếp theo sẽ gửi vào khoảng ${chosenHourText} hôm nay (giờ VN).`
        );
      } else {
        setStatusMessage(
          `Đã lưu — khung ${chosenHourText} hôm nay đã qua, hệ thống sẽ tự động gửi từ ${chosenHourText} ngày mai.`
        );
      }
    } catch {
      if (mountedRef.current) {
        setPrefs(prev);
        setErrorMessage("Không thể lưu cấu hình nhắc lịch lúc này.");
      }
    } finally {
      if (mountedRef.current) {
        setSaving(false);
      }
    }
  };

  const handleSendTest = async () => {
    setStatusMessage(null);
    setErrorMessage(null);

    if (isDemoMode || !auth) {
      setStatusMessage(
        "Chế độ xem thử không gửi email thật. Hãy đăng nhập tài khoản để gửi thử tới hộp thư của bạn."
      );
      return;
    }

    setSendingTest(true);
    try {
      const token = await auth.getIdToken();
      if (!token) {
        setErrorMessage("Phiên đăng nhập đã hết hạn. Vui lòng tải lại trang.");
        return;
      }
      const res = await fetch("/api/digest/send-test", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        sentTo?: string;
        remainingTestsToday?: number;
        error?: string;
      };
      if (!mountedRef.current) return;
      if (!res.ok) {
        setErrorMessage(
          data.error || "Chưa thể gửi thử email lúc này. Vui lòng thử lại sau."
        );
        return;
      }
      const target = data.sentTo || userEmail;
      const remainNote =
        typeof data.remainingTestsToday === "number"
          ? ` (còn ${data.remainingTestsToday} lượt gửi thử hôm nay)`
          : "";
      setStatusMessage(
        `Đã gửi bản tin mẫu tới ${target}${remainNote}. Hãy kiểm tra hộp thư đến của bạn.`
      );
    } catch {
      if (mountedRef.current) {
        setErrorMessage("Không thể kết nối máy chủ gửi thư lúc này.");
      }
    } finally {
      if (mountedRef.current) {
        setSendingTest(false);
      }
    }
  };

  if (!open) return null;

  const lastSentFormatted = formatDayKeyVi(prefs.lastSentDayKey);
  const chosenHourLabel = formatHourLabel(prefs.sendHourVn);
  const allTopicsOff =
    !prefs.includeCalendar && !prefs.includeProjects && !prefs.includeToeic;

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
              <Bell className="h-5 w-5" strokeWidth={1.7} />
            </div>
            <div>
              <h2
                id={titleId}
                className="font-editorial text-lg font-semibold tracking-tight text-[var(--text)]"
              >
                Nhắc lịch định kỳ qua Email
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Nhận bản tin tổng quan lịch hẹn, đồ án và TOEIC theo khung giờ
                bạn tự chọn mỗi ngày.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cài đặt nhắc lịch qua email"
            className="ui-btn-ghost h-8 w-8 shrink-0 p-0"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Recipient Strip */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/60 px-3.5 py-2.5 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <Mail
              className="h-4 w-4 shrink-0 text-[var(--text-muted)]"
              strokeWidth={1.7}
            />
            <span className="truncate font-medium text-[var(--text)]">
              {userEmail}
            </span>
          </div>
          {lastSentFormatted && (
            <span className="shrink-0 font-mono text-[11px] text-[var(--text-subtle)]">
              Gửi gần nhất: {lastSentFormatted}
            </span>
          )}
        </div>

        {!isDemoMode && !resendConfigured && (
          <div
            role="status"
            className="mt-3 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs"
            style={{
              backgroundColor: "var(--status-warn-bg)",
              borderColor: "var(--status-warn-border)",
              color: "var(--status-warn)",
            }}
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              strokeWidth={1.75}
            />
            <span>
              Chủ không gian chưa hoàn tất gắn khóa gửi thư trên máy chủ. Bạn vẫn
              có thể lưu tùy chọn sẵn ngay bây giờ.
            </span>
          </div>
        )}

        {!isDemoMode && resendConfigured && !customDomainReady && (
          <div
            role="status"
            className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/60 px-3.5 py-2 text-[11.5px] leading-relaxed text-[var(--text-muted)]"
          >
            Hệ thống gửi thư đang ở chế độ thử nghiệm (chờ xác thực tên miền{" "}
            <span className="font-mono text-[var(--text)]">nookdesk.app</span>{" "}
            để gửi rộng rãi tới mọi thành viên).
          </div>
        )}

        {loading ? (
          <div className="mt-5 flex items-center justify-center gap-2 py-8 text-xs text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.8} />
            <span>Đang tải tùy chọn nhắc lịch...</span>
          </div>
        ) : (
          <div className="mt-4 space-y-3.5">
            {/* Master Toggle + Custom Hour Picker */}
            <div className="bento-tile bento-cream space-y-3.5 p-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[var(--w-cream-ink)]">
                    Tự động nhắc việc lúc {chosenHourLabel}
                  </div>
                  <p className="bento-muted mt-0.5 text-xs leading-relaxed">
                    Mỗi ngày gửi tối đa 1 bản tin gọn theo giờ Việt Nam (GMT+7).
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs.enabled}
                  aria-label="Bật tự động nhắc việc qua email"
                  disabled={saving}
                  onClick={() => {
                    void updatePreferences({ enabled: !prefs.enabled });
                  }}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] ${
                    prefs.enabled
                      ? "border-transparent bg-[var(--accent)]"
                      : "border-[var(--border-strong)] bg-[var(--surface)]"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`inline-block h-4 w-4 rounded-full transition-transform ${
                      prefs.enabled
                        ? "translate-x-5.5 bg-[var(--accent-fg)]"
                        : "translate-x-1 bg-[var(--text-muted)]"
                    }`}
                  />
                </button>
              </div>

              {/* Custom Hour Picker */}
              <div className="space-y-2 border-t border-[var(--w-cream-line)] pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor={hourSelectId}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--w-cream-ink)]"
                  >
                    <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Khung giờ nhận email (GMT+7)</span>
                  </label>

                  <select
                    id={hourSelectId}
                    value={prefs.sendHourVn}
                    disabled={saving}
                    onChange={(e) => {
                      const nextHour = Number.parseInt(e.target.value, 10);
                      if (Number.isInteger(nextHour)) {
                        void updatePreferences({ sendHourVn: nextHour });
                      }
                    }}
                    className="ui-input h-8 w-auto min-w-[96px] bg-[var(--surface)] px-2.5 font-mono text-xs font-semibold text-[var(--text)]"
                  >
                    {ALL_HOURS.map((h) => (
                      <option key={h} value={h}>
                        {formatHourLabel(h)}
                      </option>
                    ))}
                  </select>
                </div>

                <div
                  role="group"
                  aria-label="Chọn nhanh khung giờ nhắc"
                  className="flex flex-wrap gap-1.5"
                >
                  {HOUR_PRESETS.map((h) => {
                    const selected = prefs.sendHourVn === h;
                    return (
                      <button
                        key={h}
                        type="button"
                        disabled={saving}
                        aria-pressed={selected}
                        onClick={() => {
                          void updatePreferences({ sendHourVn: h });
                        }}
                        className={`rounded-full border px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                          selected
                            ? "border-transparent bg-[var(--accent)] text-[var(--accent-fg)]"
                            : "border-[var(--w-cream-line)] bg-[var(--surface)]/80 text-[var(--w-cream-ink)] hover:bg-[var(--surface)]"
                        }`}
                      >
                        {formatHourLabel(h)}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Digest Sections Picker */}
            <div className="ui-card space-y-2.5 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-subtle)]">
                Nội dung trong bản tin
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-xs transition-colors hover:bg-[var(--surface-muted)]/60">
                <span className="flex items-center gap-2.5 font-medium text-[var(--text)]">
                  <CalendarDays
                    className="h-4 w-4 text-[var(--text-muted)]"
                    strokeWidth={1.7}
                  />
                  <span>Lịch hẹn &amp; checklist chưa xong hôm nay</span>
                </span>
                <input
                  type="checkbox"
                  checked={prefs.includeCalendar}
                  disabled={saving}
                  onChange={(e) => {
                    void updatePreferences({
                      includeCalendar: e.target.checked,
                    });
                  }}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-xs transition-colors hover:bg-[var(--surface-muted)]/60">
                <span className="flex items-center gap-2.5 font-medium text-[var(--text)]">
                  <FolderKanban
                    className="h-4 w-4 text-[var(--text-muted)]"
                    strokeWidth={1.7}
                  />
                  <span>Đếm ngược hạn &amp; việc mở Đồ án cá nhân</span>
                </span>
                <input
                  type="checkbox"
                  checked={prefs.includeProjects}
                  disabled={saving}
                  onChange={(e) => {
                    void updatePreferences({
                      includeProjects: e.target.checked,
                    });
                  }}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-xs transition-colors hover:bg-[var(--surface-muted)]/60">
                <span className="flex items-center gap-2.5 font-medium text-[var(--text)]">
                  <BookOpen
                    className="h-4 w-4 text-[var(--text-muted)]"
                    strokeWidth={1.7}
                  />
                  <span>Số từ vựng TOEIC &amp; Sổ lỗi sai đến hạn ôn</span>
                </span>
                <input
                  type="checkbox"
                  checked={prefs.includeToeic}
                  disabled={saving}
                  onChange={(e) => {
                    void updatePreferences({
                      includeToeic: e.target.checked,
                    });
                  }}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
              </label>

              {allTopicsOff && (
                <p className="text-[11px] text-[var(--status-warn)]">
                  Hãy giữ bật ít nhất một mục để bản tin có nội dung hữu ích.
                </p>
              )}
            </div>

            {statusMessage && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs"
                style={{
                  backgroundColor: "var(--status-ok-bg)",
                  borderColor: "var(--status-ok-border)",
                  color: "var(--status-ok)",
                }}
              >
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.8}
                />
                <span>{statusMessage}</span>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs"
                style={{
                  backgroundColor: "var(--status-err-bg)",
                  borderColor: "var(--status-err-border)",
                  color: "var(--status-err)",
                }}
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.8}
                />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-3.5 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                disabled={sendingTest || saving || allTopicsOff}
                onClick={() => {
                  void handleSendTest();
                }}
                className="ui-btn-primary h-10 w-full px-4 text-xs sm:w-auto"
              >
                {sendingTest ? (
                  <>
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin"
                      strokeWidth={1.8}
                    />
                    <span>Đang gửi email mẫu...</span>
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" strokeWidth={1.8} />
                    <span>Gửi thử email nhắc ngay</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onClose}
                className="ui-btn-outline h-10 w-full px-4 text-xs sm:w-auto"
              >
                Đóng
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
