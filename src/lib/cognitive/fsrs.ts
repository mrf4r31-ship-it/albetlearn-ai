import {
  fsrs,
  generatorParameters,
  Rating,
  State,
  type CardInput,
  type Grade,
  type RecordLogItem,
} from "ts-fsrs";
import type { Flashcard } from "@/lib/db/dexie";
import type { ConfidenceLevel } from "@/lib/cognitive/bkt";

export { Rating, State };
export type { Grade };

export interface CalibrationMapping {
  grade: Grade;
  ratingLabel: string;
  isActiveMisconception: boolean;
  diagnosisLabel: string;
}

export interface ScheduledFlashcardResult {
  updatedFields: Pick<
    Flashcard,
    | "due"
    | "stability"
    | "difficulty"
    | "scheduled_days"
    | "learning_steps"
    | "reps"
    | "lapses"
    | "state"
    | "last_review"
    | "updatedAt"
  >;
  record: RecordLogItem;
  intervalLabel: string;
  cappedForExam?: boolean;
}

/**
 * Maps (Benar/Salah + Confidence Calibration: Tebak/Ragu/Yakin) to ts-fsrs Grade automatically:
 * - Salah + Yakin => Rating.Again + Active Misconception (Illusion of Competence)
 * - Salah + Ragu/Tebak => Rating.Again
 * - Benar + Tebak => Rating.Hard (Fragile guess)
 * - Benar + Ragu => Rating.Good
 * - Benar + Yakin => Rating.Easy
 */
export function mapOutcomeToFsrsGrade(
  isCorrect: boolean,
  confidence: ConfidenceLevel | null
): CalibrationMapping {
  if (!isCorrect) {
    if (confidence === "yakin") {
      return {
        grade: Rating.Again,
        ratingLabel: "Again (Ulangi)",
        isActiveMisconception: true,
        diagnosisLabel: "Miskonsepsi Aktif (Salah + Yakin)",
      };
    }
    return {
      grade: Rating.Again,
      ratingLabel: "Again (Ulangi)",
      isActiveMisconception: false,
      diagnosisLabel:
        confidence === "ragu" ? "Belum Mantap (Salah + Ragu)" : "Perlu Penguatan",
    };
  }

  if (confidence === "tebak") {
    return {
      grade: Rating.Hard,
      ratingLabel: "Hard (Sulit)",
      isActiveMisconception: false,
      diagnosisLabel: "Tebakan Benar (Rapuh)",
    };
  }

  if (confidence === "yakin") {
    return {
      grade: Rating.Easy,
      ratingLabel: "Easy (Mudah)",
      isActiveMisconception: false,
      diagnosisLabel: "Terkalibrasi Kuat (Benar + Yakin)",
    };
  }

  return {
    grade: Rating.Good,
    ratingLabel: "Good (Baik)",
    isActiveMisconception: false,
    diagnosisLabel:
      confidence === "ragu" ? "Recall Berhasil (Benar + Ragu)" : "Recall Berhasil",
  };
}

export function confidenceToNumeric(
  confidence: ConfidenceLevel | null
): 1 | 2 | 3 | 4 | 5 | undefined {
  if (confidence === "tebak") return 1;
  if (confidence === "ragu") return 3;
  if (confidence === "yakin") return 5;
  return undefined;
}

export function createFsrsScheduler(targetRetention: number) {
  const clampedRetention = Math.min(0.97, Math.max(0.75, targetRetention));
  return fsrs(
    generatorParameters({
      request_retention: clampedRetention,
      enable_fuzz: false,
      enable_short_term: true,
    })
  );
}

function toFsrsCardInput(card: Flashcard): CardInput {
  return {
    due: card.due instanceof Date ? card.due : new Date(card.due),
    stability: card.stability,
    difficulty: card.difficulty,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review: card.last_review
      ? card.last_review instanceof Date
        ? card.last_review
        : new Date(card.last_review)
      : undefined,
  };
}

export function formatIntervalIndonesian(due: Date, now: Date = new Date()): string {
  const diffMs = Math.max(0, due.getTime() - now.getTime());
  const minutes = Math.round(diffMs / 60_000);
  if (minutes < 1) return "< 1 mnt";
  if (minutes < 60) return `${minutes} mnt`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} jam`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} hari`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months} bln`;
  const years = (days / 365).toFixed(1);
  return `${years} thn`;
}

function clampDueForExam(
  due: Date,
  examDate: string | undefined,
  now: Date
): { due: Date; capped: boolean } {
  if (!examDate || !/^\d{4}-\d{2}-\d{2}$/.test(examDate)) {
    return { due, capped: false };
  }
  const [y, m, d] = examDate.split("-").map(Number);
  const examMorning = new Date(y, m - 1, d, 8, 0, 0);
  const remainingMs = examMorning.getTime() - now.getTime();
  if (remainingMs <= 60 * 60 * 1000) {
    return { due, capped: false };
  }
  // Ensure the next review lands before the exam (with at least 12h buffer when possible)
  const capMs =
    remainingMs > 24 * 60 * 60 * 1000
      ? examMorning.getTime() - 12 * 60 * 60 * 1000
      : now.getTime() + Math.floor(remainingMs * 0.65);

  if (due.getTime() > capMs) {
    return { due: new Date(capMs), capped: true };
  }
  return { due, capped: false };
}

export function scheduleFlashcardReview(
  card: Flashcard,
  grade: Grade,
  targetRetention: number,
  now: Date = new Date(),
  examDate?: string
): ScheduledFlashcardResult {
  const scheduler = createFsrsScheduler(targetRetention);
  const record = scheduler.next(toFsrsCardInput(card), now, grade);
  const nextCard = record.card;
  const clamped = clampDueForExam(nextCard.due, examDate, now);
  const effectiveDue = clamped.due;
  const effectiveDays = Math.max(
    0,
    Math.round((effectiveDue.getTime() - now.getTime()) / (24 * 60 * 60 * 1000))
  );

  return {
    updatedFields: {
      due: effectiveDue,
      stability: nextCard.stability,
      difficulty: nextCard.difficulty,
      scheduled_days: clamped.capped ? effectiveDays : nextCard.scheduled_days,
      learning_steps: nextCard.learning_steps,
      reps: nextCard.reps,
      lapses: nextCard.lapses,
      state: nextCard.state,
      last_review: nextCard.last_review,
      updatedAt: now.getTime(),
    },
    record,
    intervalLabel: clamped.capped
      ? `${formatIntervalIndonesian(effectiveDue, now)} (Pra-Ujian)`
      : formatIntervalIndonesian(effectiveDue, now),
    cappedForExam: clamped.capped,
  };
}

export function previewFlashcardIntervals(
  card: Flashcard,
  targetRetention: number,
  now: Date = new Date(),
  examDate?: string
): Record<Grade, string> {
  const scheduler = createFsrsScheduler(targetRetention);
  const cardInput = toFsrsCardInput(card);
  const fmt = (g: Grade) => {
    const rawDue = scheduler.next(cardInput, now, g).card.due;
    const clamped = clampDueForExam(rawDue, examDate, now);
    return formatIntervalIndonesian(clamped.due, now);
  };
  return {
    [Rating.Again]: fmt(Rating.Again),
    [Rating.Hard]: fmt(Rating.Hard),
    [Rating.Good]: fmt(Rating.Good),
    [Rating.Easy]: fmt(Rating.Easy),
  };
}
