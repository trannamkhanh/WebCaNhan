import { describe, expect, it } from "vitest";
import type { CalendarEventDoc, EventRecurrence } from "@/types/domain";
import {
  expandEventsForRange,
  formatRecurrenceLabelVi,
  recurrenceToRRule,
} from "./recurrence";

function makeEvent(
  id: string,
  startAt: number,
  overrides: Partial<CalendarEventDoc> = {}
): CalendarEventDoc {
  return {
    id,
    title: `Sự kiện ${id}`,
    description: "",
    startAt,
    endAt: null,
    allDay: false,
    color: "#18181b",
    reminderMinutes: 10,
    sourceNoteId: null,
    sourceLineKey: null,
    autoDetected: false,
    recurrence: null,
    completed: false,
    createdAt: startAt - 1000,
    updatedAt: startAt - 1000,
    ...overrides,
  };
}

function localDayKeys(occurrences: ReturnType<typeof expandEventsForRange>): string[] {
  return occurrences.map((occ) => {
    const d = new Date(occ.occurrenceStartAt);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${y}-${m}-${day} ${hh}:${mm}`;
  });
}

describe("recurrence projection & formatting", () => {
  it("emits non-recurring events once when within range and excludes out-of-range events", () => {
    const evIn = makeEvent("ev-in", new Date(2026, 11, 10, 9, 0).getTime());
    const evOut = makeEvent("ev-out", new Date(2026, 11, 20, 9, 0).getTime());

    const occs = expandEventsForRange(
      [evIn, evOut],
      new Date(2026, 11, 10, 0, 0).getTime(),
      new Date(2026, 11, 12, 23, 59, 59, 999).getTime()
    );

    expect(occs).toHaveLength(1);
    expect(occs[0].occurrenceKey).toBe("ev-in");
    expect(occs[0].occurrenceStartAt).toBe(evIn.startAt);
    expect(occs[0].occurrenceEndAt).toBeNull();
  });

  it("expands daily and weekdays occurrences respecting startAt lower bound, until cap, interval, and duration", () => {
    // Anchor: Thu 10/12/2026 08:30 -> 09:00 (30m duration)
    const startAt = new Date(2026, 11, 10, 8, 30).getTime();
    const endAt = new Date(2026, 11, 10, 9, 0).getTime();
    const dailyEv = makeEvent("daily-1", startAt, {
      endAt,
      recurrence: {
        freq: "daily",
        interval: 2,
        until: new Date(2026, 11, 14, 23, 59).getTime(),
      },
    });
    const weekdaysEv = makeEvent("wk-1", startAt, {
      endAt: startAt, // 0-minute duration must be preserved (not turned into null)
      recurrence: {
        freq: "weekdays",
        interval: 1,
        byWeekday: [1, 2, 3, 4, 5],
      },
    });

    const dailyOccs = expandEventsForRange(
      [dailyEv],
      new Date(2026, 11, 8, 0, 0).getTime(),
      new Date(2026, 11, 16, 23, 59).getTime()
    );
    expect(localDayKeys(dailyOccs)).toEqual([
      "2026-12-10 08:30",
      "2026-12-12 08:30",
      "2026-12-14 08:30",
    ]);
    expect(dailyOccs.map((o) => o.occurrenceKey)).toEqual([
      "daily-1@2026-12-10",
      "daily-1@2026-12-12",
      "daily-1@2026-12-14",
    ]);
    expect(dailyOccs[1].occurrenceEndAt! - dailyOccs[1].occurrenceStartAt).toBe(
      30 * 60_000
    );

    const weekdayOccs = expandEventsForRange(
      [weekdaysEv],
      new Date(2026, 11, 10, 0, 0).getTime(),
      new Date(2026, 11, 15, 23, 59).getTime()
    );
    // Thu 10, Fri 11, (skip Sat 12, Sun 13), Mon 14, Tue 15
    expect(localDayKeys(weekdayOccs)).toEqual([
      "2026-12-10 08:30",
      "2026-12-11 08:30",
      "2026-12-14 08:30",
      "2026-12-15 08:30",
    ]);
    expect(weekdayOccs[0].occurrenceEndAt).toBe(weekdayOccs[0].occurrenceStartAt);
  });

  it("expands multi-day weekly events (e.g. T2, T4, T6) with interval support", () => {
    // Mon 07/12/2026 07:00
    const startAt = new Date(2026, 11, 7, 7, 0).getTime();
    const weeklyEv = makeEvent("gym", startAt, {
      recurrence: {
        freq: "weekly",
        interval: 1,
        byWeekday: [1, 3, 5],
      },
    });
    const biweeklyEv = makeEvent("bi", startAt, {
      recurrence: {
        freq: "weekly",
        interval: 2,
        byWeekday: [1, 5],
      },
    });

    const occs = expandEventsForRange(
      [weeklyEv],
      new Date(2026, 11, 7, 0, 0).getTime(),
      new Date(2026, 11, 14, 23, 59).getTime()
    );
    expect(localDayKeys(occs)).toEqual([
      "2026-12-07 07:00",
      "2026-12-09 07:00",
      "2026-12-11 07:00",
      "2026-12-14 07:00",
    ]);

    const biOccs = expandEventsForRange(
      [biweeklyEv],
      new Date(2026, 11, 7, 0, 0).getTime(),
      new Date(2026, 11, 25, 23, 59).getTime()
    );
    expect(localDayKeys(biOccs)).toEqual([
      "2026-12-07 07:00",
      "2026-12-11 07:00",
      "2026-12-21 07:00",
      "2026-12-25 07:00",
    ]);
  });

  it("clamps monthly byMonthDay=31 to Feb 28 (2026), Feb 29 (2028), and Apr 30 instead of overflowing", () => {
    const ev2026 = makeEvent(
      "m-2026",
      new Date(2026, 0, 31, 9, 0).getTime(),
      {
        recurrence: { freq: "monthly", interval: 1, byMonthDay: 31 },
      }
    );
    const occs2026 = expandEventsForRange(
      [ev2026],
      new Date(2026, 0, 1, 0, 0).getTime(),
      new Date(2026, 3, 30, 23, 59).getTime()
    );
    expect(localDayKeys(occs2026)).toEqual([
      "2026-01-31 09:00",
      "2026-02-28 09:00",
      "2026-03-31 09:00",
      "2026-04-30 09:00",
    ]);

    const ev2028 = makeEvent(
      "m-2028",
      new Date(2028, 0, 31, 9, 0).getTime(),
      {
        recurrence: { freq: "monthly", interval: 1, byMonthDay: 31 },
      }
    );
    const occs2028 = expandEventsForRange(
      [ev2028],
      new Date(2028, 1, 1, 0, 0).getTime(),
      new Date(2028, 2, 31, 23, 59).getTime()
    );
    expect(localDayKeys(occs2028)).toEqual([
      "2028-02-29 09:00",
      "2028-03-31 09:00",
    ]);
  });

  it("formats natural Vietnamese recurrence labels without technical jargon", () => {
    expect(formatRecurrenceLabelVi(null)).toBeNull();
    expect(formatRecurrenceLabelVi(undefined)).toBeNull();
    expect(formatRecurrenceLabelVi({ freq: "daily", interval: 1 })).toBe(
      "Hàng ngày"
    );
    expect(
      formatRecurrenceLabelVi({
        freq: "weekdays",
        interval: 1,
        byWeekday: [1, 2, 3, 4, 5],
      })
    ).toBe("T2–T6");
    expect(
      formatRecurrenceLabelVi({ freq: "weekly", interval: 1, byWeekday: [1] })
    ).toBe("Mỗi T2");
    expect(
      formatRecurrenceLabelVi({ freq: "weekly", interval: 1, byWeekday: [0] })
    ).toBe("Mỗi CN");
    expect(
      formatRecurrenceLabelVi({
        freq: "weekly",
        interval: 1,
        byWeekday: [1, 3, 5],
      })
    ).toBe("Mỗi T2, T4, T6");
    expect(
      formatRecurrenceLabelVi({
        freq: "monthly",
        interval: 1,
        byMonthDay: 15,
      })
    ).toBe("Ngày 15 hàng tháng");

    const samples: EventRecurrence[] = [
      { freq: "daily", interval: 1 },
      { freq: "weekdays", interval: 1, byWeekday: [1, 2, 3, 4, 5] },
      { freq: "weekly", interval: 1, byWeekday: [0, 2, 4] },
      { freq: "monthly", interval: 2, byMonthDay: 15 },
    ];
    for (const s of samples) {
      const label = formatRecurrenceLabelVi(s) ?? "";
      expect(label).not.toMatch(/RRULE|FREQ|Firestore|AI/i);
    }
  });

  it("converts EventRecurrence into valid RFC 5545 RRULE strings", () => {
    expect(recurrenceToRRule({ freq: "daily", interval: 1 })).toBe("FREQ=DAILY");
    expect(
      recurrenceToRRule({
        freq: "weekdays",
        interval: 1,
        byWeekday: [1, 2, 3, 4, 5],
      })
    ).toBe("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR");
    expect(
      recurrenceToRRule({
        freq: "weekly",
        interval: 1,
        byWeekday: [1, 3, 5],
      })
    ).toBe("FREQ=WEEKLY;BYDAY=MO,WE,FR");
    expect(
      recurrenceToRRule({
        freq: "monthly",
        interval: 2,
        byMonthDay: 15,
        until: Date.UTC(2027, 0, 15, 12, 0, 0),
      })
    ).toBe("FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=15;UNTIL=20270115T120000Z");
  });
});
