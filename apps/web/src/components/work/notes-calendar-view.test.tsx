import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CalendarEventDoc, NoteDoc } from "@/types/domain";
import {
  NotesCalendarView,
  validateEventScheduleInput,
} from "./notes-calendar-view";

const authState = vi.hoisted(() => ({
  isDemoMode: true,
  uid: "demo-user",
}));

const firestoreHandlers = vi.hoisted(() => ({
  notesNext: null as ((snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => void) | null,
  notesError: null as ((err: Error) => void) | null,
  eventsNext: null as ((snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => void) | null,
  eventsError: null as ((err: Error) => void) | null,
  unsubNotes: vi.fn(),
  unsubEvents: vi.fn(),
}));

const syncSpies = vi.hoisted(() => ({
  saveNoteWithCalendarBatch: vi.fn(),
  deleteNoteWithCalendarBatch: vi.fn(),
  saveStandaloneEvent: vi.fn(),
  deleteCalendarEvent: vi.fn(),
}));

vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({
    status: "ready",
    user: {
      uid: authState.uid,
      email: authState.isDemoMode ? "demo@nook.local" : "user@nook.local",
      displayName: "Người dùng",
      photoURL: null,
    },
    profile: null,
    isOwner: false,
    errorMessage: null,
    getIdToken: vi.fn(),
    signInWithGoogle: vi.fn(),
    signOutUser: vi.fn(),
    enterDemoPreview: vi.fn(),
    isDemoMode: authState.isDemoMode,
  }),
}));

vi.mock("@/lib/firebase/client", () => ({
  isFirebaseConfigured: () => true,
  getFirestoreDb: () => ({ __mockDb: true }),
}));

vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, ...segments: string[]) => ({
    path: segments.join("/"),
  }),
  query: (colRef: { path: string }) => ({ path: colRef.path }),
  orderBy: () => ({}),
  onSnapshot: (
    q: { path: string },
    onNext: (snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => void,
    onError: (err: Error) => void
  ) => {
    if (q.path.endsWith("/notes")) {
      firestoreHandlers.notesNext = onNext;
      firestoreHandlers.notesError = onError;
      return firestoreHandlers.unsubNotes;
    }
    firestoreHandlers.eventsNext = onNext;
    firestoreHandlers.eventsError = onError;
    return firestoreHandlers.unsubEvents;
  },
}));

vi.mock("@/lib/notes/sync", async () => {
  const actual = await vi.importActual<typeof import("@/lib/notes/sync")>(
    "@/lib/notes/sync"
  );
  return {
    ...actual,
    saveNoteWithCalendarBatch: (...args: unknown[]) =>
      syncSpies.saveNoteWithCalendarBatch(...args),
    deleteNoteWithCalendarBatch: (...args: unknown[]) =>
      syncSpies.deleteNoteWithCalendarBatch(...args),
    saveStandaloneEvent: (...args: unknown[]) =>
      syncSpies.saveStandaloneEvent(...args),
    deleteCalendarEvent: (...args: unknown[]) =>
      syncSpies.deleteCalendarEvent(...args),
  };
});

function makeSnap<T extends { id: string }>(docs: T[]) {
  return {
    docs: docs.map((item) => ({
      id: item.id,
      data: () => item as unknown as Record<string, unknown>,
    })),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 10, 8, 55, 0)); // 10/12/2026 08:55
  authState.isDemoMode = true;
  authState.uid = "demo-user";
  firestoreHandlers.notesNext = null;
  firestoreHandlers.notesError = null;
  firestoreHandlers.eventsNext = null;
  firestoreHandlers.eventsError = null;
  firestoreHandlers.unsubNotes.mockClear();
  firestoreHandlers.unsubEvents.mockClear();
  syncSpies.saveNoteWithCalendarBatch.mockReset();
  syncSpies.deleteNoteWithCalendarBatch.mockReset();
  syncSpies.saveStandaloneEvent.mockReset();
  syncSpies.deleteCalendarEvent.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("NotesCalendarView (demo mode)", () => {
  it("renders seeded notes, skips non-time lines, fires in-tab reminder once, and prevents unlinked lines from resurrecting", () => {
    const onCountChange = vi.fn();
    render(<NotesCalendarView onTodayEventCountChange={onCountChange} />);

    expect(onCountChange).toHaveBeenCalledWith(5);

    const extractedHeader = screen.getByText("Đã gắn lên lịch");
    const extractedContainer = extractedHeader.closest("div")!.parentElement!;
    expect(within(extractedContainer).queryByText(/250k/i)).toBeNull();
    expect(
      within(extractedContainer).getByText("Họp chốt tiến độ team")
    ).toBeTruthy();

    const banner = screen.getByRole("status");
    expect(within(banner).getByText("Nhắc lịch sắp tới")).toBeTruthy();
    expect(
      within(banner).getByText("Họp chốt tiến độ team")
    ).toBeTruthy();

    fireEvent.click(within(banner).getByRole("button", { name: "Đã hiểu" }));
    expect(screen.queryByRole("status")).toBeNull();

    const unlinkButtons = within(extractedContainer).getAllByRole("button", {
      name: /Bỏ khỏi lịch/i,
    });
    fireEvent.click(unlinkButtons[0]);

    expect(onCountChange).toHaveBeenLastCalledWith(4);

    const textarea = screen.getByLabelText("Nội dung ghi chú");
    fireEvent.change(textarea, {
      target: {
        value:
          "09:00 Họp chốt tiến độ team\n14h30 Nộp báo cáo tuần\nmai 8h sáng Khám răng\n18:00 Chạy bộ công viên",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /Lưu & đồng bộ/i }));

    expect(onCountChange).toHaveBeenLastCalledWith(5);
    expect(
      within(extractedContainer).getByRole("button", { name: /Gắn lại/i })
    ).toBeTruthy();
  });

  it("validates standalone event modal end time, preserves focus on non-title edits, and creates event", () => {
    const onCountChange = vi.fn();
    render(<NotesCalendarView onTodayEventCountChange={onCountChange} />);

    fireEvent.click(screen.getByRole("button", { name: /^Sự kiện$/i }));
    const dialog = screen.getByRole("dialog");

    // Flush initial 10ms focus timer once on open
    act(() => {
      vi.advanceTimersByTime(20);
    });
    const titleInput = within(dialog).getByLabelText("Tiêu đề");
    expect(document.activeElement).toBe(titleInput);

    // Move focus to description and edit + toggle reminder; focus must NOT jump back to title
    const descInput = within(dialog).getByLabelText("Mô tả thêm");
    descInput.focus();
    expect(document.activeElement).toBe(descInput);
    fireEvent.change(descInput, { target: { value: "Phòng họp tầng 3" } });
    act(() => {
      vi.advanceTimersByTime(25);
    });
    expect(document.activeElement).toBe(descInput);

    const reminderBtn = within(dialog).getByRole("button", { name: "30 phút" });
    reminderBtn.focus();
    fireEvent.click(reminderBtn);
    act(() => {
      vi.advanceTimersByTime(25);
    });
    expect(document.activeElement).not.toBe(titleInput);

    fireEvent.change(titleInput, {
      target: { value: "Họp khách hàng mới" },
    });
    fireEvent.change(within(dialog).getByLabelText("Giờ bắt đầu"), {
      target: { value: "15:00" },
    });
    fireEvent.change(
      within(dialog).getByLabelText("Giờ kết thúc (tùy chọn)"),
      {
        target: { value: "14:00" },
      }
    );

    fireEvent.click(within(dialog).getByRole("button", { name: "Tạo sự kiện" }));
    expect(
      within(dialog).getByText("Giờ kết thúc phải sau hoặc bằng giờ bắt đầu.")
    ).toBeTruthy();

    fireEvent.change(
      within(dialog).getByLabelText("Giờ kết thúc (tùy chọn)"),
      {
        target: { value: "16:30" },
      }
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Tạo sự kiện" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Họp khách hàng mới")).toBeTruthy();
    expect(onCountChange).toHaveBeenLastCalledWith(6);
  });

  it("rejects impossible calendar dates (2026-02-31) and out-of-range times in event modal", () => {
    expect(
      validateEventScheduleInput({
        dateStr: "2026-02-31",
        allDay: false,
        startTimeStr: "09:00",
        endTimeStr: "",
      })
    ).toEqual({ ok: false, error: "Ngày không hợp lệ." });

    expect(
      validateEventScheduleInput({
        dateStr: "2026-02-29",
        allDay: true,
        startTimeStr: "09:00",
        endTimeStr: "",
      })
    ).toEqual({ ok: false, error: "Ngày không hợp lệ." });

    expect(
      validateEventScheduleInput({
        dateStr: "2024-02-29",
        allDay: true,
        startTimeStr: "09:00",
        endTimeStr: "",
      }).ok
    ).toBe(true);

    expect(
      validateEventScheduleInput({
        dateStr: "2026-12-10",
        allDay: false,
        startTimeStr: "25:00",
        endTimeStr: "",
      })
    ).toEqual({ ok: false, error: "Giờ bắt đầu không hợp lệ." });

    expect(
      validateEventScheduleInput({
        dateStr: "2026-12-10",
        allDay: false,
        startTimeStr: "09:00",
        endTimeStr: "12:60",
      })
    ).toEqual({ ok: false, error: "Giờ kết thúc không hợp lệ." });

    expect(
      validateEventScheduleInput({
        dateStr: "2026-12-10",
        allDay: false,
        startTimeStr: "23:59",
        endTimeStr: "23:59",
      }).ok
    ).toBe(true);

    render(<NotesCalendarView />);

    fireEvent.click(screen.getByRole("button", { name: /^Sự kiện$/i }));
    const dialog = screen.getByRole("dialog");

    fireEvent.change(within(dialog).getByLabelText("Tiêu đề"), {
      target: { value: "Sự kiện kiểm thử" },
    });
    fireEvent.change(within(dialog).getByLabelText("Ngày"), {
      target: { value: "" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Tạo sự kiện" }));
    expect(within(dialog).getByText("Ngày không hợp lệ.")).toBeTruthy();

    fireEvent.change(within(dialog).getByLabelText("Ngày"), {
      target: { value: "2026-12-10" },
    });
    fireEvent.change(within(dialog).getByLabelText("Giờ bắt đầu"), {
      target: { value: "" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Tạo sự kiện" }));
    expect(within(dialog).getByText("Giờ bắt đầu không hợp lệ.")).toBeTruthy();
  });
});

describe("NotesCalendarView (authenticated mode)", () => {
  beforeEach(() => {
    authState.isDemoMode = false;
    authState.uid = "user-auth-1";
  });

  it("caches exact returned createdAt from saveNoteWithCalendarBatch across consecutive saves before snapshot arrives", async () => {
    const actualSync = await vi.importActual<typeof import("@/lib/notes/sync")>(
      "@/lib/notes/sync"
    );
    const actualParser = await vi.importActual<
      typeof import("@/lib/notes/time-parser")
    >("@/lib/notes/time-parser");

    const note: NoteDoc = {
      id: "note-a",
      title: "Kế hoạch",
      content: "",
      tags: [],
      pinned: false,
      ignoredLineKeys: [],
      createdAt: 1_000_000,
      updatedAt: 1_000_000,
    };

    // Simulate saveNoteWithCalendarBatch assigning a server/batch timestamp +5ms from Date.now()
    syncSpies.saveNoteWithCalendarBatch.mockImplementation(
      async (
        _uid: string,
        savedNote: NoteDoc,
        existingLinked: CalendarEventDoc[],
        refDate: Date
      ) => {
        const batchNow = Date.now() + 5;
        const parsed = actualParser.parseNoteScheduleLines(
          savedNote.content,
          refDate,
          savedNote.ignoredLineKeys
        );
        return actualSync.computeEventSyncOps(
          savedNote.id,
          parsed,
          existingLinked,
          batchNow
        );
      }
    );

    render(<NotesCalendarView />);

    act(() => {
      firestoreHandlers.notesNext?.(makeSnap([note]));
      firestoreHandlers.eventsNext?.(makeSnap([]));
    });

    const textarea = screen.getByLabelText("Nội dung ghi chú");

    // Save #1 adds 09:00 line; returned event gets createdAt = now + 5
    fireEvent.change(textarea, {
      target: { value: "09:00 Họp đầu ngày" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Lưu & đồng bộ/i }));
    });

    const firstResult = await syncSpies.saveNoteWithCalendarBatch.mock.results[0]
      .value;
    const expectedCreatedAt = firstResult.toUpsert[0].createdAt;

    // Save #2 adds 14:00 line BEFORE onSnapshot emits; existingLinked MUST carry expectedCreatedAt
    fireEvent.change(textarea, {
      target: { value: "09:00 Họp đầu ngày\n14:00 Nộp báo cáo" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Lưu & đồng bộ/i }));
    });

    const secondCallExistingLinked =
      syncSpies.saveNoteWithCalendarBatch.mock.calls[1][2] as CalendarEventDoc[];
    expect(secondCallExistingLinked).toHaveLength(1);
    expect(secondCallExistingLinked[0].createdAt).toBe(expectedCreatedAt);
  });

  it("serializes deleteNoteWithCalendarBatch behind an in-flight save so newly created linked events are also deleted", async () => {
    const note: NoteDoc = {
      id: "note-race",
      title: "Ghi chú nhanh",
      content: "09:00 Việc cần làm",
      tags: [],
      pinned: false,
      ignoredLineKeys: [],
      createdAt: 2_000_000,
      updatedAt: 2_000_000,
    };

    let resolveSave!: (val: {
      toUpsert: CalendarEventDoc[];
      toDeleteIds: string[];
    }) => void;
    syncSpies.saveNoteWithCalendarBatch.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        })
    );
    syncSpies.deleteNoteWithCalendarBatch.mockResolvedValue(undefined);

    render(<NotesCalendarView />);
    act(() => {
      firestoreHandlers.notesNext?.(makeSnap([note]));
      firestoreHandlers.eventsNext?.(makeSnap([]));
    });

    // Trigger save and drain microtask queue so saveNoteWithCalendarBatch is actively in flight
    fireEvent.change(screen.getByLabelText("Nội dung ghi chú"), {
      target: { value: "09:00 Việc cần làm\n15:00 Họp mới" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Lưu & đồng bộ/i }));
      await Promise.resolve();
    });
    expect(syncSpies.saveNoteWithCalendarBatch).toHaveBeenCalledTimes(1);

    // Immediately click Delete while save is still in flight
    fireEvent.click(
      screen.getByRole("button", { name: "Xóa ghi chú Ghi chú nhanh" })
    );
    expect(syncSpies.deleteNoteWithCalendarBatch).not.toHaveBeenCalled();

    const createdEv: CalendarEventDoc = {
      id: "note_note-race_ln_abc",
      title: "Họp mới",
      description: "",
      startAt: new Date(2026, 11, 10, 15, 0, 0).getTime(),
      endAt: null,
      allDay: false,
      color: "#52525b",
      reminderMinutes: 10,
      sourceNoteId: "note-race",
      sourceLineKey: "ln_abc",
      autoDetected: true,
      createdAt: 2_000_100,
      updatedAt: 2_000_100,
    };

    await act(async () => {
      resolveSave({ toUpsert: [createdEv], toDeleteIds: [] });
    });

    expect(syncSpies.deleteNoteWithCalendarBatch).toHaveBeenCalledTimes(1);
    expect(syncSpies.deleteNoteWithCalendarBatch).toHaveBeenCalledWith(
      "user-auth-1",
      "note-race",
      ["note_note-race_ln_abc"]
    );
  });

  it("keeps notes and events snapshot error banners independent and preserves unsaved draft when switch flush fails", async () => {
    const note1: NoteDoc = {
      id: "n1",
      title: "Ghi chú 1",
      content: "Nội dung ban đầu",
      tags: [],
      pinned: false,
      ignoredLineKeys: [],
      createdAt: 1000,
      updatedAt: 2000,
    };
    const note2: NoteDoc = {
      id: "n2",
      title: "Ghi chú 2",
      content: "Nội dung 2",
      tags: [],
      pinned: false,
      ignoredLineKeys: [],
      createdAt: 1000,
      updatedAt: 1500,
    };

    render(<NotesCalendarView />);

    // Emit notes error, then emit healthy events snapshot: notes error must NOT be cleared
    act(() => {
      firestoreHandlers.notesError?.(new Error("notes failed"));
      firestoreHandlers.eventsNext?.(makeSnap([]));
    });
    expect(
      screen.getByText("Không thể tải danh sách ghi chú lúc này. Vui lòng thử lại.")
    ).toBeTruthy();

    // Emit healthy notes snapshot (clears notes error) and error on events snapshot
    act(() => {
      firestoreHandlers.notesNext?.(makeSnap([note1, note2]));
      firestoreHandlers.eventsError?.(new Error("events failed"));
    });
    expect(
      screen.queryByText(
        "Không thể tải danh sách ghi chú lúc này. Vui lòng thử lại."
      )
    ).toBeNull();
    expect(
      screen.getByText("Không thể đồng bộ dữ liệu lịch lúc này. Vui lòng thử lại.")
    ).toBeTruthy();

    // Edit note1 and try switching to note2 while save fails: must stay on note1 and preserve draft
    syncSpies.saveNoteWithCalendarBatch.mockRejectedValueOnce(
      new Error("network down")
    );
    const textarea = screen.getByLabelText("Nội dung ghi chú") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "Nội dung chưa kịp lưu" } });

    await act(async () => {
      fireEvent.click(screen.getByText("Ghi chú 2"));
    });

    expect(textarea.value).toBe("Nội dung chưa kịp lưu");
    expect(
      screen.getByText("Không thể lưu ghi chú và đồng bộ lịch. Vui lòng thử lại.")
    ).toBeTruthy();
  });

  it("uses draftIgnoredKeys (not stale sourceNote.ignoredLineKeys) and retains newest muted key at 50-key cap", async () => {
    const actualSync = await vi.importActual<typeof import("@/lib/notes/sync")>(
      "@/lib/notes/sync"
    );
    const actualParser = await vi.importActual<
      typeof import("@/lib/notes/time-parser")
    >("@/lib/notes/time-parser");

    const oldKeys = Array.from({ length: 50 }, (_, i) => `ln_obsolete_${i}`);
    const content = "09:00 Họp sáng\n14:00 Họp chiều";
    const parsed = actualParser.parseNoteScheduleLines(content, new Date(2026, 11, 10), []);
    const ops = actualSync.computeEventSyncOps("note-50", parsed, [], 1000);

    const note: NoteDoc = {
      id: "note-50",
      title: "Ghi chú 50",
      content,
      tags: [],
      pinned: false,
      ignoredLineKeys: oldKeys,
      createdAt: 1000,
      updatedAt: 1000,
    };

    syncSpies.saveNoteWithCalendarBatch.mockResolvedValue({
      toUpsert: [],
      toDeleteIds: [],
    });

    render(<NotesCalendarView />);
    act(() => {
      firestoreHandlers.notesNext?.(makeSnap([note]));
      firestoreHandlers.eventsNext?.(makeSnap(ops.toUpsert));
    });

    // Unmute/edit via draft first (by deleting one event from calendar -> saves nextIgnored)
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Bỏ Họp sáng khỏi lịch" })
      );
    });

    const firstSavedNote = syncSpies.saveNoteWithCalendarBatch.mock
      .calls[0][1] as NoteDoc;
    expect(firstSavedNote.ignoredLineKeys).toContain(parsed[0].lineKey);
    expect(firstSavedNote.ignoredLineKeys.length).toBeLessThanOrEqual(50);

    // Before onSnapshot updates `notes`, delete the second event from calendar:
    // draftIgnoredKeys already holds parsed[0].lineKey, so BOTH keys must be present!
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Bỏ Họp chiều khỏi lịch" })
      );
    });

    const secondSavedNote = syncSpies.saveNoteWithCalendarBatch.mock
      .calls[1][1] as NoteDoc;
    expect(secondSavedNote.ignoredLineKeys).toContain(parsed[0].lineKey);
    expect(secondSavedNote.ignoredLineKeys).toContain(parsed[1].lineKey);
  });

  it("preserves recurrence and completed fields from Firestore snapshots", () => {
    const mondayMs = new Date(2026, 11, 14, 8, 0, 0).getTime();
    const recurringEv: CalendarEventDoc = {
      id: "ev-rec-snap",
      title: "Họp đầu tuần",
      description: "",
      startAt: mondayMs,
      endAt: null,
      allDay: false,
      color: "#18181b",
      reminderMinutes: 10,
      sourceNoteId: null,
      sourceLineKey: null,
      autoDetected: false,
      recurrence: { freq: "weekly", interval: 1, byWeekday: [1, 3] },
      completed: false,
      createdAt: 1000,
      updatedAt: 1000,
    };

    render(<NotesCalendarView />);
    act(() => {
      firestoreHandlers.notesNext?.(makeSnap([]));
      firestoreHandlers.eventsNext?.(makeSnap([recurringEv]));
    });

    fireEvent.click(screen.getByRole("button", { name: "Chọn ngày 16/12/2026" }));
    expect(screen.getByText("Họp đầu tuần")).toBeTruthy();
    expect(screen.getByText("Mỗi T2, T4")).toBeTruthy();
  });

  it("renders checklist panel, toggles [ ] to [x], persists completed state, and suppresses reminders", async () => {
    const actualSync = await vi.importActual<typeof import("@/lib/notes/sync")>(
      "@/lib/notes/sync"
    );
    const actualParser = await vi.importActual<
      typeof import("@/lib/notes/time-parser")
    >("@/lib/notes/time-parser");

    const note: NoteDoc = {
      id: "note-chk",
      title: "Việc tuần này",
      content: "- [ ] 18h thứ 6 nộp báo cáo\n- [x] Chuẩn bị slide",
      tags: [],
      pinned: false,
      ignoredLineKeys: [],
      createdAt: 1000,
      updatedAt: 1000,
    };

    const initialParsed = actualParser.parseNoteScheduleLines(
      note.content,
      new Date(2026, 11, 10),
      []
    );
    const initialOps = actualSync.computeEventSyncOps(
      note.id,
      initialParsed,
      [],
      1000
    );

    syncSpies.saveNoteWithCalendarBatch.mockImplementation(
      async (
        _uid: string,
        savedNote: NoteDoc,
        existingLinked: CalendarEventDoc[],
        refDate: Date
      ) => {
        const parsed = actualParser.parseNoteScheduleLines(
          savedNote.content,
          refDate,
          savedNote.ignoredLineKeys
        );
        return actualSync.computeEventSyncOps(
          savedNote.id,
          parsed,
          existingLinked,
          2000
        );
      }
    );

    render(<NotesCalendarView />);
    act(() => {
      firestoreHandlers.notesNext?.(makeSnap([note]));
      firestoreHandlers.eventsNext?.(makeSnap(initialOps.toUpsert));
    });

    expect(screen.getByText("Việc cần làm")).toBeTruthy();
    expect(screen.getByText("1/2 hoàn thành")).toBeTruthy();

    const firstCheckbox = screen.getByRole("checkbox", {
      name: /18h thứ 6 nộp báo cáo/i,
    }) as HTMLInputElement;
    expect(firstCheckbox.checked).toBe(false);

    await act(async () => {
      fireEvent.click(firstCheckbox);
    });

    expect(screen.getByText("2/2 hoàn thành")).toBeTruthy();
    expect(syncSpies.saveNoteWithCalendarBatch).toHaveBeenCalledTimes(1);

    const savedNoteArg = syncSpies.saveNoteWithCalendarBatch.mock
      .calls[0][1] as NoteDoc;
    expect(savedNoteArg.content).toContain("- [x] 18h thứ 6 nộp báo cáo");

    const batchResult = await syncSpies.saveNoteWithCalendarBatch.mock.results[0]
      .value;
    expect(batchResult.toUpsert[0].completed).toBe(true);

    act(() => {
      firestoreHandlers.eventsNext?.(makeSnap(batchResult.toUpsert));
    });

    // Select Friday 11/12/2026: event remains on calendar marked Đã xong
    fireEvent.click(screen.getByRole("button", { name: "Chọn ngày 11/12/2026" }));
    const daySection = screen
      .getByRole("heading", { name: "Lịch ngày 11/12/2026" })
      .closest(".ui-card")! as HTMLElement;
    const completedTitle = within(daySection).getByText("nộp báo cáo");
    expect(completedTitle.className).toContain("line-through");
    expect(within(daySection).getAllByText("Đã xong").length).toBeGreaterThan(0);

    // Advance to Friday 17:55 (10 minutes before 18:00): no reminder should fire
    act(() => {
      vi.setSystemTime(new Date(2026, 11, 11, 17, 55, 0));
      vi.advanceTimersByTime(30_000);
    });
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("NotesCalendarView v2 upgrades (demo mode)", () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  afterEach(() => {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    vi.restoreAllMocks();
  });

  it("adds a new checklist item with + Thêm mục việc and toggles it cleanly", () => {
    render(<NotesCalendarView />);

    fireEvent.click(screen.getByRole("button", { name: /\+ Thêm mục việc/i }));
    const textarea = screen.getByLabelText(
      "Nội dung ghi chú"
    ) as HTMLTextAreaElement;
    expect(textarea.value.endsWith("- [ ] ")).toBe(true);

    fireEvent.change(textarea, {
      target: { value: `${textarea.value}Kiểm tra tài liệu` },
    });
    expect(screen.getByText("Việc cần làm")).toBeTruthy();
    expect(screen.getByText("0/1 hoàn thành")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("checkbox", { name: /Kiểm tra tài liệu/i })
    );
    expect(screen.getByText("1/1 hoàn thành")).toBeTruthy();
    expect(textarea.value).toContain("- [x] Kiểm tra tài liệu");
  });

  it("projects recurring note lines across Month/Week/Agenda and supports modal recurrence", () => {
    render(<NotesCalendarView />);

    const textarea = screen.getByLabelText("Nội dung ghi chú");
    fireEvent.change(textarea, {
      target: { value: "mỗi thứ 2 8h họp nhóm" },
    });

    const extractedContainer = screen
      .getByText("Đã gắn lên lịch")
      .closest("div")!.parentElement!;
    expect(within(extractedContainer).getByText("họp nhóm")).toBeTruthy();
    expect(within(extractedContainer).getByText("Mỗi T2")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Lưu & đồng bộ/i }));

    // Projected onto Dec 14 and Dec 21 Mondays
    fireEvent.click(screen.getByRole("button", { name: "Chọn ngày 14/12/2026" }));
    expect(screen.getAllByText("họp nhóm").length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: "Chọn ngày 21/12/2026" }));
    const day21Section = screen
      .getByRole("heading", { name: "Lịch ngày 21/12/2026" })
      .closest(".ui-card")! as HTMLElement;
    expect(within(day21Section).getByText("họp nhóm")).toBeTruthy();
    expect(within(day21Section).getByText("Mỗi T2")).toBeTruthy();

    // Week view shows occurrence on Monday Dec 21
    fireEvent.click(screen.getByRole("tab", { name: "Tuần" }));
    expect(screen.getAllByText("họp nhóm").length).toBeGreaterThanOrEqual(2);

    // Agenda view shows multiple occurrences across the 14-day window (Dec 21 and Dec 28)
    fireEvent.click(screen.getByRole("tab", { name: "Lịch ngày" }));
    expect(screen.getAllByText("họp nhóm").length).toBeGreaterThanOrEqual(3);

    // Switch back to Month view and edit recurring occurrence -> shows series edit notice
    fireEvent.click(screen.getByRole("tab", { name: "Tháng" }));
    const refreshedDay21Section = screen
      .getByRole("heading", { name: "Lịch ngày 21/12/2026" })
      .closest(".ui-card")! as HTMLElement;

    fireEvent.click(
      within(refreshedDay21Section).getByRole("button", {
        name: "Chỉnh sửa họp nhóm",
      })
    );
    const editDialog = screen.getByRole("dialog");
    expect(
      within(editDialog).getByText("Đang chỉnh sửa toàn bộ chuỗi lặp lại.")
    ).toBeTruthy();
    fireEvent.click(
      within(editDialog).getByRole("button", { name: "Đóng hộp thoại sự kiện" })
    );

    // Create standalone recurring event via modal
    fireEvent.click(screen.getByRole("button", { name: /^Sự kiện$/i }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Tiêu đề"), {
      target: { value: "Tập thể dục buổi sáng" },
    });
    expect(within(dialog).getByRole("button", { name: "Không lặp" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Hàng ngày" })).toBeTruthy();
    expect(
      within(dialog).getByRole("button", { name: "Thứ 2 – Thứ 6" })
    ).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Hàng tuần" })).toBeTruthy();
    expect(
      within(dialog).getByRole("button", { name: "Hàng tháng" })
    ).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: "Hàng tuần" }));
    expect(within(dialog).getByRole("button", { name: "T2" })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "T4" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Tạo sự kiện" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Chọn ngày 23/12/2026" }));
    expect(screen.getByText("Tập thể dục buổi sáng")).toBeTruthy();
  });

  it("exports full calendar .ics, revokes Blob URLs safely, and provides per-event Google Calendar + .ics links", async () => {
    const createdBlobs: Blob[] = [];
    let urlSeq = 0;
    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      if (blob instanceof Blob) {
        createdBlobs.push(blob);
      }
      return `blob:nook-${++urlSeq}`;
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    const { unmount } = render(<NotesCalendarView />);

    fireEvent.click(screen.getByRole("button", { name: /Xuất \.ics/i }));
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(createdBlobs[0]?.type).toBe("text/calendar;charset=utf-8");

    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:nook-1");

    // Per-event Google Calendar anchor and single-event Tải .ics
    const daySection = screen
      .getByRole("heading", { name: "Lịch ngày 10/12/2026" })
      .closest(".ui-card")! as HTMLElement;
    const googleLinks = within(daySection).getAllByRole("link", {
      name: /Google Calendar/i,
    });
    expect(googleLinks.length).toBeGreaterThan(0);
    const firstHref = googleLinks[0].getAttribute("href") ?? "";
    expect(firstHref.startsWith("https://calendar.google.com/calendar/render?")).toBe(
      true
    );
    expect(googleLinks[0].getAttribute("target")).toBe("_blank");
    expect(googleLinks[0].getAttribute("rel")).toBe("noopener noreferrer");

    const singleIcsButtons = within(daySection).getAllByRole("button", {
      name: /Tải \.ics/i,
    });
    fireEvent.click(singleIcsButtons[0]);
    expect(URL.createObjectURL).toHaveBeenCalledTimes(2);

    // Edit modal also exposes Google Calendar link and Tải .ics button
    fireEvent.click(
      within(daySection).getAllByRole("button", { name: /Chỉnh sửa/i })[0]
    );
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByRole("link", { name: /Google Calendar/i })
    ).toBeTruthy();
    expect(
      within(dialog).getByRole("button", { name: /Tải \.ics/i })
    ).toBeTruthy();

    // Unmounting before timeout fires still revokes pending Blob URL
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:nook-2");
  });

  it("supports deep-link navigationToken props for note selection, date jump, and pendingAction", () => {
    const targetDateMs = new Date(2026, 11, 20, 10, 0, 0).getTime();
    const { rerender } = render(
      <NotesCalendarView
        initialSelectedNoteId="demo-note-toeic"
        initialSelectedDateMs={targetDateMs}
        navigationToken={1}
      />
    );

    const titleInput = screen.getByLabelText(
      "Tiêu đề ghi chú"
    ) as HTMLInputElement;
    expect(titleInput.value).toBe("Kế hoạch ôn tập TOEIC");
    expect(
      screen.getByRole("heading", { name: "Lịch ngày 20/12/2026" })
    ).toBeTruthy();

    rerender(
      <NotesCalendarView
        initialSelectedDateMs={new Date(2026, 11, 25).getTime()}
        pendingAction="new-event"
        navigationToken={2}
      />
    );
    const dialog = screen.getByRole("dialog");
    const dateInput = within(dialog).getByLabelText("Ngày") as HTMLInputElement;
    expect(dateInput.value).toBe("2026-12-25");

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Đóng hộp thoại sự kiện" })
    );

    rerender(
      <NotesCalendarView
        pendingAction="new-note"
        navigationToken={3}
      />
    );
    expect((screen.getByLabelText("Tiêu đề ghi chú") as HTMLInputElement).value).toBe(
      ""
    );
  });

  it("renders mobile segmented pane switcher and toggles notes/calendar panes", () => {
    render(<NotesCalendarView />);

    const switcher = screen.getByRole("tablist", {
      name: "Chuyển giữa ghi chú và lịch",
    });
    const notesTab = within(switcher).getByRole("tab", { name: /Ghi chú/i });
    const calendarTab = within(switcher).getByRole("tab", { name: /^Lịch/i });
    const notesPane = screen.getByTestId("notes-pane");
    const calendarPane = screen.getByTestId("calendar-pane");

    expect(notesTab.getAttribute("aria-selected")).toBe("true");
    expect(calendarTab.getAttribute("aria-selected")).toBe("false");
    expect(notesPane.className).not.toContain("hidden");
    expect(calendarPane.className).toContain("hidden");
    expect(calendarPane.className).toContain("xl:block");

    fireEvent.click(calendarTab);

    expect(notesTab.getAttribute("aria-selected")).toBe("false");
    expect(calendarTab.getAttribute("aria-selected")).toBe("true");
    expect(notesPane.className).toContain("hidden");
    expect(notesPane.className).toContain("xl:block");
    expect(calendarPane.className).not.toContain("hidden");
  });

  it("auto-syncs mobile pane on deep-link navigationToken and source-note jump", () => {
    const { rerender } = render(
      <NotesCalendarView
        initialSelectedDateMs={new Date(2026, 11, 15, 9, 0, 0).getTime()}
        navigationToken={1}
      />
    );

    const switcher = screen.getByRole("tablist", {
      name: "Chuyển giữa ghi chú và lịch",
    });
    const getNotesTab = () =>
      within(switcher).getByRole("tab", { name: /Ghi chú/i });
    const getCalendarTab = () =>
      within(switcher).getByRole("tab", { name: /^Lịch/i });

    expect(getCalendarTab().getAttribute("aria-selected")).toBe("true");
    expect(getNotesTab().getAttribute("aria-selected")).toBe("false");

    rerender(
      <NotesCalendarView
        initialSelectedNoteId="demo-note-toeic"
        navigationToken={2}
      />
    );
    expect(getNotesTab().getAttribute("aria-selected")).toBe("true");
    expect(getCalendarTab().getAttribute("aria-selected")).toBe("false");

    rerender(
      <NotesCalendarView
        pendingAction="new-event"
        navigationToken={3}
      />
    );
    expect(getCalendarTab().getAttribute("aria-selected")).toBe("true");
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Đóng hộp thoại sự kiện",
      })
    );

    rerender(
      <NotesCalendarView
        pendingAction="new-note"
        navigationToken={4}
      />
    );
    expect(getNotesTab().getAttribute("aria-selected")).toBe("true");

    // Switch back to Lịch, select Today (10/12/2026), and jump to source note from a note-linked event
    fireEvent.click(getCalendarTab());
    expect(getCalendarTab().getAttribute("aria-selected")).toBe("true");

    const calendarPane = screen.getByTestId("calendar-pane");
    fireEvent.click(within(calendarPane).getByRole("button", { name: "Hôm nay" }));
    const sourceJumpButtons = within(calendarPane).getAllByRole("button", {
      name: "Từ ghi chú",
    });
    fireEvent.click(sourceJumpButtons[0]);
    expect(getNotesTab().getAttribute("aria-selected")).toBe("true");
  });
});
