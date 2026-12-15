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
  AlertCircle,
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  PROJECT_RESOURCE_KINDS,
  formatCitations,
  normalizeHttpUrl,
  parseResourceTags,
} from "@/lib/projects/helpers";
import type {
  ProjectDoc,
  ProjectResourceDoc,
  ProjectResourceKind,
} from "@/types/domain";

export interface ProjectResourcesPanelProps {
  project: ProjectDoc;
  resources: readonly ProjectResourceDoc[];
  onSaveResource: (resource: ProjectResourceDoc) => Promise<void> | void;
  onDeleteResource: (resource: ProjectResourceDoc) => Promise<void> | void;
  autoOpenCreateToken?: number;
  highlightResourceId?: string | null;
}

type KindFilter = "all" | ProjectResourceKind;
type CitationStyle = "ieee" | "apa";

const MAX_TITLE_LEN = 240;
const MAX_URL_LEN = 2048;
const MAX_AUTHORS_LEN = 200;
const MAX_YEAR_LEN = 10;
const MAX_TAKEAWAY_LEN = 1500;
const MAX_TAGS_COUNT = 8;
const COPY_FEEDBACK_MS = 2200;

const KIND_LABELS: Record<ProjectResourceKind, string> = {
  paper: "Bài báo",
  docs: "Tài liệu kỹ thuật",
  library: "Thư viện / Mã nguồn",
  design: "Mẫu thiết kế",
  other: "Khác",
};

const BANNED_ERROR_TERMS =
  /\b(firestore|firebase|api|sdk|vercel|render|json|zod|permission-denied|unavailable|network|offline|error|exception|failed|fetch|missing|insufficient|permissions?|invalid|quota|aborted|deadline-exceeded|unauthorized|forbidden|setdoc|writebatch)\b/i;

function getFriendlyActionError(err: unknown, fallback: string): string {
  if (err instanceof Error) {
    if (err.name === "FirebaseError" || "code" in err) {
      return fallback;
    }
    const msg = err.message.trim();
    if (msg && !BANNED_ERROR_TERMS.test(msg)) {
      return msg;
    }
  }
  return fallback;
}

function makeProjectResourceId(): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `projres-${Date.now()}-${rand}`;
}

function extractDomainLabel(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return parsed.hostname.replace(/^www\./i, "") || null;
  } catch {
    return null;
  }
}

interface ResourceModalDraft {
  title: string;
  url: string;
  kind: ProjectResourceKind;
  authors: string | null;
  year: string | null;
  tags: string[];
  takeaway: string;
}

interface ResourceFormModalProps {
  open: boolean;
  editingResource: ProjectResourceDoc | null;
  saving: boolean;
  onClose: () => void;
  onSubmit: (draft: ResourceModalDraft) => Promise<string | null>;
  onDelete?: (resource: ProjectResourceDoc) => Promise<string | null>;
}

function ResourceFormModal({
  open,
  editingResource,
  saving,
  onClose,
  onSubmit,
  onDelete,
}: ResourceFormModalProps) {
  const modalTitleId = useId();
  const titleInputId = useId();
  const urlInputId = useId();
  const kindInputId = useId();
  const authorsInputId = useId();
  const yearInputId = useId();
  const tagsInputId = useId();
  const takeawayInputId = useId();

  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);

  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [kind, setKind] = useState<ProjectResourceKind>("paper");
  const [authors, setAuthors] = useState("");
  const [year, setYear] = useState("");
  const [tagsRaw, setTagsRaw] = useState("");
  const [takeaway, setTakeaway] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    if (editingResource) {
      setTitle(editingResource.title);
      setUrl(editingResource.url);
      setKind(editingResource.kind);
      setAuthors(editingResource.authors ?? "");
      setYear(editingResource.year ?? "");
      setTagsRaw(editingResource.tags.join(", "));
      setTakeaway(editingResource.takeaway);
    } else {
      setTitle("");
      setUrl("");
      setKind("paper");
      setAuthors("");
      setYear("");
      setTagsRaw("");
      setTakeaway("");
    }
    setFormError(null);
  }, [editingResource, open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const focusTimer = window.setTimeout(() => {
      titleInputRef.current?.focus();
    }, 10);
    return () => {
      window.clearTimeout(focusTimer);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose, open, saving]);

  const parsedTagsPreview = useMemo(() => parseResourceTags(tagsRaw), [tagsRaw]);

  if (!open) {
    return null;
  }

  const isEditing = editingResource !== null;

  const handleFormSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) {
      return;
    }
    setFormError(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError("Vui lòng nhập tiêu đề tài liệu.");
      return;
    }
    if (trimmedTitle.length > MAX_TITLE_LEN) {
      setFormError(`Tiêu đề tài liệu tối đa ${MAX_TITLE_LEN} ký tự.`);
      return;
    }

    const normalizedUrl = normalizeHttpUrl(url);
    if (!normalizedUrl) {
      setFormError(
        "Đường dẫn URL không hợp lệ. Chỉ chấp nhận liên kết http:// hoặc https://."
      );
      return;
    }

    const trimmedAuthors = authors.trim();
    if (trimmedAuthors.length > MAX_AUTHORS_LEN) {
      setFormError(`Tên tác giả tối đa ${MAX_AUTHORS_LEN} ký tự.`);
      return;
    }

    const trimmedYear = year.trim();
    if (trimmedYear.length > MAX_YEAR_LEN) {
      setFormError(`Năm xuất bản tối đa ${MAX_YEAR_LEN} ký tự.`);
      return;
    }

    const trimmedTakeaway = takeaway.trim();
    if (trimmedTakeaway.length > MAX_TAKEAWAY_LEN) {
      setFormError(`Ghi chú rút ra tối đa ${MAX_TAKEAWAY_LEN} ký tự.`);
      return;
    }

    const saveErr = await onSubmit({
      title: trimmedTitle,
      url: normalizedUrl,
      kind,
      authors: trimmedAuthors || null,
      year: trimmedYear || null,
      tags: parseResourceTags(tagsRaw),
      takeaway: trimmedTakeaway,
    });

    if (saveErr && mountedRef.current) {
      setFormError(saveErr);
    }
  };

  const handleDeleteInsideModal = async () => {
    if (!editingResource || !onDelete || saving) {
      return;
    }
    setFormError(null);
    const deleteErr = await onDelete(editingResource);
    if (deleteErr && mountedRef.current) {
      setFormError(deleteErr);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div
        className="fixed inset-0 bg-black/45"
        onClick={() => {
          if (!saving) {
            onClose();
          }
        }}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={modalTitleId}
        className="ui-card relative z-10 max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl rounded-b-none border-b-0 pb-safe shadow-lg sm:rounded-[20px] sm:border-b sm:pb-0"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3.5 sm:px-5 sm:py-4">
          <div>
            <h2
              id={modalTitleId}
              className="text-sm font-semibold tracking-tight text-[var(--text)]"
            >
              {isEditing ? "Chỉnh sửa tài liệu" : "Lưu tài liệu mới"}
            </h2>
            <p className="text-xs text-[var(--text-subtle)]">
              {isEditing
                ? "Cập nhật thông tin nguồn tham khảo, thẻ phân loại và ghi chú rút ra."
                : "Lưu bài báo, tài liệu kỹ thuật hoặc thư viện để tra cứu và xuất trích dẫn."}
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="ui-btn-ghost h-8 w-8 p-0"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </div>

        <form noValidate onSubmit={handleFormSubmit} className="space-y-3.5 p-4 sm:p-5">
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor={titleInputId}
                className="text-xs font-medium text-[var(--text-muted)]"
              >
                Tiêu đề *
              </label>
              <span className="tabular-nums text-[11px] text-[var(--text-subtle)]">
                {title.trim().length}/{MAX_TITLE_LEN}
              </span>
            </div>
            <input
              ref={titleInputRef}
              id={titleInputId}
              type="text"
              maxLength={MAX_TITLE_LEN}
              disabled={saving}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ví dụ: Optimizing Spaced Repetition Intervals"
              className="ui-input h-10 px-3 text-base sm:h-9 sm:text-sm"
            />
          </div>

          <div>
            <label
              htmlFor={urlInputId}
              className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
            >
              Đường dẫn URL *
            </label>
            <input
              id={urlInputId}
              type="url"
              maxLength={MAX_URL_LEN}
              disabled={saving}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://arxiv.org/abs/..."
              className="ui-input h-10 px-3 text-base sm:h-9 sm:text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor={kindInputId}
                className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
              >
                Loại nguồn
              </label>
              <select
                id={kindInputId}
                disabled={saving}
                value={kind}
                onChange={(e) => setKind(e.target.value as ProjectResourceKind)}
                className="ui-input h-10 px-2.5 text-base sm:h-9 sm:text-sm"
              >
                {PROJECT_RESOURCE_KINDS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor={authorsInputId}
                className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
              >
                Tác giả
              </label>
              <input
                id={authorsInputId}
                type="text"
                maxLength={MAX_AUTHORS_LEN}
                disabled={saving}
                value={authors}
                onChange={(e) => setAuthors(e.target.value)}
                placeholder="Tabibian et al."
                className="ui-input h-10 px-3 text-base sm:h-9 sm:text-sm"
              />
            </div>

            <div>
              <label
                htmlFor={yearInputId}
                className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
              >
                Năm xuất bản
              </label>
              <input
                id={yearInputId}
                type="text"
                maxLength={MAX_YEAR_LEN}
                disabled={saving}
                value={year}
                onChange={(e) => setYear(e.target.value)}
                placeholder="2025"
                className="ui-input h-10 px-3 text-base sm:h-9 sm:text-sm"
              />
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor={tagsInputId}
                className="text-xs font-medium text-[var(--text-muted)]"
              >
                Thẻ phân loại
              </label>
              <span className="tabular-nums text-[11px] text-[var(--text-subtle)]">
                {parsedTagsPreview.length}/{MAX_TAGS_COUNT} thẻ
              </span>
            </div>
            <input
              id={tagsInputId}
              type="text"
              disabled={saving}
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
              placeholder="Ví dụ: Kiến trúc, Lặp lại ngắt quãng, Thiết kế"
              className="ui-input h-10 px-3 text-base sm:h-9 sm:text-sm"
            />
            <p className="mt-1 text-[11px] text-[var(--text-subtle)]">
              Phân tách bằng dấu phẩy, tối đa {MAX_TAGS_COUNT} thẻ.
            </p>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor={takeawayInputId}
                className="text-xs font-medium text-[var(--text-muted)]"
              >
                Ghi chú rút ra
              </label>
              <span className="tabular-nums text-[11px] text-[var(--text-subtle)]">
                {takeaway.trim().length}/{MAX_TAKEAWAY_LEN}
              </span>
            </div>
            <textarea
              id={takeawayInputId}
              rows={3}
              maxLength={MAX_TAKEAWAY_LEN}
              disabled={saving}
              value={takeaway}
              onChange={(e) => setTakeaway(e.target.value)}
              placeholder="Ý chính áp dụng được cho đồ án hoặc nhận xét khi đọc..."
              className="ui-input min-h-[84px] resize-y px-3 py-2 text-base leading-relaxed sm:text-sm"
            />
          </div>

          {formError && (
            <p
              role="alert"
              className="text-xs font-medium"
              style={{ color: "var(--status-err)" }}
            >
              {formError}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              {isEditing && onDelete && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleDeleteInsideModal()}
                  className="ui-btn-outline h-10 w-full px-3 text-xs sm:h-9 sm:w-auto"
                  style={{ color: "var(--status-err)" }}
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Xóa tài liệu</span>
                </button>
              )}
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="ui-btn-outline h-10 w-full px-3.5 text-xs sm:h-9 sm:w-auto"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={saving}
                className="ui-btn-primary h-10 w-full px-4 text-xs sm:h-9 sm:w-auto"
              >
                {saving ? (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    strokeWidth={1.7}
                  />
                ) : isEditing ? (
                  <Pencil className="h-3.5 w-3.5" strokeWidth={1.7} />
                ) : (
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.7} />
                )}
                <span>{isEditing ? "Cập nhật tài liệu" : "Lưu tài liệu"}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * Monochrome References & Citations vault panel for storing academic sources,
 * filtering by category or keyword, and exporting IEEE/APA bibliographies.
 */
export function ProjectResourcesPanel({
  project,
  resources,
  onSaveResource,
  onDeleteResource,
  autoOpenCreateToken,
  highlightResourceId,
}: ProjectResourcesPanelProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingResource, setEditingResource] =
    useState<ProjectResourceDoc | null>(null);
  const [savingResource, setSavingResource] = useState(false);
  const [busyResourceIds, setBusyResourceIds] = useState<Set<string>>(
    () => new Set()
  );
  const [panelError, setPanelError] = useState<string | null>(null);
  const [copiedStyle, setCopiedStyle] = useState<CitationStyle | null>(null);
  const [copiedItemId, setCopiedItemId] = useState<string | null>(null);
  const [clipboardFallbackText, setClipboardFallbackText] = useState<
    string | null
  >(null);

  const mountedRef = useRef(true);
  const lastAutoOpenTokenRef = useRef(0);
  const prevProjectIdRef = useRef(project.id);
  const copyTimerRef = useRef<number | null>(null);
  const itemCopyTimerRef = useRef<number | null>(null);
  const scrolledHighlightRef = useRef<string | null>(null);
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());

  const clearCopyTimers = useCallback(() => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    if (itemCopyTimerRef.current !== null) {
      window.clearTimeout(itemCopyTimerRef.current);
      itemCopyTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearCopyTimers();
    };
  }, [clearCopyTimers]);

  useEffect(() => {
    if (prevProjectIdRef.current === project.id) {
      return;
    }
    prevProjectIdRef.current = project.id;
    scrolledHighlightRef.current = null;
    clearCopyTimers();
    setModalOpen(false);
    setEditingResource(null);
    setPanelError(null);
    setCopiedStyle(null);
    setCopiedItemId(null);
    setClipboardFallbackText(null);
    setKindFilter("all");
    setSearchQuery("");
  }, [clearCopyTimers, project.id]);

  useEffect(() => {
    if (!autoOpenCreateToken || autoOpenCreateToken <= 0) {
      lastAutoOpenTokenRef.current = 0;
      return;
    }
    if (autoOpenCreateToken !== lastAutoOpenTokenRef.current) {
      lastAutoOpenTokenRef.current = autoOpenCreateToken;
      setEditingResource(null);
      setPanelError(null);
      setModalOpen(true);
    }
  }, [autoOpenCreateToken]);

  useEffect(() => {
    scrolledHighlightRef.current = null;
    if (!highlightResourceId) {
      return;
    }
    setKindFilter("all");
    setSearchQuery("");
  }, [highlightResourceId]);

  const countsByKind = useMemo(() => {
    const counts: Record<ProjectResourceKind, number> = {
      paper: 0,
      docs: 0,
      library: 0,
      design: 0,
      other: 0,
    };
    for (const item of resources) {
      counts[item.kind] = (counts[item.kind] ?? 0) + 1;
    }
    return counts;
  }, [resources]);

  const filteredResources = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return resources.filter((item) => {
      if (kindFilter !== "all" && item.kind !== kindFilter) {
        return false;
      }
      if (!query) {
        return true;
      }
      const haystack = [
        item.title,
        item.authors ?? "",
        item.year ?? "",
        item.takeaway,
        item.url,
        ...item.tags,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [kindFilter, resources, searchQuery]);

  useEffect(() => {
    if (
      !highlightResourceId ||
      scrolledHighlightRef.current === highlightResourceId
    ) {
      return;
    }
    const targetEl = cardRefs.current.get(highlightResourceId);
    if (targetEl) {
      scrolledHighlightRef.current = highlightResourceId;
      if (typeof targetEl.scrollIntoView === "function") {
        targetEl.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    }
  }, [filteredResources, highlightResourceId]);

  const markResourceBusy = useCallback((resourceId: string, busy: boolean) => {
    setBusyResourceIds((prev) => {
      const next = new Set(prev);
      if (busy) {
        next.add(resourceId);
      } else {
        next.delete(resourceId);
      }
      return next;
    });
  }, []);

  const copyTextToClipboard = useCallback(
    async (
      text: string,
      onCopied: () => void
    ): Promise<void> => {
      if (!text) {
        return;
      }
      setPanelError(null);
      setClipboardFallbackText(null);

      if (
        typeof navigator === "undefined" ||
        !navigator.clipboard ||
        typeof navigator.clipboard.writeText !== "function"
      ) {
        setPanelError(
          "Trình duyệt chưa hỗ trợ sao chép tự động. Vui lòng chọn nội dung trích dẫn bên dưới để sao chép thủ công."
        );
        setClipboardFallbackText(text);
        return;
      }

      try {
        await navigator.clipboard.writeText(text);
        if (!mountedRef.current) {
          return;
        }
        onCopied();
      } catch {
        if (!mountedRef.current) {
          return;
        }
        setPanelError(
          "Không thể sao chép tự động vào bộ nhớ tạm. Vui lòng sao chép thủ công nội dung bên dưới."
        );
        setClipboardFallbackText(text);
      }
    },
    []
  );

  const handleExportCitations = useCallback(
    async (style: CitationStyle) => {
      if (filteredResources.length === 0) {
        return;
      }
      const formatted = formatCitations(filteredResources, style);
      await copyTextToClipboard(formatted, () => {
        setCopiedStyle(style);
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = window.setTimeout(() => {
          copyTimerRef.current = null;
          if (mountedRef.current) {
            setCopiedStyle(null);
          }
        }, COPY_FEEDBACK_MS);
      });
    },
    [copyTextToClipboard, filteredResources]
  );

  const handleCopySingleItem = useCallback(
    async (resource: ProjectResourceDoc) => {
      const formatted = formatCitations([resource], "ieee");
      await copyTextToClipboard(formatted, () => {
        setCopiedItemId(resource.id);
        if (itemCopyTimerRef.current !== null) {
          window.clearTimeout(itemCopyTimerRef.current);
        }
        itemCopyTimerRef.current = window.setTimeout(() => {
          itemCopyTimerRef.current = null;
          if (mountedRef.current) {
            setCopiedItemId(null);
          }
        }, COPY_FEEDBACK_MS);
      });
    },
    [copyTextToClipboard]
  );

  const handleOpenCreateModal = useCallback(() => {
    setEditingResource(null);
    setPanelError(null);
    setModalOpen(true);
  }, []);

  const handleOpenEditModal = useCallback((resource: ProjectResourceDoc) => {
    setEditingResource(resource);
    setPanelError(null);
    setModalOpen(true);
  }, []);

  const handleCloseModal = useCallback(() => {
    if (savingResource) {
      return;
    }
    setModalOpen(false);
    setEditingResource(null);
  }, [savingResource]);

  const handleSaveDraft = useCallback(
    async (draft: ResourceModalDraft): Promise<string | null> => {
      setSavingResource(true);
      setPanelError(null);
      const nowMs = Date.now();

      const candidate: ProjectResourceDoc = editingResource
        ? {
            ...editingResource,
            title: draft.title,
            url: draft.url,
            kind: draft.kind,
            authors: draft.authors,
            year: draft.year,
            tags: draft.tags,
            takeaway: draft.takeaway,
            updatedAt: nowMs,
          }
        : {
            id: makeProjectResourceId(),
            projectId: project.id,
            title: draft.title,
            url: draft.url,
            kind: draft.kind,
            authors: draft.authors,
            year: draft.year,
            tags: draft.tags,
            takeaway: draft.takeaway,
            createdAt: nowMs,
            updatedAt: nowMs,
          };

      try {
        await onSaveResource(candidate);
        if (mountedRef.current) {
          setModalOpen(false);
          setEditingResource(null);
        }
        return null;
      } catch (err) {
        return getFriendlyActionError(
          err,
          "Không thể lưu tài liệu lúc này. Vui lòng thử lại."
        );
      } finally {
        if (mountedRef.current) {
          setSavingResource(false);
        }
      }
    },
    [editingResource, onSaveResource, project.id]
  );

  const handleDeleteFromModal = useCallback(
    async (resource: ProjectResourceDoc): Promise<string | null> => {
      setSavingResource(true);
      setPanelError(null);
      try {
        await onDeleteResource(resource);
        if (mountedRef.current) {
          setModalOpen(false);
          setEditingResource(null);
        }
        return null;
      } catch (err) {
        return getFriendlyActionError(
          err,
          "Không thể xóa tài liệu lúc này. Vui lòng thử lại."
        );
      } finally {
        if (mountedRef.current) {
          setSavingResource(false);
        }
      }
    },
    [onDeleteResource]
  );

  const handleDeleteCard = useCallback(
    async (resource: ProjectResourceDoc) => {
      const targetProjectId = project.id;
      setPanelError(null);
      markResourceBusy(resource.id, true);
      try {
        await onDeleteResource(resource);
      } catch (err) {
        if (mountedRef.current && prevProjectIdRef.current === targetProjectId) {
          setPanelError(
            getFriendlyActionError(
              err,
              "Không thể xóa tài liệu lúc này. Vui lòng thử lại."
            )
          );
        }
      } finally {
        if (mountedRef.current) {
          markResourceBusy(resource.id, false);
        }
      }
    },
    [markResourceBusy, onDeleteResource, project.id]
  );

  return (
    <div className="space-y-4">
      {/* Toolbar: search + create + IEEE/APA citation export */}
      <div className="bento-tile bento-cream flex flex-col gap-3 p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--w-cream-muted)]"
            strokeWidth={1.7}
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Tìm kiếm tài liệu tham khảo"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm tiêu đề, tác giả, thẻ hoặc ghi chú..."
            className="ui-input h-10 border-[var(--w-cream-line)] pr-3 pl-9 text-base sm:h-9 sm:text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={filteredResources.length === 0}
            onClick={() => void handleExportCitations("ieee")}
            className="ui-btn-outline h-10 border-[var(--w-cream-line)] px-3 text-xs sm:h-9"
          >
            {copiedStyle === "ieee" ? (
              <Check className="h-3.5 w-3.5" strokeWidth={1.7} />
            ) : (
              <Copy className="h-3.5 w-3.5" strokeWidth={1.7} />
            )}
            <span>
              {copiedStyle === "ieee" ? "Đã sao chép IEEE" : "Sao chép IEEE"}
            </span>
          </button>

          <button
            type="button"
            disabled={filteredResources.length === 0}
            onClick={() => void handleExportCitations("apa")}
            className="ui-btn-outline h-10 border-[var(--w-cream-line)] px-3 text-xs sm:h-9"
          >
            {copiedStyle === "apa" ? (
              <Check className="h-3.5 w-3.5" strokeWidth={1.7} />
            ) : (
              <Copy className="h-3.5 w-3.5" strokeWidth={1.7} />
            )}
            <span>
              {copiedStyle === "apa" ? "Đã sao chép APA" : "Sao chép APA"}
            </span>
          </button>

          <button
            type="button"
            onClick={handleOpenCreateModal}
            className="ui-btn-primary h-10 px-3.5 text-xs sm:h-9"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.7} />
            <span>Lưu tài liệu</span>
          </button>
        </div>
      </div>

      {/* Inline error alert + manual clipboard fallback */}
      {panelError && (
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
            <span>{panelError}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setPanelError(null);
              setClipboardFallbackText(null);
            }}
            aria-label="Đóng thông báo lỗi"
            className="ui-btn-ghost h-7 w-7 shrink-0 p-0"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.7} />
          </button>
        </div>
      )}

      {clipboardFallbackText !== null && (
        <div className="ui-card space-y-2 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text)]">
              Nội dung trích dẫn để sao chép thủ công
            </span>
            <button
              type="button"
              onClick={() => setClipboardFallbackText(null)}
              className="ui-btn-ghost h-7 px-2 text-xs"
            >
              Đóng
            </button>
          </div>
          <textarea
            readOnly
            rows={4}
            aria-label="Nội dung trích dẫn để sao chép thủ công"
            value={clipboardFallbackText}
            onFocus={(e) => e.currentTarget.select()}
            className="ui-input resize-y px-3 py-2 font-mono text-xs leading-relaxed"
          />
        </div>
      )}

      {/* Kind filter pill rail */}
      <div
        role="group"
        aria-label="Lọc theo loại tài liệu"
        className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5"
      >
        <button
          type="button"
          aria-pressed={kindFilter === "all"}
          onClick={() => setKindFilter("all")}
          className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors sm:min-h-9 ${
            kindFilter === "all"
              ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
              : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
          }`}
        >
          <span>Tất cả</span>
          <span className="tabular-nums opacity-80">{resources.length}</span>
        </button>

        {PROJECT_RESOURCE_KINDS.map((kindItem) => {
          const active = kindFilter === kindItem.id;
          return (
            <button
              key={kindItem.id}
              type="button"
              aria-pressed={active}
              onClick={() => setKindFilter(kindItem.id)}
              className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors sm:min-h-9 ${
                active
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
              }`}
            >
              <span>{kindItem.label}</span>
              <span className="tabular-nums opacity-80">
                {countsByKind[kindItem.id]}
              </span>
            </button>
          );
        })}
      </div>

      {/* Resource list / empty states */}
      {resources.length === 0 ? (
        <div className="ui-card flex flex-col items-center justify-center px-4 py-10 text-center">
          <BookOpen
            className="mb-2.5 h-6 w-6 text-[var(--text-subtle)]"
            strokeWidth={1.7}
          />
          <h3 className="text-sm font-medium text-[var(--text)]">
            Chưa có tài liệu tham khảo nào
          </h3>
          <p className="mt-1 max-w-md text-xs leading-relaxed text-[var(--text-subtle)]">
            Lưu bài báo khoa học, tài liệu kỹ thuật hoặc thư viện mã nguồn kèm
            ghi chú ngắn để tiện tra cứu và xuất danh mục trích dẫn IEEE/APA.
          </p>
          <button
            type="button"
            onClick={handleOpenCreateModal}
            className="ui-btn-primary mt-4 h-10 px-4 text-xs sm:h-9"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.7} />
            <span>Lưu tài liệu</span>
          </button>
        </div>
      ) : filteredResources.length === 0 ? (
        <div className="ui-card flex flex-col items-center justify-center px-4 py-9 text-center">
          <p className="text-sm font-medium text-[var(--text)]">
            Không tìm thấy tài liệu phù hợp
          </p>
          <p className="mt-1 text-xs text-[var(--text-subtle)]">
            Thử đổi từ khóa tìm kiếm hoặc chọn loại nguồn khác.
          </p>
          <button
            type="button"
            onClick={() => {
              setKindFilter("all");
              setSearchQuery("");
            }}
            className="ui-btn-outline mt-3.5 h-10 px-3.5 text-xs sm:h-9"
          >
            Xóa bộ lọc
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {filteredResources.map((resource) => {
            const isBusy = busyResourceIds.has(resource.id);
            const isHighlighted = highlightResourceId === resource.id;
            const safeUrl = normalizeHttpUrl(resource.url);
            const domainLabel = extractDomainLabel(resource.url);
            const isItemCopied = copiedItemId === resource.id;

            return (
              <article
                key={resource.id}
                ref={(el) => {
                  if (el) {
                    cardRefs.current.set(resource.id, el);
                  } else {
                    cardRefs.current.delete(resource.id);
                  }
                }}
                data-testid={`resource-card-${resource.id}`}
                className={`ui-card-interactive flex flex-col justify-between gap-3 p-4 ${
                  isHighlighted ? "ring-2 ring-[var(--text)]" : ""
                } ${isBusy ? "opacity-65" : ""}`}
              >
                <div className="space-y-2">
                  {/* Badges row */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                      {KIND_LABELS[resource.kind]}
                    </span>
                    {resource.year && (
                      <span className="tabular-nums rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-subtle)]">
                        {resource.year}
                      </span>
                    )}
                    {domainLabel && (
                      <span className="truncate rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] text-[var(--text-subtle)]">
                        {domainLabel}
                      </span>
                    )}
                  </div>

                  {/* Clickable title */}
                  <h3 className="text-sm font-medium leading-snug text-[var(--text)]">
                    {safeUrl ? (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-baseline gap-1.5 hover:underline focus-visible:underline"
                      >
                        <span>{resource.title}</span>
                        <ExternalLink
                          className="h-3.5 w-3.5 shrink-0 translate-y-0.5 text-[var(--text-subtle)]"
                          strokeWidth={1.7}
                          aria-hidden="true"
                        />
                      </a>
                    ) : (
                      <span>{resource.title}</span>
                    )}
                  </h3>

                  {/* Authors */}
                  {resource.authors && (
                    <p className="text-xs text-[var(--text-muted)]">
                      {resource.authors}
                    </p>
                  )}

                  {/* Takeaway note */}
                  {resource.takeaway.trim().length > 0 && (
                    <p className="line-clamp-3 text-xs leading-relaxed text-[var(--text-muted)]">
                      {resource.takeaway}
                    </p>
                  )}

                  {/* Tags */}
                  {resource.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {resource.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)]"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Card actions footer */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleCopySingleItem(resource)}
                    aria-label={`Chép IEEE cho ${resource.title}`}
                    className="ui-btn-outline h-9 px-2.5 text-xs sm:h-7"
                  >
                    {isItemCopied ? (
                      <Check className="h-3 w-3" strokeWidth={1.7} />
                    ) : (
                      <Copy className="h-3 w-3" strokeWidth={1.7} />
                    )}
                    <span>{isItemCopied ? "Đã chép" : "Chép IEEE"}</span>
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleOpenEditModal(resource)}
                      aria-label={`Chỉnh sửa ${resource.title}`}
                      title="Chỉnh sửa tài liệu"
                      className="ui-btn-ghost h-9 w-9 p-0 sm:h-7 sm:w-7"
                    >
                      <Pencil className="h-3.5 w-3.5" strokeWidth={1.7} />
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDeleteCard(resource)}
                      aria-label={`Xóa ${resource.title}`}
                      title="Xóa tài liệu"
                      className="ui-btn-ghost h-9 w-9 p-0 sm:h-7 sm:w-7"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ResourceFormModal
        open={modalOpen}
        editingResource={editingResource}
        saving={savingResource}
        onClose={handleCloseModal}
        onSubmit={handleSaveDraft}
        onDelete={handleDeleteFromModal}
      />
    </div>
  );
}
