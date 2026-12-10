export const MAX_REMOTE_BYTES = 15 * 1024 * 1024;
export const REMOTE_CONVERT_TIMEOUT_MS = 105_000;

export type RemoteConvertKind = "pdf-to-docx" | "docx-to-pdf";

export interface RemoteConversionResult {
  blob: Blob;
  filename: string;
}

export class ConverterClientError extends Error {
  readonly code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.name = "ConverterClientError";
    this.code = code;
  }
}

const ERROR_MESSAGES_VI: Record<string, string> = {
  SCANNED_PDF_UNSUPPORTED:
    "File này là PDF dạng ảnh hoặc bản scan (không thể bôi đen chữ), hiện chưa hỗ trợ chuyển sang Word.",
  ENCRYPTED_PDF_UNSUPPORTED:
    "File PDF đang được đặt mật khẩu hoặc mã hóa. Vui lòng gỡ mật khẩu trước khi chuyển đổi.",
  FILE_TOO_LARGE:
    "File vượt quá giới hạn tối đa 15 MB. Vui lòng chọn file nhỏ hơn.",
  INVALID_FILE:
    "File tải lên không hợp lệ hoặc bị hỏng. Vui lòng kiểm tra đúng định dạng .pdf / .docx.",
  UNAUTHORIZED:
    "Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng tải lại trang hoặc đăng nhập lại.",
  INVALID_TOKEN:
    "Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng tải lại trang hoặc đăng nhập lại.",
  FORBIDDEN:
    "Tài khoản của bạn chưa được cấp quyền sử dụng tính năng chuyển đổi này.",
  EMAIL_NOT_VERIFIED:
    "Tài khoản của bạn cần xác minh email trước khi sử dụng tính năng này.",
  CONVERTER_NOT_CONFIGURED:
    "Dịch vụ chuyển đổi tài liệu hiện chưa được cấu hình sẵn sàng.",
  SERVER_CONFIG_ERROR:
    "Dịch vụ chuyển đổi tài liệu hiện chưa được cấu hình sẵn sàng.",
  CONVERSION_FAILED:
    "Không thể chuyển đổi tài liệu lúc này. Vui lòng kiểm tra lại nội dung file và thử lại.",
  CONVERSION_TIMEOUT:
    "Tài liệu quá dài hoặc có nhiều hình ảnh phức tạp nên vượt quá thời gian xử lý. Bạn có thể tách nhỏ file rồi thử lại để chuyển nhanh hơn.",
  CONVERTER_BUSY:
    "Hệ thống đang xử lý một tài liệu khác. Vui lòng thử lại sau vài giây.",
  CONVERSION_CANCELLED: "Đã hủy chuyển đổi.",
  INTERNAL_ERROR:
    "Không thể chuyển đổi tài liệu lúc này. Vui lòng thử lại sau.",
};

/**
 * Strictly validates remote upload size against the 15 MB limit before any network request.
 */
export function validateRemoteFileSize(sizeBytes: number): string | null {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return "File tải lên đang rỗng hoặc không hợp lệ.";
  }
  if (sizeBytes > MAX_REMOTE_BYTES) {
    return "File vượt quá giới hạn 15 MB. Vui lòng chọn file nhỏ hơn.";
  }
  return null;
}

/**
 * Maps remote converter or token API error codes to natural Vietnamese guidance.
 */
export function mapConverterErrorVi(
  code: string | undefined,
  fallbackMessage?: string
): string {
  if (code && code in ERROR_MESSAGES_VI) {
    return ERROR_MESSAGES_VI[code];
  }

  const trimmedFallback = fallbackMessage?.trim();
  if (trimmedFallback) {
    return trimmedFallback;
  }

  return "Không thể chuyển đổi tài liệu lúc này. Vui lòng thử lại sau.";
}

function sanitizeDownloadFilename(raw: string, fallbackFilename: string): string {
  const leaf = raw
    .split(/[/\\]/)
    .pop()
    ?.replace(/[\x00-\x1f\x7f]+/g, "")
    .trim();
  return leaf || fallbackFilename;
}

/**
 * Parses RFC 6266 / RFC 5987 Content-Disposition filename, preferring UTF-8 filename*.
 */
export function parseContentDispositionFilename(
  headerValue: string | null,
  fallbackFilename: string
): string {
  if (!headerValue) {
    return fallbackFilename;
  }

  const extMatch = /filename\*\s*=\s*[^']*'(?:[^']*)'([^;\r\n]+)/i.exec(
    headerValue
  );
  if (extMatch?.[1]) {
    const rawValue = extMatch[1].trim().replace(/^"(.*)"$/, "$1");
    try {
      const decoded = decodeURIComponent(rawValue);
      return sanitizeDownloadFilename(decoded, fallbackFilename);
    } catch {
      return sanitizeDownloadFilename(rawValue, fallbackFilename);
    }
  }

  const plainMatch = /filename\s*=\s*(?:"([^"\r\n]+)"|([^;\s\r\n]+))/i.exec(
    headerValue
  );
  const plainName = plainMatch?.[1] ?? plainMatch?.[2];
  if (plainName) {
    return sanitizeDownloadFilename(plainName, fallbackFilename);
  }

  return fallbackFilename;
}

function deriveFallbackFilename(
  inputFilename: string,
  kind: RemoteConvertKind
): string {
  const targetExt = kind === "pdf-to-docx" ? ".docx" : ".pdf";
  const sourceExtPattern = kind === "pdf-to-docx" ? /\.pdf$/i : /\.docx$/i;
  const leaf = inputFilename.split(/[/\\]/).pop()?.trim() ?? "";
  const stem = leaf.replace(sourceExtPattern, "").trim();
  return `${stem || "converted"}${targetExt}`;
}

function inferCodeFromStatus(status: number): string {
  if (status === 401) return "UNAUTHORIZED";
  if (status === 403) return "FORBIDDEN";
  if (status === 413) return "FILE_TOO_LARGE";
  if (status === 422) return "INVALID_FILE";
  if (status === 503) return "CONVERTER_BUSY";
  if (status === 504) return "CONVERSION_TIMEOUT";
  return "CONVERSION_FAILED";
}

async function extractErrorPayload(
  response: Response
): Promise<{ code?: string; message?: string }> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    return {};
  }

  if (!body || typeof body !== "object") {
    return {};
  }

  const record = body as Record<string, unknown>;
  const detail =
    record.detail && typeof record.detail === "object"
      ? (record.detail as Record<string, unknown>)
      : record;

  const code = typeof detail.code === "string" ? detail.code : undefined;
  const message =
    typeof detail.message === "string"
      ? detail.message
      : typeof detail.error === "string"
        ? detail.error
        : undefined;

  return { code, message };
}

/**
 * Fires a non-blocking GET /health ping to wake up the remote converter early.
 */
export async function prewarmConverter(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  const normalized = baseUrl.trim().replace(/\/+$/, "");
  if (!normalized) {
    return false;
  }

  try {
    const response = await fetchImpl(`${normalized}/health`, {
      method: "GET",
      cache: "no-store",
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Validates size (< 15 MB), acquires a short-lived converter JWT, and uploads directly to the converter.
 */
export async function convertRemoteFile(
  kind: RemoteConvertKind,
  file: File,
  getIdToken: () => Promise<string>,
  fetchImpl: typeof fetch = fetch,
  options?: { signal?: AbortSignal; timeoutMs?: number }
): Promise<RemoteConversionResult> {
  const sizeError = validateRemoteFileSize(file.size);
  if (sizeError) {
    throw new ConverterClientError(
      sizeError,
      file.size > MAX_REMOTE_BYTES ? "FILE_TOO_LARGE" : "INVALID_FILE"
    );
  }

  const externalSignal = options?.signal;
  if (externalSignal?.aborted) {
    throw new ConverterClientError(
      mapConverterErrorVi("CONVERSION_CANCELLED"),
      "CONVERSION_CANCELLED"
    );
  }

  let firebaseIdToken: string;
  try {
    firebaseIdToken = await getIdToken();
  } catch (err) {
    if (err instanceof ConverterClientError) {
      throw err;
    }
    throw new ConverterClientError(
      mapConverterErrorVi("UNAUTHORIZED"),
      "UNAUTHORIZED"
    );
  }

  if (!firebaseIdToken || !firebaseIdToken.trim()) {
    throw new ConverterClientError(
      mapConverterErrorVi("UNAUTHORIZED"),
      "UNAUTHORIZED"
    );
  }

  if (externalSignal?.aborted) {
    throw new ConverterClientError(
      mapConverterErrorVi("CONVERSION_CANCELLED"),
      "CONVERSION_CANCELLED"
    );
  }

  let tokenResponse: Response;
  try {
    tokenResponse = await fetchImpl("/api/converter/token", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${firebaseIdToken}`,
      },
      ...(externalSignal ? { signal: externalSignal } : {}),
    });
  } catch {
    if (externalSignal?.aborted) {
      throw new ConverterClientError(
        mapConverterErrorVi("CONVERSION_CANCELLED"),
        "CONVERSION_CANCELLED"
      );
    }
    throw new ConverterClientError(
      "Không thể xác thực phiên chuyển đổi. Vui lòng kiểm tra kết nối mạng và thử lại."
    );
  }

  if (!tokenResponse.ok) {
    const payload = await extractErrorPayload(tokenResponse);
    const code = payload.code ?? inferCodeFromStatus(tokenResponse.status);
    throw new ConverterClientError(
      mapConverterErrorVi(code, payload.message),
      code
    );
  }

  let tokenData: { token?: unknown; converterBaseUrl?: unknown };
  try {
    tokenData = (await tokenResponse.json()) as {
      token?: unknown;
      converterBaseUrl?: unknown;
    };
  } catch {
    throw new ConverterClientError(
      mapConverterErrorVi("CONVERTER_NOT_CONFIGURED"),
      "CONVERTER_NOT_CONFIGURED"
    );
  }

  const converterToken =
    typeof tokenData.token === "string" ? tokenData.token.trim() : "";
  const converterBaseUrl =
    typeof tokenData.converterBaseUrl === "string"
      ? tokenData.converterBaseUrl.trim().replace(/\/+$/, "")
      : "";

  if (!converterToken || !converterBaseUrl) {
    throw new ConverterClientError(
      mapConverterErrorVi("CONVERTER_NOT_CONFIGURED"),
      "CONVERTER_NOT_CONFIGURED"
    );
  }

  const formData = new FormData();
  formData.append("file", file);

  const timeoutMs = options?.timeoutMs ?? REMOTE_CONVERT_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort();
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new ConverterClientError(
        mapConverterErrorVi("CONVERSION_CANCELLED"),
        "CONVERSION_CANCELLED"
      );
    }
    externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  const timeoutId =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : null;

  let convertResponse: Response;
  try {
    convertResponse = await fetchImpl(`${converterBaseUrl}/convert/${kind}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${converterToken}`,
      },
      body: formData,
      signal: controller.signal,
    });
  } catch {
    if (externalSignal?.aborted) {
      throw new ConverterClientError(
        mapConverterErrorVi("CONVERSION_CANCELLED"),
        "CONVERSION_CANCELLED"
      );
    }
    if (timedOut) {
      throw new ConverterClientError(
        mapConverterErrorVi("CONVERSION_TIMEOUT"),
        "CONVERSION_TIMEOUT"
      );
    }
    throw new ConverterClientError(
      "Không thể kết nối tới dịch vụ chuyển đổi lúc này. Vui lòng thử lại sau ít giây.",
      "CONVERSION_FAILED"
    );
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }

  if (!convertResponse.ok) {
    const payload = await extractErrorPayload(convertResponse);
    const code = payload.code ?? inferCodeFromStatus(convertResponse.status);
    throw new ConverterClientError(
      mapConverterErrorVi(code, payload.message),
      code
    );
  }

  const blob = await convertResponse.blob();
  const fallbackFilename = deriveFallbackFilename(file.name, kind);
  const filename = parseContentDispositionFilename(
    convertResponse.headers.get("content-disposition"),
    fallbackFilename
  );

  return { blob, filename };
}
