import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CalendarEventDoc,
  ProjectDoc,
  ProjectResourceDoc,
  ProjectTaskDoc,
} from "@/types/domain";
import { buildTemplateTasksForProject, makeProjectDeadlineEventId } from "./helpers";
import {
  deleteProjectCascadeBatch,
  deleteProjectResourceDoc,
  deleteProjectTaskWithCalendar,
  saveProjectDoc,
  saveProjectResourceDoc,
  saveProjectTaskWithCalendar,
  seedProjectTasksBatch,
} from "./sync";

interface MockBatch {
  set: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
  commit: ReturnType<typeof vi.fn>;
}

const firestoreMocks = vi.hoisted(() => ({
  batches: [] as MockBatch[],
  doc: vi.fn((_db: unknown, ...segments: string[]) => ({
    path: segments.join("/"),
    id: segments[segments.length - 1],
  })),
  getDoc: vi.fn<(...args: unknown[]) => Promise<{ exists: () => boolean; data: () => Record<string, unknown> | undefined }>>(
    async () => ({
      exists: () => false,
      data: () => undefined,
    })
  ),
  setDoc: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
  deleteDoc: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {}),
  writeBatch: vi.fn(() => {
    const batch: MockBatch = {
      set: vi.fn(),
      delete: vi.fn(),
      commit: vi.fn(async () => {}),
    };
    firestoreMocks.batches.push(batch);
    return batch;
  }),
}));

vi.mock("@/lib/firebase/client", () => ({
  getFirestoreDb: () => ({ __mockDb: true }),
}));

vi.mock("firebase/firestore", () => ({
  doc: (db: unknown, ...segments: string[]) => firestoreMocks.doc(db, ...segments),
  getDoc: (...args: unknown[]) => firestoreMocks.getDoc(...args),
  setDoc: (...args: unknown[]) => firestoreMocks.setDoc(...args),
  deleteDoc: (...args: unknown[]) => firestoreMocks.deleteDoc(...args),
  writeBatch: () => firestoreMocks.writeBatch(),
}));

describe("project Firestore sync helpers", () => {
  beforeEach(() => {
    firestoreMocks.batches = [];
    firestoreMocks.doc.mockClear();
    firestoreMocks.getDoc.mockReset();
    firestoreMocks.getDoc.mockResolvedValue({
      exists: () => false,
      data: () => undefined,
    });
    firestoreMocks.setDoc.mockReset();
    firestoreMocks.setDoc.mockResolvedValue(undefined);
    firestoreMocks.deleteDoc.mockReset();
    firestoreMocks.deleteDoc.mockResolvedValue(undefined);
    firestoreMocks.writeBatch.mockClear();
  });

  describe("saveProjectDoc", () => {
    it("sanitizes project fields, normalizes githubRepo URL, preserves createdAt, and writes allowed fields", async () => {
      const nowSpy = vi.spyOn(Date, "now").mockReturnValue(1_760_000_100_000);

      const input: ProjectDoc = {
        id: "proj/hk2/main",
        name: `  ${"Đồ án chuyên ngành ".repeat(10)}  `,
        description: `  ${"D".repeat(1200)}  `,
        courseCode: `  ${"HK2-CNTT ".repeat(10)}  `,
        githubRepo: "  https://github.com/trannamkhanh/WebCaNhan.git  ",
        targetDate: 1_770_000_000_123.6,
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_000,
      };

      const saved = await saveProjectDoc("uid-1", input);

      expect(saved.id).toBe("proj_hk2_main");
      expect(saved.id.includes("/")).toBe(false);
      expect(saved.name.length).toBeLessThanOrEqual(120);
      expect(saved.description.length).toBeLessThanOrEqual(1000);
      expect(saved.courseCode).not.toBeNull();
      expect(saved.courseCode!.length).toBeLessThanOrEqual(40);
      expect(saved.githubRepo).toBe("trannamkhanh/WebCaNhan");
      expect(saved.targetDate).toBe(1_770_000_000_124);
      expect(saved.createdAt).toBe(1_700_000_000_000);
      expect(saved.updatedAt).toBe(1_760_000_100_000);

      expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(1);
      const [refArg, payload] = firestoreMocks.setDoc.mock.calls[0] as unknown as [
        { path: string },
        ProjectDoc,
      ];
      expect(refArg.path).toBe("users/uid-1/projects/proj_hk2_main");
      expect(Object.keys(payload).sort()).toEqual([
        "courseCode",
        "createdAt",
        "description",
        "githubRepo",
        "id",
        "name",
        "targetDate",
        "updatedAt",
      ]);

      nowSpy.mockRestore();
    });

    it("throws a friendly Vietnamese error when project name or id is empty and nullifies blank optional fields", async () => {
      await expect(
        saveProjectDoc("uid-1", {
          id: "proj-1",
          name: "   ",
          description: "",
          courseCode: "  ",
          githubRepo: "",
          targetDate: -5,
          createdAt: 100,
          updatedAt: 100,
        })
      ).rejects.toThrow(/tên dự án/i);
      expect(firestoreMocks.setDoc).not.toHaveBeenCalled();

      const saved = await saveProjectDoc("uid-1", {
        id: "proj-2",
        name: "Đồ án 2",
        description: "",
        courseCode: "   ",
        githubRepo: "  custom-repo-ref  ",
        targetDate: Number.NaN,
        createdAt: -1,
        updatedAt: 0,
      });

      expect(saved.courseCode).toBeNull();
      expect(saved.githubRepo).toBe("custom-repo-ref");
      expect(saved.targetDate).toBeNull();
      expect(saved.createdAt).toBeGreaterThan(0);
    });
  });

  describe("saveProjectTaskWithCalendar", () => {
    const baseTask: ProjectTaskDoc = {
      id: "task-1",
      projectId: "proj-1",
      title: "Hoàn thiện kiến trúc",
      description: "Vẽ sơ đồ dữ liệu",
      column: "in_progress",
      priority: "high",
      stage: "Kiến trúc",
      dueAt: new Date(2026, 11, 20, 14, 30, 0).getTime(),
      syncToCalendar: true,
      linkedEventId: null,
      order: 2,
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
    };

    it("creates task and linked calendar event atomically in one writeBatch when syncToCalendar is true", async () => {
      const nowSpy = vi.spyOn(Date, "now").mockReturnValue(1_760_000_200_000);

      const saved = await saveProjectTaskWithCalendar(
        "uid-1",
        "Đồ án HK2",
        baseTask,
        null
      );

      const expectedEventId = makeProjectDeadlineEventId("task-1");
      expect(saved.linkedEventId).toBe(expectedEventId);
      expect(saved.syncToCalendar).toBe(true);
      expect(saved.createdAt).toBe(1_700_000_000_000);
      expect(saved.updatedAt).toBe(1_760_000_200_000);

      expect(firestoreMocks.getDoc).toHaveBeenCalledTimes(1);
      expect(firestoreMocks.getDoc).toHaveBeenCalledWith(
        expect.objectContaining({ path: `users/uid-1/events/${expectedEventId}` })
      );

      expect(firestoreMocks.batches).toHaveLength(1);
      const batch = firestoreMocks.batches[0];
      expect(batch.set).toHaveBeenCalledTimes(2);
      expect(batch.delete).not.toHaveBeenCalled();
      expect(batch.commit).toHaveBeenCalledTimes(1);

      const taskCall = batch.set.mock.calls.find(
        ([ref]) => (ref as { path: string }).path === "users/uid-1/projectTasks/task-1"
      );
      const eventCall = batch.set.mock.calls.find(
        ([ref]) => (ref as { path: string }).path === `users/uid-1/events/${expectedEventId}`
      );
      expect(taskCall).toBeDefined();
      expect(eventCall).toBeDefined();

      const taskPayload = taskCall![1] as ProjectTaskDoc;
      expect(Object.keys(taskPayload).sort()).toEqual([
        "column",
        "createdAt",
        "description",
        "dueAt",
        "id",
        "linkedEventId",
        "order",
        "priority",
        "projectId",
        "stage",
        "syncToCalendar",
        "title",
        "updatedAt",
      ]);

      const eventPayload = eventCall![1] as CalendarEventDoc;
      expect(eventPayload).toMatchObject({
        id: expectedEventId,
        title: "[Đồ án HK2] Hoàn thiện kiến trúc",
        allDay: true,
        sourceNoteId: null,
        sourceLineKey: null,
        autoDetected: false,
        completed: false,
        createdAt: 1_760_000_200_000,
        updatedAt: 1_760_000_200_000,
      });

      nowSpy.mockRestore();
    });

    it("preserves immutable createdAt from existing calendar event via getDoc on task updates", async () => {
      const nowSpy = vi.spyOn(Date, "now").mockReturnValue(1_760_000_300_000);
      firestoreMocks.getDoc.mockResolvedValueOnce({
        exists: () => true,
        data: () => ({ createdAt: 1_500_000_000_000 }),
      });

      const saved = await saveProjectTaskWithCalendar(
        "uid-1",
        "Đồ án HK2",
        {
          ...baseTask,
          column: "done",
          linkedEventId: "custom_prev_ev",
        },
        "custom_prev_ev"
      );

      expect(saved.linkedEventId).toBe("custom_prev_ev");
      expect(firestoreMocks.getDoc).toHaveBeenCalledWith(
        expect.objectContaining({ path: "users/uid-1/events/custom_prev_ev" })
      );

      const batch = firestoreMocks.batches[0];
      const eventCall = batch.set.mock.calls.find(
        ([ref]) => (ref as { path: string }).path === "users/uid-1/events/custom_prev_ev"
      );
      const eventPayload = eventCall![1] as CalendarEventDoc;
      expect(eventPayload.createdAt).toBe(1_500_000_000_000);
      expect(eventPayload.updatedAt).toBe(1_760_000_300_000);
      expect(eventPayload.completed).toBe(true);

      nowSpy.mockRestore();
    });

    it("falls back safely when getDoc rejects without crashing the batch commit", async () => {
      const nowSpy = vi.spyOn(Date, "now").mockReturnValue(1_760_000_400_000);
      firestoreMocks.getDoc.mockRejectedValueOnce(new Error("transient read failure"));

      const saved = await saveProjectTaskWithCalendar(
        "uid-1",
        "Đồ án HK2",
        baseTask,
        null
      );

      expect(saved.linkedEventId).toBe("proj_task-1");
      expect(firestoreMocks.batches[0].commit).toHaveBeenCalledTimes(1);

      nowSpy.mockRestore();
    });

    it("deletes previously linked calendar event in the same batch when syncToCalendar is disabled or dueAt is cleared", async () => {
      // Case 1: syncToCalendar turned off
      const savedDisabled = await saveProjectTaskWithCalendar(
        "uid-1",
        "Đồ án HK2",
        {
          ...baseTask,
          syncToCalendar: false,
          linkedEventId: "proj_task-1",
        },
        "proj_task-1"
      );

      expect(savedDisabled.syncToCalendar).toBe(false);
      expect(savedDisabled.linkedEventId).toBeNull();
      expect(firestoreMocks.getDoc).not.toHaveBeenCalled();
      expect(firestoreMocks.batches[0].set).toHaveBeenCalledTimes(1);
      expect(firestoreMocks.batches[0].delete).toHaveBeenCalledWith(
        expect.objectContaining({ path: "users/uid-1/events/proj_task-1" })
      );
      expect(firestoreMocks.batches[0].commit).toHaveBeenCalledTimes(1);

      // Case 2: dueAt cleared while syncToCalendar flag was still true
      firestoreMocks.batches = [];
      const savedNoDue = await saveProjectTaskWithCalendar(
        "uid-1",
        "Đồ án HK2",
        {
          ...baseTask,
          dueAt: null,
          syncToCalendar: true,
          linkedEventId: "proj_task-1",
        },
        "proj_task-1"
      );

      expect(savedNoDue.dueAt).toBeNull();
      expect(savedNoDue.syncToCalendar).toBe(false);
      expect(savedNoDue.linkedEventId).toBeNull();
      expect(firestoreMocks.batches[0].delete).toHaveBeenCalledWith(
        expect.objectContaining({ path: "users/uid-1/events/proj_task-1" })
      );
      expect(firestoreMocks.batches[0].commit).toHaveBeenCalledTimes(1);
    });

    it("clamps task order to 0..100000 and rejects empty titles", async () => {
      await expect(
        saveProjectTaskWithCalendar(
          "uid-1",
          "Đồ án",
          { ...baseTask, title: "   " },
          null
        )
      ).rejects.toThrow(/tiêu đề/i);

      const saved = await saveProjectTaskWithCalendar(
        "uid-1",
        "Đồ án",
        { ...baseTask, order: 250_000, syncToCalendar: false },
        null
      );
      expect(saved.order).toBe(100_000);
    });
  });

  describe("deleteProjectTaskWithCalendar", () => {
    it("atomically deletes task and linked calendar event when linkedEventId is present", async () => {
      await deleteProjectTaskWithCalendar("uid-1", "task-9", "proj_task-9");

      expect(firestoreMocks.batches).toHaveLength(1);
      const batch = firestoreMocks.batches[0];
      expect(batch.delete).toHaveBeenCalledTimes(2);
      expect(batch.delete).toHaveBeenCalledWith(
        expect.objectContaining({ path: "users/uid-1/projectTasks/task-9" })
      );
      expect(batch.delete).toHaveBeenCalledWith(
        expect.objectContaining({ path: "users/uid-1/events/proj_task-9" })
      );
      expect(batch.commit).toHaveBeenCalledTimes(1);
    });

    it("deletes only task when linkedEventId is null", async () => {
      await deleteProjectTaskWithCalendar("uid-1", "task-10", null);

      const batch = firestoreMocks.batches[0];
      expect(batch.delete).toHaveBeenCalledTimes(1);
      expect(batch.delete).toHaveBeenCalledWith(
        expect.objectContaining({ path: "users/uid-1/projectTasks/task-10" })
      );
      expect(batch.commit).toHaveBeenCalledTimes(1);
    });
  });

  describe("deleteProjectCascadeBatch", () => {
    it("deletes only matching project, tasks, resources, and deduplicated linked events while leaving other projects intact", async () => {
      const tasks: ProjectTaskDoc[] = [
        {
          id: "t1",
          projectId: "p-target",
          title: "T1",
          description: "",
          column: "idea",
          priority: "high",
          stage: null,
          dueAt: 1000,
          syncToCalendar: true,
          linkedEventId: "ev-shared",
          order: 0,
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "t2",
          projectId: "p-target",
          title: "T2",
          description: "",
          column: "done",
          priority: "low",
          stage: null,
          dueAt: 2000,
          syncToCalendar: true,
          linkedEventId: "ev-shared", // duplicate event id should be deduped
          order: 1,
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "t-other",
          projectId: "p-other",
          title: "Other",
          description: "",
          column: "idea",
          priority: "low",
          stage: null,
          dueAt: 3000,
          syncToCalendar: true,
          linkedEventId: "ev-other",
          order: 0,
          createdAt: 1,
          updatedAt: 1,
        },
      ];

      const resources: ProjectResourceDoc[] = [
        {
          id: "r1",
          projectId: "p-target",
          title: "Paper 1",
          url: "https://example.com/1",
          kind: "paper",
          authors: null,
          year: null,
          tags: [],
          takeaway: "",
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: "r-other",
          projectId: "p-other",
          title: "Paper Other",
          url: "https://example.com/other",
          kind: "docs",
          authors: null,
          year: null,
          tags: [],
          takeaway: "",
          createdAt: 1,
          updatedAt: 1,
        },
      ];

      await deleteProjectCascadeBatch("uid-1", "p-target", tasks, resources);

      expect(firestoreMocks.batches).toHaveLength(1);
      const deletedPaths = firestoreMocks.batches[0].delete.mock.calls.map(
        ([ref]) => (ref as { path: string }).path
      );

      expect(deletedPaths.sort()).toEqual([
        "users/uid-1/events/ev-shared",
        "users/uid-1/projectResources/r1",
        "users/uid-1/projectTasks/t1",
        "users/uid-1/projectTasks/t2",
        "users/uid-1/projects/p-target",
      ]);
      expect(firestoreMocks.batches[0].commit).toHaveBeenCalledTimes(1);
    });

    it("chunks cascade deletions into batches of at most 400 ops each", async () => {
      const tasks: ProjectTaskDoc[] = Array.from({ length: 500 }, (_, i) => ({
        id: `task-${i}`,
        projectId: "p-big",
        title: `Task ${i}`,
        description: "",
        column: "idea",
        priority: "medium",
        stage: null,
        dueAt: i < 100 ? 1000 : null,
        syncToCalendar: i < 100,
        linkedEventId: i < 100 ? `proj_task-${i}` : null,
        order: i,
        createdAt: 1,
        updatedAt: 1,
      }));

      const resources: ProjectResourceDoc[] = Array.from({ length: 350 }, (_, i) => ({
        id: `res-${i}`,
        projectId: "p-big",
        title: `Resource ${i}`,
        url: `https://example.com/${i}`,
        kind: "docs",
        authors: null,
        year: null,
        tags: [],
        takeaway: "",
        createdAt: 1,
        updatedAt: 1,
      }));

      // Total ops = 1 project + 500 tasks + 100 linked events + 350 resources = 951 ops
      await deleteProjectCascadeBatch("uid-1", "p-big", tasks, resources);

      expect(firestoreMocks.batches).toHaveLength(3);
      expect(firestoreMocks.batches[0].delete).toHaveBeenCalledTimes(400);
      expect(firestoreMocks.batches[1].delete).toHaveBeenCalledTimes(400);
      expect(firestoreMocks.batches[2].delete).toHaveBeenCalledTimes(151);
      for (const batch of firestoreMocks.batches) {
        expect(batch.commit).toHaveBeenCalledTimes(1);
      }
    });
  });

  describe("seedProjectTasksBatch", () => {
    it("seeds sanitized starter tasks and chunks batches at <= 400 ops", async () => {
      const templateTasks = buildTemplateTasksForProject("proj-1", 0, 1_700_000_000_000);
      await seedProjectTasksBatch("uid-1", templateTasks);

      expect(firestoreMocks.batches).toHaveLength(1);
      expect(firestoreMocks.batches[0].set).toHaveBeenCalledTimes(7);
      expect(firestoreMocks.batches[0].commit).toHaveBeenCalledTimes(1);

      firestoreMocks.batches = [];
      const largeBatch: ProjectTaskDoc[] = Array.from({ length: 450 }, (_, i) => ({
        ...templateTasks[0],
        id: `bulk-${i}`,
        order: i,
      }));
      await seedProjectTasksBatch("uid-1", largeBatch);
      expect(firestoreMocks.batches).toHaveLength(2);
      expect(firestoreMocks.batches[0].set).toHaveBeenCalledTimes(400);
      expect(firestoreMocks.batches[1].set).toHaveBeenCalledTimes(50);
    });
  });

  describe("saveProjectResourceDoc & deleteProjectResourceDoc", () => {
    it("validates http/https URL, caps tags at 8, and preserves createdAt", async () => {
      const nowSpy = vi.spyOn(Date, "now").mockReturnValue(1_760_000_500_000);

      await expect(
        saveProjectResourceDoc("uid-1", {
          id: "res-bad",
          projectId: "proj-1",
          title: "Bad URL",
          url: "javascript:alert(1)",
          kind: "docs",
          authors: null,
          year: null,
          tags: [],
          takeaway: "",
          createdAt: 100,
          updatedAt: 100,
        })
      ).rejects.toThrow(/http/i);
      expect(firestoreMocks.setDoc).not.toHaveBeenCalled();

      const saved = await saveProjectResourceDoc("uid-1", {
        id: "res-1",
        projectId: "proj-1",
        title: "  Next.js Docs  ",
        url: "  https://nextjs.org/docs  ",
        kind: "docs",
        authors: "  Vercel Team  ",
        year: "  2025  ",
        tags: [
          "#React",
          "react",
          "Next.js",
          "T3",
          "T4",
          "T5",
          "T6",
          "T7",
          "T8",
          "T9",
        ],
        takeaway: "  Ghi chú kiến trúc  ",
        createdAt: 1_500_000_000_000,
        updatedAt: 1_500_000_000_000,
      });

      expect(saved.title).toBe("Next.js Docs");
      expect(saved.url).toBe("https://nextjs.org/docs");
      expect(saved.authors).toBe("Vercel Team");
      expect(saved.year).toBe("2025");
      expect(saved.tags).toEqual(["React", "Next.js", "T3", "T4", "T5", "T6", "T7", "T8"]);
      expect(saved.takeaway).toBe("Ghi chú kiến trúc");
      expect(saved.createdAt).toBe(1_500_000_000_000);
      expect(saved.updatedAt).toBe(1_760_000_500_000);

      expect(firestoreMocks.setDoc).toHaveBeenCalledWith(
        expect.objectContaining({ path: "users/uid-1/projectResources/res-1" }),
        saved
      );

      await deleteProjectResourceDoc("uid-1", "res-1");
      expect(firestoreMocks.deleteDoc).toHaveBeenCalledWith(
        expect.objectContaining({ path: "users/uid-1/projectResources/res-1" })
      );

      nowSpy.mockRestore();
    });
  });
});
