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
import type {
  ProjectDoc,
  ProjectResourceDoc,
  ProjectTaskDoc,
} from "@/types/domain";
import { ProjectsView } from "./projects-view";

const authState = vi.hoisted(() => ({
  isDemoMode: true,
  uid: "demo-user",
  firebaseConfigured: true,
}));

type SnapDoc = { id: string; data: () => Record<string, unknown> };
type SnapCallback = (snap: { docs: SnapDoc[] }) => void;
type ErrCallback = (err: Error) => void;

const firestoreHandlers = vi.hoisted(() => ({
  projectsNext: null as SnapCallback | null,
  projectsError: null as ErrCallback | null,
  tasksNext: null as SnapCallback | null,
  tasksError: null as ErrCallback | null,
  resourcesNext: null as SnapCallback | null,
  resourcesError: null as ErrCallback | null,
  unsubProjects: vi.fn(),
  unsubTasks: vi.fn(),
  unsubResources: vi.fn(),
  collectionPaths: [] as string[],
  queryCalled: false,
  whereCalled: false,
  orderByCalled: false,
}));

const syncSpies = vi.hoisted(() => ({
  saveProjectDoc: vi.fn(),
  deleteProjectCascadeBatch: vi.fn(),
  saveProjectTaskWithCalendar: vi.fn(),
  deleteProjectTaskWithCalendar: vi.fn(),
  seedProjectTasksBatch: vi.fn(),
  saveProjectResourceDoc: vi.fn(),
  deleteProjectResourceDoc: vi.fn(),
}));

const BANNED_UI_JARGON_REGEX =
  /\b(firestore|firebase|api|sdk|vercel|render|json|zod)\b/i;

vi.mock("@/components/auth/auth-provider", () => {
  const getAuthValue = () => ({
    status: "ready" as const,
    user: authState.uid
      ? {
          uid: authState.uid,
          email: authState.isDemoMode ? "demo@nook.local" : "user@nook.local",
          displayName: "Sinh viên HK2",
          photoURL: null,
        }
      : null,
    profile: null,
    isOwner: false,
    errorMessage: null,
    getIdToken: vi.fn().mockResolvedValue("mock-token"),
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
  isFirebaseConfigured: () => authState.firebaseConfigured,
  getFirestoreDb: () => ({ __mockDb: true }),
}));

vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, ...segments: string[]) => {
    const path = segments.join("/");
    firestoreHandlers.collectionPaths.push(path);
    return { path };
  },
  query: (...args: unknown[]) => {
    firestoreHandlers.queryCalled = true;
    return args[0];
  },
  where: () => {
    firestoreHandlers.whereCalled = true;
    return {};
  },
  orderBy: () => {
    firestoreHandlers.orderByCalled = true;
    return {};
  },
  onSnapshot: (
    ref: { path: string },
    onNext: SnapCallback,
    onError: ErrCallback
  ) => {
    if (ref.path.endsWith("/projects")) {
      firestoreHandlers.projectsNext = onNext;
      firestoreHandlers.projectsError = onError;
      return firestoreHandlers.unsubProjects;
    }
    if (ref.path.endsWith("/projectTasks")) {
      firestoreHandlers.tasksNext = onNext;
      firestoreHandlers.tasksError = onError;
      return firestoreHandlers.unsubTasks;
    }
    firestoreHandlers.resourcesNext = onNext;
    firestoreHandlers.resourcesError = onError;
    return firestoreHandlers.unsubResources;
  },
}));

vi.mock("@/lib/projects/sync", () => ({
  saveProjectDoc: (...args: unknown[]) => syncSpies.saveProjectDoc(...args),
  deleteProjectCascadeBatch: (...args: unknown[]) =>
    syncSpies.deleteProjectCascadeBatch(...args),
  saveProjectTaskWithCalendar: (...args: unknown[]) =>
    syncSpies.saveProjectTaskWithCalendar(...args),
  deleteProjectTaskWithCalendar: (...args: unknown[]) =>
    syncSpies.deleteProjectTaskWithCalendar(...args),
  seedProjectTasksBatch: (...args: unknown[]) =>
    syncSpies.seedProjectTasksBatch(...args),
  saveProjectResourceDoc: (...args: unknown[]) =>
    syncSpies.saveProjectResourceDoc(...args),
  deleteProjectResourceDoc: (...args: unknown[]) =>
    syncSpies.deleteProjectResourceDoc(...args),
}));

function makeSnap<T extends { id: string }>(docs: T[]) {
  return {
    docs: docs.map((item) => ({
      id: item.id,
      data: () => item as unknown as Record<string, unknown>,
    })),
  };
}

function makeProject(overrides: Partial<ProjectDoc> = {}): ProjectDoc {
  return {
    id: "proj-1",
    name: "Đồ án chuyên ngành A",
    description: "Mô tả dự án A",
    courseCode: "IT4001",
    githubRepo: "owner/repo-a",
    targetDate: new Date(2026, 11, 25).getTime(),
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

function makeTask(overrides: Partial<ProjectTaskDoc> = {}): ProjectTaskDoc {
  return {
    id: "task-1",
    projectId: "proj-1",
    title: "Công việc mẫu",
    description: "Chi tiết công việc",
    column: "idea",
    priority: "medium",
    stage: "MVP",
    dueAt: null,
    syncToCalendar: false,
    linkedEventId: null,
    order: 0,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

function makeResource(
  overrides: Partial<ProjectResourceDoc> = {}
): ProjectResourceDoc {
  return {
    id: "res-1",
    projectId: "proj-1",
    title: "Tài liệu mẫu",
    url: "https://example.com/paper",
    kind: "paper",
    authors: "Nguyen Van A",
    year: "2025",
    tags: ["HK2"],
    takeaway: "Ghi chú chính",
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe("ProjectsView", () => {
  beforeEach(() => {
    authState.isDemoMode = true;
    authState.uid = "demo-user";
    authState.firebaseConfigured = true;
    firestoreHandlers.projectsNext = null;
    firestoreHandlers.projectsError = null;
    firestoreHandlers.tasksNext = null;
    firestoreHandlers.tasksError = null;
    firestoreHandlers.resourcesNext = null;
    firestoreHandlers.resourcesError = null;
    firestoreHandlers.unsubProjects.mockClear();
    firestoreHandlers.unsubTasks.mockClear();
    firestoreHandlers.unsubResources.mockClear();
    firestoreHandlers.collectionPaths = [];
    firestoreHandlers.queryCalled = false;
    firestoreHandlers.whereCalled = false;
    firestoreHandlers.orderByCalled = false;

    syncSpies.saveProjectDoc.mockReset().mockImplementation(async (_uid, p) => p);
    syncSpies.deleteProjectCascadeBatch.mockReset().mockResolvedValue(undefined);
    syncSpies.saveProjectTaskWithCalendar
      .mockReset()
      .mockImplementation(async (_uid, _name, t) => t);
    syncSpies.deleteProjectTaskWithCalendar.mockReset().mockResolvedValue(undefined);
    syncSpies.seedProjectTasksBatch.mockReset().mockResolvedValue(undefined);
    syncSpies.saveProjectResourceDoc
      .mockReset()
      .mockImplementation(async (_uid, r) => r);
    syncSpies.deleteProjectResourceDoc.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders Demo Mode seed, reports open task count, supports local project/task/resource/GitHub CRUD without Firestore writes, and avoids banned jargon", async () => {
    const onOpenTaskCountChange = vi.fn();
    const { container } = render(
      <ProjectsView onOpenTaskCountChange={onOpenTaskCountChange} />
    );

    expect(container.textContent).not.toMatch(BANNED_UI_JARGON_REGEX);
    expect(firestoreHandlers.collectionPaths).toHaveLength(0);

    // Demo seed has 5 tasks (1 done, 4 open) -> reports 4
    expect(onOpenTaskCountChange).toHaveBeenLastCalledWith(4);

    // Top bar selector + summary strip + 3 internal sub-tabs
    const selector = screen.getByLabelText("Chọn dự án") as HTMLSelectElement;
    expect(selector.value).toBe("demo-proj-hk2");
    expect(screen.getAllByText("Đồ án cá nhân").length).toBeGreaterThan(0);
    expect(screen.getByText("4 việc đang mở")).toBeTruthy();
    expect(screen.getByText("4 tài liệu")).toBeTruthy();
    expect(screen.getByText(/trannamkhanh\/WebCaNhan/i)).toBeTruthy();

    const tablist = screen.getByRole("tablist", {
      name: "Khu vực quản lý dự án",
    });
    const kanbanTab = within(tablist).getByRole("tab", { name: /Bảng việc/i });
    const resourcesTab = within(tablist).getByRole("tab", {
      name: /Tài liệu & Trích dẫn/i,
    });
    const githubTab = within(tablist).getByRole("tab", { name: /GitHub/i });

    expect(kanbanTab.getAttribute("aria-selected")).toBe("true");
    expect(kanbanTab.textContent).toContain("5");
    expect(resourcesTab.textContent).toContain("4");

    // Create a new project in Demo Mode via modal
    fireEvent.click(screen.getByRole("button", { name: /\+ Dự án mới/i }));
    const createDialog = screen.getByRole("dialog", { name: /Tạo dự án mới/i });
    fireEvent.change(within(createDialog).getByLabelText(/Tên dự án/i), {
      target: { value: "Dự án Thực tập" },
    });
    fireEvent.change(within(createDialog).getByLabelText(/Học phần \/ Mã môn/i), {
      target: { value: "SE401" },
    });
    fireEvent.click(
      within(createDialog).getByLabelText(/Nạp sẵn 7 mốc đồ án gợi ý/i)
    );
    await act(async () => {
      fireEvent.click(
        within(createDialog).getByRole("button", { name: /^Tạo dự án$/i })
      );
    });

    // Newly created project selected with 7 seeded milestones -> total open tasks = 4 + 7 = 11
    expect(screen.getByText("SE401")).toBeTruthy();
    expect(onOpenTaskCountChange).toHaveBeenLastCalledWith(11);
    expect(kanbanTab.textContent).toContain("7");

    // Edit newly created project
    fireEvent.click(screen.getByRole("button", { name: /^Chỉnh sửa$/i }));
    const editDialog = screen.getByRole("dialog", { name: /Chỉnh sửa dự án/i });
    fireEvent.change(within(editDialog).getByLabelText(/Tên dự án/i), {
      target: { value: "Dự án Thực tập HK2" },
    });
    await act(async () => {
      fireEvent.click(
        within(editDialog).getByRole("button", { name: /Cập nhật dự án/i })
      );
    });
    expect(
      (screen.getByLabelText("Chọn dự án") as HTMLSelectElement).selectedOptions[0]
        .textContent
    ).toContain("Dự án Thực tập HK2");

    // Switch to Resources & GitHub tabs cleanly
    fireEvent.click(resourcesTab);
    expect(resourcesTab.getAttribute("aria-selected")).toBe("true");
    expect(
      screen.getByText(/Chưa có tài liệu tham khảo nào/i)
    ).toBeTruthy();

    fireEvent.click(githubTab);
    expect(githubTab.getAttribute("aria-selected")).toBe("true");
    expect(
      screen.getByText(/Chưa liên kết kho mã nguồn GitHub/i)
    ).toBeTruthy();

    // Save GitHub repo locally in Demo Mode
    fireEvent.change(screen.getByLabelText("Kho mã nguồn GitHub"), {
      target: { value: "octocat/hello-world" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Lưu & Tải/i }));
    });
    expect(screen.getAllByText(/octocat\/hello-world/i).length).toBeGreaterThan(0);

    // Delete the custom project via confirmation
    fireEvent.click(screen.getByRole("button", { name: /^Xóa dự án$/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Xác nhận xóa/i }));
    });

    // Falls back to original demo project with 4 open tasks and zero Firestore writes
    expect((screen.getByLabelText("Chọn dự án") as HTMLSelectElement).value).toBe(
      "demo-proj-hk2"
    );
    expect(onOpenTaskCountChange).toHaveBeenLastCalledWith(4);
    expect(syncSpies.saveProjectDoc).not.toHaveBeenCalled();
    expect(syncSpies.deleteProjectCascadeBatch).not.toHaveBeenCalled();
  });

  it("handles deep-link navigationToken for project selection, task/resource highlighting, and auto-opening modals", async () => {
    const { rerender } = render(
      <ProjectsView
        initialProjectId="demo-proj-hk2"
        initialSubTab="resources"
        initialResourceId="demo-res-2"
        navigationToken={1}
      />
    );

    const tablist = screen.getByRole("tablist", {
      name: "Khu vực quản lý dự án",
    });
    expect(
      within(tablist)
        .getByRole("tab", { name: /Tài liệu & Trích dẫn/i })
        .getAttribute("aria-selected")
    ).toBe("true");
    expect(
      screen.getByTestId("resource-card-demo-res-2").className
    ).toContain("ring-2");

    // Deep-link to task highlight
    rerender(
      <ProjectsView
        initialProjectId="demo-proj-hk2"
        initialSubTab="kanban"
        initialTaskId="demo-task-3"
        navigationToken={2}
      />
    );
    expect(
      within(tablist)
        .getByRole("tab", { name: /Bảng việc/i })
        .getAttribute("aria-selected")
    ).toBe("true");
    expect(
      screen.getByTestId("kanban-task-demo-task-3").className
    ).toContain("ring-2");

    // Deep-link pendingAction = "new-task"
    rerender(
      <ProjectsView pendingAction="new-task" navigationToken={3} />
    );
    expect(screen.getByRole("dialog", { name: /Thêm việc mới/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Đóng hộp thoại" }));

    // Deep-link pendingAction = "new-resource"
    rerender(
      <ProjectsView pendingAction="new-resource" navigationToken={4} />
    );
    expect(
      screen.getByRole("dialog", { name: /Lưu tài liệu mới/i })
    ).toBeTruthy();
  });

  it("subscribes to 3 simple collections in Live Mode without composite queries, sorts in JS, and renders independent listener errors", async () => {
    authState.isDemoMode = false;
    authState.uid = "live-user-1";

    const onOpenTaskCountChange = vi.fn();
    const { unmount } = render(
      <ProjectsView onOpenTaskCountChange={onOpenTaskCountChange} />
    );

    // Zero where / orderBy composite queries
    expect(firestoreHandlers.collectionPaths).toEqual([
      "users/live-user-1/projects",
      "users/live-user-1/projectTasks",
      "users/live-user-1/projectResources",
    ]);
    expect(firestoreHandlers.queryCalled).toBe(false);
    expect(firestoreHandlers.whereCalled).toBe(false);
    expect(firestoreHandlers.orderByCalled).toBe(false);

    // Emit out-of-order snapshots -> sorted in JS
    const pEarly = makeProject({
      id: "proj-early",
      name: "Dự án đầu tiên",
      createdAt: 100,
    });
    const pLate = makeProject({
      id: "proj-late",
      name: "Dự án thứ hai",
      createdAt: 200,
    });

    const tSecond = makeTask({
      id: "t-2",
      projectId: "proj-early",
      title: "Việc số 2",
      order: 2,
      column: "idea",
      createdAt: 50,
    });
    const tFirst = makeTask({
      id: "t-1",
      projectId: "proj-early",
      title: "Việc số 1",
      order: 1,
      column: "idea",
      createdAt: 90,
    });
    const tDone = makeTask({
      id: "t-done",
      projectId: "proj-late",
      title: "Việc đã xong",
      order: 0,
      column: "done",
      createdAt: 10,
    });

    const rOlder = makeResource({
      id: "r-old",
      projectId: "proj-early",
      title: "Tài liệu cũ",
      updatedAt: 100,
    });
    const rNewer = makeResource({
      id: "r-new",
      projectId: "proj-early",
      title: "Tài liệu mới",
      updatedAt: 500,
    });

    act(() => {
      firestoreHandlers.projectsNext?.(makeSnap([pLate, pEarly]));
      firestoreHandlers.tasksNext?.(makeSnap([tSecond, tDone, tFirst]));
      firestoreHandlers.resourcesNext?.(makeSnap([rOlder, rNewer]));
    });

    // Projects sorted by createdAt asc -> proj-early selected first
    const selector = screen.getByLabelText("Chọn dự án") as HTMLSelectElement;
    expect(selector.value).toBe("proj-early");

    // Open tasks counted across all projects (tSecond + tFirst = 2; tDone excluded)
    expect(onOpenTaskCountChange).toHaveBeenLastCalledWith(2);

    // Tasks sorted by order asc -> Việc số 1 before Việc số 2
    const ideaCol = screen.getByTestId("kanban-col-idea");
    const headings = within(ideaCol)
      .getAllByRole("heading", { level: 4 })
      .map((el) => el.textContent);
    expect(headings).toEqual(["Việc số 1", "Việc số 2"]);

    // Resources sorted by updatedAt desc -> Tài liệu mới before Tài liệu cũ
    fireEvent.click(
      screen.getByRole("tab", { name: /Tài liệu & Trích dẫn/i })
    );
    const resHeadings = screen
      .getAllByRole("heading", { level: 3 })
      .map((el) => el.textContent);
    expect(resHeadings).toEqual(["Tài liệu mới", "Tài liệu cũ"]);

    // Independent error state on a single listener surfaces alert without crashing
    act(() => {
      firestoreHandlers.resourcesError?.(new Error("permission-denied"));
    });
    const alerts = screen.getAllByRole("alert");
    expect(alerts.length).toBeGreaterThan(0);
    expect(alerts[0].textContent).not.toMatch(BANNED_UI_JARGON_REGEX);
    expect(screen.getByLabelText("Chọn dự án")).toBeTruthy();

    // Unmount cleans up all 3 listeners
    unmount();
    expect(firestoreHandlers.unsubProjects).toHaveBeenCalledTimes(1);
    expect(firestoreHandlers.unsubTasks).toHaveBeenCalledTimes(1);
    expect(firestoreHandlers.unsubResources).toHaveBeenCalledTimes(1);
  });

  it("shows user-configurable onboarding form when live user has 0 projects, saves custom name and optional deadline + 7 milestones, and wires Live Mode sync mutations", async () => {
    authState.isDemoMode = false;
    authState.uid = "live-user-2";

    render(<ProjectsView />);

    act(() => {
      firestoreHandlers.projectsNext?.(makeSnap([]));
      firestoreHandlers.tasksNext?.(makeSnap([]));
      firestoreHandlers.resourcesNext?.(makeSnap([]));
    });

    expect(screen.getByText("Chưa có đồ án cá nhân nào")).toBeTruthy();

    // Submitting blank name shows friendly validation error instead of creating hardcoded HK2 project
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /^Tạo đồ án cá nhân$/i })
      );
    });
    expect(syncSpies.saveProjectDoc).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("nhập tên đồ án");

    // User sets their own name and leaves deadline blank (optional)
    fireEvent.change(screen.getByLabelText(/Tên đồ án cá nhân/i), {
      target: { value: "Ứng dụng quản lý học tập cá nhân" },
    });
    const seedCheckbox = screen.getByLabelText(
      /Tạo sẵn 7 mốc đồ án gợi ý/i
    ) as HTMLInputElement;
    fireEvent.click(seedCheckbox);
    expect(seedCheckbox.checked).toBe(true);

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /^Tạo đồ án cá nhân$/i })
      );
    });

    expect(syncSpies.saveProjectDoc).toHaveBeenCalledTimes(1);
    expect(syncSpies.seedProjectTasksBatch).toHaveBeenCalledTimes(1);
    const createdProj = syncSpies.saveProjectDoc.mock.calls[0][1] as ProjectDoc;
    expect(createdProj.name).toBe("Ứng dụng quản lý học tập cá nhân");
    expect(createdProj.targetDate).toBeNull();
    const seededTasks = syncSpies.seedProjectTasksBatch.mock
      .calls[0][1] as ProjectTaskDoc[];
    expect(seededTasks).toHaveLength(7);

    // Simulate snapshot arrival for created project
    act(() => {
      firestoreHandlers.projectsNext?.(makeSnap([createdProj]));
      firestoreHandlers.tasksNext?.(makeSnap(seededTasks));
    });

    // Move first task -> calls saveProjectTaskWithCalendar
    const firstTask = seededTasks[0];
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", {
          name: `Chuyển ${firstTask.title} sang Đang làm`,
        })
      );
    });
    expect(syncSpies.saveProjectTaskWithCalendar).toHaveBeenCalledTimes(1);

    // Delete project -> calls deleteProjectCascadeBatch
    fireEvent.click(screen.getByRole("button", { name: /^Xóa dự án$/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Xác nhận xóa/i }));
    });
    expect(syncSpies.deleteProjectCascadeBatch).toHaveBeenCalledWith(
      "live-user-2",
      createdProj.id,
      expect.any(Array),
      expect.any(Array)
    );
  });

  it("surfaces friendly Vietnamese alert when Live Mode project save or delete fails", async () => {
    authState.isDemoMode = false;
    authState.uid = "live-user-err";

    render(<ProjectsView />);

    const proj = makeProject({ id: "p-err", name: "Dự án kiểm thử lỗi" });
    act(() => {
      firestoreHandlers.projectsNext?.(makeSnap([proj]));
      firestoreHandlers.tasksNext?.(makeSnap([]));
      firestoreHandlers.resourcesNext?.(makeSnap([]));
    });

    syncSpies.deleteProjectCascadeBatch.mockRejectedValueOnce(
      new Error("Firestore unavailable")
    );

    fireEvent.click(screen.getByRole("button", { name: /^Xóa dự án$/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Xác nhận xóa/i }));
    });

    const alert = screen.getByRole("alert");
    expect(alert.textContent).not.toMatch(BANNED_UI_JARGON_REGEX);
    expect(alert.textContent).toContain("Không thể xóa dự án");

    // Real Firebase Web SDK English permission error must also be masked to Vietnamese fallback
    const sdkPermErr = Object.assign(
      new Error("Missing or insufficient permissions."),
      {
        name: "FirebaseError",
        code: "permission-denied",
      }
    );
    syncSpies.deleteProjectCascadeBatch.mockRejectedValueOnce(sdkPermErr);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Xác nhận xóa/i }));
    });
    const sdkAlert = screen.getByRole("alert");
    expect(sdkAlert.textContent).not.toMatch(
      /Missing or insufficient permissions/i
    );
    expect(sdkAlert.textContent).toContain("Không thể xóa dự án");

    // Even plain Error("Missing or insufficient permissions.") without code/FirebaseError name is masked
    syncSpies.saveProjectDoc.mockRejectedValueOnce(
      new Error("Missing or insufficient permissions.")
    );
    fireEvent.click(screen.getByRole("button", { name: /\+ Dự án mới/i }));
    const createDialog = screen.getByRole("dialog", { name: /Tạo dự án mới/i });
    fireEvent.change(within(createDialog).getByLabelText(/Tên dự án/i), {
      target: { value: "Dự án kiểm thử quyền" },
    });
    await act(async () => {
      fireEvent.click(
        within(createDialog).getByRole("button", { name: /^Tạo dự án$/i })
      );
    });
    const modalAlert = within(createDialog).getByRole("alert");
    expect(modalAlert.textContent).not.toMatch(
      /Missing or insufficient permissions/i
    );
    expect(modalAlert.textContent).toContain("Không thể lưu thông tin dự án");
  });

  it("re-opens new-task modal cleanly via deep-link after closing modal and switching projects", () => {
    authState.isDemoMode = false;
    authState.uid = "live-user-repeat-new-task";

    const { rerender } = render(
      <ProjectsView pendingAction="new-task" navigationToken={1} />
    );

    const p1 = makeProject({ id: "proj-a", name: "Dự án A", createdAt: 100 });
    const p2 = makeProject({ id: "proj-b", name: "Dự án B", createdAt: 200 });

    act(() => {
      firestoreHandlers.projectsNext?.(makeSnap([p1, p2]));
      firestoreHandlers.tasksNext?.(makeSnap([]));
      firestoreHandlers.resourcesNext?.(makeSnap([]));
    });

    expect(screen.getByRole("dialog", { name: /Thêm việc mới/i })).toBeTruthy();

    // Close modal, switch project, and trigger "new-task" again
    fireEvent.click(screen.getByRole("button", { name: "Đóng hộp thoại" }));
    expect(
      screen.queryByRole("dialog", { name: /Thêm việc mới/i })
    ).toBeNull();

    const selector = screen.getByLabelText("Chọn dự án") as HTMLSelectElement;
    fireEvent.change(selector, { target: { value: "proj-b" } });
    expect(selector.value).toBe("proj-b");

    rerender(<ProjectsView pendingAction="new-task" navigationToken={2} />);
    expect(screen.getByRole("dialog", { name: /Thêm việc mới/i })).toBeTruthy();
  });

  it("opens creation modals immediately on fresh mount in Demo Mode for pendingAction new-task and new-resource, and wires tabpanel accessibility", () => {
    render(<ProjectsView pendingAction="new-task" navigationToken={1} />);

    // Sub-tabs and active tabpanel share matching ARIA linkage
    const tablist = screen.getByRole("tablist", {
      name: "Khu vực quản lý dự án",
    });
    const kanbanTab = within(tablist).getByRole("tab", { name: /Bảng việc/i });
    const tabpanel = screen.getByRole("tabpanel");
    expect(kanbanTab.id).toBeTruthy();
    expect(kanbanTab.getAttribute("aria-controls")).toBe(tabpanel.id);
    expect(tabpanel.getAttribute("aria-labelledby")).toBe(kanbanTab.id);

    // Fresh-mounted Demo Mode opens task creation modal immediately
    expect(screen.getByRole("dialog", { name: /Thêm việc mới/i })).toBeTruthy();

    cleanup();
    render(<ProjectsView pendingAction="new-resource" navigationToken={1} />);
    expect(
      screen.getByRole("dialog", { name: /Lưu tài liệu mới/i })
    ).toBeTruthy();
  });

  it("preserves non-first initialProjectId and pendingAction across asynchronous Live Mode snapshots", () => {
    authState.isDemoMode = false;
    authState.uid = "live-user-deeplink";

    render(
      <ProjectsView
        initialProjectId="proj-second"
        pendingAction="new-task"
        navigationToken={1}
      />
    );

    const p1 = makeProject({
      id: "proj-first",
      name: "Dự án thứ nhất",
      createdAt: 100,
    });
    const p2 = makeProject({
      id: "proj-second",
      name: "Dự án thứ hai",
      createdAt: 200,
    });

    act(() => {
      firestoreHandlers.projectsNext?.(makeSnap([p1, p2]));
      firestoreHandlers.tasksNext?.(makeSnap([]));
      firestoreHandlers.resourcesNext?.(makeSnap([]));
    });

    const selector = screen.getByLabelText("Chọn dự án") as HTMLSelectElement;
    expect(selector.value).toBe("proj-second");
    expect(screen.getByRole("dialog", { name: /Thêm việc mới/i })).toBeTruthy();
  });

  it("closes create modal after saveProjectDoc succeeds even if seedProjectTasksBatch fails, preventing duplicate project creation", async () => {
    authState.isDemoMode = false;
    authState.uid = "live-user-partial";

    render(<ProjectsView />);

    const existing = makeProject({ id: "proj-existing", name: "Dự án hiện có" });
    act(() => {
      firestoreHandlers.projectsNext?.(makeSnap([existing]));
      firestoreHandlers.tasksNext?.(makeSnap([]));
      firestoreHandlers.resourcesNext?.(makeSnap([]));
    });

    syncSpies.seedProjectTasksBatch.mockRejectedValueOnce(
      new Error("Firestore unavailable")
    );

    fireEvent.click(screen.getByRole("button", { name: /\+ Dự án mới/i }));
    const createDialog = screen.getByRole("dialog", { name: /Tạo dự án mới/i });
    fireEvent.change(within(createDialog).getByLabelText(/Tên dự án/i), {
      target: { value: "Dự án Mới Đã Lưu" },
    });
    fireEvent.click(
      within(createDialog).getByLabelText(/Nạp sẵn 7 mốc đồ án gợi ý/i)
    );

    await act(async () => {
      fireEvent.click(
        within(createDialog).getByRole("button", { name: /^Tạo dự án$/i })
      );
    });

    // saveProjectDoc ran once and modal closed so user cannot resubmit a duplicate project
    expect(syncSpies.saveProjectDoc).toHaveBeenCalledTimes(1);
    expect(syncSpies.seedProjectTasksBatch).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole("dialog", { name: /Tạo dự án mới/i })
    ).toBeNull();

    // Clear Vietnamese partial-failure alert surfaced
    const alert = screen.getByRole("alert");
    expect(alert.textContent).not.toMatch(BANNED_UI_JARGON_REGEX);
    expect(alert.textContent).toContain("Nạp 7 mốc đồ án gợi ý");
  });
});
