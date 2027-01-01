import { z } from "zod";
import {
  db,
  getBackupFilename,
  type ConceptEdge,
  type ConceptNode,
  type Flashcard,
  type ModuleNote,
  type PodcastScript,
  type QuickCapture,
  type QuizItem,
  type StudyLog,
  type StudyModule,
  type TutorMessage,
} from "@/lib/db/dexie";
import {
  computeLevelFromXp,
  useSettingsStore,
  type GamificationState,
  type PresetId,
  type SettingsConfig,
} from "@/store/useSettingsStore";

const ModuleMnemonicBackupSchema = z.object({
  concept: z.string(),
  mnemonic: z.string(),
  explanation: z.string(),
});

const StudyModuleBackupSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  summary: z.string(),
  cramSummary: z.string().optional(),
  mnemonics: z.array(ModuleMnemonicBackupSchema).optional(),
  sourceType: z.enum(["pdf", "docx", "pptx", "txt", "md", "text", "image"]),
  sourceName: z.string().optional(),
  sourceText: z.string().optional(),
  storagePath: z.string().optional(),
  folder: z.string().optional(),
  pinned: z.boolean().optional(),
  archived: z.boolean().optional(),
  examDate: z.string().optional(),
  subjectDomain: z
    .enum(["auto", "stem", "programming", "conceptual", "language", "humanities"])
    .optional(),
  aiProvider: z.string().optional(),
  language: z.enum(["id", "en", "bilingual"]),
  depth: z.enum(["ringkas", "seimbang", "mendalam"]),
  rawContentLength: z.number().nonnegative(),
  nodeCount: z.number().int().nonnegative(),
  flashcardCount: z.number().int().nonnegative(),
  quizCount: z.number().int().nonnegative(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

const ConceptNodeBackupSchema = z.object({
  id: z.string().min(1),
  moduleId: z.string().min(1),
  title: z.string().min(1),
  summary: z.string(),
  microLesson: z.string().optional(),
  workedExample: z.string().optional(),
  personalNotes: z.string().optional(),
  examWeight: z.number().min(1).max(5).optional(),
  keyPoints: z.array(z.string()),
  difficulty: z.union([
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(5),
  ]),
  masteryScore: z.number().min(0).max(1),
  unlocked: z.boolean(),
  fireCredit: z.number().nonnegative(),
  hasMisconception: z.boolean().optional(),
  misconceptionCount: z.number().int().nonnegative().optional(),
  position: z
    .object({
      x: z.number(),
      y: z.number(),
    })
    .optional(),
  lastReviewedAt: z.number().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

const ConceptEdgeBackupSchema = z.object({
  id: z.string().min(1),
  moduleId: z.string().min(1),
  sourceNodeId: z.string().min(1),
  targetNodeId: z.string().min(1),
  relation: z.enum(["prerequisite", "related", "builds_on"]),
  weight: z.number().min(0).max(1),
  createdAt: z.number(),
});

const DateLikeSchema = z.union([z.string(), z.number(), z.date()]);

const FlashcardBackupSchema = z.object({
  id: z.string().min(1),
  moduleId: z.string().min(1),
  nodeId: z.string().min(1),
  front: z.string().min(1),
  back: z.string().min(1),
  hint: z.string().optional(),
  tags: z.array(z.string()),
  due: DateLikeSchema,
  stability: z.number(),
  difficulty: z.number(),
  scheduled_days: z.number(),
  learning_steps: z.number(),
  reps: z.number().int().nonnegative(),
  lapses: z.number().int().nonnegative(),
  state: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  last_review: DateLikeSchema.optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

const QuizItemBackupSchema = z.object({
  id: z.string().min(1),
  moduleId: z.string().min(1),
  nodeId: z.string().min(1),
  format: z.enum(["pilihan_ganda", "esai", "benar_salah", "studi_kasus"]),
  question: z.string().min(1),
  options: z.array(z.string()).optional(),
  correctAnswer: z.string().min(1),
  explanation: z.string(),
  rubricCriteria: z.array(z.string()).optional(),
  difficulty: z
    .union([
      z.enum(["easy", "medium", "hard"]),
      z.literal(1),
      z.literal(2),
      z.literal(3),
      z.literal(4),
      z.literal(5),
    ])
    .optional(),
  attempts: z.number().int().nonnegative(),
  correctCount: z.number().int().nonnegative(),
  misconceptionCount: z.number().int().nonnegative(),
  lastMisconception: z.string().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

const StudyLogBackupSchema = z.object({
  id: z.string().min(1),
  moduleId: z.string().min(1),
  nodeId: z.string().optional(),
  itemId: z.string().optional(),
  mode: z.enum(["graph", "recall", "quiz", "feynman", "cram"]),
  isCorrect: z.boolean().optional(),
  rating: z
    .union([
      z.literal(0),
      z.literal(1),
      z.literal(2),
      z.literal(3),
      z.literal(4),
    ])
    .optional(),
  confidence: z
    .union([
      z.literal(1),
      z.literal(2),
      z.literal(3),
      z.literal(4),
      z.literal(5),
    ])
    .optional(),
  bktBefore: z.number().optional(),
  bktAfter: z.number().optional(),
  fireCreditApplied: z.number().optional(),
  durationMs: z.number().nonnegative(),
  notes: z.string().optional(),
  createdAt: z.number(),
});

const ModuleNoteBackupSchema = z.object({
  id: z.string().min(1),
  moduleId: z.string().min(1),
  title: z.string(),
  content: z.string(),
  xpClaimed: z.boolean().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

const QuickCaptureBackupSchema = z.object({
  id: z.string().min(1),
  moduleId: z.string().min(1),
  text: z.string(),
  tags: z.array(z.string()),
  createdAt: z.number(),
  updatedAt: z.number(),
});

const TutorMessageBackupSchema = z.object({
  id: z.string().min(1),
  moduleId: z.string().min(1),
  role: z.enum(["user", "assistant"]),
  content: z.string(),
  createdAt: z.number(),
});

const PodcastScriptBackupSchema = z.object({
  id: z.string().min(1),
  moduleId: z.string().min(1),
  title: z.string(),
  estimatedMinutes: z.number(),
  segments: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      summaryPoints: z.array(z.string()),
      lines: z.array(
        z.object({
          id: z.string(),
          speaker: z.enum(["Host", "Mentor"]),
          text: z.string(),
        })
      ),
    })
  ),
  engineLabel: z.string().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

export const BackupFileSchema = z.object({
  schemaVersion: z.number().int().min(1),
  exportedAt: z.string().min(1),
  app: z.literal("AlbetLearn.ai"),
  data: z.object({
    modules: z.array(StudyModuleBackupSchema),
    nodes: z.array(ConceptNodeBackupSchema),
    edges: z.array(ConceptEdgeBackupSchema),
    flashcards: z.array(FlashcardBackupSchema),
    quizzes: z.array(QuizItemBackupSchema),
    studyLogs: z.array(StudyLogBackupSchema),
    moduleNotes: z.array(ModuleNoteBackupSchema).optional(),
    quickCaptures: z.array(QuickCaptureBackupSchema).optional(),
    tutorMessages: z.array(TutorMessageBackupSchema).optional(),
    podcastScripts: z.array(PodcastScriptBackupSchema).optional(),
  }),
  settings: z.record(z.string(), z.unknown()).optional(),
});

export interface BackupCounts {
  modules: number;
  nodes: number;
  edges: number;
  flashcards: number;
  quizzes: number;
  studyLogs: number;
}

export async function exportAlbetLearnBackup(): Promise<{
  filename: string;
  counts: BackupCounts;
}> {
  await db.open();
  const [
    modules,
    nodes,
    edges,
    flashcards,
    quizzes,
    studyLogs,
    moduleNotes,
    quickCaptures,
    tutorMessages,
    podcastScripts,
  ] = await Promise.all([
    db.modules.toArray(),
    db.nodes.toArray(),
    db.edges.toArray(),
    db.flashcards.toArray(),
    db.quizzes.toArray(),
    db.studyLogs.toArray(),
    db.moduleNotes.toArray(),
    db.quickCaptures.toArray(),
    db.tutorMessages.toArray(),
    db.podcastScripts.toArray(),
  ]);

  const settingsState = useSettingsStore.getState();

  const payload = {
    schemaVersion: 5,
    exportedAt: new Date().toISOString(),
    app: "AlbetLearn.ai" as const,
    data: {
      modules,
      nodes,
      edges,
      flashcards,
      quizzes,
      studyLogs,
      moduleNotes,
      quickCaptures,
      tutorMessages,
      podcastScripts,
    },
    settings: {
      activePreset: settingsState.activePreset,
      gamification: settingsState.gamification,
      learningModes: settingsState.learningModes,
      extraction: settingsState.extraction,
      cognitive: settingsState.cognitive,
      session: settingsState.session,
      appearance: settingsState.appearance,
    },
  };

  const json = JSON.stringify(payload, null, 2);
  const filename = getBackupFilename();
  const blob = new Blob([json], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  // Release object URL after download initiation
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  return {
    filename,
    counts: {
      modules: modules.length,
      nodes: nodes.length,
      edges: edges.length,
      flashcards: flashcards.length,
      quizzes: quizzes.length,
      studyLogs: studyLogs.length,
    },
  };
}

function reviveDate(input: string | number | Date): Date {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    return new Date();
  }
  return date;
}

export async function importAlbetLearnBackup(
  rawJson: string
): Promise<BackupCounts> {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawJson);
  } catch {
    throw new Error("File tidak berisi format JSON yang valid.");
  }

  const validated = BackupFileSchema.safeParse(parsedJson);
  if (!validated.success) {
    const firstIssue = validated.error.issues[0];
    const path = firstIssue?.path?.join(".") || "root";
    throw new Error(
      `Validasi skema backup gagal pada '${path}': ${
        firstIssue?.message ?? "struktur tidak sesuai AlbetLearn.ai"
      }`
    );
  }

  const { data, settings: rawSettings } = validated.data;

  const modules: StudyModule[] = data.modules;
  const nodes: ConceptNode[] = data.nodes;
  const edges: ConceptEdge[] = data.edges;
  const flashcards: Flashcard[] = data.flashcards.map((card) => ({
    ...card,
    due: reviveDate(card.due),
    last_review: card.last_review ? reviveDate(card.last_review) : undefined,
  }));
  const quizzes: QuizItem[] = data.quizzes;
  const studyLogs: StudyLog[] = data.studyLogs;
  const moduleNotes: ModuleNote[] = data.moduleNotes ?? [];
  const quickCaptures: QuickCapture[] = data.quickCaptures ?? [];
  const tutorMessages: TutorMessage[] = data.tutorMessages ?? [];
  const podcastScripts: PodcastScript[] = data.podcastScripts ?? [];

  await db.open();
  await db.transaction(
    "rw",
    [
      db.modules,
      db.nodes,
      db.edges,
      db.flashcards,
      db.quizzes,
      db.studyLogs,
      db.moduleNotes,
      db.quickCaptures,
      db.tutorMessages,
      db.podcastScripts,
    ],
    async () => {
      await Promise.all([
        db.modules.clear(),
        db.nodes.clear(),
        db.edges.clear(),
        db.flashcards.clear(),
        db.quizzes.clear(),
        db.studyLogs.clear(),
        db.moduleNotes.clear(),
        db.quickCaptures.clear(),
        db.tutorMessages.clear(),
        db.podcastScripts.clear(),
      ]);

      if (modules.length > 0) await db.modules.bulkPut(modules);
      if (nodes.length > 0) await db.nodes.bulkPut(nodes);
      if (edges.length > 0) await db.edges.bulkPut(edges);
      if (flashcards.length > 0) await db.flashcards.bulkPut(flashcards);
      if (quizzes.length > 0) await db.quizzes.bulkPut(quizzes);
      if (studyLogs.length > 0) await db.studyLogs.bulkPut(studyLogs);
      if (moduleNotes.length > 0) await db.moduleNotes.bulkPut(moduleNotes);
      if (quickCaptures.length > 0)
        await db.quickCaptures.bulkPut(quickCaptures);
      if (tutorMessages.length > 0)
        await db.tutorMessages.bulkPut(tutorMessages);
      if (podcastScripts.length > 0)
        await db.podcastScripts.bulkPut(podcastScripts);
    }
  );

  if (rawSettings && typeof rawSettings === "object") {
    const restored = rawSettings as Partial<
      SettingsConfig & {
        activePreset: PresetId;
        gamification?: GamificationState;
      }
    >;
    useSettingsStore.setState((prev) => ({
      activePreset: restored.activePreset ?? prev.activePreset,
      gamification: restored.gamification
        ? {
            ...prev.gamification,
            ...restored.gamification,
            level: computeLevelFromXp(
              Number(restored.gamification.xp ?? prev.gamification.xp) || 0
            ),
          }
        : prev.gamification,
      learningModes: restored.learningModes
        ? { ...prev.learningModes, ...restored.learningModes }
        : prev.learningModes,
      extraction: restored.extraction
        ? { ...prev.extraction, ...restored.extraction }
        : prev.extraction,
      cognitive: restored.cognitive
        ? { ...prev.cognitive, ...restored.cognitive }
        : prev.cognitive,
      session: restored.session
        ? { ...prev.session, ...restored.session }
        : prev.session,
      appearance: restored.appearance
        ? { ...prev.appearance, ...restored.appearance }
        : prev.appearance,
    }));
  }

  return {
    modules: modules.length,
    nodes: nodes.length,
    edges: edges.length,
    flashcards: flashcards.length,
    quizzes: quizzes.length,
    studyLogs: studyLogs.length,
  };
}

export async function resetAllAlbetLearnData(): Promise<void> {
  await db.open();
  await db.transaction(
    "rw",
    [
      db.modules,
      db.nodes,
      db.edges,
      db.flashcards,
      db.quizzes,
      db.studyLogs,
      db.moduleNotes,
      db.quickCaptures,
      db.tutorMessages,
      db.podcastScripts,
    ],
    async () => {
      await Promise.all([
        db.modules.clear(),
        db.nodes.clear(),
        db.edges.clear(),
        db.flashcards.clear(),
        db.quizzes.clear(),
        db.studyLogs.clear(),
        db.moduleNotes.clear(),
        db.quickCaptures.clear(),
        db.tutorMessages.clear(),
        db.podcastScripts.clear(),
      ]);
    }
  );

  // Stamp local timestamp so cloud sync does not immediately resurrect cleared data
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        "albetlearn-local-updated-at-v1",
        String(Date.now())
      );
    } catch {
      // Ignore storage quota restrictions
    }
  }
}
