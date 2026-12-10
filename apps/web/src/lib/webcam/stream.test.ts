import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_RECORDING_SECONDS,
  captureFlippedFrameToDataUrl,
  getFlipTransform,
  selectSupportedWebmMimeType,
  startFlippedVideoRecording,
  stopMediaStream,
} from "./stream";

describe("getFlipTransform", () => {
  it("returns horizontal mirror transform by default (true, false)", () => {
    expect(getFlipTransform(true, false)).toBe("scaleX(-1) scaleY(1)");
  });

  it("returns both axes flipped when (true, true)", () => {
    expect(getFlipTransform(true, true)).toBe("scaleX(-1) scaleY(-1)");
  });

  it("returns identity transform when (false, false)", () => {
    expect(getFlipTransform(false, false)).toBe("scaleX(1) scaleY(1)");
  });

  it("returns vertical flip transform when (false, true)", () => {
    expect(getFlipTransform(false, true)).toBe("scaleX(1) scaleY(-1)");
  });
});

describe("stopMediaStream", () => {
  it("invokes stop() exactly once on every track", () => {
    const trackA = { stop: vi.fn() };
    const trackB = { stop: vi.fn() };
    const stream = {
      getTracks: () => [trackA, trackB],
    };

    stopMediaStream(stream);

    expect(trackA.stop).toHaveBeenCalledTimes(1);
    expect(trackB.stop).toHaveBeenCalledTimes(1);
  });

  it("tolerates null and undefined streams", () => {
    expect(() => stopMediaStream(null)).not.toThrow();
    expect(() => stopMediaStream(undefined)).not.toThrow();
  });
});

describe("captureFlippedFrameToDataUrl", () => {
  it("returns null when video has zero dimensions", () => {
    const video = { videoWidth: 0, videoHeight: 0 } as HTMLVideoElement;
    expect(captureFlippedFrameToDataUrl(video, true, false)).toBeNull();
  });

  it("draws flipped frame onto canvas and returns png data url", () => {
    const drawImage = vi.fn();
    const save = vi.fn();
    const restore = vi.fn();
    const translate = vi.fn();
    const scale = vi.fn();
    const toDataURL = vi.fn(() => "data:image/png;base64,abc");

    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ({
        save,
        restore,
        translate,
        scale,
        drawImage,
      })),
      toDataURL,
    } as unknown as HTMLCanvasElement;

    const createElementSpy = vi
      .spyOn(document, "createElement")
      .mockReturnValue(mockCanvas);

    const video = { videoWidth: 640, videoHeight: 480 } as HTMLVideoElement;

    const result = captureFlippedFrameToDataUrl(video, true, false);

    expect(result).toBe("data:image/png;base64,abc");
    expect(mockCanvas.width).toBe(640);
    expect(mockCanvas.height).toBe(480);
    expect(translate).toHaveBeenCalledWith(640, 0);
    expect(scale).toHaveBeenCalledWith(-1, 1);
    expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 640, 480);
    expect(toDataURL).toHaveBeenCalledWith("image/png");

    createElementSpy.mockRestore();
  });
});

describe("MAX_RECORDING_SECONDS", () => {
  it("equals 300 seconds (5 minutes)", () => {
    expect(MAX_RECORDING_SECONDS).toBe(300);
  });
});

describe("selectSupportedWebmMimeType", () => {
  it("checks WebM codecs in priority order and returns the first supported one", () => {
    const isTypeSupported = vi.fn(
      (mime: string) => mime === "video/webm;codecs=vp8,opus"
    );

    const selected = selectSupportedWebmMimeType({ isTypeSupported });

    expect(selected).toBe("video/webm;codecs=vp8,opus");
    expect(isTypeSupported.mock.calls.map((c) => c[0])).toEqual([
      "video/webm;codecs=vp9,opus",
      "video/webm;codecs=vp8,opus",
    ]);
  });

  it("checks all 5 candidates down to plain video/webm", () => {
    const isTypeSupported = vi.fn((mime: string) => mime === "video/webm");

    const selected = selectSupportedWebmMimeType({ isTypeSupported });

    expect(selected).toBe("video/webm");
    expect(isTypeSupported.mock.calls.map((c) => c[0])).toEqual([
      "video/webm;codecs=vp9,opus",
      "video/webm;codecs=vp8,opus",
      "video/webm;codecs=vp9",
      "video/webm;codecs=vp8",
      "video/webm",
    ]);
  });

  it("returns null when no codec is supported, ctor is null, or isTypeSupported throws", () => {
    expect(selectSupportedWebmMimeType(null)).toBeNull();
    expect(
      selectSupportedWebmMimeType({ isTypeSupported: () => false })
    ).toBeNull();
    expect(
      selectSupportedWebmMimeType({
        isTypeSupported: () => {
          throw new Error("boom");
        },
      })
    ).toBeNull();
  });
});

describe("startFlippedVideoRecording", () => {
  const originalMediaRecorder = globalThis.MediaRecorder;
  const originalMediaStream = globalThis.MediaStream;
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCancelRaf = globalThis.cancelAnimationFrame;

  afterEach(() => {
    globalThis.MediaRecorder = originalMediaRecorder;
    globalThis.MediaStream = originalMediaStream;
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCancelRaf;
    vi.restoreAllMocks();
  });

  function setupRecordingEnv(options?: {
    videoWidth?: number;
    videoHeight?: number;
    supportedMime?: string | null;
    hasCaptureStream?: boolean;
  }) {
    const videoWidth = options?.videoWidth ?? 1920;
    const videoHeight = options?.videoHeight ?? 1080;
    const supportedMime =
      options && "supportedMime" in options
        ? options.supportedMime
        : "video/webm;codecs=vp9,opus";
    const hasCaptureStream = options?.hasCaptureStream ?? true;

    const canvasTrack = { kind: "video", stop: vi.fn() };
    const canvasStream = {
      getTracks: () => [canvasTrack],
      getVideoTracks: () => [canvasTrack],
      getAudioTracks: () => [],
    } as unknown as MediaStream;

    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      drawImage: vi.fn(),
    };

    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ctx),
      ...(hasCaptureStream
        ? { captureStream: vi.fn(() => canvasStream) }
        : {}),
    } as unknown as HTMLCanvasElement & {
      captureStream?: ReturnType<typeof vi.fn>;
    };

    const createElementOrig = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      if (tagName.toLowerCase() === "canvas") {
        return mockCanvas as unknown as HTMLElement;
      }
      return createElementOrig(tagName);
    });

    const rafCallbacks = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;
    const cancelAnimationFrameMock = vi.fn((id: number) => {
      rafCallbacks.delete(id);
    });
    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    globalThis.cancelAnimationFrame = cancelAnimationFrameMock;

    const recorders: Array<{
      stream: MediaStream;
      options: MediaRecorderOptions | undefined;
      state: string;
      mimeType: string;
      start: ReturnType<typeof vi.fn>;
      stop: ReturnType<typeof vi.fn>;
      ondataavailable: ((ev: BlobEvent) => void) | null;
      onstop: (() => void) | null;
      onerror: ((ev: Event) => void) | null;
    }> = [];

    class MockMediaRecorder {
      static isTypeSupported = vi.fn(
        (mime: string) => supportedMime !== null && mime === supportedMime
      );
      stream: MediaStream;
      options: MediaRecorderOptions | undefined;
      state = "inactive";
      mimeType: string;
      ondataavailable: ((ev: BlobEvent) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: ((ev: Event) => void) | null = null;
      start = vi.fn(() => {
        this.state = "recording";
      });
      stop = vi.fn(() => {
        this.state = "inactive";
      });

      constructor(stream: MediaStream, recOptions?: MediaRecorderOptions) {
        this.stream = stream;
        this.options = recOptions;
        this.mimeType = recOptions?.mimeType ?? "video/webm";
        recorders.push(this);
      }
    }

    class MockMediaStream {
      private tracks: MediaStreamTrack[];
      constructor(tracks: MediaStreamTrack[] = []) {
        this.tracks = tracks;
      }
      getTracks() {
        return this.tracks;
      }
      getVideoTracks() {
        return this.tracks.filter((t) => t.kind === "video");
      }
      getAudioTracks() {
        return this.tracks.filter((t) => t.kind === "audio");
      }
    }

    globalThis.MediaRecorder =
      MockMediaRecorder as unknown as typeof MediaRecorder;
    globalThis.MediaStream = MockMediaStream as unknown as typeof MediaStream;

    const video = { videoWidth, videoHeight } as HTMLVideoElement;

    return {
      video,
      mockCanvas,
      ctx,
      canvasTrack,
      rafCallbacks,
      cancelAnimationFrameMock,
      getRecorder: () => recorders[recorders.length - 1] ?? null,
      flushNextRaf: () => {
        const firstEntry = rafCallbacks.entries().next();
        if (!firstEntry.done) {
          const [id, cb] = firstEntry.value;
          rafCallbacks.delete(id);
          cb(performance.now());
        }
      },
    };
  }

  it("calls onError with jargon-free Vietnamese message when MediaRecorder is unavailable", () => {
    // @ts-expect-error simulating unsupported browser
    globalThis.MediaRecorder = undefined;
    const onComplete = vi.fn();
    const onError = vi.fn();
    const video = { videoWidth: 640, videoHeight: 480 } as HTMLVideoElement;

    const controller = startFlippedVideoRecording({
      video,
      getFlip: () => ({ flipH: true, flipV: false }),
      onComplete,
      onError,
    });

    expect(onError).toHaveBeenCalledTimes(1);
    const msg = onError.mock.calls[0][0] as string;
    expect(msg).toMatch(/không hỗ trợ quay video/i);
    expect(msg).not.toMatch(/MediaRecorder|captureStream|Blob|WebRTC|Canvas|rAF/i);
    expect(onComplete).not.toHaveBeenCalled();
    expect(() => controller.stop()).not.toThrow();
    expect(() => controller.abort()).not.toThrow();
  });

  it("calls onError when no WebM codec is supported", () => {
    setupRecordingEnv({ supportedMime: null });
    const onError = vi.fn();
    const onComplete = vi.fn();
    const video = { videoWidth: 640, videoHeight: 480 } as HTMLVideoElement;

    startFlippedVideoRecording({
      video,
      getFlip: () => ({ flipH: true, flipV: false }),
      onComplete,
      onError,
    });

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0]).not.toMatch(
      /MediaRecorder|captureStream|Blob|WebRTC|Canvas|rAF/i
    );
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("calls onError when video dimensions are zero", () => {
    setupRecordingEnv({ videoWidth: 0, videoHeight: 0 });
    const onError = vi.fn();
    const video = { videoWidth: 0, videoHeight: 0 } as HTMLVideoElement;

    startFlippedVideoRecording({
      video,
      getFlip: () => ({ flipH: true, flipV: false }),
      onComplete: vi.fn(),
      onError,
    });

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0]).not.toMatch(
      /MediaRecorder|captureStream|Blob|WebRTC|Canvas|rAF/i
    );
  });

  it("calls onError when canvas.captureStream is missing", () => {
    const env = setupRecordingEnv({ hasCaptureStream: false });
    const onError = vi.fn();

    startFlippedVideoRecording({
      video: env.video,
      getFlip: () => ({ flipH: true, flipV: false }),
      onComplete: vi.fn(),
      onError,
    });

    expect(onError).toHaveBeenCalledTimes(1);
    expect(env.mockCanvas.width).toBe(0);
    expect(env.mockCanvas.height).toBe(0);
  });

  it("scales canvas proportionally to <= 1280x720 (landscape and portrait) and tracks live flip in rAF loop", () => {
    const portraitEnv = setupRecordingEnv({
      videoWidth: 1080,
      videoHeight: 1920,
    });
    const portraitCtrl = startFlippedVideoRecording({
      video: portraitEnv.video,
      getFlip: () => ({ flipH: false, flipV: false }),
      onComplete: vi.fn(),
      onError: vi.fn(),
    });
    expect(portraitEnv.mockCanvas.width).toBe(405);
    expect(portraitEnv.mockCanvas.height).toBe(720);
    portraitCtrl.abort();

    const env = setupRecordingEnv({ videoWidth: 1920, videoHeight: 1080 });
    let flip = { flipH: true, flipV: false };
    const audioTrack = { kind: "audio", stop: vi.fn() };
    const audioStream = {
      getTracks: () => [audioTrack],
      getAudioTracks: () => [audioTrack],
    } as unknown as MediaStream;

    const controller = startFlippedVideoRecording({
      video: env.video,
      getFlip: () => flip,
      audioStream,
      onComplete: vi.fn(),
      onError: vi.fn(),
    });

    expect(env.mockCanvas.width).toBe(1280);
    expect(env.mockCanvas.height).toBe(720);
    expect(env.mockCanvas.captureStream).toHaveBeenCalledWith(30);
    expect(env.ctx.translate).toHaveBeenNthCalledWith(1, 1280, 0);
    expect(env.ctx.scale).toHaveBeenNthCalledWith(1, -1, 1);

    const recorder = env.getRecorder();
    expect(recorder).not.toBeNull();
    expect(recorder!.start).toHaveBeenCalledTimes(1);
    expect(recorder!.stream.getTracks()).toEqual([env.canvasTrack, audioTrack]);

    // Change flip mid-recording and advance next animation frame
    flip = { flipH: false, flipV: true };
    env.flushNextRaf();
    expect(env.ctx.translate).toHaveBeenLastCalledWith(0, 720);
    expect(env.ctx.scale).toHaveBeenLastCalledWith(1, -1);

    controller.abort();
  });

  it("stop() delivers accumulated Blob via onComplete, cancels rAF, stops canvas tracks, and resets canvas", () => {
    const env = setupRecordingEnv({ videoWidth: 1280, videoHeight: 720 });
    const onComplete = vi.fn();
    const onError = vi.fn();

    const controller = startFlippedVideoRecording({
      video: env.video,
      getFlip: () => ({ flipH: true, flipV: false }),
      onComplete,
      onError,
    });

    const recorder = env.getRecorder()!;
    recorder.ondataavailable?.({
      data: new Blob(["chunk-1"], { type: "video/webm" }),
    } as BlobEvent);

    controller.stop();

    expect(env.cancelAnimationFrameMock).toHaveBeenCalled();
    expect(env.canvasTrack.stop).toHaveBeenCalledTimes(1);
    expect(recorder.stop).toHaveBeenCalledTimes(1);

    recorder.onstop?.();

    expect(onComplete).toHaveBeenCalledTimes(1);
    const [blob, mime] = onComplete.mock.calls[0];
    expect(blob).toBeInstanceOf(Blob);
    expect((blob as Blob).size).toBeGreaterThan(0);
    expect(mime).toBe("video/webm;codecs=vp9,opus");
    expect(env.mockCanvas.width).toBe(0);
    expect(env.mockCanvas.height).toBe(0);
    expect(onError).not.toHaveBeenCalled();
  });

  it("abort() discards chunks, prevents onComplete even if onstop fires, cancels rAF, stops canvas tracks, and resets canvas", () => {
    const env = setupRecordingEnv({ videoWidth: 1280, videoHeight: 720 });
    const onComplete = vi.fn();
    const onError = vi.fn();

    const controller = startFlippedVideoRecording({
      video: env.video,
      getFlip: () => ({ flipH: true, flipV: false }),
      onComplete,
      onError,
    });

    const recorder = env.getRecorder()!;
    recorder.ondataavailable?.({
      data: new Blob(["secret-chunk"], { type: "video/webm" }),
    } as BlobEvent);
    recorder.stop.mockImplementation(() => {
      recorder.state = "inactive";
      recorder.onstop?.();
    });

    controller.abort();

    expect(env.cancelAnimationFrameMock).toHaveBeenCalled();
    expect(env.canvasTrack.stop).toHaveBeenCalledTimes(1);
    expect(recorder.stop).toHaveBeenCalledTimes(1);
    expect(env.mockCanvas.width).toBe(0);
    expect(env.mockCanvas.height).toBe(0);
    expect(onComplete).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("cleans up resources and reports Vietnamese error on recorder onerror", () => {
    const env = setupRecordingEnv({ videoWidth: 1280, videoHeight: 720 });
    const onComplete = vi.fn();
    const onError = vi.fn();

    startFlippedVideoRecording({
      video: env.video,
      getFlip: () => ({ flipH: true, flipV: false }),
      onComplete,
      onError,
    });

    const recorder = env.getRecorder()!;
    recorder.onerror?.(new Event("error"));

    expect(env.cancelAnimationFrameMock).toHaveBeenCalled();
    expect(env.canvasTrack.stop).toHaveBeenCalledTimes(1);
    expect(env.mockCanvas.width).toBe(0);
    expect(env.mockCanvas.height).toBe(0);
    expect(onComplete).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0]).not.toMatch(
      /MediaRecorder|captureStream|Blob|WebRTC|Canvas|rAF/i
    );
  });
});
