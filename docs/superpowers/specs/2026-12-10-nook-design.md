# Bản Thiết Kế: nook — Không Gian Cá Nhân & Luyện TOEIC

**Ngày:** 2026-12-10  
**Trạng thái:** Đã duyệt (Tính năng + Giao diện v3)  
**Quy mô:** Dự án hoàn chỉnh nhiều module (2 nhóm tính năng chính, đa người dùng Google, NoSQL real-time, microservice chuyển đổi file Python và đánh giá năng lực TOEIC bằng Gemini)

---

## 1. Mục tiêu & Lý do xây dựng

Xây dựng một **trang web cá nhân deploy online** (mở được trên cả máy tính và điện thoại, đồng bộ NoSQL thời gian thực) để gom gọn hai nhu cầu hàng ngày vào đúng một không gian duy nhất:

1. **Cá nhân:** ghi chú linh hoạt (một ghi chú có thể chứa nhiều mốc giờ và tự động tách lên lịch), xem lịch có nhắc nhẹ trong tab, xem thời tiết, webcam đảo ngược (lật gương) và bộ chuyển đổi file văn phòng (PDF ↔ Word, Ảnh ↔ PDF, Gộp/Tách PDF).
2. **TOEIC:** học từ vựng theo mức điểm TOEIC mục tiêu (450 / 600 / 750 / 900+), luyện nghe 2 chế độ (bài tạo sẵn + nạp MP3 cá nhân) và **bài kiểm tra đánh giá năng lực** phân tích điểm mạnh/yếu để đề xuất lộ trình học phù hợp với điểm mục tiêu.

Web phục vụ chính chủ và **một vài người dùng khác đăng nhập bằng Google** (mỗi người một không gian dữ liệu riêng biệt), vận hành **100% trên gói miễn phí không cần thẻ ngân hàng**.

---

## 2. Phạm vi: Làm gì, Không làm gì, và Ràng buộc thất bại

### Mục tiêu chính (Goals)
- **Deploy online, đa người dùng, miễn phí không cần thẻ:** Đăng nhập Google 1 chạm, cách ly tuyệt đối dữ liệu theo từng người dùng trong Firestore, chủ web tự quản lý danh sách Gmail được phép ngay trong web **(4A)**.
- **Nhóm Cá nhân:**
  - **Ghi chú & Lịch thông minh (1 note → nhiều mục lịch — 2B):** Tạo/sửa/tìm kiếm/gắn nhãn ghi chú. Khi một ghi chú chứa **một hoặc nhiều dòng có mốc ngày/giờ** (ví dụ: *"9h họp team"*, *"14h nộp báo cáo"*, *"mai 8h khám răng"*), hệ thống tự phân tích từng dòng và đồng bộ thành **các mục lịch riêng biệt** trên Lịch. Người dùng có thể chỉnh sửa/gỡ liên kết từng dòng ngay trong note, hoặc tạo sự kiện độc lập trực tiếp trên Lịch.
  - **Nhắc lịch trong tab (3A):** Lịch hiển thị trực quan (Tháng / Tuần / Danh sách ngày) kèm tùy chọn nhắc nhẹ bằng thông báo trình duyệt (Browser Notification + banner trong web) khi đang mở tab.
  - **Thời tiết:** Hiển thị nhiệt độ hiện tại, cảm giác thực, khả năng mưa và dự báo 5 ngày qua Open-Meteo (miễn phí, không cần key), hỗ trợ định vị trình duyệt hoặc lưu thành phố ưa thích.
  - **Webcam đảo ngược:** Xem camera trực tiếp trên trình duyệt với nút **Lật ngang (gương)**, **Lật dọc**, lưới căn khung, chọn camera và chụp ảnh PNG tải ngay về máy. Tự tắt camera hoàn toàn khi rời tab/đóng mục.
  - **Chuyển đổi file (1A):**
    - *Tức thì trên trình duyệt (không tải lên server):* Ảnh → PDF, PDF → Ảnh, Gộp PDF, Tách PDF.
    - *Qua service Python trên Render:* **PDF chữ số → Word (.docx)** và **Word (.docx) → PDF** (giữ đúng dấu tiếng Việt và bố cục; file PDF scan dạng ảnh không bôi đen chữ được sẽ được phát hiện và báo rõ cho người dùng biết).
- **Nhóm TOEIC:**
  - **Từ vựng theo mức điểm TOEIC (450 / 600 / 750 / 900+):** Bộ từ mẫu thiết kế riêng theo từng mốc + tự thêm từ cá nhân; học bằng Flashcard có phát âm, lặp lại ngắt quãng nhẹ (`Chưa nhớ` / `Hơi nhớ` / `Đã thuộc` + ngày ôn kế tiếp) và trắc nghiệm nhanh 10 câu.
  - **Luyện nghe 2 chế độ:**
    - *Bài nghe TOEIC có sẵn (Part 2–4):* Dùng file audio neural tạo sẵn tại bước build giúp giọng Anh–Mỹ–Úc nhiều người nói ổn định và tua được mượt trên cả Windows lẫn điện thoại, kèm câu hỏi, giải thích tiếng Việt và transcript ẩn/hiện.
    - *Phòng luyện MP3 cá nhân:* Kéo thả file MP3/WAV/M4A từ máy (chạy 100% cục bộ bằng Blob URL, không tải lên cloud), chỉnh tốc độ 0.5x–1.5x, tua ±5s, **lặp đoạn A–B** và khung ghi chú/chép chính tả (lưu phần chữ vào Firestore).
  - **Đánh giá năng lực & Lộ trình học TOEIC:**
    - Đặt điểm mục tiêu (450–990) và làm bài mini-test 16 câu (~12–15 phút) đủ 4 mảng: Nghe (Listening), Ngữ pháp (Grammar), Từ vựng (Vocabulary), Đọc hiểu ngắn (Reading).
    - Có sẵn **Đề chẩn đoán chuẩn** (mở là thi ngay, audio sắc nét) và nút tạo đề mới để thi lại không bị trùng câu.
    - Gemini phân tích chi tiết các câu sai, trả về báo cáo tiếng Việt có cấu trúc: ước lượng band điểm hiện tại, điểm mạnh, điểm yếu cần ưu tiên, lộ trình 4 tuần và nút nhảy thẳng tới bộ từ vựng / bài nghe đề xuất.
    - Lưu toàn bộ lịch sử thi & báo cáo vào Firestore để so sánh tiến bộ qua từng lần kiểm tra.

### Không nằm trong bản v1 (Non-Goals)
- AI Map tìm món ăn.
- OCR nhận diện chữ cho file PDF scan/ảnh chụp **(1A)**.
- Nhắc lịch ngầm qua điện thoại/email khi đã đóng trình duyệt **(3A)**.
- Dùng chung/cộng tác ghi chú hay lịch giữa nhiều tài khoản.
- Lưu trữ file MP3 hoặc file PDF/Word trên cloud.
- Đề thi bản quyền ETS cài sẵn trong repo.
- Thi thử đủ 200 câu / 2 tiếng.

### Điều kiện tuyệt đối tránh (Anti-Goals)
- Đòi thẻ tín dụng trên bất kỳ nền tảng nào (Firebase Blaze, Google Cloud Billing, API trả phí).
- Lộ `GEMINI_API_KEY` ra frontend hoặc để hở API AI/đổi file cho người chưa được duyệt.
- Để tình trạng ngủ (cold start) của Render làm chậm bất kỳ tính năng nào ngoài **PDF ↔ Word**.
- Để người dùng Google này đọc/ghi được dữ liệu của người dùng khác.
- Mất kết quả bài kiểm tra TOEIC nếu Gemini chạm giới hạn gọi miễn phí.
- Vỡ font/dấu tiếng Việt khi chuyển Word → PDF hoặc sai lệch tách dòng tiếng Việt trong note.

---

## 3. Ràng buộc kỹ thuật & hạ tầng miễn phí

| Thành phần | Dịch vụ | Gói & Giới hạn quan trọng |
|---|---|---|
| Giao diện web + API phân tích + Cấp token đổi file | **Vercel Hobby** | Miễn phí, không cần thẻ. Body API ≤ 4.5 MB → file PDF/Word upload thẳng từ trình duyệt sang Render. |
| Đăng nhập Google + NoSQL real-time | **Firebase Spark** | Miễn phí, không cần thẻ (Auth + Firestore + Service Account JSON cho Admin SDK trên Vercel). Không dùng Cloud Functions / Storage cần Blaze. |
| Chuyển đổi PDF ↔ Word | **Render Free Web Service (Docker)** | Miễn phí, không cần thẻ. RAM 512 MB, ngủ sau 15 phút (~30–50s thức dậy). Giới hạn upload ≤ 15 MB, khóa xử lý tuần tự (`asyncio.Lock`), xóa file tạm trong `finally`, cài sẵn `fonts-noto`, `fonts-dejavu`, `fonts-liberation`. |
| Động cơ đánh giá & sinh đề TOEIC | **Gemini API (Free Tier)** | `@google/genai >= 3.8.0` (`client.interactions.create`, mặc định `gemini-4-hydrogen`, `store: false`), key lưu hoàn toàn ở server (`GEMINI_API_KEY`). |
| Thời tiết | **Open-Meteo API** | Miễn phí, không cần API key. |

---

## 4. Các phương án kiến trúc đã cân nhắc

1. **Hướng 1 — Next.js (Vercel) + Firebase (Auth & Firestore NoSQL) + service Python FastAPI nhỏ (Render Free) *(Đã chọn)***
2. **Hướng 2 — Next.js (Vercel) + MongoDB Atlas (M0 Free) + Auth.js + Python FastAPI (Render) *(Không chọn)***
3. **Hướng 3 — Chỉ Next.js (Vercel) + Firestore/MongoDB, bỏ service Python *(Không chọn)***

---

## 5. Thiết kế chi tiết hệ thống, dữ liệu & giao diện

### 5.1 Quyền truy cập & Allowlist **(4A)**
- Nguồn chân lý duy nhất: `/allowlist/{emailLower}` trong Firestore + `OWNER_EMAIL` (khớp cả trong `firestore.rules` và Vercel env).
- Vercel API routes dùng Firebase Admin SDK (`FIREBASE_SERVICE_ACCOUNT_JSON`) xác thực Firebase ID token và đọc trực tiếp `/allowlist/{emailLower}`.
- Render Converter Service nhận HS256 JWT ngắn hạn (120 giây, ký bằng `CONVERTER_SHARED_SECRET`) do `POST /api/converter/token` cấp sau khi xác thực allowlist.
- Chủ web có hộp thoại **Thành viên** ngay trong web để thêm/xóa Gmail trực tiếp không cần deploy lại.

### 5.2 Ghi chú → Nhiều mục Lịch **(2B)** & Nhắc nhẹ trong tab **(3A)**
- `/users/{uid}/notes/{noteId}`: `title`, `content`, `tags[]`, `pinned`, `ignoredLineKeys[]`, `createdAt`, `updatedAt`.
- `/users/{uid}/events/{eventId}`: `title`, `description`, `startAt`, `endAt`, `allDay`, `color`, `reminderMinutes`, `sourceNoteId`, `sourceLineKey`, `autoDetected`, `createdAt`, `updatedAt`.
- Khi lưu note, dùng Firestore `WriteBatch` nguyên tử để cập nhật note và đồng bộ toàn bộ sự kiện có `sourceNoteId == noteId` (tôn trọng `ignoredLineKeys[]`). Xóa note dọn sạch sự kiện đi kèm.
- Khi tab đang mở, bộ nhắc nhẹ hiển thị banner trong web + tùy chọn Browser Notification trước giờ hẹn.

### 5.3 Chuyển đổi File **(1A)**
- Client-side tức thì: Ảnh → PDF (`pdf-lib`), PDF → Ảnh (`pdfjs-dist`), Gộp PDF, Tách PDF.
- Render FastAPI (≤ 15 MB): pre-warm `GET /health` khi mở màn hình, kiểm tra lớp chữ PDF bằng PyMuPDF (`SCANNED_PDF_UNSUPPORTED` trả HTTP `422`), chuyển PDF → Word bằng `pdf2docx`, Word → PDF bằng LibreOffice headless có sẵn font tiếng Việt, khóa `asyncio.Lock` tuần tự.

### 5.4 Học TOEIC & Đánh giá năng lực
- Mục tiêu điểm chung tại `/users/{uid}.toeicTargetScore`.
- Từ vựng: 120 từ gốc chia 4 mốc (`450`, `600`, `750`, `900+`) + `/users/{uid}/customVocab/{wordId}` + `/users/{uid}/vocabProgress/{wordId}`.
- Luyện nghe: 6 bài tập gốc Part 2–4 với audio `.mp3` neural tạo sẵn ở `public/audio/` + Phòng luyện MP3 cục bộ (Blob URL, ±5s, 0.5x–1.5x, lặp A–B, lưu ghi chú chính tả ở `/users/{uid}/listeningSessions/{sessionId}`).
- Đánh giá năng lực: Mini-test 16 câu (4 Listening + 4 Grammar + 4 Vocabulary + 4 Reading), chấm điểm tất định & lưu `/users/{uid}/toeicDiagnostics/{testId}` trước rồi gọi `/api/toeic/analyze`; nếu chạm giới hạn miễn phí vẫn giữ nguyên điểm và hiện nút thử lại; hỗ trợ `/api/toeic/generate-test` (dùng Web Speech fallback cho câu nghe sinh mới).

### 5.5 Định hướng giao diện (UI/UX — đã duyệt bản v3)
- **Phong cách:** Tối giản phẳng chuẩn **shadcn/ui Dashboard** kết hợp **Origin UI** (monochrome Zinc sáng/tối, **tuyệt đối không dùng gradient**, không emoji, viền mảnh 1px, icon nét mảnh Lucide, font số `tabular-nums`, khoảng trắng thoáng).
- **Chống cảm giác "do AI làm":** Wordmark tối giản **`nook.`** (không dùng hộp icon 4 ô vuông đại trà); toàn bộ nhãn tự nhiên như sản phẩm thật (không gắn chữ "AI", "Gemini", "Firestore", "Render", "Open-Meteo", "Python Server" trên giao diện).
- **Hiệu ứng tương tác theo con trỏ chuột:**
  - Nền hạt vi mô tương tác theo chuột (HTML5 `<canvas>` lấy cảm hứng từ Antigravity — các hạt gạch nhỏ phẳng chảy & dạt mượt quanh con trỏ, rõ nét ở màn Đăng nhập và dịu nhẹ ở nền trang chính, tôn trọng `prefers-reduced-motion`).
  - Micro-hover sắc nét trên thanh điều hướng, thẻ, dòng lịch trình, nút bấm, đáp án và nghiêng 3D nhẹ khi di chuột qua thẻ flashcard.
