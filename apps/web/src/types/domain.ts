export type NavViewId =
  | "work-today"
  | "work-notes"
  | "work-projects"
  | "work-weather"
  | "work-webcam"
  | "work-converter"
  | "toeic-eval"
  | "toeic-vocab"
  | "toeic-listening";

export type VocabTier = 450 | 600 | 750 | 900;

export type DiagnosticSkill =
  | "listening"
  | "grammar"
  | "vocabulary"
  | "reading";

export type ToeicAccent = "US" | "UK" | "AU" | "CA";

export type DiagnosticTestSource =
  | "baseline"
  | "generated"
  | "weakness"
  | "mock_mini"
  | "mock_half";

export type MistakeSource = "diagnostic" | "listening";

export type MistakeStatus = "learning" | "mastered";

export type ReminderMinutes = 0 | 5 | 10 | 15 | 30 | null;

export type RecurrenceFrequency = "daily" | "weekly" | "weekdays" | "monthly";

export interface EventRecurrence {
  freq: RecurrenceFrequency;
  interval: number;
  byWeekday?: number[];
  byMonthDay?: number;
  until?: number | null;
}

export type PomodoroCategory = "work" | "toeic";

export interface PomodoroSessionDoc {
  id: string;
  category: PomodoroCategory;
  label: string;
  durationMinutes: number;
  completedAt: number;
  dayKey: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
  weatherCity: string | null;
  weatherLat: number | null;
  weatherLon: number | null;
  toeicTargetScore: number;
  createdAt: number;
  updatedAt: number;
}

export interface NoteDoc {
  id: string;
  title: string;
  content: string;
  tags: string[];
  pinned: boolean;
  ignoredLineKeys: string[];
  createdAt: number;
  updatedAt: number;
}

export interface ParsedScheduleLine {
  lineKey: string;
  rawLine: string;
  title: string;
  timeLabel: string;
  startAt: Date;
  muted: boolean;
  recurrence?: EventRecurrence | null;
  completed?: boolean;
}

export interface CalendarEventDoc {
  id: string;
  title: string;
  description: string;
  startAt: number;
  endAt: number | null;
  allDay: boolean;
  color: string;
  reminderMinutes: ReminderMinutes;
  sourceNoteId: string | null;
  sourceLineKey: string | null;
  autoDetected: boolean;
  recurrence?: EventRecurrence | null;
  completed?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface AllowlistEntry {
  email: string;
  enabled: boolean;
  role: "owner" | "member";
  addedAt: number;
}

export interface VocabWord {
  id: string;
  word: string;
  ipa: string;
  pos: string;
  meaningVi: string;
  exampleEn: string;
  exampleVi: string;
  tier: VocabTier;
  topic: string;
  isCustom?: boolean;
}

export interface VocabProgress {
  wordId: string;
  tier: VocabTier;
  status: "new" | "learning" | "mastered";
  correctCount: number;
  wrongCount: number;
  nextReviewAt: number;
  lastReviewedAt: number;
}

export interface ListeningQuestion {
  id: string;
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanationVi: string;
}

export interface ListeningDrill {
  id: string;
  title: string;
  part: 2 | 3 | 4;
  tier: VocabTier;
  accents: string;
  audioUrl: string;
  transcript: Array<{ speaker: string; text: string }>;
  questions: ListeningQuestion[];
}

export interface ListeningSessionDoc {
  id: string;
  mode: "drill" | "mp3_lab";
  title: string;
  drillId: string | null;
  score: number | null;
  total: number | null;
  notes: string;
  createdAt: number;
}

export interface DiagnosticQuestion {
  id: string;
  skill: DiagnosticSkill;
  subtopic: string;
  prompt: string;
  passage?: string;
  audioUrl?: string;
  audioScript?: string;
  accent?: ToeicAccent;
  options: [string, string, string, string];
  correctIndex: number;
  explanationVi: string;
}

export interface DiagnosticSkillScore {
  correct: number;
  total: number;
}

export interface DiagnosticReport {
  estimatedScore: number;
  overallSummary: string;
  strengths: string[];
  weaknesses: string[];
  studyPlan: Array<{
    week: number;
    title: string;
    focus: string;
    dailyMinutes: number;
    actions: string[];
  }>;
  recommendedTier: VocabTier;
  recommendedFocus: DiagnosticSkill;
}

export interface DiagnosticRecord {
  id: string;
  targetScore: number;
  testSource: DiagnosticTestSource;
  estimatedScore: number;
  skillScores: Record<DiagnosticSkill, DiagnosticSkillScore>;
  totalCorrect: number;
  totalQuestions: number;
  missedItems: Array<{
    questionId: string;
    skill: DiagnosticSkill;
    subtopic: string;
    chosen: number | null;
    correct: number;
  }>;
  aiReport: DiagnosticReport | null;
  aiStatus: "pending" | "ready" | "failed";
  timedMode?: boolean;
  durationSeconds?: number | null;
  timeLimitSeconds?: number | null;
  flaggedCount?: number;
  focusSkill?: DiagnosticSkill | null;
  focusSubtopic?: string | null;
  createdAt: number;
}

export interface ToeicMistakeDoc {
  id: string;
  source: MistakeSource;
  skill: DiagnosticSkill;
  subtopic: string;
  prompt: string;
  passage: string | null;
  audioUrl: string | null;
  audioScript: string | null;
  accent: ToeicAccent | null;
  options: [string, string, string, string];
  correctIndex: number;
  lastChosenIndex: number | null;
  explanationVi: string;
  status: MistakeStatus;
  correctStreak: number;
  wrongCount: number;
  nextReviewAt: number;
  lastReviewedAt: number;
  createdAt: number;
  updatedAt: number;
}

export type InterviewCategory =
  | "defense"
  | "architecture"
  | "database"
  | "frontend_backend"
  | "behavioral_en";

export type InterviewCardStatus = "new" | "learning" | "mastered";

export interface InterviewCardDoc {
  id: string;
  category: InterviewCategory;
  question: string;
  answer: string;
  keyPoints: string[];
  isCustom: boolean;
  status: InterviewCardStatus;
  correctCount: number;
  wrongCount: number;
  nextReviewAt: number;
  lastReviewedAt: number;
  createdAt: number;
  updatedAt: number;
}

export type ProjectTaskColumn = "idea" | "in_progress" | "review" | "done";

export type ProjectTaskPriority = "low" | "medium" | "high";

export type ProjectResourceKind =
  | "paper"
  | "docs"
  | "library"
  | "design"
  | "other";

export interface ProjectDoc {
  id: string;
  name: string;
  description: string;
  courseCode: string | null;
  githubRepo: string | null;
  targetDate: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectTaskDoc {
  id: string;
  projectId: string;
  title: string;
  description: string;
  column: ProjectTaskColumn;
  priority: ProjectTaskPriority;
  stage: string | null;
  dueAt: number | null;
  syncToCalendar: boolean;
  linkedEventId: string | null;
  order: number;
  createdAt: number;
  updatedAt: number;
}

export interface ProjectResourceDoc {
  id: string;
  projectId: string;
  title: string;
  url: string;
  kind: ProjectResourceKind;
  authors: string | null;
  year: string | null;
  tags: string[];
  takeaway: string;
  createdAt: number;
  updatedAt: number;
}
