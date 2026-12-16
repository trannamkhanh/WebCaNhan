import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/components/layout/theme-provider";
import type { AuthContextValue } from "./auth-provider";
import { LoginScreen } from "./login-screen";

const mockAuthState = vi.hoisted(() => ({
  value: {} as AuthContextValue,
}));

vi.mock("./auth-provider", () => ({
  useAuth: () => mockAuthState.value,
}));

vi.mock("@/components/ui/particle-canvas", () => ({
  ParticleCanvas: () => null,
}));

function makeBaseAuth(
  overrides: Partial<AuthContextValue> = {}
): AuthContextValue {
  return {
    status: "signed_out",
    user: null,
    profile: null,
    isOwner: false,
    errorMessage: null,
    getIdToken: vi.fn(),
    signInWithGoogle: vi.fn().mockResolvedValue(undefined),
    signInWithGoogleRedirect: vi.fn().mockResolvedValue(undefined),
    signInWithEmail: vi.fn().mockResolvedValue(undefined),
    signUpWithEmail: vi.fn().mockResolvedValue(undefined),
    sendPasswordReset: vi.fn().mockResolvedValue(undefined),
    signOutUser: vi.fn().mockResolvedValue(undefined),
    enterDemoPreview: vi.fn(),
    isDemoMode: false,
    inAppBrowserName: null,
    mobilePlatform: "desktop",
    ...overrides,
  };
}

function renderLoginScreen() {
  return render(
    <ThemeProvider>
      <LoginScreen />
    </ThemeProvider>
  );
}

describe("LoginScreen mobile sign-in & in-app browser UX", () => {
  const originalLocation = window.location;
  const originalClipboard = window.navigator.clipboard;

  function setLocationHref(href: string) {
    Object.defineProperty(window, "location", {
      configurable: true,
      value: new URL(href),
    });
  }

  function setClipboard(
    clipboardImpl: { writeText: (text: string) => Promise<void> } | undefined
  ) {
    Object.defineProperty(window.navigator, "clipboard", {
      configurable: true,
      value: clipboardImpl,
    });
  }

  beforeEach(() => {
    mockAuthState.value = makeBaseAuth();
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
    setLocationHref("https://nook.example.com/notes?tab=today");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
    Object.defineProperty(window.navigator, "clipboard", {
      configurable: true,
      value: originalClipboard,
    });
  });

  it("renders Zalo in-app browser warning card, copies URL and reverts label after 2s", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard({ writeText });

    mockAuthState.value = makeBaseAuth({
      inAppBrowserName: "Zalo",
      mobilePlatform: "ios",
    });

    renderLoginScreen();

    expect(screen.getByText("Đang mở trong Zalo")).toBeTruthy();
    expect(
      screen.getByText(
        /Ứng dụng này không hỗ trợ đăng nhập Google trực tiếp\. Hãy sao chép đường dẫn và mở bằng Safari hoặc Chrome\./i
      )
    ).toBeTruthy();

    // iOS must not render Android intent link
    expect(
      screen.queryByRole("link", { name: /Mở bằng trình duyệt ngoài/i })
    ).toBeNull();

    const copyBtn = screen.getByRole("button", { name: /Sao chép đường dẫn/i });
    await act(async () => {
      fireEvent.click(copyBtn);
      await Promise.resolve();
    });

    expect(writeText).toHaveBeenCalledWith(
      "https://nook.example.com/notes?tab=today"
    );
    expect(
      screen.getByRole("button", { name: /Đã sao chép đường dẫn/i })
    ).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(
      screen.getByRole("button", { name: /Sao chép đường dẫn/i })
    ).toBeTruthy();
  });

  it("falls back gracefully without throwing when navigator.clipboard is unavailable or rejects", async () => {
    setClipboard(undefined);
    mockAuthState.value = makeBaseAuth({
      inAppBrowserName: "Zalo",
      mobilePlatform: "ios",
    });

    const { unmount } = renderLoginScreen();

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Sao chép đường dẫn/i })
      );
      await Promise.resolve();
    });

    const fallbackInput = screen.getByDisplayValue(
      "https://nook.example.com/notes?tab=today"
    ) as HTMLInputElement;
    expect(fallbackInput).toBeTruthy();
    expect(fallbackInput.readOnly).toBe(true);
    expect(
      screen.queryByRole("button", { name: /Đã sao chép đường dẫn/i })
    ).toBeNull();

    unmount();

    // Clipboard present but rejects (common inside restricted WebViews)
    setClipboard({
      writeText: vi.fn().mockRejectedValue(new Error("Permission denied")),
    });
    renderLoginScreen();

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Sao chép đường dẫn/i })
      );
      await Promise.resolve();
    });

    expect(
      screen.getByDisplayValue("https://nook.example.com/notes?tab=today")
    ).toBeTruthy();
  });

  it("renders Android external browser link only on Android HTTPS URLs", () => {
    mockAuthState.value = makeBaseAuth({
      inAppBrowserName: "Messenger",
      mobilePlatform: "android",
    });

    const { unmount } = renderLoginScreen();

    const externalLink = screen.getByRole("link", {
      name: /Mở bằng trình duyệt ngoài/i,
    }) as HTMLAnchorElement;
    expect(externalLink.getAttribute("href")).toBe(
      "intent://nook.example.com/notes?tab=today#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end"
    );

    unmount();

    // HTTP localhost must NOT expose Android intent link
    setLocationHref("http://localhost:3000/");
    renderLoginScreen();
    expect(
      screen.queryByRole("link", { name: /Mở bằng trình duyệt ngoài/i })
    ).toBeNull();
  });

  it("wires the secondary redirect button and disables both sign-in buttons while submitting", async () => {
    let resolveRedirect!: () => void;
    const redirectMock = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveRedirect = resolve;
        })
    );
    mockAuthState.value = makeBaseAuth({
      signInWithGoogleRedirect: redirectMock,
    });

    renderLoginScreen();

    // Warning card must not show when not in-app
    expect(screen.queryByText(/Đang mở trong/i)).toBeNull();

    const googleBtn = screen.getByRole("button", {
      name: /Tiếp tục với Google/i,
    }) as HTMLButtonElement;
    const redirectBtn = screen.getByRole("button", {
      name: /Hoặc đăng nhập chuyển trang/i,
    }) as HTMLButtonElement;

    await act(async () => {
      fireEvent.click(redirectBtn);
    });

    expect(redirectMock).toHaveBeenCalledTimes(1);
    expect(googleBtn.disabled).toBe(true);
    expect(redirectBtn.disabled).toBe(true);

    await act(async () => {
      resolveRedirect();
      await Promise.resolve();
    });

    expect(googleBtn.disabled).toBe(false);
    expect(redirectBtn.disabled).toBe(false);
  });

  it("hides secondary redirect button when signInWithGoogleRedirect is not provided", () => {
    mockAuthState.value = makeBaseAuth({
      signInWithGoogleRedirect: undefined,
    });

    renderLoginScreen();

    expect(
      screen.queryByRole("button", { name: /Hoặc đăng nhập chuyển trang/i })
    ).toBeNull();
  });

  it("renders interactive Bento browser preview stage, switches tabs, toggles checklist/flashcard/Pomodoro, and wires navbar Đăng nhập", async () => {
    const signInMock = vi.fn().mockResolvedValue(undefined);
    mockAuthState.value = makeBaseAuth({
      signInWithGoogle: signInMock,
    });

    renderLoginScreen();

    // Default Today preview shows 2 remaining tasks and toggles live
    expect(screen.getByText("Còn 2 việc")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", {
        name: /Luyện 10 câu Part 5 ngữ pháp từ loại/i,
      })
    );
    expect(screen.getByText("Còn 1 việc")).toBeTruthy();

    // Switch preview tab to Đồ án cá nhân
    fireEvent.click(screen.getByRole("tab", { name: /Đồ án cá nhân/i }));
    expect(screen.getByText("Tên & hạn tự đặt")).toBeTruthy();
    expect(
      screen.getByText(/Tự đặt tên đồ án & hạn hoàn thành/i)
    ).toBeTruthy();

    // Redundant middle capability bar must not be rendered
    expect(screen.queryByRole("button", { name: /Ghi chú & Lịch/i })).toBeNull();

    // Switch preview tab to TOEIC and flip sample flashcard
    fireEvent.click(screen.getByRole("tab", { name: /TOEIC/i }));
    expect(screen.getByText("comply with (v)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Lật thẻ mẫu/i }));
    expect(screen.getByText("tuân thủ quy định, tiêu chuẩn")).toBeTruthy();

    // Switch preview tab to Tiện ích and toggle sample Pomodoro
    fireEvent.click(screen.getByRole("tab", { name: /Tiện ích/i }));
    expect(screen.getByText("25:00")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Chạy thử 25:00/i }));
    expect(screen.getByText("24:59")).toBeTruthy();

    // Navbar quick Đăng nhập button triggers Google sign-in
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Đăng nhập$/i }));
      await Promise.resolve();
    });
    expect(signInMock).toHaveBeenCalledTimes(1);
  });

  it("keeps compact status cards for loading, unconfigured, and denied states without landing stage", () => {
    const demoMock = vi.fn();
    mockAuthState.value = makeBaseAuth({
      status: "unconfigured",
      enterDemoPreview: demoMock,
    });

    const { unmount } = renderLoginScreen();
    expect(
      screen.queryByRole("region", { name: /Xem trước không gian làm việc/i })
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Xem thử giao diện/i }));
    expect(demoMock).toHaveBeenCalledTimes(1);
    unmount();

    const signOutMock = vi.fn().mockResolvedValue(undefined);
    mockAuthState.value = makeBaseAuth({
      status: "denied",
      user: {
        uid: "u1",
        email: "guest@gmail.com",
        displayName: "Guest",
        photoURL: null,
      },
      signOutUser: signOutMock,
    });
    renderLoginScreen();
    expect(screen.getByText("guest@gmail.com")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Đăng xuất/i }));
    expect(signOutMock).toHaveBeenCalledTimes(1);
  });

  it("opens the Bento Email Auth modal in signin and signup modes from hero and navbar buttons", () => {
    renderLoginScreen();

    fireEvent.click(
      screen.getByRole("button", { name: /Dùng Email & Mật khẩu/i })
    );
    expect(
      screen.getByRole("dialog", { name: /Đăng nhập bằng Email/i })
    ).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^Đăng ký$/i }));
    expect(
      screen.getByRole("dialog", { name: /Tạo tài khoản nook\./i })
    ).toBeTruthy();
  });
});
