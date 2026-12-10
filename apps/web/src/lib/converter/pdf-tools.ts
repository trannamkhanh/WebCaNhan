import { PDFDocument, degrees } from "pdf-lib";

export const MAX_COMPRESS_PDF_PAGES = 60;

const MAX_COMPRESS_DIMENSION_PX = 3200;
const MAX_WATERMARK_TEXT_LENGTH = 80;
const MIN_WATERMARK_OPACITY = 0.05;
const MAX_WATERMARK_OPACITY = 0.85;
const SIGNATURE_MARGIN_PT = 24;
const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export type PdfCompressPreset = "light" | "balanced" | "sharp";

export interface PdfCompressResult {
  bytes: Uint8Array;
  originalBytes: number;
  compressedBytes: number;
  pageCount: number;
  savedPercent: number;
  alreadyOptimal: boolean;
}

export interface PdfWatermarkOptions {
  text: string;
  opacity: number;
  angleDeg: -45 | 0;
  layout: "center" | "tiled";
  pageNumbers1Based?: number[];
}

export type SignaturePosition =
  | "bottom-right"
  | "bottom-center"
  | "bottom-left";

export interface PdfSignatureOptions {
  signaturePngBytes: Uint8Array;
  pageNumbers1Based: number[];
  position: SignaturePosition;
  widthRatio: number;
}

const COMPRESS_PRESETS: Record<
  PdfCompressPreset,
  { scale: number; quality: number }
> = {
  light: { scale: 1.2, quality: 0.62 },
  balanced: { scale: 1.55, quality: 0.76 },
  sharp: { scale: 2.0, quality: 0.86 },
};

export class PdfToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PdfToolError";
  }
}

function createAbortError(message = "Đã hủy thao tác."): Error {
  const err = new Error(message);
  err.name = "AbortError";
  return err;
}

function throwIfAborted(signal: AbortSignal | undefined, message: string): void {
  if (signal?.aborted) {
    throw createAbortError(message);
  }
}

async function loadPdfDocumentSafe(buffer: Uint8Array): Promise<PDFDocument> {
  if (!(buffer instanceof Uint8Array) || buffer.byteLength === 0) {
    throw new Error("File PDF đang rỗng hoặc không hợp lệ.");
  }

  try {
    return await PDFDocument.load(buffer);
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (/encrypt|password/i.test(message)) {
      throw new Error(
        "File PDF đang được đặt mật khẩu hoặc mã hóa nên chưa thể xử lý."
      );
    }
    throw new Error(
      "Không thể đọc file PDF. Vui lòng kiểm tra lại định dạng file."
    );
  }
}

function validateTargetPages(
  pageNumbers1Based: number[] | undefined,
  totalPages: number,
  emptyMessage: string,
  defaultAllWhenOmitted: boolean
): number[] {
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    throw new Error("File PDF không có trang nào.");
  }

  if (pageNumbers1Based === undefined && defaultAllWhenOmitted) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  if (!Array.isArray(pageNumbers1Based) || pageNumbers1Based.length === 0) {
    throw new Error(emptyMessage);
  }

  const uniquePages = new Set<number>();
  for (const pageNum of pageNumbers1Based) {
    if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > totalPages) {
      throw new Error(
        `Trang ${pageNum} nằm ngoài phạm vi hợp lệ (1–${totalPages}).`
      );
    }
    uniquePages.add(pageNum);
  }

  return Array.from(uniquePages).sort((a, b) => a - b);
}

async function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number | undefined,
  errorMessage: string
): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) {
          resolve(result);
        } else {
          reject(new PdfToolError(errorMessage));
        }
      },
      mimeType,
      quality
    );
  });
}

async function renderVietnameseWatermarkPng(text: string): Promise<Uint8Array> {
  if (typeof document === "undefined") {
    throw new Error(
      "Tính năng đóng dấu watermark chỉ hoạt động trên trình duyệt."
    );
  }

  const canvas = document.createElement("canvas");
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Trình duyệt không hỗ trợ tạo ảnh watermark.");
    }

    const fontSize = 64;
    const fontSpec = `600 ${fontSize}px "Be Vietnam Pro", ui-sans-serif, system-ui, -apple-system, sans-serif`;
    ctx.font = fontSpec;
    const metrics = ctx.measureText(text);

    const measuredWidth = Math.max(Math.ceil(metrics.width), fontSize);
    const ascent =
      typeof metrics.actualBoundingBoxAscent === "number" &&
      metrics.actualBoundingBoxAscent > 0
        ? metrics.actualBoundingBoxAscent
        : fontSize * 0.9;
    const descent =
      typeof metrics.actualBoundingBoxDescent === "number" &&
      metrics.actualBoundingBoxDescent > 0
        ? metrics.actualBoundingBoxDescent
        : fontSize * 0.35;

    const padX = 36;
    const padY = 28;
    canvas.width = Math.max(1, measuredWidth + padX * 2);
    canvas.height = Math.max(1, Math.ceil(ascent + descent) + padY * 2);

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = fontSpec;
    ctx.fillStyle = "#18181b";
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(text, canvas.width / 2, padY + ascent);

    const blob = await canvasToBlob(
      canvas,
      "image/png",
      undefined,
      "Không thể tạo ảnh watermark."
    );
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

interface VisiblePageGeometry {
  boxX: number;
  boxY: number;
  boxWidth: number;
  boxHeight: number;
  visualWidth: number;
  visualHeight: number;
  rotationDeg: 0 | 90 | 180 | 270;
}

function getVisiblePageGeometry(
  page: ReturnType<PDFDocument["getPage"]>
): VisiblePageGeometry {
  const mediaBox = page.getMediaBox();
  const cropBox = page.getCropBox();

  // Visible region is the intersection of MediaBox and CropBox (CropBox defaults to MediaBox)
  const left = Math.max(mediaBox.x, cropBox.x);
  const bottom = Math.max(mediaBox.y, cropBox.y);
  const right = Math.min(mediaBox.x + mediaBox.width, cropBox.x + cropBox.width);
  const top = Math.min(mediaBox.y + mediaBox.height, cropBox.y + cropBox.height);

  const hasValidIntersection = right > left && top > bottom;
  const boxX = hasValidIntersection ? left : cropBox.x;
  const boxY = hasValidIntersection ? bottom : cropBox.y;
  const boxWidth = Math.max(
    1,
    hasValidIntersection ? right - left : cropBox.width
  );
  const boxHeight = Math.max(
    1,
    hasValidIntersection ? top - bottom : cropBox.height
  );

  const rawAngle = page.getRotation().angle;
  const normalizedAngle = ((Math.round(rawAngle / 90) * 90) % 360 + 360) % 360;
  const rotationDeg: 0 | 90 | 180 | 270 =
    normalizedAngle === 90 || normalizedAngle === 180 || normalizedAngle === 270
      ? normalizedAngle
      : 0;

  const isQuarterTurn = rotationDeg === 90 || rotationDeg === 270;
  return {
    boxX,
    boxY,
    boxWidth,
    boxHeight,
    visualWidth: isQuarterTurn ? boxHeight : boxWidth,
    visualHeight: isQuarterTurn ? boxWidth : boxHeight,
    rotationDeg,
  };
}

function mapVisualPointToUserSpace(
  geom: VisiblePageGeometry,
  visualX: number,
  visualY: number
): { x: number; y: number } {
  switch (geom.rotationDeg) {
    case 90:
      return {
        x: geom.boxX + geom.boxWidth - visualY,
        y: geom.boxY + visualX,
      };
    case 180:
      return {
        x: geom.boxX + geom.boxWidth - visualX,
        y: geom.boxY + geom.boxHeight - visualY,
      };
    case 270:
      return {
        x: geom.boxX + visualY,
        y: geom.boxY + geom.boxHeight - visualX,
      };
    case 0:
    default:
      return {
        x: geom.boxX + visualX,
        y: geom.boxY + visualY,
      };
  }
}

function cosSinDeg(angleDeg: number): { cos: number; sin: number } {
  const normalized = ((angleDeg % 360) + 360) % 360;
  if (normalized === 0) return { cos: 1, sin: 0 };
  if (normalized === 90) return { cos: 0, sin: 1 };
  if (normalized === 180) return { cos: -1, sin: 0 };
  if (normalized === 270) return { cos: 0, sin: -1 };
  const rad = (angleDeg * Math.PI) / 180;
  return { cos: Math.cos(rad), sin: Math.sin(rad) };
}

function drawCenteredRotatedImage(
  page: ReturnType<PDFDocument["getPage"]>,
  image: Awaited<ReturnType<PDFDocument["embedPng"]>>,
  centerX: number,
  centerY: number,
  drawWidth: number,
  drawHeight: number,
  angleDeg: number,
  opacity?: number
): void {
  const { cos, sin } = cosSinDeg(angleDeg);
  const halfW = drawWidth / 2;
  const halfH = drawHeight / 2;

  const x = centerX - (halfW * cos - halfH * sin);
  const y = centerY - (halfW * sin + halfH * cos);

  page.drawImage(image, {
    x,
    y,
    width: drawWidth,
    height: drawHeight,
    rotate: degrees(angleDeg),
    ...(opacity !== undefined ? { opacity } : {}),
  });
}

/**
 * Compresses a PDF file client-side by rasterizing pages at the chosen preset quality.
 */
export async function compressPdfFile(
  file: File,
  preset: PdfCompressPreset,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal
): Promise<PdfCompressResult> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new PdfToolError("Tính năng nén PDF chỉ hoạt động trên trình duyệt.");
  }

  const presetConfig = COMPRESS_PRESETS[preset];
  if (!presetConfig) {
    throw new PdfToolError("Chế độ nén PDF không hợp lệ.");
  }

  throwIfAborted(signal, "Đã hủy nén file PDF.");

  let loadingTask: ReturnType<
    (typeof import("pdfjs-dist"))["getDocument"]
  > | null = null;
  let pdfDoc: Awaited<
    ReturnType<(typeof import("pdfjs-dist"))["getDocument"]>["promise"]
  > | null = null;

  try {
    const buffer = await file.arrayBuffer();
    // Capture before pdfjs-dist getDocument() transfers and detaches the ArrayBuffer
    const originalBytes = buffer.byteLength;
    if (originalBytes === 0) {
      throw new PdfToolError("File PDF đang rỗng.");
    }

    throwIfAborted(signal, "Đã hủy nén file PDF.");

    const pdfjsLib = await import("pdfjs-dist");
    if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/build/pdf.worker.min.mjs",
        import.meta.url
      ).toString();
    }

    const task = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
    loadingTask = task;
    pdfDoc = await task.promise;
    throwIfAborted(signal, "Đã hủy nén file PDF.");

    const totalPages = pdfDoc.numPages;
    if (!Number.isInteger(totalPages) || totalPages < 1) {
      throw new PdfToolError("File PDF không có trang nào.");
    }

    if (totalPages > MAX_COMPRESS_PDF_PAGES) {
      throw new PdfToolError(
        `File PDF có ${totalPages} trang, vượt quá giới hạn tối đa ${MAX_COMPRESS_PDF_PAGES} trang khi nén. Vui lòng tách nhỏ tài liệu ở tab Gộp / Tách PDF trước khi nén.`
      );
    }

    const outDoc = await PDFDocument.create();

    for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
      throwIfAborted(signal, "Đã hủy nén file PDF.");

      const page = await pdfDoc.getPage(pageNum);
      const canvas = document.createElement("canvas");
      try {
        const baseViewport = page.getViewport({ scale: 1 });
        const maxDim = Math.max(baseViewport.width, baseViewport.height, 1);
        const boundedScale = Math.max(
          Math.min(presetConfig.scale, MAX_COMPRESS_DIMENSION_PX / maxDim),
          0.5
        );
        const viewport = page.getViewport({ scale: boundedScale });

        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));

        await page.render({
          canvas,
          viewport,
          background: "rgb(255,255,255)",
        }).promise;

        throwIfAborted(signal, "Đã hủy nén file PDF.");

        const jpegBlob = await canvasToBlob(
          canvas,
          "image/jpeg",
          presetConfig.quality,
          `Không thể nén trang ${pageNum} của file PDF.`
        );
        const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());

        throwIfAborted(signal, "Đã hủy nén file PDF.");

        const embedded = await outDoc.embedJpg(jpegBytes);
        const pageWidth = Math.max(baseViewport.width, 1);
        const pageHeight = Math.max(baseViewport.height, 1);
        const outPage = outDoc.addPage([pageWidth, pageHeight]);
        outPage.drawImage(embedded, {
          x: 0,
          y: 0,
          width: pageWidth,
          height: pageHeight,
        });

        onProgress?.(pageNum, totalPages);
      } finally {
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup();
      }
    }

    throwIfAborted(signal, "Đã hủy nén file PDF.");

    const outBytes = await outDoc.save({ useObjectStreams: true });
    const compressedBytes = outBytes.byteLength;
    const alreadyOptimal = compressedBytes >= originalBytes;
    const savedPercent = alreadyOptimal
      ? 0
      : Math.max(0, Math.round((1 - compressedBytes / originalBytes) * 100));

    return {
      bytes: outBytes,
      originalBytes,
      compressedBytes,
      pageCount: totalPages,
      savedPercent,
      alreadyOptimal,
    };
  } catch (err) {
    if (
      (err instanceof DOMException && err.name === "AbortError") ||
      (err instanceof Error && err.name === "AbortError")
    ) {
      throw err;
    }
    if (err instanceof PdfToolError) {
      throw err;
    }
    if (
      err instanceof Error &&
      (err.name === "PasswordException" || /password|encrypt/i.test(err.message))
    ) {
      throw new PdfToolError(
        "File PDF đang được đặt mật khẩu hoặc mã hóa nên chưa thể nén."
      );
    }
    throw new PdfToolError(
      "Không thể nén file PDF. Vui lòng kiểm tra lại định dạng file."
    );
  } finally {
    if (pdfDoc) {
      await pdfDoc.cleanup().catch(() => {});
    }
    if (loadingTask) {
      await loadingTask.destroy().catch(() => {});
    }
  }
}

/**
 * Stamps crisp Vietnamese text watermark onto selected PDF pages using high-DPI transparent PNG embedding.
 */
export async function applyTextWatermarkToPdf(
  pdfBytes: Uint8Array,
  options: PdfWatermarkOptions,
  renderTextPng: (text: string) => Promise<Uint8Array> = renderVietnameseWatermarkPng
): Promise<Uint8Array> {
  const trimmedText = typeof options.text === "string" ? options.text.trim() : "";
  if (!trimmedText) {
    throw new Error("Vui lòng nhập nội dung watermark.");
  }
  if (trimmedText.length > MAX_WATERMARK_TEXT_LENGTH) {
    throw new Error(
      `Nội dung watermark tối đa ${MAX_WATERMARK_TEXT_LENGTH} ký tự.`
    );
  }

  const pdfDoc = await loadPdfDocumentSafe(pdfBytes);
  const targetPages = validateTargetPages(
    options.pageNumbers1Based,
    pdfDoc.getPageCount(),
    "Vui lòng chọn ít nhất 1 trang để đóng dấu watermark.",
    true
  );

  const rawOpacity = Number.isFinite(options.opacity) ? options.opacity : 0.25;
  const opacity = Math.min(
    MAX_WATERMARK_OPACITY,
    Math.max(MIN_WATERMARK_OPACITY, rawOpacity)
  );
  const angleDeg: -45 | 0 = options.angleDeg === -45 ? -45 : 0;
  const layout: "center" | "tiled" =
    options.layout === "tiled" ? "tiled" : "center";

  const watermarkPngBytes = await renderTextPng(trimmedText);
  if (
    !(watermarkPngBytes instanceof Uint8Array) ||
    watermarkPngBytes.byteLength === 0
  ) {
    throw new Error("Không thể tạo ảnh watermark.");
  }

  let embeddedWatermark;
  try {
    embeddedWatermark = await pdfDoc.embedPng(watermarkPngBytes);
  } catch {
    throw new Error("Dữ liệu ảnh watermark không hợp lệ.");
  }

  const imgWidth = Math.max(embeddedWatermark.width, 1);
  const imgHeight = Math.max(embeddedWatermark.height, 1);

  for (const pageNum of targetPages) {
    const page = pdfDoc.getPage(pageNum - 1);
    const geom = getVisiblePageGeometry(page);
    const pdfAngleDeg = geom.rotationDeg + angleDeg;

    if (layout === "center") {
      const maxW = geom.visualWidth * (angleDeg === -45 ? 0.68 : 0.62);
      const maxH = geom.visualHeight * 0.25;
      const scale = Math.min(maxW / imgWidth, maxH / imgHeight);
      const drawWidth = Math.max(1, imgWidth * scale);
      const drawHeight = Math.max(1, imgHeight * scale);
      const userCenter = mapVisualPointToUserSpace(
        geom,
        geom.visualWidth / 2,
        geom.visualHeight / 2
      );

      drawCenteredRotatedImage(
        page,
        embeddedWatermark,
        userCenter.x,
        userCenter.y,
        drawWidth,
        drawHeight,
        pdfAngleDeg,
        opacity
      );
      continue;
    }

    const cols = 2;
    const rows = 3;
    const cellW = geom.visualWidth / cols;
    const cellH = geom.visualHeight / rows;
    const maxW = cellW * 0.72;
    const maxH = cellH * 0.38;
    const scale = Math.min(maxW / imgWidth, maxH / imgHeight);
    const drawWidth = Math.max(1, imgWidth * scale);
    const drawHeight = Math.max(1, imgHeight * scale);

    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        const userCenter = mapVisualPointToUserSpace(
          geom,
          (col + 0.5) * cellW,
          (row + 0.5) * cellH
        );
        drawCenteredRotatedImage(
          page,
          embeddedWatermark,
          userCenter.x,
          userCenter.y,
          drawWidth,
          drawHeight,
          pdfAngleDeg,
          opacity
        );
      }
    }
  }

  return pdfDoc.save();
}

/**
 * Places a transparent PNG signature onto selected PDF pages with clean margin and aspect preservation.
 */
export async function applySignatureToPdf(
  pdfBytes: Uint8Array,
  options: PdfSignatureOptions
): Promise<Uint8Array> {
  if (
    !(options.signaturePngBytes instanceof Uint8Array) ||
    options.signaturePngBytes.byteLength === 0
  ) {
    throw new Error("Vui lòng vẽ hoặc tải lên ảnh chữ ký PNG.");
  }

  if (
    !Number.isFinite(options.widthRatio) ||
    options.widthRatio < 0.1 ||
    options.widthRatio > 0.5
  ) {
    throw new Error(
      "Tỷ lệ kích thước chữ ký phải nằm trong khoảng 10% đến 50% chiều rộng trang."
    );
  }

  if (
    options.position !== "bottom-right" &&
    options.position !== "bottom-center" &&
    options.position !== "bottom-left"
  ) {
    throw new Error("Vị trí chữ ký không hợp lệ.");
  }

  const pdfDoc = await loadPdfDocumentSafe(pdfBytes);
  const targetPages = validateTargetPages(
    options.pageNumbers1Based,
    pdfDoc.getPageCount(),
    "Vui lòng chọn ít nhất 1 trang để chèn chữ ký.",
    false
  );

  let embeddedSig;
  try {
    embeddedSig = await pdfDoc.embedPng(options.signaturePngBytes);
  } catch {
    throw new Error(
      "Không thể đọc ảnh chữ ký. Vui lòng sử dụng file ảnh PNG hợp lệ."
    );
  }

  const imgWidth = Math.max(embeddedSig.width, 1);
  const imgHeight = Math.max(embeddedSig.height, 1);
  const aspectRatio = imgHeight / imgWidth;

  for (const pageNum of targetPages) {
    const page = pdfDoc.getPage(pageNum - 1);
    const geom = getVisiblePageGeometry(page);
    const margin = Math.min(
      SIGNATURE_MARGIN_PT,
      Math.max(0, geom.visualWidth / 4),
      Math.max(0, geom.visualHeight / 4)
    );

    const maxAvailableW = Math.max(1, geom.visualWidth - margin * 2);
    const maxAvailableH = Math.max(1, geom.visualHeight - margin * 2);

    let drawWidth = Math.max(
      1,
      Math.min(geom.visualWidth * options.widthRatio, maxAvailableW)
    );
    let drawHeight = drawWidth * aspectRatio;

    if (drawHeight > maxAvailableH) {
      drawHeight = maxAvailableH;
      drawWidth = Math.max(1, drawHeight / aspectRatio);
    }

    let visualX: number;
    if (options.position === "bottom-left") {
      visualX = margin;
    } else if (options.position === "bottom-center") {
      visualX = (geom.visualWidth - drawWidth) / 2;
    } else {
      visualX = geom.visualWidth - margin - drawWidth;
    }

    const userCenter = mapVisualPointToUserSpace(
      geom,
      visualX + drawWidth / 2,
      margin + drawHeight / 2
    );

    drawCenteredRotatedImage(
      page,
      embeddedSig,
      userCenter.x,
      userCenter.y,
      drawWidth,
      drawHeight,
      geom.rotationDeg
    );
  }

  return pdfDoc.save();
}

function escapeXml(raw: string): string {
  const sanitized = raw
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, (ch) =>
      ch.length === 2 ? ch : ""
    )
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\uFFFE\uFFFF]/g, "");
  return sanitized
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildDocxParagraphXml(
  text: string,
  options?: { bold?: boolean; sizeHalfPt?: number; spaceBefore?: number; spaceAfter?: number }
): string {
  const size = options?.sizeHalfPt ?? 22;
  const beforeAttr =
    options?.spaceBefore !== undefined ? ` w:before="${options.spaceBefore}"` : "";
  const afterVal = options?.spaceAfter ?? 120;
  const boldTag = options?.bold ? "<w:b/>" : "";
  const escaped = escapeXml(text);

  return `<w:p><w:pPr><w:spacing${beforeAttr} w:after="${afterVal}"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${boldTag}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr><w:t xml:space="preserve">${escaped}</w:t></w:r></w:p>`;
}

/**
 * Generates a minimal valid OOXML .docx Blob purely client-side preserving UTF-8 Vietnamese characters.
 */
export async function buildMinimalDocxBlob(
  text: string,
  title?: string
): Promise<Blob> {
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();

  const paragraphs: string[] = [];
  const trimmedTitle = typeof title === "string" ? title.trim() : "";
  if (trimmedTitle) {
    paragraphs.push(
      buildDocxParagraphXml(trimmedTitle, {
        bold: true,
        sizeHalfPt: 32,
        spaceAfter: 200,
      })
    );
  }

  const normalizedText =
    typeof text === "string" ? text.replace(/\r\n/g, "\n").replace(/\r/g, "\n") : "";
  const lines = normalizedText.split("\n");

  for (const line of lines) {
    if (line.trim() === "") {
      paragraphs.push('<w:p><w:pPr><w:spacing w:after="100"/></w:pPr></w:p>');
      continue;
    }

    const h1Match = /^\s*#\s+(.+)$/.exec(line);
    if (h1Match) {
      paragraphs.push(
        buildDocxParagraphXml(h1Match[1].trim(), {
          bold: true,
          sizeHalfPt: 28,
          spaceBefore: 160,
          spaceAfter: 100,
        })
      );
      continue;
    }

    const h2Match = /^\s*#{2,6}\s+(.+)$/.exec(line);
    if (h2Match) {
      paragraphs.push(
        buildDocxParagraphXml(h2Match[1].trim(), {
          bold: true,
          sizeHalfPt: 24,
          spaceBefore: 120,
          spaceAfter: 80,
        })
      );
      continue;
    }

    paragraphs.push(buildDocxParagraphXml(line));
  }

  if (paragraphs.length === 0) {
    paragraphs.push('<w:p><w:pPr><w:spacing w:after="120"/></w:pPr></w:p>');
  }

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const documentRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
</Relationships>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphs.join("\n    ")}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  zip.file("[Content_Types].xml", contentTypesXml);
  zip.file("_rels/.rels", rootRelsXml);
  zip.file("word/_rels/document.xml.rels", documentRelsXml);
  zip.file("word/document.xml", documentXml);

  const generated = await zip.generateAsync({
    type: "blob",
    mimeType: DOCX_MIME_TYPE,
  });

  if (generated.type === DOCX_MIME_TYPE) {
    return generated;
  }
  return new Blob([generated], { type: DOCX_MIME_TYPE });
}
