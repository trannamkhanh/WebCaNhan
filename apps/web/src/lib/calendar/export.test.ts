import { describe, expect, it } from "vitest";
import type { CalendarEventDoc } from "@/types/domain";
import { buildGoogleCalendarUrl, exportEventsToIcs } from "./export";

function makeEvent(overrides: Partial<CalendarEventDoc> = {}): CalendarEventDoc {
  return {
    id: "ev-1",
    title: "Họp dự án",
    description: "",
    startAt: Date.UTC(2026, 11, 10, 2, 0, 0),
    endAt: null,
    allDay: false,
    color: "#18181b",
    reminderMinutes: 10,
    sourceNoteId: null,
    sourceLineKey: null,
    autoDetected: false,
    recurrence: null,
    completed: false,
    createdAt: Date.UTC(2026, 11, 10, 1, 0, 0),
    updatedAt: Date.UTC(2026, 11, 10, 1, 30, 0),
    ...overrides,
  };
}

describe("ICS & Google Calendar export", () => {
  it("exports RFC 5545 wrapper, escapes special chars, and folds long UTF-8 Vietnamese lines at <= 75 octets", () => {
    const longTitle =
      "Ôn luyện đọc hiểu nâng cao chuẩn bị cho kỳ thi chứng chỉ quốc tế cuối năm, có dấu; phẩy\\gạch chéo";
    const ev = makeEvent({
      id: "ev-long",
      title: longTitle,
      description: "Dòng 1; kiểm tra, dữ liệu\\mẫu\nDòng 2",
      endAt: Date.UTC(2026, 11, 10, 3, 30, 0),
    });

    const ics = exportEventsToIcs([ev], "nook.");
    expect(ics.endsWith("\r\n")).toBe(true);
    // All line breaks must be CRLF
    const withoutCrlf = ics.replace(/\r\n/g, "");
    expect(withoutCrlf).not.toContain("\n");
    expect(withoutCrlf).not.toContain("\r");

    // Physical lines must each be <= 75 UTF-8 octets
    const encoder = new TextEncoder();
    const physicalLines = ics.split("\r\n").slice(0, -1);
    for (const line of physicalLines) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
    }

    // Unfold RFC 5545 lines to inspect logical properties
    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain("BEGIN:VCALENDAR\r\n");
    expect(unfolded).toContain("VERSION:2.0\r\n");
    expect(unfolded).toContain("PRODID:-//nook.//Personal Calendar//VI\r\n");
    expect(unfolded).toContain("CALSCALE:GREGORIAN\r\n");
    expect(unfolded).toContain("X-WR-CALNAME:nook.\r\n");
    expect(unfolded).toContain("X-WR-TIMEZONE:");
    expect(unfolded).toContain("UID:ev-long@nook-desk.vercel.app\r\n");
    expect(unfolded).toContain("DTSTART:20261210T020000Z\r\n");
    expect(unfolded).toContain("DTEND:20261210T033000Z\r\n");
    expect(unfolded).toContain(
      "SUMMARY:Ôn luyện đọc hiểu nâng cao chuẩn bị cho kỳ thi chứng chỉ quốc tế cuối năm\\, có dấu\\; phẩy\\\\gạch chéo\r\n"
    );
    expect(unfolded).toContain(
      "DESCRIPTION:Dòng 1\\; kiểm tra\\, dữ liệu\\\\mẫu\\nDòng 2\r\n"
    );
    expect(unfolded).toContain("BEGIN:VALARM\r\n");
    expect(unfolded).toContain("ACTION:DISPLAY\r\n");
    expect(unfolded).toContain("TRIGGER:-PT10M\r\n");
    expect(unfolded).toContain("END:VALARM\r\n");
    expect(unfolded).toContain("END:VCALENDAR\r\n");
  });

  it("handles allDay VALUE=DATE with next-day DTEND, default +60m DTEND, recurring floating time + RRULE, and null reminder", () => {
    const allDayEv = makeEvent({
      id: "ev-allday",
      title: "Nghỉ lễ",
      startAt: new Date(2026, 11, 25, 0, 0, 0).getTime(),
      endAt: null,
      allDay: true,
      reminderMinutes: null,
    });

    const recurringStart = new Date(2026, 11, 14, 7, 30, 0);
    const recurringEv = makeEvent({
      id: "ev-rec",
      title: "Tập gym",
      startAt: recurringStart.getTime(),
      endAt: null,
      allDay: false,
      reminderMinutes: 15,
      recurrence: {
        freq: "weekly",
        interval: 1,
        byWeekday: [1, 3, 5],
      },
    });

    const ics = exportEventsToIcs([allDayEv, recurringEv]);
    const unfolded = ics.replace(/\r\n /g, "");

    expect(unfolded).toContain("DTSTART;VALUE=DATE:20261225\r\n");
    expect(unfolded).toContain("DTEND;VALUE=DATE:20261226\r\n");
    expect(unfolded).not.toContain("TRIGGER:-PTnullM");

    // Recurring event uses local floating time (no Z) + +60m default end + RRULE
    expect(unfolded).toContain("DTSTART:20261214T073000\r\n");
    expect(unfolded).toContain("DTEND:20261214T083000\r\n");
    expect(unfolded).toContain("RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR\r\n");
    expect(unfolded).toContain("TRIGGER:-PT15M\r\n");
  });

  it("builds Google Calendar template URLs for one-off, allDay, and recurring occurrences", () => {
    const oneOff = makeEvent({
      title: "Họp nhóm",
      description: "Phòng 301",
      startAt: Date.UTC(2026, 11, 10, 2, 0, 0),
      endAt: null,
    });
    const urlOneOff = new URL(buildGoogleCalendarUrl(oneOff));
    expect(urlOneOff.origin + urlOneOff.pathname).toBe(
      "https://calendar.google.com/calendar/render"
    );
    expect(urlOneOff.searchParams.get("action")).toBe("TEMPLATE");
    expect(urlOneOff.searchParams.get("text")).toBe("Họp nhóm");
    expect(urlOneOff.searchParams.get("details")).toBe("Phòng 301");
    expect(urlOneOff.searchParams.get("dates")).toBe(
      "20261210T020000Z/20261210T030000Z"
    );
    expect(urlOneOff.searchParams.get("recur")).toBeNull();

    const recurring = makeEvent({
      title: "Standup",
      startAt: Date.UTC(2026, 11, 10, 1, 30, 0),
      endAt: Date.UTC(2026, 11, 10, 1, 45, 0),
      recurrence: { freq: "weekdays", interval: 1, byWeekday: [1, 2, 3, 4, 5] },
    });
    const urlRec = new URL(
      buildGoogleCalendarUrl(recurring, Date.UTC(2026, 11, 14, 1, 30, 0))
    );
    expect(urlRec.searchParams.get("dates")).toBe(
      "20261214T013000Z/20261214T014500Z"
    );
    expect(urlRec.searchParams.get("recur")).toBe(
      "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"
    );

    const allDay = makeEvent({
      title: "Nghỉ phép",
      startAt: new Date(2026, 11, 24, 0, 0, 0).getTime(),
      endAt: null,
      allDay: true,
    });
    const urlAllDay = new URL(buildGoogleCalendarUrl(allDay));
    expect(urlAllDay.searchParams.get("dates")).toBe("20261224/20261225");
  });
});
