export type TeleprompterFontSize = "sm" | "md" | "lg";
export type TeleprompterDisplayMode = "panel" | "overlay";
export type PresentationUrgency = "normal" | "warning" | "finished";

export const TELEPROMPTER_TIMER_PRESETS: readonly number[] = [3, 5, 7, 10, 15];
export const MIN_TELEPROMPTER_SPEED = 12;
export const MAX_TELEPROMPTER_SPEED = 120;
export const DEFAULT_TELEPROMPTER_SPEED = 36;
export const MAX_TELEPROMPTER_DELTA_MS = 250;

/**
 * Clamps teleprompter scroll speed (px/sec) into safe bounds, falling back to default for non-finite values.
 */
export function clampTeleprompterSpeed(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_TELEPROMPTER_SPEED;
  }
  return Math.min(
    MAX_TELEPROMPTER_SPEED,
    Math.max(MIN_TELEPROMPTER_SPEED, Math.round(value))
  );
}

/**
 * Computes drift-resistant remaining seconds from an absolute target timestamp.
 */
export function computePresentationRemainingSeconds(
  targetEndAtMs: number,
  nowMs: number
): number {
  if (!Number.isFinite(targetEndAtMs) || !Number.isFinite(nowMs)) {
    return 0;
  }
  const diffMs = targetEndAtMs - nowMs;
  if (diffMs <= 0) {
    return 0;
  }
  return Math.ceil(diffMs / 1000);
}

/**
 * Formats non-negative seconds as zero-padded MM:SS for the presentation clock.
 */
export function formatPresentationClock(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds)
    ? Math.max(0, Math.floor(totalSeconds))
    : 0;
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/**
 * Computes scroll distance in pixels for an animation frame, clamping deltaMs to 0..250ms to prevent tab-resume jumps.
 */
export function computeScrollDeltaPx(
  speedPxPerSec: number,
  deltaMs: number
): number {
  if (!Number.isFinite(speedPxPerSec) || !Number.isFinite(deltaMs)) {
    return 0;
  }
  if (speedPxPerSec <= 0 || deltaMs <= 0) {
    return 0;
  }
  const clampedDeltaMs = Math.min(MAX_TELEPROMPTER_DELTA_MS, Math.max(0, deltaMs));
  const clampedSpeed = Math.min(MAX_TELEPROMPTER_SPEED, speedPxPerSec);
  return (clampedSpeed * clampedDeltaMs) / 1000;
}

/**
 * Classifies remaining presentation time into urgency states ("finished" at 0, "warning" at 1..59 while running, else "normal").
 */
export function getPresentationUrgency(
  remainingSeconds: number,
  isRunning: boolean
): PresentationUrgency {
  if (!Number.isFinite(remainingSeconds) || remainingSeconds <= 0) {
    return "finished";
  }
  if (isRunning && remainingSeconds < 60) {
    return "warning";
  }
  return "normal";
}

/**
 * Returns Tailwind typography classes for the active teleprompter font size preset.
 */
export function getTeleprompterTextClass(
  fontSize: TeleprompterFontSize
): string {
  switch (fontSize) {
    case "sm":
      return "text-sm leading-relaxed";
    case "lg":
      return "text-lg leading-relaxed sm:text-xl";
    case "md":
    default:
      return "text-base leading-relaxed";
  }
}
