export interface StoppableTrack {
  stop(): void;
}

export interface StoppableStream {
  getTracks(): Array<StoppableTrack>;
}

export interface FlippedRecorderController {
  stop: () => void;
  abort: () => void;
}

export const MAX_RECORDING_SECONDS = 300;

const MAX_RECORDING_WIDTH = 1280;
const MAX_RECORDING_HEIGHT = 720;
const RECORDING_FRAME_RATE = 30;
const RECORDING_TIMESLICE_MS = 1000;

const WEBM_MIME_CANDIDATES = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8",
  "video/webm",
] as const;

type CaptureCanvasElement = HTMLCanvasElement & {
  captureStream?: (frameRate?: number) => MediaStream;
};

function drawFlippedVideoFrame(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  width: number,
  height: number,
  flipH: boolean,
  flipV: boolean
): void {
  ctx.save();
  ctx.translate(flipH ? width : 0, flipV ? height : 0);
  ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  ctx.drawImage(video, 0, 0, width, height);
  ctx.restore();
}

/**
 * Returns the CSS transform string for horizontal/vertical mirror flipping.
 */
export function getFlipTransform(flipH: boolean, flipV: boolean): string {
  const scaleX = flipH ? -1 : 1;
  const scaleY = flipV ? -1 : 1;
  return `scaleX(${scaleX}) scaleY(${scaleY})`;
}

/**
 * Stops every track in a MediaStream-like object so hardware camera LEDs turn off immediately.
 */
export function stopMediaStream(stream: StoppableStream | null | undefined): void {
  if (!stream) {
    return;
  }

  const tracks = stream.getTracks();
  for (const track of tracks) {
    try {
      track.stop();
    } catch {
      // Ignore individual track stop errors so remaining tracks still stop.
    }
  }
}

/**
 * Captures the current video frame onto an offscreen canvas with the active flip state
 * and returns a PNG data URL, or null if video dimensions or canvas context are unavailable.
 */
export function captureFlippedFrameToDataUrl(
  video: HTMLVideoElement,
  flipH: boolean,
  flipV: boolean
): string | null {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return null;
  }

  drawFlippedVideoFrame(ctx, video, width, height, flipH, flipV);

  return canvas.toDataURL("image/png");
}

/**
 * Selects the best supported WebM MIME type for recording in priority order.
 */
export function selectSupportedWebmMimeType(
  recorderCtor?: Pick<typeof MediaRecorder, "isTypeSupported"> | null
): string | null {
  const ctor =
    recorderCtor === undefined
      ? typeof MediaRecorder !== "undefined"
        ? MediaRecorder
        : null
      : recorderCtor;

  if (!ctor || typeof ctor.isTypeSupported !== "function") {
    return null;
  }

  for (const mime of WEBM_MIME_CANDIDATES) {
    try {
      if (ctor.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Treat probing errors as unsupported and continue to next candidate.
    }
  }

  return null;
}

/**
 * Records a mirrored/flipped video stream onto an offscreen canvas capped at 1280x720
 * and encodes it as WebM using live flip transforms.
 */
export function startFlippedVideoRecording(params: {
  video: HTMLVideoElement;
  getFlip: () => { flipH: boolean; flipV: boolean };
  audioStream?: MediaStream | null;
  onComplete: (blob: Blob, mimeType: string) => void;
  onError: (message: string) => void;
}): FlippedRecorderController {
  const { video, getFlip, audioStream, onComplete, onError } = params;
  const noopController: FlippedRecorderController = {
    stop: () => {},
    abort: () => {},
  };

  if (typeof MediaRecorder === "undefined") {
    onError("Trình duyệt hiện tại không hỗ trợ quay video.");
    return noopController;
  }

  const mimeType = selectSupportedWebmMimeType();
  if (!mimeType) {
    onError("Trình duyệt hiện tại không hỗ trợ quay video.");
    return noopController;
  }

  const rawWidth = video.videoWidth;
  const rawHeight = video.videoHeight;
  if (
    !Number.isFinite(rawWidth) ||
    !Number.isFinite(rawHeight) ||
    rawWidth <= 0 ||
    rawHeight <= 0
  ) {
    onError("Camera chưa sẵn sàng khung hình để quay video. Hãy thử lại sau giây lát.");
    return noopController;
  }

  const canvas = document.createElement("canvas") as CaptureCanvasElement;
  if (typeof canvas.captureStream !== "function") {
    canvas.width = 0;
    canvas.height = 0;
    onError("Trình duyệt hiện tại không hỗ trợ quay video.");
    return noopController;
  }

  const scale = Math.min(
    1,
    MAX_RECORDING_WIDTH / rawWidth,
    MAX_RECORDING_HEIGHT / rawHeight
  );
  const targetWidth = Math.min(
    MAX_RECORDING_WIDTH,
    Math.max(1, Math.round(rawWidth * scale))
  );
  const targetHeight = Math.min(
    MAX_RECORDING_HEIGHT,
    Math.max(1, Math.round(rawHeight * scale))
  );
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    onError("Trình duyệt hiện tại không hỗ trợ quay video.");
    return noopController;
  }

  let rafId: number | null = null;
  let aborted = false;
  let completed = false;
  let errored = false;
  let stopRequested = false;
  let tracksStopped = false;
  let canvasStream: MediaStream | null = null;
  const chunks: BlobPart[] = [];

  const cleanupResources = () => {
    if (rafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (!tracksStopped && canvasStream) {
      tracksStopped = true;
      stopMediaStream(canvasStream);
    }
    canvas.width = 0;
    canvas.height = 0;
  };

  const drawCurrentFrame = () => {
    if (aborted || completed || errored || stopRequested) {
      return;
    }
    const { flipH, flipV } = getFlip();
    drawFlippedVideoFrame(ctx, video, targetWidth, targetHeight, flipH, flipV);
  };

  drawCurrentFrame();

  try {
    canvasStream = canvas.captureStream(RECORDING_FRAME_RATE);
  } catch {
    cleanupResources();
    onError("Trình duyệt hiện tại không hỗ trợ quay video.");
    return noopController;
  }

  const videoTracks =
    typeof canvasStream?.getVideoTracks === "function"
      ? canvasStream.getVideoTracks()
      : canvasStream?.getTracks?.() ?? [];
  const audioTracks =
    audioStream && typeof audioStream.getAudioTracks === "function"
      ? audioStream.getAudioTracks()
      : [];
  const combinedTracks = [...videoTracks, ...audioTracks];

  const recorderStream: MediaStream =
    typeof MediaStream === "function"
      ? new MediaStream(combinedTracks)
      : audioTracks.length === 0 && canvasStream
        ? canvasStream
        : ({
            getTracks: () => combinedTracks,
            getVideoTracks: () => videoTracks,
            getAudioTracks: () => audioTracks,
          } as unknown as MediaStream);

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(recorderStream, { mimeType });
  } catch {
    cleanupResources();
    onError("Không thể bắt đầu quay video trên trình duyệt này.");
    return noopController;
  }

  recorder.ondataavailable = (event: BlobEvent) => {
    if (aborted || errored) {
      return;
    }
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  recorder.onstop = () => {
    cleanupResources();
    if (aborted || completed || errored) {
      chunks.length = 0;
      return;
    }
    completed = true;
    const outputMime = recorder.mimeType || mimeType;
    const blob = new Blob(chunks, { type: outputMime });
    chunks.length = 0;
    onComplete(blob, outputMime);
  };

  recorder.onerror = () => {
    cleanupResources();
    chunks.length = 0;
    if (aborted || completed || errored) {
      return;
    }
    errored = true;
    onError("Quá trình quay video gặp sự cố. Vui lòng thử lại.");
  };

  try {
    recorder.start(RECORDING_TIMESLICE_MS);
  } catch {
    cleanupResources();
    chunks.length = 0;
    errored = true;
    onError("Không thể bắt đầu quay video. Vui lòng thử lại.");
    return noopController;
  }

  const scheduleNextFrame = () => {
    if (aborted || completed || errored || stopRequested) {
      return;
    }
    if (typeof requestAnimationFrame === "function") {
      rafId = requestAnimationFrame(() => {
        rafId = null;
        if (aborted || completed || errored || stopRequested) {
          return;
        }
        drawCurrentFrame();
        scheduleNextFrame();
      });
    }
  };

  scheduleNextFrame();

  return {
    stop: () => {
      if (aborted || completed || errored || stopRequested) {
        return;
      }
      stopRequested = true;
      if (rafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      try {
        if (recorder.state !== "inactive") {
          recorder.stop();
        }
      } catch {
        cleanupResources();
        chunks.length = 0;
        if (!completed && !errored && !aborted) {
          errored = true;
          onError("Không thể lưu đoạn video vừa quay. Vui lòng thử lại.");
        }
        return;
      }
      cleanupResources();
    },
    abort: () => {
      if (aborted) {
        return;
      }
      aborted = true;
      chunks.length = 0;
      cleanupResources();
      try {
        if (recorder.state !== "inactive") {
          recorder.stop();
        }
      } catch {
        // Ignore recorder stop errors during abort.
      }
    },
  };
}
