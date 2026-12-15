"use client";

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CheckCircle2,
  Pause,
  Play,
  RotateCcw,
  Timer,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { useAuth } from "@/components/auth/auth-provider";
import { getFirestoreDb, isFirebaseConfigured } from "@/lib/firebase/client";
import {
  POMODORO_PRESETS,
  computeRemainingSeconds,
  formatCountdownMMSS,
  makePomodoroSessionId,
  playCompletionChime,
  savePomodoroSession,
  toLocalDayKey,
  type PomodoroMode,
} from "@/lib/pomodoro/timer";
import type { PomodoroCategory, PomodoroSessionDoc } from "@/types/domain";

export interface PomodoroWidgetHandle {
  toggleRunning: () => void;
  openPopover: () => void;
}

export interface PomodoroWidgetProps {
  toggleSignal?: number;
}

interface CompletionBannerState {
  completedMode: PomodoroMode;
  suggestedNext: PomodoroMode;
  completedMinutes: number;
}

const MODE_ORDER: PomodoroMode[] = ["focus", "short_break", "long_break"];

function formatSessionTime(epochMs: number): string {
  const d = new Date(epochMs);
  return `${String(d.getHours()).padStart(2, "0")}:${String(
    d.getMinutes()
  ).padStart(2, "0")}`;
}

function normalizePomodoroSnapshot(
  docId: string,
  raw: Record<string, unknown>
): PomodoroSessionDoc | null {
  const dayKey = typeof raw.dayKey === "string" ? raw.dayKey.trim() : "";
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(dayKey)) {
    return null;
  }
  const category: PomodoroCategory =
    raw.category === "toeic" ? "toeic" : "work";
  const label = typeof raw.label === "string" ? raw.label.slice(0, 100) : "";
  const durationMinutes =
    typeof raw.durationMinutes === "number" &&
    Number.isFinite(raw.durationMinutes)
      ? Math.min(180, Math.max(1, Math.round(raw.durationMinutes)))
      : 25;
  const completedAt =
    typeof raw.completedAt === "number" &&
    Number.isFinite(raw.completedAt) &&
    raw.completedAt >= 0
      ? Math.round(raw.completedAt)
      : 0;

  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id : docId,
    category,
    label,
    durationMinutes,
    completedAt,
    dayKey,
  };
}

export const PomodoroWidget = forwardRef<
  PomodoroWidgetHandle,
  PomodoroWidgetProps
>(function PomodoroWidget({ toggleSignal }, ref) {
  const { user, isDemoMode } = useAuth();

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<PomodoroMode>("focus");
  const [remainingSeconds, setRemainingSeconds] = useState<number>(
    POMODORO_PRESETS.focus.minutes * 60
  );
  const [isRunning, setIsRunning] = useState(false);
  const [category, setCategory] = useState<PomodoroCategory>("work");
  const [label, setLabel] = useState("");
  const [soundEnabled, setSoundEnabled] = useState(true);

  const [todayKey, setTodayKey] = useState<string>(() =>
    toLocalDayKey(new Date())
  );
  const [remoteSessions, setRemoteSessions] = useState<PomodoroSessionDoc[]>(
    []
  );
  const [optimisticSessions, setOptimisticSessions] = useState<
    PomodoroSessionDoc[]
  >([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [completionBanner, setCompletionBanner] =
    useState<CompletionBannerState | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const pillButtonRef = useRef<HTMLButtonElement | null>(null);
  const targetEndAtMsRef = useRef<number | null>(null);
  const completionHandledRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const prevToggleSignalRef = useRef<number>(toggleSignal ?? 0);

  // Refs for interval / completion access without tearing down active timers
  const modeRef = useRef(mode);
  const remainingRef = useRef(remainingSeconds);
  const isRunningRef = useRef(isRunning);
  const categoryRef = useRef(category);
  const labelRef = useRef(label);
  const soundEnabledRef = useRef(soundEnabled);
  const todayKeyRef = useRef(todayKey);
  const isDemoModeRef = useRef(isDemoMode);
  const uidRef = useRef(user?.uid ?? null);

  modeRef.current = mode;
  remainingRef.current = remainingSeconds;
  isRunningRef.current = isRunning;
  categoryRef.current = category;
  labelRef.current = label;
  soundEnabledRef.current = soundEnabled;
  todayKeyRef.current = todayKey;
  isDemoModeRef.current = isDemoMode;
  uidRef.current = user?.uid ?? null;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Midnight day-rollover monitor
  useEffect(() => {
    const timer = window.setInterval(() => {
      const freshKey = toLocalDayKey(new Date());
      setTodayKey((prev) => (prev === freshKey ? prev : freshKey));
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Subscribe to today's pomodoroSessions using ONLY where("dayKey", "==", todayKey) (no composite index)
  useEffect(() => {
    if (isDemoMode || !user?.uid || !isFirebaseConfigured()) {
      setRemoteSessions([]);
      setLoadError(null);
      return;
    }

    setLoadError(null);
    const db = getFirestoreDb();
    const sessionsQuery = query(
      collection(db, "users", user.uid, "pomodoroSessions"),
      where("dayKey", "==", todayKey)
    );

    const unsub = onSnapshot(
      sessionsQuery,
      (snap) => {
        const parsed: PomodoroSessionDoc[] = [];
        const remoteIds = new Set<string>();
        for (const d of snap.docs) {
          const item = normalizePomodoroSnapshot(
            d.id,
            d.data() as Record<string, unknown>
          );
          if (item) {
            parsed.push(item);
            remoteIds.add(item.id);
          }
        }
        parsed.sort((a, b) => b.completedAt - a.completedAt);
        setRemoteSessions(parsed);
        setOptimisticSessions((prev) =>
          prev.filter((item) => !remoteIds.has(item.id))
        );
        setLoadError(null);
      },
      () => {
        setLoadError("Không thể tải thống kê phiên tập trung hôm nay.");
      }
    );

    return () => unsub();
  }, [isDemoMode, todayKey, user?.uid]);

  const todaySessions = useMemo(() => {
    const byId = new Map<string, PomodoroSessionDoc>();
    for (const s of remoteSessions) {
      if (s.dayKey === todayKey) {
        byId.set(s.id, s);
      }
    }
    for (const s of optimisticSessions) {
      if (s.dayKey === todayKey && !byId.has(s.id)) {
        byId.set(s.id, s);
      }
    }
    return Array.from(byId.values()).sort(
      (a, b) => b.completedAt - a.completedAt
    );
  }, [optimisticSessions, remoteSessions, todayKey]);

  const todaySessionsRef = useRef(todaySessions);
  todaySessionsRef.current = todaySessions;

  const totalMinutesToday = useMemo(
    () => todaySessions.reduce((acc, item) => acc + item.durationMinutes, 0),
    [todaySessions]
  );

  const completeCurrentInterval = useCallback(() => {
    if (completionHandledRef.current) {
      return;
    }
    completionHandledRef.current = true;
    targetEndAtMsRef.current = null;
    isRunningRef.current = false;
    setIsRunning(false);
    setRemainingSeconds(0);
    setSaveError(null);

    if (soundEnabledRef.current) {
      playCompletionChime();
    }

    const finishedMode = modeRef.current;
    const completedMinutes = POMODORO_PRESETS[finishedMode].minutes;

    if (finishedMode === "focus") {
      const completedAt = Date.now();
      const completionDayKey = toLocalDayKey(new Date(completedAt));
      if (completionDayKey !== todayKeyRef.current) {
        setTodayKey(completionDayKey);
      }

      const existingCount = todaySessionsRef.current.filter(
        (s) => s.dayKey === completionDayKey
      ).length;
      const nextCount = existingCount + 1;
      const suggestedNext: PomodoroMode =
        nextCount > 0 && nextCount % 4 === 0 ? "long_break" : "short_break";

      const newSession: PomodoroSessionDoc = {
        id: makePomodoroSessionId(),
        category: categoryRef.current,
        label: labelRef.current.trim().slice(0, 100),
        durationMinutes: completedMinutes,
        completedAt,
        dayKey: completionDayKey,
      };

      setOptimisticSessions((prev) => [newSession, ...prev]);
      setMode(suggestedNext);
      setRemainingSeconds(POMODORO_PRESETS[suggestedNext].minutes * 60);
      setCompletionBanner({
        completedMode: "focus",
        suggestedNext,
        completedMinutes,
      });

      const activeUid = uidRef.current;
      if (!isDemoModeRef.current && activeUid && isFirebaseConfigured()) {
        void savePomodoroSession(activeUid, newSession).catch(() => {
          if (!mountedRef.current) return;
          setOptimisticSessions((prev) =>
            prev.filter((item) => item.id !== newSession.id)
          );
          setSaveError("Không thể lưu phiên tập trung vừa hoàn thành.");
        });
      }
      return;
    }

    setMode("focus");
    setRemainingSeconds(POMODORO_PRESETS.focus.minutes * 60);
    setCompletionBanner({
      completedMode: finishedMode,
      suggestedNext: "focus",
      completedMinutes,
    });
  }, []);

  // Drift-resistant interval + visibility sync while running
  useEffect(() => {
    if (!isRunning) {
      return;
    }

    const tick = () => {
      const targetEnd = targetEndAtMsRef.current;
      if (targetEnd === null || completionHandledRef.current) {
        return;
      }
      const nextRemaining = computeRemainingSeconds(targetEnd, Date.now());
      if (nextRemaining <= 0) {
        completeCurrentInterval();
      } else {
        setRemainingSeconds(nextRemaining);
      }
    };

    const intervalId = window.setInterval(tick, 250);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        tick();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [completeCurrentInterval, isRunning]);

  const startCountdown = useCallback((secondsOverride?: number) => {
    const baseSeconds =
      typeof secondsOverride === "number"
        ? secondsOverride
        : remainingRef.current > 0
          ? remainingRef.current
          : POMODORO_PRESETS[modeRef.current].minutes * 60;

    setSaveError(null);
    setCompletionBanner(null);
    completionHandledRef.current = false;
    targetEndAtMsRef.current = Date.now() + baseSeconds * 1000;
    setRemainingSeconds(baseSeconds);
    isRunningRef.current = true;
    setIsRunning(true);
  }, []);

  const pauseCountdown = useCallback(() => {
    const targetEnd = targetEndAtMsRef.current;
    if (targetEnd !== null) {
      const freshRemaining = computeRemainingSeconds(targetEnd, Date.now());
      if (freshRemaining <= 0) {
        completeCurrentInterval();
        return;
      }
      setRemainingSeconds(freshRemaining);
    }
    targetEndAtMsRef.current = null;
    isRunningRef.current = false;
    setIsRunning(false);
  }, [completeCurrentInterval]);

  const toggleRunning = useCallback(() => {
    if (isRunningRef.current) {
      pauseCountdown();
    } else {
      startCountdown();
    }
  }, [pauseCountdown, startCountdown]);

  const handleReset = useCallback(() => {
    targetEndAtMsRef.current = null;
    completionHandledRef.current = false;
    isRunningRef.current = false;
    setIsRunning(false);
    setCompletionBanner(null);
    setSaveError(null);
    setRemainingSeconds(POMODORO_PRESETS[modeRef.current].minutes * 60);
  }, []);

  const handleSelectMode = (nextMode: PomodoroMode) => {
    if (isRunning) return;
    targetEndAtMsRef.current = null;
    completionHandledRef.current = false;
    setMode(nextMode);
    setRemainingSeconds(POMODORO_PRESETS[nextMode].minutes * 60);
    setCompletionBanner(null);
    setSaveError(null);
  };

  // Support imperative handle & toggleSignal prop for Ctrl+K quick action
  useImperativeHandle(
    ref,
    () => ({
      toggleRunning,
      openPopover: () => setOpen(true),
    }),
    [toggleRunning]
  );

  const toggleRunningRef = useRef(toggleRunning);
  toggleRunningRef.current = toggleRunning;

  useEffect(() => {
    const next = toggleSignal ?? 0;
    if (next <= 0) {
      prevToggleSignalRef.current = next;
      return;
    }
    if (next !== prevToggleSignalRef.current) {
      prevToggleSignalRef.current = next;
      toggleRunningRef.current();
    }
  }, [toggleSignal]);

  // Popover close on Escape or outside click
  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        pillButtonRef.current?.focus();
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, [open]);

  const formattedTime = formatCountdownMMSS(remainingSeconds);

  const renderCompletionBanner = () => {
    if (!completionBanner) return null;

    const isFocusDone = completionBanner.completedMode === "focus";
    const nextPreset = POMODORO_PRESETS[completionBanner.suggestedNext];
    const headline = isFocusDone
      ? `Hoàn thành ${completionBanner.completedMinutes} phút tập trung`
      : "Hết giờ nghỉ";
    const subtext = isFocusDone
      ? completionBanner.suggestedNext === "long_break"
        ? "Gợi ý: Nghỉ dài 15 phút sau chuỗi tập trung."
        : "Gợi ý: Nghỉ ngắn 5 phút trước phiên tiếp theo."
      : "Sẵn sàng bắt đầu phiên tập trung mới (25 phút).";

    return (
      <div
        role="status"
        className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-muted)] p-3 text-xs"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2">
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-ok)]"
              strokeWidth={1.7}
            />
            <div>
              <p className="font-semibold text-[var(--text)]">{headline}</p>
              <p className="mt-0.5 text-[var(--text-muted)]">{subtext}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCompletionBanner(null)}
            aria-label="Đóng thông báo hoàn thành"
            className="ui-btn-ghost h-6 w-6 shrink-0 p-0"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.7} />
          </button>
        </div>

        <div className="mt-2.5 flex justify-end">
          <button
            type="button"
            onClick={() => startCountdown(nextPreset.minutes * 60)}
            className="ui-btn-primary h-7 px-2.5 text-[11px]"
          >
            <Play className="h-3 w-3" strokeWidth={1.7} />
            <span>
              Bắt đầu {nextPreset.labelVi.toLowerCase()} ({nextPreset.minutes}p)
            </span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={pillButtonRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Đồng hồ Pomodoro: ${formattedTime}${
          isRunning ? " (đang chạy)" : ""
        }`}
        title="Đồng hồ Pomodoro"
        className={`ui-btn-outline h-9 gap-1.5 rounded-xl px-2.5 text-xs sm:h-8 sm:gap-2 sm:px-3 ${
          isRunning
            ? "border-[var(--w-forest-soft-line)] bg-[var(--w-forest-soft-bg)] text-[var(--w-forest-soft-ink)]"
            : ""
        }`}
      >
        <span
          aria-hidden="true"
          className={`h-2 w-2 rounded-full ${
            isRunning ? "bg-[var(--status-ok)]" : "bg-[var(--text-subtle)]"
          }`}
        />
        <Timer className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
        <span className="tabular-nums font-mono font-medium tracking-tight">
          {formattedTime}
        </span>
      </button>

      {!open && completionBanner && (
        <div className="fixed right-4 left-4 top-[calc(3.5rem+env(safe-area-inset-top))] z-40 shadow-lg sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-72">
          {renderCompletionBanner()}
        </div>
      )}

      {open && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label="Đồng hồ Pomodoro"
          className="bento-tile bento-forest-soft fixed right-4 left-4 top-[calc(3.5rem+env(safe-area-inset-top))] z-40 max-h-[80dvh] overflow-y-auto p-4 shadow-lg sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:max-h-none sm:w-80 sm:overflow-visible"
        >
          <div className="mb-3 flex items-center justify-between border-b border-[var(--w-forest-soft-line)] pb-2.5">
            <div className="flex items-center gap-2 text-[var(--w-forest-soft-ink)]">
              <Timer className="h-4 w-4 shrink-0" strokeWidth={1.7} />
              <span className="font-editorial text-sm font-semibold tracking-tight">
                Pomodoro
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                pillButtonRef.current?.focus();
              }}
              aria-label="Đóng đồng hồ Pomodoro"
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--w-forest-soft-ink)] transition-colors hover:bg-black/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--w-forest-soft-ink)]"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.7} />
            </button>
          </div>

          <div className="space-y-3.5 rounded-[16px] border border-[var(--w-forest-soft-line)] bg-[var(--surface)] p-3.5 text-[var(--text)]">
          {completionBanner && renderCompletionBanner()}

          {/* Mode tabs */}
          <div
            role="tablist"
            aria-label="Chế độ Pomodoro"
            className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-1"
          >
            {MODE_ORDER.map((m) => {
              const preset = POMODORO_PRESETS[m];
              const selected = mode === m;
              return (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  disabled={isRunning}
                  onClick={() => handleSelectMode(m)}
                  className={`rounded-lg px-1.5 py-1.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                    selected
                      ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-xs"
                      : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                  }`}
                >
                  {preset.labelVi} ({preset.minutes}p)
                </button>
              );
            })}
          </div>

          {/* Countdown Display */}
          <div className="rounded-xl border border-[var(--w-forest-soft-line)] bg-[var(--w-forest-soft-bg)] py-3 text-center text-[var(--w-forest-soft-ink)]">
            <div className="font-mono tabular-nums text-3xl font-semibold tracking-tight">
              {formattedTime}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--w-forest-soft-muted)]">
              {POMODORO_PRESETS[mode].labelVi}
              {isRunning ? " · Đang chạy" : ""}
            </div>
          </div>

          {/* Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleRunning}
              className="ui-btn-primary h-10 flex-1 text-xs sm:h-9"
            >
              {isRunning ? (
                <>
                  <Pause className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Tạm dừng</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Bắt đầu</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleReset}
              className="ui-btn-outline h-10 px-3 text-xs sm:h-9"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Đặt lại</span>
            </button>

            <button
              type="button"
              onClick={() => setSoundEnabled((prev) => !prev)}
              aria-pressed={soundEnabled}
              aria-label={soundEnabled ? "Tắt âm báo" : "Bật âm báo"}
              title={soundEnabled ? "Âm báo đang bật" : "Âm báo đang tắt"}
              className="ui-btn-outline h-10 w-10 shrink-0 p-0 sm:h-9 sm:w-9"
            >
              {soundEnabled ? (
                <Volume2 className="h-3.5 w-3.5" strokeWidth={1.7} />
              ) : (
                <VolumeX className="h-3.5 w-3.5" strokeWidth={1.7} />
              )}
            </button>
          </div>

          {/* Category + Label */}
          <div className="space-y-2 border-t border-[var(--border)] pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-[var(--text-muted)]">
                Nhóm mục tiêu
              </span>
              <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--surface-muted)] p-0.5">
                <button
                  type="button"
                  onClick={() => setCategory("work")}
                  aria-pressed={category === "work"}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                    category === "work"
                      ? "bg-[var(--surface)] text-[var(--text)] shadow-xs"
                      : "text-[var(--text-muted)] hover:text-[var(--text)]"
                  }`}
                >
                  Công việc
                </button>
                <button
                  type="button"
                  onClick={() => setCategory("toeic")}
                  aria-pressed={category === "toeic"}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                    category === "toeic"
                      ? "bg-[var(--surface)] text-[var(--text)] shadow-xs"
                      : "text-[var(--text-muted)] hover:text-[var(--text)]"
                  }`}
                >
                  TOEIC
                </button>
              </div>
            </div>

            <input
              type="text"
              value={label}
              maxLength={100}
              onChange={(e) => setLabel(e.target.value)}
              aria-label="Nhãn phiên tập trung"
              placeholder="Nhãn tùy chọn (vd: Ôn Part 5, Viết báo cáo)"
              className="ui-input h-9 px-2.5 text-xs sm:h-8"
            />
          </div>

          {(loadError || saveError) && (
            <div
              role="alert"
              className="rounded-lg border px-2.5 py-2 text-[11px]"
              style={{
                backgroundColor: "var(--status-err-bg)",
                borderColor: "var(--status-err-border)",
                color: "var(--status-err)",
              }}
            >
              {saveError ?? loadError}
            </div>
          )}

          {/* Today's Stats & Recent Sessions */}
          <div className="space-y-2 border-t border-[var(--border)] pt-3">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold uppercase tracking-wide text-[var(--text-subtle)]">
                Hôm nay
              </span>
              <span className="tabular-nums font-medium text-[var(--text-muted)]">
                {todaySessions.length} phiên · {totalMinutesToday} phút hôm nay
              </span>
            </div>

            {todaySessions.length === 0 ? (
              <p className="text-[11px] text-[var(--text-subtle)]">
                Chưa có phiên tập trung nào hoàn thành hôm nay.
              </p>
            ) : (
              <ul className="max-h-36 space-y-1 overflow-y-auto">
                {todaySessions.slice(0, 5).map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-[var(--border)] bg-[var(--surface-muted)]/60 px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="shrink-0 rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.25 text-[10px] font-medium text-[var(--text-muted)]">
                        {item.category === "toeic" ? "TOEIC" : "Công việc"}
                      </span>
                      <span className="truncate text-[var(--text)]">
                        {item.label || "Tập trung"}
                      </span>
                    </div>
                    <span className="tabular-nums shrink-0 text-[var(--text-subtle)]">
                      {item.durationMinutes}p · {formatSessionTime(item.completedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          </div>
        </div>
      )}
    </div>
  );
});
