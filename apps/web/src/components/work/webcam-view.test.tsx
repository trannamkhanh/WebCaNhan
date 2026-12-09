import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

  beforeEach(() => {
    getUserMediaMock.mockReset();
    enumerateDevicesMock.mockReset();
    enumerateDevicesMock.mockResolvedValue([
      { kind: "videoinput", deviceId: "cam-1", label: "Camera 1" },
    ]);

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
    vi.clearAllMocks();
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
});
