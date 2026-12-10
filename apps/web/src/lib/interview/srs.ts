import {
  INTERVIEW_CATEGORIES,
  type StarterInterviewCard,
} from "@/data/interview-cards";
import type {
  InterviewCardDoc,
  InterviewCardStatus,
  InterviewCategory,
} from "@/types/domain";

export type InterviewSrsRating = "again" | "good" | "easy";

export const MAX_INTERVIEW_QUESTION_LEN = 600;
export const MAX_INTERVIEW_ANSWER_LEN = 4000;
export const MAX_INTERVIEW_KEY_POINTS = 8;
export const MAX_INTERVIEW_KEY_POINT_LEN = 200;

const MAX_DOC_ID_LEN = 128;
const MAX_SRS_COUNT = 100_000;
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const TEN_MINUTES_MS = 10 * MINUTE_MS;
const ONE_DAY_MS = 1 * DAY_MS;
const THREE_DAYS_MS = 3 * DAY_MS;
const SEVEN_DAYS_MS = 7 * DAY_MS;
const FOURTEEN_DAYS_MS = 14 * DAY_MS;

const VALID_CATEGORIES = new Set<string>(INTERVIEW_CATEGORIES);
const VALID_STATUSES = new Set<string>(["new", "learning", "mastered"]);

function clampCount(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.min(MAX_SRS_COUNT, Math.floor(value));
}

function sanitizeEpochMs(value: unknown, fallback = 0): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return fallback;
  }
  return Math.round(value);
}

function sanitizeStatus(value: unknown): InterviewCardStatus {
  if (typeof value === "string" && VALID_STATUSES.has(value)) {
    return value as InterviewCardStatus;
  }
  return "new";
}

function isValidCategory(value: unknown): value is InterviewCategory {
  return typeof value === "string" && VALID_CATEGORIES.has(value);
}

function sanitizeRequiredText(
  raw: unknown,
  maxLen: number,
  fallback: string
): string {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) {
    return fallback.slice(0, maxLen);
  }
  return trimmed.slice(0, maxLen);
}

/**
 * Normalizes a raw keyPoints value into a bounded array of non-empty strings.
 */
export function sanitizeInterviewKeyPoints(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    result.push(trimmed.slice(0, MAX_INTERVIEW_KEY_POINT_LEN));
    if (result.length >= MAX_INTERVIEW_KEY_POINTS) break;
  }
  return result;
}

/**
 * Converts a static starter card into a default unreviewed InterviewCardDoc.
 */
export function toDefaultInterviewCardDoc(
  starter: StarterInterviewCard,
  nowMs = 0
): InterviewCardDoc {
  const safeNow = sanitizeEpochMs(nowMs, 0);
  return {
    id: starter.id.trim().slice(0, MAX_DOC_ID_LEN),
    category: starter.category,
    question: sanitizeRequiredText(
      starter.question,
      MAX_INTERVIEW_QUESTION_LEN,
      "Câu hỏi phỏng vấn"
    ),
    answer: sanitizeRequiredText(
      starter.answer,
      MAX_INTERVIEW_ANSWER_LEN,
      "Nội dung trả lời"
    ),
    keyPoints: sanitizeInterviewKeyPoints(starter.keyPoints),
    isCustom: false,
    status: "new",
    correctCount: 0,
    wrongCount: 0,
    nextReviewAt: 0,
    lastReviewedAt: 0,
    createdAt: safeNow,
    updatedAt: safeNow,
  };
}

/**
 * Computes the next spaced-repetition review state for an interview flashcard.
 * Preserves an existing createdAt > 0 so Firestore immutable field checks pass on updates.
 */
export function scheduleInterviewCardReview(
  card: InterviewCardDoc,
  rating: InterviewSrsRating,
  nowMs: number
): InterviewCardDoc {
  const safeNow = sanitizeEpochMs(nowMs, 0);
  const prevCorrect = clampCount(card.correctCount);
  const prevWrong = clampCount(card.wrongCount);
  const preservedCreatedAt =
    typeof card.createdAt === "number" &&
    Number.isFinite(card.createdAt) &&
    card.createdAt > 0
      ? Math.round(card.createdAt)
      : safeNow;

  let status: InterviewCardStatus;
  let correctCount = prevCorrect;
  let wrongCount = prevWrong;
  let nextReviewAt: number;

  if (rating === "again") {
    status = "learning";
    wrongCount = clampCount(prevWrong + 1);
    nextReviewAt = safeNow + TEN_MINUTES_MS;
  } else if (rating === "easy") {
    const alreadyMastered = card.status === "mastered";
    status = "mastered";
    correctCount = clampCount(prevCorrect + 1);
    nextReviewAt =
      safeNow + (alreadyMastered ? FOURTEEN_DAYS_MS : SEVEN_DAYS_MS);
  } else {
    const prevWasAgain =
      prevWrong > 0 &&
      card.nextReviewAt - card.lastReviewedAt === TEN_MINUTES_MS;
    const alreadyMastered = card.status === "mastered";
    const hasPriorGoodStreak =
      card.status === "learning" && prevCorrect >= 1 && !prevWasAgain;

    correctCount = clampCount(prevCorrect + 1);
    if (alreadyMastered || hasPriorGoodStreak) {
      status = "mastered";
      nextReviewAt = safeNow + THREE_DAYS_MS;
    } else {
      status = "learning";
      nextReviewAt = safeNow + ONE_DAY_MS;
    }
  }

  return {
    id: card.id,
    category: card.category,
    question: card.question,
    answer: card.answer,
    keyPoints: [...card.keyPoints],
    isCustom: Boolean(card.isCustom),
    status,
    correctCount,
    wrongCount,
    nextReviewAt,
    lastReviewedAt: safeNow,
    createdAt: preservedCreatedAt,
    updatedAt: safeNow,
  };
}

/**
 * Counts interview cards that are new or whose nextReviewAt is due at or before nowMs.
 */
export function countDueInterviewCards(
  cards: readonly InterviewCardDoc[],
  nowMs: number
): number {
  const safeNow = sanitizeEpochMs(nowMs, 0);
  let count = 0;
  for (const card of cards) {
    if (card.status === "new" || card.nextReviewAt <= safeNow) {
      count += 1;
    }
  }
  return count;
}

/**
 * Orders interview cards for review:
 * due non-new (nextReviewAt asc) -> learning future -> new -> mastered future.
 */
export function selectInterviewQueue(
  cards: readonly InterviewCardDoc[],
  nowMs: number
): InterviewCardDoc[] {
  const safeNow = sanitizeEpochMs(nowMs, 0);

  const dueItems: Array<{ card: InterviewCardDoc; index: number }> = [];
  const learningItems: Array<{ card: InterviewCardDoc; index: number }> = [];
  const newItems: InterviewCardDoc[] = [];
  const masteredItems: Array<{ card: InterviewCardDoc; index: number }> = [];

  cards.forEach((card, index) => {
    if (card.status === "new") {
      newItems.push(card);
      return;
    }
    if (card.nextReviewAt <= safeNow) {
      dueItems.push({ card, index });
      return;
    }
    if (card.status === "learning") {
      learningItems.push({ card, index });
      return;
    }
    masteredItems.push({ card, index });
  });

  const byDueAsc = (
    a: { card: InterviewCardDoc; index: number },
    b: { card: InterviewCardDoc; index: number }
  ): number =>
    a.card.nextReviewAt - b.card.nextReviewAt || a.index - b.index;

  dueItems.sort(byDueAsc);
  learningItems.sort(byDueAsc);
  masteredItems.sort(byDueAsc);

  return [
    ...dueItems.map((item) => item.card),
    ...learningItems.map((item) => item.card),
    ...newItems,
    ...masteredItems.map((item) => item.card),
  ];
}

/**
 * Merges static starter cards with persisted Firestore docs, then appends custom cards
 * ordered newest createdAt first.
 */
export function mergeInterviewCards(
  starters: readonly StarterInterviewCard[],
  persisted: readonly InterviewCardDoc[]
): InterviewCardDoc[] {
  const persistedById = new Map<string, InterviewCardDoc>();
  for (const doc of persisted) {
    persistedById.set(doc.id, doc);
  }

  const starterIds = new Set<string>();
  const merged: InterviewCardDoc[] = [];

  for (const starter of starters) {
    starterIds.add(starter.id);
    const existing = persistedById.get(starter.id);
    if (existing) {
      merged.push({
        ...existing,
        isCustom: existing.isCustom === true,
      });
    } else {
      merged.push(toDefaultInterviewCardDoc(starter, 0));
    }
  }

  const customCards: InterviewCardDoc[] = [];
  for (const doc of persistedById.values()) {
    if (!starterIds.has(doc.id)) {
      customCards.push(doc);
    }
  }

  customCards.sort(
    (a, b) => b.createdAt - a.createdAt || b.updatedAt - a.updatedAt
  );

  return [...merged, ...customCards];
}

/**
 * Validates and normalizes a raw Firestore interview card snapshot.
 * Returns null if required fields (id, category, non-empty question/answer) are invalid.
 */
export function normalizeInterviewCardDoc(
  docId: string,
  raw: Record<string, unknown>
): InterviewCardDoc | null {
  const id = typeof docId === "string" ? docId.trim() : "";
  if (!id || id.length > MAX_DOC_ID_LEN) {
    return null;
  }
  if (!raw || typeof raw !== "object") {
    return null;
  }
  if (!isValidCategory(raw.category)) {
    return null;
  }

  const question = typeof raw.question === "string" ? raw.question.trim() : "";
  const answer = typeof raw.answer === "string" ? raw.answer.trim() : "";
  if (!question || !answer) {
    return null;
  }

  return {
    id,
    category: raw.category,
    question: question.slice(0, MAX_INTERVIEW_QUESTION_LEN),
    answer: answer.slice(0, MAX_INTERVIEW_ANSWER_LEN),
    keyPoints: sanitizeInterviewKeyPoints(raw.keyPoints),
    isCustom: raw.isCustom === true,
    status: sanitizeStatus(raw.status),
    correctCount: clampCount(raw.correctCount),
    wrongCount: clampCount(raw.wrongCount),
    nextReviewAt: sanitizeEpochMs(raw.nextReviewAt, 0),
    lastReviewedAt: sanitizeEpochMs(raw.lastReviewedAt, 0),
    createdAt: sanitizeEpochMs(raw.createdAt, 0),
    updatedAt: sanitizeEpochMs(raw.updatedAt, 0),
  };
}

/**
 * Produces a strictly sanitized 13-field payload matching `isValidInterviewCard`
 * in `firebase/firestore.rules`.
 */
export function buildInterviewCardFirestorePayload(
  card: InterviewCardDoc
): InterviewCardDoc {
  const id = sanitizeRequiredText(card.id, MAX_DOC_ID_LEN, "iv-card");
  const category: InterviewCategory = isValidCategory(card.category)
    ? card.category
    : "defense";

  return {
    id,
    category,
    question: sanitizeRequiredText(
      card.question,
      MAX_INTERVIEW_QUESTION_LEN,
      "Câu hỏi phỏng vấn"
    ),
    answer: sanitizeRequiredText(
      card.answer,
      MAX_INTERVIEW_ANSWER_LEN,
      "Nội dung trả lời"
    ),
    keyPoints: sanitizeInterviewKeyPoints(card.keyPoints),
    isCustom: Boolean(card.isCustom),
    status: sanitizeStatus(card.status),
    correctCount: clampCount(card.correctCount),
    wrongCount: clampCount(card.wrongCount),
    nextReviewAt: sanitizeEpochMs(card.nextReviewAt, 0),
    lastReviewedAt: sanitizeEpochMs(card.lastReviewedAt, 0),
    createdAt: sanitizeEpochMs(card.createdAt, 0),
    updatedAt: sanitizeEpochMs(card.updatedAt, 0),
  };
}
