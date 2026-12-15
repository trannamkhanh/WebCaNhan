"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { Ban, Check, Loader2, Plus, Trash2, Users, X } from "lucide-react";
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

export function MemberDialog({ open, onClose, ownerEmail }: MemberDialogProps) {
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const [entries, setEntries] = useState<AllowlistEntry[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [emailInput, setEmailInput] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [removingEmail, setRemovingEmail] = useState<string | null>(null);
  const [togglingEmail, setTogglingEmail] = useState<string | null>(null);

  const ownerLower = ownerEmail.trim().toLowerCase();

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
        setListError("Không thể tải danh sách thành viên. Vui lòng thử lại.");
      }
    );

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
      unsubscribe();
    };
  }, [open]);

  const displayRows = useMemo(() => {
    if (!ownerLower) {
      return entries;
    }
    const hasOwnerRow = entries.some((entry) => entry.email === ownerLower);
    if (hasOwnerRow) {
      return entries.map((entry) =>
        entry.email === ownerLower
          ? { ...entry, role: "owner" as const, enabled: true }
          : entry
      );
    }
    const ownerRow: AllowlistEntry = {
      email: ownerLower,
      enabled: true,
      role: "owner",
      addedAt: 0,
    };
    return [ownerRow, ...entries];
  }, [entries, ownerLower]);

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

  const handleToggleBlock = async (entry: AllowlistEntry) => {
    if (ownerLower && entry.email === ownerLower) {
      return;
    }
    setFormError(null);
    setTogglingEmail(entry.email);
    try {
      if (entry.enabled) {
        await blockEmailAccess(entry.email);
      } else {
        await addAllowedEmail(entry.email);
      }
    } catch {
      setFormError("Không thể cập nhật trạng thái tài khoản lúc này.");
    } finally {
      setTogglingEmail((prev) => (prev === entry.email ? null : prev));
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
        className="ui-card relative z-10 max-h-[86dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl rounded-b-none border-b-0 pb-safe shadow-lg sm:rounded-[10px] sm:border-b sm:pb-0"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]">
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
                Tự đăng ký đang mở (5 lượt AI/ngày) · quản lý hoặc tạm khóa email
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại thành viên"
            className="ui-btn-ghost h-8 w-8 p-0"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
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
              <span>Danh sách được phép truy cập</span>
              <span className="tabular-nums">{displayRows.length}</span>
            </div>

            {loadingList ? (
              <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3.5 py-4 text-xs text-[var(--text-muted)]">
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  strokeWidth={1.7}
                />
                <span>Đang tải danh sách thành viên...</span>
              </div>
            ) : listError ? (
              <div
                role="alert"
                className="rounded-lg border px-3.5 py-3 text-xs"
                style={{
                  backgroundColor: "var(--status-err-bg)",
                  borderColor: "var(--status-err-border)",
                  color: "var(--status-err)",
                }}
              >
                {listError}
              </div>
            ) : (
              <ul className="max-h-64 divide-y divide-[var(--border)] overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                {displayRows.map((entry) => {
                  const isOwnerRow =
                    Boolean(ownerLower) && entry.email === ownerLower;
                  const isRemoving = removingEmail === entry.email;

                  return (
                    <li
                      key={entry.email}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-mono text-xs text-[var(--text)]">
                          {entry.email}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--text-subtle)]">
                          <span>
                            {isOwnerRow ? "Chủ không gian" : "Thành viên"}
                          </span>
                          {!entry.enabled && !isOwnerRow && (
                            <span
                              className="rounded border px-1.5 py-0.25 text-[10px]"
                              style={{
                                borderColor: "var(--status-warn-border)",
                                color: "var(--status-warn)",
                              }}
                            >
                              Tạm khóa
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {!isOwnerRow && (
                          <button
                            type="button"
                            onClick={() => {
                              void handleToggleBlock(entry);
                            }}
                            disabled={togglingEmail === entry.email || isRemoving}
                            aria-label={
                              entry.enabled
                                ? `Tạm khóa ${entry.email}`
                                : `Mở khóa ${entry.email}`
                            }
                            title={
                              entry.enabled
                                ? "Tạm khóa quyền truy cập tài khoản này"
                                : "Mở lại quyền truy cập tài khoản này"
                            }
                            className="ui-btn-ghost h-8 w-8 shrink-0 p-0 text-[var(--text-muted)] hover:text-[var(--text)]"
                          >
                            {togglingEmail === entry.email ? (
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin"
                                strokeWidth={1.7}
                              />
                            ) : entry.enabled ? (
                              <Ban className="h-3.5 w-3.5" strokeWidth={1.7} />
                            ) : (
                              <Check className="h-3.5 w-3.5" strokeWidth={1.8} />
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            void handleRemove(entry.email);
                          }}
                          disabled={isOwnerRow || isRemoving}
                          aria-label={
                            isOwnerRow
                              ? `Không thể xóa chủ không gian ${entry.email}`
                              : `Xóa ${entry.email}`
                          }
                          title={
                            isOwnerRow
                              ? "Không thể xóa email chủ không gian"
                              : "Xóa khỏi danh sách quản lý"
                          }
                          className="ui-btn-ghost h-8 w-8 shrink-0 p-0 text-[var(--text-muted)] hover:text-[var(--text)]"
                        >
                          {isRemoving ? (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              strokeWidth={1.7}
                            />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                          )}
                        </button>
                      </div>
                    </li>
                  );
                })}
                {displayRows.length === 0 && (
                  <li className="px-3.5 py-4 text-center text-xs text-[var(--text-subtle)]">
                    Chưa có thành viên nào được cấp quyền.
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
