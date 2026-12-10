import { describe, expect, it } from "vitest";
import {
  buildAndroidExternalBrowserUrl,
  detectInAppBrowser,
  detectMobilePlatform,
  isStandalonePwa,
  mapAuthErrorMessageVi,
  shouldFallbackToRedirect,
} from "./browser-env";

describe("detectInAppBrowser", () => {
  it("detects Zalo in-app browsers on iOS and Android", () => {
    expect(
      detectInAppBrowser(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21E219 Zalo/24.08.01"
      )
    ).toEqual({ isInApp: true, appName: "Zalo" });

    expect(
      detectInAppBrowser(
        "Mozilla/5.0 (Linux; Android 13; SM-A546E Build/TP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 ZaloTheme/light"
      )
    ).toEqual({ isInApp: true, appName: "Zalo" });
  });

  it("detects Messenger before Facebook even when FBAN/FBAV tokens are present", () => {
    expect(
      detectInAppBrowser(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 [FBAN/MessengerForiOS;FBAV/460.0.0;FBIOS]"
      )
    ).toEqual({ isInApp: true, appName: "Messenger" });

    expect(
      detectInAppBrowser(
        "Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 [FBAN/Orca-Android;FBAV/455.0.0]"
      )
    ).toEqual({ isInApp: true, appName: "Messenger" });
  });

  it("detects Facebook, Instagram, TikTok, Line, WeChat, Telegram, and generic Android WebView", () => {
    expect(
      detectInAppBrowser(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) [FBAN/FBIOS;FBAV/461.0.0]"
      )
    ).toEqual({ isInApp: true, appName: "Facebook" });

    expect(
      detectInAppBrowser(
        "Mozilla/5.0 (Linux; Android 14; SM-S918B; wv) [FB_IAB/FB4A;FBAV/461.0.0]"
      )
    ).toEqual({ isInApp: true, appName: "Facebook" });

    expect(
      detectInAppBrowser(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Instagram 330.0.0"
      )
    ).toEqual({ isInApp: true, appName: "Instagram" });

    expect(
      detectInAppBrowser(
        "Mozilla/5.0 (Linux; Android 13; CPH2411; wv) AppleWebKit/537.36 BytedanceWebview/d8a21c6 TikTok/34.5.1"
      )
    ).toEqual({ isInApp: true, appName: "TikTok" });

    expect(
      detectInAppBrowser(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) musical_ly_34.0.0"
      )
    ).toEqual({ isInApp: true, appName: "TikTok" });

    expect(
      detectInAppBrowser(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Safari Line/14.7.0"
      )
    ).toEqual({ isInApp: true, appName: "Line" });

    expect(
      detectInAppBrowser(
        "Mozilla/5.0 (Linux; Android 13; wv) MicroMessenger/8.0.48"
      )
    ).toEqual({ isInApp: true, appName: "WeChat" });

    expect(
      detectInAppBrowser(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Telegram/10.12"
      )
    ).toEqual({ isInApp: true, appName: "Telegram" });

    expect(
      detectInAppBrowser(
        "Mozilla/5.0 (Linux; Android 13; SM-G991B Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.0.0 Mobile Safari/537.36"
      )
    ).toEqual({ isInApp: true, appName: "ứng dụng khác" });
  });

  it("returns false/null for standard mobile and desktop browsers", () => {
    const standardUserAgents = [
      // iOS Safari
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
      // Android Chrome
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.6478.122 Mobile Safari/537.36",
      // Android Brave
      "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36 Brave/126",
      // Desktop Chrome
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      // Desktop Edge
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0",
      // Desktop Safari
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
      // Desktop Firefox
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0",
      // Empty string
      "",
    ];

    for (const ua of standardUserAgents) {
      expect(detectInAppBrowser(ua)).toEqual({ isInApp: false, appName: null });
    }
  });
});

describe("detectMobilePlatform", () => {
  it("detects iPhone, iPad, iPod, and iPadOS Macintosh with touch points as ios", () => {
    expect(
      detectMobilePlatform(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15"
      )
    ).toBe("ios");
    expect(
      detectMobilePlatform(
        "Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15"
      )
    ).toBe("ios");
    expect(
      detectMobilePlatform(
        "Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15"
      )
    ).toBe("ios");
    expect(
      detectMobilePlatform(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15",
        5
      )
    ).toBe("ios");
  });

  it("treats macOS desktop with maxTouchPoints <= 1 as desktop", () => {
    expect(
      detectMobilePlatform(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15",
        0
      )
    ).toBe("desktop");
    expect(
      detectMobilePlatform(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15",
        1
      )
    ).toBe("desktop");
  });

  it("detects Android and desktop platforms", () => {
    expect(
      detectMobilePlatform(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36"
      )
    ).toBe("android");
    expect(
      detectMobilePlatform(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
        10
      )
    ).toBe("desktop");
  });
});

describe("isStandalonePwa", () => {
  it("returns false safely when window is undefined or not standalone", () => {
    expect(isStandalonePwa(undefined)).toBe(false);
    expect(isStandalonePwa()).toBe(false);

    const normalWin = {
      matchMedia: () => ({ matches: false }),
      navigator: { standalone: false },
    } as unknown as Window;
    expect(isStandalonePwa(normalWin)).toBe(false);
  });

  it("returns true when display-mode standalone matches or iOS navigator.standalone is true", () => {
    const mediaStandaloneWin = {
      matchMedia: (q: string) => ({
        matches: q === "(display-mode: standalone)",
      }),
      navigator: {},
    } as unknown as Window;
    expect(isStandalonePwa(mediaStandaloneWin)).toBe(true);

    const iosStandaloneWin = {
      matchMedia: () => ({ matches: false }),
      navigator: { standalone: true },
    } as unknown as Window;
    expect(isStandalonePwa(iosStandaloneWin)).toBe(true);
  });
});

describe("buildAndroidExternalBrowserUrl", () => {
  it("builds an Android intent URL for valid https URLs preserving path, query, and hash", () => {
    expect(
      buildAndroidExternalBrowserUrl(
        "https://nook.example.com/workspace?tab=notes&id=1#section"
      )
    ).toBe(
      "intent://nook.example.com/workspace?tab=notes&id=1#section#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end"
    );

    expect(buildAndroidExternalBrowserUrl("https://nook.example.com:8443/")).toBe(
      "intent://nook.example.com:8443/#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end"
    );
  });

  it("strips #Intent; directive injection from URL hash fragments", () => {
    expect(
      buildAndroidExternalBrowserUrl(
        "https://nook.example.com/workspace?tab=notes#Intent;scheme=javascript;package=com.evil;end"
      )
    ).toBe(
      "intent://nook.example.com/workspace?tab=notes#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end"
    );

    expect(
      buildAndroidExternalBrowserUrl(
        "https://nook.example.com/workspace#section#intent;scheme=http;end"
      )
    ).toBe(
      "intent://nook.example.com/workspace#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end"
    );
  });

  it("rejects non-https and invalid URLs", () => {
    expect(buildAndroidExternalBrowserUrl("http://nook.example.com/")).toBeNull();
    expect(buildAndroidExternalBrowserUrl("http://localhost:3000/")).toBeNull();
    expect(buildAndroidExternalBrowserUrl("javascript:alert(1)")).toBeNull();
    expect(buildAndroidExternalBrowserUrl("data:text/html,hi")).toBeNull();
    expect(buildAndroidExternalBrowserUrl("not-a-valid-url")).toBeNull();
    expect(buildAndroidExternalBrowserUrl("")).toBeNull();
  });
});

describe("shouldFallbackToRedirect", () => {
  it("returns true for popup-blocked, operation-not-supported-in-this-environment, and web-storage-unsupported", () => {
    expect(shouldFallbackToRedirect("auth/popup-blocked")).toBe(true);
    expect(
      shouldFallbackToRedirect("auth/operation-not-supported-in-this-environment")
    ).toBe(true);
    expect(shouldFallbackToRedirect("auth/web-storage-unsupported")).toBe(true);
  });

  it("returns false for user-cancelled or network errors", () => {
    expect(shouldFallbackToRedirect("auth/popup-closed-by-user")).toBe(false);
    expect(shouldFallbackToRedirect("auth/cancelled-popup-request")).toBe(false);
    expect(shouldFallbackToRedirect("auth/network-request-failed")).toBe(false);
    expect(shouldFallbackToRedirect("auth/unauthorized-domain")).toBe(false);
    expect(shouldFallbackToRedirect("")).toBe(false);
  });
});

describe("mapAuthErrorMessageVi", () => {
  it("maps known Firebase error codes and fallback without technical jargon", () => {
    const codes = [
      "auth/network-request-failed",
      "auth/unauthorized-domain",
      "auth/too-many-requests",
      "auth/user-disabled",
      "auth/popup-blocked",
      "auth/web-storage-unsupported",
      "auth/operation-not-supported-in-this-environment",
      "auth/unknown-error-code",
      "",
    ];

    const forbiddenJargon =
      /\b(firebase|firestore|oauth|webview|itp|coop|sdk|api|vercel|render|gemini)\b/i;

    const messages = new Set<string>();
    for (const code of codes) {
      const msg = mapAuthErrorMessageVi(code);
      expect(msg.trim().length).toBeGreaterThan(10);
      expect(forbiddenJargon.test(msg)).toBe(false);
      messages.add(msg);
    }

    // Distinct mapped messages for known error codes vs default
    expect(messages.size).toBeGreaterThanOrEqual(7);
    expect(mapAuthErrorMessageVi("auth/unknown-error-code")).toBe(
      mapAuthErrorMessageVi("")
    );
  });
});
