import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_RECORDING_SECONDS } from "@/lib/webcam/stream";
import { WebcamView } from "./webcam-view";

interface MockTrack {
  stop: ReturnType<typeof vi.fn>;
  getSettings?: () => { deviceId?: string };
}

function createMockStream(trackCount = 2, deviceId = "cam-1") {
  const tracks: MockTrack[] = Array.from({ length: trackCount }, () => ({
    stop: vi.fn(),
    getSettings: () => ({ deviceId }),
  }));
  const stream = {
    getTracks: () => tracks,
  } as unknown as MediaStream;
  return { stream, tracks };
}

describe("WebcamView", () => {
  const getUserMediaMock = vi.fn();
  const enumerateDevicesMock = vi.fn();
  const originalPlay = HTMLMediaElement.prototype.play;
  const originalMediaRecorder = globalThis.MediaRecorder;
  const originalMediaStream = globalThis.MediaStream;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  const originalGetContext = HTMLCanvasElement.prototype.getContext;
  const originalToDataURL = HTMLCanvasElement.prototype.toDataURL;
  const originalCaptureStream = (
    HTMLCanvasElement.prototype as HTMLCanvasElement & {
      captureStream?: (frameRate?: number) => MediaStream;
    }
  ).captureStream;

  beforeEach(() => {
    getUserMediaMock.mockReset();
    enumerateDevicesMock.mockReset();
    enumerateDevicesMock.mockResolvedValue([
      { kind: "videoinput", deviceId: "cam-1", label: "Camera 1" },
    ]);

    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: getUserMediaMock,
        enumerateDevices: enumerateDevicesMock,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    HTMLMediaElement.prototype.play = originalPlay;
    globalThis.MediaRecorder = originalMediaRecorder;
    globalThis.MediaStream = originalMediaStream;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    HTMLCanvasElement.prototype.getContext = originalGetContext;
    HTMLCanvasElement.prototype.toDataURL = originalToDataURL;
    (
      HTMLCanvasElement.prototype as HTMLCanvasElement & {
        captureStream?: (frameRate?: number) => MediaStream;
      }
    ).captureStream = originalCaptureStream;
  });

  it("does not auto-start camera on mount", () => {
    render(<WebcamView />);
    expect(getUserMediaMock).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: /Bật camera/i })
    ).toBeTruthy();
  });

  it("starts camera on click, toggles flips & grid, and stops all tracks on unmount", async () => {
    const { stream, tracks } = createMockStream(2);
    getUserMediaMock.mockResolvedValue(stream);

    const { container, unmount } = render(<WebcamView />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });

    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: /Tắt camera/i })
    ).toBeTruthy();

    const video = container.querySelector("video") as HTMLVideoElement;
    expect(video).toBeTruthy();
    expect(video.style.transform).toBe("scaleX(-1) scaleY(1)");

    const flipHButton = screen.getByRole("button", { name: /Lật ngang/i });
    fireEvent.click(flipHButton);
    expect(video.style.transform).toBe("scaleX(1) scaleY(1)");

    const flipVButton = screen.getByRole("button", { name: /Lật dọc/i });
    fireEvent.click(flipVButton);
    expect(video.style.transform).toBe("scaleX(1) scaleY(-1)");

    const gridButton = screen.getByRole("button", { name: /Lưới căn khung/i });
    expect(gridButton.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(gridButton);
    expect(gridButton.getAttribute("aria-pressed")).toBe("true");

    unmount();

    for (const track of tracks) {
      expect(track.stop).toHaveBeenCalledTimes(1);
    }
  });

  it("stops tracks immediately if getUserMedia resolves after unmount", async () => {
    let resolveStream!: (stream: MediaStream) => void;
    const pendingPromise = new Promise<MediaStream>((resolve) => {
      resolveStream = resolve;
    });
    getUserMediaMock.mockReturnValue(pendingPromise);

    const { stream, tracks } = createMockStream(2);
    const { unmount } = render(<WebcamView />);

    fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);

    // Unmount before getUserMedia resolves
    unmount();

    await act(async () => {
      resolveStream(stream);
      await pendingPromise;
    });

    for (const track of tracks) {
      expect(track.stop).toHaveBeenCalledTimes(1);
    }
  });

  it("stops tracks when clicking Tắt camera", async () => {
    const { stream, tracks } = createMockStream(2);
    getUserMediaMock.mockResolvedValue(stream);

    render(<WebcamView />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });

    fireEvent.click(screen.getByRole("button", { name: /Tắt camera/i }));

    for (const track of tracks) {
      expect(track.stop).toHaveBeenCalledTimes(1);
    }
    expect(
      screen.getByRole("button", { name: /Bật camera/i })
    ).toBeTruthy();
  });

  it("switches camera device and stops previous stream tracks", async () => {
    enumerateDevicesMock.mockResolvedValue([
      { kind: "videoinput", deviceId: "cam-1", label: "Camera Trước" },
      { kind: "videoinput", deviceId: "cam-2", label: "Camera Ngoài" },
    ]);
    const first = createMockStream(1, "cam-1");
    const second = createMockStream(1, "cam-2");
    getUserMediaMock
      .mockResolvedValueOnce(first.stream)
      .mockResolvedValueOnce(second.stream);

    render(<WebcamView />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });

    const select = screen.getByLabelText(/Thiết bị/i) as HTMLSelectElement;
    expect(select.options).toHaveLength(2);

    await act(async () => {
      fireEvent.change(select, { target: { value: "cam-2" } });
    });

    expect(first.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(getUserMediaMock).toHaveBeenLastCalledWith({
      video: { deviceId: { exact: "cam-2" } },
      audio: false,
    });
  });

  it("shows clear Vietnamese error when permission is denied", async () => {
    const err = new DOMException("Permission denied", "NotAllowedError");
    getUserMediaMock.mockRejectedValue(err);

    render(<WebcamView />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });

    expect(screen.getByRole("alert").textContent).toMatch(/từ chối quyền/i);
  });

  it("shows clear Vietnamese error when browser does not support mediaDevices", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: undefined,
    });

    render(<WebcamView />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });

    expect(screen.getByRole("alert").textContent).toMatch(/không hỗ trợ/i);
  });

  it("clears selectedDeviceId on OverconstrainedError so next 'Bật camera' falls back cleanly", async () => {
    enumerateDevicesMock.mockResolvedValue([
      { kind: "videoinput", deviceId: "cam-1", label: "Camera 1" },
      { kind: "videoinput", deviceId: "cam-2", label: "Camera USB" },
    ]);
    const initial = createMockStream(1, "cam-1");
    const overconstrained = new DOMException("Overconstrained", "OverconstrainedError");
    const recovered = createMockStream(1, "cam-1");

    getUserMediaMock
      .mockResolvedValueOnce(initial.stream)
      .mockRejectedValueOnce(overconstrained)
      .mockResolvedValueOnce(recovered.stream);

    render(<WebcamView />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });

    const select = screen.getByLabelText(/Thiết bị/i) as HTMLSelectElement;
    await act(async () => {
      fireEvent.change(select, { target: { value: "cam-2" } });
    });

    expect(screen.getByRole("alert").textContent).toMatch(
      /Camera đã chọn hiện không khả dụng/i
    );

    // Next click on "Bật camera" must NOT keep failing with exact: cam-2
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });

    expect(getUserMediaMock).toHaveBeenLastCalledWith({
      video: true,
      audio: false,
    });
    expect(screen.getByRole("button", { name: /Tắt camera/i })).toBeTruthy();
  });

  it("renders portrait-first mobile viewfinder and toggles front/back camera with Đổi camera", async () => {
    const first = createMockStream(2, "front-cam");
    const second = createMockStream(2, "back-cam");
    const third = createMockStream(2, "front-cam");
    getUserMediaMock
      .mockResolvedValueOnce(first.stream)
      .mockResolvedValueOnce(second.stream)
      .mockResolvedValueOnce(third.stream);

    const { container } = render(<WebcamView />);

    const video = container.querySelector("video") as HTMLVideoElement;
    const viewfinder = video.parentElement as HTMLElement;
    expect(viewfinder.className).toContain("aspect-[3/4]");
    expect(viewfinder.className).toContain("sm:aspect-video");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });
    expect(getUserMediaMock).toHaveBeenLastCalledWith({
      video: true,
      audio: false,
    });

    const toggleBtn = screen.getByRole("button", { name: /Đổi camera/i });
    await act(async () => {
      fireEvent.click(toggleBtn);
    });

    for (const track of first.tracks) {
      expect(track.stop).toHaveBeenCalledTimes(1);
    }
    expect(getUserMediaMock).toHaveBeenLastCalledWith({
      video: { facingMode: { ideal: "environment" } },
      audio: false,
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Đổi camera/i }));
    });

    for (const track of second.tracks) {
      expect(track.stop).toHaveBeenCalledTimes(1);
    }
    expect(getUserMediaMock).toHaveBeenLastCalledWith({
      video: { facingMode: { ideal: "user" } },
      audio: false,
    });
  });

  it("preserves environment facingMode across stop and restart when track.getSettings().deviceId is empty", async () => {
    enumerateDevicesMock.mockResolvedValue([
      { kind: "videoinput", deviceId: "front-cam", label: "Camera Trước" },
      { kind: "videoinput", deviceId: "back-cam", label: "Camera Sau" },
    ]);
    const first = createMockStream(1, "");
    const second = createMockStream(1, "");
    const third = createMockStream(1, "");
    getUserMediaMock
      .mockResolvedValueOnce(first.stream)
      .mockResolvedValueOnce(second.stream)
      .mockResolvedValueOnce(third.stream);

    render(<WebcamView />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });
    expect(getUserMediaMock).toHaveBeenLastCalledWith({
      video: true,
      audio: false,
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Đổi camera/i }));
    });
    expect(getUserMediaMock).toHaveBeenLastCalledWith({
      video: { facingMode: { ideal: "environment" } },
      audio: false,
    });
    expect(screen.getByLabelText(/Thiết bị/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Tắt camera/i }));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });
    expect(getUserMediaMock).toHaveBeenLastCalledWith({
      video: { facingMode: { ideal: "environment" } },
      audio: false,
    });
  });
});

describe("WebcamView countdown and flipped webm recording", () => {
  const getUserMediaMock = vi.fn();
  const enumerateDevicesMock = vi.fn();
  const originalPlay = HTMLMediaElement.prototype.play;
  const originalMediaRecorder = globalThis.MediaRecorder;
  const originalMediaStream = globalThis.MediaStream;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  const originalGetContext = HTMLCanvasElement.prototype.getContext;
  const originalToDataURL = HTMLCanvasElement.prototype.toDataURL;
  const originalCaptureStream = (
    HTMLCanvasElement.prototype as HTMLCanvasElement & {
      captureStream?: (frameRate?: number) => MediaStream;
    }
  ).captureStream;
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCancelRaf = globalThis.cancelAnimationFrame;

  interface RecorderEnv {
    canvasTracks: Array<{ kind: string; stop: ReturnType<typeof vi.fn> }>;
    createdCanvases: HTMLCanvasElement[];
    recorders: Array<{
      stream: MediaStream;
      state: string;
      start: ReturnType<typeof vi.fn>;
      stop: ReturnType<typeof vi.fn>;
      ondataavailable: ((ev: BlobEvent) => void) | null;
      onstop: (() => void) | null;
      onerror: ((ev: Event) => void) | null;
    }>;
    downloadClicks: Array<{ href: string; download: string }>;
    cancelRafSpy: ReturnType<typeof vi.fn>;
    activeRafIds: Set<number>;
    createObjectUrlMock: ReturnType<typeof vi.fn>;
    revokeObjectUrlMock: ReturnType<typeof vi.fn>;
    drawCtx: {
      save: ReturnType<typeof vi.fn>;
      restore: ReturnType<typeof vi.fn>;
      translate: ReturnType<typeof vi.fn>;
      scale: ReturnType<typeof vi.fn>;
      drawImage: ReturnType<typeof vi.fn>;
    };
  }

  function setupBrowserRecordingMocks(options?: {
    supportedMime?: string | null;
  }): RecorderEnv {
    const supportedMime =
      options && "supportedMime" in options
        ? options.supportedMime
        : "video/webm;codecs=vp9,opus";
    const canvasTracks: RecorderEnv["canvasTracks"] = [];
    const createdCanvases: HTMLCanvasElement[] = [];
    const recorders: RecorderEnv["recorders"] = [];
    const downloadClicks: RecorderEnv["downloadClicks"] = [];
    const activeRafIds = new Set<number>();
    let nextRafId = 1;

    const drawCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      drawImage: vi.fn(),
    };

    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === "canvas") {
        createdCanvases.push(el as HTMLCanvasElement);
      }
      return el;
    });

    HTMLCanvasElement.prototype.getContext = vi.fn(
      () => drawCtx as unknown as CanvasRenderingContext2D
    ) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.toDataURL = vi.fn(
      () => "data:image/png;base64,snapshot"
    );
    (
      HTMLCanvasElement.prototype as HTMLCanvasElement & {
        captureStream?: (frameRate?: number) => MediaStream;
      }
    ).captureStream = vi.fn(() => {
      const track = { kind: "video", stop: vi.fn() };
      canvasTracks.push(track);
      return {
        getTracks: () => [track],
        getVideoTracks: () => [track],
        getAudioTracks: () => [],
      } as unknown as MediaStream;
    });

    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      downloadClicks.push({
        href: this.getAttribute("href") ?? this.href,
        download: this.download,
      });
    });

    let blobCounter = 1;
    const createObjectUrlMock = vi.fn(() => `blob:mock-video-${blobCounter++}`);
    const revokeObjectUrlMock = vi.fn();
    URL.createObjectURL = createObjectUrlMock;
    URL.revokeObjectURL = revokeObjectUrlMock;

    globalThis.requestAnimationFrame = vi.fn(() => {
      const id = nextRafId++;
      activeRafIds.add(id);
      return id;
    });
    const cancelRafSpy = vi.fn((id: number) => {
      activeRafIds.delete(id);
    });
    globalThis.cancelAnimationFrame = cancelRafSpy;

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

    class MockMediaRecorder {
      static isTypeSupported = vi.fn(
        (mime: string) => supportedMime !== null && mime === supportedMime
      );
      stream: MediaStream;
      state = "inactive";
      mimeType: string;
      ondataavailable: ((ev: BlobEvent) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: ((ev: Event) => void) | null = null;
      start = vi.fn(() => {
        this.state = "recording";
      });
      stop = vi.fn(() => {
        if (this.state === "inactive") return;
        this.state = "inactive";
        this.ondataavailable?.({
          data: new Blob(["webm-bytes"], { type: this.mimeType }),
        } as BlobEvent);
        this.onstop?.();
      });

      constructor(stream: MediaStream, recOptions?: MediaRecorderOptions) {
        this.stream = stream;
        this.mimeType = recOptions?.mimeType ?? "video/webm";
        recorders.push(this);
      }
    }

    globalThis.MediaStream = MockMediaStream as unknown as typeof MediaStream;
    globalThis.MediaRecorder =
      MockMediaRecorder as unknown as typeof MediaRecorder;

    return {
      canvasTracks,
      createdCanvases,
      recorders,
      downloadClicks,
      cancelRafSpy,
      activeRafIds,
      createObjectUrlMock,
      revokeObjectUrlMock,
      drawCtx,
    };
  }

  function setVideoDimensions(container: HTMLElement, width = 1280, height = 720) {
    const video = container.querySelector("video") as HTMLVideoElement;
    Object.defineProperty(video, "videoWidth", {
      configurable: true,
      value: width,
    });
    Object.defineProperty(video, "videoHeight", {
      configurable: true,
      value: height,
    });
    return video;
  }

  beforeEach(() => {
    getUserMediaMock.mockReset();
    enumerateDevicesMock.mockReset();
    enumerateDevicesMock.mockResolvedValue([
      { kind: "videoinput", deviceId: "cam-1", label: "Camera 1" },
    ]);
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: getUserMediaMock,
        enumerateDevices: enumerateDevicesMock,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    HTMLMediaElement.prototype.play = originalPlay;
    globalThis.MediaRecorder = originalMediaRecorder;
    globalThis.MediaStream = originalMediaStream;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    HTMLCanvasElement.prototype.getContext = originalGetContext;
    HTMLCanvasElement.prototype.toDataURL = originalToDataURL;
    (
      HTMLCanvasElement.prototype as HTMLCanvasElement & {
        captureStream?: (frameRate?: number) => MediaStream;
      }
    ).captureStream = originalCaptureStream;
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCancelRaf;
  });

  it("defaults countdown to 0s and microphone recording toggle to false without prompting audio", async () => {
    const { stream } = createMockStream(1);
    getUserMediaMock.mockResolvedValue(stream);

    render(<WebcamView />);

    const btn0s = screen.getByRole("button", { name: "0s" });
    const btn3s = screen.getByRole("button", { name: "3s" });
    const btn5s = screen.getByRole("button", { name: "5s" });
    expect(btn0s.getAttribute("aria-pressed")).toBe("true");
    expect(btn3s.getAttribute("aria-pressed")).toBe("false");
    expect(btn5s.getAttribute("aria-pressed")).toBe("false");

    const micCheckbox = screen.getByRole("checkbox", {
      name: /Thu âm micro/i,
    }) as HTMLInputElement;
    expect(micCheckbox.checked).toBe(false);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });

    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(getUserMediaMock).toHaveBeenCalledWith({
      video: true,
      audio: false,
    });
  });

  it("runs 3s and 5s snapshot countdowns and captures flipped PNG at 0", async () => {
    vi.useFakeTimers();
    const env = setupBrowserRecordingMocks();
    const { stream } = createMockStream(1);
    getUserMediaMock.mockResolvedValue(stream);

    const { container } = render(<WebcamView />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });
    setVideoDimensions(container, 640, 480);

    fireEvent.click(screen.getByRole("button", { name: "3s" }));
    fireEvent.click(screen.getByRole("button", { name: /Chụp ảnh/i }));

    expect(screen.getByText("3")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hủy" })).toBeTruthy();
    expect(env.downloadClicks).toHaveLength(0);

    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText("2")).toBeTruthy();

    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText("1")).toBeTruthy();

    await act(async () => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.queryByRole("button", { name: "Hủy" })).toBeNull();
    expect(env.downloadClicks).toHaveLength(1);
    expect(env.downloadClicks[0].download).toMatch(/^nook-snapshot-\d+\.png$/);
    expect(env.drawCtx.scale).toHaveBeenLastCalledWith(-1, 1);
    expect(screen.getByText(/Đã lưu nook-snapshot-.*\.png/i)).toBeTruthy();

    // Also verify 5s preset starts at 5 and picks up live flip toggle mid-countdown
    fireEvent.click(screen.getByRole("button", { name: "5s" }));
    fireEvent.click(screen.getByRole("button", { name: /Chụp ảnh/i }));
    expect(screen.getByText("5")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Lật ngang/i }));
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(env.downloadClicks).toHaveLength(2);
    expect(env.drawCtx.scale).toHaveBeenLastCalledWith(1, 1);
  });

  it("cancels active countdown via Hủy, Tắt camera, device switch, and unmount without downloading", async () => {
    vi.useFakeTimers();
    const env = setupBrowserRecordingMocks();
    enumerateDevicesMock.mockResolvedValue([
      { kind: "videoinput", deviceId: "cam-1", label: "Camera 1" },
      { kind: "videoinput", deviceId: "cam-2", label: "Camera 2" },
    ]);
    const cam1 = createMockStream(1, "cam-1");
    const cam2 = createMockStream(1, "cam-2");
    getUserMediaMock
      .mockResolvedValueOnce(cam1.stream)
      .mockResolvedValueOnce(cam2.stream)
      .mockResolvedValueOnce(cam1.stream);

    const { container, unmount } = render(<WebcamView />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });
    setVideoDimensions(container);

    // 1. Cancel via Hủy button
    fireEvent.click(screen.getByRole("button", { name: "3s" }));
    fireEvent.click(screen.getByRole("button", { name: /Chụp ảnh/i }));
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(env.downloadClicks).toHaveLength(0);

    // 2. Cancel via device switch
    fireEvent.click(screen.getByRole("button", { name: /Chụp ảnh/i }));
    await act(async () => {
      fireEvent.change(screen.getByLabelText(/Thiết bị/i), {
        target: { value: "cam-2" },
      });
    });
    expect(screen.queryByRole("button", { name: "Hủy" })).toBeNull();
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(env.downloadClicks).toHaveLength(0);

    // 3. Cancel via Tắt camera
    fireEvent.click(screen.getByRole("button", { name: /Chụp ảnh/i }));
    fireEvent.click(screen.getByRole("button", { name: /Tắt camera/i }));
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(env.downloadClicks).toHaveLength(0);

    // 4. Cancel via unmount
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });
    fireEvent.click(screen.getByRole("button", { name: /Chụp ảnh/i }));
    unmount();
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(env.downloadClicks).toHaveLength(0);
  });

  it("records mirrored webm video with opt-in micro, tracks MM:SS / 05:00 timer, downloads on stop, and cleans up Blob URL", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 10, 14, 5, 9));
    const env = setupBrowserRecordingMocks();
    const videoStream = createMockStream(1, "cam-1");
    const audioTrack = { kind: "audio", stop: vi.fn() };
    const audioStream = {
      getTracks: () => [audioTrack],
      getAudioTracks: () => [audioTrack],
    } as unknown as MediaStream;

    getUserMediaMock
      .mockResolvedValueOnce(videoStream.stream)
      .mockResolvedValueOnce(audioStream);

    const { container } = render(<WebcamView />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });
    setVideoDimensions(container, 1280, 720);

    // Opt into microphone recording right before starting recording
    fireEvent.click(
      screen.getByRole("checkbox", { name: /Thu âm micro/i })
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Quay video/i }));
    });

    expect(getUserMediaMock).toHaveBeenNthCalledWith(2, {
      audio: true,
      video: false,
    });
    expect(screen.getByText("00:00 / 05:00")).toBeTruthy();

    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByText("00:02 / 05:00")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Dừng & lưu/i }));
    });

    expect(audioTrack.stop).toHaveBeenCalledTimes(1);
    expect(env.canvasTracks[0].stop).toHaveBeenCalledTimes(1);
    expect(env.downloadClicks).toHaveLength(1);
    expect(env.downloadClicks[0].download).toBe("nook-video-20261210-140511.webm");
    expect(
      screen.getByText("Đã lưu nook-video-20261210-140511.webm")
    ).toBeTruthy();

    // Blob URL is revoked automatically after timeout
    expect(env.createObjectUrlMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(env.revokeObjectUrlMock).toHaveBeenCalledWith("blob:mock-video-1");
  });

  it("stops pending microphone audio stream immediately if unmounted or camera stopped before getUserMedia resolves", async () => {
    const env = setupBrowserRecordingMocks();
    const camStream = createMockStream(1, "cam-1");
    let resolveMicUnmount!: (stream: MediaStream) => void;
    let resolveMicStop!: (stream: MediaStream) => void;

    getUserMediaMock
      .mockResolvedValueOnce(camStream.stream)
      .mockImplementationOnce(
        () =>
          new Promise<MediaStream>((resolve) => {
            resolveMicStop = resolve;
          })
      )
      .mockResolvedValueOnce(camStream.stream)
      .mockImplementationOnce(
        () =>
          new Promise<MediaStream>((resolve) => {
            resolveMicUnmount = resolve;
          })
      );

    const { container, unmount } = render(<WebcamView />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });
    setVideoDimensions(container);

    fireEvent.click(
      screen.getByRole("checkbox", { name: /Thu âm micro/i })
    );
    fireEvent.click(screen.getByRole("button", { name: /Quay video/i }));

    // Stop camera while mic permission promise is pending
    fireEvent.click(screen.getByRole("button", { name: /Tắt camera/i }));

    const lateAudioStop = { kind: "audio", stop: vi.fn() };
    await act(async () => {
      resolveMicStop({
        getTracks: () => [lateAudioStop],
        getAudioTracks: () => [lateAudioStop],
      } as unknown as MediaStream);
    });

    expect(lateAudioStop.stop).toHaveBeenCalledTimes(1);
    expect(env.recorders).toHaveLength(0);

    // Restart camera, trigger mic request again, and unmount while pending
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });
    setVideoDimensions(container);
    fireEvent.click(screen.getByRole("button", { name: /Quay video/i }));
    unmount();

    const lateAudioUnmount = { kind: "audio", stop: vi.fn() };
    await act(async () => {
      resolveMicUnmount({
        getTracks: () => [lateAudioUnmount],
        getAudioTracks: () => [lateAudioUnmount],
      } as unknown as MediaStream);
    });

    expect(lateAudioUnmount.stop).toHaveBeenCalledTimes(1);
    expect(env.recorders).toHaveLength(0);
  });

  it("aborts recording, cancels rAF, resets canvas, stops BOTH video and audio tracks, and revokes pending Blob URLs on Tắt camera, device switch, and unmount", async () => {
    vi.useFakeTimers();
    const env = setupBrowserRecordingMocks();
    enumerateDevicesMock.mockResolvedValue([
      { kind: "videoinput", deviceId: "cam-1", label: "Camera 1" },
      { kind: "videoinput", deviceId: "cam-2", label: "Camera 2" },
    ]);

    const cam1 = createMockStream(1, "cam-1");
    const cam2 = createMockStream(1, "cam-2");
    const cam3 = createMockStream(1, "cam-1");

    const createAudioMock = () => {
      const track = { kind: "audio", stop: vi.fn() };
      const stream = {
        getTracks: () => [track],
        getAudioTracks: () => [track],
      } as unknown as MediaStream;
      return { track, stream };
    };

    const mic1 = createAudioMock();
    const mic2 = createAudioMock();
    const mic3 = createAudioMock();
    const mic4 = createAudioMock();

    const videoQueue = [cam1.stream, cam2.stream, cam3.stream];
    const audioQueue = [mic1.stream, mic2.stream, mic3.stream, mic4.stream];

    getUserMediaMock.mockImplementation(
      async (constraints?: MediaStreamConstraints) => {
        if (constraints?.audio) {
          const nextAudio = audioQueue.shift();
          if (!nextAudio) {
            throw new Error("Unexpected audio getUserMedia call");
          }
          return nextAudio;
        }
        const nextVideo = videoQueue.shift();
        if (!nextVideo) {
          throw new Error("Unexpected video getUserMedia call");
        }
        return nextVideo;
      }
    );

    const { container, unmount } = render(<WebcamView />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });
    setVideoDimensions(container);

    // Record once & save so a pending Blob URL timer exists
    fireEvent.click(
      screen.getByRole("checkbox", { name: /Thu âm micro/i })
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Quay video/i }));
    });
    expect(env.recorders[0].stream.getAudioTracks()).toEqual([mic1.track]);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Dừng & lưu/i }));
    });
    expect(mic1.track.stop).toHaveBeenCalledTimes(1);
    expect(env.downloadClicks).toHaveLength(1);
    expect(env.revokeObjectUrlMock).not.toHaveBeenCalled();

    // Start recording 2 -> switch device mid-recording
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Quay video/i }));
    });
    expect(env.recorders[1].stream.getAudioTracks()).toEqual([mic2.track]);
    expect(mic2.track.stop).not.toHaveBeenCalled();
    expect(env.activeRafIds.size).toBeGreaterThan(0);

    await act(async () => {
      fireEvent.change(screen.getByLabelText(/Thiết bị/i), {
        target: { value: "cam-2" },
      });
    });

    expect(cam1.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(mic2.track.stop).toHaveBeenCalledTimes(1);
    expect(env.canvasTracks[1].stop).toHaveBeenCalledTimes(1);
    expect(env.revokeObjectUrlMock).toHaveBeenCalledWith("blob:mock-video-1");
    expect(env.activeRafIds.size).toBe(0);
    expect(env.downloadClicks).toHaveLength(1);
    expect(env.createdCanvases[env.createdCanvases.length - 1].width).toBe(0);

    // Start recording 3 -> Tắt camera mid-recording
    setVideoDimensions(container);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Quay video/i }));
    });
    expect(env.recorders[2].stream.getAudioTracks()).toEqual([mic3.track]);
    expect(mic3.track.stop).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Tắt camera/i }));

    expect(cam2.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(mic3.track.stop).toHaveBeenCalledTimes(1);
    expect(env.canvasTracks[2].stop).toHaveBeenCalledTimes(1);
    expect(env.activeRafIds.size).toBe(0);
    expect(env.downloadClicks).toHaveLength(1);
    expect(env.createdCanvases[env.createdCanvases.length - 1].width).toBe(0);

    // Start recording 4 -> unmount mid-recording
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });
    setVideoDimensions(container);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Quay video/i }));
    });
    expect(env.recorders[3].stream.getAudioTracks()).toEqual([mic4.track]);
    expect(mic4.track.stop).not.toHaveBeenCalled();
    unmount();

    expect(cam3.tracks[0].stop).toHaveBeenCalledTimes(1);
    expect(mic4.track.stop).toHaveBeenCalledTimes(1);
    expect(env.canvasTracks[3].stop).toHaveBeenCalledTimes(1);
    expect(env.activeRafIds.size).toBe(0);
    expect(env.downloadClicks).toHaveLength(1);
    expect(videoQueue).toHaveLength(0);
    expect(audioQueue).toHaveLength(0);
  });

  it("ignores stale mic permission settlement for newer attempts and deduplicates rapid double-clicks", async () => {
    const env = setupBrowserRecordingMocks();
    const cam1 = createMockStream(1, "cam-1");
    const cam2 = createMockStream(1, "cam-1");
    const cam3 = createMockStream(1, "cam-1");
    const videoQueue = [cam1.stream, cam2.stream, cam3.stream];

    type DeferredAudio = {
      promise: Promise<MediaStream>;
      resolve: (stream: MediaStream) => void;
      reject: (err: unknown) => void;
    };
    const createDeferredAudio = (): DeferredAudio => {
      let resolve!: (stream: MediaStream) => void;
      let reject!: (err: unknown) => void;
      const promise = new Promise<MediaStream>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    };

    const micAttempt1 = createDeferredAudio();
    const micAttempt2 = createDeferredAudio();
    const micAttempt3 = createDeferredAudio();
    const micAttempt4 = createDeferredAudio();
    const audioQueue = [
      micAttempt1.promise,
      micAttempt2.promise,
      micAttempt3.promise,
      micAttempt4.promise,
    ];

    getUserMediaMock.mockImplementation((constraints?: MediaStreamConstraints) => {
      if (constraints?.audio) {
        const nextAudio = audioQueue.shift();
        if (!nextAudio) {
          throw new Error("Unexpected audio getUserMedia call");
        }
        return nextAudio;
      }
      const nextVideo = videoQueue.shift();
      if (!nextVideo) {
        throw new Error("Unexpected video getUserMedia call");
      }
      return Promise.resolve(nextVideo);
    });

    const { container } = render(<WebcamView />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });
    setVideoDimensions(container);

    fireEvent.click(
      screen.getByRole("checkbox", { name: /Thu âm micro/i })
    );

    // Double-click Quay video synchronously before re-render -> only 1 mic request!
    const recordBtn = screen.getByRole("button", { name: /Quay video/i });
    act(() => {
      fireEvent.click(recordBtn);
      fireEvent.click(recordBtn);
    });

    const audioCallsAfterDoubleClick = getUserMediaMock.mock.calls.filter(
      (call) => Boolean(call[0]?.audio)
    );
    expect(audioCallsAfterDoubleClick).toHaveLength(1);
    expect(screen.getByRole("button", { name: /Đang chuẩn bị/i })).toBeTruthy();

    // Abort attempt 1 via Tắt camera, restart camera, and start attempt 2
    fireEvent.click(screen.getByRole("button", { name: /Tắt camera/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });
    setVideoDimensions(container);
    fireEvent.click(screen.getByRole("button", { name: /Quay video/i }));
    expect(
      (screen.getByRole("button", { name: /Đang chuẩn bị/i }) as HTMLButtonElement)
        .disabled
    ).toBe(true);

    // Settle stale attempt 1 (resolve) while attempt 2 is pending -> must NOT clear preparing state!
    const staleAudioTrack1 = { kind: "audio", stop: vi.fn() };
    await act(async () => {
      micAttempt1.resolve({
        getTracks: () => [staleAudioTrack1],
        getAudioTracks: () => [staleAudioTrack1],
      } as unknown as MediaStream);
      await micAttempt1.promise;
    });

    expect(staleAudioTrack1.stop).toHaveBeenCalledTimes(1);
    expect(
      (screen.getByRole("button", { name: /Đang chuẩn bị/i }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(env.recorders).toHaveLength(0);

    // Resolve attempt 2 -> recording 1 starts cleanly
    const activeTrack2 = { kind: "audio", stop: vi.fn() };
    await act(async () => {
      micAttempt2.resolve({
        getTracks: () => [activeTrack2],
        getAudioTracks: () => [activeTrack2],
      } as unknown as MediaStream);
      await micAttempt2.promise;
    });
    expect(screen.getByText("00:00 / 05:00")).toBeTruthy();
    expect(env.recorders).toHaveLength(1);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Dừng & lưu/i }));
    });

    // Attempt 3 pending -> Tắt camera -> restart -> attempt 4 pending -> stale attempt 3 rejects
    fireEvent.click(screen.getByRole("button", { name: /Quay video/i }));
    fireEvent.click(screen.getByRole("button", { name: /Tắt camera/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });
    setVideoDimensions(container);
    fireEvent.click(screen.getByRole("button", { name: /Quay video/i }));

    await act(async () => {
      micAttempt3.reject(new DOMException("Denied", "NotAllowedError"));
      await micAttempt3.promise.catch(() => {});
    });

    expect(
      (screen.getByRole("button", { name: /Đang chuẩn bị/i }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();

    // Resolve attempt 4 -> recording 2 starts cleanly
    const activeTrack4 = { kind: "audio", stop: vi.fn() };
    await act(async () => {
      micAttempt4.resolve({
        getTracks: () => [activeTrack4],
        getAudioTracks: () => [activeTrack4],
      } as unknown as MediaStream);
      await micAttempt4.promise;
    });
    expect(screen.getByText("00:00 / 05:00")).toBeTruthy();
    expect(env.recorders).toHaveLength(2);
  });

  it("auto-stops recording gracefully at MAX_RECORDING_SECONDS (300s) and downloads webm clip", async () => {
    vi.useFakeTimers();
    const env = setupBrowserRecordingMocks();
    const camStream = createMockStream(1, "cam-1");
    getUserMediaMock.mockResolvedValueOnce(camStream.stream);

    const { container } = render(<WebcamView />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });
    setVideoDimensions(container);

    // Microphone toggle stays false -> getUserMedia NOT called for audio
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Quay video/i }));
    });
    expect(getUserMediaMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText("00:00 / 05:00")).toBeTruthy();

    await act(async () => {
      vi.advanceTimersByTime(MAX_RECORDING_SECONDS * 1000);
    });

    expect(env.recorders[0].stop).toHaveBeenCalledTimes(1);
    expect(env.downloadClicks).toHaveLength(1);
    expect(env.downloadClicks[0].download).toMatch(
      /^nook-video-\d{8}-\d{6}\.webm$/
    );
    expect(screen.queryByText(/\/ 05:00/)).toBeNull();
  });

  it("shows jargon-free Vietnamese errors when MediaRecorder is unsupported or mic permission is denied without leaking streams", async () => {
    const env = setupBrowserRecordingMocks({ supportedMime: null });
    const camStream = createMockStream(1, "cam-1");
    const micTrack = { kind: "audio", stop: vi.fn() };
    const micStream = {
      getTracks: () => [micTrack],
      getAudioTracks: () => [micTrack],
    } as unknown as MediaStream;

    getUserMediaMock
      .mockResolvedValueOnce(camStream.stream)
      .mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"))
      .mockResolvedValueOnce(micStream);

    const { container } = render(<WebcamView />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });
    setVideoDimensions(container);

    // 1. Mic permission denied -> error banner, camera remains active
    fireEvent.click(
      screen.getByRole("checkbox", { name: /Thu âm micro/i })
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Quay video/i }));
    });

    const micAlert = screen.getByRole("alert").textContent ?? "";
    expect(micAlert).toMatch(/micro/i);
    expect(micAlert).not.toMatch(
      /MediaRecorder|captureStream|Blob|WebRTC|Canvas|rAF/i
    );
    expect(screen.getByRole("button", { name: /Tắt camera/i })).toBeTruthy();

    // 2. Unsupported recorder -> error banner, acquired mic stream MUST be stopped
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Quay video/i }));
    });

    const recorderAlert = screen.getByRole("alert").textContent ?? "";
    expect(recorderAlert).toMatch(/không hỗ trợ quay video/i);
    expect(recorderAlert).not.toMatch(
      /MediaRecorder|captureStream|Blob|WebRTC|Canvas|rAF/i
    );
    expect(micTrack.stop).toHaveBeenCalledTimes(1);
    expect(env.recorders).toHaveLength(0);
  });

  it("disables Đổi camera while counting down or recording", async () => {
    vi.useFakeTimers();
    const env = setupBrowserRecordingMocks();
    const camStream = createMockStream(1, "cam-1");
    getUserMediaMock.mockResolvedValue(camStream.stream);

    const { container } = render(<WebcamView />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });
    setVideoDimensions(container);

    const toggleBtn = screen.getByRole("button", {
      name: /Đổi camera/i,
    }) as HTMLButtonElement;
    expect(toggleBtn.disabled).toBe(false);

    // Disabled during countdown
    fireEvent.click(screen.getByRole("button", { name: "3s" }));
    fireEvent.click(screen.getByRole("button", { name: /Chụp ảnh/i }));
    expect(toggleBtn.disabled).toBe(true);

    // Re-enabled after cancelling countdown
    fireEvent.click(screen.getByRole("button", { name: "Hủy" }));
    expect(toggleBtn.disabled).toBe(false);

    // Disabled during recording
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Quay video/i }));
    });
    expect(screen.getByText("00:00 / 05:00")).toBeTruthy();
    expect(toggleBtn.disabled).toBe(true);

    // Re-enabled after stopping recording
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Dừng & lưu/i }));
    });
    expect(toggleBtn.disabled).toBe(false);
    expect(env.downloadClicks).toHaveLength(1);
  });

  it("offsets overlay teleprompter with top-12 across all breakpoints while recording to prevent badge overlap", async () => {
    setupBrowserRecordingMocks();
    const camStream = createMockStream(1, "cam-1");
    getUserMediaMock.mockResolvedValueOnce(camStream.stream);

    const { container } = render(<WebcamView />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });
    setVideoDimensions(container);

    fireEvent.click(
      screen.getByRole("button", { name: /Máy nhắc chữ & Bấm giờ/i })
    );
    fireEvent.change(screen.getByLabelText("Nội dung kịch bản"), {
      target: { value: "Kịch bản kiểm tra vị trí lớp phủ khi đang quay." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Phủ trên camera/i }));

    const overlayBeforeRec = screen.getByTestId("teleprompter-overlay");
    expect(overlayBeforeRec.className).toContain("top-3");
    expect(overlayBeforeRec.className).not.toContain("top-12");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Quay video/i }));
    });

    const overlayDuringRec = screen.getByTestId("teleprompter-overlay");
    expect(overlayDuringRec.className).toContain("top-12");
    expect(overlayDuringRec.className).not.toContain("sm:top-3");
  });
});

describe("WebcamView 2-tab studio shell and teleprompter integration", () => {
  const getUserMediaMock = vi.fn();
  const enumerateDevicesMock = vi.fn();
  const originalPlay = HTMLMediaElement.prototype.play;
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCancelRaf = globalThis.cancelAnimationFrame;

  beforeEach(() => {
    getUserMediaMock.mockReset();
    enumerateDevicesMock.mockReset();
    enumerateDevicesMock.mockResolvedValue([
      { kind: "videoinput", deviceId: "cam-1", label: "Camera 1" },
    ]);
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: getUserMediaMock,
        enumerateDevices: enumerateDevicesMock,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    HTMLMediaElement.prototype.play = originalPlay;
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCancelRaf;
  });

  it("defaults to Camera & Thuyết trình tab with collapsed teleprompter and renders dark viewfinder overlay in Phủ trên camera mode", () => {
    render(<WebcamView />);

    const studioTab = screen.getByRole("tab", {
      name: /Camera & Thuyết trình/i,
    });
    const interviewTab = screen.getByRole("tab", {
      name: /Ôn Phản biện & Phỏng vấn/i,
    });
    expect(studioTab.getAttribute("aria-selected")).toBe("true");
    expect(interviewTab.getAttribute("aria-selected")).toBe("false");

    const toggleBtn = screen.getByRole("button", {
      name: /Máy nhắc chữ & Bấm giờ/i,
    });
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("teleprompter-overlay")).toBeNull();

    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");

    const scriptBox = screen.getByLabelText("Nội dung kịch bản");
    fireEvent.change(scriptBox, {
      target: {
        value: "Kính chào hội đồng.\nHôm nay em trình bày đồ án tốt nghiệp.",
      },
    });

    fireEvent.click(screen.getByRole("button", { name: /Phủ trên camera/i }));
    const overlay = screen.getByTestId("teleprompter-overlay");
    expect(overlay.className).toContain("bg-zinc-950/75");
    expect(overlay.textContent).toContain("Kính chào hội đồng.");
  });

  it("drives teleprompter rAF scrolling and stops active camera and rAF cleanly on interview tab switch and unmount", async () => {
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;

    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    const cancelRafSpy = vi.fn((id: number) => {
      rafCallbacks.delete(id);
    });
    globalThis.cancelAnimationFrame = cancelRafSpy;

    const { stream, tracks } = createMockStream(2, "cam-1");
    getUserMediaMock.mockResolvedValue(stream);

    const { unmount } = render(<WebcamView />);

    // Start camera and open teleprompter in overlay mode
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Bật camera/i }));
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Máy nhắc chữ & Bấm giờ/i })
    );
    fireEvent.change(screen.getByLabelText("Nội dung kịch bản"), {
      target: { value: "Đoạn 1.\nĐoạn 2.\nĐoạn 3." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Phủ trên camera/i }));

    const overlay = screen.getByTestId("teleprompter-overlay");
    Object.defineProperty(overlay, "clientHeight", {
      configurable: true,
      value: 100,
    });
    Object.defineProperty(overlay, "scrollHeight", {
      configurable: true,
      value: 300,
    });
    overlay.scrollTop = 0;

    fireEvent.click(screen.getByRole("button", { name: /Chạy chữ/i }));
    expect(rafCallbacks.size).toBe(1);

    // Drive two rAF steps (t=1000ms baseline, t=1250ms => 250ms * 36 px/s = 9px)
    act(() => {
      const entries = Array.from(rafCallbacks.entries());
      rafCallbacks.clear();
      entries[0][1](1000);
    });
    act(() => {
      const entries = Array.from(rafCallbacks.entries());
      rafCallbacks.clear();
      entries[0][1](1250);
    });
    expect(overlay.scrollTop).toBe(9);
    expect(rafCallbacks.size).toBe(1);

    // Switch to Interview tab -> active camera tracks stop & rAF cancels immediately
    fireEvent.click(
      screen.getByRole("tab", { name: /Ôn Phản biện & Phỏng vấn/i })
    );
    for (const track of tracks) {
      expect(track.stop).toHaveBeenCalledTimes(1);
    }
    expect(rafCallbacks.size).toBe(0);
    expect(cancelRafSpy).toHaveBeenCalled();
    expect(screen.getByTestId("interview-prep-panel")).toBeTruthy();

    // Switch back to Studio tab -> camera idle, script preserved, start scroll and unmount -> rAF cancels
    fireEvent.click(
      screen.getByRole("tab", { name: /Camera & Thuyết trình/i })
    );
    expect(screen.getByRole("button", { name: /Bật camera/i })).toBeTruthy();
    const playScrollBtn = screen.getByRole("button", { name: /Chạy chữ/i });
    expect(playScrollBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(playScrollBtn);
    expect(rafCallbacks.size).toBe(1);
    unmount();
    expect(rafCallbacks.size).toBe(0);
  });

  it("reads updated teleprompter speed smoothly in rAF without cancelling or restarting the animation loop", () => {
    const rafCallbacks = new Map<number, FrameRequestCallback>();
    let nextRafId = 1;

    const rafSpy = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    globalThis.requestAnimationFrame = rafSpy;
    const cancelRafSpy = vi.fn((id: number) => {
      rafCallbacks.delete(id);
    });
    globalThis.cancelAnimationFrame = cancelRafSpy;

    render(<WebcamView />);

    fireEvent.click(
      screen.getByRole("button", { name: /Máy nhắc chữ & Bấm giờ/i })
    );
    fireEvent.change(screen.getByLabelText("Nội dung kịch bản"), {
      target: { value: "Đoạn 1.\nĐoạn 2.\nĐoạn 3." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Phủ trên camera/i }));

    const overlay = screen.getByTestId("teleprompter-overlay");
    Object.defineProperty(overlay, "clientHeight", {
      configurable: true,
      value: 100,
    });
    Object.defineProperty(overlay, "scrollHeight", {
      configurable: true,
      value: 500,
    });
    overlay.scrollTop = 0;

    fireEvent.click(screen.getByRole("button", { name: /Chạy chữ/i }));
    expect(rafSpy).toHaveBeenCalledTimes(1);
    expect(cancelRafSpy).not.toHaveBeenCalled();

    // Baseline frame (t=1000ms) + frame at default speed 36 px/s (t=1250ms => +9px)
    act(() => {
      const entries = Array.from(rafCallbacks.entries());
      rafCallbacks.clear();
      entries[0][1](1000);
    });
    act(() => {
      const entries = Array.from(rafCallbacks.entries());
      rafCallbacks.clear();
      entries[0][1](1250);
    });
    expect(overlay.scrollTop).toBe(9);
    const rafCallsBeforeSpeedDrag = rafSpy.mock.calls.length;

    // Drag speed slider from 36 to 72 px/s -> rAF loop must NOT cancel/restart
    fireEvent.change(screen.getByLabelText(/Tốc độ cuộn/i), {
      target: { value: "72" },
    });
    expect(cancelRafSpy).not.toHaveBeenCalled();
    expect(rafSpy).toHaveBeenCalledTimes(rafCallsBeforeSpeedDrag);

    // Next frame (t=1500ms => 250ms * 72 px/s = +18px -> total 27px)
    act(() => {
      const entries = Array.from(rafCallbacks.entries());
      rafCallbacks.clear();
      entries[0][1](1500);
    });
    expect(overlay.scrollTop).toBe(27);
  });
});
