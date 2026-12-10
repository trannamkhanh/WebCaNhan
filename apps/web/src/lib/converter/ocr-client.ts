export const MAX_OCR_PAGES = 10;
export const OCR_BATCH_SIZE = 2;
export const MAX_OCR_BATCH_BASE64_CHARS = 2_400_000;

const MAX_OCR_IMAGE_DIMENSION_PX = 1600;
const OCR_JPEG_QUALITY = 0.82;
const MAX_PAGE_LABEL_LENGTH = 60;

export type OcrPreparedMimeType = "image/jpeg" | "image/png" | "image/webp";

export interface OcrPreparedPage {
  mimeType: OcrPreparedMimeType;
  dataBase64: string;
  pageLabel: string;
}

export interface OcrRunResult {
  text: string;
  completedPages: number;
  totalPages: number;
  partialError: string | null;
  cancelled: boolean;
}

export interface RunBatchedOcrOptions {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

interface DecodedImageSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

export class OcrClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OcrClientError";
  }
}

function createAbortError(message = "Đã hủy trích xuất chữ."): Error {
  const err = new Error(message);
  err.name = "AbortError";
  return err;
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

function isSupportedOcrImageFile(file: File): boolean {
  if (
    file.type === "image/png" ||
    file.type === "image/jpeg" ||
    file.type === "image/jpg" ||
    file.type === "image/webp"
  ) {
    return true;
  }
  return /\.(png|jpe?g|webp)$/i.test(file.name);
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x2000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const end = Math.min(i + chunkSize, bytes.length);
    let chunk = "";
    for (let j = i; j < end; j += 1) {
      chunk += String.fromCharCode(bytes[j]);
    }
    parts.push(chunk);
  }
  return btoa(parts.join(""));
}

async function canvasToJpegBase64(
  canvas: HTMLCanvasElement,
  errorMessage: string
): Promise<string> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) {
          resolve(result);
        } else {
          reject(new OcrClientError(errorMessage));
        }
      },
      "image/jpeg",
      OCR_JPEG_QUALITY
    );
  });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return uint8ArrayToBase64(bytes);
}

async function decodeImageFile(file: File): Promise<DecodedImageSource> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => {
          if (typeof bitmap.close === "function") {
            bitmap.close();
          }
        },
      };
    } catch (err) {
      if (isAbortError(err)) {
        throw err;
      }
      throw new OcrClientError(`Không thể đọc file ảnh "${file.name}".`);
    }
  }

  if (
    typeof Image === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    throw new OcrClientError("Trình duyệt hiện tại không hỗ trợ đọc file ảnh.");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new OcrClientError(`Không thể đọc file ảnh "${file.name}".`));
      el.src = objectUrl;
    });

    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => {
        if (typeof URL.revokeObjectURL === "function") {
          URL.revokeObjectURL(objectUrl);
        }
      },
    };
  } catch (err) {
    if (typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(objectUrl);
    }
    throw err;
  }
}

/**
 * Prepares 1..10 PNG/JPG/WEBP image files for OCR by scaling max side <= 1600px and encoding JPEG 0.82.
 */
export async function prepareImagesForOcr(
  files: File[],
  signal?: AbortSignal
): Promise<OcrPreparedPage[]> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new OcrClientError("Tính năng chuẩn bị ảnh chỉ hoạt động trên trình duyệt.");
  }

  throwIfAborted(signal);

  if (!Array.isArray(files) || files.length === 0) {
    throw new OcrClientError("Vui lòng chọn ít nhất 1 ảnh để trích xuất chữ.");
  }

  if (files.length > MAX_OCR_PAGES) {
    throw new OcrClientError(
      `Mỗi lần chỉ hỗ trợ tối đa ${MAX_OCR_PAGES} ảnh. Vui lòng chia nhỏ danh sách ảnh.`
    );
  }

  for (const file of files) {
    if (!isSupportedOcrImageFile(file)) {
      throw new OcrClientError(
        `File "${file.name}" không đúng định dạng. Chỉ hỗ trợ ảnh PNG, JPG hoặc WEBP.`
      );
    }
    if (file.size <= 0) {
      throw new OcrClientError(`File ảnh "${file.name}" đang rỗng.`);
    }
  }

  const prepared: OcrPreparedPage[] = [];

  for (let idx = 0; idx < files.length; idx += 1) {
    throwIfAborted(signal);
    const file = files[idx];
    const decoded = await decodeImageFile(file);
    const canvas = document.createElement("canvas");

    try {
      throwIfAborted(signal);

      const srcW = Math.max(1, decoded.width);
      const srcH = Math.max(1, decoded.height);
      const maxSide = Math.max(srcW, srcH);
      const scale =
        maxSide > MAX_OCR_IMAGE_DIMENSION_PX
          ? MAX_OCR_IMAGE_DIMENSION_PX / maxSide
          : 1;
      const targetW = Math.max(
        1,
        Math.min(MAX_OCR_IMAGE_DIMENSION_PX, Math.round(srcW * scale))
      );
      const targetH = Math.max(
        1,
        Math.min(MAX_OCR_IMAGE_DIMENSION_PX, Math.round(srcH * scale))
      );

      canvas.width = targetW;
      canvas.height = targetH;

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new OcrClientError("Trình duyệt không hỗ trợ xử lý khung hình ảnh.");
      }

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(decoded.source, 0, 0, targetW, targetH);

      throwIfAborted(signal);

      const dataBase64 = await canvasToJpegBase64(
        canvas,
        `Không thể nén ảnh "${file.name}".`
      );

      const label =
        file.name.trim().slice(0, MAX_PAGE_LABEL_LENGTH) || `Ảnh ${idx + 1}`;
      prepared.push({
        mimeType: "image/jpeg",
        dataBase64,
        pageLabel: label,
      });
    } finally {
      canvas.width = 0;
      canvas.height = 0;
      decoded.cleanup();
    }
  }

  return prepared;
}

/**
 * Renders up to 10 selected PDF pages to JPEG 0.82 (max side <= 1600px) with full canvas & doc cleanup.
 */
export async function preparePdfPagesForOcr(
  file: File,
  pageNumbers1Based?: number[],
  signal?: AbortSignal
): Promise<OcrPreparedPage[]> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new OcrClientError(
      "Tính năng đọc PDF để trích xuất chữ chỉ hoạt động trên trình duyệt."
    );
  }

  throwIfAborted(signal);

  let loadingTask: ReturnType<
    (typeof import("pdfjs-dist"))["getDocument"]
  > | null = null;
  let pdfDoc: Awaited<
    ReturnType<(typeof import("pdfjs-dist"))["getDocument"]>["promise"]
  > | null = null;

  try {
    const buffer = await file.arrayBuffer();
    if (buffer.byteLength === 0) {
      throw new OcrClientError("File PDF đang rỗng.");
    }

    throwIfAborted(signal);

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
    throwIfAborted(signal);

    const totalPages = pdfDoc.numPages;
    if (!Number.isInteger(totalPages) || totalPages < 1) {
      throw new OcrClientError("File PDF không có trang nào.");
    }

    let targetPages: number[];
    if (pageNumbers1Based === undefined) {
      const count = Math.min(totalPages, MAX_OCR_PAGES);
      targetPages = Array.from({ length: count }, (_, idx) => idx + 1);
    } else {
      if (!Array.isArray(pageNumbers1Based) || pageNumbers1Based.length === 0) {
        throw new OcrClientError(
          "Vui lòng chọn ít nhất 1 trang PDF để trích xuất chữ."
        );
      }
      const unique = new Set<number>();
      for (const pageNum of pageNumbers1Based) {
        if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > totalPages) {
          throw new OcrClientError(
            `Trang ${pageNum} nằm ngoài phạm vi hợp lệ (1–${totalPages}).`
          );
        }
        unique.add(pageNum);
      }
      targetPages = Array.from(unique).sort((a, b) => a - b);
      if (targetPages.length > MAX_OCR_PAGES) {
        throw new OcrClientError(
          `Mỗi lần chỉ hỗ trợ tối đa ${MAX_OCR_PAGES} trang PDF. Vui lòng chọn khoảng trang nhỏ hơn.`
        );
      }
    }

    const prepared: OcrPreparedPage[] = [];

    for (const pageNum of targetPages) {
      throwIfAborted(signal);

      const page = await pdfDoc.getPage(pageNum);
      const canvas = document.createElement("canvas");
      try {
        const baseViewport = page.getViewport({ scale: 1 });
        const maxDim = Math.max(baseViewport.width, baseViewport.height, 1);
        const boundedScale = Math.min(
          2.0,
          MAX_OCR_IMAGE_DIMENSION_PX / maxDim
        );
        const viewport = page.getViewport({ scale: boundedScale });

        canvas.width = Math.max(
          1,
          Math.min(MAX_OCR_IMAGE_DIMENSION_PX, Math.ceil(viewport.width))
        );
        canvas.height = Math.max(
          1,
          Math.min(MAX_OCR_IMAGE_DIMENSION_PX, Math.ceil(viewport.height))
        );

        await page.render({
          canvas,
          viewport,
          background: "rgb(255,255,255)",
        }).promise;

        throwIfAborted(signal);

        const dataBase64 = await canvasToJpegBase64(
          canvas,
          `Không thể xử lý trang ${pageNum} của file PDF.`
        );

        prepared.push({
          mimeType: "image/jpeg",
          dataBase64,
          pageLabel: `Trang ${pageNum}`,
        });
      } finally {
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup();
      }
    }

    return prepared;
  } catch (err) {
    if (isAbortError(err)) {
      throw err;
    }
    if (err instanceof OcrClientError) {
      throw err;
    }
    if (
      err instanceof Error &&
      (err.name === "PasswordException" || /password|encrypt/i.test(err.message))
    ) {
      throw new OcrClientError(
        "File PDF đang được đặt mật khẩu hoặc mã hóa nên chưa thể trích xuất chữ."
      );
    }
    throw new OcrClientError(
      "Không thể đọc file PDF. Vui lòng kiểm tra lại định dạng file."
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
 * Groups prepared pages sequentially into batches of <= 2 pages and <= 2,400,000 base64 chars.
 */
export function buildOcrBatches(pages: OcrPreparedPage[]): OcrPreparedPage[][] {
  const batches: OcrPreparedPage[][] = [];
  let current: OcrPreparedPage[] = [];
  let currentChars = 0;

  for (const page of pages) {
    const pageChars = page.dataBase64.length;
    if (
      current.length > 0 &&
      (current.length >= OCR_BATCH_SIZE ||
        currentChars + pageChars > MAX_OCR_BATCH_BASE64_CHARS)
    ) {
      batches.push(current);
      current = [page];
      currentChars = pageChars;
    } else {
      current.push(page);
      currentChars += pageChars;
    }
  }

  if (current.length > 0) {
    batches.push(current);
  }

  return batches;
}

function mapHttpErrorFallbackVi(status: number): string {
  if (status === 401 || status === 403) {
    return "Phiên đăng nhập đã hết hạn hoặc tài khoản chưa được cấp quyền sử dụng tính năng này.";
  }
  if (status === 429) {
    return "Hệ thống trích xuất chữ đang chạm giới hạn tần suất. Vui lòng đợi một lát rồi thử lại.";
  }
  if (status === 503 || status === 502 || status === 504) {
    return "Dịch vụ trích xuất văn bản đang tạm quá tải. Vui lòng thử lại sau ít phút.";
  }
  if (status === 400) {
    return "Dữ liệu trang tài liệu gửi lên chưa hợp lệ.";
  }
  return "Không thể trích xuất văn bản từ tài liệu lúc này. Vui lòng thử lại sau.";
}

async function extractHttpErrorMessageVi(res: Response): Promise<string> {
  try {
    const parsed = (await res.json()) as { error?: unknown } | null;
    if (
      parsed &&
      typeof parsed.error === "string" &&
      parsed.error.trim().length > 0 &&
      res.status !== 401 &&
      res.status !== 403
    ) {
      return parsed.error.trim();
    }
  } catch {
    // Fall back to status-based Vietnamese copy
  }
  return mapHttpErrorFallbackVi(res.status);
}

/**
 * Executes OCR sequentially across page batches, stopping immediately on error or abort while preserving completed text.
 */
export async function runBatchedOcr(
  pages: OcrPreparedPage[],
  getIdToken: () => Promise<string>,
  options?: RunBatchedOcrOptions
): Promise<OcrRunResult> {
  const totalPages = pages.length;
  const signal = options?.signal;

  if (signal?.aborted) {
    return {
      text: "",
      completedPages: 0,
      totalPages,
      partialError: null,
      cancelled: true,
    };
  }

  if (totalPages === 0) {
    return {
      text: "",
      completedPages: 0,
      totalPages: 0,
      partialError: null,
      cancelled: false,
    };
  }

  const fetchFn = options?.fetchImpl ?? fetch;
  const batches = buildOcrBatches(pages);
  const chunks: string[] = [];
  let completedPages = 0;

  for (const batch of batches) {
    if (signal?.aborted) {
      return {
        text: chunks.join("\n\n"),
        completedPages,
        totalPages,
        partialError: null,
        cancelled: true,
      };
    }

    let idToken: string;
    try {
      idToken = await getIdToken();
    } catch (err) {
      if (signal?.aborted || isAbortError(err)) {
        return {
          text: chunks.join("\n\n"),
          completedPages,
          totalPages,
          partialError: null,
          cancelled: true,
        };
      }
      return {
        text: chunks.join("\n\n"),
        completedPages,
        totalPages,
        partialError:
          "Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.",
        cancelled: false,
      };
    }

    if (signal?.aborted) {
      return {
        text: chunks.join("\n\n"),
        completedPages,
        totalPages,
        partialError: null,
        cancelled: true,
      };
    }

    if (!idToken || !idToken.trim()) {
      return {
        text: chunks.join("\n\n"),
        completedPages,
        totalPages,
        partialError:
          "Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.",
        cancelled: false,
      };
    }

    let res: Response;
    try {
      res = await fetchFn("/api/converter/ocr", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ pages: batch }),
        signal,
      });
    } catch (err) {
      if (signal?.aborted || isAbortError(err)) {
        return {
          text: chunks.join("\n\n"),
          completedPages,
          totalPages,
          partialError: null,
          cancelled: true,
        };
      }
      return {
        text: chunks.join("\n\n"),
        completedPages,
        totalPages,
        partialError:
          "Không thể kết nối máy chủ để trích xuất chữ. Vui lòng kiểm tra mạng và thử lại.",
        cancelled: false,
      };
    }

    if (!res.ok) {
      const message = await extractHttpErrorMessageVi(res);
      return {
        text: chunks.join("\n\n"),
        completedPages,
        totalPages,
        partialError: message,
        cancelled: false,
      };
    }

    let payload: unknown;
    try {
      payload = await res.json();
    } catch {
      if (signal?.aborted) {
        return {
          text: chunks.join("\n\n"),
          completedPages,
          totalPages,
          partialError: null,
          cancelled: true,
        };
      }
      return {
        text: chunks.join("\n\n"),
        completedPages,
        totalPages,
        partialError: "Phản hồi từ dịch vụ trích xuất văn bản không hợp lệ.",
        cancelled: false,
      };
    }

    if (signal?.aborted) {
      return {
        text: chunks.join("\n\n"),
        completedPages,
        totalPages,
        partialError: null,
        cancelled: true,
      };
    }

    if (
      typeof payload !== "object" ||
      payload === null ||
      typeof (payload as { text?: unknown }).text !== "string"
    ) {
      return {
        text: chunks.join("\n\n"),
        completedPages,
        totalPages,
        partialError: "Phản hồi từ dịch vụ trích xuất văn bản không hợp lệ.",
        cancelled: false,
      };
    }

    const batchText = (payload as { text: string }).text.trim();
    if (batchText.length > 0) {
      chunks.push(batchText);
    }

    completedPages += batch.length;
    options?.onProgress?.(completedPages, totalPages);
  }

  return {
    text: chunks.join("\n\n"),
    completedPages,
    totalPages,
    partialError: null,
    cancelled: false,
  };
}
