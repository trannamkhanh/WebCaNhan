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
});
