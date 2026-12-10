"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  CheckCircle2,
  Clock,
  Download,
  FileImage,
  FileText,
  FileUp,
  Layers,
  Loader2,
  Scissors,
  Trash2,
  Upload,
  X,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import {
  getPdfPageCount,
  imagesToPdfBytes,
  mergePdfBytes,
  parsePageRange,
  pdfToImageBlobs,
  splitPdfBytes,
  zipImageBlobs,
  type PdfImageInput,
  type PdfImageMime,
} from "@/lib/converter/client-pdf";
import {
  ConverterClientError,
  convertRemoteFile,
  prewarmConverter,
  validateRemoteFileSize,
  type RemoteConvertKind,
} from "@/lib/converter/remote-client";

type ConverterTabId = "pdf-to-docx" | "docx-to-pdf" | "image-pdf" | "merge-split";
type ImagePdfSubMode = "images-to-pdf" | "pdf-to-images";
type MergeSplitSubMode = "merge-pdf" | "split-pdf";

interface QueuedImageItem {
  id: string;
  file: File;
  mime: PdfImageMime;
}

interface QueuedPdfItem {
  id: string;
  file: File;
  bytes: Uint8Array;
  pageCount: number;
}

interface SplitPdfState {
  file: File;
  bytes: Uint8Array;
  pageCount: number;
}

interface TabConfig {
  id: ConverterTabId;
  label: string;
  icon: LucideIcon;
}

const CONVERTER_TABS: TabConfig[] = [
  { id: "pdf-to-docx", label: "PDF → Word", icon: FileText },
  { id: "docx-to-pdf", label: "Word → PDF", icon: FileUp },
  { id: "image-pdf", label: "Ảnh ↔ PDF", icon: FileImage },
  { id: "merge-split", label: "Gộp / Tách PDF", icon: Layers },
];

const COLD_START_DELAY_MS = 5000;
const BLOB_REVOKE_DELAY_MS = 1500;

function makeItemId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatBytesVi(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function stripExtension(filename: string, extRegex: RegExp, fallback: string): string {
  const stem = filename.replace(extRegex, "").trim();
  return stem || fallback;
}

function resolveImageMime(file: File): PdfImageMime | null {
  if (file.type === "image/png" || /\.png$/i.test(file.name)) {
    return "image/png";
  }
  if (
    file.type === "image/jpeg" ||
    file.type === "image/jpg" ||
    /\.jpe?g$/i.test(file.name)
  ) {
    return "image/jpeg";
  }
  return null;
}

function isPdfFile(file: File): boolean {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

function isDocxFile(file: File): boolean {
  return (
    file.type ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    /\.docx$/i.test(file.name)
  );
}

function moveQueueItem<T>(items: T[], index: number, delta: -1 | 1): T[] {
  const nextIndex = index + delta;
  if (nextIndex < 0 || nextIndex >= items.length) {
    return items;
  }
  const copy = [...items];
  const [moved] = copy.splice(index, 1);
  copy.splice(nextIndex, 0, moved);
  return copy;
}

interface DropzoneFieldProps {
  accept: string;
  multiple?: boolean;
  disabled?: boolean;
  title: string;
  subtitle: string;
  buttonLabel: string;
  onFilesSelected: (files: File[]) => void;
}

function DropzoneField({
  accept,
  multiple = false,
  disabled = false,
  title,
  subtitle,
  buttonLabel,
  onFilesSelected,
}: DropzoneFieldProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = useCallback(
    (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0 || disabled) {
        return;
      }
      const files = Array.from(fileList);
      onFilesSelected(multiple ? files : [files[0]]);
    },
    [disabled, multiple, onFilesSelected]
  );

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setIsDragging(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsDragging(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        handleFiles(e.dataTransfer.files);
      }}
      className={`rounded-lg border border-dashed px-5 py-7 text-center transition-colors ${
        isDragging
          ? "border-[var(--text)] bg-[var(--surface-muted)]"
          : "border-[var(--border-strong)] bg-[var(--surface-muted)]/45"
      } ${disabled ? "opacity-60" : ""}`}
    >
      <input
        id={inputId}
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        className="sr-only"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.currentTarget.value = "";
        }}
      />

      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)]">
        <Upload className="h-4.5 w-4.5" strokeWidth={1.7} />
      </div>

      <p className="mt-3 text-sm font-medium text-[var(--text)]">{title}</p>
      <p className="mt-1 text-xs text-[var(--text-muted)]">{subtitle}</p>

      <div className="mt-4">
        <button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          className="ui-btn-outline h-8 px-3.5 text-xs"
        >
          <span>{buttonLabel}</span>
        </button>
      </div>
    </div>
  );
}

export function ConverterView() {
  const { getIdToken, isDemoMode } = useAuth();

  const [activeTab, setActiveTab] = useState<ConverterTabId>("pdf-to-docx");
  const [imageSubMode, setImageSubMode] =
    useState<ImagePdfSubMode>("images-to-pdf");
  const [mergeSplitSubMode, setMergeSplitSubMode] =
    useState<MergeSplitSubMode>("merge-pdf");

  // Remote conversion state
  const [remoteFile, setRemoteFile] = useState<File | null>(null);
  const [showColdStartNotice, setShowColdStartNotice] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Client: Ảnh -> PDF
  const [queuedImages, setQueuedImages] = useState<QueuedImageItem[]>([]);

  // Client: PDF -> Ảnh
  const [pdfToImgFile, setPdfToImgFile] = useState<File | null>(null);
  const [outputImageMime, setOutputImageMime] =
    useState<PdfImageMime>("image/png");

  // Client: Gộp PDF
  const [queuedPdfs, setQueuedPdfs] = useState<QueuedPdfItem[]>([]);

  // Client: Tách PDF
  const [splitPdf, setSplitPdf] = useState<SplitPdfState | null>(null);
  const [splitRangeExpr, setSplitRangeExpr] = useState("");

  // Shared status
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const coldStartTimerRef = useRef<number | null>(null);
  const elapsedTimerRef = useRef<number | null>(null);
  const remoteAbortRef = useRef<AbortController | null>(null);
  const activeBlobUrlsRef = useRef<Set<string>>(new Set());
  const revokeTimersRef = useRef<number[]>([]);
  const splitRequestIdRef = useRef(0);

  const clearColdStartTimer = useCallback(() => {
    if (coldStartTimerRef.current !== null) {
      window.clearTimeout(coldStartTimerRef.current);
      coldStartTimerRef.current = null;
    }
    if (elapsedTimerRef.current !== null) {
      window.clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
  }, []);

  const triggerBlobDownload = useCallback((blob: Blob, filename: string) => {
    const objectUrl = URL.createObjectURL(blob);
    activeBlobUrlsRef.current.add(objectUrl);

    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    const timerId = window.setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
      activeBlobUrlsRef.current.delete(objectUrl);
      revokeTimersRef.current = revokeTimersRef.current.filter(
        (id) => id !== timerId
      );
    }, BLOB_REVOKE_DELAY_MS);
    revokeTimersRef.current.push(timerId);
  }, []);

  // Pre-warm remote converter once on mount when configured
  useEffect(() => {
    const baseUrl = (process.env.NEXT_PUBLIC_CONVERTER_BASE_URL ?? "").trim();
    if (baseUrl) {
      void prewarmConverter(baseUrl);
    }
  }, []);

  // Cleanup timers and any pending Blob URLs on unmount
  useEffect(() => {
    mountedRef.current = true;
    const activeBlobUrls = activeBlobUrlsRef.current;
    return () => {
      mountedRef.current = false;
      splitRequestIdRef.current += 1;
      remoteAbortRef.current?.abort();
      remoteAbortRef.current = null;
      clearColdStartTimer();
      for (const timerId of revokeTimersRef.current) {
        window.clearTimeout(timerId);
      }
      revokeTimersRef.current = [];
      for (const url of activeBlobUrls) {
        URL.revokeObjectURL(url);
      }
      activeBlobUrls.clear();
    };
  }, [clearColdStartTimer]);

  const resetMessages = useCallback(() => {
    setErrorMessage(null);
    setSuccessMessage(null);
  }, []);

  const handleTabChange = useCallback(
    (nextTab: ConverterTabId) => {
      if (isProcessing) return;
      splitRequestIdRef.current += 1;
      setActiveTab(nextTab);
      setRemoteFile(null);
      setShowColdStartNotice(false);
      resetMessages();
    },
    [isProcessing, resetMessages]
  );

  // Remote file selection with immediate extension & >15 MB guard
  const handleSelectRemoteFile = useCallback(
    (files: File[]) => {
      const file = files[0];
      if (!file) return;
      resetMessages();

      const expectedPdf = activeTab === "pdf-to-docx";
      if (expectedPdf && !isPdfFile(file)) {
        setRemoteFile(null);
        setErrorMessage("Vui lòng chọn file có định dạng .pdf.");
        return;
      }
      if (!expectedPdf && !isDocxFile(file)) {
        setRemoteFile(null);
        setErrorMessage("Vui lòng chọn file Word có định dạng .docx.");
        return;
      }

      const sizeError = validateRemoteFileSize(file.size);
      if (sizeError) {
        setRemoteFile(null);
        setErrorMessage(sizeError);
        return;
      }

      setRemoteFile(file);
    },
    [activeTab, resetMessages]
  );

  const handleRemoteConvert = useCallback(async () => {
    if (isDemoMode) {
      setErrorMessage(
        "Chế độ xem thử chưa hỗ trợ chuyển đổi PDF ↔ Word. Vui lòng đăng nhập bằng tài khoản Google được cấp quyền."
      );
      return;
    }

    if (!remoteFile) {
      setErrorMessage("Vui lòng chọn file cần chuyển đổi.");
      return;
    }

    const sizeError = validateRemoteFileSize(remoteFile.size);
    if (sizeError) {
      setErrorMessage(sizeError);
      return;
    }

    const kind: RemoteConvertKind =
      activeTab === "docx-to-pdf" ? "docx-to-pdf" : "pdf-to-docx";

    resetMessages();
    setIsProcessing(true);
    setShowColdStartNotice(false);
    setElapsedSeconds(0);
    clearColdStartTimer();

    const controller = new AbortController();
    remoteAbortRef.current = controller;

    coldStartTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) {
        setShowColdStartNotice(true);
      }
    }, COLD_START_DELAY_MS);

    elapsedTimerRef.current = window.setInterval(() => {
      if (mountedRef.current) {
        setElapsedSeconds((prev) => prev + 1);
      }
    }, 1000);

    try {
      const result = await convertRemoteFile(
        kind,
        remoteFile,
        getIdToken,
        fetch,
        { signal: controller.signal }
      );
      if (!mountedRef.current) return;
      triggerBlobDownload(result.blob, result.filename);
      setSuccessMessage(`Đã chuyển đổi và tải xuống: ${result.filename}`);
    } catch (err) {
      if (!mountedRef.current) return;
      if (
        err instanceof ConverterClientError &&
        err.code === "CONVERSION_CANCELLED"
      ) {
        return;
      }
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "Không thể chuyển đổi tài liệu lúc này. Vui lòng thử lại sau."
      );
    } finally {
      if (remoteAbortRef.current === controller) {
        remoteAbortRef.current = null;
      }
      clearColdStartTimer();
      if (mountedRef.current) {
        setShowColdStartNotice(false);
        setElapsedSeconds(0);
        setIsProcessing(false);
      }
    }
  }, [
    activeTab,
    clearColdStartTimer,
    getIdToken,
    isDemoMode,
    remoteFile,
    resetMessages,
    triggerBlobDownload,
  ]);

  // Client: Ảnh -> PDF handlers
  const handleAddImages = useCallback(
    (files: File[]) => {
      resetMessages();
      const valid: QueuedImageItem[] = [];
      let rejectedCount = 0;

      for (const file of files) {
        const mime = resolveImageMime(file);
        if (!mime) {
          rejectedCount += 1;
          continue;
        }
        valid.push({ id: makeItemId(), file, mime });
      }

      if (valid.length > 0) {
        setQueuedImages((prev) => [...prev, ...valid]);
      }
      if (rejectedCount > 0) {
        setErrorMessage(
          "Một số file không phải định dạng ảnh PNG hoặc JPG/JPEG nên đã được bỏ qua."
        );
      }
    },
    [resetMessages]
  );

  const handleConvertImagesToPdf = useCallback(async () => {
    if (queuedImages.length === 0) {
      setErrorMessage("Vui lòng chọn ít nhất 1 ảnh PNG hoặc JPG.");
      return;
    }

    resetMessages();
    setIsProcessing(true);
    try {
      const inputs: PdfImageInput[] = await Promise.all(
        queuedImages.map(async (item) => ({
          bytes: new Uint8Array(await item.file.arrayBuffer()),
          mime: item.mime,
        }))
      );
      const pdfBytes = await imagesToPdfBytes(inputs);
      if (!mountedRef.current) return;

      const firstStem = stripExtension(
        queuedImages[0].file.name,
        /\.(png|jpe?g)$/i,
        "anh-sang-pdf"
      );
      const outFilename =
        queuedImages.length === 1 ? `${firstStem}.pdf` : `${firstStem}-gop.pdf`;
      triggerBlobDownload(
        new Blob([new Uint8Array(pdfBytes)], { type: "application/pdf" }),
        outFilename
      );
      setSuccessMessage(
        `Đã tạo file PDF từ ${queuedImages.length} ảnh: ${outFilename}`
      );
    } catch (err) {
      if (!mountedRef.current) return;
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "Không thể tạo file PDF từ danh sách ảnh."
      );
    } finally {
      if (mountedRef.current) {
        setIsProcessing(false);
      }
    }
  }, [queuedImages, resetMessages, triggerBlobDownload]);

  // Client: PDF -> Ảnh handlers
  const handleSelectPdfForImages = useCallback(
    (files: File[]) => {
      const file = files[0];
      if (!file) return;
      resetMessages();
      if (!isPdfFile(file)) {
        setPdfToImgFile(null);
        setErrorMessage("Vui lòng chọn file có định dạng .pdf.");
        return;
      }
      setPdfToImgFile(file);
    },
    [resetMessages]
  );

  const handleConvertPdfToImages = useCallback(async () => {
    if (!pdfToImgFile) {
      setErrorMessage("Vui lòng chọn file PDF cần xuất ảnh.");
      return;
    }

    resetMessages();
    setIsProcessing(true);
    try {
      const images = await pdfToImageBlobs(pdfToImgFile, outputImageMime);
      if (!mountedRef.current) return;

      if (images.length === 1) {
        triggerBlobDownload(images[0].blob, images[0].filename);
        setSuccessMessage(`Đã xuất ảnh và tải xuống: ${images[0].filename}`);
      } else {
        const zipBlob = await zipImageBlobs(images);
        if (!mountedRef.current) return;
        const zipName = `${stripExtension(
          pdfToImgFile.name,
          /\.pdf$/i,
          "tai-lieu"
        )}-anh.zip`;
        triggerBlobDownload(zipBlob, zipName);
        setSuccessMessage(
          `Đã xuất ${images.length} trang ảnh và đóng gói thành ${zipName}`
        );
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "Không thể chuyển đổi file PDF sang ảnh."
      );
    } finally {
      if (mountedRef.current) {
        setIsProcessing(false);
      }
    }
  }, [outputImageMime, pdfToImgFile, resetMessages, triggerBlobDownload]);

  // Client: Gộp PDF handlers
  const handleAddMergePdfs = useCallback(
    async (files: File[]) => {
      resetMessages();
      const added: QueuedPdfItem[] = [];
      let firstError: string | null = null;

      for (const file of files) {
        if (!isPdfFile(file)) {
          firstError ??= "Chỉ hỗ trợ thêm file định dạng .pdf.";
          continue;
        }
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const pageCount = await getPdfPageCount(bytes);
          added.push({
            id: makeItemId(),
            file,
            bytes,
            pageCount,
          });
        } catch (err) {
          firstError ??=
            err instanceof Error && err.message
              ? err.message
              : `Không thể đọc file ${file.name}.`;
        }
      }

      if (!mountedRef.current) return;
      if (added.length > 0) {
        setQueuedPdfs((prev) => [...prev, ...added]);
      }
      if (firstError) {
        setErrorMessage(firstError);
      }
    },
    [resetMessages]
  );

  const handleMergePdfs = useCallback(async () => {
    if (queuedPdfs.length < 2) {
      setErrorMessage("Vui lòng chọn ít nhất 2 file PDF để gộp.");
      return;
    }

    resetMessages();
    setIsProcessing(true);
    try {
      const mergedBytes = await mergePdfBytes(
        queuedPdfs.map((item) => item.bytes)
      );
      if (!mountedRef.current) return;
      const outName = `${stripExtension(
        queuedPdfs[0].file.name,
        /\.pdf$/i,
        "tai-lieu"
      )}-gop.pdf`;
      triggerBlobDownload(
        new Blob([new Uint8Array(mergedBytes)], { type: "application/pdf" }),
        outName
      );
      setSuccessMessage(
        `Đã gộp ${queuedPdfs.length} file PDF thành công: ${outName}`
      );
    } catch (err) {
      if (!mountedRef.current) return;
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "Không thể gộp các file PDF này."
      );
    } finally {
      if (mountedRef.current) {
        setIsProcessing(false);
      }
    }
  }, [queuedPdfs, resetMessages, triggerBlobDownload]);

  // Client: Tách PDF handlers
  const handleSelectSplitPdf = useCallback(
    async (files: File[]) => {
      const file = files[0];
      if (!file) return;
      const requestId = ++splitRequestIdRef.current;
      resetMessages();

      if (!isPdfFile(file)) {
        setSplitPdf(null);
        setErrorMessage("Vui lòng chọn file có định dạng .pdf.");
        return;
      }

      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (!mountedRef.current || requestId !== splitRequestIdRef.current) {
          return;
        }
        const pageCount = await getPdfPageCount(bytes);
        if (!mountedRef.current || requestId !== splitRequestIdRef.current) {
          return;
        }
        setSplitPdf({ file, bytes, pageCount });
        setSplitRangeExpr("");
      } catch (err) {
        if (!mountedRef.current || requestId !== splitRequestIdRef.current) {
          return;
        }
        setSplitPdf(null);
        setErrorMessage(
          err instanceof Error && err.message
            ? err.message
            : "Không thể đọc file PDF này."
        );
      }
    },
    [resetMessages]
  );

  const handleSplitPdf = useCallback(async () => {
    if (!splitPdf) {
      setErrorMessage("Vui lòng chọn file PDF cần tách trang.");
      return;
    }

    resetMessages();
    let pages: number[];
    try {
      pages = parsePageRange(splitRangeExpr, splitPdf.pageCount);
    } catch (err) {
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "Phạm vi trang không hợp lệ."
      );
      return;
    }

    setIsProcessing(true);
    try {
      const splitBytes = await splitPdfBytes(splitPdf.bytes, pages);
      if (!mountedRef.current) return;
      const outName = `${stripExtension(
        splitPdf.file.name,
        /\.pdf$/i,
        "tai-lieu"
      )}-tach.pdf`;
      triggerBlobDownload(
        new Blob([new Uint8Array(splitBytes)], { type: "application/pdf" }),
        outName
      );
      setSuccessMessage(
        `Đã tách ${pages.length} trang thành file: ${outName}`
      );
    } catch (err) {
      if (!mountedRef.current) return;
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "Không thể tách file PDF."
      );
    } finally {
      if (mountedRef.current) {
        setIsProcessing(false);
      }
    }
  }, [resetMessages, splitPdf, splitRangeExpr, triggerBlobDownload]);

  const isRemoteTab = activeTab === "pdf-to-docx" || activeTab === "docx-to-pdf";

  return (
    <section className="space-y-4">
      <div className="ui-card p-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]">
              <ArrowLeftRight className="h-5 w-5" strokeWidth={1.7} />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-[var(--text)]">
                Chuyển đổi file
              </h1>
              <p className="text-xs text-[var(--text-muted)]">
                Chuyển đổi PDF ↔ Word, xuất ảnh ↔ PDF và gộp hoặc tách trang PDF gọn nhẹ.
              </p>
            </div>
          </div>

          <span className="tabular-nums rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]">
            {isRemoteTab ? "Giới hạn 15 MB" : "Xử lý tại trình duyệt"}
          </span>
        </div>

        {/* 4-Tab Origin UI Bar */}
        <div
          role="tablist"
          aria-label="Công cụ chuyển đổi file"
          className="mt-4 grid grid-cols-2 gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-1 sm:grid-cols-4"
        >
          {CONVERTER_TABS.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                disabled={isProcessing}
                onClick={() => handleTabChange(tab.id)}
                className={`flex items-center justify-center gap-2 rounded-md px-3 py-2 text-xs font-medium transition-colors ${
                  selected
                    ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-xs"
                    : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab 1 & 2: PDF <-> Word */}
        {isRemoteTab && (
          <div className="mt-4 space-y-4">
            {isDemoMode && (
              <div className="flex items-start gap-2.5 rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3.5 py-2.5 text-xs text-[var(--status-warn)]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.7} />
                <span>
                  Chế độ xem thử chưa hỗ trợ chuyển đổi PDF ↔ Word. Vui lòng đăng nhập bằng tài khoản Google được cấp quyền để sử dụng tính năng này.
                </span>
              </div>
            )}

            <DropzoneField
              key={activeTab}
              accept={
                activeTab === "pdf-to-docx"
                  ? ".pdf,application/pdf"
                  : ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              }
              disabled={isProcessing}
              title={
                activeTab === "pdf-to-docx"
                  ? "Kéo thả file PDF vào đây"
                  : "Kéo thả file Word (.docx) vào đây"
              }
              subtitle={
                activeTab === "pdf-to-docx"
                  ? "Dung lượng tối đa 15 MB · Chỉ hỗ trợ file PDF có thể bôi đen chữ (chưa hỗ trợ file scan)."
                  : "Dung lượng tối đa 15 MB · Định dạng .docx giữ chuẩn dấu tiếng Việt và bố cục."
              }
              buttonLabel={
                activeTab === "pdf-to-docx" ? "Chọn file PDF" : "Chọn file Word"
              }
              onFilesSelected={handleSelectRemoteFile}
            />

            {remoteFile && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[var(--text)]">
                    {remoteFile.name}
                  </p>
                  <p className="tabular-nums text-xs text-[var(--text-muted)]">
                    {formatBytesVi(remoteFile.size)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => {
                    setRemoteFile(null);
                    resetMessages();
                  }}
                  aria-label="Bỏ chọn file"
                  className="ui-btn-ghost h-8 w-8 p-0"
                >
                  <X className="h-4 w-4" strokeWidth={1.7} />
                </button>
              </div>
            )}

            {showColdStartNotice && isProcessing && (
              <div className="flex items-start gap-2.5 rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3.5 py-2.5 text-xs text-[var(--status-warn)]">
                <Clock className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.7} />
                <span>
                  {elapsedSeconds >= 25
                    ? "Tài liệu có dung lượng lớn hoặc nhiều trang đang được xử lý. Nếu file quá dài, bạn có thể hủy và tách nhỏ trang ở tab Gộp / Tách PDF để chuyển nhanh hơn."
                    : "Hệ thống đang khởi động bộ chuyển đổi, lần đầu có thể mất 25–40 giây..."}
                </span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              {isProcessing && (
                <button
                  type="button"
                  onClick={() => {
                    remoteAbortRef.current?.abort();
                  }}
                  className="ui-btn-outline h-9 px-3.5 text-xs"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Hủy</span>
                </button>
              )}
              <button
                type="button"
                disabled={isProcessing || isDemoMode || !remoteFile}
                onClick={() => {
                  void handleRemoteConvert();
                }}
                className="ui-btn-primary h-9 px-4 text-xs"
              >
                {isProcessing ? (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
                ) : (
                  <Download className="h-4 w-4" strokeWidth={1.7} />
                )}
                <span className="tabular-nums">
                  {isProcessing
                    ? elapsedSeconds > 0
                      ? `Đang chuyển đổi... (${elapsedSeconds}s)`
                      : "Đang chuyển đổi..."
                    : activeTab === "pdf-to-docx"
                      ? "Chuyển sang Word"
                      : "Chuyển sang PDF"}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Tab 3: Ảnh <-> PDF */}
        {activeTab === "image-pdf" && (
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-1">
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => {
                    setImageSubMode("images-to-pdf");
                    resetMessages();
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    imageSubMode === "images-to-pdf"
                      ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                      : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                  }`}
                >
                  Ảnh → PDF
                </button>
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => {
                    setImageSubMode("pdf-to-images");
                    resetMessages();
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    imageSubMode === "pdf-to-images"
                      ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                      : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                  }`}
                >
                  PDF → Ảnh
                </button>
              </div>

              <span className="text-xs text-[var(--text-muted)]">
                File không rời khỏi thiết bị của bạn
              </span>
            </div>

            {imageSubMode === "images-to-pdf" ? (
              <div className="space-y-3">
                <DropzoneField
                  accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                  multiple
                  disabled={isProcessing}
                  title="Kéo thả một hoặc nhiều ảnh PNG / JPG vào đây"
                  subtitle="Bạn có thể sắp xếp lại thứ tự ảnh trước khi xuất thành PDF."
                  buttonLabel="Chọn ảnh"
                  onFilesSelected={handleAddImages}
                />

                {queuedImages.length > 0 && (
                  <div className="space-y-2 rounded-lg border border-[var(--border)] p-3">
                    <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                      <span className="tabular-nums font-medium">
                        {queuedImages.length} ảnh đã chọn
                      </span>
                      <button
                        type="button"
                        disabled={isProcessing}
                        onClick={() => {
                          setQueuedImages([]);
                          resetMessages();
                        }}
                        className="ui-btn-ghost h-7 px-2 text-xs"
                      >
                        Xóa tất cả
                      </button>
                    </div>

                    <ul className="divide-y divide-[var(--border)]">
                      {queuedImages.map((item, idx) => (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-2 py-2"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="tabular-nums w-5 text-xs text-[var(--text-subtle)]">
                              {idx + 1}.
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-[var(--text)]">
                                {item.file.name}
                              </p>
                              <p className="tabular-nums text-[11px] text-[var(--text-muted)]">
                                {formatBytesVi(item.file.size)}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isProcessing || idx === 0}
                              onClick={() =>
                                setQueuedImages((prev) =>
                                  moveQueueItem(prev, idx, -1)
                                )
                              }
                              aria-label={`Đưa ${item.file.name} lên trên`}
                              className="ui-btn-ghost h-7 w-7 p-0"
                            >
                              <ArrowUp className="h-3.5 w-3.5" strokeWidth={1.7} />
                            </button>
                            <button
                              type="button"
                              disabled={
                                isProcessing || idx === queuedImages.length - 1
                              }
                              onClick={() =>
                                setQueuedImages((prev) =>
                                  moveQueueItem(prev, idx, 1)
                                )
                              }
                              aria-label={`Đưa ${item.file.name} xuống dưới`}
                              className="ui-btn-ghost h-7 w-7 p-0"
                            >
                              <ArrowDown className="h-3.5 w-3.5" strokeWidth={1.7} />
                            </button>
                            <button
                              type="button"
                              disabled={isProcessing}
                              onClick={() =>
                                setQueuedImages((prev) =>
                                  prev.filter((entry) => entry.id !== item.id)
                                )
                              }
                              aria-label={`Xóa ${item.file.name}`}
                              className="ui-btn-ghost h-7 w-7 p-0"
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={isProcessing || queuedImages.length === 0}
                    onClick={() => {
                      void handleConvertImagesToPdf();
                    }}
                    className="ui-btn-primary h-9 px-4 text-xs"
                  >
                    {isProcessing ? (
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
                    ) : (
                      <Download className="h-4 w-4" strokeWidth={1.7} />
                    )}
                    <span>
                      {isProcessing ? "Đang tạo PDF..." : "Tạo file PDF"}
                    </span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <DropzoneField
                  accept=".pdf,application/pdf"
                  disabled={isProcessing}
                  title="Kéo thả file PDF muốn xuất thành ảnh"
                  subtitle="File 1 trang tải trực tiếp ảnh; file nhiều trang tự động đóng gói thành file ZIP."
                  buttonLabel="Chọn file PDF"
                  onFilesSelected={handleSelectPdfForImages}
                />

                {pdfToImgFile && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[var(--text)]">
                        {pdfToImgFile.name}
                      </p>
                      <p className="tabular-nums text-xs text-[var(--text-muted)]">
                        {formatBytesVi(pdfToImgFile.size)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => {
                        setPdfToImgFile(null);
                        resetMessages();
                      }}
                      aria-label="Bỏ chọn file PDF"
                      className="ui-btn-ghost h-8 w-8 p-0"
                    >
                      <X className="h-4 w-4" strokeWidth={1.7} />
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-[var(--text-muted)]">
                      Định dạng ảnh:
                    </span>
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => setOutputImageMime("image/png")}
                      className={
                        outputImageMime === "image/png"
                          ? "ui-btn-primary h-8 px-3 text-xs"
                          : "ui-btn-outline h-8 px-3 text-xs"
                      }
                    >
                      PNG
                    </button>
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => setOutputImageMime("image/jpeg")}
                      className={
                        outputImageMime === "image/jpeg"
                          ? "ui-btn-primary h-8 px-3 text-xs"
                          : "ui-btn-outline h-8 px-3 text-xs"
                      }
                    >
                      JPEG
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={isProcessing || !pdfToImgFile}
                    onClick={() => {
                      void handleConvertPdfToImages();
                    }}
                    className="ui-btn-primary h-9 px-4 text-xs"
                  >
                    {isProcessing ? (
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
                    ) : (
                      <Download className="h-4 w-4" strokeWidth={1.7} />
                    )}
                    <span>
                      {isProcessing ? "Đang xuất ảnh..." : "Xuất ảnh từng trang"}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab 4: Gộp / Tách PDF */}
        {activeTab === "merge-split" && (
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-1">
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => {
                    splitRequestIdRef.current += 1;
                    setMergeSplitSubMode("merge-pdf");
                    resetMessages();
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    mergeSplitSubMode === "merge-pdf"
                      ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                      : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                  }`}
                >
                  Gộp PDF
                </button>
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => {
                    setMergeSplitSubMode("split-pdf");
                    resetMessages();
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    mergeSplitSubMode === "split-pdf"
                      ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                      : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                  }`}
                >
                  Tách PDF
                </button>
              </div>

              <span className="text-xs text-[var(--text-muted)]">
                Xử lý trực tiếp trên trình duyệt
              </span>
            </div>

            {mergeSplitSubMode === "merge-pdf" ? (
              <div className="space-y-3">
                <DropzoneField
                  accept=".pdf,application/pdf"
                  multiple
                  disabled={isProcessing}
                  title="Kéo thả các file PDF cần gộp vào đây"
                  subtitle="Thêm từ 2 file trở lên, có thể đổi thứ tự trước khi gộp thành một tài liệu."
                  buttonLabel="Thêm file PDF"
                  onFilesSelected={(files) => {
                    void handleAddMergePdfs(files);
                  }}
                />

                {queuedPdfs.length > 0 && (
                  <div className="space-y-2 rounded-lg border border-[var(--border)] p-3">
                    <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                      <span className="tabular-nums font-medium">
                        {queuedPdfs.length} file PDF (
                        {queuedPdfs.reduce((acc, item) => acc + item.pageCount, 0)}{" "}
                        trang)
                      </span>
                      <button
                        type="button"
                        disabled={isProcessing}
                        onClick={() => {
                          setQueuedPdfs([]);
                          resetMessages();
                        }}
                        className="ui-btn-ghost h-7 px-2 text-xs"
                      >
                        Xóa tất cả
                      </button>
                    </div>

                    <ul className="divide-y divide-[var(--border)]">
                      {queuedPdfs.map((item, idx) => (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-2 py-2"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="tabular-nums w-5 text-xs text-[var(--text-subtle)]">
                              {idx + 1}.
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-[var(--text)]">
                                {item.file.name}
                              </p>
                              <p className="tabular-nums text-[11px] text-[var(--text-muted)]">
                                {item.pageCount} trang · {formatBytesVi(item.file.size)}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isProcessing || idx === 0}
                              onClick={() =>
                                setQueuedPdfs((prev) =>
                                  moveQueueItem(prev, idx, -1)
                                )
                              }
                              aria-label={`Đưa ${item.file.name} lên trên`}
                              className="ui-btn-ghost h-7 w-7 p-0"
                            >
                              <ArrowUp className="h-3.5 w-3.5" strokeWidth={1.7} />
                            </button>
                            <button
                              type="button"
                              disabled={
                                isProcessing || idx === queuedPdfs.length - 1
                              }
                              onClick={() =>
                                setQueuedPdfs((prev) =>
                                  moveQueueItem(prev, idx, 1)
                                )
                              }
                              aria-label={`Đưa ${item.file.name} xuống dưới`}
                              className="ui-btn-ghost h-7 w-7 p-0"
                            >
                              <ArrowDown className="h-3.5 w-3.5" strokeWidth={1.7} />
                            </button>
                            <button
                              type="button"
                              disabled={isProcessing}
                              onClick={() =>
                                setQueuedPdfs((prev) =>
                                  prev.filter((entry) => entry.id !== item.id)
                                )
                              }
                              aria-label={`Xóa ${item.file.name}`}
                              className="ui-btn-ghost h-7 w-7 p-0"
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-[var(--text-muted)]">
                    {queuedPdfs.length < 2
                      ? "Cần ít nhất 2 file PDF để gộp."
                      : "Sẵn sàng gộp theo thứ tự danh sách."}
                  </span>

                  <button
                    type="button"
                    disabled={isProcessing || queuedPdfs.length < 2}
                    onClick={() => {
                      void handleMergePdfs();
                    }}
                    className="ui-btn-primary h-9 px-4 text-xs"
                  >
                    {isProcessing ? (
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
                    ) : (
                      <Layers className="h-4 w-4" strokeWidth={1.7} />
                    )}
                    <span>
                      {isProcessing ? "Đang gộp..." : "Gộp thành 1 PDF"}
                    </span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <DropzoneField
                  accept=".pdf,application/pdf"
                  disabled={isProcessing}
                  title="Kéo thả file PDF muốn tách trang"
                  subtitle="Nhập các trang hoặc khoảng trang muốn giữ lại (ví dụ: 1-3, 5)."
                  buttonLabel="Chọn file PDF"
                  onFilesSelected={(files) => {
                    void handleSelectSplitPdf(files);
                  }}
                />

                {splitPdf && (
                  <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 p-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[var(--text)]">
                          {splitPdf.file.name}
                        </p>
                        <p className="tabular-nums text-xs text-[var(--text-muted)]">
                          Tổng số trang: {splitPdf.pageCount} ·{" "}
                          {formatBytesVi(splitPdf.file.size)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={isProcessing}
                        onClick={() => {
                          splitRequestIdRef.current += 1;
                          setSplitPdf(null);
                          setSplitRangeExpr("");
                          resetMessages();
                        }}
                        aria-label="Bỏ chọn file tách"
                        className="ui-btn-ghost h-8 w-8 p-0"
                      >
                        <X className="h-4 w-4" strokeWidth={1.7} />
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="split-page-range-input"
                        className="block text-xs font-medium text-[var(--text)]"
                      >
                        Các trang cần giữ lại (1–{splitPdf.pageCount})
                      </label>
                      <input
                        id="split-page-range-input"
                        type="text"
                        value={splitRangeExpr}
                        onChange={(e) => setSplitRangeExpr(e.target.value)}
                        placeholder="Ví dụ: 1-3, 5"
                        disabled={isProcessing}
                        className="ui-input h-9 px-3 text-sm"
                      />
                    </div>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={isProcessing || !splitPdf}
                    onClick={() => {
                      void handleSplitPdf();
                    }}
                    className="ui-btn-primary h-9 px-4 text-xs"
                  >
                    {isProcessing ? (
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
                    ) : (
                      <Scissors className="h-4 w-4" strokeWidth={1.7} />
                    )}
                    <span>
                      {isProcessing ? "Đang tách..." : "Tách trang PDF"}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Error & Success Banners */}
        {errorMessage && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-[var(--status-err-border)] bg-[var(--status-err-bg)] px-3.5 py-2.5 text-xs text-[var(--status-err)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.7} />
            <span>{errorMessage}</span>
          </div>
        )}

        {successMessage && !errorMessage && (
          <div
            role="status"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-3.5 py-2.5 text-xs text-[var(--status-ok)]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.7} />
            <span>{successMessage}</span>
          </div>
        )}
      </div>
    </section>
  );
}
