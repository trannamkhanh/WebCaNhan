import { describe, expect, it } from "vitest";
import type {
  DiagnosticRecord,
  DiagnosticTestSource,
  ToeicMistakeDoc,
} from "@/types/domain";
import {
  buildToeicAnalytics,
  getTestSourceLabelVi,
  isFullBandTestSource,
} from "./analytics";

function makeRecord(overrides: Partial<DiagnosticRecord> = {}): DiagnosticRecord {
  return {
    id: "diag_1",
    targetScore: 750,
    testSource: "baseline",
    estimatedScore: 550,
    skillScores: {
      listening: { correct: 2, total: 4 },
      grammar: { correct: 2, total: 4 },
      vocabulary: { correct: 2, total: 4 },
      reading: { correct: 2, total: 4 },
    },
    totalCorrect: 8,
    totalQuestions: 16,
    missedItems: [],
    aiReport: null,
    aiStatus: "ready",
    createdAt: 1_765_000_000_000,
    ...overrides,
  };
}

function makeMistake(overrides: Partial<ToeicMistakeDoc> = {}): ToeicMistakeDoc {
  return {
    id: "mk_00000001",
    source: "diagnostic",
    skill: "grammar",
    subtopic: "Part 5 — Từ loại",
    prompt: "Sample prompt",
    passage: null,
    audioUrl: null,
    audioScript: null,
    accent: null,
    options: ["A", "B", "C", "D"],
    correctIndex: 0,
    lastChosenIndex: 1,
    explanationVi: "Giải thích mẫu.",
    status: "learning",
    correctStreak: 0,
    wrongCount: 1,
    nextReviewAt: 1_765_000_000_000,
    lastReviewedAt: 1_765_000_000_000,
    createdAt: 1_765_000_000_000,
    updatedAt: 1_765_000_000_000,
    ...overrides,
  };
}

describe("TOEIC progress analytics (Review Focus #3)", () => {
  it("classifies full-band test sources and maps Vietnamese labels", () => {
    const fullBandSources: DiagnosticTestSource[] = [
      "baseline",
      "generated",
      "mock_mini",
      "mock_half",
    ];
    for (const source of fullBandSources) {
      expect(isFullBandTestSource(source)).toBe(true);
    }
    expect(isFullBandTestSource("weakness")).toBe(false);

    expect(getTestSourceLabelVi("baseline")).toBe("Đề chuẩn");
    expect(getTestSourceLabelVi("generated")).toBe("Đề tạo mới");
    expect(getTestSourceLabelVi("weakness")).toBe("Luyện điểm yếu");
    expect(getTestSourceLabelVi("mock_mini")).toBe("Mini Mock");
    expect(getTestSourceLabelVi("mock_half")).toBe("Half Mock");
  });

  it("returns clean null/zero analytics summary when there is no history", () => {
    const summary = buildToeicAnalytics([], [], 750);

    expect(summary.scoreTrend).toEqual([]);
    expect(summary.latestScore).toBeNull();
    expect(summary.bestScore).toBeNull();
    expect(summary.scoreDelta).toBeNull();
    expect(summary.gapToTarget).toBeNull();
    expect(summary.totalAttempts).toBe(0);
    expect(summary.bandAttempts).toBe(0);
    expect(summary.weakSubtopics).toEqual([]);
    expect(summary.skillBreakdown).toHaveLength(4);
    for (const item of summary.skillBreakdown) {
      expect(item.averagePercent).toBeNull();
      expect(item.latestPercent).toBeNull();
      expect(item.totalCorrect).toBe(0);
      expect(item.totalQuestions).toBe(0);
      expect(item.testedAttempts).toBe(0);
    }
  });

  it("excludes weakness drills from scoreTrend, latestScore, bestScore, scoreDelta, and gapToTarget while including them in totalAttempts, tested skill accuracy, and weakSubtopics", () => {
    const t1 = 1_765_000_000_000;
    const t2 = t1 + 86_400_000;
    const t3 = t2 + 86_400_000;

    const baseline = makeRecord({
      id: "diag_base",
      testSource: "baseline",
      estimatedScore: 500,
      skillScores: {
        listening: { correct: 2, total: 4 },
        grammar: { correct: 1, total: 4 },
        vocabulary: { correct: 2, total: 4 },
        reading: { correct: 2, total: 4 },
      },
      totalCorrect: 7,
      totalQuestions: 16,
      missedItems: [
        {
          questionId: "diag-g1",
          skill: "grammar",
          subtopic: "Part 5 — Từ loại",
          chosen: 0,
          correct: 1,
        },
        {
          questionId: "diag-g2",
          skill: "grammar",
          subtopic: "Part 5 — Thì động từ",
          chosen: 2,
          correct: 0,
        },
      ],
      createdAt: t1,
    });

    const mockMini = makeRecord({
      id: "diag_mini",
      testSource: "mock_mini",
      estimatedScore: 630,
      skillScores: {
        listening: { correct: 3, total: 5 },
        grammar: { correct: 3, total: 5 },
        vocabulary: { correct: 3, total: 5 },
        reading: { correct: 3, total: 5 },
      },
      totalCorrect: 12,
      totalQuestions: 20,
      missedItems: [
        {
          questionId: "mini-g1",
          skill: "grammar",
          subtopic: "  part 5 — từ loại ",
          chosen: 1,
          correct: 2,
        },
      ],
      createdAt: t2,
    });

    // Newer high-scoring single-skill weakness drill must NOT inflate band scores
    // and its 0/0 untouched skills must NOT drag listening/vocab/reading down to 0%.
    const weaknessDrill = makeRecord({
      id: "diag_weak",
      testSource: "weakness",
      estimatedScore: 870,
      skillScores: {
        listening: { correct: 0, total: 0 },
        grammar: { correct: 9, total: 10 },
        vocabulary: { correct: 0, total: 0 },
        reading: { correct: 0, total: 0 },
      },
      totalCorrect: 9,
      totalQuestions: 10,
      focusSkill: "grammar",
      focusSubtopic: "Part 5 — Từ loại",
      missedItems: [
        {
          questionId: "weak-g1",
          skill: "grammar",
          subtopic: "PART 5 — TỪ LOẠI",
          chosen: 0,
          correct: 1,
        },
      ],
      createdAt: t3,
    });

    // Pass records unsorted (newest first) to verify chronological sorting
    const summary = buildToeicAnalytics(
      [weaknessDrill, mockMini, baseline],
      [],
      750
    );

    expect(summary.totalAttempts).toBe(3);
    expect(summary.bandAttempts).toBe(2);
    expect(summary.scoreTrend.map((p) => p.id)).toEqual([
      "diag_base",
      "diag_mini",
    ]);
    expect(summary.scoreTrend.map((p) => p.estimatedScore)).toEqual([500, 630]);
    expect(summary.scoreTrend.map((p) => p.sourceLabelVi)).toEqual([
      "Đề chuẩn",
      "Mini Mock",
    ]);

    expect(summary.latestScore).toBe(630);
    expect(summary.bestScore).toBe(630);
    expect(summary.scoreDelta).toBe(130);
    expect(summary.gapToTarget).toBe(120);

    const grammar = summary.skillBreakdown.find((s) => s.skill === "grammar");
    expect(grammar).toEqual({
      skill: "grammar",
      labelVi: "Ngữ pháp",
      averagePercent: 68, // (1 + 3 + 9) / (4 + 5 + 10) = 13/19 = 68%
      latestPercent: 90, // weakness drill 9/10
      totalCorrect: 13,
      totalQuestions: 19,
      testedAttempts: 3,
    });

    const listening = summary.skillBreakdown.find(
      (s) => s.skill === "listening"
    );
    expect(listening).toEqual({
      skill: "listening",
      labelVi: "Nghe hiểu",
      averagePercent: 56, // (2 + 3) / (4 + 5) = 5/9 = 56%
      latestPercent: 60, // mockMini 3/5 (not 0% from weaknessDrill!)
      totalCorrect: 5,
      totalQuestions: 9,
      testedAttempts: 2,
    });

    expect(summary.weakSubtopics).toEqual([
      {
        skill: "grammar",
        subtopic: "Part 5 — Từ loại",
        missCount: 3,
      },
      {
        skill: "grammar",
        subtopic: "Part 5 — Thì động từ",
        missCount: 1,
      },
    ]);
  });

  it("handles weakness-only history cleanly without fabricating band scores or 0% untouched skills", () => {
    const onlyWeakness = makeRecord({
      id: "diag_weak_only",
      testSource: "weakness",
      estimatedScore: 710,
      skillScores: {
        listening: { correct: 0, total: 0 },
        grammar: { correct: 7, total: 10 },
        vocabulary: { correct: 0, total: 0 },
        reading: { correct: 0, total: 0 },
      },
      totalCorrect: 7,
      totalQuestions: 10,
      focusSkill: "grammar",
    });

    const summary = buildToeicAnalytics([onlyWeakness], [], 750);

    expect(summary.scoreTrend).toEqual([]);
    expect(summary.latestScore).toBeNull();
    expect(summary.bestScore).toBeNull();
    expect(summary.scoreDelta).toBeNull();
    expect(summary.gapToTarget).toBeNull();
    expect(summary.bandAttempts).toBe(0);
    expect(summary.totalAttempts).toBe(1);

    const grammar = summary.skillBreakdown.find((s) => s.skill === "grammar");
    expect(grammar?.averagePercent).toBe(70);
    expect(grammar?.latestPercent).toBe(70);
    expect(grammar?.testedAttempts).toBe(1);

    for (const untouched of ["listening", "vocabulary", "reading"] as const) {
      const item = summary.skillBreakdown.find((s) => s.skill === untouched);
      expect(item?.averagePercent).toBeNull();
      expect(item?.latestPercent).toBeNull();
      expect(item?.testedAttempts).toBe(0);
    }
  });

  it("caps weakSubtopics at top 6, deduplicates normalized skill+subtopic, and incorporates listening mistakes", () => {
    const mistakes: ToeicMistakeDoc[] = [
      makeMistake({
        id: "m1",
        source: "listening",
        skill: "listening",
        subtopic: "Part 2 — Hỏi đáp",
        wrongCount: 5,
      }),
      makeMistake({
        id: "m2",
        source: "listening",
        skill: "listening",
        subtopic: "  part 2 — hỏi đáp ",
        wrongCount: 2,
      }),
      makeMistake({
        id: "m3",
        source: "diagnostic",
        skill: "grammar",
        subtopic: "Subtopic A",
        wrongCount: 6,
      }),
      makeMistake({
        id: "m4",
        source: "diagnostic",
        skill: "vocabulary",
        subtopic: "Subtopic A", // Same subtopic text but different skill -> kept separate
        wrongCount: 4,
      }),
      makeMistake({
        id: "m5",
        source: "diagnostic",
        skill: "reading",
        subtopic: "Subtopic C",
        wrongCount: 3,
      }),
      makeMistake({
        id: "m6",
        source: "diagnostic",
        skill: "grammar",
        subtopic: "Subtopic D",
        wrongCount: 2,
      }),
      makeMistake({
        id: "m7",
        source: "diagnostic",
        skill: "reading",
        subtopic: "Subtopic E",
        wrongCount: 2,
      }),
      makeMistake({
        id: "m8",
        source: "diagnostic",
        skill: "vocabulary",
        subtopic: "Subtopic F",
        wrongCount: 1,
      }),
    ];

    const summary = buildToeicAnalytics([], mistakes, 750);

    expect(summary.weakSubtopics).toHaveLength(6);
    expect(summary.weakSubtopics[0]).toEqual({
      skill: "listening",
      subtopic: "Part 2 — Hỏi đáp",
      missCount: 7,
    });
    expect(summary.weakSubtopics[1]).toEqual({
      skill: "grammar",
      subtopic: "Subtopic A",
      missCount: 6,
    });
    expect(summary.weakSubtopics[2]).toEqual({
      skill: "vocabulary",
      subtopic: "Subtopic A",
      missCount: 4,
    });
    expect(
      summary.weakSubtopics.find((s) => s.subtopic === "Subtopic F")
    ).toBeUndefined();
  });

  it("deduplicates overlapping records + diagnostic mistakes while adding listening mistakes and ignoring non-finite/fractional skill buckets", () => {
    const rec = makeRecord({
      id: "diag_combo",
      testSource: "baseline",
      skillScores: {
        listening: { correct: 3, total: 4 },
        grammar: { correct: 1, total: 4 },
        vocabulary: { correct: Number.NaN, total: 0.4 },
        reading: { correct: 2, total: Number.POSITIVE_INFINITY },
      },
      missedItems: [
        {
          questionId: "q-g1",
          skill: "grammar",
          subtopic: "Part 5 — Từ loại",
          chosen: 0,
          correct: 1,
        },
        {
          questionId: "q-g2",
          skill: "grammar",
          subtopic: "Part 5 — Từ loại",
          chosen: 2,
          correct: 1,
        },
      ],
    });

    const mistakes: ToeicMistakeDoc[] = [
      // Diagnostic mistake on same subtopic with wrongCount: 3 (> 2 record misses -> max(2, 3) = 3, NOT 5)
      makeMistake({
        id: "mk_diag_dup",
        source: "diagnostic",
        skill: "grammar",
        subtopic: "  part 5 — từ loại  ",
        wrongCount: 3,
      }),
      // Listening drill mistake on different subtopic adds cleanly
      makeMistake({
        id: "mk_listen_add",
        source: "listening",
        skill: "listening",
        subtopic: "Part 3 — Lịch họp",
        wrongCount: 2,
      }),
    ];

    const summary = buildToeicAnalytics([rec], mistakes, 750);

    expect(summary.weakSubtopics).toEqual([
      {
        skill: "grammar",
        subtopic: "Part 5 — Từ loại",
        missCount: 3,
      },
      {
        skill: "listening",
        subtopic: "Part 3 — Lịch họp",
        missCount: 2,
      },
    ]);

    const vocab = summary.skillBreakdown.find((s) => s.skill === "vocabulary");
    expect(vocab?.averagePercent).toBeNull();
    expect(vocab?.testedAttempts).toBe(0);

    const reading = summary.skillBreakdown.find((s) => s.skill === "reading");
    expect(reading?.averagePercent).toBeNull();
    expect(reading?.testedAttempts).toBe(0);
  });
});
