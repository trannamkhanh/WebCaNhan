export interface ChecklistItem {
  lineIndex: number;
  checked: boolean;
  text: string;
  rawLine: string;
}

const CHECKLIST_PARSE_RE = /^\s*[-*•]?\s*\[([ xX])\]\s+(.+)$/;
const CHECKLIST_TOGGLE_RE = /^(\s*[-*•]?\s*)\[([ xX])\]((?:\s.*)?)$/;

/**
 * Parses Markdown-style checklist lines (`- [ ]`, `* [x]`, `• [X]`, `[ ]`) from note content.
 */
export function parseChecklistItems(content: string): ChecklistItem[] {
  if (!content) {
    return [];
  }

  const lines = content.split(/\r\n|\r|\n/);
  const items: ChecklistItem[] = [];

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const rawLine = lines[lineIndex];
    const match = rawLine.match(CHECKLIST_PARSE_RE);
    if (!match) {
      continue;
    }

    const text = match[2].trim();
    if (!text) {
      continue;
    }

    items.push({
      lineIndex,
      checked: match[1].toLowerCase() === "x",
      text,
      rawLine,
    });
  }

  return items;
}

/**
 * Toggles the checkbox state (`[ ]` <-> `[x]`) at `lineIndex` while preserving CRLF/LF line endings
 * and keeping all other lines verbatim.
 */
export function toggleChecklistLine(content: string, lineIndex: number): string {
  if (!Number.isInteger(lineIndex) || lineIndex < 0) {
    return content;
  }

  const parts = content.split(/(\r\n|\r|\n)/);
  const targetIndex = lineIndex * 2;
  if (targetIndex >= parts.length) {
    return content;
  }

  const targetLine = parts[targetIndex];
  const match = targetLine.match(CHECKLIST_TOGGLE_RE);
  if (!match) {
    return content;
  }

  const nextMark = match[2].toLowerCase() === "x" ? " " : "x";
  parts[targetIndex] = `${match[1]}[${nextMark}]${match[3]}`;
  return parts.join("");
}

/**
 * Appends a new unchecked `- [ ] ` checklist item at the start of an empty note or on a new line.
 */
export function appendChecklistLine(content: string): string {
  if (!content.trim()) {
    return "- [ ] ";
  }

  if (
    content.endsWith("\r\n") ||
    content.endsWith("\n") ||
    content.endsWith("\r")
  ) {
    return `${content}- [ ] `;
  }

  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  return `${content}${eol}- [ ] `;
}
