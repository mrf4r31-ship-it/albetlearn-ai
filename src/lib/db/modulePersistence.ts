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
 * Computes Adventure Archipelago coordinates for DAG nodes so React Flow (@xyflow/react)
 * renders a balanced, readable world-map instead of a skinny single-column skyscraper.
 * Deep linear chains are automatically arranged into a clean winding 3-column archipelago route.
 */
export function computeArchipelagoLayout(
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
  const topoOrder: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }

  while (queue.length > 0) {
    const current = queue.shift()!;
    topoOrder.push(current);
    const currLvl = level.get(current) ?? 0;
    for (const next of children.get(current) ?? []) {
      level.set(next, Math.max(level.get(next) ?? 0, currLvl + 1));
      const remaining = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, remaining);
      if (remaining === 0) queue.push(next);
    }
  }

  // Append any unvisited nodes (e.g. disconnected / cyclic legacy edges)
  const visitedSet = new Set(topoOrder);
  for (const id of nodeIds) {
    if (!visitedSet.has(id)) topoOrder.push(id);
  }

  const byLevel = new Map<number, string[]>();
  let maxLevel = 0;
  for (const id of topoOrder) {
    const lvl = level.get(id) ?? 0;
    maxLevel = Math.max(maxLevel, lvl);
    const list = byLevel.get(lvl) ?? [];
    list.push(id);
    byLevel.set(lvl, list);
  }

  const positions: Record<string, { x: number; y: number }> = {};
  const xGap = 310;
  const yGap = 185;
  const avgPerLevel = nodeIds.length / Math.max(1, byLevel.size);

  // If the DAG is a skinny vertical chain (e.g., 6+ levels with <1.6 nodes/level),
  // arrange it into a readable winding Archipelago route (3 islands per row, snake order).
  if (nodeIds.length >= 6 && maxLevel >= 5 && avgPerLevel < 1.65) {
    const cols = nodeIds.length >= 10 ? 4 : 3;
    topoOrder.forEach((id, idx) => {
      const row = Math.floor(idx / cols);
      const colInRow = idx % cols;
      const effectiveCol = row % 2 === 1 ? cols - 1 - colInRow : colInRow;
      const rowCount = Math.min(cols, topoOrder.length - row * cols);
      const totalWidth = (rowCount - 1) * xGap;
      const centeredOffset =
        row % 2 === 1 && rowCount < cols
          ? (cols - rowCount) * xGap
          : 0;
      positions[id] = {
        x: Math.round(effectiveCol * xGap - centeredOffset - totalWidth / 2),
        y: row * yGap,
      };
    });
    return positions;
  }

  // Otherwise use balanced topological tiers (wrapping wide rows cleanly to max 4 per row)
  let currentY = 0;
  const sortedLevels = Array.from(byLevel.keys()).sort((a, b) => a - b);
  for (const lvl of sortedLevels) {
    const ids = byLevel.get(lvl) ?? [];
    const maxPerRow = 4;
    for (let start = 0; start < ids.length; start += maxPerRow) {
      const slice = ids.slice(start, start + maxPerRow);
      const totalWidth = (slice.length - 1) * xGap;
      slice.forEach((id, idx) => {
        positions[id] = {
          x: Math.round(idx * xGap - totalWidth / 2),
          y: currentY,
        };
      });
      currentY += yGap;
    }
  }

  return positions;
}

const computeDagLayout = computeArchipelagoLayout;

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
    archived?: boolean;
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
  if (typeof patch.archived === "boolean") {
    cleanPatch.archived = patch.archived;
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

  // Stamp local timestamp so subsequent cloud sync propagates the deletion instead of resurrecting it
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

/**
 * Multi-Source Module Merge: appends newly extracted nodes, edges, flashcards,
 * quizzes, and sourceText into an existing StudyModule without wiping user progress.
 */
export async function appendSourceToModuleInDb(
  targetModuleId: string,
  rawOutput: ModuleOutput,
  options: SaveModuleOptions
): Promise<StudyModule> {
  const existing = await db.modules.get(targetModuleId);
  if (!existing) {
    return saveModuleOutputToDb(rawOutput, options);
  }

  const output = sanitizeModuleOutput(rawOutput);
  const now = Date.now();
  const batchTag = `src${now.toString(36).slice(-5)}`;
  const scopedNodeId = (localId: string) =>
    `${targetModuleId}__${batchTag}_${localId}`;

  const existingNodes = await db.nodes
    .where("moduleId")
    .equals(targetModuleId)
    .toArray();
  const maxY = existingNodes.reduce(
    (acc, n) => Math.max(acc, n.position?.y ?? 0),
    0
  );
  const yOffset = existingNodes.length > 0 ? maxY + 210 : 0;

  const incomingCount = new Map<string, number>();
  for (const node of output.nodes) incomingCount.set(node.id, 0);
  for (const edge of output.edges) {
    incomingCount.set(edge.target, (incomingCount.get(edge.target) ?? 0) + 1);
  }

  const layout = computeDagLayout(
    output.nodes.map((n) => n.id),
    output.edges
  );

  const newNodes: ConceptNode[] = output.nodes.map((n) => {
    const difficulty = Math.min(5, Math.max(1, Math.round(n.examWeight))) as
      | 1
      | 2
      | 3
      | 4
      | 5;
    const isRoot = (incomingCount.get(n.id) ?? 0) === 0;
    const pos = layout[n.id] ?? { x: 0, y: 0 };
    return {
      id: scopedNodeId(n.id),
      moduleId: targetModuleId,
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
      position: { x: pos.x, y: pos.y + yOffset },
      createdAt: now,
      updatedAt: now,
    };
  });

  const newEdges: ConceptEdge[] = output.edges.map((e, idx) => ({
    id: `${targetModuleId}__${batchTag}_edge-${idx + 1}`,
    moduleId: targetModuleId,
    sourceNodeId: scopedNodeId(e.source),
    targetNodeId: scopedNodeId(e.target),
    relation: "prerequisite",
    weight: e.fireWeight,
    createdAt: now,
  }));

  const emptyCardDate = new Date(now);
  const newFlashcards: Flashcard[] = output.flashcards.map((c, idx) => {
    const empty = createEmptyCard(emptyCardDate);
    return {
      id: `${targetModuleId}__${batchTag}_${c.id || `card-${idx + 1}`}`,
      moduleId: targetModuleId,
      nodeId: scopedNodeId(c.nodeId),
      front: c.front,
      back: c.back,
      hint: c.hint || undefined,
      tags: options.sourceName ? [options.sourceName.slice(0, 28)] : [],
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

  const newQuizzes: QuizItem[] = output.quizzes.map((q, idx) => ({
    id: `${targetModuleId}__${batchTag}_${q.id || `quiz-${idx + 1}`}`,
    moduleId: targetModuleId,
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

  const sourceHeader = `\n\n--- [Sumber Tambahan: ${options.sourceName || output.title}] ---\n\n`;
  const combinedSourceText = (
    (existing.sourceText ?? "") +
    sourceHeader +
    (options.sourceText ?? output.summary)
  ).slice(0, 120000);

  const combinedSourceName = existing.sourceName
    ? `${existing.sourceName} + ${options.sourceName || output.title}`.slice(0, 120)
    : options.sourceName || output.title;

  const updatedModule: StudyModule = {
    ...existing,
    sourceName: combinedSourceName,
    sourceText: combinedSourceText,
    cramSummary: [existing.cramSummary, output.cramSummary]
      .filter((s): s is string => Boolean(s && s.trim()))
      .join("\n\n")
      .slice(0, 6000),
    mnemonics: (() => {
      const merged = [...(existing.mnemonics ?? []), ...(output.mnemonics ?? [])];
      const seen = new Set<string>();
      return merged
        .filter((item) => {
          const key = (item?.concept ?? "").trim().toLowerCase();
          if (!key || seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .slice(0, 10);
    })(),
    rawContentLength: (existing.rawContentLength ?? 0) + options.rawContentLength,
    nodeCount: existing.nodeCount + newNodes.length,
    flashcardCount: existing.flashcardCount + newFlashcards.length,
    quizCount: existing.quizCount + newQuizzes.length,
    updatedAt: now,
  };

  await db.transaction(
    "rw",
    [db.modules, db.nodes, db.edges, db.flashcards, db.quizzes],
    async () => {
      await db.modules.put(updatedModule);
      if (newNodes.length > 0) await db.nodes.bulkPut(newNodes);
      if (newEdges.length > 0) await db.edges.bulkPut(newEdges);
      if (newFlashcards.length > 0) await db.flashcards.bulkPut(newFlashcards);
      if (newQuizzes.length > 0) await db.quizzes.bulkPut(newQuizzes);
    }
  );

  return updatedModule;
}

/**
 * Merges an entire existing duplicate StudyModule (`sourceModuleId`) into
 * `targetModuleId`, preserving user progress, nodes, flashcards, quizzes,
 * logs, and source text, then removes the duplicate module cleanly.
 */
export async function mergeModulesInDb(
  targetModuleId: string,
  sourceModuleId: string
): Promise<StudyModule | null> {
  if (targetModuleId === sourceModuleId) {
    return (await db.modules.get(targetModuleId)) ?? null;
  }

  const [target, source] = await Promise.all([
    db.modules.get(targetModuleId),
    db.modules.get(sourceModuleId),
  ]);
  if (!target || !source) return target ?? null;

  const now = Date.now();
  const [
    targetNodes,
    sourceNodes,
    sourceEdges,
    sourceCards,
    sourceQuizzes,
    sourceLogs,
    sourceCaptures,
    sourceMessages,
  ] = await Promise.all([
    db.nodes.where("moduleId").equals(targetModuleId).toArray(),
    db.nodes.where("moduleId").equals(sourceModuleId).toArray(),
    db.edges.where("moduleId").equals(sourceModuleId).toArray(),
    db.flashcards.where("moduleId").equals(sourceModuleId).toArray(),
    db.quizzes.where("moduleId").equals(sourceModuleId).toArray(),
    db.studyLogs.where("moduleId").equals(sourceModuleId).toArray(),
    db.quickCaptures.where("moduleId").equals(sourceModuleId).toArray(),
    db.tutorMessages.where("moduleId").equals(sourceModuleId).toArray(),
  ]);

  const maxY = targetNodes.reduce(
    (acc, n) => Math.max(acc, n.position?.y ?? 0),
    0
  );
  const yOffset = targetNodes.length > 0 ? maxY + 210 : 0;

  const movedNodes: ConceptNode[] = sourceNodes.map((n) => ({
    ...n,
    moduleId: targetModuleId,
    position: n.position
      ? { x: n.position.x, y: n.position.y + yOffset }
      : { x: 0, y: yOffset },
    updatedAt: now,
  }));

  const movedEdges: ConceptEdge[] = sourceEdges.map((e) => ({
    ...e,
    moduleId: targetModuleId,
  }));

  const movedCards: Flashcard[] = sourceCards.map((c) => ({
    ...c,
    moduleId: targetModuleId,
    updatedAt: now,
  }));

  const movedQuizzes: QuizItem[] = sourceQuizzes.map((q) => ({
    ...q,
    moduleId: targetModuleId,
    updatedAt: now,
  }));

  const movedLogs = sourceLogs.map((l) => ({
    ...l,
    moduleId: targetModuleId,
  }));

  const movedCaptures = sourceCaptures.map((c) => ({
    ...c,
    moduleId: targetModuleId,
  }));

  const movedMessages = sourceMessages.map((m) => ({
    ...m,
    moduleId: targetModuleId,
  }));

  const combinedSourceText = [
    target.sourceText,
    source.sourceText
      ? `\n\n--- [Digabung dari: ${source.title}] ---\n\n${source.sourceText}`
      : "",
  ]
    .filter(Boolean)
    .join("")
    .slice(0, 120000);

  const combinedSourceName = target.sourceName
    ? `${target.sourceName} + ${source.sourceName || source.title}`.slice(0, 120)
    : source.sourceName || source.title;

  const updatedTarget: StudyModule = {
    ...target,
    sourceName: combinedSourceName,
    sourceText: combinedSourceText || target.sourceText,
    cramSummary: [target.cramSummary, source.cramSummary]
      .filter((s): s is string => Boolean(s && s.trim()))
      .join("\n\n")
      .slice(0, 6000),
    rawContentLength: (target.rawContentLength ?? 0) + (source.rawContentLength ?? 0),
    nodeCount: target.nodeCount + movedNodes.length,
    flashcardCount: target.flashcardCount + movedCards.length,
    quizCount: target.quizCount + movedQuizzes.length,
    updatedAt: now,
  };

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
      await db.modules.put(updatedTarget);
      if (movedNodes.length > 0) await db.nodes.bulkPut(movedNodes);
      if (movedEdges.length > 0) await db.edges.bulkPut(movedEdges);
      if (movedCards.length > 0) await db.flashcards.bulkPut(movedCards);
      if (movedQuizzes.length > 0) await db.quizzes.bulkPut(movedQuizzes);
      if (movedLogs.length > 0) await db.studyLogs.bulkPut(movedLogs);
      if (movedCaptures.length > 0) await db.quickCaptures.bulkPut(movedCaptures);
      if (movedMessages.length > 0) await db.tutorMessages.bulkPut(movedMessages);

      await Promise.all([
        db.modules.delete(sourceModuleId),
        db.moduleNotes.where("moduleId").equals(sourceModuleId).delete(),
        db.podcastScripts.where("moduleId").equals(sourceModuleId).delete(),
      ]);
    }
  );

  return updatedTarget;
}
