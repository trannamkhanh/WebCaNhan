"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Headphones,
  ListChecks,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Target,
  Trash2,
  Volume2,
  XCircle,
} from "lucide-react";
import {
  countDueMistakes,
  scheduleMistakeReview,
  selectMistakeReviewQueue,
  type MistakeReviewRating,
} from "@/lib/toeic/mistakes";
import { DIAGNOSTIC_SKILLS, SKILL_LABELS_VI } from "@/lib/toeic/scoring";
import {
  ACCENT_LABELS_VI,
  TOEIC_ACCENTS,
  createToeicAudioCache,
  speakWithWebSpeechFallback,
  synthesizeOrFallbackSpeech,
  type ToeicAudioCache,
} from "@/lib/toeic/tts-client";
import type {
  DiagnosticSkill,
  ToeicAccent,
  ToeicMistakeDoc,
} from "@/types/domain";

export interface MistakeNotebookPanelProps {
  mistakes: readonly ToeicMistakeDoc[];
  loading: boolean;
  isDemoMode: boolean;
  getIdToken?: () => Promise<string>;
  onReviewMistake: (updated: ToeicMistakeDoc) => Promise<void>;
  onDeleteMistake: (mistakeId: string) => Promise<void>;
  onStartWeaknessDrill: (skill: DiagnosticSkill, subtopic: string) => void;
}

type SkillFilter = "all" | DiagnosticSkill;
type StatusFilter = "all" | "due" | "learning" | "mastered";

const OPTION_LETTERS = ["A", "B", "C", "D"] as const;
const PLAYBACK_RATES = [0.8, 1.0, 1.2] as const;

interface ReviewOutcomeState {
  card: ToeicMistakeDoc;
  chosenIndex: number;
  isCorrect: boolean;
  previousWrongChoice: number | null;
}

function formatNextReviewVi(nextReviewAt: number, nowMs: number): string {
  if (!Number.isFinite(nextReviewAt) || nextReviewAt <= nowMs) {
    return "Đến hạn ôn";
  }
  const diffMs = nextReviewAt - nowMs;
  const minutes = Math.round(diffMs / 60_000);
  if (minutes < 60) {
    return `Ôn sau ${Math.max(1, minutes)} phút`;
  }
  const hours = Math.round(diffMs / 3_600_000);
  if (hours < 24) {
    return `Ôn sau ${hours} giờ`;
  }
  const days = Math.ceil(diffMs / 86_400_000);
  return `Ôn sau ${days} ngày`;
}

export function MistakeNotebookPanel({
  mistakes,
  loading,
  isDemoMode,
  getIdToken,
  onReviewMistake,
  onDeleteMistake,
  onStartWeaknessDrill,
}: MistakeNotebookPanelProps) {
  const [skillFilter, setSkillFilter] = useState<SkillFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Interactive SRS review session state
  const [reviewActive, setReviewActive] = useState(false);
  const [reviewQueueIds, setReviewQueueIds] = useState<string[]>([]);
  const [reviewIndex, setReviewIndex] = useState(0);
  const [reviewOutcome, setReviewOutcome] =
    useState<ReviewOutcomeState | null>(null);
  const [reviewSessionCorrect, setReviewSessionCorrect] = useState(0);
  const [reviewCompleted, setReviewCompleted] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  // Listening audio & multi-accent playback state
  const [selectedAccentByScope, setSelectedAccentByScope] = useState<
    Record<string, ToeicAccent>
  >({});
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [synthesizingScope, setSynthesizingScope] = useState<string | null>(
    null
  );
  const [synthesizedAudio, setSynthesizedAudio] = useState<{
    scopeKey: string;
    url: string;
  } | null>(null);
  const [playingSpeechScope, setPlayingSpeechScope] = useState<string | null>(
    null
  );
  const [revealedScripts, setRevealedScripts] = useState<Set<string>>(
    () => new Set()
  );
  const [staticAudioErrors, setStaticAudioErrors] = useState<Set<string>>(
    () => new Set()
  );
  const [audioNoticeByScope, setAudioNoticeByScope] = useState<
    Record<string, string>
  >({});

  const mountedRef = useRef(true);
  const audioCacheRef = useRef<ToeicAudioCache | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const webSpeechCancelRef = useRef<(() => void) | null>(null);
  const audioElementsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const audioRefCallbacksRef = useRef<
    Map<string, (el: HTMLAudioElement | null) => void>
  >(new Map());
  const audioReqSeqRef = useRef(0);
  const reviewActionSeqRef = useRef(0);
  const pendingAutoPlayScopeRef = useRef<string | null>(null);
  const playbackRateRef = useRef(playbackRate);
  playbackRateRef.current = playbackRate;

  const getAudioCache = useCallback((): ToeicAudioCache => {
    if (!audioCacheRef.current) {
      audioCacheRef.current = createToeicAudioCache();
    }
    return audioCacheRef.current;
  }, []);

  const getAudioRefCallback = useCallback((scopeKey: string) => {
    let cb = audioRefCallbacksRef.current.get(scopeKey);
    if (!cb) {
      cb = (el: HTMLAudioElement | null) => {
        if (el) {
          audioElementsRef.current.set(scopeKey, el);
          try {
            el.playbackRate = playbackRateRef.current;
          } catch {
            // Ignore unsupported rate assignment in test environments
          }
        } else {
          const existing = audioElementsRef.current.get(scopeKey);
          if (existing) {
            try {
              existing.pause();
            } catch {
              // Ignore media pause failures on teardown
            }
            audioElementsRef.current.delete(scopeKey);
          }
        }
      };
      audioRefCallbacksRef.current.set(scopeKey, cb);
    }
    return cb;
  }, []);

  const stopAndCleanupAudio = useCallback((revokeCache: boolean) => {
    audioReqSeqRef.current += 1;
    pendingAutoPlayScopeRef.current = null;

    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (webSpeechCancelRef.current) {
      webSpeechCancelRef.current();
      webSpeechCancelRef.current = null;
    }

    for (const activeEl of audioElementsRef.current.values()) {
      try {
        activeEl.pause();
      } catch {
        // Ignore media pause failures on teardown
      }
    }

    if (revokeCache && audioCacheRef.current) {
      audioCacheRef.current.revokeAll();
    }

    if (mountedRef.current) {
      setSynthesizingScope(null);
      setSynthesizedAudio(null);
      setPlayingSpeechScope(null);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const elementsMap = audioElementsRef.current;
    const callbacksMap = audioRefCallbacksRef.current;
    return () => {
      mountedRef.current = false;
      stopAndCleanupAudio(true);
      elementsMap.clear();
      callbacksMap.clear();
    };
  }, [stopAndCleanupAudio]);

  // Apply playbackRate to all mounted audio elements when rate or synthesized URL changes
  useEffect(() => {
    for (const el of audioElementsRef.current.values()) {
      try {
        el.playbackRate = playbackRate;
      } catch {
        // Ignore unsupported rate assignment in test environments
      }
    }
  }, [playbackRate, synthesizedAudio]);

  // Trigger autoplay once synthesized <audio> mounts
  useEffect(() => {
    if (!synthesizedAudio) return;
    if (pendingAutoPlayScopeRef.current !== synthesizedAudio.scopeKey) return;
    pendingAutoPlayScopeRef.current = null;
    const el = audioElementsRef.current.get(synthesizedAudio.scopeKey);
    if (el && typeof el.play === "function") {
      try {
        el.playbackRate = playbackRate;
        const result = el.play();
        if (result && typeof result.catch === "function") {
          result.catch(() => {});
        }
      } catch {
        // Ignore autoplay restrictions
      }
    }
  }, [synthesizedAudio, playbackRate]);

  const mistakesById = useMemo(() => {
    const map = new Map<string, ToeicMistakeDoc>();
    for (const item of mistakes) {
      map.set(item.id, item);
    }
    return map;
  }, [mistakes]);

  // Compute summary counts fresh on render when mistakes change
  const nowMs = Date.now();
  const dueCount = countDueMistakes(mistakes, nowMs);
  const learningCount = mistakes.filter((m) => m.status === "learning").length;
  const masteredCount = mistakes.filter((m) => m.status === "mastered").length;

  const filteredMistakes = useMemo(() => {
    const filterNow = Date.now();
    return mistakes.filter((item) => {
      if (skillFilter !== "all" && item.skill !== skillFilter) {
        return false;
      }
      if (statusFilter === "due") {
        return Number.isFinite(item.nextReviewAt) && item.nextReviewAt <= filterNow;
      }
      if (statusFilter === "learning") {
        return item.status === "learning";
      }
      if (statusFilter === "mastered") {
        return item.status === "mastered";
      }
      return true;
    });
  }, [mistakes, skillFilter, statusFilter]);

  const currentReviewCardId =
    reviewActive && !reviewCompleted
      ? (reviewQueueIds[reviewIndex] ?? null)
      : null;

  const activeReviewCard = useMemo(() => {
    if (reviewOutcome) {
      return reviewOutcome.card;
    }
    if (!currentReviewCardId) return null;
    return mistakesById.get(currentReviewCardId) ?? null;
  }, [reviewOutcome, currentReviewCardId, mistakesById]);

  // Cleanup audio and cache whenever active review card changes or exits review mode
  const prevReviewCardIdRef = useRef<string | null>(null);
  useEffect(() => {
    const prevId = prevReviewCardIdRef.current;
    prevReviewCardIdRef.current = currentReviewCardId;
    if (prevId !== null && prevId !== currentReviewCardId) {
      stopAndCleanupAudio(true);
    }
  }, [currentReviewCardId, stopAndCleanupAudio]);

  const getAccentForItem = useCallback(
    (scopeKey: string, item: ToeicMistakeDoc): ToeicAccent => {
      return selectedAccentByScope[scopeKey] ?? item.accent ?? "US";
    },
    [selectedAccentByScope]
  );

  const handleSelectAccent = useCallback(
    (scopeKey: string, accent: ToeicAccent) => {
      stopAndCleanupAudio(false);
      setSelectedAccentByScope((prev) => ({ ...prev, [scopeKey]: accent }));
      setAudioNoticeByScope((prev) => {
        if (!(scopeKey in prev)) return prev;
        const next = { ...prev };
        delete next[scopeKey];
        return next;
      });
    },
    [stopAndCleanupAudio]
  );

  const startWebSpeechFallback = useCallback(
    (
      scopeKey: string,
      script: string,
      accent: ToeicAccent,
      reqSeq: number,
      errorPrefix?: string
    ) => {
      if (webSpeechCancelRef.current) {
        webSpeechCancelRef.current();
        webSpeechCancelRef.current = null;
      }
      setPlayingSpeechScope(scopeKey);
      const cancelSpeech = speakWithWebSpeechFallback(
        script,
        accent,
        playbackRateRef.current,
        {
          onEnd: () => {
            if (mountedRef.current && audioReqSeqRef.current === reqSeq) {
              webSpeechCancelRef.current = null;
              setPlayingSpeechScope(null);
            }
          },
          onError: (msg) => {
            if (mountedRef.current && audioReqSeqRef.current === reqSeq) {
              webSpeechCancelRef.current = null;
              setPlayingSpeechScope(null);
              setAudioNoticeByScope((prev) => ({
                ...prev,
                [scopeKey]: errorPrefix ? `${errorPrefix} ${msg}` : msg,
              }));
              setRevealedScripts((prev) => {
                const next = new Set(prev);
                next.add(scopeKey);
                return next;
              });
            }
          },
        }
      );
      if (mountedRef.current && audioReqSeqRef.current === reqSeq) {
        webSpeechCancelRef.current = cancelSpeech;
      }
    },
    []
  );

  const handlePlayScriptAudio = useCallback(
    async (scopeKey: string, item: ToeicMistakeDoc) => {
      const script = item.audioScript?.trim() ?? "";
      if (!script) return;

      if (playingSpeechScope === scopeKey || synthesizingScope === scopeKey) {
        stopAndCleanupAudio(false);
        return;
      }

      stopAndCleanupAudio(false);
      setAudioNoticeByScope((prev) => {
        if (!(scopeKey in prev)) return prev;
        const next = { ...prev };
        delete next[scopeKey];
        return next;
      });

      const accent = getAccentForItem(scopeKey, item);
      const reqSeq = ++audioReqSeqRef.current;
      const controller = new AbortController();
      ttsAbortRef.current = controller;
      setSynthesizingScope(scopeKey);

      try {
        const cache = getAudioCache();
        const outcome = await synthesizeOrFallbackSpeech({
          text: script,
          accent,
          isDemoMode,
          getIdToken,
          cache,
          signal: controller.signal,
        });

        if (!mountedRef.current || audioReqSeqRef.current !== reqSeq) {
          return;
        }
        if (ttsAbortRef.current === controller) {
          ttsAbortRef.current = null;
        }
        setSynthesizingScope(null);

        if (outcome.mode === "aborted") {
          return;
        }

        if (outcome.mode === "audio_url") {
          pendingAutoPlayScopeRef.current = scopeKey;
          setSynthesizedAudio({ scopeKey, url: outcome.url });
          return;
        }

        if (outcome.fallbackReasonVi) {
          setAudioNoticeByScope((prev) => ({
            ...prev,
            [scopeKey]: outcome.fallbackReasonVi ?? "",
          }));
        }

        startWebSpeechFallback(scopeKey, script, accent, reqSeq);
      } catch {
        if (!mountedRef.current || audioReqSeqRef.current !== reqSeq) {
          return;
        }
        setSynthesizingScope(null);
        setAudioNoticeByScope((prev) => ({
          ...prev,
          [scopeKey]:
            "Không thể phát giọng đọc lúc này. Bạn có thể xem lời thoại bên dưới.",
        }));
        setRevealedScripts((prev) => {
          const next = new Set(prev);
          next.add(scopeKey);
          return next;
        });
      }
    },
    [
      getAudioCache,
      getAccentForItem,
      getIdToken,
      isDemoMode,
      playingSpeechScope,
      startWebSpeechFallback,
      stopAndCleanupAudio,
      synthesizingScope,
    ]
  );

  const startReviewSession = () => {
    const queue = selectMistakeReviewQueue(mistakes, Date.now());
    if (queue.length === 0) return;
    reviewActionSeqRef.current += 1;
    stopAndCleanupAudio(true);
    setReviewQueueIds(queue.map((item) => item.id));
    setReviewIndex(0);
    setReviewOutcome(null);
    setReviewSessionCorrect(0);
    setReviewCompleted(false);
    setSubmittingReview(false);
    setReviewError(null);
    setReviewActive(true);
  };

  const exitReviewSession = () => {
    reviewActionSeqRef.current += 1;
    stopAndCleanupAudio(true);
    setReviewActive(false);
    setReviewQueueIds([]);
    setReviewIndex(0);
    setReviewOutcome(null);
    setReviewCompleted(false);
    setSubmittingReview(false);
    setReviewError(null);
  };

  const handleSelectReviewOption = async (optIdx: number) => {
    if (!activeReviewCard || reviewOutcome || submittingReview) return;
    const actionSeq = ++reviewActionSeqRef.current;
    const isCorrect = optIdx === activeReviewCard.correctIndex;
    const rating: MistakeReviewRating = isCorrect ? "good" : "again";
    const previousWrongChoice =
      activeReviewCard.lastChosenIndex !== null &&
      activeReviewCard.lastChosenIndex !== activeReviewCard.correctIndex
        ? activeReviewCard.lastChosenIndex
        : null;
    const updated = scheduleMistakeReview(
      activeReviewCard,
      rating,
      Date.now(),
      optIdx
    );

    setReviewOutcome({
      card: updated,
      chosenIndex: optIdx,
      isCorrect,
      previousWrongChoice,
    });
    if (isCorrect) {
      setReviewSessionCorrect((prev) => prev + 1);
    }
    setReviewError(null);
    setSubmittingReview(true);

    try {
      await onReviewMistake(updated);
    } catch {
      if (mountedRef.current && reviewActionSeqRef.current === actionSeq) {
        setReviewError(
          "Không thể lưu kết quả ôn tập lúc này. Bạn vẫn có thể tiếp tục sang câu tiếp theo."
        );
      }
    } finally {
      if (mountedRef.current && reviewActionSeqRef.current === actionSeq) {
        setSubmittingReview(false);
      }
    }
  };

  const handleAdvanceReview = () => {
    reviewActionSeqRef.current += 1;
    stopAndCleanupAudio(true);
    setReviewOutcome(null);
    setSubmittingReview(false);
    setReviewError(null);
    if (reviewIndex + 1 >= reviewQueueIds.length) {
      setReviewCompleted(true);
    } else {
      setReviewIndex((prev) => prev + 1);
    }
  };

  const handleDelete = async (mistakeId: string) => {
    if (deletingId) return;
    setActionError(null);
    setDeletingId(mistakeId);
    try {
      await onDeleteMistake(mistakeId);
      if (mountedRef.current) {
        setExpandedIds((prev) => {
          if (!prev.has(mistakeId)) return prev;
          const next = new Set(prev);
          next.delete(mistakeId);
          return next;
        });
      }
    } catch {
      if (mountedRef.current) {
        setActionError(
          "Không thể xóa câu này khỏi sổ lỗi sai lúc này. Vui lòng thử lại."
        );
      }
    } finally {
      if (mountedRef.current) {
        setDeletingId(null);
      }
    }
  };

  const toggleExpanded = (id: string) => {
    const scopeKey = `browse:${id}`;
    if (expandedIds.has(id)) {
      const scopedEl = audioElementsRef.current.get(scopeKey);
      if (scopedEl) {
        try {
          scopedEl.pause();
        } catch {
          // Ignore media pause failures on collapse
        }
        audioElementsRef.current.delete(scopeKey);
      }
      if (
        synthesizingScope === scopeKey ||
        playingSpeechScope === scopeKey ||
        synthesizedAudio?.scopeKey === scopeKey
      ) {
        stopAndCleanupAudio(true);
      }
    }
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleScriptReveal = (scopeKey: string) => {
    setRevealedScripts((prev) => {
      const next = new Set(prev);
      if (next.has(scopeKey)) {
        next.delete(scopeKey);
      } else {
        next.add(scopeKey);
      }
      return next;
    });
  };

  const renderAudioSection = (scopeKey: string, item: ToeicMistakeDoc) => {
    const hasScript = Boolean(item.audioScript?.trim());
    if (!item.audioUrl && !hasScript) {
      return null;
    }

    const activeAccent = getAccentForItem(scopeKey, item);
    const isSynthesizing = synthesizingScope === scopeKey;
    const isSpeechPlaying = playingSpeechScope === scopeKey;
    const activeSynthUrl =
      synthesizedAudio?.scopeKey === scopeKey ? synthesizedAudio.url : null;
    const staticFailed = staticAudioErrors.has(scopeKey);
    const scriptVisible = revealedScripts.has(scopeKey) || staticFailed;
    const notice = audioNoticeByScope[scopeKey];
    const audioRefCallback = getAudioRefCallback(scopeKey);

    return (
      <div className="space-y-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3.5">
        {item.audioUrl && !staticFailed ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-[var(--text)]">
                <Headphones className="h-3.5 w-3.5" strokeWidth={1.65} />
                <span>Nghe lại đoạn âm thanh</span>
              </div>
              {hasScript && (
                <button
                  type="button"
                  onClick={() => toggleScriptReveal(scopeKey)}
                  className="ui-btn-ghost h-7 px-2 text-xs"
                >
                  {scriptVisible ? "Ẩn lời thoại" : "Xem lời thoại"}
                </button>
              )}
            </div>
            <audio
              ref={audioRefCallback}
              key={`${scopeKey}:${item.audioUrl}`}
              controls
              preload="metadata"
              src={item.audioUrl}
              onError={() => {
                setStaticAudioErrors((prev) => {
                  const next = new Set(prev);
                  next.add(scopeKey);
                  return next;
                });
              }}
              className="w-full"
            />
          </div>
        ) : hasScript ? (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-[var(--text)]">
                <Volume2 className="h-3.5 w-3.5" strokeWidth={1.65} />
                <span>Nghe lại đoạn thoại</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <div
                  role="group"
                  aria-label="Chọn giọng đọc"
                  className="inline-flex rounded-md border border-[var(--border)] bg-[var(--surface)] p-0.5"
                >
                  {TOEIC_ACCENTS.map((acc) => {
                    const selected = activeAccent === acc;
                    return (
                      <button
                        key={acc}
                        type="button"
                        aria-pressed={selected}
                        aria-label={`${acc} — ${ACCENT_LABELS_VI[acc]}`}
                        onClick={() => handleSelectAccent(scopeKey, acc)}
                        className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          selected
                            ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                            : "text-[var(--text-muted)] hover:text-[var(--text)]"
                        }`}
                      >
                        {acc}
                      </button>
                    );
                  })}
                </div>

                <div
                  role="group"
                  aria-label="Chọn tốc độ phát"
                  className="inline-flex rounded-md border border-[var(--border)] bg-[var(--surface)] p-0.5"
                >
                  {PLAYBACK_RATES.map((rate) => {
                    const active = playbackRate === rate;
                    return (
                      <button
                        key={rate}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setPlaybackRate(rate)}
                        className={`tabular-nums rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors ${
                          active
                            ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                            : "text-[var(--text-muted)] hover:text-[var(--text)]"
                        }`}
                      >
                        {rate.toFixed(1)}x
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isSynthesizing}
                onClick={() => {
                  void handlePlayScriptAudio(scopeKey, item);
                }}
                className="ui-btn-outline h-8 px-3 text-xs"
              >
                {isSynthesizing ? (
                  <>
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin"
                      strokeWidth={1.65}
                    />
                    <span>Đang tải giọng đọc...</span>
                  </>
                ) : isSpeechPlaying ? (
                  <>
                    <Pause className="h-3.5 w-3.5" strokeWidth={1.65} />
                    <span>Dừng phát</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" strokeWidth={1.65} />
                    <span>Phát đoạn nghe</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => toggleScriptReveal(scopeKey)}
                className="ui-btn-ghost h-8 px-2.5 text-xs"
              >
                {scriptVisible ? "Ẩn lời thoại" : "Xem lời thoại"}
              </button>
            </div>

            {activeSynthUrl && (
              <audio
                ref={audioRefCallback}
                key={`${scopeKey}:${activeSynthUrl}`}
                controls
                src={activeSynthUrl}
                onLoadedMetadata={(e) => {
                  e.currentTarget.playbackRate = playbackRate;
                }}
                onError={() => {
                  const script = item.audioScript?.trim() ?? "";
                  pendingAutoPlayScopeRef.current = null;
                  if (script) {
                    audioCacheRef.current?.delete(activeAccent, script);
                  }
                  setSynthesizedAudio((prev) =>
                    prev?.scopeKey === scopeKey && prev.url === activeSynthUrl
                      ? null
                      : prev
                  );
                  const fallbackNotice =
                    "Không thể phát tệp âm thanh vừa tạo, đã chuyển sang giọng trình duyệt dự phòng.";
                  setAudioNoticeByScope((prev) => ({
                    ...prev,
                    [scopeKey]: fallbackNotice,
                  }));
                  if (script) {
                    const reqSeq = ++audioReqSeqRef.current;
                    startWebSpeechFallback(
                      scopeKey,
                      script,
                      activeAccent,
                      reqSeq,
                      fallbackNotice
                    );
                  } else {
                    setRevealedScripts((prev) => {
                      const next = new Set(prev);
                      next.add(scopeKey);
                      return next;
                    });
                  }
                }}
                className="w-full"
              />
            )}
          </div>
        ) : (
          <p className="text-xs text-[var(--status-warn)]">
            Không thể phát tệp âm thanh lúc này.
          </p>
        )}

        {notice && (
          <p className="text-xs text-[var(--status-warn)]">{notice}</p>
        )}

        {scriptVisible && item.audioScript && (
          <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3 text-xs leading-relaxed text-[var(--text-muted)] whitespace-pre-line">
            {item.audioScript}
          </div>
        )}
      </div>
    );
  };

  // --- Loading & Empty States ---
  if (loading && mistakes.length === 0) {
    return (
      <div className="ui-card flex items-center justify-center gap-2 p-8 text-sm text-[var(--text-muted)]">
        <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.65} />
        <span>Đang tải sổ lỗi sai...</span>
      </div>
    );
  }

  if (!loading && mistakes.length === 0) {
    return (
      <div className="ui-card space-y-2 p-6 text-center">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)]">
          <ListChecks className="h-5 w-5" strokeWidth={1.65} />
        </div>
        <h2 className="text-sm font-semibold text-[var(--text)]">
          Sổ lỗi sai đang trống
        </h2>
        <p className="mx-auto max-w-md text-xs leading-relaxed text-[var(--text-muted)]">
          Mỗi câu trả lời chưa đúng trong phần Đánh giá năng lực hoặc Luyện nghe
          sẽ được tự động lưu vào đây để bạn ôn tập lặp ngắt quãng.
        </p>
      </div>
    );
  }

  // --- Interactive SRS Review Mode ---
  if (reviewActive) {
    if (reviewCompleted) {
      return (
        <section className="ui-card space-y-4 p-4 sm:p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]">
              <CheckCircle2 className="h-5 w-5" strokeWidth={1.65} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[var(--text)]">
                Hoàn thành lượt ôn tập
              </h2>
              <p className="mt-1 text-sm text-[var(--text-muted)]">
                Bạn trả lời đúng{" "}
                <strong className="tabular-nums text-[var(--text)]">
                  {reviewSessionCorrect}/{reviewQueueIds.length}
                </strong>{" "}
                câu trong lượt ôn này. Lịch ôn tập tiếp theo đã được cập nhật.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="button"
              onClick={exitReviewSession}
              className="ui-btn-primary h-9 px-4 text-xs"
            >
              Quay lại sổ lỗi sai
            </button>
          </div>
        </section>
      );
    }

    if (!activeReviewCard) {
      return (
        <section className="ui-card space-y-3 p-4 sm:p-6">
          <p className="text-sm text-[var(--text-muted)]">
            Không còn câu hỏi nào trong hàng đợi ôn tập hiện tại.
          </p>
          <button
            type="button"
            onClick={exitReviewSession}
            className="ui-btn-outline h-9 px-3.5 text-xs"
          >
            Quay lại sổ lỗi sai
          </button>
        </section>
      );
    }

    const reviewScopeKey = `review:${activeReviewCard.id}`;
    const isLastCard = reviewIndex + 1 >= reviewQueueIds.length;

    return (
      <section className="space-y-4">
        <div className="ui-card flex flex-wrap items-center justify-between gap-3 p-3.5 sm:p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="tabular-nums rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1 text-xs font-semibold text-[var(--text)]">
              Câu {reviewIndex + 1}/{reviewQueueIds.length}
            </span>
            <span className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-xs font-medium text-[var(--text)]">
              {SKILL_LABELS_VI[activeReviewCard.skill]}
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              {activeReviewCard.subtopic}
            </span>
            <span
              className="tabular-nums rounded border px-2 py-0.5 text-[11px] font-medium"
              style={{
                backgroundColor: "var(--status-warn-bg)",
                borderColor: "var(--status-warn-border)",
                color: "var(--status-warn)",
              }}
            >
              Sai {activeReviewCard.wrongCount} lần
            </span>
          </div>

          <button
            type="button"
            onClick={exitReviewSession}
            className="ui-btn-outline h-8 px-3 text-xs"
          >
            Thoát ôn tập
          </button>
        </div>

        <div className="ui-card space-y-4 p-3.5 sm:p-5">
          {renderAudioSection(reviewScopeKey, activeReviewCard)}

          {activeReviewCard.passage && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-4">
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[var(--text-subtle)]">
                <FileText className="h-3.5 w-3.5" strokeWidth={1.65} />
                <span>Đoạn văn bản tham khảo</span>
              </div>
              <p className="text-sm leading-relaxed text-[var(--text)] whitespace-pre-line">
                {activeReviewCard.passage}
              </p>
            </div>
          )}

          <h2 className="text-[15px] font-semibold leading-snug text-[var(--text)]">
            {activeReviewCard.prompt}
          </h2>

          <div className="space-y-2">
            {activeReviewCard.options.map((optText, optIdx) => {
              const isAnswered = reviewOutcome !== null;
              const isCorrectOption = optIdx === activeReviewCard.correctIndex;
              const isChosenOption = reviewOutcome?.chosenIndex === optIdx;

              let optionStyle: React.CSSProperties | undefined;
              let badgeClass =
                "border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text-muted)]";

              if (isAnswered) {
                if (isCorrectOption) {
                  optionStyle = {
                    backgroundColor: "var(--status-ok-bg)",
                    borderColor: "var(--status-ok-border)",
                    color: "var(--text)",
                  };
                  badgeClass =
                    "border-[var(--status-ok-border)] bg-[var(--surface)] text-[var(--status-ok)]";
                } else if (isChosenOption) {
                  optionStyle = {
                    backgroundColor: "var(--status-err-bg)",
                    borderColor: "var(--status-err-border)",
                    color: "var(--text)",
                  };
                  badgeClass =
                    "border-[var(--status-err-border)] bg-[var(--surface)] text-[var(--status-err)]";
                }
              }

              return (
                <button
                  key={`${activeReviewCard.id}-rev-opt-${optIdx}`}
                  type="button"
                  disabled={isAnswered || submittingReview}
                  onClick={() => {
                    void handleSelectReviewOption(optIdx);
                  }}
                  style={optionStyle}
                  className="ui-option-hover flex min-h-11 w-full items-start gap-3 px-3.5 py-3 text-left text-sm disabled:cursor-default sm:min-h-0 sm:py-2.5"
                >
                  <span
                    className={`tabular-nums mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border text-[11px] font-semibold ${badgeClass}`}
                  >
                    {OPTION_LETTERS[optIdx]}.
                  </span>
                  <span className="flex-1 leading-relaxed text-[var(--text)]">
                    {optText}
                  </span>
                </button>
              );
            })}
          </div>

          {reviewError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-xs"
              style={{
                backgroundColor: "var(--status-warn-bg)",
                borderColor: "var(--status-warn-border)",
                color: "var(--status-warn)",
              }}
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                strokeWidth={1.65}
              />
              <span>{reviewError}</span>
            </div>
          )}

          {reviewOutcome && (
            <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  {reviewOutcome.isCorrect ? (
                    <>
                      <CheckCircle2
                        className="h-4 w-4 text-[var(--status-ok)]"
                        strokeWidth={1.65}
                      />
                      <span className="text-[var(--status-ok)]">
                        Chính xác! Đã kéo dài lịch ôn tập.
                      </span>
                    </>
                  ) : (
                    <>
                      <XCircle
                        className="h-4 w-4 text-[var(--status-err)]"
                        strokeWidth={1.65}
                      />
                      <span className="text-[var(--status-err)]">
                        Chưa chính xác. Sẽ lặp lại sau 10 phút.
                      </span>
                    </>
                  )}
                </div>
                <span className="tabular-nums text-[11px] text-[var(--text-subtle)]">
                  Đúng liên tiếp: {reviewOutcome.card.correctStreak}
                </span>
              </div>

              <p className="text-xs leading-relaxed text-[var(--text)]">
                {activeReviewCard.explanationVi}
              </p>

              {reviewOutcome.previousWrongChoice !== null && (
                <p className="text-[11px] text-[var(--text-muted)]">
                  Lần sai trước bạn chọn:{" "}
                  <span className="font-medium text-[var(--text)]">
                    {OPTION_LETTERS[reviewOutcome.previousWrongChoice]}.{" "}
                    {activeReviewCard.options[reviewOutcome.previousWrongChoice]}
                  </span>
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                <button
                  type="button"
                  onClick={() => {
                    stopAndCleanupAudio(true);
                    onStartWeaknessDrill(
                      activeReviewCard.skill,
                      activeReviewCard.subtopic
                    );
                  }}
                  className="ui-btn-outline h-9 px-3 text-xs sm:h-8"
                >
                  <Target className="h-3.5 w-3.5" strokeWidth={1.65} />
                  <span>Luyện 10 câu chủ điểm này</span>
                </button>

                <button
                  type="button"
                  onClick={handleAdvanceReview}
                  className="ui-btn-primary h-9 px-4 text-xs sm:h-8"
                >
                  <span>{isLastCard ? "Hoàn thành lượt ôn" : "Câu tiếp theo"}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    );
  }

  // --- Browse & Summary Mode ---
  return (
    <section className="space-y-4">
      {/* Top Summary Bar & Primary Review CTA */}
      <div className="bento-tile bento-crimson flex flex-col gap-3.5 p-4 sm:gap-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <div
          aria-label="Tổng quan sổ lỗi sai"
          className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-3"
        >
          <div className="rounded-2xl border border-[var(--w-crimson-line)] bg-black/15 px-3 py-2 sm:px-4">
            <div className="text-[11px] bento-muted">
              Cần ôn hôm nay
            </div>
            <div className="tabular-nums text-lg font-bold text-[var(--w-crimson-ink)]">
              {dueCount}
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--w-crimson-line)] bg-black/15 px-3 py-2 sm:px-4">
            <div className="text-[11px] bento-muted">Đang ôn</div>
            <div className="tabular-nums text-lg font-bold text-[var(--w-crimson-ink)]">
              {learningCount}
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--w-crimson-line)] bg-black/15 px-3 py-2 sm:px-4">
            <div className="text-[11px] bento-muted">Đã vững</div>
            <div className="tabular-nums text-lg font-bold text-[var(--w-crimson-ink)]">
              {masteredCount}
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={dueCount === 0}
          onClick={startReviewSession}
          className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#fff7f9] px-4 text-xs font-semibold text-[#7a1332] transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fff7f9] disabled:cursor-not-allowed disabled:opacity-50 sm:h-9 sm:w-auto"
        >
          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Bắt đầu ôn ({dueCount} câu đến hạn)</span>
        </button>
      </div>

      {/* Filters */}
      <div className="ui-card space-y-2.5 p-3.5 sm:space-y-3 sm:p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div
            role="group"
            aria-label="Lọc theo kỹ năng"
            className="flex w-full flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar sm:w-auto sm:flex-wrap sm:pb-0"
          >
            <button
              type="button"
              aria-pressed={skillFilter === "all"}
              onClick={() => setSkillFilter("all")}
              className={`shrink-0 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors sm:py-1 ${
                skillFilter === "all"
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)]"
              }`}
            >
              Tất cả
            </button>
            {DIAGNOSTIC_SKILLS.map((skill) => {
              const active = skillFilter === skill;
              return (
                <button
                  key={skill}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSkillFilter(skill)}
                  className={`shrink-0 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors sm:py-1 ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  {SKILL_LABELS_VI[skill]}
                </button>
              );
            })}
          </div>

          <div
            role="group"
            aria-label="Lọc theo trạng thái"
            className="flex w-full flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar sm:w-auto sm:flex-wrap sm:pb-0"
          >
            {(
              [
                { id: "all", label: "Tất cả" },
                { id: "due", label: "Đến hạn" },
                { id: "learning", label: "Đang ôn" },
                { id: "mastered", label: "Đã vững" },
              ] as const
            ).map((opt) => {
              const active = statusFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatusFilter(opt.id)}
                  className={`shrink-0 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors sm:py-1 ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-xs"
          style={{
            backgroundColor: "var(--status-err-bg)",
            borderColor: "var(--status-err-border)",
            color: "var(--status-err)",
          }}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.65} />
          <span>{actionError}</span>
        </div>
      )}

      {/* Mistake Cards List */}
      {filteredMistakes.length === 0 ? (
        <div className="ui-card p-6 text-center text-xs text-[var(--text-muted)]">
          Không có câu nào khớp với bộ lọc hiện tại.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredMistakes.map((item) => {
            const isExpanded = expandedIds.has(item.id);
            const isDue =
              Number.isFinite(item.nextReviewAt) && item.nextReviewAt <= nowMs;
            const scopeKey = `browse:${item.id}`;

            return (
              <article key={item.id} className="ui-card space-y-3 p-3.5 sm:p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--text)]">
                      {SKILL_LABELS_VI[item.skill]}
                    </span>
                    <span className="text-xs font-medium text-[var(--text)]">
                      {item.subtopic}
                    </span>
                    <span
                      className="tabular-nums rounded border px-2 py-0.5 text-[11px] font-medium"
                      style={{
                        backgroundColor: "var(--status-warn-bg)",
                        borderColor: "var(--status-warn-border)",
                        color: "var(--status-warn)",
                      }}
                    >
                      Sai {item.wrongCount} lần
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium"
                      style={
                        item.status === "mastered"
                          ? {
                              backgroundColor: "var(--status-ok-bg)",
                              borderColor: "var(--status-ok-border)",
                              color: "var(--status-ok)",
                            }
                          : isDue
                            ? {
                                backgroundColor: "var(--status-warn-bg)",
                                borderColor: "var(--status-warn-border)",
                                color: "var(--status-warn)",
                              }
                            : {
                                backgroundColor: "var(--surface-muted)",
                                borderColor: "var(--border)",
                                color: "var(--text-muted)",
                              }
                      }
                    >
                      <Clock className="h-3 w-3" strokeWidth={1.65} />
                      <span>
                        {item.status === "mastered" && !isDue
                          ? `Đã vững · ${formatNextReviewVi(item.nextReviewAt, nowMs)}`
                          : formatNextReviewVi(item.nextReviewAt, nowMs)}
                      </span>
                    </span>
                  </div>
                </div>

                <p className="text-sm leading-relaxed text-[var(--text)]">
                  {item.prompt}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => toggleExpanded(item.id)}
                      className="ui-btn-outline h-8 px-2.5 text-xs"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.65} />
                          <span>Thu gọn</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown
                            className="h-3.5 w-3.5"
                            strokeWidth={1.65}
                          />
                          <span>Xem chi tiết</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        stopAndCleanupAudio(true);
                        onStartWeaknessDrill(item.skill, item.subtopic);
                      }}
                      className="ui-btn-outline h-8 px-2.5 text-xs"
                    >
                      <BookOpen className="h-3.5 w-3.5" strokeWidth={1.65} />
                      <span>Luyện 10 câu chủ điểm này</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={deletingId === item.id}
                    onClick={() => {
                      void handleDelete(item.id);
                    }}
                    className="ui-btn-ghost h-8 px-2.5 text-xs text-[var(--text-muted)] hover:text-[var(--status-err)]"
                  >
                    {deletingId === item.id ? (
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        strokeWidth={1.65}
                      />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.65} />
                    )}
                    <span>Xóa</span>
                  </button>
                </div>

                {isExpanded && (
                  <div className="space-y-3 border-t border-[var(--border)] pt-3">
                    {renderAudioSection(scopeKey, item)}

                    {item.passage && (
                      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3 text-xs leading-relaxed text-[var(--text)] whitespace-pre-line">
                        {item.passage}
                      </div>
                    )}

                    <div className="space-y-1.5">
                      {item.options.map((optText, optIdx) => {
                        const isCorrect = optIdx === item.correctIndex;
                        const wasChosen = optIdx === item.lastChosenIndex;
                        return (
                          <div
                            key={`${item.id}-opt-${optIdx}`}
                            className="flex items-start gap-2 rounded-md border px-3 py-2 text-xs"
                            style={
                              isCorrect
                                ? {
                                    backgroundColor: "var(--status-ok-bg)",
                                    borderColor: "var(--status-ok-border)",
                                    color: "var(--text)",
                                  }
                                : wasChosen
                                  ? {
                                      backgroundColor: "var(--status-err-bg)",
                                      borderColor: "var(--status-err-border)",
                                      color: "var(--text)",
                                    }
                                  : {
                                      backgroundColor: "var(--surface)",
                                      borderColor: "var(--border)",
                                      color: "var(--text-muted)",
                                    }
                            }
                          >
                            <span className="tabular-nums font-semibold">
                              {OPTION_LETTERS[optIdx]}.
                            </span>
                            <span className="flex-1">{optText}</span>
                            {isCorrect && (
                              <span className="font-medium text-[var(--status-ok)]">
                                Đáp án đúng
                              </span>
                            )}
                            {!isCorrect && wasChosen && (
                              <span className="font-medium text-[var(--status-err)]">
                                Bạn chọn
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3 text-xs leading-relaxed text-[var(--text)]">
                      {item.explanationVi}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
