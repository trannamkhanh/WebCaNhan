"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertCircle,
  CircleDot,
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Link2,
  Loader2,
  MessageSquare,
  RefreshCw,
  Star,
  Unlink,
  X,
} from "lucide-react";
import { useOptionalAuth } from "@/components/auth/auth-provider";
import {
  createDemoGitHubSnapshot,
  parseGitHubRepoInput,
  type GitHubRepoSnapshot,
} from "@/lib/projects/github-types";
import type { ProjectDoc } from "@/types/domain";

export interface ProjectGitHubPanelProps {
  project: ProjectDoc;
  onSaveRepo: (githubRepo: string | null) => Promise<void> | void;
  isDemoMode?: boolean;
}

const BANNED_UI_TERMS =
  /\b(firestore|firebase|api|sdk|vercel|render|json|zod|authorization|bearer|token|unauthorized|forbidden|missing|invalid|expired|permission-denied|unavailable|network|offline|error|exception|failed|fetch)\b/i;

function getFriendlyError(err: unknown, fallback: string): string {
  if (err instanceof Error) {
    const msg = err.message.trim();
    if (msg && !BANNED_UI_TERMS.test(msg)) {
      return msg;
    }
  }
  return fallback;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isGitHubRepoSnapshot(value: unknown): value is GitHubRepoSnapshot {
  if (!isPlainObject(value) || !isPlainObject(value.repo)) {
    return false;
  }
  return (
    typeof value.repo.fullName === "string" &&
    Array.isArray(value.pulls) &&
    Array.isArray(value.issues) &&
    Array.isArray(value.commits)
  );
}

function mapGitHubHttpError(status: number, payload: unknown): string {
  const record = isPlainObject(payload) ? payload : null;
  const code = typeof record?.code === "string" ? record.code : "";
  const rawMessage =
    typeof record?.error === "string" ? record.error.trim() : "";

  if (
    status === 401 ||
    code === "AUTH_ERROR" ||
    code === "INVALID_TOKEN" ||
    code === "UNAUTHORIZED"
  ) {
    return "Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.";
  }

  if (status === 404 || code === "REPO_NOT_FOUND") {
    return "Không tìm thấy kho mã nguồn trên GitHub hoặc kho đang ở chế độ riêng tư chưa được cấp quyền truy cập.";
  }

  if (status === 429 || code === "RATE_LIMITED") {
    return "GitHub đang tạm giới hạn lượt truy vấn. Vui lòng đợi một lát rồi thử lại.";
  }

  if (status === 403 || code === "REPO_FORBIDDEN" || code === "FORBIDDEN") {
    if (rawMessage && !BANNED_UI_TERMS.test(rawMessage)) {
      return rawMessage;
    }
    return "Không có quyền truy cập kho mã nguồn GitHub này. Vui lòng kiểm tra lại quyền truy cập.";
  }

  if (status === 504 || code === "UPSTREAM_TIMEOUT") {
    return "Kết nối tới GitHub quá thời gian phản hồi. Vui lòng thử lại sau.";
  }

  if (rawMessage && !BANNED_UI_TERMS.test(rawMessage)) {
    return rawMessage;
  }

  return "Không thể tải dữ liệu từ GitHub lúc này. Vui lòng thử lại sau.";
}

function formatDateDdMmYyyy(isoString: string | null | undefined): string | null {
  if (!isoString) {
    return null;
  }
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  const dd = String(parsed.getDate()).padStart(2, "0");
  const mm = String(parsed.getMonth() + 1).padStart(2, "0");
  const yyyy = parsed.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function safeExternalUrl(rawUrl: string, fallback: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return fallback;
  }
  return fallback;
}

/**
 * Read-only GitHub tracker panel displaying repository metadata, open pull requests,
 * open issues, and latest commits with strict AbortController race-safety.
 */
export function ProjectGitHubPanel({
  project,
  onSaveRepo,
  isDemoMode,
}: ProjectGitHubPanelProps) {
  const auth = useOptionalAuth();
  const effectiveDemoMode = isDemoMode ?? auth?.isDemoMode ?? false;

  const savedRepo = useMemo(
    () => parseGitHubRepoInput(project.githubRepo ?? "")?.fullName ?? null,
    [project.githubRepo]
  );

  const [repoInput, setRepoInput] = useState(project.githubRepo ?? "");
  const [snapshot, setSnapshot] = useState<GitHubRepoSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [savingRepo, setSavingRepo] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const getIdTokenRef = useRef(auth?.getIdToken);
  getIdTokenRef.current = auth?.getIdToken;

  const prevProjectIdRef = useRef(project.id);
  const skipNextPropLoadRef = useRef<{ projectId: string; repo: string } | null>(
    null
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const loadSnapshot = useCallback(
    async (fullName: string) => {
      abortRef.current?.abort();

      if (effectiveDemoMode) {
        abortRef.current = null;
        if (!mountedRef.current) {
          return;
        }
        setErrorMessage(null);
        setIsLoading(false);
        setSnapshot(createDemoGitHubSnapshot(fullName));
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      setIsLoading(true);
      setErrorMessage(null);
      setSnapshot((prev) =>
        prev && prev.repo.fullName.toLowerCase() !== fullName.toLowerCase()
          ? null
          : prev
      );

      try {
        const getIdToken = getIdTokenRef.current;
        if (!getIdToken) {
          if (
            controller.signal.aborted ||
            !mountedRef.current ||
            abortRef.current !== controller
          ) {
            return;
          }
          setErrorMessage(
            "Vui lòng đăng nhập bằng tài khoản được cấp quyền để tải dữ liệu GitHub."
          );
          return;
        }

        const token = (await getIdToken()).trim();
        if (
          controller.signal.aborted ||
          !mountedRef.current ||
          abortRef.current !== controller
        ) {
          return;
        }

        if (!token) {
          setErrorMessage(
            "Phiên đăng nhập chưa sẵn sàng. Vui lòng thử lại hoặc đăng nhập lại."
          );
          return;
        }

        const res = await fetch(
          `/api/projects/github?repo=${encodeURIComponent(fullName)}`,
          {
            method: "GET",
            headers: {
              Authorization: `Bearer ${token}`,
            },
            signal: controller.signal,
          }
        );
        if (
          controller.signal.aborted ||
          !mountedRef.current ||
          abortRef.current !== controller
        ) {
          return;
        }

        let payload: unknown = null;
        try {
          payload = await res.json();
        } catch {
          payload = null;
        }
        if (
          controller.signal.aborted ||
          !mountedRef.current ||
          abortRef.current !== controller
        ) {
          return;
        }

        if (!res.ok) {
          setErrorMessage(mapGitHubHttpError(res.status, payload));
          return;
        }

        if (!isGitHubRepoSnapshot(payload)) {
          setErrorMessage(
            "Dữ liệu trả về từ GitHub chưa đúng định dạng mong đợi. Vui lòng thử lại."
          );
          return;
        }

        setSnapshot(payload);
        setErrorMessage(null);
      } catch (err) {
        if (
          controller.signal.aborted ||
          !mountedRef.current ||
          abortRef.current !== controller
        ) {
          return;
        }
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        setErrorMessage(
          getFriendlyError(
            err,
            "Không thể tải dữ liệu từ GitHub lúc này. Vui lòng thử lại sau."
          )
        );
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          if (mountedRef.current) {
            setIsLoading(false);
          }
        }
      }
    },
    [effectiveDemoMode]
  );

  useEffect(() => {
    const projectChanged = prevProjectIdRef.current !== project.id;
    prevProjectIdRef.current = project.id;

    setRepoInput(project.githubRepo ?? "");

    if (projectChanged) {
      abortRef.current?.abort();
      abortRef.current = null;
      setSnapshot(null);
      setErrorMessage(null);
      setIsLoading(false);
    }

    if (!savedRepo) {
      abortRef.current?.abort();
      abortRef.current = null;
      setSnapshot(null);
      setErrorMessage(null);
      setIsLoading(false);
      return;
    }

    const skipped = skipNextPropLoadRef.current;
    if (
      !projectChanged &&
      skipped &&
      skipped.projectId === project.id &&
      skipped.repo === savedRepo
    ) {
      skipNextPropLoadRef.current = null;
      return;
    }
    skipNextPropLoadRef.current = null;

    void loadSnapshot(savedRepo);
  }, [loadSnapshot, project.githubRepo, project.id, savedRepo]);

  const handleSaveAndLoad = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    if (savingRepo) {
      return;
    }

    const parsed = parseGitHubRepoInput(repoInput);
    if (!parsed) {
      setErrorMessage(
        "Định dạng kho mã nguồn không hợp lệ. Vui lòng nhập theo dạng ten-tai-khoan/ten-kho hoặc liên kết github.com."
      );
      return;
    }

    setErrorMessage(null);
    setRepoInput(parsed.fullName);

    const targetProjectId = project.id;
    skipNextPropLoadRef.current =
      parsed.fullName !== savedRepo
        ? {
            projectId: targetProjectId,
            repo: parsed.fullName,
          }
        : null;

    setSavingRepo(true);
    try {
      await onSaveRepo(parsed.fullName);
    } catch (err) {
      skipNextPropLoadRef.current = null;
      if (mountedRef.current && prevProjectIdRef.current === targetProjectId) {
        setErrorMessage(
          getFriendlyError(
            err,
            "Không thể lưu liên kết kho GitHub lúc này. Vui lòng thử lại."
          )
        );
      }
      return;
    } finally {
      if (mountedRef.current) {
        setSavingRepo(false);
      }
    }

    if (!mountedRef.current || prevProjectIdRef.current !== targetProjectId) {
      return;
    }

    void loadSnapshot(parsed.fullName);
  };

  const handleRefresh = () => {
    if (!savedRepo || isLoading || savingRepo) {
      return;
    }
    void loadSnapshot(savedRepo);
  };

  const handleUnlink = async () => {
    if (!savedRepo || savingRepo) {
      return;
    }
    const targetProjectId = project.id;
    setErrorMessage(null);
    setSavingRepo(true);

    try {
      await onSaveRepo(null);
      if (!mountedRef.current || prevProjectIdRef.current !== targetProjectId) {
        return;
      }
      abortRef.current?.abort();
      abortRef.current = null;
      setIsLoading(false);
      setSnapshot(null);
      setRepoInput("");
    } catch (err) {
      if (mountedRef.current && prevProjectIdRef.current === targetProjectId) {
        setErrorMessage(
          getFriendlyError(
            err,
            "Không thể gỡ liên kết kho GitHub lúc này. Vui lòng thử lại."
          )
        );
      }
    } finally {
      if (mountedRef.current) {
        setSavingRepo(false);
      }
    }
  };

  const pushedDateLabel = formatDateDdMmYyyy(snapshot?.repo.pushedAt);

  return (
    <div className="space-y-4">
      {/* Repo configuration bar */}
      <form
        onSubmit={handleSaveAndLoad}
        className="ui-card flex flex-col gap-2.5 p-3.5 sm:p-4 lg:flex-row lg:items-center"
      >
        <div className="relative min-w-0 flex-1">
          <Link2
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-subtle)]"
            strokeWidth={1.7}
            aria-hidden="true"
          />
          <input
            type="text"
            aria-label="Kho mã nguồn GitHub"
            disabled={savingRepo}
            value={repoInput}
            onChange={(e) => setRepoInput(e.target.value)}
            placeholder="Dán link GitHub hoặc nhập ten-tai-khoan/ten-kho..."
            className="ui-input h-10 pr-3 pl-9 text-base sm:h-9 sm:text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={savingRepo}
            className="ui-btn-primary h-10 px-3.5 text-xs sm:h-9"
          >
            {savingRepo ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.7} />
            ) : (
              <Link2 className="h-3.5 w-3.5" strokeWidth={1.7} />
            )}
            <span>Lưu &amp; Tải</span>
          </button>

          <button
            type="button"
            disabled={isLoading || savingRepo || !savedRepo}
            onClick={handleRefresh}
            className="ui-btn-outline h-10 px-3 text-xs sm:h-9"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`}
              strokeWidth={1.7}
            />
            <span>Làm mới</span>
          </button>

          {savedRepo && (
            <button
              type="button"
              disabled={savingRepo}
              onClick={() => void handleUnlink()}
              className="ui-btn-ghost h-10 px-3 text-xs sm:h-9"
            >
              <Unlink className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Gỡ liên kết</span>
            </button>
          )}
        </div>
      </form>

      {/* Demo mode notice */}
      {effectiveDemoMode && snapshot && (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3.5 py-2 text-xs text-[var(--text-muted)]">
          Đang xem dữ liệu mẫu cho kho mã nguồn trên GitHub.
        </div>
      )}

      {/* Inline error notice */}
      {errorMessage && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs"
          style={{
            backgroundColor: "var(--status-err-bg)",
            borderColor: "var(--status-err-border)",
            color: "var(--status-err)",
          }}
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.7} />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            aria-label="Đóng thông báo lỗi"
            className="ui-btn-ghost h-7 w-7 shrink-0 p-0"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.7} />
          </button>
        </div>
      )}

      {/* Empty state when no repo is attached */}
      {!savedRepo && !snapshot && !isLoading && (
        <div className="ui-card flex flex-col items-center justify-center px-4 py-10 text-center">
          <GitBranch
            className="mb-2.5 h-6 w-6 text-[var(--text-subtle)]"
            strokeWidth={1.7}
          />
          <h3 className="text-sm font-medium text-[var(--text)]">
            Chưa liên kết kho mã nguồn GitHub
          </h3>
          <p className="mt-1 max-w-lg text-xs leading-relaxed text-[var(--text-subtle)]">
            Dán đường dẫn GitHub hoặc nhập theo mẫu{" "}
            <span className="font-mono text-[var(--text-muted)]">
              trannamkhanh/WebCaNhan
            </span>{" "}
            ở ô phía trên để theo dõi Pull Request, Issue và các commit mới
            nhất. Kho công khai sẽ tải ngay lập tức; kho riêng tư cần cấu hình
            mã truy cập trên máy chủ.
          </p>
        </div>
      )}

      {/* Loading state before first snapshot arrives */}
      {isLoading && !snapshot && (
        <div
          aria-busy="true"
          className="ui-card flex items-center justify-center gap-2.5 px-4 py-10 text-xs text-[var(--text-muted)]"
        >
          <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
          <span>Đang tải thông tin kho mã nguồn GitHub...</span>
        </div>
      )}

      {/* 4 Snapshot Sections */}
      {snapshot && (
        <div className="space-y-4">
          {/* 1. Repo Summary Card */}
          <section
            aria-label="Tổng quan kho mã nguồn"
            className="bento-tile bento-jet space-y-3 p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 space-y-1.5">
                <div
                  className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em]"
                  style={{ color: "var(--w-jet-accent)" }}
                >
                  $ github
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={safeExternalUrl(
                      snapshot.repo.htmlUrl,
                      `https://github.com/${snapshot.repo.fullName}`
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 font-mono text-sm font-semibold text-[var(--w-jet-ink)] hover:underline focus-visible:underline"
                  >
                    <span>{snapshot.repo.fullName}</span>
                    <ExternalLink
                      className="h-3.5 w-3.5 shrink-0 bento-muted"
                      strokeWidth={1.7}
                      aria-hidden="true"
                    />
                  </a>

                  <span className="rounded-md border border-[var(--w-jet-line)] bg-white/5 px-2 py-0.5 text-[11px] font-medium text-[var(--w-jet-ink)]">
                    {snapshot.repo.isPrivate ? "Riêng tư" : "Công khai"}
                  </span>
                </div>

                {snapshot.repo.description && (
                  <p className="text-xs leading-relaxed bento-muted">
                    {snapshot.repo.description}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--w-jet-line)] pt-3 text-xs">
              {snapshot.repo.language && (
                <span className="rounded-md border border-[var(--w-jet-line)] bg-white/5 px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--w-jet-ink)]">
                  {snapshot.repo.language}
                </span>
              )}

              <span className="inline-flex items-center gap-1 rounded-md border border-[var(--w-jet-line)] bg-white/5 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--w-jet-ink)]">
                <Star
                  className="h-3 w-3"
                  strokeWidth={1.7}
                  style={{ color: "var(--w-jet-accent)" }}
                />
                <span>{snapshot.repo.stars} sao</span>
              </span>

              <span
                className="inline-flex items-center gap-1 rounded-md border border-[var(--w-jet-line)] bg-white/5 px-2 py-0.5 font-mono text-[11px] font-semibold"
                style={{ color: "var(--w-jet-accent)" }}
              >
                <GitBranch className="h-3 w-3" strokeWidth={1.7} />
                <span>{snapshot.repo.defaultBranch}</span>
              </span>

              <span className="inline-flex items-center gap-1 rounded-md border border-[var(--w-jet-line)] bg-white/5 px-2 py-0.5 text-[11px] tabular-nums text-[var(--w-jet-ink)]">
                <CircleDot className="h-3 w-3 bento-muted" strokeWidth={1.7} />
                <span>{snapshot.repo.openIssuesCount} issue mở</span>
              </span>

              {pushedDateLabel && (
                <span className="rounded-md border border-[var(--w-jet-line)] bg-white/5 px-2 py-0.5 text-[11px] tabular-nums bento-muted">
                  Đẩy mã {pushedDateLabel}
                </span>
              )}
            </div>
          </section>

          {/* Pull Requests & Issues */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* 2. Open Pull Requests */}
            <section className="ui-card flex flex-col gap-3 p-4">
              <header className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
                <div className="flex items-center gap-2">
                  <GitPullRequest
                    className="h-4 w-4 text-[var(--text-muted)]"
                    strokeWidth={1.7}
                  />
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text)]">
                    Pull Request đang mở
                  </h3>
                </div>
                <span className="tabular-nums rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                  {snapshot.pulls.length}
                </span>
              </header>

              {snapshot.pulls.length === 0 ? (
                <p className="py-4 text-center text-xs text-[var(--text-subtle)]">
                  Hiện không có Pull Request nào đang mở.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {snapshot.pulls.map((pr) => {
                    const updatedLabel = formatDateDdMmYyyy(pr.updatedAt);
                    const visibleLabels = pr.labels.slice(0, 5);
                    return (
                      <li
                        key={pr.number}
                        className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-subtle)]">
                          <span className="font-mono font-medium text-[var(--text-muted)]">
                            #{pr.number}
                          </span>
                          {pr.draft && (
                            <span className="rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                              Nháp
                            </span>
                          )}
                          <span>· {pr.author}</span>
                          {updatedLabel && (
                            <span className="tabular-nums">
                              · {updatedLabel}
                            </span>
                          )}
                        </div>

                        <a
                          href={safeExternalUrl(
                            pr.htmlUrl,
                            `https://github.com/${snapshot.repo.fullName}/pull/${pr.number}`
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-flex items-baseline gap-1 text-sm font-medium leading-snug text-[var(--text)] hover:underline focus-visible:underline"
                        >
                          <span>{pr.title}</span>
                          <ExternalLink
                            className="h-3 w-3 shrink-0 translate-y-0.5 text-[var(--text-subtle)]"
                            strokeWidth={1.7}
                            aria-hidden="true"
                          />
                        </a>

                        {visibleLabels.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {visibleLabels.map((label) => (
                              <span
                                key={label}
                                className="rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)]"
                              >
                                {label}
                              </span>
                            ))}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* 3. Open Issues */}
            <section className="ui-card flex flex-col gap-3 p-4">
              <header className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
                <div className="flex items-center gap-2">
                  <CircleDot
                    className="h-4 w-4 text-[var(--text-muted)]"
                    strokeWidth={1.7}
                  />
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text)]">
                    Issue đang mở
                  </h3>
                </div>
                <span className="tabular-nums rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                  {snapshot.issues.length}
                </span>
              </header>

              {snapshot.issues.length === 0 ? (
                <p className="py-4 text-center text-xs text-[var(--text-subtle)]">
                  Hiện không có Issue nào đang mở.
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {snapshot.issues.map((issue) => {
                    const updatedLabel = formatDateDdMmYyyy(issue.updatedAt);
                    const visibleLabels = issue.labels.slice(0, 5);
                    return (
                      <li
                        key={issue.number}
                        className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-subtle)]">
                          <span className="font-mono font-medium text-[var(--text-muted)]">
                            #{issue.number}
                          </span>
                          <span>· {issue.author}</span>
                          {updatedLabel && (
                            <span className="tabular-nums">
                              · {updatedLabel}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            ·
                            <MessageSquare
                              className="h-3 w-3"
                              strokeWidth={1.7}
                            />
                            {issue.comments}
                          </span>
                        </div>

                        <a
                          href={safeExternalUrl(
                            issue.htmlUrl,
                            `https://github.com/${snapshot.repo.fullName}/issues/${issue.number}`
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-flex items-baseline gap-1 text-sm font-medium leading-snug text-[var(--text)] hover:underline focus-visible:underline"
                        >
                          <span>{issue.title}</span>
                          <ExternalLink
                            className="h-3 w-3 shrink-0 translate-y-0.5 text-[var(--text-subtle)]"
                            strokeWidth={1.7}
                            aria-hidden="true"
                          />
                        </a>

                        {visibleLabels.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {visibleLabels.map((label) => (
                              <span
                                key={label}
                                className="rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)]"
                              >
                                {label}
                              </span>
                            ))}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          {/* 4. Latest Commits */}
          <section className="ui-card flex flex-col gap-3 p-4">
            <header className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-2.5">
              <div className="flex items-center gap-2">
                <GitCommitHorizontal
                  className="h-4 w-4 text-[var(--text-muted)]"
                  strokeWidth={1.7}
                />
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text)]">
                  Commit gần nhất
                </h3>
              </div>
              <span className="tabular-nums rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                {snapshot.commits.length}
              </span>
            </header>

            {snapshot.commits.length === 0 ? (
              <p className="py-4 text-center text-xs text-[var(--text-subtle)]">
                Kho mã nguồn chưa có commit nào.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {snapshot.commits.map((commit) => {
                  const commitDateLabel = formatDateDdMmYyyy(
                    commit.committedAt
                  );
                  return (
                    <li
                      key={commit.sha}
                      className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                    >
                      <div className="flex min-w-0 items-baseline gap-2">
                        <span className="shrink-0 rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--text)]">
                          {commit.shortSha}
                        </span>
                        <a
                          href={safeExternalUrl(
                            commit.htmlUrl,
                            `https://github.com/${snapshot.repo.fullName}/commit/${commit.sha}`
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="truncate text-sm font-medium text-[var(--text)] hover:underline focus-visible:underline"
                        >
                          {commit.messageHeadline}
                        </a>
                      </div>

                      <div className="flex shrink-0 items-center gap-2 text-[11px] text-[var(--text-subtle)]">
                        <span>{commit.authorName}</span>
                        {commitDateLabel && (
                          <span className="tabular-nums">
                            · {commitDateLabel}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
