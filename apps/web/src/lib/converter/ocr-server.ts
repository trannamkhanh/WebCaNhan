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

export const DEFAULT_OCR_MODEL = "gemini-3.5-flash-lite";
export const MAX_OCR_REQUEST_PAGES = 3;
export const MAX_OCR_PAGE_BASE64_CHARS = 2_600_000;
export const MAX_OCR_TOTAL_BASE64_CHARS = 3_400_000;

export type OcrImageMimeType = "image/jpeg" | "image/png" | "image/webp";

export interface OcrPageInput {
  mimeType: OcrImageMimeType;
  dataBase64: string;
  pageLabel?: string;
}

export type CreateOcrInteractionParams =
  Interactions.InteractionCreateParams.CreateModelInteractionParamsNonStreaming;

export interface OcrInteractionOutputLike {
  status?: string;
  errors?: Array<{ message?: string }>;
  output_text?: string;
  steps?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string }>;
  }>;
}

export type CreateOcrInteractionFn = (
  params: CreateOcrInteractionParams
) => Promise<OcrInteractionOutputLike>;

export interface OcrDeps {
  createInteraction?: CreateOcrInteractionFn;
  model?: string;
}

export interface OcrRouteDeps extends OcrDeps {
  verifyRequest?: (req: Request) => Promise<VerifiedUserIdentity>;
  consumeQuota?: (identity: VerifiedUserIdentity) => Promise<AiQuotaSnapshot>;
  refundQuota?: (identity: VerifiedUserIdentity) => Promise<void>;
}

/**
 * Structured error thrown by the server-side multimodal OCR service.
 */
export class OcrServiceError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "OcrServiceError";
    this.status = status;
    this.code = code;
  }
}

const ocrPageSchema = z.object({
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  dataBase64: z.string().trim().min(16).max(MAX_OCR_PAGE_BASE64_CHARS),
  pageLabel: z.string().trim().max(60).optional(),
});

const ocrRequestSchema = z
  .object({
    pages: z.array(ocrPageSchema).min(1).max(MAX_OCR_REQUEST_PAGES),
  })
  .refine(
    (data) =>
      data.pages.reduce((sum, page) => sum + page.dataBase64.length, 0) <=
      MAX_OCR_TOTAL_BASE64_CHARS,
    {
      message: "Tổng dung lượng lô ảnh gửi lên vượt quá giới hạn cho phép.",
    }
  );

function stripBase64DataUrlPrefix(raw: string): string {
  const trimmed = raw.trim();
  const match = /^data:image\/[a-z0-9.+-]+;base64,([\s\S]+)$/i.exec(trimmed);
  return match ? match[1].trim() : trimmed;
}

/**
 * Resolves the configured multimodal OCR model (env GEMINI_OCR_MODEL -> GEMINI_MODEL -> gemini-3.5-flash-lite).
 */
export function resolveOcrModel(): string {
  return (
    process.env.GEMINI_OCR_MODEL?.trim() ||
    process.env.GEMINI_MODEL?.trim() ||
    DEFAULT_OCR_MODEL
  );
}

function getCreateInteraction(deps?: OcrDeps): CreateOcrInteractionFn {
  if (deps?.createInteraction) {
    return deps.createInteraction;
  }
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new OcrServiceError(
      "Dịch vụ trích xuất văn bản trên máy chủ chưa được cấu hình đầy đủ.",
      500,
      "OCR_NOT_CONFIGURED"
    );
  }
  const client = new GoogleGenAI({ apiKey });
  return (params) => client.interactions.create(params);
}

function extractInteractionOcrText(interaction: OcrInteractionOutputLike): string {
  if (
    typeof interaction.output_text === "string" &&
    interaction.output_text.trim().length > 0
  ) {
    return interaction.output_text.trim();
  }

  const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
  const chunks: string[] = [];
  let sawModelOutputStep = false;
  for (const step of steps) {
    if (step?.type !== "model_output" || !Array.isArray(step.content)) {
      continue;
    }
    sawModelOutputStep = true;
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
    throw new OcrServiceError(
      "Dịch vụ trích xuất văn bản tạm thời không thể xử lý tài liệu này. Vui lòng thử lại.",
      503,
      "OCR_UNAVAILABLE"
    );
  }

  if (typeof interaction.output_text === "string" || sawModelOutputStep) {
    return "";
  }

  throw new OcrServiceError(
    "Không nhận được kết quả trích xuất văn bản hợp lệ. Vui lòng thử lại.",
    500,
    "INVALID_OCR_OUTPUT"
  );
}

function mapOcrError(err: unknown): OcrServiceError {
  if (err instanceof OcrServiceError) {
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
    return new OcrServiceError(
      "Hệ thống trích xuất chữ đang chạm giới hạn tần suất. Vui lòng đợi một lát rồi thử lại.",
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
    return new OcrServiceError(
      "Dịch vụ trích xuất văn bản đang tạm quá tải hoặc mất kết nối. Vui lòng thử lại sau ít phút.",
      503,
      "OCR_UNAVAILABLE"
    );
  }

  return new OcrServiceError(
    "Không thể trích xuất văn bản từ tài liệu lúc này. Vui lòng thử lại sau.",
    500,
    "OCR_REQUEST_FAILED"
  );
}

/**
 * Extracts text verbatim from 1..3 prepared page images via the Interactions API.
 */
export async function extractTextWithGeminiOcr(
  pages: OcrPageInput[],
  deps?: OcrDeps
): Promise<string> {
  if (!Array.isArray(pages) || pages.length === 0 || pages.length > MAX_OCR_REQUEST_PAGES) {
    throw new OcrServiceError(
      `Mỗi lượt xử lý chỉ nhận từ 1 đến ${MAX_OCR_REQUEST_PAGES} trang ảnh.`,
      400,
      "INVALID_REQUEST"
    );
  }

  const createInteraction = getCreateInteraction(deps);
  const model = deps?.model?.trim() || resolveOcrModel();

  const normalizedPages = pages.map((page, index) => {
    const cleanBase64 = stripBase64DataUrlPrefix(page.dataBase64);
    if (cleanBase64.length < 16) {
      throw new OcrServiceError(
        `Dữ liệu ảnh ở trang ${index + 1} không hợp lệ hoặc bị rỗng.`,
        400,
        "INVALID_REQUEST"
      );
    }
    return {
      mimeType: page.mimeType,
      dataBase64: cleanBase64,
      pageLabel: page.pageLabel?.trim() || `Trang ${index + 1}`,
    };
  });

  const pageLabelList = normalizedPages.map((p) => p.pageLabel).join(", ");
  const promptText =
    normalizedPages.length === 1
      ? `Hãy trích xuất nguyên văn toàn bộ chữ hiển thị trong trang ảnh sau (${pageLabelList}).`
      : `Hãy trích xuất nguyên văn toàn bộ chữ hiển thị trong ${normalizedPages.length} trang ảnh theo đúng thứ tự (${pageLabelList}), ngăn cách giữa các trang bằng một dòng trống.`;

  const imageParts = normalizedPages.map((page) => ({
    type: "image" as const,
    data: page.dataBase64,
    mime_type: page.mimeType,
  }));

  let response: OcrInteractionOutputLike;
  try {
    response = await createInteraction({
      model,
      store: false,
      system_instruction: [
        "Bạn là công cụ nhận dạng văn bản (OCR) chính xác cao cho tiếng Việt, tiếng Anh và tài liệu văn phòng.",
        "Hãy chép lại nguyên văn toàn bộ nội dung chữ nhìn thấy theo đúng thứ tự đọc tự nhiên từ trên xuống dưới, từ trái sang phải.",
        "Giữ chính xác dấu tiếng Việt, số liệu, ngày giờ, danh sách, tiêu đề (dùng # hoặc ## nếu là tiêu đề lớn rõ ràng) và bảng biểu (định dạng bảng Markdown gọn nếu có bảng).",
        "Tuyệt đối không bịa thêm nội dung không có trong ảnh, không tóm tắt, không thêm lời mở đầu hay giải thích.",
        "Nếu trang ảnh hoàn toàn trống không có chữ, trả về chuỗi rỗng.",
      ].join(" "),
      input: [
        {
          type: "text",
          text: promptText,
        },
        ...imageParts,
      ],
      generation_config: {
        max_output_tokens: 8192,
      },
    });
  } catch (err) {
    throw mapOcrError(err);
  }

  return extractInteractionOcrText(response);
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
    return "Dữ liệu ảnh gửi lên không hợp lệ.";
  }
  const pathJoined = issue.path.join(".");
  if (pathJoined === "pages" && issue.code === "too_big") {
    return `Mỗi lượt chỉ xử lý tối đa ${MAX_OCR_REQUEST_PAGES} trang ảnh.`;
  }
  if (pathJoined === "pages" && issue.code === "too_small") {
    return "Vui lòng gửi ít nhất 1 trang ảnh để trích xuất chữ.";
  }
  if (pathJoined.endsWith("mimeType")) {
    return "Chỉ hỗ trợ ảnh định dạng JPEG, PNG hoặc WEBP.";
  }
  if (pathJoined.endsWith("dataBase64")) {
    return "Dữ liệu ảnh không hợp lệ hoặc vượt quá dung lượng cho phép.";
  }
  if (pathJoined.endsWith("pageLabel")) {
    return "Nhãn trang không hợp lệ hoặc quá dài.";
  }
  if (issue.code === "custom" && issue.message) {
    return issue.message;
  }
  return "Dữ liệu ảnh gửi lên không hợp lệ.";
}

/**
 * Handles POST /api/converter/ocr with allowlist auth, Zod validation, and friendly Vietnamese errors.
 */
export async function handleOcrRequest(
  req: Request,
  deps?: OcrRouteDeps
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
        error: "Dữ liệu yêu cầu phải ở định dạng JSON hợp lệ.",
        code: "INVALID_REQUEST",
      },
      400
    );
  }

  const parsed = ocrRequestSchema.safeParse(rawBody);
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
    const text = await extractTextWithGeminiOcr(parsed.data.pages, deps);
    return new Response(
      JSON.stringify({
        text,
        pageCount: parsed.data.pages.length,
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          ...buildQuotaHeaders(quotaSnapshot),
        },
      }
    );
  } catch (err) {
    if (err instanceof OcrServiceError) {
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
        error: "Không thể trích xuất văn bản từ tài liệu lúc này.",
        code: "INTERNAL_ERROR",
      },
      500
    );
  }
}
