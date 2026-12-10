import {
  DIAGNOSTIC_SKILLS,
  SKILL_LABELS_VI,
  getSkillAccuracyPercent,
} from "@/lib/toeic/scoring";
import type {
  DiagnosticRecord,
  DiagnosticSkill,
  DiagnosticSkillScore,
  DiagnosticTestSource,
  ToeicMistakeDoc,
} from "@/types/domain";

export interface ScoreTrendPoint {
  id: string;
  dateLabel: string;
  fullDateLabel: string;
  estimatedScore: number;
  totalCorrect: number;
  totalQuestions: number;
  testSource: DiagnosticTestSource;
  sourceLabelVi: string;
  createdAt: number;
}

export interface SkillAnalyticsItem {
  skill: DiagnosticSkill;
  labelVi: string;
  averagePercent: number | null;
  latestPercent: number | null;
  totalCorrect: number;
  totalQuestions: number;
  testedAttempts: number;
}

export interface WeakSubtopicItem {
  skill: DiagnosticSkill;
  subtopic: string;
  missCount: number;
}

export interface ToeicAnalyticsSummary {
  scoreTrend: ScoreTrendPoint[];
  skillBreakdown: SkillAnalyticsItem[];
  weakSubtopics: WeakSubtopicItem[];
  latestScore: number | null;
  bestScore: number | null;
  scoreDelta: number | null;
  totalAttempts: number;
  bandAttempts: number;
  gapToTarget: number | null;
}

const TEST_SOURCE_LABELS_VI: Record<DiagnosticTestSource, string> = {
  baseline: "Đề chuẩn",
  generated: "Đề tạo mới",
  weakness: "Luyện điểm yếu",
  mock_mini: "Mini Mock",
  mock_half: "Half Mock",
};

const FULL_BAND_SOURCES = new Set<DiagnosticTestSource>([
  "baseline",
  "generated",
  "mock_mini",
  "mock_half",
]);

function clampTargetScore(value: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 750;
  }
  return Math.max(450, Math.min(990, Math.round(value)));
}

function formatShortDateVi(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) {
    return "";
  }
  const date = new Date(epochMs);
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}`;
}

function formatDateTimeVi(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) {
    return "";
  }
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(epochMs));
  } catch {
    return formatShortDateVi(epochMs);
  }
}

function normalizeSubtopicDisplay(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

function normalizeSubtopicKey(
  skill: DiagnosticSkill,
  subtopic: string
): string {
  return `${skill}::${normalizeSubtopicDisplay(subtopic).toLowerCase()}`;
}

/**
 * Returns true when `source` represents a 4-skill full-band TOEIC assessment.
 */
export function isFullBandTestSource(source: DiagnosticTestSource): boolean {
  return FULL_BAND_SOURCES.has(source);
}

/**
 * Maps a `DiagnosticTestSource` key to its natural Vietnamese display label.
 */
export function getTestSourceLabelVi(source: DiagnosticTestSource): string {
  return TEST_SOURCE_LABELS_VI[source] ?? "Đề chuẩn";
}

function buildSkillBreakdown(
  chronologicalRecords: readonly DiagnosticRecord[]
): SkillAnalyticsItem[] {
  return DIAGNOSTIC_SKILLS.map((skill) => {
    let totalCorrect = 0;
    let totalQuestions = 0;
    let testedAttempts = 0;
    let latestTestedScore: DiagnosticSkillScore | null = null;

    for (const record of chronologicalRecords) {
      const bucket = record.skillScores?.[skill];
      if (
        !bucket ||
        !Number.isFinite(bucket.total) ||
        Math.floor(bucket.total) <= 0 ||
        !Number.isFinite(bucket.correct)
      ) {
        continue;
      }
      const safeTotal = Math.max(0, Math.round(bucket.total));
      const safeCorrect = Math.max(
        0,
        Math.min(safeTotal, Math.round(bucket.correct))
      );
      totalCorrect += safeCorrect;
      totalQuestions += safeTotal;
      testedAttempts += 1;
      latestTestedScore = { correct: safeCorrect, total: safeTotal };
    }

    return {
      skill,
      labelVi: SKILL_LABELS_VI[skill],
      averagePercent:
        totalQuestions > 0
          ? getSkillAccuracyPercent({
              correct: totalCorrect,
              total: totalQuestions,
            })
          : null,
      latestPercent: latestTestedScore
        ? getSkillAccuracyPercent(latestTestedScore)
        : null,
      totalCorrect,
      totalQuestions,
      testedAttempts,
    };
  });
}

function buildWeakSubtopics(
  chronologicalRecords: readonly DiagnosticRecord[],
  mistakes: readonly ToeicMistakeDoc[]
): WeakSubtopicItem[] {
  interface SubtopicAccumulator {
    skill: DiagnosticSkill;
    subtopic: string;
    recordMisses: number;
    diagnosticMistakeMisses: number;
    listeningMistakeMisses: number;
  }

  const buckets = new Map<string, SubtopicAccumulator>();

  const getOrCreate = (
    skill: DiagnosticSkill,
    rawSubtopic: string
  ): SubtopicAccumulator | null => {
    const display = normalizeSubtopicDisplay(rawSubtopic);
    if (!display) {
      return null;
    }
    const key = normalizeSubtopicKey(skill, display);
    const existing = buckets.get(key);
    if (existing) {
      return existing;
    }
    const created: SubtopicAccumulator = {
      skill,
      subtopic: display,
      recordMisses: 0,
      diagnosticMistakeMisses: 0,
      listeningMistakeMisses: 0,
    };
    buckets.set(key, created);
    return created;
  };

  for (const record of chronologicalRecords) {
    for (const item of record.missedItems ?? []) {
      const acc = getOrCreate(item.skill, item.subtopic);
      if (acc) {
        acc.recordMisses += 1;
      }
    }
  }

  for (const mistake of mistakes) {
    const acc = getOrCreate(mistake.skill, mistake.subtopic);
    if (!acc) {
      continue;
    }
    const misses =
      typeof mistake.wrongCount === "number" &&
      Number.isFinite(mistake.wrongCount)
        ? Math.max(1, Math.trunc(mistake.wrongCount))
        : 1;
    if (mistake.source === "listening") {
      acc.listeningMistakeMisses += misses;
    } else {
      acc.diagnosticMistakeMisses += misses;
    }
  }

  const ranked: WeakSubtopicItem[] = [];
  for (const acc of buckets.values()) {
    const missCount =
      Math.max(acc.recordMisses, acc.diagnosticMistakeMisses) +
      acc.listeningMistakeMisses;
    if (missCount > 0) {
      ranked.push({
        skill: acc.skill,
        subtopic: acc.subtopic,
        missCount,
      });
    }
  }

  return ranked
    .sort(
      (a, b) =>
        b.missCount - a.missCount ||
        DIAGNOSTIC_SKILLS.indexOf(a.skill) - DIAGNOSTIC_SKILLS.indexOf(b.skill) ||
        a.subtopic.localeCompare(b.subtopic, "vi")
    )
    .slice(0, 6);
}

/**
 * Aggregates TOEIC score progression, per-skill accuracy, and top missed subtopics.
 * Single-skill weakness drills are excluded from band score trends and KPIs while included in
 * total attempts, tested skill accuracy, and weak subtopic ranking.
 */
export function buildToeicAnalytics(
  records: readonly DiagnosticRecord[],
  mistakes: readonly ToeicMistakeDoc[],
  targetScore: number
): ToeicAnalyticsSummary {
  const safeTarget = clampTargetScore(targetScore);
  const chronological = [...records].sort(
    (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)
  );

  const bandRecords = chronological.filter((record) =>
    isFullBandTestSource(record.testSource)
  );

  const scoreTrend: ScoreTrendPoint[] = bandRecords.map((record) => ({
    id: record.id,
    dateLabel: formatShortDateVi(record.createdAt),
    fullDateLabel: formatDateTimeVi(record.createdAt),
    estimatedScore: record.estimatedScore,
    totalCorrect: record.totalCorrect,
    totalQuestions: record.totalQuestions,
    testSource: record.testSource,
    sourceLabelVi: getTestSourceLabelVi(record.testSource),
    createdAt: record.createdAt,
  }));

  const latestBand =
    bandRecords.length > 0 ? bandRecords[bandRecords.length - 1] : null;
  const previousBand =
    bandRecords.length >= 2 ? bandRecords[bandRecords.length - 2] : null;

  const latestScore = latestBand ? latestBand.estimatedScore : null;
  const bestScore =
    bandRecords.length > 0
      ? Math.max(...bandRecords.map((record) => record.estimatedScore))
      : null;
  const scoreDelta =
    latestBand && previousBand
      ? latestBand.estimatedScore - previousBand.estimatedScore
      : null;
  const gapToTarget =
    latestScore !== null ? Math.max(0, safeTarget - latestScore) : null;

  return {
    scoreTrend,
    skillBreakdown: buildSkillBreakdown(chronological),
    weakSubtopics: buildWeakSubtopics(chronological, mistakes),
    latestScore,
    bestScore,
    scoreDelta,
    totalAttempts: chronological.length,
    bandAttempts: bandRecords.length,
    gapToTarget,
  };
}
