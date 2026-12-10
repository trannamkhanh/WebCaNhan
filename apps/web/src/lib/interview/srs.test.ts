import { describe, expect, it } from "vitest";
import {
  INTERVIEW_CATEGORIES,
  INTERVIEW_CATEGORY_LABELS_VI,
  STARTER_INTERVIEW_CARDS,
} from "@/data/interview-cards";
import type { InterviewCardDoc, InterviewCategory } from "@/types/domain";
import {
  MAX_INTERVIEW_ANSWER_LEN,
  MAX_INTERVIEW_KEY_POINTS,
  MAX_INTERVIEW_KEY_POINT_LEN,
  MAX_INTERVIEW_QUESTION_LEN,
  buildInterviewCardFirestorePayload,
  countDueInterviewCards,
  mergeInterviewCards,
  normalizeInterviewCardDoc,
  sanitizeInterviewKeyPoints,
  scheduleInterviewCardReview,
  selectInterviewQueue,
  toDefaultInterviewCardDoc,
} from "./srs";

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const EMOJI_REGEX = /[\p{Emoji_Presentation}\p{Extended_Pictographic}]/u;

describe("Starter interview card deck", () => {
  it("contains exactly 20 unique cards covering all 5 categories within Firestore bounds and without emojis", () => {
    expect(INTERVIEW_CATEGORIES).toEqual([
      "defense",
      "architecture",
      "database",
      "frontend_backend",
      "behavioral_en",
    ]);

    for (const cat of INTERVIEW_CATEGORIES) {
      expect(INTERVIEW_CATEGORY_LABELS_VI[cat].trim().length).toBeGreaterThan(0);
    }

    expect(STARTER_INTERVIEW_CARDS).toHaveLength(20);

    const ids = STARTER_INTERVIEW_CARDS.map((card) => card.id);
    expect(new Set(ids).size).toBe(20);

    const countsByCategory: Record<InterviewCategory, number> = {
      defense: 0,
      architecture: 0,
      database: 0,
      frontend_backend: 0,
      behavioral_en: 0,
    };

    for (const card of STARTER_INTERVIEW_CARDS) {
      countsByCategory[card.category] += 1;
      expect(card.id.length).toBeGreaterThanOrEqual(1);
      expect(card.id.length).toBeLessThanOrEqual(128);

      const trimmedQ = card.question.trim();
      const trimmedA = card.answer.trim();
      expect(trimmedQ.length).toBeGreaterThanOrEqual(1);
      expect(trimmedQ.length).toBeLessThanOrEqual(MAX_INTERVIEW_QUESTION_LEN);
      expect(trimmedA.length).toBeGreaterThanOrEqual(1);
      expect(trimmedA.length).toBeLessThanOrEqual(MAX_INTERVIEW_ANSWER_LEN);

      expect(card.keyPoints.length).toBeGreaterThanOrEqual(2);
      expect(card.keyPoints.length).toBeLessThanOrEqual(5);
      expect(card.keyPoints.length).toBeLessThanOrEqual(MAX_INTERVIEW_KEY_POINTS);

      expect(EMOJI_REGEX.test(card.question)).toBe(false);
      expect(EMOJI_REGEX.test(card.answer)).toBe(false);
      for (const kp of card.keyPoints) {
        expect(kp.trim().length).toBeGreaterThan(0);
        expect(kp.trim().length).toBeLessThanOrEqual(MAX_INTERVIEW_KEY_POINT_LEN);
        expect(EMOJI_REGEX.test(kp)).toBe(false);
      }
    }

    expect(countsByCategory).toEqual({
      defense: 5,
      architecture: 4,
      database: 4,
      frontend_backend: 4,
      behavioral_en: 3,
    });
  });
});

describe("Interview SRS scheduling and helpers", () => {
  const sampleStarter = {
    id: "iv-test-1",
    category: "defense" as const,
    question: "Điểm khác biệt của đề tài là gì?",
    answer: "Hệ thống kết hợp đồng bộ ghi chú thời gian thực và nhắc lịch tự động.",
    keyPoints: ["Nêu bài toán thực tế", "Giải pháp kỹ thuật cốt lõi"],
  };

  it("sanitizes keyPoints by trimming, dropping empties, and capping item length and count", () => {
    const longPoint = "x".repeat(250);
    const raw = [
      "  Point one  ",
      "",
      "   ",
      42,
      null,
      longPoint,
      "p3",
      "p4",
      "p5",
      "p6",
      "p7",
      "p8",
      "p9-overflow",
    ];
    const sanitized = sanitizeInterviewKeyPoints(raw);
    expect(sanitized).toHaveLength(MAX_INTERVIEW_KEY_POINTS);
    expect(sanitized[0]).toBe("Point one");
    expect(sanitized[1]).toHaveLength(MAX_INTERVIEW_KEY_POINT_LEN);
    expect(sanitized[7]).toBe("p8");
    expect(sanitizeInterviewKeyPoints("not-an-array")).toEqual([]);
  });

  it("creates default InterviewCardDoc from a starter card", () => {
    const doc = toDefaultInterviewCardDoc(sampleStarter);
    expect(doc).toEqual<InterviewCardDoc>({
      id: "iv-test-1",
      category: "defense",
      question: sampleStarter.question,
      answer: sampleStarter.answer,
      keyPoints: sampleStarter.keyPoints,
      isCustom: false,
      status: "new",
      correctCount: 0,
      wrongCount: 0,
      nextReviewAt: 0,
      lastReviewedAt: 0,
      createdAt: 0,
      updatedAt: 0,
    });
  });

  it("schedules 'again' for 10m, sets learning, increments wrongCount, and sets createdAt when initially 0", () => {
    const base = toDefaultInterviewCardDoc(sampleStarter, 0);
    const t0 = 1_700_000_000_000;
    const res = scheduleInterviewCardReview(base, "again", t0);

    expect(res.status).toBe("learning");
    expect(res.correctCount).toBe(0);
    expect(res.wrongCount).toBe(1);
    expect(res.nextReviewAt).toBe(t0 + 10 * MINUTE_MS);
    expect(res.lastReviewedAt).toBe(t0);
    expect(res.createdAt).toBe(t0);
    expect(res.updatedAt).toBe(t0);
  });

  it("preserves existing createdAt > 0 across subsequent reviews", () => {
    const initialCreatedAt = 1_690_000_000_000;
    const base = toDefaultInterviewCardDoc(sampleStarter, initialCreatedAt);
    const t1 = 1_700_000_000_000;
    const r1 = scheduleInterviewCardReview(base, "good", t1);
    expect(r1.createdAt).toBe(initialCreatedAt);
    expect(r1.updatedAt).toBe(t1);

    const t2 = t1 + 1 * DAY_MS;
    const r2 = scheduleInterviewCardReview(r1, "good", t2);
    expect(r2.createdAt).toBe(initialCreatedAt);
    expect(r2.updatedAt).toBe(t2);
  });

  it("schedules 'good': 1d learning on first pass, 3d mastered on consecutive good, resets after 'again'", () => {
    const base = toDefaultInterviewCardDoc(sampleStarter, 0);
    const t0 = 1_700_000_000_000;

    const g1 = scheduleInterviewCardReview(base, "good", t0);
    expect(g1.status).toBe("learning");
    expect(g1.correctCount).toBe(1);
    expect(g1.wrongCount).toBe(0);
    expect(g1.nextReviewAt - t0).toBe(1 * DAY_MS);

    const t1 = t0 + 1 * DAY_MS;
    const g2 = scheduleInterviewCardReview(g1, "good", t1);
    expect(g2.status).toBe("mastered");
    expect(g2.correctCount).toBe(2);
    expect(g2.nextReviewAt - t1).toBe(3 * DAY_MS);

    // Mastered + good -> stays mastered + 3d
    const t2 = t1 + 3 * DAY_MS;
    const g3 = scheduleInterviewCardReview(g2, "good", t2);
    expect(g3.status).toBe("mastered");
    expect(g3.correctCount).toBe(3);
    expect(g3.nextReviewAt - t2).toBe(3 * DAY_MS);

    // Interruption by 'again' resets consecutive-good promotion
    const tAgain = t2 + 60_000;
    const afterAgain = scheduleInterviewCardReview(g1, "again", tAgain);
    expect(afterAgain.status).toBe("learning");
    expect(afterAgain.wrongCount).toBe(1);

    const tRecover = afterAgain.nextReviewAt;
    const recoverGood = scheduleInterviewCardReview(afterAgain, "good", tRecover);
    expect(recoverGood.status).toBe("learning");
    expect(recoverGood.correctCount).toBe(2);
    expect(recoverGood.nextReviewAt - tRecover).toBe(1 * DAY_MS);

    const tPromote = recoverGood.nextReviewAt;
    const promoted = scheduleInterviewCardReview(recoverGood, "good", tPromote);
    expect(promoted.status).toBe("mastered");
    expect(promoted.nextReviewAt - tPromote).toBe(3 * DAY_MS);
  });

  it("schedules 'easy' for 7d initially and 14d when already mastered, and clamps counts at 100000", () => {
    const base = toDefaultInterviewCardDoc(sampleStarter, 0);
    const t0 = 1_700_000_000_000;

    const e1 = scheduleInterviewCardReview(base, "easy", t0);
    expect(e1.status).toBe("mastered");
    expect(e1.correctCount).toBe(1);
    expect(e1.nextReviewAt - t0).toBe(7 * DAY_MS);

    const t1 = t0 + 7 * DAY_MS;
    const e2 = scheduleInterviewCardReview(e1, "easy", t1);
    expect(e2.status).toBe("mastered");
    expect(e2.correctCount).toBe(2);
    expect(e2.nextReviewAt - t1).toBe(14 * DAY_MS);

    const maxed = scheduleInterviewCardReview(
      { ...e2, correctCount: 100_000, wrongCount: 100_000 },
      "again",
      t1 + 1000
    );
    expect(maxed.wrongCount).toBe(100_000);
    expect(maxed.correctCount).toBe(100_000);
  });

  it("counts due cards accurately (new or nextReviewAt <= nowMs)", () => {
    const nowMs = 1_700_000_000_000;
    const cards: InterviewCardDoc[] = [
      { ...toDefaultInterviewCardDoc(sampleStarter), id: "c-new", status: "new", nextReviewAt: nowMs + DAY_MS },
      { ...toDefaultInterviewCardDoc(sampleStarter), id: "c-due-past", status: "learning", nextReviewAt: nowMs - 1000 },
      { ...toDefaultInterviewCardDoc(sampleStarter), id: "c-due-now", status: "mastered", nextReviewAt: nowMs },
      { ...toDefaultInterviewCardDoc(sampleStarter), id: "c-future-learn", status: "learning", nextReviewAt: nowMs + 1000 },
      { ...toDefaultInterviewCardDoc(sampleStarter), id: "c-future-master", status: "mastered", nextReviewAt: nowMs + DAY_MS },
    ];

    expect(countDueInterviewCards(cards, nowMs)).toBe(3);
  });

  it("orders queue: due non-new (nextReviewAt asc) -> learning future -> new -> mastered future", () => {
    const nowMs = 1_700_000_000_000;
    const cards: InterviewCardDoc[] = [
      { ...toDefaultInterviewCardDoc(sampleStarter), id: "mastered-future", status: "mastered", nextReviewAt: nowMs + 5 * DAY_MS },
      { ...toDefaultInterviewCardDoc(sampleStarter), id: "new-card", status: "new", nextReviewAt: 0 },
      { ...toDefaultInterviewCardDoc(sampleStarter), id: "due-later", status: "learning", nextReviewAt: nowMs - 1000 },
      { ...toDefaultInterviewCardDoc(sampleStarter), id: "learning-future", status: "learning", nextReviewAt: nowMs + 10 * MINUTE_MS },
      { ...toDefaultInterviewCardDoc(sampleStarter), id: "due-earliest", status: "mastered", nextReviewAt: nowMs - 60_000 },
    ];

    const queue = selectInterviewQueue(cards, nowMs);
    expect(queue.map((c) => c.id)).toEqual([
      "due-earliest",
      "due-later",
      "learning-future",
      "new-card",
      "mastered-future",
    ]);
  });

  it("merges starter cards with persisted overrides and appends custom cards newest createdAt first", () => {
    const starters = [
      { ...sampleStarter, id: "s-1", question: "Starter 1" },
      { ...sampleStarter, id: "s-2", question: "Starter 2" },
    ];
    const persisted: InterviewCardDoc[] = [
      {
        ...toDefaultInterviewCardDoc(starters[0], 100),
        status: "learning",
        correctCount: 1,
        isCustom: false,
      },
      {
        ...toDefaultInterviewCardDoc(sampleStarter, 200),
        id: "custom-old",
        question: "Custom Old",
        isCustom: true,
      },
      {
        ...toDefaultInterviewCardDoc(sampleStarter, 500),
        id: "custom-new",
        question: "Custom New",
        isCustom: true,
      },
    ];

    const merged = mergeInterviewCards(starters, persisted);
    expect(merged.map((c) => c.id)).toEqual([
      "s-1",
      "s-2",
      "custom-new",
      "custom-old",
    ]);
    expect(merged[0].status).toBe("learning");
    expect(merged[0].isCustom).toBe(false);
    expect(merged[1].status).toBe("new");
    expect(merged[2].isCustom).toBe(true);
  });

  it("normalizes valid Firestore docs, clamps out-of-range fields, and rejects invalid docs", () => {
    expect(normalizeInterviewCardDoc("", { category: "defense", question: "Q", answer: "A" })).toBeNull();
    expect(normalizeInterviewCardDoc("c1", { category: "invalid", question: "Q", answer: "A" })).toBeNull();
    expect(normalizeInterviewCardDoc("c1", { category: "defense", question: "   ", answer: "A" })).toBeNull();
    expect(normalizeInterviewCardDoc("c1", { category: "defense", question: "Q", answer: "" })).toBeNull();

    const normalized = normalizeInterviewCardDoc("c-norm", {
      category: "database",
      question: `  ${"Q".repeat(700)}  `,
      answer: `  ${"A".repeat(4200)}  `,
      keyPoints: ["  kp1  ", "", "kp2", "kp3", "kp4", "kp5", "kp6", "kp7", "kp8", "kp9"],
      isCustom: "not-bool",
      status: "unknown-status",
      correctCount: 999_999,
      wrongCount: -5,
      nextReviewAt: -100,
      lastReviewedAt: Number.NaN,
      createdAt: 1234.6,
      updatedAt: 5678,
    });

    expect(normalized).not.toBeNull();
    expect(normalized?.id).toBe("c-norm");
    expect(normalized?.question).toHaveLength(MAX_INTERVIEW_QUESTION_LEN);
    expect(normalized?.answer).toHaveLength(MAX_INTERVIEW_ANSWER_LEN);
    expect(normalized?.keyPoints).toHaveLength(MAX_INTERVIEW_KEY_POINTS);
    expect(normalized?.isCustom).toBe(false);
    expect(normalized?.status).toBe("new");
    expect(normalized?.correctCount).toBe(100_000);
    expect(normalized?.wrongCount).toBe(0);
    expect(normalized?.nextReviewAt).toBe(0);
    expect(normalized?.lastReviewedAt).toBe(0);
    expect(normalized?.createdAt).toBe(1235);
    expect(normalized?.updatedAt).toBe(5678);
  });

  it("builds a strict 13-field Firestore payload matching isValidInterviewCard rules", () => {
    const dirtyCard = {
      id: "  iv-custom-1  ",
      category: "architecture" as const,
      question: `  ${"Q".repeat(650)}  `,
      answer: `  ${"A".repeat(4100)}  `,
      keyPoints: ["  one ", "", "x".repeat(250), "3", "4", "5", "6", "7", "8", "9"],
      isCustom: true,
      status: "learning" as const,
      correctCount: 100_500,
      wrongCount: -2,
      nextReviewAt: -50,
      lastReviewedAt: 1_700_000_000_000,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_001_000,
      extraUnexpectedField: "must-be-stripped",
    } as InterviewCardDoc & { extraUnexpectedField: string };

    const payload = buildInterviewCardFirestorePayload(dirtyCard);

    expect(Object.keys(payload).sort()).toEqual([
      "answer",
      "category",
      "correctCount",
      "createdAt",
      "id",
      "isCustom",
      "keyPoints",
      "lastReviewedAt",
      "nextReviewAt",
      "question",
      "status",
      "updatedAt",
      "wrongCount",
    ]);
    expect(payload.id).toBe("iv-custom-1");
    expect(payload.question.length).toBeGreaterThan(0);
    expect(payload.question.length).toBeLessThanOrEqual(600);
    expect(payload.answer.length).toBeGreaterThan(0);
    expect(payload.answer.length).toBeLessThanOrEqual(4000);
    expect(payload.keyPoints.length).toBeLessThanOrEqual(8);
    expect(payload.keyPoints[1].length).toBeLessThanOrEqual(200);
    expect(payload.correctCount).toBe(100_000);
    expect(payload.wrongCount).toBe(0);
    expect(payload.nextReviewAt).toBe(0);
    expect(payload.lastReviewedAt).toBe(1_700_000_000_000);
    expect(payload.createdAt).toBe(1_700_000_000_000);
    expect(payload.updatedAt).toBe(1_700_000_001_000);
  });
});
