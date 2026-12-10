import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { ConverterView } from "./converter-view";
import { MAX_REMOTE_BYTES } from "@/lib/converter/remote-client";
import * as pdfTools from "@/lib/converter/pdf-tools";
import * as ocrClient from "@/lib/converter/ocr-client";
import * as notesSync from "@/lib/notes/sync";

const authMockState = vi.hoisted(() => ({
  isDemoMode: false,
  getIdToken: vi.fn<() => Promise<string>>(),
}));

vi.mock("@/lib/notes/sync", () => ({
  saveNoteWithCalendarBatch: vi.fn(async () => ({
    toUpsert: [],
    toDeleteIds: [],
  })),
}));

vi.mock("@/lib/converter/pdf-tools", async () => {
  const actual = await vi.importActual<typeof import("@/lib/converter/pdf-tools")>(
    "@/lib/converter/pdf-tools"
  );
  return {
    ...actual,
    compressPdfFile: vi.fn(actual.compressPdfFile),
    applyTextWatermarkToPdf: vi.fn(actual.applyTextWatermarkToPdf),
    applySignatureToPdf: vi.fn(actual.applySignatureToPdf),
    buildMinimalDocxBlob: vi.fn(actual.buildMinimalDocxBlob),
  };
});

vi.mock("@/lib/converter/ocr-client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/converter/ocr-client")>(
    "@/lib/converter/ocr-client"
  );
  return {
    ...actual,
    prepareImagesForOcr: vi.fn(actual.prepareImagesForOcr),
    preparePdfPagesForOcr: vi.fn(actual.preparePdfPagesForOcr),
    runBatchedOcr: vi.fn(actual.runBatchedOcr),
  };
});

vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({
    status: "ready",
    user: {
      uid: authMockState.isDemoMode ? "demo-user" : "user-1",
      email: authMockState.isDemoMode ? "demo@nook.local" : "minh@gmail.com",
      displayName: "Minh",
      photoURL: null,
    },
    profile: null,
    isOwner: false,
    errorMessage: null,
    getIdToken: authMockState.getIdToken,
    signInWithGoogle: vi.fn(),
    signOutUser: vi.fn(),
    enterDemoPreview: vi.fn(),
    isDemoMode: authMockState.isDemoMode,
  }),
}));

describe("ConverterView", () => {
  const originalBaseUrl = process.env.NEXT_PUBLIC_CONVERTER_BASE_URL;
  const originalFetch = globalThis.fetch;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    authMockState.isDemoMode = false;
    authMockState.getIdToken.mockReset();
    authMockState.getIdToken.mockResolvedValue("firebase-token-1");
    process.env.NEXT_PUBLIC_CONVERTER_BASE_URL = "https://conv.example.com";

    vi.mocked(notesSync.saveNoteWithCalendarBatch).mockClear();
    vi.mocked(pdfTools.compressPdfFile).mockReset();
    vi.mocked(pdfTools.applyTextWatermarkToPdf).mockReset();
    vi.mocked(pdfTools.applySignatureToPdf).mockReset();
    vi.mocked(pdfTools.buildMinimalDocxBlob).mockReset();
    vi.mocked(ocrClient.prepareImagesForOcr).mockReset();
    vi.mocked(ocrClient.preparePdfPagesForOcr).mockReset();
    vi.mocked(ocrClient.runBatchedOcr).mockReset();

    URL.createObjectURL = vi.fn(() => "blob:mock-url");
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    if (originalBaseUrl === undefined) {
      delete process.env.NEXT_PUBLIC_CONVERTER_BASE_URL;
    } else {
      process.env.NEXT_PUBLIC_CONVERTER_BASE_URL = originalBaseUrl;
    }
  });

  it("fires a non-blocking GET /health pre-warm ping on mount", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<ConverterView />);

    await act(async () => {
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://conv.example.com/health",
      expect.objectContaining({ method: "GET" })
    );
  });

  it("rejects files over 15 MB client-side before calling /api/converter/token", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { container } = render(<ConverterView />);
    await act(async () => {
      await Promise.resolve();
    });
    fetchMock.mockClear();

    const fileInput = container.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;
    const oversized = new File(["%PDF-1.4\n"], "big.pdf", {
      type: "application/pdf",
    });
    Object.defineProperty(oversized, "size", { value: MAX_REMOTE_BYTES + 1 });

    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [oversized] } });
    });

    expect(screen.getByRole("alert").textContent).toMatch(/15 MB/i);
    expect(authMockState.getIdToken).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows cold-start notice after 5 seconds during a slow remote conversion and cleans up Blob URL", async () => {
    vi.useFakeTimers();

    let resolveConvert!: (res: Response) => void;
    const pendingConvert = new Promise<Response>((resolve) => {
      resolveConvert = resolve;
    });

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        return Promise.resolve(
          new Response(JSON.stringify({ status: "ok" }), { status: 200 })
        );
      }
      if (url === "/api/converter/token") {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              token: "jwt-123",
              expiresIn: 120,
              converterBaseUrl: "https://conv.example.com",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
        );
      }
      return pendingConvert;
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { container } = render(<ConverterView />);

    const fileInput = container.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;
    const validPdf = new File(["%PDF-1.4\nhello"], "tai-lieu.pdf", {
      type: "application/pdf",
    });

    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [validPdf] } });
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Chuyển sang Word/i }));
      await Promise.resolve();
    });

    expect(
      screen.queryByText(/khởi động bộ chuyển đổi/i)
    ).toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(5050);
    });

    expect(
      screen.getByText(/Hệ thống đang khởi động bộ chuyển đổi/i)
    ).toBeTruthy();

    await act(async () => {
      resolveConvert(
        new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), {
          status: 200,
          headers: {
            "Content-Disposition": 'attachment; filename="tai-lieu.docx"',
          },
        })
      );
      await pendingConvert;
    });

    expect(
      screen.queryByText(/Hệ thống đang khởi động bộ chuyển đổi/i)
    ).toBeNull();
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);

    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:mock-url");
  });

  it("displays mapped Vietnamese error when remote converter returns 422 SCANNED_PDF_UNSUPPORTED", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        return Promise.resolve(
          new Response(JSON.stringify({ status: "ok" }), { status: 200 })
        );
      }
      if (url === "/api/converter/token") {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              token: "jwt-123",
              expiresIn: 120,
              converterBaseUrl: "https://conv.example.com",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            detail: {
              code: "SCANNED_PDF_UNSUPPORTED",
              message: "Scanned PDF unsupported",
            },
          }),
          { status: 422, headers: { "Content-Type": "application/json" } }
        )
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { container } = render(<ConverterView />);
    const fileInput = container.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;
    const validPdf = new File(["%PDF-1.4\nhello"], "scan.pdf", {
      type: "application/pdf",
    });

    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [validPdf] } });
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Chuyển sang Word/i }));
    });

    expect(screen.getByRole("alert").textContent).toMatch(/scan|bôi đen/i);
  });

  it("shows clear sign-in guidance in demo mode without calling token API", async () => {
    authMockState.isDemoMode = true;
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<ConverterView />);

    expect(
      screen.getByText(/đăng nhập bằng tài khoản Google được cấp quyền/i)
    ).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1); // Only GET /health pre-warm
  });

  it("switches across all 4 tabs and renders client-side tools cleanly", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<ConverterView />);

    fireEvent.click(screen.getByRole("tab", { name: /Word → PDF/i }));
    expect(screen.getByRole("button", { name: /Chuyển sang PDF/i })).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Ảnh ↔ PDF/i }));
    expect(screen.getByRole("button", { name: /Ảnh → PDF/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /PDF → Ảnh/i })).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Gộp \/ Tách PDF/i }));
    expect(screen.getByRole("button", { name: /Gộp PDF/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Tách PDF/i })).toBeTruthy();
  });

  it("ignores stale slower file.arrayBuffer() resolutions in handleSelectSplitPdf and preserves drag state over child dragLeave", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const doc1 = await PDFDocument.create();
    doc1.addPage();
    const bytes1 = await doc1.save();

    const doc2 = await PDFDocument.create();
    doc2.addPage();
    doc2.addPage();
    const bytes2 = await doc2.save();

    let resolveSlowBuffer!: (buf: ArrayBuffer) => void;
    const slowFile = new File(["slow"], "slow-first.pdf", {
      type: "application/pdf",
    });
    Object.defineProperty(slowFile, "arrayBuffer", {
      value: () =>
        new Promise<ArrayBuffer>((resolve) => {
          resolveSlowBuffer = resolve;
        }),
    });

    const fastFile = new File(["fast"], "fast-second.pdf", {
      type: "application/pdf",
    });
    Object.defineProperty(fastFile, "arrayBuffer", {
      value: async () => bytes2.slice().buffer,
    });

    const { container } = render(<ConverterView />);

    fireEvent.click(screen.getByRole("tab", { name: /Gộp \/ Tách PDF/i }));
    fireEvent.click(screen.getByRole("button", { name: /Tách PDF/i }));

    // Verify DropzoneField.onDragLeave ignores leaving to a child element
    const dropzoneText = screen.getByText(/Kéo thả file PDF muốn tách trang/i);
    const dropzone = dropzoneText.parentElement as HTMLElement;
    fireEvent.dragOver(dropzone);
    expect(dropzone.className).toContain("bg-[var(--surface-muted)]");
    fireEvent.dragLeave(dropzone, { relatedTarget: dropzoneText });
    expect(dropzone.className).toContain("bg-[var(--surface-muted)]");

    const fileInput = container.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;

    // Select slow first PDF, then fast second PDF before slow arrayBuffer resolves
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [slowFile] } });
    });
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [fastFile] } });
    });

    expect(screen.getByText("fast-second.pdf")).toBeTruthy();

    // Now resolve the stale first file.arrayBuffer() -> must NOT overwrite fast-second.pdf
    await act(async () => {
      resolveSlowBuffer(bytes1.slice().buffer);
      await Promise.resolve();
    });

    expect(screen.getByText("fast-second.pdf")).toBeTruthy();
    expect(screen.queryByText("slow-first.pdf")).toBeNull();
  });

  it("allows cancelling an in-flight remote conversion cleanly without displaying an error", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        return Promise.resolve(
          new Response(JSON.stringify({ status: "ok" }), { status: 200 })
        );
      }
      if (url === "/api/converter/token") {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              token: "jwt-123",
              expiresIn: 120,
              converterBaseUrl: "https://conv.example.com",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
        );
      }
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
      });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { container } = render(<ConverterView />);
    const fileInput = container.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;
    const validPdf = new File(["%PDF-1.4\nhello"], "long.pdf", {
      type: "application/pdf",
    });

    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [validPdf] } });
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Chuyển sang Word/i }));
      await Promise.resolve();
    });

    const cancelBtn = screen.getByRole("button", { name: /Hủy/i });
    await act(async () => {
      fireEvent.click(cancelBtn);
      await Promise.resolve();
    });

    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.getByRole("button", { name: /Chuyển sang Word/i })
    ).toBeTruthy();
  });

  it("renders all 7 converter tabs cleanly", () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<ConverterView />);

    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent?.trim())).toEqual([
      "PDF → Word",
      "Word → PDF",
      "Ảnh ↔ PDF",
      "Gộp / Tách PDF",
      "Nén & Đóng dấu",
      "Trích chữ (OCR)",
      "Trợ lý tài liệu",
    ]);
  });

  it("supports Nén PDF in Tab 5 with presets, progress, Before→After savings, download, and alreadyOptimal notice", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    let resolveCompress!: (val: pdfTools.PdfCompressResult) => void;
    vi.mocked(pdfTools.compressPdfFile).mockImplementation(
      (_file, _preset, onProgress) => {
        onProgress?.(2, 5);
        return new Promise<pdfTools.PdfCompressResult>((resolve) => {
          resolveCompress = resolve;
        });
      }
    );

    const { container } = render(<ConverterView />);
    fireEvent.click(screen.getByRole("tab", { name: /Nén & Đóng dấu/i }));

    const pdfInput = container.querySelector(
      'input[type="file"][accept*="pdf"]'
    ) as HTMLInputElement;
    const samplePdf = new File(["%PDF-1.4\nhello"], "bao-cao.pdf", {
      type: "application/pdf",
    });

    await act(async () => {
      fireEvent.change(pdfInput, { target: { files: [samplePdf] } });
    });

    fireEvent.click(screen.getByRole("button", { name: /Nhẹ nhất/i }));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Nén file PDF/i }));
      await Promise.resolve();
    });

    expect(screen.getByText(/Đang nén trang 2 \/ 5/i)).toBeTruthy();

    await act(async () => {
      resolveCompress({
        bytes: new Uint8Array([1, 2, 3]),
        originalBytes: 4_886_364,
        compressedBytes: 1_342_177,
        pageCount: 5,
        savedPercent: 73,
        alreadyOptimal: false,
      });
      await Promise.resolve();
    });

    expect(pdfTools.compressPdfFile).toHaveBeenCalledWith(
      samplePdf,
      "light",
      expect.any(Function),
      expect.any(AbortSignal)
    );
    expect(screen.getByText(/4\.66 MB → 1\.28 MB/i)).toBeTruthy();
    expect(screen.getByText(/Giảm 73%/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Tải PDF đã nén/i }));
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);

    // Now simulate alreadyOptimal === true
    vi.mocked(pdfTools.compressPdfFile).mockResolvedValueOnce({
      bytes: new Uint8Array([1, 2, 3, 4]),
      originalBytes: 1000,
      compressedBytes: 1500,
      pageCount: 1,
      savedPercent: 0,
      alreadyOptimal: true,
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Nén file PDF/i }));
    });

    expect(
      screen.getByText(/File gốc đã tối ưu, không cần nén thêm/i)
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Tải PDF đã nén/i })).toBeNull();
  });

  it("supports Watermark chữ and Chữ ký PDF flows in Tab 5", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const doc = await PDFDocument.create();
    doc.addPage([400, 600]);
    doc.addPage([400, 600]);
    const pdfBytes = await doc.save();

    vi.mocked(pdfTools.applyTextWatermarkToPdf).mockResolvedValue(pdfBytes);
    vi.mocked(pdfTools.applySignatureToPdf).mockResolvedValue(pdfBytes);

    const { container } = render(<ConverterView />);
    fireEvent.click(screen.getByRole("tab", { name: /Nén & Đóng dấu/i }));
    fireEvent.click(
      screen.getByRole("button", { name: /Ký tên & Watermark/i })
    );

    const pdfInput = container.querySelector(
      'input[type="file"][accept*="pdf"]'
    ) as HTMLInputElement;
    const pdfFile = new File([new Uint8Array(pdfBytes)], "hop-dong.pdf", {
      type: "application/pdf",
    });

    await act(async () => {
      fireEvent.change(pdfInput, { target: { files: [pdfFile] } });
    });

    expect(screen.getByText("hop-dong.pdf")).toBeTruthy();

    // Watermark chữ
    const wmInput = screen.getByLabelText(/Nội dung watermark/i) as HTMLInputElement;
    expect(wmInput.value).toBe("BẢN NHÁP");
    fireEvent.change(wmInput, { target: { value: "TÀI LIỆU MẬT" } });
    fireEvent.click(screen.getByRole("button", { name: "40%" }));
    fireEvent.click(screen.getByRole("button", { name: "0°" }));
    fireEvent.click(screen.getByRole("button", { name: /Lặp lưới/i }));
    fireEvent.click(screen.getByRole("button", { name: /Trang chỉ định/i }));
    fireEvent.change(screen.getByLabelText(/Các trang cần đóng dấu/i), {
      target: { value: "2" },
    });

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Đóng dấu & tải PDF/i })
      );
    });

    expect(pdfTools.applyTextWatermarkToPdf).toHaveBeenCalledWith(
      expect.any(Uint8Array),
      {
        text: "TÀI LIỆU MẬT",
        opacity: 0.4,
        angleDeg: 0,
        layout: "tiled",
        pageNumbers1Based: [2],
      }
    );
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);

    // Chữ ký
    fireEvent.click(screen.getByRole("button", { name: /^Chữ ký$/i }));

    const validPngBytes = Uint8Array.from(
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64"
      )
    );
    const sigPngInput = container.querySelector(
      'input[type="file"][accept="image/png,.png"]'
    ) as HTMLInputElement;
    const sigFile = new File([validPngBytes], "chu-ky.png", {
      type: "image/png",
    });

    await act(async () => {
      fireEvent.change(sigPngInput, { target: { files: [sigFile] } });
    });

    fireEvent.click(screen.getByRole("button", { name: /Góc trái dưới/i }));
    fireEvent.click(screen.getByRole("button", { name: /Lớn 34%/i }));

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Xuất PDF đã ký/i })
      );
    });

    expect(pdfTools.applySignatureToPdf).toHaveBeenCalledWith(
      expect.any(Uint8Array),
      {
        signaturePngBytes: validPngBytes,
        pageNumbers1Based: [2],
        position: "bottom-left",
        widthRatio: 0.34,
      }
    );
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(2);
  });

  it("supports Tab 6 OCR demo guard, >10 page PDF range, progress/cancel, partial warning, and all 4 output actions", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });

    // 1. Demo mode guard
    authMockState.isDemoMode = true;
    const { rerender, container } = render(<ConverterView />);
    fireEvent.click(screen.getByRole("tab", { name: /Trích chữ \(OCR\)/i }));
    expect(
      screen.getByText(/Chế độ xem thử chưa hỗ trợ trích xuất chữ/i)
    ).toBeTruthy();

    // 2. Signed-in mode with 12-page PDF -> defaults page range to 1-10
    authMockState.isDemoMode = false;
    rerender(<ConverterView />);

    const bigDoc = await PDFDocument.create();
    for (let i = 0; i < 12; i += 1) bigDoc.addPage([300, 400]);
    const bigPdfBytes = await bigDoc.save();
    const bigPdfFile = new File([new Uint8Array(bigPdfBytes)], "tai-lieu-scan.pdf", {
      type: "application/pdf",
    });

    const ocrInput = container.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;
    await act(async () => {
      fireEvent.change(ocrInput, { target: { files: [bigPdfFile] } });
    });

    const rangeInput = screen.getByLabelText(
      /Khoảng trang cần trích xuất/i
    ) as HTMLInputElement;
    expect(rangeInput.value).toBe("1-10");
    fireEvent.change(rangeInput, { target: { value: "2-3" } });

    vi.mocked(ocrClient.preparePdfPagesForOcr).mockResolvedValue([
      { mimeType: "image/jpeg", dataBase64: "A".repeat(32), pageLabel: "Trang 2" },
      { mimeType: "image/jpeg", dataBase64: "B".repeat(32), pageLabel: "Trang 3" },
    ]);

    let resolveOcr!: (val: ocrClient.OcrRunResult) => void;
    vi.mocked(ocrClient.runBatchedOcr).mockImplementation(
      (_pages, _getToken, opts) => {
        opts?.onProgress?.(1, 2);
        return new Promise<ocrClient.OcrRunResult>((resolve) => {
          resolveOcr = resolve;
        });
      }
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Trích xuất chữ/i }));
      await Promise.resolve();
    });

    expect(ocrClient.preparePdfPagesForOcr).toHaveBeenCalledWith(
      bigPdfFile,
      [2, 3],
      expect.any(AbortSignal)
    );
    expect(screen.getByText(/Đang trích xuất trang 1 \/ 2/i)).toBeTruthy();

    // Verify Hủy button aborts signal passed to runBatchedOcr
    const passedSignal = vi.mocked(ocrClient.runBatchedOcr).mock.calls[0]?.[2]
      ?.signal;
    expect(passedSignal?.aborted).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /Hủy/i }));
    expect(passedSignal?.aborted).toBe(true);

    // Resolve partial warning with completed text preserved
    await act(async () => {
      resolveOcr({
        text: "Hợp đồng thuê văn phòng\n14h ngày 15/12/2026 Ký hợp đồng",
        completedPages: 1,
        totalPages: 2,
        partialError: "Hết lượt tạm thời",
        cancelled: false,
      });
      await Promise.resolve();
    });

    expect(screen.getByText(/Hết lượt tạm thời/i)).toBeTruthy();
    const textarea = screen.getByLabelText(
      /Kết quả trích xuất chữ/i
    ) as HTMLTextAreaElement;
    expect(textarea.value).toContain("Hợp đồng thuê văn phòng");

    // 4 Output Actions: Sao chép, Lưu thành Ghi chú mới, Tải .txt, Tải .docx
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Sao chép/i }));
    });
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(textarea.value);
    expect(screen.getByText(/Đã sao chép/i)).toBeTruthy();

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Lưu thành Ghi chú mới/i })
      );
    });
    expect(notesSync.saveNoteWithCalendarBatch).toHaveBeenCalledWith(
      "user-1",
      expect.objectContaining({
        title: "Hợp đồng thuê văn phòng",
        content: textarea.value,
      }),
      [],
      expect.any(Date)
    );

    fireEvent.click(screen.getByRole("button", { name: /Tải \.txt/i }));
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);

    vi.mocked(pdfTools.buildMinimalDocxBlob).mockResolvedValueOnce(
      new Blob([new Uint8Array([0x50, 0x4b])], {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      })
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Tải \.docx/i }));
    });
    expect(pdfTools.buildMinimalDocxBlob).toHaveBeenCalledWith(
      textarea.value,
      "Hợp đồng thuê văn phòng"
    );
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(2);
  });

  it("supports cancelling Nén PDF mid-run cleanly and extracting multiple images in Tab 6 OCR", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    vi.mocked(pdfTools.compressPdfFile).mockImplementation(
      (_file, _preset, _onProgress, signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        })
    );

    const { container } = render(<ConverterView />);
    fireEvent.click(screen.getByRole("tab", { name: /Nén & Đóng dấu/i }));

    const pdfInput = container.querySelector(
      'input[type="file"][accept*="pdf"]'
    ) as HTMLInputElement;
    const pdfFile = new File(["%PDF-1.4"], "slow.pdf", {
      type: "application/pdf",
    });
    await act(async () => {
      fireEvent.change(pdfInput, { target: { files: [pdfFile] } });
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Nén file PDF/i }));
      await Promise.resolve();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Hủy/i }));
      await Promise.resolve();
    });
    expect(screen.queryByRole("alert")).toBeNull();

    // Switch to Tab 6 and select 2 images
    fireEvent.click(screen.getByRole("tab", { name: /Trích chữ \(OCR\)/i }));
    const img1 = new File(["img1"], "trang-1.png", { type: "image/png" });
    const img2 = new File(["img2"], "trang-2.webp", { type: "image/webp" });
    const ocrInput = container.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;

    await act(async () => {
      fireEvent.change(ocrInput, { target: { files: [img1, img2] } });
    });

    expect(screen.getByText(/2 \/ 10 ảnh đã chọn/i)).toBeTruthy();

    vi.mocked(ocrClient.prepareImagesForOcr).mockResolvedValueOnce([
      { mimeType: "image/jpeg", dataBase64: "A".repeat(32), pageLabel: "trang-1.png" },
      { mimeType: "image/jpeg", dataBase64: "B".repeat(32), pageLabel: "trang-2.webp" },
    ]);
    vi.mocked(ocrClient.runBatchedOcr).mockResolvedValueOnce({
      text: "Ảnh 1\n\nẢnh 2",
      completedPages: 2,
      totalPages: 2,
      partialError: null,
      cancelled: false,
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Trích xuất chữ/i }));
    });

    expect(ocrClient.prepareImagesForOcr).toHaveBeenCalledWith(
      [img1, img2],
      expect.any(AbortSignal)
    );
    const textarea = screen.getByLabelText(
      /Kết quả trích xuất chữ/i
    ) as HTMLTextAreaElement;
    expect(textarea.value).toBe("Ảnh 1\n\nẢnh 2");
    expect(screen.getByText(/2\/2 trang · 4 từ/i)).toBeTruthy();
  });

  it("shows error banner without rendering empty 'Nội dung đã trích xuất' card when OCR batch 1 fails with 0 pages", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { container } = render(<ConverterView />);
    fireEvent.click(screen.getByRole("tab", { name: /Trích chữ \(OCR\)/i }));

    const img1 = new File(["img1"], "trang-1.png", { type: "image/png" });
    const ocrInput = container.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;

    await act(async () => {
      fireEvent.change(ocrInput, { target: { files: [img1] } });
    });

    vi.mocked(ocrClient.prepareImagesForOcr).mockResolvedValueOnce([
      { mimeType: "image/jpeg", dataBase64: "A".repeat(32), pageLabel: "trang-1.png" },
    ]);
    vi.mocked(ocrClient.runBatchedOcr).mockResolvedValueOnce({
      text: "",
      completedPages: 0,
      totalPages: 1,
      partialError: "Hệ thống trích xuất chữ đang chạm giới hạn tần suất.",
      cancelled: false,
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Trích xuất chữ/i }));
    });

    expect(screen.getByRole("alert").textContent).toContain(
      "Hệ thống trích xuất chữ đang chạm giới hạn tần suất."
    );
    expect(screen.queryByText(/Nội dung đã trích xuất/i)).toBeNull();
    expect(screen.queryByLabelText(/Kết quả trích xuất chữ/i)).toBeNull();

    // Selecting > 10 OCR images caps cleanly at 10 and displays Vietnamese limit error
    const twelveImages = Array.from({ length: 12 }, (_, idx) =>
      new File([`img-${idx}`], `extra-${idx + 1}.png`, { type: "image/png" })
    );
    await act(async () => {
      fireEvent.change(ocrInput, { target: { files: twelveImages } });
    });
    expect(screen.getByText(/10 \/ 10 ảnh đã chọn/i)).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toMatch(/tối đa 10 ảnh/i);

    // If a run succeeds first, then a later batch-1 failure preserves the prior extracted text
    vi.mocked(ocrClient.prepareImagesForOcr).mockResolvedValue([
      { mimeType: "image/jpeg", dataBase64: "A".repeat(32), pageLabel: "extra-1.png" },
    ]);
    vi.mocked(ocrClient.runBatchedOcr).mockResolvedValueOnce({
      text: "Văn bản đã trích trước đó",
      completedPages: 1,
      totalPages: 1,
      partialError: null,
      cancelled: false,
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Trích xuất chữ/i }));
    });
    expect(
      (screen.getByLabelText(/Kết quả trích xuất chữ/i) as HTMLTextAreaElement)
        .value
    ).toBe("Văn bản đã trích trước đó");

    vi.mocked(ocrClient.runBatchedOcr).mockResolvedValueOnce({
      text: "",
      completedPages: 0,
      totalPages: 1,
      partialError: "Dịch vụ trích xuất văn bản đang tạm quá tải.",
      cancelled: false,
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Trích xuất chữ/i }));
    });
    expect(
      (screen.getByLabelText(/Kết quả trích xuất chữ/i) as HTMLTextAreaElement)
        .value
    ).toBe("Văn bản đã trích trước đó");
    expect(screen.getByRole("alert").textContent).toContain(
      "Dịch vụ trích xuất văn bản đang tạm quá tải."
    );
  });

  it("renders a single-row horizontally scrollable 7-tab rail on mobile with shrink-0 tabs and full-width mobile CTAs", () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<ConverterView />);

    const tablist = screen.getByRole("tablist", {
      name: "Công cụ chuyển đổi file",
    });
    expect(tablist.className).toContain("overflow-x-auto");
    expect(tablist.className).toContain("no-scrollbar");
    expect(tablist.className).toContain("sm:grid");
    expect(tablist.className).not.toContain("grid-cols-2");

    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(7);
    for (const tab of tabs) {
      expect(tab.className).toContain("shrink-0");
      expect(tab.className).toContain("whitespace-nowrap");
    }

    const expectedCtas: Array<{ tab: RegExp; cta: RegExp }> = [
      { tab: /PDF → Word/i, cta: /Chuyển sang Word/i },
      { tab: /Word → PDF/i, cta: /Chuyển sang PDF/i },
      { tab: /Ảnh ↔ PDF/i, cta: /Tạo file PDF/i },
      { tab: /Gộp \/ Tách PDF/i, cta: /Gộp thành 1 PDF/i },
      { tab: /Nén & Đóng dấu/i, cta: /Nén file PDF/i },
      { tab: /Trích chữ \(OCR\)/i, cta: /Trích xuất chữ/i },
      { tab: /Trợ lý tài liệu/i, cta: /^Tóm tắt tài liệu$/i },
    ];

    for (const entry of expectedCtas) {
      const tabBtn = screen.getByRole("tab", { name: entry.tab });
      fireEvent.click(tabBtn);
      expect(tabBtn.getAttribute("aria-selected")).toBe("true");
      const ctaBtn = screen.getByRole("button", { name: entry.cta });
      expect(ctaBtn.className).toContain("w-full");
      expect(ctaBtn.className).toContain("sm:w-auto");
    }
  });

  it("hands off extracted Tab 6 OCR text into Tab 7 Trợ lý tài liệu when clicking Đưa sang Tóm tắt", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { container } = render(<ConverterView />);
    fireEvent.click(screen.getByRole("tab", { name: /Trích chữ \(OCR\)/i }));

    const img = new File(["img"], "bai-giang.png", { type: "image/png" });
    const ocrInput = container.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;

    await act(async () => {
      fireEvent.change(ocrInput, { target: { files: [img] } });
    });

    vi.mocked(ocrClient.prepareImagesForOcr).mockResolvedValueOnce([
      { mimeType: "image/jpeg", dataBase64: "A".repeat(32), pageLabel: "bai-giang.png" },
    ]);
    vi.mocked(ocrClient.runBatchedOcr).mockResolvedValueOnce({
      text: "Kiến trúc Microservices\nTài liệu tổng hợp cách tách dịch vụ và truyền thông điệp bất đồng bộ.",
      completedPages: 1,
      totalPages: 1,
      partialError: null,
      cancelled: false,
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Trích xuất chữ/i }));
    });

    const handoffBtn = screen.getByRole("button", { name: /Đưa sang Tóm tắt/i });
    fireEvent.click(handoffBtn);

    const docAssistTab = screen.getByRole("tab", { name: /Trợ lý tài liệu/i });
    expect(docAssistTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText(/Tóm tắt & Soát văn/i)).toBeTruthy();

    const summarizeInput = screen.getByPlaceholderText(
      /Dán nội dung tài liệu, slide, báo cáo cần tóm tắt/i
    ) as HTMLTextAreaElement;
    expect(summarizeInput.value).toBe(
      "Kiến trúc Microservices\nTài liệu tổng hợp cách tách dịch vụ và truyền thông điệp bất đồng bộ."
    );
    const titleInput = screen.getByPlaceholderText(
      /Tiêu đề tài liệu/i
    ) as HTMLInputElement;
    expect(titleInput.value).toBe("Kiến trúc Microservices");
  });
});
