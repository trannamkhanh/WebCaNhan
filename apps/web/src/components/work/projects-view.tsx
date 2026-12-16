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
  Calendar,
  FolderKanban,
  GitBranch,
  Kanban,
  ListChecks,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { collection, onSnapshot } from "firebase/firestore";
import { useAuth } from "@/components/auth/auth-provider";
import { ProjectGitHubPanel } from "@/components/work/project-github-panel";
import { ProjectKanbanPanel } from "@/components/work/project-kanban-panel";
import { ProjectResourcesPanel } from "@/components/work/project-resources-panel";
import { getFirestoreDb, isFirebaseConfigured } from "@/lib/firebase/client";
import { parseGitHubRepoInput } from "@/lib/projects/github-types";
import {
  buildTemplateTasksForProject,
  countOpenProjectTasks,
  createDemoProjectsSeed,
  makeProjectDeadlineEventId,
} from "@/lib/projects/helpers";
import {
  deleteProjectCascadeBatch,
  deleteProjectResourceDoc,
  deleteProjectTaskWithCalendar,
  saveProjectDoc,
  saveProjectResourceDoc,
  saveProjectTaskWithCalendar,
  seedProjectTasksBatch,
} from "@/lib/projects/sync";
import type {
  ProjectDoc,
  ProjectResourceDoc,
  ProjectResourceKind,
  ProjectTaskColumn,
  ProjectTaskDoc,
  ProjectTaskPriority,
} from "@/types/domain";

export type ProjectSubTab = "kanban" | "resources" | "github";

export interface ProjectsViewProps {
  onOpenTaskCountChange?: (count: number) => void;
  initialSubTab?: ProjectSubTab | null;
  initialProjectId?: string | null;
  initialTaskId?: string | null;
  initialResourceId?: string | null;
  pendingAction?: "new-task" | "new-resource" | null;
  navigationToken?: number;
}

const DAY_MS = 86_400_000;
const MAX_NAME_LEN = 120;
const MAX_COURSE_CODE_LEN = 40;
const MAX_DESC_LEN = 1000;
const MAX_GITHUB_LEN = 120;

const VALID_COLUMNS = new Set<ProjectTaskColumn>([
  "idea",
  "in_progress",
  "review",
  "done",
]);

const VALID_PRIORITIES = new Set<ProjectTaskPriority>([
  "low",
  "medium",
  "high",
]);

const VALID_RESOURCE_KINDS = new Set<ProjectResourceKind>([
  "paper",
  "docs",
  "library",
  "design",
  "other",
]);

const BANNED_ERROR_TERMS =
  /\b(firestore|firebase|api|sdk|vercel|render|json|zod|permission-denied|unavailable|network|offline|error|exception|failed|fetch|missing|insufficient|permissions?|invalid|quota|aborted|deadline-exceeded|unauthorized|forbidden|setdoc|writebatch)\b/i;

function getFriendlyProjectError(err: unknown, fallback: string): string {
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

function makeProjectId(): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `proj-${Date.now()}-${rand}`;
}

function getLocalDayStartMs(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
}

function formatDateDdMmYyyy(ms: number): string {
  const d = new Date(ms);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function formatTargetCountdown(targetMs: number, nowMs: number): string {
  const diffDays = Math.round(
    (getLocalDayStartMs(targetMs) - getLocalDayStartMs(nowMs)) / DAY_MS
  );
  if (diffDays > 0) {
    return `Còn ${diffDays} ngày`;
  }
  if (diffDays === 0) {
    return "Hôm nay";
  }
  return `Quá hạn ${Math.abs(diffDays)} ngày`;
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
    return { ok: false, error: "Ngày mục tiêu hoàn thành không hợp lệ." };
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
    return { ok: false, error: "Ngày mục tiêu hoàn thành không hợp lệ." };
  }
  return { ok: true, ms: probe.getTime() };
}

function sortProjects(items: readonly ProjectDoc[]): ProjectDoc[] {
  return [...items].sort((a, b) => {
    if (a.createdAt !== b.createdAt) {
      return a.createdAt - b.createdAt;
    }
    return a.id.localeCompare(b.id);
  });
}

function sortProjectTasks(items: readonly ProjectTaskDoc[]): ProjectTaskDoc[] {
  return [...items].sort((a, b) => {
    if (a.order !== b.order) {
      return a.order - b.order;
    }
    if (a.createdAt !== b.createdAt) {
      return a.createdAt - b.createdAt;
    }
    return a.id.localeCompare(b.id);
  });
}

function sortProjectResources(
  items: readonly ProjectResourceDoc[]
): ProjectResourceDoc[] {
  return [...items].sort((a, b) => {
    if (a.updatedAt !== b.updatedAt) {
      return b.updatedAt - a.updatedAt;
    }
    if (a.createdAt !== b.createdAt) {
      return b.createdAt - a.createdAt;
    }
    return a.id.localeCompare(b.id);
  });
}

function normalizeProjectSnapshot(
  docId: string,
  raw: Record<string, unknown>
): ProjectDoc {
  const rawName = typeof raw.name === "string" ? raw.name.trim() : "";
  const rawCourse =
    typeof raw.courseCode === "string" ? raw.courseCode.trim() : "";
  const rawGithub =
    typeof raw.githubRepo === "string" ? raw.githubRepo.trim() : "";

  return {
    id: docId,
    name: rawName || "Dự án chưa đặt tên",
    description: typeof raw.description === "string" ? raw.description : "",
    courseCode: rawCourse || null,
    githubRepo: rawGithub || null,
    targetDate:
      typeof raw.targetDate === "number" &&
      Number.isFinite(raw.targetDate) &&
      raw.targetDate >= 0
        ? raw.targetDate
        : null,
    createdAt:
      typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt)
        ? raw.createdAt
        : 0,
    updatedAt:
      typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt)
        ? raw.updatedAt
        : 0,
  };
}

function normalizeTaskSnapshot(
  docId: string,
  raw: Record<string, unknown>
): ProjectTaskDoc | null {
  const projectId =
    typeof raw.projectId === "string" ? raw.projectId.trim() : "";
  if (!projectId) {
    return null;
  }

  const rawTitle = typeof raw.title === "string" ? raw.title.trim() : "";
  const column = VALID_COLUMNS.has(raw.column as ProjectTaskColumn)
    ? (raw.column as ProjectTaskColumn)
    : "idea";
  const priority = VALID_PRIORITIES.has(raw.priority as ProjectTaskPriority)
    ? (raw.priority as ProjectTaskPriority)
    : "medium";
  const rawStage = typeof raw.stage === "string" ? raw.stage.trim() : "";
  const rawLinkedEventId =
    typeof raw.linkedEventId === "string" ? raw.linkedEventId.trim() : "";

  return {
    id: docId,
    projectId,
    title: rawTitle || "Công việc chưa đặt tên",
    description: typeof raw.description === "string" ? raw.description : "",
    column,
    priority,
    stage: rawStage || null,
    dueAt:
      typeof raw.dueAt === "number" &&
      Number.isFinite(raw.dueAt) &&
      raw.dueAt >= 0
        ? raw.dueAt
        : null,
    syncToCalendar: Boolean(raw.syncToCalendar),
    linkedEventId: rawLinkedEventId || null,
    order:
      typeof raw.order === "number" && Number.isFinite(raw.order)
        ? raw.order
        : 0,
    createdAt:
      typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt)
        ? raw.createdAt
        : 0,
    updatedAt:
      typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt)
        ? raw.updatedAt
        : 0,
  };
}

function normalizeResourceSnapshot(
  docId: string,
  raw: Record<string, unknown>
): ProjectResourceDoc | null {
  const projectId =
    typeof raw.projectId === "string" ? raw.projectId.trim() : "";
  if (!projectId) {
    return null;
  }

  const rawTitle = typeof raw.title === "string" ? raw.title.trim() : "";
  const rawUrl = typeof raw.url === "string" ? raw.url.trim() : "";
  const kind = VALID_RESOURCE_KINDS.has(raw.kind as ProjectResourceKind)
    ? (raw.kind as ProjectResourceKind)
    : "other";
  const rawAuthors =
    typeof raw.authors === "string" ? raw.authors.trim() : "";
  const rawYear = typeof raw.year === "string" ? raw.year.trim() : "";

  return {
    id: docId,
    projectId,
    title: rawTitle || "Tài liệu tham khảo",
    url: rawUrl,
    kind,
    authors: rawAuthors || null,
    year: rawYear || null,
    tags: Array.isArray(raw.tags)
      ? raw.tags.filter((t): t is string => typeof t === "string")
      : [],
    takeaway: typeof raw.takeaway === "string" ? raw.takeaway : "",
    createdAt:
      typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt)
        ? raw.createdAt
        : 0,
    updatedAt:
      typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt)
        ? raw.updatedAt
        : 0,
  };
}

interface ProjectModalDraft {
  name: string;
  courseCode: string | null;
  description: string;
  targetDate: number | null;
  githubRepo: string | null;
  seedMilestones: boolean;
}

interface ProjectFormModalProps {
  open: boolean;
  editingProject: ProjectDoc | null;
  saving: boolean;
  onClose: () => void;
  onSubmit: (draft: ProjectModalDraft) => Promise<string | null>;
  onDelete?: (project: ProjectDoc) => Promise<string | null>;
}

function ProjectFormModal({
  open,
  editingProject,
  saving,
  onClose,
  onSubmit,
  onDelete,
}: ProjectFormModalProps) {
  const modalTitleId = useId();
  const nameInputId = useId();
  const courseInputId = useId();
  const descInputId = useId();
  const targetDateInputId = useId();
  const githubInputId = useId();
  const seedMilestonesInputId = useId();

  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);

  const [name, setName] = useState("");
  const [courseCode, setCourseCode] = useState("");
  const [description, setDescription] = useState("");
  const [targetDateStr, setTargetDateStr] = useState("");
  const [githubRepoStr, setGithubRepoStr] = useState("");
  const [seedMilestones, setSeedMilestones] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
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
    if (editingProject) {
      setName(editingProject.name);
      setCourseCode(editingProject.courseCode ?? "");
      setDescription(editingProject.description);
      setTargetDateStr(toDateInputValue(editingProject.targetDate));
      setGithubRepoStr(editingProject.githubRepo ?? "");
      setSeedMilestones(false);
    } else {
      setName("");
      setCourseCode("");
      setDescription("");
      setTargetDateStr("");
      setGithubRepoStr("");
      setSeedMilestones(false);
    }
    setConfirmDelete(false);
    setFormError(null);
  }, [editingProject, open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const timer = window.setTimeout(() => {
      nameInputRef.current?.focus();
    }, 10);
    return () => {
      window.clearTimeout(timer);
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

  const isEditing = editingProject !== null;

  const handleFormSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) {
      return;
    }
    setFormError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError("Vui lòng nhập tên dự án.");
      return;
    }
    if (trimmedName.length > MAX_NAME_LEN) {
      setFormError(`Tên dự án tối đa ${MAX_NAME_LEN} ký tự.`);
      return;
    }

    const trimmedCourse = courseCode.trim();
    if (trimmedCourse.length > MAX_COURSE_CODE_LEN) {
      setFormError(`Học phần / Mã môn tối đa ${MAX_COURSE_CODE_LEN} ký tự.`);
      return;
    }

    const trimmedDesc = description.trim();
    if (trimmedDesc.length > MAX_DESC_LEN) {
      setFormError(`Mô tả dự án tối đa ${MAX_DESC_LEN} ký tự.`);
      return;
    }

    const parsedDate = parseDateInputValue(targetDateStr);
    if (!parsedDate.ok) {
      setFormError(parsedDate.error);
      return;
    }

    const rawGithub = githubRepoStr.trim();
    let normalizedGithub: string | null = null;
    if (rawGithub) {
      if (rawGithub.length > MAX_GITHUB_LEN) {
        setFormError(`Link kho GitHub tối đa ${MAX_GITHUB_LEN} ký tự.`);
        return;
      }
      const parsedRepo = parseGitHubRepoInput(rawGithub);
      if (!parsedRepo) {
        setFormError(
          "Định dạng kho GitHub không hợp lệ. Vui lòng nhập theo dạng ten-tai-khoan/ten-kho hoặc liên kết github.com."
        );
        return;
      }
      normalizedGithub = parsedRepo.fullName;
    }

    const saveErr = await onSubmit({
      name: trimmedName,
      courseCode: trimmedCourse || null,
      description: trimmedDesc,
      targetDate: parsedDate.ms,
      githubRepo: normalizedGithub,
      seedMilestones: !isEditing && seedMilestones,
    });

    if (saveErr && mountedRef.current) {
      setFormError(saveErr);
    }
  };

  const handleConfirmDeleteInsideModal = async () => {
    if (!editingProject || !onDelete || saving) {
      return;
    }
    setFormError(null);
    const deleteErr = await onDelete(editingProject);
    if (deleteErr && mountedRef.current) {
      setFormError(deleteErr);
      setConfirmDelete(false);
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
              {isEditing ? "Chỉnh sửa dự án" : "Tạo dự án mới"}
            </h2>
            <p className="text-xs text-[var(--text-subtle)]">
              {isEditing
                ? "Cập nhật tên học phần, mục tiêu hoàn thành và kho mã nguồn liên kết."
                : "Thiết lập không gian làm việc mới cho đồ án hoặc dự án cá nhân."}
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Đóng hộp thoại dự án"
            className="ui-btn-ghost h-8 w-8 p-0"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="space-y-3.5 p-4 sm:p-5">
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor={nameInputId}
                className="text-xs font-medium text-[var(--text-muted)]"
              >
                Tên dự án *
              </label>
              <span className="tabular-nums text-[11px] text-[var(--text-subtle)]">
                {name.trim().length}/{MAX_NAME_LEN}
              </span>
            </div>
            <input
              ref={nameInputRef}
              id={nameInputId}
              type="text"
              maxLength={MAX_NAME_LEN}
              disabled={saving}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ví dụ: Đồ án tốt nghiệp — Hệ thống quản lý học tập"
              className="ui-input h-10 px-3 text-base sm:h-9 sm:text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor={courseInputId}
                className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
              >
                Học phần / Mã môn
              </label>
              <input
                id={courseInputId}
                type="text"
                maxLength={MAX_COURSE_CODE_LEN}
                disabled={saving}
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value)}
                placeholder="Ví dụ: Đồ án chuyên ngành, Dự án cá nhân"
                className="ui-input h-10 px-3 text-base sm:h-9 sm:text-sm"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label
                  htmlFor={targetDateInputId}
                  className="text-xs font-medium text-[var(--text-muted)]"
                >
                  Mục tiêu hoàn thành
                </label>
                {targetDateStr.trim().length > 0 && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setTargetDateStr("")}
                    className="text-[11px] font-medium text-[var(--text-subtle)] hover:text-[var(--text)]"
                  >
                    Bỏ ngày
                  </button>
                )}
              </div>
              <input
                id={targetDateInputId}
                type="date"
                disabled={saving}
                value={targetDateStr}
                onChange={(e) => setTargetDateStr(e.target.value)}
                className="ui-input h-10 px-2.5 text-base sm:h-9 sm:text-sm"
              />
            </div>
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
                {description.trim().length}/{MAX_DESC_LEN}
              </span>
            </div>
            <textarea
              id={descInputId}
              rows={3}
              maxLength={MAX_DESC_LEN}
              disabled={saving}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Tóm tắt mục tiêu, phạm vi đồ án hoặc tiêu chí đánh giá..."
              className="ui-input min-h-[80px] resize-y px-3 py-2 text-base leading-relaxed sm:text-sm"
            />
          </div>

          <div>
            <label
              htmlFor={githubInputId}
              className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
            >
              Link kho GitHub
            </label>
            <input
              id={githubInputId}
              type="text"
              maxLength={MAX_GITHUB_LEN}
              disabled={saving}
              value={githubRepoStr}
              onChange={(e) => setGithubRepoStr(e.target.value)}
              placeholder="ten-tai-khoan/ten-kho hoặc https://github.com/..."
              className="ui-input h-10 px-3 text-base sm:h-9 sm:text-sm"
            />
          </div>

          {!isEditing && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3">
              <label
                htmlFor={seedMilestonesInputId}
                className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text)]"
              >
                <input
                  id={seedMilestonesInputId}
                  type="checkbox"
                  disabled={saving}
                  checked={seedMilestones}
                  onChange={(e) => setSeedMilestones(e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent)]"
                />
                <span>Nạp sẵn 7 mốc đồ án gợi ý</span>
              </label>
              <p className="mt-1 pl-6 text-[11px] text-[var(--text-subtle)]">
                Tự động tạo 7 cột mốc gợi ý từ chốt đề tài đến luyện bảo vệ.
              </p>
            </div>
          )}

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
              {isEditing && onDelete && !confirmDelete && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmDelete(true)}
                  className="ui-btn-outline h-10 w-full px-3 text-xs sm:h-9 sm:w-auto"
                  style={{ color: "var(--status-err)" }}
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Xóa dự án</span>
                </button>
              )}

              {isEditing && onDelete && confirmDelete && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleConfirmDeleteInsideModal()}
                    className="ui-btn-outline h-10 px-3 text-xs font-semibold sm:h-9"
                    style={{
                      color: "var(--status-err)",
                      borderColor: "var(--status-err-border)",
                      backgroundColor: "var(--status-err-bg)",
                    }}
                  >
                    Xác nhận xóa
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setConfirmDelete(false)}
                    className="ui-btn-ghost h-10 px-2.5 text-xs sm:h-9"
                  >
                    Hủy xóa
                  </button>
                </div>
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
                <span>{isEditing ? "Cập nhật dự án" : "Tạo dự án"}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * Unified workspace shell for HK2 projects: project switcher/CRUD, onboarding empty state,
 * 3 internal sub-tabs (Kanban, References & Citations, GitHub), and Command Palette deep-links.
 */
export function ProjectsView({
  onOpenTaskCountChange,
  initialSubTab = null,
  initialProjectId = null,
  initialTaskId = null,
  initialResourceId = null,
  pendingAction = null,
  navigationToken,
}: ProjectsViewProps) {
  const { user, isDemoMode } = useAuth();
  const isDemo = isDemoMode || !user?.uid || !isFirebaseConfigured();
  const tabIdPrefix = useId();

  const [initialDemoSeed] = useState(() =>
    isDemo ? createDemoProjectsSeed(new Date()) : null
  );
  const [projects, setProjects] = useState<ProjectDoc[]>(() =>
    initialDemoSeed ? sortProjects(initialDemoSeed.projects) : []
  );
  const [tasks, setTasks] = useState<ProjectTaskDoc[]>(() =>
    initialDemoSeed ? sortProjectTasks(initialDemoSeed.tasks) : []
  );
  const [resources, setResources] = useState<ProjectResourceDoc[]>(() =>
    initialDemoSeed ? sortProjectResources(initialDemoSeed.resources) : []
  );
  const [projectsInitialized, setProjectsInitialized] = useState<boolean>(
    () => isDemo
  );
  const [loadingProjects, setLoadingProjects] = useState<boolean>(() => !isDemo);

  const [projectsLoadError, setProjectsLoadError] = useState<string | null>(
    null
  );
  const [tasksLoadError, setTasksLoadError] = useState<string | null>(null);
  const [resourcesLoadError, setResourcesLoadError] = useState<string | null>(
    null
  );
  const [mutationError, setMutationError] = useState<string | null>(null);

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    () => {
      if (initialDemoSeed) {
        const sorted = sortProjects(initialDemoSeed.projects);
        if (
          initialProjectId &&
          sorted.some((p) => p.id === initialProjectId)
        ) {
          return initialProjectId;
        }
        return sorted[0]?.id ?? null;
      }
      return null;
    }
  );
  const [activeSubTab, setActiveSubTab] = useState<ProjectSubTab>("kanban");
  const [highlightTaskId, setHighlightTaskId] = useState<string | null>(null);
  const [highlightResourceId, setHighlightResourceId] = useState<string | null>(
    null
  );
  const [autoOpenCreateTaskToken, setAutoOpenCreateTaskToken] = useState(0);
  const [autoOpenCreateResourceToken, setAutoOpenCreateResourceToken] =
    useState(0);

  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<ProjectDoc | null>(null);
  const [savingProject, setSavingProject] = useState(false);
  const [creatingOnboarding, setCreatingOnboarding] = useState(false);
  const [onboardingName, setOnboardingName] = useState("");
  const [onboardingDateStr, setOnboardingDateStr] = useState("");
  const [onboardingError, setOnboardingError] = useState<string | null>(null);
  const [onboardingSeedMilestones, setOnboardingSeedMilestones] =
    useState(false);
  const [confirmDeleteBarOpen, setConfirmDeleteBarOpen] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);

  const mountedRef = useRef(true);
  const usedInitialDemoSeedRef = useRef(Boolean(initialDemoSeed));
  const onOpenTaskCountRef = useRef(onOpenTaskCountChange);
  const handledNavTokenRef = useRef(0);
  const autoOpenSeqRef = useRef(0);
  const pendingNavRef = useRef<{
    projectId: string | null;
    pendingAction: "new-task" | "new-resource" | null;
  } | null>(null);

  useEffect(() => {
    onOpenTaskCountRef.current = onOpenTaskCountChange;
  }, [onOpenTaskCountChange]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Data lifecycle: Demo Mode seed OR 3 simple Live Mode collection listeners (zero composite indexes)
  useEffect(() => {
    if (isDemo) {
      if (usedInitialDemoSeedRef.current) {
        usedInitialDemoSeedRef.current = false;
        return;
      }
      const seed = createDemoProjectsSeed(new Date());
      const sortedProjects = sortProjects(seed.projects);
      setProjects(sortedProjects);
      setTasks(sortProjectTasks(seed.tasks));
      setResources(sortProjectResources(seed.resources));
      setSelectedProjectId(sortedProjects[0]?.id ?? null);
      setProjectsInitialized(true);
      setLoadingProjects(false);
      setProjectsLoadError(null);
      setTasksLoadError(null);
      setResourcesLoadError(null);
      setMutationError(null);
      return;
    }

    usedInitialDemoSeedRef.current = false;
    setProjects([]);
    setTasks([]);
    setResources([]);
    setSelectedProjectId(null);
    setProjectsInitialized(false);

    const uid = user?.uid;
    if (!uid) {
      setLoadingProjects(false);
      return;
    }

    setLoadingProjects(true);
    setProjectsLoadError(null);
    setTasksLoadError(null);
    setResourcesLoadError(null);
    setMutationError(null);

    const db = getFirestoreDb();
    const projectsRef = collection(db, "users", uid, "projects");
    const tasksRef = collection(db, "users", uid, "projectTasks");
    const resourcesRef = collection(db, "users", uid, "projectResources");

    const unsubProjects = onSnapshot(
      projectsRef,
      (snap) => {
        const nextProjects = sortProjects(
          snap.docs.map((d) =>
            normalizeProjectSnapshot(d.id, d.data() as Record<string, unknown>)
          )
        );
        setProjects(nextProjects);
        setProjectsInitialized(true);
        setLoadingProjects(false);
        setProjectsLoadError(null);
      },
      () => {
        setProjectsInitialized(true);
        setLoadingProjects(false);
        setProjectsLoadError(
          "Không thể tải danh sách dự án lúc này. Vui lòng thử lại."
        );
      }
    );

    const unsubTasks = onSnapshot(
      tasksRef,
      (snap) => {
        const nextTasks: ProjectTaskDoc[] = [];
        for (const d of snap.docs) {
          const parsed = normalizeTaskSnapshot(
            d.id,
            d.data() as Record<string, unknown>
          );
          if (parsed) {
            nextTasks.push(parsed);
          }
        }
        setTasks(sortProjectTasks(nextTasks));
        setTasksLoadError(null);
      },
      () => {
        setTasksLoadError(
          "Không thể tải danh sách công việc lúc này. Vui lòng thử lại."
        );
      }
    );

    const unsubResources = onSnapshot(
      resourcesRef,
      (snap) => {
        const nextResources: ProjectResourceDoc[] = [];
        for (const d of snap.docs) {
          const parsed = normalizeResourceSnapshot(
            d.id,
            d.data() as Record<string, unknown>
          );
          if (parsed) {
            nextResources.push(parsed);
          }
        }
        setResources(sortProjectResources(nextResources));
        setResourcesLoadError(null);
      },
      () => {
        setResourcesLoadError(
          "Không thể tải kho tài liệu tham khảo lúc này. Vui lòng thử lại."
        );
      }
    );

    return () => {
      unsubProjects();
      unsubTasks();
      unsubResources();
    };
  }, [isDemo, user?.uid]);

  // Emit total open tasks count across all projects
  const totalOpenTaskCount = useMemo(
    () => countOpenProjectTasks(tasks),
    [tasks]
  );

  useEffect(() => {
    onOpenTaskCountRef.current?.(totalOpenTaskCount);
  }, [totalOpenTaskCount]);

  const selectedProject = useMemo(
    () =>
      projects.find((p) => p.id === selectedProjectId) ?? projects[0] ?? null,
    [projects, selectedProjectId]
  );

  // Auto-select the first project if selectedProjectId is missing or deleted
  useEffect(() => {
    if (loadingProjects || !projectsInitialized) {
      return;
    }
    if (projects.length === 0) {
      if (selectedProjectId !== null) {
        setSelectedProjectId(null);
      }
      return;
    }
    const stillExists =
      selectedProjectId !== null &&
      projects.some((p) => p.id === selectedProjectId);
    if (!stillExists) {
      const pendingId = pendingNavRef.current?.projectId;
      const target =
        pendingId && projects.some((p) => p.id === pendingId)
          ? pendingId
          : projects[0].id;
      setSelectedProjectId(target);
    }
  }, [loadingProjects, projects, projectsInitialized, selectedProjectId]);

  // Deep-link handling from Command Palette (navigationToken > 0)
  useEffect(() => {
    if (typeof navigationToken !== "number" || navigationToken <= 0) {
      return;
    }

    if (navigationToken !== handledNavTokenRef.current) {
      handledNavTokenRef.current = navigationToken;

      let targetSubTab: ProjectSubTab | null = initialSubTab ?? null;
      if (!targetSubTab) {
        if (pendingAction === "new-task" || initialTaskId) {
          targetSubTab = "kanban";
        } else if (pendingAction === "new-resource" || initialResourceId) {
          targetSubTab = "resources";
        }
      }
      if (targetSubTab) {
        setActiveSubTab(targetSubTab);
      }

      setHighlightTaskId(initialTaskId ?? null);
      setHighlightResourceId(initialResourceId ?? null);
      setConfirmDeleteBarOpen(false);

      pendingNavRef.current = {
        projectId: initialProjectId ?? null,
        pendingAction: pendingAction ?? null,
      };
    }

    const pending = pendingNavRef.current;
    if (!pending || loadingProjects || !projectsInitialized) {
      return;
    }

    if (projects.length === 0) {
      pendingNavRef.current = null;
      return;
    }

    if (pending.projectId) {
      const targetId = pending.projectId;
      const exists = projects.some((p) => p.id === targetId);
      pending.projectId = null;
      if (exists && selectedProject?.id !== targetId) {
        setSelectedProjectId(targetId);
        return;
      }
    }

    if (!selectedProject) {
      return;
    }

    if (pending.pendingAction === "new-task") {
      pending.pendingAction = null;
      setActiveSubTab("kanban");
      setAutoOpenCreateTaskToken(++autoOpenSeqRef.current);
    } else if (pending.pendingAction === "new-resource") {
      pending.pendingAction = null;
      setActiveSubTab("resources");
      setAutoOpenCreateResourceToken(++autoOpenSeqRef.current);
    }

    if (!pending.projectId && !pending.pendingAction) {
      pendingNavRef.current = null;
    }
  }, [
    initialProjectId,
    initialResourceId,
    initialSubTab,
    initialTaskId,
    loadingProjects,
    navigationToken,
    pendingAction,
    projects,
    projectsInitialized,
    selectedProject,
  ]);

  const selectedProjectTasks = useMemo(
    () =>
      selectedProject
        ? tasks.filter((t) => t.projectId === selectedProject.id)
        : [],
    [selectedProject, tasks]
  );

  const selectedProjectResources = useMemo(
    () =>
      selectedProject
        ? resources.filter((r) => r.projectId === selectedProject.id)
        : [],
    [resources, selectedProject]
  );

  const selectedProjectOpenCount = useMemo(
    () => countOpenProjectTasks(selectedProjectTasks),
    [selectedProjectTasks]
  );

  const handleSelectProject = useCallback((projectId: string) => {
    setSelectedProjectId(projectId);
    setConfirmDeleteBarOpen(false);
    setHighlightTaskId(null);
    setHighlightResourceId(null);
    setAutoOpenCreateTaskToken(0);
    setAutoOpenCreateResourceToken(0);
    setMutationError(null);
  }, []);

  const handleSelectSubTab = useCallback((tab: ProjectSubTab) => {
    setActiveSubTab(tab);
    if (tab !== "kanban") {
      setAutoOpenCreateTaskToken(0);
    }
    if (tab !== "resources") {
      setAutoOpenCreateResourceToken(0);
    }
  }, []);

  const handleOpenCreateProjectModal = useCallback(() => {
    setEditingProject(null);
    setMutationError(null);
    setProjectModalOpen(true);
  }, []);

  const handleOpenEditProjectModal = useCallback(() => {
    if (!selectedProject) {
      return;
    }
    setEditingProject(selectedProject);
    setConfirmDeleteBarOpen(false);
    setMutationError(null);
    setProjectModalOpen(true);
  }, [selectedProject]);

  const handleCloseProjectModal = useCallback(() => {
    if (savingProject) {
      return;
    }
    setProjectModalOpen(false);
    setEditingProject(null);
  }, [savingProject]);

  const handleCreateQuickOnboardingProject = useCallback(
    async (event?: React.FormEvent<HTMLFormElement>) => {
      event?.preventDefault();
      if (creatingOnboarding) {
        return;
      }
      setMutationError(null);
      setOnboardingError(null);

      const trimmedName = onboardingName.trim();
      if (!trimmedName) {
        setOnboardingError("Vui lòng nhập tên đồ án cá nhân của bạn.");
        return;
      }
      if (trimmedName.length > MAX_NAME_LEN) {
        setOnboardingError(`Tên đồ án tối đa ${MAX_NAME_LEN} ký tự.`);
        return;
      }

      const parsedDate = parseDateInputValue(onboardingDateStr);
      if (!parsedDate.ok) {
        setOnboardingError(parsedDate.error);
        return;
      }

      setCreatingOnboarding(true);

      const nowMs = Date.now();
      const newProject: ProjectDoc = {
        id: makeProjectId(),
        name: trimmedName,
        description: "",
        courseCode: null,
        githubRepo: null,
        targetDate: parsedDate.ms,
        createdAt: nowMs,
        updatedAt: nowMs,
      };

      const starterTasks = onboardingSeedMilestones
        ? buildTemplateTasksForProject(newProject.id, 0, nowMs)
        : [];

      if (isDemo) {
        setProjects((prev) => sortProjects([...prev, newProject]));
        if (starterTasks.length > 0) {
          setTasks((prev) => sortProjectTasks([...prev, ...starterTasks]));
        }
        setSelectedProjectId(newProject.id);
        setOnboardingName("");
        setOnboardingDateStr("");
        setCreatingOnboarding(false);
        return;
      }

      const uid = user?.uid;
      if (!uid) {
        setCreatingOnboarding(false);
        return;
      }

      let saved: ProjectDoc;
      try {
        saved = await saveProjectDoc(uid, newProject);
      } catch (err) {
        if (mountedRef.current) {
          setMutationError(
            getFriendlyProjectError(
              err,
              "Không thể tạo đồ án cá nhân lúc này. Vui lòng thử lại."
            )
          );
          setCreatingOnboarding(false);
        }
        return;
      }

      if (mountedRef.current) {
        setSelectedProjectId(saved.id);
        setOnboardingName("");
        setOnboardingDateStr("");
      }

      if (starterTasks.length > 0) {
        try {
          await seedProjectTasksBatch(uid, starterTasks);
        } catch {
          if (mountedRef.current) {
            setMutationError(
              'Đã tạo đồ án cá nhân nhưng chưa thể nạp sẵn 7 mốc đồ án gợi ý. Bạn có thể bấm "Nạp 7 mốc đồ án gợi ý" trực tiếp trên bảng việc.'
            );
          }
        }
      }

      if (mountedRef.current) {
        setCreatingOnboarding(false);
      }
    },
    [
      creatingOnboarding,
      isDemo,
      onboardingDateStr,
      onboardingName,
      onboardingSeedMilestones,
      user?.uid,
    ]
  );

  const handleSaveProjectDraft = useCallback(
    async (draft: ProjectModalDraft): Promise<string | null> => {
      setSavingProject(true);
      setMutationError(null);
      const nowMs = Date.now();

      const candidate: ProjectDoc = editingProject
        ? {
            ...editingProject,
            name: draft.name,
            courseCode: draft.courseCode,
            description: draft.description,
            targetDate: draft.targetDate,
            githubRepo: draft.githubRepo,
            updatedAt: nowMs,
          }
        : {
            id: makeProjectId(),
            name: draft.name,
            courseCode: draft.courseCode,
            description: draft.description,
            targetDate: draft.targetDate,
            githubRepo: draft.githubRepo,
            createdAt: nowMs,
            updatedAt: nowMs,
          };

      const starterTasks =
        !editingProject && draft.seedMilestones
          ? buildTemplateTasksForProject(candidate.id, 0, nowMs)
          : [];

      if (isDemo) {
        setProjects((prev) => {
          const exists = prev.some((p) => p.id === candidate.id);
          const next = exists
            ? prev.map((p) => (p.id === candidate.id ? candidate : p))
            : [...prev, candidate];
          return sortProjects(next);
        });
        if (starterTasks.length > 0) {
          setTasks((prev) => sortProjectTasks([...prev, ...starterTasks]));
        }
        setSelectedProjectId(candidate.id);
        setProjectModalOpen(false);
        setEditingProject(null);
        setSavingProject(false);
        return null;
      }

      const uid = user?.uid;
      if (!uid) {
        setSavingProject(false);
        return "Phiên đăng nhập chưa sẵn sàng. Vui lòng thử lại.";
      }

      let saved: ProjectDoc;
      try {
        saved = await saveProjectDoc(uid, candidate);
      } catch (err) {
        if (mountedRef.current) {
          setSavingProject(false);
        }
        return getFriendlyProjectError(
          err,
          "Không thể lưu thông tin dự án lúc này. Vui lòng thử lại."
        );
      }

      if (mountedRef.current) {
        setSelectedProjectId(saved.id);
        setProjectModalOpen(false);
        setEditingProject(null);
      }

      if (starterTasks.length > 0) {
        try {
          await seedProjectTasksBatch(uid, starterTasks);
        } catch {
          if (mountedRef.current) {
            setMutationError(
              'Đã tạo đồ án nhưng chưa thể nạp sẵn 7 mốc đồ án gợi ý. Bạn có thể bấm "Nạp 7 mốc đồ án gợi ý" trực tiếp trên bảng việc.'
            );
          }
        }
      }

      if (mountedRef.current) {
        setSavingProject(false);
      }
      return null;
    },
    [editingProject, isDemo, user?.uid]
  );

  const performDeleteProject = useCallback(
    async (projectToDelete: ProjectDoc): Promise<string | null> => {
      setMutationError(null);
      setDeletingProject(true);

      if (isDemo) {
        setProjects((prev) => prev.filter((p) => p.id !== projectToDelete.id));
        setTasks((prev) =>
          prev.filter((t) => t.projectId !== projectToDelete.id)
        );
        setResources((prev) =>
          prev.filter((r) => r.projectId !== projectToDelete.id)
        );
        setConfirmDeleteBarOpen(false);
        setProjectModalOpen(false);
        setEditingProject(null);
        setDeletingProject(false);
        return null;
      }

      const uid = user?.uid;
      if (!uid) {
        setDeletingProject(false);
        return "Phiên đăng nhập chưa sẵn sàng. Vui lòng thử lại.";
      }

      try {
        await deleteProjectCascadeBatch(uid, projectToDelete.id, tasks, resources);
        if (mountedRef.current) {
          setConfirmDeleteBarOpen(false);
          setProjectModalOpen(false);
          setEditingProject(null);
        }
        return null;
      } catch (err) {
        const msg = getFriendlyProjectError(
          err,
          "Không thể xóa dự án lúc này. Vui lòng thử lại."
        );
        if (mountedRef.current) {
          setMutationError(msg);
        }
        return msg;
      } finally {
        if (mountedRef.current) {
          setDeletingProject(false);
        }
      }
    },
    [isDemo, resources, tasks, user?.uid]
  );

  const handleDeleteFromModal = useCallback(
    async (projectToDelete: ProjectDoc): Promise<string | null> => {
      setSavingProject(true);
      try {
        return await performDeleteProject(projectToDelete);
      } finally {
        if (mountedRef.current) {
          setSavingProject(false);
        }
      }
    },
    [performDeleteProject]
  );

  // Task handlers for ProjectKanbanPanel
  const handleSaveTask = useCallback(
    async (task: ProjectTaskDoc, prevLinkedEventId: string | null) => {
      if (!selectedProject) {
        return;
      }
      setMutationError(null);

      if (isDemo) {
        const shouldSync = Boolean(task.syncToCalendar && task.dueAt !== null);
        const nextTask: ProjectTaskDoc = {
          ...task,
          syncToCalendar: shouldSync,
          linkedEventId: shouldSync
            ? prevLinkedEventId ||
              task.linkedEventId ||
              makeProjectDeadlineEventId(task.id)
            : null,
        };
        setTasks((prev) => {
          const exists = prev.some((t) => t.id === nextTask.id);
          const next = exists
            ? prev.map((t) => (t.id === nextTask.id ? nextTask : t))
            : [...prev, nextTask];
          return sortProjectTasks(next);
        });
        return;
      }

      const uid = user?.uid;
      if (!uid) {
        throw new Error("Phiên đăng nhập chưa sẵn sàng.");
      }

      try {
        await saveProjectTaskWithCalendar(
          uid,
          selectedProject.name,
          task,
          prevLinkedEventId
        );
      } catch (err) {
        throw new Error(
          getFriendlyProjectError(
            err,
            "Không thể lưu công việc lúc này. Vui lòng thử lại."
          )
        );
      }
    },
    [isDemo, selectedProject, user?.uid]
  );

  const handleMoveTask = useCallback(
    async (task: ProjectTaskDoc, nextColumn: ProjectTaskColumn) => {
      if (!selectedProject || task.column === nextColumn) {
        return;
      }
      setMutationError(null);
      const updatedTask: ProjectTaskDoc = {
        ...task,
        column: nextColumn,
        updatedAt: Date.now(),
      };

      if (isDemo) {
        setTasks((prev) =>
          sortProjectTasks(
            prev.map((t) => (t.id === updatedTask.id ? updatedTask : t))
          )
        );
        return;
      }

      const uid = user?.uid;
      if (!uid) {
        throw new Error("Phiên đăng nhập chưa sẵn sàng.");
      }

      try {
        await saveProjectTaskWithCalendar(
          uid,
          selectedProject.name,
          updatedTask,
          task.linkedEventId
        );
      } catch (err) {
        throw new Error(
          getFriendlyProjectError(
            err,
            "Không thể chuyển cột công việc lúc này. Vui lòng thử lại."
          )
        );
      }
    },
    [isDemo, selectedProject, user?.uid]
  );

  const handleDeleteTask = useCallback(
    async (task: ProjectTaskDoc) => {
      setMutationError(null);

      if (isDemo) {
        setTasks((prev) => prev.filter((t) => t.id !== task.id));
        return;
      }

      const uid = user?.uid;
      if (!uid) {
        throw new Error("Phiên đăng nhập chưa sẵn sàng.");
      }

      try {
        await deleteProjectTaskWithCalendar(uid, task.id, task.linkedEventId);
      } catch (err) {
        throw new Error(
          getFriendlyProjectError(
            err,
            "Không thể xóa công việc lúc này. Vui lòng thử lại."
          )
        );
      }
    },
    [isDemo, user?.uid]
  );

  const handleSeedTemplate = useCallback(async () => {
    if (!selectedProject) {
      return;
    }
    setMutationError(null);
    const startOrder =
      selectedProjectTasks.reduce(
        (maxOrder, item) => Math.max(maxOrder, item.order),
        -1
      ) + 1;
    const generated = buildTemplateTasksForProject(
      selectedProject.id,
      startOrder,
      Date.now()
    );

    if (isDemo) {
      setTasks((prev) => sortProjectTasks([...prev, ...generated]));
      return;
    }

    const uid = user?.uid;
    if (!uid) {
      throw new Error("Phiên đăng nhập chưa sẵn sàng.");
    }

    try {
      await seedProjectTasksBatch(uid, generated);
    } catch (err) {
      throw new Error(
        getFriendlyProjectError(
          err,
          "Không thể nạp bộ 7 mốc đồ án lúc này. Vui lòng thử lại."
        )
      );
    }
  }, [isDemo, selectedProject, selectedProjectTasks, user?.uid]);

  // Resource handlers for ProjectResourcesPanel
  const handleSaveResource = useCallback(
    async (resource: ProjectResourceDoc) => {
      setMutationError(null);

      if (isDemo) {
        setResources((prev) => {
          const exists = prev.some((r) => r.id === resource.id);
          const next = exists
            ? prev.map((r) => (r.id === resource.id ? resource : r))
            : [resource, ...prev];
          return sortProjectResources(next);
        });
        return;
      }

      const uid = user?.uid;
      if (!uid) {
        throw new Error("Phiên đăng nhập chưa sẵn sàng.");
      }

      try {
        await saveProjectResourceDoc(uid, resource);
      } catch (err) {
        throw new Error(
          getFriendlyProjectError(
            err,
            "Không thể lưu tài liệu lúc này. Vui lòng thử lại."
          )
        );
      }
    },
    [isDemo, user?.uid]
  );

  const handleDeleteResource = useCallback(
    async (resource: ProjectResourceDoc) => {
      setMutationError(null);

      if (isDemo) {
        setResources((prev) => prev.filter((r) => r.id !== resource.id));
        return;
      }

      const uid = user?.uid;
      if (!uid) {
        throw new Error("Phiên đăng nhập chưa sẵn sàng.");
      }

      try {
        await deleteProjectResourceDoc(uid, resource.id);
      } catch (err) {
        throw new Error(
          getFriendlyProjectError(
            err,
            "Không thể xóa tài liệu lúc này. Vui lòng thử lại."
          )
        );
      }
    },
    [isDemo, user?.uid]
  );

  // GitHub repo handler for ProjectGitHubPanel
  const handleSaveGitHubRepo = useCallback(
    async (githubRepo: string | null) => {
      if (!selectedProject) {
        return;
      }
      setMutationError(null);
      const updatedProject: ProjectDoc = {
        ...selectedProject,
        githubRepo,
        updatedAt: Date.now(),
      };

      if (isDemo) {
        setProjects((prev) =>
          sortProjects(
            prev.map((p) => (p.id === updatedProject.id ? updatedProject : p))
          )
        );
        return;
      }

      const uid = user?.uid;
      if (!uid) {
        throw new Error("Phiên đăng nhập chưa sẵn sàng.");
      }

      try {
        await saveProjectDoc(uid, updatedProject);
      } catch (err) {
        throw new Error(
          getFriendlyProjectError(
            err,
            "Không thể lưu liên kết kho GitHub lúc này. Vui lòng thử lại."
          )
        );
      }
    },
    [isDemo, selectedProject, user?.uid]
  );

  const loadErrors = [
    { key: "projects", msg: projectsLoadError, clear: () => setProjectsLoadError(null) },
    { key: "tasks", msg: tasksLoadError, clear: () => setTasksLoadError(null) },
    { key: "resources", msg: resourcesLoadError, clear: () => setResourcesLoadError(null) },
    { key: "mutation", msg: mutationError, clear: () => setMutationError(null) },
  ].filter((item): item is { key: string; msg: string; clear: () => void } =>
    Boolean(item.msg)
  );

  if (loadingProjects && projects.length === 0) {
    return (
      <div
        aria-busy="true"
        className="ui-card flex items-center justify-center gap-2.5 px-4 py-14 text-xs text-[var(--text-muted)]"
      >
        <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
        <span>Đang tải không gian dự án...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {loadErrors.map((errItem) => (
        <div
          key={errItem.key}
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
            <span>{errItem.msg}</span>
          </div>
          <button
            type="button"
            onClick={errItem.clear}
            aria-label="Đóng thông báo lỗi"
            className="ui-btn-ghost h-7 w-7 shrink-0 p-0"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.7} />
          </button>
        </div>
      ))}

      {projects.length === 0 || !selectedProject ? (
        <section className="ui-card flex flex-col items-center justify-center px-5 py-10 text-center">
          <FolderKanban
            className="mb-3 h-7 w-7 text-[var(--text-subtle)]"
            strokeWidth={1.7}
          />
          <h2 className="text-base font-semibold tracking-tight text-[var(--text)]">
            Chưa có đồ án cá nhân nào
          </h2>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--text-muted)]">
            Tự đặt tên đồ án, thời hạn hoàn thành (nếu cần) để quản lý bảng việc
            Kanban, tài liệu tham khảo IEEE/APA và theo dõi kho GitHub.
          </p>

          <form
            onSubmit={(e) => void handleCreateQuickOnboardingProject(e)}
            className="mt-5 w-full max-w-md space-y-3 text-left"
          >
            <div>
              <label
                htmlFor="onboarding-project-name"
                className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
              >
                Tên đồ án cá nhân *
              </label>
              <input
                id="onboarding-project-name"
                type="text"
                maxLength={MAX_NAME_LEN}
                disabled={creatingOnboarding}
                value={onboardingName}
                onChange={(e) => setOnboardingName(e.target.value)}
                placeholder="Ví dụ: Đồ án tốt nghiệp, Ứng dụng quản lý chi tiêu..."
                className="ui-input h-10 px-3 text-base sm:h-9 sm:text-sm"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label
                  htmlFor="onboarding-project-date"
                  className="text-xs font-medium text-[var(--text-muted)]"
                >
                  Hạn hoàn thành (tùy chọn)
                </label>
                {onboardingDateStr.trim().length > 0 && (
                  <button
                    type="button"
                    disabled={creatingOnboarding}
                    onClick={() => setOnboardingDateStr("")}
                    className="text-[11px] font-medium text-[var(--text-subtle)] hover:text-[var(--text)]"
                  >
                    Bỏ ngày
                  </button>
                )}
              </div>
              <input
                id="onboarding-project-date"
                type="date"
                disabled={creatingOnboarding}
                value={onboardingDateStr}
                onChange={(e) => setOnboardingDateStr(e.target.value)}
                className="ui-input h-10 px-2.5 text-base sm:h-9 sm:text-sm"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2 text-xs font-medium text-[var(--text)]">
              <input
                type="checkbox"
                disabled={creatingOnboarding}
                checked={onboardingSeedMilestones}
                onChange={(e) => setOnboardingSeedMilestones(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent)]"
              />
              <span>Tạo sẵn 7 mốc đồ án gợi ý</span>
            </label>

            {onboardingError && (
              <p
                role="alert"
                className="text-xs font-medium"
                style={{ color: "var(--status-err)" }}
              >
                {onboardingError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="submit"
                disabled={creatingOnboarding}
                className="ui-btn-primary h-10 px-4 text-xs sm:h-9"
              >
                {creatingOnboarding ? (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    strokeWidth={1.7}
                  />
                ) : (
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.7} />
                )}
                <span>Tạo đồ án cá nhân</span>
              </button>

              <button
                type="button"
                disabled={creatingOnboarding}
                onClick={handleOpenCreateProjectModal}
                className="ui-btn-outline h-10 px-4 text-xs sm:h-9"
              >
                <span>Thêm chi tiết khác</span>
              </button>
            </div>
          </form>
        </section>
      ) : (
        <>
          {/* Top Project Workspace Bar */}
          <section
            aria-label="Thanh điều khiển dự án"
            className="bento-tile bento-crimson space-y-3.5 p-4 sm:p-5"
          >
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] bento-muted">
                  <FolderKanban
                    className="h-3.5 w-3.5 shrink-0"
                    strokeWidth={1.7}
                    aria-hidden="true"
                  />
                  <span>Đồ án cá nhân</span>
                </div>
                <h1 className="font-editorial truncate text-xl font-semibold tracking-tight sm:text-2xl">
                  {selectedProject.name}
                </h1>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center lg:justify-end">
                <select
                  aria-label="Chọn dự án"
                  value={selectedProject.id}
                  onChange={(e) => handleSelectProject(e.target.value)}
                  className="ui-input h-10 min-w-0 border-[var(--w-crimson-line)] px-3 text-base font-medium sm:h-9 sm:w-auto sm:max-w-[260px] sm:text-sm"
                >
                  {projects.map((proj) => (
                    <option key={proj.id} value={proj.id}>
                      {proj.name}
                    </option>
                  ))}
                </select>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleOpenCreateProjectModal}
                    className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[var(--w-crimson-ink)] px-3.5 text-xs font-semibold text-[var(--w-crimson-bg)] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--w-crimson-ink)] sm:h-9"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>+ Dự án mới</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenEditProjectModal}
                    className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[var(--w-crimson-line)] bg-black/15 px-3 text-xs font-medium text-[var(--w-crimson-ink)] transition-colors hover:bg-black/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--w-crimson-ink)] sm:h-9"
                  >
                    <Pencil className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>Chỉnh sửa</span>
                  </button>

                  <button
                    type="button"
                    disabled={deletingProject}
                    onClick={() => setConfirmDeleteBarOpen((prev) => !prev)}
                    className="ui-btn-outline h-10 border-[var(--w-crimson-line)] px-3 text-xs sm:h-9"
                    style={{ color: "var(--status-err)" }}
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>Xóa dự án</span>
                  </button>
                </div>
              </div>
            </div>

            {confirmDeleteBarOpen && (
              <div
                role="region"
                aria-label="Xác nhận xóa dự án"
                className="flex flex-col gap-2 rounded-xl border p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                style={{
                  backgroundColor: "var(--status-err-bg)",
                  borderColor: "var(--status-err-border)",
                  color: "var(--status-err)",
                }}
              >
                <span>
                  Xóa dự án <strong>{selectedProject.name}</strong> cùng toàn bộ
                  công việc, tài liệu và lịch hạn chót liên quan?
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={deletingProject}
                    onClick={() => void performDeleteProject(selectedProject)}
                    className="ui-btn-outline h-10 px-3 text-xs font-semibold sm:h-9"
                    style={{
                      color: "var(--status-err)",
                      borderColor: "var(--status-err-border)",
                      backgroundColor: "var(--surface)",
                    }}
                  >
                    {deletingProject ? "Đang xóa..." : "Xác nhận xóa"}
                  </button>
                  <button
                    type="button"
                    disabled={deletingProject}
                    onClick={() => setConfirmDeleteBarOpen(false)}
                    className="ui-btn-ghost h-10 px-2.5 text-xs sm:h-9"
                  >
                    Hủy
                  </button>
                </div>
              </div>
            )}

            {/* Compact Summary Strip */}
            <div className="space-y-2.5 border-t border-[var(--w-crimson-line)] pt-3">
              {selectedProject.description.trim().length > 0 && (
                <p className="text-xs leading-relaxed bento-muted">
                  {selectedProject.description}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 text-xs">
                {selectedProject.courseCode && (
                  <span className="rounded-lg border border-[var(--w-crimson-line)] bg-black/15 px-2.5 py-0.5 text-[11px] font-medium text-[var(--w-crimson-ink)]">
                    {selectedProject.courseCode}
                  </span>
                )}

                {selectedProject.targetDate !== null && (
                  <span className="inline-flex items-center gap-1 rounded-lg border border-[var(--w-crimson-line)] bg-black/15 px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--w-crimson-ink)]">
                    <Calendar className="h-3 w-3 shrink-0" strokeWidth={1.7} />
                    <span>
                      Mục tiêu:{" "}
                      {formatDateDdMmYyyy(selectedProject.targetDate)} (
                      {formatTargetCountdown(
                        selectedProject.targetDate,
                        Date.now()
                      )}
                      )
                    </span>
                  </span>
                )}

                <span className="rounded-lg border border-[var(--w-crimson-line)] bg-black/15 px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--w-crimson-ink)]">
                  {selectedProjectOpenCount} việc đang mở
                </span>

                <span className="rounded-lg border border-[var(--w-crimson-line)] bg-black/15 px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--w-crimson-ink)]">
                  {selectedProjectResources.length} tài liệu
                </span>

                {selectedProject.githubRepo && (
                  <button
                    type="button"
                    onClick={() => handleSelectSubTab("github")}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--w-crimson-line)] bg-black/15 px-2.5 py-0.5 font-mono text-[11px] text-[var(--w-crimson-ink)] transition-colors hover:bg-black/25"
                  >
                    <GitBranch
                      className="h-3 w-3 shrink-0 bento-muted"
                      strokeWidth={1.7}
                    />
                    <span>{selectedProject.githubRepo}</span>
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* 3 Internal Sub-Tabs */}
          <div
            role="tablist"
            aria-label="Khu vực quản lý dự án"
            className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5"
          >
            <button
              id={`${tabIdPrefix}-tab-kanban`}
              type="button"
              role="tab"
              aria-selected={activeSubTab === "kanban"}
              aria-controls={`${tabIdPrefix}-panel`}
              onClick={() => handleSelectSubTab("kanban")}
              className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors sm:min-h-9 ${
                activeSubTab === "kanban"
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
              }`}
            >
              <Kanban className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
              <span>Bảng việc</span>
              <span className="tabular-nums rounded border border-current/20 px-1.5 py-0.2 text-[11px] opacity-85">
                {selectedProjectTasks.length}
              </span>
            </button>

            <button
              id={`${tabIdPrefix}-tab-resources`}
              type="button"
              role="tab"
              aria-selected={activeSubTab === "resources"}
              aria-controls={`${tabIdPrefix}-panel`}
              onClick={() => handleSelectSubTab("resources")}
              className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors sm:min-h-9 ${
                activeSubTab === "resources"
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
              }`}
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
              <span>Tài liệu &amp; Trích dẫn</span>
              <span className="tabular-nums rounded border border-current/20 px-1.5 py-0.2 text-[11px] opacity-85">
                {selectedProjectResources.length}
              </span>
            </button>

            <button
              id={`${tabIdPrefix}-tab-github`}
              type="button"
              role="tab"
              aria-selected={activeSubTab === "github"}
              aria-controls={`${tabIdPrefix}-panel`}
              onClick={() => handleSelectSubTab("github")}
              className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors sm:min-h-9 ${
                activeSubTab === "github"
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
              }`}
            >
              <GitBranch className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
              <span>GitHub</span>
              {selectedProject.githubRepo && (
                <ListChecks
                  className="hidden h-3 w-3 opacity-75 sm:inline"
                  strokeWidth={1.7}
                  aria-hidden="true"
                />
              )}
            </button>
          </div>

          <div
            role="tabpanel"
            id={`${tabIdPrefix}-panel`}
            aria-labelledby={`${tabIdPrefix}-tab-${activeSubTab}`}
          >
            {activeSubTab === "kanban" && (
              <ProjectKanbanPanel
                project={selectedProject}
                tasks={selectedProjectTasks}
                onSaveTask={handleSaveTask}
                onMoveTask={handleMoveTask}
                onDeleteTask={handleDeleteTask}
                onSeedTemplate={handleSeedTemplate}
                autoOpenCreateToken={autoOpenCreateTaskToken}
                highlightTaskId={highlightTaskId}
              />
            )}

            {activeSubTab === "resources" && (
              <ProjectResourcesPanel
                project={selectedProject}
                resources={selectedProjectResources}
                onSaveResource={handleSaveResource}
                onDeleteResource={handleDeleteResource}
                autoOpenCreateToken={autoOpenCreateResourceToken}
                highlightResourceId={highlightResourceId}
              />
            )}

            {activeSubTab === "github" && (
              <ProjectGitHubPanel
                project={selectedProject}
                onSaveRepo={handleSaveGitHubRepo}
                isDemoMode={isDemo}
              />
            )}
          </div>
        </>
      )}

      <ProjectFormModal
        open={projectModalOpen}
        editingProject={editingProject}
        saving={savingProject}
        onClose={handleCloseProjectModal}
        onSubmit={handleSaveProjectDraft}
        onDelete={handleDeleteFromModal}
      />
    </div>
  );
}
