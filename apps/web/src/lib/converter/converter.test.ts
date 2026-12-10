import { describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import {
  imagesToPdfBytes,
  mergePdfBytes,
  parsePageRange,
  splitPdfBytes,
  zipImageBlobs,
} from "./client-pdf";
import {
  MAX_REMOTE_BYTES,
  convertRemoteFile,
  mapConverterErrorVi,
  prewarmConverter,
  validateRemoteFileSize,
} from "./remote-client";

// Valid 1x1 PNG (68 bytes)
const TINY_PNG_BYTES = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64"
  )
);

describe("client-side PDF helpers", () => {
  it("merges 2 real PDF buffers into a 3-page PDF", async () => {
    const docA = await PDFDocument.create();
    docA.addPage([300, 400]);

    const docB = await PDFDocument.create();
    docB.addPage([300, 400]);
    docB.addPage([300, 400]);

    const merged = await mergePdfBytes([await docA.save(), await docB.save()]);
    const loadedMerged = await PDFDocument.load(merged);
    expect(loadedMerged.getPageCount()).toBe(3);
  });

  it("parses sorted deduplicated 1-based page ranges and rejects invalid inputs", () => {
    expect(parsePageRange("1, 3-4, 2", 5)).toEqual([1, 2, 3, 4]);
    expect(parsePageRange("2-4, 3", 5)).toEqual([2, 3, 4]);

    expect(() => parsePageRange("0", 5)).toThrow();
    expect(() => parsePageRange("6", 5)).toThrow();
    expect(() => parsePageRange("abc", 5)).toThrow();
    expect(() => parsePageRange("4-2", 5)).toThrow();
    expect(() => parsePageRange("", 5)).toThrow();
  });

  it("splits selected 1-based pages cleanly into a new PDF", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]);
    doc.addPage([300, 300]);
    doc.addPage([400, 400]);
    const buf = await doc.save();

    const split = await splitPdfBytes(buf, [2, 3]);
    const loadedSplit = await PDFDocument.load(split);
    expect(loadedSplit.getPageCount()).toBe(2);
    expect(loadedSplit.getPage(0).getSize()).toEqual({ width: 300, height: 300 });
    expect(loadedSplit.getPage(1).getSize()).toEqual({ width: 400, height: 400 });
  });

  it("embeds a valid 1x1 PNG buffer into a 1-page PDF", async () => {
    const pdfBytes = await imagesToPdfBytes([
      { bytes: TINY_PNG_BYTES, mime: "image/png" },
    ]);
    const loaded = await PDFDocument.load(pdfBytes);
    expect(loaded.getPageCount()).toBe(1);
  });

  it("packages multiple image blobs into a valid ZIP archive", async () => {
    const zipBlob = await zipImageBlobs([
      {
        filename: "page-1.png",
        blob: new Blob([TINY_PNG_BYTES], { type: "image/png" }),
      },
      {
        filename: "page-2.png",
        blob: new Blob([TINY_PNG_BYTES], { type: "image/png" }),
      },
    ]);

    const loadedZip = await JSZip.loadAsync(await zipBlob.arrayBuffer());
    expect(Object.keys(loadedZip.files).sort()).toEqual([
      "page-1.png",
      "page-2.png",
    ]);
  });
});

describe("remote converter client helpers", () => {
  it("validates remote file size strictly against 15 MB ceiling and empty files", () => {
    expect(MAX_REMOTE_BYTES).toBe(15 * 1024 * 1024);
    expect(validateRemoteFileSize(MAX_REMOTE_BYTES + 1)).toMatch(/15 MB/i);
    expect(validateRemoteFileSize(MAX_REMOTE_BYTES)).toBeNull();
    expect(validateRemoteFileSize(0)).toBeTruthy();
  });

  it("maps remote error codes to natural Vietnamese guidance", () => {
    expect(mapConverterErrorVi("SCANNED_PDF_UNSUPPORTED")).toMatch(
      /scan|bôi đen/i
    );
    expect(mapConverterErrorVi("ENCRYPTED_PDF_UNSUPPORTED")).toMatch(
      /mật khẩu|mã hóa/i
    );
    expect(mapConverterErrorVi("FILE_TOO_LARGE")).toMatch(/15 MB/i);
    expect(mapConverterErrorVi("UNAUTHORIZED")).toMatch(/đăng nhập|phiên/i);
    expect(mapConverterErrorVi("INVALID_FILE")).toMatch(/không hợp lệ|định dạng/i);
    expect(mapConverterErrorVi("CONVERSION_FAILED")).toMatch(
      /Không thể chuyển đổi/i
    );
    expect(mapConverterErrorVi("CONVERSION_TIMEOUT")).toMatch(
      /thời gian xử lý|tách nhỏ/i
    );
    expect(mapConverterErrorVi("CONVERTER_BUSY")).toMatch(
      /đang xử lý một tài liệu khác/i
    );
  });

  it("aborts with CONVERSION_TIMEOUT when remote fetch exceeds timeoutMs and CONVERSION_CANCELLED on user abort", async () => {
    const getIdTokenMock = vi.fn().mockResolvedValue("firebase-id-token-123");
    const makeHangingFetch = () =>
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              token: "converter-jwt-abc",
              expiresIn: 120,
              converterBaseUrl: "https://converter.example.com",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
        )
        .mockImplementationOnce((_url: string, init?: RequestInit) => {
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(new DOMException("Aborted", "AbortError"));
            });
          });
        });

    const inputFile = new File(["%PDF-1.4\n"], "slow.pdf", {
      type: "application/pdf",
    });

    await expect(
      convertRemoteFile(
        "pdf-to-docx",
        inputFile,
        getIdTokenMock,
        makeHangingFetch() as unknown as typeof fetch,
        { timeoutMs: 25 }
      )
    ).rejects.toMatchObject({ code: "CONVERSION_TIMEOUT" });

    const userController = new AbortController();
    const cancelPromise = convertRemoteFile(
      "pdf-to-docx",
      inputFile,
      getIdTokenMock,
      makeHangingFetch() as unknown as typeof fetch,
      { signal: userController.signal, timeoutMs: 5000 }
    );
    setTimeout(() => userController.abort(), 15);
    await expect(cancelPromise).rejects.toMatchObject({
      code: "CONVERSION_CANCELLED",
    });
  });

  it("aborts BEFORE calling fetch when file.size > MAX_REMOTE_BYTES", async () => {
    const fetchMock = vi.fn();
    const getIdTokenMock = vi.fn().mockResolvedValue("firebase-id-token");

    const oversizedFile = new File(["tiny"], "oversized.pdf", {
      type: "application/pdf",
    });
    Object.defineProperty(oversizedFile, "size", {
      value: MAX_REMOTE_BYTES + 1,
    });

    await expect(
      convertRemoteFile(
        "pdf-to-docx",
        oversizedFile,
        getIdTokenMock,
        fetchMock as unknown as typeof fetch
      )
    ).rejects.toThrow(/15 MB/i);

    expect(getIdTokenMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("exchanges Firebase ID token, uploads to converterBaseUrl with JWT, and parses RFC 5987 filename", async () => {
    const getIdTokenMock = vi.fn().mockResolvedValue("firebase-id-token-123");
    const docxPayload = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            token: "converter-jwt-abc",
            expiresIn: 120,
            converterBaseUrl: "https://converter.example.com/",
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }
        )
      )
      .mockResolvedValueOnce(
        new Response(docxPayload, {
          status: 200,
          headers: {
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "Content-Disposition":
              "attachment; filename=\"Bao-cao.docx\"; filename*=UTF-8''B%C3%A1o%20c%C3%A1o.docx",
          },
        })
      );

    const inputFile = new File(["%PDF-1.4\n"], "Báo cáo.pdf", {
      type: "application/pdf",
    });

    const result = await convertRemoteFile(
      "pdf-to-docx",
      inputFile,
      getIdTokenMock,
      fetchMock as unknown as typeof fetch
    );

    expect(getIdTokenMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const [tokenUrl, tokenInit] = fetchMock.mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(tokenUrl).toBe("/api/converter/token");
    expect(tokenInit.method).toBe("POST");
    expect(new Headers(tokenInit.headers).get("Authorization")).toBe(
      "Bearer firebase-id-token-123"
    );

    const [convertUrl, convertInit] = fetchMock.mock.calls[1] as [
      string,
      RequestInit,
    ];
    expect(convertUrl).toBe("https://converter.example.com/convert/pdf-to-docx");
    expect(convertInit.method).toBe("POST");
    expect(new Headers(convertInit.headers).get("Authorization")).toBe(
      "Bearer converter-jwt-abc"
    );
    expect(convertInit.body).toBeInstanceOf(FormData);

    expect(result.filename).toBe("Báo cáo.docx");
    expect(result.blob.size).toBe(docxPayload.byteLength);
  });

  it("surfaces mapped Vietnamese guidance when converter returns 422 SCANNED_PDF_UNSUPPORTED", async () => {
    const getIdTokenMock = vi.fn().mockResolvedValue("firebase-id-token-123");

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            token: "converter-jwt-abc",
            expiresIn: 120,
            converterBaseUrl: "https://converter.example.com",
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            detail: {
              code: "SCANNED_PDF_UNSUPPORTED",
              message: "Scanned PDF is not supported.",
            },
          }),
          {
            status: 422,
            headers: { "Content-Type": "application/json" },
          }
        )
      );

    const inputFile = new File(["%PDF-1.4\n"], "scan.pdf", {
      type: "application/pdf",
    });

    await expect(
      convertRemoteFile(
        "pdf-to-docx",
        inputFile,
        getIdTokenMock,
        fetchMock as unknown as typeof fetch
      )
    ).rejects.toThrow(/scan|bôi đen/i);
  });

  it("prewarmConverter sends non-blocking GET /health and never throws", async () => {
    const okFetch = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
    await expect(
      prewarmConverter(
        "https://converter.example.com/",
        okFetch as unknown as typeof fetch
      )
    ).resolves.toBe(true);
    expect(okFetch).toHaveBeenCalledWith(
      "https://converter.example.com/health",
      expect.objectContaining({ method: "GET" })
    );

    const failingFetch = vi.fn().mockRejectedValue(new Error("Network down"));
    await expect(
      prewarmConverter(
        "https://converter.example.com",
        failingFetch as unknown as typeof fetch
      )
    ).resolves.toBe(false);

    await expect(prewarmConverter("")).resolves.toBe(false);
  });
});
