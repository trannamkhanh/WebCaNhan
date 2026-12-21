import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DawnGameView } from "./dawn-game-view";

describe("DawnGameView (20 Minutes Till Dawn-style game UI)", () => {
  beforeEach(() => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 1);
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("renders weapon & duration selection menu, starts run cleanly, toggles pause/auto-fire, and has zero banned jargon", () => {
    const { container } = render(<DawnGameView />);

    expect(container.textContent).not.toMatch(
      /\b(Firestore|Firebase|API|SDK|Vercel|Render|JSON|Zod)\b/
    );

    // Choose Shotgun + 10 phút mode
    const shotgunBtn = screen.getByRole("button", { name: /Súng hoa cải/i });
    fireEvent.click(shotgunBtn);
    expect(shotgunBtn.getAttribute("aria-pressed")).toBe("true");

    const tenMinBtn = screen.getByRole("button", { name: /10 phút/i });
    fireEvent.click(tenMinBtn);
    expect(tenMinBtn.getAttribute("aria-pressed")).toBe("true");

    // Start run
    fireEvent.click(
      screen.getByRole("button", { name: /Bắt đầu sinh tồn/i })
    );

    expect(screen.getByText("10:00")).toBeTruthy();
    expect(screen.getByText("Đạn 5/5")).toBeTruthy();

    // Toggle Auto-fire
    const autoBtn = screen.getByRole("button", { name: /Tự bắn: Tắt/i });
    fireEvent.click(autoBtn);
    expect(
      screen.getByRole("button", { name: /Tự bắn: Bật/i }).getAttribute(
        "aria-pressed"
      )
    ).toBe("true");

    // Pause and resume
    fireEvent.click(screen.getByRole("button", { name: /Tạm dừng/i }));
    expect(screen.getByText("Đang tạm dừng")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: /Tiếp tục chiến đấu/i })
    );
    expect(screen.queryByText("Đang tạm dừng")).toBeNull();
  });
});
