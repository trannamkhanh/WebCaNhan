import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthError } from "@/lib/firebase/admin";
import {
  DEFAULT_OCR_MODEL,
  MAX_OCR_PAGE_BASE64_CHARS,
  MAX_OCR_TOTAL_BASE64_CHARS,
  OcrServiceError,
  extractTextWithGeminiOcr,
  handleOcrRequest,
  resolveOcrModel,
} from "./ocr-server";
import {
  POST as routePost,
  maxDuration as routeMaxDuration,
  runtime as routeRuntime,
} from "@/app/api/converter/ocr/route";

const SAMPLE_BASE64 = Buffer.from("sample-image-payload-for-ocr").toString("base64");
const FORBIDDEN_TERMS_RE = /gemini|\bai\b|model|vercel|render/i;

describe("OCR route config & model resolution", () => {
  const origOcrModel = process.env.GEMINI_OCR_MODEL;
  const origGeminiModel = process.env.GEMINI_MODEL;
  const origApiKey = process.env.GEMINI_API_KEY;

  afterEach(() => {
    if (origOcrModel === undefined) {
      delete process.env.GEMINI_OCR_MODEL;
    } else {
      process.env.GEMINI_OCR_MODEL = origOcrModel;
    }
    if (origGeminiModel === undefined) {
      delete process.env.GEMINI_MODEL;
    } else {
      process.env.GEMINI_MODEL = origGeminiModel;
    }
    if (origApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = origApiKey;
    }
  });

  it("exports nodejs runtime, maxDuration=60, and POST handler from /api/converter/ocr/route", () => {
    expect(routeRuntime).toBe("nodejs");
    expect(routeMaxDuration).toBe(60);
    expect(typeof routePost).toBe("function");
  });

  it("resolves GEMINI_OCR_MODEL first, then GEMINI_MODEL, defaulting to gemini-3.5-flash-lite", () => {
    delete process.env.GEMINI_OCR_MODEL;
    delete process.env.GEMINI_MODEL;
    expect(DEFAULT_OCR_MODEL).toBe("gemini-3.5-flash-lite");
    expect(resolveOcrModel()).toBe("gemini-3.5-flash-lite");

    process.env.GEMINI_MODEL = "gemini-3.5-flash";
    expect(resolveOcrModel()).toBe("gemini-3.5-flash");

    process.env.GEMINI_OCR_MODEL = "gemini-3.5-pro";
    expect(resolveOcrModel()).toBe("gemini-3.5-pro");

    process.env.GEMINI_OCR_MODEL = "   ";
    expect(resolveOcrModel()).toBe("gemini-3.5-flash");
  });

  it("throws OcrServiceError without leaking technical terms when GEMINI_API_KEY is missing", async () => {
    delete process.env.GEMINI_API_KEY;
    let caught: unknown;
    try {
      await extractTextWithGeminiOcr([
        { mimeType: "image/jpeg", dataBase64: SAMPLE_BASE64, pageLabel: "Trang 1" },
      ]);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(OcrServiceError);
    expect((caught as OcrServiceError).status).toBe(500);
    expect((caught as OcrServiceError).message).not.toMatch(FORBIDDEN_TERMS_RE);
  });
});

describe("extractTextWithGeminiOcr", () => {
  it("calls interactions.create with store: false and ImageContent blocks and extracts text cleanly", async () => {
    const createInteraction = vi.fn(async () => ({
      output_text: "  Cộng hòa Xã hội Chủ nghĩa Việt Nam\n\nNội dung trang 2  ",
    }));

    const text = await extractTextWithGeminiOcr(
      [
        {
          mimeType: "image/jpeg",
          dataBase64: `data:image/jpeg;base64,${SAMPLE_BASE64}`,
          pageLabel: "Trang 1",
        },
        {
          mimeType: "image/png",
          dataBase64: SAMPLE_BASE64,
          pageLabel: "Trang 2",
        },
      ],
      { createInteraction, model: "gemini-3.5-flash-lite" }
    );

    expect(text).toBe("Cộng hòa Xã hội Chủ nghĩa Việt Nam\n\nNội dung trang 2");
    expect(createInteraction).toHaveBeenCalledTimes(1);

    const callArg = (createInteraction.mock.calls as unknown[][])[0]?.[0] as {
      model: string;
      store: boolean;
      system_instruction: string;
      input: unknown[];
    };
    expect(callArg.model).toBe("gemini-3.5-flash-lite");
    expect(callArg.store).toBe(false);
    expect(typeof callArg.system_instruction).toBe("string");
    expect(Array.isArray(callArg.input)).toBe(true);
    expect(callArg.input).toContainEqual({
      type: "image",
      data: SAMPLE_BASE64,
      mime_type: "image/jpeg",
    });
    expect(callArg.input).toContainEqual({
      type: "image",
      data: SAMPLE_BASE64,
      mime_type: "image/png",
    });
  });

  it("falls back to model_output steps when output_text is absent", async () => {
    const createInteraction = vi.fn(async () => ({
      steps: [
        { type: "thought", content: [{ type: "text", text: "ignore" }] },
        {
          type: "model_output",
          content: [{ type: "text", text: "Văn bản từ bước model_output" }],
        },
      ],
    }));

    const text = await extractTextWithGeminiOcr(
      [{ mimeType: "image/webp", dataBase64: SAMPLE_BASE64 }],
      { createInteraction }
    );
    expect(text).toBe("Văn bản từ bước model_output");
  });

  it("maps 429 rate-limit and 503 upstream errors to friendly Vietnamese OcrServiceError without jargon", async () => {
    const create429 = vi.fn(async () => {
      const err = Object.assign(new Error("RESOURCE_EXHAUSTED"), { status: 429 });
      throw err;
    });

    await expect(
      extractTextWithGeminiOcr(
        [{ mimeType: "image/jpeg", dataBase64: SAMPLE_BASE64 }],
        { createInteraction: create429 }
      )
    ).rejects.toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
    });

    const create503 = vi.fn(async () => {
      const err = Object.assign(new Error("503 Service Unavailable"), { status: 503 });
      throw err;
    });

    let err503: unknown;
    try {
      await extractTextWithGeminiOcr(
        [{ mimeType: "image/jpeg", dataBase64: SAMPLE_BASE64 }],
        { createInteraction: create503 }
      );
    } catch (err) {
      err503 = err;
    }

    expect(err503).toBeInstanceOf(OcrServiceError);
    expect((err503 as OcrServiceError).status).toBe(503);
    expect((err503 as OcrServiceError).message).not.toMatch(FORBIDDEN_TERMS_RE);
  });
});

describe("handleOcrRequest", () => {
  const allowUser = async () => ({
    uid: "user-1",
    email: "minh@gmail.com",
    isOwner: true,
  });

  it("enforces AuthError 401 and 403 with Cache-Control: no-store", async () => {
    const req401 = new Request("http://localhost/api/converter/ocr", {
      method: "POST",
      body: JSON.stringify({
        pages: [{ mimeType: "image/jpeg", dataBase64: SAMPLE_BASE64 }],
      }),
    });
    const res401 = await handleOcrRequest(req401, {
      verifyRequest: async () => {
        throw new AuthError("Missing Authorization header.", 401, "UNAUTHORIZED");
      },
    });
    expect(res401.status).toBe(401);
    expect(res401.headers.get("Cache-Control")).toBe("no-store");

    const res403 = await handleOcrRequest(req401, {
      verifyRequest: async () => {
        throw new AuthError("Forbidden", 403, "FORBIDDEN");
      },
    });
    expect(res403.status).toBe(403);
    expect(res403.headers.get("Cache-Control")).toBe("no-store");
  });

  it("validates JSON body, pages count (1..3), mimeType, per-page and total base64 caps", async () => {
    const badJsonReq = new Request("http://localhost/api/converter/ocr", {
      method: "POST",
      body: "{bad-json",
    });
    const badJsonRes = await handleOcrRequest(badJsonReq, {
      verifyRequest: allowUser,
    });
    expect(badJsonRes.status).toBe(400);
    expect(badJsonRes.headers.get("Cache-Control")).toBe("no-store");

    const emptyPagesReq = new Request("http://localhost/api/converter/ocr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pages: [] }),
    });
    expect(
      (await handleOcrRequest(emptyPagesReq, { verifyRequest: allowUser })).status
    ).toBe(400);

    const tooManyPagesReq = new Request("http://localhost/api/converter/ocr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pages: [1, 2, 3, 4].map((idx) => ({
          mimeType: "image/jpeg",
          dataBase64: SAMPLE_BASE64,
          pageLabel: `Trang ${idx}`,
        })),
      }),
    });
    expect(
      (await handleOcrRequest(tooManyPagesReq, { verifyRequest: allowUser })).status
    ).toBe(400);

    const badMimeReq = new Request("http://localhost/api/converter/ocr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pages: [{ mimeType: "image/gif", dataBase64: SAMPLE_BASE64 }],
      }),
    });
    expect(
      (await handleOcrRequest(badMimeReq, { verifyRequest: allowUser })).status
    ).toBe(400);

    const tooShortReq = new Request("http://localhost/api/converter/ocr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pages: [{ mimeType: "image/png", dataBase64: "short" }],
      }),
    });
    expect(
      (await handleOcrRequest(tooShortReq, { verifyRequest: allowUser })).status
    ).toBe(400);

    const oversizedSingleReq = new Request("http://localhost/api/converter/ocr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pages: [
          {
            mimeType: "image/jpeg",
            dataBase64: "A".repeat(MAX_OCR_PAGE_BASE64_CHARS + 1),
          },
        ],
      }),
    });
    expect(
      (await handleOcrRequest(oversizedSingleReq, { verifyRequest: allowUser }))
        .status
    ).toBe(400);

    const oversizedTotalReq = new Request("http://localhost/api/converter/ocr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pages: [
          { mimeType: "image/jpeg", dataBase64: "A".repeat(1_800_000) },
          {
            mimeType: "image/jpeg",
            dataBase64: "B".repeat(MAX_OCR_TOTAL_BASE64_CHARS - 1_800_000 + 1),
          },
        ],
      }),
    });
    const oversizedTotalRes = await handleOcrRequest(oversizedTotalReq, {
      verifyRequest: allowUser,
    });
    expect(oversizedTotalRes.status).toBe(400);
    const oversizedBody = (await oversizedTotalRes.json()) as { error: string };
    expect(oversizedBody.error).not.toMatch(FORBIDDEN_TERMS_RE);

    // pageLabel > 60 chars returns clean Vietnamese 400
    const longLabelReq = new Request("http://localhost/api/converter/ocr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pages: [
          {
            mimeType: "image/jpeg",
            dataBase64: SAMPLE_BASE64,
            pageLabel: "Trang ".repeat(15),
          },
        ],
      }),
    });
    const longLabelRes = await handleOcrRequest(longLabelReq, {
      verifyRequest: allowUser,
    });
    expect(longLabelRes.status).toBe(400);
    const longLabelBody = (await longLabelRes.json()) as { error: string };
    expect(longLabelBody.error).toBe("Nhãn trang không hợp lệ hoặc quá dài.");

    // Non-object JSON body and missing/wrong-type pages return Vietnamese 400 without English Zod text
    for (const invalidBody of ["\"plain-string\"", "null", "[]", "{}"]) {
      const nonObjectReq = new Request("http://localhost/api/converter/ocr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: invalidBody,
      });
      const nonObjectRes = await handleOcrRequest(nonObjectReq, {
        verifyRequest: allowUser,
      });
      expect(nonObjectRes.status).toBe(400);
      const nonObjectBody = (await nonObjectRes.json()) as { error: string };
      expect(nonObjectBody.error).toBe("Dữ liệu ảnh gửi lên không hợp lệ.");
    }
  });

  it("returns 200 with { text, pageCount } and Cache-Control: no-store on valid request", async () => {
    const req = new Request("http://localhost/api/converter/ocr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pages: [
          { mimeType: "image/jpeg", dataBase64: SAMPLE_BASE64, pageLabel: "Trang 1" },
          { mimeType: "image/png", dataBase64: SAMPLE_BASE64, pageLabel: "Trang 2" },
        ],
      }),
    });

    const res = await handleOcrRequest(req, {
      verifyRequest: allowUser,
      createInteraction: async () => ({
        output_text: "Đoạn văn bản trích xuất được.",
      }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({
      text: "Đoạn văn bản trích xuất được.",
      pageCount: 2,
    });
  });

  it("returns 429 and 503 Vietnamese errors without leaking technical jargon", async () => {
    const makeReq = () =>
      new Request("http://localhost/api/converter/ocr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pages: [{ mimeType: "image/jpeg", dataBase64: SAMPLE_BASE64 }],
        }),
      });

    const res429 = await handleOcrRequest(makeReq(), {
      verifyRequest: allowUser,
      createInteraction: async () => {
        throw Object.assign(new Error("429 quota exceeded"), { status: 429 });
      },
    });
    expect(res429.status).toBe(429);
    expect(res429.headers.get("Cache-Control")).toBe("no-store");
    const body429 = (await res429.json()) as { error: string; code: string };
    expect(body429.code).toBe("RATE_LIMITED");
    expect(body429.error).not.toMatch(FORBIDDEN_TERMS_RE);

    const res503 = await handleOcrRequest(makeReq(), {
      verifyRequest: allowUser,
      createInteraction: async () => {
        throw Object.assign(new Error("Gemini model Vercel timeout"), {
          status: 503,
        });
      },
    });
    expect(res503.status).toBe(503);
    const body503 = (await res503.json()) as { error: string; code: string };
    expect(body503.error).not.toMatch(FORBIDDEN_TERMS_RE);
  });
});
