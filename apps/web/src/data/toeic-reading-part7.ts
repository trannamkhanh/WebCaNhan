import type { Part7Cluster } from "@/types/domain";

export const TOEIC_PART7_CLUSTERS: readonly Part7Cluster[] = [
  // =========================================================================
  // Cluster 1 (Test 1 · Q176–180): Web page + Online form (FMRG)
  // =========================================================================
  {
    id: "p7-t1-fmrg",
    testSet: "Test 1",
    questionRange: "176–180",
    title: "Food Manager Resource Group (FMRG)",
    passageTypes: ["Trang web", "Biểu mẫu đăng ký"],
    tier: 600,
    recommendedMinutes: 5,
    documents: [
      {
        label: "Đoạn 1 · Trang web",
        meta: "www.fmrg.com/about · Home | About | Register | Connect",
        title: "Turn Your Restaurant into a Great Business",
        blocks: [
          {
            id: "fmrg-1-1",
            en: "Is your restaurant offering great food and service but struggling to make a profit? Join the Food Manager Resource Group (FMRG) and receive comprehensive training on how to manage the financial aspects of your restaurant! We have been helping restaurant operators nationwide achieve financial success for over a decade. Here is a quick summary of what FMRG offers.",
            vi: "Nhà hàng của bạn có món ăn và dịch vụ tuyệt vời nhưng đang chật vật tạo lợi nhuận? Hãy tham gia Food Manager Resource Group (FMRG) để nhận khóa đào tạo toàn diện về quản lý tài chính nhà hàng! Chúng tôi đã đồng hành cùng các chủ nhà hàng trên toàn quốc đạt thành công tài chính hơn một thập kỷ qua. Dưới đây là tóm tắt nhanh những quyền lợi FMRG mang lại.",
            evidenceFor: [176, 177],
          },
          {
            id: "fmrg-1-2",
            en: "Access to Information Resources — View a wide variety of articles, reports, and reviews written by industry professionals and aimed at helping restaurant operators achieve long-term profitability. Resources are updated every week to provide members with the most current information available.",
            vi: "Kho tài nguyên thông tin — Xem đa dạng bài viết, báo cáo và đánh giá do chuyên gia trong ngành biên soạn nhằm giúp chủ nhà hàng đạt lợi nhuận dài hạn. Nguồn thông tin được cập nhật hằng tuần để hội viên luôn nắm dữ liệu mới nhất.",
            evidenceFor: [178],
          },
          {
            id: "fmrg-1-3",
            en: "Downloadable Templates — Select from a large database of free downloadable worksheets, forms, and reporting templates that can be adapted to meet your unique operational requirements.",
            vi: "Biểu mẫu tải xuống — Lựa chọn từ kho cơ sở dữ liệu lớn gồm bảng tính, biểu mẫu và mẫu báo cáo miễn phí có thể tùy chỉnh theo nhu cầu vận hành riêng của bạn.",
          },
          {
            id: "fmrg-1-4",
            en: "Specialized Seminars — Participate in a variety of online classes covering strategies for controlling food costs, pricing menus, and managing overall finances. (Note: This special feature is available with premium memberships only.) Receive immediate access to FMRG offerings now for a one-time registration of just $99 plus a monthly membership fee of $14 (standard) or $21 (premium). Cancel at any time.",
            vi: "Hội thảo chuyên đề — Tham gia đa dạng lớp học trực tuyến về chiến lược kiểm soát chi phí nguyên liệu, định giá thực đơn và quản lý tài chính tổng thể. (Lưu ý: Quyền lợi đặc biệt này chỉ dành cho hội viên gói Cao cấp.) Truy cập ngay với phí đăng ký một lần $99 cộng phí hằng tháng $14 (Tiêu chuẩn) hoặc $21 (Cao cấp). Có thể hủy bất cứ lúc nào.",
            evidenceFor: [179],
          },
        ],
      },
      {
        label: "Đoạn 2 · Biểu mẫu trực tuyến",
        meta: "FMRG Inductee Information",
        title: "Đăng ký hội viên — Albert Ries",
        blocks: [
          {
            id: "fmrg-2-1",
            en: "Name: Albert Ries | Company: Lindon Bistro | Address: 7710 Grover St, Hampton, Virginia 23664 | E-mail: albert.ries@lindonbistro.com | Username: a.ries",
            vi: "Họ tên: Albert Ries | Công ty: Lindon Bistro | Địa chỉ: 7710 Grover St, Hampton, bang Virginia 23664 | Email: albert.ries@lindonbistro.com | Tên đăng nhập: a.ries",
          },
          {
            id: "fmrg-2-2",
            en: "Select Payment Type: $99 registration plus: [ ] $14 a month   [X] $21 a month",
            vi: "Chọn gói thanh toán: Phí đăng ký $99 cộng thêm: [ ] $14/tháng   [X] $21/tháng",
            evidenceFor: [179],
          },
          {
            id: "fmrg-2-3",
            en: "FMRG stands by our promise to provide you with the skills needed to achieve long-term financial success. If your restaurant's finances do not improve within the first year as an FMRG member, we will reimburse fifty percent of your membership fees.",
            vi: "FMRG giữ vững cam kết cung cấp kỹ năng giúp bạn đạt thành công tài chính dài hạn. Nếu tình hình tài chính nhà hàng không cải thiện trong năm đầu tiên là hội viên, chúng tôi sẽ hoàn lại 50% phí hội viên cho bạn.",
            evidenceFor: [180],
          },
        ],
      },
    ],
    questions: [
      {
        id: "p7-fmrg-176",
        number: 176,
        prompt: "What is the purpose of the Web information?",
        promptVi: "Mục đích của thông tin trên trang web là gì?",
        options: [
          "To recruit new employees",
          "To explain training requirements",
          "To review a Web page development service",
          "To describe the benefits of a membership",
        ],
        correctIndex: 3,
        evidenceDocIndex: 0,
        evidenceBlockIds: ["fmrg-1-1"],
        explanationVi:
          "Đoạn mở đầu nêu rõ 'Here is a quick summary of what FMRG offers' rồi liệt kê lần lượt 4 quyền lợi khi trở thành hội viên FMRG → chọn D.",
      },
      {
        id: "p7-fmrg-177",
        number: 177,
        prompt: "What is true about FMRG?",
        promptVi: "Điều nào đúng về tổ chức FMRG?",
        options: [
          "It is based in Hampton, Virginia.",
          "It charges a fee for each downloadable template.",
          "Its services are free to restaurant owners.",
          "It has been in business for more than 10 years.",
        ],
        correctIndex: 3,
        evidenceDocIndex: 0,
        evidenceBlockIds: ["fmrg-1-1"],
        explanationVi:
          "Câu 'achieving financial success for over a decade' (hơn một thập kỷ = more than 10 years) khớp chính xác với phương án D. Lưu ý Hampton, Virginia là địa chỉ của ông Ries, không phải trụ sở FMRG.",
      },
      {
        id: "p7-fmrg-178",
        number: 178,
        prompt: "According to the Web page information, what changes weekly?",
        promptVi: "Theo trang web, mục nào được cập nhật hằng tuần?",
        options: [
          "The items on FMRG's menu",
          "The informational resources",
          "The location of FMRG's seminars",
          "The downloadable templates",
        ],
        correctIndex: 1,
        evidenceDocIndex: 0,
        evidenceBlockIds: ["fmrg-1-2"],
        explanationVi:
          "Mục Access to Information Resources ghi rõ: 'Resources are updated every week' → tương đương 'The informational resources' (B).",
      },
      {
        id: "p7-fmrg-179",
        number: 179,
        prompt: "What is suggested about Mr. Ries?",
        promptVi: "Điều gì được suy ra về ông Ries (câu liên kết 2 đoạn)?",
        options: [
          "He has forgotten his password.",
          "He wants to find a less expensive food supplier.",
          "He is interested in taking online classes.",
          "He plans to move his business to a new location.",
        ],
        correctIndex: 2,
        evidenceDocIndex: 1,
        evidenceBlockIds: ["fmrg-2-2", "fmrg-1-4"],
        explanationVi:
          "Ở biểu mẫu (Đoạn 2), ông Ries chọn gói $21/tháng (gói Premium). Đối chiếu Đoạn 1: gói Premium có quyền lợi đặc biệt là Specialized Seminars — các lớp học trực tuyến ('online classes') → chọn C.",
      },
      {
        id: "p7-fmrg-180",
        number: 180,
        prompt: "When does FMRG provide a refund?",
        promptVi: "Khi nào FMRG thực hiện hoàn tiền?",
        options: [
          "When business profits fail to increase",
          "When businesses receive the wrong product",
          "When a food shipment is delayed",
          "When a seminar is canceled",
        ],
        correctIndex: 0,
        evidenceDocIndex: 1,
        evidenceBlockIds: ["fmrg-2-3"],
        explanationVi:
          "Đoạn cuối biểu mẫu nêu: 'If your restaurant's finances do not improve within the first year... we will reimburse fifty percent' (reimburse = provide a refund) → chọn A.",
      },
    ],
    keyVocab: [
      { word: "decade", ipa: "/ˈdekeɪd/", pos: "n.", meaningVi: "thập kỷ (10 năm)" },
      { word: "reimburse", ipa: "/ˌriːɪmˈbɜːrs/", pos: "v.", meaningVi: "hoàn tiền, bồi hoàn" },
      { word: "comprehensive", ipa: "/ˌkɑːmprɪˈhensɪv/", pos: "adj.", meaningVi: "toàn diện, đầy đủ" },
    ],
  },

  // =========================================================================
  // Cluster 2 (Test 1 · Q181–185): Dual Emails (Carrolton Courier)
  // =========================================================================
  {
    id: "p7-t1-courier",
    testSet: "Test 1",
    questionRange: "181–185",
    title: "Quảng cáo trên báo Carrolton Courier",
    passageTypes: ["Email báo giá", "Email đặt lịch"],
    tier: 600,
    recommendedMinutes: 5,
    documents: [
      {
        label: "Đoạn 1 · Email báo giá",
        meta: "From: Kavita Ganjoo (Advertising Manager) · To: Jerrold Mason · March 2",
        title: "Re: Advertising in the Carrolton Courier",
        blocks: [
          {
            id: "cc-1-1",
            en: "Dear Mr. Mason, Thank you for your interest in the Carrolton Courier. Advertising with us is a great way to reach thousands of households in Carrolton and neighboring communities twice a month. Listed below, please note our standard advertisement fees.",
            vi: "Kính gửi ông Mason, cảm ơn ông đã quan tâm tới tờ Carrolton Courier. Đăng quảng cáo với chúng tôi là cách hiệu quả để tiếp cận hàng nghìn hộ gia đình tại Carrolton và vùng lân cận hai lần mỗi tháng. Dưới đây là biểu phí quảng cáo tiêu chuẩn của chúng tôi.",
            evidenceFor: [181],
          },
          {
            id: "cc-1-2",
            en: "Standard Fees (Size | 1 Issue | 6 Issues / 3 months | 12 Issues / 6 months): Quarter page: $600 | $2,880 | $5,280. Half page: $1,100 | $5,280 | $9,600. Full page: $2,000 | $10,560 | $18,000.",
            vi: "Biểu phí tiêu chuẩn (Kích thước | 1 kỳ | 6 kỳ / 3 tháng | 12 kỳ / 6 tháng): 1/4 trang: $600 | $2,880 | $5,280. 1/2 trang: $1,100 | $5,280 | $9,600. Nguyên trang: $2,000 | $10,560 | $18,000.",
            evidenceFor: [184],
          },
          {
            id: "cc-1-3",
            en: "In addition, we remind advertisers: The Carrolton Courier is printed entirely in black and white. Graphics should be kept simple to ensure readability. We will not make any changes to images. Therefore, we ask that images be proofed carefully before they are sent to us. Payment in full is required before advertisements can be published.",
            vi: "Ngoài ra, xin lưu ý các nhà quảng cáo: Carrolton Courier in hoàn toàn đen trắng nên hình đồ họa cần đơn giản để dễ đọc. Chúng tôi sẽ không chỉnh sửa hình ảnh, vì vậy vui lòng kiểm duyệt kỹ hình trước khi gửi. Thanh toán toàn bộ được yêu cầu trước khi phát hành quảng cáo.",
            evidenceFor: [182],
          },
        ],
      },
      {
        label: "Đoạn 2 · Email phản hồi",
        meta: "From: Jerrold Mason · To: Kavita Ganjoo · March 5 · Attachment: carrolton_courier_graphic",
        title: "Re: Advertising in the Carrolton Courier",
        blocks: [
          {
            id: "cc-2-1",
            en: "Dear Ms. Ganjoo, Please find attached my advertisement for the next six issues of the Carrolton Courier. I would like to start out with a quarter-page size and will reevaluate before committing to a larger size or a longer term. Please let me know the best way to submit payment. Thank you, Jerrold Mason.",
            vi: "Gửi bà Ganjoo, vui lòng xem mẫu quảng cáo đính kèm của tôi cho sáu kỳ báo tới của Carrolton Courier. Tôi muốn bắt đầu với cỡ 1/4 trang và sẽ đánh giá lại trước khi cam kết kích thước lớn hơn hoặc thời hạn dài hơn. Xin cho tôi biết cách thức thanh toán thuận tiện nhất. Cảm ơn, Jerrold Mason.",
            evidenceFor: [183, 184, 185],
          },
        ],
      },
    ],
    questions: [
      {
        id: "p7-cc-181",
        number: 181,
        prompt: "What is the purpose of the first e-mail?",
        promptVi: "Mục đích của email đầu tiên là gì?",
        options: [
          "To explain the cost of ordering photographs",
          "To describe improvements in newspaper circulation",
          "To welcome a new subscriber to a publication",
          "To provide information to a potential client",
        ],
        correctIndex: 3,
        evidenceDocIndex: 0,
        evidenceBlockIds: ["cc-1-1"],
        explanationVi:
          "Email đầu tiên gửi cho ông Mason — người đang quan tâm đăng quảng cáo ('Thank you for your interest') — để cung cấp bảng giá và quy định đăng bài → chọn D.",
      },
      {
        id: "p7-cc-182",
        number: 182,
        prompt: "What does Ms. Ganjoo indicate?",
        promptVi: "Bà Ganjoo lưu ý điều gì?",
        options: [
          "Images must be provided electronically.",
          "Advertisers should review images before submitting them.",
          "Advertisements may require editing to meet size specifications.",
          "Half-page advertisements are the most effective.",
        ],
        correctIndex: 1,
        evidenceDocIndex: 0,
        evidenceBlockIds: ["cc-1-3"],
        explanationVi:
          "'We ask that images be proofed carefully before they are sent to us' (proofed = reviewed; sent = submitted) → chọn B.",
      },
      {
        id: "p7-cc-183",
        number: 183,
        prompt: "What does Mr. Mason suggest in the second e-mail?",
        promptVi: "Ông Mason gợi ý điều gì trong email thứ hai?",
        options: [
          "He has just recently relocated to the Carrolton area.",
          "He is planning the grand opening of a new business.",
          "He may adjust the size of the advertisement in the future.",
          "He will order more advertisements if he receives a discount.",
        ],
        correctIndex: 2,
        evidenceDocIndex: 1,
        evidenceBlockIds: ["cc-2-1"],
        explanationVi:
          "Ông viết sẽ bắt đầu bằng cỡ 1/4 trang và 'will reevaluate before committing to a larger size' → có thể điều chỉnh kích thước quảng cáo về sau (C).",
      },
      {
        id: "p7-cc-184",
        number: 184,
        prompt: "How much will Mr. Mason likely be charged?",
        promptVi: "Ông Mason có khả năng sẽ phải trả bao nhiêu tiền (liên kết 2 đoạn)?",
        options: ["$600", "$2,880", "$5,280", "$10,560"],
        correctIndex: 1,
        evidenceDocIndex: 0,
        evidenceBlockIds: ["cc-1-2", "cc-2-1"],
        explanationVi:
          "Ông đặt cỡ 'quarter-page' (1/4 trang) cho 'next six issues' (6 kỳ báo). Đối chiếu bảng giá Đoạn 1: Quarter page · 6 Issues = $2,880 → chọn B.",
      },
      {
        id: "p7-cc-185",
        number: 185,
        prompt:
          'In the second e-mail, the word "term" in paragraph 1 is closest in meaning to',
        promptVi: 'Trong email thứ hai, từ "term" gần nghĩa nhất với từ nào?',
        options: ["duration", "expression", "acceptance", "condition"],
        correctIndex: 0,
        evidenceDocIndex: 1,
        evidenceBlockIds: ["cc-2-1"],
        explanationVi:
          "Cụm 'a longer term' (kỳ hạn / khoảng thời gian đăng báo dài hơn) đồng nghĩa với 'duration' (A).",
      },
    ],
    keyVocab: [
      { word: "proof", ipa: "/pruːf/", pos: "v.", meaningVi: "kiểm duyệt, rà soát lỗi trước khi in" },
      { word: "reevaluate", ipa: "/ˌriːɪˈvæljueɪt/", pos: "v.", meaningVi: "đánh giá lại" },
      { word: "term", ipa: "/tɜːrm/", pos: "n.", meaningVi: "kỳ hạn, khoảng thời gian (duration)" },
    ],
  },

  // =========================================================================
  // Cluster 3 (Test 1 · Q191–195): Triple Passage (Amo-Te Chocolate Expo)
  // =========================================================================
  {
    id: "p7-t1-amote",
    testSet: "Test 1",
    questionRange: "191–195",
    title: "Triển lãm Thực phẩm Quốc tế & Gian hàng Amo-Te",
    passageTypes: ["Bài báo", "Lịch sự kiện", "Tờ rơi"],
    tier: 750,
    recommendedMinutes: 7,
    documents: [
      {
        label: "Đoạn 1 · Bài báo",
        meta: "BERLIN · 15 August",
        title: "Chocolatier's Pavilion Mobbed",
        blocks: [
          {
            id: "amo-1-1",
            en: "The International Food Expo kicked off earlier this week, and it quickly became clear which pavilions are attracting the most interest from attendees at the weeklong event. From the moment it opened, the pavilion featuring the Brazilian chocolatier Amo-Te has been overrun with enthusiastic visitors.",
            vi: "Triển lãm Thực phẩm Quốc tế đã khai mạc đầu tuần này và nhanh chóng cho thấy gian hàng nào thu hút sự chú ý lớn nhất. Ngay từ lúc mở cửa, gian hàng của hãng sô-cô-la Brazil Amo-Te đã chật kín khách tham quan hào hứng.",
          },
          {
            id: "amo-1-2",
            en: '"We didn\'t expect to be so popular," remarked company Marketing Manager Andreas Gomes, who arrived at the expo just in time to see his company\'s artisanal confectioners explain the chocolate-making process to eager crowds. "We drew so many visitors that I had to fly in five more employees from our headquarters in Brazil to staff our busy display area."',
            vi: '"Chúng tôi không ngờ gian hàng lại hút khách đến vậy," Giám đốc Tiếp thị Andreas Gomes chia sẻ — ông vừa kịp đến triển lãm đúng lúc các nghệ nhân công ty trình diễn quy trình làm sô-cô-la cho đám đông. "Chúng tôi thu hút quá nhiều khách đến mức tôi phải điều thêm 5 nhân viên bay từ trụ sở Brazil sang trực khu trưng bày."',
            evidenceFor: [191, 192, 193],
          },
          {
            id: "amo-1-3",
            en: "Vintage products that Amo-Te no longer distributes to retailers have been released in limited quantities. One exclusively available at the Expo is the once-popular bar made from dried fruit and covered with dark chocolate, reproduced in a classic, retro-style wrapper.",
            vi: "Các dòng sản phẩm cổ điển mà Amo-Te không còn phân phối bán lẻ đã được phát hành với số lượng giới hạn. Một sản phẩm độc quyền chỉ bán tại triển lãm là thanh kẹo trái cây sấy phủ sô-cô-la đen từng rất được ưa chuộng, tái bản trong bao bì hoài cổ.",
            evidenceFor: [194],
          },
        ],
      },
      {
        label: "Đoạn 2 · Lịch sự kiện",
        meta: "International Food Expo Calendar of Key Events (10:00 A.M. – 9:00 P.M.)",
        title: "Các sự kiện chính trong tuần triển lãm",
        blocks: [
          {
            id: "amo-2-1",
            en: "10 August — Grand Opening: Official welcome from exposition director and city mayor at 12 noon in the main hall.",
            vi: "10 tháng 8 — Khai mạc: Giám đốc triển lãm và thị trưởng thành phố chào đón chính thức lúc 12 giờ trưa tại sảnh chính.",
          },
          {
            id: "amo-2-2",
            en: "12 August — Demonstration Pavilions: Companies share how their specialized products are created.",
            vi: "12 tháng 8 — Ngày Gian hàng Trình diễn: Các doanh nghiệp chia sẻ cách chế tác sản phẩm chuyên biệt của mình.",
            evidenceFor: [193],
          },
          {
            id: "amo-2-3",
            en: "15 August — Concert Day: International music and entertainment from noon to midnight. | 16 August — Award Ceremony: Recognizing the best new products.",
            vi: "15 tháng 8 — Ngày Hòa nhạc: Âm nhạc quốc tế từ trưa đến nửa đêm. | 16 tháng 8 — Lễ Trao giải: Vinh danh các sản phẩm mới xuất sắc nhất.",
          },
        ],
      },
      {
        label: "Đoạn 3 · Tờ rơi",
        meta: "Amo-Te Café Pavilion",
        title: "Expo Treats from Amo-Te",
        blocks: [
          {
            id: "amo-3-1",
            en: "Visit our shop at the rear of the pavilion and purchase some of your all-time Amo-Te favorites at bargain prices! Awaiting you there is our entire range of products, including the legendary dried-fruit and dark-chocolate Carpatho. Stock up on our current best-sellers: the nutty Nascana, the coffee-infused Vienesa, or the spicy Tallinnska.",
            vi: "Hãy ghé cửa hàng phía sau gian hàng để mua các dòng Amo-Te yêu thích với giá ưu đãi! Toàn bộ sản phẩm đang chờ bạn, gồm cả thanh Carpatho huyền thoại làm từ trái cây sấy và sô-cô-la đen. Mua thêm các vị bán chạy hiện tại: Nascana vị hạt, Vienesa vị cà phê hay Tallinnska cay nhẹ.",
            evidenceFor: [194],
          },
          {
            id: "amo-3-2",
            en: "You can also sample the new Malayna, a bittersweet confection with hints of coconut, debuting in retail locations early next year.",
            vi: "Bạn cũng có thể nếm thử dòng mới Malayna — kẹo đắng ngọt thoảng hương dừa — sẽ chính thức ra mắt tại các cửa hàng bán lẻ vào đầu năm tới.",
            evidenceFor: [195],
          },
        ],
      },
    ],
    questions: [
      {
        id: "p7-amo-191",
        number: 191,
        prompt: "According to the article, what action did Mr. Gomes have to take?",
        promptVi: "Theo bài báo, ông Gomes đã phải thực hiện hành động nào?",
        options: [
          "Keeping the pavilion open longer",
          "Raising prices on best-selling products",
          "Bringing extra workers to the event",
          "Shipping additional samples to staff at the expo",
        ],
        correctIndex: 2,
        evidenceDocIndex: 0,
        evidenceBlockIds: ["amo-1-2"],
        explanationVi:
          "Ông Gomes nói: 'I had to fly in five more employees from our headquarters in Brazil' → điều thêm nhân sự tới sự kiện (C).",
      },
      {
        id: "p7-amo-192",
        number: 192,
        prompt: 'In the article, the word "drew" is closest in meaning to',
        promptVi: 'Trong bài báo, từ "drew" gần nghĩa nhất với từ nào?',
        options: ["selected", "outlined", "sketched", "attracted"],
        correctIndex: 3,
        evidenceDocIndex: 0,
        evidenceBlockIds: ["amo-1-2"],
        explanationVi:
          "Trong ngữ cảnh 'drew so many visitors' (thu hút rất nhiều khách tham quan), 'drew' đồng nghĩa với 'attracted' (D).",
      },
      {
        id: "p7-amo-193",
        number: 193,
        prompt: "On what day did Mr. Gomes likely arrive at the expo?",
        promptVi: "Ông Gomes nhiều khả năng đã đến triển lãm vào ngày nào (liên kết Đoạn 1 + 2)?",
        options: ["August 10", "August 12", "August 15", "August 16"],
        correctIndex: 1,
        evidenceDocIndex: 1,
        evidenceBlockIds: ["amo-2-2", "amo-1-2"],
        explanationVi:
          "Đoạn 1 nói ông đến kịp lúc các nghệ nhân giải thích quy trình làm sô-cô-la ('explain the chocolate-making process'). Đối chiếu lịch Đoạn 2: ngày 12 August là 'Demonstration Pavilions: Companies share how their specialized products are created' → chọn B.",
      },
      {
        id: "p7-amo-194",
        number: 194,
        prompt: "Which product was produced specifically for the expo?",
        promptVi: "Sản phẩm nào được sản xuất riêng cho triển lãm (liên kết Đoạn 1 + 3)?",
        options: ["Carpatho", "Nascana", "Vienesa", "Tallinnska"],
        correctIndex: 0,
        evidenceDocIndex: 2,
        evidenceBlockIds: ["amo-3-1", "amo-1-3"],
        explanationVi:
          "Đoạn 1 mô tả sản phẩm độc quyền tại triển lãm là thanh 'dried fruit and dark chocolate'. Đoạn 3 gọi tên chính xác thanh đó là 'Carpatho' → chọn A.",
      },
      {
        id: "p7-amo-195",
        number: 195,
        prompt: "What is indicated about Malayna?",
        promptVi: "Thông tin nào đúng về dòng sản phẩm Malayna?",
        options: [
          "It contains many different types of nuts.",
          "It is not yet available in stores.",
          "It has sold well in recent months.",
          "It is a traditional Brazilian treat.",
        ],
        correctIndex: 1,
        evidenceDocIndex: 2,
        evidenceBlockIds: ["amo-3-2"],
        explanationVi:
          "Đoạn 3 nêu Malayna 'debuting in retail locations early next year' (đầu năm tới mới lên kệ bán lẻ) → hiện chưa bán tại các cửa hàng (B).",
      },
    ],
    keyVocab: [
      { word: "pavilion", ipa: "/pəˈvɪljən/", pos: "n.", meaningVi: "gian hàng trưng bày triển lãm" },
      { word: "exclusively", ipa: "/ɪkˈskluːsɪvli/", pos: "adv.", meaningVi: "độc quyền, duy nhất" },
      { word: "debut", ipa: "/deɪˈbjuː/", pos: "v.", meaningVi: "ra mắt lần đầu" },
    ],
  },

  // =========================================================================
  // Cluster 4 (Test 2 · Q176–180): Web site + E-mail (Give-and-Take Bookstore)
  // =========================================================================
  {
    id: "p7-t2-bookstore",
    testSet: "Test 2",
    questionRange: "176–180",
    title: "Nhà sách Give-and-Take Bookstore",
    passageTypes: ["Trang web", "Email hẹn nhận sách"],
    tier: 600,
    recommendedMinutes: 5,
    documents: [
      {
        label: "Đoạn 1 · Trang web",
        meta: "www.giveandtakebooks.com · Posted on 02 July",
        title: "Calling All Book Collectors!",
        blocks: [
          {
            id: "gt-1-1",
            en: "Give-and-Take Bookstore is collecting used books, in any condition, for resale at deeply discounted prices. Our £3-or-less guaranteed pricing allows us to offer affordable reading materials. Remember, 10% of all proceeds from our book sales are donated to projects in the community. This month's focus is the restoration of Delford Park.",
            vi: "Nhà sách Give-and-Take đang thu nhận sách cũ ở mọi tình trạng để bán lại với giá ưu đãi sâu. Mức giá cam kết từ £3 trở xuống giúp chúng tôi mang lại sách dễ tiếp cận. 10% toàn bộ doanh thu bán sách được quyên góp cho các dự án cộng đồng — tháng này tập trung tu sửa công viên Delford.",
            evidenceFor: [176],
          },
          {
            id: "gt-1-2",
            en: "Any book donation will be rewarded with a merchandise credit (based on 20 percent of the cash value of each book) for use on a one-time purchase at either our Delford or our Stratton location. Book pickups are available to donors of 25 or more books. To schedule a book pickup within a 10-kilometre radius of our stores, please e-mail donations@giveandtakebooks.co.uk.",
            vi: "Mọi khoản quyên tặng sách đều nhận phiếu tín dụng mua hàng (bằng 20% giá trị tiền mặt mỗi cuốn) dùng cho một lần mua tại cơ sở Delford hoặc Stratton. Dịch vụ nhận sách tận nơi áp dụng cho người tặng từ 25 cuốn trở lên trong bán kính 10 km quanh cửa hàng.",
            evidenceFor: [177, 179],
          },
        ],
      },
      {
        label: "Đoạn 2 · Email",
        meta: "From: Tina Voss (Manager) · To: Mr. Plum",
        title: "Xác nhận lịch nhận 100 cuốn sách quyên tặng",
        blocks: [
          {
            id: "gt-2-1",
            en: "Dear Mr. Plum, Thank you very much for your offer to donate 100 books to our shop! I would be happy to arrange to have the books picked up at your home. For such a large number of books, we are happy to go the extra distance. To expedite the pickup process, please stack the books by genre to the best of your ability. Our driver will pack the books into boxes for you.",
            vi: "Gửi ông Plum, cảm ơn ông rất nhiều vì đề nghị tặng 100 cuốn sách cho cửa hàng! Tôi rất sẵn lòng thu xếp nhận sách tại nhà ông. Với số lượng sách lớn như vậy, chúng tôi sẵn sàng đi xa hơn phạm vi thông thường. Để việc nhận sách nhanh gọn, vui lòng xếp sách theo từng thể loại giúp chúng tôi; tài xế sẽ tự đóng thùng giúp ông.",
            evidenceFor: [178, 179, 180],
          },
          {
            id: "gt-2-2",
            en: "Our next available appointment for pickup is this Tuesday, 25 July, at 2 p.m. Let me know if this time works for you. Thank you, Tina Voss.",
            vi: "Lịch nhận sách gần nhất còn trống là thứ Ba, 25 tháng 7 lúc 2 giờ chiều. Hãy cho tôi biết khung giờ này có tiện cho ông không. Cảm ơn, Tina Voss.",
          },
        ],
      },
    ],
    questions: [
      {
        id: "p7-gt-176",
        number: 176,
        prompt: "What is indicated about Give-and-Take Bookstore?",
        promptVi: "Điều gì được nêu về nhà sách Give-and-Take?",
        options: [
          "It has two locations in Delford.",
          "It supports community projects.",
          "It is located next to Delford Park.",
          "It sells both new and used books.",
        ],
        correctIndex: 1,
        evidenceDocIndex: 0,
        evidenceBlockIds: ["gt-1-1"],
        explanationVi:
          "Đoạn 1 ghi rõ: '10% of all proceeds... are donated to projects in the community' → ủng hộ các dự án cộng đồng (B). Lưu ý nhà sách có 2 cơ sở ở Delford và Stratton (không phải cả 2 đều ở Delford).",
      },
      {
        id: "p7-gt-177",
        number: 177,
        prompt: "According to the Web site, what do book donors receive?",
        promptVi: "Theo trang web, người quyên tặng sách sẽ nhận được gì?",
        options: [
          "A free book",
          "A £3 cash payment",
          "A merchandise credit",
          "A 10 percent discount coupon",
        ],
        correctIndex: 2,
        evidenceDocIndex: 0,
        evidenceBlockIds: ["gt-1-2"],
        explanationVi:
          "Câu 'Any book donation will be rewarded with a merchandise credit' khớp trực tiếp với phương án C.",
      },
      {
        id: "p7-gt-178",
        number: 178,
        prompt:
          'In the e-mail, the word "arrange" in paragraph 1 is closest in meaning to',
        promptVi: 'Trong email, từ "arrange" gần nghĩa nhất với cụm nào?',
        options: [
          "put away",
          "place in order",
          "do a favor for",
          "make preparations",
        ],
        correctIndex: 3,
        evidenceDocIndex: 1,
        evidenceBlockIds: ["gt-2-1"],
        explanationVi:
          "'Arrange to have the books picked up' nghĩa là thu xếp, chuẩn bị lịch nhận sách → tương đương 'make preparations' (D), bẫy nghĩa khác là 'place in order' (sắp theo thứ tự).",
      },
      {
        id: "p7-gt-179",
        number: 179,
        prompt: "What store policy was waived for Mr. Plum?",
        promptVi: "Chính sách nào của cửa hàng được miễn áp dụng cho ông Plum (liên kết 2 đoạn)?",
        options: [
          "The distance traveled to collect books",
          "The genres of books that are accepted for donation",
          "The condition of books that are given to the store",
          "The minimum number of books that can be picked up",
        ],
        correctIndex: 0,
        evidenceDocIndex: 1,
        evidenceBlockIds: ["gt-2-1", "gt-1-2"],
        explanationVi:
          "Đoạn 1 quy định chỉ nhận sách trong bán kính 10 km ('within a 10-kilometre radius'). Đoạn 2 bà Voss nói vì tặng tới 100 cuốn nên 'we are happy to go the extra distance' → miễn giới hạn khoảng cách đi lại (A).",
      },
      {
        id: "p7-gt-180",
        number: 180,
        prompt: "In the e-mail, what is Mr. Plum asked to do?",
        promptVi: "Trong email, ông Plum được nhờ làm việc gì?",
        options: [
          "Seal books in a box",
          "Deliver books by 2 P.M.",
          "Provide a list of book titles",
          "Organize books by category",
        ],
        correctIndex: 3,
        evidenceDocIndex: 1,
        evidenceBlockIds: ["gt-2-1"],
        explanationVi:
          "'Please stack the books by genre' (genre = category; stack by genre = organize by category) → chọn D. Việc đóng hộp do tài xế làm.",
      },
    ],
    keyVocab: [
      { word: "proceeds", ipa: "/ˈproʊsiːdz/", pos: "n.", meaningVi: "tiền thu được (từ bán hàng/sự kiện)" },
      { word: "waive", ipa: "/weɪv/", pos: "v.", meaningVi: "miễn trừ (phí/quy định)" },
      { word: "genre", ipa: "/ˈʒɑːnrə/", pos: "n.", meaningVi: "thể loại (sách, nhạc, phim)" },
    ],
  },

  // =========================================================================
  // Cluster 5 (Test 2 · Q181–185): E-mail + Survey (Bermuda Science Museum)
  // =========================================================================
  {
    id: "p7-t2-museum",
    testSet: "Test 2",
    questionRange: "181–185",
    title: "Khảo sát hội viên Bảo tàng Khoa học Bermuda",
    passageTypes: ["Email khảo sát", "Phiếu khảo sát"],
    tier: 600,
    recommendedMinutes: 5,
    documents: [
      {
        label: "Đoạn 1 · Email",
        meta: "From: Maurice Tolliver · To: Greta Myers · 25 June · Subject: Membership campaign",
        title: "Thư mời phản hồi chiến dịch hội viên",
        blocks: [
          {
            id: "bsm-1-1",
            en: "Dear Ms. Myers, The Bermuda Science Museum's September membership campaign will soon begin. In order to serve our present members the best way we can and attract new members, we are asking for your feedback. We are interested in how we can best meet your needs and expectations and would like to know how you feel about the permanent and special museum exhibitions, our newly renovated cafes, and the parking area.",
            vi: "Gửi cô Myers, chiến dịch hội viên tháng 9 của Bảo tàng Khoa học Bermuda sắp khởi động. Nhằm phục vụ tốt nhất các hội viên hiện tại và thu hút hội viên mới, chúng tôi mong nhận phản hồi từ cô về các khu triển lãm cố định và đặc biệt, các quán ăn mới tân trang cùng khu đỗ xe.",
            evidenceFor: [181, 182, 183],
          },
          {
            id: "bsm-1-2",
            en: "Perhaps you were one of the many visitors who enjoyed our special seafaring exhibition in April. Do you think any part of your experience visiting the replica of the eighteenth-century ship, the Betsy, could have been better? Please help us improve our museum by completing the attached survey.",
            vi: "Có thể cô là một trong nhiều khách yêu thích triển lãm hàng hải đặc biệt vào tháng 4. Cô có nghĩ trải nghiệm tham quan mô hình con tàu thế kỷ 18 mang tên Betsy có thể tốt hơn ở điểm nào không? Xin hãy giúp chúng tôi cải thiện bằng cách điền phiếu khảo sát đính kèm.",
            evidenceFor: [185],
          },
        ],
      },
      {
        label: "Đoạn 2 · Phiếu khảo sát",
        meta: "Member Name: Greta Myers · Date: 1 July",
        title: "Bermuda Science Museum — Member Survey",
        blocks: [
          {
            id: "bsm-2-1",
            en: "1. Attendance Frequency: Permanent Exhibition — Occasionally | Special Exhibitions — Regularly | Noontime Lectures — Never.",
            vi: "1. Tần suất tham dự: Triển lãm định kỳ — Thỉnh thoảng | Triển lãm đặc biệt — Thường xuyên | Bài giảng buổi trưa — Chưa bao giờ.",
            evidenceFor: [181, 184],
          },
          {
            id: "bsm-2-2",
            en: "2. Facility Ratings: Cafés — Good | Gift Shop — Good | Parking — Satisfactory. Additional Comments: I always enjoy the special exhibitions. Walking through the Betsy was so interesting! I plan to return to the museum soon.",
            vi: "2. Đánh giá tiện ích: Quán ăn — Tốt | Cửa hàng quà tặng — Tốt | Bãi đỗ xe — Đạt yêu cầu. Nhận xét thêm: Tôi luôn thích các triển lãm đặc biệt. Đi dạo bên trong tàu Betsy thật sự thú vị! Tôi dự định sớm quay lại bảo tàng.",
            evidenceFor: [185],
          },
        ],
      },
    ],
    questions: [
      {
        id: "p7-bsm-181",
        number: 181,
        prompt: "Who most likely is Ms. Myers?",
        promptVi: "Cô Myers nhiều khả năng là ai?",
        options: [
          "An exhibitor at the museum",
          "A museum services representative",
          "A first-time visitor to the museum",
          "A current museum member",
        ],
        correctIndex: 3,
        evidenceDocIndex: 1,
        evidenceBlockIds: ["bsm-2-1", "bsm-1-1"],
        explanationVi:
          "Phiếu khảo sát ghi rõ 'Member Name: Greta Myers' và email nhắc đến việc phục vụ 'our present members' → cô là hội viên hiện tại của bảo tàng (D).",
      },
      {
        id: "p7-bsm-182",
        number: 182,
        prompt:
          'In the e-mail, the word "meet" in paragraph 1 is closest in meaning to',
        promptVi: 'Trong email, từ "meet" trong "meet your needs" gần nghĩa nhất với từ nào?',
        options: ["get together", "be introduced", "join", "satisfy"],
        correctIndex: 3,
        evidenceDocIndex: 0,
        evidenceBlockIds: ["bsm-1-1"],
        explanationVi:
          "Cụm collocation kinh điển TOEIC: 'meet needs / expectations / deadlines' = đáp ứng, thỏa mãn → đồng nghĩa với 'satisfy' (D).",
      },
      {
        id: "p7-bsm-183",
        number: 183,
        prompt: "What was recently improved at the museum?",
        promptVi: "Hạng mục nào tại bảo tàng vừa mới được cải tạo?",
        options: [
          "Exhibition halls",
          "Dining facilities",
          "Ticketing procedures",
          "Parking",
        ],
        correctIndex: 1,
        evidenceDocIndex: 0,
        evidenceBlockIds: ["bsm-1-1"],
        explanationVi:
          "Email viết 'our newly renovated cafes' (newly renovated = recently improved; cafes = dining facilities) → chọn B.",
      },
      {
        id: "p7-bsm-184",
        number: 184,
        prompt:
          "What activity at the museum is Ms. Myers least likely to participate in?",
        promptVi: "Hoạt động nào cô Myers ít có khả năng tham gia nhất?",
        options: [
          "Eating in the cafes",
          "Attending lectures",
          "Shopping for gifts",
          "Seeing the special exhibitions",
        ],
        correctIndex: 1,
        evidenceDocIndex: 1,
        evidenceBlockIds: ["bsm-2-1"],
        explanationVi:
          "Trong bảng tần suất (Đoạn 2), cô Myers đánh dấu 'Never' (Chưa bao giờ) ở mục 'Noontime Lectures' → chọn B.",
      },
      {
        id: "p7-bsm-185",
        number: 185,
        prompt: "When did Ms. Myers visit the museum?",
        promptVi: "Cô Myers đã đến thăm bảo tàng vào tháng nào (liên kết 2 đoạn)?",
        options: ["In April", "In June", "In July", "In September"],
        correctIndex: 0,
        evidenceDocIndex: 0,
        evidenceBlockIds: ["bsm-1-2", "bsm-2-2"],
        explanationVi:
          "Ở phần nhận xét (Đoạn 2), cô viết đã đi tham quan bên trong tàu Betsy ('Walking through the Betsy'). Đoạn 1 cho biết triển lãm tàu Betsy diễn ra vào tháng 4 ('in April') → chọn A.",
      },
    ],
    keyVocab: [
      { word: "renovate", ipa: "/ˈrenəveɪt/", pos: "v.", meaningVi: "tân trang, cải tạo lại" },
      { word: "replica", ipa: "/ˈreplɪkə/", pos: "n.", meaningVi: "bản sao, mô hình phục dựng" },
      { word: "permanent", ipa: "/ˈpɜːrmənənt/", pos: "adj.", meaningVi: "cố định, lâu dài" },
    ],
  },

  // =========================================================================
  // Cluster 6 (Test 2 · Q186–190): Triple Passage (Stellar Auto Rental)
  // =========================================================================
  {
    id: "p7-t2-stellar",
    testSet: "Test 2",
    questionRange: "186–190",
    title: "Dịch vụ thuê xe Stellar Auto Rental",
    passageTypes: ["Tờ quảng cáo", "Email thắc mắc phí", "Điều khoản thuê xe"],
    tier: 750,
    recommendedMinutes: 7,
    documents: [
      {
        label: "Đoạn 1 · Bảng giá thuê xe",
        meta: "Stellar Auto Rental · Worldwide Locations",
        title: "Các hạng xe cho thuê & giá theo ngày",
        blocks: [
          {
            id: "sar-1-1",
            en: "Economy ($45/day): 2-door ultracompact car for 2 passengers. | Standard ($55/day): 4-door compact car for 4 passengers.",
            vi: "Hạng Giá rẻ ($45/ngày): Xe 2 cửa siêu nhỏ cho 2 hành khách. | Hạng Tiêu chuẩn ($55/ngày): Xe 4 cửa nhỏ gọn cho 4 hành khách.",
          },
          {
            id: "sar-1-2",
            en: "Premium ($70/day): 4-door midsize car for 5 passengers. | Oversize ($120/day): 4-door light-duty truck for 4 passengers or van for up to 12 passengers.",
            vi: "Hạng Thương gia ($70/ngày): Xe 4 cửa cỡ trung cho 5 hành khách. | Hạng Ngoại hạng ($120/ngày): Xe bán tải 4 chỗ hoặc xe van chở tối đa 12 hành khách.",
            evidenceFor: [186],
          },
        ],
      },
      {
        label: "Đoạn 2 · Email khách hàng",
        meta: "From: Lucinda Martinez · To: info@stellarautorental.com · 18 September",
        title: "Re: Car rental",
        blocks: [
          {
            id: "sar-2-1",
            en: "Last month, I booked a compact car to drive from Sofia, Bulgaria, to Istanbul, Turkey, on August 27. Shortly thereafter, I learned that four colleagues would need to travel with me, so I called Stellar Auto Rental to change the reservation.",
            vi: "Tháng trước tôi đặt một chiếc xe nhỏ gọn để lái từ Sofia (Bulgaria) tới Istanbul (Thổ Nhĩ Kỳ) vào ngày 27 tháng 8. Không lâu sau đó, tôi biết sẽ có thêm bốn đồng nghiệp đi cùng nên đã gọi cho Stellar Auto Rental để đổi đặt xe.",
            evidenceFor: [188, 189],
          },
          {
            id: "sar-2-2",
            en: "A customer service representative told me, though, that a car to accommodate five adults was not available. Although I could have rented a van, I didn't want to drive such a large vehicle. Therefore, I canceled the reservation. Yesterday, however, I received my credit card statement and noticed that I have been charged $50 by Stellar Auto Rental. Why am I being charged this amount?",
            vi: "Tuy nhiên nhân viên hỗ trợ báo rằng không còn xe cỡ chở năm người lớn. Dù có thể thuê xe van nhưng tôi không muốn lái xe lớn như vậy nên đã hủy đặt xe. Hôm qua nhận sao kê thẻ tín dụng, tôi thấy bị Stellar Auto Rental trừ $50. Tại sao tôi lại bị tính khoản phí này?",
            evidenceFor: [186, 187, 189],
          },
        ],
      },
      {
        label: "Đoạn 3 · Điều khoản & Chính sách",
        meta: "Rental Terms and Conditions",
        title: "Thanh toán & Chính sách hủy hợp đồng",
        blocks: [
          {
            id: "sar-3-1",
            en: "Payment: Payment must be made in full when the vehicle is reserved. Additional fees may be charged at the end of the rental term for length of distance driven, fuel costs, late return, and/or damages to the vehicle.",
            vi: "Thanh toán: Phải thanh toán đầy đủ ngay khi đặt xe. Các khoản phụ phí có thể được tính cuối kỳ thuê đối với quãng đường, nhiên liệu, trả xe muộn hoặc hư hỏng xe.",
            evidenceFor: [190],
          },
          {
            id: "sar-3-2",
            en: "Cancellation of Agreement: Cancellations made prior to the scheduled pickup date will result in a refund of the full prepaid amount, less a $50 administration fee. Cancellations made on the day of scheduled pickup will incur a $100 administration fee.",
            vi: "Hủy hợp đồng: Hủy trước ngày nhận xe dự kiến sẽ được hoàn toàn bộ tiền trả trước, trừ phí quản lý $50. Hủy đúng ngày nhận xe sẽ bị trừ phí quản lý $100.",
            evidenceFor: [189],
          },
        ],
      },
    ],
    questions: [
      {
        id: "p7-sar-186",
        number: 186,
        prompt: "What vehicle was Ms. Martinez unable to reserve?",
        promptVi: "Cô Martinez đã không thể đặt được hạng xe nào (liên kết Đoạn 1 + 2)?",
        options: [
          "An economy vehicle",
          "A standard vehicle",
          "A premium vehicle",
          "An oversize vehicle",
        ],
        correctIndex: 2,
        evidenceDocIndex: 0,
        evidenceBlockIds: ["sar-1-2", "sar-2-2"],
        explanationVi:
          "Đoạn 2 nói xe chở 5 người lớn ('accommodate five adults') hết hàng và cô không muốn lái xe van (Oversize). Đối chiếu bảng giá Đoạn 1: xe 4 cửa chở 5 khách là hạng Premium → chọn C.",
      },
      {
        id: "p7-sar-187",
        number: 187,
        prompt: "What is the purpose of the e-mail?",
        promptVi: "Mục đích của email này là gì?",
        options: [
          "To stop a payment",
          "To question a charge",
          "To cancel a reservation",
          "To complain about a service",
        ],
        correctIndex: 1,
        evidenceDocIndex: 1,
        evidenceBlockIds: ["sar-2-2"],
        explanationVi:
          "Câu hỏi trực tiếp cuối email: 'Why am I being charged this amount?' → hỏi lý do bị trừ khoản phí $50 (B).",
      },
      {
        id: "p7-sar-188",
        number: 188,
        prompt: 'In the e-mail, the word "Shortly" is closest in meaning to',
        promptVi: 'Trong email, từ "Shortly" trong "Shortly thereafter" gần nghĩa nhất với từ nào?',
        options: ["soon", "still", "rudely", "concisely"],
        correctIndex: 0,
        evidenceDocIndex: 1,
        evidenceBlockIds: ["sar-2-1"],
        explanationVi:
          "'Shortly thereafter' nghĩa là ngay sau đó, chẳng bao lâu sau → đồng nghĩa với 'soon' (A).",
      },
      {
        id: "p7-sar-189",
        number: 189,
        prompt: "What is probably true about Ms. Martinez?",
        promptVi: "Điều nào có khả năng đúng về cô Martinez (liên kết Đoạn 2 + 3)?",
        options: [
          "She does not have a valid driver's license.",
          "She did not need to travel to Istanbul.",
          "She canceled her reservation before August 27.",
          "She wanted a colleague to drive the rental vehicle.",
        ],
        correctIndex: 2,
        evidenceDocIndex: 2,
        evidenceBlockIds: ["sar-3-2", "sar-2-2"],
        explanationVi:
          "Đoạn 2 cô bị tính phí $50 (không phải $100). Đối chiếu chính sách Đoạn 3: mức phí $50 chỉ áp dụng khi hủy TRƯỚC ngày nhận xe dự kiến (ngày 27/8) → chọn C.",
      },
      {
        id: "p7-sar-190",
        number: 190,
        prompt: "What is indicated about Stellar Auto Rental?",
        promptVi: "Thông tin nào đúng về hãng Stellar Auto Rental?",
        options: [
          "It provides local maps at no additional cost.",
          "It charges $100 per week for auto insurance.",
          "It has a membership program for frequent customers.",
          "It requires a payment upon reservation of a vehicle.",
        ],
        correctIndex: 3,
        evidenceDocIndex: 2,
        evidenceBlockIds: ["sar-3-1"],
        explanationVi:
          "Mục Payment nêu rõ: 'Payment must be made in full when the vehicle is reserved' → yêu cầu thanh toán ngay khi đặt xe (D).",
      },
    ],
    keyVocab: [
      { word: "accommodate", ipa: "/əˈkɑːmədeɪt/", pos: "v.", meaningVi: "chứa được, đáp ứng đủ chỗ" },
      { word: "incur", ipa: "/ɪnˈkɜːr/", pos: "v.", meaningVi: "phát sinh, gánh chịu (chi phí/phạt)" },
      { word: "prior to", ipa: "/ˈpraɪər tuː/", pos: "prep.", meaningVi: "trước thời điểm..." },
    ],
  },
];
