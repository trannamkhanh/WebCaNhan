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
import { ThemeProvider } from "@/components/layout/theme-provider";
import HomePage from "./page";

vi.mock("@/components/auth/auth-provider", () => {
  const mockAuthValue = {
    status: "ready",
    user: {
      uid: "demo-user",
      email: "demo@nook.local",
      displayName: "Demo",
      photoURL: null,
    },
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
    },
    isOwner: false,
    errorMessage: null,
    getIdToken: vi.fn(),
    signInWithGoogle: vi.fn(),
    signOutUser: vi.fn(),
    enterDemoPreview: vi.fn(),
    isDemoMode: true,
  };
  return {
    useAuth: () => mockAuthValue,
    useOptionalAuth: () => mockAuthValue,
  };
});

describe("HomePage + AppShell + Pomodoro + CommandPalette wiring", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 10, 10, 0, 0));
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    document.documentElement.removeAttribute("data-theme");
    window.localStorage.clear();
  });

  it(
    "keeps header Pomodoro running across tab switches and wires Ctrl+K deep-links",
    () => {
    render(
      <ThemeProvider>
        <HomePage />
      </ThemeProvider>
    );

    // Header exposes Tìm nhanh and Pomodoro pill
    const searchBtn = screen.getByRole("button", { name: "Tìm kiếm nhanh" });
    const pomodoroPill = screen.getByRole("button", {
      name: /Đồng hồ Pomodoro/i,
    });
    expect(searchBtn).toBeTruthy();
    expect(pomodoroPill.textContent).toContain("25:00");

    // Start Pomodoro via Ctrl+K quick action
    fireEvent.click(searchBtn);
    const palette = screen.getByRole("dialog", { name: "Tìm kiếm nhanh" });
    const input = within(palette).getByRole("combobox");
    fireEvent.change(input, { target: { value: "pomodoro" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.queryByRole("dialog", { name: "Tìm kiếm nhanh" })).toBeNull();

    act(() => {
      vi.advanceTimersByTime(3_000);
    });
    expect(pomodoroPill.textContent).toContain("24:57");

    // Switch tab to Webcam and back -> Pomodoro continues counting without reset!
    fireEvent.click(screen.getByRole("button", { name: "Webcam" }));
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(pomodoroPill.textContent).toContain("24:55");

    // Deep-link via Ctrl+K to a non-first TOEIC vocab word ("receipt" in tier 450)
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input2 = within(
      screen.getByRole("dialog", { name: "Tìm kiếm nhanh" })
    ).getByRole("combobox");
    fireEvent.change(input2, { target: { value: "receipt" } });
    fireEvent.click(screen.getByRole("option", { name: /receipt/i }));

    expect(
      screen.getByRole("tab", { name: "450" }).getAttribute("aria-selected")
    ).toBe("true");
    expect(
      screen.getByRole("button", { name: "Lật thẻ từ vựng receipt" })
    ).toBeTruthy();

    // Deep-link via Ctrl+K to a demo note ("Kế hoạch ôn tập TOEIC")
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input3 = within(
      screen.getByRole("dialog", { name: "Tìm kiếm nhanh" })
    ).getByRole("combobox");
    fireEvent.change(input3, { target: { value: "ke hoach on tap" } });
    fireEvent.click(
      screen.getByRole("option", { name: /Kế hoạch ôn tập TOEIC/i })
    );
    expect(
      (screen.getByLabelText("Tiêu đề ghi chú") as HTMLInputElement).value
    ).toBe("Kế hoạch ôn tập TOEIC");

    // Quick action: Thêm sự kiện lịch opens event creation dialog in NotesCalendarView
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const inputEv = within(
      screen.getByRole("dialog", { name: "Tìm kiếm nhanh" })
    ).getByRole("combobox");
    fireEvent.change(inputEv, { target: { value: "them su kien" } });
    fireEvent.click(
      screen.getByRole("option", { name: /Thêm sự kiện lịch/i })
    );
    const eventDialog = screen.getByRole("dialog", { name: /Thêm sự kiện mới/i });
    expect(eventDialog).toBeTruthy();
    fireEvent.click(
      within(eventDialog).getByRole("button", { name: "Đóng hộp thoại sự kiện" })
    );

    // Quick action: Tạo ghi chú mới creates an empty note
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const inputNewNote = within(
      screen.getByRole("dialog", { name: "Tìm kiếm nhanh" })
    ).getByRole("combobox");
    fireEvent.change(inputNewNote, { target: { value: "tao ghi chu" } });
    fireEvent.click(
      screen.getByRole("option", { name: /Tạo ghi chú mới/i })
    );
    expect(
      (screen.getByLabelText("Tiêu đề ghi chú") as HTMLInputElement).value
    ).toBe("");

    // Toggle theme via Ctrl+K quick action
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input4 = within(
      screen.getByRole("dialog", { name: "Tìm kiếm nhanh" })
    ).getByRole("combobox");
    fireEvent.change(input4, { target: { value: "giao dien" } });
    fireEvent.click(
      screen.getByRole("option", { name: /Chuyển giao diện Sáng \/ Tối/i })
    );
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(pomodoroPill.textContent).toContain("24:55");
  }, 15_000);

  it("flows missed Listening drill questions in Demo Mode into EvalView Sổ lỗi sai across tab navigation", async () => {
    render(
      <ThemeProvider>
        <HomePage />
      </ThemeProvider>
    );

    // Navigate to Luyện nghe
    fireEvent.click(screen.getByRole("button", { name: /^Luyện nghe$/i }));

    // Complete drill-1 with Q1 intentionally wrong and Q2-Q3 right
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

    // Navigate to Đánh giá năng lực and open Sổ lỗi sai sub-tab
    fireEvent.click(
      screen.getByRole("button", { name: /^Đánh giá năng lực$/i })
    );
    fireEvent.click(screen.getByRole("tab", { name: /Sổ lỗi sai/i }));

    // Missed drill-1 question must appear in Sổ lỗi sai
    expect(
      screen.getByText(/Part 2 — Hỏi đáp nhanh: Lịch họp & Lễ tân/i)
    ).toBeTruthy();
    expect(
      screen.getByText(
        /Câu hỏi 1: Chọn câu phản hồi tự nhiên và chính xác nhất cho câu vừa nghe\./i
      )
    ).toBeTruthy();
  });

  it("navigates to Dự án via Ctrl+K, shows Kanban board & open-task badge, switches sub-tabs, and deep-links to tasks/resources in Demo Mode", () => {
    render(
      <ThemeProvider>
        <HomePage />
      </ThemeProvider>
    );

    // Switch to Dự án via Ctrl+K
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const palette = screen.getByRole("dialog", { name: "Tìm kiếm nhanh" });
    const input = within(palette).getByRole("combobox");
    fireEvent.change(input, { target: { value: "du an" } });
    fireEvent.click(
      within(palette).getByRole("option", { name: /^Đồ án cá nhân/i })
    );

    // ProjectsView renders Kanban board + AppShell sidebar badge shows 4 open tasks
    expect(screen.getByTestId("kanban-col-idea")).toBeTruthy();
    expect(screen.getByTestId("kanban-col-in_progress")).toBeTruthy();
    const desktopNav = screen.getByRole("navigation", {
      name: "Điều hướng chính",
    });
    expect(
      within(desktopNav).getByRole("button", { name: /Đồ án cá nhân/i })
        .textContent
    ).toContain("4");

    // Switch to Tài liệu & Trích dẫn and GitHub sub-tabs
    fireEvent.click(
      screen.getByRole("tab", { name: /Tài liệu & Trích dẫn/i })
    );
    expect(
      screen.getByText(/Optimizing Spaced Repetition Intervals/i)
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /GitHub/i }));
    expect(screen.getAllByText(/trannamkhanh\/WebCaNhan/i).length).toBeGreaterThan(
      0
    );

    // Deep-link via Ctrl+K directly to a demo project task
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const inputTask = within(
      screen.getByRole("dialog", { name: "Tìm kiếm nhanh" })
    ).getByRole("combobox");
    fireEvent.change(inputTask, { target: { value: "Chốt đề tài" } });
    fireEvent.click(
      screen.getByRole("option", { name: /Chốt đề tài & phạm vi đồ án/i })
    );
    expect(screen.getByTestId("kanban-task-demo-task-1").className).toContain(
      "ring-2"
    );

    // Deep-link via Ctrl+K directly to a demo project resource
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const inputRes = within(
      screen.getByRole("dialog", { name: "Tìm kiếm nhanh" })
    ).getByRole("combobox");
    fireEvent.change(inputRes, { target: { value: "Tailwind CSS Design Tokens" } });
    fireEvent.click(
      screen.getByRole("option", { name: /Tailwind CSS Design Tokens/i })
    );
    expect(screen.getByTestId("resource-card-demo-res-4").className).toContain(
      "ring-2"
    );
  });

  it("opens creation dialogs immediately on fresh-mounted ProjectsView when triggered from Ghi chú & Lịch via Ctrl+K quick actions", () => {
    render(
      <ThemeProvider>
        <HomePage />
      </ThemeProvider>
    );

    // Trigger "Thêm việc đồ án mới" directly from Ghi chú & Lịch (ProjectsView not yet mounted)
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const palette1 = screen.getByRole("dialog", { name: "Tìm kiếm nhanh" });
    const input1 = within(palette1).getByRole("combobox");
    fireEvent.change(input1, { target: { value: "them viec do an" } });
    fireEvent.click(
      within(palette1).getByRole("option", { name: /Thêm việc đồ án mới/i })
    );
    expect(screen.getByRole("dialog", { name: /Thêm việc mới/i })).toBeTruthy();

    // Reset to a fresh HomePage on Ghi chú & Lịch and trigger "Lưu tài liệu tham khảo"
    cleanup();
    render(
      <ThemeProvider>
        <HomePage />
      </ThemeProvider>
    );
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const palette2 = screen.getByRole("dialog", { name: "Tìm kiếm nhanh" });
    const input2 = within(palette2).getByRole("combobox");
    fireEvent.change(input2, { target: { value: "luu tai lieu tham khao" } });
    fireEvent.click(
      within(palette2).getByRole("option", { name: /Lưu tài liệu tham khảo/i })
    );
    expect(
      screen.getByRole("dialog", { name: /Lưu tài liệu mới/i })
    ).toBeTruthy();
  });

  it("lands on Bento Hôm nay dashboard by default, supports interactive checklist/flashcard, and jumps into Ghi chú & Dự án", () => {
    render(
      <ThemeProvider>
        <HomePage />
      </ThemeProvider>
    );

    // Lands on Bento Hôm nay dashboard
    expect(screen.getByRole("heading", { name: "Hôm nay" })).toBeTruthy();
    expect(screen.getByText("Còn 2 việc")).toBeTruthy();

    // Interactive checklist toggle updates remaining count right on HomePage
    fireEvent.click(
      screen.getByRole("checkbox", { name: /Chốt đề cương chi tiết đồ án/i })
    );
    expect(screen.getByText("Còn 1 việc")).toBeTruthy();

    // Interactive TOEIC flashcard flip
    fireEvent.click(screen.getByRole("button", { name: "Lật thẻ" }));
    expect(
      screen.getByRole("button", { name: "Xem mặt trước" })
    ).toBeTruthy();

    // Jump from Bento Hôm nay into Dự án Kanban
    fireEvent.click(screen.getByRole("button", { name: "Xem Kanban" }));
    expect(screen.getByTestId("kanban-col-idea")).toBeTruthy();

    // Navigate back to Hôm nay via desktop sidebar and jump into Ghi chú & Lịch
    const desktopNav = screen.getByRole("navigation", {
      name: "Điều hướng chính",
    });
    fireEvent.click(within(desktopNav).getByRole("button", { name: "Hôm nay" }));
    expect(screen.getByRole("heading", { name: "Hôm nay" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Mở Ghi chú" }));
    expect(
      (screen.getByLabelText("Tiêu đề ghi chú") as HTMLInputElement).value
    ).toBe("Lịch làm việc hôm nay");
  });
});
