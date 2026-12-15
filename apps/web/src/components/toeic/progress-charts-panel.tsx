"use client";

import React, { useMemo, useState } from "react";
import {
  Award,
  BarChart3,
  ListChecks,
  Play,
  Target,
  TrendingUp,
} from "lucide-react";
import type {
  ScoreTrendPoint,
  ToeicAnalyticsSummary,
} from "@/lib/toeic/analytics";
import { SKILL_LABELS_VI } from "@/lib/toeic/scoring";
import type { DiagnosticSkill } from "@/types/domain";

export interface ProgressChartsPanelProps {
  analytics: ToeicAnalyticsSummary;
  targetScore: number;
  onStartWeaknessDrill: (skill: DiagnosticSkill, subtopic: string) => void;
  onStartFirstTest: () => void;
}

const SVG_WIDTH = 640;
const SVG_HEIGHT = 220;
const PAD_LEFT = 46;
const PAD_RIGHT = 24;
const PAD_TOP = 20;
const PAD_BOTTOM = 34;
const PLOT_WIDTH = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_HEIGHT = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;
const MAX_TOEIC_SCORE = 990;
const Y_GRID_VALUES = [0, 300, 600, 900] as const;

function clampTargetScore(value: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 750;
  }
  return Math.max(450, Math.min(990, Math.round(value)));
}

function formatTargetLabel(score: number): string {
  return score >= 900 ? "900+" : String(score);
}

function clampBandScore(value: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(MAX_TOEIC_SCORE, value));
}

function scoreToSvgY(score: number): number {
  const safe = clampBandScore(score);
  const y = PAD_TOP + ((MAX_TOEIC_SCORE - safe) / MAX_TOEIC_SCORE) * PLOT_HEIGHT;
  return Number(y.toFixed(2));
}

function indexToSvgX(index: number, count: number): number {
  if (count <= 1) {
    return Number((PAD_LEFT + PLOT_WIDTH / 2).toFixed(2));
  }
  const safeIdx = Math.max(0, Math.min(count - 1, index));
  const x = PAD_LEFT + (safeIdx / (count - 1)) * PLOT_WIDTH;
  return Number(x.toFixed(2));
}

function shouldShowXAxisLabel(index: number, total: number): boolean {
  if (total <= 7) return true;
  if (index === 0 || index === total - 1) return true;
  const step = Math.ceil(total / 5);
  return index % step === 0;
}

export function ProgressChartsPanel({
  analytics,
  targetScore,
  onStartWeaknessDrill,
  onStartFirstTest,
}: ProgressChartsPanelProps) {
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);

  const safeTarget = clampTargetScore(targetScore);
  const targetLabel = formatTargetLabel(safeTarget);
  const targetY = scoreToSvgY(safeTarget);

  const trendPoints = useMemo(
    () => analytics.scoreTrend.slice(-20),
    [analytics.scoreTrend]
  );

  const plottedPoints = useMemo(
    () =>
      trendPoints.map((point, idx) => ({
        point,
        x: indexToSvgX(idx, trendPoints.length),
        y: scoreToSvgY(point.estimatedScore),
        index: idx,
      })),
    [trendPoints]
  );

  const polylineAttr = useMemo(() => {
    if (plottedPoints.length < 2) return "";
    return plottedPoints.map((item) => `${item.x},${item.y}`).join(" ");
  }, [plottedPoints]);

  const activePoint: ScoreTrendPoint | null = useMemo(() => {
    if (trendPoints.length === 0) return null;
    if (selectedPointId) {
      const found = trendPoints.find((p) => p.id === selectedPointId);
      if (found) return found;
    }
    return trendPoints[trendPoints.length - 1];
  }, [selectedPointId, trendPoints]);

  if (analytics.totalAttempts === 0) {
    return (
      <section className="bento-tile space-y-4 rounded-[22px] border border-[var(--border)] bg-[var(--surface)] p-4 text-center sm:p-6">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)]">
          <BarChart3 className="h-5 w-5" strokeWidth={1.65} />
        </div>
        <div className="space-y-1.5">
          <h2 className="font-editorial text-base font-semibold text-[var(--text)]">
            Chưa có dữ liệu tiến độ
          </h2>
          <p className="mx-auto max-w-md text-xs leading-relaxed text-[var(--text-muted)]">
            Hoàn thành bài kiểm tra đầu tiên để theo dõi xu hướng điểm số từ 0
            đến 990, độ chính xác từng kỹ năng và chủ điểm cần ưu tiên.
          </p>
        </div>
        <div>
          <button
            type="button"
            onClick={onStartFirstTest}
            className="ui-btn-primary h-9 px-4 text-xs"
          >
            <Play className="h-3.5 w-3.5" strokeWidth={1.65} />
            <span>Bắt đầu bài kiểm tra</span>
          </button>
        </div>
      </section>
    );
  }

  const drillAttempts = Math.max(
    0,
    analytics.totalAttempts - analytics.bandAttempts
  );

  return (
    <section className="space-y-5">
      {/* 4 Monochrome KPI Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        <div className="bento-tile space-y-1.5 rounded-[22px] border border-[var(--border)] bg-[var(--surface)] p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-subtle)] sm:text-xs">
            <span>Điểm gần nhất</span>
            <TrendingUp className="h-3.5 w-3.5 shrink-0" strokeWidth={1.65} />
          </div>
          <div className="tabular-nums text-xl font-bold tracking-tight text-[var(--text)] sm:text-2xl">
            {analytics.latestScore !== null ? analytics.latestScore : "—"}
          </div>
          <div className="tabular-nums text-[11px] text-[var(--text-muted)] sm:text-xs">
            {analytics.scoreDelta !== null
              ? `${analytics.scoreDelta > 0 ? `+${analytics.scoreDelta}` : analytics.scoreDelta} điểm so với lần trước`
              : analytics.latestScore !== null
                ? "Từ bài đánh giá 4 kỹ năng gần nhất"
                : "Chưa có bài đánh giá 4 kỹ năng"}
          </div>
        </div>

        <div className="bento-tile space-y-1.5 rounded-[22px] border border-[var(--border)] bg-[var(--surface)] p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-subtle)] sm:text-xs">
            <span>Điểm cao nhất</span>
            <Award className="h-3.5 w-3.5 shrink-0" strokeWidth={1.65} />
          </div>
          <div className="tabular-nums text-xl font-bold tracking-tight text-[var(--text)] sm:text-2xl">
            {analytics.bestScore !== null ? analytics.bestScore : "—"}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] sm:text-xs">
            {analytics.bandAttempts > 0
              ? `Mục tiêu đang đặt: ${targetLabel}`
              : "Hoàn thành bài 4 kỹ năng để đo mốc điểm"}
          </div>
        </div>

        <div className="bento-tile space-y-1.5 rounded-[22px] border border-[var(--border)] bg-[var(--surface)] p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-subtle)] sm:text-xs">
            <span>Tổng lượt làm bài</span>
            <ListChecks className="h-3.5 w-3.5 shrink-0" strokeWidth={1.65} />
          </div>
          <div className="tabular-nums text-xl font-bold tracking-tight text-[var(--text)] sm:text-2xl">
            {analytics.totalAttempts}
          </div>
          <div className="tabular-nums text-[11px] text-[var(--text-muted)] sm:text-xs">
            {analytics.bandAttempts} bài 4 kỹ năng · {drillAttempts} bài luyện
            điểm yếu
          </div>
        </div>

        <div className="bento-tile space-y-1.5 rounded-[22px] border border-[var(--border)] bg-[var(--surface)] p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-subtle)] sm:text-xs">
            <span>Khoảng cách mục tiêu</span>
            <Target className="h-3.5 w-3.5 shrink-0" strokeWidth={1.65} />
          </div>
          <div className="tabular-nums text-xl font-bold tracking-tight text-[var(--text)] sm:text-2xl">
            {analytics.gapToTarget === null
              ? "—"
              : analytics.gapToTarget === 0
                ? "0 điểm"
                : `${analytics.gapToTarget} điểm`}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] sm:text-xs">
            {analytics.gapToTarget === null
              ? `Mục tiêu: ${targetLabel}`
              : analytics.gapToTarget === 0
                ? `Đã chạm mốc ${targetLabel}`
                : `Hướng tới mốc ${targetLabel}`}
          </div>
        </div>
      </div>

      {/* Monochrome SVG Score Trend Line Chart */}
      <div className="bento-tile space-y-3 rounded-[22px] border border-[var(--border)] bg-[var(--surface)] p-3.5 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-editorial text-base font-semibold text-[var(--text)]">
              Biểu đồ xu hướng điểm (0–990)
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-subtle)]">
              Tổng hợp tối đa 20 lần làm bài 4 kỹ năng gần nhất so với mốc mục
              tiêu {targetLabel}.
            </p>
          </div>
          {activePoint && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-1.5 text-xs">
              <span className="tabular-nums font-semibold text-[var(--text)]">
                {activePoint.estimatedScore} điểm
              </span>
              <span className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text)]">
                {activePoint.sourceLabelVi}
              </span>
              <span className="tabular-nums text-[var(--text-muted)]">
                {activePoint.totalCorrect}/{activePoint.totalQuestions} câu đúng
              </span>
              <span className="tabular-nums text-[var(--text-subtle)]">
                {activePoint.fullDateLabel || activePoint.dateLabel}
              </span>
            </div>
          )}
        </div>

        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            role="img"
            aria-label="Biểu đồ xu hướng điểm TOEIC theo thời gian"
            className="h-auto w-full min-w-[380px] sm:min-w-[440px]"
          >
            {/* Horizontal gridlines & Y-axis labels */}
            {Y_GRID_VALUES.map((val) => {
              const y = scoreToSvgY(val);
              return (
                <g key={`grid-${val}`}>
                  <line
                    x1={PAD_LEFT}
                    y1={y}
                    x2={SVG_WIDTH - PAD_RIGHT}
                    y2={y}
                    stroke="var(--border)"
                    strokeWidth={1}
                  />
                  <text
                    x={PAD_LEFT - 8}
                    y={y + 4}
                    textAnchor="end"
                    fontSize={10}
                    fill="var(--text-subtle)"
                  >
                    {val}
                  </text>
                </g>
              );
            })}

            {/* Dashed horizontal target line */}
            <line
              x1={PAD_LEFT}
              y1={targetY}
              x2={SVG_WIDTH - PAD_RIGHT}
              y2={targetY}
              stroke="var(--text-subtle)"
              strokeWidth={1.25}
              strokeDasharray="5 4"
            />
            <text
              x={SVG_WIDTH - PAD_RIGHT}
              y={Math.max(12, targetY - 5)}
              textAnchor="end"
              fontSize={10}
              fontWeight={600}
              fill="var(--text-muted)"
            >
              Mục tiêu {targetLabel}
            </text>

            {/* Polyline when >= 2 points */}
            {polylineAttr && (
              <polyline
                points={polylineAttr}
                fill="none"
                stroke="var(--text)"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}

            {/* Data point markers */}
            {plottedPoints.map(({ point, x, y, index }) => {
              const isActive = activePoint?.id === point.id;
              return (
                <g key={point.id}>
                  {isActive && (
                    <circle
                      cx={x}
                      cy={y}
                      r={9}
                      fill="none"
                      stroke="var(--border-strong)"
                      strokeWidth={1.5}
                      pointerEvents="none"
                    />
                  )}
                  <circle
                    role="button"
                    tabIndex={0}
                    cx={x}
                    cy={y}
                    r={isActive ? 6 : 5}
                    fill={isActive ? "var(--text)" : "var(--surface)"}
                    stroke="var(--text)"
                    strokeWidth={2}
                    className="cursor-pointer"
                    aria-label={`${point.dateLabel} · ${point.sourceLabelVi} · ${point.estimatedScore} điểm · ${point.totalCorrect}/${point.totalQuestions} câu đúng`}
                    onClick={() => setSelectedPointId(point.id)}
                    onMouseEnter={() => setSelectedPointId(point.id)}
                    onFocus={() => setSelectedPointId(point.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedPointId(point.id);
                      }
                    }}
                  />
                  {plottedPoints.length === 1 && (
                    <text
                      x={x}
                      y={y < 36 ? y + 18 : y - 12}
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={600}
                      fill="var(--text)"
                    >
                      {point.estimatedScore} điểm · {point.dateLabel}
                    </text>
                  )}
                  {shouldShowXAxisLabel(index, plottedPoints.length) && (
                    <text
                      x={x}
                      y={SVG_HEIGHT - 10}
                      textAnchor="middle"
                      fontSize={10}
                      fill="var(--text-subtle)"
                    >
                      {point.dateLabel}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        {trendPoints.length === 0 && (
          <p className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3.5 py-2.5 text-xs text-[var(--text-muted)]">
            Chưa có bài kiểm tra 4 kỹ năng để vẽ đường xu hướng. Hoàn thành Đề
            chuẩn, Mini Mock hoặc Half Mock để xem tiến triển điểm số.
          </p>
        )}
      </div>

      {/* 4-Skill Accuracy Bars & Top 6 Weak Subtopics */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="bento-tile space-y-4 rounded-[22px] border border-[var(--border)] bg-[var(--surface)] p-3.5 sm:p-5 lg:col-span-6">
          <div className="flex items-center justify-between">
            <h2 className="font-editorial text-base font-semibold text-[var(--text)]">
              Độ chính xác theo 4 kỹ năng
            </h2>
            <span className="text-xs text-[var(--text-subtle)]">
              Trung bình tích lũy
            </span>
          </div>

          <div className="space-y-3.5">
            {analytics.skillBreakdown.map((item) => {
              const untested = item.averagePercent === null;
              const barWidth = untested
                ? 0
                : Math.max(0, Math.min(100, item.averagePercent ?? 0));
              return (
                <div key={item.skill} className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[var(--text)]">
                      {item.labelVi}
                    </span>

                    {untested ? (
                      <span className="rounded border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-subtle)]">
                        Chưa kiểm tra
                      </span>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums font-medium text-[var(--text)]">
                          {item.averagePercent}%{" "}
                          <span className="text-[var(--text-subtle)]">
                            ({item.totalCorrect}/{item.totalQuestions})
                          </span>
                        </span>
                        {item.latestPercent !== null && (
                          <span className="tabular-nums rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px] text-[var(--text-muted)]">
                            Gần nhất: {item.latestPercent}%
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="h-2 w-full overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface-muted)]">
                    <div
                      className="h-full bg-[var(--accent)] transition-all duration-300"
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bento-tile space-y-4 rounded-[22px] border border-[var(--border)] bg-[var(--surface)] p-3.5 sm:p-5 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <h2 className="font-editorial text-base font-semibold text-[var(--text)]">
              Chủ điểm cần ưu tiên
            </h2>
            <span className="text-xs text-[var(--text-subtle)]">
              Tối đa 6 chủ điểm sai nhiều nhất
            </span>
          </div>

          {analytics.weakSubtopics.length === 0 ? (
            <p className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-4 text-xs leading-relaxed text-[var(--text-muted)]">
              Chưa ghi nhận chủ điểm sai lặp lại. Các câu làm sai sẽ được tổng
              hợp tại đây để bạn luyện tập trọng tâm.
            </p>
          ) : (
            <div className="space-y-2.5">
              {analytics.weakSubtopics.slice(0, 6).map((item) => (
                <div
                  key={`${item.skill}::${item.subtopic}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text)]">
                        {SKILL_LABELS_VI[item.skill]}
                      </span>
                      <span
                        className="tabular-nums rounded border px-1.5 py-0.5 text-[11px] font-medium"
                        style={{
                          backgroundColor: "var(--status-warn-bg)",
                          borderColor: "var(--status-warn-border)",
                          color: "var(--status-warn)",
                        }}
                      >
                        Sai {item.missCount} lần
                      </span>
                    </div>
                    <div className="truncate text-xs font-medium text-[var(--text)]">
                      {item.subtopic}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onStartWeaknessDrill(item.skill, item.subtopic)
                    }
                    className="ui-btn-outline h-9 shrink-0 px-2.5 text-xs sm:h-8"
                  >
                    <Target className="h-3.5 w-3.5" strokeWidth={1.65} />
                    <span>Luyện 10 câu</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
