import { describe, expect, it } from "vitest";
import {
  EXAM_MODE_PRESETS,
  computeExamRemainingSeconds,
  formatExamClockMMSS,
  getExamUrgencyLevel,
} from "./exam-timer";

describe("exam timer presets & helpers (Review Focus #2)", () => {
  it("defines exact presets for diagnostic_16, weakness_10, mock_mini, and mock_half", () => {
    expect(EXAM_MODE_PRESETS.diagnostic_16).toMatchObject({
      mode: "diagnostic_16",
      questionCount: 16,
      defaultTimeLimitSeconds: 720,
      timedByDefault: false,
      testSource: "baseline",
    });
    expect(EXAM_MODE_PRESETS.weakness_10).toMatchObject({
      mode: "weakness_10",
      questionCount: 10,
      defaultTimeLimitSeconds: 480,
      timedByDefault: true,
      testSource: "weakness",
    });
    expect(EXAM_MODE_PRESETS.mock_mini).toMatchObject({
      mode: "mock_mini",
      questionCount: 20,
      defaultTimeLimitSeconds: 900,
      timedByDefault: true,
      testSource: "mock_mini",
    });
    expect(EXAM_MODE_PRESETS.mock_half).toMatchObject({
      mode: "mock_half",
      questionCount: 40,
      defaultTimeLimitSeconds: 1800,
      timedByDefault: true,
      testSource: "mock_half",
    });

    for (const preset of Object.values(EXAM_MODE_PRESETS)) {
      expect(preset.labelVi.trim().length).toBeGreaterThan(0);
    }
  });

  it("computes drift-resistant remaining seconds from absolute epoch target", () => {
    const end = 1_765_000_720_000;
    expect(computeExamRemainingSeconds(end, end - 720_000)).toBe(720);
    expect(computeExamRemainingSeconds(end, end - 24_001)).toBe(25);
    expect(computeExamRemainingSeconds(end, end - 999)).toBe(1);
    expect(computeExamRemainingSeconds(end, end)).toBe(0);
    expect(computeExamRemainingSeconds(end, end + 5_000)).toBe(0);
    expect(computeExamRemainingSeconds(Number.NaN, end)).toBe(0);
  });

  it("formats MM:SS clock strings cleanly", () => {
    expect(formatExamClockMMSS(1800)).toBe("30:00");
    expect(formatExamClockMMSS(900)).toBe("15:00");
    expect(formatExamClockMMSS(720)).toBe("12:00");
    expect(formatExamClockMMSS(480)).toBe("08:00");
    expect(formatExamClockMMSS(65)).toBe("01:05");
    expect(formatExamClockMMSS(0)).toBe("00:00");
    expect(formatExamClockMMSS(-12)).toBe("00:00");
  });

  it("maps urgency levels at exact threshold boundaries", () => {
    expect(getExamUrgencyLevel(121)).toBe("normal");
    expect(getExamUrgencyLevel(120)).toBe("warning");
    expect(getExamUrgencyLevel(31)).toBe("warning");
    expect(getExamUrgencyLevel(30)).toBe("critical");
    expect(getExamUrgencyLevel(0)).toBe("critical");
    expect(getExamUrgencyLevel(-5)).toBe("critical");
  });
});
