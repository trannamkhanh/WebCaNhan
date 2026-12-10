import { describe, expect, it } from "vitest";
import {
  DEFAULT_TELEPROMPTER_SPEED,
  MAX_TELEPROMPTER_SPEED,
  MIN_TELEPROMPTER_SPEED,
  TELEPROMPTER_TIMER_PRESETS,
  clampTeleprompterSpeed,
  computePresentationRemainingSeconds,
  computeScrollDeltaPx,
  formatPresentationClock,
  getPresentationUrgency,
} from "./teleprompter";

describe("teleprompter pure helpers", () => {
  it("exposes expected speed bounds and timer presets", () => {
    expect(TELEPROMPTER_TIMER_PRESETS).toEqual([3, 5, 7, 10, 15]);
    expect(MIN_TELEPROMPTER_SPEED).toBe(12);
    expect(MAX_TELEPROMPTER_SPEED).toBe(120);
    expect(DEFAULT_TELEPROMPTER_SPEED).toBe(36);
  });

  it("clamps teleprompter speed safely for NaN, non-finite, negative, and huge values", () => {
    expect(clampTeleprompterSpeed(Number.NaN)).toBe(DEFAULT_TELEPROMPTER_SPEED);
    expect(clampTeleprompterSpeed(Number.POSITIVE_INFINITY)).toBe(
      DEFAULT_TELEPROMPTER_SPEED
    );
    expect(clampTeleprompterSpeed(Number.NEGATIVE_INFINITY)).toBe(
      DEFAULT_TELEPROMPTER_SPEED
    );
    expect(clampTeleprompterSpeed(-25)).toBe(MIN_TELEPROMPTER_SPEED);
    expect(clampTeleprompterSpeed(0)).toBe(MIN_TELEPROMPTER_SPEED);
    expect(clampTeleprompterSpeed(11)).toBe(MIN_TELEPROMPTER_SPEED);
    expect(clampTeleprompterSpeed(48)).toBe(48);
    expect(clampTeleprompterSpeed(42.6)).toBe(43);
    expect(clampTeleprompterSpeed(999)).toBe(MAX_TELEPROMPTER_SPEED);
  });

  it("computes drift-resistant presentation remaining seconds", () => {
    const startMs = 1_700_000_000_000;
    const targetEndAtMs = startMs + 180_000;

    expect(computePresentationRemainingSeconds(targetEndAtMs, startMs)).toBe(
      180
    );
    expect(
      computePresentationRemainingSeconds(targetEndAtMs, startMs + 1500)
    ).toBe(179);
    expect(
      computePresentationRemainingSeconds(targetEndAtMs, targetEndAtMs - 1)
    ).toBe(1);
    expect(
      computePresentationRemainingSeconds(targetEndAtMs, targetEndAtMs)
    ).toBe(0);
    expect(
      computePresentationRemainingSeconds(targetEndAtMs, targetEndAtMs + 5000)
    ).toBe(0);
    expect(
      computePresentationRemainingSeconds(Number.NaN, startMs)
    ).toBe(0);
    expect(
      computePresentationRemainingSeconds(targetEndAtMs, Number.NaN)
    ).toBe(0);
  });

  it("formats presentation clock as zero-padded MM:SS clamped at >= 0", () => {
    expect(formatPresentationClock(0)).toBe("00:00");
    expect(formatPresentationClock(-15)).toBe("00:00");
    expect(formatPresentationClock(Number.NaN)).toBe("00:00");
    expect(formatPresentationClock(59)).toBe("00:59");
    expect(formatPresentationClock(180)).toBe("03:00");
    expect(formatPresentationClock(605.9)).toBe("10:05");
    expect(formatPresentationClock(900)).toBe("15:00");
  });

  it("computes scroll delta px and clamps deltaMs to 0..250 to prevent resume jumps", () => {
    expect(computeScrollDeltaPx(60, 100)).toBeCloseTo(6, 5);
    expect(computeScrollDeltaPx(36, 50)).toBeCloseTo(1.8, 5);
    // Tab resume after 5000ms must clamp deltaMs to 250ms => 60 * 0.25 = 15px
    expect(computeScrollDeltaPx(60, 5000)).toBeCloseTo(15, 5);
    expect(computeScrollDeltaPx(60, -20)).toBe(0);
    expect(computeScrollDeltaPx(0, 100)).toBe(0);
    expect(computeScrollDeltaPx(Number.NaN, 100)).toBe(0);
    expect(computeScrollDeltaPx(60, Number.NaN)).toBe(0);
    expect(computeScrollDeltaPx(500, 100)).toBeCloseTo(12, 5);
  });

  it("classifies presentation urgency across normal, warning, and finished states", () => {
    expect(getPresentationUrgency(180, false)).toBe("normal");
    expect(getPresentationUrgency(60, true)).toBe("normal");
    expect(getPresentationUrgency(59, false)).toBe("normal");
    expect(getPresentationUrgency(59, true)).toBe("warning");
    expect(getPresentationUrgency(1, true)).toBe("warning");
    expect(getPresentationUrgency(0, true)).toBe("finished");
    expect(getPresentationUrgency(0, false)).toBe("finished");
    expect(getPresentationUrgency(-3, false)).toBe("finished");
  });
});
