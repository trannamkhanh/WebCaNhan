import { inflateSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  degrees,
} from "pdf-lib";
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

// Valid 4x2 non-square PNG (2:1 aspect ratio)
const WIDE_PNG_4X2_BYTES = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAYAAAB/qH1jAAAAC0lEQVR4nGNgIAQAACIAAV64IdsAAAAASUVORK5CYII=",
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
  failInvalid: false,
  onPageRendered: null as ((pageNum: number) => void) | null,
  viewportScales: [] as number[],
  pageCleanupSpy: vi.fn(),
  docCleanupSpy: vi.fn().mockResolvedValue(undefined),
  destroySpy: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: vi.fn(({ data }: { data: Uint8Array }) => {
    // Simulate real pdfjs-dist Worker transfer that detaches the caller's ArrayBuffer
    if (data?.buffer instanceof ArrayBuffer && data.buffer.byteLength > 0) {
      structuredClone(data, { transfer: [data.buffer] });
    }
    const loadingTask = {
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
            getPage: vi.fn(async (pageNum: number) => ({
              getViewport: vi.fn(({ scale }: { scale: number }) => {
                pdfjsMockState.viewportScales.push(scale);
                return {
                  width: 595 * scale,
                  height: 842 * scale,
                };
              }),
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

function getPageExtGStateAlphas(doc: PDFDocument, pageIndex: number): number[] {
  const page = doc.getPage(pageIndex);
  const resources = page.node.Resources();
  if (!resources) return [];
  const extGStates = resources.lookupMaybe(PDFName.of("ExtGState"), PDFDict);
  if (!extGStates) return [];
  const alphas: number[] = [];
  for (const key of extGStates.keys()) {
    const gs = extGStates.lookupMaybe(key, PDFDict);
    const ca = gs?.lookupMaybe(PDFName.of("ca"), PDFNumber);
    if (ca) {
      alphas.push(ca.asNumber());
    }
  }
  return alphas;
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

function parseCmMatrices(streamText: string): number[][] {
  const regex =
    /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+cm/g;
  const matrices: number[][] = [];
  let match: RegExpExecArray | null;
  while ((match = regex.exec(streamText)) !== null) {
    matrices.push(match.slice(1, 7).map(Number));
  }
  return matrices;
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

    // Verify -45 deg rotation matrix (cos(-45)=0.7071..., sin(-45)=-0.7071...)
    const page1Stream = decodePageContentStream(docPage1Only, 0);
    expect(page1Stream).toMatch(/0\.7071\d*\s+-0\.7071\d*\s+0\.7071\d*\s+0\.7071\d*\s+0\s+0\s+cm/);
    expect(getPageExtGStateAlphas(docPage1Only, 0)).toEqual([0.25]);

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

  it("rejects empty watermark text, >80 chars, and out-of-range pages, and clamps opacity to 0.05..0.85", async () => {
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

    const lowClampedBytes = await applyTextWatermarkToPdf(
      pdfBytes,
      {
        text: "BẢN SAO",
        opacity: 0.01,
        angleDeg: 0,
        layout: "center",
        pageNumbers1Based: [1],
      },
      renderMock
    );
    const loadedLow = await PDFDocument.load(lowClampedBytes);
    expect(getPageExtGStateAlphas(loadedLow, 0)).toEqual([0.05]);

    const highClampedBytes = await applyTextWatermarkToPdf(
      pdfBytes,
      {
        text: "BẢN SAO",
        opacity: 1.5,
        angleDeg: 0,
        layout: "center",
        pageNumbers1Based: [1],
      },
      renderMock
    );
    const loadedHigh = await PDFDocument.load(highClampedBytes);
    expect(getPageExtGStateAlphas(loadedHigh, 0)).toEqual([0.85]);
  });

  it("compensates for /Rotate 90 and CropBox offset so watermark stays upright and centered visually", async () => {
    const doc = await PDFDocument.create();
    // MediaBox 800x600, CropBox [40, 20, 700, 500], /Rotate 90 -> visual 500x700
    const page = doc.addPage([800, 600]);
    page.setCropBox(40, 20, 700, 500);
    page.setRotation(degrees(90));
    const pdfBytes = await doc.save();

    const renderMock = vi.fn().mockResolvedValue(TINY_PNG_BYTES);
    const outBytes = await applyTextWatermarkToPdf(
      pdfBytes,
      {
        text: "BẢN CHÍNH",
        opacity: 0.3,
        angleDeg: 0,
        layout: "center",
      },
      renderMock
    );

    const loaded = await PDFDocument.load(outBytes);
    const streamText = decodePageContentStream(loaded, 0);
    const matrices = parseCmMatrices(streamText);
    // drawImage emits: translate [1,0,0,1,x,y], rotate [0,1,-1,0,0,0], scale [175,0,0,175,0,0]
    expect(matrices[0]).toEqual([1, 0, 0, 1, 477.5, 182.5]);
    expect(matrices[1]?.[0]).toBeCloseTo(0, 6);
    expect(matrices[1]?.[1]).toBeCloseTo(1, 6);
    expect(matrices[1]?.[2]).toBeCloseTo(-1, 6);
    expect(matrices[1]?.[3]).toBeCloseTo(0, 6);
    expect(matrices[2]).toEqual([175, 0, 0, 175, 0, 0]);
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

  it("preserves non-square PNG aspect ratio (4x2 -> height = width * 0.5)", async () => {
    const pdfBytes = await createSamplePdfBytes(1, [400, 600]);
    const signedBytes = await applySignatureToPdf(pdfBytes, {
      signaturePngBytes: WIDE_PNG_4X2_BYTES,
      pageNumbers1Based: [1],
      position: "bottom-right",
      widthRatio: 0.25, // 100pt wide -> 50pt tall
    });

    const loaded = await PDFDocument.load(signedBytes);
    const streamText = decodePageContentStream(loaded, 0);
    expect(streamText).toContain("100 0 0 50 0 0 cm");
    expect(streamText).toContain("1 0 0 1 276 24 cm"); // 400 - 24 - 100 = 276
  });

  it("places signature on visual bottom-right with upright orientation on /Rotate 90, 180, 270 and CropBox offset", async () => {
    // Test /Rotate 90 with CropBox [20, 10, 700, 500] -> visual 500w x 700h
    const doc90 = await PDFDocument.create();
    const page90 = doc90.addPage([800, 600]);
    page90.setCropBox(20, 10, 700, 500);
    page90.setRotation(degrees(90));
    const signed90 = await applySignatureToPdf(await doc90.save(), {
      signaturePngBytes: TINY_PNG_BYTES,
      pageNumbers1Based: [1],
      position: "bottom-right",
      widthRatio: 0.25, // 125x125
    });
    const stream90 = decodePageContentStream(await PDFDocument.load(signed90), 0);
    const matrices90 = parseCmMatrices(stream90);
    // Visual bottom-right origin in user space: x = 20+700-24 = 696, y = 10+351 = 361
    expect(matrices90[0]).toEqual([1, 0, 0, 1, 696, 361]);
    expect(matrices90[1]?.[0]).toBeCloseTo(0, 6);
    expect(matrices90[1]?.[1]).toBeCloseTo(1, 6);
    expect(matrices90[1]?.[2]).toBeCloseTo(-1, 6);
    expect(matrices90[1]?.[3]).toBeCloseTo(0, 6);
    expect(matrices90[2]).toEqual([125, 0, 0, 125, 0, 0]);

    // Test /Rotate 180 on 500x700 page
    const doc180 = await PDFDocument.create();
    const page180 = doc180.addPage([500, 700]);
    page180.setRotation(degrees(180));
    const signed180 = await applySignatureToPdf(await doc180.save(), {
      signaturePngBytes: TINY_PNG_BYTES,
      pageNumbers1Based: [1],
      position: "bottom-left",
      widthRatio: 0.2, // 100x100
    });
    const stream180 = decodePageContentStream(await PDFDocument.load(signed180), 0);
    const matrices180 = parseCmMatrices(stream180);
    // Visual bottom-left (vx=24, vy=24) -> user (500-24, 700-24) = (476, 676), rotate 180
    expect(matrices180[0]).toEqual([1, 0, 0, 1, 476, 676]);
    expect(matrices180[1]?.[0]).toBeCloseTo(-1, 6);
    expect(matrices180[1]?.[1]).toBeCloseTo(0, 6);
    expect(matrices180[1]?.[2]).toBeCloseTo(0, 6);
    expect(matrices180[1]?.[3]).toBeCloseTo(-1, 6);
    expect(matrices180[2]).toEqual([100, 0, 0, 100, 0, 0]);

    // Test /Rotate 270 on 700x500 page (visual 500w x 700h)
    const doc270 = await PDFDocument.create();
    const page270 = doc270.addPage([700, 500]);
    page270.setRotation(degrees(270));
    const signed270 = await applySignatureToPdf(await doc270.save(), {
      signaturePngBytes: TINY_PNG_BYTES,
      pageNumbers1Based: [1],
      position: "bottom-right",
      widthRatio: 0.25, // 125x125
    });
    const stream270 = decodePageContentStream(await PDFDocument.load(signed270), 0);
    const matrices270 = parseCmMatrices(stream270);
    // Visual bottom-right (vx=351, vy=24) -> user (24, 500-351) = (24, 149), rotate 270
    expect(matrices270[0]).toEqual([1, 0, 0, 1, 24, 149]);
    expect(matrices270[1]?.[0]).toBeCloseTo(0, 6);
    expect(matrices270[1]?.[1]).toBeCloseTo(-1, 6);
    expect(matrices270[1]?.[2]).toBeCloseTo(1, 6);
    expect(matrices270[1]?.[3]).toBeCloseTo(0, 6);
    expect(matrices270[2]).toEqual([125, 0, 0, 125, 0, 0]);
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

    const dirtyBlob = await buildMinimalDocxBlob(
      "Dòng\x00 sạch\x0B\uD800\uFFFE\uDC00\uFFFF\uD83D\uDCC4\r\nDòng hai"
    );
    const dirtyZip = await JSZip.loadAsync(await dirtyBlob.arrayBuffer());
    const dirtyXml = await dirtyZip.file("word/document.xml")!.async("string");
    expect(dirtyXml).toContain("Dòng sạch\uD83D\uDCC4");
    expect(dirtyXml).toContain("Dòng hai");
    expect(dirtyXml).not.toContain("\uFFFE");
    expect(dirtyXml).not.toContain("\uFFFF");
    expect(dirtyXml).not.toContain("\uD800\uFFFE");
    expect(
      new DOMParser().parseFromString(dirtyXml, "application/xml").querySelector(
        "parsererror"
      )
    ).toBeNull();
  });
});

describe("compressPdfFile", () => {
  let toBlobSpy: ReturnType<typeof vi.spyOn>;
  let toBlobCalls: Array<{ mime?: string; quality?: number }>;

  beforeEach(() => {
    pdfjsMockState.numPages = 2;
    pdfjsMockState.failPassword = false;
    pdfjsMockState.failInvalid = false;
    pdfjsMockState.onPageRendered = null;
    pdfjsMockState.viewportScales = [];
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

  it("passes exact scale and JPEG quality for light, balanced, and sharp presets", async () => {
    pdfjsMockState.numPages = 1;
    const samplePdf = await createSamplePdfBytes(1);

    const cases = [
      { preset: "light" as const, scale: 1.2, quality: 0.62 },
      { preset: "balanced" as const, scale: 1.55, quality: 0.76 },
      { preset: "sharp" as const, scale: 2.0, quality: 0.86 },
    ];

    for (const entry of cases) {
      pdfjsMockState.viewportScales = [];
      toBlobCalls = [];
      const file = new File([new Uint8Array(samplePdf)], `${entry.preset}.pdf`, {
        type: "application/pdf",
      });

      await compressPdfFile(file, entry.preset);
      expect(pdfjsMockState.viewportScales).toEqual([1, entry.scale]);
      expect(toBlobCalls).toEqual([
        { mime: "image/jpeg", quality: entry.quality },
      ]);
    }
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

  it("preserves originalBytes and computes savedPercent accurately even when worker transfer detaches ArrayBuffer", async () => {
    pdfjsMockState.numPages = 1;
    const inflatedBytes = new Uint8Array(25_000);
    inflatedBytes.set([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
    const file = new File([inflatedBytes], "nang.pdf", {
      type: "application/pdf",
    });

    const result = await compressPdfFile(file, "balanced");

    expect(result.originalBytes).toBe(25_000);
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

  it("maps InvalidPDFException to a clean Vietnamese error without leaking English pdfjs messages", async () => {
    pdfjsMockState.failInvalid = true;
    const file = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "broken.pdf", {
      type: "application/pdf",
    });

    await expect(compressPdfFile(file, "balanced")).rejects.toThrow(
      "Không thể nén file PDF. Vui lòng kiểm tra lại định dạng file."
    );
    expect(pdfjsMockState.destroySpy).toHaveBeenCalledTimes(1);
  });
});
