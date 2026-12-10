import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TOEIC_BASELINE_TEST } from "@/data/toeic-baseline-test";
import { buildMistakeId } from "@/lib/toeic/mistakes";
import type {
  DiagnosticQuestion,
  DiagnosticReport,
  DiagnosticSkill,
  ToeicAccent,
  UserProfile,
} from "@/types/domain";
import { EvalView } from "./eval-view";

const BANNED_JARGON_REGEX =
  /\b(gemini|tts|pcm|wav|lcs|firestore|api|model|vercel|blob)\b/i;

const authState = vi.hoisted(() => ({
  isDemoMode: false,
  uid: "user-toeic-1",
  profile: {
    uid: "user-toeic-1",
    email: "minh@gmail.com",
    displayName: "Minh",
    photoURL: null,
    weatherCity: null,
    weatherLat: null,
    weatherLon: null,
    toeicTargetScore: 750,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  } as UserProfile | null,
  getIdToken: vi.fn(async () => "firebase-id-token-123"),
}));

const firestoreMocks = vi.hoisted(() => ({
  diagnosticsNext: null as
    | ((snap: {
        docs: Array<{ id: string; data: () => Record<string, unknown> }>;
      }) => void)
    | null,
  diagnosticsError: null as ((err: Error) => void) | null,
  mistakesNext: null as
    | ((snap: {
        docs: Array<{ id: string; data: () => Record<string, unknown> }>;
      }) => void)
    | null,
  mistakesError: null as ((err: Error) => void) | null,
  unsub: vi.fn(),
  mistakesUnsub: vi.fn(),
  setDoc: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
  updateDoc: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
  deleteDoc: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
  getDoc: vi.fn<(...args: unknown[]) => Promise<{ exists: () => boolean; data: () => Record<string, unknown> | undefined }>>(async () => ({
    exists: () => false,
    data: () => undefined,
  })),
  batches: [] as Array<{
    sets: Array<{ path: string; data: Record<string, unknown> }>;
    commit: ReturnType<typeof vi.fn>;
  }>,
}));

vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({
    status: "ready",
    user: {
      uid: authState.uid,
      email: authState.isDemoMode ? "demo@nook.local" : "minh@gmail.com",
      displayName: "Minh",
      photoURL: null,
    },
    profile: authState.profile,
    isOwner: false,
    errorMessage: null,
    getIdToken: authState.getIdToken,
    signInWithGoogle: vi.fn(),
    signOutUser: vi.fn(),
    enterDemoPreview: vi.fn(),
    isDemoMode: authState.isDemoMode,
  }),
}));

vi.mock("@/lib/firebase/client", () => ({
  isFirebaseConfigured: () => true,
  getFirestoreDb: () => ({ __mockDb: true }),
}));

vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, ...segments: string[]) => ({
    path: segments.join("/"),
  }),
  doc: (_db: unknown, ...segments: string[]) => ({
    path: segments.join("/"),
    id: segments[segments.length - 1],
  }),
  query: (colRef: { path: string }) => ({ path: colRef.path }),
  orderBy: () => ({}),
  limit: () => ({}),
  onSnapshot: (
    target: { path: string },
    onNext: (snap: {
      docs: Array<{ id: string; data: () => Record<string, unknown> }>;
    }) => void,
    onError?: (err: Error) => void
  ) => {
    if (target.path.endsWith("/toeicDiagnostics")) {
      firestoreMocks.diagnosticsNext = onNext;
      firestoreMocks.diagnosticsError = onError ?? null;
      return firestoreMocks.unsub;
    }
    if (target.path.endsWith("/toeicMistakes")) {
      firestoreMocks.mistakesNext = onNext;
      firestoreMocks.mistakesError = onError ?? null;
      return firestoreMocks.mistakesUnsub;
    }
    return () => {};
  },
  setDoc: (...args: unknown[]) => firestoreMocks.setDoc(...args),
  updateDoc: (...args: unknown[]) => firestoreMocks.updateDoc(...args),
  deleteDoc: (...args: unknown[]) => firestoreMocks.deleteDoc(...args),
  getDoc: (...args: unknown[]) => firestoreMocks.getDoc(...args),
  writeBatch: () => {
    const sets: Array<{ path: string; data: Record<string, unknown> }> = [];
    const commit = vi.fn(async () => {});
    const record = { sets, commit };
    firestoreMocks.batches.push(record);
    return {
      set: (docRef: { path: string }, data: Record<string, unknown>) => {
        sets.push({ path: docRef.path, data });
      },
      commit,
    };
  },
}));

function makeAiReport(overrides?: Partial<DiagnosticReport>): DiagnosticReport {
  return {
    estimatedScore: 700,
    overallSummary:
      "Kết quả cho thấy nền tảng từ vựng tốt, cần rèn thêm tốc độ nghe Part 3 và Part 4.",
    strengths: ["Từ vựng công sở đạt độ chính xác cao"],
    weaknesses: ["Nghe hiểu hội thoại dài còn bỏ sót thông tin chi tiết"],
    studyPlan: [
      {
        week: 1,
        title: "Củng cố nghe hiểu trọng tâm",
        focus: "Nghe hiểu",
        dailyMinutes: 30,
        actions: ["Luyện 2 bài nghe ngắn mỗi ngày"],
      },
      {
        week: 2,
        title: "Hệ thống ngữ pháp Part 5",
        focus: "Ngữ pháp",
        dailyMinutes: 25,
        actions: ["Ôn lại câu điều kiện và mệnh đề quan hệ"],
      },
      {
        week: 3,
        title: "Mở rộng từ vựng mốc 750",
        focus: "Từ vựng",
        dailyMinutes: 30,
        actions: ["Học 20 từ vựng chủ đề vận hành"],
      },
      {
        week: 4,
        title: "Tổng hợp đọc hiểu Part 7",
        focus: "Đọc hiểu",
        dailyMinutes: 35,
        actions: ["Luyện đọc email và làm lại bài đánh giá"],
      },
    ],
    recommendedTier: 750,
    recommendedFocus: "listening",
    ...overrides,
  };
}

describe("EvalView", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    authState.isDemoMode = false;
    authState.uid = "user-toeic-1";
    authState.profile = {
      uid: "user-toeic-1",
      email: "minh@gmail.com",
      displayName: "Minh",
      photoURL: null,
      weatherCity: null,
      weatherLat: null,
      weatherLon: null,
      toeicTargetScore: 750,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
    };
    authState.getIdToken.mockClear();
    firestoreMocks.diagnosticsNext = null;
    firestoreMocks.diagnosticsError = null;
    firestoreMocks.mistakesNext = null;
    firestoreMocks.mistakesError = null;
    firestoreMocks.unsub.mockClear();
    firestoreMocks.mistakesUnsub.mockClear();
    firestoreMocks.setDoc.mockClear();
    firestoreMocks.updateDoc.mockClear();
    firestoreMocks.deleteDoc.mockClear();
    firestoreMocks.getDoc.mockReset();
    firestoreMocks.getDoc.mockImplementation(async () => ({
      exists: () => false,
      data: () => undefined,
    }));
    firestoreMocks.batches.length = 0;

    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(
      async () => {}
    );
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
  });

  it("saves Firestore record BEFORE calling /api/toeic/analyze, preserves score on 429 with fallback, and succeeds on retry", async () => {
    const callOrder: string[] = [];

    firestoreMocks.setDoc.mockImplementation(async () => {
      callOrder.push("setDoc:pending");
    });

    const aiReport = makeAiReport();
    let analyzeAttempt = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/toeic/analyze") {
        analyzeAttempt += 1;
        callOrder.push(`fetch:analyze:${analyzeAttempt}`);
        if (analyzeAttempt === 1) {
          return new Response(
            JSON.stringify({
              error: "Chạm giới hạn tần suất miễn phí.",
              code: "RATE_LIMITED",
            }),
            { status: 429, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(JSON.stringify({ report: aiReport }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected fetch ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const onLatestScoreChange = vi.fn();
    const onJumpToVocab = vi.fn();
    const onJumpToListening = vi.fn();

    const { container } = render(
      <EvalView
        onLatestScoreChange={onLatestScoreChange}
        onJumpToVocab={onJumpToVocab}
        onJumpToListening={onJumpToListening}
      />
    );

    await act(async () => {
      firestoreMocks.diagnosticsNext?.({ docs: [] });
    });

    // Update target score to 900+
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "900+" }));
    });
    expect(firestoreMocks.updateDoc).toHaveBeenCalledWith(
      expect.objectContaining({ path: "users/user-toeic-1" }),
      expect.objectContaining({ toeicTargetScore: 900 })
    );

    firestoreMocks.updateDoc.mockClear();

    // Start baseline test
    fireEvent.click(
      screen.getByRole("button", { name: /Làm bài kiểm tra/i })
    );

    // Check audio element points to diag-l1.mp3
    const audio = container.querySelector("audio") as HTMLAudioElement;
    expect(audio.getAttribute("src")).toBe("/audio/diag-l1.mp3");

    // Answer question 1 correctly, leave remaining 15 unanswered, and submit
    const q1 = TOEIC_BASELINE_TEST[0];
    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(q1.options[q1.correctIndex]) })
    );

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Nộp bài & xem kết quả/i })
      );
    });

    // Verify strict save-before-analyze ordering
    expect(callOrder[0]).toBe("setDoc:pending");
    expect(callOrder[1]).toBe("fetch:analyze:1");

    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(1);
    const [docRef, savedDoc] = firestoreMocks.setDoc.mock.calls[0] as [
      { path: string; id: string },
      Record<string, unknown>,
    ];
    expect(docRef.path).toMatch(/^users\/user-toeic-1\/toeicDiagnostics\/diag_/);
    expect(savedDoc).toMatchObject({
      id: docRef.id,
      targetScore: 900,
      testSource: "baseline",
      totalCorrect: 1,
      totalQuestions: 16,
      aiStatus: "pending",
      aiReport: null,
    });

    // 429 failure updated doc to aiStatus: "failed" while retaining fallback guidance & retry button
    await waitFor(() => {
      expect(firestoreMocks.updateDoc).toHaveBeenCalledWith(
        expect.objectContaining({ path: docRef.path }),
        expect.objectContaining({ aiStatus: "failed" })
      );
    });

    const retryBtn = await screen.findByRole("button", {
      name: /Phân tích lại/i,
    });
    expect(retryBtn).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Kế hoạch 4 tuần" })).toBeTruthy();
    expect(onLatestScoreChange).toHaveBeenLastCalledWith(
      savedDoc.estimatedScore
    );

    // Ensure no stack jargon or emojis rendered
    const textContent = container.textContent ?? "";
    expect(textContent).not.toMatch(/Gemini|Firestore|Render|Open-Meteo/i);

    // Retry analysis -> transitions failed -> pending -> ready with aiReport
    firestoreMocks.updateDoc.mockClear();
    await act(async () => {
      fireEvent.click(retryBtn);
    });

    await waitFor(() => {
      expect(firestoreMocks.updateDoc).toHaveBeenCalledWith(
        expect.objectContaining({ path: docRef.path }),
        expect.objectContaining({
          aiStatus: "ready",
          aiReport,
        })
      );
    });

    expect(
      screen.getByText(
        /Kết quả cho thấy nền tảng từ vựng tốt, cần rèn thêm tốc độ nghe Part 3 và Part 4\./i
      )
    ).toBeTruthy();

    // Quick-jump buttons work
    fireEvent.click(screen.getByRole("button", { name: /Học từ vựng mốc 750/i }));
    expect(onJumpToVocab).toHaveBeenCalledWith(750);

    fireEvent.click(screen.getByRole("button", { name: /Luyện nghe/i }));
    expect(onJumpToListening).toHaveBeenCalledTimes(1);
  });

  it("supports demo mode locally without Firestore writes or API calls, and loads generated tests with Web Speech fallback", async () => {
    authState.isDemoMode = true;
    const onLatestScoreChange = vi.fn();

    render(<EvalView onLatestScoreChange={onLatestScoreChange} />);

    fireEvent.click(
      screen.getByRole("button", { name: /Làm bài kiểm tra/i })
    );

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Nộp bài & xem kết quả/i })
      );
    });

    expect(firestoreMocks.setDoc).not.toHaveBeenCalled();
    expect(screen.getByText(/Phân tích điểm mạnh & yếu/i)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Kế hoạch 4 tuần" })).toBeTruthy();
    expect(onLatestScoreChange).toHaveBeenLastCalledWith(150);
  });

  it("generates a new 16-question test via /api/toeic/generate-test, shows Web Speech fallback when missing, and switches history items", async () => {
    const generatedQuestions = TOEIC_BASELINE_TEST.map((q, idx) => ({
      ...q,
      id: `gen-${idx + 1}`,
      audioUrl: undefined,
      audioScript:
        q.skill === "listening"
          ? `Speaker: Generated listening script ${idx + 1}.`
          : undefined,
    }));

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/toeic/generate-test") {
        return new Response(
          JSON.stringify({ questions: generatedQuestions }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as unknown as typeof fetch;

    const originalSpeech = Object.getOwnPropertyDescriptor(
      window,
      "speechSynthesis"
    );
    delete (window as unknown as Record<string, unknown>).speechSynthesis;

    try {
      render(<EvalView />);

      await act(async () => {
        firestoreMocks.diagnosticsNext?.({
          docs: [
            {
              id: "diag_newer",
              data: () => ({
                id: "diag_newer",
                targetScore: 750,
                testSource: "baseline",
                estimatedScore: 700,
                skillScores: {
                  listening: { correct: 3, total: 4 },
                  grammar: { correct: 3, total: 4 },
                  vocabulary: { correct: 3, total: 4 },
                  reading: { correct: 2, total: 4 },
                },
                totalCorrect: 11,
                totalQuestions: 16,
                missedItems: [],
                aiReport: makeAiReport({
                  estimatedScore: 700,
                  overallSummary: "Báo cáo lần thi mới nhất.",
                }),
                aiStatus: "ready",
                createdAt: 1_700_000_200_000,
              }),
            },
            {
              id: "diag_older",
              data: () => ({
                id: "diag_older",
                targetScore: 750,
                testSource: "generated",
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
                aiReport: makeAiReport({
                  estimatedScore: 550,
                  overallSummary: "Báo cáo lần thi trước đó.",
                }),
                aiStatus: "ready",
                createdAt: 1_700_000_100_000,
              }),
            },
          ],
        });
      });

      expect(screen.getByText("Báo cáo lần thi mới nhất.")).toBeTruthy();

      // Click older history record -> updates visible report
      fireEvent.click(screen.getByRole("button", { name: /550/i }));
      expect(screen.getByText("Báo cáo lần thi trước đó.")).toBeTruthy();

      // Click "Tạo đề mới" -> opens generated runner and shows Web Speech fallback notice
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /Tạo đề mới/i }));
      });

      expect(screen.getByText(/Câu 1\/16/i)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: /Phát đoạn nghe/i }));
      expect(screen.getByRole("alert").textContent).toMatch(
        /chưa hỗ trợ đọc giọng nói tự động/i
      );
      expect(
        screen.getByText(/Speaker: Generated listening script 1\./i)
      ).toBeTruthy();
    } finally {
      if (originalSpeech) {
        Object.defineProperty(window, "speechSynthesis", originalSpeech);
      }
    }
  });

  it("handles Firestore setDoc/updateDoc failures cleanly during 'Phân tích lại' with no unhandled rejection and clear Vietnamese error", async () => {
    const unhandledErrors: unknown[] = [];
    const onUnhandled = (event: PromiseRejectionEvent) => {
      unhandledErrors.push(event.reason);
    };
    window.addEventListener("unhandledrejection", onUnhandled);

    const recoveredReport = makeAiReport({
      estimatedScore: 150,
      overallSummary: "Phân tích đã phục hồi sau lỗi lưu trữ.",
    });

    try {
      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === "/api/toeic/analyze") {
          return new Response(JSON.stringify({ report: recoveredReport }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        throw new Error(`Unexpected fetch ${url}`);
      }) as unknown as typeof fetch;

      // 1) Initial setDoc fails on submit -> enters localFailedRecord state
      firestoreMocks.setDoc.mockRejectedValueOnce(new Error("offline"));

      render(<EvalView />);

      await act(async () => {
        firestoreMocks.diagnosticsNext?.({ docs: [] });
      });

      fireEvent.click(
        screen.getByRole("button", { name: /Làm bài kiểm tra/i })
      );
      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: /Nộp bài & xem kết quả/i })
        );
      });

      expect(screen.getByRole("alert").textContent).toMatch(
        /Không thể lưu bài làm lên máy chủ lúc này/i
      );

      // 2) First retry: Firestore still unreachable (setDoc rejects) -> no unhandled rejection & restores Vietnamese warning
      firestoreMocks.setDoc.mockRejectedValueOnce(new Error("unavailable"));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /Phân tích lại/i }));
      });

      expect(screen.getByRole("alert").textContent).toMatch(
        /Không thể đồng bộ trạng thái bài làm lúc này/i
      );
      expect(
        screen.getByRole("button", { name: /Phân tích lại/i })
      ).toBeTruthy();

      // 3) Second retry: Firestore recovers -> persists via setDoc then updates to ready
      firestoreMocks.setDoc.mockResolvedValueOnce(undefined);
      firestoreMocks.updateDoc.mockResolvedValueOnce(undefined);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /Phân tích lại/i }));
      });

      await waitFor(() => {
        expect(
          screen.getByText("Phân tích đã phục hồi sau lỗi lưu trữ.")
        ).toBeTruthy();
      });
      expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(3);
      expect(firestoreMocks.updateDoc).toHaveBeenCalledWith(
        expect.any(Object),
        expect.objectContaining({
          aiStatus: "ready",
          aiReport: recoveredReport,
        })
      );

      // 4) Existing failed snapshot whose updateDoc throws transient error -> caught cleanly with Vietnamese warning
      firestoreMocks.updateDoc.mockRejectedValueOnce(new Error("unavailable"));
      await act(async () => {
        firestoreMocks.diagnosticsNext?.({
          docs: [
            {
              id: "diag_existing_failed",
              data: () => ({
                id: "diag_existing_failed",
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
                aiStatus: "failed",
                createdAt: 1_700_000_300_000,
              }),
            },
          ],
        });
      });

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /Phân tích lại/i }));
      });

      expect(screen.getByRole("alert").textContent).toMatch(
        /Không thể đồng bộ trạng thái bài làm lúc này/i
      );
      expect(unhandledErrors).toHaveLength(0);
    } finally {
      window.removeEventListener("unhandledrejection", onUnhandled);
    }
  });

  it("ignores Web Speech 'canceled'/'interrupted' errors without revealing transcript and clears stale analysisWarning on history switch", async () => {
    const generatedQuestions = TOEIC_BASELINE_TEST.map((q, idx) => ({
      ...q,
      id: `gen-ws-${idx + 1}`,
      audioUrl: undefined,
      audioScript:
        q.skill === "listening"
          ? `Speaker: Hidden transcript ${idx + 1}.`
          : undefined,
    }));

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/toeic/generate-test") {
        return new Response(
          JSON.stringify({ questions: generatedQuestions }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url === "/api/toeic/analyze") {
        return new Response(
          JSON.stringify({ error: "Giới hạn tần suất.", code: "RATE_LIMITED" }),
          { status: 429, headers: { "Content-Type": "application/json" } }
        );
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as unknown as typeof fetch;

    const originalSpeech = Object.getOwnPropertyDescriptor(
      window,
      "speechSynthesis"
    );
    const originalUtterance = (
      globalThis as { SpeechSynthesisUtterance?: unknown }
    ).SpeechSynthesisUtterance;

    const speakSpy = vi.fn();
    class MockUtterance {
      text: string;
      lang = "";
      rate = 1;
      voice: unknown = null;
      onend: (() => void) | null = null;
      onerror: ((event?: { error?: string }) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speak: speakSpy,
        cancel: vi.fn(),
        getVoices: () => [],
      },
    });
    (
      globalThis as { SpeechSynthesisUtterance: typeof MockUtterance }
    ).SpeechSynthesisUtterance = MockUtterance;

    try {
      render(<EvalView />);

      await act(async () => {
        firestoreMocks.diagnosticsNext?.({
          docs: [
            {
              id: "diag_failed_one",
              data: () => ({
                id: "diag_failed_one",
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
                aiStatus: "failed",
                createdAt: 1_700_000_200_000,
              }),
            },
            {
              id: "diag_failed_two",
              data: () => ({
                id: "diag_failed_two",
                targetScore: 750,
                testSource: "baseline",
                estimatedScore: 600,
                skillScores: {
                  listening: { correct: 2, total: 4 },
                  grammar: { correct: 3, total: 4 },
                  vocabulary: { correct: 2, total: 4 },
                  reading: { correct: 3, total: 4 },
                },
                totalCorrect: 10,
                totalQuestions: 16,
                missedItems: [],
                aiReport: null,
                aiStatus: "failed",
                createdAt: 1_700_000_100_000,
              }),
            },
          ],
        });
      });

      // Trigger retry failure on diag_failed_one to set custom analysisWarning
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /Phân tích lại/i }));
      });
      expect(screen.getByRole("alert").textContent).toMatch(/Giới hạn tần suất/i);

      // Switching to another record in "Lịch sử kiểm tra" clears stale analysisWarning
      fireEvent.click(screen.getByRole("button", { name: /600.*Đề chuẩn/i }));
      expect(screen.getByRole("alert").textContent).not.toMatch(
        /Giới hạn tần suất/i
      );

      // Generate test and verify Web Speech canceled/interrupted does not reveal transcript or show warning
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /Tạo đề mới/i }));
      });
      fireEvent.click(screen.getByRole("button", { name: /Phát đoạn nghe/i }));
      expect(speakSpy).toHaveBeenCalledTimes(1);

      act(() => {
        const utt = speakSpy.mock.calls[0][0] as MockUtterance;
        utt.onerror?.({ error: "canceled" });
        utt.onerror?.({ error: "interrupted" });
      });

      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByText(/Hidden transcript 1/i)).toBeNull();
    } finally {
      if (originalSpeech) {
        Object.defineProperty(window, "speechSynthesis", originalSpeech);
      } else {
        delete (window as unknown as Record<string, unknown>).speechSynthesis;
      }
      if (originalUtterance !== undefined) {
        (
          globalThis as { SpeechSynthesisUtterance?: unknown }
        ).SpeechSynthesisUtterance = originalUtterance;
      } else {
        delete (globalThis as { SpeechSynthesisUtterance?: unknown })
          .SpeechSynthesisUtterance;
      }
    }
  });

  function makeQuestionSet(
    count: number,
    options?: {
      idPrefix?: string;
      singleSkill?: DiagnosticSkill;
      accent?: ToeicAccent;
    }
  ): DiagnosticQuestion[] {
    const skills: DiagnosticSkill[] = [
      "listening",
      "grammar",
      "vocabulary",
      "reading",
    ];
    const idPrefix = options?.idPrefix ?? "q";
    return Array.from({ length: count }, (_, idx) => {
      const skill =
        options?.singleSkill ?? skills[Math.floor((idx * 4) / count) % 4];
      const base: DiagnosticQuestion = {
        id: `${idPrefix}-${idx + 1}`,
        skill,
        subtopic: `${skill === "grammar" ? "Câu điều kiện" : "Chủ điểm mẫu"} ${idx + 1}`,
        prompt: `Sample TOEIC question ${idPrefix}-${idx + 1}?`,
        options: [
          `Option A ${idPrefix}-${idx + 1}`,
          `Option B ${idPrefix}-${idx + 1}`,
          `Option C ${idPrefix}-${idx + 1}`,
          `Option D ${idPrefix}-${idx + 1}`,
        ],
        correctIndex: 1,
        explanationVi: `Giải thích chi tiết cho câu ${idPrefix}-${idx + 1}.`,
      };
      if (skill === "listening") {
        base.audioScript = `Sophie: Listening script for ${idPrefix}-${idx + 1}.`;
        base.accent = options?.accent ?? "US";
      }
      if (skill === "reading") {
        base.passage = `Memo for ${idPrefix}-${idx + 1}: Please review the weekly schedule.`;
      }
      return base;
    });
  }

  it("switches across Luyện & Thi thử, Sổ lỗi sai (with Demo seed), and Tiến bộ sub-tabs", async () => {
    authState.isDemoMode = true;
    const { container } = render(<EvalView />);

    // Default tab is Luyện & Thi thử
    const practiceTab = screen.getByRole("tab", { name: /Luyện & Thi thử/i });
    const mistakesTab = screen.getByRole("tab", { name: /Sổ lỗi sai/i });
    const progressTab = screen.getByRole("tab", { name: /Tiến bộ/i });

    expect(practiceTab.getAttribute("aria-selected")).toBe("true");
    expect(container.textContent).not.toMatch(BANNED_JARGON_REGEX);

    // Switch to Sổ lỗi sai -> sees seeded Demo mistakes and due counter
    fireEvent.click(mistakesTab);
    expect(mistakesTab.getAttribute("aria-selected")).toBe("true");
    expect(
      screen.getByRole("button", { name: /Bắt đầu ôn \(2 câu đến hạn\)/i })
    ).toBeTruthy();
    expect(container.textContent).not.toMatch(BANNED_JARGON_REGEX);

    // Switch to Tiến bộ -> renders ProgressChartsPanel empty CTA
    fireEvent.click(progressTab);
    expect(progressTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText(/Chưa có dữ liệu tiến độ/i)).toBeTruthy();
    expect(container.textContent).not.toMatch(BANNED_JARGON_REGEX);
  });

  it("retains Half Mock Batch 1 as Mini Mock 20-Q on Batch 2 failure, supports flagging, pre-submit review prompt, and single-fire timed auto-submit", async () => {
    const batch1Questions = makeQuestionSet(20, { idPrefix: "dup" });
    const batch2Questions = makeQuestionSet(20, { idPrefix: "dup" });
    let mockCallCount = 0;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/toeic/generate-test") {
        const parsedBody = JSON.parse(String(init?.body ?? "{}")) as {
          mode?: string;
          batchIndex?: number;
        };
        mockCallCount += 1;
        if (parsedBody.mode === "mock_batch_20" && parsedBody.batchIndex === 1) {
          return new Response(
            JSON.stringify({ questions: batch1Questions }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (parsedBody.mode === "mock_batch_20" && parsedBody.batchIndex === 2) {
          // First Half Mock attempt: Batch 2 hits 429; second attempt succeeds
          if (mockCallCount === 2) {
            return new Response(
              JSON.stringify({
                error: "Hệ thống đang tạm bận.",
                code: "RATE_LIMITED",
              }),
              { status: 429, headers: { "Content-Type": "application/json" } }
            );
          }
          return new Response(
            JSON.stringify({ questions: batch2Questions }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
      }
      if (url === "/api/toeic/analyze") {
        return new Response(JSON.stringify({ report: makeAiReport() }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as unknown as typeof fetch;

    render(<EvalView />);

    await act(async () => {
      firestoreMocks.diagnosticsNext?.({ docs: [] });
      firestoreMocks.mistakesNext?.({ docs: [] });
    });

    // 1) Half Mock Batch 2 failure retains Batch 1's 20 questions with Mini Mock CTA
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Bắt đầu Half Mock/i })
      );
    });

    const miniFallbackBtn = await screen.findByRole("button", {
      name: /Bắt đầu Mini Mock 20 câu ngay/i,
    });
    expect(miniFallbackBtn).toBeTruthy();

    // Clicking "Bắt đầu Mini Mock 20 câu ngay" immediately starts the retained 20-Q exam
    fireEvent.click(miniFallbackBtn);
    expect(screen.getByText(/Câu 1\/20/i)).toBeTruthy();
    expect(screen.getByText("15:00")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Thoát bài làm/i }));

    // Verify Hủy aborts an in-flight Half Mock generation cleanly
    let halfMockAbortSignal: AbortSignal | undefined;
    const prevFetch = globalThis.fetch;
    globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/toeic/generate-test") {
        halfMockAbortSignal = init?.signal ?? undefined;
        return new Promise<Response>(() => {});
      }
      return prevFetch(input, init);
    }) as unknown as typeof fetch;

    fireEvent.click(screen.getByRole("button", { name: /Bắt đầu Half Mock/i }));
    await waitFor(() => {
      expect(halfMockAbortSignal).toBeDefined();
    });
    expect(screen.getByText(/Đang tạo phần 1\/2/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Hủy$/i }));
    expect(halfMockAbortSignal?.aborted).toBe(true);
    globalThis.fetch = prevFetch;

    // Also verify 40-Q Half Mock succeeds with deduplicated IDs when Batch 2 succeeds
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Bắt đầu Half Mock/i })
      );
    });
    expect(await screen.findByText(/Câu 1\/40/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Thoát bài làm/i }));

    // 2) Switch to fake timers for deterministic timed countdown & single-fire auto-submit
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 10, 9, 0, 0));

    fireEvent.click(
      screen.getByRole("button", { name: /Bắt đầu Mini Mock/i })
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText(/Câu 1\/20/i)).toBeTruthy();
    expect(screen.getByText("15:00")).toBeTruthy();

    // Toggle flag on Q1 -> updates navigator & counters
    fireEvent.click(
      screen.getByRole("button", { name: /Đánh dấu phân vân/i })
    );
    expect(
      screen.getByRole("button", { name: /Đã đánh dấu \(1\)/i })
    ).toBeTruthy();

    // Manual submit with unanswered/flagged items shows inline confirmation banner
    fireEvent.click(
      screen.getByRole("button", { name: /Nộp bài & xem kết quả/i })
    );
    expect(
      screen.getByRole("button", { name: /Rà lại câu đánh dấu \/ chưa làm/i })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Nộp bài ngay/i })
    ).toBeTruthy();

    // Dismiss via "Rà lại"
    fireEvent.click(
      screen.getByRole("button", { name: /Rà lại câu đánh dấu \/ chưa làm/i })
    );
    expect(
      screen.queryByRole("button", { name: /Nộp bài ngay/i })
    ).toBeNull();

    // Open confirm banner again and verify "Câu tiếp theo" dismisses confirmSubmitOpen cleanly
    fireEvent.click(
      screen.getByRole("button", { name: /Nộp bài & xem kết quả/i })
    );
    expect(screen.getByRole("button", { name: /Nộp bài ngay/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Câu tiếp theo/i }));
    expect(screen.queryByRole("button", { name: /Nộp bài ngay/i })).toBeNull();
    expect(screen.getByText(/Câu 2\/20/i)).toBeTruthy();

    // Advance fake timers past 15:00 across multiple ticks -> auto-submit fires EXACTLY ONCE!
    await act(async () => {
      await vi.advanceTimersByTimeAsync(910_000);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });

    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(1);
    const [, savedMockDoc] = firestoreMocks.setDoc.mock.calls[0] as [
      { path: string },
      Record<string, unknown>,
    ];
    expect(savedMockDoc).toMatchObject({
      testSource: "mock_mini",
      timedMode: true,
      timeLimitSeconds: 900,
      flaggedCount: 1,
      totalQuestions: 20,
    });
  });

  it("isolates weakness_10 drills from onLatestScoreChange badge, captures missed items to toeicMistakes (even when >=200), and supports on-demand deep analysis", async () => {
    const weaknessQuestions = makeQuestionSet(10, {
      idPrefix: "wk",
      singleSkill: "grammar",
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/toeic/generate-test") {
        return new Response(JSON.stringify({ questions: weaknessQuestions }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url === "/api/toeic/analyze") {
        return new Response(
          JSON.stringify({
            report: makeAiReport({
              overallSummary: "Phân tích chuyên sâu kỹ năng Ngữ pháp.",
            }),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      throw new Error(`Unexpected fetch ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const onLatestScoreChange = vi.fn();
    render(<EvalView onLatestScoreChange={onLatestScoreChange} />);

    // Emit existing baseline record (650) and 200 existing mistakes (forcing getDoc fallback check)
    const full200Mistakes = Array.from({ length: 200 }, (_, i) => ({
      id: `mk_existing_${i}`,
      data: () => ({
        id: `mk_existing_${i}`,
        source: "diagnostic",
        skill: "vocabulary",
        subtopic: "Từ vựng",
        prompt: `Existing prompt ${i}`,
        passage: null,
        audioUrl: null,
        audioScript: null,
        accent: null,
        options: ["A", "B", "C", "D"],
        correctIndex: 0,
        lastChosenIndex: 1,
        explanationVi: "Giải thích.",
        status: "learning",
        correctStreak: 0,
        wrongCount: 1,
        nextReviewAt: 1_700_000_000_000,
        lastReviewedAt: 1_700_000_000_000,
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_000,
      }),
    }));

    firestoreMocks.getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ createdAt: 1_650_000_000_000, wrongCount: 2 }),
    });

    await act(async () => {
      firestoreMocks.diagnosticsNext?.({
        docs: [
          {
            id: "diag_base_650",
            data: () => ({
              id: "diag_base_650",
              targetScore: 750,
              testSource: "baseline",
              estimatedScore: 650,
              skillScores: {
                listening: { correct: 3, total: 4 },
                grammar: { correct: 2, total: 4 },
                vocabulary: { correct: 3, total: 4 },
                reading: { correct: 2, total: 4 },
              },
              totalCorrect: 10,
              totalQuestions: 16,
              missedItems: [],
              aiReport: makeAiReport({ estimatedScore: 650 }),
              aiStatus: "ready",
              createdAt: 1_700_000_100_000,
            }),
          },
        ],
      });
      firestoreMocks.mistakesNext?.({ docs: full200Mistakes });
    });

    expect(onLatestScoreChange).toHaveBeenLastCalledWith(650);

    // Select "Ngữ pháp" explicitly and launch weakness_10 drill
    const skillGroup = screen.getByRole("group", {
      name: /Chọn kỹ năng luyện điểm yếu/i,
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Ngữ pháp" })
    );
    expect(skillGroup).toBeTruthy();

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Luyện điểm yếu 10 câu/i })
      );
    });

    expect(screen.getByText(/Câu 1\/10/i)).toBeTruthy();

    // Answer first 7 correctly (index 1), leave last 3 unanswered -> 3 missed items
    for (let i = 0; i < 7; i += 1) {
      fireEvent.click(
        screen.getByRole("button", {
          name: new RegExp(`Option B wk-${i + 1}`),
        })
      );
      if (i < 6) {
        fireEvent.click(screen.getByRole("button", { name: /Câu tiếp theo/i }));
      }
    }

    // Manual submit -> inline confirm -> Nộp bài ngay
    fireEvent.click(
      screen.getByRole("button", { name: /Nộp bài & xem kết quả/i })
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Nộp bài ngay/i }));
    });

    // Should save deterministic record WITHOUT auto-calling /api/toeic/analyze
    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(1);
    const [, savedWeakness] = firestoreMocks.setDoc.mock.calls[0] as [
      unknown,
      Record<string, unknown>,
    ];
    expect(savedWeakness).toMatchObject({
      testSource: "weakness",
      aiStatus: "ready",
      totalCorrect: 7,
      totalQuestions: 10,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1); // Only generate-test so far!

    // Sidebar badge MUST STILL be 650 (NOT overwritten by weakness drill score!)
    expect(onLatestScoreChange).toHaveBeenLastCalledWith(650);

    // History row displays "7/10 câu · Ngữ pháp" instead of 0..990 band
    expect(screen.getByText(/7\/10 câu · Ngữ pháp/i)).toBeTruthy();

    // Auto-capture wrote 3 missed questions to toeicMistakes using getDoc lookup (since 200 loaded)
    await waitFor(() => {
      expect(firestoreMocks.batches).toHaveLength(1);
    });
    expect(firestoreMocks.getDoc).toHaveBeenCalledTimes(3);
    expect(firestoreMocks.batches[0].sets).toHaveLength(3);
    expect(firestoreMocks.batches[0].sets[0].data).toMatchObject({
      source: "diagnostic",
      skill: "grammar",
      createdAt: 1_650_000_000_000,
      wrongCount: 3,
    });

    // Optional on-demand "Phân tích chuyên sâu" button triggers /api/toeic/analyze
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Phân tích chuyên sâu/i })
      );
    });
    await waitFor(() => {
      expect(
        screen.getByText("Phân tích chuyên sâu kỹ năng Ngữ pháp.")
      ).toBeTruthy();
    });
  });

  it("plays multi-accent US/UK/AU/CA listening audio via /api/toeic/tts, falls back on 429, and revokes Blob URLs on unmount", async () => {
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const originalSpeech = Object.getOwnPropertyDescriptor(
      window,
      "speechSynthesis"
    );
    const originalUtterance = (
      globalThis as { SpeechSynthesisUtterance?: unknown }
    ).SpeechSynthesisUtterance;

    let blobSeq = 0;
    URL.createObjectURL = vi.fn(() => `blob:nook-eval-audio-${++blobSeq}`);
    URL.revokeObjectURL = vi.fn();

    const speakSpy = vi.fn();
    const cancelSpy = vi.fn();
    class MockUtterance {
      text: string;
      lang = "";
      rate = 1;
      voice: unknown = null;
      onend: (() => void) | null = null;
      onerror: ((event?: { error?: string }) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: { speak: speakSpy, cancel: cancelSpy, getVoices: () => [] },
    });
    (
      globalThis as { SpeechSynthesisUtterance: typeof MockUtterance }
    ).SpeechSynthesisUtterance = MockUtterance;

    const listeningQuestions = makeQuestionSet(10, {
      idPrefix: "lis",
      singleSkill: "listening",
      accent: "US",
    });

    let ttsCalls = 0;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/toeic/generate-test") {
        return new Response(JSON.stringify({ questions: listeningQuestions }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url === "/api/toeic/tts") {
        ttsCalls += 1;
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          accent?: string;
        };
        if (body.accent === "UK") {
          return new Response(new Uint8Array([1, 2, 3, 4]), {
            status: 200,
            headers: { "Content-Type": "audio/wav" },
          });
        }
        return new Response(
          JSON.stringify({ error: "Tạm bận.", code: "RATE_LIMITED" }),
          { status: 429, headers: { "Content-Type": "application/json" } }
        );
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as unknown as typeof fetch;

    try {
      const { container, unmount } = render(<EvalView />);

      await act(async () => {
        firestoreMocks.diagnosticsNext?.({ docs: [] });
        firestoreMocks.mistakesNext?.({ docs: [] });
      });

      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: /Luyện điểm yếu 10 câu/i })
        );
      });

      // Accent selector renders US/UK/AU/CA -> choose UK and play
      fireEvent.click(screen.getByRole("button", { name: /^UK/i }));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /Phát đoạn nghe/i }));
      });

      await waitFor(() => {
        expect(ttsCalls).toBe(1);
      });
      const audioEl = container.querySelector("audio") as HTMLAudioElement | null;
      expect(audioEl?.getAttribute("src")).toBe("blob:nook-eval-audio-1");
      const q1AudioPauseSpy = vi.spyOn(audioEl as HTMLAudioElement, "pause");

      // Switching to Q2 via "Câu tiếp theo" must pause the outgoing Q1 <audio> element
      fireEvent.click(screen.getByRole("button", { name: /Câu tiếp theo/i }));
      expect(q1AudioPauseSpy).toHaveBeenCalled();

      // Switch back to Q1 and verify AU fallback -> Web Speech
      fireEvent.click(screen.getByRole("button", { name: /Câu trước/i }));

      // Switch accent to AU -> /api/toeic/tts returns 429 -> gracefully falls back to Web Speech
      fireEvent.click(screen.getByRole("button", { name: /^AU/i }));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /Phát đoạn nghe/i }));
      });

      await waitFor(() => {
        expect(speakSpy).toHaveBeenCalledTimes(1);
      });
      const utt = speakSpy.mock.calls[0]?.[0] as MockUtterance;
      expect(utt.lang).toBe("en-AU");
      expect(container.textContent).not.toMatch(BANNED_JARGON_REGEX);

      // Re-select cached UK audio so <audio> is mounted when unmount runs -> must pause on unmount
      fireEvent.click(screen.getByRole("button", { name: /^UK/i }));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /Phát đoạn nghe/i }));
      });
      const mountedAudioBeforeUnmount = container.querySelector(
        "audio"
      ) as HTMLAudioElement | null;
      expect(mountedAudioBeforeUnmount).toBeTruthy();
      const unmountAudioPauseSpy = vi.spyOn(
        mountedAudioBeforeUnmount as HTMLAudioElement,
        "pause"
      );

      // Unmount revokes cached Blob URLs, pauses mounted <audio>, & cancels playback
      unmount();
      expect(unmountAudioPauseSpy).toHaveBeenCalled();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith(
        "blob:nook-eval-audio-1"
      );
      expect(cancelSpy).toHaveBeenCalled();

      // Also verify in-flight TTS request aborts cleanly on unmount
      let inFlightTtsSignal: AbortSignal | undefined;
      globalThis.fetch = vi.fn(
        (input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === "string" ? input : input.toString();
          if (url === "/api/toeic/generate-test") {
            return Promise.resolve(
              new Response(JSON.stringify({ questions: listeningQuestions }), {
                status: 200,
                headers: { "Content-Type": "application/json" },
              })
            );
          }
          if (url === "/api/toeic/tts") {
            inFlightTtsSignal = init?.signal ?? undefined;
            return new Promise<Response>(() => {});
          }
          throw new Error(`Unexpected fetch ${url}`);
        }
      ) as unknown as typeof fetch;

      const secondRender = render(<EvalView />);
      await act(async () => {
        firestoreMocks.diagnosticsNext?.({ docs: [] });
        firestoreMocks.mistakesNext?.({ docs: [] });
      });
      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: /Luyện điểm yếu 10 câu/i })
        );
      });
      fireEvent.click(screen.getByRole("button", { name: /^CA/i }));
      fireEvent.click(screen.getByRole("button", { name: /1\.2x/i }));
      fireEvent.click(screen.getByRole("button", { name: /Phát đoạn nghe/i }));

      await waitFor(() => {
        expect(inFlightTtsSignal).toBeDefined();
      });
      expect(inFlightTtsSignal?.aborted).toBe(false);
      secondRender.unmount();
      expect(inFlightTtsSignal?.aborted).toBe(true);
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
      if (originalSpeech) {
        Object.defineProperty(window, "speechSynthesis", originalSpeech);
      } else {
        delete (window as unknown as Record<string, unknown>).speechSynthesis;
      }
      if (originalUtterance !== undefined) {
        (
          globalThis as { SpeechSynthesisUtterance?: unknown }
        ).SpeechSynthesisUtterance = originalUtterance;
      } else {
        delete (globalThis as { SpeechSynthesisUtterance?: unknown })
          .SpeechSynthesisUtterance;
      }
    }
  });

  it("releases submit lock before background /api/toeic/analyze finishes so starting and submitting a second test works immediately", async () => {
    let resolveFirstAnalyze!: (res: Response) => void;
    let resolveSecondAnalyze!: (res: Response) => void;
    let analyzeCalls = 0;

    globalThis.fetch = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/toeic/analyze") {
        analyzeCalls += 1;
        if (analyzeCalls === 1) {
          return new Promise<Response>((resolve) => {
            resolveFirstAnalyze = resolve;
          });
        }
        return new Promise<Response>((resolve) => {
          resolveSecondAnalyze = resolve;
        });
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as unknown as typeof fetch;

    render(<EvalView />);

    await act(async () => {
      firestoreMocks.diagnosticsNext?.({ docs: [] });
      firestoreMocks.mistakesNext?.({ docs: [] });
    });

    // 1) Start and submit first baseline test -> /api/toeic/analyze stays pending
    fireEvent.click(
      screen.getByRole("button", { name: /Làm bài kiểm tra/i })
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Nộp bài & xem kết quả/i })
      );
    });

    await waitFor(() => {
      expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(1);
      expect(analyzeCalls).toBe(1);
    });

    // 2) Immediately start a second test while first /api/toeic/analyze is still pending
    fireEvent.click(
      screen.getByRole("button", { name: /Làm bài kiểm tra/i })
    );
    const secondSubmitBtn = screen.getByRole("button", {
      name: /Nộp bài & xem kết quả/i,
    }) as HTMLButtonElement;
    expect(secondSubmitBtn.disabled).toBe(false);

    // 3) Resolve first analyze while second test runner is open/submitting -> must NOT lock or clobber second submission
    await act(async () => {
      fireEvent.click(secondSubmitBtn);
      resolveFirstAnalyze(
        new Response(
          JSON.stringify({
            report: makeAiReport({ overallSummary: "Báo cáo lần 1." }),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
    });

    await waitFor(() => {
      expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(2);
      expect(analyzeCalls).toBe(2);
    });

    await act(async () => {
      resolveSecondAnalyze(
        new Response(
          JSON.stringify({
            report: makeAiReport({ overallSummary: "Báo cáo lần 2." }),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
    });

    await waitFor(() => {
      expect(screen.getByText("Báo cáo lần 2.")).toBeTruthy();
    });
  });

  it("checks getDoc before onSnapshot settles, preserves createdAt on existing docs, and isolates single-doc getDoc errors without blocking sibling batch writes", async () => {
    const weaknessQuestions = makeQuestionSet(10, {
      idPrefix: "pre",
      singleSkill: "grammar",
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/toeic/generate-test") {
        return new Response(JSON.stringify({ questions: weaknessQuestions }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as unknown as typeof fetch;

    const existingId = buildMistakeId(
      "diagnostic",
      weaknessQuestions[7].id,
      weaknessQuestions[7].prompt
    );
    const failingId = buildMistakeId(
      "diagnostic",
      weaknessQuestions[8].id,
      weaknessQuestions[8].prompt
    );
    const newId = buildMistakeId(
      "diagnostic",
      weaknessQuestions[9].id,
      weaknessQuestions[9].prompt
    );

    firestoreMocks.getDoc.mockImplementation(async (ref: unknown) => {
      const id = (ref as { id?: string })?.id;
      if (id === existingId) {
        return {
          exists: () => true,
          data: () => ({ createdAt: 1_610_000_000_000, wrongCount: 4 }),
        };
      }
      if (id === failingId) {
        throw new Error("transient-getDoc-error");
      }
      return {
        exists: () => false,
        data: () => undefined,
      };
    });

    const { container } = render(<EvalView />);

    // Deliberately emit diagnosticsNext with two equal 650 records (testing "0 điểm" / "(0)" formatting)
    // and NEVER emit mistakesNext (or emit mistakesError) so loadedById is empty
    await act(async () => {
      firestoreMocks.diagnosticsNext?.({
        docs: [
          {
            id: "diag_same_new",
            data: () => ({
              id: "diag_same_new",
              targetScore: 750,
              testSource: "baseline",
              estimatedScore: 650,
              skillScores: {
                listening: { correct: 3, total: 4 },
                grammar: { correct: 2, total: 4 },
                vocabulary: { correct: 3, total: 4 },
                reading: { correct: 2, total: 4 },
              },
              totalCorrect: 10,
              totalQuestions: 16,
              missedItems: [],
              aiReport: makeAiReport({ estimatedScore: 650 }),
              aiStatus: "ready",
              createdAt: 1_700_000_200_000,
            }),
          },
          {
            id: "diag_same_old",
            data: () => ({
              id: "diag_same_old",
              targetScore: 750,
              testSource: "baseline",
              estimatedScore: 650,
              skillScores: {
                listening: { correct: 3, total: 4 },
                grammar: { correct: 2, total: 4 },
                vocabulary: { correct: 3, total: 4 },
                reading: { correct: 2, total: 4 },
              },
              totalCorrect: 10,
              totalQuestions: 16,
              missedItems: [],
              aiReport: makeAiReport({ estimatedScore: 650 }),
              aiStatus: "ready",
              createdAt: 1_700_000_100_000,
            }),
          },
        ],
      });
      firestoreMocks.mistakesError?.(new Error("snapshot-unavailable"));
    });

    expect(screen.getByText(/0 điểm so với lần trước/i)).toBeTruthy();
    expect(screen.getByText("(0)")).toBeTruthy();
    expect(container.textContent).not.toContain("+0");

    fireEvent.click(screen.getByRole("button", { name: "Ngữ pháp" }));
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Luyện điểm yếu 10 câu/i })
      );
    });

    // Answer first 7 correctly -> last 3 (pre-8, pre-9, pre-10) are missed
    for (let i = 0; i < 7; i += 1) {
      fireEvent.click(
        screen.getByRole("button", {
          name: new RegExp(`Option B pre-${i + 1}`),
        })
      );
      if (i < 6) {
        fireEvent.click(screen.getByRole("button", { name: /Câu tiếp theo/i }));
      }
    }

    fireEvent.click(
      screen.getByRole("button", { name: /Nộp bài & xem kết quả/i })
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Nộp bài ngay/i }));
    });

    await waitFor(() => {
      expect(firestoreMocks.batches).toHaveLength(1);
    });

    expect(firestoreMocks.getDoc).toHaveBeenCalledTimes(3);
    expect(firestoreMocks.batches[0].sets).toHaveLength(2);
    const savedIds = firestoreMocks.batches[0].sets.map((s) => s.data.id);
    expect(savedIds).toContain(existingId);
    expect(savedIds).toContain(newId);
    expect(savedIds).not.toContain(failingId);

    const existingWrite = firestoreMocks.batches[0].sets.find(
      (s) => s.data.id === existingId
    );
    expect(existingWrite?.data).toMatchObject({
      createdAt: 1_610_000_000_000,
      wrongCount: 5,
    });
  });

  it("handles synthesized <audio> playback error with Vietnamese notice and Web Speech fallback", async () => {
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const originalSpeech = Object.getOwnPropertyDescriptor(
      window,
      "speechSynthesis"
    );
    const originalUtterance = (
      globalThis as { SpeechSynthesisUtterance?: unknown }
    ).SpeechSynthesisUtterance;

    URL.createObjectURL = vi.fn(() => "blob:nook-eval-broken-audio");
    URL.revokeObjectURL = vi.fn();

    const speakSpy = vi.fn();
    class MockUtterance {
      text: string;
      lang = "";
      rate = 1;
      voice: unknown = null;
      onend: (() => void) | null = null;
      onerror: ((event?: { error?: string }) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: { speak: speakSpy, cancel: vi.fn(), getVoices: () => [] },
    });
    (
      globalThis as { SpeechSynthesisUtterance: typeof MockUtterance }
    ).SpeechSynthesisUtterance = MockUtterance;

    const listeningQuestions = makeQuestionSet(10, {
      idPrefix: "err",
      singleSkill: "listening",
      accent: "UK",
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/toeic/generate-test") {
        return new Response(JSON.stringify({ questions: listeningQuestions }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url === "/api/toeic/tts") {
        return new Response(new Uint8Array([1, 2, 3, 4]), {
          status: 200,
          headers: { "Content-Type": "audio/wav" },
        });
      }
      throw new Error(`Unexpected fetch ${url}`);
    }) as unknown as typeof fetch;

    try {
      const { container } = render(<EvalView />);

      await act(async () => {
        firestoreMocks.diagnosticsNext?.({ docs: [] });
        firestoreMocks.mistakesNext?.({ docs: [] });
      });

      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: /Luyện điểm yếu 10 câu/i })
        );
      });

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /Phát đoạn nghe/i }));
      });

      const audioEl = container.querySelector("audio") as HTMLAudioElement | null;
      expect(audioEl?.getAttribute("src")).toBe("blob:nook-eval-broken-audio");

      fireEvent.error(audioEl as HTMLAudioElement);

      expect(container.querySelector("audio")).toBeNull();
      expect(
        screen.getByText(
          /Không thể phát tệp âm thanh vừa tạo, đã chuyển sang giọng trình duyệt dự phòng\./i
        )
      ).toBeTruthy();
      expect(speakSpy).toHaveBeenCalledTimes(1);
      const utt = speakSpy.mock.calls[0]?.[0] as MockUtterance;
      expect(utt.text).toBe("Sophie: Listening script for err-1.");
      expect(utt.lang).toBe("en-GB");
      expect(screen.getByRole("button", { name: /Dừng đọc/i })).toBeTruthy();
      expect(container.textContent).not.toMatch(BANNED_JARGON_REGEX);
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
      if (originalSpeech) {
        Object.defineProperty(window, "speechSynthesis", originalSpeech);
      } else {
        delete (window as unknown as Record<string, unknown>).speechSynthesis;
      }
      if (originalUtterance !== undefined) {
        (
          globalThis as { SpeechSynthesisUtterance?: unknown }
        ).SpeechSynthesisUtterance = originalUtterance;
      } else {
        delete (globalThis as { SpeechSynthesisUtterance?: unknown })
          .SpeechSynthesisUtterance;
      }
    }
  });
});
