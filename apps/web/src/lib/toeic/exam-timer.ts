import type { DiagnosticTestSource } from "@/types/domain";

export type ExamModeKey =
  | "diagnostic_16"
  | "weakness_10"
  | "mock_mini"
  | "mock_half";

export type ExamUrgencyLevel = "normal" | "warning" | "critical";

export interface ExamModePreset {
  mode: ExamModeKey;
  labelVi: string;
  questionCount: number;
  defaultTimeLimitSeconds: number;
  timedByDefault: boolean;
  testSource: DiagnosticTestSource;
}

export const EXAM_MODE_PRESETS: Record<ExamModeKey, ExamModePreset> = {
  diagnostic_16: {
    mode: "diagnostic_16",
    labelVi: "Đánh giá 16 câu",
    questionCount: 16,
    defaultTimeLimitSeconds: 720,
    timedByDefault: false,
    testSource: "baseline",
  },
  weakness_10: {
    mode: "weakness_10",
    labelVi: "Luyện điểm yếu 10 câu",
    questionCount: 10,
    defaultTimeLimitSeconds: 480,
    timedByDefault: true,
    testSource: "weakness",
  },
  mock_mini: {
    mode: "mock_mini",
    labelVi: "Mini Mock 20 câu",
    questionCount: 20,
    defaultTimeLimitSeconds: 900,
    timedByDefault: true,
    testSource: "mock_mini",
  },
  mock_half: {
    mode: "mock_half",
    labelVi: "Half Mock 40 câu",
    questionCount: 40,
    defaultTimeLimitSeconds: 1800,
    timedByDefault: true,
    testSource: "mock_half",
  },
};

/**
 * Computes drift-resistant remaining seconds from an absolute target epoch timestamp.
 */
export function computeExamRemainingSeconds(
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
 * Formats non-negative seconds as zero-padded MM:SS for the exam clock.
 */
export function formatExamClockMMSS(totalSeconds: number): string {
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
 * Classifies remaining exam time into visual urgency tiers (`<= 30s` critical, `<= 120s` warning).
 */
export function getExamUrgencyLevel(
  remainingSeconds: number
): ExamUrgencyLevel {
  const safe = Number.isFinite(remainingSeconds)
    ? Math.max(0, remainingSeconds)
    : 0;
  if (safe <= 30) {
    return "critical";
  }
  if (safe <= 120) {
    return "warning";
  }
  return "normal";
}
