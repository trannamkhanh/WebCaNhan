import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GitHubRepoSnapshot } from "@/lib/projects/github-types";
import type { ProjectDoc } from "@/types/domain";
import { ProjectGitHubPanel } from "./project-github-panel";

const authMockState = vi.hoisted(() => ({
  getIdToken: vi.fn<() => Promise<string>>(),
  isDemoMode: false,
}));

vi.mock("@/components/auth/auth-provider", () => ({
  useOptionalAuth: () => ({
    status: "ready",
    user: {
      uid: "user-1",
      email: "user@example.com",
      displayName: "Sinh viên HK2",
      photoURL: null,
    },
    profile: null,
    isOwner: true,
    errorMessage: null,
    getIdToken: authMockState.getIdToken,
    signInWithGoogle: vi.fn(),
    signOutUser: vi.fn(),
    enterDemoPreview: vi.fn(),
    isDemoMode: authMockState.isDemoMode,
  }),
}));

const BANNED_UI_JARGON_REGEX =
  /\b(firestore|firebase|api|sdk|vercel|render|json|zod)\b/i;

function makeProject(overrides: Partial<ProjectDoc> = {}): ProjectDoc {
  return {
    id: "proj-hk2",
    name: "Đồ án HK2",
    description: "Theo dõi tiến độ mã nguồn.",
    courseCode: "HK2 · CNTT",
    githubRepo: null,
    targetDate: null,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

function makeSnapshot(fullName = "octocat/hello-world"): GitHubRepoSnapshot {
  const repoUrl = `https://github.com/${fullName}`;
  return {
    repo: {
      fullName,
      description: "Kho mã nguồn thực nghiệm đồ án",
      htmlUrl: repoUrl,
      defaultBranch: "main",
      language: "TypeScript",
      stars: 42,
      openIssuesCount: 3,
      isPrivate: true,
      pushedAt: "2026-12-12T08:30:00Z",
    },
    pulls: [
      {
        number: 12,
        title: "Cập nhật luồng đồng bộ lịch",
        htmlUrl: `${repoUrl}/pull/12`,
        author: "octocat",
        draft: true,
        createdAt: "2026-12-10T09:00:00Z",
        updatedAt: "2026-12-12T07:00:00Z",
        labels: ["lịch", "đồ án", "ưu tiên", "ui", "v2", "extra-ignored"],
      },
    ],
    issues: [
      {
        number: 5,
        title: "Kiểm tra hiển thị trên màn hình nhỏ",
        htmlUrl: `${repoUrl}/issues/5`,
        author: "reviewer",
        comments: 4,
        createdAt: "2026-12-09T10:00:00Z",
        updatedAt: "2026-12-11T15:30:00Z",
        labels: ["di động"],
      },
    ],
    commits: [
      {
        sha: "abcdef1234567890abcdef1234567890abcdef12",
        shortSha: "abcdef1",
        messageHeadline: "feat(projects): hoàn thiện bảng tiến độ",
        htmlUrl: `${repoUrl}/commit/abcdef1234567890abcdef1234567890abcdef12`,
        authorName: "Tran Nam Khanh",
        committedAt: "2026-12-12T08:30:00Z",
      },
    ],
    fetchedAt: 1_700_000_000_000,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("ProjectGitHubPanel", () => {
  beforeEach(() => {
    authMockState.getIdToken.mockReset();
    authMockState.getIdToken.mockResolvedValue("firebase-token-1");
    authMockState.isDemoMode = false;
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders empty state when githubRepo is null, disables refresh, hides unlink, and contains zero jargon", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const { container } = render(
      <ProjectGitHubPanel
        project={makeProject({ githubRepo: null })}
        onSaveRepo={vi.fn()}
      />
    );

    const input = screen.getByPlaceholderText(
      "Dán link GitHub hoặc nhập ten-tai-khoan/ten-kho..."
    ) as HTMLInputElement;
    expect(input.value).toBe("");
    expect(input.className).toContain("text-base");
    expect(input.className).toContain("sm:text-sm");

    const refreshBtn = screen.getByRole("button", {
      name: /Làm mới/i,
    }) as HTMLButtonElement;
    expect(refreshBtn.disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /Gỡ liên kết/i })).toBeNull();

    expect(container.textContent).toContain("trannamkhanh/WebCaNhan");
    expect(container.textContent).not.toMatch(BANNED_UI_JARGON_REGEX);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("renders Demo Mode snapshot directly without network calls and shows demo notice", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const { container } = render(
      <ProjectGitHubPanel
        project={makeProject({ githubRepo: "trannamkhanh/WebCaNhan" })}
        onSaveRepo={vi.fn()}
        isDemoMode
      />
    );

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(authMockState.getIdToken).not.toHaveBeenCalled();

    expect(
      screen.getByText("Đang xem dữ liệu mẫu cho kho mã nguồn trên GitHub.")
    ).toBeTruthy();

    // 4 crisp sections
    expect(
      screen.getByRole("link", { name: /trannamkhanh\/WebCaNhan/i })
    ).toBeTruthy();
    expect(screen.getByText("Công khai")).toBeTruthy();
    expect(screen.getByText("TypeScript")).toBeTruthy();
    expect(screen.getByText("Pull Request đang mở")).toBeTruthy();
    expect(screen.getByText("#18")).toBeTruthy();
    expect(screen.getByText("#17")).toBeTruthy();
    expect(screen.getByText("Nháp")).toBeTruthy();
    expect(screen.getByText("Issue đang mở")).toBeTruthy();
    expect(screen.getByText("#21")).toBeTruthy();
    expect(screen.getByText("Commit gần nhất")).toBeTruthy();
    expect(screen.getByText("a1b2c3d")).toBeTruthy();

    expect(container.textContent).not.toMatch(BANNED_UI_JARGON_REGEX);
  });

  it("validates repo format before saving/fetching, normalizes URL, and unlinks cleanly", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(makeSnapshot("octocat/hello-world")), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchSpy);
    const onSaveRepo = vi.fn(async () => {});

    render(
      <ProjectGitHubPanel
        project={makeProject({ githubRepo: null })}
        onSaveRepo={onSaveRepo}
      />
    );

    const input = screen.getByPlaceholderText(
      "Dán link GitHub hoặc nhập ten-tai-khoan/ten-kho..."
    );
    const saveBtn = screen.getByRole("button", { name: /Lưu & Tải/i });

    // Reject invalid host & malformed slug
    fireEvent.change(input, { target: { value: "https://evil.com/a/b" } });
    await act(async () => {
      fireEvent.click(saveBtn);
    });
    expect(screen.getByRole("alert").textContent).not.toMatch(
      BANNED_UI_JARGON_REGEX
    );
    expect(onSaveRepo).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    // Accept GitHub URL and normalize to owner/repo
    fireEvent.change(input, {
      target: { value: "https://github.com/octocat/hello-world.git" },
    });
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    expect(onSaveRepo).toHaveBeenCalledWith("octocat/hello-world");
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/projects/github?repo=octocat%2Fhello-world",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer firebase-token-1",
        }),
      })
    );
    expect(screen.getByText("Riêng tư")).toBeTruthy();
    expect(screen.getByText("#12")).toBeTruthy();
    expect(screen.getByText("#5")).toBeTruthy();
    expect(screen.getByText("abcdef1")).toBeTruthy();
    expect(screen.queryByText("extra-ignored")).toBeNull();
  });

  it("handles unlink action and renders empty-section messages when lists are empty", async () => {
    const emptySnapshot: GitHubRepoSnapshot = {
      ...makeSnapshot("owner/empty-repo"),
      pulls: [],
      issues: [],
      commits: [],
    };
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(emptySnapshot), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchSpy);
    const onSaveRepo = vi.fn(async () => {});

    await act(async () => {
      render(
        <ProjectGitHubPanel
          project={makeProject({ githubRepo: "owner/empty-repo" })}
          onSaveRepo={onSaveRepo}
        />
      );
    });

    expect(
      screen.getByText("Hiện không có Pull Request nào đang mở.")
    ).toBeTruthy();
    expect(screen.getByText("Hiện không có Issue nào đang mở.")).toBeTruthy();
    expect(screen.getByText("Kho mã nguồn chưa có commit nào.")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Gỡ liên kết/i }));
    });
    expect(onSaveRepo).toHaveBeenCalledWith(null);
  });

  it("maps HTTP errors (401/404/429) without leaking Firebase/API jargon", async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: "Invalid or expired Firebase ID token.",
            code: "AUTH_ERROR",
          }),
          { status: 401 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: "Không tìm thấy kho mã nguồn trên GitHub.",
            code: "REPO_NOT_FOUND",
          }),
          { status: 404 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: "GitHub đang tạm giới hạn lượt truy vấn.",
            code: "RATE_LIMITED",
          }),
          { status: 429 }
        )
      );
    vi.stubGlobal("fetch", fetchSpy);

    await act(async () => {
      render(
        <ProjectGitHubPanel
          project={makeProject({ githubRepo: "owner/private-repo" })}
          onSaveRepo={vi.fn()}
        />
      );
    });

    const alert1 = screen.getByRole("alert");
    expect(alert1.textContent).not.toMatch(BANNED_UI_JARGON_REGEX);
    expect(alert1.textContent).toMatch(/đăng nhập/i);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Làm mới/i }));
    });
    const alert2 = screen.getByRole("alert");
    expect(alert2.textContent).not.toMatch(BANNED_UI_JARGON_REGEX);
    expect(alert2.textContent).toMatch(/không tìm thấy/i);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Làm mới/i }));
    });
    const alert3 = screen.getByRole("alert");
    expect(alert3.textContent).not.toMatch(BANNED_UI_JARGON_REGEX);
    expect(alert3.textContent).toMatch(/giới hạn/i);
  });

  it("aborts stale requests on rapid refresh / project switch and never lets an aborted earlier request clear active isLoading", async () => {
    const req1 = deferred<Response>();
    const req2 = deferred<Response>();
    const capturedSignals: AbortSignal[] = [];

    const fetchSpy = vi
      .fn()
      .mockImplementation((_url: string, init?: RequestInit) => {
        if (init?.signal) {
          capturedSignals.push(init.signal);
        }
        return capturedSignals.length === 1 ? req1.promise : req2.promise;
      });
    vi.stubGlobal("fetch", fetchSpy);

    const projA = makeProject({
      id: "proj-a",
      githubRepo: "owner/repo-a",
    });
    const projB = makeProject({
      id: "proj-b",
      githubRepo: "owner/repo-b",
    });

    const { rerender } = render(
      <ProjectGitHubPanel project={projA} onSaveRepo={vi.fn()} />
    );

    // Wait for getIdToken -> fetch #1 to start
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(capturedSignals[0].aborted).toBe(false);

    // Switch project while request #1 is still pending
    rerender(<ProjectGitHubPanel project={projB} onSaveRepo={vi.fn()} />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(capturedSignals[0].aborted).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(capturedSignals[1].aborted).toBe(false);

    const refreshBtn = screen.getByRole("button", {
      name: /Làm mới/i,
    }) as HTMLButtonElement;
    expect(refreshBtn.disabled).toBe(true);

    // Now resolve stale request #1 late! It must NOT overwrite UI or clear isLoading
    await act(async () => {
      req1.resolve(
        new Response(JSON.stringify(makeSnapshot("owner/repo-a")), {
          status: 200,
        })
      );
      await Promise.resolve();
    });

    expect(screen.queryByText("owner/repo-a")).toBeNull();
    expect(refreshBtn.disabled).toBe(true);

    // Now resolve active request #2
    await act(async () => {
      req2.resolve(
        new Response(JSON.stringify(makeSnapshot("owner/repo-b")), {
          status: 200,
        })
      );
      await Promise.resolve();
    });

    const summarySection = screen.getByRole("region", {
      name: /Tổng quan kho mã nguồn/i,
    });
    expect(within(summarySection).getByText("owner/repo-b")).toBeTruthy();
    expect(refreshBtn.disabled).toBe(false);
  });

  it("discards late res.json() after project switch without clearing active loading state", async () => {
    const json1 = deferred<GitHubRepoSnapshot>();
    const req2 = deferred<Response>();
    let callCount = 0;

    const fetchSpy = vi.fn().mockImplementation(() => {
      callCount += 1;
      if (callCount === 1) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => json1.promise,
        } as unknown as Response);
      }
      return req2.promise;
    });
    vi.stubGlobal("fetch", fetchSpy);

    const { rerender } = render(
      <ProjectGitHubPanel
        project={makeProject({ id: "proj-1", githubRepo: "owner/slow-json" })}
        onSaveRepo={vi.fn()}
      />
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Switch project right while res.json() #1 is still pending
    rerender(
      <ProjectGitHubPanel
        project={makeProject({ id: "proj-2", githubRepo: "owner/fresh-repo" })}
        onSaveRepo={vi.fn()}
      />
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    const refreshBtn = screen.getByRole("button", {
      name: /Làm mới/i,
    }) as HTMLButtonElement;
    expect(refreshBtn.disabled).toBe(true);

    // Late json1 resolves -> must be discarded and keep loading true for req2
    await act(async () => {
      json1.resolve(makeSnapshot("owner/slow-json"));
      await Promise.resolve();
    });
    expect(screen.queryByText("owner/slow-json")).toBeNull();
    expect(refreshBtn.disabled).toBe(true);

    // Resolve req2 -> renders owner/fresh-repo
    await act(async () => {
      req2.resolve(
        new Response(JSON.stringify(makeSnapshot("owner/fresh-repo")), {
          status: 200,
        })
      );
      await Promise.resolve();
    });
    expect(screen.getByText("owner/fresh-repo")).toBeTruthy();
    expect(refreshBtn.disabled).toBe(false);
  });

  it("aborts in-flight getIdToken when project switches before fetch and resets input cleanly", async () => {
    const slowToken = deferred<string>();
    authMockState.getIdToken.mockReturnValueOnce(slowToken.promise);

    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const projA = makeProject({
      id: "proj-a",
      githubRepo: "owner/repo-a",
    });
    const projB = makeProject({
      id: "proj-b",
      githubRepo: null,
    });

    const { rerender, unmount } = render(
      <ProjectGitHubPanel project={projA} onSaveRepo={vi.fn()} />
    );

    // Switch to projB while getIdToken for projA is still unresolved
    rerender(<ProjectGitHubPanel project={projB} onSaveRepo={vi.fn()} />);
    const input = screen.getByPlaceholderText(
      "Dán link GitHub hoặc nhập ten-tai-khoan/ten-kho..."
    ) as HTMLInputElement;
    expect(input.value).toBe("");

    await act(async () => {
      slowToken.resolve("late-token");
      await Promise.resolve();
    });
    expect(fetchSpy).not.toHaveBeenCalled();

    // Unmount with active fetch aborts controller cleanly
    const pendingFetch = deferred<Response>();
    const signals: AbortSignal[] = [];
    fetchSpy.mockImplementation((_url: string, init?: RequestInit) => {
      if (init?.signal) signals.push(init.signal);
      return pendingFetch.promise;
    });
    authMockState.getIdToken.mockResolvedValue("fresh-token");

    rerender(
      <ProjectGitHubPanel
        project={makeProject({ id: "proj-c", githubRepo: "owner/repo-c" })}
        onSaveRepo={vi.fn()}
      />
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(signals[0]?.aborted).toBe(false);

    unmount();
    expect(signals[0]?.aborted).toBe(true);
  });
});
