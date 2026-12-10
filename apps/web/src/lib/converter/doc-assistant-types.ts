export type DocAssistMode = "summarize" | "polish";

export type DocPolishStyle =
  | "academic_vi"
  | "email_vi"
  | "academic_en"
  | "email_en";

export type DocAssistLanguage = "vi" | "en" | "auto";

export interface DocSummaryGlossaryItem {
  term: string;
  meaningVi: string;
}

export interface DocSummaryResult {
  mode: "summarize";
  title: string;
  overview: string;
  keyPoints: string[];
  actionItems: string[];
  glossary: DocSummaryGlossaryItem[];
}

export interface DocPolishEditItem {
  original: string;
  improved: string;
  reasonVi: string;
}

export interface DocPolishResult {
  mode: "polish";
  revisedText: string;
  summaryVi: string;
  edits: DocPolishEditItem[];
}

export type DocAssistResult = DocSummaryResult | DocPolishResult;

/**
 * Strips leading markdown bullet or checkbox prefixes from a summary item line.
 */
export function stripChecklistAndBulletPrefix(text: string): string {
  return text
    .trim()
    .replace(/^(?:[-*•]\s*)?\[[ xX]?\]\s*/, "")
    .replace(/^[-*•]\s+/, "")
    .trim();
}

function collapseToSingleLine(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, " ").trim();
}

/**
 * Formats a structured document summary as Markdown suitable for Notes with `- [ ]` checklists.
 */
export function formatSummaryAsNoteMarkdown(summary: DocSummaryResult): string {
  const sections: string[] = [`## Tóm tắt\n${summary.overview.trim()}`];

  const keyPointLines = summary.keyPoints
    .map((point) => collapseToSingleLine(stripChecklistAndBulletPrefix(point)))
    .filter(Boolean);
  if (keyPointLines.length > 0) {
    sections.push(
      `## Ý chính\n${keyPointLines.map((point) => `- ${point}`).join("\n")}`
    );
  }

  const actionLines = summary.actionItems
    .map((item) => collapseToSingleLine(stripChecklistAndBulletPrefix(item)))
    .filter(Boolean);
  if (actionLines.length > 0) {
    sections.push(
      `## Việc cần làm\n${actionLines.map((item) => `- [ ] ${item}`).join("\n")}`
    );
  }

  const glossaryLines = summary.glossary
    .map((entry) => ({
      term: collapseToSingleLine(entry.term),
      meaningVi: collapseToSingleLine(entry.meaningVi),
    }))
    .filter((entry) => entry.term.length > 0 && entry.meaningVi.length > 0);
  if (glossaryLines.length > 0) {
    sections.push(
      `## Thuật ngữ chính\n${glossaryLines
        .map((entry) => `- **${entry.term}**: ${entry.meaningVi}`)
        .join("\n")}`
    );
  }

  return sections.join("\n\n").trim();
}
