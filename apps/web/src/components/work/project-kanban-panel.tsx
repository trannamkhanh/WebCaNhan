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
  Calendar,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  HK2_MILESTONE_TEMPLATE,
  PROJECT_COLUMNS,
  PROJECT_PRIORITIES,
} from "@/lib/projects/helpers";
import type {
  ProjectDoc,
  ProjectTaskColumn,
  ProjectTaskDoc,
  ProjectTaskPriority,
} from "@/types/domain";

export interface ProjectKanbanPanelProps {
  project: ProjectDoc;
  tasks: readonly ProjectTaskDoc[];
  onSaveTask: (
    task: ProjectTaskDoc,
    prevLinkedEventId: string | null
  ) => Promise<void> | void;
  onMoveTask: (
    task: ProjectTaskDoc,
    nextColumn: ProjectTaskColumn
  ) => Promise<void> | void;
  onDeleteTask: (task: ProjectTaskDoc) => Promise<void> | void;
  onSeedTemplate: () => Promise<void> | void;
  autoOpenCreateToken?: number;
  highlightTaskId?: string | null;
}

type MobileColumnFilter = "all" | ProjectTaskColumn;

const MAX_TITLE_LEN = 200;
const MAX_DESCRIPTION_LEN = 2000;
const MAX_STAGE_LEN = 40;
const STAGE_PRESETS = HK2_MILESTONE_TEMPLATE.map((item) => item.stage);

const PRIORITY_LABELS: Record<ProjectTaskPriority, string> = {
  low: "Thấp",
  medium: "Trung bình",
  high: "Cao",
};

const PRIORITY_BADGE_CLASSES: Record<ProjectTaskPriority, string> = {
  high: "border-[var(--border-strong)] bg-[var(--surface-hover)] text-[var(--text)] font-medium",
  medium:
    "border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)] font-medium",
  low: "border-[var(--border)] bg-[var(--surface)] text-[var(--text-subtle)]",
};

const COLUMN_SURFACE_STYLES: Record<
  ProjectTaskColumn,
  {
    surfaceClass: string;
    lineVar: string;
    dragRingClass: string;
  }
> = {
  idea: {
    surfaceClass: "bento-cream",
    lineVar: "var(--w-cream-line)",
    dragRingClass: "ring-2 ring-[var(--w-cream-ink)]/40",
  },
  in_progress: {
    surfaceClass: "bento-sky",
    lineVar: "var(--w-sky-line)",
    dragRingClass: "ring-2 ring-[var(--w-sky-ink)]/40",
  },
  review: {
    surfaceClass: "bento-lavender",
    lineVar: "var(--w-lavender-line)",
    dragRingClass: "ring-2 ring-[var(--w-lavender-ink)]/40",
  },
  done: {
    surfaceClass: "bento-forest-soft",
    lineVar: "var(--w-forest-soft-line)",
    dragRingClass: "ring-2 ring-[var(--w-forest-soft-ink)]/40",
  },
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

function makeProjectTaskId(): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `projtask-${Date.now()}-${rand}`;
}

function getLocalDayStartMs(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
}

function toDateInputValue(ms: number | null): string {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) {
    return "";
  }
  const d = new Date(ms);
  const yyyy = String(d.getFullYear()).padStart(4, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function parseDateInputValue(
  raw: string
): { ok: true; ms: number | null } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, ms: null };
  }
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (!match) {
    return { ok: false, error: "Ngày hạn hoàn thành không hợp lệ." };
  }
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  const probe = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    year < 1970 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    probe.getFullYear() !== year ||
    probe.getMonth() !== month - 1 ||
    probe.getDate() !== day
  ) {
    return { ok: false, error: "Ngày hạn hoàn thành không hợp lệ." };
  }
  return { ok: true, ms: probe.getTime() };
}

function formatDueDateDisplay(ms: number): string {
  const d = new Date(ms);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

interface TaskModalDraft {
  title: string;
  description: string;
  column: ProjectTaskColumn;
  priority: ProjectTaskPriority;
  stage: string;
  dueAt: number | null;
  syncToCalendar: boolean;
}

interface TaskFormModalProps {
  open: boolean;
  editingTask: ProjectTaskDoc | null;
  saving: boolean;
  onClose: () => void;
  onSubmit: (draft: TaskModalDraft) => Promise<string | null>;
  onDelete?: (task: ProjectTaskDoc) => Promise<string | null>;
}

function TaskFormModal({
  open,
  editingTask,
  saving,
  onClose,
  onSubmit,
  onDelete,
}: TaskFormModalProps) {
  const modalTitleId = useId();
  const titleInputId = useId();
  const descInputId = useId();
  const columnInputId = useId();
  const priorityInputId = useId();
  const stageInputId = useId();
  const dueDateInputId = useId();
  const syncInputId = useId();

  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [column, setColumn] = useState<ProjectTaskColumn>("idea");
  const [priority, setPriority] = useState<ProjectTaskPriority>("medium");
  const [stage, setStage] = useState("");
  const [dueDateStr, setDueDateStr] = useState("");
  const [syncToCalendar, setSyncToCalendar] = useState(false);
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
    if (editingTask) {
      setTitle(editingTask.title);
      setDescription(editingTask.description);
      setColumn(editingTask.column);
      setPriority(editingTask.priority);
      setStage(editingTask.stage ?? "");
      const formattedDate = toDateInputValue(editingTask.dueAt);
      setDueDateStr(formattedDate);
      setSyncToCalendar(Boolean(editingTask.syncToCalendar && formattedDate));
    } else {
      setTitle("");
      setDescription("");
      setColumn("idea");
      setPriority("medium");
      setStage("");
      setDueDateStr("");
      setSyncToCalendar(false);
    }
    setFormError(null);
  }, [editingTask, open]);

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

  if (!open) {
    return null;
  }

  const isEditing = editingTask !== null;
  const hasDueDate = dueDateStr.trim().length > 0;

  const handleDueDateChange = (nextVal: string) => {
    setDueDateStr(nextVal);
    if (!nextVal.trim()) {
      setSyncToCalendar(false);
    }
  };

  const handleFormSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) {
      return;
    }
    setFormError(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError("Vui lòng nhập tiêu đề công việc.");
      return;
    }
    if (trimmedTitle.length > MAX_TITLE_LEN) {
      setFormError(`Tiêu đề công việc tối đa ${MAX_TITLE_LEN} ký tự.`);
      return;
    }

    const trimmedDesc = description.trim();
    if (trimmedDesc.length > MAX_DESCRIPTION_LEN) {
      setFormError(`Mô tả công việc tối đa ${MAX_DESCRIPTION_LEN} ký tự.`);
      return;
    }

    const parsedDate = parseDateInputValue(dueDateStr);
    if (!parsedDate.ok) {
      setFormError(parsedDate.error);
      return;
    }

    const saveErr = await onSubmit({
      title: trimmedTitle,
      description: trimmedDesc,
      column,
      priority,
      stage: stage.trim().slice(0, MAX_STAGE_LEN),
      dueAt: parsedDate.ms,
      syncToCalendar: Boolean(syncToCalendar && parsedDate.ms !== null),
    });

    if (saveErr && mountedRef.current) {
      setFormError(saveErr);
    }
  };

  const handleDeleteInsideModal = async () => {
    if (!editingTask || !onDelete || saving) {
      return;
    }
    setFormError(null);
    const deleteErr = await onDelete(editingTask);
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
              {isEditing ? "Chỉnh sửa công việc" : "Thêm việc mới"}
            </h2>
            <p className="text-xs text-[var(--text-subtle)]">
              {isEditing
                ? "Cập nhật trạng thái, chặng đồ án hoặc hạn hoàn thành."
                : "Tạo đầu việc mới trong bảng tiến độ và tùy chọn gắn hạn lên Lịch."}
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

        <form onSubmit={handleFormSubmit} className="space-y-3.5 p-4 sm:p-5">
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
              placeholder="Ví dụ: Hoàn thiện sơ đồ kiến trúc và báo cáo giữa kỳ"
              className="ui-input h-10 px-3 text-base sm:h-9 sm:text-sm"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor={descInputId}
                className="text-xs font-medium text-[var(--text-muted)]"
              >
                Mô tả
              </label>
              <span className="tabular-nums text-[11px] text-[var(--text-subtle)]">
                {description.trim().length}/{MAX_DESCRIPTION_LEN}
              </span>
            </div>
            <textarea
              id={descInputId}
              rows={3}
              maxLength={MAX_DESCRIPTION_LEN}
              disabled={saving}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ghi chú phạm vi, tiêu chí nghiệm thu hoặc đầu việc cần chuẩn bị..."
              className="ui-input min-h-[84px] resize-y px-3 py-2 text-base leading-relaxed sm:text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor={columnInputId}
                className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
              >
                Cột trạng thái
              </label>
              <select
                id={columnInputId}
                disabled={saving}
                value={column}
                onChange={(e) =>
                  setColumn(e.target.value as ProjectTaskColumn)
                }
                className="ui-input h-10 px-2.5 text-base sm:h-9 sm:text-sm"
              >
                {PROJECT_COLUMNS.map((col) => (
                  <option key={col.id} value={col.id}>
                    {col.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor={priorityInputId}
                className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
              >
                Độ ưu tiên
              </label>
              <select
                id={priorityInputId}
                disabled={saving}
                value={priority}
                onChange={(e) =>
                  setPriority(e.target.value as ProjectTaskPriority)
                }
                className="ui-input h-10 px-2.5 text-base sm:h-9 sm:text-sm"
              >
                {PROJECT_PRIORITIES.map((prio) => (
                  <option key={prio.id} value={prio.id}>
                    {prio.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor={stageInputId}
              className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
            >
              Nhãn chặng
            </label>
            <input
              id={stageInputId}
              type="text"
              maxLength={MAX_STAGE_LEN}
              disabled={saving}
              value={stage}
              onChange={(e) => setStage(e.target.value)}
              placeholder="Chọn nhanh bên dưới hoặc tự nhập..."
              className="ui-input h-10 px-3 text-base sm:h-9 sm:text-sm"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {STAGE_PRESETS.map((preset) => {
                const active = stage.trim() === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={saving}
                    aria-pressed={active}
                    onClick={() => setStage(active ? "" : preset)}
                    className={`min-h-8 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                        : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3">
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label
                  htmlFor={dueDateInputId}
                  className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
                >
                  Hạn hoàn thành
                </label>
                <input
                  id={dueDateInputId}
                  type="date"
                  disabled={saving}
                  value={dueDateStr}
                  onChange={(e) => handleDueDateChange(e.target.value)}
                  className="ui-input h-10 px-2.5 text-base sm:h-9 sm:text-sm"
                />
              </div>
              {hasDueDate && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleDueDateChange("")}
                  className="ui-btn-outline h-10 px-2.5 text-xs sm:h-9"
                >
                  Bỏ hạn
                </button>
              )}
            </div>

            <div className="pt-0.5">
              <label
                htmlFor={syncInputId}
                className={`flex items-center gap-2 text-xs font-medium ${
                  hasDueDate
                    ? "cursor-pointer text-[var(--text)]"
                    : "cursor-not-allowed text-[var(--text-subtle)]"
                }`}
              >
                <input
                  id={syncInputId}
                  type="checkbox"
                  disabled={!hasDueDate || saving}
                  checked={syncToCalendar && hasDueDate}
                  onChange={(e) => setSyncToCalendar(e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent)]"
                />
                <span>Đồng bộ hạn sang Lịch</span>
              </label>
              <p className="mt-1 pl-6 text-[11px] text-[var(--text-subtle)]">
                {hasDueDate
                  ? "Tự động tạo hoặc cập nhật sự kiện cả ngày trên Lịch cá nhân."
                  : "Chọn ngày hạn hoàn thành để bật đồng bộ sang Lịch."}
              </p>
            </div>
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
                  <span>Xóa công việc</span>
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
                <span>{isEditing ? "Cập nhật công việc" : "Lưu công việc"}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * Monochrome Kanban board panel for managing HK2 project tasks, 7-milestone templates,
 * mobile-friendly column transitions, and optional calendar deadline synchronization.
 */
export function ProjectKanbanPanel({
  project,
  tasks,
  onSaveTask,
  onMoveTask,
  onDeleteTask,
  onSeedTemplate,
  autoOpenCreateToken,
  highlightTaskId,
}: ProjectKanbanPanelProps) {
  const [mobileColumnFilter, setMobileColumnFilter] =
    useState<MobileColumnFilter>("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<ProjectTaskDoc | null>(null);
  const [savingTask, setSavingTask] = useState(false);
  const [seedingTemplate, setSeedingTemplate] = useState(false);
  const [busyTaskIds, setBusyTaskIds] = useState<Set<string>>(() => new Set());
  const [boardError, setBoardError] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] =
    useState<ProjectTaskColumn | null>(null);

  const mountedRef = useRef(true);
  const draggingTaskIdRef = useRef<string | null>(null);
  const lastAutoOpenTokenRef = useRef(0);
  const prevProjectIdRef = useRef(project.id);
  const scrolledHighlightRef = useRef<string | null>(null);
  const taskCardRefs = useRef<Map<string, HTMLElement>>(new Map());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (prevProjectIdRef.current === project.id) {
      return;
    }
    prevProjectIdRef.current = project.id;
    scrolledHighlightRef.current = null;
    setModalOpen(false);
    setEditingTask(null);
    setBoardError(null);
  }, [project.id]);

  useEffect(() => {
    if (!autoOpenCreateToken || autoOpenCreateToken <= 0) {
      lastAutoOpenTokenRef.current = 0;
      return;
    }
    if (autoOpenCreateToken !== lastAutoOpenTokenRef.current) {
      lastAutoOpenTokenRef.current = autoOpenCreateToken;
      setEditingTask(null);
      setBoardError(null);
      setModalOpen(true);
    }
  }, [autoOpenCreateToken]);

  useEffect(() => {
    scrolledHighlightRef.current = null;
    if (!highlightTaskId) {
      return;
    }
    setMobileColumnFilter("all");
  }, [highlightTaskId]);

  useEffect(() => {
    if (!highlightTaskId || scrolledHighlightRef.current === highlightTaskId) {
      return;
    }
    const targetEl = taskCardRefs.current.get(highlightTaskId);
    if (targetEl) {
      scrolledHighlightRef.current = highlightTaskId;
      if (typeof targetEl.scrollIntoView === "function") {
        targetEl.scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
    }
  }, [highlightTaskId, tasks]);

  const tasksByColumn = useMemo(() => {
    const grouped: Record<ProjectTaskColumn, ProjectTaskDoc[]> = {
      idea: [],
      in_progress: [],
      review: [],
      done: [],
    };
    for (const task of tasks) {
      const bucket = grouped[task.column] ?? grouped.idea;
      bucket.push(task);
    }
    for (const col of PROJECT_COLUMNS) {
      grouped[col.id].sort((a, b) => {
        if (a.order !== b.order) {
          return a.order - b.order;
        }
        return a.createdAt - b.createdAt;
      });
    }
    return grouped;
  }, [tasks]);

  const totalCount = tasks.length;
  const doneCount = tasksByColumn.done.length;
  const progressPercent =
    totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const markTaskBusy = useCallback((taskId: string, busy: boolean) => {
    setBusyTaskIds((prev) => {
      const next = new Set(prev);
      if (busy) {
        next.add(taskId);
      } else {
        next.delete(taskId);
      }
      return next;
    });
  }, []);

  const handleOpenCreateModal = useCallback(() => {
    setEditingTask(null);
    setBoardError(null);
    setModalOpen(true);
  }, []);

  const handleOpenEditModal = useCallback((task: ProjectTaskDoc) => {
    setEditingTask(task);
    setBoardError(null);
    setModalOpen(true);
  }, []);

  const handleCloseModal = useCallback(() => {
    if (savingTask) {
      return;
    }
    setModalOpen(false);
    setEditingTask(null);
  }, [savingTask]);

  const handleSaveDraft = useCallback(
    async (draft: TaskModalDraft): Promise<string | null> => {
      setSavingTask(true);
      setBoardError(null);
      const nowMs = Date.now();
      const prevLinkedEventId = editingTask?.linkedEventId ?? null;
      const nextOrder = editingTask
        ? editingTask.order
        : Math.min(
            100_000,
            tasks.reduce((maxOrder, t) => Math.max(maxOrder, t.order), -1) + 1
          );

      const candidateTask: ProjectTaskDoc = editingTask
        ? {
            ...editingTask,
            title: draft.title,
            description: draft.description,
            column: draft.column,
            priority: draft.priority,
            stage: draft.stage || null,
            dueAt: draft.dueAt,
            syncToCalendar: draft.syncToCalendar,
            updatedAt: nowMs,
          }
        : {
            id: makeProjectTaskId(),
            projectId: project.id,
            title: draft.title,
            description: draft.description,
            column: draft.column,
            priority: draft.priority,
            stage: draft.stage || null,
            dueAt: draft.dueAt,
            syncToCalendar: draft.syncToCalendar,
            linkedEventId: null,
            order: nextOrder,
            createdAt: nowMs,
            updatedAt: nowMs,
          };

      try {
        await onSaveTask(candidateTask, prevLinkedEventId);
        if (mountedRef.current) {
          setModalOpen(false);
          setEditingTask(null);
        }
        return null;
      } catch (err) {
        return getFriendlyActionError(
          err,
          "Không thể lưu công việc lúc này. Vui lòng thử lại."
        );
      } finally {
        if (mountedRef.current) {
          setSavingTask(false);
        }
      }
    },
    [editingTask, onSaveTask, project.id, tasks]
  );

  const handleDeleteFromModal = useCallback(
    async (task: ProjectTaskDoc): Promise<string | null> => {
      setSavingTask(true);
      setBoardError(null);
      try {
        await onDeleteTask(task);
        if (mountedRef.current) {
          setModalOpen(false);
          setEditingTask(null);
        }
        return null;
      } catch (err) {
        return getFriendlyActionError(
          err,
          "Không thể xóa công việc lúc này. Vui lòng thử lại."
        );
      } finally {
        if (mountedRef.current) {
          setSavingTask(false);
        }
      }
    },
    [onDeleteTask]
  );

  const handleMoveTask = useCallback(
    async (task: ProjectTaskDoc, nextColumn: ProjectTaskColumn) => {
      if (task.column === nextColumn) {
        return;
      }
      const targetProjectId = project.id;
      setBoardError(null);
      markTaskBusy(task.id, true);
      try {
        await onMoveTask(task, nextColumn);
      } catch (err) {
        if (mountedRef.current && prevProjectIdRef.current === targetProjectId) {
          setBoardError(
            getFriendlyActionError(
              err,
              "Không thể chuyển cột công việc lúc này. Vui lòng thử lại."
            )
          );
        }
      } finally {
        if (mountedRef.current) {
          markTaskBusy(task.id, false);
        }
      }
    },
    [markTaskBusy, onMoveTask, project.id]
  );

  const handleDeleteTask = useCallback(
    async (task: ProjectTaskDoc) => {
      const targetProjectId = project.id;
      setBoardError(null);
      markTaskBusy(task.id, true);
      try {
        await onDeleteTask(task);
      } catch (err) {
        if (mountedRef.current && prevProjectIdRef.current === targetProjectId) {
          setBoardError(
            getFriendlyActionError(
              err,
              "Không thể xóa công việc lúc này. Vui lòng thử lại."
            )
          );
        }
      } finally {
        if (mountedRef.current) {
          markTaskBusy(task.id, false);
        }
      }
    },
    [markTaskBusy, onDeleteTask, project.id]
  );

  const handleSeedTemplate = useCallback(async () => {
    if (seedingTemplate) {
      return;
    }
    const targetProjectId = project.id;
    setBoardError(null);
    setSeedingTemplate(true);
    try {
      await onSeedTemplate();
    } catch (err) {
      if (mountedRef.current && prevProjectIdRef.current === targetProjectId) {
        setBoardError(
          getFriendlyActionError(
            err,
            "Không thể nạp bộ 7 mốc đồ án lúc này. Vui lòng thử lại."
          )
        );
      }
    } finally {
      if (mountedRef.current) {
        setSeedingTemplate(false);
      }
    }
  }, [onSeedTemplate, project.id, seedingTemplate]);

  const todayStartMs = getLocalDayStartMs(Date.now());

  return (
    <div className="space-y-4">
      {/* Header strip: progress bar + action buttons */}
      <div className="ui-card flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-[var(--text)]">
              Tiến độ hoàn thành
            </span>
            <span className="tabular-nums font-medium text-[var(--text-muted)]">
              {doneCount} / {totalCount} hoàn thành
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Tiến độ hoàn thành công việc"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPercent}
            className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]"
          >
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-all duration-200"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={seedingTemplate}
            onClick={() => void handleSeedTemplate()}
            className={`ui-btn-outline h-10 px-3 text-xs sm:h-9 ${
              totalCount === 0 ? "border-[var(--border-strong)]" : ""
            }`}
          >
            {seedingTemplate ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.7} />
            ) : (
              <ListChecks className="h-3.5 w-3.5" strokeWidth={1.7} />
            )}
            <span>Nạp 7 mốc đồ án gợi ý</span>
          </button>

          <button
            type="button"
            onClick={handleOpenCreateModal}
            className="ui-btn-primary h-10 px-3.5 text-xs sm:h-9"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.7} />
            <span>Thêm việc</span>
          </button>
        </div>
      </div>

      {/* Inline board-level mutation error */}
      {boardError && (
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
            <span>{boardError}</span>
          </div>
          <button
            type="button"
            onClick={() => setBoardError(null)}
            aria-label="Đóng thông báo lỗi"
            className="ui-btn-ghost h-7 w-7 shrink-0 p-0"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.7} />
          </button>
        </div>
      )}

      {/* Mobile column filter pills */}
      <div
        role="group"
        aria-label="Lọc theo cột trạng thái"
        className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5 lg:hidden"
      >
        <button
          type="button"
          aria-pressed={mobileColumnFilter === "all"}
          onClick={() => setMobileColumnFilter("all")}
          className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors sm:min-h-9 ${
            mobileColumnFilter === "all"
              ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
              : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
          }`}
        >
          <span>Tất cả</span>
          <span className="tabular-nums opacity-80">{totalCount}</span>
        </button>

        {PROJECT_COLUMNS.map((col) => {
          const active = mobileColumnFilter === col.id;
          const count = tasksByColumn[col.id].length;
          return (
            <button
              key={col.id}
              type="button"
              aria-pressed={active}
              onClick={() => setMobileColumnFilter(col.id)}
              className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors sm:min-h-9 ${
                active
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
              }`}
            >
              <span>{col.label}</span>
              <span className="tabular-nums opacity-80">{count}</span>
            </button>
          );
        })}
      </div>

      {/* 4-Column Kanban Grid */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-4">
        {PROJECT_COLUMNS.map((col, colIndex) => {
          const columnTasks = tasksByColumn[col.id];
          const colTheme = COLUMN_SURFACE_STYLES[col.id];
          const isMobileVisible =
            mobileColumnFilter === "all" || mobileColumnFilter === col.id;
          const isDragTarget = dragOverColumn === col.id;
          const prevColMeta =
            colIndex > 0 ? PROJECT_COLUMNS[colIndex - 1] : null;
          const nextColMeta =
            colIndex < PROJECT_COLUMNS.length - 1
              ? PROJECT_COLUMNS[colIndex + 1]
              : null;

          return (
            <section
              key={col.id}
              data-testid={`kanban-col-${col.id}`}
              aria-label={col.label}
              onDragOver={(event) => {
                event.preventDefault();
                if (dragOverColumn !== col.id) {
                  setDragOverColumn(col.id);
                }
              }}
              onDragLeave={(event) => {
                if (
                  dragOverColumn === col.id &&
                  !event.currentTarget.contains(event.relatedTarget as Node | null)
                ) {
                  setDragOverColumn(null);
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDragOverColumn(null);
                const droppedId =
                  event.dataTransfer?.getData("text/plain") ||
                  draggingTaskIdRef.current;
                draggingTaskIdRef.current = null;
                if (!droppedId) {
                  return;
                }
                const foundTask = tasks.find((t) => t.id === droppedId);
                if (foundTask && foundTask.column !== col.id) {
                  void handleMoveTask(foundTask, col.id);
                }
              }}
              className={`${
                isMobileVisible ? "flex" : "hidden lg:flex"
              } bento-tile ${colTheme.surfaceClass} flex-col gap-2.5 p-3.5 ${
                isDragTarget ? colTheme.dragRingClass : ""
              }`}
            >
              <header
                className="flex items-start justify-between gap-2 border-b pb-2.5"
                style={{ borderColor: colTheme.lineVar }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide">
                      {col.label}
                    </h3>
                    <span
                      className="tabular-nums rounded-md border px-1.5 py-0.5 text-[11px] font-semibold"
                      style={{
                        borderColor: colTheme.lineVar,
                        backgroundColor: "var(--surface)",
                        color: "var(--text)",
                      }}
                    >
                      {columnTasks.length}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug bento-muted">
                    {col.description}
                  </p>
                </div>
              </header>

              {columnTasks.length === 0 ? (
                <div
                  className="flex min-h-[104px] items-center justify-center rounded-2xl border border-dashed px-3 py-5 text-center text-xs bento-muted"
                  style={{ borderColor: colTheme.lineVar }}
                >
                  Chưa có việc ở cột này.
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {columnTasks.map((task) => {
                    const isBusy = busyTaskIds.has(task.id);
                    const isHighlighted = highlightTaskId === task.id;
                    const isOverdue =
                      task.column !== "done" &&
                      task.dueAt !== null &&
                      getLocalDayStartMs(task.dueAt) < todayStartMs;
                    const isSynced =
                      Boolean(task.syncToCalendar) && task.dueAt !== null;

                    return (
                      <article
                        key={task.id}
                        ref={(el) => {
                          if (el) {
                            taskCardRefs.current.set(task.id, el);
                          } else {
                            taskCardRefs.current.delete(task.id);
                          }
                        }}
                        data-testid={`kanban-task-${task.id}`}
                        draggable={!isBusy}
                        onDragStart={(event) => {
                          draggingTaskIdRef.current = task.id;
                          event.dataTransfer?.setData("text/plain", task.id);
                          if (event.dataTransfer) {
                            event.dataTransfer.effectAllowed = "move";
                          }
                        }}
                        onDragEnd={() => {
                          draggingTaskIdRef.current = null;
                          setDragOverColumn(null);
                        }}
                        className={`rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-[var(--text)] transition-colors hover:border-[var(--border-strong)] ${
                          isHighlighted ? "ring-2 ring-[var(--text)]" : ""
                        } ${isBusy ? "opacity-65" : ""}`}
                      >
                        <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                          {task.stage && (
                            <span className="rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                              {task.stage}
                            </span>
                          )}
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[11px] ${PRIORITY_BADGE_CLASSES[task.priority]}`}
                          >
                            {PRIORITY_LABELS[task.priority]}
                          </span>
                        </div>

                        <h4 className="text-sm font-medium leading-snug text-[var(--text)]">
                          {task.title}
                        </h4>

                        {task.description.trim().length > 0 && (
                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--text-muted)]">
                            {task.description}
                          </p>
                        )}

                        {task.dueAt !== null && (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <span
                              data-overdue={isOverdue ? "true" : "false"}
                              className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium tabular-nums"
                              style={
                                isOverdue
                                  ? {
                                      color: "var(--status-err)",
                                      borderColor: "var(--status-err-border)",
                                      backgroundColor: "var(--status-err-bg)",
                                    }
                                  : {
                                      color: "var(--text-muted)",
                                      borderColor: "var(--border)",
                                      backgroundColor: "var(--surface-muted)",
                                    }
                              }
                            >
                              <span>
                                {isOverdue
                                  ? `Quá hạn · ${formatDueDateDisplay(task.dueAt)}`
                                  : formatDueDateDisplay(task.dueAt)}
                              </span>
                            </span>

                            {isSynced && (
                              <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                                <Calendar
                                  className="h-3 w-3 shrink-0"
                                  strokeWidth={1.7}
                                />
                                <span>Đã gắn Lịch</span>
                              </span>
                            )}
                          </div>
                        )}

                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--border)] pt-2">
                          <select
                            aria-label={`Chuyển cột cho ${task.title}`}
                            disabled={isBusy}
                            value={task.column}
                            onChange={(e) =>
                              void handleMoveTask(
                                task,
                                e.target.value as ProjectTaskColumn
                              )
                            }
                            className="ui-input h-10 min-w-0 flex-1 px-2 text-xs sm:h-7"
                          >
                            {PROJECT_COLUMNS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>

                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              disabled={!prevColMeta || isBusy}
                              onClick={() => {
                                if (prevColMeta) {
                                  void handleMoveTask(task, prevColMeta.id);
                                }
                              }}
                              aria-label={
                                prevColMeta
                                  ? `Đưa ${task.title} về ${prevColMeta.label}`
                                  : `Đã ở cột đầu tiên (${task.title})`
                              }
                              title={
                                prevColMeta
                                  ? `Đưa về ${prevColMeta.label}`
                                  : undefined
                              }
                              className="ui-btn-ghost h-9 w-9 p-0 sm:h-7 sm:w-7"
                            >
                              <ChevronLeft
                                className="h-3.5 w-3.5"
                                strokeWidth={1.7}
                              />
                            </button>

                            <button
                              type="button"
                              disabled={!nextColMeta || isBusy}
                              onClick={() => {
                                if (nextColMeta) {
                                  void handleMoveTask(task, nextColMeta.id);
                                }
                              }}
                              aria-label={
                                nextColMeta
                                  ? `Chuyển ${task.title} sang ${nextColMeta.label}`
                                  : `Đã ở cột cuối cùng (${task.title})`
                              }
                              title={
                                nextColMeta
                                  ? `Chuyển sang ${nextColMeta.label}`
                                  : undefined
                              }
                              className="ui-btn-ghost h-9 w-9 p-0 sm:h-7 sm:w-7"
                            >
                              <ChevronRight
                                className="h-3.5 w-3.5"
                                strokeWidth={1.7}
                              />
                            </button>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleOpenEditModal(task)}
                              aria-label={`Chỉnh sửa ${task.title}`}
                              title="Chỉnh sửa công việc"
                              className="ui-btn-ghost h-9 w-9 p-0 sm:h-7 sm:w-7"
                            >
                              <Pencil
                                className="h-3.5 w-3.5"
                                strokeWidth={1.7}
                              />
                            </button>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDeleteTask(task)}
                              aria-label={`Xóa ${task.title}`}
                              title="Xóa công việc"
                              className="ui-btn-ghost h-9 w-9 p-0 sm:h-7 sm:w-7"
                            >
                              <Trash2
                                className="h-3.5 w-3.5"
                                strokeWidth={1.7}
                              />
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>

      <TaskFormModal
        open={modalOpen}
        editingTask={editingTask}
        saving={savingTask}
        onClose={handleCloseModal}
        onSubmit={handleSaveDraft}
        onDelete={handleDeleteFromModal}
      />
    </div>
  );
}
