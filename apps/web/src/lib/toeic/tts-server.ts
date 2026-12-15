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
import type { ToeicAccent } from "@/types/domain";

export const DEFAULT_GEMINI_TTS_MODEL = "gemini-3.8-flash-lite-tts";

export interface SpeechMetadataAnnotation {
  type: "speech_metadata";
  speaker?: string;
  style: string;
}

export interface SpeechTurnTextContent {
  type: "text";
  text: string;
  annotations: SpeechMetadataAnnotation[];
}

export interface SpeechSpeakerConfig {
  speaker?: string;
  voice: string;
  language: string;
}

export interface ParsedSpeechTurns {
  input: SpeechTurnTextContent[];
  speakers: SpeechSpeakerConfig[];
}

export interface TtsAudioOutputLike {
  type?: string;
  data?: string;
  mime_type?: string;
  sample_rate?: number;
  channels?: number;
  uri?: string;
}

export interface TtsInteractionStepLike {
  type?: string;
  content?: Array<
    | TtsAudioOutputLike
    | {
        type?: string;
        text?: string;
      }
  >;
}

export interface TtsInteractionOutputLike {
  output_audio?: TtsAudioOutputLike;
  steps?: TtsInteractionStepLike[];
}

export type CreateTtsInteractionFn = (
  params: Interactions.InteractionCreateParams.CreateModelInteractionParamsNonStreaming
) => Promise<TtsInteractionOutputLike>;

export interface TtsServerDeps {
  createInteraction?: CreateTtsInteractionFn;
  model?: string;
}

export interface TtsRouteDeps extends TtsServerDeps {
  verifyRequest?: (req: Request) => Promise<VerifiedUserIdentity>;
  consumeQuota?: (identity: VerifiedUserIdentity) => Promise<AiQuotaSnapshot>;
  refundQuota?: (identity: VerifiedUserIdentity) => Promise<void>;
}

/**
 * Structured error thrown by the server-side multi-accent speech synthesis service.
 */
export class TtsServiceError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "TtsServiceError";
    this.status = status;
    this.code = code;
  }
}

interface AccentVoiceProfile {
  language: string;
  primaryVoice: string;
  secondaryVoice: string;
  style: string;
}

const ACCENT_VOICE_PROFILES: Record<ToeicAccent, AccentVoiceProfile> = {
  US: {
    language: "en-US",
    primaryVoice: "Kore",
    secondaryVoice: "Puck",
    style:
      "Clear General American English accent, steady TOEIC listening exam pace",
  },
  UK: {
    language: "en-GB",
    primaryVoice: "Fenrir",
    secondaryVoice: "Aoede",
    style:
      "Clear Standard British English (RP) accent, steady TOEIC listening exam pace",
  },
  AU: {
    language: "en-AU",
    primaryVoice: "Aoede",
    secondaryVoice: "Orus",
    style:
      "Clear natural Australian English accent, steady TOEIC listening exam pace",
  },
  CA: {
    language: "en-CA",
    primaryVoice: "Charon",
    secondaryVoice: "Leda",
    style:
      "Clear natural Canadian English accent, steady TOEIC listening exam pace",
  },
};

const SPEAKER_LINE_REGEX = /^([A-Za-z][A-Za-z0-9 ._-]{0,24}):(?!\d)\s*(.+)$/;
const GENERIC_NARRATOR_LABELS = new Set([
  "speaker",
  "speaker a",
  "speaker b",
  "speaker 1",
  "speaker 2",
  "narrator",
  "announcement",
  "notice",
  "director",
  "host",
  "man",
  "woman",
]);

const ttsRequestSchema = z.object({
  text: z.string().trim().min(2).max(1500),
  accent: z.enum(["US", "UK", "AU", "CA"]).optional().default("US"),
});

/**
 * Resolves the configured Gemini 3.8 TTS Interactions API model.
 */
export function resolveGeminiTtsModel(): string {
  const configured = process.env.GEMINI_TTS_MODEL?.trim();
  return configured || DEFAULT_GEMINI_TTS_MODEL;
}

function matchSpeakerLine(
  line: string
): { label: string; key: string; utterance: string } | null {
  const match = line.match(SPEAKER_LINE_REGEX);
  if (!match) {
    return null;
  }
  const rawLabel = match[1].trim();
  const utterance = match[2].trim();
  if (!rawLabel || !utterance) {
    return null;
  }
  const lower = rawLabel.toLowerCase();
  if (lower === "http" || lower === "https") {
    return null;
  }
  if (rawLabel.split(/\s+/).length > 3) {
    return null;
  }
  return { label: rawLabel, key: lower, utterance };
}

/**
 * Parses a TOEIC listening script into verbatim TextContent turns annotated with
 * speech_metadata and matching speaker voice configurations (single Narrator or 2-speaker Part 3).
 */
export function parseScriptToSpeechTurns(
  script: string,
  accent: ToeicAccent
): ParsedSpeechTurns {
  const profile = ACCENT_VOICE_PROFILES[accent];
  const lines = script
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const parsedLines = lines.map((line) => ({
    raw: line,
    matched: matchSpeakerLine(line),
  }));

  const labeledEntries = parsedLines.filter(
    (
      entry
    ): entry is {
      raw: string;
      matched: NonNullable<ReturnType<typeof matchSpeakerLine>>;
    } => entry.matched !== null
  );
  const distinctKeys = new Set(labeledEntries.map((entry) => entry.matched.key));

  if (labeledEntries.length >= 2 && distinctKeys.size >= 2) {
    const speakerSlotMap = new Map<string, string>();
    const turns: SpeechTurnTextContent[] = [];
    const leadingUnlabeled: string[] = [];

    for (const entry of parsedLines) {
      if (entry.matched) {
        if (leadingUnlabeled.length > 0 && turns.length === 0) {
          turns.push({
            type: "text",
            text: leadingUnlabeled.join(" ").trim(),
            annotations: [
              {
                type: "speech_metadata",
                speaker: "Speaker1",
                style: profile.style,
              },
            ],
          });
          leadingUnlabeled.length = 0;
        }

        let slotId = speakerSlotMap.get(entry.matched.key);
        if (!slotId) {
          slotId = speakerSlotMap.size % 2 === 0 ? "Speaker1" : "Speaker2";
          speakerSlotMap.set(entry.matched.key, slotId);
        }
        turns.push({
          type: "text",
          text: entry.matched.utterance,
          annotations: [
            {
              type: "speech_metadata",
              speaker: slotId,
              style: profile.style,
            },
          ],
        });
      } else if (turns.length > 0) {
        turns[turns.length - 1] = {
          ...turns[turns.length - 1],
          text: `${turns[turns.length - 1].text} ${entry.raw}`.trim(),
        };
      } else {
        leadingUnlabeled.push(entry.raw);
      }
    }

    return {
      input: turns,
      speakers: [
        {
          speaker: "Speaker1",
          voice: profile.primaryVoice,
          language: profile.language,
        },
        {
          speaker: "Speaker2",
          voice: profile.secondaryVoice,
          language: profile.language,
        },
      ],
    };
  }

  const narratorParts = parsedLines.map((entry) => {
    if (entry.matched && GENERIC_NARRATOR_LABELS.has(entry.matched.key)) {
      return entry.matched.utterance;
    }
    return entry.raw;
  });
  const narratorText = narratorParts.join(" ").trim() || script.trim();

  return {
    input: [
      {
        type: "text",
        text: narratorText,
        annotations: [
          {
            type: "speech_metadata",
            style: profile.style,
          },
        ],
      },
    ],
    speakers: [
      {
        voice: profile.primaryVoice,
        language: profile.language,
      },
    ],
  };
}

/**
 * Wraps headerless 16-bit signed mono PCM bytes into a standard 44-byte RIFF WAV buffer.
 */
export function wrapPcm16MonoToWav(
  pcmBuffer: Buffer,
  sampleRate = 24000
): Buffer {
  const safeRate =
    Number.isFinite(sampleRate) && sampleRate > 0
      ? Math.round(sampleRate)
      : 24000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = safeRate * blockAlign;
  const dataSize = pcmBuffer.byteLength;

  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(safeRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

function getCreateTtsInteraction(deps?: TtsServerDeps): CreateTtsInteractionFn {
  if (deps?.createInteraction) {
    return deps.createInteraction;
  }
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new TtsServiceError(
      "Hệ thống đọc bài nghe hiện chưa sẵn sàng. Bạn có thể dùng giọng trình duyệt hoặc xem lời thoại.",
      503,
      "TTS_NOT_CONFIGURED"
    );
  }
  const client = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
  return (params) => client.interactions.create(params);
}

function mapTtsError(err: unknown): TtsServiceError {
  if (err instanceof TtsServiceError) {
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
        : "Unknown speech synthesis error";

  const isRateLimit =
    status === 429 ||
    /429|RESOURCE_EXHAUSTED|RATE_LIMIT|Too Many Requests|quota/i.test(message);

  if (isRateLimit) {
    return new TtsServiceError(
      "Hệ thống đọc bài nghe đang tạm bận do quá nhiều lượt yêu cầu. Vui lòng thử lại sau ít phút.",
      429,
      "RATE_LIMITED"
    );
  }

  return new TtsServiceError(
    "Không thể tạo giọng đọc bài nghe lúc này. Vui lòng thử lại sau hoặc dùng giọng trình duyệt.",
    503,
    "TTS_REQUEST_FAILED"
  );
}

function extractAudioFromInteraction(
  interaction: TtsInteractionOutputLike
): TtsAudioOutputLike | null {
  if (
    interaction.output_audio &&
    typeof interaction.output_audio.data === "string" &&
    interaction.output_audio.data.trim().length > 0
  ) {
    return interaction.output_audio;
  }

  const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
  for (const step of steps) {
    if (step?.type !== "model_output" || !Array.isArray(step.content)) {
      continue;
    }
    for (const item of step.content) {
      if (
        item?.type === "audio" &&
        "data" in item &&
        typeof item.data === "string" &&
        item.data.trim().length > 0
      ) {
        return item;
      }
    }
  }

  return null;
}

function decodeBase64Audio(rawData: string): Buffer {
  const cleaned = rawData.replace(/^data:[^;]+;base64,/i, "").trim();
  const buffer = Buffer.from(cleaned, "base64");
  if (buffer.byteLength === 0) {
    throw new TtsServiceError(
      "Không thể tạo giọng đọc bài nghe lúc này. Vui lòng thử lại sau hoặc dùng giọng trình duyệt.",
      503,
      "TTS_EMPTY_AUDIO"
    );
  }
  return buffer;
}

function normalizeSynthesizedAudioPayload(audio: TtsAudioOutputLike): {
  audioBytes: Uint8Array;
  mimeType: string;
} {
  const rawBuffer = decodeBase64Audio(audio.data ?? "");
  const rawMime = (audio.mime_type ?? "audio/wav").trim().toLowerCase();
  const baseMime = rawMime.split(";")[0].trim();

  if (
    baseMime === "audio/wav" ||
    baseMime === "audio/x-wav" ||
    baseMime === "audio/wave"
  ) {
    return { audioBytes: new Uint8Array(rawBuffer), mimeType: "audio/wav" };
  }

  if (
    baseMime === "audio/mpeg" ||
    baseMime === "audio/mp3" ||
    baseMime === "audio/ogg"
  ) {
    return { audioBytes: new Uint8Array(rawBuffer), mimeType: baseMime };
  }

  if (baseMime === "audio/ogg_opus") {
    return { audioBytes: new Uint8Array(rawBuffer), mimeType: "audio/ogg" };
  }

  if (baseMime === "audio/l16" || baseMime === "audio/pcm") {
    const rateMatch = rawMime.match(/rate=(\d+)/i);
    const parsedRate = rateMatch ? Number.parseInt(rateMatch[1], 10) : NaN;
    const sampleRate =
      Number.isFinite(parsedRate) && parsedRate > 0
        ? parsedRate
        : typeof audio.sample_rate === "number" && audio.sample_rate > 0
          ? audio.sample_rate
          : 24000;
    const wavBuffer = wrapPcm16MonoToWav(rawBuffer, sampleRate);
    return { audioBytes: new Uint8Array(wavBuffer), mimeType: "audio/wav" };
  }

  if (baseMime.startsWith("audio/")) {
    return { audioBytes: new Uint8Array(rawBuffer), mimeType: baseMime };
  }

  throw new TtsServiceError(
    "Không thể tạo giọng đọc bài nghe lúc này. Vui lòng thử lại sau hoặc dùng giọng trình duyệt.",
    503,
    "TTS_UNSUPPORTED_FORMAT"
  );
}

/**
 * Synthesizes multi-accent TOEIC speech audio via the Gemini 3.8 Interactions API.
 */
export async function synthesizeToeicSpeechWithGemini(
  text: string,
  accent: ToeicAccent,
  deps?: TtsServerDeps
): Promise<{ audioBytes: Uint8Array; mimeType: string }> {
  const trimmedText = text.trim();
  if (trimmedText.length < 2 || trimmedText.length > 1500) {
    throw new TtsServiceError(
      "Nội dung lời thoại cần có độ dài từ 2 đến 1500 ký tự.",
      400,
      "INVALID_REQUEST"
    );
  }

  const createInteraction = getCreateTtsInteraction(deps);
  const model = deps?.model?.trim() || resolveGeminiTtsModel();
  const { input, speakers } = parseScriptToSpeechTurns(trimmedText, accent);

  let response: TtsInteractionOutputLike;
  try {
    response = await createInteraction({
      model,
      store: false,
      input,
      response_format: {
        type: "audio",
        mime_type: "audio/wav",
      },
      generation_config: {
        speech_config: {
          speakers,
        },
      },
    });
  } catch (err) {
    throw mapTtsError(err);
  }

  const audioItem = extractAudioFromInteraction(response);
  if (!audioItem) {
    throw new TtsServiceError(
      "Không thể tạo giọng đọc bài nghe lúc này. Vui lòng thử lại sau hoặc dùng giọng trình duyệt.",
      503,
      "TTS_EMPTY_AUDIO"
    );
  }

  return normalizeSynthesizedAudioPayload(audioItem);
}

function jsonErrorResponse(
  body: { error: string; code: string },
  status: number
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

/**
 * Handles POST /api/toeic/tts with allowlist auth, Zod validation, and binary audio output.
 */
export async function handleTtsRequest(
  req: Request,
  deps?: TtsRouteDeps
): Promise<Response> {
  const verifyRequest = deps?.verifyRequest ?? verifyAllowedRequest;
  let identity: VerifiedUserIdentity;
  try {
    identity = await verifyRequest(req);
  } catch (err) {
    if (err instanceof AuthError) {
      return jsonErrorResponse({ error: err.message, code: err.code }, err.status);
    }
    return jsonErrorResponse(
      {
        error: "Không thể xác thực quyền truy cập lúc này.",
        code: "INTERNAL_ERROR",
      },
      500
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return jsonErrorResponse(
      {
        error: "Dữ liệu yêu cầu phát âm thanh chưa đúng định dạng.",
        code: "INVALID_REQUEST",
      },
      400
    );
  }

  const parsed = ttsRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const isAccentIssue = firstIssue?.path.includes("accent");
    return jsonErrorResponse(
      {
        error: isAccentIssue
          ? "Giọng đọc được chọn không hợp lệ (chỉ hỗ trợ US, UK, AU hoặc CA)."
          : "Nội dung lời thoại cần có độ dài từ 2 đến 1500 ký tự.",
        code: "INVALID_REQUEST",
      },
      400
    );
  }

  let quotaSnapshot: AiQuotaSnapshot | null = null;
  let shouldRefund = false;
  if (deps?.consumeQuota || !deps?.verifyRequest) {
    const consume =
      deps?.consumeQuota ?? ((user) => consumeDailyAiQuota(user, "tts"));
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
      return jsonErrorResponse(
        {
          error: "Không thể kiểm tra lượt tạo giọng đọc hôm nay.",
          code: "INTERNAL_ERROR",
        },
        500
      );
    }
  }

  const refundIfNeeded = async () => {
    if (!shouldRefund) return;
    const refund =
      deps?.refundQuota ?? ((user) => refundDailyAiQuota(user, "tts"));
    await refund(identity);
  };

  try {
    const { audioBytes, mimeType } = await synthesizeToeicSpeechWithGemini(
      parsed.data.text,
      parsed.data.accent,
      deps
    );
    const bodyBytes = Uint8Array.from(audioBytes);
    return new Response(bodyBytes, {
      status: 200,
      headers: {
        "Content-Type": mimeType,
        "Content-Length": String(bodyBytes.byteLength),
        "Cache-Control": "no-store",
        "X-Toeic-Accent": parsed.data.accent,
        ...buildQuotaHeaders(quotaSnapshot),
      },
    });
  } catch (err) {
    if (err instanceof TtsServiceError) {
      if (err.status >= 500) {
        await refundIfNeeded();
      }
      return jsonErrorResponse({ error: err.message, code: err.code }, err.status);
    }
    await refundIfNeeded();
    return jsonErrorResponse(
      {
        error:
          "Không thể tạo giọng đọc bài nghe lúc này. Vui lòng thử lại sau hoặc dùng giọng trình duyệt.",
        code: "INTERNAL_ERROR",
      },
      503
    );
  }
}
