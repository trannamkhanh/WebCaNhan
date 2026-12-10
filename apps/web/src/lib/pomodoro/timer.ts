import { doc, setDoc } from "firebase/firestore";
import { getFirestoreDb } from "@/lib/firebase/client";
import type { PomodoroCategory, PomodoroSessionDoc } from "@/types/domain";

export type PomodoroMode = "focus" | "short_break" | "long_break";

export const POMODORO_PRESETS: Record<
  PomodoroMode,
  { minutes: number; labelVi: string }
> = {
  focus: { minutes: 25, labelVi: "Tập trung" },
  short_break: { minutes: 5, labelVi: "Nghỉ ngắn" },
  long_break: { minutes: 15, labelVi: "Nghỉ dài" },
};

const DAY_KEY_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

/**
 * Computes drift-resistant remaining seconds from an absolute target epoch timestamp.
 */
export function computeRemainingSeconds(
  targetEndAtMs: number,
  nowMs: number
): number {
  if (!Number.isFinite(targetEndAtMs) || !Number.isFinite(nowMs)) {
    return 0;
  }
  const diffMs = targetEndAtMs - nowMs;
  if (diffMs <= 0) {
    return 0;
  }
  return Math.ceil(diffMs / 1000);
}

/**
 * Formats non-negative seconds as zero-padded MM:SS.
 */
export function formatCountdownMMSS(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds)
    ? Math.max(0, Math.floor(totalSeconds))
    : 0;
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(
    2,
    "0"
  )}`;
}

/**
 * Formats a Date into local YYYY-MM-DD day key.
 */
export function toLocalDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Creates a Firestore-safe Pomodoro session document ID.
 */
export function makePomodoroSessionId(): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return `pom_${Date.now()}_${rand}`;
}

/**
 * Plays a gentle 2-note Web Audio sine chime; safely no-ops when AudioContext is missing or blocked.
 */
export function playCompletionChime(): void {
  if (typeof window === "undefined") {
    return;
  }

  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;

  if (typeof AudioCtx !== "function") {
    return;
  }

  try {
    const ctx = new AudioCtx();
    if (ctx.state === "suspended" && typeof ctx.resume === "function") {
      void Promise.resolve(ctx.resume()).catch(() => {});
    }

    const now = typeof ctx.currentTime === "number" ? ctx.currentTime : 0;
    const notes = [
      { freq: 587.33, startOffset: 0, duration: 0.22 },
      { freq: 880, startOffset: 0.2, duration: 0.35 },
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency?.setValueAtTime?.(note.freq, now + note.startOffset);
      gain.gain?.setValueAtTime?.(0.0001, now + note.startOffset);
      gain.gain?.exponentialRampToValueAtTime?.(
        0.14,
        now + note.startOffset + 0.03
      );
      gain.gain?.exponentialRampToValueAtTime?.(
        0.0001,
        now + note.startOffset + note.duration
      );
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + note.startOffset);
      osc.stop(now + note.startOffset + note.duration);
    }

    if (
      typeof window.setTimeout === "function" &&
      typeof ctx.close === "function"
    ) {
      window.setTimeout(() => {
        try {
          void Promise.resolve(ctx.close()).catch(() => {});
        } catch {
          // Ignore close cleanup failure.
        }
      }, 800);
    }
  } catch {
    // Ignore missing or blocked Web Audio contexts in restricted browsers or jsdom.
  }
}

function sanitizePomodoroSession(
  session: PomodoroSessionDoc
): PomodoroSessionDoc {
  const safeId =
    session.id.replace(/\//g, "_").trim().slice(0, 128) ||
    makePomodoroSessionId();
  const category: PomodoroCategory =
    session.category === "toeic" ? "toeic" : "work";
  const label = (session.label ?? "").trim().slice(0, 100);
  const rawMinutes = Number.isFinite(session.durationMinutes)
    ? Math.round(session.durationMinutes)
    : 25;
  const durationMinutes = Math.min(180, Math.max(1, rawMinutes));
  const completedAt = Number.isFinite(session.completedAt)
    ? Math.max(0, Math.round(session.completedAt))
    : Date.now();
  const dayKey = DAY_KEY_RE.test(session.dayKey)
    ? session.dayKey
    : toLocalDayKey(new Date(completedAt));

  return {
    id: safeId,
    category,
    label,
    durationMinutes,
    completedAt,
    dayKey,
  };
}

/**
 * Saves a completed focus session under users/{uid}/pomodoroSessions/{sessionId} matching firestore.rules.
 */
export async function savePomodoroSession(
  uid: string,
  session: PomodoroSessionDoc
): Promise<void> {
  const safeUid = uid.trim();
  if (!safeUid) {
    throw new Error("Thiếu thông tin tài khoản để lưu phiên tập trung.");
  }
  const safeSession = sanitizePomodoroSession(session);
  const db = getFirestoreDb();
  await setDoc(
    doc(db, "users", safeUid, "pomodoroSessions", safeSession.id),
    safeSession
  );
}
