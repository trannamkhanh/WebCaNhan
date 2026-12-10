import { describe, expect, it } from "vitest";
import { parseNoteScheduleLines } from "./time-parser";

describe("parseNoteScheduleLines", () => {
  // 10/12/2026 08:00 local time
  const ref = new Date(2026, 11, 10, 8, 0, 0);

  it("extracts multiple Vietnamese and English timed lines and skips prices, quantities, and invalid times", () => {
    const content = [
      "09:00 Họp chốt tiến độ team",
      "14h30 Nộp báo cáo tuần",
      "mai 8h sáng Khám răng",
      "15/12 19:00 Ăn tối nhóm — dự kiến 250k cho 20 người",
      "tomorrow 3pm Review",
      "chiều 4h Gặp khách",
      "15/12 mua 20 cái bánh 250k",
      "Mua 20 cái bánh giá 250k",
      "25:99 Giờ không hợp lệ",
    ].join("\n");

    const parsed = parseNoteScheduleLines(content, ref, []);
    expect(parsed).toHaveLength(6);

    expect(parsed[0]).toMatchObject({
      timeLabel: "09:00",
      title: "Họp chốt tiến độ team",
      muted: false,
    });
    expect(parsed[0].startAt.getFullYear()).toBe(2026);
    expect(parsed[0].startAt.getMonth()).toBe(11);
    expect(parsed[0].startAt.getDate()).toBe(10);
    expect(parsed[0].startAt.getHours()).toBe(9);
    expect(parsed[0].startAt.getMinutes()).toBe(0);

    expect(parsed[1]).toMatchObject({
      timeLabel: "14:30",
      title: "Nộp báo cáo tuần",
      muted: false,
    });
    expect(parsed[1].startAt.getHours()).toBe(14);
    expect(parsed[1].startAt.getMinutes()).toBe(30);

    expect(parsed[2]).toMatchObject({
      timeLabel: "08:00",
      title: "Khám răng",
      muted: false,
    });
    expect(parsed[2].startAt.getDate()).toBe(11);
    expect(parsed[2].startAt.getHours()).toBe(8);
    expect(parsed[2].startAt.getMinutes()).toBe(0);

    expect(parsed[3]).toMatchObject({
      timeLabel: "19:00",
      title: "Ăn tối nhóm — dự kiến 250k cho 20 người",
      muted: false,
    });
    expect(parsed[3].startAt.getMonth()).toBe(11);
    expect(parsed[3].startAt.getDate()).toBe(15);
    expect(parsed[3].startAt.getHours()).toBe(19);

    expect(parsed[4]).toMatchObject({
      timeLabel: "15:00",
      title: "Review",
      muted: false,
    });
    expect(parsed[4].startAt.getDate()).toBe(11);
    expect(parsed[4].startAt.getHours()).toBe(15);

    expect(parsed[5]).toMatchObject({
      timeLabel: "16:00",
      title: "Gặp khách",
      muted: false,
    });
    expect(parsed[5].startAt.getDate()).toBe(10);
    expect(parsed[5].startAt.getHours()).toBe(16);
  });

  it("handles today, ngày mai, mốt, ngày kia, dd/mm/yyyy, am/pm, and tối/trưa patterns", () => {
    const content = [
      "hôm nay 12h trưa Ăn trưa văn phòng",
      "ngày mai 7h30 tối Đọc sách",
      "mốt 10am Gửi tài liệu",
      "ngày kia 8h30 Họp tổng kết",
      "02/01/2027 09:15 Khai xuân",
      "tối nay 8h Ôn từ vựng",
    ].join("\n");

    const parsed = parseNoteScheduleLines(content, ref, []);
    expect(parsed).toHaveLength(6);

    expect(parsed[0].startAt.getDate()).toBe(10);
    expect(parsed[0].startAt.getHours()).toBe(12);

    expect(parsed[1].startAt.getDate()).toBe(11);
    expect(parsed[1].startAt.getHours()).toBe(19);
    expect(parsed[1].startAt.getMinutes()).toBe(30);

    expect(parsed[2].startAt.getDate()).toBe(12);
    expect(parsed[2].startAt.getHours()).toBe(10);

    expect(parsed[3].startAt.getDate()).toBe(12);
    expect(parsed[3].startAt.getHours()).toBe(8);
    expect(parsed[3].startAt.getMinutes()).toBe(30);

    expect(parsed[4].startAt.getFullYear()).toBe(2027);
    expect(parsed[4].startAt.getMonth()).toBe(0);
    expect(parsed[4].startAt.getDate()).toBe(2);
    expect(parsed[4].startAt.getHours()).toBe(9);
    expect(parsed[4].startAt.getMinutes()).toBe(15);

    expect(parsed[5].startAt.getDate()).toBe(10);
    expect(parsed[5].startAt.getHours()).toBe(20);
    expect(parsed[5].title).toBe("Ôn từ vựng");
  });

  it("rejects invalid dates, out-of-range hours/minutes, and numbers suffixed with units or currency", () => {
    const content = [
      "30/02 09:00 Ngày không tồn tại",
      "24:00 Quá giờ",
      "12:60 Quá phút",
      "14h75 Sai phút",
      "250k Tiền ăn trưa",
      "09:00k Giảm giá",
      "20 cái bánh 50%",
      "1.5h Chạy bộ",
      "1,5h đọc sách",
      "2,5 giờ chạy bộ",
      "13pm Sai định dạng AM/PM",
      "09:00 Họp với Mai",
      "20:00 Đọc 1/2 quyển sách",
      "19:30 Đọc 3/4 cuốn tiểu thuyết",
      "08:00 Họp 1/2 giờ",
    ].join("\n");

    const parsed = parseNoteScheduleLines(content, ref, []);
    expect(parsed).toHaveLength(4);
    expect(parsed[0].title).toBe("Họp với Mai");
    expect(parsed[0].startAt.getDate()).toBe(10);
    expect(parsed[0].startAt.getHours()).toBe(9);

    expect(parsed[1].timeLabel).toBe("20:00");
    expect(parsed[1].title).toBe("Đọc 1/2 quyển sách");
    expect(parsed[1].startAt.getFullYear()).toBe(2026);
    expect(parsed[1].startAt.getMonth()).toBe(11);
    expect(parsed[1].startAt.getDate()).toBe(10);

    expect(parsed[2].timeLabel).toBe("19:30");
    expect(parsed[2].title).toBe("Đọc 3/4 cuốn tiểu thuyết");
    expect(parsed[2].startAt.getMonth()).toBe(11);
    expect(parsed[2].startAt.getDate()).toBe(10);

    expect(parsed[3].timeLabel).toBe("08:00");
    expect(parsed[3].title).toBe("Họp 1/2 giờ");
    expect(parsed[3].startAt.getMonth()).toBe(11);
    expect(parsed[3].startAt.getDate()).toBe(10);
  });

  it("marks lines present in ignoredLineKeys as muted across edits and reordering without resurrecting them", () => {
    const first = parseNoteScheduleLines(
      "09:00 Họp team\n14:00 Nộp báo cáo",
      ref,
      []
    );
    expect(first).toHaveLength(2);

    const mutedKey = first[0].lineKey;
    const second = parseNoteScheduleLines(
      "08:00 Thể dục sáng\n09:00 Họp team\n14:00 Nộp báo cáo\n19:00 Học TOEIC",
      ref,
      [mutedKey]
    );

    const mutedEntry = second.find((line) => line.lineKey === mutedKey);
    expect(mutedEntry).toBeDefined();
    expect(mutedEntry?.muted).toBe(true);
    expect(second.filter((line) => !line.muted)).toHaveLength(3);
  });
});
