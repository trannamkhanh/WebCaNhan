export interface LoopRange {
  startSec: number;
  endSec: number;
}

export interface ValidatedLoopRange {
  valid: boolean;
  startSec: number;
  endSec: number;
}

/**
 * Validates and bounds an A-B playback loop range against total audio duration.
 * Rejects inverted, equal, negative-start, or non-finite ranges and clamps endSec.
 */
export function validateLoopRange(
  startSec: number,
  endSec: number,
  durationSec: number
): ValidatedLoopRange {
  if (
    !Number.isFinite(startSec) ||
    !Number.isFinite(endSec) ||
    !Number.isFinite(durationSec) ||
    durationSec <= 0
  ) {
    return { valid: false, startSec: 0, endSec: 0 };
  }

  const clampedEnd = Math.max(0, Math.min(endSec, durationSec));
  if (startSec < 0) {
    return { valid: false, startSec: 0, endSec: clampedEnd };
  }

  if (startSec >= durationSec || clampedEnd <= startSec) {
    return { valid: false, startSec, endSec: clampedEnd };
  }

  return {
    valid: true,
    startSec,
    endSec: clampedEnd,
  };
}

/**
 * Returns the loop start timestamp when current playback reaches or passes loop.endSec,
 * or null when playback should continue undisturbed.
 */
export function computeAbLoopTime(
  currentSec: number,
  loop: LoopRange | null
): number | null {
  if (!loop || !Number.isFinite(currentSec)) {
    return null;
  }
  if (
    !Number.isFinite(loop.startSec) ||
    !Number.isFinite(loop.endSec) ||
    loop.startSec < 0 ||
    loop.endSec <= loop.startSec
  ) {
    return null;
  }
  if (currentSec >= loop.endSec) {
    return loop.startSec;
  }
  return null;
}

/**
 * Formats seconds as MM:SS for audio timelines and A-B loop markers.
 */
export function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return "00:00";
  }
  const totalSeconds = Math.floor(seconds);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
