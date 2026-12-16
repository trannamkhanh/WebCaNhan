"use client";

import React, {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Ban,
  Check,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useOptionalAuth } from "@/components/auth/auth-provider";
import type { RegisteredAccountSummary } from "@/lib/admin/users-server";
import {
  addAllowedEmail,
  blockEmailAccess,
  removeAllowedEmail,
  subscribeAllowlist,
  validateEmailInput,
} from "@/lib/firebase/allowlist-client";
import type { AllowlistEntry } from "@/types/domain";

export interface MemberDialogProps {
  open: boolean;
  onClose: () => void;
  ownerEmail: string;
}

interface UnifiedAccountRow {
  email: string;
  displayName: string | null;
  isOwner: boolean;
  enabled: boolean;
  registered: boolean;
  inAllowlist: boolean;
  emailVerified: boolean | null;
  providers: Array<"google" | "password" | "other">;
  aiUsedToday: number | null;
  aiLimitToday: number | null;
  createdAt: number | null;
}

function formatShortDateVi(ms: number | null): string | null {
  if (!ms || !Number.isFinite(ms)) return null;
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(new Date(ms));
  } catch {
    return null;
  }
}

export function MemberDialog({ open, onClose, ownerEmail }: MemberDialogProps) {
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const onCloseRef = useRef(onClose);
  const auth = useOptionalAuth();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const [entries, setEntries] = useState<AllowlistEntry[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [registeredUsers, setRegisteredUsers] = useState<
    RegisteredAccountSummary[]
  >([]);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [accountsError, setAccountsError] = useState<string | null>(null);

  const [emailInput, setEmailInput] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [removingEmail, setRemovingEmail] = useState<string | null>(null);
  const [togglingEmail, setTogglingEmail] = useState<string | null>(null);

  const ownerLower = ownerEmail.trim().toLowerCase();

  const loadRegisteredUsers = useCallback(async () => {
    if (!auth || auth.isDemoMode || !auth.isOwner) {
      setRegisteredUsers([]);
      setAccountsError(null);
      return;
    }

    setLoadingAccounts(true);
    setAccountsError(null);
    try {
      const token = await auth.getIdToken();
      const res = await fetch("/api/admin/users", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
        },
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error("LOAD_FAILED");
      }
      const data = (await res.json()) as {
        users?: RegisteredAccountSummary[];
      };
      setRegisteredUsers(Array.isArray(data.users) ? data.users : []);
    } catch {
      setAccountsError(
        "Chưa tải được danh sách tài khoản tự đăng ký lúc này."
      );
    } finally {
      setLoadingAccounts(false);
    }
  }, [auth]);

  useEffect(() => {
    if (!open) return;

    setLoadingList(true);
    setListError(null);
    setFormError(null);

    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 10);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    const unsubscribe = subscribeAllowlist(
      (nextEntries) => {
        setEntries(nextEntries);
        setLoadingList(false);
        setListError(null);
      },
      () => {
        setLoadingList(false);
        setListError("Không thể tải danh sách quản lý. Vui lòng thử lại.");
      }
    );

    void loadRegisteredUsers();

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
      unsubscribe();
    };
  }, [open, loadRegisteredUsers]);

  const displayRows = useMemo<UnifiedAccountRow[]>(() => {
    const allowlistByEmail = new Map<string, AllowlistEntry>();
    for (const entry of entries) {
      allowlistByEmail.set(entry.email.toLowerCase(), entry);
    }

    const rowsByEmail = new Map<string, UnifiedAccountRow>();

    // 1. All real registered Firebase Auth accounts (Google + Email/Password)
    for (const reg of registeredUsers) {
      const emailLower = reg.email.toLowerCase();
      const allowEntry = allowlistByEmail.get(emailLower);
      const isOwnerRow =
        reg.isOwner || (Boolean(ownerLower) && emailLower === ownerLower);
      const isBlocked =
        !isOwnerRow && (reg.blocked || allowEntry?.enabled === false);

      rowsByEmail.set(emailLower, {
        email: emailLower,
        displayName: reg.displayName,
        isOwner: isOwnerRow,
        enabled: !isBlocked,
        registered: true,
        inAllowlist: Boolean(allowEntry),
        emailVerified: reg.emailVerified,
        providers: reg.providers,
        aiUsedToday: reg.aiUsedToday,
        aiLimitToday: reg.aiLimitToday,
        createdAt: reg.createdAt,
      });
    }

    // 2. Include manually added or pre-blocked allowlist entries not yet registered
    for (const entry of entries) {
      const emailLower = entry.email.toLowerCase();
      if (rowsByEmail.has(emailLower)) {
        continue;
      }
      const isOwnerRow = Boolean(ownerLower) && emailLower === ownerLower;
      rowsByEmail.set(emailLower, {
        email: emailLower,
        displayName: null,
        isOwner: isOwnerRow,
        enabled: isOwnerRow ? true : entry.enabled,
        registered: false,
        inAllowlist: true,
        emailVerified: null,
        providers: [],
        aiUsedToday: null,
        aiLimitToday: isOwnerRow ? null : 5,
        createdAt: entry.addedAt > 0 ? entry.addedAt : null,
      });
    }

    // 3. Always ensure owner row is shown even if standalone or before API returns
    if (ownerLower && !rowsByEmail.has(ownerLower)) {
      rowsByEmail.set(ownerLower, {
        email: ownerLower,
        displayName: null,
        isOwner: true,
        enabled: true,
        registered: true,
        inAllowlist: allowlistByEmail.has(ownerLower),
        emailVerified: true,
        providers: [],
        aiUsedToday: null,
        aiLimitToday: null,
        createdAt: null,
      });
    }

    return Array.from(rowsByEmail.values()).sort((a, b) => {
      if (a.isOwner !== b.isOwner) return a.isOwner ? -1 : 1;
      if (a.registered !== b.registered) return a.registered ? -1 : 1;
      return (b.createdAt ?? 0) - (a.createdAt ?? 0);
    });
  }, [entries, ownerLower, registeredUsers]);

  if (!open) {
    return null;
  }

  const handleAdd = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);

    const normalized = validateEmailInput(emailInput);
    if (!normalized) {
      setFormError("Vui lòng nhập địa chỉ Gmail hợp lệ.");
      return;
    }

    if (ownerLower && normalized === ownerLower) {
      setFormError("Tài khoản chủ không gian đã có quyền truy cập mặc định.");
      return;
    }

    setAdding(true);
    try {
      await addAllowedEmail(normalized);
      setEmailInput("");
    } catch {
      setFormError("Không thể thêm thành viên lúc này. Vui lòng thử lại.");
    } finally {
      setAdding(false);
    }
  };

  const handleToggleBlock = async (row: UnifiedAccountRow) => {
    if (row.isOwner) {
      return;
    }
    setFormError(null);
    setTogglingEmail(row.email);
    try {
      if (row.enabled) {
        await blockEmailAccess(row.email);
      } else {
        await addAllowedEmail(row.email);
      }
      setRegisteredUsers((prev) =>
        prev.map((u) =>
          u.email.toLowerCase() === row.email
            ? { ...u, blocked: row.enabled }
            : u
        )
      );
    } catch {
      setFormError("Không thể cập nhật trạng thái tài khoản lúc này.");
    } finally {
      setTogglingEmail((prev) => (prev === row.email ? null : prev));
    }
  };

  const handleRemove = async (targetEmail: string) => {
    if (ownerLower && targetEmail === ownerLower) {
      return;
    }
    setFormError(null);
    setRemovingEmail(targetEmail);
    try {
      await removeAllowedEmail(targetEmail);
      setRegisteredUsers((prev) =>
        prev.map((u) =>
          u.email.toLowerCase() === targetEmail ? { ...u, blocked: false } : u
        )
      );
    } catch {
      setFormError("Không thể xóa thành viên. Vui lòng thử lại.");
    } finally {
      setRemovingEmail((prev) => (prev === targetEmail ? null : prev));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div
        className="fixed inset-0 bg-black/45"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bento-tile relative z-10 max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-[24px] rounded-b-none border border-[var(--border-strong)] bg-[var(--surface)] pb-safe shadow-lg sm:rounded-[24px] sm:pb-0"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]">
              <Users className="h-4 w-4" strokeWidth={1.7} />
            </div>
            <div>
              <h2
                id={titleId}
                className="text-sm font-semibold tracking-tight text-[var(--text)]"
              >
                Quản lý thành viên
              </h2>
              <p className="text-xs text-[var(--text-subtle)]">
                Tự đăng ký đang mở (5 lượt AI/ngày) · xem &amp; tạm khóa tài
                khoản
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            {auth && !auth.isDemoMode && auth.isOwner && (
              <button
                type="button"
                onClick={() => {
                  void loadRegisteredUsers();
                }}
                disabled={loadingAccounts}
                aria-label="Làm mới danh sách tài khoản"
                title="Làm mới danh sách"
                className="ui-btn-ghost h-8 w-8 rounded-full p-0"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loadingAccounts ? "animate-spin" : ""}`}
                  strokeWidth={1.8}
                />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng hộp thoại thành viên"
              className="ui-btn-ghost h-8 w-8 rounded-full p-0"
            >
              <X className="h-4 w-4" strokeWidth={1.7} />
            </button>
          </div>
        </div>

        <div className="space-y-4 p-4 sm:p-5">
          <form onSubmit={handleAdd} className="space-y-2">
            <label
              htmlFor="allowlist-email-input"
              className="block text-xs font-medium text-[var(--text-muted)]"
            >
              Mời thêm Gmail mới
            </label>
            <div className="flex items-center gap-2">
              <input
                ref={inputRef}
                id="allowlist-email-input"
                type="email"
                value={emailInput}
                onChange={(e) => {
                  setEmailInput(e.target.value);
                  if (formError) setFormError(null);
                }}
                placeholder="banbe@gmail.com"
                autoComplete="off"
                disabled={adding}
                className="ui-input h-10 flex-1 px-3 text-sm sm:h-9"
              />
              <button
                type="submit"
                disabled={adding}
                className="ui-btn-primary h-10 shrink-0 px-3.5 text-xs sm:h-9"
              >
                {adding ? (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    strokeWidth={1.7}
                  />
                ) : (
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.7} />
                )}
                <span>Thêm</span>
              </button>
            </div>
            {formError && (
              <p
                role="alert"
                className="text-xs"
                style={{ color: "var(--status-err)" }}
              >
                {formError}
              </p>
            )}
          </form>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--text-subtle)]">
              <span>Tài khoản đã đăng ký &amp; danh sách quản lý</span>
              <span className="font-mono tabular-nums">
                {displayRows.length}
              </span>
            </div>

            {accountsError && (
              <div
                role="alert"
                className="rounded-xl border px-3 py-2 text-xs"
                style={{
                  backgroundColor: "var(--status-warn-bg)",
                  borderColor: "var(--status-warn-border)",
                  color: "var(--status-warn)",
                }}
              >
                {accountsError}
              </div>
            )}

            {loadingList && loadingAccounts ? (
              <div className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-3.5 py-4 text-xs text-[var(--text-muted)]">
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  strokeWidth={1.7}
                />
                <span>Đang tải danh sách thành viên...</span>
              </div>
            ) : listError ? (
              <div
                role="alert"
                className="rounded-xl border px-3.5 py-3 text-xs"
                style={{
                  backgroundColor: "var(--status-err-bg)",
                  borderColor: "var(--status-err-border)",
                  color: "var(--status-err)",
                }}
              >
                {listError}
              </div>
            ) : (
              <ul className="max-h-72 divide-y divide-[var(--border)] overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--bg)]">
                {displayRows.map((row) => {
                  const isRemoving = removingEmail === row.email;
                  const isToggling = togglingEmail === row.email;
                  const dateLabel = formatShortDateVi(row.createdAt);

                  return (
                    <li
                      key={row.email}
                      className="flex items-center justify-between gap-3 px-3.5 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-mono text-xs font-medium text-[var(--text)]">
                            {row.email}
                          </span>
                          {row.displayName && (
                            <span className="hidden truncate text-[11px] text-[var(--text-subtle)] sm:inline">
                              · {row.displayName}
                            </span>
                          )}
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-subtle)]">
                          <span className="font-medium text-[var(--text-muted)]">
                            {row.isOwner
                              ? "Chủ không gian"
                              : row.registered
                                ? "Đã đăng ký"
                                : "Chưa đăng ký"}
                          </span>

                          {row.providers.includes("google") && (
                            <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.25 text-[10px]">
                              Google
                            </span>
                          )}

                          {row.providers.includes("password") && (
                            <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.25 text-[10px]">
                              Email
                            </span>
                          )}

                          {row.registered && row.aiLimitToday !== null && (
                            <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.25 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                              {row.aiUsedToday ?? 0}/{row.aiLimitToday} AI
                            </span>
                          )}

                          {row.emailVerified === false && !row.isOwner && (
                            <span
                              className="rounded-full border px-1.5 py-0.25 text-[10px]"
                              style={{
                                borderColor: "var(--status-warn-border)",
                                color: "var(--status-warn)",
                              }}
                            >
                              Chưa xác minh
                            </span>
                          )}

                          {!row.enabled && !row.isOwner && (
                            <span
                              className="rounded-full border px-1.5 py-0.25 text-[10px] font-medium"
                              style={{
                                backgroundColor: "var(--status-err-bg)",
                                borderColor: "var(--status-err-border)",
                                color: "var(--status-err)",
                              }}
                            >
                              Tạm khóa
                            </span>
                          )}

                          {dateLabel && (
                            <span className="text-[10px] opacity-75">
                              · {dateLabel}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {!row.isOwner && (
                          <button
                            type="button"
                            onClick={() => {
                              void handleToggleBlock(row);
                            }}
                            disabled={isToggling || isRemoving}
                            aria-label={
                              row.enabled
                                ? `Tạm khóa ${row.email}`
                                : `Mở khóa ${row.email}`
                            }
                            title={
                              row.enabled
                                ? "Tạm khóa quyền truy cập tài khoản này"
                                : "Mở lại quyền truy cập tài khoản này"
                            }
                            className="ui-btn-ghost h-8 w-8 shrink-0 rounded-full p-0 text-[var(--text-muted)] hover:text-[var(--text)]"
                          >
                            {isToggling ? (
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin"
                                strokeWidth={1.7}
                              />
                            ) : row.enabled ? (
                              <Ban className="h-3.5 w-3.5" strokeWidth={1.7} />
                            ) : (
                              <Check
                                className="h-3.5 w-3.5"
                                strokeWidth={1.8}
                              />
                            )}
                          </button>
                        )}

                        {row.inAllowlist && !row.isOwner && (
                          <button
                            type="button"
                            onClick={() => {
                              void handleRemove(row.email);
                            }}
                            disabled={isRemoving || isToggling}
                            aria-label={`Xóa ${row.email}`}
                            title="Xóa khỏi danh sách ghi chú quản lý"
                            className="ui-btn-ghost h-8 w-8 shrink-0 rounded-full p-0 text-[var(--text-muted)] hover:text-[var(--text)]"
                          >
                            {isRemoving ? (
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin"
                                strokeWidth={1.7}
                              />
                            ) : (
                              <Trash2
                                className="h-3.5 w-3.5"
                                strokeWidth={1.7}
                              />
                            )}
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
                {displayRows.length === 0 && (
                  <li className="px-3.5 py-4 text-center text-xs text-[var(--text-subtle)]">
                    Chưa có tài khoản nào được ghi nhận.
                  </li>
                )}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
