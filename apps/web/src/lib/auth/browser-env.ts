/**
 * Mobile platform classification used to tailor Google sign-in flows and browser hints.
 */
export type MobilePlatform = "ios" | "android" | "desktop";

/**
 * Detection result indicating whether the page is running inside an embedded in-app browser.
 */
export interface InAppBrowserInfo {
  isInApp: boolean;
  appName: string | null;
}

const IN_APP_BROWSER_MATCHERS: ReadonlyArray<{
  pattern: RegExp;
  appName: string;
}> = [
  { pattern: /ZaloTheme|Zalo/i, appName: "Zalo" },
  // Match WeChat (MicroMessenger) before Messenger, and Messenger before Facebook (FBAN/FBAV).
  { pattern: /MicroMessenger/i, appName: "WeChat" },
  { pattern: /\bMessenger|\bOrca/i, appName: "Messenger" },
  { pattern: /FBAN|FBAV|FB_IAB|FBIOS/i, appName: "Facebook" },
  { pattern: /Instagram/i, appName: "Instagram" },
  { pattern: /TikTok|BytedanceWebview|musical_ly/i, appName: "TikTok" },
  { pattern: /Line\//i, appName: "Line" },
  { pattern: /Telegram/i, appName: "Telegram" },
  { pattern: /;\s*wv\)/i, appName: "ứng dụng khác" },
];

const REDIRECT_FALLBACK_ERROR_CODES = new Set<string>([
  "auth/popup-blocked",
  "auth/operation-not-supported-in-this-environment",
  "auth/web-storage-unsupported",
]);

const AUTH_ERROR_MESSAGES_VI: Record<string, string> = {
  "auth/network-request-failed":
    "Không thể kết nối mạng để đăng nhập. Vui lòng kiểm tra Wi-Fi hoặc dữ liệu di động rồi thử lại.",
  "auth/unauthorized-domain":
    "Tên miền hiện tại chưa được cấp phép đăng nhập. Vui lòng liên hệ chủ không gian để kiểm tra cài đặt.",
  "auth/too-many-requests":
    "Bạn đã thử quá nhiều lần liên tiếp. Vui lòng đợi ít phút rồi thử lại.",
  "auth/user-disabled":
    "Tài khoản này hiện đang bị tạm khóa hoặc vô hiệu hóa.",
  "auth/popup-blocked":
    "Trình duyệt đang chặn cửa sổ đăng nhập. Vui lòng cho phép mở cửa sổ mới hoặc dùng nút chuyển trang bên dưới.",
  "auth/web-storage-unsupported":
    "Trình duyệt đang tắt bộ nhớ tạm hoặc cookie cần thiết để đăng nhập. Hãy tắt chế độ ẩn danh hoặc mở bằng Safari/Chrome thường.",
  "auth/operation-not-supported-in-this-environment":
    "Trình duyệt hiện tại không hỗ trợ kiểu đăng nhập này. Hãy thử đăng nhập chuyển trang hoặc mở bằng Safari/Chrome.",
  "auth/invalid-credential":
    "Email hoặc mật khẩu chưa chính xác. Vui lòng kiểm tra lại.",
  "auth/wrong-password":
    "Email hoặc mật khẩu chưa chính xác. Vui lòng kiểm tra lại.",
  "auth/user-not-found":
    "Email hoặc mật khẩu chưa chính xác. Vui lòng kiểm tra lại.",
  "auth/email-already-in-use":
    "Địa chỉ email này đã được đăng ký. Hãy chuyển sang tab Đăng nhập hoặc tiếp tục bằng Google.",
  "auth/weak-password":
    "Mật khẩu quá ngắn. Vui lòng nhập ít nhất 6 ký tự.",
  "auth/invalid-email":
    "Địa chỉ email chưa đúng định dạng. Vui lòng kiểm tra lại.",
  "auth/missing-password":
    "Vui lòng nhập mật khẩu để tiếp tục.",
  "auth/operation-not-allowed":
    "Phương thức đăng nhập bằng Email và mật khẩu chưa được kích hoạt trên máy chủ.",
};

const DEFAULT_AUTH_ERROR_MESSAGE_VI =
  "Không thể hoàn tất đăng nhập lúc này. Vui lòng thử lại.";

/**
 * Detects embedded in-app browsers (Zalo, Messenger, Facebook, etc.) from a User-Agent string.
 */
export function detectInAppBrowser(userAgent: string): InAppBrowserInfo {
  if (!userAgent) {
    return { isInApp: false, appName: null };
  }

  for (const matcher of IN_APP_BROWSER_MATCHERS) {
    if (matcher.pattern.test(userAgent)) {
      return { isInApp: true, appName: matcher.appName };
    }
  }

  return { isInApp: false, appName: null };
}

/**
 * Classifies the client platform as iOS, Android, or desktop from User-Agent and touch capability.
 */
export function detectMobilePlatform(
  userAgent: string,
  maxTouchPoints = 0
): MobilePlatform {
  if (!userAgent) {
    return "desktop";
  }

  if (
    /iPhone|iPad|iPod/i.test(userAgent) ||
    (/Macintosh/i.test(userAgent) && maxTouchPoints > 1)
  ) {
    return "ios";
  }

  if (/Android/i.test(userAgent)) {
    return "android";
  }

  return "desktop";
}

/**
 * Returns true when running inside an installed standalone PWA window.
 */
export function isStandalonePwa(win?: Window): boolean {
  if (!win) {
    return false;
  }

  const matchesStandalone =
    win.matchMedia?.("(display-mode: standalone)")?.matches === true;
  const iosStandalone =
    (win.navigator as { standalone?: boolean } | undefined)?.standalone === true;

  return matchesStandalone || iosStandalone;
}

/**
 * Builds an Android Intent URL to reopen an HTTPS page in the device's default external browser.
 */
export function buildAndroidExternalBrowserUrl(currentUrl: string): string | null {
  if (!currentUrl) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(currentUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" || !parsed.host) {
    return null;
  }

  if (/#Intent;/i.test(parsed.pathname) || /#Intent;/i.test(parsed.search)) {
    return null;
  }

  const safeHash = /#?Intent;/i.test(parsed.hash) ? "" : parsed.hash;

  return `intent://${parsed.host}${parsed.pathname}${parsed.search}${safeHash}#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end`;
}

/**
 * Returns true when a popup sign-in error should immediately fall back to redirect sign-in.
 */
export function shouldFallbackToRedirect(errorCode: string): boolean {
  return REDIRECT_FALLBACK_ERROR_CODES.has(errorCode);
}

/**
 * Maps an authentication error code to user-friendly Vietnamese copy without technical jargon.
 */
export function mapAuthErrorMessageVi(errorCode: string): string {
  return AUTH_ERROR_MESSAGES_VI[errorCode] ?? DEFAULT_AUTH_ERROR_MESSAGE_VI;
}
