import type { CalendarEventDoc, EventRecurrence } from "@/types/domain";

export interface ExpandedCalendarOccurrence {
  occurrenceKey: string;
  masterEvent: CalendarEventDoc;
  occurrenceStartAt: number;
  occurrenceEndAt: number | null;
}

const MS_PER_DAY = 86_400_000;
const MS_PER_WEEK = 7 * MS_PER_DAY;
const DEFAULT_WEEKDAYS = [1, 2, 3, 4, 5];

const DAY_LABEL_VI: Record<number, string> = {
  0: "CN",
  1: "T2",
  2: "T3",
  3: "T4",
  4: "T5",
  5: "T6",
  6: "T7",
};

const DAY_RRULE_BYDAY: Record<number, string> = {
  0: "SU",
  1: "MO",
  2: "TU",
  3: "WE",
  4: "TH",
  5: "FR",
  6: "SA",
};

function toLocalDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function normalizeWeekdaysMonFirst(days: number[] | undefined): number[] {
  if (!Array.isArray(days) || days.length === 0) {
    return [];
  }
  const unique = Array.from(
    new Set(
      days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
    )
  );
  // Display and BYDAY order follow Vietnamese/ISO Monday-first week (T2..T7, CN).
  return unique.sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
}

function isMonToFri(days: number[]): boolean {
  return (
    days.length === 5 &&
    days[0] === 1 &&
    days[1] === 2 &&
    days[2] === 3 &&
    days[3] === 4 &&
    days[4] === 5
  );
}

function buildOccurrence(
  event: CalendarEventDoc,
  occurrenceDate: Date,
  durationMs: number | null
): ExpandedCalendarOccurrence {
  const occurrenceStartAt = occurrenceDate.getTime();
  return {
    occurrenceKey: `${event.id}@${toLocalDayKey(occurrenceDate)}`,
    masterEvent: event,
    occurrenceStartAt,
    occurrenceEndAt: durationMs !== null ? occurrenceStartAt + durationMs : null,
  };
}

function expandMonthlyEvent(
  event: CalendarEventDoc,
  rec: EventRecurrence,
  effectiveStartMs: number,
  effectiveEndMs: number,
  durationMs: number | null
): ExpandedCalendarOccurrence[] {
  const anchor = new Date(event.startAt);
  const interval = Math.max(1, Math.floor(rec.interval || 1));
  const targetDay = Math.min(
    31,
    Math.max(1, Math.round(rec.byMonthDay ?? anchor.getDate()))
  );

  const anchorMonthTotal = anchor.getFullYear() * 12 + anchor.getMonth();
  const startRef = new Date(effectiveStartMs);
  const endRef = new Date(effectiveEndMs);
  const startMonthTotal = startRef.getFullYear() * 12 + startRef.getMonth();
  const endMonthTotal = endRef.getFullYear() * 12 + endRef.getMonth();

  const rawDiff = Math.max(0, startMonthTotal - anchorMonthTotal);
  const firstOffset = Math.floor(rawDiff / interval) * interval;
  const results: ExpandedCalendarOccurrence[] = [];

  for (
    let monthTotal = anchorMonthTotal + firstOffset;
    monthTotal <= endMonthTotal;
    monthTotal += interval
  ) {
    const year = Math.floor(monthTotal / 12);
    const month = monthTotal % 12;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const clampedDay = Math.min(targetDay, daysInMonth);

    const occDate = new Date(
      year,
      month,
      clampedDay,
      anchor.getHours(),
      anchor.getMinutes(),
      anchor.getSeconds(),
      anchor.getMilliseconds()
    );
    const occMs = occDate.getTime();
    if (occMs >= effectiveStartMs && occMs <= effectiveEndMs) {
      results.push(buildOccurrence(event, occDate, durationMs));
    }
  }

  return results;
}

function expandDaySteppedEvent(
  event: CalendarEventDoc,
  rec: EventRecurrence,
  effectiveStartMs: number,
  effectiveEndMs: number,
  durationMs: number | null
): ExpandedCalendarOccurrence[] {
  const anchor = new Date(event.startAt);
  const interval = Math.max(1, Math.floor(rec.interval || 1));
  const anchorY = anchor.getFullYear();
  const anchorM = anchor.getMonth();
  const anchorD = anchor.getDate();

  // Compute day/week differences in UTC calendar days so DST transitions never drift counts.
  const anchorDayUtc = Date.UTC(anchorY, anchorM, anchorD);
  const anchorMonOffset = (anchor.getDay() + 6) % 7;
  const anchorWeekMondayUtc = Date.UTC(anchorY, anchorM, anchorD - anchorMonOffset);

  let allowedWeekdays: Set<number> | null = null;
  if (rec.freq === "weekdays") {
    const days = normalizeWeekdaysMonFirst(rec.byWeekday);
    allowedWeekdays = new Set(days.length > 0 ? days : DEFAULT_WEEKDAYS);
  } else if (rec.freq === "weekly") {
    const days = normalizeWeekdaysMonFirst(rec.byWeekday);
    allowedWeekdays = new Set(days.length > 0 ? days : [anchor.getDay()]);
  }

  const startRef = new Date(effectiveStartMs);
  const endRef = new Date(effectiveEndMs);
  const startDay = new Date(
    startRef.getFullYear(),
    startRef.getMonth(),
    startRef.getDate()
  );
  const endDayUtc = Date.UTC(
    endRef.getFullYear(),
    endRef.getMonth(),
    endRef.getDate()
  );

  const results: ExpandedCalendarOccurrence[] = [];
  for (let offset = 0; ; offset += 1) {
    const candDay = new Date(
      startDay.getFullYear(),
      startDay.getMonth(),
      startDay.getDate() + offset
    );
    const candY = candDay.getFullYear();
    const candM = candDay.getMonth();
    const candD = candDay.getDate();
    const candDayUtc = Date.UTC(candY, candM, candD);
    if (candDayUtc > endDayUtc) {
      break;
    }

    let matches = false;
    if (rec.freq === "daily") {
      const dayDiff = Math.round((candDayUtc - anchorDayUtc) / MS_PER_DAY);
      matches = dayDiff >= 0 && dayDiff % interval === 0;
    } else if (allowedWeekdays) {
      const candDow = candDay.getDay();
      if (allowedWeekdays.has(candDow)) {
        const candMonOffset = (candDow + 6) % 7;
        const candWeekMondayUtc = Date.UTC(candY, candM, candD - candMonOffset);
        const weekDiff = Math.round(
          (candWeekMondayUtc - anchorWeekMondayUtc) / MS_PER_WEEK
        );
        matches = weekDiff >= 0 && weekDiff % interval === 0;
      }
    }

    if (!matches) {
      continue;
    }

    const occDate = new Date(
      candY,
      candM,
      candD,
      anchor.getHours(),
      anchor.getMinutes(),
      anchor.getSeconds(),
      anchor.getMilliseconds()
    );
    const occMs = occDate.getTime();
    if (occMs >= effectiveStartMs && occMs <= effectiveEndMs) {
      results.push(buildOccurrence(event, occDate, durationMs));
    }
  }

  return results;
}

/**
 * Expands recurring and non-recurring calendar events into concrete occurrences within
 * `[rangeStartMs, rangeEndMs]`, preserving local time-of-day and clamping short months.
 */
export function expandEventsForRange(
  events: CalendarEventDoc[],
  rangeStartMs: number,
  rangeEndMs: number
): ExpandedCalendarOccurrence[] {
  if (rangeEndMs < rangeStartMs) {
    return [];
  }

  const occurrences: ExpandedCalendarOccurrence[] = [];

  for (const event of events) {
    if (!event.recurrence) {
      if (event.startAt >= rangeStartMs && event.startAt <= rangeEndMs) {
        occurrences.push({
          occurrenceKey: event.id,
          masterEvent: event,
          occurrenceStartAt: event.startAt,
          occurrenceEndAt: event.endAt ?? null,
        });
      }
      continue;
    }

    const durationMs =
      event.endAt !== null &&
      event.endAt !== undefined &&
      event.endAt >= event.startAt
        ? event.endAt - event.startAt
        : null;

    const effectiveStartMs = Math.max(event.startAt, rangeStartMs);
    const effectiveEndMs =
      event.recurrence.until !== null && event.recurrence.until !== undefined
        ? Math.min(event.recurrence.until, rangeEndMs)
        : rangeEndMs;

    if (effectiveEndMs < effectiveStartMs) {
      continue;
    }

    if (event.recurrence.freq === "monthly") {
      occurrences.push(
        ...expandMonthlyEvent(
          event,
          event.recurrence,
          effectiveStartMs,
          effectiveEndMs,
          durationMs
        )
      );
    } else {
      occurrences.push(
        ...expandDaySteppedEvent(
          event,
          event.recurrence,
          effectiveStartMs,
          effectiveEndMs,
          durationMs
        )
      );
    }
  }

  occurrences.sort(
    (a, b) =>
      a.occurrenceStartAt - b.occurrenceStartAt ||
      a.occurrenceKey.localeCompare(b.occurrenceKey)
  );
  return occurrences;
}

export function formatIcsUtcDateTime(ms: number): string {
  const d = new Date(ms);
  const y = String(d.getUTCFullYear()).padStart(4, "0");
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  return `${y}${m}${day}T${hh}${mm}${ss}Z`;
}

function formatWeekdayListLabelVi(
  days: number[],
  interval: number,
  emptyFallback: string
): string {
  if (days.length === 0) {
    return emptyFallback;
  }
  if (isMonToFri(days)) {
    return interval === 1 ? "T2–T6" : `T2–T6 (mỗi ${interval} tuần)`;
  }
  const labels = days.map((d) => DAY_LABEL_VI[d]).join(", ");
  return interval === 1 ? `Mỗi ${labels}` : `Mỗi ${interval} tuần (${labels})`;
}

/**
 * Formats a recurrence rule as a concise, natural Vietnamese badge label.
 */
export function formatRecurrenceLabelVi(
  recurrence: EventRecurrence | null | undefined
): string | null {
  if (!recurrence) {
    return null;
  }

  const interval = Math.max(1, Math.floor(recurrence.interval || 1));

  if (recurrence.freq === "daily") {
    return interval === 1 ? "Hàng ngày" : `Mỗi ${interval} ngày`;
  }

  if (recurrence.freq === "weekdays") {
    const days = normalizeWeekdaysMonFirst(recurrence.byWeekday);
    return formatWeekdayListLabelVi(
      days.length > 0 ? days : DEFAULT_WEEKDAYS,
      interval,
      "T2–T6"
    );
  }

  if (recurrence.freq === "weekly") {
    const days = normalizeWeekdaysMonFirst(recurrence.byWeekday);
    return formatWeekdayListLabelVi(
      days,
      interval,
      interval === 1 ? "Hàng tuần" : `Mỗi ${interval} tuần`
    );
  }

  if (recurrence.freq === "monthly") {
    if (
      typeof recurrence.byMonthDay === "number" &&
      Number.isFinite(recurrence.byMonthDay)
    ) {
      const day = Math.min(31, Math.max(1, Math.round(recurrence.byMonthDay)));
      return interval === 1
        ? `Ngày ${day} hàng tháng`
        : `Ngày ${day} mỗi ${interval} tháng`;
    }
    return interval === 1 ? "Hàng tháng" : `Mỗi ${interval} tháng`;
  }

  return null;
}

/**
 * Converts an `EventRecurrence` object into an RFC 5545 `RRULE` value string.
 */
export function recurrenceToRRule(recurrence: EventRecurrence): string {
  const interval = Math.max(1, Math.floor(recurrence.interval || 1));
  const parts: string[] = [];

  if (recurrence.freq === "daily") {
    parts.push("FREQ=DAILY");
  } else if (recurrence.freq === "weekdays" || recurrence.freq === "weekly") {
    parts.push("FREQ=WEEKLY");
  } else {
    parts.push("FREQ=MONTHLY");
  }

  if (interval > 1) {
    parts.push(`INTERVAL=${interval}`);
  }

  if (recurrence.freq === "weekdays") {
    const rawDays = normalizeWeekdaysMonFirst(recurrence.byWeekday);
    const days = rawDays.length > 0 ? rawDays : DEFAULT_WEEKDAYS;
    parts.push(`BYDAY=${days.map((d) => DAY_RRULE_BYDAY[d]).join(",")}`);
  } else if (recurrence.freq === "weekly") {
    const days = normalizeWeekdaysMonFirst(recurrence.byWeekday);
    if (days.length > 0) {
      parts.push(`BYDAY=${days.map((d) => DAY_RRULE_BYDAY[d]).join(",")}`);
    }
  } else if (
    recurrence.freq === "monthly" &&
    typeof recurrence.byMonthDay === "number" &&
    Number.isFinite(recurrence.byMonthDay)
  ) {
    const day = Math.min(31, Math.max(1, Math.round(recurrence.byMonthDay)));
    parts.push(`BYMONTHDAY=${day}`);
  }

  if (
    typeof recurrence.until === "number" &&
    Number.isFinite(recurrence.until) &&
    recurrence.until >= 0
  ) {
    parts.push(`UNTIL=${formatIcsUtcDateTime(recurrence.until)}`);
  }

  return parts.join(";");
}
