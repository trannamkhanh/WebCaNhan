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
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  FileText,
  Gauge,
  Headphones,
  History,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Target,
  TrendingUp,
  Volume2,
  XCircle,
} from "lucide-react";
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { useAuth } from "@/components/auth/auth-provider";
import { TOEIC_BASELINE_TEST } from "@/data/toeic-baseline-test";
import { getFirestoreDb, isFirebaseConfigured } from "@/lib/firebase/client";
import {
  DIAGNOSTIC_SKILLS,
  SKILL_LABELS_VI,
  buildFallbackReport,
  getSkillAccuracyPercent,
  gradeDiagnosticTest,
  type GradedDiagnostic,
} from "@/lib/toeic/scoring";
import type {
  DiagnosticQuestion,
  DiagnosticRecord,
  DiagnosticReport,
  DiagnosticSkill,
  DiagnosticSkillScore,
  VocabTier,
} from "@/types/domain";

export interface EvalViewProps {
  onLatestScoreChange?: (score: number | null) => void;
  onJumpToVocab?: (tier: VocabTier) => void;
  onJumpToListening?: () => void;
}

const TARGET_PRESETS: Array<{ value: VocabTier; label: string }> = [
  { value: 450, label: "450" },
  { value: 600, label: "600" },
  { value: 750, label: "750" },
  { value: 900, label: "900+" },
];

const OPTION_LETTERS = ["A", "B", "C", "D"] as const;

function makeDiagnosticId(): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return `diag_${Date.now()}_${rand}`;
}

function clampTargetScore(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 750;
  }
  return Math.max(450, Math.min(990, Math.round(value)));
}

function getTargetLabel(score: number): string {
  return score >= 900 ? "900+" : String(score);
}

function getNearestPresetValue(score: number): VocabTier {
  let best = TARGET_PRESETS[0].value;
  let dist = Math.abs(score - best);
  for (const preset of TARGET_PRESETS) {
    const nextDist = Math.abs(score - preset.value);
    if (nextDist < dist) {
      dist = nextDist;
      best = preset.value;
    }
  }
  return best;
}

function formatDateTimeVi(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return "";
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(epochMs));
  } catch {
    return "";
  }
}

function formatTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function isSkillKey(value: unknown): value is DiagnosticSkill {
  return (
    value === "listening" ||
    value === "grammar" ||
    value === "vocabulary" ||
    value === "reading"
  );
}

function isVocabTier(value: unknown): value is VocabTier {
  return value === 450 || value === 600 || value === 750 || value === 900;
}

function sanitizeStringArray(
  raw: unknown,
  maxItems: number,
  maxLen: number
): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === "string" && item.trim()) {
      out.push(item.trim().slice(0, maxLen));
      if (out.length >= maxItems) break;
    }
  }
  return out;
}

/**
 * Ensures any report written to Firestore conforms strictly to isValidDiagnosticReport rules.
 */
function sanitizeReportForFirestore(
  report: DiagnosticReport
): DiagnosticReport {
  const rawScore =
    typeof report.estimatedScore === "number" &&
    Number.isFinite(report.estimatedScore)
      ? report.estimatedScore
      : 0;
  const safeScore = Math.max(0, Math.min(990, Math.round(rawScore)));
  const overallSummary =
    typeof report.overallSummary === "string" && report.overallSummary.trim()
      ? report.overallSummary.trim().slice(0, 5000)
      : "Đã hoàn thành đánh giá 4 kỹ năng TOEIC.";

  const strengths = sanitizeStringArray(report.strengths, 20, 300);
  const weaknesses = sanitizeStringArray(report.weaknesses, 20, 300);

  const rawPlan = Array.isArray(report.studyPlan) ? report.studyPlan : [];
  const studyPlan = rawPlan.slice(0, 12).map((item, idx) => ({
    week:
      typeof item?.week === "number" && Number.isFinite(item.week)
        ? Math.max(1, Math.min(12, Math.round(item.week)))
        : idx + 1,
    title:
      typeof item?.title === "string" && item.title.trim()
        ? item.title.trim().slice(0, 200)
        : `Tuần ${idx + 1}`,
    focus:
      typeof item?.focus === "string" && item.focus.trim()
        ? item.focus.trim().slice(0, 200)
        : "Tổng hợp",
    dailyMinutes:
      typeof item?.dailyMinutes === "number" && Number.isFinite(item.dailyMinutes)
        ? Math.max(5, Math.min(300, Math.round(item.dailyMinutes)))
        : 30,
    actions: sanitizeStringArray(item?.actions, 8, 300),
  }));

  const recommendedTier: VocabTier = isVocabTier(report.recommendedTier)
    ? report.recommendedTier
    : 600;
  const recommendedFocus: DiagnosticSkill = isSkillKey(report.recommendedFocus)
    ? report.recommendedFocus
    : "listening";

  return {
    estimatedScore: safeScore,
    overallSummary,
    strengths:
      strengths.length > 0
        ? strengths
        : ["Hoàn thành bài đánh giá đủ 4 kỹ năng."],
    weaknesses:
      weaknesses.length > 0
        ? weaknesses
        : ["Tiếp tục duy trì luyện tập đều mỗi ngày."],
    studyPlan,
    recommendedTier,
    recommendedFocus,
  };
}

function normalizeSkillScoreBucket(
  raw: unknown
): DiagnosticSkillScore {
  if (typeof raw !== "object" || raw === null) {
    return { correct: 0, total: 0 };
  }
  const obj = raw as Record<string, unknown>;
  const total =
    typeof obj.total === "number" && Number.isFinite(obj.total)
      ? Math.max(0, Math.min(200, Math.floor(obj.total)))
      : 0;
  const correct =
    typeof obj.correct === "number" && Number.isFinite(obj.correct)
      ? Math.max(0, Math.min(total, Math.floor(obj.correct)))
      : 0;
  return { correct, total };
}

function normalizeDiagnosticSnapshot(
  docId: string,
  raw: Record<string, unknown>
): DiagnosticRecord | null {
  const targetScore = clampTargetScore(
    typeof raw.targetScore === "number" ? raw.targetScore : 750
  );
  const testSource =
    raw.testSource === "generated" ? "generated" : "baseline";
  const estimatedScore =
    typeof raw.estimatedScore === "number" && Number.isFinite(raw.estimatedScore)
      ? Math.max(0, Math.min(990, Math.round(raw.estimatedScore)))
      : 0;

  const rawSkills =
    typeof raw.skillScores === "object" && raw.skillScores !== null
      ? (raw.skillScores as Record<string, unknown>)
      : {};
  const skillScores: Record<DiagnosticSkill, DiagnosticSkillScore> = {
    listening: normalizeSkillScoreBucket(rawSkills.listening),
    grammar: normalizeSkillScoreBucket(rawSkills.grammar),
    vocabulary: normalizeSkillScoreBucket(rawSkills.vocabulary),
    reading: normalizeSkillScoreBucket(rawSkills.reading),
  };

  const inferredTotalQuestions = DIAGNOSTIC_SKILLS.reduce(
    (sum, skill) => sum + skillScores[skill].total,
    0
  );
  const totalQuestions =
    typeof raw.totalQuestions === "number" &&
    Number.isFinite(raw.totalQuestions) &&
    raw.totalQuestions > 0
      ? Math.min(200, Math.floor(raw.totalQuestions))
      : Math.max(1, inferredTotalQuestions);

  const inferredCorrect = DIAGNOSTIC_SKILLS.reduce(
    (sum, skill) => sum + skillScores[skill].correct,
    0
  );
  const totalCorrect =
    typeof raw.totalCorrect === "number" && Number.isFinite(raw.totalCorrect)
      ? Math.max(0, Math.min(totalQuestions, Math.floor(raw.totalCorrect)))
      : Math.min(totalQuestions, inferredCorrect);

  const missedItems: DiagnosticRecord["missedItems"] = [];
  if (Array.isArray(raw.missedItems)) {
    for (const item of raw.missedItems.slice(0, 50)) {
      if (typeof item !== "object" || item === null) continue;
      const entry = item as Record<string, unknown>;
      if (
        typeof entry.questionId === "string" &&
        isSkillKey(entry.skill) &&
        typeof entry.subtopic === "string"
      ) {
        const chosen =
          typeof entry.chosen === "number" &&
          Number.isInteger(entry.chosen) &&
          entry.chosen >= 0 &&
          entry.chosen <= 3
            ? entry.chosen
            : null;
        const correct =
          typeof entry.correct === "number" &&
          Number.isInteger(entry.correct) &&
          entry.correct >= 0 &&
          entry.correct <= 3
            ? entry.correct
            : 0;
        missedItems.push({
          questionId: entry.questionId,
          skill: entry.skill,
          subtopic: entry.subtopic,
          chosen,
          correct,
        });
      }
    }
  }

  let aiReport: DiagnosticReport | null = null;
  if (typeof raw.aiReport === "object" && raw.aiReport !== null) {
    const rep = raw.aiReport as Record<string, unknown>;
    if (
      typeof rep.estimatedScore === "number" &&
      typeof rep.overallSummary === "string" &&
      Array.isArray(rep.studyPlan) &&
      isVocabTier(rep.recommendedTier) &&
      isSkillKey(rep.recommendedFocus)
    ) {
      aiReport = sanitizeReportForFirestore(rep as unknown as DiagnosticReport);
    }
  }

  const aiStatus =
    raw.aiStatus === "pending" ||
    raw.aiStatus === "ready" ||
    raw.aiStatus === "failed"
      ? raw.aiStatus
      : "failed";

  const createdAt =
    typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt)
      ? Math.max(0, raw.createdAt)
      : 0;

  return {
    id: docId,
    targetScore,
    testSource,
    estimatedScore,
    skillScores,
    totalCorrect,
    totalQuestions,
    missedItems,
    aiReport,
    aiStatus,
    createdAt,
  };
}

function toGradedDiagnostic(record: DiagnosticRecord): GradedDiagnostic {
  return {
    totalCorrect: record.totalCorrect,
    totalQuestions: record.totalQuestions,
    estimatedScore: record.estimatedScore,
    skillScores: record.skillScores,
    missedItems: record.missedItems,
  };
}

function buildDiagnosticDocPayload(
  record: DiagnosticRecord,
  aiStatus: DiagnosticRecord["aiStatus"],
  aiReport: DiagnosticReport | null
): Record<string, unknown> {
  return {
    id: record.id,
    targetScore: record.targetScore,
    testSource: record.testSource,
    estimatedScore: record.estimatedScore,
    skillScores: record.skillScores,
    totalCorrect: record.totalCorrect,
    totalQuestions: record.totalQuestions,
    missedItems: record.missedItems,
    aiReport,
    aiStatus,
    createdAt: record.createdAt,
  };
}

function isNotFoundFirestoreError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) {
    return false;
  }
  const code =
    "code" in err && typeof (err as { code?: unknown }).code === "string"
      ? (err as { code: string }).code.toLowerCase()
      : "";
  const message =
    "message" in err && typeof (err as { message?: unknown }).message === "string"
      ? (err as { message: string }).message
      : "";
  return (
    code === "not-found" ||
    code === "firestore/not-found" ||
    /not-found|no document to update/i.test(message)
  );
}

function findStrongestAndWeakest(
  skillScores: Record<DiagnosticSkill, DiagnosticSkillScore>
): { strongest: DiagnosticSkill; weakest: DiagnosticSkill } {
  let strongest: DiagnosticSkill = DIAGNOSTIC_SKILLS[0];
  let weakest: DiagnosticSkill = DIAGNOSTIC_SKILLS[0];
  let maxPct = -1;
  let minPct = 101;

  for (const skill of DIAGNOSTIC_SKILLS) {
    const pct = getSkillAccuracyPercent(skillScores[skill]);
    if (pct > maxPct) {
      maxPct = pct;
      strongest = skill;
    }
    if (pct < minPct) {
      minPct = pct;
      weakest = skill;
    }
  }

  return { strongest, weakest };
}

export function EvalView({
  onLatestScoreChange,
  onJumpToVocab,
  onJumpToListening,
}: EvalViewProps) {
  const { user, profile, getIdToken, isDemoMode } = useAuth();
  const mountedRef = useRef(true);
  const onLatestScoreRef = useRef(onLatestScoreChange);

  useEffect(() => {
    onLatestScoreRef.current = onLatestScoreChange;
  }, [onLatestScoreChange]);

  const [targetScore, setTargetScore] = useState<number>(() =>
    clampTargetScore(profile?.toeicTargetScore)
  );
  const hasManualTargetRef = useRef(false);
  const [savingTarget, setSavingTarget] = useState(false);
  const [targetNotice, setTargetNotice] = useState<string | null>(null);

  const [records, setRecords] = useState<DiagnosticRecord[]>([]);
  const [loadingRecords, setLoadingRecords] = useState<boolean>(!isDemoMode);
  const [recordsError, setRecordsError] = useState<string | null>(null);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);

  // Runner state
  const [runnerOpen, setRunnerOpen] = useState(false);
  const [activeTestSource, setActiveTestSource] = useState<
    "baseline" | "generated"
  >("baseline");
  const [activeQuestions, setActiveQuestions] = useState<DiagnosticQuestion[]>(
    []
  );
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [submittingTest, setSubmittingTest] = useState(false);
  const [generatingTest, setGeneratingTest] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Audio & Web Speech playback inside runner
  const runnerAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const [runnerAudioError, setRunnerAudioError] = useState(false);
  const [showRunnerScript, setShowRunnerScript] = useState(false);
  const [speechPlaying, setSpeechPlaying] = useState(false);
  const [speechWarning, setSpeechWarning] = useState<string | null>(null);

  // Retry & Question review state
  const [retryingRecordId, setRetryingRecordId] = useState<string | null>(null);
  const [analysisWarning, setAnalysisWarning] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [sessionQuestionBanks, setSessionQuestionBanks] = useState<
    Record<string, DiagnosticQuestion[]>
  >({});
  const unpersistedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Sync target score from user profile until user explicitly chooses one
  useEffect(() => {
    if (hasManualTargetRef.current) return;
    if (typeof profile?.toeicTargetScore === "number") {
      setTargetScore(clampTargetScore(profile.toeicTargetScore));
    }
  }, [profile?.toeicTargetScore]);

  // Subscribe to Firestore /users/{uid}/toeicDiagnostics
  useEffect(() => {
    if (isDemoMode || !user?.uid || !isFirebaseConfigured()) {
      setLoadingRecords(false);
      setRecordsError(null);
      return;
    }

    setLoadingRecords(true);
    setRecordsError(null);

    const db = getFirestoreDb();
    const diagnosticsQuery = query(
      collection(db, "users", user.uid, "toeicDiagnostics"),
      orderBy("createdAt", "desc")
    );

    const unsub = onSnapshot(
      diagnosticsQuery,
      (snap) => {
        if (!mountedRef.current) return;
        const nextRecords: DiagnosticRecord[] = [];
        for (const docSnap of snap.docs) {
          const parsed = normalizeDiagnosticSnapshot(
            docSnap.id,
            docSnap.data() as Record<string, unknown>
          );
          if (parsed) {
            nextRecords.push(parsed);
          }
        }
        setRecords(nextRecords);
        setSelectedRecordId((prev) => {
          if (prev && nextRecords.some((r) => r.id === prev)) {
            return prev;
          }
          return nextRecords[0]?.id ?? null;
        });
        setLoadingRecords(false);
        setRecordsError(null);
      },
      () => {
        if (!mountedRef.current) return;
        setLoadingRecords(false);
        setRecordsError(
          "Không thể tải lịch sử đánh giá năng lực lúc này. Vui lòng thử lại."
        );
      }
    );

    return () => {
      unsub();
    };
  }, [isDemoMode, user?.uid]);

  // Notify AppShell sidebar badge whenever latest score changes
  useEffect(() => {
    const latest = records[0]?.estimatedScore ?? null;
    onLatestScoreRef.current?.(latest);
  }, [records]);

  // Elapsed timer while test runner is open
  useEffect(() => {
    if (!runnerOpen) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => {
      window.clearInterval(id);
    };
  }, [runnerOpen]);

  const stopAllPlayback = useCallback(() => {
    activeUtteranceRef.current = null;
    if (runnerAudioRef.current) {
      try {
        runnerAudioRef.current.pause();
        runnerAudioRef.current.currentTime = 0;
      } catch {
        // Ignore audio reset errors.
      }
    }
    try {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis?.cancel?.();
      }
    } catch {
      // Ignore synthesis cancel errors.
    }
    setSpeechPlaying(false);
  }, []);

  // Cleanup active playback on unmount or when switching questions
  useEffect(() => {
    return () => {
      stopAllPlayback();
    };
  }, [stopAllPlayback, currentIndex, runnerOpen]);

  const handleSelectTargetScore = useCallback(
    async (nextTier: VocabTier) => {
      hasManualTargetRef.current = true;
      setTargetScore(nextTier);
      setTargetNotice(null);

      if (isDemoMode || !user?.uid || !isFirebaseConfigured()) {
        return;
      }

      setSavingTarget(true);
      try {
        const db = getFirestoreDb();
        await updateDoc(doc(db, "users", user.uid), {
          toeicTargetScore: nextTier,
          updatedAt: Date.now(),
        });
      } catch {
        if (mountedRef.current) {
          setTargetNotice(
            "Đã cập nhật điểm mục tiêu trên phiên hiện tại nhưng chưa đồng bộ được lên hồ sơ."
          );
        }
      } finally {
        if (mountedRef.current) {
          setSavingTarget(false);
        }
      }
    },
    [isDemoMode, user?.uid]
  );

  const startTestSession = useCallback(
    (source: "baseline" | "generated", questions: DiagnosticQuestion[]) => {
      stopAllPlayback();
      setActionError(null);
      setAnalysisWarning(null);
      setActiveTestSource(source);
      setActiveQuestions(questions);
      setCurrentIndex(0);
      setAnswers({});
      setElapsedSeconds(0);
      setRunnerAudioError(false);
      setShowRunnerScript(false);
      setSpeechWarning(null);
      setRunnerOpen(true);
    },
    [stopAllPlayback]
  );

  const handleStartBaselineTest = useCallback(() => {
    startTestSession("baseline", TOEIC_BASELINE_TEST);
  }, [startTestSession]);

  const handleGenerateNewTest = useCallback(async () => {
    setActionError(null);

    if (isDemoMode) {
      setActionError(
        "Tính năng tạo đề mới cần đăng nhập tài khoản để thực hiện. Bạn có thể làm ngay Đề chuẩn ở bên cạnh."
      );
      return;
    }

    setGeneratingTest(true);
    try {
      const idToken = await getIdToken();
      const res = await fetch("/api/toeic/generate-test", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ targetScore }),
      });

      const data = (await res.json().catch(() => null)) as {
        questions?: DiagnosticQuestion[];
        error?: string;
      } | null;

      if (!res.ok || !Array.isArray(data?.questions) || data.questions.length !== 16) {
        const fallbackMsg =
          res.status === 429
            ? "Hệ thống tạo đề đang chạm giới hạn tần suất miễn phí. Bạn có thể làm Đề chuẩn ngay hoặc thử lại sau ít phút."
            : data?.error || "Không thể tạo đề kiểm tra mới lúc này. Bạn có thể làm Đề chuẩn để bắt đầu ngay.";
        if (mountedRef.current) {
          setActionError(fallbackMsg);
        }
        return;
      }

      if (mountedRef.current) {
        startTestSession("generated", data.questions);
      }
    } catch {
      if (mountedRef.current) {
        setActionError(
          "Không thể kết nối máy chủ tạo đề lúc này. Vui lòng thử lại hoặc dùng Đề chuẩn."
        );
      }
    } finally {
      if (mountedRef.current) {
        setGeneratingTest(false);
      }
    }
  }, [getIdToken, isDemoMode, startTestSession, targetScore]);

  const runRemoteAnalysis = useCallback(
    async (
      uid: string,
      recordId: string,
      recordTargetScore: number,
      graded: GradedDiagnostic,
      previousScore: number | null
    ) => {
      const db = getFirestoreDb();
      const docRef = doc(db, "users", uid, "toeicDiagnostics", recordId);

      try {
        const idToken = await getIdToken();
        const res = await fetch("/api/toeic/analyze", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            targetScore: recordTargetScore,
            graded,
            previousScore,
          }),
        });

        const data = (await res.json().catch(() => null)) as {
          report?: DiagnosticReport;
          error?: string;
        } | null;

        if (!res.ok || !data?.report) {
          throw {
            userMessage:
              res.status === 429
                ? "Hệ thống phân tích đang chạm giới hạn tần suất miễn phí. Điểm 4 kỹ năng của bạn đã được lưu nguyên vẹn; hãy bấm Phân tích lại sau ít phút."
                : data?.error ||
                  "Chưa thể hoàn tất phân tích chi tiết lúc này. Điểm bài làm và lộ trình nền tảng vẫn đã được lưu.",
          };
        }

        const cleanReport = sanitizeReportForFirestore(data.report);
        try {
          await updateDoc(docRef, {
            aiStatus: "ready",
            aiReport: cleanReport,
          });
        } catch {
          throw {
            userMessage:
              "Đã nhận kết quả phân tích nhưng chưa đồng bộ được lên máy chủ lúc này. Điểm 4 kỹ năng vẫn được giữ nguyên; vui lòng bấm Phân tích lại.",
          };
        }

        if (mountedRef.current) {
          setRecords((prev) =>
            prev.map((item) =>
              item.id === recordId
                ? { ...item, aiStatus: "ready", aiReport: cleanReport }
                : item
            )
          );
          setAnalysisWarning(null);
        }
      } catch (err) {
        const message =
          typeof err === "object" &&
          err !== null &&
          "userMessage" in err &&
          typeof (err as { userMessage?: unknown }).userMessage === "string"
            ? (err as { userMessage: string }).userMessage
            : "Chưa thể hoàn tất phân tích chi tiết lúc này. Điểm bài làm và lộ trình nền tảng vẫn đã được lưu.";

        try {
          await updateDoc(docRef, {
            aiStatus: "failed",
            aiReport: null,
          });
        } catch {
          // Keep UI failure state even if status update fails.
        }

        if (mountedRef.current) {
          setRecords((prev) =>
            prev.map((item) =>
              item.id === recordId
                ? { ...item, aiStatus: "failed", aiReport: null }
                : item
            )
          );
          setAnalysisWarning(message);
        }
      }
    },
    [getIdToken]
  );

  const handleSubmitTest = useCallback(async () => {
    if (submittingTest || activeQuestions.length === 0) return;

    stopAllPlayback();
    setSubmittingTest(true);
    setActionError(null);
    setAnalysisWarning(null);

    const graded = gradeDiagnosticTest(activeQuestions, answers);
    const previousScore = records[0]?.estimatedScore ?? null;
    const recordId = makeDiagnosticId();
    const createdAt = Date.now();
    const questionsSnapshot = [...activeQuestions];

    setSessionQuestionBanks((prev) => ({
      ...prev,
      [recordId]: questionsSnapshot,
    }));

    if (isDemoMode || !user?.uid || !isFirebaseConfigured()) {
      const demoReport = sanitizeReportForFirestore(
        buildFallbackReport(graded, targetScore)
      );
      const demoRecord: DiagnosticRecord = {
        id: recordId,
        targetScore,
        testSource: activeTestSource,
        estimatedScore: graded.estimatedScore,
        skillScores: graded.skillScores,
        totalCorrect: graded.totalCorrect,
        totalQuestions: graded.totalQuestions,
        missedItems: graded.missedItems,
        aiReport: demoReport,
        aiStatus: "ready",
        createdAt,
      };
      setRecords((prev) => [demoRecord, ...prev]);
      setSelectedRecordId(recordId);
      setReviewOpen(false);
      setRunnerOpen(false);
      setSubmittingTest(false);
      return;
    }

    const uid = user.uid;
    const pendingRecord: DiagnosticRecord = {
      id: recordId,
      targetScore,
      testSource: activeTestSource,
      estimatedScore: graded.estimatedScore,
      skillScores: graded.skillScores,
      totalCorrect: graded.totalCorrect,
      totalQuestions: graded.totalQuestions,
      missedItems: graded.missedItems,
      aiReport: null,
      aiStatus: "pending",
      createdAt,
    };

    try {
      const db = getFirestoreDb();
      const docRef = doc(db, "users", uid, "toeicDiagnostics", recordId);
      // Review Focus #4: ALWAYS persist deterministic scores BEFORE calling /api/toeic/analyze
      await setDoc(
        docRef,
        buildDiagnosticDocPayload(pendingRecord, "pending", null)
      );
      unpersistedIdsRef.current.delete(recordId);
    } catch {
      unpersistedIdsRef.current.add(recordId);
      if (mountedRef.current) {
        const localFailedRecord: DiagnosticRecord = {
          ...pendingRecord,
          aiStatus: "failed",
        };
        setRecords((prev) => [localFailedRecord, ...prev]);
        setSelectedRecordId(recordId);
        setReviewOpen(false);
        setRunnerOpen(false);
        setSubmittingTest(false);
        setAnalysisWarning(
          "Không thể lưu bài làm lên máy chủ lúc này, nhưng điểm 4 kỹ năng vẫn được giữ nguyên trên màn hình."
        );
      }
      return;
    }

    if (mountedRef.current) {
      setRecords((prev) => [
        pendingRecord,
        ...prev.filter((item) => item.id !== recordId),
      ]);
      setSelectedRecordId(recordId);
      setReviewOpen(false);
      setRunnerOpen(false);
      setSubmittingTest(false);
    }

    await runRemoteAnalysis(uid, recordId, targetScore, graded, previousScore);
  }, [
    activeQuestions,
    activeTestSource,
    answers,
    isDemoMode,
    records,
    runRemoteAnalysis,
    stopAllPlayback,
    submittingTest,
    targetScore,
    user?.uid,
  ]);

  const handleRetryAnalyze = useCallback(
    async (record: DiagnosticRecord) => {
      const uid = user?.uid;
      if (
        retryingRecordId ||
        isDemoMode ||
        !uid ||
        !isFirebaseConfigured()
      ) {
        return;
      }

      setRetryingRecordId(record.id);
      setAnalysisWarning(null);

      try {
        const db = getFirestoreDb();
        const docRef = doc(db, "users", uid, "toeicDiagnostics", record.id);

        if (unpersistedIdsRef.current.has(record.id)) {
          await setDoc(
            docRef,
            buildDiagnosticDocPayload(record, "pending", null)
          );
          unpersistedIdsRef.current.delete(record.id);
        } else {
          try {
            await updateDoc(docRef, { aiStatus: "pending" });
          } catch (updateErr) {
            if (isNotFoundFirestoreError(updateErr)) {
              await setDoc(
                docRef,
                buildDiagnosticDocPayload(record, "pending", null)
              );
              unpersistedIdsRef.current.delete(record.id);
            } else {
              throw updateErr;
            }
          }
        }

        if (mountedRef.current) {
          setRecords((prev) =>
            prev.map((item) =>
              item.id === record.id ? { ...item, aiStatus: "pending" } : item
            )
          );
        }

        const idx = records.findIndex((item) => item.id === record.id);
        const previousScore =
          idx >= 0 && idx + 1 < records.length
            ? records[idx + 1].estimatedScore
            : null;

        await runRemoteAnalysis(
          uid,
          record.id,
          record.targetScore,
          toGradedDiagnostic(record),
          previousScore
        );
      } catch {
        if (mountedRef.current) {
          setRecords((prev) =>
            prev.map((item) =>
              item.id === record.id ? { ...item, aiStatus: "failed" } : item
            )
          );
          setAnalysisWarning(
            "Không thể đồng bộ trạng thái bài làm lúc này. Điểm 4 kỹ năng vẫn được giữ nguyên; vui lòng kiểm tra kết nối và bấm Phân tích lại."
          );
        }
      } finally {
        if (mountedRef.current) {
          setRetryingRecordId(null);
        }
      }
    },
    [isDemoMode, records, retryingRecordId, runRemoteAnalysis, user?.uid]
  );

  const handlePlaySpeechScript = useCallback(
    (script: string) => {
      setSpeechWarning(null);
      if (
        typeof window === "undefined" ||
        !("speechSynthesis" in window) ||
        typeof SpeechSynthesisUtterance === "undefined"
      ) {
        setSpeechWarning(
          "Trình duyệt chưa hỗ trợ đọc giọng nói tự động. Bạn hãy dùng lời thoại bên dưới để làm câu hỏi."
        );
        setShowRunnerScript(true);
        return;
      }

      try {
        const synth = window.speechSynthesis;
        if (speechPlaying) {
          activeUtteranceRef.current = null;
          synth.cancel();
          setSpeechPlaying(false);
          return;
        }

        const voices =
          typeof synth.getVoices === "function" ? synth.getVoices() : [];
        activeUtteranceRef.current = null;
        synth.cancel();

        const utterance = new SpeechSynthesisUtterance(script);
        activeUtteranceRef.current = utterance;
        utterance.lang = "en-US";
        utterance.rate = 0.95;
        const enVoice = voices.find((v) =>
          v.lang?.toLowerCase().startsWith("en")
        );
        if (enVoice) {
          utterance.voice = enVoice;
        }

        utterance.onend = () => {
          if (activeUtteranceRef.current === utterance) {
            activeUtteranceRef.current = null;
            if (mountedRef.current) setSpeechPlaying(false);
          }
        };
        utterance.onerror = (event) => {
          const errorCode = (event as SpeechSynthesisErrorEvent | undefined)
            ?.error;
          if (errorCode === "canceled" || errorCode === "interrupted") {
            if (activeUtteranceRef.current === utterance) {
              activeUtteranceRef.current = null;
              if (mountedRef.current) setSpeechPlaying(false);
            }
            return;
          }
          if (activeUtteranceRef.current === utterance) {
            activeUtteranceRef.current = null;
          }
          if (mountedRef.current) {
            setSpeechPlaying(false);
            setSpeechWarning(
              "Không thể phát giọng nói trên trình duyệt này. Bạn có thể xem lời thoại bên dưới."
            );
            setShowRunnerScript(true);
          }
        };

        setSpeechPlaying(true);
        synth.speak(utterance);
      } catch {
        activeUtteranceRef.current = null;
        setSpeechPlaying(false);
        setSpeechWarning(
          "Không thể phát giọng nói trên trình duyệt này. Bạn có thể xem lời thoại bên dưới."
        );
        setShowRunnerScript(true);
      }
    },
    [speechPlaying]
  );

  const activeRecord = useMemo(() => {
    if (records.length === 0) return null;
    if (selectedRecordId) {
      const found = records.find((r) => r.id === selectedRecordId);
      if (found) return found;
    }
    return records[0];
  }, [records, selectedRecordId]);

  const activeRecordIndex = useMemo(() => {
    if (!activeRecord) return -1;
    return records.findIndex((r) => r.id === activeRecord.id);
  }, [activeRecord, records]);

  const previousComparableRecord = useMemo(() => {
    if (activeRecordIndex < 0 || activeRecordIndex + 1 >= records.length) {
      return null;
    }
    return records[activeRecordIndex + 1];
  }, [activeRecordIndex, records]);

  const displayReport = useMemo<DiagnosticReport | null>(() => {
    if (!activeRecord) return null;
    if (activeRecord.aiReport) {
      return activeRecord.aiReport;
    }
    return buildFallbackReport(
      toGradedDiagnostic(activeRecord),
      activeRecord.targetScore
    );
  }, [activeRecord]);

  const activeQuestionBank = useMemo<DiagnosticQuestion[] | null>(() => {
    if (!activeRecord) return null;
    if (sessionQuestionBanks[activeRecord.id]) {
      return sessionQuestionBanks[activeRecord.id];
    }
    if (activeRecord.testSource === "baseline") {
      return TOEIC_BASELINE_TEST;
    }
    return null;
  }, [activeRecord, sessionQuestionBanks]);

  // --- Distraction-Free 16-Question Runner ---
  if (runnerOpen && activeQuestions.length > 0) {
    const question = activeQuestions[currentIndex] ?? activeQuestions[0];
    const answeredCount = activeQuestions.reduce(
      (count, q) => (typeof answers[q.id] === "number" ? count + 1 : count),
      0
    );
    const selectedChoice = answers[question.id];
    const isLastQuestion = currentIndex === activeQuestions.length - 1;

    return (
      <section className="space-y-4">
        <div className="ui-card flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1 text-xs font-medium text-[var(--text)]">
              {activeTestSource === "baseline" ? "Đề chuẩn" : "Đề tạo mới"}
            </span>
            <span className="tabular-nums text-sm font-medium text-[var(--text)]">
              Câu {currentIndex + 1}/{activeQuestions.length}
            </span>
            <span className="tabular-nums text-xs text-[var(--text-muted)]">
              Đã chọn {answeredCount}/{activeQuestions.length}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="tabular-nums inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1 text-xs font-medium text-[var(--text-muted)]">
              <Clock className="h-3.5 w-3.5" strokeWidth={1.7} />
              {formatTimer(elapsedSeconds)}
            </span>
            <button
              type="button"
              onClick={() => {
                stopAllPlayback();
                setRunnerOpen(false);
              }}
              className="ui-btn-outline h-8 px-3 text-xs"
            >
              Thoát bài làm
            </button>
          </div>
        </div>

        {/* Question Navigator */}
        <div className="ui-card p-3.5">
          <div
            className="grid grid-cols-8 gap-1.5 sm:grid-cols-16"
            role="navigation"
            aria-label="Điều hướng 16 câu hỏi"
          >
            {activeQuestions.map((q, idx) => {
              const isCurrent = idx === currentIndex;
              const isAnswered = typeof answers[q.id] === "number";
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => {
                    setCurrentIndex(idx);
                    setRunnerAudioError(false);
                    setShowRunnerScript(false);
                    setSpeechWarning(null);
                  }}
                  aria-current={isCurrent ? "step" : undefined}
                  aria-label={`Câu ${idx + 1} — ${SKILL_LABELS_VI[q.skill]}`}
                  className={`tabular-nums h-8 rounded-md border text-xs font-medium transition-colors ${
                    isCurrent
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                      : isAnswered
                        ? "border-[var(--border-strong)] bg-[var(--surface-muted)] text-[var(--text)]"
                        : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Question Card */}
        <div className="ui-card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 text-xs font-medium text-[var(--text)]">
                {SKILL_LABELS_VI[question.skill]}
              </span>
              <span className="text-xs text-[var(--text-subtle)]">
                {question.subtopic}
              </span>
            </div>
          </div>

          {/* Listening Audio Section */}
          {question.skill === "listening" && (
            <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-4">
              {question.audioUrl ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-[var(--text)]">
                    <Headphones className="h-4 w-4" strokeWidth={1.7} />
                    <span>Nghe đoạn hội thoại / câu hỏi mẫu</span>
                  </div>
                  <audio
                    ref={runnerAudioRef}
                    key={question.id}
                    controls
                    preload="metadata"
                    src={question.audioUrl}
                    onError={() => {
                      setRunnerAudioError(true);
                      setShowRunnerScript(true);
                    }}
                    className="w-full"
                  />
                  {runnerAudioError && (
                    <p className="text-xs text-[var(--status-warn)]" role="alert">
                      Không tải được tệp âm thanh. Bạn có thể đọc lời thoại bên
                      dưới để hoàn thành câu hỏi.
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-medium text-[var(--text)]">
                      <Volume2 className="h-4 w-4" strokeWidth={1.7} />
                      <span>Nghe đoạn đọc bằng giọng trình duyệt</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handlePlaySpeechScript(question.audioScript ?? "")
                        }
                        className="ui-btn-outline h-8 px-3 text-xs"
                      >
                        {speechPlaying ? (
                          <>
                            <Pause className="h-3.5 w-3.5" strokeWidth={1.7} />
                            <span>Dừng đọc</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5" strokeWidth={1.7} />
                            <span>Phát đoạn nghe</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowRunnerScript((prev) => !prev)}
                        className="ui-btn-ghost h-8 px-2.5 text-xs"
                      >
                        {showRunnerScript ? "Ẩn lời thoại" : "Xem lời thoại"}
                      </button>
                    </div>
                  </div>
                  {speechWarning && (
                    <p className="text-xs text-[var(--status-warn)]" role="alert">
                      {speechWarning}
                    </p>
                  )}
                </div>
              )}

              {(showRunnerScript || (!question.audioUrl && speechWarning)) &&
                question.audioScript && (
                  <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] p-3 text-xs leading-relaxed text-[var(--text-muted)] whitespace-pre-line">
                    {question.audioScript}
                  </div>
                )}
            </div>
          )}

          {/* Reading / Part 6 Passage */}
          {question.passage && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-4">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[var(--text-subtle)]">
                <FileText className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Đoạn văn bản tham khảo</span>
              </div>
              <p className="text-sm leading-relaxed text-[var(--text)] whitespace-pre-line">
                {question.passage}
              </p>
            </div>
          )}

          {/* Question Prompt & Options */}
          <div className="space-y-3">
            <h2 className="text-[15px] font-semibold leading-snug text-[var(--text)]">
              {question.prompt}
            </h2>

            <div className="space-y-2">
              {question.options.map((optText, optIdx) => {
                const isSelected = selectedChoice === optIdx;
                return (
                  <button
                    key={`${question.id}-opt-${optIdx}`}
                    type="button"
                    onClick={() =>
                      setAnswers((prev) => ({
                        ...prev,
                        [question.id]: optIdx,
                      }))
                    }
                    aria-pressed={isSelected}
                    className={`ui-option-hover flex w-full items-start gap-3 px-3.5 py-2.5 text-left text-sm ${
                      isSelected
                        ? "border-[var(--accent)] bg-[var(--surface-muted)] text-[var(--text)]"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    <span
                      className={`tabular-nums mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border text-[11px] font-semibold ${
                        isSelected
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                          : "border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text-muted)]"
                      }`}
                    >
                      {OPTION_LETTERS[optIdx]}
                    </span>
                    <span className="flex-1 leading-relaxed text-[var(--text)]">
                      {optText}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bottom Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => {
                  setCurrentIndex((prev) => Math.max(0, prev - 1));
                  setRunnerAudioError(false);
                  setShowRunnerScript(false);
                  setSpeechWarning(null);
                }}
                className="ui-btn-outline h-9 px-3 text-xs"
              >
                <ChevronLeft className="h-4 w-4" strokeWidth={1.7} />
                <span>Câu trước</span>
              </button>
              <button
                type="button"
                disabled={isLastQuestion}
                onClick={() => {
                  setCurrentIndex((prev) =>
                    Math.min(activeQuestions.length - 1, prev + 1)
                  );
                  setRunnerAudioError(false);
                  setShowRunnerScript(false);
                  setSpeechWarning(null);
                }}
                className="ui-btn-outline h-9 px-3 text-xs"
              >
                <span>Câu tiếp theo</span>
                <ChevronRight className="h-4 w-4" strokeWidth={1.7} />
              </button>
            </div>

            <button
              type="button"
              disabled={submittingTest}
              onClick={() => {
                void handleSubmitTest();
              }}
              className="ui-btn-primary h-9 px-4 text-xs"
            >
              {submittingTest ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.7} />
                  <span>Đang chấm bài...</span>
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Nộp bài & xem kết quả</span>
                </>
              )}
            </button>
          </div>
        </div>
      </section>
    );
  }

  // --- Main Report & Diagnostic Dashboard ---
  const nearestPreset = getNearestPresetValue(targetScore);
  const strengthWeakness = activeRecord
    ? findStrongestAndWeakest(activeRecord.skillScores)
    : null;
  const scoreDelta =
    activeRecord && previousComparableRecord
      ? activeRecord.estimatedScore - previousComparableRecord.estimatedScore
      : null;

  return (
    <section className="space-y-5">
      {/* Header & Target Score Segmented Control */}
      <div className="ui-card space-y-4 p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]">
              <Gauge className="h-5 w-5" strokeWidth={1.7} />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">
                Đánh giá năng lực
              </h1>
              <p className="mt-0.5 text-sm text-[var(--text-muted)]">
                Kiểm tra nhanh 16 câu đủ 4 kỹ năng để đo trình độ hiện tại và
                nhận kế hoạch 4 tuần theo mục tiêu.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleStartBaselineTest}
              disabled={generatingTest}
              className="ui-btn-primary h-9 px-3.5 text-xs"
            >
              <Play className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Làm bài kiểm tra</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void handleGenerateNewTest();
              }}
              disabled={generatingTest}
              className="ui-btn-outline h-9 px-3.5 text-xs"
            >
              {generatingTest ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.7} />
                  <span>Đang tạo đề...</span>
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Tạo đề mới</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Target Score Segmented Control */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-3.5">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-muted)]">
            <Target className="h-4 w-4" strokeWidth={1.7} />
            <span>Mốc điểm mục tiêu</span>
            {savingTarget && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--text-subtle)]" />
            )}
          </div>

          <div
            className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-0.5"
            role="group"
            aria-label="Chọn điểm mục tiêu TOEIC"
          >
            {TARGET_PRESETS.map((preset) => {
              const active = nearestPreset === preset.value;
              return (
                <button
                  key={preset.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    void handleSelectTargetScore(preset.value);
                  }}
                  className={`tabular-nums rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text)]"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {targetNotice && (
          <p className="text-xs text-[var(--status-warn)]">{targetNotice}</p>
        )}
        {actionError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3.5 py-2.5 text-xs text-[var(--status-warn)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.7} />
            <span>{actionError}</span>
          </div>
        )}
        {recordsError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-3.5 py-2.5 text-xs text-[var(--status-err)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.7} />
            <span>{recordsError}</span>
          </div>
        )}
      </div>

      {/* Loading / Empty State */}
      {loadingRecords ? (
        <div className="ui-card flex items-center justify-center gap-2 p-8 text-sm text-[var(--text-muted)]">
          <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
          <span>Đang tải dữ liệu đánh giá...</span>
        </div>
      ) : !activeRecord || !displayReport || !strengthWeakness ? (
        <div className="ui-card space-y-4 p-6">
          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-[var(--text)]">
              Chưa có bài kiểm tra nào
            </h2>
            <p className="text-sm leading-relaxed text-[var(--text-muted)]">
              Hoàn thành Đề chuẩn gồm 16 câu (4 Nghe, 4 Ngữ pháp, 4 Từ vựng, 4
              Đọc hiểu) trong khoảng 12–15 phút để xem band điểm ước lượng và lộ
              trình 4 tuần hướng tới mốc {getTargetLabel(targetScore)}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleStartBaselineTest}
              className="ui-btn-primary h-9 px-4 text-xs"
            >
              <Play className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Bắt đầu Đề chuẩn ngay</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Analysis Status Banner */}
          {activeRecord.aiStatus === "pending" && (
            <div className="ui-card flex items-center gap-2.5 px-4 py-3 text-xs text-[var(--text-muted)]">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" strokeWidth={1.7} />
              <span>
                Đang tổng hợp phân tích điểm mạnh, điểm yếu và lộ trình 4 tuần
                cho bài làm vừa nộp...
              </span>
            </div>
          )}

          {activeRecord.aiStatus === "failed" && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-4 py-3 text-xs text-[var(--status-warn)]"
            >
              <div className="flex items-start gap-2">
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.7}
                />
                <span>
                  {analysisWarning ??
                    "Chưa thể hoàn tất phân tích chi tiết cho lần kiểm tra này. Điểm 4 kỹ năng và kế hoạch nền tảng bên dưới vẫn được giữ nguyên."}
                </span>
              </div>
              {!isDemoMode && (
                <button
                  type="button"
                  disabled={retryingRecordId === activeRecord.id}
                  onClick={() => {
                    void handleRetryAnalyze(activeRecord);
                  }}
                  className="ui-btn-outline h-8 px-3 text-xs"
                >
                  {retryingRecordId === activeRecord.id ? (
                    <>
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        strokeWidth={1.7}
                      />
                      <span>Đang phân tích lại...</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>Phân tích lại</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}

          {/* 4 Monochrome KPI Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="ui-card space-y-1.5 p-4">
              <div className="flex items-center justify-between text-xs text-[var(--text-subtle)]">
                <span>Ước lượng hiện tại</span>
                <TrendingUp className="h-3.5 w-3.5" strokeWidth={1.7} />
              </div>
              <div className="tabular-nums text-2xl font-bold tracking-tight text-[var(--text)]">
                {activeRecord.estimatedScore}
              </div>
              <div className="tabular-nums text-xs text-[var(--text-muted)]">
                {activeRecord.totalCorrect}/{activeRecord.totalQuestions} câu đúng
                {scoreDelta !== null &&
                  ` · ${scoreDelta >= 0 ? `+${scoreDelta}` : scoreDelta} điểm so với lần trước`}
              </div>
            </div>

            <div className="ui-card space-y-1.5 p-4">
              <div className="flex items-center justify-between text-xs text-[var(--text-subtle)]">
                <span>Mục tiêu</span>
                <Target className="h-3.5 w-3.5" strokeWidth={1.7} />
              </div>
              <div className="tabular-nums text-2xl font-bold tracking-tight text-[var(--text)]">
                {getTargetLabel(activeRecord.targetScore)}
              </div>
              <div className="tabular-nums text-xs text-[var(--text-muted)]">
                {activeRecord.targetScore > activeRecord.estimatedScore
                  ? `Còn ${activeRecord.targetScore - activeRecord.estimatedScore} điểm để đạt mục tiêu`
                  : "Đã chạm ngưỡng mục tiêu"}
              </div>
            </div>

            <div className="ui-card space-y-1.5 p-4">
              <div className="flex items-center justify-between text-xs text-[var(--text-subtle)]">
                <span>Mạnh nhất</span>
                <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.7} />
              </div>
              <div className="text-lg font-semibold tracking-tight text-[var(--text)]">
                {SKILL_LABELS_VI[strengthWeakness.strongest]}
              </div>
              <div className="tabular-nums text-xs text-[var(--text-muted)]">
                {activeRecord.skillScores[strengthWeakness.strongest].correct}/
                {activeRecord.skillScores[strengthWeakness.strongest].total} câu (
                {getSkillAccuracyPercent(
                  activeRecord.skillScores[strengthWeakness.strongest]
                )}
                %)
              </div>
            </div>

            <div className="ui-card space-y-1.5 p-4">
              <div className="flex items-center justify-between text-xs text-[var(--text-subtle)]">
                <span>Cần tập trung</span>
                <AlertCircle className="h-3.5 w-3.5" strokeWidth={1.7} />
              </div>
              <div className="text-lg font-semibold tracking-tight text-[var(--text)]">
                {SKILL_LABELS_VI[strengthWeakness.weakest]}
              </div>
              <div className="tabular-nums text-xs text-[var(--text-muted)]">
                {activeRecord.skillScores[strengthWeakness.weakest].correct}/
                {activeRecord.skillScores[strengthWeakness.weakest].total} câu (
                {getSkillAccuracyPercent(
                  activeRecord.skillScores[strengthWeakness.weakest]
                )}
                %)
              </div>
            </div>
          </div>

          {/* 4-Skill Bars & Strengths / Weaknesses */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* 4-Skill Monochrome Horizontal Bar Chart */}
            <div className="ui-card space-y-4 p-5 lg:col-span-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[var(--text)]">
                  Kết quả 4 kỹ năng
                </h2>
                <span className="text-xs text-[var(--text-subtle)]">
                  {activeRecord.testSource === "baseline"
                    ? "Đề chuẩn"
                    : "Đề tạo mới"}
                </span>
              </div>

              <div className="space-y-3.5">
                {DIAGNOSTIC_SKILLS.map((skill) => {
                  const bucket = activeRecord.skillScores[skill];
                  const pct = getSkillAccuracyPercent(bucket);
                  return (
                    <div key={skill} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[var(--text)]">
                          {SKILL_LABELS_VI[skill]}
                        </span>
                        <span className="tabular-nums text-[var(--text-muted)]">
                          {bucket.correct}/{bucket.total} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface-muted)]">
                        <div
                          className="h-full bg-[var(--accent)] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Strengths, Weaknesses & Quick-Jump Actions */}
            <div className="ui-card space-y-4 p-5 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--text)]">
                  Phân tích điểm mạnh & yếu
                </h2>
                <span className="rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                  {activeRecord.aiStatus === "ready"
                    ? "Phân tích chi tiết"
                    : "Gợi ý nền tảng"}
                </span>
              </div>

              <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                {displayReport.overallSummary}
              </p>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3.5">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    Điểm mạnh
                  </div>
                  <ul className="space-y-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
                    {displayReport.strengths.map((item, idx) => (
                      <li key={`str-${idx}`} className="flex items-start gap-2">
                        <CheckCircle2
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text)]"
                          strokeWidth={1.7}
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3.5">
                  <div className="text-xs font-semibold text-[var(--text)]">
                    Cần cải thiện
                  </div>
                  <ul className="space-y-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
                    {displayReport.weaknesses.map((item, idx) => (
                      <li key={`weak-${idx}`} className="flex items-start gap-2">
                        <XCircle
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                          strokeWidth={1.7}
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
                <button
                  type="button"
                  onClick={() => onJumpToVocab?.(displayReport.recommendedTier)}
                  className="ui-btn-outline h-8 px-3 text-xs"
                >
                  <BookOpen className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>
                    Học từ vựng mốc{" "}
                    {displayReport.recommendedTier === 900
                      ? "900+"
                      : displayReport.recommendedTier}{" "}
                    →
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onJumpToListening?.()}
                  className="ui-btn-outline h-8 px-3 text-xs"
                >
                  <Headphones className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Luyện nghe →</span>
                </button>
              </div>
            </div>
          </div>

          {/* 4-Week Study Plan Table */}
          <div className="ui-card space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--text)]">
                Kế hoạch 4 tuần
              </h2>
              <span className="text-xs text-[var(--text-subtle)]">
                Ưu tiên: {SKILL_LABELS_VI[displayReport.recommendedFocus]}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--text-subtle)]">
                    <th className="py-2 pr-4 font-medium">Tuần</th>
                    <th className="py-2 pr-4 font-medium">Trọng tâm</th>
                    <th className="py-2 pr-4 font-medium">Thời lượng</th>
                    <th className="py-2 font-medium">Hoạt động đề xuất</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {displayReport.studyPlan.map((weekItem) => (
                    <tr key={`week-${weekItem.week}`} className="align-top">
                      <td className="tabular-nums py-3 pr-4 font-semibold text-[var(--text)] whitespace-nowrap">
                        Tuần {weekItem.week}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-[var(--text)]">
                          {weekItem.title}
                        </div>
                        <div className="mt-0.5 text-[var(--text-subtle)]">
                          {weekItem.focus}
                        </div>
                      </td>
                      <td className="tabular-nums py-3 pr-4 text-[var(--text-muted)] whitespace-nowrap">
                        {weekItem.dailyMinutes} phút/ngày
                      </td>
                      <td className="py-3">
                        <ul className="space-y-1 text-[var(--text-muted)]">
                          {weekItem.actions.map((action, aIdx) => (
                            <li
                              key={`w-${weekItem.week}-a-${aIdx}`}
                              className="flex items-start gap-1.5"
                            >
                              <ArrowRight
                                className="mt-0.5 h-3 w-3 shrink-0 text-[var(--text-subtle)]"
                                strokeWidth={1.7}
                              />
                              <span>{action}</span>
                            </li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Answer Review Section (available for baseline tests & current-session generated tests) */}
          {activeQuestionBank && (
            <div className="ui-card p-5">
              <button
                type="button"
                onClick={() => setReviewOpen((prev) => !prev)}
                aria-expanded={reviewOpen}
                className="flex w-full items-center justify-between text-left"
              >
                <div>
                  <h2 className="text-sm font-semibold text-[var(--text)]">
                    Xem lại đáp án & giải thích chi tiết
                  </h2>
                  <p className="mt-0.5 text-xs text-[var(--text-subtle)]">
                    Đối chiếu câu đúng, câu sai và phần giải thích từng câu.
                  </p>
                </div>
                {reviewOpen ? (
                  <ChevronUp className="h-4 w-4 text-[var(--text-muted)]" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
                )}
              </button>

              {reviewOpen && (
                <div className="mt-4 space-y-3 border-t border-[var(--border)] pt-4">
                  {activeQuestionBank.map((q, idx) => {
                    const missed = activeRecord.missedItems.find(
                      (m) => m.questionId === q.id
                    );
                    const isCorrect = !missed;
                    return (
                      <div
                        key={`rev-${q.id}`}
                        className="space-y-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--text)]">
                            Câu {idx + 1} · {SKILL_LABELS_VI[q.skill]} —{" "}
                            {q.subtopic}
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 font-medium ${
                              isCorrect
                                ? "bg-[var(--status-ok-bg)] text-[var(--status-ok)]"
                                : "bg-[var(--status-err-bg)] text-[var(--status-err)]"
                            }`}
                          >
                            {isCorrect ? "Đúng" : "Chưa đúng"}
                          </span>
                        </div>
                        <p className="text-[var(--text)]">{q.prompt}</p>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[var(--text-muted)]">
                          <span>
                            Đáp án đúng:{" "}
                            <strong className="text-[var(--text)]">
                              {OPTION_LETTERS[q.correctIndex]}.{" "}
                              {q.options[q.correctIndex]}
                            </strong>
                          </span>
                          {!isCorrect && (
                            <span>
                              Bạn chọn:{" "}
                              {missed.chosen !== null
                                ? `${OPTION_LETTERS[missed.chosen]}. ${q.options[missed.chosen]}`
                                : "Bỏ trống"}
                            </span>
                          )}
                        </div>
                        <p className="text-[var(--text-muted)]">
                          {q.explanationVi}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Test History List */}
          <div className="ui-card space-y-3 p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.7} />
                <h2 className="text-sm font-semibold text-[var(--text)]">
                  Lịch sử kiểm tra
                </h2>
              </div>
              <button
                type="button"
                onClick={handleStartBaselineTest}
                className="ui-btn-ghost h-8 px-2.5 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Làm lại bài mới</span>
              </button>
            </div>

            <div className="divide-y divide-[var(--border)]">
              {records.map((rec, idx) => {
                const isSelected = rec.id === activeRecord.id;
                const older =
                  idx + 1 < records.length ? records[idx + 1] : null;
                const diff = older ? rec.estimatedScore - older.estimatedScore : null;
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => {
                      if (rec.id !== activeRecord.id) {
                        setAnalysisWarning(null);
                      }
                      setSelectedRecordId(rec.id);
                      setReviewOpen(false);
                    }}
                    aria-current={isSelected ? "true" : undefined}
                    className={`ui-row-hover flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-left text-xs ${
                      isSelected
                        ? "bg-[var(--surface-muted)] text-[var(--text)]"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="tabular-nums text-sm font-semibold text-[var(--text)]">
                        {rec.estimatedScore}
                      </span>
                      <span className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px]">
                        {rec.testSource === "baseline"
                          ? "Đề chuẩn"
                          : "Đề tạo mới"}
                      </span>
                      <span className="tabular-nums">
                        {rec.totalCorrect}/{rec.totalQuestions} câu
                      </span>
                      {diff !== null && (
                        <span className="tabular-nums text-[var(--text-subtle)]">
                          ({diff >= 0 ? `+${diff}` : diff})
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5">
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                          rec.aiStatus === "ready"
                            ? "bg-[var(--status-ok-bg)] text-[var(--status-ok)]"
                            : rec.aiStatus === "pending"
                              ? "bg-[var(--surface)] text-[var(--text-muted)]"
                              : "bg-[var(--status-warn-bg)] text-[var(--status-warn)]"
                        }`}
                      >
                        {rec.aiStatus === "ready"
                          ? "Đã phân tích"
                          : rec.aiStatus === "pending"
                            ? "Đang phân tích"
                            : "Chưa phân tích"}
                      </span>
                      <span className="tabular-nums text-[var(--text-subtle)]">
                        {formatDateTimeVi(rec.createdAt)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
