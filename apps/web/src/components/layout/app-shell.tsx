"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Bell,
  BookOpen,
  BookText,
  CalendarDays,
  Camera,
  ChevronRight,
  CloudSun,
  Download,
  FolderKanban,
  Gamepad2,
  Gauge,
  Headphones,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Moon,
  Search,
  Smartphone,
  Sun,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import type { NavViewId } from "@/types/domain";
import { ParticleCanvas } from "../ui/particle-canvas";
import { InstallAppModal } from "../pwa/install-app-modal";
import { EmailDigestModal } from "./email-digest-modal";
import { ThemePresetButton } from "./theme-preset-button";
import { useTheme } from "./theme-provider";

export interface AppShellProps {
  activeView: NavViewId;
  onNavigate: (view: NavViewId) => void;
  sidebarEventCount: number;
  projectOpenTaskCount?: number;
  weatherTempLabel: string | null;
  vocabDueCount: number;
  latestToeicScore: number | null;
  userEmail: string;
  isOwner: boolean;
  onOpenMembers: () => void;
  onSignOut: () => void;
  headerActions?: React.ReactNode;
  onOpenCommandPalette?: () => void;
  children: React.ReactNode;
}

interface NavItemConfig {
  id: NavViewId;
  label: string;
  group: "Tổng quan" | "Cá nhân" | "TOEIC";
  icon: LucideIcon;
  dotVar: string;
  activeSurface: string;
}

const NAV_ITEMS: NavItemConfig[] = [
  {
    id: "work-today",
    label: "Hôm nay",
    group: "Tổng quan",
    icon: LayoutDashboard,
    dotVar: "var(--dot-today)",
    activeSurface: "bento-cream",
  },
  {
    id: "work-notes",
    label: "Ghi chú & Lịch",
    group: "Cá nhân",
    icon: CalendarDays,
    dotVar: "var(--dot-notes)",
    activeSurface: "bento-lavender",
  },
  {
    id: "work-projects",
    label: "Đồ án cá nhân",
    group: "Cá nhân",
    icon: FolderKanban,
    dotVar: "var(--dot-projects)",
    activeSurface: "bento-crimson",
  },
  {
    id: "work-weather",
    label: "Thời tiết",
    group: "Cá nhân",
    icon: CloudSun,
    dotVar: "var(--dot-weather)",
    activeSurface: "bento-sky",
  },
  {
    id: "work-webcam",
    label: "Webcam",
    group: "Cá nhân",
    icon: Camera,
    dotVar: "var(--dot-webcam)",
    activeSurface: "bento-peach",
  },
  {
    id: "work-converter",
    label: "Chuyển đổi file",
    group: "Cá nhân",
    icon: ArrowLeftRight,
    dotVar: "var(--dot-converter)",
    activeSurface: "bento-forest",
  },
  {
    id: "work-game",
    label: "Trò chơi",
    group: "Cá nhân",
    icon: Gamepad2,
    dotVar: "var(--dot-projects)",
    activeSurface: "bento-crimson",
  },
  {
    id: "toeic-eval",
    label: "Đánh giá năng lực",
    group: "TOEIC",
    icon: Gauge,
    dotVar: "var(--dot-eval)",
    activeSurface: "bento-lavender",
  },
  {
    id: "toeic-reading",
    label: "Ngữ pháp & Đọc hiểu",
    group: "TOEIC",
    icon: BookText,
    dotVar: "var(--dot-eval)",
    activeSurface: "bento-lavender",
  },
  {
    id: "toeic-vocab",
    label: "Từ vựng",
    group: "TOEIC",
    icon: BookOpen,
    dotVar: "var(--dot-vocab)",
    activeSurface: "bento-butter",
  },
  {
    id: "toeic-listening",
    label: "Luyện nghe",
    group: "TOEIC",
    icon: Headphones,
    dotVar: "var(--dot-listening)",
    activeSurface: "bento-forest",
  },
];

function getUserInitials(email: string): string {
  const local = email.split("@")[0]?.trim() ?? "";
  const parts = local.split(/[._\-\s]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  }
  const letters = local.replace(/[^a-zA-Z0-9]/g, "");
  return (letters.slice(0, 2) || "NK").toUpperCase();
}

const NAV_GROUPS: Array<"Tổng quan" | "Cá nhân" | "TOEIC"> = [
  "Tổng quan",
  "Cá nhân",
  "TOEIC",
];

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform?: string }>;
}

const MOBILE_PRIMARY_TABS: Array<{
  id: Extract<
    NavViewId,
    "work-today" | "work-notes" | "toeic-eval" | "toeic-vocab"
  >;
  label: string;
  icon: LucideIcon;
}> = [
  { id: "work-today", label: "Hôm nay", icon: LayoutDashboard },
  { id: "work-notes", label: "Ghi chú", icon: CalendarDays },
  { id: "toeic-eval", label: "Đánh giá", icon: Gauge },
  { id: "toeic-vocab", label: "Từ vựng", icon: BookOpen },
];

const MOBILE_SECONDARY_VIEWS: Array<{
  id: Extract<
    NavViewId,
    | "work-projects"
    | "toeic-reading"
    | "toeic-listening"
    | "work-weather"
    | "work-webcam"
    | "work-converter"
    | "work-game"
  >;
  label: string;
  icon: LucideIcon;
}> = [
  { id: "work-projects", label: "Đồ án cá nhân", icon: FolderKanban },
  { id: "toeic-reading", label: "Ngữ pháp & Đọc hiểu", icon: BookText },
  { id: "toeic-listening", label: "Luyện nghe", icon: Headphones },
  { id: "work-weather", label: "Thời tiết", icon: CloudSun },
  { id: "work-webcam", label: "Webcam", icon: Camera },
  { id: "work-converter", label: "Chuyển đổi file", icon: ArrowLeftRight },
  { id: "work-game", label: "Trò chơi", icon: Gamepad2 },
];

export function AppShell({
  activeView,
  onNavigate,
  sidebarEventCount,
  projectOpenTaskCount = 0,
  weatherTempLabel,
  vocabDueCount,
  latestToeicScore,
  userEmail,
  isOwner,
  onOpenMembers,
  onSignOut,
  headerActions,
  onOpenCommandPalette,
  children,
}: AppShellProps) {
  const { theme, toggleTheme } = useTheme();
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [digestModalOpen, setDigestModalOpen] = useState(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installingApp, setInstallingApp] = useState(false);
  const mountedRef = useRef(true);

  const activeConfig =
    NAV_ITEMS.find((item) => item.id === activeView) ?? NAV_ITEMS[0];

  const isSecondaryActive =
    activeView === "work-projects" ||
    activeView === "toeic-reading" ||
    activeView === "toeic-listening" ||
    activeView === "work-weather" ||
    activeView === "work-webcam" ||
    activeView === "work-converter" ||
    activeView === "work-game";
  const isMoreHighlighted = moreSheetOpen || isSecondaryActive;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!moreSheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMoreSheetOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [moreSheetOpen]);

  useEffect(() => {
    const onBeforeInstallPrompt = (e: Event) => {
      const promptEvent = e as BeforeInstallPromptEvent;
      if (typeof promptEvent.prompt === "function") {
        e.preventDefault();
        setDeferredInstallPrompt(promptEvent);
      }
    };

    const onAppInstalled = () => {
      setDeferredInstallPrompt(null);
      setInstallingApp(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const getBadgeText = (id: NavViewId): string | null => {
    if (id === "work-notes" && sidebarEventCount > 0) {
      return String(sidebarEventCount);
    }
    if (id === "work-projects" && projectOpenTaskCount > 0) {
      return String(projectOpenTaskCount);
    }
    if (id === "work-weather" && weatherTempLabel) {
      return weatherTempLabel;
    }
    if (id === "toeic-vocab" && vocabDueCount > 0) {
      return String(vocabDueCount);
    }
    if (id === "toeic-eval" && latestToeicScore !== null) {
      return String(latestToeicScore);
    }
    return null;
  };

  const handleSelectNav = (id: NavViewId) => {
    onNavigate(id);
    setMoreSheetOpen(false);
  };

  const handleInstallApp = async () => {
    const promptEvent = deferredInstallPrompt;
    if (!promptEvent || installingApp) return;
    setInstallingApp(true);
    try {
      await promptEvent.prompt();
      await promptEvent.userChoice;
    } catch {
      // Ignore prompt cancellation or unsupported environments.
    } finally {
      if (mountedRef.current) {
        setDeferredInstallPrompt(null);
        setInstallingApp(false);
      }
    }
  };

  const userInitials = getUserInitials(userEmail);

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col rounded-[22px] border border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-xs">
      <div className="flex shrink-0 items-center justify-between px-4 pt-4 pb-3">
        <button
          type="button"
          onClick={() => handleSelectNav("work-today")}
          className="rounded-lg text-left text-[20px] font-extrabold tracking-[-0.04em] text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
        >
          nook<span className="text-[var(--text-subtle)]">.</span>
        </button>
        <span
          aria-hidden="true"
          className="h-2 w-2 rounded-full bg-[var(--status-ok)]"
        />
      </div>

      <nav
        aria-label="Điều hướng chính"
        className="flex-1 space-y-4 overflow-y-auto px-3 py-1"
      >
        {NAV_GROUPS.map((group) => {
          const items = NAV_ITEMS.filter((item) => item.group === group);
          return (
            <div key={group}>
              <div className="mb-1.5 px-2.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text-subtle)]">
                {group}
              </div>
              <div className="space-y-1">
                {items.map((item) => {
                  const Icon = item.icon;
                  const isActive = item.id === activeView;
                  const badge = getBadgeText(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectNav(item.id)}
                      aria-current={isActive ? "page" : undefined}
                      className={`flex w-full items-center justify-between rounded-[14px] px-2.5 py-2 text-[13px] transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] ${
                        isActive
                          ? `${item.activeSurface} font-semibold`
                          : "border border-transparent font-medium text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                            isActive
                              ? "bg-black/12 text-current"
                              : "bg-[var(--surface-muted)]"
                          }`}
                          style={isActive ? undefined : { color: item.dotVar }}
                        >
                          <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </span>
                        <span className="truncate">{item.label}</span>
                      </span>
                      {badge && (
                        <span
                          className={`tabular-nums ml-2 shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-medium ${
                            isActive
                              ? "bg-black/12 text-current"
                              : "bg-[var(--surface-muted)] text-[var(--text-subtle)]"
                          }`}
                        >
                          {badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="shrink-0 space-y-2.5 border-t border-[var(--border)] p-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent)] text-xs font-bold text-[var(--accent-fg)]"
          >
            {userInitials}
          </span>
          <div className="min-w-0 flex-1">
            <div
              title={userEmail}
              className="truncate text-xs font-semibold text-[var(--text)]"
            >
              {userEmail}
            </div>
            <div className="text-[10.5px] text-[var(--text-subtle)]">
              {isOwner ? "Chủ không gian" : "Thành viên"}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setDigestModalOpen(true)}
            aria-label="Nhắc lịch qua Email"
            title="Nhắc lịch định kỳ qua Email"
            className="ui-btn-outline h-8 flex-1 rounded-xl px-0 text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            <Bell className="h-3.5 w-3.5" strokeWidth={1.7} />
          </button>
          <button
            type="button"
            onClick={() => setInstallModalOpen(true)}
            aria-label="Cài ứng dụng nook."
            title="Cài ứng dụng (PWA / Android APK)"
            className="ui-btn-outline h-8 flex-1 rounded-xl px-0 text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            <Smartphone className="h-3.5 w-3.5" strokeWidth={1.7} />
          </button>
          {isOwner && (
            <button
              type="button"
              onClick={() => {
                setMoreSheetOpen(false);
                onOpenMembers();
              }}
              aria-label="Thành viên"
              title="Thành viên"
              className="ui-btn-outline h-8 flex-1 rounded-xl px-0 text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              <Users className="h-3.5 w-3.5" strokeWidth={1.7} />
            </button>
          )}
          <button
            type="button"
            onClick={onSignOut}
            aria-label="Đăng xuất"
            title="Đăng xuất"
            className="ui-btn-outline h-8 flex-1 rounded-xl px-0 text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            <LogOut className="h-3.5 w-3.5" strokeWidth={1.7} />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="relative min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <ParticleCanvas intensity="subtle" />

      <div className="relative z-10 flex min-h-screen">
        {/* Desktop Floating Bento Dock Sidebar */}
        <aside className="hidden w-[268px] shrink-0 lg:block">
          <div className="sticky top-0 h-screen p-3">
            {renderSidebarContent()}
          </div>
        </aside>

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 shrink-0 border-b border-[var(--border)] bg-[var(--bg)]/90 pt-safe backdrop-blur-xs">
            <div className="flex min-h-13 items-center justify-between gap-2 px-3.5 lg:min-h-12 lg:px-6">
              <div className="flex min-w-0 items-center gap-2 text-sm">
                <button
                  type="button"
                  onClick={() => handleSelectNav("work-today")}
                  className="shrink-0 rounded-md text-left text-[17px] font-bold tracking-[-0.04em] text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] sm:hidden"
                >
                  nook<span className="text-[var(--text-subtle)]">.</span>
                </button>
                <span
                  aria-hidden="true"
                  className="h-3.5 w-px shrink-0 bg-[var(--border-strong)] sm:hidden"
                />
                <span className="hidden truncate text-[13px] text-[var(--text-subtle)] sm:inline">
                  {activeConfig.group}
                </span>
                <ChevronRight
                  className="hidden h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)] sm:block"
                  strokeWidth={1.65}
                />
                <span className="truncate text-[13.5px] font-medium text-[var(--text)]">
                  {activeConfig.label}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {onOpenCommandPalette && (
                  <button
                    type="button"
                    onClick={onOpenCommandPalette}
                    aria-label="Tìm kiếm nhanh"
                    title="Tìm kiếm nhanh (Ctrl + K)"
                    className="ui-btn-outline h-9 w-9 p-0 text-xs text-[var(--text-muted)] sm:h-8 sm:w-auto sm:gap-2 sm:px-2.5"
                  >
                    <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                    <span className="hidden sm:inline">Tìm nhanh</span>
                    <kbd className="hidden rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-subtle)] sm:inline-block">
                      Ctrl K
                    </kbd>
                  </button>
                )}
                {headerActions}
                <ThemePresetButton />
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label={
                    theme === "dark"
                      ? "Chuyển sang giao diện sáng"
                      : "Chuyển sang giao diện tối"
                  }
                  title={
                    theme === "dark" ? "Giao diện sáng" : "Giao diện tối"
                  }
                  className="ui-btn-outline h-9 w-9 p-0 sm:h-8 sm:w-8"
                >
                  {theme === "dark" ? (
                    <Sun className="h-4 w-4" strokeWidth={1.7} />
                  ) : (
                    <Moon className="h-4 w-4" strokeWidth={1.7} />
                  )}
                </button>
              </div>
            </div>
          </header>

          <main className="mx-auto w-full max-w-6xl flex-1 px-3.5 pt-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-8 lg:py-6">
            {children}
          </main>
        </div>

        {/* Mobile Fixed Bottom Navigation */}
        <nav
          aria-label="Điều hướng nhanh trên điện thoại"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[var(--surface)]/95 pb-safe backdrop-blur-xs lg:hidden"
        >
          <div className="mx-auto grid max-w-lg grid-cols-5">
            {MOBILE_PRIMARY_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = tab.id === activeView;
              const badge = getBadgeText(tab.id);
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectNav(tab.id)}
                  aria-current={isActive ? "page" : undefined}
                  className={`relative flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors ${
                    isActive
                      ? "text-[var(--text)]"
                      : "text-[var(--text-subtle)] hover:text-[var(--text)]"
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-3 top-0 h-[2px] rounded-full bg-[var(--text)]"
                    />
                  )}
                  <span className="relative inline-flex items-center justify-center">
                    <Icon className="h-[18px] w-[18px]" strokeWidth={1.7} />
                    {badge && (
                      <span className="tabular-nums absolute -right-3.5 -top-1.5 min-w-[16px] rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-1 text-center text-[10px] font-semibold leading-[15px] text-[var(--text)]">
                        {badge}
                      </span>
                    )}
                  </span>
                  <span className="max-w-full truncate">{tab.label}</span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setMoreSheetOpen((prev) => !prev)}
              aria-expanded={moreSheetOpen}
              aria-haspopup="dialog"
              aria-current={isSecondaryActive ? "page" : undefined}
              className={`relative flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors ${
                isMoreHighlighted
                  ? "text-[var(--text)]"
                  : "text-[var(--text-subtle)] hover:text-[var(--text)]"
              }`}
            >
              {isMoreHighlighted && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-3 top-0 h-[2px] rounded-full bg-[var(--text)]"
                />
              )}
              <span className="relative inline-flex items-center justify-center">
                <LayoutGrid className="h-[18px] w-[18px]" strokeWidth={1.7} />
              </span>
              <span className="max-w-full truncate">Thêm</span>
            </button>
          </div>
        </nav>

        {/* Mobile "Thêm" Bottom Sheet */}
        {moreSheetOpen && (
          <div className="fixed inset-0 z-50 flex items-end lg:hidden">
            <div
              className="fixed inset-0 bg-black/45"
              onClick={() => setMoreSheetOpen(false)}
              aria-hidden="true"
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Tiện ích và tài khoản"
              className="relative z-10 max-h-[82dvh] w-full overflow-y-auto rounded-t-2xl border-t border-[var(--border)] bg-[var(--surface)] px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-xl"
            >
              <div
                aria-hidden="true"
                className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--border-strong)]"
              />

              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold tracking-tight text-[var(--text)]">
                  Tiện ích &amp; tài khoản
                </h2>
                <button
                  type="button"
                  onClick={() => setMoreSheetOpen(false)}
                  aria-label="Đóng bảng tiện ích"
                  className="ui-btn-ghost h-9 w-9 p-0"
                >
                  <X className="h-4 w-4" strokeWidth={1.7} />
                </button>
              </div>

              <div className="space-y-4">
                <div>
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-subtle)]">
                    Tiện ích khác
                  </div>
                  <div className="space-y-1.5">
                    {MOBILE_SECONDARY_VIEWS.map((item) => {
                      const Icon = item.icon;
                      const isActive = item.id === activeView;
                      const badge = getBadgeText(item.id);
                      const navMeta = NAV_ITEMS.find((n) => n.id === item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectNav(item.id)}
                          aria-current={isActive ? "page" : undefined}
                          className={`flex min-h-12 w-full items-center justify-between rounded-[14px] border px-3 py-2.5 text-sm font-medium transition-colors ${
                            isActive && navMeta
                              ? `${navMeta.activeSurface} font-semibold`
                              : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
                          }`}
                        >
                          <span className="flex items-center gap-3 truncate">
                            <span
                              aria-hidden="true"
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                                isActive
                                  ? "bg-black/12 text-current"
                                  : "bg-[var(--surface-muted)]"
                              }`}
                              style={
                                isActive || !navMeta
                                  ? undefined
                                  : { color: navMeta.dotVar }
                              }
                            >
                              <Icon className="h-4 w-4" strokeWidth={1.75} />
                            </span>
                            <span className="truncate">{item.label}</span>
                          </span>
                          {badge && (
                            <span
                              className={`tabular-nums ml-2 shrink-0 rounded-md px-2 py-0.5 font-mono text-xs font-medium ${
                                isActive
                                  ? "bg-black/12 text-current"
                                  : "border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]"
                              }`}
                            >
                              {badge}
                            </span>
                          )}
                        </button>
                      );
                    })}

                    {deferredInstallPrompt !== null && (
                      <button
                        type="button"
                        onClick={() => {
                          void handleInstallApp();
                        }}
                        disabled={installingApp}
                        className="ui-btn-outline min-h-12 w-full justify-between px-3 text-sm"
                      >
                        <span className="flex items-center gap-3">
                          <Download
                            className="h-4 w-4 shrink-0"
                            strokeWidth={1.7}
                          />
                          <span>Cài lên màn hình chính</span>
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-2 border-t border-[var(--border)] pt-3.5">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-subtle)]">
                    Tài khoản
                  </div>
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 px-3 py-2.5">
                    <div className="truncate text-xs font-medium text-[var(--text)]">
                      {userEmail}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--text-subtle)]">
                      {isOwner ? "Chủ không gian" : "Thành viên"}
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMoreSheetOpen(false);
                        setDigestModalOpen(true);
                      }}
                      className="ui-btn-outline min-h-11 w-full justify-start px-3 text-xs"
                    >
                      <Bell className="h-4 w-4" strokeWidth={1.7} />
                      <span>Nhắc lịch qua Email</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMoreSheetOpen(false);
                        setInstallModalOpen(true);
                      }}
                      className="ui-btn-outline min-h-11 w-full justify-start px-3 text-xs"
                    >
                      <Smartphone className="h-4 w-4" strokeWidth={1.7} />
                      <span>Tải app Android / iOS</span>
                    </button>
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => {
                          setMoreSheetOpen(false);
                          onOpenMembers();
                        }}
                        className="ui-btn-outline min-h-11 w-full justify-start px-3 text-xs"
                      >
                        <Users className="h-4 w-4" strokeWidth={1.7} />
                        <span>Thành viên</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setMoreSheetOpen(false);
                        onSignOut();
                      }}
                      className="ui-btn-ghost min-h-11 w-full justify-start px-3 text-xs"
                    >
                      <LogOut className="h-4 w-4" strokeWidth={1.7} />
                      <span>Đăng xuất</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      <InstallAppModal
        open={installModalOpen}
        onClose={() => setInstallModalOpen(false)}
        canPromptNativeInstall={deferredInstallPrompt !== null}
        installingApp={installingApp}
        onTriggerNativeInstall={() => {
          void handleInstallApp();
        }}
      />

      <EmailDigestModal
        open={digestModalOpen}
        onClose={() => setDigestModalOpen(false)}
        userEmail={userEmail}
      />
    </div>
  );
}
