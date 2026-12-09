"use client";

import React, { useState } from "react";
import {
  ArrowLeftRight,
  BookOpen,
  CalendarDays,
  Camera,
  CloudSun,
  Gauge,
  Headphones,
  type LucideIcon,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import type { NavViewId } from "@/types/domain";

interface PlaceholderViewMeta {
  title: string;
  subtitle: string;
  icon: LucideIcon;
}

const VIEW_META: Record<NavViewId, PlaceholderViewMeta> = {
  "work-notes": {
    title: "Ghi chú & Lịch",
    subtitle:
      "Soạn ghi chú theo dòng, tự nhận diện mốc giờ để đồng bộ lên lịch và nhắc nhẹ ngay trong tab.",
    icon: CalendarDays,
  },
  "work-weather": {
    title: "Thời tiết",
    subtitle:
      "Theo dõi nhiệt độ hiện tại, độ ẩm, khả năng mưa và dự báo 5 ngày cho thành phố bạn chọn.",
    icon: CloudSun,
  },
  "work-webcam": {
    title: "Webcam",
    subtitle:
      "Xem nhanh khung hình camera trực tiếp với tùy chọn lật gương, lưới căn khung và chụp ảnh PNG.",
    icon: Camera,
  },
  "work-converter": {
    title: "Chuyển đổi file",
    subtitle:
      "Gộp, tách, chuyển ảnh sang PDF ngay trên trình duyệt và chuyển đổi qua lại PDF với Word.",
    icon: ArrowLeftRight,
  },
  "toeic-eval": {
    title: "Đánh giá năng lực",
    subtitle:
      "Làm bài kiểm tra nhanh 4 kỹ năng, xem điểm mạnh yếu và lộ trình ôn tập theo điểm mục tiêu.",
    icon: Gauge,
  },
  "toeic-vocab": {
    title: "Từ vựng",
    subtitle:
      "Học bộ từ vựng TOEIC theo từng mốc điểm với thẻ ghi nhớ, phát âm và ôn tập ngắt quãng.",
    icon: BookOpen,
  },
  "toeic-listening": {
    title: "Luyện nghe",
    subtitle:
      "Luyện nghe theo đoạn hội thoại chuẩn giọng Anh–Mỹ–Úc hoặc nạp file MP3 riêng để lặp đoạn A–B.",
    icon: Headphones,
  },
};

export default function HomePage() {
  const [activeView, setActiveView] = useState<NavViewId>("work-notes");
  const meta = VIEW_META[activeView];
  const Icon = meta.icon;

  return (
    <AppShell
      activeView={activeView}
      onNavigate={setActiveView}
      sidebarEventCount={0}
      weatherTempLabel={null}
      vocabDueCount={0}
      latestToeicScore={null}
      userEmail="preview@nook.local"
      isOwner={false}
      onOpenMembers={() => {}}
      onSignOut={() => {}}
    >
      <section className="space-y-4">
        <div className="ui-card p-6">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]">
              <Icon className="h-5 w-5" strokeWidth={1.7} />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-semibold tracking-tight text-[var(--text)]">
                {meta.title}
              </h1>
              <p className="mt-1 text-sm leading-relaxed text-[var(--text-muted)]">
                {meta.subtitle}
              </p>
            </div>
          </div>
        </div>
      </section>
    </AppShell>
  );
}
