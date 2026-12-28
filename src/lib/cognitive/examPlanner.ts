import type {
  ConceptNode,
  Flashcard,
  QuizItem,
  StudyModule,
} from "@/lib/db/dexie";

export interface ExamPlanItem {
  moduleId: string;
  moduleTitle: string;
  folder?: string;
  examDate: string;
  daysLeft: number;
  urgency: "critical" | "soon" | "planned";
  dailyCardTarget: number;
  dailyNodeTarget: number;
  dailyQuizTarget: number;
  estimatedMinutes: number;
  readinessPct: number;
  weakNodeCount: number;
  dueCardCount: number;
}

export interface BacklogSummary {
  totalDue: number;
  isOverwhelmed: boolean;
  recommendedBatchSize: number;
  estimatedMinutes: number;
  topPriorityCardIds: string[];
}

export function getDaysUntilExam(
  examDate: string | undefined,
  now: Date = new Date()
): number | null {
  if (!examDate || !/^\d{4}-\d{2}-\d{2}$/.test(examDate)) return null;
  const [y, m, d] = examDate.split("-").map(Number);
  const examDay = new Date(y, m - 1, d, 23, 59, 59);
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0
  );
  const diffDays = Math.floor(
    (examDay.getTime() - startOfToday.getTime()) / (24 * 60 * 60 * 1000)
  );
  return diffDays;
}

export function computeExamPlans(
  modules: StudyModule[],
  nodes: ConceptNode[],
  cards: Flashcard[],
  quizzes: QuizItem[],
  now: Date = new Date()
): ExamPlanItem[] {
  const nowMs = now.getTime();
  const plans: ExamPlanItem[] = [];

  for (const mod of modules) {
    const daysLeft = getDaysUntilExam(mod.examDate, now);
    if (daysLeft === null || daysLeft < 0 || !mod.examDate) continue;

    const modNodes = nodes.filter((n) => n.moduleId === mod.id);
    const modCards = cards.filter((c) => c.moduleId === mod.id);
    const modQuizzes = quizzes.filter((q) => q.moduleId === mod.id);

    const weakNodes = modNodes.filter((n) => n.masteryScore < 0.75);
    const dueCards = modCards.filter((c) => {
      const dueMs =
        c.due instanceof Date ? c.due.getTime() : new Date(c.due).getTime();
      return dueMs <= nowMs;
    });

    const readinessPct =
      modNodes.length > 0
        ? Math.round(
            (modNodes.reduce((sum, n) => sum + n.masteryScore, 0) /
              modNodes.length) *
              100
          )
        : 0;

    const effectiveDays = Math.max(1, daysLeft);
    const cardsToCover = Math.max(dueCards.length, Math.ceil(modCards.length * 0.6));
    const dailyCardTarget = Math.min(
      Math.max(4, Math.ceil(cardsToCover / effectiveDays)),
      25
    );
    const dailyNodeTarget = Math.min(
      Math.max(1, Math.ceil(Math.max(1, weakNodes.length) / effectiveDays)),
      5
    );
    const dailyQuizTarget =
      modQuizzes.length > 0
        ? Math.min(Math.max(3, Math.ceil(modQuizzes.length / effectiveDays)), 15)
        : 0;

    const estimatedMinutes = Math.max(
      5,
      Math.round(dailyCardTarget * 0.45 + dailyNodeTarget * 3 + dailyQuizTarget * 0.6)
    );

    const urgency: ExamPlanItem["urgency"] =
      daysLeft <= 3 ? "critical" : daysLeft <= 10 ? "soon" : "planned";

    plans.push({
      moduleId: mod.id,
      moduleTitle: mod.title,
      folder: mod.folder,
      examDate: mod.examDate,
      daysLeft,
      urgency,
      dailyCardTarget,
      dailyNodeTarget,
      dailyQuizTarget,
      estimatedMinutes,
      readinessPct,
      weakNodeCount: weakNodes.length,
      dueCardCount: dueCards.length,
    });
  }

  return plans.sort((a, b) => a.daysLeft - b.daysLeft);
}

/**
 * Smart Backlog Recovery: prioritizes the 10 most critical overdue cards
 * (soonest exam -> highest examWeight -> lowest stability) so learners
 * returning after missing days are never crushed by a mountain of cards.
 */
export function computeBacklogRecovery(
  modules: StudyModule[],
  nodes: ConceptNode[],
  cards: Flashcard[],
  now: Date = new Date()
): BacklogSummary {
  const nowMs = now.getTime();
  const moduleMap = new Map(modules.map((m) => [m.id, m]));
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  const dueCards = cards.filter((c) => {
    const dueMs =
      c.due instanceof Date ? c.due.getTime() : new Date(c.due).getTime();
    return dueMs <= nowMs;
  });

  const scored = dueCards.map((card) => {
    const mod = moduleMap.get(card.moduleId);
    const node = nodeMap.get(card.nodeId);
    const daysToExam = getDaysUntilExam(mod?.examDate, now);
    const examBoost =
      daysToExam !== null && daysToExam >= 0
        ? Math.max(0, 30 - daysToExam) * 3
        : 0;
    const weightBoost = (node?.examWeight ?? 3) * 8;
    const fragilityBoost = Math.max(0, 10 - (card.stability || 0)) * 2;
    const lapseBoost = (card.lapses || 0) * 6;
    return {
      cardId: card.id,
      score: examBoost + weightBoost + fragilityBoost + lapseBoost,
    };
  });

  scored.sort((a, b) => b.score - a.score);

  const recommendedBatchSize = Math.min(10, dueCards.length);
  return {
    totalDue: dueCards.length,
    isOverwhelmed: dueCards.length >= 15,
    recommendedBatchSize,
    estimatedMinutes: Math.max(2, Math.round(recommendedBatchSize * 0.45)),
    topPriorityCardIds: scored
      .slice(0, recommendedBatchSize)
      .map((item) => item.cardId),
  };
}
