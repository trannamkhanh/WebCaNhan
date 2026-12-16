import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STARTER_INTERVIEW_CARDS } from "@/data/interview-cards";
import { TOEIC_STARTER_VOCAB } from "@/data/toeic-vocab";
import type { WeatherForecast } from "@/lib/weather/open-meteo";
import { TodayDashboardView } from "./today-dashboard-view";

interface SnapshotDoc {
  id: string;
  data: () => Record<string, unknown>;
}

interface SnapshotCallbacks {
  next: (snap: { docs: SnapshotDoc[] }) => void;
  error: (err: Error) => void;
}

const authState = vi.hoisted(() => ({
  isDemoMode: true,
  uid: "demo-user",
  weatherCity: null as string | null,
  weatherLat: null as number | null,
  weatherLon: null as number | null,
  toeicTargetScore: 750,
  getIdToken: vi.fn<() => Promise<string>>(async () => "mock-token"),
}));

const firestoreMocks = vi.hoisted(() => ({
  firebaseConfigured: true,
  listeners: new Map<string, SnapshotCallbacks>(),
  unsubs: new Map<string, ReturnType<typeof vi.fn>>(),
  onSnapshotPaths: [] as string[],
  queryCalled: false,
  whereCalled: false,
  orderByCalled: false,
}));

const syncMocks = vi.hoisted(() => ({
  saveNoteWithCalendarBatch: vi.fn(),
  saveProjectDoc: vi.fn(),
}));

const weatherMocks = vi.hoisted(() => ({
  fetchWeatherForecast: vi.fn<
    (
      lat: number,
      lon: number,
      fetchImpl?: typeof fetch,
      signal?: AbortSignal
    ) => Promise<WeatherForecast>
  >(),
}));

vi.mock("@/components/auth/auth-provider", () => {
  const getAuthValue = () => ({
    status: "ready" as const,
    user: authState.uid
      ? {
          uid: authState.uid,
          email: authState.isDemoMode ? "demo@nook.local" : "user@nook.local",
          displayName: "Người dùng",
          photoURL: null,
        }
      : null,
    profile: {
      uid: authState.uid,
      email: authState.isDemoMode ? "demo@nook.local" : "user@nook.local",
      displayName: "Người dùng",
      photoURL: null,
      weatherCity: authState.weatherCity,
      weatherLat: authState.weatherLat,
      weatherLon: authState.weatherLon,
      toeicTargetScore: authState.toeicTargetScore,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
    },
    isOwner: false,
    errorMessage: null,
    getIdToken: authState.getIdToken,
    signInWithGoogle: vi.fn(),
    signOutUser: vi.fn(),
    enterDemoPreview: vi.fn(),
    isDemoMode: authState.isDemoMode,
  });

  return {
    useAuth: getAuthValue,
    useOptionalAuth: getAuthValue,
  };
});

vi.mock("@/lib/firebase/client", () => ({
  isFirebaseConfigured: () => firestoreMocks.firebaseConfigured,
  getFirestoreDb: () => ({ __mockDb: true }),
}));

vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, ...segments: string[]) => ({
    path: segments.join("/"),
  }),
  query: (colRef: { path: string }) => {
    firestoreMocks.queryCalled = true;
    return { path: colRef.path };
  },
  where: () => {
    firestoreMocks.whereCalled = true;
    return { type: "where" };
  },
  orderBy: () => {
    firestoreMocks.orderByCalled = true;
    return { type: "orderBy" };
  },
  onSnapshot: (
    refOrQuery: { path: string },
    onNext: (snap: { docs: SnapshotDoc[] }) => void,
    onError: (err: Error) => void
  ) => {
    firestoreMocks.onSnapshotPaths.push(refOrQuery.path);
    firestoreMocks.listeners.set(refOrQuery.path, {
      next: onNext,
      error: onError,
    });
    const unsub = vi.fn();
    firestoreMocks.unsubs.set(refOrQuery.path, unsub);
    return unsub;
  },
}));

vi.mock("@/lib/notes/sync", async () => {
  const actual = await vi.importActual<typeof import("@/lib/notes/sync")>(
    "@/lib/notes/sync"
  );
  return {
    ...actual,
    saveNoteWithCalendarBatch: (...args: unknown[]) =>
      syncMocks.saveNoteWithCalendarBatch(...args),
  };
});

vi.mock("@/lib/projects/sync", async () => {
  const actual = await vi.importActual<typeof import("@/lib/projects/sync")>(
    "@/lib/projects/sync"
  );
  return {
    ...actual,
    saveProjectDoc: (...args: unknown[]) => syncMocks.saveProjectDoc(...args),
  };
});

vi.mock("@/lib/weather/open-meteo", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/weather/open-meteo")>();
  return {
    ...actual,
    fetchWeatherForecast: weatherMocks.fetchWeatherForecast,
  };
});

function makeCallbacks() {
  return {
    onNavigate: vi.fn(),
    onSelectNote: vi.fn(),
    onOpenProjectSubTab: vi.fn(),
    onOpenWebcamInterview: vi.fn(),
    onTogglePomodoro: vi.fn(),
    onTodayEventCountChange: vi.fn(),
    onOpenTaskCountChange: vi.fn(),
    onVocabDueCountChange: vi.fn(),
    onLatestToeicScoreChange: vi.fn(),
    onWeatherTempLabelChange: vi.fn(),
  };
}

function makeForecast(tempC: number, minC = tempC - 5): WeatherForecast {
  return {
    current: {
      tempC,
      feelsLikeC: tempC + 1,
      humidity: 72,
      windKmh: 12,
      weatherCode: 1,
      descriptionVi: "Ít mây",
    },
    daily: [
      {
        dateIso: "2026-12-15",
        tempMinC: minC,
        tempMaxC: tempC + 2,
        rainChance: 15,
        weatherCode: 1,
        descriptionVi: "Ít mây",
      },
    ],
  };
}

function emitLiveCollection(
  uid: string,
  colName: string,
  docs: Array<{ id: string; data: Record<string, unknown> }>
) {
  const path = `users/${uid}/${colName}`;
  const cb = firestoreMocks.listeners.get(path);
  if (!cb) {
    throw new Error(`Missing listener for ${path}`);
  }
  cb.next({
    docs: docs.map((d) => ({ id: d.id, data: () => d.data })),
  });
}

describe("TodayDashboardView", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 15, 10, 0, 0));

    authState.isDemoMode = true;
    authState.uid = "demo-user";
    authState.weatherCity = null;
    authState.weatherLat = null;
    authState.weatherLon = null;
    authState.toeicTargetScore = 750;
    authState.getIdToken.mockReset();
    authState.getIdToken.mockResolvedValue("mock-token");

    firestoreMocks.firebaseConfigured = true;
    firestoreMocks.listeners.clear();
    firestoreMocks.unsubs.clear();
    firestoreMocks.onSnapshotPaths = [];
    firestoreMocks.queryCalled = false;
    firestoreMocks.whereCalled = false;
    firestoreMocks.orderByCalled = false;

    syncMocks.saveNoteWithCalendarBatch.mockReset();
    syncMocks.saveNoteWithCalendarBatch.mockResolvedValue({
      toUpsert: [],
      toDeleteIds: [],
    });
    syncMocks.saveProjectDoc
      .mockReset()
      .mockImplementation(async (_uid: string, project: unknown) => project);

    weatherMocks.fetchWeatherForecast.mockReset();
    weatherMocks.fetchWeatherForecast.mockResolvedValue(makeForecast(29));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders all 8 Bento tiles in Demo Mode without Firestore subscriptions or network calls", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const callbacks = makeCallbacks();
    const { container } = render(<TodayDashboardView {...callbacks} />);

    // ZERO Firestore listeners or network calls in Demo Mode
    expect(firestoreMocks.onSnapshotPaths).toHaveLength(0);
    expect(weatherMocks.fetchWeatherForecast).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    // 1. Hôm nay (.bento-cream)
    expect(screen.getByRole("heading", { name: "Hôm nay" })).toBeTruthy();
    expect(screen.getByText(/Thứ Ba, 15 Tháng 12/i)).toBeTruthy();
    expect(screen.getByText("Còn 2 việc")).toBeTruthy();
    expect(
      screen.getByRole("checkbox", { name: /Chốt đề cương chi tiết đồ án/i })
    ).toBeTruthy();
    expect(
      screen.getByRole("checkbox", { name: /Ôn 15 từ TOEIC mốc 750/i })
    ).toBeTruthy();
    expect(
      screen.getByRole("checkbox", { name: /Hoàn thiện nhánh tính năng mới/i })
    ).toBeTruthy();

    // 2. Đồ án cá nhân (.bento-crimson)
    expect(screen.getByText("Đồ án cá nhân")).toBeTruthy();
    expect(
      screen.getByText(/Đồ án cá nhân — Không gian học tập/i)
    ).toBeTruthy();
    expect(screen.getByText("Còn 60 ngày")).toBeTruthy();
    expect(screen.getByTestId("today-project-dots").children).toHaveLength(28);
    expect(
      screen.getByText(/Hoàn thiện bảng Kanban & đồng bộ hạn chót/i)
    ).toBeTruthy();

    // 3a. Từ vựng TOEIC (.bento-butter)
    const tier750First = TOEIC_STARTER_VOCAB.find((w) => w.tier === 750)!;
    expect(screen.getByText(tier750First.word)).toBeTruthy();
    expect(screen.getByText(tier750First.ipa)).toBeTruthy();

    // 3b. GitHub Dự án (.bento-jet font-mono)
    expect(screen.getByText("trannamkhanh/WebCaNhan")).toBeTruthy();
    expect(screen.getByText("main")).toBeTruthy();
    expect(screen.getByText(/a1b2c3d/)).toBeTruthy();
    expect(screen.getByText(/2 PR mở/i)).toBeTruthy();

    // 4. Năng lực TOEIC (.bento-lavender)
    expect(screen.getByText("745")).toBeTruthy();
    expect(screen.getByText("Nghe")).toBeTruthy();
    expect(screen.getByText("Từ vựng")).toBeTruthy();
    expect(screen.getByText("Ngữ pháp")).toBeTruthy();
    expect(screen.getByText("Đọc hiểu")).toBeTruthy();

    // 5. Thời tiết (.bento-jet)
    expect(screen.getByText(/Đà Nẵng/i)).toBeTruthy();
    expect(screen.getByText(/28°C/i)).toBeTruthy();
    expect(screen.getByText(/Nắng nhẹ/i)).toBeTruthy();
    expect(screen.getByText(/Đêm 23°C/i)).toBeTruthy();
    expect(screen.getByText(/Ẩm 68%/i)).toBeTruthy();

    // 6. Tập trung Pomodoro (.bento-forest)
    expect(screen.getByText(/2 phiên/i)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Bật / Tạm dừng" })
    ).toBeTruthy();

    // 7a. Sắp tới (.bento-sky)
    expect(screen.getByText(/14:30/)).toBeTruthy();
    expect(screen.getByText(/Nộp đề cương đồ án/i)).toBeTruthy();
    expect(screen.getByText(/18:00/)).toBeTruthy();
    expect(screen.getByText(/Họp nhóm chốt kiến trúc/i)).toBeTruthy();

    // 7b. Phản biện (.bento-peach)
    expect(
      screen.getByText(`${STARTER_INTERVIEW_CARDS.length} thẻ đến hạn`)
    ).toBeTruthy();

    // Badge callbacks synced
    expect(callbacks.onTodayEventCountChange).toHaveBeenLastCalledWith(2);
    expect(callbacks.onOpenTaskCountChange).toHaveBeenLastCalledWith(4);
    expect(callbacks.onVocabDueCountChange).toHaveBeenLastCalledWith(
      TOEIC_STARTER_VOCAB.length
    );
    expect(callbacks.onLatestToeicScoreChange).toHaveBeenLastCalledWith(745);
    expect(callbacks.onWeatherTempLabelChange).toHaveBeenLastCalledWith("28°");

    // ZERO banned internal jargon & ZERO gradients in rendered markup
    const html = container.innerHTML;
    const text = container.textContent ?? "";
    expect(text).not.toMatch(
      /\b(Firestore|Firebase|API|SDK|Vercel|Render|JSON|Zod)\b/
    );
    expect(html).not.toMatch(/linear-gradient|radial-gradient|bg-gradient-/i);
  });

  it("supports interactive Demo checklist toggle/reset, TOEIC flashcard flip/next, Pomodoro toggle, and tile jumps", () => {
    const callbacks = makeCallbacks();
    render(<TodayDashboardView {...callbacks} />);

    // Toggle checklist item in Demo Mode
    const firstCheck = screen.getByRole("checkbox", {
      name: /Chốt đề cương chi tiết đồ án/i,
    });
    expect(firstCheck.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(firstCheck);
    expect(firstCheck.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Còn 1 việc")).toBeTruthy();
    expect(syncMocks.saveNoteWithCalendarBatch).not.toHaveBeenCalled();

    // Reset Demo checklist
    fireEvent.click(
      screen.getByRole("button", { name: "Đặt lại danh sách" })
    );
    expect(
      screen
        .getByRole("checkbox", { name: /Chốt đề cương chi tiết đồ án/i })
        .getAttribute("aria-checked")
    ).toBe("false");
    expect(screen.getByText("Còn 2 việc")).toBeTruthy();

    // Flip TOEIC flashcard & advance to next tier-750 word
    const tier750Words = TOEIC_STARTER_VOCAB.filter((w) => w.tier === 750);
    fireEvent.click(screen.getByRole("button", { name: "Lật thẻ" }));
    expect(screen.getByText(tier750Words[0].meaningVi)).toBeTruthy();
    expect(screen.getByText(tier750Words[0].exampleEn)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Xem mặt trước" })
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Tiếp" }));
    expect(screen.getByText(tier750Words[1].word)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Lật thẻ" })).toBeTruthy();

    // Toggle Pomodoro
    fireEvent.click(screen.getByRole("button", { name: "Bật / Tạm dừng" }));
    expect(callbacks.onTogglePomodoro).toHaveBeenCalledTimes(1);

    // Jump buttons across all tiles
    fireEvent.click(screen.getByRole("button", { name: "Mở Ghi chú" }));
    expect(callbacks.onSelectNote).toHaveBeenCalledWith("demo-note-work");

    fireEvent.click(screen.getByRole("button", { name: "Xem Kanban" }));
    expect(callbacks.onOpenProjectSubTab).toHaveBeenCalledWith(
      "kanban",
      "demo-proj-hk2"
    );

    fireEvent.click(screen.getByRole("button", { name: "Mở Từ vựng" }));
    expect(callbacks.onNavigate).toHaveBeenCalledWith("toeic-vocab");

    fireEvent.click(screen.getByRole("button", { name: "Mở GitHub" }));
    expect(callbacks.onOpenProjectSubTab).toHaveBeenCalledWith(
      "github",
      "demo-proj-hk2"
    );

    fireEvent.click(screen.getByRole("button", { name: "Đánh giá" }));
    expect(callbacks.onNavigate).toHaveBeenCalledWith("toeic-eval");

    fireEvent.click(screen.getByRole("button", { name: "Chi tiết" }));
    expect(callbacks.onNavigate).toHaveBeenCalledWith("work-weather");

    fireEvent.click(screen.getByRole("button", { name: "Xem lịch" }));
    expect(callbacks.onNavigate).toHaveBeenCalledWith("work-notes");

    fireEvent.click(screen.getByRole("button", { name: "Ôn ngay" }));
    expect(callbacks.onOpenWebcamInterview).toHaveBeenCalledTimes(1);
  });

  it("subscribes to 9 simple Live Mode collections (zero composite queries), isolates/masks SDK errors, and rolls back failed checklist saves", async () => {
    authState.isDemoMode = false;
    authState.uid = "user-live-1";
    authState.weatherCity = "Hà Nội";
    authState.weatherLat = 21.0285;
    authState.weatherLon = 105.8542;
    authState.toeicTargetScore = 750;

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          repo: {
            fullName: "live-owner/live-repo",
            description: "Live repo",
            htmlUrl: "https://github.com/live-owner/live-repo",
            defaultBranch: "develop",
            language: "TypeScript",
            stars: 8,
            openIssuesCount: 1,
            isPrivate: false,
            pushedAt: "2026-12-15T08:00:00Z",
          },
          pulls: [
            {
              number: 42,
              title: "Live PR",
              htmlUrl: "https://github.com/live-owner/live-repo/pull/42",
              author: "live-owner",
              draft: false,
              createdAt: "2026-12-15T07:00:00Z",
              updatedAt: "2026-12-15T08:00:00Z",
              labels: [],
            },
          ],
          issues: [],
          commits: [
            {
              sha: "ff00112233445566778899aabbccddeeff001122",
              shortSha: "ff00112",
              messageHeadline: "feat(live): sync dashboard",
              htmlUrl:
                "https://github.com/live-owner/live-repo/commit/ff00112233445566778899aabbccddeeff001122",
              authorName: "Live Dev",
              committedAt: "2026-12-15T08:00:00Z",
            },
          ],
          fetchedAt: Date.now(),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const callbacks = makeCallbacks();
    render(<TodayDashboardView {...callbacks} />);

    // Subscribed to all 9 collections without composite query/where/orderBy
    expect(firestoreMocks.queryCalled).toBe(false);
    expect(firestoreMocks.whereCalled).toBe(false);
    expect(firestoreMocks.orderByCalled).toBe(false);
    expect(firestoreMocks.onSnapshotPaths.sort()).toEqual([
      "users/user-live-1/customVocab",
      "users/user-live-1/events",
      "users/user-live-1/interviewCards",
      "users/user-live-1/notes",
      "users/user-live-1/pomodoroSessions",
      "users/user-live-1/projectTasks",
      "users/user-live-1/projects",
      "users/user-live-1/toeicDiagnostics",
      "users/user-live-1/vocabProgress",
    ]);

    const targetTimeMs = new Date(2026, 11, 25, 10, 0, 0).getTime();
    const todayEventMs = new Date(2026, 11, 15, 15, 30, 0).getTime();

    await act(async () => {
      emitLiveCollection("user-live-1", "notes", [
        {
          id: "live-note-1",
          data: {
            title: "Việc trực tiếp",
            content: "- [ ] Hoàn tất báo cáo live\n- [x] Kiểm tra tiến độ",
            tags: [],
            pinned: true,
            ignoredLineKeys: [],
            createdAt: 1000,
            updatedAt: 2000,
          },
        },
      ]);
      emitLiveCollection("user-live-1", "events", [
        {
          id: "live-ev-1",
          data: {
            title: "Báo cáo với giảng viên",
            description: "",
            startAt: todayEventMs,
            endAt: null,
            allDay: false,
            color: "#18181b",
            reminderMinutes: 10,
            sourceNoteId: null,
            sourceLineKey: null,
            autoDetected: false,
            createdAt: 1000,
            updatedAt: 1000,
          },
        },
      ]);
      emitLiveCollection("user-live-1", "projects", [
        {
          id: "live-proj-1",
          data: {
            name: "Hệ thống Thực tập Live",
            description: "",
            courseCode: "SE401",
            githubRepo: "live-owner/live-repo",
            targetDate: targetTimeMs,
            createdAt: 1000,
            updatedAt: 1000,
          },
        },
      ]);
      emitLiveCollection("user-live-1", "projectTasks", [
        {
          id: "live-task-1",
          data: {
            projectId: "live-proj-1",
            title: "Thiết kế giao diện tổng quan",
            description: "",
            column: "in_progress",
            priority: "high",
            stage: "MVP",
            dueAt: null,
            syncToCalendar: false,
            linkedEventId: null,
            order: 0,
            createdAt: 1000,
            updatedAt: 1000,
          },
        },
      ]);
      emitLiveCollection("user-live-1", "vocabProgress", []);
      emitLiveCollection("user-live-1", "customVocab", []);
      emitLiveCollection("user-live-1", "toeicDiagnostics", [
        {
          id: "diag-1",
          data: {
            targetScore: 750,
            testSource: "mock_mini",
            estimatedScore: 810,
            skillScores: {
              listening: { correct: 18, total: 20 },
              vocabulary: { correct: 16, total: 20 },
              grammar: { correct: 15, total: 20 },
              reading: { correct: 17, total: 20 },
            },
            totalCorrect: 66,
            totalQuestions: 80,
            missedItems: [],
            aiReport: null,
            aiStatus: "failed",
            createdAt: 5000,
          },
        },
      ]);
      emitLiveCollection("user-live-1", "pomodoroSessions", [
        {
          id: "pomo-1",
          data: {
            id: "pomo-1",
            category: "work",
            label: "Code",
            durationMinutes: 25,
            completedAt: Date.now(),
            dayKey: "2026-12-15",
          },
        },
      ]);
      // Trigger permission-denied error with banned SDK text on interviewCards
      firestoreMocks.listeners
        .get("users/user-live-1/interviewCards")!
        .error(
          Object.assign(
            new Error(
              "FirebaseError: Missing or insufficient permissions in Firestore API"
            ),
            { name: "FirebaseError", code: "permission-denied" }
          )
        );
      await Promise.resolve();
    });

    expect(screen.getByText("Hệ thống Thực tập Live")).toBeTruthy();
    expect(screen.getByText("Còn 10 ngày")).toBeTruthy();
    expect(screen.getByText("810")).toBeTruthy();
    expect(screen.getByText("1 phiên")).toBeTruthy();
    expect(screen.getByText(/Hà Nội/i)).toBeTruthy();
    expect(screen.getByText(/29°C/i)).toBeTruthy();
    expect(screen.getByText("live-owner/live-repo")).toBeTruthy();
    expect(screen.getByText("ff00112")).toBeTruthy();
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/projects/github?repo=live-owner%2Flive-repo",
      expect.objectContaining({
        method: "GET",
        headers: { Authorization: "Bearer mock-token" },
        signal: expect.any(AbortSignal),
      })
    );

    // Non-blocking error banner masks all Firebase/Firestore/API SDK strings
    const alertBanner = screen.getByRole("alert");
    expect(alertBanner.textContent).not.toMatch(
      /Firebase|Firestore|API|permission-denied/i
    );

    // Checklist save rejection triggers optimistic rollback + friendly masked error
    let rejectSave!: (err: Error) => void;
    syncMocks.saveNoteWithCalendarBatch.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectSave = reject;
        })
    );

    const liveCheckbox = screen.getByRole("checkbox", {
      name: /Hoàn tất báo cáo live/i,
    });
    fireEvent.click(liveCheckbox);
    // Optimistically checked immediately
    expect(liveCheckbox.getAttribute("aria-checked")).toBe("true");
    expect(syncMocks.saveNoteWithCalendarBatch).toHaveBeenCalledWith(
      "user-live-1",
      expect.objectContaining({
        id: "live-note-1",
        content: "- [x] Hoàn tất báo cáo live\n- [x] Kiểm tra tiến độ",
      }),
      [],
      expect.any(Date)
    );

    await act(async () => {
      rejectSave(
        Object.assign(
          new Error("FirebaseError: Missing or insufficient permissions"),
          { name: "FirebaseError", code: "permission-denied" }
        )
      );
      await Promise.resolve();
    });

    // Rolled back to unchecked + friendly error shown
    expect(liveCheckbox.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("alert").textContent).not.toMatch(
      /Firebase|Firestore|permission/i
    );
  });

  it("aborts in-flight weather and GitHub fetches on user switch and unmount without applying stale responses", async () => {
    authState.isDemoMode = false;
    authState.uid = "user-a";
    authState.weatherCity = "TP. Hồ Chí Minh";
    authState.weatherLat = 10.8231;
    authState.weatherLon = 106.6297;

    let resolveWeatherA!: (val: WeatherForecast) => void;
    let signalWeatherA: AbortSignal | undefined;
    let signalWeatherB: AbortSignal | undefined;
    weatherMocks.fetchWeatherForecast.mockImplementation(
      (_lat, _lon, _fetchImpl, signal) => {
        if (!signalWeatherA) {
          signalWeatherA = signal;
          return new Promise((resolve) => {
            resolveWeatherA = resolve;
          });
        }
        signalWeatherB = signal;
        return Promise.resolve(makeForecast(22));
      }
    );

    let resolveGitHubA!: (res: Response) => void;
    let signalGitHubA: AbortSignal | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => {
      signalGitHubA = init?.signal ?? undefined;
      return new Promise((resolve) => {
        resolveGitHubA = resolve;
      });
    });

    const callbacks = makeCallbacks();
    const { rerender, unmount } = render(
      <TodayDashboardView {...callbacks} />
    );

    // Emit project with githubRepo for user-a so GitHub fetch starts
    await act(async () => {
      emitLiveCollection("user-a", "projects", [
        {
          id: "proj-a",
          data: {
            name: "Dự án A",
            description: "",
            courseCode: null,
            githubRepo: "owner-a/repo-a",
            targetDate: null,
            createdAt: 1000,
            updatedAt: 1000,
          },
        },
      ]);
      await Promise.resolve();
    });

    expect(signalWeatherA?.aborted).toBe(false);
    expect(signalGitHubA?.aborted).toBe(false);

    // Switch user to user-b -> user-a requests must abort immediately
    authState.uid = "user-b";
    authState.weatherCity = "Đà Lạt";
    authState.weatherLat = 11.9404;
    authState.weatherLon = 108.4583;
    rerender(<TodayDashboardView {...callbacks} />);

    expect(signalWeatherA?.aborted).toBe(true);
    expect(signalGitHubA?.aborted).toBe(true);

    // Resolve stale user-a responses after user switch -> must NOT overwrite user-b's 22°C
    await act(async () => {
      resolveWeatherA(makeForecast(39));
      resolveGitHubA(
        new Response(
          JSON.stringify({
            repo: {
              fullName: "owner-a/repo-a",
              description: null,
              htmlUrl: "https://github.com/owner-a/repo-a",
              defaultBranch: "main",
              language: "TypeScript",
              stars: 1,
              openIssuesCount: 0,
              isPrivate: false,
              pushedAt: null,
            },
            pulls: [],
            issues: [],
            commits: [],
            fetchedAt: Date.now(),
          }),
          { status: 200 }
        )
      );
      await Promise.resolve();
    });

    expect(screen.queryByText(/39°C/)).toBeNull();
    expect(screen.getByText(/22°C/)).toBeTruthy();
    expect(screen.queryByText("owner-a/repo-a")).toBeNull();

    // Unmount aborts user-b's weather signal (or cleans up cleanly without console errors)
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    expect(signalWeatherB).toBeDefined();
    unmount();
    expect(signalWeatherB?.aborted).toBe(true);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("pins Demo Mode targetScore to 750 even when AuthProvider profile specifies 650", () => {
    authState.isDemoMode = true;
    authState.toeicTargetScore = 650;

    render(<TodayDashboardView {...makeCallbacks()} />);

    expect(screen.getByText(/^Mốc 750/i)).toBeTruthy();
    expect(screen.getByText("Mục tiêu 750")).toBeTruthy();
    expect(screen.queryByText(/Mốc 600/i)).toBeNull();
    expect(screen.queryByText("Mục tiêu 650")).toBeNull();
  });

  it("keeps cached GitHub snapshot visible with compact alert on manual refresh failure and preserves optimistic checklist during pending save", async () => {
    authState.isDemoMode = false;
    authState.uid = "user-polish";

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            repo: {
              fullName: "polish/repo",
              description: null,
              htmlUrl: "https://github.com/polish/repo",
              defaultBranch: "main",
              language: "TypeScript",
              stars: 5,
              openIssuesCount: 2,
              isPrivate: false,
              pushedAt: "2026-12-15T08:00:00Z",
            },
            pulls: [],
            issues: [],
            commits: [
              {
                sha: "11223344556677889900aabbccddeeff11223344",
                shortSha: "1122334",
                messageHeadline: "chore: initial snapshot",
                htmlUrl: "https://github.com/polish/repo/commit/11223344",
                authorName: "Dev",
                committedAt: "2026-12-15T08:00:00Z",
              },
            ],
            fetchedAt: Date.now(),
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: "RATE_LIMITED" }), { status: 429 })
      );

    let resolveChecklistSave!: (res: {
      toUpsert: never[];
      toDeleteIds: never[];
    }) => void;
    syncMocks.saveNoteWithCalendarBatch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveChecklistSave = resolve;
        })
    );

    render(<TodayDashboardView {...makeCallbacks()} />);

    await act(async () => {
      emitLiveCollection("user-polish", "notes", [
        {
          id: "note-p",
          data: {
            title: "Note",
            content: "- [ ] Việc đang lưu",
            tags: [],
            pinned: true,
            ignoredLineKeys: [],
            createdAt: 1000,
            updatedAt: 2000,
          },
        },
      ]);
      emitLiveCollection("user-polish", "projects", [
        {
          id: "proj-p",
          data: {
            name: "Dự án Polish",
            description: "",
            courseCode: null,
            githubRepo: "polish/repo",
            targetDate: null,
            createdAt: 1000,
            updatedAt: 1000,
          },
        },
      ]);
      await Promise.resolve();
    });

    expect(screen.getByText("polish/repo")).toBeTruthy();

    // Trigger manual refresh -> fails with 429, cached snapshot MUST remain and compact alert MUST render
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Làm mới GitHub" }));
      await Promise.resolve();
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByText("polish/repo")).toBeTruthy();
    expect(screen.getByText("1122334")).toBeTruthy();
    expect(
      screen
        .getAllByRole("alert")
        .some((el) => /giới hạn lượt truy vấn/i.test(el.textContent ?? ""))
    ).toBe(true);

    // Toggle checklist -> while save is pending, background unsubNotes must NOT clear optimistic toggle
    const checkbox = screen.getByRole("checkbox", { name: /Việc đang lưu/i });
    fireEvent.click(checkbox);
    expect(checkbox.getAttribute("aria-checked")).toBe("true");

    act(() => {
      emitLiveCollection("user-polish", "notes", [
        {
          id: "note-p",
          data: {
            title: "Note",
            content: "- [ ] Việc đang lưu",
            tags: [],
            pinned: true,
            ignoredLineKeys: [],
            createdAt: 1000,
            updatedAt: 2500,
          },
        },
      ]);
    });
    expect(checkbox.getAttribute("aria-checked")).toBe("true");

    // Settle save and emit synced snapshot
    await act(async () => {
      resolveChecklistSave({ toUpsert: [], toDeleteIds: [] });
      await Promise.resolve();
    });
    act(() => {
      emitLiveCollection("user-polish", "notes", [
        {
          id: "note-p",
          data: {
            title: "Note",
            content: "- [x] Việc đang lưu",
            tags: [],
            pinned: true,
            ignoredLineKeys: [],
            createdAt: 1000,
            updatedAt: 3000,
          },
        },
      ]);
    });
    expect(checkbox.getAttribute("aria-checked")).toBe("true");
  });

  it("lets users customize personal project name and optional deadline inline on the Đồ án cá nhân card", async () => {
    authState.isDemoMode = false;
    authState.uid = "user-custom-project";

    render(<TodayDashboardView {...makeCallbacks()} />);

    act(() => {
      emitLiveCollection("user-custom-project", "projects", []);
      emitLiveCollection("user-custom-project", "projectTasks", []);
    });

    // Empty state invites user to set their own name & optional deadline
    expect(screen.getByText("Chưa đặt tên đồ án")).toBeTruthy();
    expect(screen.getByText("Chưa đặt hạn")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Đặt tên & hạn/i }));
    fireEvent.change(screen.getByLabelText(/Tên đồ án/i), {
      target: { value: "Hệ thống quản lý chi tiêu" },
    });
    fireEvent.change(screen.getByLabelText(/Hạn hoàn thành/i), {
      target: { value: "2026-12-25" },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Lưu$/i }));
      await Promise.resolve();
    });

    expect(syncMocks.saveProjectDoc).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Hệ thống quản lý chi tiêu")).toBeTruthy();
    expect(screen.getByText("Còn 10 ngày")).toBeTruthy();

    // User can edit again and clear deadline via "Bỏ hạn"
    fireEvent.click(screen.getByRole("button", { name: /Tùy chỉnh/i }));
    fireEvent.change(screen.getByLabelText(/Tên đồ án/i), {
      target: { value: "Đồ án cá nhân 2027" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Bỏ hạn" }));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Lưu$/i }));
      await Promise.resolve();
    });

    expect(syncMocks.saveProjectDoc).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Đồ án cá nhân 2027")).toBeTruthy();
    expect(screen.getByText("Chưa đặt hạn")).toBeTruthy();
  });
});
