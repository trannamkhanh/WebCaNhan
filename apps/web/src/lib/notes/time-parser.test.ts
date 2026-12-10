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
    expect(parsed[18].recurrence).toBeNull();
    expect(parsed[18].completed).toBe(false);
  });

  it("parses daily, weekdays, single/multi-day weekly, and monthly recurring phrases and cleans titles", () => {
    // ref = Thu 10/12/2026 08:00
    const content = [
      "hàng ngày 21h ôn TOEIC",
      "mỗi ngày 7h30 chạy bộ",
      "every day 8am meditate",
      "daily 09:00 standup",
      "mỗi thứ 2 8h họp nhóm",
      "mỗi T2, T4, T6 7h tập gym",
      "mỗi thứ 2 và thứ 5 20h học từ vựng",
      "mỗi CN, T3, T5 6h30 chạy bộ sáng",
      "thứ 5 hàng tuần 14h đồng bộ tiến độ",
      "từ thứ 2 đến thứ 6 8h30 daily standup",
      "T2–T6 17h30 tổng kết ngày",
      "ngày làm việc 12h nghỉ trưa",
      "ngày 15 hàng tháng 10h đóng tiền nhà",
      "ngày 5 hàng tháng 9h sao kê thẻ",
      "every Friday 18:00 review",
      "09:00 Mua hàng ngày 15/12",
    ].join("\n");

    const parsed = parseNoteScheduleLines(content, ref, []);
    expect(parsed).toHaveLength(16);

    // 0: hàng ngày
    expect(parsed[0]).toMatchObject({
      timeLabel: "21:00",
      title: "ôn TOEIC",
      recurrence: { freq: "daily", interval: 1 },
      completed: false,
    });
    expect(parsed[0].startAt.getDate()).toBe(10);

    // 1..3: mỗi ngày / every day / daily
    expect(parsed[1]).toMatchObject({
      timeLabel: "07:30",
      title: "chạy bộ",
      recurrence: { freq: "daily", interval: 1 },
    });
    expect(parsed[2]).toMatchObject({
      timeLabel: "08:00",
      title: "meditate",
      recurrence: { freq: "daily", interval: 1 },
    });
    expect(parsed[3]).toMatchObject({
      timeLabel: "09:00",
      title: "standup",
      recurrence: { freq: "daily", interval: 1 },
    });

    // 4: mỗi thứ 2 8h họp nhóm -> Mon 14/12/2026
    expect(parsed[4]).toMatchObject({
      timeLabel: "08:00",
      title: "họp nhóm",
      recurrence: { freq: "weekly", interval: 1, byWeekday: [1] },
    });
    expect(parsed[4].startAt.getDate()).toBe(14);

    // 5: mỗi T2, T4, T6 7h tập gym -> Fri 11/12/2026
    expect(parsed[5]).toMatchObject({
      timeLabel: "07:00",
      title: "tập gym",
      recurrence: { freq: "weekly", interval: 1, byWeekday: [1, 3, 5] },
    });
    expect(parsed[5].startAt.getDate()).toBe(11);

    // 6: mỗi thứ 2 và thứ 5 20h học từ vựng -> Thu 10/12/2026
    expect(parsed[6]).toMatchObject({
      timeLabel: "20:00",
      title: "học từ vựng",
      recurrence: { freq: "weekly", interval: 1, byWeekday: [1, 4] },
    });
    expect(parsed[6].startAt.getDate()).toBe(10);

    // 7: mỗi CN, T3, T5 -> sorted unique [0, 2, 4], nearest Thu 10/12
    expect(parsed[7]).toMatchObject({
      timeLabel: "06:30",
      title: "chạy bộ sáng",
      recurrence: { freq: "weekly", interval: 1, byWeekday: [0, 2, 4] },
    });
    expect(parsed[7].startAt.getDate()).toBe(10);

    // 8: thứ 5 hàng tuần -> Thu 10/12
    expect(parsed[8]).toMatchObject({
      timeLabel: "14:00",
      title: "đồng bộ tiến độ",
      recurrence: { freq: "weekly", interval: 1, byWeekday: [4] },
    });
    expect(parsed[8].startAt.getDate()).toBe(10);

    // 9..11: weekdays -> Thu 10/12
    expect(parsed[9]).toMatchObject({
      timeLabel: "08:30",
      title: "daily standup",
      recurrence: { freq: "weekdays", interval: 1, byWeekday: [1, 2, 3, 4, 5] },
    });
    expect(parsed[9].startAt.getDate()).toBe(10);
    expect(parsed[10]).toMatchObject({
      timeLabel: "17:30",
      title: "tổng kết ngày",
      recurrence: { freq: "weekdays", interval: 1, byWeekday: [1, 2, 3, 4, 5] },
    });
    expect(parsed[11]).toMatchObject({
      timeLabel: "12:00",
      title: "nghỉ trưa",
      recurrence: { freq: "weekdays", interval: 1, byWeekday: [1, 2, 3, 4, 5] },
    });

    // 12: ngày 15 hàng tháng -> Dec 15, 2026
    expect(parsed[12]).toMatchObject({
      timeLabel: "10:00",
      title: "đóng tiền nhà",
      recurrence: { freq: "monthly", interval: 1, byMonthDay: 15 },
    });
    expect(parsed[12].startAt.getMonth()).toBe(11);
    expect(parsed[12].startAt.getDate()).toBe(15);

    // 13: ngày 5 hàng tháng (already passed Dec 10) -> Jan 5, 2027
    expect(parsed[13]).toMatchObject({
      timeLabel: "09:00",
      title: "sao kê thẻ",
      recurrence: { freq: "monthly", interval: 1, byMonthDay: 5 },
    });
    expect(parsed[13].startAt.getFullYear()).toBe(2027);
    expect(parsed[13].startAt.getMonth()).toBe(0);
    expect(parsed[13].startAt.getDate()).toBe(5);

    // 14: every Friday -> Fri 11/12/2026
    expect(parsed[14]).toMatchObject({
      timeLabel: "18:00",
      title: "review",
      recurrence: { freq: "weekly", interval: 1, byWeekday: [5] },
    });
    expect(parsed[14].startAt.getDate()).toBe(11);

    // 15: "Mua hàng ngày 15/12" must NOT trigger "hàng ngày"
    expect(parsed[15]).toMatchObject({
      timeLabel: "09:00",
      title: "Mua hàng",
      recurrence: null,
    });
    expect(parsed[15].startAt.getDate()).toBe(15);
  });

  it("clamps monthly day 31 in short months and picks next Monday for weekdays when referenceDate is Saturday", () => {
    const feb2026 = new Date(2026, 1, 10, 8, 0, 0);
    const feb2028 = new Date(2028, 1, 10, 8, 0, 0);
    const satRef = new Date(2026, 11, 12, 8, 0, 0); // Saturday

    const p2026 = parseNoteScheduleLines("mỗi tháng ngày 31 9h chốt sổ", feb2026, []);
    expect(p2026).toHaveLength(1);
    expect(p2026[0].startAt.getMonth()).toBe(1);
    expect(p2026[0].startAt.getDate()).toBe(28);
    expect(p2026[0].recurrence).toEqual({
      freq: "monthly",
      interval: 1,
      byMonthDay: 31,
    });

    const p2028 = parseNoteScheduleLines("hàng tháng ngày 31 9h chốt sổ", feb2028, []);
    expect(p2028).toHaveLength(1);
    expect(p2028[0].startAt.getMonth()).toBe(1);
    expect(p2028[0].startAt.getDate()).toBe(29);

    const pSat = parseNoteScheduleLines("t2-t6 8h30 standup", satRef, []);
    expect(pSat).toHaveLength(1);
    expect(pSat[0].startAt.getDate()).toBe(14); // Monday Dec 14

    const pWeeklyPrefix = parseNoteScheduleLines(
      "mỗi tuần thứ 2 8h họp giao ban\nmỗi tối thứ 6 7h ôn TOEIC",
      ref,
      []
    );
    expect(pWeeklyPrefix).toHaveLength(2);
    expect(pWeeklyPrefix[0]).toMatchObject({
      timeLabel: "08:00",
      title: "họp giao ban",
      recurrence: { freq: "weekly", interval: 1, byWeekday: [1] },
    });
    expect(pWeeklyPrefix[1]).toMatchObject({
      timeLabel: "19:00",
      title: "ôn TOEIC",
      recurrence: { freq: "weekly", interval: 1, byWeekday: [5] },
    });
  });

  it("detects checklist completion, preserves identical lineKey across [ ] <-> [x] toggles, and keeps v1 ignoredLineKeys compatibility", () => {
    const unchecked = parseNoteScheduleLines(
      "- [ ] 18h thứ 6 nộp báo cáo\n- [ ] 18h thứ 6 nộp báo cáo",
      ref,
      []
    );
    expect(unchecked).toHaveLength(2);
    expect(unchecked[0].completed).toBe(false);
    expect(unchecked[0].title).toBe("nộp báo cáo");
    expect(unchecked[0].lineKey).not.toBe(unchecked[1].lineKey);

    const toggled = parseNoteScheduleLines(
      "- [x] 18h thứ 6 nộp báo cáo\n- [ ] 18h thứ 6 nộp báo cáo",
      ref,
      []
    );
    expect(toggled).toHaveLength(2);
    expect(toggled[0].completed).toBe(true);
    expect(toggled[0].title).toBe("nộp báo cáo");
    // lineKey MUST stay identical across checkbox toggle, and duplicate line 2 must not collide
    expect(toggled[0].lineKey).toBe(unchecked[0].lineKey);
    expect(toggled[1].lineKey).toBe(unchecked[1].lineKey);
    expect(toggled[1].completed).toBe(false);

    // Supports * [X] and bare [x]
    const variants = parseNoteScheduleLines(
      "* [X] 09:00 Gửi slide\n[x] 10:00 Họp nhanh",
      ref,
      []
    );
    expect(variants[0]).toMatchObject({ completed: true, title: "Gửi slide" });
    expect(variants[1]).toMatchObject({ completed: true, title: "Họp nhanh" });

    // Muted check remains intact across toggles and honors legacy v1 hash of "- [x] ..."
    const mutedAfterToggle = parseNoteScheduleLines(
      "- [x] 18h thứ 6 nộp báo cáo",
      ref,
      [unchecked[0].lineKey]
    );
    expect(mutedAfterToggle[0].muted).toBe(true);

    // Compute what v1 legacy hash would have been for "- [x] 18h thứ 6 nộp báo cáo"
    const legacyInput = "- [x] 18h thứ 6 nộp báo cáo#0";
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    for (let i = 0; i < legacyInput.length; i += 1) {
      const code = legacyInput.charCodeAt(i);
      h1 ^= code;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= code + ((i + 1) & 0xff);
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    const legacyKey = `ln_${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0)
      .toString(16)
      .padStart(8, "0")}`;

    const legacyMuted = parseNoteScheduleLines(
      "- [x] 18h thứ 6 nộp báo cáo",
      ref,
      [legacyKey]
    );
    expect(legacyMuted[0].muted).toBe(true);
  });
});
