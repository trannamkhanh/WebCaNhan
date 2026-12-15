"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileImage,
  FileText,
  FileUp,
  Layers,
  Loader2,
  Minimize2,
  NotebookPen,
  ScanText,
  Scissors,
  Sparkles,
  Trash2,
  Upload,
  X,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { DocAssistantPanel } from "@/components/work/doc-assistant-panel";
import { SignaturePad } from "@/components/work/signature-pad";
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
  MAX_OCR_PAGES,
  prepareImagesForOcr,
  preparePdfPagesForOcr,
  runBatchedOcr,
  type OcrPreparedPage,
} from "@/lib/converter/ocr-client";
import {
  MAX_COMPRESS_PDF_PAGES,
  applySignatureToPdf,
  applyTextWatermarkToPdf,
  buildMinimalDocxBlob,
  compressPdfFile,
  type PdfCompressPreset,
  type PdfCompressResult,
  type SignaturePosition,
} from "@/lib/converter/pdf-tools";
import {
  ConverterClientError,
  convertRemoteFile,
  prewarmConverter,
  validateRemoteFileSize,
  type RemoteConvertKind,
} from "@/lib/converter/remote-client";
import { saveNoteWithCalendarBatch } from "@/lib/notes/sync";
import type { NoteDoc } from "@/types/domain";

type ConverterTabId =
  | "pdf-to-docx"
  | "docx-to-pdf"
  | "image-pdf"
  | "merge-split"
  | "compress-stamp"
  | "ocr"
  | "doc-assist";
type ImagePdfSubMode = "images-to-pdf" | "pdf-to-images";
type MergeSplitSubMode = "merge-pdf" | "split-pdf";
type CompressStampSubMode = "compress" | "stamp";
type StampToolSubMode = "watermark" | "signature";
type PageScopeMode = "all" | "last" | "custom";

interface QueuedImageItem {
  id: string;
  file: File;
  mime: PdfImageMime;
}

interface QueuedOcrImageItem {
  id: string;
  file: File;
}

interface QueuedPdfItem {
  id: string;
  file: File;
  bytes: Uint8Array;
  pageCount: number;
}

interface PdfBufferState {
  file: File;
  bytes: Uint8Array;
  pageCount: number;
}

interface OcrPdfState {
  file: File;
  pageCount: number;
}

interface OcrSummaryState {
  completedPages: number;
  totalPages: number;
}

interface CompressResultState extends PdfCompressResult {
  outFilename: string;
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
  { id: "compress-stamp", label: "Nén & Đóng dấu", icon: Minimize2 },
  { id: "ocr", label: "Trích chữ (OCR)", icon: ScanText },
  { id: "doc-assist", label: "Trợ lý tài liệu", icon: Sparkles },
];

const COMPRESS_PRESET_OPTIONS: Array<{
  id: PdfCompressPreset;
  label: string;
  hint: string;
}> = [
  { id: "light", label: "Nhẹ nhất", hint: "Ưu tiên dung lượng nhỏ" },
  { id: "balanced", label: "Cân bằng", hint: "Chữ rõ & gọn nhẹ" },
  { id: "sharp", label: "Rõ nét", hint: "Giữ chi tiết cao" },
];

const WATERMARK_OPACITY_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0.15, label: "15%" },
  { value: 0.25, label: "25%" },
  { value: 0.4, label: "40%" },
];

const SIGNATURE_POSITION_OPTIONS: Array<{
  value: SignaturePosition;
  label: string;
}> = [
  { value: "bottom-right", label: "Góc phải dưới" },
  { value: "bottom-center", label: "Giữa dưới" },
  { value: "bottom-left", label: "Góc trái dưới" },
];

const SIGNATURE_WIDTH_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0.18, label: "Nhỏ 18%" },
  { value: 0.25, label: "Vừa 25%" },
  { value: 0.34, label: "Lớn 34%" },
];

const COLD_START_DELAY_MS = 5000;
const BLOB_REVOKE_DELAY_MS = 1500;
const COPY_FEEDBACK_MS = 2000;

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

function isOcrImageFile(file: File): boolean {
  if (
    file.type === "image/png" ||
    file.type === "image/jpeg" ||
    file.type === "image/jpg" ||
    file.type === "image/webp"
  ) {
    return true;
  }
  return /\.(png|jpe?g|webp)$/i.test(file.name);
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function deriveOcrDocumentTitle(text: string, sourceName: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  for (const rawLine of lines) {
    const cleaned = rawLine.trim().replace(/^#{1,6}\s*/, "").trim();
    if (cleaned) {
      return cleaned.slice(0, 200);
    }
  }
  const stem = stripExtension(
    sourceName,
    /\.(pdf|png|jpe?g|webp)$/i,
    "tài liệu"
  );
  return `Trích chữ: ${stem}`.slice(0, 200);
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
      className={`rounded-lg border border-dashed px-4 py-6 text-center transition-colors sm:px-6 sm:py-8 ${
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
          className="ui-btn-outline h-10 px-4 text-xs sm:h-9"
        >
          <span>{buttonLabel}</span>
        </button>
      </div>
    </div>
  );
}

export function ConverterView() {
  const { user, getIdToken, isDemoMode } = useAuth();

  const [activeTab, setActiveTab] = useState<ConverterTabId>("pdf-to-docx");
  const [imageSubMode, setImageSubMode] =
    useState<ImagePdfSubMode>("images-to-pdf");
  const [mergeSplitSubMode, setMergeSplitSubMode] =
    useState<MergeSplitSubMode>("merge-pdf");
  const [compressStampSubMode, setCompressStampSubMode] =
    useState<CompressStampSubMode>("compress");
  const [stampToolMode, setStampToolMode] =
    useState<StampToolSubMode>("watermark");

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
  const [splitPdf, setSplitPdf] = useState<PdfBufferState | null>(null);
  const [splitRangeExpr, setSplitRangeExpr] = useState("");

  // Client: Nén PDF
  const [compressFile, setCompressFile] = useState<File | null>(null);
  const [compressPreset, setCompressPreset] =
    useState<PdfCompressPreset>("balanced");
  const [compressProgress, setCompressProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [compressResult, setCompressResult] =
    useState<CompressResultState | null>(null);

  // Client: Ký tên & Watermark
  const [stampPdf, setStampPdf] = useState<PdfBufferState | null>(null);
  const [watermarkText, setWatermarkText] = useState("BẢN NHÁP");
  const [watermarkOpacity, setWatermarkOpacity] = useState<number>(0.25);
  const [watermarkAngle, setWatermarkAngle] = useState<-45 | 0>(-45);
  const [watermarkLayout, setWatermarkLayout] = useState<"center" | "tiled">(
    "center"
  );
  const [watermarkScope, setWatermarkScope] = useState<"all" | "custom">("all");
  const [watermarkRangeExpr, setWatermarkRangeExpr] = useState("");

  const [signaturePngBytes, setSignaturePngBytes] = useState<Uint8Array | null>(
    null
  );
  const [signatureScope, setSignatureScope] = useState<PageScopeMode>("last");
  const [signatureRangeExpr, setSignatureRangeExpr] = useState("");
  const [signaturePosition, setSignaturePosition] =
    useState<SignaturePosition>("bottom-right");
  const [signatureWidthRatio, setSignatureWidthRatio] = useState<number>(0.25);

  // OCR state
  const [ocrPdfFile, setOcrPdfFile] = useState<OcrPdfState | null>(null);
  const [ocrImages, setOcrImages] = useState<QueuedOcrImageItem[]>([]);
  const [ocrRangeExpr, setOcrRangeExpr] = useState("");
  const [ocrPhaseLabel, setOcrPhaseLabel] = useState<string | null>(null);
  const [ocrProgress, setOcrProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [ocrText, setOcrText] = useState("");
  const [ocrSummary, setOcrSummary] = useState<OcrSummaryState | null>(null);
  const [ocrPartialWarning, setOcrPartialWarning] = useState<string | null>(
    null
  );
  const [ocrCopied, setOcrCopied] = useState(false);
  const [isSavingOcrNote, setIsSavingOcrNote] = useState(false);
  const [docAssistSeed, setDocAssistSeed] = useState<{
    text: string;
    title: string;
    token: number;
  }>({ text: "", title: "", token: 0 });

  // Shared status
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const coldStartTimerRef = useRef<number | null>(null);
  const elapsedTimerRef = useRef<number | null>(null);
  const copyFeedbackTimerRef = useRef<number | null>(null);
  const remoteAbortRef = useRef<AbortController | null>(null);
  const compressAbortRef = useRef<AbortController | null>(null);
  const ocrAbortRef = useRef<AbortController | null>(null);
  const activeBlobUrlsRef = useRef<Set<string>>(new Set());
  const revokeTimersRef = useRef<number[]>([]);
  const splitRequestIdRef = useRef(0);
  const stampRequestIdRef = useRef(0);
  const ocrFileRequestIdRef = useRef(0);
  const ocrImagesRef = useRef<QueuedOcrImageItem[]>(ocrImages);

  useEffect(() => {
    ocrImagesRef.current = ocrImages;
  }, [ocrImages]);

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

  // Cleanup timers, in-flight tasks, and any pending Blob URLs on unmount
  useEffect(() => {
    mountedRef.current = true;
    const activeBlobUrls = activeBlobUrlsRef.current;
    return () => {
      mountedRef.current = false;
      splitRequestIdRef.current += 1;
      stampRequestIdRef.current += 1;
      ocrFileRequestIdRef.current += 1;
      remoteAbortRef.current?.abort();
      remoteAbortRef.current = null;
      compressAbortRef.current?.abort();
      compressAbortRef.current = null;
      ocrAbortRef.current?.abort();
      ocrAbortRef.current = null;
      clearColdStartTimer();
      if (copyFeedbackTimerRef.current !== null) {
        window.clearTimeout(copyFeedbackTimerRef.current);
        copyFeedbackTimerRef.current = null;
      }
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
      stampRequestIdRef.current += 1;
      ocrFileRequestIdRef.current += 1;
      setActiveTab(nextTab);
      setRemoteFile(null);
      setShowColdStartNotice(false);
      if (nextTab !== "compress-stamp") {
        setSignaturePngBytes(null);
      }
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

  // Client: Nén PDF handlers
  const handleSelectCompressFile = useCallback(
    (files: File[]) => {
      const file = files[0];
      if (!file) return;
      resetMessages();
      setCompressResult(null);
      if (!isPdfFile(file)) {
        setCompressFile(null);
        setErrorMessage("Vui lòng chọn file có định dạng .pdf.");
        return;
      }
      setCompressFile(file);
    },
    [resetMessages]
  );

  const handleCompressPdf = useCallback(async () => {
    if (!compressFile) {
      setErrorMessage("Vui lòng chọn file PDF cần nén.");
      return;
    }

    resetMessages();
    setCompressResult(null);
    setCompressProgress(null);
    setIsProcessing(true);

    const controller = new AbortController();
    compressAbortRef.current = controller;

    try {
      const result = await compressPdfFile(
        compressFile,
        compressPreset,
        (done, total) => {
          if (mountedRef.current) {
            setCompressProgress({ done, total });
          }
        },
        controller.signal
      );
      if (!mountedRef.current) return;

      const outFilename = `${stripExtension(
        compressFile.name,
        /\.pdf$/i,
        "tai-lieu"
      )}-da-nen.pdf`;
      setCompressResult({ ...result, outFilename });
    } catch (err) {
      if (!mountedRef.current) return;
      if (isAbortError(err)) {
        return;
      }
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "Không thể nén file PDF này."
      );
    } finally {
      if (compressAbortRef.current === controller) {
        compressAbortRef.current = null;
      }
      if (mountedRef.current) {
        setCompressProgress(null);
        setIsProcessing(false);
      }
    }
  }, [compressFile, compressPreset, resetMessages]);

  // Client: Ký tên & Watermark handlers
  const handleSelectStampPdf = useCallback(
    async (files: File[]) => {
      const file = files[0];
      if (!file) return;
      const requestId = ++stampRequestIdRef.current;
      resetMessages();

      if (!isPdfFile(file)) {
        setStampPdf(null);
        setErrorMessage("Vui lòng chọn file có định dạng .pdf.");
        return;
      }

      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (!mountedRef.current || requestId !== stampRequestIdRef.current) {
          return;
        }
        const pageCount = await getPdfPageCount(bytes);
        if (!mountedRef.current || requestId !== stampRequestIdRef.current) {
          return;
        }
        setStampPdf({ file, bytes, pageCount });
        setWatermarkRangeExpr("");
        setSignatureRangeExpr("");
      } catch (err) {
        if (!mountedRef.current || requestId !== stampRequestIdRef.current) {
          return;
        }
        setStampPdf(null);
        setErrorMessage(
          err instanceof Error && err.message
            ? err.message
            : "Không thể đọc file PDF này."
        );
      }
    },
    [resetMessages]
  );

  const handleApplyWatermark = useCallback(async () => {
    if (!stampPdf) {
      setErrorMessage("Vui lòng chọn file PDF cần đóng dấu.");
      return;
    }

    resetMessages();

    let pageNumbers1Based: number[] | undefined;
    if (watermarkScope === "custom") {
      try {
        pageNumbers1Based = parsePageRange(
          watermarkRangeExpr,
          stampPdf.pageCount
        );
      } catch (err) {
        setErrorMessage(
          err instanceof Error && err.message
            ? err.message
            : "Phạm vi trang không hợp lệ."
        );
        return;
      }
    }

    setIsProcessing(true);
    try {
      const outBytes = await applyTextWatermarkToPdf(stampPdf.bytes, {
        text: watermarkText,
        opacity: watermarkOpacity,
        angleDeg: watermarkAngle,
        layout: watermarkLayout,
        ...(pageNumbers1Based ? { pageNumbers1Based } : {}),
      });
      if (!mountedRef.current) return;

      const outName = `${stripExtension(
        stampPdf.file.name,
        /\.pdf$/i,
        "tai-lieu"
      )}-watermark.pdf`;
      triggerBlobDownload(
        new Blob([new Uint8Array(outBytes)], { type: "application/pdf" }),
        outName
      );
      setSuccessMessage(`Đã đóng dấu watermark và tải xuống: ${outName}`);
    } catch (err) {
      if (!mountedRef.current) return;
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "Không thể đóng dấu watermark lên file PDF."
      );
    } finally {
      if (mountedRef.current) {
        setIsProcessing(false);
      }
    }
  }, [
    resetMessages,
    stampPdf,
    triggerBlobDownload,
    watermarkAngle,
    watermarkLayout,
    watermarkOpacity,
    watermarkRangeExpr,
    watermarkScope,
    watermarkText,
  ]);

  const handleApplySignature = useCallback(async () => {
    if (!stampPdf) {
      setErrorMessage("Vui lòng chọn file PDF cần ký tên.");
      return;
    }
    if (!signaturePngBytes || signaturePngBytes.byteLength === 0) {
      setErrorMessage("Vui lòng vẽ hoặc tải lên ảnh chữ ký PNG.");
      return;
    }

    resetMessages();

    let pageNumbers1Based: number[];
    if (signatureScope === "last") {
      pageNumbers1Based = [stampPdf.pageCount];
    } else if (signatureScope === "all") {
      pageNumbers1Based = Array.from(
        { length: stampPdf.pageCount },
        (_, idx) => idx + 1
      );
    } else {
      try {
        pageNumbers1Based = parsePageRange(
          signatureRangeExpr,
          stampPdf.pageCount
        );
      } catch (err) {
        setErrorMessage(
          err instanceof Error && err.message
            ? err.message
            : "Phạm vi trang không hợp lệ."
        );
        return;
      }
    }

    setIsProcessing(true);
    try {
      const outBytes = await applySignatureToPdf(stampPdf.bytes, {
        signaturePngBytes,
        pageNumbers1Based,
        position: signaturePosition,
        widthRatio: signatureWidthRatio,
      });
      if (!mountedRef.current) return;

      const outName = `${stripExtension(
        stampPdf.file.name,
        /\.pdf$/i,
        "tai-lieu"
      )}-da-ky.pdf`;
      triggerBlobDownload(
        new Blob([new Uint8Array(outBytes)], { type: "application/pdf" }),
        outName
      );
      setSuccessMessage(`Đã chèn chữ ký và tải xuống: ${outName}`);
    } catch (err) {
      if (!mountedRef.current) return;
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "Không thể chèn chữ ký lên file PDF."
      );
    } finally {
      if (mountedRef.current) {
        setIsProcessing(false);
      }
    }
  }, [
    resetMessages,
    signaturePngBytes,
    signaturePosition,
    signatureRangeExpr,
    signatureScope,
    signatureWidthRatio,
    stampPdf,
    triggerBlobDownload,
  ]);

  // OCR handlers
  const handleSelectOcrFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const requestId = ++ocrFileRequestIdRef.current;
      resetMessages();
      setOcrPartialWarning(null);

      const pdfFiles = files.filter(isPdfFile);
      const imageFiles = files.filter(isOcrImageFile);
      const unsupportedCount = files.length - pdfFiles.length - imageFiles.length;

      if (pdfFiles.length > 0 && imageFiles.length > 0) {
        setErrorMessage(
          "Vui lòng chọn hoặc 1 file PDF, hoặc tối đa 10 ảnh (không chọn lẫn lộn)."
        );
        return;
      }

      if (pdfFiles.length > 1) {
        setErrorMessage("Mỗi lần chỉ hỗ trợ trích xuất chữ từ 1 file PDF.");
        return;
      }

      if (pdfFiles.length === 1) {
        if (unsupportedCount > 0) {
          setErrorMessage("Chỉ hỗ trợ file PDF hoặc ảnh PNG, JPG, WEBP.");
          return;
        }
        const pdfFile = pdfFiles[0];
        try {
          const bytes = new Uint8Array(await pdfFile.arrayBuffer());
          if (!mountedRef.current || requestId !== ocrFileRequestIdRef.current) {
            return;
          }
          const pageCount = await getPdfPageCount(bytes);
          if (!mountedRef.current || requestId !== ocrFileRequestIdRef.current) {
            return;
          }
          ocrImagesRef.current = [];
          setOcrImages([]);
          setOcrPdfFile({ file: pdfFile, pageCount });
          setOcrRangeExpr(pageCount > MAX_OCR_PAGES ? `1-${MAX_OCR_PAGES}` : "");
        } catch (err) {
          if (!mountedRef.current || requestId !== ocrFileRequestIdRef.current) {
            return;
          }
          setOcrPdfFile(null);
          setErrorMessage(
            err instanceof Error && err.message
              ? err.message
              : "Không thể đọc file PDF này."
          );
        }
        return;
      }

      if (imageFiles.length === 0) {
        setErrorMessage(
          "Vui lòng chọn ảnh định dạng PNG, JPG, WEBP hoặc file PDF."
        );
        return;
      }

      const nextAdded = imageFiles.map((file) => ({
        id: makeItemId(),
        file,
      }));
      setOcrPdfFile(null);
      setOcrRangeExpr("");

      const combined = [...ocrImagesRef.current, ...nextAdded];
      const capped =
        combined.length > MAX_OCR_PAGES
          ? combined.slice(0, MAX_OCR_PAGES)
          : combined;
      ocrImagesRef.current = capped;
      setOcrImages(capped);

      if (combined.length > MAX_OCR_PAGES) {
        setErrorMessage(
          `Mỗi lần chỉ hỗ trợ tối đa ${MAX_OCR_PAGES} ảnh. Các ảnh vượt quá đã được bỏ qua.`
        );
      } else if (unsupportedCount > 0) {
        setErrorMessage(
          "Một số file không phải ảnh PNG, JPG hoặc WEBP nên đã được bỏ qua."
        );
      }
    },
    [resetMessages]
  );

  const handleRunOcr = useCallback(async () => {
    if (isDemoMode) {
      setErrorMessage(
        "Chế độ xem thử chưa hỗ trợ trích xuất chữ từ ảnh hoặc PDF scan. Vui lòng đăng nhập bằng tài khoản Google được cấp quyền."
      );
      return;
    }

    if (!ocrPdfFile && ocrImages.length === 0) {
      setErrorMessage("Vui lòng chọn ảnh hoặc file PDF cần trích xuất chữ.");
      return;
    }

    resetMessages();
    setOcrPartialWarning(null);
    setOcrCopied(false);

    let selectedPdfPages: number[] | undefined;
    if (ocrPdfFile && ocrPdfFile.pageCount > MAX_OCR_PAGES) {
      try {
        selectedPdfPages = parsePageRange(ocrRangeExpr, ocrPdfFile.pageCount);
      } catch (err) {
        setErrorMessage(
          err instanceof Error && err.message
            ? err.message
            : "Phạm vi trang không hợp lệ."
        );
        return;
      }
      if (selectedPdfPages.length > MAX_OCR_PAGES) {
        setErrorMessage(
          `Mỗi lần chỉ hỗ trợ trích xuất tối đa ${MAX_OCR_PAGES} trang. Vui lòng thu gọn khoảng trang.`
        );
        return;
      }
    }

    const controller = new AbortController();
    ocrAbortRef.current = controller;
    setIsProcessing(true);
    setOcrPhaseLabel("Đang chuẩn bị trang tài liệu...");
    setOcrProgress(null);

    try {
      let preparedPages: OcrPreparedPage[];
      if (ocrPdfFile) {
        preparedPages = await preparePdfPagesForOcr(
          ocrPdfFile.file,
          selectedPdfPages,
          controller.signal
        );
      } else {
        preparedPages = await prepareImagesForOcr(
          ocrImages.map((item) => item.file),
          controller.signal
        );
      }

      if (!mountedRef.current || controller.signal.aborted) {
        return;
      }

      setOcrPhaseLabel(null);
      setOcrProgress({ done: 0, total: preparedPages.length });

      const result = await runBatchedOcr(preparedPages, getIdToken, {
        signal: controller.signal,
        onProgress: (done, total) => {
          if (mountedRef.current) {
            setOcrProgress({ done, total });
          }
        },
      });

      if (!mountedRef.current) return;

      if (result.completedPages > 0 || result.text.trim().length > 0) {
        setOcrText(result.text);
        setOcrSummary({
          completedPages: result.completedPages,
          totalPages: result.totalPages,
        });
      }

      if (result.cancelled) {
        if (result.completedPages > 0) {
          setOcrPartialWarning(
            `Đã dừng theo yêu cầu. Giữ lại nội dung của ${result.completedPages}/${result.totalPages} trang đã hoàn tất.`
          );
        }
        return;
      }

      if (result.partialError) {
        if (result.completedPages > 0) {
          setOcrPartialWarning(
            `Đã trích xuất ${result.completedPages}/${result.totalPages} trang trước khi gặp sự cố: ${result.partialError}`
          );
        } else {
          setErrorMessage(result.partialError);
        }
        return;
      }

      if (!result.text.trim()) {
        setSuccessMessage(
          `Đã quét xong ${result.totalPages} trang nhưng không phát hiện nội dung chữ rõ ràng.`
        );
      } else {
        setSuccessMessage(
          `Đã trích xuất chữ thành công từ ${result.completedPages} trang.`
        );
      }
    } catch (err) {
      if (!mountedRef.current || isAbortError(err)) {
        return;
      }
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "Không thể trích xuất chữ từ tài liệu này."
      );
    } finally {
      if (ocrAbortRef.current === controller) {
        ocrAbortRef.current = null;
      }
      if (mountedRef.current) {
        setOcrPhaseLabel(null);
        setOcrProgress(null);
        setIsProcessing(false);
      }
    }
  }, [
    getIdToken,
    isDemoMode,
    ocrImages,
    ocrPdfFile,
    ocrRangeExpr,
    resetMessages,
  ]);

  const ocrSourceFilename =
    ocrPdfFile?.file.name ?? ocrImages[0]?.file.name ?? "tai-lieu";
  const ocrOutputTitle = deriveOcrDocumentTitle(ocrText, ocrSourceFilename);
  const ocrOutputStem = stripExtension(
    ocrSourceFilename,
    /\.(pdf|png|jpe?g|webp)$/i,
    "trich-chu"
  );

  const handleCopyOcrText = useCallback(async () => {
    if (!ocrText.trim()) return;
    resetMessages();
    if (
      typeof navigator === "undefined" ||
      !navigator.clipboard ||
      typeof navigator.clipboard.writeText !== "function"
    ) {
      setErrorMessage(
        "Trình duyệt không hỗ trợ sao chép tự động. Vui lòng chọn văn bản và nhấn Ctrl+C."
      );
      return;
    }

    try {
      await navigator.clipboard.writeText(ocrText);
      if (!mountedRef.current) return;
      setOcrCopied(true);
      if (copyFeedbackTimerRef.current !== null) {
        window.clearTimeout(copyFeedbackTimerRef.current);
      }
      copyFeedbackTimerRef.current = window.setTimeout(() => {
        copyFeedbackTimerRef.current = null;
        if (mountedRef.current) {
          setOcrCopied(false);
        }
      }, COPY_FEEDBACK_MS);
    } catch {
      if (!mountedRef.current) return;
      setErrorMessage(
        "Không thể sao chép văn bản lúc này. Vui lòng chọn văn bản và nhấn Ctrl+C."
      );
    }
  }, [ocrText, resetMessages]);

  const handleSaveOcrAsNote = useCallback(async () => {
    if (!ocrText.trim()) {
      setErrorMessage("Chưa có nội dung văn bản để lưu thành ghi chú.");
      return;
    }
    if (isDemoMode || !user?.uid) {
      setErrorMessage(
        "Vui lòng đăng nhập bằng tài khoản Google được cấp quyền để lưu ghi chú mới."
      );
      return;
    }

    resetMessages();
    setIsSavingOcrNote(true);
    try {
      const nowMs = Date.now();
      const noteDoc: NoteDoc = {
        id: `ocr-${makeItemId()}`.slice(0, 128),
        title: ocrOutputTitle,
        content: ocrText.slice(0, 50000),
        tags: ["trích-chữ"],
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
          ? `Đã lưu thành ghi chú mới "${noteDoc.title}" và đồng bộ ${toUpsert.length} mốc lịch.`
          : `Đã lưu thành ghi chú mới "${noteDoc.title}".`
      );
    } catch {
      if (!mountedRef.current) return;
      setErrorMessage("Không thể lưu ghi chú mới lúc này. Vui lòng thử lại.");
    } finally {
      if (mountedRef.current) {
        setIsSavingOcrNote(false);
      }
    }
  }, [isDemoMode, ocrOutputTitle, ocrText, resetMessages, user?.uid]);

  const handleDownloadOcrTxt = useCallback(() => {
    if (!ocrText.trim()) return;
    resetMessages();
    const outName = `${ocrOutputStem}.txt`;
    triggerBlobDownload(
      new Blob([ocrText], { type: "text/plain;charset=utf-8" }),
      outName
    );
    setSuccessMessage(`Đã tải xuống file văn bản: ${outName}`);
  }, [ocrOutputStem, ocrText, resetMessages, triggerBlobDownload]);

  const handleDownloadOcrDocx = useCallback(async () => {
    if (!ocrText.trim()) return;
    resetMessages();
    try {
      const docxBlob = await buildMinimalDocxBlob(ocrText, ocrOutputTitle);
      if (!mountedRef.current) return;
      const outName = `${ocrOutputStem}.docx`;
      triggerBlobDownload(docxBlob, outName);
      setSuccessMessage(`Đã tải xuống file Word: ${outName}`);
    } catch (err) {
      if (!mountedRef.current) return;
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : "Không thể tạo file Word từ văn bản đã trích xuất."
      );
    }
  }, [
    ocrOutputStem,
    ocrOutputTitle,
    ocrText,
    resetMessages,
    triggerBlobDownload,
  ]);

  const handleSendOcrToDocAssist = useCallback(() => {
    if (!ocrText.trim() || isProcessing) return;
    setDocAssistSeed((prev) => ({
      text: ocrText,
      title: ocrOutputTitle,
      token: prev.token + 1,
    }));
    handleTabChange("doc-assist");
  }, [handleTabChange, isProcessing, ocrOutputTitle, ocrText]);

  const isRemoteTab = activeTab === "pdf-to-docx" || activeTab === "docx-to-pdf";
  const headerBadgeText = isRemoteTab
    ? "Giới hạn 15 MB"
    : activeTab === "ocr"
      ? "Tối đa 10 trang"
      : activeTab === "doc-assist"
        ? "Tóm tắt & Soát văn"
        : "Xử lý tại trình duyệt";

  return (
    <section className="space-y-4">
      <div className="ui-card bento-tile overflow-hidden">
        {/* Forest-Soft Header + 7-Tab Navigation Bar */}
        <div className="bento-forest-soft border-x-0 border-t-0 border-b border-[var(--w-forest-soft-line)] p-3.5 sm:p-5">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--w-forest-soft-line)] bg-[var(--surface)]/80 text-[var(--w-forest-soft-ink)]">
                <ArrowLeftRight className="h-5 w-5" strokeWidth={1.7} />
              </div>
              <div className="min-w-0">
                <h1 className="font-editorial text-lg font-semibold tracking-tight text-[var(--w-forest-soft-ink)]">
                  Chuyển đổi file
                </h1>
                <p className="text-xs bento-muted">
                  Chuyển đổi PDF ↔ Word, ảnh ↔ PDF, gộp/tách/nén, ký tên, trích xuất chữ và trợ lý tài liệu.
                </p>
              </div>
            </div>

            <span className="tabular-nums rounded-md border border-[var(--w-forest-soft-line)] bg-[var(--surface)]/85 px-2.5 py-1 text-[11px] font-medium text-[var(--text)]">
              {headerBadgeText}
            </span>
          </div>

          {/* 7-Tab Navigation Bar */}
          <div
            role="tablist"
            aria-label="Công cụ chuyển đổi file"
            className="mt-4 flex gap-1 overflow-x-auto rounded-lg border border-[var(--w-forest-soft-line)] bg-[var(--surface)]/65 p-1 no-scrollbar sm:grid sm:grid-cols-4 lg:grid-cols-7"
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
                  className={`flex min-w-0 shrink-0 whitespace-nowrap items-center justify-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-medium transition-colors ${
                    selected
                      ? "border border-transparent bg-[var(--w-forest-soft-ink)] text-[var(--w-forest-soft-bg)] shadow-xs"
                      : "border border-transparent text-[var(--w-forest-soft-muted)] hover:text-[var(--w-forest-soft-ink)]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                  <span className="sm:truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-3.5 sm:p-5 [&>*:first-child]:mt-0">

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
              <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 px-3.5 py-2.5">
                <div className="min-w-0 flex-1">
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
                  className="ui-btn-ghost h-8 w-8 shrink-0 p-0"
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

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
              {isProcessing && (
                <button
                  type="button"
                  onClick={() => {
                    remoteAbortRef.current?.abort();
                  }}
                  className="ui-btn-outline h-10 w-full px-3.5 text-xs sm:h-9 sm:w-auto"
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
                className="ui-btn-primary h-10 w-full px-4 text-xs sm:h-9 sm:w-auto"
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
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <span className="tabular-nums w-5 shrink-0 text-xs text-[var(--text-subtle)]">
                              {idx + 1}.
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-medium text-[var(--text)]">
                                {item.file.name}
                              </p>
                              <p className="tabular-nums text-[11px] text-[var(--text-muted)]">
                                {formatBytesVi(item.file.size)}
                              </p>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              disabled={isProcessing || idx === 0}
                              onClick={() =>
                                setQueuedImages((prev) =>
                                  moveQueueItem(prev, idx, -1)
                                )
                              }
                              aria-label={`Đưa ${item.file.name} lên trên`}
                              className="ui-btn-ghost h-8 w-8 p-0 sm:h-7 sm:w-7"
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
                              className="ui-btn-ghost h-8 w-8 p-0 sm:h-7 sm:w-7"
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
                              className="ui-btn-ghost h-8 w-8 p-0 sm:h-7 sm:w-7"
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
                  <button
                    type="button"
                    disabled={isProcessing || queuedImages.length === 0}
                    onClick={() => {
                      void handleConvertImagesToPdf();
                    }}
                    className="ui-btn-primary h-10 w-full px-4 text-xs sm:h-9 sm:w-auto"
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
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 px-3.5 py-2.5">
                    <div className="min-w-0 flex-1">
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
                      className="ui-btn-ghost h-8 w-8 shrink-0 p-0"
                    >
                      <X className="h-4 w-4" strokeWidth={1.7} />
                    </button>
                  </div>
                )}

                <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-[var(--text-muted)]">
                      Định dạng ảnh:
                    </span>
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => setOutputImageMime("image/png")}
                      className={
                        outputImageMime === "image/png"
                          ? "ui-btn-primary h-9 px-3 text-xs sm:h-8"
                          : "ui-btn-outline h-9 px-3 text-xs sm:h-8"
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
                          ? "ui-btn-primary h-9 px-3 text-xs sm:h-8"
                          : "ui-btn-outline h-9 px-3 text-xs sm:h-8"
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
                    className="ui-btn-primary h-10 w-full px-4 text-xs sm:h-9 sm:w-auto"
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
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <span className="tabular-nums w-5 shrink-0 text-xs text-[var(--text-subtle)]">
                              {idx + 1}.
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-medium text-[var(--text)]">
                                {item.file.name}
                              </p>
                              <p className="tabular-nums text-[11px] text-[var(--text-muted)]">
                                {item.pageCount} trang · {formatBytesVi(item.file.size)}
                              </p>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              disabled={isProcessing || idx === 0}
                              onClick={() =>
                                setQueuedPdfs((prev) =>
                                  moveQueueItem(prev, idx, -1)
                                )
                              }
                              aria-label={`Đưa ${item.file.name} lên trên`}
                              className="ui-btn-ghost h-8 w-8 p-0 sm:h-7 sm:w-7"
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
                              className="ui-btn-ghost h-8 w-8 p-0 sm:h-7 sm:w-7"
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
                              className="ui-btn-ghost h-8 w-8 p-0 sm:h-7 sm:w-7"
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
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
                    className="ui-btn-primary h-10 w-full px-4 text-xs sm:h-9 sm:w-auto"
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
                      <div className="min-w-0 flex-1">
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
                        className="ui-btn-ghost h-8 w-8 shrink-0 p-0"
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

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
                  <button
                    type="button"
                    disabled={isProcessing || !splitPdf}
                    onClick={() => {
                      void handleSplitPdf();
                    }}
                    className="ui-btn-primary h-10 w-full px-4 text-xs sm:h-9 sm:w-auto"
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

        {/* Tab 5: Nén & Đóng dấu */}
        {activeTab === "compress-stamp" && (
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-1">
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => {
                    stampRequestIdRef.current += 1;
                    setCompressStampSubMode("compress");
                    setSignaturePngBytes(null);
                    resetMessages();
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    compressStampSubMode === "compress"
                      ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                      : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                  }`}
                >
                  Nén PDF
                </button>
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => {
                    setCompressStampSubMode("stamp");
                    resetMessages();
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    compressStampSubMode === "stamp"
                      ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                      : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                  }`}
                >
                  Ký tên & Watermark
                </button>
              </div>

              <span className="text-xs text-[var(--text-muted)]">
                File không rời khỏi thiết bị của bạn
              </span>
            </div>

            {compressStampSubMode === "compress" ? (
              <div className="space-y-3">
                <DropzoneField
                  accept=".pdf,application/pdf"
                  disabled={isProcessing}
                  title="Kéo thả file PDF cần nén vào đây"
                  subtitle={`Xử lý trực tiếp trên trình duyệt, hỗ trợ tối đa ${MAX_COMPRESS_PDF_PAGES} trang mỗi file.`}
                  buttonLabel="Chọn file PDF"
                  onFilesSelected={handleSelectCompressFile}
                />

                {compressFile && (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 px-3.5 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[var(--text)]">
                        {compressFile.name}
                      </p>
                      <p className="tabular-nums text-xs text-[var(--text-muted)]">
                        {formatBytesVi(compressFile.size)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => {
                        setCompressFile(null);
                        setCompressResult(null);
                        resetMessages();
                      }}
                      aria-label="Bỏ chọn file nén"
                      className="ui-btn-ghost h-8 w-8 shrink-0 p-0"
                    >
                      <X className="h-4 w-4" strokeWidth={1.7} />
                    </button>
                  </div>
                )}

                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-[var(--text)]">
                    Mức nén
                  </span>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {COMPRESS_PRESET_OPTIONS.map((option) => {
                      const active = compressPreset === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          disabled={isProcessing}
                          aria-pressed={active}
                          onClick={() => setCompressPreset(option.id)}
                          className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                            active
                              ? "border-[var(--accent)] bg-[var(--surface-muted)] text-[var(--text)]"
                              : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
                          }`}
                        >
                          <p className="text-xs font-medium text-[var(--text)]">
                            {option.label}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                            {option.hint}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {isProcessing && (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 px-3.5 py-2.5 text-xs text-[var(--text)]">
                    <span className="tabular-nums flex items-center gap-2">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.7} />
                      {compressProgress
                        ? `Đang nén trang ${compressProgress.done} / ${compressProgress.total}...`
                        : "Đang chuẩn bị nén tài liệu..."}
                    </span>
                  </div>
                )}

                {compressResult && !isProcessing && (
                  <div className="flex flex-col gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 px-3.5 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                    <div className="space-y-0.5">
                      <p className="tabular-nums text-xs font-medium text-[var(--text)]">
                        {formatBytesVi(compressResult.originalBytes)} →{" "}
                        {formatBytesVi(compressResult.compressedBytes)}
                        {!compressResult.alreadyOptimal &&
                          ` · Giảm ${compressResult.savedPercent}%`}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {compressResult.alreadyOptimal
                          ? "File gốc đã tối ưu, không cần nén thêm"
                          : `Đã nén ${compressResult.pageCount} trang sẵn sàng tải về.`}
                      </p>
                    </div>

                    {!compressResult.alreadyOptimal && (
                      <button
                        type="button"
                        onClick={() => {
                          triggerBlobDownload(
                            new Blob([new Uint8Array(compressResult.bytes)], {
                              type: "application/pdf",
                            }),
                            compressResult.outFilename
                          );
                          setSuccessMessage(
                            `Đã tải xuống: ${compressResult.outFilename}`
                          );
                        }}
                        className="ui-btn-primary h-9 w-full px-3 text-xs sm:h-8 sm:w-auto"
                      >
                        <Download className="h-3.5 w-3.5" strokeWidth={1.7} />
                        <span>Tải PDF đã nén</span>
                      </button>
                    )}
                  </div>
                )}

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
                  {isProcessing && (
                    <button
                      type="button"
                      onClick={() => compressAbortRef.current?.abort()}
                      className="ui-btn-outline h-10 w-full px-3.5 text-xs sm:h-9 sm:w-auto"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>Hủy</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isProcessing || !compressFile}
                    onClick={() => {
                      void handleCompressPdf();
                    }}
                    className="ui-btn-primary h-10 w-full px-4 text-xs sm:h-9 sm:w-auto"
                  >
                    {isProcessing ? (
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
                    ) : (
                      <Minimize2 className="h-4 w-4" strokeWidth={1.7} />
                    )}
                    <span>{isProcessing ? "Đang nén..." : "Nén file PDF"}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <DropzoneField
                  accept=".pdf,application/pdf"
                  disabled={isProcessing}
                  title="Kéo thả file PDF cần ký tên hoặc đóng dấu"
                  subtitle="Dấu watermark tiếng Việt sắc nét hoặc chữ ký tay xuất trực tiếp thành file PDF mới."
                  buttonLabel="Chọn file PDF"
                  onFilesSelected={(files) => {
                    void handleSelectStampPdf(files);
                  }}
                />

                {stampPdf && (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 px-3.5 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[var(--text)]">
                        {stampPdf.file.name}
                      </p>
                      <p className="tabular-nums text-xs text-[var(--text-muted)]">
                        Tổng số trang: {stampPdf.pageCount} ·{" "}
                        {formatBytesVi(stampPdf.file.size)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => {
                        stampRequestIdRef.current += 1;
                        setStampPdf(null);
                        resetMessages();
                      }}
                      aria-label="Bỏ chọn file đóng dấu"
                      className="ui-btn-ghost h-8 w-8 shrink-0 p-0"
                    >
                      <X className="h-4 w-4" strokeWidth={1.7} />
                    </button>
                  </div>
                )}

                <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-1">
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => {
                      setStampToolMode("watermark");
                      setSignaturePngBytes(null);
                      resetMessages();
                    }}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      stampToolMode === "watermark"
                        ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                        : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    Watermark chữ
                  </button>
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => {
                      setStampToolMode("signature");
                      resetMessages();
                    }}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      stampToolMode === "signature"
                        ? "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                        : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    Chữ ký
                  </button>
                </div>

                {stampToolMode === "watermark" ? (
                  <div className="space-y-3 rounded-lg border border-[var(--border)] p-3.5">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="watermark-text-input"
                        className="block text-xs font-medium text-[var(--text)]"
                      >
                        Nội dung watermark
                      </label>
                      <input
                        id="watermark-text-input"
                        type="text"
                        maxLength={80}
                        disabled={isProcessing}
                        value={watermarkText}
                        onChange={(e) => setWatermarkText(e.target.value)}
                        placeholder="Ví dụ: BẢN NHÁP, TÀI LIỆU NỘI BỘ"
                        className="ui-input h-9 px-3 text-sm"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="space-y-1.5">
                        <span className="block text-xs font-medium text-[var(--text-muted)]">
                          Độ mờ
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {WATERMARK_OPACITY_OPTIONS.map((opt) => (
                            <button
                              key={opt.label}
                              type="button"
                              disabled={isProcessing}
                              onClick={() => setWatermarkOpacity(opt.value)}
                              className={
                                watermarkOpacity === opt.value
                                  ? "ui-btn-primary h-8 px-2.5 text-xs"
                                  : "ui-btn-outline h-8 px-2.5 text-xs"
                              }
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <span className="block text-xs font-medium text-[var(--text-muted)]">
                          Góc xoay
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => setWatermarkAngle(-45)}
                            className={
                              watermarkAngle === -45
                                ? "ui-btn-primary h-8 px-2.5 text-xs"
                                : "ui-btn-outline h-8 px-2.5 text-xs"
                            }
                          >
                            -45°
                          </button>
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => setWatermarkAngle(0)}
                            className={
                              watermarkAngle === 0
                                ? "ui-btn-primary h-8 px-2.5 text-xs"
                                : "ui-btn-outline h-8 px-2.5 text-xs"
                            }
                          >
                            0°
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <span className="block text-xs font-medium text-[var(--text-muted)]">
                          Bố cục
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => setWatermarkLayout("center")}
                            className={
                              watermarkLayout === "center"
                                ? "ui-btn-primary h-8 px-2.5 text-xs"
                                : "ui-btn-outline h-8 px-2.5 text-xs"
                            }
                          >
                            Giữa trang
                          </button>
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => setWatermarkLayout("tiled")}
                            className={
                              watermarkLayout === "tiled"
                                ? "ui-btn-primary h-8 px-2.5 text-xs"
                                : "ui-btn-outline h-8 px-2.5 text-xs"
                            }
                          >
                            Lặp lưới
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <span className="block text-xs font-medium text-[var(--text-muted)]">
                        Phạm vi trang
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={isProcessing}
                          onClick={() => setWatermarkScope("all")}
                          className={
                            watermarkScope === "all"
                              ? "ui-btn-primary h-8 px-3 text-xs"
                              : "ui-btn-outline h-8 px-3 text-xs"
                          }
                        >
                          Tất cả
                        </button>
                        <button
                          type="button"
                          disabled={isProcessing}
                          onClick={() => setWatermarkScope("custom")}
                          className={
                            watermarkScope === "custom"
                              ? "ui-btn-primary h-8 px-3 text-xs"
                              : "ui-btn-outline h-8 px-3 text-xs"
                          }
                        >
                          Trang chỉ định
                        </button>
                      </div>

                      {watermarkScope === "custom" && (
                        <div className="space-y-1">
                          <label
                            htmlFor="watermark-page-range"
                            className="block text-xs font-medium text-[var(--text)]"
                          >
                            Các trang cần đóng dấu
                            {stampPdf ? ` (1–${stampPdf.pageCount})` : ""}
                          </label>
                          <input
                            id="watermark-page-range"
                            type="text"
                            disabled={isProcessing}
                            value={watermarkRangeExpr}
                            onChange={(e) => setWatermarkRangeExpr(e.target.value)}
                            placeholder="Ví dụ: 1-3, 5"
                            className="ui-input h-9 px-3 text-sm"
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
                      <button
                        type="button"
                        disabled={isProcessing || !stampPdf}
                        onClick={() => {
                          void handleApplyWatermark();
                        }}
                        className="ui-btn-primary h-10 w-full px-4 text-xs sm:h-9 sm:w-auto"
                      >
                        {isProcessing ? (
                          <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
                        ) : (
                          <Download className="h-4 w-4" strokeWidth={1.7} />
                        )}
                        <span>
                          {isProcessing ? "Đang đóng dấu..." : "Đóng dấu & tải PDF"}
                        </span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3 rounded-lg border border-[var(--border)] p-3.5">
                    <SignaturePad
                      disabled={isProcessing}
                      onChange={setSignaturePngBytes}
                    />

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="space-y-1.5">
                        <span className="block text-xs font-medium text-[var(--text-muted)]">
                          Trang cần ký
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => setSignatureScope("last")}
                            className={
                              signatureScope === "last"
                                ? "ui-btn-primary h-8 px-2.5 text-xs"
                                : "ui-btn-outline h-8 px-2.5 text-xs"
                            }
                          >
                            Trang cuối
                          </button>
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => setSignatureScope("all")}
                            className={
                              signatureScope === "all"
                                ? "ui-btn-primary h-8 px-2.5 text-xs"
                                : "ui-btn-outline h-8 px-2.5 text-xs"
                            }
                          >
                            Tất cả
                          </button>
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => setSignatureScope("custom")}
                            className={
                              signatureScope === "custom"
                                ? "ui-btn-primary h-8 px-2.5 text-xs"
                                : "ui-btn-outline h-8 px-2.5 text-xs"
                            }
                          >
                            Trang chỉ định
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <span className="block text-xs font-medium text-[var(--text-muted)]">
                          Vị trí chữ ký
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {SIGNATURE_POSITION_OPTIONS.map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              disabled={isProcessing}
                              onClick={() => setSignaturePosition(opt.value)}
                              className={
                                signaturePosition === opt.value
                                  ? "ui-btn-primary h-8 px-2.5 text-xs"
                                  : "ui-btn-outline h-8 px-2.5 text-xs"
                              }
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <span className="block text-xs font-medium text-[var(--text-muted)]">
                          Kích thước chữ ký
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {SIGNATURE_WIDTH_OPTIONS.map((opt) => (
                            <button
                              key={opt.label}
                              type="button"
                              disabled={isProcessing}
                              onClick={() => setSignatureWidthRatio(opt.value)}
                              className={
                                signatureWidthRatio === opt.value
                                  ? "ui-btn-primary h-8 px-2.5 text-xs"
                                  : "ui-btn-outline h-8 px-2.5 text-xs"
                              }
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {signatureScope === "custom" && (
                      <div className="space-y-1">
                        <label
                          htmlFor="signature-page-range"
                          className="block text-xs font-medium text-[var(--text)]"
                        >
                          Các trang cần ký
                          {stampPdf ? ` (1–${stampPdf.pageCount})` : ""}
                        </label>
                        <input
                          id="signature-page-range"
                          type="text"
                          disabled={isProcessing}
                          value={signatureRangeExpr}
                          onChange={(e) => setSignatureRangeExpr(e.target.value)}
                          placeholder="Ví dụ: 1, 3-4"
                          className="ui-input h-9 px-3 text-sm"
                        />
                      </div>
                    )}

                    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
                      <button
                        type="button"
                        disabled={isProcessing || !stampPdf || !signaturePngBytes}
                        onClick={() => {
                          void handleApplySignature();
                        }}
                        className="ui-btn-primary h-10 w-full px-4 text-xs sm:h-9 sm:w-auto"
                      >
                        {isProcessing ? (
                          <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
                        ) : (
                          <Download className="h-4 w-4" strokeWidth={1.7} />
                        )}
                        <span>
                          {isProcessing ? "Đang chèn chữ ký..." : "Xuất PDF đã ký"}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Tab 6: Trích chữ (OCR) */}
        {activeTab === "ocr" && (
          <div className="mt-4 space-y-4">
            {isDemoMode && (
              <div className="flex items-start gap-2.5 rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3.5 py-2.5 text-xs text-[var(--status-warn)]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.7} />
                <span>
                  Chế độ xem thử chưa hỗ trợ trích xuất chữ từ ảnh/PDF scan. Vui lòng đăng nhập bằng tài khoản Google được cấp quyền để sử dụng tính năng này.
                </span>
              </div>
            )}

            <DropzoneField
              accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp,.pdf,application/pdf"
              multiple
              disabled={isProcessing}
              title="Kéo thả tối đa 10 ảnh (PNG, JPG, WEBP) hoặc 1 file PDF scan"
              subtitle="Giữ nguyên dấu tiếng Việt và bố cục đoạn văn. Với PDF trên 10 trang, bạn có thể chọn khoảng trang cần quét."
              buttonLabel="Chọn ảnh hoặc PDF"
              onFilesSelected={(files) => {
                void handleSelectOcrFiles(files);
              }}
            />

            {ocrPdfFile && (
              <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 p-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[var(--text)]">
                      {ocrPdfFile.file.name}
                    </p>
                    <p className="tabular-nums text-xs text-[var(--text-muted)]">
                      Tổng số trang: {ocrPdfFile.pageCount} ·{" "}
                      {formatBytesVi(ocrPdfFile.file.size)}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => {
                      ocrFileRequestIdRef.current += 1;
                      setOcrPdfFile(null);
                      setOcrRangeExpr("");
                      resetMessages();
                    }}
                    aria-label="Bỏ chọn file PDF trích chữ"
                    className="ui-btn-ghost h-8 w-8 shrink-0 p-0"
                  >
                    <X className="h-4 w-4" strokeWidth={1.7} />
                  </button>
                </div>

                {ocrPdfFile.pageCount > MAX_OCR_PAGES ? (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="ocr-page-range-input"
                      className="block text-xs font-medium text-[var(--text)]"
                    >
                      Khoảng trang cần trích xuất (tối đa {MAX_OCR_PAGES} trang, tổng{" "}
                      {ocrPdfFile.pageCount} trang)
                    </label>
                    <input
                      id="ocr-page-range-input"
                      type="text"
                      value={ocrRangeExpr}
                      onChange={(e) => setOcrRangeExpr(e.target.value)}
                      placeholder="Ví dụ: 1-10"
                      disabled={isProcessing}
                      className="ui-input h-9 px-3 text-sm"
                    />
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-muted)]">
                    Sẽ trích xuất toàn bộ {ocrPdfFile.pageCount} trang của tài liệu.
                  </p>
                )}
              </div>
            )}

            {ocrImages.length > 0 && (
              <div className="space-y-2 rounded-lg border border-[var(--border)] p-3">
                <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span className="tabular-nums font-medium">
                    {ocrImages.length} / {MAX_OCR_PAGES} ảnh đã chọn
                  </span>
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => {
                      ocrImagesRef.current = [];
                      setOcrImages([]);
                      resetMessages();
                    }}
                    className="ui-btn-ghost h-7 px-2 text-xs"
                  >
                    Xóa tất cả
                  </button>
                </div>

                <ul className="divide-y divide-[var(--border)]">
                  {ocrImages.map((item, idx) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 py-2"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <span className="tabular-nums w-5 shrink-0 text-xs text-[var(--text-subtle)]">
                          {idx + 1}.
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-[var(--text)]">
                            {item.file.name}
                          </p>
                          <p className="tabular-nums text-[11px] text-[var(--text-muted)]">
                            {formatBytesVi(item.file.size)}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isProcessing}
                        onClick={() => {
                          const nextImages = ocrImagesRef.current.filter(
                            (entry) => entry.id !== item.id
                          );
                          ocrImagesRef.current = nextImages;
                          setOcrImages(nextImages);
                        }}
                        aria-label={`Xóa ${item.file.name}`}
                        className="ui-btn-ghost h-8 w-8 shrink-0 p-0 sm:h-7 sm:w-7"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {isProcessing && (ocrPhaseLabel || ocrProgress) && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 px-3.5 py-2.5 text-xs text-[var(--text)]">
                <span className="tabular-nums flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.7} />
                  {ocrProgress
                    ? `Đang trích xuất trang ${ocrProgress.done} / ${ocrProgress.total}...`
                    : ocrPhaseLabel}
                </span>
              </div>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
              {isProcessing && (
                <button
                  type="button"
                  onClick={() => {
                    ocrAbortRef.current?.abort();
                  }}
                  className="ui-btn-outline h-10 w-full px-3.5 text-xs sm:h-9 sm:w-auto"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Hủy</span>
                </button>
              )}
              <button
                type="button"
                disabled={
                  isProcessing ||
                  isDemoMode ||
                  (!ocrPdfFile && ocrImages.length === 0)
                }
                onClick={() => {
                  void handleRunOcr();
                }}
                className="ui-btn-primary h-10 w-full px-4 text-xs sm:h-9 sm:w-auto"
              >
                {isProcessing ? (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.7} />
                ) : (
                  <ScanText className="h-4 w-4" strokeWidth={1.7} />
                )}
                <span>
                  {isProcessing ? "Đang trích xuất..." : "Trích xuất chữ"}
                </span>
              </button>
            </div>

            {(ocrSummary !== null || ocrText.length > 0) && (
              <div className="space-y-3 rounded-lg border border-[var(--border)] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text)]">
                    Nội dung đã trích xuất
                  </span>
                  <span className="tabular-nums text-xs text-[var(--text-muted)]">
                    {ocrSummary
                      ? `${ocrSummary.completedPages}/${ocrSummary.totalPages} trang · `
                      : ""}
                    {countWords(ocrText)} từ
                  </span>
                </div>

                {ocrPartialWarning && (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-lg border border-[var(--status-warn-border)] bg-[var(--status-warn-bg)] px-3 py-2 text-xs text-[var(--status-warn)]"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                    <span>{ocrPartialWarning}</span>
                  </div>
                )}

                <textarea
                  aria-label="Kết quả trích xuất chữ"
                  rows={10}
                  value={ocrText}
                  onChange={(e) => setOcrText(e.target.value)}
                  placeholder="Văn bản trích xuất sẽ hiển thị tại đây để bạn xem và chỉnh sửa..."
                  className="ui-input min-h-[220px] resize-y p-3 text-sm leading-relaxed"
                />

                <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                  <button
                    type="button"
                    disabled={!ocrText.trim()}
                    onClick={() => {
                      void handleCopyOcrText();
                    }}
                    className="ui-btn-outline h-9 px-3 text-xs sm:h-8"
                  >
                    {ocrCopied ? (
                      <Check className="h-3.5 w-3.5" strokeWidth={1.7} />
                    ) : (
                      <Copy className="h-3.5 w-3.5" strokeWidth={1.7} />
                    )}
                    <span>{ocrCopied ? "Đã sao chép" : "Sao chép"}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!ocrText.trim() || isSavingOcrNote || isDemoMode}
                    onClick={() => {
                      void handleSaveOcrAsNote();
                    }}
                    className="ui-btn-outline h-9 px-3 text-xs sm:h-8"
                  >
                    {isSavingOcrNote ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.7} />
                    ) : (
                      <NotebookPen className="h-3.5 w-3.5" strokeWidth={1.7} />
                    )}
                    <span>
                      {isSavingOcrNote ? "Đang lưu..." : "Lưu thành Ghi chú mới"}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={!ocrText.trim()}
                    onClick={handleDownloadOcrTxt}
                    className="ui-btn-outline h-9 px-3 text-xs sm:h-8"
                  >
                    <Download className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>Tải .txt</span>
                  </button>

                  <button
                    type="button"
                    disabled={!ocrText.trim() || isProcessing}
                    onClick={handleSendOcrToDocAssist}
                    className="ui-btn-outline h-9 px-3 text-xs sm:h-8"
                  >
                    <Sparkles className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>Đưa sang Tóm tắt</span>
                  </button>

                  <button
                    type="button"
                    disabled={!ocrText.trim()}
                    onClick={() => {
                      void handleDownloadOcrDocx();
                    }}
                    className="ui-btn-primary h-9 px-3 text-xs sm:h-8"
                  >
                    <Download className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>Tải .docx</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab 7: Trợ lý tài liệu */}
        {activeTab === "doc-assist" && (
          <DocAssistantPanel
            initialText={docAssistSeed.text}
            initialTitle={docAssistSeed.title}
            seedToken={docAssistSeed.token}
            onSwitchToOcr={() => handleTabChange("ocr")}
          />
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
      </div>
    </section>
  );
}
