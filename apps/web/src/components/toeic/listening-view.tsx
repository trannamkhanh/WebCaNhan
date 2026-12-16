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
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileAudio,
  FileText,
  Headphones,
  History,
  Loader2,
  Pause,
  PenLine,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  RotateCw,
  Save,
  Trash2,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
} from "firebase/firestore";
import { useAuth } from "@/components/auth/auth-provider";
import { LocalToeicLabPanel } from "@/components/toeic/local-toeic-lab-panel";
import { TOEIC_LISTENING_DRILLS } from "@/data/toeic-listening";
import {
  PART1_STRATEGY_CARDS,
  PART2_WH_GUIDE,
} from "@/data/toeic-listening-drills";
import { getFirestoreDb, isFirebaseConfigured } from "@/lib/firebase/client";
import {
  computeAbLoopTime,
  formatAudioTime,
  validateLoopRange,
} from "@/lib/toeic/ab-loop";
import {
  MAX_DICTATION_TOKENS,
  gradeDictation,
  type DictationGradeResult,
} from "@/lib/toeic/dictation";
import {
  buildMistakeFromListeningQuestion,
  buildMistakeId,
  resolveMistakeLookup,
  upsertMistakesToFirestore,
} from "@/lib/toeic/mistakes";
import type {
  ListeningDrill,
  ListeningQuestion,
  ListeningSessionDoc,
  ToeicMistakeDoc,
} from "@/types/domain";

export interface ListeningViewProps {
  onRecordDemoMistakes?: (mistakes: ToeicMistakeDoc[]) => void;
}

type ListeningMode = "drill" | "mp3_lab";
type PartFilter = "all" | 1 | 2 | 3 | 4;

const DRILL_SPEED_OPTIONS = [0.8, 1.0, 1.2] as const;
const LAB_SPEED_OPTIONS = [0.5, 0.75, 1.0, 1.25, 1.5] as const;
const OPTION_LETTERS = ["A", "B", "C", "D"] as const;
const MAX_NOTES_LENGTH = 20_000;
const MAX_TITLE_LENGTH = 200;

function makeSessionId(prefix: "drill" | "mp3"): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now()}_${rand}`;
}

function getTierBadgeLabel(tier: ListeningDrill["tier"]): string {
  return tier === 900 ? "900+" : String(tier);
}

function stripAudioExtension(filename: string): string {
  const cleaned = filename.replace(/\.(mp3|wav|m4a|ogg|aac|flac)$/i, "").trim();
  return cleaned.slice(0, MAX_TITLE_LENGTH);
}

function isSupportedAudioFile(file: File): boolean {
  if (file.type && file.type.toLowerCase().startsWith("audio/")) {
    return true;
  }
  return /\.(mp3|wav|m4a|aac|ogg)$/i.test(file.name);
}

function formatDateTimeVi(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return "";
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(epochMs));
  } catch {
    return "";
  }
}

function normalizeSessionSnapshot(
  docId: string,
  raw: Record<string, unknown>
): ListeningSessionDoc | null {
  const mode =
    raw.mode === "drill" || raw.mode === "mp3_lab" ? raw.mode : null;
  if (!mode) return null;

  const title =
    typeof raw.title === "string" && raw.title.trim()
      ? raw.title.trim().slice(0, MAX_TITLE_LENGTH)
      : "Phiên luyện nghe";

  const drillId =
    typeof raw.drillId === "string" && raw.drillId.trim()
      ? raw.drillId.trim().slice(0, 128)
      : null;

  const score =
    typeof raw.score === "number" && Number.isFinite(raw.score)
      ? Math.max(0, Math.min(200, Math.floor(raw.score)))
      : null;
  const total =
    typeof raw.total === "number" && Number.isFinite(raw.total) && raw.total > 0
      ? Math.min(200, Math.floor(raw.total))
      : null;

  const safeScore =
    score !== null && total !== null ? Math.min(score, total) : score;

  const notes =
    typeof raw.notes === "string" ? raw.notes.slice(0, MAX_NOTES_LENGTH) : "";

  const createdAt =
    typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt)
      ? Math.max(0, raw.createdAt)
      : 0;

  return {
    id: docId,
    mode,
    title,
    drillId,
    score: safeScore,
    total,
    notes,
    createdAt,
  };
}

function joinDrillTranscriptSpeech(drill: ListeningDrill): string {
  return drill.transcript
    .map((line) => line.text.trim())
    .filter(Boolean)
    .join(" ");
}

function formatLabDictationNoteSummary(result: DictationGradeResult): string {
  const base = `Kết quả chép chính tả: ${result.accuracyPercent}% (${result.correctCount}/${result.totalExpected} từ`;
  if (result.missedWords.length === 0) {
    return `${base})`;
  }
  const preview = result.missedWords.slice(0, 10).join(", ");
  const overflow = result.missedWords.length > 10 ? ", ..." : "";
  return `${base}, thiếu: ${preview}${overflow})`;
}

function appendSummaryToNotes(currentNotes: string, summary: string): string {
  const trimmedSummary = summary.trim();
  if (!trimmedSummary) {
    return currentNotes.slice(0, MAX_NOTES_LENGTH);
  }
  if (!currentNotes.trim()) {
    return trimmedSummary.slice(0, MAX_NOTES_LENGTH);
  }
  const separator = currentNotes.endsWith("\n") ? "\n" : "\n\n";
  return `${currentNotes}${separator}${trimmedSummary}`.slice(
    0,
    MAX_NOTES_LENGTH
  );
}

function DictationResultPanel({
  result,
  action,
}: {
  result: DictationGradeResult;
  action?: React.ReactNode;
}) {
  const visibleMissedWords = result.missedWords.slice(0, 24);
  const hiddenMissedCount = Math.max(
    0,
    result.missedWords.length - visibleMissedWords.length
  );

  return (
    <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/35 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="tabular-nums rounded-md border px-2.5 py-1 text-xs font-semibold"
            style={
              result.accuracyPercent >= 80
                ? {
                    color: "var(--status-ok)",
                    backgroundColor: "var(--status-ok-bg)",
                    borderColor: "var(--status-ok-border)",
                  }
                : result.accuracyPercent >= 50
                  ? {
                      color: "var(--status-warn)",
                      backgroundColor: "var(--status-warn-bg)",
                      borderColor: "var(--status-warn-border)",
                    }
                  : {
                      color: "var(--status-err)",
                      backgroundColor: "var(--status-err-bg)",
                      borderColor: "var(--status-err-border)",
                    }
            }
          >
            Đúng {result.correctCount}/{result.totalExpected} từ ·{" "}
            {result.accuracyPercent}%
          </span>

          <span className="tabular-nums text-[11px] text-[var(--text-muted)]">
            Sai: {result.wrongCount} · Thiếu: {result.missingCount} · Dư:{" "}
            {result.extraCount}
          </span>
        </div>

        {action}
      </div>

      {result.truncated && (
        <p className="text-[11px] text-[var(--status-warn)]">
          Đã giới hạn chấm {MAX_DICTATION_TOKENS} từ đầu tiên để giữ tốc độ ổn định.
        </p>
      )}

      {result.tokens.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)]">
          Chưa có từ tiếng Anh nào để đối chiếu.
        </p>
      ) : (
        <div className="flex flex-wrap gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
          {result.tokens.map((token, idx) => {
            if (token.status === "correct") {
              return (
                <span
                  key={idx}
                  data-status="correct"
                  className="inline-flex items-center rounded border px-1.5 py-0.5 text-xs font-medium"
                  style={{
                    color: "var(--status-ok)",
                    backgroundColor: "var(--status-ok-bg)",
                    borderColor: "var(--status-ok-border)",
                  }}
                >
                  {token.expected}
                </span>
              );
            }

            if (token.status === "wrong") {
              return (
                <span
                  key={idx}
                  data-status="wrong"
                  className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs"
                  style={{
                    color: "var(--status-err)",
                    backgroundColor: "var(--status-err-bg)",
                    borderColor: "var(--status-err-border)",
                  }}
                >
                  <span className="line-through opacity-80">{token.actual}</span>
                  <span aria-hidden="true">→</span>
                  <span className="font-semibold">{token.expected}</span>
                </span>
              );
            }

            if (token.status === "missing") {
              return (
                <span
                  key={idx}
                  data-status="missing"
                  className="inline-flex items-center rounded border px-1.5 py-0.5 text-xs font-medium underline decoration-dotted underline-offset-2"
                  style={{
                    color: "var(--status-warn)",
                    backgroundColor: "var(--status-warn-bg)",
                    borderColor: "var(--status-warn-border)",
                  }}
                >
                  {token.expected}
                </span>
              );
            }

            return (
              <span
                key={idx}
                data-status="extra"
                className="inline-flex items-center rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-xs text-[var(--text-subtle)] line-through"
              >
                {token.actual}
              </span>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-subtle)]">
        <span className="inline-flex items-center gap-1">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: "var(--status-ok)" }}
          />
          Đúng
        </span>
        <span className="inline-flex items-center gap-1">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: "var(--status-err)" }}
          />
          Sai (gõ → chuẩn)
        </span>
        <span className="inline-flex items-center gap-1">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: "var(--status-warn)" }}
          />
          Thiếu
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-[var(--text-subtle)]" />
          Dư
        </span>
      </div>

      {visibleMissedWords.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-[var(--text-muted)]">
            Từ cần nghe lại:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {visibleMissedWords.map((word, index) => (
              <span
                key={`${word}-${index}`}
                className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text)]"
              >
                {word}
              </span>
            ))}
            {hiddenMissedCount > 0 && (
              <span className="rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] text-[var(--text-subtle)]">
                +{hiddenMissedCount} từ khác
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function ListeningView({
  onRecordDemoMistakes,
}: ListeningViewProps = {}) {
  const { user, isDemoMode } = useAuth();
  const drillListId = useId();
  const mountedRef = useRef(true);
  const demoMistakesRef = useRef<Map<string, ToeicMistakeDoc>>(new Map());

  const [activeMode, setActiveMode] = useState<ListeningMode>("drill");
  const [sessions, setSessions] = useState<ListeningSessionDoc[]>([]);
  const [loadingSessions, setLoadingSessions] = useState<boolean>(!isDemoMode);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(
    null
  );

  // Mode A: Built-in TOEIC drill state
  const [partFilter, setPartFilter] = useState<PartFilter>("all");
  const [mobileDrillPickerOpen, setMobileDrillPickerOpen] = useState(false);
  const [selectedDrillId, setSelectedDrillId] = useState<string>(
    TOEIC_LISTENING_DRILLS[0]?.id ?? "drill-1"
  );
  const drillAudioRef = useRef<HTMLAudioElement | null>(null);
  const [drillPlaying, setDrillPlaying] = useState(false);
  const [drillCurrentTime, setDrillCurrentTime] = useState(0);
  const [drillDuration, setDrillDuration] = useState(0);
  const [drillRate, setDrillRate] = useState<number>(1.0);
  const [drillAudioError, setDrillAudioError] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);

  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>(
    {}
  );
  const selectedAnswersRef = useRef<Record<string, number>>({});
  const [savedAttemptKey, setSavedAttemptKey] = useState<string | null>(null);
  const [attemptCounter, setAttemptCounter] = useState(1);
  const attemptCounterRef = useRef(1);
  const activeAttemptKeyRef = useRef<string>(
    `${TOEIC_LISTENING_DRILLS[0]?.id ?? "drill-1"}:1`
  );
  const persistOpIdRef = useRef(0);
  const [savingDrillScore, setSavingDrillScore] = useState(false);
  const [drillSaveNotice, setDrillSaveNotice] = useState<string | null>(null);
  const [drillSaveFailed, setDrillSaveFailed] = useState(false);

  const [showModeADictation, setShowModeADictation] = useState(false);
  const [modeADictationInput, setModeADictationInput] = useState("");
  const [modeADictationResult, setModeADictationResult] =
    useState<DictationGradeResult | null>(null);

  // Mode B: Local MP3 Lab state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const labAudioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [labFileName, setLabFileName] = useState<string | null>(null);
  const [labObjectUrl, setLabObjectUrl] = useState<string | null>(null);
  const [labFileError, setLabFileError] = useState<string | null>(null);
  const [labPlaying, setLabPlaying] = useState(false);
  const [labCurrentTime, setLabCurrentTime] = useState(0);
  const [labDuration, setLabDuration] = useState(0);
  const [labRate, setLabRate] = useState<number>(1.0);

  const [loopStartSec, setLoopStartSec] = useState<number | null>(null);
  const [loopEndSec, setLoopEndSec] = useState<number | null>(null);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [loopError, setLoopError] = useState<string | null>(null);

  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingCreatedAt, setEditingCreatedAt] = useState<number | null>(null);
  const [noteTitle, setNoteTitle] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [noteFormError, setNoteFormError] = useState<string | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const [noteSavedNotice, setNoteSavedNotice] = useState<string | null>(null);

  const [showLabDictation, setShowLabDictation] = useState(false);
  const [labReferenceText, setLabReferenceText] = useState("");
  const [labDictationResult, setLabDictationResult] =
    useState<DictationGradeResult | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (
        typeof window !== "undefined" &&
        "speechSynthesis" in window &&
        typeof window.speechSynthesis?.cancel === "function"
      ) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore speech cleanup errors.
        }
      }
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, []);

  // Subscribe to user's listeningSessions collection
  useEffect(() => {
    demoMistakesRef.current.clear();

    if (isDemoMode || !user?.uid || !isFirebaseConfigured()) {
      setLoadingSessions(false);
      setSessionsError(null);
      return;
    }

    setLoadingSessions(true);
    setSessionsError(null);
    const db = getFirestoreDb();
    const sessionsRef = collection(db, "users", user.uid, "listeningSessions");
    const sessionsQuery = query(sessionsRef, orderBy("createdAt", "desc"));

    const unsub = onSnapshot(
      sessionsQuery,
      (snap) => {
        if (!mountedRef.current) return;
        const parsed: ListeningSessionDoc[] = [];
        for (const docSnap of snap.docs) {
          const normalized = normalizeSessionSnapshot(
            docSnap.id,
            docSnap.data() as Record<string, unknown>
          );
          if (normalized) {
            parsed.push(normalized);
          }
        }
        setSessions(parsed);
        setLoadingSessions(false);
      },
      () => {
        if (!mountedRef.current) return;
        setSessionsError(
          "Không thể tải lịch sử luyện nghe lúc này. Vui lòng thử lại."
        );
        setLoadingSessions(false);
      }
    );

    return () => unsub();
  }, [isDemoMode, user?.uid]);

  const filteredDrills = useMemo(() => {
    if (partFilter === "all") return TOEIC_LISTENING_DRILLS;
    return TOEIC_LISTENING_DRILLS.filter((d) => d.part === partFilter);
  }, [partFilter]);

  const selectedDrill = useMemo(
    () =>
      TOEIC_LISTENING_DRILLS.find((d) => d.id === selectedDrillId) ??
      TOEIC_LISTENING_DRILLS[0],
    [selectedDrillId]
  );

  const drillSessions = useMemo(
    () => sessions.filter((s) => s.mode === "drill"),
    [sessions]
  );

  const labSessions = useMemo(
    () => sessions.filter((s) => s.mode === "mp3_lab"),
    [sessions]
  );

  const bestScoreByDrill = useMemo(() => {
    const map: Record<string, { score: number; total: number }> = {};
    for (const session of drillSessions) {
      if (
        !session.drillId ||
        session.score === null ||
        session.total === null ||
        session.total <= 0
      ) {
        continue;
      }
      const prev = map[session.drillId];
      if (!prev || session.score / session.total > prev.score / prev.total) {
        map[session.drillId] = { score: session.score, total: session.total };
      }
    }
    return map;
  }, [drillSessions]);

  const stopDrillSpeech = useCallback(() => {
    if (
      typeof window !== "undefined" &&
      "speechSynthesis" in window &&
      typeof window.speechSynthesis?.cancel === "function"
    ) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore speech cancellation errors.
      }
    }
  }, []);

  // Switch tab cleanly without two audio elements overlapping
  const handleSwitchMode = (mode: ListeningMode) => {
    if (mode === activeMode) return;
    stopDrillSpeech();
    if (mode === "mp3_lab" && drillAudioRef.current) {
      drillAudioRef.current.pause();
      setDrillPlaying(false);
    }
    if (mode === "drill" && labAudioRef.current) {
      labAudioRef.current.pause();
      setLabPlaying(false);
    }
    setActiveMode(mode);
  };

  // Mode A: select another drill
  const handleSelectDrill = useCallback(
    (drillId: string, options?: { keepPickerOpen?: boolean }) => {
      if (!options?.keepPickerOpen) {
        setMobileDrillPickerOpen(false);
      }
      if (drillId === selectedDrill.id) return;
      stopDrillSpeech();
      if (drillAudioRef.current) {
        drillAudioRef.current.pause();
        drillAudioRef.current.currentTime = 0;
      }
      const nextAttempt = attemptCounterRef.current + 1;
      attemptCounterRef.current = nextAttempt;
      activeAttemptKeyRef.current = `${drillId}:${nextAttempt}`;
      persistOpIdRef.current += 1;

      setSelectedDrillId(drillId);
      setDrillPlaying(false);
      setDrillCurrentTime(0);
      setDrillDuration(0);
      setDrillAudioError(null);
      setShowTranscript(false);
      selectedAnswersRef.current = {};
      setSelectedAnswers({});
      setSavedAttemptKey(null);
      setAttemptCounter(nextAttempt);
      setSavingDrillScore(false);
      setDrillSaveNotice(null);
      setDrillSaveFailed(false);
      setModeADictationInput("");
      setModeADictationResult(null);
    },
    [selectedDrill.id, stopDrillSpeech]
  );

  const handleChangePartFilter = (nextPart: PartFilter) => {
    setPartFilter(nextPart);
    if (nextPart !== "all" && selectedDrill.part !== nextPart) {
      const firstMatch = TOEIC_LISTENING_DRILLS.find((d) => d.part === nextPart);
      if (firstMatch) {
        handleSelectDrill(firstMatch.id, { keepPickerOpen: true });
      }
    }
  };

  const handleToggleDrillPlay = async () => {
    setDrillAudioError(null);

    // For TTS-powered drills (Part 1, Part 2 WH traps, expanded Part 3-4)
    if (selectedDrill.ttsOnly || !selectedDrill.audioUrl) {
      if (drillPlaying) {
        stopDrillSpeech();
        setDrillPlaying(false);
        return;
      }
      if (
        typeof window === "undefined" ||
        !("speechSynthesis" in window) ||
        typeof SpeechSynthesisUtterance !== "function"
      ) {
        setDrillAudioError(
          "Trình duyệt hiện tại chưa hỗ trợ giọng đọc tự động cho bài này."
        );
        return;
      }
      try {
        stopDrillSpeech();
        const script = joinDrillTranscriptSpeech(selectedDrill);
        const utterance = new SpeechSynthesisUtterance(script);
        const preferredLang = selectedDrill.accents.includes("UK")
          ? "en-GB"
          : selectedDrill.accents.includes("AU")
            ? "en-AU"
            : "en-US";
        utterance.lang = preferredLang;
        utterance.rate = drillRate;
        const voices = window.speechSynthesis.getVoices?.() ?? [];
        const matched =
          voices.find(
            (v) => v.lang.toLowerCase() === preferredLang.toLowerCase()
          ) ?? voices.find((v) => v.lang.toLowerCase().startsWith("en"));
        if (matched) {
          utterance.voice = matched;
        }
        utterance.onend = () => {
          if (mountedRef.current) setDrillPlaying(false);
        };
        utterance.onerror = () => {
          if (mountedRef.current) setDrillPlaying(false);
        };
        setDrillPlaying(true);
        window.speechSynthesis.speak(utterance);
      } catch {
        setDrillPlaying(false);
        setDrillAudioError("Không thể phát giọng đọc lúc này.");
      }
      return;
    }

    const audio = drillAudioRef.current;
    if (!audio) return;
    if (audio.paused) {
      try {
        audio.playbackRate = drillRate;
        await audio.play();
      } catch {
        setDrillAudioError("Không thể phát tệp âm thanh bài tập này.");
      }
    } else {
      audio.pause();
    }
  };

  const handleDrillSeek = (nextSec: number) => {
    const audio = drillAudioRef.current;
    if (!audio || !Number.isFinite(nextSec)) return;
    const bounded = Math.max(
      0,
      Math.min(nextSec, drillDuration > 0 ? drillDuration : nextSec)
    );
    audio.currentTime = bounded;
    setDrillCurrentTime(bounded);
  };

  const handleSetDrillRate = (rate: number) => {
    setDrillRate(rate);
    if (drillAudioRef.current) {
      drillAudioRef.current.playbackRate = rate;
    }
  };

  const drillAnsweredCount = useMemo(
    () =>
      selectedDrill.questions.reduce(
        (acc, q) => (q.id in selectedAnswers ? acc + 1 : acc),
        0
      ),
    [selectedAnswers, selectedDrill.questions]
  );

  const drillCorrectCount = useMemo(
    () =>
      selectedDrill.questions.reduce(
        (acc, q) =>
          selectedAnswers[q.id] === q.correctIndex ? acc + 1 : acc,
        0
      ),
    [selectedAnswers, selectedDrill.questions]
  );

  const captureDrillMistakes = useCallback(
    async (
      drill: ListeningDrill,
      answersSnapshot: Record<string, number>,
      attemptKey: string,
      opId: number
    ) => {
      const missedQuestions: Array<{
        question: ListeningQuestion;
        chosenIndex: number;
      }> = [];

      for (const question of drill.questions) {
        const chosenIndex = answersSnapshot[question.id];
        if (
          typeof chosenIndex === "number" &&
          chosenIndex !== question.correctIndex
        ) {
          missedQuestions.push({ question, chosenIndex });
        }
      }

      if (missedQuestions.length === 0) {
        return;
      }

      const nowMs = Date.now();

      if (isDemoMode || !user?.uid || !isFirebaseConfigured()) {
        const built = missedQuestions.map(({ question, chosenIndex }) => {
          const mistakeId = buildMistakeId(
            "listening",
            question.id,
            question.prompt
          );
          const existing = demoMistakesRef.current.get(mistakeId);
          const nextDoc = buildMistakeFromListeningQuestion(
            drill,
            question,
            chosenIndex,
            existing,
            nowMs
          );
          demoMistakesRef.current.set(mistakeId, nextDoc);
          return nextDoc;
        });

        try {
          onRecordDemoMistakes?.(built);
        } catch {
          // Mistake capture is strictly non-blocking
        }
        return;
      }

      try {
        const db = getFirestoreDb();
        const uid = user.uid;
        const resolvedDocs = await Promise.all(
          missedQuestions.map(async ({ question, chosenIndex }) => {
            const mistakeId = buildMistakeId(
              "listening",
              question.id,
              question.prompt
            );
            const lookup = await resolveMistakeLookup(mistakeId, () =>
              getDoc(doc(db, "users", uid, "toeicMistakes", mistakeId))
            );
            if (lookup.status === "error") {
              return null;
            }
            return buildMistakeFromListeningQuestion(
              drill,
              question,
              chosenIndex,
              lookup.status === "found" ? lookup.doc : undefined,
              nowMs
            );
          })
        );

        if (
          !mountedRef.current ||
          activeAttemptKeyRef.current !== attemptKey ||
          persistOpIdRef.current !== opId
        ) {
          return;
        }

        const built = resolvedDocs.filter(
          (item): item is ToeicMistakeDoc => item !== null
        );
        if (built.length === 0) {
          return;
        }
        await upsertMistakesToFirestore(uid, built);
      } catch {
        // Mistake capture is strictly non-blocking and must never break score save
      }
    },
    [isDemoMode, onRecordDemoMistakes, user?.uid]
  );

  const persistDrillScore = useCallback(
    async (
      drill: ListeningDrill,
      score: number,
      total: number,
      attemptKey: string,
      answersSnapshot: Record<string, number>
    ) => {
      if (activeAttemptKeyRef.current !== attemptKey) {
        return;
      }
      const opId = ++persistOpIdRef.current;

      const safeTitle =
        `Part ${drill.part} — ${drill.title}`.slice(0, MAX_TITLE_LENGTH) ||
        "Bài tập nghe TOEIC";
      const sessionId = makeSessionId("drill");
      const nowMs = Date.now();
      const newSession: ListeningSessionDoc = {
        id: sessionId,
        mode: "drill",
        title: safeTitle,
        drillId: drill.id,
        score,
        total,
        notes: `Hoàn thành ${score}/${total} câu (${drill.accents})`,
        createdAt: nowMs,
      };

      setSavedAttemptKey(attemptKey);
      setDrillSaveFailed(false);

      if (isDemoMode || !user?.uid || !isFirebaseConfigured()) {
        setSessions((prev) => [newSession, ...prev]);
        setDrillSaveNotice(
          `Đã ghi nhận ${score}/${total} điểm trong phiên xem thử.`
        );
        void captureDrillMistakes(drill, answersSnapshot, attemptKey, opId);
        return;
      }

      setSavingDrillScore(true);
      setMutationError(null);
      try {
        const db = getFirestoreDb();
        await setDoc(
          doc(db, "users", user.uid, "listeningSessions", sessionId),
          newSession
        );
        if (
          !mountedRef.current ||
          activeAttemptKeyRef.current !== attemptKey ||
          persistOpIdRef.current !== opId
        ) {
          return;
        }
        setDrillSaveNotice(`Đã lưu điểm ${score}/${total} vào lịch sử.`);
        void captureDrillMistakes(drill, answersSnapshot, attemptKey, opId);
      } catch {
        if (
          !mountedRef.current ||
          activeAttemptKeyRef.current !== attemptKey ||
          persistOpIdRef.current !== opId
        ) {
          return;
        }
        setDrillSaveFailed(true);
        setDrillSaveNotice(null);
        setMutationError(
          "Chưa thể lưu điểm bài nghe lúc này. Bạn có thể thử lưu lại."
        );
      } finally {
        if (
          mountedRef.current &&
          activeAttemptKeyRef.current === attemptKey &&
          persistOpIdRef.current === opId
        ) {
          setSavingDrillScore(false);
        }
      }
    },
    [captureDrillMistakes, isDemoMode, user?.uid]
  );

  const handleChooseOption = (questionId: string, optionIndex: number) => {
    if (questionId in selectedAnswersRef.current) return;
    const nextAnswers = {
      ...selectedAnswersRef.current,
      [questionId]: optionIndex,
    };
    selectedAnswersRef.current = nextAnswers;
    setSelectedAnswers(nextAnswers);

    const allAnswered = selectedDrill.questions.every(
      (q) => q.id in nextAnswers
    );
    const attemptKey = `${selectedDrill.id}:${attemptCounterRef.current}`;
    if (allAnswered && savedAttemptKey !== attemptKey) {
      const total = selectedDrill.questions.length;
      const score = selectedDrill.questions.reduce(
        (acc, q) => (nextAnswers[q.id] === q.correctIndex ? acc + 1 : acc),
        0
      );
      void persistDrillScore(
        selectedDrill,
        score,
        total,
        attemptKey,
        nextAnswers
      );
    }
  };

  const handleRetryDrill = () => {
    const nextAttempt = attemptCounterRef.current + 1;
    attemptCounterRef.current = nextAttempt;
    activeAttemptKeyRef.current = `${selectedDrill.id}:${nextAttempt}`;
    persistOpIdRef.current += 1;

    selectedAnswersRef.current = {};
    setSelectedAnswers({});
    setSavedAttemptKey(null);
    setAttemptCounter(nextAttempt);
    setSavingDrillScore(false);
    setDrillSaveNotice(null);
    setDrillSaveFailed(false);
    setMutationError(null);
    setModeADictationInput("");
    setModeADictationResult(null);
    if (drillAudioRef.current) {
      drillAudioRef.current.currentTime = 0;
      setDrillCurrentTime(0);
    }
  };

  const handleGradeModeADictation = () => {
    if (!modeADictationInput.trim()) {
      return;
    }
    const referenceText = joinDrillTranscriptSpeech(selectedDrill);
    setModeADictationResult(gradeDictation(referenceText, modeADictationInput));
  };

  const handleResetModeADictation = () => {
    setModeADictationInput("");
    setModeADictationResult(null);
  };

  // Mode B: local file selection with strict URL.revokeObjectURL cleanup
  const revokeActiveLabUrl = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  const loadLocalAudioFile = useCallback(
    (file: File) => {
      setLabFileError(null);
      setLoopError(null);

      if (!isSupportedAudioFile(file)) {
        setLabFileError(
          "Định dạng chưa hỗ trợ. Vui lòng chọn tệp MP3, WAV hoặc M4A từ máy."
        );
        return;
      }

      if (labAudioRef.current) {
        labAudioRef.current.pause();
      }
      revokeActiveLabUrl();

      const nextUrl = URL.createObjectURL(file);
      objectUrlRef.current = nextUrl;

      setLabObjectUrl(nextUrl);
      setLabFileName(file.name);
      setLabPlaying(false);
      setLabCurrentTime(0);
      setLabDuration(0);
      setLoopStartSec(null);
      setLoopEndSec(null);
      setLoopEnabled(false);

      if (!noteTitle.trim() && !editingSessionId) {
        setNoteTitle(stripAudioExtension(file.name));
      }
    },
    [editingSessionId, noteTitle, revokeActiveLabUrl]
  );

  const handleClearLabFile = () => {
    if (labAudioRef.current) {
      labAudioRef.current.pause();
    }
    revokeActiveLabUrl();
    setLabObjectUrl(null);
    setLabFileName(null);
    setLabPlaying(false);
    setLabCurrentTime(0);
    setLabDuration(0);
    setLoopStartSec(null);
    setLoopEndSec(null);
    setLoopEnabled(false);
    setLoopError(null);
    setLabFileError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleToggleLabPlay = async () => {
    const audio = labAudioRef.current;
    if (!audio || !labObjectUrl) return;
    setLabFileError(null);
    if (audio.paused) {
      try {
        audio.playbackRate = labRate;
        await audio.play();
      } catch {
        setLabFileError("Trình duyệt không thể phát tệp âm thanh này.");
      }
    } else {
      audio.pause();
    }
  };

  const handleSkipLab = (deltaSec: number) => {
    const audio = labAudioRef.current;
    if (!audio || !labObjectUrl) return;
    const maxSec = labDuration > 0 ? labDuration : audio.duration || 0;
    const target = Math.max(
      0,
      Math.min(audio.currentTime + deltaSec, maxSec > 0 ? maxSec : audio.currentTime + deltaSec)
    );
    audio.currentTime = target;
    setLabCurrentTime(target);
  };

  const handleLabSeek = (nextSec: number) => {
    const audio = labAudioRef.current;
    if (!audio || !labObjectUrl || !Number.isFinite(nextSec)) return;
    const bounded = Math.max(
      0,
      Math.min(nextSec, labDuration > 0 ? labDuration : nextSec)
    );
    audio.currentTime = bounded;
    setLabCurrentTime(bounded);
  };

  const handleSetLabRate = (rate: number) => {
    setLabRate(rate);
    if (labAudioRef.current) {
      labAudioRef.current.playbackRate = rate;
    }
  };

  const validatedLoop = useMemo(() => {
    if (loopStartSec === null || loopEndSec === null) {
      return { valid: false, startSec: 0, endSec: 0 };
    }
    return validateLoopRange(loopStartSec, loopEndSec, labDuration);
  }, [loopStartSec, loopEndSec, labDuration]);

  const handleSetPointA = () => {
    setLoopError(null);
    const pointA = labCurrentTime;
    setLoopStartSec(pointA);
    if (loopEndSec !== null && !validateLoopRange(pointA, loopEndSec, labDuration).valid) {
      setLoopEnabled(false);
      setLoopError("Điểm A phải nhỏ hơn điểm B và nằm trong thời lượng tệp.");
    }
  };

  const handleSetPointB = () => {
    setLoopError(null);
    const pointB = labCurrentTime;
    setLoopEndSec(pointB);
    if (loopStartSec !== null) {
      const check = validateLoopRange(loopStartSec, pointB, labDuration);
      if (!check.valid) {
        setLoopEnabled(false);
        setLoopError("Điểm B phải lớn hơn điểm A và nằm trong thời lượng tệp.");
      }
    }
  };

  const handleToggleLoop = () => {
    setLoopError(null);
    if (loopEnabled) {
      setLoopEnabled(false);
      return;
    }
    if (loopStartSec === null || loopEndSec === null) {
      setLoopError("Hãy đặt cả điểm A và điểm B trước khi bật lặp đoạn.");
      return;
    }
    const check = validateLoopRange(loopStartSec, loopEndSec, labDuration);
    if (!check.valid) {
      setLoopError("Khoảng A–B chưa hợp lệ (điểm B phải lớn hơn điểm A).");
      return;
    }
    setLoopStartSec(check.startSec);
    setLoopEndSec(check.endSec);
    setLoopEnabled(true);
    if (labAudioRef.current && labAudioRef.current.currentTime >= check.endSec) {
      labAudioRef.current.currentTime = check.startSec;
      setLabCurrentTime(check.startSec);
    }
  };

  const handleClearLoop = () => {
    setLoopStartSec(null);
    setLoopEndSec(null);
    setLoopEnabled(false);
    setLoopError(null);
  };

  const handleLabTimeUpdate = () => {
    const audio = labAudioRef.current;
    if (!audio) return;
    const nowSec = audio.currentTime;
    if (loopEnabled && validatedLoop.valid) {
      const jumpTo = computeAbLoopTime(nowSec, {
        startSec: validatedLoop.startSec,
        endSec: validatedLoop.endSec,
      });
      if (jumpTo !== null) {
        audio.currentTime = jumpTo;
        setLabCurrentTime(jumpTo);
        return;
      }
    }
    setLabCurrentTime(nowSec);
  };

  // Mode B: save / update dictation note session (text only, zero cloud audio!)
  const handleSaveDictationSession = async (
    e: React.FormEvent<HTMLFormElement>
  ) => {
    e.preventDefault();
    setNoteFormError(null);
    setNoteSavedNotice(null);
    setMutationError(null);

    const trimmedTitle = noteTitle.trim();
    if (!trimmedTitle) {
      setNoteFormError("Vui lòng nhập tiêu đề cho ghi chú luyện nghe.");
      return;
    }
    if (trimmedTitle.length > MAX_TITLE_LENGTH) {
      setNoteFormError(
        `Tiêu đề không được vượt quá ${MAX_TITLE_LENGTH} ký tự.`
      );
      return;
    }
    if (noteBody.length > MAX_NOTES_LENGTH) {
      setNoteFormError(
        `Nội dung ghi chú không được vượt quá ${MAX_NOTES_LENGTH.toLocaleString("vi-VN")} ký tự.`
      );
      return;
    }

    const isUpdating = editingSessionId !== null && editingCreatedAt !== null;
    const sessionId = isUpdating ? editingSessionId : makeSessionId("mp3");
    const createdAt = isUpdating ? editingCreatedAt : Date.now();

    const payload: ListeningSessionDoc = {
      id: sessionId,
      mode: "mp3_lab",
      title: trimmedTitle,
      drillId: null,
      score: null,
      total: null,
      notes: noteBody,
      createdAt,
    };

    if (isDemoMode || !user?.uid || !isFirebaseConfigured()) {
      setSessions((prev) => {
        if (isUpdating) {
          return prev.map((item) => (item.id === sessionId ? payload : item));
        }
        return [payload, ...prev];
      });
      setEditingSessionId(sessionId);
      setEditingCreatedAt(createdAt);
      setNoteSavedNotice("Đã lưu ghi chú trong phiên xem thử.");
      return;
    }

    setSavingNote(true);
    try {
      const db = getFirestoreDb();
      await setDoc(
        doc(db, "users", user.uid, "listeningSessions", sessionId),
        payload
      );
      if (!mountedRef.current) return;
      setEditingSessionId(sessionId);
      setEditingCreatedAt(createdAt);
      setNoteSavedNotice(
        isUpdating
          ? "Đã cập nhật ghi chú luyện nghe."
          : "Đã lưu ghi chú luyện nghe mới."
      );
    } catch {
      if (!mountedRef.current) return;
      setNoteFormError("Không thể lưu ghi chú lúc này. Vui lòng thử lại.");
    } finally {
      if (mountedRef.current) {
        setSavingNote(false);
      }
    }
  };

  const handleLoadDictationSession = (session: ListeningSessionDoc) => {
    setEditingSessionId(session.id);
    setEditingCreatedAt(session.createdAt);
    setNoteTitle(session.title);
    setNoteBody(session.notes);
    setNoteFormError(null);
    setNoteSavedNotice(null);
    setLabDictationResult(null);
  };

  const handleStartNewDictationNote = () => {
    setEditingSessionId(null);
    setEditingCreatedAt(null);
    setNoteTitle(labFileName ? stripAudioExtension(labFileName) : "");
    setNoteBody("");
    setNoteFormError(null);
    setNoteSavedNotice(null);
    setLabDictationResult(null);
  };

  const handleGradeLabDictation = () => {
    if (!labReferenceText.trim()) {
      return;
    }
    setLabDictationResult(gradeDictation(labReferenceText, noteBody));
  };

  const handleResetLabDictation = () => {
    setLabReferenceText("");
    setLabDictationResult(null);
  };

  const handleInsertLabDictationIntoNotes = () => {
    if (!labDictationResult) {
      return;
    }
    const summary = formatLabDictationNoteSummary(labDictationResult);
    setNoteBody((prev) => appendSummaryToNotes(prev, summary));
    setNoteSavedNotice(null);
    setNoteFormError(null);
  };

  const handleDeleteSession = async (sessionId: string) => {
    setMutationError(null);

    if (isDemoMode || !user?.uid || !isFirebaseConfigured()) {
      setSessions((prev) => prev.filter((item) => item.id !== sessionId));
      if (editingSessionId === sessionId) {
        setEditingSessionId(null);
        setEditingCreatedAt(null);
      }
      return;
    }

    setDeletingSessionId(sessionId);
    try {
      const db = getFirestoreDb();
      await deleteDoc(
        doc(db, "users", user.uid, "listeningSessions", sessionId)
      );
      if (!mountedRef.current) return;
      if (editingSessionId === sessionId) {
        setEditingSessionId(null);
        setEditingCreatedAt(null);
      }
    } catch {
      if (mountedRef.current) {
        setMutationError("Không thể xóa bản ghi này. Vui lòng thử lại.");
      }
    } finally {
      if (mountedRef.current) {
        setDeletingSessionId((prev) => (prev === sessionId ? null : prev));
      }
    }
  };

  const activeAlerts = [sessionsError, mutationError].filter(
    (msg): msg is string => Boolean(msg)
  );

  return (
    <section className="space-y-4">
      {/* Header & Origin UI 2-Tab Mode Switcher */}
      <div className="bento-tile bento-forest-soft p-3.5 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--w-forest-soft-line)] bg-[var(--surface)]/80 text-[var(--w-forest-soft-ink)]">
              <Headphones className="h-5 w-5" strokeWidth={1.7} />
            </div>
            <div>
              <h1 className="font-editorial text-lg font-semibold tracking-tight text-[var(--w-forest-soft-ink)]">
                Luyện nghe TOEIC
              </h1>
              <p className="mt-0.5 text-xs leading-relaxed bento-muted">
                Luyện hội thoại chuẩn giọng Anh–Mỹ–Úc hoặc nạp tệp MP3 từ máy để lặp đoạn A–B và chép chính tả.
              </p>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Chế độ luyện nghe"
            className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--w-forest-soft-line)] bg-[var(--surface)]/65 p-1 sm:inline-grid"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === "drill"}
              onClick={() => handleSwitchMode("drill")}
              className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeMode === "drill"
                  ? "border border-transparent bg-[var(--w-forest-soft-ink)] text-[var(--w-forest-soft-bg)] shadow-xs"
                  : "border border-transparent text-[var(--w-forest-soft-muted)] hover:text-[var(--w-forest-soft-ink)]"
              }`}
            >
              <Headphones className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Bài tập sẵn</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeMode === "mp3_lab"}
              onClick={() => handleSwitchMode("mp3_lab")}
              className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeMode === "mp3_lab"
                  ? "border border-transparent bg-[var(--w-forest-soft-ink)] text-[var(--w-forest-soft-bg)] shadow-xs"
                  : "border border-transparent text-[var(--w-forest-soft-muted)] hover:text-[var(--w-forest-soft-ink)]"
              }`}
            >
              <FileAudio className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Tự nạp MP3</span>
            </button>
          </div>
        </div>

        {activeAlerts.length > 0 && (
          <div className="mt-4 border-t border-[var(--w-forest-soft-line)] pt-3.5">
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
                {activeAlerts.map((msg, idx) => (
                  <p key={idx}>{msg}</p>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {activeMode === "drill" ? (
        /* MODE A: Built-in TOEIC Listening Drills */
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[310px_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:items-start">
          {/* Drill Selector Sidebar (Mobile collapsible bar + Drill List) */}
          <div className="space-y-3 lg:col-start-1 lg:row-start-1">
            {/* Mobile-only compact drill selector toggle */}
            <div className="ui-card flex items-center justify-between gap-2.5 p-3 lg:hidden">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-subtle)]">
                  <span className="rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 font-semibold text-[var(--text)]">
                    Part {selectedDrill.part}
                  </span>
                  <span className="truncate">{selectedDrill.accents}</span>
                </div>
                <p className="mt-1 truncate text-xs font-semibold text-[var(--text)]">
                  {selectedDrill.title}
                </p>
              </div>
              <button
                type="button"
                aria-expanded={mobileDrillPickerOpen}
                aria-controls={drillListId}
                onClick={() => setMobileDrillPickerOpen((prev) => !prev)}
                className="ui-btn-outline h-10 shrink-0 px-3 text-xs"
              >
                <span>Chọn bài nghe</span>
                {mobileDrillPickerOpen ? (
                  <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.7} />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.7} />
                )}
              </button>
            </div>

            <div
              id={drillListId}
              data-testid="listening-drill-list"
              className={`ui-card p-3.5 sm:p-4 lg:block ${
                mobileDrillPickerOpen ? "block" : "hidden"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold uppercase tracking-[0.05em] text-[var(--text-subtle)]">
                  Danh sách bài nghe
                </h2>
                <span className="tabular-nums text-[11px] text-[var(--text-subtle)]">
                  {filteredDrills.length} bài
                </span>
              </div>

              <div
                className="mt-2.5 flex flex-wrap gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-1"
                role="group"
                aria-label="Lọc theo phần thi TOEIC"
              >
                {(["all", 1, 2, 3, 4] as const).map((part) => {
                  const selected = partFilter === part;
                  return (
                    <button
                      key={String(part)}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleChangePartFilter(part)}
                      className={`flex-1 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                        selected
                          ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-xs"
                          : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      {part === "all" ? "Tất cả" : `Part ${part}`}
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 max-h-[420px] space-y-2 overflow-y-auto pr-0.5">
                {filteredDrills.map((drill) => {
                  const active = drill.id === selectedDrill.id;
                  const best = bestScoreByDrill[drill.id];
                  return (
                    <button
                      key={drill.id}
                      type="button"
                      onClick={() => handleSelectDrill(drill.id)}
                      aria-current={active ? "true" : undefined}
                      className={`ui-row-hover w-full border p-3 text-left ${
                        active
                          ? "border-[var(--border-strong)] bg-[var(--surface-muted)]"
                          : "border-[var(--border)] bg-[var(--surface)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text)]">
                            Part {drill.part}
                          </span>
                          <span className="tabular-nums rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-subtle)]">
                            {getTierBadgeLabel(drill.tier)}
                          </span>
                        </div>
                        <span className="text-[10px] font-medium text-[var(--text-subtle)]">
                          {drill.accents}
                        </span>
                      </div>

                      <div className="mt-1.5 text-xs font-medium leading-snug text-[var(--text)]">
                        {drill.title}
                      </div>

                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                        <span className="tabular-nums">
                          {drill.questions.length} câu hỏi
                        </span>
                        {best && (
                          <span className="tabular-nums font-medium text-[var(--text)]">
                            Tốt nhất: {best.score}/{best.total}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

          </div>

          {/* Drill Player & Questions */}
          <div className="space-y-4 lg:col-start-2 lg:row-start-1 lg:row-span-2">
            {/* Part 1 Strategy Guide (Tranh Hành động & Cảnh quan from D:\TOEIC) */}
            {(partFilter === 1 || selectedDrill.part === 1) && (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {PART1_STRATEGY_CARDS.map((card) => (
                  <div key={card.id} className="ui-card p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-[var(--text)]">
                        {card.title}
                      </h3>
                      <span className="rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-subtle)]">
                        {card.badge}
                      </span>
                    </div>
                    <ul className="mt-2 space-y-1 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                      {card.keyRulesVi.map((rule, i) => (
                        <li key={i}>· {rule}</li>
                      ))}
                    </ul>
                    <p
                      className="mt-2 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium"
                      style={{
                        backgroundColor: "var(--status-warn-bg)",
                        borderColor: "var(--status-warn-border)",
                        color: "var(--status-warn)",
                      }}
                    >
                      {card.trapAlertsVi[0]}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {/* Part 2 6 WH-Trap Quick Jump Bar (from D:\TOEIC WH MP3 packs) */}
            {(partFilter === 2 || selectedDrill.part === 2) && (
              <div className="ui-card p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text)]">
                    Luyện 6 nhóm bẫy Part 2 (WH-Question)
                  </span>
                  <span className="text-[11px] text-[var(--text-subtle)]">
                    Chọn nhanh nhóm câu hỏi dễ dính bẫy
                  </span>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {PART2_WH_GUIDE.map((item) => {
                    const active = selectedDrill.id === item.drillId;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectDrill(item.drillId)}
                        aria-pressed={active}
                        title={`${item.labelVi}: ${item.targetAnswersVi}`}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          active
                            ? "border-[var(--border-strong)] bg-[var(--accent)] text-[var(--accent-fg)]"
                            : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
                        }`}
                      >
                        {item.whType} · {item.labelVi}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="bento-tile bento-jet p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className="rounded-md border border-[var(--w-jet-line)] bg-white/10 px-2 py-0.5 font-mono text-[11px] font-semibold"
                      style={{ color: "var(--w-jet-accent)" }}
                    >
                      Part {selectedDrill.part}
                    </span>
                    <span className="tabular-nums rounded-md border border-[var(--w-jet-line)] bg-white/5 px-2 py-0.5 text-[11px] font-medium text-[var(--w-jet-ink)]">
                      Mốc {getTierBadgeLabel(selectedDrill.tier)}
                    </span>
                    <span className="rounded-md border border-[var(--w-jet-line)] bg-white/5 px-2 py-0.5 text-[11px] bento-muted">
                      Giọng {selectedDrill.accents}
                    </span>
                  </div>
                  <h2 className="font-editorial mt-2 text-base font-semibold text-[var(--w-jet-ink)] sm:text-lg">
                    {selectedDrill.title}
                  </h2>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[11px] bento-muted">
                    Tốc độ:
                  </span>
                  <div className="inline-flex rounded-lg border border-[var(--w-jet-line)] bg-white/5 p-0.5">
                    {DRILL_SPEED_OPTIONS.map((rate) => {
                      const active = drillRate === rate;
                      return (
                        <button
                          key={rate}
                          type="button"
                          aria-pressed={active}
                          onClick={() => handleSetDrillRate(rate)}
                          className={`font-mono tabular-nums cursor-pointer rounded-md px-2.5 py-1.5 text-[11px] transition-colors sm:px-2 sm:py-1 ${
                            active
                              ? "bg-[var(--w-jet-accent)] font-semibold text-[#141517]"
                              : "text-[var(--w-jet-muted)] hover:text-[var(--w-jet-ink)]"
                          }`}
                        >
                          {rate.toFixed(1)}x
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {selectedDrill.sceneHintVi && (
                <div className="mt-3 rounded-xl border border-[var(--w-jet-line)] bg-white/[0.05] p-3 text-xs leading-relaxed text-[var(--w-jet-ink)]">
                  <span
                    className="font-semibold"
                    style={{ color: "var(--w-jet-accent)" }}
                  >
                    Mô tả tranh:{" "}
                  </span>
                  <span>{selectedDrill.sceneHintVi}</span>
                </div>
              )}

              {selectedDrill.trapTipVi && (
                <p className="mt-2.5 text-[11.5px] leading-relaxed bento-muted">
                  <strong className="text-[var(--w-jet-ink)]">
                    Mẹo tránh bẫy:{" "}
                  </strong>
                  {selectedDrill.trapTipVi}
                </p>
              )}

              <audio
                ref={drillAudioRef}
                src={selectedDrill.ttsOnly ? undefined : selectedDrill.audioUrl}
                preload="metadata"
                onLoadedMetadata={(e) => {
                  const target = e.currentTarget;
                  setDrillDuration(
                    Number.isFinite(target.duration) ? target.duration : 0
                  );
                  target.playbackRate = drillRate;
                }}
                onDurationChange={(e) => {
                  const target = e.currentTarget;
                  setDrillDuration(
                    Number.isFinite(target.duration) ? target.duration : 0
                  );
                }}
                onTimeUpdate={(e) => {
                  setDrillCurrentTime(e.currentTarget.currentTime);
                }}
                onPlay={() => setDrillPlaying(true)}
                onPause={() => setDrillPlaying(false)}
                onEnded={() => setDrillPlaying(false)}
                onError={() => {
                  if (selectedDrill.ttsOnly) return;
                  setDrillPlaying(false);
                  setDrillAudioError(
                    "Không tải được tệp âm thanh cho bài tập này."
                  );
                }}
              />

              {/* Jet Studio Audio Transport Bar */}
              <div className="mt-4 rounded-2xl border border-[var(--w-jet-line)] bg-white/[0.04] p-3.5">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void handleToggleDrillPlay()}
                    aria-label={drillPlaying ? "Tạm dừng bài nghe" : "Phát bài nghe"}
                    className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--w-jet-accent)] sm:h-9 sm:w-9"
                    style={{
                      backgroundColor: "var(--w-jet-accent)",
                      color: "#141517",
                    }}
                  >
                    {drillPlaying ? (
                      <Pause className="h-4 w-4" strokeWidth={1.8} />
                    ) : (
                      <Play className="h-4 w-4" strokeWidth={1.8} />
                    )}
                  </button>

                  <div className="min-w-[120px] flex-1 sm:min-w-[160px]">
                    <input
                      type="range"
                      min={0}
                      max={drillDuration > 0 ? drillDuration : 100}
                      step={0.1}
                      value={
                        drillDuration > 0
                          ? Math.min(drillCurrentTime, drillDuration)
                          : 0
                      }
                      disabled={drillDuration <= 0}
                      onChange={(e) => handleDrillSeek(Number(e.target.value))}
                      aria-label="Thanh tua tiến trình bài nghe"
                      className="h-1.5 w-full cursor-pointer accent-[var(--w-jet-accent)]"
                    />
                  </div>

                  <div className="font-mono tabular-nums text-xs font-medium text-[var(--w-jet-ink)]">
                    {formatAudioTime(drillCurrentTime)} /{" "}
                    {formatAudioTime(drillDuration)}
                  </div>
                </div>

                {drillAudioError && (
                  <p className="mt-2 text-xs text-[#fca5a5]">
                    {drillAudioError}
                  </p>
                )}
              </div>

              {/* Collapsible Transcript */}
              <div className="mt-3">
                <button
                  type="button"
                  aria-expanded={showTranscript}
                  onClick={() => setShowTranscript((prev) => !prev)}
                  className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[var(--w-jet-line)] bg-white/5 px-3 text-xs font-medium text-[var(--w-jet-ink)] transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--w-jet-accent)] sm:h-8"
                >
                  <FileText className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>{showTranscript ? "Ẩn transcript" : "Hiện transcript"}</span>
                  {showTranscript ? (
                    <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.7} />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.7} />
                  )}
                </button>

                {showTranscript && (
                  <div className="mt-2.5 space-y-2 rounded-2xl border border-[var(--w-jet-line)] bg-black/30 p-3.5">
                    {selectedDrill.transcript.map((line, index) => (
                      <div key={index} className="text-xs leading-relaxed">
                        <span
                          className="font-semibold"
                          style={{ color: "var(--w-jet-accent)" }}
                        >
                          {line.speaker}:{" "}
                        </span>
                        <span className="text-[var(--w-jet-ink)]">
                          {line.text}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Mode A: Collapsible Word-Level Dictation Card */}
            <div className="ui-card p-3.5 sm:p-5">
              <button
                type="button"
                aria-expanded={showModeADictation}
                onClick={() => setShowModeADictation((prev) => !prev)}
                className="flex w-full items-center justify-between gap-3 text-left"
              >
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]">
                    <PenLine className="h-4 w-4" strokeWidth={1.7} />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text)]">
                      Chép chính tả &amp; chấm từng từ
                    </h3>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      Tự gõ lại lời thoại nghe được để kiểm tra độ chính xác từng từ mà không lộ đáp án trước.
                    </p>
                  </div>
                </div>
                {showModeADictation ? (
                  <ChevronUp
                    className="h-4 w-4 shrink-0 text-[var(--text-muted)]"
                    strokeWidth={1.7}
                  />
                ) : (
                  <ChevronDown
                    className="h-4 w-4 shrink-0 text-[var(--text-muted)]"
                    strokeWidth={1.7}
                  />
                )}
              </button>

              {showModeADictation && (
                <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-4">
                  <div>
                    <label
                      htmlFor="drill-dictation-input"
                      className="mb-1.5 block text-xs font-medium text-[var(--text)]"
                    >
                      Nội dung bạn nghe được
                    </label>
                    <textarea
                      id="drill-dictation-input"
                      rows={4}
                      value={modeADictationInput}
                      onChange={(e) => setModeADictationInput(e.target.value)}
                      placeholder="Nghe đoạn băng phía trên rồi gõ lại toàn bộ câu tiếng Anh bạn nghe được..."
                      className="ui-input min-h-[104px] resize-y px-3 py-2.5 text-xs leading-relaxed"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-[var(--text-subtle)]">
                      Không cần gõ tên người nói; bỏ qua khác biệt hoa/thường và dấu câu cuối câu.
                    </span>
                    <div className="flex items-center gap-2">
                      {(modeADictationResult !== null ||
                        modeADictationInput.length > 0) && (
                        <button
                          type="button"
                          onClick={handleResetModeADictation}
                          className="ui-btn-outline h-9 px-3 text-xs sm:h-8"
                        >
                          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
                          <span>Thử lại</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!modeADictationInput.trim()}
                        onClick={handleGradeModeADictation}
                        className="ui-btn-primary h-9 px-3.5 text-xs sm:h-8"
                      >
                        <Check className="h-3.5 w-3.5" strokeWidth={1.7} />
                        <span>Chấm chính tả</span>
                      </button>
                    </div>
                  </div>

                  {modeADictationResult && (
                    <DictationResultPanel result={modeADictationResult} />
                  )}
                </div>
              )}
            </div>

            {/* Interactive MCQ Questions with Instant Grading */}
            <div className="ui-card p-3.5 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text)]">
                    Câu hỏi đọc hiểu – nghe hiểu
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    Chọn một đáp án để chấm điểm ngay và xem giải thích tiếng Việt.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span className="tabular-nums rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1 text-xs font-medium text-[var(--text)]">
                    {drillCorrectCount}/{selectedDrill.questions.length} đúng
                  </span>
                  {drillAnsweredCount > 0 && (
                    <button
                      type="button"
                      onClick={handleRetryDrill}
                      className="ui-btn-outline h-8 px-2.5 text-xs"
                    >
                      <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>Làm lại</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-4 space-y-4">
                {selectedDrill.questions.map((question, qIndex) => {
                  const chosen = selectedAnswers[question.id];
                  const answered = chosen !== undefined;
                  const isCorrect = answered && chosen === question.correctIndex;

                  return (
                    <div
                      key={question.id}
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3.5 sm:p-4"
                    >
                      <p className="text-xs font-semibold leading-relaxed text-[var(--text)] sm:text-[13px]">
                        <span className="tabular-nums mr-1.5 text-[var(--text-subtle)]">
                          Câu {qIndex + 1}.
                        </span>
                        {question.prompt}
                      </p>

                      <div className="mt-3 space-y-2">
                        {question.options.map((optText, optIndex) => {
                          const isSelectedOption = chosen === optIndex;
                          const isCorrectOption =
                            question.correctIndex === optIndex;

                          let optionStyle: React.CSSProperties | undefined;
                          if (answered && isCorrectOption) {
                            optionStyle = {
                              backgroundColor: "var(--status-ok-bg)",
                              borderColor: "var(--status-ok-border)",
                              color: "var(--status-ok)",
                            };
                          } else if (answered && isSelectedOption && !isCorrectOption) {
                            optionStyle = {
                              backgroundColor: "var(--status-err-bg)",
                              borderColor: "var(--status-err-border)",
                              color: "var(--status-err)",
                            };
                          }

                          return (
                            <button
                              key={optIndex}
                              type="button"
                              disabled={answered}
                              aria-pressed={isSelectedOption}
                              onClick={() =>
                                handleChooseOption(question.id, optIndex)
                              }
                              style={optionStyle}
                              className="ui-option-hover flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs disabled:cursor-default disabled:hover:transform-none sm:min-h-0 sm:py-2"
                            >
                              <span className="flex items-start gap-2">
                                <span className="tabular-nums font-semibold">
                                  {OPTION_LETTERS[optIndex]}.
                                </span>
                                <span>{optText}</span>
                              </span>

                              {answered && isCorrectOption && (
                                <Check
                                  className="h-3.5 w-3.5 shrink-0"
                                  strokeWidth={1.7}
                                />
                              )}
                              {answered &&
                                isSelectedOption &&
                                !isCorrectOption && (
                                  <XCircle
                                    className="h-3.5 w-3.5 shrink-0"
                                    strokeWidth={1.7}
                                  />
                                )}
                            </button>
                          );
                        })}
                      </div>

                      {answered && (
                        <div
                          className="mt-3 rounded-md border px-3 py-2 text-xs leading-relaxed"
                          style={
                            isCorrect
                              ? {
                                  backgroundColor: "var(--status-ok-bg)",
                                  borderColor: "var(--status-ok-border)",
                                  color: "var(--status-ok)",
                                }
                              : {
                                  backgroundColor: "var(--surface-muted)",
                                  borderColor: "var(--border)",
                                  color: "var(--text-muted)",
                                }
                          }
                        >
                          <span className="font-semibold">
                            {isCorrect ? "Chính xác: " : "Giải thích: "}
                          </span>
                          <span>{question.explanationVi}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {(savingDrillScore || drillSaveNotice || drillSaveFailed) && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 px-3.5 py-2.5 text-xs">
                  {savingDrillScore ? (
                    <span className="flex items-center gap-2 text-[var(--text-muted)]">
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        strokeWidth={1.7}
                      />
                      <span>Đang lưu kết quả bài nghe...</span>
                    </span>
                  ) : drillSaveNotice ? (
                    <span className="flex items-center gap-2 text-[var(--status-ok)]">
                      <CheckCircle2 className="h-4 w-4" strokeWidth={1.7} />
                      <span>{drillSaveNotice}</span>
                    </span>
                  ) : (
                    <div className="flex w-full flex-wrap items-center justify-between gap-2">
                      <span className="text-[var(--status-err)]">
                        Lưu kết quả thất bại.
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void persistDrillScore(
                            selectedDrill,
                            drillCorrectCount,
                            selectedDrill.questions.length,
                            `${selectedDrill.id}:${attemptCounter}`,
                            selectedAnswersRef.current
                          )
                        }
                        className="ui-btn-outline h-7 px-2.5 text-xs"
                      >
                        Thử lưu lại
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Drill Score History (below questions on mobile, left col row 2 on lg+) */}
          <div className="ui-card p-3.5 sm:p-4 lg:col-start-1 lg:row-start-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.05em] text-[var(--text-subtle)]">
                <History className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Lịch sử làm bài</span>
              </div>
              <span className="tabular-nums text-[11px] text-[var(--text-subtle)]">
                {drillSessions.length}
              </span>
            </div>

            {loadingSessions ? (
              <div className="mt-3 flex items-center gap-2 text-xs text-[var(--text-muted)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.7} />
                <span>Đang tải lịch sử...</span>
              </div>
            ) : drillSessions.length === 0 ? (
              <p className="mt-2.5 text-xs text-[var(--text-subtle)]">
                Chưa có kết quả nào. Hoàn thành một bài nghe để lưu điểm tại đây.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {drillSessions.slice(0, 8).map((item) => (
                  <li
                    key={item.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/40 px-2.5 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[var(--text)]">
                        {item.title}
                      </p>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                        {item.score !== null && item.total !== null && (
                          <span className="tabular-nums font-semibold text-[var(--text)]">
                            {item.score}/{item.total} câu
                          </span>
                        )}
                        <span>{formatDateTimeVi(item.createdAt)}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={deletingSessionId === item.id}
                      onClick={() => void handleDeleteSession(item.id)}
                      aria-label={`Xóa kết quả ${item.title}`}
                      className="ui-btn-ghost h-7 w-7 shrink-0 p-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : (
        /* MODE B: Local MP3 Lab with A-B Loop & Dictation Notes */
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
          {/* Player + A-B Loop Column */}
          <div className="space-y-4">
            <div className="bento-tile bento-jet p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-editorial text-base font-semibold text-[var(--w-jet-ink)]">
                    Phòng luyện tệp âm thanh cá nhân
                  </h2>
                  <p className="mt-0.5 text-xs bento-muted">
                    Tệp phát trực tiếp trên trình duyệt, không tải lên máy chủ ngoài.
                  </p>
                </div>

                {labObjectUrl && (
                  <button
                    type="button"
                    onClick={handleClearLabFile}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--w-jet-line)] bg-white/5 px-2.5 text-xs font-medium text-[var(--w-jet-ink)] transition-colors hover:bg-white/10"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>Gỡ tệp</span>
                  </button>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept=".mp3,.wav,.m4a,audio/mpeg,audio/wav,audio/mp4,audio/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    loadLocalAudioFile(file);
                  }
                }}
              />

              {/* Drag & Drop / File Picker */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(true);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setIsDraggingFile(false);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) {
                    loadLocalAudioFile(file);
                  }
                }}
                className={`mt-4 rounded-2xl border border-dashed p-4 text-center transition-colors sm:p-5 ${
                  isDraggingFile
                    ? "border-[var(--w-jet-accent)] bg-white/10"
                    : "border-[var(--w-jet-line)] bg-white/[0.03]"
                }`}
              >
                <Upload
                  className="mx-auto h-5 w-5 bento-muted"
                  strokeWidth={1.7}
                />
                <p className="mt-2 text-xs font-medium text-[var(--w-jet-ink)]">
                  {labFileName
                    ? `Đang nạp: ${labFileName}`
                    : "Kéo thả tệp MP3, WAV hoặc M4A vào đây"}
                </p>
                <p className="mt-0.5 text-[11px] bento-muted">
                  Phù hợp để luyện nghe chép chính tả từng câu ngắn với vòng lặp A–B.
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-3 inline-flex h-9 cursor-pointer items-center justify-center rounded-xl border border-[var(--w-jet-line)] bg-white/10 px-3 text-xs font-medium text-[var(--w-jet-ink)] transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--w-jet-accent)] sm:h-8"
                >
                  <span>{labFileName ? "Chọn tệp khác" : "Chọn tệp từ máy"}</span>
                </button>
              </div>

              {labFileError && (
                <p
                  role="alert"
                  className="mt-3 rounded-xl border border-[#7f1d1d] bg-[#450a0a] px-3 py-2 text-xs text-[#fca5a5]"
                >
                  {labFileError}
                </p>
              )}

              <audio
                ref={labAudioRef}
                src={labObjectUrl ?? undefined}
                preload="metadata"
                onLoadedMetadata={(e) => {
                  const target = e.currentTarget;
                  setLabDuration(
                    Number.isFinite(target.duration) ? target.duration : 0
                  );
                  target.playbackRate = labRate;
                }}
                onDurationChange={(e) => {
                  const target = e.currentTarget;
                  setLabDuration(
                    Number.isFinite(target.duration) ? target.duration : 0
                  );
                }}
                onTimeUpdate={handleLabTimeUpdate}
                onPlay={() => setLabPlaying(true)}
                onPause={() => setLabPlaying(false)}
                onEnded={() => setLabPlaying(false)}
                onError={() => {
                  setLabPlaying(false);
                  setLabFileError("Không thể đọc tệp âm thanh vừa chọn.");
                }}
              />

              {/* Mode B Transport Controls */}
              <div className="mt-4 space-y-3 rounded-2xl border border-[var(--w-jet-line)] bg-white/[0.04] p-3.5 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!labObjectUrl}
                      onClick={() => handleSkipLab(-5)}
                      aria-label="Tua lùi 5 giây"
                      className="inline-flex h-10 cursor-pointer items-center justify-center gap-1 rounded-xl border border-[var(--w-jet-line)] bg-white/5 px-2.5 font-mono text-xs font-medium text-[var(--w-jet-ink)] transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40 sm:h-9"
                    >
                      <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span className="tabular-nums">-5s</span>
                    </button>

                    <button
                      type="button"
                      disabled={!labObjectUrl}
                      onClick={() => void handleToggleLabPlay()}
                      aria-label={labPlaying ? "Tạm dừng" : "Phát tệp MP3"}
                      className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--w-jet-accent)] disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:w-9"
                      style={{
                        backgroundColor: "var(--w-jet-accent)",
                        color: "#141517",
                      }}
                    >
                      {labPlaying ? (
                        <Pause className="h-4 w-4" strokeWidth={1.8} />
                      ) : (
                        <Play className="h-4 w-4" strokeWidth={1.8} />
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={!labObjectUrl}
                      onClick={() => handleSkipLab(5)}
                      aria-label="Tua tới 5 giây"
                      className="inline-flex h-10 cursor-pointer items-center justify-center gap-1 rounded-xl border border-[var(--w-jet-line)] bg-white/5 px-2.5 font-mono text-xs font-medium text-[var(--w-jet-ink)] transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40 sm:h-9"
                    >
                      <span className="tabular-nums">+5s</span>
                      <RotateCw className="h-3.5 w-3.5" strokeWidth={1.7} />
                    </button>
                  </div>

                  <div className="font-mono tabular-nums text-xs font-medium text-[var(--w-jet-ink)]">
                    {formatAudioTime(labCurrentTime)} /{" "}
                    {formatAudioTime(labDuration)}
                  </div>
                </div>

                <input
                  type="range"
                  min={0}
                  max={labDuration > 0 ? labDuration : 100}
                  step={0.1}
                  value={
                    labDuration > 0
                      ? Math.min(labCurrentTime, labDuration)
                      : 0
                  }
                  disabled={!labObjectUrl || labDuration <= 0}
                  onChange={(e) => handleLabSeek(Number(e.target.value))}
                  aria-label="Thanh tua tệp âm thanh cá nhân"
                  className="h-1.5 w-full cursor-pointer accent-[var(--w-jet-accent)]"
                />

                {/* Speed Pills 0.5x - 1.5x */}
                <div className="flex flex-col gap-1.5 pt-1 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                  <span className="font-mono text-[11px] font-medium bento-muted">
                    Tốc độ phát
                  </span>
                  <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-[var(--w-jet-line)] bg-black/30 p-0.5 no-scrollbar sm:inline-flex sm:flex-wrap">
                    {LAB_SPEED_OPTIONS.map((rate) => {
                      const active = labRate === rate;
                      return (
                        <button
                          key={rate}
                          type="button"
                          aria-pressed={active}
                          onClick={() => handleSetLabRate(rate)}
                          className={`font-mono tabular-nums shrink-0 cursor-pointer rounded-md px-2.5 py-1.5 text-[11px] transition-colors sm:px-2 sm:py-1 ${
                            active
                              ? "bg-[var(--w-jet-accent)] font-semibold text-[#141517]"
                              : "text-[var(--w-jet-muted)] hover:text-[var(--w-jet-ink)]"
                          }`}
                        >
                          {rate}x
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* A-B Loop Panel */}
              <div className="mt-4 rounded-2xl border border-[var(--w-jet-line)] bg-white/[0.04] p-3.5 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--w-jet-ink)]">
                    <Repeat
                      className="h-3.5 w-3.5"
                      strokeWidth={1.7}
                      style={{
                        color: loopEnabled ? "var(--w-jet-accent)" : undefined,
                      }}
                    />
                    <span>Lặp đoạn A–B</span>
                  </div>

                  <div className="font-mono tabular-nums text-xs bento-muted">
                    A:{" "}
                    <span
                      className="font-semibold"
                      style={{
                        color: loopEnabled
                          ? "var(--w-jet-accent)"
                          : "var(--w-jet-ink)",
                      }}
                    >
                      {loopStartSec !== null
                        ? formatAudioTime(loopStartSec)
                        : "--:--"}
                    </span>
                    {" · "}
                    B:{" "}
                    <span
                      className="font-semibold"
                      style={{
                        color: loopEnabled
                          ? "var(--w-jet-accent)"
                          : "var(--w-jet-ink)",
                      }}
                    >
                      {loopEndSec !== null
                        ? formatAudioTime(loopEndSec)
                        : "--:--"}
                    </span>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                  <button
                    type="button"
                    disabled={!labObjectUrl}
                    onClick={handleSetPointA}
                    className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl border border-[var(--w-jet-line)] bg-white/5 px-3 font-mono text-xs font-medium text-[var(--w-jet-ink)] transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40 sm:h-9"
                  >
                    Đặt điểm A
                  </button>
                  <button
                    type="button"
                    disabled={!labObjectUrl}
                    onClick={handleSetPointB}
                    className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl border border-[var(--w-jet-line)] bg-white/5 px-3 font-mono text-xs font-medium text-[var(--w-jet-ink)] transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40 sm:h-9"
                  >
                    Đặt điểm B
                  </button>
                  <button
                    type="button"
                    disabled={!labObjectUrl}
                    aria-pressed={loopEnabled}
                    onClick={handleToggleLoop}
                    className={`inline-flex h-10 cursor-pointer items-center justify-center rounded-xl border px-3 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 ${
                      loopEnabled
                        ? "border-[var(--w-jet-accent)] bg-[var(--w-jet-accent)] font-semibold text-[#141517]"
                        : "border-[var(--w-jet-line)] bg-white/5 font-medium text-[var(--w-jet-ink)] hover:bg-white/10"
                    }`}
                  >
                    {loopEnabled ? "Đang lặp A–B" : "Bật lặp A–B"}
                  </button>
                  {(loopStartSec !== null || loopEndSec !== null) && (
                    <button
                      type="button"
                      onClick={handleClearLoop}
                      className="inline-flex h-10 cursor-pointer items-center justify-center rounded-xl px-2.5 text-xs font-medium text-[var(--w-jet-muted)] transition-colors hover:bg-white/5 hover:text-[var(--w-jet-ink)] sm:h-9"
                    >
                      Xóa A–B
                    </button>
                  )}
                </div>

                {loopError && (
                  <p className="mt-2.5 text-xs text-[#fca5a5]">
                    {loopError}
                  </p>
                )}
              </div>
            </div>

            {/* Local D:\TOEIC Part 1 Photo Deck + ETS Interactive Answer Sheet */}
            <LocalToeicLabPanel />
          </div>

          {/* Dictation Notes & Saved Sessions Column */}
          <div className="space-y-4">
            <form
              onSubmit={handleSaveDictationSession}
              className="ui-card space-y-3 p-3.5 sm:p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text)]">
                    Ghi chú chép chính tả
                  </h2>
                  <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                    Chỉ lưu phần chữ để xem lại trên nhiều thiết bị.
                  </p>
                </div>
                {editingSessionId && (
                  <button
                    type="button"
                    onClick={handleStartNewDictationNote}
                    className="ui-btn-ghost h-7 px-2 text-xs"
                  >
                    Tạo bản mới
                  </button>
                )}
              </div>

              <div>
                <label
                  htmlFor="mp3-note-title"
                  className="mb-1 block text-xs font-medium text-[var(--text)]"
                >
                  Tiêu đề phiên luyện nghe
                </label>
                <input
                  id="mp3-note-title"
                  type="text"
                  maxLength={MAX_TITLE_LENGTH}
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Ví dụ: Hội thoại đặt phòng Part 3 (00:15 - 00:40)"
                  className="ui-input h-9 px-3 text-xs"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <label
                    htmlFor="mp3-note-body"
                    className="font-medium text-[var(--text)]"
                  >
                    Nội dung ghi chép
                  </label>
                  <span className="tabular-nums text-[11px] text-[var(--text-subtle)]">
                    {noteBody.length.toLocaleString("vi-VN")} /{" "}
                    {MAX_NOTES_LENGTH.toLocaleString("vi-VN")}
                  </span>
                </div>
                <textarea
                  id="mp3-note-body"
                  rows={8}
                  maxLength={MAX_NOTES_LENGTH}
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  placeholder="Chép lại câu nghe được hoặc ghi chú cụm từ dễ nhầm..."
                  className="ui-input min-h-[180px] resize-y px-3 py-2.5 text-xs leading-relaxed"
                />
              </div>

              {noteFormError && (
                <p className="text-xs text-[var(--status-err)]">
                  {noteFormError}
                </p>
              )}
              {noteSavedNotice && (
                <p className="flex items-center gap-1.5 text-xs text-[var(--status-ok)]">
                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>{noteSavedNotice}</span>
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingNote}
                  className="ui-btn-primary h-10 w-full px-4 text-xs sm:h-9 sm:w-auto"
                >
                  {savingNote ? (
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin"
                      strokeWidth={1.7}
                    />
                  ) : (
                    <Save className="h-3.5 w-3.5" strokeWidth={1.7} />
                  )}
                  <span>
                    {editingSessionId ? "Cập nhật ghi chú" : "Lưu ghi chú"}
                  </span>
                </button>
              </div>
            </form>

            {/* Mode B: Collapsible Reference Dictation Grader */}
            <div className="ui-card p-3.5 sm:p-5">
              <button
                type="button"
                aria-expanded={showLabDictation}
                onClick={() => setShowLabDictation((prev) => !prev)}
                className="flex w-full items-center justify-between gap-3 text-left"
              >
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]">
                    <PenLine className="h-4 w-4" strokeWidth={1.7} />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text)]">
                      Chấm chính tả với bản chép mẫu
                    </h3>
                    <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      Dán lời thoại chuẩn để đối chiếu từng từ với phần bạn đã chép ở trên.
                    </p>
                  </div>
                </div>
                {showLabDictation ? (
                  <ChevronUp
                    className="h-4 w-4 shrink-0 text-[var(--text-muted)]"
                    strokeWidth={1.7}
                  />
                ) : (
                  <ChevronDown
                    className="h-4 w-4 shrink-0 text-[var(--text-muted)]"
                    strokeWidth={1.7}
                  />
                )}
              </button>

              {showLabDictation && (
                <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-4">
                  <div>
                    <label
                      htmlFor="mp3-dictation-reference"
                      className="mb-1 block text-xs font-medium text-[var(--text)]"
                    >
                      Bản chép mẫu tiếng Anh
                    </label>
                    <textarea
                      id="mp3-dictation-reference"
                      rows={4}
                      value={labReferenceText}
                      onChange={(e) => setLabReferenceText(e.target.value)}
                      placeholder="Dán đoạn lời thoại tiếng Anh chuẩn để đối chiếu với ghi chú của bạn..."
                      className="ui-input min-h-[104px] resize-y px-3 py-2.5 text-xs leading-relaxed"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {(labDictationResult !== null ||
                      labReferenceText.length > 0) && (
                      <button
                        type="button"
                        onClick={handleResetLabDictation}
                        className="ui-btn-outline h-9 px-3 text-xs sm:h-8"
                      >
                        <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
                        <span>Xóa bản mẫu</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!labReferenceText.trim()}
                      onClick={handleGradeLabDictation}
                      className="ui-btn-primary h-9 px-3.5 text-xs sm:h-8"
                    >
                      <Check className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>Chấm chính tả</span>
                    </button>
                  </div>

                  {labDictationResult && (
                    <DictationResultPanel
                      result={labDictationResult}
                      action={
                        <button
                          type="button"
                          onClick={handleInsertLabDictationIntoNotes}
                          className="ui-btn-outline h-7 px-2.5 text-[11px]"
                        >
                          <Plus className="h-3 w-3" strokeWidth={1.7} />
                          <span>Chèn kết quả vào ghi chú</span>
                        </button>
                      }
                    />
                  )}
                </div>
              )}
            </div>

            {/* Saved Dictation Sessions */}
            <div className="ui-card p-3.5 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-[0.05em] text-[var(--text-subtle)]">
                  Ghi chú đã lưu
                </h3>
                <span className="tabular-nums text-[11px] text-[var(--text-subtle)]">
                  {labSessions.length}
                </span>
              </div>

              {loadingSessions ? (
                <div className="mt-3 flex items-center gap-2 text-xs text-[var(--text-muted)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.7} />
                  <span>Đang tải ghi chú...</span>
                </div>
              ) : labSessions.length === 0 ? (
                <p className="mt-2.5 text-xs text-[var(--text-subtle)]">
                  Chưa có ghi chú chép chính tả nào được lưu.
                </p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {labSessions.map((session) => {
                    const isEditing = editingSessionId === session.id;
                    return (
                      <li
                        key={session.id}
                        className={`rounded-lg border p-3 text-xs ${
                          isEditing
                            ? "border-[var(--border-strong)] bg-[var(--surface-muted)]"
                            : "border-[var(--border)] bg-[var(--surface)]"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => handleLoadDictationSession(session)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <p className="truncate font-medium text-[var(--text)]">
                              {session.title}
                            </p>
                            {session.notes && (
                              <p className="mt-1 line-clamp-2 text-[11px] text-[var(--text-muted)]">
                                {session.notes}
                              </p>
                            )}
                            <p className="mt-1 text-[10px] text-[var(--text-subtle)]">
                              {formatDateTimeVi(session.createdAt)}
                            </p>
                          </button>

                          <button
                            type="button"
                            disabled={deletingSessionId === session.id}
                            onClick={() => void handleDeleteSession(session.id)}
                            aria-label={`Xóa ghi chú ${session.title}`}
                            className="ui-btn-ghost h-7 w-7 shrink-0 p-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
