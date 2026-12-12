import {
  AuthError,
  verifyAllowedRequest,
  type VerifiedUserIdentity,
} from "@/lib/firebase/admin";
import {
  parseGitHubRepoInput,
  type GitHubCommitItem,
  type GitHubIssueItem,
  type GitHubPullItem,
  type GitHubRepoMeta,
  type GitHubRepoSnapshot,
} from "@/lib/projects/github-types";

const GITHUB_API_BASE = "https://api.github.com";
const GITHUB_API_VERSION = "2022-11-28";
const GITHUB_USER_AGENT = "nook-workspace-app";
const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_LIST_ITEMS = 10;
const MAX_LABELS_PER_ITEM = 5;
const MAX_COMMIT_HEADLINE_CHARS = 160;

/**
 * Structured error thrown by the server-side GitHub repository tracker service.
 */
export class GitHubServiceError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "GitHubServiceError";
    this.status = status;
    this.code = code;
  }
}

export interface GitHubFetchDeps {
  fetchImpl?: typeof fetch;
  token?: string | null;
  timeoutMs?: number;
  nowMs?: number;
}

export interface GitHubRouteDeps extends GitHubFetchDeps {
  verifyRequest?: (req: Request) => Promise<VerifiedUserIdentity>;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTimeoutOrAbortError(err: unknown): boolean {
  if (!err || typeof err !== "object") {
    return false;
  }
  const name = (err as { name?: unknown }).name;
  return name === "TimeoutError" || name === "AbortError";
}

function clampString(raw: unknown, maxLength: number): string {
  if (typeof raw !== "string") {
    return "";
  }
  return raw.trim().slice(0, maxLength).trim();
}

function clampNullableString(raw: unknown, maxLength: number): string | null {
  const cleaned = clampString(raw, maxLength);
  return cleaned.length > 0 ? cleaned : null;
}

function readNonNegativeInt(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) {
    return 0;
  }
  return Math.trunc(raw);
}

function readPositiveNumber(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) {
    return null;
  }
  return Math.trunc(raw);
}

function sanitizeGitHubWebUrl(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return fallback;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      (parsed.hostname === "github.com" || parsed.hostname === "www.github.com")
    ) {
      return parsed.toString();
    }
  } catch {
    return fallback;
  }
  return fallback;
}

function readUserLogin(userRaw: unknown): string {
  if (!isPlainRecord(userRaw)) {
    return "unknown";
  }
  return clampString(userRaw.login, 80) || "unknown";
}

function extractLabels(labelsRaw: unknown): string[] {
  if (!Array.isArray(labelsRaw)) {
    return [];
  }
  const labels: string[] = [];
  for (const entry of labelsRaw) {
    let name = "";
    if (typeof entry === "string") {
      name = clampString(entry, 40);
    } else if (isPlainRecord(entry)) {
      name = clampString(entry.name, 40);
    }
    if (!name) {
      continue;
    }
    labels.push(name);
    if (labels.length >= MAX_LABELS_PER_ITEM) {
      break;
    }
  }
  return labels;
}

function isRateLimitedResponse(res: Response): boolean {
  if (res.status === 429) {
    return true;
  }
  if (res.status === 403) {
    const remaining = res.headers.get("x-ratelimit-remaining")?.trim();
    return remaining === "0";
  }
  return false;
}

function mapNonOkResponseError(res: Response): GitHubServiceError {
  if (res.status === 404) {
    return new GitHubServiceError(
      "Không tìm thấy kho mã nguồn trên GitHub hoặc kho đang ở chế độ riêng tư chưa được cấp quyền truy cập.",
      404,
      "REPO_NOT_FOUND"
    );
  }
  if (res.status === 401 || res.status === 403) {
    return new GitHubServiceError(
      "Không có quyền truy cập kho mã nguồn GitHub này. Vui lòng kiểm tra lại quyền truy cập.",
      403,
      "REPO_FORBIDDEN"
    );
  }
  return new GitHubServiceError(
    "Không thể tải dữ liệu từ GitHub lúc này. Vui lòng thử lại sau.",
    502,
    "UPSTREAM_ERROR"
  );
}

function cancelResponseBodies(responses: readonly Response[]): void {
  for (const res of responses) {
    try {
      void Promise.resolve(res.body?.cancel?.()).catch(() => {});
    } catch {
      // Best-effort cancellation of unread streams.
    }
  }
}

async function readJsonSafely(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch (err) {
    if (isTimeoutOrAbortError(err)) {
      throw err;
    }
    throw new GitHubServiceError(
      "Phản hồi từ GitHub không hợp lệ. Vui lòng thử lại sau.",
      502,
      "UPSTREAM_ERROR"
    );
  }
}

function normalizeRepoMeta(
  raw: unknown,
  fallbackFullName: string
): GitHubRepoMeta {
  if (!isPlainRecord(raw)) {
    throw new GitHubServiceError(
      "Dữ liệu kho mã nguồn từ GitHub không hợp lệ. Vui lòng thử lại sau.",
      502,
      "UPSTREAM_ERROR"
    );
  }

  const fullName = clampString(raw.full_name, 160) || fallbackFullName;
  const fallbackUrl = `https://github.com/${fallbackFullName}`;

  return {
    fullName,
    description: clampNullableString(raw.description, 500),
    htmlUrl: sanitizeGitHubWebUrl(raw.html_url, fallbackUrl),
    defaultBranch: clampString(raw.default_branch, 120) || "main",
    language: clampNullableString(raw.language, 80),
    stars: readNonNegativeInt(raw.stargazers_count),
    openIssuesCount: readNonNegativeInt(raw.open_issues_count),
    isPrivate: Boolean(raw.private),
    pushedAt: clampNullableString(raw.pushed_at, 64),
  };
}

function normalizePulls(raw: unknown, fullName: string): GitHubPullItem[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const items: GitHubPullItem[] = [];
  for (const entry of raw) {
    if (!isPlainRecord(entry)) {
      continue;
    }
    const number = readPositiveNumber(entry.number);
    if (number === null) {
      continue;
    }
    items.push({
      number,
      title: clampString(entry.title, 300) || `Pull Request #${number}`,
      htmlUrl: sanitizeGitHubWebUrl(
        entry.html_url,
        `https://github.com/${fullName}/pull/${number}`
      ),
      author: readUserLogin(entry.user),
      draft: Boolean(entry.draft),
      createdAt: clampString(entry.created_at, 64),
      updatedAt: clampString(entry.updated_at, 64),
      labels: extractLabels(entry.labels),
    });
    if (items.length >= MAX_LIST_ITEMS) {
      break;
    }
  }
  return items;
}

function normalizeIssues(raw: unknown, fullName: string): GitHubIssueItem[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const items: GitHubIssueItem[] = [];
  for (const entry of raw) {
    if (!isPlainRecord(entry)) {
      continue;
    }
    // GitHub /issues returns pull requests alongside issues; exclude them strictly.
    if (entry.pull_request != null) {
      continue;
    }
    const number = readPositiveNumber(entry.number);
    if (number === null) {
      continue;
    }
    items.push({
      number,
      title: clampString(entry.title, 300) || `Issue #${number}`,
      htmlUrl: sanitizeGitHubWebUrl(
        entry.html_url,
        `https://github.com/${fullName}/issues/${number}`
      ),
      author: readUserLogin(entry.user),
      comments: readNonNegativeInt(entry.comments),
      createdAt: clampString(entry.created_at, 64),
      updatedAt: clampString(entry.updated_at, 64),
      labels: extractLabels(entry.labels),
    });
    if (items.length >= MAX_LIST_ITEMS) {
      break;
    }
  }
  return items;
}

function normalizeCommits(raw: unknown, fullName: string): GitHubCommitItem[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const items: GitHubCommitItem[] = [];
  for (const entry of raw) {
    if (!isPlainRecord(entry)) {
      continue;
    }
    const sha = clampString(entry.sha, 64);
    if (!sha) {
      continue;
    }

    const commitRecord = isPlainRecord(entry.commit) ? entry.commit : null;
    const rawMessage =
      typeof commitRecord?.message === "string" ? commitRecord.message : "";
    const firstLine = (rawMessage.split(/\r?\n/)[0] ?? "")
      .trim()
      .slice(0, MAX_COMMIT_HEADLINE_CHARS)
      .trim();

    const commitAuthor = isPlainRecord(commitRecord?.author)
      ? commitRecord.author
      : null;
    const commitCommitter = isPlainRecord(commitRecord?.committer)
      ? commitRecord.committer
      : null;
    const userAuthor = isPlainRecord(entry.author) ? entry.author : null;

    const authorName =
      clampString(commitAuthor?.name, 100) ||
      clampString(userAuthor?.login, 100) ||
      clampString(commitCommitter?.name, 100) ||
      "unknown";

    const committedAt =
      clampString(commitAuthor?.date, 64) ||
      clampString(commitCommitter?.date, 64) ||
      "";

    items.push({
      sha,
      shortSha: sha.slice(0, 7),
      messageHeadline: firstLine || "(Không có mô tả commit)",
      htmlUrl: sanitizeGitHubWebUrl(
        entry.html_url,
        `https://github.com/${fullName}/commit/${sha}`
      ),
      authorName,
      committedAt,
    });
    if (items.length >= MAX_LIST_ITEMS) {
      break;
    }
  }
  return items;
}

function jsonResponse(
  body: unknown,
  status: number,
  cacheControl = "no-store"
): Response {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": cacheControl,
    },
  });
}

/**
 * Fetches read-only GitHub metadata, open PRs, open issues (excluding PRs), and latest commits
 * against hardcoded `https://api.github.com/repos/${owner}/${repo}` endpoints.
 */
export async function fetchGitHubRepoSnapshot(
  repoInput: string,
  deps?: GitHubFetchDeps
): Promise<GitHubRepoSnapshot> {
  const parsed = parseGitHubRepoInput(repoInput);
  if (!parsed) {
    throw new GitHubServiceError(
      "Định dạng kho mã nguồn GitHub không hợp lệ. Vui lòng nhập theo dạng owner/repo hoặc liên kết github.com.",
      400,
      "INVALID_REPO"
    );
  }

  const fetchImpl = deps?.fetchImpl ?? fetch;
  const timeoutMs =
    typeof deps?.timeoutMs === "number" &&
    Number.isFinite(deps.timeoutMs) &&
    deps.timeoutMs > 0
      ? Math.round(deps.timeoutMs)
      : DEFAULT_TIMEOUT_MS;

  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": GITHUB_API_VERSION,
    "User-Agent": GITHUB_USER_AGENT,
  };

  const token = (
    deps?.token !== undefined ? deps.token : process.env.GITHUB_TOKEN
  )?.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const repoBaseUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(
    parsed.owner
  )}/${encodeURIComponent(parsed.repo)}`;

  let repoRes: Response;
  let pullsRes: Response;
  let issuesRes: Response;
  let commitsRes: Response;

  try {
    [repoRes, pullsRes, issuesRes, commitsRes] = await Promise.all([
      fetchImpl(repoBaseUrl, {
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      }),
      fetchImpl(
        `${repoBaseUrl}/pulls?state=open&per_page=10&sort=updated&direction=desc`,
        {
          headers,
          signal: AbortSignal.timeout(timeoutMs),
        }
      ),
      fetchImpl(
        `${repoBaseUrl}/issues?state=open&per_page=20&sort=updated&direction=desc`,
        {
          headers,
          signal: AbortSignal.timeout(timeoutMs),
        }
      ),
      fetchImpl(`${repoBaseUrl}/commits?per_page=10`, {
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      }),
    ]);
  } catch (err) {
    if (err instanceof GitHubServiceError) {
      throw err;
    }
    if (isTimeoutOrAbortError(err)) {
      throw new GitHubServiceError(
        "Kết nối tới GitHub quá thời gian phản hồi. Vui lòng thử lại sau.",
        504,
        "UPSTREAM_TIMEOUT"
      );
    }
    throw new GitHubServiceError(
      "Không thể tải dữ liệu từ GitHub lúc này. Vui lòng thử lại sau.",
      502,
      "UPSTREAM_ERROR"
    );
  }

  const responses = [repoRes, pullsRes, issuesRes, commitsRes];
  if (responses.some(isRateLimitedResponse)) {
    cancelResponseBodies(responses);
    throw new GitHubServiceError(
      "GitHub đang tạm giới hạn lượt truy vấn. Vui lòng đợi một lát rồi thử lại.",
      429,
      "RATE_LIMITED"
    );
  }

  if (!repoRes.ok) {
    cancelResponseBodies(responses);
    throw mapNonOkResponseError(repoRes);
  }
  if (!pullsRes.ok) {
    cancelResponseBodies(responses);
    throw mapNonOkResponseError(pullsRes);
  }
  if (!issuesRes.ok) {
    cancelResponseBodies(responses);
    throw mapNonOkResponseError(issuesRes);
  }

  const commitsEmpty = commitsRes.status === 409;
  if (!commitsEmpty && !commitsRes.ok) {
    cancelResponseBodies(responses);
    throw mapNonOkResponseError(commitsRes);
  }
  if (commitsEmpty) {
    cancelResponseBodies([commitsRes]);
  }

  let repoRaw: unknown;
  let pullsRaw: unknown;
  let issuesRaw: unknown;
  let commitsRaw: unknown;
  try {
    [repoRaw, pullsRaw, issuesRaw, commitsRaw] = await Promise.all([
      readJsonSafely(repoRes),
      readJsonSafely(pullsRes),
      readJsonSafely(issuesRes),
      commitsEmpty ? Promise.resolve([]) : readJsonSafely(commitsRes),
    ]);
  } catch (err) {
    if (err instanceof GitHubServiceError) {
      throw err;
    }
    if (isTimeoutOrAbortError(err)) {
      throw new GitHubServiceError(
        "Kết nối tới GitHub quá thời gian phản hồi. Vui lòng thử lại sau.",
        504,
        "UPSTREAM_TIMEOUT"
      );
    }
    throw err;
  }

  const repo = normalizeRepoMeta(repoRaw, parsed.fullName);
  const pulls = normalizePulls(pullsRaw, repo.fullName);
  const issues = normalizeIssues(issuesRaw, repo.fullName);
  const commits = normalizeCommits(commitsRaw, repo.fullName);
  const fetchedAt =
    typeof deps?.nowMs === "number" && Number.isFinite(deps.nowMs)
      ? Math.round(deps.nowMs)
      : Date.now();

  return {
    repo,
    pulls,
    issues,
    commits,
    fetchedAt,
  };
}

/**
 * Handles GET /api/projects/github with allowlist auth, strict repo validation, and friendly Vietnamese errors.
 */
export async function handleGitHubProjectRequest(
  req: Request,
  deps?: GitHubRouteDeps
): Promise<Response> {
  const verifyRequest = deps?.verifyRequest ?? verifyAllowedRequest;
  try {
    await verifyRequest(req);
  } catch (err) {
    if (err instanceof AuthError) {
      return jsonResponse({ error: err.message, code: "AUTH_ERROR" }, err.status);
    }
    return jsonResponse(
      {
        error: "Không thể xác minh tài khoản truy cập lúc này.",
        code: "INTERNAL_ERROR",
      },
      500
    );
  }

  let repoParam = "";
  try {
    repoParam = new URL(req.url).searchParams.get("repo") ?? "";
  } catch {
    repoParam = "";
  }

  try {
    const snapshot = await fetchGitHubRepoSnapshot(repoParam, deps);
    return jsonResponse(snapshot, 200, "private, max-age=30");
  } catch (err) {
    if (err instanceof GitHubServiceError) {
      return jsonResponse({ error: err.message, code: err.code }, err.status);
    }
    if (isTimeoutOrAbortError(err)) {
      return jsonResponse(
        {
          error:
            "Kết nối tới GitHub quá thời gian phản hồi. Vui lòng thử lại sau.",
          code: "UPSTREAM_TIMEOUT",
        },
        504
      );
    }
    return jsonResponse(
      {
        error: "Không thể tải dữ liệu từ GitHub lúc này. Vui lòng thử lại sau.",
        code: "UPSTREAM_ERROR",
      },
      502
    );
  }
}
