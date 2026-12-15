import React from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AuthProvider,
  REDIRECT_PENDING_STORAGE_KEY,
  REDIRECT_PENDING_TTL_MS,
  useAuth,
} from "./auth-provider";

const authMocks = vi.hoisted(() => {
  return {
    isFirebaseConfigured: vi.fn(() => true),
    isSameOriginAuthActive: vi.fn(() => false),
    mockAuth: { currentUser: null as unknown },
    onAuthStateChanged: vi.fn(),
    getRedirectResult: vi.fn(),
    signInWithPopup: vi.fn(),
    signInWithRedirect: vi.fn(),
    signInWithEmailAndPassword: vi.fn(),
    createUserWithEmailAndPassword: vi.fn(),
    sendPasswordResetEmail: vi.fn(),
    sendEmailVerification: vi.fn(),
    updateProfile: vi.fn(),
    signOut: vi.fn(),
    setCustomParameters: vi.fn(),
    checkSelfAllowed: vi.fn(),
    getDoc: vi.fn(),
    setDoc: vi.fn(),
    onSnapshot: vi.fn(),
  };
});

vi.mock("firebase/auth", () => {
  class MockGoogleAuthProvider {
    setCustomParameters = authMocks.setCustomParameters;
  }
  return {
    GoogleAuthProvider: MockGoogleAuthProvider,
    onAuthStateChanged: (...args: unknown[]) =>
      authMocks.onAuthStateChanged(...args),
    getRedirectResult: (...args: unknown[]) =>
      authMocks.getRedirectResult(...args),
    signInWithPopup: (...args: unknown[]) => authMocks.signInWithPopup(...args),
    signInWithRedirect: (...args: unknown[]) =>
      authMocks.signInWithRedirect(...args),
    signInWithEmailAndPassword: (...args: unknown[]) =>
      authMocks.signInWithEmailAndPassword(...args),
    createUserWithEmailAndPassword: (...args: unknown[]) =>
      authMocks.createUserWithEmailAndPassword(...args),
    sendPasswordResetEmail: (...args: unknown[]) =>
      authMocks.sendPasswordResetEmail(...args),
    sendEmailVerification: (...args: unknown[]) =>
      authMocks.sendEmailVerification(...args),
    updateProfile: (...args: unknown[]) => authMocks.updateProfile(...args),
    signOut: (...args: unknown[]) => authMocks.signOut(...args),
  };
});

vi.mock("firebase/firestore", () => ({
  doc: vi.fn((_db: unknown, col: string, id: string) => ({ col, id })),
  getDoc: (...args: unknown[]) => authMocks.getDoc(...args),
  setDoc: (...args: unknown[]) => authMocks.setDoc(...args),
  onSnapshot: (...args: unknown[]) => authMocks.onSnapshot(...args),
}));

vi.mock("@/lib/firebase/client", () => ({
  isFirebaseConfigured: () => authMocks.isFirebaseConfigured(),
  isSameOriginAuthActive: () => authMocks.isSameOriginAuthActive(),
  getFirebaseAuth: () => authMocks.mockAuth,
  getFirestoreDb: () => ({}),
}));

vi.mock("@/lib/firebase/allowlist-client", () => ({
  checkSelfAllowed: (...args: unknown[]) => authMocks.checkSelfAllowed(...args),
}));

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function AuthConsumer() {
  const auth = useAuth();
  return (
    <div>
      <div data-testid="status">{auth.status}</div>
      <div data-testid="error">{auth.errorMessage ?? ""}</div>
      <div data-testid="email">{auth.user?.email ?? ""}</div>
      <div data-testid="inapp">{auth.inAppBrowserName ?? ""}</div>
      <div data-testid="platform">{auth.mobilePlatform ?? ""}</div>
      <button
        type="button"
        onClick={() => {
          void auth.signInWithGoogle();
        }}
      >
        popup
      </button>
      <button
        type="button"
        onClick={() => {
          void auth.signInWithGoogleRedirect?.();
        }}
      >
        redirect
      </button>
    </div>
  );
}

describe("AuthProvider mobile sign-in & redirect coordination", () => {
  const originalNavigator = window.navigator;
  let authCallback: ((user: unknown) => void | Promise<void>) | null = null;

  function setNavigatorEnv(userAgent: string, maxTouchPoints = 0) {
    Object.defineProperty(window, "navigator", {
      configurable: true,
      value: {
        ...originalNavigator,
        userAgent,
        maxTouchPoints,
      },
    });
  }

  beforeEach(() => {
    authCallback = null;
    authMocks.mockAuth.currentUser = null;
    authMocks.isFirebaseConfigured.mockReturnValue(true);
    authMocks.isSameOriginAuthActive.mockReturnValue(false);
    authMocks.onAuthStateChanged.mockImplementation(
      (_auth: unknown, cb: (user: unknown) => void | Promise<void>) => {
        authCallback = cb;
        return vi.fn();
      }
    );
    authMocks.getRedirectResult.mockResolvedValue(null);
    authMocks.signInWithPopup.mockResolvedValue(undefined);
    authMocks.signInWithRedirect.mockResolvedValue(undefined);
    authMocks.signInWithEmailAndPassword.mockResolvedValue(undefined);
    authMocks.createUserWithEmailAndPassword.mockResolvedValue({
      user: { uid: "u-new", email: "new@example.com" },
    });
    authMocks.sendPasswordResetEmail.mockResolvedValue(undefined);
    authMocks.sendEmailVerification.mockResolvedValue(undefined);
    authMocks.updateProfile.mockResolvedValue(undefined);
    authMocks.signOut.mockResolvedValue(undefined);
    authMocks.setCustomParameters.mockReset();
    authMocks.checkSelfAllowed.mockResolvedValue({
      allowed: true,
      isOwner: true,
    });
    authMocks.getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({
        uid: "u1",
        email: "owner@gmail.com",
        displayName: "Owner",
        photoURL: null,
        weatherCity: null,
        weatherLat: null,
        weatherLon: null,
        toeicTargetScore: 650,
        createdAt: 1000,
        updatedAt: 1000,
      }),
    });
    authMocks.setDoc.mockResolvedValue(undefined);
    authMocks.onSnapshot.mockReturnValue(vi.fn());

    window.sessionStorage.clear();
    setNavigatorEnv(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
      0
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
    window.sessionStorage.clear();
    Object.defineProperty(window, "navigator", {
      configurable: true,
      value: originalNavigator,
    });
  });

  it("does not transition to signed_out until both onAuthStateChanged(null) and getRedirectResult() settle", async () => {
    const redirectDeferred = createDeferred<null>();
    authMocks.getRedirectResult.mockReturnValue(redirectDeferred.promise);

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    expect(screen.getByTestId("status").textContent).toBe("loading");

    await act(async () => {
      await authCallback?.(null);
    });
    // Still loading because getRedirectResult hasn't settled yet
    expect(screen.getByTestId("status").textContent).toBe("loading");

    await act(async () => {
      redirectDeferred.resolve(null);
      await redirectDeferred.promise;
    });

    expect(screen.getByTestId("status").textContent).toBe("signed_out");
  });

  it("stays loading if getRedirectResult settles first and waits for onAuthStateChanged(null)", async () => {
    authMocks.getRedirectResult.mockResolvedValue(null);

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByTestId("status").textContent).toBe("loading");

    await act(async () => {
      await authCallback?.(null);
    });
    expect(screen.getByTestId("status").textContent).toBe("signed_out");
  });

  it("clears redirect pending key and finishes ready when firebaseUser is present", async () => {
    window.sessionStorage.setItem(
      REDIRECT_PENDING_STORAGE_KEY,
      String(Date.now())
    );
    authMocks.getRedirectResult.mockResolvedValue({ user: { uid: "u1" } });

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await authCallback?.({
        uid: "u1",
        email: "owner@gmail.com",
        emailVerified: true,
        displayName: "Owner",
        photoURL: null,
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("status").textContent).toBe("ready");
    });
    expect(screen.getByTestId("email").textContent).toBe("owner@gmail.com");
    expect(
      window.sessionStorage.getItem(REDIRECT_PENDING_STORAGE_KEY)
    ).toBeNull();
    expect(screen.getByTestId("error").textContent).toBe("");
  });

  it("maps getRedirectResult error on signed-out state and clears pending key", async () => {
    window.sessionStorage.setItem(
      REDIRECT_PENDING_STORAGE_KEY,
      String(Date.now())
    );
    authMocks.getRedirectResult.mockRejectedValue({
      code: "auth/unauthorized-domain",
    });

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await authCallback?.(null);
    });

    await waitFor(() => {
      expect(screen.getByTestId("status").textContent).toBe("signed_out");
    });
    expect(screen.getByTestId("error").textContent).toContain("Tên miền");
    expect(
      window.sessionStorage.getItem(REDIRECT_PENDING_STORAGE_KEY)
    ).toBeNull();
  });

  it("shows natural Vietnamese recovery hint when redirect settles null with fresh pending marker", async () => {
    window.sessionStorage.setItem(
      REDIRECT_PENDING_STORAGE_KEY,
      String(Date.now() - 2_000)
    );
    authMocks.getRedirectResult.mockResolvedValue(null);
    authMocks.mockAuth.currentUser = null;

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await authCallback?.(null);
    });

    await waitFor(() => {
      expect(screen.getByTestId("status").textContent).toBe("signed_out");
    });
    expect(
      window.sessionStorage.getItem(REDIRECT_PENDING_STORAGE_KEY)
    ).toBeNull();
    const errorText = screen.getByTestId("error").textContent ?? "";
    expect(errorText).toContain("chuyển trang");
    expect(errorText).not.toMatch(/firebase|oauth|itp|coop|webview|sdk/i);
  });

  it("removes stale pending marker older than REDIRECT_PENDING_TTL_MS without showing error", async () => {
    window.sessionStorage.setItem(
      REDIRECT_PENDING_STORAGE_KEY,
      String(Date.now() - REDIRECT_PENDING_TTL_MS - 1_000)
    );
    authMocks.getRedirectResult.mockResolvedValue(null);
    authMocks.mockAuth.currentUser = null;

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await authCallback?.(null);
    });

    await waitFor(() => {
      expect(screen.getByTestId("status").textContent).toBe("signed_out");
    });
    expect(
      window.sessionStorage.getItem(REDIRECT_PENDING_STORAGE_KEY)
    ).toBeNull();
    expect(screen.getByTestId("error").textContent).toBe("");
  });

  it("falls back automatically to signInWithRedirect on auth/popup-blocked", async () => {
    authMocks.signInWithPopup.mockRejectedValue({
      code: "auth/popup-blocked",
    });

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await authCallback?.(null);
    });

    await act(async () => {
      screen.getByRole("button", { name: "popup" }).click();
    });

    expect(authMocks.signInWithRedirect).toHaveBeenCalledTimes(1);
    expect(
      window.sessionStorage.getItem(REDIRECT_PENDING_STORAGE_KEY)
    ).not.toBeNull();
    expect(screen.getByTestId("error").textContent).toBe("");
  });

  it("shows fast-close hint on mobile when popup closes within 1500ms, but stays silent on desktop or slow close", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 10, 12, 0, 0));

    // Mobile fast close (< 1500ms) -> shows hint
    setNavigatorEnv(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1",
      5
    );
    authMocks.signInWithPopup.mockImplementation(async () => {
      vi.advanceTimersByTime(300);
      throw { code: "auth/popup-closed-by-user" };
    });

    const { unmount } = render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await authCallback?.(null);
    });
    expect(screen.getByTestId("platform").textContent).toBe("ios");

    await act(async () => {
      screen.getByRole("button", { name: "popup" }).click();
      await Promise.resolve();
    });
    expect(screen.getByTestId("error").textContent).toContain("tự đóng quá nhanh");

    unmount();

    // Mobile slow close (>= 1500ms) -> stays silent
    authMocks.signInWithPopup.mockImplementation(async () => {
      vi.advanceTimersByTime(2_000);
      throw { code: "auth/popup-closed-by-user" };
    });

    const { unmount: unmount2 } = render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );
    await act(async () => {
      await authCallback?.(null);
    });
    await act(async () => {
      screen.getByRole("button", { name: "popup" }).click();
      await Promise.resolve();
    });
    expect(screen.getByTestId("error").textContent).toBe("");

    unmount2();

    // Desktop fast close -> stays silent
    setNavigatorEnv(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
      0
    );
    authMocks.signInWithPopup.mockImplementation(async () => {
      vi.advanceTimersByTime(100);
      throw { code: "auth/popup-closed-by-user" };
    });

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );
    await act(async () => {
      await authCallback?.(null);
    });
    expect(screen.getByTestId("platform").textContent).toBe("desktop");
    await act(async () => {
      screen.getByRole("button", { name: "popup" }).click();
      await Promise.resolve();
    });
    expect(screen.getByTestId("error").textContent).toBe("");
  });

  it("supports direct signInWithGoogleRedirect, clears marker on error, and exposes inAppBrowserName", async () => {
    setNavigatorEnv(
      "Mozilla/5.0 (Linux; Android 13; SM-A546E; wv) AppleWebKit/537.36 Zalo/24.08.01",
      5
    );

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await authCallback?.(null);
    });

    expect(screen.getByTestId("inapp").textContent).toBe("Zalo");
    expect(screen.getByTestId("platform").textContent).toBe("android");

    await act(async () => {
      screen.getByRole("button", { name: "redirect" }).click();
    });
    expect(authMocks.setCustomParameters).toHaveBeenCalledWith({
      prompt: "select_account",
    });
    expect(authMocks.signInWithRedirect).toHaveBeenCalledTimes(1);
    expect(
      window.sessionStorage.getItem(REDIRECT_PENDING_STORAGE_KEY)
    ).not.toBeNull();

    // Error during signInWithRedirect clears marker and displays mapped Vietnamese copy
    authMocks.signInWithRedirect.mockRejectedValueOnce({
      code: "auth/network-request-failed",
    });
    await act(async () => {
      screen.getByRole("button", { name: "redirect" }).click();
    });
    expect(
      window.sessionStorage.getItem(REDIRECT_PENDING_STORAGE_KEY)
    ).toBeNull();
    expect(screen.getByTestId("error").textContent).toContain("kết nối mạng");
  });

  it("does not surface a stale redirect error on later sign-out when onAuthStateChanged(validUser) preceded a rejected getRedirectResult", async () => {
    const redirectDeferred = createDeferred<{ user?: unknown } | null>();
    authMocks.getRedirectResult.mockReturnValue(redirectDeferred.promise);

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await authCallback?.({
        uid: "u1",
        email: "owner@gmail.com",
        emailVerified: true,
        displayName: "Owner",
        photoURL: null,
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId("status").textContent).toBe("ready");
    });

    await act(async () => {
      redirectDeferred.reject({ code: "auth/unauthorized-domain" });
      await redirectDeferred.promise.catch(() => {});
    });

    expect(screen.getByTestId("status").textContent).toBe("ready");
    expect(screen.getByTestId("error").textContent).toBe("");

    await act(async () => {
      await authCallback?.(null);
    });

    await waitFor(() => {
      expect(screen.getByTestId("status").textContent).toBe("signed_out");
    });
    expect(screen.getByTestId("error").textContent).toBe("");
  });

  it("uses signInWithRedirect directly on mobile when same-origin auth is active", async () => {
    setNavigatorEnv(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
      5
    );
    authMocks.isSameOriginAuthActive.mockReturnValue(true);

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await authCallback?.(null);
    });

    await waitFor(() => {
      expect(screen.getByTestId("status").textContent).toBe("signed_out");
    });

    await act(async () => {
      screen.getByRole("button", { name: "popup" }).click();
    });

    expect(authMocks.signInWithPopup).not.toHaveBeenCalled();
    expect(authMocks.signInWithRedirect).toHaveBeenCalledTimes(1);
    expect(
      window.sessionStorage.getItem(REDIRECT_PENDING_STORAGE_KEY)
    ).not.toBeNull();
  });

  it("keeps signInWithPopup on desktop even when same-origin auth is active", async () => {
    setNavigatorEnv(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      0
    );
    authMocks.isSameOriginAuthActive.mockReturnValue(true);

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await authCallback?.(null);
    });

    await waitFor(() => {
      expect(screen.getByTestId("status").textContent).toBe("signed_out");
    });

    await act(async () => {
      screen.getByRole("button", { name: "popup" }).click();
    });

    expect(authMocks.signInWithPopup).toHaveBeenCalledTimes(1);
    expect(authMocks.signInWithRedirect).not.toHaveBeenCalled();
  });
});
