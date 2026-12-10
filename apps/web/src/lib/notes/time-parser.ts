import type { EventRecurrence, ParsedScheduleLine } from "@/types/domain";

interface TextSpan {
  start: number;
  end: number;
}

interface ExtractedDateResult {
  date: Date;
  span: TextSpan | null;
  invalidExplicitDate: boolean;
}

interface ExtractedRecurrenceResult {
  recurrence: EventRecurrence;
  date: Date;
  spans: TextSpan[];
}

interface ExtractedTimeResult {
  hours: number;
  minutes: number;
  span: TextSpan;
}

const INVALID_DATE_AFTER_UNITS_RE =
  /^\s*(?:câu|điểm|bài|phần|trang|cái|chiếc|người|quyển|cuốn|tờ|giờ|tiếng|phút|giây|k|đ|vnđ|vnd|%)(?![\p{L}\p{N}])/iu;

const CURRENCY_OR_UNIT_SUFFIX_RE =
  /^(?:k|đ|d|vnđ|vnd|%)(?![\p{L}\p{N}])|^\s+(?:cái|chiếc|người|kg|g|mg|ml|lít|trang|câu|điểm|bài|phần|tuổi|tờ|cuốn|quyển)(?![\p{L}\p{N}])/iu;

const NAME_PREFIX_RE =
  /(?:với|cùng|anh|chị|bạn|cô|chú|bác|em|hoa|cây)\s+$/iu;

const ORDINAL_WEEKDAY_PREFIX_RE =
  /(?:lần|phần|bài|chương|câu|mục|bước|tầng|hạng|kỳ|đợt|người|quyển|cuốn|trang|tập|số|điều|khoản)\s+$/iu;

const LOCATION_CODE_PREFIX_RE =
  /(?:phòng|tòa|nhà|khu|sảnh|cổng|lô|tầng|bến|ga|cửa|bàn|ghế|xe|tuyến|mã|số)\s+$/iu;

const WEEKDAY_NAME_TO_JS_DAY: Record<string, number> = {
  "2": 1,
  hai: 1,
  t2: 1,
  mon: 1,
  monday: 1,
  "3": 2,
  ba: 2,
  t3: 2,
  tue: 2,
  tues: 2,
  tuesday: 2,
  "4": 3,
  "tư": 3,
  tu: 3,
  t4: 3,
  wed: 3,
  wednesday: 3,
  "5": 4,
  "năm": 4,
  nam: 4,
  t5: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  "6": 5,
  "sáu": 5,
  sau: 5,
  t6: 5,
  fri: 5,
  friday: 5,
  "7": 6,
  "bảy": 6,
  "bẩy": 6,
  bay: 6,
  t7: 6,
  sat: 6,
  saturday: 6,
  "chủ nhật": 0,
  "chu nhat": 0,
  cn: 0,
  sun: 0,
  sunday: 0,
};

function resolveWeekdayOffset(
  referenceDate: Date,
  targetJsDay: number,
  modifier: "none" | "this" | "next"
): number {
  const refDay = referenceDate.getDay(); // 0=Sun..6=Sat
  const refMon = (refDay + 6) % 7; // 0=Mon..6=Sun
  const targetMon = (targetJsDay + 6) % 7;

  if (modifier === "next") {
    const daysUntilNextMonday = 7 - refMon;
    return daysUntilNextMonday + targetMon;
  }
  if (modifier === "this") {
    return targetMon - refMon;
  }
  return (targetJsDay - refDay + 7) % 7;
}

function parseWeekModifierVi(raw: string | undefined): "none" | "this" | "next" {
  if (!raw) return "none";
  const normalized = raw.toLowerCase().replace(/\s+/g, " ").trim();
  if (normalized === "tuần sau" || normalized === "tuần tới") {
    return "next";
  }
  if (normalized === "tuần này") {
    return "this";
  }
  return "none";
}

/**
 * Computes a deterministic, collision-resistant short key for a normalized note line.
 * Keeps `ignoredLineKeys` stable when unrelated lines are inserted, removed, or reordered.
 */
function hashLineKey(normalizedLine: string, occurrence: number): string {
  const input = `${normalizedLine}#${occurrence}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const part2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `ln_${part1}${part2}`;
}

function addLocalDays(referenceDate: Date, deltaDays: number): Date {
  return new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() + deltaDays,
    0,
    0,
    0,
    0
  );
}

const VI_DAY_TOKEN_SRC =
  "(?:thứ\\s+(?:2|3|4|5|6|7|hai|ba|tư|tu|năm|nam|sáu|sau|bảy|bẩy|bay)|chủ\\s+nhật|chu\\s+nhat|t[2-7]|cn)";
const VI_DAY_LIST_SRC = `${VI_DAY_TOKEN_SRC}(?:\\s*(?:,|và|&)\\s*${VI_DAY_TOKEN_SRC})*`;
const EN_DAY_TOKEN_SRC =
  "(?:monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat|sunday|sun)";
const EN_DAY_LIST_SRC = `${EN_DAY_TOKEN_SRC}(?:\\s*(?:,|and|&)\\s*${EN_DAY_TOKEN_SRC})*`;

const VI_DAY_TOKEN_GLOBAL_RE = new RegExp(VI_DAY_TOKEN_SRC, "giu");
const EN_DAY_TOKEN_GLOBAL_RE = new RegExp(EN_DAY_TOKEN_SRC, "giu");

const WEEKDAYS_RANGE_RE =
  /(?<![\p{L}\p{N}])(?:từ\s+)?(?:thứ\s+(?:2|hai)|t2)\s*(?:đến|tới|-|–|—)\s*(?:thứ\s+(?:6|sáu|sau)|t6)(?![\p{L}\p{N}])/giu;
const WEEKDAYS_KEYWORD_RE =
  /(?<![\p{L}\p{N}])(?:(?:mỗi|hàng\s+tuần|hằng\s+tuần)\s+)?(?:các\s+ngày\s+trong\s+tuần|ngày\s+làm\s+việc|weekdays)(?![\p{L}\p{N}])/giu;
const MONTHLY_PREFIX_RE =
  /(?<![\p{L}\p{N}])(?:mỗi|hàng|hằng)\s+tháng(?:\s+vào)?\s+ngày\s+(\d{1,2})(?![\p{L}\p{N}/.-])/giu;
const MONTHLY_SUFFIX_RE =
  /(?<![\p{L}\p{N}])ngày\s+(\d{1,2})\s+(?:hàng|hằng|mỗi)\s+tháng(?![\p{L}\p{N}])/giu;
const WEEKLY_VI_PREFIX_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])((?:mỗi(?:\\s+tuần)?|hàng\\s+tuần|hằng\\s+tuần)(?:\\s+vào)?)(?:\\s+(sáng|trưa|chiều|tối|đêm))?\\s+(${VI_DAY_LIST_SRC})(?![\\p{L}\\p{N}])`,
  "giu"
);
const WEEKLY_VI_SUFFIX_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(${VI_DAY_LIST_SRC})\\s+(?:hàng|hằng|mỗi)\\s+tuần(?![\\p{L}\\p{N}])`,
  "giu"
);
const WEEKLY_EN_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])every\\s+(${EN_DAY_LIST_SRC})(?![\\p{L}\\p{N}])`,
  "giu"
);
const DAILY_RE =
  /(?<![\p{L}\p{N}])(?:(?:hàng|hằng|mỗi)\s+ngày(?!\s+(?:\d{1,2}\/\d{1,2}|\d{1,2}\s+(?:hàng|hằng|mỗi)\s+tháng|(?:mai|mốt|kia|hôm\s+nay|nay|làm\s+việc|trong\s+tuần)(?![\p{L}\p{N}])))|every\s+day|daily)(?![\p{L}\p{N}])/giu;

function parseSingleWeekdayToken(rawToken: string): number | null {
  const normalized = rawToken.toLowerCase().replace(/\s+/g, " ").trim();
  const key = normalized.startsWith("thứ ")
    ? normalized.slice(4)
    : normalized;
  const day = WEEKDAY_NAME_TO_JS_DAY[key];
  return day === undefined ? null : day;
}

function parseWeekdayList(listText: string, mode: "vi" | "en"): number[] {
  const tokenRe =
    mode === "vi" ? VI_DAY_TOKEN_GLOBAL_RE : EN_DAY_TOKEN_GLOBAL_RE;
  const days = new Set<number>();
  for (const m of listText.matchAll(tokenRe)) {
    const parsed = parseSingleWeekdayToken(m[0]);
    if (parsed !== null) {
      days.add(parsed);
    }
  }
  return Array.from(days).sort((a, b) => a - b);
}

function nearestWeekdayDate(referenceDate: Date, allowedDays: number[]): Date {
  const allowed = new Set(allowedDays);
  for (let offset = 0; offset < 7; offset += 1) {
    const candidate = addLocalDays(referenceDate, offset);
    if (allowed.has(candidate.getDay())) {
      return candidate;
    }
  }
  return addLocalDays(referenceDate, 0);
}

function resolveMonthlyAnchorDate(
  referenceDate: Date,
  byMonthDay: number
): Date {
  const refYear = referenceDate.getFullYear();
  const refMonth = referenceDate.getMonth();
  const refDay = referenceDate.getDate();
  const daysInCurrent = new Date(refYear, refMonth + 1, 0).getDate();
  const clampedCurrent = Math.min(byMonthDay, daysInCurrent);

  if (clampedCurrent >= refDay) {
    return new Date(refYear, refMonth, clampedCurrent, 0, 0, 0, 0);
  }

  const nextProbe = new Date(refYear, refMonth + 1, 1);
  const nextYear = nextProbe.getFullYear();
  const nextMonth = nextProbe.getMonth();
  const daysInNext = new Date(nextYear, nextMonth + 1, 0).getDate();
  return new Date(
    nextYear,
    nextMonth,
    Math.min(byMonthDay, daysInNext),
    0,
    0,
    0,
    0
  );
}

function extractRecurrenceToken(
  line: string,
  referenceDate: Date
): ExtractedRecurrenceResult | null {
  for (const re of [WEEKDAYS_RANGE_RE, WEEKDAYS_KEYWORD_RE]) {
    for (const m of line.matchAll(re)) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      const byWeekday = [1, 2, 3, 4, 5];
      return {
        recurrence: { freq: "weekdays", interval: 1, byWeekday },
        date: nearestWeekdayDate(referenceDate, byWeekday),
        spans: [{ start, end }],
      };
    }
  }

  for (const re of [MONTHLY_PREFIX_RE, MONTHLY_SUFFIX_RE]) {
    for (const m of line.matchAll(re)) {
      const day = Number.parseInt(m[1], 10);
      if (day < 1 || day > 31) {
        continue;
      }
      const start = m.index ?? 0;
      const end = start + m[0].length;
      return {
        recurrence: { freq: "monthly", interval: 1, byMonthDay: day },
        date: resolveMonthlyAnchorDate(referenceDate, day),
        spans: [{ start, end }],
      };
    }
  }

  for (const m of line.matchAll(WEEKLY_VI_PREFIX_RE)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const byWeekday = parseWeekdayList(m[3], "vi");
    if (byWeekday.length === 0) {
      continue;
    }

    // Keep any time-of-day word between "mỗi" and weekday unmasked so time parsing sees e.g. "tối 7h".
    const spans: TextSpan[] = m[2]
      ? [
          { start, end: start + m[1].length },
          { start: end - m[3].length, end },
        ]
      : [{ start, end }];

    return {
      recurrence: { freq: "weekly", interval: 1, byWeekday },
      date: nearestWeekdayDate(referenceDate, byWeekday),
      spans,
    };
  }

  for (const m of line.matchAll(WEEKLY_VI_SUFFIX_RE)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const before = line.slice(0, start);
    if (ORDINAL_WEEKDAY_PREFIX_RE.test(before)) {
      continue;
    }
    if (/^(?:t[2-7]|cn)/iu.test(m[1]) && LOCATION_CODE_PREFIX_RE.test(before)) {
      continue;
    }
    const byWeekday = parseWeekdayList(m[1], "vi");
    if (byWeekday.length === 0) {
      continue;
    }
    return {
      recurrence: { freq: "weekly", interval: 1, byWeekday },
      date: nearestWeekdayDate(referenceDate, byWeekday),
      spans: [{ start, end }],
    };
  }

  for (const m of line.matchAll(WEEKLY_EN_RE)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const byWeekday = parseWeekdayList(m[1], "en");
    if (byWeekday.length === 0) {
      continue;
    }
    return {
      recurrence: { freq: "weekly", interval: 1, byWeekday },
      date: nearestWeekdayDate(referenceDate, byWeekday),
      spans: [{ start, end }],
    };
  }

  for (const m of line.matchAll(DAILY_RE)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    return {
      recurrence: { freq: "daily", interval: 1 },
      date: addLocalDays(referenceDate, 0),
      spans: [{ start, end }],
    };
  }

  return null;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const candidate = new Date(year, month - 1, day, 0, 0, 0, 0);
  return (
    candidate.getFullYear() === year &&
    candidate.getMonth() === month - 1 &&
    candidate.getDate() === day
  );
}

function extractDateToken(
  line: string,
  referenceDate: Date
): ExtractedDateResult {
  const explicitDateRe =
    /(?<![\p{L}\p{N}/.-])(?:ngày\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?![\p{L}\p{N}/.-])/giu;

  for (const match of line.matchAll(explicitDateRe)) {
    const full = match[0];
    const start = match.index ?? 0;
    const end = start + full.length;
    const after = line.slice(end);
    if (INVALID_DATE_AFTER_UNITS_RE.test(after)) {
      continue;
    }

    const day = Number.parseInt(match[1], 10);
    const month = Number.parseInt(match[2], 10);
    const year = match[3]
      ? Number.parseInt(match[3], 10)
      : referenceDate.getFullYear();

    if (year < 1970 || year > 2100 || !isValidCalendarDate(year, month, day)) {
      return {
        date: addLocalDays(referenceDate, 0),
        span: null,
        invalidExplicitDate: true,
      };
    }

    return {
      date: new Date(year, month - 1, day, 0, 0, 0, 0),
      span: { start, end },
      invalidExplicitDate: false,
    };
  }

  const relativePatterns: Array<{
    regex: RegExp;
    offsetDays: number;
    checkMai?: boolean;
    captureGroupOnly?: number;
  }> = [
    {
      regex: /(?<![\p{L}\p{N}])ngày\s+mai(?![\p{L}\p{N}])/giu,
      offsetDays: 1,
    },
    {
      regex: /(?<![\p{L}\p{N}])ngày\s+(?:mốt|kia)(?![\p{L}\p{N}])/giu,
      offsetDays: 2,
    },
    {
      regex: /(?<![\p{L}\p{N}])hôm\s+nay(?![\p{L}\p{N}])/giu,
      offsetDays: 0,
    },
    {
      regex: /(?<![\p{L}\p{N}])(?:sáng|trưa|chiều|tối|đêm)\s+(nay)(?![\p{L}\p{N}])/giu,
      offsetDays: 0,
      captureGroupOnly: 1,
    },
    {
      regex: /(?<![\p{L}\p{N}])tomorrow(?![\p{L}\p{N}])/giu,
      offsetDays: 1,
    },
    {
      regex: /(?<![\p{L}\p{N}])today(?![\p{L}\p{N}])/giu,
      offsetDays: 0,
    },
    {
      regex: /(?<![\p{L}\p{N}])mốt(?![\p{L}\p{N}])/giu,
      offsetDays: 2,
    },
    {
      regex: /(?<![\p{L}\p{N}])mai(?![\p{L}\p{N}])/giu,
      offsetDays: 1,
      checkMai: true,
    },
  ];

  for (const entry of relativePatterns) {
    for (const match of line.matchAll(entry.regex)) {
      const fullStart = match.index ?? 0;
      let start = fullStart;
      let end = fullStart + match[0].length;

      if (entry.captureGroupOnly !== undefined) {
        const groupText = match[entry.captureGroupOnly];
        if (groupText) {
          const offsetInFull = match[0].lastIndexOf(groupText);
          start = fullStart + offsetInFull;
          end = start + groupText.length;
        }
      }

      if (entry.checkMai) {
        const before = line.slice(0, start);
        if (NAME_PREFIX_RE.test(before)) {
          continue;
        }
        const rawMatched = match[0];
        const isCapitalized = rawMatched[0] !== rawMatched[0].toLowerCase();
        const atLineStart = /^\s*(?:[-*•]\s*)?(?:\[[ xX]\]\s*)?$/u.test(before);
        if (isCapitalized && !atLineStart) {
          continue;
        }
      }

      return {
        date: addLocalDays(referenceDate, entry.offsetDays),
        span: { start, end },
        invalidExplicitDate: false,
      };
    }
  }

  // Vietnamese full/numbered weekdays: thứ 2..7, thứ hai..bảy, chủ nhật (+ optional tuần này/sau/tới)
  const viWeekdayRe =
    /(?<![\p{L}\p{N}])(?:ngày\s+)?(?:(thứ)\s+(2|3|4|5|6|7|hai|ba|tư|tu|năm|nam|sáu|sau|bảy|bẩy|bay)|(chủ\s+nhật|chu\s+nhat))(?:\s+(tuần\s+này|tuần\s+sau|tuần\s+tới))?(?![\p{L}\p{N}])/giu;
  for (const match of line.matchAll(viWeekdayRe)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const before = line.slice(0, start);
    if (match[1] && ORDINAL_WEEKDAY_PREFIX_RE.test(before)) {
      continue;
    }

    const dayKey = match[2]
      ? match[2].toLowerCase()
      : (match[3] ?? "").toLowerCase().replace(/\s+/g, " ");
    const targetJsDay = WEEKDAY_NAME_TO_JS_DAY[dayKey];
    if (targetJsDay === undefined) {
      continue;
    }

    const modifier = parseWeekModifierVi(match[4]);
    const offsetDays = resolveWeekdayOffset(referenceDate, targetJsDay, modifier);
    return {
      date: addLocalDays(referenceDate, offsetDays),
      span: { start, end },
      invalidExplicitDate: false,
    };
  }

  // Vietnamese short weekday codes: T2..T7, CN (+ optional tuần này/sau/tới)
  const viShortWeekdayRe =
    /(?<![\p{L}\p{N}])(?:ngày\s+)?(t[2-7]|cn)(?:\s+(tuần\s+này|tuần\s+sau|tuần\s+tới))?(?![\p{L}\p{N}])/giu;
  for (const match of line.matchAll(viShortWeekdayRe)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const before = line.slice(0, start);
    if (LOCATION_CODE_PREFIX_RE.test(before)) {
      continue;
    }

    const dayKey = match[1].toLowerCase();
    const targetJsDay = WEEKDAY_NAME_TO_JS_DAY[dayKey];
    if (targetJsDay === undefined) {
      continue;
    }

    const modifier = parseWeekModifierVi(match[2]);
    const offsetDays = resolveWeekdayOffset(referenceDate, targetJsDay, modifier);
    return {
      date: addLocalDays(referenceDate, offsetDays),
      span: { start, end },
      invalidExplicitDate: false,
    };
  }

  // English weekdays: Monday..Sunday, Mon..Sun (+ optional this/next)
  const enWeekdayRe =
    /(?<![\p{L}\p{N}])(?:(this|next)\s+)?(monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat|sunday|sun)(?![\p{L}\p{N}])/giu;
  for (const match of line.matchAll(enWeekdayRe)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const dayKey = match[2].toLowerCase();
    const targetJsDay = WEEKDAY_NAME_TO_JS_DAY[dayKey];
    if (targetJsDay === undefined) {
      continue;
    }

    const modRaw = match[1]?.toLowerCase();
    const modifier: "none" | "this" | "next" =
      modRaw === "next" ? "next" : modRaw === "this" ? "this" : "none";
    const offsetDays = resolveWeekdayOffset(referenceDate, targetJsDay, modifier);
    return {
      date: addLocalDays(referenceDate, offsetDays),
      span: { start, end },
      invalidExplicitDate: false,
    };
  }

  return {
    date: addLocalDays(referenceDate, 0),
    span: null,
    invalidExplicitDate: false,
  };
}

function resolveHourWithPeriod(
  rawHour: number,
  periodRaw: string | undefined,
  hasAmPmStyle: boolean
): number | null {
  if (rawHour < 0 || rawHour > 23) {
    return null;
  }
  if (!periodRaw) {
    return rawHour;
  }

  const period = periodRaw.toLowerCase();
  if (period === "am") {
    if (rawHour < 1 || rawHour > 12) return null;
    return rawHour === 12 ? 0 : rawHour;
  }
  if (period === "pm") {
    if (rawHour < 1 || rawHour > 12) return null;
    return rawHour === 12 ? 12 : rawHour + 12;
  }
  if (hasAmPmStyle) {
    return null;
  }
  if (period === "sáng") {
    if (rawHour > 12) return null;
    return rawHour;
  }
  if (period === "trưa") {
    if (rawHour === 11 || rawHour === 12) return rawHour;
    if (rawHour >= 1 && rawHour <= 3) return rawHour + 12;
    if (rawHour >= 13 && rawHour <= 14) return rawHour;
    return null;
  }
  if (period === "chiều") {
    if (rawHour >= 1 && rawHour <= 11) return rawHour + 12;
    if (rawHour >= 12 && rawHour <= 18) return rawHour;
    return null;
  }
  if (period === "tối" || period === "đêm") {
    if (rawHour === 12) return period === "đêm" ? 0 : 12;
    if (rawHour >= 1 && rawHour <= 11) return rawHour + 12;
    if (rawHour >= 18 && rawHour <= 23) return rawHour;
    return null;
  }
  return rawHour;
}

function maskSpans(text: string, spans: TextSpan[]): string {
  let out = text;
  for (const span of spans) {
    out =
      out.slice(0, span.start) +
      " ".repeat(span.end - span.start) +
      out.slice(span.end);
  }
  return out;
}

function extractTimeToken(
  line: string,
  dateSpans: TextSpan[]
): ExtractedTimeResult | null {
  const masked = maskSpans(line, dateSpans);

  interface Candidate {
    index: number;
    end: number;
    rawHour: number;
    minutes: number;
    period: string | undefined;
    isAmPm: boolean;
    hasLeadingZeroOr24h: boolean;
    suffixText: string | undefined;
  }

  const candidates: Candidate[] = [];

  // Pattern A: [period] [lúc] HH:MM [am|pm|period]
  const colonRe =
    /(?<![\p{L}\p{N}.:/-])(?:(sáng|trưa|chiều|tối|đêm)\s+(?:lúc\s+)?)?(?<!\d[.,])(\d{1,2}):(\d{2})(?:\s*(am|pm|sáng|trưa|chiều|tối|đêm))?(?![\p{L}\p{N}:])/giu;
  for (const m of masked.matchAll(colonRe)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const suffix = m[4];
    const hasLeadingZeroOr24h =
      m[2].length === 2 || Number.parseInt(m[2], 10) >= 13;
    candidates.push({
      index: start,
      end,
      rawHour: Number.parseInt(m[2], 10),
      minutes: Number.parseInt(m[3], 10),
      period: suffix ?? m[1],
      isAmPm: suffix?.toLowerCase() === "am" || suffix?.toLowerCase() === "pm",
      hasLeadingZeroOr24h,
      suffixText: suffix,
    });
  }

  // Pattern B: [period] [lúc] Hh[MM] / H giờ [MM] [am|pm|period]
  const hourMarkerRe =
    /(?<![\p{L}\p{N}.:/-])(?:(sáng|trưa|chiều|tối|đêm)\s+(?:lúc\s+)?)?(?<!\d[.,])(\d{1,2})\s*(?:h|giờ)(?:\s*(\d{2})(?:\s*(?:phút|p))?)?(?:\s*(am|pm|sáng|trưa|chiều|tối|đêm))?(?![\p{L}\p{N}:])/giu;
  for (const m of masked.matchAll(hourMarkerRe)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const suffix = m[4];
    candidates.push({
      index: start,
      end,
      rawHour: Number.parseInt(m[2], 10),
      minutes: m[3] ? Number.parseInt(m[3], 10) : 0,
      period: suffix ?? m[1],
      isAmPm: suffix?.toLowerCase() === "am" || suffix?.toLowerCase() === "pm",
      hasLeadingZeroOr24h: Number.parseInt(m[2], 10) >= 13,
      suffixText: suffix,
    });
  }

  // Pattern C: H am / H pm
  const amPmRe =
    /(?<![\p{L}\p{N}.:/-])(?<!\d[.,])(\d{1,2})\s*(am|pm)(?![\p{L}\p{N}:])/giu;
  for (const m of masked.matchAll(amPmRe)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    candidates.push({
      index: start,
      end,
      rawHour: Number.parseInt(m[1], 10),
      minutes: 0,
      period: m[2],
      isAmPm: true,
      hasLeadingZeroOr24h: false,
      suffixText: m[2],
    });
  }

  candidates.sort((a, b) => a.index - b.index || b.end - a.end);

  for (const c of candidates) {
    if (c.minutes < 0 || c.minutes > 59) {
      continue;
    }

    let effectiveEnd = c.end;
    let effectivePeriod = c.period;

    // Avoid eating a capitalized Vietnamese noun clause after explicit 24h/zero-padded time,
    // e.g. "09:00 Chiều đi chợ" keeps "Chiều đi chợ" as title and 09:00 as time.
    if (
      c.suffixText &&
      !c.isAmPm &&
      c.hasLeadingZeroOr24h &&
      c.suffixText[0] !== c.suffixText[0].toLowerCase()
    ) {
      effectiveEnd -= c.suffixText.length;
      while (effectiveEnd > c.index && masked[effectiveEnd - 1] === " ") {
        effectiveEnd -= 1;
      }
      effectivePeriod = undefined;
    }

    const after = masked.slice(effectiveEnd);
    if (CURRENCY_OR_UNIT_SUFFIX_RE.test(after)) {
      continue;
    }

    const resolvedHour = resolveHourWithPeriod(
      c.rawHour,
      effectivePeriod,
      c.isAmPm
    );
    if (resolvedHour === null) {
      continue;
    }

    return {
      hours: resolvedHour,
      minutes: c.minutes,
      span: { start: c.index, end: effectiveEnd },
    };
  }

  return null;
}

function removeSpans(line: string, spans: TextSpan[]): string {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  let cursor = 0;
  let out = "";
  for (const span of sorted) {
    if (span.start > cursor) {
      out += line.slice(cursor, span.start);
    }
    if (span.end > cursor) {
      out += " ";
      cursor = span.end;
    }
  }
  if (cursor < line.length) {
    out += line.slice(cursor);
  }
  return out;
}

function cleanEventTitle(
  rawLine: string,
  dateSpans: TextSpan[],
  timeSpan: TextSpan
): string {
  const spans: TextSpan[] = [...dateSpans, timeSpan];

  let text = removeSpans(rawLine, spans);
  text = text.replace(/\s+/g, " ").trim();

  // Strip leading list bullets / checkboxes / punctuation and connectors
  text = text
    .replace(/^\s*(?:[-*•]+\s*)?(?:\[[ xX]\]\s*)?/u, "")
    .replace(/^[,:;–—-]+\s*/u, "");
  for (let i = 0; i < 2; i += 1) {
    text = text
      .replace(/^(?:vào\s+lúc|vào\s+ngày|vào|lúc|at|on)\s+/iu, "")
      .replace(/^[,:;–—-]+\s*/u, "");
  }

  // Strip trailing dangling connectors only when a time/date/recurrence span was removed at the end of the line.
  const hasTrailingSpan = spans.some(
    (s) => rawLine.slice(s.end).replace(/[\s,:;–—.!-]+/gu, "") === ""
  );
  if (hasTrailingSpan) {
    for (let i = 0; i < 2; i += 1) {
      text = text
        .replace(/\s+(?:vào\s+lúc|vào\s+ngày|vào|lúc|ngày|at|on)$/iu, "")
        .replace(/\s*[,:;–—-]+$/u, "")
        .trim();
    }
  } else {
    text = text.replace(/\s*[,:;–—-]+$/u, "").trim();
  }

  return text.slice(0, 200);
}

function formatTimeLabel(hours: number, minutes: number): string {
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

/**
 * Parses a multi-line note body into calendar-ready schedule entries.
 * Strictly ignores prices, quantities, invalid dates/times, and marks lines in `ignoredLineKeys` as `muted: true`.
 */
export function parseNoteScheduleLines(
  content: string,
  referenceDate: Date,
  ignoredLineKeys: string[] = []
): ParsedScheduleLine[] {
  if (!content.trim()) {
    return [];
  }

  const ignoredSet = new Set(ignoredLineKeys);
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  const occurrenceByCanonical = new Map<string, number>();
  const occurrenceByLegacy = new Map<string, number>();
  const results: ParsedScheduleLine[] = [];

  for (const rawLine of lines) {
    const normalized = rawLine.trim().replace(/\s+/g, " ");
    if (!normalized) {
      continue;
    }

    // Normalize leading checkbox state [x]/[X] -> [ ] so checking off a task preserves lineKey and eventId.
    const canonicalNormalized = normalized.replace(
      /^((?:[-*•]\s*)?)\[[xX]\](\s+)/u,
      "$1[ ]$2"
    );
    const occ = occurrenceByCanonical.get(canonicalNormalized) ?? 0;
    occurrenceByCanonical.set(canonicalNormalized, occ + 1);
    const legacyOcc = occurrenceByLegacy.get(normalized) ?? 0;
    occurrenceByLegacy.set(normalized, legacyOcc + 1);

    const checkboxMatch = rawLine.match(/^\s*[-*•]?\s*\[([ xX])\]\s+/u);
    const completed = checkboxMatch
      ? checkboxMatch[1].toLowerCase() === "x"
      : false;

    const recurrenceResult = extractRecurrenceToken(rawLine, referenceDate);
    let anchorDate: Date;
    let dateSpans: TextSpan[];
    let recurrence: EventRecurrence | null;

    if (recurrenceResult) {
      anchorDate = recurrenceResult.date;
      dateSpans = recurrenceResult.spans;
      recurrence = recurrenceResult.recurrence;
    } else {
      const dateResult = extractDateToken(rawLine, referenceDate);
      if (dateResult.invalidExplicitDate) {
        continue;
      }
      anchorDate = dateResult.date;
      dateSpans = dateResult.span ? [dateResult.span] : [];
      recurrence = null;
    }

    const timeResult = extractTimeToken(rawLine, dateSpans);
    if (!timeResult) {
      continue;
    }

    const title = cleanEventTitle(rawLine, dateSpans, timeResult.span);
    if (!title) {
      continue;
    }

    const startAt = new Date(
      anchorDate.getFullYear(),
      anchorDate.getMonth(),
      anchorDate.getDate(),
      timeResult.hours,
      timeResult.minutes,
      0,
      0
    );

    const lineKey = hashLineKey(canonicalNormalized, occ);
    const legacyLineKey = hashLineKey(normalized, legacyOcc);

    results.push({
      lineKey,
      rawLine: rawLine.trim(),
      title,
      timeLabel: formatTimeLabel(timeResult.hours, timeResult.minutes),
      startAt,
      muted: ignoredSet.has(lineKey) || ignoredSet.has(legacyLineKey),
      recurrence,
      completed,
    });
  }

  return results;
}
