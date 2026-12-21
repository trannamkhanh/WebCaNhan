import type { ResendSendResponse } from "./types";

const RESEND_API_ENDPOINT = "https://api.resend.com/emails";
const DEFAULT_FROM_EMAIL = "nook. <onboarding@resend.dev>";

export class ResendConfigError extends Error {
  readonly status = 503;
  readonly code = "RESEND_NOT_CONFIGURED";
  constructor(message: string) {
    super(message);
    this.name = "ResendConfigError";
  }
}

export class ResendDeliveryError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "ResendDeliveryError";
    this.status = status;
    this.code = code;
  }
}

export function isResendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

export function isCustomSenderDomainConfigured(): boolean {
  const from = process.env.RESEND_FROM_EMAIL?.trim() ?? "";
  return Boolean(from) && !from.toLowerCase().includes("resend.dev");
}

export function getResendFromEmail(): string {
  return process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_FROM_EMAIL;
}

export interface SendResendEmailParams {
  to: string;
  subject: string;
  html: string;
  text: string;
  fetchImpl?: typeof fetch;
}

/**
 * Sends a single transactional email via Resend's REST endpoint with clean error mapping.
 */
export async function sendResendEmail({
  to,
  subject,
  html,
  text,
  fetchImpl = fetch,
}: SendResendEmailParams): Promise<ResendSendResponse> {
  const apiKey = process.env.RESEND_API_KEY?.trim() ?? "";
  if (!apiKey) {
    throw new ResendConfigError(
      "Tính năng gửi email chưa được kích hoạt cấu hình gửi thư trên máy chủ."
    );
  }

  const from = getResendFromEmail();

  let res: Response;
  try {
    res = await fetchImpl(RESEND_API_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        html,
        text,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new ResendDeliveryError(
      "Không thể kết nối dịch vụ gửi email lúc này. Vui lòng thử lại sau ít phút.",
      502,
      "EMAIL_NETWORK_ERROR"
    );
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  if (!res.ok) {
    const rawMsg =
      typeof body.message === "string"
        ? body.message
        : typeof body.error === "string"
          ? body.error
          : "";

    if (res.status === 429) {
      throw new ResendDeliveryError(
        "Hệ thống gửi email hôm nay đang đạt ngưỡng giới hạn miễn phí. Vui lòng thử lại vào ngày mai.",
        429,
        "EMAIL_RATE_LIMITED"
      );
    }

    if (
      res.status === 403 &&
      /only send testing emails|verify a domain/i.test(rawMsg)
    ) {
      throw new ResendDeliveryError(
        "Tên miền gửi thư chưa xác thực xong nên tạm thời chỉ gửi thử được tới email chủ tài khoản gửi thư.",
        403,
        "EMAIL_DOMAIN_UNVERIFIED"
      );
    }

    if (res.status === 401) {
      throw new ResendDeliveryError(
        "Khóa xác thực dịch vụ gửi email chưa hợp lệ. Chủ không gian vui lòng kiểm tra lại cấu hình.",
        502,
        "EMAIL_AUTH_FAILED"
      );
    }

    throw new ResendDeliveryError(
      "Chưa thể gửi email lúc này. Vui lòng thử lại sau.",
      502,
      "EMAIL_SEND_FAILED"
    );
  }

  const id = typeof body.id === "string" && body.id ? body.id : "sent";
  return { id };
}
