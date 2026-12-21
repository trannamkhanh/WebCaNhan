import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import {
  buildDailyDigestSubject,
  escapeHtml,
  formatVietnamDayKey,
  renderDailyDigestHtml,
  renderDailyDigestText,
} from "./email-template";
import {
  handleCronDailyDigestRequest,
  handleGetDigestPreferencesRequest,
  handleSendTestDigestRequest,
  handleUpdateDigestPreferencesRequest,
} from "./digest-server";
import { sendResendEmail } from "./resend-client";
import type { DailyDigestPayload } from "./types";

function makeSamplePayload(
  overrides: Partial<DailyDigestPayload> = {}
): DailyDigestPayload {
  return {
    recipientEmail: "user@example.com",
    recipientName: "Nam Khánh",
    dayKey: "2026-12-21",
    displayDateVi: "Thứ Hai, 21/12/2026",
    appUrl: "https://nookdesk.app",
    includeCalendar: true,
    includeProjects: true,
    includeToeic: true,
    events: [
      { title: "Họp nhóm đồ án <script>", timeLabel: "09:00", isTomorrow: false },
    ],
    checklistItems: [
      { text: "Hoàn thành chương 3", noteTitle: "Kế hoạch tuần" },
    ],
    projects: [
      {
        name: "Đồ án cá nhân",
        openTasks: 4,
        daysLeft: 12,
        dueDateLabel: "02/01",
      },
    ],
    toeic: {
      dueVocabCount: 18,
      dueMistakeCount: 5,
      latestScore: 710,
      targetScore: 750,
    },
    ...overrides,
  };
}

function createFakeDb(initial: {
  prefs?: Record<string, Record<string, unknown>>;
  allowlist?: Record<string, Record<string, unknown>>;
  users?: Record<
    string,
    {
      profile?: Record<string, unknown>;
      events?: Array<{ id: string; data: Record<string, unknown> }>;
      notes?: Array<{ id: string; data: Record<string, unknown> }>;
      projects?: Array<{ id: string; data: Record<string, unknown> }>;
      projectTasks?: Array<{ id: string; data: Record<string, unknown> }>;
      vocabProgress?: Array<{ id: string; data: Record<string, unknown> }>;
      customVocab?: Array<{ id: string; data: Record<string, unknown> }>;
      toeicMistakes?: Array<{ id: string; data: Record<string, unknown> }>;
      toeicDiagnostics?: Array<{ id: string; data: Record<string, unknown> }>;
    }
  >;
}) {
  const prefsStore = new Map<string, Record<string, unknown>>(
    Object.entries(initial.prefs ?? {})
  );
  const allowlistStore = new Map<string, Record<string, unknown>>(
    Object.entries(initial.allowlist ?? {})
  );
  const usersStore = initial.users ?? {};

  const makeSnap = (list: Array<{ id: string; data: Record<string, unknown> }>) => ({
    docs: list.map((item) => ({
      id: item.id,
      data: () => item.data,
    })),
  });

  const db = {
    collection(name: string) {
      if (name === "emailDigestPrefs") {
        return {
          doc(id: string) {
            return {
              async get() {
                const val = prefsStore.get(id);
                return { exists: Boolean(val), data: () => val };
              },
              async set(data: Record<string, unknown>, opts?: { merge?: boolean }) {
                const prev = opts?.merge ? (prefsStore.get(id) ?? {}) : {};
                prefsStore.set(id, { ...prev, ...data });
              },
            };
          },
          where(field: string, _op: string, expected: unknown) {
            return {
              limit() {
                return {
                  async get() {
                    const matched: Array<{
                      id: string;
                      data: () => Record<string, unknown>;
                      ref: {
                        set: (
                          data: Record<string, unknown>,
                          opts?: { merge?: boolean }
                        ) => Promise<void>;
                      };
                    }> = [];
                    for (const [id, data] of prefsStore.entries()) {
                      if (data[field] === expected) {
                        matched.push({
                          id,
                          data: () => data,
                          ref: {
                            async set(
                              patch: Record<string, unknown>,
                              opts?: { merge?: boolean }
                            ) {
                              const prev = opts?.merge
                                ? (prefsStore.get(id) ?? {})
                                : {};
                              prefsStore.set(id, { ...prev, ...patch });
                            },
                          },
                        });
                      }
                    }
                    return { docs: matched };
                  },
                };
              },
            };
          },
        };
      }

      if (name === "allowlist") {
        return {
          doc(email: string) {
            return {
              async get() {
                const val = allowlistStore.get(email);
                return { exists: Boolean(val), data: () => val };
              },
            };
          },
        };
      }

      if (name === "users") {
        return {
          doc(uid: string) {
            const u = usersStore[uid] ?? {};
            return {
              async get() {
                return { exists: Boolean(u.profile), data: () => u.profile };
              },
              collection(sub: string) {
                const rows =
                  (u as Record<string, Array<{ id: string; data: Record<string, unknown> }>>)[
                    sub
                  ] ?? [];
                return {
                  limit() {
                    return {
                      async get() {
                        return makeSnap(rows);
                      },
                    };
                  },
                };
              },
            };
          },
        };
      }

      throw new Error(`Unexpected collection: ${name}`);
    },
  };

  return { db: db as unknown as Firestore, prefsStore };
}

describe("Daily digest email templates & Resend server pipeline", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.RESEND_API_KEY = "re_test_123456";
    process.env.RESEND_FROM_EMAIL = "nook. <nhacviec@nookdesk.app>";
    process.env.CRON_SECRET = "super-secret-cron-token";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("escapes user HTML cleanly and builds scannable Vietnamese subject, HTML, and plain text", () => {
    const payload = makeSamplePayload();
    expect(escapeHtml(`<b>"A & B"</b>`)).toBe("&lt;b&gt;&quot;A &amp; B&quot;&lt;/b&gt;");

    const subject = buildDailyDigestSubject(payload);
    expect(subject).toContain("21/12");
    expect(subject).toContain("1 lịch hẹn");

    const html = renderDailyDigestHtml(payload);
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("Đồ án cá nhân");
    expect(html).toContain("https://nookdesk.app");

    const text = renderDailyDigestText(payload);
    expect(text).toContain("LỊCH HẸN & VIỆC HÔM NAY");
    expect(text).toContain("Từ vựng đến hạn: 18");
  });

  it("maps Resend unverified-domain 403 error into clear Vietnamese message", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          message:
            "You can only send testing emails to your own email address.",
        }),
        { status: 403, headers: { "Content-Type": "application/json" } }
      )
    );

    await expect(
      sendResendEmail({
        to: "other@example.com",
        subject: "Test",
        html: "<p>Hi</p>",
        text: "Hi",
        fetchImpl: mockFetch as unknown as typeof fetch,
      })
    ).rejects.toThrow(/Tên miền gửi thư chưa xác thực xong/i);
  });

  it("reads & updates digest preferences and enforces daily test send quota", async () => {
    const nowMs = Date.UTC(2026, 11, 21, 0, 5, 0); // 07:05 VN time on 2026-12-21
    const todayKey = formatVietnamDayKey(nowMs);
    expect(todayKey).toBe("2026-12-21");

    const { db, prefsStore } = createFakeDb({
      users: {
        "u-1": {
          profile: { displayName: "Khánh", toeicTargetScore: 750 },
          events: [
            {
              id: "ev-1",
              data: {
                title: "Nộp báo cáo",
                startAt: Date.UTC(2026, 11, 21, 2, 0, 0),
                allDay: false,
                completed: false,
              },
            },
          ],
          notes: [
            {
              id: "n-1",
              data: {
                title: "Việc tuần",
                content: "- [ ] Ôn 20 câu Part 5\n- [x] Đã xong",
                pinned: true,
                updatedAt: nowMs,
              },
            },
          ],
        },
      },
    });

    const verifyRequest = vi.fn().mockResolvedValue({
      uid: "u-1",
      email: "member@example.com",
      isOwner: false,
    });
    const sendEmail = vi.fn().mockResolvedValue({ id: "em_123" });

    // 1. GET defaults
    const getRes = await handleGetDigestPreferencesRequest(
      new Request("https://nookdesk.app/api/digest/preferences"),
      { verifyRequest, getDb: () => db }
    );
    expect(getRes.status).toBe(200);
    const getJson = (await getRes.json()) as {
      preferences: { enabled: boolean };
      resendConfigured: boolean;
    };
    expect(getJson.preferences.enabled).toBe(false);
    expect(getJson.resendConfigured).toBe(true);

    // 2. PUT enable with custom sendHourVn (20:00 > current 07:05 -> nextRun = today, skipDayKey = null)
    const putRes = await handleUpdateDigestPreferencesRequest(
      new Request("https://nookdesk.app/api/digest/preferences", {
        method: "PUT",
        body: JSON.stringify({
          enabled: true,
          sendHourVn: 20,
          includeCalendar: true,
          includeProjects: false,
          includeToeic: true,
        }),
      }),
      { verifyRequest, getDb: () => db, now: () => nowMs }
    );
    expect(putRes.status).toBe(200);
    const putJson = (await putRes.json()) as {
      nextRun: string;
      preferences: { sendHourVn: number };
    };
    expect(putJson.nextRun).toBe("today");
    expect(putJson.preferences.sendHourVn).toBe(20);
    expect(prefsStore.get("u-1")?.enabled).toBe(true);
    expect(prefsStore.get("u-1")?.sendHourVn).toBe(20);
    expect(prefsStore.get("u-1")?.skipDayKey).toBeNull();
    expect(prefsStore.get("u-1")?.includeProjects).toBe(false);

    // Changing to an already-passed hour (06:00 <= 07:05) sets skipDayKey = todayKey
    const putPastRes = await handleUpdateDigestPreferencesRequest(
      new Request("https://nookdesk.app/api/digest/preferences", {
        method: "PUT",
        body: JSON.stringify({
          enabled: true,
          sendHourVn: 6,
        }),
      }),
      { verifyRequest, getDb: () => db, now: () => nowMs }
    );
    expect(putPastRes.status).toBe(200);
    const putPastJson = (await putPastRes.json()) as { nextRun: string };
    expect(putPastJson.nextRun).toBe("tomorrow");
    expect(prefsStore.get("u-1")?.skipDayKey).toBe("2026-12-21");

    // 3. POST send-test 3 times allowed, 4th returns 429
    for (let i = 0; i < 3; i += 1) {
      const testRes = await handleSendTestDigestRequest(
        new Request("https://nookdesk.app/api/digest/send-test", {
          method: "POST",
        }),
        { verifyRequest, getDb: () => db, sendEmail, now: () => nowMs }
      );
      expect(testRes.status).toBe(200);
    }
    expect(sendEmail).toHaveBeenCalledTimes(3);

    const fourthRes = await handleSendTestDigestRequest(
      new Request("https://nookdesk.app/api/digest/send-test", {
        method: "POST",
      }),
      { verifyRequest, getDb: () => db, sendEmail, now: () => nowMs }
    );
    expect(fourthRes.status).toBe(429);
  });

  it("secures cron endpoint with CRON_SECRET, respects each user's custom sendHourVn & skipDayKey, and records lastSentDayKey", async () => {
    const nowMs = Date.UTC(2026, 11, 21, 1, 0, 0); // 08:00 VN
    const { db, prefsStore } = createFakeDb({
      prefs: {
        "u-active": {
          uid: "u-active",
          email: "active@example.com",
          enabled: true,
          sendHourVn: 8,
          includeCalendar: true,
          includeProjects: true,
          includeToeic: true,
          lastSentDayKey: null,
        },
        "u-evening": {
          uid: "u-evening",
          email: "evening@example.com",
          enabled: true,
          sendHourVn: 20,
          lastSentDayKey: null,
        },
        "u-skipped-today": {
          uid: "u-skipped-today",
          email: "skipped@example.com",
          enabled: true,
          sendHourVn: 6,
          skipDayKey: "2026-12-21",
          lastSentDayKey: null,
        },
        "u-already": {
          uid: "u-already",
          email: "done@example.com",
          enabled: true,
          sendHourVn: 7,
          lastSentDayKey: "2026-12-21",
        },
        "u-blocked": {
          uid: "u-blocked",
          email: "blocked@example.com",
          enabled: true,
          sendHourVn: 7,
          lastSentDayKey: null,
        },
      },
      allowlist: {
        "blocked@example.com": { enabled: false },
      },
    });

    const sendEmail = vi.fn().mockResolvedValue({ id: "em_cron" });

    // Unauthorized request rejected
    const badRes = await handleCronDailyDigestRequest(
      new Request("https://nookdesk.app/api/cron/daily-digest", {
        headers: { Authorization: "Bearer wrong-token" },
      }),
      { getDb: () => db, sendEmail, now: () => nowMs }
    );
    expect(badRes.status).toBe(401);

    // Valid cron invocation at 08:00 VN sends ONLY to u-active (skips evening 20:00, skipped-today, already-sent, blocked)
    const okRes = await handleCronDailyDigestRequest(
      new Request("https://nookdesk.app/api/cron/daily-digest", {
        headers: { Authorization: "Bearer super-secret-cron-token" },
      }),
      { getDb: () => db, sendEmail, now: () => nowMs }
    );
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as {
      sent: number;
      skipped: number;
      failed: number;
    };
    expect(body).toMatchObject({ sent: 1, skipped: 4, failed: 0 });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].to).toBe("active@example.com");
    expect(prefsStore.get("u-active")?.lastSentDayKey).toBe("2026-12-21");

    // Later at 20:00 VN, u-evening gets their evening email with "Chào buổi tối"
    const eveningMs = Date.UTC(2026, 11, 21, 13, 0, 0); // 20:00 VN
    const eveningRes = await handleCronDailyDigestRequest(
      new Request("https://nookdesk.app/api/cron/daily-digest", {
        headers: { Authorization: "Bearer super-secret-cron-token" },
      }),
      { getDb: () => db, sendEmail, now: () => eveningMs }
    );
    expect(eveningRes.status).toBe(200);
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(sendEmail.mock.calls[1][0].to).toBe("evening@example.com");
    expect(sendEmail.mock.calls[1][0].html).toContain("Chào buổi tối");
  });
});
