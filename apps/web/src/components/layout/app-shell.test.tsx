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
import type { NavViewId } from "@/types/domain";
import { AppShell, type AppShellProps } from "./app-shell";
import { ThemeProvider } from "./theme-provider";

function renderAppShell(overrides: Partial<AppShellProps> = {}) {
  const props: AppShellProps = {
    activeView: "work-notes",
    onNavigate: vi.fn(),
    sidebarEventCount: 0,
    weatherTempLabel: null,
    vocabDueCount: 0,
    latestToeicScore: null,
    userEmail: "demo@nook.local",
    isOwner: false,
    onOpenMembers: vi.fn(),
    onSignOut: vi.fn(),
    onOpenCommandPalette: vi.fn(),
    children: <div>Nội dung chính</div>,
    ...overrides,
  };

  const utils = render(
    <ThemeProvider>
      <AppShell {...props} />
    </ThemeProvider>
  );

  return { props, ...utils };
}

describe("AppShell mobile navigation and More sheet", () => {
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
    document.documentElement.removeAttribute("data-theme");
    window.localStorage.clear();
  });

  it("renders mobile bottom navigation with 5 tabs and live badges without breaking desktop sidebar queries", () => {
    renderAppShell({
      activeView: "work-notes",
      sidebarEventCount: 3,
      latestToeicScore: 685,
      vocabDueCount: 12,
      weatherTempLabel: "29°C",
    });

    const mobileNav = screen.getByRole("navigation", {
      name: "Điều hướng nhanh trên điện thoại",
    });
    const tabs = within(mobileNav).getAllByRole("button");
    expect(tabs).toHaveLength(5);

    const todayTab = within(mobileNav).getByRole("button", { name: /Hôm nay/i });
    const notesTab = within(mobileNav).getByRole("button", { name: /Ghi chú/i });
    const evalTab = within(mobileNav).getByRole("button", { name: /Đánh giá/i });
    const vocabTab = within(mobileNav).getByRole("button", { name: /Từ vựng/i });
    const moreTab = within(mobileNav).getByRole("button", { name: /Thêm/i });

    expect(todayTab).toBeTruthy();
    expect(notesTab.getAttribute("aria-current")).toBe("page");
    expect(notesTab.textContent).toContain("3");
    expect(evalTab.textContent).toContain("685");
    expect(vocabTab.textContent).toContain("12");
    expect(moreTab.getAttribute("aria-expanded")).toBe("false");

    // Preserve page.test.tsx desktop sidebar button queries with zero duplicate matches
    const desktopNav = screen.getByRole("navigation", {
      name: "Điều hướng chính",
    });
    expect(within(desktopNav).getByText("Tổng quan")).toBeTruthy();
    expect(within(desktopNav).getByRole("button", { name: "Hôm nay" })).toBeTruthy();
    expect(within(desktopNav).getByRole("button", { name: /Ghi chú & Lịch/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Webcam" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Luyện nghe$/i })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /^Đánh giá năng lực/i })
    ).toBeTruthy();
  });

  it("calls onNavigate for each primary tab in the mobile bottom bar and logo navigates to work-today", () => {
    const { props } = renderAppShell();
    const mobileNav = screen.getByRole("navigation", {
      name: "Điều hướng nhanh trên điện thoại",
    });

    fireEvent.click(within(mobileNav).getByRole("button", { name: /Hôm nay/i }));
    fireEvent.click(within(mobileNav).getByRole("button", { name: /Ghi chú/i }));
    fireEvent.click(within(mobileNav).getByRole("button", { name: /Đánh giá/i }));
    fireEvent.click(within(mobileNav).getByRole("button", { name: /Từ vựng/i }));

    expect(props.onNavigate).toHaveBeenNthCalledWith(1, "work-today");
    expect(props.onNavigate).toHaveBeenNthCalledWith(2, "work-notes");
    expect(props.onNavigate).toHaveBeenNthCalledWith(3, "toeic-eval");
    expect(props.onNavigate).toHaveBeenNthCalledWith(4, "toeic-vocab");

    const logoButtons = screen.getAllByRole("button", { name: /nook\./i });
    fireEvent.click(logoButtons[0]);
    expect(props.onNavigate).toHaveBeenNthCalledWith(5, "work-today");
  });

  it("opens Thêm sheet with secondary utilities & account actions and closes on navigation or Escape", () => {
    const { props, rerender } = renderAppShell({
      weatherTempLabel: "27°C",
      userEmail: "member@nook.local",
      isOwner: false,
    });

    expect(
      screen.queryByRole("dialog", { name: "Tiện ích và tài khoản" })
    ).toBeNull();

    const mobileNav = screen.getByRole("navigation", {
      name: "Điều hướng nhanh trên điện thoại",
    });
    const moreBtn = within(mobileNav).getByRole("button", { name: /Thêm/i });
    fireEvent.click(moreBtn);

    const sheet = screen.getByRole("dialog", { name: "Tiện ích và tài khoản" });
    expect(sheet.getAttribute("aria-modal")).toBe("true");
    expect(moreBtn.getAttribute("aria-expanded")).toBe("true");

    const weatherBtn = within(sheet).getByRole("button", {
      name: /Thời tiết/i,
    });
    expect(weatherBtn.textContent).toContain("27°C");
    expect(within(sheet).getByRole("button", { name: "Luyện nghe" })).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: "Webcam" })).toBeTruthy();
    expect(
      within(sheet).getByRole("button", { name: "Chuyển đổi file" })
    ).toBeTruthy();
    expect(within(sheet).getByText("member@nook.local")).toBeTruthy();
    expect(
      within(sheet).queryByRole("button", { name: "Thành viên" })
    ).toBeNull();
    expect(
      within(sheet).getByRole("button", { name: "Đăng xuất" })
    ).toBeTruthy();

    // Selecting Luyện nghe from Thêm sheet navigates and closes sheet
    fireEvent.click(within(sheet).getByRole("button", { name: "Luyện nghe" }));
    expect(props.onNavigate).toHaveBeenCalledWith("toeic-listening");
    expect(
      screen.queryByRole("dialog", { name: "Tiện ích và tài khoản" })
    ).toBeNull();

    // Selecting Thời tiết navigates and closes sheet
    fireEvent.click(moreBtn);
    fireEvent.click(
      within(
        screen.getByRole("dialog", { name: "Tiện ích và tài khoản" })
      ).getByRole("button", { name: /Thời tiết/i })
    );
    expect(props.onNavigate).toHaveBeenCalledWith("work-weather");
    expect(
      screen.queryByRole("dialog", { name: "Tiện ích và tài khoản" })
    ).toBeNull();

    // Selecting Webcam and Chuyển đổi file navigates and closes sheet
    fireEvent.click(moreBtn);
    fireEvent.click(
      within(
        screen.getByRole("dialog", { name: "Tiện ích và tài khoản" })
      ).getByRole("button", { name: "Webcam" })
    );
    expect(props.onNavigate).toHaveBeenCalledWith("work-webcam");
    expect(
      screen.queryByRole("dialog", { name: "Tiện ích và tài khoản" })
    ).toBeNull();

    fireEvent.click(moreBtn);
    fireEvent.click(
      within(
        screen.getByRole("dialog", { name: "Tiện ích và tài khoản" })
      ).getByRole("button", { name: "Chuyển đổi file" })
    );
    expect(props.onNavigate).toHaveBeenCalledWith("work-converter");
    expect(
      screen.queryByRole("dialog", { name: "Tiện ích và tài khoản" })
    ).toBeNull();

    // Reopen and close via close X button and Escape (Review Focus #3)
    fireEvent.click(moreBtn);
    fireEvent.click(
      within(
        screen.getByRole("dialog", { name: "Tiện ích và tài khoản" })
      ).getByRole("button", { name: "Đóng bảng tiện ích" })
    );
    expect(
      screen.queryByRole("dialog", { name: "Tiện ích và tài khoản" })
    ).toBeNull();

    fireEvent.click(moreBtn);
    expect(
      screen.getByRole("dialog", { name: "Tiện ích và tài khoản" })
    ).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: "Tiện ích và tài khoản" })
    ).toBeNull();

    // Owner sees Thành viên inside Thêm sheet
    rerender(
      <ThemeProvider>
        <AppShell
          {...props}
          isOwner={true}
          userEmail="owner@nook.local"
          weatherTempLabel="27°C"
        />
      </ThemeProvider>
    );
    fireEvent.click(moreBtn);
    const ownerSheet = screen.getByRole("dialog", {
      name: "Tiện ích và tài khoản",
    });
    fireEvent.click(
      within(ownerSheet).getByRole("button", { name: "Thành viên" })
    );
    expect(props.onOpenMembers).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole("dialog", { name: "Tiện ích và tài khoản" })
    ).toBeNull();

    // Sign out from sheet
    fireEvent.click(moreBtn);
    fireEvent.click(
      within(
        screen.getByRole("dialog", { name: "Tiện ích và tài khoản" })
      ).getByRole("button", { name: "Đăng xuất" })
    );
    expect(props.onSignOut).toHaveBeenCalledTimes(1);
  });

  it("marks Thêm tab as active when activeView is a secondary utility view", () => {
    const secondaryViews: Array<{ id: NavViewId; label: string }> = [
      { id: "work-projects", label: "Đồ án cá nhân" },
      { id: "toeic-reading", label: "Ngữ pháp & Đọc hiểu" },
      { id: "toeic-listening", label: "Luyện nghe" },
      { id: "work-weather", label: "Thời tiết" },
      { id: "work-webcam", label: "Webcam" },
      { id: "work-converter", label: "Chuyển đổi file" },
      { id: "work-game", label: "Trò chơi" },
    ];

    for (const view of secondaryViews) {
      cleanup();
      renderAppShell({ activeView: view.id });
      const mobileNav = screen.getByRole("navigation", {
        name: "Điều hướng nhanh trên điện thoại",
      });
      const moreTab = within(mobileNav).getByRole("button", { name: /Thêm/i });
      expect(moreTab.getAttribute("aria-current")).toBe("page");
      expect(
        within(mobileNav)
          .getByRole("button", { name: /Ghi chú/i })
          .getAttribute("aria-current")
      ).toBeNull();

      const header = screen.getByRole("banner");
      expect(within(header).getByText(view.label)).toBeTruthy();
    }
  });

  it("captures beforeinstallprompt event and invokes prompt() from Thêm sheet", async () => {
    renderAppShell();

    const preventDefault = vi.fn();
    const prompt = vi.fn().mockResolvedValue(undefined);
    const installEvent = new Event("beforeinstallprompt", { cancelable: true });
    Object.defineProperty(installEvent, "preventDefault", {
      value: preventDefault,
    });
    Object.defineProperty(installEvent, "prompt", { value: prompt });
    Object.defineProperty(installEvent, "userChoice", {
      value: Promise.resolve({ outcome: "accepted", platform: "web" }),
    });

    act(() => {
      window.dispatchEvent(installEvent);
    });
    expect(preventDefault).toHaveBeenCalledTimes(1);

    const mobileNav = screen.getByRole("navigation", {
      name: "Điều hướng nhanh trên điện thoại",
    });
    fireEvent.click(within(mobileNav).getByRole("button", { name: /Thêm/i }));

    const sheet = screen.getByRole("dialog", { name: "Tiện ích và tài khoản" });
    const installBtn = within(sheet).getByRole("button", {
      name: /Cài lên màn hình chính/i,
    });

    await act(async () => {
      fireEvent.click(installBtn);
    });

    expect(prompt).toHaveBeenCalledTimes(1);
    expect(
      within(sheet).queryByRole("button", {
        name: /Cài lên màn hình chính/i,
      })
    ).toBeNull();

    // Also clears install CTA when appinstalled fires externally
    const installEvent2 = new Event("beforeinstallprompt", {
      cancelable: true,
    });
    Object.defineProperty(installEvent2, "preventDefault", { value: vi.fn() });
    Object.defineProperty(installEvent2, "prompt", {
      value: vi.fn().mockResolvedValue(undefined),
    });
    Object.defineProperty(installEvent2, "userChoice", {
      value: Promise.resolve({ outcome: "dismissed", platform: "web" }),
    });
    act(() => {
      window.dispatchEvent(installEvent2);
    });
    expect(
      within(sheet).getByRole("button", { name: /Cài lên màn hình chính/i })
    ).toBeTruthy();

    act(() => {
      window.dispatchEvent(new Event("appinstalled"));
    });
    expect(
      within(sheet).queryByRole("button", {
        name: /Cài lên màn hình chính/i,
      })
    ).toBeNull();
  });

  it("clears the single-use install CTA when user dismisses prompt or prompt() throws", async () => {
    renderAppShell();

    const mobileNav = screen.getByRole("navigation", {
      name: "Điều hướng nhanh trên điện thoại",
    });
    fireEvent.click(within(mobileNav).getByRole("button", { name: /Thêm/i }));

    const sheet = screen.getByRole("dialog", { name: "Tiện ích và tài khoản" });

    // 1. User dismisses prompt -> spent single-use event is still cleared
    const dismissPrompt = vi.fn().mockResolvedValue(undefined);
    const dismissedEvent = new Event("beforeinstallprompt", {
      cancelable: true,
    });
    Object.defineProperty(dismissedEvent, "preventDefault", { value: vi.fn() });
    Object.defineProperty(dismissedEvent, "prompt", { value: dismissPrompt });
    Object.defineProperty(dismissedEvent, "userChoice", {
      value: Promise.resolve({ outcome: "dismissed", platform: "web" }),
    });

    act(() => {
      window.dispatchEvent(dismissedEvent);
    });

    const installBtn = within(sheet).getByRole("button", {
      name: /Cài lên màn hình chính/i,
    });
    await act(async () => {
      fireEvent.click(installBtn);
    });

    expect(dismissPrompt).toHaveBeenCalledTimes(1);
    expect(
      within(sheet).queryByRole("button", {
        name: /Cài lên màn hình chính/i,
      })
    ).toBeNull();

    // 2. prompt() throws -> spent event is also cleared cleanly
    const throwingPrompt = vi
      .fn()
      .mockRejectedValue(new Error("Prompt rejected"));
    const errorEvent = new Event("beforeinstallprompt", { cancelable: true });
    Object.defineProperty(errorEvent, "preventDefault", { value: vi.fn() });
    Object.defineProperty(errorEvent, "prompt", { value: throwingPrompt });
    Object.defineProperty(errorEvent, "userChoice", {
      value: Promise.resolve({ outcome: "dismissed", platform: "web" }),
    });

    act(() => {
      window.dispatchEvent(errorEvent);
    });

    await act(async () => {
      fireEvent.click(
        within(sheet).getByRole("button", { name: /Cài lên màn hình chính/i })
      );
    });

    expect(throwingPrompt).toHaveBeenCalledTimes(1);
    expect(
      within(sheet).queryByRole("button", {
        name: /Cài lên màn hình chính/i,
      })
    ).toBeNull();
  });

  it("renders Dự án in desktop sidebar and first inside Thêm sheet with live open-task badge while keeping mobile bottom bar at 5 tabs", () => {
    const { props } = renderAppShell({
      activeView: "work-notes",
      projectOpenTaskCount: 4,
    });

    // Mobile bottom bar strictly 5 tabs
    const mobileNav = screen.getByRole("navigation", {
      name: "Điều hướng nhanh trên điện thoại",
    });
    expect(within(mobileNav).getAllByRole("button")).toHaveLength(5);

    // Desktop sidebar renders Dự án with badge 4 right after Ghi chú & Lịch
    const desktopNav = screen.getByRole("navigation", {
      name: "Điều hướng chính",
    });
    const desktopButtons = within(desktopNav)
      .getAllByRole("button")
      .map((btn) => btn.textContent ?? "");
    const notesIdx = desktopButtons.findIndex((t) => t.includes("Ghi chú & Lịch"));
    const projectsIdx = desktopButtons.findIndex((t) =>
      t.includes("Đồ án cá nhân")
    );
    expect(notesIdx).toBeGreaterThanOrEqual(0);
    expect(projectsIdx).toBe(notesIdx + 1);

    const desktopProjectBtn = within(desktopNav).getByRole("button", {
      name: /Đồ án cá nhân/i,
    });
    expect(desktopProjectBtn.textContent).toContain("4");

    // Mobile "Thêm" sheet renders Đồ án cá nhân FIRST under Tiện ích khác with live badge 4
    fireEvent.click(within(mobileNav).getByRole("button", { name: /Thêm/i }));
    const sheet = screen.getByRole("dialog", { name: "Tiện ích và tài khoản" });
    const secondaryHeading = within(sheet).getByText("Tiện ích khác");
    const secondaryContainer = secondaryHeading.parentElement!;
    const secondaryButtons = within(secondaryContainer).getAllByRole("button");
    expect(secondaryButtons[0].textContent).toContain("Đồ án cá nhân");
    expect(secondaryButtons[0].textContent).toContain("4");

    fireEvent.click(secondaryButtons[0]);
    expect(props.onNavigate).toHaveBeenCalledWith("work-projects");
    expect(
      screen.queryByRole("dialog", { name: "Tiện ích và tài khoản" })
    ).toBeNull();
  });
});
