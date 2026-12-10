"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { AlertCircle, Eraser, ImageUp, PenTool, X } from "lucide-react";

const MAX_SIGNATURE_PNG_BYTES = 2 * 1024 * 1024;
const CANVAS_BACKING_WIDTH = 720;
const CANVAS_BACKING_HEIGHT = 240;

type InkColor = "#09090b" | "#1e3a8a";

interface UploadedSignatureState {
  name: string;
  size: number;
  previewUrl: string;
}

export interface SignaturePadProps {
  disabled?: boolean;
  onChange: (pngBytes: Uint8Array | null) => void;
}

function hasPngSignatureHeader(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 8) return false;
  return (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  );
}

function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SignaturePad({
  disabled = false,
  onChange,
}: SignaturePadProps) {
  const fileInputId = useId();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [inkColor, setInkColor] = useState<InkColor>("#09090b");
  const [hasDrawnStroke, setHasDrawnStroke] = useState(false);
  const [uploadedSignature, setUploadedSignature] =
    useState<UploadedSignatureState | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isDrawingRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const exportSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const previewUrlRef = useRef<string | null>(null);

  const revokePreviewUrl = useCallback(() => {
    if (previewUrlRef.current) {
      if (typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(previewUrlRef.current);
      }
      previewUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      exportSeqRef.current += 1;
      revokePreviewUrl();
    };
  }, [revokePreviewUrl]);

  const clearDrawingSurface = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    isDrawingRef.current = false;
    activePointerIdRef.current = null;
    lastPointRef.current = null;
  }, []);

  const mapPointerPoint = useCallback(
    (
      canvas: HTMLCanvasElement,
      clientX: number,
      clientY: number
    ): { x: number; y: number } => {
      const rect = canvas.getBoundingClientRect();
      const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
      const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
      return {
        x: (clientX - rect.left) * scaleX,
        y: (clientY - rect.top) * scaleY,
      };
    },
    []
  );

  const emitCanvasPng = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const seq = ++exportSeqRef.current;

    const blob = await new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob((result) => resolve(result), "image/png");
      } catch {
        resolve(null);
      }
    });

    if (!mountedRef.current || seq !== exportSeqRef.current) {
      return;
    }

    if (!blob) {
      setErrorMessage("Không thể lưu nét chữ ký. Vui lòng thử lại.");
      return;
    }

    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (!mountedRef.current || seq !== exportSeqRef.current) {
      return;
    }

    onChange(bytes);
  }, [onChange]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (disabled || uploadedSignature) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) return;

      e.preventDefault();
      setErrorMessage(null);
      exportSeqRef.current += 1;

      try {
        canvas.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore synthetic pointer capture errors in non-DOM test events
      }

      const point = mapPointerPoint(canvas, e.clientX, e.clientY);
      isDrawingRef.current = true;
      activePointerIdRef.current = e.pointerId;
      lastPointRef.current = point;

      ctx.strokeStyle = inkColor;
      ctx.fillStyle = inkColor;
      ctx.lineWidth = 4.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      ctx.beginPath();
      ctx.moveTo(point.x, point.y);
      ctx.lineTo(point.x + 0.01, point.y + 0.01);
      ctx.stroke();
    },
    [disabled, inkColor, mapPointerPoint, uploadedSignature]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (
        !isDrawingRef.current ||
        disabled ||
        uploadedSignature ||
        e.pointerId !== activePointerIdRef.current
      ) {
        return;
      }

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      const prev = lastPointRef.current;
      if (!canvas || !ctx || !prev) return;

      ctx.strokeStyle = inkColor;
      ctx.lineWidth = 4.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      const coalesced = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
      let currentPrev = prev;

      ctx.beginPath();
      ctx.moveTo(currentPrev.x, currentPrev.y);
      for (const sample of coalesced) {
        const next = mapPointerPoint(canvas, sample.clientX, sample.clientY);
        ctx.lineTo(next.x, next.y);
        currentPrev = next;
      }
      ctx.stroke();

      lastPointRef.current = currentPrev;
    },
    [disabled, inkColor, mapPointerPoint, uploadedSignature]
  );

  const finishStroke = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!isDrawingRef.current || e.pointerId !== activePointerIdRef.current) {
        return;
      }

      isDrawingRef.current = false;
      activePointerIdRef.current = null;
      lastPointRef.current = null;

      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release errors
      }

      setHasDrawnStroke(true);
      void emitCanvasPng();
    },
    [emitCanvasPng]
  );

  const handleReset = useCallback(() => {
    exportSeqRef.current += 1;
    clearDrawingSurface();
    revokePreviewUrl();
    setUploadedSignature(null);
    setHasDrawnStroke(false);
    setErrorMessage(null);
    onChange(null);
  }, [clearDrawingSurface, onChange, revokePreviewUrl]);

  const handlePreviewError = useCallback(() => {
    exportSeqRef.current += 1;
    revokePreviewUrl();
    setUploadedSignature(null);
    setErrorMessage("Không thể hiển thị ảnh chữ ký PNG này.");
    onChange(null);
  }, [onChange, revokePreviewUrl]);

  const handleUploadPng = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.currentTarget.value = "";
      if (!file || disabled) return;

      setErrorMessage(null);

      const isPngNameOrMime =
        file.type === "image/png" || /\.png$/i.test(file.name);
      if (!isPngNameOrMime) {
        setErrorMessage("Vui lòng chọn file ảnh chữ ký định dạng PNG.");
        return;
      }

      if (file.size <= 0) {
        setErrorMessage("File ảnh chữ ký đang rỗng.");
        return;
      }

      if (file.size > MAX_SIGNATURE_PNG_BYTES) {
        setErrorMessage(
          "Ảnh chữ ký vượt quá giới hạn 2 MB. Vui lòng chọn ảnh gọn hơn."
        );
        return;
      }

      const seq = ++exportSeqRef.current;

      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        if (!mountedRef.current || seq !== exportSeqRef.current) return;

        if (!hasPngSignatureHeader(bytes)) {
          setErrorMessage(
            "File không phải định dạng PNG hợp lệ. Vui lòng kiểm tra lại ảnh chữ ký."
          );
          return;
        }

        clearDrawingSurface();
        setHasDrawnStroke(false);
        revokePreviewUrl();

        const previewUrl =
          typeof URL.createObjectURL === "function"
            ? URL.createObjectURL(new Blob([bytes], { type: "image/png" }))
            : "";
        previewUrlRef.current = previewUrl || null;

        setUploadedSignature({
          name: file.name,
          size: bytes.byteLength,
          previewUrl,
        });
        onChange(bytes);
      } catch {
        if (!mountedRef.current || seq !== exportSeqRef.current) return;
        setErrorMessage("Không thể đọc file ảnh chữ ký.");
      }
    },
    [clearDrawingSurface, disabled, onChange, revokePreviewUrl]
  );

  const hasAnySignature = hasDrawnStroke || uploadedSignature !== null;

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex items-center gap-1.5"
          role="group"
          aria-label="Chọn màu mực chữ ký"
        >
          <span className="mr-1 inline-flex items-center gap-1 text-xs font-medium text-[var(--text-muted)]">
            <PenTool className="h-3.5 w-3.5" strokeWidth={1.7} />
            Mực:
          </span>
          <button
            type="button"
            disabled={disabled || uploadedSignature !== null}
            aria-pressed={inkColor === "#09090b"}
            onClick={() => setInkColor("#09090b")}
            className={
              inkColor === "#09090b"
                ? "ui-btn-primary h-8 px-2.5 text-xs"
                : "ui-btn-outline h-8 px-2.5 text-xs"
            }
          >
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-full border border-zinc-400 bg-[#09090b]"
            />
            <span>Đen</span>
          </button>

          <button
            type="button"
            disabled={disabled || uploadedSignature !== null}
            aria-pressed={inkColor === "#1e3a8a"}
            onClick={() => setInkColor("#1e3a8a")}
            className={
              inkColor === "#1e3a8a"
                ? "ui-btn-primary h-8 px-2.5 text-xs"
                : "ui-btn-outline h-8 px-2.5 text-xs"
            }
          >
            <span
              aria-hidden="true"
              className="h-2.5 w-2.5 rounded-full border border-zinc-400 bg-[#1e3a8a]"
            />
            <span>Xanh đậm</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            id={fileInputId}
            ref={fileInputRef}
            type="file"
            accept="image/png,.png"
            disabled={disabled}
            className="sr-only"
            onChange={(e) => {
              void handleUploadPng(e);
            }}
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() => fileInputRef.current?.click()}
            className="ui-btn-outline h-8 px-2.5 text-xs"
          >
            <ImageUp className="h-3.5 w-3.5" strokeWidth={1.7} />
            <span>Tải ảnh chữ ký (PNG)</span>
          </button>

          <button
            type="button"
            disabled={disabled || !hasAnySignature}
            onClick={handleReset}
            className="ui-btn-ghost h-8 px-2.5 text-xs"
          >
            <Eraser className="h-3.5 w-3.5" strokeWidth={1.7} />
            <span>Xóa vẽ lại</span>
          </button>
        </div>
      </div>

      {/* Drawing pad or uploaded PNG preview */}
      {uploadedSignature ? (
        <div className="rounded-lg border border-[var(--border-strong)] bg-white p-3">
          <div className="flex items-center justify-between gap-2 border-b border-zinc-200 pb-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-zinc-900">
                {uploadedSignature.name}
              </p>
              <p className="tabular-nums text-[11px] text-zinc-500">
                {formatBytesCompact(uploadedSignature.size)}
              </p>
            </div>
            <button
              type="button"
              disabled={disabled}
              onClick={handleReset}
              aria-label="Xóa ảnh chữ ký đã tải"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-45"
            >
              <X className="h-4 w-4" strokeWidth={1.7} />
            </button>
          </div>
          <div className="mt-2.5 flex h-28 items-center justify-center">
            {uploadedSignature.previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={uploadedSignature.previewUrl}
                alt="Xem trước chữ ký"
                onError={handlePreviewError}
                className="max-h-24 max-w-full object-contain"
              />
            ) : (
              <span className="text-xs text-zinc-500">
                Đã nạp ảnh chữ ký PNG
              </span>
            )}
          </div>
        </div>
      ) : (
        <div
          className={`relative overflow-hidden rounded-lg border border-[var(--border-strong)] bg-white ${
            disabled ? "opacity-60" : ""
          }`}
        >
          <canvas
            ref={canvasRef}
            width={CANVAS_BACKING_WIDTH}
            height={CANVAS_BACKING_HEIGHT}
            aria-label="Khung vẽ chữ ký tay"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
            className="block aspect-[3/1] w-full cursor-crosshair touch-none select-none"
          />

          {!hasDrawnStroke && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 px-4 text-center"
            >
              <span className="text-xs font-medium text-zinc-400">
                Ký tên bằng chuột hoặc cảm ứng tại đây
              </span>
              <span className="text-[11px] text-zinc-400">
                Hoặc dùng nút &quot;Tải ảnh chữ ký (PNG)&quot; tối đa 2 MB
              </span>
            </div>
          )}

          {/* Subtle baseline guide */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-8 bottom-6 border-b border-dashed border-zinc-200"
          />
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-3 py-2 text-xs text-[var(--status-err)]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
          <span>{errorMessage}</span>
        </div>
      )}
    </div>
  );
}
