import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LocalToeicLabPanel,
  estimateListeningScale495,
  parseAnswerKeyText,
} from "./local-toeic-lab-panel";

describe("LocalToeicLabPanel helpers & interactive UI", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("parses numbered and sequential answer keys accurately within bounds", () => {
    expect(parseAnswerKeyText("1.A 2B 3:c 10-D 11A", 1, 10)).toEqual({
      1: "A",
      2: "B",
      3: "C",
      10: "D",
    });

    expect(parseAnswerKeyText("acbd", 71, 74)).toEqual({
      71: "A",
      72: "C",
      73: "B",
      74: "D",
    });

    expect(parseAnswerKeyText("   ", 1, 10)).toEqual({});
  });

  it("estimates proportional Listening scaled score within 5..495 rounded to steps of 5", () => {
    expect(estimateListeningScale495(0, 10)).toBe(5);
    expect(estimateListeningScale495(10, 10)).toBe(495);
    expect(estimateListeningScale495(5, 10)).toBe(250);
    expect(estimateListeningScale495(0, 0)).toBe(5);
  });

  it("sorts loaded Part 1 local photos numerically and revokes object URLs on unmount", () => {
    let urlCounter = 0;
    const createSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockImplementation(() => `blob:photo-${++urlCounter}`);
    const revokeSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});

    const { unmount } = render(<LocalToeicLabPanel />);
    const fileInput = screen.getByLabelText(
      "Chọn bộ ảnh Part 1 từ máy tính"
    ) as HTMLInputElement;

    const files = [
      new File(["img"], "10.jpg", { type: "image/jpeg" }),
      new File(["img"], "2.jpg", { type: "image/jpeg" }),
      new File(["img"], "1.jpg", { type: "image/jpeg" }),
    ];

    fireEvent.change(fileInput, { target: { files } });

    expect(createSpy).toHaveBeenCalledTimes(3);
    // Must sort 1.jpg -> 2.jpg -> 10.jpg (numeric, NOT lexical 1 -> 10 -> 2)
    expect(screen.getByText(/Tranh 1 \/ 3 \(1\.jpg\)/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Ảnh tiếp theo" }));
    expect(screen.getByText(/Tranh 2 \/ 3 \(2\.jpg\)/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Ảnh tiếp theo" }));
    expect(screen.getByText(/Tranh 3 \/ 3 \(10\.jpg\)/)).toBeTruthy();

    unmount();
    expect(revokeSpy).toHaveBeenCalledTimes(3);
  });

  it("grades ETS bubble sheet answers against pasted answer key and shows scaled /495 estimate", () => {
    const { container } = render(<LocalToeicLabPanel />);

    // Zero internal technical jargon
    expect(container.textContent).not.toMatch(
      /\b(Firestore|Firebase|API|SDK|Vercel|Render|JSON|Zod)\b/
    );

    // Mark Q1 = A, Q2 = B, Q3 = D
    fireEvent.click(screen.getByRole("button", { name: "Câu 1 chọn A" }));
    fireEvent.click(screen.getByRole("button", { name: "Câu 2 chọn B" }));
    fireEvent.click(screen.getByRole("button", { name: "Câu 3 chọn D" }));

    // Paste key 1A 2B 3C -> 2/3 correct
    const input = screen.getByLabelText("Chấm điểm nhanh bằng chuỗi đáp án");
    fireEvent.change(input, { target: { value: "1A 2B 3C" } });
    fireEvent.click(screen.getByRole("button", { name: /^Chấm phiếu$/i }));

    expect(screen.getByText(/Đúng 2\/3 câu/i)).toBeTruthy();
    expect(screen.getByText(/330\s*\/\s*495/i)).toBeTruthy();
  });
});
