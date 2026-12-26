import type { LearningModeId } from "@/lib/db/dexie";

export type SettingsTabId =
  | "modes"
  | "extraction"
  | "cognitive"
  | "session"
  | "appearance";

export interface LearningModeMeta {
  id: LearningModeId;
  label: string;
  shortLabel: string;
  tagline: string;
  description: string;
  defaultSettingsTab: SettingsTabId;
  milestoneLabel: string;
}

export const LEARNING_MODES: LearningModeMeta[] = [
  {
    id: "graph",
    label: "Knowledge Graph & FIRe",
    shortLabel: "Graph",
    tagline: "Peta konsep prasyarat & kredit repetisi implisit",
    description:
      "Visualisasi keterkaitan konsep dengan Mastery Gating berbasis BKT dan distribusi kredit repetisi FIRe ke prasyarat.",
    defaultSettingsTab: "cognitive",
    milestoneLabel: "Milestone 3",
  },
  {
    id: "recall",
    label: "Active Recall FSRS",
    shortLabel: "Recall",
    tagline: "Flashcard adaptif dengan kalibrasi keyakinan",
    description:
      "Penjadwalan ulang berbasis algoritma ts-fsrs yang menyesuaikan interval terhadap target retensi dan kalibrasi keyakinan.",
    defaultSettingsTab: "cognitive",
    milestoneLabel: "Milestone 4",
  },
  {
    id: "quiz",
    label: "Interleaved Quiz & Diagnosis",
    shortLabel: "Kuis",
    tagline: "Latihan lintas konsep & deteksi miskonsepsi",
    description:
      "Soal tercampur atau berurutan dengan pembaruan BKT real-time dan Loop Miskonsepsi otomatis pada celah pemahaman.",
    defaultSettingsTab: "session",
    milestoneLabel: "Milestone 4",
  },
  {
    id: "feynman",
    label: "Feynman Voice & Socratic AI",
    shortLabel: "Feynman",
    tagline: "Jelaskan ulang dengan suara & dialog Socratic",
    description:
      "Uji kedalaman pemahaman dengan mengajar ulang lewat suara atau teks, lalu dievaluasi oleh tutor AI sesuai rubrik.",
    defaultSettingsTab: "session",
    milestoneLabel: "Milestone 5",
  },
  {
    id: "cram",
    label: "Fast-Recall Cram H-1",
    shortLabel: "Cram H-1",
    tagline: "Drill kilat berbatas waktu menjelang ujian",
    description:
      "Sesi latihan berkecepatan tinggi yang memprioritaskan konsep rawan lupa dan miskonsepsi aktif sebelum ujian.",
    defaultSettingsTab: "session",
    milestoneLabel: "Milestone 5",
  },
];

export const LEARNING_MODE_MAP: Record<LearningModeId, LearningModeMeta> =
  LEARNING_MODES.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<LearningModeId, LearningModeMeta>
  );
