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
  DIAGNOSTIC_SKILLS,
  SKILL_LABELS_VI,
  type GradedDiagnostic,
} from "@/lib/toeic/scoring";
import type {
  DiagnosticQuestion,
  DiagnosticReport,
  DiagnosticSkill,
  ToeicAccent,
  VocabTier,
} from "@/types/domain";

export const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";

export type GenerateTestMode = "diagnostic_16" | "weakness_10" | "mock_batch_20";

export interface GenerateTestOptions {
  mode?: GenerateTestMode;
  focusSkill?: DiagnosticSkill;
  focusSubtopic?: string;
  batchIndex?: 1 | 2;
}

const ACCENT_ROTATION: readonly ToeicAccent[] = ["US", "UK", "AU", "CA"];

export type CreateModelInteractionParams =
  Interactions.InteractionCreateParams.CreateModelInteractionParamsNonStreaming;

export interface InteractionOutputLike {
  output_text?: string;
  steps?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string }>;
  }>;
}

export type CreateInteractionFn = (
  params: CreateModelInteractionParams
) => Promise<InteractionOutputLike>;

/**
 * Structured error thrown by the server-side Gemini coaching and test generation service.
 */
export class GeminiServiceError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "GeminiServiceError";
    this.status = status;
    this.code = code;
  }
}

export interface AnalyzeGeminiInput {
  targetScore: number;
  graded: GradedDiagnostic;
  previousScore: number | null;
}

export interface GeminiDeps {
  createInteraction?: CreateInteractionFn;
  model?: string;
}

export interface ToeicRouteDeps extends GeminiDeps {
  verifyRequest?: (req: Request) => Promise<VerifiedUserIdentity>;
  consumeQuota?: (identity: VerifiedUserIdentity) => Promise<AiQuotaSnapshot>;
  refundQuota?: (identity: VerifiedUserIdentity) => Promise<void>;
}

const VALID_TIERS = [450, 600, 750, 900] as const;

const tierSchema = z
  .number()
  .int()
  .refine((val): val is VocabTier =>
    (VALID_TIERS as readonly number[]).includes(val)
  );

const skillSchema = z.enum(["listening", "grammar", "vocabulary", "reading"]);
const accentSchema = z.enum(["US", "UK", "AU", "CA"]);

const reportSchema = z.object({
  estimatedScore: z.number().finite().min(0).max(990),
  overallSummary: z.string().trim().min(1).max(5000),
  strengths: z.array(z.string().trim().min(1).max(300)).min(1).max(20),
  weaknesses: z.array(z.string().trim().min(1).max(300)).min(1).max(20),
  studyPlan: z
    .array(
      z.object({
        week: z.number().int().min(1).max(12),
        title: z.string().trim().min(1).max(200),
        focus: z.string().trim().min(1).max(200),
        dailyMinutes: z.number().int().min(5).max(300),
        actions: z.array(z.string().trim().min(1).max(300)).min(1).max(8),
      })
    )
    .min(1)
    .max(12),
  recommendedTier: tierSchema,
  recommendedFocus: skillSchema,
});

const generatedQuestionSchema = z.object({
  id: z.string().trim().min(1).max(128),
  skill: skillSchema,
  subtopic: z.string().trim().min(1).max(160),
  prompt: z.string().trim().min(1).max(1000),
  passage: z
    .string()
    .trim()
    .max(4000)
    .nullish()
    .transform((val) => val ?? undefined),
  audioScript: z
    .string()
    .trim()
    .max(3000)
    .nullish()
    .transform((val) => val ?? undefined),
  accent: z
    .union([accentSchema, z.literal(""), z.null()])
    .optional()
    .transform((val) =>
      val === "US" || val === "UK" || val === "AU" || val === "CA"
        ? val
        : undefined
    ),
  options: z
    .tuple([
      z.string().trim().min(1).max(400),
      z.string().trim().min(1).max(400),
      z.string().trim().min(1).max(400),
      z.string().trim().min(1).max(400),
    ])
    .refine((opts) => new Set(opts).size === 4, {
      message: "All 4 options must be distinct.",
    }),
  correctIndex: z.number().int().min(0).max(3),
  explanationVi: z.string().trim().min(1).max(1200),
});

const REPORT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "estimatedScore",
    "overallSummary",
    "strengths",
    "weaknesses",
    "studyPlan",
    "recommendedTier",
    "recommendedFocus",
  ],
  properties: {
    estimatedScore: { type: "number" },
    overallSummary: { type: "string" },
    strengths: { type: "array", items: { type: "string" } },
    weaknesses: { type: "array", items: { type: "string" } },
    studyPlan: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["week", "title", "focus", "dailyMinutes", "actions"],
        properties: {
          week: { type: "integer" },
          title: { type: "string" },
          focus: { type: "string" },
          dailyMinutes: { type: "integer" },
          actions: { type: "array", items: { type: "string" } },
        },
      },
    },
    recommendedTier: { type: "integer", enum: [450, 600, 750, 900] },
    recommendedFocus: {
      type: "string",
      enum: ["listening", "grammar", "vocabulary", "reading"],
    },
  },
} as const;

const GENERATED_TEST_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["questions"],
  properties: {
    questions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "id",
          "skill",
          "subtopic",
          "prompt",
          "options",
          "correctIndex",
          "explanationVi",
        ],
        properties: {
          id: { type: "string" },
          skill: {
            type: "string",
            enum: ["listening", "grammar", "vocabulary", "reading"],
          },
          subtopic: { type: "string" },
          prompt: { type: "string" },
          passage: { type: "string" },
          audioScript: { type: "string" },
          accent: { type: "string", enum: ["US", "UK", "AU", "CA"] },
          options: { type: "array", items: { type: "string" } },
          correctIndex: { type: "integer" },
          explanationVi: { type: "string" },
        },
      },
    },
  },
} as const;

const analyzeRequestSchema = z.object({
  targetScore: z.number().finite().min(450).max(990),
  previousScore: z
    .number()
    .finite()
    .min(0)
    .max(990)
    .nullable()
    .optional()
    .default(null),
  graded: z
    .object({
      totalCorrect: z.number().int().min(0).max(200),
      totalQuestions: z.number().int().min(1).max(200),
      estimatedScore: z.number().finite().min(0).max(990),
      skillScores: z.object({
        listening: z
          .object({
            correct: z.number().int().min(0).max(200),
            total: z.number().int().min(0).max(200),
          })
          .refine((s) => s.correct <= s.total),
        grammar: z
          .object({
            correct: z.number().int().min(0).max(200),
            total: z.number().int().min(0).max(200),
          })
          .refine((s) => s.correct <= s.total),
        vocabulary: z
          .object({
            correct: z.number().int().min(0).max(200),
            total: z.number().int().min(0).max(200),
          })
          .refine((s) => s.correct <= s.total),
        reading: z
          .object({
            correct: z.number().int().min(0).max(200),
            total: z.number().int().min(0).max(200),
          })
          .refine((s) => s.correct <= s.total),
      }),
      missedItems: z
        .array(
          z.object({
            questionId: z.string().trim().min(1).max(128),
            skill: skillSchema,
            subtopic: z.string().trim().min(1).max(200),
            chosen: z.number().int().min(0).max(3).nullable(),
            correct: z.number().int().min(0).max(3),
          })
        )
        .max(50),
    })
    .refine((g) => g.totalCorrect <= g.totalQuestions),
});

const generateModeSchema = z.enum([
  "diagnostic_16",
  "weakness_10",
  "mock_batch_20",
]);

const generateRequestSchema = z
  .object({
    targetScore: z.number().finite().min(450).max(990),
    mode: generateModeSchema.optional().default("diagnostic_16"),
    focusSkill: skillSchema.optional(),
    focusSubtopic: z
      .string()
      .trim()
      .max(160)
      .nullish()
      .transform((val) => (val && val.length > 0 ? val : undefined)),
    batchIndex: z.union([z.literal(1), z.literal(2)]).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.mode === "weakness_10" && !val.focusSkill) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["focusSkill"],
        message: "Vui lòng chọn kỹ năng trọng tâm khi tạo bài luyện điểm yếu.",
      });
    }
  });

/**
 * Resolves the configured Gemini Interactions API model (defaulting to gemini-4-hydrogen).
 */
export function resolveGeminiModel(): string {
  const configured = process.env.GEMINI_MODEL?.trim();
  return configured || DEFAULT_GEMINI_MODEL;
}

/**
 * Strips optional ```json ... ``` markdown fences around JSON payloads.
 */
export function stripMarkdownFences(rawText: string): string {
  const trimmed = rawText.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (match) {
    return match[1].trim();
  }
  return trimmed;
}

function extractInteractionText(interaction: InteractionOutputLike): string {
  if (
    typeof interaction.output_text === "string" &&
    interaction.output_text.trim()
  ) {
    return interaction.output_text;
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

  return chunks.join("");
}

function getCreateInteraction(deps?: GeminiDeps): CreateInteractionFn {
  if (deps?.createInteraction) {
    return deps.createInteraction;
  }
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiServiceError(
      "Dịch vụ phân tích chưa được cấu hình khóa API.",
      500,
      "GEMINI_NOT_CONFIGURED"
    );
  }
  const client = new GoogleGenAI({ apiKey });
  return (params) => client.interactions.create(params);
}

function mapGeminiError(err: unknown): GeminiServiceError {
  if (err instanceof GeminiServiceError) {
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
        : "Unknown Gemini error";

  const isRateLimit =
    status === 429 ||
    /429|RESOURCE_EXHAUSTED|RATE_LIMIT|Too Many Requests|quota/i.test(message);

  if (isRateLimit) {
    return new GeminiServiceError(
      "Hệ thống phân tích đang chạm giới hạn tần suất miễn phí. Điểm bài làm đã được lưu, vui lòng thử phân tích lại sau ít phút.",
      429,
      "RATE_LIMITED"
    );
  }

  return new GeminiServiceError(
    "Không thể kết nối dịch vụ phân tích năng lực lúc này. Vui lòng thử lại sau.",
    500,
    "GEMINI_REQUEST_FAILED"
  );
}

/**
 * Validates and parses a JSON string into a strict Firestore-compatible DiagnosticReport.
 */
export function parseGeminiReportJson(rawText: string): DiagnosticReport {
  const cleaned = stripMarkdownFences(rawText);
  if (!cleaned) {
    throw new GeminiServiceError(
      "Phản hồi phân tích trống hoặc không hợp lệ.",
      500,
      "INVALID_AI_OUTPUT"
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(cleaned);
  } catch {
    throw new GeminiServiceError(
      "Phản hồi phân tích không đúng định dạng JSON.",
      500,
      "INVALID_AI_OUTPUT"
    );
  }

  const result = reportSchema.safeParse(parsedJson);
  if (!result.success) {
    throw new GeminiServiceError(
      "Cấu trúc báo cáo phân tích không đạt kiểm tra hợp lệ.",
      500,
      "INVALID_AI_OUTPUT"
    );
  }

  return {
    estimatedScore: Math.max(
      0,
      Math.min(990, Math.round(result.data.estimatedScore))
    ),
    overallSummary: result.data.overallSummary,
    strengths: result.data.strengths,
    weaknesses: result.data.weaknesses,
    studyPlan: result.data.studyPlan,
    recommendedTier: result.data.recommendedTier,
    recommendedFocus: result.data.recommendedFocus,
  };
}

/**
 * Validates and parses a JSON string into balanced TOEIC questions for diagnostic_16,
 * weakness_10, or mock_batch_20 test modes.
 */
export function parseGeneratedTestJson(
  rawText: string,
  mode: GenerateTestMode = "diagnostic_16",
  expectedFocusSkill?: DiagnosticSkill
): DiagnosticQuestion[] {
  if (mode === "weakness_10" && !expectedFocusSkill) {
    throw new GeminiServiceError(
      "Vui lòng chọn kỹ năng trọng tâm cho bài luyện điểm yếu.",
      400,
      "INVALID_REQUEST"
    );
  }

  const cleaned = stripMarkdownFences(rawText);
  if (!cleaned) {
    throw new GeminiServiceError(
      "Đề kiểm tra tạo mới trống hoặc không hợp lệ.",
      500,
      "INVALID_AI_OUTPUT"
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(cleaned);
  } catch {
    throw new GeminiServiceError(
      "Đề kiểm tra tạo mới không đúng định dạng JSON.",
      500,
      "INVALID_AI_OUTPUT"
    );
  }

  const candidateArray =
    Array.isArray(parsedJson)
      ? parsedJson
      : typeof parsedJson === "object" &&
          parsedJson !== null &&
          Array.isArray((parsedJson as { questions?: unknown }).questions)
        ? (parsedJson as { questions: unknown[] }).questions
        : null;

  if (!candidateArray) {
    throw new GeminiServiceError(
      "Đề kiểm tra thiếu danh sách câu hỏi.",
      500,
      "INVALID_AI_OUTPUT"
    );
  }

  const expectedTotal =
    mode === "weakness_10" ? 10 : mode === "mock_batch_20" ? 20 : 16;

  const validated = z
    .array(generatedQuestionSchema)
    .length(expectedTotal)
    .safeParse(candidateArray);

  if (!validated.success) {
    throw new GeminiServiceError(
      `Đề kiểm tra không đủ ${expectedTotal} câu hoặc sai cấu trúc đáp án.`,
      500,
      "INVALID_AI_OUTPUT"
    );
  }

  const skillCounts: Record<DiagnosticSkill, number> = {
    listening: 0,
    grammar: 0,
    vocabulary: 0,
    reading: 0,
  };
  const seenIds = new Set<string>();
  let listeningIdx = 0;

  const normalized: DiagnosticQuestion[] = [];
  for (const item of validated.data) {
    if (seenIds.has(item.id)) {
      throw new GeminiServiceError(
        "Đề kiểm tra có mã câu hỏi bị trùng.",
        500,
        "INVALID_AI_OUTPUT"
      );
    }
    seenIds.add(item.id);

    if (mode === "weakness_10" && expectedFocusSkill && item.skill !== expectedFocusSkill) {
      throw new GeminiServiceError(
        `Bài luyện điểm yếu phải gồm đủ 10 câu thuộc kỹ năng ${SKILL_LABELS_VI[expectedFocusSkill]}.`,
        500,
        "INVALID_AI_OUTPUT"
      );
    }

    skillCounts[item.skill] += 1;

    let resolvedAccent: ToeicAccent | undefined;
    if (item.skill === "listening") {
      if (!item.audioScript?.trim()) {
        throw new GeminiServiceError(
          "Câu nghe tạo mới thiếu nội dung lời thoại để phát âm thanh.",
          500,
          "INVALID_AI_OUTPUT"
        );
      }
      resolvedAccent =
        item.accent ?? ACCENT_ROTATION[listeningIdx % ACCENT_ROTATION.length];
      listeningIdx += 1;
    }

    normalized.push({
      id: item.id,
      skill: item.skill,
      subtopic: item.subtopic,
      prompt: item.prompt,
      ...(item.passage?.trim() ? { passage: item.passage.trim() } : {}),
      ...(item.audioScript?.trim()
        ? { audioScript: item.audioScript.trim() }
        : {}),
      ...(resolvedAccent ? { accent: resolvedAccent } : {}),
      options: item.options,
      correctIndex: item.correctIndex,
      explanationVi: item.explanationVi,
    });
  }

  if (mode === "diagnostic_16" || mode === "mock_batch_20") {
    const perSkillTarget = mode === "mock_batch_20" ? 5 : 4;
    for (const skill of DIAGNOSTIC_SKILLS) {
      if (skillCounts[skill] !== perSkillTarget) {
        throw new GeminiServiceError(
          `Đề kiểm tra phải có đúng ${perSkillTarget} câu cho mỗi kỹ năng (thiếu/thừa ở ${SKILL_LABELS_VI[skill]}).`,
          500,
          "INVALID_AI_OUTPUT"
        );
      }
    }
  }

  return normalized;
}

/**
 * Generates a structured Vietnamese TOEIC diagnostic coaching report via @google/genai Interactions API.
 */
export async function analyzeWithGemini(
  input: AnalyzeGeminiInput,
  deps?: GeminiDeps
): Promise<DiagnosticReport> {
  const createInteraction = getCreateInteraction(deps);
  const model = deps?.model?.trim() || resolveGeminiModel();

  const summaryPayload = {
    targetScore: input.targetScore,
    previousScore: input.previousScore,
    estimatedScore: input.graded.estimatedScore,
    totalCorrect: input.graded.totalCorrect,
    totalQuestions: input.graded.totalQuestions,
    skillScores: input.graded.skillScores,
    missedItems: input.graded.missedItems,
  };

  const questionCount =
    Number.isFinite(input.graded.totalQuestions) &&
    input.graded.totalQuestions > 0
      ? Math.round(input.graded.totalQuestions)
      : 16;

  let response: InteractionOutputLike;
  try {
    response = await createInteraction({
      model,
      store: false,
      system_instruction: [
        "Bạn là chuyên gia huấn luyện TOEIC thực tế và súc tích.",
        `Hãy phân tích kết quả bài kiểm tra ${questionCount} câu và trả về duy nhất một đối tượng JSON hợp lệ bằng tiếng Việt tự nhiên.`,
        "Không dùng emoji, không nhắc tên model hay công nghệ nội bộ.",
        "Anchor estimatedScore gần với điểm chấm tất định đầu vào (0..990).",
        "studyPlan phải gồm đúng 4 tuần (week 1..4) với hành động cụ thể.",
        "recommendedTier bắt buộc là một trong các số: 450, 600, 750, 900.",
        "recommendedFocus bắt buộc là một trong: listening, grammar, vocabulary, reading.",
      ].join(" "),
      input: `Hãy phân tích hồ sơ kết quả TOEIC sau và xuất JSON đúng schema:\n${JSON.stringify(
        summaryPayload
      )}`,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: REPORT_JSON_SCHEMA as unknown as Record<string, unknown>,
      },
      generation_config: {
        max_output_tokens: 4096,
      },
    });
  } catch (err) {
    throw mapGeminiError(err);
  }

  const rawText = extractInteractionText(response);
  return parseGeminiReportJson(rawText);
}

function buildTestGenerationPrompts(
  safeTarget: number,
  options?: GenerateTestOptions
): { systemInstruction: string; input: string; maxOutputTokens: number } {
  const mode: GenerateTestMode = options?.mode ?? "diagnostic_16";
  const sharedRules = [
    "Bạn là biên soạn viên đề luyện thi TOEIC nguyên bản.",
    "Mỗi câu có mã id duy nhất, subtopic tiếng Việt ngắn gọn, 4 lựa chọn khác nhau hoàn toàn trong options, correctIndex từ 0 đến 3, và explanationVi giải thích rõ bằng tiếng Việt.",
    "Không sao chép đề thi có bản quyền và không trả thêm văn bản ngoài JSON theo schema { questions: [...] }.",
  ];
  const listeningGuideline =
    "Với câu listening: bắt buộc điền audioScript tiếng Anh tự nhiên (Part 2 một người nói hoặc Part 3/4 hội thoại theo định dạng từng dòng 'Sophie: ...\\nDaniel: ...' / thông báo công sở) và gán accent luân phiên trong ['US', 'UK', 'AU', 'CA']; prompt và đáp án viết tiếng Việt (Part 3/4) hoặc tiếng Anh (Part 2).";
  const readingGuideline =
    "Với câu reading: bắt buộc điền passage là email, memo hoặc thông báo công sở tiếng Anh ngắn gọn (60-110 từ), câu hỏi và đáp án tiếng Việt hoặc tiếng Anh tự nhiên.";

  if (mode === "weakness_10") {
    const focusSkill = options?.focusSkill as DiagnosticSkill;
    const focusLabel = SKILL_LABELS_VI[focusSkill];
    const subtopicHint = options?.focusSubtopic?.trim();
    const skillRequirement =
      focusSkill === "listening"
        ? listeningGuideline
        : focusSkill === "reading"
          ? readingGuideline
          : `Tập trung hoàn toàn vào dạng bài ${focusLabel} chuẩn TOEIC Part 5/6.`;

    return {
      systemInstruction: [
        ...sharedRules,
        `Tạo đúng 10 câu hỏi TOEIC gốc, TẤT CẢ đều có skill là "${focusSkill}" (${focusLabel}).`,
        subtopicHint
          ? `Ưu tiên xoáy sâu chủ điểm trọng tâm: "${subtopicHint}" cùng các biến thể liên quan hay ra thi.`
          : `Bao quát các bẫy hay gặp ở kỹ năng ${focusLabel}.`,
        skillRequirement,
      ].join(" "),
      input: `Hãy biên soạn bộ luyện điểm yếu gồm đúng 10 câu thuộc kỹ năng "${focusSkill}" (${focusLabel})${
        subtopicHint ? `, trọng tâm "${subtopicHint}"` : ""
      } cho người học mục tiêu ${safeTarget} điểm TOEIC.`,
      maxOutputTokens: 16384,
    };
  }

  if (mode === "mock_batch_20") {
    const batchIndex = options?.batchIndex ?? 1;
    const idPrefix = `b${batchIndex}-`;
    return {
      systemInstruction: [
        ...sharedRules,
        `Tạo đúng 20 câu hỏi TOEIC gốc (Phần ${batchIndex}), chia chính xác 4 kỹ năng: 5 câu listening, 5 câu grammar, 5 câu vocabulary, 5 câu reading.`,
        `Đặt mã id bắt đầu bằng "${idPrefix}" (ví dụ ${idPrefix}l1..${idPrefix}r5) để phân biệt giữa các phần thi.`,
        batchIndex === 2
          ? "Ưu tiên các tình huống đa dạng khác với phần 1 (vận hành, nhân sự, tài chính, hội nghị, bảo trì)."
          : "Bao quát bối cảnh văn phòng, giao nhận, lịch họp và thông báo khách hàng.",
        listeningGuideline,
        readingGuideline,
      ].join(" "),
      input: `Hãy biên soạn Phần ${batchIndex} của đề thi thử TOEIC gồm 20 câu (5 listening, 5 grammar, 5 vocabulary, 5 reading) phù hợp người học đặt mục tiêu ${safeTarget} điểm TOEIC.`,
      maxOutputTokens: 32768,
    };
  }

  return {
    systemInstruction: [
      ...sharedRules,
      "Tạo đúng 16 câu hỏi TOEIC gốc, chia chính xác 4 kỹ năng: 4 câu listening, 4 câu grammar, 4 câu vocabulary, 4 câu reading.",
      listeningGuideline,
      readingGuideline,
    ].join(" "),
    input: `Hãy biên soạn một đề kiểm tra TOEIC mới gồm 16 câu (4 listening, 4 grammar, 4 vocabulary, 4 reading) phù hợp người học đặt mục tiêu ${safeTarget} điểm TOEIC.`,
    maxOutputTokens: 16384,
  };
}

/**
 * Generates a fresh TOEIC question set (16-Q diagnostic, 10-Q weakness drill, or 20-Q mock batch)
 * tailored to the user's target score and optional focus area.
 */
export async function generateMiniTestWithGemini(
  targetScore: number,
  deps?: GeminiDeps,
  options?: GenerateTestOptions
): Promise<DiagnosticQuestion[]> {
  const mode: GenerateTestMode = options?.mode ?? "diagnostic_16";
  if (mode === "weakness_10" && !options?.focusSkill) {
    throw new GeminiServiceError(
      "Vui lòng chọn kỹ năng trọng tâm khi tạo bài luyện điểm yếu.",
      400,
      "INVALID_REQUEST"
    );
  }

  const createInteraction = getCreateInteraction(deps);
  const model = deps?.model?.trim() || resolveGeminiModel();
  const safeTarget = Math.max(450, Math.min(990, Math.round(targetScore)));
  const { systemInstruction, input, maxOutputTokens } =
    buildTestGenerationPrompts(safeTarget, options);

  let response: InteractionOutputLike;
  try {
    response = await createInteraction({
      model,
      store: false,
      system_instruction: systemInstruction,
      input,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: GENERATED_TEST_JSON_SCHEMA as unknown as Record<string, unknown>,
      },
      generation_config: {
        max_output_tokens: maxOutputTokens,
      },
    });
  } catch (err) {
    throw mapGeminiError(err);
  }

  const rawText = extractInteractionText(response);
  return parseGeneratedTestJson(rawText, mode, options?.focusSkill);
}

function jsonResponse(
  body: unknown,
  status: number,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...(extraHeaders ?? {}),
    },
  });
}

async function reserveToeicAiQuota(
  identity: VerifiedUserIdentity,
  deps?: ToeicRouteDeps
): Promise<{
  snapshot: AiQuotaSnapshot | null;
  errorResponse?: Response;
  shouldRefundOnFailure: boolean;
}> {
  // Enforce persistent daily quota in production or whenever consumeQuota is injected in tests.
  if (!deps?.consumeQuota && deps?.verifyRequest) {
    return { snapshot: null, shouldRefundOnFailure: false };
  }
  const consume =
    deps?.consumeQuota ?? ((user) => consumeDailyAiQuota(user, "ai"));
  try {
    const snapshot = await consume(identity);
    return { snapshot, shouldRefundOnFailure: !snapshot.unlimited };
  } catch (err) {
    if (err instanceof AiQuotaExceededError) {
      return {
        snapshot: null,
        shouldRefundOnFailure: false,
        errorResponse: jsonResponse(
          { error: err.message, code: err.code, quota: err.snapshot },
          err.status,
          buildQuotaHeaders(err.snapshot)
        ),
      };
    }
    return {
      snapshot: null,
      shouldRefundOnFailure: false,
      errorResponse: jsonResponse(
        {
          error: "Không thể kiểm tra lượt AI hôm nay. Vui lòng thử lại.",
          code: "INTERNAL_ERROR",
        },
        500
      ),
    };
  }
}

async function releaseToeicAiQuotaOnServerError(
  identity: VerifiedUserIdentity,
  shouldRefund: boolean,
  deps?: ToeicRouteDeps
): Promise<void> {
  if (!shouldRefund) return;
  const refund =
    deps?.refundQuota ?? ((user) => refundDailyAiQuota(user, "ai"));
  await refund(identity);
}

async function authenticateApiRequest(
  req: Request,
  deps?: ToeicRouteDeps
): Promise<VerifiedUserIdentity | Response> {
  const verifyRequest = deps?.verifyRequest ?? verifyAllowedRequest;
  try {
    return await verifyRequest(req);
  } catch (err) {
    if (err instanceof AuthError) {
      return jsonResponse({ error: err.message, code: err.code }, err.status);
    }
    return jsonResponse(
      { error: "Authentication verification failed.", code: "INTERNAL_ERROR" },
      500
    );
  }
}

/**
 * Handles POST /api/toeic/analyze with allowlist auth, Zod body validation, and Gemini error mapping.
 */
export async function handleAnalyzeDiagnosticRequest(
  req: Request,
  deps?: ToeicRouteDeps
): Promise<Response> {
  const authResult = await authenticateApiRequest(req, deps);
  if (authResult instanceof Response) {
    return authResult;
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return jsonResponse(
      {
        error: "Dữ liệu yêu cầu phải ở định dạng JSON hợp lệ.",
        code: "INVALID_REQUEST",
      },
      400
    );
  }

  const parsed = analyzeRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonResponse(
      {
        error: "Dữ liệu bài làm gửi lên chưa hợp lệ.",
        code: "INVALID_REQUEST",
      },
      400
    );
  }

  const quotaCheck = await reserveToeicAiQuota(authResult, deps);
  if (quotaCheck.errorResponse) {
    return quotaCheck.errorResponse;
  }

  try {
    const report = await analyzeWithGemini(
      {
        targetScore: parsed.data.targetScore,
        graded: parsed.data.graded,
        previousScore: parsed.data.previousScore ?? null,
      },
      deps
    );
    return jsonResponse(
      { report },
      200,
      buildQuotaHeaders(quotaCheck.snapshot)
    );
  } catch (err) {
    if (err instanceof GeminiServiceError) {
      if (err.status >= 500) {
        await releaseToeicAiQuotaOnServerError(
          authResult,
          quotaCheck.shouldRefundOnFailure,
          deps
        );
      }
      return jsonResponse({ error: err.message, code: err.code }, err.status);
    }
    await releaseToeicAiQuotaOnServerError(
      authResult,
      quotaCheck.shouldRefundOnFailure,
      deps
    );
    return jsonResponse(
      {
        error: "Không thể hoàn tất phân tích bài làm lúc này.",
        code: "INTERNAL_ERROR",
      },
      500
    );
  }
}

/**
 * Handles POST /api/toeic/generate-test with allowlist auth, Zod validation, and Gemini error mapping.
 */
export async function handleGenerateTestRequest(
  req: Request,
  deps?: ToeicRouteDeps
): Promise<Response> {
  const authResult = await authenticateApiRequest(req, deps);
  if (authResult instanceof Response) {
    return authResult;
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return jsonResponse(
      {
        error: "Dữ liệu yêu cầu phải ở định dạng JSON hợp lệ.",
        code: "INVALID_REQUEST",
      },
      400
    );
  }

  const parsed = generateRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const isFocusSkillIssue = firstIssue?.path.includes("focusSkill");
    const isTargetScoreIssue = firstIssue?.path.includes("targetScore");
    const errorMessage = isFocusSkillIssue
      ? "Vui lòng chọn kỹ năng trọng tâm khi tạo bài luyện điểm yếu."
      : isTargetScoreIssue
        ? "Điểm mục tiêu TOEIC phải nằm trong khoảng 450 đến 990."
        : "Tham số tạo đề luyện tập chưa hợp lệ.";

    return jsonResponse(
      {
        error: errorMessage,
        code: "INVALID_REQUEST",
      },
      400
    );
  }

  const quotaCheck = await reserveToeicAiQuota(authResult, deps);
  if (quotaCheck.errorResponse) {
    return quotaCheck.errorResponse;
  }

  try {
    const questions = await generateMiniTestWithGemini(
      parsed.data.targetScore,
      deps,
      {
        mode: parsed.data.mode,
        focusSkill: parsed.data.focusSkill,
        focusSubtopic: parsed.data.focusSubtopic,
        batchIndex: parsed.data.batchIndex,
      }
    );
    return jsonResponse(
      { questions },
      200,
      buildQuotaHeaders(quotaCheck.snapshot)
    );
  } catch (err) {
    if (err instanceof GeminiServiceError) {
      if (err.status >= 500) {
        await releaseToeicAiQuotaOnServerError(
          authResult,
          quotaCheck.shouldRefundOnFailure,
          deps
        );
      }
      return jsonResponse({ error: err.message, code: err.code }, err.status);
    }
    await releaseToeicAiQuotaOnServerError(
      authResult,
      quotaCheck.shouldRefundOnFailure,
      deps
    );
    return jsonResponse(
      {
        error: "Không thể tạo đề kiểm tra mới lúc này.",
        code: "INTERNAL_ERROR",
      },
      500
    );
  }
}
