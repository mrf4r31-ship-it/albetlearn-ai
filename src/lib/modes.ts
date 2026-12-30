import type { LearningModeId, StudyToolTabId, WorkspaceTabId } from "@/lib/db/dexie";

export type SettingsTabId = "general" | "study" | "makima" | "advanced";

export function normalizeSettingsTab(tab?: string): SettingsTabId {
  switch (tab) {
    case "general":
    case "study":
    case "makima":
    case "advanced":
      return tab;
    case "appearance":
      return "general";
    case "modes":
    case "session":
      return "study";
    case "extraction":
    case "cognitive":
    default:
      return "advanced";
  }
}

export interface LearningModeMeta {
  id: LearningModeId;
  label: string;
  shortLabel: string;
  tagline: string;
  description: string;
  defaultSettingsTab: SettingsTabId;
  milestoneLabel: string;
}

export interface StudyToolMeta {
  id: StudyToolTabId;
  label: string;
  shortLabel: string;
  tagline: string;
  defaultSettingsTab: SettingsTabId;
}

export const STUDY_TOOL_TABS: StudyToolMeta[] = [
  {
    id: "notes",
    label: "Catatan",
    shortLabel: "Catatan",
    tagline: "Catatan terstruktur, Cornell, Mermaid & ekspor PDF.",
    defaultSettingsTab: "study",
  },
  {
    id: "source",
    label: "Sumber",
    shortLabel: "Sumber",
    tagline: "Cek teks sumber asli dokumen dengan pencarian kata kunci.",
    defaultSettingsTab: "advanced",
  },
  {
    id: "capture",
    label: "Tempel",
    shortLabel: "Tempel",
    tagline: "Simpan catatan singkat dan ubah 1-klik jadi flashcard atau kuis.",
    defaultSettingsTab: "study",
  },
  {
    id: "podcast",
    label: "Podcast",
    shortLabel: "Podcast",
    tagline: "Dialog audio 2 peran (Host & Mentor) dengan transkrip sinkron.",
    defaultSettingsTab: "study",
  },
  {
    id: "blurting",
    label: "Blurting",
    shortLabel: "Blurting",
    tagline: "Tulis ulang dari ingatan 3–5 menit, lalu cek konsep yang terlewat.",
    defaultSettingsTab: "study",
  },
];

export const STUDY_TOOL_MAP: Record<StudyToolTabId, StudyToolMeta> =
  STUDY_TOOL_TABS.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<StudyToolTabId, StudyToolMeta>
  );

export function isStudyToolTab(tab: WorkspaceTabId): tab is StudyToolTabId {
  return (
    tab === "notes" ||
    tab === "source" ||
    tab === "capture" ||
    tab === "podcast" ||
    tab === "blurting"
  );
}

export const LEARNING_MODES: LearningModeMeta[] = [
  {
    id: "graph",
    label: "Peta Konsep",
    shortLabel: "Peta",
    tagline: "Peta alur materi dan prasyarat antar konsep.",
    description:
      "Visualisasi keterkaitan konsep dengan Mastery Gating berbasis BKT dan distribusi kredit repetisi FIRe ke prasyarat.",
    defaultSettingsTab: "advanced",
    milestoneLabel: "Milestone 3",
  },
  {
    id: "recall",
    label: "Flashcard",
    shortLabel: "Flashcard",
    tagline: "Kartu ingat aktif adaptif dengan jadwal ulang pintar.",
    description:
      "Penjadwalan ulang berbasis algoritma ts-fsrs yang menyesuaikan interval terhadap target retensi dan kalibrasi keyakinan.",
    defaultSettingsTab: "study",
    milestoneLabel: "Milestone 4",
  },
  {
    id: "quiz",
    label: "Kuis & Boss",
    shortLabel: "Kuis",
    tagline: "Latihan soal adaptif, Boss Bab, dan deteksi miskonsepsi.",
    description:
      "Soal tercampur atau berurutan dengan pembaruan BKT real-time dan Loop Miskonsepsi otomatis pada celah pemahaman.",
    defaultSettingsTab: "study",
    milestoneLabel: "Milestone 4",
  },
  {
    id: "feynman",
    label: "Feynman Voice & Socratic AI",
    shortLabel: "Feynman",
    tagline: "Jelaskan ulang dengan suaramu atau teks seolah mengajar pemula.",
    description:
      "Uji kedalaman pemahaman dengan mengajar ulang lewat suara atau teks, lalu dievaluasi oleh tutor AI sesuai rubrik.",
    defaultSettingsTab: "study",
    milestoneLabel: "Milestone 5",
  },
  {
    id: "cram",
    label: "Mode H-1",
    shortLabel: "Mode H-1",
    tagline: "Drill kilat fokus topik rawan lupa menjelang ujian.",
    description:
      "Sesi latihan berkecepatan tinggi yang memprioritaskan konsep rawan lupa dan miskonsepsi aktif sebelum ujian.",
    defaultSettingsTab: "study",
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
