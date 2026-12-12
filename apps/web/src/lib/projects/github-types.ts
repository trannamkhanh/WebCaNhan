export interface ParsedGitHubRepo {
  owner: string;
  repo: string;
  fullName: string;
}

export interface GitHubPullItem {
  number: number;
  title: string;
  htmlUrl: string;
  author: string;
  draft: boolean;
  createdAt: string;
  updatedAt: string;
  labels: string[];
}

export interface GitHubIssueItem {
  number: number;
  title: string;
  htmlUrl: string;
  author: string;
  comments: number;
  createdAt: string;
  updatedAt: string;
  labels: string[];
}

export interface GitHubCommitItem {
  sha: string;
  shortSha: string;
  messageHeadline: string;
  htmlUrl: string;
  authorName: string;
  committedAt: string;
}

export interface GitHubRepoMeta {
  fullName: string;
  description: string | null;
  htmlUrl: string;
  defaultBranch: string;
  language: string | null;
  stars: number;
  openIssuesCount: number;
  isPrivate: boolean;
  pushedAt: string | null;
}

export interface GitHubRepoSnapshot {
  repo: GitHubRepoMeta;
  pulls: GitHubPullItem[];
  issues: GitHubIssueItem[];
  commits: GitHubCommitItem[];
  fetchedAt: number;
}

const GITHUB_OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const GITHUB_REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const DEMO_GITHUB_FETCHED_AT = Date.UTC(2026, 11, 12, 9, 0, 0);

function hasUnsafePathSegments(pathStr: string): boolean {
  const rawParts = pathStr.split("/");
  for (const part of rawParts) {
    if (part === "." || part === "..") {
      return true;
    }
    if (part.includes("%")) {
      try {
        const decoded = decodeURIComponent(part);
        if (
          decoded === "." ||
          decoded === ".." ||
          decoded.includes("/") ||
          decoded.includes("\\")
        ) {
          return true;
        }
      } catch {
        return true;
      }
    }
  }
  return false;
}

function parseGitHubUrlCandidate(candidateUrl: string): {
  owner: string;
  rawRepo: string;
} | null {
  const authMatch = /^https?:\/\/([^/]+)(\/.*)?$/i.exec(candidateUrl);
  if (!authMatch) {
    return null;
  }

  const authority = authMatch[1];
  if (authority.includes(":") || authority.includes("@")) {
    return null;
  }

  const rawPath = authMatch[2] ?? "";
  if (hasUnsafePathSegments(rawPath)) {
    return null;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(candidateUrl);
  } catch {
    return null;
  }

  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
    return null;
  }
  if (
    parsedUrl.username !== "" ||
    parsedUrl.password !== "" ||
    parsedUrl.port !== ""
  ) {
    return null;
  }
  if (
    parsedUrl.hostname !== "github.com" &&
    parsedUrl.hostname !== "www.github.com"
  ) {
    return null;
  }
  if (parsedUrl.search !== "" || parsedUrl.hash !== "") {
    return null;
  }

  const withoutTrailingSlash = rawPath.endsWith("/")
    ? rawPath.slice(0, -1)
    : rawPath;
  const pathBody = withoutTrailingSlash.startsWith("/")
    ? withoutTrailingSlash.slice(1)
    : withoutTrailingSlash;
  if (!pathBody) {
    return null;
  }

  const segments = pathBody.split("/");
  if (segments.length < 2 || segments.some((seg) => seg.length === 0)) {
    return null;
  }

  return {
    owner: segments[0],
    rawRepo: segments[1],
  };
}

/**
 * Strictly parses a GitHub repository identifier (`owner/repo`, `github.com/owner/repo`, or full URL)
 * while rejecting host spoofing, unsafe URL schemes, query/hash fragments, and traversal segments.
 */
export function parseGitHubRepoInput(raw: string): ParsedGitHubRepo | null {
  if (typeof raw !== "string") {
    return null;
  }

  const trimmed = raw.trim();
  if (!trimmed || /[?#\\]/.test(trimmed) || /\s/.test(trimmed)) {
    return null;
  }

  let owner = "";
  let rawRepo = "";

  const lower = trimmed.toLowerCase();
  if (lower.startsWith("https://") || lower.startsWith("http://")) {
    const parsedFromUrl = parseGitHubUrlCandidate(trimmed);
    if (!parsedFromUrl) {
      return null;
    }
    owner = parsedFromUrl.owner;
    rawRepo = parsedFromUrl.rawRepo;
  } else {
    if (trimmed.includes(":") || trimmed.startsWith("/")) {
      return null;
    }

    if (
      lower.startsWith("github.com/") ||
      lower.startsWith("www.github.com/")
    ) {
      const parsedFromSchemeless = parseGitHubUrlCandidate(
        `https://${trimmed}`
      );
      if (!parsedFromSchemeless) {
        return null;
      }
      owner = parsedFromSchemeless.owner;
      rawRepo = parsedFromSchemeless.rawRepo;
    } else {
      if (hasUnsafePathSegments(trimmed)) {
        return null;
      }
      const segments = trimmed.split("/");
      if (segments.length !== 2 || !segments[0] || !segments[1]) {
        return null;
      }
      owner = segments[0];
      rawRepo = segments[1];
    }
  }

  if (!GITHUB_OWNER_RE.test(owner)) {
    return null;
  }

  const repo = rawRepo.endsWith(".git") ? rawRepo.slice(0, -4) : rawRepo;
  if (repo === "." || repo === ".." || !GITHUB_REPO_RE.test(repo)) {
    return null;
  }

  return {
    owner,
    repo,
    fullName: `${owner}/${repo}`,
  };
}

/**
 * Builds a deterministic read-only GitHub snapshot for Demo Mode previews.
 */
export function createDemoGitHubSnapshot(
  repoInput?: string | null
): GitHubRepoSnapshot {
  const parsed = parseGitHubRepoInput(repoInput ?? "");
  const fullName = parsed?.fullName ?? "trannamkhanh/WebCaNhan";
  const owner = parsed?.owner ?? "trannamkhanh";
  const repoUrl = `https://github.com/${fullName}`;

  return {
    repo: {
      fullName,
      description:
        "Không gian làm việc cá nhân cho ghi chú, lịch trình, đồ án học kỳ và luyện tập tiếng Anh.",
      htmlUrl: repoUrl,
      defaultBranch: "main",
      language: "TypeScript",
      stars: 14,
      openIssuesCount: 4,
      isPrivate: false,
      pushedAt: "2026-12-12T08:30:00Z",
    },
    pulls: [
      {
        number: 18,
        title: "Hoàn thiện bảng Kanban theo giai đoạn và đồng bộ hạn chót",
        htmlUrl: `${repoUrl}/pull/18`,
        author: owner,
        draft: false,
        createdAt: "2026-12-11T09:15:00Z",
        updatedAt: "2026-12-12T08:10:00Z",
        labels: ["đồ án", "giao diện"],
      },
      {
        number: 17,
        title: "Bổ sung kho tài liệu tham khảo và xuất trích dẫn IEEE/APA",
        htmlUrl: `${repoUrl}/pull/17`,
        author: owner,
        draft: true,
        createdAt: "2026-12-10T14:20:00Z",
        updatedAt: "2026-12-12T06:45:00Z",
        labels: ["tài liệu"],
      },
    ],
    issues: [
      {
        number: 21,
        title: "Tối ưu thao tác chuyển cột trên màn hình di động nhỏ",
        htmlUrl: `${repoUrl}/issues/21`,
        author: owner,
        comments: 3,
        createdAt: "2026-12-10T11:00:00Z",
        updatedAt: "2026-12-12T07:50:00Z",
        labels: ["di động", "ưu tiên"],
      },
      {
        number: 19,
        title: "Kiểm tra lại bộ lọc tìm kiếm nhanh trong bảng điều khiển",
        htmlUrl: `${repoUrl}/issues/19`,
        author: owner,
        comments: 1,
        createdAt: "2026-12-09T16:40:00Z",
        updatedAt: "2026-12-11T19:05:00Z",
        labels: ["tìm kiếm"],
      },
    ],
    commits: [
      {
        sha: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
        shortSha: "a1b2c3d",
        messageHeadline: "feat(projects): hoàn thiện bộ lọc trạng thái công việc",
        htmlUrl: `${repoUrl}/commit/a1b2c3d4e5f60718293a4b5c6d7e8f9012345678`,
        authorName: "Tran Nam Khanh",
        committedAt: "2026-12-12T08:30:00Z",
      },
      {
        sha: "b2c3d4e5f60718293a4b5c6d7e8f90123456789a",
        shortSha: "b2c3d4e",
        messageHeadline:
          "fix(calendar): giữ nguyên thời điểm tạo sự kiện khi cập nhật hạn",
        htmlUrl: `${repoUrl}/commit/b2c3d4e5f60718293a4b5c6d7e8f90123456789a`,
        authorName: "Tran Nam Khanh",
        committedAt: "2026-12-11T16:15:00Z",
      },
      {
        sha: "c3d4e5f60718293a4b5c6d7e8f90123456789ab0",
        shortSha: "c3d4e5f",
        messageHeadline: "docs(hk2): cập nhật lộ trình 7 mốc đồ án chuyên ngành",
        htmlUrl: `${repoUrl}/commit/c3d4e5f60718293a4b5c6d7e8f90123456789ab0`,
        authorName: "Tran Nam Khanh",
        committedAt: "2026-12-10T10:00:00Z",
      },
    ],
    fetchedAt: DEMO_GITHUB_FETCHED_AT,
  };
}
