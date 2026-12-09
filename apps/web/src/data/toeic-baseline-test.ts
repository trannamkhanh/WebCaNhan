import type { DiagnosticQuestion } from "@/types/domain";

/**
 * 16-question baseline TOEIC diagnostic mini-test (4 Listening, 4 Grammar, 4 Vocabulary, 4 Reading).
 * Listening items (diag-l1..diag-l4) mirror scripts/toeic-audio-manifest.json and /audio/diag-l*.mp3.
 */
export const TOEIC_BASELINE_TEST: DiagnosticQuestion[] = [
  // --- Listening (4 items from toeic-audio-manifest.json) ---
  {
    id: "diag-l1",
    skill: "listening",
    subtopic: "Part 2 — Hỏi đáp trực tiếp",
    audioUrl: "/audio/diag-l1.mp3",
    audioScript:
      "Speaker: Has the quarterly sales report been sent to the regional director yet?",
    prompt: "Nghe câu hỏi và chọn câu trả lời phù hợp nhất:",
    options: [
      "Yes, Ms. Chen emailed it before noon.",
      "About forty-five pages in total.",
      "At the downtown conference center.",
      "Because the printer needed more ink.",
    ],
    correctIndex: 0,
    explanationVi:
      "Câu hỏi hỏi xem báo cáo doanh số quý đã được gửi cho giám đốc khu vực hay chưa; đáp án đúng xác nhận cô Chen đã gửi qua email trước buổi trưa.",
  },
  {
    id: "diag-l2",
    skill: "listening",
    subtopic: "Part 3 — Lịch họp văn phòng",
    audioUrl: "/audio/diag-l2.mp3",
    audioScript:
      "Sophie: Daniel, do we still have the budget review meeting at ten o'clock on Tuesday?\nDaniel: We actually moved it to two thirty in the afternoon in Room 4B, because the morning client presentation ran longer than planned.\nSophie: Got it. Should I send out an updated calendar invite to the accounting team?\nDaniel: Yes, please do that before five today so everyone sees the room change.",
    prompt:
      "Tại sao cuộc họp rà soát ngân sách vào thứ Ba được dời sang buổi chiều?",
    options: [
      "Phòng họp 4B chỉ trống vào buổi sáng thứ Ba.",
      "Buổi thuyết trình với khách hàng buổi sáng kéo dài hơn dự kiến.",
      "Nhóm kế toán bận hoàn thiện báo cáo trước năm giờ chiều.",
      "Lời mời lịch họp trước đó chưa được gửi đi.",
    ],
    correctIndex: 1,
    explanationVi:
      "Daniel giải thích cuộc họp chuyển sang 2 giờ 30 chiều ở phòng 4B vì buổi thuyết trình với khách hàng vào buổi sáng kéo dài hơn dự kiến.",
  },
  {
    id: "diag-l3",
    skill: "listening",
    subtopic: "Part 3 — Giao nhận & Hóa đơn",
    audioUrl: "/audio/diag-l3.mp3",
    audioScript:
      "Maya: Claire, I'm checking invoice 4820 from Metro Office Supply. It bills us for fifty chairs, but our warehouse log only lists thirty-five.\nClaire: Let me check the shipping notice. Ah, the remaining fifteen chairs are on a second truck scheduled to arrive Thursday morning.\nMaya: Thanks for verifying that. Should accounting release payment now or wait?\nClaire: Please hold the payment until Thursday afternoon once we sign off on the final delivery.",
    prompt:
      "Người phụ trách kho đề nghị bộ phận kế toán xử lý hóa đơn 4820 như thế nào?",
    options: [
      "Thanh toán ngay cho 35 chiếc ghế đã giao trước.",
      "Yêu cầu nhà cung cấp hủy đơn cho 15 chiếc ghế còn thiếu.",
      "Tạm giữ thanh toán cho đến chiều thứ Năm sau khi nhận đủ hàng.",
      "Xuất lại hóa đơn mới trong sáng thứ Năm.",
    ],
    correctIndex: 2,
    explanationVi:
      "Claire xác nhận 15 chiếc ghế còn lại giao vào sáng thứ Năm và đề nghị giữ thanh toán đến chiều thứ Năm sau khi ký nhận đủ lô hàng.",
  },
  {
    id: "diag-l4",
    skill: "listening",
    subtopic: "Part 4 — Thông báo nội bộ",
    audioUrl: "/audio/diag-l4.mp3",
    audioScript:
      "Announcement: Good morning, Greenline Logistics staff. Starting next Monday, maintenance crews will upgrade the security turnstiles in the north lobby.\nAnnouncement: Please enter through the east entrance using your updated ID badge between eight AM and six PM.\nAnnouncement: If you happen to forget your badge, stop by the reception desk on the ground floor to pick up a temporary visitor pass.",
    prompt: "Nhân viên quên thẻ ra vào từ thứ Hai tuần tới cần làm gì?",
    options: [
      "Đi qua cổng bảo trì ở sảnh phía Bắc.",
      "Đăng ký làm lại thẻ mới sau sáu giờ tối.",
      "Liên hệ bộ phận kỹ thuật để mở cửa từ xa.",
      "Ghé quầy lễ tân tầng trệt để nhận thẻ khách tạm thời.",
    ],
    correctIndex: 3,
    explanationVi:
      "Thông báo hướng dẫn nhân viên nếu quên thẻ hãy ghé quầy lễ tân tầng trệt để lấy thẻ khách tạm thời.",
  },

  // --- Grammar (4 items, Part 5) ---
  {
    id: "diag-g1",
    skill: "grammar",
    subtopic: "Part 5 — Từ loại (Word Form)",
    prompt:
      "The operations team _____ reviewed the safety checklist before opening the new warehouse wing.",
    options: ["thorough", "thoroughly", "thoroughness", "more thorough"],
    correctIndex: 1,
    explanationVi:
      "Chỗ trống đứng trước động từ 'reviewed', cần một trạng từ bổ nghĩa cho hành động rà soát kỹ lưỡng nên chọn 'thoroughly'.",
  },
  {
    id: "diag-g2",
    skill: "grammar",
    subtopic: "Part 5 — Thì động từ & Bị động",
    prompt:
      "All reimbursement requests for the annual conference _____ by the finance manager by next Friday.",
    options: [
      "will be approved",
      "have approved",
      "approving",
      "were approving",
    ],
    correctIndex: 0,
    explanationVi:
      "Chủ ngữ là vật ('reimbursement requests') kết hợp 'by + tác nhân' và mốc tương lai 'by next Friday' nên dùng thì tương lai bị động 'will be approved'.",
  },
  {
    id: "diag-g3",
    skill: "grammar",
    subtopic: "Part 5 — Liên từ & Giới từ",
    prompt:
      "_____ the heavy morning rain, the outdoor product showcase attracted more than two hundred local buyers.",
    options: ["Although", "Whereas", "Despite", "Unless"],
    correctIndex: 2,
    explanationVi:
      "Theo sau chỗ trống là một cụm danh từ ('the heavy morning rain'), không phải mệnh đề có chủ-vị nên cần giới từ 'Despite' (mặc dù).",
  },
  {
    id: "diag-g4",
    skill: "grammar",
    subtopic: "Part 5 — Đại từ quan hệ & Hòa hợp chủ vị",
    prompt:
      "Ms. Takahashi, _____ oversees regional supplier contracts, will lead Thursday's procurement workshop.",
    options: ["whom", "whose", "which", "who"],
    correctIndex: 3,
    explanationVi:
      "Mệnh đề quan hệ không xác định bổ nghĩa cho người ('Ms. Takahashi') và đóng vai trò chủ ngữ cho động từ 'oversees' nên dùng 'who'.",
  },

  // --- Vocabulary (4 items, Part 5/6) ---
  {
    id: "diag-v1",
    skill: "vocabulary",
    subtopic: "Part 5 — Thuật ngữ hợp đồng",
    prompt:
      "Before signing the lease, please verify that the parking _____ in Section 4 matches our agreed monthly rate.",
    options: ["clause", "receipt", "ticket", "luggage"],
    correctIndex: 0,
    explanationVi:
      "'clause' nghĩa là điều khoản trong hợp đồng thuê mặt bằng ('lease'), phù hợp ngữ cảnh kiểm tra mục 4 trước khi ký.",
  },
  {
    id: "diag-v2",
    skill: "vocabulary",
    subtopic: "Part 5 — Vận hành & Hậu cần",
    prompt:
      "To prevent shipping delays during peak season, the distribution center decided to _____ its packing workflow.",
    options: ["hesitate", "streamline", "postpone", "cancel"],
    correctIndex: 1,
    explanationVi:
      "'streamline' có nghĩa là tinh gọn/tối ưu quy trình làm việc nhằm giảm chậm trễ giao hàng trong mùa cao điểm.",
  },
  {
    id: "diag-v3",
    skill: "vocabulary",
    subtopic: "Part 6 — Ngữ cảnh thông báo tài chính",
    passage:
      "Memo: Quarterly Expense Policy Update\nTo streamline end-of-month closing, employees must submit digital receipts within five business days after returning from a trip. Any claims lacking itemized hotel invoices will be returned for _____ before payout.",
    prompt: "Chọn từ phù hợp nhất để điền vào chỗ trống trong bản ghi nhớ:",
    options: ["celebration", "departure", "clarification", "manufacture"],
    correctIndex: 2,
    explanationVi:
      "Hồ sơ thiếu hóa đơn chi tiết sẽ bị trả lại để làm rõ bổ sung thông tin ('clarification') trước khi chi trả.",
  },
  {
    id: "diag-v4",
    skill: "vocabulary",
    subtopic: "Part 6 — Ngữ cảnh kế hoạch dự án",
    passage:
      "To: Product Launch Committee\nThanks to early feedback from pilot customers, our engineering team resolved the battery issue ahead of schedule. As a result, we remain _____ to ship the updated units on October 15.",
    prompt: "Chọn cụm từ phù hợp nhất để hoàn chỉnh câu thông báo tiến độ:",
    options: ["out of order", "in doubt", "under repair", "on track"],
    correctIndex: 3,
    explanationVi:
      "'on track' diễn đạt đúng tiến độ dự kiến ('remain on track to ship...'), khớp với ý đội ngũ đã xử lý sự cố sớm hơn kế hoạch.",
  },

  // --- Reading (4 items, Part 7) ---
  {
    id: "diag-r1",
    skill: "reading",
    subtopic: "Part 7 — Đọc hiểu email nội bộ",
    passage:
      "Subject: Revised Shuttle Schedule for Westside Campus\nFrom: Facilities Office\n\nStarting Monday, May 12, the morning employee shuttle departing from Oakridge Station will leave at 7:40 A.M. instead of 7:50 A.M. to avoid heavy road construction near Elm Avenue. Afternoon return trips from Building C remain unchanged at 5:30 P.M. and 6:15 P.M. Please show your staff badge when boarding.",
    prompt: "Vì sao chuyến xe buýt nội bộ buổi sáng khởi hành sớm hơn 10 phút?",
    options: [
      "Để tránh khu vực thi công đường gần đại lộ Elm.",
      "Do tòa nhà C mở cửa sớm hơn từ ngày 12 tháng 5.",
      "Để kịp kết hợp với chuyến xe chiều lúc 5 giờ 30.",
      "Vì ga Oakridge tạm đóng cửa sửa chữa cổng vào.",
    ],
    correctIndex: 0,
    explanationVi:
      "Thông báo nêu rõ xe rời ga Oakridge lúc 7:40 thay vì 7:50 nhằm tránh công trình thi công đường đông đúc gần đại lộ Elm.",
  },
  {
    id: "diag-r2",
    skill: "reading",
    subtopic: "Part 7 — Tra cứu chi tiết email",
    passage:
      "Subject: Revised Shuttle Schedule for Westside Campus\nFrom: Facilities Office\n\nStarting Monday, May 12, the morning employee shuttle departing from Oakridge Station will leave at 7:40 A.M. instead of 7:50 A.M. to avoid heavy road construction near Elm Avenue. Afternoon return trips from Building C remain unchanged at 5:30 P.M. and 6:15 P.M. Please show your staff badge when boarding.",
    prompt: "Điều gì KHÔNG thay đổi theo thông báo của bộ phận Cơ sở vật chất?",
    options: [
      "Giờ xuất bến buổi sáng tại ga Oakridge.",
      "Các chuyến xe chiều về từ tòa nhà C.",
      "Tuyến đường đi qua đại lộ Elm vào buổi sáng.",
      "Thời hạn đăng ký thẻ nhân viên mới.",
    ],
    correctIndex: 1,
    explanationVi:
      "Đoạn văn viết: 'Afternoon return trips from Building C remain unchanged at 5:30 P.M. and 6:15 P.M.' — giờ xe chiều không thay đổi.",
  },
  {
    id: "diag-r3",
    skill: "reading",
    subtopic: "Part 7 — Thông báo khách hàng & Bảo hành",
    passage:
      "HarborPrint Customer Notice\n\nCustomers who purchased the Compact Laser Printer Model L200 between January and March may request a complimentary firmware update kit through our support portal until June 30. While the printer operates normally without the kit, installing the update reduces warm-up time by 20 percent. Online orders ship within three business days.",
    prompt: "Bộ cập nhật phần mềm của máy in Model L200 mang lại lợi ích gì?",
    options: [
      "Tăng thời gian bảo hành chính hãng thêm một năm.",
      "Tặng kèm hộp mực thay thế khi đặt hàng trực tuyến.",
      "Giảm 20 phần trăm thời gian khởi động làm nóng máy.",
      "Sửa lỗi kẹt giấy cho các mẫu máy sản xuất sau tháng Sáu.",
    ],
    correctIndex: 2,
    explanationVi:
      "Thông báo ghi rõ việc cài bản cập nhật giúp giảm thời gian làm nóng máy ('reduces warm-up time by 20 percent').",
  },
  {
    id: "diag-r4",
    skill: "reading",
    subtopic: "Part 7 — Suy luận điều kiện áp dụng",
    passage:
      "HarborPrint Customer Notice\n\nCustomers who purchased the Compact Laser Printer Model L200 between January and March may request a complimentary firmware update kit through our support portal until June 30. While the printer operates normally without the kit, installing the update reduces warm-up time by 20 percent. Online orders ship within three business days.",
    prompt: "Khách hàng cần làm gì để nhận bộ cập nhật miễn phí?",
    options: [
      "Mang máy in đến trung tâm bảo hành trước cuối tháng Ba.",
      "Chứng minh máy in bị lỗi không thể hoạt động bình thường.",
      "Thanh toán phí vận chuyển tiêu chuẩn trong ba ngày làm việc.",
      "Gửi yêu cầu qua cổng hỗ trợ trực tuyến trước hết ngày 30 tháng Sáu.",
    ],
    correctIndex: 3,
    explanationVi:
      "Khách hàng mua máy từ tháng 1 đến tháng 3 có thể yêu cầu miễn phí ('complimentary') qua cổng hỗ trợ ('support portal') đến hết ngày 30 tháng Sáu.",
  },
];
