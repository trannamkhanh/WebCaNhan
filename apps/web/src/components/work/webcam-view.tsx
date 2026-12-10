"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  CameraOff,
  Download,
  FlipHorizontal2,
  FlipVertical2,
  Grid3x3,
  Loader2,
  Video,
} from "lucide-react";
import {
  captureFlippedFrameToDataUrl,
  getFlipTransform,
  stopMediaStream,
} from "@/lib/webcam/stream";

type CameraStatus = "idle" | "starting" | "active" | "error";

interface VideoDeviceOption {
  deviceId: string;
  label: string;
}

function getCameraErrorMessage(error: unknown): string {
  const name =
    error instanceof DOMException || error instanceof Error ? error.name : "";

  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Bạn đã từ chối quyền truy cập camera. Hãy cho phép quyền camera trong trình duyệt rồi thử lại.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "Không tìm thấy thiết bị camera nào trên máy.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Camera đang được ứng dụng khác sử dụng hoặc không thể khởi động.";
  }
  if (name === "OverconstrainedError") {
    return "Camera đã chọn hiện không khả dụng. Hãy thử chọn thiết bị khác.";
  }
  return "Không thể bật camera. Vui lòng kiểm tra kết nối thiết bị và thử lại.";
}

function isMediaDevicesSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices !== "undefined" &&
    typeof navigator.mediaDevices.getUserMedia === "function"
  );
}

export function WebcamView() {
  const [status, setStatus] = useState<CameraStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [flipH, setFlipH] = useState(true);
  const [flipV, setFlipV] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [devices, setDevices] = useState<VideoDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");
  const [lastSnapshotName, setLastSnapshotName] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);

  const detachAndStopStream = useCallback(() => {
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const refreshVideoDevices = useCallback(async (requestId?: number) => {
    if (
      typeof navigator === "undefined" ||
      typeof navigator.mediaDevices?.enumerateDevices !== "function"
    ) {
      return;
    }

    try {
      const allDevices = await navigator.mediaDevices.enumerateDevices();
      if (!mountedRef.current) {
        return;
      }
      if (requestId !== undefined && requestId !== requestIdRef.current) {
        return;
      }

      const videoInputs = allDevices
        .filter((device) => device.kind === "videoinput")
        .map((device, index) => ({
          deviceId: device.deviceId,
          label: device.label.trim() || `Camera ${index + 1}`,
        }));

      setDevices(videoInputs);

      const activeTrackDeviceId =
        streamRef.current?.getTracks()[0]?.getSettings?.().deviceId ?? "";

      setSelectedDeviceId((prev) => {
        if (
          activeTrackDeviceId &&
          videoInputs.some((d) => d.deviceId === activeTrackDeviceId)
        ) {
          return activeTrackDeviceId;
        }
        if (prev && videoInputs.some((d) => d.deviceId === prev)) {
          return prev;
        }
        return videoInputs[0]?.deviceId ?? "";
      });
    } catch {
      // Ignore device enumeration errors; camera preview still works.
    }
  }, []);

  const startCamera = useCallback(
    async (deviceIdOverride?: string) => {
      requestIdRef.current += 1;
      const requestId = requestIdRef.current;

      detachAndStopStream();

      if (!isMediaDevicesSupported()) {
        setStatus("error");
        setErrorMessage("Trình duyệt hiện tại không hỗ trợ truy cập camera.");
        return;
      }

      const targetDeviceId = deviceIdOverride ?? selectedDeviceId;
      const videoConstraint: MediaTrackConstraints | boolean = targetDeviceId
        ? { deviceId: { exact: targetDeviceId } }
        : true;

      setStatus("starting");
      setErrorMessage(null);

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: false,
        });

        // Immediately release hardware if unmounted, stopped, or superseded while pending.
        if (!mountedRef.current || requestId !== requestIdRef.current) {
          stopMediaStream(stream);
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          try {
            const playPromise = videoRef.current.play?.();
            if (playPromise && typeof playPromise.catch === "function") {
              void playPromise.catch(() => {});
            }
          } catch {
            // Ignore autoplay / unimplemented play() errors.
          }
        }

        setStatus("active");
        void refreshVideoDevices(requestId);
      } catch (err) {
        if (!mountedRef.current || requestId !== requestIdRef.current) {
          return;
        }
        const errName =
          err instanceof DOMException || err instanceof Error ? err.name : "";
        if (errName === "OverconstrainedError") {
          setSelectedDeviceId("");
        }
        setStatus("error");
        setErrorMessage(getCameraErrorMessage(err));
      }
    },
    [detachAndStopStream, refreshVideoDevices, selectedDeviceId]
  );

  const stopCamera = useCallback(() => {
    requestIdRef.current += 1;
    detachAndStopStream();
    setStatus("idle");
    setErrorMessage(null);
  }, [detachAndStopStream]);

  const handleDeviceChange = useCallback(
    (nextDeviceId: string) => {
      setSelectedDeviceId(nextDeviceId);
      if (status === "active" || status === "starting") {
        void startCamera(nextDeviceId);
      }
    },
    [startCamera, status]
  );

  const handleCaptureSnapshot = useCallback(() => {
    const video = videoRef.current;
    if (!video || status !== "active") {
      return;
    }

    const dataUrl = captureFlippedFrameToDataUrl(video, flipH, flipV);
    if (!dataUrl) {
      return;
    }

    const fileName = `nook-snapshot-${Date.now()}.png`;
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setLastSnapshotName(fileName);
  }, [flipH, flipV, status]);

  useEffect(() => {
    mountedRef.current = true;

    const mediaDevices =
      typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    const handleDevicesUpdated = () => {
      void refreshVideoDevices();
    };

    mediaDevices?.addEventListener?.("devicechange", handleDevicesUpdated);

    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
      mediaDevices?.removeEventListener?.("devicechange", handleDevicesUpdated);
      detachAndStopStream();
    };
  }, [detachAndStopStream, refreshVideoDevices]);

  const isActive = status === "active";
  const isStarting = status === "starting";

  return (
    <section className="space-y-4">
      <div className="ui-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]">
              <Camera className="h-5 w-5" strokeWidth={1.7} />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-[var(--text)]">
                Webcam
              </h1>
              <p className="text-xs text-[var(--text-muted)]">
                Kiểm tra khung hình, lật gương, bật lưới căn khung và chụp nhanh ảnh PNG.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isActive ? (
              <button
                type="button"
                onClick={stopCamera}
                className="ui-btn-outline h-9 px-3.5 text-xs"
              >
                <CameraOff className="h-4 w-4" strokeWidth={1.7} />
                <span>Tắt camera</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  void startCamera();
                }}
                disabled={isStarting}
                className="ui-btn-primary h-9 px-3.5 text-xs"
              >
                {isStarting ? (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
                ) : (
                  <Camera className="h-4 w-4" strokeWidth={1.7} />
                )}
                <span>{isStarting ? "Đang bật..." : "Bật camera"}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCaptureSnapshot}
              disabled={!isActive}
              className="ui-btn-outline h-9 px-3.5 text-xs"
            >
              <Download className="h-4 w-4" strokeWidth={1.7} />
              <span>Chụp ảnh</span>
            </button>
          </div>
        </div>

        {/* Viewfinder */}
        <div className="relative mt-4 aspect-video w-full overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            aria-hidden={!isActive}
            style={{ transform: getFlipTransform(flipH, flipV) }}
            className={
              isActive
                ? "h-full w-full bg-[var(--bg)] object-cover"
                : "hidden"
            }
          />

          {isActive && showGrid && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
            >
              <div className="absolute inset-y-0 left-1/3 w-px bg-zinc-200/45" />
              <div className="absolute inset-y-0 left-2/3 w-px bg-zinc-200/45" />
              <div className="absolute inset-x-0 top-1/3 h-px bg-zinc-200/45" />
              <div className="absolute inset-x-0 top-2/3 h-px bg-zinc-200/45" />
            </div>
          )}

          {!isActive && (
            <div className="flex h-full w-full flex-col items-center justify-center px-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)]">
                {isStarting ? (
                  <Loader2 className="h-5 w-5 animate-spin" strokeWidth={1.7} />
                ) : (
                  <Video className="h-5 w-5" strokeWidth={1.7} />
                )}
              </div>
              <p className="mt-3 text-sm font-medium text-[var(--text)]">
                {isStarting
                  ? "Đang kết nối với camera..."
                  : "Camera đang tắt"}
              </p>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-[var(--text-muted)]">
                {isStarting
                  ? "Hãy xác nhận quyền truy cập camera trên trình duyệt nếu được hỏi."
                  : 'Nhấn "Bật camera" để bắt đầu xem khung hình. Camera sẽ tự ngắt ngay khi bạn chuyển tab.'}
              </p>
            </div>
          )}
        </div>

        {/* Error banner */}
        {status === "error" && errorMessage && (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2.5 rounded-lg border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-3.5 py-2.5 text-xs text-[var(--status-err)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.7} />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Controls bar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={flipH}
              onClick={() => setFlipH((prev) => !prev)}
              className={
                flipH
                  ? "ui-btn-primary h-8 px-3 text-xs"
                  : "ui-btn-outline h-8 px-3 text-xs"
              }
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Lật ngang</span>
            </button>

            <button
              type="button"
              aria-pressed={flipV}
              onClick={() => setFlipV((prev) => !prev)}
              className={
                flipV
                  ? "ui-btn-primary h-8 px-3 text-xs"
                  : "ui-btn-outline h-8 px-3 text-xs"
              }
            >
              <FlipVertical2 className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Lật dọc</span>
            </button>

            <button
              type="button"
              aria-pressed={showGrid}
              onClick={() => setShowGrid((prev) => !prev)}
              className={
                showGrid
                  ? "ui-btn-primary h-8 px-3 text-xs"
                  : "ui-btn-outline h-8 px-3 text-xs"
              }
            >
              <Grid3x3 className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Lưới căn khung</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {devices.length > 1 && (
              <div className="flex items-center gap-2">
                <label
                  htmlFor="webcam-device-select"
                  className="text-xs font-medium text-[var(--text-muted)]"
                >
                  Thiết bị
                </label>
                <select
                  id="webcam-device-select"
                  value={selectedDeviceId}
                  onChange={(e) => handleDeviceChange(e.target.value)}
                  className="ui-input h-8 w-auto min-w-[180px] px-2.5 text-xs"
                >
                  {devices.map((device) => (
                    <option key={device.deviceId} value={device.deviceId}>
                      {device.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {lastSnapshotName && (
              <span className="text-xs text-[var(--text-muted)]">
                Đã lưu {lastSnapshotName}
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
