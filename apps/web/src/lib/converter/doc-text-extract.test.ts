import JSZip from "jszip";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DocExtractError,
  MAX_ASSIST_FILE_BYTES,
  MAX_ASSIST_PDF_PAGES,
  MAX_ASSIST_TEXT_CHARS,
  MIN_ASSIST_TEXT_CHARS,
  MIN_PDF_SELECTABLE_CHARS,
  extractLocalDocumentText,
  extractTextFromDocxXml,
  type PdfDocumentLike,
} from "./doc-text-extract";

const FORBIDDEN_TERMS_RE =
  /gemini|\bai\b|model|firestore|firebase|\bapi\b|\bsdk\b|vercel|render|\bjson\b|\bzod\b/i;

const pdfjsMockState = vi.hoisted(() => ({
  workerSrcSet: "",
  numPages: 1,
  pageTexts: ["Nội dung PDF mẫu tiếng Việt đủ dài hơn bốn mươi ký tự để trích xuất."],
  failPassword: false,
  pageCleanupSpy: vi.fn(),
  docCleanupSpy: vi.fn().mockResolvedValue(undefined),
  taskDestroySpy: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: {
    get workerSrc() {
      return pdfjsMockState.workerSrcSet;
    },
    set workerSrc(val: string) {
      pdfjsMockState.workerSrcSet = val;
    },
  },
  getDocument: vi.fn(() => ({
    promise: pdfjsMockState.failPassword
      ? Promise.reject(
          Object.assign(new Error("Password required"), {
            name: "PasswordException",
          })
        )
      : Promise.resolve({
          numPages: pdfjsMockState.numPages,
          getPage: vi.fn(async (pageNum: number) => ({
            getTextContent: vi.fn(async () => ({
              items: [
                {
                  str: pdfjsMockState.pageTexts[pageNum - 1] ?? "",
                  hasEOL: true,
                },
              ],
            })),
            cleanup: pdfjsMockState.pageCleanupSpy,
          })),
          cleanup: pdfjsMockState.docCleanupSpy,
        }),
    destroy: pdfjsMockState.taskDestroySpy,
  })),
}));

describe("doc-text-extract constants", () => {
  it("exports expected thresholds and ceilings", () => {
    expect(MAX_ASSIST_TEXT_CHARS).toBe(24_000);
    expect(MIN_ASSIST_TEXT_CHARS).toBe(20);
    expect(MAX_ASSIST_FILE_BYTES).toBe(15 * 1024 * 1024);
    expect(MAX_ASSIST_PDF_PAGES).toBe(25);
    expect(MIN_PDF_SELECTABLE_CHARS).toBe(40);
  });
});

describe("extractTextFromDocxXml", () => {
  it("decodes paragraphs, tabs, line breaks, and XML entities without double-unescaping", () => {
    const xml = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
      "<w:body>",
      "<w:p><w:r><w:t>Báo cáo &amp; Phân tích: &lt;A&gt; &quot;Test&quot; &apos;OK&apos;</w:t></w:r></w:p>",
      '<w:p><w:r><w:t>Cột 1</w:t><w:tab/><w:t>Cột 2</w:t><w:br w:type="textWrapping"/><w:t>Gạch nối &#8211; và dài &#x2014;</w:t><w:cr/><w:t>Escaped &amp;lt;tag&amp;gt;</w:t></w:r></w:p>',
      "<w:p><w:pPr/></w:p>",
      "<w:p/>",
      "<w:p/>",
      "<w:p><w:r><w:t>  Đoạn cuối cùng  </w:t></w:r></w:p>",
      "</w:body>",
      "</w:document>",
    ].join("");

    const extracted = extractTextFromDocxXml(xml);
    expect(extracted).toBe(
      [
        'Báo cáo & Phân tích: <A> "Test" \'OK\'',
        "Cột 1\tCột 2\nGạch nối – và dài —\nEscaped &lt;tag&gt;",
        "",
        "Đoạn cuối cùng",
      ].join("\n")
    );
  });
});

describe("extractLocalDocumentText", () => {
  beforeEach(() => {
    pdfjsMockState.workerSrcSet = "";
    pdfjsMockState.numPages = 1;
    pdfjsMockState.pageTexts = [
      "Nội dung PDF mẫu tiếng Việt đủ dài hơn bốn mươi ký tự để trích xuất.",
    ];
    pdfjsMockState.failPassword = false;
    pdfjsMockState.pageCleanupSpy.mockClear();
    pdfjsMockState.docCleanupSpy.mockClear();
    pdfjsMockState.taskDestroySpy.mockClear();
  });

  it("extracts UTF-8 text from .txt and .md files and strips extension for sourceName", async () => {
    const mdFile = new File(
      ["# Đề cương HK2\n\nNội dung chi tiết về kiến trúc hệ thống phân tán."],
      "Bao_cao_HK2.v2.md",
      { type: "text/markdown" }
    );

    const res = await extractLocalDocumentText(mdFile);
    expect(res).toEqual({
      text: "# Đề cương HK2\n\nNội dung chi tiết về kiến trúc hệ thống phân tán.",
      sourceName: "Bao_cao_HK2.v2",
      truncated: false,
    });

    const txtFile = new File(
      ["Ghi chú phỏng vấn thực tập Backend Engineer tại Hà Nội."],
      "phong-van.txt",
      { type: "" }
    );
    Object.defineProperty(txtFile, "text", { value: undefined });

    const fallbackRes = await extractLocalDocumentText(txtFile);
    expect(fallbackRes.text).toBe(
      "Ghi chú phỏng vấn thực tập Backend Engineer tại Hà Nội."
    );
    expect(fallbackRes.sourceName).toBe("phong-van");
    expect(fallbackRes.truncated).toBe(false);
  });

  it("truncates text exceeding MAX_ASSIST_TEXT_CHARS and sets truncated: true", async () => {
    const longContent = "A".repeat(MAX_ASSIST_TEXT_CHARS + 500);
    const file = new File([longContent], "dai.txt", { type: "text/plain" });

    const res = await extractLocalDocumentText(file);
    expect(res.text.length).toBe(MAX_ASSIST_TEXT_CHARS);
    expect(res.truncated).toBe(true);
    expect(res.sourceName).toBe("dai");
  });

  it("extracts text from a real JSZip .docx archive and rejects corrupt/missing document.xml", async () => {
    const zip = new JSZip();
    zip.file(
      "word/document.xml",
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
        "<w:body>",
        "<w:p><w:r><w:t>Chương 1: Tổng quan đề tài khóa luận tốt nghiệp.</w:t></w:r></w:p>",
        "<w:p><w:r><w:t>Mục tiêu: Tối ưu hiệu năng &amp; độ tin cậy &#x2014; thử nghiệm thực tế.</w:t></w:r></w:p>",
        "</w:body>",
        "</w:document>",
      ].join("")
    );
    const docxBytes = await zip.generateAsync({ type: "arraybuffer" });
    const docxFile = new File([docxBytes], "Khoa_luan.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });

    const res = await extractLocalDocumentText(docxFile);
    expect(res).toEqual({
      text: "Chương 1: Tổng quan đề tài khóa luận tốt nghiệp.\nMục tiêu: Tối ưu hiệu năng & độ tin cậy — thử nghiệm thực tế.",
      sourceName: "Khoa_luan",
      truncated: false,
    });

    const invalidZip = new JSZip();
    invalidZip.file("word/styles.xml", "<styles/>");
    const invalidBytes = await invalidZip.generateAsync({ type: "arraybuffer" });
    const invalidDocx = new File([invalidBytes], "broken.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });

    await expect(extractLocalDocumentText(invalidDocx)).rejects.toBeInstanceOf(
      DocExtractError
    );

    const corruptDocx = new File(["not-a-zip"], "corrupt.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    await expect(extractLocalDocumentText(corruptDocx)).rejects.toBeInstanceOf(
      DocExtractError
    );
  });

  it("extracts selectable PDF text via pdfjs-dist, configures workerSrc, and cleans up resources", async () => {
    pdfjsMockState.numPages = 2;
    pdfjsMockState.pageTexts = [
      "Trang 1: Giới thiệu đề tài quản lý học tập cá nhân cho sinh viên.",
      "Trang 2: Kiến trúc hệ thống gồm xác thực người dùng và đồng bộ ngoại tuyến.",
    ];

    const pdfFile = new File(["%PDF-1.4\n"], "Bao_cao_HK2.pdf", {
      type: "application/pdf",
    });

    const res = await extractLocalDocumentText(pdfFile);
    expect(pdfjsMockState.workerSrcSet).toContain("pdf.worker.min.mjs");
    expect(res.sourceName).toBe("Bao_cao_HK2");
    expect(res.pageCount).toBe(2);
    expect(res.truncated).toBe(false);
    expect(res.text).toContain("Trang 1: Giới thiệu đề tài");
    expect(res.text).toContain("Trang 2: Kiến trúc hệ thống");
    expect(pdfjsMockState.pageCleanupSpy).toHaveBeenCalledTimes(2);
    expect(pdfjsMockState.docCleanupSpy).toHaveBeenCalledTimes(1);
    expect(pdfjsMockState.taskDestroySpy).toHaveBeenCalledTimes(1);
  });

  it("caps PDF extraction at MAX_ASSIST_PDF_PAGES (25), sets truncated=true, and calls pdf.destroy in finally", async () => {
    const destroySpy = vi.fn().mockResolvedValue(undefined);
    const getPageSpy = vi.fn(async (pageNum: number) => ({
      getTextContent: async () => ({
        items: [
          { str: `Trang ${pageNum}: Nội dung bài giảng học phần.`, hasEOL: true },
        ],
      }),
    }));
    const fakePdf: PdfDocumentLike = {
      numPages: 30,
      getPage: getPageSpy,
      destroy: destroySpy,
    };

    const pdfFile = new File(["%PDF-1.4\n"], "Giao_trinh.pdf", {
      type: "application/pdf",
    });

    const res = await extractLocalDocumentText(pdfFile, {
      loadPdfDocument: async () => fakePdf,
    });

    expect(getPageSpy).toHaveBeenCalledTimes(MAX_ASSIST_PDF_PAGES);
    expect(res.pageCount).toBe(30);
    expect(res.truncated).toBe(true);
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  it("throws SCANNED_PDF error directing to Tab 6 OCR when PDF selectable text is < 40 chars", async () => {
    const destroySpy = vi.fn().mockResolvedValue(undefined);
    const fakeScannedPdf: PdfDocumentLike = {
      numPages: 3,
      getPage: async () => ({
        getTextContent: async () => ({
          items: [{ str: "   1   ", hasEOL: true }],
        }),
      }),
      destroy: destroySpy,
    };

    const scannedFile = new File(["%PDF-1.4\n"], "scan.pdf", {
      type: "application/pdf",
    });

    let caught: unknown;
    try {
      await extractLocalDocumentText(scannedFile, {
        loadPdfDocument: async () => fakeScannedPdf,
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(DocExtractError);
    expect((caught as DocExtractError).code).toBe("SCANNED_PDF");
    expect((caught as DocExtractError).message).toBe(
      "File PDF này có vẻ là bản scan dạng ảnh (không có lớp chữ chọn được). Hãy dùng tab Trích chữ (OCR) ngay bên cạnh để tách chữ trước, rồi bấm Đưa sang Tóm tắt."
    );
    expect((caught as DocExtractError).message).not.toMatch(FORBIDDEN_TERMS_RE);
    expect(destroySpy).toHaveBeenCalledTimes(1);
  });

  it("rejects empty files, >15MB files, encrypted PDFs, and unsupported formats with jargon-free Vietnamese errors", async () => {
    const emptyFile = new File([], "empty.txt", { type: "text/plain" });
    await expect(extractLocalDocumentText(emptyFile)).rejects.toMatchObject({
      code: "EMPTY_FILE",
    });

    const oversizedFile = {
      name: "huge.pdf",
      type: "application/pdf",
      size: MAX_ASSIST_FILE_BYTES + 1,
    } as File;
    let oversizedErr: unknown;
    try {
      await extractLocalDocumentText(oversizedFile);
    } catch (err) {
      oversizedErr = err;
    }
    expect(oversizedErr).toBeInstanceOf(DocExtractError);
    expect((oversizedErr as DocExtractError).code).toBe("FILE_TOO_LARGE");
    expect((oversizedErr as DocExtractError).message).not.toMatch(
      FORBIDDEN_TERMS_RE
    );

    const unsupportedFile = new File(["binary"], "photo.png", {
      type: "image/png",
    });
    let unsupportedErr: unknown;
    try {
      await extractLocalDocumentText(unsupportedFile);
    } catch (err) {
      unsupportedErr = err;
    }
    expect(unsupportedErr).toBeInstanceOf(DocExtractError);
    expect((unsupportedErr as DocExtractError).code).toBe("UNSUPPORTED_FORMAT");
    expect((unsupportedErr as DocExtractError).message).not.toMatch(
      FORBIDDEN_TERMS_RE
    );

    pdfjsMockState.failPassword = true;
    const encryptedPdf = new File(["%PDF-1.4\n"], "secret.pdf", {
      type: "application/pdf",
    });
    let encryptedErr: unknown;
    try {
      await extractLocalDocumentText(encryptedPdf);
    } catch (err) {
      encryptedErr = err;
    }
    expect(encryptedErr).toBeInstanceOf(DocExtractError);
    expect((encryptedErr as DocExtractError).code).toBe("ENCRYPTED_PDF");
    expect((encryptedErr as DocExtractError).message).not.toMatch(
      FORBIDDEN_TERMS_RE
    );
  });
});
