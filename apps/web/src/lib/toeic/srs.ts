import type { VocabProgress, VocabTier, VocabWord } from "@/types/domain";

export type SrsRating = "again" | "good" | "easy";

export interface QuickQuizQuestion {
  word: VocabWord;
  options: [string, string, string, string];
  correctIndex: number;
}

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const TEN_MINUTES_MS = 10 * MINUTE_MS;
const ONE_DAY_MS = 1 * DAY_MS;
const THREE_DAYS_MS = 3 * DAY_MS;
const SEVEN_DAYS_MS = 7 * DAY_MS;
const FOURTEEN_DAYS_MS = 14 * DAY_MS;
const MAX_SRS_COUNT = 100_000;

const TIER_CHOICES: readonly VocabTier[] = [450, 600, 750, 900];

function clampCount(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.min(MAX_SRS_COUNT, Math.floor(value));
}

function shuffleWithRng<T>(items: readonly T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const raw = rng();
    const bounded = Number.isFinite(raw) ? Math.min(0.999999999, Math.max(0, raw)) : 0;
    const j = Math.floor(bounded * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Computes the next spaced-repetition review state for a vocabulary card.
 */
export function scheduleNextReview(
  prev: VocabProgress | undefined,
  rating: SrsRating,
  now: Date,
  wordId: string,
  tier: VocabTier
): VocabProgress {
  const nowMs = now.getTime();
  const prevCorrect = prev ? clampCount(prev.correctCount) : 0;
  const prevWrong = prev ? clampCount(prev.wrongCount) : 0;

  if (rating === "again") {
    return {
      wordId,
      tier,
      status: "learning",
      correctCount: prevCorrect,
      wrongCount: clampCount(prevWrong + 1),
      nextReviewAt: nowMs + TEN_MINUTES_MS,
      lastReviewedAt: nowMs,
    };
  }

  if (rating === "easy") {
    const alreadyMastered = prev?.status === "mastered";
    return {
      wordId,
      tier,
      status: "mastered",
      correctCount: clampCount(prevCorrect + 1),
      wrongCount: prevWrong,
      nextReviewAt: nowMs + (alreadyMastered ? FOURTEEN_DAYS_MS : SEVEN_DAYS_MS),
      lastReviewedAt: nowMs,
    };
  }

  // rating === "good"
  const prevWasAgain = Boolean(
    prev &&
      prev.wrongCount > 0 &&
      prev.nextReviewAt - prev.lastReviewedAt === TEN_MINUTES_MS
  );
  const nextCorrect = clampCount(prevCorrect + 1);
  const alreadyMastered = prev?.status === "mastered";
  const hasPriorGoodStreak =
    prev?.status === "learning" && prevCorrect >= 1 && !prevWasAgain;

  if (alreadyMastered || hasPriorGoodStreak) {
    return {
      wordId,
      tier,
      status: "mastered",
      correctCount: nextCorrect,
      wrongCount: prevWrong,
      nextReviewAt: nowMs + THREE_DAYS_MS,
      lastReviewedAt: nowMs,
    };
  }

  return {
    wordId,
    tier,
    status: "learning",
    correctCount: nextCorrect,
    wrongCount: prevWrong,
    nextReviewAt: nowMs + ONE_DAY_MS,
    lastReviewedAt: nowMs,
  };
}

/**
 * Counts words that are unseen or have nextReviewAt <= now.
 */
export function countDueToday(
  words: VocabWord[],
  progressMap: Record<string, VocabProgress>,
  now: Date
): number {
  const nowMs = now.getTime();
  let due = 0;
  for (const word of words) {
    const progress = progressMap[word.id];
    if (!progress || progress.nextReviewAt <= nowMs) {
      due += 1;
    }
  }
  return due;
}

/**
 * Orders words for study: due words first, then learning words, then unseen words, then mastered words.
 */
export function selectStudyQueue(
  words: VocabWord[],
  progressMap: Record<string, VocabProgress>,
  now: Date
): VocabWord[] {
  const nowMs = now.getTime();

  const dueItems: Array<{ word: VocabWord; nextReviewAt: number; index: number }> = [];
  const learningItems: Array<{ word: VocabWord; nextReviewAt: number; index: number }> = [];
  const unseenItems: VocabWord[] = [];
  const masteredItems: Array<{ word: VocabWord; nextReviewAt: number; index: number }> = [];

  words.forEach((word, index) => {
    const prog = progressMap[word.id];
    if (!prog || prog.status === "new") {
      unseenItems.push(word);
      return;
    }
    if (prog.nextReviewAt <= nowMs) {
      dueItems.push({ word, nextReviewAt: prog.nextReviewAt, index });
      return;
    }
    if (prog.status === "learning") {
      learningItems.push({ word, nextReviewAt: prog.nextReviewAt, index });
      return;
    }
    masteredItems.push({ word, nextReviewAt: prog.nextReviewAt, index });
  });

  dueItems.sort((a, b) => a.nextReviewAt - b.nextReviewAt || a.index - b.index);
  learningItems.sort((a, b) => a.nextReviewAt - b.nextReviewAt || a.index - b.index);
  masteredItems.sort((a, b) => a.nextReviewAt - b.nextReviewAt || a.index - b.index);

  return [
    ...dueItems.map((item) => item.word),
    ...learningItems.map((item) => item.word),
    ...unseenItems,
    ...masteredItems.map((item) => item.word),
  ];
}

/**
 * Builds up to `count` multiple-choice questions (4 distinct meanings per question).
 * Returns an empty array if fewer than 4 distinct meanings exist in `pool`.
 */
export function buildQuickQuiz(
  pool: VocabWord[],
  count = 10,
  rng: () => number = Math.random
): QuickQuizQuestion[] {
  if (count <= 0 || pool.length < 4) {
    return [];
  }

  const distinctMeanings = Array.from(
    new Set(
      pool
        .map((w) => w.meaningVi.trim())
        .filter((meaning) => meaning.length > 0)
    )
  );

  if (distinctMeanings.length < 4) {
    return [];
  }

  const eligibleWords = pool.filter((w) => w.meaningVi.trim().length > 0);
  const shuffledWords = shuffleWithRng(eligibleWords, rng);
  const targetLength = Math.min(count, shuffledWords.length);

  const questions: QuickQuizQuestion[] = [];
  for (let i = 0; i < targetLength; i += 1) {
    const word = shuffledWords[i];
    const correctMeaning = word.meaningVi.trim();
    const distractors = shuffleWithRng(
      distinctMeanings.filter((m) => m !== correctMeaning),
      rng
    ).slice(0, 3);

    if (distractors.length < 3) {
      continue;
    }

    const options = shuffleWithRng(
      [correctMeaning, ...distractors],
      rng
    ) as [string, string, string, string];
    const correctIndex = options.indexOf(correctMeaning);

    questions.push({
      word,
      options,
      correctIndex,
    });
  }

  return questions;
}

/**
 * Maps a TOEIC target score (450..990) to the nearest vocabulary tier.
 */
export function resolveNearestVocabTier(
  targetScore: number | null | undefined
): VocabTier {
  if (typeof targetScore !== "number" || !Number.isFinite(targetScore)) {
    return 600;
  }

  let nearest: VocabTier = TIER_CHOICES[0];
  let bestDistance = Math.abs(targetScore - nearest);

  for (const tier of TIER_CHOICES) {
    const distance = Math.abs(targetScore - tier);
    if (distance < bestDistance) {
      bestDistance = distance;
      nearest = tier;
    }
  }

  return nearest;
}
