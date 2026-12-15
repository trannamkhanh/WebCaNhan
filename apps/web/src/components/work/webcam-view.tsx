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
  MessageSquareText,
  Mic,
  ScrollText,
  Square,
  SwitchCamera,
  Video,
  X,
} from "lucide-react";
import { InterviewPrepPanel } from "@/components/work/interview-prep-panel";
import { TeleprompterPanel } from "@/components/work/teleprompter-panel";
import {
  MAX_RECORDING_SECONDS,
  captureFlippedFrameToDataUrl,
  getFlipTransform,
  startFlippedVideoRecording,
  stopMediaStream,
  type FlippedRecorderController,
} from "@/lib/webcam/stream";
import {
  DEFAULT_TELEPROMPTER_SPEED,
  clampTeleprompterSpeed,
  computeScrollDeltaPx,
  getTeleprompterTextClass,
  type TeleprompterDisplayMode,
  type TeleprompterFontSize,
} from "@/lib/webcam/teleprompter";

type CameraStatus = "idle" | "starting" | "active" | "error";
type CountdownPreset = 0 | 3 | 5;
type CameraFacingMode = "user" | "environment";
type WebcamStudioTab = "studio" | "interview";

const COUNTDOWN_OPTIONS: readonly CountdownPreset[] = [0, 3, 5];
const BLOB_URL_REVOKE_DELAY_MS = 60_000;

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

function getMicrophoneErrorMessage(error: unknown): string {
  const name =
    error instanceof DOMException || error instanceof Error ? error.name : "";

  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Bạn đã từ chối quyền sử dụng micro. Hãy cấp quyền hoặc tắt thu âm micro rồi thử lại.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "Không tìm thấy thiết bị micro trên máy.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Micro đang được ứng dụng khác sử dụng hoặc không thể khởi động.";
  }
  return "Không thể bật micro để thu âm. Vui lòng thử lại.";
}

function isMediaDevicesSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices !== "undefined" &&
    typeof navigator.mediaDevices.getUserMedia === "function"
  );
}

function formatDuration(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatVideoFileName(date: Date = new Date()): string {
  const yyyy = String(date.getFullYear());
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  return `nook-video-${yyyy}${mm}${dd}-${hh}${min}${ss}.webm`;
}

function triggerFileDownload(href: string, fileName: string): void {
  const link = document.createElement("a");
  link.href = href;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function WebcamView() {
  const [status, setStatus] = useState<CameraStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const [flipH, setFlipH] = useState(true);
  const [flipV, setFlipV] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [countdownPreset, setCountdownPreset] = useState<CountdownPreset>(0);
  const [countdownRemaining, setCountdownRemaining] = useState<number | null>(
    null
  );
  const [recordWithAudio, setRecordWithAudio] = useState(false);
  const [isPreparingRecording, setIsPreparingRecording] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [devices, setDevices] = useState<VideoDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");
  const [facingMode, setFacingMode] = useState<CameraFacingMode>("user");
  const [lastSavedName, setLastSavedName] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WebcamStudioTab>("studio");
  const [teleprompterOpen, setTeleprompterOpen] = useState(false);
  const [teleprompterScript, setTeleprompterScript] = useState("");
  const [isTeleprompterScrolling, setIsTeleprompterScrolling] = useState(false);
  const [teleprompterSpeed, setTeleprompterSpeed] = useState(
    DEFAULT_TELEPROMPTER_SPEED
  );
  const [teleprompterFontSize, setTeleprompterFontSize] =
    useState<TeleprompterFontSize>("md");
  const [teleprompterMirror, setTeleprompterMirror] = useState(false);
  const [teleprompterDisplayMode, setTeleprompterDisplayMode] =
    useState<TeleprompterDisplayMode>("panel");

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const panelScrollRef = useRef<HTMLDivElement | null>(null);
  const overlayScrollRef = useRef<HTMLDivElement | null>(null);
  const teleprompterRafRef = useRef<number | null>(null);
  const teleprompterFractionRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const recorderControllerRef = useRef<FlippedRecorderController | null>(null);
  const mountedRef = useRef(true);
  const statusRef = useRef<CameraStatus>("idle");
  const isPreparingRecordingRef = useRef(false);
  const isRecordingRef = useRef(false);
  const flipHRef = useRef(flipH);
  const flipVRef = useRef(flipV);
  const teleprompterSpeedRef = useRef(teleprompterSpeed);
  const preferredFacingModeRef = useRef<CameraFacingMode | null>(null);
  const requestIdRef = useRef(0);
  const recordingSessionIdRef = useRef(0);
  const countdownTimerRef = useRef<number | null>(null);
  const recordingTimerRef = useRef<number | null>(null);
  const recordingStartedAtRef = useRef(0);
  const pendingBlobUrlsRef = useRef<Set<string>>(new Set());
  const revokeTimersRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    flipHRef.current = flipH;
  }, [flipH]);

  useEffect(() => {
    flipVRef.current = flipV;
  }, [flipV]);

  useEffect(() => {
    teleprompterSpeedRef.current = teleprompterSpeed;
  }, [teleprompterSpeed]);

  const detachAndStopStream = useCallback(() => {
    stopMediaStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const abortActiveCountdown = useCallback(() => {
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (mountedRef.current) {
      setCountdownRemaining(null);
    }
  }, []);

  const clearRecordingTimer = useCallback(() => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
  }, []);

  const setPreparingRecordingState = useCallback((preparing: boolean) => {
    isPreparingRecordingRef.current = preparing;
    if (mountedRef.current) {
      setIsPreparingRecording(preparing);
    }
  }, []);

  const setRecordingState = useCallback((recording: boolean) => {
    isRecordingRef.current = recording;
    if (mountedRef.current) {
      setIsRecording(recording);
    }
  }, []);

  const abortActiveRecording = useCallback(() => {
    recordingSessionIdRef.current += 1;
    clearRecordingTimer();

    if (recorderControllerRef.current) {
      const controller = recorderControllerRef.current;
      recorderControllerRef.current = null;
      controller.abort();
    }

    stopMediaStream(audioStreamRef.current);
    audioStreamRef.current = null;

    isPreparingRecordingRef.current = false;
    isRecordingRef.current = false;
    if (mountedRef.current) {
      setIsPreparingRecording(false);
      setIsRecording(false);
      setRecordingSeconds(0);
    }
  }, [clearRecordingTimer]);

  const revokeAllPendingBlobUrls = useCallback(() => {
    for (const timerId of revokeTimersRef.current) {
      window.clearTimeout(timerId);
    }
    revokeTimersRef.current.clear();

    for (const url of pendingBlobUrlsRef.current) {
      try {
        URL.revokeObjectURL?.(url);
      } catch {
        // Ignore revocation errors during cleanup.
      }
    }
    pendingBlobUrlsRef.current.clear();
  }, []);

  const scheduleBlobDownloadAndRevoke = useCallback(
    (blob: Blob, fileName: string) => {
      if (
        typeof URL === "undefined" ||
        typeof URL.createObjectURL !== "function"
      ) {
        return;
      }

      const url = URL.createObjectURL(blob);
      pendingBlobUrlsRef.current.add(url);
      triggerFileDownload(url, fileName);

      const timerId = window.setTimeout(() => {
        revokeTimersRef.current.delete(timerId);
        if (pendingBlobUrlsRef.current.has(url)) {
          pendingBlobUrlsRef.current.delete(url);
          try {
            URL.revokeObjectURL?.(url);
          } catch {
            // Ignore revocation errors on timeout cleanup.
          }
        }
      }, BLOB_URL_REVOKE_DELAY_MS);
      revokeTimersRef.current.add(timerId);
    },
    []
  );

  const captureAndDownloadSnapshot = useCallback(() => {
    const video = videoRef.current;
    if (!video || statusRef.current !== "active") {
      return;
    }

    const dataUrl = captureFlippedFrameToDataUrl(
      video,
      flipHRef.current,
      flipVRef.current
    );
    if (!dataUrl) {
      return;
    }

    const fileName = `nook-snapshot-${Date.now()}.png`;
    triggerFileDownload(dataUrl, fileName);
    setLastSavedName(fileName);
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
        if (
          !activeTrackDeviceId &&
          !prev &&
          preferredFacingModeRef.current !== null
        ) {
          return "";
        }
        return videoInputs[0]?.deviceId ?? "";
      });
    } catch {
      // Ignore device enumeration errors; camera preview still works.
    }
  }, []);

  const startCamera = useCallback(
    async (deviceIdOverride?: string, facingModeOverride?: CameraFacingMode) => {
      requestIdRef.current += 1;
      const requestId = requestIdRef.current;

      abortActiveCountdown();
      abortActiveRecording();
      revokeAllPendingBlobUrls();
      detachAndStopStream();
      setRecordingError(null);

      if (!isMediaDevicesSupported()) {
        statusRef.current = "error";
        setStatus("error");
        setErrorMessage("Trình duyệt hiện tại không hỗ trợ truy cập camera.");
        return;
      }

      const targetDeviceId = deviceIdOverride ?? selectedDeviceId;
      const targetFacingMode =
        facingModeOverride ?? preferredFacingModeRef.current;
      const videoConstraint: MediaTrackConstraints | boolean = targetDeviceId
        ? { deviceId: { exact: targetDeviceId } }
        : targetFacingMode
          ? { facingMode: { ideal: targetFacingMode } }
          : true;

      statusRef.current = "starting";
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

        statusRef.current = "active";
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
        statusRef.current = "error";
        setStatus("error");
        setErrorMessage(getCameraErrorMessage(err));
      }
    },
    [
      abortActiveCountdown,
      abortActiveRecording,
      detachAndStopStream,
      refreshVideoDevices,
      revokeAllPendingBlobUrls,
      selectedDeviceId,
    ]
  );

  const stopCamera = useCallback(() => {
    requestIdRef.current += 1;
    abortActiveCountdown();
    abortActiveRecording();
    revokeAllPendingBlobUrls();
    detachAndStopStream();
    statusRef.current = "idle";
    setStatus("idle");
    setErrorMessage(null);
    setRecordingError(null);
  }, [
    abortActiveCountdown,
    abortActiveRecording,
    detachAndStopStream,
    revokeAllPendingBlobUrls,
  ]);

  const handleDeviceChange = useCallback(
    (nextDeviceId: string) => {
      preferredFacingModeRef.current = null;
      setSelectedDeviceId(nextDeviceId);
      if (statusRef.current === "active" || statusRef.current === "starting") {
        void startCamera(nextDeviceId);
      }
    },
    [startCamera]
  );

  const handleToggleFacingMode = useCallback(() => {
    if (
      statusRef.current === "starting" ||
      countdownTimerRef.current !== null ||
      isRecordingRef.current ||
      isPreparingRecordingRef.current
    ) {
      return;
    }

    const nextMode: CameraFacingMode =
      facingMode === "user" ? "environment" : "user";
    preferredFacingModeRef.current = nextMode;
    setFacingMode(nextMode);
    setSelectedDeviceId("");

    if (statusRef.current === "active") {
      void startCamera("", nextMode);
    }
  }, [facingMode, startCamera]);

  const handleCaptureSnapshot = useCallback(() => {
    if (
      statusRef.current !== "active" ||
      !videoRef.current ||
      countdownTimerRef.current !== null ||
      isRecordingRef.current ||
      isPreparingRecordingRef.current
    ) {
      return;
    }

    setRecordingError(null);

    if (countdownPreset === 0) {
      captureAndDownloadSnapshot();
      return;
    }

    let remaining = countdownPreset;
    setCountdownRemaining(remaining);

    countdownTimerRef.current = window.setInterval(() => {
      if (!mountedRef.current || statusRef.current !== "active") {
        abortActiveCountdown();
        return;
      }

      remaining -= 1;
      if (remaining <= 0) {
        if (countdownTimerRef.current !== null) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setCountdownRemaining(null);
        captureAndDownloadSnapshot();
        return;
      }

      setCountdownRemaining(remaining);
    }, 1000);
  }, [
    abortActiveCountdown,
    captureAndDownloadSnapshot,
    countdownPreset,
  ]);

  const stopRecording = useCallback(() => {
    clearRecordingTimer();
    recorderControllerRef.current?.stop();
  }, [clearRecordingTimer]);

  const startRecording = useCallback(async () => {
    if (
      !mountedRef.current ||
      statusRef.current !== "active" ||
      !videoRef.current ||
      isRecordingRef.current ||
      isPreparingRecordingRef.current ||
      recorderControllerRef.current !== null
    ) {
      return;
    }

    abortActiveCountdown();
    setRecordingError(null);

    recordingSessionIdRef.current += 1;
    const sessionId = recordingSessionIdRef.current;
    const cameraRequestId = requestIdRef.current;

    let audioStream: MediaStream | null = null;
    if (recordWithAudio) {
      if (!isMediaDevicesSupported()) {
        setRecordingError("Trình duyệt hiện tại không hỗ trợ thu âm micro.");
        return;
      }

      setPreparingRecordingState(true);
      try {
        const acquiredAudioStream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: false,
        });

        // Release audio stream immediately if unmounted, stopped, or superseded while pending.
        if (
          !mountedRef.current ||
          sessionId !== recordingSessionIdRef.current ||
          cameraRequestId !== requestIdRef.current ||
          statusRef.current !== "active" ||
          !videoRef.current
        ) {
          stopMediaStream(acquiredAudioStream);
          if (sessionId === recordingSessionIdRef.current) {
            setPreparingRecordingState(false);
          }
          return;
        }

        audioStream = acquiredAudioStream;
      } catch (err) {
        if (!mountedRef.current || sessionId !== recordingSessionIdRef.current) {
          return;
        }
        setPreparingRecordingState(false);
        if (cameraRequestId === requestIdRef.current) {
          setRecordingError(getMicrophoneErrorMessage(err));
        }
        return;
      }
    }

    const activeVideo = videoRef.current;
    if (
      !mountedRef.current ||
      sessionId !== recordingSessionIdRef.current ||
      cameraRequestId !== requestIdRef.current ||
      statusRef.current !== "active" ||
      !activeVideo
    ) {
      stopMediaStream(audioStream);
      if (sessionId === recordingSessionIdRef.current) {
        setPreparingRecordingState(false);
      }
      return;
    }

    audioStreamRef.current = audioStream;
    let syncFailed = false;

    const controller = startFlippedVideoRecording({
      video: activeVideo,
      getFlip: () => ({ flipH: flipHRef.current, flipV: flipVRef.current }),
      audioStream,
      onComplete: (blob) => {
        clearRecordingTimer();
        recorderControllerRef.current = null;
        stopMediaStream(audioStreamRef.current);
        audioStreamRef.current = null;

        if (!mountedRef.current || sessionId !== recordingSessionIdRef.current) {
          return;
        }

        setPreparingRecordingState(false);
        setRecordingState(false);
        setRecordingSeconds(0);

        const fileName = formatVideoFileName();
        scheduleBlobDownloadAndRevoke(blob, fileName);
        setLastSavedName(fileName);
      },
      onError: (message) => {
        syncFailed = true;
        clearRecordingTimer();
        recorderControllerRef.current = null;
        stopMediaStream(audioStreamRef.current);
        audioStreamRef.current = null;

        if (!mountedRef.current || sessionId !== recordingSessionIdRef.current) {
          return;
        }

        setPreparingRecordingState(false);
        setRecordingState(false);
        setRecordingSeconds(0);
        setRecordingError(message);
      },
    });

    if (syncFailed) {
      stopMediaStream(audioStreamRef.current);
      audioStreamRef.current = null;
      recorderControllerRef.current = null;
      return;
    }

    recorderControllerRef.current = controller;
    setPreparingRecordingState(false);
    setRecordingState(true);
    setRecordingSeconds(0);
    recordingStartedAtRef.current = Date.now();

    recordingTimerRef.current = window.setInterval(() => {
      if (!mountedRef.current || sessionId !== recordingSessionIdRef.current) {
        clearRecordingTimer();
        return;
      }
      const elapsed = Math.min(
        MAX_RECORDING_SECONDS,
        Math.max(0, Math.floor((Date.now() - recordingStartedAtRef.current) / 1000))
      );
      setRecordingSeconds(elapsed);

      if (elapsed >= MAX_RECORDING_SECONDS) {
        stopRecording();
      }
    }, 1000);
  }, [
    abortActiveCountdown,
    clearRecordingTimer,
    recordWithAudio,
    scheduleBlobDownloadAndRevoke,
    setPreparingRecordingState,
    setRecordingState,
    stopRecording,
  ]);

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
      abortActiveCountdown();
      abortActiveRecording();
      revokeAllPendingBlobUrls();
      detachAndStopStream();
    };
  }, [
    abortActiveCountdown,
    abortActiveRecording,
    detachAndStopStream,
    refreshVideoDevices,
    revokeAllPendingBlobUrls,
  ]);

  const handleToggleTeleprompter = useCallback(() => {
    setTeleprompterOpen((prev) => {
      const next = !prev;
      if (!next) {
        setIsTeleprompterScrolling(false);
      }
      return next;
    });
  }, []);

  const handleCloseTeleprompter = useCallback(() => {
    setIsTeleprompterScrolling(false);
    setTeleprompterOpen(false);
  }, []);

  const handleToggleTeleprompterScroll = useCallback(() => {
    setIsTeleprompterScrolling((prev) => {
      if (!prev && teleprompterScript.trim().length === 0) {
        return false;
      }
      return !prev;
    });
  }, [teleprompterScript]);

  const handleResetTeleprompterScroll = useCallback(() => {
    teleprompterFractionRef.current = 0;
    if (panelScrollRef.current) {
      panelScrollRef.current.scrollTop = 0;
    }
    if (overlayScrollRef.current) {
      overlayScrollRef.current.scrollTop = 0;
    }
  }, []);

  const handleTeleprompterSpeedChange = useCallback((nextSpeed: number) => {
    setTeleprompterSpeed(clampTeleprompterSpeed(nextSpeed));
  }, []);

  const handleTeleprompterDisplayModeChange = useCallback(
    (nextMode: TeleprompterDisplayMode) => {
      teleprompterFractionRef.current = 0;
      setTeleprompterDisplayMode(nextMode);
    },
    []
  );

  const handleTabChange = useCallback(
    (nextTab: WebcamStudioTab) => {
      if (nextTab === activeTab) {
        return;
      }
      if (nextTab === "interview") {
        setIsTeleprompterScrolling(false);
        stopCamera();
      }
      setActiveTab(nextTab);
    },
    [activeTab, stopCamera]
  );

  useEffect(() => {
    if (isTeleprompterScrolling && teleprompterScript.trim().length === 0) {
      setIsTeleprompterScrolling(false);
    }
  }, [isTeleprompterScrolling, teleprompterScript]);

  useEffect(() => {
    const cancelPendingFrame = () => {
      if (
        teleprompterRafRef.current !== null &&
        typeof cancelAnimationFrame === "function"
      ) {
        cancelAnimationFrame(teleprompterRafRef.current);
      }
      teleprompterRafRef.current = null;
    };

    const shouldScroll =
      activeTab === "studio" &&
      teleprompterOpen &&
      isTeleprompterScrolling &&
      teleprompterScript.trim().length > 0;

    if (!shouldScroll || typeof requestAnimationFrame !== "function") {
      cancelPendingFrame();
      return;
    }

    let cancelled = false;
    let lastTimestamp: number | null = null;

    const step = (timestamp: number) => {
      if (cancelled || !mountedRef.current) {
        return;
      }

      const activeEl =
        teleprompterDisplayMode === "overlay"
          ? overlayScrollRef.current
          : panelScrollRef.current;

      if (lastTimestamp !== null && activeEl) {
        const deltaMs = timestamp - lastTimestamp;
        const deltaPx = computeScrollDeltaPx(
          teleprompterSpeedRef.current,
          deltaMs
        );
        teleprompterFractionRef.current += deltaPx;
        const wholePx = Math.floor(teleprompterFractionRef.current);

        if (wholePx >= 1) {
          teleprompterFractionRef.current -= wholePx;
          if (activeEl.clientHeight > 0) {
            const maxTop = Math.max(
              0,
              activeEl.scrollHeight - activeEl.clientHeight
            );
            activeEl.scrollTop = Math.min(maxTop, activeEl.scrollTop + wholePx);
          } else {
            activeEl.scrollTop += wholePx;
          }
        }

        if (
          activeEl.clientHeight > 0 &&
          activeEl.scrollTop + activeEl.clientHeight >= activeEl.scrollHeight
        ) {
          teleprompterRafRef.current = null;
          setIsTeleprompterScrolling(false);
          return;
        }
      }

      lastTimestamp = timestamp;
      teleprompterRafRef.current = requestAnimationFrame(step);
    };

    teleprompterRafRef.current = requestAnimationFrame(step);

    return () => {
      cancelled = true;
      cancelPendingFrame();
    };
  }, [
    activeTab,
    isTeleprompterScrolling,
    teleprompterDisplayMode,
    teleprompterOpen,
    teleprompterScript,
  ]);

  const isActive = status === "active";
  const isStarting = status === "starting";
  const isCountingDown = countdownRemaining !== null;
  const alertMessage = status === "error" ? errorMessage : recordingError;
  const showOverlayTeleprompter =
    teleprompterOpen &&
    teleprompterDisplayMode === "overlay" &&
    teleprompterScript.trim().length > 0;

  return (
    <section className="space-y-4">
      <div className="bento-tile bento-peach space-y-4 p-3.5 sm:p-5">
        {/* Studio Header */}
        <div>
          {/* 2-Tab Studio Bar */}
          <div
            role="tablist"
            aria-label="Chế độ phòng luyện"
            className={`flex gap-1 overflow-x-auto rounded-xl border border-[var(--w-peach-line)] bg-[var(--surface)]/65 p-1 no-scrollbar sm:inline-grid sm:grid-cols-2 ${
              activeTab === "studio" ? "mb-4" : ""
            }`}
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "studio"}
              onClick={() => handleTabChange("studio")}
              className={`inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === "studio"
                  ? "border border-transparent bg-[var(--w-peach-ink)] text-[var(--w-peach-bg)] shadow-xs"
                  : "border border-transparent text-[var(--w-peach-muted)] hover:text-[var(--w-peach-ink)]"
              }`}
            >
              <Camera className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
              <span>Camera &amp; Thuyết trình</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "interview"}
              onClick={() => handleTabChange("interview")}
              className={`inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === "interview"
                  ? "border border-transparent bg-[var(--w-peach-ink)] text-[var(--w-peach-bg)] shadow-xs"
                  : "border border-transparent text-[var(--w-peach-muted)] hover:text-[var(--w-peach-ink)]"
              }`}
            >
              <MessageSquareText
                className="h-3.5 w-3.5 shrink-0"
                strokeWidth={1.7}
              />
              <span>Ôn Phản biện &amp; Phỏng vấn</span>
            </button>
          </div>

          {activeTab === "studio" && (
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--w-peach-line)] bg-[var(--surface)]/80 text-[var(--w-peach-ink)]">
                  <Camera className="h-5 w-5" strokeWidth={1.7} />
                </div>
                <div className="min-w-0">
                  <h1 className="font-editorial text-lg font-semibold tracking-tight text-[var(--w-peach-ink)]">
                    Webcam
                  </h1>
                  <p className="text-xs text-[var(--w-peach-muted)]">
                    Kiểm tra khung hình, lật gương, bật lưới căn khung, chụp ảnh hẹn giờ và quay video.
                  </p>
                </div>
              </div>

              <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
                {isActive ? (
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="ui-btn-outline h-10 border-[var(--w-peach-line)] px-3.5 text-xs sm:h-9"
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
                    className="ui-btn-primary h-10 px-3.5 text-xs sm:h-9"
                  >
                    {isStarting ? (
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
                    ) : (
                      <Camera className="h-4 w-4" strokeWidth={1.7} />
                    )}
                    <span>{isStarting ? "Đang bật..." : "Bật camera"}</span>
                  </button>
                )}

                <div
                  role="group"
                  aria-label="Hẹn giờ chụp ảnh"
                  className="inline-flex h-10 w-full items-center justify-between rounded-lg border border-[var(--w-peach-line)] bg-[var(--surface)]/65 p-0.5 sm:h-9 sm:w-auto sm:justify-start"
                >
                  {COUNTDOWN_OPTIONS.map((seconds) => {
                    const selected = countdownPreset === seconds;
                    return (
                      <button
                        key={seconds}
                        type="button"
                        aria-pressed={selected}
                        disabled={isCountingDown || isRecording || isPreparingRecording}
                        onClick={() => setCountdownPreset(seconds)}
                        className={
                          selected
                            ? "h-8 flex-1 rounded-md border border-transparent bg-[var(--w-peach-ink)] px-2.5 text-xs font-medium text-[var(--w-peach-bg)] shadow-xs transition-colors sm:h-7.5 sm:flex-initial"
                            : "h-8 flex-1 rounded-md border border-transparent px-2.5 text-xs font-medium text-[var(--w-peach-muted)] transition-colors hover:text-[var(--w-peach-ink)] disabled:opacity-45 sm:h-7.5 sm:flex-initial"
                        }
                      >
                        {seconds}s
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={handleCaptureSnapshot}
                  disabled={
                    !isActive || isCountingDown || isRecording || isPreparingRecording
                  }
                  className="ui-btn-outline h-10 border-[var(--w-peach-line)] px-3.5 text-xs sm:h-9"
                >
                  <Download className="h-4 w-4" strokeWidth={1.7} />
                  <span>Chụp ảnh</span>
                </button>

                {isRecording ? (
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="ui-btn-primary h-10 px-3.5 text-xs sm:h-9"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" strokeWidth={1.7} />
                    <span>Dừng &amp; lưu</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      void startRecording();
                    }}
                    disabled={!isActive || isCountingDown || isPreparingRecording}
                    className="ui-btn-outline h-10 border-[var(--w-peach-line)] px-3.5 text-xs sm:h-9"
                  >
                    {isPreparingRecording ? (
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
                    ) : (
                      <Video className="h-4 w-4" strokeWidth={1.7} />
                    )}
                    <span>
                      {isPreparingRecording ? "Đang chuẩn bị..." : "Quay video"}
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div>
          {activeTab === "studio" ? (
            <>
        {/* Viewfinder */}
        <div className="relative aspect-[3/4] w-full overflow-hidden rounded-[18px] border border-[var(--w-peach-line)] bg-[#0f1014] sm:aspect-video">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            aria-hidden={!isActive}
            style={{ transform: getFlipTransform(flipH, flipV) }}
            className={
              isActive
                ? "h-full w-full bg-[#0f1014] object-cover"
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

          {isActive && isRecording && (
            <div className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-2 rounded-full border border-zinc-700 bg-zinc-950/85 px-3 py-1 text-xs font-medium text-zinc-50">
              <span
                aria-hidden="true"
                className="h-2 w-2 animate-pulse rounded-full bg-red-500"
              />
              <span>Đang quay</span>
              <span className="font-mono tabular-nums text-zinc-200">
                {formatDuration(recordingSeconds)} /{" "}
                {formatDuration(MAX_RECORDING_SECONDS)}
              </span>
            </div>
          )}

          {showOverlayTeleprompter && (
            <div
              ref={overlayScrollRef}
              data-testid="teleprompter-overlay"
              className={`absolute inset-x-3 z-10 mx-auto max-h-28 max-w-lg overflow-y-auto rounded-lg border border-zinc-700/80 bg-zinc-950/75 px-3.5 py-2.5 text-zinc-50 backdrop-blur-[1px] sm:max-h-32 ${
                isActive && isRecording ? "top-12" : "top-3"
              }`}
            >
              <div
                data-testid="teleprompter-overlay-text"
                style={{ transform: teleprompterMirror ? "scaleX(-1)" : "none" }}
                className={`whitespace-pre-wrap ${getTeleprompterTextClass(
                  teleprompterFontSize
                )}`}
              >
                {teleprompterScript}
              </div>
            </div>
          )}

          {isActive && isCountingDown && (
            <div
              aria-live="polite"
              className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-zinc-950/60"
            >
              <div className="flex h-24 w-24 items-center justify-center rounded-full border border-zinc-600 bg-zinc-950/90 text-5xl font-semibold tabular-nums text-zinc-50">
                {countdownRemaining}
              </div>
              <button
                type="button"
                onClick={abortActiveCountdown}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-600 bg-zinc-900 px-3 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-800"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Hủy</span>
              </button>
            </div>
          )}

          {!isActive && (
            <div className="flex h-full w-full flex-col items-center justify-center px-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-zinc-800 bg-zinc-900 text-zinc-300">
                {isStarting ? (
                  <Loader2 className="h-5 w-5 animate-spin" strokeWidth={1.7} />
                ) : (
                  <Video className="h-5 w-5" strokeWidth={1.7} />
                )}
              </div>
              <p className="mt-3 text-sm font-medium text-zinc-100">
                {isStarting
                  ? "Đang kết nối với camera..."
                  : "Camera đang tắt"}
              </p>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-zinc-400">
                {isStarting
                  ? "Hãy xác nhận quyền truy cập camera trên trình duyệt nếu được hỏi."
                  : 'Nhấn "Bật camera" để bắt đầu xem khung hình. Camera sẽ tự ngắt ngay khi bạn chuyển tab.'}
              </p>
            </div>
          )}
        </div>

        {/* Error banner */}
        {alertMessage && (
          <div
            role="alert"
            className="mt-3 flex items-start gap-2.5 rounded-lg border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-3.5 py-2.5 text-xs text-[var(--status-err)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.7} />
            <span>{alertMessage}</span>
          </div>
        )}

        {/* Controls bar */}
        <div className="mt-4 flex flex-col gap-3 border-t border-[var(--w-peach-line)]/50 pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={flipH}
              onClick={() => {
                const next = !flipH;
                flipHRef.current = next;
                setFlipH(next);
              }}
              className={
                flipH
                  ? "ui-btn-primary h-9 px-3 text-xs sm:h-8"
                  : "ui-btn-outline h-9 px-3 text-xs sm:h-8"
              }
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Lật ngang</span>
            </button>

            <button
              type="button"
              aria-pressed={flipV}
              onClick={() => {
                const next = !flipV;
                flipVRef.current = next;
                setFlipV(next);
              }}
              className={
                flipV
                  ? "ui-btn-primary h-9 px-3 text-xs sm:h-8"
                  : "ui-btn-outline h-9 px-3 text-xs sm:h-8"
              }
            >
              <FlipVertical2 className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Lật dọc</span>
            </button>

            <button
              type="button"
              aria-pressed={facingMode === "environment"}
              disabled={
                isStarting ||
                isCountingDown ||
                isRecording ||
                isPreparingRecording
              }
              onClick={handleToggleFacingMode}
              className="ui-btn-outline h-9 px-3 text-xs sm:h-8"
            >
              <SwitchCamera className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Đổi camera</span>
            </button>

            <button
              type="button"
              aria-pressed={showGrid}
              onClick={() => setShowGrid((prev) => !prev)}
              className={
                showGrid
                  ? "ui-btn-primary h-9 px-3 text-xs sm:h-8"
                  : "ui-btn-outline h-9 px-3 text-xs sm:h-8"
              }
            >
              <Grid3x3 className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Lưới căn khung</span>
            </button>

            <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl border border-[var(--w-peach-line)] bg-[var(--surface)]/90 px-3 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface)] sm:h-8">
              <input
                type="checkbox"
                checked={recordWithAudio}
                disabled={isRecording || isPreparingRecording}
                onChange={(e) => {
                  setRecordWithAudio(e.target.checked);
                  setRecordingError(null);
                }}
                className="h-3.5 w-3.5 rounded border-[var(--border-strong)] accent-zinc-900 dark:accent-zinc-100"
              />
              <Mic
                className="h-3.5 w-3.5 text-[var(--text-muted)]"
                strokeWidth={1.7}
              />
              <span>Thu âm micro</span>
            </label>

            <button
              type="button"
              aria-expanded={teleprompterOpen}
              onClick={handleToggleTeleprompter}
              className={
                teleprompterOpen
                  ? "ui-btn-primary h-9 px-3 text-xs sm:h-8"
                  : "ui-btn-outline h-9 border-[var(--w-peach-line)] px-3 text-xs sm:h-8"
              }
            >
              <ScrollText className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Máy nhắc chữ &amp; Bấm giờ</span>
            </button>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
            {devices.length > 1 && (
              <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2">
                <label
                  htmlFor="webcam-device-select"
                  className="text-xs font-medium text-[var(--w-peach-muted)]"
                >
                  Thiết bị
                </label>
                <select
                  id="webcam-device-select"
                  value={selectedDeviceId}
                  onChange={(e) => handleDeviceChange(e.target.value)}
                  className="ui-input h-9 w-full border-[var(--w-peach-line)] px-2.5 text-xs sm:h-8 sm:w-auto sm:min-w-[180px]"
                >
                  {devices.map((device) => (
                    <option key={device.deviceId} value={device.deviceId}>
                      {device.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {lastSavedName && (
              <span className="truncate text-xs text-[var(--w-peach-muted)]">
                Đã lưu {lastSavedName}
              </span>
            )}
          </div>
        </div>

        {teleprompterOpen && (
          <div className="mt-4 rounded-[18px] border border-[var(--w-peach-line)] bg-[var(--surface)] p-3.5 text-[var(--text)] sm:p-4">
            <TeleprompterPanel
              script={teleprompterScript}
              onScriptChange={setTeleprompterScript}
              isScrolling={isTeleprompterScrolling}
              onToggleScrolling={handleToggleTeleprompterScroll}
              onResetScroll={handleResetTeleprompterScroll}
              speed={teleprompterSpeed}
              onSpeedChange={handleTeleprompterSpeedChange}
              fontSize={teleprompterFontSize}
              onFontSizeChange={setTeleprompterFontSize}
              mirrorText={teleprompterMirror}
              onToggleMirrorText={() => setTeleprompterMirror((prev) => !prev)}
              displayMode={teleprompterDisplayMode}
              onDisplayModeChange={handleTeleprompterDisplayModeChange}
              panelScrollRef={panelScrollRef}
              onClose={handleCloseTeleprompter}
            />
          </div>
        )}
            </>
          ) : (
            <div className="rounded-[18px] border border-[var(--w-peach-line)] bg-[var(--surface)] p-3.5 text-[var(--text)] sm:p-4">
              <InterviewPrepPanel />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
