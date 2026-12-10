import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  DiagnosticQuestion,
  ListeningDrill,
  ToeicMistakeDoc,
} from "@/types/domain";
import {
  buildMistakeFromDiagnosticQuestion,
  buildMistakeFromListeningQuestion,
  buildMistakeId,
  countDueMistakes,
  mergeMistakeLists,
  resolveMistakeLookup,
  scheduleMistakeReview,
  selectMistakeReviewQueue,
  upsertMistakesToFirestore,
} from "./mistakes";

const firestoreMocks = vi.hoisted(() => {
  const batches: Array<{
    writes: Array<{ path: string; payload: Record<string, unknown> }>;
    committed: boolean;
  }> = [];

  return {
    batches,
    writeBatch: vi.fn(() => {
      const batchRecord = {
        writes: [] as Array<{ path: string; payload: Record<string, unknown> }>,
        committed: false,
      };
      batches.push(batchRecord);
      return {
        set: vi.fn((ref: { path: string }, payload: Record<string, unknown>) => {
          batchRecord.writes.push({ path: ref.path, payload });
        }),
        commit: vi.fn(async () => {
          batchRecord.committed = true;
        }),
      };
    }),
  };
});

vi.mock("@/lib/firebase/client", () => ({
  getFirestoreDb: () => ({ __mockDb: true }),
}));

vi.mock("firebase/firestore", () => ({
  doc: (_db: unknown, ...segments: string[]) => ({
    path: segments.join("/"),
    id: segments[segments.length - 1],
  }),
  writeBatch: () => firestoreMocks.writeBatch(),
}));

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function makeDiagnosticQuestion(
  overrides: Partial<DiagnosticQuestion> = {}
): DiagnosticQuestion {
  return {
    id: "diag-g1",
    skill: "grammar",
    subtopic: "Part 5 — Từ loại (Word Form)",
    prompt:
      "The operations team _____ reviewed the safety checklist before opening.",
    options: ["thorough", "thoroughly", "thoroughness", "more thorough"],
    correctIndex: 1,
    explanationVi:
      "Chỗ trống đứng trước động từ 'reviewed' nên cần trạng từ 'thoroughly'.",
    ...overrides,
  };
}

function makeListeningDrill(): ListeningDrill {
  return {
    id: "drill-3",
    title: "Hội thoại: Đổi phòng họp & Thiết bị",
    part: 3,
    tier: 600,
    accents: "US · UK",
    audioUrl: "/audio/drill-3.mp3",
    transcript: [
      { speaker: "Claire", text: "Mark, have you checked the room schedule?" },
      { speaker: "Mark", text: "Yes, we moved to Room 304." },
    ],
    questions: [
      {
        id: "d3-q1",
        prompt: "Vì sao hai người phải chuyển phòng họp?",
        options: [
          "Phòng họp B đã được đặt trước.",
          "Máy chiếu bị hỏng.",
          "Phòng quá nhỏ.",
          "Bảo trì tầng hai.",
        ],
        correctIndex: 0,
        explanationVi: "Mark cho biết nhóm tài chính đã đặt phòng họp B.",
      },
    ],
  };
}

describe("mistake SRS engine", () => {
  afterEach(() => {
    firestoreMocks.batches.length = 0;
    firestoreMocks.writeBatch.mockClear();
  });

  it("builds deterministic mk_<8hex> IDs from source, questionId, and prompt", () => {
    const id1 = buildMistakeId(
      "diagnostic",
      "diag-g1",
      "The operations team _____ reviewed the safety checklist."
    );
    const id2 = buildMistakeId(
      "diagnostic",
      "diag-g1",
      "  The operations team   _____ reviewed the safety checklist.  "
    );
    const idDiffPrompt = buildMistakeId(
      "diagnostic",
      "diag-g1",
      "Different regenerated prompt text."
    );
    const idDiffSource = buildMistakeId(
      "listening",
      "diag-g1",
      "The operations team _____ reviewed the safety checklist."
    );

    expect(id1).toMatch(/^mk_[0-9a-f]{8}$/);
    expect(id1).toBe(id2);
    expect(id1).not.toBe(idDiffPrompt);
    expect(id1).not.toBe(idDiffSource);
  });

  it("deduplicates diagnostic mistakes preserving createdAt and incrementing wrongCount", () => {
    const q = makeDiagnosticQuestion();
    const t0 = 1_765_000_000_000;
    const first = buildMistakeFromDiagnosticQuestion(q, 0, undefined, t0);

    expect(first).toEqual<ToeicMistakeDoc>({
      id: buildMistakeId("diagnostic", q.id, q.prompt),
      source: "diagnostic",
      skill: "grammar",
      subtopic: q.subtopic,
      prompt: q.prompt,
      passage: null,
      audioUrl: null,
      audioScript: null,
      accent: null,
      options: q.options,
      correctIndex: 1,
      lastChosenIndex: 0,
      explanationVi: q.explanationVi,
      status: "learning",
      correctStreak: 0,
      wrongCount: 1,
      nextReviewAt: t0,
      lastReviewedAt: t0,
      createdAt: t0,
      updatedAt: t0,
    });

    const t1 = t0 + 2 * DAY_MS;
    const masteredPrev: ToeicMistakeDoc = {
      ...first,
      status: "mastered",
      correctStreak: 3,
    };
    const second = buildMistakeFromDiagnosticQuestion(q, null, masteredPrev, t1);

    expect(second.id).toBe(first.id);
    expect(second.createdAt).toBe(t0);
    expect(second.updatedAt).toBe(t1);
    expect(second.lastReviewedAt).toBe(t1);
    expect(second.nextReviewAt).toBe(t1);
    expect(second.wrongCount).toBe(2);
    expect(second.correctStreak).toBe(0);
    expect(second.status).toBe("learning");
    expect(second.lastChosenIndex).toBeNull();
  });

  it("builds listening mistake attaching audioUrl, joined audioScript, and valid accent", () => {
    const drill = makeListeningDrill();
    const question = drill.questions[0];
    const t0 = 1_765_000_000_000;

    const mistake = buildMistakeFromListeningQuestion(
      drill,
      question,
      2,
      undefined,
      t0
    );

    expect(mistake.id).toBe(
      buildMistakeId("listening", question.id, question.prompt)
    );
    expect(mistake.source).toBe("listening");
    expect(mistake.skill).toBe("listening");
    expect(mistake.subtopic).toBe(`Part 3 — ${drill.title}`);
    expect(mistake.audioUrl).toBe("/audio/drill-3.mp3");
    expect(mistake.audioScript).toBe(
      "Claire: Mark, have you checked the room schedule?\nMark: Yes, we moved to Room 304."
    );
    expect(mistake.accent).toBe("US");
    expect(mistake.lastChosenIndex).toBe(2);
    expect(mistake.wrongCount).toBe(1);
    expect(mistake.createdAt).toBe(t0);
  });

  it("progresses SRS schedule across again (+10m) and good (1d -> 3d -> mastered 7d -> mastered 14d)", () => {
    const q = makeDiagnosticQuestion();
    const t0 = 1_765_000_000_000;
    const m0 = buildMistakeFromDiagnosticQuestion(q, 2, undefined, t0);

    const again1 = scheduleMistakeReview(m0, "again", t0 + 1_000, 3);
    expect(again1.status).toBe("learning");
    expect(again1.correctStreak).toBe(0);
    expect(again1.wrongCount).toBe(2);
    expect(again1.lastChosenIndex).toBe(3);
    expect(again1.nextReviewAt).toBe(t0 + 1_000 + 10 * MINUTE_MS);
    expect(again1.createdAt).toBe(t0);

    const t1 = again1.nextReviewAt;
    const good1 = scheduleMistakeReview(again1, "good", t1, 1);
    expect(good1.status).toBe("learning");
    expect(good1.correctStreak).toBe(1);
    expect(good1.wrongCount).toBe(2);
    expect(good1.lastChosenIndex).toBe(1);
    expect(good1.nextReviewAt).toBe(t1 + 1 * DAY_MS);

    const t2 = good1.nextReviewAt;
    const good2 = scheduleMistakeReview(good1, "good", t2);
    expect(good2.status).toBe("learning");
    expect(good2.correctStreak).toBe(2);
    expect(good2.lastChosenIndex).toBe(1);
    expect(good2.nextReviewAt).toBe(t2 + 3 * DAY_MS);

    const t3 = good2.nextReviewAt;
    const good3 = scheduleMistakeReview(good2, "good", t3, 1);
    expect(good3.status).toBe("mastered");
    expect(good3.correctStreak).toBe(3);
    expect(good3.nextReviewAt).toBe(t3 + 7 * DAY_MS);

    const t4 = good3.nextReviewAt;
    const good4 = scheduleMistakeReview(good3, "good", t4, 1);
    expect(good4.status).toBe("mastered");
    expect(good4.correctStreak).toBe(4);
    expect(good4.nextReviewAt).toBe(t4 + 14 * DAY_MS);

    const relapse = scheduleMistakeReview(good4, "again", t4 + 5_000, 0);
    expect(relapse.status).toBe("learning");
    expect(relapse.correctStreak).toBe(0);
    expect(relapse.wrongCount).toBe(3);
    expect(relapse.nextReviewAt).toBe(t4 + 5_000 + 10 * MINUTE_MS);
  });

  it("counts and orders due mistake queue by earliest nextReviewAt, highest wrongCount, then newest updatedAt", () => {
    const now = 1_765_000_000_000;
    const base = buildMistakeFromDiagnosticQuestion(
      makeDiagnosticQuestion({ id: "q0", prompt: "Prompt 0" }),
      0,
      undefined,
      now - 10_000
    );

    const future: ToeicMistakeDoc = {
      ...base,
      id: "mk_future00",
      nextReviewAt: now + 1,
    };
    const dueEarly: ToeicMistakeDoc = {
      ...base,
      id: "mk_early001",
      nextReviewAt: now - 5_000,
      wrongCount: 1,
      updatedAt: now - 5_000,
    };
    const dueTieLowWrong: ToeicMistakeDoc = {
      ...base,
      id: "mk_tielow01",
      nextReviewAt: now,
      wrongCount: 2,
      updatedAt: now - 1_000,
    };
    const dueTieHighWrongOld: ToeicMistakeDoc = {
      ...base,
      id: "mk_tiehiold",
      nextReviewAt: now,
      wrongCount: 4,
      updatedAt: now - 2_000,
    };
    const dueTieHighWrongNew: ToeicMistakeDoc = {
      ...base,
      id: "mk_tiehinew",
      nextReviewAt: now,
      wrongCount: 4,
      updatedAt: now - 500,
    };

    const all = [
      future,
      dueTieLowWrong,
      dueTieHighWrongOld,
      dueEarly,
      dueTieHighWrongNew,
    ];

    expect(countDueMistakes(all, now)).toBe(4);
    expect(selectMistakeReviewQueue(all, now).map((m) => m.id)).toEqual([
      "mk_early001",
      "mk_tiehinew",
      "mk_tiehiold",
      "mk_tielow01",
    ]);
  });

  it("merges mistake lists while preserving earliest createdAt", () => {
    const t0 = 1_765_000_000_000;
    const m1 = buildMistakeFromDiagnosticQuestion(
      makeDiagnosticQuestion({ id: "q1", prompt: "Prompt 1" }),
      0,
      undefined,
      t0
    );
    const m2 = buildMistakeFromDiagnosticQuestion(
      makeDiagnosticQuestion({ id: "q2", prompt: "Prompt 2" }),
      2,
      undefined,
      t0 + 1_000
    );
    const m1Updated: ToeicMistakeDoc = {
      ...m1,
      wrongCount: 3,
      createdAt: t0 + 9_000,
      updatedAt: t0 + 9_000,
    };

    const merged = mergeMistakeLists([m1, m2], [m1Updated]);
    expect(merged).toHaveLength(2);
    const mergedM1 = merged.find((item) => item.id === m1.id);
    expect(mergedM1?.wrongCount).toBe(3);
    expect(mergedM1?.createdAt).toBe(t0);
    expect(merged.find((item) => item.id === m2.id)).toBeDefined();
  });

  it("sanitizes all 20 Firestore fields and chunks batches of <= 100 docs in upsertMistakesToFirestore", async () => {
    const now = 1_765_000_000_000;
    const dirtyMistake: ToeicMistakeDoc = {
      id: "mk_dirty001",
      source: "diagnostic",
      skill: "listening",
      subtopic: "  ".concat("S".repeat(220)),
      prompt: "P".repeat(1200),
      passage: "A".repeat(4500),
      audioUrl: "http://insecure.example.com/clip.mp3",
      audioScript: "L".repeat(3500),
      accent: "FR" as unknown as ToeicMistakeDoc["accent"],
      options: ["A", "B"] as unknown as ToeicMistakeDoc["options"],
      correctIndex: 9,
      lastChosenIndex: -2,
      explanationVi: "   ",
      status: "learning",
      correctStreak: -4,
      wrongCount: 0,
      nextReviewAt: -10,
      lastReviewedAt: -5,
      createdAt: now,
      updatedAt: now,
    };

    await upsertMistakesToFirestore("user-1", [dirtyMistake]);

    expect(firestoreMocks.writeBatch).toHaveBeenCalledTimes(1);
    expect(firestoreMocks.batches[0].committed).toBe(true);
    expect(firestoreMocks.batches[0].writes).toHaveLength(1);

    const { path, payload } = firestoreMocks.batches[0].writes[0];
    expect(path).toBe("users/user-1/toeicMistakes/mk_dirty001");
    expect(Object.keys(payload).sort()).toEqual([
      "accent",
      "audioScript",
      "audioUrl",
      "correctIndex",
      "correctStreak",
      "createdAt",
      "explanationVi",
      "id",
      "lastChosenIndex",
      "lastReviewedAt",
      "nextReviewAt",
      "options",
      "passage",
      "prompt",
      "skill",
      "source",
      "status",
      "subtopic",
      "updatedAt",
      "wrongCount",
    ]);
    expect((payload.subtopic as string).length).toBe(160);
    expect((payload.prompt as string).length).toBe(1000);
    expect((payload.passage as string).length).toBe(4000);
    expect(payload.audioUrl).toBeNull();
    expect((payload.audioScript as string).length).toBe(3000);
    expect(payload.accent).toBeNull();
    expect(payload.options).toEqual(["A", "B", "", ""]);
    expect(payload.correctIndex).toBe(3);
    expect(payload.lastChosenIndex).toBeNull();
    expect((payload.explanationVi as string).length).toBeGreaterThan(0);
    expect(payload.correctStreak).toBe(0);
    expect(payload.wrongCount).toBe(1);
    expect(payload.nextReviewAt).toBe(0);
    expect(payload.lastReviewedAt).toBe(0);

    // Valid audioUrl forms are preserved
    firestoreMocks.batches.length = 0;
    firestoreMocks.writeBatch.mockClear();
    const validLocalAudio: ToeicMistakeDoc = {
      ...dirtyMistake,
      id: "mk_audio_local",
      audioUrl: "/audio/diag-l1.mp3",
      accent: "AU",
    };
    const validHttpsAudio: ToeicMistakeDoc = {
      ...dirtyMistake,
      id: "mk_audio_https",
      audioUrl: "https://cdn.example.com/audio/l2.mp3",
      accent: "UK",
    };
    await upsertMistakesToFirestore("user-1", [validLocalAudio, validHttpsAudio]);
    expect(firestoreMocks.batches[0].writes[0].payload.audioUrl).toBe(
      "/audio/diag-l1.mp3"
    );
    expect(firestoreMocks.batches[0].writes[0].payload.accent).toBe("AU");
    expect(firestoreMocks.batches[0].writes[1].payload.audioUrl).toBe(
      "https://cdn.example.com/audio/l2.mp3"
    );

    // Chunking: 205 docs -> 3 batches (100, 100, 5)
    firestoreMocks.batches.length = 0;
    firestoreMocks.writeBatch.mockClear();
    const many = Array.from({ length: 205 }, (_, i) => ({
      ...validLocalAudio,
      id: `mk_batch_${i}`,
    }));
    await upsertMistakesToFirestore("user-1", many);
    expect(firestoreMocks.writeBatch).toHaveBeenCalledTimes(3);
    expect(firestoreMocks.batches.map((b) => b.writes.length)).toEqual([
      100, 100, 5,
    ]);
    expect(firestoreMocks.batches.every((b) => b.committed)).toBe(true);

    // Empty input -> no writeBatch
    firestoreMocks.batches.length = 0;
    firestoreMocks.writeBatch.mockClear();
    await upsertMistakesToFirestore("user-1", []);
    expect(firestoreMocks.writeBatch).not.toHaveBeenCalled();
  });

  it("resolveMistakeLookup distinguishes missing docs from existing docs and read errors", async () => {
    const missing = await resolveMistakeLookup("mk_1", async () => ({
      exists: () => false,
      data: () => undefined,
    }));
    expect(missing).toEqual({ status: "missing" });

    const found = await resolveMistakeLookup("mk_2", async () => ({
      exists: () => true,
      data: () => ({ createdAt: 1_700_000_000_000, wrongCount: 2 }),
    }));
    expect(found).toEqual({
      status: "found",
      doc: { id: "mk_2", createdAt: 1_700_000_000_000, wrongCount: 2 },
    });

    const corruptExisting = await resolveMistakeLookup("mk_3", async () => ({
      exists: () => true,
      data: () => ({ wrongCount: 2 }),
    }));
    expect(corruptExisting).toEqual({ status: "error" });

    const rejected = await resolveMistakeLookup("mk_4", async () => {
      throw new Error("unavailable");
    });
    expect(rejected).toEqual({ status: "error" });
  });
});
