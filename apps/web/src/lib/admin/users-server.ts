import {
  AI_QUOTA_COLLECTION,
  DAILY_AI_QUOTA_LIMIT,
  getQuotaDayKey,
} from "@/lib/ai/quota";
import {
  AuthError,
  getAdminAuth,
  getAdminFirestore,
  normalizeEmail,
  verifyAllowedRequest,
  type VerifiedUserIdentity,
} from "@/lib/firebase/admin";
import type { AllowlistEntry } from "@/types/domain";

export type AuthProviderKind = "google" | "password" | "other";

export interface RegisteredAccountSummary {
  uid: string;
  email: string;
  displayName: string | null;
  emailVerified: boolean;
  providers: AuthProviderKind[];
  createdAt: number | null;
  lastSignInAt: number | null;
  isOwner: boolean;
  blocked: boolean;
  aiUsedToday: number;
  aiLimitToday: number | null;
}

export interface RawAuthUserLike {
  uid: string;
  email?: string;
  displayName?: string;
  emailVerified: boolean;
  disabled: boolean;
  providerData: Array<{ providerId?: string }>;
  metadata: {
    creationTime?: string;
    lastSignInTime?: string;
  };
}

export interface AdminUsersRouteDeps {
  verifyRequest?: (req: Request) => Promise<VerifiedUserIdentity>;
  listAuthUsers?: () => Promise<RawAuthUserLike[]>;
  listBlockedEmails?: () => Promise<Set<string>>;
  listTodayAiCounts?: (dayKey: string) => Promise<Map<string, number>>;
  ownerEmail?: string;
  now?: () => number;
}

function parseTimestamp(raw: string | undefined): number | null {
  if (!raw) return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function mapProviders(
  providerData: Array<{ providerId?: string }>
): AuthProviderKind[] {
  const seen = new Set<AuthProviderKind>();
  for (const item of providerData) {
    const id = item.providerId ?? "";
    if (id === "google.com") {
      seen.add("google");
    } else if (id === "password") {
      seen.add("password");
    } else if (id) {
      seen.add("other");
    }
  }
  return Array.from(seen);
}

function jsonNoStore(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

async function defaultListAuthUsers(): Promise<RawAuthUserLike[]> {
  const auth = getAdminAuth();
  const collected: RawAuthUserLike[] = [];
  let pageToken: string | undefined;

  // Cap at 500 users per view (up to 5 pages of 100) to keep response fast.
  for (let page = 0; page < 5; page += 1) {
    const result = await auth.listUsers(100, pageToken);
    for (const u of result.users) {
      collected.push({
        uid: u.uid,
        email: u.email,
        displayName: u.displayName,
        emailVerified: Boolean(u.emailVerified),
        disabled: Boolean(u.disabled),
        providerData: u.providerData,
        metadata: {
          creationTime: u.metadata.creationTime,
          lastSignInTime: u.metadata.lastSignInTime,
        },
      });
    }
    if (!result.pageToken) {
      break;
    }
    pageToken = result.pageToken;
  }

  return collected;
}

async function defaultListBlockedEmails(): Promise<Set<string>> {
  const db = getAdminFirestore();
  const snap = await db.collection("allowlist").get();
  const blocked = new Set<string>();
  for (const docSnap of snap.docs) {
    const data = docSnap.data() as Partial<AllowlistEntry> | undefined;
    if (data?.enabled === false) {
      const email = normalizeEmail(
        typeof data.email === "string" ? data.email : docSnap.id
      );
      if (email) {
        blocked.add(email);
      }
    }
  }
  return blocked;
}

async function defaultListTodayAiCounts(
  dayKey: string
): Promise<Map<string, number>> {
  const db = getAdminFirestore();
  // Single-field equality filter (auto-indexed by Firestore, no composite index required).
  const snap = await db
    .collection(AI_QUOTA_COLLECTION)
    .where("dayKey", "==", dayKey)
    .get();
  const counts = new Map<string, number>();
  for (const docSnap of snap.docs) {
    const data = docSnap.data() as {
      uid?: unknown;
      bucket?: unknown;
      count?: unknown;
    };
    if (data.bucket !== "ai" || typeof data.uid !== "string") {
      continue;
    }
    const count =
      typeof data.count === "number" && Number.isFinite(data.count) && data.count >= 0
        ? Math.floor(data.count)
        : 0;
    counts.set(data.uid, count);
  }
  return counts;
}

/**
 * Handles GET /api/admin/users for the verified workspace owner only.
 * Returns all registered Firebase Auth accounts with moderation status and today's AI usage.
 */
export async function handleListAdminUsersRequest(
  req: Request,
  deps?: AdminUsersRouteDeps
): Promise<Response> {
  const verifyRequest = deps?.verifyRequest ?? verifyAllowedRequest;
  let identity: VerifiedUserIdentity;
  try {
    identity = await verifyRequest(req);
  } catch (err) {
    if (err instanceof AuthError) {
      return jsonNoStore({ error: err.message, code: err.code }, err.status);
    }
    return jsonNoStore(
      { error: "Không thể xác thực tài khoản lúc này.", code: "INTERNAL_ERROR" },
      500
    );
  }

  if (!identity.isOwner) {
    return jsonNoStore(
      {
        error: "Chỉ chủ không gian mới có quyền xem danh sách tài khoản.",
        code: "FORBIDDEN",
      },
      403
    );
  }

  const nowMs = deps?.now ? deps.now() : Date.now();
  const dayKey = getQuotaDayKey(nowMs);
  const ownerLower = normalizeEmail(
    deps?.ownerEmail ??
      process.env.OWNER_EMAIL ??
      process.env.NEXT_PUBLIC_OWNER_EMAIL ??
      identity.email
  );

  try {
    const [rawUsers, blockedEmails, todayAiCounts] = await Promise.all([
      (deps?.listAuthUsers ?? defaultListAuthUsers)(),
      (deps?.listBlockedEmails ?? defaultListBlockedEmails)(),
      (deps?.listTodayAiCounts ?? defaultListTodayAiCounts)(dayKey),
    ]);

    const users: RegisteredAccountSummary[] = rawUsers
      .filter((u) => typeof u.email === "string" && u.email.trim().length > 0)
      .map((u) => {
        const emailLower = normalizeEmail(u.email ?? "");
        const isOwnerRow =
          Boolean(ownerLower) && emailLower === ownerLower && u.emailVerified;
        const blocked =
          !isOwnerRow && (u.disabled || blockedEmails.has(emailLower));
        return {
          uid: u.uid,
          email: emailLower,
          displayName: u.displayName?.trim() || null,
          emailVerified: u.emailVerified,
          providers: mapProviders(u.providerData),
          createdAt: parseTimestamp(u.metadata.creationTime),
          lastSignInAt: parseTimestamp(u.metadata.lastSignInTime),
          isOwner: isOwnerRow,
          blocked,
          aiUsedToday: isOwnerRow ? 0 : (todayAiCounts.get(u.uid) ?? 0),
          aiLimitToday: isOwnerRow ? null : DAILY_AI_QUOTA_LIMIT,
        };
      })
      .sort((a, b) => {
        if (a.isOwner !== b.isOwner) {
          return a.isOwner ? -1 : 1;
        }
        return (b.createdAt ?? 0) - (a.createdAt ?? 0);
      });

    return jsonNoStore(
      {
        users,
        dayKey,
        totalCount: users.length,
      },
      200
    );
  } catch {
    return jsonNoStore(
      {
        error: "Không thể tải danh sách tài khoản đã đăng ký lúc này.",
        code: "INTERNAL_ERROR",
      },
      500
    );
  }
}
