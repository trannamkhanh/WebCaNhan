"use client";

import React, { useCallback, useState } from "react";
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
import { useAuth } from "@/components/auth/auth-provider";
import { LoginScreen } from "@/components/auth/login-screen";
import { MemberDialog } from "@/components/auth/member-dialog";
import { AppShell } from "@/components/layout/app-shell";
import { NotesCalendarView } from "@/components/work/notes-calendar-view";
import { WeatherView } from "@/components/work/weather-view";
import { WebcamView } from "@/components/work/webcam-view";
import { ConverterView } from "@/components/work/converter-view";
import { VocabView } from "@/components/toeic/vocab-view";
import { ListeningView } from "@/components/toeic/listening-view";
import type { NavViewId, VocabTier } from "@/types/domain";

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

function renderView(
  activeView: NavViewId,
  onTodayEventCountChange: (count: number) => void,
  onWeatherTempLabelChange: (label: string | null) => void,
  preferredVocabTier: VocabTier | null,
  onVocabDueCountChange: (count: number) => void
): React.ReactNode {
  if (activeView === "work-notes") {
    return (
      <NotesCalendarView
        onTodayEventCountChange={onTodayEventCountChange}
      />
    );
  }

  if (activeView === "work-weather") {
    return (
      <WeatherView onTempLabelChange={onWeatherTempLabelChange} />
    );
  }

  if (activeView === "work-webcam") {
    return <WebcamView />;
  }

  if (activeView === "work-converter") {
    return <ConverterView />;
  }

  if (activeView === "toeic-vocab") {
    return (
      <VocabView
        initialTier={preferredVocabTier}
        onDueCountChange={onVocabDueCountChange}
      />
    );
  }

  if (activeView === "toeic-listening") {
    return <ListeningView />;
  }

  const meta = VIEW_META[activeView];
  const Icon = meta.icon;

  return (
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
  );
}

export default function HomePage() {
  const { status, user, isOwner, isDemoMode, signOutUser } = useAuth();
  const [activeView, setActiveView] = useState<NavViewId>("work-notes");
  const [memberDialogOpen, setMemberDialogOpen] = useState(false);
  const [todayEventCount, setTodayEventCount] = useState(0);
  const [weatherTempLabel, setWeatherTempLabel] = useState<string | null>(null);
  const [vocabDueCount, setVocabDueCount] = useState(0);
  const [preferredVocabTier, setPreferredVocabTier] =
    useState<VocabTier | null>(null);

  const handleCloseMembers = useCallback(() => {
    setMemberDialogOpen(false);
  }, []);

  const handleNavigate = useCallback((view: NavViewId) => {
    setPreferredVocabTier(null);
    setActiveView(view);
  }, []);

  const handleSignOut = useCallback(() => {
    setMemberDialogOpen(false);
    setTodayEventCount(0);
    setWeatherTempLabel(null);
    setVocabDueCount(0);
    setPreferredVocabTier(null);
    void signOutUser();
  }, [signOutUser]);

  if (status !== "ready" || !user) {
    return <LoginScreen />;
  }

  const ownerEmail = (process.env.NEXT_PUBLIC_OWNER_EMAIL ?? "")
    .trim()
    .toLowerCase();

  return (
    <>
      <AppShell
        activeView={activeView}
        onNavigate={handleNavigate}
        sidebarEventCount={todayEventCount}
        weatherTempLabel={weatherTempLabel}
        vocabDueCount={vocabDueCount}
        latestToeicScore={null}
        userEmail={user.email}
        isOwner={isOwner}
        onOpenMembers={() => setMemberDialogOpen(true)}
        onSignOut={handleSignOut}
      >
        <div className="space-y-4">
          {isDemoMode && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-2.5 text-xs text-[var(--text-muted)]">
              <span>
                Đang ở chế độ xem thử giao diện — dữ liệu chỉ hiển thị cục bộ
                và chưa được lưu đồng bộ.
              </span>
              <button
                type="button"
                onClick={handleSignOut}
                className="ui-btn-outline h-7 px-2.5 text-xs"
              >
                Quay lại đăng nhập
              </button>
            </div>
          )}

          {renderView(
            activeView,
            setTodayEventCount,
            setWeatherTempLabel,
            preferredVocabTier,
            setVocabDueCount
          )}
        </div>
      </AppShell>

      <MemberDialog
        open={memberDialogOpen && isOwner}
        onClose={handleCloseMembers}
        ownerEmail={ownerEmail}
      />
    </>
  );
}
