"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { EmailVerificationBanner } from "@/components/auth/email-verification-banner";
import { LoginScreen } from "@/components/auth/login-screen";
import { MemberDialog } from "@/components/auth/member-dialog";
import { AppShell } from "@/components/layout/app-shell";
import { CommandPalette } from "@/components/layout/command-palette";
import { PomodoroWidget } from "@/components/layout/pomodoro-widget";
import { useTheme } from "@/components/layout/theme-provider";
import { NotesCalendarView } from "@/components/work/notes-calendar-view";
import {
  ProjectsView,
  type ProjectSubTab,
} from "@/components/work/projects-view";
import { TodayDashboardView } from "@/components/work/today-dashboard-view";
import { WeatherView } from "@/components/work/weather-view";
import { WebcamView } from "@/components/work/webcam-view";
import { ConverterView } from "@/components/work/converter-view";
import { DawnGameView } from "@/components/work/dawn-game-view";
import { VocabView } from "@/components/toeic/vocab-view";
import { ListeningView } from "@/components/toeic/listening-view";
import { EvalView, createDemoMistakesSeed } from "@/components/toeic/eval-view";
import {
  ReadingGrammarView,
  type ReadingGrammarSubTab,
} from "@/components/toeic/reading-grammar-view";
import { mergeMistakeLists } from "@/lib/toeic/mistakes";
import type { NavViewId, ToeicMistakeDoc, VocabTier } from "@/types/domain";

interface NotesDeepLinkState {
  noteId: string | null;
  dateMs: number | null;
  pendingAction: "new-note" | "new-event" | null;
  token: number;
}

interface VocabDeepLinkState {
  tab: VocabTier | "custom" | null;
  query: string | null;
  token: number;
}

interface ProjectsDeepLinkState {
  subTab: ProjectSubTab | null;
  projectId: string | null;
  taskId: string | null;
  resourceId: string | null;
  pendingAction: "new-task" | "new-resource" | null;
  token: number;
}

const INITIAL_NOTES_DEEP_LINK: NotesDeepLinkState = {
  noteId: null,
  dateMs: null,
  pendingAction: null,
  token: 0,
};

const INITIAL_VOCAB_DEEP_LINK: VocabDeepLinkState = {
  tab: null,
  query: null,
  token: 0,
};

const INITIAL_PROJECTS_DEEP_LINK: ProjectsDeepLinkState = {
  subTab: null,
  projectId: null,
  taskId: null,
  resourceId: null,
  pendingAction: null,
  token: 0,
};

function renderView(
  activeView: NavViewId,
  onNavigate: (view: NavViewId) => void,
  onSelectNote: (noteId: string) => void,
  onOpenProjectSubTab: (
    subTab: ProjectSubTab,
    projectId?: string | null
  ) => void,
  onOpenWebcamInterview: () => void,
  onTogglePomodoro: () => void,
  onTodayEventCountChange: (count: number) => void,
  notesDeepLink: NotesDeepLinkState,
  onProjectOpenTaskCountChange: (count: number) => void,
  projectsDeepLink: ProjectsDeepLinkState,
  onWeatherTempLabelChange: (label: string | null) => void,
  preferredVocabTier: VocabTier | null,
  vocabDeepLink: VocabDeepLinkState,
  onVocabDueCountChange: (count: number) => void,
  onLatestToeicScoreChange: (score: number | null) => void,
  onJumpToVocab: (tier: VocabTier) => void,
  onJumpToListening: () => void,
  onJumpToReading: (subTab?: ReadingGrammarSubTab) => void,
  readingSubTab: ReadingGrammarSubTab,
  readingNavToken: number,
  demoMistakes: readonly ToeicMistakeDoc[],
  onDemoMistakesChange: (next: ToeicMistakeDoc[]) => void,
  onRecordDemoMistakes: (incoming: ToeicMistakeDoc[]) => void
): React.ReactNode {
  if (activeView === "work-today") {
    return (
      <TodayDashboardView
        onNavigate={onNavigate}
        onSelectNote={onSelectNote}
        onOpenProjectSubTab={onOpenProjectSubTab}
        onOpenWebcamInterview={onOpenWebcamInterview}
        onTogglePomodoro={onTogglePomodoro}
        onTodayEventCountChange={onTodayEventCountChange}
        onOpenTaskCountChange={onProjectOpenTaskCountChange}
        onVocabDueCountChange={onVocabDueCountChange}
        onLatestToeicScoreChange={onLatestToeicScoreChange}
        onWeatherTempLabelChange={onWeatherTempLabelChange}
      />
    );
  }

  if (activeView === "work-notes") {
    return (
      <NotesCalendarView
        onTodayEventCountChange={onTodayEventCountChange}
        initialSelectedNoteId={notesDeepLink.noteId}
        initialSelectedDateMs={notesDeepLink.dateMs}
        pendingAction={notesDeepLink.pendingAction}
        navigationToken={notesDeepLink.token}
      />
    );
  }

  if (activeView === "work-projects") {
    return (
      <ProjectsView
        onOpenTaskCountChange={onProjectOpenTaskCountChange}
        initialSubTab={projectsDeepLink.subTab}
        initialProjectId={projectsDeepLink.projectId}
        initialTaskId={projectsDeepLink.taskId}
        initialResourceId={projectsDeepLink.resourceId}
        pendingAction={projectsDeepLink.pendingAction}
        navigationToken={projectsDeepLink.token}
      />
    );
  }

  if (activeView === "work-weather") {
    return <WeatherView onTempLabelChange={onWeatherTempLabelChange} />;
  }

  if (activeView === "work-webcam") {
    return <WebcamView />;
  }

  if (activeView === "work-converter") {
    return <ConverterView />;
  }

  if (activeView === "work-game") {
    return <DawnGameView />;
  }

  if (activeView === "toeic-eval") {
    return (
      <EvalView
        onLatestScoreChange={onLatestToeicScoreChange}
        onJumpToVocab={onJumpToVocab}
        onJumpToListening={onJumpToListening}
        onJumpToReading={onJumpToReading}
        demoMistakes={demoMistakes}
        onDemoMistakesChange={onDemoMistakesChange}
      />
    );
  }

  if (activeView === "toeic-reading") {
    return (
      <ReadingGrammarView
        initialSubTab={readingSubTab}
        navigationToken={readingNavToken}
        onRecordMistakes={onRecordDemoMistakes}
        onJumpToVocab={onJumpToVocab}
      />
    );
  }

  if (activeView === "toeic-vocab") {
    return (
      <VocabView
        initialTier={preferredVocabTier}
        initialTab={vocabDeepLink.tab}
        initialSearchQuery={vocabDeepLink.query}
        searchToken={vocabDeepLink.token}
        onDueCountChange={onVocabDueCountChange}
      />
    );
  }

  return <ListeningView onRecordDemoMistakes={onRecordDemoMistakes} />;
}

export default function HomePage() {
  const {
    status,
    user,
    isOwner,
    emailVerified,
    resendVerificationEmail,
    refreshEmailVerification,
    isDemoMode,
    signOutUser,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [activeView, setActiveView] = useState<NavViewId>("work-today");

  // Support Android PWA shortcut deep-links (e.g. /?view=toeic-reading)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const rawView = new URLSearchParams(window.location.search).get("view");
    const validViews = new Set<NavViewId>([
      "work-today",
      "work-notes",
      "work-projects",
      "work-weather",
      "work-webcam",
      "work-converter",
      "work-game",
      "toeic-eval",
      "toeic-reading",
      "toeic-vocab",
      "toeic-listening",
    ]);
    if (rawView && validViews.has(rawView as NavViewId)) {
      setActiveView(rawView as NavViewId);
    }
  }, []);
  const [memberDialogOpen, setMemberDialogOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [pomodoroToggleSignal, setPomodoroToggleSignal] = useState(0);

  const [todayEventCount, setTodayEventCount] = useState(0);
  const [projectOpenTaskCount, setProjectOpenTaskCount] = useState(0);
  const [weatherTempLabel, setWeatherTempLabel] = useState<string | null>(null);
  const [vocabDueCount, setVocabDueCount] = useState(0);
  const [latestToeicScore, setLatestToeicScore] = useState<number | null>(null);
  const [preferredVocabTier, setPreferredVocabTier] =
    useState<VocabTier | null>(null);
  const [readingSubTab, setReadingSubTab] =
    useState<ReadingGrammarSubTab>("grammar");
  const [readingNavToken, setReadingNavToken] = useState(0);
  const [demoMistakes, setDemoMistakes] = useState<ToeicMistakeDoc[]>(() =>
    createDemoMistakesSeed()
  );

  const [notesDeepLink, setNotesDeepLink] = useState<NotesDeepLinkState>(
    INITIAL_NOTES_DEEP_LINK
  );
  const [vocabDeepLink, setVocabDeepLink] = useState<VocabDeepLinkState>(
    INITIAL_VOCAB_DEEP_LINK
  );
  const [projectsDeepLink, setProjectsDeepLink] =
    useState<ProjectsDeepLinkState>(INITIAL_PROJECTS_DEEP_LINK);

  const notesSeqRef = useRef(0);
  const vocabSeqRef = useRef(0);
  const projectsSeqRef = useRef(0);

  const currentUid = user?.uid ?? null;
  useEffect(() => {
    setMemberDialogOpen(false);
    setCommandPaletteOpen(false);
    setPomodoroToggleSignal(0);
    setTodayEventCount(0);
    setProjectOpenTaskCount(0);
    setWeatherTempLabel(null);
    setVocabDueCount(0);
    setLatestToeicScore(null);
    setPreferredVocabTier(null);
    setReadingSubTab("grammar");
    setReadingNavToken(0);
    setNotesDeepLink(INITIAL_NOTES_DEEP_LINK);
    setVocabDeepLink(INITIAL_VOCAB_DEEP_LINK);
    setProjectsDeepLink(INITIAL_PROJECTS_DEEP_LINK);
    setDemoMistakes(createDemoMistakesSeed());
  }, [currentUid]);

  const handleRecordDemoMistakes = useCallback(
    (incoming: ToeicMistakeDoc[]) => {
      if (incoming.length === 0) return;
      setDemoMistakes((prev) => mergeMistakeLists(prev, incoming));
    },
    []
  );

  const handleCloseMembers = useCallback(() => {
    setMemberDialogOpen(false);
  }, []);

  const handleOpenCommandPalette = useCallback(() => {
    setCommandPaletteOpen(true);
  }, []);

  const handleCloseCommandPalette = useCallback(() => {
    setCommandPaletteOpen(false);
  }, []);

  const handleNavigate = useCallback((view: NavViewId) => {
    setPreferredVocabTier(null);
    setNotesDeepLink(INITIAL_NOTES_DEEP_LINK);
    setVocabDeepLink(INITIAL_VOCAB_DEEP_LINK);
    setProjectsDeepLink(INITIAL_PROJECTS_DEEP_LINK);
    setActiveView(view);
  }, []);

  const handleJumpToVocab = useCallback((tier: VocabTier) => {
    setPreferredVocabTier(tier);
    setNotesDeepLink(INITIAL_NOTES_DEEP_LINK);
    setVocabDeepLink(INITIAL_VOCAB_DEEP_LINK);
    setProjectsDeepLink(INITIAL_PROJECTS_DEEP_LINK);
    setActiveView("toeic-vocab");
  }, []);

  const handleJumpToListening = useCallback(() => {
    setPreferredVocabTier(null);
    setNotesDeepLink(INITIAL_NOTES_DEEP_LINK);
    setVocabDeepLink(INITIAL_VOCAB_DEEP_LINK);
    setProjectsDeepLink(INITIAL_PROJECTS_DEEP_LINK);
    setActiveView("toeic-listening");
  }, []);

  const handleJumpToReading = useCallback(
    (subTab: ReadingGrammarSubTab = "grammar") => {
      setPreferredVocabTier(null);
      setNotesDeepLink(INITIAL_NOTES_DEEP_LINK);
      setVocabDeepLink(INITIAL_VOCAB_DEEP_LINK);
      setProjectsDeepLink(INITIAL_PROJECTS_DEEP_LINK);
      setReadingSubTab(subTab);
      setReadingNavToken((prev) => prev + 1);
      setActiveView("toeic-reading");
    },
    []
  );

  const handleSelectNoteFromPalette = useCallback((noteId: string) => {
    setPreferredVocabTier(null);
    setVocabDeepLink(INITIAL_VOCAB_DEEP_LINK);
    setProjectsDeepLink(INITIAL_PROJECTS_DEEP_LINK);
    setNotesDeepLink({
      noteId,
      dateMs: null,
      pendingAction: null,
      token: ++notesSeqRef.current,
    });
    setActiveView("work-notes");
  }, []);

  const handleSelectEventFromPalette = useCallback((eventStartAtMs: number) => {
    setPreferredVocabTier(null);
    setVocabDeepLink(INITIAL_VOCAB_DEEP_LINK);
    setProjectsDeepLink(INITIAL_PROJECTS_DEEP_LINK);
    setNotesDeepLink({
      noteId: null,
      dateMs: eventStartAtMs,
      pendingAction: null,
      token: ++notesSeqRef.current,
    });
    setActiveView("work-notes");
  }, []);

  const handleCreateNoteFromPalette = useCallback(() => {
    setPreferredVocabTier(null);
    setVocabDeepLink(INITIAL_VOCAB_DEEP_LINK);
    setProjectsDeepLink(INITIAL_PROJECTS_DEEP_LINK);
    setNotesDeepLink({
      noteId: null,
      dateMs: null,
      pendingAction: "new-note",
      token: ++notesSeqRef.current,
    });
    setActiveView("work-notes");
  }, []);

  const handleCreateEventFromPalette = useCallback(() => {
    setPreferredVocabTier(null);
    setVocabDeepLink(INITIAL_VOCAB_DEEP_LINK);
    setProjectsDeepLink(INITIAL_PROJECTS_DEEP_LINK);
    setNotesDeepLink({
      noteId: null,
      dateMs: null,
      pendingAction: "new-event",
      token: ++notesSeqRef.current,
    });
    setActiveView("work-notes");
  }, []);

  const handleSelectVocabFromPalette = useCallback(
    (tier: VocabTier | "custom", wordQuery: string) => {
      setNotesDeepLink(INITIAL_NOTES_DEEP_LINK);
      setProjectsDeepLink(INITIAL_PROJECTS_DEEP_LINK);
      setPreferredVocabTier(tier === "custom" ? null : tier);
      setVocabDeepLink({
        tab: tier,
        query: wordQuery,
        token: ++vocabSeqRef.current,
      });
      setActiveView("toeic-vocab");
    },
    []
  );

  const handleSelectProjectTaskFromPalette = useCallback(
    (projectId: string, taskId: string) => {
      setPreferredVocabTier(null);
      setNotesDeepLink(INITIAL_NOTES_DEEP_LINK);
      setVocabDeepLink(INITIAL_VOCAB_DEEP_LINK);
      setProjectsDeepLink({
        subTab: "kanban",
        projectId,
        taskId,
        resourceId: null,
        pendingAction: null,
        token: ++projectsSeqRef.current,
      });
      setActiveView("work-projects");
    },
    []
  );

  const handleSelectProjectResourceFromPalette = useCallback(
    (projectId: string, resourceId: string) => {
      setPreferredVocabTier(null);
      setNotesDeepLink(INITIAL_NOTES_DEEP_LINK);
      setVocabDeepLink(INITIAL_VOCAB_DEEP_LINK);
      setProjectsDeepLink({
        subTab: "resources",
        projectId,
        taskId: null,
        resourceId,
        pendingAction: null,
        token: ++projectsSeqRef.current,
      });
      setActiveView("work-projects");
    },
    []
  );

  const handleCreateProjectTaskFromPalette = useCallback(() => {
    setPreferredVocabTier(null);
    setNotesDeepLink(INITIAL_NOTES_DEEP_LINK);
    setVocabDeepLink(INITIAL_VOCAB_DEEP_LINK);
    setProjectsDeepLink({
      subTab: "kanban",
      projectId: null,
      taskId: null,
      resourceId: null,
      pendingAction: "new-task",
      token: ++projectsSeqRef.current,
    });
    setActiveView("work-projects");
  }, []);

  const handleCreateProjectResourceFromPalette = useCallback(() => {
    setPreferredVocabTier(null);
    setNotesDeepLink(INITIAL_NOTES_DEEP_LINK);
    setVocabDeepLink(INITIAL_VOCAB_DEEP_LINK);
    setProjectsDeepLink({
      subTab: "resources",
      projectId: null,
      taskId: null,
      resourceId: null,
      pendingAction: "new-resource",
      token: ++projectsSeqRef.current,
    });
    setActiveView("work-projects");
  }, []);

  const handleOpenProjectSubTab = useCallback(
    (subTab: ProjectSubTab, projectId?: string | null) => {
      setPreferredVocabTier(null);
      setNotesDeepLink(INITIAL_NOTES_DEEP_LINK);
      setVocabDeepLink(INITIAL_VOCAB_DEEP_LINK);
      setProjectsDeepLink({
        subTab,
        projectId: projectId ?? null,
        taskId: null,
        resourceId: null,
        pendingAction: null,
        token: ++projectsSeqRef.current,
      });
      setActiveView("work-projects");
    },
    []
  );

  const handleOpenWebcamInterview = useCallback(() => {
    handleNavigate("work-webcam");
  }, [handleNavigate]);

  const handleTogglePomodoro = useCallback(() => {
    setPomodoroToggleSignal((prev) => prev + 1);
  }, []);

  const handleSignOut = useCallback(() => {
    setMemberDialogOpen(false);
    setCommandPaletteOpen(false);
    setPomodoroToggleSignal(0);
    setTodayEventCount(0);
    setProjectOpenTaskCount(0);
    setWeatherTempLabel(null);
    setVocabDueCount(0);
    setLatestToeicScore(null);
    setPreferredVocabTier(null);
    setReadingSubTab("grammar");
    setReadingNavToken(0);
    setNotesDeepLink(INITIAL_NOTES_DEEP_LINK);
    setVocabDeepLink(INITIAL_VOCAB_DEEP_LINK);
    setProjectsDeepLink(INITIAL_PROJECTS_DEEP_LINK);
    setDemoMistakes(createDemoMistakesSeed());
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
        projectOpenTaskCount={projectOpenTaskCount}
        weatherTempLabel={weatherTempLabel}
        vocabDueCount={vocabDueCount}
        latestToeicScore={latestToeicScore}
        userEmail={user.email}
        isOwner={isOwner}
        onOpenMembers={() => setMemberDialogOpen(true)}
        onSignOut={handleSignOut}
        onOpenCommandPalette={handleOpenCommandPalette}
        headerActions={
          <PomodoroWidget key={user.uid} toggleSignal={pomodoroToggleSignal} />
        }
      >
        <div className="space-y-4">
          {!isDemoMode &&
            emailVerified === false &&
            resendVerificationEmail &&
            refreshEmailVerification && (
              <EmailVerificationBanner
                email={user.email}
                onResend={resendVerificationEmail}
                onRefresh={refreshEmailVerification}
              />
            )}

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
            handleNavigate,
            handleSelectNoteFromPalette,
            handleOpenProjectSubTab,
            handleOpenWebcamInterview,
            handleTogglePomodoro,
            setTodayEventCount,
            notesDeepLink,
            setProjectOpenTaskCount,
            projectsDeepLink,
            setWeatherTempLabel,
            preferredVocabTier,
            vocabDeepLink,
            setVocabDueCount,
            setLatestToeicScore,
            handleJumpToVocab,
            handleJumpToListening,
            handleJumpToReading,
            readingSubTab,
            readingNavToken,
            demoMistakes,
            setDemoMistakes,
            handleRecordDemoMistakes
          )}
        </div>
      </AppShell>

      <CommandPalette
        open={commandPaletteOpen}
        onOpen={handleOpenCommandPalette}
        onClose={handleCloseCommandPalette}
        onNavigate={handleNavigate}
        onSelectNote={handleSelectNoteFromPalette}
        onSelectEvent={handleSelectEventFromPalette}
        onCreateNote={handleCreateNoteFromPalette}
        onCreateEvent={handleCreateEventFromPalette}
        onTogglePomodoro={handleTogglePomodoro}
        onToggleTheme={toggleTheme}
        onSelectVocab={handleSelectVocabFromPalette}
        onSelectProjectTask={handleSelectProjectTaskFromPalette}
        onSelectProjectResource={handleSelectProjectResourceFromPalette}
        onCreateProjectTask={handleCreateProjectTaskFromPalette}
        onCreateProjectResource={handleCreateProjectResourceFromPalette}
        theme={theme}
      />

      <MemberDialog
        open={memberDialogOpen && isOwner}
        onClose={handleCloseMembers}
        ownerEmail={ownerEmail}
      />
    </>
  );
}
