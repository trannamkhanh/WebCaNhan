"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowLeftRight,
  BookOpen,
  CalendarDays,
  Camera,
  ChevronRight,
  CloudSun,
  Gauge,
  Headphones,
  LogOut,
  Menu,
  Moon,
  Search,
  Sun,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import type { NavViewId } from "@/types/domain";
import { ParticleCanvas } from "../ui/particle-canvas";
import { useTheme } from "./theme-provider";

export interface AppShellProps {
  activeView: NavViewId;
  onNavigate: (view: NavViewId) => void;
  sidebarEventCount: number;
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
  group: "Cá nhân" | "TOEIC";
  icon: LucideIcon;
}

const NAV_ITEMS: NavItemConfig[] = [
  { id: "work-notes", label: "Ghi chú & Lịch", group: "Cá nhân", icon: CalendarDays },
  { id: "work-weather", label: "Thời tiết", group: "Cá nhân", icon: CloudSun },
  { id: "work-webcam", label: "Webcam", group: "Cá nhân", icon: Camera },
  { id: "work-converter", label: "Chuyển đổi file", group: "Cá nhân", icon: ArrowLeftRight },
  { id: "toeic-eval", label: "Đánh giá năng lực", group: "TOEIC", icon: Gauge },
  { id: "toeic-vocab", label: "Từ vựng", group: "TOEIC", icon: BookOpen },
  { id: "toeic-listening", label: "Luyện nghe", group: "TOEIC", icon: Headphones },
];

const NAV_GROUPS: Array<"Cá nhân" | "TOEIC"> = ["Cá nhân", "TOEIC"];

export function AppShell({
  activeView,
  onNavigate,
  sidebarEventCount,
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
  const [mobileOpen, setMobileOpen] = useState(false);

  const activeConfig =
    NAV_ITEMS.find((item) => item.id === activeView) ?? NAV_ITEMS[0];

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const getBadgeText = (id: NavViewId): string | null => {
    if (id === "work-notes" && sidebarEventCount > 0) {
      return String(sidebarEventCount);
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
    setMobileOpen(false);
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border)] px-4">
        <button
          type="button"
          onClick={() => handleSelectNav("work-notes")}
          className="rounded-md text-left text-[19px] font-bold tracking-[-0.04em] text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
        >
          nook<span className="text-[var(--text-subtle)]">.</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Đóng thanh điều hướng"
          className="ui-btn-ghost h-8 w-8 p-0 lg:hidden"
        >
          <X className="h-4 w-4" strokeWidth={1.7} />
        </button>
      </div>

      <nav
        aria-label="Điều hướng chính"
        className="flex-1 space-y-5 overflow-y-auto px-3 py-4"
      >
        {NAV_GROUPS.map((group) => {
          const items = NAV_ITEMS.filter((item) => item.group === group);
          return (
            <div key={group}>
              <div className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-subtle)]">
                {group}
              </div>
              <div className="space-y-0.5">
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
                      className={`ui-row-hover flex w-full items-center justify-between px-2.5 py-2 text-[13.5px] font-medium ${
                        isActive
                          ? "bg-[var(--surface-muted)] text-[var(--text)] border border-[var(--border)]"
                          : "border border-transparent text-[var(--text-muted)] hover:text-[var(--text)]"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon
                          className="h-4 w-4 shrink-0"
                          strokeWidth={1.7}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {badge && (
                        <span className="tabular-nums ml-2 shrink-0 rounded-md border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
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

      <div className="shrink-0 space-y-2 border-t border-[var(--border)] p-3">
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2">
          <div className="truncate text-xs font-medium text-[var(--text)]">
            {userEmail}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--text-subtle)]">
            {isOwner ? "Chủ không gian" : "Thành viên"}
          </div>
        </div>

        <div className="flex flex-col gap-1">
          {isOwner && (
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onOpenMembers();
              }}
              className="ui-btn-outline h-8 w-full justify-start px-2.5 text-xs"
            >
              <Users className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Thành viên</span>
            </button>
          )}
          <button
            type="button"
            onClick={onSignOut}
            className="ui-btn-ghost h-8 w-full justify-start px-2.5 text-xs"
          >
            <LogOut className="h-3.5 w-3.5" strokeWidth={1.7} />
            <span>Đăng xuất</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="relative min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <ParticleCanvas intensity="subtle" />

      <div className="relative z-10 flex min-h-screen">
        {/* Desktop Sidebar */}
        <aside className="hidden w-60 shrink-0 border-r border-[var(--border)] bg-[var(--surface-muted)]/85 backdrop-blur-xs lg:block">
          <div className="sticky top-0 h-screen">{renderSidebarContent()}</div>
        </aside>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-black/40"
              onClick={() => setMobileOpen(false)}
              aria-hidden="true"
            />
            <aside
              role="dialog"
              aria-modal="true"
              aria-label="Thanh điều hướng"
              className="relative z-10 h-full w-64 border-r border-[var(--border)] bg-[var(--surface-muted)]"
            >
              {renderSidebarContent()}
            </aside>
          </div>
        )}

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center justify-between border-b border-[var(--border)] bg-[var(--surface)]/90 px-4 backdrop-blur-xs lg:px-6">
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Mở thanh điều hướng"
                className="ui-btn-ghost -ml-1.5 h-8 w-8 p-0 lg:hidden"
              >
                <Menu className="h-4 w-4" strokeWidth={1.7} />
              </button>
              <span className="truncate text-[13px] text-[var(--text-subtle)]">
                {activeConfig.group}
              </span>
              <ChevronRight
                className="h-3.5 w-3.5 shrink-0 text-[var(--text-subtle)]"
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
                  className="ui-btn-outline h-8 gap-2 px-2.5 text-xs text-[var(--text-muted)]"
                >
                  <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                  <span className="hidden sm:inline">Tìm nhanh</span>
                  <kbd className="hidden rounded border border-[var(--border)] bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-subtle)] sm:inline-block">
                    Ctrl K
                  </kbd>
                </button>
              )}
              {headerActions}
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
                className="ui-btn-outline h-8 w-8 p-0"
              >
                {theme === "dark" ? (
                  <Sun className="h-4 w-4" strokeWidth={1.7} />
                ) : (
                  <Moon className="h-4 w-4" strokeWidth={1.7} />
                )}
              </button>
            </div>
          </header>

          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 lg:px-8">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
