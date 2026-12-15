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
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Layers,
  List,
  Loader2,
  MessageSquareText,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  setDoc,
} from "firebase/firestore";
import { useOptionalAuth } from "@/components/auth/auth-provider";
import {
  INTERVIEW_CATEGORIES,
  INTERVIEW_CATEGORY_LABELS_VI,
  STARTER_INTERVIEW_CARDS,
} from "@/data/interview-cards";
import { getFirestoreDb, isFirebaseConfigured } from "@/lib/firebase/client";
import {
  MAX_INTERVIEW_ANSWER_LEN,
  MAX_INTERVIEW_KEY_POINTS,
  MAX_INTERVIEW_KEY_POINT_LEN,
  MAX_INTERVIEW_QUESTION_LEN,
  buildInterviewCardFirestorePayload,
  countDueInterviewCards,
  mergeInterviewCards,
  normalizeInterviewCardDoc,
  sanitizeInterviewKeyPoints,
  scheduleInterviewCardReview,
  selectInterviewQueue,
  type InterviewSrsRating,
} from "@/lib/interview/srs";
import { normalizeSearchText } from "@/lib/search/command-search";
import type {
  InterviewCardDoc,
  InterviewCardStatus,
  InterviewCategory,
} from "@/types/domain";

type CategoryFilter = "all" | InterviewCategory;
type StudyMode = "flashcard" | "list";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

function makeCustomInterviewCardId(): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `iv-custom-${Date.now()}-${rand}`;
}

function formatIntervalLabel(intervalMs: number): string {
  const minutes = Math.round(intervalMs / MINUTE_MS);
  if (minutes < 60) {
    return `${Math.max(1, minutes)} phút`;
  }
  const days = Math.round(intervalMs / DAY_MS);
  return `${Math.max(1, days)} ngày`;
}

function formatNextReviewBadge(card: InterviewCardDoc, nowMs: number): string {
  if (card.status === "new") {
    return "Chưa ôn";
  }
  if (card.nextReviewAt <= nowMs) {
    return "Đến hạn ôn";
  }
  const diffMs = card.nextReviewAt - nowMs;
  const minutes = Math.round(diffMs / MINUTE_MS);
  if (minutes < 60) {
    return `Ôn sau ${Math.max(1, minutes)} phút`;
  }
  const hours = Math.round(diffMs / HOUR_MS);
  if (hours < 24) {
    return `Ôn sau ${hours} giờ`;
  }
  const days = Math.ceil(diffMs / DAY_MS);
  return `Ôn sau ${days} ngày`;
}

function getStatusLabel(status: InterviewCardStatus): string {
  if (status === "mastered") return "Đã vững";
  if (status === "learning") return "Đang học";
  return "Mới";
}

function getStatusBadgeStyle(
  card: InterviewCardDoc,
  nowMs: number
): React.CSSProperties | undefined {
  if (card.status === "mastered") {
    return {
      backgroundColor: "var(--status-ok-bg)",
      borderColor: "var(--status-ok-border)",
      color: "var(--status-ok)",
    };
  }
  if (card.status === "learning" && card.nextReviewAt <= nowMs) {
    return {
      backgroundColor: "var(--status-warn-bg)",
      borderColor: "var(--status-warn-border)",
      color: "var(--status-warn)",
    };
  }
  return undefined;
}

function matchesSearchQuery(
  card: InterviewCardDoc,
  normalizedQuery: string
): boolean {
  if (!normalizedQuery) {
    return true;
  }
  const tokens = normalizedQuery.split(" ").filter(Boolean);
  if (tokens.length === 0) {
    return true;
  }
  const haystack = normalizeSearchText(
    [
      card.question,
      card.answer,
      card.keyPoints.join(" "),
      INTERVIEW_CATEGORY_LABELS_VI[card.category],
    ].join(" ")
  );
  return tokens.every((token) => haystack.includes(token));
}

function upsertPersistedCard(
  cards: readonly InterviewCardDoc[],
  nextCard: InterviewCardDoc
): InterviewCardDoc[] {
  const index = cards.findIndex((item) => item.id === nextCard.id);
  if (index === -1) {
    return [...cards, nextCard];
  }
  const updated = [...cards];
  updated[index] = nextCard;
  return updated;
}

function parseKeyPointsText(rawText: string): {
  keyPoints: string[];
  error: string | null;
} {
  const nonEmptyLines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (nonEmptyLines.length > MAX_INTERVIEW_KEY_POINTS) {
    return {
      keyPoints: [],
      error: `Chỉ được nhập tối đa ${MAX_INTERVIEW_KEY_POINTS} ý chính (mỗi dòng 1 ý).`,
    };
  }

  for (const line of nonEmptyLines) {
    if (line.length > MAX_INTERVIEW_KEY_POINT_LEN) {
      return {
        keyPoints: [],
        error: `Mỗi ý chính không được vượt quá ${MAX_INTERVIEW_KEY_POINT_LEN} ký tự.`,
      };
    }
  }

  return {
    keyPoints: sanitizeInterviewKeyPoints(nonEmptyLines),
    error: null,
  };
}

interface CardDraftInput {
  category: InterviewCategory;
  question: string;
  answer: string;
  keyPoints: string[];
}

interface InterviewCardModalProps {
  open: boolean;
  editingCard: InterviewCardDoc | null;
  defaultCategory: InterviewCategory;
  saving: boolean;
  onClose: () => void;
  onSubmit: (draft: CardDraftInput) => Promise<string | null>;
}

function InterviewCardModal({
  open,
  editingCard,
  defaultCategory,
  saving,
  onClose,
  onSubmit,
}: InterviewCardModalProps) {
  const modalTitleId = useId();
  const categoryId = useId();
  const questionId = useId();
  const answerId = useId();
  const keyPointsId = useId();
  const questionInputRef = useRef<HTMLTextAreaElement | null>(null);
  const mountedRef = useRef(true);

  const [category, setCategory] = useState<InterviewCategory>(defaultCategory);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [keyPointsText, setKeyPointsText] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    if (editingCard) {
      setCategory(editingCard.category);
      setQuestion(editingCard.question);
      setAnswer(editingCard.answer);
      setKeyPointsText(editingCard.keyPoints.join("\n"));
    } else {
      setCategory(defaultCategory);
      setQuestion("");
      setAnswer("");
      setKeyPointsText("");
    }
    setFormError(null);
  }, [defaultCategory, editingCard, open]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const focusTimer = window.setTimeout(() => {
      questionInputRef.current?.focus();
    }, 10);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose, open, saving]);

  if (!open) {
    return null;
  }

  const handleFormSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setFormError(null);

    const trimmedQuestion = question.trim();
    const trimmedAnswer = answer.trim();

    if (!trimmedQuestion) {
      setFormError("Vui lòng nhập nội dung câu hỏi.");
      return;
    }
    if (trimmedQuestion.length > MAX_INTERVIEW_QUESTION_LEN) {
      setFormError(
        `Câu hỏi không được vượt quá ${MAX_INTERVIEW_QUESTION_LEN} ký tự.`
      );
      return;
    }
    if (!trimmedAnswer) {
      setFormError("Vui lòng nhập nội dung câu trả lời mẫu.");
      return;
    }
    if (trimmedAnswer.length > MAX_INTERVIEW_ANSWER_LEN) {
      setFormError(
        `Câu trả lời mẫu không được vượt quá ${MAX_INTERVIEW_ANSWER_LEN} ký tự.`
      );
      return;
    }

    const parsedPoints = parseKeyPointsText(keyPointsText);
    if (parsedPoints.error) {
      setFormError(parsedPoints.error);
      return;
    }

    const saveError = await onSubmit({
      category,
      question: trimmedQuestion,
      answer: trimmedAnswer,
      keyPoints: parsedPoints.keyPoints,
    });
    if (saveError && mountedRef.current) {
      setFormError(saveError);
    }
  };

  const isEditing = editingCard !== null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div
        className="fixed inset-0 bg-black/45"
        onClick={() => {
          if (!saving) {
            onClose();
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
              {isEditing ? "Chỉnh sửa câu hỏi ôn tập" : "Thêm câu hỏi ôn tập"}
            </h2>
            <p className="text-xs text-[var(--text-subtle)]">
              {isEditing
                ? "Cập nhật nội dung câu hỏi và dàn ý trả lời riêng của bạn."
                : "Lưu câu hỏi phản biện hoặc phỏng vấn riêng để ôn tập ngắt quãng."}
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="ui-btn-ghost h-8 w-8 p-0"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </div>

        <form onSubmit={handleFormSubmit} className="space-y-3.5 p-4 sm:p-5">
          <div>
            <label
              htmlFor={categoryId}
              className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
            >
              Chủ đề *
            </label>
            <select
              id={categoryId}
              value={category}
              disabled={saving}
              onChange={(e) => setCategory(e.target.value as InterviewCategory)}
              className="ui-input h-10 px-2.5 text-sm sm:h-9"
            >
              {INTERVIEW_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {INTERVIEW_CATEGORY_LABELS_VI[cat]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor={questionId}
                className="text-xs font-medium text-[var(--text-muted)]"
              >
                Câu hỏi *
              </label>
              <span className="tabular-nums text-[11px] text-[var(--text-subtle)]">
                {question.trim().length}/{MAX_INTERVIEW_QUESTION_LEN}
              </span>
            </div>
            <textarea
              ref={questionInputRef}
              id={questionId}
              rows={2}
              value={question}
              disabled={saving}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ví dụ: Vì sao bạn chọn kiến trúc này thay vì phương án khác?"
              className="ui-input min-h-[72px] resize-y px-3 py-2 text-sm leading-relaxed"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor={answerId}
                className="text-xs font-medium text-[var(--text-muted)]"
              >
                Câu trả lời mẫu *
              </label>
              <span className="tabular-nums text-[11px] text-[var(--text-subtle)]">
                {answer.trim().length}/{MAX_INTERVIEW_ANSWER_LEN}
              </span>
            </div>
            <textarea
              id={answerId}
              rows={4}
              value={answer}
              disabled={saving}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="Nhập dàn ý hoặc câu trả lời hoàn chỉnh để tự đối chiếu khi lật thẻ..."
              className="ui-input min-h-[112px] resize-y px-3 py-2 text-sm leading-relaxed"
            />
          </div>

          <div>
            <label
              htmlFor={keyPointsId}
              className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
            >
              Ý chính cần nêu (mỗi dòng 1 ý, tối đa {MAX_INTERVIEW_KEY_POINTS} ý)
            </label>
            <textarea
              id={keyPointsId}
              rows={3}
              value={keyPointsText}
              disabled={saving}
              onChange={(e) => setKeyPointsText(e.target.value)}
              placeholder={
                "Nêu rõ bối cảnh bài toán\nGiải thích đánh đổi kỹ thuật\nMinh họa bằng số liệu hoặc tình huống thật"
              }
              className="ui-input min-h-[84px] resize-y px-3 py-2 text-xs leading-relaxed"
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
              disabled={saving}
              onClick={onClose}
              className="ui-btn-outline h-10 w-full px-3.5 text-xs sm:h-9 sm:w-auto"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving}
              className="ui-btn-primary h-10 w-full px-4 text-xs sm:h-9 sm:w-auto"
            >
              {saving ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  strokeWidth={1.7}
                />
              ) : isEditing ? (
                <Pencil className="h-3.5 w-3.5" strokeWidth={1.7} />
              ) : (
                <Plus className="h-3.5 w-3.5" strokeWidth={1.7} />
              )}
              <span>{isEditing ? "Cập nhật câu hỏi" : "Lưu câu hỏi"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * Defense and technical interview spaced-repetition flashcard studio panel.
 */
export function InterviewPrepPanel() {
  const auth = useOptionalAuth();
  const isLiveMode = Boolean(
    auth && !auth.isDemoMode && auth.user?.uid && isFirebaseConfigured()
  );
  const liveUid = isLiveMode ? (auth?.user?.uid ?? null) : null;

  const [persistedCards, setPersistedCards] = useState<InterviewCardDoc[]>([]);
  const [loading, setLoading] = useState<boolean>(isLiveMode);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);

  const [studyMode, setStudyMode] = useState<StudyMode>("flashcard");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Flashcard session state
  const [session, setSession] = useState<{
    queueIds: string[];
    cardIndex: number;
    flipped: boolean;
    sessionComplete: boolean;
  }>({
    queueIds: [],
    cardIndex: 0,
    flipped: false,
    sessionComplete: false,
  });

  // List accordion state
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  // Add / Edit modal & pending mutation state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<InterviewCardDoc | null>(null);
  const [savingCard, setSavingCard] = useState(false);
  const [deletingCardId, setDeletingCardId] = useState<string | null>(null);
  const [resettingCardId, setResettingCardId] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const persistedCardsRef = useRef<InterviewCardDoc[]>(persistedCards);
  persistedCardsRef.current = persistedCards;
  const lastQueueFilterKeyRef = useRef<string | null>(null);
  const pendingJumpCardIdRef = useRef<string | null>(null);
  const rateSeqByCardIdRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Subscribe to users/{uid}/interviewCards when signed in (no composite index needed)
  useEffect(() => {
    lastQueueFilterKeyRef.current = null;
    rateSeqByCardIdRef.current.clear();

    if (!isLiveMode || !liveUid) {
      setPersistedCards([]);
      setLoading(false);
      setLoadError(null);
      setMutationError(null);
      return;
    }

    setLoading(true);
    setLoadError(null);
    setMutationError(null);

    const db = getFirestoreDb();
    const cardsCol = collection(db, "users", liveUid, "interviewCards");

    const unsub = onSnapshot(
      cardsCol,
      (snap) => {
        if (!mountedRef.current) return;
        const parsed: InterviewCardDoc[] = [];
        for (const d of snap.docs) {
          const normalized = normalizeInterviewCardDoc(
            d.id,
            d.data() as Record<string, unknown>
          );
          if (normalized) {
            parsed.push(normalized);
          }
        }
        setPersistedCards(parsed);
        setLoading(false);
        setLoadError(null);
      },
      () => {
        if (!mountedRef.current) return;
        setLoading(false);
        setLoadError(
          "Không thể đồng bộ bộ thẻ ôn tập lúc này. Đang dùng bộ câu hỏi mặc định."
        );
      }
    );

    return () => {
      unsub();
    };
  }, [isLiveMode, liveUid]);

  const allCards = useMemo(
    () => mergeInterviewCards(STARTER_INTERVIEW_CARDS, persistedCards),
    [persistedCards]
  );

  const normalizedQuery = useMemo(
    () => normalizeSearchText(searchQuery),
    [searchQuery]
  );

  const filteredCards = useMemo(() => {
    return allCards.filter((card) => {
      if (categoryFilter !== "all" && card.category !== categoryFilter) {
        return false;
      }
      return matchesSearchQuery(card, normalizedQuery);
    });
  }, [allCards, categoryFilter, normalizedQuery]);

  const filteredCardsById = useMemo(() => {
    const map = new Map<string, InterviewCardDoc>();
    for (const card of filteredCards) {
      map.set(card.id, card);
    }
    return map;
  }, [filteredCards]);

  const filterKey = `${categoryFilter}::${normalizedQuery}`;

  // Maintain stable flashcard session queue across ratings & background snapshots
  useEffect(() => {
    if (loading) {
      return;
    }

    if (lastQueueFilterKeyRef.current !== filterKey) {
      lastQueueFilterKeyRef.current = filterKey;
      const ordered = selectInterviewQueue(filteredCards, Date.now()).map(
        (card) => card.id
      );
      const jumpId = pendingJumpCardIdRef.current;
      let nextQueue = ordered;

      if (jumpId && filteredCardsById.has(jumpId)) {
        nextQueue = [jumpId, ...ordered.filter((id) => id !== jumpId)];
        pendingJumpCardIdRef.current = null;
      }

      setSession({
        queueIds: nextQueue,
        cardIndex: 0,
        flipped: false,
        sessionComplete: false,
      });
      return;
    }

    const jumpId = pendingJumpCardIdRef.current;
    if (jumpId && filteredCardsById.has(jumpId)) {
      pendingJumpCardIdRef.current = null;
    }

    setSession((prev) => {
      const preserved = prev.queueIds.filter((id) => filteredCardsById.has(id));
      const seen = new Set(preserved);
      const added: string[] = [];
      for (const card of filteredCards) {
        if (!seen.has(card.id)) {
          added.push(card.id);
        }
      }

      let nextQueue = [...preserved, ...added];
      if (jumpId && filteredCardsById.has(jumpId)) {
        nextQueue = [jumpId, ...nextQueue.filter((id) => id !== jumpId)];
        return {
          queueIds: nextQueue,
          cardIndex: 0,
          flipped: false,
          sessionComplete: false,
        };
      }

      if (nextQueue.length === 0) {
        return {
          queueIds: [],
          cardIndex: 0,
          flipped: false,
          sessionComplete: false,
        };
      }

      const clampedIndex = Math.min(prev.cardIndex, nextQueue.length - 1);
      const prevActiveId = prev.queueIds[prev.cardIndex];
      const nextActiveId = nextQueue[clampedIndex];
      const activeChanged = prevActiveId !== nextActiveId;

      return {
        queueIds: nextQueue,
        cardIndex: clampedIndex,
        flipped: activeChanged ? false : prev.flipped,
        sessionComplete: prev.sessionComplete,
      };
    });
  }, [filterKey, filteredCards, filteredCardsById, loading]);

  const rebuildQueue = useCallback(() => {
    const ordered = selectInterviewQueue(filteredCards, Date.now()).map(
      (card) => card.id
    );
    setSession({
      queueIds: ordered,
      cardIndex: 0,
      flipped: false,
      sessionComplete: false,
    });
  }, [filteredCards]);

  const setFlipped = useCallback((nextFlipped: boolean) => {
    setSession((prev) =>
      prev.flipped === nextFlipped ? prev : { ...prev, flipped: nextFlipped }
    );
  }, []);

  const sessionQueueIds = session.queueIds;
  const cardIndex = session.cardIndex;
  const flipped = session.flipped;
  const sessionComplete = session.sessionComplete;

  const currentCard = useMemo(() => {
    if (sessionQueueIds.length === 0) {
      return null;
    }
    const safeIdx = Math.min(cardIndex, sessionQueueIds.length - 1);
    return filteredCardsById.get(sessionQueueIds[safeIdx]) ?? null;
  }, [cardIndex, filteredCardsById, sessionQueueIds]);

  const nowMs = Date.now();
  const dueCount = countDueInterviewCards(allCards, nowMs);
  const learningCount = allCards.filter((c) => c.status === "learning").length;
  const masteredCount = allCards.filter((c) => c.status === "mastered").length;

  const intervalLabels = useMemo(() => {
    if (!currentCard) {
      return { again: "10 phút", good: "1 ngày", easy: "7 ngày" };
    }
    const now = Date.now();
    return {
      again: formatIntervalLabel(
        scheduleInterviewCardReview(currentCard, "again", now).nextReviewAt - now
      ),
      good: formatIntervalLabel(
        scheduleInterviewCardReview(currentCard, "good", now).nextReviewAt - now
      ),
      easy: formatIntervalLabel(
        scheduleInterviewCardReview(currentCard, "easy", now).nextReviewAt - now
      ),
    };
  }, [currentCard]);

  const handleRateCard = useCallback(
    async (rating: InterviewSrsRating) => {
      if (!currentCard) return;
      setMutationError(null);

      const reviewNowMs = Date.now();
      const updated = scheduleInterviewCardReview(
        currentCard,
        rating,
        reviewNowMs
      );
      const payload = buildInterviewCardFirestorePayload(updated);
      const prevEntry = persistedCardsRef.current.find(
        (item) => item.id === payload.id
      );

      persistedCardsRef.current = upsertPersistedCard(
        persistedCardsRef.current,
        payload
      );
      setPersistedCards((prev) => upsertPersistedCard(prev, payload));

      const currentId = currentCard.id;
      setSession((prev) => {
        let nextQueue = prev.queueIds;
        if (
          rating === "again" &&
          prev.queueIds.length > 1 &&
          prev.queueIds.filter((id) => id === currentId).length < 2
        ) {
          nextQueue = [...prev.queueIds, currentId];
        }

        if (prev.cardIndex + 1 >= nextQueue.length) {
          return {
            ...prev,
            queueIds: nextQueue,
            flipped: false,
            sessionComplete: true,
          };
        }

        return {
          queueIds: nextQueue,
          cardIndex: prev.cardIndex + 1,
          flipped: false,
          sessionComplete: false,
        };
      });

      if (!isLiveMode || !liveUid) {
        return;
      }

      const writeSeq = (rateSeqByCardIdRef.current.get(payload.id) ?? 0) + 1;
      rateSeqByCardIdRef.current.set(payload.id, writeSeq);

      try {
        const db = getFirestoreDb();
        await setDoc(
          doc(db, "users", liveUid, "interviewCards", payload.id),
          payload
        );
      } catch {
        if (!mountedRef.current) return;
        if (rateSeqByCardIdRef.current.get(payload.id) !== writeSeq) {
          return;
        }
        setPersistedCards((prev) => {
          const next = prevEntry
            ? upsertPersistedCard(prev, prevEntry)
            : prev.filter((item) => item.id !== payload.id);
          persistedCardsRef.current = next;
          return next;
        });
        setMutationError(
          "Không thể lưu tiến độ ôn tập. Vui lòng kiểm tra kết nối và thử lại."
        );
      }
    },
    [currentCard, isLiveMode, liveUid]
  );

  const handlePrevCard = useCallback(() => {
    setSession((prev) => {
      if (prev.queueIds.length === 0) return prev;
      return {
        ...prev,
        sessionComplete: false,
        flipped: false,
        cardIndex:
          prev.cardIndex > 0 ? prev.cardIndex - 1 : prev.queueIds.length - 1,
      };
    });
  }, []);

  const handleNextCard = useCallback(() => {
    setSession((prev) => {
      if (prev.queueIds.length === 0) return prev;
      return {
        ...prev,
        sessionComplete: false,
        flipped: false,
        cardIndex:
          prev.cardIndex + 1 < prev.queueIds.length ? prev.cardIndex + 1 : 0,
      };
    });
  }, []);

  const handleJumpToCard = useCallback((cardId: string) => {
    setSession((prev) => {
      const existingIndex = prev.queueIds.indexOf(cardId);
      if (existingIndex >= 0) {
        return {
          ...prev,
          cardIndex: existingIndex,
          flipped: false,
          sessionComplete: false,
        };
      }
      return {
        queueIds: [cardId, ...prev.queueIds],
        cardIndex: 0,
        flipped: false,
        sessionComplete: false,
      };
    });
    setStudyMode("flashcard");
  }, []);

  const handleOpenCreateModal = useCallback(() => {
    setEditingCard(null);
    setModalOpen(true);
    setMutationError(null);
  }, []);

  const handleOpenEditModal = useCallback((card: InterviewCardDoc) => {
    setEditingCard(card);
    setModalOpen(true);
    setMutationError(null);
  }, []);

  const handleCloseModal = useCallback(() => {
    if (savingCard) return;
    setModalOpen(false);
    setEditingCard(null);
  }, [savingCard]);

  const handleSaveCard = useCallback(
    async (draft: CardDraftInput): Promise<string | null> => {
      const saveNowMs = Date.now();
      const isEditing = editingCard !== null;
      const candidateCard: InterviewCardDoc = isEditing
        ? {
            ...editingCard,
            category: draft.category,
            question: draft.question,
            answer: draft.answer,
            keyPoints: draft.keyPoints,
            isCustom: editingCard.isCustom,
            createdAt:
              editingCard.createdAt > 0 ? editingCard.createdAt : saveNowMs,
            updatedAt: saveNowMs,
          }
        : {
            id: makeCustomInterviewCardId(),
            category: draft.category,
            question: draft.question,
            answer: draft.answer,
            keyPoints: draft.keyPoints,
            isCustom: true,
            status: "new",
            correctCount: 0,
            wrongCount: 0,
            nextReviewAt: 0,
            lastReviewedAt: 0,
            createdAt: saveNowMs,
            updatedAt: saveNowMs,
          };

      const payload = buildInterviewCardFirestorePayload(candidateCard);

      if (!isLiveMode || !liveUid) {
        if (!isEditing) {
          pendingJumpCardIdRef.current = payload.id;
          if (categoryFilter !== "all" && categoryFilter !== payload.category) {
            setCategoryFilter("all");
          }
          if (normalizedQuery && !matchesSearchQuery(payload, normalizedQuery)) {
            setSearchQuery("");
          }
        }
        setPersistedCards((prev) => upsertPersistedCard(prev, payload));
        setModalOpen(false);
        setEditingCard(null);
        return null;
      }

      setSavingCard(true);
      try {
        const db = getFirestoreDb();
        await setDoc(
          doc(db, "users", liveUid, "interviewCards", payload.id),
          payload
        );
        if (!mountedRef.current) return null;

        if (!isEditing) {
          pendingJumpCardIdRef.current = payload.id;
          if (categoryFilter !== "all" && categoryFilter !== payload.category) {
            setCategoryFilter("all");
          }
          if (normalizedQuery && !matchesSearchQuery(payload, normalizedQuery)) {
            setSearchQuery("");
          }
        }
        setPersistedCards((prev) => upsertPersistedCard(prev, payload));
        setModalOpen(false);
        setEditingCard(null);
        return null;
      } catch {
        return "Không thể lưu câu hỏi lúc này. Vui lòng kiểm tra kết nối và thử lại.";
      } finally {
        if (mountedRef.current) {
          setSavingCard(false);
        }
      }
    },
    [categoryFilter, editingCard, isLiveMode, liveUid, normalizedQuery]
  );

  const handleDeleteCard = useCallback(
    async (card: InterviewCardDoc) => {
      if (!card.isCustom) return;
      setMutationError(null);

      if (!isLiveMode || !liveUid) {
        setPersistedCards((prev) => prev.filter((item) => item.id !== card.id));
        setExpandedIds((prev) => {
          if (!prev.has(card.id)) return prev;
          const next = new Set(prev);
          next.delete(card.id);
          return next;
        });
        setFlipped(false);
        return;
      }

      setDeletingCardId(card.id);
      try {
        const db = getFirestoreDb();
        await deleteDoc(doc(db, "users", liveUid, "interviewCards", card.id));
        if (!mountedRef.current) return;
        setPersistedCards((prev) => prev.filter((item) => item.id !== card.id));
        setExpandedIds((prev) => {
          if (!prev.has(card.id)) return prev;
          const next = new Set(prev);
          next.delete(card.id);
          return next;
        });
        setFlipped(false);
      } catch {
        if (!mountedRef.current) return;
        setMutationError("Không thể xóa câu hỏi này. Vui lòng thử lại.");
      } finally {
        if (mountedRef.current) {
          setDeletingCardId((prev) => (prev === card.id ? null : prev));
        }
      }
    },
    [isLiveMode, liveUid, setFlipped]
  );

  const handleResetStarterCard = useCallback(
    async (card: InterviewCardDoc) => {
      if (card.isCustom) return;
      setMutationError(null);

      const resetNowMs = Date.now();
      const preservedCreatedAt = card.createdAt > 0 ? card.createdAt : resetNowMs;
      const resetCard: InterviewCardDoc = {
        ...card,
        status: "new",
        correctCount: 0,
        wrongCount: 0,
        nextReviewAt: 0,
        lastReviewedAt: 0,
        createdAt: preservedCreatedAt,
        updatedAt: resetNowMs,
      };
      const payload = buildInterviewCardFirestorePayload(resetCard);

      if (!isLiveMode || !liveUid) {
        setPersistedCards((prev) => upsertPersistedCard(prev, payload));
        return;
      }

      setResettingCardId(card.id);
      try {
        const db = getFirestoreDb();
        await setDoc(
          doc(db, "users", liveUid, "interviewCards", payload.id),
          payload
        );
        if (!mountedRef.current) return;
        setPersistedCards((prev) => upsertPersistedCard(prev, payload));
      } catch {
        if (!mountedRef.current) return;
        setMutationError(
          "Không thể đặt lại tiến độ thẻ lúc này. Vui lòng thử lại."
        );
      } finally {
        if (mountedRef.current) {
          setResettingCardId((prev) => (prev === card.id ? null : prev));
        }
      }
    },
    [isLiveMode, liveUid]
  );

  const toggleExpanded = useCallback((cardId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(cardId)) {
        next.delete(cardId);
      } else {
        next.add(cardId);
      }
      return next;
    });
  }, []);

  const clearFilters = useCallback(() => {
    setCategoryFilter("all");
    setSearchQuery("");
  }, []);

  const activeErrors = [loadError, mutationError].filter(
    (msg): msg is string => Boolean(msg)
  );

  const defaultModalCategory: InterviewCategory =
    categoryFilter === "all" ? "defense" : categoryFilter;

  return (
    <div data-testid="interview-prep-panel" className="space-y-4">
      {/* Header & Overview Card */}
      <div className="ui-card bento-tile p-3.5 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]">
              <MessageSquareText className="h-5 w-5" strokeWidth={1.7} />
            </div>
            <div className="min-w-0">
              <h2 className="font-editorial text-lg font-semibold tracking-tight text-[var(--text)]">
                Ôn Phản biện &amp; Phỏng vấn
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Luyện trả lời câu hỏi bảo vệ đồ án và phỏng vấn kỹ thuật theo lịch ôn ngắt quãng.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleOpenCreateModal}
              className="ui-btn-primary h-10 px-3.5 text-xs sm:h-9"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Thêm câu hỏi</span>
            </button>

            <div
              role="tablist"
              aria-label="Chế độ xem câu hỏi"
              className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-1 sm:inline-grid"
            >
              <button
                type="button"
                role="tab"
                aria-selected={studyMode === "flashcard"}
                onClick={() => {
                  setStudyMode("flashcard");
                  setFlipped(false);
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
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
                aria-selected={studyMode === "list"}
                onClick={() => setStudyMode("list")}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  studyMode === "list"
                    ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-xs"
                    : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                <List className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Danh sách</span>
              </button>
            </div>
          </div>
        </div>

        {/* 4 Summary KPI Badges */}
        <div
          aria-label="Tổng quan ôn tập"
          className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4"
        >
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">
              Cần ôn
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[var(--text)]">
              {dueCount}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">
              Đang học
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[var(--text)]">
              {learningCount}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">
              Đã vững
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[var(--text)]">
              {masteredCount}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-2">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">
              Tổng số câu
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[var(--text)]">
              {allCards.length}
            </div>
          </div>
        </div>

        {/* Category Filter Pills & Search */}
        <div className="mt-4 flex flex-col gap-2.5 border-t border-[var(--border)] pt-4 lg:flex-row lg:items-center lg:justify-between">
          <div
            role="group"
            aria-label="Lọc theo chủ đề"
            className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar sm:flex-wrap sm:pb-0"
          >
            <button
              type="button"
              aria-pressed={categoryFilter === "all"}
              onClick={() => setCategoryFilter("all")}
              className={`shrink-0 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors sm:py-1 ${
                categoryFilter === "all"
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
              }`}
            >
              Tất cả
            </button>
            {INTERVIEW_CATEGORIES.map((category) => {
              const selected = categoryFilter === category;
              return (
                <button
                  key={category}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setCategoryFilter(category)}
                  className={`shrink-0 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors sm:py-1 ${
                    selected
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
                  }`}
                >
                  {INTERVIEW_CATEGORY_LABELS_VI[category]}
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-72">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-subtle)]"
              strokeWidth={1.7}
            />
            <input
              type="search"
              aria-label="Tìm kiếm câu hỏi"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm câu hỏi hoặc từ khóa..."
              className="ui-input h-9 pl-8 pr-8 text-xs sm:h-8"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                aria-label="Xóa tìm kiếm"
                onClick={() => setSearchQuery("")}
                className="ui-btn-ghost absolute right-1 top-1/2 h-6 w-6 -translate-y-1/2 p-0"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.7} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Errors */}
      {activeErrors.length > 0 && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs"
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

      {/* Main Content */}
      {loading ? (
        <div className="ui-card flex items-center justify-center gap-2 px-4 py-12 text-xs text-[var(--text-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
          <span>Đang đồng bộ bộ thẻ ôn tập...</span>
        </div>
      ) : filteredCards.length === 0 ? (
        <div className="ui-card rounded-lg border-dashed px-5 py-10 text-center">
          <p className="text-sm font-medium text-[var(--text)]">
            Không tìm thấy câu hỏi phù hợp
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Thử đổi chủ đề, xóa từ khóa tìm kiếm hoặc thêm câu hỏi riêng của bạn.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {(categoryFilter !== "all" || searchQuery.trim().length > 0) && (
              <button
                type="button"
                onClick={clearFilters}
                className="ui-btn-outline h-9 px-3.5 text-xs sm:h-8"
              >
                Xóa bộ lọc
              </button>
            )}
            <button
              type="button"
              onClick={handleOpenCreateModal}
              className="ui-btn-primary h-9 px-3.5 text-xs sm:h-8"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Thêm câu hỏi</span>
            </button>
          </div>
        </div>
      ) : studyMode === "flashcard" ? (
        <div className="space-y-3.5">
          {/* Queue Counter & Reprioritize Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-xs">
            <span className="tabular-nums font-medium text-[var(--text-muted)]">
              Thẻ {Math.min(cardIndex + 1, sessionQueueIds.length)} /{" "}
              {sessionQueueIds.length}
            </span>

            <button
              type="button"
              onClick={rebuildQueue}
              className="ui-btn-ghost h-8 px-2.5 text-xs"
              title="Sắp xếp lại theo mức độ ưu tiên ôn tập"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Ưu tiên ôn</span>
            </button>
          </div>

          {sessionComplete || !currentCard ? (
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
              <h3 className="mt-3 text-base font-semibold text-[var(--text)]">
                Đã hoàn thành lượt ôn hiện tại
              </h3>
              <p className="mt-1 max-w-md text-xs text-[var(--text-muted)]">
                Lịch ôn lại đã được cập nhật cho từng câu hỏi bạn vừa tự đánh giá.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={rebuildQueue}
                  className="ui-btn-primary h-9 px-4 text-xs sm:h-8"
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Ôn lượt mới</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStudyMode("list")}
                  className="ui-btn-outline h-9 px-4 text-xs sm:h-8"
                >
                  <List className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Xem danh sách</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {!flipped ? (
                /* Front Face */
                <button
                  type="button"
                  aria-pressed={false}
                  aria-label={`Lật thẻ câu hỏi: ${currentCard.question}`}
                  onClick={() => setFlipped(true)}
                  className="bento-tile-interactive bento-butter flex min-h-[230px] w-full cursor-pointer flex-col justify-between p-4 text-left sm:min-h-[260px] sm:p-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md border border-[var(--w-butter-line)] bg-[var(--surface)]/85 px-2 py-0.5 text-[11px] font-medium text-[var(--text)]">
                        {INTERVIEW_CATEGORY_LABELS_VI[currentCard.category]}
                      </span>
                      <span
                        className="rounded-md border border-[var(--w-butter-line)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]"
                        style={getStatusBadgeStyle(currentCard, nowMs)}
                      >
                        {getStatusLabel(currentCard.status)}
                      </span>
                      {currentCard.isCustom && (
                        <span
                          className="rounded-md border border-[var(--w-butter-line)] px-2 py-0.5 text-[11px] font-semibold"
                          style={{
                            backgroundColor: "var(--w-butter-btn)",
                            color: "var(--w-butter-btn-fg)",
                          }}
                        >
                          Tự tạo
                        </span>
                      )}
                    </div>

                    <span className="tabular-nums text-[11px] bento-muted">
                      {formatNextReviewBadge(currentCard, nowMs)}
                    </span>
                  </div>

                  <div className="my-5 sm:my-7">
                    <p className="font-editorial text-lg font-semibold leading-relaxed tracking-tight text-[var(--w-butter-ink)] sm:text-xl">
                      {currentCard.question}
                    </p>
                  </div>

                  <div className="flex items-center justify-between text-[11px] bento-muted">
                    <span>Nhấn vào thẻ để xem dàn ý trả lời</span>
                    {currentCard.keyPoints.length > 0 && (
                      <span className="tabular-nums">
                        {currentCard.keyPoints.length} ý chính
                      </span>
                    )}
                  </div>
                </button>
              ) : (
                /* Back Face */
                <div className="bento-tile bento-cream relative flex min-h-[230px] flex-col justify-between p-4 sm:min-h-[260px] sm:p-6">
                  <button
                    type="button"
                    aria-pressed={true}
                    aria-label="Úp lại thẻ câu hỏi"
                    onClick={() => setFlipped(false)}
                    className="absolute inset-0 z-0 cursor-pointer rounded-[22px] bg-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                  />

                  <div className="pointer-events-none relative z-10 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md border border-[var(--w-cream-line)] bg-[var(--surface)]/85 px-2 py-0.5 text-[11px] font-medium text-[var(--text)]">
                          {INTERVIEW_CATEGORY_LABELS_VI[currentCard.category]}
                        </span>
                        <span
                          className="rounded-md border border-[var(--w-cream-line)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]"
                          style={getStatusBadgeStyle(currentCard, nowMs)}
                        >
                          {getStatusLabel(currentCard.status)}
                        </span>
                        {currentCard.isCustom && (
                          <span className="rounded-md border border-[var(--w-cream-line)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text)]">
                            Tự tạo
                          </span>
                        )}
                      </div>

                      <span className="tabular-nums text-[11px] bento-muted">
                        {formatNextReviewBadge(currentCard, nowMs)}
                      </span>
                    </div>

                    <p className="font-editorial border-b border-[var(--w-cream-line)] pb-3 text-sm font-semibold leading-relaxed text-[var(--w-cream-ink)]">
                      {currentCard.question}
                    </p>

                    <div className="space-y-3">
                      <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--w-cream-ink)]">
                        {currentCard.answer}
                      </p>

                      {currentCard.keyPoints.length > 0 && (
                        <div className="rounded-2xl border border-[var(--w-cream-line)] bg-[var(--surface)]/85 px-3.5 py-3 text-[var(--text)]">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                            Ý chính cần nêu
                          </div>
                          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs leading-relaxed text-[var(--text)]">
                            {currentCard.keyPoints.map((point, idx) => (
                              <li key={idx}>{point}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="pointer-events-none relative z-10 mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--w-cream-line)] pt-3 text-[11px] bento-muted">
                    <span>Nhấn vào thẻ để quay lại câu hỏi</span>

                    <div className="pointer-events-auto flex items-center gap-1.5">
                      {currentCard.isCustom ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(currentCard)}
                            className="ui-btn-outline h-8 border-[var(--w-cream-line)] px-2.5 text-xs"
                          >
                            <Pencil className="h-3.5 w-3.5" strokeWidth={1.7} />
                            <span>Chỉnh sửa</span>
                          </button>
                          <button
                            type="button"
                            disabled={deletingCardId === currentCard.id}
                            onClick={() => {
                              void handleDeleteCard(currentCard);
                            }}
                            aria-label={`Xóa câu hỏi: ${currentCard.question}`}
                            className="ui-btn-ghost h-8 px-2.5 text-xs text-[var(--w-cream-muted)] hover:text-[var(--status-err)]"
                          >
                            {deletingCardId === currentCard.id ? (
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin"
                                strokeWidth={1.7}
                              />
                            ) : (
                              <Trash2
                                className="h-3.5 w-3.5"
                                strokeWidth={1.7}
                              />
                            )}
                            <span>Xóa</span>
                          </button>
                        </>
                      ) : (
                        currentCard.status !== "new" && (
                          <button
                            type="button"
                            disabled={resettingCardId === currentCard.id}
                            onClick={() => {
                              void handleResetStarterCard(currentCard);
                            }}
                            className="ui-btn-ghost h-8 px-2.5 text-xs text-[var(--w-cream-muted)] hover:text-[var(--w-cream-ink)]"
                          >
                            <RotateCcw
                              className="h-3.5 w-3.5"
                              strokeWidth={1.7}
                            />
                            <span>Đặt lại tiến độ</span>
                          </button>
                        )
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Prev / Next + 3 SRS Controls */}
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
                    className="ui-btn-outline min-h-12 flex-col gap-0.5 px-2 py-1.5 text-xs sm:h-11 sm:min-h-0"
                  >
                    <span className="font-medium">Chưa thuộc</span>
                    <span className="tabular-nums text-[10px] text-[var(--text-subtle)]">
                      {intervalLabels.again}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void handleRateCard("good");
                    }}
                    className="ui-btn-outline min-h-12 flex-col gap-0.5 px-2 py-1.5 text-xs sm:h-11 sm:min-h-0"
                  >
                    <span className="font-medium">Nhớ sơ</span>
                    <span className="tabular-nums text-[10px] text-[var(--text-subtle)]">
                      {intervalLabels.good}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void handleRateCard("easy");
                    }}
                    className="ui-btn-primary min-h-12 flex-col gap-0.5 px-2 py-1.5 text-xs sm:h-11 sm:min-h-0"
                  >
                    <span className="font-medium">Trả lời tự tin</span>
                    <span className="tabular-nums text-[10px] opacity-80">
                      {intervalLabels.easy}
                    </span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        /* List Browse Mode */
        <div className="space-y-3">
          <div className="flex items-center justify-between px-0.5 text-xs">
            <span className="font-medium text-[var(--text-muted)]">
              Danh sách câu hỏi
            </span>
            <span className="tabular-nums text-[var(--text-subtle)]">
              {filteredCards.length} câu
            </span>
          </div>

          <div className="space-y-2.5">
            {filteredCards.map((card) => {
              const isExpanded = expandedIds.has(card.id);
              return (
                <article
                  key={card.id}
                  className="ui-card space-y-3 p-3.5 sm:p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                        {INTERVIEW_CATEGORY_LABELS_VI[card.category]}
                      </span>
                      <span
                        className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]"
                        style={getStatusBadgeStyle(card, nowMs)}
                      >
                        {getStatusLabel(card.status)}
                      </span>
                      {card.isCustom && (
                        <span className="rounded-md border border-[var(--border-strong)] bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--text)]">
                          Tự tạo
                        </span>
                      )}
                    </div>

                    <span className="tabular-nums text-[11px] text-[var(--text-subtle)]">
                      {formatNextReviewBadge(card, nowMs)}
                    </span>
                  </div>

                  <p className="text-sm font-medium leading-relaxed text-[var(--text)]">
                    {card.question}
                  </p>

                  {isExpanded && (
                    <div className="space-y-3 border-t border-[var(--border)] pt-3">
                      <p className="whitespace-pre-line text-xs leading-relaxed text-[var(--text)] sm:text-sm">
                        {card.answer}
                      </p>

                      {card.keyPoints.length > 0 && (
                        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3.5 py-2.5">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                            Ý chính cần nêu
                          </div>
                          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs leading-relaxed text-[var(--text)]">
                            {card.keyPoints.map((point, idx) => (
                              <li key={idx}>{point}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => toggleExpanded(card.id)}
                      className="ui-btn-outline h-8 px-2.5 text-xs"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp
                            className="h-3.5 w-3.5"
                            strokeWidth={1.7}
                          />
                          <span>Thu gọn</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown
                            className="h-3.5 w-3.5"
                            strokeWidth={1.7}
                          />
                          <span>Xem dàn ý</span>
                        </>
                      )}
                    </button>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleJumpToCard(card.id)}
                        className="ui-btn-outline h-8 px-2.5 text-xs"
                      >
                        <Layers className="h-3.5 w-3.5" strokeWidth={1.7} />
                        <span>Ôn thẻ này</span>
                      </button>

                      {card.isCustom ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(card)}
                            className="ui-btn-outline h-8 px-2.5 text-xs"
                          >
                            <Pencil className="h-3.5 w-3.5" strokeWidth={1.7} />
                            <span>Chỉnh sửa</span>
                          </button>
                          <button
                            type="button"
                            disabled={deletingCardId === card.id}
                            onClick={() => {
                              void handleDeleteCard(card);
                            }}
                            aria-label={`Xóa câu hỏi: ${card.question}`}
                            className="ui-btn-ghost h-8 px-2.5 text-xs text-[var(--text-muted)] hover:text-[var(--status-err)]"
                          >
                            {deletingCardId === card.id ? (
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin"
                                strokeWidth={1.7}
                              />
                            ) : (
                              <Trash2
                                className="h-3.5 w-3.5"
                                strokeWidth={1.7}
                              />
                            )}
                            <span>Xóa</span>
                          </button>
                        </>
                      ) : (
                        card.status !== "new" && (
                          <button
                            type="button"
                            disabled={resettingCardId === card.id}
                            onClick={() => {
                              void handleResetStarterCard(card);
                            }}
                            className="ui-btn-ghost h-8 px-2.5 text-xs"
                          >
                            <RotateCcw
                              className="h-3.5 w-3.5"
                              strokeWidth={1.7}
                            />
                            <span>Đặt lại tiến độ</span>
                          </button>
                        )
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      <InterviewCardModal
        open={modalOpen}
        editingCard={editingCard}
        defaultCategory={defaultModalCategory}
        saving={savingCard}
        onClose={handleCloseModal}
        onSubmit={handleSaveCard}
      />
    </div>
  );
}
