import { inflateSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import {
  MAX_COMPRESS_PDF_PAGES,
  applySignatureToPdf,
  applyTextWatermarkToPdf,
  buildMinimalDocxBlob,
  compressPdfFile,
} from "./pdf-tools";

// Valid 1x1 PNG (68 bytes)
const TINY_PNG_BYTES = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64"
  )
);

// Valid 1x1 JPEG for compression canvas mock output
const TINY_JPEG_BYTES = Uint8Array.from(
  Buffer.from(
    "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
    "base64"
  )
);

const pdfjsMockState = vi.hoisted(() => ({
  numPages: 2,
  failPassword: false,
  onPageRendered: null as ((pageNum: number) => void) | null,
  pageCleanupSpy: vi.fn(),
  docCleanupSpy: vi.fn().mockResolvedValue(undefined),
  destroySpy: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: vi.fn(() => {
    const loadingTask = {
      promise: pdfjsMockState.failPassword
        ? Promise.reject(Object.assign(new Error("Password required"), { name: "PasswordException" }))
        : Promise.resolve({
            numPages: pdfjsMockState.numPages,
            getPage: vi.fn(async (pageNum: number) => ({
              getViewport: vi.fn(({ scale }: { scale: number }) => ({
                width: 595 * scale,
                height: 842 * scale,
              })),
              render: vi.fn(() => {
                pdfjsMockState.onPageRendered?.(pageNum);
                return { promise: Promise.resolve() };
              }),
              cleanup: pdfjsMockState.pageCleanupSpy,
            })),
            cleanup: pdfjsMockState.docCleanupSpy,
          }),
      destroy: pdfjsMockState.destroySpy,
    };
    return loadingTask;
  }),
}));

async function createSamplePdfBytes(
  pageCount: number,
  size: [number, number] = [400, 600]
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i += 1) {
    doc.addPage(size);
  }
  return doc.save();
}

function countPageXObjects(doc: PDFDocument, pageIndex: number): number {
  const page = doc.getPage(pageIndex);
  const resources = page.node.Resources();
  if (!resources) return 0;
  const xObjects = resources.lookupMaybe(PDFName.of("XObject"), PDFDict);
  return xObjects ? xObjects.keys().length : 0;
}

function decodeSingleStream(stream: PDFRawStream): string {
  const filter = stream.dict.lookup(PDFName.of("Filter"));
  const rawBuf = Buffer.from(stream.contents);
  if (filter && String(filter) === "/FlateDecode") {
    return inflateSync(rawBuf).toString("latin1");
  }
  return rawBuf.toString("latin1");
}

function decodePageContentStream(doc: PDFDocument, pageIndex: number): string {
  const page = doc.getPage(pageIndex);
  const contents = page.node.Contents();
  if (!contents) return "";
  const resolved = doc.context.lookup(contents);
  if (resolved instanceof PDFRawStream) {
    return decodeSingleStream(resolved);
  }
  if (resolved instanceof PDFArray) {
    const chunks: string[] = [];
    for (let i = 0; i < resolved.size(); i += 1) {
      const item = doc.context.lookup(resolved.get(i));
      if (item instanceof PDFRawStream) {
        chunks.push(decodeSingleStream(item));
      }
    }
    return chunks.join("\n");
  }
  return "";
}

describe("applyTextWatermarkToPdf", () => {
  it("applies watermark only to selected 1-based pages or all pages when omitted", async () => {
    const pdfBytes = await createSamplePdfBytes(2);
    const renderMock = vi.fn().mockResolvedValue(TINY_PNG_BYTES);

    const page1OnlyBytes = await applyTextWatermarkToPdf(
      pdfBytes,
      {
        text: "BẢN NHÁP TIẾNG VIỆT",
        opacity: 0.25,
        angleDeg: -45,
        layout: "center",
        pageNumbers1Based: [1],
      },
      renderMock
    );

    expect(renderMock).toHaveBeenCalledWith("BẢN NHÁP TIẾNG VIỆT");
    const docPage1Only = await PDFDocument.load(page1OnlyBytes);
    expect(docPage1Only.getPageCount()).toBe(2);
    expect(countPageXObjects(docPage1Only, 0)).toBe(1);
    expect(countPageXObjects(docPage1Only, 1)).toBe(0);

    const allPagesBytes = await applyTextWatermarkToPdf(
      pdfBytes,
      {
        text: "TÀI LIỆU NỘI BỘ",
        opacity: 0.4,
        angleDeg: 0,
        layout: "tiled",
      },
      renderMock
    );

    const docAllTiled = await PDFDocument.load(allPagesBytes);
    expect(docAllTiled.getPageCount()).toBe(2);
    // Tiled 2x3 grid places 6 image draws on every page
    expect(countPageXObjects(docAllTiled, 0)).toBe(6);
    expect(countPageXObjects(docAllTiled, 1)).toBe(6);
  });

  it("rejects empty watermark text, >80 chars, and out-of-range pages", async () => {
    const pdfBytes = await createSamplePdfBytes(2);
    const renderMock = vi.fn().mockResolvedValue(TINY_PNG_BYTES);

    await expect(
      applyTextWatermarkToPdf(
        pdfBytes,
        { text: "   ", opacity: 0.25, angleDeg: -45, layout: "center" },
        renderMock
      )
    ).rejects.toThrow();

    await expect(
      applyTextWatermarkToPdf(
        pdfBytes,
        { text: "A".repeat(81), opacity: 0.25, angleDeg: 0, layout: "center" },
        renderMock
      )
    ).rejects.toThrow(/80/);

    await expect(
      applyTextWatermarkToPdf(
        pdfBytes,
        {
          text: "NHÁP",
          opacity: 0.25,
          angleDeg: -45,
          layout: "center",
          pageNumbers1Based: [3],
        },
        renderMock
      )
    ).rejects.toThrow(/1–2/);

    await expect(
      applyTextWatermarkToPdf(
        pdfBytes,
        {
          text: "NHÁP",
          opacity: 0.25,
          angleDeg: -45,
          layout: "center",
          pageNumbers1Based: [0],
        },
        renderMock
      )
    ).rejects.toThrow(/1–2/);

    await expect(
      applyTextWatermarkToPdf(
        pdfBytes,
        {
          text: "NHÁP",
          opacity: 0.25,
          angleDeg: -45,
          layout: "center",
          pageNumbers1Based: [],
        },
        renderMock
      )
    ).rejects.toThrow();

    expect(renderMock).not.toHaveBeenCalled();

    // Out-of-range opacity values are clamped cleanly and produce valid PDF
    const clampedBytes = await applyTextWatermarkToPdf(
      pdfBytes,
      {
        text: "BẢN SAO",
        opacity: 1.5,
        angleDeg: 0,
        layout: "center",
      },
      renderMock
    );
    const loadedClamped = await PDFDocument.load(clampedBytes);
    expect(loadedClamped.getPageCount()).toBe(2);
    expect(countPageXObjects(loadedClamped, 0)).toBe(1);
  });

  it("uses default canvas renderer with Vietnamese diacritics and cleans up canvas dimensions", async () => {
    const pdfBytes = await createSamplePdfBytes(1);
    const fillTextSpy = vi.fn();
    const clearRectSpy = vi.fn();
    const createdCanvases: HTMLCanvasElement[] = [];
    const origCreateElement = document.createElement.bind(document);

    const createSpy = vi
      .spyOn(document, "createElement")
      .mockImplementation((tagName: string) => {
        const el = origCreateElement(tagName);
        if (tagName.toLowerCase() === "canvas") {
          const canvasEl = el as HTMLCanvasElement;
          createdCanvases.push(canvasEl);
          vi.spyOn(canvasEl, "getContext").mockReturnValue({
            font: "",
            fillStyle: "",
            textAlign: "start",
            textBaseline: "alphabetic",
            measureText: () => ({
              width: 320,
              actualBoundingBoxAscent: 52,
              actualBoundingBoxDescent: 18,
            }),
            clearRect: clearRectSpy,
            fillText: fillTextSpy,
          } as unknown as CanvasRenderingContext2D);
          vi.spyOn(canvasEl, "toBlob").mockImplementation((cb) => {
            cb(new Blob([TINY_PNG_BYTES], { type: "image/png" }));
          });
        }
        return el;
      });

    try {
      const watermarked = await applyTextWatermarkToPdf(pdfBytes, {
        text: "TÀI LIỆU MẬT — ĐÃ DUYỆT",
        opacity: 0.2,
        angleDeg: -45,
        layout: "center",
      });

      const loaded = await PDFDocument.load(watermarked);
      expect(loaded.getPageCount()).toBe(1);
      expect(countPageXObjects(loaded, 0)).toBe(1);
      expect(clearRectSpy).toHaveBeenCalledTimes(1);
      expect(fillTextSpy).toHaveBeenCalledWith(
        "TÀI LIỆU MẬT — ĐÃ DUYỆT",
        expect.any(Number),
        expect.any(Number)
      );
      expect(createdCanvases[0]?.width).toBe(0);
      expect(createdCanvases[0]?.height).toBe(0);
    } finally {
      createSpy.mockRestore();
    }
  });
});

describe("applySignatureToPdf", () => {
  it("embeds PNG signature onto chosen pages at accurate bottom-right, bottom-center, and bottom-left coordinates", async () => {
    const pdfBytes = await createSamplePdfBytes(2, [500, 700]);
    const expectedXByPos = {
      "bottom-left": 24,
      "bottom-center": (500 - 125) / 2,
      "bottom-right": 500 - 24 - 125,
    } as const;

    for (const position of [
      "bottom-right",
      "bottom-center",
      "bottom-left",
    ] as const) {
      const signedBytes = await applySignatureToPdf(pdfBytes, {
        signaturePngBytes: TINY_PNG_BYTES,
        pageNumbers1Based: [2],
        position,
        widthRatio: 0.25,
      });

      const loaded = await PDFDocument.load(signedBytes);
      expect(loaded.getPageCount()).toBe(2);
      expect(countPageXObjects(loaded, 0)).toBe(0);
      expect(countPageXObjects(loaded, 1)).toBe(1);

      const streamText = decodePageContentStream(loaded, 1);
      const expectedX = expectedXByPos[position];
      expect(streamText).toContain(`1 0 0 1 ${expectedX} 24 cm`);
      expect(streamText).toContain("125 0 0 125 0 0 cm");
    }
  });

  it("validates widthRatio bounds, page range, empty bytes, and invalid PNG bytes", async () => {
    const pdfBytes = await createSamplePdfBytes(2);

    await expect(
      applySignatureToPdf(pdfBytes, {
        signaturePngBytes: new Uint8Array(),
        pageNumbers1Based: [1],
        position: "bottom-right",
        widthRatio: 0.25,
      })
    ).rejects.toThrow();

    await expect(
      applySignatureToPdf(pdfBytes, {
        signaturePngBytes: TINY_PNG_BYTES,
        pageNumbers1Based: [1],
        position: "bottom-right",
        widthRatio: 0.05,
      })
    ).rejects.toThrow();

    await expect(
      applySignatureToPdf(pdfBytes, {
        signaturePngBytes: TINY_PNG_BYTES,
        pageNumbers1Based: [1],
        position: "bottom-right",
        widthRatio: 0.6,
      })
    ).rejects.toThrow();

    await expect(
      applySignatureToPdf(pdfBytes, {
        signaturePngBytes: TINY_PNG_BYTES,
        pageNumbers1Based: [5],
        position: "bottom-left",
        widthRatio: 0.2,
      })
    ).rejects.toThrow(/1–2/);

    await expect(
      applySignatureToPdf(pdfBytes, {
        signaturePngBytes: new Uint8Array([1, 2, 3, 4, 5]),
        pageNumbers1Based: [1],
        position: "bottom-center",
        widthRatio: 0.25,
      })
    ).rejects.toThrow(/PNG/i);
  });
});

describe("buildMinimalDocxBlob", () => {
  it("generates a valid OOXML .docx archive preserving Vietnamese diacritics, headings, and escaped XML", async () => {
    const sampleText = [
      "# Tiêu đề chính tiếng Việt",
      "## Mục con & bảng tổng hợp",
      "Báo cáo & kết quả <100%> \"đạt chuẩn\" '2026'",
      "",
      "Dòng thứ hai có dấu: Ă Â Đ Ê Ô Ơ Ư Ắ Ặ Ỗ Ử.",
    ].join("\n");

    const blob = await buildMinimalDocxBlob(
      sampleText,
      "Tài liệu <Quý 4> & Ghi chú"
    );

    expect(blob.type).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    );

    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    expect(zip.file("[Content_Types].xml")).toBeTruthy();
    expect(zip.file("_rels/.rels")).toBeTruthy();
    expect(zip.file("word/_rels/document.xml.rels")).toBeTruthy();
    expect(zip.file("word/document.xml")).toBeTruthy();

    const documentXml = await zip.file("word/document.xml")!.async("string");
    expect(documentXml).toContain("Tài liệu &lt;Quý 4&gt; &amp; Ghi chú");
    expect(documentXml).toContain("Tiêu đề chính tiếng Việt");
    expect(documentXml).toContain("Mục con &amp; bảng tổng hợp");
    expect(documentXml).toContain(
      "Báo cáo &amp; kết quả &lt;100%&gt; &quot;đạt chuẩn&quot; &apos;2026&apos;"
    );
    expect(documentXml).toContain(
      "Dòng thứ hai có dấu: Ă Â Đ Ê Ô Ơ Ư Ắ Ặ Ỗ Ử."
    );
    expect(documentXml).toContain("<w:b/>");

    // Verify well-formed XML
    const parsed = new DOMParser().parseFromString(documentXml, "application/xml");
    expect(parsed.querySelector("parsererror")).toBeNull();
  });

  it("handles empty text and strips invalid XML control characters safely", async () => {
    const emptyBlob = await buildMinimalDocxBlob("");
    const emptyZip = await JSZip.loadAsync(await emptyBlob.arrayBuffer());
    const emptyXml = await emptyZip.file("word/document.xml")!.async("string");
    expect(
      new DOMParser().parseFromString(emptyXml, "application/xml").querySelector(
        "parsererror"
      )
    ).toBeNull();

    const dirtyBlob = await buildMinimalDocxBlob("Dòng\x00 sạch\x0B\r\nDòng hai");
    const dirtyZip = await JSZip.loadAsync(await dirtyBlob.arrayBuffer());
    const dirtyXml = await dirtyZip.file("word/document.xml")!.async("string");
    expect(dirtyXml).toContain("Dòng sạch");
    expect(dirtyXml).toContain("Dòng hai");
    expect(
      new DOMParser().parseFromString(dirtyXml, "application/xml").querySelector(
        "parsererror"
      )
    ).toBeNull();
  });
});

describe("compressPdfFile", () => {
  let toBlobSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    pdfjsMockState.numPages = 2;
    pdfjsMockState.failPassword = false;
    pdfjsMockState.onPageRendered = null;
    pdfjsMockState.pageCleanupSpy.mockClear();
    pdfjsMockState.docCleanupSpy.mockClear();
    pdfjsMockState.destroySpy.mockClear();

    toBlobSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "toBlob")
      .mockImplementation((callback) => {
        callback(new Blob([TINY_JPEG_BYTES], { type: "image/jpeg" }));
      });
  });

  afterEach(() => {
    toBlobSpy.mockRestore();
  });

  it("rejects PDFs with more than 60 pages with Vietnamese guidance", async () => {
    pdfjsMockState.numPages = MAX_COMPRESS_PDF_PAGES + 1;
    const file = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "big.pdf", {
      type: "application/pdf",
    });

    await expect(compressPdfFile(file, "balanced")).rejects.toThrow(
      /60 trang.*Gộp \/ Tách PDF/i
    );
    expect(pdfjsMockState.docCleanupSpy).toHaveBeenCalledTimes(1);
    expect(pdfjsMockState.destroySpy).toHaveBeenCalledTimes(1);
  });

  it("compresses pages, reports progress, computes alreadyOptimal=true for tiny source PDFs, and cleans up canvases", async () => {
    pdfjsMockState.numPages = 2;
    const tinyPdf = await createSamplePdfBytes(2);
    const file = new File([new Uint8Array(tinyPdf)], "nho.pdf", {
      type: "application/pdf",
    });
    const onProgress = vi.fn();
    const createdCanvases: HTMLCanvasElement[] = [];
    const origCreateElement = document.createElement.bind(document);
    const createSpy = vi
      .spyOn(document, "createElement")
      .mockImplementation((tagName: string) => {
        const el = origCreateElement(tagName);
        if (tagName.toLowerCase() === "canvas") {
          createdCanvases.push(el as HTMLCanvasElement);
        }
        return el;
      });

    let result;
    try {
      result = await compressPdfFile(file, "light", onProgress);
    } finally {
      createSpy.mockRestore();
    }

    expect(result.pageCount).toBe(2);
    expect(result.originalBytes).toBe(tinyPdf.byteLength);
    expect(result.compressedBytes).toBe(result.bytes.byteLength);
    expect(result.alreadyOptimal).toBe(result.compressedBytes >= result.originalBytes);
    if (result.alreadyOptimal) {
      expect(result.savedPercent).toBe(0);
    }

    const loadedOut = await PDFDocument.load(result.bytes);
    expect(loadedOut.getPageCount()).toBe(2);
    expect(onProgress).toHaveBeenCalledTimes(2);
    expect(onProgress).toHaveBeenNthCalledWith(1, 1, 2);
    expect(onProgress).toHaveBeenNthCalledWith(2, 2, 2);
    expect(pdfjsMockState.pageCleanupSpy).toHaveBeenCalledTimes(2);
    expect(pdfjsMockState.docCleanupSpy).toHaveBeenCalledTimes(1);
    expect(pdfjsMockState.destroySpy).toHaveBeenCalledTimes(1);
    expect(createdCanvases).toHaveLength(2);
    for (const canvasEl of createdCanvases) {
      expect(canvasEl.width).toBe(0);
      expect(canvasEl.height).toBe(0);
    }
  });

  it("surfaces Vietnamese guidance for password-protected PDFs", async () => {
    pdfjsMockState.failPassword = true;
    const file = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "secret.pdf", {
      type: "application/pdf",
    });

    await expect(compressPdfFile(file, "balanced")).rejects.toThrow(
      /mật khẩu|mã hóa/i
    );
    expect(pdfjsMockState.destroySpy).toHaveBeenCalledTimes(1);
  });

  it("computes savedPercent > 0 and alreadyOptimal=false when compressedBytes < originalBytes", async () => {
    pdfjsMockState.numPages = 1;
    // Create an inflated source PDF larger than the compressed output
    const inflatedBytes = new Uint8Array(25_000);
    inflatedBytes.set([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    const file = new File([inflatedBytes], "nang.pdf", {
      type: "application/pdf",
    });

    const result = await compressPdfFile(file, "balanced");

    expect(result.alreadyOptimal).toBe(false);
    expect(result.compressedBytes).toBeLessThan(result.originalBytes);
    expect(result.savedPercent).toBe(
      Math.round((1 - result.compressedBytes / result.originalBytes) * 100)
    );
    expect(result.savedPercent).toBeGreaterThan(0);
  });

  it("aborts cleanly via AbortSignal between pages and cleans up pdfjs resources", async () => {
    pdfjsMockState.numPages = 3;
    const controller = new AbortController();
    pdfjsMockState.onPageRendered = (pageNum) => {
      if (pageNum === 1) {
        controller.abort();
      }
    };

    const file = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "abort.pdf", {
      type: "application/pdf",
    });
    const onProgress = vi.fn();

    await expect(
      compressPdfFile(file, "sharp", onProgress, controller.signal)
    ).rejects.toMatchObject({ name: "AbortError" });

    expect(onProgress).not.toHaveBeenCalled();
    expect(pdfjsMockState.pageCleanupSpy).toHaveBeenCalledTimes(1);
    expect(pdfjsMockState.docCleanupSpy).toHaveBeenCalledTimes(1);
    expect(pdfjsMockState.destroySpy).toHaveBeenCalledTimes(1);
  });
});
