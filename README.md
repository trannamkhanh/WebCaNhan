# nook. — Không Gian Cá Nhân & Luyện TOEIC

`nook.` là ứng dụng web cá nhân và luyện thi TOEIC đa người dùng (đăng nhập Google theo danh sách cho phép), thiết kế tối giản phẳng và vận hành hoàn toàn trên các gói miễn phí không cần thẻ tín dụng (**Vercel Hobby + Firebase Spark + Google AI Studio Free Tier + Render Free Docker + Open-Meteo**).

---

## Tính năng chính

### 1. Nhóm Cá nhân
- **Ghi chú & Lịch thông minh:** Soạn ghi chú theo từng dòng; tự nhận diện các dòng có mốc ngày/giờ tiếng Việt (ví dụ `9h30 họp team`, `mai 8h khám răng`) để đồng bộ thành nhiều mục lịch riêng biệt, hỗ trợ bỏ qua từng dòng không muốn lên lịch, xem Lịch theo Tháng/Tuần/Ngày và nhắc nhẹ ngay trong tab.
- **Thời tiết:** Tra cứu thời tiết hiện tại và dự báo 5 ngày qua Open-Meteo (không cần API key), hỗ trợ định vị trình duyệt và lưu thành phố mặc định.
- **Webcam:** Xem camera trực tiếp trên trình duyệt với lật ngang (gương), lật dọc, lưới căn khung 3x3, đổi camera và tải ảnh PNG tức thì; tự tắt toàn bộ luồng camera khi rời màn hình.
- **Chuyển đổi file:**
  - Chạy trực tiếp trên trình duyệt (không tải lên server): Ảnh sang PDF, PDF sang Ảnh, Gộp PDF, Tách PDF.
  - Qua microservice Python trên Render (tối đa 15 MB, cấp token HS256 120 giây): PDF chữ số sang Word (`.docx`) và Word (`.docx`) sang PDF giữ nguyên font & dấu tiếng Việt; tự phát hiện và báo rõ nếu file là PDF scan dạng ảnh.

### 2. Nhóm TOEIC
- **Đánh giá năng lực:** Chọn điểm mục tiêu (`450`, `600`, `750`, `900+`), làm bài kiểm tra 16 câu đủ 4 kỹ năng (**Nghe hiểu, Ngữ pháp, Từ vựng, Đọc hiểu**). Hỗ trợ **Đề chuẩn** (audio neural chất lượng cao tạo sẵn) và **Tạo đề mới** (kèm đọc giọng trình duyệt & fallback lời thoại). Điểm 4 kỹ năng luôn được chấm tất định và lưu Firestore trước khi phân tích chuyên sâu; nếu chạm giới hạn gọi miễn phí vẫn giữ nguyên điểm, hiển thị kế hoạch 4 tuần nền tảng và có nút **Phân tích lại**.
- **Từ vựng:** 120 từ vựng TOEIC chia theo 4 mốc điểm (`450`, `600`, `750`, `900+`) + mục **Từ của tôi**, học bằng Flashcard lật thẻ có phát âm US/UK, lặp lại ngắt quãng (`Chưa nhớ` / `Hơi nhớ` / `Đã thuộc`) và trắc nghiệm nhanh 10 câu.
- **Luyện nghe:** 2 chế độ — 6 bài hội thoại chuẩn giọng Anh–Mỹ–Úc (Part 2–4) có giải thích chi tiết và **Phòng luyện MP3 cá nhân** chạy cục bộ qua Blob URL (chỉnh tốc độ `0.5x–1.5x`, tua `±5s`, lặp đoạn `A–B`, lưu ghi chú chính tả).

---

## Cấu trúc thư mục

```text
.
├── apps/web/                 # Next.js 15 (App Router, TypeScript, Tailwind CSS v4) + API routes Vercel
├── services/converter/       # Microservice Python FastAPI + Docker chuyển đổi PDF <-> Word
├── firebase/                 # Firestore Security Rules & Indexes
└── scripts/                  # Script tạo sẵn các tệp MP3 luyện nghe & đánh giá TOEIC (edge-tts)
```

---

## Chạy cục bộ trên máy (Windows PowerShell)

### Yêu cầu môi trường
- Node.js `>= 20` và npm
- Python `>= 3.11` (cho service chuyển đổi PDF ↔ Word)
- LibreOffice Writer (chỉ cần nếu muốn chạy chuyển Word → PDF trực tiếp trên máy ngoài Docker)

### Bước 1: Cấu hình và chạy `services/converter`

```powershell
cd D:\AppCaNhan\services\converter
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

Mở `D:\AppCaNhan\services\converter\.env` và điền khóa bí mật chung (tối thiểu 32 ký tự):

```env
CONVERTER_SHARED_SECRET=thay-bang-chuoi-bi-mat-ngau-nhien-it-nhat-32-ky-tu
ALLOWED_ORIGIN=http://localhost:3000
PORT=8000
```

Chạy server converter:

```powershell
.\.venv\Scripts\uvicorn.exe app.main:app --host 0.0.0.0 --port 8000 --reload
```

### Bước 2: Cấu hình và chạy `apps/web`

Mở cửa sổ PowerShell thứ hai:

```powershell
cd D:\AppCaNhan\apps\web
npm install
Copy-Item .env.example .env.local
```

Điền đầy đủ giá trị vào `D:\AppCaNhan\apps\web\.env.local` (xem hướng dẫn lấy từng giá trị ở phần Deploy bên dưới; `CONVERTER_SHARED_SECRET` phải trùng khớp với `services/converter/.env`):

```env
NEXT_PUBLIC_FIREBASE_API_KEY=...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=...
NEXT_PUBLIC_FIREBASE_PROJECT_ID=...
NEXT_PUBLIC_FIREBASE_APP_ID=...
NEXT_PUBLIC_OWNER_EMAIL=email-cua-ban@gmail.com
NEXT_PUBLIC_CONVERTER_BASE_URL=http://localhost:8000

FIREBASE_SERVICE_ACCOUNT_JSON={"type":"service_account",...}
OWNER_EMAIL=email-cua-ban@gmail.com

GEMINI_API_KEY=...
GEMINI_MODEL=gemini-4-hydrogen

CONVERTER_BASE_URL=http://localhost:8000
CONVERTER_SHARED_SECRET=thay-bang-chuoi-bi-mat-ngau-nhien-it-nhat-32-ky-tu
```

> **Mẹo:** Khi chưa điền biến Firebase, màn hình đăng nhập vẫn có nút **Xem thử giao diện** để kiểm tra toàn bộ giao diện cục bộ trước khi nối cloud.

Khởi chạy web:

```powershell
npm run dev
```

Mở trình duyệt tại `http://localhost:3000`.

### Tạo lại tệp âm thanh MP3 mẫu (tùy chọn)
Bộ 10 tệp MP3 (`drill-1..6.mp3` và `diag-l1..4.mp3`) đã được tạo sẵn trong `apps/web/public/audio/`. Nếu chỉnh sửa nội dung trong `scripts/toeic-audio-manifest.json`, chạy lại:

```powershell
cd D:\AppCaNhan
.\services\converter\.venv\Scripts\python.exe scripts/generate-toeic-audio.py
```

---

## Hướng dẫn Deploy Online 100% Miễn Phí (Không cần thẻ tín dụng)

Thực hiện lần lượt 4 bước dưới đây để đưa `nook.` lên mạng hoàn chỉnh.

### Bước 1: Firebase Spark (Auth + Firestore) — Miễn phí, không thẻ

> **Lưu ý quan trọng:** Chỉ dùng gói **Spark (Free)**. Không bật Blaze, Cloud Functions hay Firebase Storage.

1. Truy cập [Firebase Console](https://console.firebase.google.com/) → **Add project** (tắt Google Analytics nếu muốn gọn) → tạo dự án mới.
2. **Bật đăng nhập Google:**
   - Vào **Build → Authentication → Get started**.
   - Chọn tab **Sign-in method → Google → Enable**, điền email hỗ trợ rồi bấm **Save**.
3. **Tạo cơ sở dữ liệu Firestore:**
   - Vào **Build → Firestore Database → Create database**.
   - Chọn khu vực gần Việt Nam (khuyên dùng `asia-southeast1` Singapore) → chọn **Start in production mode** → **Create**.
4. **Cập nhật chủ sở hữu trong Security Rules & deploy rules + indexes:**
   - Mở tệp `D:\AppCaNhan\firebase\firestore.rules`, tìm hàm `ownerEmail()` (khoảng dòng 124) và sửa `'replace-with-owner@gmail.com'` thành Gmail **viết thường** của bạn (trùng với `OWNER_EMAIL` và `NEXT_PUBLIC_OWNER_EMAIL`):
     ```text
     function ownerEmail() {
       return 'ten-gmail-cua-ban@gmail.com';
     }
     ```
   - Nếu đã cài Firebase CLI (`npm install -g firebase-tools`):
     ```powershell
     cd D:\AppCaNhan
     firebase login
     firebase init firestore   # Chọn project vừa tạo, trỏ rules tới firebase/firestore.rules và indexes tới firebase/firestore.indexes.json (không ghi đè file có sẵn)
     firebase deploy --only firestore:rules,firestore:indexes
     ```
   - *Hoặc làm trực tiếp trên web:* copy toàn bộ nội dung `firebase/firestore.rules` dán vào tab **Firestore Database → Rules → Publish**, sau đó vào **Indexes → Composite → Add index** cho Collection ID `events` (Scope: `Collection`) gồm `sourceNoteId` (`Ascending`) và `startAt` (`Ascending`).
5. **Lấy cấu hình Web App (`NEXT_PUBLIC_FIREBASE_*`):**
   - Vào **Project Settings (biểu tượng bánh răng) → Your apps → Add app (`</> Web`)**.
   - Đặt tên `nook-web` (không cần tích Firebase Hosting) → copy các giá trị `apiKey`, `authDomain`, `projectId`, `appId`.
6. **Tạo Service Account JSON cho server Vercel (`FIREBASE_SERVICE_ACCOUNT_JSON`):**
   - Vào **Project Settings → Service accounts → Firebase Admin SDK → Generate new private key**.
   - Mở tệp `.json` vừa tải về, copy nguyên nội dung một dòng (hoặc mã hóa Base64 một dòng nếu nền tảng không nhận xuống dòng) để dán vào biến `FIREBASE_SERVICE_ACCOUNT_JSON` trên Vercel. **Tuyệt đối không commit tệp JSON này lên Git.**

---

### Bước 2: Google AI Studio (API Key miễn phí)

1. Truy cập [Google AI Studio](https://aistudio.google.com/) và đăng nhập bằng tài khoản Google.
2. Chọn **Get API key → Create API key** (sử dụng hạn mức miễn phí Free Tier, không cần gắn tài khoản thanh toán).
3. Lưu lại giá trị này cho biến `GEMINI_API_KEY` và giữ `GEMINI_MODEL=gemini-4-hydrogen`.

---

### Bước 3: Render Free Web Service (Chuyển đổi PDF ↔ Word)

1. Đẩy mã nguồn lên repository GitHub của bạn (chỉ đẩy code, không đẩy `.env` hay file key JSON).
2. Tạo chuỗi bí mật 32+ ký tự trên PowerShell để dùng chung giữa Vercel và Render:
   ```powershell
   -join ((1..32) | ForEach-Object { "{0:x2}" -f (Get-Random -Maximum 256) })
   ```
3. Truy cập [Render Dashboard](https://dashboard.render.com/) → **New + → Web Service** → chọn repository GitHub.
4. Điền cấu hình:
   - **Name:** `nook-converter`
   - **Region:** Singapore (hoặc vùng gần nhất)
   - **Root Directory:** `services/converter`
   - **Language / Runtime:** `Docker` (Render tự dùng `services/converter/Dockerfile` có sẵn LibreOffice + bộ font tiếng Việt)
   - **Instance Type:** `Free` (`$0/month`, 512 MB RAM)
5. Thêm các **Environment Variables**:
   - `CONVERTER_SHARED_SECRET`: chuỗi 64 ký tự hex vừa tạo ở bước 2
   - `ALLOWED_ORIGIN`: tạm điền `http://localhost:3000` (sẽ cập nhật domain Vercel ngay ở Bước 4)
6. Bấm **Deploy Web Service**. Khi trạng thái là `Live`, kiểm tra đường dẫn `https://<ten-service>.onrender.com/health` trả về `{"status":"ok"}`.

---

### Bước 4: Vercel Hobby (Frontend + API Routes)

1. Truy cập [Vercel](https://vercel.com/) → **Add New… → Project** → chọn repository GitHub.
2. Cấu hình Build:
   - **Framework Preset:** Next.js
   - **Root Directory:** `apps/web`
3. Mở rộng **Environment Variables** và nhập đủ các biến theo `apps/web/.env.example`:
   - `NEXT_PUBLIC_FIREBASE_API_KEY`
   - `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
   - `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
   - `NEXT_PUBLIC_FIREBASE_APP_ID`
   - `NEXT_PUBLIC_OWNER_EMAIL` *(Gmail viết thường của chủ web)*
   - `NEXT_PUBLIC_CONVERTER_BASE_URL` *(`https://<ten-service>.onrender.com`, không có `/` ở cuối)*
   - `FIREBASE_SERVICE_ACCOUNT_JSON` *(nội dung JSON hoặc Base64 của Service Account)*
   - `OWNER_EMAIL` *(trùng `NEXT_PUBLIC_OWNER_EMAIL`)*
   - `GEMINI_API_KEY`
   - `GEMINI_MODEL` *(`gemini-4-hydrogen`)*
   - `CONVERTER_BASE_URL` *(`https://<ten-service>.onrender.com`, không có `/` ở cuối)*
   - `CONVERTER_SHARED_SECRET` *(trùng y hệt với Render)*
4. Bấm **Deploy** và lấy URL chính thức dạng `https://<ten-app>.vercel.app`.
5. **Hoàn tất liên kết bảo mật sau deploy (Bắt buộc):**
   - **Firebase Auth:** Vào **Firebase Console → Authentication → Settings → Authorized domains → Add domain** → thêm `<ten-app>.vercel.app` (nếu thiếu bước này, nút Đăng nhập Google sẽ báo lỗi domain chưa được cấp phép).
   - **Render CORS:** Vào **Render → Environment** → cập nhật `ALLOWED_ORIGIN=https://<ten-app>.vercel.app` (hoặc `https://<ten-app>.vercel.app,http://localhost:3000` nếu vẫn chạy test local) rồi lưu để Render khởi động lại.

---

## Quản lý thành viên được phép đăng nhập

1. Đăng nhập vào `nook.` bằng đúng tài khoản `OWNER_EMAIL`.
2. Ở thanh bên trái, bấm nút **Thành viên**.
3. Thêm hoặc bật/tắt/xóa địa chỉ Gmail của bạn bè/người thân cần cấp quyền (hệ thống tự chuẩn hóa chữ thường và áp dụng đồng thời ở cả Firestore Security Rules lẫn API routes trên Vercel).

---

## Kiểm tra chất lượng (Test & Build)

Chạy toàn bộ bài kiểm tra tự động và kiểm tra build từ PowerShell:

```powershell
# Kiểm tra Frontend + API Routes + TypeScript + Production Build
cd D:\AppCaNhan\apps\web
npx vitest run
npx tsc --noEmit
npm run build

# Kiểm tra Python Converter Microservice
cd D:\AppCaNhan\services\converter
.\.venv\Scripts\python.exe -m pytest -v
```
