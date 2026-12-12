import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthError } from "@/lib/firebase/admin";
import {
  GitHubServiceError,
  fetchGitHubRepoSnapshot,
  handleGitHubProjectRequest,
} from "./github-server";
import {
  GET as routeGet,
  maxDuration as routeMaxDuration,
  runtime as routeRuntime,
} from "@/app/api/projects/github/route";

const BANNED_JARGON_REGEX =
  /\b(firestore|firebase|api|sdk|vercel|render|json|zod)\b/i;

function makeJsonResponse(
  body: unknown,
  status = 200,
  headers?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
  });
}

function makeDefaultUpstreamFetch(overrides?: {
  repo?: () => Promise<Response> | Response;
  pulls?: () => Promise<Response> | Response;
  issues?: () => Promise<Response> | Response;
  commits?: () => Promise<Response> | Response;
}) {
  return vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    void _init;
    const url = String(input);
    if (url.includes("/pulls?")) {
      if (overrides?.pulls) return overrides.pulls();
      return makeJsonResponse([
        {
          number: 42,
          title: "  Hoàn thiện bộ lọc Kanban  ",
          html_url: "https://github.com/vercel/next.js/pull/42",
          user: { login: "alice" },
          draft: false,
          created_at: "2026-12-10T01:00:00Z",
          updated_at: "2026-12-11T02:00:00Z",
          labels: [
            { name: "ui" },
            { name: "priority" },
            { name: "l3" },
            { name: "l4" },
            { name: "l5" },
            { name: "l6-dropped" },
          ],
        },
        {
          number: 41,
          title: "Draft PR with missing user",
          html_url: "https://github.com/vercel/next.js/pull/41",
          user: null,
          draft: true,
          created_at: "2026-12-09T01:00:00Z",
          updated_at: "2026-12-09T03:00:00Z",
          labels: [],
        },
      ]);
    }
    if (url.includes("/issues?")) {
      if (overrides?.issues) return overrides.issues();
      return makeJsonResponse([
        {
          number: 42,
          title: "PR item leaked into /issues",
          html_url: "https://github.com/vercel/next.js/pull/42",
          user: { login: "alice" },
          comments: 1,
          created_at: "2026-12-10T01:00:00Z",
          updated_at: "2026-12-11T02:00:00Z",
          labels: [{ name: "pr" }],
          pull_request: { url: "https://api.github.com/repos/vercel/next.js/pulls/42" },
        },
        ...Array.from({ length: 12 }, (_, idx) => ({
          number: 100 + idx,
          title: `Issue #${100 + idx}`,
          html_url: `https://github.com/vercel/next.js/issues/${100 + idx}`,
          user: idx === 0 ? null : { login: `dev-${idx}` },
          comments: idx,
          created_at: "2026-12-08T00:00:00Z",
          updated_at: "2026-12-11T00:00:00Z",
          labels: [{ name: "bug" }],
        })),
      ]);
    }
    if (url.includes("/commits?")) {
      if (overrides?.commits) return overrides.commits();
      const longFirstLine = `${"feat(projects): ".repeat(12)}overflow`;
      return makeJsonResponse([
        {
          sha: "0123456789abcdef0123456789abcdef01234567",
          html_url:
            "https://github.com/vercel/next.js/commit/0123456789abcdef0123456789abcdef01234567",
          commit: {
            message: `${longFirstLine}\n\nDetailed commit body should be ignored.`,
            author: {
              name: "Nam Khanh",
              date: "2026-12-12T07:00:00Z",
            },
          },
          author: { login: "trannamkhanh" },
        },
        {
          sha: "fedcba9876543210fedcba9876543210fedcba98",
          html_url:
            "https://github.com/vercel/next.js/commit/fedcba9876543210fedcba9876543210fedcba98",
          commit: {
            message: "fix: handle null author",
            author: null,
            committer: {
              name: "GitHub Web",
              date: "2026-12-11T05:00:00Z",
            },
          },
          author: null,
        },
      ]);
    }
    if (overrides?.repo) return overrides.repo();
    return makeJsonResponse({
      full_name: "vercel/next.js",
      description: "The React Framework",
      html_url: "https://github.com/vercel/next.js",
      default_branch: "canary",
      language: "TypeScript",
      stargazers_count: 128_000,
      open_issues_count: 2450,
      private: false,
      pushed_at: "2026-12-12T07:00:00Z",
    });
  });
}

describe("GitHub route exports", () => {
  it("exports nodejs runtime, maxDuration=20, and GET handler", () => {
    expect(routeRuntime).toBe("nodejs");
    expect(routeMaxDuration).toBe(20);
    expect(typeof routeGet).toBe("function");
  });
});

describe("fetchGitHubRepoSnapshot", () => {
  const origToken = process.env.GITHUB_TOKEN;

  afterEach(() => {
    if (origToken === undefined) {
      delete process.env.GITHUB_TOKEN;
    } else {
      process.env.GITHUB_TOKEN = origToken;
    }
  });

  it("rejects invalid repo inputs with 400 INVALID_REPO without calling fetch", async () => {
    const fetchImpl = vi.fn();

    for (const invalid of [
      "",
      "https://evil.com/owner/repo",
      "owner/../repo",
      "owner/repo?tab=1",
    ]) {
      let caught: unknown;
      try {
        await fetchGitHubRepoSnapshot(invalid, { fetchImpl });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(GitHubServiceError);
      const ghErr = caught as GitHubServiceError;
      expect(ghErr.status).toBe(400);
      expect(ghErr.code).toBe("INVALID_REPO");
      expect(ghErr.message).not.toMatch(BANNED_JARGON_REGEX);
    }

    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("fetches hardcoded api.github.com URLs, strips PRs from issues, sanitizes commits/labels, and uses optional token", async () => {
    process.env.GITHUB_TOKEN = "ghp_env_token_secret";
    const fetchImpl = makeDefaultUpstreamFetch();

    const snapshot = await fetchGitHubRepoSnapshot(
      "https://github.com/vercel/next.js/pulls",
      {
        fetchImpl,
        nowMs: 1_797_000_000_000,
      }
    );

    expect(fetchImpl).toHaveBeenCalledTimes(4);
    const requestedUrls = fetchImpl.mock.calls.map((call) => String(call[0]));
    expect(requestedUrls).toEqual([
      "https://api.github.com/repos/vercel/next.js",
      "https://api.github.com/repos/vercel/next.js/pulls?state=open&per_page=10&sort=updated&direction=desc",
      "https://api.github.com/repos/vercel/next.js/issues?state=open&per_page=20&sort=updated&direction=desc",
      "https://api.github.com/repos/vercel/next.js/commits?per_page=10",
    ]);

    const firstInit = fetchImpl.mock.calls[0]?.[1] as RequestInit;
    const headers = firstInit.headers as Record<string, string>;
    expect(headers.Accept).toBe("application/vnd.github+json");
    expect(headers["X-GitHub-Api-Version"]).toBe("2022-11-28");
    expect(headers["User-Agent"]).toBe("nook-workspace-app");
    expect(headers.Authorization).toBe("Bearer ghp_env_token_secret");
    expect(firstInit.signal).toBeInstanceOf(AbortSignal);

    expect(snapshot.repo).toEqual({
      fullName: "vercel/next.js",
      description: "The React Framework",
      htmlUrl: "https://github.com/vercel/next.js",
      defaultBranch: "canary",
      language: "TypeScript",
      stars: 128_000,
      openIssuesCount: 2450,
      isPrivate: false,
      pushedAt: "2026-12-12T07:00:00Z",
    });

    expect(snapshot.pulls).toHaveLength(2);
    expect(snapshot.pulls[0]).toEqual({
      number: 42,
      title: "Hoàn thiện bộ lọc Kanban",
      htmlUrl: "https://github.com/vercel/next.js/pull/42",
      author: "alice",
      draft: false,
      createdAt: "2026-12-10T01:00:00Z",
      updatedAt: "2026-12-11T02:00:00Z",
      labels: ["ui", "priority", "l3", "l4", "l5"],
    });
    expect(snapshot.pulls[1].author).toBe("unknown");

    // PR #42 from /issues must be excluded and real issues capped at 10
    expect(snapshot.issues).toHaveLength(10);
    expect(snapshot.issues.some((i) => i.number === 42)).toBe(false);
    expect(snapshot.issues[0].number).toBe(100);
    expect(snapshot.issues[0].author).toBe("unknown");
    expect(snapshot.issues[9].number).toBe(109);

    expect(snapshot.commits).toHaveLength(2);
    expect(snapshot.commits[0].shortSha).toBe("0123456");
    expect(snapshot.commits[0].messageHeadline.length).toBeLessThanOrEqual(160);
    expect(snapshot.commits[0].messageHeadline).not.toContain("\n");
    expect(snapshot.commits[0].authorName).toBe("Nam Khanh");
    expect(snapshot.commits[1].authorName).toBe("GitHub Web");
    expect(snapshot.fetchedAt).toBe(1_797_000_000_000);
  });

  it("omits Authorization header when token is null or missing", async () => {
    process.env.GITHUB_TOKEN = "ghp_should_not_be_used";
    const fetchImpl = makeDefaultUpstreamFetch();

    await fetchGitHubRepoSnapshot("vercel/next.js", {
      fetchImpl,
      token: null,
    });

    const headers = (fetchImpl.mock.calls[0]?.[1] as RequestInit)
      .headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
  });

  it("handles 409 empty repository commits cleanly with commits: []", async () => {
    const fetchImpl = makeDefaultUpstreamFetch({
      commits: () => makeJsonResponse({ message: "Git Repository is empty." }, 409),
    });

    const snapshot = await fetchGitHubRepoSnapshot("trannamkhanh/empty-repo", {
      fetchImpl,
    });
    expect(snapshot.commits).toEqual([]);
    expect(snapshot.repo.fullName).toBe("vercel/next.js");
  });

  it("maps 404, 403 rate-limit, 429, 401/403 forbidden, timeout, and secret-bearing upstream errors safely", async () => {
    const fetch404 = makeDefaultUpstreamFetch({
      repo: () => makeJsonResponse({ message: "Not Found" }, 404),
    });
    await expect(
      fetchGitHubRepoSnapshot("owner/private-repo", { fetchImpl: fetch404 })
    ).rejects.toMatchObject({
      status: 404,
      code: "REPO_NOT_FOUND",
    });

    let err404: unknown;
    try {
      await fetchGitHubRepoSnapshot("owner/private-repo", { fetchImpl: fetch404 });
    } catch (err) {
      err404 = err;
    }
    expect((err404 as Error).message).toMatch(/riêng tư|quyền/i);
    expect((err404 as Error).message).not.toMatch(BANNED_JARGON_REGEX);

    const fetch403Rate = makeDefaultUpstreamFetch({
      pulls: () =>
        makeJsonResponse(
          { message: "API rate limit exceeded" },
          403,
          { "x-ratelimit-remaining": "0" }
        ),
    });
    await expect(
      fetchGitHubRepoSnapshot("owner/repo", { fetchImpl: fetch403Rate })
    ).rejects.toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
    });

    const fetch429 = makeDefaultUpstreamFetch({
      issues: () => makeJsonResponse({ message: "Too Many Requests" }, 429),
    });
    await expect(
      fetchGitHubRepoSnapshot("owner/repo", { fetchImpl: fetch429 })
    ).rejects.toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
    });

    const fetch403Forbidden = makeDefaultUpstreamFetch({
      repo: () => makeJsonResponse({ message: "Forbidden" }, 403),
    });
    await expect(
      fetchGitHubRepoSnapshot("owner/repo", { fetchImpl: fetch403Forbidden })
    ).rejects.toMatchObject({
      status: 403,
      code: "REPO_FORBIDDEN",
    });

    const fetch401Forbidden = makeDefaultUpstreamFetch({
      repo: () => makeJsonResponse({ message: "Bad credentials" }, 401),
    });
    await expect(
      fetchGitHubRepoSnapshot("owner/repo", { fetchImpl: fetch401Forbidden })
    ).rejects.toMatchObject({
      status: 403,
      code: "REPO_FORBIDDEN",
    });

    const fetchInvalidJson = makeDefaultUpstreamFetch({
      repo: () => new Response("<html>bad gateway</html>", { status: 200 }),
    });
    await expect(
      fetchGitHubRepoSnapshot("owner/repo", { fetchImpl: fetchInvalidJson })
    ).rejects.toMatchObject({
      status: 502,
      code: "UPSTREAM_ERROR",
    });

    const fetchTimeout = vi.fn(async () => {
      const err = new Error("The operation was aborted due to timeout");
      err.name = "TimeoutError";
      throw err;
    });
    await expect(
      fetchGitHubRepoSnapshot("owner/repo", { fetchImpl: fetchTimeout })
    ).rejects.toMatchObject({
      status: 504,
      code: "UPSTREAM_TIMEOUT",
    });

    const fetchLeak = vi.fn(async () => {
      throw new Error("ECONNREFUSED Bearer ghp_SUPER_SECRET_TOKEN_999 stack trace");
    });
    let leakedErr: unknown;
    try {
      await fetchGitHubRepoSnapshot("owner/repo", {
        fetchImpl: fetchLeak,
        token: "ghp_SUPER_SECRET_TOKEN_999",
      });
    } catch (err) {
      leakedErr = err;
    }
    expect(leakedErr).toBeInstanceOf(GitHubServiceError);
    expect((leakedErr as GitHubServiceError).status).toBe(502);
    expect((leakedErr as GitHubServiceError).code).toBe("UPSTREAM_ERROR");
    expect((leakedErr as Error).message).not.toContain("ghp_SUPER_SECRET_TOKEN_999");
    expect((leakedErr as Error).message).not.toContain("ECONNREFUSED");
    expect((leakedErr as Error).message).not.toMatch(BANNED_JARGON_REGEX);
  });
});

describe("handleGitHubProjectRequest", () => {
  const allowUser = async () => ({
    uid: "user-1",
    email: "owner@gmail.com",
    isOwner: true,
  });

  it("maps AuthError 401 and 403 to AUTH_ERROR without calling upstream fetch", async () => {
    const fetchImpl = vi.fn();
    const req = new Request(
      "http://localhost/api/projects/github?repo=trannamkhanh/WebCaNhan"
    );

    const res401 = await handleGitHubProjectRequest(req, {
      verifyRequest: async () => {
        throw new AuthError("Missing Authorization header.", 401, "UNAUTHORIZED");
      },
      fetchImpl,
    });
    expect(res401.status).toBe(401);
    expect(await res401.json()).toEqual({
      error: "Missing Authorization header.",
      code: "AUTH_ERROR",
    });

    const res403 = await handleGitHubProjectRequest(req, {
      verifyRequest: async () => {
        throw new AuthError("Forbidden", 403, "FORBIDDEN");
      },
      fetchImpl,
    });
    expect(res403.status).toBe(403);
    expect(await res403.json()).toEqual({
      error: "Forbidden",
      code: "AUTH_ERROR",
    });

    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns 400 INVALID_REPO when repo query param is missing or unsafe", async () => {
    const fetchImpl = vi.fn();
    const req = new Request(
      "http://localhost/api/projects/github?repo=https://evil.com/a/b"
    );

    const res = await handleGitHubProjectRequest(req, {
      verifyRequest: allowUser,
      fetchImpl,
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; code: string };
    expect(body.code).toBe("INVALID_REPO");
    expect(body.error).not.toMatch(BANNED_JARGON_REGEX);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns 200 JSON with Cache-Control: private, max-age=30 on success", async () => {
    const fetchImpl = makeDefaultUpstreamFetch();
    const req = new Request(
      "http://localhost/api/projects/github?repo=vercel/next.js"
    );

    const res = await handleGitHubProjectRequest(req, {
      verifyRequest: allowUser,
      fetchImpl,
      nowMs: 1_797_000_123_000,
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=30");
    const json = (await res.json()) as {
      repo: { fullName: string };
      fetchedAt: number;
    };
    expect(json.repo.fullName).toBe("vercel/next.js");
    expect(json.fetchedAt).toBe(1_797_000_123_000);
  });

  it("maps 404, 429, AbortError/504, and unexpected 502 errors without leaking secrets", async () => {
    const makeReq = () =>
      new Request("http://localhost/api/projects/github?repo=vercel/next.js");

    const res404 = await handleGitHubProjectRequest(makeReq(), {
      verifyRequest: allowUser,
      fetchImpl: makeDefaultUpstreamFetch({
        repo: () => makeJsonResponse({ message: "Not Found" }, 404),
      }),
    });
    expect(res404.status).toBe(404);
    const body404 = (await res404.json()) as { error: string; code: string };
    expect(body404.code).toBe("REPO_NOT_FOUND");
    expect(body404.error).not.toMatch(BANNED_JARGON_REGEX);

    const res429 = await handleGitHubProjectRequest(makeReq(), {
      verifyRequest: allowUser,
      fetchImpl: makeDefaultUpstreamFetch({
        repo: () => makeJsonResponse({ message: "Rate limit" }, 429),
      }),
    });
    expect(res429.status).toBe(429);
    const body429 = (await res429.json()) as { error: string; code: string };
    expect(body429.code).toBe("RATE_LIMITED");
    expect(body429.error).not.toMatch(BANNED_JARGON_REGEX);

    const res504 = await handleGitHubProjectRequest(makeReq(), {
      verifyRequest: allowUser,
      fetchImpl: async () => {
        const err = new Error("aborted");
        err.name = "AbortError";
        throw err;
      },
    });
    expect(res504.status).toBe(504);
    const body504 = (await res504.json()) as { error: string; code: string };
    expect(body504.error).not.toMatch(BANNED_JARGON_REGEX);

    const res502 = await handleGitHubProjectRequest(makeReq(), {
      verifyRequest: allowUser,
      token: "ghp_SECRET_XYZ",
      fetchImpl: async () => {
        throw new Error("Raw upstream crash ghp_SECRET_XYZ");
      },
    });
    expect(res502.status).toBe(502);
    const body502 = (await res502.json()) as { error: string; code: string };
    expect(body502.code).toBe("UPSTREAM_ERROR");
    expect(body502.error).not.toContain("ghp_SECRET_XYZ");
    expect(body502.error).not.toMatch(BANNED_JARGON_REGEX);
  });

  it("preserves 504 UPSTREAM_TIMEOUT on slow body read, uses validated fallbackFullName for fallbackUrl, and cancels unread bodies on early error", async () => {
    // 1. Slow res.json() rejecting with TimeoutError preserves 504 UPSTREAM_TIMEOUT
    const slowBodyFetch = makeDefaultUpstreamFetch({
      repo: () =>
        ({
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => {
            const err = new Error("body read timed out");
            err.name = "TimeoutError";
            throw err;
          },
        }) as unknown as Response,
    });
    await expect(
      fetchGitHubRepoSnapshot("owner/repo", { fetchImpl: slowBodyFetch })
    ).rejects.toMatchObject({
      status: 504,
      code: "UPSTREAM_TIMEOUT",
    });

    const timeoutRes = await handleGitHubProjectRequest(
      new Request("http://localhost/api/projects/github?repo=owner/repo"),
      { verifyRequest: allowUser, fetchImpl: slowBodyFetch }
    );
    expect(timeoutRes.status).toBe(504);
    expect(await timeoutRes.json()).toMatchObject({ code: "UPSTREAM_TIMEOUT" });

    // 2. normalizeRepoMeta uses validated fallbackFullName when raw.html_url is unsafe
    const unsafeHtmlUrlFetch = makeDefaultUpstreamFetch({
      repo: () =>
        makeJsonResponse({
          full_name: "evil/../../escape",
          html_url: "https://evil.com/phish",
        }),
    });
    const snap = await fetchGitHubRepoSnapshot("trannamkhanh/WebCaNhan", {
      fetchImpl: unsafeHtmlUrlFetch,
    });
    expect(snap.repo.htmlUrl).toBe("https://github.com/trannamkhanh/WebCaNhan");

    // 3. Early upstream error cancels unread response bodies
    const cancelSpies = [vi.fn(async () => {}), vi.fn(async () => {}), vi.fn(async () => {}), vi.fn(async () => {})];
    let idx = 0;
    const cancelFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const cancel = cancelSpies[idx++]!;
      const status = url.endsWith("/repos/owner/repo") ? 404 : 200;
      return {
        ok: status >= 200 && status < 300,
        status,
        headers: new Headers(),
        body: { cancel },
        json: async () => ({}),
      } as unknown as Response;
    });
    await expect(
      fetchGitHubRepoSnapshot("owner/repo", { fetchImpl: cancelFetch })
    ).rejects.toMatchObject({ status: 404, code: "REPO_NOT_FOUND" });
    for (const spy of cancelSpies) {
      expect(spy).toHaveBeenCalledTimes(1);
    }
  });
});
