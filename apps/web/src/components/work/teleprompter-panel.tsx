"use client";

import React, {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  Clock,
  FileText,
  FlipHorizontal2,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  ScrollText,
  X,
} from "lucide-react";
import { collection, getDocs, limit, orderBy, query } from "firebase/firestore";
import { useOptionalAuth } from "@/components/auth/auth-provider";
import { getFirestoreDb, isFirebaseConfigured } from "@/lib/firebase/client";
import {
  MAX_TELEPROMPTER_SPEED,
  MIN_TELEPROMPTER_SPEED,
  TELEPROMPTER_TIMER_PRESETS,
  clampTeleprompterSpeed,
  computePresentationRemainingSeconds,
  formatPresentationClock,
  getPresentationUrgency,
  getTeleprompterTextClass,
  type TeleprompterDisplayMode,
  type TeleprompterFontSize,
} from "@/lib/webcam/teleprompter";

export interface TeleprompterPanelProps {
  script: string;
  onScriptChange: (next: string) => void;
  isScrolling: boolean;
  onToggleScrolling: () => void;
  onResetScroll: () => void;
  speed: number;
  onSpeedChange: (next: number) => void;
  fontSize: TeleprompterFontSize;
  onFontSizeChange: (next: TeleprompterFontSize) => void;
  mirrorText: boolean;
  onToggleMirrorText: () => void;
  displayMode: TeleprompterDisplayMode;
  onDisplayModeChange: (next: TeleprompterDisplayMode) => void;
  panelScrollRef: React.RefObject<HTMLDivElement | null>;
  onClose: () => void;
}

interface ScriptNoteOption {
  id: string;
  title: string;
  content: string;
}

const DEMO_PRESENTATION_SCRIPTS: readonly ScriptNoteOption[] = [
  {
    id: "demo-script-defense",
    title: "Kịch bản bảo vệ đồ án tốt nghiệp (5 phút)",
    content: [
      "Kính chào quý thầy cô trong hội đồng bảo vệ đồ án tốt nghiệp.",
      "",
      "Hôm nay em xin trình bày tổng quan đề tài: mục tiêu bài toán, kiến trúc hệ thống đã triển khai và kết quả kiểm chứng thực tế.",
      "",
      "Trước hết về bài toán đặt ra, sinh viên và người đi làm thường phân tán ghi chú, lịch trình và tài liệu ôn luyện ở nhiều công cụ rời rạc.",
      "",
      "Giải pháp của nhóm em tập trung vào trải nghiệm gọn nhẹ, phản hồi nhanh, tách bạch dữ liệu cá nhân theo từng người dùng và kiểm thử chặt chẽ các luồng trọng yếu.",
      "",
      "Cuối cùng, em xin cảm ơn thầy cô đã lắng nghe và rất mong nhận được các câu hỏi phản biện từ hội đồng.",
    ].join("\n"),
  },
  {
    id: "demo-script-intro",
    title: "Giới thiệu bản thân & dự án phỏng vấn (3 phút)",
    content: [
      "Xin chào anh chị, em là sinh viên năm cuối chuyên ngành Kỹ thuật phần mềm.",
      "",
      "Trong dự án gần nhất, em trực tiếp thiết kế luồng xử lý dữ liệu phía máy chủ, xây dựng giao diện tương tác thời gian thực và viết bộ kiểm thử tự động cho các ca biên.",
      "",
      "Thử thách lớn nhất là xử lý đồng bộ trạng thái và tối ưu độ trễ trên thiết bị di động. Sau khi rà soát lại vòng đời tài nguyên, tốc độ phản hồi đã ổn định rõ rệt.",
      "",
      "Em rất hào hứng được trao đổi sâu hơn về dự án cũng như cơ hội đóng góp cho đội ngũ.",
    ].join("\n"),
  },
];

const FONT_SIZE_OPTIONS: ReadonlyArray<{
  value: TeleprompterFontSize;
  label: string;
}> = [
  { value: "sm", label: "Nhỏ" },
  { value: "md", label: "Vừa" },
  { value: "lg", label: "Lớn" },
];

const DISPLAY_MODE_OPTIONS: ReadonlyArray<{
  value: TeleprompterDisplayMode;
  label: string;
}> = [
  { value: "panel", label: "Khung riêng" },
  { value: "overlay", label: "Phủ trên camera" },
];

const TIMER_TICK_INTERVAL_MS = 250;
const NOTES_IMPORT_LIMIT = 40;

export function TeleprompterPanel({
  script,
  onScriptChange,
  isScrolling,
  onToggleScrolling,
  onResetScroll,
  speed,
  onSpeedChange,
  fontSize,
  onFontSizeChange,
  mirrorText,
  onToggleMirrorText,
  displayMode,
  onDisplayModeChange,
  panelScrollRef,
  onClose,
}: TeleprompterPanelProps) {
  const auth = useOptionalAuth();
  const isLiveNotesEnabled = Boolean(
    auth && !auth.isDemoMode && auth.user?.uid && isFirebaseConfigured()
  );
  const liveUid = auth?.user?.uid ?? null;

  const [notes, setNotes] = useState<ScriptNoteOption[]>(() =>
    isLiveNotesEnabled ? [] : [...DEMO_PRESENTATION_SCRIPTS]
  );
  const [selectedNoteId, setSelectedNoteId] = useState("");
  const [loadingNotes, setLoadingNotes] = useState(false);
  const [notesError, setNotesError] = useState<string | null>(null);

  const [presetMinutes, setPresetMinutes] = useState(5);
  const [remainingSeconds, setRemainingSeconds] = useState(5 * 60);
  const [isTimerRunning, setIsTimerRunning] = useState(false);

  const mountedRef = useRef(true);
  const timerIntervalRef = useRef<number | null>(null);
  const targetEndAtMsRef = useRef<number | null>(null);

  const speedInputId = useId();
  const scriptInputId = useId();
  const noteSelectId = useId();

  const clearTimerInterval = useCallback(() => {
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimerInterval();
      targetEndAtMsRef.current = null;
    };
  }, [clearTimerInterval]);

  useEffect(() => {
    if (!isLiveNotesEnabled || !liveUid) {
      setNotes([...DEMO_PRESENTATION_SCRIPTS]);
      setSelectedNoteId("");
      setLoadingNotes(false);
      setNotesError(null);
      return;
    }

    let cancelled = false;
    setSelectedNoteId("");
    setLoadingNotes(true);
    setNotesError(null);

    const loadNotes = async () => {
      try {
        const db = getFirestoreDb();
        const notesQuery = query(
          collection(db, "users", liveUid, "notes"),
          orderBy("updatedAt", "desc"),
          limit(NOTES_IMPORT_LIMIT)
        );
        const snap = await getDocs(notesQuery);
        if (cancelled || !mountedRef.current) {
          return;
        }
        const loaded: ScriptNoteOption[] = snap.docs
          .map((docSnap) => {
            const raw = docSnap.data() as Record<string, unknown>;
            const title =
              typeof raw.title === "string" && raw.title.trim()
                ? raw.title.trim()
                : "Ghi chú không tiêu đề";
            const content =
              typeof raw.content === "string" ? raw.content : "";
            return {
              id: docSnap.id,
              title,
              content,
            };
          })
          .filter(
            (item) => item.content.trim().length > 0 || item.title.length > 0
          );

        setNotes(loaded);
      } catch {
        if (!cancelled && mountedRef.current) {
          setNotes([]);
          setNotesError("Không thể tải danh sách ghi chú lúc này.");
        }
      } finally {
        if (!cancelled && mountedRef.current) {
          setLoadingNotes(false);
        }
      }
    };

    void loadNotes();

    return () => {
      cancelled = true;
    };
  }, [isLiveNotesEnabled, liveUid]);

  const handleSelectNote = useCallback(
    (noteId: string) => {
      setSelectedNoteId(noteId);
      if (!noteId) {
        return;
      }
      const chosen = notes.find((item) => item.id === noteId);
      if (chosen) {
        onScriptChange(chosen.content.trim() ? chosen.content : chosen.title);
        onResetScroll();
      }
    },
    [notes, onResetScroll, onScriptChange]
  );

  const handleSelectPreset = useCallback(
    (minutes: number) => {
      clearTimerInterval();
      targetEndAtMsRef.current = null;
      setIsTimerRunning(false);
      setPresetMinutes(minutes);
      setRemainingSeconds(minutes * 60);
    },
    [clearTimerInterval]
  );

  const handleStartTimer = useCallback(() => {
    if (isTimerRunning) {
      return;
    }
    const baseSeconds =
      remainingSeconds > 0 ? remainingSeconds : presetMinutes * 60;
    const targetEndAtMs = Date.now() + baseSeconds * 1000;
    targetEndAtMsRef.current = targetEndAtMs;
    setRemainingSeconds(baseSeconds);
    setIsTimerRunning(true);

    clearTimerInterval();
    timerIntervalRef.current = window.setInterval(() => {
      if (!mountedRef.current || targetEndAtMsRef.current === null) {
        clearTimerInterval();
        return;
      }
      const nextRemaining = computePresentationRemainingSeconds(
        targetEndAtMsRef.current,
        Date.now()
      );
      setRemainingSeconds(nextRemaining);
      if (nextRemaining <= 0) {
        clearTimerInterval();
        targetEndAtMsRef.current = null;
        setIsTimerRunning(false);
      }
    }, TIMER_TICK_INTERVAL_MS);
  }, [clearTimerInterval, isTimerRunning, presetMinutes, remainingSeconds]);

  const handlePauseTimer = useCallback(() => {
    if (!isTimerRunning) {
      return;
    }
    if (targetEndAtMsRef.current !== null) {
      setRemainingSeconds(
        computePresentationRemainingSeconds(
          targetEndAtMsRef.current,
          Date.now()
        )
      );
    }
    clearTimerInterval();
    targetEndAtMsRef.current = null;
    setIsTimerRunning(false);
  }, [clearTimerInterval, isTimerRunning]);

  const handleResetTimer = useCallback(() => {
    clearTimerInterval();
    targetEndAtMsRef.current = null;
    setIsTimerRunning(false);
    setRemainingSeconds(presetMinutes * 60);
  }, [clearTimerInterval, presetMinutes]);

  const urgency = getPresentationUrgency(remainingSeconds, isTimerRunning);
  const hasScript = script.trim().length > 0;

  const timerClockClass =
    urgency === "finished"
      ? "border-[var(--status-err-border)] bg-[var(--status-err-bg)] text-[var(--status-err)]"
      : urgency === "warning"
        ? "border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] text-[var(--status-warn)]"
        : "border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]";

  return (
    <div className="space-y-4 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ScrollText
            className="h-4 w-4 text-[var(--text)]"
            strokeWidth={1.7}
          />
          <h2 className="text-sm font-semibold tracking-tight text-[var(--text)]">
            Máy nhắc chữ &amp; Đồng hồ thuyết trình
          </h2>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng máy nhắc chữ"
          className="ui-btn-ghost h-8 px-2 text-xs"
        >
          <X className="h-4 w-4" strokeWidth={1.7} />
          <span className="hidden sm:inline">Đóng</span>
        </button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        {/* Teleprompter Script & Scroll Controls */}
        <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-3.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <label
              htmlFor={noteSelectId}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]"
            >
              <FileText className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Nạp từ Ghi chú</span>
            </label>

            <div className="flex flex-1 items-center gap-2 sm:max-w-xs">
              <select
                id={noteSelectId}
                aria-label="Nạp kịch bản từ ghi chú"
                value={selectedNoteId}
                disabled={loadingNotes}
                onChange={(e) => handleSelectNote(e.target.value)}
                className="ui-input h-9 px-2.5 text-xs sm:h-8"
              >
                <option value="">-- Chọn ghi chú để nạp --</option>
                {notes.map((note) => (
                  <option key={note.id} value={note.id}>
                    {note.title}
                  </option>
                ))}
              </select>
              {loadingNotes && (
                <Loader2
                  className="h-4 w-4 shrink-0 animate-spin text-[var(--text-muted)]"
                  strokeWidth={1.7}
                />
              )}
            </div>
          </div>

          {notesError && (
            <p className="text-xs text-[var(--status-err)]">{notesError}</p>
          )}

          <div>
            <label
              htmlFor={scriptInputId}
              className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]"
            >
              Nội dung kịch bản
            </label>
            <textarea
              id={scriptInputId}
              aria-label="Nội dung kịch bản"
              rows={4}
              value={script}
              onChange={(e) => onScriptChange(e.target.value)}
              placeholder="Nhập hoặc dán kịch bản thuyết trình tại đây, hoặc chọn từ Ghi chú ở trên..."
              className="ui-input min-h-[100px] resize-y px-3 py-2 text-sm leading-relaxed"
            />
          </div>

          {/* Scroll & display controls */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={isScrolling}
              aria-label={isScrolling ? "Tạm dừng cuộn chữ" : "Chạy chữ"}
              disabled={!isScrolling && !hasScript}
              onClick={onToggleScrolling}
              className={
                isScrolling
                  ? "ui-btn-primary h-9 px-3 text-xs sm:h-8"
                  : "ui-btn-outline h-9 px-3 text-xs sm:h-8"
              }
            >
              {isScrolling ? (
                <Pause className="h-3.5 w-3.5" strokeWidth={1.7} />
              ) : (
                <Play className="h-3.5 w-3.5" strokeWidth={1.7} />
              )}
              <span>{isScrolling ? "Tạm dừng" : "Chạy chữ"}</span>
            </button>

            <button
              type="button"
              onClick={onResetScroll}
              className="ui-btn-outline h-9 px-3 text-xs sm:h-8"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Về đầu</span>
            </button>

            <button
              type="button"
              aria-pressed={mirrorText}
              onClick={onToggleMirrorText}
              className={
                mirrorText
                  ? "ui-btn-primary h-9 px-3 text-xs sm:h-8"
                  : "ui-btn-outline h-9 px-3 text-xs sm:h-8"
              }
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Lật chữ</span>
            </button>

            <div
              role="group"
              aria-label="Cỡ chữ máy nhắc chữ"
              className="inline-flex h-9 items-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-0.5 sm:h-8"
            >
              {FONT_SIZE_OPTIONS.map((option) => {
                const selected = fontSize === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onFontSizeChange(option.value)}
                    className={
                      selected
                        ? "h-7.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors sm:h-6.5"
                        : "h-7.5 rounded-md border border-transparent px-2.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)] sm:h-6.5"
                    }
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            <div
              role="group"
              aria-label="Chế độ hiển thị máy nhắc chữ"
              className="inline-flex h-9 items-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-0.5 sm:h-8"
            >
              {DISPLAY_MODE_OPTIONS.map((option) => {
                const selected = displayMode === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onDisplayModeChange(option.value)}
                    className={
                      selected
                        ? "h-7.5 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors sm:h-6.5"
                        : "h-7.5 rounded-md border border-transparent px-2.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)] sm:h-6.5"
                    }
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <label
              htmlFor={speedInputId}
              className="shrink-0 text-xs font-medium text-[var(--text-muted)]"
            >
              Tốc độ cuộn
            </label>
            <input
              id={speedInputId}
              aria-label="Tốc độ cuộn"
              type="range"
              min={MIN_TELEPROMPTER_SPEED}
              max={MAX_TELEPROMPTER_SPEED}
              step={1}
              value={speed}
              onChange={(e) =>
                onSpeedChange(clampTeleprompterSpeed(Number(e.target.value)))
              }
              className="h-1.5 flex-1 cursor-pointer accent-zinc-900 dark:accent-zinc-100"
            />
            <span className="w-16 text-right font-mono text-xs tabular-nums text-[var(--text-muted)]">
              {speed} px/s
            </span>
          </div>

          {displayMode === "panel" ? (
            <div
              ref={panelScrollRef}
              data-testid="teleprompter-panel-reader"
              className="h-44 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-3 text-[var(--text)]"
            >
              <div
                data-testid="teleprompter-panel-text"
                style={{ transform: mirrorText ? "scaleX(-1)" : "none" }}
                className={`whitespace-pre-wrap ${getTeleprompterTextClass(fontSize)}`}
              >
                {hasScript ? (
                  script
                ) : (
                  <span className="text-xs text-[var(--text-muted)]">
                    Chưa có nội dung kịch bản. Nhập văn bản ở trên hoặc chọn từ
                    Ghi chú để bắt đầu.
                  </span>
                )}
              </div>
            </div>
          ) : (
            <p className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2.5 text-xs leading-relaxed text-[var(--text-muted)]">
              Kịch bản đang ở chế độ phủ phía trên khung hình camera để bạn giữ
              ánh nhìn gần ống kính khi luyện nói hoặc quay video.
            </p>
          )}
        </div>

        {/* Presentation Countdown Timer */}
        <div className="flex flex-col justify-between space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-3.5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                <Clock className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Đồng hồ thuyết trình</span>
              </div>
              <span className="text-[11px] text-[var(--text-muted)]">
                Mục tiêu {presetMinutes} phút
              </span>
            </div>

            <div
              role="group"
              aria-label="Thời lượng thuyết trình"
              className="flex gap-1 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-1 no-scrollbar"
            >
              {TELEPROMPTER_TIMER_PRESETS.map((minutes) => {
                const selected = presetMinutes === minutes;
                return (
                  <button
                    key={minutes}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => handleSelectPreset(minutes)}
                    className={
                      selected
                        ? "h-8 flex-1 whitespace-nowrap rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--text)] transition-colors sm:h-7"
                        : "h-8 flex-1 whitespace-nowrap rounded-md border border-transparent px-2.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)] sm:h-7"
                    }
                  >
                    {minutes}p
                  </button>
                );
              })}
            </div>

            <div
              data-testid="presentation-timer-clock"
              data-urgency={urgency}
              className={`flex flex-col items-center justify-center rounded-lg border px-4 py-5 transition-colors ${timerClockClass}`}
            >
              <span className="font-mono text-3xl font-semibold tracking-tight tabular-nums">
                {formatPresentationClock(remainingSeconds)}
              </span>
              {urgency === "warning" && (
                <span className="mt-1.5 text-xs font-medium">
                  Sắp hết giờ (còn dưới 1 phút)
                </span>
              )}
            </div>

            {urgency === "finished" && (
              <div
                role="status"
                className="rounded-lg border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-3 py-2 text-center text-xs font-medium text-[var(--status-err)]"
              >
                Hết thời gian thuyết trình
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 pt-1">
            {isTimerRunning ? (
              <button
                type="button"
                aria-label="Tạm dừng đồng hồ"
                onClick={handlePauseTimer}
                className="ui-btn-primary h-10 flex-1 px-3 text-xs sm:h-9"
              >
                <Pause className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Tạm dừng</span>
              </button>
            ) : (
              <button
                type="button"
                aria-label="Bắt đầu đồng hồ"
                onClick={handleStartTimer}
                className="ui-btn-primary h-10 flex-1 px-3 text-xs sm:h-9"
              >
                <Play className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>
                  {remainingSeconds > 0 && remainingSeconds < presetMinutes * 60
                    ? "Tiếp tục"
                    : "Bắt đầu"}
                </span>
              </button>
            )}

            <button
              type="button"
              aria-label="Đặt lại đồng hồ"
              onClick={handleResetTimer}
              className="ui-btn-outline h-10 px-3 text-xs sm:h-9"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Đặt lại</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
