"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  BookText,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  FileText,
  GraduationCap,
  Highlighter,
  Languages,
  Lightbulb,
  RotateCcw,
  Sparkles,
  XCircle,
} from "lucide-react";
import { doc, getDoc } from "firebase/firestore";
import { useOptionalAuth } from "@/components/auth/auth-provider";
import {
  TOEIC_GRAMMAR_MODULES,
  TOEIC_GRAMMAR_QUESTIONS,
} from "@/data/toeic-grammar";
import { TOEIC_PART7_CLUSTERS } from "@/data/toeic-reading-part7";
import { getFirestoreDb, isFirebaseConfigured } from "@/lib/firebase/client";
import {
  buildMistakeFromDiagnosticQuestion,
  buildMistakeId,
  resolveMistakeLookup,
  upsertMistakesToFirestore,
} from "@/lib/toeic/mistakes";
import type {
  DiagnosticQuestion,
  GrammarDrillQuestion,
  GrammarTopicId,
  Part7Cluster,
  ToeicMistakeDoc,
  VocabTier,
} from "@/types/domain";

export type ReadingGrammarSubTab = "grammar" | "part7";

export interface ReadingGrammarViewProps {
  initialSubTab?: ReadingGrammarSubTab;
  navigationToken?: number;
  onRecordMistakes?: (incoming: ToeicMistakeDoc[]) => void;
  onJumpToVocab?: (tier: VocabTier) => void;
}

const OPTION_LETTERS = ["A", "B", "C", "D"] as const;

export function ReadingGrammarView({
  initialSubTab = "grammar",
  navigationToken = 0,
  onRecordMistakes,
  onJumpToVocab,
}: ReadingGrammarViewProps) {
  const auth = useOptionalAuth();
  const isLiveMode = Boolean(
    auth && !auth.isDemoMode && auth.user?.uid && isFirebaseConfigured()
  );
  const liveUid = isLiveMode ? (auth?.user?.uid ?? null) : null;

  const [subTab, setSubTab] = useState<ReadingGrammarSubTab>(initialSubTab);

  // =========================================================================
  // Sub-tab 1: Grammar & Part 5-6 Reflex state
  // =========================================================================
  const [selectedTopic, setSelectedTopic] = useState<GrammarTopicId | "all">(
    "pos_reflex"
  );
  const [showTheory, setShowTheory] = useState(true);
  const [grammarAnswers, setGrammarAnswers] = useState<Record<string, number>>(
    {}
  );
  const [grammarFeedback, setGrammarFeedback] = useState<string | null>(null);

  // =========================================================================
  // Sub-tab 2: Part 7 Multi-Passage Split-Screen state
  // =========================================================================
  const [selectedClusterId, setSelectedClusterId] = useState<string>(
    TOEIC_PART7_CLUSTERS[0]?.id ?? ""
  );
  const [activeDocTab, setActiveDocTab] = useState<number | "all">("all");
  const [showBilingual, setShowBilingual] = useState(false);
  const [showEvidence, setShowEvidence] = useState(false);
  const [activeQuestionId, setActiveQuestionId] = useState<string | null>(null);
  const [part7Answers, setPart7Answers] = useState<Record<string, number>>({});
  const [part7Submitted, setPart7Submitted] = useState<Record<string, boolean>>(
    {}
  );
  const [savingMistakes, setSavingMistakes] = useState(false);
  const [mistakeSaveStatus, setMistakeSaveStatus] = useState<string | null>(
    null
  );

  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab, navigationToken]);

  const activeGrammarModule = useMemo(
    () =>
      selectedTopic === "all"
        ? null
        : (TOEIC_GRAMMAR_MODULES.find((m) => m.id === selectedTopic) ?? null),
    [selectedTopic]
  );

  const filteredGrammarQuestions = useMemo(() => {
    if (selectedTopic === "all") {
      return TOEIC_GRAMMAR_QUESTIONS;
    }
    return TOEIC_GRAMMAR_QUESTIONS.filter((q) => q.topicId === selectedTopic);
  }, [selectedTopic]);

  const grammarStats = useMemo(() => {
    let answered = 0;
    let correct = 0;
    for (const q of filteredGrammarQuestions) {
      const chosen = grammarAnswers[q.id];
      if (typeof chosen === "number") {
        answered += 1;
        if (chosen === q.correctIndex) {
          correct += 1;
        }
      }
    }
    return {
      total: filteredGrammarQuestions.length,
      answered,
      correct,
    };
  }, [filteredGrammarQuestions, grammarAnswers]);

  const selectedCluster: Part7Cluster = useMemo(
    () =>
      TOEIC_PART7_CLUSTERS.find((c) => c.id === selectedClusterId) ??
      TOEIC_PART7_CLUSTERS[0],
    [selectedClusterId]
  );

  const isClusterSubmitted = Boolean(part7Submitted[selectedCluster.id]);

  const activePart7Question = useMemo(() => {
    if (!activeQuestionId) return null;
    return (
      selectedCluster.questions.find((q) => q.id === activeQuestionId) ?? null
    );
  }, [activeQuestionId, selectedCluster.questions]);

  const highlightedBlockIds = useMemo(() => {
    if (!showEvidence && !isClusterSubmitted) {
      return new Set<string>();
    }
    if (activePart7Question) {
      return new Set<string>(activePart7Question.evidenceBlockIds);
    }
    if (showEvidence) {
      const allIds = new Set<string>();
      for (const q of selectedCluster.questions) {
        for (const bid of q.evidenceBlockIds) {
          allIds.add(bid);
        }
      }
      return allIds;
    }
    return new Set<string>();
  }, [activePart7Question, isClusterSubmitted, selectedCluster.questions, showEvidence]);

  const clusterScore = useMemo(() => {
    let answered = 0;
    let correct = 0;
    for (const q of selectedCluster.questions) {
      const chosen = part7Answers[q.id];
      if (typeof chosen === "number") {
        answered += 1;
        if (chosen === q.correctIndex) {
          correct += 1;
        }
      }
    }
    return {
      total: selectedCluster.questions.length,
      answered,
      correct,
    };
  }, [part7Answers, selectedCluster.questions]);

  const persistMistakes = useCallback(
    async (
      items: Array<{ question: DiagnosticQuestion; chosenIndex: number | null }>
    ) => {
      if (items.length === 0) return;
      const nowMs = Date.now();

      if (!isLiveMode || !liveUid) {
        const built = items.map(({ question, chosenIndex }) =>
          buildMistakeFromDiagnosticQuestion(
            question,
            chosenIndex,
            undefined,
            nowMs
          )
        );
        onRecordMistakes?.(built);
        setMistakeSaveStatus(
          `Đã ghi nhận ${built.length} câu sai vào Sổ lỗi sai để ôn lại theo lịch SRS.`
        );
        return;
      }

      setSavingMistakes(true);
      try {
        const db = getFirestoreDb();
        const readyToSave: ToeicMistakeDoc[] = [];

        for (const { question, chosenIndex } of items) {
          const mistakeId = buildMistakeId(
            "diagnostic",
            question.id,
            question.prompt
          );
          const lookup = await resolveMistakeLookup(mistakeId, () =>
            getDoc(doc(db, "users", liveUid, "toeicMistakes", mistakeId))
          );
          if (lookup.status === "error") {
            continue;
          }
          const existing = lookup.status === "found" ? lookup.doc : undefined;
          readyToSave.push(
            buildMistakeFromDiagnosticQuestion(
              question,
              chosenIndex,
              existing,
              nowMs
            )
          );
        }

        if (readyToSave.length > 0) {
          await upsertMistakesToFirestore(liveUid, readyToSave);
          if (mountedRef.current) {
            setMistakeSaveStatus(
              `Đã lưu ${readyToSave.length} câu sai vào Sổ lỗi sai của bạn.`
            );
          }
        }
      } catch {
        if (mountedRef.current) {
          setMistakeSaveStatus(
            "Không thể đồng bộ câu sai lúc này. Bạn vẫn có thể xem giải thích ngay bên dưới."
          );
        }
      } finally {
        if (mountedRef.current) {
          setSavingMistakes(false);
        }
      }
    },
    [isLiveMode, liveUid, onRecordMistakes]
  );

  const handleSelectGrammarOption = (
    question: GrammarDrillQuestion,
    optionIndex: number
  ) => {
    setGrammarAnswers((prev) => ({
      ...prev,
      [question.id]: optionIndex,
    }));
    setGrammarFeedback(null);
  };

  const handleSaveGrammarMistakes = async () => {
    const missed: Array<{
      question: DiagnosticQuestion;
      chosenIndex: number | null;
    }> = [];
    for (const q of filteredGrammarQuestions) {
      const chosen = grammarAnswers[q.id];
      if (typeof chosen === "number" && chosen !== q.correctIndex) {
        const topicMeta = TOEIC_GRAMMAR_MODULES.find((m) => m.id === q.topicId);
        missed.push({
          chosenIndex: chosen,
          question: {
            id: q.id,
            skill: "grammar",
            subtopic: topicMeta?.shortTitle ?? "Ngữ pháp Part 5",
            prompt: q.prompt,
            options: q.options,
            correctIndex: q.correctIndex,
            explanationVi: `${q.formulaHint} — ${q.explanationVi}`,
          },
        });
      }
    }
    if (missed.length === 0) {
      setGrammarFeedback("Chưa có câu làm sai nào trong phần bạn vừa chọn.");
      return;
    }
    await persistMistakes(missed);
    setGrammarFeedback(
      `Đã đưa ${missed.length} câu ngữ pháp sai vào Sổ lỗi sai.`
    );
  };

  const handleResetGrammarTopic = () => {
    setGrammarAnswers((prev) => {
      const next = { ...prev };
      for (const q of filteredGrammarQuestions) {
        delete next[q.id];
      }
      return next;
    });
    setGrammarFeedback(null);
  };

  const handleSelectCluster = (clusterId: string) => {
    setSelectedClusterId(clusterId);
    setActiveDocTab("all");
    setActiveQuestionId(null);
    setMistakeSaveStatus(null);
  };

  const handleSubmitPart7Cluster = async () => {
    setPart7Submitted((prev) => ({ ...prev, [selectedCluster.id]: true }));
    setShowEvidence(true);

    const missed: Array<{
      question: DiagnosticQuestion;
      chosenIndex: number | null;
    }> = [];
    const passagePreview = selectedCluster.documents
      .map(
        (d) =>
          `[${d.label}] ${d.title}: ${d.blocks.map((b) => b.en).join(" ")}`
      )
      .join("\n")
      .slice(0, 2800);

    for (const q of selectedCluster.questions) {
      const chosen = part7Answers[q.id];
      if (chosen !== q.correctIndex) {
        missed.push({
          chosenIndex: typeof chosen === "number" ? chosen : null,
          question: {
            id: q.id,
            skill: "reading",
            subtopic: `Part 7 · ${selectedCluster.title}`,
            prompt: `Câu ${q.number}: ${q.prompt}`,
            passage: passagePreview,
            options: q.options,
            correctIndex: q.correctIndex,
            explanationVi: q.explanationVi,
          },
        });
      }
    }

    if (missed.length > 0) {
      await persistMistakes(missed);
    } else {
      setMistakeSaveStatus(
        "Xuất sắc! Bạn đã trả lời đúng toàn bộ 5/5 câu của cụm đa đoạn này."
      );
    }
  };

  const handleResetPart7Cluster = () => {
    setPart7Answers((prev) => {
      const next = { ...prev };
      for (const q of selectedCluster.questions) {
        delete next[q.id];
      }
      return next;
    });
    setPart7Submitted((prev) => ({ ...prev, [selectedCluster.id]: false }));
    setActiveQuestionId(null);
    setMistakeSaveStatus(null);
  };

  const visibleDocuments = useMemo(() => {
    if (activeDocTab === "all") {
      return selectedCluster.documents.map((docItem, idx) => ({
        docItem,
        idx,
      }));
    }
    const target = selectedCluster.documents[activeDocTab];
    return target ? [{ docItem: target, idx: activeDocTab }] : [];
  }, [activeDocTab, selectedCluster.documents]);

  return (
    <div className="space-y-4">
      {/* Bento Hero Banner */}
      <section className="bento-tile bento-lavender p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] bento-muted">
              <BookText className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span>Reading · Part 5 · Part 6 · Part 7</span>
            </div>
            <h1 className="font-editorial mt-1 text-xl font-semibold tracking-tight sm:text-2xl">
              Ngữ pháp &amp; Đọc hiểu TOEIC
            </h1>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed bento-muted">
              Luyện công thức phản xạ 5 giây Part 5–6 theo 6 chuyên đề cốt lõi và
              đọc hiểu Part 7 đa đoạn chia đôi màn hình có dịch song ngữ cùng dẫn
              chứng từng câu.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
            <span
              className="rounded-full border px-2.5 py-1 tabular-nums"
              style={{ borderColor: "var(--w-lavender-line)" }}
            >
              {TOEIC_GRAMMAR_MODULES.length} chuyên đề ·{" "}
              {TOEIC_GRAMMAR_QUESTIONS.length} câu Part 5–6
            </span>
            <span
              className="rounded-full border px-2.5 py-1 tabular-nums"
              style={{ borderColor: "var(--w-lavender-line)" }}
            >
              {TOEIC_PART7_CLUSTERS.length} cụm Part 7 (
              {TOEIC_PART7_CLUSTERS.reduce(
                (acc, c) => acc + c.questions.length,
                0
              )}{" "}
              câu)
            </span>
          </div>
        </div>

        {/* Sub-tab Switcher */}
        <div
          role="tablist"
          aria-label="Phân hệ Ngữ pháp và Đọc hiểu"
          className="mt-4 inline-grid w-full grid-cols-2 gap-1 rounded-xl border p-1 sm:w-auto"
          style={{
            borderColor: "var(--w-lavender-line)",
            backgroundColor: "rgba(0, 0, 0, 0.08)",
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "grammar"}
            onClick={() => setSubTab("grammar")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              subTab === "grammar"
                ? "bg-[var(--surface)] text-[var(--text)] shadow-xs"
                : "text-current opacity-80 hover:opacity-100"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span>Ngữ pháp &amp; Phản xạ (Part 5–6)</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === "part7"}
            onClick={() => setSubTab("part7")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              subTab === "part7"
                ? "bg-[var(--surface)] text-[var(--text)] shadow-xs"
                : "text-current opacity-80 hover:opacity-100"
            }`}
          >
            <FileText className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span>Đọc hiểu Đa đoạn (Part 7)</span>
          </button>
        </div>
      </section>

      {/* =================================================================== */}
      {/* SUB-TAB 1: NGỮ PHÁP & PHẢN XẠ PART 5-6                              */}
      {/* =================================================================== */}
      {subTab === "grammar" && (
        <div className="space-y-4">
          {/* Topic Filter Pills */}
          <div className="ui-card p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[var(--text)]">
                Chọn chuyên đề ngữ pháp
              </div>
              <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                <span className="tabular-nums">
                  Đã làm {grammarStats.answered}/{grammarStats.total} · Đúng{" "}
                  <strong className="text-[var(--text)]">
                    {grammarStats.correct}
                  </strong>
                </span>
                {grammarStats.answered > 0 && (
                  <button
                    type="button"
                    onClick={handleResetGrammarTopic}
                    className="ui-btn-ghost h-7 px-2 text-[11px]"
                  >
                    <RotateCcw className="h-3 w-3" strokeWidth={1.7} />
                    <span>Làm lại</span>
                  </button>
                )}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedTopic("all")}
                aria-pressed={selectedTopic === "all"}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                  selectedTopic === "all"
                    ? "border-[var(--border-strong)] bg-[var(--accent)] text-[var(--accent-fg)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
                }`}
              >
                <span>Tổng hợp tất cả</span>
                <span className="tabular-nums opacity-75">
                  {TOEIC_GRAMMAR_QUESTIONS.length}
                </span>
              </button>

              {TOEIC_GRAMMAR_MODULES.map((mod) => {
                const active = selectedTopic === mod.id;
                const count = TOEIC_GRAMMAR_QUESTIONS.filter(
                  (q) => q.topicId === mod.id
                ).length;
                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => setSelectedTopic(mod.id)}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "border-[var(--border-strong)] bg-[var(--accent)] text-[var(--accent-fg)]"
                        : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
                    }`}
                  >
                    <span>{mod.shortTitle}</span>
                    <span className="tabular-nums opacity-75">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Theory & Formula Cheat Sheet for Selected Topic */}
          {activeGrammarModule && (
            <section className="ui-card overflow-hidden">
              <button
                type="button"
                onClick={() => setShowTheory((prev) => !prev)}
                aria-expanded={showTheory}
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[var(--surface-muted)]/60 sm:px-5"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold text-[var(--text)]">
                      {activeGrammarModule.title}
                    </h2>
                    <span className="rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                      {activeGrammarModule.partFocus}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    {activeGrammarModule.summaryVi}
                  </p>
                </div>
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--text-muted)]">
                  {showTheory ? (
                    <ChevronUp className="h-4 w-4" strokeWidth={1.7} />
                  ) : (
                    <ChevronDown className="h-4 w-4" strokeWidth={1.7} />
                  )}
                </span>
              </button>

              {showTheory && (
                <div className="space-y-3 border-t border-[var(--border)] p-4 sm:p-5">
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    {activeGrammarModule.formulas.map((rule, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/45 p-3"
                      >
                        <div className="font-mono text-xs font-semibold text-[var(--text)]">
                          {rule.pattern}
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                          {rule.meaningVi}
                        </p>
                        <p className="mt-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs italic text-[var(--text)]">
                          {rule.exampleEn}
                        </p>
                        {rule.trapNoteVi && (
                          <p
                            className="mt-1.5 text-[11px] leading-relaxed font-medium"
                            style={{ color: "var(--status-warn)" }}
                          >
                            Lưu ý bẫy: {rule.trapNoteVi}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                      <Lightbulb className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Mẹo phản xạ nhanh trong phòng thi</span>
                    </div>
                    <ul className="mt-1.5 space-y-1 text-xs leading-relaxed text-[var(--text-muted)]">
                      {activeGrammarModule.quickTipsVi.map((tip, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span
                            aria-hidden="true"
                            className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-subtle)]"
                          />
                          <span>{tip}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Action Bar for Saving Mistakes */}
          {grammarStats.answered > grammarStats.correct && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-xs">
              <span className="text-[var(--text-muted)]">
                Bạn đang có{" "}
                <strong className="text-[var(--text)]">
                  {grammarStats.answered - grammarStats.correct} câu sai
                </strong>{" "}
                trong bộ này. Lưu ngay để hệ thống nhắc ôn lại theo lịch SRS.
              </span>
              <button
                type="button"
                disabled={savingMistakes}
                onClick={() => void handleSaveGrammarMistakes()}
                className="ui-btn-primary h-8 px-3 text-xs"
              >
                <GraduationCap className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Lưu câu sai vào Sổ lỗi sai</span>
              </button>
            </div>
          )}

          {grammarFeedback && (
            <div
              role="status"
              className="rounded-xl border px-3.5 py-2.5 text-xs font-medium"
              style={{
                backgroundColor: "var(--status-ok-bg)",
                borderColor: "var(--status-ok-border)",
                color: "var(--status-ok)",
              }}
            >
              {grammarFeedback}
            </div>
          )}

          {/* Interactive Part 5-6 Questions List */}
          <div className="space-y-3">
            {filteredGrammarQuestions.map((q, idx) => {
              const chosen = grammarAnswers[q.id];
              const isAnswered = typeof chosen === "number";
              const isCorrect = isAnswered && chosen === q.correctIndex;

              return (
                <article key={q.id} className="ui-card p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="tabular-nums rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text)]">
                        Câu {idx + 1} · Part {q.part}
                      </span>
                      <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-subtle)]">
                        Mốc {q.tier}
                      </span>
                    </div>

                    {isAnswered && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold"
                        style={
                          isCorrect
                            ? {
                                backgroundColor: "var(--status-ok-bg)",
                                borderColor: "var(--status-ok-border)",
                                color: "var(--status-ok)",
                              }
                            : {
                                backgroundColor: "var(--status-err-bg)",
                                borderColor: "var(--status-err-border)",
                                color: "var(--status-err)",
                              }
                        }
                      >
                        {isCorrect ? (
                          <>
                            <CheckCircle2
                              className="h-3 w-3"
                              strokeWidth={2}
                            />
                            <span>Chính xác</span>
                          </>
                        ) : (
                          <>
                            <XCircle className="h-3 w-3" strokeWidth={2} />
                            <span>
                              Đáp án đúng: {OPTION_LETTERS[q.correctIndex]}
                            </span>
                          </>
                        )}
                      </span>
                    )}
                  </div>

                  <p className="mt-2.5 text-sm leading-relaxed font-medium text-[var(--text)]">
                    {q.prompt}
                  </p>

                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {q.options.map((opt, optIdx) => {
                      const picked = chosen === optIdx;
                      const rightOpt = isAnswered && optIdx === q.correctIndex;
                      const wrongPick = isAnswered && picked && !isCorrect;

                      return (
                        <button
                          key={optIdx}
                          type="button"
                          onClick={() => handleSelectGrammarOption(q, optIdx)}
                          aria-pressed={picked}
                          className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-xs transition-all ${
                            rightOpt
                              ? "font-semibold"
                              : wrongPick
                                ? "font-semibold"
                                : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]/60"
                          }`}
                          style={
                            rightOpt
                              ? {
                                  backgroundColor: "var(--status-ok-bg)",
                                  borderColor: "var(--status-ok-border)",
                                  color: "var(--status-ok)",
                                }
                              : wrongPick
                                ? {
                                    backgroundColor: "var(--status-err-bg)",
                                    borderColor: "var(--status-err-border)",
                                    color: "var(--status-err)",
                                  }
                                : undefined
                          }
                        >
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-current/25 font-mono text-[11px] font-semibold">
                            {OPTION_LETTERS[optIdx]}
                          </span>
                          <span className="min-w-0 flex-1">{opt}</span>
                          {rightOpt && (
                            <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.3} />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {isAnswered && (
                    <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/55 p-3 text-xs leading-relaxed">
                      <div className="font-mono text-[11px] font-semibold text-[var(--text)]">
                        Công thức phản xạ: {q.formulaHint}
                      </div>
                      <p className="mt-1 text-[var(--text-muted)]">
                        {q.explanationVi}
                      </p>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 2: ĐỌC HIỂU PART 7 ĐA ĐOẠN (SPLIT-SCREEN KIỂU STUDY4)       */}
      {/* =================================================================== */}
      {subTab === "part7" && (
        <div className="space-y-4">
          {/* Cluster Selector + Reading Controls */}
          <div className="ui-card space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[var(--text)]">
                Chọn cụm bài đọc Đa đoạn (Double &amp; Triple Passages)
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowBilingual((prev) => !prev)}
                  aria-pressed={showBilingual}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                    showBilingual
                      ? "border-[var(--border-strong)] bg-[var(--accent)] text-[var(--accent-fg)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)]"
                  }`}
                >
                  <Languages className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Dịch song ngữ</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowEvidence((prev) => !prev)}
                  aria-pressed={showEvidence}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                    showEvidence
                      ? "border-[var(--border-strong)] bg-[var(--accent)] text-[var(--accent-fg)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)]"
                  }`}
                >
                  <Highlighter className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Dẫn chứng</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {TOEIC_PART7_CLUSTERS.map((cluster) => {
                const active = cluster.id === selectedCluster.id;
                const done = Boolean(part7Submitted[cluster.id]);
                return (
                  <button
                    key={cluster.id}
                    type="button"
                    onClick={() => handleSelectCluster(cluster.id)}
                    aria-pressed={active}
                    className={`rounded-xl border p-3 text-left transition-all ${
                      active
                        ? "border-[var(--border-strong)] bg-[var(--surface-muted)] text-[var(--text)]"
                        : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10.5px] font-semibold">
                      <span className="font-mono text-[var(--text-subtle)]">
                        {cluster.testSet} · Câu {cluster.questionRange}
                      </span>
                      <span className="rounded-full border border-[var(--border)] px-1.5 py-0.25 text-[10px]">
                        {done ? "Đã chấm" : `~${cluster.recommendedMinutes}p`}
                      </span>
                    </div>
                    <div className="mt-1 truncate text-xs font-semibold text-[var(--text)]">
                      {cluster.title}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {cluster.passageTypes.map((pt) => (
                        <span
                          key={pt}
                          className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-[10px] text-[var(--text-subtle)]"
                        >
                          {pt}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {mistakeSaveStatus && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium"
              style={{
                backgroundColor: "var(--status-ok-bg)",
                borderColor: "var(--status-ok-border)",
                color: "var(--status-ok)",
              }}
            >
              <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.7} />
              <span>{mistakeSaveStatus}</span>
            </div>
          )}

          {/* Split-Screen Reading Studio */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
            {/* LEFT PANE: Multi-Passage Documents */}
            <section
              aria-label="Nội dung bài đọc Part 7"
              className="ui-card space-y-3 p-4 sm:p-5 lg:sticky lg:top-16 lg:col-span-7 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveDocTab("all")}
                    aria-pressed={activeDocTab === "all"}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      activeDocTab === "all"
                        ? "border-[var(--border-strong)] bg-[var(--accent)] text-[var(--accent-fg)]"
                        : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    Xem cả {selectedCluster.documents.length} đoạn
                  </button>
                  {selectedCluster.documents.map((docItem, idx) => (
                    <button
                      key={docItem.label}
                      type="button"
                      onClick={() => setActiveDocTab(idx)}
                      aria-pressed={activeDocTab === idx}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        activeDocTab === idx
                          ? "border-[var(--border-strong)] bg-[var(--accent)] text-[var(--accent-fg)]"
                          : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      Đoạn {idx + 1}
                    </button>
                  ))}
                </div>
                <span className="font-mono text-[11px] text-[var(--text-subtle)]">
                  Mốc {selectedCluster.tier}
                </span>
              </div>

              <div className="space-y-4">
                {visibleDocuments.map(({ docItem, idx }) => (
                  <div
                    key={`${selectedCluster.id}-doc-${idx}`}
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)]/35 p-3.5 sm:p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--text)]">
                        {docItem.label}
                      </span>
                      {docItem.meta && (
                        <span className="font-mono text-[10.5px] text-[var(--text-subtle)]">
                          {docItem.meta}
                        </span>
                      )}
                    </div>

                    <h3 className="mt-2 text-sm font-bold text-[var(--text)]">
                      {docItem.title}
                    </h3>

                    <div className="mt-2.5 space-y-2.5">
                      {docItem.blocks.map((block) => {
                        const isEvidence = highlightedBlockIds.has(block.id);
                        return (
                          <div
                            key={block.id}
                            data-testid={`part7-block-${block.id}`}
                            className={`rounded-lg border p-2.5 transition-colors ${
                              isEvidence
                                ? "border-[var(--status-warn-border)]"
                                : "border-transparent bg-[var(--surface)]"
                            }`}
                            style={
                              isEvidence
                                ? { backgroundColor: "var(--status-warn-bg)" }
                                : undefined
                            }
                          >
                            {isEvidence && block.evidenceFor && (
                              <div
                                className="mb-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                                style={{ color: "var(--status-warn)" }}
                              >
                                <Highlighter
                                  className="h-3 w-3"
                                  strokeWidth={1.8}
                                />
                                <span>
                                  Dẫn chứng câu{" "}
                                  {block.evidenceFor
                                    .map((n) => `#${n}`)
                                    .join(", ")}
                                </span>
                              </div>
                            )}
                            <p className="text-[13px] leading-relaxed text-[var(--text)]">
                              {block.en}
                            </p>
                            {showBilingual && (
                              <p className="mt-1.5 border-t border-[var(--border)] pt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">
                                {block.vi}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* Key Vocabulary Strip */}
              {selectedCluster.keyVocab.length > 0 && (
                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                      <BookOpen className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>Từ vựng đắt giá trong bài đọc</span>
                    </span>
                    {onJumpToVocab && (
                      <button
                        type="button"
                        onClick={() => onJumpToVocab(selectedCluster.tier)}
                        className="text-[11px] font-medium text-[var(--text-muted)] underline-offset-4 hover:text-[var(--text)] hover:underline"
                      >
                        Mở kho Từ vựng
                      </button>
                    )}
                  </div>
                  <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                    {selectedCluster.keyVocab.map((kv) => (
                      <div
                        key={kv.word}
                        className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/45 px-2.5 py-1.5 text-xs"
                      >
                        <div className="font-semibold text-[var(--text)]">
                          {kv.word}{" "}
                          <span className="font-normal text-[var(--text-subtle)]">
                            ({kv.pos})
                          </span>
                        </div>
                        <div className="font-mono text-[10.5px] text-[var(--text-subtle)]">
                          {kv.ipa}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                          {kv.meaningVi}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* RIGHT PANE: Interactive Questions & Grading */}
            <section
              aria-label="Câu hỏi bài đọc Part 7"
              className="space-y-3 lg:col-span-5"
            >
              <div className="ui-card flex flex-wrap items-center justify-between gap-2 p-3.5">
                <div className="text-xs text-[var(--text-muted)]">
                  {isClusterSubmitted ? (
                    <span>
                      Kết quả:{" "}
                      <strong className="tabular-nums text-[var(--text)]">
                        {clusterScore.correct}/{clusterScore.total} câu đúng
                      </strong>
                    </span>
                  ) : (
                    <span className="tabular-nums">
                      Đã chọn {clusterScore.answered}/{clusterScore.total} câu
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {isClusterSubmitted ? (
                    <button
                      type="button"
                      onClick={handleResetPart7Cluster}
                      className="ui-btn-outline h-8 px-3 text-xs"
                    >
                      <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>Làm lại cụm này</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={savingMistakes}
                      onClick={() => void handleSubmitPart7Cluster()}
                      className="ui-btn-primary h-8 px-3.5 text-xs"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Nộp bài &amp; Chấm điểm</span>
                    </button>
                  )}
                </div>
              </div>

              {selectedCluster.questions.map((q) => {
                const chosen = part7Answers[q.id];
                const isSelectedCard = activeQuestionId === q.id;
                const isCorrect =
                  isClusterSubmitted && chosen === q.correctIndex;

                return (
                  <article
                    key={q.id}
                    className={`ui-card p-4 transition-colors ${
                      isSelectedCard ? "border-[var(--border-strong)]" : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono text-[11px] font-semibold text-[var(--text-subtle)]">
                          Câu {q.number}
                        </span>
                        <p className="mt-0.5 text-xs leading-relaxed font-semibold text-[var(--text)]">
                          {q.prompt}
                        </p>
                        {(showBilingual || isClusterSubmitted) && (
                          <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                            {q.promptVi}
                          </p>
                        )}
                      </div>

                      {(isClusterSubmitted || showEvidence) && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveQuestionId(q.id);
                            setShowEvidence(true);
                            if (activeDocTab !== "all") {
                              setActiveDocTab(q.evidenceDocIndex);
                            }
                          }}
                          className="ui-btn-ghost h-7 shrink-0 px-2 text-[11px]"
                          title="Đánh dấu đoạn chứa dẫn chứng cho câu này"
                        >
                          <Eye className="h-3.5 w-3.5" strokeWidth={1.7} />
                          <span>Dẫn chứng</span>
                        </button>
                      )}
                    </div>

                    <div className="mt-2.5 space-y-1.5">
                      {q.options.map((opt, optIdx) => {
                        const picked = chosen === optIdx;
                        const rightOpt =
                          isClusterSubmitted && optIdx === q.correctIndex;
                        const wrongPick =
                          isClusterSubmitted && picked && !isCorrect;

                        return (
                          <button
                            key={optIdx}
                            type="button"
                            disabled={isClusterSubmitted}
                            onClick={() => {
                              setPart7Answers((prev) => ({
                                ...prev,
                                [q.id]: optIdx,
                              }));
                              setActiveQuestionId(q.id);
                            }}
                            aria-pressed={picked}
                            className={`flex w-full items-start gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                              rightOpt || wrongPick
                                ? "font-semibold"
                                : picked
                                  ? "border-[var(--border-strong)] bg-[var(--surface-muted)] font-semibold text-[var(--text)]"
                                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-muted)]/50"
                            }`}
                            style={
                              rightOpt
                                ? {
                                    backgroundColor: "var(--status-ok-bg)",
                                    borderColor: "var(--status-ok-border)",
                                    color: "var(--status-ok)",
                                  }
                                : wrongPick
                                  ? {
                                      backgroundColor: "var(--status-err-bg)",
                                      borderColor: "var(--status-err-border)",
                                      color: "var(--status-err)",
                                    }
                                  : undefined
                            }
                          >
                            <span className="mt-0.25 inline-flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border border-current/25 font-mono text-[10.5px] font-semibold">
                              {OPTION_LETTERS[optIdx]}
                            </span>
                            <span className="min-w-0 flex-1 leading-snug">
                              {opt}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {isClusterSubmitted && (
                      <div className="mt-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 p-2.5 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
                        <strong className="text-[var(--text)]">
                          Giải thích:{" "}
                        </strong>
                        {q.explanationVi}
                      </div>
                    )}
                  </article>
                );
              })}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
