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
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { doc, getDoc, onSnapshot, setDoc } from "firebase/firestore";
import { checkSelfAllowed } from "@/lib/firebase/allowlist-client";
import {
  getFirebaseAuth,
  getFirestoreDb,
  isFirebaseConfigured,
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

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  profile: UserProfile | null;
  isOwner: boolean;
  errorMessage: string | null;
  getIdToken: () => Promise<string>;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  enterDemoPreview: () => void;
  isDemoMode: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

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
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDemoMode, setIsDemoMode] = useState(false);

  const profileUnsubRef = useRef<(() => void) | null>(null);
  const authRunIdRef = useRef(0);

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
    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      const runId = ++authRunIdRef.current;
      cleanupProfileListener();

      if (!firebaseUser) {
        if (runId !== authRunIdRef.current) return;
        setUser(null);
        setProfile(null);
        setIsOwner(false);
        setStatus("signed_out");
        return;
      }

      setStatus("loading");
      setErrorMessage(null);

      const emailLower = (firebaseUser.email ?? "").trim().toLowerCase();
      const authUser = toAuthUser(firebaseUser, emailLower);

      if (!emailLower || !firebaseUser.emailVerified) {
        if (runId !== authRunIdRef.current) return;
        setUser(authUser);
        setProfile(null);
        setIsOwner(false);
        setErrorMessage(
          "Tài khoản Google này chưa xác minh địa chỉ email."
        );
        setStatus("denied");
        return;
      }

      try {
        const access = await checkSelfAllowed(emailLower, ownerEmail);
        if (runId !== authRunIdRef.current) return;

        if (!access.allowed) {
          setUser(authUser);
          setProfile(null);
          setIsOwner(false);
          setErrorMessage(null);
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
        setIsOwner(access.isOwner);
        setErrorMessage(null);
        setStatus("ready");
      } catch {
        if (runId !== authRunIdRef.current) return;
        setUser(authUser);
        setProfile(null);
        setIsOwner(false);
        setErrorMessage(
          "Không thể kiểm tra quyền truy cập lúc này. Vui lòng thử lại."
        );
        setStatus("signed_out");
      }
    });

    return () => {
      authRunIdRef.current += 1;
      cleanupProfileListener();
      unsubAuth();
    };
  }, [cleanupProfileListener, isDemoMode]);

  const signInWithGoogle = useCallback(async () => {
    if (!isFirebaseConfigured()) {
      setStatus("unconfigured");
      return;
    }

    setErrorMessage(null);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });

    try {
      await signInWithPopup(getFirebaseAuth(), provider);
    } catch (err) {
      const code =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code?: unknown }).code)
          : "";
      if (
        code === "auth/popup-closed-by-user" ||
        code === "auth/cancelled-popup-request"
      ) {
        return;
      }
      if (code === "auth/popup-blocked") {
        setErrorMessage(
          "Trình duyệt đang chặn cửa sổ đăng nhập. Vui lòng cho phép popup và thử lại."
        );
        return;
      }
      setErrorMessage("Không thể đăng nhập bằng Google. Vui lòng thử lại.");
    }
  }, []);

  const signOutUser = useCallback(async () => {
    cleanupProfileListener();
    setErrorMessage(null);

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
      errorMessage,
      getIdToken,
      signInWithGoogle,
      signOutUser,
      enterDemoPreview,
      isDemoMode,
    }),
    [
      status,
      user,
      profile,
      isOwner,
      errorMessage,
      getIdToken,
      signInWithGoogle,
      signOutUser,
      enterDemoPreview,
      isDemoMode,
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
