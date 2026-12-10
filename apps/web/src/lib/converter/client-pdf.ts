import { PDFDocument } from "pdf-lib";

export type PdfImageMime = "image/png" | "image/jpeg";

export interface PdfImageInput {
  bytes: Uint8Array;
  mime: PdfImageMime;
}

export interface RenderedPdfImage {
  filename: string;
  blob: Blob;
}

const MAX_RENDER_DIMENSION_PX = 2800;

function sanitizeBaseFilename(rawName: string | undefined, fallback: string): string {
  const stem = (rawName ?? "")
    .replace(/\.pdf$/i, "")
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, "-")
    .trim()
    .replace(/^[.-]+|[.-]+$/g, "");
  return stem || fallback;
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
    throw new Error("Không thể đọc file PDF. Vui lòng kiểm tra lại định dạng file.");
  }
}

/**
 * Parses a 1-based page range expression (e.g. "1, 3-4, 2") into sorted unique page numbers.
 */
export function parsePageRange(expr: string, maxPages: number): number[] {
  if (!Number.isInteger(maxPages) || maxPages < 1) {
    throw new Error("Số trang PDF không hợp lệ.");
  }

  const trimmed = expr.trim();
  if (!trimmed) {
    throw new Error("Vui lòng nhập các trang cần tách (ví dụ: 1-3, 5).");
  }

  const parts = trimmed.split(",");
  const pages = new Set<number>();

  for (const rawPart of parts) {
    const token = rawPart.trim();
    if (!token) {
      throw new Error("Định dạng phạm vi trang không hợp lệ.");
    }

    const singleMatch = /^(\d+)$/.exec(token);
    if (singleMatch) {
      const page = Number(singleMatch[1]);
      if (!Number.isInteger(page) || page < 1 || page > maxPages) {
        throw new Error(
          `Trang ${page} nằm ngoài phạm vi hợp lệ (1–${maxPages}).`
        );
      }
      pages.add(page);
      continue;
    }

    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(token);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 1 ||
        end > maxPages
      ) {
        throw new Error(
          `Khoảng trang "${token}" nằm ngoài phạm vi hợp lệ (1–${maxPages}).`
        );
      }
      if (start > end) {
        throw new Error(
          `Khoảng trang "${token}" không hợp lệ (trang đầu phải nhỏ hơn hoặc bằng trang cuối).`
        );
      }
      for (let page = start; page <= end; page += 1) {
        pages.add(page);
      }
      continue;
    }

    throw new Error(
      `Phạm vi trang "${token}" không hợp lệ. Ví dụ đúng: 1-3, 5.`
    );
  }

  return Array.from(pages).sort((a, b) => a - b);
}

/**
 * Reads total page count of a PDF buffer on the client.
 */
export async function getPdfPageCount(buffer: Uint8Array): Promise<number> {
  const doc = await loadPdfDocumentSafe(buffer);
  return doc.getPageCount();
}

/**
 * Merges multiple PDF buffers in order into a single PDF document.
 */
export async function mergePdfBytes(buffers: Uint8Array[]): Promise<Uint8Array> {
  if (!Array.isArray(buffers) || buffers.length === 0) {
    throw new Error("Vui lòng chọn ít nhất 1 file PDF.");
  }

  const merged = await PDFDocument.create();
  for (const buffer of buffers) {
    const src = await loadPdfDocumentSafe(buffer);
    const copiedPages = await merged.copyPages(src, src.getPageIndices());
    for (const page of copiedPages) {
      merged.addPage(page);
    }
  }
  return merged.save();
}

/**
 * Extracts selected 1-based page numbers from a PDF buffer into a new PDF document.
 */
export async function splitPdfBytes(
  buffer: Uint8Array,
  pageNumbers1Based: number[]
): Promise<Uint8Array> {
  if (!Array.isArray(pageNumbers1Based) || pageNumbers1Based.length === 0) {
    throw new Error("Vui lòng chọn ít nhất 1 trang để tách.");
  }

  const src = await loadPdfDocumentSafe(buffer);
  const totalPages = src.getPageCount();

  for (const pageNum of pageNumbers1Based) {
    if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > totalPages) {
      throw new Error(
        `Trang ${pageNum} nằm ngoài phạm vi hợp lệ (1–${totalPages}).`
      );
    }
  }

  const out = await PDFDocument.create();
  const indices = pageNumbers1Based.map((pageNum) => pageNum - 1);
  const copiedPages = await out.copyPages(src, indices);
  for (const page of copiedPages) {
    out.addPage(page);
  }
  return out.save();
}

/**
 * Embeds PNG and/or JPEG image byte buffers into a multi-page PDF document.
 */
export async function imagesToPdfBytes(
  images: PdfImageInput[]
): Promise<Uint8Array> {
  if (!Array.isArray(images) || images.length === 0) {
    throw new Error("Vui lòng chọn ít nhất 1 ảnh.");
  }

  const pdfDoc = await PDFDocument.create();

  for (const image of images) {
    if (!(image.bytes instanceof Uint8Array) || image.bytes.byteLength === 0) {
      throw new Error("Có file ảnh bị rỗng hoặc không thể đọc.");
    }

    let embedded;
    try {
      embedded =
        image.mime === "image/png"
          ? await pdfDoc.embedPng(image.bytes)
          : await pdfDoc.embedJpg(image.bytes);
    } catch {
      throw new Error(
        "Không thể nhúng file ảnh. Vui lòng kiểm tra định dạng PNG hoặc JPG hợp lệ."
      );
    }

    const { width, height } = embedded.scale(1);
    const safeWidth = Math.max(width, 1);
    const safeHeight = Math.max(height, 1);
    const page = pdfDoc.addPage([safeWidth, safeHeight]);
    page.drawImage(embedded, {
      x: 0,
      y: 0,
      width: safeWidth,
      height: safeHeight,
    });
  }

  return pdfDoc.save();
}

/**
 * Renders every page of a PDF File to PNG or JPEG Blobs exclusively in the browser.
 */
export async function pdfToImageBlobs(
  file: File,
  format: PdfImageMime = "image/png"
): Promise<RenderedPdfImage[]> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new Error(
      "Tính năng chuyển PDF sang ảnh chỉ hoạt động trên trình duyệt."
    );
  }

  const pdfjsLib = await import("pdfjs-dist");
  if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url
    ).toString();
  }

  const buffer = await file.arrayBuffer();
  if (buffer.byteLength === 0) {
    throw new Error("File PDF đang rỗng.");
  }

  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  let pdfDoc: Awaited<typeof loadingTask.promise> | null = null;

  try {
    pdfDoc = await loadingTask.promise;
    const totalPages = pdfDoc.numPages;
    if (totalPages < 1) {
      throw new Error("File PDF không có trang nào.");
    }

    const ext = format === "image/jpeg" ? "jpg" : "png";
    const baseName = sanitizeBaseFilename(file.name, "tai-lieu");
    const padWidth = String(totalPages).length;
    const outputs: RenderedPdfImage[] = [];

    for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
      const page = await pdfDoc.getPage(pageNum);
      const canvas = document.createElement("canvas");
      try {
        const baseViewport = page.getViewport({ scale: 1 });
        const maxDim = Math.max(baseViewport.width, baseViewport.height, 1);
        const boundedScale = Math.max(
          Math.min(2, MAX_RENDER_DIMENSION_PX / maxDim),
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

        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (result) => {
              if (result) {
                resolve(result);
              } else {
                reject(new Error(`Không thể xuất ảnh cho trang ${pageNum}.`));
              }
            },
            format,
            format === "image/jpeg" ? 0.92 : undefined
          );
        });

        const filename =
          totalPages === 1
            ? `${baseName}.${ext}`
            : `${baseName}-trang-${String(pageNum).padStart(padWidth, "0")}.${ext}`;

        outputs.push({ filename, blob });
      } finally {
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup();
      }
    }

    return outputs;
  } catch (err) {
    if (
      err instanceof Error &&
      (err.name === "PasswordException" || /password/i.test(err.message))
    ) {
      throw new Error(
        "File PDF đang được đặt mật khẩu hoặc mã hóa nên chưa thể xuất ảnh."
      );
    }
    if (err instanceof Error && err.message) {
      throw err;
    }
    throw new Error("Không thể đọc hoặc chuyển file PDF sang ảnh.");
  } finally {
    if (pdfDoc) {
      await pdfDoc.cleanup().catch(() => {});
    }
    await loadingTask.destroy().catch(() => {});
  }
}

/**
 * Bundles multiple rendered image blobs into a single downloadable ZIP archive.
 */
export async function zipImageBlobs(
  images: RenderedPdfImage[]
): Promise<Blob> {
  if (!Array.isArray(images) || images.length === 0) {
    throw new Error("Không có ảnh nào để đóng gói.");
  }

  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  for (const item of images) {
    zip.file(item.filename, item.blob);
  }
  return zip.generateAsync({ type: "blob" });
}
