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
  ArrowUpRight,
  BookOpen,
  CalendarClock,
  Check,
  CloudSun,
  FolderKanban,
  Gauge,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  ListChecks,
  Loader2,
  MessageSquareText,
  Pencil,
  RefreshCw,
  RotateCcw,
  Timer,
  X,
} from "lucide-react";
import { collection, onSnapshot } from "firebase/firestore";
import { useOptionalAuth } from "@/components/auth/auth-provider";
import { STARTER_INTERVIEW_CARDS } from "@/data/interview-cards";
import { TOEIC_STARTER_VOCAB } from "@/data/toeic-vocab";
import { getFirestoreDb, isFirebaseConfigured } from "@/lib/firebase/client";
import { mergeInterviewCards, normalizeInterviewCardDoc } from "@/lib/interview/srs";
import { toggleChecklistLine } from "@/lib/notes/checklist";
import { saveNoteWithCalendarBatch } from "@/lib/notes/sync";
import {
  createDemoGitHubSnapshot,
  parseGitHubRepoInput,
  type GitHubRepoSnapshot,
} from "@/lib/projects/github-types";
import {
  PROJECT_COLUMNS,
  countOpenProjectTasks,
  createDemoProjectsSeed,
} from "@/lib/projects/helpers";
import { saveProjectDoc } from "@/lib/projects/sync";
import {
  computeDiagnosticSkillPercentages,
  computeProjectCountdown,
  countDueInterviewCards,
  countTodayPomodoroSessions,
  extractTodayChecklistNote,
  formatTodayDateHeaderVi,
  selectUpcomingEvents,
} from "@/lib/today/summary";
import { isFullBandTestSource } from "@/lib/toeic/analytics";
import {
  countDueToday,
  resolveNearestVocabTier,
  selectStudyQueue,
} from "@/lib/toeic/srs";
import {
  DEFAULT_CITIES,
  fetchWeatherForecast,
  type WeatherForecast,
} from "@/lib/weather/open-meteo";
import type {
  CalendarEventDoc,
  DiagnosticRecord,
  DiagnosticSkill,
  DiagnosticSkillScore,
  DiagnosticTestSource,
  EventRecurrence,
  InterviewCardDoc,
  NavViewId,
  NoteDoc,
  PomodoroCategory,
  PomodoroSessionDoc,
  ProjectDoc,
  ProjectTaskColumn,
  ProjectTaskDoc,
  ProjectTaskPriority,
  ReminderMinutes,
  VocabProgress,
  VocabTier,
  VocabWord,
} from "@/types/domain";

export interface TodayDashboardViewProps {
  onNavigate: (view: NavViewId) => void;
  onSelectNote?: (noteId: string) => void;
  onOpenProjectSubTab?: (
    subTab: "kanban" | "resources" | "github",
    projectId?: string | null
  ) => void;
  onOpenWebcamInterview?: () => void;
  onTogglePomodoro?: () => void;
  onTodayEventCountChange?: (count: number) => void;
  onOpenTaskCountChange?: (count: number) => void;
  onVocabDueCountChange?: (count: number) => void;
  onLatestToeicScoreChange?: (score: number | null) => void;
  onWeatherTempLabelChange?: (label: string | null) => void;
}

const WEEKDAY_HEADER_LABELS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"] as const;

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

const COLUMN_LABEL_MAP: Record<ProjectTaskColumn, string> = Object.fromEntries(
  PROJECT_COLUMNS.map((c) => [c.id, c.shortLabel])
) as Record<ProjectTaskColumn, string>;

const BANNED_UI_TERMS =
  /\b(firestore|firebase|api|sdk|vercel|render|json|zod|authorization|bearer|token|unauthorized|forbidden|missing|invalid|expired|permission-denied|unavailable|network|offline|error|exception|failed|fetch|insufficient|permissions?|quota|aborted|deadline-exceeded|setdoc|writebatch)\b/i;

const DEMO_WEATHER = {
  city: "Đà Nẵng",
  tempC: 28,
  conditionVi: "Nắng nhẹ",
  tempMinC: 23,
  humidity: 68,
} as const;

function getFriendlyError(err: unknown, fallback: string): string {
  if (err instanceof Error) {
    if (err.name === "FirebaseError" || "code" in err) {
      return fallback;
    }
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
    return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
  }
  if (status === 404 || code === "REPO_NOT_FOUND") {
    return "Không tìm thấy kho mã nguồn hoặc kho chưa được cấp quyền truy cập.";
  }
  if (status === 429 || code === "RATE_LIMITED") {
    return "GitHub đang tạm giới hạn lượt truy vấn. Vui lòng thử lại sau.";
  }
  if (status === 403 || code === "REPO_FORBIDDEN" || code === "FORBIDDEN") {
    return "Chưa có quyền truy cập kho mã nguồn GitHub này.";
  }
  if (status === 504 || code === "UPSTREAM_TIMEOUT") {
    return "Kết nối tới GitHub quá thời gian phản hồi.";
  }
  if (rawMessage && !BANNED_UI_TERMS.test(rawMessage)) {
    return rawMessage;
  }
  return "Không thể tải thông tin GitHub lúc này.";
}

function isValidVocabTier(value: unknown): value is VocabTier {
  return value === 450 || value === 600 || value === 750 || value === 900;
}

function normalizeTestSource(raw: unknown): DiagnosticTestSource {
  if (
    raw === "baseline" ||
    raw === "generated" ||
    raw === "weakness" ||
    raw === "mock_mini" ||
    raw === "mock_half"
  ) {
    return raw;
  }
  return "baseline";
}

function normalizeNoteSnapshot(
  id: string,
  raw: Record<string, unknown>
): NoteDoc {
  return {
    id,
    title: typeof raw.title === "string" ? raw.title : "",
    content: typeof raw.content === "string" ? raw.content : "",
    tags: Array.isArray(raw.tags)
      ? raw.tags.filter((t): t is string => typeof t === "string")
      : [],
    pinned: Boolean(raw.pinned),
    ignoredLineKeys: Array.isArray(raw.ignoredLineKeys)
      ? raw.ignoredLineKeys.filter((k): k is string => typeof k === "string")
      : [],
    createdAt: typeof raw.createdAt === "number" ? raw.createdAt : 0,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : 0,
  };
}

function normalizeRecurrenceSnapshot(raw: unknown): EventRecurrence | null {
  if (!isPlainObject(raw)) {
    return null;
  }
  const freq = raw.freq;
  if (
    freq !== "daily" &&
    freq !== "weekly" &&
    freq !== "weekdays" &&
    freq !== "monthly"
  ) {
    return null;
  }
  const rawInterval = typeof raw.interval === "number" ? raw.interval : 1;
  const interval = Number.isFinite(rawInterval)
    ? Math.min(12, Math.max(1, Math.round(rawInterval)))
    : 1;
  const rec: EventRecurrence = { freq, interval };

  if (Array.isArray(raw.byWeekday)) {
    const days = Array.from(
      new Set(
        raw.byWeekday.filter(
          (d): d is number =>
            typeof d === "number" && Number.isInteger(d) && d >= 0 && d <= 6
        )
      )
    ).sort((a, b) => a - b);
    if (days.length > 0) {
      rec.byWeekday = days;
    }
  }

  if (
    typeof raw.byMonthDay === "number" &&
    Number.isInteger(raw.byMonthDay) &&
    raw.byMonthDay >= 1 &&
    raw.byMonthDay <= 31
  ) {
    rec.byMonthDay = raw.byMonthDay;
  }

  if (
    typeof raw.until === "number" &&
    Number.isFinite(raw.until) &&
    raw.until >= 0
  ) {
    rec.until = raw.until;
  }

  return rec;
}

function normalizeEventSnapshot(
  id: string,
  raw: Record<string, unknown>
): CalendarEventDoc {
  const reminder = raw.reminderMinutes;
  const validReminder: ReminderMinutes =
    reminder === 0 ||
    reminder === 5 ||
    reminder === 10 ||
    reminder === 15 ||
    reminder === 30
      ? reminder
      : null;

  return {
    id,
    title: typeof raw.title === "string" ? raw.title : "Sự kiện",
    description: typeof raw.description === "string" ? raw.description : "",
    startAt: typeof raw.startAt === "number" ? raw.startAt : 0,
    endAt: typeof raw.endAt === "number" ? raw.endAt : null,
    allDay: Boolean(raw.allDay),
    color: typeof raw.color === "string" ? raw.color : "#18181b",
    reminderMinutes: validReminder,
    sourceNoteId:
      typeof raw.sourceNoteId === "string" ? raw.sourceNoteId : null,
    sourceLineKey:
      typeof raw.sourceLineKey === "string" ? raw.sourceLineKey : null,
    autoDetected: Boolean(raw.autoDetected),
    recurrence: normalizeRecurrenceSnapshot(raw.recurrence),
    completed: Boolean(raw.completed),
    createdAt: typeof raw.createdAt === "number" ? raw.createdAt : 0,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : 0,
  };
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
  const column = VALID_TASK_COLUMNS.has(raw.column as ProjectTaskColumn)
    ? (raw.column as ProjectTaskColumn)
    : "idea";
  const priority = VALID_TASK_PRIORITIES.has(
    raw.priority as ProjectTaskPriority
  )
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

function normalizeVocabProgressSnapshot(
  docId: string,
  raw: Record<string, unknown>
): VocabProgress | null {
  const wordId =
    typeof raw.wordId === "string" && raw.wordId.trim() ? raw.wordId : docId;
  if (!wordId) return null;

  return {
    wordId,
    tier: isValidVocabTier(raw.tier) ? raw.tier : 600,
    status:
      raw.status === "new" ||
      raw.status === "learning" ||
      raw.status === "mastered"
        ? raw.status
        : "learning",
    correctCount:
      typeof raw.correctCount === "number" && Number.isFinite(raw.correctCount)
        ? Math.max(0, Math.floor(raw.correctCount))
        : 0,
    wrongCount:
      typeof raw.wrongCount === "number" && Number.isFinite(raw.wrongCount)
        ? Math.max(0, Math.floor(raw.wrongCount))
        : 0,
    nextReviewAt:
      typeof raw.nextReviewAt === "number" && Number.isFinite(raw.nextReviewAt)
        ? Math.max(0, raw.nextReviewAt)
        : 0,
    lastReviewedAt:
      typeof raw.lastReviewedAt === "number" &&
      Number.isFinite(raw.lastReviewedAt)
        ? Math.max(0, raw.lastReviewedAt)
        : 0,
  };
}

function normalizeCustomVocabSnapshot(
  docId: string,
  raw: Record<string, unknown>
): VocabWord | null {
  const word = typeof raw.word === "string" ? raw.word.trim() : "";
  const meaningVi =
    typeof raw.meaningVi === "string" ? raw.meaningVi.trim() : "";
  if (!word || !meaningVi) return null;

  return {
    id: docId,
    word,
    ipa: typeof raw.ipa === "string" ? raw.ipa.trim() : "",
    pos: typeof raw.pos === "string" ? raw.pos.trim() : "",
    meaningVi,
    exampleEn: typeof raw.exampleEn === "string" ? raw.exampleEn.trim() : "",
    exampleVi: typeof raw.exampleVi === "string" ? raw.exampleVi.trim() : "",
    tier: isValidVocabTier(raw.tier) ? raw.tier : 600,
    topic:
      typeof raw.topic === "string" && raw.topic.trim()
        ? raw.topic.trim()
        : "Cá nhân",
    isCustom: true,
  };
}

function normalizeSkillBucket(raw: unknown): DiagnosticSkillScore {
  if (!isPlainObject(raw)) {
    return { correct: 0, total: 0 };
  }
  const total =
    typeof raw.total === "number" && Number.isFinite(raw.total)
      ? Math.max(0, Math.min(200, Math.floor(raw.total)))
      : 0;
  const correct =
    typeof raw.correct === "number" && Number.isFinite(raw.correct)
      ? Math.max(0, Math.min(total, Math.floor(raw.correct)))
      : 0;
  return { correct, total };
}

function normalizeDiagnosticSnapshot(
  docId: string,
  raw: Record<string, unknown>
): DiagnosticRecord | null {
  const targetScore =
    typeof raw.targetScore === "number" && Number.isFinite(raw.targetScore)
      ? Math.max(450, Math.min(990, Math.round(raw.targetScore)))
      : 750;
  const testSource = normalizeTestSource(raw.testSource);
  const estimatedScore =
    typeof raw.estimatedScore === "number" &&
    Number.isFinite(raw.estimatedScore)
      ? Math.max(0, Math.min(990, Math.round(raw.estimatedScore)))
      : 0;
  const rawSkills = isPlainObject(raw.skillScores) ? raw.skillScores : {};
  const skillScores: Record<DiagnosticSkill, DiagnosticSkillScore> = {
    listening: normalizeSkillBucket(rawSkills.listening),
    grammar: normalizeSkillBucket(rawSkills.grammar),
    vocabulary: normalizeSkillBucket(rawSkills.vocabulary),
    reading: normalizeSkillBucket(rawSkills.reading),
  };
  const createdAt =
    typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt)
      ? Math.max(0, raw.createdAt)
      : 0;

  return {
    id: docId,
    targetScore,
    testSource,
    estimatedScore,
    skillScores,
    totalCorrect:
      typeof raw.totalCorrect === "number" && Number.isFinite(raw.totalCorrect)
        ? Math.max(0, Math.floor(raw.totalCorrect))
        : 0,
    totalQuestions:
      typeof raw.totalQuestions === "number" &&
      Number.isFinite(raw.totalQuestions)
        ? Math.max(1, Math.floor(raw.totalQuestions))
        : 1,
    missedItems: [],
    aiReport: null,
    aiStatus: "failed",
    createdAt,
  };
}

function normalizePomodoroSnapshot(
  docId: string,
  raw: Record<string, unknown>
): PomodoroSessionDoc | null {
  const dayKey = typeof raw.dayKey === "string" ? raw.dayKey.trim() : "";
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(dayKey)) {
    return null;
  }
  const category: PomodoroCategory =
    raw.category === "toeic" ? "toeic" : "work";
  const durationMinutes =
    typeof raw.durationMinutes === "number" &&
    Number.isFinite(raw.durationMinutes)
      ? Math.min(180, Math.max(1, Math.round(raw.durationMinutes)))
      : 25;
  const completedAt =
    typeof raw.completedAt === "number" && Number.isFinite(raw.completedAt)
      ? Math.max(0, Math.round(raw.completedAt))
      : 0;

  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id : docId,
    category,
    label: typeof raw.label === "string" ? raw.label.slice(0, 100) : "",
    durationMinutes,
    completedAt,
    dayKey,
  };
}

function toLocalDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function createDemoChecklistNote(nowMs: number): NoteDoc {
  return {
    id: "demo-note-work",
    title: "Lịch làm việc hôm nay",
    content: [
      "- [ ] Chốt đề cương chi tiết đồ án",
      "- [ ] Ôn 15 từ TOEIC mốc 750",
      "- [x] Hoàn thiện nhánh tính năng mới",
    ].join("\n"),
    tags: ["hôm nay", "công việc"],
    pinned: true,
    ignoredLineKeys: [],
    createdAt: nowMs - 3_600_000,
    updatedAt: nowMs - 600_000,
  };
}

function createDemoEventsSeed(now: Date): CalendarEventDoc[] {
  const nowMs = now.getTime();
  const event1Start = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    14,
    30,
    0,
    0
  ).getTime();
  const event2Start = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    18,
    0,
    0,
    0
  ).getTime();

  return [
    {
      id: "demo-today-ev-1",
      title: "Nộp đề cương đồ án",
      description: "Gửi bản chốt cho giảng viên hướng dẫn",
      startAt: event1Start,
      endAt: null,
      allDay: false,
      color: "#18181b",
      reminderMinutes: 15,
      sourceNoteId: null,
      sourceLineKey: null,
      autoDetected: false,
      recurrence: null,
      completed: false,
      createdAt: nowMs - 7_200_000,
      updatedAt: nowMs - 7_200_000,
    },
    {
      id: "demo-today-ev-2",
      title: "Họp nhóm chốt kiến trúc",
      description: "Rà soát luồng dữ liệu và giao diện",
      startAt: event2Start,
      endAt: null,
      allDay: false,
      color: "#18181b",
      reminderMinutes: 10,
      sourceNoteId: null,
      sourceLineKey: null,
      autoDetected: false,
      recurrence: null,
      completed: false,
      createdAt: nowMs - 3_600_000,
      updatedAt: nowMs - 3_600_000,
    },
  ];
}

function createDemoDiagnosticSeed(nowMs: number): DiagnosticRecord {
  return {
    id: "demo-diag-latest",
    targetScore: 750,
    testSource: "mock_mini",
    estimatedScore: 745,
    skillScores: {
      listening: { correct: 16, total: 20 },
      vocabulary: { correct: 15, total: 20 },
      grammar: { correct: 14, total: 20 },
      reading: { correct: 15, total: 20 },
    },
    totalCorrect: 60,
    totalQuestions: 80,
    missedItems: [],
    aiReport: null,
    aiStatus: "failed",
    createdAt: nowMs - 86_400_000,
  };
}

function createDemoPomodoroSeed(now: Date): PomodoroSessionDoc[] {
  const dayKey = toLocalDayKey(now);
  const baseMs = now.getTime();
  return [
    {
      id: "demo-pomo-1",
      category: "work",
      label: "Đồ án cá nhân",
      durationMinutes: 25,
      completedAt: baseMs - 5_400_000,
      dayKey,
    },
    {
      id: "demo-pomo-2",
      category: "toeic",
      label: "Từ vựng 750",
      durationMinutes: 25,
      completedAt: baseMs - 1_800_000,
      dayKey,
    },
  ];
}

function formatOccurrenceTimeVi(startAtMs: number, allDay: boolean): string {
  if (allDay) {
    return "Cả ngày";
  }
  const d = new Date(startAtMs);
  return `${String(d.getHours()).padStart(2, "0")}:${String(
    d.getMinutes()
  ).padStart(2, "0")}`;
}

function formatCountdownBadge(daysLeft: number | null): string {
  if (daysLeft === null) return "Chưa đặt hạn";
  if (daysLeft > 0) return `Còn ${daysLeft} ngày`;
  if (daysLeft === 0) return "Hôm nay";
  return `Quá hạn ${Math.abs(daysLeft)} ngày`;
}

function makeDashboardProjectId(): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `proj-${Date.now()}-${rand}`;
}

function toProjectDateInputValue(ms: number | null | undefined): string {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) {
    return "";
  }
  const d = new Date(ms);
  const yyyy = String(d.getFullYear()).padStart(4, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function parseProjectDateInputValue(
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

/**
 * Tactile flat-color Bento "Hôm nay" landing dashboard aggregating Notes, Projects,
 * GitHub, TOEIC, Weather, Pomodoro, Calendar, and Defense/Interview SRS in Demo & Live modes.
 */
export function TodayDashboardView({
  onNavigate,
  onSelectNote,
  onOpenProjectSubTab,
  onOpenWebcamInterview,
  onTogglePomodoro,
  onTodayEventCountChange,
  onOpenTaskCountChange,
  onVocabDueCountChange,
  onLatestToeicScoreChange,
  onWeatherTempLabelChange,
}: TodayDashboardViewProps) {
  const auth = useOptionalAuth();
  const isLiveMode = Boolean(
    auth && !auth.isDemoMode && auth.user?.uid && isFirebaseConfigured()
  );
  const liveUid = isLiveMode ? (auth?.user?.uid ?? null) : null;

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const nowDate = useMemo(() => new Date(nowMs), [nowMs]);
  const todayKey = useMemo(() => toLocalDayKey(nowDate), [nowDate]);

  // Demo Mode local state
  const [demoNote, setDemoNote] = useState<NoteDoc>(() =>
    createDemoChecklistNote(nowMs)
  );
  const demoSeed = useMemo(() => {
    const [y, m, d] = todayKey.split("-").map(Number);
    const anchor = new Date(y, (m || 1) - 1, d || 1, 10, 0, 0, 0);
    const anchorMs = anchor.getTime();
    return {
      events: createDemoEventsSeed(anchor),
      projectsData: createDemoProjectsSeed(anchor),
      github: createDemoGitHubSnapshot("trannamkhanh/WebCaNhan"),
      diagnostic: createDemoDiagnosticSeed(anchorMs),
      pomodoros: createDemoPomodoroSeed(anchor),
    };
  }, [todayKey]);

  // Live Mode Firestore collections state
  const [liveNotes, setLiveNotes] = useState<NoteDoc[]>([]);
  const [liveEvents, setLiveEvents] = useState<CalendarEventDoc[]>([]);
  const [liveProjects, setLiveProjects] = useState<{
    uid: string | null;
    items: ProjectDoc[];
  }>({ uid: null, items: [] });
  const [liveTasks, setLiveTasks] = useState<ProjectTaskDoc[]>([]);
  const [liveVocabProgress, setLiveVocabProgress] = useState<
    Record<string, VocabProgress>
  >({});
  const [liveCustomVocab, setLiveCustomVocab] = useState<VocabWord[]>([]);
  const [liveDiagnostics, setLiveDiagnostics] = useState<DiagnosticRecord[]>(
    []
  );
  const [livePomodoros, setLivePomodoros] = useState<PomodoroSessionDoc[]>([]);
  const [liveInterviewCards, setLiveInterviewCards] = useState<
    InterviewCardDoc[]
  >([]);

  // Optimistic checklist override in Live Mode
  const [optimisticNote, setOptimisticNote] = useState<NoteDoc | null>(null);
  const [checklistError, setChecklistError] = useState<string | null>(null);

  // Isolated collection errors
  const [collectionErrors, setCollectionErrors] = useState<
    Record<string, string>
  >({});

  // Live Weather state
  const [liveForecast, setLiveForecast] = useState<WeatherForecast | null>(
    null
  );
  const [weatherLoading, setWeatherLoading] = useState<boolean>(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  // Live GitHub state
  const [liveGithub, setLiveGithub] = useState<GitHubRepoSnapshot | null>(null);
  const [githubLoading, setGithubLoading] = useState<boolean>(false);
  const [githubError, setGithubError] = useState<string | null>(null);
  const [githubRefreshTick, setGithubRefreshTick] = useState(0);

  // Flashcard state inside TOEIC Vocab tile
  const [vocabCardIndex, setVocabCardIndex] = useState(0);
  const [vocabFlipped, setVocabFlipped] = useState(false);

  // Inline quick editor for "Đồ án cá nhân" tile
  const [demoProjectOverride, setDemoProjectOverride] = useState<{
    name: string;
    targetDate: number | null;
  } | null>(null);
  const [editingProjectMeta, setEditingProjectMeta] = useState(false);
  const [projectNameDraft, setProjectNameDraft] = useState("");
  const [projectDateDraft, setProjectDateDraft] = useState("");
  const [projectMetaError, setProjectMetaError] = useState<string | null>(null);
  const [savingProjectMeta, setSavingProjectMeta] = useState(false);

  const mountedRef = useRef(true);
  const savingChecklistRef = useRef(false);
  const weatherAbortRef = useRef<AbortController | null>(null);
  const githubAbortRef = useRef<AbortController | null>(null);
  const getIdTokenRef = useRef(auth?.getIdToken);
  getIdTokenRef.current = auth?.getIdToken;

  const onTodayEventCountRef = useRef(onTodayEventCountChange);
  const onOpenTaskCountRef = useRef(onOpenTaskCountChange);
  const onVocabDueCountRef = useRef(onVocabDueCountChange);
  const onLatestToeicScoreRef = useRef(onLatestToeicScoreChange);
  const onWeatherTempLabelRef = useRef(onWeatherTempLabelChange);

  onTodayEventCountRef.current = onTodayEventCountChange;
  onOpenTaskCountRef.current = onOpenTaskCountChange;
  onVocabDueCountRef.current = onVocabDueCountChange;
  onLatestToeicScoreRef.current = onLatestToeicScoreChange;
  onWeatherTempLabelRef.current = onWeatherTempLabelChange;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      weatherAbortRef.current?.abort();
      weatherAbortRef.current = null;
      githubAbortRef.current?.abort();
      githubAbortRef.current = null;
    };
  }, []);

  // Midnight day rollover refresh
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Simple single-collection Firestore listeners in Live Mode (zero composite indexes)
  useEffect(() => {
    setOptimisticNote(null);
    setChecklistError(null);
    setCollectionErrors({});

    if (!isLiveMode || !liveUid) {
      setLiveNotes([]);
      setLiveEvents([]);
      setLiveProjects({ uid: null, items: [] });
      setLiveTasks([]);
      setLiveVocabProgress({});
      setLiveCustomVocab([]);
      setLiveDiagnostics([]);
      setLivePomodoros([]);
      setLiveInterviewCards([]);
      return;
    }

    const db = getFirestoreDb();

    const recordColError = (key: string) => () => {
      if (!mountedRef.current) return;
      setCollectionErrors((prev) => ({
        ...prev,
        [key]: "Không thể đồng bộ một phần dữ liệu lúc này.",
      }));
    };

    const clearColError = (key: string) => {
      setCollectionErrors((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    };

    const unsubNotes = onSnapshot(
      collection(db, "users", liveUid, "notes"),
      (snap) => {
        if (!mountedRef.current) return;
        const parsed = snap.docs
          .map((d) =>
            normalizeNoteSnapshot(d.id, d.data() as Record<string, unknown>)
          )
          .sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            return b.updatedAt - a.updatedAt;
          });
        setLiveNotes(parsed);
        if (!savingChecklistRef.current) {
          setOptimisticNote(null);
        }
        clearColError("notes");
      },
      recordColError("notes")
    );

    const unsubEvents = onSnapshot(
      collection(db, "users", liveUid, "events"),
      (snap) => {
        if (!mountedRef.current) return;
        const parsed = snap.docs
          .map((d) =>
            normalizeEventSnapshot(d.id, d.data() as Record<string, unknown>)
          )
          .sort((a, b) => a.startAt - b.startAt);
        setLiveEvents(parsed);
        clearColError("events");
      },
      recordColError("events")
    );

    const unsubProjects = onSnapshot(
      collection(db, "users", liveUid, "projects"),
      (snap) => {
        if (!mountedRef.current) return;
        const parsed = snap.docs
          .map((d) =>
            normalizeProjectSnapshot(d.id, d.data() as Record<string, unknown>)
          )
          .sort((a, b) =>
            a.createdAt !== b.createdAt
              ? a.createdAt - b.createdAt
              : a.id.localeCompare(b.id)
          );
        setLiveProjects({ uid: liveUid, items: parsed });
        clearColError("projects");
      },
      recordColError("projects")
    );

    const unsubTasks = onSnapshot(
      collection(db, "users", liveUid, "projectTasks"),
      (snap) => {
        if (!mountedRef.current) return;
        const parsed: ProjectTaskDoc[] = [];
        for (const d of snap.docs) {
          const t = normalizeTaskSnapshot(
            d.id,
            d.data() as Record<string, unknown>
          );
          if (t) parsed.push(t);
        }
        parsed.sort((a, b) =>
          a.order !== b.order
            ? a.order - b.order
            : a.createdAt !== b.createdAt
              ? a.createdAt - b.createdAt
              : a.id.localeCompare(b.id)
        );
        setLiveTasks(parsed);
        clearColError("projectTasks");
      },
      recordColError("projectTasks")
    );

    const unsubVocabProg = onSnapshot(
      collection(db, "users", liveUid, "vocabProgress"),
      (snap) => {
        if (!mountedRef.current) return;
        const nextMap: Record<string, VocabProgress> = {};
        for (const d of snap.docs) {
          const item = normalizeVocabProgressSnapshot(
            d.id,
            d.data() as Record<string, unknown>
          );
          if (item) {
            nextMap[item.wordId] = item;
          }
        }
        setLiveVocabProgress(nextMap);
        clearColError("vocabProgress");
      },
      recordColError("vocabProgress")
    );

    const unsubCustomVocab = onSnapshot(
      collection(db, "users", liveUid, "customVocab"),
      (snap) => {
        if (!mountedRef.current) return;
        const parsed: VocabWord[] = [];
        for (const d of snap.docs) {
          const item = normalizeCustomVocabSnapshot(
            d.id,
            d.data() as Record<string, unknown>
          );
          if (item) parsed.push(item);
        }
        setLiveCustomVocab(parsed);
        clearColError("customVocab");
      },
      recordColError("customVocab")
    );

    const unsubDiagnostics = onSnapshot(
      collection(db, "users", liveUid, "toeicDiagnostics"),
      (snap) => {
        if (!mountedRef.current) return;
        const parsed: DiagnosticRecord[] = [];
        for (const d of snap.docs) {
          const item = normalizeDiagnosticSnapshot(
            d.id,
            d.data() as Record<string, unknown>
          );
          if (item) parsed.push(item);
        }
        parsed.sort((a, b) => b.createdAt - a.createdAt);
        setLiveDiagnostics(parsed);
        clearColError("toeicDiagnostics");
      },
      recordColError("toeicDiagnostics")
    );

    const unsubPomodoros = onSnapshot(
      collection(db, "users", liveUid, "pomodoroSessions"),
      (snap) => {
        if (!mountedRef.current) return;
        const parsed: PomodoroSessionDoc[] = [];
        for (const d of snap.docs) {
          const item = normalizePomodoroSnapshot(
            d.id,
            d.data() as Record<string, unknown>
          );
          if (item) parsed.push(item);
        }
        setLivePomodoros(parsed);
        clearColError("pomodoroSessions");
      },
      recordColError("pomodoroSessions")
    );

    const unsubInterview = onSnapshot(
      collection(db, "users", liveUid, "interviewCards"),
      (snap) => {
        if (!mountedRef.current) return;
        const parsed: InterviewCardDoc[] = [];
        for (const d of snap.docs) {
          const item = normalizeInterviewCardDoc(
            d.id,
            d.data() as Record<string, unknown>
          );
          if (item) parsed.push(item);
        }
        setLiveInterviewCards(parsed);
        clearColError("interviewCards");
      },
      recordColError("interviewCards")
    );

    return () => {
      unsubNotes();
      unsubEvents();
      unsubProjects();
      unsubTasks();
      unsubVocabProg();
      unsubCustomVocab();
      unsubDiagnostics();
      unsubPomodoros();
      unsubInterview();
    };
  }, [isLiveMode, liveUid]);

  // Active weather city in Live Mode
  const liveWeatherCity = useMemo(() => {
    const p = auth?.profile;
    if (
      p?.weatherCity?.trim() &&
      typeof p.weatherLat === "number" &&
      Number.isFinite(p.weatherLat) &&
      typeof p.weatherLon === "number" &&
      Number.isFinite(p.weatherLon)
    ) {
      return {
        name: p.weatherCity.trim(),
        lat: p.weatherLat,
        lon: p.weatherLon,
      };
    }
    return {
      name: DEFAULT_CITIES[0].name,
      lat: DEFAULT_CITIES[0].lat,
      lon: DEFAULT_CITIES[0].lon,
    };
  }, [auth?.profile]);

  // Live weather fetch with strict AbortController cleanup & stale guard
  useEffect(() => {
    weatherAbortRef.current?.abort();

    if (!isLiveMode || !liveUid) {
      weatherAbortRef.current = null;
      setLiveForecast(null);
      setWeatherLoading(false);
      setWeatherError(null);
      return;
    }

    const controller = new AbortController();
    weatherAbortRef.current = controller;
    setWeatherLoading(true);
    setWeatherError(null);
    setLiveForecast(null);

    void (async () => {
      try {
        const forecast = await fetchWeatherForecast(
          liveWeatherCity.lat,
          liveWeatherCity.lon,
          fetch,
          controller.signal
        );
        if (
          controller.signal.aborted ||
          !mountedRef.current ||
          weatherAbortRef.current !== controller
        ) {
          return;
        }
        setLiveForecast(forecast);
        setWeatherError(null);
      } catch (err) {
        if (
          controller.signal.aborted ||
          !mountedRef.current ||
          weatherAbortRef.current !== controller
        ) {
          return;
        }
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        setWeatherError(
          getFriendlyError(err, "Không thể tải thời tiết lúc này.")
        );
      } finally {
        if (weatherAbortRef.current === controller) {
          weatherAbortRef.current = null;
          if (mountedRef.current) {
            setWeatherLoading(false);
          }
        }
      }
    })();

    return () => {
      controller.abort();
      if (weatherAbortRef.current === controller) {
        weatherAbortRef.current = null;
      }
    };
  }, [isLiveMode, liveUid, liveWeatherCity.lat, liveWeatherCity.lon]);

  // Derived active datasets across Demo & Live modes
  const activeNotes = useMemo(() => {
    if (!isLiveMode) return [demoNote];
    if (!optimisticNote) return liveNotes;
    return liveNotes.map((n) => (n.id === optimisticNote.id ? optimisticNote : n));
  }, [demoNote, isLiveMode, liveNotes, optimisticNote]);

  const activeEvents = isLiveMode ? liveEvents : demoSeed.events;
  const activeProjects = useMemo(() => {
    if (isLiveMode) {
      return liveProjects.uid === liveUid ? liveProjects.items : [];
    }
    const baseProjects = demoSeed.projectsData.projects;
    if (!demoProjectOverride || baseProjects.length === 0) {
      return baseProjects;
    }
    return [
      {
        ...baseProjects[0],
        name: demoProjectOverride.name,
        targetDate: demoProjectOverride.targetDate,
      },
      ...baseProjects.slice(1),
    ];
  }, [
    demoProjectOverride,
    demoSeed.projectsData.projects,
    isLiveMode,
    liveProjects.items,
    liveProjects.uid,
    liveUid,
  ]);
  const activeTasks = isLiveMode ? liveTasks : demoSeed.projectsData.tasks;
  const activeProject = activeProjects[0] ?? null;

  const savedGithubRepo = useMemo(
    () => parseGitHubRepoInput(activeProject?.githubRepo ?? "")?.fullName ?? null,
    [activeProject?.githubRepo]
  );

  // Live GitHub fetch with strict AbortController + stale guard
  useEffect(() => {
    githubAbortRef.current?.abort();

    if (!isLiveMode || !liveUid || !savedGithubRepo) {
      githubAbortRef.current = null;
      setLiveGithub(null);
      setGithubLoading(false);
      setGithubError(null);
      return;
    }

    const controller = new AbortController();
    githubAbortRef.current = controller;
    setGithubLoading(true);
    setGithubError(null);
    setLiveGithub((prev) =>
      prev && prev.repo.fullName.toLowerCase() !== savedGithubRepo.toLowerCase()
        ? null
        : prev
    );

    void (async () => {
      try {
        const getIdToken = getIdTokenRef.current;
        if (!getIdToken) {
          if (
            controller.signal.aborted ||
            !mountedRef.current ||
            githubAbortRef.current !== controller
          ) {
            return;
          }
          setGithubError("Phiên đăng nhập chưa sẵn sàng để tải dữ liệu.");
          return;
        }

        const token = (await getIdToken()).trim();
        if (
          controller.signal.aborted ||
          !mountedRef.current ||
          githubAbortRef.current !== controller
        ) {
          return;
        }
        if (!token) {
          setGithubError("Phiên đăng nhập chưa sẵn sàng. Vui lòng thử lại.");
          return;
        }

        const res = await fetch(
          `/api/projects/github?repo=${encodeURIComponent(savedGithubRepo)}`,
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
          githubAbortRef.current !== controller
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
          githubAbortRef.current !== controller
        ) {
          return;
        }

        if (!res.ok) {
          setGithubError(mapGitHubHttpError(res.status, payload));
          return;
        }

        if (!isGitHubRepoSnapshot(payload)) {
          setGithubError("Dữ liệu GitHub nhận được chưa hợp lệ.");
          return;
        }

        setLiveGithub(payload);
        setGithubError(null);
      } catch (err) {
        if (
          controller.signal.aborted ||
          !mountedRef.current ||
          githubAbortRef.current !== controller
        ) {
          return;
        }
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        setGithubError(
          getFriendlyError(err, "Không thể tải thông tin GitHub lúc này.")
        );
      } finally {
        if (githubAbortRef.current === controller) {
          githubAbortRef.current = null;
          if (mountedRef.current) {
            setGithubLoading(false);
          }
        }
      }
    })();

    return () => {
      controller.abort();
      if (githubAbortRef.current === controller) {
        githubAbortRef.current = null;
      }
    };
  }, [githubRefreshTick, isLiveMode, liveUid, savedGithubRepo]);

  // Derived Tile 1: Checklist
  const checklistSummary = useMemo(
    () => extractTodayChecklistNote(activeNotes),
    [activeNotes]
  );
  const remainingChecklistCount = useMemo(
    () => checklistSummary.items.filter((item) => !item.checked).length,
    [checklistSummary.items]
  );

  // Derived Tile 2: Project Countdown & Open Tasks
  const countdown = useMemo(
    () => computeProjectCountdown(activeProject, nowDate),
    [activeProject, nowDate]
  );
  const openTaskCount = useMemo(
    () => countOpenProjectTasks(activeTasks),
    [activeTasks]
  );
  const topOpenTasks = useMemo(() => {
    if (!activeProject) return [];
    return activeTasks
      .filter(
        (task) => task.projectId === activeProject.id && task.column !== "done"
      )
      .slice(0, 3);
  }, [activeProject, activeTasks]);

  // Derived Tile 3a: TOEIC Vocab Flashcard
  const targetScore = useMemo(() => {
    if (!isLiveMode) {
      return demoSeed.diagnostic.targetScore;
    }
    const raw = auth?.profile?.toeicTargetScore;
    if (typeof raw === "number" && Number.isFinite(raw)) {
      return Math.max(450, Math.min(990, Math.round(raw)));
    }
    return 750;
  }, [
    auth?.profile?.toeicTargetScore,
    demoSeed.diagnostic.targetScore,
    isLiveMode,
  ]);

  const targetTier = useMemo(
    () => resolveNearestVocabTier(targetScore),
    [targetScore]
  );

  const activeProgressMap = useMemo(
    () => (isLiveMode ? liveVocabProgress : {}),
    [isLiveMode, liveVocabProgress]
  );

  const allVocabWords = useMemo(
    () =>
      isLiveMode
        ? [...TOEIC_STARTER_VOCAB, ...liveCustomVocab]
        : [...TOEIC_STARTER_VOCAB],
    [isLiveMode, liveCustomVocab]
  );

  const vocabDueCount = useMemo(
    () => countDueToday(allVocabWords, activeProgressMap, nowDate),
    [activeProgressMap, allVocabWords, nowDate]
  );

  const tierVocabQueue = useMemo(() => {
    const tierPool = allVocabWords.filter((w) => w.tier === targetTier);
    const pool = tierPool.length > 0 ? tierPool : allVocabWords;
    return selectStudyQueue(pool, activeProgressMap, nowDate);
  }, [activeProgressMap, allVocabWords, nowDate, targetTier]);

  const safeVocabIndex =
    tierVocabQueue.length > 0 ? vocabCardIndex % tierVocabQueue.length : 0;
  const activeVocabCard = tierVocabQueue[safeVocabIndex] ?? null;

  // Derived Tile 3b: GitHub Snapshot
  const activeGithubSnapshot = isLiveMode ? liveGithub : demoSeed.github;

  // Derived Tile 4: TOEIC Diagnostic Score & 4 Skills
  const latestFullBandDiagnostic = useMemo(() => {
    if (!isLiveMode) return demoSeed.diagnostic;
    return (
      liveDiagnostics.find((record) =>
        isFullBandTestSource(record.testSource)
      ) ?? null
    );
  }, [demoSeed.diagnostic, isLiveMode, liveDiagnostics]);

  const latestToeicScore = latestFullBandDiagnostic?.estimatedScore ?? null;
  const skillPercentages = useMemo(
    () => computeDiagnosticSkillPercentages(latestFullBandDiagnostic),
    [latestFullBandDiagnostic]
  );

  // Derived Tile 5: Weather Display
  const weatherDisplay = useMemo(() => {
    if (!isLiveMode) {
      return {
        city: DEMO_WEATHER.city,
        tempC: DEMO_WEATHER.tempC,
        conditionVi: DEMO_WEATHER.conditionVi,
        tempMinC: DEMO_WEATHER.tempMinC,
        humidity: DEMO_WEATHER.humidity,
      };
    }
    if (!liveForecast) {
      return null;
    }
    return {
      city: liveWeatherCity.name,
      tempC: liveForecast.current.tempC,
      conditionVi: liveForecast.current.descriptionVi,
      tempMinC: liveForecast.daily[0]?.tempMinC ?? null,
      humidity: liveForecast.current.humidity,
    };
  }, [isLiveMode, liveForecast, liveWeatherCity.name]);

  const weatherTempLabel = weatherDisplay ? `${weatherDisplay.tempC}°` : null;

  // Derived Tile 6: Pomodoro Today Count
  const activePomodoros = isLiveMode ? livePomodoros : demoSeed.pomodoros;
  const todayPomodoroCount = useMemo(
    () => countTodayPomodoroSessions(activePomodoros, nowDate),
    [activePomodoros, nowDate]
  );
  const todayPomodoroMinutes = useMemo(() => {
    return activePomodoros
      .filter((s) => s.dayKey === todayKey)
      .reduce((acc, s) => acc + s.durationMinutes, 0);
  }, [activePomodoros, todayKey]);

  // Derived Tile 7a: Upcoming Calendar Events
  const upcomingSummary = useMemo(
    () => selectUpcomingEvents(activeEvents, nowDate, 7, 2),
    [activeEvents, nowDate]
  );

  // Derived Tile 7b: Due Interview SRS Cards
  const activeInterviewCards = useMemo(
    () =>
      mergeInterviewCards(
        STARTER_INTERVIEW_CARDS,
        isLiveMode ? liveInterviewCards : []
      ),
    [isLiveMode, liveInterviewCards]
  );
  const dueInterviewCount = useMemo(
    () => countDueInterviewCards(activeInterviewCards, nowMs),
    [activeInterviewCards, nowMs]
  );

  // Notify AppShell badge callbacks
  useEffect(() => {
    onTodayEventCountRef.current?.(upcomingSummary.todayCount);
  }, [upcomingSummary.todayCount]);

  useEffect(() => {
    onOpenTaskCountRef.current?.(openTaskCount);
  }, [openTaskCount]);

  useEffect(() => {
    onVocabDueCountRef.current?.(vocabDueCount);
  }, [vocabDueCount]);

  useEffect(() => {
    onLatestToeicScoreRef.current?.(latestToeicScore);
  }, [latestToeicScore]);

  useEffect(() => {
    onWeatherTempLabelRef.current?.(weatherTempLabel);
  }, [weatherTempLabel]);

  // Interactive Handlers
  const handleToggleChecklistItem = useCallback(
    async (lineIndex: number) => {
      const targetNote = checklistSummary.note;
      if (!targetNote) return;

      setChecklistError(null);
      const nextContent = toggleChecklistLine(targetNote.content, lineIndex);
      if (nextContent === targetNote.content) return;

      const updatedNote: NoteDoc = {
        ...targetNote,
        content: nextContent,
        updatedAt: Date.now(),
      };

      if (!isLiveMode || !liveUid) {
        setDemoNote(updatedNote);
        return;
      }

      if (savingChecklistRef.current) {
        return;
      }

      savingChecklistRef.current = true;
      const prevOptimistic = optimisticNote;
      setOptimisticNote(updatedNote);

      const linkedEvents = liveEvents.filter(
        (ev) => ev.sourceNoteId === targetNote.id
      );

      try {
        await saveNoteWithCalendarBatch(
          liveUid,
          updatedNote,
          linkedEvents,
          new Date()
        );
      } catch (err) {
        if (mountedRef.current) {
          setOptimisticNote(prevOptimistic);
          setChecklistError(
            getFriendlyError(
              err,
              "Không thể cập nhật trạng thái công việc lúc này. Vui lòng thử lại."
            )
          );
        }
      } finally {
        savingChecklistRef.current = false;
      }
    },
    [checklistSummary.note, isLiveMode, liveEvents, liveUid, optimisticNote]
  );

  const handleResetDemoChecklist = useCallback(() => {
    setChecklistError(null);
    setDemoNote(createDemoChecklistNote(Date.now()));
  }, []);

  const handleOpenNotes = useCallback(() => {
    const noteId = checklistSummary.note?.id;
    if (noteId && onSelectNote) {
      onSelectNote(noteId);
      return;
    }
    onNavigate("work-notes");
  }, [checklistSummary.note?.id, onNavigate, onSelectNote]);

  const handleOpenKanban = useCallback(() => {
    if (onOpenProjectSubTab) {
      onOpenProjectSubTab("kanban", activeProject?.id ?? null);
      return;
    }
    onNavigate("work-projects");
  }, [activeProject?.id, onNavigate, onOpenProjectSubTab]);

  const handleOpenProjectMetaEditor = useCallback(() => {
    setProjectNameDraft(activeProject?.name ?? "");
    setProjectDateDraft(toProjectDateInputValue(activeProject?.targetDate));
    setProjectMetaError(null);
    setEditingProjectMeta(true);
  }, [activeProject?.name, activeProject?.targetDate]);

  const handleCancelProjectMetaEditor = useCallback(() => {
    if (savingProjectMeta) return;
    setEditingProjectMeta(false);
    setProjectMetaError(null);
  }, [savingProjectMeta]);

  const handleSaveProjectMeta = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (savingProjectMeta) return;
      setProjectMetaError(null);

      const trimmedName = projectNameDraft.trim();
      if (!trimmedName) {
        setProjectMetaError("Vui lòng nhập tên đồ án.");
        return;
      }
      if (trimmedName.length > 120) {
        setProjectMetaError("Tên đồ án tối đa 120 ký tự.");
        return;
      }

      const parsedDate = parseProjectDateInputValue(projectDateDraft);
      if (!parsedDate.ok) {
        setProjectMetaError(parsedDate.error);
        return;
      }

      if (!isLiveMode || !liveUid) {
        setDemoProjectOverride({
          name: trimmedName,
          targetDate: parsedDate.ms,
        });
        setEditingProjectMeta(false);
        return;
      }

      setSavingProjectMeta(true);
      const now = Date.now();
      const candidate: ProjectDoc = activeProject
        ? {
            ...activeProject,
            name: trimmedName,
            targetDate: parsedDate.ms,
            updatedAt: now,
          }
        : {
            id: makeDashboardProjectId(),
            name: trimmedName,
            description: "",
            courseCode: null,
            githubRepo: null,
            targetDate: parsedDate.ms,
            createdAt: now,
            updatedAt: now,
          };

      try {
        const saved = await saveProjectDoc(liveUid, candidate);
        if (mountedRef.current) {
          setLiveProjects((prev) => {
            const currentItems = prev.uid === liveUid ? prev.items : [];
            const exists = currentItems.some((item) => item.id === saved.id);
            const nextItems = exists
              ? currentItems.map((item) =>
                  item.id === saved.id ? saved : item
                )
              : [saved, ...currentItems];
            return { uid: liveUid, items: nextItems };
          });
          setEditingProjectMeta(false);
        }
      } catch (err) {
        if (mountedRef.current) {
          setProjectMetaError(
            getFriendlyError(
              err,
              "Không thể lưu thông tin đồ án lúc này. Vui lòng thử lại."
            )
          );
        }
      } finally {
        if (mountedRef.current) {
          setSavingProjectMeta(false);
        }
      }
    },
    [
      activeProject,
      isLiveMode,
      liveUid,
      projectDateDraft,
      projectNameDraft,
      savingProjectMeta,
    ]
  );

  const handleOpenGitHub = useCallback(() => {
    if (onOpenProjectSubTab) {
      onOpenProjectSubTab("github", activeProject?.id ?? null);
      return;
    }
    onNavigate("work-projects");
  }, [activeProject?.id, onNavigate, onOpenProjectSubTab]);

  const handleOpenWebcamInterview = useCallback(() => {
    if (onOpenWebcamInterview) {
      onOpenWebcamInterview();
      return;
    }
    onNavigate("work-webcam");
  }, [onNavigate, onOpenWebcamInterview]);

  const handleNextVocab = useCallback(() => {
    if (tierVocabQueue.length === 0) return;
    setVocabCardIndex((prev) => (prev + 1) % tierVocabQueue.length);
    setVocabFlipped(false);
  }, [tierVocabQueue.length]);

  const activeBannerError =
    checklistError ?? Object.values(collectionErrors)[0] ?? null;

  return (
    <div className="space-y-3.5">
      {activeBannerError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2.5 rounded-[16px] border px-4 py-2.5 text-xs"
          style={{
            backgroundColor: "var(--status-err-bg)",
            borderColor: "var(--status-err-border)",
            color: "var(--status-err)",
          }}
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.7} />
            <span>{activeBannerError}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setChecklistError(null);
              setCollectionErrors({});
            }}
            aria-label="Đóng thông báo lỗi"
            className="ui-btn-ghost h-7 w-7 shrink-0 p-0"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.7} />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-12">
        {/* 1. Hôm nay (Cream) */}
        <section
          aria-labelledby="today-heading"
          className="bento-tile bento-cream flex flex-col justify-between p-5 sm:col-span-2 xl:col-span-5"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="bento-muted text-xs font-medium">
                  {formatTodayDateHeaderVi(nowDate)}
                </p>
                <h1
                  id="today-heading"
                  className="font-editorial mt-0.5 text-2xl font-semibold tracking-tight sm:text-[26px]"
                >
                  Hôm nay
                </h1>
              </div>

              <span
                className="tabular-nums inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium"
                style={{ borderColor: "var(--w-cream-line)" }}
              >
                <ListChecks className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Còn {remainingChecklistCount} việc</span>
              </span>
            </div>

            {checklistSummary.items.length === 0 ? (
              <div
                className="rounded-2xl border p-4 text-xs leading-relaxed bento-muted"
                style={{ borderColor: "var(--w-cream-line)" }}
              >
                Chưa có đầu việc dạng checklist trong ghi chú. Thêm dòng{" "}
                <span className="font-mono">- [ ]</span> trong mục Ghi chú để
                theo dõi nhanh tại đây.
              </div>
            ) : (
              <ul className="space-y-2">
                {checklistSummary.items.map((item) => (
                  <li key={`${item.lineIndex}-${item.text}`}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={item.checked}
                      onClick={() =>
                        void handleToggleChecklistItem(item.lineIndex)
                      }
                      className="flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left text-sm transition-colors hover:opacity-90"
                      style={{ borderColor: "var(--w-cream-line)" }}
                    >
                      <span
                        aria-hidden="true"
                        className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors"
                        style={{
                          borderColor: item.checked
                            ? "var(--w-cream-ink)"
                            : "var(--w-cream-muted)",
                          backgroundColor: item.checked
                            ? "var(--w-cream-ink)"
                            : "transparent",
                          color: "var(--w-cream-bg)",
                        }}
                      >
                        {item.checked && (
                          <Check className="h-3 w-3" strokeWidth={2.5} />
                        )}
                      </span>
                      <span
                        className={`flex-1 leading-snug ${
                          item.checked ? "line-through bento-muted" : ""
                        }`}
                      >
                        {item.text}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div
            className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3.5"
            style={{ borderColor: "var(--w-cream-line)" }}
          >
            {!isLiveMode ? (
              <button
                type="button"
                onClick={handleResetDemoChecklist}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium bento-muted transition-opacity hover:opacity-80"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Đặt lại danh sách</span>
              </button>
            ) : (
              <span className="truncate text-xs bento-muted">
                {checklistSummary.note?.title || "Ghi chú hôm nay"}
              </span>
            )}

            <button
              type="button"
              onClick={handleOpenNotes}
              className="inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-85"
              style={{ borderColor: "var(--w-cream-line)" }}
            >
              <span>Mở Ghi chú</span>
              <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.7} />
            </button>
          </div>
        </section>

        {/* 2. Đồ án cá nhân (Crimson) */}
        <section
          aria-label="Đồ án cá nhân"
          className="bento-tile bento-crimson flex flex-col justify-between p-5 xl:col-span-4"
        >
          <div className="space-y-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] bento-muted">
                  <FolderKanban className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                  <span>Đồ án cá nhân</span>
                </div>
                <h2 className="mt-1 truncate text-sm font-semibold">
                  {activeProject?.name ?? "Chưa đặt tên đồ án"}
                </h2>
              </div>

              <div className="shrink-0 text-right">
                <div className="tabular-nums text-lg font-bold tracking-tight">
                  {formatCountdownBadge(countdown.daysLeft)}
                </div>
                {countdown.targetLabel && countdown.weekdaysLeft !== null && (
                  <div className="tabular-nums text-[11px] bento-muted">
                    Hạn {countdown.targetLabel} · {countdown.weekdaysLeft} ngày làm việc
                  </div>
                )}
              </div>
            </div>

            {editingProjectMeta ? (
              <form
                onSubmit={(e) => void handleSaveProjectMeta(e)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    handleCancelProjectMetaEditor();
                  }
                }}
                className="space-y-2.5 rounded-2xl border p-3"
                style={{
                  borderColor: "var(--w-crimson-line)",
                  backgroundColor: "rgba(0, 0, 0, 0.14)",
                }}
              >
                <div>
                  <label
                    htmlFor="today-project-name-input"
                    className="mb-1 block text-[11px] font-medium bento-muted"
                  >
                    Tên đồ án *
                  </label>
                  <input
                    id="today-project-name-input"
                    type="text"
                    maxLength={120}
                    disabled={savingProjectMeta}
                    value={projectNameDraft}
                    onChange={(e) => setProjectNameDraft(e.target.value)}
                    placeholder="Nhập tên đồ án của bạn..."
                    className="ui-input h-9 px-2.5 text-xs"
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label
                      htmlFor="today-project-date-input"
                      className="text-[11px] font-medium bento-muted"
                    >
                      Hạn hoàn thành (tùy chọn)
                    </label>
                    {projectDateDraft.trim().length > 0 && (
                      <button
                        type="button"
                        disabled={savingProjectMeta}
                        onClick={() => setProjectDateDraft("")}
                        className="text-[11px] font-medium underline underline-offset-2 opacity-85 hover:opacity-100"
                      >
                        Bỏ hạn
                      </button>
                    )}
                  </div>
                  <input
                    id="today-project-date-input"
                    type="date"
                    disabled={savingProjectMeta}
                    value={projectDateDraft}
                    onChange={(e) => setProjectDateDraft(e.target.value)}
                    className="ui-input h-9 px-2.5 text-xs"
                  />
                </div>

                {projectMetaError && (
                  <p
                    role="alert"
                    className="rounded-lg border px-2.5 py-1.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: "var(--status-err-bg)",
                      borderColor: "var(--status-err-border)",
                      color: "var(--status-err)",
                    }}
                  >
                    {projectMetaError}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={savingProjectMeta}
                    onClick={handleCancelProjectMetaEditor}
                    className="inline-flex h-8 cursor-pointer items-center justify-center rounded-xl border px-3 text-xs font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
                    style={{ borderColor: "var(--w-crimson-line)" }}
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={savingProjectMeta}
                    className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[var(--w-crimson-ink)] px-3 text-xs font-semibold text-[var(--w-crimson-bg)] transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {savingProjectMeta && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.8} />
                    )}
                    <span>Lưu</span>
                  </button>
                </div>
              </form>
            ) : (
              <>
                {/* 28-day Monday-first dot matrix */}
                <div className="space-y-1.5">
                  <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] font-medium bento-muted">
                    {WEEKDAY_HEADER_LABELS.map((dayLabel) => (
                      <span key={dayLabel}>{dayLabel}</span>
                    ))}
                  </div>
                  <div
                    data-testid="today-project-dots"
                    className="grid grid-cols-7 gap-1.5 justify-items-center"
                  >
                    {countdown.dots.map((dot) => (
                      <span
                        key={dot.dateKey}
                        title={dot.dateKey}
                        aria-label={dot.dateKey}
                        className={`h-2.5 w-2.5 rounded-full ${
                          dot.isToday ? "ring-2 ring-white/85" : ""
                        }`}
                        style={{
                          backgroundColor: dot.isTarget
                            ? "#ffffff"
                            : dot.isPast
                              ? "var(--w-crimson-dot)"
                              : "var(--w-crimson-dot-on)",
                          opacity:
                            dot.isPast && !dot.isToday && !dot.isTarget
                              ? 0.55
                              : 1,
                        }}
                      />
                    ))}
                  </div>
                </div>

                {/* Top 3 open Kanban tasks */}
                <div className="space-y-1.5 pt-1">
                  {!activeProject ? (
                    <p className="text-xs leading-relaxed bento-muted">
                      Tự đặt tên đồ án và hạn hoàn thành (nếu cần) để theo dõi
                      tiến độ theo lộ trình riêng của bạn.
                    </p>
                  ) : topOpenTasks.length === 0 ? (
                    <p className="text-xs bento-muted">
                      Chưa có đầu việc mở nào trong đồ án này.
                    </p>
                  ) : (
                    topOpenTasks.map((task) => (
                      <div
                        key={task.id}
                        className="flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-xs"
                        style={{ borderColor: "var(--w-crimson-line)" }}
                      >
                        <span className="truncate font-medium">
                          {task.title}
                        </span>
                        <span className="shrink-0 text-[10px] bento-muted">
                          {COLUMN_LABEL_MAP[task.column]}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>

          <div
            className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3"
            style={{ borderColor: "var(--w-crimson-line)" }}
          >
            <span className="tabular-nums text-xs bento-muted">
              {openTaskCount} việc đang mở
            </span>
            <div className="flex items-center gap-1.5">
              {!editingProjectMeta && (
                <button
                  type="button"
                  onClick={handleOpenProjectMetaEditor}
                  className="inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-opacity hover:opacity-85"
                  style={{ borderColor: "var(--w-crimson-line)" }}
                >
                  <Pencil className="h-3 w-3" strokeWidth={1.8} />
                  <span>{activeProject ? "Tùy chỉnh" : "Đặt tên & hạn"}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleOpenKanban}
                className="inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-85"
                style={{ borderColor: "var(--w-crimson-line)" }}
              >
                <span>Xem Kanban</span>
                <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.7} />
              </button>
            </div>
          </div>
        </section>

        {/* 3. Right stack: Từ vựng TOEIC + GitHub Dự án */}
        <div className="flex flex-col gap-3.5 xl:col-span-3">
          {/* 3a. Từ vựng TOEIC (Butter) */}
          <section
            aria-label="Từ vựng TOEIC"
            className="bento-tile bento-butter flex flex-1 flex-col justify-between p-4"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] bento-muted">
                  <BookOpen className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Từ vựng TOEIC</span>
                </span>
                <span
                  className="tabular-nums rounded-full border px-2 py-0.5 text-[10px] font-semibold"
                  style={{ borderColor: "var(--w-butter-line)" }}
                >
                  Mốc {targetTier === 900 ? "900+" : targetTier} · {vocabDueCount}
                </span>
              </div>

              {activeVocabCard ? (
                <div className="space-y-1.5">
                  {!vocabFlipped ? (
                    <>
                      <div className="font-editorial text-xl font-semibold tracking-tight">
                        {activeVocabCard.word}
                      </div>
                      <div className="flex items-center gap-2 text-xs bento-muted">
                        {activeVocabCard.ipa && (
                          <span className="font-mono">{activeVocabCard.ipa}</span>
                        )}
                        {activeVocabCard.pos && (
                          <span>· {activeVocabCard.pos}</span>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-sm font-semibold">
                        {activeVocabCard.meaningVi}
                      </div>
                      {activeVocabCard.exampleEn && (
                        <p className="text-xs leading-relaxed bento-muted">
                          {activeVocabCard.exampleEn}
                        </p>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <p className="text-xs bento-muted">
                  Không có thẻ từ vựng nào đến hạn.
                </p>
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 pt-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!activeVocabCard}
                  onClick={() => setVocabFlipped((prev) => !prev)}
                  className="rounded-lg px-2.5 py-1 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                  style={{
                    backgroundColor: "var(--w-butter-btn)",
                    color: "var(--w-butter-btn-fg)",
                  }}
                >
                  {vocabFlipped ? "Xem mặt trước" : "Lật thẻ"}
                </button>
                <button
                  type="button"
                  disabled={tierVocabQueue.length <= 1}
                  onClick={handleNextVocab}
                  className="rounded-lg border px-2.5 py-1 text-xs font-medium transition-opacity hover:opacity-85 disabled:opacity-50"
                  style={{ borderColor: "var(--w-butter-line)" }}
                >
                  Tiếp
                </button>
              </div>

              <button
                type="button"
                onClick={() => onNavigate("toeic-vocab")}
                className="inline-flex items-center gap-1 text-xs font-medium underline-offset-2 hover:underline"
              >
                <span>Mở Từ vựng</span>
                <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.7} />
              </button>
            </div>
          </section>

          {/* 3b. GitHub Dự án (Jet Mono) */}
          <section
            aria-label="GitHub Dự án"
            className="bento-tile bento-jet flex flex-col justify-between p-4 font-mono"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] bento-muted">
                  <GitBranch className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>GitHub Dự án</span>
                </span>
                <button
                  type="button"
                  aria-label="Làm mới GitHub"
                  disabled={githubLoading || (!savedGithubRepo && isLiveMode)}
                  onClick={() => setGithubRefreshTick((prev) => prev + 1)}
                  className="rounded-md border p-1 bento-muted transition-opacity hover:opacity-90 disabled:opacity-40"
                  style={{ borderColor: "var(--w-jet-line)" }}
                >
                  <RefreshCw
                    className={`h-3 w-3 ${githubLoading ? "animate-spin" : ""}`}
                    strokeWidth={1.7}
                  />
                </button>
              </div>

              {isLiveMode && !savedGithubRepo ? (
                <p className="text-xs bento-muted">
                  Chưa gắn kho GitHub cho dự án hiện tại.
                </p>
              ) : githubLoading && !activeGithubSnapshot ? (
                <p className="text-xs bento-muted">Đang đồng bộ kho mã nguồn...</p>
              ) : githubError && !activeGithubSnapshot ? (
                <p role="alert" className="text-xs text-[#fca5a5]">
                  {githubError}
                </p>
              ) : activeGithubSnapshot ? (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="truncate text-xs font-semibold">
                      {activeGithubSnapshot.repo.fullName}
                    </span>
                    <span
                      className="rounded border px-1.5 py-0.5 text-[10px] font-semibold"
                      style={{
                        color: "var(--w-jet-accent)",
                        borderColor: "var(--w-jet-line)",
                      }}
                    >
                      {activeGithubSnapshot.repo.defaultBranch}
                    </span>
                  </div>

                  {activeGithubSnapshot.commits[0] && (
                    <div className="flex items-start gap-1.5 text-[11px] bento-muted">
                      <GitCommitHorizontal
                        className="mt-0.5 h-3.5 w-3.5 shrink-0"
                        strokeWidth={1.7}
                      />
                      <span className="line-clamp-1">
                        <span style={{ color: "var(--w-jet-accent)" }}>
                          {activeGithubSnapshot.commits[0].shortSha}
                        </span>{" "}
                        {activeGithubSnapshot.commits[0].messageHeadline}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center gap-3 text-[11px] bento-muted">
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <GitPullRequest className="h-3 w-3" strokeWidth={1.7} />
                      <span>{activeGithubSnapshot.pulls.length} PR mở</span>
                    </span>
                    <span className="tabular-nums">
                      {activeGithubSnapshot.repo.openIssuesCount} issue
                    </span>
                  </div>

                  {githubError && (
                    <p
                      role="alert"
                      className="rounded-lg border px-2 py-1 text-[11px] text-[#fca5a5]"
                      style={{ borderColor: "var(--w-jet-line)" }}
                    >
                      {githubError}
                    </p>
                  )}
                </div>
              ) : null}
            </div>

            <div
              className="mt-3 flex justify-end border-t pt-2.5"
              style={{ borderColor: "var(--w-jet-line)" }}
            >
              <button
                type="button"
                onClick={handleOpenGitHub}
                className="inline-flex items-center gap-1 text-[11px] font-medium transition-opacity hover:opacity-85"
                style={{ color: "var(--w-jet-accent)" }}
              >
                <span>Mở GitHub</span>
                <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.7} />
              </button>
            </div>
          </section>
        </div>

        {/* 4. Năng lực TOEIC (Lavender) */}
        <section
          aria-label="Năng lực TOEIC"
          className="bento-tile bento-lavender flex flex-col justify-between p-5 xl:col-span-4"
        >
          <div className="space-y-3.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] bento-muted">
                  <Gauge className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Năng lực TOEIC</span>
                </div>
                <div className="tabular-nums mt-1 text-3xl font-bold tracking-tight">
                  {latestToeicScore !== null ? latestToeicScore : "Chưa thi"}
                </div>
              </div>

              <span
                className="tabular-nums rounded-full border px-2.5 py-1 text-xs font-medium"
                style={{ borderColor: "var(--w-lavender-line)" }}
              >
                Mục tiêu {targetScore >= 900 ? "900+" : targetScore}
              </span>
            </div>

            <div className="space-y-2">
              {skillPercentages.map((item) => (
                <div key={item.skill} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">{item.label}</span>
                    <span className="tabular-nums bento-muted">{item.pct}%</span>
                  </div>
                  <div
                    className="h-1.5 w-full overflow-hidden rounded-full"
                    style={{ backgroundColor: "var(--w-lavender-bar-bg)" }}
                  >
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${item.pct}%`,
                        backgroundColor: "var(--w-lavender-bar-fg)",
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div
            className="mt-4 flex justify-end border-t pt-3"
            style={{ borderColor: "var(--w-lavender-line)" }}
          >
            <button
              type="button"
              onClick={() => onNavigate("toeic-eval")}
              className="inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-85"
              style={{ borderColor: "var(--w-lavender-line)" }}
            >
              <span>Đánh giá</span>
              <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.7} />
            </button>
          </div>
        </section>

        {/* 5. Thời tiết (Jet + inline SVG lime sun-arc ring) */}
        <section
          aria-label="Thời tiết"
          className="bento-tile bento-jet flex flex-col justify-between p-5 xl:col-span-3"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] bento-muted">
                <CloudSun className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Thời tiết</span>
              </span>
              <svg
                viewBox="0 0 64 36"
                className="h-7 w-12 shrink-0"
                aria-hidden="true"
              >
                <path
                  d="M 8 30 A 24 24 0 0 1 56 30"
                  fill="none"
                  stroke="#2a2c31"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                />
                <path
                  d="M 8 30 A 24 24 0 0 1 44 10"
                  fill="none"
                  stroke="#a3e635"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                />
                <circle cx="44" cy="10" r="3.5" fill="#a3e635" />
              </svg>
            </div>

            {weatherLoading && !weatherDisplay ? (
              <p className="text-xs bento-muted">Đang tải dự báo thời tiết...</p>
            ) : weatherError && !weatherDisplay ? (
              <p className="text-xs bento-muted">{weatherError}</p>
            ) : weatherDisplay ? (
              <div className="space-y-1">
                <div className="tabular-nums text-3xl font-bold tracking-tight">
                  {weatherDisplay.tempC}°C
                </div>
                <div className="text-sm font-medium">
                  {weatherDisplay.city} · {weatherDisplay.conditionVi}
                </div>
                <div className="tabular-nums text-xs bento-muted">
                  {weatherDisplay.tempMinC !== null
                    ? `Đêm ${weatherDisplay.tempMinC}°C · `
                    : ""}
                  Ẩm {weatherDisplay.humidity}%
                </div>
              </div>
            ) : null}
          </div>

          <div
            className="mt-4 flex justify-end border-t pt-3"
            style={{ borderColor: "var(--w-jet-line)" }}
          >
            <button
              type="button"
              onClick={() => onNavigate("work-weather")}
              className="inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-85"
              style={{ borderColor: "var(--w-jet-line)" }}
            >
              <span>Chi tiết</span>
              <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.7} />
            </button>
          </div>
        </section>

        {/* 6. Tập trung Pomodoro (Forest) */}
        <section
          aria-label="Tập trung Pomodoro"
          className="bento-tile bento-forest flex flex-col justify-between p-5 xl:col-span-3"
        >
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] bento-muted">
              <Timer className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Tập trung Pomodoro</span>
            </div>

            <div className="tabular-nums text-3xl font-bold tracking-tight">
              {todayPomodoroCount} phiên
            </div>
            <p className="tabular-nums text-xs bento-muted">
              {todayPomodoroMinutes} phút tập trung hôm nay
            </p>
          </div>

          <div
            className="mt-4 border-t pt-3"
            style={{ borderColor: "var(--w-forest-line)" }}
          >
            <button
              type="button"
              onClick={() => onTogglePomodoro?.()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#f2fbf6] px-4 py-2 text-xs font-semibold text-[#0d5e3a] transition-colors hover:bg-white"
            >
              <Timer className="h-3.5 w-3.5" strokeWidth={1.8} />
              <span>Bật / Tạm dừng</span>
            </button>
          </div>
        </section>

        {/* 7. Sắp tới & Phản biện */}
        <div className="flex flex-col gap-3.5 sm:col-span-1 xl:col-span-2">
          {/* 7a. Sắp tới (Sky) */}
          <section
            aria-label="Sắp tới"
            className="bento-tile bento-sky flex flex-1 flex-col justify-between p-4"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-1">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] bento-muted">
                  <CalendarClock className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Sắp tới</span>
                </span>
              </div>

              {upcomingSummary.upcoming.length === 0 ? (
                <p className="text-xs bento-muted">Không có lịch sắp tới.</p>
              ) : (
                <ul className="space-y-1.5">
                  {upcomingSummary.upcoming.map((occ) => (
                    <li
                      key={occ.occurrenceKey}
                      className="text-xs leading-snug"
                    >
                      <span className="tabular-nums font-semibold">
                        {formatOccurrenceTimeVi(
                          occ.occurrenceStartAt,
                          occ.masterEvent.allDay
                        )}
                      </span>{" "}
                      <span className="bento-muted">
                        {occ.masterEvent.title}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="mt-2.5 flex justify-end">
              <button
                type="button"
                onClick={() => onNavigate("work-notes")}
                className="inline-flex items-center gap-1 text-xs font-medium underline-offset-2 hover:underline"
              >
                <span>Xem lịch</span>
                <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.7} />
              </button>
            </div>
          </section>

          {/* 7b. Phản biện (Peach) */}
          <section
            aria-label="Phản biện"
            className="bento-tile bento-peach flex flex-col justify-between p-4"
          >
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] bento-muted">
                <MessageSquareText className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Phản biện</span>
              </div>
              <div className="tabular-nums text-base font-bold tracking-tight">
                {dueInterviewCount} thẻ đến hạn
              </div>
            </div>

            <div className="mt-2.5 flex justify-end">
              <button
                type="button"
                onClick={handleOpenWebcamInterview}
                className="inline-flex items-center gap-1 text-xs font-medium underline-offset-2 hover:underline"
              >
                <span>Ôn ngay</span>
                <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.7} />
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
