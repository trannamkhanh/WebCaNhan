"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  FileUp,
  ListChecks,
  Loader2,
  NotebookPen,
  Replace,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import { doc, writeBatch } from "firebase/firestore";
import { useAuth } from "@/components/auth/auth-provider";
import {
  formatSummaryAsNoteMarkdown,
  type DocAssistMode,
  type DocPolishResult,
  type DocPolishStyle,
  type DocSummaryResult,
} from "@/lib/converter/doc-assistant-types";
import {
  DocExtractError,
  MAX_ASSIST_PDF_PAGES,
  MAX_ASSIST_TEXT_CHARS,
  MIN_ASSIST_TEXT_CHARS,
  extractLocalDocumentText,
} from "@/lib/converter/doc-text-extract";
import { getFirestoreDb, isFirebaseConfigured } from "@/lib/firebase/client";
import { saveNoteWithCalendarBatch } from "@/lib/notes/sync";
import type { NoteDoc } from "@/types/domain";

export interface DocAssistantPanelProps {
  initialText?: string;
  initialTitle?: string;
  seedToken?: number;
  onSwitchToOcr?: () => void;
}

const MAX_TITLE_CHARS = 160;
const CUSTOM_VOCAB_BATCH_SIZE = 100;
const COPY_FEEDBACK_MS = 2000;

const POLISH_STYLE_OPTIONS: Array<{
  id: DocPolishStyle;
  label: string;
}> = [
  { id: "academic_vi", label: "Báo cáo (Việt)" },
  { id: "email_vi", label: "Email / GVHD (Việt)" },
  { id: "academic_en", label: "Báo cáo (Anh)" },
  { id: "email_en", label: "Email (Anh)" },
];

function makeItemId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function makeDocGlossaryWordId(now: number, idx: number): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `cv_doc_${now}_${idx}_${rand}`.slice(0, 128);
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}

function clampInitialText(raw?: string): { text: string; truncated: boolean } {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (trimmed.length > MAX_ASSIST_TEXT_CHARS) {
    return {
      text: trimmed.slice(0, MAX_ASSIST_TEXT_CHARS).trimEnd(),
      truncated: true,
    };
  }
  return { text: trimmed, truncated: false };
}

function mapHttpStatusErrorVi(status: number): string {
  if (status === 401 || status === 403) {
    return "Phiên đăng nhập đã hết hạn hoặc tài khoản chưa được cấp quyền sử dụng tính năng này.";
  }
  if (status === 429) {
    return "Hệ thống xử lý tài liệu đang chạm giới hạn tần suất. Vui lòng đợi một lát rồi thử lại.";
  }
  if (status === 503 || status === 502 || status === 504) {
    return "Dịch vụ xử lý tài liệu đang tạm quá tải. Vui lòng thử lại sau ít phút.";
  }
  if (status === 400) {
    return "Nội dung tài liệu gửi lên chưa hợp lệ. Vui lòng kiểm tra lại độ dài văn bản.";
  }
  return "Không thể xử lý tài liệu lúc này. Vui lòng thử lại sau.";
}

async function readAssistErrorMessage(res: Response): Promise<string> {
  if (res.status !== 401 && res.status !== 403) {
    try {
      const payload = (await res.json()) as { error?: unknown } | null;
      if (
        payload &&
        typeof payload.error === "string" &&
        payload.error.trim().length > 0
      ) {
        return payload.error.trim();
      }
    } catch {
      // Fall back to status-based Vietnamese copy
    }
  }
  return mapHttpStatusErrorVi(res.status);
}

type DocAssistRequestPayload =
  | { mode: "summarize"; text: string; title?: string }
  | { mode: "polish"; text: string; style: DocPolishStyle };

type DocAssistFetchOutcome =
  | { status: "ok"; data: unknown }
  | { status: "aborted" }
  | { status: "error"; message: string };

async function postDocAssistRequest(
  payload: DocAssistRequestPayload,
  getIdToken: () => Promise<string>,
  signal: AbortSignal
): Promise<DocAssistFetchOutcome> {
  try {
    const idToken = await getIdToken();
    if (signal.aborted) {
      return { status: "aborted" };
    }
    if (!idToken || !idToken.trim()) {
      return {
        status: "error",
        message:
          "Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.",
      };
    }

    const res = await fetch("/api/converter/assist", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
      signal,
    });

    if (signal.aborted) {
      return { status: "aborted" };
    }

    if (!res.ok) {
      return { status: "error", message: await readAssistErrorMessage(res) };
    }

    const data: unknown = await res.json();
    if (signal.aborted) {
      return { status: "aborted" };
    }
    return { status: "ok", data };
  } catch (err) {
    if (signal.aborted || isAbortError(err)) {
      return { status: "aborted" };
    }
    return {
      status: "error",
      message:
        "Không thể kết nối máy chủ để xử lý tài liệu. Vui lòng kiểm tra mạng và thử lại.",
    };
  }
}

export function DocAssistantPanel({
  initialText,
  initialTitle,
  seedToken,
  onSwitchToOcr,
}: DocAssistantPanelProps) {
  const { user, getIdToken, isDemoMode } = useAuth();
  const titleInputId = useId();
  const summarizeTextareaId = useId();
  const polishTextareaId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const initialSeed = clampInitialText(initialText);

  const [subMode, setSubMode] = useState<DocAssistMode>("summarize");

  // Sub-mode A: Summarize
  const [summarizeTitle, setSummarizeTitle] = useState<string>(() =>
    typeof initialTitle === "string"
      ? initialTitle.trim().slice(0, MAX_TITLE_CHARS)
      : ""
  );
  const [summarizeText, setSummarizeText] = useState<string>(
    () => initialSeed.text
  );
  const [wasTruncated, setWasTruncated] = useState<boolean>(
    () => initialSeed.truncated
  );
  const [truncatedNoticeText, setTruncatedNoticeText] = useState<string | null>(
    () =>
      initialSeed.truncated
        ? `Nội dung vượt quá ${MAX_ASSIST_TEXT_CHARS.toLocaleString("vi-VN")} ký tự nên đã được tự động cắt gọn cho lượt xử lý này.`
        : null
  );
  const [isExtractingFile, setIsExtractingFile] = useState(false);
  const [summaryResult, setSummaryResult] = useState<DocSummaryResult | null>(
    null
  );
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [isSavingGlossary, setIsSavingGlossary] = useState(false);
  const [savedGlossary, setSavedGlossary] = useState(false);

  // Sub-mode B: Polish
  const [polishStyle, setPolishStyle] = useState<DocPolishStyle>("academic_vi");
  const [polishText, setPolishText] = useState("");
  const [polishResult, setPolishResult] = useState<DocPolishResult | null>(
    null
  );

  // Shared state
  const [isLoading, setIsLoading] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<"summary" | "polish" | null>(
    null
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const fileExtractSeqRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);
  const appliedSeedTokenRef = useRef<number>(
    typeof seedToken === "number" && seedToken > 0 ? seedToken : 0
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      fileExtractSeqRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (typeof seedToken !== "number" || seedToken <= 0) {
      return;
    }
    if (appliedSeedTokenRef.current === seedToken) {
      return;
    }
    appliedSeedTokenRef.current = seedToken;

    abortRef.current?.abort();
    abortRef.current = null;
    fileExtractSeqRef.current += 1;

    const seeded = clampInitialText(initialText);
    setSubMode("summarize");
    setSummarizeText(seeded.text);
    setSummarizeTitle(
      typeof initialTitle === "string"
        ? initialTitle.trim().slice(0, MAX_TITLE_CHARS)
        : ""
    );
    setWasTruncated(seeded.truncated);
    setTruncatedNoticeText(
      seeded.truncated
        ? `Nội dung vượt quá ${MAX_ASSIST_TEXT_CHARS.toLocaleString("vi-VN")} ký tự nên đã được tự động cắt gọn cho lượt xử lý này.`
        : null
    );
    setSummaryResult(null);
    setSavedGlossary(false);
    setIsLoading(false);
    setIsExtractingFile(false);
    setErrorMessage(null);
    setErrorCode(null);
    setSuccessMessage(null);
  }, [initialText, initialTitle, seedToken]);

  const clearFeedback = useCallback(() => {
    setErrorMessage(null);
    setErrorCode(null);
    setSuccessMessage(null);
  }, []);

  const triggerCopyFeedback = useCallback(
    async (textToCopy: string, target: "summary" | "polish") => {
      if (!textToCopy.trim()) return;
      clearFeedback();
      if (
        typeof navigator === "undefined" ||
        !navigator.clipboard ||
        typeof navigator.clipboard.writeText !== "function"
      ) {
        setErrorMessage(
          "Trình duyệt không hỗ trợ sao chép tự động. Vui lòng chọn nội dung và nhấn Ctrl+C."
        );
        return;
      }

      try {
        await navigator.clipboard.writeText(textToCopy);
        if (!mountedRef.current) return;
        setCopiedTarget(target);
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = window.setTimeout(() => {
          copyTimerRef.current = null;
          if (mountedRef.current) {
            setCopiedTarget(null);
          }
        }, COPY_FEEDBACK_MS);
      } catch {
        if (!mountedRef.current) return;
        setErrorMessage(
          "Không thể sao chép nội dung lúc này. Vui lòng chọn văn bản và nhấn Ctrl+C."
        );
      }
    },
    [clearFeedback]
  );

  const handleSelectLocalFile = useCallback(
    async (files: FileList | null) => {
      const file = files?.[0];
      if (!file) return;

      const seq = ++fileExtractSeqRef.current;
      clearFeedback();
      setIsExtractingFile(true);

      try {
        const extracted = await extractLocalDocumentText(file);
        if (!mountedRef.current || fileExtractSeqRef.current !== seq) {
          return;
        }
        setSummarizeText(extracted.text);
        setSummarizeTitle(extracted.sourceName.slice(0, MAX_TITLE_CHARS));
        setWasTruncated(extracted.truncated);
        setTruncatedNoticeText(
          extracted.truncated
            ? typeof extracted.pageCount === "number" &&
              extracted.pageCount > MAX_ASSIST_PDF_PAGES
              ? `Tài liệu có ${extracted.pageCount} trang nên đã lấy tối đa ${MAX_ASSIST_PDF_PAGES} trang đầu (giới hạn ${MAX_ASSIST_TEXT_CHARS.toLocaleString("vi-VN")} ký tự).`
              : `Nội dung vượt quá ${MAX_ASSIST_TEXT_CHARS.toLocaleString("vi-VN")} ký tự nên đã được tự động cắt gọn cho lượt xử lý này.`
            : null
        );
        setSummaryResult(null);
        setSavedGlossary(false);
      } catch (err) {
        if (!mountedRef.current || fileExtractSeqRef.current !== seq) {
          return;
        }
        if (err instanceof DocExtractError) {
          setErrorMessage(err.message);
          setErrorCode(err.code);
        } else {
          setErrorMessage(
            "Không thể đọc nội dung từ file này. Vui lòng thử file khác hoặc dán trực tiếp văn bản."
          );
          setErrorCode(null);
        }
      } finally {
        if (mountedRef.current && fileExtractSeqRef.current === seq) {
          setIsExtractingFile(false);
        }
      }
    },
    [clearFeedback]
  );

  const runAssistRequest = useCallback(
    async (
      payload: DocAssistRequestPayload,
      onSuccess: (data: unknown) => void
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setIsLoading(true);

      try {
        const outcome = await postDocAssistRequest(
          payload,
          getIdToken,
          controller.signal
        );
        if (!mountedRef.current || controller.signal.aborted) {
          return;
        }
        if (outcome.status === "aborted") {
          return;
        }
        if (outcome.status === "error") {
          setErrorMessage(outcome.message);
          return;
        }
        onSuccess(outcome.data);
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          if (mountedRef.current) {
            setIsLoading(false);
          }
        }
      }
    },
    [getIdToken]
  );

  const handleSubmitSummarize = useCallback(async () => {
    if (isDemoMode) {
      setErrorMessage(
        "Chế độ xem thử chưa hỗ trợ tóm tắt tài liệu. Vui lòng đăng nhập bằng tài khoản Google được cấp quyền."
      );
      setErrorCode(null);
      return;
    }

    clearFeedback();
    const trimmedText = summarizeText.trim();
    if (trimmedText.length < MIN_ASSIST_TEXT_CHARS) {
      setErrorMessage(
        `Vui lòng nhập ít nhất ${MIN_ASSIST_TEXT_CHARS} ký tự để tóm tắt tài liệu.`
      );
      return;
    }
    if (trimmedText.length > MAX_ASSIST_TEXT_CHARS) {
      setErrorMessage(
        `Nội dung tài liệu không được vượt quá ${MAX_ASSIST_TEXT_CHARS.toLocaleString("vi-VN")} ký tự.`
      );
      return;
    }

    const trimmedTitle = summarizeTitle.trim().slice(0, MAX_TITLE_CHARS);
    await runAssistRequest(
      {
        mode: "summarize",
        text: trimmedText,
        ...(trimmedTitle ? { title: trimmedTitle } : {}),
      },
      (rawData) => {
        const data = rawData as Partial<DocSummaryResult> | null;
        if (
          !data ||
          data.mode !== "summarize" ||
          typeof data.overview !== "string" ||
          !data.overview.trim()
        ) {
          setErrorMessage(
            "Không nhận được kết quả tóm tắt hợp lệ. Vui lòng thử lại."
          );
          return;
        }

        setSummaryResult({
          mode: "summarize",
          title:
            typeof data.title === "string" && data.title.trim()
              ? data.title.trim()
              : trimmedTitle || "Tóm tắt tài liệu",
          overview: data.overview.trim(),
          keyPoints: Array.isArray(data.keyPoints) ? data.keyPoints : [],
          actionItems: Array.isArray(data.actionItems) ? data.actionItems : [],
          glossary: Array.isArray(data.glossary) ? data.glossary : [],
        });
        setSavedGlossary(false);
      }
    );
  }, [
    clearFeedback,
    isDemoMode,
    runAssistRequest,
    summarizeText,
    summarizeTitle,
  ]);

  const handleSaveSummaryToNotes = useCallback(async () => {
    if (!summaryResult) return;
    if (isDemoMode || !user?.uid || !isFirebaseConfigured()) {
      setErrorMessage(
        "Vui lòng đăng nhập bằng tài khoản Google được cấp quyền để lưu vào Ghi chú."
      );
      return;
    }

    clearFeedback();
    setIsSavingNote(true);
    try {
      const nowMs = Date.now();
      const noteDoc: NoteDoc = {
        id: `doc-${makeItemId()}`.slice(0, 128),
        title: (summaryResult.title.trim() || "Tóm tắt tài liệu").slice(0, 200),
        content: formatSummaryAsNoteMarkdown(summaryResult).slice(0, 50000),
        tags: ["tài liệu", "tóm tắt"],
        pinned: false,
        ignoredLineKeys: [],
        createdAt: nowMs,
        updatedAt: nowMs,
      };
      const { toUpsert } = await saveNoteWithCalendarBatch(
        user.uid,
        noteDoc,
        [],
        new Date()
      );
      if (!mountedRef.current) return;

      setSuccessMessage(
        toUpsert.length > 0
          ? `Đã lưu tóm tắt vào Ghi chú "${noteDoc.title}" và đồng bộ ${toUpsert.length} mốc lịch.`
          : `Đã lưu tóm tắt vào Ghi chú "${noteDoc.title}".`
      );
    } catch {
      if (!mountedRef.current) return;
      setErrorMessage("Không thể lưu ghi chú lúc này. Vui lòng thử lại.");
    } finally {
      if (mountedRef.current) {
        setIsSavingNote(false);
      }
    }
  }, [clearFeedback, isDemoMode, summaryResult, user?.uid]);

  const handleSaveGlossaryToVocab = useCallback(async () => {
    if (!summaryResult || summaryResult.glossary.length === 0) return;
    if (isDemoMode || !user?.uid || !isFirebaseConfigured()) {
      setErrorMessage(
        "Vui lòng đăng nhập bằng tài khoản Google được cấp quyền để lưu thuật ngữ vào Từ vựng."
      );
      return;
    }

    const now = Date.now();
    const validEntries = summaryResult.glossary
      .map((item, idx) => {
        const word = item.term.trim().slice(0, 120);
        const meaningVi = item.meaningVi.trim().slice(0, 300);
        if (!word || !meaningVi) {
          return null;
        }
        const wordId = makeDocGlossaryWordId(now, idx);
        return {
          wordId,
          payload: {
            id: wordId,
            word,
            ipa: "",
            pos: "",
            meaningVi,
            exampleEn: "",
            exampleVi: "",
            tier: 750 as const,
            topic: "Tài liệu",
            isCustom: true,
            createdAt: now,
          },
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    if (validEntries.length === 0) {
      setErrorMessage("Không có thuật ngữ hợp lệ để lưu vào Từ vựng.");
      return;
    }

    clearFeedback();
    setIsSavingGlossary(true);
    try {
      const db = getFirestoreDb();
      for (let i = 0; i < validEntries.length; i += CUSTOM_VOCAB_BATCH_SIZE) {
        const chunk = validEntries.slice(i, i + CUSTOM_VOCAB_BATCH_SIZE);
        const batch = writeBatch(db);
        for (const entry of chunk) {
          const ref = doc(db, "users", user.uid, "customVocab", entry.wordId);
          batch.set(ref, entry.payload);
        }
        await batch.commit();
      }
      if (!mountedRef.current) return;
      setSavedGlossary(true);
      setSuccessMessage(
        `Đã lưu ${validEntries.length} thuật ngữ vào mục Từ của tôi.`
      );
    } catch {
      if (!mountedRef.current) return;
      setErrorMessage(
        "Không thể lưu thuật ngữ vào Từ vựng lúc này. Vui lòng thử lại."
      );
    } finally {
      if (mountedRef.current) {
        setIsSavingGlossary(false);
      }
    }
  }, [clearFeedback, isDemoMode, summaryResult, user?.uid]);

  const handleSubmitPolish = useCallback(async () => {
    if (isDemoMode) {
      setErrorMessage(
        "Chế độ xem thử chưa hỗ trợ rà soát văn phong. Vui lòng đăng nhập bằng tài khoản Google được cấp quyền."
      );
      setErrorCode(null);
      return;
    }

    clearFeedback();
    const trimmedText = polishText.trim();
    if (trimmedText.length < MIN_ASSIST_TEXT_CHARS) {
      setErrorMessage(
        `Vui lòng nhập ít nhất ${MIN_ASSIST_TEXT_CHARS} ký tự để rà soát văn phong.`
      );
      return;
    }
    if (trimmedText.length > MAX_ASSIST_TEXT_CHARS) {
      setErrorMessage(
        `Văn bản cần rà soát không được vượt quá ${MAX_ASSIST_TEXT_CHARS.toLocaleString("vi-VN")} ký tự.`
      );
      return;
    }

    await runAssistRequest(
      {
        mode: "polish",
        text: trimmedText,
        style: polishStyle,
      },
      (rawData) => {
        const data = rawData as Partial<DocPolishResult> | null;
        if (
          !data ||
          data.mode !== "polish" ||
          typeof data.revisedText !== "string" ||
          !data.revisedText.trim() ||
          typeof data.summaryVi !== "string"
        ) {
          setErrorMessage(
            "Không nhận được bản hiệu chỉnh hợp lệ. Vui lòng thử lại."
          );
          return;
        }

        setPolishResult({
          mode: "polish",
          revisedText: data.revisedText.trim(),
          summaryVi: data.summaryVi.trim(),
          edits: Array.isArray(data.edits) ? data.edits : [],
        });
      }
    );
  }, [clearFeedback, isDemoMode, polishStyle, polishText, runAssistRequest]);

  const summarizeCharCount = summarizeText.trim().length;
  const polishCharCount = polishText.trim().length;

  return (
    <div className="mt-4 space-y-4">
      {isDemoMode && (
        <div className="flex items-start gap-2.5 rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3.5 py-2.5 text-xs text-[var(--status-warn)]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.7} />
          <span>
            Chế độ xem thử chưa hỗ trợ tóm tắt tài liệu và rà soát văn phong. Vui lòng đăng nhập bằng tài khoản Google được cấp quyền để sử dụng tính năng này.
          </span>
        </div>
      )}

      {/* 2-submode segmented bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Chế độ trợ lý tài liệu"
          className="inline-flex w-full rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-1 sm:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subMode === "summarize"}
            disabled={isLoading || isExtractingFile}
            onClick={() => {
              setSubMode("summarize");
              clearFeedback();
            }}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors sm:flex-initial ${
              subMode === "summarize"
                ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-xs"
                : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
            <span>Tóm tắt tài liệu</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subMode === "polish"}
            disabled={isLoading || isExtractingFile}
            onClick={() => {
              setSubMode("polish");
              clearFeedback();
            }}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors sm:flex-initial ${
              subMode === "polish"
                ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-xs"
                : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
            }`}
          >
            <Wand2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
            <span>Soát báo cáo & Email</span>
          </button>
        </div>

        <span className="text-xs text-[var(--text-muted)]">
          Hỗ trợ tiếng Việt và tiếng Anh
        </span>
      </div>

      {subMode === "summarize" ? (
        <div className="space-y-3">
          {/* Local file picker */}
          <div className="flex flex-col gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/45 p-3 sm:flex-row sm:items-center sm:justify-between">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown"
              disabled={isLoading || isExtractingFile}
              className="sr-only"
              onChange={(e) => {
                void handleSelectLocalFile(e.target.files);
                e.currentTarget.value = "";
              }}
            />

            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-medium text-[var(--text)]">
                Lấy chữ trực tiếp từ file tài liệu
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Hỗ trợ PDF (có lớp chữ), Word (.docx), TXT hoặc MD tối đa 15 MB.
              </p>
            </div>

            <button
              type="button"
              disabled={isLoading || isExtractingFile}
              onClick={() => fileInputRef.current?.click()}
              className="ui-btn-outline h-10 w-full shrink-0 px-3 text-xs sm:h-9 sm:w-auto"
            >
              {isExtractingFile ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.7} />
              ) : (
                <FileUp className="h-3.5 w-3.5" strokeWidth={1.7} />
              )}
              <span>
                {isExtractingFile
                  ? "Đang đọc file..."
                  : "Tải file PDF / Word / TXT"}
              </span>
            </button>
          </div>

          {/* Optional title */}
          <div className="space-y-1.5">
            <label
              htmlFor={titleInputId}
              className="block text-xs font-medium text-[var(--text)]"
            >
              Tiêu đề tài liệu (tùy chọn)
            </label>
            <input
              id={titleInputId}
              type="text"
              maxLength={MAX_TITLE_CHARS}
              disabled={isLoading || isExtractingFile}
              value={summarizeTitle}
              onChange={(e) => setSummarizeTitle(e.target.value)}
              placeholder="Tiêu đề tài liệu (tùy chọn)..."
              className="ui-input h-9 px-3 text-sm"
            />
          </div>

          {/* Document text input */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={summarizeTextareaId}
                className="block text-xs font-medium text-[var(--text)]"
              >
                Nội dung cần tóm tắt
              </label>

              <div className="flex items-center gap-2">
                {(summarizeText.length > 0 || summarizeTitle.length > 0) && (
                  <button
                    type="button"
                    disabled={isLoading || isExtractingFile}
                    onClick={() => {
                      fileExtractSeqRef.current += 1;
                      setSummarizeText("");
                      setSummarizeTitle("");
                      setWasTruncated(false);
                      setTruncatedNoticeText(null);
                      clearFeedback();
                    }}
                    className="ui-btn-ghost h-6 px-2 text-[11px]"
                  >
                    <Trash2 className="h-3 w-3" strokeWidth={1.7} />
                    <span>Xóa</span>
                  </button>
                )}
                <span
                  className={`tabular-nums text-[11px] ${
                    summarizeCharCount > MAX_ASSIST_TEXT_CHARS
                      ? "font-medium text-[var(--status-err)]"
                      : "text-[var(--text-muted)]"
                  }`}
                >
                  {summarizeCharCount.toLocaleString("vi-VN")} /{" "}
                  {MAX_ASSIST_TEXT_CHARS.toLocaleString("vi-VN")} ký tự
                </span>
              </div>
            </div>

            <textarea
              id={summarizeTextareaId}
              rows={8}
              disabled={isLoading || isExtractingFile}
              value={summarizeText}
              onChange={(e) => {
                setSummarizeText(e.target.value);
                if (wasTruncated) {
                  setWasTruncated(false);
                  setTruncatedNoticeText(null);
                }
              }}
              placeholder="Dán nội dung tài liệu, slide, báo cáo cần tóm tắt (tối thiểu 20 ký tự)..."
              className="ui-input min-h-[190px] resize-y p-3 text-sm leading-relaxed"
            />

            {wasTruncated && truncatedNoticeText && (
              <div className="flex items-start gap-2 rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 py-2 text-xs text-[var(--status-warn)]">
                <AlertCircle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                  strokeWidth={1.7}
                />
                <span>{truncatedNoticeText}</span>
              </div>
            )}
          </div>

          {/* Primary actions */}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
            {isLoading && (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="ui-btn-outline h-10 w-full px-3.5 text-xs sm:h-9 sm:w-auto"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Hủy</span>
              </button>
            )}

            <button
              type="button"
              disabled={
                isDemoMode ||
                isLoading ||
                isExtractingFile ||
                !summarizeText.trim()
              }
              onClick={() => {
                void handleSubmitSummarize();
              }}
              className="ui-btn-primary h-10 w-full px-4 text-xs sm:h-9 sm:w-auto"
            >
              {isLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
              ) : (
                <Sparkles className="h-4 w-4" strokeWidth={1.7} />
              )}
              <span>
                {isLoading ? "Đang tóm tắt..." : "Tóm tắt tài liệu"}
              </span>
            </button>
          </div>

          {/* Summary results */}
          {summaryResult && (
            <div className="bento-tile bento-cream space-y-3.5 p-4 sm:p-5">
              <div className="flex flex-col gap-3 border-b border-[var(--w-cream-line)] pb-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.06em] bento-muted">
                    Kết quả tóm tắt
                  </p>
                  <h2 className="font-editorial truncate text-lg font-semibold tracking-tight text-[var(--w-cream-ink)]">
                    {summaryResult.title}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void triggerCopyFeedback(
                        formatSummaryAsNoteMarkdown(summaryResult),
                        "summary"
                      );
                    }}
                    className="ui-btn-outline h-9 border-[var(--w-cream-line)] px-3 text-xs sm:h-8"
                  >
                    {copiedTarget === "summary" ? (
                      <Check className="h-3.5 w-3.5" strokeWidth={1.7} />
                    ) : (
                      <Copy className="h-3.5 w-3.5" strokeWidth={1.7} />
                    )}
                    <span>
                      {copiedTarget === "summary"
                        ? "Đã sao chép"
                        : "Sao chép tóm tắt"}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={isSavingNote || isDemoMode}
                    onClick={() => {
                      void handleSaveSummaryToNotes();
                    }}
                    className="ui-btn-outline h-9 border-[var(--w-cream-line)] px-3 text-xs sm:h-8"
                  >
                    {isSavingNote ? (
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        strokeWidth={1.7}
                      />
                    ) : (
                      <NotebookPen className="h-3.5 w-3.5" strokeWidth={1.7} />
                    )}
                    <span>
                      {isSavingNote ? "Đang lưu..." : "Lưu vào Ghi chú"}
                    </span>
                  </button>

                  {summaryResult.glossary.length > 0 && (
                    <button
                      type="button"
                      disabled={isSavingGlossary || savedGlossary || isDemoMode}
                      onClick={() => {
                        void handleSaveGlossaryToVocab();
                      }}
                      className="ui-btn-primary h-9 px-3 text-xs sm:h-8"
                    >
                      {isSavingGlossary ? (
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin"
                          strokeWidth={1.7}
                        />
                      ) : savedGlossary ? (
                        <Check className="h-3.5 w-3.5" strokeWidth={1.7} />
                      ) : (
                        <BookOpen className="h-3.5 w-3.5" strokeWidth={1.7} />
                      )}
                      <span>
                        {isSavingGlossary
                          ? "Đang lưu..."
                          : savedGlossary
                            ? "Đã lưu vào Từ vựng"
                            : "Lưu thuật ngữ vào Từ vựng"}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Overview card */}
              <div className="rounded-2xl border border-[var(--w-cream-line)] bg-[var(--surface)]/85 p-3.5 text-[var(--text)]">
                <h3 className="text-xs font-semibold text-[var(--text)]">
                  Tổng quan
                </h3>
                <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[var(--text)]">
                  {summaryResult.overview}
                </p>
              </div>

              {/* Key points */}
              {summaryResult.keyPoints.length > 0 && (
                <div className="rounded-2xl border border-[var(--w-cream-line)] bg-[var(--surface)]/85 p-3.5 text-[var(--text)]">
                  <h3 className="text-xs font-semibold text-[var(--text)]">
                    Ý chính cần nhớ
                  </h3>
                  <ul className="mt-2 space-y-1.5 text-sm text-[var(--text)]">
                    {summaryResult.keyPoints.map((point, idx) => (
                      <li key={`${idx}-${point.slice(0, 24)}`} className="flex gap-2">
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--text-subtle)]" />
                        <span className="leading-relaxed">{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Action items */}
              {summaryResult.actionItems.length > 0 && (
                <div className="rounded-2xl border border-[var(--w-cream-line)] bg-[var(--surface)]/85 p-3.5 text-[var(--text)]">
                  <div className="flex items-center gap-1.5">
                    <ListChecks
                      className="h-3.5 w-3.5 text-[var(--text-muted)]"
                      strokeWidth={1.7}
                    />
                    <h3 className="text-xs font-semibold text-[var(--text)]">
                      Việc cần làm
                    </h3>
                  </div>
                  <ul className="mt-2 space-y-1.5 text-sm text-[var(--text)]">
                    {summaryResult.actionItems.map((item, idx) => (
                      <li
                        key={`${idx}-${item.slice(0, 24)}`}
                        className="flex items-start gap-2"
                      >
                        <span
                          aria-hidden="true"
                          className="mt-1 inline-block h-3.5 w-3.5 shrink-0 rounded border border-[var(--border-strong)] bg-[var(--surface-muted)]"
                        />
                        <span className="leading-relaxed">{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Glossary */}
              {summaryResult.glossary.length > 0 && (
                <div className="rounded-2xl border border-[var(--w-cream-line)] bg-[var(--surface)]/85 p-3.5 text-[var(--text)]">
                  <h3 className="text-xs font-semibold text-[var(--text)]">
                    Thuật ngữ chuyên ngành
                  </h3>
                  <dl className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {summaryResult.glossary.map((entry, idx) => (
                      <div
                        key={`${idx}-${entry.term}`}
                        className="rounded-xl border border-[var(--w-cream-line)] bg-[var(--surface)] px-3 py-2"
                      >
                        <dt className="text-xs font-semibold text-[var(--text)]">
                          {entry.term}
                        </dt>
                        <dd className="mt-0.5 text-xs leading-relaxed text-[var(--text-muted)]">
                          {entry.meaningVi}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {/* Style preset picker */}
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[var(--text)]">
              Phong cách hiệu chỉnh
            </span>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {POLISH_STYLE_OPTIONS.map((option) => {
                const active = polishStyle === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={isLoading}
                    aria-pressed={active}
                    onClick={() => setPolishStyle(option.id)}
                    className={
                      active
                        ? "ui-btn-primary h-9 px-2.5 text-xs"
                        : "ui-btn-outline h-9 px-2.5 text-xs"
                    }
                  >
                    <span className="truncate">{option.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Draft textarea */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={polishTextareaId}
                className="block text-xs font-medium text-[var(--text)]"
              >
                Văn bản cần rà soát
              </label>

              <div className="flex items-center gap-2">
                {polishText.length > 0 && (
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => {
                      setPolishText("");
                      clearFeedback();
                    }}
                    className="ui-btn-ghost h-6 px-2 text-[11px]"
                  >
                    <Trash2 className="h-3 w-3" strokeWidth={1.7} />
                    <span>Xóa</span>
                  </button>
                )}
                <span
                  className={`tabular-nums text-[11px] ${
                    polishCharCount > MAX_ASSIST_TEXT_CHARS
                      ? "font-medium text-[var(--status-err)]"
                      : "text-[var(--text-muted)]"
                  }`}
                >
                  {polishCharCount.toLocaleString("vi-VN")} /{" "}
                  {MAX_ASSIST_TEXT_CHARS.toLocaleString("vi-VN")} ký tự
                </span>
              </div>
            </div>

            <textarea
              id={polishTextareaId}
              rows={8}
              disabled={isLoading}
              value={polishText}
              onChange={(e) => setPolishText(e.target.value)}
              placeholder="Dán đoạn báo cáo đồ án hoặc email cần rà soát văn phong..."
              className="ui-input min-h-[190px] resize-y p-3 text-sm leading-relaxed"
            />

            <p className="text-[11px] text-[var(--text-muted)]">
              Gợi ý: mỗi lượt nên gửi khoảng 1–2 trang (dưới 6.000 ký tự) để nhận xét chi tiết và sát mạch văn nhất.
            </p>
          </div>

          {/* Primary actions */}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
            {isLoading && (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="ui-btn-outline h-10 w-full px-3.5 text-xs sm:h-9 sm:w-auto"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Hủy</span>
              </button>
            )}

            <button
              type="button"
              disabled={isDemoMode || isLoading || !polishText.trim()}
              onClick={() => {
                void handleSubmitPolish();
              }}
              className="ui-btn-primary h-10 w-full px-4 text-xs sm:h-9 sm:w-auto"
            >
              {isLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
              ) : (
                <Wand2 className="h-4 w-4" strokeWidth={1.7} />
              )}
              <span>{isLoading ? "Đang rà soát..." : "Rà soát văn phong"}</span>
            </button>
          </div>

          {/* Polish results */}
          {polishResult && (
            <div className="space-y-3 pt-1">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[var(--text)]">
                    Bản đã chỉnh sửa
                  </h3>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void triggerCopyFeedback(
                          polishResult.revisedText,
                          "polish"
                        );
                      }}
                      className="ui-btn-outline h-9 px-3 text-xs sm:h-8"
                    >
                      {copiedTarget === "polish" ? (
                        <Check className="h-3.5 w-3.5" strokeWidth={1.7} />
                      ) : (
                        <Copy className="h-3.5 w-3.5" strokeWidth={1.7} />
                      )}
                      <span>
                        {copiedTarget === "polish"
                          ? "Đã sao chép"
                          : "Sao chép bản sửa"}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setPolishText(polishResult.revisedText);
                        clearFeedback();
                      }}
                      className="ui-btn-primary h-9 px-3 text-xs sm:h-8"
                    >
                      <Replace className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>Thay vào ô nhập</span>
                    </button>
                  </div>
                </div>

                <div className="rounded-md border border-[var(--border)] bg-[var(--surface-muted)]/45 p-3 whitespace-pre-wrap text-sm leading-relaxed text-[var(--text)]">
                  {polishResult.revisedText}
                </div>
              </div>

              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3.5">
                <h3 className="text-xs font-semibold text-[var(--text)]">
                  Nhận xét tổng quan
                </h3>
                <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-muted)]">
                  {polishResult.summaryVi}
                </p>
              </div>

              {polishResult.edits.length > 0 && (
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-2.5">
                  <h3 className="text-xs font-semibold text-[var(--text)]">
                    Các điểm đã chỉnh sửa
                  </h3>

                  <ul className="space-y-2">
                    {polishResult.edits.map((edit, idx) => (
                      <li
                        key={`${idx}-${edit.original.slice(0, 20)}`}
                        className="rounded-md border border-[var(--border)] bg-[var(--surface-muted)]/35 p-2.5 text-xs space-y-1.5"
                      >
                        <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:gap-2">
                          <span className="text-[var(--text-muted)] line-through">
                            {edit.original}
                          </span>
                          <ArrowRight
                            className="hidden h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] sm:mt-0.5 sm:inline"
                            strokeWidth={1.7}
                          />
                          <span className="font-medium text-[var(--text)]">
                            {edit.improved}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          Lý do: {edit.reasonVi}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Error & Success Banners */}
      {errorMessage && (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-lg border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-3.5 py-2.5 text-xs text-[var(--status-err)] sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              strokeWidth={1.7}
            />
            <span>{errorMessage}</span>
          </div>

          {errorCode === "SCANNED_PDF" && onSwitchToOcr && (
            <button
              type="button"
              onClick={onSwitchToOcr}
              className="ui-btn-outline h-8 w-full shrink-0 px-3 text-xs sm:w-auto"
            >
              <span>Mở tab Trích chữ (OCR)</span>
            </button>
          )}
        </div>
      )}

      {successMessage && !errorMessage && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-3.5 py-2.5 text-xs text-[var(--status-ok)]"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.7} />
          <span>{successMessage}</span>
        </div>
      )}
    </div>
  );
}
