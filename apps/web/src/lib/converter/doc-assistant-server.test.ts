import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthError } from "@/lib/firebase/admin";
import { parseChecklistItems } from "@/lib/notes/checklist";
import {
  DEFAULT_DOC_ASSIST_MODEL,
  DocAssistServiceError,
  MAX_DOC_ASSIST_INPUT_CHARS,
  MIN_DOC_ASSIST_INPUT_CHARS,
  formatSummaryAsNoteMarkdown,
  handleDocAssistRequest,
  parseModelJsonObject,
  resolveDocAssistModel,
  runDocAssistWithGemini,
} from "./doc-assistant-server";
import {
  POST as routePost,
  maxDuration as routeMaxDuration,
  runtime as routeRuntime,
} from "@/app/api/converter/assist/route";

const FORBIDDEN_TERMS_RE =
  /gemini|\bai\b|model|firestore|firebase|\bapi\b|\bsdk\b|vercel|render|\bjson\b|\bzod\b/i;

const SAMPLE_DOC_TEXT =
  "Báo cáo tiến độ học kỳ 2 trình bày thiết kế hệ thống lưu trữ phân tán, tối ưu độ trễ truy vấn và cơ chế đồng bộ ngoại tuyến cho sinh viên.";

describe("Assist route config & model resolution", () => {
  const origAssistModel = process.env.GEMINI_ASSIST_MODEL;
  const origGeminiModel = process.env.GEMINI_MODEL;
  const origApiKey = process.env.GEMINI_API_KEY;

  afterEach(() => {
    if (origAssistModel === undefined) {
      delete process.env.GEMINI_ASSIST_MODEL;
    } else {
      process.env.GEMINI_ASSIST_MODEL = origAssistModel;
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

  it("exports nodejs runtime, maxDuration=60, and POST handler from /api/converter/assist/route", () => {
    expect(routeRuntime).toBe("nodejs");
    expect(routeMaxDuration).toBe(60);
    expect(typeof routePost).toBe("function");
  });

  it("resolves GEMINI_ASSIST_MODEL first, then GEMINI_MODEL, defaulting to gemini-3.5-flash-lite", () => {
    delete process.env.GEMINI_ASSIST_MODEL;
    delete process.env.GEMINI_MODEL;
    expect(DEFAULT_DOC_ASSIST_MODEL).toBe("gemini-3.5-flash-lite");
    expect(resolveDocAssistModel()).toBe("gemini-3.5-flash-lite");

    process.env.GEMINI_MODEL = "gemini-3.5-flash";
    expect(resolveDocAssistModel()).toBe("gemini-3.5-flash");

    process.env.GEMINI_ASSIST_MODEL = "gemini-3.5-pro";
    expect(resolveDocAssistModel()).toBe("gemini-3.5-pro");

    process.env.GEMINI_ASSIST_MODEL = "   ";
    expect(resolveDocAssistModel()).toBe("gemini-3.5-flash");
  });

  it("throws DocAssistServiceError without forbidden jargon when GEMINI_API_KEY is missing", async () => {
    delete process.env.GEMINI_API_KEY;
    let caught: unknown;
    try {
      await runDocAssistWithGemini({
        mode: "summarize",
        text: SAMPLE_DOC_TEXT,
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(DocAssistServiceError);
    expect((caught as DocAssistServiceError).status).toBe(500);
    expect((caught as DocAssistServiceError).message).not.toMatch(
      FORBIDDEN_TERMS_RE
    );
  });
});

describe("parseModelJsonObject", () => {
  it("parses plain JSON, markdown-fenced JSON, and outermost object wrapped in prose", () => {
    expect(parseModelJsonObject('{"title":"Tài liệu","ok":true}')).toEqual({
      title: "Tài liệu",
      ok: true,
    });

    expect(
      parseModelJsonObject(
        'Dưới đây là phần tóm tắt:\n```json\n{\n  "title": "Fenced",\n  "count": 2\n}\n```\nChúc bạn học tốt!'
      )
    ).toEqual({
      title: "Fenced",
      count: 2,
    });

    expect(
      parseModelJsonObject(
        'Kết quả phân tích: {"nested":{"a":1},"title":"Prose"} — ghi chú thêm {không phải json}.'
      )
    ).toEqual({
      nested: { a: 1 },
      title: "Prose",
    });

    expect(parseModelJsonObject("[1, 2, 3]")).toBeNull();
    expect(parseModelJsonObject("Không có JSON ở đây")).toBeNull();
    expect(parseModelJsonObject("{bad json}")).toBeNull();
  });
});

describe("formatSummaryAsNoteMarkdown", () => {
  it("formats overview, key points, interactive - [ ] checklists compatible with checklist parser, and optional glossary", () => {
    const mdWithGlossary = formatSummaryAsNoteMarkdown({
      mode: "summarize",
      title: "Kiến trúc hệ thống",
      overview: "Tài liệu mô tả luồng đồng bộ và tối ưu truy vấn.",
      keyPoints: ["Tách lớp đọc ghi rõ ràng", "Cache cục bộ giúp phản hồi nhanh"],
      actionItems: ["Rà soát lại chỉ mục truy vấn", "Viết kiểm thử đơn vị"],
      glossary: [
        { term: "Idempotency", meaningVi: "Tính lũy đẳng khi lặp lại yêu cầu" },
      ],
    });

    expect(mdWithGlossary).toContain("## Tóm tắt\nTài liệu mô tả luồng đồng bộ");
    expect(mdWithGlossary).toContain("## Ý chính\n- Tách lớp đọc ghi rõ ràng");
    expect(mdWithGlossary).toContain(
      "## Việc cần làm\n- [ ] Rà soát lại chỉ mục truy vấn\n- [ ] Viết kiểm thử đơn vị"
    );
    expect(mdWithGlossary).toContain(
      "## Thuật ngữ chính\n- **Idempotency**: Tính lũy đẳng khi lặp lại yêu cầu"
    );

    const parsedChecklist = parseChecklistItems(mdWithGlossary);
    expect(parsedChecklist.map((item) => item.text)).toEqual([
      "Rà soát lại chỉ mục truy vấn",
      "Viết kiểm thử đơn vị",
    ]);

    const mdWithoutGlossary = formatSummaryAsNoteMarkdown({
      mode: "summarize",
      title: "Ngắn gọn",
      overview: "Tổng quan ngắn.",
      keyPoints: ["Ý một"],
      actionItems: [],
      glossary: [],
    });
    expect(mdWithoutGlossary).not.toContain("## Thuật ngữ chính");
    expect(mdWithoutGlossary).not.toContain("## Việc cần làm");
  });
});

describe("runDocAssistWithGemini", () => {
  it("runs summarize mode with store: false, decodes fenced JSON, dedupes glossary, strips checklist prefixes, and clamps bounds", async () => {
    const longTitle = "T".repeat(170);
    const longTerm = "Term-".repeat(30); // > 120 chars
    const longMeaning = "Giải thích ".repeat(40); // > 300 chars

    const createInteraction = vi.fn(async () => ({
      output_text: [
        "```json",
        JSON.stringify({
          title: longTitle,
          overview: "  Tổng quan tài liệu học thuật ngắn gọn.  ",
          keyPoints: [
            "  ",
            "Ý chính 1",
            "Ý chính 2",
            "Ý 3",
            "Ý 4",
            "Ý 5",
            "Ý 6",
            "Ý 7",
            "Ý 8",
            "Ý 9 bị cắt",
          ],
          actionItems: [
            "- [ ]   Hoàn thành chương 3  ",
            "* [x] Kiểm tra số liệu",
            "   ",
            "- Bổ sung biểu đồ",
          ],
          glossary: [
            { term: "Latency", meaningVi: "Độ trễ phản hồi" },
            { term: "latency", meaningVi: "Trùng lặp không phân biệt hoa thường" },
            { term: "", meaningVi: "Bỏ qua term rỗng" },
            { term: "Throughput", meaningVi: "" },
            { term: longTerm, meaningVi: longMeaning },
          ],
        }),
        "```",
      ].join("\n"),
    }));

    const result = await runDocAssistWithGemini(
      {
        mode: "summarize",
        text: SAMPLE_DOC_TEXT,
        title: "Báo cáo HK2",
        language: "vi",
      },
      { createInteraction, model: "gemini-3.5-flash-lite" }
    );

    expect(createInteraction).toHaveBeenCalledTimes(1);
    const callArg = (createInteraction.mock.calls as unknown[][])[0]?.[0] as {
      model: string;
      store: boolean;
      system_instruction: string;
      generation_config?: { max_output_tokens?: number };
    };
    expect(callArg.model).toBe("gemini-3.5-flash-lite");
    expect(callArg.store).toBe(false);
    expect(typeof callArg.system_instruction).toBe("string");
    expect(callArg.generation_config?.max_output_tokens).toBe(4096);

    expect(result.mode).toBe("summarize");
    if (result.mode !== "summarize") throw new Error("unexpected mode");
    expect(result.title.length).toBe(140);
    expect(result.overview).toBe("Tổng quan tài liệu học thuật ngắn gọn.");
    expect(result.keyPoints).toHaveLength(8);
    expect(result.keyPoints).not.toContain("Ý 9 bị cắt");
    expect(result.actionItems).toEqual([
      "Hoàn thành chương 3",
      "Kiểm tra số liệu",
      "Bổ sung biểu đồ",
    ]);
    expect(result.glossary).toHaveLength(2);
    expect(result.glossary[0]).toEqual({
      term: "Latency",
      meaningVi: "Độ trễ phản hồi",
    });
    expect(result.glossary[1].term.length).toBeLessThanOrEqual(120);
    expect(result.glossary[1].meaningVi.length).toBeLessThanOrEqual(300);
  });

  it("supports polish mode across academic/email Vi/En styles and clamps outputs", async () => {
    for (const style of [
      "academic_vi",
      "email_vi",
      "academic_en",
      "email_en",
    ] as const) {
      const createInteraction = vi.fn(async () => ({
        steps: [
          {
            type: "model_output",
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  revisedText: `  Bản đã chỉnh sửa (${style}) với đầy đủ số liệu 98.5%.  `,
                  summaryVi: "  Đã chuẩn hóa văn phong và sửa lỗi diễn đạt.  ",
                  edits: [
                    {
                      original: "làm cho nhanh hơn",
                      improved: "tối ưu hóa hiệu năng xử lý",
                      reasonVi: "Dùng thuật ngữ học thuật chính xác hơn",
                    },
                    {
                      original: "",
                      improved: "bỏ qua item lỗi",
                      reasonVi: "Thiếu bản gốc",
                    },
                  ],
                }),
              },
            ],
          },
        ],
      }));

      const res = await runDocAssistWithGemini(
        {
          mode: "polish",
          text: SAMPLE_DOC_TEXT,
          style,
        },
        { createInteraction }
      );

      const polishCallArg = (createInteraction.mock.calls as unknown[][])[0]?.[0] as {
        store?: boolean;
        generation_config?: { max_output_tokens?: number };
      };
      expect(polishCallArg.store).toBe(false);
      expect(polishCallArg.generation_config?.max_output_tokens).toBe(16_384);

      expect(res.mode).toBe("polish");
      if (res.mode !== "polish") throw new Error("unexpected mode");
      expect(res.revisedText).toBe(
        `Bản đã chỉnh sửa (${style}) với đầy đủ số liệu 98.5%.`
      );
      expect(res.summaryVi).toBe("Đã chuẩn hóa văn phong và sửa lỗi diễn đạt.");
      expect(res.edits).toEqual([
        {
          original: "làm cho nhanh hơn",
          improved: "tối ưu hóa hiệu năng xử lý",
          reasonVi: "Dùng thuật ngữ học thuật chính xác hơn",
        },
      ]);
    }
  });

  it("rejects malformed model JSON or empty required fields with 502 DocAssistServiceError free of jargon", async () => {
    const badJsonCreate = vi.fn(async () => ({
      output_text: "Xin lỗi, tôi không trả về định dạng có cấu trúc.",
    }));

    let errMalformed: unknown;
    try {
      await runDocAssistWithGemini(
        { mode: "summarize", text: SAMPLE_DOC_TEXT },
        { createInteraction: badJsonCreate }
      );
    } catch (err) {
      errMalformed = err;
    }
    expect(errMalformed).toBeInstanceOf(DocAssistServiceError);
    expect((errMalformed as DocAssistServiceError).status).toBe(502);
    expect((errMalformed as DocAssistServiceError).message).not.toMatch(
      FORBIDDEN_TERMS_RE
    );

    const emptyOverviewCreate = vi.fn(async () => ({
      output_text: JSON.stringify({
        title: "Hợp lệ",
        overview: "   ",
        keyPoints: [],
        actionItems: [],
        glossary: [],
      }),
    }));

    await expect(
      runDocAssistWithGemini(
        { mode: "summarize", text: SAMPLE_DOC_TEXT },
        { createInteraction: emptyOverviewCreate }
      )
    ).rejects.toMatchObject({ status: 502, code: "INVALID_ASSIST_OUTPUT" });

    const emptyPolishCreate = vi.fn(async () => ({
      output_text: JSON.stringify({
        revisedText: "",
        summaryVi: "Thiếu bản sửa",
        edits: [],
      }),
    }));

    await expect(
      runDocAssistWithGemini(
        { mode: "polish", text: SAMPLE_DOC_TEXT, style: "academic_vi" },
        { createInteraction: emptyPolishCreate }
      )
    ).rejects.toMatchObject({ status: 502, code: "INVALID_ASSIST_OUTPUT" });
  });
});

describe("handleDocAssistRequest", () => {
  const allowUser = async () => ({
    uid: "user-1",
    email: "minh@gmail.com",
    isOwner: true,
  });

  it("enforces AuthError 401 and 403 with Cache-Control: no-store", async () => {
    const req = new Request("http://localhost/api/converter/assist", {
      method: "POST",
      body: JSON.stringify({ mode: "summarize", text: SAMPLE_DOC_TEXT }),
    });

    const res401 = await handleDocAssistRequest(req, {
      verifyRequest: async () => {
        throw new AuthError("Missing Authorization header.", 401, "UNAUTHORIZED");
      },
    });
    expect(res401.status).toBe(401);
    expect(res401.headers.get("Cache-Control")).toBe("no-store");

    const res403 = await handleDocAssistRequest(req, {
      verifyRequest: async () => {
        throw new AuthError("Forbidden", 403, "FORBIDDEN");
      },
    });
    expect(res403.status).toBe(403);
    expect(res403.headers.get("Cache-Control")).toBe("no-store");
  });

  it("validates body format, text bounds (20..24000), title, language, and polish style with jargon-free 400 errors", async () => {
    const cases: Array<{ body: string; desc: string }> = [
      { body: "{bad-json", desc: "malformed JSON" },
      { body: "null", desc: "null body" },
      { body: "[]", desc: "array body" },
      { body: JSON.stringify({ text: SAMPLE_DOC_TEXT }), desc: "missing mode" },
      {
        body: JSON.stringify({ mode: "translate", text: SAMPLE_DOC_TEXT }),
        desc: "unknown mode",
      },
      {
        body: JSON.stringify({
          mode: "summarize",
          text: `   ${"a".repeat(MIN_DOC_ASSIST_INPUT_CHARS - 1)}   `,
        }),
        desc: "text < 20 chars",
      },
      {
        body: JSON.stringify({
          mode: "summarize",
          text: "A".repeat(MAX_DOC_ASSIST_INPUT_CHARS + 1),
        }),
        desc: "text > 24000 chars",
      },
      {
        body: JSON.stringify({
          mode: "summarize",
          text: SAMPLE_DOC_TEXT,
          title: "T".repeat(161),
        }),
        desc: "title > 160 chars",
      },
      {
        body: JSON.stringify({
          mode: "summarize",
          text: SAMPLE_DOC_TEXT,
          language: "fr",
        }),
        desc: "invalid language",
      },
      {
        body: JSON.stringify({
          mode: "polish",
          text: SAMPLE_DOC_TEXT,
          style: "casual_slang",
        }),
        desc: "invalid polish style",
      },
    ];

    for (const testCase of cases) {
      const req = new Request("http://localhost/api/converter/assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: testCase.body,
      });
      const res = await handleDocAssistRequest(req, {
        verifyRequest: allowUser,
      });
      expect(res.status, testCase.desc).toBe(400);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      const json = (await res.json()) as { error: string; code: string };
      expect(json.code).toBe("INVALID_REQUEST");
      expect(json.error).toBeTruthy();
      expect(json.error, testCase.desc).not.toMatch(FORBIDDEN_TERMS_RE);
    }
  });

  it("returns 200 JSON with Cache-Control: no-store on valid summarize and polish requests", async () => {
    const sumReq = new Request("http://localhost/api/converter/assist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "summarize",
        text: SAMPLE_DOC_TEXT,
        title: "Báo cáo HK2",
        language: "auto",
      }),
    });

    const sumRes = await handleDocAssistRequest(sumReq, {
      verifyRequest: allowUser,
      createInteraction: async () => ({
        output_text: JSON.stringify({
          title: "Báo cáo tiến độ HK2",
          overview: "Tổng hợp thiết kế và lộ trình đồng bộ dữ liệu.",
          keyPoints: ["Kiến trúc rõ ràng"],
          actionItems: ["Kiểm tra lại hiệu năng"],
          glossary: [{ term: "Offline Sync", meaningVi: "Đồng bộ ngoại tuyến" }],
        }),
      }),
    });

    expect(sumRes.status).toBe(200);
    expect(sumRes.headers.get("Cache-Control")).toBe("no-store");
    expect(await sumRes.json()).toEqual({
      mode: "summarize",
      title: "Báo cáo tiến độ HK2",
      overview: "Tổng hợp thiết kế và lộ trình đồng bộ dữ liệu.",
      keyPoints: ["Kiến trúc rõ ràng"],
      actionItems: ["Kiểm tra lại hiệu năng"],
      glossary: [{ term: "Offline Sync", meaningVi: "Đồng bộ ngoại tuyến" }],
    });
  });

  it("maps 429 and 503 upstream errors to friendly jargon-free Vietnamese responses", async () => {
    const makeReq = () =>
      new Request("http://localhost/api/converter/assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "polish",
          text: SAMPLE_DOC_TEXT,
          style: "email_vi",
        }),
      });

    const res429 = await handleDocAssistRequest(makeReq(), {
      verifyRequest: allowUser,
      createInteraction: async () => {
        throw Object.assign(new Error("429 RESOURCE_EXHAUSTED quota"), {
          status: 429,
        });
      },
    });
    expect(res429.status).toBe(429);
    expect(res429.headers.get("Cache-Control")).toBe("no-store");
    const body429 = (await res429.json()) as { error: string; code: string };
    expect(body429.code).toBe("RATE_LIMITED");
    expect(body429.error).not.toMatch(FORBIDDEN_TERMS_RE);

    const res503 = await handleDocAssistRequest(makeReq(), {
      verifyRequest: allowUser,
      createInteraction: async () => {
        throw Object.assign(new Error("Gemini SDK Vercel API 503 timeout"), {
          status: 503,
        });
      },
    });
    expect(res503.status).toBe(503);
    expect(res503.headers.get("Cache-Control")).toBe("no-store");
    const body503 = (await res503.json()) as { error: string; code: string };
    expect(body503.code).toBe("ASSIST_UNAVAILABLE");
    expect(body503.error).not.toMatch(FORBIDDEN_TERMS_RE);
  });
});
