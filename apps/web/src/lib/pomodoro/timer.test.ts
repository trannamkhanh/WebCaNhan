import { afterEach, describe, expect, it, vi } from "vitest";
import {
  POMODORO_PRESETS,
  computeRemainingSeconds,
  formatCountdownMMSS,
  playCompletionChime,
  savePomodoroSession,
  toLocalDayKey,
} from "./timer";

const firestoreMocks = vi.hoisted(() => ({
  setDoc: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
}));

vi.mock("@/lib/firebase/client", () => ({
  getFirestoreDb: () => ({ __mockDb: true }),
}));

vi.mock("firebase/firestore", () => ({
  doc: (_db: unknown, ...segments: string[]) => ({
    path: segments.join("/"),
    id: segments[segments.length - 1],
  }),
  setDoc: (...args: unknown[]) => firestoreMocks.setDoc(...args),
}));

describe("pomodoro timer helpers", () => {
  const originalAudioContext = Object.getOwnPropertyDescriptor(
    window,
    "AudioContext"
  );

  afterEach(() => {
    vi.restoreAllMocks();
    firestoreMocks.setDoc.mockClear();
    if (originalAudioContext) {
      Object.defineProperty(window, "AudioContext", originalAudioContext);
    } else {
      delete (window as unknown as Record<string, unknown>).AudioContext;
    }
  });

  it("defines exact Vietnamese presets for focus, short_break, and long_break", () => {
    expect(POMODORO_PRESETS.focus).toEqual({ minutes: 25, labelVi: "Tập trung" });
    expect(POMODORO_PRESETS.short_break).toEqual({
      minutes: 5,
      labelVi: "Nghỉ ngắn",
    });
    expect(POMODORO_PRESETS.long_break).toEqual({
      minutes: 15,
      labelVi: "Nghỉ dài",
    });
  });

  it("computes drift-resistant remaining seconds with ceiling rounding and non-negative clamp", () => {
    const end = 1_700_000_025_000;
    expect(computeRemainingSeconds(end, end - 25_000)).toBe(25);
    expect(computeRemainingSeconds(end, end - 24_001)).toBe(25);
    expect(computeRemainingSeconds(end, end - 999)).toBe(1);
    expect(computeRemainingSeconds(end, end - 1)).toBe(1);
    expect(computeRemainingSeconds(end, end)).toBe(0);
    expect(computeRemainingSeconds(end, end + 4_500)).toBe(0);
    expect(computeRemainingSeconds(Number.NaN, end)).toBe(0);
  });

  it("formats MM:SS countdown strings cleanly", () => {
    expect(formatCountdownMMSS(1500)).toBe("25:00");
    expect(formatCountdownMMSS(305)).toBe("05:05");
    expect(formatCountdownMMSS(9)).toBe("00:09");
    expect(formatCountdownMMSS(0)).toBe("00:00");
    expect(formatCountdownMMSS(-12)).toBe("00:00");
  });

  it("formats local date into YYYY-MM-DD dayKey", () => {
    const date = new Date(2026, 0, 5, 23, 59, 59);
    expect(toLocalDayKey(date)).toBe("2026-01-05");
  });

  it("plays a 2-note Web Audio chime when AudioContext is available and never throws when blocked or absent", () => {
    // Missing AudioContext in jsdom -> safe no-op
    delete (window as unknown as Record<string, unknown>).AudioContext;
    expect(() => playCompletionChime()).not.toThrow();

    // Working AudioContext -> schedules 2 sine notes
    const startedTimes: number[] = [];
    const stoppedTimes: number[] = [];
    const createdTypes: string[] = [];

    class MockAudioContext {
      state = "running";
      currentTime = 10;
      destination = {};
      createOscillator() {
        const osc = {
          type: "",
          frequency: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: (t: number) => {
            createdTypes.push(osc.type);
            startedTimes.push(t);
          },
          stop: (t: number) => {
            stoppedTimes.push(t);
          },
        };
        return osc;
      }
      createGain() {
        return {
          gain: {
            setValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
        };
      }
      close = vi.fn(async () => {});
    }

    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      value: MockAudioContext,
    });
    playCompletionChime();
    expect(startedTimes).toHaveLength(2);
    expect(stoppedTimes).toHaveLength(2);
    expect(createdTypes).toEqual(["sine", "sine"]);

    // Throwing AudioContext -> caught cleanly
    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      value: function ThrowingAudioContext() {
        throw new Error("NotAllowedError");
      },
    });
    expect(() => playCompletionChime()).not.toThrow();
  });

  it("persists pomodoroSession matching firestore.rules isValidPomodoroSession constraints", async () => {
    const longLabel = "Ôn tập TOEIC ".repeat(20);
    await savePomodoroSession("user-1", {
      id: "pom_abc_1",
      category: "toeic",
      label: longLabel,
      durationMinutes: 25.4,
      completedAt: 1_765_368_000_123.7,
      dayKey: "2026-12-10",
    });

    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(1);
    const [ref, payload] = firestoreMocks.setDoc.mock.calls[0] as unknown as [
      { path: string },
      Record<string, unknown>,
    ];
    expect(ref.path).toBe("users/user-1/pomodoroSessions/pom_abc_1");
    expect(Object.keys(payload).sort()).toEqual([
      "category",
      "completedAt",
      "dayKey",
      "durationMinutes",
      "id",
      "label",
    ]);
    expect(payload.id).toBe("pom_abc_1");
    expect(payload.category).toBe("toeic");
    expect(typeof payload.label).toBe("string");
    expect((payload.label as string).length).toBeLessThanOrEqual(100);
    expect(payload.durationMinutes).toBe(25);
    expect(payload.completedAt).toBe(1_765_368_000_124);
    expect(payload.dayKey).toBe("2026-12-10");
  });
});
