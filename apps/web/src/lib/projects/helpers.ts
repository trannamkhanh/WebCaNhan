import type {
  CalendarEventDoc,
  ProjectDoc,
  ProjectResourceDoc,
  ProjectResourceKind,
  ProjectTaskColumn,
  ProjectTaskDoc,
  ProjectTaskPriority,
} from "@/types/domain";

const DAY_MS = 86_400_000;
const MAX_DOC_ID_LEN = 128;
const MAX_URL_LEN = 2048;
const MAX_TAG_LEN = 32;
const MAX_TAGS_COUNT = 8;

export interface ProjectColumnMeta {
  id: ProjectTaskColumn;
  label: string;
  shortLabel: string;
  description: string;
}

export interface ProjectPriorityMeta {
  id: ProjectTaskPriority;
  label: string;
}

export interface ProjectResourceKindMeta {
  id: ProjectResourceKind;
  label: string;
}

export interface ProjectMilestoneTemplate {
  title: string;
  description: string;
  stage: string;
  column: ProjectTaskColumn;
  priority: ProjectTaskPriority;
  offsetDays: number;
}

export const PROJECT_COLUMNS: readonly ProjectColumnMeta[] = [
  {
    id: "idea",
    label: "Ý tưởng",
    shortLabel: "Ý tưởng",
    description: "Đầu việc mới, đề xuất và phạm vi cần chốt.",
  },
  {
    id: "in_progress",
    label: "Đang làm",
    shortLabel: "Đang làm",
    description: "Các hạng mục đang triển khai trực tiếp.",
  },
  {
    id: "review",
    label: "Chờ duyệt",
    shortLabel: "Chờ duyệt",
    description: "Chờ kiểm thử, rà soát hoặc phản hồi giảng viên.",
  },
  {
    id: "done",
    label: "Xong",
    shortLabel: "Xong",
    description: "Đã hoàn thành và nghiệm thu xong.",
  },
] as const;

export const PROJECT_PRIORITIES: readonly ProjectPriorityMeta[] = [
  { id: "low", label: "Thấp" },
  { id: "medium", label: "Trung bình" },
  { id: "high", label: "Cao" },
] as const;

export const PROJECT_RESOURCE_KINDS: readonly ProjectResourceKindMeta[] = [
  { id: "paper", label: "Bài báo" },
  { id: "docs", label: "Tài liệu kỹ thuật" },
  { id: "library", label: "Thư viện / Mã nguồn" },
  { id: "design", label: "Mẫu thiết kế" },
  { id: "other", label: "Khác" },
] as const;

export const HK2_MILESTONE_TEMPLATE: readonly ProjectMilestoneTemplate[] = [
  {
    title: "Chốt đề tài & phạm vi đồ án",
    description:
      "Xác định bài toán cốt lõi, đối tượng người dùng, mục tiêu đầu ra và phạm vi tính năng HK2.",
    stage: "Đề tài",
    column: "idea",
    priority: "high",
    offsetDays: 7,
  },
  {
    title: "Viết đề cương & đặc tả yêu cầu",
    description:
      "Lập danh sách yêu cầu chức năng, phi chức năng, ca sử dụng chính và lộ trình thực hiện.",
    stage: "Đề cương",
    column: "idea",
    priority: "high",
    offsetDays: 14,
  },
  {
    title: "Thiết kế cơ sở dữ liệu & kiến trúc hệ thống",
    description:
      "Thiết kế mô hình dữ liệu, phân tầng xử lý, luồng xác thực và giao diện màn hình chính.",
    stage: "Kiến trúc",
    column: "idea",
    priority: "high",
    offsetDays: 24,
  },
  {
    title: "Xây dựng bản chạy thử cốt lõi (MVP)",
    description:
      "Hoàn thiện luồng nghiệp vụ trọng tâm từ giao diện đến lưu trữ để trình diễn tiến độ giữa kỳ.",
    stage: "MVP",
    column: "idea",
    priority: "high",
    offsetDays: 42,
  },
  {
    title: "Hoàn thiện tính năng & kiểm thử tự động",
    description:
      "Bổ sung các trường hợp biên, tối ưu trải nghiệm di động và viết bộ kiểm thử đơn vị.",
    stage: "Kiểm thử",
    column: "idea",
    priority: "medium",
    offsetDays: 60,
  },
  {
    title: "Viết báo cáo học thuật & danh mục tham khảo",
    description:
      "Trình bày cơ sở lý thuyết, kiến trúc triển khai, kết quả thực nghiệm và trích dẫn IEEE/APA.",
    stage: "Báo cáo",
    column: "idea",
    priority: "medium",
    offsetDays: 74,
  },
  {
    title: "Thiết kế slide & luyện bảo vệ đồ án",
    description:
      "Chuẩn bị kịch bản demo trực tiếp, bộ slide cô đọng và luyện trả lời câu hỏi phản biện.",
    stage: "Bảo vệ",
    column: "idea",
    priority: "high",
    offsetDays: 84,
  },
] as const;

function shortHashHex(value: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, "0") +
    (h2 >>> 0).toString(16).padStart(8, "0")
  );
}

function sanitizeDocSegment(raw: string): string {
  return raw.replace(/\//g, "_").trim();
}

function normalizeEpochMs(value: number | undefined): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.round(value);
  }
  return Date.now();
}

/**
 * Generates a deterministic document ID (`<= 128` chars, no `/`) for a task-linked calendar event.
 */
export function makeProjectDeadlineEventId(taskId: string): string {
  const safeTask = sanitizeDocSegment(taskId) || "task";
  const direct = `proj_${safeTask}`;
  if (direct.length <= MAX_DOC_ID_LEN) {
    return direct;
  }
  return `proj_${shortHashHex(safeTask)}`.slice(0, MAX_DOC_ID_LEN);
}

/**
 * Builds an isolated all-day `CalendarEventDoc` from a project task with a valid `dueAt`.
 * Keeps `sourceNoteId` and `sourceLineKey` null so note-to-calendar sync never collides with it.
 */
export function buildCalendarEventFromTask(
  projectName: string,
  task: ProjectTaskDoc,
  existingCreatedAt: number | null,
  nowMs?: number
): CalendarEventDoc {
  if (
    typeof task.dueAt !== "number" ||
    !Number.isFinite(task.dueAt) ||
    task.dueAt < 0
  ) {
    throw new Error("Công việc chưa có ngày hạn hợp lệ để đồng bộ lịch.");
  }

  const safeNow = normalizeEpochMs(nowMs);
  const dueDate = new Date(task.dueAt);
  const localMidnight = new Date(
    dueDate.getFullYear(),
    dueDate.getMonth(),
    dueDate.getDate(),
    0,
    0,
    0,
    0
  ).getTime();
  const startAt = Math.max(0, Math.round(localMidnight));

  const trimmedProject = projectName.trim().slice(0, 40);
  const trimmedTaskTitle = task.title.trim() || "Mốc đồ án";
  const rawTitle = trimmedProject
    ? `[${trimmedProject}] ${trimmedTaskTitle}`
    : trimmedTaskTitle;
  const title = rawTitle.slice(0, 200);

  const stageText = task.stage?.trim() ?? "";
  const descText = task.description.trim();
  const descriptionParts: string[] = [];
  if (stageText) {
    descriptionParts.push(`Giai đoạn: ${stageText}`);
  }
  if (descText) {
    descriptionParts.push(descText);
  }
  const description = descriptionParts.join("\n").slice(0, 5000);

  const safeLinkedId =
    typeof task.linkedEventId === "string"
      ? sanitizeDocSegment(task.linkedEventId).slice(0, MAX_DOC_ID_LEN)
      : "";
  const id = safeLinkedId || makeProjectDeadlineEventId(task.id);

  const createdAt =
    existingCreatedAt !== null &&
    Number.isFinite(existingCreatedAt) &&
    existingCreatedAt >= 0
      ? Math.round(existingCreatedAt)
      : safeNow;

  return {
    id,
    title,
    description,
    startAt,
    endAt: null,
    allDay: true,
    color: "#52525b",
    reminderMinutes: 30,
    sourceNoteId: null,
    sourceLineKey: null,
    autoDetected: false,
    recurrence: null,
    completed: task.column === "done",
    createdAt,
    updatedAt: safeNow,
  };
}

/**
 * Generates the 7 starter HK2 capstone milestone tasks for a given project.
 */
export function buildTemplateTasksForProject(
  projectId: string,
  startOrder: number,
  nowMs?: number
): ProjectTaskDoc[] {
  const safeNow = normalizeEpochMs(nowMs);
  const safeProjectId = sanitizeDocSegment(projectId).slice(0, MAX_DOC_ID_LEN) || "project";
  const baseOrder =
    Number.isFinite(startOrder) && startOrder >= 0 ? Math.round(startOrder) : 0;

  return HK2_MILESTONE_TEMPLATE.map((item, index) => {
    const suffix = `-tpl-${index + 1}-${safeNow}`;
    const maxPrefixLen = Math.max(1, MAX_DOC_ID_LEN - suffix.length);
    const id = `${safeProjectId.slice(0, maxPrefixLen)}${suffix}`.slice(
      0,
      MAX_DOC_ID_LEN
    );

    return {
      id,
      projectId: safeProjectId,
      title: item.title.slice(0, 200),
      description: item.description.slice(0, 2000),
      column: item.column,
      priority: item.priority,
      stage: item.stage.slice(0, 40),
      dueAt: safeNow + item.offsetDays * DAY_MS,
      syncToCalendar: false,
      linkedEventId: null,
      order: Math.min(100_000, baseOrder + index),
      createdAt: safeNow,
      updatedAt: safeNow,
    };
  });
}

/**
 * Produces a deterministic Demo Mode seed dataset for the HK2 project workspace.
 */
export function createDemoProjectsSeed(referenceDate: Date = new Date()): {
  projects: ProjectDoc[];
  tasks: ProjectTaskDoc[];
  resources: ProjectResourceDoc[];
} {
  const refTime = referenceDate.getTime();
  const refMs = Number.isFinite(refTime) && refTime >= 0 ? Math.round(refTime) : Date.now();
  const projectId = "demo-proj-hk2";

  const projects: ProjectDoc[] = [
    {
      id: projectId,
      name: "Đồ án HK2 — Nền tảng học tập cá nhân",
      description:
        "Không gian làm việc hợp nhất cho ghi chú, quản lý tiến độ đồ án chuyên ngành và luyện thi TOEIC theo lộ trình cá nhân.",
      courseCode: "HK2 · Đồ án chuyên ngành",
      githubRepo: "trannamkhanh/WebCaNhan",
      targetDate: refMs + 60 * DAY_MS,
      createdAt: Math.max(0, refMs - 14 * DAY_MS),
      updatedAt: refMs,
    },
  ];

  const tasks: ProjectTaskDoc[] = [
    {
      id: "demo-task-1",
      projectId,
      title: "Chốt đề tài & phạm vi đồ án HK2",
      description:
        "Thống nhất mục tiêu sản phẩm, luồng sử dụng chính trên di động và danh mục tính năng bàn giao.",
      column: "done",
      priority: "high",
      stage: "Đề tài",
      dueAt: Math.max(0, refMs - 5 * DAY_MS),
      syncToCalendar: false,
      linkedEventId: null,
      order: 0,
      createdAt: Math.max(0, refMs - 12 * DAY_MS),
      updatedAt: Math.max(0, refMs - 4 * DAY_MS),
    },
    {
      id: "demo-task-2",
      projectId,
      title: "Hoàn thiện bảng Kanban & đồng bộ hạn chót",
      description:
        "Hỗ trợ chuyển cột nhanh trên màn hình nhỏ, lọc theo giai đoạn và đưa mốc quan trọng lên lịch.",
      column: "in_progress",
      priority: "high",
      stage: "MVP",
      dueAt: refMs + 5 * DAY_MS,
      syncToCalendar: false,
      linkedEventId: null,
      order: 1,
      createdAt: Math.max(0, refMs - 8 * DAY_MS),
      updatedAt: refMs,
    },
    {
      id: "demo-task-3",
      projectId,
      title: "Xây dựng kho tài liệu tham khảo & trích dẫn",
      description:
        "Lưu bài báo, tài liệu kỹ thuật kèm ghi chú rút gọn và xuất nhanh trích dẫn IEEE/APA.",
      column: "in_progress",
      priority: "medium",
      stage: "MVP",
      dueAt: refMs + 10 * DAY_MS,
      syncToCalendar: false,
      linkedEventId: null,
      order: 2,
      createdAt: Math.max(0, refMs - 6 * DAY_MS),
      updatedAt: refMs,
    },
    {
      id: "demo-task-4",
      projectId,
      title: "Rà soát luồng luyện nghe & kiểm thử hồi quy",
      description:
        "Kiểm tra lại các ca biên trên trình duyệt di động và tổng hợp kết quả kiểm thử trước khi báo cáo.",
      column: "review",
      priority: "medium",
      stage: "Kiểm thử",
      dueAt: refMs + 16 * DAY_MS,
      syncToCalendar: false,
      linkedEventId: null,
      order: 3,
      createdAt: Math.max(0, refMs - 4 * DAY_MS),
      updatedAt: refMs,
    },
    {
      id: "demo-task-5",
      projectId,
      title: "Chuẩn bị slide demo & kịch bản bảo vệ",
      description:
        "Tổng hợp số liệu sử dụng thực tế, sơ đồ kiến trúc và danh sách câu hỏi phản biện dự kiến.",
      column: "idea",
      priority: "high",
      stage: "Bảo vệ",
      dueAt: refMs + 42 * DAY_MS,
      syncToCalendar: false,
      linkedEventId: null,
      order: 4,
      createdAt: Math.max(0, refMs - 2 * DAY_MS),
      updatedAt: refMs,
    },
  ];

  const resources: ProjectResourceDoc[] = [
    {
      id: "demo-res-1",
      projectId,
      title: "Optimizing Spaced Repetition Intervals for Long-Term Retention",
      url: "https://arxiv.org/abs/2206.03457",
      kind: "paper",
      authors: "Tabibian et al.",
      year: "2022",
      tags: ["Lặp lại ngắt quãng", "Học tập", "Thuật toán"],
      takeaway:
        "Cơ sở lựa chọn mốc ôn tập tăng dần theo độ thành thạo cho phần từ vựng và thẻ phỏng vấn.",
      createdAt: Math.max(0, refMs - 10 * DAY_MS),
      updatedAt: Math.max(0, refMs - 10 * DAY_MS),
    },
    {
      id: "demo-res-2",
      projectId,
      title: "Next.js App Router Architecture & Rendering Guide",
      url: "https://nextjs.org/docs/app",
      kind: "docs",
      authors: "Next.js Documentation",
      year: "2025",
      tags: ["Next.js", "Kiến trúc", "Giao diện"],
      takeaway:
        "Tham khảo cách tổ chức route theo nhóm chức năng và tối ưu tốc độ tải trang trên thiết bị di động.",
      createdAt: Math.max(0, refMs - 7 * DAY_MS),
      updatedAt: Math.max(0, refMs - 7 * DAY_MS),
    },
    {
      id: "demo-res-3",
      projectId,
      title: "Lucide Icons — Clean Stroke Icon System",
      url: "https://lucide.dev/icons",
      kind: "library",
      authors: "Lucide Contributors",
      year: "2025",
      tags: ["Biểu tượng", "React", "UI"],
      takeaway:
        "Dùng nét mảnh đồng nhất 1.65–1.75 để giữ tổng thể giao diện đơn sắc gọn gàng và dễ đọc.",
      createdAt: Math.max(0, refMs - 5 * DAY_MS),
      updatedAt: Math.max(0, refMs - 5 * DAY_MS),
    },
    {
      id: "demo-res-4",
      projectId,
      title: "Tailwind CSS Design Tokens & Monochrome Surfaces",
      url: "https://tailwindcss.com/docs/colors",
      kind: "design",
      authors: "Tailwind Labs",
      year: "2025",
      tags: ["Zinc", "Thiết kế", "Tương phản"],
      takeaway:
        "Chuẩn hóa bảng màu xám trung tính, phân cấp bề mặt rõ ràng mà không cần dùng hiệu ứng chuyển sắc.",
      createdAt: Math.max(0, refMs - 3 * DAY_MS),
      updatedAt: Math.max(0, refMs - 3 * DAY_MS),
    },
  ];

  return { projects, tasks, resources };
}

/**
 * Validates and normalizes an external HTTP/HTTPS URL (`<= 2048` chars).
 * Rejects unsafe schemes such as `javascript:`, `data:`, or `file:`.
 */
export function normalizeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_URL_LEN) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  if (!parsed.hostname) {
    return null;
  }

  const normalized = parsed.toString();
  return normalized.length <= MAX_URL_LEN ? normalized : null;
}

/**
 * Splits raw tag input into at most 8 unique, trimmed tags (`<= 32` chars each).
 */
export function parseResourceTags(raw: string): string[] {
  const parts = raw.split(/[,;\r\n]+/);
  const result: string[] = [];
  const seen = new Set<string>();

  for (const part of parts) {
    const cleaned = part.trim().replace(/^#+/, "").trim().slice(0, MAX_TAG_LEN).trim();
    if (!cleaned) {
      continue;
    }
    const key = cleaned.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(cleaned);
    if (result.length >= MAX_TAGS_COUNT) {
      break;
    }
  }

  return result;
}

function normalizeCitationTitle(rawTitle: string): string {
  const trimmed = rawTitle.trim().replace(/\.+$/, "");
  return trimmed || "Tài liệu chưa đặt tên";
}

/**
 * Formats project resources into IEEE or APA bibliography lines.
 */
export function formatCitations(
  resources: readonly ProjectResourceDoc[],
  style: "ieee" | "apa"
): string {
  if (resources.length === 0) {
    return "";
  }

  return resources
    .map((res, index) => {
      const authors = res.authors?.trim() ?? "";
      const year = res.year?.trim() ?? "";
      const title = normalizeCitationTitle(res.title);
      const url = res.url.trim();

      if (style === "ieee") {
        const prefix = `[${index + 1}]`;
        if (authors && year) {
          return `${prefix} ${authors} (${year}). "${title}." Available: ${url}`;
        }
        if (authors) {
          return `${prefix} ${authors}. "${title}." Available: ${url}`;
        }
        if (year) {
          return `${prefix} "${title}." (${year}). Available: ${url}`;
        }
        return `${prefix} "${title}." Available: ${url}`;
      }

      const apaYear = year || "n.d.";
      if (authors) {
        return `${authors} (${apaYear}). ${title}. ${url}`;
      }
      return `${title} (${apaYear}). ${url}`;
    })
    .join("\n");
}

/**
 * Counts project tasks that are not in the `"done"` column.
 */
export function countOpenProjectTasks(tasks: readonly ProjectTaskDoc[]): number {
  let count = 0;
  for (const task of tasks) {
    if (task.column !== "done") {
      count += 1;
    }
  }
  return count;
}
