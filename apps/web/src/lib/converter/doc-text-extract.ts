export const MAX_ASSIST_TEXT_CHARS = 24_000;
export const MIN_ASSIST_TEXT_CHARS = 20;
export const MAX_ASSIST_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_ASSIST_PDF_PAGES = 25;
export const MIN_PDF_SELECTABLE_CHARS = 40;

export interface ExtractedDocText {
  text: string;
  sourceName: string;
  truncated: boolean;
  pageCount?: number;
}

export interface PdfTextContentItemLike {
  str?: string;
  hasEOL?: boolean;
}

export interface PdfPageTextLike {
  getTextContent: () => Promise<{
    items: ReadonlyArray<PdfTextContentItemLike | object>;
  }>;
  cleanup?: () => void;
}

export interface PdfDocumentLike {
  numPages: number;
  getPage: (pageNumber: number) => Promise<PdfPageTextLike>;
  cleanup?: () => Promise<void> | void;
  destroy?: () => Promise<void> | void;
}

export interface DocExtractDeps {
  loadPdfDocument?: (bytes: Uint8Array) => Promise<PdfDocumentLike>;
}

/**
 * Structured error thrown during local browser text extraction.
 */
export class DocExtractError extends Error {
  readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = "DocExtractError";
    this.code = code;
  }
}

type SupportedDocFormat = "txt_md" | "docx" | "pdf";

const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const SCANNED_PDF_MESSAGE =
  "File PDF này có vẻ là bản scan dạng ảnh (không có lớp chữ chọn được). Hãy dùng tab Trích chữ (OCR) ngay bên cạnh để tách chữ trước, rồi bấm Đưa sang Tóm tắt.";

function stripFileExtension(fileName: string): string {
  const base = fileName.replace(/\.[^./\\]+$/, "").trim();
  return base || "Tài liệu";
}

function detectDocumentFormat(file: File): SupportedDocFormat | null {
  const nameLower = (file.name ?? "").trim().toLowerCase();
  const mimeLower = (file.type ?? "").split(";")[0].trim().toLowerCase();

  if (nameLower.endsWith(".pdf")) {
    return "pdf";
  }
  if (nameLower.endsWith(".docx")) {
    return "docx";
  }
  if (nameLower.endsWith(".txt") || nameLower.endsWith(".md")) {
    return "txt_md";
  }

  const hasExtension = /\.[^./\\]+$/.test(nameLower);
  if (hasExtension) {
    return null;
  }

  if (mimeLower === "application/pdf") {
    return "pdf";
  }
  if (mimeLower === DOCX_MIME) {
    return "docx";
  }
  if (
    mimeLower === "text/plain" ||
    mimeLower === "text/markdown" ||
    mimeLower === "text/x-markdown"
  ) {
    return "txt_md";
  }

  return null;
}

function decodeXmlEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-fA-F]+|#X[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g,
    (match, entity: string) => {
      switch (entity) {
        case "amp":
          return "&";
        case "lt":
          return "<";
        case "gt":
          return ">";
        case "quot":
          return '"';
        case "apos":
          return "'";
        default: {
          const isHex = entity.startsWith("#x") || entity.startsWith("#X");
          const codePoint = Number.parseInt(
            isHex ? entity.slice(2) : entity.slice(1),
            isHex ? 16 : 10
          );
          if (
            !Number.isFinite(codePoint) ||
            codePoint < 0 ||
            codePoint > 0x10ffff
          ) {
            return match;
          }
          try {
            return String.fromCodePoint(codePoint);
          } catch {
            return match;
          }
        }
      }
    }
  );
}

/**
 * Extracts plain text from WordprocessingML (`word/document.xml`) without DOMParser.
 */
export function extractTextFromDocxXml(xml: string): string {
  if (typeof xml !== "string" || xml.length === 0) {
    return "";
  }

  const normalizedXml = xml
    .replace(/\r\n|\r/g, "\n")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<w:tab(?:\s[^>]*)?\/>|<w:tab(?:\s[^>]*)?><\/w:tab>/gi, "\t")
    .replace(
      /<w:(?:br|cr)(?:\s[^>]*)?\/>|<w:(?:br|cr)(?:\s[^>]*)?><\/w:(?:br|cr)>/gi,
      "\n"
    );

  const paragraphs = normalizedXml
    .split(/(?:<\/w:p>|<w:p(?:\s[^>]*)?\/>)/i)
    .map((chunk) =>
      decodeXmlEntities(chunk.replace(/<[^>]+>/g, "")).trim()
    );

  return paragraphs
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function readFileBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === "function") {
    return new Uint8Array(await file.arrayBuffer());
  }

  if (typeof FileReader !== "undefined") {
    return new Promise<Uint8Array>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result instanceof ArrayBuffer) {
          resolve(new Uint8Array(reader.result));
        } else {
          reject(
            new DocExtractError(
              "Không thể đọc dữ liệu từ file này.",
              "READ_FAILED"
            )
          );
        }
      };
      reader.onerror = () =>
        reject(
          new DocExtractError(
            "Không thể đọc dữ liệu từ file này.",
            "READ_FAILED"
          )
        );
      reader.readAsArrayBuffer(file);
    });
  }

  throw new DocExtractError(
    "Trình duyệt hiện tại không hỗ trợ đọc file trực tiếp.",
    "READ_FAILED"
  );
}

async function readFileAsTextUtf8(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }

  if (typeof FileReader !== "undefined") {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () =>
        resolve(typeof reader.result === "string" ? reader.result : "");
      reader.onerror = () =>
        reject(
          new DocExtractError(
            "Không thể đọc nội dung file văn bản này.",
            "READ_FAILED"
          )
        );
      reader.readAsText(file, "utf-8");
    });
  }

  const bytes = await readFileBytes(file);
  return new TextDecoder("utf-8").decode(bytes);
}

async function extractDocxText(file: File): Promise<string> {
  const bytes = await readFileBytes(file);
  if (bytes.byteLength === 0) {
    throw new DocExtractError(
      "File tài liệu đang rỗng hoặc không hợp lệ.",
      "EMPTY_FILE"
    );
  }

  const JSZip = (await import("jszip")).default;
  let zip: Awaited<ReturnType<typeof JSZip.loadAsync>>;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new DocExtractError(
      "Không thể đọc file DOCX. Vui lòng kiểm tra file không bị hỏng hoặc đặt mật khẩu.",
      "CORRUPT_DOCX"
    );
  }

  const documentXmlFile = zip.file("word/document.xml");
  if (!documentXmlFile) {
    throw new DocExtractError(
      "File DOCX không đúng cấu trúc tài liệu hợp lệ.",
      "INVALID_DOCX"
    );
  }

  const xml = await documentXmlFile.async("string");
  return extractTextFromDocxXml(xml);
}

async function defaultLoadPdfDocument(
  bytes: Uint8Array
): Promise<PdfDocumentLike> {
  const pdfjsLib = await import("pdfjs-dist");
  if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url
    ).toString();
  }

  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(bytes) });
  try {
    const pdfDoc = await loadingTask.promise;
    return {
      numPages: pdfDoc.numPages,
      getPage: (pageNumber: number) => pdfDoc.getPage(pageNumber),
      cleanup: () => pdfDoc.cleanup(),
      destroy: async () => {
        await pdfDoc.cleanup().catch(() => {});
        await loadingTask.destroy().catch(() => {});
      },
    };
  } catch (err) {
    await loadingTask.destroy().catch(() => {});
    throw err;
  }
}

function joinPdfPageText(
  items: ReadonlyArray<PdfTextContentItemLike | object>
): string {
  const lines: string[] = [];
  let lineParts: string[] = [];

  const flushLine = () => {
    const line = lineParts.join("").replace(/[ \t]{2,}/g, " ").trim();
    if (line.length > 0) {
      lines.push(line);
    }
    lineParts = [];
  };

  for (const item of items) {
    const candidate = item as PdfTextContentItemLike | null | undefined;
    const rawStr = typeof candidate?.str === "string" ? candidate.str : "";
    if (rawStr.length > 0) {
      const prev = lineParts.length > 0 ? lineParts[lineParts.length - 1] : "";
      if (
        prev.length > 0 &&
        !/\s$/.test(prev) &&
        !/^[\s,.;:!?)\]]/.test(rawStr)
      ) {
        lineParts.push(" ");
      }
      lineParts.push(rawStr);
    }
    if (candidate?.hasEOL) {
      flushLine();
    }
  }

  flushLine();
  return lines.join("\n");
}

async function extractPdfText(
  file: File,
  deps?: DocExtractDeps
): Promise<{ text: string; pageCount: number }> {
  const bytes = await readFileBytes(file);
  if (bytes.byteLength === 0) {
    throw new DocExtractError(
      "File tài liệu đang rỗng hoặc không hợp lệ.",
      "EMPTY_FILE"
    );
  }

  const loadPdfDocument = deps?.loadPdfDocument ?? defaultLoadPdfDocument;
  let pdfDoc: PdfDocumentLike | null = null;

  try {
    pdfDoc = await loadPdfDocument(bytes);
    const totalPages = pdfDoc.numPages;
    if (!Number.isInteger(totalPages) || totalPages < 1) {
      throw new DocExtractError("File PDF không có trang nào.", "EMPTY_PDF");
    }

    const pagesToRead = Math.min(totalPages, MAX_ASSIST_PDF_PAGES);
    const pageTexts: string[] = [];

    for (let pageNum = 1; pageNum <= pagesToRead; pageNum += 1) {
      const page = await pdfDoc.getPage(pageNum);
      try {
        const content = await page.getTextContent();
        const items = Array.isArray(content?.items) ? content.items : [];
        const pageText = joinPdfPageText(items);
        if (pageText.length > 0) {
          pageTexts.push(pageText);
        }
      } finally {
        page.cleanup?.();
      }
    }

    const combined = pageTexts.join("\n\n").trim();
    if (combined.length < MIN_PDF_SELECTABLE_CHARS) {
      throw new DocExtractError(SCANNED_PDF_MESSAGE, "SCANNED_PDF");
    }

    return { text: combined, pageCount: totalPages };
  } catch (err) {
    if (err instanceof DocExtractError) {
      throw err;
    }
    if (
      err instanceof Error &&
      (err.name === "PasswordException" || /password|encrypt/i.test(err.message))
    ) {
      throw new DocExtractError(
        "File PDF đang được đặt mật khẩu hoặc mã hóa nên chưa thể đọc chữ.",
        "ENCRYPTED_PDF"
      );
    }
    throw new DocExtractError(
      "Không thể đọc file PDF. Vui lòng kiểm tra lại định dạng file.",
      "CORRUPT_PDF"
    );
  } finally {
    if (pdfDoc) {
      if (typeof pdfDoc.destroy === "function") {
        await Promise.resolve(pdfDoc.destroy()).catch(() => {});
      } else if (typeof pdfDoc.cleanup === "function") {
        await Promise.resolve(pdfDoc.cleanup()).catch(() => {});
      }
    }
  }
}

/**
 * Extracts plain text locally from `.txt`, `.md`, `.docx`, or selectable `.pdf` files.
 */
export async function extractLocalDocumentText(
  file: File,
  deps?: DocExtractDeps
): Promise<ExtractedDocText> {
  if (!file || typeof file.size !== "number" || file.size <= 0) {
    throw new DocExtractError(
      "File tài liệu đang rỗng hoặc không hợp lệ.",
      "EMPTY_FILE"
    );
  }

  if (file.size > MAX_ASSIST_FILE_BYTES) {
    throw new DocExtractError(
      "Dung lượng file vượt quá giới hạn 15 MB.",
      "FILE_TOO_LARGE"
    );
  }

  const format = detectDocumentFormat(file);
  if (!format) {
    throw new DocExtractError(
      "Định dạng file chưa được hỗ trợ. Vui lòng chọn file PDF, DOCX, TXT hoặc MD.",
      "UNSUPPORTED_FORMAT"
    );
  }

  const sourceName = stripFileExtension(file.name ?? "");
  let rawText = "";
  let pageCount: number | undefined;

  if (format === "txt_md") {
    rawText = await readFileAsTextUtf8(file);
  } else if (format === "docx") {
    rawText = await extractDocxText(file);
  } else {
    const pdfRes = await extractPdfText(file, deps);
    rawText = pdfRes.text;
    pageCount = pdfRes.pageCount;
  }

  const normalized = rawText.replace(/\r\n|\r/g, "\n").trim();
  if (!normalized) {
    throw new DocExtractError(
      "File không có nội dung chữ để xử lý.",
      "EMPTY_TEXT"
    );
  }

  const exceededChars = normalized.length > MAX_ASSIST_TEXT_CHARS;
  const exceededPages =
    typeof pageCount === "number" && pageCount > MAX_ASSIST_PDF_PAGES;
  const text = exceededChars
    ? normalized.slice(0, MAX_ASSIST_TEXT_CHARS).trimEnd()
    : normalized;

  return {
    text,
    sourceName,
    truncated: exceededChars || exceededPages,
    ...(typeof pageCount === "number" ? { pageCount } : {}),
  };
}
