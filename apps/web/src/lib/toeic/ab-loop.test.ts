import { describe, expect, it } from "vitest";
import { TOEIC_LISTENING_DRILLS } from "@/data/toeic-listening";
import {
  computeAbLoopTime,
  formatAudioTime,
  validateLoopRange,
} from "./ab-loop";

describe("A-B loop bounds & formatting (Review Focus #5)", () => {
  it("rejects inverted, equal, negative-start, non-positive-duration, and NaN ranges", () => {
    expect(validateLoopRange(15, 10, 60).valid).toBe(false);
    expect(validateLoopRange(10, 10, 60).valid).toBe(false);

    const negativeStart = validateLoopRange(-2, 10, 60);
    expect(negativeStart.valid).toBe(false);
    expect(negativeStart.startSec).toBe(0);

    expect(validateLoopRange(5, 10, 0).valid).toBe(false);
    expect(validateLoopRange(5, 10, -5).valid).toBe(false);
    expect(validateLoopRange(Number.NaN, 10, 60).valid).toBe(false);
    expect(validateLoopRange(5, Number.NaN, 60).valid).toBe(false);
    expect(validateLoopRange(65, 90, 60).valid).toBe(false);
  });

  it("clamps endSec cleanly to durationSec for valid ranges", () => {
    expect(validateLoopRange(10, 90, 60)).toEqual({
      valid: true,
      startSec: 10,
      endSec: 60,
    });
    expect(validateLoopRange(12, 24, 60)).toEqual({
      valid: true,
      startSec: 12,
      endSec: 24,
    });
  });

  it("computes A-B loop rewind target only when currentSec >= loop.endSec", () => {
    expect(computeAbLoopTime(24.1, { startSec: 12, endSec: 24 })).toBe(12);
    expect(computeAbLoopTime(24, { startSec: 12, endSec: 24 })).toBe(12);
    expect(computeAbLoopTime(18, { startSec: 12, endSec: 24 })).toBeNull();
    expect(computeAbLoopTime(8, { startSec: 12, endSec: 24 })).toBeNull();
    expect(computeAbLoopTime(18, null)).toBeNull();
    expect(computeAbLoopTime(Number.NaN, { startSec: 12, endSec: 24 })).toBeNull();
  });

  it("formats audio timestamps cleanly as MM:SS", () => {
    expect(formatAudioTime(75)).toBe("01:15");
    expect(formatAudioTime(0)).toBe("00:00");
    expect(formatAudioTime(5.9)).toBe("00:05");
    expect(formatAudioTime(-4)).toBe("00:00");
    expect(formatAudioTime(Number.NaN)).toBe("00:00");
  });
});

describe("TOEIC listening drill dataset integrity", () => {
  it("contains 16 curated drills covering Parts 1, 2, 3, and 4 (preserving 6 original MP3 drills first) with valid questions", () => {
    expect(TOEIC_LISTENING_DRILLS).toHaveLength(16);

    const parts = new Set(TOEIC_LISTENING_DRILLS.map((d) => d.part));
    expect(parts.has(1)).toBe(true);
    expect(parts.has(2)).toBe(true);
    expect(parts.has(3)).toBe(true);
    expect(parts.has(4)).toBe(true);

    const ids = new Set<string>();
    for (let i = 0; i < TOEIC_LISTENING_DRILLS.length; i += 1) {
      const drill = TOEIC_LISTENING_DRILLS[i];
      expect(ids.has(drill.id)).toBe(false);
      ids.add(drill.id);

      if (i < 6) {
        // First 6 preserve original MP3 starter drills
        expect(drill.id).toBe(`drill-${i + 1}`);
        expect(drill.audioUrl.startsWith("/audio/drill-")).toBe(true);
        expect(drill.audioUrl.endsWith(".mp3")).toBe(true);
      } else {
        expect(drill.ttsOnly).toBe(true);
      }
      expect(drill.transcript.length).toBeGreaterThan(0);
      expect(drill.questions.length).toBeGreaterThanOrEqual(2);

      for (const q of drill.questions) {
        expect(q.options).toHaveLength(4);
        expect(Number.isInteger(q.correctIndex)).toBe(true);
        expect(q.correctIndex).toBeGreaterThanOrEqual(0);
        expect(q.correctIndex).toBeLessThanOrEqual(3);
        expect(q.explanationVi.trim().length).toBeGreaterThan(0);
      }
    }
  });
});
