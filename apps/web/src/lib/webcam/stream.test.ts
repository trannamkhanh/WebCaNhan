import { describe, expect, it, vi } from "vitest";
import {
  captureFlippedFrameToDataUrl,
  getFlipTransform,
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
