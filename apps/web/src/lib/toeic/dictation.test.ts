import { describe, expect, it } from "vitest";
import {
  MAX_DICTATION_TOKENS,
  gradeDictation,
  normalizeDictationToken,
  tokenizeDictation,
} from "./dictation";

describe("word-level dictation diff engine (Review Focus #4)", () => {
  it("normalizes case, smart apostrophes, and edge punctuation while preserving contractions and hyphens", () => {
    expect(normalizeDictationToken("Don’t!")).toBe("don't");
    expect(normalizeDictationToken("‘O’Clock’.")).toBe("o'clock");
    expect(normalizeDictationToken('"(twenty-second),"')).toBe("twenty-second");
    expect(normalizeDictationToken("[six-hour]")).toBe("six-hour");
    expect(normalizeDictationToken("reception?;")).toBe("reception");
    expect(normalizeDictationToken("...")).toBe("");
    expect(normalizeDictationToken("—")).toBe("");
    expect(normalizeDictationToken("’")).toBe("");
  });

  it("tokenizes text on whitespace and skips pure-punctuation tokens", () => {
    const tokens = tokenizeDictation("  Hello,   world! —  It’s   3:00   ... ");
    expect(tokens).toEqual([
      { display: "Hello,", norm: "hello" },
      { display: "world!", norm: "world" },
      { display: "It’s", norm: "it's" },
      { display: "3:00", norm: "3:00" },
    ]);
  });

  it("grades exact matches and case/punctuation/smart-apostrophe variants at 100%", () => {
    const reference = "Don’t leave the twenty-second form at reception, please!";
    const user = "don't leave the twenty-second form at reception please";

    const result = gradeDictation(reference, user);
    expect(result.accuracyPercent).toBe(100);
    expect(result.totalExpected).toBe(8);
    expect(result.correctCount).toBe(8);
    expect(result.wrongCount).toBe(0);
    expect(result.missingCount).toBe(0);
    expect(result.extraCount).toBe(0);
    expect(result.missedWords).toEqual([]);
    expect(result.truncated).toBe(false);
    expect(result.tokens.every((t) => t.status === "correct")).toBe(true);
  });

  it("pairs adjacent delete+insert runs into wrong tokens and reports missing & extra words", () => {
    const reference = "Please place them in the blue tray at reception.";
    const user = "Please put them in tray at front reception now.";

    const result = gradeDictation(reference, user);
    expect(result.totalExpected).toBe(9);
    expect(result.correctCount).toBe(6);
    expect(result.wrongCount).toBe(1);
    expect(result.missingCount).toBe(2);
    expect(result.extraCount).toBe(2);
    expect(
      result.correctCount + result.wrongCount + result.missingCount
    ).toBe(result.totalExpected);
    expect(result.accuracyPercent).toBe(67);
    expect(result.truncated).toBe(false);

    expect(result.tokens).toEqual([
      { status: "correct", expected: "Please", actual: "Please" },
      { status: "wrong", expected: "place", actual: "put" },
      { status: "correct", expected: "them", actual: "them" },
      { status: "correct", expected: "in", actual: "in" },
      { status: "missing", expected: "the" },
      { status: "missing", expected: "blue" },
      { status: "correct", expected: "tray", actual: "tray" },
      { status: "correct", expected: "at", actual: "at" },
      { status: "extra", actual: "front" },
      { status: "correct", expected: "reception.", actual: "reception" },
      { status: "extra", actual: "now." },
    ]);
    expect(result.missedWords).toEqual(["place", "the", "blue"]);
  });

  it("returns 0% and marks all reference words missing for empty user input", () => {
    const result = gradeDictation("Room 304 is available.", "   ");
    expect(result.accuracyPercent).toBe(0);
    expect(result.totalExpected).toBe(4);
    expect(result.correctCount).toBe(0);
    expect(result.wrongCount).toBe(0);
    expect(result.missingCount).toBe(4);
    expect(result.extraCount).toBe(0);
    expect(result.missedWords).toEqual(["Room", "304", "is", "available"]);
    expect(result.tokens).toEqual([
      { status: "missing", expected: "Room" },
      { status: "missing", expected: "304" },
      { status: "missing", expected: "is" },
      { status: "missing", expected: "available." },
    ]);
  });

  it("handles empty reference text without dividing by zero", () => {
    const result = gradeDictation("...", "hello world");
    expect(result.accuracyPercent).toBe(0);
    expect(result.totalExpected).toBe(0);
    expect(result.extraCount).toBe(2);
    expect(result.tokens).toEqual([
      { status: "extra", actual: "hello" },
      { status: "extra", actual: "world" },
    ]);
  });

  it("caps inputs cleanly at MAX_DICTATION_TOKENS (600) with truncated: true", () => {
    expect(MAX_DICTATION_TOKENS).toBe(600);
    const exact600 = Array.from({ length: 600 }, (_, i) => `word${i}`).join(" ");
    const exactResult = gradeDictation(exact600, exact600);
    expect(exactResult.truncated).toBe(false);
    expect(exactResult.totalExpected).toBe(600);
    expect(exactResult.accuracyPercent).toBe(100);

    const words = Array.from({ length: 650 }, (_, i) => `word${i}`);
    const bigText = words.join(" ");

    const result = gradeDictation(bigText, bigText);
    expect(result.truncated).toBe(true);
    expect(result.totalExpected).toBe(600);
    expect(result.correctCount).toBe(600);
    expect(result.accuracyPercent).toBe(100);
    expect(result.tokens).toHaveLength(600);

    const refSmallUserHuge = gradeDictation("word0 word1", bigText);
    expect(refSmallUserHuge.truncated).toBe(true);
    expect(refSmallUserHuge.totalExpected).toBe(2);
    expect(refSmallUserHuge.correctCount).toBe(2);
    expect(refSmallUserHuge.extraCount).toBe(598);
  });
});
