import {
  expandEventsForRange,
  type ExpandedCalendarOccurrence,
} from "@/lib/calendar/recurrence";
import { parseChecklistItems } from "@/lib/notes/checklist";
import type {
  CalendarEventDoc,
  DiagnosticRecord,
  DiagnosticSkill,
  InterviewCardDoc,
  NoteDoc,
  PomodoroSessionDoc,
  ProjectDoc,
} from "@/types/domain";

export interface TodayDotCell {
  dateKey: string;
  isPast: boolean;
  isToday: boolean;
  isTarget: boolean;
}

export interface TodayChecklistItem {
  lineIndex: number;
  text: string;
  checked: boolean;
}

const MS_PER_DAY = 86_400_000;

const DIAGNOSTIC_SKILL_LABELS: Array<{ skill: DiagnosticSkill; label: string }> = [
  { skill: "listening", label: "Nghe" },
  { skill: "vocabulary", label: "Từ vựng" },
  { skill: "grammar", label: "Ngữ pháp" },
  { skill: "reading", label: "Đọc hiểu" },
];

const WEEKDAYS_VI = [
  "Chủ Nhật",
  "Thứ Hai",
  "Thứ Ba",
  "Thứ Tư",
  "Thứ Năm",
  "Thứ Sáu",
  "Thứ Bảy",
] as const;

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function countWeekdaysAhead(todayStart: Date, daysLeft: number): number {
  if (daysLeft <= 0) {
    return 0;
  }

  const fullWeeks = Math.floor(daysLeft / 7);
  const remainder = daysLeft % 7;
  let count = fullWeeks * 5;

  for (let offset = 1; offset <= remainder; offset += 1) {
    const dow = new Date(
      todayStart.getFullYear(),
      todayStart.getMonth(),
      todayStart.getDate() + offset
    ).getDay();
    if (dow >= 1 && dow <= 5) {
      count += 1;
    }
  }

  return count;
}

/**
 * Computes signed countdown days, remaining Mon-Fri weekdays, `dd/MM` label, and a
 * 28-day Monday-first calendar dot grid for the active project.
 */
export function computeProjectCountdown(
  project: ProjectDoc | null,
  now: Date = new Date()
): {
  daysLeft: number | null;
  weekdaysLeft: number | null;
  targetLabel: string | null;
  dots: TodayDotCell[];
} {
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayUtc = Date.UTC(
    todayStart.getFullYear(),
    todayStart.getMonth(),
    todayStart.getDate()
  );
  const todayKey = toLocalDateKey(todayStart);

  const mondayOffset = (todayStart.getDay() + 6) % 7;
  const gridStart = new Date(
    todayStart.getFullYear(),
    todayStart.getMonth(),
    todayStart.getDate() - mondayOffset
  );

  let daysLeft: number | null = null;
  let weekdaysLeft: number | null = null;
  let targetLabel: string | null = null;
  let targetKey: string | null = null;

  if (
    project &&
    project.targetDate !== null &&
    project.targetDate !== undefined &&
    Number.isFinite(project.targetDate)
  ) {
    const targetDateObj = new Date(project.targetDate);
    const targetStart = new Date(
      targetDateObj.getFullYear(),
      targetDateObj.getMonth(),
      targetDateObj.getDate()
    );
    const targetUtc = Date.UTC(
      targetStart.getFullYear(),
      targetStart.getMonth(),
      targetStart.getDate()
    );
    targetKey = toLocalDateKey(targetStart);
    daysLeft = Math.round((targetUtc - todayUtc) / MS_PER_DAY);
    weekdaysLeft = countWeekdaysAhead(todayStart, daysLeft);
    targetLabel = `${String(targetStart.getDate()).padStart(2, "0")}/${String(
      targetStart.getMonth() + 1
    ).padStart(2, "0")}`;
  }

  const dots: TodayDotCell[] = [];
  for (let i = 0; i < 28; i += 1) {
    const cellDate = new Date(
      gridStart.getFullYear(),
      gridStart.getMonth(),
      gridStart.getDate() + i
    );
    const cellUtc = Date.UTC(
      cellDate.getFullYear(),
      cellDate.getMonth(),
      cellDate.getDate()
    );
    const dateKey = toLocalDateKey(cellDate);

    dots.push({
      dateKey,
      isPast: cellUtc < todayUtc,
      isToday: dateKey === todayKey,
      isTarget: targetKey !== null && dateKey === targetKey,
    });
  }

  return {
    daysLeft,
    weekdaysLeft,
    targetLabel,
    dots,
  };
}

/**
 * Selects the best note for the Today checklist card (pinned note with checklist items first,
 * else most recently updated note with checklist items, else pinned/latest note) and preserves
 * exact 0-based `lineIndex` for `toggleChecklistLine`.
 */
export function extractTodayChecklistNote(notes: readonly NoteDoc[]): {
  note: NoteDoc | null;
  items: TodayChecklistItem[];
} {
  if (notes.length === 0) {
    return { note: null, items: [] };
  }

  const parsed = notes.map((note) => ({
    note,
    items: parseChecklistItems(note.content),
  }));

  const byUpdatedDesc = <T extends { note: NoteDoc }>(a: T, b: T) =>
    b.note.updatedAt - a.note.updatedAt;

  const pinnedWithItems = parsed
    .filter((entry) => entry.note.pinned && entry.items.length > 0)
    .sort(byUpdatedDesc);

  const anyWithItems = parsed
    .filter((entry) => entry.items.length > 0)
    .sort(byUpdatedDesc);

  const pinnedFallback = parsed
    .filter((entry) => entry.note.pinned)
    .sort(byUpdatedDesc);

  const latestFallback = [...parsed].sort(byUpdatedDesc);

  const chosen =
    pinnedWithItems[0] ??
    anyWithItems[0] ??
    pinnedFallback[0] ??
    latestFallback[0];

  const items: TodayChecklistItem[] = chosen.items
    .map((item) => ({
      lineIndex: item.lineIndex,
      text: item.text,
      checked: item.checked,
    }))
    .sort(
      (a, b) => Number(a.checked) - Number(b.checked) || a.lineIndex - b.lineIndex
    );

  return {
    note: chosen.note,
    items,
  };
}

/**
 * Expands events over `[startOfToday, endOf(today + daysAhead)]`, returning today's count
 * and up to `maxItems` sorted upcoming occurrences.
 */
export function selectUpcomingEvents(
  events: readonly CalendarEventDoc[],
  now: Date = new Date(),
  daysAhead: number = 7,
  maxItems: number = 5
): {
  todayCount: number;
  upcoming: ExpandedCalendarOccurrence[];
} {
  const safeDaysAhead = Math.max(0, Math.floor(daysAhead));
  const safeMaxItems = Math.max(0, Math.floor(maxItems));

  const startOfTodayMs = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0
  ).getTime();

  const endOfTodayMs = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    23,
    59,
    59,
    999
  ).getTime();

  const endOfRangeMs = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + safeDaysAhead,
    23,
    59,
    59,
    999
  ).getTime();

  const expanded = expandEventsForRange([...events], startOfTodayMs, endOfRangeMs);
  const todayCount = expanded.filter(
    (occ) =>
      occ.occurrenceStartAt >= startOfTodayMs &&
      occ.occurrenceStartAt <= endOfTodayMs
  ).length;

  return {
    todayCount,
    upcoming: expanded.slice(0, safeMaxItems),
  };
}

/**
 * Maps a TOEIC diagnostic record's 4 skills into integer percentages (`0..100`).
 */
export function computeDiagnosticSkillPercentages(
  record: DiagnosticRecord | null
): Array<{ skill: DiagnosticSkill; label: string; pct: number }> {
  return DIAGNOSTIC_SKILL_LABELS.map(({ skill, label }) => {
    const score = record?.skillScores?.[skill];
    if (
      !score ||
      !Number.isFinite(score.correct) ||
      !Number.isFinite(score.total) ||
      score.total <= 0
    ) {
      return { skill, label, pct: 0 };
    }
    const pct = Math.min(
      100,
      Math.max(0, Math.round((score.correct / score.total) * 100))
    );
    return { skill, label, pct };
  });
}

/**
 * Counts completed Pomodoro sessions whose local `dayKey` matches `now`.
 */
export function countTodayPomodoroSessions(
  sessions: readonly PomodoroSessionDoc[],
  now: Date = new Date()
): number {
  const todayKey = toLocalDateKey(now);
  return sessions.filter((session) => session.dayKey === todayKey).length;
}

/**
 * Counts interview/defense SRS cards that are new or due for review at `nowMs`.
 */
export function countDueInterviewCards(
  cards: readonly InterviewCardDoc[],
  nowMs: number = Date.now()
): number {
  return cards.filter(
    (card) => card.status === "new" || card.nextReviewAt <= nowMs
  ).length;
}

/**
 * Formats a Vietnamese date header such as `"Thứ Ba, 15 Tháng 12"`.
 */
export function formatTodayDateHeaderVi(now: Date = new Date()): string {
  const weekday = WEEKDAYS_VI[now.getDay()];
  return `${weekday}, ${now.getDate()} Tháng ${now.getMonth() + 1}`;
}
