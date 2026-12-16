import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  TOEIC_GRAMMAR_MODULES,
  TOEIC_GRAMMAR_QUESTIONS,
} from "@/data/toeic-grammar";
import { TOEIC_PART7_CLUSTERS } from "@/data/toeic-reading-part7";
import { ReadingGrammarView } from "./reading-grammar-view";

vi.mock("@/components/auth/auth-provider", () => ({
  useOptionalAuth: () => ({
    isDemoMode: true,
    user: { uid: "demo-user", email: "demo@nook.local" },
  }),
}));

describe("ReadingGrammarView (Part 5-6 Grammar + Part 7 Multi-Passage)", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders all 6 Grammar modules, reveals 5s formula hint on answer, and saves missed questions", async () => {
    const onRecordMistakes = vi.fn();
    const { container } = render(
      <ReadingGrammarView onRecordMistakes={onRecordMistakes} />
    );

    // Zero internal technical jargon in rendered UI
    expect(container.textContent).not.toMatch(
      /\b(Firestore|Firebase|API|SDK|Vercel|Render|JSON|Zod)\b/
    );

    // All 6 grammar modules rendered as filter pills
    for (const mod of TOEIC_GRAMMAR_MODULES) {
      expect(
        screen.getByRole("button", { name: new RegExp(mod.shortTitle, "i") })
      ).toBeTruthy();
    }

    // Answer the first question in pos_reflex WRONGLY to trigger instant feedback & mistake save
    const firstQ = TOEIC_GRAMMAR_QUESTIONS.find(
      (q) => q.topicId === "pos_reflex"
    )!;
    const wrongIdx = (firstQ.correctIndex + 1) % 4;
    const wrongBtn = screen.getByRole("button", {
      name: new RegExp(firstQ.options[wrongIdx].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    });
    fireEvent.click(wrongBtn);

    expect(screen.getByText(/Công thức phản xạ:/i)).toBeTruthy();
    expect(screen.getByText(firstQ.explanationVi)).toBeTruthy();

    const saveMistakesBtn = screen.getByRole("button", {
      name: /Lưu câu sai vào Sổ lỗi sai/i,
    });
    await act(async () => {
      fireEvent.click(saveMistakesBtn);
    });

    expect(onRecordMistakes).toHaveBeenCalledTimes(1);
    const recorded = onRecordMistakes.mock.calls[0][0];
    expect(recorded).toHaveLength(1);
    expect(recorded[0].skill).toBe("grammar");
  });

  it("switches to Part 7 Split-Screen, toggles bilingual Vietnamese & evidence, and grades 5 questions", async () => {
    const onRecordMistakes = vi.fn();
    render(
      <ReadingGrammarView
        initialSubTab="part7"
        onRecordMistakes={onRecordMistakes}
      />
    );

    const firstCluster = TOEIC_PART7_CLUSTERS[0];
    expect(screen.getByText(firstCluster.title)).toBeTruthy();
    expect(screen.getByText(firstCluster.documents[0].title)).toBeTruthy();

    // Bilingual translation hidden initially, then visible on toggle
    const firstViText = firstCluster.documents[0].blocks[0].vi;
    expect(screen.queryByText(firstViText)).toBeNull();

    const bilingualBtn = screen.getByRole("button", {
      name: /Dịch song ngữ/i,
    });
    fireEvent.click(bilingualBtn);
    expect(bilingualBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(firstViText)).toBeTruthy();

    // Pick answers (first question right, second wrong) and submit
    const q1 = firstCluster.questions[0];
    const q2 = firstCluster.questions[1];
    const qArticles = screen.getAllByRole("article");
    expect(qArticles.length).toBeGreaterThanOrEqual(5);

    const q1Card = screen
      .getByText(new RegExp(`^Câu ${q1.number}$`))
      .closest("article") as HTMLElement;
    fireEvent.click(
      within(q1Card).getByRole("button", {
        name: new RegExp(q1.options[q1.correctIndex].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
      })
    );

    const q2Card = screen
      .getByText(new RegExp(`^Câu ${q2.number}$`))
      .closest("article") as HTMLElement;
    const wrongQ2Idx = (q2.correctIndex + 1) % 4;
    fireEvent.click(
      within(q2Card).getByRole("button", {
        name: new RegExp(q2.options[wrongQ2Idx].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
      })
    );

    const submitBtn = screen.getByRole("button", {
      name: /Nộp bài & Chấm điểm/i,
    });
    await act(async () => {
      fireEvent.click(submitBtn);
    });

    // 4 missed questions (q2 wrong + q3..q5 unanswered) saved into mistake bank
    expect(onRecordMistakes).toHaveBeenCalledTimes(1);
    expect(onRecordMistakes.mock.calls[0][0]).toHaveLength(4);
    expect(onRecordMistakes.mock.calls[0][0][0].skill).toBe("reading");

    // Evidence explanation visible after grading
    expect(screen.getByText(q1.explanationVi)).toBeTruthy();
  });

  it("updates active sub-tab when initialSubTab and navigationToken change", () => {
    const { rerender } = render(
      <ReadingGrammarView initialSubTab="grammar" navigationToken={1} />
    );

    expect(
      screen.getByRole("tab", { name: /Ngữ pháp & Phản xạ/i }).getAttribute(
        "aria-selected"
      )
    ).toBe("true");

    rerender(<ReadingGrammarView initialSubTab="part7" navigationToken={2} />);
    expect(
      screen.getByRole("tab", { name: /Đọc hiểu Đa đoạn/i }).getAttribute(
        "aria-selected"
      )
    ).toBe("true");
  });
});
