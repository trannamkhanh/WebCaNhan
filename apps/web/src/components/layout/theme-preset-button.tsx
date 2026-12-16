"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { Check, Palette, Sparkles, X } from "lucide-react";
import {
  THEME_PRESETS,
  useTheme,
  type ThemeMotionLevel,
} from "./theme-provider";

const MOTION_OPTIONS: readonly { id: ThemeMotionLevel; label: string }[] = [
  { id: "off", label: "Tắt" },
  { id: "subtle", label: "Nhẹ" },
  { id: "full", label: "Vừa" },
] as const;

export interface ThemePresetButtonProps {
  compact?: boolean;
  rounded?: "default" | "full";
  align?: "right" | "left";
}

export function ThemePresetButton({
  compact = false,
  rounded = "default",
  align = "right",
}: ThemePresetButtonProps) {
  const { preset, setPreset, motion, setMotion } = useTheme();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const popoverId = useId();

  const activePreset =
    THEME_PRESETS.find((item) => item.id === preset) ?? THEME_PRESETS[0];

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (rootRef.current && target && !rootRef.current.contains(target)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown, {
      passive: true,
    });
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const shapeClass = rounded === "full" ? "rounded-full" : "";
  const triggerSizeClass = compact
    ? "h-9 px-2.5 gap-1.5"
    : "h-9 w-9 p-0 sm:h-8 sm:w-auto sm:gap-1.5 sm:px-2.5";

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Chọn khung theme động"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? popoverId : undefined}
        title={`Khung theme: ${activePreset.label}`}
        className={`ui-btn-outline ${shapeClass} ${triggerSizeClass} text-xs text-[var(--text-muted)] hover:text-[var(--text)]`}
      >
        <span className="relative inline-flex shrink-0 items-center justify-center">
          <Palette className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          {!compact && (
            <span
              aria-hidden="true"
              className="absolute -right-1 -bottom-1 h-2 w-2 rounded-full border border-[var(--surface)] sm:hidden"
              style={{ backgroundColor: activePreset.swatches[1] }}
            />
          )}
        </span>

        <span
          aria-hidden="true"
          className={`${
            compact ? "inline-flex" : "hidden sm:inline-flex"
          } items-center -space-x-1`}
        >
          {activePreset.swatches.map((hex, idx) => (
            <span
              key={idx}
              className="h-2.5 w-2.5 rounded-full border border-[var(--surface)]"
              style={{ backgroundColor: hex }}
            />
          ))}
        </span>

        {!compact && (
          <span className="hidden text-[12px] font-medium text-[var(--text)] md:inline">
            {activePreset.shortLabel}
          </span>
        )}
      </button>

      {open && (
        <div
          id={popoverId}
          role="dialog"
          aria-label="Chọn khung theme động"
          className={`absolute top-full z-50 mt-2 w-[min(19.5rem,calc(100vw-1.5rem))] rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] p-3 text-[var(--text)] shadow-xl ${
            align === "left" ? "left-0" : "right-0"
          }`}
        >
          <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold text-[var(--text)]">
                Khung theme động
              </div>
              <div className="text-[11px] text-[var(--text-subtle)]">
                Đổi màu khung &amp; hiệu ứng nền ngay lập tức
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Đóng bảng chọn theme"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-transparent text-[var(--text-muted)] transition-colors hover:border-[var(--border)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.8} />
            </button>
          </div>

          <div className="space-y-1">
            {THEME_PRESETS.map((item) => {
              const active = item.id === preset;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPreset(item.id)}
                  aria-pressed={active}
                  className={`flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-all duration-150 ${
                    active
                      ? "border-[var(--border-strong)] bg-[var(--surface-muted)] text-[var(--text)]"
                      : "border-transparent bg-transparent text-[var(--text-muted)] hover:border-[var(--border)] hover:bg-[var(--surface-muted)]/60 hover:text-[var(--text)]"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="inline-flex shrink-0 items-center -space-x-1"
                  >
                    {item.swatches.map((hex, idx) => (
                      <span
                        key={idx}
                        className="h-3.5 w-3.5 rounded-full border border-[var(--surface)]"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-semibold text-[var(--text)]">
                      {item.label}
                    </span>
                    <span className="block truncate text-[11px] text-[var(--text-subtle)]">
                      {item.description}
                    </span>
                  </span>

                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center">
                    {active && (
                      <Check
                        className="h-3.5 w-3.5 text-[var(--text)]"
                        strokeWidth={2.2}
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-2.5 border-t border-[var(--border)] pt-2.5">
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-muted)]">
                <Sparkles className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Hiệu ứng nền</span>
              </span>

              <div
                role="group"
                aria-label="Mức hiệu ứng nền"
                className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-0.5"
              >
                {MOTION_OPTIONS.map((opt) => {
                  const selected = motion === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMotion(opt.id)}
                      aria-pressed={selected}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        selected
                          ? "bg-[var(--surface)] text-[var(--text)] shadow-2xs"
                          : "text-[var(--text-muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
