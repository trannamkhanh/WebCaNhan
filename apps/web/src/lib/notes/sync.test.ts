import { describe, expect, it, vi } from "vitest";
import type { CalendarEventDoc, NoteDoc, ParsedScheduleLine } from "@/types/domain";
import {
  computeEventSyncOps,
  makeLinkedEventId,
  saveNoteWithCalendarBatch,
} from "./sync";
import { parseNoteScheduleLines } from "./time-parser";

const batchSetMock = vi.fn();
const batchDeleteMock = vi.fn();
const batchCommitMock = vi.fn(async () => undefined);

vi.mock("@/lib/firebase/client", () => ({
  getFirestoreDb: () => ({ __mockDb: true }),
}));

vi.mock("firebase/firestore", () => ({
  doc: (_db: unknown, ...segments: string[]) => ({ path: segments.join("/") }),
  writeBatch: () => ({
    set: batchSetMock,
    delete: batchDeleteMock,
    commit: batchCommitMock,
  }),
  setDoc: vi.fn(),
  deleteDoc: vi.fn(),
}));

describe("note-to-calendar sync diffing", () => {
  const ref = new Date(2026, 11, 10, 8, 0, 0);

  it("creates deterministic linked events with autoDetected true and default 10m reminder", () => {
    const parsed = parseNoteScheduleLines(
      "09:00 Họp chốt tiến độ team\n14h30 Nộp báo cáo tuần",
      ref,
      []
    );

    const ops = computeEventSyncOps("note-1", parsed, [], 1_700_000_000_000);
    expect(ops.toDeleteIds).toEqual([]);
    expect(ops.toUpsert).toHaveLength(2);

    const expectedId0 = makeLinkedEventId("note-1", parsed[0].lineKey);
    expect(expectedId0.length).toBeGreaterThan(0);
    expect(expectedId0.length).toBeLessThanOrEqual(128);
    expect(expectedId0).toBe(makeLinkedEventId("note-1", parsed[0].lineKey));

    expect(ops.toUpsert[0]).toMatchObject({
      id: expectedId0,
      title: "Họp chốt tiến độ team",
      sourceNoteId: "note-1",
      sourceLineKey: parsed[0].lineKey,
      autoDetected: true,
      reminderMinutes: 10,
      allDay: false,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
    });
  });

  it("preserves immutable createdAt and user-customized fields when updating an existing linked event", () => {
    const lineKey = "ln_stable_key";
    const eventId = makeLinkedEventId("note-1", lineKey);
    const existing: CalendarEventDoc[] = [
      {
        id: eventId,
        title: "Họp cũ",
        description: "Phòng 302",
        startAt: new Date(2026, 11, 10, 9, 0, 0).getTime(),
        endAt: null,
        allDay: false,
        color: "#18181b",
        reminderMinutes: 15,
        sourceNoteId: "note-1",
        sourceLineKey: lineKey,
        autoDetected: true,
        createdAt: 1_600_000_000_000,
        updatedAt: 1_600_000_000_000,
      },
    ];

    const updatedParsed: ParsedScheduleLine[] = [
      {
        lineKey,
        rawLine: "10:00 Họp mới",
        title: "Họp mới",
        timeLabel: "10:00",
        startAt: new Date(2026, 11, 10, 10, 0, 0),
        muted: false,
      },
    ];

    const ops = computeEventSyncOps(
      "note-1",
      updatedParsed,
      existing,
      1_750_000_000_000
    );

    expect(ops.toDeleteIds).toEqual([]);
    expect(ops.toUpsert).toHaveLength(1);
    expect(ops.toUpsert[0]).toMatchObject({
      id: eventId,
      title: "Họp mới",
      description: "Phòng 302",
      reminderMinutes: 15,
      createdAt: 1_600_000_000_000,
      updatedAt: 1_750_000_000_000,
    });
  });

  it("emits toDeleteIds when a line is removed or muted via ignoredLineKeys", () => {
    const initialParsed = parseNoteScheduleLines(
      "09:00 Họp team\n14:00 Nộp báo cáo",
      ref,
      []
    );
    const initialOps = computeEventSyncOps(
      "note-1",
      initialParsed,
      [],
      1_700_000_000_000
    );

    // Mute line 0 and remove line 1
    const afterParsed = parseNoteScheduleLines(
      "09:00 Họp team\n19:00 Học TOEIC",
      ref,
      [initialParsed[0].lineKey]
    );
    const afterOps = computeEventSyncOps(
      "note-1",
      afterParsed,
      initialOps.toUpsert,
      1_700_000_100_000
    );

    expect(afterOps.toUpsert).toHaveLength(1);
    expect(afterOps.toUpsert[0].title).toBe("Học TOEIC");
    expect(afterOps.toDeleteIds.sort()).toEqual(
      [initialOps.toUpsert[0].id, initialOps.toUpsert[1].id].sort()
    );
  });

  it("guarantees makeLinkedEventId stays within Firestore 128-char doc ID limit even for long noteIds", () => {
    const longNoteId = "n".repeat(120);
    const id = makeLinkedEventId(longNoteId, "ln_abcdef1234567890");
    expect(id.length).toBeGreaterThan(0);
    expect(id.length).toBeLessThanOrEqual(128);
    expect(id.includes("/")).toBe(false);
  });

  it("commits atomic batch preserving note & linked event createdAt and exact Firestore rule fields", async () => {
    batchSetMock.mockClear();
    batchDeleteMock.mockClear();
    batchCommitMock.mockClear();

    const parsed = parseNoteScheduleLines("09:00 Họp team\n14:00 Nộp báo cáo", ref, []);
    const existingEv: CalendarEventDoc = {
      id: makeLinkedEventId("note-9", parsed[0].lineKey),
      title: "Họp team",
      description: "",
      startAt: parsed[0].startAt.getTime(),
      endAt: null,
      allDay: false,
      color: "#52525b",
      reminderMinutes: 10,
      sourceNoteId: "note-9",
      sourceLineKey: parsed[0].lineKey,
      autoDetected: true,
      createdAt: 1_500_000_000_000,
      updatedAt: 1_500_000_000_000,
    };
    const staleEv: CalendarEventDoc = {
      ...existingEv,
      id: "note_note-9_ln_stale",
      sourceLineKey: "ln_stale",
    };

    const note: NoteDoc = {
      id: "note-9",
      title: "Kế hoạch",
      content: "09:00 Họp team\n14:00 Nộp báo cáo",
      tags: ["công việc"],
      pinned: true,
      ignoredLineKeys: [],
      createdAt: 1_400_000_000_000,
      updatedAt: 1_400_000_000_000,
    };

    const result = await saveNoteWithCalendarBatch(
      "uid-1",
      note,
      [existingEv, staleEv],
      ref
    );

    expect(batchCommitMock).toHaveBeenCalledTimes(1);
    expect(batchDeleteMock).toHaveBeenCalledWith({
      path: "users/uid-1/events/note_note-9_ln_stale",
    });

    // Note write preserves createdAt and only contains allowed note fields
    const noteCall = batchSetMock.mock.calls.find(
      ([refArg]) => (refArg as { path: string }).path === "users/uid-1/notes/note-9"
    );
    expect(noteCall).toBeDefined();
    const savedNotePayload = noteCall![1] as NoteDoc;
    expect(savedNotePayload.createdAt).toBe(1_400_000_000_000);
    expect(Object.keys(savedNotePayload).sort()).toEqual([
      "content",
      "createdAt",
      "id",
      "ignoredLineKeys",
      "pinned",
      "tags",
      "title",
      "updatedAt",
    ]);

    // Existing linked event preserves createdAt and only contains allowed event fields
    const existingEvCall = batchSetMock.mock.calls.find(
      ([refArg]) =>
        (refArg as { path: string }).path ===
        `users/uid-1/events/${existingEv.id}`
    );
    expect(existingEvCall).toBeDefined();
    const savedEvPayload = existingEvCall![1] as CalendarEventDoc;
    expect(savedEvPayload.createdAt).toBe(1_500_000_000_000);
    expect(Object.keys(savedEvPayload).sort()).toEqual([
      "allDay",
      "autoDetected",
      "color",
      "createdAt",
      "description",
      "endAt",
      "id",
      "reminderMinutes",
      "sourceLineKey",
      "sourceNoteId",
      "startAt",
      "title",
      "updatedAt",
    ]);

    // Return value must match the exact batch payloads (including single shared nowMs for new events)
    const newEvId = makeLinkedEventId("note-9", parsed[1].lineKey);
    const newEvCall = batchSetMock.mock.calls.find(
      ([refArg]) =>
        (refArg as { path: string }).path === `users/uid-1/events/${newEvId}`
    );
    expect(newEvCall).toBeDefined();
    const savedNewEvPayload = newEvCall![1] as CalendarEventDoc;
    expect(result).toEqual({
      toUpsert: [savedEvPayload, savedNewEvPayload],
      toDeleteIds: ["note_note-9_ln_stale"],
    });
  });
});
