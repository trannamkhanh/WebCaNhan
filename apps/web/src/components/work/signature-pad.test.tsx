import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignaturePad } from "./signature-pad";

// Valid 1x1 PNG (68 bytes)
const VALID_PNG_BYTES = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64"
  )
);

describe("SignaturePad", () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => "blob:sig-preview-1");
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it("locks canvas aspect ratio to 3:1 matching the 720x240 backing buffer and switches ink color cleanly", async () => {
    const onChange = vi.fn();
    const { container } = render(<SignaturePad onChange={onChange} />);

    const canvas = container.querySelector("canvas") as HTMLCanvasElement;
    expect(canvas).toBeTruthy();
    expect(canvas.width).toBe(720);
    expect(canvas.height).toBe(240);
    expect(canvas.className).toContain("aspect-[3/1]");
    expect(canvas.className).toContain("w-full");

    const ctxMock = {
      strokeStyle: "",
      fillStyle: "",
      lineWidth: 0,
      lineCap: "butt",
      lineJoin: "miter",
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      clearRect: vi.fn(),
    };

    vi.spyOn(canvas, "getContext").mockReturnValue(
      ctxMock as unknown as CanvasRenderingContext2D
    );
    vi.spyOn(canvas, "toBlob").mockImplementation((cb) => {
      cb(new Blob([VALID_PNG_BYTES], { type: "image/png" }));
    });
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 360,
      height: 120,
      right: 360,
      bottom: 120,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const blackBtn = screen.getByRole("button", { name: "Đen" });
    const navyBtn = screen.getByRole("button", { name: "Xanh đậm" });
    expect(blackBtn.getAttribute("aria-pressed")).toBe("true");
    expect(navyBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(navyBtn);
    expect(navyBtn.getAttribute("aria-pressed")).toBe("true");
    expect(blackBtn.getAttribute("aria-pressed")).toBe("false");

    await act(async () => {
      fireEvent.pointerDown(canvas, {
        pointerId: 1,
        pointerType: "mouse",
        button: 0,
        clientX: 30,
        clientY: 20,
      });
      fireEvent.pointerMove(canvas, {
        pointerId: 1,
        pointerType: "mouse",
        clientX: 90,
        clientY: 40,
      });
      fireEvent.pointerUp(canvas, {
        pointerId: 1,
        pointerType: "mouse",
      });
    });

    expect(ctxMock.strokeStyle).toBe("#1e3a8a");
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]?.[0]).toBeInstanceOf(Uint8Array);
    expect(onChange.mock.calls[0]?.[0]).toEqual(VALID_PNG_BYTES);

    const clearBtn = screen.getByRole("button", { name: /Xóa vẽ lại/i });
    expect((clearBtn as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(clearBtn);

    expect(ctxMock.clearRect).toHaveBeenCalledWith(0, 0, 720, 240);
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect((clearBtn as HTMLButtonElement).disabled).toBe(true);
  });

  it("validates PNG file type, 2 MB size cap, and PNG magic header before accepting", async () => {
    const onChange = vi.fn();
    const { container } = render(<SignaturePad onChange={onChange} />);

    const fileInput = container.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;

    // 1. Reject non-PNG extension/mime
    const jpgFile = new File(["jpg-bytes"], "chu-ky.jpg", {
      type: "image/jpeg",
    });
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [jpgFile] } });
    });
    expect(screen.getByRole("alert").textContent).toMatch(/PNG/i);
    expect(onChange).not.toHaveBeenCalled();

    // 2. Reject oversized > 2 MB PNG
    const oversizedPng = new File([VALID_PNG_BYTES], "huge.png", {
      type: "image/png",
    });
    Object.defineProperty(oversizedPng, "size", {
      value: 2 * 1024 * 1024 + 1,
    });
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [oversizedPng] } });
    });
    expect(screen.getByRole("alert").textContent).toMatch(/2 MB/i);
    expect(onChange).not.toHaveBeenCalled();

    // 3. Reject fake .png without valid PNG header bytes
    const fakePng = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3])], "fake.png", {
      type: "image/png",
    });
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [fakePng] } });
    });
    expect(screen.getByRole("alert").textContent).toMatch(/PNG hợp lệ/i);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("displays uploaded PNG preview and revokes Blob URL on clear and on unmount", async () => {
    const onChange = vi.fn();
    const { container, unmount } = render(<SignaturePad onChange={onChange} />);

    const fileInput = container.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;

    const validPngFile = new File([VALID_PNG_BYTES], "chu-ky.png", {
      type: "image/png",
    });

    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [validPngFile] } });
    });

    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByAltText("Xem trước chữ ký").getAttribute("src")).toBe(
      "blob:sig-preview-1"
    );
    expect(onChange).toHaveBeenCalledWith(VALID_PNG_BYTES);

    // Clear uploaded image -> revokes preview URL and notifies onChange(null)
    fireEvent.click(
      screen.getByRole("button", { name: /Xóa ảnh chữ ký đã tải/i })
    );
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:sig-preview-1");
    expect(onChange).toHaveBeenLastCalledWith(null);

    // Upload again then unmount -> revokes preview URL on unmount
    (URL.createObjectURL as ReturnType<typeof vi.fn>).mockReturnValueOnce(
      "blob:sig-preview-2"
    );
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [validPngFile] } });
    });
    expect(screen.getByAltText("Xem trước chữ ký").getAttribute("src")).toBe(
      "blob:sig-preview-2"
    );

    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:sig-preview-2");
  });

  it("ignores a stale file.arrayBuffer() resolving after 'Xóa vẽ lại' without calling onChange or leaking a preview URL", async () => {
    const onChange = vi.fn();
    const { container } = render(<SignaturePad onChange={onChange} />);

    const fileInput = container.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;

    // Upload initial PNG so 'Xóa vẽ lại' is enabled
    const initialPng = new File([VALID_PNG_BYTES], "first.png", {
      type: "image/png",
    });
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [initialPng] } });
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    (URL.createObjectURL as ReturnType<typeof vi.fn>).mockClear();
    onChange.mockClear();

    // Start slow second PNG upload whose arrayBuffer() hangs
    let resolveSlowBuffer!: (buf: ArrayBuffer) => void;
    const slowPng = new File([VALID_PNG_BYTES], "slow.png", {
      type: "image/png",
    });
    Object.defineProperty(slowPng, "arrayBuffer", {
      value: () =>
        new Promise<ArrayBuffer>((resolve) => {
          resolveSlowBuffer = resolve;
        }),
    });

    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [slowPng] } });
    });

    // Click 'Xóa vẽ lại' before slow.png finishes reading
    fireEvent.click(screen.getByRole("button", { name: /Xóa vẽ lại/i }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(null);
    onChange.mockClear();

    // Resolve the stale slow arrayBuffer -> must be completely ignored!
    await act(async () => {
      resolveSlowBuffer(VALID_PNG_BYTES.slice().buffer);
      await Promise.resolve();
    });

    expect(onChange).not.toHaveBeenCalled();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(screen.queryByAltText("Xem trước chữ ký")).toBeNull();
  });

  it("handles preview <img> onError by revoking Blob URL, clearing preview, notifying onChange(null), and showing Vietnamese alert", async () => {
    const onChange = vi.fn();
    const { container } = render(<SignaturePad onChange={onChange} />);

    const fileInput = container.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;
    const validPngFile = new File([VALID_PNG_BYTES], "broken-render.png", {
      type: "image/png",
    });

    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [validPngFile] } });
    });

    const previewImg = screen.getByAltText("Xem trước chữ ký");
    fireEvent.error(previewImg);

    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:sig-preview-1");
    expect(screen.queryByAltText("Xem trước chữ ký")).toBeNull();
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(screen.getByRole("alert").textContent).toBe(
      "Không thể hiển thị ảnh chữ ký PNG này."
    );
  });
});
