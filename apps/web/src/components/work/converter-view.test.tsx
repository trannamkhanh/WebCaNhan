import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { ConverterView } from "./converter-view";
import { MAX_REMOTE_BYTES } from "@/lib/converter/remote-client";

const authMockState = vi.hoisted(() => ({
  isDemoMode: false,
  getIdToken: vi.fn<() => Promise<string>>(),
}));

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
});
