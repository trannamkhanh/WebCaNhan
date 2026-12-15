import { GoogleGenAI, type Interactions } from "@google/genai";
import { z } from "zod";
import {
  AiQuotaExceededError,
  buildQuotaHeaders,
  consumeDailyAiQuota,
  refundDailyAiQuota,
  type AiQuotaSnapshot,
} from "@/lib/ai/quota";
import {
  AuthError,
  verifyAllowedRequest,
  type VerifiedUserIdentity,
} from "@/lib/firebase/admin";
import {
  formatSummaryAsNoteMarkdown,
  stripChecklistAndBulletPrefix,
  type DocAssistLanguage,
  type DocAssistMode,
  type DocAssistResult,
  type DocPolishEditItem,
  type DocPolishResult,
  type DocPolishStyle,
  type DocSummaryGlossaryItem,
  type DocSummaryResult,
} from "@/lib/converter/doc-assistant-types";

export {
  formatSummaryAsNoteMarkdown,
  type DocAssistLanguage,
  type DocAssistMode,
  type DocAssistResult,
  type DocPolishEditItem,
  type DocPolishResult,
  type DocPolishStyle,
  type DocSummaryGlossaryItem,
  type DocSummaryResult,
};

export const DEFAULT_DOC_ASSIST_MODEL = "gemini-3.5-flash-lite";
export const MIN_DOC_ASSIST_INPUT_CHARS = 20;
export const MAX_DOC_ASSIST_INPUT_CHARS = 24_000;
export const MAX_DOC_ASSIST_TITLE_CHARS = 160;

export type DocAssistInput =
  | {
      mode: "summarize";
      text: string;
      title?: string;
      language?: DocAssistLanguage;
    }
  | {
      mode: "polish";
      text: string;
      style: DocPolishStyle;
    };

export type CreateDocAssistInteractionParams =
  Interactions.InteractionCreateParams.CreateModelInteractionParamsNonStreaming;

export interface DocAssistInteractionOutputLike {
  status?: string;
  errors?: Array<{ message?: string }>;
  output_text?: string;
  steps?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string }>;
  }>;
}

export type CreateDocAssistInteractionFn = (
  params: CreateDocAssistInteractionParams
) => Promise<DocAssistInteractionOutputLike>;

export interface DocAssistDeps {
  createInteraction?: CreateDocAssistInteractionFn;
  model?: string;
}

export interface DocAssistRouteDeps extends DocAssistDeps {
  verifyRequest?: (req: Request) => Promise<VerifiedUserIdentity>;
  consumeQuota?: (identity: VerifiedUserIdentity) => Promise<AiQuotaSnapshot>;
  refundQuota?: (identity: VerifiedUserIdentity) => Promise<void>;
}

/**
 * Structured error thrown by the server-side academic document assistant service.
 */
export class DocAssistServiceError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "DocAssistServiceError";
    this.status = status;
    this.code = code;
  }
}

const docAssistInputSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("summarize"),
    text: z
      .string()
      .trim()
      .min(MIN_DOC_ASSIST_INPUT_CHARS)
      .max(MAX_DOC_ASSIST_INPUT_CHARS),
    title: z.string().trim().max(MAX_DOC_ASSIST_TITLE_CHARS).optional(),
    language: z.enum(["vi", "en", "auto"]).optional(),
  }),
  z.object({
    mode: z.literal("polish"),
    text: z
      .string()
      .trim()
      .min(MIN_DOC_ASSIST_INPUT_CHARS)
      .max(MAX_DOC_ASSIST_INPUT_CHARS),
    style: z.enum(["academic_vi", "email_vi", "academic_en", "email_en"]),
  }),
]);

/**
 * Resolves the configured assistant model (`GEMINI_ASSIST_MODEL` -> `GEMINI_MODEL` -> `gemini-3.5-flash-lite`).
 */
export function resolveDocAssistModel(): string {
  return (
    process.env.GEMINI_ASSIST_MODEL?.trim() ||
    process.env.GEMINI_MODEL?.trim() ||
    DEFAULT_DOC_ASSIST_MODEL
  );
}

function getCreateInteraction(
  deps?: DocAssistDeps
): CreateDocAssistInteractionFn {
  if (deps?.createInteraction) {
    return deps.createInteraction;
  }
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new DocAssistServiceError(
      "Dịch vụ trợ lý tài liệu trên máy chủ chưa được cấu hình đầy đủ.",
      500,
      "ASSIST_NOT_CONFIGURED"
    );
  }
  const client = new GoogleGenAI({ apiKey });
  return (params) => client.interactions.create(params);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function tryParseObject(candidate: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(candidate);
    return isPlainRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function extractBalancedObjectSlice(
  text: string,
  startIndex: number
): string | null {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = startIndex; i < text.length; i += 1) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inString) {
      if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return text.slice(startIndex, i + 1);
      }
    }
  }
  return null;
}

/**
 * Parses a JSON object from raw model output, tolerating markdown fences and surrounding prose.
 */
export function parseModelJsonObject(
  rawText: string
): Record<string, unknown> | null {
  if (typeof rawText !== "string") {
    return null;
  }
  const trimmed = rawText.trim();
  if (!trimmed) {
    return null;
  }

  const direct = tryParseObject(trimmed);
  if (direct) {
    return direct;
  }

  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let fenceMatch: RegExpExecArray | null;
  while ((fenceMatch = fenceRegex.exec(trimmed)) !== null) {
    const fencedParsed = tryParseObject(fenceMatch[1].trim());
    if (fencedParsed) {
      return fencedParsed;
    }
  }

  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const outerParsed = tryParseObject(trimmed.slice(firstBrace, lastBrace + 1));
    if (outerParsed) {
      return outerParsed;
    }
  }

  let searchFrom = 0;
  while (searchFrom < trimmed.length) {
    const openIdx = trimmed.indexOf("{", searchFrom);
    if (openIdx === -1) {
      break;
    }
    const balanced = extractBalancedObjectSlice(trimmed, openIdx);
    if (balanced) {
      const parsed = tryParseObject(balanced);
      if (parsed) {
        return parsed;
      }
    }
    searchFrom = openIdx + 1;
  }

  return null;
}

function extractInteractionText(
  interaction: DocAssistInteractionOutputLike
): string {
  if (
    typeof interaction.output_text === "string" &&
    interaction.output_text.trim().length > 0
  ) {
    return interaction.output_text.trim();
  }

  const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
  const chunks: string[] = [];
  for (const step of steps) {
    if (step?.type !== "model_output" || !Array.isArray(step.content)) {
      continue;
    }
    for (const item of step.content) {
      if (item?.type === "text" && typeof item.text === "string") {
        chunks.push(item.text);
      }
    }
  }

  const combinedFromSteps = chunks.join("").trim();
  if (combinedFromSteps.length > 0) {
    return combinedFromSteps;
  }

  if (
    interaction.status === "failed" ||
    (Array.isArray(interaction.errors) && interaction.errors.length > 0)
  ) {
    throw new DocAssistServiceError(
      "Dịch vụ xử lý tài liệu tạm thời không thể hoàn tất yêu cầu này. Vui lòng thử lại.",
      503,
      "ASSIST_UNAVAILABLE"
    );
  }

  throw new DocAssistServiceError(
    "Không nhận được kết quả xử lý tài liệu hợp lệ. Vui lòng thử lại.",
    502,
    "INVALID_ASSIST_OUTPUT"
  );
}

function mapDocAssistError(err: unknown): DocAssistServiceError {
  if (err instanceof DocAssistServiceError) {
    return err;
  }

  const statusRaw =
    typeof err === "object" && err !== null
      ? ((err as { status?: unknown; statusCode?: unknown }).status ??
        (err as { statusCode?: unknown }).statusCode)
      : undefined;
  const status = typeof statusRaw === "number" ? statusRaw : undefined;

  const message =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : "";

  const isRateLimit =
    status === 429 ||
    /429|RESOURCE_EXHAUSTED|RATE_LIMIT|Too Many Requests|quota/i.test(message);

  if (isRateLimit) {
    return new DocAssistServiceError(
      "Hệ thống xử lý tài liệu đang chạm giới hạn tần suất. Vui lòng đợi một lát rồi thử lại.",
      429,
      "RATE_LIMITED"
    );
  }

  const isUnavailable =
    status === 503 ||
    status === 502 ||
    status === 504 ||
    /503|502|504|UNAVAILABLE|overloaded|timeout|timed out|ECONNREFUSED|ENOTFOUND|fetch failed/i.test(
      message
    );

  if (isUnavailable) {
    return new DocAssistServiceError(
      "Dịch vụ xử lý tài liệu đang tạm quá tải hoặc mất kết nối. Vui lòng thử lại sau ít phút.",
      503,
      "ASSIST_UNAVAILABLE"
    );
  }

  return new DocAssistServiceError(
    "Không thể xử lý tài liệu lúc này. Vui lòng thử lại sau.",
    500,
    "ASSIST_REQUEST_FAILED"
  );
}

function clampString(raw: unknown, maxLength: number): string {
  if (typeof raw !== "string") {
    return "";
  }
  return raw.trim().slice(0, maxLength).trim();
}

function normalizeSummaryResult(
  obj: Record<string, unknown>,
  fallbackTitle?: string
): DocSummaryResult {
  const overview = clampString(obj.overview, 2000);
  if (!overview) {
    throw new DocAssistServiceError(
      "Kết quả tóm tắt chưa đầy đủ nội dung. Vui lòng thử lại.",
      502,
      "INVALID_ASSIST_OUTPUT"
    );
  }

  const rawTitle = clampString(obj.title, 140);
  const title =
    rawTitle ||
    clampString(fallbackTitle, 140) ||
    "Tóm tắt tài liệu";

  const keyPoints: string[] = [];
  if (Array.isArray(obj.keyPoints)) {
    for (const item of obj.keyPoints) {
      if (typeof item !== "string") continue;
      const cleaned = stripChecklistAndBulletPrefix(item)
        .slice(0, 300)
        .trim();
      if (!cleaned) continue;
      keyPoints.push(cleaned);
      if (keyPoints.length >= 8) break;
    }
  }

  const actionItems: string[] = [];
  if (Array.isArray(obj.actionItems)) {
    for (const item of obj.actionItems) {
      if (typeof item !== "string") continue;
      const cleaned = stripChecklistAndBulletPrefix(item)
        .slice(0, 220)
        .trim();
      if (!cleaned) continue;
      actionItems.push(cleaned);
      if (actionItems.length >= 8) break;
    }
  }

  const glossary: DocSummaryGlossaryItem[] = [];
  const seenTerms = new Set<string>();
  if (Array.isArray(obj.glossary)) {
    for (const item of obj.glossary) {
      if (!isPlainRecord(item)) continue;
      const term = clampString(item.term, 120);
      const meaningVi = clampString(item.meaningVi, 300);
      if (!term || !meaningVi) continue;
      const key = term.toLowerCase();
      if (seenTerms.has(key)) continue;
      seenTerms.add(key);
      glossary.push({ term, meaningVi });
      if (glossary.length >= 10) break;
    }
  }

  return {
    mode: "summarize",
    title,
    overview,
    keyPoints,
    actionItems,
    glossary,
  };
}

function normalizePolishResult(obj: Record<string, unknown>): DocPolishResult {
  const revisedText = clampString(obj.revisedText, 26_000);
  const summaryVi = clampString(obj.summaryVi, 800);

  if (!revisedText || !summaryVi) {
    throw new DocAssistServiceError(
      "Không nhận được bản hiệu chỉnh đầy đủ cho tài liệu này. Vui lòng thử lại.",
      502,
      "INVALID_ASSIST_OUTPUT"
    );
  }

  const edits: DocPolishEditItem[] = [];
  if (Array.isArray(obj.edits)) {
    for (const item of obj.edits) {
      if (!isPlainRecord(item)) continue;
      const original = clampString(item.original, 400);
      const improved = clampString(item.improved, 400);
      const reasonVi = clampString(item.reasonVi, 300);
      if (!original || !improved || !reasonVi) continue;
      edits.push({ original, improved, reasonVi });
      if (edits.length >= 8) break;
    }
  }

  return {
    mode: "polish",
    revisedText,
    summaryVi,
    edits,
  };
}

const POLISH_STYLE_INSTRUCTIONS: Record<DocPolishStyle, string> = {
  academic_vi:
    "Hiệu chỉnh văn bản thành báo cáo học thuật / đồ án tốt nghiệp tiếng Việt chuẩn mực, khách quan, mạch lạc, thuật ngữ nhất quán.",
  email_vi:
    "Hiệu chỉnh văn bản thành email công việc / gửi giảng viên hướng dẫn bằng tiếng Việt lịch sự, súc tích, rõ mục đích và dễ đọc.",
  academic_en:
    "Polish the text into formal, concise academic English suitable for technical reports, documentation, or capstone papers.",
  email_en:
    "Polish the text into a clear, polite, professional English email suitable for engineering teams, mentors, or advisors.",
};

function buildPromptSpec(payload: DocAssistInput): {
  systemInstruction: string;
  inputPrompt: string;
} {
  if (payload.mode === "summarize") {
    const languageHint =
      payload.language === "en"
        ? "Ngôn ngữ tài liệu gốc: tiếng Anh."
        : payload.language === "vi"
          ? "Ngôn ngữ tài liệu gốc: tiếng Việt."
          : "Tự động nhận diện ngôn ngữ tài liệu gốc.";

    const titleHint = payload.title?.trim()
      ? `Tiêu đề gợi ý từ tên tài liệu: "${payload.title.trim()}"`
      : "Không có tiêu đề gợi ý.";

    return {
      systemInstruction: [
        "Bạn là trợ lý tóm tắt tài liệu học thuật và kỹ thuật dành cho sinh viên CNTT.",
        "Trả về DUY NHẤT một đối tượng JSON hợp lệ (không kèm văn bản giải thích bên ngoài) theo đúng cấu trúc:",
        '{"title": string, "overview": string, "keyPoints": string[], "actionItems": string[], "glossary": [{"term": string, "meaningVi": string}]}',
        "Viết title (<=140 ký tự), overview (<=2000 ký tự), keyPoints (tối đa 8 ý, mỗi ý <=300 ký tự), actionItems (tối đa 8 việc cụ thể không kèm dấu '- [ ]', mỗi việc <=220 ký tự, trả [] nếu không có), và glossary (tối đa 10 thuật ngữ) bằng tiếng Việt tự nhiên, rõ ràng.",
        "Với glossary, giữ nguyên thuật ngữ tiếng Anh hoặc thuật ngữ chuyên ngành gốc ở trường term (<=120 ký tự) và giải nghĩa ngắn gọn bằng tiếng Việt ở meaningVi (<=300 ký tự).",
        "Tuyệt đối chỉ bám sát nội dung có trong tài liệu nguồn, không bịa thêm số liệu, ngày tháng hoặc kết luận không có trong văn bản.",
      ].join(" "),
      inputPrompt: `${languageHint}\n${titleHint}\n\nNội dung tài liệu:\n"""\n${payload.text.trim()}\n"""`,
    };
  }

  return {
    systemInstruction: [
      "Bạn là biên tập viên chuyên nghiệp hỗ trợ soát lỗi và nâng cấp văn phong tài liệu học thuật, báo cáo và email.",
      POLISH_STYLE_INSTRUCTIONS[payload.style],
      "Bảo toàn tuyệt đối mọi số liệu, tên riêng, ngày tháng, thuật ngữ định danh và sự kiện gốc; tuyệt đối không tự bịa thêm thông tin mới.",
      "Trả về DUY NHẤT một đối tượng JSON hợp lệ (không kèm văn bản giải thích bên ngoài) theo đúng cấu trúc:",
      '{"revisedText": string, "summaryVi": string, "edits": [{"original": string, "improved": string, "reasonVi": string}]}',
      "Trường summaryVi (<=800 ký tự) và reasonVi (<=300 ký tự) phải viết bằng tiếng Việt tự nhiên; tối đa 8 mục edits tiêu biểu.",
    ].join(" "),
    inputPrompt: `Văn bản cần hiệu chỉnh:\n"""\n${payload.text.trim()}\n"""`,
  };
}

/**
 * Runs structured summarization or style polishing via the Interactions API.
 */
export async function runDocAssistWithGemini(
  payload: DocAssistInput,
  deps?: DocAssistDeps
): Promise<DocAssistResult> {
  const parsed = docAssistInputSchema.safeParse(payload);
  if (!parsed.success) {
    throw new DocAssistServiceError(
      formatValidationErrorVi(parsed.error.issues[0]),
      400,
      "INVALID_REQUEST"
    );
  }

  const createInteraction = getCreateInteraction(deps);
  const model = deps?.model?.trim() || resolveDocAssistModel();
  const { systemInstruction, inputPrompt } = buildPromptSpec(parsed.data);

  let response: DocAssistInteractionOutputLike;
  try {
    response = await createInteraction({
      model,
      store: false,
      system_instruction: systemInstruction,
      input: inputPrompt,
      generation_config: {
        max_output_tokens: parsed.data.mode === "polish" ? 16_384 : 4096,
      },
    });
  } catch (err) {
    throw mapDocAssistError(err);
  }

  const rawText = extractInteractionText(response);
  const parsedObject = parseModelJsonObject(rawText);
  if (!parsedObject) {
    throw new DocAssistServiceError(
      "Không thể phân tích kết quả xử lý tài liệu. Vui lòng thử lại.",
      502,
      "INVALID_ASSIST_OUTPUT"
    );
  }

  if (parsed.data.mode === "summarize") {
    return normalizeSummaryResult(parsedObject, parsed.data.title);
  }
  return normalizePolishResult(parsedObject);
}

function jsonNoStoreResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

function formatValidationErrorVi(issue: z.ZodIssue | undefined): string {
  if (!issue) {
    return "Dữ liệu tài liệu gửi lên không hợp lệ.";
  }

  const pathJoined = issue.path.join(".");
  if (issue.code === "invalid_union" || pathJoined === "mode") {
    return "Chế độ xử lý tài liệu không hợp lệ.";
  }
  if (pathJoined === "text") {
    if (issue.code === "too_small") {
      return `Vui lòng nhập ít nhất ${MIN_DOC_ASSIST_INPUT_CHARS} ký tự để xử lý.`;
    }
    if (issue.code === "too_big") {
      return `Nội dung tài liệu không được vượt quá ${MAX_DOC_ASSIST_INPUT_CHARS.toLocaleString("vi-VN")} ký tự.`;
    }
    return "Vui lòng cung cấp nội dung văn bản hợp lệ.";
  }
  if (pathJoined === "title") {
    return `Tiêu đề tài liệu tối đa ${MAX_DOC_ASSIST_TITLE_CHARS} ký tự.`;
  }
  if (pathJoined === "language") {
    return "Ngôn ngữ tài liệu không hợp lệ.";
  }
  if (pathJoined === "style") {
    return "Phong cách hiệu chỉnh không hợp lệ.";
  }
  return "Dữ liệu tài liệu gửi lên không hợp lệ.";
}

/**
 * Handles POST /api/converter/assist with allowlist auth, Zod validation, and friendly Vietnamese errors.
 */
export async function handleDocAssistRequest(
  req: Request,
  deps?: DocAssistRouteDeps
): Promise<Response> {
  const verifyRequest = deps?.verifyRequest ?? verifyAllowedRequest;
  let identity: VerifiedUserIdentity;
  try {
    identity = await verifyRequest(req);
  } catch (err) {
    if (err instanceof AuthError) {
      return jsonNoStoreResponse(
        { error: err.message, code: err.code },
        err.status
      );
    }
    return jsonNoStoreResponse(
      {
        error: "Không thể xác minh tài khoản truy cập lúc này.",
        code: "INTERNAL_ERROR",
      },
      500
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return jsonNoStoreResponse(
      {
        error: "Dữ liệu yêu cầu không đúng định dạng hợp lệ.",
        code: "INVALID_REQUEST",
      },
      400
    );
  }

  if (!isPlainRecord(rawBody)) {
    return jsonNoStoreResponse(
      {
        error: "Dữ liệu tài liệu gửi lên không hợp lệ.",
        code: "INVALID_REQUEST",
      },
      400
    );
  }

  const parsed = docAssistInputSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonNoStoreResponse(
      {
        error: formatValidationErrorVi(parsed.error.issues[0]),
        code: "INVALID_REQUEST",
      },
      400
    );
  }

  let quotaSnapshot: AiQuotaSnapshot | null = null;
  let shouldRefund = false;
  if (deps?.consumeQuota || !deps?.verifyRequest) {
    const consume =
      deps?.consumeQuota ?? ((user) => consumeDailyAiQuota(user, "ai"));
    try {
      quotaSnapshot = await consume(identity);
      shouldRefund = !quotaSnapshot.unlimited;
    } catch (err) {
      if (err instanceof AiQuotaExceededError) {
        return new Response(
          JSON.stringify({
            error: err.message,
            code: err.code,
            quota: err.snapshot,
          }),
          {
            status: err.status,
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": "no-store",
              ...buildQuotaHeaders(err.snapshot),
            },
          }
        );
      }
      return jsonNoStoreResponse(
        {
          error: "Không thể kiểm tra lượt AI hôm nay. Vui lòng thử lại.",
          code: "INTERNAL_ERROR",
        },
        500
      );
    }
  }

  const refundIfNeeded = async () => {
    if (!shouldRefund) return;
    const refund =
      deps?.refundQuota ?? ((user) => refundDailyAiQuota(user, "ai"));
    await refund(identity);
  };

  try {
    const result = await runDocAssistWithGemini(parsed.data, deps);
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        ...buildQuotaHeaders(quotaSnapshot),
      },
    });
  } catch (err) {
    if (err instanceof DocAssistServiceError) {
      if (err.status >= 500) {
        await refundIfNeeded();
      }
      return jsonNoStoreResponse(
        { error: err.message, code: err.code },
        err.status
      );
    }
    await refundIfNeeded();
    return jsonNoStoreResponse(
      {
        error: "Không thể xử lý tài liệu lúc này.",
        code: "INTERNAL_ERROR",
      },
      500
    );
  }
}
