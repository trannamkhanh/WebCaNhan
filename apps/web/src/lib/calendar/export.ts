import type { CalendarEventDoc } from "@/types/domain";
import { formatIcsUtcDateTime, recurrenceToRRule } from "./recurrence";

const DEFAULT_TIMED_DURATION_MS = 60 * 60_000;
const ICS_MAX_OCTETS = 75;
const textEncoder = new TextEncoder();

function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function foldIcsLine(line: string): string {
  if (textEncoder.encode(line).length <= ICS_MAX_OCTETS) {
    return line;
  }

  const chunks: string[] = [];
  let current = "";
  let currentBytes = 0;

  for (const ch of line) {
    const chBytes = textEncoder.encode(ch).length;
    if (currentBytes + chBytes > ICS_MAX_OCTETS && current.length > 0) {
      chunks.push(current);
      current = ` ${ch}`;
      currentBytes = 1 + chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks.join("\r\n");
}

function formatLocalDateTime(ms: number): string {
  const d = new Date(ms);
  const y = String(d.getFullYear()).padStart(4, "0");
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${y}${m}${day}T${hh}${mm}${ss}`;
}

function formatLocalDate(date: Date): string {
  const y = String(date.getFullYear()).padStart(4, "0");
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

function addLocalDays(date: Date, delta: number): Date {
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

function resolveAllDayEndDate(startAt: number, endAt: number | null): Date {
  const startLocal = new Date(startAt);
  if (endAt === null || endAt === undefined || endAt <= startAt) {
    return addLocalDays(startLocal, 1);
  }
  const endLocal = new Date(endAt);
  const isEndMidnight =
    endLocal.getHours() === 0 &&
    endLocal.getMinutes() === 0 &&
    endLocal.getSeconds() === 0 &&
    endLocal.getMilliseconds() === 0;
  const startMidnight = new Date(
    startLocal.getFullYear(),
    startLocal.getMonth(),
    startLocal.getDate()
  ).getTime();

  if (isEndMidnight && endLocal.getTime() > startMidnight) {
    return endLocal;
  }
  return addLocalDays(endLocal, 1);
}

function resolveLocalTimeZone(): string {
  try {
    return (
      Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Ho_Chi_Minh"
    );
  } catch {
    return "Asia/Ho_Chi_Minh";
  }
}

/**
 * Serializes calendar events into an RFC 5545 compliant `.ics` payload with CRLF line endings,
 * 75-octet UTF-8 line folding, `VALARM` reminders, and `RRULE` recurrence definitions.
 */
export function exportEventsToIcs(
  events: CalendarEventDoc[],
  calendarName = "nook."
): string {
  const tz = resolveLocalTimeZone();
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//nook.//Personal Calendar//VI",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    `X-WR-TIMEZONE:${escapeIcsText(tz)}`,
  ];

  for (const event of events) {
    const dtStampMs =
      typeof event.updatedAt === "number" && event.updatedAt > 0
        ? event.updatedAt
        : typeof event.createdAt === "number" && event.createdAt > 0
          ? event.createdAt
          : Date.now();
    const safeUid = (event.id || "event").replace(/[^A-Za-z0-9._-]/g, "_");

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${safeUid}@nook-desk.vercel.app`);
    lines.push(`DTSTAMP:${formatIcsUtcDateTime(dtStampMs)}`);
    lines.push(`SUMMARY:${escapeIcsText(event.title)}`);

    if (event.description && event.description.length > 0) {
      lines.push(`DESCRIPTION:${escapeIcsText(event.description)}`);
    }

    if (event.allDay) {
      const startLocal = new Date(event.startAt);
      const endLocal = resolveAllDayEndDate(event.startAt, event.endAt);
      lines.push(`DTSTART;VALUE=DATE:${formatLocalDate(startLocal)}`);
      lines.push(`DTEND;VALUE=DATE:${formatLocalDate(endLocal)}`);
    } else {
      const effectiveEndMs =
        event.endAt !== null &&
        event.endAt !== undefined &&
        event.endAt >= event.startAt
          ? event.endAt
          : event.startAt + DEFAULT_TIMED_DURATION_MS;

      if (event.recurrence) {
        // Use local floating timestamps on recurring VEVENTs so wall-clock hour stays stable across timezones/DST.
        lines.push(`DTSTART:${formatLocalDateTime(event.startAt)}`);
        lines.push(`DTEND:${formatLocalDateTime(effectiveEndMs)}`);
      } else {
        lines.push(`DTSTART:${formatIcsUtcDateTime(event.startAt)}`);
        lines.push(`DTEND:${formatIcsUtcDateTime(effectiveEndMs)}`);
      }
    }

    if (event.recurrence) {
      lines.push(`RRULE:${recurrenceToRRule(event.recurrence)}`);
    }

    if (
      event.reminderMinutes !== null &&
      event.reminderMinutes !== undefined
    ) {
      lines.push("BEGIN:VALARM");
      lines.push("ACTION:DISPLAY");
      lines.push(`DESCRIPTION:${escapeIcsText(event.title)}`);
      lines.push(`TRIGGER:-PT${event.reminderMinutes}M`);
      lines.push("END:VALARM");
    }

    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");

  return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}

/**
 * Builds a 1-click Google Calendar event template URL for an event or projected occurrence.
 */
export function buildGoogleCalendarUrl(
  event: CalendarEventDoc,
  occurrenceStartAt?: number
): string {
  const effectiveStartAt = occurrenceStartAt ?? event.startAt;
  const durationMs =
    event.endAt !== null &&
    event.endAt !== undefined &&
    event.endAt >= event.startAt
      ? event.endAt - event.startAt
      : null;

  let datesValue: string;
  if (event.allDay) {
    const startLocal = new Date(effectiveStartAt);
    const effectiveEndAt =
      durationMs !== null ? effectiveStartAt + durationMs : null;
    const endLocal = resolveAllDayEndDate(effectiveStartAt, effectiveEndAt);
    datesValue = `${formatLocalDate(startLocal)}/${formatLocalDate(endLocal)}`;
  } else {
    const effectiveEndAt =
      durationMs !== null
        ? effectiveStartAt + durationMs
        : effectiveStartAt + DEFAULT_TIMED_DURATION_MS;
    datesValue = `${formatIcsUtcDateTime(effectiveStartAt)}/${formatIcsUtcDateTime(
      effectiveEndAt
    )}`;
  }

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates: datesValue,
    details: event.description ?? "",
  });

  if (event.recurrence) {
    params.set("recur", `RRULE:${recurrenceToRRule(event.recurrence)}`);
  }

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
