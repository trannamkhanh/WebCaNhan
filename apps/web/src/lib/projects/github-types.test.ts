import { describe, expect, it } from "vitest";
import {
  createDemoGitHubSnapshot,
  parseGitHubRepoInput,
} from "./github-types";

const BANNED_JARGON_REGEX =
  /\b(firestore|firebase|api|sdk|vercel|render|json|zod)\b/i;

describe("parseGitHubRepoInput", () => {
  it("accepts direct owner/repo and owner/repo.git formats with surrounding whitespace", () => {
    expect(parseGitHubRepoInput("trannamkhanh/WebCaNhan")).toEqual({
      owner: "trannamkhanh",
      repo: "WebCaNhan",
      fullName: "trannamkhanh/WebCaNhan",
    });

    expect(parseGitHubRepoInput("  tran-nam-khanh/my_app.v2.git  ")).toEqual({
      owner: "tran-nam-khanh",
      repo: "my_app.v2",
      fullName: "tran-nam-khanh/my_app.v2",
    });

    expect(parseGitHubRepoInput("a/b")).toEqual({
      owner: "a",
      repo: "b",
      fullName: "a/b",
    });

    const maxOwner = `a${"b".repeat(38)}`;
    const maxRepo = "r".repeat(100);
    expect(parseGitHubRepoInput(`${maxOwner}/${maxRepo}`)).toEqual({
      owner: maxOwner,
      repo: maxRepo,
      fullName: `${maxOwner}/${maxRepo}`,
    });
  });

  it("accepts http/https and schemeless github.com and www.github.com URLs including .git and subpaths", () => {
    expect(parseGitHubRepoInput("https://github.com/vercel/next.js")).toEqual({
      owner: "vercel",
      repo: "next.js",
      fullName: "vercel/next.js",
    });

    expect(parseGitHubRepoInput("http://github.com/vercel/next.js/")).toEqual({
      owner: "vercel",
      repo: "next.js",
      fullName: "vercel/next.js",
    });

    expect(
      parseGitHubRepoInput("https://www.github.com/vercel/next.js.git")
    ).toEqual({
      owner: "vercel",
      repo: "next.js",
      fullName: "vercel/next.js",
    });

    expect(
      parseGitHubRepoInput("https://www.github.com/vercel/next.js/pulls")
    ).toEqual({
      owner: "vercel",
      repo: "next.js",
      fullName: "vercel/next.js",
    });

    expect(
      parseGitHubRepoInput("https://github.com/vercel/next.js/issues")
    ).toEqual({
      owner: "vercel",
      repo: "next.js",
      fullName: "vercel/next.js",
    });

    expect(
      parseGitHubRepoInput(
        "https://github.com/vercel/next.js/tree/canary/packages/next"
      )
    ).toEqual({
      owner: "vercel",
      repo: "next.js",
      fullName: "vercel/next.js",
    });

    expect(parseGitHubRepoInput("github.com/trannamkhanh/WebCaNhan")).toEqual({
      owner: "trannamkhanh",
      repo: "WebCaNhan",
      fullName: "trannamkhanh/WebCaNhan",
    });

    expect(
      parseGitHubRepoInput("www.github.com/trannamkhanh/WebCaNhan/issues")
    ).toEqual({
      owner: "trannamkhanh",
      repo: "WebCaNhan",
      fullName: "trannamkhanh/WebCaNhan",
    });

    expect(
      parseGitHubRepoInput("HTTPS://GitHub.com/TranNamKhanh/WebCaNhan")
    ).toEqual({
      owner: "TranNamKhanh",
      repo: "WebCaNhan",
      fullName: "TranNamKhanh/WebCaNhan",
    });
  });

  it("rejects empty strings, queries, hashes, backslashes, internal whitespace, and traversal inputs", () => {
    const unsafeInputs = [
      "",
      "   ",
      "owner",
      "owner/",
      "/owner/repo",
      "//github.com/owner/repo",
      "owner/repo/pulls",
      "owner//repo",
      "https://github.com//owner/repo",
      "https://github.com/owner/repo?tab=repositories",
      "https://github.com/owner/repo?",
      "https://github.com/owner/repo#readme",
      "https://github.com/owner/repo#",
      "owner/repo?foo=bar",
      "owner/repo#hash",
      "owner\\repo",
      "https://github.com/owner\\repo",
      "owner /repo",
      "owner/repo name",
      "owner/repo\tname",
      "owner/\nrepo",
      "owner/..",
      "../repo",
      "owner/.",
      "owner/.git",
      "owner/..git",
      "owner/...git",
      "https://github.com/owner/../other",
      "https://github.com/owner/repo/tree/../secret",
      "https://github.com/owner/%2e%2e/repo",
      "https://github.com/owner/repo/%2e%2e",
    ];

    for (const input of unsafeInputs) {
      expect(parseGitHubRepoInput(input), input).toBeNull();
    }
  });

  it("rejects non-GitHub hosts, spoofing, userinfo, explicit ports, and unsafe URL schemes", () => {
    const spoofedInputs = [
      "https://evil.com/owner/repo",
      "https://github.com.evil.com/owner/repo",
      "https://evil-github.com/owner/repo",
      "https://api.github.com/repos/owner/repo",
      "https://raw.githubusercontent.com/owner/repo",
      "https://user:pass@github.com/owner/repo",
      "https://evil.com@github.com/owner/repo",
      "https://github.com:8443/owner/repo",
      "https://github.com:443/owner/repo",
      "evil.com/owner/repo",
      "evil.com/repo",
      "javascript:alert(1)",
      "javascript:owner/repo",
      "data:text/plain,owner/repo",
      "ftp://github.com/owner/repo",
      "ssh://git@github.com/owner/repo",
      "git@github.com:owner/repo.git",
    ];

    for (const input of spoofedInputs) {
      expect(parseGitHubRepoInput(input), input).toBeNull();
    }
  });

  it("rejects invalid owner and repo characters or lengths", () => {
    const invalidNames = [
      "-owner/repo",
      "owner-/repo",
      "ow--ner/repo",
      "ow.ner/repo",
      "ow_ner/repo",
      `${"a".repeat(40)}/repo`,
      `owner/${"r".repeat(101)}`,
      "owner/repo$bad",
      "owner/repo%20name",
    ];

    for (const input of invalidNames) {
      expect(parseGitHubRepoInput(input), input).toBeNull();
    }
  });
});

describe("createDemoGitHubSnapshot", () => {
  it("returns a deterministic snapshot defaulting to trannamkhanh/WebCaNhan when input is empty or invalid", () => {
    const snapA = createDemoGitHubSnapshot();
    const snapB = createDemoGitHubSnapshot(null);
    const snapC = createDemoGitHubSnapshot("https://evil.com/foo/bar");

    expect(snapA).toEqual(snapB);
    expect(snapA).toEqual(snapC);
    expect(snapA.repo.fullName).toBe("trannamkhanh/WebCaNhan");
    expect(snapA.repo.htmlUrl).toBe("https://github.com/trannamkhanh/WebCaNhan");
    expect(snapA.pulls).toHaveLength(2);
    expect(snapA.issues).toHaveLength(2);
    expect(snapA.commits).toHaveLength(3);
    expect(Number.isFinite(snapA.fetchedAt)).toBe(true);
  });

  it("adapts demo URLs to valid repo input and stays free of backend jargon", () => {
    const snap = createDemoGitHubSnapshot("https://github.com/hcmut-team/capstone-hk2.git");
    expect(snap.repo.fullName).toBe("hcmut-team/capstone-hk2");
    expect(snap.repo.htmlUrl).toBe("https://github.com/hcmut-team/capstone-hk2");

    for (const pr of snap.pulls) {
      expect(pr.htmlUrl).toMatch(/^https:\/\/github\.com\/hcmut-team\/capstone-hk2\/pull\/\d+$/);
      expect(pr.labels.length).toBeLessThanOrEqual(5);
    }
    for (const issue of snap.issues) {
      expect(issue.htmlUrl).toMatch(/^https:\/\/github\.com\/hcmut-team\/capstone-hk2\/issues\/\d+$/);
      expect(issue.labels.length).toBeLessThanOrEqual(5);
    }
    for (const commit of snap.commits) {
      expect(commit.shortSha).toBe(commit.sha.slice(0, 7));
      expect(commit.shortSha).toHaveLength(7);
      expect(commit.htmlUrl).toMatch(
        /^https:\/\/github\.com\/hcmut-team\/capstone-hk2\/commit\/[0-9a-f]+$/
      );
    }

    const visibleTexts = [
      snap.repo.description ?? "",
      ...snap.pulls.flatMap((p) => [p.title, ...p.labels]),
      ...snap.issues.flatMap((i) => [i.title, ...i.labels]),
      ...snap.commits.map((c) => c.messageHeadline),
    ];
    for (const text of visibleTexts) {
      expect(BANNED_JARGON_REGEX.test(text)).toBe(false);
    }
  });
});
