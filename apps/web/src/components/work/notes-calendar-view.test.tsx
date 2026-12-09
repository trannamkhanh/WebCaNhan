import React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotesCalendarView } from "./notes-calendar-view";

vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({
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
  }),
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 10, 8, 55, 0)); // 10/12/2026 08:55 (triggers 09:00 10m reminder!)
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("NotesCalendarView (demo mode)", () => {
  it("renders seeded notes, skips non-time lines, fires in-tab reminder once, and prevents unlinked lines from resurrecting", () => {
    const onCountChange = vi.fn();
    render(<NotesCalendarView onTodayEventCountChange={onCountChange} />);

    // Seeded today events: 09:00, 14:30, 16:00, 17:00, 20:00 => 5 events today
    expect(onCountChange).toHaveBeenCalledWith(5);

    // Price/quantity line must not appear in extracted schedule list
    const extractedHeader = screen.getByText("Đã gắn lên lịch");
    const extractedContainer = extractedHeader.closest("div")!.parentElement!;
    expect(within(extractedContainer).queryByText(/250k/i)).toBeNull();
    expect(
      within(extractedContainer).getByText("Họp chốt tiến độ team")
    ).toBeTruthy();

    // In-tab reminder banner appears for 09:00 event (within 10m window at 08:55)
    const banner = screen.getByRole("status");
    expect(within(banner).getByText("Nhắc lịch sắp tới")).toBeTruthy();
    expect(
      within(banner).getByText("Họp chốt tiến độ team")
    ).toBeTruthy();

    // Dismiss reminder banner
    fireEvent.click(within(banner).getByRole("button", { name: "Đã hiểu" }));
    expect(screen.queryByRole("status")).toBeNull();

    // Unlink "Họp chốt tiến độ team" via "Bỏ khỏi lịch"
    const unlinkButtons = within(extractedContainer).getAllByRole("button", {
      name: /Bỏ khỏi lịch/i,
    });
    fireEvent.click(unlinkButtons[0]);

    // Today's event count drops from 5 to 4
    expect(onCountChange).toHaveBeenLastCalledWith(4);

    // Edit the note and click "Lưu & đồng bộ" — muted line must stay muted and NOT resurrect!
    const textarea = screen.getByLabelText("Nội dung ghi chú");
    fireEvent.change(textarea, {
      target: {
        value:
          "09:00 Họp chốt tiến độ team\n14h30 Nộp báo cáo tuần\nmai 8h sáng Khám răng\n18:00 Chạy bộ công viên",
      },
    });
    fireEvent.click(screen.getByRole("button", { name: /Lưu & đồng bộ/i }));

    // 4 remaining + 1 newly added (18:00) = 5 (not 6!)
    expect(onCountChange).toHaveBeenLastCalledWith(5);
    expect(
      within(extractedContainer).getByRole("button", { name: /Gắn lại/i })
    ).toBeTruthy();
  });

  it("validates standalone event modal end time and creates standalone event on selected date", () => {
    const onCountChange = vi.fn();
    render(<NotesCalendarView onTodayEventCountChange={onCountChange} />);

    fireEvent.click(screen.getByRole("button", { name: /^Sự kiện$/i }));
    const dialog = screen.getByRole("dialog");

    fireEvent.change(within(dialog).getByLabelText("Tiêu đề"), {
      target: { value: "Họp khách hàng mới" },
    });
    fireEvent.change(within(dialog).getByLabelText("Giờ bắt đầu"), {
      target: { value: "15:00" },
    });
    fireEvent.change(
      within(dialog).getByLabelText("Giờ kết thúc (tùy chọn)"),
      {
        target: { value: "14:00" },
      }
    );

    fireEvent.click(within(dialog).getByRole("button", { name: "Tạo sự kiện" }));
    expect(
      within(dialog).getByText("Giờ kết thúc phải sau hoặc bằng giờ bắt đầu.")
    ).toBeTruthy();

    fireEvent.change(
      within(dialog).getByLabelText("Giờ kết thúc (tùy chọn)"),
      {
        target: { value: "16:30" },
      }
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Tạo sự kiện" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Họp khách hàng mới")).toBeTruthy();
    expect(onCountChange).toHaveBeenLastCalledWith(6);
  });
});
