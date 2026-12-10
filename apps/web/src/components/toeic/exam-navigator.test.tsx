import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExamNavigator } from "./exam-navigator";

const BANNED_JARGON_REGEX =
  /\b(gemini|tts|pcm|wav|lcs|firestore|api|model|vercel|blob)\b/i;

describe("ExamNavigator", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders 1..N buttons with accessible answered/flagged labels and highlights current question", () => {
    const questionIds = Array.from({ length: 20 }, (_, i) => `q-${i + 1}`);
    const answers: Record<string, number> = {
      "q-1": 0,
      "q-2": 2,
      "q-5": 1,
    };
    const flaggedIds = new Set<string>(["q-2", "q-8"]);

    const { container } = render(
      <ExamNavigator
        questionIds={questionIds}
        currentIndex={1}
        answers={answers}
        flaggedIds={flaggedIds}
        onSelectIndex={vi.fn()}
      />
    );

    expect(container.textContent).not.toMatch(BANNED_JARGON_REGEX);

    const q1 = screen.getByRole("button", { name: /Câu 1\b.*Đã chọn đáp án/i });
    expect(q1.getAttribute("aria-current")).toBeNull();

    const q2 = screen.getByRole("button", {
      name: /Câu 2\b.*Đã chọn đáp án.*Đã đánh dấu/i,
    });
    expect(q2.getAttribute("aria-current")).toBe("step");

    const q8 = screen.getByRole("button", {
      name: /Câu 8\b.*Chưa làm.*Đã đánh dấu/i,
    });
    expect(q8.textContent?.trim()).toBe("8");

    const q20 = screen.getByRole("button", { name: /Câu 20\b.*Chưa làm/i });
    expect(q20.textContent?.trim()).toBe("20");
  });

  it("filters by Chưa làm and Đã đánh dấu and calls onSelectIndex with true 0-based index", () => {
    const questionIds = ["q-1", "q-2", "q-3", "q-4", "q-5"];
    const answers: Record<string, number> = {
      "q-1": 0,
      "q-3": 1,
      "q-5": 3,
    };
    const flaggedIds = new Set<string>(["q-2", "q-5"]);
    const onSelectIndex = vi.fn();

    render(
      <ExamNavigator
        questionIds={questionIds}
        currentIndex={0}
        answers={answers}
        flaggedIds={flaggedIds}
        onSelectIndex={onSelectIndex}
      />
    );

    // Filter: Chưa làm -> only q-2 (index 1) and q-4 (index 3)
    fireEvent.click(screen.getByRole("button", { name: /^Chưa làm/i }));
    expect(screen.queryByRole("button", { name: /^Câu 1\b/i })).toBeNull();
    expect(screen.getByRole("button", { name: /^Câu 2\b/i })).toBeTruthy();
    const q4Btn = screen.getByRole("button", { name: /^Câu 4\b/i });
    fireEvent.click(q4Btn);
    expect(onSelectIndex).toHaveBeenCalledWith(3);

    // Filter: Đã đánh dấu -> only q-2 (index 1) and q-5 (index 4)
    fireEvent.click(screen.getByRole("button", { name: /^Đã đánh dấu/i }));
    expect(screen.queryByRole("button", { name: /^Câu 4\b/i })).toBeNull();
    const q5Btn = screen.getByRole("button", { name: /^Câu 5\b/i });
    fireEvent.click(q5Btn);
    expect(onSelectIndex).toHaveBeenCalledWith(4);

    // Back to Tất cả -> all 5 buttons visible
    fireEvent.click(screen.getByRole("button", { name: /^Tất cả/i }));
    expect(screen.getByRole("button", { name: /^Câu 1\b/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Câu 3\b/i })).toBeTruthy();
  });

  it("shows empty filter feedback when all questions are answered or none are flagged", () => {
    const questionIds = ["q-1", "q-2"];
    const answers = { "q-1": 0, "q-2": 1 };
    const flaggedIds = new Set<string>();

    render(
      <ExamNavigator
        questionIds={questionIds}
        currentIndex={0}
        answers={answers}
        flaggedIds={flaggedIds}
        onSelectIndex={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Chưa làm/i }));
    expect(
      screen.getByText(/Tất cả câu hỏi đã được chọn đáp án/i)
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Đã đánh dấu/i }));
    expect(
      screen.getByText(/Chưa có câu nào được đánh dấu/i)
    ).toBeTruthy();
  });
});
