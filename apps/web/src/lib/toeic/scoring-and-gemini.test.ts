import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { DiagnosticQuestion, DiagnosticReport } from "@/types/domain";
import { TOEIC_BASELINE_TEST } from "@/data/toeic-baseline-test";
import { buildFallbackReport, gradeDiagnosticTest } from "./scoring";
import {
  GeminiServiceError,
  analyzeWithGemini,
  generateMiniTestWithGemini,
  handleAnalyzeDiagnosticRequest,
  handleGenerateTestRequest,
  parseGeminiReportJson,
  parseGeneratedTestJson,
} from "./gemini";
import {
  maxDuration as analyzeMaxDuration,
  runtime as analyzeRuntime,
} from "@/app/api/toeic/analyze/route";
import {
  maxDuration as generateTestMaxDuration,
  runtime as generateTestRuntime,
} from "@/app/api/toeic/generate-test/route";
import { AuthError } from "../firebase/admin";

interface ManifestDiagnosticItem {
  id: string;
  subtopic: string;
  audioUrl: string;
  audioScript: string;
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanationVi: string;
}

function loadDiagnosticManifest(): ManifestDiagnosticItem[] {
  const manifestPath = path.resolve(
    process.cwd(),
    "../../scripts/toeic-audio-manifest.json"
  );
  const raw = readFileSync(manifestPath, "utf8");
  const parsed = JSON.parse(raw) as {
    diagnostics: ManifestDiagnosticItem[];
  };
  return parsed.diagnostics;
}

function makeSampleGeneratedQuestions(): DiagnosticQuestion[] {
  const skills: DiagnosticQuestion["skill"][] = [
    "listening",
    "grammar",
    "vocabulary",
    "reading",
  ];
  const list: DiagnosticQuestion[] = [];
  for (const skill of skills) {
    for (let i = 1; i <= 4; i += 1) {
      list.push({
        id: `gen-${skill}-${i}`,
        skill,
        subtopic: `Chủ điểm ${skill} ${i}`,
        prompt: `Sample ${skill} prompt ${i}?`,
        ...(skill === "listening"
          ? { audioScript: `Speaker: Sample generated audio script ${i}.` }
          : {}),
        ...(skill === "reading"
          ? { passage: `Memo ${i}: Internal schedule notice for staff.` }
          : {}),
        options: [
          `Option A ${skill} ${i}`,
          `Option B ${skill} ${i}`,
          `Option C ${skill} ${i}`,
          `Option D ${skill} ${i}`,
        ],
        correctIndex: (i - 1) % 4,
        explanationVi: `Giải thích tiếng Việt cho câu ${skill} ${i}.`,
      });
    }
  }
  return list;
}

function makeSampleReport(): DiagnosticReport {
  return {
    estimatedScore: 650,
    overallSummary:
      "Bạn đạt kết quả khá tốt ở mảng từ vựng và đọc hiểu, cần tăng tốc ở Part 3/4 nghe hiểu.",
    strengths: ["Từ vựng văn phòng đạt 75%", "Ngữ pháp từ loại vững"],
    weaknesses: ["Nghe hiểu hội thoại có nhiễu thông tin"],
    studyPlan: [
      {
        week: 1,
        title: "Củng cố nghe Part 2 & từ vựng cốt lõi",
        focus: "listening",
        dailyMinutes: 30,
        actions: ["Luyện 2 bài nghe Part 2 mỗi ngày", "Ôn 15 từ vựng mốc 600"],
      },
      {
        week: 2,
        title: "Hệ thống ngữ pháp Part 5",
        focus: "grammar",
        dailyMinutes: 30,
        actions: ["Làm 20 câu từ loại và thì động từ"],
      },
      {
        week: 3,
        title: "Tăng tốc nghe Part 3–4",
        focus: "listening",
        dailyMinutes: 35,
        actions: ["Chép chính tả đoạn ngắn bằng lặp A-B"],
      },
      {
        week: 4,
        title: "Tổng ôn đọc hiểu & làm lại mini-test",
        focus: "reading",
        dailyMinutes: 40,
        actions: ["Luyện đọc email nội bộ và kiểm tra lại năng lực"],
      },
    ],
    recommendedTier: 600,
    recommendedFocus: "listening",
  };
}

describe("TOEIC_BASELINE_TEST & manifest parity", () => {
  it("contains 16 unique questions (4 per skill) matching scripts/toeic-audio-manifest.json for diag-l1..diag-l4", () => {
    expect(TOEIC_BASELINE_TEST).toHaveLength(16);

    const ids = new Set(TOEIC_BASELINE_TEST.map((q) => q.id));
    expect(ids.size).toBe(16);

    const counts = {
      listening: 0,
      grammar: 0,
      vocabulary: 0,
      reading: 0,
    };

    for (const q of TOEIC_BASELINE_TEST) {
      counts[q.skill] += 1;
      expect(q.options).toHaveLength(4);
      expect(q.correctIndex).toBeGreaterThanOrEqual(0);
      expect(q.correctIndex).toBeLessThanOrEqual(3);
      expect(q.explanationVi.trim().length).toBeGreaterThan(0);
    }

    expect(counts).toEqual({
      listening: 4,
      grammar: 4,
      vocabulary: 4,
      reading: 4,
    });

    const manifestDiagnostics = loadDiagnosticManifest();
    expect(manifestDiagnostics).toHaveLength(4);

    const listeningQuestions = TOEIC_BASELINE_TEST.filter(
      (q) => q.skill === "listening"
    );
    expect(listeningQuestions.map((q) => q.id)).toEqual([
      "diag-l1",
      "diag-l2",
      "diag-l3",
      "diag-l4",
    ]);

    for (const manifestItem of manifestDiagnostics) {
      const match = listeningQuestions.find((q) => q.id === manifestItem.id);
      expect(match).toBeDefined();
      expect(match?.audioUrl).toBe(manifestItem.audioUrl);
      expect(match?.audioScript).toBe(manifestItem.audioScript);
      expect(match?.prompt).toBe(manifestItem.prompt);
      expect(match?.options).toEqual(manifestItem.options);
      expect(match?.correctIndex).toBe(manifestItem.correctIndex);
      expect(match?.explanationVi).toBe(manifestItem.explanationVi);
      expect(match?.subtopic).toBe(manifestItem.subtopic);
    }
  });
});

describe("gradeDiagnosticTest & buildFallbackReport", () => {
  it("grades 16/16, 0/16, and mixed answers with accurate per-skill scores and bounded estimation", () => {
    const perfectAnswers = Object.fromEntries(
      TOEIC_BASELINE_TEST.map((q) => [q.id, q.correctIndex])
    );
    const perfect = gradeDiagnosticTest(TOEIC_BASELINE_TEST, perfectAnswers);
    expect(perfect.totalCorrect).toBe(16);
    expect(perfect.totalQuestions).toBe(16);
    expect(perfect.estimatedScore).toBeGreaterThanOrEqual(850);
    expect(perfect.estimatedScore).toBeLessThanOrEqual(990);
    expect(perfect.missedItems).toHaveLength(0);
    expect(perfect.skillScores).toEqual({
      listening: { correct: 4, total: 4 },
      grammar: { correct: 4, total: 4 },
      vocabulary: { correct: 4, total: 4 },
      reading: { correct: 4, total: 4 },
    });

    const empty = gradeDiagnosticTest(TOEIC_BASELINE_TEST, {});
    expect(empty.totalCorrect).toBe(0);
    expect(empty.totalQuestions).toBe(16);
    expect(empty.estimatedScore).toBeGreaterThanOrEqual(100);
    expect(empty.estimatedScore).toBeLessThanOrEqual(250);
    expect(empty.missedItems).toHaveLength(16);
    expect(empty.missedItems[0].chosen).toBeNull();

    // Mixed: all 4 listening + 2 grammar + 1 vocabulary + 3 reading = 10/16
    const mixedAnswers: Record<string, number> = {};
    const bySkill = {
      listening: 4,
      grammar: 2,
      vocabulary: 1,
      reading: 3,
    };
    const seen = { listening: 0, grammar: 0, vocabulary: 0, reading: 0 };
    for (const q of TOEIC_BASELINE_TEST) {
      seen[q.skill] += 1;
      if (seen[q.skill] <= bySkill[q.skill]) {
        mixedAnswers[q.id] = q.correctIndex;
      } else {
        mixedAnswers[q.id] = (q.correctIndex + 1) % 4;
      }
    }

    const mixed = gradeDiagnosticTest(TOEIC_BASELINE_TEST, mixedAnswers);
    expect(mixed.totalCorrect).toBe(10);
    expect(mixed.missedItems).toHaveLength(6);
    expect(mixed.skillScores).toEqual({
      listening: { correct: 4, total: 4 },
      grammar: { correct: 2, total: 4 },
      vocabulary: { correct: 1, total: 4 },
      reading: { correct: 3, total: 4 },
    });
  });

  it("builds a complete 4-week deterministic fallback report with valid recommendedTier and focus", () => {
    const graded = gradeDiagnosticTest(TOEIC_BASELINE_TEST, {});
    const fallback = buildFallbackReport(graded, 750);

    expect(fallback.estimatedScore).toBe(graded.estimatedScore);
    expect(fallback.overallSummary.trim().length).toBeGreaterThan(20);
    expect(fallback.strengths.length).toBeGreaterThan(0);
    expect(fallback.weaknesses.length).toBeGreaterThan(0);
    expect(fallback.studyPlan).toHaveLength(4);
    expect(fallback.studyPlan.map((w) => w.week)).toEqual([1, 2, 3, 4]);
    expect([450, 600, 750, 900]).toContain(fallback.recommendedTier);
    expect(["listening", "grammar", "vocabulary", "reading"]).toContain(
      fallback.recommendedFocus
    );

    // Distinct Week 1, 2, 3 skills even when second weakest is vocabulary
    const customAnswers: Record<string, number> = {};
    const targetCorrect = { listening: 0, vocabulary: 1, grammar: 2, reading: 4 };
    const countSeen = { listening: 0, grammar: 0, vocabulary: 0, reading: 0 };
    for (const q of TOEIC_BASELINE_TEST) {
      countSeen[q.skill] += 1;
      customAnswers[q.id] =
        countSeen[q.skill] <= targetCorrect[q.skill]
          ? q.correctIndex
          : (q.correctIndex + 1) % 4;
    }
    const customGraded = gradeDiagnosticTest(TOEIC_BASELINE_TEST, customAnswers);
    const customFallback = buildFallbackReport(customGraded, 750);
    const week1to3Focuses = customFallback.studyPlan.slice(0, 3).map((w) => w.focus);
    expect(new Set(week1to3Focuses).size).toBe(3);
    expect(week1to3Focuses).toEqual(["Nghe hiểu", "Từ vựng", "Ngữ pháp"]);
  });

  it("excludes untested 0/0 skills from weaknesses, strengths, and recommendedFocus on single-skill weakness drills (Review Focus #3)", () => {
    const grammarOnlyQuestions: DiagnosticQuestion[] = Array.from(
      { length: 10 },
      (_, idx) => ({
        id: `weak-g-${idx + 1}`,
        skill: "grammar",
        subtopic: idx < 3 ? "Part 5 — Từ loại" : "Part 5 — Thì động từ",
        prompt: `Sample grammar weakness prompt ${idx + 1}?`,
        options: ["Opt A", "Opt B", "Opt C", "Opt D"],
        correctIndex: 1,
        explanationVi: `Giải thích câu ngữ pháp ${idx + 1}.`,
      })
    );
    const answers: Record<string, number> = {};
    grammarOnlyQuestions.forEach((q, idx) => {
      answers[q.id] = idx < 7 ? q.correctIndex : 0;
    });

    const graded = gradeDiagnosticTest(grammarOnlyQuestions, answers);
    expect(graded.skillScores).toEqual({
      listening: { correct: 0, total: 0 },
      grammar: { correct: 7, total: 10 },
      vocabulary: { correct: 0, total: 0 },
      reading: { correct: 0, total: 0 },
    });

    const report = buildFallbackReport(graded, 750);
    expect(report.recommendedFocus).toBe("grammar");
    expect(report.weaknesses).toHaveLength(1);
    expect(report.weaknesses[0]).toContain("Ngữ pháp");
    expect(report.strengths).toHaveLength(1);
    expect(report.strengths[0]).toContain("Ngữ pháp");

    const joinedInsights = [
      ...report.weaknesses,
      ...report.strengths,
      report.overallSummary,
      ...report.studyPlan.slice(0, 3).map((w) => w.focus),
    ].join(" ");
    expect(joinedInsights).not.toContain("Nghe hiểu");
    expect(joinedInsights).not.toContain("Từ vựng");
    expect(joinedInsights).not.toContain("Đọc hiểu");
    expect(report.studyPlan).toHaveLength(4);

    // Single-skill fallback omits 0..990 band score estimates & gapText from overallSummary & studyPlan[3]
    expect(report.overallSummary).toContain("7/10 câu kỹ năng Ngữ pháp (70%)");
    expect(report.overallSummary).not.toContain(String(graded.estimatedScore));
    expect(report.overallSummary).not.toMatch(/ước lượng|chạm mục tiêu/i);
    expect(report.studyPlan[3]?.actions.join(" ")).not.toContain(
      String(graded.estimatedScore)
    );
    expect(report.studyPlan[3]?.actions.join(" ")).toContain(
      "7/10 câu kỹ năng Ngữ pháp (70%)"
    );

    // Low score (3/10) single-skill fallback still excludes untested skills and avoids "16 câu" / "4 kỹ năng"
    const lowAnswers: Record<string, number> = {};
    grammarOnlyQuestions.forEach((q, idx) => {
      lowAnswers[q.id] = idx < 3 ? q.correctIndex : 0;
    });
    const lowReport = buildFallbackReport(
      gradeDiagnosticTest(grammarOnlyQuestions, lowAnswers),
      750
    );
    expect(lowReport.recommendedFocus).toBe("grammar");
    expect(lowReport.strengths[0]).toContain("Ngữ pháp");
    expect(lowReport.strengths[0]).not.toContain("4 kỹ năng");
    expect(lowReport.weaknesses).toHaveLength(1);

    // Perfect (10/10) single-skill fallback does not fabricate weaknesses for untested 0/0 skills
    const perfectAnswers = Object.fromEntries(
      grammarOnlyQuestions.map((q) => [q.id, q.correctIndex])
    );
    const perfectReport = buildFallbackReport(
      gradeDiagnosticTest(grammarOnlyQuestions, perfectAnswers),
      750
    );
    expect(perfectReport.recommendedFocus).toBe("grammar");
    expect(perfectReport.weaknesses).toHaveLength(1);
    expect(perfectReport.weaknesses[0]).not.toContain("0/0");
  });
});

describe("Gemini JSON parsers & Interactions API resilience (Review Focus #4)", () => {
  it("parses clean and markdown-fenced report JSON and rejects malformed or schema-invalid outputs", () => {
    const sample = makeSampleReport();
    expect(parseGeminiReportJson(JSON.stringify(sample))).toEqual(sample);

    const fenced = "```json\n" + JSON.stringify(sample) + "\n```";
    expect(parseGeminiReportJson(fenced)).toEqual(sample);

    const singleLineFenced = "```json " + JSON.stringify(sample) + "```";
    expect(parseGeminiReportJson(singleLineFenced)).toEqual(sample);

    expect(() => parseGeminiReportJson("not valid json")).toThrow();
    expect(() =>
      parseGeminiReportJson(
        JSON.stringify({ ...sample, recommendedTier: 650 })
      )
    ).toThrow();
    expect(() =>
      parseGeminiReportJson(JSON.stringify({ ...sample, studyPlan: [] }))
    ).toThrow();
  });

  it("validates generated 16-question test JSON with 4 per skill and 4 options each", () => {
    const questions = makeSampleGeneratedQuestions();
    const parsedFromObj = parseGeneratedTestJson(
      JSON.stringify({ questions })
    );
    expect(parsedFromObj).toHaveLength(16);

    const parsedFromFencedArray = parseGeneratedTestJson(
      "```json\n" + JSON.stringify(questions) + "\n```"
    );
    expect(parsedFromFencedArray).toHaveLength(16);

    // Null optional fields (passage/audioScript on non-applicable skills) + single-line fence
    const nullableQuestions = questions.map((q) => ({
      ...q,
      passage: q.skill === "reading" ? q.passage : null,
      audioScript: q.skill === "listening" ? q.audioScript : null,
    }));
    const parsedNullables = parseGeneratedTestJson(
      "```json " + JSON.stringify({ questions: nullableQuestions }) + "```"
    );
    expect(parsedNullables).toHaveLength(16);
    expect(parsedNullables.find((q) => q.skill === "grammar")?.passage).toBeUndefined();
    expect(parsedNullables.find((q) => q.skill === "grammar")?.audioScript).toBeUndefined();

    // Wrong skill balance (15 items) -> rejects
    expect(() =>
      parseGeneratedTestJson(
        JSON.stringify({ questions: questions.slice(0, 15) })
      )
    ).toThrow();

    // Invalid correctIndex -> rejects
    const badIndex = questions.map((q, idx) =>
      idx === 0 ? { ...q, correctIndex: 5 } : q
    );
    expect(() =>
      parseGeneratedTestJson(JSON.stringify({ questions: badIndex }))
    ).toThrow();
  });

  it("calls interactions.create with gemini-4-hydrogen and store: false, and maps 429 & malformed output cleanly", async () => {
    const graded = gradeDiagnosticTest(TOEIC_BASELINE_TEST, {});
    const sample = makeSampleReport();
    const createInteraction = vi.fn(async () => ({
      output_text: JSON.stringify(sample),
    }));

    const report = await analyzeWithGemini(
      { targetScore: 750, graded, previousScore: 550 },
      { createInteraction }
    );
    expect(report).toEqual(sample);
    expect(createInteraction).toHaveBeenCalledTimes(1);
    expect(createInteraction).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "gemini-4-hydrogen",
        store: false,
      })
    );

    // Parameterizes question count in system_instruction (e.g. "40 câu" for Half Mock)
    const halfMockQuestions: DiagnosticQuestion[] = Array.from(
      { length: 40 },
      (_, idx) => ({
        id: `hm-${idx + 1}`,
        skill: (["listening", "grammar", "vocabulary", "reading"] as const)[
          idx % 4
        ],
        subtopic: "Tổng hợp",
        prompt: `Half mock Q${idx + 1}`,
        options: ["A", "B", "C", "D"],
        correctIndex: 0,
        explanationVi: "Giải thích mẫu.",
      })
    );
    const halfMockGraded = gradeDiagnosticTest(halfMockQuestions, {});
    expect(halfMockGraded.totalQuestions).toBe(40);
    await analyzeWithGemini(
      { targetScore: 800, graded: halfMockGraded, previousScore: 650 },
      { createInteraction }
    );
    expect(createInteraction).toHaveBeenLastCalledWith(
      expect.objectContaining({
        system_instruction: expect.stringContaining("40 câu"),
      })
    );

    // Maps HTTP 429 rate-limit errors to GeminiServiceError(429, "RATE_LIMITED")
    const rateLimitedCreate = vi.fn(async () => {
      const err = new Error("429 Too Many Requests") as Error & {
        status?: number;
      };
      err.status = 429;
      throw err;
    });
    await expect(
      analyzeWithGemini(
        { targetScore: 750, graded, previousScore: null },
        { createInteraction: rateLimitedCreate }
      )
    ).rejects.toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
    });

    // Rejects malformed model text output with GeminiServiceError(500, "INVALID_AI_OUTPUT")
    const malformedCreate = vi.fn(async () => ({
      output_text: "{ broken json",
    }));
    await expect(
      analyzeWithGemini(
        { targetScore: 750, graded, previousScore: null },
        { createInteraction: malformedCreate }
      )
    ).rejects.toBeInstanceOf(GeminiServiceError);

    // generateMiniTestWithGemini passes model & store: false and parses 16 questions
    const sampleQs = makeSampleGeneratedQuestions();
    const generateCreate = vi.fn(async () => ({
      output_text: JSON.stringify({ questions: sampleQs }),
    }));
    const generated = await generateMiniTestWithGemini(750, {
      createInteraction: generateCreate,
    });
    expect(generated).toHaveLength(16);
    expect(generateCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "gemini-4-hydrogen",
        store: false,
        generation_config: {
          max_output_tokens: 16384,
        },
      })
    );
  });

  it("enforces auth allowlist, body validation, and 429 status in /api/toeic/analyze and /api/toeic/generate-test handlers", async () => {
    const graded = gradeDiagnosticTest(TOEIC_BASELINE_TEST, {});

    const unauthReq = new Request("http://localhost/api/toeic/analyze", {
      method: "POST",
      body: JSON.stringify({ targetScore: 750, graded }),
    });
    const unauthRes = await handleAnalyzeDiagnosticRequest(unauthReq, {
      verifyRequest: async () => {
        throw new AuthError("Missing token", 401, "UNAUTHORIZED");
      },
    });
    expect(unauthRes.status).toBe(401);

    const badBodyReq = new Request("http://localhost/api/toeic/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetScore: 100, graded }),
    });
    const badBodyRes = await handleAnalyzeDiagnosticRequest(badBodyReq, {
      verifyRequest: async () => ({
        uid: "u1",
        email: "minh@gmail.com",
        isOwner: true,
      }),
    });
    expect(badBodyRes.status).toBe(400);

    const rateLimitReq = new Request("http://localhost/api/toeic/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetScore: 750, graded, previousScore: null }),
    });
    const rateLimitRes = await handleAnalyzeDiagnosticRequest(rateLimitReq, {
      verifyRequest: async () => ({
        uid: "u1",
        email: "minh@gmail.com",
        isOwner: true,
      }),
      createInteraction: async () => {
        const err = new Error("RESOURCE_EXHAUSTED") as Error & {
          status?: number;
        };
        err.status = 429;
        throw err;
      },
    });
    expect(rateLimitRes.status).toBe(429);
    expect(await rateLimitRes.json()).toMatchObject({ code: "RATE_LIMITED" });

    const forbiddenGenReq = new Request(
      "http://localhost/api/toeic/generate-test",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetScore: 750 }),
      }
    );
    const forbiddenGenRes = await handleGenerateTestRequest(forbiddenGenReq, {
      verifyRequest: async () => {
        throw new AuthError("Forbidden", 403, "FORBIDDEN");
      },
    });
    expect(forbiddenGenRes.status).toBe(403);
  });

  it("supports weakness_10 and mock_batch_20 generation modes, accent auto-rotation, Cache-Control: no-store, and 60s route maxDuration", async () => {
    expect(analyzeRuntime).toBe("nodejs");
    expect(analyzeMaxDuration).toBe(60);
    expect(generateTestRuntime).toBe("nodejs");
    expect(generateTestMaxDuration).toBe(60);

    const makeQuestionsForSkill = (
      skill: DiagnosticQuestion["skill"],
      count: number,
      prefix: string,
      withAccent = false
    ): DiagnosticQuestion[] =>
      Array.from({ length: count }, (_, idx) => ({
        id: `${prefix}-${skill}-${idx + 1}`,
        skill,
        subtopic: `Chủ điểm ${skill} ${idx + 1}`,
        prompt: `Sample ${skill} prompt ${idx + 1}?`,
        ...(skill === "listening"
          ? {
              audioScript: `Speaker: Sample generated audio script ${idx + 1}.`,
              ...(withAccent && idx === 0 ? { accent: "CA" as const } : {}),
            }
          : {}),
        ...(skill === "reading"
          ? { passage: `Memo ${idx + 1}: Internal schedule notice for staff.` }
          : {}),
        options: [
          `Option A ${skill} ${idx + 1}`,
          `Option B ${skill} ${idx + 1}`,
          `Option C ${skill} ${idx + 1}`,
          `Option D ${skill} ${idx + 1}`,
        ],
        correctIndex: idx % 4,
        explanationVi: `Giải thích tiếng Việt cho câu ${skill} ${idx + 1}.`,
      }));

    // 1. weakness_10 requires focusSkill and 10 items of that exact skill
    const weaknessListening = makeQuestionsForSkill("listening", 10, "wk", true);
    const parsedWeakness = parseGeneratedTestJson(
      JSON.stringify({ questions: weaknessListening }),
      "weakness_10",
      "listening"
    );
    expect(parsedWeakness).toHaveLength(10);
    expect(parsedWeakness.every((q) => q.skill === "listening")).toBe(true);
    // Preserves explicit CA on item 0, rotates US/UK/AU/CA for items without accent
    expect(parsedWeakness[0].accent).toBe("CA");
    expect(parsedWeakness[1].accent).toBe("UK");
    expect(parsedWeakness[2].accent).toBe("AU");
    expect(parsedWeakness[3].accent).toBe("CA");
    expect(parsedWeakness[4].accent).toBe("US");

    // Rejects wrong skill mix or wrong count in weakness_10
    const mixedWrongWeakness = [
      ...makeQuestionsForSkill("grammar", 9, "wk"),
      ...makeQuestionsForSkill("reading", 1, "wk"),
    ];
    expect(() =>
      parseGeneratedTestJson(
        JSON.stringify({ questions: mixedWrongWeakness }),
        "weakness_10",
        "grammar"
      )
    ).toThrow();
    expect(() =>
      parseGeneratedTestJson(
        JSON.stringify({ questions: weaknessListening.slice(0, 9) }),
        "weakness_10",
        "listening"
      )
    ).toThrow();

    // 2. mock_batch_20 enforces 20 items = 5 per skill and auto-rotates listening accents
    const mockBatch20: DiagnosticQuestion[] = [
      ...makeQuestionsForSkill("listening", 5, "b1"),
      ...makeQuestionsForSkill("grammar", 5, "b1"),
      ...makeQuestionsForSkill("vocabulary", 5, "b1"),
      ...makeQuestionsForSkill("reading", 5, "b1"),
    ];
    const parsedMock = parseGeneratedTestJson(
      JSON.stringify({ questions: mockBatch20 }),
      "mock_batch_20"
    );
    expect(parsedMock).toHaveLength(20);
    expect(
      parsedMock.filter((q) => q.skill === "listening").map((q) => q.accent)
    ).toEqual(["US", "UK", "AU", "CA", "US"]);

    // Rejects imbalanced 20-question set (6 grammar / 4 reading)
    const imbalancedMock = [
      ...makeQuestionsForSkill("listening", 5, "bad"),
      ...makeQuestionsForSkill("grammar", 6, "bad"),
      ...makeQuestionsForSkill("vocabulary", 5, "bad"),
      ...makeQuestionsForSkill("reading", 4, "bad"),
    ];
    expect(() =>
      parseGeneratedTestJson(
        JSON.stringify({ questions: imbalancedMock }),
        "mock_batch_20"
      )
    ).toThrow();

    // 3. generateMiniTestWithGemini forwards weakness_10 & mock_batch_20 options
    const weaknessCreate = vi.fn(async () => ({
      output_text: JSON.stringify({
        questions: makeQuestionsForSkill("grammar", 10, "wg"),
      }),
    }));
    const weaknessQs = await generateMiniTestWithGemini(
      750,
      { createInteraction: weaknessCreate },
      {
        mode: "weakness_10",
        focusSkill: "grammar",
        focusSubtopic: "Part 5 — Từ loại",
      }
    );
    expect(weaknessQs).toHaveLength(10);
    expect(weaknessCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "gemini-4-hydrogen",
        store: false,
        input: expect.stringContaining("Part 5 — Từ loại"),
        generation_config: {
          max_output_tokens: 16384,
        },
      })
    );

    // 4. handleGenerateTestRequest validates focusSkill on weakness_10 and returns Cache-Control: no-store
    const authUser = { uid: "u1", email: "minh@gmail.com", isOwner: true };
    const missingFocusRes = await handleGenerateTestRequest(
      new Request("http://localhost/api/toeic/generate-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetScore: 750, mode: "weakness_10" }),
      }),
      { verifyRequest: async () => authUser }
    );
    expect(missingFocusRes.status).toBe(400);

    const okWeaknessRes = await handleGenerateTestRequest(
      new Request("http://localhost/api/toeic/generate-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetScore: 750,
          mode: "weakness_10",
          focusSkill: "grammar",
          focusSubtopic: "Part 5 — Từ loại",
        }),
      }),
      {
        verifyRequest: async () => authUser,
        createInteraction: weaknessCreate,
      }
    );
    expect(okWeaknessRes.status).toBe(200);
    expect(okWeaknessRes.headers.get("Cache-Control")).toBe("no-store");
    const okWeaknessBody = (await okWeaknessRes.json()) as {
      questions: DiagnosticQuestion[];
    };
    expect(okWeaknessBody.questions).toHaveLength(10);

    const mockCreate = vi.fn(async () => ({
      output_text: JSON.stringify({ questions: mockBatch20 }),
    }));
    const okMockRes = await handleGenerateTestRequest(
      new Request("http://localhost/api/toeic/generate-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetScore: 800,
          mode: "mock_batch_20",
          batchIndex: 2,
        }),
      }),
      {
        verifyRequest: async () => authUser,
        createInteraction: mockCreate,
      }
    );
    expect(okMockRes.status).toBe(200);
    expect(okMockRes.headers.get("Cache-Control")).toBe("no-store");
    const okMockBody = (await okMockRes.json()) as {
      questions: DiagnosticQuestion[];
    };
    expect(okMockBody.questions).toHaveLength(20);
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "gemini-4-hydrogen",
        store: false,
        generation_config: {
          max_output_tokens: 32768,
        },
      })
    );
  });
});
