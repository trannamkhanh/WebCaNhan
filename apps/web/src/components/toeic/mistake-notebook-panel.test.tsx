import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DiagnosticSkill, ToeicMistakeDoc } from "@/types/domain";
import { MistakeNotebookPanel } from "./mistake-notebook-panel";

const BANNED_JARGON_REGEX =
  /\b(gemini|tts|pcm|wav|lcs|firestore|api|model|vercel|blob)\b/i;

function makeMistake(
  overrides: Partial<ToeicMistakeDoc> & { id: string }
): ToeicMistakeDoc {
  const now = Date.now();
  return {
    source: "diagnostic",
    skill: "grammar",
    subtopic: "Từ loại (Word Form)",
    prompt: "The director asked the team to submit the ____ report by Friday.",
    passage: null,
    audioUrl: null,
    audioScript: null,
    accent: null,
    options: ["finance", "financial", "financially", "financed"],
    correctIndex: 1,
    lastChosenIndex: 0,
    explanationVi:
      "Trước danh từ 'report' cần tính từ 'financial' để bổ nghĩa.",
    status: "learning",
    correctStreak: 0,
    wrongCount: 1,
    nextReviewAt: now - 60_000,
    lastReviewedAt: now - 3_600_000,
    createdAt: now - 7_200_000,
    updatedAt: now - 3_600_000,
    ...overrides,
  };
}

describe("MistakeNotebookPanel", () => {
  const originalFetch = globalThis.fetch;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    let seq = 0;
    URL.createObjectURL = vi.fn(() => `blob:nook-mistake-audio-${++seq}`);
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(
      async () => {}
    );
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it("renders summary counts, filters by skill & status, triggers weakness drill, and deletes safely", async () => {
    const now = Date.now();
    const mistakes: ToeicMistakeDoc[] = [
      makeMistake({
        id: "mk_due_grammar",
        skill: "grammar",
        subtopic: "Câu điều kiện",
        prompt: "If the shipment ____ earlier, we would avoid delays.",
        wrongCount: 2,
        status: "learning",
        nextReviewAt: now - 10_000,
      }),
      makeMistake({
        id: "mk_due_listening",
        source: "listening",
        skill: "listening",
        subtopic: "Part 2 — Hỏi đáp",
        prompt: "Where is the quarterly briefing taking place?",
        audioUrl: "/audio/diag-l1.mp3",
        wrongCount: 1,
        status: "learning",
        nextReviewAt: now - 5_000,
      }),
      makeMistake({
        id: "mk_learning_future",
        skill: "vocabulary",
        subtopic: "Từ vựng hợp đồng",
        prompt: "Please sign the ____ before Monday.",
        status: "learning",
        correctStreak: 1,
        nextReviewAt: now + 86_400_000,
      }),
      makeMistake({
        id: "mk_mastered_reading",
        skill: "reading",
        subtopic: "Email thông báo",
        prompt: "Why did Ms. Tran reschedule the orientation?",
        passage: "Due to facility maintenance, the orientation moves to Room 4B.",
        status: "mastered",
        correctStreak: 3,
        nextReviewAt: now + 7 * 86_400_000,
      }),
    ];

    const onStartWeaknessDrill = vi.fn<
      (skill: DiagnosticSkill, subtopic: string) => void
    >(() => {});
    const onDeleteMistake = vi.fn<(id: string) => Promise<void>>(async () => {});

    const { container } = render(
      <MistakeNotebookPanel
        mistakes={mistakes}
        loading={false}
        isDemoMode={true}
        onReviewMistake={vi.fn(async () => {})}
        onDeleteMistake={onDeleteMistake}
        onStartWeaknessDrill={onStartWeaknessDrill}
      />
    );

    expect(container.textContent).not.toMatch(BANNED_JARGON_REGEX);

    const summary = screen.getByLabelText(/Tổng quan sổ lỗi sai/i);
    expect(within(summary).getByText(/Cần ôn hôm nay/i)).toBeTruthy();
    expect(within(summary).getByText("2")).toBeTruthy();
    expect(within(summary).getByText(/Đang ôn/i)).toBeTruthy();
    expect(within(summary).getByText("3")).toBeTruthy();
    expect(within(summary).getByText(/Đã vững/i)).toBeTruthy();
    expect(within(summary).getByText("1")).toBeTruthy();

    expect(
      screen.getByRole("button", { name: /Bắt đầu ôn \(2 câu đến hạn\)/i })
    ).toBeTruthy();

    // Filter by skill: Nghe hiểu
    const skillGroup = screen.getByRole("group", { name: /Lọc theo kỹ năng/i });
    fireEvent.click(within(skillGroup).getByRole("button", { name: "Nghe hiểu" }));
    expect(
      screen.getByText(/Where is the quarterly briefing taking place\?/i)
    ).toBeTruthy();
    expect(
      screen.queryByText(/If the shipment ____ earlier/i)
    ).toBeNull();

    // Reset skill to Tất cả, filter by status: Đã vững
    fireEvent.click(within(skillGroup).getByRole("button", { name: "Tất cả" }));
    const statusGroup = screen.getByRole("group", {
      name: /Lọc theo trạng thái/i,
    });
    fireEvent.click(
      within(statusGroup).getByRole("button", { name: "Đã vững" })
    );
    expect(
      screen.getByText(/Why did Ms\. Tran reschedule the orientation\?/i)
    ).toBeTruthy();
    expect(screen.queryByText(/Please sign the ____ before Monday\./i)).toBeNull();

    // Filter by status: Đến hạn
    fireEvent.click(
      within(statusGroup).getByRole("button", { name: "Đến hạn" })
    );
    expect(
      screen.getByText(/If the shipment ____ earlier/i)
    ).toBeTruthy();
    expect(
      screen.queryByText(/Why did Ms\. Tran reschedule the orientation\?/i)
    ).toBeNull();

    // Expand grammar mistake card and verify explanation + CTA + delete
    const grammarCard = screen
      .getByText(/If the shipment ____ earlier/i)
      .closest("article") as HTMLElement;
    fireEvent.click(
      within(grammarCard).getByRole("button", { name: /Xem chi tiết/i })
    );
    expect(
      within(grammarCard).getByText(/Trước danh từ 'report'/i)
    ).toBeTruthy();

    fireEvent.click(
      within(grammarCard).getByRole("button", {
        name: /Luyện 10 câu chủ điểm này/i,
      })
    );
    expect(onStartWeaknessDrill).toHaveBeenCalledWith(
      "grammar",
      "Câu điều kiện"
    );

    await act(async () => {
      fireEvent.click(
        within(grammarCard).getByRole("button", { name: /Xóa/i })
      );
    });
    expect(onDeleteMistake).toHaveBeenCalledWith("mk_due_grammar");
  });

  it("runs interactive SRS review mode: wrong choice increments wrongCount, right choice advances correctStreak", async () => {
    const now = Date.now();
    const card1 = makeMistake({
      id: "mk_first",
      skill: "grammar",
      subtopic: "Thì động từ",
      prompt: "First due question ____.",
      options: ["go", "went", "gone", "going"],
      correctIndex: 1,
      wrongCount: 2,
      correctStreak: 1,
      nextReviewAt: now - 60_000,
      explanationVi: "Dùng quá khứ đơn 'went' cho mốc thời gian đã qua.",
    });
    const card2 = makeMistake({
      id: "mk_second",
      skill: "reading",
      subtopic: "Thông báo nội bộ",
      prompt: "Second due question?",
      passage: "All staff must submit expense receipts by Wednesday.",
      options: ["Monday", "Tuesday", "Wednesday", "Friday"],
      correctIndex: 2,
      wrongCount: 1,
      correctStreak: 2,
      nextReviewAt: now - 30_000,
      explanationVi: "Thông báo ghi rõ hạn chót là Wednesday.",
    });

    const onReviewMistake = vi.fn<(updated: ToeicMistakeDoc) => Promise<void>>(
      async () => {}
    );

    function Harness() {
      const [items, setItems] = React.useState<ToeicMistakeDoc[]>([
        card1,
        card2,
      ]);
      return (
        <MistakeNotebookPanel
          mistakes={items}
          loading={false}
          isDemoMode={true}
          onReviewMistake={async (updated) => {
            await onReviewMistake(updated);
            setItems((prev) =>
              prev.map((m) => (m.id === updated.id ? updated : m))
            );
          }}
          onDeleteMistake={vi.fn(async () => {})}
          onStartWeaknessDrill={vi.fn()}
        />
      );
    }

    render(<Harness />);

    fireEvent.click(
      screen.getByRole("button", { name: /Bắt đầu ôn \(2 câu đến hạn\)/i })
    );

    expect(screen.getByText(/Câu 1\/2/i)).toBeTruthy();
    expect(screen.getByText(/First due question ____\./i)).toBeTruthy();

    // Choose wrong option ("go", index 0)
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /A\.\s*go\b/i }));
    });

    expect(onReviewMistake).toHaveBeenCalledTimes(1);
    const firstUpdate = onReviewMistake.mock.calls[0]?.[0];
    expect(firstUpdate?.id).toBe("mk_first");
    expect(firstUpdate?.wrongCount).toBe(3);
    expect(firstUpdate?.correctStreak).toBe(0);
    expect(firstUpdate?.status).toBe("learning");
    expect(firstUpdate?.lastChosenIndex).toBe(0);
    expect(
      screen.getByText(/Dùng quá khứ đơn 'went' cho mốc thời gian đã qua\./i)
    ).toBeTruthy();

    // Advance to second card
    fireEvent.click(screen.getByRole("button", { name: /Câu tiếp theo/i }));
    expect(screen.getByText(/Câu 2\/2/i)).toBeTruthy();
    expect(
      screen.getByText(/All staff must submit expense receipts by Wednesday\./i)
    ).toBeTruthy();

    // Choose right option ("Wednesday", index 2) -> streak 2 -> 3 => mastered!
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /C\.\s*Wednesday\b/i })
      );
    });

    expect(onReviewMistake).toHaveBeenCalledTimes(2);
    const secondUpdate = onReviewMistake.mock.calls[1]?.[0];
    expect(secondUpdate?.id).toBe("mk_second");
    expect(secondUpdate?.correctStreak).toBe(3);
    expect(secondUpdate?.wrongCount).toBe(1);
    expect(secondUpdate?.status).toBe("mastered");

    fireEvent.click(
      screen.getByRole("button", { name: /Hoàn thành lượt ôn/i })
    );
    expect(screen.getByText(/Hoàn thành lượt ôn tập/i)).toBeTruthy();
  });

  it("synthesizes audio for listening mistakes, supports accents, and cleans up audio/cache on card change and unmount", async () => {
    const now = Date.now();
    const listeningScriptMistake = makeMistake({
      id: "mk_listen_script",
      source: "diagnostic",
      skill: "listening",
      subtopic: "Part 3 — Hội thoại văn phòng",
      prompt: "What does the woman suggest doing tomorrow?",
      audioUrl: null,
      audioScript: "Woman: Let's reschedule the budget review to 9 a.m.",
      accent: "US",
      options: [
        "Cancel the budget",
        "Move the meeting to 9 a.m.",
        "Hire a contractor",
        "Send a printed memo",
      ],
      correctIndex: 1,
      nextReviewAt: now - 60_000,
    });
    const staticAudioMistake = makeMistake({
      id: "mk_listen_static",
      source: "listening",
      skill: "listening",
      subtopic: "Part 2 — Hỏi đường",
      prompt: "Where is the conference room?",
      audioUrl: "/audio/diag-l1.mp3",
      audioScript: "It is on the third floor.",
      accent: "UK",
      nextReviewAt: now - 10_000,
    });

    const fetchMock = vi.fn(async () => {
      return new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: { "Content-Type": "audio/wav" },
      });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const getIdToken = vi.fn(async () => "token-xyz");

    const { container, unmount } = render(
      <MistakeNotebookPanel
        mistakes={[listeningScriptMistake, staticAudioMistake]}
        loading={false}
        isDemoMode={false}
        getIdToken={getIdToken}
        onReviewMistake={vi.fn(async () => {})}
        onDeleteMistake={vi.fn(async () => {})}
        onStartWeaknessDrill={vi.fn()}
      />
    );

    fireEvent.click(
      screen.getByRole("button", { name: /Bắt đầu ôn \(2 câu đến hạn\)/i })
    );

    // Switch accent to UK and synthesize
    fireEvent.click(screen.getByRole("button", { name: /UK/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Phát đoạn nghe/i }));
    });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    const audioEl = container.querySelector("audio") as HTMLAudioElement | null;
    expect(audioEl?.getAttribute("src")).toBe("blob:nook-mistake-audio-1");

    // Answer card 1 and move to card 2 -> must pause audio & revoke Blob URL
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /B\.\s*Move the meeting to 9 a\.m\./i })
      );
    });
    fireEvent.click(screen.getByRole("button", { name: /Câu tiếp theo/i }));

    expect(URL.revokeObjectURL).toHaveBeenCalledWith(
      "blob:nook-mistake-audio-1"
    );
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();

    // Card 2 uses static audioUrl directly
    const staticAudioEl = container.querySelector(
      "audio"
    ) as HTMLAudioElement | null;
    expect(staticAudioEl?.getAttribute("src")).toBe("/audio/diag-l1.mp3");

    unmount();
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
  });

  it("aborts in-flight TTS requests and cancels Web Speech fallback on exit and unmount", async () => {
    const originalSpeech = Object.getOwnPropertyDescriptor(
      window,
      "speechSynthesis"
    );
    const originalUtterance = (
      globalThis as { SpeechSynthesisUtterance?: unknown }
    ).SpeechSynthesisUtterance;

    const cancelSpy = vi.fn();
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
        cancel: cancelSpy,
        getVoices: () => [],
      },
    });
    (
      globalThis as { SpeechSynthesisUtterance: typeof MockUtterance }
    ).SpeechSynthesisUtterance = MockUtterance;

    try {
      // 1) Demo Mode uses Web Speech fallback and cancels on exit
      const now = Date.now();
      const scriptMistake = makeMistake({
        id: "mk_ws_cleanup",
        skill: "listening",
        audioScript: "Man: The train arrives at platform four.",
        nextReviewAt: now - 10_000,
      });

      const { rerender, unmount } = render(
        <MistakeNotebookPanel
          mistakes={[scriptMistake]}
          loading={false}
          isDemoMode={true}
          onReviewMistake={vi.fn(async () => {})}
          onDeleteMistake={vi.fn(async () => {})}
          onStartWeaknessDrill={vi.fn()}
        />
      );

      fireEvent.click(
        screen.getByRole("button", { name: /Bắt đầu ôn \(1 câu đến hạn\)/i })
      );
      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: /Phát đoạn nghe/i })
        );
      });
      expect(speakSpy).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: /Thoát ôn tập/i }));
      expect(cancelSpy).toHaveBeenCalled();

      // 2) Live Mode aborts in-flight TTS fetch when unmounting
      let capturedSignal: AbortSignal | undefined;
      globalThis.fetch = vi.fn(
        (_input: RequestInfo | URL, init?: RequestInit) => {
          capturedSignal = init?.signal ?? undefined;
          return new Promise<Response>(() => {});
        }
      ) as unknown as typeof fetch;

      rerender(
        <MistakeNotebookPanel
          mistakes={[scriptMistake]}
          loading={false}
          isDemoMode={false}
          getIdToken={async () => "token-live"}
          onReviewMistake={vi.fn(async () => {})}
          onDeleteMistake={vi.fn(async () => {})}
          onStartWeaknessDrill={vi.fn()}
        />
      );

      fireEvent.click(
        screen.getByRole("button", { name: /Bắt đầu ôn \(1 câu đến hạn\)/i })
      );
      fireEvent.click(screen.getByRole("button", { name: /Phát đoạn nghe/i }));

      await waitFor(() => {
        expect(capturedSignal).toBeDefined();
      });
      expect(capturedSignal?.aborted).toBe(false);

      unmount();
      expect(capturedSignal?.aborted).toBe(true);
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

  it("handles async review/delete errors gracefully with zero unhandled rejections", async () => {
    const unhandledErrors: unknown[] = [];
    const onUnhandled = (event: PromiseRejectionEvent) => {
      unhandledErrors.push(event.reason);
    };
    window.addEventListener("unhandledrejection", onUnhandled);

    try {
      const dueCard = makeMistake({
        id: "mk_err",
        prompt: "Error handling test question ____.",
      });
      const onReviewMistake = vi.fn(async () => {
        throw new Error("network error");
      });
      const onDeleteMistake = vi.fn(async () => {
        throw new Error("delete error");
      });

      render(
        <MistakeNotebookPanel
          mistakes={[dueCard]}
          loading={false}
          isDemoMode={false}
          onReviewMistake={onReviewMistake}
          onDeleteMistake={onDeleteMistake}
          onStartWeaknessDrill={vi.fn()}
        />
      );

      // Delete failure shows clean alert without unhandled rejection
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /Xóa/i }));
      });
      expect(screen.getByRole("alert")).toBeTruthy();

      // Enter review mode and trigger review failure
      fireEvent.click(
        screen.getByRole("button", { name: /Bắt đầu ôn \(1 câu đến hạn\)/i })
      );
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /B\.\s*financial/i }));
      });
      expect(screen.getByRole("alert")).toBeTruthy();
      expect(unhandledErrors).toHaveLength(0);
    } finally {
      window.removeEventListener("unhandledrejection", onUnhandled);
    }
  });
});
