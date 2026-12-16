import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectDoc, ProjectTaskDoc } from "@/types/domain";
import { ProjectKanbanPanel } from "./project-kanban-panel";

const BANNED_UI_JARGON_REGEX =
  /\b(firestore|firebase|api|sdk|vercel|render|json|zod)\b/i;

const sampleProject: ProjectDoc = {
  id: "proj-hk2",
  name: "Đồ án HK2",
  description: "Quản lý tiến độ đồ án chuyên ngành.",
  courseCode: "HK2 · CNTT",
  githubRepo: "trannamkhanh/WebCaNhan",
  targetDate: null,
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
};

function makeTasks(): ProjectTaskDoc[] {
  const now = Date.now();
  const dayMs = 86_400_000;
  return [
    {
      id: "task-idea",
      projectId: "proj-hk2",
      title: "Chốt phạm vi tính năng",
      description: "Liệt kê ca sử dụng cốt lõi cho báo cáo.",
      column: "idea",
      priority: "high",
      stage: "Đề tài",
      dueAt: now + 5 * dayMs,
      syncToCalendar: false,
      linkedEventId: null,
      order: 0,
      createdAt: now - 5 * dayMs,
      updatedAt: now - 5 * dayMs,
    },
    {
      id: "task-progress-overdue",
      projectId: "proj-hk2",
      title: "Thiết kế bảng Kanban",
      description: "Hoàn thiện giao diện di động và bộ lọc.",
      column: "in_progress",
      priority: "medium",
      stage: "MVP",
      dueAt: now - 2 * dayMs,
      syncToCalendar: true,
      linkedEventId: "proj_task-progress-overdue",
      order: 1,
      createdAt: now - 4 * dayMs,
      updatedAt: now - 3 * dayMs,
    },
    {
      id: "task-review",
      projectId: "proj-hk2",
      title: "Kiểm thử luồng đồng bộ",
      description: "Kiểm tra các trường hợp biên.",
      column: "review",
      priority: "low",
      stage: "Kiểm thử",
      dueAt: null,
      syncToCalendar: false,
      linkedEventId: null,
      order: 2,
      createdAt: now - 2 * dayMs,
      updatedAt: now - 2 * dayMs,
    },
    {
      id: "task-done-past",
      projectId: "proj-hk2",
      title: "Nộp đề cương chi tiết",
      description: "Đã hoàn tất và giảng viên duyệt.",
      column: "done",
      priority: "high",
      stage: "Đề cương",
      dueAt: now - 4 * dayMs, // past due date, but column is done so not overdue
      syncToCalendar: true,
      linkedEventId: "proj_task-done-past",
      order: 3,
      createdAt: now - 6 * dayMs,
      updatedAt: now - 1 * dayMs,
    },
  ];
}

describe("ProjectKanbanPanel", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders progress summary, 4 columns, task badges, overdue status, highlight ring, and zero jargon", () => {
    const tasks = makeTasks();
    const { container } = render(
      <ProjectKanbanPanel
        project={sampleProject}
        tasks={tasks}
        onSaveTask={vi.fn()}
        onMoveTask={vi.fn()}
        onDeleteTask={vi.fn()}
        onSeedTemplate={vi.fn()}
        highlightTaskId="task-review"
      />
    );

    expect(container.textContent).not.toMatch(BANNED_UI_JARGON_REGEX);
    expect(screen.getByText(/1\s*\/\s*4\s*hoàn thành/i)).toBeTruthy();

    const progressbar = screen.getByRole("progressbar");
    expect(progressbar.getAttribute("aria-valuenow")).toBe("25");

    // All 4 columns render
    expect(screen.getByTestId("kanban-col-idea")).toBeTruthy();
    expect(screen.getByTestId("kanban-col-in_progress")).toBeTruthy();
    expect(screen.getByTestId("kanban-col-review")).toBeTruthy();
    expect(screen.getByTestId("kanban-col-done")).toBeTruthy();

    // Verify task badges & overdue highlight strictly on non-done overdue task
    const overdueCard = screen.getByTestId("kanban-task-task-progress-overdue");
    expect(within(overdueCard).getByText("Đã gắn Lịch")).toBeTruthy();
    const overdueBadge = overdueCard.querySelector('[data-overdue="true"]');
    expect(overdueBadge).not.toBeNull();
    expect((overdueBadge as HTMLElement).style.color).toContain("var(--status-err)");

    const doneCard = screen.getByTestId("kanban-task-task-done-past");
    expect(doneCard.querySelector('[data-overdue="true"]')).toBeNull();

    // Highlight ring on highlighted task
    const highlightedCard = screen.getByTestId("kanban-task-task-review");
    expect(highlightedCard.className).toContain("ring-2");
    expect(highlightedCard.className).toContain("ring-[var(--text)]");

    // Verify zero nested interactive buttons
    const allInteractive = container.querySelectorAll('button, [role="button"]');
    for (const el of allInteractive) {
      expect(el.parentElement?.closest('button, [role="button"]')).toBeNull();
    }
  });

  it("supports mobile column filter pills with counts and toggles focused column visibility", () => {
    const tasks = makeTasks();
    render(
      <ProjectKanbanPanel
        project={sampleProject}
        tasks={tasks}
        onSaveTask={vi.fn()}
        onMoveTask={vi.fn()}
        onDeleteTask={vi.fn()}
        onSeedTemplate={vi.fn()}
      />
    );

    const filterGroup = screen.getByRole("group", {
      name: /Lọc theo cột trạng thái/i,
    });
    expect(filterGroup.className).toContain("no-scrollbar");
    expect(filterGroup.className).toContain("overflow-x-auto");
    expect(filterGroup.className).toContain("lg:hidden");

    const allBtn = within(filterGroup).getByRole("button", { name: /Tất cả/i });
    const inProgressBtn = within(filterGroup).getByRole("button", {
      name: /Đang làm/i,
    });

    expect(allBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(inProgressBtn);
    expect(inProgressBtn.getAttribute("aria-pressed")).toBe("true");
    expect(allBtn.getAttribute("aria-pressed")).toBe("false");

    expect(screen.getByTestId("kanban-col-idea").className).toContain("hidden");
    expect(screen.getByTestId("kanban-col-idea").className).toContain("lg:flex");
    expect(screen.getByTestId("kanban-col-in_progress").className).not.toContain(
      "hidden"
    );
  });

  it("triggers 1-click HK2 milestone template seeding and surfaces error alert on rejection", async () => {
    const onSeedTemplate = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(undefined);

    render(
      <ProjectKanbanPanel
        project={sampleProject}
        tasks={[]}
        onSaveTask={vi.fn()}
        onMoveTask={vi.fn()}
        onDeleteTask={vi.fn()}
        onSeedTemplate={onSeedTemplate}
      />
    );

    const seedBtn = screen.getByRole("button", {
      name: /Nạp 7 mốc đồ án gợi ý/i,
    });

    await act(async () => {
      fireEvent.click(seedBtn);
    });
    expect(onSeedTemplate).toHaveBeenCalledTimes(1);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).not.toMatch(BANNED_UI_JARGON_REGEX);
    expect(alert.textContent?.trim().length).toBeGreaterThan(0);

    await act(async () => {
      fireEvent.click(seedBtn);
    });
    expect(onSeedTemplate).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("creates and edits tasks via mobile bottom-sheet modal with due date & calendar sync toggle, preset stage chips, and Escape close", async () => {
    const onSaveTask = vi
      .fn<(task: ProjectTaskDoc, prevLinkedEventId: string | null) => Promise<void>>()
      .mockResolvedValue(undefined);
    const tasks = makeTasks();

    const { rerender } = render(
      <ProjectKanbanPanel
        project={sampleProject}
        tasks={tasks}
        onSaveTask={onSaveTask}
        onMoveTask={vi.fn()}
        onDeleteTask={vi.fn()}
        onSeedTemplate={vi.fn()}
        autoOpenCreateToken={0}
      />
    );

    // Open create modal
    fireEvent.click(screen.getByRole("button", { name: /Thêm việc/i }));
    const dialog = screen.getByRole("dialog", { name: /Thêm việc mới/i });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.className).toContain("pb-safe");

    // Submitting with empty title shows Vietnamese error and blocks save
    fireEvent.click(within(dialog).getByRole("button", { name: /Lưu công việc/i }));
    expect(within(dialog).getByRole("alert").textContent).toMatch(/tiêu đề/i);
    expect(onSaveTask).not.toHaveBeenCalled();

    // Sync checkbox disabled until due date is chosen
    const syncCheckbox = within(dialog).getByLabelText(
      /Đồng bộ hạn sang Lịch/i
    ) as HTMLInputElement;
    expect(syncCheckbox.disabled).toBe(true);

    // Fill fields
    fireEvent.change(within(dialog).getByLabelText(/Tiêu đề/i), {
      target: { value: "Hoàn thiện báo cáo giữa kỳ" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Mô tả/i), {
      target: { value: "Tổng hợp sơ đồ kiến trúc và kết quả kiểm thử." },
    });
    fireEvent.change(within(dialog).getByLabelText(/Cột trạng thái/i), {
      target: { value: "in_progress" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Độ ưu tiên/i), {
      target: { value: "high" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Báo cáo" }));
    fireEvent.change(within(dialog).getByLabelText(/Hạn hoàn thành/i), {
      target: { value: "2026-12-28" },
    });

    expect(syncCheckbox.disabled).toBe(false);
    fireEvent.click(syncCheckbox);
    expect(syncCheckbox.checked).toBe(true);

    await act(async () => {
      fireEvent.click(
        within(dialog).getByRole("button", { name: /Lưu công việc/i })
      );
    });

    expect(onSaveTask).toHaveBeenCalledTimes(1);
    const [createdTask, prevLinkedId] = onSaveTask.mock.calls[0];
    expect(prevLinkedId).toBeNull();
    expect(createdTask.projectId).toBe("proj-hk2");
    expect(createdTask.title).toBe("Hoàn thiện báo cáo giữa kỳ");
    expect(createdTask.column).toBe("in_progress");
    expect(createdTask.priority).toBe("high");
    expect(createdTask.stage).toBe("Báo cáo");
    expect(createdTask.dueAt).toBe(new Date(2026, 11, 28, 0, 0, 0, 0).getTime());
    expect(createdTask.syncToCalendar).toBe(true);
    expect(createdTask.linkedEventId).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();

    // Edit existing synced task and turn off sync
    const targetCard = screen.getByTestId("kanban-task-task-progress-overdue");
    fireEvent.click(
      within(targetCard).getByRole("button", { name: /Chỉnh sửa/i })
    );
    const editDialog = screen.getByRole("dialog", {
      name: /Chỉnh sửa công việc/i,
    });
    const editSyncCheckbox = within(editDialog).getByLabelText(
      /Đồng bộ hạn sang Lịch/i
    ) as HTMLInputElement;
    expect(editSyncCheckbox.checked).toBe(true);
    fireEvent.click(editSyncCheckbox);

    await act(async () => {
      fireEvent.click(
        within(editDialog).getByRole("button", { name: /Cập nhật công việc/i })
      );
    });

    expect(onSaveTask).toHaveBeenCalledTimes(2);
    const [editedTask, editedPrevLinked] = onSaveTask.mock.calls[1];
    expect(editedTask.id).toBe("task-progress-overdue");
    expect(editedPrevLinked).toBe("proj_task-progress-overdue");
    expect(editedTask.syncToCalendar).toBe(false);

    // autoOpenCreateToken increment opens modal, Escape closes it, 0->1 reset re-opens it
    rerender(
      <ProjectKanbanPanel
        project={sampleProject}
        tasks={tasks}
        onSaveTask={onSaveTask}
        onMoveTask={vi.fn()}
        onDeleteTask={vi.fn()}
        onSeedTemplate={vi.fn()}
        autoOpenCreateToken={1}
      />
    );
    expect(screen.getByRole("dialog", { name: /Thêm việc mới/i })).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    rerender(
      <ProjectKanbanPanel
        project={sampleProject}
        tasks={tasks}
        onSaveTask={onSaveTask}
        onMoveTask={vi.fn()}
        onDeleteTask={vi.fn()}
        onSeedTemplate={vi.fn()}
        autoOpenCreateToken={0}
      />
    );
    rerender(
      <ProjectKanbanPanel
        project={sampleProject}
        tasks={tasks}
        onSaveTask={onSaveTask}
        onMoveTask={vi.fn()}
        onDeleteTask={vi.fn()}
        onSeedTemplate={vi.fn()}
        autoOpenCreateToken={1}
      />
    );
    expect(screen.getByRole("dialog", { name: /Thêm việc mới/i })).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
  });

  it("supports 1-tap column move controls, drag-and-drop, delete, and surfaces async mutation errors", async () => {
    const onMoveTask = vi
      .fn<(task: ProjectTaskDoc, col: ProjectTaskDoc["column"]) => Promise<void>>()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("permission-denied"));
    const onDeleteTask = vi.fn(async () => {});
    const tasks = makeTasks();

    render(
      <ProjectKanbanPanel
        project={sampleProject}
        tasks={tasks}
        onSaveTask={vi.fn()}
        onMoveTask={onMoveTask}
        onDeleteTask={onDeleteTask}
        onSeedTemplate={vi.fn()}
      />
    );

    // 1-tap select move
    const selectControl = screen.getByLabelText(
      /Chuyển cột cho Chốt phạm vi tính năng/i
    );
    await act(async () => {
      fireEvent.change(selectControl, { target: { value: "review" } });
    });
    expect(onMoveTask).toHaveBeenNthCalledWith(1, tasks[0], "review");

    // HTML5 Drag & Drop fallback
    const card = screen.getByTestId("kanban-task-task-review");
    const doneCol = screen.getByTestId("kanban-col-done");
    const dataStore: Record<string, string> = {};
    const mockDataTransfer = {
      setData: (type: string, val: string) => {
        dataStore[type] = val;
      },
      getData: (type: string) => dataStore[type] ?? "",
      effectAllowed: "move",
      dropEffect: "move",
    };

    fireEvent.dragStart(card, { dataTransfer: mockDataTransfer });
    fireEvent.dragOver(doneCol, { dataTransfer: mockDataTransfer });
    await act(async () => {
      fireEvent.drop(doneCol, { dataTransfer: mockDataTransfer });
    });
    expect(onMoveTask).toHaveBeenNthCalledWith(2, tasks[2], "done");

    // Next-column 1-tap button failure surfaces friendly Vietnamese alert without jargon
    const ideaCard = screen.getByTestId("kanban-task-task-idea");
    const nextBtn = within(ideaCard).getByRole("button", {
      name: /Chuyển .* sang Đang làm/i,
    });
    await act(async () => {
      fireEvent.click(nextBtn);
    });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).not.toMatch(BANNED_UI_JARGON_REGEX);
    expect(alert.textContent).toMatch(/không thể/i);

    // Delete task from card
    await act(async () => {
      fireEvent.click(
        within(ideaCard).getByRole("button", { name: /Xóa/i })
      );
    });
    expect(onDeleteTask).toHaveBeenCalledWith(tasks[0]);

    // Masks Firebase SDK English permission error to Vietnamese fallback
    onMoveTask.mockRejectedValueOnce(
      new Error("Missing or insufficient permissions.")
    );
    await act(async () => {
      fireEvent.click(nextBtn);
    });
    const sdkAlert = screen.getByRole("alert");
    expect(sdkAlert.textContent).not.toMatch(
      /Missing or insufficient permissions/i
    );
    expect(sdkAlert.textContent).toContain("Không thể chuyển cột công việc");
  });

  it("scrolls async-hydrated highlighted task once when mounted without re-scrolling on edits", () => {
    const scrollIntoViewMock = vi.fn();
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoViewMock;

    try {
      const tasks = makeTasks();
      const { rerender } = render(
        <ProjectKanbanPanel
          project={sampleProject}
          tasks={[]}
          onSaveTask={vi.fn()}
          onMoveTask={vi.fn()}
          onDeleteTask={vi.fn()}
          onSeedTemplate={vi.fn()}
          highlightTaskId="task-review"
        />
      );
      expect(scrollIntoViewMock).not.toHaveBeenCalled();

      rerender(
        <ProjectKanbanPanel
          project={sampleProject}
          tasks={tasks}
          onSaveTask={vi.fn()}
          onMoveTask={vi.fn()}
          onDeleteTask={vi.fn()}
          onSeedTemplate={vi.fn()}
          highlightTaskId="task-review"
        />
      );
      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);

      rerender(
        <ProjectKanbanPanel
          project={sampleProject}
          tasks={tasks.map((t) =>
            t.id === "task-review" ? { ...t, title: "Updated title" } : t
          )}
          onSaveTask={vi.fn()}
          onMoveTask={vi.fn()}
          onDeleteTask={vi.fn()}
          onSeedTemplate={vi.fn()}
          highlightTaskId="task-review"
        />
      );
      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    }
  });
});
