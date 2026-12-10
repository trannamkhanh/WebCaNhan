import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";

interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

/**
 * Selects same-origin `runtimeHostname` as Firebase `authDomain` only when it
 * is explicitly whitelisted in `sameOriginHostsCsv` (e.g. `nook-desk.vercel.app`),
 * keeping `configuredAuthDomain` on localhost, previews, and unlisted aliases.
 */
export function resolveFirebaseAuthDomain(
  configuredAuthDomain: string,
  sameOriginHostsCsv: string,
  runtimeHostname?: string
): string {
  const fallback = configuredAuthDomain.trim();
  const currentHost = (runtimeHostname ?? "").trim().toLowerCase().replace(/\.$/, "");
  if (!currentHost || !sameOriginHostsCsv.trim()) {
    return fallback;
  }

  const allowedHosts = sameOriginHostsCsv
    .split(",")
    .map((entry) => entry.trim().toLowerCase().replace(/\.$/, ""))
    .filter(Boolean);

  if (allowedHosts.includes(currentHost)) {
    return currentHost;
  }

  return fallback;
}

function readFirebaseClientConfig(): FirebaseClientConfig {
  const configuredAuthDomain =
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() ?? "";
  const sameOriginHostsCsv =
    process.env.NEXT_PUBLIC_SAME_ORIGIN_AUTH_HOSTS?.trim() ?? "";
  const runtimeHostname =
    typeof window !== "undefined" ? window.location?.hostname : undefined;

  return {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim() ?? "",
    authDomain: resolveFirebaseAuthDomain(
      configuredAuthDomain,
      sameOriginHostsCsv,
      runtimeHostname
    ),
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() ?? "",
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.trim() ?? "",
  };
}

/**
 * Returns true in the browser when Firebase Auth is initialized on the same
 * origin as the current page (first-party `/__/auth/*` reverse proxy active).
 */
export function isSameOriginAuthActive(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const currentHost = (window.location?.hostname ?? "")
    .trim()
    .toLowerCase()
    .replace(/\.$/, "");
  if (!currentHost) {
    return false;
  }
  return (
    readFirebaseClientConfig().authDomain.trim().toLowerCase() === currentHost
  );
}

function hasCompleteClientConfig(config: FirebaseClientConfig): boolean {
  return Boolean(
    config.apiKey && config.authDomain && config.projectId && config.appId
  );
}

/**
 * Returns true when all public Firebase Web SDK environment variables are set.
 */
export function isFirebaseConfigured(): boolean {
  return hasCompleteClientConfig(readFirebaseClientConfig());
}

function getFirebaseApp(): FirebaseApp {
  if (getApps().length > 0) {
    return getApp();
  }
  const config = readFirebaseClientConfig();
  if (!hasCompleteClientConfig(config)) {
    throw new Error(
      "Firebase client configuration is missing. Check NEXT_PUBLIC_FIREBASE_* environment variables."
    );
  }
  return initializeApp(config);
}

/**
 * Returns the singleton Firebase Auth instance for browser client components.
 */
export function getFirebaseAuth(): Auth {
  return getAuth(getFirebaseApp());
}

/**
 * Returns the singleton Firestore instance for browser client components.
 */
export function getFirestoreDb(): Firestore {
  return getFirestore(getFirebaseApp());
}
