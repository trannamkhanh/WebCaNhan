export interface StoppableTrack {
  stop(): void;
}

export interface StoppableStream {
  getTracks(): Array<StoppableTrack>;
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

  ctx.save();
  ctx.translate(flipH ? width : 0, flipV ? height : 0);
  ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  ctx.drawImage(video, 0, 0, width, height);
  ctx.restore();

  return canvas.toDataURL("image/png");
}
