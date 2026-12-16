import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TOEIC_STARTER_VOCAB } from "@/data/toeic-vocab";
import type { UserProfile } from "@/types/domain";
import { VocabView } from "./vocab-view";

const authState = vi.hoisted(() => ({
  isDemoMode: true,
  uid: "demo-user",
  profile: {
    uid: "demo-user",
    email: "demo@nook.local",
    displayName: "Demo",
    photoURL: null,
    weatherCity: null,
    weatherLat: null,
    weatherLon: null,
    toeicTargetScore: 750,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  } as UserProfile | null,
}));

const firestoreMocks = vi.hoisted(() => ({
  progressNext: null as
    | ((snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => void)
    | null,
  progressError: null as ((err: Error) => void) | null,
  customNext: null as
    | ((snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => void)
    | null,
  customError: null as ((err: Error) => void) | null,
  unsubProgress: vi.fn(),
  unsubCustom: vi.fn(),
  setDoc: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
  deleteDoc: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
  batchSet: vi.fn<(...args: unknown[]) => void>(),
  batchCommit: vi.fn<() => Promise<void>>(async () => {}),
}));

vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({
    status: "ready",
    user: {
      uid: authState.uid,
      email: authState.isDemoMode ? "demo@nook.local" : "user@nook.local",
      displayName: "Người dùng",
      photoURL: null,
    },
    profile: authState.profile,
    isOwner: false,
    errorMessage: null,
    getIdToken: vi.fn(),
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
    onNext: (snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => void,
    onError?: (err: Error) => void
  ) => {
    if (target.path.endsWith("/vocabProgress")) {
      firestoreMocks.progressNext = onNext;
      firestoreMocks.progressError = onError ?? null;
      return firestoreMocks.unsubProgress;
    }
    if (target.path.endsWith("/customVocab")) {
      firestoreMocks.customNext = onNext;
      firestoreMocks.customError = onError ?? null;
      return firestoreMocks.unsubCustom;
    }
    return () => {};
  },
  setDoc: (...args: unknown[]) => firestoreMocks.setDoc(...args),
  deleteDoc: (...args: unknown[]) => firestoreMocks.deleteDoc(...args),
  writeBatch: () => ({
    set: (...args: unknown[]) => firestoreMocks.batchSet(...args),
    commit: () => firestoreMocks.batchCommit(),
  }),
}));

describe("VocabView", () => {
  const originalSpeechSynthesis = Object.getOwnPropertyDescriptor(
    window,
    "speechSynthesis"
  );
  const originalUtterance = (
    globalThis as { SpeechSynthesisUtterance?: unknown }
  ).SpeechSynthesisUtterance;

  beforeEach(() => {
    authState.isDemoMode = true;
    authState.uid = "demo-user";
    authState.profile = {
      uid: "demo-user",
      email: "demo@nook.local",
      displayName: "Demo",
      photoURL: null,
      weatherCity: null,
      weatherLat: null,
      weatherLon: null,
      toeicTargetScore: 750,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
    };

    firestoreMocks.progressNext = null;
    firestoreMocks.progressError = null;
    firestoreMocks.customNext = null;
    firestoreMocks.customError = null;
    firestoreMocks.unsubProgress.mockClear();
    firestoreMocks.unsubCustom.mockClear();
    firestoreMocks.setDoc.mockClear();
    firestoreMocks.deleteDoc.mockClear();
    firestoreMocks.batchSet.mockClear();
    firestoreMocks.batchCommit.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    if (originalSpeechSynthesis) {
      Object.defineProperty(window, "speechSynthesis", originalSpeechSynthesis);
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
  });

  it("defaults to nearest profile tier (750), respects initialTier override, and emits due count", () => {
    const onDueCountChange = vi.fn();
    const { rerender } = render(
      <VocabView onDueCountChange={onDueCountChange} />
    );

    expect(
      screen.getByRole("tab", { name: "750" }).getAttribute("aria-selected")
    ).toBe("true");
    expect(onDueCountChange).toHaveBeenLastCalledWith(
      TOEIC_STARTER_VOCAB.length
    );

    rerender(
      <VocabView initialTier={900} onDueCountChange={onDueCountChange} />
    );
    expect(
      screen.getByRole("tab", { name: "900+" }).getAttribute("aria-selected")
    ).toBe("true");
  });

  it("flips flashcard on click, speaks with US/UK toggle safely, and handles Web Speech errors", () => {
    const speakSpy = vi.fn();
    const cancelSpy = vi.fn();
    class MockUtterance {
      text: string;
      lang = "";
      rate = 1;
      voice: unknown = null;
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

    const { container } = render(<VocabView initialTier={450} />);

    // First word in 450 tier is "schedule"
    const frontFlipBtn = screen.getByRole("button", {
      name: "Lật thẻ từ vựng schedule",
    });
    expect(frontFlipBtn.getAttribute("aria-pressed")).toBe("false");

    // Verify no nested interactive button/role="button" elements exist
    const allInteractive = container.querySelectorAll('button, [role="button"]');
    for (const el of allInteractive) {
      expect(el.parentElement?.closest('button, [role="button"]')).toBeNull();
    }

    // Hidden face buttons must be non-focusable and disabled
    const hiddenBeforeFlip = container.querySelectorAll('[aria-hidden="true"] button');
    expect(hiddenBeforeFlip.length).toBeGreaterThan(0);
    for (const btn of hiddenBeforeFlip) {
      expect((btn as HTMLButtonElement).disabled).toBe(true);
      expect(btn.getAttribute("tabindex")).toBe("-1");
    }

    // Speak in US accent without flipping the card
    fireEvent.click(screen.getByRole("button", { name: "Phát âm từ schedule" }));
    expect(speakSpy).toHaveBeenCalledTimes(1);
    expect(speakSpy.mock.calls[0][0].lang).toBe("en-US");
    expect(frontFlipBtn.getAttribute("aria-pressed")).toBe("false");

    // Switch to UK accent and speak again
    fireEvent.click(screen.getByRole("button", { name: "UK" }));
    fireEvent.click(screen.getByRole("button", { name: "Phát âm từ schedule" }));
    expect(speakSpy).toHaveBeenCalledTimes(2);
    expect(speakSpy.mock.calls[1][0].lang).toBe("en-GB");

    // Web Speech "canceled" / "interrupted" events must NOT show error banner
    act(() => {
      const utt = speakSpy.mock.calls[1][0] as MockUtterance;
      utt.onerror?.({ error: "canceled" });
      utt.onerror?.({ error: "interrupted" });
    });
    expect(screen.queryByRole("alert")).toBeNull();

    // Non-canceled Web Speech errors still show fallback banner
    act(() => {
      const utt = speakSpy.mock.calls[1][0] as MockUtterance;
      utt.onerror?.({ error: "audio-hardware" });
    });
    expect(screen.getByRole("alert").textContent).toMatch(/phát âm/i);

    // Flip card to back face
    fireEvent.click(frontFlipBtn);
    const backFlipBtn = screen.getByRole("button", {
      name: "Úp lại thẻ từ vựng schedule",
    });
    expect(backFlipBtn.getAttribute("aria-pressed")).toBe("true");
    expect((backFlipBtn as HTMLButtonElement).disabled).toBe(false);
    expect(backFlipBtn.getAttribute("tabindex")).toBe("0");

    // Hidden front face buttons must now be non-focusable and disabled
    const hiddenAfterFlip = container.querySelectorAll('[aria-hidden="true"] button');
    expect(hiddenAfterFlip.length).toBeGreaterThan(0);
    for (const btn of hiddenAfterFlip) {
      expect((btn as HTMLButtonElement).disabled).toBe(true);
      expect(btn.getAttribute("tabindex")).toBe("-1");
    }

    // Simulate Web Speech runtime throw on the flipped face -> shows polite Vietnamese fallback without crashing
    speakSpy.mockImplementationOnce(() => {
      throw new Error("Speech blocked");
    });
    fireEvent.click(screen.getByRole("button", { name: "Nghe lại từ schedule" }));
    expect(screen.getByRole("alert").textContent).toMatch(/phát âm/i);

    // Simulate missing speechSynthesis API -> shows unsupported message cleanly
    delete (window as unknown as Record<string, unknown>).speechSynthesis;
    fireEvent.click(screen.getByRole("button", { name: "Nghe lại từ schedule" }));
    expect(screen.getByRole("alert").textContent).toMatch(/chưa hỗ trợ phát âm/i);
  });

  it("persists SRS ratings to Firestore /users/{uid}/vocabProgress/{wordId} with exact schema parity", async () => {
    authState.isDemoMode = false;
    authState.uid = "user-abc";

    const onDueCountChange = vi.fn();
    render(
      <VocabView initialTier={450} onDueCountChange={onDueCountChange} />
    );

    await act(async () => {
      firestoreMocks.progressNext?.({ docs: [] });
      firestoreMocks.customNext?.({ docs: [] });
    });

    const easyBtn = screen.getByRole("button", { name: /Đã thuộc/i });
    await act(async () => {
      fireEvent.click(easyBtn);
    });

    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(1);
    const [docRef, payload] = firestoreMocks.setDoc.mock.calls[0] as unknown as [
      { path: string },
      Record<string, unknown>,
    ];
    expect(docRef.path).toBe("users/user-abc/vocabProgress/v450-01");
    expect(Object.keys(payload).sort()).toEqual([
      "correctCount",
      "lastReviewedAt",
      "nextReviewAt",
      "status",
      "tier",
      "wordId",
      "wrongCount",
    ]);
    expect(payload.wordId).toBe("v450-01");
    expect(payload.tier).toBe(450);
    expect(payload.status).toBe("mastered");
    expect(payload.correctCount).toBe(1);
    expect(payload.wrongCount).toBe(0);
    expect(onDueCountChange).toHaveBeenLastCalledWith(
      TOEIC_STARTER_VOCAB.length - 1
    );
  });

  it("validates, creates, and deletes custom words via '+ Thêm từ' dialog (Escape to close)", async () => {
    authState.isDemoMode = false;
    authState.uid = "user-abc";

    render(<VocabView initialTier={600} />);

    await act(async () => {
      firestoreMocks.progressNext?.({ docs: [] });
      firestoreMocks.customNext?.({ docs: [] });
    });

    fireEvent.click(screen.getByRole("button", { name: /Thêm từ/i }));
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");

    // Escape closes dialog
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    // Reopen and test empty validation
    fireEvent.click(screen.getByRole("button", { name: /Thêm từ/i }));
    const activeDialog = screen.getByRole("dialog");
    fireEvent.click(within(activeDialog).getByRole("button", { name: /Lưu từ/i }));
    expect(within(activeDialog).getByRole("alert").textContent).toMatch(
      /từ vựng/i
    );
    expect(firestoreMocks.setDoc).not.toHaveBeenCalled();

    // Fill valid custom word
    fireEvent.change(within(activeDialog).getByLabelText(/Từ tiếng Anh/i), {
      target: { value: "onboarding" },
    });
    fireEvent.change(within(activeDialog).getByLabelText(/Nghĩa tiếng Việt/i), {
      target: { value: "quy trình hội nhập nhân viên mới" },
    });
    fireEvent.change(within(activeDialog).getByLabelText(/Phiên âm IPA/i), {
      target: { value: "/ˈɑːn.bɔːr.dɪŋ/" },
    });

    await act(async () => {
      fireEvent.click(within(activeDialog).getByRole("button", { name: /Lưu từ/i }));
    });

    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(1);
    const [customRef, customPayload] = firestoreMocks.setDoc.mock.calls[0] as unknown as [
      { path: string; id: string },
      Record<string, unknown>,
    ];
    expect(customRef.path).toMatch(/^users\/user-abc\/customVocab\/cv_/);
    expect(customPayload.id).toBe(customRef.id);
    expect(customPayload.word).toBe("onboarding");
    expect(customPayload.meaningVi).toBe("quy trình hội nhập nhân viên mới");
    expect(customPayload.isCustom).toBe(true);
    expect(typeof customPayload.createdAt).toBe("number");
    expect(screen.queryByRole("dialog")).toBeNull();

    // Simulate snapshot arrival & test delete
    await act(async () => {
      firestoreMocks.customNext?.({
        docs: [
          {
            id: customRef.id,
            data: () => customPayload,
          },
        ],
      });
    });

    fireEvent.click(screen.getByRole("tab", { name: /Từ của tôi/i }));
    const deleteBtn = screen.getByRole("button", { name: /Xóa từ onboarding/i });
    await act(async () => {
      fireEvent.click(deleteBtn);
    });
    expect(firestoreMocks.deleteDoc).toHaveBeenCalledWith(
      expect.objectContaining({
        path: `users/user-abc/customVocab/${customRef.id}`,
      })
    );
  });

  it("runs a 10-question quick quiz and persists SRS updates on completion", async () => {
    authState.isDemoMode = false;
    authState.uid = "user-quiz";

    render(<VocabView initialTier={600} />);

    await act(async () => {
      firestoreMocks.progressNext?.({ docs: [] });
      firestoreMocks.customNext?.({ docs: [] });
    });

    fireEvent.click(screen.getByRole("tab", { name: /Trắc nghiệm nhanh/i }));
    expect(screen.getByText(/Câu 1 \/ 10/i)).toBeTruthy();

    for (let i = 0; i < 10; i += 1) {
      const optionButtons = screen
        .getAllByRole("button")
        .filter((btn) => btn.getAttribute("data-quiz-option") === "true");
      expect(optionButtons).toHaveLength(4);
      fireEvent.click(optionButtons[0]);

      const nextBtn = screen.getByRole("button", {
        name: i === 9 ? /Xem kết quả/i : /Câu tiếp theo/i,
      });
      await act(async () => {
        fireEvent.click(nextBtn);
      });
    }

    expect(screen.getByText(/Hoàn thành bài kiểm tra/i)).toBeTruthy();
    expect(firestoreMocks.batchSet).toHaveBeenCalledTimes(10);
    expect(firestoreMocks.batchCommit).toHaveBeenCalledTimes(1);
  });

  it("retains finished quiz updates and shows 'Thử lưu lại' when batch.commit() fails", async () => {
    authState.isDemoMode = false;
    authState.uid = "user-quiz-retry";
    const onDueCountChange = vi.fn();

    render(
      <VocabView initialTier={600} onDueCountChange={onDueCountChange} />
    );

    await act(async () => {
      firestoreMocks.progressNext?.({ docs: [] });
      firestoreMocks.customNext?.({ docs: [] });
    });

    fireEvent.click(screen.getByRole("tab", { name: /Trắc nghiệm nhanh/i }));
    firestoreMocks.batchCommit.mockRejectedValueOnce(new Error("offline"));

    for (let i = 0; i < 10; i += 1) {
      const optionButtons = screen
        .getAllByRole("button")
        .filter((btn) => btn.getAttribute("data-quiz-option") === "true");
      fireEvent.click(optionButtons[0]);

      const nextBtn = screen.getByRole("button", {
        name: i === 9 ? /Xem kết quả/i : /Câu tiếp theo/i,
      });
      await act(async () => {
        fireEvent.click(nextBtn);
      });
    }

    expect(screen.getByRole("alert").textContent).toMatch(/chưa thể đồng bộ/i);
    const retryBtn = screen.getByRole("button", { name: /Thử lưu lại/i });
    expect(retryBtn).toBeTruthy();
    expect(onDueCountChange).toHaveBeenLastCalledWith(
      TOEIC_STARTER_VOCAB.length
    );

    firestoreMocks.batchCommit.mockResolvedValueOnce(undefined);
    await act(async () => {
      fireEvent.click(retryBtn);
    });

    expect(firestoreMocks.batchCommit).toHaveBeenCalledTimes(2);
    expect(firestoreMocks.batchSet).toHaveBeenCalledTimes(20);
    expect(screen.queryByRole("button", { name: /Thử lưu lại/i })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(onDueCountChange).toHaveBeenLastCalledWith(
      TOEIC_STARTER_VOCAB.length - 10
    );
  });

  it("keeps progress and custom listener errors independent across snapshots", async () => {
    authState.isDemoMode = false;
    authState.uid = "user-err";

    render(<VocabView initialTier={600} />);

    // Progress fails, then healthy custom snapshot arrives -> progress error persists
    await act(async () => {
      firestoreMocks.progressError?.(new Error("permission-denied"));
      firestoreMocks.customNext?.({ docs: [] });
    });

    expect(screen.getByRole("alert").textContent).toMatch(
      /Không thể tải tiến độ từ vựng/i
    );

    // Custom fails too -> both errors shown; then progress recovers -> custom error persists
    await act(async () => {
      firestoreMocks.customError?.(new Error("unavailable"));
    });
    expect(screen.getByRole("alert").textContent).toMatch(
      /Không thể tải tiến độ từ vựng/i
    );
    expect(screen.getByRole("alert").textContent).toMatch(
      /Không thể tải danh sách từ cá nhân/i
    );

    await act(async () => {
      firestoreMocks.progressNext?.({ docs: [] });
    });
    expect(screen.getByRole("alert").textContent).not.toMatch(
      /Không thể tải tiến độ từ vựng/i
    );
    expect(screen.getByRole("alert").textContent).toMatch(
      /Không thể tải danh sách từ cá nhân/i
    );

    await act(async () => {
      firestoreMocks.customNext?.({ docs: [] });
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("jumps cleanly to initialSearchQuery across built-in tiers and custom words when searchToken increments", async () => {
    authState.isDemoMode = false;
    authState.uid = "user-search-jump";

    const { rerender } = render(
      <VocabView
        initialTier={450}
        initialSearchQuery="negotiate"
        searchToken={1}
      />
    );

    await act(async () => {
      firestoreMocks.progressNext?.({ docs: [] });
      firestoreMocks.customNext?.({
        docs: [
          {
            id: "cv-1",
            data: () => ({
              word: "onboarding",
              meaningVi: "quy trình hội nhập nhân viên mới",
              tier: 600,
              topic: "Nhân sự",
            }),
          },
        ],
      });
    });

    // "negotiate" belongs to tier 750 -> jumps to tier 750 and displays "negotiate"
    expect(
      screen.getByRole("tab", { name: "750" }).getAttribute("aria-selected")
    ).toBe("true");
    expect(
      screen.getByRole("button", { name: "Lật thẻ từ vựng negotiate" })
    ).toBeTruthy();

    // Jump to a non-first word in tier 450 when searchToken increments
    rerender(
      <VocabView
        initialTier={450}
        initialSearchQuery="receipt"
        searchToken={2}
      />
    );
    expect(
      screen.getByRole("tab", { name: "450" }).getAttribute("aria-selected")
    ).toBe("true");
    expect(
      screen.getByRole("button", { name: "Lật thẻ từ vựng receipt" })
    ).toBeTruthy();

    // Jump to a custom word even when initialTier is null -> switches to "Từ của tôi"
    rerender(
      <VocabView
        initialTier={null}
        initialSearchQuery="onboarding"
        searchToken={3}
      />
    );
    expect(
      screen
        .getByRole("tab", { name: /Từ của tôi/i })
        .getAttribute("aria-selected")
    ).toBe("true");
    expect(
      screen.getByRole("button", { name: "Lật thẻ từ vựng onboarding" })
    ).toBeTruthy();
  });

  it("jumps to 'Từ của tôi' and shows custom homonym when initialTab='custom' matches a starter word spelling", async () => {
    authState.isDemoMode = false;
    authState.uid = "user-homonym";

    render(
      <VocabView
        initialTier={null}
        initialTab="custom"
        initialSearchQuery="schedule"
        searchToken={1}
      />
    );

    await act(async () => {
      firestoreMocks.progressNext?.({ docs: [] });
      firestoreMocks.customNext?.({
        docs: [
          {
            id: "cv-custom-match",
            data: () => ({
              word: "reschedule",
              meaningVi: "lên lịch lại cho schedule",
              tier: 600,
              topic: "Cá nhân",
            }),
          },
          {
            id: "cv-schedule",
            data: () => ({
              word: "schedule",
              meaningVi: "lịch trình cá nhân riêng",
              tier: 450,
              topic: "Cá nhân",
            }),
          },
        ],
      });
    });

    expect(
      screen
        .getByRole("tab", { name: /Từ của tôi/i })
        .getAttribute("aria-selected")
    ).toBe("true");
    const flipBtn = screen.getByRole("button", {
      name: "Lật thẻ từ vựng schedule",
    });
    expect(flipBtn).toBeTruthy();

    // Flip card to verify it displays the custom meaning, not the starter word's meaning
    fireEvent.click(flipBtn);
    expect(screen.getAllByText("lịch trình cá nhân riêng").length).toBeGreaterThan(0);
    expect(screen.queryByText("lịch trình, thời gian biểu")).toBeNull();
  });

  it("prefers exact word match over word substring and meaningVi substring across tiers", async () => {
    authState.isDemoMode = false;
    authState.uid = "user-rank-match";

    const { rerender } = render(
      <VocabView
        initialTier={450}
        initialSearchQuery="schedule"
        searchToken={1}
      />
    );

    await act(async () => {
      firestoreMocks.progressNext?.({ docs: [] });
      firestoreMocks.customNext?.({
        docs: [
          {
            id: "cv-meaning-hit",
            data: () => ({
              word: "bylaw",
              meaningVi: "quy định ubquor và quorum",
              tier: 600,
              topic: "Pháp lý",
            }),
          },
          {
            id: "cv-sub-hit",
            data: () => ({
              word: "subquorum",
              meaningVi: "túc số phụ",
              tier: 600,
              topic: "Pháp lý",
            }),
          },
          {
            id: "cv-exact-hit",
            data: () => ({
              word: "quorum",
              meaningVi: "số đại biểu tối thiểu",
              tier: 600,
              topic: "Pháp lý",
            }),
          },
          {
            id: "cv-prefix-hit",
            data: () => ({
              word: "quorums",
              meaningVi: "các mức túc số",
              tier: 600,
              topic: "Pháp lý",
            }),
          },
        ],
      });
    });

    // Cross-tier without initialTab: exact match in customWords beats meaningVi & substring matches appearing earlier
    rerender(
      <VocabView
        initialTier={450}
        initialSearchQuery="quorum"
        searchToken={2}
      />
    );
    expect(
      screen
        .getByRole("tab", { name: /Từ của tôi/i })
        .getAttribute("aria-selected")
    ).toBe("true");
    expect(
      screen.getByRole("button", { name: "Lật thẻ từ vựng quorum" })
    ).toBeTruthy();

    // Prefix/substring match on word beats earlier meaningVi match inside the same pool
    rerender(
      <VocabView
        initialTier={null}
        initialTab="custom"
        initialSearchQuery="quor"
        searchToken={3}
      />
    );
    expect(
      screen.queryByRole("button", { name: "Lật thẻ từ vựng subquorum" })
    ).toBeNull();
    // "quorum" starts with "quor", so prefix match wins ahead of "subquorum" and "bylaw"
    expect(
      screen.getByRole("button", { name: "Lật thẻ từ vựng quorum" })
    ).toBeTruthy();

    // Substring in word ("subquorum") beats earlier meaningVi match ("quy định túc số quorum")
    rerender(
      <VocabView
        initialTier={null}
        initialTab="custom"
        initialSearchQuery="ubquor"
        searchToken={4}
      />
    );
    expect(
      screen.getByRole("button", { name: "Lật thẻ từ vựng subquorum" })
    ).toBeTruthy();
  });

  it("imports CSV rows via 'Nhập / Xuất' into Firestore writeBatch with exact isValidCustomVocab schema and chunking", async () => {
    authState.isDemoMode = false;
    authState.uid = "user-import-auth";

    render(<VocabView initialTier={600} />);

    await act(async () => {
      firestoreMocks.progressNext?.({ docs: [] });
      firestoreMocks.customNext?.({ docs: [] });
    });

    fireEvent.click(screen.getByRole("button", { name: /Nhập \/ Xuất/i }));
    const dialog = screen.getByRole("dialog");

    const textarea = within(dialog).getByLabelText(/Hoặc dán danh sách từ/i);
    fireEvent.change(textarea, {
      target: {
        value: [
          "word,meaningVi,ipa,pos,tier,topic,exampleEn,exampleVi",
          'reconcile,"đối chiếu, hòa giải",/ˈrek.ən.saɪl/,v.,750,Tài chính,Reconcile the ledger.,Đối chiếu sổ cái.',
          "benchmark,chuẩn mực đánh giá,,,,,,",
        ].join("\n"),
      },
    });

    await act(async () => {
      fireEvent.click(
        within(dialog).getByRole("button", {
          name: /Nhập 2 từ vào Từ của tôi/i,
        })
      );
    });

    expect(firestoreMocks.batchCommit).toHaveBeenCalledTimes(1);
    expect(firestoreMocks.batchSet).toHaveBeenCalledTimes(2);

    const [firstRef, firstPayload] = firestoreMocks.batchSet.mock.calls[0] as [
      { path: string; id: string },
      Record<string, unknown>,
    ];
    expect(firstRef.path).toMatch(/^users\/user-import-auth\/customVocab\/cv_/);
    expect(Object.keys(firstPayload).sort()).toEqual([
      "createdAt",
      "exampleEn",
      "exampleVi",
      "id",
      "ipa",
      "isCustom",
      "meaningVi",
      "pos",
      "tier",
      "topic",
      "word",
    ]);
    expect(firstPayload).toMatchObject({
      id: firstRef.id,
      word: "reconcile",
      meaningVi: "đối chiếu, hòa giải",
      ipa: "/ˈrek.ən.saɪl/",
      pos: "v.",
      tier: 750,
      topic: "Tài chính",
      exampleEn: "Reconcile the ledger.",
      exampleVi: "Đối chiếu sổ cái.",
      isCustom: true,
    });
    expect(typeof firstPayload.createdAt).toBe("number");

    const [, secondPayload] = firestoreMocks.batchSet.mock.calls[1] as [
      { path: string; id: string },
      Record<string, unknown>,
    ];
    expect(secondPayload).toMatchObject({
      word: "benchmark",
      meaningVi: "chuẩn mực đánh giá",
      ipa: null,
      pos: null,
      tier: 600,
      topic: null,
      exampleEn: null,
      exampleVi: null,
      isCustom: true,
    });

    // Modal closes and switches to "Từ của tôi"
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen
        .getByRole("tab", { name: /Từ của tôi/i })
        .getAttribute("aria-selected")
    ).toBe("true");

    // Verify chunking <= 100 docs per writeBatch commit (125 rows => 2 commits)
    firestoreMocks.batchSet.mockClear();
    firestoreMocks.batchCommit.mockClear();

    fireEvent.click(screen.getByRole("button", { name: /Nhập \/ Xuất/i }));
    const bulkDialog = screen.getByRole("dialog");
    const bulkLines = ["word,meaningVi"];
    for (let i = 1; i <= 125; i += 1) {
      bulkLines.push(`bulkword_${i},nghĩa ${i}`);
    }
    fireEvent.change(
      within(bulkDialog).getByLabelText(/Hoặc dán danh sách từ/i),
      { target: { value: bulkLines.join("\n") } }
    );

    await act(async () => {
      fireEvent.click(
        within(bulkDialog).getByRole("button", {
          name: /Nhập 125 từ vào Từ của tôi/i,
        })
      );
    });

    expect(firestoreMocks.batchCommit).toHaveBeenCalledTimes(2);
    expect(firestoreMocks.batchSet).toHaveBeenCalledTimes(125);
  });

  it("imports CSV rows locally in Demo Mode via 'Nhập / Xuất' without Firestore writes", async () => {
    authState.isDemoMode = true;
    render(<VocabView initialTier={450} />);

    fireEvent.click(screen.getByRole("button", { name: /Nhập \/ Xuất/i }));
    const dialog = screen.getByRole("dialog");

    fireEvent.change(
      within(dialog).getByLabelText(/Hoặc dán danh sách từ/i),
      {
        target: {
          value: "audit\tkiểm toán\t/ˈɔː.dɪt/\nvendor\tnhà cung cấp",
        },
      }
    );

    await act(async () => {
      fireEvent.click(
        within(dialog).getByRole("button", {
          name: /Nhập 2 từ vào Từ của tôi/i,
        })
      );
    });

    expect(firestoreMocks.batchCommit).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen
        .getByRole("tab", { name: /Từ của tôi/i })
        .getAttribute("aria-selected")
    ).toBe("true");
    expect(screen.getAllByText("audit").length).toBeGreaterThan(0);
    expect(screen.getAllByText("vendor").length).toBeGreaterThan(0);
  });

  it("renders horizontally scrollable tier tabs on mobile and skips 3D flashcard tilt for touch pointers", () => {
    render(<VocabView initialTier={450} />);

    const tablist = screen.getByRole("tablist", {
      name: "Mốc từ vựng TOEIC",
    });
    expect(tablist.className).toContain("overflow-x-auto");
    expect(tablist.className).toContain("no-scrollbar");
    expect(tablist.className).toContain("sm:inline-grid");

    const tierTabLabels = [/^450$/, /^600$/, /^750$/, /^900\+$/, /Từ của tôi/i];
    for (const label of tierTabLabels) {
      const tab = within(tablist).getByRole("tab", { name: label });
      expect(tab.className).toContain("shrink-0");
      expect(tab.className).toContain("whitespace-nowrap");
    }

    const frontFlipBtn = screen.getByRole("button", {
      name: "Lật thẻ từ vựng schedule",
    });
    const tiltCard = frontFlipBtn.closest('[style*="perspective"]') as HTMLElement;
    expect(tiltCard).toBeTruthy();

    vi.spyOn(tiltCard, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 400,
      height: 260,
      right: 400,
      bottom: 260,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const tiltInner = tiltCard.firstElementChild as HTMLElement;
    expect(tiltInner.style.transform).toBe("rotateX(0deg) rotateY(0deg)");

    // Touch pointer move should NOT apply 3D tilt or throw
    fireEvent.pointerMove(tiltCard, {
      pointerType: "touch",
      clientX: 360,
      clientY: 20,
    });
    expect(tiltInner.style.transform).toBe("rotateX(0deg) rotateY(0deg)");

    // Mouse pointer move DOES apply 3D tilt (proving pointerType check differentiates mouse vs touch)
    fireEvent.pointerMove(tiltCard, {
      pointerType: "mouse",
      clientX: 360,
      clientY: 20,
    });
    expect(tiltInner.style.transform).not.toBe("rotateX(0deg) rotateY(0deg)");

    // Pointer leave resets tilt
    fireEvent.pointerLeave(tiltCard);
    expect(tiltInner.style.transform).toBe("rotateX(0deg) rotateY(0deg)");

    // Tapping the flashcard still flips cleanly
    fireEvent.click(frontFlipBtn);
    expect(
      screen
        .getByRole("button", { name: "Úp lại thẻ từ vựng schedule" })
        .getAttribute("aria-pressed")
    ).toBe("true");
  });

  it("filters vocabulary by D:\\TOEIC thematic deck pills and resets cleanly on tier switch", () => {
    render(<VocabView initialTier={600} />);

    const deckGroup = screen.getByRole("group", {
      name: "Lọc theo bộ chủ đề TOEIC",
    });
    expect(deckGroup).toBeTruthy();

    const emailDeckBtn = within(deckGroup).getByRole("button", {
      name: /Email & Thư/i,
    });
    expect(emailDeckBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(emailDeckBtn);
    expect(emailDeckBtn.getAttribute("aria-pressed")).toBe("true");

    // Switching tier resets deck filter back to the tier's default "Theo mốc ..." pill
    fireEvent.click(screen.getByRole("tab", { name: "750" }));
    const tierDefaultBtn = within(
      screen.getByRole("group", { name: "Lọc theo bộ chủ đề TOEIC" })
    ).getByRole("button", { name: /Theo mốc 750/i });
    expect(tierDefaultBtn.getAttribute("aria-pressed")).toBe("true");
  });
});
