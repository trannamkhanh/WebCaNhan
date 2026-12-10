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

  it("parses Vietnamese and English weekdays with optional week modifiers and ignores ordinal/location false positives", () => {
    // ref = Thứ 5, 10/12/2026 08:00
    const content = [
      "18h thứ 6 đi họp nhóm",
      "thứ 6 18h nộp slide",
      "9h thứ bảy cafe với team",
      "10h chủ nhật về quê",
      "8h thứ 2 họp giao ban",
      "18h thứ 6 tuần sau nộp báo cáo",
      "15h thứ 5 tuần này chốt điểm",
      "15h thứ 5 tuần sau tổng kết",
      "7h tối thứ 6 ăn liên hoan",
      "tối thứ 6 7h ôn TOEIC",
      "chiều thứ 7 lúc 3h30 đá bóng",
      "19h T6 review đồ án",
      "8h CN chạy bộ",
      "15h ngày 15/12 bảo vệ đồ án",
      "Friday 6pm Team dinner",
      "next Monday 9am Standup",
      "14h họp lần thứ 2",
      "09:00 ôn chương thứ 5",
      "16h họp tại phòng T6",
    ].join("\n");

    const parsed = parseNoteScheduleLines(content, ref, []);
    expect(parsed).toHaveLength(19);

    // 18h thứ 6 đi họp nhóm -> Thứ 6, 11/12/2026 18:00
    expect(parsed[0]).toMatchObject({ timeLabel: "18:00", title: "đi họp nhóm" });
    expect(parsed[0].startAt.getDate()).toBe(11);

    // thứ 6 18h nộp slide -> Thứ 6, 11/12/2026 18:00
    expect(parsed[1]).toMatchObject({ timeLabel: "18:00", title: "nộp slide" });
    expect(parsed[1].startAt.getDate()).toBe(11);

    // 9h thứ bảy -> Thứ 7, 12/12/2026 09:00
    expect(parsed[2]).toMatchObject({ timeLabel: "09:00", title: "cafe với team" });
    expect(parsed[2].startAt.getDate()).toBe(12);

    // 10h chủ nhật -> CN, 13/12/2026 10:00
    expect(parsed[3]).toMatchObject({ timeLabel: "10:00", title: "về quê" });
    expect(parsed[3].startAt.getDate()).toBe(13);

    // 8h thứ 2 -> Thứ 2, 14/12/2026 08:00
    expect(parsed[4]).toMatchObject({ timeLabel: "08:00", title: "họp giao ban" });
    expect(parsed[4].startAt.getDate()).toBe(14);

    // 18h thứ 6 tuần sau -> Thứ 6, 18/12/2026 18:00
    expect(parsed[5]).toMatchObject({ timeLabel: "18:00", title: "nộp báo cáo" });
    expect(parsed[5].startAt.getDate()).toBe(18);

    // 15h thứ 5 tuần này -> Hôm nay, 10/12/2026 15:00
    expect(parsed[6]).toMatchObject({ timeLabel: "15:00", title: "chốt điểm" });
    expect(parsed[6].startAt.getDate()).toBe(10);

    // 15h thứ 5 tuần sau -> Thứ 5, 17/12/2026 15:00
    expect(parsed[7]).toMatchObject({ timeLabel: "15:00", title: "tổng kết" });
    expect(parsed[7].startAt.getDate()).toBe(17);

    // 7h tối thứ 6 -> 11/12 19:00
    expect(parsed[8]).toMatchObject({ timeLabel: "19:00", title: "ăn liên hoan" });
    expect(parsed[8].startAt.getDate()).toBe(11);

    // tối thứ 6 7h -> 11/12 19:00
    expect(parsed[9]).toMatchObject({ timeLabel: "19:00", title: "ôn TOEIC" });
    expect(parsed[9].startAt.getDate()).toBe(11);

    // chiều thứ 7 lúc 3h30 -> 12/12 15:30
    expect(parsed[10]).toMatchObject({ timeLabel: "15:30", title: "đá bóng" });
    expect(parsed[10].startAt.getDate()).toBe(12);

    // 19h T6 -> 11/12 19:00
    expect(parsed[11]).toMatchObject({ timeLabel: "19:00", title: "review đồ án" });
    expect(parsed[11].startAt.getDate()).toBe(11);

    // 8h CN -> 13/12 08:00
    expect(parsed[12]).toMatchObject({ timeLabel: "08:00", title: "chạy bộ" });
    expect(parsed[12].startAt.getDate()).toBe(13);

    // 15h ngày 15/12 -> 15/12 15:00, stripped "ngày"
    expect(parsed[13]).toMatchObject({ timeLabel: "15:00", title: "bảo vệ đồ án" });
    expect(parsed[13].startAt.getDate()).toBe(15);

    // Friday 6pm -> 11/12 18:00
    expect(parsed[14]).toMatchObject({ timeLabel: "18:00", title: "Team dinner" });
    expect(parsed[14].startAt.getDate()).toBe(11);

    // next Monday 9am -> 14/12 09:00
    expect(parsed[15]).toMatchObject({ timeLabel: "09:00", title: "Standup" });
    expect(parsed[15].startAt.getDate()).toBe(14);

    // False-positive guards stay on today (10/12) with intact title
    expect(parsed[16]).toMatchObject({ timeLabel: "14:00", title: "họp lần thứ 2" });
    expect(parsed[16].startAt.getDate()).toBe(10);

    expect(parsed[17]).toMatchObject({ timeLabel: "09:00", title: "ôn chương thứ 5" });
    expect(parsed[17].startAt.getDate()).toBe(10);

    expect(parsed[18]).toMatchObject({ timeLabel: "16:00", title: "họp tại phòng T6" });
    expect(parsed[18].startAt.getDate()).toBe(10);
  });
});
