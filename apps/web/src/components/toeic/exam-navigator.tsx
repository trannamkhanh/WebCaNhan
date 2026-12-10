"use client";

import React, { useMemo, useState } from "react";

export interface ExamNavigatorProps {
  questionIds: readonly string[];
  currentIndex: number;
  answers: Record<string, number>;
  flaggedIds: ReadonlySet<string>;
  onSelectIndex: (index: number) => void;
}

type NavigatorFilter = "all" | "unanswered" | "flagged";

export function ExamNavigator({
  questionIds,
  currentIndex,
  answers,
  flaggedIds,
  onSelectIndex,
}: ExamNavigatorProps) {
  const [filter, setFilter] = useState<NavigatorFilter>("all");

  const items = useMemo(
    () =>
      questionIds.map((id, index) => {
        const rawAnswer = answers[id];
        const isAnswered =
          typeof rawAnswer === "number" && Number.isInteger(rawAnswer);
        const isFlagged = flaggedIds.has(id);
        const isCurrent = index === currentIndex;
        return { id, index, isAnswered, isFlagged, isCurrent };
      }),
    [questionIds, answers, flaggedIds, currentIndex]
  );

  const unansweredCount = useMemo(
    () => items.filter((item) => !item.isAnswered).length,
    [items]
  );
  const flaggedCount = useMemo(
    () => items.filter((item) => item.isFlagged).length,
    [items]
  );

  const visibleItems = useMemo(() => {
    if (filter === "unanswered") {
      return items.filter((item) => !item.isAnswered);
    }
    if (filter === "flagged") {
      return items.filter((item) => item.isFlagged);
    }
    return items;
  }, [filter, items]);

  return (
    <div className="ui-card space-y-3 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Lọc câu hỏi trong bảng điều hướng"
          className="flex max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar sm:flex-wrap sm:pb-0"
        >
          {(
            [
              { id: "all", label: `Tất cả (${items.length})` },
              { id: "unanswered", label: `Chưa làm (${unansweredCount})` },
              { id: "flagged", label: `Đã đánh dấu (${flaggedCount})` },
            ] as const
          ).map((pill) => {
            const active = filter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(pill.id)}
                className={`tabular-nums shrink-0 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors sm:py-1 ${
                  active
                    ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)]"
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        <div className="hidden flex-wrap items-center gap-3 text-[11px] text-[var(--text-subtle)] sm:flex">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-[var(--accent)]" />
            Đang xem
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm border border-[var(--border-strong)] bg-[var(--surface-muted)]" />
            Đã làm
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              className="h-2.5 w-2.5 rounded-sm border"
              style={{
                backgroundColor: "var(--status-warn-bg)",
                borderColor: "var(--status-warn-border)",
              }}
            />
            Đánh dấu
          </span>
        </div>
      </div>

      {visibleItems.length === 0 ? (
        <p className="rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2 text-xs text-[var(--text-muted)]">
          {filter === "unanswered"
            ? "Tất cả câu hỏi đã được chọn đáp án."
            : filter === "flagged"
              ? "Chưa có câu nào được đánh dấu phân vân."
              : "Không có câu hỏi nào."}
        </p>
      ) : (
        <div
          className="grid grid-cols-5 gap-1.5 sm:grid-cols-10"
          role="navigation"
          aria-label={`Điều hướng ${questionIds.length} câu hỏi`}
        >
          {visibleItems.map((item) => {
            const labelParts = [
              `Câu ${item.index + 1}`,
              item.isAnswered ? "Đã chọn đáp án" : "Chưa làm",
            ];
            if (item.isFlagged) {
              labelParts.push("Đã đánh dấu phân vân");
            }
            if (item.isCurrent) {
              labelParts.push("Đang xem");
            }

            let stateClass =
              "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)]";
            let inlineStyle: React.CSSProperties | undefined;

            if (item.isCurrent) {
              stateClass =
                "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]";
            } else if (item.isFlagged) {
              stateClass = "font-semibold";
              inlineStyle = {
                backgroundColor: "var(--status-warn-bg)",
                borderColor: "var(--status-warn-border)",
                color: "var(--status-warn)",
              };
            } else if (item.isAnswered) {
              stateClass =
                "border-[var(--border-strong)] bg-[var(--surface-muted)] text-[var(--text)] font-semibold";
            }

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectIndex(item.index)}
                aria-current={item.isCurrent ? "step" : undefined}
                aria-label={labelParts.join(" · ")}
                style={inlineStyle}
                className={`tabular-nums relative flex h-9 items-center justify-center rounded-md border text-xs font-medium transition-colors sm:h-8 ${stateClass}`}
              >
                {item.index + 1}
                {item.isFlagged && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: "var(--status-warn)" }}
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
