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
import type { AuthContextValue } from "@/components/auth/auth-provider";
import {
  INTERVIEW_CATEGORIES,
  INTERVIEW_CATEGORY_LABELS_VI,
  STARTER_INTERVIEW_CARDS,
} from "@/data/interview-cards";
import { InterviewPrepPanel } from "./interview-prep-panel";

const BANNED_UI_JARGON_REGEX =
  /\b(gemini|firestore|firebase|sdk|vercel|render|json|zod)\b/i;

const authState = vi.hoisted(() => ({
  value: null as AuthContextValue | null,
}));

const firestoreMocks = vi.hoisted(() => ({
  isConfigured: true,
  snapshotNext: null as
    | ((snap: {
        docs: Array<{ id: string; data: () => Record<string, unknown> }>;
      }) => void)
    | null,
  snapshotError: null as ((err: Error) => void) | null,
  unsub: vi.fn(),
  collection: vi.fn((_db: unknown, ...segments: string[]) => ({
    path: segments.join("/"),
  })),
  doc: vi.fn((_db: unknown, ...segments: string[]) => ({
    path: segments.join("/"),
    id: segments[segments.length - 1],
  })),
  setDoc: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
  deleteDoc: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
}));

vi.mock("@/components/auth/auth-provider", () => ({
  useOptionalAuth: () => authState.value,
}));

vi.mock("@/lib/firebase/client", () => ({
  isFirebaseConfigured: () => firestoreMocks.isConfigured,
  getFirestoreDb: () => ({ __mockDb: true }),
}));

vi.mock("firebase/firestore", () => ({
  collection: (db: unknown, ...segments: string[]) =>
    firestoreMocks.collection(db, ...segments),
  doc: (db: unknown, ...segments: string[]) =>
    firestoreMocks.doc(db, ...segments),
  onSnapshot: (
    _target: { path: string },
    onNext: (snap: {
      docs: Array<{ id: string; data: () => Record<string, unknown> }>;
    }) => void,
    onError?: (err: Error) => void
  ) => {
    firestoreMocks.snapshotNext = onNext;
    firestoreMocks.snapshotError = onError ?? null;
    return firestoreMocks.unsub;
  },
  setDoc: (...args: unknown[]) => firestoreMocks.setDoc(...args),
  deleteDoc: (...args: unknown[]) => firestoreMocks.deleteDoc(...args),
}));

function makeLiveAuth(uid = "uid-student-1"): AuthContextValue {
  return {
    status: "ready",
    user: {
      uid,
      email: "student@example.com",
      displayName: "Sinh viên",
      photoURL: null,
    },
    profile: null,
    isOwner: true,
    errorMessage: null,
    getIdToken: vi.fn(),
    signInWithGoogle: vi.fn(),
    signOutUser: vi.fn(),
    enterDemoPreview: vi.fn(),
    isDemoMode: false,
  };
}

function makeDemoAuth(): AuthContextValue {
  return {
    status: "ready",
    user: {
      uid: "demo-user",
      email: "demo@nook.local",
      displayName: "Khách dùng thử",
      photoURL: null,
    },
    profile: null,
    isOwner: false,
    errorMessage: null,
    getIdToken: vi.fn(),
    signInWithGoogle: vi.fn(),
    signOutUser: vi.fn(),
    enterDemoPreview: vi.fn(),
    isDemoMode: true,
  };
}

describe("InterviewPrepPanel", () => {
  beforeEach(() => {
    authState.value = null;
    firestoreMocks.isConfigured = true;
    firestoreMocks.snapshotNext = null;
    firestoreMocks.snapshotError = null;
    firestoreMocks.unsub.mockClear();
    firestoreMocks.collection.mockClear();
    firestoreMocks.doc.mockClear();
    firestoreMocks.setDoc.mockReset();
    firestoreMocks.setDoc.mockResolvedValue(undefined);
    firestoreMocks.deleteDoc.mockReset();
    firestoreMocks.deleteDoc.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders summary counters, scrollable category pills, and flips flashcard to reveal answer, key points, and 3 SRS buttons", () => {
    const { container } = render(<InterviewPrepPanel />);

    expect(container.textContent).not.toMatch(BANNED_UI_JARGON_REGEX);

    const summary = screen.getByLabelText(/Tổng quan ôn tập/i);
    expect(within(summary).getByText("Cần ôn")).toBeTruthy();
    expect(within(summary).getByText("Đang học")).toBeTruthy();
    expect(within(summary).getByText("Đã vững")).toBeTruthy();
    expect(within(summary).getByText("Tổng số câu")).toBeTruthy();
    expect(within(summary).getAllByText("20").length).toBeGreaterThanOrEqual(2);

    const filterGroup = screen.getByRole("group", { name: /Lọc theo chủ đề/i });
    expect(filterGroup.className).toContain("overflow-x-auto");
    expect(filterGroup.className).toContain("no-scrollbar");
    expect(
      within(filterGroup).getByRole("button", { name: "Tất cả" })
    ).toBeTruthy();
    for (const cat of INTERVIEW_CATEGORIES) {
      expect(
        within(filterGroup).getByRole("button", {
          name: INTERVIEW_CATEGORY_LABELS_VI[cat],
        })
      ).toBeTruthy();
    }

    const firstCard = STARTER_INTERVIEW_CARDS[0];
    expect(screen.getByText(firstCard.question)).toBeTruthy();
    expect(screen.queryByText(/Ý chính cần nêu/i)).toBeNull();
    expect(screen.queryByText(firstCard.answer)).toBeNull();

    // Verify no nested interactive buttons
    const allInteractive = container.querySelectorAll('button, [role="button"]');
    for (const el of allInteractive) {
      expect(el.parentElement?.closest('button, [role="button"]')).toBeNull();
    }

    // Flip flashcard to reveal answer and key points
    fireEvent.click(
      screen.getByRole("button", { name: /Lật thẻ câu hỏi/i })
    );

    expect(screen.getByText(/Ý chính cần nêu/i)).toBeTruthy();
    expect(screen.getByText(firstCard.answer)).toBeTruthy();
    for (const kp of firstCard.keyPoints) {
      expect(screen.getByText(kp)).toBeTruthy();
    }

    // Starter cards must not expose delete button
    expect(screen.queryByRole("button", { name: /Xóa câu hỏi/i })).toBeNull();

    // Verify 3 SRS buttons
    expect(screen.getByRole("button", { name: /Chưa thuộc/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Nhớ sơ/i })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Trả lời tự tin/i })
    ).toBeTruthy();
  });

  it("writes a 13-key Firestore payload on Live rating and preserves immutable createdAt when rating the same starter card again", async () => {
    vi.useFakeTimers();
    const t1 = 1_750_000_000_000;
    vi.setSystemTime(t1);

    authState.value = makeLiveAuth("uid-live-1");
    render(<InterviewPrepPanel />);

    expect(firestoreMocks.collection).toHaveBeenCalledWith(
      expect.anything(),
      "users",
      "uid-live-1",
      "interviewCards"
    );

    await act(async () => {
      firestoreMocks.snapshotNext?.({ docs: [] });
    });

    const firstStarter = STARTER_INTERVIEW_CARDS[0];
    expect(screen.getByText(firstStarter.question)).toBeTruthy();
    expect(screen.getByText("Thẻ 1 / 20")).toBeTruthy();

    // First review: rate "Nhớ sơ" (good) at t1
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Nhớ sơ/i }));
    });

    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(1);
    const [firstRef, firstPayload] = firestoreMocks.setDoc.mock
      .calls[0] as unknown as [
      { path: string; id: string },
      Record<string, unknown>,
    ];

    expect(firstRef.path).toBe(
      `users/uid-live-1/interviewCards/${firstStarter.id}`
    );
    expect(Object.keys(firstPayload).sort()).toEqual([
      "answer",
      "category",
      "correctCount",
      "createdAt",
      "id",
      "isCustom",
      "keyPoints",
      "lastReviewedAt",
      "nextReviewAt",
      "question",
      "status",
      "updatedAt",
      "wrongCount",
    ]);
    expect(firstPayload.id).toBe(firstStarter.id);
    expect(firstPayload.isCustom).toBe(false);
    expect(firstPayload.status).toBe("learning");
    expect(firstPayload.correctCount).toBe(1);
    expect(firstPayload.wrongCount).toBe(0);
    expect(firstPayload.createdAt).toBe(t1);
    expect(firstPayload.updatedAt).toBe(t1);
    expect(firstPayload.lastReviewedAt).toBe(t1);

    // Queue advanced to card 2; go back to card 1 and rate it a second time at t2
    expect(screen.getByText("Thẻ 2 / 20")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Thẻ trước/i }));
    expect(screen.getByText("Thẻ 1 / 20")).toBeTruthy();
    expect(screen.getByText(firstStarter.question)).toBeTruthy();

    // Simulate snapshot delivering the first write, then advance time and rate again
    await act(async () => {
      firestoreMocks.snapshotNext?.({
        docs: [{ id: firstStarter.id, data: () => firstPayload }],
      });
    });

    const t2 = t1 + 5_000;
    vi.setSystemTime(t2);

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Trả lời tự tin/i })
      );
    });

    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(2);
    const [secondRef, secondPayload] = firestoreMocks.setDoc.mock
      .calls[1] as unknown as [
      { path: string; id: string },
      Record<string, unknown>,
    ];
    expect(secondRef.path).toBe(
      `users/uid-live-1/interviewCards/${firstStarter.id}`
    );
    expect(secondPayload.isCustom).toBe(false);
    expect(secondPayload.status).toBe("mastered");
    expect(secondPayload.correctCount).toBe(2);
    expect(secondPayload.createdAt).toBe(t1);
    expect(secondPayload.updatedAt).toBe(t2);
    expect(secondPayload.lastReviewedAt).toBe(t2);
  });

  it("creates, edits (preserving createdAt), and deletes a custom Q&A card via modal in Live mode and Demo mode", async () => {
    vi.useFakeTimers();
    const tCreate = 1_760_000_000_000;
    vi.setSystemTime(tCreate);

    authState.value = makeLiveAuth("uid-live-2");
    render(<InterviewPrepPanel />);

    await act(async () => {
      firestoreMocks.snapshotNext?.({ docs: [] });
    });

    // Open "+ Thêm câu hỏi" modal
    fireEvent.click(screen.getByRole("button", { name: /Thêm câu hỏi/i }));
    const dialog = screen.getByRole("dialog", { name: /Thêm câu hỏi ôn tập/i });
    expect(dialog.getAttribute("aria-modal")).toBe("true");

    // Validation: empty submit stays open with alert and no Firestore write
    fireEvent.click(
      within(dialog).getByRole("button", { name: /Lưu câu hỏi/i })
    );
    expect(within(dialog).getByRole("alert").textContent).toMatch(/câu hỏi/i);
    expect(firestoreMocks.setDoc).not.toHaveBeenCalled();

    // Validation: > 8 key points rejected
    fireEvent.change(within(dialog).getByLabelText(/Chủ đề/i), {
      target: { value: "architecture" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Câu hỏi/i), {
      target: { value: "Rate limiting bằng Token Bucket hoạt động ra sao?" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Câu trả lời mẫu/i), {
      target: {
        value:
          "Token Bucket nạp token theo tốc độ cố định và trừ token mỗi khi có request hợp lệ.",
      },
    });
    fireEvent.change(within(dialog).getByLabelText(/Ý chính cần nêu/i), {
      target: {
        value: ["1", "2", "3", "4", "5", "6", "7", "8", "9"].join("\n"),
      },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: /Lưu câu hỏi/i })
    );
    expect(within(dialog).getByRole("alert").textContent).toMatch(/tối đa 8/i);
    expect(firestoreMocks.setDoc).not.toHaveBeenCalled();

    // Valid 3 newline-separated key points
    fireEvent.change(within(dialog).getByLabelText(/Ý chính cần nêu/i), {
      target: {
        value: "  Nạp token đều theo thời gian  \n\nCho phép burst ngắn hạn\nTrả về 429 khi cạn token",
      },
    });

    await act(async () => {
      fireEvent.click(
        within(dialog).getByRole("button", { name: /Lưu câu hỏi/i })
      );
    });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(1);
    const [createdRef, createdPayload] = firestoreMocks.setDoc.mock
      .calls[0] as unknown as [
      { path: string; id: string },
      Record<string, unknown>,
    ];
    expect(createdRef.path).toMatch(
      /^users\/uid-live-2\/interviewCards\/iv-custom-/
    );
    expect(createdPayload.category).toBe("architecture");
    expect(createdPayload.isCustom).toBe(true);
    expect(createdPayload.keyPoints).toEqual([
      "Nạp token đều theo thời gian",
      "Cho phép burst ngắn hạn",
      "Trả về 429 khi cạn token",
    ]);
    expect(createdPayload.createdAt).toBe(tCreate);
    expect(createdPayload.updatedAt).toBe(tCreate);

    // Custom card is active on flashcard; flip to reveal Edit and Delete buttons
    expect(
      screen.getByText("Rate limiting bằng Token Bucket hoạt động ra sao?")
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: /Lật thẻ câu hỏi/i })
    );

    const tEdit = tCreate + 60_000;
    vi.setSystemTime(tEdit);

    fireEvent.click(screen.getByRole("button", { name: /Chỉnh sửa/i }));
    const editDialog = screen.getByRole("dialog", {
      name: /Chỉnh sửa câu hỏi ôn tập/i,
    });
    fireEvent.change(within(editDialog).getByLabelText(/Câu hỏi/i), {
      target: {
        value: "Token Bucket và Sliding Window khác nhau điểm nào?",
      },
    });

    await act(async () => {
      fireEvent.click(
        within(editDialog).getByRole("button", { name: /Cập nhật câu hỏi/i })
      );
    });

    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(2);
    const [editedRef, editedPayload] = firestoreMocks.setDoc.mock
      .calls[1] as unknown as [
      { path: string; id: string },
      Record<string, unknown>,
    ];
    expect(editedRef.path).toBe(createdRef.path);
    expect(editedPayload.question).toBe(
      "Token Bucket và Sliding Window khác nhau điểm nào?"
    );
    expect(editedPayload.createdAt).toBe(tCreate);
    expect(editedPayload.updatedAt).toBe(tEdit);

    // Delete the custom card via deleteDoc
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Xóa câu hỏi/i }));
    });
    expect(firestoreMocks.deleteDoc).toHaveBeenCalledWith(
      expect.objectContaining({ path: createdRef.path })
    );
    expect(
      screen.queryByText("Token Bucket và Sliding Window khác nhau điểm nào?")
    ).toBeNull();

    // Demo Mode custom card creation/edit/delete works locally without Firestore
    cleanup();
    firestoreMocks.setDoc.mockClear();
    firestoreMocks.deleteDoc.mockClear();
    authState.value = makeDemoAuth();

    render(<InterviewPrepPanel />);
    fireEvent.click(screen.getByRole("button", { name: /Thêm câu hỏi/i }));
    const demoDialog = screen.getByRole("dialog", {
      name: /Thêm câu hỏi ôn tập/i,
    });
    fireEvent.change(within(demoDialog).getByLabelText(/Câu hỏi/i), {
      target: { value: "Câu hỏi demo tự tạo" },
    });
    fireEvent.change(within(demoDialog).getByLabelText(/Câu trả lời mẫu/i), {
      target: { value: "Nội dung demo tự tạo" },
    });
    await act(async () => {
      fireEvent.click(
        within(demoDialog).getByRole("button", { name: /Lưu câu hỏi/i })
      );
    });
    expect(firestoreMocks.setDoc).not.toHaveBeenCalled();
    expect(screen.getByText("Câu hỏi demo tự tạo")).toBeTruthy();

    // Escape closes modal cleanly without saving
    fireEvent.click(screen.getByRole("button", { name: /Thêm câu hỏi/i }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("filters across question, answer, and keyPoints, and switches cleanly between Thẻ ghi nhớ and Danh sách modes", async () => {
    render(<InterviewPrepPanel />);

    // Switch to Danh sách mode and see all 20 starter cards
    const listTab = screen.getByRole("tab", { name: /Danh sách/i });
    fireEvent.click(listTab);
    expect(listTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("20 câu")).toBeTruthy();

    // Search by keyPoint / answer / question keyword (accent-insensitive)
    const searchInput = screen.getByRole("searchbox", {
      name: /Tìm kiếm câu hỏi/i,
    });
    fireEvent.change(searchInput, { target: { value: "Cache Stampede" } });

    expect(screen.getByText("1 câu")).toBeTruthy();
    expect(
      screen.getByText(/Khi áp dụng Caching cho API đọc nhiều/i)
    ).toBeTruthy();

    // Expand row to inspect answer & keyPoints, and confirm no delete button on starter card
    fireEvent.click(screen.getByRole("button", { name: /Xem dàn ý/i }));
    expect(screen.getByText(/Cache Penetration/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Xóa câu hỏi/i })).toBeNull();

    // Switch back to Thẻ ghi nhớ and confirm filtered deck carries over
    const flashcardTab = screen.getByRole("tab", { name: /Thẻ ghi nhớ/i });
    fireEvent.click(flashcardTab);
    expect(flashcardTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Thẻ 1 / 1")).toBeTruthy();
    expect(
      screen.getByText(/Khi áp dụng Caching cho API đọc nhiều/i)
    ).toBeTruthy();

    // Rate starter card -> "Đặt lại tiến độ" resets progress back to Mới in Danh sách mode
    fireEvent.click(screen.getByRole("button", { name: /Nhớ sơ/i }));
    expect(screen.getByText(/Đã hoàn thành lượt ôn hiện tại/i)).toBeTruthy();

    fireEvent.click(listTab);
    const resetBtn = screen.getByRole("button", { name: /Đặt lại tiến độ/i });
    fireEvent.click(resetBtn);
    expect(
      screen.queryByRole("button", { name: /Đặt lại tiến độ/i })
    ).toBeNull();

    // Clear search and filter by Phỏng vấn EN category (3 cards)
    fireEvent.click(screen.getByRole("button", { name: /Xóa tìm kiếm/i }));
    const filterGroup = screen.getByRole("group", { name: /Lọc theo chủ đề/i });
    fireEvent.click(
      within(filterGroup).getByRole("button", { name: "Phỏng vấn EN" })
    );
    expect(screen.getByText("3 câu")).toBeTruthy();
    expect(
      screen.getByText("Tell me about yourself and your capstone project.")
    ).toBeTruthy();
  });

  it("handles Live setDoc rollback, onSnapshot fallback, and re-queues 'Chưa thuộc' cards within the active round", async () => {
    authState.value = makeLiveAuth("uid-live-err");
    render(<InterviewPrepPanel />);

    // Snapshot error keeps starter deck usable with friendly Vietnamese notice
    await act(async () => {
      firestoreMocks.snapshotError?.(new Error("permission-denied"));
    });
    const loadAlert = screen.getByRole("alert").textContent ?? "";
    expect(loadAlert).toMatch(/không thể đồng bộ/i);
    expect(loadAlert).not.toMatch(BANNED_UI_JARGON_REGEX);
    expect(screen.getByText(STARTER_INTERVIEW_CARDS[0].question)).toBeTruthy();

    // Rating "Chưa thuộc" when setDoc rejects rolls back KPI count and shows friendly alert
    firestoreMocks.setDoc.mockRejectedValueOnce(new Error("offline"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Chưa thuộc/i }));
    });
    const summary = screen.getByLabelText(/Tổng quan ôn tập/i);
    expect(within(summary).getAllByText("20")).toHaveLength(2);
    expect(within(summary).getAllByText("0")).toHaveLength(2);
    const writeAlert = screen.getByRole("alert").textContent ?? "";
    expect(writeAlert).toMatch(/không thể lưu tiến độ/i);
    expect(writeAlert).not.toMatch(BANNED_UI_JARGON_REGEX);
    // Card was still re-queued at the end (20 -> 21)
    expect(screen.getByText("Thẻ 2 / 21")).toBeTruthy();
  });

  it("completes a full flashcard round including a re-queued 'Chưa thuộc' card beyond filteredCards.length", async () => {
    render(<InterviewPrepPanel />);

    // Filter to 3-card Phỏng vấn EN category
    const filterGroup = screen.getByRole("group", { name: /Lọc theo chủ đề/i });
    fireEvent.click(
      within(filterGroup).getByRole("button", { name: "Phỏng vấn EN" })
    );

    const enCards = STARTER_INTERVIEW_CARDS.filter(
      (card) => card.category === "behavioral_en"
    );
    expect(enCards).toHaveLength(3);
    expect(screen.getByText("Thẻ 1 / 3")).toBeTruthy();
    expect(screen.getByText(enCards[0].question)).toBeTruthy();

    // 1. Rate Card 1 "Chưa thuộc" -> queue expands to 4 and advances to Card 2
    fireEvent.click(screen.getByRole("button", { name: /Chưa thuộc/i }));
    expect(screen.getByText("Thẻ 2 / 4")).toBeTruthy();
    expect(screen.getByText(enCards[1].question)).toBeTruthy();

    // 2. Rate Card 2 "Nhớ sơ" -> advances to Card 3
    fireEvent.click(screen.getByRole("button", { name: /Nhớ sơ/i }));
    expect(screen.getByText("Thẻ 3 / 4")).toBeTruthy();
    expect(screen.getByText(enCards[2].question)).toBeTruthy();

    // 3. Rate Card 3 "Trả lời tự tin" -> advances to re-queued Card 1 at index 3 (Thẻ 4 / 4)
    fireEvent.click(screen.getByRole("button", { name: /Trả lời tự tin/i }));
    expect(screen.getByText("Thẻ 4 / 4")).toBeTruthy();
    expect(screen.getByText(enCards[0].question)).toBeTruthy();

    // 4. Rate re-queued Card 1 "Nhớ sơ" -> round completes cleanly
    fireEvent.click(screen.getByRole("button", { name: /Nhớ sơ/i }));
    expect(screen.getByText(/Đã hoàn thành lượt ôn hiện tại/i)).toBeTruthy();
  });

  it("uses DynamoDB instead of internal stack terms in iv-db-2", () => {
    const db2 = STARTER_INTERVIEW_CARDS.find((card) => card.id === "iv-db-2");
    expect(db2).toBeTruthy();
    expect(db2?.answer).toContain("DynamoDB");
    expect(db2?.answer).not.toMatch(/firestore|firebase/i);
  });

  it("ignores stale setDoc rejection when a newer rating on the same card supersedes it", async () => {
    authState.value = makeLiveAuth("uid-live-race");
    render(<InterviewPrepPanel />);

    await act(async () => {
      firestoreMocks.snapshotNext?.({ docs: [] });
    });

    let rejectFirst!: (err: Error) => void;
    let resolveSecond!: () => void;
    firestoreMocks.setDoc
      .mockImplementationOnce(
        () =>
          new Promise<void>((_res, rej) => {
            rejectFirst = rej;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((res) => {
            resolveSecond = res;
          })
      );

    // Rate card 1 as "Nhớ sơ" (pending #1), go back, then rate card 1 as "Trả lời tự tin" (pending #2)
    fireEvent.click(screen.getByRole("button", { name: /Nhớ sơ/i }));
    fireEvent.click(screen.getByRole("button", { name: /Thẻ trước/i }));
    fireEvent.click(screen.getByRole("button", { name: /Trả lời tự tin/i }));

    const summary = screen.getByLabelText(/Tổng quan ôn tập/i);
    expect(within(summary).getByText("19")).toBeTruthy();

    // Stale failure of write #1 must NOT clobber write #2's optimistic state or show error
    await act(async () => {
      rejectFirst(new Error("stale network timeout"));
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(within(summary).getByText("19")).toBeTruthy();

    await act(async () => {
      resolveSecond();
    });
    expect(within(summary).getByText("19")).toBeTruthy();
  });
});
