import React, { useState } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandPalette } from "./command-palette";

const authState = vi.hoisted(() => ({
  isDemoMode: true,
  uid: "demo-user",
}));

const firestoreMocks = vi.hoisted(() => ({
  getDocs: vi.fn<
    (q: { path: string; limitCount?: number }) => Promise<{
      docs: Array<{ id: string; data: () => Record<string, unknown> }>;
    }>
  >(async () => ({ docs: [] })),
  onSnapshot: vi.fn(),
  limitCalls: [] as Array<{ path?: string; n: number }>,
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
  orderBy: () => ({ type: "orderBy" }),
  limit: (n: number) => {
    firestoreMocks.limitCalls.push({ n });
    return { type: "limit", n };
  },
  query: (
    colRef: { path: string },
    ...constraints: Array<{ type?: string; n?: number }>
  ) => {
    const limitConstraint = constraints.find((c) => c.type === "limit");
    return {
      path: colRef.path,
      limitCount: limitConstraint?.n,
    };
  },
  getDocs: (q: { path: string; limitCount?: number }) =>
    firestoreMocks.getDocs(q),
  onSnapshot: (...args: unknown[]) => firestoreMocks.onSnapshot(...args),
}));

function makeCallbacks() {
  return {
    onNavigate: vi.fn(),
    onSelectNote: vi.fn(),
    onSelectEvent: vi.fn(),
    onCreateNote: vi.fn(),
    onCreateEvent: vi.fn(),
    onTogglePomodoro: vi.fn(),
    onToggleTheme: vi.fn(),
    onSelectVocab: vi.fn(),
    onSelectProjectTask: vi.fn(),
    onSelectProjectResource: vi.fn(),
    onCreateProjectTask: vi.fn(),
    onCreateProjectResource: vi.fn(),
  };
}

function Harness({
  callbacks = makeCallbacks(),
}: {
  callbacks?: ReturnType<typeof makeCallbacks>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Mở tìm nhanh
      </button>
      <CommandPalette
        open={open}
        onOpen={() => setOpen(true)}
        onClose={() => setOpen(false)}
        theme="light"
        {...callbacks}
      />
    </div>
  );
}

describe("CommandPalette", () => {
  beforeEach(() => {
    authState.isDemoMode = true;
    authState.uid = "demo-user";
    firestoreMocks.getDocs.mockReset();
    firestoreMocks.getDocs.mockResolvedValue({ docs: [] });
    firestoreMocks.onSnapshot.mockClear();
    firestoreMocks.limitCalls = [];
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("opens on Ctrl+K / Cmd+K, ignores isComposing IME events, and restores focus on Escape", () => {
    const callbacks = makeCallbacks();
    render(<Harness callbacks={callbacks} />);

    const trigger = screen.getByRole("button", { name: "Mở tìm nhanh" });
    trigger.focus();

    // IME composing Ctrl+K must be ignored
    fireEvent.keyDown(window, {
      key: "k",
      ctrlKey: true,
      isComposing: true,
    });
    expect(screen.queryByRole("dialog")).toBeNull();

    // Normal Ctrl+K opens palette and focuses search input
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const dialog = screen.getByRole("dialog", { name: "Tìm kiếm nhanh" });
    const input = within(dialog).getByRole("combobox");
    expect(document.activeElement).toBe(input);

    // Escape closes and restores focus
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);

    // Cmd+K (metaKey) also opens
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(screen.getByRole("dialog", { name: "Tìm kiếm nhanh" })).toBeTruthy();
  });

  it("searches Vietnamese notes, quick actions, nav views, and TOEIC vocab in Demo Mode with Arrow/Enter keyboard nav", () => {
    const callbacks = makeCallbacks();
    render(<Harness callbacks={callbacks} />);

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const dialog = screen.getByRole("dialog", { name: "Tìm kiếm nhanh" });
    const input = within(dialog).getByRole("combobox");

    // Accent-insensitive note search
    fireEvent.change(input, { target: { value: "ke hoach on tap" } });
    const noteOption = within(dialog).getByRole("option", {
      name: /Kế hoạch ôn tập TOEIC/i,
    });
    expect(noteOption).toBeTruthy();

    fireEvent.keyDown(input, { key: "Enter" });
    expect(callbacks.onSelectNote).toHaveBeenCalledWith("demo-note-toeic");
    expect(screen.queryByRole("dialog")).toBeNull();

    // Reopen and navigate with ArrowDown / ArrowUp to quick action
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input2 = within(
      screen.getByRole("dialog", { name: "Tìm kiếm nhanh" })
    ).getByRole("combobox");
    fireEvent.change(input2, { target: { value: "pomodoro" } });

    const listbox = screen.getByRole("listbox");
    const options = within(listbox).getAllByRole("option");
    expect(options[0].getAttribute("aria-selected")).toBe("true");
    expect(options[0].textContent).toContain("Bật / Tạm dừng Pomodoro");

    fireEvent.keyDown(input2, { key: "Enter" });
    expect(callbacks.onTogglePomodoro).toHaveBeenCalledTimes(1);

    // Reopen and search built-in TOEIC vocab (120 words)
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input3 = within(
      screen.getByRole("dialog", { name: "Tìm kiếm nhanh" })
    ).getByRole("combobox");
    fireEvent.change(input3, { target: { value: "schedule" } });

    const vocabOption = screen.getByRole("option", { name: /^schedule\b/i });
    expect(vocabOption).toBeTruthy();
    fireEvent.click(vocabOption);
    expect(callbacks.onSelectVocab).toHaveBeenCalledWith(450, "schedule");

    // ArrowDown / ArrowUp wraps cleanly across nav views
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input4 = within(
      screen.getByRole("dialog", { name: "Tìm kiếm nhanh" })
    ).getByRole("combobox");
    fireEvent.change(input4, { target: { value: "thoi tiet" } });
    fireEvent.keyDown(input4, { key: "ArrowDown" });
    fireEvent.keyDown(input4, { key: "ArrowUp" });
    fireEvent.keyDown(input4, { key: "Enter" });
    expect(callbacks.onNavigate).toHaveBeenCalledWith("work-weather");
  });

  it("lazily fetches notes(100), events(100), customVocab(200), projectTasks(100), and projectResources(100) via getDocs ONLY on open and discards stale fetches", async () => {
    authState.isDemoMode = false;
    authState.uid = "user-cmd-1";

    let resolveFirstNotes:
      | ((val: {
          docs: Array<{ id: string; data: () => Record<string, unknown> }>;
        }) => void)
      | null = null;

    firestoreMocks.getDocs.mockImplementation((q) => {
      if (q.path.endsWith("/notes") && !resolveFirstNotes) {
        return new Promise((resolve) => {
          resolveFirstNotes = resolve;
        });
      }
      if (q.path.endsWith("/notes")) {
        return Promise.resolve({
          docs: [
            {
              id: "fresh-note",
              data: () => ({
                title: "Ghi chú mới nhất",
                content: "Nội dung mới",
                tags: [],
              }),
            },
          ],
        });
      }
      if (q.path.endsWith("/events")) {
        return Promise.resolve({
          docs: [
            {
              id: "ev-1",
              data: () => ({
                title: "Họp dự án quý 4",
                description: "Phòng A",
                startAt: new Date(2026, 11, 15, 14, 0, 0).getTime(),
                allDay: false,
              }),
            },
          ],
        });
      }
      if (q.path.endsWith("/projectTasks")) {
        return Promise.resolve({
          docs: [
            {
              id: "live-pt-1",
              data: () => ({
                projectId: "proj-live-1",
                title: "Triển khai thanh toán",
                description: "Kiểm thử tích hợp",
                column: "in_progress",
                stage: "MVP",
              }),
            },
          ],
        });
      }
      if (q.path.endsWith("/projectResources")) {
        return Promise.reject(new Error("permission-denied"));
      }
      return Promise.resolve({
        docs: [
          {
            id: "cv-1",
            data: () => ({
              word: "onboarding",
              meaningVi: "quy trình hội nhập",
              tier: 600,
              topic: "Nhân sự",
            }),
          },
        ],
      });
    });

    const callbacks = makeCallbacks();
    render(<Harness callbacks={callbacks} />);

    // Closed initially -> ZERO getDocs and ZERO onSnapshot
    expect(firestoreMocks.getDocs).not.toHaveBeenCalled();
    expect(firestoreMocks.onSnapshot).not.toHaveBeenCalled();

    // Open #1 (notes hangs) -> close rapidly -> Open #2
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(firestoreMocks.getDocs).toHaveBeenCalledTimes(5);
    expect(
      firestoreMocks.getDocs.mock.calls.map(([q]) => [q.path, q.limitCount])
    ).toEqual([
      ["users/user-cmd-1/notes", 100],
      ["users/user-cmd-1/events", 100],
      ["users/user-cmd-1/customVocab", 200],
      ["users/user-cmd-1/projectTasks", 100],
      ["users/user-cmd-1/projectResources", 100],
    ]);

    // Close and reopen #2
    fireEvent.keyDown(
      within(screen.getByRole("dialog", { name: "Tìm kiếm nhanh" })).getByRole(
        "combobox"
      ),
      { key: "Escape" }
    );
    await act(async () => {
      fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    });

    // Resolve stale #1 notes with an obsolete title AFTER #2 succeeded
    await act(async () => {
      resolveFirstNotes?.({
        docs: [
          {
            id: "stale-note",
            data: () => ({
              title: "Ghi chú cũ bị trễ",
              content: "",
              tags: [],
            }),
          },
        ],
      });
    });

    const dialog = screen.getByRole("dialog", { name: "Tìm kiếm nhanh" });
    const input = within(dialog).getByRole("combobox");

    fireEvent.change(input, { target: { value: "Ghi chu cu" } });
    expect(
      within(dialog).queryByRole("option", { name: /Ghi chú cũ bị trễ/i })
    ).toBeNull();

    fireEvent.change(input, { target: { value: "Ghi chu moi" } });
    expect(
      within(dialog).getByRole("option", { name: /Ghi chú mới nhất/i })
    ).toBeTruthy();

    // Custom vocab item opens custom tab
    fireEvent.change(input, { target: { value: "onboarding" } });
    fireEvent.click(
      within(dialog).getByRole("option", { name: /onboarding/i })
    );
    expect(callbacks.onSelectVocab).toHaveBeenCalledWith("custom", "onboarding");

    // Partial failure on projectResources shows warning without breaking live projectTasks
    await act(async () => {
      fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    });
    const dialog2 = screen.getByRole("dialog", { name: "Tìm kiếm nhanh" });
    expect(within(dialog2).getByRole("alert")).toBeTruthy();
    const inputLiveTask = within(dialog2).getByRole("combobox");
    fireEvent.change(inputLiveTask, { target: { value: "thanh toan" } });
    fireEvent.click(
      within(dialog2).getByRole("option", { name: /Triển khai thanh toán/i })
    );
    expect(callbacks.onSelectProjectTask).toHaveBeenCalledWith(
      "proj-live-1",
      "live-pt-1"
    );
    expect(firestoreMocks.onSnapshot).not.toHaveBeenCalled();
  });

  it("closes on dialog-wide Escape when focus moves off input and invalidates pending fetches on unmount", async () => {
    authState.isDemoMode = false;
    authState.uid = "user-cmd-unmount";

    let resolvePendingNotes!: (val: {
      docs: Array<{ id: string; data: () => Record<string, unknown> }>;
    }) => void;

    firestoreMocks.getDocs.mockImplementation((q) => {
      if (q.path.endsWith("/notes")) {
        return new Promise((resolve) => {
          resolvePendingNotes = resolve;
        });
      }
      return Promise.resolve({ docs: [] });
    });

    const callbacks = makeCallbacks();
    const onCloseSpy = vi.fn();
    const { unmount } = render(
      <div>
        <button type="button">Ngoài hộp thoại</button>
        <CommandPalette
          open={true}
          onOpen={vi.fn()}
          onClose={onCloseSpy}
          theme="light"
          {...callbacks}
        />
      </div>
    );

    // Move focus off <input> onto the Esc button inside the dialog
    const closeBtn = screen.getByRole("button", { name: "Đóng tìm kiếm nhanh" });
    closeBtn.focus();
    expect(document.activeElement).toBe(closeBtn);

    fireEvent.keyDown(closeBtn, { key: "Escape" });
    expect(onCloseSpy).toHaveBeenCalledTimes(1);

    // Also test Escape at window level when focus is outside dialog
    const outsideBtn = screen.getByRole("button", { name: "Ngoài hộp thoại" });
    outsideBtn.focus();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCloseSpy).toHaveBeenCalledTimes(2);

    // Unmount while notes getDocs is still pending -> resolving afterwards must not warn or throw
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    unmount();

    await act(async () => {
      resolvePendingNotes({
        docs: [
          {
            id: "late-note",
            data: () => ({ title: "Late", content: "", tags: [] }),
          },
        ],
      });
      await Promise.resolve();
    });

    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("matches teleprompter, defense/interview, and document assistant keywords to work-webcam and work-converter", () => {
    const callbacks = makeCallbacks();
    render(<Harness callbacks={callbacks} />);

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const dialog = screen.getByRole("dialog", { name: "Tìm kiếm nhanh" });
    const input = within(dialog).getByRole("combobox");

    for (const kw of ["teleprompter", "phản biện", "phỏng vấn"]) {
      fireEvent.change(input, { target: { value: kw } });
      expect(
        within(dialog).getByRole("option", { name: /Webcam/i })
      ).toBeTruthy();
    }

    for (const kw of ["tóm tắt", "soát báo cáo"]) {
      fireEvent.change(input, { target: { value: kw } });
      expect(
        within(dialog).getByRole("option", { name: /Chuyển đổi file/i })
      ).toBeTruthy();
    }

    fireEvent.change(input, { target: { value: "tóm tắt" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(callbacks.onNavigate).toHaveBeenCalledWith("work-converter");
  });

  it("matches Dự án nav keywords, quick project actions, demo project tasks, and demo project resources", () => {
    const callbacks = makeCallbacks();
    render(<Harness callbacks={callbacks} />);

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const dialog = screen.getByRole("dialog", { name: "Tìm kiếm nhanh" });
    const input = within(dialog).getByRole("combobox");

    for (const kw of ["du an", "kanban", "github"]) {
      fireEvent.change(input, { target: { value: kw } });
      expect(
        within(dialog).getByRole("option", { name: /^Đồ án cá nhân/i })
      ).toBeTruthy();
    }

    fireEvent.change(input, { target: { value: "du an" } });
    fireEvent.click(
      within(dialog).getByRole("option", { name: /^Đồ án cá nhân/i })
    );
    expect(callbacks.onNavigate).toHaveBeenCalledWith("work-projects");

    // Demo project task
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const inputTask = within(
      screen.getByRole("dialog", { name: "Tìm kiếm nhanh" })
    ).getByRole("combobox");
    fireEvent.change(inputTask, { target: { value: "Chốt đề tài" } });
    fireEvent.click(
      screen.getByRole("option", { name: /Chốt đề tài & phạm vi đồ án/i })
    );
    expect(callbacks.onSelectProjectTask).toHaveBeenCalledWith(
      "demo-proj-hk2",
      "demo-task-1"
    );

    // Demo project resource
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const inputRes = within(
      screen.getByRole("dialog", { name: "Tìm kiếm nhanh" })
    ).getByRole("combobox");
    fireEvent.change(inputRes, { target: { value: "Spaced Repetition" } });
    fireEvent.click(
      screen.getByRole("option", {
        name: /Optimizing Spaced Repetition Intervals/i,
      })
    );
    expect(callbacks.onSelectProjectResource).toHaveBeenCalledWith(
      "demo-proj-hk2",
      "demo-res-1"
    );

    // Quick actions
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const inputAct1 = within(
      screen.getByRole("dialog", { name: "Tìm kiếm nhanh" })
    ).getByRole("combobox");
    fireEvent.change(inputAct1, { target: { value: "them viec do an" } });
    fireEvent.click(
      screen.getByRole("option", { name: /Thêm việc đồ án mới/i })
    );
    expect(callbacks.onCreateProjectTask).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const inputAct2 = within(
      screen.getByRole("dialog", { name: "Tìm kiếm nhanh" })
    ).getByRole("combobox");
    fireEvent.change(inputAct2, { target: { value: "luu tai lieu tham khao" } });
    fireEvent.click(
      screen.getByRole("option", { name: /Lưu tài liệu tham khảo/i })
    );
    expect(callbacks.onCreateProjectResource).toHaveBeenCalledTimes(1);
  });

  it("matches Hôm nay / Bento keywords and navigates to work-today", () => {
    const callbacks = makeCallbacks();
    render(<Harness callbacks={callbacks} />);

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const dialog = screen.getByRole("dialog", { name: "Tìm kiếm nhanh" });
    const input = within(dialog).getByRole("combobox");

    fireEvent.change(input, { target: { value: "bento" } });
    expect(
      within(dialog).getByRole("option", { name: /Hôm nay/i })
    ).toBeTruthy();

    fireEvent.change(input, { target: { value: "hom nay" } });
    fireEvent.click(within(dialog).getByRole("option", { name: /^Hôm nay/i }));
    expect(callbacks.onNavigate).toHaveBeenCalledWith("work-today");
  });
});
