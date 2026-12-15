import { describe, expect, it, vi } from "vitest";
import {
  AiQuotaExceededError,
  buildQuotaHeaders,
  consumeDailyAiQuota,
  DAILY_AI_QUOTA_LIMIT,
  DAILY_TTS_QUOTA_LIMIT,
  getQuotaDayKey,
  handleGetAiQuotaRequest,
  readDailyAiQuotaStatus,
  refundDailyAiQuota,
  type AiQuotaStore,
} from "./quota";
import { handleDocAssistRequest } from "@/lib/converter/doc-assistant-server";
import { handleGenerateTestRequest } from "@/lib/toeic/gemini";

function createInMemoryQuotaStore(): AiQuotaStore & {
  counts: Map<string, number>;
} {
  const counts = new Map<string, number>();
  return {
    counts,
    async incrementIfUnderLimit({ docId, limit }) {
      const current = counts.get(docId) ?? 0;
      if (current >= limit) {
        return { allowed: false, count: current };
      }
      const next = current + 1;
      counts.set(docId, next);
      return { allowed: true, count: next };
    },
    async decrementBestEffort({ docId }) {
      const current = counts.get(docId) ?? 0;
      if (current > 0) {
        counts.set(docId, current - 1);
      }
    },
    async getCount(docId) {
      return counts.get(docId) ?? 0;
    },
  };
}

describe("Daily AI quota enforcement", () => {
  it("computes Vietnam (UTC+7) day keys accurately across midnight boundary", () => {
    // 2026-12-15T16:59:59Z = 2026-12-15 23:59:59 ICT
    expect(getQuotaDayKey(Date.UTC(2026, 11, 15, 16, 59, 59))).toBe(
      "2026-12-15"
    );
    // 2026-12-15T17:00:01Z = 2026-12-16 00:00:01 ICT
    expect(getQuotaDayKey(Date.UTC(2026, 11, 15, 17, 0, 1))).toBe("2026-12-16");
  });

  it("enforces 5 AI calls/day for regular users and allows unlimited calls for owner", async () => {
    const store = createInMemoryQuotaStore();
    const fixedNow = () => Date.UTC(2026, 11, 15, 10, 0, 0);

    const member = { uid: "u-member", email: "user@example.com", isOwner: false };
    const owner = { uid: "u-owner", email: "owner@gmail.com", isOwner: true };

    for (let i = 1; i <= DAILY_AI_QUOTA_LIMIT; i += 1) {
      const snap = await consumeDailyAiQuota(member, "ai", {
        store,
        now: fixedNow,
      });
      expect(snap.unlimited).toBe(false);
      expect(snap.limit).toBe(5);
      expect(snap.used).toBe(i);
      expect(snap.remaining).toBe(5 - i);
    }

    // 6th call throws 429 AiQuotaExceededError
    await expect(
      consumeDailyAiQuota(member, "ai", { store, now: fixedNow })
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(AiQuotaExceededError);
      const qErr = err as AiQuotaExceededError;
      expect(qErr.status).toBe(429);
      expect(qErr.code).toBe("AI_QUOTA_EXCEEDED");
      expect(qErr.snapshot.remaining).toBe(0);
      expect(qErr.message).toContain("5 lượt AI miễn phí");
      return true;
    });

    // Owner is never limited and never writes quota docs
    for (let i = 0; i < 10; i += 1) {
      const ownerSnap = await consumeDailyAiQuota(owner, "ai", {
        store,
        now: fixedNow,
      });
      expect(ownerSnap.unlimited).toBe(true);
      expect(ownerSnap.remaining).toBeNull();
    }

    // Refund returns 1 slot for member
    await refundDailyAiQuota(member, "ai", { store, now: fixedNow });
    const afterRefund = await readDailyAiQuotaStatus(member, "ai", {
      store,
      now: fixedNow,
    });
    expect(afterRefund.used).toBe(4);
    expect(afterRefund.remaining).toBe(1);

    // Next day resets cleanly
    const nextDay = () => Date.UTC(2026, 11, 16, 10, 0, 0);
    const nextDaySnap = await consumeDailyAiQuota(member, "ai", {
      store,
      now: nextDay,
    });
    expect(nextDaySnap.used).toBe(1);
    expect(nextDaySnap.remaining).toBe(4);
  });

  it("tracks TTS bucket separately with 20/day limit and formats headers", async () => {
    const store = createInMemoryQuotaStore();
    const fixedNow = () => Date.UTC(2026, 11, 15, 10, 0, 0);
    const member = { uid: "u-tts", email: "tts@example.com", isOwner: false };

    const snap = await consumeDailyAiQuota(member, "tts", {
      store,
      now: fixedNow,
    });
    expect(snap.limit).toBe(DAILY_TTS_QUOTA_LIMIT);
    expect(snap.remaining).toBe(19);
    expect(buildQuotaHeaders(snap)).toEqual({
      "X-AI-Quota-Limit": "20",
      "X-AI-Quota-Remaining": "19",
      "X-AI-Quota-Day": "2026-12-15",
    });
  });

  it("returns 200 quota summary from handleGetAiQuotaRequest", async () => {
    const store = createInMemoryQuotaStore();
    const fixedNow = () => Date.UTC(2026, 11, 15, 10, 0, 0);
    const member = { uid: "u-q", email: "q@example.com", isOwner: false };

    await consumeDailyAiQuota(member, "ai", { store, now: fixedNow });
    const res = await handleGetAiQuotaRequest(
      new Request("http://localhost/api/ai/quota"),
      {
        verifyRequest: async () => member,
        store,
        now: fixedNow,
      }
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ai: { used: number; remaining: number; limit: number };
      tts: { used: number; remaining: number; limit: number };
    };
    expect(body.ai).toMatchObject({ used: 1, remaining: 4, limit: 5 });
    expect(body.tts).toMatchObject({ used: 0, remaining: 20, limit: 20 });
  });

  it("returns HTTP 429 and refunds on upstream 5xx in AI route handlers", async () => {
    const member = { uid: "u-route", email: "r@example.com", isOwner: false };
    const exceededErr = new AiQuotaExceededError({
      bucket: "ai",
      unlimited: false,
      limit: 5,
      used: 5,
      remaining: 0,
      dayKey: "2026-12-15",
    });

    const deniedRes = await handleGenerateTestRequest(
      new Request("http://localhost/api/toeic/generate-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetScore: 750, mode: "diagnostic_16" }),
      }),
      {
        verifyRequest: async () => member,
        consumeQuota: async () => {
          throw exceededErr;
        },
      }
    );
    expect(deniedRes.status).toBe(429);
    expect(deniedRes.headers.get("X-AI-Quota-Remaining")).toBe("0");
    expect(await deniedRes.json()).toMatchObject({
      code: "AI_QUOTA_EXCEEDED",
    });

    // Upstream 5xx error refunds the reserved slot
    const refundSpy = vi.fn().mockResolvedValue(undefined);
    const failedRes = await handleDocAssistRequest(
      new Request("http://localhost/api/converter/assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "summarize",
          text: "This is a sufficiently long academic paragraph for testing quota refunds on upstream failure.",
        }),
      }),
      {
        verifyRequest: async () => member,
        consumeQuota: async () => ({
          bucket: "ai",
          unlimited: false,
          limit: 5,
          used: 1,
          remaining: 4,
          dayKey: "2026-12-15",
        }),
        refundQuota: refundSpy,
        createInteraction: async () => {
          throw new Error("upstream 503");
        },
      }
    );
    expect(failedRes.status).toBe(503);
    expect(refundSpy).toHaveBeenCalledTimes(1);
  });
});
