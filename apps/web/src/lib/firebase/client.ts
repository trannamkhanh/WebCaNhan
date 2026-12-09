import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";

interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

function readFirebaseClientConfig(): FirebaseClientConfig {
  return {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim() ?? "",
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() ?? "",
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() ?? "",
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.trim() ?? "",
  };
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
