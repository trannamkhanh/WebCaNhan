import {
  AuthError,
  getAdminFirestore,
  verifyAllowedRequest,
  type VerifiedUserIdentity,
} from "@/lib/firebase/admin";

export const DAILY_AI_QUOTA_LIMIT = 5;
export const DAILY_TTS_QUOTA_LIMIT = 20;
export const QUOTA_TIMEZONE = "Asia/Ho_Chi_Minh";
export const AI_QUOTA_COLLECTION = "aiQuota";

export type AiQuotaBucket = "ai" | "tts";

export interface AiQuotaSnapshot {
  bucket: AiQuotaBucket;
  unlimited: boolean;
  limit: number | null;
  used: number;
  remaining: number | null;
  dayKey: string;
}

export interface AiQuotaStore {
  incrementIfUnderLimit: (params: {
    docId: string;
    uid: string;
    email: string;
    bucket: AiQuotaBucket;
    dayKey: string;
    limit: number;
    nowMs: number;
  }) => Promise<{ allowed: boolean; count: number }>;
  decrementBestEffort: (params: {
    docId: string;
    nowMs: number;
  }) => Promise<void>;
  getCount: (docId: string) => Promise<number>;
}

export interface AiQuotaDeps {
  store?: AiQuotaStore;
  now?: () => number;
  limitOverride?: number;
}

export interface AiQuotaRouteDeps extends AiQuotaDeps {
  verifyRequest?: (req: Request) => Promise<VerifiedUserIdentity>;
}

/**
 * Thrown when a non-owner account exceeds its daily AI usage limit.
 */
export class AiQuotaExceededError extends Error {
  readonly status = 429;
  readonly code = "AI_QUOTA_EXCEEDED";
  readonly snapshot: AiQuotaSnapshot;

  constructor(snapshot: AiQuotaSnapshot) {
    const message =
      snapshot.bucket === "tts"
        ? `Bạn đã dùng hết ${snapshot.limit ?? DAILY_TTS_QUOTA_LIMIT} lượt tạo giọng đọc AI hôm nay. Hệ thống sẽ dùng giọng trình duyệt hoặc tự làm mới vào 00:00 ngày mai.`
        : `Bạn đã dùng hết ${snapshot.limit ?? DAILY_AI_QUOTA_LIMIT} lượt AI miễn phí hôm nay. Lượt mới sẽ tự làm mới vào 00:00 ngày mai.`;
    super(message);
    this.name = "AiQuotaExceededError";
    this.snapshot = snapshot;
  }
}

/**
 * Returns the YYYY-MM-DD calendar day key in Vietnam time (Asia/Ho_Chi_Minh).
 */
export function getQuotaDayKey(nowMs: number = Date.now()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: QUOTA_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(nowMs));
    const year = parts.find((p) => p.type === "year")?.value;
    const month = parts.find((p) => p.type === "month")?.value;
    const day = parts.find((p) => p.type === "day")?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fall back to fixed UTC+7 offset if Intl timezone data is unavailable.
  }

  const shifted = new Date(nowMs + 7 * 60 * 60 * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getBucketDailyLimit(
  bucket: AiQuotaBucket,
  override?: number
): number {
  if (typeof override === "number" && Number.isFinite(override) && override > 0) {
    return Math.floor(override);
  }
  return bucket === "tts" ? DAILY_TTS_QUOTA_LIMIT : DAILY_AI_QUOTA_LIMIT;
}

export function buildQuotaDocId(
  uid: string,
  bucket: AiQuotaBucket,
  dayKey: string
): string {
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 96);
  return `${safeUid}_${bucket}_${dayKey}`;
}

/**
 * Default Firestore Admin store enforcing atomic daily AI quota counts.
 */
export function createFirestoreAiQuotaStore(): AiQuotaStore {
  return {
    async incrementIfUnderLimit({
      docId,
      uid,
      email,
      bucket,
      dayKey,
      limit,
      nowMs,
    }) {
      const db = getAdminFirestore();
      const ref = db.collection(AI_QUOTA_COLLECTION).doc(docId);

      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const currentRaw = snap.exists ? snap.data()?.count : 0;
        const currentCount =
          typeof currentRaw === "number" &&
          Number.isFinite(currentRaw) &&
          currentRaw >= 0
            ? Math.floor(currentRaw)
            : 0;

        if (currentCount >= limit) {
          return { allowed: false, count: currentCount };
        }

        const nextCount = currentCount + 1;
        tx.set(
          ref,
          {
            uid,
            email,
            bucket,
            dayKey,
            count: nextCount,
            limit,
            updatedAt: nowMs,
            ...(snap.exists ? {} : { createdAt: nowMs }),
          },
          { merge: true }
        );
        return { allowed: true, count: nextCount };
      });
    },

    async decrementBestEffort({ docId, nowMs }) {
      try {
        const db = getAdminFirestore();
        const ref = db.collection(AI_QUOTA_COLLECTION).doc(docId);
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists) return;
          const currentRaw = snap.data()?.count;
          const currentCount =
            typeof currentRaw === "number" &&
            Number.isFinite(currentRaw) &&
            currentRaw > 0
              ? Math.floor(currentRaw)
              : 0;
          if (currentCount <= 0) return;
          tx.set(
            ref,
            {
              count: currentCount - 1,
              updatedAt: nowMs,
            },
            { merge: true }
          );
        });
      } catch {
        // Best-effort refund: never mask the original upstream error.
      }
    },

    async getCount(docId) {
      const db = getAdminFirestore();
      const snap = await db.collection(AI_QUOTA_COLLECTION).doc(docId).get();
      if (!snap.exists) return 0;
      const raw = snap.data()?.count;
      return typeof raw === "number" && Number.isFinite(raw) && raw >= 0
        ? Math.floor(raw)
        : 0;
    },
  };
}

/**
 * Reserves one daily AI slot for non-owner users. Owners bypass quota entirely.
 */
export async function consumeDailyAiQuota(
  identity: VerifiedUserIdentity,
  bucket: AiQuotaBucket = "ai",
  deps?: AiQuotaDeps
): Promise<AiQuotaSnapshot> {
  const nowMs = deps?.now ? deps.now() : Date.now();
  const dayKey = getQuotaDayKey(nowMs);

  if (identity.isOwner) {
    return {
      bucket,
      unlimited: true,
      limit: null,
      used: 0,
      remaining: null,
      dayKey,
    };
  }

  const limit = getBucketDailyLimit(bucket, deps?.limitOverride);
  const store = deps?.store ?? createFirestoreAiQuotaStore();
  const docId = buildQuotaDocId(identity.uid, bucket, dayKey);

  const result = await store.incrementIfUnderLimit({
    docId,
    uid: identity.uid,
    email: identity.email,
    bucket,
    dayKey,
    limit,
    nowMs,
  });

  if (!result.allowed) {
    throw new AiQuotaExceededError({
      bucket,
      unlimited: false,
      limit,
      used: result.count,
      remaining: 0,
      dayKey,
    });
  }

  return {
    bucket,
    unlimited: false,
    limit,
    used: result.count,
    remaining: Math.max(0, limit - result.count),
    dayKey,
  };
}

/**
 * Best-effort refund when an upstream AI provider fails with a 5xx error after slot reservation.
 */
export async function refundDailyAiQuota(
  identity: VerifiedUserIdentity,
  bucket: AiQuotaBucket = "ai",
  deps?: AiQuotaDeps
): Promise<void> {
  if (identity.isOwner) {
    return;
  }
  const nowMs = deps?.now ? deps.now() : Date.now();
  const dayKey = getQuotaDayKey(nowMs);
  const store = deps?.store ?? createFirestoreAiQuotaStore();
  const docId = buildQuotaDocId(identity.uid, bucket, dayKey);
  await store.decrementBestEffort({ docId, nowMs });
}

/**
 * Reads current daily quota usage for an authenticated user without consuming a slot.
 */
export async function readDailyAiQuotaStatus(
  identity: VerifiedUserIdentity,
  bucket: AiQuotaBucket = "ai",
  deps?: AiQuotaDeps
): Promise<AiQuotaSnapshot> {
  const nowMs = deps?.now ? deps.now() : Date.now();
  const dayKey = getQuotaDayKey(nowMs);

  if (identity.isOwner) {
    return {
      bucket,
      unlimited: true,
      limit: null,
      used: 0,
      remaining: null,
      dayKey,
    };
  }

  const limit = getBucketDailyLimit(bucket, deps?.limitOverride);
  const store = deps?.store ?? createFirestoreAiQuotaStore();
  const docId = buildQuotaDocId(identity.uid, bucket, dayKey);
  const used = await store.getCount(docId);

  return {
    bucket,
    unlimited: false,
    limit,
    used,
    remaining: Math.max(0, limit - used),
    dayKey,
  };
}

/**
 * Builds standard response headers exposing remaining daily AI quota cleanly.
 */
export function buildQuotaHeaders(
  snapshot: AiQuotaSnapshot | null
): Record<string, string> {
  if (!snapshot) return {};
  return {
    "X-AI-Quota-Limit": snapshot.unlimited
      ? "unlimited"
      : String(snapshot.limit ?? DAILY_AI_QUOTA_LIMIT),
    "X-AI-Quota-Remaining": snapshot.unlimited
      ? "unlimited"
      : String(snapshot.remaining ?? 0),
    "X-AI-Quota-Day": snapshot.dayKey,
  };
}

/**
 * Handles GET /api/ai/quota returning current daily AI & TTS quota status for the signed-in user.
 */
export async function handleGetAiQuotaRequest(
  req: Request,
  deps?: AiQuotaRouteDeps
): Promise<Response> {
  const verifyRequest = deps?.verifyRequest ?? verifyAllowedRequest;
  let identity: VerifiedUserIdentity;
  try {
    identity = await verifyRequest(req);
  } catch (err) {
    if (err instanceof AuthError) {
      return new Response(
        JSON.stringify({ error: err.message, code: err.code }),
        {
          status: err.status,
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
          },
        }
      );
    }
    return new Response(
      JSON.stringify({
        error: "Không thể xác thực tài khoản lúc này.",
        code: "INTERNAL_ERROR",
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        },
      }
    );
  }

  try {
    const [ai, tts] = await Promise.all([
      readDailyAiQuotaStatus(identity, "ai", deps),
      readDailyAiQuotaStatus(identity, "tts", deps),
    ]);
    return new Response(JSON.stringify({ ai, tts }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return new Response(
      JSON.stringify({
        error: "Không thể kiểm tra lượt AI hôm nay lúc này.",
        code: "INTERNAL_ERROR",
      }),
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        },
      }
    );
  }
}
