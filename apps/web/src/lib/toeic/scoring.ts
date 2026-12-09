import { resolveNearestVocabTier } from "@/lib/toeic/srs";
import type {
  DiagnosticQuestion,
  DiagnosticReport,
  DiagnosticSkill,
  DiagnosticSkillScore,
  VocabTier,
} from "@/types/domain";

export const DIAGNOSTIC_SKILLS: readonly DiagnosticSkill[] = [
  "listening",
  "grammar",
  "vocabulary",
  "reading",
];

export const SKILL_LABELS_VI: Record<DiagnosticSkill, string> = {
  listening: "Nghe hiểu",
  grammar: "Ngữ pháp",
  vocabulary: "Từ vựng",
  reading: "Đọc hiểu",
};

export interface GradedMissedItem {
  questionId: string;
  skill: DiagnosticSkill;
  subtopic: string;
  chosen: number | null;
  correct: number;
}

export interface GradedDiagnostic {
  totalCorrect: number;
  totalQuestions: number;
  estimatedScore: number;
  skillScores: Record<DiagnosticSkill, DiagnosticSkillScore>;
  missedItems: GradedMissedItem[];
}

function createEmptySkillScores(): Record<
  DiagnosticSkill,
  DiagnosticSkillScore
> {
  return {
    listening: { correct: 0, total: 0 },
    grammar: { correct: 0, total: 0 },
    vocabulary: { correct: 0, total: 0 },
    reading: { correct: 0, total: 0 },
  };
}

/**
 * Estimates a 100..990 TOEIC score in 5-point increments from deterministic accuracy.
 */
export function estimateToeicBand(
  totalCorrect: number,
  totalQuestions: number
): number {
  if (totalQuestions <= 0) {
    return 150;
  }
  const boundedCorrect = Math.max(0, Math.min(totalQuestions, totalCorrect));
  const ratio = boundedCorrect / totalQuestions;
  const raw = 150 + ratio * 800;
  const rounded = Math.round(raw / 5) * 5;
  return Math.max(100, Math.min(990, rounded));
}

/**
 * Computes percentage accuracy (0..100) for a single skill score bucket.
 */
export function getSkillAccuracyPercent(score: DiagnosticSkillScore): number {
  if (!score || score.total <= 0) {
    return 0;
  }
  return Math.round((score.correct / score.total) * 100);
}

/**
 * Deterministically grades a diagnostic test across all 4 TOEIC skills.
 */
export function gradeDiagnosticTest(
  questions: DiagnosticQuestion[],
  answers: Record<string, number>
): GradedDiagnostic {
  const skillScores = createEmptySkillScores();
  const missedItems: GradedMissedItem[] = [];
  let totalCorrect = 0;

  for (const question of questions) {
    const bucket = skillScores[question.skill];
    bucket.total += 1;

    const rawChoice = answers[question.id];
    const chosen =
      typeof rawChoice === "number" &&
      Number.isInteger(rawChoice) &&
      rawChoice >= 0 &&
      rawChoice <= 3
        ? rawChoice
        : null;

    if (chosen === question.correctIndex) {
      totalCorrect += 1;
      bucket.correct += 1;
    } else {
      missedItems.push({
        questionId: question.id,
        skill: question.skill,
        subtopic: question.subtopic,
        chosen,
        correct: question.correctIndex,
      });
    }
  }

  const totalQuestions = questions.length;
  const estimatedScore = estimateToeicBand(totalCorrect, totalQuestions);

  return {
    totalCorrect,
    totalQuestions,
    estimatedScore,
    skillScores,
    missedItems,
  };
}

function rankSkillsByAccuracy(
  skillScores: Record<DiagnosticSkill, DiagnosticSkillScore>
): DiagnosticSkill[] {
  return [...DIAGNOSTIC_SKILLS].sort((a, b) => {
    const accA =
      skillScores[a].total > 0
        ? skillScores[a].correct / skillScores[a].total
        : 0;
    const accB =
      skillScores[b].total > 0
        ? skillScores[b].correct / skillScores[b].total
        : 0;
    if (accA !== accB) {
      return accA - accB;
    }
    return DIAGNOSTIC_SKILLS.indexOf(a) - DIAGNOSTIC_SKILLS.indexOf(b);
  });
}

function getRecommendedStudyTier(
  estimatedScore: number,
  targetScore: number
): VocabTier {
  const boundedTarget = Math.max(450, Math.min(990, targetScore));
  const anchor =
    estimatedScore + 150 < boundedTarget
      ? Math.max(450, estimatedScore + 150)
      : boundedTarget;
  return resolveNearestVocabTier(anchor);
}

function buildWeeklyAction(
  skill: DiagnosticSkill,
  tierLabel: string,
  week: number
): DiagnosticReport["studyPlan"][number] {
  if (skill === "listening") {
    return {
      week,
      title: `Tuần ${week}: Tăng độ nhạy nghe hiểu Part 2–4`,
      focus: "Nghe hiểu",
      dailyMinutes: 30,
      actions: [
        "Nghe 1–2 bài hội thoại chuẩn giọng Anh–Mỹ–Úc mỗi ngày không nhìn transcript",
        "Dùng chế độ lặp A–B với đoạn thông tin dễ bỏ sót và chép chính tả từ khóa",
      ],
    };
  }
  if (skill === "vocabulary") {
    return {
      week,
      title: `Tuần ${week}: Mở rộng vốn từ vựng mốc ${tierLabel}`,
      focus: "Từ vựng",
      dailyMinutes: 25,
      actions: [
        `Ôn 15–20 thẻ từ vựng mốc ${tierLabel} theo lịch lặp ngắt quãng`,
        "Hoàn thành 1 lượt trắc nghiệm nhanh 10 câu cuối ngày để khóa nghĩa theo ngữ cảnh",
      ],
    };
  }
  if (skill === "grammar") {
    return {
      week,
      title: `Tuần ${week}: Hệ thống ngữ pháp trọng tâm Part 5`,
      focus: "Ngữ pháp",
      dailyMinutes: 25,
      actions: [
        "Rà lại bộ 4 nhóm câu hay sai: từ loại, thì bị động, liên từ và đại từ quan hệ",
        "Đặt giới hạn 25 giây mỗi câu Part 5 để giữ nhịp làm bài",
      ],
    };
  }
  return {
    week,
    title: `Tuần ${week}: Tăng tốc đọc hiểu thông báo & email Part 7`,
    focus: "Đọc hiểu",
    dailyMinutes: 35,
    actions: [
      "Đọc câu hỏi trước để định vị từ khóa ngày giờ, điều kiện và mục đích văn bản",
      "Tổng hợp từ đồng nghĩa hay gặp giữa câu hỏi và đoạn thông báo",
    ],
  };
}

/**
 * Produces a deterministic, Firestore-safe 4-week fallback coaching report
 * whenever automated coaching analysis is unavailable or rate-limited.
 */
export function buildFallbackReport(
  graded: GradedDiagnostic,
  targetScore: number
): DiagnosticReport {
  const safeTarget = Math.max(450, Math.min(990, Math.round(targetScore)));
  const orderedWeakToStrong = rankSkillsByAccuracy(graded.skillScores);
  const weakestSkill = orderedWeakToStrong[0];
  const secondWeakestSkill = orderedWeakToStrong[1];
  const strongestSkill = orderedWeakToStrong[orderedWeakToStrong.length - 1];

  const strengths: string[] = [];
  for (const skill of [...orderedWeakToStrong].reverse()) {
    const score = graded.skillScores[skill];
    const pct = getSkillAccuracyPercent(score);
    if (pct >= 50) {
      strengths.push(
        `${SKILL_LABELS_VI[skill]} đạt ${score.correct}/${score.total} câu (${pct}%), tạo nền tảng ổn định.`
      );
    }
  }
  if (strengths.length === 0) {
    strengths.push(
      "Đã hoàn thành đủ 16 câu kiểm tra 4 kỹ năng để xác định chính xác điểm xuất phát."
    );
  }

  const weaknesses: string[] = [];
  for (const skill of orderedWeakToStrong) {
    const score = graded.skillScores[skill];
    const pct = getSkillAccuracyPercent(score);
    if (pct < 100) {
      const subtopics = Array.from(
        new Set(
          graded.missedItems
            .filter((item) => item.skill === skill)
            .map((item) => item.subtopic)
        )
      ).slice(0, 2);
      const subtopicSuffix =
        subtopics.length > 0 ? ` — trọng tâm: ${subtopics.join(", ")}.` : ".";
      weaknesses.push(
        `${SKILL_LABELS_VI[skill]} đạt ${score.correct}/${score.total} câu (${pct}%)${subtopicSuffix}`
      );
    }
  }
  if (weaknesses.length === 0) {
    weaknesses.push(
      "Chưa ghi nhận lỗ hổng lớn; nên duy trì tốc độ xử lý câu bẫy ở mốc 900+."
    );
  }

  const recommendedTier = getRecommendedStudyTier(
    graded.estimatedScore,
    safeTarget
  );
  const tierLabel = recommendedTier === 900 ? "900+" : String(recommendedTier);
  const targetLabel = safeTarget >= 900 ? "900+" : String(safeTarget);
  const gap = safeTarget - graded.estimatedScore;
  const gapText =
    gap > 0
      ? `Còn khoảng ${gap} điểm để chạm mục tiêu ${targetLabel}.`
      : `Bạn đang tiệm cận hoặc vượt mục tiêu ${targetLabel}.`;

  const overallSummary = `Bạn đạt ${graded.totalCorrect}/${graded.totalQuestions} câu đúng (ước lượng khoảng ${graded.estimatedScore} điểm). ${gapText} Điểm sáng nhất là ${SKILL_LABELS_VI[strongestSkill]}; hai tuần đầu nên ưu tiên ${SKILL_LABELS_VI[weakestSkill]} và ${SKILL_LABELS_VI[secondWeakestSkill]} kết hợp bộ từ vựng mốc ${tierLabel}.`;

  const studyPlan: DiagnosticReport["studyPlan"] = [
    buildWeeklyAction(weakestSkill, tierLabel, 1),
    buildWeeklyAction(secondWeakestSkill, tierLabel, 2),
    buildWeeklyAction(
      weakestSkill === "vocabulary" ? "listening" : "vocabulary",
      tierLabel,
      3
    ),
    {
      week: 4,
      title: "Tuần 4: Tổng ôn 4 kỹ năng & kiểm tra lại tiến độ",
      focus: "Tổng hợp",
      dailyMinutes: 40,
      actions: [
        `Làm 1 lượt bài tập tổng hợp giữ tốc độ 12–15 phút cho 16 câu`,
        `Làm lại bài đánh giá năng lực để đối chiếu mức tăng từ mốc ${graded.estimatedScore}`,
      ],
    },
  ];

  return {
    estimatedScore: graded.estimatedScore,
    overallSummary,
    strengths: strengths.slice(0, 20),
    weaknesses: weaknesses.slice(0, 20),
    studyPlan,
    recommendedTier,
    recommendedFocus: weakestSkill,
  };
}
