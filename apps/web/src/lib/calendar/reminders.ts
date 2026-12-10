import type { CalendarEventDoc } from "@/types/domain";
import { expandEventsForRange } from "./recurrence";

const EXPIRY_GRACE_MS = 60_000;
const REMINDER_LOOKAROUND_MS = 60 * 60_000;

/**
 * Returns events or recurring occurrences whose reminder window
 * `[startAt - reminderMinutes * 60_000, startAt + 60_000]` contains `now`,
 * skipping completed events and already-triggered `firedIds`.
 */
export function findDueReminders(
  events: CalendarEventDoc[],
  now: Date,
  firedIds: Set<string>
): CalendarEventDoc[] {
  const nowMs = now.getTime();
  const eligible = events.filter(
    (event) =>
      event.completed !== true &&
      event.reminderMinutes !== null &&
      event.reminderMinutes !== undefined
  );

  if (eligible.length === 0) {
    return [];
  }

  const expanded = expandEventsForRange(
    eligible,
    nowMs - REMINDER_LOOKAROUND_MS,
    nowMs + REMINDER_LOOKAROUND_MS
  );

  const due: CalendarEventDoc[] = [];

  for (const occ of expanded) {
    if (firedIds.has(occ.occurrenceKey)) {
      continue;
    }

    const reminderMinutes = occ.masterEvent.reminderMinutes;
    if (reminderMinutes === null || reminderMinutes === undefined) {
      continue;
    }

    const windowStart = occ.occurrenceStartAt - reminderMinutes * 60_000;
    const windowEnd = occ.occurrenceStartAt + EXPIRY_GRACE_MS;

    if (nowMs >= windowStart && nowMs <= windowEnd) {
      if (!occ.masterEvent.recurrence) {
        due.push(occ.masterEvent);
      } else {
        due.push({
          ...occ.masterEvent,
          id: occ.occurrenceKey,
          startAt: occ.occurrenceStartAt,
          endAt: occ.occurrenceEndAt,
        });
      }
    }
  }

  due.sort((a, b) => a.startAt - b.startAt);
  return due;
}
