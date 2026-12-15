"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import { doc, getDoc, onSnapshot, setDoc } from "firebase/firestore";
import {
  detectInAppBrowser,
  detectMobilePlatform,
  mapAuthErrorMessageVi,
  shouldFallbackToRedirect,
  type MobilePlatform,
} from "@/lib/auth/browser-env";
import { checkSelfAllowed } from "@/lib/firebase/allowlist-client";
import {
  getFirebaseAuth,
  getFirestoreDb,
  isFirebaseConfigured,
  isSameOriginAuthActive,
} from "@/lib/firebase/client";
import type { UserProfile } from "@/types/domain";

export type AuthStatus =
  | "loading"
  | "unconfigured"
  | "signed_out"
  | "denied"
  | "ready";

export interface AuthUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
}

export const REDIRECT_PENDING_STORAGE_KEY = "nook_google_redirect_pending";
export const REDIRECT_PENDING_TTL_MS = 5 * 60 * 1000;

const SILENT_REDIRECT_RECOVERY_HINT_VI =
  "Trình duyệt không giữ được phiên sau khi chuyển trang (thường gặp khi bật chặn theo dõi hoặc chế độ ẩn danh). Hãy bấm Tiếp tục với Google và cho phép cửa sổ đăng nhập, hoặc mở bằng Safari/Chrome thường.";

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  profile: UserProfile | null;
  isOwner: boolean;
  emailVerified?: boolean;
  errorMessage: string | null;
  getIdToken: () => Promise<string>;
  signInWithGoogle: () => Promise<void>;
  signInWithGoogleRedirect?: () => Promise<void>;
  signInWithEmail?: (email: string, password: string) => Promise<void>;
  signUpWithEmail?: (
    email: string,
    password: string,
    displayName: string
  ) => Promise<void>;
  sendPasswordReset?: (email: string) => Promise<void>;
  resendVerificationEmail?: () => Promise<void>;
  refreshEmailVerification?: () => Promise<boolean>;
  signOutUser: () => Promise<void>;
  enterDemoPreview: () => void;
  isDemoMode: boolean;
  inAppBrowserName?: string | null;
  mobilePlatform?: MobilePlatform;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function getAuthErrorCode(err: unknown): string {
  return typeof err === "object" && err !== null && "code" in err
    ? String((err as { code?: unknown }).code)
    : "";
}

function writeRedirectPendingMarker(): void {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      window.sessionStorage.setItem(
        REDIRECT_PENDING_STORAGE_KEY,
        String(Date.now())
      );
    }
  } catch {
    // Ignore storage errors in restricted browsing contexts.
  }
}

function clearRedirectPendingMarker(): void {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      window.sessionStorage.removeItem(REDIRECT_PENDING_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted browsing contexts.
  }
}

function consumeFreshRedirectPendingMarker(): boolean {
  try {
    if (typeof window === "undefined" || !window.sessionStorage) {
      return false;
    }
    const raw = window.sessionStorage.getItem(REDIRECT_PENDING_STORAGE_KEY);
    if (raw === null) {
      return false;
    }
    window.sessionStorage.removeItem(REDIRECT_PENDING_STORAGE_KEY);
    const ts = Number(raw);
    if (!Number.isFinite(ts) || ts <= 0) {
      return false;
    }
    const elapsed = Date.now() - ts;
    return elapsed >= 0 && elapsed <= REDIRECT_PENDING_TTL_MS;
  } catch {
    return false;
  }
}

function sanitizeDisplayName(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim();
  return trimmed.slice(0, 120);
}

function sanitizePhotoUrl(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || trimmed.length > 2048) {
    return null;
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

function toAuthUser(firebaseUser: User, emailLower: string): AuthUser {
  return {
    uid: firebaseUser.uid,
    email: emailLower,
    displayName: sanitizeDisplayName(firebaseUser.displayName) || emailLower,
    photoURL: sanitizePhotoUrl(firebaseUser.photoURL),
  };
}

function buildInitialProfile(authUser: AuthUser): UserProfile {
  const now = Date.now();
  return {
    uid: authUser.uid,
    email: authUser.email,
    displayName: sanitizeDisplayName(authUser.displayName),
    photoURL: sanitizePhotoUrl(authUser.photoURL),
    weatherCity: null,
    weatherLat: null,
    weatherLon: null,
    toeicTargetScore: 650,
    createdAt: now,
    updatedAt: now,
  };
}

function normalizeUserProfile(
  raw: Partial<UserProfile> | undefined,
  fallback: UserProfile
): UserProfile {
  if (!raw) {
    return fallback;
  }
  return {
    uid: typeof raw.uid === "string" ? raw.uid : fallback.uid,
    email: typeof raw.email === "string" ? raw.email : fallback.email,
    displayName:
      typeof raw.displayName === "string"
        ? raw.displayName
        : fallback.displayName,
    photoURL:
      raw.photoURL === null || typeof raw.photoURL === "string"
        ? raw.photoURL
        : fallback.photoURL,
    weatherCity:
      raw.weatherCity === null || typeof raw.weatherCity === "string"
        ? raw.weatherCity
        : null,
    weatherLat: typeof raw.weatherLat === "number" ? raw.weatherLat : null,
    weatherLon: typeof raw.weatherLon === "number" ? raw.weatherLon : null,
    toeicTargetScore:
      typeof raw.toeicTargetScore === "number" ? raw.toeicTargetScore : 650,
    createdAt:
      typeof raw.createdAt === "number" ? raw.createdAt : fallback.createdAt,
    updatedAt:
      typeof raw.updatedAt === "number" ? raw.updatedAt : fallback.updatedAt,
  };
}

function createDemoUserAndProfile(): { user: AuthUser; profile: UserProfile } {
  const now = Date.now();
  const user: AuthUser = {
    uid: "demo-user",
    email: "demo@nook.local",
    displayName: "Khách dùng thử",
    photoURL: null,
  };
  const profile: UserProfile = {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: null,
    weatherCity: null,
    weatherLat: null,
    weatherLon: null,
    toeicTargetScore: 650,
    createdAt: now,
    updatedAt: now,
  };
  return { user, profile };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [emailVerified, setEmailVerified] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [inAppBrowserName, setInAppBrowserName] = useState<string | null>(null);
  const [mobilePlatform, setMobilePlatform] =
    useState<MobilePlatform>("desktop");

  const profileUnsubRef = useRef<(() => void) | null>(null);
  const authRunIdRef = useRef(0);
  const pendingDisplayNameRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof navigator === "undefined") {
      return;
    }
    const ua = navigator.userAgent ?? "";
    const touchPoints = navigator.maxTouchPoints ?? 0;
    const inAppInfo = detectInAppBrowser(ua);
    setInAppBrowserName(inAppInfo.isInApp ? inAppInfo.appName : null);
    setMobilePlatform(detectMobilePlatform(ua, touchPoints));
  }, []);

  const cleanupProfileListener = useCallback(() => {
    if (profileUnsubRef.current) {
      profileUnsubRef.current();
      profileUnsubRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (isDemoMode) {
      return;
    }

    if (!isFirebaseConfigured()) {
      cleanupProfileListener();
      setUser(null);
      setProfile(null);
      setIsOwner(false);
      setErrorMessage(null);
      setStatus("unconfigured");
      return;
    }

    const ownerEmail = (process.env.NEXT_PUBLIC_OWNER_EMAIL ?? "")
      .trim()
      .toLowerCase();

    const auth = getFirebaseAuth();
    let disposed = false;
    let authStateResolved = false;
    let redirectSettled = false;
    let currentAuthUser: User | null = null;
    let pendingRedirectError: string | null = null;
    let shouldCheckSilentRedirectHint = false;

    const finalizeSignedOutIfReady = () => {
      if (
        disposed ||
        !authStateResolved ||
        !redirectSettled ||
        currentAuthUser !== null
      ) {
        return;
      }

      if (pendingRedirectError) {
        const message = pendingRedirectError;
        pendingRedirectError = null;
        shouldCheckSilentRedirectHint = false;
        setErrorMessage(message);
      } else if (shouldCheckSilentRedirectHint) {
        shouldCheckSilentRedirectHint = false;
        if (!auth.currentUser && consumeFreshRedirectPendingMarker()) {
          setErrorMessage(SILENT_REDIRECT_RECOVERY_HINT_VI);
        }
      }

      setUser(null);
      setProfile(null);
      setIsOwner(false);
      setStatus("signed_out");
    };

    let redirectPromise: Promise<{ user?: User } | null>;
    try {
      redirectPromise = Promise.resolve(getRedirectResult(auth));
    } catch (err) {
      redirectPromise = Promise.reject(err);
    }

    redirectPromise
      .then((result) => {
        if (disposed) return;
        redirectSettled = true;
        if (result?.user) {
          clearRedirectPendingMarker();
          shouldCheckSilentRedirectHint = false;
        } else {
          shouldCheckSilentRedirectHint =
            currentAuthUser === null && !auth.currentUser;
        }
        finalizeSignedOutIfReady();
      })
      .catch((err) => {
        if (disposed) return;
        clearRedirectPendingMarker();
        redirectSettled = true;
        shouldCheckSilentRedirectHint = false;
        const code = getAuthErrorCode(err);
        if (
          currentAuthUser === null &&
          !auth.currentUser &&
          code !== "auth/popup-closed-by-user" &&
          code !== "auth/cancelled-popup-request"
        ) {
          pendingRedirectError = mapAuthErrorMessageVi(code);
        }
        finalizeSignedOutIfReady();
      });

    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      const runId = ++authRunIdRef.current;
      cleanupProfileListener();
      currentAuthUser = firebaseUser;

      if (!firebaseUser) {
        if (runId !== authRunIdRef.current || disposed) return;
        authStateResolved = true;
        if (!redirectSettled) {
          setUser(null);
          setProfile(null);
          setIsOwner(false);
          return;
        }
        finalizeSignedOutIfReady();
        return;
      }

      authStateResolved = true;
      pendingRedirectError = null;
      shouldCheckSilentRedirectHint = false;
      clearRedirectPendingMarker();

      setStatus("loading");
      setErrorMessage(null);

      const emailLower = (firebaseUser.email ?? "").trim().toLowerCase();
      const pendingName = pendingDisplayNameRef.current;
      pendingDisplayNameRef.current = null;
      const baseAuthUser = toAuthUser(firebaseUser, emailLower);
      const authUser: AuthUser =
        pendingName && (!firebaseUser.displayName || !firebaseUser.displayName.trim())
          ? { ...baseAuthUser, displayName: sanitizeDisplayName(pendingName) || baseAuthUser.displayName }
          : baseAuthUser;
      const isVerified = Boolean(firebaseUser.emailVerified);

      if (!emailLower) {
        if (runId !== authRunIdRef.current) return;
        setUser(authUser);
        setProfile(null);
        setIsOwner(false);
        setEmailVerified(false);
        setErrorMessage("Tài khoản này chưa có địa chỉ email hợp lệ.");
        setStatus("denied");
        return;
      }

      if (ownerEmail && emailLower === ownerEmail && !isVerified) {
        if (runId !== authRunIdRef.current) return;
        setUser(authUser);
        setProfile(null);
        setIsOwner(false);
        setEmailVerified(false);
        setErrorMessage(
          "Tài khoản chủ không gian cần xác minh địa chỉ email trước khi truy cập."
        );
        setStatus("denied");
        return;
      }

      try {
        const access = await checkSelfAllowed(emailLower, ownerEmail, isVerified);
        if (runId !== authRunIdRef.current) return;

        if (!access.allowed) {
          setUser(authUser);
          setProfile(null);
          setIsOwner(false);
          setEmailVerified(isVerified);
          setErrorMessage(
            "Tài khoản này hiện đang bị tạm khóa quyền truy cập không gian làm việc."
          );
          setStatus("denied");
          return;
        }

        const db = getFirestoreDb();
        const userRef = doc(db, "users", firebaseUser.uid);
        const initialProfile = buildInitialProfile(authUser);
        const existingSnap = await getDoc(userRef);
        if (runId !== authRunIdRef.current) return;

        if (!existingSnap.exists()) {
          await setDoc(userRef, initialProfile);
          if (runId !== authRunIdRef.current) return;
          setProfile(initialProfile);
        } else {
          setProfile(
            normalizeUserProfile(
              existingSnap.data() as Partial<UserProfile>,
              initialProfile
            )
          );
        }

        profileUnsubRef.current = onSnapshot(
          userRef,
          (docSnap) => {
            if (runId !== authRunIdRef.current) return;
            if (docSnap.exists()) {
              setProfile(
                normalizeUserProfile(
                  docSnap.data() as Partial<UserProfile>,
                  initialProfile
                )
              );
            }
          },
          () => {
            // Keep last known profile if live listener drops temporarily.
          }
        );

        setUser(authUser);
        setIsOwner(access.isOwner && isVerified);
        setEmailVerified(isVerified);
        setErrorMessage(null);
        setStatus("ready");
      } catch {
        if (runId !== authRunIdRef.current) return;
        setUser(null);
        setProfile(null);
        setIsOwner(false);
        setEmailVerified(true);
        setErrorMessage(
          "Không thể kiểm tra quyền truy cập lúc này. Vui lòng thử lại."
        );
        setStatus("signed_out");
      }
    });

    return () => {
      disposed = true;
      authRunIdRef.current += 1;
      cleanupProfileListener();
      unsubAuth();
    };
  }, [cleanupProfileListener, isDemoMode]);

  const signInWithGoogleRedirect = useCallback(async () => {
    if (!isFirebaseConfigured()) {
      setStatus("unconfigured");
      return;
    }

    setErrorMessage(null);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    writeRedirectPendingMarker();

    try {
      await signInWithRedirect(getFirebaseAuth(), provider);
    } catch (err) {
      clearRedirectPendingMarker();
      setErrorMessage(mapAuthErrorMessageVi(getAuthErrorCode(err)));
    }
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (!isFirebaseConfigured()) {
      setStatus("unconfigured");
      return;
    }

    const ua =
      typeof navigator !== "undefined" ? (navigator.userAgent ?? "") : "";
    const touchPoints =
      typeof navigator !== "undefined" ? (navigator.maxTouchPoints ?? 0) : 0;
    const platform = detectMobilePlatform(ua, touchPoints);

    // On mobile browsers with first-party same-origin auth active, full-page redirect
    // runs in the same tab without popup blockers, opener drops, or cross-origin ITP blocks.
    if (platform !== "desktop" && isSameOriginAuthActive()) {
      await signInWithGoogleRedirect();
      return;
    }

    setErrorMessage(null);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    const startedAt = Date.now();

    try {
      await signInWithPopup(getFirebaseAuth(), provider);
    } catch (err) {
      const code = getAuthErrorCode(err);
      if (shouldFallbackToRedirect(code)) {
        await signInWithGoogleRedirect();
        return;
      }
      if (code === "auth/cancelled-popup-request") {
        return;
      }
      if (code === "auth/popup-closed-by-user") {
        if (platform !== "desktop" && Date.now() - startedAt < 1500) {
          setErrorMessage(
            "Cửa sổ đăng nhập vừa tự đóng quá nhanh. Bạn hãy bấm thử lại hoặc dùng nút Đăng nhập chuyển trang bên dưới."
          );
        }
        return;
      }
      setErrorMessage(mapAuthErrorMessageVi(code));
    }
  }, [signInWithGoogleRedirect]);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      if (!isFirebaseConfigured()) {
        setStatus("unconfigured");
        return;
      }
      setErrorMessage(null);
      const trimmedEmail = email.trim();
      try {
        await signInWithEmailAndPassword(
          getFirebaseAuth(),
          trimmedEmail,
          password
        );
      } catch (err) {
        const message = mapAuthErrorMessageVi(getAuthErrorCode(err));
        throw new Error(message);
      }
    },
    []
  );

  const signUpWithEmail = useCallback(
    async (email: string, password: string, displayName: string) => {
      if (!isFirebaseConfigured()) {
        setStatus("unconfigured");
        return;
      }
      setErrorMessage(null);
      const trimmedEmail = email.trim();
      const cleanedName = sanitizeDisplayName(displayName);
      pendingDisplayNameRef.current = cleanedName || null;

      try {
        const cred = await createUserWithEmailAndPassword(
          getFirebaseAuth(),
          trimmedEmail,
          password
        );
        if (cleanedName) {
          try {
            await updateProfile(cred.user, { displayName: cleanedName });
          } catch {
            // Non-fatal: Firestore profile still stores pendingDisplayNameRef.
          }
        }
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // Best-effort verification email; user can resend inside the workspace.
        }
      } catch (err) {
        pendingDisplayNameRef.current = null;
        const message = mapAuthErrorMessageVi(getAuthErrorCode(err));
        throw new Error(message);
      }
    },
    []
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    if (!isFirebaseConfigured()) {
      throw new Error("Ứng dụng chưa cấu hình đăng nhập tài khoản.");
    }
    const trimmedEmail = email.trim();
    try {
      await sendPasswordResetEmail(getFirebaseAuth(), trimmedEmail);
    } catch (err) {
      const code = getAuthErrorCode(err);
      // Avoid revealing whether an email exists on user-not-found.
      if (code === "auth/user-not-found") {
        return;
      }
      throw new Error(mapAuthErrorMessageVi(code));
    }
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    if (isDemoMode || !isFirebaseConfigured()) {
      return;
    }
    const currentUser = getFirebaseAuth().currentUser;
    if (!currentUser) {
      throw new Error("Bạn chưa đăng nhập tài khoản.");
    }
    try {
      await sendEmailVerification(currentUser);
    } catch (err) {
      throw new Error(mapAuthErrorMessageVi(getAuthErrorCode(err)));
    }
  }, [isDemoMode]);

  const refreshEmailVerification = useCallback(async (): Promise<boolean> => {
    if (isDemoMode || !isFirebaseConfigured()) {
      return true;
    }
    const currentUser = getFirebaseAuth().currentUser;
    if (!currentUser) {
      return false;
    }
    await currentUser.reload();
    const verified = Boolean(currentUser.emailVerified);
    if (verified) {
      await currentUser.getIdToken(true);
    }
    setEmailVerified(verified);
    return verified;
  }, [isDemoMode]);

  const signOutUser = useCallback(async () => {
    cleanupProfileListener();
    clearRedirectPendingMarker();
    pendingDisplayNameRef.current = null;
    setErrorMessage(null);
    setEmailVerified(true);

    if (isDemoMode) {
      setIsDemoMode(false);
      setUser(null);
      setProfile(null);
      setIsOwner(false);
      setStatus("unconfigured");
      return;
    }

    if (isFirebaseConfigured()) {
      await signOut(getFirebaseAuth());
    }
  }, [cleanupProfileListener, isDemoMode]);

  const enterDemoPreview = useCallback(() => {
    cleanupProfileListener();
    const demo = createDemoUserAndProfile();
    setIsDemoMode(true);
    setUser(demo.user);
    setProfile(demo.profile);
    setIsOwner(false);
    setEmailVerified(true);
    setErrorMessage(null);
    setStatus("ready");
  }, [cleanupProfileListener]);

  const getIdToken = useCallback(async (): Promise<string> => {
    if (isDemoMode || !isFirebaseConfigured()) {
      throw new Error("Phiên xem thử không có mã xác thực tài khoản.");
    }
    const currentUser = getFirebaseAuth().currentUser;
    if (!currentUser) {
      throw new Error("Bạn chưa đăng nhập tài khoản.");
    }
    return currentUser.getIdToken();
  }, [isDemoMode]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      profile,
      isOwner,
      emailVerified,
      errorMessage,
      getIdToken,
      signInWithGoogle,
      signInWithGoogleRedirect,
      signInWithEmail,
      signUpWithEmail,
      sendPasswordReset,
      resendVerificationEmail,
      refreshEmailVerification,
      signOutUser,
      enterDemoPreview,
      isDemoMode,
      inAppBrowserName,
      mobilePlatform,
    }),
    [
      status,
      user,
      profile,
      isOwner,
      emailVerified,
      errorMessage,
      getIdToken,
      signInWithGoogle,
      signInWithGoogleRedirect,
      signInWithEmail,
      signUpWithEmail,
      sendPasswordReset,
      resendVerificationEmail,
      refreshEmailVerification,
      signOutUser,
      enterDemoPreview,
      isDemoMode,
      inAppBrowserName,
      mobilePlatform,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within AuthProvider.");
  }
  return ctx;
}

/**
 * Optional Auth hook for shared components rendered both inside AuthProvider and standalone tests.
 */
export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}
