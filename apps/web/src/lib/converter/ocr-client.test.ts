import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_OCR_BATCH_BASE64_CHARS,
  MAX_OCR_PAGES,
  OCR_BATCH_SIZE,
  buildOcrBatches,
  prepareImagesForOcr,
  preparePdfPagesForOcr,
  runBatchedOcr,
  type OcrPreparedPage,
} from "./ocr-client";

const TINY_JPEG_BYTES = Uint8Array.from(
  Buffer.from(
    "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
    "base64"
  )
);

const pdfjsMockState = vi.hoisted(() => ({
  numPages: 3,
  failPassword: false,
  failInvalid: false,
  pageWidth: 595,
  pageHeight: 842,
  requestedPages: [] as number[],
  viewportScales: [] as number[],
  onPageRendered: null as ((pageNum: number) => void) | null,
  pageCleanupSpy: vi.fn(),
  docCleanupSpy: vi.fn().mockResolvedValue(undefined),
  destroySpy: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: vi.fn(({ data }: { data: Uint8Array }) => {
    if (data?.buffer instanceof ArrayBuffer && data.buffer.byteLength > 0) {
      structuredClone(data, { transfer: [data.buffer] });
    }
    return {
      promise: pdfjsMockState.failPassword
        ? Promise.reject(
            Object.assign(new Error("Password required"), {
              name: "PasswordException",
            })
          )
        : pdfjsMockState.failInvalid
          ? Promise.reject(
              Object.assign(new Error("Invalid PDF structure."), {
                name: "InvalidPDFException",
              })
            )
          : Promise.resolve({
            numPages: pdfjsMockState.numPages,
            getPage: vi.fn(async (pageNum: number) => {
              pdfjsMockState.requestedPages.push(pageNum);
              return {
                getViewport: vi.fn(({ scale }: { scale: number }) => {
                  pdfjsMockState.viewportScales.push(scale);
                  return {
                    width: pdfjsMockState.pageWidth * scale,
                    height: pdfjsMockState.pageHeight * scale,
                  };
                }),
                render: vi.fn(() => {
                  pdfjsMockState.onPageRendered?.(pageNum);
                  return { promise: Promise.resolve() };
                }),
                cleanup: pdfjsMockState.pageCleanupSpy,
              };
            }),
            cleanup: pdfjsMockState.docCleanupSpy,
          }),
      destroy: pdfjsMockState.destroySpy,
    };
  }),
}));

describe("prepareImagesForOcr", () => {
  const origCreateImageBitmap = globalThis.createImageBitmap;
  let toBlobSpy: ReturnType<typeof vi.spyOn>;
  let toBlobCalls: Array<{ mime?: string; quality?: number }>;

  beforeEach(() => {
    toBlobCalls = [];
    toBlobSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "toBlob")
      .mockImplementation((callback, mime, quality) => {
        toBlobCalls.push({ mime, quality });
        callback(new Blob([TINY_JPEG_BYTES], { type: "image/jpeg" }));
      });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    toBlobSpy.mockRestore();
    if (origCreateImageBitmap === undefined) {
      delete (globalThis as { createImageBitmap?: unknown }).createImageBitmap;
    } else {
      globalThis.createImageBitmap = origCreateImageBitmap;
    }
  });

  it("validates empty selection, >10 images, empty files, and unsupported file types", async () => {
    await expect(prepareImagesForOcr([])).rejects.toThrow(/ít nhất 1 ảnh/i);

    const elevenFiles = Array.from({ length: MAX_OCR_PAGES + 1 }, (_, i) =>
      new File([TINY_JPEG_BYTES], `anh-${i + 1}.jpg`, { type: "image/jpeg" })
    );
    await expect(prepareImagesForOcr(elevenFiles)).rejects.toThrow(/10/);

    const badFile = new File(["%PDF-1.4"], "doc.pdf", {
      type: "application/pdf",
    });
    await expect(prepareImagesForOcr([badFile])).rejects.toThrow(/PNG|JPG|WEBP/i);

    const emptyImg = new File([], "empty.png", { type: "image/png" });
    await expect(prepareImagesForOcr([emptyImg])).rejects.toThrow(/rỗng/i);
  });

  it("scales large images to <= 1600px, encodes JPEG 0.82, cleans up canvas & bitmap, and returns raw base64", async () => {
    const closeSpy = vi.fn();
    globalThis.createImageBitmap = vi.fn(async () => ({
      width: 3200,
      height: 1600,
      close: closeSpy,
    })) as unknown as typeof createImageBitmap;

    const createdCanvases: HTMLCanvasElement[] = [];
    const drawImageCalls: Array<{ w: number; h: number }> = [];
    const fillRectSpy = vi.fn();
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      const el = origCreateElement(tag);
      if (tag.toLowerCase() === "canvas") {
        const canvasEl = el as HTMLCanvasElement;
        createdCanvases.push(canvasEl);
        vi.spyOn(canvasEl, "getContext").mockReturnValue({
          fillStyle: "",
          fillRect: fillRectSpy,
          drawImage: (_img: unknown, _x: number, _y: number, w: number, h: number) => {
            drawImageCalls.push({ w, h });
          },
        } as unknown as CanvasRenderingContext2D);
      }
      return el;
    });

    const file = new File([TINY_JPEG_BYTES], "hoa-don.png", { type: "image/png" });
    const prepared = await prepareImagesForOcr([file]);

    expect(prepared).toHaveLength(1);
    expect(prepared[0].mimeType).toBe("image/jpeg");
    expect(prepared[0].pageLabel).toBe("hoa-don.png");
    expect(prepared[0].dataBase64).toBe(
      Buffer.from(TINY_JPEG_BYTES).toString("base64")
    );
    expect(prepared[0].dataBase64).not.toContain("data:");
    expect(drawImageCalls).toEqual([{ w: 1600, h: 800 }]);
    expect(fillRectSpy).toHaveBeenCalledWith(0, 0, 1600, 800);
    expect(toBlobCalls).toEqual([{ mime: "image/jpeg", quality: 0.82 }]);
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(createdCanvases[0].width).toBe(0);
    expect(createdCanvases[0].height).toBe(0);
  });
});

describe("preparePdfPagesForOcr", () => {
  let toBlobSpy: ReturnType<typeof vi.spyOn>;
  let toBlobCalls: Array<{ mime?: string; quality?: number }>;

  beforeEach(() => {
    pdfjsMockState.numPages = 3;
    pdfjsMockState.failPassword = false;
    pdfjsMockState.failInvalid = false;
    pdfjsMockState.pageWidth = 595;
    pdfjsMockState.pageHeight = 842;
    pdfjsMockState.requestedPages = [];
    pdfjsMockState.viewportScales = [];
    pdfjsMockState.onPageRendered = null;
    pdfjsMockState.pageCleanupSpy.mockClear();
    pdfjsMockState.docCleanupSpy.mockClear();
    pdfjsMockState.destroySpy.mockClear();

    toBlobCalls = [];
    toBlobSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "toBlob")
      .mockImplementation((callback, mime, quality) => {
        toBlobCalls.push({ mime, quality });
        callback(new Blob([TINY_JPEG_BYTES], { type: "image/jpeg" }));
      });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    toBlobSpy.mockRestore();
  });

  it("caps default PDF extraction at 10 pages, keeps max side <= 1600px, and cleans up canvases & pdfDoc", async () => {
    pdfjsMockState.numPages = 12;
    const createdCanvases: HTMLCanvasElement[] = [];
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      const el = origCreateElement(tag);
      if (tag.toLowerCase() === "canvas") {
        createdCanvases.push(el as HTMLCanvasElement);
      }
      return el;
    });

    const pdfFile = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "scan.pdf", {
      type: "application/pdf",
    });
    const pages = await preparePdfPagesForOcr(pdfFile);

    expect(pages).toHaveLength(10);
    expect(pdfjsMockState.requestedPages).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(pages[0].pageLabel).toBe("Trang 1");
    expect(pages[9].pageLabel).toBe("Trang 10");
    expect(pages[0].mimeType).toBe("image/jpeg");
    expect(toBlobCalls[0]).toEqual({ mime: "image/jpeg", quality: 0.82 });

    // Scale for 842pt height -> min(2, 1600/842) <= 1600px
    const renderScale = pdfjsMockState.viewportScales[1];
    expect(Math.ceil(842 * renderScale)).toBeLessThanOrEqual(1600);

    expect(pdfjsMockState.pageCleanupSpy).toHaveBeenCalledTimes(10);
    expect(pdfjsMockState.docCleanupSpy).toHaveBeenCalledTimes(1);
    expect(pdfjsMockState.destroySpy).toHaveBeenCalledTimes(1);
    expect(createdCanvases).toHaveLength(10);
    for (const c of createdCanvases) {
      expect(c.width).toBe(0);
      expect(c.height).toBe(0);
    }
  });

  it("renders explicit selected pages (<= 10) and rejects password-protected or >10-page selections", async () => {
    pdfjsMockState.numPages = 15;
    const pdfFile = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "hop-dong.pdf", {
      type: "application/pdf",
    });

    const subset = await preparePdfPagesForOcr(pdfFile, [11, 13, 15]);
    expect(subset.map((p) => p.pageLabel)).toEqual([
      "Trang 11",
      "Trang 13",
      "Trang 15",
    ]);

    await expect(
      preparePdfPagesForOcr(pdfFile, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    ).rejects.toThrow(/10 trang/i);

    pdfjsMockState.failPassword = true;
    await expect(preparePdfPagesForOcr(pdfFile)).rejects.toThrow(
      /mật khẩu|mã hóa/i
    );
    expect(pdfjsMockState.destroySpy).toHaveBeenCalled();
  });

  it("aborts cleanly via AbortSignal during PDF rendering and still cleans up resources", async () => {
    pdfjsMockState.numPages = 4;
    const controller = new AbortController();
    pdfjsMockState.onPageRendered = (pageNum) => {
      if (pageNum === 1) {
        controller.abort();
      }
    };

    const pdfFile = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "abort.pdf", {
      type: "application/pdf",
    });

    await expect(
      preparePdfPagesForOcr(pdfFile, undefined, controller.signal)
    ).rejects.toMatchObject({ name: "AbortError" });

    expect(pdfjsMockState.pageCleanupSpy).toHaveBeenCalledTimes(1);
    expect(pdfjsMockState.docCleanupSpy).toHaveBeenCalledTimes(1);
    expect(pdfjsMockState.destroySpy).toHaveBeenCalledTimes(1);
  });

  it("maps InvalidPDFException to a clean Vietnamese error without leaking English pdfjs messages", async () => {
    pdfjsMockState.failInvalid = true;
    const pdfFile = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "broken.pdf", {
      type: "application/pdf",
    });

    await expect(preparePdfPagesForOcr(pdfFile)).rejects.toThrow(
      "Không thể đọc file PDF. Vui lòng kiểm tra lại định dạng file."
    );
    expect(pdfjsMockState.destroySpy).toHaveBeenCalledTimes(1);
  });
});

describe("buildOcrBatches & runBatchedOcr (CRITICAL Review Focus #3)", () => {
  function makePreparedPages(count: number, sizeEach = 100): OcrPreparedPage[] {
    return Array.from({ length: count }, (_, idx) => ({
      mimeType: "image/jpeg",
      dataBase64: String.fromCharCode(65 + (idx % 26)).repeat(sizeEach),
      pageLabel: `Trang ${idx + 1}`,
    }));
  }

  it("groups pages into batches of <= 2 pages and falls back to 1 page if 2 pages exceed 2_400_000 base64 chars", () => {
    expect(OCR_BATCH_SIZE).toBe(2);
    expect(MAX_OCR_BATCH_BASE64_CHARS).toBe(2_400_000);

    const fiveSmall = makePreparedPages(5, 1000);
    const smallBatches = buildOcrBatches(fiveSmall);
    expect(smallBatches.map((b) => b.length)).toEqual([2, 2, 1]);

    const mixedSizes: OcrPreparedPage[] = [
      { mimeType: "image/jpeg", dataBase64: "A".repeat(1_500_000), pageLabel: "Trang 1" },
      { mimeType: "image/jpeg", dataBase64: "B".repeat(1_500_000), pageLabel: "Trang 2" },
      { mimeType: "image/jpeg", dataBase64: "C".repeat(800_000), pageLabel: "Trang 3" },
    ];
    const sizedBatches = buildOcrBatches(mixedSizes);
    expect(sizedBatches.map((b) => b.map((p) => p.pageLabel))).toEqual([
      ["Trang 1"],
      ["Trang 2", "Trang 3"],
    ]);
  });

  it("executes batches sequentially, merges output with blank lines, and reports progress", async () => {
    const pages = makePreparedPages(5, 64);
    const getIdToken = vi.fn().mockResolvedValue("firebase-token-1");
    const onProgress = vi.fn();

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ text: "Văn bản trang 1-2", pageCount: 2 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ text: "Văn bản trang 3-4", pageCount: 2 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ text: "Văn bản trang 5", pageCount: 1 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    const result = await runBatchedOcr(pages, getIdToken, {
      fetchImpl: fetchMock as unknown as typeof fetch,
      onProgress,
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/converter/ocr");
    expect(
      new Headers((fetchMock.mock.calls[0]?.[1] as RequestInit).headers).get(
        "Authorization"
      )
    ).toBe("Bearer firebase-token-1");

    expect(onProgress.mock.calls).toEqual([
      [2, 5],
      [4, 5],
      [5, 5],
    ]);
    expect(result).toEqual({
      text: "Văn bản trang 1-2\n\nVăn bản trang 3-4\n\nVăn bản trang 5",
      completedPages: 5,
      totalPages: 5,
      partialError: null,
      cancelled: false,
    });
  });

  it("stops immediately without calling batch K+1 on 429/500/network/invalid-JSON errors and preserves batches 1..K-1", async () => {
    const pages = makePreparedPages(6, 64); // 3 batches of 2
    const getIdToken = vi.fn().mockResolvedValue("firebase-token-1");

    // Batch 1 succeeds, Batch 2 returns 429 -> Batch 3 MUST NOT run
    const fetch429 = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ text: "Kết quả lô 1", pageCount: 2 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: "Hệ thống đang chạm giới hạn tần suất.",
            code: "RATE_LIMITED",
          }),
          { status: 429, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ text: "Should never run", pageCount: 2 }), {
          status: 200,
        })
      );

    const res429 = await runBatchedOcr(pages, getIdToken, {
      fetchImpl: fetch429 as unknown as typeof fetch,
    });

    expect(fetch429).toHaveBeenCalledTimes(2);
    expect(res429.text).toBe("Kết quả lô 1");
    expect(res429.completedPages).toBe(2);
    expect(res429.totalPages).toBe(6);
    expect(res429.cancelled).toBe(false);
    expect(res429.partialError).toMatch(/giới hạn tần suất/i);

    // Batch 1 succeeds, Batch 2 throws network error -> Batch 3 MUST NOT run
    const fetchNetworkErr = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ text: "Kết quả lô 1", pageCount: 2 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ text: "Should never run", pageCount: 2 }), {
          status: 200,
        })
      );

    const resNet = await runBatchedOcr(pages, getIdToken, {
      fetchImpl: fetchNetworkErr as unknown as typeof fetch,
    });

    expect(fetchNetworkErr).toHaveBeenCalledTimes(2);
    expect(resNet.text).toBe("Kết quả lô 1");
    expect(resNet.completedPages).toBe(2);
    expect(resNet.cancelled).toBe(false);
    expect(resNet.partialError).toBeTruthy();

    // Batch 1 succeeds, Batch 2 returns invalid JSON -> Batch 3 MUST NOT run
    const fetchInvalidJson = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ text: "Kết quả lô 1", pageCount: 2 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(new Response("<html>bad gateway</html>", { status: 200 }));

    const resInvalidJson = await runBatchedOcr(pages, getIdToken, {
      fetchImpl: fetchInvalidJson as unknown as typeof fetch,
    });
    expect(fetchInvalidJson).toHaveBeenCalledTimes(2);
    expect(resInvalidJson.text).toBe("Kết quả lô 1");
    expect(resInvalidJson.completedPages).toBe(2);
    expect(resInvalidJson.partialError).toBeTruthy();

    // Batch 1 fails immediately with 403 -> Batch 2 MUST NOT run
    const fetch403 = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Forbidden", code: "FORBIDDEN" }), {
          status: 403,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ text: "Should never run", pageCount: 2 }), {
          status: 200,
        })
      );

    const res403 = await runBatchedOcr(pages, getIdToken, {
      fetchImpl: fetch403 as unknown as typeof fetch,
    });
    expect(fetch403).toHaveBeenCalledTimes(1);
    expect(res403.text).toBe("");
    expect(res403.completedPages).toBe(0);
    expect(res403.partialError).toBeTruthy();
  });

  it("stops immediately on AbortSignal mid-run, preserves completed batches, and sets cancelled: true", async () => {
    const pages = makePreparedPages(6, 64); // 3 batches of 2
    const getIdToken = vi.fn().mockResolvedValue("firebase-token-1");

    // Pre-aborted signal fires 0 requests
    const preAborted = new AbortController();
    preAborted.abort();
    const fetchZero = vi.fn();
    const preResult = await runBatchedOcr(pages, getIdToken, {
      fetchImpl: fetchZero as unknown as typeof fetch,
      signal: preAborted.signal,
    });
    expect(fetchZero).not.toHaveBeenCalled();
    expect(preResult).toEqual({
      text: "",
      completedPages: 0,
      totalPages: 6,
      partialError: null,
      cancelled: true,
    });

    // Mid-run abort during batch 2 preserves batch 1 and never calls batch 3
    const midController = new AbortController();
    const fetchMidAbort = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ text: "Nội dung đã trích lô 1", pageCount: 2 }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockImplementationOnce((_url: string, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
          setTimeout(() => midController.abort(), 10);
        });
      })
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ text: "Should never run", pageCount: 2 }), {
          status: 200,
        })
      );

    const midResult = await runBatchedOcr(pages, getIdToken, {
      fetchImpl: fetchMidAbort as unknown as typeof fetch,
      signal: midController.signal,
    });

    expect(fetchMidAbort).toHaveBeenCalledTimes(2);
    expect(midResult).toEqual({
      text: "Nội dung đã trích lô 1",
      completedPages: 2,
      totalPages: 6,
      partialError: null,
      cancelled: true,
    });
  });

  it("maps raw getIdToken() auth errors and empty tokens to Vietnamese session error without calling fetch", async () => {
    const pages = makePreparedPages(2, 64);
    const fetchMock = vi.fn();

    const failingTokenRes = await runBatchedOcr(
      pages,
      vi.fn().mockRejectedValue(new Error("auth/network-request-failed")),
      { fetchImpl: fetchMock as unknown as typeof fetch }
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(failingTokenRes).toEqual({
      text: "",
      completedPages: 0,
      totalPages: 2,
      partialError:
        "Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.",
      cancelled: false,
    });

    const blankTokenRes = await runBatchedOcr(
      pages,
      vi.fn().mockResolvedValue("   "),
      { fetchImpl: fetchMock as unknown as typeof fetch }
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(blankTokenRes).toEqual({
      text: "",
      completedPages: 0,
      totalPages: 2,
      partialError:
        "Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.",
      cancelled: false,
    });
  });
});
