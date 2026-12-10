import type { InterviewCategory } from "@/types/domain";

export interface StarterInterviewCard {
  id: string;
  category: InterviewCategory;
  question: string;
  answer: string;
  keyPoints: string[];
}

export const INTERVIEW_CATEGORIES: readonly InterviewCategory[] = [
  "defense",
  "architecture",
  "database",
  "frontend_backend",
  "behavioral_en",
];

export const INTERVIEW_CATEGORY_LABELS_VI: Record<InterviewCategory, string> = {
  defense: "Bảo vệ đồ án",
  architecture: "Kiến trúc & API",
  database: "Cơ sở dữ liệu",
  frontend_backend: "Web & Git",
  behavioral_en: "Phỏng vấn EN",
};

export const STARTER_INTERVIEW_CARDS: readonly StarterInterviewCard[] = [
  // =========================================================================
  // 1. Bảo vệ đồ án (defense: 5 cards)
  // =========================================================================
  {
    id: "iv-def-1",
    category: "defense",
    question:
      "Hãy giới thiệu ngắn gọn bài toán đồ án của bạn và điểm khác biệt so với các giải pháp hiện có?",
    answer:
      "Mở đầu bằng 1 câu nêu rõ người dùng mục tiêu và nỗi đau thực tế họ gặp phải (ví dụ: thao tác rời rạc, mất thời gian tổng hợp thủ công). Sau đó trình bày giải pháp cốt lõi của đồ án trong 2-3 luồng chính. Cuối cùng nhấn mạnh 1-2 điểm khác biệt có thể kiểm chứng được, chẳng hạn tự động hóa bước nhập liệu, tối ưu tốc độ phản hồi hoặc giữ trải nghiệm tập trung thay vì nhồi nhét tính năng.",
    keyPoints: [
      "Nêu rõ đối tượng sử dụng và vấn đề thực tế trước khi nói công nghệ",
      "Tóm tắt kiến trúc và luồng giá trị chính trong dưới 60 giây",
      "Chỉ ra 1-2 điểm khác biệt đo được hoặc kiểm chứng trực tiếp trên demo",
    ],
  },
  {
    id: "iv-def-2",
    category: "defense",
    question:
      "Nếu nhiều người dùng thao tác đồng thời lên cùng một dữ liệu, hệ thống của bạn xử lý thế nào để không sai lệch?",
    answer:
      "Trình bày theo hai lớp: ở tầng cơ sở dữ liệu dùng Transaction hoặc cập nhật có điều kiện (optimistic locking với trường version/updatedAt hoặc atomic increment) để tránh ghi đè mù. Ở tầng API, kiểm tra tính hợp lệ của trạng thái trước khi ghi và áp dụng idempotency key cho các yêu cầu quan trọng như tạo đơn hay thanh toán để tránh xử lý lặp khi mạng chập chờn.",
    keyPoints: [
      "Dùng transaction hoặc atomic update ở tầng dữ liệu cho thao tác tranh chấp",
      "Áp dụng optimistic locking hoặc kiểm tra điều kiện trạng thái trước khi lưu",
      "Bổ sung idempotency key hoặc debounce nút bấm để tránh gửi trùng request",
    ],
  },
  {
    id: "iv-def-3",
    category: "defense",
    question:
      "Hệ thống xác thực và phân quyền trong đồ án được thiết kế ra sao để đảm bảo an toàn?",
    answer:
      "Phân tách rõ xác thực (Authentication - biết người dùng là ai qua phiên đăng nhập/token đã ký và xác minh ở server) và phân quyền (Authorization - kiểm tra quyền sở hữu tài nguyên hoặc vai trò trước mọi truy vấn/ghi dữ liệu). Mật khẩu luôn được băm bằng thuật toán chuyên dụng (bcrypt/argon2), token nhạy cảm lưu trong HttpOnly cookie hoặc được kiểm tra chặt bằng security rules phía server, không bao giờ chỉ ẩn nút trên giao diện.",
    keyPoints: [
      "Phân biệt rõ Authentication (danh tính) và Authorization (quyền truy cập)",
      "Luôn kiểm tra quyền sở hữu/vai trò ở backend hoặc security rules, không tin client",
      "Bảo vệ thông tin nhạy cảm bằng hash mật khẩu, HTTPS và giới hạn đầu vào",
    ],
  },
  {
    id: "iv-def-4",
    category: "defense",
    question:
      "Khó khăn kỹ thuật lớn nhất bạn gặp khi làm đồ án là gì và bạn đã tháo gỡ như thế nào?",
    answer:
      "Chọn một vấn đề thật trong quá trình làm (ví dụ: lệch dữ liệu khi đồng bộ offline/online, truy vấn chậm khi lọc nhiều điều kiện, hoặc lỗi race condition khi chuyển trạng thái nhanh). Trình bày đúng trình tự: triệu chứng quan sát được, cách bạn khoanh vùng nguyên nhân gốc (log, tái hiện tối giản, kiểm tra network/query plan), phương án xử lý đã chọn kèm đánh đổi, và bài kiểm thử để ngăn lỗi tái diễn.",
    keyPoints: [
      "Mô tả cụ thể triệu chứng và cách tái hiện lỗi thay vì kể chung chung",
      "Nêu rõ quá trình tìm nguyên nhân gốc bằng công cụ đo/log",
      "Giải thích lý do chọn giải pháp cuối cùng và cách kiểm chứng sau khi sửa",
    ],
  },
  {
    id: "iv-def-5",
    category: "defense",
    question:
      "Nếu có thêm 3 tháng phát triển sau đồ án, bạn sẽ ưu tiên mở rộng hoặc cải thiện hạng mục nào trước?",
    answer:
      "Ưu tiên những hạng mục gắn trực tiếp với độ ổn định và giá trị sử dụng thực tế thay vì thêm tính năng dàn trải: (1) bổ sung kiểm thử tự động đầu-cuối cho các luồng quan trọng và theo dõi lỗi production; (2) tối ưu hiệu năng các truy vấn hoặc tác vụ nặng bằng cache/hàng đợi; (3) hoàn thiện trải nghiệm người dùng dựa trên phản hồi đo được từ người dùng thử.",
    keyPoints: [
      "Ưu tiên độ tin cậy, quan sát hệ thống và kiểm thử hồi quy trước",
      "Tối ưu điểm nghẽn hiệu năng thực tế có thể đo bằng số liệu",
      "Đề xuất 1-2 tính năng mở rộng bám sát bài toán ban đầu",
    ],
  },

  // =========================================================================
  // 2. Kiến trúc & API (architecture: 4 cards)
  // =========================================================================
  {
    id: "iv-arch-1",
    category: "architecture",
    question:
      "Thế nào là một REST API thiết kế chuẩn và bạn chọn mã trạng thái HTTP như thế nào?",
    answer:
      "REST API chuẩn dùng danh từ số nhiều cho tài nguyên (/orders, /users/123) và dùng đúng HTTP method theo ngữ nghĩa: GET (đọc, idempotent), POST (tạo mới), PUT/PATCH (cập nhật toàn phần/một phần), DELETE (xóa). Mã trạng thái cần phản ánh đúng kết quả: 200 OK, 201 Created, 204 No Content cho thành công; 400 Bad Request khi dữ liệu sai định dạng, 401 chưa đăng nhập, 403 không đủ quyền, 404 không tìm thấy, 409 xung đột trạng thái, 422 lỗi nghiệp vụ và 500 cho lỗi hệ thống.",
    keyPoints: [
      "Đặt URL theo tài nguyên (danh từ) và dùng đúng ngữ nghĩa GET/POST/PATCH/DELETE",
      "Phân biệt 401 (chưa xác thực) với 403 (đã xác thực nhưng không có quyền)",
      "Giữ cấu trúc payload lỗi nhất quán để frontend xử lý tập trung",
    ],
  },
  {
    id: "iv-arch-2",
    category: "architecture",
    question:
      "So sánh Session và JWT, và vai trò của Refresh Token trong luồng đăng nhập là gì?",
    answer:
      "Session lưu trạng thái đăng nhập ở phía server (memory/Redis), dễ thu hồi ngay lập tức nhưng tốn tra cứu lưu trữ khi mở rộng nhiều server. JWT tự chứa thông tin người dùng được ký số (stateless), giảm truy vấn xác thực nhưng khó thu hồi trước khi hết hạn. Vì vậy thực tế thường kết hợp Access Token ngắn hạn (5-15 phút) và Refresh Token dài hạn lưu trong HttpOnly cookie kèm xoay vòng (rotation) để vừa nhanh vừa thu hồi được khi phát hiện rò rỉ.",
    keyPoints: [
      "Session dễ thu hồi tức thì; JWT stateless nhưng khó hủy trước hạn",
      "Dùng Access Token thời hạn ngắn kết hợp Refresh Token trong HttpOnly cookie",
      "Áp dụng refresh token rotation để phát hiện và chặn dùng lại token bị lộ",
    ],
  },
  {
    id: "iv-arch-3",
    category: "architecture",
    question:
      "Khi áp dụng Caching cho API đọc nhiều, bạn cần lưu ý những rủi ro gì như Cache Stampede hay dữ liệu cũ?",
    answer:
      "Caching theo mô hình Cache-Aside giúp giảm tải cơ sở dữ liệu rõ rệt, nhưng đi kèm 3 rủi ro chính: (1) dữ liệu cũ (stale data) nếu quên xóa/cập nhật cache khi ghi; (2) Cache Stampede khi key nóng hết hạn khiến hàng loạt request cùng chọc xuống DB; (3) Cache Penetration khi request hỏi khóa không tồn tại liên tục. Cách khắc phục là đặt TTL hợp lý kèm jitter ngẫu nhiên, dùng khóa phân tán (single-flight/mutex) khi nạp lại cache, và cache cả giá trị rỗng ngắn hạn nếu cần.",
    keyPoints: [
      "Invalidate hoặc cập nhật cache nhất quán ngay sau thao tác ghi thành công",
      "Thêm jitter vào TTL và dùng single-flight lock để tránh Cache Stampede",
      "Đo tỷ lệ cache hit/miss để đảm bảo cache thực sự mang lại hiệu quả",
    ],
  },
  {
    id: "iv-arch-4",
    category: "architecture",
    question:
      "Tại sao nên tách lớp Controller – Service – Repository thay vì viết toàn bộ logic trong route handler?",
    answer:
      "Tách lớp giúp mỗi thành phần giữ đúng một trách nhiệm: Controller chỉ nhận request, kiểm tra đầu vào cơ bản và trả response; Service chứa quy tắc nghiệp vụ và điều phối transaction; Repository đóng gói truy vấn cơ sở dữ liệu. Nhờ vậy nghiệp vụ không bị gắn cứng vào HTTP hay thư viện DB, dễ viết unit test cho Service bằng mock Repository, và dễ tái sử dụng cùng một logic cho cả API lẫn background job.",
    keyPoints: [
      "Controller lo HTTP/validation; Service lo nghiệp vụ; Repository lo truy vấn DB",
      "Giúp unit test nghiệp vụ độc lập mà không cần dựng HTTP server thật",
      "Tránh lặp code khi nhiều endpoint hoặc job dùng chung một nghiệp vụ",
    ],
  },

  // =========================================================================
  // 3. Cơ sở dữ liệu (database: 4 cards)
  // =========================================================================
  {
    id: "iv-db-1",
    category: "database",
    question:
      "Khi một truy vấn SQL chạy chậm, quy trình bạn chẩn đoán và dùng Index để tối ưu là gì?",
    answer:
      "Bước đầu tiên là chạy EXPLAIN / EXPLAIN ANALYZE để xem DB có đang quét toàn bảng (Sequential Scan) hay gặp lỗi N+1 query từ code ứng dụng hay không. Sau đó kiểm tra các cột dùng trong WHERE, JOIN và ORDER BY để tạo B-Tree index hoặc composite index theo thứ tự cột chọn lọc cao đứng trước (nguyên tắc leftmost prefix). Đồng thời tránh lạm dụng quá nhiều index vì sẽ làm chậm thao tác INSERT/UPDATE và tăng dung lượng lưu trữ.",
    keyPoints: [
      "Đo bằng EXPLAIN ANALYZE trước khi đoán nguyên nhân hay thêm index mù",
      "Kiểm tra cả lỗi N+1 query ở tầng ứng dụng lẫn thiếu index ở tầng DB",
      "Thiết kế composite index đúng thứ tự cột và cân nhắc chi phí khi ghi",
    ],
  },
  {
    id: "iv-db-2",
    category: "database",
    question:
      "Khi nào bạn chọn cơ sở dữ liệu quan hệ (SQL) và khi nào chọn NoSQL (Document/Key-Value)?",
    answer:
      "Chọn SQL (như PostgreSQL) khi dữ liệu có cấu trúc rõ ràng, nhiều quan hệ ràng buộc (foreign key), cần truy vấn tổng hợp/JOIN linh hoạt và đòi hỏi chặt chẽ ACID (ví dụ: tài chính, đơn hàng, tồn kho). Chọn NoSQL (như Firestore, MongoDB, Redis) khi schema thay đổi linh hoạt theo từng loại thực thể, mô hình truy cập tập trung theo document/key tốc độ cao, hoặc cần mở rộng ngang và đồng bộ thời gian thực.",
    keyPoints: [
      "SQL mạnh về toàn vẹn dữ liệu, quan hệ phức tạp, JOIN và giao dịch ACID",
      "NoSQL phù hợp dữ liệu lồng nhau, schema linh hoạt, đọc theo key/realtime",
      "Lựa chọn dựa trên mẫu truy vấn thực tế và yêu cầu nhất quán dữ liệu",
    ],
  },
  {
    id: "iv-db-3",
    category: "database",
    question:
      "Hãy giải thích 4 tính chất ACID của Transaction và cách áp dụng để chống bán vượt tồn kho.",
    answer:
      "ACID gồm: Atomicity (toàn bộ thành công hoặc rollback hoàn toàn), Consistency (dữ liệu chuyển từ trạng thái hợp lệ này sang trạng thái hợp lệ khác), Isolation (các giao dịch đồng thời không làm nhiễu kết quả của nhau), Durability (đã commit là bền vững kể cả mất điện). Để chống bán vượt tồn kho, đặt thao tác kiểm tra và trừ số lượng trong một transaction với cập nhật nguyên tử (UPDATE stock = stock - qty WHERE id = ? AND stock >= qty) hoặc khóa hàng (SELECT ... FOR UPDATE).",
    keyPoints: [
      "Nêu ngắn gọn đúng nghĩa của Atomicity, Consistency, Isolation, Durability",
      "Dùng atomic conditional update hoặc row lock bên trong transaction",
      "Kiểm tra số dòng bị ảnh hưởng để phát hiện hết hàng và rollback sạch sẽ",
    ],
  },
  {
    id: "iv-db-4",
    category: "database",
    question:
      "Chuẩn hóa (Normalization) và Phi chuẩn hóa (Denormalization) dữ liệu khác nhau ra sao và khi nào đánh đổi?",
    answer:
      "Chuẩn hóa (1NF, 2NF, 3NF) tách bảng để loại bỏ dư thừa dữ liệu và tránh bất thường khi thêm/sửa/xóa, giúp nguồn sự thật duy nhất luôn nhất quán. Phi chuẩn hóa chủ động lưu dư một số trường (như lưu sẵn tên sản phẩm trong dòng hóa đơn, hoặc bộ đếm tổng) để giảm JOIN và tăng tốc độ đọc ở những màn hình tải lớn. Chỉ nên phi chuẩn hóa có chủ đích sau khi đo đạc và phải có cơ chế đồng bộ hoặc chấp nhận dữ liệu chụp tại thời điểm tạo.",
    keyPoints: [
      "Chuẩn hóa ưu tiên tính nhất quán và giảm lặp dữ liệu khi ghi/sửa",
      "Phi chuẩn hóa ưu tiên tốc độ đọc, giảm JOIN hoặc lưu snapshot lịch sử",
      "Mặc định thiết kế chuẩn hóa trước, chỉ phi chuẩn hóa khi có điểm nghẽn đọc rõ ràng",
    ],
  },

  // =========================================================================
  // 4. Web & Git (frontend_backend: 4 cards)
  // =========================================================================
  {
    id: "iv-web-1",
    category: "frontend_backend",
    question:
      "Phân biệt SSR và CSR trong Next.js, và nêu các cách thực tế giúp tối ưu tốc độ tải trang web?",
    answer:
      "SSR render HTML trên server cho mỗi request, giúp hiển thị nội dung đầu nhanh và thân thiện SEO; CSR tải shell HTML tối giản rồi render bằng JavaScript ở trình duyệt, phù hợp trang tương tác nặng sau đăng nhập. Để tối ưu tốc độ tải: giảm kích thước JS bundle (code-splitting, dynamic import), tối ưu ảnh (kích thước phù hợp, lazy-load), đặt cache header hợp lý và tránh chặn render bằng các request nối tiếp (waterfall).",
    keyPoints: [
      "SSR tốt cho SEO và First Contentful Paint; CSR hợp ứng dụng tương tác riêng tư",
      "Cắt nhỏ bundle, tránh waterfall request và tối ưu hình ảnh/font chữ",
      "Đo bằng Lighthouse hoặc Network/Performance tab thay vì tối ưu cảm tính",
    ],
  },
  {
    id: "iv-web-2",
    category: "frontend_backend",
    question:
      "Quy trình làm việc với Git trong nhóm của bạn như thế nào, và khi nào dùng merge hay rebase?",
    answer:
      "Nhóm thường dùng nhánh main ổn định, mỗi tính năng hoặc bản sửa lỗi tạo nhánh riêng (feat/..., fix/...), viết commit rõ ràng và tạo Pull Request để review code + chạy kiểm thử tự động trước khi gộp. Dùng `git rebase` trên nhánh cá nhân (chưa chia sẻ) để giữ lịch sử tuyến tính gọn gàng; dùng `git merge` (hoặc squash merge trên PR) khi gộp vào nhánh chung để không viết lại lịch sử mà đồng đội đang dùng.",
    keyPoints: [
      "Tách nhánh theo tính năng, review qua Pull Request và kiểm tra CI trước khi gộp",
      "Rebase để làm sạch lịch sử nhánh cá nhân; không rebase nhánh chung đã push",
      "Giải quyết conflict cẩn thận và chạy lại test sau khi merge hoặc rebase",
    ],
  },
  {
    id: "iv-web-3",
    category: "frontend_backend",
    question:
      "Phân biệt Unit test và Integration test; vì sao kiểm thử tự động quan trọng khi sửa lỗi hay thêm tính năng?",
    answer:
      "Unit test kiểm tra một hàm hoặc module đơn lẻ với dữ liệu đầu vào cố định (nhanh, cô lập bằng mock các phụ thuộc ngoài). Integration test kiểm tra sự phối hợp giữa nhiều lớp thật như API route, validation, logic nghiệp vụ và lưu trữ dữ liệu. Kiểm thử tự động giúp phát hiện sớm lỗi hồi quy (regression) khi tái cấu trúc code, giúp lập trình viên tự tin sửa hoặc mở rộng tính năng mà không làm hỏng hành vi cũ.",
    keyPoints: [
      "Unit test nhanh và cô lập từng đơn vị; Integration test kiểm tra tương tác nhiều phần",
      "Áp dụng kiểm thử để chống lỗi hồi quy khi tái cấu trúc hoặc thêm tính năng",
      "Viết test tái hiện lỗi trước khi sửa để chứng minh bản vá thực sự hiệu quả",
    ],
  },
  {
    id: "iv-web-4",
    category: "frontend_backend",
    question:
      "Trên giao diện React, bạn xử lý lỗi mạng, hủy request cũ khi người dùng gõ nhanh và tránh rò rỉ bộ nhớ như thế nào?",
    answer:
      "Khi người dùng gõ tìm kiếm hoặc chuyển tab liên tục, kết hợp debounce với `AbortController` trong hàm cleanup của `useEffect` để hủy các `fetch` cũ, tránh tình trạng response đến muộn ghi đè kết quả mới. Đồng thời luôn dọn dẹp timer (`clearTimeout`/`clearInterval`), event listener và subscription khi component unmount. Mọi lời gọi API cần phân tách rõ trạng thái loading, empty và error kèm nút thử lại cho người dùng.",
    keyPoints: [
      "Dùng AbortController trong cleanup của useEffect để hủy request lỗi thời",
      "Dọn dẹp timer, listener và subscription khi component bị gỡ khỏi DOM",
      "Hiển thị rõ ràng các trạng thái loading, rỗng và lỗi kèm thao tác thử lại",
    ],
  },

  // =========================================================================
  // 5. Phỏng vấn EN (behavioral_en: 3 cards)
  // =========================================================================
  {
    id: "iv-en-1",
    category: "behavioral_en",
    question: "Tell me about yourself and your capstone project.",
    answer:
      "Cấu trúc trả lời 60-90 giây bằng tiếng Anh: (1) Present: giới thiệu năm học/chuyên ngành và mảng kỹ thuật thế mạnh (Frontend/Backend/Full-stack). (2) Capstone Project theo mô hình mini-STAR: bài toán thực tế, công nghệ bạn trực tiếp phụ trách, và 1 kết quả hoặc bài học cụ thể. (3) Future: lý do bạn muốn tham gia vị trí thực tập này.\n\nMẫu tham khảo: \"I'm a final-year Software Engineering student focusing on full-stack web development with TypeScript, React, and Node.js. For my capstone project, I built a workspace app that unifies note-taking, scheduling, and spaced-repetition study tracking. I designed the data model, security rules, and automated tests, which taught me how to balance clean UX with reliable backend validation. Now I'm eager to apply these skills to real production systems in your team.\"",
    keyPoints: [
      "Keep it 60-90 seconds using Present -> Capstone -> Future flow",
      "Highlight your concrete contribution in the capstone, not just team tech stack",
      "End by connecting your background to what the internship team builds",
    ],
  },
  {
    id: "iv-en-2",
    category: "behavioral_en",
    question: "Describe a challenging bug you debugged and fixed.",
    answer:
      "Trả lời theo cấu trúc STAR (Situation – Task – Action – Result) trong khoảng 90 giây:\n- Situation & Task: nêu ngắn gọn tính năng đang làm và triệu chứng lỗi khó chịu (ví dụ: dữ liệu hiển thị bị cũ hoặc gửi lặp khi mạng chậm).\n- Action: nêu 2-3 bước bạn điều tra (đặt log, tái hiện với network throttling, kiểm tra payload/state) và giải pháp kỹ thuật đã áp dụng.\n- Result: kết quả đo được và thói quen tốt rút ra (thêm unit test hồi quy).\n\nMẫu câu mở đầu: \"During my project, users occasionally saw stale items after rapid edits. I reproduced it under slow network conditions, traced it to out-of-order responses, added AbortController cleanup plus optimistic state rollback, and wrote a regression test to keep it fixed.\"",
    keyPoints: [
      "Use STAR: keep Situation brief and spend most time on your debugging Action",
      "Mention concrete diagnostic steps (reproduce, inspect logs/network, isolate root cause)",
      "Close with the measurable Result and how you prevented regressions",
    ],
  },
  {
    id: "iv-en-3",
    category: "behavioral_en",
    question:
      "Why are you interested in this internship and what are your goals?",
    answer:
      "Trả lời chân thành qua 3 ý: (1) Điều bạn tìm hiểu và ấn tượng ở sản phẩm/quy trình kỹ thuật của công ty. (2) Kỹ năng bạn có thể đóng góp sớm ngay từ tháng đầu (chủ động đọc codebase, viết test, tiếp thu review). (3) Mục tiêu rõ ràng trong 3-6 tháng thực tập.\n\nMẫu tham khảo: \"I'm drawn to your team's focus on building practical, user-friendly web products at scale. With my hands-on experience in TypeScript, React, and testing, I hope to contribute quickly by picking up well-scoped tasks, writing clean PRs, and learning production engineering practices such as code reviews, observability, and performance tuning over the next three to six months.\"",
    keyPoints: [
      "Show genuine research about the company product or engineering culture",
      "Explain what value you can bring early (ownership, clean PRs, testing)",
      "State realistic 3-6 month learning goals rather than vague ambitions",
    ],
  },
];
