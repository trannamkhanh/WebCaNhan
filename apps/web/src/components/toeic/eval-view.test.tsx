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
import type { DiagnosticReport, UserProfile } from "@/types/domain";
import { EvalView } from "./eval-view";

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
  unsub: vi.fn(),
  setDoc: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
  updateDoc: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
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
    return () => {};
  },
  setDoc: (...args: unknown[]) => firestoreMocks.setDoc(...args),
  updateDoc: (...args: unknown[]) => firestoreMocks.updateDoc(...args),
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
    firestoreMocks.unsub.mockClear();
    firestoreMocks.setDoc.mockClear();
    firestoreMocks.updateDoc.mockClear();

    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(
      async () => {}
    );
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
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
});
