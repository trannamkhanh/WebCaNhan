export type CommandGroup =
  | "nav"
  | "action"
  | "project"
  | "note"
  | "event"
  | "vocab";

export interface CommandSearchItem {
  id: string;
  group: CommandGroup;
  title: string;
  subtitle: string;
  keywords: string;
}

const GROUP_ORDER: CommandGroup[] = [
  "nav",
  "action",
  "project",
  "note",
  "event",
  "vocab",
];

const GROUP_INDEX: Record<CommandGroup, number> = {
  nav: 0,
  action: 1,
  project: 2,
  note: 3,
  event: 4,
  vocab: 5,
};

/**
 * Normalizes text for accent-insensitive Vietnamese and ASCII search.
 */
export function normalizeSearchText(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function computeMatchScore(
  item: CommandSearchItem,
  normQuery: string,
  tokens: string[]
): number | null {
  const normTitle = normalizeSearchText(item.title);
  const normSubtitle = normalizeSearchText(item.subtitle);
  const normKeywords = normalizeSearchText(item.keywords);
  const combined = `${normTitle} ${normSubtitle} ${normKeywords}`;

  for (const token of tokens) {
    if (!combined.includes(token)) {
      return null;
    }
  }

  if (normTitle === normQuery) return 0;
  if (normTitle.startsWith(normQuery)) return 1;
  if (normTitle.includes(normQuery)) return 2;
  if (tokens.every((t) => normTitle.includes(t))) return 3;
  if (normSubtitle.includes(normQuery)) return 4;
  if (normKeywords.includes(normQuery)) return 5;
  return 6;
}

/**
 * Filters and ranks command items by accent-insensitive match quality while preserving clean grouping.
 */
export function filterCommandItems<T extends CommandSearchItem>(
  items: T[],
  query: string,
  limitPerGroup = 8
): T[] {
  const safeLimit = Math.max(1, Math.floor(limitPerGroup));
  const normQuery = normalizeSearchText(query);

  if (!normQuery) {
    const buckets = new Map<CommandGroup, T[]>();
    for (const group of GROUP_ORDER) {
      buckets.set(group, []);
    }
    for (const item of items) {
      const list = buckets.get(item.group);
      if (list && list.length < safeLimit) {
        list.push(item);
      }
    }
    const ordered: T[] = [];
    for (const group of GROUP_ORDER) {
      const list = buckets.get(group);
      if (list && list.length > 0) {
        ordered.push(...list);
      }
    }
    return ordered;
  }

  const tokens = normQuery.split(" ").filter(Boolean);
  const scoredBuckets = new Map<
    CommandGroup,
    Array<{ item: T; score: number; index: number }>
  >();

  items.forEach((item, index) => {
    const score = computeMatchScore(item, normQuery, tokens);
    if (score === null) return;
    const list = scoredBuckets.get(item.group) ?? [];
    list.push({ item, score, index });
    scoredBuckets.set(item.group, list);
  });

  const nonEmptyGroups = Array.from(scoredBuckets.entries()).map(
    ([group, entries]) => {
      entries.sort((a, b) =>
        a.score !== b.score ? a.score - b.score : a.index - b.index
      );
      const sliced = entries.slice(0, safeLimit);
      return {
        group,
        bestScore: sliced[0].score,
        items: sliced.map((entry) => entry.item),
      };
    }
  );

  nonEmptyGroups.sort((a, b) =>
    a.bestScore !== b.bestScore
      ? a.bestScore - b.bestScore
      : GROUP_INDEX[a.group] - GROUP_INDEX[b.group]
  );

  return nonEmptyGroups.flatMap((entry) => entry.items);
}
