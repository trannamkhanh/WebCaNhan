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
import { formatCitations } from "@/lib/projects/helpers";
import type { ProjectDoc, ProjectResourceDoc } from "@/types/domain";
import { ProjectResourcesPanel } from "./project-resources-panel";

const BANNED_UI_JARGON_REGEX =
  /\b(firestore|firebase|api|sdk|vercel|render|json|zod)\b/i;

const sampleProject: ProjectDoc = {
  id: "proj-hk2",
  name: "Đồ án HK2",
  description: "Quản lý đồ án chuyên ngành.",
  courseCode: "HK2 · CNTT",
  githubRepo: "trannamkhanh/WebCaNhan",
  targetDate: null,
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
};

function makeResources(): ProjectResourceDoc[] {
  return [
    {
      id: "res-paper-1",
      projectId: "proj-hk2",
      title: "Optimizing Spaced Repetition Intervals",
      url: "https://arxiv.org/abs/2206.03457",
      kind: "paper",
      authors: "Tabibian et al.",
      year: "2022",
      tags: ["SRS", "Học tập"],
      takeaway:
        "Cơ sở lựa chọn mốc ôn tập tăng dần theo độ thành thạo cho thẻ ghi nhớ.",
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
    },
    {
      id: "res-docs-2",
      projectId: "proj-hk2",
      title: "Next.js App Router Architecture Guide",
      url: "https://www.nextjs.org/docs/app",
      kind: "docs",
      authors: "Vercel Docs Team",
      year: "2025",
      tags: ["Next.js", "Router"],
      takeaway: "Tham khảo tổ chức bố cục và phân trang cho ứng dụng web.",
      createdAt: 1_700_000_010_000,
      updatedAt: 1_700_000_010_000,
    },
    {
      id: "res-lib-3",
      projectId: "proj-hk2",
      title: "Lucide React Icon Library",
      url: "https://lucide.dev/icons",
      kind: "library",
      authors: "Lucide Contributors",
      year: null,
      tags: ["Icons", "UI"],
      takeaway: "Bộ biểu tượng nét mảnh 1.7 cho giao diện đơn sắc.",
      createdAt: 1_700_000_020_000,
      updatedAt: 1_700_000_020_000,
    },
  ];
}

function setClipboardMock(
  impl: { writeText: (text: string) => Promise<void> } | undefined
): void {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: impl,
  });
}

describe("ProjectResourcesPanel", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders toolbar, kind filter pills with counts, responsive resource cards, highlight ring, and zero jargon", () => {
    const resources = makeResources();
    const { container } = render(
      <ProjectResourcesPanel
        project={sampleProject}
        resources={resources}
        onSaveResource={vi.fn()}
        onDeleteResource={vi.fn()}
        highlightResourceId="res-docs-2"
      />
    );

    // Search input uses mobile-safe typography
    const searchInput = screen.getByPlaceholderText(
      "Tìm tiêu đề, tác giả, thẻ hoặc ghi chú..."
    );
    expect(searchInput.className).toContain("text-base");
    expect(searchInput.className).toContain("sm:text-sm");

    // Primary and export buttons
    expect(
      screen.getByRole("button", { name: /Lưu tài liệu/i })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Sao chép IEEE/i })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Sao chép APA/i })
    ).toBeTruthy();

    // Kind pill rail classes and counts
    const filterGroup = screen.getByRole("group", {
      name: /Lọc theo loại tài liệu/i,
    });
    expect(filterGroup.className).toContain("no-scrollbar");
    expect(filterGroup.className).toContain("overflow-x-auto");
    expect(
      within(filterGroup).getByRole("button", { name: /Tất cả/i }).textContent
    ).toContain("3");
    expect(
      within(filterGroup).getByRole("button", { name: /Bài báo/i }).textContent
    ).toContain("1");
    expect(
      within(filterGroup).getByRole("button", { name: /Tài liệu kỹ thuật/i })
        .textContent
    ).toContain("1");
    expect(
      within(filterGroup).getByRole("button", {
        name: /Thư viện \/ Mã nguồn/i,
      }).textContent
    ).toContain("1");
    expect(
      within(filterGroup).getByRole("button", { name: /Mẫu thiết kế/i })
        .textContent
    ).toContain("0");
    expect(
      within(filterGroup).getByRole("button", { name: /Khác/i }).textContent
    ).toContain("0");

    // Cards content, external link safety, domain badge, highlight ring
    const paperCard = screen.getByTestId("resource-card-res-paper-1");
    const paperLink = within(paperCard).getByRole("link", {
      name: /Optimizing Spaced Repetition Intervals/i,
    });
    expect(paperLink.getAttribute("href")).toBe(
      "https://arxiv.org/abs/2206.03457"
    );
    expect(paperLink.getAttribute("target")).toBe("_blank");
    expect(paperLink.getAttribute("rel")).toBe("noopener noreferrer");
    expect(within(paperCard).getByText("arxiv.org")).toBeTruthy();
    expect(within(paperCard).getByText("Tabibian et al.")).toBeTruthy();
    expect(within(paperCard).getByText("2022")).toBeTruthy();
    expect(within(paperCard).getByText("#SRS")).toBeTruthy();
    expect(within(paperCard).getByText("#Học tập")).toBeTruthy();

    const docsCard = screen.getByTestId("resource-card-res-docs-2");
    expect(docsCard.className).toContain("ring-2");
    expect(docsCard.className).toContain("ring-[var(--text)]");
    expect(within(docsCard).getByText("nextjs.org")).toBeTruthy();

    // Ensure zero banned jargon and zero nested interactive elements
    expect(container.textContent).not.toMatch(BANNED_UI_JARGON_REGEX);
    const allInteractive = container.querySelectorAll(
      'button, a, [role="button"]'
    );
    for (const el of allInteractive) {
      expect(
        el.parentElement?.closest('button, a, [role="button"]')
      ).toBeNull();
    }
  });

  it("filters by kind and search query and disables export buttons when filtered list is empty", () => {
    const resources = makeResources();
    render(
      <ProjectResourcesPanel
        project={sampleProject}
        resources={resources}
        onSaveResource={vi.fn()}
        onDeleteResource={vi.fn()}
      />
    );

    const filterGroup = screen.getByRole("group", {
      name: /Lọc theo loại tài liệu/i,
    });
    fireEvent.click(
      within(filterGroup).getByRole("button", { name: /Bài báo/i })
    );
    expect(screen.getByTestId("resource-card-res-paper-1")).toBeTruthy();
    expect(screen.queryByTestId("resource-card-res-docs-2")).toBeNull();

    // Search within all kinds
    fireEvent.click(
      within(filterGroup).getByRole("button", { name: /Tất cả/i })
    );
    const searchInput = screen.getByPlaceholderText(
      "Tìm tiêu đề, tác giả, thẻ hoặc ghi chú..."
    );
    fireEvent.change(searchInput, { target: { value: "thành thạo" } });
    expect(screen.getByTestId("resource-card-res-paper-1")).toBeTruthy();
    expect(screen.queryByTestId("resource-card-res-lib-3")).toBeNull();

    // No match disables IEEE/APA export
    fireEvent.change(searchInput, { target: { value: "khong-ton-tai-xyz" } });
    const ieeeBtn = screen.getByRole("button", {
      name: /Sao chép IEEE/i,
    }) as HTMLButtonElement;
    const apaBtn = screen.getByRole("button", {
      name: /Sao chép APA/i,
    }) as HTMLButtonElement;
    expect(ieeeBtn.disabled).toBe(true);
    expect(apaBtn.disabled).toBe(true);
  });

  it("exports IEEE/APA citations for filtered resources and handles single-item copy + timer cleanup", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboardMock({ writeText });

    const resources = makeResources();
    const { unmount } = render(
      <ProjectResourcesPanel
        project={sampleProject}
        resources={resources}
        onSaveResource={vi.fn()}
        onDeleteResource={vi.fn()}
      />
    );

    // Filter to docs only, then export APA
    const filterGroup = screen.getByRole("group", {
      name: /Lọc theo loại tài liệu/i,
    });
    fireEvent.click(
      within(filterGroup).getByRole("button", { name: /Tài liệu kỹ thuật/i })
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Sao chép APA/i }));
    });
    expect(writeText).toHaveBeenCalledWith(
      formatCitations([resources[1]], "apa")
    );
    expect(screen.getByText("Đã sao chép APA")).toBeTruthy();

    // Switch back to Tất cả and export IEEE
    fireEvent.click(
      within(filterGroup).getByRole("button", { name: /Tất cả/i })
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Sao chép IEEE/i }));
    });
    expect(writeText).toHaveBeenLastCalledWith(
      formatCitations(resources, "ieee")
    );
    expect(screen.getByText("Đã sao chép IEEE")).toBeTruthy();

    // Per-item copy
    const libCard = screen.getByTestId("resource-card-res-lib-3");
    await act(async () => {
      fireEvent.click(
        within(libCard).getByRole("button", { name: /Chép IEEE/i })
      );
    });
    expect(writeText).toHaveBeenLastCalledWith(
      formatCitations([resources[2]], "ieee")
    );

    // Unmount with active timers should not throw or leak
    unmount();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
  });

  it("surfaces Vietnamese fallback error notice when clipboard API is unavailable or rejects", async () => {
    setClipboardMock(undefined);
    const resources = makeResources();

    render(
      <ProjectResourcesPanel
        project={sampleProject}
        resources={[resources[0]]}
        onSaveResource={vi.fn()}
        onDeleteResource={vi.fn()}
      />
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Sao chép IEEE/i }));
    });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).not.toMatch(BANNED_UI_JARGON_REGEX);
    expect(alert.textContent).toMatch(/sao chép/i);
    expect(
      screen.getByDisplayValue(formatCitations([resources[0]], "ieee"))
    ).toBeTruthy();

    // Rejection path
    setClipboardMock({
      writeText: vi.fn().mockRejectedValue(new Error("Denied")),
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Sao chép APA/i }));
    });
    expect(screen.getByRole("alert").textContent).not.toMatch(
      BANNED_UI_JARGON_REGEX
    );
    expect(
      screen.getByDisplayValue(formatCitations([resources[0]], "apa"))
    ).toBeTruthy();
  });

  it("validates http/https URLs strictly, parses <= 8 tags, saves/edits/deletes, and handles async rejections", async () => {
    const onSaveResource = vi
      .fn<(res: ProjectResourceDoc) => Promise<void>>()
      .mockResolvedValue(undefined);
    const onDeleteResource = vi
      .fn<(res: ProjectResourceDoc) => Promise<void>>()
      .mockRejectedValueOnce(new Error("permission-denied"))
      .mockResolvedValueOnce(undefined);

    const resources = makeResources();
    const { rerender } = render(
      <ProjectResourcesPanel
        project={sampleProject}
        resources={resources}
        onSaveResource={onSaveResource}
        onDeleteResource={onDeleteResource}
        autoOpenCreateToken={0}
      />
    );

    // Open create modal via button
    fireEvent.click(screen.getByRole("button", { name: /Lưu tài liệu/i }));
    const dialog = screen.getByRole("dialog", { name: /Lưu tài liệu mới/i });
    expect(dialog.className).toContain("pb-safe");

    // Reject empty title
    fireEvent.click(
      within(dialog).getByRole("button", { name: /^Lưu tài liệu$/i })
    );
    expect(within(dialog).getByRole("alert").textContent).toMatch(/tiêu đề/i);
    expect(onSaveResource).not.toHaveBeenCalled();

    // Reject unsafe javascript: URL
    fireEvent.change(within(dialog).getByLabelText(/Tiêu đề/i), {
      target: { value: "Tài liệu kiểm thử bảo mật" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Đường dẫn URL/i), {
      target: { value: "javascript:alert(1)" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: /^Lưu tài liệu$/i })
    );
    expect(within(dialog).getByRole("alert").textContent).toMatch(/http/i);
    expect(onSaveResource).not.toHaveBeenCalled();

    // Reject data: URL
    fireEvent.change(within(dialog).getByLabelText(/Đường dẫn URL/i), {
      target: { value: "data:text/plain;base64,SGVsbG8=" },
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: /^Lưu tài liệu$/i })
    );
    expect(within(dialog).getByRole("alert").textContent).toMatch(/http/i);
    expect(onSaveResource).not.toHaveBeenCalled();

    // Fill valid URL, metadata, and >8 tags (capped at 8)
    fireEvent.change(within(dialog).getByLabelText(/Đường dẫn URL/i), {
      target: { value: "  https://vitest.dev/guide/  " },
    });
    fireEvent.change(within(dialog).getByLabelText(/Loại nguồn/i), {
      target: { value: "docs" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Tác giả/i), {
      target: { value: "Vitest Team" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Năm xuất bản/i), {
      target: { value: "2025" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Thẻ phân loại/i), {
      target: {
        value: "#t1, t1, t2, t3, t4, t5, t6, t7, t8, t9, t10",
      },
    });
    fireEvent.change(within(dialog).getByLabelText(/Ghi chú rút ra/i), {
      target: { value: "Hướng dẫn thiết lập kiểm thử đơn vị nhanh." },
    });

    await act(async () => {
      fireEvent.click(
        within(dialog).getByRole("button", { name: /^Lưu tài liệu$/i })
      );
    });

    expect(onSaveResource).toHaveBeenCalledTimes(1);
    const saved = onSaveResource.mock.calls[0][0];
    expect(saved.projectId).toBe("proj-hk2");
    expect(saved.title).toBe("Tài liệu kiểm thử bảo mật");
    expect(saved.url).toBe("https://vitest.dev/guide/");
    expect(saved.kind).toBe("docs");
    expect(saved.authors).toBe("Vitest Team");
    expect(saved.year).toBe("2025");
    expect(saved.tags).toEqual(["t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8"]);
    expect(saved.takeaway).toBe("Hướng dẫn thiết lập kiểm thử đơn vị nhanh.");
    expect(screen.queryByRole("dialog")).toBeNull();

    // Edit existing resource & test backdrop close
    const paperCard = screen.getByTestId("resource-card-res-paper-1");
    fireEvent.click(
      within(paperCard).getByRole("button", { name: /Chỉnh sửa/i })
    );
    const editDialog = screen.getByRole("dialog", {
      name: /Chỉnh sửa tài liệu/i,
    });
    fireEvent.change(within(editDialog).getByLabelText(/Tiêu đề/i), {
      target: { value: "Optimizing Spaced Repetition v2" },
    });
    await act(async () => {
      fireEvent.click(
        within(editDialog).getByRole("button", { name: /Cập nhật tài liệu/i })
      );
    });
    expect(onSaveResource).toHaveBeenCalledTimes(2);
    expect(onSaveResource.mock.calls[1][0].id).toBe("res-paper-1");
    expect(onSaveResource.mock.calls[1][0].title).toBe(
      "Optimizing Spaced Repetition v2"
    );

    // Delete error surfaces clean Vietnamese message without jargon, then succeeds
    await act(async () => {
      fireEvent.click(
        within(paperCard).getByRole("button", { name: /Xóa/i })
      );
    });
    const deleteAlert = screen.getByRole("alert");
    expect(deleteAlert.textContent).not.toMatch(BANNED_UI_JARGON_REGEX);
    expect(deleteAlert.textContent).toMatch(/không thể/i);

    await act(async () => {
      fireEvent.click(
        within(paperCard).getByRole("button", { name: /Xóa/i })
      );
    });
    expect(onDeleteResource).toHaveBeenCalledTimes(2);

    // Delete from inside Edit modal
    fireEvent.click(
      within(screen.getByTestId("resource-card-res-docs-2")).getByRole(
        "button",
        { name: /Chỉnh sửa/i }
      )
    );
    const modalForDelete = screen.getByRole("dialog", {
      name: /Chỉnh sửa tài liệu/i,
    });
    await act(async () => {
      fireEvent.click(
        within(modalForDelete).getByRole("button", { name: /Xóa tài liệu/i })
      );
    });
    expect(onDeleteResource).toHaveBeenCalledTimes(3);
    expect(onDeleteResource.mock.calls[2][0].id).toBe("res-docs-2");

    // autoOpenCreateToken opens modal, Escape closes, 0->1 reset re-opens
    rerender(
      <ProjectResourcesPanel
        project={sampleProject}
        resources={resources}
        onSaveResource={onSaveResource}
        onDeleteResource={onDeleteResource}
        autoOpenCreateToken={1}
      />
    );
    expect(
      screen.getByRole("dialog", { name: /Lưu tài liệu mới/i })
    ).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    rerender(
      <ProjectResourcesPanel
        project={sampleProject}
        resources={resources}
        onSaveResource={onSaveResource}
        onDeleteResource={onDeleteResource}
        autoOpenCreateToken={0}
      />
    );
    rerender(
      <ProjectResourcesPanel
        project={sampleProject}
        resources={resources}
        onSaveResource={onSaveResource}
        onDeleteResource={onDeleteResource}
        autoOpenCreateToken={1}
      />
    );
    expect(
      screen.getByRole("dialog", { name: /Lưu tài liệu mới/i })
    ).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });

    // Masks Firebase SDK English permission error on card delete
    onDeleteResource.mockRejectedValueOnce(
      new Error("Missing or insufficient permissions.")
    );
    await act(async () => {
      fireEvent.click(
        within(screen.getByTestId("resource-card-res-paper-1")).getByRole(
          "button",
          { name: /Xóa/i }
        )
      );
    });
    const sdkAlert = screen.getByRole("alert");
    expect(sdkAlert.textContent).not.toMatch(
      /Missing or insufficient permissions/i
    );
    expect(sdkAlert.textContent).toContain("Không thể xóa tài liệu");
  });

  it("scrolls previously filtered-out or async-hydrated highlighted resource once mounted", () => {
    const scrollIntoViewMock = vi.fn();
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoViewMock;

    try {
      const resources = makeResources();
      const { rerender } = render(
        <ProjectResourcesPanel
          project={sampleProject}
          resources={resources}
          onSaveResource={vi.fn()}
          onDeleteResource={vi.fn()}
        />
      );

      // Filter to paper only so res-docs-2 is hidden
      const filterGroup = screen.getByRole("group", {
        name: /Lọc theo loại tài liệu/i,
      });
      fireEvent.click(
        within(filterGroup).getByRole("button", { name: /Bài báo/i })
      );
      expect(screen.queryByTestId("resource-card-res-docs-2")).toBeNull();

      // Highlight res-docs-2 -> resets filter, mounts card, scrolls once
      rerender(
        <ProjectResourcesPanel
          project={sampleProject}
          resources={resources}
          onSaveResource={vi.fn()}
          onDeleteResource={vi.fn()}
          highlightResourceId="res-docs-2"
        />
      );
      expect(screen.getByTestId("resource-card-res-docs-2")).toBeTruthy();
      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);

      // Editing resources does not re-scroll
      rerender(
        <ProjectResourcesPanel
          project={sampleProject}
          resources={resources.map((r) =>
            r.id === "res-docs-2" ? { ...r, title: "Edited Guide" } : r
          )}
          onSaveResource={vi.fn()}
          onDeleteResource={vi.fn()}
          highlightResourceId="res-docs-2"
        />
      );
      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    }
  });
});
