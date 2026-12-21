import type { DailyDigestPayload } from "./types";

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

const WEEKDAYS_VI = [
  "Chủ Nhật",
  "Thứ Hai",
  "Thứ Ba",
  "Thứ Tư",
  "Thứ Năm",
  "Thứ Sáu",
  "Thứ Bảy",
] as const;

/**
 * Escapes HTML special characters to prevent markup injection in email clients.
 */
export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Converts a UTC timestamp into Vietnam (UTC+7) wall-clock components.
 */
export function getVietnamDateParts(nowMs: number): {
  year: number;
  month: number;
  day: number;
  weekday: number;
  hour: number;
  minute: number;
} {
  const shifted = new Date(nowMs + VN_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    weekday: shifted.getUTCDay(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

/**
 * Returns YYYY-MM-DD in Asia/Ho_Chi_Minh (UTC+7).
 */
export function formatVietnamDayKey(nowMs: number = Date.now()): string {
  const p = getVietnamDateParts(nowMs);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/**
 * Returns UTC epoch milliseconds for 00:00:00 of the current Vietnam calendar day.
 */
export function getVietnamStartOfDayUtcMs(nowMs: number = Date.now()): number {
  const p = getVietnamDateParts(nowMs);
  return Date.UTC(p.year, p.month - 1, p.day, 0, 0, 0, 0) - VN_OFFSET_MS;
}

/**
 * Returns e.g. "Thứ Hai, 21/12/2026" in Vietnam time.
 */
export function formatVietnamDisplayDate(nowMs: number = Date.now()): string {
  const p = getVietnamDateParts(nowMs);
  const weekdayLabel = WEEKDAYS_VI[p.weekday] ?? "Hôm nay";
  return `${weekdayLabel}, ${String(p.day).padStart(2, "0")}/${String(p.month).padStart(2, "0")}/${p.year}`;
}

/**
 * Returns HH:mm in Vietnam time.
 */
export function formatVietnamTimeHHMM(ms: number): string {
  const p = getVietnamDateParts(ms);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

/**
 * Returns dd/MM in Vietnam time.
 */
export function formatVietnamShortDate(ms: number): string {
  const p = getVietnamDateParts(ms);
  return `${String(p.day).padStart(2, "0")}/${String(p.month).padStart(2, "0")}`;
}

/**
 * Returns a natural Vietnamese time-of-day greeting & label for a 0..23 Vietnam hour.
 */
export function getVietnamPeriodLabels(hourVn: number = 7): {
  greeting: string;
  periodShort: string;
  hourLabel: string;
} {
  const h = Math.max(0, Math.min(23, Math.trunc(hourVn)));
  const hourLabel = `${String(h).padStart(2, "0")}:00`;
  if (h >= 5 && h < 11) {
    return { greeting: "Chào buổi sáng", periodShort: "sáng", hourLabel };
  }
  if (h >= 11 && h < 14) {
    return { greeting: "Chào buổi trưa", periodShort: "trưa", hourLabel };
  }
  if (h >= 14 && h < 18) {
    return { greeting: "Chào buổi chiều", periodShort: "chiều", hourLabel };
  }
  return { greeting: "Chào buổi tối", periodShort: "tối", hourLabel };
}

/**
 * Builds a concise, scannable Vietnamese email subject line.
 */
export function buildDailyDigestSubject(payload: DailyDigestPayload): string {
  const dateParts = payload.dayKey.split("-");
  const shortDate =
    dateParts.length === 3 ? `${dateParts[2]}/${dateParts[1]}` : payload.dayKey;
  const { periodShort } = getVietnamPeriodLabels(payload.sendHourVn ?? 7);

  const highlights: string[] = [];
  if (payload.includeCalendar && payload.events.length > 0) {
    highlights.push(`${payload.events.length} lịch hẹn`);
  }
  if (payload.includeCalendar && payload.checklistItems.length > 0) {
    highlights.push(`${payload.checklistItems.length} đầu việc`);
  }
  if (payload.includeToeic && payload.toeic.dueVocabCount > 0) {
    highlights.push(`${payload.toeic.dueVocabCount} từ TOEIC`);
  }

  const prefix = payload.isTest ? "[Thử nghiệm] " : "";
  if (highlights.length === 0) {
    return `${prefix}nook. ${periodShort} ${shortDate} · Tổng quan công việc của bạn`;
  }
  return `${prefix}nook. ${periodShort} ${shortDate} · ${highlights.slice(0, 2).join(", ")}`;
}

/**
 * Renders a Gmail/Apple Mail/Outlook-safe responsive Bento HTML email.
 */
export function renderDailyDigestHtml(payload: DailyDigestPayload): string {
  const safeName = escapeHtml(payload.recipientName || "bạn");
  const safeDate = escapeHtml(payload.displayDateVi);
  const safeUrl = escapeHtml(payload.appUrl);
  const { greeting, hourLabel } = getVietnamPeriodLabels(
    payload.sendHourVn ?? 7
  );

  const sections: string[] = [];

  if (payload.includeCalendar) {
    const eventsHtml =
      payload.events.length > 0
        ? payload.events
            .map(
              (ev) => `
              <tr>
                <td style="padding:7px 0;border-bottom:1px solid #e7e5dd;font-size:13px;color:#18181b;">
                  <span style="display:inline-block;min-width:68px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;font-weight:600;color:#52525b;">${escapeHtml(ev.timeLabel)}</span>
                  <span style="font-weight:500;">${escapeHtml(ev.title)}</span>
                  ${ev.isTomorrow ? `<span style="margin-left:6px;padding:1px 6px;border-radius:999px;background:#efeae0;color:#6b5b3e;font-size:11px;">Ngày mai</span>` : ""}
                </td>
              </tr>`
            )
            .join("")
        : `<tr><td style="padding:6px 0;font-size:13px;color:#71717a;">Không có lịch hẹn nào trong 24 giờ tới.</td></tr>`;

    const checklistHtml =
      payload.checklistItems.length > 0
        ? `<div style="margin-top:12px;padding-top:10px;border-top:1px dashed #ddd8cc;">
            <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#71717a;margin-bottom:6px;">Checklist chưa hoàn thành</div>
            ${payload.checklistItems
              .map(
                (item) => `
                <div style="font-size:13px;line-height:1.5;color:#27272a;padding:3px 0;">
                  &#9744; ${escapeHtml(item.text)}
                  <span style="color:#71717a;font-size:11px;">(${escapeHtml(item.noteTitle)})</span>
                </div>`
              )
              .join("")}
          </div>`
        : "";

    sections.push(`
      <tr>
        <td style="padding:0 0 14px 0;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#fbf8ef;border:1px solid #e7dfc8;border-radius:16px;">
            <tr>
              <td style="padding:18px 20px;">
                <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.07em;color:#78643a;margin-bottom:8px;">
                  Lịch hẹn &amp; Việc hôm nay
                </div>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                  ${eventsHtml}
                </table>
                ${checklistHtml}
              </td>
            </tr>
          </table>
        </td>
      </tr>`);
  }

  if (payload.includeProjects) {
    const projectRows =
      payload.projects.length > 0
        ? payload.projects
            .map((p) => {
              const countdownText =
                p.daysLeft === null
                  ? "Chưa đặt hạn"
                  : p.daysLeft < 0
                    ? `Quá hạn ${Math.abs(p.daysLeft)} ngày`
                    : p.daysLeft === 0
                      ? "Hạn chót hôm nay"
                      : `Còn ${p.daysLeft} ngày${p.dueDateLabel ? ` (${escapeHtml(p.dueDateLabel)})` : ""}`;
              return `
                <tr>
                  <td style="padding:7px 0;border-bottom:1px solid #f0dce3;font-size:13px;color:#27272a;">
                    <div style="font-weight:600;color:#4a1628;">${escapeHtml(p.name)}</div>
                    <div style="font-size:12px;color:#7a3e54;margin-top:2px;">
                      ${p.openTasks} đầu việc đang mở &middot; ${countdownText}
                    </div>
                  </td>
                </tr>`;
            })
            .join("")
        : `<tr><td style="padding:6px 0;font-size:13px;color:#7a3e54;">Chưa có đồ án cá nhân nào đang theo dõi.</td></tr>`;

    sections.push(`
      <tr>
        <td style="padding:0 0 14px 0;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#fdf3f6;border:1px solid #f1d3de;border-radius:16px;">
            <tr>
              <td style="padding:18px 20px;">
                <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.07em;color:#882547;margin-bottom:8px;">
                  Đồ án cá nhân
                </div>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                  ${projectRows}
                </table>
              </td>
            </tr>
          </table>
        </td>
      </tr>`);
  }

  if (payload.includeToeic) {
    const scoreLine =
      payload.toeic.latestScore !== null
        ? `Điểm ước lượng gần nhất: <strong>${payload.toeic.latestScore}</strong> / Mục tiêu <strong>${payload.toeic.targetScore}</strong>`
        : `Mục tiêu hiện tại: <strong>${payload.toeic.targetScore}</strong> TOEIC`;

    sections.push(`
      <tr>
        <td style="padding:0 0 14px 0;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f2fc;border:1px solid #dfd7f3;border-radius:16px;">
            <tr>
              <td style="padding:18px 20px;">
                <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.07em;color:#4e3a88;margin-bottom:10px;">
                  Ôn luyện TOEIC hôm nay
                </div>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                  <tr>
                    <td width="50%" style="padding:10px 12px;background:#ffffff;border:1px solid #e5dff4;border-radius:12px;">
                      <div style="font-size:11px;color:#6b5c96;">Từ vựng đến hạn</div>
                      <div style="font-size:22px;font-weight:700;color:#2f2259;margin-top:2px;">${payload.toeic.dueVocabCount}</div>
                    </td>
                    <td width="10">&nbsp;</td>
                    <td width="50%" style="padding:10px 12px;background:#ffffff;border:1px solid #e5dff4;border-radius:12px;">
                      <div style="font-size:11px;color:#6b5c96;">Sổ lỗi sai cần ôn</div>
                      <div style="font-size:22px;font-weight:700;color:#2f2259;margin-top:2px;">${payload.toeic.dueMistakeCount}</div>
                    </td>
                  </tr>
                </table>
                <div style="margin-top:10px;font-size:12.5px;color:#4c4170;">
                  ${scoreLine}
                </div>
              </td>
            </tr>
          </table>
        </td>
      </tr>`);
  }

  const testBanner = payload.isTest
    ? `<tr>
        <td style="padding:0 0 14px 0;">
          <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:12px;padding:10px 14px;font-size:12px;color:#1d4ed8;">
            Đây là email gửi thử theo yêu cầu của bạn từ không gian làm việc nook.
          </div>
        </td>
      </tr>`
    : "";

  return `<!DOCTYPE html>
<html lang="vi">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>Bản tin sáng từ nook.</title>
  </head>
  <body style="margin:0;padding:0;background:#f3f2ee;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f2ee;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #e4e2da;border-radius:22px;overflow:hidden;">
            <tr>
              <td style="padding:24px 24px 16px 24px;border-bottom:1px solid #eceae2;">
                <div style="font-size:22px;font-weight:800;letter-spacing:-0.04em;color:#18181b;">
                  nook<span style="color:#a1a1aa;">.</span>
                </div>
                <h1 style="margin:10px 0 4px 0;font-size:19px;line-height:1.3;font-weight:700;color:#18181b;">
                  ${greeting}, ${safeName}
                </h1>
                <div style="font-size:13px;color:#71717a;">${safeDate} &middot; Khung nhắc ${hourLabel}</div>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 24px 8px 24px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                  ${testBanner}
                  ${sections.join("")}
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:6px 24px 24px 24px;text-align:center;">
                <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:#18181b;color:#fafafa;text-decoration:none;font-size:13.5px;font-weight:600;padding:12px 24px;border-radius:999px;">
                  Mở không gian làm việc nook. &rarr;
                </a>
                <div style="margin-top:16px;font-size:11.5px;line-height:1.5;color:#71717a;">
                  Bạn nhận được bản tin này vì đã bật nhắc lịch định kỳ lúc ${hourLabel} trên nookdesk.app.<br />
                  Bạn có thể đổi khung giờ hoặc tắt bất kỳ lúc nào trong mục <strong>Nhắc lịch qua Email</strong> trên thanh bên.
                </div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/**
 * Renders a crisp plain-text fallback for email clients & better deliverability.
 */
export function renderDailyDigestText(payload: DailyDigestPayload): string {
  const { greeting, hourLabel } = getVietnamPeriodLabels(
    payload.sendHourVn ?? 7
  );
  const lines: string[] = [
    `nook. — Bản tin nhắc lịch ${hourLabel} (${payload.displayDateVi})`,
    `${greeting}, ${payload.recipientName || "bạn"}!`,
    "",
  ];

  if (payload.includeCalendar) {
    lines.push("== LỊCH HẸN & VIỆC HÔM NAY ==");
    if (payload.events.length === 0) {
      lines.push("- Không có lịch hẹn nào trong 24 giờ tới.");
    } else {
      for (const ev of payload.events) {
        lines.push(
          `- ${ev.timeLabel}: ${ev.title}${ev.isTomorrow ? " (Ngày mai)" : ""}`
        );
      }
    }
    if (payload.checklistItems.length > 0) {
      lines.push("Checklist chưa xong:");
      for (const item of payload.checklistItems) {
        lines.push(`  [ ] ${item.text} (${item.noteTitle})`);
      }
    }
    lines.push("");
  }

  if (payload.includeProjects) {
    lines.push("== ĐỒ ÁN CÁ NHÂN ==");
    if (payload.projects.length === 0) {
      lines.push("- Chưa có đồ án cá nhân nào đang theo dõi.");
    } else {
      for (const p of payload.projects) {
        const due =
          p.daysLeft === null
            ? "Chưa đặt hạn"
            : p.daysLeft < 0
              ? `Quá hạn ${Math.abs(p.daysLeft)} ngày`
              : p.daysLeft === 0
                ? "Hạn chót hôm nay"
                : `Còn ${p.daysLeft} ngày`;
        lines.push(`- ${p.name}: ${p.openTasks} việc đang mở · ${due}`);
      }
    }
    lines.push("");
  }

  if (payload.includeToeic) {
    lines.push("== ÔN LUYỆN TOEIC ==");
    lines.push(`- Từ vựng đến hạn: ${payload.toeic.dueVocabCount}`);
    lines.push(`- Sổ lỗi sai cần ôn: ${payload.toeic.dueMistakeCount}`);
    if (payload.toeic.latestScore !== null) {
      lines.push(
        `- Điểm gần nhất: ${payload.toeic.latestScore} / Mục tiêu ${payload.toeic.targetScore}`
      );
    } else {
      lines.push(`- Mục tiêu TOEIC: ${payload.toeic.targetScore}`);
    }
    lines.push("");
  }

  lines.push(`Mở nook.: ${payload.appUrl}`);
  return lines.join("\n");
}
