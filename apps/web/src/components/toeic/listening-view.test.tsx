import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
});
