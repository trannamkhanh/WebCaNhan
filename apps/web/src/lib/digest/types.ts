export interface DigestPreferences {
  enabled: boolean;
  sendHourVn: number;
  includeCalendar: boolean;
  includeProjects: boolean;
  includeToeic: boolean;
  lastSentDayKey: string | null;
  skipDayKey?: string | null;
  updatedAt: number;
}

export const DEFAULT_DIGEST_PREFERENCES: DigestPreferences = {
  enabled: false,
  sendHourVn: 7,
  includeCalendar: true,
  includeProjects: true,
  includeToeic: true,
  lastSentDayKey: null,
  skipDayKey: null,
  updatedAt: 0,
};

export interface DigestEventItem {
  title: string;
  timeLabel: string;
  isTomorrow?: boolean;
}

export interface DigestChecklistItem {
  text: string;
  noteTitle: string;
}

export interface DigestProjectItem {
  name: string;
  openTasks: number;
  daysLeft: number | null;
  dueDateLabel: string | null;
}

export interface DigestToeicSummary {
  dueVocabCount: number;
  dueMistakeCount: number;
  latestScore: number | null;
  targetScore: number;
}

export interface DailyDigestPayload {
  recipientEmail: string;
  recipientName: string;
  dayKey: string;
  displayDateVi: string;
  sendHourVn?: number;
  appUrl: string;
  includeCalendar: boolean;
  includeProjects: boolean;
  includeToeic: boolean;
  events: DigestEventItem[];
  checklistItems: DigestChecklistItem[];
  projects: DigestProjectItem[];
  toeic: DigestToeicSummary;
  isTest?: boolean;
}

export interface ResendSendResponse {
  id: string;
}
