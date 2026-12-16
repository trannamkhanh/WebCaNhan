import type {
  GrammarDrillQuestion,
  GrammarTopicModule,
} from "@/types/domain";

export const TOEIC_GRAMMAR_MODULES: readonly GrammarTopicModule[] = [
  {
    id: "pos_reflex",
    title: "Từ loại & Công thức Phản xạ 5 giây (Part 5–6)",
    shortTitle: "Từ loại & Phản xạ",
    partFocus: "Part 5 · Part 6 (chiếm ~35% đề Đọc)",
    summaryVi:
      "Tổng hợp công thức nhìn trước–sau chỗ trống để chọn nhanh Danh – Động – Tính – Trạng từ mà không cần dịch cả câu, rút trực tiếp từ bộ giải Part 5–6.",
    formulas: [
      {
        pattern: "a / an / the / sở hữu (my, your, our, their, N's) + (ADV) + (ADJ) + N",
        meaningVi: "Cụm danh từ chuẩn: đứng ngay trước danh từ chính là tính từ hoặc danh từ phụ.",
        exampleEn: "Our direct marketing promotion reached a wider audience.",
        trapNoteVi: "Nhìn kỹ sau chỗ trống: nếu đã có Danh từ rồi thì chỗ trống thường là ADJ hoặc N phụ, không chọn thêm ADV đứng trước N.",
      },
      {
        pattern: "be / become / remain / feel / seem / find sth (to be) + ADJ",
        meaningVi: "Sau động từ nối (linking verbs) luôn dùng Tính từ mô tả trạng thái/tính chất.",
        exampleEn: "I trust that you remain interested in this job opportunity.",
        trapNoteVi: "Cẩn thận bẫy trạng từ (-ly) sau remain/feel/become — ngoại trừ khi sau chỗ trống đã có sẵn ADJ hoặc V3/ed (khi đó chọn ADV bổ nghĩa).",
      },
      {
        pattern: "V + ADV  |  ADV + V  |  ADV + ADJ  |  ADV + ADV",
        meaningVi: "Trạng từ bổ nghĩa cho Động từ, Tính từ hoặc Trạng từ khác.",
        exampleEn: "He worked extremely diligently and finished the assignment early.",
      },
      {
        pattern: "Giới từ (in, on, at, for, by, upon, without, of) + V-ing / Cụm N",
        meaningVi: "Sau giới từ không bao giờ dùng V nguyên mẫu hay động từ chia thì.",
        exampleEn: "Receipts should be submitted for processing no later than Friday.",
        trapNoteVi: "Bẫy kinh điển: 'look forward to + V-ing' (to ở đây là giới từ, không phải to V!).",
      },
      {
        pattern: "will / can / should / must / would / please / don't + V-inf",
        meaningVi: "Sau động từ khuyết thiếu, câu mệnh lệnh Please / Don't luôn dùng V nguyên mẫu.",
        exampleEn: "Would a 1:00 p.m. appointment next Tuesday work for you?",
      },
      {
        pattern: "all / many / several / these / those + N số nhiều (Ns/es)",
        meaningVi: "Lượng từ số nhiều đi với danh từ đếm được số nhiều.",
        exampleEn: "All utilities are included, and several openings remain available.",
        trapNoteVi: "Trừ danh từ KHÔNG đếm được (feedback, equipment, furniture, information) — không bao giờ thêm -s!",
      },
    ],
    quickTipsVi: [
      "Bước 1: Nhìn 4 đáp án — nếu cùng gốc từ (ví dụ: complete / completely / completion / completed) → bài từ loại, chỉ cần nhìn 2 từ trước và 2 từ sau chỗ trống.",
      "Bước 2: Nhìn thấy 'a / an / the / sở hữu + ___ + giới từ (of / in / for)' → 95% chọn Danh từ.",
      "Bước 3: Nhìn thấy 'will / can / would / to + ___' mà sau chỗ trống có tân ngữ → chọn V nguyên mẫu.",
    ],
  },
  {
    id: "tenses",
    title: "Thì động từ & Sự hòa hợp Chủ – Vị",
    shortTitle: "Thì & Hòa hợp S–V",
    partFocus: "Part 5 · Part 6",
    summaryVi:
      "6 thì cốt lõi xuất hiện lặp lại trong TOEIC (Hiện tại đơn, Hiện tại tiếp diễn, Quá khứ đơn, Hiện tại hoàn thành, Tương lai đơn, Tương lai tiếp diễn) và quy tắc chia động từ theo chủ ngữ.",
    formulas: [
      {
        pattern: "Chủ ngữ số ít / Tên công ty / V-ing làm chủ ngữ + Vs/es (is / was / has / does)",
        meaningVi: "Tên tổ chức (Stewart Packaging Company) hay Danh động từ (Working long hours) luôn chia động từ số ít.",
        exampleEn: "Running a successful museum takes certain business skills.",
        trapNoteVi: "Đừng để danh từ số nhiều đứng ngay trước động từ trong cụm giới từ đánh lừa (vd: 'The instructions for uploading pictures ARE...').",
      },
      {
        pattern: "has / have + V3/ed (since + mốc thời gian | for + khoảng thời gian | recently | over the past...)",
        meaningVi: "Hiện tại hoàn thành diễn tả việc bắt đầu trong quá khứ kéo dài hoặc còn kết quả tới hiện tại.",
        exampleEn: "Our documentation team has therefore revised the user manual.",
      },
      {
        pattern: "will + V-inf  |  will be + V-ing (tại thời điểm cụ thể trong tương lai)",
        meaningVi: "Diễn tả kế hoạch sắp diễn ra trong tháng/tuần tới.",
        exampleEn: "In June, Culler Solutions will be conducting a consumer study.",
      },
      {
        pattern: "V1 and V2 (cùng thì, cùng dạng)",
        meaningVi: "Cấu trúc song song với 'and / or': hai động từ chung chủ ngữ phải chia cùng thì.",
        exampleEn: "He worked diligently and finished his assignment ahead of schedule.",
      },
    ],
    quickTipsVi: [
      "Thấy 'since / for / already / recently / over the last decade' → ưu tiên Hiện tại hoàn thành (have/has + V3).",
      "Thấy 'last month / yesterday / in 2022 / ago' → Quá khứ đơn (V2/ed).",
      "Tìm chủ ngữ chính nằm TRƯỚC giới từ đầu tiên ('of / for / in / with') để xác định số ít hay số nhiều.",
    ],
  },
  {
    id: "passive",
    title: "Câu bị động & Phân từ (V-ed / V-ing)",
    shortTitle: "Bị động & Phân từ",
    partFocus: "Part 1 · Part 5 · Part 6",
    summaryVi:
      "Phân biệt nhanh thể chủ động – bị động dựa vào tân ngữ sau chỗ trống, cùng cặp phân từ V-ing (gây ra) vs V-ed (cảm nhận / bị tác động).",
    formulas: [
      {
        pattern: "S (vật) + be / will be / can be / should be / has been + V3/ed (+ by / giới từ)",
        meaningVi: "Khi chủ ngữ là vật và sau chỗ trống KHÔNG có tân ngữ trực tiếp → chọn Bị động.",
        exampleEn: "A fine will be imposed on drivers who park illegally.",
        trapNoteVi: "Các cụm bị động siêu phổ biến trong TOEIC: will be held, can be made, should be submitted, seats will be assigned.",
      },
      {
        pattern: "be + being + V3/ed (Hiện tại/Quá khứ tiếp diễn bị động)",
        meaningVi: "Diễn tả hành động ĐANG được thực hiện lên vật (rất hay bẫy ở cả Part 1 và Part 5).",
        exampleEn: "The third-floor hallway is currently being painted.",
      },
      {
        pattern: "V-ing (tính chất gây ra)  vs  V-ed (cảm xúc người / trạng thái đã hoàn thành)",
        meaningVi: "Instructions are confusing (gây khó hiểu) ↔ Customers are confused (cảm thấy khó hiểu); updated version (phiên bản đã cập nhật).",
        exampleEn: "You can find the updated version of the manual on our website.",
      },
      {
        pattern: "N + V3/ed (rút gọn bị động)  |  N + V-ing (rút gọn chủ động)",
        meaningVi: "Rút gọn mệnh đề quan hệ ngay sau danh từ.",
        exampleEn: "Each participant will receive a gift card valued at $100.",
      },
    ],
    quickTipsVi: [
      "Mẹo 3 giây: Sau chỗ trống có danh từ làm tân ngữ không? Có tân ngữ → Chủ động (V / V-ing); Không có tân ngữ (gặp giới từ/dấu chấm) → Bị động (be + V3/ed).",
      "Trong Part 1 Tranh cảnh quan (không có người): LOẠI ngay đáp án có 'is being + V3' vì không có ai đang tác động vào vật!",
    ],
  },
  {
    id: "relative",
    title: "Mệnh đề quan hệ (Who / Which / That / Whose)",
    shortTitle: "Mệnh đề quan hệ",
    partFocus: "Part 5 · Part 6",
    summaryVi:
      "Hệ thống hóa đại từ quan hệ theo chức năng chủ ngữ – tân ngữ – sở hữu và các quy tắc loại trừ tuyệt đối trong phòng thi.",
    formulas: [
      {
        pattern: "N (người) + who + V  |  N (người) + whom + S + V",
        meaningVi: "Who làm chủ ngữ (theo sau là động từ chia theo N phía trước); Whom làm tân ngữ.",
        exampleEn: "She wants to recruit workers who are already skilled.",
      },
      {
        pattern: "N (vật) + which / that + V (hoặc S + V)",
        meaningVi: "Which và That thay cho danh từ chỉ vật; động từ chia theo danh từ trước đại từ quan hệ.",
        exampleEn: "Participants must have a prescription that is less than two years old.",
      },
      {
        pattern: "N + whose + N + V",
        meaningVi: "Whose chỉ sự sở hữu (của người hoặc vật), luôn đứng ngay trước một danh từ không có mạo từ.",
        exampleEn: "We contacted the client whose order was delayed in transit.",
      },
      {
        pattern: "CẤM DÙNG: , that  |  giới từ (in / on / at / for) + that",
        meaningVi: "Sau dấu phẩy hoặc sau giới từ chỉ được dùng which (vật) hoặc whom (người), tuyệt đối loại that.",
        exampleEn: "The conference will be held in the hall, which is easily accessible.",
        trapNoteVi: "Cũng lưu ý rút gọn: 'drivers who park' → 'drivers parking'; ', which includes' → ', including'.",
      },
    ],
    quickTipsVi: [
      "Thấy dấu phẩy hoặc giới từ ngay trước chỗ trống → gạch ngay phương án 'that'.",
      "Thấy sau chỗ trống là Danh từ đứng trơ không có mạo từ (a/an/the) → kiểm tra ngay 'whose'.",
      "Thấy 'who/which/that + ___' → chia động từ theo danh từ đứng NGAY TRƯỚC nó (số ít hay số nhiều).",
    ],
  },
  {
    id: "connectors",
    title: "Liên từ, Giới từ & Câu điều kiện",
    shortTitle: "Liên từ & Điều kiện",
    partFocus: "Part 5 · Part 6 · Part 7",
    summaryVi:
      "Phân biệt rạch ròi nhóm Liên từ (+ Mệnh đề S + V) và Giới từ (+ Cụm danh từ / V-ing) — chuyên đề kiếm điểm chắc chắn nhất ở Part 5.",
    formulas: [
      {
        pattern: "Although / Though / Even though + S + V  ≠  Despite / In spite of + Cụm N / V-ing",
        meaningVi: "Nhượng bộ ('Mặc dù...'): phân biệt bằng cách xem phía sau có động từ chia thì hay không.",
        exampleEn: "Despite the heavy rain, turnout at the expo reached a record high.",
      },
      {
        pattern: "Because / Since / As + S + V  ≠  Because of / Due to / Owing to + Cụm N",
        meaningVi: "Nguyên nhân ('Bởi vì...'): Due to / Because of không đi với mệnh đề S + V.",
        exampleEn: "The conference was postponed due to unexpected schedule conflicts.",
      },
      {
        pattern: "While / When + S + V  ≠  During + Cụm N (khoảng thời gian/sự kiện)",
        meaningVi: "Thời gian ('Trong lúc...'): During luôn theo sau bởi danh từ sự kiện (during the press conference).",
        exampleEn: "During the press conference, he noted the demand for both drivers and mechanics.",
      },
      {
        pattern: "Cặp liên từ tương quan: both A and B | either A or B | neither A nor B | between A and B",
        meaningVi: "Nhìn phía sau thấy 'and' hay 'or' để chốt ngay cặp đi cùng trong 2 giây.",
        exampleEn: "We are seeking eyeglass wearers between the ages of 21 and 65.",
      },
      {
        pattern: "Điều kiện loại 1–2–3 & Đảo ngữ: Should + S + V-inf | Were + S + to V | Had + S + V3",
        meaningVi: "Trong email công sở TOEIC, 'Should you have any questions...' = 'If you should have any questions...'.",
        exampleEn: "Should you need assistance with your order, please contact us.",
      },
    ],
    quickTipsVi: [
      "Cứ thấy 4 đáp án có cả Although và Despite (hoặc While và During) → đếm xem vế đó có Động từ chia thì không là chọn ra ngay trong 3 giây.",
      "'In case + S + V' (phòng khi) khác với 'In case of + N' (trong trường hợp có...).",
    ],
  },
  {
    id: "error_traps",
    title: "Bẫy Lỗi Sai Kinh Điển Part 5–6",
    shortTitle: "Bẫy lỗi sai",
    partFocus: "Part 5 · Part 6",
    summaryVi:
      "Tổng hợp những bẫy dễ mất điểm oan nhất từ tài liệu Giải Thích Lỗi Sai: danh từ không đếm được, động từ + tân ngữ, giới từ cố định và so sánh.",
    formulas: [
      {
        pattern: "Danh từ KHÔNG đếm được: feedback, equipment, furniture, information, luggage, advice",
        meaningVi: "Không có dạng số nhiều (-s) và không đi với 'a / an / many'.",
        exampleEn: "We received similar feedback from other customers.",
        trapNoteVi: "Thấy đáp án 'feedbacks' hay 'equipments' → LOẠI NGAY LẬP TỨC!",
      },
      {
        pattern: "most + N số nhiều (hầu hết)  ≠  the most + ADJ (nhất - so sánh nhất)",
        meaningVi: "'most city officials' (hầu hết quan chức) khác với 'the most suitable' (phù hợp nhất).",
        exampleEn: "The announcement was met with approval by most city officials.",
      },
      {
        pattern: "Cụm giới từ / Động từ cố định: point to | depend on | in charge of | dispose of | upon completion of",
        meaningVi: "Học thuộc cụm cố định để không bị dịch word-by-word từ tiếng Việt.",
        exampleEn: "He pointed to a wave of retirements as having triggered staffing needs.",
      },
      {
        pattern: "encourage / ask / advise / require + O + to V  |  intend / decide / need / want + to V",
        meaningVi: "Phân biệt nhóm động từ theo sau bởi 'to V' và nhóm 'V-ing' (avoid, consider, finish, recommend).",
        exampleEn: "The policy is intended to encourage new parents to return to work.",
      },
    ],
    quickTipsVi: [
      "So sánh nhấn mạnh: 'much / far / significantly + ADJ-er than' (ví dụ: much higher than), không dùng 'very higher'.",
      "Đại từ nhân xưng: Trước động từ dùng chủ ngữ (we / they), sau động từ/giới từ dùng tân ngữ (us / them), trước danh từ dùng sở hữu (our / their).",
    ],
  },
];

// 32 authentic questions from "1. Trắc nghiệm B1 và B2.pdf" + 8 targeted trap drills from "2. Giải Thích Lỗi Sai.pdf"
export const TOEIC_GRAMMAR_QUESTIONS: readonly GrammarDrillQuestion[] = [
  // --- Practice Test B1 (Q131–Q146) ---
  {
    id: "g-b1-131",
    topicId: "passive",
    part: 5,
    tier: 600,
    prompt:
      "We agree with you that the instructions for uploading pictures to a mobile phone are potentially ________.",
    options: ["confusion", "to confuse", "confusing", "confused"],
    correctIndex: 2,
    formulaHint: "be + ADV + ADJ (V-ing chỉ tính chất sự vật)",
    explanationVi:
      "Chủ ngữ là 'the instructions' (bản hướng dẫn — vật) kết hợp động từ 'are' và trạng từ 'potentially' → cần tính từ mang nghĩa 'gây khó hiểu' là confusing (C). Confused (D) dùng cho cảm xúc của người.",
  },
  {
    id: "g-b1-132",
    topicId: "error_traps",
    part: 5,
    tier: 450,
    prompt: "We received similar ________ from other customers.",
    options: ["feed", "feedbacks", "feedback", "feeding"],
    correctIndex: 2,
    formulaHint: "ADJ + Danh từ không đếm được (không thêm -s)",
    explanationVi:
      "Sau tính từ 'similar' cần danh từ. 'Feedback' (phản hồi) là danh từ không đếm được nên tuyệt đối không có dạng số nhiều 'feedbacks' → chọn feedback (C).",
  },
  {
    id: "g-b1-133",
    topicId: "pos_reflex",
    part: 5,
    tier: 600,
    prompt:
      "Our documentation team has therefore revised the section ________ the type of cable and software needed in order to transfer pictures from your camera.",
    options: ["clarify", "to clarify", "clarified", "clarification"],
    correctIndex: 1,
    formulaHint: "to + V-inf diễn tả mục đích ('để làm rõ')",
    explanationVi:
      "Câu đã đủ chủ–vị chính ('has revised the section'); phía sau có cụm tân ngữ 'the type of cable...' → cần 'to clarify' (B) để diễn tả mục đích 'nhằm làm rõ loại cáp và phần mềm cần thiết'.",
  },
  {
    id: "g-b1-134",
    topicId: "passive",
    part: 5,
    tier: 450,
    prompt:
      "You can find the ________ version of the manual in the Product Information section of our Website, or we can send you a print version in the mail if you prefer.",
    options: ["updated", "updating", "update", "to update"],
    correctIndex: 0,
    formulaHint: "the + ADJ (V-ed bị động/đã hoàn tất) + N",
    explanationVi:
      "Giữa mạo từ 'the' và danh từ 'version' cần tính từ. 'Updated version' (phiên bản đã được cập nhật) mang nghĩa hoàn tất/bị động → chọn updated (A).",
  },
  {
    id: "g-b1-135",
    topicId: "error_traps",
    part: 5,
    tier: 600,
    prompt:
      "This time, I will be meeting only with the top candidates to determine who is ________ suitable for the manager position.",
    options: ["the most", "most", "many", "much"],
    correctIndex: 0,
    formulaHint: "be + the most + ADJ dài (so sánh nhất)",
    explanationVi:
      "Trong nhóm các ứng viên hàng đầu, để chọn ra người 'phù hợp nhất' với tính từ dài 'suitable', ta dùng cấu trúc so sánh nhất 'the most suitable' (A).",
  },
  {
    id: "g-b1-136",
    topicId: "pos_reflex",
    part: 5,
    tier: 450,
    prompt:
      "I believe you possess many of the ________ we are looking for.",
    options: ["quality", "qualities", "qualify", "qualified"],
    correctIndex: 1,
    formulaHint: "many of the + N số nhiều (Ns/es)",
    explanationVi:
      "Cấu trúc 'many of the + danh từ đếm được số nhiều' (nhiều trong số những phẩm chất mà chúng tôi tìm kiếm) → chọn qualities (B).",
  },
  {
    id: "g-b1-137",
    topicId: "passive",
    part: 5,
    tier: 450,
    prompt: "I trust that you remain ________ in this job opportunity.",
    options: ["interest", "interested", "interesting", "interests"],
    correctIndex: 1,
    formulaHint: "remain + ADJ (interested in + N)",
    explanationVi:
      "Sau động từ nối 'remain' cần tính từ; chủ ngữ chỉ người ('you') kết hợp cụm cố định 'interested in' (quan tâm đến) → chọn interested (B).",
  },
  {
    id: "g-b1-138",
    topicId: "pos_reflex",
    part: 5,
    tier: 450,
    prompt:
      "I look forward to ________ your vision for an efficient workplace.",
    options: ["hear", "heard", "hearing", "hears"],
    correctIndex: 2,
    formulaHint: "look forward to + V-ing (to là giới từ)",
    explanationVi:
      "Cụm kinh điển trong email TOEIC: 'look forward to + V-ing / N' (mong chờ điều gì). 'To' ở đây là giới từ nên bắt buộc chọn hearing (C).",
  },
  {
    id: "g-b1-139",
    topicId: "tenses",
    part: 5,
    tier: 600,
    prompt:
      "In June, Culler Solutions will be ________ a consumer study on behalf of Optometrica 21.",
    options: ["conduct", "conducting", "conducted", "conducts"],
    correctIndex: 1,
    formulaHint: "will be + V-ing (có tân ngữ phía sau → chủ động)",
    explanationVi:
      "Sau chỗ trống có cụm tân ngữ trực tiếp 'a consumer study' nên câu mang nghĩa chủ động (tiến hành khảo sát) ở thì tương lai tiếp diễn 'will be conducting' (B).",
  },
  {
    id: "g-b1-140",
    topicId: "relative",
    part: 5,
    tier: 450,
    prompt:
      "Participants must have a prescription that ________ less than two years old at the start of the study.",
    options: ["are", "be", "been", "is"],
    correctIndex: 3,
    formulaHint: "a prescription (số ít) + that + V số ít",
    explanationVi:
      "Đại từ quan hệ 'that' thay thế cho danh từ số ít 'a prescription' (đơn kính), vì vậy động từ chia ở hiện tại đơn số ít là is (D).",
  },
  {
    id: "g-b1-141",
    topicId: "pos_reflex",
    part: 5,
    tier: 450,
    prompt:
      "We will need to ________ a copy of the document for confirmation.",
    options: ["requests", "request", "requesting", "requested"],
    correctIndex: 1,
    formulaHint: "need to + V-inf",
    explanationVi:
      "Sau cấu trúc 'need to' cần động từ nguyên mẫu (V-inf) → chọn request (B).",
  },
  {
    id: "g-b1-142",
    topicId: "passive",
    part: 5,
    tier: 750,
    prompt:
      "Upon completion of the study, each participant will receive a gift card ________ at $100.",
    options: ["values", "valued", "valuing", "value"],
    correctIndex: 1,
    formulaHint: "Rút gọn MĐQH bị động: a gift card (which is) valued at...",
    explanationVi:
      "Câu đã có động từ chính 'will receive'. Thẻ quà tặng 'được định giá' ở mức 100 đô la (bị động, sau chỗ trống là giới từ 'at') → dùng rút gọn quá khứ phân từ valued (B).",
  },
  {
    id: "g-b1-143",
    topicId: "connectors",
    part: 5,
    tier: 450,
    prompt:
      "During the press conference, he noted the current demand for ________ drivers and mechanics.",
    options: ["but also", "either", "neither", "both"],
    correctIndex: 3,
    formulaHint: "Cặp tương quan: both A and B",
    explanationVi:
      "Nhìn phía sau có liên từ 'and' nối 'drivers and mechanics' → chọn ngay cặp tương quan 'both ... and' (D). Either đi với or, neither đi với nor.",
  },
  {
    id: "g-b1-144",
    topicId: "tenses",
    part: 5,
    tier: 750,
    prompt:
      "Besides, he pointed to a wave of employee retirements as having ________ these urgent staffing needs.",
    options: ["trigger", "triggers", "triggered", "triggering"],
    correctIndex: 2,
    formulaHint: "having + V3/ed (phân từ hoàn thành chủ động)",
    explanationVi:
      "Cấu trúc 'having + V3/ed' (đã gây ra nhu cầu nhân sự cấp bách này, có tân ngữ 'these urgent staffing needs' phía sau) → chọn triggered (C).",
  },
  {
    id: "g-b1-145",
    topicId: "pos_reflex",
    part: 5,
    tier: 450,
    prompt:
      "The announcement was met with ________ by most city officials.",
    options: ["approve", "approval", "approved", "approving"],
    correctIndex: 1,
    formulaHint: "Giới từ (with) + Danh từ",
    explanationVi:
      "Sau giới từ 'with' (được đón nhận với sự tán thành) cần một danh từ → chọn approval (B). Cụm cố định: be met with approval.",
  },
  {
    id: "g-b1-146",
    topicId: "pos_reflex",
    part: 5,
    tier: 450,
    prompt: "She wants to recruit workers who are already ________.",
    options: ["skill", "skilled", "skills", "skillfully"],
    correctIndex: 1,
    formulaHint: "be + ADV (already) + ADJ",
    explanationVi:
      "Sau động từ 'are' và trạng từ 'already' cần tính từ mô tả đặc điểm người lao động ('có tay nghề') → chọn skilled (B).",
  },

  // --- Practice Test B2 (Q131–Q146) ---
  {
    id: "g-b2-131",
    topicId: "tenses",
    part: 5,
    tier: 450,
    prompt:
      "We agree with you that the instructions for uploading pictures to a mobile phone ________ potentially confusing.",
    options: ["be", "to be", "is", "are"],
    correctIndex: 3,
    formulaHint: "Chủ ngữ chính trước giới từ 'for': the instructions (số nhiều) + are",
    explanationVi:
      "Chủ ngữ chính của mệnh đề 'that' là 'the instructions' (số nhiều, đứng trước giới từ 'for'), đừng để 'a mobile phone' ngay sát chỗ trống đánh lừa → chọn are (D).",
  },
  {
    id: "g-b2-132",
    topicId: "tenses",
    part: 5,
    tier: 450,
    prompt: "We ________ similar feedback from other customers.",
    options: ["to receive", "received", "receiving", "receives"],
    correctIndex: 1,
    formulaHint: "Chủ ngữ (We) + Động từ chia thì phù hợp",
    explanationVi:
      "Câu thiếu động từ chính chia thì. Chủ ngữ số nhiều 'We' không đi với 'receives' (D), còn 'to receive' và 'receiving' không làm động từ chính → chọn received (B).",
  },
  {
    id: "g-b2-133",
    topicId: "tenses",
    part: 5,
    tier: 450,
    prompt:
      "Our documentation team has therefore ________ the section to clarify the type of cable and software needed in order to transfer pictures from your camera.",
    options: ["revising", "revised", "revise", "revises"],
    correctIndex: 1,
    formulaHint: "has + (ADV) + V3/ed (Hiện tại hoàn thành)",
    explanationVi:
      "Trợ động từ 'has' (kèm trạng từ xen giữa 'therefore') luôn theo sau bởi quá khứ phân từ V3/ed → chọn revised (B).",
  },
  {
    id: "g-b2-134",
    topicId: "error_traps",
    part: 5,
    tier: 450,
    prompt:
      "You can find the updated version of the manual in the Product Information section of our Website, or ________ can send you a print version in the mail if you prefer.",
    options: ["us", "our", "we", "ours"],
    correctIndex: 2,
    formulaHint: "Trước động từ 'can send' cần Đại từ làm Chủ ngữ",
    explanationVi:
      "Chỗ trống đứng ngay trước động từ 'can send' nên cần đại từ chủ ngữ → chọn we (C). Us là tân ngữ, our là tính từ sở hữu, ours là đại từ sở hữu.",
  },
  {
    id: "g-b2-135",
    topicId: "relative",
    part: 5,
    tier: 600,
    prompt:
      "This time, I will be meeting only with the top candidates to determine who ________ most suitable for the manager position.",
    options: ["am", "be", "are", "is"],
    correctIndex: 3,
    formulaHint: "Mệnh đề danh từ 'who + V số ít' (chọn 1 người cho vị trí manager)",
    explanationVi:
      "Câu tìm một ứng viên phù hợp nhất cho vị trí quản lý ('the manager position'), đại từ nghi vấn 'who' đóng vai trò chủ ngữ số ít → chọn is (D).",
  },
  {
    id: "g-b2-136",
    topicId: "tenses",
    part: 5,
    tier: 450,
    prompt:
      "I believe you ________ many of the qualities we are looking for.",
    options: ["possess", "possessing", "possession", "possessed"],
    correctIndex: 0,
    formulaHint: "you + V chia hiện tại đơn (sự thật hiện tại)",
    explanationVi:
      "Trong mệnh đề 'believe (that) you...', câu thiếu động từ chính ở hiện tại đơn đi với 'you' → chọn possess (A) ('bạn sở hữu nhiều phẩm chất chúng tôi đang tìm kiếm').",
  },
  {
    id: "g-b2-137",
    topicId: "pos_reflex",
    part: 5,
    tier: 450,
    prompt:
      "I trust that you remain interested in this job opportunity. If so, would a 1:00 p.m. appointment next Tuesday ________ for you?",
    options: ["working", "worked", "work", "works"],
    correctIndex: 2,
    formulaHint: "Câu hỏi với modal verb: Would + S + V-inf?",
    explanationVi:
      "Trong câu hỏi lịch sự bắt đầu bằng trợ động từ khuyết thiếu 'Would', động từ chính luôn giữ dạng nguyên mẫu không chia → chọn work (C).",
  },
  {
    id: "g-b2-138",
    topicId: "pos_reflex",
    part: 5,
    tier: 600,
    prompt:
      "I look forward to hearing your vision for an ________ workplace.",
    options: ["effected", "effecting", "efficient", "efficiency"],
    correctIndex: 2,
    formulaHint: "an + ADJ + N (workplace)",
    explanationVi:
      "Giữa mạo từ 'an' và danh từ 'workplace' cần tính từ mang nghĩa 'hiệu quả, năng suất' → chọn efficient (C). Efficiency (D) là danh từ.",
  },
  {
    id: "g-b2-139",
    topicId: "connectors",
    part: 5,
    tier: 450,
    prompt:
      "To this end, we are seeking eyeglass wearers ________ the ages of 21 and 65.",
    options: ["from", "between", "both", "during"],
    correctIndex: 1,
    formulaHint: "between A and B (trong khoảng từ ... đến ...)",
    explanationVi:
      "Cấu trúc cố định chỉ khoảng giới hạn có 'and' phía sau ('21 and 65') là 'between ... and' (B). 'From' phải đi với 'to', không đi với 'and'.",
  },
  {
    id: "g-b2-140",
    topicId: "pos_reflex",
    part: 5,
    tier: 450,
    prompt:
      "Participants must have a ________ that is less than two years old at the start of the study.",
    options: ["prescription", "prescribe", "prescriptions", "prescribing"],
    correctIndex: 0,
    formulaHint: "a + Danh từ đếm được số ít",
    explanationVi:
      "Sau mạo từ 'a' (và có 'that is' số ít phía sau) bắt buộc dùng danh từ đếm được số ít → chọn prescription (A).",
  },
  {
    id: "g-b2-141",
    topicId: "pos_reflex",
    part: 5,
    tier: 450,
    prompt:
      "We will need to request a copy of the document for ________.",
    options: ["confirming", "being confirmed", "having confirmed", "confirmation"],
    correctIndex: 3,
    formulaHint: "Giới từ (for) + Danh từ (khi sau không có tân ngữ)",
    explanationVi:
      "Sau giới từ 'for' ở cuối câu không có tân ngữ theo sau → ưu tiên danh từ thuần 'confirmation' (D) thay vì V-ing.",
  },
  {
    id: "g-b2-142",
    topicId: "pos_reflex",
    part: 5,
    tier: 450,
    prompt:
      "Upon ________ of the study, each participant will receive a gift card valued at $100.",
    options: ["complete", "completely", "completion", "completed"],
    correctIndex: 2,
    formulaHint: "Giới từ (Upon) + Danh từ + of",
    explanationVi:
      "Cấu trúc phản xạ 3 giây: 'Upon + N + of' ('Ngay khi hoàn thành nghiên cứu') → chọn danh từ completion (C).",
  },
  {
    id: "g-b2-143",
    topicId: "connectors",
    part: 5,
    tier: 450,
    prompt:
      "________ the press conference, he noted the current demand for both drivers and mechanics.",
    options: ["During", "While", "When", "For"],
    correctIndex: 0,
    formulaHint: "During + Cụm danh từ sự kiện  ≠  While/When + S + V",
    explanationVi:
      "Sau chỗ trống là cụm danh từ 'the press conference' (không có động từ chia thì) nên không thể dùng liên từ While/When → chọn giới từ During (A).",
  },
  {
    id: "g-b2-144",
    topicId: "error_traps",
    part: 5,
    tier: 600,
    prompt:
      "Besides, he pointed ________ a wave of employee retirements as having triggered these urgent staffing needs.",
    options: ["to", "at", "for", "in"],
    correctIndex: 0,
    formulaHint: "Cụm động từ: point to sth (chỉ ra, viện dẫn nguyên nhân)",
    explanationVi:
      "'Point to + N' mang nghĩa chỉ ra/viện dẫn một yếu tố hay nguyên nhân; còn 'point at' dùng cho hành động chỉ tay vật lý → chọn to (A).",
  },
  {
    id: "g-b2-145",
    topicId: "error_traps",
    part: 5,
    tier: 600,
    prompt:
      "The announcement was met with approval by ________ city officials.",
    options: ["most", "the most", "much", "the much"],
    correctIndex: 0,
    formulaHint: "most + N số nhiều ('hầu hết')",
    explanationVi:
      "Diễn đạt 'hầu hết các quan chức thành phố' dùng 'most + danh từ số nhiều' (không có 'the'). 'The most' chỉ dùng trong so sánh nhất, còn 'much' đi với danh từ không đếm được → chọn most (A).",
  },
  {
    id: "g-b2-146",
    topicId: "pos_reflex",
    part: 5,
    tier: 450,
    prompt: "She wants to ________ workers who are already skilled.",
    options: ["recruiting", "recruited", "recruits", "recruit"],
    correctIndex: 3,
    formulaHint: "want to + V-inf",
    explanationVi:
      "Sau cấu trúc 'wants to' luôn dùng động từ nguyên mẫu → chọn recruit (D).",
  },

  // --- Targeted Part 5 & 6 Trap Drills from "2. Giải Thích Lỗi Sai.pdf" ---
  {
    id: "g-trap-01",
    topicId: "connectors",
    part: 5,
    tier: 600,
    prompt:
      "________ the outdated computers have been replaced, staff must still dispose of old files securely.",
    options: ["Despite", "In spite of", "Although", "Because of"],
    correctIndex: 2,
    formulaHint: "Although + S + V  ≠  Despite / In spite of + Cụm N",
    explanationVi:
      "Phía sau chỗ trống là một mệnh đề đầy đủ ('the outdated computers have been replaced') mang nghĩa tương phản → chọn liên từ Although (C), loại giới từ Despite/In spite of/Because of.",
  },
  {
    id: "g-trap-02",
    topicId: "connectors",
    part: 5,
    tier: 600,
    prompt:
      "Local lake levels are much higher than usual this spring ________ the abundant rainfall last month.",
    options: ["because", "due to", "although", "while"],
    correctIndex: 1,
    formulaHint: "due to + Cụm danh từ (nguyên nhân)",
    explanationVi:
      "Sau chỗ trống là cụm danh từ 'the abundant rainfall last month' (không có động từ chia thì) chỉ nguyên nhân → chọn giới từ due to (B).",
  },
  {
    id: "g-trap-03",
    topicId: "passive",
    part: 5,
    tier: 600,
    prompt:
      "Please note that payment can ________ by personal check or automatic bank withdrawal.",
    options: ["make", "be made", "making", "made"],
    correctIndex: 1,
    formulaHint: "S (vật) + can be + V3/ed (+ by...)",
    explanationVi:
      "Chủ ngữ 'payment' (khoản thanh toán) là vật, phía sau có giới từ 'by' → dùng cấu trúc bị động với modal verb: 'can be made' (B).",
  },
  {
    id: "g-trap-04",
    topicId: "relative",
    part: 5,
    tier: 750,
    prompt:
      "The annual trade conference will be held in Seattle, ________ is easily accessible by rail and air.",
    options: ["that", "where", "which", "whom"],
    correctIndex: 2,
    formulaHint: "Sau dấu phẩy + làm Chủ ngữ cho 'is' → dùng which (CẤM that)",
    explanationVi:
      "Có dấu phẩy nên loại ngay 'that' (A). Sau chỗ trống là động từ 'is' (thiếu chủ ngữ), nên không dùng trạng từ quan hệ 'where' (phải có S + V phía sau) → chọn which (C).",
  },
  {
    id: "g-trap-05",
    topicId: "tenses",
    part: 5,
    tier: 750,
    prompt:
      "________ a regional museum smoothly requires both financial discipline and strong community outreach.",
    options: ["Run", "Runs", "Running", "Ran"],
    correctIndex: 2,
    formulaHint: "V-ing làm Chủ ngữ số ít + Vs/es (requires)",
    explanationVi:
      "Động từ chính của câu là 'requires' (chia số ít), nên cụm phía trước phải là Danh động từ (Gerund) đóng vai trò chủ ngữ → chọn Running (C).",
  },
  {
    id: "g-trap-06",
    topicId: "connectors",
    part: 6,
    tier: 750,
    prompt:
      "Please keep your order number handy ________ you need to contact our support desk about delivery.",
    options: ["in case", "in case of", "despite", "due to"],
    correctIndex: 0,
    formulaHint: "in case + S + V (phòng khi)  ≠  in case of + N",
    explanationVi:
      "Phía sau là mệnh đề đầy đủ 'you need to contact...' diễn tả tình huống dự phòng → chọn liên từ in case (A). In case of chỉ đi với danh từ.",
  },
  {
    id: "g-trap-07",
    topicId: "error_traps",
    part: 6,
    tier: 600,
    prompt:
      "The company's new benefit program is intended to encourage new parents ________ to work smoothly.",
    options: ["return", "returning", "to return", "returned"],
    correctIndex: 2,
    formulaHint: "encourage + Tân ngữ + to V",
    explanationVi:
      "Cấu trúc động từ cố định rất hay gặp trong Part 5–6: 'encourage + sb + to V' (khuyến khích ai làm gì) → chọn to return (C).",
  },
  {
    id: "g-trap-08",
    topicId: "relative",
    part: 6,
    tier: 750,
    prompt:
      "A fine will be imposed on any drivers ________ illegally in the reserved loading zone.",
    options: ["park", "parking", "parked", "to parking"],
    correctIndex: 1,
    formulaHint: "Rút gọn MĐQH chủ động: drivers (who park) → drivers parking",
    explanationVi:
      "Rút gọn mệnh đề quan hệ mang nghĩa chủ động ('những tài xế đỗ xe trái phép') → chuyển 'who park' thành hiện tại phân từ parking (B).",
  },
];
