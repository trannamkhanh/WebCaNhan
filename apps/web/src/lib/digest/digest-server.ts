import { timingSafeEqual } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { z } from "zod";
import { TOEIC_STARTER_VOCAB } from "@/data/toeic-vocab";
import {
  AuthError,
  getAdminFirestore,
  normalizeEmail,
  verifyAllowedRequest,
  type VerifiedUserIdentity,
} from "@/lib/firebase/admin";
import { parseChecklistItems } from "@/lib/notes/checklist";
import { isFullBandTestSource } from "@/lib/toeic/analytics";
import {
  buildDailyDigestSubject,
  formatVietnamDayKey,
  formatVietnamDisplayDate,
  formatVietnamShortDate,
  formatVietnamTimeHHMM,
  getVietnamDateParts,
  getVietnamStartOfDayUtcMs,
  renderDailyDigestHtml,
  renderDailyDigestText,
} from "./email-template";
import {
  ResendConfigError,
  ResendDeliveryError,
  isCustomSenderDomainConfigured,
  isResendConfigured,
  sendResendEmail,
  type SendResendEmailParams,
} from "./resend-client";
import {
  DEFAULT_DIGEST_PREFERENCES,
  type DailyDigestPayload,
  type DigestChecklistItem,
  type DigestEventItem,
  type DigestPreferences,
  type DigestProjectItem,
  type ResendSendResponse,
} from "./types";

export const EMAIL_DIGEST_PREFS_COLLECTION = "emailDigestPrefs";
const MS_PER_DAY = 86_400_000;
const OWNER_DAILY_TEST_LIMIT = 10;
const MEMBER_DAILY_TEST_LIMIT = 3;
const CRON_MAX_USERS_PER_RUN = 80;
const APP_PUBLIC_URL = "https://nookdesk.app";

interface StoredDigestPrefDoc extends DigestPreferences {
  uid: string;
  email: string;
  testSentDayKey?: string | null;
  testSentCount?: number;
  lastSentAt?: number | null;
  createdAt?: number;
}

const updatePrefsSchema = z.object({
  enabled: z.boolean(),
  sendHourVn: z.number().int().min(0).max(23).optional(),
  includeCalendar: z.boolean().optional(),
  includeProjects: z.boolean().optional(),
  includeToeic: z.boolean().optional(),
});

export interface DigestServerDeps {
  verifyRequest?: (req: Request) => Promise<VerifiedUserIdentity>;
  getDb?: () => Firestore;
  sendEmail?: (params: SendResendEmailParams) => Promise<ResendSendResponse>;
  now?: () => number;
  appUrl?: string;
}

function clampSendHourVn(raw: unknown): number {
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 0 && raw <= 23) {
    return raw;
  }
  return DEFAULT_DIGEST_PREFERENCES.sendHourVn;
}

function normalizeStoredPrefs(
  raw: Record<string, unknown> | undefined
): DigestPreferences {
  if (!raw) {
    return { ...DEFAULT_DIGEST_PREFERENCES };
  }
  return {
    enabled: raw.enabled === true,
    sendHourVn: clampSendHourVn(raw.sendHourVn),
    includeCalendar: raw.includeCalendar !== false,
    includeProjects: raw.includeProjects !== false,
    includeToeic: raw.includeToeic !== false,
    lastSentDayKey:
      typeof raw.lastSentDayKey === "string" && raw.lastSentDayKey.trim()
        ? raw.lastSentDayKey.trim()
        : null,
    skipDayKey:
      typeof raw.skipDayKey === "string" && raw.skipDayKey.trim()
        ? raw.skipDayKey.trim()
        : null,
    updatedAt:
      typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt)
        ? raw.updatedAt
        : 0,
  };
}

function formatRecipientName(displayName: unknown, email: string): string {
  if (typeof displayName === "string" && displayName.trim()) {
    return displayName.trim().slice(0, 60);
  }
  const local = email.split("@")[0] ?? "bạn";
  return local.slice(0, 40) || "bạn";
}

function doesRecurringEventMatchVietnamDay(
  startAt: number,
  recurrence: Record<string, unknown>,
  targetDayStartUtcMs: number
): boolean {
  if (targetDayStartUtcMs + MS_PER_DAY <= startAt) {
    return false;
  }
  if (
    typeof recurrence.until === "number" &&
    Number.isFinite(recurrence.until) &&
    targetDayStartUtcMs > recurrence.until
  ) {
    return false;
  }

  const freq = recurrence.freq;
  const interval =
    typeof recurrence.interval === "number" &&
    Number.isInteger(recurrence.interval) &&
    recurrence.interval >= 1
      ? recurrence.interval
      : 1;

  const startParts = getVietnamDateParts(startAt);
  const startDayStartUtcMs = getVietnamStartOfDayUtcMs(startAt);
  const targetParts = getVietnamDateParts(targetDayStartUtcMs + 60_000);
  const diffDays = Math.round(
    (targetDayStartUtcMs - startDayStartUtcMs) / MS_PER_DAY
  );
  if (diffDays < 0) return false;

  if (freq === "daily") {
    return diffDays % interval === 0;
  }
  if (freq === "weekdays") {
    return targetParts.weekday >= 1 && targetParts.weekday <= 5;
  }
  if (freq === "weekly") {
    const weeksDiff = Math.floor(diffDays / 7);
    if (weeksDiff % interval !== 0) return false;
    const byWeekday = Array.isArray(recurrence.byWeekday)
      ? recurrence.byWeekday.filter(
          (d): d is number => typeof d === "number" && d >= 0 && d <= 6
        )
      : [startParts.weekday];
    const allowedDays =
      byWeekday.length > 0 ? byWeekday : [startParts.weekday];
    return allowedDays.includes(targetParts.weekday);
  }
  if (freq === "monthly") {
    const monthsDiff =
      (targetParts.year - startParts.year) * 12 +
      (targetParts.month - startParts.month);
    if (monthsDiff < 0 || monthsDiff % interval !== 0) return false;
    const targetDom =
      typeof recurrence.byMonthDay === "number" &&
      recurrence.byMonthDay >= 1 &&
      recurrence.byMonthDay <= 31
        ? recurrence.byMonthDay
        : startParts.day;
    return targetParts.day === targetDom;
  }
  return false;
}

/**
 * Collects a single user's morning digest summary directly from their isolated Firestore workspace.
 */
export async function collectUserDailyDigest(
  db: Firestore,
  uid: string,
  email: string,
  prefs: Pick<
    DigestPreferences,
    "sendHourVn" | "includeCalendar" | "includeProjects" | "includeToeic"
  >,
  nowMs: number = Date.now(),
  appUrl: string = APP_PUBLIC_URL
): Promise<DailyDigestPayload> {
  const userRef = db.collection("users").doc(uid);
  const todayStartUtcMs = getVietnamStartOfDayUtcMs(nowMs);
  const tomorrowStartUtcMs = todayStartUtcMs + MS_PER_DAY;
  const twoDayEndUtcMs = todayStartUtcMs + 2 * MS_PER_DAY;

  const [
    profileSnap,
    eventsSnap,
    notesSnap,
    projectsSnap,
    tasksSnap,
    vocabProgressSnap,
    customVocabSnap,
    mistakesSnap,
    diagnosticsSnap,
  ] = await Promise.all([
    userRef.get(),
    prefs.includeCalendar
      ? userRef.collection("events").limit(120).get()
      : Promise.resolve(null),
    prefs.includeCalendar
      ? userRef.collection("notes").limit(40).get()
      : Promise.resolve(null),
    prefs.includeProjects
      ? userRef.collection("projects").limit(15).get()
      : Promise.resolve(null),
    prefs.includeProjects
      ? userRef.collection("projectTasks").limit(150).get()
      : Promise.resolve(null),
    prefs.includeToeic
      ? userRef.collection("vocabProgress").limit(600).get()
      : Promise.resolve(null),
    prefs.includeToeic
      ? userRef.collection("customVocab").limit(200).get()
      : Promise.resolve(null),
    prefs.includeToeic
      ? userRef.collection("toeicMistakes").limit(200).get()
      : Promise.resolve(null),
    prefs.includeToeic
      ? userRef.collection("toeicDiagnostics").limit(25).get()
      : Promise.resolve(null),
  ]);

  const profileData = profileSnap.exists
    ? (profileSnap.data() as Record<string, unknown>)
    : undefined;
  const recipientName = formatRecipientName(profileData?.displayName, email);

  // 1. Events & Checklist
  const eventsWithSort: Array<{ sortMs: number; item: DigestEventItem }> = [];
  if (eventsSnap) {
    for (const docSnap of eventsSnap.docs) {
      const data = docSnap.data() as Record<string, unknown>;
      if (data.completed === true) continue;
      const title = typeof data.title === "string" ? data.title.trim() : "";
      const startAt =
        typeof data.startAt === "number" && Number.isFinite(data.startAt)
          ? data.startAt
          : null;
      if (!title || startAt === null) continue;
      const allDay = data.allDay === true;
      const recurrence =
        data.recurrence && typeof data.recurrence === "object"
          ? (data.recurrence as Record<string, unknown>)
          : null;

      if (recurrence) {
        const timeOfDayOffsetMs =
          startAt - getVietnamStartOfDayUtcMs(startAt);
        if (
          doesRecurringEventMatchVietnamDay(
            startAt,
            recurrence,
            todayStartUtcMs
          )
        ) {
          eventsWithSort.push({
            sortMs: todayStartUtcMs + (allDay ? 0 : timeOfDayOffsetMs),
            item: {
              title,
              timeLabel: allDay ? "Cả ngày" : formatVietnamTimeHHMM(startAt),
              isTomorrow: false,
            },
          });
        } else if (
          doesRecurringEventMatchVietnamDay(
            startAt,
            recurrence,
            tomorrowStartUtcMs
          )
        ) {
          eventsWithSort.push({
            sortMs: tomorrowStartUtcMs + (allDay ? 0 : timeOfDayOffsetMs),
            item: {
              title,
              timeLabel: allDay ? "Cả ngày" : formatVietnamTimeHHMM(startAt),
              isTomorrow: true,
            },
          });
        }
      } else if (startAt >= todayStartUtcMs && startAt < twoDayEndUtcMs) {
        const isTomorrow = startAt >= tomorrowStartUtcMs;
        eventsWithSort.push({
          sortMs: startAt,
          item: {
            title,
            timeLabel: allDay ? "Cả ngày" : formatVietnamTimeHHMM(startAt),
            isTomorrow,
          },
        });
      }
    }
  }
  eventsWithSort.sort((a, b) => a.sortMs - b.sortMs);
  const events = eventsWithSort.slice(0, 8).map((entry) => entry.item);

  const checklistItems: DigestChecklistItem[] = [];
  if (notesSnap) {
    const sortedNotes = [...notesSnap.docs].sort((a, b) => {
      const aData = a.data() as Record<string, unknown>;
      const bData = b.data() as Record<string, unknown>;
      const aPinned = aData.pinned === true ? 1 : 0;
      const bPinned = bData.pinned === true ? 1 : 0;
      if (aPinned !== bPinned) return bPinned - aPinned;
      const aUpd = typeof aData.updatedAt === "number" ? aData.updatedAt : 0;
      const bUpd = typeof bData.updatedAt === "number" ? bData.updatedAt : 0;
      return bUpd - aUpd;
    });

    for (const noteSnap of sortedNotes) {
      if (checklistItems.length >= 6) break;
      const data = noteSnap.data() as Record<string, unknown>;
      const noteTitle =
        typeof data.title === "string" && data.title.trim()
          ? data.title.trim()
          : "Ghi chú";
      const content = typeof data.content === "string" ? data.content : "";
      const parsed = parseChecklistItems(content);
      for (const item of parsed) {
        if (!item.checked) {
          checklistItems.push({ text: item.text.slice(0, 140), noteTitle });
          if (checklistItems.length >= 6) break;
        }
      }
    }
  }

  // 2. Personal Projects
  const openTasksByProject = new Map<string, number>();
  if (tasksSnap) {
    for (const taskSnap of tasksSnap.docs) {
      const data = taskSnap.data() as Record<string, unknown>;
      const projectId =
        typeof data.projectId === "string" ? data.projectId : "";
      const column = typeof data.column === "string" ? data.column : "";
      if (projectId && column !== "done") {
        openTasksByProject.set(
          projectId,
          (openTasksByProject.get(projectId) ?? 0) + 1
        );
      }
    }
  }

  const projects: DigestProjectItem[] = [];
  if (projectsSnap) {
    for (const projSnap of projectsSnap.docs) {
      const data = projSnap.data() as Record<string, unknown>;
      const name = typeof data.name === "string" ? data.name.trim() : "";
      if (!name) continue;
      const targetDate =
        typeof data.targetDate === "number" && Number.isFinite(data.targetDate)
          ? data.targetDate
          : null;
      const daysLeft =
        targetDate !== null
          ? Math.ceil(
              (getVietnamStartOfDayUtcMs(targetDate) - todayStartUtcMs) /
                MS_PER_DAY
            )
          : null;
      projects.push({
        name,
        openTasks: openTasksByProject.get(projSnap.id) ?? 0,
        daysLeft,
        dueDateLabel:
          targetDate !== null ? formatVietnamShortDate(targetDate) : null,
      });
    }
  }
  projects.sort((a, b) => {
    if (a.daysLeft !== null && b.daysLeft !== null) {
      return a.daysLeft - b.daysLeft;
    }
    if (a.daysLeft !== null) return -1;
    if (b.daysLeft !== null) return 1;
    return b.openTasks - a.openTasks;
  });

  // 3. TOEIC SRS Summary
  const progressByWordId = new Map<string, { nextReviewAt: number }>();
  if (vocabProgressSnap) {
    for (const pSnap of vocabProgressSnap.docs) {
      const data = pSnap.data() as Record<string, unknown>;
      const nextReviewAt =
        typeof data.nextReviewAt === "number" &&
        Number.isFinite(data.nextReviewAt)
          ? data.nextReviewAt
          : 0;
      progressByWordId.set(pSnap.id, { nextReviewAt });
    }
  }

  const allWordIds = new Set<string>(TOEIC_STARTER_VOCAB.map((w) => w.id));
  if (customVocabSnap) {
    for (const cSnap of customVocabSnap.docs) {
      allWordIds.add(cSnap.id);
    }
  }

  let dueVocabCount = 0;
  for (const wordId of allWordIds) {
    const progress = progressByWordId.get(wordId);
    if (!progress || progress.nextReviewAt <= nowMs) {
      dueVocabCount += 1;
    }
  }

  let dueMistakeCount = 0;
  if (mistakesSnap) {
    for (const mSnap of mistakesSnap.docs) {
      const data = mSnap.data() as Record<string, unknown>;
      const status = typeof data.status === "string" ? data.status : "learning";
      const nextReviewAt =
        typeof data.nextReviewAt === "number" &&
        Number.isFinite(data.nextReviewAt)
          ? data.nextReviewAt
          : 0;
      if (status !== "mastered" && nextReviewAt <= nowMs) {
        dueMistakeCount += 1;
      }
    }
  }

  let latestScore: number | null = null;
  let latestScoreCreatedAt = -1;
  if (diagnosticsSnap) {
    for (const dSnap of diagnosticsSnap.docs) {
      const data = dSnap.data() as Record<string, unknown>;
      const source =
        typeof data.testSource === "string" ? data.testSource : "baseline";
      if (!isFullBandTestSource(source as never)) continue;
      const score =
        typeof data.estimatedScore === "number" &&
        Number.isFinite(data.estimatedScore)
          ? data.estimatedScore
          : null;
      const createdAt =
        typeof data.createdAt === "number" && Number.isFinite(data.createdAt)
          ? data.createdAt
          : 0;
      if (score !== null && createdAt >= latestScoreCreatedAt) {
        latestScore = score;
        latestScoreCreatedAt = createdAt;
      }
    }
  }

  const targetScore =
    typeof profileData?.toeicTargetScore === "number" &&
    Number.isFinite(profileData.toeicTargetScore)
      ? Math.max(450, Math.min(990, Math.round(profileData.toeicTargetScore)))
      : 750;

  return {
    recipientEmail: email,
    recipientName,
    dayKey: formatVietnamDayKey(nowMs),
    displayDateVi: formatVietnamDisplayDate(nowMs),
    sendHourVn: clampSendHourVn(prefs.sendHourVn),
    appUrl,
    includeCalendar: prefs.includeCalendar,
    includeProjects: prefs.includeProjects,
    includeToeic: prefs.includeToeic,
    events,
    checklistItems,
    projects: projects.slice(0, 4),
    toeic: {
      dueVocabCount,
      dueMistakeCount,
      latestScore,
      targetScore,
    },
  };
}

function jsonError(message: string, status: number, code: string): Response {
  return Response.json({ error: message, code }, { status });
}

function handleCaughtError(err: unknown): Response {
  if (err instanceof AuthError) {
    return jsonError(err.message, err.status, err.code);
  }
  if (err instanceof ResendConfigError) {
    return jsonError(err.message, err.status, err.code);
  }
  if (err instanceof ResendDeliveryError) {
    return jsonError(err.message, err.status, err.code);
  }
  return jsonError(
    "Đã xảy ra lỗi khi xử lý nhắc lịch qua email. Vui lòng thử lại sau.",
    500,
    "INTERNAL_ERROR"
  );
}

/**
 * GET /api/digest/preferences — reads current user's morning email digest settings.
 */
export async function handleGetDigestPreferencesRequest(
  req: Request,
  deps: DigestServerDeps = {}
): Promise<Response> {
  try {
    const verify = deps.verifyRequest ?? verifyAllowedRequest;
    const identity = await verify(req);
    const db = (deps.getDb ?? getAdminFirestore)();

    const snap = await db
      .collection(EMAIL_DIGEST_PREFS_COLLECTION)
      .doc(identity.uid)
      .get();

    const preferences = normalizeStoredPrefs(
      snap.exists ? (snap.data() as Record<string, unknown>) : undefined
    );

    return Response.json({
      email: identity.email,
      preferences,
      resendConfigured: isResendConfigured(),
      customDomainReady: isCustomSenderDomainConfigured(),
    });
  } catch (err) {
    return handleCaughtError(err);
  }
}

/**
 * PUT /api/digest/preferences — updates current user's morning email digest settings.
 */
export async function handleUpdateDigestPreferencesRequest(
  req: Request,
  deps: DigestServerDeps = {}
): Promise<Response> {
  try {
    const verify = deps.verifyRequest ?? verifyAllowedRequest;
    const identity = await verify(req);
    const db = (deps.getDb ?? getAdminFirestore)();
    const nowMs = (deps.now ?? Date.now)();

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return jsonError("Dữ liệu cấu hình không hợp lệ.", 400, "INVALID_BODY");
    }

    const parsed = updatePrefsSchema.safeParse(rawBody);
    if (!parsed.success) {
      return jsonError(
        "Thông tin bật/tắt nhắc lịch không hợp lệ.",
        400,
        "INVALID_BODY"
      );
    }

    const docRef = db
      .collection(EMAIL_DIGEST_PREFS_COLLECTION)
      .doc(identity.uid);
    const existingSnap = await docRef.get();
    const existingData = existingSnap.exists
      ? (existingSnap.data() as Record<string, unknown>)
      : undefined;
    const prev = normalizeStoredPrefs(existingData);
    const nextSendHourVn =
      parsed.data.sendHourVn !== undefined
        ? clampSendHourVn(parsed.data.sendHourVn)
        : prev.sendHourVn;

    const todayKey = formatVietnamDayKey(nowMs);
    const currentHourVn = getVietnamDateParts(nowMs).hour;
    const hourChangedOrNewlyEnabled =
      (parsed.data.enabled && !prev.enabled) ||
      nextSendHourVn !== prev.sendHourVn;

    let nextSkipDayKey: string | null = prev.skipDayKey ?? null;
    if (!parsed.data.enabled) {
      nextSkipDayKey = null;
    } else if (hourChangedOrNewlyEnabled) {
      // If user picks an hour that already passed today, start sending tomorrow
      // instead of firing unexpectedly at the next hourly tick tonight.
      nextSkipDayKey = nextSendHourVn <= currentHourVn ? todayKey : null;
    }

    const nextRun: "today" | "tomorrow" =
      nextSkipDayKey === todayKey || prev.lastSentDayKey === todayKey
        ? "tomorrow"
        : nextSendHourVn <= currentHourVn
          ? "tomorrow"
          : "today";

    const nextDoc: StoredDigestPrefDoc = {
      uid: identity.uid,
      email: normalizeEmail(identity.email),
      enabled: parsed.data.enabled,
      sendHourVn: nextSendHourVn,
      includeCalendar:
        parsed.data.includeCalendar !== undefined
          ? parsed.data.includeCalendar
          : prev.includeCalendar,
      includeProjects:
        parsed.data.includeProjects !== undefined
          ? parsed.data.includeProjects
          : prev.includeProjects,
      includeToeic:
        parsed.data.includeToeic !== undefined
          ? parsed.data.includeToeic
          : prev.includeToeic,
      lastSentDayKey: prev.lastSentDayKey,
      skipDayKey: nextSkipDayKey,
      updatedAt: nowMs,
      createdAt:
        typeof existingData?.createdAt === "number"
          ? existingData.createdAt
          : nowMs,
    };

    await docRef.set(nextDoc, { merge: true });

    return Response.json({
      email: identity.email,
      preferences: normalizeStoredPrefs(
        nextDoc as unknown as Record<string, unknown>
      ),
      nextRun,
      resendConfigured: isResendConfigured(),
      customDomainReady: isCustomSenderDomainConfigured(),
    });
  } catch (err) {
    return handleCaughtError(err);
  }
}

/**
 * POST /api/digest/send-test — sends an immediate sample morning digest to the signed-in user.
 */
export async function handleSendTestDigestRequest(
  req: Request,
  deps: DigestServerDeps = {}
): Promise<Response> {
  try {
    const verify = deps.verifyRequest ?? verifyAllowedRequest;
    const identity = await verify(req);
    const db = (deps.getDb ?? getAdminFirestore)();
    const sendEmail = deps.sendEmail ?? sendResendEmail;
    const nowMs = (deps.now ?? Date.now)();
    const todayKey = formatVietnamDayKey(nowMs);

    const docRef = db
      .collection(EMAIL_DIGEST_PREFS_COLLECTION)
      .doc(identity.uid);
    const snap = await docRef.get();
    const existingData = snap.exists
      ? (snap.data() as Record<string, unknown>)
      : undefined;
    const prefs = normalizeStoredPrefs(existingData);

    const dailyLimit = identity.isOwner
      ? OWNER_DAILY_TEST_LIMIT
      : MEMBER_DAILY_TEST_LIMIT;
    const prevCount =
      existingData?.testSentDayKey === todayKey &&
      typeof existingData?.testSentCount === "number"
        ? existingData.testSentCount
        : 0;

    if (prevCount >= dailyLimit) {
      return jsonError(
        `Bạn đã dùng hết ${dailyLimit} lượt gửi thử email hôm nay. Vui lòng thử lại vào ngày mai.`,
        429,
        "DIGEST_TEST_LIMIT_REACHED"
      );
    }

    const payload = await collectUserDailyDigest(
      db,
      identity.uid,
      identity.email,
      prefs,
      nowMs,
      deps.appUrl ?? APP_PUBLIC_URL
    );
    const testPayload: DailyDigestPayload = { ...payload, isTest: true };

    const result = await sendEmail({
      to: identity.email,
      subject: buildDailyDigestSubject(testPayload),
      html: renderDailyDigestHtml(testPayload),
      text: renderDailyDigestText(testPayload),
    });

    await docRef.set(
      {
        uid: identity.uid,
        email: normalizeEmail(identity.email),
        enabled: prefs.enabled,
        sendHourVn: prefs.sendHourVn,
        includeCalendar: prefs.includeCalendar,
        includeProjects: prefs.includeProjects,
        includeToeic: prefs.includeToeic,
        lastSentDayKey: prefs.lastSentDayKey,
        testSentDayKey: todayKey,
        testSentCount: prevCount + 1,
        updatedAt: nowMs,
      },
      { merge: true }
    );

    return Response.json({
      ok: true,
      sentTo: identity.email,
      emailId: result.id,
      remainingTestsToday: Math.max(0, dailyLimit - (prevCount + 1)),
    });
  } catch (err) {
    return handleCaughtError(err);
  }
}

function isValidCronAuthorization(req: Request, expectedSecret: string): boolean {
  const header = req.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  const provided = match?.[1]?.trim() ?? "";
  if (!provided || !expectedSecret) return false;

  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expectedSecret, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * GET /api/cron/daily-digest — Vercel scheduled cron endpoint (07:00 AM Vietnam time).
 */
export async function handleCronDailyDigestRequest(
  req: Request,
  deps: DigestServerDeps = {}
): Promise<Response> {
  const cronSecret = process.env.CRON_SECRET?.trim() ?? "";
  if (!cronSecret) {
    return jsonError(
      "CRON_SECRET is not configured on the server.",
      500,
      "CRON_SECRET_MISSING"
    );
  }

  if (!isValidCronAuthorization(req, cronSecret)) {
    return jsonError("Unauthorized cron invocation.", 401, "UNAUTHORIZED");
  }

  try {
    const db = (deps.getDb ?? getAdminFirestore)();
    const sendEmail = deps.sendEmail ?? sendResendEmail;
    const nowMs = (deps.now ?? Date.now)();
    const todayKey = formatVietnamDayKey(nowMs);
    const currentHourVn = getVietnamDateParts(nowMs).hour;

    const enabledSnap = await db
      .collection(EMAIL_DIGEST_PREFS_COLLECTION)
      .where("enabled", "==", true)
      .limit(CRON_MAX_USERS_PER_RUN)
      .get();

    let sent = 0;
    let skipped = 0;
    let failed = 0;

    for (const docSnap of enabledSnap.docs) {
      const raw = docSnap.data() as Record<string, unknown>;
      const uid =
        typeof raw.uid === "string" && raw.uid.trim()
          ? raw.uid.trim()
          : docSnap.id;
      const email =
        typeof raw.email === "string" ? normalizeEmail(raw.email) : "";
      const prefs = normalizeStoredPrefs(raw);

      if (
        !email ||
        prefs.lastSentDayKey === todayKey ||
        prefs.skipDayKey === todayKey ||
        currentHourVn < prefs.sendHourVn
      ) {
        skipped += 1;
        continue;
      }

      // Respect owner moderation blocklist in /allowlist/{emailLower}
      const allowSnap = await db.collection("allowlist").doc(email).get();
      if (allowSnap.exists && allowSnap.data()?.enabled === false) {
        skipped += 1;
        continue;
      }

      try {
        const payload = await collectUserDailyDigest(
          db,
          uid,
          email,
          prefs,
          nowMs,
          deps.appUrl ?? APP_PUBLIC_URL
        );
        await sendEmail({
          to: email,
          subject: buildDailyDigestSubject(payload),
          html: renderDailyDigestHtml(payload),
          text: renderDailyDigestText(payload),
        });
        await docSnap.ref.set(
          {
            lastSentDayKey: todayKey,
            skipDayKey: null,
            lastSentAt: nowMs,
            updatedAt: nowMs,
          },
          { merge: true }
        );
        sent += 1;
      } catch {
        failed += 1;
      }
    }

    return Response.json({
      ok: true,
      dayKey: todayKey,
      hourVn: currentHourVn,
      processed: enabledSnap.docs.length,
      sent,
      skipped,
      failed,
    });
  } catch (err) {
    return handleCaughtError(err);
  }
}
