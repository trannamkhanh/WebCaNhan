import React, { createRef } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthContextValue } from "@/components/auth/auth-provider";
import type {
  TeleprompterDisplayMode,
  TeleprompterFontSize,
} from "@/lib/webcam/teleprompter";
import {
  TeleprompterPanel,
  type TeleprompterPanelProps,
} from "./teleprompter-panel";

const mockAuthState = vi.hoisted(() => ({
  value: null as AuthContextValue | null,
}));

const firestoreMocks = vi.hoisted(() => ({
  isConfigured: true,
  collection: vi.fn((_db: unknown, ...segments: string[]) => ({
    path: segments.join("/"),
  })),
  orderBy: vi.fn((field: string, dir: string) => ({ field, dir })),
  limit: vi.fn((count: number) => ({ count })),
  query: vi.fn((...args: unknown[]) => ({ args })),
  getDocs: vi.fn(),
}));

vi.mock("@/components/auth/auth-provider", () => ({
  useOptionalAuth: () => mockAuthState.value,
}));

vi.mock("@/lib/firebase/client", () => ({
  isFirebaseConfigured: () => firestoreMocks.isConfigured,
  getFirestoreDb: () => ({ __mockDb: true }),
}));

vi.mock("firebase/firestore", () => ({
  collection: (db: unknown, ...segments: string[]) =>
    firestoreMocks.collection(db, ...segments),
  orderBy: (field: string, dir: string) => firestoreMocks.orderBy(field, dir),
  limit: (count: number) => firestoreMocks.limit(count),
  query: (...args: unknown[]) => firestoreMocks.query(...args),
  getDocs: (...args: unknown[]) => firestoreMocks.getDocs(...args),
}));

function buildDefaultProps(
  overrides: Partial<TeleprompterPanelProps> = {}
): TeleprompterPanelProps {
  return {
    script: "Kính chào hội đồng bảo vệ đồ án tốt nghiệp.",
    onScriptChange: vi.fn(),
    isScrolling: false,
    onToggleScrolling: vi.fn(),
    onResetScroll: vi.fn(),
    speed: 36,
    onSpeedChange: vi.fn(),
    fontSize: "md" as TeleprompterFontSize,
    onFontSizeChange: vi.fn(),
    mirrorText: false,
    onToggleMirrorText: vi.fn(),
    displayMode: "panel" as TeleprompterDisplayMode,
    onDisplayModeChange: vi.fn(),
    panelScrollRef: createRef<HTMLDivElement | null>(),
    onClose: vi.fn(),
    ...overrides,
  };
}

describe("TeleprompterPanel", () => {
  beforeEach(() => {
    mockAuthState.value = null;
    firestoreMocks.isConfigured = true;
    firestoreMocks.collection.mockClear();
    firestoreMocks.orderBy.mockClear();
    firestoreMocks.limit.mockClear();
    firestoreMocks.query.mockClear();
    firestoreMocks.getDocs.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders presentation timer presets (3p..15p), counts down into warning and finished states, and cleans up interval on unmount", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 10, 9, 0, 0));
    const clearIntervalSpy = vi.spyOn(window, "clearInterval");

    const { unmount } = render(<TeleprompterPanel {...buildDefaultProps()} />);

    for (const preset of ["3p", "5p", "7p", "10p", "15p"]) {
      expect(screen.getByRole("button", { name: preset })).toBeTruthy();
    }

    const clock = screen.getByTestId("presentation-timer-clock");
    expect(clock.textContent).toContain("05:00");
    expect(clock.getAttribute("data-urgency")).toBe("normal");

    fireEvent.click(screen.getByRole("button", { name: "3p" }));
    expect(clock.textContent).toContain("03:00");

    fireEvent.click(screen.getByRole("button", { name: /Bắt đầu/i }));

    // Advance 2m05s -> 00:55 remaining (warning < 60s)
    act(() => {
      vi.advanceTimersByTime(125_000);
    });
    expect(clock.textContent).toContain("00:55");
    expect(clock.getAttribute("data-urgency")).toBe("warning");

    // Pause and resume preserves remaining time, then finish to 00:00
    fireEvent.click(screen.getByRole("button", { name: /Tạm dừng đồng hồ/i }));
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(clock.textContent).toContain("00:55");

    fireEvent.click(screen.getByRole("button", { name: /Bắt đầu/i }));
    act(() => {
      vi.advanceTimersByTime(55_000);
    });

    expect(clock.textContent).toContain("00:00");
    expect(clock.getAttribute("data-urgency")).toBe("finished");
    expect(screen.getByText(/Hết thời gian thuyết trình/i)).toBeTruthy();

    // Reset restores selected 3p preset
    fireEvent.click(screen.getByRole("button", { name: /Đặt lại/i }));
    expect(clock.textContent).toContain("03:00");
    expect(clock.getAttribute("data-urgency")).toBe("normal");

    // Start again then unmount -> interval must be cleared with no stray timer ticks
    fireEvent.click(screen.getByRole("button", { name: /Bắt đầu/i }));
    const callsBeforeUnmount = clearIntervalSpy.mock.calls.length;
    unmount();
    expect(clearIntervalSpy.mock.calls.length).toBeGreaterThan(
      callsBeforeUnmount
    );
    expect(vi.getTimerCount()).toBe(0);
  });

  it("loads demo notes into the script selector in standalone/demo mode, calls onScriptChange, and resets scroll", () => {
    const onScriptChange = vi.fn();
    const onResetScroll = vi.fn();
    render(
      <TeleprompterPanel
        {...buildDefaultProps({ script: "", onScriptChange, onResetScroll })}
      />
    );

    const select = screen.getByLabelText(
      "Nạp kịch bản từ ghi chú"
    ) as HTMLSelectElement;
    // Placeholder + 2 demo presentation scripts
    expect(select.options.length).toBeGreaterThanOrEqual(3);

    const firstNoteOption = select.options[1];
    fireEvent.change(select, { target: { value: firstNoteOption.value } });

    expect(onScriptChange).toHaveBeenCalledTimes(1);
    expect(onScriptChange.mock.calls[0][0].trim().length).toBeGreaterThan(30);
    expect(onResetScroll).toHaveBeenCalledTimes(1);
    expect(firestoreMocks.getDocs).not.toHaveBeenCalled();
  });

  it("loads up to 40 user notes ordered by updatedAt desc when signed in, resets selectedNoteId on transition, and resets scroll on selection", async () => {
    const onScriptChange = vi.fn();
    const onResetScroll = vi.fn();
    const { rerender } = render(
      <TeleprompterPanel
        {...buildDefaultProps({ onScriptChange, onResetScroll })}
      />
    );

    const demoSelect = screen.getByLabelText(
      "Nạp kịch bản từ ghi chú"
    ) as HTMLSelectElement;
    fireEvent.change(demoSelect, { target: { value: demoSelect.options[1].value } });
    expect(demoSelect.value).toBe(demoSelect.options[1].value);
    onScriptChange.mockClear();
    onResetScroll.mockClear();

    mockAuthState.value = {
      status: "ready",
      user: {
        uid: "uid-123",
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

    firestoreMocks.getDocs.mockResolvedValueOnce({
      docs: [
        {
          id: "note-capstone",
          data: () => ({
            title: "Bài nói Slide mở đầu",
            content: "Xin chào thầy cô, hôm nay em trình bày đồ án tốt nghiệp.",
          }),
        },
      ],
    });

    rerender(
      <TeleprompterPanel
        {...buildDefaultProps({ onScriptChange, onResetScroll })}
      />
    );

    await waitFor(() => {
      expect(firestoreMocks.getDocs).toHaveBeenCalledTimes(1);
    });
    expect(firestoreMocks.collection).toHaveBeenCalledWith(
      expect.anything(),
      "users",
      "uid-123",
      "notes"
    );
    expect(firestoreMocks.orderBy).toHaveBeenCalledWith("updatedAt", "desc");
    expect(firestoreMocks.limit).toHaveBeenCalledWith(40);

    const select = screen.getByLabelText(
      "Nạp kịch bản từ ghi chú"
    ) as HTMLSelectElement;
    expect(select.value).toBe("");
    await waitFor(() => {
      expect(
        Array.from(select.options).some((o) => o.value === "note-capstone")
      ).toBe(true);
    });

    fireEvent.change(select, { target: { value: "note-capstone" } });
    expect(onScriptChange).toHaveBeenCalledWith(
      "Xin chào thầy cô, hôm nay em trình bày đồ án tốt nghiệp."
    );
    expect(onResetScroll).toHaveBeenCalledTimes(1);
  });

  it("fires scroll, mirror, font-size, speed, display-mode, and close callbacks cleanly", () => {
    const props = buildDefaultProps({ mirrorText: true });
    const { rerender } = render(<TeleprompterPanel {...props} />);

    // Mirror transform applied in panel reader box
    const panelText = screen.getByTestId("teleprompter-panel-text");
    expect(panelText.style.transform).toContain("scaleX(-1)");

    fireEvent.click(screen.getByRole("button", { name: /Chạy chữ/i }));
    expect(props.onToggleScrolling).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Về đầu/i }));
    expect(props.onResetScroll).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Lật chữ/i }));
    expect(props.onToggleMirrorText).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Lớn" }));
    expect(props.onFontSizeChange).toHaveBeenCalledWith("lg");

    fireEvent.change(screen.getByLabelText(/Tốc độ cuộn/i), {
      target: { value: "72" },
    });
    expect(props.onSpeedChange).toHaveBeenCalledWith(72);

    fireEvent.click(screen.getByRole("button", { name: /Phủ trên camera/i }));
    expect(props.onDisplayModeChange).toHaveBeenCalledWith("overlay");

    fireEvent.click(screen.getByRole("button", { name: /Đóng máy nhắc chữ/i }));
    expect(props.onClose).toHaveBeenCalledTimes(1);

    // Switching to overlay hides the panel reader box
    rerender(<TeleprompterPanel {...props} displayMode="overlay" />);
    expect(screen.queryByTestId("teleprompter-panel-text")).toBeNull();
  });
});
