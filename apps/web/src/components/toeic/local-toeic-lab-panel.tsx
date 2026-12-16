"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Flag,
  Image as ImageIcon,
  RotateCcw,
  Trash2,
} from "lucide-react";

type SheetPresetId = "part1" | "part2" | "part4" | "listening100";

interface SheetPreset {
  id: SheetPresetId;
  label: string;
  start: number;
  end: number;
  choices: readonly ("A" | "B" | "C" | "D")[];
}

const SHEET_PRESETS: readonly SheetPreset[] = [
  {
    id: "part1",
    label: "Part 1 (1–10)",
    start: 1,
    end: 10,
    choices: ["A", "B", "C", "D"],
  },
  {
    id: "part2",
    label: "Part 2 (1–30)",
    start: 1,
    end: 30,
    choices: ["A", "B", "C"],
  },
  {
    id: "part4",
    label: "Part 4 (71–100)",
    start: 71,
    end: 100,
    choices: ["A", "B", "C", "D"],
  },
  {
    id: "listening100",
    label: "Listening (1–100)",
    start: 1,
    end: 100,
    choices: ["A", "B", "C", "D"],
  },
] as const;

interface LoadedPhoto {
  name: string;
  url: string;
}

/**
 * Parses pasted answer keys in either numbered (`1.A 2B 71:C`) or sequential (`ACBD...`) format.
 */
export function parseAnswerKeyText(
  raw: string,
  startNum: number,
  endNum: number
): Record<number, "A" | "B" | "C" | "D"> {
  const result: Record<number, "A" | "B" | "C" | "D"> = {};
  const trimmed = raw.trim();
  if (!trimmed) return result;

  const numberedMatches = Array.from(
    trimmed.matchAll(/\b(\d{1,3})\s*[.):\-]?\s*([ABCDabcd])\b/g)
  );
  if (numberedMatches.length > 0) {
    for (const m of numberedMatches) {
      const qNum = Number.parseInt(m[1], 10);
      const letter = m[2].toUpperCase() as "A" | "B" | "C" | "D";
      if (qNum >= startNum && qNum <= endNum) {
        result[qNum] = letter;
      }
    }
    return result;
  }

  const letters = trimmed
    .toUpperCase()
    .replace(/[^ABCD]/g, "")
    .split("") as Array<"A" | "B" | "C" | "D">;
  for (let i = 0; i < letters.length; i += 1) {
    const qNum = startNum + i;
    if (qNum > endNum) break;
    result[qNum] = letters[i];
  }
  return result;
}

/**
 * Estimates TOEIC Listening scaled score (5..495) from accuracy ratio.
 */
export function estimateListeningScale495(
  correct: number,
  total: number
): number {
  if (total <= 0) return 5;
  const ratio = Math.max(0, Math.min(1, correct / total));
  const raw = Math.round((ratio * 495) / 5) * 5;
  return Math.max(5, Math.min(495, raw));
}

export function LocalToeicLabPanel() {
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const photoUrlsRef = useRef<string[]>([]);

  const [photos, setPhotos] = useState<LoadedPhoto[]>([]);
  const [photoIndex, setPhotoIndex] = useState(0);

  const [presetId, setPresetId] = useState<SheetPresetId>("part1");
  const [answers, setAnswers] = useState<Record<number, "A" | "B" | "C" | "D">>(
    {}
  );
  const [flagged, setFlagged] = useState<Record<number, boolean>>({});
  const [answerKeyInput, setAnswerKeyInput] = useState("");
  const [gradedKey, setGradedKey] = useState<Record<
    number,
    "A" | "B" | "C" | "D"
  > | null>(null);

  const activePreset = useMemo(
    () =>
      SHEET_PRESETS.find((p) => p.id === presetId) ?? SHEET_PRESETS[0],
    [presetId]
  );

  const questionNumbers = useMemo(() => {
    const list: number[] = [];
    for (let n = activePreset.start; n <= activePreset.end; n += 1) {
      list.push(n);
    }
    return list;
  }, [activePreset.end, activePreset.start]);

  useEffect(() => {
    return () => {
      for (const u of photoUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
      photoUrlsRef.current = [];
    };
  }, []);

  const handleLoadPhotos = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const imageFiles = Array.from(fileList)
      .filter(
        (f) =>
          f.type.startsWith("image/") ||
          /\.(jpg|jpeg|png|webp)$/i.test(f.name)
      )
      .sort((a, b) =>
        a.name.localeCompare(b.name, undefined, {
          numeric: true,
          sensitivity: "base",
        })
      );

    if (imageFiles.length === 0) return;

    for (const prevUrl of photoUrlsRef.current) {
      URL.revokeObjectURL(prevUrl);
    }

    const nextPhotos: LoadedPhoto[] = imageFiles.map((file) => ({
      name: file.name,
      url: URL.createObjectURL(file),
    }));
    photoUrlsRef.current = nextPhotos.map((p) => p.url);
    setPhotos(nextPhotos);
    setPhotoIndex(0);
    setPresetId("part1");
  };

  const handleClearPhotos = () => {
    for (const u of photoUrlsRef.current) {
      URL.revokeObjectURL(u);
    }
    photoUrlsRef.current = [];
    setPhotos([]);
    setPhotoIndex(0);
  };

  const answeredCount = useMemo(
    () => questionNumbers.filter((n) => Boolean(answers[n])).length,
    [answers, questionNumbers]
  );

  const gradeSummary = useMemo(() => {
    if (!gradedKey) return null;
    const keyNums = questionNumbers.filter((n) => Boolean(gradedKey[n]));
    if (keyNums.length === 0) return null;
    let correct = 0;
    for (const n of keyNums) {
      if (answers[n] && answers[n] === gradedKey[n]) {
        correct += 1;
      }
    }
    return {
      correct,
      total: keyNums.length,
      scaled495: estimateListeningScale495(correct, keyNums.length),
    };
  }, [answers, gradedKey, questionNumbers]);

  const handleSelectPreset = (nextId: SheetPresetId) => {
    setPresetId(nextId);
    setGradedKey(null);
  };

  const handleGradeSheet = () => {
    const parsed = parseAnswerKeyText(
      answerKeyInput,
      activePreset.start,
      activePreset.end
    );
    if (Object.keys(parsed).length === 0) {
      setGradedKey(null);
      return;
    }
    setGradedKey(parsed);
  };

  const handleResetSheet = () => {
    setAnswers({});
    setFlagged({});
    setGradedKey(null);
  };

  const activePhoto = photos[photoIndex] ?? null;

  return (
    <div className="space-y-4">
      {/* 1. Local Part 1 Picture Deck Loader (for D:\TOEIC\Practice Test 1-3 & TEST 1-3) */}
      <section
        aria-label="Bộ tranh Part 1 từ máy tính"
        className="ui-card p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]">
              <ImageIcon className="h-4 w-4" strokeWidth={1.7} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--text)]">
                Bộ tranh Part 1 từ máy (D:\TOEIC)
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Chọn 10 ảnh <code className="font-mono">1.jpg – 10.jpg</code>{" "}
                trong thư mục Practice Test / TEST trên máy để ghép xem trực tiếp
                cùng băng nghe phía trên.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              multiple
              aria-label="Chọn bộ ảnh Part 1 từ máy tính"
              className="hidden"
              onChange={(e) => handleLoadPhotos(e.target.files)}
            />
            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              className="ui-btn-outline h-8 px-3 text-xs"
            >
              <ImageIcon className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>{photos.length > 0 ? "Đổi bộ ảnh" : "Nạp ảnh Part 1"}</span>
            </button>
            {photos.length > 0 && (
              <button
                type="button"
                onClick={handleClearPhotos}
                aria-label="Gỡ bộ ảnh Part 1"
                className="ui-btn-ghost h-8 w-8 p-0"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
              </button>
            )}
          </div>
        </div>

        {activePhoto && (
          <div className="mt-3.5 space-y-2.5">
            <div className="relative overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={activePhoto.url}
                alt={`Tranh Part 1 số ${photoIndex + 1}: ${activePhoto.name}`}
                className="mx-auto max-h-[340px] w-full object-contain"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={photoIndex === 0}
                  onClick={() => setPhotoIndex((i) => Math.max(0, i - 1))}
                  aria-label="Ảnh trước"
                  className="ui-btn-outline h-8 w-8 p-0 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" strokeWidth={1.7} />
                </button>
                <span className="tabular-nums font-mono text-xs font-medium text-[var(--text)]">
                  Tranh {photoIndex + 1} / {photos.length} ({activePhoto.name})
                </span>
                <button
                  type="button"
                  disabled={photoIndex >= photos.length - 1}
                  onClick={() =>
                    setPhotoIndex((i) => Math.min(photos.length - 1, i + 1))
                  }
                  aria-label="Ảnh tiếp theo"
                  className="ui-btn-outline h-8 w-8 p-0 disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" strokeWidth={1.7} />
                </button>
              </div>

              <div className="flex flex-wrap gap-1">
                {photos.map((p, idx) => (
                  <button
                    key={`${p.name}-${idx}`}
                    type="button"
                    onClick={() => setPhotoIndex(idx)}
                    aria-pressed={idx === photoIndex}
                    className={`tabular-nums h-7 min-w-7 rounded-md border px-1.5 font-mono text-[11px] font-medium transition-colors ${
                      idx === photoIndex
                        ? "border-[var(--border-strong)] bg-[var(--accent)] text-[var(--accent-fg)]"
                        : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    {idx + 1}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 2. Interactive ETS Listening Answer Sheet */}
      <section
        aria-label="Phiếu tô đáp án luyện nghe"
        className="ui-card p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]">
              <ClipboardCheck className="h-4 w-4" strokeWidth={1.7} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--text)]">
                Phiếu tô đáp án chuẩn ETS
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                Tô đáp án trực tiếp khi nghe tệp MP3 từ máy, cắm cờ câu phân vân
                và dán chuỗi đáp án để chấm thang 495.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="tabular-nums rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-1 font-mono text-[11px] text-[var(--text)]">
              {answeredCount}/{questionNumbers.length} câu
            </span>
            {answeredCount > 0 && (
              <button
                type="button"
                onClick={handleResetSheet}
                className="ui-btn-ghost h-8 px-2 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Xóa phiếu</span>
              </button>
            )}
          </div>
        </div>

        {/* Preset Selector */}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {SHEET_PRESETS.map((preset) => {
            const active = preset.id === presetId;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => handleSelectPreset(preset.id)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  active
                    ? "border-[var(--border-strong)] bg-[var(--accent)] text-[var(--accent-fg)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Bubble Grid */}
        <div className="mt-3 max-h-[300px] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/35 p-2.5">
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {questionNumbers.map((num) => {
              const chosen = answers[num];
              const isFlagged = Boolean(flagged[num]);
              const expected = gradedKey?.[num];
              const isRight = expected ? chosen === expected : null;

              return (
                <div
                  key={num}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="tabular-nums w-7 font-mono text-[11px] font-semibold text-[var(--text)]">
                      {num}.
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setFlagged((prev) => ({ ...prev, [num]: !prev[num] }))
                      }
                      aria-label={`Đánh dấu phân vân câu ${num}`}
                      aria-pressed={isFlagged}
                      className={`inline-flex h-5 w-5 items-center justify-center rounded transition-colors ${
                        isFlagged
                          ? "text-[var(--status-warn)]"
                          : "text-[var(--text-subtle)] hover:text-[var(--text)]"
                      }`}
                    >
                      <Flag className="h-3 w-3" strokeWidth={1.8} />
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    {activePreset.choices.map((letter) => {
                      const picked = chosen === letter;
                      const showCorrect = expected === letter;
                      const showWrong =
                        expected !== undefined && picked && !isRight;

                      return (
                        <button
                          key={letter}
                          type="button"
                          onClick={() =>
                            setAnswers((prev) => ({ ...prev, [num]: letter }))
                          }
                          aria-label={`Câu ${num} chọn ${letter}`}
                          aria-pressed={picked}
                          className={`h-6 w-6 rounded-full border font-mono text-[11px] font-semibold transition-colors ${
                            showCorrect || showWrong
                              ? ""
                              : picked
                                ? "border-[var(--border-strong)] bg-[var(--accent)] text-[var(--accent-fg)]"
                                : "border-[var(--border)] bg-[var(--surface-muted)]/50 text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
                          }`}
                          style={
                            showCorrect
                              ? {
                                  backgroundColor: "var(--status-ok-bg)",
                                  borderColor: "var(--status-ok-border)",
                                  color: "var(--status-ok)",
                                }
                              : showWrong
                                ? {
                                    backgroundColor: "var(--status-err-bg)",
                                    borderColor: "var(--status-err-border)",
                                    color: "var(--status-err)",
                                  }
                                : undefined
                          }
                        >
                          {letter}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Paste Key Auto-Grader */}
        <div className="mt-3 space-y-2 border-t border-[var(--border)] pt-3">
          <label
            htmlFor="local-lab-answer-key"
            className="block text-xs font-medium text-[var(--text)]"
          >
            Chấm điểm nhanh bằng chuỗi đáp án
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="local-lab-answer-key"
              type="text"
              value={answerKeyInput}
              onChange={(e) => setAnswerKeyInput(e.target.value)}
              placeholder="Ví dụ: 1A 2C 3B 4D... hoặc ACBDACBD..."
              className="ui-input h-9 flex-1 px-3 font-mono text-xs"
            />
            <button
              type="button"
              disabled={!answerKeyInput.trim()}
              onClick={handleGradeSheet}
              className="ui-btn-primary h-9 shrink-0 px-3.5 text-xs"
            >
              <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Chấm phiếu</span>
            </button>
          </div>

          {gradeSummary && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
              style={{
                backgroundColor: "var(--status-ok-bg)",
                borderColor: "var(--status-ok-border)",
                color: "var(--status-ok)",
              }}
            >
              <span className="font-semibold">
                Đúng {gradeSummary.correct}/{gradeSummary.total} câu (
                {Math.round((gradeSummary.correct / gradeSummary.total) * 100)}%)
              </span>
              <span className="font-mono font-semibold">
                Quy đổi Listening ước tính: {gradeSummary.scaled495} / 495
              </span>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
