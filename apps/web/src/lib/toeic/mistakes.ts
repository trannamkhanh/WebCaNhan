import { doc, writeBatch } from "firebase/firestore";
import { getFirestoreDb } from "@/lib/firebase/client";
import type {
  DiagnosticQuestion,
  DiagnosticSkill,
  ListeningDrill,
  ListeningQuestion,
  MistakeSource,
  MistakeStatus,
  ToeicAccent,
  ToeicMistakeDoc,
} from "@/types/domain";

export type MistakeReviewRating = "again" | "good";

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const TEN_MINUTES_MS = 10 * MINUTE_MS;
const ONE_DAY_MS = 1 * DAY_MS;
const THREE_DAYS_MS = 3 * DAY_MS;
const SEVEN_DAYS_MS = 7 * DAY_MS;
const FOURTEEN_DAYS_MS = 14 * DAY_MS;

const BATCH_CHUNK_SIZE = 100;
const MAX_COUNT = 1000;

const VALID_SKILLS = new Set<DiagnosticSkill>([
  "listening",
  "grammar",
  "vocabulary",
  "reading",
]);
const VALID_ACCENTS = new Set<ToeicAccent>(["US", "UK", "AU", "CA"]);

function sanitizeEpochMs(value: number | undefined, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, Math.round(value));
}

function clampStreak(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.min(MAX_COUNT, Math.trunc(value));
}

function clampWrongCount(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1) {
    return 1;
  }
  return Math.min(MAX_COUNT, Math.trunc(value));
}

function sanitizeChoiceIndex(value: number | undefined, fallback = 0): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  const rounded = Math.trunc(value);
  if (rounded < 0) return 0;
  if (rounded > 3) return 3;
  return rounded;
}

function sanitizeOptionalChoiceIndex(
  value: number | null | undefined
): number | null {
  if (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 3
  ) {
    return value;
  }
  return null;
}

function sanitizeRequiredText(
  raw: string | null | undefined,
  maxLen: number,
  fallback: string
): string {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) {
    return fallback.slice(0, maxLen);
  }
  return trimmed.slice(0, maxLen);
}

function sanitizeOptionalText(
  raw: string | null | undefined,
  maxLen: number
): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  return trimmed.slice(0, maxLen);
}

function sanitizeAudioUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) {
    return null;
  }
  if (trimmed.startsWith("/audio/") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  return null;
}

function sanitizeAccent(raw: string | null | undefined): ToeicAccent | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim().toUpperCase();
  if (VALID_ACCENTS.has(trimmed as ToeicAccent)) {
    return trimmed as ToeicAccent;
  }
  const tokens = trimmed.split(/[\s·,|/]+/);
  for (const token of tokens) {
    if (VALID_ACCENTS.has(token as ToeicAccent)) {
      return token as ToeicAccent;
    }
  }
  return null;
}

function sanitizeOptions(
  raw: readonly string[] | undefined
): [string, string, string, string] {
  const list = Array.isArray(raw) ? raw : [];
  const normalized: string[] = [];
  for (let i = 0; i < 4; i += 1) {
    const val = list[i];
    normalized.push(typeof val === "string" ? val.trim().slice(0, 500) : "");
  }
  return [normalized[0], normalized[1], normalized[2], normalized[3]];
}

function sanitizeDocId(
  rawId: string | undefined,
  source: MistakeSource,
  prompt: string
): string {
  const cleaned = (typeof rawId === "string" ? rawId : "")
    .replace(/\//g, "_")
    .trim()
    .slice(0, 128);
  return cleaned || buildMistakeId(source, "item", prompt);
}

function sanitizeMistakeForFirestore(
  mistake: ToeicMistakeDoc
): ToeicMistakeDoc {
  const source: MistakeSource =
    mistake.source === "listening" ? "listening" : "diagnostic";
  const skill: DiagnosticSkill = VALID_SKILLS.has(mistake.skill)
    ? mistake.skill
    : "grammar";
  const prompt = sanitizeRequiredText(
    mistake.prompt,
    1000,
    "Câu hỏi luyện tập TOEIC"
  );
  const id = sanitizeDocId(mistake.id, source, prompt);
  const status: MistakeStatus =
    mistake.status === "mastered" ? "mastered" : "learning";
  const fallbackNow = Date.now();
  const createdAt = sanitizeEpochMs(mistake.createdAt, fallbackNow);
  const updatedAt = sanitizeEpochMs(mistake.updatedAt, createdAt);
  const lastReviewedAt = sanitizeEpochMs(mistake.lastReviewedAt, updatedAt);
  const nextReviewAt = sanitizeEpochMs(mistake.nextReviewAt, updatedAt);

  return {
    id,
    source,
    skill,
    subtopic: sanitizeRequiredText(mistake.subtopic, 160, "Tổng hợp"),
    prompt,
    passage: sanitizeOptionalText(mistake.passage, 4000),
    audioUrl: sanitizeAudioUrl(mistake.audioUrl),
    audioScript: sanitizeOptionalText(mistake.audioScript, 3000),
    accent: sanitizeAccent(mistake.accent),
    options: sanitizeOptions(mistake.options),
    correctIndex: sanitizeChoiceIndex(mistake.correctIndex, 0),
    lastChosenIndex: sanitizeOptionalChoiceIndex(mistake.lastChosenIndex),
    explanationVi: sanitizeRequiredText(
      mistake.explanationVi,
      1500,
      "Xem lại đáp án đúng và giải thích trọng tâm câu hỏi."
    ),
    status,
    correctStreak: clampStreak(mistake.correctStreak),
    wrongCount: clampWrongCount(mistake.wrongCount),
    nextReviewAt,
    lastReviewedAt,
    createdAt,
    updatedAt,
  };
}

function buildCapturedMistake(
  params: {
    source: MistakeSource;
    questionId: string;
    skill: DiagnosticSkill;
    subtopic: string;
    prompt: string;
    passage: string | null;
    audioUrl: string | null;
    audioScript: string | null;
    accent: ToeicAccent | null;
    options: readonly string[];
    correctIndex: number;
    chosenIndex: number | null;
    explanationVi: string;
  },
  existing: ToeicMistakeDoc | undefined,
  nowMs: number
): ToeicMistakeDoc {
  const safeNow = sanitizeEpochMs(nowMs, Date.now());
  const id = buildMistakeId(params.source, params.questionId, params.prompt);
  const createdAt = existing
    ? sanitizeEpochMs(existing.createdAt, safeNow)
    : safeNow;
  const wrongCount = existing
    ? clampWrongCount(clampWrongCount(existing.wrongCount) + 1)
    : 1;

  return sanitizeMistakeForFirestore({
    id,
    source: params.source,
    skill: params.skill,
    subtopic: params.subtopic,
    prompt: params.prompt,
    passage: params.passage,
    audioUrl: params.audioUrl,
    audioScript: params.audioScript,
    accent: params.accent,
    options: sanitizeOptions(params.options),
    correctIndex: params.correctIndex,
    lastChosenIndex: params.chosenIndex,
    explanationVi: params.explanationVi,
    status: "learning",
    correctStreak: 0,
    wrongCount,
    nextReviewAt: safeNow,
    lastReviewedAt: safeNow,
    createdAt,
    updatedAt: safeNow,
  });
}

/**
 * Computes a deterministic Firestore-safe mistake document ID (`mk_<8-char fnv1a hex>`).
 */
export function buildMistakeId(
  source: MistakeSource,
  questionId: string,
  prompt: string
): string {
  const normSource: MistakeSource =
    source === "listening" ? "listening" : "diagnostic";
  const normQuestionId = questionId.trim();
  const normPrompt = prompt.trim().replace(/\s+/g, " ");
  const payload = `${normSource}::${normQuestionId}::${normPrompt}`;

  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, "0");
  return `mk_${hex}`;
}

/**
 * Builds or updates a mistake entry captured from a diagnostic or drill question.
 */
export function buildMistakeFromDiagnosticQuestion(
  question: DiagnosticQuestion,
  chosenIndex: number | null,
  existing: ToeicMistakeDoc | undefined,
  nowMs: number
): ToeicMistakeDoc {
  return buildCapturedMistake(
    {
      source: "diagnostic",
      questionId: question.id,
      skill: question.skill,
      subtopic: question.subtopic,
      prompt: question.prompt,
      passage: question.passage ?? null,
      audioUrl: question.audioUrl ?? null,
      audioScript: question.audioScript ?? null,
      accent: question.accent ?? null,
      options: question.options,
      correctIndex: question.correctIndex,
      chosenIndex,
      explanationVi: question.explanationVi,
    },
    existing,
    nowMs
  );
}

/**
 * Builds or updates a mistake entry captured from a listening drill question.
 */
export function buildMistakeFromListeningQuestion(
  drill: ListeningDrill,
  question: ListeningQuestion,
  chosenIndex: number | null,
  existing: ToeicMistakeDoc | undefined,
  nowMs: number
): ToeicMistakeDoc {
  const joinedScript = Array.isArray(drill.transcript)
    ? drill.transcript
        .map((line) => {
          const speaker = line.speaker?.trim() ?? "";
          const text = line.text?.trim() ?? "";
          if (!text) return "";
          return speaker ? `${speaker}: ${text}` : text;
        })
        .filter(Boolean)
        .join("\n")
    : "";

  return buildCapturedMistake(
    {
      source: "listening",
      questionId: question.id,
      skill: "listening",
      subtopic: `Part ${drill.part} — ${drill.title.trim() || "Nghe hiểu"}`,
      prompt: question.prompt,
      passage: null,
      audioUrl: drill.audioUrl,
      audioScript: joinedScript || null,
      accent: sanitizeAccent(drill.accents),
      options: question.options,
      correctIndex: question.correctIndex,
      chosenIndex,
      explanationVi: question.explanationVi,
    },
    existing,
    nowMs
  );
}

/**
 * Computes the next spaced-repetition review state for a TOEIC mistake item.
 */
export function scheduleMistakeReview(
  prev: ToeicMistakeDoc,
  rating: MistakeReviewRating,
  nowMs: number,
  chosenIndex?: number | null
): ToeicMistakeDoc {
  const safeNow = sanitizeEpochMs(nowMs, Date.now());
  const createdAt = sanitizeEpochMs(prev.createdAt, safeNow);
  const nextChosen =
    chosenIndex === undefined
      ? sanitizeOptionalChoiceIndex(prev.lastChosenIndex)
      : sanitizeOptionalChoiceIndex(chosenIndex);

  if (rating === "again") {
    return sanitizeMistakeForFirestore({
      ...prev,
      lastChosenIndex: nextChosen,
      status: "learning",
      correctStreak: 0,
      wrongCount: clampWrongCount(clampWrongCount(prev.wrongCount) + 1),
      nextReviewAt: safeNow + TEN_MINUTES_MS,
      lastReviewedAt: safeNow,
      createdAt,
      updatedAt: safeNow,
    });
  }

  const nextStreak = Math.min(MAX_COUNT, clampStreak(prev.correctStreak) + 1);
  const wasAlreadyMastered = prev.status === "mastered";

  let status: MistakeStatus = "learning";
  let intervalMs = ONE_DAY_MS;
  if (wasAlreadyMastered) {
    status = "mastered";
    intervalMs = FOURTEEN_DAYS_MS;
  } else if (nextStreak >= 3) {
    status = "mastered";
    intervalMs = SEVEN_DAYS_MS;
  } else if (nextStreak === 2) {
    status = "learning";
    intervalMs = THREE_DAYS_MS;
  }

  return sanitizeMistakeForFirestore({
    ...prev,
    lastChosenIndex: nextChosen,
    status,
    correctStreak: nextStreak,
    wrongCount: clampWrongCount(prev.wrongCount),
    nextReviewAt: safeNow + intervalMs,
    lastReviewedAt: safeNow,
    createdAt,
    updatedAt: safeNow,
  });
}

/**
 * Counts mistake items that are due for review at or before `nowMs`.
 */
export function countDueMistakes(
  mistakes: readonly ToeicMistakeDoc[],
  nowMs: number
): number {
  const safeNow = sanitizeEpochMs(nowMs, Date.now());
  let count = 0;
  for (const item of mistakes) {
    if (Number.isFinite(item.nextReviewAt) && item.nextReviewAt <= safeNow) {
      count += 1;
    }
  }
  return count;
}

/**
 * Selects due mistakes ordered by earliest `nextReviewAt`, highest `wrongCount`, then newest `updatedAt`.
 */
export function selectMistakeReviewQueue(
  mistakes: readonly ToeicMistakeDoc[],
  nowMs: number
): ToeicMistakeDoc[] {
  const safeNow = sanitizeEpochMs(nowMs, Date.now());
  return mistakes
    .filter(
      (item) =>
        Number.isFinite(item.nextReviewAt) && item.nextReviewAt <= safeNow
    )
    .sort(
      (a, b) =>
        a.nextReviewAt - b.nextReviewAt ||
        b.wrongCount - a.wrongCount ||
        b.updatedAt - a.updatedAt ||
        a.id.localeCompare(b.id)
    );
}

/**
 * Merges incoming mistakes into an existing list by ID while preserving immutable `createdAt`.
 */
export function mergeMistakeLists(
  existing: readonly ToeicMistakeDoc[],
  incoming: readonly ToeicMistakeDoc[]
): ToeicMistakeDoc[] {
  const byId = new Map<string, ToeicMistakeDoc>();
  for (const item of existing) {
    const safe = sanitizeMistakeForFirestore(item);
    byId.set(safe.id, safe);
  }
  for (const item of incoming) {
    const safe = sanitizeMistakeForFirestore(item);
    const prev = byId.get(safe.id);
    byId.set(
      safe.id,
      prev
        ? {
            ...safe,
            createdAt: Math.min(prev.createdAt, safe.createdAt),
          }
        : safe
    );
  }
  return Array.from(byId.values()).sort(
    (a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id)
  );
}

export type MistakeLookupResult =
  | { status: "found"; doc: ToeicMistakeDoc }
  | { status: "missing" }
  | { status: "error" };

/**
 * Safely resolves an existing mistake snapshot before upserting, distinguishing
 * confirmed absence (`missing`) from transient read errors (`error`) so callers
 * skip ambiguous items instead of fabricating `createdAt`.
 */
export async function resolveMistakeLookup(
  mistakeId: string,
  readSnapshot: () => Promise<{ exists: () => boolean; data: () => unknown }>
): Promise<MistakeLookupResult> {
  try {
    const snap = await readSnapshot();
    if (!snap.exists()) {
      return { status: "missing" };
    }
    const data = snap.data() as Partial<ToeicMistakeDoc> | undefined;
    if (
      data &&
      typeof data.createdAt === "number" &&
      Number.isFinite(data.createdAt)
    ) {
      return {
        status: "found",
        doc: { ...data, id: mistakeId } as ToeicMistakeDoc,
      };
    }
    return { status: "error" };
  } catch {
    return { status: "error" };
  }
}

/**
 * Writes sanitized 20-field mistake documents to `users/{uid}/toeicMistakes` in chunks of `<= 100`.
 */
export async function upsertMistakesToFirestore(
  uid: string,
  mistakes: readonly ToeicMistakeDoc[]
): Promise<void> {
  const safeUid = uid.trim();
  if (!safeUid) {
    throw new Error("Thiếu thông tin tài khoản để lưu ngân hàng lỗi sai.");
  }
  if (mistakes.length === 0) {
    return;
  }

  const deduped = new Map<string, ToeicMistakeDoc>();
  for (const item of mistakes) {
    const safe = sanitizeMistakeForFirestore(item);
    deduped.set(safe.id, safe);
  }

  const payloadList = Array.from(deduped.values());
  const db = getFirestoreDb();

  for (let i = 0; i < payloadList.length; i += BATCH_CHUNK_SIZE) {
    const chunk = payloadList.slice(i, i + BATCH_CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const item of chunk) {
      batch.set(doc(db, "users", safeUid, "toeicMistakes", item.id), item);
    }
    await batch.commit();
  }
}
