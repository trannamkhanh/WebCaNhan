import { describe, expect, it } from "vitest";
import type {
  CalendarEventDoc,
  DiagnosticRecord,
  InterviewCardDoc,
  NoteDoc,
  PomodoroSessionDoc,
  ProjectDoc,
} from "@/types/domain";
import {
  computeDiagnosticSkillPercentages,
  computeProjectCountdown,
  countDueInterviewCards,
  countTodayPomodoroSessions,
  extractTodayChecklistNote,
  formatTodayDateHeaderVi,
  selectUpcomingEvents,
} from "./summary";

function makeNote(overrides: Partial<NoteDoc> = {}): NoteDoc {
  return {
    id: "note-1",
    title: "Ghi chú",
    content: "",
    tags: [],
    pinned: false,
    ignoredLineKeys: [],
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

function makeProject(overrides: Partial<ProjectDoc> = {}): ProjectDoc {
  return {
    id: "proj-1",
    name: "Đồ án tốt nghiệp",
    description: "",
    courseCode: "SE400",
    githubRepo: "user/repo",
    targetDate: null,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

function makeEvent(overrides: Partial<CalendarEventDoc> = {}): CalendarEventDoc {
  return {
    id: "evt-1",
    title: "Họp nhóm",
    description: "",
    startAt: new Date(2026, 11, 15, 9, 0, 0).getTime(),
    endAt: new Date(2026, 11, 15, 10, 0, 0).getTime(),
    allDay: false,
    color: "#18181b",
    reminderMinutes: 10,
    sourceNoteId: null,
    sourceLineKey: null,
    autoDetected: false,
    recurrence: null,
    completed: false,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

function makeInterviewCard(
  overrides: Partial<InterviewCardDoc> = {}
): InterviewCardDoc {
  return {
    id: "card-1",
    category: "defense",
    question: "Why this architecture?",
    answer: "Because...",
    keyPoints: [],
    isCustom: false,
    status: "learning",
    correctCount: 0,
    wrongCount: 0,
    nextReviewAt: 1000,
    lastReviewedAt: 0,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

describe("today summary helpers", () => {
  describe("computeProjectCountdown", () => {
    it("returns null metrics and 28-day Monday-first dot grid when project or targetDate is missing", () => {
      // Tuesday Dec 15, 2026
      const now = new Date(2026, 11, 15, 14, 30, 0);

      const nullRes = computeProjectCountdown(null, now);
      expect(nullRes.daysLeft).toBeNull();
      expect(nullRes.weekdaysLeft).toBeNull();
      expect(nullRes.targetLabel).toBeNull();
      expect(nullRes.dots).toHaveLength(28);
      // Monday Dec 14 is past, Tuesday Dec 15 is today, rest are future
      expect(nullRes.dots[0]).toEqual({
        dateKey: "2026-12-14",
        isPast: true,
        isToday: false,
        isTarget: false,
      });
      expect(nullRes.dots[1]).toEqual({
        dateKey: "2026-12-15",
        isPast: false,
        isToday: true,
        isTarget: false,
      });
      expect(nullRes.dots[27]).toEqual({
        dateKey: "2027-01-10",
        isPast: false,
        isToday: false,
        isTarget: false,
      });

      const noTargetRes = computeProjectCountdown(makeProject({ targetDate: null }), now);
      expect(noTargetRes.daysLeft).toBeNull();
      expect(noTargetRes.dots).toHaveLength(28);
    });

    it("computes daysLeft, weekdaysLeft, dd/MM targetLabel, and marks target dot within 28-day window", () => {
      // Tuesday Dec 15, 2026 -> Target Friday Dec 25, 2026 (10 days, 8 weekdays: Wed 16, Thu 17, Fri 18, Mon 21..Fri 25)
      const now = new Date(2026, 11, 15, 20, 0, 0);
      const target = new Date(2026, 11, 25, 9, 0, 0).getTime();
      const res = computeProjectCountdown(makeProject({ targetDate: target }), now);

      expect(res.daysLeft).toBe(10);
      expect(res.weekdaysLeft).toBe(8);
      expect(res.targetLabel).toBe("25/12");
      expect(res.dots).toHaveLength(28);

      const targetDots = res.dots.filter((d) => d.isTarget);
      expect(targetDots).toHaveLength(1);
      expect(targetDots[0].dateKey).toBe("2026-12-25");
    });

    it("handles targetDate beyond 28-day window, today, and overdue targets", () => {
      const now = new Date(2026, 11, 15, 10, 0, 0);

      // Far future: Jan 20, 2027 (36 days away, outside Dec 14..Jan 10 window)
      const farRes = computeProjectCountdown(
        makeProject({ targetDate: new Date(2027, 0, 20, 8, 0, 0).getTime() }),
        now
      );
      expect(farRes.daysLeft).toBe(36);
      expect(farRes.weekdaysLeft).toBe(26);
      expect(farRes.targetLabel).toBe("20/01");
      expect(farRes.dots.every((d) => !d.isTarget)).toBe(true);

      // Today
      const todayRes = computeProjectCountdown(
        makeProject({ targetDate: new Date(2026, 11, 15, 23, 59, 0).getTime() }),
        now
      );
      expect(todayRes.daysLeft).toBe(0);
      expect(todayRes.weekdaysLeft).toBe(0);
      expect(todayRes.targetLabel).toBe("15/12");
      expect(todayRes.dots.find((d) => d.isToday)?.isTarget).toBe(true);

      // Overdue (Dec 12, 2026 = -3 days)
      const overdueRes = computeProjectCountdown(
        makeProject({ targetDate: new Date(2026, 11, 12, 12, 0, 0).getTime() }),
        now
      );
      expect(overdueRes.daysLeft).toBe(-3);
      expect(overdueRes.weekdaysLeft).toBe(0);
      expect(overdueRes.targetLabel).toBe("12/12");
    });
  });

  describe("extractTodayChecklistNote", () => {
    it("returns null and empty items when notes list is empty", () => {
      expect(extractTodayChecklistNote([])).toEqual({ note: null, items: [] });
    });

    it("prioritizes pinned note with checklist items over newer unpinned checklist note", () => {
      const olderPinnedWithList = makeNote({
        id: "pinned-list",
        pinned: true,
        updatedAt: 2000,
        content: "Intro\n- [x] Xong bước 1\n- [ ] Làm bước 2\n- [ ] Làm bước 3",
      });
      const newerUnpinnedWithList = makeNote({
        id: "unpinned-list",
        pinned: false,
        updatedAt: 9000,
        content: "- [ ] Việc mới hơn",
      });
      const pinnedNoList = makeNote({
        id: "pinned-empty",
        pinned: true,
        updatedAt: 10000,
        content: "Chỉ có văn bản bình thường",
      });

      const res = extractTodayChecklistNote([
        pinnedNoList,
        newerUnpinnedWithList,
        olderPinnedWithList,
      ]);

      expect(res.note?.id).toBe("pinned-list");
      // Unchecked items come first or preserve exact lineIndex for toggleChecklistLine
      expect(res.items).toEqual([
        { lineIndex: 2, text: "Làm bước 2", checked: false },
        { lineIndex: 3, text: "Làm bước 3", checked: false },
        { lineIndex: 1, text: "Xong bước 1", checked: true },
      ]);
    });

    it("falls back to most recently updated note with checklist, then pinned/latest note without items", () => {
      const olderList = makeNote({
        id: "old-list",
        pinned: false,
        updatedAt: 1000,
        content: "- [ ] Task cũ",
      });
      const newerList = makeNote({
        id: "new-list",
        pinned: false,
        updatedAt: 5000,
        content: "* [ ] Task mới",
      });

      const pickedList = extractTodayChecklistNote([olderList, newerList]);
      expect(pickedList.note?.id).toBe("new-list");
      expect(pickedList.items).toEqual([
        { lineIndex: 0, text: "Task mới", checked: false },
      ]);

      const pinnedPlain = makeNote({
        id: "pinned-plain",
        pinned: true,
        updatedAt: 1000,
        content: "Ghi chú ghim",
      });
      const newerPlain = makeNote({
        id: "new-plain",
        pinned: false,
        updatedAt: 8000,
        content: "Ghi chú mới",
      });

      expect(extractTodayChecklistNote([newerPlain, pinnedPlain])).toEqual({
        note: pinnedPlain,
        items: [],
      });

      expect(extractTodayChecklistNote([
        makeNote({ id: "a", updatedAt: 100 }),
        makeNote({ id: "b", updatedAt: 500 }),
      ]).note?.id).toBe("b");
    });
  });

  describe("selectUpcomingEvents", () => {
    it("expands recurring & one-off events over [startOfToday, today + daysAhead], counts today, and caps maxItems", () => {
      const now = new Date(2026, 11, 15, 11, 0, 0); // Dec 15, 2026
      const events: CalendarEventDoc[] = [
        makeEvent({
          id: "yesterday",
          title: "Hôm qua",
          startAt: new Date(2026, 11, 14, 15, 0, 0).getTime(),
          endAt: null,
        }),
        makeEvent({
          id: "today-morning",
          title: "Sáng nay",
          startAt: new Date(2026, 11, 15, 8, 30, 0).getTime(),
          endAt: null,
        }),
        makeEvent({
          id: "daily-standup",
          title: "Daily",
          startAt: new Date(2026, 11, 14, 9, 0, 0).getTime(),
          endAt: null,
          recurrence: { freq: "daily", interval: 1 },
        }),
        makeEvent({
          id: "beyond-window",
          title: "Tuần sau nữa",
          startAt: new Date(2026, 11, 30, 10, 0, 0).getTime(),
          endAt: null,
        }),
      ];

      const res = selectUpcomingEvents(events, now, 7, 5);
      // Today (Dec 15): today-morning (8:30) + daily-standup (9:00) = 2
      expect(res.todayCount).toBe(2);
      // Total occurrences in Dec 15..Dec 22: 1 (today-morning) + 8 (daily-standup Dec 15..22) = 9, capped to 5
      expect(res.upcoming).toHaveLength(5);
      expect(res.upcoming[0].masterEvent.id).toBe("today-morning");
      expect(res.upcoming[1].occurrenceKey).toBe("daily-standup@2026-12-15");
      expect(res.upcoming[4].occurrenceKey).toBe("daily-standup@2026-12-18");
    });
  });

  describe("computeDiagnosticSkillPercentages", () => {
    it("returns zero percentages when record is null or totals are 0", () => {
      const nullRes = computeDiagnosticSkillPercentages(null);
      expect(nullRes).toEqual([
        { skill: "listening", label: "Nghe", pct: 0 },
        { skill: "vocabulary", label: "Từ vựng", pct: 0 },
        { skill: "grammar", label: "Ngữ pháp", pct: 0 },
        { skill: "reading", label: "Đọc hiểu", pct: 0 },
      ]);

      const zeroRecord = {
        skillScores: {
          listening: { correct: 0, total: 0 },
          vocabulary: { correct: 2, total: 0 },
          grammar: { correct: 3, total: 4 },
          reading: { correct: 5, total: 5 },
        },
      } as DiagnosticRecord;

      expect(computeDiagnosticSkillPercentages(zeroRecord)).toEqual([
        { skill: "listening", label: "Nghe", pct: 0 },
        { skill: "vocabulary", label: "Từ vựng", pct: 0 },
        { skill: "grammar", label: "Ngữ pháp", pct: 75 },
        { skill: "reading", label: "Đọc hiểu", pct: 100 },
      ]);
    });

    it("returns zero percentages when score values are NaN or Infinity", () => {
      const nonFiniteRecord = {
        skillScores: {
          listening: { correct: Number.NaN, total: 10 },
          vocabulary: { correct: 5, total: Number.POSITIVE_INFINITY },
          grammar: { correct: Number.POSITIVE_INFINITY, total: 10 },
          reading: { correct: 3, total: Number.NaN },
        },
      } as DiagnosticRecord;

      expect(computeDiagnosticSkillPercentages(nonFiniteRecord)).toEqual([
        { skill: "listening", label: "Nghe", pct: 0 },
        { skill: "vocabulary", label: "Từ vựng", pct: 0 },
        { skill: "grammar", label: "Ngữ pháp", pct: 0 },
        { skill: "reading", label: "Đọc hiểu", pct: 0 },
      ]);
    });
  });

  describe("countTodayPomodoroSessions", () => {
    it("counts sessions matching local YYYY-MM-DD dayKey", () => {
      const now = new Date(2026, 11, 5, 16, 0, 0); // 2026-12-05
      const sessions: PomodoroSessionDoc[] = [
        {
          id: "p1",
          category: "work",
          label: "Code",
          durationMinutes: 25,
          completedAt: 1,
          dayKey: "2026-12-05",
        },
        {
          id: "p2",
          category: "toeic",
          label: "Reading",
          durationMinutes: 25,
          completedAt: 2,
          dayKey: "2026-12-05",
        },
        {
          id: "p3",
          category: "work",
          label: "Old",
          durationMinutes: 25,
          completedAt: 3,
          dayKey: "2026-12-04",
        },
      ];

      expect(countTodayPomodoroSessions(sessions, now)).toBe(2);
    });
  });

  describe("countDueInterviewCards", () => {
    it("counts new cards and cards with nextReviewAt <= nowMs", () => {
      const nowMs = 5000;
      const cards: InterviewCardDoc[] = [
        makeInterviewCard({ id: "c1", status: "new", nextReviewAt: 99999 }),
        makeInterviewCard({ id: "c2", status: "learning", nextReviewAt: 5000 }),
        makeInterviewCard({ id: "c3", status: "mastered", nextReviewAt: 4000 }),
        makeInterviewCard({ id: "c4", status: "learning", nextReviewAt: 5001 }),
      ];

      expect(countDueInterviewCards(cards, nowMs)).toBe(3);
    });
  });

  describe("formatTodayDateHeaderVi", () => {
    it("formats Vietnamese weekday and day/month label", () => {
      expect(formatTodayDateHeaderVi(new Date(2026, 11, 15, 9, 0, 0))).toBe(
        "Thứ Ba, 15 Tháng 12"
      );
      expect(formatTodayDateHeaderVi(new Date(2026, 11, 20, 9, 0, 0))).toBe(
        "Chủ Nhật, 20 Tháng 12"
      );
      expect(formatTodayDateHeaderVi(new Date(2026, 11, 14, 9, 0, 0))).toBe(
        "Thứ Hai, 14 Tháng 12"
      );
    });
  });
});
