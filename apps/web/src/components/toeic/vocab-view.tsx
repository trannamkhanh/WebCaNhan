"use client";

import React, {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertCircle,
  ArrowUpDown,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Layers,
  ListChecks,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  writeBatch,
} from "firebase/firestore";
import { useAuth } from "@/components/auth/auth-provider";
import { TOEIC_STARTER_VOCAB } from "@/data/toeic-vocab";
import { VOCAB_DECK_CATALOG } from "@/data/toeic-vocab-library";
import { VocabIoModal } from "@/components/toeic/vocab-io-modal";
import { getFirestoreDb, isFirebaseConfigured } from "@/lib/firebase/client";
import { normalizeSearchText } from "@/lib/search/command-search";
import {
  buildQuickQuiz,
  countDueToday,
  resolveNearestVocabTier,
  scheduleNextReview,
  selectStudyQueue,
  type QuickQuizQuestion,
  type SrsRating,
} from "@/lib/toeic/srs";
import type { ParsedCustomVocabDraft } from "@/lib/toeic/vocab-io";
import type {
  VocabDeckId,
  VocabProgress,
  VocabTier,
  VocabWord,
} from "@/types/domain";

export interface VocabViewProps {
  initialTier?: VocabTier | null;
  initialTab?: VocabTier | "custom" | null;
  initialSearchQuery?: string | null;
  searchToken?: number;
  onDueCountChange?: (count: number) => void;
}

type VocabTabId = VocabTier | "custom";
type StudyMode = "flashcard" | "quiz";
type SpeechAccent = "en-US" | "en-GB";

interface CustomVocabFormState {
  word: string;
  meaningVi: string;
  tier: VocabTier;
  ipa: string;
  pos: string;
  topic: string;
  exampleEn: string;
  exampleVi: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const CUSTOM_VOCAB_BATCH_SIZE = 100;
const STARTER_WORD_STRINGS = TOEIC_STARTER_VOCAB.map((w) => w.word);

const TIER_TABS: Array<{ id: VocabTabId; label: string }> = [
  { id: 450, label: "450" },
  { id: 600, label: "600" },
  { id: 750, label: "750" },
  { id: 900, label: "900+" },
  { id: "custom", label: "Từ của tôi" },
];

const TIER_OPTIONS: VocabTier[] = [450, 600, 750, 900];

function isValidVocabTier(value: unknown): value is VocabTier {
  return value === 450 || value === 600 || value === 750 || value === 900;
}

function isValidVocabTab(value: unknown): value is VocabTabId {
  return value === "custom" || isValidVocabTier(value);
}

function findWordMatchWithRank(
  pool: VocabWord[],
  normQuery: string
): { word: VocabWord; rank: 0 | 1 | 2 | 3 } | null {
  if (!normQuery || pool.length === 0) return null;

  const exact = pool.find((w) => normalizeSearchText(w.word) === normQuery);
  if (exact) return { word: exact, rank: 0 };

  const prefix = pool.find((w) =>
    normalizeSearchText(w.word).startsWith(normQuery)
  );
  if (prefix) return { word: prefix, rank: 1 };

  const wordSub = pool.find((w) =>
    normalizeSearchText(w.word).includes(normQuery)
  );
  if (wordSub) return { word: wordSub, rank: 2 };

  const meaningSub = pool.find((w) =>
    normalizeSearchText(w.meaningVi).includes(normQuery)
  );
  if (meaningSub) return { word: meaningSub, rank: 3 };

  return null;
}

function findWordMatchInPool(
  pool: VocabWord[],
  normQuery: string
): VocabWord | null {
  return findWordMatchWithRank(pool, normQuery)?.word ?? null;
}

function makeCustomWordId(suffix?: number): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return suffix !== undefined
    ? `cv_${Date.now()}_${suffix}_${rand}`
    : `cv_${Date.now()}_${rand}`;
}

function normalizeProgressSnapshot(
  docId: string,
  raw: Record<string, unknown>
): VocabProgress | null {
  const tier = isValidVocabTier(raw.tier) ? raw.tier : 600;
  const status =
    raw.status === "new" ||
    raw.status === "learning" ||
    raw.status === "mastered"
      ? raw.status
      : "learning";
  const correctCount =
    typeof raw.correctCount === "number" && Number.isFinite(raw.correctCount)
      ? Math.max(0, Math.min(100_000, Math.floor(raw.correctCount)))
      : 0;
  const wrongCount =
    typeof raw.wrongCount === "number" && Number.isFinite(raw.wrongCount)
      ? Math.max(0, Math.min(100_000, Math.floor(raw.wrongCount)))
      : 0;
  const nextReviewAt =
    typeof raw.nextReviewAt === "number" && Number.isFinite(raw.nextReviewAt)
      ? Math.max(0, raw.nextReviewAt)
      : 0;
  const lastReviewedAt =
    typeof raw.lastReviewedAt === "number" &&
    Number.isFinite(raw.lastReviewedAt)
      ? Math.max(0, raw.lastReviewedAt)
      : 0;

  const wordId =
    typeof raw.wordId === "string" && raw.wordId.trim() ? raw.wordId : docId;
  if (!wordId) return null;

  return {
    wordId,
    tier,
    status,
    correctCount,
    wrongCount,
    nextReviewAt,
    lastReviewedAt,
  };
}

function normalizeCustomWordSnapshot(
  docId: string,
  raw: Record<string, unknown>
): VocabWord | null {
  const word = typeof raw.word === "string" ? raw.word.trim() : "";
  const meaningVi =
    typeof raw.meaningVi === "string" ? raw.meaningVi.trim() : "";
  if (!word || !meaningVi) return null;

  return {
    id: docId,
    word,
    ipa: typeof raw.ipa === "string" ? raw.ipa.trim() : "",
    pos: typeof raw.pos === "string" ? raw.pos.trim() : "",
    meaningVi,
    exampleEn: typeof raw.exampleEn === "string" ? raw.exampleEn.trim() : "",
    exampleVi: typeof raw.exampleVi === "string" ? raw.exampleVi.trim() : "",
    tier: isValidVocabTier(raw.tier) ? raw.tier : 600,
    topic:
      typeof raw.topic === "string" && raw.topic.trim()
        ? raw.topic.trim()
        : "Cá nhân",
    isCustom: true,
  };
}

function formatIntervalLabel(intervalMs: number): string {
  const minutes = Math.round(intervalMs / (60 * 1000));
  if (minutes < 60) {
    return `${minutes} phút`;
  }
  const days = Math.round(intervalMs / DAY_MS);
  return `${days} ngày`;
}

function formatNextReviewBadge(
  prog: VocabProgress | undefined,
  nowMs: number
): string {
  if (!prog || prog.status === "new") return "Chưa học";
  if (prog.nextReviewAt <= nowMs) return "Cần ôn ngay";
  const diffDays = Math.ceil((prog.nextReviewAt - nowMs) / DAY_MS);
  if (diffDays <= 1) return "Ôn sau 1 ngày";
  return `Ôn sau ${diffDays} ngày`;
}

function getStatusLabel(prog: VocabProgress | undefined): string {
  if (!prog || prog.status === "new") return "Từ mới";
  if (prog.status === "mastered") return "Đã thuộc";
  return "Đang học";
}

function getTierBadgeLabel(tier: VocabTier): string {
  return tier === 900 ? "900+" : String(tier);
}

function createInitialFormState(tier: VocabTier): CustomVocabFormState {
  return {
    word: "",
    meaningVi: "",
    tier,
    ipa: "",
    pos: "",
    topic: "",
    exampleEn: "",
    exampleVi: "",
  };
}

export function VocabView({
  initialTier = null,
  initialTab = null,
  initialSearchQuery = null,
  searchToken,
  onDueCountChange,
}: VocabViewProps) {
  const { user, profile, isDemoMode } = useAuth();
  const modalTitleId = useId();
  const wordInputRef = useRef<HTMLInputElement | null>(null);
  const onDueCountRef = useRef(onDueCountChange);
  const hasManualTabSwitchRef = useRef(false);

  useEffect(() => {
    onDueCountRef.current = onDueCountChange;
  }, [onDueCountChange]);

  const defaultTier = useMemo<VocabTier>(
    () =>
      initialTier !== null && isValidVocabTier(initialTier)
        ? initialTier
        : resolveNearestVocabTier(profile?.toeicTargetScore),
    [initialTier, profile?.toeicTargetScore]
  );

  const [activeTab, setActiveTab] = useState<VocabTabId>(() =>
    isValidVocabTab(initialTab) ? initialTab : defaultTier
  );
  const [selectedDeck, setSelectedDeck] = useState<VocabDeckId | "all">("all");
  const [studyMode, setStudyMode] = useState<StudyMode>("flashcard");
  const [accent, setAccent] = useState<SpeechAccent>("en-US");

  const [progressMap, setProgressMap] = useState<Record<string, VocabProgress>>(
    {}
  );
  const [customWords, setCustomWords] = useState<VocabWord[]>([]);
  const [loading, setLoading] = useState<boolean>(!isDemoMode);
  const [progressLoadError, setProgressLoadError] = useState<string | null>(
    null
  );
  const [customLoadError, setCustomLoadError] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [speechError, setSpeechError] = useState<string | null>(null);

  const frontFlipBtnRef = useRef<HTMLButtonElement | null>(null);
  const backFlipBtnRef = useRef<HTMLButtonElement | null>(null);
  const focusTimerRef = useRef<number | null>(null);

  // Flashcard session state
  const [sessionQueueIds, setSessionQueueIds] = useState<string[]>([]);
  const [cardIndex, setCardIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [sessionComplete, setSessionComplete] = useState(false);
  const [tilt, setTilt] = useState<{ rx: number; ry: number }>({ rx: 0, ry: 0 });
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  // Quick Quiz state
  const [quizQuestions, setQuizQuestions] = useState<QuickQuizQuestion[]>([]);
  const [quizIndex, setQuizIndex] = useState(0);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
  const [quizFinished, setQuizFinished] = useState(false);
  const [savingQuiz, setSavingQuiz] = useState(false);
  const [pendingQuizUpdates, setPendingQuizUpdates] = useState<
    VocabProgress[] | null
  >(null);

  // Add Custom Word & Import/Export modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [ioModalOpen, setIoModalOpen] = useState(false);
  const [formState, setFormState] = useState<CustomVocabFormState>(() =>
    createInitialFormState(defaultTier)
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [savingCustom, setSavingCustom] = useState(false);
  const [deletingWordId, setDeletingWordId] = useState<string | null>(null);

  const progressMapRef = useRef(progressMap);
  const mountedRef = useRef(true);
  useEffect(() => {
    progressMapRef.current = progressMap;
  }, [progressMap]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (focusTimerRef.current !== null) {
        window.clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
    };
  }, []);

  const initialProgressSyncedRef = useRef(false);
  const handledSearchTokenRef = useRef<number>(0);
  const pendingSearchQueryRef = useRef<string | null>(null);
  const pendingSearchTabRef = useRef<VocabTabId | null>(null);

  // Detect reduced motion preference
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPrefersReducedMotion(mql.matches);
    const onChange = (e: MediaQueryListEvent) => {
      setPrefersReducedMotion(e.matches);
    };
    mql.addEventListener?.("change", onChange);
    return () => {
      mql.removeEventListener?.("change", onChange);
    };
  }, []);

  // Cancel any active speech synthesis on unmount
  useEffect(() => {
    return () => {
      try {
        if (typeof window !== "undefined" && "speechSynthesis" in window) {
          window.speechSynthesis?.cancel?.();
        }
      } catch {
        // Ignore cleanup errors.
      }
    };
  }, []);

  // Sync deep-linked initialTier prop when changed from Eval report
  useEffect(() => {
    if (initialTier !== null && isValidVocabTier(initialTier)) {
      hasManualTabSwitchRef.current = false;
      setActiveTab(initialTier);
    }
  }, [initialTier]);

  // Sync profile's target score tier if loaded asynchronously and user hasn't switched tabs manually
  useEffect(() => {
    if (
      initialTier !== null ||
      isValidVocabTab(initialTab) ||
      hasManualTabSwitchRef.current
    ) {
      return;
    }
    if (typeof profile?.toeicTargetScore === "number") {
      setActiveTab(resolveNearestVocabTier(profile.toeicTargetScore));
    }
  }, [initialTab, initialTier, profile?.toeicTargetScore]);

  // Subscribe to Firestore progress & custom vocab (or run locally in demo mode)
  useEffect(() => {
    if (isDemoMode) {
      setLoading(false);
      setProgressLoadError(null);
      setCustomLoadError(null);
      initialProgressSyncedRef.current = true;
      return;
    }

    if (!user?.uid || !isFirebaseConfigured()) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setProgressLoadError(null);
    setCustomLoadError(null);
    setPendingQuizUpdates(null);
    initialProgressSyncedRef.current = false;

    const db = getFirestoreDb();
    const progressRef = collection(db, "users", user.uid, "vocabProgress");
    const customQuery = query(
      collection(db, "users", user.uid, "customVocab"),
      orderBy("createdAt", "desc")
    );

    let progReady = false;
    let customReady = false;

    const unsubProg = onSnapshot(
      progressRef,
      (snap) => {
        const nextMap: Record<string, VocabProgress> = {};
        for (const d of snap.docs) {
          const parsed = normalizeProgressSnapshot(
            d.id,
            d.data() as Record<string, unknown>
          );
          if (parsed) {
            nextMap[d.id] = parsed;
          }
        }
        setProgressMap(nextMap);
        progReady = true;
        if (customReady) setLoading(false);
        setProgressLoadError(null);
      },
      () => {
        progReady = true;
        setLoading(false);
        setProgressLoadError(
          "Không thể tải tiến độ từ vựng lúc này. Vui lòng thử lại."
        );
      }
    );

    const unsubCustom = onSnapshot(
      customQuery,
      (snap) => {
        const nextCustom: VocabWord[] = [];
        for (const d of snap.docs) {
          const parsed = normalizeCustomWordSnapshot(
            d.id,
            d.data() as Record<string, unknown>
          );
          if (parsed) {
            nextCustom.push(parsed);
          }
        }
        setCustomWords(nextCustom);
        customReady = true;
        if (progReady) setLoading(false);
        setCustomLoadError(null);
      },
      () => {
        customReady = true;
        setLoading(false);
        setCustomLoadError(
          "Không thể tải danh sách từ cá nhân lúc này. Vui lòng thử lại."
        );
      }
    );

    return () => {
      unsubProg();
      unsubCustom();
    };
  }, [isDemoMode, user?.uid]);

  const allWords = useMemo(
    () => [...TOEIC_STARTER_VOCAB, ...customWords],
    [customWords]
  );

  const totalDueCount = useMemo(
    () => countDueToday(allWords, progressMap, new Date()),
    [allWords, progressMap]
  );

  useEffect(() => {
    onDueCountRef.current?.(totalDueCount);
  }, [totalDueCount]);

  const deckWordCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const word of TOEIC_STARTER_VOCAB) {
      const key = word.deck ?? "core";
      map[key] = (map[key] ?? 0) + 1;
    }
    return map;
  }, []);

  const activePool = useMemo(() => {
    if (activeTab === "custom") {
      return customWords;
    }
    if (selectedDeck !== "all") {
      return TOEIC_STARTER_VOCAB.filter(
        (w) => (w.deck ?? "core") === selectedDeck
      );
    }
    return TOEIC_STARTER_VOCAB.filter((w) => w.tier === activeTab);
  }, [activeTab, customWords, selectedDeck]);

  const activePoolById = useMemo(() => {
    const map = new Map<string, VocabWord>();
    for (const w of activePool) {
      map.set(w.id, w);
    }
    return map;
  }, [activePool]);

  const rebuildSessionQueue = useCallback(
    (pool: VocabWord[], progMap: Record<string, VocabProgress>) => {
      const ordered = selectStudyQueue(pool, progMap, new Date());
      setSessionQueueIds(ordered.map((w) => w.id));
      setCardIndex(0);
      setFlipped(false);
      setSessionComplete(false);
      setTilt({ rx: 0, ry: 0 });
    },
    []
  );

  // Rebuild study queue when switching tabs or when pool membership changes
  const activePoolKey = useMemo(
    () => activePool.map((w) => w.id).join("|"),
    [activePool]
  );

  useEffect(() => {
    rebuildSessionQueue(activePool, progressMapRef.current);
    // Reset quiz when active pool tab changes
    if (studyMode === "quiz") {
      setQuizQuestions(buildQuickQuiz(activePool, 10));
      setQuizIndex(0);
      setQuizAnswers({});
      setQuizFinished(false);
      setPendingQuizUpdates(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, activePoolKey, rebuildSessionQueue]);

  // Once initial Firestore progress arrives on first load, order the queue once
  useEffect(() => {
    if (!loading && !initialProgressSyncedRef.current) {
      initialProgressSyncedRef.current = true;
      rebuildSessionQueue(activePool, progressMap);
    }
  }, [activePool, loading, progressMap, rebuildSessionQueue]);

  // Deep-link word jump from global Command Palette (Ctrl + K)
  useEffect(() => {
    if (
      typeof searchToken === "number" &&
      searchToken > 0 &&
      searchToken !== handledSearchTokenRef.current
    ) {
      handledSearchTokenRef.current = searchToken;
      const trimmed = (initialSearchQuery ?? "").trim();
      pendingSearchQueryRef.current = trimmed || null;
      pendingSearchTabRef.current = isValidVocabTab(initialTab)
        ? initialTab
        : null;
      if (pendingSearchTabRef.current !== null) {
        hasManualTabSwitchRef.current = true;
      }
      setSelectedDeck("all");
    }

    const pendingQuery = pendingSearchQueryRef.current;
    if (!pendingQuery || loading || !initialProgressSyncedRef.current) {
      return;
    }

    const normQuery = normalizeSearchText(pendingQuery);
    if (!normQuery) {
      pendingSearchQueryRef.current = null;
      pendingSearchTabRef.current = null;
      return;
    }

    const requestedTab = pendingSearchTabRef.current;
    if (requestedTab !== null && activeTab !== requestedTab) {
      hasManualTabSwitchRef.current = true;
      setActiveTab(requestedTab);
      return;
    }

    if (requestedTab !== null) {
      const inRequested = findWordMatchInPool(activePool, normQuery);
      if (inRequested && activePoolById.has(inRequested.id)) {
        const idx = sessionQueueIds.indexOf(inRequested.id);
        if (idx >= 0) {
          pendingSearchQueryRef.current = null;
          pendingSearchTabRef.current = null;
          setStudyMode("flashcard");
          setSessionComplete(false);
          setFlipped(false);
          setTilt({ rx: 0, ry: 0 });
          setCardIndex(idx);
        }
        return;
      }
      pendingSearchQueryRef.current = null;
      pendingSearchTabRef.current = null;
      return;
    }

    const activeMatch = findWordMatchWithRank(activePool, normQuery);
    const starterMatch = findWordMatchWithRank(TOEIC_STARTER_VOCAB, normQuery);
    const customMatch = findWordMatchWithRank(customWords, normQuery);

    const bestCrossPool =
      starterMatch && customMatch
        ? starterMatch.rank <= customMatch.rank
          ? {
              word: starterMatch.word,
              rank: starterMatch.rank,
              tab: starterMatch.word.tier as VocabTabId,
            }
          : {
              word: customMatch.word,
              rank: customMatch.rank,
              tab: "custom" as VocabTabId,
            }
        : starterMatch
          ? {
              word: starterMatch.word,
              rank: starterMatch.rank,
              tab: starterMatch.word.tier as VocabTabId,
            }
          : customMatch
            ? {
                word: customMatch.word,
                rank: customMatch.rank,
                tab: "custom" as VocabTabId,
              }
            : null;

    if (
      activeMatch &&
      (!bestCrossPool || activeMatch.rank <= bestCrossPool.rank) &&
      activePoolById.has(activeMatch.word.id)
    ) {
      const idx = sessionQueueIds.indexOf(activeMatch.word.id);
      if (idx >= 0) {
        pendingSearchQueryRef.current = null;
        setStudyMode("flashcard");
        setSessionComplete(false);
        setFlipped(false);
        setTilt({ rx: 0, ry: 0 });
        setCardIndex(idx);
      }
      return;
    }

    if (bestCrossPool && activeTab !== bestCrossPool.tab) {
      hasManualTabSwitchRef.current = true;
      setActiveTab(bestCrossPool.tab);
      return;
    }

    pendingSearchQueryRef.current = null;
  }, [
    activePool,
    activePoolById,
    activeTab,
    customWords,
    initialSearchQuery,
    initialTab,
    loading,
    searchToken,
    sessionQueueIds,
  ]);

  // Modal lifecycle: focus input & Escape to close
  useEffect(() => {
    if (!addModalOpen) return;
    const focusTimer = window.setTimeout(() => {
      wordInputRef.current?.focus();
    }, 10);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !savingCustom) {
        setAddModalOpen(false);
        setFormError(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [addModalOpen, savingCustom]);

  const currentWord = useMemo(() => {
    if (sessionQueueIds.length === 0) return null;
    const safeIdx = Math.min(cardIndex, sessionQueueIds.length - 1);
    return activePoolById.get(sessionQueueIds[safeIdx]) ?? activePool[0] ?? null;
  }, [activePool, activePoolById, cardIndex, sessionQueueIds]);

  const activeStats = useMemo(() => {
    const now = new Date();
    const due = countDueToday(activePool, progressMap, now);
    let mastered = 0;
    for (const word of activePool) {
      if (progressMap[word.id]?.status === "mastered") {
        mastered += 1;
      }
    }
    return {
      total: activePool.length,
      due,
      mastered,
    };
  }, [activePool, progressMap]);

  const speakWord = useCallback(
    (text: string, targetAccent: SpeechAccent) => {
      setSpeechError(null);
      if (
        typeof window === "undefined" ||
        !("speechSynthesis" in window) ||
        !window.speechSynthesis ||
        typeof window.speechSynthesis.speak !== "function" ||
        typeof SpeechSynthesisUtterance !== "function"
      ) {
        setSpeechError("Trình duyệt hiện tại chưa hỗ trợ phát âm trực tiếp.");
        return;
      }

      try {
        window.speechSynthesis.cancel?.();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = targetAccent;
        utterance.rate = 0.92;

        const voices = window.speechSynthesis.getVoices?.() ?? [];
        const lowerAccent = targetAccent.toLowerCase();
        const matchedVoice =
          voices.find((v) => v.lang.toLowerCase() === lowerAccent) ??
          voices.find((v) => v.lang.toLowerCase().startsWith(lowerAccent));
        if (matchedVoice) {
          utterance.voice = matchedVoice;
        }

        utterance.onerror = (event) => {
          const errorCode = (event as SpeechSynthesisErrorEvent | undefined)
            ?.error;
          if (errorCode === "canceled" || errorCode === "interrupted") {
            return;
          }
          if (mountedRef.current) {
            setSpeechError("Không thể phát âm từ này trên thiết bị hiện tại.");
          }
        };

        window.speechSynthesis.speak(utterance);
      } catch {
        setSpeechError("Không thể phát âm từ này trên thiết bị hiện tại.");
      }
    },
    []
  );

  const handleSelectTab = (tab: VocabTabId) => {
    hasManualTabSwitchRef.current = true;
    setActiveTab(tab);
    setSelectedDeck("all");
    setMutationError(null);
    setSpeechError(null);
    setPendingQuizUpdates(null);
  };

  const handleSwitchMode = (nextMode: StudyMode) => {
    setStudyMode(nextMode);
    setMutationError(null);
    setSpeechError(null);
    setPendingQuizUpdates(null);
    if (nextMode === "quiz") {
      setQuizQuestions(buildQuickQuiz(activePool, 10));
      setQuizIndex(0);
      setQuizAnswers({});
      setQuizFinished(false);
    } else {
      setFlipped(false);
    }
  };

  const handleRateCard = async (rating: SrsRating) => {
    if (!currentWord) return;
    setMutationError(null);

    const now = new Date();
    const prevProgress = progressMap[currentWord.id];
    const nextProgress = scheduleNextReview(
      prevProgress,
      rating,
      now,
      currentWord.id,
      currentWord.tier
    );

    setProgressMap((prev) => ({
      ...prev,
      [currentWord.id]: nextProgress,
    }));

    // Advance study queue cleanly
    const currentId = currentWord.id;
    let nextQueue = sessionQueueIds;
    if (
      rating === "again" &&
      sessionQueueIds.length > 1 &&
      sessionQueueIds.filter((id) => id === currentId).length < 2
    ) {
      nextQueue = [...sessionQueueIds, currentId];
      setSessionQueueIds(nextQueue);
    }

    if (cardIndex + 1 >= nextQueue.length) {
      setSessionComplete(true);
    } else {
      setCardIndex(cardIndex + 1);
      setFlipped(false);
      setTilt({ rx: 0, ry: 0 });
    }

    if (isDemoMode || !user?.uid || !isFirebaseConfigured()) {
      return;
    }

    try {
      const db = getFirestoreDb();
      const ref = doc(db, "users", user.uid, "vocabProgress", currentWord.id);
      const payload: VocabProgress = {
        wordId: nextProgress.wordId,
        tier: nextProgress.tier,
        status: nextProgress.status,
        correctCount: nextProgress.correctCount,
        wrongCount: nextProgress.wrongCount,
        nextReviewAt: nextProgress.nextReviewAt,
        lastReviewedAt: nextProgress.lastReviewedAt,
      };
      await setDoc(ref, payload);
    } catch {
      if (!mountedRef.current) return;
      setProgressMap((prev) => {
        const copy = { ...prev };
        if (prevProgress) {
          copy[currentWord.id] = prevProgress;
        } else {
          delete copy[currentWord.id];
        }
        return copy;
      });
      setMutationError(
        "Không thể lưu tiến độ ôn tập. Vui lòng kiểm tra kết nối và thử lại."
      );
    }
  };

  const handlePrevCard = () => {
    if (sessionQueueIds.length === 0) return;
    setSessionComplete(false);
    setFlipped(false);
    setTilt({ rx: 0, ry: 0 });
    setCardIndex((prev) => (prev > 0 ? prev - 1 : sessionQueueIds.length - 1));
  };

  const handleNextCard = () => {
    if (sessionQueueIds.length === 0) return;
    setSessionComplete(false);
    setFlipped(false);
    setTilt({ rx: 0, ry: 0 });
    setCardIndex((prev) =>
      prev + 1 < sessionQueueIds.length ? prev + 1 : 0
    );
  };

  const handleJumpToWord = (wordId: string) => {
    const existingIdx = sessionQueueIds.indexOf(wordId);
    if (existingIdx >= 0) {
      setCardIndex(existingIdx);
    } else {
      setSessionQueueIds((prev) => [wordId, ...prev]);
      setCardIndex(0);
    }
    setStudyMode("flashcard");
    setSessionComplete(false);
    setFlipped(false);
    setTilt({ rx: 0, ry: 0 });
  };

  const handleFlipCard = useCallback(
    (sourceButton?: HTMLButtonElement | null) => {
      const shouldMoveFocus =
        typeof document !== "undefined" &&
        Boolean(sourceButton) &&
        document.activeElement === sourceButton;

      setFlipped((prev) => {
        const next = !prev;
        if (shouldMoveFocus) {
          if (focusTimerRef.current !== null) {
            window.clearTimeout(focusTimerRef.current);
          }
          focusTimerRef.current = window.setTimeout(() => {
            focusTimerRef.current = null;
            if (!mountedRef.current) return;
            if (next) {
              backFlipBtnRef.current?.focus();
            } else {
              frontFlipBtnRef.current?.focus();
            }
          }, 0);
        }
        return next;
      });
    },
    []
  );

  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (prefersReducedMotion || e.pointerType === "touch") return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const dy = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    setTilt({
      rx: Number((-dy * 3.5).toFixed(2)),
      ry: Number((dx * 4.5).toFixed(2)),
    });
  };

  const handleCardPointerLeave = () => {
    setTilt({ rx: 0, ry: 0 });
  };

  const commitQuizUpdates = useCallback(
    async (updates: VocabProgress[]) => {
      setMutationError(null);
      const prevSnapshot: Record<string, VocabProgress | undefined> = {};
      for (const item of updates) {
        prevSnapshot[item.wordId] = progressMapRef.current[item.wordId];
      }

      setProgressMap((prev) => {
        const next = { ...prev };
        for (const item of updates) {
          next[item.wordId] = item;
        }
        return next;
      });

      if (
        isDemoMode ||
        !user?.uid ||
        !isFirebaseConfigured() ||
        updates.length === 0
      ) {
        setPendingQuizUpdates(null);
        return;
      }

      setSavingQuiz(true);
      try {
        const db = getFirestoreDb();
        const batch = writeBatch(db);
        for (const item of updates) {
          const ref = doc(db, "users", user.uid, "vocabProgress", item.wordId);
          batch.set(ref, {
            wordId: item.wordId,
            tier: item.tier,
            status: item.status,
            correctCount: item.correctCount,
            wrongCount: item.wrongCount,
            nextReviewAt: item.nextReviewAt,
            lastReviewedAt: item.lastReviewedAt,
          });
        }
        await batch.commit();
        if (!mountedRef.current) return;
        setPendingQuizUpdates(null);
      } catch {
        if (!mountedRef.current) return;
        setProgressMap((prev) => {
          const rollback = { ...prev };
          for (const item of updates) {
            const prevProg = prevSnapshot[item.wordId];
            if (prevProg) {
              rollback[item.wordId] = prevProg;
            } else {
              delete rollback[item.wordId];
            }
          }
          return rollback;
        });
        setPendingQuizUpdates(updates);
        setMutationError(
          "Đã chấm điểm xong nhưng chưa thể đồng bộ tiến độ ôn tập. Vui lòng thử lại."
        );
      } finally {
        if (mountedRef.current) {
          setSavingQuiz(false);
        }
      }
    },
    [isDemoMode, user?.uid]
  );

  const handleQuizAdvance = async () => {
    if (savingQuiz || quizFinished) return;
    if (quizIndex + 1 < quizQuestions.length) {
      setQuizIndex((prev) => prev + 1);
      return;
    }

    // Finish quiz and persist SRS updates
    const now = new Date();
    const updates: VocabProgress[] = [];

    quizQuestions.forEach((question, idx) => {
      const chosen = quizAnswers[idx];
      const rating: SrsRating = chosen === question.correctIndex ? "good" : "again";
      const prevProg = progressMapRef.current[question.word.id];
      updates.push(
        scheduleNextReview(
          prevProg,
          rating,
          now,
          question.word.id,
          question.word.tier
        )
      );
    });

    setQuizFinished(true);
    await commitQuizUpdates(updates);
  };

  const handleOpenAddModal = () => {
    const initialFormTier: VocabTier =
      activeTab === "custom" ? defaultTier : activeTab;
    setFormState(createInitialFormState(initialFormTier));
    setFormError(null);
    setIoModalOpen(false);
    setAddModalOpen(true);
  };

  const handleSaveCustomWord = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);
    setMutationError(null);

    const word = formState.word.trim();
    const meaningVi = formState.meaningVi.trim();
    const ipa = formState.ipa.trim();
    const pos = formState.pos.trim();
    const topic = formState.topic.trim();
    const exampleEn = formState.exampleEn.trim();
    const exampleVi = formState.exampleVi.trim();

    if (!word) {
      setFormError("Vui lòng nhập từ vựng tiếng Anh.");
      return;
    }
    if (word.length > 120) {
      setFormError("Từ vựng không được vượt quá 120 ký tự.");
      return;
    }
    if (!meaningVi) {
      setFormError("Vui lòng nhập nghĩa tiếng Việt.");
      return;
    }
    if (meaningVi.length > 300) {
      setFormError("Nghĩa tiếng Việt không được vượt quá 300 ký tự.");
      return;
    }
    if (ipa.length > 120) {
      setFormError("Phiên âm IPA không được vượt quá 120 ký tự.");
      return;
    }
    if (pos.length > 40) {
      setFormError("Từ loại không được vượt quá 40 ký tự.");
      return;
    }
    if (topic.length > 80) {
      setFormError("Chủ đề không được vượt quá 80 ký tự.");
      return;
    }
    if (exampleEn.length > 500 || exampleVi.length > 500) {
      setFormError("Câu ví dụ và bản dịch không được vượt quá 500 ký tự.");
      return;
    }

    const newId = makeCustomWordId();
    const nowMs = Date.now();
    const newWord: VocabWord = {
      id: newId,
      word,
      ipa,
      pos,
      meaningVi,
      exampleEn,
      exampleVi,
      tier: formState.tier,
      topic: topic || "Cá nhân",
      isCustom: true,
    };

    if (isDemoMode || !user?.uid || !isFirebaseConfigured()) {
      setCustomWords((prev) => [newWord, ...prev]);
      setAddModalOpen(false);
      setActiveTab("custom");
      return;
    }

    setSavingCustom(true);
    try {
      const db = getFirestoreDb();
      const ref = doc(db, "users", user.uid, "customVocab", newId);
      await setDoc(ref, {
        id: newId,
        word,
        ipa: ipa || null,
        pos: pos || null,
        meaningVi,
        exampleEn: exampleEn || null,
        exampleVi: exampleVi || null,
        tier: formState.tier,
        topic: topic || null,
        isCustom: true,
        createdAt: nowMs,
      });
      if (!mountedRef.current) return;
      setAddModalOpen(false);
      setActiveTab("custom");
    } catch {
      if (mountedRef.current) {
        setFormError("Không thể lưu từ mới lúc này. Vui lòng thử lại.");
      }
    } finally {
      if (mountedRef.current) {
        setSavingCustom(false);
      }
    }
  };

  const handleDeleteCustomWord = async (wordId: string) => {
    setMutationError(null);

    if (isDemoMode || !user?.uid || !isFirebaseConfigured()) {
      setCustomWords((prev) => prev.filter((w) => w.id !== wordId));
      setProgressMap((prev) => {
        if (!(wordId in prev)) return prev;
        const copy = { ...prev };
        delete copy[wordId];
        return copy;
      });
      return;
    }

    setDeletingWordId(wordId);
    try {
      const db = getFirestoreDb();
      await deleteDoc(doc(db, "users", user.uid, "customVocab", wordId));
      if (progressMap[wordId]) {
        try {
          await deleteDoc(doc(db, "users", user.uid, "vocabProgress", wordId));
        } catch {
          // Non-fatal cleanup if progress doc was already missing.
        }
      }
    } catch {
      if (mountedRef.current) {
        setMutationError("Không thể xóa từ vựng này. Vui lòng thử lại.");
      }
    } finally {
      if (mountedRef.current) {
        setDeletingWordId((prev) => (prev === wordId ? null : prev));
      }
    }
  };

  const handleImportCustomWords = useCallback(
    async (items: ParsedCustomVocabDraft[]) => {
      if (items.length === 0) return;
      setMutationError(null);

      const baseMs = Date.now();
      const prepared = items.map((item, idx) => {
        const newId = makeCustomWordId(idx);
        const word = item.word.trim().slice(0, 120);
        const meaningVi = item.meaningVi.trim().slice(0, 300);
        const ipa = item.ipa.trim().slice(0, 120);
        const pos = item.pos.trim().slice(0, 40);
        const topic = item.topic.trim().slice(0, 80);
        const exampleEn = item.exampleEn.trim().slice(0, 500);
        const exampleVi = item.exampleVi.trim().slice(0, 500);
        const createdAt = baseMs + (items.length - 1 - idx);

        const localWord: VocabWord = {
          id: newId,
          word,
          ipa,
          pos,
          meaningVi,
          exampleEn,
          exampleVi,
          tier: item.tier,
          topic: topic || "Cá nhân",
          isCustom: true,
        };

        const firestorePayload = {
          id: newId,
          word,
          ipa: ipa || null,
          pos: pos || null,
          meaningVi,
          exampleEn: exampleEn || null,
          exampleVi: exampleVi || null,
          tier: item.tier,
          topic: topic || null,
          isCustom: true,
          createdAt,
        };

        return { id: newId, localWord, firestorePayload };
      });

      if (isDemoMode || !user?.uid || !isFirebaseConfigured()) {
        setCustomWords((prev) => [
          ...prepared.map((entry) => entry.localWord),
          ...prev,
        ]);
        hasManualTabSwitchRef.current = true;
        setActiveTab("custom");
        return;
      }

      const db = getFirestoreDb();
      try {
        for (let i = 0; i < prepared.length; i += CUSTOM_VOCAB_BATCH_SIZE) {
          const chunk = prepared.slice(i, i + CUSTOM_VOCAB_BATCH_SIZE);
          const batch = writeBatch(db);
          for (const entry of chunk) {
            const ref = doc(db, "users", user.uid, "customVocab", entry.id);
            batch.set(ref, entry.firestorePayload);
          }
          await batch.commit();
        }
        if (!mountedRef.current) return;
        hasManualTabSwitchRef.current = true;
        setActiveTab("custom");
      } catch {
        throw new Error(
          "Không thể lưu danh sách từ đã nhập lúc này. Vui lòng thử lại."
        );
      }
    },
    [isDemoMode, user?.uid]
  );

  // Next-interval previews for current flashcard
  const intervalLabels = useMemo(() => {
    if (!currentWord) {
      return { again: "10 phút", good: "1 ngày", easy: "7 ngày" };
    }
    const now = new Date();
    const nowMs = now.getTime();
    const prev = progressMap[currentWord.id];
    return {
      again: formatIntervalLabel(
        scheduleNextReview(prev, "again", now, currentWord.id, currentWord.tier)
          .nextReviewAt - nowMs
      ),
      good: formatIntervalLabel(
        scheduleNextReview(prev, "good", now, currentWord.id, currentWord.tier)
          .nextReviewAt - nowMs
      ),
      easy: formatIntervalLabel(
        scheduleNextReview(prev, "easy", now, currentWord.id, currentWord.tier)
          .nextReviewAt - nowMs
      ),
    };
  }, [currentWord, progressMap]);

  const currentQuestion = quizQuestions[quizIndex] ?? null;
  const currentQuizChosen = quizAnswers[quizIndex];
  const quizCorrectCount = useMemo(() => {
    return quizQuestions.reduce((acc, q, idx) => {
      return quizAnswers[idx] === q.correctIndex ? acc + 1 : acc;
    }, 0);
  }, [quizAnswers, quizQuestions]);

  const nowMs = Date.now();
  const masteredPct =
    activeStats.total > 0
      ? Math.round((activeStats.mastered / activeStats.total) * 100)
      : 0;
  const activeErrors = [
    progressLoadError,
    customLoadError,
    mutationError,
    speechError,
  ].filter((msg): msg is string => Boolean(msg));

  return (
    <section className="space-y-4">
      <div className="ui-card bento-tile p-3.5 sm:p-5">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]">
              <BookOpen className="h-5 w-5" strokeWidth={1.7} />
            </div>
            <div>
              <h1 className="font-editorial text-lg font-semibold tracking-tight text-[var(--text)]">
                Từ vựng TOEIC
              </h1>
              <p className="text-xs text-[var(--text-muted)]">
                Học theo mốc điểm mục tiêu với thẻ ghi nhớ, phát âm Anh–Mỹ và trắc nghiệm nhanh.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setAddModalOpen(false);
                setIoModalOpen(true);
              }}
              className="ui-btn-outline h-9 px-3 text-xs sm:h-8"
            >
              <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Nhập / Xuất</span>
            </button>
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="ui-btn-primary h-9 px-3 text-xs sm:h-8"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Thêm từ</span>
            </button>
          </div>
        </div>

        {/* Tier & Progress Summary Strip */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="bento-tile bento-peach flex items-center justify-between gap-3 px-4 py-3">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.05em] bento-muted">
                Cần ôn hôm nay
              </div>
              <div className="mt-0.5 text-xs bento-muted">
                Mốc {activeTab === "custom" ? "Từ của tôi" : activeTab === 900 ? "900+" : activeTab}
              </div>
            </div>
            <div className="tabular-nums text-xl font-bold tracking-tight text-[var(--w-peach-ink)]">
              {activeStats.due}/{activeStats.total}
            </div>
          </div>

          <div className="bento-tile bento-lavender space-y-2 px-4 py-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-[0.05em] bento-muted">
                Đã thuộc
              </span>
              <span className="tabular-nums text-sm font-bold text-[var(--w-lavender-ink)]">
                {activeStats.mastered}/{activeStats.total}{" "}
                <span className="text-xs font-medium bento-muted">
                  ({masteredPct}%)
                </span>
              </span>
            </div>
            <div
              className="h-1.5 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: "var(--w-lavender-bar-bg)" }}
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${masteredPct}%`,
                  backgroundColor: "var(--w-lavender-bar-fg)",
                }}
              />
            </div>
          </div>
        </div>

        {/* Tier Segmented Tabs + Mode Switcher */}
        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="tablist"
            aria-label="Mốc từ vựng TOEIC"
            className="flex gap-1 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-1 no-scrollbar sm:inline-grid sm:grid-cols-5"
          >
            {TIER_TABS.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={String(tab.id)}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => handleSelectTab(tab.id)}
                  className={`flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors sm:px-2.5 ${
                    selected
                      ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-xs"
                      : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                  }`}
                >
                  <span className="truncate">{tab.label}</span>
                  {tab.id === "custom" && (
                    <span className="tabular-nums rounded bg-[var(--surface-muted)] px-1 py-0.25 text-[10px] text-[var(--text-subtle)]">
                      {customWords.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div
            role="tablist"
            aria-label="Chế độ học từ vựng"
            className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-1 sm:inline-grid"
          >
            <button
              type="button"
              role="tab"
              aria-selected={studyMode === "flashcard"}
              onClick={() => handleSwitchMode("flashcard")}
              className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                studyMode === "flashcard"
                  ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-xs"
                  : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
              }`}
            >
              <Layers className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Thẻ ghi nhớ</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={studyMode === "quiz"}
              onClick={() => handleSwitchMode("quiz")}
              className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                studyMode === "quiz"
                  ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-xs"
                  : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
              }`}
            >
              <ListChecks className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Trắc nghiệm nhanh</span>
            </button>
          </div>
        </div>

        {/* Thematic Deck Filter Strip from D:\TOEIC */}
        {activeTab !== "custom" && (
          <div
            role="group"
            aria-label="Lọc theo bộ chủ đề TOEIC"
            className="mt-2.5 flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              onClick={() => setSelectedDeck("all")}
              aria-pressed={selectedDeck === "all"}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                selectedDeck === "all"
                  ? "border-[var(--border-strong)] bg-[var(--accent)] text-[var(--accent-fg)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
              }`}
            >
              <span>Theo mốc {activeTab === 900 ? "900+" : activeTab}</span>
              <span className="tabular-nums opacity-75">
                {TOEIC_STARTER_VOCAB.filter((w) => w.tier === activeTab).length}
              </span>
            </button>

            {VOCAB_DECK_CATALOG.map((deck) => {
              const selected = selectedDeck === deck.id;
              const count = deckWordCounts[deck.id] ?? 0;
              return (
                <button
                  key={deck.id}
                  type="button"
                  onClick={() => setSelectedDeck(deck.id)}
                  aria-pressed={selected}
                  title={deck.descriptionVi}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    selected
                      ? "border-[var(--border-strong)] bg-[var(--accent)] text-[var(--accent-fg)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
                  }`}
                >
                  <span>{deck.shortLabel}</span>
                  <span className="tabular-nums opacity-75">{count}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Alerts */}
        {activeErrors.length > 0 && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs"
            style={{
              backgroundColor: "var(--status-err-bg)",
              borderColor: "var(--status-err-border)",
              color: "var(--status-err)",
            }}
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.7} />
            <div className="space-y-1">
              {activeErrors.map((msg, idx) => (
                <p key={idx}>{msg}</p>
              ))}
            </div>
          </div>
        )}

        {/* Loading State */}
        {loading ? (
          <div className="mt-4 flex items-center justify-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-12 text-xs text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
            <span>Đang đồng bộ bộ từ vựng...</span>
          </div>
        ) : activePool.length === 0 ? (
          /* Empty Custom Vocab State */
          <div className="mt-4 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface-muted)]/45 px-5 py-10 text-center">
            <p className="text-sm font-medium text-[var(--text)]">
              Chưa có từ cá nhân nào
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Thêm từ mới bạn gặp trong lúc luyện đề để ôn chung theo lịch nhắc ngắt quãng.
            </p>
            <div className="mt-4 flex justify-center gap-2">
              <button
                type="button"
                onClick={handleOpenAddModal}
                className="ui-btn-primary h-8 px-3.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Thêm từ đầu tiên</span>
              </button>
            </div>
          </div>
        ) : studyMode === "flashcard" ? (
          /* FLASHCARD MODE */
          <div className="mt-4 space-y-4">
            {/* Accent & Session Progress Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-[var(--text-subtle)]">Giọng đọc:</span>
                <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--surface-muted)] p-0.5">
                  <button
                    type="button"
                    onClick={() => setAccent("en-US")}
                    aria-pressed={accent === "en-US"}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                      accent === "en-US"
                        ? "bg-[var(--surface)] text-[var(--text)] shadow-xs"
                        : "text-[var(--text-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    US
                  </button>
                  <button
                    type="button"
                    onClick={() => setAccent("en-GB")}
                    aria-pressed={accent === "en-GB"}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                      accent === "en-GB"
                        ? "bg-[var(--surface)] text-[var(--text)] shadow-xs"
                        : "text-[var(--text-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    UK
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="tabular-nums text-[var(--text-muted)]">
                  Thẻ {Math.min(cardIndex + 1, sessionQueueIds.length)} /{" "}
                  {sessionQueueIds.length}
                </span>
                <button
                  type="button"
                  onClick={() => rebuildSessionQueue(activePool, progressMap)}
                  className="ui-btn-ghost h-7 px-2 text-xs"
                  title="Sắp xếp lại theo thứ tự ưu tiên ôn tập"
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Ưu tiên ôn</span>
                </button>
              </div>
            </div>

            {sessionComplete || !currentWord ? (
              <div className="ui-card flex flex-col items-center justify-center px-6 py-10 text-center">
                <div
                  className="flex h-10 w-10 items-center justify-center rounded-full border"
                  style={{
                    backgroundColor: "var(--status-ok-bg)",
                    borderColor: "var(--status-ok-border)",
                    color: "var(--status-ok)",
                  }}
                >
                  <CheckCircle2 className="h-5 w-5" strokeWidth={1.7} />
                </div>
                <h2 className="mt-3 text-base font-semibold text-[var(--text)]">
                  Đã hoàn thành lượt thẻ hiện tại
                </h2>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Lịch ôn tập tiếp theo đã được cập nhật cho từng từ bạn vừa xem.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => rebuildSessionQueue(activePool, progressMap)}
                    className="ui-btn-primary h-8 px-3.5 text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>Ôn lại lượt mới</span>
                  </button>
                  {activePool.length >= 4 && (
                    <button
                      type="button"
                      onClick={() => handleSwitchMode("quiz")}
                      className="ui-btn-outline h-8 px-3.5 text-xs"
                    >
                      <ListChecks className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>Thử trắc nghiệm 10 câu</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                {/* 3D Tilt & Flip Flashcard */}
                <div
                  style={{ perspective: "1200px" }}
                  onPointerMove={handleCardPointerMove}
                  onPointerLeave={handleCardPointerLeave}
                >
                  <div
                    style={{
                      transform: prefersReducedMotion
                        ? undefined
                        : `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
                      transition: prefersReducedMotion
                        ? undefined
                        : "transform 160ms cubic-bezier(0.22, 1, 0.36, 1)",
                    }}
                  >
                    <div
                      className="relative grid select-none"
                      style={{
                        transformStyle: "preserve-3d",
                        transform: flipped ? "rotateY(180deg)" : "rotateY(0deg)",
                        transition: prefersReducedMotion
                          ? undefined
                          : "transform 360ms cubic-bezier(0.22, 1, 0.36, 1)",
                      }}
                    >
                      {/* Front Face */}
                      <div
                        aria-hidden={flipped}
                        className={`bento-tile bento-butter relative col-start-1 row-start-1 flex min-h-[240px] flex-col justify-between p-4 sm:min-h-[270px] sm:p-6 ${
                          flipped ? "pointer-events-none" : ""
                        }`}
                        style={{
                          backfaceVisibility: "hidden",
                          WebkitBackfaceVisibility: "hidden",
                        }}
                      >
                        <button
                          ref={frontFlipBtnRef}
                          type="button"
                          aria-pressed={flipped}
                          aria-label={`Lật thẻ từ vựng ${currentWord.word}`}
                          tabIndex={flipped ? -1 : 0}
                          disabled={flipped}
                          onClick={(e) => handleFlipCard(e.currentTarget)}
                          className="absolute inset-0 z-0 cursor-pointer rounded-[22px] bg-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                        />

                        <div className="pointer-events-none relative z-10 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-lg border border-[var(--w-butter-line)] bg-[var(--surface)]/85 px-2.5 py-0.5 text-[11px] font-medium text-[var(--text)]">
                              {currentWord.topic || "Chung"}
                            </span>
                            <span className="tabular-nums rounded-lg border border-[var(--w-butter-line)] bg-[var(--surface)]/85 px-2.5 py-0.5 text-[11px] font-medium text-[var(--text)]">
                              {getTierBadgeLabel(currentWord.tier)}
                            </span>
                            <span className="rounded-lg border border-[var(--w-butter-line)] bg-[var(--surface)]/85 px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                              {getStatusLabel(progressMap[currentWord.id])}
                            </span>
                          </div>

                          <button
                            type="button"
                            tabIndex={flipped ? -1 : 0}
                            disabled={flipped}
                            onClick={() => speakWord(currentWord.word, accent)}
                            aria-label={`Phát âm từ ${currentWord.word}`}
                            className="pointer-events-auto inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50"
                            style={{
                              backgroundColor: "var(--w-butter-btn)",
                              color: "var(--w-butter-btn-fg)",
                            }}
                          >
                            <Volume2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                            <span>Phát âm</span>
                          </button>
                        </div>

                        <div className="pointer-events-none relative z-10 my-4 text-center sm:my-6">
                          <div className="font-editorial text-3xl font-semibold tracking-tight text-[var(--w-butter-ink)] sm:text-4xl">
                            {currentWord.word}
                          </div>
                          <div className="mt-2.5 flex items-center justify-center gap-2 text-xs bento-muted">
                            {currentWord.ipa && (
                              <span className="font-mono">{currentWord.ipa}</span>
                            )}
                            {currentWord.pos && (
                              <span className="rounded-md border border-[var(--w-butter-line)] bg-[var(--surface)]/85 px-2 py-0.5 text-[11px] font-medium text-[var(--text)]">
                                {currentWord.pos}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="pointer-events-none relative z-10 flex items-center justify-between text-[11px] bento-muted">
                          <span>Nhấn vào thẻ để xem nghĩa và câu ví dụ</span>
                          <span className="tabular-nums">
                            {formatNextReviewBadge(
                              progressMap[currentWord.id],
                              nowMs
                            )}
                          </span>
                        </div>
                      </div>

                      {/* Back Face */}
                      <div
                        aria-hidden={!flipped}
                        className={`bento-tile bento-cream relative col-start-1 row-start-1 flex min-h-[240px] flex-col justify-between p-4 sm:min-h-[270px] sm:p-6 ${
                          !flipped ? "pointer-events-none" : ""
                        }`}
                        style={{
                          backfaceVisibility: "hidden",
                          WebkitBackfaceVisibility: "hidden",
                          transform: "rotateY(180deg)",
                        }}
                      >
                        <button
                          ref={backFlipBtnRef}
                          type="button"
                          aria-pressed={flipped}
                          aria-label={`Úp lại thẻ từ vựng ${currentWord.word}`}
                          tabIndex={flipped ? 0 : -1}
                          disabled={!flipped}
                          onClick={(e) => handleFlipCard(e.currentTarget)}
                          className="absolute inset-0 z-0 cursor-pointer rounded-[22px] bg-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                        />

                        <div className="pointer-events-none relative z-10 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-baseline gap-2">
                            <span className="font-editorial text-lg font-semibold text-[var(--w-cream-ink)]">
                              {currentWord.word}
                            </span>
                            {currentWord.ipa && (
                              <span className="font-mono text-xs bento-muted">
                                {currentWord.ipa}
                              </span>
                            )}
                            {currentWord.pos && (
                              <span className="text-xs bento-muted">
                                ({currentWord.pos})
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            tabIndex={flipped ? 0 : -1}
                            disabled={!flipped}
                            onClick={() => speakWord(currentWord.word, accent)}
                            aria-label={`Nghe lại từ ${currentWord.word}`}
                            className="pointer-events-auto ui-btn-outline h-8 border-[var(--w-cream-line)] px-2.5 text-xs"
                          >
                            <Volume2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                            <span>Phát âm</span>
                          </button>
                        </div>

                        <div className="pointer-events-none relative z-10 my-4 space-y-3">
                          <div>
                            <div className="text-[11px] font-medium uppercase tracking-wide bento-muted">
                              Nghĩa tiếng Việt
                            </div>
                            <p className="font-editorial mt-1 text-xl font-semibold text-[var(--w-cream-ink)]">
                              {currentWord.meaningVi}
                            </p>
                          </div>

                          {(currentWord.exampleEn || currentWord.exampleVi) && (
                            <div className="rounded-2xl border border-[var(--w-cream-line)] bg-[var(--surface)]/85 px-3.5 py-2.5 text-xs">
                              {currentWord.exampleEn && (
                                <p className="font-medium text-[var(--text)]">
                                  {currentWord.exampleEn}
                                </p>
                              )}
                              {currentWord.exampleVi && (
                                <p className="mt-1 text-[var(--text-muted)]">
                                  {currentWord.exampleVi}
                                </p>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="pointer-events-none relative z-10 flex items-center justify-between border-t border-[var(--w-cream-line)] pt-3 text-[11px] bento-muted">
                          <span>Nhấn lại vào thẻ để úp xuống</span>
                          {currentWord.isCustom && (
                            <button
                              type="button"
                              tabIndex={flipped ? 0 : -1}
                              disabled={!flipped || deletingWordId === currentWord.id}
                              onClick={() => {
                                void handleDeleteCustomWord(currentWord.id);
                              }}
                              className="pointer-events-auto ui-btn-ghost h-7 px-2 text-[11px] text-[var(--w-cream-muted)] hover:text-[var(--status-err)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                              <span>Xóa từ này</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* SRS Controls & Card Navigation */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center justify-between gap-2 sm:justify-start sm:gap-1.5">
                    <button
                      type="button"
                      onClick={handlePrevCard}
                      aria-label="Thẻ trước"
                      className="ui-btn-outline h-10 w-10 p-0 sm:h-9 sm:w-9"
                    >
                      <ChevronLeft className="h-4 w-4" strokeWidth={1.7} />
                    </button>
                    <span className="tabular-nums text-xs font-medium text-[var(--text-muted)] sm:hidden">
                      {Math.min(cardIndex + 1, sessionQueueIds.length)} /{" "}
                      {sessionQueueIds.length}
                    </span>
                    <button
                      type="button"
                      onClick={handleNextCard}
                      aria-label="Thẻ tiếp theo"
                      className="ui-btn-outline h-10 w-10 p-0 sm:h-9 sm:w-9"
                    >
                      <ChevronRight className="h-4 w-4" strokeWidth={1.7} />
                    </button>
                  </div>

                  <div className="grid flex-1 grid-cols-3 gap-2 sm:max-w-lg">
                    <button
                      type="button"
                      onClick={() => {
                        void handleRateCard("again");
                      }}
                      className="ui-btn-outline min-h-12 flex-col gap-0.5 px-2 py-1.5 text-xs sm:h-10 sm:min-h-0 sm:px-2.5"
                    >
                      <span className="font-medium">Chưa nhớ</span>
                      <span className="tabular-nums text-[10px] text-[var(--text-subtle)]">
                        {intervalLabels.again}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void handleRateCard("good");
                      }}
                      className="ui-btn-outline min-h-12 flex-col gap-0.5 px-2 py-1.5 text-xs sm:h-10 sm:min-h-0 sm:px-2.5"
                    >
                      <span className="font-medium">Hơi nhớ</span>
                      <span className="tabular-nums text-[10px] text-[var(--text-subtle)]">
                        {intervalLabels.good}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void handleRateCard("easy");
                      }}
                      className="ui-btn-primary min-h-12 flex-col gap-0.5 px-2 py-1.5 text-xs sm:h-10 sm:min-h-0 sm:px-2.5"
                    >
                      <span className="font-medium">Đã thuộc</span>
                      <span className="tabular-nums text-[10px] opacity-80">
                        {intervalLabels.easy}
                      </span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        ) : /* QUICK QUIZ MODE */
        activePool.length < 4 || quizQuestions.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface-muted)]/45 px-5 py-10 text-center">
            <p className="text-sm font-medium text-[var(--text)]">
              Cần tối thiểu 4 từ khác nghĩa để tạo bài trắc nghiệm
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Hãy thêm thêm từ mới hoặc chọn một mốc điểm (450 / 600 / 750 / 900+) để luyện 10 câu nhanh.
            </p>
            <div className="mt-4 flex justify-center gap-2">
              <button
                type="button"
                onClick={handleOpenAddModal}
                className="ui-btn-primary h-8 px-3.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Thêm từ</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode("flashcard")}
                className="ui-btn-outline h-8 px-3.5 text-xs"
              >
                <span>Về thẻ ghi nhớ</span>
              </button>
            </div>
          </div>
        ) : quizFinished ? (
          <div className="mt-4 space-y-4">
            <div className="ui-card p-6 text-center">
              <div
                className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border"
                style={{
                  backgroundColor: "var(--status-ok-bg)",
                  borderColor: "var(--status-ok-border)",
                  color: "var(--status-ok)",
                }}
              >
                <Check className="h-5 w-5" strokeWidth={1.7} />
              </div>
              <h2 className="mt-3 text-base font-semibold text-[var(--text)]">
                Hoàn thành bài kiểm tra
              </h2>
              <p className="tabular-nums mt-1 text-sm font-medium text-[var(--text-muted)]">
                Đúng {quizCorrectCount} / {quizQuestions.length} câu (
                {Math.round((quizCorrectCount / quizQuestions.length) * 100)}%)
              </p>
              <p className="mt-1 text-xs text-[var(--text-subtle)]">
                {savingQuiz
                  ? "Đang lưu tiến độ ôn tập..."
                  : pendingQuizUpdates
                    ? "Chưa thể đồng bộ tiến độ ôn tập. Bấm thử lưu lại để lưu kết quả."
                    : "Tiến độ ôn tập ngắt quãng của các từ vừa làm đã được cập nhật."}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {pendingQuizUpdates && (
                  <button
                    type="button"
                    disabled={savingQuiz}
                    onClick={() => {
                      void commitQuizUpdates(pendingQuizUpdates);
                    }}
                    className="ui-btn-primary h-8 px-3.5 text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>Thử lưu lại</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={savingQuiz}
                  onClick={() => {
                    setPendingQuizUpdates(null);
                    setMutationError(null);
                    setQuizQuestions(buildQuickQuiz(activePool, 10));
                    setQuizIndex(0);
                    setQuizAnswers({});
                    setQuizFinished(false);
                  }}
                  className={
                    pendingQuizUpdates
                      ? "ui-btn-outline h-8 px-3.5 text-xs"
                      : "ui-btn-primary h-8 px-3.5 text-xs"
                  }
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Làm bài mới</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchMode("flashcard")}
                  className="ui-btn-outline h-8 px-3.5 text-xs"
                >
                  <span>Quay lại Thẻ ghi nhớ</span>
                </button>
              </div>
            </div>

            {quizQuestions.some((q, i) => quizAnswers[i] !== q.correctIndex) && (
              <div className="ui-card p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-subtle)]">
                  Các từ cần xem lại
                </h3>
                <ul className="mt-2.5 divide-y divide-[var(--border)]">
                  {quizQuestions.map((q, idx) => {
                    if (quizAnswers[idx] === q.correctIndex) return null;
                    return (
                      <li key={q.word.id} className="py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--text)]">
                            {q.word.word}{" "}
                            {q.word.ipa && (
                              <span className="font-mono font-normal text-[var(--text-subtle)]">
                                {q.word.ipa}
                              </span>
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => speakWord(q.word.word, accent)}
                            aria-label={`Phát âm ${q.word.word}`}
                            className="ui-btn-ghost h-7 px-2 text-xs"
                          >
                            <Volume2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                          </button>
                        </div>
                        <p className="mt-0.5 text-[var(--text-muted)]">
                          {q.word.meaningVi}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        ) : currentQuestion ? (
          <div className="mt-4 space-y-4">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span className="tabular-nums font-medium">
                Câu {quizIndex + 1} / {quizQuestions.length}
              </span>
              <span className="tabular-nums">
                Đã trả lời: {Object.keys(quizAnswers).length}/{quizQuestions.length}
              </span>
            </div>

            <div className="ui-card p-3.5 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-xl font-semibold tracking-tight text-[var(--text)]">
                      {currentQuestion.word.word}
                    </span>
                    {currentQuestion.word.pos && (
                      <span className="text-xs text-[var(--text-subtle)]">
                        {currentQuestion.word.pos}
                      </span>
                    )}
                  </div>
                  {currentQuestion.word.ipa && (
                    <div className="mt-0.5 font-mono text-xs text-[var(--text-muted)]">
                      {currentQuestion.word.ipa}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => speakWord(currentQuestion.word.word, accent)}
                  aria-label={`Phát âm ${currentQuestion.word.word}`}
                  className="ui-btn-outline h-8 px-2.5 text-xs"
                >
                  <Volume2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Phát âm</span>
                </button>
              </div>

              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {currentQuestion.options.map((opt, optIdx) => {
                  const answered = currentQuizChosen !== undefined;
                  const isCorrect = optIdx === currentQuestion.correctIndex;
                  const isChosen = optIdx === currentQuizChosen;

                  let style: React.CSSProperties | undefined;
                  if (answered && isCorrect) {
                    style = {
                      backgroundColor: "var(--status-ok-bg)",
                      borderColor: "var(--status-ok-border)",
                      color: "var(--status-ok)",
                    };
                  } else if (answered && isChosen && !isCorrect) {
                    style = {
                      backgroundColor: "var(--status-err-bg)",
                      borderColor: "var(--status-err-border)",
                      color: "var(--status-err)",
                    };
                  }

                  return (
                    <button
                      key={`${currentQuestion.word.id}-opt-${optIdx}`}
                      type="button"
                      data-quiz-option="true"
                      disabled={answered}
                      onClick={() =>
                        setQuizAnswers((prev) => ({
                          ...prev,
                          [quizIndex]: optIdx,
                        }))
                      }
                      style={style}
                      className="ui-option-hover flex min-h-12 items-center justify-between gap-2 px-3.5 py-3 text-left text-xs font-medium text-[var(--text)] disabled:cursor-default sm:min-h-0 sm:py-2.5"
                    >
                      <span>{opt}</span>
                      {answered && isCorrect && (
                        <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
                      )}
                    </button>
                  );
                })}
              </div>

              {currentQuizChosen !== undefined && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-3">
                  <div className="min-w-0 flex-1 text-xs">
                    {currentQuestion.word.exampleEn && (
                      <p className="font-medium text-[var(--text)]">
                        {currentQuestion.word.exampleEn}
                      </p>
                    )}
                    {currentQuestion.word.exampleVi && (
                      <p className="mt-0.5 text-[var(--text-muted)]">
                        {currentQuestion.word.exampleVi}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      void handleQuizAdvance();
                    }}
                    className="ui-btn-primary h-8 shrink-0 px-3.5 text-xs"
                  >
                    <span>
                      {quizIndex + 1 === quizQuestions.length
                        ? "Xem kết quả"
                        : "Câu tiếp theo"}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {/* Word Directory for Active Tab */}
      {!loading && activePool.length > 0 && (
        <div className="ui-card p-3.5 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--text)]">
              Danh sách từ trong mục hiện tại
            </h2>
            <span className="tabular-nums text-xs text-[var(--text-subtle)]">
              {activePool.length} từ
            </span>
          </div>

          <ul className="mt-3 max-h-72 divide-y divide-[var(--border)] overflow-y-auto rounded-lg border border-[var(--border)]">
            {activePool.map((item) => {
              const prog = progressMap[item.id];
              const isCurrent = currentWord?.id === item.id;
              return (
                <li
                  key={item.id}
                  className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs ${
                    isCurrent ? "bg-[var(--surface-muted)]" : ""
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleJumpToWord(item.id)}
                    className="min-w-0 flex-1 text-left focus:outline-none"
                  >
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="font-semibold text-[var(--text)]">
                        {item.word}
                      </span>
                      {item.ipa && (
                        <span className="font-mono text-[11px] text-[var(--text-subtle)]">
                          {item.ipa}
                        </span>
                      )}
                      {item.pos && (
                        <span className="text-[11px] text-[var(--text-muted)]">
                          {item.pos}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[var(--text-muted)]">
                      {item.meaningVi}
                    </p>
                  </button>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="tabular-nums hidden rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-subtle)] sm:inline-block">
                      {formatNextReviewBadge(prog, nowMs)}
                    </span>
                    <button
                      type="button"
                      onClick={() => speakWord(item.word, accent)}
                      aria-label={`Phát âm ${item.word}`}
                      className="ui-btn-ghost h-7 w-7 p-0"
                    >
                      <Volume2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                    </button>
                    {item.isCustom && (
                      <button
                        type="button"
                        onClick={() => {
                          void handleDeleteCustomWord(item.id);
                        }}
                        disabled={deletingWordId === item.id}
                        aria-label={`Xóa từ ${item.word}`}
                        className="ui-btn-ghost h-7 w-7 p-0 text-[var(--text-muted)] hover:text-[var(--text)]"
                      >
                        {deletingWordId === item.id ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            strokeWidth={1.7}
                          />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                        )}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* "+ Thêm từ" Dialog */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
          <div
            className="fixed inset-0 bg-black/45"
            onClick={() => {
              if (!savingCustom) {
                setAddModalOpen(false);
                setFormError(null);
              }
            }}
            aria-hidden="true"
          />

          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={modalTitleId}
            className="ui-card relative z-10 max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl rounded-b-none border-b-0 pb-safe shadow-lg sm:rounded-[20px] sm:border-b sm:pb-0"
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3.5 sm:px-5 sm:py-4">
              <div>
                <h2
                  id={modalTitleId}
                  className="text-sm font-semibold tracking-tight text-[var(--text)]"
                >
                  Thêm từ vựng cá nhân
                </h2>
                <p className="text-xs text-[var(--text-subtle)]">
                  Lưu từ mới vào bộ từ riêng để ôn tập ngắt quãng mỗi ngày
                </p>
              </div>
              <button
                type="button"
                disabled={savingCustom}
                onClick={() => {
                  setAddModalOpen(false);
                  setFormError(null);
                }}
                aria-label="Đóng hộp thoại thêm từ"
                className="ui-btn-ghost h-8 w-8 p-0"
              >
                <X className="h-4 w-4" strokeWidth={1.7} />
              </button>
            </div>

            <form onSubmit={handleSaveCustomWord} className="space-y-3.5 p-4 sm:p-5">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="custom-vocab-word"
                    className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
                  >
                    Từ tiếng Anh *
                  </label>
                  <input
                    ref={wordInputRef}
                    id="custom-vocab-word"
                    type="text"
                    value={formState.word}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, word: e.target.value }))
                    }
                    placeholder="onboarding"
                    disabled={savingCustom}
                    className="ui-input h-10 px-3 text-sm sm:h-9"
                  />
                </div>

                <div>
                  <label
                    htmlFor="custom-vocab-tier"
                    className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
                  >
                    Mốc điểm *
                  </label>
                  <select
                    id="custom-vocab-tier"
                    value={formState.tier}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        tier: Number(e.target.value) as VocabTier,
                      }))
                    }
                    disabled={savingCustom}
                    className="ui-input h-10 px-2.5 text-sm sm:h-9"
                  >
                    {TIER_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t === 900 ? "900+" : t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="custom-vocab-meaning"
                  className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
                >
                  Nghĩa tiếng Việt *
                </label>
                <input
                  id="custom-vocab-meaning"
                  type="text"
                  value={formState.meaningVi}
                  onChange={(e) =>
                    setFormState((prev) => ({
                      ...prev,
                      meaningVi: e.target.value,
                    }))
                  }
                  placeholder="quy trình hội nhập nhân viên mới"
                  disabled={savingCustom}
                  className="ui-input h-10 px-3 text-sm sm:h-9"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="custom-vocab-ipa"
                    className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
                  >
                    Phiên âm IPA
                  </label>
                  <input
                    id="custom-vocab-ipa"
                    type="text"
                    value={formState.ipa}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, ipa: e.target.value }))
                    }
                    placeholder="/ˈɑːn.bɔːr.dɪŋ/"
                    disabled={savingCustom}
                    className="ui-input h-10 px-3 font-mono text-xs sm:h-9"
                  />
                </div>

                <div>
                  <label
                    htmlFor="custom-vocab-pos"
                    className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
                  >
                    Từ loại
                  </label>
                  <input
                    id="custom-vocab-pos"
                    type="text"
                    value={formState.pos}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, pos: e.target.value }))
                    }
                    placeholder="n., v., adj."
                    disabled={savingCustom}
                    className="ui-input h-10 px-3 text-xs sm:h-9"
                  />
                </div>

                <div>
                  <label
                    htmlFor="custom-vocab-topic"
                    className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
                  >
                    Chủ đề
                  </label>
                  <input
                    id="custom-vocab-topic"
                    type="text"
                    value={formState.topic}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        topic: e.target.value,
                      }))
                    }
                    placeholder="Nhân sự"
                    disabled={savingCustom}
                    className="ui-input h-10 px-3 text-xs sm:h-9"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="custom-vocab-example-en"
                  className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
                >
                  Câu ví dụ tiếng Anh
                </label>
                <input
                  id="custom-vocab-example-en"
                  type="text"
                  value={formState.exampleEn}
                  onChange={(e) =>
                    setFormState((prev) => ({
                      ...prev,
                      exampleEn: e.target.value,
                    }))
                  }
                  placeholder="HR updated the onboarding guide for new staff."
                  disabled={savingCustom}
                  className="ui-input h-10 px-3 text-xs sm:h-9"
                />
              </div>

              <div>
                <label
                  htmlFor="custom-vocab-example-vi"
                  className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
                >
                  Dịch câu ví dụ
                </label>
                <input
                  id="custom-vocab-example-vi"
                  type="text"
                  value={formState.exampleVi}
                  onChange={(e) =>
                    setFormState((prev) => ({
                      ...prev,
                      exampleVi: e.target.value,
                    }))
                  }
                  placeholder="Bộ phận nhân sự đã cập nhật tài liệu hội nhập cho nhân viên mới."
                  disabled={savingCustom}
                  className="ui-input h-10 px-3 text-xs sm:h-9"
                />
              </div>

              {formError && (
                <p
                  role="alert"
                  className="text-xs"
                  style={{ color: "var(--status-err)" }}
                >
                  {formError}
                </p>
              )}

              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:items-center sm:justify-end">
                <button
                  type="button"
                  disabled={savingCustom}
                  onClick={() => {
                    setAddModalOpen(false);
                    setFormError(null);
                  }}
                  className="ui-btn-outline h-10 w-full px-3.5 text-xs sm:h-9 sm:w-auto"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={savingCustom}
                  className="ui-btn-primary h-10 w-full px-4 text-xs sm:h-9 sm:w-auto"
                >
                  {savingCustom ? (
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin"
                      strokeWidth={1.7}
                    />
                  ) : (
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.7} />
                  )}
                  <span>Lưu từ</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <VocabIoModal
        open={ioModalOpen}
        onClose={() => setIoModalOpen(false)}
        defaultTier={activeTab === "custom" ? defaultTier : activeTab}
        customWords={customWords}
        activePoolWords={activePool}
        allWords={allWords}
        existingStarterWords={STARTER_WORD_STRINGS}
        onImportWords={handleImportCustomWords}
      />
    </section>
  );
}
