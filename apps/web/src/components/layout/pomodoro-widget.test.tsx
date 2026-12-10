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
import { PomodoroWidget, type PomodoroWidgetHandle } from "./pomodoro-widget";

const authState = vi.hoisted(() => ({
  isDemoMode: true,
  uid: "demo-user",
}));

const firestoreMocks = vi.hoisted(() => ({
  snapshotNext: null as
    | ((snap: {
        docs: Array<{ id: string; data: () => Record<string, unknown> }>;
      }) => void)
    | null,
  snapshotError: null as ((err: Error) => void) | null,
  unsub: vi.fn(),
  setDoc: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
  whereCalls: [] as unknown[][],
  orderByCalls: [] as unknown[][],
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
  doc: (_db: unknown, ...segments: string[]) => ({
    path: segments.join("/"),
    id: segments[segments.length - 1],
  }),
  where: (...args: unknown[]) => {
    firestoreMocks.whereCalls.push(args);
    return { type: "where", args };
  },
  orderBy: (...args: unknown[]) => {
    firestoreMocks.orderByCalls.push(args);
    return { type: "orderBy", args };
  },
  query: (colRef: { path: string }, ...constraints: unknown[]) => ({
    path: colRef.path,
    constraints,
  }),
  onSnapshot: (
    _q: unknown,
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
}));

describe("PomodoroWidget", () => {
  const originalAudioContext = Object.getOwnPropertyDescriptor(
    window,
    "AudioContext"
  );
  let chimePlayCount = 0;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 10, 10, 0, 0)); // 2026-12-10 10:00:00
    authState.isDemoMode = true;
    authState.uid = "demo-user";
    chimePlayCount = 0;

    firestoreMocks.snapshotNext = null;
    firestoreMocks.snapshotError = null;
    firestoreMocks.unsub.mockClear();
    firestoreMocks.setDoc.mockClear();
    firestoreMocks.whereCalls = [];
    firestoreMocks.orderByCalls = [];

    class MockAudioContext {
      state = "running";
      currentTime = 0;
      destination = {};
      constructor() {
        chimePlayCount += 1;
      }
      createOscillator() {
        return {
          type: "",
          frequency: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
      }
      createGain() {
        return {
          gain: {
            setValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
        };
      }
      close = vi.fn(async () => {});
    }

    Object.defineProperty(window, "AudioContext", {
      configurable: true,
      value: MockAudioContext,
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    if (originalAudioContext) {
      Object.defineProperty(window, "AudioContext", originalAudioContext);
    } else {
      delete (window as unknown as Record<string, unknown>).AudioContext;
    }
  });

  it("opens and closes popover via Escape/outside click, switches modes while idle, and tracks Demo sessions", async () => {
    render(<PomodoroWidget />);

    const pill = screen.getByRole("button", { name: /Đồng hồ Pomodoro/i });
    expect(pill.textContent).toContain("25:00");

    fireEvent.click(pill);
    const dialog = screen.getByRole("dialog", { name: /Pomodoro/i });
    expect(dialog).toBeTruthy();

    // Switch to short break & back to focus
    fireEvent.click(within(dialog).getByRole("tab", { name: /Nghỉ ngắn/i }));
    expect(pill.textContent).toContain("05:00");
    fireEvent.click(within(dialog).getByRole("tab", { name: /Tập trung/i }));
    expect(pill.textContent).toContain("25:00");

    // Escape closes popover
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    // Reopen & outside mousedown closes popover
    fireEvent.click(pill);
    expect(screen.getByRole("dialog", { name: /Pomodoro/i })).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is drift-resistant and persists/chimes EXACTLY ONCE even when multiple ticks fire past expiry", async () => {
    authState.isDemoMode = false;
    authState.uid = "user-pom-1";

    render(<PomodoroWidget />);

    // Verify zero composite index: where("dayKey", "==", "2026-12-10") and NO orderBy
    expect(firestoreMocks.whereCalls).toEqual([
      ["dayKey", "==", "2026-12-10"],
    ]);
    expect(firestoreMocks.orderByCalls).toHaveLength(0);

    await act(async () => {
      firestoreMocks.snapshotNext?.({ docs: [] });
    });

    const pill = screen.getByRole("button", { name: /Đồng hồ Pomodoro/i });
    fireEvent.click(pill);
    const dialog = screen.getByRole("dialog", { name: /Pomodoro/i });

    fireEvent.click(within(dialog).getByRole("button", { name: "TOEIC" }));
    fireEvent.change(within(dialog).getByLabelText("Nhãn phiên tập trung"), {
      target: { value: "Ôn Part 5" },
    });

    fireEvent.click(within(dialog).getByRole("button", { name: "Bắt đầu" }));

    // Simulate 10 seconds passing while tab was throttled (1 jump -> 24:50)
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(pill.textContent).toContain("24:50");

    // Advance well past the remaining 24m50s (multiple interval ticks past expiry)
    await act(async () => {
      vi.advanceTimersByTime(24 * 60 * 1000 + 50_000 + 5_000);
    });
    await act(async () => {
      vi.advanceTimersByTime(3_000);
    });

    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(1);
    expect(chimePlayCount).toBe(1);

    const [docRef, payload] = firestoreMocks.setDoc.mock.calls[0] as unknown as [
      { path: string; id: string },
      Record<string, unknown>,
    ];
    expect(docRef.path).toMatch(/^users\/user-pom-1\/pomodoroSessions\//);
    expect(Object.keys(payload).sort()).toEqual([
      "category",
      "completedAt",
      "dayKey",
      "durationMinutes",
      "id",
      "label",
    ]);
    expect(payload.id).toBe(docRef.id);
    expect(payload.category).toBe("toeic");
    expect(payload.label).toBe("Ôn Part 5");
    expect(payload.durationMinutes).toBe(25);
    expect(payload.dayKey).toBe("2026-12-10");

    // Completion banner suggests Nghỉ ngắn and switches ready countdown to 05:00
    const statusBanner = screen.getByRole("status");
    expect(statusBanner.textContent).toMatch(/Nghỉ ngắn/i);
    expect(pill.textContent).toContain("05:00");

    // Dismissing banner hides it cleanly
    fireEvent.click(
      within(statusBanner).getByRole("button", {
        name: /Đóng thông báo hoàn thành/i,
      })
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("suggests Nghỉ dài after the 4th focus session today and sorts today's sessions newest-first in JS", async () => {
    authState.isDemoMode = false;
    authState.uid = "user-pom-4";

    render(<PomodoroWidget />);

    // Deliver 3 existing sessions out of order -> JS sort should put newest first
    await act(async () => {
      firestoreMocks.snapshotNext?.({
        docs: [
          {
            id: "s-1",
            data: () => ({
              id: "s-1",
              category: "work",
              label: "Phiên sáng 1",
              durationMinutes: 25,
              completedAt: new Date(2026, 11, 10, 8, 30, 0).getTime(),
              dayKey: "2026-12-10",
            }),
          },
          {
            id: "s-3",
            data: () => ({
              id: "s-3",
              category: "toeic",
              label: "Phiên sáng 3",
              durationMinutes: 25,
              completedAt: new Date(2026, 11, 10, 9, 45, 0).getTime(),
              dayKey: "2026-12-10",
            }),
          },
          {
            id: "s-2",
            data: () => ({
              id: "s-2",
              category: "work",
              label: "Phiên sáng 2",
              durationMinutes: 25,
              completedAt: new Date(2026, 11, 10, 9, 10, 0).getTime(),
              dayKey: "2026-12-10",
            }),
          },
        ],
      });
    });

    const pill = screen.getByRole("button", { name: /Đồng hồ Pomodoro/i });
    fireEvent.click(pill);
    const dialog = screen.getByRole("dialog", { name: /Pomodoro/i });

    expect(within(dialog).getByText(/3 phiên · 75 phút hôm nay/i)).toBeTruthy();
    const listItems = within(dialog).getAllByRole("listitem");
    expect(listItems[0].textContent).toContain("Phiên sáng 3");
    expect(listItems[1].textContent).toContain("Phiên sáng 2");
    expect(listItems[2].textContent).toContain("Phiên sáng 1");

    // Run 4th focus session to completion
    fireEvent.click(within(dialog).getByRole("button", { name: "Bắt đầu" }));
    await act(async () => {
      vi.advanceTimersByTime(25 * 60 * 1000 + 1_000);
    });

    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(1);
    const banner = screen.getByRole("status");
    expect(banner.textContent).toMatch(/Nghỉ dài/i);
    expect(pill.textContent).toContain("15:00");

    // Completing a break session does NOT create a pomodoroSession document
    fireEvent.click(within(dialog).getByRole("button", { name: "Bắt đầu" }));
    await act(async () => {
      vi.advanceTimersByTime(15 * 60 * 1000 + 1_000);
    });
    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(1);
  });

  it("supports toggleSignal prop and imperative handle, and saves locally in Demo Mode", async () => {
    const ref = React.createRef<PomodoroWidgetHandle>();
    const { rerender } = render(<PomodoroWidget ref={ref} toggleSignal={0} />);
    const pill = screen.getByRole("button", { name: /Đồng hồ Pomodoro/i });

    // Start via toggleSignal increment
    rerender(<PomodoroWidget ref={ref} toggleSignal={1} />);
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(pill.textContent).toContain("24:58");

    // Pause via toggleSignal increment
    rerender(<PomodoroWidget ref={ref} toggleSignal={2} />);
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(pill.textContent).toContain("24:58");

    // Resume via imperative ref and finish in Demo Mode
    act(() => {
      ref.current?.toggleRunning();
    });
    await act(async () => {
      vi.advanceTimersByTime(24 * 60 * 1000 + 59_000);
    });
    expect(firestoreMocks.setDoc).not.toHaveBeenCalled();

    act(() => {
      ref.current?.openPopover();
    });
    const dialog = screen.getByRole("dialog", { name: /Pomodoro/i });
    expect(within(dialog).getByText(/1 phiên · 25 phút hôm nay/i)).toBeTruthy();
  });

  it("handles midnight day-rollover cleanly and updates dayKey query", async () => {
    authState.isDemoMode = false;
    authState.uid = "user-midnight";
    vi.setSystemTime(new Date(2026, 11, 10, 23, 59, 30));

    render(<PomodoroWidget />);
    expect(firestoreMocks.whereCalls[0]).toEqual([
      "dayKey",
      "==",
      "2026-12-10",
    ]);

    await act(async () => {
      firestoreMocks.snapshotNext?.({
        docs: [
          {
            id: "old-1",
            data: () => ({
              id: "old-1",
              category: "work",
              label: "Muộn",
              durationMinutes: 25,
              completedAt: new Date(2026, 11, 10, 23, 40, 0).getTime(),
              dayKey: "2026-12-10",
            }),
          },
        ],
      });
    });

    // Cross midnight -> 2026-12-11
    await act(async () => {
      vi.advanceTimersByTime(65_000);
    });

    expect(firestoreMocks.whereCalls).toContainEqual([
      "dayKey",
      "==",
      "2026-12-11",
    ]);
    await act(async () => {
      firestoreMocks.snapshotNext?.({ docs: [] });
    });

    fireEvent.click(screen.getByRole("button", { name: /Đồng hồ Pomodoro/i }));
    const dialog = screen.getByRole("dialog", { name: /Pomodoro/i });
    expect(within(dialog).getByText(/0 phiên · 0 phút hôm nay/i)).toBeTruthy();
  });

  it("uses viewport-safe fixed mobile positioning for popover & completion banner and resets prevToggleSignalRef on <= 0", async () => {
    const { rerender } = render(<PomodoroWidget toggleSignal={1} />);
    const pill = screen.getByRole("button", { name: /Đồng hồ Pomodoro/i });

    // Open popover and verify responsive mobile classes
    fireEvent.click(pill);
    const dialog = screen.getByRole("dialog", { name: /Pomodoro/i });
    expect(dialog.className).toContain("fixed");
    expect(dialog.className).toContain("left-4");
    expect(dialog.className).toContain("right-4");
    expect(dialog.className).toContain("sm:absolute");
    expect(dialog.className).toContain("sm:w-80");

    // Start, finish focus session, close popover -> closed banner also uses fixed mobile positioning
    fireEvent.click(within(dialog).getByRole("button", { name: "Bắt đầu" }));
    await act(async () => {
      vi.advanceTimersByTime(25 * 60 * 1000 + 1_000);
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Đóng đồng hồ Pomodoro" })
    );
    const closedBannerWrapper = screen.getByRole("status").parentElement;
    expect(closedBannerWrapper?.className).toContain("fixed");
    expect(closedBannerWrapper?.className).toContain("left-4");
    expect(closedBannerWrapper?.className).toContain("right-4");
    expect(closedBannerWrapper?.className).toContain("sm:absolute");
    expect(closedBannerWrapper?.className).toContain("sm:w-72");

    // Resetting toggleSignal to 0 and re-incrementing to 1 triggers toggleRunning again
    rerender(<PomodoroWidget toggleSignal={0} />);
    rerender(<PomodoroWidget toggleSignal={1} />);
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(pill.textContent).toContain("04:58");
  });
});
