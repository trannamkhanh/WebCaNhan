import { describe, expect, it } from "vitest";
import {
  appendChecklistLine,
  parseChecklistItems,
  toggleChecklistLine,
} from "./checklist";

describe("checklist engine", () => {
  it("parses -, *, • and bare checkbox items with 0-based lineIndex, checked state, trimmed text, and rawLine", () => {
    const content = [
      "Tiêu đề ghi chú",
      "- [ ]   18h thứ 6 nộp báo cáo  ",
      "  * [x] Gửi email xác nhận",
      "• [X] Chuẩn bị slide",
      "[ ] Mua cà phê",
      "- [ ]   ",
      "Ghi chú có [ ] ở giữa câu",
      "- Mục gạch đầu dòng thường",
    ].join("\r\n");

    const items = parseChecklistItems(content);
    expect(items).toEqual([
      {
        lineIndex: 1,
        checked: false,
        text: "18h thứ 6 nộp báo cáo",
        rawLine: "- [ ]   18h thứ 6 nộp báo cáo  ",
      },
      {
        lineIndex: 2,
        checked: true,
        text: "Gửi email xác nhận",
        rawLine: "  * [x] Gửi email xác nhận",
      },
      {
        lineIndex: 3,
        checked: true,
        text: "Chuẩn bị slide",
        rawLine: "• [X] Chuẩn bị slide",
      },
      {
        lineIndex: 4,
        checked: false,
        text: "Mua cà phê",
        rawLine: "[ ] Mua cà phê",
      },
    ]);
  });

  it("toggles exact lineIndex between [ ] and [x]/[X] while preserving CRLF/LF and untouched lines", () => {
    const crlf = "Dòng mở đầu\r\n  - [ ] Việc 1\r\n* [X] Việc 2\r\nDòng cuối";
    const checkedFirst = toggleChecklistLine(crlf, 1);
    expect(checkedFirst).toBe(
      "Dòng mở đầu\r\n  - [x] Việc 1\r\n* [X] Việc 2\r\nDòng cuối"
    );

    const uncheckedSecond = toggleChecklistLine(checkedFirst, 2);
    expect(uncheckedSecond).toBe(
      "Dòng mở đầu\r\n  - [x] Việc 1\r\n* [ ] Việc 2\r\nDòng cuối"
    );

    // Mixed LF/CRLF and out-of-bounds / non-checklist lines remain verbatim
    const lf = "[ ] Item A\nPlain line\n- [x] Item B";
    expect(toggleChecklistLine(lf, 0)).toBe("[x] Item A\nPlain line\n- [x] Item B");
    expect(toggleChecklistLine(lf, 1)).toBe(lf);
    expect(toggleChecklistLine(lf, -1)).toBe(lf);
    expect(toggleChecklistLine(lf, 99)).toBe(lf);
  });

  it("appends a clean '- [ ] ' line on empty, LF, CRLF, and trailing-newline notes", () => {
    expect(appendChecklistLine("")).toBe("- [ ] ");
    expect(appendChecklistLine("   ")).toBe("- [ ] ");
    expect(appendChecklistLine("Họp sáng")).toBe("Họp sáng\n- [ ] ");
    expect(appendChecklistLine("Họp sáng\n")).toBe("Họp sáng\n- [ ] ");
    expect(appendChecklistLine("Dòng 1\r\nDòng 2")).toBe(
      "Dòng 1\r\nDòng 2\r\n- [ ] "
    );
    expect(appendChecklistLine("Dòng 1\r\n")).toBe("Dòng 1\r\n- [ ] ");
  });
});
