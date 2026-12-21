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
  ArrowLeftRight,
  BookOpen,
  BookText,
  CalendarDays,
  Camera,
  CloudSun,
  CornerDownLeft,
  FileText,
  FolderKanban,
  Gamepad2,
  Gauge,
  Headphones,
  LayoutDashboard,
  ListChecks,
  Loader2,
  Moon,
  Plus,
  Search,
  Sun,
  Timer,
  X,
  type LucideIcon,
} from "lucide-react";
import { collection, getDocs, limit, orderBy, query } from "firebase/firestore";
import { useAuth } from "@/components/auth/auth-provider";
import { TOEIC_STARTER_VOCAB } from "@/data/toeic-vocab";
import { getFirestoreDb, isFirebaseConfigured } from "@/lib/firebase/client";
import { computeEventSyncOps } from "@/lib/notes/sync";
import { parseNoteScheduleLines } from "@/lib/notes/time-parser";
import {
  PROJECT_COLUMNS,
  createDemoProjectsSeed,
} from "@/lib/projects/helpers";
import {
  filterCommandItems,
  type CommandGroup,
  type CommandSearchItem,
} from "@/lib/search/command-search";
import type { NavViewId, ProjectTaskColumn, VocabTier } from "@/types/domain";

export interface CommandPaletteProps {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onNavigate: (view: NavViewId) => void;
  onSelectNote: (noteId: string) => void;
  onSelectEvent: (eventStartAtMs: number) => void;
  onCreateNote: () => void;
  onCreateEvent: () => void;
  onTogglePomodoro: () => void;
  onToggleTheme: () => void;
  onSelectVocab: (tier: VocabTier | "custom", wordQuery: string) => void;
  onSelectProjectTask?: (projectId: string, taskId: string) => void;
  onSelectProjectResource?: (projectId: string, resourceId: string) => void;
  onCreateProjectTask?: () => void;
  onCreateProjectResource?: () => void;
  theme?: "light" | "dark";
}

interface IndexedNote {
  id: string;
  title: string;
  content: string;
  tags: string[];
}

interface IndexedEvent {
  id: string;
  title: string;
  description: string;
  startAt: number;
  allDay: boolean;
}

interface IndexedVocab {
  id: string;
  word: string;
  meaningVi: string;
  tier: VocabTier | "custom";
  topic: string;
}

interface IndexedProjectTask {
  id: string;
  projectId: string;
  title: string;
  description: string;
  stage: string | null;
  column: ProjectTaskColumn;
}

interface IndexedProjectResource {
  id: string;
  projectId: string;
  title: string;
  authors: string | null;
  year: string | null;
  tags: string[];
  takeaway: string;
}

type ExecutableCommandItem = CommandSearchItem & {
  icon: LucideIcon;
  execute: () => void;
};

const VALID_PROJECT_COLUMNS = new Set<ProjectTaskColumn>([
  "idea",
  "in_progress",
  "review",
  "done",
]);

const PROJECT_COLUMN_LABELS: Record<ProjectTaskColumn, string> =
  Object.fromEntries(PROJECT_COLUMNS.map((c) => [c.id, c.label])) as Record<
    ProjectTaskColumn,
    string
  >;

const GROUP_LABELS: Record<CommandGroup, string> = {
  nav: "Điều hướng",
  action: "Thao tác nhanh",
  project: "Dự án",
  note: "Ghi chú",
  event: "Sự kiện lịch",
  vocab: "Từ vựng TOEIC",
};

const NAV_COMMANDS: Array<{
  view: NavViewId;
  title: string;
  subtitle: string;
  keywords: string;
  icon: LucideIcon;
}> = [
  {
    view: "work-today",
    title: "Hôm nay",
    subtitle: "Tổng quan · Bảng Bento việc trong ngày, đồ án và TOEIC",
    keywords: "hom nay today dashboard bento tong quan viec",
    icon: LayoutDashboard,
  },
  {
    view: "work-notes",
    title: "Ghi chú & Lịch",
    subtitle: "Cá nhân · Soạn ghi chú, checklist và lịch",
    keywords: "ghi chu lich calendar notes checklist",
    icon: CalendarDays,
  },
  {
    view: "work-projects",
    title: "Đồ án cá nhân",
    subtitle: "Cá nhân · Bảng mốc đồ án, tài liệu tham khảo và GitHub",
    keywords:
      "do an ca nhan du an kanban cot moc cong viec tai lieu trich dan ieee apa github pr commit issue",
    icon: FolderKanban,
  },
  {
    view: "work-weather",
    title: "Thời tiết",
    subtitle: "Cá nhân · Dự báo thời tiết theo thành phố",
    keywords: "thoi tiet weather nhiet do",
    icon: CloudSun,
  },
  {
    view: "work-webcam",
    title: "Webcam",
    subtitle: "Cá nhân · Gương soi, máy nhắc chữ và ôn phản biện",
    keywords:
      "webcam camera guong chup anh quay video may nhac chu teleprompter phan bien phong van bao ve do an",
    icon: Camera,
  },
  {
    view: "work-converter",
    title: "Chuyển đổi file",
    subtitle: "Cá nhân · PDF, Word, trích chữ và trợ lý tài liệu",
    keywords:
      "chuyen doi file pdf word anh ocr nen ky ten tom tat tai lieu soat bao cao email van phong",
    icon: ArrowLeftRight,
  },
  {
    view: "work-game",
    title: "Trò chơi",
    subtitle: "Giải trí · Đêm trước Bình minh (sinh tồn roguelike 5–20 phút)",
    keywords:
      "tro choi game 20 minutes till dawn binh minh sinh ton giai tri ban sung roguelike",
    icon: Gamepad2,
  },
  {
    view: "toeic-eval",
    title: "Đánh giá năng lực",
    subtitle: "TOEIC · Kiểm tra trình độ và lộ trình ôn tập",
    keywords: "danh gia nang luc toeic test eval",
    icon: Gauge,
  },
  {
    view: "toeic-reading",
    title: "Ngữ pháp & Đọc hiểu",
    subtitle: "TOEIC · Công thức phản xạ Part 5–6 & Đọc hiểu Part 7 đa đoạn",
    keywords:
      "ngu phap doc hieu grammar reading part 5 part 6 part 7 toeic song ngu dan chung",
    icon: BookText,
  },
  {
    view: "toeic-vocab",
    title: "Từ vựng",
    subtitle: "TOEIC · 300 từ chuẩn 7 bộ chủ đề và thẻ ghi nhớ SRS",
    keywords: "tu vung toeic vocab flashcard email quang cao thong bao",
    icon: BookOpen,
  },
  {
    view: "toeic-listening",
    title: "Luyện nghe",
    subtitle: "TOEIC · Part 1–4, bẫy câu hỏi WH và Phòng Lab MP3/Tranh cục bộ",
    keywords: "luyen nghe toeic listening audio mp3 part 1 part 2 part 3 part 4 tranh",
    icon: Headphones,
  },
];

function formatEventDateTimeVi(startAtMs: number, allDay: boolean): string {
  const d = new Date(startAtMs);
  const datePart = `${String(d.getDate()).padStart(2, "0")}/${String(
    d.getMonth() + 1
  ).padStart(2, "0")}/${d.getFullYear()}`;
  if (allDay) {
    return `Cả ngày · ${datePart}`;
  }
  const timePart = `${String(d.getHours()).padStart(2, "0")}:${String(
    d.getMinutes()
  ).padStart(2, "0")}`;
  return `${timePart} · ${datePart}`;
}

function firstContentLine(content: string): string {
  const line = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean);
  return line ? line.slice(0, 80) : "Ghi chú trống";
}

function buildDemoIndex(referenceDate: Date): {
  notes: IndexedNote[];
  events: IndexedEvent[];
} {
  const nowMs = referenceDate.getTime();
  const note1 = {
    id: "demo-note-work",
    title: "Lịch làm việc hôm nay",
    content: [
      "09:00 Họp chốt tiến độ team",
      "14h30 Nộp báo cáo tuần",
      "mai 8h sáng Khám răng",
      "Mua 20 cái bánh giá 250k",
    ].join("\n"),
    tags: ["công việc", "hằng ngày"],
  };
  const note2 = {
    id: "demo-note-toeic",
    title: "Kế hoạch ôn tập TOEIC",
    content: [
      "chiều 4h Luyện nghe hội thoại",
      "20:00 Ôn 20 từ vựng mục tiêu 750",
      "Ghi chú: làm tối thiểu 1 bài kiểm tra ngắn cuối tuần",
    ].join("\n"),
    tags: ["toeic", "học tập"],
  };

  const ops1 = computeEventSyncOps(
    note1.id,
    parseNoteScheduleLines(note1.content, referenceDate, []),
    [],
    nowMs
  );
  const ops2 = computeEventSyncOps(
    note2.id,
    parseNoteScheduleLines(note2.content, referenceDate, []),
    [],
    nowMs
  );

  const todayEvening = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
    17,
    0,
    0,
    0
  ).getTime();

  const standalone: IndexedEvent = {
    id: "demo-ev-standalone-1",
    title: "Kiểm tra hộp thư và dọn danh sách việc",
    description: "Sự kiện tạo trực tiếp trên lịch",
    startAt: todayEvening,
    allDay: false,
  };

  const events: IndexedEvent[] = [
    ...ops1.toUpsert.map((ev) => ({
      id: ev.id,
      title: ev.title,
      description: ev.description,
      startAt: ev.startAt,
      allDay: ev.allDay,
    })),
    ...ops2.toUpsert.map((ev) => ({
      id: ev.id,
      title: ev.title,
      description: ev.description,
      startAt: ev.startAt,
      allDay: ev.allDay,
    })),
    standalone,
  ];

  return {
    notes: [note1, note2],
    events,
  };
}

export function CommandPalette({
  open,
  onOpen,
  onClose,
  onNavigate,
  onSelectNote,
  onSelectEvent,
  onCreateNote,
  onCreateEvent,
  onTogglePomodoro,
  onToggleTheme,
  onSelectVocab,
  onSelectProjectTask,
  onSelectProjectResource,
  onCreateProjectTask,
  onCreateProjectResource,
  theme = "light",
}: CommandPaletteProps) {
  const { user, isDemoMode } = useAuth();
  const listboxId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const closedBySelectionRef = useRef(false);
  const fetchSeqRef = useRef(0);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [queryText, setQueryText] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [notes, setNotes] = useState<IndexedNote[]>([]);
  const [events, setEvents] = useState<IndexedEvent[]>([]);
  const [customVocab, setCustomVocab] = useState<IndexedVocab[]>([]);
  const [projectTasks, setProjectTasks] = useState<IndexedProjectTask[]>([]);
  const [projectResources, setProjectResources] = useState<
    IndexedProjectResource[]
  >([]);

  // Unmount guard: invalidate any pending getDocs fetches
  useEffect(() => {
    return () => {
      fetchSeqRef.current += 1;
    };
  }, []);

  // Global Ctrl+K / Cmd+K (and Escape while open) listener (ignores IME composition)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) {
        return;
      }
      if (open && e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        e.key.toLowerCase() === "k"
      ) {
        e.preventDefault();
        if (open) {
          onClose();
        } else {
          onOpen();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, onOpen, open]);

  // Open/close lifecycle: focus management & lazy Firestore fetch
  useEffect(() => {
    if (!open) {
      fetchSeqRef.current += 1;
      setLoadingRemote(false);

      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        const shouldRestore = !closedBySelectionRef.current;
        closedBySelectionRef.current = false;
        if (shouldRestore && previousFocusRef.current?.isConnected) {
          previousFocusRef.current.focus();
        }
        previousFocusRef.current = null;
      }
      return;
    }

    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      closedBySelectionRef.current = false;
      previousFocusRef.current =
        typeof document !== "undefined" &&
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      setQueryText("");
      setActiveIndex(0);
      setRemoteError(null);
      inputRef.current?.focus();
    }

    const seq = ++fetchSeqRef.current;

    if (isDemoMode || !user?.uid || !isFirebaseConfigured()) {
      const nowDate = new Date();
      const demo = buildDemoIndex(nowDate);
      const demoProjects = createDemoProjectsSeed(nowDate);
      setNotes(demo.notes);
      setEvents(demo.events);
      setCustomVocab([]);
      setProjectTasks(
        demoProjects.tasks.map((t) => ({
          id: t.id,
          projectId: t.projectId,
          title: t.title,
          description: t.description,
          stage: t.stage,
          column: t.column,
        }))
      );
      setProjectResources(
        demoProjects.resources.map((r) => ({
          id: r.id,
          projectId: r.projectId,
          title: r.title,
          authors: r.authors,
          year: r.year,
          tags: r.tags,
          takeaway: r.takeaway,
        }))
      );
      setLoadingRemote(false);
      setRemoteError(null);
      return;
    }

    setLoadingRemote(true);
    setRemoteError(null);

    const db = getFirestoreDb();
    const notesQ = query(
      collection(db, "users", user.uid, "notes"),
      orderBy("updatedAt", "desc"),
      limit(100)
    );
    const eventsQ = query(
      collection(db, "users", user.uid, "events"),
      orderBy("startAt", "desc"),
      limit(100)
    );
    const vocabQ = query(
      collection(db, "users", user.uid, "customVocab"),
      orderBy("createdAt", "desc"),
      limit(200)
    );
    const projectTasksQ = query(
      collection(db, "users", user.uid, "projectTasks"),
      orderBy("updatedAt", "desc"),
      limit(100)
    );
    const projectResourcesQ = query(
      collection(db, "users", user.uid, "projectResources"),
      orderBy("updatedAt", "desc"),
      limit(100)
    );

    void Promise.allSettled([
      getDocs(notesQ),
      getDocs(eventsQ),
      getDocs(vocabQ),
      getDocs(projectTasksQ),
      getDocs(projectResourcesQ),
    ]).then(([notesRes, eventsRes, vocabRes, tasksRes, resourcesRes]) => {
      if (fetchSeqRef.current !== seq) {
        return;
      }

      let failedCount = 0;

      if (notesRes.status === "fulfilled") {
        setNotes(
          notesRes.value.docs.map((d) => {
            const raw = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              title: typeof raw.title === "string" ? raw.title : "",
              content: typeof raw.content === "string" ? raw.content : "",
              tags: Array.isArray(raw.tags)
                ? raw.tags.filter((t): t is string => typeof t === "string")
                : [],
            };
          })
        );
      } else {
        failedCount += 1;
      }

      if (eventsRes.status === "fulfilled") {
        setEvents(
          eventsRes.value.docs.map((d) => {
            const raw = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              title: typeof raw.title === "string" ? raw.title : "Sự kiện",
              description:
                typeof raw.description === "string" ? raw.description : "",
              startAt:
                typeof raw.startAt === "number" ? raw.startAt : Date.now(),
              allDay: Boolean(raw.allDay),
            };
          })
        );
      } else {
        failedCount += 1;
      }

      if (vocabRes.status === "fulfilled") {
        const nextCustom: IndexedVocab[] = [];
        for (const d of vocabRes.value.docs) {
          const raw = d.data() as Record<string, unknown>;
          const word = typeof raw.word === "string" ? raw.word.trim() : "";
          const meaningVi =
            typeof raw.meaningVi === "string" ? raw.meaningVi.trim() : "";
          if (!word || !meaningVi) continue;
          nextCustom.push({
            id: d.id,
            word,
            meaningVi,
            tier: "custom",
            topic: typeof raw.topic === "string" ? raw.topic.trim() : "Cá nhân",
          });
        }
        setCustomVocab(nextCustom);
      } else {
        failedCount += 1;
      }

      if (tasksRes.status === "fulfilled") {
        const nextTasks: IndexedProjectTask[] = [];
        for (const d of tasksRes.value.docs) {
          const raw = d.data() as Record<string, unknown>;
          const projectId =
            typeof raw.projectId === "string" ? raw.projectId.trim() : "";
          const title =
            typeof raw.title === "string" ? raw.title.trim() : "";
          if (!projectId || !title) continue;
          const col = VALID_PROJECT_COLUMNS.has(raw.column as ProjectTaskColumn)
            ? (raw.column as ProjectTaskColumn)
            : "idea";
          nextTasks.push({
            id: d.id,
            projectId,
            title,
            description:
              typeof raw.description === "string" ? raw.description : "",
            stage:
              typeof raw.stage === "string" && raw.stage.trim()
                ? raw.stage.trim()
                : null,
            column: col,
          });
        }
        setProjectTasks(nextTasks);
      } else {
        failedCount += 1;
      }

      if (resourcesRes.status === "fulfilled") {
        const nextResources: IndexedProjectResource[] = [];
        for (const d of resourcesRes.value.docs) {
          const raw = d.data() as Record<string, unknown>;
          const projectId =
            typeof raw.projectId === "string" ? raw.projectId.trim() : "";
          const title =
            typeof raw.title === "string" ? raw.title.trim() : "";
          if (!projectId || !title) continue;
          nextResources.push({
            id: d.id,
            projectId,
            title,
            authors:
              typeof raw.authors === "string" && raw.authors.trim()
                ? raw.authors.trim()
                : null,
            year:
              typeof raw.year === "string" && raw.year.trim()
                ? raw.year.trim()
                : null,
            tags: Array.isArray(raw.tags)
              ? raw.tags.filter((t): t is string => typeof t === "string")
              : [],
            takeaway: typeof raw.takeaway === "string" ? raw.takeaway : "",
          });
        }
        setProjectResources(nextResources);
      } else {
        failedCount += 1;
      }

      if (failedCount === 5) {
        setRemoteError("Không thể tải dữ liệu cá nhân để tìm kiếm lúc này.");
      } else if (failedCount > 0) {
        setRemoteError("Một phần dữ liệu cá nhân chưa tải được đầy đủ.");
      }

      setLoadingRemote(false);
    });
  }, [isDemoMode, open, user?.uid]);

  const executeAndClose = useCallback(
    (action: () => void) => {
      closedBySelectionRef.current = true;
      action();
      onClose();
    },
    [onClose]
  );

  const allItems = useMemo<ExecutableCommandItem[]>(() => {
    const navItems: ExecutableCommandItem[] = NAV_COMMANDS.map((nav) => ({
      id: `nav:${nav.view}`,
      group: "nav",
      title: nav.title,
      subtitle: nav.subtitle,
      keywords: nav.keywords,
      icon: nav.icon,
      execute: () => onNavigate(nav.view),
    }));

    const actionItems: ExecutableCommandItem[] = [
      {
        id: "action:new-note",
        group: "action",
        title: "Tạo ghi chú mới",
        subtitle: "Mở Ghi chú & Lịch và tạo ghi chú trống",
        keywords: "tao ghi chu moi them note",
        icon: Plus,
        execute: () => onCreateNote(),
      },
      {
        id: "action:new-event",
        group: "action",
        title: "Thêm sự kiện lịch",
        subtitle: "Mở hộp thoại tạo sự kiện lịch mới",
        keywords: "them su kien lich moi tao event",
        icon: CalendarDays,
        execute: () => onCreateEvent(),
      },
      {
        id: "action:new-project-task",
        group: "action",
        title: "Thêm việc đồ án mới",
        subtitle: "Mở bảng Kanban Dự án và tạo đầu việc mới",
        keywords: "them viec do an moi du an kanban cong viec milestone",
        icon: Plus,
        execute: () =>
          onCreateProjectTask
            ? onCreateProjectTask()
            : onNavigate("work-projects"),
      },
      {
        id: "action:new-project-resource",
        group: "action",
        title: "Lưu tài liệu tham khảo",
        subtitle: "Mở kho Tài liệu & Trích dẫn để lưu nguồn mới",
        keywords: "luu tai lieu tham khao trich dan ieee apa du an",
        icon: BookOpen,
        execute: () =>
          onCreateProjectResource
            ? onCreateProjectResource()
            : onNavigate("work-projects"),
      },
      {
        id: "action:toggle-pomodoro",
        group: "action",
        title: "Bật / Tạm dừng Pomodoro",
        subtitle: "Điều khiển đồng hồ tập trung trên thanh tiêu đề",
        keywords: "bat tam dung pomodoro dong ho tap trung timer",
        icon: Timer,
        execute: () => onTogglePomodoro(),
      },
      {
        id: "action:toggle-theme",
        group: "action",
        title: "Chuyển giao diện Sáng / Tối",
        subtitle:
          theme === "dark"
            ? "Đang dùng giao diện Tối · Bấm để chuyển sang Sáng"
            : "Đang dùng giao diện Sáng · Bấm để chuyển sang Tối",
        keywords: "chuyen giao dien sang toi theme dark light",
        icon: theme === "dark" ? Sun : Moon,
        execute: () => onToggleTheme(),
      },
    ];

    const noteItems: ExecutableCommandItem[] = notes.map((note) => ({
      id: `note:${note.id}`,
      group: "note",
      title: note.title.trim() || "Ghi chú không tiêu đề",
      subtitle:
        note.tags.length > 0
          ? `${firstContentLine(note.content)} · #${note.tags.join(" #")}`
          : firstContentLine(note.content),
      keywords: `${note.content} ${note.tags.join(" ")}`,
      icon: FileText,
      execute: () => onSelectNote(note.id),
    }));

    const eventItems: ExecutableCommandItem[] = events.map((ev) => ({
      id: `event:${ev.id}`,
      group: "event",
      title: ev.title,
      subtitle: ev.description
        ? `${formatEventDateTimeVi(ev.startAt, ev.allDay)} · ${ev.description}`
        : formatEventDateTimeVi(ev.startAt, ev.allDay),
      keywords: ev.description,
      icon: CalendarDays,
      execute: () => onSelectEvent(ev.startAt),
    }));

    const vocabItems: ExecutableCommandItem[] = [
      ...TOEIC_STARTER_VOCAB.map((word) => ({
        id: `vocab:${word.id}`,
        group: "vocab" as const,
        title: word.word,
        subtitle: `${word.meaningVi} · Mốc ${
          word.tier === 900 ? "900+" : word.tier
        }`,
        keywords: `${word.topic} ${word.pos} ${word.meaningVi}`,
        icon: BookOpen,
        execute: () => onSelectVocab(word.tier, word.word),
      })),
      ...customVocab.map((word) => ({
        id: `vocab-custom:${word.id}`,
        group: "vocab" as const,
        title: word.word,
        subtitle: `${word.meaningVi} · Từ của tôi`,
        keywords: `${word.topic} ${word.meaningVi}`,
        icon: BookOpen,
        execute: () => onSelectVocab("custom", word.word),
      })),
    ];

    const projectItems: ExecutableCommandItem[] = [
      ...projectTasks.map((task) => {
        const columnLabel = PROJECT_COLUMN_LABELS[task.column] ?? "Ý tưởng";
        const metaParts = [columnLabel];
        if (task.stage) {
          metaParts.push(task.stage);
        }
        if (task.description.trim()) {
          metaParts.push(task.description.trim().slice(0, 60));
        }
        return {
          id: `proj-task:${task.id}`,
          group: "project" as const,
          title: task.title,
          subtitle: metaParts.join(" · "),
          keywords: `${task.description} ${task.stage ?? ""} ${columnLabel} du an kanban`,
          icon: ListChecks,
          execute: () =>
            onSelectProjectTask
              ? onSelectProjectTask(task.projectId, task.id)
              : onNavigate("work-projects"),
        };
      }),
      ...projectResources.map((res) => {
        const authorYear = res.authors
          ? res.year
            ? `${res.authors} (${res.year})`
            : res.authors
          : res.year ?? "Tài liệu tham khảo";
        const subtitle =
          res.tags.length > 0
            ? `${authorYear} · #${res.tags.join(" #")}`
            : authorYear;
        return {
          id: `proj-res:${res.id}`,
          group: "project" as const,
          title: res.title,
          subtitle,
          keywords: `${res.authors ?? ""} ${res.year ?? ""} ${res.takeaway} ${res.tags.join(" ")} tai lieu trich dan ieee apa`,
          icon: BookOpen,
          execute: () =>
            onSelectProjectResource
              ? onSelectProjectResource(res.projectId, res.id)
              : onNavigate("work-projects"),
        };
      }),
    ];

    return [
      ...navItems,
      ...actionItems,
      ...projectItems,
      ...noteItems,
      ...eventItems,
      ...vocabItems,
    ];
  }, [
    customVocab,
    events,
    notes,
    onCreateEvent,
    onCreateNote,
    onCreateProjectResource,
    onCreateProjectTask,
    onNavigate,
    onSelectEvent,
    onSelectNote,
    onSelectProjectResource,
    onSelectProjectTask,
    onSelectVocab,
    onTogglePomodoro,
    onToggleTheme,
    projectResources,
    projectTasks,
    theme,
  ]);

  const filteredItems = useMemo(
    () => filterCommandItems(allItems, queryText, 7),
    [allItems, queryText]
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [queryText]);

  useEffect(() => {
    if (filteredItems.length === 0) {
      setActiveIndex(0);
      return;
    }
    setActiveIndex((prev) => (prev >= filteredItems.length ? 0 : prev));
  }, [filteredItems.length]);

  useEffect(() => {
    optionRefs.current[activeIndex]?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex]);

  const groupedSections = useMemo(() => {
    const sections: Array<{
      group: CommandGroup;
      entries: Array<{ item: ExecutableCommandItem; flatIndex: number }>;
    }> = [];

    filteredItems.forEach((item, flatIndex) => {
      const last = sections[sections.length - 1];
      if (!last || last.group !== item.group) {
        sections.push({
          group: item.group,
          entries: [{ item, flatIndex }],
        });
      } else {
        last.entries.push({ item, flatIndex });
      }
    });

    return sections;
  }, [filteredItems]);

  if (!open) {
    return null;
  }

  const activeItem = filteredItems[activeIndex] ?? null;

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) {
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (filteredItems.length > 0) {
        setActiveIndex((prev) => (prev + 1) % filteredItems.length);
      }
      return;
    }

    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (filteredItems.length > 0) {
        setActiveIndex(
          (prev) => (prev - 1 + filteredItems.length) % filteredItems.length
        );
      }
      return;
    }

    if (e.key === "Enter" && activeItem) {
      e.preventDefault();
      executeAndClose(activeItem.execute);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-3 pt-[calc(1rem+env(safe-area-inset-top))] sm:px-4 sm:pt-[12vh]">
      <div
        className="fixed inset-0 bg-black/45"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Tìm kiếm nhanh"
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) {
            return;
          }
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          }
        }}
        className="ui-card relative z-10 flex max-h-[84dvh] w-full max-w-xl flex-col overflow-hidden shadow-xl sm:max-h-[72vh]"
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border)] px-3.5 py-2.5">
          <Search
            className="h-4 w-4 shrink-0 text-[var(--text-subtle)]"
            strokeWidth={1.7}
          />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={true}
            aria-controls={listboxId}
            aria-activedescendant={
              activeItem ? `${listboxId}-${activeItem.id}` : undefined
            }
            aria-label="Tìm nhanh trang, dự án, thao tác, ghi chú, sự kiện hoặc từ vựng"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Tìm trang, dự án, ghi chú, sự kiện, từ vựng TOEIC..."
            className="w-full bg-transparent text-base text-[var(--text)] placeholder:text-[var(--text-subtle)] focus:outline-none sm:text-sm"
          />
          {loadingRemote && (
            <Loader2
              className="h-4 w-4 shrink-0 animate-spin text-[var(--text-subtle)]"
              strokeWidth={1.7}
            />
          )}
          {queryText && (
            <button
              type="button"
              onClick={() => {
                setQueryText("");
                inputRef.current?.focus();
              }}
              aria-label="Xóa từ khóa tìm kiếm"
              className="ui-btn-ghost h-6 w-6 shrink-0 p-0"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.7} />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng tìm kiếm nhanh"
            className="ui-btn-ghost h-8 px-2 font-mono text-[11px] text-[var(--text-subtle)] sm:h-7"
          >
            Esc
          </button>
        </div>

        {remoteError && (
          <div
            role="alert"
            className="border-b border-[var(--border)] px-3.5 py-2 text-[11px] text-[var(--status-warn)]"
          >
            {remoteError}
          </div>
        )}

        <div
          id={listboxId}
          role="listbox"
          aria-label="Kết quả tìm kiếm nhanh"
          className="flex-1 overflow-y-auto p-2"
        >
          {groupedSections.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-[var(--text-muted)]">
              Không tìm thấy mục nào phù hợp với &ldquo;{queryText.trim()}&rdquo;.
            </div>
          ) : (
            <div className="space-y-3">
              {groupedSections.map((section) => (
                <div key={section.group}>
                  <div className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-subtle)]">
                    {GROUP_LABELS[section.group]}
                  </div>
                  <div className="space-y-0.5">
                    {section.entries.map(({ item, flatIndex }) => {
                      const Icon = item.icon;
                      const isSelected = flatIndex === activeIndex;
                      return (
                        <button
                          key={item.id}
                          ref={(el) => {
                            optionRefs.current[flatIndex] = el;
                          }}
                          id={`${listboxId}-${item.id}`}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onMouseEnter={() => setActiveIndex(flatIndex)}
                          onClick={() => executeAndClose(item.execute)}
                          className={`flex w-full items-center justify-between gap-3 rounded-lg border px-2.5 py-2.5 text-left text-xs transition-colors sm:py-2 ${
                            isSelected
                              ? "border-[var(--border-strong)] bg-[var(--surface-muted)] text-[var(--text)]"
                              : "border-transparent text-[var(--text-muted)] hover:bg-[var(--surface-muted)]/60"
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <Icon
                              className="h-4 w-4 shrink-0 text-[var(--text-subtle)]"
                              strokeWidth={1.7}
                            />
                            <div className="min-w-0">
                              <div className="truncate font-medium text-[var(--text)]">
                                {item.title}
                              </div>
                              {item.subtitle && (
                                <div className="truncate text-[11px] text-[var(--text-subtle)]">
                                  {item.subtitle}
                                </div>
                              )}
                            </div>
                          </div>

                          {isSelected && (
                            <CornerDownLeft
                              className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]"
                              strokeWidth={1.7}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="hidden items-center justify-between border-t border-[var(--border)] bg-[var(--surface-muted)]/50 px-3.5 py-2 text-[11px] text-[var(--text-subtle)] sm:flex">
          <span>Dùng ↑ ↓ để chọn · Enter để mở</span>
          <span className="font-mono">Ctrl K</span>
        </div>
      </div>
    </div>
  );
}
