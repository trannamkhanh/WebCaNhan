import { describe, expect, it } from "vitest";
import { TOEIC_STARTER_VOCAB } from "@/data/toeic-vocab";
import type { VocabProgress, VocabWord } from "@/types/domain";
import {
  buildQuickQuiz,
  countDueToday,
  resolveNearestVocabTier,
  scheduleNextReview,
  selectStudyQueue,
} from "./srs";

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function makeDeterministicRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe("TOEIC starter vocabulary bank", () => {
  it("contains 120 unique authentic words (30 per tier) with complete metadata", () => {
    expect(TOEIC_STARTER_VOCAB).toHaveLength(120);

    const expectedIds: string[] = [];
    for (const tier of [450, 600, 750, 900] as const) {
      const tierWords = TOEIC_STARTER_VOCAB.filter((w) => w.tier === tier);
      expect(tierWords).toHaveLength(30);
      for (let i = 1; i <= 30; i += 1) {
        expectedIds.push(`v${tier}-${String(i).padStart(2, "0")}`);
      }
    }

    const ids = TOEIC_STARTER_VOCAB.map((w) => w.id);
    expect(new Set(ids).size).toBe(120);
    expect(ids).toEqual(expectedIds);

    const uniqueWords = new Set(
      TOEIC_STARTER_VOCAB.map((w) => w.word.trim().toLowerCase())
    );
    expect(uniqueWords.size).toBe(120);

    const uniqueMeanings = new Set(
      TOEIC_STARTER_VOCAB.map((w) => w.meaningVi.trim().toLowerCase())
    );
    expect(uniqueMeanings.size).toBe(120);

    for (const entry of TOEIC_STARTER_VOCAB) {
      expect(entry.word.trim().length).toBeGreaterThan(0);
      expect(entry.ipa.trim().length).toBeGreaterThan(0);
      expect(entry.pos.trim().length).toBeGreaterThan(0);
      expect(entry.meaningVi.trim().length).toBeGreaterThan(0);
      expect(entry.exampleEn.trim().length).toBeGreaterThan(0);
      expect(entry.exampleVi.trim().length).toBeGreaterThan(0);
      expect(entry.topic.trim().length).toBeGreaterThan(0);
    }
  });
});

describe("SRS scheduling and study helpers", () => {
  it("schedules 'again' for 10 minutes, marks learning, and increments wrongCount", () => {
    const now = new Date(2026, 11, 10, 9, 0, 0);
    const res = scheduleNextReview(undefined, "again", now, "v450-01", 450);

    expect(res).toEqual<VocabProgress>({
      wordId: "v450-01",
      tier: 450,
      status: "learning",
      correctCount: 0,
      wrongCount: 1,
      nextReviewAt: now.getTime() + 10 * MINUTE_MS,
      lastReviewedAt: now.getTime(),
    });
  });

  it("schedules 'good' for 1d initially and promotes to mastered + 3d on consecutive good", () => {
    const t0 = new Date(2026, 11, 10, 9, 0, 0);
    const firstGood = scheduleNextReview(undefined, "good", t0, "v600-01", 600);
    expect(firstGood.status).toBe("learning");
    expect(firstGood.correctCount).toBe(1);
    expect(firstGood.wrongCount).toBe(0);
    expect(firstGood.nextReviewAt - t0.getTime()).toBe(1 * DAY_MS);

    const t1 = new Date(t0.getTime() + 1 * DAY_MS);
    const secondGood = scheduleNextReview(firstGood, "good", t1, "v600-01", 600);
    expect(secondGood.status).toBe("mastered");
    expect(secondGood.correctCount).toBe(2);
    expect(secondGood.wrongCount).toBe(0);
    expect(secondGood.nextReviewAt - t1.getTime()).toBe(3 * DAY_MS);
  });

  it("resets consecutive-good promotion when interrupted by 'again'", () => {
    const t0 = new Date(2026, 11, 10, 9, 0, 0);
    const g1 = scheduleNextReview(undefined, "good", t0, "v600-02", 600);
    const a1 = scheduleNextReview(g1, "again", new Date(t0.getTime() + 60_000), "v600-02", 600);
    const t2 = new Date(a1.nextReviewAt);
    const g2 = scheduleNextReview(a1, "good", t2, "v600-02", 600);

    expect(g2.status).toBe("learning");
    expect(g2.correctCount).toBe(2);
    expect(g2.wrongCount).toBe(1);
    expect(g2.nextReviewAt - t2.getTime()).toBe(1 * DAY_MS);

    const t3 = new Date(g2.nextReviewAt);
    const g3 = scheduleNextReview(g2, "good", t3, "v600-02", 600);
    expect(g3.status).toBe("mastered");
    expect(g3.nextReviewAt - t3.getTime()).toBe(3 * DAY_MS);
  });

  it("schedules 'easy' for 7d when not mastered and 14d when already mastered", () => {
    const t0 = new Date(2026, 11, 10, 9, 0, 0);
    const firstEasy = scheduleNextReview(undefined, "easy", t0, "v750-01", 750);
    expect(firstEasy.status).toBe("mastered");
    expect(firstEasy.correctCount).toBe(1);
    expect(firstEasy.nextReviewAt - t0.getTime()).toBe(7 * DAY_MS);

    const t1 = new Date(t0.getTime() + 7 * DAY_MS);
    const secondEasy = scheduleNextReview(firstEasy, "easy", t1, "v750-01", 750);
    expect(secondEasy.status).toBe("mastered");
    expect(secondEasy.correctCount).toBe(2);
    expect(secondEasy.nextReviewAt - t1.getTime()).toBe(14 * DAY_MS);
  });

  it("counts words due today accurately (unseen or nextReviewAt <= now)", () => {
    const now = new Date(2026, 11, 10, 12, 0, 0);
    const nowMs = now.getTime();
    const subset = TOEIC_STARTER_VOCAB.slice(0, 5);

    const progressMap: Record<string, VocabProgress> = {
      [subset[0].id]: {
        wordId: subset[0].id,
        tier: subset[0].tier,
        status: "mastered",
        correctCount: 1,
        wrongCount: 0,
        nextReviewAt: nowMs + 7 * DAY_MS,
        lastReviewedAt: nowMs,
      },
      [subset[1].id]: {
        wordId: subset[1].id,
        tier: subset[1].tier,
        status: "learning",
        correctCount: 0,
        wrongCount: 1,
        nextReviewAt: nowMs - 1000,
        lastReviewedAt: nowMs - 11 * MINUTE_MS,
      },
      [subset[2].id]: {
        wordId: subset[2].id,
        tier: subset[2].tier,
        status: "learning",
        correctCount: 1,
        wrongCount: 0,
        nextReviewAt: nowMs,
        lastReviewedAt: nowMs - DAY_MS,
      },
    };

    // subset[0] is future -> excluded; subset[1], subset[2] due; subset[3], subset[4] unseen -> 4 due
    expect(countDueToday(subset, progressMap, now)).toBe(4);
  });

  it("orders study queue: due/learning first, then unseen, then future mastered", () => {
    const now = new Date(2026, 11, 10, 12, 0, 0);
    const nowMs = now.getTime();
    const sample: VocabWord[] = TOEIC_STARTER_VOCAB.slice(0, 5);
    // 0: future mastered
    // 1: unseen
    // 2: due learning (later due)
    // 3: due learning (earliest due)
    // 4: future learning
    const progressMap: Record<string, VocabProgress> = {
      [sample[0].id]: {
        wordId: sample[0].id,
        tier: sample[0].tier,
        status: "mastered",
        correctCount: 2,
        wrongCount: 0,
        nextReviewAt: nowMs + 5 * DAY_MS,
        lastReviewedAt: nowMs,
      },
      [sample[2].id]: {
        wordId: sample[2].id,
        tier: sample[2].tier,
        status: "learning",
        correctCount: 0,
        wrongCount: 1,
        nextReviewAt: nowMs - 1000,
        lastReviewedAt: nowMs - 12 * MINUTE_MS,
      },
      [sample[3].id]: {
        wordId: sample[3].id,
        tier: sample[3].tier,
        status: "learning",
        correctCount: 1,
        wrongCount: 0,
        nextReviewAt: nowMs - 60_000,
        lastReviewedAt: nowMs - 2 * DAY_MS,
      },
      [sample[4].id]: {
        wordId: sample[4].id,
        tier: sample[4].tier,
        status: "learning",
        correctCount: 1,
        wrongCount: 0,
        nextReviewAt: nowMs + 10 * MINUTE_MS,
        lastReviewedAt: nowMs,
      },
    };

    const queue = selectStudyQueue(sample, progressMap, now);
    expect(queue.map((w) => w.id)).toEqual([
      sample[3].id,
      sample[2].id,
      sample[4].id,
      sample[1].id,
      sample[0].id,
    ]);
  });

  it("builds 10-question quiz (or pool.length if 4..9) with 4 distinct options", () => {
    const rng = makeDeterministicRng(123);
    const pool600 = TOEIC_STARTER_VOCAB.filter((w) => w.tier === 600);
    const quiz10 = buildQuickQuiz(pool600, 10, rng);

    expect(quiz10).toHaveLength(10);
    for (const q of quiz10) {
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options).size).toBe(4);
      expect(q.correctIndex).toBeGreaterThanOrEqual(0);
      expect(q.correctIndex).toBeLessThan(4);
      expect(q.options[q.correctIndex]).toBe(q.word.meaningVi);
    }

    const smallPool = pool600.slice(0, 6);
    const quiz6 = buildQuickQuiz(smallPool, 10, rng);
    expect(quiz6).toHaveLength(6);
    for (const q of quiz6) {
      expect(new Set(q.options).size).toBe(4);
      expect(q.options[q.correctIndex]).toBe(q.word.meaningVi);
    }

    expect(buildQuickQuiz(pool600.slice(0, 3), 10, rng)).toEqual([]);
  });

  it("maps target TOEIC score to nearest vocabulary tier", () => {
    expect(resolveNearestVocabTier(450)).toBe(450);
    expect(resolveNearestVocabTier(500)).toBe(450);
    expect(resolveNearestVocabTier(600)).toBe(600);
    expect(resolveNearestVocabTier(650)).toBe(600);
    expect(resolveNearestVocabTier(700)).toBe(750);
    expect(resolveNearestVocabTier(750)).toBe(750);
    expect(resolveNearestVocabTier(850)).toBe(900);
    expect(resolveNearestVocabTier(990)).toBe(900);
    expect(resolveNearestVocabTier(undefined)).toBe(600);
  });
});
