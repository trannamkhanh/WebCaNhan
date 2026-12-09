import { describe, expect, it } from "vitest";
import type { CalendarEventDoc, ReminderMinutes } from "@/types/domain";
import { findDueReminders } from "./reminders";

function makeEvent(
  id: string,
  startAt: number,
  reminderMinutes: ReminderMinutes
): CalendarEventDoc {
  return {
    id,
    title: `Sự kiện ${id}`,
    description: "",
    startAt,
    endAt: null,
    allDay: false,
    color: "#18181b",
    reminderMinutes,
    sourceNoteId: null,
    sourceLineKey: null,
    autoDetected: false,
    createdAt: startAt - 3_600_000,
    updatedAt: startAt - 3_600_000,
  };
}

describe("findDueReminders", () => {
  const startAt = new Date(2026, 11, 10, 9, 0, 0).getTime(); // 09:00:00

  it("triggers once within [startAt - reminderMinutes * 60_000, startAt + 60_000] and skips firedIds", () => {
    const events = [
      makeEvent("ev-10m", startAt, 10),
      makeEvent("ev-0m", startAt, 0),
    ];
    const fired = new Set<string>();

    // 08:49:59 -> neither is due yet
    expect(findDueReminders(events, new Date(startAt - 600_001), fired)).toEqual(
      []
    );

    // 08:50:00 -> ev-10m is due
    const atTenMinBefore = findDueReminders(
      events,
      new Date(startAt - 10 * 60_000),
      fired
    );
    expect(atTenMinBefore.map((e) => e.id)).toEqual(["ev-10m"]);

    // Mark ev-10m as fired; at 09:00:00 only ev-0m triggers
    fired.add("ev-10m");
    const atStart = findDueReminders(events, new Date(startAt), fired);
    expect(atStart.map((e) => e.id)).toEqual(["ev-0m"]);

    // After marking ev-0m fired, nothing triggers
    fired.add("ev-0m");
    expect(findDueReminders(events, new Date(startAt + 30_000), fired)).toEqual(
      []
    );
  });

  it("ignores events with reminderMinutes: null and expired events (now > startAt + 60_000)", () => {
    const events = [
      makeEvent("ev-null", startAt, null),
      makeEvent("ev-30m", startAt, 30),
    ];

    // At 09:00:00, ev-30m is due but ev-null is ignored
    const due = findDueReminders(events, new Date(startAt), new Set());
    expect(due.map((e) => e.id)).toEqual(["ev-30m"]);

    // At 09:01:01 (past startAt + 60_000), ev-30m is expired
    const expired = findDueReminders(
      events,
      new Date(startAt + 60_001),
      new Set()
    );
    expect(expired).toEqual([]);
  });
});
