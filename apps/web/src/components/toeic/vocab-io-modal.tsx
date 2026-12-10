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
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  MAX_VOCAB_IMPORT_BYTES,
  MAX_VOCAB_IMPORT_ROWS,
  exportVocabToAnkiTsv,
  exportVocabToCsv,
  parseVocabImportText,
  type ParsedCustomVocabDraft,
} from "@/lib/toeic/vocab-io";
import type { VocabTier, VocabWord } from "@/types/domain";

export interface VocabIoModalProps {
  open: boolean;
  onClose: () => void;
  defaultTier: VocabTier;
  customWords: readonly VocabWord[];
  activePoolWords: readonly VocabWord[];
  allWords: readonly VocabWord[];
  existingStarterWords: readonly string[];
  onImportWords: (items: ParsedCustomVocabDraft[]) => Promise<void>;
}

type ModalTabId = "import" | "export";
type ExportScopeId = "custom" | "active" | "all";

const TIER_OPTIONS: readonly VocabTier[] = [450, 600, 750, 900];
const DOWNLOAD_URL_REVOKE_MS = 1500;

function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    if (typeof FileReader === "undefined") {
      reject(new Error("Trình duyệt không hỗ trợ đọc tệp."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      resolve(typeof reader.result === "string" ? reader.result : "");
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error("Không thể đọc nội dung tệp."));
    };
    reader.readAsText(file, "utf-8");
  });
}

function isSupportedImportFile(file: File): boolean {
  const name = file.name.trim().toLowerCase();
  if (/\.(csv|tsv|txt)$/.test(name)) {
    return true;
  }
  if (name.includes(".")) {
    return false;
  }
  const mime = (file.type || "").toLowerCase();
  return (
    mime === "text/csv" ||
    mime === "text/tab-separated-values" ||
    mime === "text/plain"
  );
}

function getUtf8ByteLength(text: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text).byteLength;
  }
  return text.length * 2;
}

function resolveDefaultExportScope(
  customCount: number,
  activeCount: number
): ExportScopeId {
  if (customCount > 0) return "custom";
  if (activeCount > 0) return "active";
  return "all";
}

export function VocabIoModal({
  open,
  onClose,
  defaultTier,
  customWords,
  activePoolWords,
  allWords,
  existingStarterWords,
  onImportWords,
}: VocabIoModalProps) {
  const titleId = useId();
  const fileInputId = useId();
  const textareaId = useId();
  const tierSelectId = useId();

  const [activeTab, setActiveTab] = useState<ModalTabId>("import");
  const [importTier, setImportTier] = useState<VocabTier>(defaultTier);
  const [rawText, setRawText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [skipStarterDuplicates, setSkipStarterDuplicates] = useState(false);
  const [importing, setImporting] = useState(false);

  const [exportScope, setExportScope] = useState<ExportScopeId>(() =>
    resolveDefaultExportScope(customWords.length, activePoolWords.length)
  );
  const [exportError, setExportError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const openRef = useRef(open);
  const prevOpenRef = useRef(open);
  const readSeqRef = useRef(0);
  const activeObjectUrlsRef = useRef<Set<string>>(new Set());
  const revokeTimersRef = useRef<number[]>([]);

  openRef.current = open;

  const revokeAllObjectUrls = useCallback(() => {
    for (const timerId of revokeTimersRef.current) {
      window.clearTimeout(timerId);
    }
    revokeTimersRef.current = [];
    for (const url of activeObjectUrlsRef.current) {
      if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(url);
      }
    }
    activeObjectUrlsRef.current.clear();
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      readSeqRef.current += 1;
      revokeAllObjectUrls();
    };
  }, [revokeAllObjectUrls]);

  // Reset transient state cleanly when modal closes or transitions open
  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = open;

    if (!open && wasOpen) {
      readSeqRef.current += 1;
      setActiveTab("import");
      setRawText("");
      setFileName(null);
      setFileError(null);
      setSubmitError(null);
      setExportError(null);
      setSkipStarterDuplicates(false);
      return;
    }

    if (open && !wasOpen) {
      setImportTier(defaultTier);
      setExportScope(
        resolveDefaultExportScope(customWords.length, activePoolWords.length)
      );
      setFileError(null);
      setSubmitError(null);
      setExportError(null);
    }
  }, [open, defaultTier, customWords.length, activePoolWords.length]);

  // Escape to close when not saving
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !importing) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, importing, onClose]);

  const existingCustomWords = useMemo(
    () => customWords.map((w) => w.word),
    [customWords]
  );

  const preview = useMemo(
    () =>
      parseVocabImportText(rawText, {
        defaultTier: importTier,
        existingCustomWords,
        existingStarterWords,
        skipStarterDuplicates,
      }),
    [
      rawText,
      importTier,
      existingCustomWords,
      existingStarterWords,
      skipStarterDuplicates,
    ]
  );

  const exportWords = useMemo(() => {
    if (exportScope === "custom") return customWords;
    if (exportScope === "active") return activePoolWords;
    return allWords;
  }, [exportScope, customWords, activePoolWords, allWords]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setFileError(null);
    setSubmitError(null);

    if (!isSupportedImportFile(file)) {
      readSeqRef.current += 1;
      setFileError("Chỉ hỗ trợ tệp .csv, .tsv hoặc .txt (xuất từ Anki).");
      return;
    }

    if (file.size === 0) {
      readSeqRef.current += 1;
      setFileError("Tệp đang trống. Vui lòng chọn tệp có dữ liệu từ vựng.");
      return;
    }

    if (file.size > MAX_VOCAB_IMPORT_BYTES) {
      readSeqRef.current += 1;
      setFileError(
        "Tệp vượt quá giới hạn 1 MB. Vui lòng chia nhỏ danh sách và thử lại."
      );
      return;
    }

    const seq = ++readSeqRef.current;
    try {
      const content = await readFileAsText(file);
      if (!mountedRef.current || readSeqRef.current !== seq || !openRef.current) {
        return;
      }
      if (getUtf8ByteLength(content) > MAX_VOCAB_IMPORT_BYTES) {
        setFileError(
          "Nội dung tệp vượt quá giới hạn 1 MB. Vui lòng chia nhỏ danh sách và thử lại."
        );
        return;
      }
      setRawText(content);
      setFileName(file.name);
      setFileError(null);
    } catch {
      if (!mountedRef.current || readSeqRef.current !== seq || !openRef.current) {
        return;
      }
      setFileError("Không thể đọc tệp đã chọn. Vui lòng thử lại hoặc dán trực tiếp.");
    }
  };

  const handleClearInput = () => {
    readSeqRef.current += 1;
    setRawText("");
    setFileName(null);
    setFileError(null);
    setSubmitError(null);
    setSkipStarterDuplicates(false);
  };

  const handleImportSubmit = async () => {
    if (importing || preview.validItems.length === 0) return;
    setSubmitError(null);
    setImporting(true);
    try {
      await onImportWords(preview.validItems);
      if (!mountedRef.current) return;
      onClose();
    } catch (err) {
      if (!mountedRef.current) return;
      const msg =
        err instanceof Error && err.message.trim()
          ? err.message
          : "Không thể nhập danh sách từ lúc này. Vui lòng thử lại.";
      setSubmitError(msg);
    } finally {
      if (mountedRef.current) {
        setImporting(false);
      }
    }
  };

  const triggerDownload = useCallback(
    (content: string, filename: string, mimeType: string) => {
      setExportError(null);
      if (
        typeof URL === "undefined" ||
        typeof URL.createObjectURL !== "function"
      ) {
        setExportError("Trình duyệt hiện tại không hỗ trợ tải tệp xuống.");
        return;
      }

      const payload = new Blob([content], { type: mimeType });
      const objectUrl = URL.createObjectURL(payload);
      activeObjectUrlsRef.current.add(objectUrl);

      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      anchor.style.display = "none";
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);

      const timerId = window.setTimeout(() => {
        if (typeof URL.revokeObjectURL === "function") {
          URL.revokeObjectURL(objectUrl);
        }
        activeObjectUrlsRef.current.delete(objectUrl);
        revokeTimersRef.current = revokeTimersRef.current.filter(
          (id) => id !== timerId
        );
      }, DOWNLOAD_URL_REVOKE_MS);
      revokeTimersRef.current.push(timerId);
    },
    []
  );

  const handleExportCsv = () => {
    if (exportWords.length === 0) return;
    const csv = exportVocabToCsv(exportWords);
    triggerDownload(
      csv,
      `nook-toeic-vocab-${exportScope}.csv`,
      "text/csv;charset=utf-8"
    );
  };

  const handleExportAnki = () => {
    if (exportWords.length === 0) return;
    const tsv = exportVocabToAnkiTsv(exportWords);
    triggerDownload(
      tsv,
      `nook-toeic-vocab-${exportScope}-anki.txt`,
      "text/plain;charset=utf-8"
    );
  };

  if (!open) {
    return null;
  }

  const hasText = rawText.trim().length > 0;
  const previewRows = preview.validItems.slice(0, 6);
  const combinedErrors = [
    ...(fileError ? [fileError] : []),
    ...(submitError ? [submitError] : []),
    ...preview.errors,
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div
        data-testid="vocab-io-backdrop"
        className="fixed inset-0 bg-black/45"
        onClick={() => {
          if (!importing) {
            onClose();
          }
        }}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="ui-card relative z-10 max-h-[88dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl rounded-b-none border-b-0 pb-safe shadow-lg sm:rounded-[10px] sm:border-b sm:pb-0"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3.5 sm:px-5 sm:py-4">
          <div>
            <h2
              id={titleId}
              className="text-sm font-semibold tracking-tight text-[var(--text)]"
            >
              Nhập / Xuất danh sách từ vựng
            </h2>
            <p className="text-xs text-[var(--text-subtle)]">
              Hỗ trợ tệp CSV (Excel) và bộ thẻ văn bản xuất từ Anki (.txt, .tsv)
            </p>
          </div>
          <button
            type="button"
            disabled={importing}
            onClick={onClose}
            aria-label="Đóng hộp thoại nhập xuất từ vựng"
            className="ui-btn-ghost h-8 w-8 p-0"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </div>

        {/* Modal Tab Switcher */}
        <div className="border-b border-[var(--border)] px-4 py-2.5 sm:px-5 sm:py-3">
          <div
            role="tablist"
            aria-label="Chọn thao tác nhập hoặc xuất"
            className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-1 sm:inline-grid"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "import"}
              disabled={importing}
              onClick={() => setActiveTab("import")}
              className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === "import"
                  ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-xs"
                  : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
              }`}
            >
              <Upload className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Nhập danh sách</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "export"}
              disabled={importing}
              onClick={() => setActiveTab("export")}
              className={`flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === "export"
                  ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-xs"
                  : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
              }`}
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Xuất danh sách</span>
            </button>
          </div>
        </div>

        {/* Body */}
        {activeTab === "import" ? (
          <div className="space-y-4 p-4 sm:p-5">
            {/* File Upload + Default Tier */}
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label
                  htmlFor={fileInputId}
                  className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
                >
                  Chọn tệp CSV, TSV hoặc TXT (tối đa 1 MB)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id={fileInputId}
                    type="file"
                    accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
                    disabled={importing}
                    onChange={(e) => {
                      void handleFileChange(e);
                    }}
                    className="ui-input h-10 min-w-0 flex-1 cursor-pointer px-2.5 py-2 text-xs file:mr-2.5 file:cursor-pointer file:rounded file:border file:border-[var(--border)] file:bg-[var(--surface-muted)] file:px-2 file:py-0.5 file:text-[11px] file:font-medium file:text-[var(--text)] sm:h-9 sm:py-1.5"
                  />
                  {hasText && (
                    <button
                      type="button"
                      disabled={importing}
                      onClick={handleClearInput}
                      aria-label="Xóa nội dung đã nhập"
                      className="ui-btn-outline h-10 shrink-0 px-2.5 text-xs sm:h-9"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                    </button>
                  )}
                </div>
                {fileName && (
                  <p className="mt-1 truncate text-[11px] text-[var(--text-subtle)]">
                    Đã tải tệp: {fileName}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor={tierSelectId}
                  className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
                >
                  Mốc mặc định
                </label>
                <select
                  id={tierSelectId}
                  value={importTier}
                  disabled={importing}
                  onChange={(e) =>
                    setImportTier(Number(e.target.value) as VocabTier)
                  }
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

            {/* Textarea Paste */}
            <div>
              <label
                htmlFor={textareaId}
                className="mb-1 block text-xs font-medium text-[var(--text-muted)]"
              >
                Hoặc dán danh sách từ (CSV / Anki)
              </label>
              <textarea
                id={textareaId}
                rows={5}
                value={rawText}
                disabled={importing}
                onChange={(e) => {
                  readSeqRef.current += 1;
                  setRawText(e.target.value);
                  setFileName(null);
                  setFileError(null);
                  setSubmitError(null);
                }}
                placeholder={
                  "word,meaningVi,ipa,pos,tier\nschedule,lịch trình,/ˈskedʒ.uːl/,n.,450\nnegotiate\tđàm phán\t/nəˈɡoʊ.ʃi.eɪt/\tv.\t750"
                }
                className="ui-input min-h-[116px] px-3 py-2 font-mono text-xs"
              />
              <p className="mt-1 text-[11px] text-[var(--text-subtle)]">
                Hỗ trợ bảng có dòng tiêu đề hoặc không tiêu đề (từ, nghĩa, phiên âm, từ loại, mốc, chủ đề, ví dụ). Tối đa {MAX_VOCAB_IMPORT_ROWS} từ mỗi lần nhập.
              </p>
            </div>

            {/* Live Counts & Starter Overlap Option */}
            {hasText && (
              <div className="space-y-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-medium text-[var(--text)]">
                    Định dạng:{" "}
                    {preview.formatDetected === "anki_tsv"
                      ? "Anki (Tab)"
                      : "CSV"}
                  </span>
                  <span
                    className="tabular-nums rounded border px-2 py-0.5 font-medium"
                    style={{
                      backgroundColor: "var(--status-ok-bg)",
                      borderColor: "var(--status-ok-border)",
                      color: "var(--status-ok)",
                    }}
                  >
                    Hợp lệ: {preview.validItems.length}
                  </span>
                  <span className="tabular-nums rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 font-medium text-[var(--text-muted)]">
                    Trùng lặp: {preview.duplicateCount}
                  </span>
                  <span
                    className="tabular-nums rounded border px-2 py-0.5 font-medium"
                    style={
                      preview.invalidCount > 0
                        ? {
                            backgroundColor: "var(--status-err-bg)",
                            borderColor: "var(--status-err-border)",
                            color: "var(--status-err)",
                          }
                        : {
                            backgroundColor: "var(--surface)",
                            borderColor: "var(--border)",
                            color: "var(--text-muted)",
                          }
                    }
                  >
                    Không hợp lệ: {preview.invalidCount}
                  </span>
                </div>

                {preview.cappedCount > 0 && (
                  <p
                    className="rounded border px-2.5 py-1.5 text-[11px]"
                    style={{
                      backgroundColor: "var(--status-warn-bg)",
                      borderColor: "var(--status-warn-border)",
                      color: "var(--status-warn)",
                    }}
                  >
                    Mỗi lần nhập tối đa {MAX_VOCAB_IMPORT_ROWS} từ. Đã giữ lại{" "}
                    {MAX_VOCAB_IMPORT_ROWS} từ đầu tiên và bỏ qua{" "}
                    {preview.cappedCount} từ vượt quá.
                  </p>
                )}

                {preview.starterOverlapCount > 0 && (
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text)]">
                    <input
                      type="checkbox"
                      checked={skipStarterDuplicates}
                      disabled={importing}
                      onChange={(e) =>
                        setSkipStarterDuplicates(e.target.checked)
                      }
                      className="h-4 w-4 rounded border border-[var(--border-strong)] accent-[var(--accent)]"
                    />
                    <span>
                      Bỏ qua từ đã có trong bộ 120 từ cơ bản (
                      {preview.starterOverlapCount} từ)
                    </span>
                  </label>
                )}
              </div>
            )}

            {/* Errors */}
            {combinedErrors.length > 0 && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs"
                style={{
                  backgroundColor: "var(--status-err-bg)",
                  borderColor: "var(--status-err-border)",
                  color: "var(--status-err)",
                }}
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.7} />
                <ul className="space-y-0.5">
                  {combinedErrors.map((msg, idx) => (
                    <li key={idx}>{msg}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Preview Table (first 6 rows) */}
            {previewRows.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-[var(--text-subtle)]">
                  <span>Xem trước dữ liệu sẽ nhập</span>
                  {preview.validItems.length > 6 && (
                    <span className="tabular-nums">
                      Hiển thị 6 / {preview.validItems.length} từ hợp lệ
                    </span>
                  )}
                </div>
                <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-[var(--border)] bg-[var(--surface-muted)] text-[11px] text-[var(--text-muted)]">
                      <tr>
                        <th className="px-3 py-2 font-medium">Từ</th>
                        <th className="px-3 py-2 font-medium">Nghĩa tiếng Việt</th>
                        <th className="px-3 py-2 font-medium">Phiên âm / Loại</th>
                        <th className="px-3 py-2 font-medium">Mốc</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {previewRows.map((item, idx) => (
                        <tr key={`${item.word}-${idx}`}>
                          <td className="px-3 py-2 font-medium text-[var(--text)]">
                            {item.word}
                          </td>
                          <td className="px-3 py-2 text-[var(--text-muted)]">
                            {item.meaningVi}
                          </td>
                          <td className="px-3 py-2 text-[var(--text-subtle)]">
                            {[item.ipa, item.pos].filter(Boolean).join(" · ") || "—"}
                          </td>
                          <td className="tabular-nums px-3 py-2 text-[var(--text-muted)]">
                            {item.tier === 900 ? "900+" : item.tier}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Footer Actions */}
            <div className="flex flex-col-reverse gap-2 border-t border-[var(--border)] pt-3 sm:flex-row sm:items-center sm:justify-end">
              <button
                type="button"
                disabled={importing}
                onClick={onClose}
                className="ui-btn-outline h-10 w-full px-3.5 text-xs sm:h-9 sm:w-auto"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={importing || preview.validItems.length === 0}
                onClick={() => {
                  void handleImportSubmit();
                }}
                className="ui-btn-primary h-10 w-full px-4 text-xs sm:h-9 sm:w-auto"
              >
                {importing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.7} />
                    <span>Đang lưu từ vựng...</span>
                  </>
                ) : (
                  <>
                    <Upload className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>
                      {preview.validItems.length > 0
                        ? `Nhập ${preview.validItems.length} từ vào Từ của tôi`
                        : "Nhập từ vào Từ của tôi"}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        ) : (
          /* EXPORT TAB */
          <div className="space-y-4 p-4 sm:p-5">
            <fieldset className="space-y-2">
              <legend className="text-xs font-medium text-[var(--text-muted)]">
                Chọn phạm vi từ vựng muốn xuất
              </legend>

              <div className="grid gap-2 sm:grid-cols-3">
                <label className="ui-option-hover flex cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-xs">
                  <span className="flex items-center gap-2 font-medium text-[var(--text)]">
                    <input
                      type="radio"
                      name="vocab-export-scope"
                      value="custom"
                      checked={exportScope === "custom"}
                      onChange={() => setExportScope("custom")}
                      className="accent-[var(--accent)]"
                    />
                    <span>Từ của tôi</span>
                  </span>
                  <span className="tabular-nums text-[11px] text-[var(--text-subtle)]">
                    {customWords.length}
                  </span>
                </label>

                <label className="ui-option-hover flex cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-xs">
                  <span className="flex items-center gap-2 font-medium text-[var(--text)]">
                    <input
                      type="radio"
                      name="vocab-export-scope"
                      value="active"
                      checked={exportScope === "active"}
                      onChange={() => setExportScope("active")}
                      className="accent-[var(--accent)]"
                    />
                    <span>Mốc đang xem</span>
                  </span>
                  <span className="tabular-nums text-[11px] text-[var(--text-subtle)]">
                    {activePoolWords.length}
                  </span>
                </label>

                <label className="ui-option-hover flex cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-xs">
                  <span className="flex items-center gap-2 font-medium text-[var(--text)]">
                    <input
                      type="radio"
                      name="vocab-export-scope"
                      value="all"
                      checked={exportScope === "all"}
                      onChange={() => setExportScope("all")}
                      className="accent-[var(--accent)]"
                    />
                    <span>Tất cả từ</span>
                  </span>
                  <span className="tabular-nums text-[11px] text-[var(--text-subtle)]">
                    {allWords.length}
                  </span>
                </label>
              </div>
            </fieldset>

            {exportWords.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface-muted)] px-4 py-4 text-center text-xs text-[var(--text-muted)]">
                Chưa có từ nào trong phạm vi đã chọn để xuất.
              </p>
            ) : (
              <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3.5 py-2.5 text-xs text-[var(--text-muted)]">
                Sẵn sàng xuất{" "}
                <span className="tabular-nums font-semibold text-[var(--text)]">
                  {exportWords.length} từ
                </span>{" "}
                sang tệp CSV mở tốt trên Excel hoặc tệp văn bản tách tab để nhập trực tiếp vào Anki.
              </div>
            )}

            {exportError && (
              <p
                role="alert"
                className="text-xs"
                style={{ color: "var(--status-err)" }}
              >
                {exportError}
              </p>
            )}

            <div className="flex flex-col-reverse gap-2 border-t border-[var(--border)] pt-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={onClose}
                className="ui-btn-outline h-10 w-full px-3.5 text-xs sm:h-9 sm:w-auto"
              >
                Đóng
              </button>

              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <button
                  type="button"
                  disabled={exportWords.length === 0}
                  onClick={handleExportCsv}
                  className="ui-btn-outline h-10 w-full px-3.5 text-xs sm:h-9 sm:w-auto"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Tải CSV (Excel)</span>
                </button>
                <button
                  type="button"
                  disabled={exportWords.length === 0}
                  onClick={handleExportAnki}
                  className="ui-btn-primary h-10 w-full px-3.5 text-xs sm:h-9 sm:w-auto"
                >
                  <FileText className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Tải Anki (.txt)</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
