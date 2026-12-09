import type { CalendarEventDoc } from "@/types/domain";

const EXPIRY_GRACE_MS = 60_000;

/**
 * Returns events whose reminder window `[startAt - reminderMinutes * 60_000, startAt + 60_000]`
 * contains `now` and that have not already been triggered in `firedIds`.
 */
export function findDueReminders(
  events: CalendarEventDoc[],
  now: Date,
  firedIds: Set<string>
): CalendarEventDoc[] {
  const nowMs = now.getTime();
  const due: CalendarEventDoc[] = [];

  for (const event of events) {
    if (firedIds.has(event.id)) {
      continue;
    }
    if (event.reminderMinutes === null || event.reminderMinutes === undefined) {
      continue;
    }

    const windowStart = event.startAt - event.reminderMinutes * 60_000;
    const windowEnd = event.startAt + EXPIRY_GRACE_MS;

    if (nowMs >= windowStart && nowMs <= windowEnd) {
      due.push(event);
    }
  }

  due.sort((a, b) => a.startAt - b.startAt);
  return due;
}
