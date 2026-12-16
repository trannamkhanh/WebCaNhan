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
  ArrowRight,
  BarChart3,
  BookOpen,
  BookText,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  FileText,
  Flag,
  Gauge,
  Headphones,
  History,
  ListChecks,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Target,
  TrendingUp,
  Volume2,
  X,
  XCircle,
} from "lucide-react";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { useAuth } from "@/components/auth/auth-provider";
import { ExamNavigator } from "@/components/toeic/exam-navigator";
import { MistakeNotebookPanel } from "@/components/toeic/mistake-notebook-panel";
import { ProgressChartsPanel } from "@/components/toeic/progress-charts-panel";
import { TOEIC_BASELINE_TEST } from "@/data/toeic-baseline-test";
import { getFirestoreDb, isFirebaseConfigured } from "@/lib/firebase/client";
import {
  buildToeicAnalytics,
  getTestSourceLabelVi,
  isFullBandTestSource,
} from "@/lib/toeic/analytics";
import {
  EXAM_MODE_PRESETS,
  computeExamRemainingSeconds,
  formatExamClockMMSS,
  getExamUrgencyLevel,
  type ExamModeKey,
} from "@/lib/toeic/exam-timer";
import {
  buildMistakeFromDiagnosticQuestion,
  buildMistakeId,
  countDueMistakes,
  mergeMistakeLists,
  resolveMistakeLookup,
  upsertMistakesToFirestore,
} from "@/lib/toeic/mistakes";
import {
  DIAGNOSTIC_SKILLS,
  SKILL_LABELS_VI,
  buildFallbackReport,
  getSkillAccuracyPercent,
  gradeDiagnosticTest,
  type GradedDiagnostic,
} from "@/lib/toeic/scoring";
import {
  ACCENT_LABELS_VI,
  TOEIC_ACCENTS,
  createToeicAudioCache,
  speakWithWebSpeechFallback,
  synthesizeOrFallbackSpeech,
  type ToeicAudioCache,
} from "@/lib/toeic/tts-client";
import type {
  DiagnosticQuestion,
  DiagnosticRecord,
  DiagnosticReport,
  DiagnosticSkill,
  DiagnosticSkillScore,
  DiagnosticTestSource,
  MistakeSource,
  MistakeStatus,
  ToeicAccent,
  ToeicMistakeDoc,
  VocabTier,
} from "@/types/domain";

export interface EvalViewProps {
  onLatestScoreChange?: (score: number | null) => void;
  onJumpToVocab?: (tier: VocabTier) => void;
  onJumpToListening?: () => void;
  onJumpToReading?: (subTab?: "grammar" | "part7") => void;
  demoMistakes?: readonly ToeicMistakeDoc[];
  onDemoMistakesChange?: (next: ToeicMistakeDoc[]) => void;
}

type EvalSubTab = "practice" | "mistakes" | "progress";

const TARGET_PRESETS: Array<{ value: VocabTier; label: string }> = [
  { value: 450, label: "450" },
  { value: 600, label: "600" },
  { value: 750, label: "750" },
  { value: 900, label: "900+" },
];

const OPTION_LETTERS = ["A", "B", "C", "D"] as const;
const PLAYBACK_RATES = [0.8, 1.0, 1.2] as const;

/**
 * Seeds two realistic due TOEIC mistakes for Demo Mode preview without touching any baseline or drill IDs.
 */
export function createDemoMistakesSeed(nowMs = Date.now()): ToeicMistakeDoc[] {
  const safeNow = Number.isFinite(nowMs) ? Math.max(0, Math.round(nowMs)) : Date.now();
  return [
    {
      id: "demo_mk_grammar_1",
      source: "diagnostic",
      skill: "grammar",
      subtopic: "Part 5 — Từ loại & Bổ nghĩa danh từ",
      prompt:
        "The regional coordinator distributed the ____ budget breakdown prior to the quarterly review.",
      passage: null,
      audioUrl: null,
      audioScript: null,
      accent: null,
      options: ["revise", "revision", "revised", "revisingly"],
      correctIndex: 2,
      lastChosenIndex: 1,
      explanationVi:
        "Trước cụm danh từ 'budget breakdown' cần phân từ quá khứ dùng như tính từ ('revised' — đã được chỉnh sửa).",
      status: "learning",
      correctStreak: 0,
      wrongCount: 2,
      nextReviewAt: safeNow - 60_000,
      lastReviewedAt: safeNow - 3_600_000,
      createdAt: safeNow - 86_400_000,
      updatedAt: safeNow - 3_600_000,
    },
    {
      id: "demo_mk_reading_1",
      source: "diagnostic",
      skill: "reading",
      subtopic: "Part 7 — Thông báo lịch bảo trì",
      prompt: "Theo thông báo, nhân viên cần hoàn tất việc gì trước 4 giờ chiều thứ Sáu?",
      passage:
        "Notice to Harborview Tenants: Heating ducts on Floors 3 to 6 will undergo inspection on Saturday morning. All departments must unplug portable space heaters and label storage boxes before 4:00 PM on Friday.",
      audioUrl: null,
      audioScript: null,
      accent: null,
      options: [
        "Di chuyển bàn làm việc xuống tầng trệt.",
        "Rút điện máy sưởi cá nhân và dán nhãn thùng lưu trữ.",
        "Nộp danh sách khách đến làm việc cuối tuần.",
        "Tắt toàn bộ hệ thống đèn hành lang tầng ba.",
      ],
      correctIndex: 1,
      lastChosenIndex: 0,
      explanationVi:
        "Thông báo yêu cầu các bộ phận rút phích cắm máy sưởi di động và dán nhãn thùng đồ trước 4:00 PM thứ Sáu.",
      status: "learning",
      correctStreak: 1,
      wrongCount: 1,
      nextReviewAt: safeNow - 30_000,
      lastReviewedAt: safeNow - 7_200_000,
      createdAt: safeNow - 172_800_000,
      updatedAt: safeNow - 7_200_000,
    },
  ];
}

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

function isToeicAccent(value: unknown): value is ToeicAccent {
  return value === "US" || value === "UK" || value === "AU" || value === "CA";
}

function normalizeTestSource(raw: unknown): DiagnosticTestSource {
  if (
    raw === "baseline" ||
    raw === "generated" ||
    raw === "weakness" ||
    raw === "mock_mini" ||
    raw === "mock_half"
  ) {
    return raw;
  }
  return "baseline";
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
  const testSource = normalizeTestSource(raw.testSource);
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

  const timedMode = typeof raw.timedMode === "boolean" ? raw.timedMode : undefined;
  const durationSeconds =
    raw.durationSeconds === null
      ? null
      : typeof raw.durationSeconds === "number" &&
          Number.isFinite(raw.durationSeconds)
        ? Math.max(0, Math.min(7200, Math.round(raw.durationSeconds)))
        : undefined;
  const timeLimitSeconds =
    raw.timeLimitSeconds === null
      ? null
      : typeof raw.timeLimitSeconds === "number" &&
          Number.isFinite(raw.timeLimitSeconds)
        ? Math.max(60, Math.min(7200, Math.round(raw.timeLimitSeconds)))
        : undefined;
  const flaggedCount =
    typeof raw.flaggedCount === "number" && Number.isFinite(raw.flaggedCount)
      ? Math.max(0, Math.min(200, Math.floor(raw.flaggedCount)))
      : undefined;
  const focusSkill =
    raw.focusSkill === null
      ? null
      : isSkillKey(raw.focusSkill)
        ? raw.focusSkill
        : undefined;
  const focusSubtopic =
    raw.focusSubtopic === null
      ? null
      : typeof raw.focusSubtopic === "string"
        ? raw.focusSubtopic.trim().slice(0, 160) || null
        : undefined;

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
    ...(timedMode !== undefined ? { timedMode } : {}),
    ...(durationSeconds !== undefined ? { durationSeconds } : {}),
    ...(timeLimitSeconds !== undefined ? { timeLimitSeconds } : {}),
    ...(flaggedCount !== undefined ? { flaggedCount } : {}),
    ...(focusSkill !== undefined ? { focusSkill } : {}),
    ...(focusSubtopic !== undefined ? { focusSubtopic } : {}),
    createdAt,
  };
}

function normalizeMistakeSnapshot(
  docId: string,
  raw: Record<string, unknown>
): ToeicMistakeDoc | null {
  if (
    typeof raw.prompt !== "string" ||
    !raw.prompt.trim() ||
    !Array.isArray(raw.options) ||
    raw.options.length !== 4
  ) {
    return null;
  }

  const source: MistakeSource =
    raw.source === "listening" ? "listening" : "diagnostic";
  const skill: DiagnosticSkill = isSkillKey(raw.skill)
    ? raw.skill
    : "grammar";
  const status: MistakeStatus =
    raw.status === "mastered" ? "mastered" : "learning";

  const options = raw.options.map((opt) =>
    typeof opt === "string" ? opt.trim().slice(0, 500) : ""
  ) as [string, string, string, string];

  const correctIndex =
    typeof raw.correctIndex === "number" &&
    Number.isInteger(raw.correctIndex) &&
    raw.correctIndex >= 0 &&
    raw.correctIndex <= 3
      ? raw.correctIndex
      : 0;
  const lastChosenIndex =
    typeof raw.lastChosenIndex === "number" &&
    Number.isInteger(raw.lastChosenIndex) &&
    raw.lastChosenIndex >= 0 &&
    raw.lastChosenIndex <= 3
      ? raw.lastChosenIndex
      : null;

  const createdAt =
    typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt)
      ? Math.max(0, raw.createdAt)
      : Date.now();
  const updatedAt =
    typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt)
      ? Math.max(0, raw.updatedAt)
      : createdAt;
  const lastReviewedAt =
    typeof raw.lastReviewedAt === "number" &&
    Number.isFinite(raw.lastReviewedAt)
      ? Math.max(0, raw.lastReviewedAt)
      : updatedAt;
  const nextReviewAt =
    typeof raw.nextReviewAt === "number" && Number.isFinite(raw.nextReviewAt)
      ? Math.max(0, raw.nextReviewAt)
      : updatedAt;

  return {
    id: docId,
    source,
    skill,
    subtopic:
      typeof raw.subtopic === "string" && raw.subtopic.trim()
        ? raw.subtopic.trim().slice(0, 160)
        : "Tổng hợp",
    prompt: raw.prompt.trim().slice(0, 1000),
    passage:
      typeof raw.passage === "string" && raw.passage.trim()
        ? raw.passage.trim().slice(0, 4000)
        : null,
    audioUrl:
      typeof raw.audioUrl === "string" &&
      (raw.audioUrl.startsWith("/audio/") || raw.audioUrl.startsWith("https://"))
        ? raw.audioUrl.slice(0, 500)
        : null,
    audioScript:
      typeof raw.audioScript === "string" && raw.audioScript.trim()
        ? raw.audioScript.trim().slice(0, 3000)
        : null,
    accent: isToeicAccent(raw.accent) ? raw.accent : null,
    options,
    correctIndex,
    lastChosenIndex,
    explanationVi:
      typeof raw.explanationVi === "string" && raw.explanationVi.trim()
        ? raw.explanationVi.trim().slice(0, 1500)
        : "Xem lại đáp án đúng và giải thích trọng tâm câu hỏi.",
    status,
    correctStreak:
      typeof raw.correctStreak === "number" && Number.isFinite(raw.correctStreak)
        ? Math.max(0, Math.min(1000, Math.trunc(raw.correctStreak)))
        : 0,
    wrongCount:
      typeof raw.wrongCount === "number" && Number.isFinite(raw.wrongCount)
        ? Math.max(1, Math.min(1000, Math.trunc(raw.wrongCount)))
        : 1,
    nextReviewAt,
    lastReviewedAt,
    createdAt,
    updatedAt,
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
  const payload: Record<string, unknown> = {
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

  if (typeof record.timedMode === "boolean") {
    payload.timedMode = record.timedMode;
  }
  if (record.durationSeconds !== undefined) {
    payload.durationSeconds =
      record.durationSeconds === null
        ? null
        : Math.max(0, Math.min(7200, Math.round(record.durationSeconds)));
  }
  if (record.timeLimitSeconds !== undefined) {
    payload.timeLimitSeconds =
      record.timeLimitSeconds === null
        ? null
        : Math.max(60, Math.min(7200, Math.round(record.timeLimitSeconds)));
  }
  if (
    typeof record.flaggedCount === "number" &&
    Number.isFinite(record.flaggedCount)
  ) {
    payload.flaggedCount = Math.max(
      0,
      Math.min(200, Math.floor(record.flaggedCount))
    );
  }
  if (record.focusSkill !== undefined) {
    payload.focusSkill =
      record.focusSkill === null || isSkillKey(record.focusSkill)
        ? record.focusSkill
        : null;
  }
  if (record.focusSubtopic !== undefined) {
    payload.focusSubtopic =
      record.focusSubtopic === null
        ? null
        : record.focusSubtopic.trim().slice(0, 160) || null;
  }

  return payload;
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
  const tested = DIAGNOSTIC_SKILLS.filter(
    (skill) => (skillScores[skill]?.total ?? 0) > 0
  );
  const pool = tested.length > 0 ? tested : DIAGNOSTIC_SKILLS;

  let strongest: DiagnosticSkill = pool[0];
  let weakest: DiagnosticSkill = pool[0];
  let maxPct = -1;
  let minPct = 101;

  for (const skill of pool) {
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

function resolveWeaknessSkillFromRecord(rec: DiagnosticRecord): DiagnosticSkill {
  if (rec.focusSkill && isSkillKey(rec.focusSkill)) {
    return rec.focusSkill;
  }
  const tested = DIAGNOSTIC_SKILLS.find(
    (skill) => (rec.skillScores[skill]?.total ?? 0) > 0
  );
  return tested ?? "listening";
}

function ensureUniquePrefixedQuestions(
  questions: readonly DiagnosticQuestion[],
  prefix: string
): DiagnosticQuestion[] {
  const seen = new Set<string>();
  return questions.map((q, idx) => {
    const rawId = q.id.trim() || `q${idx + 1}`;
    let candidate = rawId.startsWith(`${prefix}_`)
      ? rawId
      : `${prefix}_${rawId}`;
    while (seen.has(candidate)) {
      candidate = `${candidate}_${idx + 1}`;
    }
    seen.add(candidate);
    return {
      ...q,
      id: candidate,
    };
  });
}

function isAbortError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { name?: unknown }).name === "AbortError"
  );
}

interface StartSessionOptions {
  timedMode?: boolean;
  timeLimitSeconds?: number | null;
  focusSkill?: DiagnosticSkill | null;
  focusSubtopic?: string | null;
}

export function EvalView({
  onLatestScoreChange,
  onJumpToVocab,
  onJumpToListening,
  onJumpToReading,
  demoMistakes,
  onDemoMistakesChange,
}: EvalViewProps) {
  const { user, profile, getIdToken, isDemoMode } = useAuth();
  const confirmDialogTitleId = useId();
  const mountedRef = useRef(true);
  const onLatestScoreRef = useRef(onLatestScoreChange);

  useEffect(() => {
    onLatestScoreRef.current = onLatestScoreChange;
  }, [onLatestScoreChange]);

  const [activeSubTab, setActiveSubTab] = useState<EvalSubTab>("practice");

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

  // Mistake bank state (live Firestore subscription + Demo Mode seed/prop sync)
  const [liveMistakes, setLiveMistakes] = useState<ToeicMistakeDoc[]>([]);
  const [loadingMistakes, setLoadingMistakes] = useState<boolean>(!isDemoMode);
  const [localDemoMistakes, setLocalDemoMistakes] = useState<ToeicMistakeDoc[]>(
    () => createDemoMistakesSeed()
  );

  const isLocalDemoActive =
    isDemoMode || !user?.uid || !isFirebaseConfigured();
  const activeMistakes: readonly ToeicMistakeDoc[] = isLocalDemoActive
    ? demoMistakes !== undefined
      ? demoMistakes
      : localDemoMistakes
    : liveMistakes;
  const activeMistakesRef = useRef<readonly ToeicMistakeDoc[]>(activeMistakes);
  activeMistakesRef.current = activeMistakes;

  const setDemoMistakesState = useCallback(
    (updater: (prev: readonly ToeicMistakeDoc[]) => ToeicMistakeDoc[]) => {
      const next = updater(activeMistakesRef.current);
      if (onDemoMistakesChange) {
        onDemoMistakesChange(next);
      } else {
        setLocalDemoMistakes(next);
      }
    },
    [onDemoMistakesChange]
  );

  // Launcher configuration state
  const [diagnosticTimedToggle, setDiagnosticTimedToggle] = useState(false);
  const [selectedWeakSkill, setSelectedWeakSkill] =
    useState<DiagnosticSkill>("listening");
  const [selectedWeakSubtopic, setSelectedWeakSubtopic] = useState("");
  const hasManualWeakSkillRef = useRef(false);

  // Generation & Half Mock resilience state
  const [generatingMode, setGeneratingMode] = useState<ExamModeKey | null>(
    null
  );
  const [generationProgress, setGenerationProgress] = useState<string | null>(
    null
  );
  const [retainedBatch1Questions, setRetainedBatch1Questions] = useState<
    DiagnosticQuestion[] | null
  >(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const generationAbortRef = useRef<AbortController | null>(null);

  // Runner state
  const [runnerOpen, setRunnerOpen] = useState(false);
  const [activeTestSource, setActiveTestSource] =
    useState<DiagnosticTestSource>("baseline");
  const [activeQuestions, setActiveQuestions] = useState<DiagnosticQuestion[]>(
    []
  );
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [flaggedIds, setFlaggedIds] = useState<Set<string>>(() => new Set());
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [timedMode, setTimedMode] = useState(false);
  const [timeLimitSeconds, setTimeLimitSeconds] = useState<number | null>(null);
  const [examTargetEndAtMs, setExamTargetEndAtMs] = useState<number | null>(
    null
  );
  const [examStartedAtMs, setExamStartedAtMs] = useState<number>(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [activeFocusSkill, setActiveFocusSkill] =
    useState<DiagnosticSkill | null>(null);
  const [activeFocusSubtopic, setActiveFocusSubtopic] = useState<string | null>(
    null
  );
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [submittingTest, setSubmittingTest] = useState(false);

  useEffect(() => {
    if (!confirmSubmitOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submittingTest) {
        setConfirmSubmitOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [confirmSubmitOpen, submittingTest]);
  const submittingRef = useRef(false);
  const submitSeqRef = useRef(0);
  const autoSubmitHandledRef = useRef(false);

  // Audio & multi-accent TTS playback inside runner
  const runnerAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioCacheRef = useRef<ToeicAudioCache | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const webSpeechCancelRef = useRef<(() => void) | null>(null);
  const audioReqSeqRef = useRef(0);
  const pendingAutoPlayQIdRef = useRef<string | null>(null);

  const [selectedAccentByQId, setSelectedAccentByQId] = useState<
    Record<string, ToeicAccent>
  >({});
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const playbackRateRef = useRef<number>(playbackRate);
  playbackRateRef.current = playbackRate;
  const [synthesizingQuestionId, setSynthesizingQuestionId] = useState<
    string | null
  >(null);
  const [synthesizedAudio, setSynthesizedAudio] = useState<{
    questionId: string;
    url: string;
  } | null>(null);
  const [runnerAudioError, setRunnerAudioError] = useState(false);
  const [showRunnerScript, setShowRunnerScript] = useState(false);
  const [speechPlaying, setSpeechPlaying] = useState(false);
  const [speechWarning, setSpeechWarning] = useState<string | null>(null);
  const [ttsNotice, setTtsNotice] = useState<string | null>(null);

  // Retry & Question review state
  const [retryingRecordId, setRetryingRecordId] = useState<string | null>(null);
  const [analysisWarning, setAnalysisWarning] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [sessionQuestionBanks, setSessionQuestionBanks] = useState<
    Record<string, DiagnosticQuestion[]>
  >({});
  const [deepAnalyzedIds, setDeepAnalyzedIds] = useState<Set<string>>(
    () => new Set()
  );
  const unpersistedIdsRef = useRef<Set<string>>(new Set());

  const getAudioCache = useCallback((): ToeicAudioCache => {
    if (!audioCacheRef.current) {
      audioCacheRef.current = createToeicAudioCache();
    }
    return audioCacheRef.current;
  }, []);

  const runnerAudioRefCallback = useCallback((el: HTMLAudioElement | null) => {
    const prevEl = runnerAudioRef.current;
    if (prevEl && prevEl !== el) {
      try {
        prevEl.pause();
        prevEl.currentTime = 0;
      } catch {
        // Ignore audio reset errors on detach/teardown.
      }
    }
    runnerAudioRef.current = el;
    if (el) {
      try {
        el.playbackRate = playbackRateRef.current;
      } catch {
        // Ignore unsupported rate assignment in test environments.
      }
    }
  }, []);

  const stopAllPlayback = useCallback((revokeCache = false) => {
    audioReqSeqRef.current += 1;
    pendingAutoPlayQIdRef.current = null;

    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (webSpeechCancelRef.current) {
      webSpeechCancelRef.current();
      webSpeechCancelRef.current = null;
    }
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
    if (revokeCache && audioCacheRef.current) {
      audioCacheRef.current.revokeAll();
    }
    if (mountedRef.current) {
      setSynthesizingQuestionId(null);
      setSynthesizedAudio(null);
      setSpeechPlaying(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationAbortRef.current?.abort();
      generationAbortRef.current = null;
      stopAllPlayback(true);
    };
  }, [stopAllPlayback]);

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

  // Subscribe to Firestore /users/{uid}/toeicMistakes (strict single-field orderBy + limit(200), zero composite indexes)
  useEffect(() => {
    if (isDemoMode || !user?.uid || !isFirebaseConfigured()) {
      setLoadingMistakes(false);
      return;
    }

    setLoadingMistakes(true);
    const db = getFirestoreDb();
    const mistakesQuery = query(
      collection(db, "users", user.uid, "toeicMistakes"),
      orderBy("updatedAt", "desc"),
      limit(200)
    );

    const unsub = onSnapshot(
      mistakesQuery,
      (snap) => {
        if (!mountedRef.current) return;
        const nextMistakes: ToeicMistakeDoc[] = [];
        for (const docSnap of snap.docs) {
          const parsed = normalizeMistakeSnapshot(
            docSnap.id,
            docSnap.data() as Record<string, unknown>
          );
          if (parsed) {
            nextMistakes.push(parsed);
          }
        }
        setLiveMistakes(nextMistakes);
        setLoadingMistakes(false);
      },
      () => {
        if (!mountedRef.current) return;
        setLoadingMistakes(false);
      }
    );

    return () => {
      unsub();
    };
  }, [isDemoMode, user?.uid]);

  const analytics = useMemo(
    () => buildToeicAnalytics(records, activeMistakes, targetScore),
    [records, activeMistakes, targetScore]
  );

  const dueMistakesCount = useMemo(
    () => countDueMistakes(activeMistakes, Date.now()),
    [activeMistakes]
  );

  // Auto-select top weak skill/subtopic until the user manually picks one
  useEffect(() => {
    if (hasManualWeakSkillRef.current) return;
    const topWeak = analytics.weakSubtopics[0];
    if (topWeak) {
      setSelectedWeakSkill(topWeak.skill);
      setSelectedWeakSubtopic(topWeak.subtopic);
      return;
    }
    const testedSkills = analytics.skillBreakdown.filter(
      (s) => s.averagePercent !== null
    );
    if (testedSkills.length > 0) {
      const lowest = [...testedSkills].sort(
        (a, b) => (a.averagePercent ?? 0) - (b.averagePercent ?? 0)
      )[0];
      if (lowest) {
        setSelectedWeakSkill(lowest.skill);
        setSelectedWeakSubtopic("");
      }
    }
  }, [analytics.skillBreakdown, analytics.weakSubtopics]);

  // Review Focus #3: Notify AppShell sidebar badge ONLY from 4-skill full-band assessments
  useEffect(() => {
    const latestFullBand = records.find((r) =>
      isFullBandTestSource(r.testSource)
    );
    onLatestScoreRef.current?.(latestFullBand?.estimatedScore ?? null);
  }, [records]);

  // Untimed elapsed timer while test runner is open
  useEffect(() => {
    if (!runnerOpen || timedMode) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => {
      window.clearInterval(id);
    };
  }, [runnerOpen, timedMode]);

  // Apply playbackRate to active audio element
  useEffect(() => {
    if (runnerAudioRef.current) {
      try {
        runnerAudioRef.current.playbackRate = playbackRate;
      } catch {
        // Ignore unsupported rate assignment in test environments
      }
    }
  }, [playbackRate, synthesizedAudio, currentIndex]);

  // Auto-play synthesized audio once <audio> element mounts
  useEffect(() => {
    if (!synthesizedAudio) return;
    if (pendingAutoPlayQIdRef.current !== synthesizedAudio.questionId) return;
    pendingAutoPlayQIdRef.current = null;
    const el = runnerAudioRef.current;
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

  // Pause active audio on question switch (keep session cache until runner exits)
  useEffect(() => {
    return () => {
      stopAllPlayback(false);
    };
  }, [stopAllPlayback, currentIndex]);

  // Revoke session TTS Blob URL cache whenever runner closes
  useEffect(() => {
    if (runnerOpen) return;
    stopAllPlayback(true);
  }, [runnerOpen, stopAllPlayback]);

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
    (
      source: DiagnosticTestSource,
      questions: DiagnosticQuestion[],
      options?: StartSessionOptions
    ) => {
      stopAllPlayback(true);
      submitSeqRef.current += 1;
      submittingRef.current = false;
      setSubmittingTest(false);
      autoSubmitHandledRef.current = false;

      const isTimed = Boolean(options?.timedMode);
      const limitSec =
        isTimed &&
        typeof options?.timeLimitSeconds === "number" &&
        options.timeLimitSeconds > 0
          ? options.timeLimitSeconds
          : null;
      const nowMs = Date.now();

      setActionError(null);
      setAnalysisWarning(null);
      setRetainedBatch1Questions(null);
      setActiveTestSource(source);
      setActiveQuestions(questions);
      setCurrentIndex(0);
      setAnswers({});
      setFlaggedIds(new Set());
      setElapsedSeconds(0);
      setTimedMode(isTimed);
      setTimeLimitSeconds(limitSec);
      setExamStartedAtMs(nowMs);
      setExamTargetEndAtMs(
        isTimed && limitSec !== null ? nowMs + limitSec * 1000 : null
      );
      setRemainingSeconds(limitSec ?? 0);
      setActiveFocusSkill(options?.focusSkill ?? null);
      setActiveFocusSubtopic(options?.focusSubtopic ?? null);
      setConfirmSubmitOpen(false);
      setSelectedAccentByQId({});
      setRunnerAudioError(false);
      setShowRunnerScript(false);
      setSpeechWarning(null);
      setTtsNotice(null);
      setRunnerOpen(true);
    },
    [stopAllPlayback]
  );

  const handleStartBaselineTest = useCallback(() => {
    const preset = EXAM_MODE_PRESETS.diagnostic_16;
    startTestSession("baseline", TOEIC_BASELINE_TEST, {
      timedMode: diagnosticTimedToggle,
      timeLimitSeconds: diagnosticTimedToggle
        ? preset.defaultTimeLimitSeconds
        : null,
    });
  }, [diagnosticTimedToggle, startTestSession]);

  const requestGeneratedQuestions = useCallback(
    async (
      body: {
        targetScore: number;
        mode?: "diagnostic_16" | "weakness_10" | "mock_batch_20";
        focusSkill?: DiagnosticSkill;
        focusSubtopic?: string;
        batchIndex?: 1 | 2;
      },
      expectedCount: number,
      signal: AbortSignal
    ): Promise<
      { ok: true; questions: DiagnosticQuestion[] } | { ok: false; message: string; aborted?: boolean }
    > => {
      try {
        const idToken = await getIdToken();
        const res = await fetch("/api/toeic/generate-test", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify(body),
          signal,
        });

        const data = (await res.json().catch(() => null)) as {
          questions?: DiagnosticQuestion[];
          error?: string;
        } | null;

        if (
          !res.ok ||
          !Array.isArray(data?.questions) ||
          data.questions.length !== expectedCount
        ) {
          const message =
            res.status === 429
              ? "Hệ thống tạo đề đang chạm giới hạn tần suất miễn phí. Bạn có thể làm Đề chuẩn ngay hoặc thử lại sau ít phút."
              : data?.error ||
                "Không thể tạo đề kiểm tra mới lúc này. Bạn có thể làm Đề chuẩn để bắt đầu ngay.";
          return { ok: false, message };
        }

        return { ok: true, questions: data.questions };
      } catch (err) {
        if (isAbortError(err) || signal.aborted) {
          return { ok: false, message: "", aborted: true };
        }
        return {
          ok: false,
          message:
            "Không thể kết nối máy chủ tạo đề lúc này. Vui lòng thử lại hoặc dùng Đề chuẩn.",
        };
      }
    },
    [getIdToken]
  );

  const handleGenerateNewTest = useCallback(async () => {
    setActionError(null);

    if (isDemoMode) {
      setActionError(
        "Tính năng tạo đề mới cần đăng nhập tài khoản để thực hiện. Bạn có thể làm ngay Đề chuẩn ở bên cạnh."
      );
      return;
    }

    generationAbortRef.current?.abort();
    const controller = new AbortController();
    generationAbortRef.current = controller;

    setGeneratingMode("diagnostic_16");
    setGenerationProgress("Đang tạo đề đánh giá 16 câu...");
    try {
      const result = await requestGeneratedQuestions(
        { targetScore },
        16,
        controller.signal
      );
      if (!mountedRef.current || generationAbortRef.current !== controller) {
        return;
      }
      if (!result.ok) {
        if (!result.aborted) {
          setActionError(result.message);
        }
        return;
      }

      const preset = EXAM_MODE_PRESETS.diagnostic_16;
      startTestSession("generated", result.questions, {
        timedMode: diagnosticTimedToggle,
        timeLimitSeconds: diagnosticTimedToggle
          ? preset.defaultTimeLimitSeconds
          : null,
      });
    } finally {
      if (mountedRef.current && generationAbortRef.current === controller) {
        generationAbortRef.current = null;
        setGeneratingMode(null);
        setGenerationProgress(null);
      }
    }
  }, [
    diagnosticTimedToggle,
    isDemoMode,
    requestGeneratedQuestions,
    startTestSession,
    targetScore,
  ]);

  const handleStartWeaknessDrill = useCallback(
    async (skillOverride?: DiagnosticSkill, subtopicOverride?: string) => {
      const targetSkill = skillOverride ?? selectedWeakSkill;
      const trimmedSubtopic = (
        subtopicOverride !== undefined ? subtopicOverride : selectedWeakSubtopic
      ).trim();

      setActionError(null);

      if (isDemoMode) {
        setActionError(
          "Tính năng tạo bài luyện điểm yếu cần đăng nhập tài khoản để thực hiện. Bạn có thể ôn lại các câu sai trong Sổ lỗi sai hoặc làm Đề chuẩn."
        );
        return;
      }

      generationAbortRef.current?.abort();
      const controller = new AbortController();
      generationAbortRef.current = controller;

      setGeneratingMode("weakness_10");
      setGenerationProgress(
        `Đang tạo 10 câu luyện ${SKILL_LABELS_VI[targetSkill]}...`
      );

      try {
        const result = await requestGeneratedQuestions(
          {
            targetScore,
            mode: "weakness_10",
            focusSkill: targetSkill,
            ...(trimmedSubtopic ? { focusSubtopic: trimmedSubtopic } : {}),
          },
          10,
          controller.signal
        );
        if (!mountedRef.current || generationAbortRef.current !== controller) {
          return;
        }
        if (!result.ok) {
          if (!result.aborted) {
            setActionError(result.message);
          }
          return;
        }

        const preset = EXAM_MODE_PRESETS.weakness_10;
        startTestSession("weakness", result.questions, {
          timedMode: preset.timedByDefault,
          timeLimitSeconds: preset.defaultTimeLimitSeconds,
          focusSkill: targetSkill,
          focusSubtopic: trimmedSubtopic || null,
        });
      } finally {
        if (mountedRef.current && generationAbortRef.current === controller) {
          generationAbortRef.current = null;
          setGeneratingMode(null);
          setGenerationProgress(null);
        }
      }
    },
    [
      isDemoMode,
      requestGeneratedQuestions,
      selectedWeakSkill,
      selectedWeakSubtopic,
      startTestSession,
      targetScore,
    ]
  );

  const handleStartMiniMock = useCallback(async () => {
    setActionError(null);

    if (isDemoMode) {
      setActionError(
        "Tính năng tạo đề Mini Mock cần đăng nhập tài khoản để thực hiện. Bạn có thể làm ngay Đề chuẩn 16 câu."
      );
      return;
    }

    generationAbortRef.current?.abort();
    const controller = new AbortController();
    generationAbortRef.current = controller;

    setGeneratingMode("mock_mini");
    setGenerationProgress("Đang tạo Mini Mock 20 câu...");

    try {
      const result = await requestGeneratedQuestions(
        { targetScore, mode: "mock_batch_20", batchIndex: 1 },
        20,
        controller.signal
      );
      if (!mountedRef.current || generationAbortRef.current !== controller) {
        return;
      }
      if (!result.ok) {
        if (!result.aborted) {
          setActionError(result.message);
        }
        return;
      }

      const preset = EXAM_MODE_PRESETS.mock_mini;
      startTestSession(
        "mock_mini",
        ensureUniquePrefixedQuestions(result.questions, "p1"),
        {
          timedMode: preset.timedByDefault,
          timeLimitSeconds: preset.defaultTimeLimitSeconds,
        }
      );
    } finally {
      if (mountedRef.current && generationAbortRef.current === controller) {
        generationAbortRef.current = null;
        setGeneratingMode(null);
        setGenerationProgress(null);
      }
    }
  }, [isDemoMode, requestGeneratedQuestions, startTestSession, targetScore]);

  const handleStartHalfMock = useCallback(async () => {
    setActionError(null);
    setRetainedBatch1Questions(null);

    if (isDemoMode) {
      setActionError(
        "Tính năng tạo đề Half Mock 40 câu cần đăng nhập tài khoản để thực hiện. Bạn có thể làm ngay Đề chuẩn 16 câu."
      );
      return;
    }

    generationAbortRef.current?.abort();
    const controller = new AbortController();
    generationAbortRef.current = controller;

    setGeneratingMode("mock_half");
    setGenerationProgress("Đang tạo phần 1/2 (0 → 20 câu)...");

    try {
      const batch1 = await requestGeneratedQuestions(
        { targetScore, mode: "mock_batch_20", batchIndex: 1 },
        20,
        controller.signal
      );
      if (!mountedRef.current || generationAbortRef.current !== controller) {
        return;
      }
      if (!batch1.ok) {
        if (!batch1.aborted) {
          setActionError(batch1.message);
        }
        return;
      }

      const prefixedBatch1 = ensureUniquePrefixedQuestions(
        batch1.questions,
        "p1"
      );

      setGenerationProgress("Đang tạo phần 2/2 (20 → 40 câu)...");
      const batch2 = await requestGeneratedQuestions(
        { targetScore, mode: "mock_batch_20", batchIndex: 2 },
        20,
        controller.signal
      );
      if (!mountedRef.current || generationAbortRef.current !== controller) {
        return;
      }
      if (!batch2.ok) {
        if (!batch2.aborted) {
          // Retain Batch 1's 20 questions so the user never loses generated work
          setRetainedBatch1Questions(prefixedBatch1);
          setActionError(null);
        }
        return;
      }

      const prefixedBatch2 = ensureUniquePrefixedQuestions(
        batch2.questions,
        "p2"
      );
      const preset = EXAM_MODE_PRESETS.mock_half;
      startTestSession("mock_half", [...prefixedBatch1, ...prefixedBatch2], {
        timedMode: preset.timedByDefault,
        timeLimitSeconds: preset.defaultTimeLimitSeconds,
      });
    } finally {
      if (mountedRef.current && generationAbortRef.current === controller) {
        generationAbortRef.current = null;
        setGeneratingMode(null);
        setGenerationProgress(null);
      }
    }
  }, [isDemoMode, requestGeneratedQuestions, startTestSession, targetScore]);

  const handleCancelGeneration = useCallback(() => {
    generationAbortRef.current?.abort();
    generationAbortRef.current = null;
    setGeneratingMode(null);
    setGenerationProgress(null);
  }, []);

  const handleStartRetainedMiniMock = useCallback(() => {
    if (!retainedBatch1Questions || retainedBatch1Questions.length === 0) {
      return;
    }
    const preset = EXAM_MODE_PRESETS.mock_mini;
    const questions = [...retainedBatch1Questions];
    setRetainedBatch1Questions(null);
    startTestSession("mock_mini", questions, {
      timedMode: preset.timedByDefault,
      timeLimitSeconds: preset.defaultTimeLimitSeconds,
    });
  }, [retainedBatch1Questions, startTestSession]);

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

  const captureDiagnosticMistakes = useCallback(
    async (
      uid: string,
      questionsSnapshot: readonly DiagnosticQuestion[],
      answersSnapshot: Record<string, number>,
      nowMs: number
    ) => {
      try {
        const missedPairs = questionsSnapshot
          .map((question) => {
            const rawChoice = answersSnapshot[question.id];
            const chosenIndex =
              typeof rawChoice === "number" &&
              Number.isInteger(rawChoice) &&
              rawChoice >= 0 &&
              rawChoice <= 3
                ? rawChoice
                : null;
            return { question, chosenIndex };
          })
          .filter(
            ({ question, chosenIndex }) => chosenIndex !== question.correctIndex
          );

        if (missedPairs.length === 0) {
          return;
        }

        const loadedList = activeMistakesRef.current;
        const loadedById = new Map<string, ToeicMistakeDoc>();
        for (const item of loadedList) {
          loadedById.set(item.id, item);
        }

        const db = getFirestoreDb();

        const resolvedDocs = await Promise.all(
          missedPairs.map(async ({ question, chosenIndex }) => {
            const mistakeId = buildMistakeId(
              "diagnostic",
              question.id,
              question.prompt
            );
            const fromMap = loadedById.get(mistakeId);
            if (fromMap) {
              return buildMistakeFromDiagnosticQuestion(
                question,
                chosenIndex,
                fromMap,
                nowMs
              );
            }
            const lookup = await resolveMistakeLookup(mistakeId, () =>
              getDoc(doc(db, "users", uid, "toeicMistakes", mistakeId))
            );
            if (lookup.status === "error") {
              return null;
            }
            return buildMistakeFromDiagnosticQuestion(
              question,
              chosenIndex,
              lookup.status === "found" ? lookup.doc : undefined,
              nowMs
            );
          })
        );

        const built = resolvedDocs.filter(
          (item): item is ToeicMistakeDoc => item !== null
        );
        if (built.length === 0) {
          return;
        }

        await upsertMistakesToFirestore(uid, built);

        if (mountedRef.current) {
          setLiveMistakes((prev) => mergeMistakeLists(prev, built));
        }
      } catch {
        // Non-blocking: mistake capture must never block test scoring or reporting.
      }
    },
    []
  );

  const submitTest = useCallback(async () => {
    if (submittingRef.current || activeQuestions.length === 0) return;

    const submitSeq = ++submitSeqRef.current;
    submittingRef.current = true;
    autoSubmitHandledRef.current = true;
      stopAllPlayback(true);
      setConfirmSubmitOpen(false);
      setSubmittingTest(true);
      setActionError(null);
      setAnalysisWarning(null);

      try {
        const graded = gradeDiagnosticTest(activeQuestions, answers);
        const latestBand = records.find((r) => isFullBandTestSource(r.testSource));
        const previousScore = latestBand?.estimatedScore ?? null;
        const recordId = makeDiagnosticId();
        const createdAt = Date.now();
        const questionsSnapshot = [...activeQuestions];
        const answersSnapshot = { ...answers };
        const isWeakness = activeTestSource === "weakness";

        const rawDurationSeconds = timedMode
          ? Math.max(
              0,
              Math.min(
                timeLimitSeconds ?? 7200,
                Math.round((createdAt - examStartedAtMs) / 1000)
              )
            )
          : Math.max(0, Math.min(7200, elapsedSeconds));

        const resolvedFocusSkill: DiagnosticSkill | null = isWeakness
          ? activeFocusSkill ??
            DIAGNOSTIC_SKILLS.find((s) => graded.skillScores[s].total > 0) ??
            selectedWeakSkill
          : null;
        const resolvedFocusSubtopic: string | null = isWeakness
          ? activeFocusSubtopic
          : null;
        const flaggedCount = flaggedIds.size;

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
            timedMode,
            durationSeconds: rawDurationSeconds,
            timeLimitSeconds: timedMode ? timeLimitSeconds : null,
            flaggedCount,
            ...(isWeakness
              ? {
                  focusSkill: resolvedFocusSkill,
                  focusSubtopic: resolvedFocusSubtopic,
                }
              : {}),
            createdAt,
          };

          // Auto-capture missed questions in Demo Mode
          try {
            const loadedById = new Map<string, ToeicMistakeDoc>();
            for (const item of activeMistakesRef.current) {
              loadedById.set(item.id, item);
            }
            const missedDemo = questionsSnapshot
              .map((question) => {
                const rawChoice = answersSnapshot[question.id];
                const chosenIndex =
                  typeof rawChoice === "number" &&
                  Number.isInteger(rawChoice) &&
                  rawChoice >= 0 &&
                  rawChoice <= 3
                    ? rawChoice
                    : null;
                return { question, chosenIndex };
              })
              .filter(
                ({ question, chosenIndex }) =>
                  chosenIndex !== question.correctIndex
              )
              .map(({ question, chosenIndex }) => {
                const mistakeId = buildMistakeId(
                  "diagnostic",
                  question.id,
                  question.prompt
                );
                return buildMistakeFromDiagnosticQuestion(
                  question,
                  chosenIndex,
                  loadedById.get(mistakeId),
                  createdAt
                );
              });
            if (missedDemo.length > 0) {
              setDemoMistakesState((prev) => mergeMistakeLists(prev, missedDemo));
            }
          } catch {
            // Non-blocking demo mistake capture
          }

          setRecords((prev) => [demoRecord, ...prev]);
          setSelectedRecordId(recordId);
          setReviewOpen(false);
          setRunnerOpen(false);
          return;
        }

        const uid = user.uid;
        const deterministicWeaknessReport = isWeakness
          ? sanitizeReportForFirestore(buildFallbackReport(graded, targetScore))
          : null;

        const baseRecord: DiagnosticRecord = {
          id: recordId,
          targetScore,
          testSource: activeTestSource,
          estimatedScore: graded.estimatedScore,
          skillScores: graded.skillScores,
          totalCorrect: graded.totalCorrect,
          totalQuestions: graded.totalQuestions,
          missedItems: graded.missedItems,
          aiReport: isWeakness ? deterministicWeaknessReport : null,
          aiStatus: isWeakness ? "ready" : "pending",
          ...(timedMode ||
          activeTestSource !== "baseline" ||
          flaggedCount > 0 ||
          rawDurationSeconds > 0
            ? {
                timedMode,
                durationSeconds: rawDurationSeconds,
                timeLimitSeconds: timedMode ? timeLimitSeconds : null,
                flaggedCount,
              }
            : {}),
          ...(isWeakness
            ? {
                focusSkill: resolvedFocusSkill,
                focusSubtopic: resolvedFocusSubtopic,
              }
            : {}),
          createdAt,
        };

        try {
          const db = getFirestoreDb();
          const docRef = doc(db, "users", uid, "toeicDiagnostics", recordId);
          // ALWAYS persist deterministic scores BEFORE calling /api/toeic/analyze
          await setDoc(
            docRef,
            buildDiagnosticDocPayload(
              baseRecord,
              baseRecord.aiStatus,
              baseRecord.aiReport
            )
          );
          unpersistedIdsRef.current.delete(recordId);
        } catch {
          unpersistedIdsRef.current.add(recordId);
          if (mountedRef.current) {
            const localFailedRecord: DiagnosticRecord = {
              ...baseRecord,
              aiStatus: isWeakness ? "ready" : "failed",
            };
            setRecords((prev) => [localFailedRecord, ...prev]);
            setSelectedRecordId(recordId);
            setReviewOpen(false);
            setRunnerOpen(false);
            setAnalysisWarning(
              "Không thể lưu bài làm lên máy chủ lúc này, nhưng điểm 4 kỹ năng vẫn được giữ nguyên trên màn hình."
            );
          }
          return;
        }

        if (mountedRef.current) {
          setRecords((prev) => [
            baseRecord,
            ...prev.filter((item) => item.id !== recordId),
          ]);
          setSelectedRecordId(recordId);
          setReviewOpen(false);
          setRunnerOpen(false);
        }

        // Release runner submit lock immediately after closing the runner, before background analysis.
        if (submitSeqRef.current === submitSeq) {
          submittingRef.current = false;
          if (mountedRef.current) {
            setSubmittingTest(false);
          }
        }

        // Non-blocking auto-capture into Sổ lỗi sai right after DiagnosticRecord save succeeds
        void captureDiagnosticMistakes(
          uid,
          questionsSnapshot,
          answersSnapshot,
          createdAt
        );

        // Weakness 10-Q drills finish immediately with deterministic single-skill summary
        if (isWeakness) {
          return;
        }

        await runRemoteAnalysis(uid, recordId, targetScore, graded, previousScore);
      } finally {
        if (submitSeqRef.current === submitSeq) {
          submittingRef.current = false;
          if (mountedRef.current) {
            setSubmittingTest(false);
          }
        }
      }
    },
    [
      activeFocusSkill,
      activeFocusSubtopic,
      activeQuestions,
      activeTestSource,
      answers,
      captureDiagnosticMistakes,
      elapsedSeconds,
      examStartedAtMs,
      flaggedIds,
      isDemoMode,
      records,
      runRemoteAnalysis,
      selectedWeakSkill,
      setDemoMistakesState,
      stopAllPlayback,
      targetScore,
      timeLimitSeconds,
      timedMode,
      user?.uid,
    ]
  );

  const submitTestRef = useRef(submitTest);
  submitTestRef.current = submitTest;

  // Drift-resistant timed countdown + visibilitychange sync + single-fire auto-submit
  useEffect(() => {
    if (!runnerOpen || !timedMode || examTargetEndAtMs === null) {
      return;
    }

    const syncClock = () => {
      const rem = computeExamRemainingSeconds(examTargetEndAtMs, Date.now());
      setRemainingSeconds(rem);
      if (rem <= 0 && !autoSubmitHandledRef.current) {
        autoSubmitHandledRef.current = true;
        void submitTestRef.current();
      }
    };

    syncClock();
    const intervalId = window.setInterval(syncClock, 500);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        syncClock();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [runnerOpen, timedMode, examTargetEndAtMs]);

  const handleManualSubmitClick = useCallback(() => {
    if (submittingRef.current || activeQuestions.length === 0) return;

    const answeredCount = activeQuestions.reduce(
      (count, q) => (typeof answers[q.id] === "number" ? count + 1 : count),
      0
    );
    const unansweredCount = activeQuestions.length - answeredCount;
    const flaggedCount = flaggedIds.size;

    const needsReviewPrompt =
      flaggedCount > 0 ||
      ((timedMode ||
        activeTestSource === "weakness" ||
        activeTestSource === "mock_mini" ||
        activeTestSource === "mock_half") &&
        unansweredCount > 0);

    if (needsReviewPrompt && !confirmSubmitOpen) {
      setConfirmSubmitOpen(true);
      return;
    }

    void submitTest();
  }, [
    activeQuestions,
    activeTestSource,
    answers,
    confirmSubmitOpen,
    flaggedIds,
    submitTest,
    timedMode,
  ]);

  const navigateToQuestion = useCallback(
    (nextIndex: number) => {
      stopAllPlayback(false);
      setCurrentIndex(nextIndex);
      setRunnerAudioError(false);
      setShowRunnerScript(false);
      setSpeechWarning(null);
      setTtsNotice(null);
      setConfirmSubmitOpen(false);
    },
    [stopAllPlayback]
  );

  const handleReviewRemainingQuestions = useCallback(() => {
    const firstFlagIdx = activeQuestions.findIndex((q) => flaggedIds.has(q.id));
    if (firstFlagIdx >= 0) {
      navigateToQuestion(firstFlagIdx);
      return;
    }
    const firstUnansweredIdx = activeQuestions.findIndex(
      (q) => typeof answers[q.id] !== "number"
    );
    if (firstUnansweredIdx >= 0) {
      navigateToQuestion(firstUnansweredIdx);
      return;
    }
    setConfirmSubmitOpen(false);
  }, [activeQuestions, answers, flaggedIds, navigateToQuestion]);

  const toggleFlagQuestion = useCallback((questionId: string) => {
    setFlaggedIds((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) {
        next.delete(questionId);
      } else {
        next.add(questionId);
      }
      return next;
    });
  }, []);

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
          setDeepAnalyzedIds((prev) => {
            const next = new Set(prev);
            next.add(record.id);
            return next;
          });
        }

        const idx = records.findIndex((item) => item.id === record.id);
        const previousFullBand =
          idx >= 0
            ? records
                .slice(idx + 1)
                .find((item) => isFullBandTestSource(item.testSource))
            : undefined;
        const previousScore = previousFullBand?.estimatedScore ?? null;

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

  const handleSelectAccentForQuestion = useCallback(
    (questionId: string, accent: ToeicAccent) => {
      stopAllPlayback(false);
      setTtsNotice(null);
      setSpeechWarning(null);
      setSelectedAccentByQId((prev) => ({ ...prev, [questionId]: accent }));
    },
    [stopAllPlayback]
  );

  const startWebSpeechFallback = useCallback(
    (script: string, accent: ToeicAccent, reqSeq: number) => {
      if (webSpeechCancelRef.current) {
        webSpeechCancelRef.current();
        webSpeechCancelRef.current = null;
      }
      setSpeechPlaying(true);
      const cancelFn = speakWithWebSpeechFallback(
        script,
        accent,
        playbackRateRef.current,
        {
          onEnd: () => {
            if (mountedRef.current && audioReqSeqRef.current === reqSeq) {
              webSpeechCancelRef.current = null;
              setSpeechPlaying(false);
            }
          },
          onError: (msg) => {
            if (mountedRef.current && audioReqSeqRef.current === reqSeq) {
              webSpeechCancelRef.current = null;
              setSpeechPlaying(false);
              setSpeechWarning(msg);
              setShowRunnerScript(true);
            }
          },
        }
      );
      if (audioReqSeqRef.current === reqSeq && mountedRef.current) {
        webSpeechCancelRef.current = cancelFn;
      }
    },
    []
  );

  const handlePlayQuestionAudio = useCallback(
    async (question: DiagnosticQuestion) => {
      const script = question.audioScript?.trim() ?? "";
      setSpeechWarning(null);
      setTtsNotice(null);

      if (speechPlaying || synthesizingQuestionId === question.id) {
        stopAllPlayback(false);
        return;
      }

      stopAllPlayback(false);

      const hasExplicitOrAssignedAccent =
        Boolean(question.accent) || Boolean(selectedAccentByQId[question.id]);
      const shouldUseNeuralTts =
        hasExplicitOrAssignedAccent || activeTestSource !== "generated";

      const accent: ToeicAccent =
        selectedAccentByQId[question.id] ?? question.accent ?? "US";

      if (!shouldUseNeuralTts) {
        startWebSpeechFallback(script, accent, audioReqSeqRef.current);
        return;
      }

      if (!script) {
        setSpeechWarning(
          "Câu hỏi chưa có lời thoại âm thanh. Vui lòng thử câu tiếp theo."
        );
        return;
      }

      const reqSeq = ++audioReqSeqRef.current;
      const controller = new AbortController();
      ttsAbortRef.current = controller;
      setSynthesizingQuestionId(question.id);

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
        setSynthesizingQuestionId(null);

        if (outcome.mode === "aborted") {
          return;
        }

        if (outcome.mode === "audio_url") {
          pendingAutoPlayQIdRef.current = question.id;
          setSynthesizedAudio({ questionId: question.id, url: outcome.url });
          return;
        }

        if (outcome.fallbackReasonVi) {
          setTtsNotice(outcome.fallbackReasonVi);
        }
        startWebSpeechFallback(script, accent, reqSeq);
      } catch {
        if (!mountedRef.current || audioReqSeqRef.current !== reqSeq) {
          return;
        }
        setSynthesizingQuestionId(null);
        setSpeechWarning(
          "Không thể phát giọng nói lúc này. Bạn có thể xem lời thoại bên dưới."
        );
        setShowRunnerScript(true);
      }
    },
    [
      activeTestSource,
      getAudioCache,
      getIdToken,
      isDemoMode,
      selectedAccentByQId,
      speechPlaying,
      startWebSpeechFallback,
      stopAllPlayback,
      synthesizingQuestionId,
    ]
  );

  // Mistake Notebook persistence handlers
  const handleReviewMistake = useCallback(
    async (updated: ToeicMistakeDoc) => {
      if (isLocalDemoActive || !user?.uid) {
        setDemoMistakesState((prev) => mergeMistakeLists(prev, [updated]));
        return;
      }
      await upsertMistakesToFirestore(user.uid, [updated]);
      if (mountedRef.current) {
        setLiveMistakes((prev) => mergeMistakeLists(prev, [updated]));
      }
    },
    [isLocalDemoActive, setDemoMistakesState, user?.uid]
  );

  const handleDeleteMistake = useCallback(
    async (mistakeId: string) => {
      if (isLocalDemoActive || !user?.uid) {
        setDemoMistakesState((prev) => prev.filter((m) => m.id !== mistakeId));
        return;
      }
      const db = getFirestoreDb();
      await deleteDoc(doc(db, "users", user.uid, "toeicMistakes", mistakeId));
      if (mountedRef.current) {
        setLiveMistakes((prev) => prev.filter((m) => m.id !== mistakeId));
      }
    },
    [isLocalDemoActive, setDemoMistakesState, user?.uid]
  );

  const handleLaunchWeaknessFromSubtab = useCallback(
    (skill: DiagnosticSkill, subtopic: string) => {
      hasManualWeakSkillRef.current = true;
      setSelectedWeakSkill(skill);
      setSelectedWeakSubtopic(subtopic);
      setActiveSubTab("practice");
      void handleStartWeaknessDrill(skill, subtopic);
    },
    [handleStartWeaknessDrill]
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
    if (
      !activeRecord ||
      !isFullBandTestSource(activeRecord.testSource) ||
      activeRecordIndex < 0 ||
      activeRecordIndex + 1 >= records.length
    ) {
      return null;
    }
    return (
      records
        .slice(activeRecordIndex + 1)
        .find((r) => isFullBandTestSource(r.testSource)) ?? null
    );
  }, [activeRecord, activeRecordIndex, records]);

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

  // --- Distraction-Free Active Exam / Drill Runner ---
  if (runnerOpen && activeQuestions.length > 0) {
    const question = activeQuestions[currentIndex] ?? activeQuestions[0];
    const answeredCount = activeQuestions.reduce(
      (count, q) => (typeof answers[q.id] === "number" ? count + 1 : count),
      0
    );
    const unansweredCount = activeQuestions.length - answeredCount;
    const flaggedCount = flaggedIds.size;
    const isCurrentFlagged = flaggedIds.has(question.id);
    const selectedChoice = answers[question.id];
    const isLastQuestion = currentIndex === activeQuestions.length - 1;
    const urgencyLevel = timedMode
      ? getExamUrgencyLevel(remainingSeconds)
      : "normal";

    const activeAccent: ToeicAccent =
      selectedAccentByQId[question.id] ?? question.accent ?? "US";
    const isSynthesizing = synthesizingQuestionId === question.id;
    const activeSynthUrl =
      synthesizedAudio?.questionId === question.id
        ? synthesizedAudio.url
        : null;

    const timerStyle: React.CSSProperties | undefined =
      urgencyLevel === "critical"
        ? {
            backgroundColor: "var(--status-err-bg)",
            borderColor: "var(--status-err-border)",
            color: "var(--status-err)",
          }
        : urgencyLevel === "warning"
          ? {
              backgroundColor: "var(--status-warn-bg)",
              borderColor: "var(--status-warn-border)",
              color: "var(--status-warn)",
            }
          : undefined;

    return (
      <section className="space-y-4">
        <div className="ui-card sticky top-[calc(3.25rem+env(safe-area-inset-top))] z-10 flex items-center justify-between gap-2 p-3 sm:flex-wrap sm:gap-3 sm:p-4 lg:top-14">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2.5">
            <span className="hidden rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1 text-xs font-medium text-[var(--text)] sm:inline-flex">
              {getTestSourceLabelVi(activeTestSource)}
            </span>
            <span className="tabular-nums shrink-0 text-sm font-semibold text-[var(--text)] sm:font-medium">
              Câu {currentIndex + 1}/{activeQuestions.length}
            </span>
            <span className="tabular-nums hidden text-xs text-[var(--text-muted)] sm:inline">
              Đã chọn {answeredCount}/{activeQuestions.length}
            </span>
            {flaggedCount > 0 && (
              <span
                className="tabular-nums inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium sm:px-2"
                style={{
                  backgroundColor: "var(--status-warn-bg)",
                  borderColor: "var(--status-warn-border)",
                  color: "var(--status-warn)",
                }}
              >
                <Flag className="h-3 w-3" strokeWidth={1.65} />
                <span className="hidden sm:inline">Đánh dấu</span>
                <span>{flaggedCount}</span>
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <span
              style={timerStyle}
              className="tabular-nums inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-1 text-xs font-semibold text-[var(--text)] sm:gap-1.5 sm:px-2.5"
            >
              <Clock className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>
                {timedMode
                  ? formatExamClockMMSS(remainingSeconds)
                  : formatTimer(elapsedSeconds)}
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                stopAllPlayback(true);
                setConfirmSubmitOpen(false);
                setRunnerOpen(false);
              }}
              className="ui-btn-outline h-9 px-2.5 text-xs sm:h-8 sm:px-3"
            >
              Thoát bài làm
            </button>
          </div>
        </div>

        {/* Question Navigator with Filter & Flag Status */}
        <ExamNavigator
          questionIds={activeQuestions.map((q) => q.id)}
          currentIndex={currentIndex}
          answers={answers}
          flaggedIds={flaggedIds}
          onSelectIndex={navigateToQuestion}
        />

        {/* Active Question Card */}
        <div className="ui-card space-y-4 p-3.5 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 text-xs font-medium text-[var(--text)]">
                {SKILL_LABELS_VI[question.skill]}
              </span>
              <span className="text-xs text-[var(--text-subtle)]">
                {question.subtopic}
              </span>
            </div>

            <button
              type="button"
              aria-pressed={isCurrentFlagged}
              onClick={() => toggleFlagQuestion(question.id)}
              style={
                isCurrentFlagged
                  ? {
                      backgroundColor: "var(--status-warn-bg)",
                      borderColor: "var(--status-warn-border)",
                      color: "var(--status-warn)",
                    }
                  : undefined
              }
              className="ui-btn-outline h-9 px-2.5 text-xs sm:h-8"
            >
              <Flag className="h-3.5 w-3.5" strokeWidth={1.65} />
              <span>Đánh dấu phân vân</span>
            </button>
          </div>

          {/* Listening Audio Section */}
          {question.skill === "listening" && (
            <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 sm:p-4">
              {question.audioUrl ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-[var(--text)]">
                    <Headphones className="h-4 w-4" strokeWidth={1.7} />
                    <span>Nghe đoạn hội thoại / câu hỏi mẫu</span>
                  </div>
                  <audio
                    ref={runnerAudioRefCallback}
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
                      <span>Nghe đoạn thoại luyện thi</span>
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
                              onClick={() =>
                                handleSelectAccentForQuestion(question.id, acc)
                              }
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
                        void handlePlayQuestionAudio(question);
                      }}
                      className="ui-btn-outline h-8 px-3 text-xs"
                    >
                      {isSynthesizing ? (
                        <>
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            strokeWidth={1.7}
                          />
                          <span>Đang tải giọng đọc...</span>
                        </>
                      ) : speechPlaying ? (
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

                  {activeSynthUrl && (
                    <audio
                      ref={runnerAudioRefCallback}
                      key={`${question.id}:${activeSynthUrl}`}
                      controls
                      src={activeSynthUrl}
                      onLoadedMetadata={(e) => {
                        e.currentTarget.playbackRate = playbackRate;
                      }}
                      onError={() => {
                        const script = question.audioScript?.trim() ?? "";
                        pendingAutoPlayQIdRef.current = null;
                        if (script) {
                          audioCacheRef.current?.delete(activeAccent, script);
                        }
                        setSynthesizedAudio((prev) =>
                          prev?.questionId === question.id &&
                          prev.url === activeSynthUrl
                            ? null
                            : prev
                        );
                        setTtsNotice(
                          "Không thể phát tệp âm thanh vừa tạo, đã chuyển sang giọng trình duyệt dự phòng."
                        );
                        if (script) {
                          const reqSeq = ++audioReqSeqRef.current;
                          startWebSpeechFallback(script, activeAccent, reqSeq);
                        } else {
                          setShowRunnerScript(true);
                        }
                      }}
                      className="w-full"
                    />
                  )}

                  {ttsNotice && (
                    <p className="text-xs text-[var(--status-warn)]">
                      {ttsNotice}
                    </p>
                  )}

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
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 sm:p-4">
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
                    onClick={() => {
                      setAnswers((prev) => ({
                        ...prev,
                        [question.id]: optIdx,
                      }));
                      setConfirmSubmitOpen(false);
                    }}
                    aria-pressed={isSelected}
                    className={`ui-option-hover flex min-h-12 w-full items-start gap-3 px-3.5 py-3 text-left text-sm sm:min-h-0 sm:py-2.5 ${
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

          {/* Pre-submit confirmation modal (bottom-sheet on mobile) */}
          {confirmSubmitOpen && (
            <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
              <div
                className="fixed inset-0 bg-black/45"
                onClick={() => {
                  if (!submittingTest) {
                    setConfirmSubmitOpen(false);
                  }
                }}
                aria-hidden="true"
              />
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby={confirmDialogTitleId}
                className="ui-card relative z-10 max-h-[86dvh] w-full max-w-md overflow-y-auto rounded-t-2xl rounded-b-none border-b-0 pb-safe shadow-lg sm:rounded-[20px] sm:border-b sm:pb-0"
              >
                <div className="space-y-4 p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <h3
                        id={confirmDialogTitleId}
                        className="text-sm font-semibold text-[var(--text)]"
                      >
                        Xác nhận nộp bài
                      </h3>
                      <p className="tabular-nums text-xs leading-relaxed text-[var(--text-muted)]">
                        Còn {unansweredCount} câu chưa chọn · {flaggedCount} câu
                        đánh dấu phân vân. Bạn muốn kiểm tra lại trước khi nộp
                        bài không?
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={submittingTest}
                      onClick={() => setConfirmSubmitOpen(false)}
                      aria-label="Đóng xác nhận nộp bài"
                      className="ui-btn-ghost h-8 w-8 shrink-0 p-0"
                    >
                      <X className="h-4 w-4" strokeWidth={1.7} />
                    </button>
                  </div>

                  <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
                    <button
                      type="button"
                      disabled={submittingTest}
                      onClick={handleReviewRemainingQuestions}
                      className="ui-btn-outline h-10 w-full px-3 text-xs sm:h-9 sm:w-auto"
                    >
                      Rà lại câu đánh dấu / chưa làm
                    </button>
                    <button
                      type="button"
                      disabled={submittingTest}
                      onClick={() => {
                        void submitTest();
                      }}
                      className="ui-btn-primary h-10 w-full px-3.5 text-xs sm:h-9 sm:w-auto"
                    >
                      Nộp bài ngay
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Bottom Controls */}
          <div className="flex flex-col gap-2.5 border-t border-[var(--border)] pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
              <button
                type="button"
                disabled={currentIndex === 0}
                onClick={() => navigateToQuestion(Math.max(0, currentIndex - 1))}
                className="ui-btn-outline h-10 px-3 text-xs sm:h-9"
              >
                <ChevronLeft className="h-4 w-4" strokeWidth={1.7} />
                <span>Câu trước</span>
              </button>
              <button
                type="button"
                disabled={isLastQuestion}
                onClick={() =>
                  navigateToQuestion(
                    Math.min(activeQuestions.length - 1, currentIndex + 1)
                  )
                }
                className="ui-btn-outline h-10 px-3 text-xs sm:h-9"
              >
                <span>Câu tiếp theo</span>
                <ChevronRight className="h-4 w-4" strokeWidth={1.7} />
              </button>
            </div>

            <button
              type="button"
              disabled={submittingTest}
              onClick={handleManualSubmitClick}
              className="ui-btn-primary h-10 w-full px-4 text-xs sm:h-9 sm:w-auto"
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

  // --- Main Report & Integrated Sub-Tab Workspace ---
  const nearestPreset = getNearestPresetValue(targetScore);
  const strengthWeakness = activeRecord
    ? findStrongestAndWeakest(activeRecord.skillScores)
    : null;
  const isWeaknessRecord = activeRecord?.testSource === "weakness";
  const activeWeakSkill = activeRecord
    ? resolveWeaknessSkillFromRecord(activeRecord)
    : "listening";
  const scoreDelta =
    activeRecord && previousComparableRecord
      ? activeRecord.estimatedScore - previousComparableRecord.estimatedScore
      : null;

  return (
    <section className="space-y-5">
      {/* Header, Target Score Control & Sub-Tab Switcher */}
      <div className="bento-tile bento-lavender space-y-4 p-3.5 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--w-lavender-line)] bg-[var(--surface)]/80 text-[var(--w-lavender-ink)]">
              <Gauge className="h-5 w-5" strokeWidth={1.7} />
            </div>
            <div>
              <h1 className="font-editorial text-lg font-semibold tracking-tight text-[var(--w-lavender-ink)]">
                Đánh giá năng lực
              </h1>
              <p className="mt-0.5 text-sm text-[var(--w-lavender-muted)]">
                Đánh giá trình độ 4 kỹ năng, luyện tập điểm yếu có bấm giờ, ôn
                tập sổ lỗi sai và theo dõi tiến bộ theo mục tiêu.
              </p>
            </div>
          </div>

          <div
            className="flex max-w-full gap-1 overflow-x-auto rounded-lg border border-[var(--w-lavender-line)] bg-[var(--surface)]/65 p-1 no-scrollbar sm:inline-grid sm:grid-cols-3"
            role="tablist"
            aria-label="Phân khu đánh giá năng lực TOEIC"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === "practice"}
              onClick={() => setActiveSubTab("practice")}
              className={`inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeSubTab === "practice"
                  ? "bg-[var(--w-lavender-ink)] text-[var(--w-lavender-bg)] shadow-xs"
                  : "text-[var(--w-lavender-muted)] hover:text-[var(--w-lavender-ink)]"
              }`}
            >
              <Play className="h-3.5 w-3.5" strokeWidth={1.65} />
              <span>Luyện & Thi thử</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === "mistakes"}
              onClick={() => setActiveSubTab("mistakes")}
              className={`inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeSubTab === "mistakes"
                  ? "bg-[var(--w-lavender-ink)] text-[var(--w-lavender-bg)] shadow-xs"
                  : "text-[var(--w-lavender-muted)] hover:text-[var(--w-lavender-ink)]"
              }`}
            >
              <ListChecks className="h-3.5 w-3.5" strokeWidth={1.65} />
              <span>Sổ lỗi sai</span>
              {dueMistakesCount > 0 && (
                <span
                  className={`tabular-nums rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                    activeSubTab === "mistakes"
                      ? "bg-[var(--w-lavender-bg)] text-[var(--w-lavender-ink)]"
                      : "border border-[var(--w-lavender-line)] bg-[var(--surface)] text-[var(--text)]"
                  }`}
                >
                  {dueMistakesCount}
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === "progress"}
              onClick={() => setActiveSubTab("progress")}
              className={`inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeSubTab === "progress"
                  ? "bg-[var(--w-lavender-ink)] text-[var(--w-lavender-bg)] shadow-xs"
                  : "text-[var(--w-lavender-muted)] hover:text-[var(--w-lavender-ink)]"
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" strokeWidth={1.65} />
              <span>Tiến bộ</span>
            </button>
          </div>
        </div>

        {/* Target Score Segmented Control */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--w-lavender-line)] pt-3.5">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--w-lavender-muted)]">
            <Target className="h-4 w-4" strokeWidth={1.7} />
            <span>Mốc điểm mục tiêu</span>
            {savingTarget && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--w-lavender-muted)]" />
            )}
          </div>

          <div
            className="inline-flex rounded-lg border border-[var(--w-lavender-line)] bg-[var(--surface)]/65 p-0.5"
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
                      ? "bg-[var(--w-lavender-ink)] text-[var(--w-lavender-bg)] shadow-xs"
                      : "text-[var(--w-lavender-muted)] hover:text-[var(--w-lavender-ink)]"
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

      {/* Sub-tab 2: Mistake Notebook (SRS) */}
      {activeSubTab === "mistakes" && (
        <MistakeNotebookPanel
          mistakes={activeMistakes}
          loading={loadingMistakes}
          isDemoMode={isLocalDemoActive}
          getIdToken={getIdToken}
          onReviewMistake={handleReviewMistake}
          onDeleteMistake={handleDeleteMistake}
          onStartWeaknessDrill={handleLaunchWeaknessFromSubtab}
        />
      )}

      {/* Sub-tab 3: Progress Analytics */}
      {activeSubTab === "progress" && (
        <ProgressChartsPanel
          analytics={analytics}
          targetScore={targetScore}
          onStartWeaknessDrill={handleLaunchWeaknessFromSubtab}
          onStartFirstTest={() => {
            setActiveSubTab("practice");
            handleStartBaselineTest();
          }}
        />
      )}

      {/* Sub-tab 1 (Default): Luyện & Thi thử */}
      {activeSubTab === "practice" && (
        <>
          {/* Generation Progress Banner + Abort */}
          {generatingMode && generationProgress && (
            <div className="ui-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
              <div className="flex items-center gap-2 text-[var(--text)]">
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
                <span>{generationProgress}</span>
              </div>
              <button
                type="button"
                onClick={handleCancelGeneration}
                className="ui-btn-outline h-8 px-3 text-xs"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Hủy</span>
              </button>
            </div>
          )}

          {/* Half Mock Batch 2 Resilience Banner */}
          {retainedBatch1Questions && retainedBatch1Questions.length === 20 && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs"
              style={{
                backgroundColor: "var(--status-warn-bg)",
                borderColor: "var(--status-warn-border)",
                color: "var(--status-warn)",
              }}
            >
              <div className="flex items-start gap-2">
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.7}
                />
                <span>
                  Phần 2 (20 câu cuối) tạm thời gián đoạn, nhưng 20 câu đầu đã
                  được giữ lại nguyên vẹn để bạn làm ngay.
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleStartRetainedMiniMock}
                  className="ui-btn-primary h-8 px-3 text-xs"
                >
                  <Play className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Bắt đầu Mini Mock 20 câu ngay</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRetainedBatch1Questions(null)}
                  className="ui-btn-ghost h-8 px-2 text-xs"
                >
                  Đóng
                </button>
              </div>
            </div>
          )}

          {/* 4-Pillar TOEIC Study Hub Strip */}
          {(onJumpToVocab || onJumpToReading || onJumpToListening) && (
            <div className="ui-card space-y-2.5 p-3.5 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles
                    className="h-4 w-4 text-[var(--text-muted)]"
                    strokeWidth={1.7}
                  />
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    Lộ trình 4 trụ cột ôn thi TOEIC
                  </h2>
                </div>
                <span className="text-[11px] text-[var(--text-subtle)]">
                  Bám sát tài liệu trọng tâm · đồng bộ Sổ lỗi sai
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <button
                  type="button"
                  onClick={() => onJumpToVocab?.(nearestPreset)}
                  className="flex flex-col items-start gap-1 rounded-xl border border-[var(--w-butter-line)] bg-[var(--w-butter-bg)] p-3 text-left transition-colors hover:brightness-[0.98]"
                >
                  <div className="flex w-full items-center justify-between text-[var(--w-butter-ink)]">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                      <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                      1. Từ vựng (300 từ)
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 opacity-70" />
                  </div>
                  <p className="text-[11px] leading-snug text-[var(--w-butter-muted)]">
                    7 bộ chủ đề Email, Quảng cáo, Thông báo & thẻ SRS.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => onJumpToReading?.("grammar")}
                  className="flex flex-col items-start gap-1 rounded-xl border border-[var(--w-lavender-line)] bg-[var(--w-lavender-bg)] p-3 text-left transition-colors hover:brightness-[0.98]"
                >
                  <div className="flex w-full items-center justify-between text-[var(--w-lavender-ink)]">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                      <BookText className="h-3.5 w-3.5" strokeWidth={1.75} />
                      2. Ngữ pháp Part 5–6
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 opacity-70" />
                  </div>
                  <p className="text-[11px] leading-snug text-[var(--w-lavender-muted)]">
                    6 chuyên đề phản xạ 5 giây + 40 câu bẫy thường gặp.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => onJumpToReading?.("part7")}
                  className="flex flex-col items-start gap-1 rounded-xl border border-[var(--w-sky-line)] bg-[var(--w-sky-bg)] p-3 text-left transition-colors hover:brightness-[0.98]"
                >
                  <div className="flex w-full items-center justify-between text-[var(--w-sky-ink)]">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                      <FileText className="h-3.5 w-3.5" strokeWidth={1.75} />
                      3. Đọc hiểu Part 7
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 opacity-70" />
                  </div>
                  <p className="text-[11px] leading-snug text-[var(--w-sky-muted)]">
                    6 cụm đa đoạn song ngữ (30 câu) có soi dẫn chứng.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => onJumpToListening?.()}
                  className="flex flex-col items-start gap-1 rounded-xl border border-[var(--w-forest-line)] bg-[var(--w-forest-bg)] p-3 text-left transition-colors hover:brightness-[0.98]"
                >
                  <div className="flex w-full items-center justify-between text-[var(--w-forest-ink)]">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                      <Headphones className="h-3.5 w-3.5" strokeWidth={1.75} />
                      4. Nghe Part 1–4 & Lab
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 opacity-70" />
                  </div>
                  <p className="text-[11px] leading-snug text-[var(--w-forest-muted)]">
                    16 bài bẫy WH + Phòng Lab nạp MP3 & tranh trên máy.
                  </p>
                </button>
              </div>
            </div>
          )}

          {/* 4 Exam Launchers Grid */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {/* Launcher 1: 16-Q Diagnostic (Baseline + Generated + Optional 12m Timer) */}
            <div className="bento-tile bento-cream flex flex-col justify-between gap-3.5 p-3.5 sm:p-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[var(--w-cream-ink)]">
                    Đánh giá 16 câu (4 kỹ năng)
                  </h2>
                  <button
                    type="button"
                    aria-pressed={diagnosticTimedToggle}
                    onClick={() => setDiagnosticTimedToggle((prev) => !prev)}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      diagnosticTimedToggle
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                        : "border-[var(--w-cream-line)] bg-[var(--surface)]/85 text-[var(--text)] hover:border-[var(--border-strong)] hover:bg-[var(--surface)]"
                    }`}
                  >
                    <Clock className="h-3 w-3" strokeWidth={1.65} />
                    <span>Bấm giờ 12 phút</span>
                  </button>
                </div>
                <p className="text-xs leading-relaxed bento-muted">
                  Kiểm tra cân bằng 4 kỹ năng (Nghe, Ngữ pháp, Từ vựng, Đọc
                  hiểu) để ước lượng band điểm 0–990 và lộ trình 4 tuần.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleStartBaselineTest}
                  disabled={generatingMode !== null}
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
                  disabled={generatingMode !== null}
                  className="ui-btn-outline h-9 border-[var(--w-cream-line)] px-3.5 text-xs"
                >
                  {generatingMode === "diagnostic_16" ? (
                    <>
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        strokeWidth={1.7}
                      />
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

            {/* Launcher 2: Weakness 10-Q Drill (8 min) */}
            <div className="bento-tile bento-peach flex flex-col justify-between gap-3.5 p-3.5 sm:p-4">
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[var(--w-peach-ink)]">
                    Luyện điểm yếu 10 câu (8 phút)
                  </h2>
                  <span className="tabular-nums rounded border border-[var(--w-peach-line)] bg-[var(--surface)]/85 px-2 py-0.5 text-[11px] font-medium text-[var(--text)]">
                    08:00
                  </span>
                </div>

                <div
                  role="group"
                  aria-label="Chọn kỹ năng luyện điểm yếu"
                  className="flex w-full flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar sm:w-auto sm:flex-wrap sm:pb-0"
                >
                  {DIAGNOSTIC_SKILLS.map((skill) => {
                    const active = selectedWeakSkill === skill;
                    return (
                      <button
                        key={skill}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          hasManualWeakSkillRef.current = true;
                          setSelectedWeakSkill(skill);
                          setSelectedWeakSubtopic("");
                        }}
                        className={`shrink-0 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors sm:py-1 ${
                          active
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
                            : "border-[var(--w-peach-line)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--border-strong)]"
                        }`}
                      >
                        {SKILL_LABELS_VI[skill]}
                      </button>
                    );
                  })}
                </div>

                <input
                  type="text"
                  value={selectedWeakSubtopic}
                  onChange={(e) => {
                    hasManualWeakSkillRef.current = true;
                    setSelectedWeakSubtopic(e.target.value.slice(0, 160));
                  }}
                  aria-label="Chủ điểm trọng tâm (tùy chọn)"
                  placeholder="Chủ điểm cần xoáy sâu (tùy chọn, vd: Mệnh đề quan hệ)"
                  className="ui-input h-9 border-[var(--w-peach-line)] px-2.5 text-xs sm:h-8"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void handleStartWeaknessDrill();
                  }}
                  disabled={generatingMode !== null}
                  className="ui-btn-outline h-9 border-[var(--w-peach-line)] px-3.5 text-xs"
                >
                  {generatingMode === "weakness_10" ? (
                    <>
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        strokeWidth={1.7}
                      />
                      <span>Đang tạo 10 câu...</span>
                    </>
                  ) : (
                    <>
                      <Target className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>Luyện điểm yếu 10 câu</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Launcher 3: Mini Mock 20-Q (15 min) */}
            <div className="bento-tile bento-sky flex flex-col justify-between gap-3.5 p-3.5 sm:p-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[var(--w-sky-ink)]">
                    Mini Mock 20 câu (15 phút)
                  </h2>
                  <span className="tabular-nums rounded border border-[var(--w-sky-line)] bg-[var(--surface)]/85 px-2 py-0.5 text-[11px] font-medium text-[var(--text)]">
                    15:00
                  </span>
                </div>
                <p className="text-xs leading-relaxed bento-muted">
                  Đề thi thử thu gọn 20 câu (5 câu mỗi kỹ năng), bấm giờ 15 phút
                  với đánh dấu câu phân vân và tự nộp khi hết giờ.
                </p>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => {
                    void handleStartMiniMock();
                  }}
                  disabled={generatingMode !== null}
                  className="ui-btn-outline h-9 border-[var(--w-sky-line)] px-3.5 text-xs"
                >
                  {generatingMode === "mock_mini" ? (
                    <>
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        strokeWidth={1.7}
                      />
                      <span>Đang tạo Mini Mock...</span>
                    </>
                  ) : (
                    <>
                      <Clock className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>Bắt đầu Mini Mock</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Launcher 4: Half Mock 40-Q (30 min) */}
            <div className="bento-tile bento-forest-soft flex flex-col justify-between gap-3.5 p-3.5 sm:p-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-[var(--w-forest-soft-ink)]">
                    Half Mock 40 câu (30 phút)
                  </h2>
                  <span className="tabular-nums rounded border border-[var(--w-forest-soft-line)] bg-[var(--surface)]/85 px-2 py-0.5 text-[11px] font-medium text-[var(--text)]">
                    30:00
                  </span>
                </div>
                <p className="text-xs leading-relaxed bento-muted">
                  Mô phỏng nửa đề thi thực tế 40 câu (10 câu mỗi kỹ năng) tạo
                  theo 2 phần liên tiếp với bảng điều hướng câu phân vân.
                </p>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => {
                    void handleStartHalfMock();
                  }}
                  disabled={generatingMode !== null}
                  className="ui-btn-outline h-9 border-[var(--w-forest-soft-line)] px-3.5 text-xs"
                >
                  {generatingMode === "mock_half" ? (
                    <>
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        strokeWidth={1.7}
                      />
                      <span>Đang tạo Half Mock...</span>
                    </>
                  ) : (
                    <>
                      <Clock className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>Bắt đầu Half Mock</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Loading / Empty State */}
          {loadingRecords ? (
            <div className="ui-card flex items-center justify-center gap-2 p-8 text-sm text-[var(--text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
              <span>Đang tải dữ liệu đánh giá...</span>
            </div>
          ) : !activeRecord || !displayReport || !strengthWeakness ? (
            <div className="ui-card space-y-4 p-4 sm:p-6">
              <div className="space-y-1.5">
                <h2 className="text-base font-semibold text-[var(--text)]">
                  Chưa có bài kiểm tra nào
                </h2>
                <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                  Hoàn thành Đề chuẩn gồm 16 câu (4 Nghe, 4 Ngữ pháp, 4 Từ vựng,
                  4 Đọc hiểu) trong khoảng 12–15 phút để xem band điểm ước lượng
                  và lộ trình 4 tuần hướng tới mốc {getTargetLabel(targetScore)}.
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
                  <Loader2
                    className="h-4 w-4 shrink-0 animate-spin"
                    strokeWidth={1.7}
                  />
                  <span>
                    Đang tổng hợp phân tích điểm mạnh, điểm yếu và lộ trình 4
                    tuần cho bài làm vừa nộp...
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

              {/* Diagnostic Summary Hero Card (Lavender Bento) */}
              <div className="bento-tile bento-lavender space-y-4 p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.06em] bento-muted">
                      <TrendingUp className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                      <span className="font-editorial normal-case tracking-normal text-sm font-semibold text-[var(--w-lavender-ink)]">
                        {isWeaknessRecord
                          ? "Kết quả bài luyện"
                          : "Ước lượng hiện tại"}
                      </span>
                    </div>
                    <div className="tabular-nums mt-1.5 text-4xl font-bold tracking-tight text-[var(--w-lavender-ink)] sm:text-5xl">
                      {isWeaknessRecord
                        ? `${activeRecord.totalCorrect}/${activeRecord.totalQuestions}`
                        : activeRecord.estimatedScore}
                    </div>
                    <div className="tabular-nums mt-1.5 text-xs bento-muted">
                      {isWeaknessRecord
                        ? `${SKILL_LABELS_VI[activeWeakSkill]}${
                            activeRecord.focusSubtopic
                              ? ` · ${activeRecord.focusSubtopic}`
                              : ""
                          }`
                        : `${activeRecord.totalCorrect}/${activeRecord.totalQuestions} câu đúng${
                            scoreDelta !== null
                              ? ` · ${scoreDelta > 0 ? `+${scoreDelta}` : scoreDelta} điểm so với lần trước`
                              : ""
                          }`}
                    </div>
                  </div>

                  <span className="rounded-full border border-[var(--w-lavender-line)] px-3 py-1 text-xs font-medium text-[var(--w-lavender-ink)]">
                    {getTestSourceLabelVi(activeRecord.testSource)}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 border-t border-[var(--w-lavender-line)] pt-4 sm:grid-cols-3">
                  <div
                    className="space-y-1 rounded-2xl border border-[var(--w-lavender-line)] p-3.5"
                    style={{
                      backgroundColor:
                        "color-mix(in srgb, var(--w-lavender-line) 22%, transparent)",
                    }}
                  >
                    <div className="flex items-center justify-between text-[11px] bento-muted sm:text-xs">
                      <span>Mục tiêu</span>
                      <Target className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                    </div>
                    <div className="tabular-nums text-xl font-bold tracking-tight text-[var(--w-lavender-ink)] sm:text-2xl">
                      {getTargetLabel(activeRecord.targetScore)}
                    </div>
                    <div className="tabular-nums text-[11px] bento-muted sm:text-xs">
                      {isWeaknessRecord
                        ? `Chính xác ${getSkillAccuracyPercent(
                            activeRecord.skillScores[activeWeakSkill]
                          )}%`
                        : activeRecord.targetScore > activeRecord.estimatedScore
                          ? `Còn ${activeRecord.targetScore - activeRecord.estimatedScore} điểm để đạt mục tiêu`
                          : "Đã chạm ngưỡng mục tiêu"}
                    </div>
                  </div>

                  <div
                    className="space-y-1 rounded-2xl border border-[var(--w-lavender-line)] p-3.5"
                    style={{
                      backgroundColor:
                        "color-mix(in srgb, var(--w-lavender-line) 22%, transparent)",
                    }}
                  >
                    <div className="flex items-center justify-between text-[11px] bento-muted sm:text-xs">
                      <span>
                        {isWeaknessRecord ? "Kỹ năng luyện tập" : "Mạnh nhất"}
                      </span>
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                    </div>
                    <div className="text-base font-semibold tracking-tight text-[var(--w-lavender-ink)] sm:text-lg">
                      {SKILL_LABELS_VI[strengthWeakness.strongest]}
                    </div>
                    <div className="tabular-nums text-[11px] bento-muted sm:text-xs">
                      {activeRecord.skillScores[strengthWeakness.strongest].correct}/
                      {activeRecord.skillScores[strengthWeakness.strongest].total}{" "}
                      câu (
                      {getSkillAccuracyPercent(
                        activeRecord.skillScores[strengthWeakness.strongest]
                      )}
                      %)
                    </div>
                  </div>

                  <div
                    className="space-y-1 rounded-2xl border border-[var(--w-lavender-line)] p-3.5"
                    style={{
                      backgroundColor:
                        "color-mix(in srgb, var(--w-lavender-line) 22%, transparent)",
                    }}
                  >
                    <div className="flex items-center justify-between text-[11px] bento-muted sm:text-xs">
                      <span>
                        {isWeaknessRecord
                          ? "Số câu chưa đúng"
                          : "Cần tập trung"}
                      </span>
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                    </div>
                    <div className="text-base font-semibold tracking-tight text-[var(--w-lavender-ink)] sm:text-lg">
                      {isWeaknessRecord
                        ? `${activeRecord.missedItems.length} câu`
                        : SKILL_LABELS_VI[strengthWeakness.weakest]}
                    </div>
                    <div className="tabular-nums text-[11px] bento-muted sm:text-xs">
                      {isWeaknessRecord
                        ? "Đã tự động lưu vào Sổ lỗi sai"
                        : `${activeRecord.skillScores[strengthWeakness.weakest].correct}/${activeRecord.skillScores[strengthWeakness.weakest].total} câu (${getSkillAccuracyPercent(activeRecord.skillScores[strengthWeakness.weakest])}%)`}
                    </div>
                  </div>
                </div>
              </div>

              {/* 4-Skill Bars & Strengths / Weaknesses */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                {/* 4-Skill Monochrome Horizontal Bar Chart */}
                <div className="ui-card bento-tile space-y-4 p-3.5 sm:p-5 lg:col-span-5">
                  <div className="flex items-center justify-between">
                    <h2 className="font-editorial text-base font-semibold text-[var(--text)]">
                      Kết quả 4 kỹ năng
                    </h2>
                    <span className="text-xs text-[var(--text-subtle)]">
                      {getTestSourceLabelVi(activeRecord.testSource)}
                    </span>
                  </div>

                  <div className="space-y-3.5">
                    {DIAGNOSTIC_SKILLS.map((skill) => {
                      const bucket = activeRecord.skillScores[skill];
                      const untested = bucket.total <= 0;
                      const pct = untested ? 0 : getSkillAccuracyPercent(bucket);
                      return (
                        <div key={skill} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-[var(--text)]">
                              {SKILL_LABELS_VI[skill]}
                            </span>
                            <span className="tabular-nums text-[var(--text-muted)]">
                              {untested
                                ? "Chưa kiểm tra"
                                : `${bucket.correct}/${bucket.total} (${pct}%)`}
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
                <div className="ui-card bento-tile space-y-4 p-3.5 sm:p-5 lg:col-span-7">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-editorial text-base font-semibold text-[var(--text)]">
                      Phân tích điểm mạnh & yếu
                    </h2>
                    <div className="flex flex-wrap items-center gap-2">
                      {isWeaknessRecord &&
                        !isDemoMode &&
                        activeRecord.aiStatus === "ready" &&
                        !deepAnalyzedIds.has(activeRecord.id) && (
                          <button
                            type="button"
                            disabled={retryingRecordId === activeRecord.id}
                            onClick={() => {
                              void handleRetryAnalyze(activeRecord);
                            }}
                            className="ui-btn-outline h-7 px-2.5 text-[11px]"
                          >
                            {retryingRecordId === activeRecord.id ? (
                              <>
                                <Loader2
                                  className="h-3 w-3 animate-spin"
                                  strokeWidth={1.7}
                                />
                                <span>Đang phân tích...</span>
                              </>
                            ) : (
                              <>
                                <Sparkles
                                  className="h-3 w-3"
                                  strokeWidth={1.7}
                                />
                                <span>Phân tích chuyên sâu</span>
                              </>
                            )}
                          </button>
                        )}
                      <span className="rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                        {activeRecord.aiStatus === "ready"
                          ? "Phân tích chi tiết"
                          : "Gợi ý nền tảng"}
                      </span>
                    </div>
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
                          <li
                            key={`str-${idx}`}
                            className="flex items-start gap-2"
                          >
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
                          <li
                            key={`weak-${idx}`}
                            className="flex items-start gap-2"
                          >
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
                      onClick={() =>
                        onJumpToVocab?.(displayReport.recommendedTier)
                      }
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

              {/* 4-Week Study Plan Table (Cream Paper Bento) */}
              <div className="bento-tile bento-cream space-y-3 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-editorial text-base font-semibold text-[var(--w-cream-ink)]">
                    Kế hoạch 4 tuần
                  </h2>
                  <span className="rounded-full border border-[var(--w-cream-line)] bg-[var(--surface)]/80 px-2.5 py-0.5 text-xs font-medium text-[var(--text)]">
                    Ưu tiên: {SKILL_LABELS_VI[displayReport.recommendedFocus]}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--w-cream-line)] bento-muted">
                        <th className="py-2 pr-4 font-medium">Tuần</th>
                        <th className="py-2 pr-4 font-medium">Trọng tâm</th>
                        <th className="py-2 pr-4 font-medium">Thời lượng</th>
                        <th className="py-2 font-medium">Hoạt động đề xuất</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--w-cream-line)]">
                      {displayReport.studyPlan.map((weekItem) => (
                        <tr key={`week-${weekItem.week}`} className="align-top">
                          <td className="tabular-nums py-3 pr-4 font-semibold text-[var(--w-cream-ink)] whitespace-nowrap">
                            Tuần {weekItem.week}
                          </td>
                          <td className="py-3 pr-4">
                            <div className="font-medium text-[var(--w-cream-ink)]">
                              {weekItem.title}
                            </div>
                            <div className="mt-0.5 bento-muted">
                              {weekItem.focus}
                            </div>
                          </td>
                          <td className="tabular-nums py-3 pr-4 bento-muted whitespace-nowrap">
                            {weekItem.dailyMinutes} phút/ngày
                          </td>
                          <td className="py-3">
                            <ul className="space-y-1 bento-muted">
                              {weekItem.actions.map((action, aIdx) => (
                                <li
                                  key={`w-${weekItem.week}-a-${aIdx}`}
                                  className="flex items-start gap-1.5"
                                >
                                  <ArrowRight
                                    className="mt-0.5 h-3 w-3 shrink-0 bento-muted"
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

              {/* Answer Review Section (available for baseline tests & current-session tests) */}
              {activeQuestionBank && (
                <div className="ui-card p-3.5 sm:p-5">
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
              <div className="ui-card space-y-3 p-3.5 sm:p-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <History
                      className="h-4 w-4 text-[var(--text-muted)]"
                      strokeWidth={1.7}
                    />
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
                    const isWeakRow = rec.testSource === "weakness";
                    const weakSkillForRow = resolveWeaknessSkillFromRecord(rec);
                    const olderFullBand = !isWeakRow
                      ? records
                          .slice(idx + 1)
                          .find((r) => isFullBandTestSource(r.testSource))
                      : undefined;
                    const diff = olderFullBand
                      ? rec.estimatedScore - olderFullBand.estimatedScore
                      : null;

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
                          {isWeakRow ? (
                            <span className="tabular-nums text-sm font-semibold text-[var(--text)]">
                              {rec.totalCorrect}/{rec.totalQuestions} câu ·{" "}
                              {SKILL_LABELS_VI[weakSkillForRow]}
                            </span>
                          ) : (
                            <span className="tabular-nums text-sm font-semibold text-[var(--text)]">
                              {rec.estimatedScore}
                            </span>
                          )}
                          <span className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px]">
                            {getTestSourceLabelVi(rec.testSource)}
                          </span>
                          {!isWeakRow && (
                            <span className="tabular-nums">
                              {rec.totalCorrect}/{rec.totalQuestions} câu
                            </span>
                          )}
                          {diff !== null && (
                            <span className="tabular-nums text-[var(--text-subtle)]">
                              ({diff > 0 ? `+${diff}` : diff})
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
        </>
      )}
    </section>
  );
}
