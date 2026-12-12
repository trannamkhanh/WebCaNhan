import {
  deleteDoc,
  doc,
  getDoc,
  setDoc,
  writeBatch,
  type DocumentReference,
} from "firebase/firestore";
import { getFirestoreDb } from "@/lib/firebase/client";
import { parseGitHubRepoInput } from "@/lib/projects/github-types";
import {
  buildCalendarEventFromTask,
  makeProjectDeadlineEventId,
  normalizeHttpUrl,
} from "@/lib/projects/helpers";
import type {
  ProjectDoc,
  ProjectResourceDoc,
  ProjectResourceKind,
  ProjectTaskColumn,
  ProjectTaskDoc,
  ProjectTaskPriority,
} from "@/types/domain";

const MAX_BATCH_OPS = 400;
const MAX_DOC_ID_LEN = 128;

const VALID_TASK_COLUMNS = new Set<ProjectTaskColumn>([
  "idea",
  "in_progress",
  "review",
  "done",
]);

const VALID_TASK_PRIORITIES = new Set<ProjectTaskPriority>([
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

function sanitizeDocSegment(raw: string): string {
  return raw.replace(/\//g, "_").trim();
}

function assertNonEmptyUid(uid: string): string {
  const safeUid = uid.trim();
  if (!safeUid) {
    throw new Error("Phiên đăng nhập không hợp lệ.");
  }
  return safeUid;
}

function preserveCreatedAt(value: number | undefined, nowMs: number): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return value;
  }
  return nowMs;
}

function sanitizeOptionalDocId(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const cleaned = sanitizeDocSegment(raw).slice(0, MAX_DOC_ID_LEN).trim();
  return cleaned.length > 0 ? cleaned : null;
}

function sanitizeProjectForFirestore(
  project: ProjectDoc,
  nowMs: number
): ProjectDoc {
  const safeId = sanitizeDocSegment(project.id).slice(0, MAX_DOC_ID_LEN).trim();
  if (!safeId) {
    throw new Error("Mã dự án không hợp lệ.");
  }

  const safeName = project.name.trim().slice(0, 120);
  if (!safeName) {
    throw new Error("Tên dự án không được để trống.");
  }

  const description = (project.description ?? "").trim().slice(0, 1000);
  const rawCourseCode =
    typeof project.courseCode === "string" ? project.courseCode.trim() : "";
  const courseCode = rawCourseCode ? rawCourseCode.slice(0, 40) : null;

  const rawGithub =
    typeof project.githubRepo === "string" ? project.githubRepo.trim() : "";
  let githubRepo: string | null = null;
  if (rawGithub) {
    const parsedRepo = parseGitHubRepoInput(rawGithub);
    githubRepo = (parsedRepo ? parsedRepo.fullName : rawGithub).slice(0, 120);
  }

  const targetDate =
    typeof project.targetDate === "number" &&
    Number.isFinite(project.targetDate) &&
    project.targetDate >= 0
      ? Math.round(project.targetDate)
      : null;

  return {
    id: safeId,
    name: safeName,
    description,
    courseCode,
    githubRepo,
    targetDate,
    createdAt: preserveCreatedAt(project.createdAt, nowMs),
    updatedAt: nowMs,
  };
}

function sanitizeProjectTaskForFirestore(
  task: ProjectTaskDoc,
  nowMs: number
): ProjectTaskDoc {
  const safeId = sanitizeDocSegment(task.id).slice(0, MAX_DOC_ID_LEN).trim();
  if (!safeId) {
    throw new Error("Mã công việc không hợp lệ.");
  }

  const safeProjectId = sanitizeDocSegment(task.projectId)
    .slice(0, MAX_DOC_ID_LEN)
    .trim();
  if (!safeProjectId) {
    throw new Error("Mã dự án không hợp lệ.");
  }

  const safeTitle = task.title.trim().slice(0, 200);
  if (!safeTitle) {
    throw new Error("Tiêu đề công việc không được để trống.");
  }

  const description = (task.description ?? "").trim().slice(0, 2000);
  const column: ProjectTaskColumn = VALID_TASK_COLUMNS.has(task.column)
    ? task.column
    : "idea";
  const priority: ProjectTaskPriority = VALID_TASK_PRIORITIES.has(task.priority)
    ? task.priority
    : "medium";
  const rawStage = typeof task.stage === "string" ? task.stage.trim() : "";
  const stage = rawStage ? rawStage.slice(0, 40) : null;

  const dueAt =
    typeof task.dueAt === "number" &&
    Number.isFinite(task.dueAt) &&
    task.dueAt >= 0
      ? Math.round(task.dueAt)
      : null;

  const syncToCalendar = Boolean(task.syncToCalendar && dueAt !== null);
  const linkedEventId = syncToCalendar
    ? sanitizeOptionalDocId(task.linkedEventId)
    : null;

  const order =
    typeof task.order === "number" && Number.isFinite(task.order)
      ? Math.min(100_000, Math.max(0, Math.round(task.order)))
      : 0;

  return {
    id: safeId,
    projectId: safeProjectId,
    title: safeTitle,
    description,
    column,
    priority,
    stage,
    dueAt,
    syncToCalendar,
    linkedEventId,
    order,
    createdAt: preserveCreatedAt(task.createdAt, nowMs),
    updatedAt: nowMs,
  };
}

function sanitizeResourceTagsForFirestore(tags: readonly string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  if (!Array.isArray(tags)) {
    return result;
  }

  for (const rawTag of tags) {
    if (typeof rawTag !== "string") {
      continue;
    }
    const cleaned = rawTag
      .trim()
      .replace(/^#+/, "")
      .trim()
      .slice(0, 32)
      .trim();
    if (!cleaned) {
      continue;
    }
    const key = cleaned.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(cleaned);
    if (result.length >= 8) {
      break;
    }
  }

  return result;
}

function sanitizeProjectResourceForFirestore(
  resource: ProjectResourceDoc,
  nowMs: number
): ProjectResourceDoc {
  const safeId = sanitizeDocSegment(resource.id)
    .slice(0, MAX_DOC_ID_LEN)
    .trim();
  if (!safeId) {
    throw new Error("Mã tài liệu không hợp lệ.");
  }

  const safeProjectId = sanitizeDocSegment(resource.projectId)
    .slice(0, MAX_DOC_ID_LEN)
    .trim();
  if (!safeProjectId) {
    throw new Error("Mã dự án không hợp lệ.");
  }

  const safeTitle = resource.title.trim().slice(0, 240);
  if (!safeTitle) {
    throw new Error("Tiêu đề tài liệu không được để trống.");
  }

  const safeUrl = normalizeHttpUrl(resource.url ?? "");
  if (!safeUrl) {
    throw new Error(
      "Liên kết tài liệu phải là địa chỉ web http:// hoặc https:// hợp lệ."
    );
  }

  const kind: ProjectResourceKind = VALID_RESOURCE_KINDS.has(resource.kind)
    ? resource.kind
    : "other";
  const rawAuthors =
    typeof resource.authors === "string" ? resource.authors.trim() : "";
  const authors = rawAuthors ? rawAuthors.slice(0, 200) : null;
  const rawYear = typeof resource.year === "string" ? resource.year.trim() : "";
  const year = rawYear ? rawYear.slice(0, 10) : null;
  const tags = sanitizeResourceTagsForFirestore(resource.tags);
  const takeaway = (resource.takeaway ?? "").trim().slice(0, 1500);

  return {
    id: safeId,
    projectId: safeProjectId,
    title: safeTitle,
    url: safeUrl,
    kind,
    authors,
    year,
    tags,
    takeaway,
    createdAt: preserveCreatedAt(resource.createdAt, nowMs),
    updatedAt: nowMs,
  };
}

/**
 * Sanitizes and persists a `ProjectDoc` to `users/{uid}/projects/{project.id}`.
 */
export async function saveProjectDoc(
  uid: string,
  project: ProjectDoc
): Promise<ProjectDoc> {
  const safeUid = assertNonEmptyUid(uid);
  const nowMs = Date.now();
  const safe = sanitizeProjectForFirestore(project, nowMs);
  const db = getFirestoreDb();
  await setDoc(doc(db, "users", safeUid, "projects", safe.id), safe);
  return safe;
}

/**
 * Cascade-deletes a project together with its tasks, linked calendar events, and resources
 * in chunked batches of at most 400 operations.
 */
export async function deleteProjectCascadeBatch(
  uid: string,
  projectId: string,
  tasks: readonly ProjectTaskDoc[],
  resources: readonly ProjectResourceDoc[]
): Promise<void> {
  const safeUid = assertNonEmptyUid(uid);
  const safeProjectId = sanitizeOptionalDocId(projectId);
  if (!safeProjectId) {
    throw new Error("Mã dự án không hợp lệ.");
  }

  const db = getFirestoreDb();
  const deleteRefs: DocumentReference[] = [];
  const seenTaskIds = new Set<string>();
  const seenEventIds = new Set<string>();
  const seenResourceIds = new Set<string>();

  for (const task of tasks) {
    if (task.projectId !== projectId && task.projectId !== safeProjectId) {
      continue;
    }
    const taskId = sanitizeOptionalDocId(task.id);
    if (taskId && !seenTaskIds.has(taskId)) {
      seenTaskIds.add(taskId);
      deleteRefs.push(doc(db, "users", safeUid, "projectTasks", taskId));
    }

    const linkedEventId = sanitizeOptionalDocId(task.linkedEventId);
    if (linkedEventId && !seenEventIds.has(linkedEventId)) {
      seenEventIds.add(linkedEventId);
      deleteRefs.push(doc(db, "users", safeUid, "events", linkedEventId));
    }
  }

  for (const resource of resources) {
    if (
      resource.projectId !== projectId &&
      resource.projectId !== safeProjectId
    ) {
      continue;
    }
    const resourceId = sanitizeOptionalDocId(resource.id);
    if (resourceId && !seenResourceIds.has(resourceId)) {
      seenResourceIds.add(resourceId);
      deleteRefs.push(
        doc(db, "users", safeUid, "projectResources", resourceId)
      );
    }
  }

  // Delete project document last so partial chunk failures do not leave orphaned sub-items invisible.
  deleteRefs.push(doc(db, "users", safeUid, "projects", safeProjectId));

  for (let i = 0; i < deleteRefs.length; i += MAX_BATCH_OPS) {
    const chunk = deleteRefs.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const ref of chunk) {
      batch.delete(ref);
    }
    await batch.commit();
  }
}

/**
 * Atomically persists a `ProjectTaskDoc` and creates/updates or deletes its linked all-day
 * calendar deadline event while preserving immutable `createdAt`.
 */
export async function saveProjectTaskWithCalendar(
  uid: string,
  projectName: string,
  task: ProjectTaskDoc,
  prevLinkedEventId: string | null
): Promise<ProjectTaskDoc> {
  const safeUid = assertNonEmptyUid(uid);
  const nowMs = Date.now();
  const safeTask = sanitizeProjectTaskForFirestore(task, nowMs);
  const db = getFirestoreDb();

  const cleanPrevEventId = sanitizeOptionalDocId(prevLinkedEventId);
  const cleanTaskEventId = sanitizeOptionalDocId(task.linkedEventId);

  if (safeTask.syncToCalendar && safeTask.dueAt !== null) {
    const eventId =
      cleanPrevEventId ||
      cleanTaskEventId ||
      makeProjectDeadlineEventId(safeTask.id);
    safeTask.linkedEventId = eventId;

    const eventRef = doc(db, "users", safeUid, "events", eventId);
    let existingCreatedAt: number | null = null;
    try {
      const existingSnap = await getDoc(eventRef);
      if (existingSnap.exists()) {
        const data = existingSnap.data() as Record<string, unknown> | undefined;
        if (
          data &&
          typeof data.createdAt === "number" &&
          Number.isFinite(data.createdAt) &&
          data.createdAt >= 0
        ) {
          existingCreatedAt = data.createdAt;
        }
      }
    } catch {
      existingCreatedAt = null;
    }

    const calendarEvent = buildCalendarEventFromTask(
      projectName,
      safeTask,
      existingCreatedAt,
      nowMs
    );

    const batch = writeBatch(db);
    batch.set(doc(db, "users", safeUid, "projectTasks", safeTask.id), safeTask);
    batch.set(eventRef, calendarEvent);
    await batch.commit();

    return safeTask;
  }

  safeTask.linkedEventId = null;
  const idsToDelete = new Set<string>();
  if (cleanPrevEventId) {
    idsToDelete.add(cleanPrevEventId);
  }
  if (cleanTaskEventId) {
    idsToDelete.add(cleanTaskEventId);
  }

  const batch = writeBatch(db);
  batch.set(doc(db, "users", safeUid, "projectTasks", safeTask.id), safeTask);
  for (const eventIdToDelete of idsToDelete) {
    batch.delete(doc(db, "users", safeUid, "events", eventIdToDelete));
  }
  await batch.commit();

  return safeTask;
}

/**
 * Atomically deletes a project task and its linked calendar event (if any) in one batch.
 */
export async function deleteProjectTaskWithCalendar(
  uid: string,
  taskId: string,
  linkedEventId: string | null
): Promise<void> {
  const safeUid = assertNonEmptyUid(uid);
  const safeTaskId = sanitizeOptionalDocId(taskId);
  if (!safeTaskId) {
    throw new Error("Mã công việc không hợp lệ.");
  }

  const db = getFirestoreDb();
  const batch = writeBatch(db);
  batch.delete(doc(db, "users", safeUid, "projectTasks", safeTaskId));

  const safeEventId = sanitizeOptionalDocId(linkedEventId);
  if (safeEventId) {
    batch.delete(doc(db, "users", safeUid, "events", safeEventId));
  }

  await batch.commit();
}

/**
 * Persists a list of starter/template project tasks in chunked batches of at most 400 operations.
 */
export async function seedProjectTasksBatch(
  uid: string,
  tasks: readonly ProjectTaskDoc[]
): Promise<void> {
  const safeUid = assertNonEmptyUid(uid);
  if (tasks.length === 0) {
    return;
  }

  const db = getFirestoreDb();
  const nowMs = Date.now();
  const sanitized = tasks.map((task) =>
    sanitizeProjectTaskForFirestore(task, nowMs)
  );

  for (let i = 0; i < sanitized.length; i += MAX_BATCH_OPS) {
    const chunk = sanitized.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const safeTask of chunk) {
      batch.set(
        doc(db, "users", safeUid, "projectTasks", safeTask.id),
        safeTask
      );
    }
    await batch.commit();
  }
}

/**
 * Validates, sanitizes, and saves a `ProjectResourceDoc` to `users/{uid}/projectResources/{resource.id}`.
 */
export async function saveProjectResourceDoc(
  uid: string,
  resource: ProjectResourceDoc
): Promise<ProjectResourceDoc> {
  const safeUid = assertNonEmptyUid(uid);
  const nowMs = Date.now();
  const safe = sanitizeProjectResourceForFirestore(resource, nowMs);
  const db = getFirestoreDb();
  await setDoc(doc(db, "users", safeUid, "projectResources", safe.id), safe);
  return safe;
}

/**
 * Deletes a `ProjectResourceDoc` by ID from `users/{uid}/projectResources/{resourceId}`.
 */
export async function deleteProjectResourceDoc(
  uid: string,
  resourceId: string
): Promise<void> {
  const safeUid = assertNonEmptyUid(uid);
  const safeResourceId = sanitizeOptionalDocId(resourceId);
  if (!safeResourceId) {
    throw new Error("Mã tài liệu không hợp lệ.");
  }

  const db = getFirestoreDb();
  await deleteDoc(doc(db, "users", safeUid, "projectResources", safeResourceId));
}
