# Thiết kế chi tiết Đợt 1 — Nâng cấp Không gian làm việc cá nhân (`nook.` Work v2)

**Ngày:** 2026-12-10  
**Phạm vi:** Đợt 1 trong lộ trình v2 (`Work v2` — toàn bộ nhóm tiện ích cá nhân). Đợt 2 (`TOEIC v2`) sẽ có bản thiết kế và kế hoạch riêng sau khi Đợt 1 hoàn tất và lên bản live.  
**Trạng thái:** Chờ người dùng duyệt (đã chốt Hướng 1 & Cách A ở bước thảo luận).

---

## 1. Mục tiêu, Phi mục tiêu & Ràng buộc toàn cục

### Mục tiêu (Intent & Why)
Biến tab **Cá nhân** của `nook.` từ bộ tiện ích cơ bản thành một không gian làm việc hằng ngày hoàn chỉnh: ghi chú hỗ trợ lịch lặp & checklist việc cần làm, mang được lịch ra ngoài trình duyệt (`.ics` & Google Calendar 1 chạm), nhảy tới mọi tài nguyên trong 1 giây bằng `Ctrl + K`, xử lý trọn bộ tác vụ PDF/OCR hay gặp (nén, ký tên, đóng dấu, quét chữ từ ảnh/PDF scan), luyện nói/chụp ảnh linh hoạt hơn với Webcam, và giữ nhịp tập trung bằng Pomodoro gắn thẳng trên thanh tiêu đề.

### Phi mục tiêu (Non-goals — ngoài phạm vi Đợt 1)
- **Không** làm các tính năng thuộc Đợt 2 (TOEIC Mistake Notebook, biểu đồ tiến bộ TOEIC, luyện điểm yếu 10 câu, Mock Test bấm giờ, dictation chấm từ, nhập CSV/Anki, audio 4 giọng).
- **Không** tích hợp OAuth 2 chiều với Google Calendar API hoặc Telegram Bot / cron ngoài (người dùng đã chốt **Cách A**: `.ics` + nút thêm nhanh vào Google Calendar).
- **Không** thêm dịch vụ trả phí hoặc server xử lý ảnh/PDF mới; giữ nguyên hạ tầng **\$0/tháng** (Vercel Hobby + Firebase Spark + Render Free + Gemini API).

### Anti-goals (Điều tuyệt đối tránh)
- Phá vỡ hoặc làm mất dữ liệu v1 đã lưu trên Firestore (`notes`, `events`, `users`, `allowlist`).
- Thêm gradient lòe loẹt, emoji trong UI, hoặc lộ thuật ngữ kỹ thuật (`AI`, `Gemini`, `Firestore`, `Render`, `MediaRecorder`, `pdf-lib`, `RRULE`) trong lời thoại tiếng Việt hướng người dùng.
- Đẩy tác vụ nặng (nén PDF, watermark) lên Render Free 0.1 vCPU gây nghẽn hoặc vượt giới hạn 4.5 MB request body trên Vercel Serverless.
- Để rò rỉ track camera/micro, `Blob URL`, `AbortController`, hoặc timer khi tắt camera / chuyển tab / hủy thao tác.

### Ràng buộc kỹ thuật toàn cục
- **Giao diện:** Phẳng tối giản theo `shadcn/ui` + `Origin UI`, bảng màu Zinc Sáng/Tối (`globals.css`), hiệu ứng hạt nền Antigravity giữ nguyên, icon Lucide `strokeWidth={1.65..1.75}`.
- **Tài khoản & Cô lập dữ liệu:** Mọi API route mới phải xác thực bằng `verifyAllowedRequest` (`src/lib/firebase/admin.ts`); mọi subcollection mới trên Firestore đều nằm dưới `/users/{uid}/...`.
- **Firestore Security Rules:** Mọi thay đổi trong `D:\AppCaNhan\firebase\firestore.rules` **bắt buộc** thực hiện qua subagent `firestore-rules-author`, đảm bảo gọn nhẹ trong hạn mức biểu thức Firestore (không vòng lặp mở rộng `validStrAt`) và deploy live sau khi xác minh.
- **Tương thích trình duyệt & SSR:** Mọi API trình duyệt (`pdfjs-dist`, `MediaRecorder`, `AudioContext`, `canvas`, `window`) phải có guard an toàn cho SSR/jsdom và thông báo tiếng Việt tự nhiên nếu trình duyệt không hỗ trợ.

---

## 2. Phương án kiến trúc đã chọn (Approaches)

### Phương án đã chốt — Hướng 1 (Xử lý tại trình duyệt tối đa + tận dụng Gemini sẵn có cho OCR)
- Lịch lặp lại lưu 1 document duy nhất với trường tùy chọn `recurrence` và mở rộng phía client trên cửa sổ ngày đang xem.
- Nén PDF & Ký tên/Watermark chạy 100% trong trình duyệt (`pdfjs-dist` + `pdf-lib` + canvas) nên tức thì và không tạo tải cho Render.
- OCR ảnh / PDF scan chuyển trang sang ảnh JPEG gọn phía client rồi gọi route mới `POST /api/converter/ocr` dùng `@google/genai` đa phương thức đang cấu hình sẵn trên Vercel.
- Pomodoro & `Ctrl + K` gắn trực tiếp vào `AppShell` trên cùng, phiên tập trung lưu nhẹ vào `users/{uid}/pomodoroSessions`.

### Phương án đã loại — Hướng 2 (Ghostscript trên Render + `Tesseract.js` phía client)
- **Lý do loại:** Render Free chỉ có 0.1 vCPU / 512 MB RAM nên nén PDF nhiều trang sẽ chậm và dễ tái diễn nghẽn; `Tesseract.js` tải ~30 MB dữ liệu ngôn ngữ và nhận diện dấu tiếng Việt / bảng biểu kém xa Gemini.

---

## 3. Thiết kế chi tiết 6 tính năng Đợt 1

### 3.1. Lịch lặp lại trong Ghi chú & Checklist việc cần làm (`NotesCalendarView`)

#### A. Ngữ pháp lịch lặp trong `src/lib/notes/time-parser.ts`
Mở rộng `ParsedScheduleLine` thêm trường tùy chọn `recurrence?: EventRecurrence | null` (mặc định `null` cho sự kiện một lần):

```ts
export type RecurrenceFrequency = "daily" | "weekly" | "weekdays" | "monthly";

export interface EventRecurrence {
  freq: RecurrenceFrequency;
  interval: number; // hiện tại cố định 1 (1..12 trong rules để mở rộng sau)
  byWeekday?: number[]; // 0=CN, 1=T2 ... 6=T7 (dùng cho weekly / weekdays)
  byMonthDay?: number; // 1..31 (dùng cho monthly)
  until?: number | null; // epoch ms tùy chọn kết thúc chuỗi lặp
}
```

Các mẫu tiếng Việt & tiếng Anh được nhận diện (ưu tiên khớp trước mẫu ngày đơn):
1. **Hàng ngày (`daily`):** `hàng ngày`, `mỗi ngày`, `every day`, `daily` → bắt đầu từ `referenceDate` (hôm nay).
2. **Ngày làm việc (`weekdays`):** `các ngày trong tuần`, `ngày làm việc`, `từ thứ 2 đến thứ 6`, `t2-t6`, `t2–t6`, `weekdays` → `freq: "weekdays"`, `byWeekday: [1, 2, 3, 4, 5]`; ngày `startAt` đầu tiên là ngày làm việc gần nhất `>= referenceDate`.
3. **Hàng tuần theo thứ (`weekly`):**
   - `mỗi thứ 2`..`mỗi thứ 7`, `mỗi thứ hai`..`mỗi thứ bảy`, `mỗi chủ nhật`, `mỗi T2`..`mỗi T7`, `mỗi CN`, `hàng tuần thứ X`, `thứ X hàng tuần`, `every Monday..Sunday`.
   - Hỗ trợ nhiều thứ trên cùng 1 dòng: `mỗi T2, T4, T6 7h tập gym` hoặc `mỗi thứ 2 và thứ 5 20h học TOEIC` → `byWeekday: [1, 3, 5]` (sắp xếp tăng dần, không trùng), `startAt` là ngày khớp đầu tiên `>= referenceDate`.
4. **Hàng tháng (`monthly`):** `mỗi tháng ngày 15`, `ngày 15 hàng tháng`, `hàng tháng ngày 15` (1..31) → `freq: "monthly"`, `byMonthDay: 15`; `startAt` là ngày 15 của tháng hiện tại (hoặc tháng sau nếu đã qua trong tháng, clamp vào ngày cuối tháng nếu tháng không có ngày 29/30/31).

**Lưu ý tránh nhầm lẫn:**
- Bỏ sạch cụm từ lặp (`mỗi thứ 2`, `hàng ngày`, `từ T2-T6`...) khỏi tiêu đề sự kiện giống như mẫu ngày/giờ hiện tại.
- Không phá vỡ bất kỳ test v1 nào (các dòng không có từ khóa lặp vẫn cho `recurrence: null`).

#### B. Mở rộng chuỗi lặp trên Lịch & Nhắc lịch (`src/lib/calendar/recurrence.ts`)
- `CalendarEventDoc` thêm trường tùy chọn `recurrence?: EventRecurrence | null` (các document v1 cũ không có trường này được coi là `null`).
- Tạo helper thuần `expandEventsForRange(events: CalendarEventDoc[], rangeStartMs: number, rangeEndMs: number): ExpandedCalendarOccurrence[]`:
  - Sự kiện không lặp trả về 1 occurrence nếu `startAt` nằm trong `[rangeStartMs, rangeEndMs]`.
  - Sự kiện lặp chiếu tất cả ngày khớp quy tắc từ `max(event.startAt, rangeStartMs)` tới `min(event.recurrence.until ?? rangeEndMs, rangeEndMs)` giữ nguyên giờ/phút địa phương (`getHours()`/`getMinutes()`) và `duration = endAt ? endAt - startAt : null`.
  - Với `monthly` ngày `byMonthDay > daysInMonth`, tự kẹp về ngày cuối tháng (ví dụ ngày 31 ở tháng 2 → 28 hoặc 29/2).
  - Mỗi occurrence mang `masterEvent: CalendarEventDoc` + `occurrenceStartAt: number` + `occurrenceEndAt: number | null` + `occurrenceKey: string` (`${event.id}@${dayKey}`) để lịch Tháng / Tuần / Lịch ngày và `findDueReminders` đều hiển thị & nhắc đúng từng ngày mà không trùng key.
- **Quyết định thiết kế (chủ động chọn):** Khi người dùng sửa hoặc xóa một sự kiện lặp lại trong modal Sự kiện, thao tác áp dụng lên **toàn bộ chuỗi lặp** và hiển thị nhãn rõ ràng `"Đang chỉnh sửa chuỗi lặp (mỗi tuần / hàng ngày...)"` + bộ chọn kiểu lặp ngay trong modal tạo/sửa sự kiện thủ công (cho phép tạo lịch lặp bằng cả ghi chú lẫn modal `+ Sự kiện`).

#### C. Checklist tương tác trong Ghi chú (`- [ ]` / `- [x]`)
- Tạo helper thuần `src/lib/notes/checklist.ts`:
  - `parseChecklistItems(content: string): ChecklistItem[]` phát hiện mọi dòng khớp `/^\s*[-*•]?\s*\[([ xX])\]\s+(.+)$/` (giữ nguyên `lineIndex`, `checked`, `text`).
  - `toggleChecklistLine(content: string, lineIndex: number): string` đảo chính xác `[ ]` ↔ `[x]` ở đúng dòng mà không làm hỏng khoảng trắng/dòng khác.
  - **Hành vi khi tick xong dòng checklist có giờ *(quyết định đề xuất từ vòng rà soát kỹ thuật)*:**
    - Dòng checklist có kèm giờ (ví dụ `- [ ] 18h thứ 6 nộp báo cáo`) hoạt động **song song** như mục việc cần làm và sự kiện lịch.
    - `hashLineKey` chuẩn hóa trạng thái `[x]`/`[X]` về `[ ]` khi tính `lineKey` (đồng thời kiểm tra tương thích ngược cả hash cũ trong `ignoredLineKeys`) để khi bấm tick `[ ]` ↔ `[x]`, **không làm đổi `eventId`**, không xóa/tạo lại sự kiện, không mất `description`/`reminderMinutes`/`createdAt` người dùng đã sửa và không hồi sinh dòng đã bị `Bỏ khỏi lịch`.
    - `ParsedScheduleLine` và `CalendarEventDoc` thêm trường tùy chọn `completed?: boolean` (mặc định `false`). Khi dòng được tick `[x]`, sự kiện vẫn giữ nguyên trên Lịch với hiển thị gọn trạng thái **Đã xong** (gạch nhẹ tiêu đề) và **tự động tắt chuông nhắc (`findDueReminders` bỏ qua sự kiện `completed === true`)**; bỏ tick `[ ]` thì khôi phục nhắc lịch như bình thường.
- Giao diện trong thẻ soạn thảo Ghi chú:
  - Khi ghi chú có ít nhất 1 mục checklist, hiển thị khối gọn **Việc cần làm** kèm chỉ số `2/5 hoàn thành` và thanh tiến độ phẳng đơn sắc; bấm vào từng dòng sẽ đảo trạng thái tick trong `draftContent` và tự động gọi `persistNoteSnapshot` ngay (như thao tác `Bỏ khỏi lịch`) để không cần bấm thêm nút Lưu.
  - Nút nhỏ `+ Thêm mục việc` cạnh thanh thẻ giúp chèn nhanh dòng `- [ ] ` vào cuối ghi chú.

---

### 3.2. Xuất file `.ics` & Thêm nhanh vào Google Calendar (Cách A)

Tạo module thuần `src/lib/calendar/export.ts`:
1. **`exportEventsToIcs(events: CalendarEventDoc[], calendarName?: string): string`:**
   - Sinh chuẩn RFC 5545 (`BEGIN:VCALENDAR`, `VERSION:2.0`, `PRODID:-//nook.//Personal Calendar//VI`, `CALSCALE:GREGORIAN`, `X-WR-CALNAME:nook.`).
   - Mỗi `CalendarEventDoc` tạo 1 `VEVENT` với:
     - `UID:${event.id}@nook-desk.vercel.app`, `DTSTAMP` (UTC), `SUMMARY` (escape `\\`, `;`, `,`, `\n`), `DESCRIPTION`.
     - Sự kiện cả ngày (`allDay: true`): `DTSTART;VALUE=DATE:YYYYMMDD` và `DTEND;VALUE=DATE:YYYYMMDD` (ngày kế tiếp theo chuẩn RFC 5545).
     - Sự kiện có giờ: dùng local floating time `DTSTART:YYYYMMDDTHHMMSS` (hoặc UTC) — **quyết định chọn:** dùng **UTC (`YYYYMMDDTHHMMSSZ`)** cho sự kiện một lần và **local floating time (`YYYYMMDDTHHMMSS`) kèm `X-WR-TIMEZONE`** (hoặc local time chuẩn không lệch múi giờ khi đổi giờ mùa hè) cho sự kiện có `RRULE` để Google Calendar và Apple Calendar nhập vào đúng giờ địa phương Việt Nam (`UTC+7`)!
     - `DTEND`: dùng `event.endAt` nếu có, ngược lại mặc định `startAt + 60 phút`.
     - `RRULE`: ánh xạ đầy đủ `daily` (`FREQ=DAILY`), `weekly` (`FREQ=WEEKLY;BYDAY=MO,WE,FR`), `weekdays` (`FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR`), `monthly` (`FREQ=MONTHLY;BYMONTHDAY=15`), kèm `;UNTIL=...` nếu có.
     - `VALARM`: nếu `reminderMinutes !== null`, thêm `BEGIN:VALARM` / `ACTION:DISPLAY` / `TRIGGER:-PT{M}M`.
     - Gấp dòng (line folding) theo chuẩn RFC 5545 tối đa 75 octet với `\r\n `.
2. **`buildGoogleCalendarUrl(event: CalendarEventDoc, occurrenceStartAt?: number): string`:**
   - Tạo đường dẫn `https://calendar.google.com/calendar/render?action=TEMPLATE&text=...&dates=...&details=...` (kèm `&recur=RRULE:...` nếu sự kiện có lặp lại).
   - Mở ở tab mới với `target="_blank" rel="noopener noreferrer"`.
3. **Điểm đặt trên UI (`NotesCalendarView`):**
   - Thanh công cụ Lịch: thêm nút **Xuất .ics** (xuất toàn bộ lịch của người dùng thành `nook-lich-YYYY-MM-DD.ics`).
   - Trên từng mục sự kiện trong danh sách ngày & trong modal chỉnh sửa sự kiện: thêm nút nhỏ **Google Calendar** (mở link 1 chạm) và **Tải .ics** riêng sự kiện đó.

---

### 3.3. Tìm kiếm nhanh toàn ứng dụng (`Ctrl + K` / `Cmd + K`)

- **Component mới:** `src/components/layout/command-palette.tsx` + helper tìm kiếm thuần `src/lib/search/command-search.ts`.
- **Điểm mở:**
  - Phím tắt toàn cục `Ctrl + K` (Windows/Linux) hoặc `Cmd + K` (macOS), tự bỏ qua khi đang gõ bộ gõ tiếng Việt (`isComposing`).
  - Nút gọn trên thanh tiêu đề `AppShell` (`Tìm nhanh` kèm nhãn phím `Ctrl K`).
- **Phạm vi tìm kiếm tức thì (không phân biệt dấu tiếng Việt — gõ `hop nhom` vẫn ra `họp nhóm`):**
  1. **Điều hướng & Thao tác nhanh:** 7 mục sidebar + `Tạo ghi chú mới`, `Thêm sự kiện lịch`, `Bật / Tạm dừng Pomodoro`, `Chuyển giao diện Sáng / Tối`.
  2. **Ghi chú:** tìm theo tiêu đề, nội dung và thẻ (`tags`) → chọn sẽ chuyển sang `work-notes` và chọn đúng ghi chú đó.
  3. **Sự kiện lịch:** tìm theo tiêu đề & mô tả → chọn sẽ chuyển sang `work-notes` và nhảy lịch tới đúng ngày sự kiện đó.
  4. **Từ vựng TOEIC:** tìm trong 120 từ sẵn có + từ cá nhân (`customVocab`) theo từ tiếng Anh, nghĩa tiếng Việt, chủ đề → chọn sẽ chuyển sang `toeic-vocab` đúng mốc điểm (`tier`) và lọc/hiển thị từ đó.
- **Cách nạp dữ liệu (tối ưu read Firestore):**
  - Chỉ đọc `notes`, `events`, `customVocab` (limit hợp lý, ví dụ tối đa 100 ghi chú gần nhất, 100 sự kiện, 200 từ cá nhân) **khi người dùng mở hộp `Ctrl + K`** (có cache ngắn trong phiên mở và làm mới mỗi lần mở lại) — không mở thêm listener chạy nền khi không dùng! Trong Demo Mode thì tìm ngay trên dữ liệu mẫu cục bộ.
- **Điều hướng bàn phím:** `ArrowUp` / `ArrowDown` di chuyển chọn mục đang highlight, `Enter` mở ngay, `Escape` hoặc click nền tối để đóng; tự trả focus gọn khi đóng.
- **Điều hướng sâu từ `HomePage`:** Truyền thêm optional `initialSelectedNoteId` / `initialSelectedDateMs` / `pendingAction` vào `NotesCalendarView` và `initialSearchQuery` vào `VocabView` (có token tăng dần để chọn lại nhiều lần vẫn kích hoạt).

---

### 3.4. Mở rộng bộ công cụ File (`ConverterView` + `/api/converter/ocr`)

Giữ thanh công cụ sạch, không chật chội bằng **5 tab chính** (nhóm các công cụ cùng họ thành sub-mode nhất quán với v1):
1. `PDF → Word` *(v1)*
2. `Word → PDF` *(v1)*
3. `Ảnh ↔ PDF` *(v1)*
4. `Gộp / Tách / Nén PDF` *(mở rộng thêm sub-mode **Nén PDF** & **Ký & Đóng dấu** — hoặc tách thành 6 tab `grid-cols-2 sm:grid-cols-3 lg:grid-cols-6` gọn gàng: `PDF → Word`, `Word → PDF`, `Ảnh ↔ PDF`, `Gộp / Tách PDF`, `Nén & Đóng dấu`, `Trích chữ (OCR)`)*
   - **Quyết định chọn:** Dùng **6 tab gọn** (`grid-cols-2 sm:grid-cols-3 lg:grid-cols-6`):
     - Tab 1–4 giữ nguyên tên & test cũ 100% (`PDF → Word`, `Word → PDF`, `Ảnh ↔ PDF`, `Gộp / Tách PDF`).
     - Tab 5: **`Nén & Đóng dấu`** (gồm 2 sub-mode: **Nén PDF** và **Ký tên & Watermark**).
     - Tab 6: **`Trích chữ (OCR)`** (nhận ảnh chụp `PNG/JPG/WEBP` hoặc `PDF scan`).

#### A. Nén PDF (100% trình duyệt — `src/lib/converter/pdf-tools.ts`)
- Chế độ nén chọn 1 trong 3 mức:
  - **Nhẹ nhất** (`scale ~ 1.2` / ~110 DPI, JPEG `0.62`) — tối ưu nộp CV/báo cáo dung lượng nhỏ.
  - **Cân bằng (Mặc định)** (`scale ~ 1.55` / ~150 DPI, JPEG `0.76`) — giữ chữ rõ, giảm mạnh ảnh nhúng.
  - **Rõ nét** (`scale ~ 2.0` / ~190 DPI, JPEG `0.86`).
- Giới hạn an toàn: tối đa **60 trang / file** (báo gợi ý tách trang ở tab Gộp/Tách nếu vượt quá) để không tràn bộ nhớ trình duyệt.
- Tiến trình thực tế: hiển thị `Đang nén trang X / Y...`, giải phóng canvas mỗi trang (`canvas.width = 0; page.cleanup()`).
- Sau khi nén xong: hiển thị so sánh rõ **Trước → Sau** (`4.66 MB → 1.28 MB · Giảm 72%`) và nút tải về. Nếu file sau nén lớn hơn hoặc bằng file gốc (ví dụ PDF thuần chữ đã rất nhẹ), thông báo rõ *"File gốc đã tối ưu, không cần nén thêm"* và không ép tải bản lớn hơn.

#### B. Ký tên & Watermark PDF (100% trình duyệt — `src/lib/converter/pdf-tools.ts`)
- **Watermark chữ (hỗ trợ đầy đủ tiếng Việt không vỡ dấu):**
  - Nhập nội dung watermark (1–80 ký tự, mặc định gợi ý `BẢN NHÁP`), chọn độ mờ (`15% / 25% / 40%`), góc xoay (`-45°` chéo / `0°` ngang), bố cục (`Giữa trang` / `Lặp lưới`), phạm vi trang (`Tất cả trang` hoặc nhập khoảng trang qua `parsePageRange`).
  - Render chữ tiếng Việt lên `<canvas>` trong suốt ở độ phân giải cao (dùng font `Be Vietnam Pro` / `sans-serif`) → xuất PNG → nhúng vào các trang PDF bằng `pdf-lib` `embedPng` và `drawImage` có `opacity` + `rotate`. Đảm bảo dấu tiếng Việt sắc nét 100%.
- **Chữ ký tay / Ảnh chữ ký:**
  - Khung vẽ chữ ký trực tiếp (`<canvas>` bắt `pointerdown`/`pointermove`/`pointerup` mượt cho cả chuột & cảm ứng), chọn màu mực (`Đen` / `Xanh đậm`), nút `Xóa vẽ lại`, HOẶC nút `Tải ảnh chữ ký (PNG)` nếu người dùng đã có chữ ký nền trong suốt.
  - Chọn trang ký (`Trang cuối` / `Tất cả trang` / `Trang chỉ định`), vị trí (`Góc phải dưới` / `Giữa dưới` / `Góc trái dưới`), kích thước chữ ký (`Nhỏ 18%` / `Vừa 25%` / `Lớn 34%` bề rộng trang).
  - Bấm **Xuất PDF đã ký** → tải ngay file `<ten-file>-da-ky.pdf`.

#### C. Trích chữ (OCR) từ ảnh hoặc PDF scan (`POST /api/converter/ocr` + `src/lib/converter/ocr.ts`)
- **Đầu vào & chia lô tự động phía trình duyệt *(quyết định đề xuất từ vòng rà soát kỹ thuật)*:**
  - Chấp nhận tối đa **10 ảnh** (`PNG`, `JPG`, `WEBP`) hoặc **1 file PDF** (mặc định quét tối đa **10 trang đầu**, hoặc cho nhập khoảng trang tối đa 10 trang qua `parsePageRange` khi PDF > 10 trang).
  - Thu gọn mỗi ảnh/trang về cạnh dài tối đa `1600px`, nén JPEG `0.82` để giữ sắc nét dấu tiếng Việt.
  - **Chia lô tuần tự tự động (tối đa 2 trang / request, mỗi lô đảm bảo `<= 2.5 MB` JSON):** giúp 10 trang tài liệu dày không bao giờ chạm trần `4.5 MB` hay timeout của Vercel Hobby, hiển thị tiến trình rõ (`Đang trích xuất trang 3–4 / 10...`), hỗ trợ nút **Hủy** (`AbortController`) giữa chừng, và **giữ lại kết quả các trang đã quét xong** kèm cảnh báo rõ nếu 1 lô sau bị lỗi mạng/hạn mức.
- **API Route `POST /api/converter/ocr` (`runtime = "nodejs"`, `maxDuration = 60`):**
  - Xác thực bằng `verifyAllowedRequest(req)` (y hệt `/api/converter/token` và `/api/toeic/analyze`).
  - Kiểm tra dữ liệu bằng `zod`: `pages` gồm `1..3` phần tử `{ mimeType: "image/jpeg" | "image/png" | "image/webp", dataBase64: string, pageLabel?: string }`, tổng số byte base64 `<= 3.2 MB`.
  - **Chọn model *(quyết định đề xuất từ vòng rà soát kỹ thuật)*:** ưu tiên `process.env.GEMINI_OCR_MODEL?.trim() || process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite"` — dùng ngay `GEMINI_MODEL=gemini-3.5-flash-lite` đang chạy ổn định trên Vercel production (không cần thêm biến môi trường mới), đồng thời cho phép tách riêng `GEMINI_OCR_MODEL` sau này nếu cần.
  - Gọi `@google/genai` `interactions.create({ model, store: false, system_instruction, input: [textPrompt, ...imageParts] })`, trích xuất văn bản nguyên gốc giữ đúng dấu tiếng Việt, xuống dòng, tiêu đề và bảng (Markdown sạch, không bịa thêm nội dung).
  - Xử lý lỗi `429` / `503` / mạng rõ ràng bằng thông báo tiếng Việt thân thiện (không nhắc tên mô hình hay nhà cung cấp).
- **Đầu ra trên giao diện:**
  - Vùng kết quả chỉnh sửa được (`<textarea>`), thống kê số trang đã quét & số từ.
  - 4 thao tác ngay lập tức:
    1. **Sao chép văn bản** (kèm phản hồi `Đã sao chép`).
    2. **Lưu thành Ghi chú mới** (lưu thẳng vào `users/{uid}/notes/{id}` qua `saveNoteWithCalendarBatch`, tự động đồng bộ luôn nếu tài liệu quét có mốc giờ!).
    3. **Tải file `.txt`** (UTF-8).
    4. **Tải file Word (`.docx`)** (tạo tệp OOXML `.docx` hợp lệ ngay tại trình duyệt bằng `jszip` đã có sẵn — tách đoạn & tiêu đề sạch, mở chuẩn trong Microsoft Word/Google Docs mà không cần gọi Render!).

---

### 3.5. Mở rộng Webcam (`WebcamView` + `src/lib/webcam/stream.ts`)

1. **Đếm ngược trước khi chụp ảnh PNG:**
   - Thêm bộ chọn nhanh `0s` (Chụp ngay) / `3s` / `5s` cạnh nút **Chụp ảnh**.
   - Khi chọn `3s` hoặc `5s` và bấm **Chụp ảnh**: hiển thị số đếm lớn gọn gàng ngay chính giữa khung hình + nút **Hủy**; về `0` thì chụp PNG theo đúng chiều lật hiện tại và tải xuống như cũ.
   - Tắt camera, đổi thiết bị, hoặc rời tab trong lúc đang đếm ngược sẽ hủy bộ đếm ngay lập tức (không chụp nhầm).
2. **Quay video ngắn (`.webm`) đúng chiều lật gương:**
   - Nút **Quay video** / **Dừng & lưu** + công tắc tùy chọn **Thu âm micro** (mặc định **Tắt** để không tự hỏi quyền micro khi người dùng chỉ mở gương; chỉ xin quyền `audio: true` khi người dùng bật công tắc micro và bấm quay).
   - Kỹ thuật giữ chiều lật gương: dùng 1 `<canvas>` ẩn kích thước khớp video (giới hạn tối đa `1280×720` để nhẹ CPU), vẽ từng khung hình qua `requestAnimationFrame` với đúng `flipH`/`flipV` hiện tại, lấy `canvas.captureStream(30)` và ghép thêm track micro (nếu bật) đưa vào `MediaRecorder`.
   - Chọn codec tương thích tốt nhất theo `MediaRecorder.isTypeSupported`: `video/webm;codecs=vp9,opus` → `video/webm;codecs=vp8,opus` → `video/webm`. Nếu trình duyệt không hỗ trợ `MediaRecorder` hoặc `captureStream`, hiển thị cảnh báo tiếng Việt lịch sự.
   - Hiển thị chấm đỏ trạng thái + đồng hồ `MM:SS / 05:00`, tự dừng an toàn tại mốc `5 phút (300 giây)` để không phình RAM; dừng quay xong tải ngay `nook-video-YYYYMMDD-HHMMSS.webm`, thu hồi Blob URL sau tải, và **ngắt sạch `MediaRecorder`, `rAF`, track micro, track camera** khi dừng hoặc unmount.

---

### 3.6. Đồng hồ Pomodoro trên thanh tiêu đề (`PomodoroWidget`)

- **Vị trí & Giao diện (`AppShell` sticky header):**
  - Nằm ngay bên trái nút đổi giao diện Sáng/Tối: một nút viên nang gọn hiển thị trạng thái đồng hồ (ví dụ `25:00` kèm icon đồng hồ/play + chấm màu trạng thái khi đang chạy) để nhìn được thời gian còn lại dù đang ở tab Ghi chú, Chuyển đổi file hay TOEIC.
  - Bấm vào mở popover gọn (đóng bằng `Escape` hoặc click ra ngoài):
    - Chọn chế độ: **Tập trung (25p)** / **Nghỉ ngắn (5p)** / **Nghỉ dài (15p)** (chỉ đổi khi đang dừng hoặc bấm đặt lại).
    - Chọn nhóm mục tiêu: **Công việc** hoặc **TOEIC** + ô nhãn ngắn tùy chọn (tối đa 100 ký tự, ví dụ `Ôn Part 5` hoặc `Viết báo cáo`).
    - Nút **Bắt đầu / Tạm dừng**, **Đặt lại**, công tắc **Âm báo** (bật mặc định).
    - Hiển thị **Số phiên tập trung hoàn thành hôm nay** (ví dụ `3 phiên · 75 phút hôm nay`) và danh sách gọn 5 phiên gần nhất trong ngày.
- **Độ chính xác & Âm báo:**
  - Tính thời gian còn lại bằng mốc `targetEndAtMs - Date.now()` (chống trôi giờ khi trình duyệt giảm tần suất `setInterval` ở tab nền).
  - Khi hết phiên tập trung: phát âm chuông 2 nốt nhẹ bằng Web Audio API (`AudioContext` — không cần file mp3, bắt lỗi an toàn nếu trình duyệt chặn autoplay), hiển thị banner chúc mừng gọn trong app, tự chuyển gợi ý sang `Nghỉ ngắn 5p` (hoặc `Nghỉ dài 15p` sau mỗi 4 phiên), và lưu 1 bản ghi vào Firestore `users/{uid}/pomodoroSessions/{sessionId}` (hoặc state cục bộ nếu đang ở Demo Mode).

---

## 4. Thay đổi dữ liệu & Firestore Security Rules

### 4.1. Mở rộng `CalendarEventDoc` (tương thích ngược 100%)
- Thêm 2 trường tùy chọn `recurrence?: EventRecurrence | null` và `completed?: boolean` vào `CalendarEventDoc` trong `src/types/domain.ts` và `sanitizeEventForFirestore` trong `src/lib/notes/sync.ts`.
- Mọi sự kiện cũ chưa có trường `recurrence` / `completed` vẫn đọc/sửa/xóa bình thường.

### 4.2. Subcollection mới: `users/{uid}/pomodoroSessions/{sessionId}`
```ts
export type PomodoroCategory = "work" | "toeic";

export interface PomodoroSessionDoc {
  id: string;
  category: PomodoroCategory;
  label: string; // <= 100 chars (có thể rỗng)
  durationMinutes: number; // 1..180
  completedAt: number; // epoch ms >= 0
  dayKey: string; // "YYYY-MM-DD" theo giờ địa phương để gom nhóm theo ngày nhanh
}
```

### 4.3. Cập nhật `firebase/firestore.rules` (ủy quyền `firestore-rules-author`)
- Trong `isValidCalendarEvent(eventId)`: thêm `'recurrence'` và `'completed'` vào `hasOnlyAllowedFields`, kiểm tra `(!('completed' in data) || data.completed is bool)`, và validator gọn `isValidRecurrence(rec)` (kiểm tra `rec is map`, `freq in ['daily', 'weekly', 'weekdays', 'monthly']`, `interval is number && interval >= 1 && interval <= 12`, `byWeekday` qua `isValidList(..., 7)`, `byMonthDay` số nguyên `1..31`, `until` null hoặc number `>= 0` — tổng < 25 biểu thức).
- Thêm nhánh `match /pomodoroSessions/{sessionId}` dưới `match /users/{uid}`:
  - `read`, `delete`: `isAuthorizedUser(uid)`.
  - `create`: `isAuthorizedUser(uid) && isValidPomodoroSession(sessionId)`.
  - `update`: `false` (lịch sử phiên hoàn thành là bất biến; chỉ tạo hoặc xóa).
- Không dùng vòng lặp trải dài; tổng biểu thức mỗi rule giữ an toàn dưới 200/1000.

---

## 5. Phạm vi để mở cho kỹ sư triển khai (Left to the Builder)
- Cách chia nhỏ các sub-component UI nội bộ (ví dụ `SignaturePad`, `PdfToolsPanel`, `OcrPanel`, `PomodoroPopover`) miễn giữ file gọn, sạch, có unit/component test rõ ràng.
- Lựa chọn chính xác tên icon trong `lucide-react` và khoảng cách padding/spacing khớp hệ thống design token hiện có trong `globals.css`.
- Cấu trúc chi tiết từng test case cho Vitest (giữ 100% 130 test v1 tiếp tục xanh + bổ sung test cho mọi tính năng mới).
