import { describe, expect, it } from "vitest";
import {
  filterCommandItems,
  normalizeSearchText,
  type CommandSearchItem,
} from "./command-search";

describe("command-search", () => {
  it("normalizes Vietnamese diacritics, đ/Đ, casing, and whitespace", () => {
    expect(normalizeSearchText("Họp nhóm")).toBe("hop nhom");
    expect(normalizeSearchText("Đánh giá năng lực")).toBe("danh gia nang luc");
    expect(normalizeSearchText("  Đồng   hồ  Pomodoro  ")).toBe(
      "dong ho pomodoro"
    );
    expect(normalizeSearchText("Kế hoạch ôn tập TOEIC 750")).toBe(
      "ke hoach on tap toeic 750"
    );
  });

  it("matches Vietnamese queries without accents and ranks exact/prefix titles ahead of substrings", () => {
    const items: CommandSearchItem[] = [
      {
        id: "n-sub",
        group: "note",
        title: "Chuẩn bị họp nhóm cuối tuần",
        subtitle: "Phòng họp tầng 2",
        keywords: "công việc",
      },
      {
        id: "n-kw",
        group: "note",
        title: "Việc hành chính",
        subtitle: "Nội dung nhắc tới họp nhóm",
        keywords: "họp nhóm",
      },
      {
        id: "n-prefix",
        group: "note",
        title: "Họp nhóm sản phẩm",
        subtitle: "Ghi chú tuần",
        keywords: "",
      },
      {
        id: "n-exact",
        group: "note",
        title: "Họp nhóm",
        subtitle: "Chốt kế hoạch",
        keywords: "",
      },
    ];

    const results = filterCommandItems(items, "hop nhom");
    expect(results.map((item) => item.id)).toEqual([
      "n-exact",
      "n-prefix",
      "n-sub",
      "n-kw",
    ]);
  });

  it("enforces limitPerGroup and keeps items grouped cleanly", () => {
    const items: CommandSearchItem[] = [
      {
        id: "v-1",
        group: "vocab",
        title: "schedule",
        subtitle: "lịch trình",
        keywords: "450",
      },
      {
        id: "v-2",
        group: "vocab",
        title: "reschedule",
        subtitle: "dời lịch",
        keywords: "600",
      },
      {
        id: "v-3",
        group: "vocab",
        title: "scheduled",
        subtitle: "đã lên lịch",
        keywords: "600",
      },
      {
        id: "nav-1",
        group: "nav",
        title: "Ghi chú & Lịch",
        subtitle: "schedule notes",
        keywords: "calendar",
      },
      {
        id: "nav-2",
        group: "nav",
        title: "Từ vựng",
        subtitle: "TOEIC",
        keywords: "vocab",
      },
    ];

    const filtered = filterCommandItems(items, "schedule", 2);
    expect(filtered.filter((i) => i.group === "vocab")).toHaveLength(2);
    expect(filtered.map((i) => i.id)).toEqual(["v-1", "v-3", "nav-1"]);

    // When query is empty, limitPerGroup caps each group cleanly
    const emptyQuery = filterCommandItems(items, "", 1);
    expect(emptyQuery.map((i) => i.group)).toEqual(["nav", "vocab"]);
    expect(emptyQuery).toHaveLength(2);
  });

  it("orders project group right after action and before note", () => {
    const items: CommandSearchItem[] = [
      {
        id: "note-1",
        group: "note",
        title: "Alpha note",
        subtitle: "Ghi chú",
        keywords: "",
      },
      {
        id: "proj-1",
        group: "project",
        title: "Alpha task",
        subtitle: "Đồ án",
        keywords: "",
      },
      {
        id: "act-1",
        group: "action",
        title: "Alpha action",
        subtitle: "Thao tác",
        keywords: "",
      },
    ];

    const emptyOrder = filterCommandItems(items, "", 5);
    expect(emptyOrder.map((i) => i.group)).toEqual(["action", "project", "note"]);

    const queryOrder = filterCommandItems(items, "alpha", 5);
    expect(queryOrder.map((i) => i.group)).toEqual(["action", "project", "note"]);
  });
});
