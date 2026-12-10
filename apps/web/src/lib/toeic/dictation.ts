export const MAX_DICTATION_TOKENS = 600;

export type DictationTokenStatus = "correct" | "wrong" | "missing" | "extra";

export interface DictationDiffToken {
  status: DictationTokenStatus;
  expected?: string;
  actual?: string;
}

export interface DictationGradeResult {
  tokens: DictationDiffToken[];
  accuracyPercent: number;
  totalExpected: number;
  correctCount: number;
  wrongCount: number;
  missingCount: number;
  extraCount: number;
  missedWords: string[];
  truncated: boolean;
}

interface DictationWordToken {
  display: string;
  norm: string;
}

const EDGE_PUNCTUATION_RE =
  /^[.,!?;:"()[\]{}“”‘’'`~…—–-]+|[.,!?;:"()[\]{}“”‘’'`~…—–-]+$/g;

/**
 * Normalizes a dictation word token by lowercasing, unifying smart apostrophes,
 * and stripping leading/trailing punctuation while keeping internal contractions and hyphens.
 */
export function normalizeDictationToken(raw: string): string {
  if (typeof raw !== "string") {
    return "";
  }
  const normalized = raw
    .trim()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .toLowerCase();
  return normalized.replace(EDGE_PUNCTUATION_RE, "");
}

/**
 * Splits text on whitespace into `{ display, norm }` tokens, omitting pure-punctuation tokens.
 */
export function tokenizeDictation(
  text: string
): Array<{ display: string; norm: string }> {
  if (typeof text !== "string") {
    return [];
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return [];
  }

  const rawParts = trimmed.split(/\s+/);
  const tokens: Array<{ display: string; norm: string }> = [];
  for (const part of rawParts) {
    const norm = normalizeDictationToken(part);
    if (!norm) {
      continue;
    }
    tokens.push({ display: part, norm });
  }
  return tokens;
}

function formatMissedChipWord(token: DictationWordToken): string {
  const cleaned = token.display
    .trim()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(EDGE_PUNCTUATION_RE, "");
  return cleaned || token.norm;
}

/**
 * Computes a word-level LCS diff between reference text and user dictation input.
 * Caps each side at `MAX_DICTATION_TOKENS` (600) to avoid quadratic UI freezes.
 */
export function gradeDictation(
  referenceText: string,
  userText: string
): DictationGradeResult {
  const allRef = tokenizeDictation(referenceText);
  const allUser = tokenizeDictation(userText);
  const truncated =
    allRef.length > MAX_DICTATION_TOKENS ||
    allUser.length > MAX_DICTATION_TOKENS;

  const refTokens = allRef.slice(0, MAX_DICTATION_TOKENS);
  const userTokens = allUser.slice(0, MAX_DICTATION_TOKENS);
  const m = refTokens.length;
  const n = userTokens.length;

  const cols = n + 1;
  const dp = new Uint16Array((m + 1) * cols);

  for (let i = m - 1; i >= 0; i -= 1) {
    const rowOffset = i * cols;
    const nextRowOffset = (i + 1) * cols;
    const refNorm = refTokens[i].norm;
    for (let j = n - 1; j >= 0; j -= 1) {
      if (refNorm === userTokens[j].norm) {
        dp[rowOffset + j] = 1 + dp[nextRowOffset + j + 1];
      } else {
        const down = dp[nextRowOffset + j];
        const right = dp[rowOffset + j + 1];
        dp[rowOffset + j] = down >= right ? down : right;
      }
    }
  }

  const tokens: DictationDiffToken[] = [];
  const missedWords: string[] = [];
  const seenMissedNorms = new Set<string>();

  let correctCount = 0;
  let wrongCount = 0;
  let missingCount = 0;
  let extraCount = 0;

  let pendingDeletes: DictationWordToken[] = [];
  let pendingInserts: DictationWordToken[] = [];

  const recordMissedWord = (token: DictationWordToken) => {
    if (seenMissedNorms.has(token.norm)) {
      return;
    }
    seenMissedNorms.add(token.norm);
    missedWords.push(formatMissedChipWord(token));
  };

  const flushPendingGap = () => {
    if (pendingDeletes.length === 0 && pendingInserts.length === 0) {
      return;
    }
    const pairCount = Math.min(pendingDeletes.length, pendingInserts.length);
    for (let k = 0; k < pairCount; k += 1) {
      const expectedToken = pendingDeletes[k];
      const actualToken = pendingInserts[k];
      tokens.push({
        status: "wrong",
        expected: expectedToken.display,
        actual: actualToken.display,
      });
      wrongCount += 1;
      recordMissedWord(expectedToken);
    }
    for (let k = pairCount; k < pendingDeletes.length; k += 1) {
      const expectedToken = pendingDeletes[k];
      tokens.push({
        status: "missing",
        expected: expectedToken.display,
      });
      missingCount += 1;
      recordMissedWord(expectedToken);
    }
    for (let k = pairCount; k < pendingInserts.length; k += 1) {
      const actualToken = pendingInserts[k];
      tokens.push({
        status: "extra",
        actual: actualToken.display,
      });
      extraCount += 1;
    }
    pendingDeletes = [];
    pendingInserts = [];
  };

  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (refTokens[i].norm === userTokens[j].norm) {
      flushPendingGap();
      tokens.push({
        status: "correct",
        expected: refTokens[i].display,
        actual: userTokens[j].display,
      });
      correctCount += 1;
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
      pendingDeletes.push(refTokens[i]);
      i += 1;
    } else {
      pendingInserts.push(userTokens[j]);
      j += 1;
    }
  }

  while (i < m) {
    pendingDeletes.push(refTokens[i]);
    i += 1;
  }
  while (j < n) {
    pendingInserts.push(userTokens[j]);
    j += 1;
  }
  flushPendingGap();

  const totalExpected = m;
  const accuracyPercent =
    totalExpected === 0 ? 0 : Math.round((correctCount / totalExpected) * 100);

  return {
    tokens,
    accuracyPercent,
    totalExpected,
    correctCount,
    wrongCount,
    missingCount,
    extraCount,
    missedWords,
    truncated,
  };
}
