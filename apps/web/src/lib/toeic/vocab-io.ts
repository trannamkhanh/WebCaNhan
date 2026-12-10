import type { VocabTier, VocabWord } from "@/types/domain";

export const MAX_VOCAB_IMPORT_ROWS = 200;
export const MAX_VOCAB_IMPORT_BYTES = 1_048_576;

const MAX_WORD_LENGTH = 120;
const MAX_MEANING_LENGTH = 300;
const MAX_IPA_LENGTH = 120;
const MAX_POS_LENGTH = 40;
const MAX_TOPIC_LENGTH = 80;
const MAX_EXAMPLE_LENGTH = 500;
const MAX_ERROR_MESSAGES = 8;

const ANKI_COMMENT_RE =
  /^#(separator|html|notetype(?:\s+column)?|deck(?:\s+column)?|columns|guid\s+column|tags(?:\s+column)?):/i;

const HTML_ENTITY_MAP: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  "#39": "'",
  "#x27": "'",
};

export interface ParsedCustomVocabDraft {
  word: string;
  meaningVi: string;
  ipa: string;
  pos: string;
  tier: VocabTier;
  topic: string;
  exampleEn: string;
  exampleVi: string;
}

export interface VocabImportPreview {
  validItems: ParsedCustomVocabDraft[];
  duplicateCount: number;
  starterOverlapCount: number;
  invalidCount: number;
  cappedCount: number;
  formatDetected: "csv" | "anki_tsv";
  errors: string[];
}

type CanonicalColumnKey =
  | "word"
  | "meaningVi"
  | "ipa"
  | "pos"
  | "tier"
  | "topic"
  | "exampleEn"
  | "exampleVi";

const DEFAULT_COLUMN_ORDER: readonly CanonicalColumnKey[] = [
  "word",
  "meaningVi",
  "ipa",
  "pos",
  "tier",
  "topic",
  "exampleEn",
  "exampleVi",
];

const HEADER_ALIAS_MAP: Record<string, CanonicalColumnKey> = {
  word: "word",
  front: "word",
  term: "word",
  vocabulary: "word",
  vocab: "word",
  english: "word",
  "từ": "word",
  tu: "word",
  "từ vựng": "word",
  "tu vung": "word",
  "từ tiếng anh": "word",

  meaning: "meaningVi",
  meaningvi: "meaningVi",
  "meaning vi": "meaningVi",
  back: "meaningVi",
  definition: "meaningVi",
  def: "meaningVi",
  vietnamese: "meaningVi",
  translation: "meaningVi",
  "nghĩa": "meaningVi",
  nghia: "meaningVi",
  "nghĩa tiếng việt": "meaningVi",
  "nghia tieng viet": "meaningVi",

  ipa: "ipa",
  pronunciation: "ipa",
  phonetic: "ipa",
  "phiên âm": "ipa",
  "phien am": "ipa",

  pos: "pos",
  "part of speech": "pos",
  partofspeech: "pos",
  "từ loại": "pos",
  "tu loai": "pos",

  tier: "tier",
  level: "tier",
  "mốc": "tier",
  moc: "tier",
  "mốc điểm": "tier",
  "moc diem": "tier",

  topic: "topic",
  category: "topic",
  "chủ đề": "topic",
  "chu de": "topic",

  exampleen: "exampleEn",
  "example en": "exampleEn",
  example: "exampleEn",
  "ví dụ": "exampleEn",
  "vi du": "exampleEn",
  "câu ví dụ": "exampleEn",
  "câu ví dụ tiếng anh": "exampleEn",

  examplevi: "exampleVi",
  "example vi": "exampleVi",
  "dịch ví dụ": "exampleVi",
  "dich vi du": "exampleVi",
  "dịch câu ví dụ": "exampleVi",
};

function getUtf8ByteLength(text: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text).byteLength;
  }
  return text.length * 2;
}

function normalizeVocabKey(word: string): string {
  return word.trim().toLowerCase().replace(/\s+/g, " ");
}

function cleanCellText(raw: string): string {
  if (!raw) return "";
  let text = raw.replace(/<!--[\s\S]*?-->/g, "");
  text = text.replace(
    /<\/?(?:br|p|div|li|tr|h[1-6]|blockquote)\b[^<>]*\/?>/gi,
    " "
  );
  text = text.replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^<>]*?)?\s*\/?>/g, "");
  text = text.replace(
    /&(amp|lt|gt|quot|apos|nbsp|#39|#x27);/gi,
    (match, key: string) => HTML_ENTITY_MAP[key.toLowerCase()] ?? match
  );
  return text.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();
}

function normalizeHeaderAlias(raw: string): string {
  return cleanCellText(raw)
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseVocabTier(raw: string, fallback: VocabTier): VocabTier {
  const cleaned = cleanCellText(raw).replace(/\+$/, "").trim();
  if (cleaned === "450") return 450;
  if (cleaned === "600") return 600;
  if (cleaned === "750") return 750;
  if (cleaned === "900") return 900;
  const match = /\b(450|600|750|900)\b/.exec(cleaned);
  if (match) {
    return Number(match[1]) as VocabTier;
  }
  return fallback;
}

function detectDelimiterAndFormat(text: string): {
  delimiter: "," | "\t";
  formatDetected: "csv" | "anki_tsv";
} {
  let pos = 0;
  const sampledLines: string[] = [];

  while (pos < text.length && sampledLines.length < 5) {
    let lineEnd = text.indexOf("\n", pos);
    if (lineEnd === -1) lineEnd = text.length;
    const rawLine = text.slice(pos, lineEnd).replace(/\r$/, "");
    pos = lineEnd < text.length ? lineEnd + 1 : text.length;

    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    if (ANKI_COMMENT_RE.test(trimmed)) {
      const sepMatch = /^#separator:\s*(.+)$/i.exec(trimmed);
      if (sepMatch) {
        const sep = sepMatch[1].trim().toLowerCase();
        if (sep === "tab" || sep === "\\t") {
          return { delimiter: "\t", formatDetected: "anki_tsv" };
        }
        if (sep === "comma" || sep === ",") {
          return { delimiter: ",", formatDetected: "csv" };
        }
      }
      continue;
    }

    sampledLines.push(rawLine);
  }

  let linesWithTab = 0;
  for (const line of sampledLines) {
    let inQuotes = false;
    let hasUnquotedTab = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && i + 1 < line.length && line[i + 1] === '"') {
          i += 1;
          continue;
        }
        inQuotes = !inQuotes;
      } else if (!inQuotes && ch === "\t") {
        hasUnquotedTab = true;
        break;
      }
    }
    if (hasUnquotedTab) {
      linesWithTab += 1;
    }
  }

  if (sampledLines.length > 0 && linesWithTab * 2 >= sampledLines.length) {
    return { delimiter: "\t", formatDetected: "anki_tsv" };
  }

  return { delimiter: ",", formatDetected: "csv" };
}

function parseDelimitedRecords(text: string, delimiter: "," | "\t"): string[][] {
  const records: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let fieldStart = true;
  let justClosedQuote = false;
  let i = 0;

  while (i < text.length) {
    if (!inQuotes && row.length === 0 && fieldStart && field.length === 0) {
      let lineEnd = text.indexOf("\n", i);
      if (lineEnd === -1) lineEnd = text.length;
      const rawLine = text.slice(i, lineEnd).replace(/\r$/, "");
      const trimmedLine = rawLine.trim();
      if (trimmedLine === "" || ANKI_COMMENT_RE.test(trimmedLine)) {
        i = lineEnd < text.length ? lineEnd + 1 : text.length;
        continue;
      }
    }

    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < text.length && text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        justClosedQuote = true;
        i += 1;
        continue;
      }
      if (ch === "\r") {
        field += "\n";
        i += i + 1 < text.length && text[i + 1] === "\n" ? 2 : 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }

    if (fieldStart && ch === '"') {
      inQuotes = true;
      fieldStart = false;
      justClosedQuote = false;
      i += 1;
      continue;
    }

    if (ch === delimiter) {
      row.push(field);
      field = "";
      fieldStart = true;
      justClosedQuote = false;
      i += 1;
      continue;
    }

    if (ch === "\r" || ch === "\n") {
      row.push(field);
      records.push(row);
      row = [];
      field = "";
      fieldStart = true;
      justClosedQuote = false;
      i += ch === "\r" && i + 1 < text.length && text[i + 1] === "\n" ? 2 : 1;
      continue;
    }

    if (justClosedQuote && (ch === " " || ch === "\t") && delimiter !== "\t") {
      i += 1;
      continue;
    }

    justClosedQuote = false;
    fieldStart = false;
    field += ch;
    i += 1;
  }

  if (!fieldStart || row.length > 0 || field.length > 0) {
    row.push(field);
    records.push(row);
  }

  return records;
}

function parseAnkiDirectives(text: string): { tagsColumnIndex: number | null } {
  let tagsColumnIndex: number | null = null;
  let pos = 0;

  while (pos < text.length) {
    let lineEnd = text.indexOf("\n", pos);
    if (lineEnd === -1) lineEnd = text.length;
    const rawLine = text.slice(pos, lineEnd).replace(/\r$/, "");
    pos = lineEnd < text.length ? lineEnd + 1 : text.length;

    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    if (ANKI_COMMENT_RE.test(trimmed)) {
      const tagsColMatch = /^#tags\s+column:\s*(\d+)\s*$/i.exec(trimmed);
      if (tagsColMatch) {
        const oneBased = Number(tagsColMatch[1]);
        if (Number.isInteger(oneBased) && oneBased >= 1) {
          tagsColumnIndex = oneBased - 1;
        }
      }
      continue;
    }

    break;
  }

  return { tagsColumnIndex };
}

function parseAnkiTagsColumn(rawTags: string): {
  tier: VocabTier | null;
  topic: string;
} {
  const tokens = cleanCellText(rawTags)
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean);

  let tier: VocabTier | null = null;
  const topicTokens: string[] = [];

  for (const token of tokens) {
    const tierMatch = /^toeic[-_](450|600|750|900)$/i.exec(token);
    if (tierMatch) {
      if (tier === null) {
        tier = Number(tierMatch[1]) as VocabTier;
      }
      continue;
    }
    if (/^nook$/i.test(token) || /^toeic(?:[-_].*)?$/i.test(token)) {
      continue;
    }
    const normalizedTopic = token.replace(/_/g, " ").trim();
    if (normalizedTopic) {
      topicTokens.push(normalizedTopic);
    }
  }

  return {
    tier,
    topic: topicTokens.join(" ").slice(0, MAX_TOPIC_LENGTH),
  };
}

function resolveColumnIndices(
  firstRow: string[],
  tagsColumnIndex: number | null
): { hasHeader: boolean; columns: Partial<Record<CanonicalColumnKey, number>> } {
  const detected: Partial<Record<CanonicalColumnKey, number>> = {};

  firstRow.forEach((cell, idx) => {
    const alias = normalizeHeaderAlias(cell);
    const key = HEADER_ALIAS_MAP[alias];
    if (key && detected[key] === undefined) {
      detected[key] = idx;
    }
  });

  if (
    detected.word !== undefined &&
    detected.meaningVi !== undefined &&
    detected.word !== detected.meaningVi
  ) {
    return { hasHeader: true, columns: detected };
  }

  const positional: Partial<Record<CanonicalColumnKey, number>> = {};
  DEFAULT_COLUMN_ORDER.forEach((key, idx) => {
    if (tagsColumnIndex !== null && idx === tagsColumnIndex) {
      return;
    }
    positional[key] = idx;
  });
  return { hasHeader: false, columns: positional };
}

function pushImportError(errors: string[], message: string): void {
  if (errors.length < MAX_ERROR_MESSAGES) {
    errors.push(message);
  }
}

/**
 * Parses CSV or Anki TSV vocabulary text into validated custom vocab drafts
 * with duplicate detection, starter overlap tracking, and 200-row capping.
 */
export function parseVocabImportText(
  rawText: string,
  options: {
    defaultTier: VocabTier;
    existingCustomWords: Iterable<string>;
    existingStarterWords?: Iterable<string>;
    skipStarterDuplicates?: boolean;
  }
): VocabImportPreview {
  const textWithoutBom = rawText.replace(/^\uFEFF+/, "");

  if (getUtf8ByteLength(textWithoutBom) > MAX_VOCAB_IMPORT_BYTES) {
    return {
      validItems: [],
      duplicateCount: 0,
      starterOverlapCount: 0,
      invalidCount: 0,
      cappedCount: 0,
      formatDetected: "csv",
      errors: ["Dữ liệu nhập vượt quá giới hạn 1 MB."],
    };
  }

  if (!textWithoutBom.trim()) {
    return {
      validItems: [],
      duplicateCount: 0,
      starterOverlapCount: 0,
      invalidCount: 0,
      cappedCount: 0,
      formatDetected: "csv",
      errors: [],
    };
  }

  const { tagsColumnIndex } = parseAnkiDirectives(textWithoutBom);
  const { delimiter, formatDetected } = detectDelimiterAndFormat(textWithoutBom);
  const rawRecords = parseDelimitedRecords(textWithoutBom, delimiter);
  const records = rawRecords.filter(
    (row) => !row.every((cell) => cell.trim() === "")
  );

  if (records.length === 0) {
    return {
      validItems: [],
      duplicateCount: 0,
      starterOverlapCount: 0,
      invalidCount: 0,
      cappedCount: 0,
      formatDetected,
      errors: [],
    };
  }

  const { hasHeader, columns } = resolveColumnIndices(
    records[0],
    tagsColumnIndex
  );
  const startRowIndex = hasHeader ? 1 : 0;

  const seenCustomKeys = new Set<string>();
  for (const w of options.existingCustomWords) {
    const key = normalizeVocabKey(w);
    if (key) seenCustomKeys.add(key);
  }

  const starterKeys = new Set<string>();
  if (options.existingStarterWords) {
    for (const w of options.existingStarterWords) {
      const key = normalizeVocabKey(w);
      if (key) starterKeys.add(key);
    }
  }

  const skipStarter = options.skipStarterDuplicates === true;
  const validItems: ParsedCustomVocabDraft[] = [];
  const errors: string[] = [];
  let duplicateCount = 0;
  let starterOverlapCount = 0;
  let invalidCount = 0;
  let cappedCount = 0;

  const readCol = (row: string[], key: CanonicalColumnKey): string => {
    const idx = columns[key];
    return idx !== undefined && idx < row.length ? cleanCellText(row[idx]) : "";
  };

  for (let i = startRowIndex; i < records.length; i += 1) {
    const row = records[i];
    if (row.every((cell) => cleanCellText(cell) === "")) {
      continue;
    }

    const displayRowNumber = i + 1;
    const word = readCol(row, "word");
    const meaningVi = readCol(row, "meaningVi");

    if (!word) {
      invalidCount += 1;
      pushImportError(
        errors,
        `Dòng ${displayRowNumber}: thiếu từ vựng tiếng Anh.`
      );
      continue;
    }
    if (word.length > MAX_WORD_LENGTH) {
      invalidCount += 1;
      pushImportError(
        errors,
        `Dòng ${displayRowNumber}: từ "${word.slice(0, 24)}..." vượt quá ${MAX_WORD_LENGTH} ký tự.`
      );
      continue;
    }
    if (!meaningVi) {
      invalidCount += 1;
      pushImportError(
        errors,
        `Dòng ${displayRowNumber}: từ "${word}" thiếu nghĩa tiếng Việt.`
      );
      continue;
    }
    if (meaningVi.length > MAX_MEANING_LENGTH) {
      invalidCount += 1;
      pushImportError(
        errors,
        `Dòng ${displayRowNumber}: nghĩa của từ "${word}" vượt quá ${MAX_MEANING_LENGTH} ký tự.`
      );
      continue;
    }

    const key = normalizeVocabKey(word);
    if (seenCustomKeys.has(key)) {
      duplicateCount += 1;
      continue;
    }

    seenCustomKeys.add(key);

    if (starterKeys.has(key)) {
      starterOverlapCount += 1;
      if (skipStarter) {
        continue;
      }
    }

    if (validItems.length >= MAX_VOCAB_IMPORT_ROWS) {
      cappedCount += 1;
      continue;
    }

    const shouldReadTags =
      tagsColumnIndex !== null &&
      tagsColumnIndex < row.length &&
      tagsColumnIndex !== columns.word &&
      tagsColumnIndex !== columns.meaningVi;
    const tagsInfo = shouldReadTags
      ? parseAnkiTagsColumn(row[tagsColumnIndex])
      : { tier: null, topic: "" };
    const explicitTopic = readCol(row, "topic");
    const topic = (explicitTopic || tagsInfo.topic).slice(0, MAX_TOPIC_LENGTH);
    const tier = parseVocabTier(
      readCol(row, "tier"),
      tagsInfo.tier ?? options.defaultTier
    );

    validItems.push({
      word,
      meaningVi,
      ipa: readCol(row, "ipa").slice(0, MAX_IPA_LENGTH),
      pos: readCol(row, "pos").slice(0, MAX_POS_LENGTH),
      tier,
      topic,
      exampleEn: readCol(row, "exampleEn").slice(0, MAX_EXAMPLE_LENGTH),
      exampleVi: readCol(row, "exampleVi").slice(0, MAX_EXAMPLE_LENGTH),
    });
  }

  return {
    validItems,
    duplicateCount,
    starterOverlapCount,
    invalidCount,
    cappedCount,
    formatDetected,
    errors,
  };
}

function neutralizeCsvFormula(value: string): string {
  if (/^[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

function formatCsvCell(value: string): string {
  const safe = neutralizeCsvFormula(value);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Serializes TOEIC vocabulary entries as UTF-8 BOM RFC 4180 CSV
 * with spreadsheet formula injection neutralization.
 */
export function exportVocabToCsv(words: readonly VocabWord[]): string {
  const header = "word,meaningVi,ipa,pos,tier,topic,exampleEn,exampleVi";
  const lines = [header];

  for (const item of words) {
    const row = [
      formatCsvCell(item.word ?? ""),
      formatCsvCell(item.meaningVi ?? ""),
      formatCsvCell(item.ipa ?? ""),
      formatCsvCell(item.pos ?? ""),
      String(item.tier),
      formatCsvCell(item.topic ?? ""),
      formatCsvCell(item.exampleEn ?? ""),
      formatCsvCell(item.exampleVi ?? ""),
    ].join(",");
    lines.push(row);
  }

  return `\uFEFF${lines.join("\n")}\n`;
}

function collapseAnkiField(value: string | undefined): string {
  if (!value) return "";
  return value.replace(/[\t\r\n]+/g, " ").replace(/ {2,}/g, " ").trim();
}

/**
 * Serializes TOEIC vocabulary entries into an Anki-ready 3-column TSV file
 * (`Front\tBack\tTags`) with `#separator:tab`, `#html:false`, and `#tags column:3` headers.
 */
export function exportVocabToAnkiTsv(words: readonly VocabWord[]): string {
  const header = "#separator:tab\n#html:false\n#tags column:3\n";
  if (words.length === 0) {
    return header;
  }

  const rows = words.map((item) => {
    const front = collapseAnkiField(item.word);
    const meta = [collapseAnkiField(item.pos), collapseAnkiField(item.ipa)]
      .filter(Boolean)
      .join(" · ");
    const examples = [
      collapseAnkiField(item.exampleEn),
      collapseAnkiField(item.exampleVi),
    ]
      .filter(Boolean)
      .join(" — ");

    let back = collapseAnkiField(item.meaningVi);
    if (meta) {
      back += ` [${meta}]`;
    }
    if (examples) {
      back += ` — ${examples}`;
    }

    const topicSlug = collapseAnkiField(item.topic).replace(/\s+/g, "_");
    const tags = topicSlug ? `toeic-${item.tier} ${topicSlug}` : `toeic-${item.tier}`;

    return `${front}\t${back}\t${tags}`;
  });

  return `${header}${rows.join("\n")}\n`;
}
