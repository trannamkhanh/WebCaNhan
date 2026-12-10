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
import { buildMistakeId } from "@/lib/toeic/mistakes";
import type { ToeicMistakeDoc } from "@/types/domain";
import { ListeningView } from "./listening-view";

const authState = vi.hoisted(() => ({
  isDemoMode: false,
  uid: "user-1",
}));

const firestoreMocks = vi.hoisted(() => ({
  sessionsNext: null as
    | ((snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => void)
    | null,
  sessionsError: null as ((err: Error) => void) | null,
  unsub: vi.fn(),
  setDoc: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
  deleteDoc: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
  getDoc: vi.fn<
    (ref: { path: string; id: string }) => Promise<{
      exists: () => boolean;
      data: () => Record<string, unknown> | undefined;
    }>
  >(async () => ({
    exists: () => false,
    data: () => undefined,
  })),
  batches: [] as Array<{
    writes: Array<{ path: string; payload: Record<string, unknown> }>;
    committed: boolean;
  }>,
  batchCommitError: null as Error | null,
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
    profile: null,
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
    if (target.path.endsWith("/listeningSessions")) {
      firestoreMocks.sessionsNext = onNext;
      firestoreMocks.sessionsError = onError ?? null;
      return firestoreMocks.unsub;
    }
    return () => {};
  },
  setDoc: (...args: unknown[]) => firestoreMocks.setDoc(...args),
  deleteDoc: (...args: unknown[]) => firestoreMocks.deleteDoc(...args),
  getDoc: (ref: { path: string; id: string }) => firestoreMocks.getDoc(ref),
  writeBatch: () => {
    const batchRecord = {
      writes: [] as Array<{ path: string; payload: Record<string, unknown> }>,
      committed: false,
    };
    firestoreMocks.batches.push(batchRecord);
    return {
      set: vi.fn((ref: { path: string }, payload: Record<string, unknown>) => {
        batchRecord.writes.push({ path: ref.path, payload });
      }),
      commit: vi.fn(async () => {
        if (firestoreMocks.batchCommitError) {
          throw firestoreMocks.batchCommitError;
        }
        batchRecord.committed = true;
      }),
    };
  },
}));

describe("ListeningView", () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    authState.isDemoMode = false;
    authState.uid = "user-1";
    firestoreMocks.sessionsNext = null;
    firestoreMocks.sessionsError = null;
    firestoreMocks.unsub.mockClear();
    firestoreMocks.setDoc.mockClear();
    firestoreMocks.deleteDoc.mockClear();
    firestoreMocks.getDoc.mockReset();
    firestoreMocks.getDoc.mockImplementation(async () => ({
      exists: () => false,
      data: () => undefined,
    }));
    firestoreMocks.batches.length = 0;
    firestoreMocks.batchCommitError = null;

    let urlCounter = 0;
    URL.createObjectURL = vi.fn(() => `blob:mock-audio-${++urlCounter}`);
    URL.revokeObjectURL = vi.fn();

    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async () => {});
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it("grades Mode A drill questions instantly, toggles transcript, and saves Firestore-compliant score doc", async () => {
    const { container } = render(<ListeningView />);

    await act(async () => {
      firestoreMocks.sessionsNext?.({ docs: [] });
    });

    const audio = container.querySelector("audio") as HTMLAudioElement;
    expect(audio.getAttribute("src")).toBe("/audio/drill-1.mp3");

    // Speed pills 0.8x / 1.0x / 1.2x
    fireEvent.click(screen.getByRole("button", { name: "0.8x" }));
    expect(audio.playbackRate).toBe(0.8);

    // Collapsible transcript
    fireEvent.click(screen.getByRole("button", { name: /Hiện transcript/i }));
    expect(
      screen.getByText(/Where should I leave the signed delivery forms\?/i)
    ).toBeTruthy();

    // Answer all 3 questions of drill-1 (correct indices: 0, 1, 2)
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", {
          name: /Please place them in the blue tray at reception\./i,
        })
      );
      fireEvent.click(
        screen.getByRole("button", {
          name: /Next Monday morning, right after orientation\./i,
        })
      );
      fireEvent.click(
        screen.getByRole("button", {
          name: /That would be helpful, since six clients are joining\./i,
        })
      );
    });

    expect(screen.getByText("3/3 đúng")).toBeTruthy();
    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(1);

    const [docRef, payload] = firestoreMocks.setDoc.mock.calls[0] as [
      { path: string; id: string },
      Record<string, unknown>,
    ];
    expect(docRef.path).toMatch(/^users\/user-1\/listeningSessions\/drill_/);
    expect(payload).toMatchObject({
      id: docRef.id,
      mode: "drill",
      drillId: "drill-1",
      score: 3,
      total: 3,
    });
    expect(typeof payload.title).toBe("string");
    expect((payload.title as string).length).toBeGreaterThan(0);
    expect(typeof payload.notes).toBe("string");
    expect(typeof payload.createdAt).toBe("number");
  });

  it("manages local MP3 Blob URLs with revokeObjectURL on swap/unmount, validates A-B loop, and saves text-only dictation", async () => {
    const { container, unmount } = render(<ListeningView />);

    await act(async () => {
      firestoreMocks.sessionsNext?.({
        docs: [
          {
            id: "mp3_existing",
            data: () => ({
              id: "mp3_existing",
              mode: "mp3_lab",
              title: "Ghi chú cũ",
              drillId: null,
              score: null,
              total: null,
              notes: "Cần nghe kỹ nối âm",
              createdAt: 1_700_000_000_000,
            }),
          },
        ],
      });
    });

    fireEvent.click(screen.getByRole("tab", { name: /Tự nạp MP3/i }));

    const fileInput = container.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;

    // Reject non-audio file cleanly
    const pdfFile = new File(["%PDF"], "notes.pdf", { type: "application/pdf" });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(/Định dạng chưa hỗ trợ/i);

    // Load first MP3
    const mp3One = new File(["audio1"], "part3-office.mp3", { type: "audio/mpeg" });
    fireEvent.change(fileInput, { target: { files: [mp3One] } });
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    const audio = container.querySelector("audio") as HTMLAudioElement;
    Object.defineProperty(audio, "duration", { configurable: true, value: 60 });
    let currentTimeVal = 5;
    Object.defineProperty(audio, "currentTime", {
      configurable: true,
      get: () => currentTimeVal,
      set: (v: number) => {
        currentTimeVal = v;
      },
    });
    fireEvent.loadedMetadata(audio);

    // Set inverted A-B range (A=20, B=10) -> rejected cleanly
    currentTimeVal = 20;
    fireEvent.timeUpdate(audio);
    fireEvent.click(screen.getByRole("button", { name: "Đặt điểm A" }));

    currentTimeVal = 10;
    fireEvent.timeUpdate(audio);
    fireEvent.click(screen.getByRole("button", { name: "Đặt điểm B" }));
    expect(
      screen.getByText(/Điểm B phải lớn hơn điểm A/i)
    ).toBeTruthy();

    // Set valid A-B range (A=5, B=15) and enable loop
    currentTimeVal = 5;
    fireEvent.timeUpdate(audio);
    fireEvent.click(screen.getByRole("button", { name: "Đặt điểm A" }));

    currentTimeVal = 15;
    fireEvent.timeUpdate(audio);
    fireEvent.click(screen.getByRole("button", { name: "Đặt điểm B" }));

    const toggleLoopBtn = screen.getByRole("button", { name: /Bật lặp A–B/i });
    fireEvent.click(toggleLoopBtn);
    expect(toggleLoopBtn.getAttribute("aria-pressed")).toBe("true");

    // Reaching B rewinds to A without pausing
    vi.mocked(HTMLMediaElement.prototype.pause).mockClear();
    currentTimeVal = 15.2;
    fireEvent.timeUpdate(audio);
    expect(currentTimeVal).toBe(5);
    expect(HTMLMediaElement.prototype.pause).toHaveBeenCalledTimes(0);

    // Swap to second MP3 -> revokes first Blob URL
    const mp3Two = new File(["audio2"], "part4-news.mp3", { type: "audio/mpeg" });
    fireEvent.change(fileInput, { target: { files: [mp3Two] } });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:mock-audio-1");
    expect(URL.createObjectURL).toHaveBeenCalledTimes(2);

    // Load existing session and update -> preserves mode and createdAt
    fireEvent.click(screen.getByText("Ghi chú cũ"));
    const noteBody = screen.getByLabelText("Nội dung ghi chép") as HTMLTextAreaElement;
    expect(noteBody.value).toBe("Cần nghe kỹ nối âm");

    fireEvent.change(noteBody, { target: { value: "Đã nghe lại lần 2" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Cập nhật ghi chú/i }));
    });

    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(1);
    const [, updatedPayload] = firestoreMocks.setDoc.mock.calls[0] as [
      unknown,
      Record<string, unknown>,
    ];
    expect(updatedPayload).toEqual({
      id: "mp3_existing",
      mode: "mp3_lab",
      title: "Ghi chú cũ",
      drillId: null,
      score: null,
      total: null,
      notes: "Đã nghe lại lần 2",
      createdAt: 1_700_000_000_000,
    });

    // Delete existing saved dictation session
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Xóa ghi chú Ghi chú cũ/i })
      );
    });
    expect(firestoreMocks.deleteDoc).toHaveBeenCalledTimes(1);

    // Unmount revokes active second Blob URL
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:mock-audio-2");
  });

  it("filters drills by Part and keeps Mode A/B saves in local state when isDemoMode is true", async () => {
    authState.isDemoMode = true;
    const { container } = render(<ListeningView />);

    // Filter to Part 3 -> selects first Part 3 drill (drill-3)
    fireEvent.click(screen.getByRole("button", { name: "Part 3" }));
    const audio = container.querySelector("audio") as HTMLAudioElement;
    expect(audio.getAttribute("src")).toBe("/audio/drill-3.mp3");

    // Save a local dictation note in demo mode without hitting Firestore
    fireEvent.click(screen.getByRole("tab", { name: /Tự nạp MP3/i }));
    fireEvent.change(screen.getByLabelText("Tiêu đề phiên luyện nghe"), {
      target: { value: "Bản nháp demo" },
    });
    fireEvent.change(screen.getByLabelText("Nội dung ghi chép"), {
      target: { value: "Ghi chú thử nghiệm cục bộ" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Lưu ghi chú/i }));
    });

    expect(firestoreMocks.setDoc).not.toHaveBeenCalled();
    expect(screen.getByText("Bản nháp demo")).toBeTruthy();
  });

  it("ignores stale setDoc completions/failures when user clicks 'Làm lại' or switches drills mid-save", async () => {
    let resolveFirstSave!: () => void;
    let rejectSecondSave!: (err: Error) => void;
    firestoreMocks.setDoc
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveFirstSave = resolve;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectSecondSave = reject;
          })
      );

    render(<ListeningView />);
    await act(async () => {
      firestoreMocks.sessionsNext?.({ docs: [] });
    });

    // Complete drill-1 attempt 1 -> setDoc is in flight
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", {
          name: /Please place them in the blue tray at reception\./i,
        })
      );
      fireEvent.click(
        screen.getByRole("button", {
          name: /Next Monday morning, right after orientation\./i,
        })
      );
      fireEvent.click(
        screen.getByRole("button", {
          name: /That would be helpful, since six clients are joining\./i,
        })
      );
    });
    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(1);

    // Rapidly click "Làm lại" before first setDoc resolves
    fireEvent.click(screen.getByRole("button", { name: /Làm lại/i }));
    await act(async () => {
      resolveFirstSave();
      await Promise.resolve();
    });
    expect(screen.queryByText(/Đã lưu điểm/i)).toBeNull();

    // Complete attempt 2 -> second setDoc is in flight, then switch to drill-2 before it rejects
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", {
          name: /Please place them in the blue tray at reception\./i,
        })
      );
      fireEvent.click(
        screen.getByRole("button", {
          name: /Next Monday morning, right after orientation\./i,
        })
      );
      fireEvent.click(
        screen.getByRole("button", {
          name: /That would be helpful, since six clients are joining\./i,
        })
      );
    });
    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: /Hỏi đáp gián tiếp/i }));
    await act(async () => {
      rejectSecondSave(new Error("stale network failure"));
      await Promise.resolve();
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/Lưu kết quả thất bại/i)).toBeNull();
  });

  it("Mode A dictation grades input against hidden drill transcript without leaking it beforehand and resets cleanly", async () => {
    render(<ListeningView />);
    await act(async () => {
      firestoreMocks.sessionsNext?.({ docs: [] });
    });

    // Hidden transcript invariant: spoken text is NOT in DOM before grading or opening transcript
    expect(
      screen.queryByText(/Where should I leave the signed delivery forms\?/i)
    ).toBeNull();

    // Expand Mode A dictation card
    const dictationToggle = screen.getByRole("button", {
      name: /Chép chính tả & chấm từng từ/i,
    });
    expect(dictationToggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(dictationToggle);
    expect(dictationToggle.getAttribute("aria-expanded")).toBe("true");

    // Still MUST NOT reveal transcript before clicking "Chấm chính tả"
    expect(
      screen.queryByText(/Where should I leave the signed delivery forms\?/i)
    ).toBeNull();

    const dictationInput = screen.getByLabelText(
      /Nội dung bạn nghe được/i
    ) as HTMLTextAreaElement;
    // Type transcript text WITHOUT "Speaker A:" / "Speaker B:" prefixes, with 1 substitution and 1 missing word
    fireEvent.change(dictationInput, {
      target: {
        value:
          "Question one. Where should I put the delivery forms? Question two. When does the new marketing intern start? Question three. Would you like me to reserve the corner conference room?",
      },
    });

    fireEvent.click(screen.getByRole("button", { name: /^Chấm chính tả$/i }));

    expect(screen.getByText(/Đúng 29\/31 từ · 94%/i)).toBeTruthy();
    expect(screen.getByText(/Từ cần nghe lại:/i)).toBeTruthy();
    expect(screen.getAllByText("leave").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("signed").length).toBeGreaterThanOrEqual(1);

    // Retry dictation ("Thử lại") clears input, diff, and hides transcript again
    fireEvent.click(screen.getByRole("button", { name: /Thử lại/i }));
    expect(dictationInput.value).toBe("");
    expect(screen.queryByText(/Đúng 29\/31 từ/i)).toBeNull();
    expect(screen.queryByText(/signed/i)).toBeNull();

    // Grade again, then switch drills -> cleanly resets dictation input & result
    fireEvent.change(dictationInput, {
      target: {
        value:
          "Question one. Where should I leave the signed delivery forms? Question two. When does the new marketing intern start? Question three. Would you like me to reserve the corner conference room?",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Chấm chính tả$/i }));
    expect(screen.getByText(/Đúng 31\/31 từ · 100%/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Hỏi đáp gián tiếp/i }));
    expect(dictationInput.value).toBe("");
    expect(screen.queryByText(/Đúng 31\/31 từ/i)).toBeNull();
    expect(
      screen.queryByText(/Who is picking up our visitor/i)
    ).toBeNull();
  });

  it("Mode A captures missed questions into toeicMistakes preserving createdAt and never blocking score save", async () => {
    const existingCreatedAt = 1_700_000_000_000;
    const expectedMistakeId = buildMistakeId(
      "listening",
      "d1-q1",
      "Câu hỏi 1: Chọn câu phản hồi tự nhiên và chính xác nhất cho câu vừa nghe."
    );

    firestoreMocks.getDoc.mockImplementationOnce(async () => ({
      exists: () => true,
      data: () => ({
        id: expectedMistakeId,
        source: "listening",
        skill: "listening",
        subtopic: "Part 2 — Hỏi đáp nhanh: Lịch họp & Lễ tân",
        prompt:
          "Câu hỏi 1: Chọn câu phản hồi tự nhiên và chính xác nhất cho câu vừa nghe.",
        passage: null,
        audioUrl: "/audio/drill-1.mp3",
        audioScript: "Speaker A: ...",
        accent: "US",
        options: [
          "Please place them in the blue tray at reception.",
          "Yes, we deliver office supplies every Tuesday.",
          "Sign up before four o'clock this afternoon.",
          "No, I haven't read the meeting form yet.",
        ],
        correctIndex: 0,
        lastChosenIndex: 2,
        explanationVi: "Explanation",
        status: "mastered",
        correctStreak: 3,
        wrongCount: 2,
        nextReviewAt: existingCreatedAt + 10_000,
        lastReviewedAt: existingCreatedAt,
        createdAt: existingCreatedAt,
        updatedAt: existingCreatedAt,
      }),
    }));

    render(<ListeningView />);
    await act(async () => {
      firestoreMocks.sessionsNext?.({ docs: [] });
    });

    // Miss question 1 (pick index 1), get questions 2 & 3 right
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", {
          name: /Yes, we deliver office supplies every Tuesday\./i,
        })
      );
      fireEvent.click(
        screen.getByRole("button", {
          name: /Next Monday morning, right after orientation\./i,
        })
      );
      fireEvent.click(
        screen.getByRole("button", {
          name: /That would be helpful, since six clients are joining\./i,
        })
      );
    });

    expect(screen.getByText(/Đã lưu điểm 2\/3 vào lịch sử\./i)).toBeTruthy();

    await waitFor(() => {
      expect(firestoreMocks.batches).toHaveLength(1);
    });

    expect(firestoreMocks.getDoc).toHaveBeenCalledTimes(1);
    expect(firestoreMocks.batches[0].committed).toBe(true);
    expect(firestoreMocks.batches[0].writes).toHaveLength(1);
    expect(firestoreMocks.batches[0].writes[0].path).toBe(
      `users/user-1/toeicMistakes/${expectedMistakeId}`
    );
    expect(firestoreMocks.batches[0].writes[0].payload).toMatchObject({
      id: expectedMistakeId,
      source: "listening",
      skill: "listening",
      audioUrl: "/audio/drill-1.mp3",
      lastChosenIndex: 1,
      wrongCount: 3,
      correctStreak: 0,
      status: "learning",
      createdAt: existingCreatedAt,
    });

    // Non-blocking failure check: even if getDoc & writeBatch fail on retry, score save still succeeds
    firestoreMocks.getDoc.mockRejectedValueOnce(new Error("permission-denied"));
    firestoreMocks.batchCommitError = new Error("network-down");

    fireEvent.click(screen.getByRole("button", { name: /Làm lại/i }));
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", {
          name: /Yes, we deliver office supplies every Tuesday\./i,
        })
      );
      fireEvent.click(
        screen.getByRole("button", {
          name: /Next Monday morning, right after orientation\./i,
        })
      );
      fireEvent.click(
        screen.getByRole("button", {
          name: /That would be helpful, since six clients are joining\./i,
        })
      );
    });

    expect(screen.getByText(/Đã lưu điểm 2\/3 vào lịch sử\./i)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("Mode A invokes onRecordDemoMistakes in Demo Mode without touching Firestore", async () => {
    authState.isDemoMode = true;
    const onRecordDemoMistakes = vi.fn<(mistakes: ToeicMistakeDoc[]) => void>();
    render(<ListeningView onRecordDemoMistakes={onRecordDemoMistakes} />);

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", {
          name: /Yes, we deliver office supplies every Tuesday\./i,
        })
      );
      fireEvent.click(
        screen.getByRole("button", {
          name: /Next Monday morning, right after orientation\./i,
        })
      );
      fireEvent.click(
        screen.getByRole("button", {
          name: /That would be helpful, since six clients are joining\./i,
        })
      );
    });

    expect(firestoreMocks.setDoc).not.toHaveBeenCalled();
    expect(firestoreMocks.batches).toHaveLength(0);
    expect(onRecordDemoMistakes).toHaveBeenCalledTimes(1);
    const [recorded] = onRecordDemoMistakes.mock.calls[0];
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({
      source: "listening",
      skill: "listening",
      lastChosenIndex: 1,
      wrongCount: 1,
      audioUrl: "/audio/drill-1.mp3",
    });
  });

  it("Mode B MP3 Lab grades against pasted reference transcript and appends concise summary into notes within MAX_NOTES_LENGTH", async () => {
    authState.isDemoMode = true;
    render(<ListeningView />);

    fireEvent.click(screen.getByRole("tab", { name: /Tự nạp MP3/i }));

    const noteBody = screen.getByLabelText(
      "Nội dung ghi chép"
    ) as HTMLTextAreaElement;
    fireEvent.change(noteBody, {
      target: { value: "We need to relocate to Room 304." },
    });

    const labToggle = screen.getByRole("button", {
      name: /Chấm chính tả với bản chép mẫu/i,
    });
    expect(labToggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(labToggle);
    expect(labToggle.getAttribute("aria-expanded")).toBe("true");

    const refTextarea = screen.getByLabelText(
      /Bản chép mẫu tiếng Anh/i
    ) as HTMLTextAreaElement;
    fireEvent.change(refTextarea, {
      target: { value: "We need to relocate to Conference Room 304." },
    });

    fireEvent.click(screen.getByRole("button", { name: /^Chấm chính tả$/i }));
    expect(screen.getByText(/Đúng 7\/8 từ · 88%/i)).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: /Chèn kết quả vào ghi chú/i })
    );
    expect(noteBody.value).toContain("We need to relocate to Room 304.");
    expect(noteBody.value).toContain("Kết quả chép chính tả: 88%");
    expect(noteBody.value).toContain("Conference");

    // Verify MAX_NOTES_LENGTH (20,000) clamping when notes are near limit
    fireEvent.change(noteBody, { target: { value: "x".repeat(19_990) } });
    fireEvent.click(
      screen.getByRole("button", { name: /Chèn kết quả vào ghi chú/i })
    );
    expect(noteBody.value.length).toBeLessThanOrEqual(20_000);
  });

  it("Mode A isolates a single getDoc error so sibling missed drill questions still save in the batch cleanly", async () => {
    const unhandledErrors: unknown[] = [];
    const onUnhandled = (event: PromiseRejectionEvent) => {
      unhandledErrors.push(event.reason);
    };
    window.addEventListener("unhandledrejection", onUnhandled);

    try {
      const q1MistakeId = buildMistakeId(
        "listening",
        "d1-q1",
        "Câu hỏi 1: Chọn câu phản hồi tự nhiên và chính xác nhất cho câu vừa nghe."
      );
      const q2MistakeId = buildMistakeId(
        "listening",
        "d1-q2",
        "Câu hỏi 2: Chọn câu phản hồi tự nhiên và chính xác nhất cho câu vừa nghe."
      );

      firestoreMocks.getDoc.mockImplementation(async (ref) => {
        if (ref.id === q1MistakeId) {
          throw new Error("transient-read-failure");
        }
        return {
          exists: () => false,
          data: () => undefined,
        };
      });

      render(<ListeningView />);
      await act(async () => {
        firestoreMocks.sessionsNext?.({ docs: [] });
      });

      // Miss Q1 (pick index 1) and Q2 (pick index 0), get Q3 right (index 2)
      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", {
            name: /Yes, we deliver office supplies every Tuesday\./i,
          })
        );
        fireEvent.click(
          screen.getByRole("button", {
            name: /In the human resources office on the third floor\./i,
          })
        );
        fireEvent.click(
          screen.getByRole("button", {
            name: /That would be helpful, since six clients are joining\./i,
          })
        );
      });

      expect(screen.getByText(/Đã lưu điểm 1\/3 vào lịch sử\./i)).toBeTruthy();

      await waitFor(() => {
        expect(firestoreMocks.batches).toHaveLength(1);
      });

      expect(firestoreMocks.getDoc).toHaveBeenCalledTimes(2);
      expect(firestoreMocks.batches[0].committed).toBe(true);
      expect(firestoreMocks.batches[0].writes).toHaveLength(1);
      expect(firestoreMocks.batches[0].writes[0].path).toBe(
        `users/user-1/toeicMistakes/${q2MistakeId}`
      );
      expect(firestoreMocks.batches[0].writes[0].payload).toMatchObject({
        id: q2MistakeId,
        lastChosenIndex: 0,
        wrongCount: 1,
      });
      expect(unhandledErrors).toHaveLength(0);
    } finally {
      window.removeEventListener("unhandledrejection", onUnhandled);
    }
  });

  it("collapses drill selector behind a mobile 'Chọn bài nghe' toggle by default and auto-collapses when selecting another drill", async () => {
    render(<ListeningView />);
    await act(async () => {
      firestoreMocks.sessionsNext?.({ docs: [] });
    });

    const toggleBtn = screen.getByRole("button", { name: /Chọn bài nghe/i });
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    expect(toggleBtn.closest(".lg\\:hidden")).toBeTruthy();

    const drillList = screen.getByTestId("listening-drill-list");
    expect(drillList.className).toContain("hidden");
    expect(drillList.className).toContain("lg:block");

    // Expand mobile drill picker
    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
    expect(drillList.className).not.toContain("hidden");
    expect(drillList.className).toContain("lg:block");

    // Selecting another drill auto-collapses mobile picker while keeping lg:block intact
    fireEvent.click(screen.getByRole("button", { name: /Hỏi đáp gián tiếp/i }));
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    expect(drillList.className).toContain("hidden");
    expect(drillList.className).toContain("lg:block");
  });
});
