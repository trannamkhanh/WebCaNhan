import {
  cert,
  getApps,
  initializeApp,
  type App,
  type ServiceAccount,
} from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import type { AllowlistEntry } from "@/types/domain";

export type AuthErrorStatus = 401 | 403 | 500;

/**
 * Structured authentication or authorization failure mapped to an HTTP status.
 */
export class AuthError extends Error {
  readonly status: AuthErrorStatus;
  readonly code: string;

  constructor(message: string, status: AuthErrorStatus, code: string) {
    super(message);
    this.name = "AuthError";
    this.status = status;
    this.code = code;
  }
}

export interface DecodedIdTokenLike {
  uid: string;
  email?: string;
  email_verified?: boolean;
}

export interface VerifyRequestDeps {
  ownerEmail: string;
  verifyIdToken: (idToken: string) => Promise<DecodedIdTokenLike>;
  checkAllowlistDoc: (emailLower: string) => Promise<boolean>;
}

export interface VerifiedUserIdentity {
  uid: string;
  email: string;
  isOwner: boolean;
}

/**
 * Normalizes an email address for case-insensitive allowlist lookups.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Evaluates whether a normalized email matches the owner bootstrap email or an enabled allowlist doc.
 */
export async function isEmailAllowed(
  email: string,
  ownerEmail: string,
  checkAllowlistDoc: (emailLower: string) => Promise<boolean>
): Promise<{ allowed: boolean; isOwner: boolean }> {
  const emailLower = normalizeEmail(email);
  if (!emailLower) {
    return { allowed: false, isOwner: false };
  }

  const ownerLower = normalizeEmail(ownerEmail);
  if (ownerLower && emailLower === ownerLower) {
    return { allowed: true, isOwner: true };
  }

  const inAllowlist = await checkAllowlistDoc(emailLower);
  return { allowed: Boolean(inAllowlist), isOwner: false };
}

/**
 * Parses a Firebase Service Account JSON string provided either raw or base64-encoded.
 */
export function parseServiceAccountJson(raw: string): ServiceAccount {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new AuthError(
      "Server Firebase Admin credentials are not configured.",
      500,
      "SERVER_CONFIG_ERROR"
    );
  }

  let jsonText = trimmed;
  if (!trimmed.startsWith("{")) {
    jsonText = Buffer.from(trimmed, "base64").toString("utf8").trim();
    if (!jsonText.startsWith("{")) {
      throw new AuthError(
        "FIREBASE_SERVICE_ACCOUNT_JSON is neither valid JSON nor base64 JSON.",
        500,
        "SERVER_CONFIG_ERROR"
      );
    }
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(jsonText) as Record<string, unknown>;
  } catch {
    throw new AuthError(
      "FIREBASE_SERVICE_ACCOUNT_JSON could not be parsed.",
      500,
      "SERVER_CONFIG_ERROR"
    );
  }

  const projectId =
    typeof parsed.project_id === "string"
      ? parsed.project_id
      : typeof parsed.projectId === "string"
        ? parsed.projectId
        : "";
  const clientEmail =
    typeof parsed.client_email === "string"
      ? parsed.client_email
      : typeof parsed.clientEmail === "string"
        ? parsed.clientEmail
        : "";
  const rawPrivateKey =
    typeof parsed.private_key === "string"
      ? parsed.private_key
      : typeof parsed.privateKey === "string"
        ? parsed.privateKey
        : "";

  if (!projectId || !clientEmail || !rawPrivateKey) {
    throw new AuthError(
      "FIREBASE_SERVICE_ACCOUNT_JSON is missing required service account fields.",
      500,
      "SERVER_CONFIG_ERROR"
    );
  }

  return {
    projectId,
    clientEmail,
    privateKey: rawPrivateKey.replace(/\\n/g, "\n"),
  };
}

/**
 * Returns the lazily initialized singleton Firebase Admin App.
 */
export function getAdminApp(): App {
  const existing = getApps();
  if (existing.length > 0) {
    return existing[0];
  }
  const serviceAccount = parseServiceAccountJson(
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON ?? ""
  );
  try {
    return initializeApp({
      credential: cert(serviceAccount),
    });
  } catch {
    throw new AuthError(
      "Cấu hình chứng chỉ máy chủ không hợp lệ.",
      500,
      "SERVER_CONFIG_ERROR"
    );
  }
}

/**
 * Returns the Firebase Admin Firestore instance.
 */
export function getAdminFirestore(): Firestore {
  return getFirestore(getAdminApp());
}

/**
 * Returns the Firebase Admin Auth instance.
 */
export function getAdminAuth(): Auth {
  return getAuth(getAdminApp());
}

/**
 * Extracts the Bearer token from an incoming Request Authorization header.
 */
export function extractBearerToken(req: Pick<Request, "headers">): string {
  const authHeader = req.headers.get("authorization");
  if (!authHeader) {
    throw new AuthError(
      "Missing Authorization header.",
      401,
      "UNAUTHORIZED"
    );
  }
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim() ?? "";
  if (!token) {
    throw new AuthError(
      "Invalid Authorization Bearer token.",
      401,
      "UNAUTHORIZED"
    );
  }
  return token;
}

/**
 * Verifies a request's Firebase ID token, email verification status, and allowlist membership.
 */
export async function verifyRequestWithDeps(
  req: Pick<Request, "headers">,
  deps: VerifyRequestDeps
): Promise<VerifiedUserIdentity> {
  const token = extractBearerToken(req);

  let decoded: DecodedIdTokenLike;
  try {
    decoded = await deps.verifyIdToken(token);
  } catch (err) {
    if (err instanceof AuthError) {
      throw err;
    }
    throw new AuthError(
      "Invalid or expired Firebase ID token.",
      401,
      "INVALID_TOKEN"
    );
  }

  if (!decoded.uid) {
    throw new AuthError(
      "Authentication token is missing a subject uid.",
      401,
      "INVALID_TOKEN"
    );
  }

  const emailLower =
    typeof decoded.email === "string" ? normalizeEmail(decoded.email) : "";
  if (!emailLower) {
    throw new AuthError(
      "Authentication token is missing an email address.",
      403,
      "EMAIL_NOT_VERIFIED"
    );
  }

  const ownerLower = normalizeEmail(deps.ownerEmail);
  if (ownerLower && emailLower === ownerLower && decoded.email_verified !== true) {
    throw new AuthError(
      "A verified email address is required for owner access.",
      403,
      "EMAIL_NOT_VERIFIED"
    );
  }

  const { allowed, isOwner } = await isEmailAllowed(
    emailLower,
    deps.ownerEmail,
    deps.checkAllowlistDoc
  );
  if (!allowed) {
    throw new AuthError(
      "Tài khoản này hiện đang bị tạm khóa quyền truy cập không gian làm việc.",
      403,
      "FORBIDDEN"
    );
  }

  return {
    uid: decoded.uid,
    email: emailLower,
    isOwner: isOwner && decoded.email_verified === true,
  };
}

/**
 * Verifies an API Request against Firebase Admin Auth.
 * Open self-signup: any signed-in account is allowed unless explicitly disabled
 * (`enabled === false`) in Firestore `/allowlist/{emailLower}`.
 */
export async function verifyAllowedRequest(
  req: Request
): Promise<VerifiedUserIdentity> {
  const ownerEmail =
    process.env.OWNER_EMAIL?.trim() ||
    process.env.NEXT_PUBLIC_OWNER_EMAIL?.trim() ||
    "";

  return verifyRequestWithDeps(req, {
    ownerEmail,
    verifyIdToken: (idToken) => getAdminAuth().verifyIdToken(idToken),
    checkAllowlistDoc: async (emailLower) => {
      const snap = await getAdminFirestore()
        .collection("allowlist")
        .doc(emailLower)
        .get();
      if (!snap.exists) {
        return true;
      }
      const data = snap.data() as Partial<AllowlistEntry> | undefined;
      return data?.enabled !== false;
    },
  });
}
