import React from "react";
import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Chính sách quyền riêng tư — nook.",
  description:
    "Cách nook. bảo vệ dữ liệu tài khoản, ghi chú cá nhân, webcam cục bộ và quyền yêu cầu xóa dữ liệu của bạn.",
};

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-[var(--bg)] px-4 py-8 text-[var(--text)] sm:px-6 sm:py-12">
      <main className="mx-auto max-w-2xl space-y-5">
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="font-editorial text-xl font-extrabold tracking-[-0.04em] text-[var(--text)]"
          >
            nook<span className="text-[var(--text-subtle)]">.</span>
          </Link>
          <Link href="/" className="ui-btn-outline h-8 px-3 text-xs">
            Quay lại ứng dụng
          </Link>
        </div>

        <article className="ui-card space-y-5 p-5 sm:p-7">
          <header className="space-y-1.5 border-b border-[var(--border)] pb-4">
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-subtle)]">
              Quyền riêng tư &amp; An toàn dữ liệu
            </div>
            <h1 className="font-editorial text-2xl font-bold tracking-tight">
              Chính sách quyền riêng tư của nook.
            </h1>
            <p className="text-xs text-[var(--text-muted)]">
              Áp dụng cho ứng dụng web và ứng dụng Android tại{" "}
              <span className="font-mono">nookdesk.app</span>. Cập nhật lần cuối:
              16/12/2026.
            </p>
          </header>

          <section className="space-y-1.5 text-sm leading-relaxed text-[var(--text-muted)]">
            <h2 className="text-sm font-semibold text-[var(--text)]">
              1. Dữ liệu chúng tôi lưu trữ
            </h2>
            <p>
              Khi bạn đăng nhập bằng Google hoặc Email/Mật khẩu, nook. chỉ lưu
              trữ địa chỉ email, tên hiển thị và dữ liệu không gian làm việc do
              chính bạn tạo ra (ghi chú, lịch cá nhân, cột mốc đồ án, tiến độ từ
              vựng và lịch sử ôn luyện TOEIC) để đồng bộ giữa các thiết bị của
              bạn.
            </p>
          </section>

          <section className="space-y-1.5 text-sm leading-relaxed text-[var(--text-muted)]">
            <h2 className="text-sm font-semibold text-[var(--text)]">
              2. Dữ liệu xử lý hoàn toàn cục bộ trên thiết bị
            </h2>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                <strong className="text-[var(--text)]">Webcam &amp; Quay video:</strong>{" "}
                hình ảnh và video từ camera chỉ chạy trực tiếp trong trình duyệt
                trên máy của bạn, không tự động tải lên máy chủ.
              </li>
              <li>
                <strong className="text-[var(--text)]">Phòng Lab luyện nghe &amp; tranh Part 1:</strong>{" "}
                tệp âm thanh MP3 và ảnh luyện tập bạn chọn từ máy chỉ đọc tạm
                thời trong phiên trình duyệt, không lưu trữ trên máy chủ.
              </li>
              <li>
                <strong className="text-[var(--text)]">Chuyển đổi tệp PDF/Ảnh:</strong>{" "}
                các thao tác nén, ghép, tách, chèn chữ ký PDF được xử lý trực
                tiếp tại thiết bị; chỉ những nội dung bạn chủ động gửi phân tích
                trợ lý AI mới được chuyển qua kết nối mã hóa HTTPS.
              </li>
            </ul>
          </section>

          <section className="space-y-1.5 text-sm leading-relaxed text-[var(--text-muted)]">
            <h2 className="text-sm font-semibold text-[var(--text)]">
              3. Không chia sẻ cho bên thứ ba &amp; Không quảng cáo
            </h2>
            <p>
              nook. không bán, không cho thuê dữ liệu cá nhân và không gắn quảng
              cáo theo dõi hành vi người dùng. Dữ liệu của mỗi tài khoản được cô
              lập nghiêm ngặt theo mã định danh riêng của người dùng đó.
            </p>
          </section>

          <section className="space-y-1.5 text-sm leading-relaxed text-[var(--text-muted)]">
            <h2 className="text-sm font-semibold text-[var(--text)]">
              4. Quyền xóa dữ liệu và tài khoản
            </h2>
            <p>
              Bạn có thể xóa từng ghi chú, đồ án, từ vựng hoặc lịch sử luyện thi
              trực tiếp bên trong ứng dụng bất kỳ lúc nào. Để yêu cầu xóa toàn
              bộ tài khoản và toàn bộ dữ liệu đồng bộ liên quan, vui lòng gửi
              email từ địa chỉ đã đăng ký tới{" "}
              <a
                href="mailto:namkhanhtran10@gmail.com?subject=Yeu%20cau%20xoa%20tai%20khoan%20nook."
                className="font-medium text-[var(--text)] underline underline-offset-2"
              >
                namkhanhtran10@gmail.com
              </a>{" "}
              — yêu cầu sẽ được xử lý xóa sạch trong vòng 48 giờ.
            </p>
          </section>
        </article>
      </main>
    </div>
  );
}
