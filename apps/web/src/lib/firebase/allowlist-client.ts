import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
} from "firebase/firestore";
import type { AllowlistEntry } from "@/types/domain";
import { getFirestoreDb } from "./client";

const EMAIL_PATTERN =
  /^[a-z0-9._%+-]+@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;

/**
 * Validates and normalizes an email address for `/allowlist/{emailLower}` document IDs.
 * Returns the trimmed lowercase email, or `null` if invalid.
 */
export function validateEmailInput(raw: string): string | null {
  const normalized = raw.trim().toLowerCase();
  if (normalized.length < 3 || normalized.length > 254) {
    return null;
  }
  if (!EMAIL_PATTERN.test(normalized)) {
    return null;
  }
  return normalized;
}

/**
 * Checks whether the currently signed-in verified email is either the configured owner
 * or has an enabled entry in `/allowlist/{emailLower}`.
 */
export async function checkSelfAllowed(
  emailLower: string,
  ownerEmail: string
): Promise<{ allowed: boolean; isOwner: boolean }> {
  const normalizedEmail = emailLower.trim().toLowerCase();
  if (!normalizedEmail) {
    return { allowed: false, isOwner: false };
  }

  const normalizedOwner = ownerEmail.trim().toLowerCase();
  if (normalizedOwner && normalizedEmail === normalizedOwner) {
    return { allowed: true, isOwner: true };
  }

  const snap = await getDoc(
    doc(getFirestoreDb(), "allowlist", normalizedEmail)
  );
  if (!snap.exists()) {
    return { allowed: false, isOwner: false };
  }

  const data = snap.data() as Partial<AllowlistEntry> | undefined;
  return {
    allowed: data?.enabled === true,
    isOwner: false,
  };
}

/**
 * Adds or re-enables a member email in `/allowlist/{emailLower}` matching firestore.rules.
 */
export async function addAllowedEmail(
  email: string,
  role: "member" | "owner" = "member"
): Promise<AllowlistEntry> {
  const emailLower = validateEmailInput(email);
  if (!emailLower) {
    throw new Error("Địa chỉ email không hợp lệ.");
  }

  const entry: AllowlistEntry = {
    email: emailLower,
    enabled: true,
    role,
    addedAt: Date.now(),
  };

  await setDoc(doc(getFirestoreDb(), "allowlist", emailLower), entry);
  return entry;
}

/**
 * Removes an email entry from `/allowlist/{emailLower}`.
 */
export async function removeAllowedEmail(email: string): Promise<void> {
  const emailLower = email.trim().toLowerCase();
  if (!emailLower) {
    throw new Error("Địa chỉ email không hợp lệ.");
  }
  await deleteDoc(doc(getFirestoreDb(), "allowlist", emailLower));
}

/**
 * Subscribes in real time to `/allowlist` entries ordered from newest to oldest.
 */
export function subscribeAllowlist(
  onData: (entries: AllowlistEntry[]) => void,
  onError?: (err: Error) => void
): () => void {
  const allowlistQuery = query(
    collection(getFirestoreDb(), "allowlist"),
    orderBy("addedAt", "desc")
  );

  return onSnapshot(
    allowlistQuery,
    (snapshot) => {
      const entries: AllowlistEntry[] = snapshot.docs.map((docSnap) => {
        const data = docSnap.data() as Partial<AllowlistEntry>;
        return {
          email:
            typeof data.email === "string"
              ? data.email.toLowerCase()
              : docSnap.id.toLowerCase(),
          enabled: data.enabled === true,
          role: data.role === "owner" ? "owner" : "member",
          addedAt: typeof data.addedAt === "number" ? data.addedAt : 0,
        };
      });
      onData(entries);
    },
    (error) => {
      onError?.(error instanceof Error ? error : new Error(String(error)));
    }
  );
}
