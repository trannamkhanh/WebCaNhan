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
import { ThemePresetButton } from "./theme-preset-button";
import { THEME_PRESETS, ThemeProvider } from "./theme-provider";

describe("ThemePresetButton", () => {
  beforeEach(() => {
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
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.removeAttribute("data-preset");
  });

  it("opens popover, switches across all 5 presets, and persists to data-preset and localStorage", () => {
    render(
      <ThemeProvider>
        <ThemePresetButton />
      </ThemeProvider>
    );

    expect(document.documentElement.getAttribute("data-preset")).toBe("bento");
    expect(
      screen.queryByRole("dialog", { name: "Chọn khung theme động" })
    ).toBeNull();

    const trigger = screen.getByRole("button", {
      name: "Chọn khung theme động",
    });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(trigger);

    const dialog = screen.getByRole("dialog", {
      name: "Chọn khung theme động",
    });
    expect(trigger.getAttribute("aria-expanded")).toBe("true");

    for (const preset of THEME_PRESETS) {
      const option = within(dialog).getByRole("button", {
        name: new RegExp(preset.label, "i"),
      });
      act(() => {
        fireEvent.click(option);
      });

      expect(document.documentElement.getAttribute("data-preset")).toBe(
        preset.id
      );
      expect(window.localStorage.getItem("nook-theme-preset")).toBe(preset.id);
      expect(option.getAttribute("aria-pressed")).toBe("true");
    }
  });

  it("updates ambient motion level (off, subtle, full) and persists to localStorage", () => {
    render(
      <ThemeProvider>
        <ThemePresetButton compact rounded="full" />
      </ThemeProvider>
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Chọn khung theme động" })
    );
    const motionGroup = screen.getByRole("group", { name: "Mức hiệu ứng nền" });

    const offBtn = within(motionGroup).getByRole("button", { name: "Tắt" });
    const subtleBtn = within(motionGroup).getByRole("button", { name: "Nhẹ" });
    const fullBtn = within(motionGroup).getByRole("button", { name: "Vừa" });

    expect(fullBtn.getAttribute("aria-pressed")).toBe("true");

    act(() => {
      fireEvent.click(offBtn);
    });
    expect(window.localStorage.getItem("nook-theme-motion")).toBe("off");
    expect(offBtn.getAttribute("aria-pressed")).toBe("true");

    act(() => {
      fireEvent.click(subtleBtn);
    });
    expect(window.localStorage.getItem("nook-theme-motion")).toBe("subtle");
    expect(subtleBtn.getAttribute("aria-pressed")).toBe("true");
  });

  it("restores saved preset and motion from localStorage on mount and closes on Escape or outside click", () => {
    window.localStorage.setItem("nook-theme-preset", "matrix");
    window.localStorage.setItem("nook-theme-motion", "subtle");

    render(
      <ThemeProvider>
        <div>
          <ThemePresetButton />
          <div data-testid="outside">Ngoài bảng</div>
        </div>
      </ThemeProvider>
    );

    expect(document.documentElement.getAttribute("data-preset")).toBe("matrix");

    const trigger = screen.getByRole("button", {
      name: "Chọn khung theme động",
    });
    fireEvent.click(trigger);

    const dialog = screen.getByRole("dialog", {
      name: "Chọn khung theme động",
    });
    expect(
      within(dialog)
        .getByRole("button", { name: /Ma Trận Kỹ Sư/i })
        .getAttribute("aria-pressed")
    ).toBe("true");
    expect(
      within(dialog)
        .getByRole("button", { name: "Nhẹ" })
        .getAttribute("aria-pressed")
    ).toBe("true");

    // Close on Escape
    fireEvent.keyDown(window, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: "Chọn khung theme động" })
    ).toBeNull();

    // Reopen and close on outside click
    fireEvent.click(trigger);
    expect(
      screen.getByRole("dialog", { name: "Chọn khung theme động" })
    ).toBeTruthy();

    fireEvent.mouseDown(screen.getByTestId("outside"));
    expect(
      screen.queryByRole("dialog", { name: "Chọn khung theme động" })
    ).toBeNull();
  });
});
