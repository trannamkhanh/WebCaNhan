import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ToeicAnalyticsSummary } from "@/lib/toeic/analytics";
import type { DiagnosticSkill } from "@/types/domain";
import { ProgressChartsPanel } from "./progress-charts-panel";

const BANNED_JARGON_REGEX =
  /\b(gemini|tts|pcm|wav|lcs|firestore|api|model|vercel|blob)\b/i;

function makeEmptyAnalytics(): ToeicAnalyticsSummary {
  return {
    scoreTrend: [],
    skillBreakdown: [
      {
        skill: "listening",
        labelVi: "Nghe hiểu",
        averagePercent: null,
        latestPercent: null,
        totalCorrect: 0,
        totalQuestions: 0,
        testedAttempts: 0,
      },
      {
        skill: "grammar",
        labelVi: "Ngữ pháp",
        averagePercent: null,
        latestPercent: null,
        totalCorrect: 0,
        totalQuestions: 0,
        testedAttempts: 0,
      },
      {
        skill: "vocabulary",
        labelVi: "Từ vựng",
        averagePercent: null,
        latestPercent: null,
        totalCorrect: 0,
        totalQuestions: 0,
        testedAttempts: 0,
      },
      {
        skill: "reading",
        labelVi: "Đọc hiểu",
        averagePercent: null,
        latestPercent: null,
        totalCorrect: 0,
        totalQuestions: 0,
        testedAttempts: 0,
      },
    ],
    weakSubtopics: [],
    latestScore: null,
    bestScore: null,
    scoreDelta: null,
    totalAttempts: 0,
    bandAttempts: 0,
    gapToTarget: null,
  };
}

function assertNoSvgNaN(container: HTMLElement) {
  const svgs = container.querySelectorAll("svg");
  for (const svg of svgs) {
    expect(svg.innerHTML).not.toMatch(/NaN|undefined/);
  }
}

describe("ProgressChartsPanel", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders clean empty state with CTA when totalAttempts === 0", () => {
    const onStartFirstTest = vi.fn();
    const { container } = render(
      <ProgressChartsPanel
        analytics={makeEmptyAnalytics()}
        targetScore={750}
        onStartWeaknessDrill={vi.fn()}
        onStartFirstTest={onStartFirstTest}
      />
    );

    expect(container.textContent).not.toMatch(BANNED_JARGON_REGEX);
    expect(screen.getByText(/Chưa có dữ liệu tiến độ/i)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: /Bắt đầu bài kiểm tra/i })
    );
    expect(onStartFirstTest).toHaveBeenCalledTimes(1);
  });

  it("renders 4 KPIs, SVG polyline & dashed target line, interactive dots, untested skills, and weak subtopic CTA", () => {
    const analytics: ToeicAnalyticsSummary = {
      scoreTrend: [
        {
          id: "d1",
          dateLabel: "01/12",
          fullDateLabel: "01/12/2026 09:00",
          estimatedScore: 550,
          totalCorrect: 8,
          totalQuestions: 16,
          testSource: "baseline",
          sourceLabelVi: "Đề chuẩn",
          createdAt: 1_700_000_100_000,
        },
        {
          id: "d2",
          dateLabel: "05/12",
          fullDateLabel: "05/12/2026 14:30",
          estimatedScore: 675,
          totalCorrect: 14,
          totalQuestions: 20,
          testSource: "mock_mini",
          sourceLabelVi: "Mini Mock",
          createdAt: 1_700_000_200_000,
        },
        {
          id: "d3",
          dateLabel: "10/12",
          fullDateLabel: "10/12/2026 19:15",
          estimatedScore: 710,
          totalCorrect: 28,
          totalQuestions: 40,
          testSource: "mock_half",
          sourceLabelVi: "Half Mock",
          createdAt: 1_700_000_300_000,
        },
      ],
      skillBreakdown: [
        {
          skill: "listening",
          labelVi: "Nghe hiểu",
          averagePercent: 72,
          latestPercent: 80,
          totalCorrect: 18,
          totalQuestions: 25,
          testedAttempts: 3,
        },
        {
          skill: "grammar",
          labelVi: "Ngữ pháp",
          averagePercent: 60,
          latestPercent: 65,
          totalCorrect: 15,
          totalQuestions: 25,
          testedAttempts: 3,
        },
        {
          skill: "vocabulary",
          labelVi: "Từ vựng",
          averagePercent: null,
          latestPercent: null,
          totalCorrect: 0,
          totalQuestions: 0,
          testedAttempts: 0,
        },
        {
          skill: "reading",
          labelVi: "Đọc hiểu",
          averagePercent: 55,
          latestPercent: 50,
          totalCorrect: 11,
          totalQuestions: 20,
          testedAttempts: 2,
        },
      ],
      weakSubtopics: [
        {
          skill: "grammar",
          subtopic: "Mệnh đề quan hệ",
          missCount: 5,
        },
        {
          skill: "listening",
          subtopic: "Part 3 — Suy luận ý định",
          missCount: 3,
        },
      ],
      latestScore: 710,
      bestScore: 710,
      scoreDelta: 35,
      totalAttempts: 4,
      bandAttempts: 3,
      gapToTarget: 40,
    };

    const onStartWeaknessDrill = vi.fn<
      (skill: DiagnosticSkill, subtopic: string) => void
    >(() => {});

    const { container } = render(
      <ProgressChartsPanel
        analytics={analytics}
        targetScore={750}
        onStartWeaknessDrill={onStartWeaknessDrill}
        onStartFirstTest={vi.fn()}
      />
    );

    expect(container.textContent).not.toMatch(BANNED_JARGON_REGEX);
    assertNoSvgNaN(container);

    // 4 KPI labels
    expect(screen.getByText("Điểm gần nhất")).toBeTruthy();
    expect(screen.getByText("Điểm cao nhất")).toBeTruthy();
    expect(screen.getByText("Tổng lượt làm bài")).toBeTruthy();
    expect(screen.getByText("Khoảng cách mục tiêu")).toBeTruthy();
    expect(screen.getByText(/\+35 điểm so với lần trước/i)).toBeTruthy();
    expect(screen.getByText("40 điểm")).toBeTruthy();

    // SVG polyline & dashed target line
    const svg = container.querySelector('svg[viewBox="0 0 640 220"]');
    expect(svg).toBeTruthy();
    const polyline = svg?.querySelector("polyline");
    expect(polyline?.getAttribute("points")).toBeTruthy();
    const targetLine = svg?.querySelector('line[stroke-dasharray]');
    expect(targetLine).toBeTruthy();

    // Click first point dot -> readout updates to 550 & Đề chuẩn & 8/16
    const firstDot = screen.getByRole("button", { name: /01\/12.*550/i });
    fireEvent.click(firstDot);
    expect(screen.getByText(/8\/16 câu đúng/i)).toBeTruthy();

    // Skill bars show "Chưa kiểm tra" for null vocabulary skill
    expect(screen.getByText("Chưa kiểm tra")).toBeTruthy();
    expect(screen.getByText(/72%/)).toBeTruthy();

    // Weak subtopics CTA
    const drillButtons = screen.getAllByRole("button", {
      name: /Luyện 10 câu/i,
    });
    expect(drillButtons).toHaveLength(2);
    fireEvent.click(drillButtons[0]);
    expect(onStartWeaknessDrill).toHaveBeenCalledWith(
      "grammar",
      "Mệnh đề quan hệ"
    );
  });

  it("handles single-point and zero-band-point histories without NaN SVG coordinates", () => {
    const singlePointAnalytics: ToeicAnalyticsSummary = {
      ...makeEmptyAnalytics(),
      scoreTrend: [
        {
          id: "single-1",
          dateLabel: "10/12",
          fullDateLabel: "10/12/2026 10:00",
          estimatedScore: 620,
          totalCorrect: 10,
          totalQuestions: 16,
          testSource: "baseline",
          sourceLabelVi: "Đề chuẩn",
          createdAt: 1_700_000_100_000,
        },
      ],
      latestScore: 620,
      bestScore: 620,
      totalAttempts: 1,
      bandAttempts: 1,
      gapToTarget: 130,
    };

    const { container, rerender } = render(
      <ProgressChartsPanel
        analytics={singlePointAnalytics}
        targetScore={750}
        onStartWeaknessDrill={vi.fn()}
        onStartFirstTest={vi.fn()}
      />
    );

    assertNoSvgNaN(container);
    const singleDot = screen.getByRole("button", { name: /10\/12.*620/i });
    const cx = Number(singleDot.getAttribute("cx"));
    const cy = Number(singleDot.getAttribute("cy"));
    expect(Number.isFinite(cx) && cx > 0).toBe(true);
    expect(Number.isFinite(cy) && cy > 0).toBe(true);

    // Weakness-only attempts (totalAttempts > 0, scoreTrend = [])
    rerender(
      <ProgressChartsPanel
        analytics={{
          ...makeEmptyAnalytics(),
          totalAttempts: 2,
          bandAttempts: 0,
        }}
        targetScore={750}
        onStartWeaknessDrill={vi.fn()}
        onStartFirstTest={vi.fn()}
      />
    );
    assertNoSvgNaN(container);
    expect(
      screen.getByText(/Chưa có bài kiểm tra 4 kỹ năng/i)
    ).toBeTruthy();

    // Zero scoreDelta renders "0 điểm so với lần trước" (never "+0")
    rerender(
      <ProgressChartsPanel
        analytics={{
          ...makeEmptyAnalytics(),
          scoreTrend: singlePointAnalytics.scoreTrend,
          latestScore: 620,
          bestScore: 620,
          scoreDelta: 0,
          totalAttempts: 2,
          bandAttempts: 2,
          gapToTarget: 130,
        }}
        targetScore={750}
        onStartWeaknessDrill={vi.fn()}
        onStartFirstTest={vi.fn()}
      />
    );
    expect(screen.getByText(/^0 điểm so với lần trước$/i)).toBeTruthy();
    expect(container.textContent).not.toContain("+0");
  });
});
