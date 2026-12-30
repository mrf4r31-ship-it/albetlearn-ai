import { Dexie, type EntityTable } from "dexie";
import type { Rating, State } from "ts-fsrs";

export type LearningModeId = "graph" | "recall" | "quiz" | "feynman" | "cram";

export type StudyToolTabId =
  | "notes"
  | "source"
  | "capture"
  | "podcast"
  | "blurting";

export type WorkspaceTabId = LearningModeId | StudyToolTabId;

export type ModuleSourceType =
  | "pdf"
  | "docx"
  | "pptx"
  | "txt"
  | "md"
  | "text"
  | "image";

export type ContentLanguage = "id" | "en" | "bilingual";

export type ContentDepth = "ringkas" | "seimbang" | "mendalam";

export type QuizItemFormat =
  | "pilihan_ganda"
  | "esai"
  | "benar_salah"
  | "studi_kasus";

export type QuizDifficulty = "easy" | "medium" | "hard";
export type QuizDifficultySetting = QuizDifficulty | "adaptive";
export type QuizFocusSetting = "all" | "weak";

export function normalizeQuizDifficulty(
  value?: QuizDifficulty | 1 | 2 | 3 | 4 | 5
): QuizDifficulty {
  if (value === "easy" || value === "medium" || value === "hard") {
    return value;
  }
  if (typeof value === "number") {
    if (value <= 2) return "easy";
    if (value >= 4) return "hard";
  }
  return "medium";
}

export type SubjectDomain =
  | "auto"
  | "stem"
  | "programming"
  | "conceptual"
  | "language"
  | "humanities";

export interface ModuleMnemonic {
  concept: string;
  mnemonic: string;
  explanation: string;
}

export interface StudyModule {
  id: string;
  title: string;
  summary: string;
  cramSummary?: string;
  mnemonics?: ModuleMnemonic[];
  sourceType: ModuleSourceType;
  sourceName?: string;
  sourceText?: string;
  storagePath?: string;
  folder?: string;
  pinned?: boolean;
  archived?: boolean;
  examDate?: string;
  subjectDomain?: SubjectDomain;
  aiProvider?: string;
  language: ContentLanguage;
  depth: ContentDepth;
  rawContentLength: number;
  nodeCount: number;
  flashcardCount: number;
  quizCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface ConceptNode {
  id: string;
  moduleId: string;
  title: string;
  summary: string;
  microLesson?: string;
  workedExample?: string;
  personalNotes?: string;
  examWeight?: number;
  keyPoints: string[];
  difficulty: 1 | 2 | 3 | 4 | 5;
  masteryScore: number;
  unlocked: boolean;
  fireCredit: number;
  hasMisconception?: boolean;
  misconceptionCount?: number;
  position?: {
    x: number;
    y: number;
  };
  lastReviewedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface ConceptEdge {
  id: string;
  moduleId: string;
  sourceNodeId: string;
  targetNodeId: string;
  relation: "prerequisite" | "related" | "builds_on";
  weight: number;
  createdAt: number;
}

export interface Flashcard {
  id: string;
  moduleId: string;
  nodeId: string;
  front: string;
  back: string;
  hint?: string;
  tags: string[];
  due: Date;
  stability: number;
  difficulty: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: State;
  last_review?: Date;
  createdAt: number;
  updatedAt: number;
}

export interface QuizItem {
  id: string;
  moduleId: string;
  nodeId: string;
  format: QuizItemFormat;
  question: string;
  options?: string[];
  correctAnswer: string;
  explanation: string;
  rubricCriteria?: string[];
  difficulty?: QuizDifficulty | 1 | 2 | 3 | 4 | 5;
  attempts: number;
  correctCount: number;
  misconceptionCount: number;
  lastMisconception?: string;
  createdAt: number;
  updatedAt: number;
}

export interface StudyLog {
  id: string;
  moduleId: string;
  nodeId?: string;
  itemId?: string;
  mode: LearningModeId;
  isCorrect?: boolean;
  rating?: Rating;
  confidence?: 1 | 2 | 3 | 4 | 5;
  bktBefore?: number;
  bktAfter?: number;
  fireCreditApplied?: number;
  durationMs: number;
  notes?: string;
  createdAt: number;
}

export interface ModuleNote {
  id: string;
  moduleId: string;
  title: string;
  content: string;
  xpClaimed?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface QuickCapture {
  id: string;
  moduleId: string;
  text: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

export interface TutorMessage {
  id: string;
  moduleId: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
}

export interface PodcastDialogueLine {
  id: string;
  speaker: "Host" | "Mentor";
  text: string;
}

export interface PodcastSegment {
  id: string;
  title: string;
  summaryPoints: string[];
  lines: PodcastDialogueLine[];
}

export interface PodcastScript {
  id: string;
  moduleId: string;
  title: string;
  estimatedMinutes: number;
  segments: PodcastSegment[];
  engineLabel?: string;
  createdAt: number;
  updatedAt: number;
}

export interface AlbetLearnBackupPayload {
  schemaVersion: number;
  exportedAt: string;
  app: "AlbetLearn.ai";
  data: {
    modules: StudyModule[];
    nodes: ConceptNode[];
    edges: ConceptEdge[];
    flashcards: Flashcard[];
    quizzes: QuizItem[];
    studyLogs: StudyLog[];
    moduleNotes?: ModuleNote[];
    quickCaptures?: QuickCapture[];
    tutorMessages?: TutorMessage[];
    podcastScripts?: PodcastScript[];
  };
}

export class AlbetLearnDB extends Dexie {
  modules!: EntityTable<StudyModule, "id">;
  nodes!: EntityTable<ConceptNode, "id">;
  edges!: EntityTable<ConceptEdge, "id">;
  flashcards!: EntityTable<Flashcard, "id">;
  quizzes!: EntityTable<QuizItem, "id">;
  studyLogs!: EntityTable<StudyLog, "id">;
  moduleNotes!: EntityTable<ModuleNote, "id">;
  quickCaptures!: EntityTable<QuickCapture, "id">;
  tutorMessages!: EntityTable<TutorMessage, "id">;
  podcastScripts!: EntityTable<PodcastScript, "id">;

  constructor() {
    super("AlbetLearnDB");

    this.version(1).stores({
      modules: "id, title, sourceType, createdAt, updatedAt",
      nodes: "id, moduleId, masteryScore, unlocked, updatedAt",
      edges: "id, moduleId, sourceNodeId, targetNodeId, weight",
      flashcards: "id, moduleId, nodeId, due, state, stability, difficulty",
      quizzes: "id, moduleId, nodeId, format, difficulty, misconceptionCount",
      studyLogs: "id, moduleId, nodeId, mode, rating, confidence, createdAt",
    });

    this.version(2).stores({
      modules: "id, title, sourceType, subjectDomain, createdAt, updatedAt",
      nodes: "id, moduleId, masteryScore, unlocked, updatedAt",
      edges: "id, moduleId, sourceNodeId, targetNodeId, weight",
      flashcards: "id, moduleId, nodeId, due, state, stability, difficulty",
      quizzes: "id, moduleId, nodeId, format, difficulty, misconceptionCount",
      studyLogs: "id, moduleId, nodeId, mode, rating, confidence, createdAt",
    });

    this.version(3).stores({
      modules: "id, title, sourceType, subjectDomain, createdAt, updatedAt",
      nodes: "id, moduleId, masteryScore, unlocked, updatedAt",
      edges: "id, moduleId, sourceNodeId, targetNodeId, weight",
      flashcards: "id, moduleId, nodeId, due, state, stability, difficulty",
      quizzes: "id, moduleId, nodeId, format, difficulty, misconceptionCount",
      studyLogs: "id, moduleId, nodeId, mode, rating, confidence, createdAt",
    });

    this.version(4).stores({
      modules: "id, title, sourceType, subjectDomain, createdAt, updatedAt",
      nodes: "id, moduleId, masteryScore, unlocked, updatedAt",
      edges: "id, moduleId, sourceNodeId, targetNodeId, weight",
      flashcards: "id, moduleId, nodeId, due, state, stability, difficulty",
      quizzes: "id, moduleId, nodeId, format, difficulty, misconceptionCount",
      studyLogs: "id, moduleId, nodeId, mode, rating, confidence, createdAt",
      moduleNotes: "id, moduleId, updatedAt",
      quickCaptures: "id, moduleId, createdAt, updatedAt",
      tutorMessages: "id, moduleId, createdAt",
    });

    this.version(5).stores({
      modules: "id, title, sourceType, subjectDomain, createdAt, updatedAt",
      nodes: "id, moduleId, masteryScore, unlocked, updatedAt",
      edges: "id, moduleId, sourceNodeId, targetNodeId, weight",
      flashcards: "id, moduleId, nodeId, due, state, stability, difficulty",
      quizzes: "id, moduleId, nodeId, format, difficulty, misconceptionCount",
      studyLogs: "id, moduleId, nodeId, mode, rating, confidence, createdAt",
      moduleNotes: "id, moduleId, updatedAt",
      quickCaptures: "id, moduleId, createdAt, updatedAt",
      tutorMessages: "id, moduleId, createdAt",
      podcastScripts: "id, moduleId, updatedAt",
    });
  }
}

export const db = new AlbetLearnDB();

export function getBackupFilename(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `albetlearn-backup-${year}-${month}-${day}.json`;
}
