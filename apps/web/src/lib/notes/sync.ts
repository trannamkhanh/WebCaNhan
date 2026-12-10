import { deleteDoc, doc, setDoc, writeBatch } from "firebase/firestore";
import { getFirestoreDb } from "@/lib/firebase/client";
import type {
  CalendarEventDoc,
  EventRecurrence,
  NoteDoc,
  ParsedScheduleLine,
  RecurrenceFrequency,
  ReminderMinutes,
} from "@/types/domain";
import { parseNoteScheduleLines } from "./time-parser";

const VALID_REMINDERS = new Set<number>([0, 5, 10, 15, 30]);
const VALID_RECURRENCE_FREQS = new Set<RecurrenceFrequency>([
  "daily",
  "weekly",
  "weekdays",
  "monthly",
]);

function shortHashHex(value: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, "0") +
    (h2 >>> 0).toString(16).padStart(8, "0")
  );
}

function sanitizeDocSegment(raw: string): string {
  return raw.replace(/\//g, "_").trim();
}

/**
 * Generates a deterministic Firestore document ID (`<= 128` chars) for a note-linked calendar event.
 */
export function makeLinkedEventId(noteId: string, lineKey: string): string {
  const safeNote = sanitizeDocSegment(noteId) || "note";
  const safeLine = sanitizeDocSegment(lineKey) || "line";
  const direct = `note_${safeNote}_${safeLine}`;
  if (direct.length <= 128) {
    return direct;
  }
  const hashedNote = shortHashHex(safeNote);
  const hashedLine = shortHashHex(safeLine);
  return `note_${hashedNote}_${hashedLine}`.slice(0, 128);
}

function sanitizeReminder(value: ReminderMinutes | undefined): ReminderMinutes {
  if (value === null || value === undefined) {
    return null;
  }
  return VALID_REMINDERS.has(value) ? value : 10;
}

function sanitizeRecurrenceForFirestore(
  rec: EventRecurrence | null | undefined
): EventRecurrence | null {
  if (!rec || typeof rec !== "object") {
    return null;
  }
  if (!VALID_RECURRENCE_FREQS.has(rec.freq)) {
    return null;
  }

  const rawInterval = Number(rec.interval);
  const interval = Number.isFinite(rawInterval)
    ? Math.min(12, Math.max(1, Math.round(rawInterval)))
    : 1;

  // Omit optional keys when unused instead of writing `undefined`, which Firestore rejects.
  const sanitized: EventRecurrence = {
    freq: rec.freq,
    interval,
  };

  if (rec.freq === "weekly" || rec.freq === "weekdays") {
    const rawDays = Array.isArray(rec.byWeekday)
      ? Array.from(
          new Set(
            rec.byWeekday.filter(
              (d) => Number.isInteger(d) && d >= 0 && d <= 6
            )
          )
        )
          .sort((a, b) => a - b)
          .slice(0, 7)
      : [];

    if (rec.freq === "weekdays" && rawDays.length === 0) {
      sanitized.byWeekday = [1, 2, 3, 4, 5];
    } else if (rawDays.length > 0) {
      sanitized.byWeekday = rawDays;
    }
  } else if (
    rec.freq === "monthly" &&
    typeof rec.byMonthDay === "number" &&
    Number.isFinite(rec.byMonthDay)
  ) {
    sanitized.byMonthDay = Math.min(31, Math.max(1, Math.round(rec.byMonthDay)));
  }

  if (
    typeof rec.until === "number" &&
    Number.isFinite(rec.until) &&
    rec.until >= 0
  ) {
    sanitized.until = Math.round(rec.until);
  }

  return sanitized;
}

function sanitizeNoteForFirestore(note: NoteDoc, nowMs: number): NoteDoc {
  const safeId = sanitizeDocSegment(note.id).slice(0, 128);
  const createdAt =
    typeof note.createdAt === "number" && note.createdAt >= 0
      ? note.createdAt
      : nowMs;

  return {
    id: safeId,
    title: note.title.slice(0, 200),
    content: note.content.slice(0, 50000),
    tags: note.tags
      .map((tag) => tag.trim().slice(0, 40))
      .filter((tag) => tag.length > 0)
      .slice(0, 20),
    pinned: Boolean(note.pinned),
    ignoredLineKeys: Array.from(
      new Set(
        note.ignoredLineKeys
          .map((key) => key.trim())
          .filter((key) => key.length > 0 && key.length <= 128)
      )
    ).slice(0, 50),
    createdAt,
    updatedAt: nowMs,
  };
}

function sanitizeEventForFirestore(event: CalendarEventDoc): CalendarEventDoc {
  const safeId = sanitizeDocSegment(event.id).slice(0, 128);
  const trimmedTitle = event.title.trim().slice(0, 200);
  if (!trimmedTitle) {
    throw new Error("Tiêu đề sự kiện không được để trống.");
  }

  const startAt = Math.max(0, Math.round(event.startAt));
  const endAt =
    typeof event.endAt === "number" && event.endAt >= startAt
      ? Math.round(event.endAt)
      : null;

  const sourceNoteId =
    typeof event.sourceNoteId === "string" && event.sourceNoteId.trim().length > 0
      ? sanitizeDocSegment(event.sourceNoteId).slice(0, 128)
      : null;

  const sourceLineKey =
    typeof event.sourceLineKey === "string" && event.sourceLineKey.trim().length > 0
      ? event.sourceLineKey.trim().slice(0, 128)
      : null;

  return {
    id: safeId,
    title: trimmedTitle,
    description: (event.description ?? "").slice(0, 5000),
    startAt,
    endAt,
    allDay: Boolean(event.allDay),
    color: (event.color ?? "#52525b").slice(0, 32),
    reminderMinutes: sanitizeReminder(event.reminderMinutes),
    sourceNoteId,
    sourceLineKey,
    autoDetected: Boolean(event.autoDetected),
    recurrence: sanitizeRecurrenceForFirestore(event.recurrence),
    completed: Boolean(event.completed),
    createdAt: Math.max(0, Math.round(event.createdAt)),
    updatedAt: Math.max(0, Math.round(event.updatedAt)),
  };
}

/**
 * Computes deterministic upsert and delete operations to project parsed note lines onto calendar events.
 * Preserves immutable `createdAt` (and user-customized reminder/description/color) when updating existing linked events.
 */
export function computeEventSyncOps(
  noteId: string,
  parsedLines: ParsedScheduleLine[],
  existingLinked: CalendarEventDoc[],
  nowMs: number = Date.now()
): { toUpsert: CalendarEventDoc[]; toDeleteIds: string[] } {
  const existingById = new Map<string, CalendarEventDoc>();
  const existingByLineKey = new Map<string, CalendarEventDoc>();
  for (const ev of existingLinked) {
    existingById.set(ev.id, ev);
    if (ev.sourceLineKey) {
      existingByLineKey.set(ev.sourceLineKey, ev);
    }
  }

  const activeLines = parsedLines.filter((line) => !line.muted);
  const activeIds = new Set<string>();
  const toUpsert: CalendarEventDoc[] = [];

  for (const line of activeLines) {
    const eventId = makeLinkedEventId(noteId, line.lineKey);
    activeIds.add(eventId);

    const prev =
      existingById.get(eventId) ?? existingByLineKey.get(line.lineKey);
    const startAtMs = Math.max(0, line.startAt.getTime());
    const safeTitle = (line.title.trim() || line.timeLabel).slice(0, 200);

    const nextEndAt =
      prev && prev.endAt !== null && prev.endAt >= startAtMs
        ? prev.endAt
        : null;

    toUpsert.push({
      id: eventId,
      title: safeTitle,
      description: prev?.description ?? "",
      startAt: startAtMs,
      endAt: nextEndAt,
      allDay: false,
      color: prev?.color ?? "#52525b",
      reminderMinutes: prev ? sanitizeReminder(prev.reminderMinutes) : 10,
      sourceNoteId: noteId,
      sourceLineKey: line.lineKey,
      autoDetected: true,
      recurrence: sanitizeRecurrenceForFirestore(line.recurrence),
      completed: Boolean(line.completed),
      createdAt: prev ? prev.createdAt : nowMs,
      updatedAt: nowMs,
    });
  }

  const toDeleteIds = existingLinked
    .map((ev) => ev.id)
    .filter((id) => !activeIds.has(id));

  return { toUpsert, toDeleteIds };
}

/**
 * Atomically saves a note and synchronizes all of its linked calendar events in one Firestore WriteBatch.
 * Returns the exact synchronized event payloads (`toUpsert`) and deleted IDs (`toDeleteIds`) written in the batch.
 */
export async function saveNoteWithCalendarBatch(
  uid: string,
  note: NoteDoc,
  existingLinked: CalendarEventDoc[],
  referenceDate: Date
): Promise<{ toUpsert: CalendarEventDoc[]; toDeleteIds: string[] }> {
  const db = getFirestoreDb();
  const nowMs = Date.now();
  const safeNote = sanitizeNoteForFirestore(note, nowMs);
  const parsedLines = parseNoteScheduleLines(
    safeNote.content,
    referenceDate,
    safeNote.ignoredLineKeys
  );
  const { toUpsert, toDeleteIds } = computeEventSyncOps(
    safeNote.id,
    parsedLines,
    existingLinked,
    nowMs
  );

  const batch = writeBatch(db);
  batch.set(doc(db, "users", uid, "notes", safeNote.id), safeNote);

  const sanitizedUpsert: CalendarEventDoc[] = [];
  for (const event of toUpsert) {
    const safeEvent = sanitizeEventForFirestore(event);
    sanitizedUpsert.push(safeEvent);
    batch.set(doc(db, "users", uid, "events", safeEvent.id), safeEvent);
  }

  for (const eventId of toDeleteIds) {
    batch.delete(doc(db, "users", uid, "events", eventId));
  }

  await batch.commit();
  return { toUpsert: sanitizedUpsert, toDeleteIds };
}

/**
 * Atomically deletes a note together with all linked calendar events.
 */
export async function deleteNoteWithCalendarBatch(
  uid: string,
  noteId: string,
  existingLinkedIds: string[]
): Promise<void> {
  const db = getFirestoreDb();
  const batch = writeBatch(db);
  batch.delete(doc(db, "users", uid, "notes", noteId));
  for (const eventId of existingLinkedIds) {
    batch.delete(doc(db, "users", uid, "events", eventId));
  }
  await batch.commit();
}

/**
 * Creates or updates a standalone (or reminder-adjusted) calendar event while validating Firestore constraints.
 */
export async function saveStandaloneEvent(
  uid: string,
  event: CalendarEventDoc
): Promise<void> {
  const db = getFirestoreDb();
  const safeEvent = sanitizeEventForFirestore(event);
  await setDoc(doc(db, "users", uid, "events", safeEvent.id), safeEvent);
}

/**
 * Deletes a calendar event document by ID.
 */
export async function deleteCalendarEvent(
  uid: string,
  eventId: string
): Promise<void> {
  const db = getFirestoreDb();
  await deleteDoc(doc(db, "users", uid, "events", eventId));
}
