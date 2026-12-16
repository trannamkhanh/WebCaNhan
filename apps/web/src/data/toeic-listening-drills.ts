import type { ListeningDrill } from "@/types/domain";

export interface Part1StrategyCard {
  id: string;
  title: string;
  badge: string;
  keyRulesVi: string[];
  trapAlertsVi: string[];
}

export interface Part2WhGuideItem {
  id: string;
  whType: string;
  labelVi: string;
  targetAnswersVi: string;
  commonTrapVi: string;
  drillId: string;
}

export const PART1_STRATEGY_CARDS: readonly Part1StrategyCard[] = [
  {
    id: "p1-action",
    title: "Tranh Miêu Tả Hành Động (Có người)",
    badge: "Unit 7 · Practice Test 1–3",
    keyRulesVi: [
      "Tập trung vào thì Hiện tại tiếp diễn (is/are + V-ing): động tác tay, hướng nhìn, trang phục và vật đang cầm.",
      "Phân biệt nhóm động từ 'trạng thái đang mặc/đeo' (wearing, holding, carrying) với hành động 'đang thực hiện' (putting on, picking up, reaching for).",
      "Khi tranh có nhiều người: chú ý chủ ngữ 'Some people / Both women / One of the men' để không bị bẫy tả sai số lượng.",
    ],
    trapAlertsVi: [
      "Bẫy đồng âm: 'working' vs 'walking', 'copying' vs 'coffee', 'boarding' vs 'boring'.",
      "Bẫy suy diễn: Đáp án mô tả việc không thấy rõ trong khung hình (vd: 'getting ready for a flight') thường là bẫy.",
    ],
  },
  {
    id: "p1-scenery",
    title: "Tranh Tả Vật & Cảnh Quan (Không có người)",
    badge: "Test 6 · TEST 1–3",
    keyRulesVi: [
      "Ưu tiên cấu trúc trạng thái bị động: 'is/are + V3/ed', 'have/has been + V3/ed' (đã được đặt/xếp sẵn) và 'There is/are + N + giới từ vị trí'.",
      "Thuộc nhanh giới từ vị trí: next to, across from, leaning against, lined up along, stacked on, mounted on, overlooking.",
    ],
    trapAlertsVi: [
      "QUY TẮC VÀNG: Tranh KHÔNG có người → LOẠI NGAY mọi đáp án chứa 'is being / are being + V3' (vì không có người đang tác động vào vật!).",
      "Cẩn thận bẫy sai giới từ vị trí ('on the wall' vs 'on the floor', 'empty' vs 'occupied').",
    ],
  },
];

export const PART2_WH_GUIDE: readonly Part2WhGuideItem[] = [
  {
    id: "wh-when",
    whType: "WHEN",
    labelVi: "Thời gian",
    targetAnswersVi: "Mốc giờ, thứ/ngày, cụm 'not until...', 'as soon as...', 'by Friday'.",
    commonTrapVi: "Loại ngay Yes/No; cảnh giác bẫy trả lời nơi chốn hoặc lặp lại danh từ trong câu hỏi.",
    drillId: "drill-p2-when",
  },
  {
    id: "wh-where",
    whType: "WHERE",
    labelVi: "Địa điểm",
    targetAnswersVi: "Giới từ nơi chốn (in, on, next to, across from), tên phòng/tầng, hoặc chỉ người biết chỗ.",
    commonTrapVi: "Loại Yes/No; bẫy đồng âm 'wear / where', 'store / floor'.",
    drillId: "drill-p2-where",
  },
  {
    id: "wh-why",
    whType: "WHY / REASON",
    labelVi: "Nguyên nhân & Mục đích",
    targetAnswersVi: "Because / Since / Due to / To + V-inf, hoặc câu nêu thẳng tình huống lý do (không cần chữ 'because'!).",
    commonTrapVi: "Bẫy trả lời thời gian hoặc lặp nguyên từ khóa cuối câu hỏi.",
    drillId: "drill-p2-why",
  },
  {
    id: "wh-what-which",
    whType: "WHAT · WHICH",
    labelVi: "Sự vật & Lựa chọn",
    targetAnswersVi: "Tên vật/mục cụ thể, 'The one near...', 'Either one is fine', 'Whichever is faster'.",
    commonTrapVi: "Nghe thật kỹ danh từ đi ngay sau What/Which (What time ≠ What kind ≠ What floor).",
    drillId: "drill-p2-what-which",
  },
  {
    id: "wh-audience",
    whType: "WHO / AUDIENCE",
    labelVi: "Người & Đối tượng",
    targetAnswersVi: "Tên riêng, chức danh (the manager), phòng ban (HR), đại từ 'I am / Nobody yet', hoặc 'It hasn't been decided'.",
    commonTrapVi: "Đừng chỉ chờ tên riêng — chức danh và phòng ban xuất hiện cực nhiều trong đề 600–800+.",
    drillId: "drill-p2-audience",
  },
  {
    id: "wh-indirect",
    whType: "GIÁN TIẾP",
    labelVi: "Trần thuật & Phản hồi gián tiếp",
    targetAnswersVi: "Câu trả lời lịch sự gián tiếp ('Ask Ms. Lin', 'I haven't checked yet', 'Actually, it was canceled').",
    commonTrapVi: "Loại mọi đáp án lặp lại từ giống hệt câu hỏi nhưng lệch hoàn toàn ngữ nghĩa.",
    drillId: "drill-p2-indirect",
  },
];

export const TOEIC_EXTENDED_LISTENING_DRILLS: ListeningDrill[] = [
  // =========================================================================
  // PART 1: Tranh Hành động & Cảnh quan (4 drills)
  // =========================================================================
  {
    id: "drill-p1-action-1",
    title: "Part 1 · Tranh Hành động: Văn phòng & Hội thảo",
    part: 1,
    tier: 450,
    accents: "US · UK",
    audioUrl: "",
    ttsOnly: true,
    category: "Tranh hành động",
    sceneHintVi:
      "Khung cảnh mô phỏng: Hai nhân viên văn phòng đang đứng cạnh bàn họp, người nữ cầm tập hồ sơ chỉ vào biểu đồ trên màn hình, người nam ghi chú vào sổ tay; trên bàn có máy tính xách tay đang mở và cốc nước.",
    trapTipVi:
      "Chú ý phân biệt 'pointing at a screen' (đang chỉ màn hình) với các hành động không xảy ra như 'carrying boxes' hay 'closing a laptop'.",
    transcript: [
      {
        speaker: "Narrator",
        text: "Photo one. A: A woman is pointing toward a display screen. B: The employees are folding paper brochures. C: A man is carrying a projector out of the room. D: Everyone is leaving the conference hall.",
      },
      {
        speaker: "Narrator",
        text: "Photo two. A: A technician is repairing a broken window. B: Two colleagues are reviewing documents together at a table. C: Some chairs are being stacked in the hallway. D: A laptop has been placed on the floor.",
      },
    ],
    questions: [
      {
        id: "p1a1-q1",
        prompt: "Tranh 1: Nghe 4 câu mô tả A–D và chọn câu đúng nhất với bối cảnh văn phòng đang họp.",
        options: [
          "(A) A woman is pointing toward a display screen.",
          "(B) The employees are folding paper brochures.",
          "(C) A man is carrying a projector out of the room.",
          "(D) Everyone is leaving the conference hall.",
        ],
        correctIndex: 0,
        explanationVi:
          "Đáp án A ('pointing toward a display screen') miêu tả đúng động tác người nữ đang chỉ vào màn hình; B/C/D mô tả sai hành động.",
      },
      {
        id: "p1a1-q2",
        prompt: "Tranh 2: Nghe 4 câu mô tả A–D và chọn câu chính xác nhất.",
        options: [
          "(A) A technician is repairing a broken window.",
          "(B) Two colleagues are reviewing documents together at a table.",
          "(C) Some chairs are being stacked in the hallway.",
          "(D) A laptop has been placed on the floor.",
        ],
        correctIndex: 1,
        explanationVi:
          "Đáp án B ('reviewing documents together at a table') khớp trực tiếp cảnh hai đồng nghiệp đang cùng xem tài liệu bên bàn họp.",
      },
    ],
  },
  {
    id: "drill-p1-scenery-1",
    title: "Part 1 · Tranh Vật & Cảnh quan (Bẫy bị động)",
    part: 1,
    tier: 600,
    accents: "UK · AU",
    audioUrl: "",
    ttsOnly: true,
    category: "Tranh cảnh quan",
    sceneHintVi:
      "Khung cảnh mô phỏng (KHÔNG có người): Một sảnh chờ ngoài trời gần quán cà phê với nhiều bàn tròn và ghế gỗ xếp gọn dọc lối đi, dù che nắng mở sẵn, một vài chậu cây đặt sát tường gạch.",
    trapTipVi:
      "Tranh hoàn toàn KHÔNG có người → Gạch ngay câu có 'being + V3' (đang được ai đó làm) và chọn câu trạng thái 'are arranged / have been placed'.",
    transcript: [
      {
        speaker: "Narrator",
        text: "Photo one. A: Umbrellas are being folded by the staff. B: Tables and wooden chairs are arranged along the walkway. C: Diners are ordering beverages at the counter. D: A ladder is leaning against a tree.",
      },
      {
        speaker: "Narrator",
        text: "Photo two. A: Potted plants have been placed next to a brick wall. B: Waiters are sweeping the outdoor patio. C: Bicycles are being loaded onto a delivery truck. D: Chairs are stacked on top of the tables.",
      },
    ],
    questions: [
      {
        id: "p1s1-q1",
        prompt: "Tranh cảnh quan 1: Chọn câu mô tả đúng và tránh bẫy 'being + V3'.",
        options: [
          "(A) Umbrellas are being folded by the staff.",
          "(B) Tables and wooden chairs are arranged along the walkway.",
          "(C) Diners are ordering beverages at the counter.",
          "(D) A ladder is leaning against a tree.",
        ],
        correctIndex: 1,
        explanationVi:
          "Tranh không có người nên loại ngay A ('are being folded') và C ('Diners are ordering'). B ('are arranged along the walkway') tả đúng trạng thái bàn ghế xếp dọc lối đi.",
      },
      {
        id: "p1s1-q2",
        prompt: "Tranh cảnh quan 2: Chọn câu mô tả đúng trạng thái vật thể.",
        options: [
          "(A) Potted plants have been placed next to a brick wall.",
          "(B) Waiters are sweeping the outdoor patio.",
          "(C) Bicycles are being loaded onto a delivery truck.",
          "(D) Chairs are stacked on top of the tables.",
        ],
        correctIndex: 0,
        explanationVi:
          "A dùng thì hiện tại hoàn thành bị động ('have been placed next to a brick wall') miêu tả đúng trạng thái chậu cây đã được đặt sát tường gạch.",
      },
    ],
  },

  // =========================================================================
  // PART 2: 6 Nhóm Bẫy WH-Question đúng theo file MP3 trong D:\TOEIC
  // =========================================================================
  {
    id: "drill-p2-when",
    title: "Part 2 · Bẫy WHEN (Thời điểm & Lịch trình)",
    part: 2,
    tier: 450,
    accents: "US · CA",
    audioUrl: "",
    ttsOnly: true,
    category: "WHEN",
    trapTipVi:
      "Nghe 'When' → loại ngay Yes/No. Đáp án đúng có thể là 'Not until...', 'Right after...', 'By the end of the week'.",
    transcript: [
      {
        speaker: "Speaker A",
        text: "Question one. When will the refurbished laptops arrive at our branch?",
      },
      {
        speaker: "Speaker B",
        text: "Question two. When is the deadline to submit quarterly travel receipts?",
      },
      {
        speaker: "Speaker A",
        text: "Question three. When does the afternoon orientation session begin?",
      },
    ],
    questions: [
      {
        id: "p2-when-q1",
        prompt: "Câu 1 (When): Chọn câu phản hồi tự nhiên và đúng mốc thời gian.",
        options: [
          "By Thursday afternoon, according to the courier.",
          "At the branch next to the subway station.",
          "Yes, all laptops have been refurbished.",
          "They ordered twelve new monitors.",
        ],
        correctIndex: 0,
        explanationVi:
          "Câu hỏi 'When' yêu cầu mốc thời gian → A ('By Thursday afternoon') trả lời chính xác; B là nơi chốn, C là bẫy Yes/No + lặp từ 'refurbished'.",
      },
      {
        id: "p2-when-q2",
        prompt: "Câu 2 (When): Chọn câu phản hồi đúng.",
        options: [
          "To the accounting office on the fourth floor.",
          "No later than five o'clock this Friday.",
          "Yes, I kept the hotel receipt.",
          "About two hundred dollars in total.",
        ],
        correctIndex: 1,
        explanationVi:
          "Cụm mốc hạn quen thuộc trong TOEIC: 'No later than five o'clock this Friday' (chậm nhất 5 giờ chiều thứ Sáu này) → chọn B.",
      },
      {
        id: "p2-when-q3",
        prompt: "Câu 3 (When): Chọn câu phản hồi đúng (gián tiếp nhẹ).",
        options: [
          "In the main auditorium.",
          "Right after the lunch break ends.",
          "About thirty new employees.",
          "No, the session was very helpful.",
        ],
        correctIndex: 1,
        explanationVi:
          "'Right after the lunch break ends' (ngay sau khi giờ nghỉ trưa kết thúc) chỉ rõ thời điểm bắt đầu buổi định hướng → chọn B.",
      },
    ],
  },
  {
    id: "drill-p2-where",
    title: "Part 2 · Bẫy WHERE (Địa điểm & Chỉ dẫn)",
    part: 2,
    tier: 450,
    accents: "UK · US",
    audioUrl: "",
    ttsOnly: true,
    category: "WHERE",
    trapTipVi:
      "Nghe 'Where' → tập trung giới từ nơi chốn hoặc câu chuyển hướng ('Ask the receptionist', 'Check the directory').",
    transcript: [
      {
        speaker: "Speaker A",
        text: "Question one. Where are the extra printer cartridges stored?",
      },
      {
        speaker: "Speaker B",
        text: "Question two. Where should visitors pick up their conference badges?",
      },
      {
        speaker: "Speaker A",
        text: "Question three. Where is the regional trade fair being held this year?",
      },
    ],
    questions: [
      {
        id: "p2-where-q1",
        prompt: "Câu 1 (Where): Chọn câu trả lời chỉ đúng vị trí.",
        options: [
          "On the top shelf inside the stockroom.",
          "Every Monday morning at nine.",
          "We printed fifty copies yesterday.",
          "Yes, the printer is working again.",
        ],
        correctIndex: 0,
        explanationVi:
          "A ('On the top shelf inside the stockroom') trả lời trực tiếp vị trí cất hộp mực dự phòng.",
      },
      {
        id: "p2-where-q2",
        prompt: "Câu 2 (Where): Chọn câu trả lời đúng.",
        options: [
          "At the registration desk in the main foyer.",
          "He is wearing a blue badge.",
          "Next Tuesday at ten o'clock.",
          "Ms. Garcia invited thirty guests.",
        ],
        correctIndex: 0,
        explanationVi:
          "A chỉ rõ địa điểm tại bàn đăng ký ở tiền sảnh chính ('main foyer'). B là bẫy đồng âm 'wear/where' + lặp từ 'badge'.",
      },
      {
        id: "p2-where-q3",
        prompt: "Câu 3 (Where): Chọn câu trả lời đúng (phản hồi gián tiếp).",
        options: [
          "It lasts for three full days.",
          "The venue hasn't been finalized yet.",
          "Yes, it was very well attended.",
          "Because of the heavy rainfall.",
        ],
        correctIndex: 1,
        explanationVi:
          "Phản hồi gián tiếp cực hay gặp ở mốc 600–750+: 'The venue hasn't been finalized yet' (địa điểm vẫn chưa được chốt) → chọn B.",
      },
    ],
  },
  {
    id: "drill-p2-why",
    title: "Part 2 · Bẫy WHY / REASON (Nguyên nhân không cần 'Because')",
    part: 2,
    tier: 600,
    accents: "US · AU",
    audioUrl: "",
    ttsOnly: true,
    category: "WHY / REASON",
    trapTipVi:
      "Đừng chỉ săn chữ 'Because'! Đề thi thật rất hay trả lời bằng 'To + V', 'Due to...', hoặc nêu thẳng sự cố/tình huống giải thích lý do.",
    transcript: [
      {
        speaker: "Speaker A",
        text: "Question one. Why was the third-floor hallway closed this morning?",
      },
      {
        speaker: "Speaker B",
        text: "Question two. Why did Ms. Patel fly to Berlin two days early?",
      },
      {
        speaker: "Speaker A",
        text: "Question three. Why hasn't the invoice been paid yet?",
      },
    ],
    questions: [
      {
        id: "p2-why-q1",
        prompt: "Câu 1 (Why): Chọn câu nêu đúng nguyên nhân.",
        options: [
          "Painters are working on the ceiling there.",
          "It closes at six every evening.",
          "Right next to the elevator.",
          "No, the third floor is quiet.",
        ],
        correctIndex: 0,
        explanationVi:
          "A nêu thẳng lý do không cần từ 'because': thợ sơn đang thi công trần ở hành lang tầng 3 → chọn A.",
      },
      {
        id: "p2-why-q2",
        prompt: "Câu 2 (Why): Chọn câu nêu đúng mục đích.",
        options: [
          "At gate fourteen.",
          "To inspect the exhibition booth before opening day.",
          "She took the express train.",
          "Last Thursday afternoon.",
        ],
        correctIndex: 1,
        explanationVi:
          "Cấu trúc 'To + V-inf' ('để kiểm tra gian triển lãm trước ngày khai mạc') là dạng đáp án siêu phổ biến cho câu hỏi Why → chọn B.",
      },
      {
        id: "p2-why-q3",
        prompt: "Câu 3 (Why): Chọn câu giải thích hợp lý nhất.",
        options: [
          "By automatic bank transfer.",
          "Accounting is still verifying the billing amount.",
          "Yes, it was paid last month.",
          "About four hundred dollars.",
        ],
        correctIndex: 1,
        explanationVi:
          "B giải thích lý do hóa đơn chưa được thanh toán vì kế toán đang đối chiếu lại số tiền → chọn B.",
      },
    ],
  },
  {
    id: "drill-p2-what-which",
    title: "Part 2 · Bẫy WHAT – WHICH (Hỏi loại & Lựa chọn)",
    part: 2,
    tier: 600,
    accents: "US · UK",
    audioUrl: "",
    ttsOnly: true,
    category: "WHAT · WHICH",
    trapTipVi:
      "Chú ý danh từ đi ngay sau What/Which! Với câu hỏi lựa chọn 'Which A or B?', đáp án có thể là 'Either one / Neither / Whichever...'.",
    transcript: [
      {
        speaker: "Speaker A",
        text: "Question one. Which rental vehicle class would you prefer, standard or premium?",
      },
      {
        speaker: "Speaker B",
        text: "Question two. What kind of feedback did guests leave about the new website?",
      },
      {
        speaker: "Speaker A",
        text: "Question three. Which conference room is reserved for the client briefing?",
      },
    ],
    questions: [
      {
        id: "p2-ww-q1",
        prompt: "Câu 1 (Which): Chọn phản hồi tự nhiên nhất cho câu lựa chọn.",
        options: [
          "The premium one, since five of us are traveling together.",
          "Yes, I prefer renting a car.",
          "At the airport terminal.",
          "For three business days.",
        ],
        correctIndex: 0,
        explanationVi:
          "A chọn rõ hạng 'premium' kèm lý do đi 5 người; B mắc bẫy Yes/No.",
      },
      {
        id: "p2-ww-q2",
        prompt: "Câu 2 (What kind): Chọn phản hồi đúng ý.",
        options: [
          "They praised how easy it is to book rooms online.",
          "At nine o'clock tomorrow morning.",
          "Mr. Kellerman designed the logo.",
          "Yes, we updated the website.",
        ],
        correctIndex: 0,
        explanationVi:
          "Câu hỏi 'What kind of feedback' hỏi nội dung phản hồi → A nêu rõ khách khen dễ đặt phòng trực tuyến.",
      },
      {
        id: "p2-ww-q3",
        prompt: "Câu 3 (Which): Chọn phản hồi đúng.",
        options: [
          "Room 204, right across from the lounge.",
          "Yes, the client confirmed yesterday.",
          "It takes about forty minutes.",
          "Twelve brochures per table.",
        ],
        correctIndex: 0,
        explanationVi:
          "Hỏi phòng nào ('Which conference room') → A nêu rõ 'Room 204' và vị trí.",
      },
    ],
  },
  {
    id: "drill-p2-audience",
    title: "Part 2 · Bẫy WHO / AUDIENCE (Người, Chức danh & Phòng ban)",
    part: 2,
    tier: 600,
    accents: "CA · UK",
    audioUrl: "",
    ttsOnly: true,
    category: "WHO / AUDIENCE",
    trapTipVi:
      "Đáp án câu hỏi Who không chỉ là tên người — có thể là tên phòng ban ('Human Resources'), chức danh ('The lead auditor') hoặc 'I'll take care of it'.",
    transcript: [
      {
        speaker: "Speaker A",
        text: "Question one. Who is in charge of approving the marketing budget?",
      },
      {
        speaker: "Speaker B",
        text: "Question two. Who is the intended audience for Thursday's safety workshop?",
      },
      {
        speaker: "Speaker A",
        text: "Question three. Who can help me set up the ceiling projector?",
      },
    ],
    questions: [
      {
        id: "p2-who-q1",
        prompt: "Câu 1 (Who): Chọn phản hồi đúng.",
        options: [
          "The finance director reviews all requests over five thousand dollars.",
          "No, the budget hasn't increased.",
          "In the marketing department last year.",
          "Before the end of the quarter.",
        ],
        correctIndex: 0,
        explanationVi:
          "A trả lời bằng chức danh ('The finance director') — mẫu đáp án chuẩn TOEIC cho câu hỏi Who.",
      },
      {
        id: "p2-who-q2",
        prompt: "Câu 2 (Audience): Chọn câu trả lời xác định đúng đối tượng tham dự.",
        options: [
          "All newly hired warehouse and delivery staff.",
          "On Thursday at two thirty.",
          "Yes, safety helmets are mandatory.",
          "In the training auditorium.",
        ],
        correctIndex: 0,
        explanationVi:
          "Hỏi đối tượng tham dự ('intended audience') → A nêu rõ toàn bộ nhân viên kho và giao nhận mới tuyển.",
      },
      {
        id: "p2-who-q3",
        prompt: "Câu 3 (Who): Chọn phản hồi đúng.",
        options: [
          "Try calling extension 410 for IT support.",
          "The presentation slides look great.",
          "On the second floor hallway.",
          "Yes, it was projected clearly.",
        ],
        correctIndex: 0,
        explanationVi:
          "A chỉ rõ bộ phận/số nội bộ có thể hỗ trợ ('IT support' tại số 410) — dạng chỉ dẫn gián tiếp rất phổ biến.",
      },
    ],
  },
  {
    id: "drill-p2-indirect",
    title: "Part 2 · Câu Trần thuật & Bẫy Phản hồi Gián tiếp (750+)",
    part: 2,
    tier: 750,
    accents: "AU · US",
    audioUrl: "",
    ttsOnly: true,
    category: "GIÁN TIẾP",
    trapTipVi:
      "Ở 10 câu cuối Part 2, câu trả lời đúng thường KHÔNG đi thẳng vào Yes/No mà đưa thông tin thực tế hoặc gợi ý giải pháp.",
    transcript: [
      {
        speaker: "Speaker A",
        text: "Question one. The air-conditioning in the conference room feels quite warm today.",
      },
      {
        speaker: "Speaker B",
        text: "Question two. Didn't you already email the revised contract to our client?",
      },
      {
        speaker: "Speaker A",
        text: "Question three. Should we order catering from the bakery down the street?",
      },
    ],
    questions: [
      {
        id: "p2-ind-q1",
        prompt: "Câu 1 (Trần thuật): Chọn phản hồi hợp lý nhất với lời phàn nàn.",
        options: [
          "I'll ask facilities maintenance to adjust the thermostat.",
          "Yes, the weather forecast looks sunny.",
          "It's a three-day conference.",
          "Warm greetings from the team.",
        ],
        correctIndex: 0,
        explanationVi:
          "Khi người nói nêu vấn đề phòng họp nóng, phản hồi tự nhiên nhất là đề xuất hướng xử lý (gọi bảo trì chỉnh điều nhiệt) → chọn A.",
      },
      {
        id: "p2-ind-q2",
        prompt: "Câu 2 (Câu hỏi phủ định): Chọn phản hồi tự nhiên nhất.",
        options: [
          "Legal asked me to double-check one clause first.",
          "Yes, the email address is correct.",
          "A two-year service contract.",
          "No, I haven't met the new client.",
        ],
        correctIndex: 0,
        explanationVi:
          "A giải thích gián tiếp lý do chưa gửi hợp đồng: bộ phận pháp chế nhờ kiểm tra lại một điều khoản trước → chọn A.",
      },
      {
        id: "p2-ind-q3",
        prompt: "Câu 3 (Đề xuất): Chọn phản hồi phù hợp nhất.",
        options: [
          "Actually, they're closed for renovations this week.",
          "Across the street from the station.",
          "Yes, I ordered a pastry yesterday.",
          "About twenty chairs in total.",
        ],
        correctIndex: 0,
        explanationVi:
          "A phản hồi gián tiếp mang nghĩa 'không được đâu' bằng cách nêu thông tin tiệm bánh đang đóng cửa sửa chữa tuần này → chọn A.",
      },
    ],
  },

  // =========================================================================
  // PART 3 & 4 Mở rộng: Sequence, Situation, Notices, Advertisements
  // =========================================================================
  {
    id: "drill-p3-sequence",
    title: "Part 3 · Trình tự sự kiện & Khai mạc lễ hội",
    part: 3,
    tier: 600,
    accents: "US · UK",
    audioUrl: "",
    ttsOnly: true,
    category: "Trình tự",
    trapTipVi:
      "Nghe kỹ các từ nối trình tự: 'first', 'right after that', 'before the parade', 'originally... but now' để tránh chọn nhầm thứ tự.",
    transcript: [
      {
        speaker: "Woman",
        text: "Good morning, Carlos. Have we finalized the sequence of events for Saturday's community festival?",
      },
      {
        speaker: "Man",
        text: "Almost. The mayor will deliver the opening speech at ten in the main foyer, followed immediately by the downtown parade at ten thirty.",
      },
      {
        speaker: "Woman",
        text: "Great. What about the outdoor barbecue and live concert? The weather forecast mentioned a possible afternoon thunderstorm.",
      },
      {
        speaker: "Man",
        text: "Good point. If rain approaches, we'll move the concert into the civic auditorium and ask our volunteers to escort guests inside.",
      },
    ],
    questions: [
      {
        id: "p3-seq-q1",
        prompt: "What is scheduled to happen at 10:00 A.M.?",
        options: [
          "An outdoor barbecue",
          "The mayor's opening speech",
          "A downtown parade",
          "A volunteer orientation",
        ],
        correctIndex: 1,
        explanationVi:
          "Người nam nói rõ: 'The mayor will deliver the opening speech at ten' → chọn B.",
      },
      {
        id: "p3-seq-q2",
        prompt: "Why is the woman concerned about the afternoon schedule?",
        options: [
          "Turnout may be lower than expected.",
          "The auditorium is being painted.",
          "Bad weather has been forecast.",
          "Several musicians canceled late.",
        ],
        correctIndex: 2,
        explanationVi:
          "Người nữ lo ngại vì dự báo thời tiết có khả năng có cơn dông chiều ('possible afternoon thunderstorm') → chọn C.",
      },
      {
        id: "p3-seq-q3",
        prompt: "What backup plan does the man suggest?",
        options: [
          "Postponing the festival until Sunday",
          "Relocating the concert indoors",
          "Refunding ticket holders online",
          "Shortening the opening speech",
        ],
        correctIndex: 1,
        explanationVi:
          "Người nam đề xuất dời buổi hòa nhạc vào bên trong khán phòng ('move the concert into the civic auditorium') → chọn B.",
      },
    ],
  },
  {
    id: "drill-p4-notices",
    title: "Part 4 · Thông báo bảo trì tòa nhà & Quầy đồ uống",
    part: 4,
    tier: 750,
    accents: "UK · AU",
    audioUrl: "",
    ttsOnly: true,
    category: "Thông báo",
    trapTipVi:
      "Bài nói Part 4 thường có 3 câu theo đúng thứ tự: (1) Mục đích/Địa điểm thông báo → (2) Chi tiết ảnh hưởng → (3) Giải pháp thay thế hoặc hành động yêu cầu người nghe.",
    transcript: [
      {
        speaker: "Announcer",
        text: "Attention all guests and staff at the Harborview Hotel. Starting at nine o'clock tomorrow morning, our second-floor hallway and cafeteria will undergo temporary painting and energy-efficiency upgrades.",
      },
      {
        speaker: "Announcer",
        text: "During this work, the cafeteria will remain closed until four in the afternoon. However, for your comfort, we have set up a complimentary beverage and appetizer station in the south foyer.",
      },
      {
        speaker: "Announcer",
        text: "If you need assistance with room temperature or wish to order room service, please dial zero from your guest room phone. We sincerely apologize for the inconvenience and thank you for your cooperation.",
      },
    ],
    questions: [
      {
        id: "p4-not-q1",
        prompt: "Where is this announcement most likely being made?",
        options: [
          "At a grocery store",
          "At a hotel",
          "At an art gallery",
          "At a railway station",
        ],
        correctIndex: 1,
        explanationVi:
          "Ngay câu mở đầu nhắc rõ 'Harborview Hotel' và cuối bài nhắc 'guest room phone', 'room service' → chọn B.",
      },
      {
        id: "p4-not-q2",
        prompt: "What has been arranged for guests while the cafeteria is closed?",
        options: [
          "Free meal vouchers at a nearby restaurant",
          "Extended dinner hours until midnight",
          "A free refreshment station in the south foyer",
          "Complimentary airport shuttle transfers",
        ],
        correctIndex: 2,
        explanationVi:
          "Người thông báo nói rõ: 'set up a complimentary beverage and appetizer station in the south foyer' (complimentary = free; beverage & appetizer = refreshment) → chọn C.",
      },
      {
        id: "p4-not-q3",
        prompt: "What are guests instructed to do if they need room service?",
        options: [
          "Visit the front desk in person",
          "Press zero on their room telephone",
          "Submit an online request form",
          "Speak with a staff member in the hallway",
        ],
        correctIndex: 1,
        explanationVi:
          "Câu cuối nêu rõ: 'please dial zero from your guest room phone' (dial zero = press zero on telephone) → chọn B.",
      },
    ],
  },
];
