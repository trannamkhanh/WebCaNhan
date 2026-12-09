"use client";

import React, { useCallback, useEffect, useState } from "react";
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
import { EvalView } from "@/components/toeic/eval-view";
import type { NavViewId, VocabTier } from "@/types/domain";

function renderView(
  activeView: NavViewId,
  onTodayEventCountChange: (count: number) => void,
  onWeatherTempLabelChange: (label: string | null) => void,
  preferredVocabTier: VocabTier | null,
  onVocabDueCountChange: (count: number) => void,
  onLatestToeicScoreChange: (score: number | null) => void,
  onJumpToVocab: (tier: VocabTier) => void,
  onJumpToListening: () => void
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

  if (activeView === "toeic-eval") {
    return (
      <EvalView
        onLatestScoreChange={onLatestToeicScoreChange}
        onJumpToVocab={onJumpToVocab}
        onJumpToListening={onJumpToListening}
      />
    );
  }

  if (activeView === "toeic-vocab") {
    return (
      <VocabView
        initialTier={preferredVocabTier}
        onDueCountChange={onVocabDueCountChange}
      />
    );
  }

  return <ListeningView />;
}

export default function HomePage() {
  const { status, user, isOwner, isDemoMode, signOutUser } = useAuth();
  const [activeView, setActiveView] = useState<NavViewId>("work-notes");
  const [memberDialogOpen, setMemberDialogOpen] = useState(false);
  const [todayEventCount, setTodayEventCount] = useState(0);
  const [weatherTempLabel, setWeatherTempLabel] = useState<string | null>(null);
  const [vocabDueCount, setVocabDueCount] = useState(0);
  const [latestToeicScore, setLatestToeicScore] = useState<number | null>(null);
  const [preferredVocabTier, setPreferredVocabTier] =
    useState<VocabTier | null>(null);

  const currentUid = user?.uid ?? null;
  useEffect(() => {
    setMemberDialogOpen(false);
    setTodayEventCount(0);
    setWeatherTempLabel(null);
    setVocabDueCount(0);
    setLatestToeicScore(null);
    setPreferredVocabTier(null);
  }, [currentUid]);

  const handleCloseMembers = useCallback(() => {
    setMemberDialogOpen(false);
  }, []);

  const handleNavigate = useCallback((view: NavViewId) => {
    setPreferredVocabTier(null);
    setActiveView(view);
  }, []);

  const handleJumpToVocab = useCallback((tier: VocabTier) => {
    setPreferredVocabTier(tier);
    setActiveView("toeic-vocab");
  }, []);

  const handleJumpToListening = useCallback(() => {
    setPreferredVocabTier(null);
    setActiveView("toeic-listening");
  }, []);

  const handleSignOut = useCallback(() => {
    setMemberDialogOpen(false);
    setTodayEventCount(0);
    setWeatherTempLabel(null);
    setVocabDueCount(0);
    setLatestToeicScore(null);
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
        latestToeicScore={latestToeicScore}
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
            setVocabDueCount,
            setLatestToeicScore,
            handleJumpToVocab,
            handleJumpToListening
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
