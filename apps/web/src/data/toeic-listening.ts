import type { ListeningDrill } from "@/types/domain";
import { TOEIC_EXTENDED_LISTENING_DRILLS } from "./toeic-listening-drills";

const CORE_LISTENING_DRILLS: ListeningDrill[] = [
  {
    id: "drill-1",
    title: "Hỏi đáp nhanh: Lịch họp & Lễ tân",
    part: 2,
    tier: 450,
    accents: "US · UK",
    audioUrl: "/audio/drill-1.mp3",
    transcript: [
      {
        speaker: "Speaker A",
        text: "Question one. Where should I leave the signed delivery forms?",
      },
      {
        speaker: "Speaker B",
        text: "Question two. When does the new marketing intern start?",
      },
      {
        speaker: "Speaker A",
        text: "Question three. Would you like me to reserve the corner conference room?",
      },
    ],
    questions: [
      {
        id: "d1-q1",
        prompt:
          "Câu hỏi 1: Chọn câu phản hồi tự nhiên và chính xác nhất cho câu vừa nghe.",
        options: [
          "Please place them in the blue tray at reception.",
          "Yes, we deliver office supplies every Tuesday.",
          "Sign up before four o'clock this afternoon.",
          "No, I haven't read the meeting form yet.",
        ],
        correctIndex: 0,
        explanationVi:
          "Câu hỏi bắt đầu bằng 'Where' hỏi vị trí để phiếu giao nhận đã ký; đáp án A chỉ rõ vị trí ở khay xanh tại quầy lễ tân.",
      },
      {
        id: "d1-q2",
        prompt:
          "Câu hỏi 2: Chọn câu phản hồi tự nhiên và chính xác nhất cho câu vừa nghe.",
        options: [
          "In the human resources office on the third floor.",
          "Next Monday morning, right after orientation.",
          "She worked on the marketing brochure.",
          "Yes, it was a very helpful presentation.",
        ],
        correctIndex: 1,
        explanationVi:
          "Câu hỏi bắt đầu bằng 'When' hỏi thời điểm thực tập sinh mới bắt đầu làm việc; đáp án B nêu rõ mốc thời gian sáng thứ Hai tuần tới.",
      },
      {
        id: "d1-q3",
        prompt:
          "Câu hỏi 3: Chọn câu phản hồi tự nhiên và chính xác nhất cho câu vừa nghe.",
        options: [
          "The corner cafe closes at seven tonight.",
          "I reserved a hotel room near the airport.",
          "That would be helpful, since six clients are joining.",
          "He usually attends the weekly conference.",
        ],
        correctIndex: 2,
        explanationVi:
          "Câu hỏi 'Would you like me to...' là lời đề nghị giúp đặt phòng họp; đáp án C đồng ý lịch sự và nêu lý do có sáu khách hàng tham dự.",
      },
    ],
  },
  {
    id: "drill-2",
    title: "Hỏi đáp gián tiếp: Giao nhận & Công tác",
    part: 2,
    tier: 600,
    accents: "US · AU",
    audioUrl: "/audio/drill-2.mp3",
    transcript: [
      {
        speaker: "Speaker A",
        text: "Question one. Who is picking up our visitor from the train station?",
      },
      {
        speaker: "Speaker B",
        text: "Question two. Why hasn't the printer technician arrived yet?",
      },
      {
        speaker: "Speaker A",
        text: "Question three. Could you send me the updated travel expense form?",
      },
    ],
    questions: [
      {
        id: "d2-q1",
        prompt:
          "Câu hỏi 1: Chọn phản hồi phù hợp nhất cho câu hỏi về người phụ trách.",
        options: [
          "The express train leaves from platform four.",
          "Please pick a seat near the window.",
          "David sent an email saying he's already on his way.",
          "Yes, the client visited us last month.",
        ],
        correctIndex: 2,
        explanationVi:
          "Câu hỏi dùng 'Who' hỏi người ra ga đón khách; đáp án C chỉ rõ David đã gửi email báo đang trên đường đi, tránh bẫy lặp từ 'train' và 'pick'.",
      },
      {
        id: "d2-q2",
        prompt: "Câu hỏi 2: Chọn phản hồi phù hợp nhất cho câu hỏi lý do.",
        options: [
          "We bought three boxes of color ink cartridges.",
          "No, the technician works on Fridays.",
          "The reception desk is near the main elevator.",
          "His earlier repair job in Midtown ran over schedule.",
        ],
        correctIndex: 3,
        explanationVi:
          "Câu hỏi dùng 'Why' hỏi nguyên nhân kỹ thuật viên máy in chưa đến; đáp án D giải thích ca sửa trước đó của anh ấy bị kéo dài quá giờ dự kiến.",
      },
      {
        id: "d2-q3",
        prompt: "Câu hỏi 3: Chọn phản hồi phù hợp nhất cho câu yêu cầu.",
        options: [
          "Sure, I'll forward the link right after this call.",
          "The flight to Singapore was quite expensive.",
          "Forms must be signed in black ink only.",
          "We stayed at a hotel near the convention center.",
        ],
        correctIndex: 0,
        explanationVi:
          "Câu 'Could you send me...' là lời nhờ gửi biểu mẫu công tác phí mới; đáp án A đồng ý chuyển liên kết ngay sau cuộc gọi.",
      },
    ],
  },
  {
    id: "drill-3",
    title: "Hội thoại: Đổi phòng họp & Thiết bị",
    part: 3,
    tier: 600,
    accents: "US · UK",
    audioUrl: "/audio/drill-3.mp3",
    transcript: [
      {
        speaker: "Claire",
        text: "Mark, have you checked the room schedule for our two o'clock product demo?",
      },
      {
        speaker: "Mark",
        text: "Actually, yes. The finance team booked Conference Room B until three, so we'll need to relocate.",
      },
      {
        speaker: "Claire",
        text: "That's tight. Is Room 304 available? We'll need a projector and seating for twelve people.",
      },
      {
        speaker: "Mark",
        text: "I already reserved Room 304 for us, and IT confirmed the projector is working. Could you email the updated room number to our guests?",
      },
      {
        speaker: "Claire",
        text: "Of course. I'll send the message right away and bring extra printed handouts.",
      },
    ],
    questions: [
      {
        id: "d3-q1",
        prompt: "Vì sao hai người nói phải chuyển sang phòng họp khác?",
        options: [
          "Phòng họp B đã được nhóm tài chính đặt đến ba giờ.",
          "Máy chiếu ở phòng họp B bị hỏng ngay trước giờ họp.",
          "Số lượng khách tham dự vượt quá ba mươi người.",
          "Nhân viên kỹ thuật yêu cầu bảo trì tầng hai.",
        ],
        correctIndex: 0,
        explanationVi:
          "Mark cho biết nhóm tài chính đã đặt Conference Room B cho đến 3 giờ nên buổi giới thiệu lúc 2 giờ phải chuyển địa điểm.",
      },
      {
        id: "d3-q2",
        prompt: "Phòng 304 hiện có điều kiện gì phù hợp?",
        options: [
          "Nằm ngay cạnh văn phòng của bộ phận tài chính.",
          "Đã được đặt giữ chỗ và có máy chiếu hoạt động ổn định.",
          "Có sẵn bộ tài liệu in cho tất cả khách mời.",
          "Có sức chứa tối đa dành cho tám người.",
        ],
        correctIndex: 1,
        explanationVi:
          "Mark xác nhận anh đã đặt trước phòng 304 và bộ phận kỹ thuật đã kiểm tra máy chiếu hoạt động tốt.",
      },
      {
        id: "d3-q3",
        prompt: "Cô Claire sẽ làm gì ngay sau cuộc trao đổi?",
        options: [
          "Nhờ bộ phận kỹ thuật lắp đặt lại máy chiếu ở phòng 304.",
          "Dời lịch giới thiệu sản phẩm sang sáng ngày mai.",
          "Gửi email báo số phòng mới cho khách và mang thêm tài liệu in.",
          "Liên hệ nhóm tài chính để xin mượn thêm ghế ngồi.",
        ],
        correctIndex: 2,
        explanationVi:
          "Claire trả lời sẽ gửi ngay thông báo số phòng cập nhật qua email cho khách và mang thêm bản in tài liệu.",
      },
    ],
  },
  {
    id: "drill-4",
    title: "Hội thoại: Đơn hàng giao chậm & Vận chuyển",
    part: 3,
    tier: 750,
    accents: "UK · AU",
    audioUrl: "/audio/drill-4.mp3",
    transcript: [
      {
        speaker: "Hannah",
        text: "Liam, the display banners from Apex Print haven't cleared customs yet, and our trade show booth opens Friday morning.",
      },
      {
        speaker: "Liam",
        text: "Wait, didn't they ship all four crates last Tuesday?",
      },
      {
        speaker: "Hannah",
        text: "They did, though two crates were held for inspection. The good news is our tabletop brochures arrived this morning.",
      },
      {
        speaker: "Liam",
        text: "Let's not risk missing the opening. Call Apex Print and ask them to reprint two banner stands locally using express courier.",
      },
      {
        speaker: "Hannah",
        text: "Good idea. I'll send over the print files and confirm the extra rush fee with procurement first.",
      },
    ],
    questions: [
      {
        id: "d4-q1",
        prompt: "Vấn đề chính mà hai người đang xử lý là gì?",
        options: [
          "Toàn bộ ấn phẩm giới thiệu sản phẩm bị thất lạc khi giao.",
          "Hai kiện băng-rôn trưng bày bị giữ lại kiểm tra hải quan trước ngày triển lãm.",
          "Xưởng in Apex Print gửi nhầm kích thước phông nền sân khấu.",
          "Gian hàng hội chợ bị lùi lịch khai mạc sang tuần kế tiếp.",
        ],
        correctIndex: 1,
        explanationVi:
          "Hannah nêu rõ hai trong bốn kiện hàng băng-rôn từ Apex Print đang bị giữ lại kiểm tra hải quan trong khi gian hàng khai mạc vào sáng thứ Sáu.",
      },
      {
        id: "d4-q2",
        prompt: "Vật phẩm nào đã giao tới văn phòng vào sáng nay?",
        options: [
          "Các tập tài liệu giới thiệu đặt bàn.",
          "Bốn kiện khung treo băng-rôn cỡ lớn.",
          "Thẻ nhân sự dùng cho hội chợ thương mại.",
          "Biên bản thông quan từ đơn vị vận tải.",
        ],
        correctIndex: 0,
        explanationVi:
          "Hannah nhắc chi tiết tích cực là các tập tài liệu đặt bàn ('tabletop brochures') đã được giao tới vào sáng nay.",
      },
      {
        id: "d4-q3",
        prompt: "Cô Hannah dự định làm gì trước khi xác nhận in gấp?",
        options: [
          "Tự ra cảng hàng hóa để nhận hai kiện hàng đang chờ.",
          "Hủy toàn bộ đơn hàng cũ với Apex Print và yêu cầu hoàn tiền.",
          "Chuyển lịch khai mạc gian hàng sang chiều thứ Sáu.",
          "Gửi tệp in và xác nhận phụ phí giao hỏa tốc với bộ phận mua hàng.",
        ],
        correctIndex: 3,
        explanationVi:
          "Hannah đồng ý gửi tệp thiết kế in và xác nhận trước khoản phụ phí làm gấp ('rush fee') với bộ phận mua hàng ('procurement').",
      },
    ],
  },
  {
    id: "drill-5",
    title: "Thông báo nội bộ: Bảo trì hệ thống cuối tuần",
    part: 4,
    tier: 750,
    accents: "US",
    audioUrl: "/audio/drill-5.mp3",
    transcript: [
      {
        speaker: "Notice",
        text: "Attention all staff. Our information technology team will perform a scheduled server upgrade this Saturday from nine PM until three AM Sunday.",
      },
      {
        speaker: "Notice",
        text: "During this six-hour window, company email and the expense reimbursement portal will be temporarily offline.",
      },
      {
        speaker: "Notice",
        text: "If you plan to submit monthly travel claims this week, please upload all receipts before five PM on Friday.",
      },
      {
        speaker: "Notice",
        text: "Building keycards will continue to work normally, so employees working on Saturday afternoon will not be affected. Thank you for your cooperation.",
      },
    ],
    questions: [
      {
        id: "d5-q1",
        prompt: "Hoạt động nâng cấp hệ thống diễn ra trong khung giờ nào?",
        options: [
          "Sáu tiếng, từ 9 giờ tối thứ Bảy đến 3 giờ sáng Chủ nhật.",
          "Hai tiếng vào chiều thứ Sáu trước giờ tan làm.",
          "Cả ngày thứ Bảy và sáng ngày Chủ nhật.",
          "Từ 5 giờ chiều thứ Sáu đến 9 giờ tối thứ Bảy.",
        ],
        correctIndex: 0,
        explanationVi:
          "Thông báo nêu rõ việc nâng cấp máy chủ diễn ra từ 9 giờ tối thứ Bảy đến 3 giờ sáng Chủ nhật (khung giờ sáu tiếng).",
      },
      {
        id: "d5-q2",
        prompt: "Nhân viên cần hoàn tất việc gì trước 5 giờ chiều thứ Sáu?",
        options: [
          "Đăng ký lại thẻ từ ra vào tòa nhà với bộ phận an ninh.",
          "Tải lên toàn bộ hóa đơn đề nghị thanh toán công tác phí tháng.",
          "Sao lưu toàn bộ thư điện tử cá nhân sang ổ cứng ngoài.",
          "Xác nhận lịch làm thêm giờ chiều thứ Bảy với quản lý.",
        ],
        correctIndex: 1,
        explanationVi:
          "Vì cổng thanh toán chi phí sẽ tạm ngưng tối thứ Bảy, nhân viên có nhu cầu nộp hồ sơ công tác phí tuần này cần tải hóa đơn trước 5 giờ chiều thứ Sáu.",
      },
      {
        id: "d5-q3",
        prompt: "Thông báo cho biết điều gì về thẻ ra vào tòa nhà vào chiều thứ Bảy?",
        options: [
          "Tất cả cửa ra vào sẽ khóa tự động từ trưa thứ Bảy.",
          "Nhân viên cần đổi thẻ tạm tại quầy lễ tân tầng trệt.",
          "Thẻ vẫn hoạt động bình thường và không ảnh hưởng người làm chiều thứ Bảy.",
          "Chỉ quản lý bộ phận kỹ thuật mới được phép vào tòa nhà.",
        ],
        correctIndex: 2,
        explanationVi:
          "Câu cuối nhấn mạnh thẻ từ tòa nhà vẫn hoạt động bình thường nên nhân viên làm việc chiều thứ Bảy không bị ảnh hưởng.",
      },
    ],
  },
  {
    id: "drill-6",
    title: "Bản tin dự án: Điều chỉnh tiến độ ra mắt chi nhánh",
    part: 4,
    tier: 900,
    accents: "UK",
    audioUrl: "/audio/drill-6.mp3",
    transcript: [
      {
        speaker: "Director",
        text: "Good afternoon, everyone. This is Owen Reed from Regional Operations with a brief update on the Bristol branch launch.",
      },
      {
        speaker: "Director",
        text: "Although interior renovations finished ahead of schedule, the municipal fire inspection has been pushed back to the nineteenth of October.",
      },
      {
        speaker: "Director",
        text: "Consequently, we are shifting the public opening from October twenty-second to November third to allow ample time for staff safety drills.",
      },
      {
        speaker: "Director",
        text: "Please pause all local radio advertisements until Monday, when Sarah will circulate the revised promotional calendar and updated vendor timelines.",
      },
    ],
    questions: [
      {
        id: "d6-q1",
        prompt:
          "Nguyên nhân trực tiếp dẫn đến việc dời ngày khai trương chi nhánh Bristol là gì?",
        options: [
          "Quá trình cải tạo nội thất chậm tiến độ so với kế hoạch.",
          "Lịch kiểm tra an toàn cháy nổ của thành phố bị lùi sang ngày 19 tháng 10.",
          "Nhân sự cửa hàng chưa hoàn thành khóa đào tạo bán hàng.",
          "Nhà cung cấp thiết bị chưa giao kịp hàng trước cuối tháng Mười.",
        ],
        correctIndex: 1,
        explanationVi:
          "Dù phần nội thất xong sớm, lịch kiểm tra phòng cháy chữa cháy của thành phố ('municipal fire inspection') bị dời sang ngày 19/10 nên ngày khai trương phải điều chỉnh theo.",
      },
      {
        id: "d6-q2",
        prompt:
          "Vì sao công ty chọn ngày 3 tháng 11 làm mốc khai trương chính thức?",
        options: [
          "Để trùng lịch phát sóng quảng cáo trên đài phát thanh.",
          "Vì giám đốc khu vực đi công tác suốt hai tuần cuối tháng Mười.",
          "Để có đủ thời gian cho nhân viên diễn tập an toàn sau đợt kiểm tra.",
          "Để chờ hoàn tất ký kết hợp đồng thuê mặt bằng mới.",
        ],
        correctIndex: 2,
        explanationVi:
          "Người nói giải thích việc dời từ 22/10 sang 3/11 là để có đủ thời gian tổ chức các buổi diễn tập an toàn cho nhân viên ('staff safety drills').",
      },
      {
        id: "d6-q3",
        prompt: "Người nghe được yêu cầu thực hiện việc gì cho đến thứ Hai?",
        options: [
          "Gửi hóa đơn hoàn thiện nội thất trực tiếp cho cô Sarah.",
          "Liên hệ cơ quan thành phố để xin lịch kiểm tra sớm hơn.",
          "Thông báo ngày mở cửa mới cho toàn bộ đối tác cung ứng.",
          "Tạm dừng toàn bộ quảng cáo phát thanh tại địa phương.",
        ],
        correctIndex: 3,
        explanationVi:
          "Cuối bản tin, Owen đề nghị tạm dừng toàn bộ quảng cáo phát thanh địa phương cho đến thứ Hai khi Sarah gửi lịch truyền thông mới.",
      },
    ],
  },
];

export const TOEIC_LISTENING_DRILLS: ListeningDrill[] = [
  ...CORE_LISTENING_DRILLS,
  ...TOEIC_EXTENDED_LISTENING_DRILLS,
];
