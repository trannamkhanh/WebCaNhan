import { describe, expect, it } from "vitest";
import type { ProjectResourceDoc, ProjectTaskDoc } from "@/types/domain";
import {
  HK2_MILESTONE_TEMPLATE,
  PROJECT_COLUMNS,
  PROJECT_PRIORITIES,
  PROJECT_RESOURCE_KINDS,
  buildCalendarEventFromTask,
  buildTemplateTasksForProject,
  countOpenProjectTasks,
  createDemoProjectsSeed,
  formatCitations,
  makeProjectDeadlineEventId,
  normalizeHttpUrl,
  parseResourceTags,
} from "./helpers";

const BANNED_JARGON_REGEX =
  /\b(firestore|firebase|api|sdk|vercel|render|json|zod)\b/i;

describe("projects constants and templates", () => {
  it("defines the 4 kanban columns in exact workflow order", () => {
    expect(PROJECT_COLUMNS.map((c) => c.id)).toEqual([
      "idea",
      "in_progress",
      "review",
      "done",
    ]);
    expect(PROJECT_COLUMNS.map((c) => c.label)).toEqual([
      "Ý tưởng",
      "Đang làm",
      "Chờ duyệt",
      "Xong",
    ]);
    for (const col of PROJECT_COLUMNS) {
      expect(col.shortLabel.trim().length).toBeGreaterThan(0);
      expect(col.description.trim().length).toBeGreaterThan(0);
      expect(BANNED_JARGON_REGEX.test(col.description)).toBe(false);
    }
  });

  it("defines priorities and resource kinds in Vietnamese", () => {
    expect(PROJECT_PRIORITIES).toEqual([
      { id: "low", label: "Thấp" },
      { id: "medium", label: "Trung bình" },
      { id: "high", label: "Cao" },
    ]);

    expect(PROJECT_RESOURCE_KINDS).toEqual([
      { id: "paper", label: "Bài báo" },
      { id: "docs", label: "Tài liệu kỹ thuật" },
      { id: "library", label: "Thư viện / Mã nguồn" },
      { id: "design", label: "Mẫu thiết kế" },
      { id: "other", label: "Khác" },
    ]);
  });

  it("provides 7 HK2 IT capstone milestones without backend jargon", () => {
    expect(HK2_MILESTONE_TEMPLATE).toHaveLength(7);
    expect(HK2_MILESTONE_TEMPLATE.map((m) => m.stage)).toEqual([
      "Đề tài",
      "Đề cương",
      "Kiến trúc",
      "MVP",
      "Kiểm thử",
      "Báo cáo",
      "Bảo vệ",
    ]);
    expect(HK2_MILESTONE_TEMPLATE.map((m) => m.offsetDays)).toEqual([
      7, 14, 24, 42, 60, 74, 84,
    ]);
    for (const item of HK2_MILESTONE_TEMPLATE) {
      expect(item.column).toBe("idea");
      expect(["high", "medium", "low"]).toContain(item.priority);
      expect(BANNED_JARGON_REGEX.test(item.title)).toBe(false);
      expect(BANNED_JARGON_REGEX.test(item.description)).toBe(false);
    }
  });
});

describe("makeProjectDeadlineEventId", () => {
  it("generates deterministic safe document IDs within 128 chars", () => {
    const id1 = makeProjectDeadlineEventId("task-abc-123");
    const id2 = makeProjectDeadlineEventId("task-abc-123");
    expect(id1).toBe(id2);
    expect(id1).toBe("proj_task-abc-123");
    expect(id1.includes("/")).toBe(false);

    const slashed = makeProjectDeadlineEventId("proj/task/1");
    expect(slashed.includes("/")).toBe(false);
    expect(slashed).toBe("proj_proj_task_1");

    const longId = makeProjectDeadlineEventId("t".repeat(200));
    expect(longId.length).toBeGreaterThan(0);
    expect(longId.length).toBeLessThanOrEqual(128);
    expect(longId.includes("/")).toBe(false);
    expect(longId).toBe(makeProjectDeadlineEventId("t".repeat(200)));
  });
});

describe("buildCalendarEventFromTask", () => {
  const baseTask: ProjectTaskDoc = {
    id: "task-1",
    projectId: "proj-1",
    title: "Hoàn thành kiến trúc hệ thống",
    description: "Vẽ sơ đồ luồng dữ liệu và thiết kế các bảng lưu trữ.",
    column: "in_progress",
    priority: "high",
    stage: "Kiến trúc",
    dueAt: new Date(2026, 11, 20, 15, 45, 30, 500).getTime(),
    syncToCalendar: true,
    linkedEventId: null,
    order: 2,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  };

  it("throws when task dueAt is null or invalid", () => {
    expect(() =>
      buildCalendarEventFromTask(
        "Đồ án HK2",
        { ...baseTask, dueAt: null },
        null,
        1_700_000_000_000
      )
    ).toThrow();

    expect(() =>
      buildCalendarEventFromTask(
        "Đồ án HK2",
        { ...baseTask, dueAt: -10 },
        null,
        1_700_000_000_000
      )
    ).toThrow();

    expect(() =>
      buildCalendarEventFromTask(
        "Đồ án HK2",
        { ...baseTask, dueAt: Number.NaN },
        null,
        1_700_000_000_000
      )
    ).toThrow();
  });

  it("builds an isolated all-day CalendarEventDoc with normalized startAt and preserved createdAt", () => {
    const nowMs = 1_750_000_000_000;
    const ev = buildCalendarEventFromTask(
      "Đồ án HK2",
      baseTask,
      1_600_000_000_000,
      nowMs
    );

    const expectedStart = new Date(2026, 11, 20, 0, 0, 0, 0).getTime();
    expect(ev).toEqual({
      id: "proj_task-1",
      title: "[Đồ án HK2] Hoàn thành kiến trúc hệ thống",
      description:
        "Giai đoạn: Kiến trúc\nVẽ sơ đồ luồng dữ liệu và thiết kế các bảng lưu trữ.",
      startAt: expectedStart,
      endAt: null,
      allDay: true,
      color: "#52525b",
      reminderMinutes: 30,
      sourceNoteId: null,
      sourceLineKey: null,
      autoDetected: false,
      recurrence: null,
      completed: false,
      createdAt: 1_600_000_000_000,
      updatedAt: nowMs,
    });
  });

  it("reuses linkedEventId, marks completed when column is done, and caps title/description bounds", () => {
    const nowMs = 1_760_000_000_000;
    const doneTask: ProjectTaskDoc = {
      ...baseTask,
      title: "T".repeat(250),
      description: "D".repeat(6000),
      column: "done",
      linkedEventId: "custom_linked_event_id",
      stage: null,
    };

    const ev = buildCalendarEventFromTask("P".repeat(80), doneTask, null, nowMs);
    expect(ev.id).toBe("custom_linked_event_id");
    expect(ev.completed).toBe(true);
    expect(ev.createdAt).toBe(nowMs);
    expect(ev.updatedAt).toBe(nowMs);
    expect(ev.title.startsWith(`[${"P".repeat(40)}] `)).toBe(true);
    expect(ev.title.length).toBeLessThanOrEqual(200);
    expect(ev.description.length).toBeLessThanOrEqual(5000);

    const noProjectNameEv = buildCalendarEventFromTask("   ", baseTask, null, nowMs);
    expect(noProjectNameEv.title).toBe("Hoàn thành kiến trúc hệ thống");
  });
});

describe("buildTemplateTasksForProject", () => {
  it("creates 7 ordered template tasks with incremental order and dueAt offsets", () => {
    const nowMs = 1_700_000_000_000;
    const tasks = buildTemplateTasksForProject("proj-hk2", 3, nowMs);

    expect(tasks).toHaveLength(7);
    const ids = new Set(tasks.map((t) => t.id));
    expect(ids.size).toBe(7);

    tasks.forEach((task, idx) => {
      expect(task.id).toBe(`proj-hk2-tpl-${idx + 1}-${nowMs}`);
      expect(task.id.length).toBeLessThanOrEqual(128);
      expect(task.projectId).toBe("proj-hk2");
      expect(task.title).toBe(HK2_MILESTONE_TEMPLATE[idx].title);
      expect(task.stage).toBe(HK2_MILESTONE_TEMPLATE[idx].stage);
      expect(task.column).toBe("idea");
      expect(task.syncToCalendar).toBe(false);
      expect(task.linkedEventId).toBeNull();
      expect(task.order).toBe(3 + idx);
      expect(task.dueAt).toBe(
        nowMs + HK2_MILESTONE_TEMPLATE[idx].offsetDays * 86_400_000
      );
      expect(task.createdAt).toBe(nowMs);
      expect(task.updatedAt).toBe(nowMs);
    });
  });

  it("keeps template task IDs unique and within 128 chars even for long projectId", () => {
    const tasks = buildTemplateTasksForProject("p".repeat(120), 0, 1_700_000_000_000);
    const ids = new Set(tasks.map((t) => t.id));
    expect(ids.size).toBe(7);
    for (const t of tasks) {
      expect(t.id.length).toBeLessThanOrEqual(128);
    }
  });
});

describe("createDemoProjectsSeed", () => {
  it("produces deterministic seed with 1 project, 5 tasks across all 4 columns, and 4 typed resources", () => {
    const refDate = new Date(2026, 11, 12, 9, 0, 0);
    const seedA = createDemoProjectsSeed(refDate);
    const seedB = createDemoProjectsSeed(refDate);

    expect(seedA).toEqual(seedB);
    expect(seedA.projects).toHaveLength(1);
    expect(seedA.projects[0]).toMatchObject({
      id: "demo-proj-hk2",
      name: "Đồ án HK2 — Nền tảng học tập cá nhân",
      courseCode: "HK2 · Đồ án chuyên ngành",
      githubRepo: "trannamkhanh/WebCaNhan",
    });

    expect(seedA.tasks).toHaveLength(5);
    const columns = new Set(seedA.tasks.map((t) => t.column));
    expect(columns).toEqual(new Set(["idea", "in_progress", "review", "done"]));

    expect(seedA.resources).toHaveLength(4);
    const kinds = new Set(seedA.resources.map((r) => r.kind));
    expect(kinds).toEqual(new Set(["paper", "docs", "library", "design"]));

    for (const res of seedA.resources) {
      expect(normalizeHttpUrl(res.url)).not.toBeNull();
      expect(res.tags.length).toBeLessThanOrEqual(8);
    }

    const allVisibleStrings = [
      seedA.projects[0].name,
      seedA.projects[0].description,
      seedA.projects[0].courseCode ?? "",
      ...seedA.tasks.flatMap((t) => [t.title, t.description, t.stage ?? ""]),
      ...seedA.resources.flatMap((r) => [
        r.title,
        r.authors ?? "",
        r.takeaway,
        ...r.tags,
      ]),
    ];

    for (const text of allVisibleStrings) {
      expect(BANNED_JARGON_REGEX.test(text)).toBe(false);
    }
  });
});

describe("normalizeHttpUrl", () => {
  it("accepts and normalizes valid http/https URLs", () => {
    expect(normalizeHttpUrl("  https://nextjs.org/docs  ")).toBe(
      "https://nextjs.org/docs"
    );
    expect(normalizeHttpUrl("http://example.com/paper.pdf")).toBe(
      "http://example.com/paper.pdf"
    );
  });

  it("rejects non-http protocols, malformed URLs, and overly long URLs", () => {
    expect(normalizeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeHttpUrl("data:text/plain;base64,SGVsbG8=")).toBeNull();
    expect(normalizeHttpUrl("file:///etc/passwd")).toBeNull();
    expect(normalizeHttpUrl("/relative/path")).toBeNull();
    expect(normalizeHttpUrl("")).toBeNull();
    expect(normalizeHttpUrl(`https://example.com/${"a".repeat(2050)}`)).toBeNull();
  });
});

describe("parseResourceTags", () => {
  it("parses, strips #, trims, dedupes case-insensitively, and caps length and count", () => {
    expect(
      parseResourceTags(" #React, react ; #NextJS\n#Tailwind; ;  #UI  ")
    ).toEqual(["React", "NextJS", "Tailwind", "UI"]);

    const many = Array.from({ length: 12 }, (_, i) => `tag-${i + 1}`).join(",");
    expect(parseResourceTags(many)).toHaveLength(8);

    const longTag = `#${"x".repeat(50)}`;
    expect(parseResourceTags(longTag)[0]).toHaveLength(32);
  });
});

describe("formatCitations", () => {
  const fullResource: ProjectResourceDoc = {
    id: "r1",
    projectId: "p1",
    title: "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks",
    url: "https://arxiv.org/abs/2005.11401",
    kind: "paper",
    authors: "Lewis et al.",
    year: "2020",
    tags: ["RAG"],
    takeaway: "",
    createdAt: 1,
    updatedAt: 1,
  };

  const minimalResource: ProjectResourceDoc = {
    id: "r2",
    projectId: "p1",
    title: "Next.js App Router Documentation",
    url: "https://nextjs.org/docs",
    kind: "docs",
    authors: null,
    year: null,
    tags: [],
    takeaway: "",
    createdAt: 2,
    updatedAt: 2,
  };

  const yearOnlyResource: ProjectResourceDoc = {
    ...minimalResource,
    id: "r3",
    year: "2025",
  };

  const authorOnlyResource: ProjectResourceDoc = {
    ...minimalResource,
    id: "r4",
    authors: "Vercel Team",
  };

  it("returns empty string for empty resources list", () => {
    expect(formatCitations([], "ieee")).toBe("");
    expect(formatCitations([], "apa")).toBe("");
  });

  it("formats IEEE citations cleanly without undefined or empty parentheses", () => {
    const out = formatCitations(
      [fullResource, minimalResource, yearOnlyResource, authorOnlyResource],
      "ieee"
    );
    const lines = out.split("\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe(
      '[1] Lewis et al. (2020). "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks." Available: https://arxiv.org/abs/2005.11401'
    );
    expect(lines[1]).toBe(
      '[2] "Next.js App Router Documentation." Available: https://nextjs.org/docs'
    );
    expect(lines[2]).toContain("2025");
    expect(lines[3]).toContain("Vercel Team");
    expect(out).not.toContain("undefined");
    expect(out).not.toContain("()");
  });

  it("formats APA citations cleanly with (n.d.) fallback when year is missing", () => {
    const out = formatCitations([fullResource, minimalResource], "apa");
    const lines = out.split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(
      "Lewis et al. (2020). Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks. https://arxiv.org/abs/2005.11401"
    );
    expect(lines[1]).toBe(
      "Next.js App Router Documentation (n.d.). https://nextjs.org/docs"
    );
    expect(out).not.toContain("undefined");
    expect(out).not.toContain("()");

    const untitledResource: ProjectResourceDoc = {
      ...minimalResource,
      id: "r-untitled",
      title: "   ...  ",
    };
    expect(formatCitations([untitledResource], "ieee")).toContain(
      '"Tài liệu chưa đặt tên."'
    );
    expect(formatCitations([untitledResource], "apa")).toContain(
      "Tài liệu chưa đặt tên (n.d.)."
    );
  });
});

describe("countOpenProjectTasks", () => {
  it("counts only tasks whose column is not done", () => {
    const tasks: ProjectTaskDoc[] = [
      {
        id: "1",
        projectId: "p",
        title: "A",
        description: "",
        column: "idea",
        priority: "low",
        stage: null,
        dueAt: null,
        syncToCalendar: false,
        linkedEventId: null,
        order: 0,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: "2",
        projectId: "p",
        title: "B",
        description: "",
        column: "in_progress",
        priority: "medium",
        stage: null,
        dueAt: null,
        syncToCalendar: false,
        linkedEventId: null,
        order: 1,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: "3",
        projectId: "p",
        title: "C",
        description: "",
        column: "review",
        priority: "high",
        stage: null,
        dueAt: null,
        syncToCalendar: false,
        linkedEventId: null,
        order: 2,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: "4",
        projectId: "p",
        title: "D",
        description: "",
        column: "done",
        priority: "high",
        stage: null,
        dueAt: null,
        syncToCalendar: false,
        linkedEventId: null,
        order: 3,
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    expect(countOpenProjectTasks(tasks)).toBe(3);
    expect(countOpenProjectTasks([])).toBe(0);
    expect(countOpenProjectTasks([tasks[3]])).toBe(0);
  });
});
