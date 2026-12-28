import { createEmptyCard } from "ts-fsrs";
import {
  db,
  type ConceptEdge,
  type ConceptNode,
  type ContentDepth,
  type ContentLanguage,
  type Flashcard,
  type ModuleSourceType,
  type QuizItem,
  type StudyModule,
  type SubjectDomain,
} from "@/lib/db/dexie";
import { sanitizeModuleOutput, type ModuleOutput } from "@/lib/ai/schemas";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export interface SaveModuleOptions {
  sourceType: ModuleSourceType;
  sourceName?: string;
  sourceText?: string;
  storagePath?: string;
  subjectDomain?: SubjectDomain;
  aiProvider: string;
  language: ContentLanguage;
  depth: ContentDepth;
  rawContentLength: number;
  masteryGating: boolean;
}

/**
 * Computes topological levels for DAG nodes so React Flow (@xyflow/react)
 * receives clean, non-overlapping initial coordinates.
 */
function computeDagLayout(
  nodeIds: string[],
  edges: { source: string; target: string }[]
): Record<string, { x: number; y: number }> {
  const inDegree = new Map<string, number>();
  const children = new Map<string, string[]>();
  const level = new Map<string, number>();

  for (const id of nodeIds) {
    inDegree.set(id, 0);
    children.set(id, []);
    level.set(id, 0);
  }

  for (const edge of edges) {
    if (!inDegree.has(edge.target) || !children.has(edge.source)) continue;
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
    children.get(edge.source)!.push(edge.target);
  }

  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }

  while (queue.length > 0) {
    const current = queue.shift()!;
    const currLvl = level.get(current) ?? 0;
    for (const next of children.get(current) ?? []) {
      level.set(next, Math.max(level.get(next) ?? 0, currLvl + 1));
      const remaining = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, remaining);
      if (remaining === 0) queue.push(next);
    }
  }

  const byLevel = new Map<number, string[]>();
  for (const id of nodeIds) {
    const lvl = level.get(id) ?? 0;
    const list = byLevel.get(lvl) ?? [];
    list.push(id);
    byLevel.set(lvl, list);
  }

  const positions: Record<string, { x: number; y: number }> = {};
  const xGap = 280;
  const yGap = 170;

  for (const [lvl, ids] of byLevel.entries()) {
    const totalWidth = (ids.length - 1) * xGap;
    ids.forEach((id, idx) => {
      positions[id] = {
        x: Math.round(idx * xGap - totalWidth / 2),
        y: lvl * yGap,
      };
    });
  }

  return positions;
}

export async function saveModuleOutputToDb(
  rawOutput: ModuleOutput,
  options: SaveModuleOptions
): Promise<StudyModule> {
  const output = sanitizeModuleOutput(rawOutput);
  const now = Date.now();
  const moduleId =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? `mod_${crypto.randomUUID()}`
      : `mod_${now}_${Math.random().toString(36).slice(2, 8)}`;

  const scopedNodeId = (localId: string) => `${moduleId}__${localId}`;
  const incomingCount = new Map<string, number>();
  for (const node of output.nodes) {
    incomingCount.set(node.id, 0);
  }
  for (const edge of output.edges) {
    incomingCount.set(edge.target, (incomingCount.get(edge.target) ?? 0) + 1);
  }

  const layout = computeDagLayout(
    output.nodes.map((n) => n.id),
    output.edges
  );

  const studyModule: StudyModule = {
    id: moduleId,
    title: output.title,
    summary: output.summary,
    cramSummary: output.cramSummary,
    mnemonics: output.mnemonics,
    sourceType: options.sourceType,
    sourceName: options.sourceName,
    sourceText: options.sourceText?.slice(0, 60000),
    storagePath: options.storagePath,
    subjectDomain: options.subjectDomain ?? "conceptual",
    aiProvider: options.aiProvider,
    language: options.language,
    depth: options.depth,
    rawContentLength: options.rawContentLength,
    nodeCount: output.nodes.length,
    flashcardCount: output.flashcards.length,
    quizCount: output.quizzes.length,
    createdAt: now,
    updatedAt: now,
  };

  const nodes: ConceptNode[] = output.nodes.map((n) => {
    const difficulty = Math.min(5, Math.max(1, Math.round(n.examWeight))) as
      | 1
      | 2
      | 3
      | 4
      | 5;
    const isRoot = (incomingCount.get(n.id) ?? 0) === 0;
    return {
      id: scopedNodeId(n.id),
      moduleId,
      title: n.title,
      summary: n.microLesson,
      microLesson: n.microLesson,
      workedExample: n.workedExample,
      examWeight: n.examWeight,
      keyPoints: [n.workedExample],
      difficulty,
      masteryScore: 0,
      unlocked: options.masteryGating ? isRoot : true,
      fireCredit: 0,
      position: layout[n.id],
      createdAt: now,
      updatedAt: now,
    };
  });

  const edges: ConceptEdge[] = output.edges.map((e, idx) => ({
    id: `${moduleId}__edge-${idx + 1}`,
    moduleId,
    sourceNodeId: scopedNodeId(e.source),
    targetNodeId: scopedNodeId(e.target),
    relation: "prerequisite",
    weight: e.fireWeight,
    createdAt: now,
  }));

  const emptyCardDate = new Date(now);
  const flashcards: Flashcard[] = output.flashcards.map((c, idx) => {
    const empty = createEmptyCard(emptyCardDate);
    return {
      id: `${moduleId}__${c.id || `card-${idx + 1}`}`,
      moduleId,
      nodeId: scopedNodeId(c.nodeId),
      front: c.front,
      back: c.back,
      hint: c.hint || undefined,
      tags: [],
      due: empty.due,
      stability: empty.stability,
      difficulty: empty.difficulty,
      scheduled_days: empty.scheduled_days,
      learning_steps: empty.learning_steps,
      reps: empty.reps,
      lapses: empty.lapses,
      state: empty.state,
      last_review: empty.last_review,
      createdAt: now,
      updatedAt: now,
    };
  });

  const quizzes: QuizItem[] = output.quizzes.map((q, idx) => ({
    id: `${moduleId}__${q.id || `quiz-${idx + 1}`}`,
    moduleId,
    nodeId: scopedNodeId(q.nodeId),
    format: q.type,
    question: q.question,
    options: q.options.length > 0 ? q.options : undefined,
    correctAnswer: q.correctAnswer,
    explanation: q.explanation,
    difficulty: q.difficulty ?? "medium",
    attempts: 0,
    correctCount: 0,
    misconceptionCount: 0,
    createdAt: now,
    updatedAt: now,
  }));

  await db.transaction(
    "rw",
    [db.modules, db.nodes, db.edges, db.flashcards, db.quizzes],
    async () => {
      await db.modules.put(studyModule);
      if (nodes.length > 0) await db.nodes.bulkPut(nodes);
      if (edges.length > 0) await db.edges.bulkPut(edges);
      if (flashcards.length > 0) await db.flashcards.bulkPut(flashcards);
      if (quizzes.length > 0) await db.quizzes.bulkPut(quizzes);
    }
  );

  return studyModule;
}

export async function updateModuleMetadata(
  moduleId: string,
  patch: {
    title?: string;
    folder?: string;
    pinned?: boolean;
    examDate?: string;
  }
): Promise<void> {
  const existing = await db.modules.get(moduleId);
  if (!existing) return;

  const cleanPatch: Partial<StudyModule> = {
    updatedAt: Date.now(),
  };

  if (typeof patch.title === "string" && patch.title.trim().length > 0) {
    cleanPatch.title = patch.title.trim();
  }
  if (typeof patch.folder === "string") {
    cleanPatch.folder = patch.folder.trim() || undefined;
  }
  if (typeof patch.pinned === "boolean") {
    cleanPatch.pinned = patch.pinned;
  }
  if (typeof patch.examDate === "string") {
    cleanPatch.examDate = patch.examDate.trim() || undefined;
  }

  await db.modules.update(moduleId, cleanPatch);
}

export async function deleteModuleCascade(moduleId: string): Promise<void> {
  const existing = await db.modules.get(moduleId);
  const storagePath = existing?.storagePath;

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
        db.modules.delete(moduleId),
        db.nodes.where("moduleId").equals(moduleId).delete(),
        db.edges.where("moduleId").equals(moduleId).delete(),
        db.flashcards.where("moduleId").equals(moduleId).delete(),
        db.quizzes.where("moduleId").equals(moduleId).delete(),
        db.studyLogs.where("moduleId").equals(moduleId).delete(),
        db.moduleNotes.where("moduleId").equals(moduleId).delete(),
        db.quickCaptures.where("moduleId").equals(moduleId).delete(),
        db.tutorMessages.where("moduleId").equals(moduleId).delete(),
        db.podcastScripts.where("moduleId").equals(moduleId).delete(),
      ]);
    }
  );

  // Best-effort remove cloud archive in Supabase Storage if present
  if (storagePath && typeof window !== "undefined") {
    try {
      const supabase = createSupabaseBrowserClient();
      if (supabase) {
        void supabase.storage.from("module-files").remove([storagePath]);
      }
    } catch {
      // Ignore offline/cloud cleanup errors; local module is already removed
    }
  }
}
