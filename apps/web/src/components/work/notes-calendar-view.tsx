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
  Bell,
  BellOff,
  Calendar as CalendarIcon,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  ListTodo,
  Loader2,
  Pencil,
  Pin,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { collection, onSnapshot, orderBy, query } from "firebase/firestore";
import { useAuth } from "@/components/auth/auth-provider";
import { buildGoogleCalendarUrl, exportEventsToIcs } from "@/lib/calendar/export";
import {
  expandEventsForRange,
  formatRecurrenceLabelVi,
  type ExpandedCalendarOccurrence,
} from "@/lib/calendar/recurrence";
import { findDueReminders } from "@/lib/calendar/reminders";
import { getFirestoreDb, isFirebaseConfigured } from "@/lib/firebase/client";
import {
  appendChecklistLine,
  parseChecklistItems,
  toggleChecklistLine,
} from "@/lib/notes/checklist";
import {
  computeEventSyncOps,
  deleteCalendarEvent,
  deleteNoteWithCalendarBatch,
  saveNoteWithCalendarBatch,
  saveStandaloneEvent,
} from "@/lib/notes/sync";
import { parseNoteScheduleLines } from "@/lib/notes/time-parser";
import type {
  CalendarEventDoc,
  EventRecurrence,
  NoteDoc,
  ParsedScheduleLine,
  RecurrenceFrequency,
  ReminderMinutes,
} from "@/types/domain";

export interface NotesCalendarViewProps {
  onTodayEventCountChange?: (count: number) => void;
  initialSelectedNoteId?: string | null;
  initialSelectedDateMs?: number | null;
  pendingAction?: "new-note" | "new-event" | null;
  navigationToken?: number;
}

type CalendarMode = "month" | "week" | "agenda";
type MobilePane = "notes" | "calendar";
type RecurrenceChoice = "none" | RecurrenceFrequency;

interface EventFormState {
  editingEvent: CalendarEventDoc | null;
  title: string;
  dateStr: string;
  allDay: boolean;
  startTimeStr: string;
  endTimeStr: string;
  reminderMinutes: ReminderMinutes;
  recurrenceFreq: RecurrenceChoice;
  recurrenceWeekdays: number[];
  recurrenceMonthDay: number;
  recurrenceInterval: number;
  recurrenceUntil: number | null;
  description: string;
}

const WEEKDAY_LABELS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

const WEEKDAY_PILL_OPTIONS: Array<{ day: number; label: string }> = [
  { day: 1, label: "T2" },
  { day: 2, label: "T3" },
  { day: 3, label: "T4" },
  { day: 4, label: "T5" },
  { day: 5, label: "T6" },
  { day: 6, label: "T7" },
  { day: 0, label: "CN" },
];

const RECURRENCE_OPTIONS: Array<{ value: RecurrenceChoice; label: string }> = [
  { value: "none", label: "Không lặp" },
  { value: "daily", label: "Hàng ngày" },
  { value: "weekdays", label: "Thứ 2 – Thứ 6" },
  { value: "weekly", label: "Hàng tuần" },
  { value: "monthly", label: "Hàng tháng" },
];

const REMINDER_OPTIONS: Array<{ value: ReminderMinutes; label: string }> = [
  { value: 0, label: "Đúng giờ" },
  { value: 5, label: "5 phút" },
  { value: 10, label: "10 phút" },
  { value: 15, label: "15 phút" },
  { value: 30, label: "30 phút" },
  { value: null, label: "Tắt" },
];

function parseClockTimeInput(
  raw: string
): { hours: number; minutes: number } | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const hours = Number.parseInt(match[1], 10);
  const minutes = Number.parseInt(match[2], 10);
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return null;
  }
  return { hours, minutes };
}

/**
 * Validates event modal date string (YYYY-MM-DD with calendar roundtrip) and optional start/end times.
 */
export function validateEventScheduleInput(params: {
  dateStr: string;
  allDay: boolean;
  startTimeStr: string;
  endTimeStr: string;
}):
  | { ok: true; startAtMs: number; endAtMs: number | null }
  | { ok: false; error: string } {
  const dateMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(params.dateStr.trim());
  if (!dateMatch) {
    return { ok: false, error: "Ngày không hợp lệ." };
  }
  const year = Number.parseInt(dateMatch[1], 10);
  const month = Number.parseInt(dateMatch[2], 10);
  const day = Number.parseInt(dateMatch[3], 10);
  const dateProbe = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    year < 1970 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    dateProbe.getFullYear() !== year ||
    dateProbe.getMonth() !== month - 1 ||
    dateProbe.getDate() !== day
  ) {
    return { ok: false, error: "Ngày không hợp lệ." };
  }

  if (params.allDay) {
    return {
      ok: true,
      startAtMs: new Date(year, month - 1, day, 0, 0, 0, 0).getTime(),
      endAtMs: null,
    };
  }

  const startParsed = parseClockTimeInput(params.startTimeStr);
  if (!startParsed) {
    return { ok: false, error: "Giờ bắt đầu không hợp lệ." };
  }
  const startAtMs = new Date(
    year,
    month - 1,
    day,
    startParsed.hours,
    startParsed.minutes,
    0,
    0
  ).getTime();

  let endAtMs: number | null = null;
  if (params.endTimeStr.trim()) {
    const endParsed = parseClockTimeInput(params.endTimeStr);
    if (!endParsed) {
      return { ok: false, error: "Giờ kết thúc không hợp lệ." };
    }
    endAtMs = new Date(
      year,
      month - 1,
      day,
      endParsed.hours,
      endParsed.minutes,
      0,
      0
    ).getTime();
    if (endAtMs < startAtMs) {
      return {
        ok: false,
        error: "Giờ kết thúc phải sau hoặc bằng giờ bắt đầu.",
      };
    }
  }

  return { ok: true, startAtMs, endAtMs };
}

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

function endOfLocalDayMs(date: Date): number {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    23,
    59,
    59,
    999
  ).getTime();
}

function parseDateStrLocal(dateStr: string): Date | null {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(dateStr.trim());
  if (!m) return null;
  const year = Number.parseInt(m[1], 10);
  const month = Number.parseInt(m[2], 10);
  const day = Number.parseInt(m[3], 10);
  const probe = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    probe.getFullYear() !== year ||
    probe.getMonth() !== month - 1 ||
    probe.getDate() !== day
  ) {
    return null;
  }
  return probe;
}

function groupOccurrencesByDay(
  occurrences: ExpandedCalendarOccurrence[]
): Map<string, ExpandedCalendarOccurrence[]> {
  const map = new Map<string, ExpandedCalendarOccurrence[]>();
  for (const occ of occurrences) {
    const key = toDayKey(new Date(occ.occurrenceStartAt));
    const list = map.get(key) ?? [];
    list.push(occ);
    map.set(key, list);
  }
  for (const list of map.values()) {
    list.sort((a, b) => {
      if (a.masterEvent.allDay !== b.masterEvent.allDay) {
        return a.masterEvent.allDay ? -1 : 1;
      }
      return a.occurrenceStartAt - b.occurrenceStartAt;
    });
  }
  return map;
}

function addDays(date: Date, delta: number): Date {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + delta,
    0,
    0,
    0,
    0
  );
}

function toDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatDateVi(date: Date): string {
  const d = String(date.getDate()).padStart(2, "0");
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const y = date.getFullYear();
  return `${d}/${m}/${y}`;
}

function formatShortDateVi(date: Date): string {
  const d = String(date.getDate()).padStart(2, "0");
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${d}/${m}`;
}

function formatTimeHHMM(ms: number): string {
  const date = new Date(ms);
  return `${String(date.getHours()).padStart(2, "0")}:${String(
    date.getMinutes()
  ).padStart(2, "0")}`;
}

function getMondayOfWeek(date: Date): Date {
  const clean = startOfLocalDay(date);
  const jsDay = clean.getDay(); // 0 (Sun) .. 6 (Sat)
  const diffToMonday = jsDay === 0 ? -6 : 1 - jsDay;
  return addDays(clean, diffToMonday);
}

function buildMonthGrid(anchorMonth: Date): Date[] {
  const firstOfMonth = new Date(
    anchorMonth.getFullYear(),
    anchorMonth.getMonth(),
    1
  );
  const gridStart = getMondayOfWeek(firstOfMonth);
  const days: Date[] = [];
  for (let i = 0; i < 42; i += 1) {
    days.push(addDays(gridStart, i));
  }
  return days;
}

function formatWeekdayShortVi(date: Date): string {
  const day = date.getDay();
  return day === 0 ? "CN" : `T${day + 1}`;
}

function formatRelativeDayPrefix(date: Date, referenceDate: Date): string {
  const todayKey = toDayKey(referenceDate);
  const tomorrowKey = toDayKey(addDays(referenceDate, 1));
  const targetKey = toDayKey(date);
  if (targetKey === todayKey) return "Hôm nay";
  if (targetKey === tomorrowKey) {
    return `Ngày mai (${formatWeekdayShortVi(date)}, ${formatShortDateVi(date)})`;
  }
  return `${formatWeekdayShortVi(date)}, ${formatShortDateVi(date)}`;
}

function formatReminderLabel(minutes: ReminderMinutes): string {
  if (minutes === null) return "Tắt nhắc";
  if (minutes === 0) return "Đúng giờ";
  return `${minutes} phút`;
}

function makeClientId(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now()}_${rand}`;
}

function sortNotes(notes: NoteDoc[]): NoteDoc[] {
  return [...notes].sort((a, b) => {
    if (a.pinned !== b.pinned) {
      return a.pinned ? -1 : 1;
    }
    return b.updatedAt - a.updatedAt;
  });
}

function sortEvents(events: CalendarEventDoc[]): CalendarEventDoc[] {
  return [...events].sort((a, b) => {
    if (a.allDay !== b.allDay && toDayKey(new Date(a.startAt)) === toDayKey(new Date(b.startAt))) {
      return a.allDay ? -1 : 1;
    }
    return a.startAt - b.startAt;
  });
}

function updateIgnoredLineKeys(
  existingKeys: string[],
  content: string,
  referenceDate: Date,
  targetKey: string,
  mute: boolean
): string[] {
  const base = existingKeys.filter((k) => k !== targetKey);
  const next = mute ? [...base, targetKey] : base;
  const deduped = Array.from(new Set(next));
  if (deduped.length <= 50) {
    return deduped;
  }
  const liveKeys = new Set(
    parseNoteScheduleLines(content, referenceDate, []).map((l) => l.lineKey)
  );
  const relevant = deduped.filter((k) => k === targetKey || liveKeys.has(k));
  return relevant.slice(-50);
}

function createDemoSeedData(referenceDate: Date): {
  notes: NoteDoc[];
  events: CalendarEventDoc[];
} {
  const nowMs = referenceDate.getTime();
  const note1: NoteDoc = {
    id: "demo-note-work",
    title: "Lịch làm việc hôm nay",
    content: [
      "09:00 Họp chốt tiến độ team",
      "14h30 Nộp báo cáo tuần",
      "mai 8h sáng Khám răng",
      "Mua 20 cái bánh giá 250k",
    ].join("\n"),
    tags: ["công việc", "hằng ngày"],
    pinned: true,
    ignoredLineKeys: [],
    createdAt: nowMs - 3_600_000,
    updatedAt: nowMs - 1_200_000,
  };

  const note2: NoteDoc = {
    id: "demo-note-toeic",
    title: "Kế hoạch ôn tập TOEIC",
    content: [
      "chiều 4h Luyện nghe hội thoại",
      "20:00 Ôn 20 từ vựng mục tiêu 750",
      "Ghi chú: làm tối thiểu 1 bài kiểm tra ngắn cuối tuần",
    ].join("\n"),
    tags: ["toeic", "học tập"],
    pinned: false,
    ignoredLineKeys: [],
    createdAt: nowMs - 7_200_000,
    updatedAt: nowMs - 2_400_000,
  };

  const ops1 = computeEventSyncOps(
    note1.id,
    parseNoteScheduleLines(note1.content, referenceDate, note1.ignoredLineKeys),
    [],
    note1.createdAt
  );
  const ops2 = computeEventSyncOps(
    note2.id,
    parseNoteScheduleLines(note2.content, referenceDate, note2.ignoredLineKeys),
    [],
    note2.createdAt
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

  const standaloneEvent: CalendarEventDoc = {
    id: "demo-ev-standalone-1",
    title: "Kiểm tra hộp thư và dọn danh sách việc",
    description: "Sự kiện tạo trực tiếp trên lịch",
    startAt: todayEvening,
    endAt: null,
    allDay: false,
    color: "#18181b",
    reminderMinutes: 10,
    sourceNoteId: null,
    sourceLineKey: null,
    autoDetected: false,
    createdAt: nowMs - 1_800_000,
    updatedAt: nowMs - 1_800_000,
  };

  return {
    notes: sortNotes([note1, note2]),
    events: sortEvents([...ops1.toUpsert, ...ops2.toUpsert, standaloneEvent]),
  };
}

function normalizeNoteSnapshot(id: string, raw: Record<string, unknown>): NoteDoc {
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
    createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : Date.now(),
  };
}

function normalizeRecurrenceSnapshot(raw: unknown): EventRecurrence | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const freq = obj.freq;
  if (
    freq !== "daily" &&
    freq !== "weekly" &&
    freq !== "weekdays" &&
    freq !== "monthly"
  ) {
    return null;
  }

  const rawInterval = typeof obj.interval === "number" ? obj.interval : 1;
  const interval = Number.isFinite(rawInterval)
    ? Math.min(12, Math.max(1, Math.round(rawInterval)))
    : 1;

  const rec: EventRecurrence = { freq, interval };

  if (Array.isArray(obj.byWeekday)) {
    const days = Array.from(
      new Set(
        obj.byWeekday.filter(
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
    typeof obj.byMonthDay === "number" &&
    Number.isInteger(obj.byMonthDay) &&
    obj.byMonthDay >= 1 &&
    obj.byMonthDay <= 31
  ) {
    rec.byMonthDay = obj.byMonthDay;
  }

  if (
    typeof obj.until === "number" &&
    Number.isFinite(obj.until) &&
    obj.until >= 0
  ) {
    rec.until = obj.until;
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
    startAt: typeof raw.startAt === "number" ? raw.startAt : Date.now(),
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
    createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : Date.now(),
  };
}

export function NotesCalendarView({
  onTodayEventCountChange,
  initialSelectedNoteId,
  initialSelectedDateMs,
  pendingAction,
  navigationToken,
}: NotesCalendarViewProps) {
  const { user, isDemoMode } = useAuth();
  const modalTitleId = useId();
  const modalTitleInputRef = useRef<HTMLInputElement | null>(null);
  const noteContentTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const focusContentEndRef = useRef(false);
  const blobUrlsToRevokeRef = useRef<Set<string>>(new Set());
  const revokeTimersRef = useRef<Set<number>>(new Set());
  const handledNavTokenRef = useRef<number>(0);
  const pendingNavRef = useRef<{
    noteId: string | null;
    action: "new-note" | "new-event" | null;
    targetDate: Date | null;
  } | null>(null);

  const [todayDate, setTodayDate] = useState<Date>(() =>
    startOfLocalDay(new Date())
  );
  const [notes, setNotes] = useState<NoteDoc[]>([]);
  const [events, setEvents] = useState<CalendarEventDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [notesLoadError, setNotesLoadError] = useState<string | null>(null);
  const [eventsLoadError, setEventsLoadError] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);

  // Notes pane state
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [draftTitle, setDraftTitle] = useState("");
  const [draftContent, setDraftContent] = useState("");
  const [draftTags, setDraftTags] = useState<string[]>([]);
  const [draftPinned, setDraftPinned] = useState(false);
  const [draftIgnoredKeys, setDraftIgnoredKeys] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [dirtyNote, setDirtyNote] = useState(false);
  const [savingNote, setSavingNote] = useState(false);

  // Calendar pane state
  const [mobilePane, setMobilePane] = useState<MobilePane>("notes");
  const [calendarMode, setCalendarMode] = useState<CalendarMode>("month");
  const [selectedDate, setSelectedDate] = useState<Date>(() =>
    startOfLocalDay(new Date())
  );
  const [viewMonth, setViewMonth] = useState<Date>(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  );

  // Reminders state
  const firedReminderIdsRef = useRef<Set<string>>(new Set());
  const [activeReminders, setActiveReminders] = useState<CalendarEventDoc[]>(
    []
  );
  const [browserNotifyEnabled, setBrowserNotifyEnabled] = useState<boolean>(
    () =>
      typeof window !== "undefined" &&
      "Notification" in window &&
      Notification.permission === "granted"
  );
  const [notifyHint, setNotifyHint] = useState<string | null>(null);

  // Event modal state
  const [eventModal, setEventModal] = useState<EventFormState | null>(null);
  const [eventModalError, setEventModalError] = useState<string | null>(null);
  const [savingEvent, setSavingEvent] = useState(false);

  // Cache of latest known events (to preserve immutable createdAt across rapid saves)
  const knownEventsByIdRef = useRef<Map<string, CalendarEventDoc>>(new Map());
  const eventsRef = useRef<CalendarEventDoc[]>([]);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const onTodayCountRef = useRef(onTodayEventCountChange);

  useEffect(() => {
    eventsRef.current = events;
  }, [events]);

  useEffect(() => {
    onTodayCountRef.current = onTodayEventCountChange;
  }, [onTodayEventCountChange]);

  useEffect(() => {
    const urls = blobUrlsToRevokeRef.current;
    const timers = revokeTimersRef.current;
    return () => {
      for (const timerId of timers) {
        window.clearTimeout(timerId);
      }
      timers.clear();
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  const loadNoteIntoDraft = useCallback((note: NoteDoc | null) => {
    if (!note) {
      setDraftTitle("");
      setDraftContent("");
      setDraftTags([]);
      setDraftPinned(false);
      setDraftIgnoredKeys([]);
      setTagInput("");
      setDirtyNote(false);
      return;
    }
    setDraftTitle(note.title);
    setDraftContent(note.content);
    setDraftTags(note.tags);
    setDraftPinned(note.pinned);
    setDraftIgnoredKeys(note.ignoredLineKeys);
    setTagInput("");
    setDirtyNote(false);
  }, []);

  // Load either Demo Seed or Real-time Firestore Subscriptions
  useEffect(() => {
    if (isDemoMode) {
      const seed = createDemoSeedData(new Date());
      setNotes(seed.notes);
      setEvents(seed.events);
      knownEventsByIdRef.current = new Map(
        seed.events.map((ev) => [ev.id, ev])
      );
      const initialNote = seed.notes[0] ?? null;
      setSelectedNoteId(initialNote?.id ?? null);
      loadNoteIntoDraft(initialNote);
      setLoading(false);
      setNotesLoadError(null);
      setEventsLoadError(null);
      setMutationError(null);
      return;
    }

    if (!user?.uid || !isFirebaseConfigured()) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setNotesLoadError(null);
    setEventsLoadError(null);
    setMutationError(null);

    const db = getFirestoreDb();
    const notesQuery = query(
      collection(db, "users", user.uid, "notes"),
      orderBy("updatedAt", "desc")
    );
    const eventsQuery = query(
      collection(db, "users", user.uid, "events"),
      orderBy("startAt", "asc")
    );

    let notesReady = false;
    let eventsReady = false;

    const unsubNotes = onSnapshot(
      notesQuery,
      (snap) => {
        const nextNotes = sortNotes(
          snap.docs.map((d) =>
            normalizeNoteSnapshot(d.id, d.data() as Record<string, unknown>)
          )
        );
        setNotes(nextNotes);
        notesReady = true;
        if (eventsReady) setLoading(false);
        setNotesLoadError(null);
      },
      () => {
        setLoading(false);
        setNotesLoadError(
          "Không thể tải danh sách ghi chú lúc này. Vui lòng thử lại."
        );
      }
    );

    const unsubEvents = onSnapshot(
      eventsQuery,
      (snap) => {
        const nextEvents = sortEvents(
          snap.docs.map((d) =>
            normalizeEventSnapshot(d.id, d.data() as Record<string, unknown>)
          )
        );
        knownEventsByIdRef.current = new Map(
          nextEvents.map((ev) => [ev.id, ev])
        );
        setEvents(nextEvents);
        eventsReady = true;
        if (notesReady) setLoading(false);
        setEventsLoadError(null);
      },
      () => {
        setLoading(false);
        setEventsLoadError(
          "Không thể đồng bộ dữ liệu lịch lúc này. Vui lòng thử lại."
        );
      }
    );

    return () => {
      unsubNotes();
      unsubEvents();
    };
  }, [isDemoMode, loadNoteIntoDraft, user?.uid]);

  // Keep draft synced when notes list loads or selected note disappears
  useEffect(() => {
    if (notes.length === 0) {
      if (selectedNoteId !== null) {
        setSelectedNoteId(null);
        loadNoteIntoDraft(null);
      }
      return;
    }
    const current = selectedNoteId
      ? notes.find((n) => n.id === selectedNoteId) ?? null
      : null;
    if (!current) {
      setSelectedNoteId(notes[0].id);
      loadNoteIntoDraft(notes[0]);
    }
  }, [loadNoteIntoDraft, notes, selectedNoteId]);

  // Refresh todayDate periodically in case tab stays open past midnight
  useEffect(() => {
    const timer = window.setInterval(() => {
      const fresh = startOfLocalDay(new Date());
      setTodayDate((prev) =>
        toDayKey(prev) === toDayKey(fresh) ? prev : fresh
      );
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Emit today's event count to AppShell sidebar badge
  const todayKey = useMemo(() => toDayKey(todayDate), [todayDate]);
  const todayEventCount = useMemo(() => {
    const startMs = startOfLocalDay(todayDate).getTime();
    const endMs = endOfLocalDayMs(todayDate);
    return expandEventsForRange(events, startMs, endMs).length;
  }, [events, todayDate]);

  useEffect(() => {
    onTodayCountRef.current?.(todayEventCount);
  }, [todayEventCount]);

  // Poll reminders every 30s (and immediately when events list updates)
  const checkReminders = useCallback(() => {
    const due = findDueReminders(
      events,
      new Date(),
      firedReminderIdsRef.current
    );
    if (due.length === 0) return;

    for (const ev of due) {
      firedReminderIdsRef.current.add(ev.id);
      if (
        browserNotifyEnabled &&
        typeof window !== "undefined" &&
        "Notification" in window &&
        Notification.permission === "granted"
      ) {
        try {
          new Notification(ev.title, {
            body: ev.allDay
              ? `Cả ngày · ${formatDateVi(new Date(ev.startAt))}`
              : `${formatTimeHHMM(ev.startAt)} · ${formatDateVi(
                  new Date(ev.startAt)
                )}`,
          });
        } catch {
          // Ignore browser notification runtime blocks in restricted environments.
        }
      }
    }

    setActiveReminders((prev) => {
      const existingIds = new Set(prev.map((item) => item.id));
      const added = due.filter((item) => !existingIds.has(item.id));
      return added.length > 0 ? [...prev, ...added] : prev;
    });
  }, [browserNotifyEnabled, events]);

  useEffect(() => {
    checkReminders();
    const timer = window.setInterval(checkReminders, 30_000);
    return () => window.clearInterval(timer);
  }, [checkReminders]);

  // Modal keyboard & initial focus lifecycle
  const isEventModalOpen = eventModal !== null;
  useEffect(() => {
    if (!isEventModalOpen) return;
    const focusTimer = window.setTimeout(() => {
      modalTitleInputRef.current?.focus();
    }, 10);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setEventModal(null);
        setEventModalError(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isEventModalOpen]);

  const selectedNote = useMemo(
    () => notes.find((n) => n.id === selectedNoteId) ?? null,
    [notes, selectedNoteId]
  );

  const parsedLines = useMemo<ParsedScheduleLine[]>(() => {
    if (!selectedNote && !draftContent.trim()) {
      return [];
    }
    return parseNoteScheduleLines(
      draftContent,
      todayDate,
      draftIgnoredKeys
    );
  }, [draftContent, draftIgnoredKeys, selectedNote, todayDate]);

  const checklistItems = useMemo(
    () => parseChecklistItems(draftContent),
    [draftContent]
  );

  const completedChecklistCount = useMemo(
    () => checklistItems.filter((item) => item.checked).length,
    [checklistItems]
  );

  useEffect(() => {
    if (!focusContentEndRef.current) return;
    focusContentEndRef.current = false;
    const el = noteContentTextareaRef.current;
    if (el) {
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    }
  }, [draftContent]);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.content.toLowerCase().includes(q) ||
        n.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [notes, searchQuery]);

  const persistNoteSnapshot = useCallback(
    async (noteToSave: NoteDoc): Promise<boolean> => {
      const referenceDate = new Date();
      setMutationError(null);

      if (isDemoMode) {
        const nowMs = Date.now();
        const savedNote: NoteDoc = {
          ...noteToSave,
          title: noteToSave.title.slice(0, 200),
          content: noteToSave.content.slice(0, 50000),
          updatedAt: nowMs,
        };
        const existingLinked = Array.from(
          knownEventsByIdRef.current.values()
        ).filter((ev) => ev.sourceNoteId === savedNote.id);
        const parsed = parseNoteScheduleLines(
          savedNote.content,
          referenceDate,
          savedNote.ignoredLineKeys
        );
        const { toUpsert, toDeleteIds } = computeEventSyncOps(
          savedNote.id,
          parsed,
          existingLinked,
          nowMs
        );
        const deleteSet = new Set(toDeleteIds);

        setNotes((prev) => {
          const exists = prev.some((n) => n.id === savedNote.id);
          const next = exists
            ? prev.map((n) => (n.id === savedNote.id ? savedNote : n))
            : [savedNote, ...prev];
          return sortNotes(next);
        });

        setEvents((prev) => {
          const remaining = prev.filter(
            (ev) => !deleteSet.has(ev.id) && !toUpsert.some((u) => u.id === ev.id)
          );
          const merged = sortEvents([...remaining, ...toUpsert]);
          knownEventsByIdRef.current = new Map(merged.map((ev) => [ev.id, ev]));
          return merged;
        });

        setDirtyNote(false);
        return true;
      }

      if (!user?.uid) return false;
      setSavingNote(true);

      const run = saveChainRef.current.then(async () => {
        const existingLinked = Array.from(
          knownEventsByIdRef.current.values()
        ).filter((ev) => ev.sourceNoteId === noteToSave.id);

        const { toUpsert, toDeleteIds } = await saveNoteWithCalendarBatch(
          user.uid,
          noteToSave,
          existingLinked,
          referenceDate
        );

        for (const id of toDeleteIds) {
          knownEventsByIdRef.current.delete(id);
        }
        for (const ev of toUpsert) {
          knownEventsByIdRef.current.set(ev.id, ev);
        }
      });

      saveChainRef.current = run.catch(() => undefined);

      try {
        await run;
        setDirtyNote(false);
        return true;
      } catch {
        setMutationError(
          "Không thể lưu ghi chú và đồng bộ lịch. Vui lòng thử lại."
        );
        return false;
      } finally {
        setSavingNote(false);
      }
    },
    [isDemoMode, user?.uid]
  );

  const buildNoteFromDraft = useCallback(
    (overrides?: Partial<NoteDoc>): NoteDoc | null => {
      if (!selectedNote) return null;
      const pendingTag = tagInput.trim().replace(/,+$/, "").slice(0, 40);
      const nextTags =
        pendingTag && !draftTags.includes(pendingTag) && draftTags.length < 20
          ? [...draftTags, pendingTag]
          : draftTags;

      return {
        id: selectedNote.id,
        title: draftTitle.slice(0, 200),
        content: draftContent.slice(0, 50000),
        tags: nextTags,
        pinned: draftPinned,
        ignoredLineKeys: draftIgnoredKeys,
        createdAt: selectedNote.createdAt,
        updatedAt: Date.now(),
        ...overrides,
      };
    },
    [
      draftContent,
      draftIgnoredKeys,
      draftPinned,
      draftTags,
      draftTitle,
      selectedNote,
      tagInput,
    ]
  );

  const handleSaveCurrentNote = useCallback(async () => {
    const noteToSave = buildNoteFromDraft();
    if (!noteToSave) return;
    if (tagInput.trim()) {
      setDraftTags(noteToSave.tags);
      setTagInput("");
    }
    await persistNoteSnapshot(noteToSave);
  }, [buildNoteFromDraft, persistNoteSnapshot, tagInput]);

  const handleSelectNote = useCallback(
    async (target: NoteDoc) => {
      if (target.id === selectedNoteId) return;
      if (dirtyNote) {
        const currentDraft = buildNoteFromDraft();
        if (currentDraft) {
          const flushed = await persistNoteSnapshot(currentDraft);
          if (!flushed) {
            return;
          }
        }
      }
      setSelectedNoteId(target.id);
      loadNoteIntoDraft(target);
    },
    [
      buildNoteFromDraft,
      dirtyNote,
      loadNoteIntoDraft,
      persistNoteSnapshot,
      selectedNoteId,
    ]
  );

  const handleCreateNote = useCallback(async () => {
    if (dirtyNote) {
      const currentDraft = buildNoteFromDraft();
      if (currentDraft) {
        const flushed = await persistNoteSnapshot(currentDraft);
        if (!flushed) {
          return;
        }
      }
    }

    const nowMs = Date.now();
    const freshNote: NoteDoc = {
      id: makeClientId("note"),
      title: "",
      content: "",
      tags: [],
      pinned: false,
      ignoredLineKeys: [],
      createdAt: nowMs,
      updatedAt: nowMs,
    };

    if (isDemoMode) {
      setNotes((prev) => sortNotes([freshNote, ...prev]));
      setSelectedNoteId(freshNote.id);
      loadNoteIntoDraft(freshNote);
      return;
    }

    setNotes((prev) => sortNotes([freshNote, ...prev]));
    setSelectedNoteId(freshNote.id);
    loadNoteIntoDraft(freshNote);
    const saved = await persistNoteSnapshot(freshNote);
    if (!saved) {
      setDirtyNote(true);
    }
  }, [
    buildNoteFromDraft,
    dirtyNote,
    isDemoMode,
    loadNoteIntoDraft,
    persistNoteSnapshot,
  ]);

  const handleDeleteNote = useCallback(
    async (noteId: string) => {
      setMutationError(null);

      if (isDemoMode) {
        const linkedIds = eventsRef.current
          .filter((ev) => ev.sourceNoteId === noteId)
          .map((ev) => ev.id);
        const linkedSet = new Set(linkedIds);
        const remainingNotes = notes.filter((n) => n.id !== noteId);
        setNotes(remainingNotes);
        setEvents((prev) => {
          const next = prev.filter((ev) => !linkedSet.has(ev.id));
          knownEventsByIdRef.current = new Map(next.map((ev) => [ev.id, ev]));
          return next;
        });
        if (selectedNoteId === noteId) {
          const fallback = remainingNotes[0] ?? null;
          setSelectedNoteId(fallback?.id ?? null);
          loadNoteIntoDraft(fallback);
        }
        return;
      }

      if (!user?.uid) return;
      const run = saveChainRef.current.then(async () => {
        const linkedIdSet = new Set<string>();
        for (const ev of eventsRef.current) {
          if (ev.sourceNoteId === noteId) linkedIdSet.add(ev.id);
        }
        for (const ev of knownEventsByIdRef.current.values()) {
          if (ev.sourceNoteId === noteId) linkedIdSet.add(ev.id);
        }
        const linkedIds = Array.from(linkedIdSet);
        await deleteNoteWithCalendarBatch(user.uid, noteId, linkedIds);
        for (const id of linkedIds) {
          knownEventsByIdRef.current.delete(id);
        }
      });

      saveChainRef.current = run.catch(() => undefined);

      try {
        await run;
        if (selectedNoteId === noteId) {
          const remainingNotes = notes.filter((n) => n.id !== noteId);
          const fallback = remainingNotes[0] ?? null;
          setSelectedNoteId(fallback?.id ?? null);
          loadNoteIntoDraft(fallback);
        }
      } catch {
        setMutationError("Không thể xóa ghi chú lúc này. Vui lòng thử lại.");
      }
    },
    [isDemoMode, loadNoteIntoDraft, notes, selectedNoteId, user?.uid]
  );

  const handleTogglePin = useCallback(
    async (note: NoteDoc) => {
      const prevPinned = note.pinned;
      const nextPinned = !prevPinned;
      if (note.id === selectedNoteId) {
        setDraftPinned(nextPinned);
        const noteToSave = buildNoteFromDraft({ pinned: nextPinned });
        if (noteToSave) {
          const ok = await persistNoteSnapshot(noteToSave);
          if (!ok) setDraftPinned(prevPinned);
        }
      } else {
        await persistNoteSnapshot({ ...note, pinned: nextPinned });
      }
    },
    [buildNoteFromDraft, persistNoteSnapshot, selectedNoteId]
  );

  const handleToggleMuteLine = useCallback(
    async (lineKey: string, mute: boolean) => {
      const prevIgnored = draftIgnoredKeys;
      const nextIgnored = updateIgnoredLineKeys(
        prevIgnored,
        draftContent,
        todayDate,
        lineKey,
        mute
      );

      setDraftIgnoredKeys(nextIgnored);
      const noteToSave = buildNoteFromDraft({ ignoredLineKeys: nextIgnored });
      if (noteToSave) {
        const ok = await persistNoteSnapshot(noteToSave);
        if (!ok) {
          setDraftIgnoredKeys(prevIgnored);
        }
      }
    },
    [
      buildNoteFromDraft,
      draftContent,
      draftIgnoredKeys,
      persistNoteSnapshot,
      todayDate,
    ]
  );

  const handleAddTag = () => {
    const clean = tagInput.trim().replace(/,+$/, "").slice(0, 40);
    if (!clean) return;
    if (draftTags.includes(clean) || draftTags.length >= 20) {
      setTagInput("");
      return;
    }
    setDraftTags([...draftTags, clean]);
    setTagInput("");
    setDirtyNote(true);
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setDraftTags((prev) => prev.filter((t) => t !== tagToRemove));
    setDirtyNote(true);
  };

  const handleAppendChecklistItem = () => {
    focusContentEndRef.current = true;
    setDraftContent((prev) => appendChecklistLine(prev));
    setDirtyNote(true);
  };

  const handleToggleChecklistItem = useCallback(
    async (lineIndex: number) => {
      const prevContent = draftContent;
      const nextContent = toggleChecklistLine(prevContent, lineIndex);
      if (nextContent === prevContent) return;

      setDraftContent(nextContent);
      const noteToSave = buildNoteFromDraft({ content: nextContent });
      if (!noteToSave) return;

      const ok = await persistNoteSnapshot(noteToSave);
      if (!ok) {
        setDraftContent((curr) => (curr === nextContent ? prevContent : curr));
        return;
      }
      if (tagInput.trim()) {
        setDraftTags(noteToSave.tags);
        setTagInput("");
      }
    },
    [buildNoteFromDraft, draftContent, persistNoteSnapshot, tagInput]
  );

  const handleDownloadIcs = useCallback(
    (targetEvents: CalendarEventDoc[], filename: string) => {
      if (targetEvents.length === 0) return;
      if (
        typeof URL === "undefined" ||
        typeof URL.createObjectURL !== "function"
      ) {
        return;
      }

      const icsContent = exportEventsToIcs(targetEvents);
      const blob = new Blob([icsContent], {
        type: "text/calendar;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      blobUrlsToRevokeRef.current.add(url);

      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.style.display = "none";
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);

      const timerId = window.setTimeout(() => {
        revokeTimersRef.current.delete(timerId);
        if (blobUrlsToRevokeRef.current.has(url)) {
          URL.revokeObjectURL(url);
          blobUrlsToRevokeRef.current.delete(url);
        }
      }, 1000);
      revokeTimersRef.current.add(timerId);
    },
    []
  );

  const handleToggleBrowserNotify = async () => {
    setNotifyHint(null);
    if (typeof window === "undefined" || !("Notification" in window)) {
      setNotifyHint("Trình duyệt không hỗ trợ thông báo ngoài tab.");
      return;
    }
    if (browserNotifyEnabled) {
      setBrowserNotifyEnabled(false);
      return;
    }
    if (Notification.permission === "granted") {
      setBrowserNotifyEnabled(true);
      return;
    }
    if (Notification.permission === "denied") {
      setNotifyHint(
        "Thông báo trình duyệt đang bị chặn — nhắc lịch vẫn hiện ngay trong tab này."
      );
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm === "granted") {
        setBrowserNotifyEnabled(true);
      } else {
        setNotifyHint(
          "Chưa cấp quyền thông báo trình duyệt — hệ thống vẫn nhắc trong tab."
        );
      }
    } catch {
      setNotifyHint("Không thể bật thông báo trình duyệt.");
    }
  };

  const openCreateEventModal = useCallback((targetDate: Date) => {
    const cleanDate = startOfLocalDay(targetDate);
    setEventModalError(null);
    setEventModal({
      editingEvent: null,
      title: "",
      dateStr: toDayKey(cleanDate),
      allDay: false,
      startTimeStr: "09:00",
      endTimeStr: "",
      reminderMinutes: 10,
      recurrenceFreq: "none",
      recurrenceWeekdays: [cleanDate.getDay()],
      recurrenceMonthDay: cleanDate.getDate(),
      recurrenceInterval: 1,
      recurrenceUntil: null,
      description: "",
    });
  }, []);

  const openEditEventModal = (event: CalendarEventDoc) => {
    const start = new Date(event.startAt);
    const rec = event.recurrence ?? null;
    const recurrenceFreq: RecurrenceChoice = rec ? rec.freq : "none";
    const recurrenceWeekdays =
      rec?.byWeekday && rec.byWeekday.length > 0
        ? rec.byWeekday
        : rec?.freq === "weekdays"
          ? [1, 2, 3, 4, 5]
          : [start.getDay()];
    const recurrenceMonthDay =
      typeof rec?.byMonthDay === "number" ? rec.byMonthDay : start.getDate();

    setEventModalError(null);
    setEventModal({
      editingEvent: event,
      title: event.title,
      dateStr: toDayKey(start),
      allDay: event.allDay,
      startTimeStr: formatTimeHHMM(event.startAt),
      endTimeStr: event.endAt !== null ? formatTimeHHMM(event.endAt) : "",
      reminderMinutes: event.reminderMinutes,
      recurrenceFreq,
      recurrenceWeekdays,
      recurrenceMonthDay,
      recurrenceInterval: rec?.interval ?? 1,
      recurrenceUntil: rec?.until ?? null,
      description: event.description,
    });
  };

  // Deep-link handling for global Command Palette (Ctrl + K)
  useEffect(() => {
    if (typeof navigationToken !== "number" || navigationToken <= 0) {
      return;
    }

    if (navigationToken !== handledNavTokenRef.current) {
      handledNavTokenRef.current = navigationToken;
      if (pendingAction === "new-note" || initialSelectedNoteId) {
        setMobilePane("notes");
      } else if (
        pendingAction === "new-event" ||
        (typeof initialSelectedDateMs === "number" &&
          Number.isFinite(initialSelectedDateMs))
      ) {
        setMobilePane("calendar");
      }
      let targetDate: Date | null = null;
      if (
        typeof initialSelectedDateMs === "number" &&
        Number.isFinite(initialSelectedDateMs)
      ) {
        targetDate = startOfLocalDay(new Date(initialSelectedDateMs));
        setSelectedDate(targetDate);
        setViewMonth(
          new Date(targetDate.getFullYear(), targetDate.getMonth(), 1)
        );
      }
      pendingNavRef.current = {
        noteId: initialSelectedNoteId ?? null,
        action: pendingAction ?? null,
        targetDate,
      };
    }

    const pending = pendingNavRef.current;
    if (!pending || loading) {
      return;
    }

    if (pending.noteId) {
      const targetNote = notes.find((n) => n.id === pending.noteId) ?? null;
      pending.noteId = null;
      if (targetNote) {
        void handleSelectNote(targetNote);
      }
    }

    if (pending.action === "new-note") {
      pending.action = null;
      pending.noteId = null;
      void handleCreateNote();
    } else if (pending.action === "new-event") {
      const modalDate = pending.targetDate ?? selectedDate;
      pending.action = null;
      openCreateEventModal(modalDate);
    }

    if (!pending.noteId && !pending.action) {
      pendingNavRef.current = null;
    }
  }, [
    handleCreateNote,
    handleSelectNote,
    initialSelectedDateMs,
    initialSelectedNoteId,
    loading,
    navigationToken,
    notes,
    openCreateEventModal,
    pendingAction,
    selectedDate,
  ]);

  const handleSaveEventModal = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!eventModal) return;
    setEventModalError(null);

    const editing = eventModal.editingEvent;
    const isLinked = Boolean(editing?.autoDetected && editing?.sourceNoteId);
    const trimmedTitle = eventModal.title.trim().slice(0, 200);
    if (!trimmedTitle) {
      setEventModalError("Vui lòng nhập tiêu đề sự kiện.");
      return;
    }

    let startAtMs: number;
    let endAtMs: number | null = null;

    if (isLinked && editing) {
      startAtMs = editing.startAt;
      endAtMs = editing.endAt;
    } else {
      const validated = validateEventScheduleInput({
        dateStr: eventModal.dateStr,
        allDay: eventModal.allDay,
        startTimeStr: eventModal.startTimeStr,
        endTimeStr: eventModal.endTimeStr,
      });
      if (!validated.ok) {
        setEventModalError(validated.error);
        return;
      }
      startAtMs = validated.startAtMs;
      endAtMs = validated.endAtMs;
    }

    let nextRecurrence: EventRecurrence | null = null;
    if (isLinked && editing) {
      nextRecurrence = editing.recurrence ?? null;
    } else if (eventModal.recurrenceFreq !== "none") {
      const startDate = new Date(startAtMs);
      if (eventModal.recurrenceFreq === "daily") {
        nextRecurrence = {
          freq: "daily",
          interval: eventModal.recurrenceInterval,
        };
      } else if (eventModal.recurrenceFreq === "weekdays") {
        nextRecurrence = {
          freq: "weekdays",
          interval: eventModal.recurrenceInterval,
          byWeekday: [1, 2, 3, 4, 5],
        };
      } else if (eventModal.recurrenceFreq === "weekly") {
        const days =
          eventModal.recurrenceWeekdays.length > 0
            ? [...eventModal.recurrenceWeekdays].sort((a, b) => a - b)
            : [startDate.getDay()];
        nextRecurrence = {
          freq: "weekly",
          interval: eventModal.recurrenceInterval,
          byWeekday: days,
        };
      } else {
        nextRecurrence = {
          freq: "monthly",
          interval: eventModal.recurrenceInterval,
          byMonthDay: startDate.getDate(),
        };
      }
      if (
        eventModal.recurrenceUntil !== null &&
        eventModal.recurrenceUntil >= 0
      ) {
        nextRecurrence.until = eventModal.recurrenceUntil;
      }
    }

    const nowMs = Date.now();
    const nextEvent: CalendarEventDoc = {
      id: editing ? editing.id : makeClientId("ev"),
      title: isLinked && editing ? editing.title : trimmedTitle,
      description: eventModal.description.slice(0, 5000),
      startAt: startAtMs,
      endAt: endAtMs,
      allDay: isLinked && editing ? editing.allDay : eventModal.allDay,
      color: editing ? editing.color : "#18181b",
      reminderMinutes: eventModal.reminderMinutes,
      sourceNoteId: editing ? editing.sourceNoteId : null,
      sourceLineKey: editing ? editing.sourceLineKey : null,
      autoDetected: editing ? editing.autoDetected : false,
      recurrence: nextRecurrence,
      completed: editing ? Boolean(editing.completed) : false,
      createdAt: editing ? editing.createdAt : nowMs,
      updatedAt: nowMs,
    };

    if (isDemoMode) {
      setEvents((prev) => {
        const exists = prev.some((ev) => ev.id === nextEvent.id);
        const merged = sortEvents(
          exists
            ? prev.map((ev) => (ev.id === nextEvent.id ? nextEvent : ev))
            : [...prev, nextEvent]
        );
        knownEventsByIdRef.current = new Map(merged.map((ev) => [ev.id, ev]));
        return merged;
      });
      setSelectedDate(startOfLocalDay(new Date(nextEvent.startAt)));
      setEventModal(null);
      return;
    }

    if (!user?.uid) return;
    setSavingEvent(true);
    try {
      await saveStandaloneEvent(user.uid, nextEvent);
      knownEventsByIdRef.current.set(nextEvent.id, nextEvent);
      setSelectedDate(startOfLocalDay(new Date(nextEvent.startAt)));
      setEventModal(null);
    } catch {
      setEventModalError("Không thể lưu sự kiện lúc này. Vui lòng thử lại.");
    } finally {
      setSavingEvent(false);
    }
  };

  const handleDeleteEvent = useCallback(
    async (event: CalendarEventDoc) => {
      setMutationError(null);

      // If event is note-linked, add its sourceLineKey to the source note's ignoredLineKeys
      // so it does not resurrect on the next note save.
      if (event.autoDetected && event.sourceNoteId && event.sourceLineKey) {
        const sourceNote = notes.find((n) => n.id === event.sourceNoteId);
        if (sourceNote) {
          const isSelectedSource = sourceNote.id === selectedNoteId;
          const prevIgnored = isSelectedSource
            ? draftIgnoredKeys
            : sourceNote.ignoredLineKeys;
          const baseContent = isSelectedSource
            ? draftContent
            : sourceNote.content;

          const nextIgnored = updateIgnoredLineKeys(
            prevIgnored,
            baseContent,
            todayDate,
            event.sourceLineKey,
            true
          );

          if (isSelectedSource) {
            setDraftIgnoredKeys(nextIgnored);
            const noteToSave = buildNoteFromDraft({
              ignoredLineKeys: nextIgnored,
            });
            if (noteToSave) {
              const ok = await persistNoteSnapshot(noteToSave);
              if (!ok) {
                setDraftIgnoredKeys(prevIgnored);
              }
            }
          } else {
            await persistNoteSnapshot({
              ...sourceNote,
              ignoredLineKeys: nextIgnored,
            });
          }
          return;
        }
      }

      if (isDemoMode) {
        setEvents((prev) => {
          const next = prev.filter((ev) => ev.id !== event.id);
          knownEventsByIdRef.current = new Map(next.map((ev) => [ev.id, ev]));
          return next;
        });
        return;
      }

      if (!user?.uid) return;
      try {
        await deleteCalendarEvent(user.uid, event.id);
        knownEventsByIdRef.current.delete(event.id);
      } catch {
        setMutationError("Không thể xóa sự kiện lúc này. Vui lòng thử lại.");
      }
    },
    [
      buildNoteFromDraft,
      draftContent,
      draftIgnoredKeys,
      isDemoMode,
      notes,
      persistNoteSnapshot,
      selectedNoteId,
      todayDate,
      user?.uid,
    ]
  );

  // Calendar groupings via expandEventsForRange
  const monthDays = useMemo(() => buildMonthGrid(viewMonth), [viewMonth]);

  const monthOccurrencesByDay = useMemo(() => {
    const startMs = startOfLocalDay(monthDays[0]).getTime();
    const endMs = endOfLocalDayMs(monthDays[monthDays.length - 1]);
    return groupOccurrencesByDay(expandEventsForRange(events, startMs, endMs));
  }, [events, monthDays]);

  const weekDays = useMemo(() => {
    const monday = getMondayOfWeek(selectedDate);
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  }, [selectedDate]);

  const weekOccurrencesByDay = useMemo(() => {
    const startMs = startOfLocalDay(weekDays[0]).getTime();
    const endMs = endOfLocalDayMs(weekDays[weekDays.length - 1]);
    return groupOccurrencesByDay(expandEventsForRange(events, startMs, endMs));
  }, [events, weekDays]);

  const selectedDayKey = toDayKey(selectedDate);
  const selectedDayOccurrences = useMemo(() => {
    const startMs = startOfLocalDay(selectedDate).getTime();
    const endMs = endOfLocalDayMs(selectedDate);
    const expanded = expandEventsForRange(events, startMs, endMs);
    return expanded.sort((a, b) => {
      if (a.masterEvent.allDay !== b.masterEvent.allDay) {
        return a.masterEvent.allDay ? -1 : 1;
      }
      return a.occurrenceStartAt - b.occurrenceStartAt;
    });
  }, [events, selectedDate]);

  const agendaDayGroups = useMemo(() => {
    const rangeStart = startOfLocalDay(selectedDate);
    const rangeEnd = addDays(selectedDate, 14);
    const occurrencesByDay = groupOccurrencesByDay(
      expandEventsForRange(
        events,
        rangeStart.getTime(),
        endOfLocalDayMs(rangeEnd)
      )
    );
    const startKey = toDayKey(rangeStart);
    const keys = new Set<string>([startKey]);
    for (const k of occurrencesByDay.keys()) {
      keys.add(k);
    }
    return Array.from(keys)
      .sort()
      .map((key) => {
        const [y, m, d] = key.split("-").map((v) => Number.parseInt(v, 10));
        return {
          key,
          date: new Date(y, m - 1, d),
          items: occurrencesByDay.get(key) ?? [],
        };
      });
  }, [events, selectedDate]);

  const navigatePeriod = (dir: -1 | 1) => {
    if (calendarMode === "month") {
      const nextMonth = new Date(
        viewMonth.getFullYear(),
        viewMonth.getMonth() + dir,
        1
      );
      setViewMonth(nextMonth);
      setSelectedDate(nextMonth);
      return;
    }
    const deltaDays = calendarMode === "week" ? dir * 7 : dir;
    const nextDate = addDays(selectedDate, deltaDays);
    setSelectedDate(nextDate);
    setViewMonth(new Date(nextDate.getFullYear(), nextDate.getMonth(), 1));
  };

  const jumpToToday = () => {
    const fresh = startOfLocalDay(new Date());
    setTodayDate(fresh);
    setSelectedDate(fresh);
    setViewMonth(new Date(fresh.getFullYear(), fresh.getMonth(), 1));
  };

  const periodHeaderLabel = useMemo(() => {
    if (calendarMode === "month") {
      return `Tháng ${viewMonth.getMonth() + 1}, ${viewMonth.getFullYear()}`;
    }
    if (calendarMode === "week") {
      return `Tuần ${formatShortDateVi(weekDays[0])} – ${formatShortDateVi(
        weekDays[6]
      )}`;
    }
    return `Ngày ${formatDateVi(selectedDate)}`;
  }, [calendarMode, selectedDate, viewMonth, weekDays]);

  const renderEventRow = (occ: ExpandedCalendarOccurrence) => {
    const ev = occ.masterEvent;
    const isCompleted = ev.completed === true;
    const recurrenceLabel = formatRecurrenceLabelVi(ev.recurrence);
    const googleCalUrl = buildGoogleCalendarUrl(ev, occ.occurrenceStartAt);
    const singleIcsName = `nook-su-kien-${toDayKey(
      new Date(occ.occurrenceStartAt)
    )}.ics`;
    const sourceNoteExists =
      ev.autoDetected &&
      ev.sourceNoteId &&
      notes.some((n) => n.id === ev.sourceNoteId);

    return (
      <div
        key={occ.occurrenceKey}
        className="ui-row-hover flex flex-wrap items-start justify-between gap-2 border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 sm:flex-nowrap sm:gap-3"
      >
        <div className="flex min-w-[200px] flex-1 items-start gap-2.5">
          <span
            className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
              isCompleted
                ? "bg-[var(--text-subtle)] opacity-50"
                : ev.autoDetected
                  ? "bg-[var(--text-muted)]"
                  : "bg-[var(--text)]"
            }`}
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`tabular-nums text-xs font-semibold ${
                  isCompleted ? "text-[var(--text-subtle)]" : "text-[var(--text)]"
                }`}
              >
                {ev.allDay
                  ? "Cả ngày"
                  : occ.occurrenceEndAt !== null
                    ? `${formatTimeHHMM(occ.occurrenceStartAt)} – ${formatTimeHHMM(
                        occ.occurrenceEndAt
                      )}`
                    : formatTimeHHMM(occ.occurrenceStartAt)}
              </span>
              <span
                className={`break-words text-sm font-medium ${
                  isCompleted
                    ? "line-through text-[var(--text-subtle)]"
                    : "text-[var(--text)]"
                }`}
              >
                {ev.title}
              </span>
            </div>

            {ev.description && (
              <p className="mt-0.5 line-clamp-2 text-xs text-[var(--text-muted)]">
                {ev.description}
              </p>
            )}

            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {ev.autoDetected ? (
                sourceNoteExists ? (
                  <button
                    type="button"
                    onClick={() => {
                      const target = notes.find(
                        (n) => n.id === ev.sourceNoteId
                      );
                      if (target) {
                        void handleSelectNote(target);
                        setMobilePane("notes");
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
                  >
                    <FileText className="h-3 w-3" strokeWidth={1.7} />
                    <span>Từ ghi chú</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] text-[var(--text-subtle)]">
                    <FileText className="h-3 w-3" strokeWidth={1.7} />
                    <span>Từ ghi chú</span>
                  </span>
                )
              ) : (
                <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] text-[var(--text-subtle)]">
                  <CalendarIcon className="h-3 w-3" strokeWidth={1.7} />
                  <span>Sự kiện</span>
                </span>
              )}

              {recurrenceLabel && (
                <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)]">
                  <Repeat className="h-3 w-3" strokeWidth={1.7} />
                  <span>{recurrenceLabel}</span>
                </span>
              )}

              {isCompleted && (
                <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] text-[var(--text-subtle)]">
                  <Check className="h-3 w-3" strokeWidth={1.7} />
                  <span>Đã xong</span>
                </span>
              )}

              {ev.reminderMinutes !== null && (
                <span className="tabular-nums inline-flex items-center gap-1 rounded border border-[var(--border)] px-1.5 py-0.5 text-[11px] text-[var(--text-subtle)]">
                  <Bell className="h-3 w-3" strokeWidth={1.7} />
                  <span>Nhắc {formatReminderLabel(ev.reminderMinutes)}</span>
                </span>
              )}

              <a
                href={googleCalUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Thêm ${ev.title} vào Google Calendar`}
                className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
              >
                <ExternalLink className="h-3 w-3" strokeWidth={1.7} />
                <span>Google Calendar</span>
              </a>

              <button
                type="button"
                onClick={() => handleDownloadIcs([ev], singleIcsName)}
                aria-label={`Tải .ics cho ${ev.title}`}
                className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
              >
                <Download className="h-3 w-3" strokeWidth={1.7} />
                <span>Tải .ics</span>
              </button>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => openEditEventModal(ev)}
            aria-label={`Chỉnh sửa ${ev.title}`}
            title="Chỉnh sửa"
            className="ui-btn-ghost h-7 w-7 p-0"
          >
            <Pencil className="h-3.5 w-3.5" strokeWidth={1.7} />
          </button>
          <button
            type="button"
            onClick={() => {
              void handleDeleteEvent(ev);
            }}
            aria-label={
              ev.autoDetected
                ? `Bỏ ${ev.title} khỏi lịch`
                : `Xóa ${ev.title}`
            }
            title={ev.autoDetected ? "Bỏ khỏi lịch" : "Xóa sự kiện"}
            className="ui-btn-ghost h-7 w-7 p-0"
          >
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
          </button>
        </div>
      </div>
    );
  };

  return (
    <section className="space-y-4">
      {/* In-tab Quiet Reminder Banner (3A) */}
      {activeReminders.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="ui-card border-[var(--border-strong)] bg-[var(--surface-muted)] px-4 py-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
              <Bell className="h-4 w-4 shrink-0" strokeWidth={1.7} />
              <span>Nhắc lịch sắp tới</span>
              <span className="tabular-nums rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                {activeReminders.length}
              </span>
            </div>
            {activeReminders.length > 1 && (
              <button
                type="button"
                onClick={() => setActiveReminders([])}
                className="ui-btn-ghost h-7 px-2 text-xs"
              >
                Đóng tất cả
              </button>
            )}
          </div>

          <div className="mt-2 space-y-1.5">
            {activeReminders.map((rem) => (
              <div
                key={rem.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="tabular-nums font-semibold text-[var(--text)]">
                    {rem.allDay ? "Cả ngày" : formatTimeHHMM(rem.startAt)}
                  </span>
                  <span className="truncate font-medium text-[var(--text)]">
                    {rem.title}
                  </span>
                  <span className="text-[11px] text-[var(--text-subtle)]">
                    · {formatShortDateVi(new Date(rem.startAt))}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setActiveReminders((prev) =>
                      prev.filter((item) => item.id !== rem.id)
                    )
                  }
                  className="ui-btn-outline h-6 px-2 text-[11px]"
                >
                  Đã hiểu
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {[notesLoadError, eventsLoadError, mutationError]
        .filter((msg): msg is string => Boolean(msg))
        .map((msg) => (
          <div
            key={msg}
            role="alert"
            className="rounded-lg border px-4 py-2.5 text-xs"
            style={{
              backgroundColor: "var(--status-err-bg)",
              borderColor: "var(--status-err-border)",
              color: "var(--status-err)",
            }}
          >
            {msg}
          </div>
        ))}

      {notifyHint && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-2 text-xs text-[var(--text-muted)]">
          <span>{notifyHint}</span>
          <button
            type="button"
            onClick={() => setNotifyHint(null)}
            aria-label="Đóng thông báo"
            className="ui-btn-ghost h-6 w-6 p-0"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.7} />
          </button>
        </div>
      )}

      {loading ? (
        <div className="ui-card flex items-center gap-2.5 p-6 text-sm text-[var(--text-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
          <span>Đang tải ghi chú và lịch trình...</span>
        </div>
      ) : (
        <>
          <div
            role="tablist"
            aria-label="Chuyển giữa ghi chú và lịch"
            className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-1 xl:hidden"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === "notes"}
              onClick={() => setMobilePane("notes")}
              className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mobilePane === "notes"
                  ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
              }`}
            >
              <FileText className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
              <span>Ghi chú</span>
              <span className="tabular-nums rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.25 text-[11px] text-[var(--text-muted)]">
                {notes.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobilePane === "calendar"}
              onClick={() => setMobilePane("calendar")}
              className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mobilePane === "calendar"
                  ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
              }`}
            >
              <CalendarIcon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
              <span>Lịch</span>
              <span className="tabular-nums rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.25 text-[11px] text-[var(--text-muted)]">
                {selectedDayOccurrences.length}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            {/* LEFT PANE: Notes List + Editor + Live Schedule Line Extraction */}
            <div
              data-testid="notes-pane"
              className={
                mobilePane === "notes"
                  ? "space-y-4 xl:col-span-5"
                  : "hidden space-y-4 xl:col-span-5 xl:block"
              }
            >
              {/* Notes Collection Card */}
              <div className="ui-card bento-tile p-3.5 sm:p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h1 className="text-sm font-semibold tracking-tight text-[var(--text)]">
                    Ghi chú
                  </h1>
                  <span className="tabular-nums rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                    {notes.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void handleCreateNote();
                  }}
                  className="ui-btn-primary h-8 px-3 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Ghi chú mới</span>
                </button>
              </div>

              <div className="relative mt-3">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-subtle)]"
                  strokeWidth={1.7}
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm ghi chú hoặc thẻ..."
                  aria-label="Tìm kiếm ghi chú"
                  className="ui-input h-8.5 pl-8 pr-3 text-xs"
                />
              </div>

              <div className="mt-3 max-h-52 space-y-1 overflow-y-auto pr-0.5">
                {filteredNotes.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[var(--border)] px-3 py-4 text-center text-xs text-[var(--text-subtle)]">
                    {notes.length === 0
                      ? "Chưa có ghi chú nào. Bấm \"Ghi chú mới\" để bắt đầu."
                      : "Không tìm thấy ghi chú phù hợp."}
                  </p>
                ) : (
                  filteredNotes.map((note) => {
                    const isSelected = note.id === selectedNoteId;
                    const linkedCount = events.filter(
                      (ev) => ev.sourceNoteId === note.id
                    ).length;

                    return (
                      <div
                        key={note.id}
                        className={`ui-row-hover flex items-center justify-between gap-2 border px-2.5 py-2 ${
                          isSelected
                            ? "border-[var(--border-strong)] bg-[var(--surface-muted)]"
                            : "border-transparent"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            void handleSelectNote(note);
                          }}
                          className="min-w-0 flex-1 text-left focus:outline-none"
                        >
                          <div className="flex items-center gap-1.5">
                            {note.pinned && (
                              <Pin
                                className="h-3 w-3 shrink-0 text-[var(--text)]"
                                strokeWidth={1.7}
                              />
                            )}
                            <span className="truncate text-xs font-medium text-[var(--text)]">
                              {note.title.trim() || "Ghi chú chưa đặt tên"}
                            </span>
                            {linkedCount > 0 && (
                              <span className="tabular-nums inline-flex shrink-0 items-center gap-0.5 rounded border border-[var(--border)] bg-[var(--surface)] px-1 py-0.25 text-[10px] text-[var(--text-muted)]">
                                <CalendarClock
                                  className="h-2.5 w-2.5"
                                  strokeWidth={1.7}
                                />
                                {linkedCount}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-[var(--text-subtle)]">
                            {note.content.trim() || "Ghi chú trống"}
                          </p>
                        </button>

                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              void handleTogglePin(note);
                            }}
                            aria-label={
                              note.pinned ? "Bỏ ghim ghi chú" : "Ghim ghi chú"
                            }
                            title={note.pinned ? "Bỏ ghim" : "Ghim lên đầu"}
                            className="ui-btn-ghost h-7 w-7 p-0"
                          >
                            <Pin
                              className={`h-3.5 w-3.5 ${
                                note.pinned
                                  ? "text-[var(--text)]"
                                  : "text-[var(--text-subtle)]"
                              }`}
                              strokeWidth={1.7}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void handleDeleteNote(note.id);
                            }}
                            aria-label={`Xóa ghi chú ${note.title || "chưa đặt tên"}`}
                            title="Xóa ghi chú"
                            className="ui-btn-ghost h-7 w-7 p-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Note Editor Card */}
            <div className="bento-tile bento-cream p-3.5 sm:p-4">
              {selectedNote ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <input
                      type="text"
                      value={draftTitle}
                      maxLength={200}
                      onChange={(e) => {
                        setDraftTitle(e.target.value);
                        setDirtyNote(true);
                      }}
                      placeholder="Tiêu đề ghi chú..."
                      aria-label="Tiêu đề ghi chú"
                      className="ui-input font-editorial h-10 min-w-0 flex-1 border-[var(--w-cream-line)] px-3 text-base font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void handleSaveCurrentNote();
                      }}
                      disabled={savingNote || !dirtyNote}
                      className="ui-btn-primary h-10 shrink-0 px-3 text-xs sm:h-9"
                    >
                      {savingNote ? (
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin"
                          strokeWidth={1.7}
                        />
                      ) : (
                        <Check className="h-3.5 w-3.5" strokeWidth={1.7} />
                      )}
                      <span>
                        {savingNote
                          ? "Đang lưu..."
                          : dirtyNote
                            ? "Lưu & đồng bộ"
                            : "Đã đồng bộ"}
                      </span>
                    </button>
                  </div>

                  {/* Tags & Quick Checklist Insert */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {draftTags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--w-cream-line)] bg-[var(--surface)]/85 px-2 py-0.5 text-[11px] text-[var(--text)]"
                        >
                          <Tag className="h-2.5 w-2.5 text-[var(--text-muted)]" strokeWidth={1.7} />
                          <span>{tag}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveTag(tag)}
                            aria-label={`Gỡ thẻ ${tag}`}
                            className="ml-0.5 text-[var(--text-subtle)] hover:text-[var(--text)]"
                          >
                            <X className="h-2.5 w-2.5" strokeWidth={1.7} />
                          </button>
                        </span>
                      ))}
                      <input
                        type="text"
                        value={tagInput}
                        maxLength={40}
                        onChange={(e) => setTagInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === ",") {
                            e.preventDefault();
                            handleAddTag();
                          }
                        }}
                        onBlur={handleAddTag}
                        placeholder="+ Thêm thẻ"
                        aria-label="Thêm thẻ ghi chú"
                        className="ui-input h-6.5 w-28 border-[var(--w-cream-line)] px-2 text-[11px]"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={handleAppendChecklistItem}
                      className="ui-btn-outline h-6.5 shrink-0 border-[var(--w-cream-line)] px-2 text-[11px]"
                    >
                      <ListTodo className="h-3 w-3" strokeWidth={1.7} />
                      <span>+ Thêm mục việc</span>
                    </button>
                  </div>

                  <textarea
                    ref={noteContentTextareaRef}
                    value={draftContent}
                    maxLength={50000}
                    onChange={(e) => {
                      setDraftContent(e.target.value);
                      setDirtyNote(true);
                    }}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                        e.preventDefault();
                        void handleSaveCurrentNote();
                      }
                    }}
                    rows={7}
                    placeholder={
                      "Viết ghi chú theo từng dòng, có thể kèm mốc giờ:\n09:00 Họp chốt tiến độ team\n14h30 Nộp báo cáo tuần\nmai 8h sáng Khám răng"
                    }
                    aria-label="Nội dung ghi chú"
                    className="ui-input min-h-[168px] resize-y border-[var(--w-cream-line)] p-3 text-xs leading-relaxed"
                  />

                  {/* Interactive Checklist Panel */}
                  {checklistItems.length > 0 && (
                    <div className="space-y-2 border-t border-[var(--w-cream-line)] pt-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[var(--w-cream-ink)]">
                          Việc cần làm
                        </span>
                        <span className="tabular-nums text-[var(--w-cream-muted)]">
                          {completedChecklistCount}/{checklistItems.length} hoàn
                          thành
                        </span>
                      </div>

                      <div
                        role="progressbar"
                        aria-label="Tiến độ việc cần làm"
                        aria-valuenow={completedChecklistCount}
                        aria-valuemin={0}
                        aria-valuemax={checklistItems.length}
                        className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--w-cream-line)]"
                      >
                        <div
                          className="h-full rounded-full bg-[var(--w-cream-ink)] transition-all duration-150"
                          style={{
                            width: `${Math.round(
                              (completedChecklistCount / checklistItems.length) *
                                100
                            )}%`,
                          }}
                        />
                      </div>

                      <ul className="space-y-1">
                        {checklistItems.map((item) => (
                          <li key={item.lineIndex}>
                            <label className="ui-row-hover flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--w-cream-line)] bg-[var(--surface)]/85 px-2.5 py-1.5 text-xs">
                              <input
                                type="checkbox"
                                checked={item.checked}
                                onChange={() => {
                                  void handleToggleChecklistItem(
                                    item.lineIndex
                                  );
                                }}
                                className="h-3.5 w-3.5 shrink-0 accent-[var(--accent)]"
                              />
                              <span
                                className={`min-w-0 flex-1 break-words ${
                                  item.checked
                                    ? "line-through text-[var(--text-subtle)]"
                                    : "text-[var(--text)]"
                                }`}
                              >
                                {item.text}
                              </span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Live Extracted Schedule Lines */}
                  <div className="space-y-2 border-t border-[var(--w-cream-line)] pt-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[var(--w-cream-ink)]">
                        Đã gắn lên lịch
                      </span>
                      <span className="tabular-nums text-[var(--w-cream-muted)]">
                        {parsedLines.filter((l) => !l.muted).length}/
                        {parsedLines.length} dòng
                      </span>
                    </div>

                    {parsedLines.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-[var(--w-cream-line)] px-3 py-3 text-xs text-[var(--w-cream-muted)]">
                        Chưa phát hiện dòng nào có giờ hợp lệ. Giá tiền hoặc số
                        lượng như 250k hay 20 cái sẽ được bỏ qua.
                      </p>
                    ) : (
                      <ul className="space-y-1.5">
                        {parsedLines.map((line) => {
                          const recurrenceLabel = formatRecurrenceLabelVi(
                            line.recurrence
                          );
                          return (
                            <li
                              key={line.lineKey}
                              className="flex items-center justify-between gap-2 rounded-xl border border-[var(--w-cream-line)] bg-[var(--surface)]/85 px-2.5 py-2 text-xs text-[var(--text)]"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="tabular-nums rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text)]">
                                    {formatRelativeDayPrefix(
                                      line.startAt,
                                      todayDate
                                    )}{" "}
                                    · {line.timeLabel}
                                  </span>
                                  {recurrenceLabel && (
                                    <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)]">
                                      <Repeat
                                        className="h-2.5 w-2.5"
                                        strokeWidth={1.7}
                                      />
                                      <span>{recurrenceLabel}</span>
                                    </span>
                                  )}
                                  {line.completed && (
                                    <span className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] text-[var(--text-subtle)]">
                                      <Check
                                        className="h-2.5 w-2.5"
                                        strokeWidth={1.7}
                                      />
                                      <span>Đã xong</span>
                                    </span>
                                  )}
                                  <span
                                    className={`truncate ${
                                      line.muted || line.completed
                                        ? "line-through text-[var(--text-subtle)]"
                                        : "font-medium text-[var(--text)]"
                                    }`}
                                  >
                                    {line.title}
                                  </span>
                                </div>
                              </div>

                              {line.muted ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    void handleToggleMuteLine(
                                      line.lineKey,
                                      false
                                    );
                                  }}
                                  className="ui-btn-outline h-7 shrink-0 px-2 text-[11px]"
                                >
                                  <RotateCcw
                                    className="h-3 w-3"
                                    strokeWidth={1.7}
                                  />
                                  <span>Gắn lại</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    void handleToggleMuteLine(
                                      line.lineKey,
                                      true
                                    );
                                  }}
                                  className="ui-btn-ghost h-7 shrink-0 px-2 text-[11px]"
                                >
                                  <X className="h-3 w-3" strokeWidth={1.7} />
                                  <span>Bỏ khỏi lịch</span>
                                </button>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </div>
              ) : (
                <div className="py-6 text-center">
                  <p className="text-xs text-[var(--w-cream-muted)]">
                    Chọn một ghi chú bên trên hoặc tạo ghi chú mới để soạn thảo.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* RIGHT PANE: Calendar (Month / Week / Agenda) + Selected-Day Agenda */}
          <div
            data-testid="calendar-pane"
            className={
              mobilePane === "calendar"
                ? "space-y-4 xl:col-span-7"
                : "hidden space-y-4 xl:col-span-7 xl:block"
            }
          >
            <div className="bento-tile bento-lavender p-3.5 sm:p-4">
              {/* Calendar Top Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <h2 className="font-editorial text-lg font-semibold tracking-tight text-[var(--w-lavender-ink)]">
                    {periodHeaderLabel}
                  </h2>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => navigatePeriod(-1)}
                      aria-label="Khoảng thời gian trước"
                      className="ui-btn-outline h-7 w-7 border-[var(--w-lavender-line)] p-0"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.7} />
                    </button>
                    <button
                      type="button"
                      onClick={jumpToToday}
                      className="ui-btn-outline h-7 border-[var(--w-lavender-line)] px-2.5 text-xs"
                    >
                      Hôm nay
                    </button>
                    <button
                      type="button"
                      onClick={() => navigatePeriod(1)}
                      aria-label="Khoảng thời gian sau"
                      className="ui-btn-outline h-7 w-7 border-[var(--w-lavender-line)] p-0"
                    >
                      <ChevronRight
                        className="h-3.5 w-3.5"
                        strokeWidth={1.7}
                      />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div
                    role="tablist"
                    aria-label="Chế độ xem lịch"
                    className="inline-flex rounded-xl border border-[var(--w-lavender-line)] bg-[var(--w-lavender-bar-bg)]/60 p-0.5"
                  >
                    {(
                      [
                        { id: "month", label: "Tháng" },
                        { id: "week", label: "Tuần" },
                        { id: "agenda", label: "Lịch ngày" },
                      ] as const
                    ).map((tab) => {
                      const active = calendarMode === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setCalendarMode(tab.id)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                            active
                              ? "border border-[var(--w-lavender-line)] bg-[var(--surface)] text-[var(--text)]"
                              : "border border-transparent text-[var(--w-lavender-muted)] hover:text-[var(--w-lavender-ink)]"
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      void handleToggleBrowserNotify();
                    }}
                    aria-label={
                      browserNotifyEnabled
                        ? "Tắt thông báo trình duyệt"
                        : "Bật thông báo trình duyệt"
                    }
                    title={
                      browserNotifyEnabled
                        ? "Đang bật thông báo trình duyệt"
                        : "Bật nhắc trên trình duyệt"
                    }
                    className="ui-btn-outline h-8 border-[var(--w-lavender-line)] px-2.5 text-xs"
                  >
                    {browserNotifyEnabled ? (
                      <Bell className="h-3.5 w-3.5" strokeWidth={1.7} />
                    ) : (
                      <BellOff className="h-3.5 w-3.5" strokeWidth={1.7} />
                    )}
                    <span className="hidden sm:inline">
                      {browserNotifyEnabled ? "Thông báo: Bật" : "Thông báo"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      handleDownloadIcs(
                        events,
                        `nook-lich-${toDayKey(todayDate)}.ics`
                      )
                    }
                    disabled={events.length === 0}
                    title={
                      events.length === 0
                        ? "Chưa có sự kiện để xuất"
                        : "Xuất toàn bộ lịch ra file .ics"
                    }
                    className="ui-btn-outline h-8 border-[var(--w-lavender-line)] px-2.5 text-xs"
                  >
                    <Download className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>Xuất .ics</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openCreateEventModal(selectedDate)}
                    className="ui-btn-primary h-8 px-3 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>Sự kiện</span>
                  </button>
                </div>
              </div>

              {/* Calendar Body */}
              {calendarMode === "month" && (
                <div className="mt-4">
                  <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-[var(--w-lavender-muted)]">
                    {WEEKDAY_LABELS.map((label) => (
                      <div key={label} className="py-1">
                        {label}
                      </div>
                    ))}
                  </div>

                  <div className="mt-1 grid grid-cols-7 gap-1">
                    {monthDays.map((day) => {
                      const key = toDayKey(day);
                      const inCurrentMonth =
                        day.getMonth() === viewMonth.getMonth();
                      const isToday = key === todayKey;
                      const isSelected = key === selectedDayKey;
                      const dayOccurrences =
                        monthOccurrencesByDay.get(key) ?? [];

                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setSelectedDate(day)}
                          aria-label={`Chọn ngày ${formatDateVi(day)}`}
                          aria-pressed={isSelected}
                          className={`flex min-h-[46px] flex-col items-start justify-between rounded-xl border p-1 text-left transition-colors sm:min-h-[68px] sm:p-1.5 ${
                            isSelected
                              ? "border-[var(--w-lavender-bar-fg)] bg-[var(--surface)]"
                              : "border-[var(--w-lavender-line)] bg-[var(--surface)]/85 hover:bg-[var(--surface)]"
                          }`}
                        >
                          <span
                            className={`tabular-nums inline-flex h-5 min-w-[20px] items-center justify-center rounded-md px-1 text-xs ${
                              isSelected
                                ? "bg-[var(--w-lavender-bar-fg)] font-semibold text-[var(--accent-fg)]"
                                : isToday
                                  ? "border border-[var(--w-lavender-bar-fg)] font-semibold text-[var(--text)]"
                                  : inCurrentMonth
                                    ? "font-medium text-[var(--text)]"
                                    : "font-medium text-[var(--text-subtle)] opacity-55"
                            }`}
                          >
                            {day.getDate()}
                          </span>

                          {dayOccurrences.length > 0 && (
                            <div className="flex w-full items-center gap-1 pt-1">
                              {dayOccurrences.slice(0, 3).map((occ) => (
                                <span
                                  key={occ.occurrenceKey}
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    occ.masterEvent.completed
                                      ? "bg-[var(--text-subtle)] opacity-45"
                                      : occ.masterEvent.autoDetected
                                        ? "bg-[var(--w-lavender-muted)]"
                                        : "bg-[var(--w-lavender-bar-fg)]"
                                  }`}
                                  aria-hidden="true"
                                />
                              ))}
                              {dayOccurrences.length > 3 && (
                                <span className="tabular-nums text-[10px] text-[var(--text-subtle)]">
                                  +{dayOccurrences.length - 3}
                                </span>
                              )}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {calendarMode === "week" && (
                <div className="mt-4 overflow-x-auto pb-1">
                  <div className="grid min-w-[560px] grid-cols-7 gap-2">
                  {weekDays.map((day, idx) => {
                    const key = toDayKey(day);
                    const isSelected = key === selectedDayKey;
                    const isToday = key === todayKey;
                    const dayOccurrences =
                      weekOccurrencesByDay.get(key) ?? [];

                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setSelectedDate(day)}
                        className={`flex min-h-[116px] flex-col rounded-xl border p-2 text-left transition-colors ${
                          isSelected
                            ? "border-[var(--w-lavender-bar-fg)] bg-[var(--surface)]"
                            : "border-[var(--w-lavender-line)] bg-[var(--surface)]/85 hover:bg-[var(--surface)]"
                        }`}
                      >
                        <div className="flex w-full items-center justify-between border-b border-[var(--w-lavender-line)] pb-1.5">
                          <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                            {WEEKDAY_LABELS[idx]}
                          </span>
                          <span
                            className={`tabular-nums rounded-md px-1.5 py-0.5 text-xs ${
                              isSelected
                                ? "bg-[var(--w-lavender-bar-fg)] font-semibold text-[var(--accent-fg)]"
                                : isToday
                                  ? "border border-[var(--w-lavender-bar-fg)] font-semibold text-[var(--text)]"
                                  : "font-medium text-[var(--text)]"
                            }`}
                          >
                            {day.getDate()}
                          </span>
                        </div>
                        <div className="mt-2 w-full space-y-1">
                          {dayOccurrences.length === 0 ? (
                            <span className="block text-[11px] text-[var(--text-subtle)]">
                              Trống
                            </span>
                          ) : (
                            dayOccurrences.slice(0, 3).map((occ) => (
                              <div
                                key={occ.occurrenceKey}
                                className={`truncate rounded border border-[var(--w-lavender-line)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] ${
                                  occ.masterEvent.completed
                                    ? "line-through text-[var(--text-subtle)]"
                                    : "text-[var(--text)]"
                                }`}
                              >
                                <span className="tabular-nums font-medium">
                                  {occ.masterEvent.allDay
                                    ? "Cả ngày"
                                    : formatTimeHHMM(occ.occurrenceStartAt)}
                                </span>{" "}
                                <span>{occ.masterEvent.title}</span>
                              </div>
                            ))
                          )}
                          {dayOccurrences.length > 3 && (
                            <span className="tabular-nums block text-[10px] text-[var(--text-subtle)]">
                              +{dayOccurrences.length - 3} mục nữa
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                  </div>
                </div>
              )}

              {calendarMode === "agenda" && (
                <div className="mt-4 space-y-4">
                  {agendaDayGroups.map((group) => (
                    <div key={group.key} className="space-y-2">
                      <div className="flex items-center justify-between border-b border-[var(--w-lavender-line)] pb-1.5">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--w-lavender-ink)]">
                          <span>
                            {group.key === todayKey
                              ? `Hôm nay · ${formatDateVi(group.date)}`
                              : formatDateVi(group.date)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => openCreateEventModal(group.date)}
                          className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-lg border border-[var(--w-lavender-line)] bg-[var(--surface)]/80 px-2 text-[11px] font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface)]"
                        >
                          <Plus className="h-3 w-3" strokeWidth={1.7} />
                          <span>Thêm</span>
                        </button>
                      </div>

                      {group.items.length === 0 ? (
                        <p className="text-xs text-[var(--w-lavender-muted)]">
                          Không có sự kiện trong ngày này.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {group.items.map(renderEventRow)}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Selected-Day Chronological Agenda (shown beneath Month & Week views) */}
            {calendarMode !== "agenda" && (
              <div className="ui-card bento-tile bento-butter space-y-3 p-3.5 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--w-butter-line)] pb-3">
                  <div className="flex items-center gap-2">
                    <h3 className="font-editorial text-sm font-semibold tracking-tight text-[var(--w-butter-ink)]">
                      Lịch ngày {formatDateVi(selectedDate)}
                    </h3>
                    {selectedDayKey === todayKey && (
                      <span
                        className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                        style={{
                          backgroundColor: "var(--w-butter-btn)",
                          color: "var(--w-butter-btn-fg)",
                        }}
                      >
                        Hôm nay
                      </span>
                    )}
                    <span className="tabular-nums rounded-full border border-[var(--w-butter-line)] bg-[var(--surface)]/85 px-2 py-0.5 text-[11px] font-semibold text-[var(--text)]">
                      {selectedDayOccurrences.length}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => openCreateEventModal(selectedDate)}
                    className="inline-flex h-7 cursor-pointer items-center justify-center gap-1 rounded-xl border border-[var(--w-butter-line)] bg-[var(--surface)]/90 px-2.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface)]"
                  >
                    <Plus className="h-3 w-3" strokeWidth={1.7} />
                    <span>Thêm vào ngày này</span>
                  </button>
                </div>

                <div className="rounded-[16px] border border-[var(--w-butter-line)] bg-[var(--surface)]/90 p-3 text-[var(--text)]">
                  {selectedDayOccurrences.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-[var(--border)] px-3 py-4 text-center text-xs text-[var(--text-subtle)]">
                      Chưa có lịch nào trong ngày {formatDateVi(selectedDate)}.
                      Hãy thêm sự kiện mới hoặc viết dòng có mốc giờ trong ghi
                      chú.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {selectedDayOccurrences.map(renderEventRow)}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
        </>
      )}

      {/* Standalone / Event Edit Modal */}
      {eventModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
          <div
            className="fixed inset-0 bg-black/45"
            onClick={() => {
              setEventModal(null);
              setEventModalError(null);
            }}
            aria-hidden="true"
          />

          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={modalTitleId}
            className="ui-card relative z-10 max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-2xl rounded-b-none border-b-0 pb-safe shadow-lg sm:max-h-[90vh] sm:rounded-[10px] sm:border-b sm:pb-0"
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]">
                  <CalendarIcon className="h-4 w-4" strokeWidth={1.7} />
                </div>
                <h2
                  id={modalTitleId}
                  className="text-sm font-semibold tracking-tight text-[var(--text)]"
                >
                  {eventModal.editingEvent
                    ? "Cập nhật sự kiện"
                    : "Thêm sự kiện mới"}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => {
                  setEventModal(null);
                  setEventModalError(null);
                }}
                aria-label="Đóng hộp thoại sự kiện"
                className="ui-btn-ghost h-8 w-8 p-0"
              >
                <X className="h-4 w-4" strokeWidth={1.7} />
              </button>
            </div>

            <form
              noValidate
              onSubmit={(e) => {
                void handleSaveEventModal(e);
              }}
              className="space-y-3.5 p-4 sm:p-5"
            >
              {eventModal.editingEvent?.autoDetected && (
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2 text-xs text-[var(--text-muted)]">
                  Sự kiện này được đồng bộ từ ghi chú. Bạn có thể tùy chỉnh
                  thời gian nhắc nhở và mô tả bên dưới.
                </div>
              )}

              {eventModal.editingEvent?.recurrence && (
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2 text-xs text-[var(--text-muted)]">
                  Đang chỉnh sửa toàn bộ chuỗi lặp lại.
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor="event-title-input"
                  className="block text-xs font-medium text-[var(--text-muted)]"
                >
                  Tiêu đề
                </label>
                <input
                  ref={modalTitleInputRef}
                  id="event-title-input"
                  type="text"
                  maxLength={200}
                  disabled={Boolean(eventModal.editingEvent?.autoDetected)}
                  value={eventModal.title}
                  onChange={(e) =>
                    setEventModal((prev) =>
                      prev ? { ...prev, title: e.target.value } : prev
                    )
                  }
                  placeholder="Ví dụ: Họp tổng kết dự án"
                  className="ui-input h-9 px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="event-date-input"
                    className="block text-xs font-medium text-[var(--text-muted)]"
                  >
                    Ngày
                  </label>
                  <input
                    id="event-date-input"
                    type="date"
                    disabled={Boolean(eventModal.editingEvent?.autoDetected)}
                    value={eventModal.dateStr}
                    onChange={(e) => {
                      const nextDateStr = e.target.value;
                      setEventModal((prev) => {
                        if (!prev) return prev;
                        const oldDate = parseDateStrLocal(prev.dateStr);
                        const nextDate = parseDateStrLocal(nextDateStr);
                        let nextWeekdays = prev.recurrenceWeekdays;
                        let nextMonthDay = prev.recurrenceMonthDay;
                        if (nextDate) {
                          nextMonthDay = nextDate.getDate();
                          if (
                            prev.recurrenceFreq === "weekly" &&
                            prev.recurrenceWeekdays.length === 1 &&
                            oldDate &&
                            prev.recurrenceWeekdays[0] === oldDate.getDay()
                          ) {
                            nextWeekdays = [nextDate.getDay()];
                          }
                        }
                        return {
                          ...prev,
                          dateStr: nextDateStr,
                          recurrenceWeekdays: nextWeekdays,
                          recurrenceMonthDay: nextMonthDay,
                        };
                      });
                    }}
                    className="ui-input h-9 px-3 text-xs"
                  />
                </div>

                <div className="flex items-end pb-1.5">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text)]">
                    <input
                      type="checkbox"
                      disabled={Boolean(eventModal.editingEvent?.autoDetected)}
                      checked={eventModal.allDay}
                      onChange={(e) =>
                        setEventModal((prev) =>
                          prev ? { ...prev, allDay: e.target.checked } : prev
                        )
                      }
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                    <span>Sự kiện cả ngày</span>
                  </label>
                </div>
              </div>

              {!eventModal.allDay && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="event-start-time"
                      className="block text-xs font-medium text-[var(--text-muted)]"
                    >
                      Giờ bắt đầu
                    </label>
                    <input
                      id="event-start-time"
                      type="time"
                      disabled={Boolean(eventModal.editingEvent?.autoDetected)}
                      value={eventModal.startTimeStr}
                      onChange={(e) =>
                        setEventModal((prev) =>
                          prev
                            ? { ...prev, startTimeStr: e.target.value }
                            : prev
                        )
                      }
                      className="ui-input h-9 px-3 text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label
                      htmlFor="event-end-time"
                      className="block text-xs font-medium text-[var(--text-muted)]"
                    >
                      Giờ kết thúc (tùy chọn)
                    </label>
                    <input
                      id="event-end-time"
                      type="time"
                      disabled={Boolean(eventModal.editingEvent?.autoDetected)}
                      value={eventModal.endTimeStr}
                      onChange={(e) =>
                        setEventModal((prev) =>
                          prev ? { ...prev, endTimeStr: e.target.value } : prev
                        )
                      }
                      className="ui-input h-9 px-3 text-xs"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-[var(--text-muted)]">
                  Lặp lại
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {RECURRENCE_OPTIONS.map((opt) => {
                    const active = eventModal.recurrenceFreq === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={Boolean(
                          eventModal.editingEvent?.autoDetected
                        )}
                        aria-pressed={active}
                        onClick={() =>
                          setEventModal((prev) => {
                            if (!prev) return prev;
                            const eventDate =
                              parseDateStrLocal(prev.dateStr) ?? selectedDate;
                            if (opt.value === "weekly") {
                              const nextWeekdays =
                                prev.recurrenceFreq === "weekly" &&
                                prev.recurrenceWeekdays.length > 0
                                  ? prev.recurrenceWeekdays
                                  : [eventDate.getDay()];
                              return {
                                ...prev,
                                recurrenceFreq: "weekly",
                                recurrenceWeekdays: nextWeekdays,
                              };
                            }
                            if (opt.value === "weekdays") {
                              return {
                                ...prev,
                                recurrenceFreq: "weekdays",
                                recurrenceWeekdays: [1, 2, 3, 4, 5],
                              };
                            }
                            if (opt.value === "monthly") {
                              return {
                                ...prev,
                                recurrenceFreq: "monthly",
                                recurrenceMonthDay: eventDate.getDate(),
                              };
                            }
                            return {
                              ...prev,
                              recurrenceFreq: opt.value,
                            };
                          })
                        }
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                          active
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                            : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {eventModal.recurrenceFreq === "weekly" && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {WEEKDAY_PILL_OPTIONS.map((wp) => {
                      const active = eventModal.recurrenceWeekdays.includes(
                        wp.day
                      );
                      return (
                        <button
                          key={wp.day}
                          type="button"
                          disabled={Boolean(
                            eventModal.editingEvent?.autoDetected
                          )}
                          aria-pressed={active}
                          onClick={() =>
                            setEventModal((prev) => {
                              if (!prev) return prev;
                              const exists =
                                prev.recurrenceWeekdays.includes(wp.day);
                              if (
                                exists &&
                                prev.recurrenceWeekdays.length === 1
                              ) {
                                return prev;
                              }
                              const nextDays = exists
                                ? prev.recurrenceWeekdays.filter(
                                    (d) => d !== wp.day
                                  )
                                : [...prev.recurrenceWeekdays, wp.day];
                              return {
                                ...prev,
                                recurrenceWeekdays: nextDays,
                              };
                            })
                          }
                          className={`rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                            active
                              ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                              : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
                          }`}
                        >
                          {wp.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                {eventModal.recurrenceFreq === "monthly" && (
                  <p className="text-[11px] text-[var(--text-subtle)]">
                    Lặp vào ngày {eventModal.recurrenceMonthDay} hàng tháng
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-[var(--text-muted)]">
                  Nhắc trước giờ hẹn
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {REMINDER_OPTIONS.map((opt) => {
                    const active = eventModal.reminderMinutes === opt.value;
                    return (
                      <button
                        key={String(opt.value)}
                        type="button"
                        onClick={() =>
                          setEventModal((prev) =>
                            prev ? { ...prev, reminderMinutes: opt.value } : prev
                          )
                        }
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                          active
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                            : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="event-desc-input"
                  className="block text-xs font-medium text-[var(--text-muted)]"
                >
                  Mô tả thêm
                </label>
                <textarea
                  id="event-desc-input"
                  rows={2}
                  maxLength={5000}
                  value={eventModal.description}
                  onChange={(e) =>
                    setEventModal((prev) =>
                      prev ? { ...prev, description: e.target.value } : prev
                    )
                  }
                  placeholder="Địa điểm, liên kết họp hoặc ghi chú ngắn..."
                  className="ui-input resize-none p-2.5 text-xs"
                />
              </div>

              {eventModalError && (
                <p
                  role="alert"
                  className="text-xs"
                  style={{ color: "var(--status-err)" }}
                >
                  {eventModalError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {eventModal.editingEvent ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <a
                      href={buildGoogleCalendarUrl(eventModal.editingEvent)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ui-btn-outline h-9 px-2.5 text-xs sm:h-8"
                    >
                      <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>Google Calendar</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        const target = eventModal.editingEvent;
                        if (target) {
                          handleDownloadIcs(
                            [target],
                            `nook-su-kien-${toDayKey(
                              new Date(target.startAt)
                            )}.ics`
                          );
                        }
                      }}
                      className="ui-btn-outline h-9 px-2.5 text-xs sm:h-8"
                    >
                      <Download className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>Tải .ics</span>
                    </button>
                  </div>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEventModal(null);
                      setEventModalError(null);
                    }}
                    className="ui-btn-outline h-10 px-3 text-xs sm:h-9"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={savingEvent}
                    className="ui-btn-primary h-10 px-4 text-xs sm:h-9"
                  >
                    {savingEvent && (
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        strokeWidth={1.7}
                      />
                    )}
                    <span>
                      {eventModal.editingEvent ? "Lưu thay đổi" : "Tạo sự kiện"}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
