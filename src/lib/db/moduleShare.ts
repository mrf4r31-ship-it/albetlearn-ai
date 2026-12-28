"use client";

import { z } from "zod";
import { createEmptyCard } from "ts-fsrs";
import {
  db,
  type ConceptEdge,
  type ConceptNode,
  type Flashcard,
  type ModuleNote,
  type PodcastScript,
  type QuizItem,
  type StudyModule,
} from "@/lib/db/dexie";

const SharedModulePackSchema = z.object({
  app: z.literal("AlbetLearn.ai"),
  kind: z.literal("module_share_pack"),
  version: z.number().int().min(1),
  exportedAt: z.string(),
  module: z.object({
    title: z.string().min(1),
    summary: z.string(),
    cramSummary: z.string().optional(),
    mnemonics: z
      .array(
        z.object({
          concept: z.string(),
          mnemonic: z.string(),
          explanation: z.string(),
        })
      )
      .optional(),
    sourceType: z.enum(["pdf", "docx", "pptx", "txt", "md", "text", "image"]),
    sourceName: z.string().optional(),
    sourceText: z.string().optional(),
    folder: z.string().optional(),
    subjectDomain: z
      .enum([
        "auto",
        "stem",
        "programming",
        "conceptual",
        "language",
        "humanities",
      ])
      .optional(),
    language: z.enum(["id", "en", "bilingual"]),
    depth: z.enum(["ringkas", "seimbang", "mendalam"]),
    rawContentLength: z.number().nonnegative(),
  }),
  nodes: z.array(
    z.object({
      localId: z.string().min(1),
      title: z.string().min(1),
      summary: z.string(),
      microLesson: z.string().optional(),
      workedExample: z.string().optional(),
      examWeight: z.number().min(1).max(5).optional(),
      keyPoints: z.array(z.string()),
      difficulty: z.union([
        z.literal(1),
        z.literal(2),
        z.literal(3),
        z.literal(4),
        z.literal(5),
      ]),
      position: z.object({ x: z.number(), y: z.number() }).optional(),
    })
  ),
  edges: z.array(
    z.object({
      sourceLocalId: z.string().min(1),
      targetLocalId: z.string().min(1),
      relation: z.enum(["prerequisite", "related", "builds_on"]),
      weight: z.number().min(0).max(1),
    })
  ),
  flashcards: z.array(
    z.object({
      nodeLocalId: z.string().min(1),
      front: z.string().min(1),
      back: z.string().min(1),
      hint: z.string().optional(),
      tags: z.array(z.string()),
    })
  ),
  quizzes: z.array(
    z.object({
      nodeLocalId: z.string().min(1),
      format: z.enum(["pilihan_ganda", "esai", "benar_salah", "studi_kasus"]),
      question: z.string().min(1),
      options: z.array(z.string()).optional(),
      correctAnswer: z.string().min(1),
      explanation: z.string(),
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
    })
  ),
  noteContent: z.string().optional(),
  podcast: z
    .object({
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
    })
    .optional(),
});

/**
 * Exports a single StudyModule (stripped of personal progress/history so classmates
 * start fresh) as a lightweight `.albetlearn.json` file.
 */
export async function exportSingleModulePack(moduleId: string): Promise<{
  filename: string;
}> {
  await db.open();
  const mod = await db.modules.get(moduleId);
  if (!mod) throw new Error("Modul tidak ditemukan.");

  const [nodes, edges, flashcards, quizzes, note, podcast] = await Promise.all([
    db.nodes.where("moduleId").equals(moduleId).toArray(),
    db.edges.where("moduleId").equals(moduleId).toArray(),
    db.flashcards.where("moduleId").equals(moduleId).toArray(),
    db.quizzes.where("moduleId").equals(moduleId).toArray(),
    db.moduleNotes.get(`${moduleId}__note`),
    db.podcastScripts.get(`${moduleId}__podcast`),
  ]);

  const idToLocal = new Map<string, string>();
  nodes.forEach((n, idx) => idToLocal.set(n.id, `n${idx + 1}`));
  const fallbackLocal = idToLocal.get(nodes[0]?.id ?? "") ?? "n1";

  const payload: z.infer<typeof SharedModulePackSchema> = {
    app: "AlbetLearn.ai",
    kind: "module_share_pack",
    version: 1,
    exportedAt: new Date().toISOString(),
    module: {
      title: mod.title,
      summary: mod.summary,
      cramSummary: mod.cramSummary,
      mnemonics: mod.mnemonics,
      sourceType: mod.sourceType,
      sourceName: mod.sourceName,
      sourceText: mod.sourceText,
      folder: mod.folder,
      subjectDomain: mod.subjectDomain,
      language: mod.language,
      depth: mod.depth,
      rawContentLength: mod.rawContentLength,
    },
    nodes: nodes.map((n) => ({
      localId: idToLocal.get(n.id) ?? fallbackLocal,
      title: n.title,
      summary: n.summary,
      microLesson: n.microLesson,
      workedExample: n.workedExample,
      examWeight: n.examWeight,
      keyPoints: n.keyPoints,
      difficulty: n.difficulty,
      position: n.position,
    })),
    edges: edges
      .filter(
        (e) =>
          idToLocal.has(e.sourceNodeId) && idToLocal.has(e.targetNodeId)
      )
      .map((e) => ({
        sourceLocalId: idToLocal.get(e.sourceNodeId)!,
        targetLocalId: idToLocal.get(e.targetNodeId)!,
        relation: e.relation,
        weight: e.weight,
      })),
    flashcards: flashcards.map((c) => ({
      nodeLocalId: idToLocal.get(c.nodeId) ?? fallbackLocal,
      front: c.front,
      back: c.back,
      hint: c.hint,
      tags: c.tags,
    })),
    quizzes: quizzes.map((q) => ({
      nodeLocalId: idToLocal.get(q.nodeId) ?? fallbackLocal,
      format: q.format,
      question: q.question,
      options: q.options,
      correctAnswer: q.correctAnswer,
      explanation: q.explanation,
      difficulty: q.difficulty,
    })),
    noteContent: note?.content,
    podcast: podcast
      ? {
          title: podcast.title,
          estimatedMinutes: podcast.estimatedMinutes,
          segments: podcast.segments,
        }
      : undefined,
  };

  const slug = mod.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 36);
  const filename = `${slug || "modul"}.albetlearn.json`;

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { filename };
}

/**
 * Imports a `.albetlearn.json` shared module pack cleanly into AlbetLearnDB
 * with fresh IDs and fresh FSRS scheduling so there are zero collisions.
 */
export async function importSingleModulePack(
  rawJsonText: string,
  masteryGating = true
): Promise<StudyModule> {
  let raw: unknown;
  try {
    raw = JSON.parse(rawJsonText);
  } catch {
    throw new Error("File modul tidak valid (bukan format JSON yang benar).");
  }

  const parsed = SharedModulePackSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      "Format file modul bagikan tidak dikenali. Pastikan file berakhiran .albetlearn.json dari AlbetLearn.ai."
    );
  }

  const pack = parsed.data;
  const now = Date.now();
  const moduleId =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? `mod_${crypto.randomUUID()}`
      : `mod_${now}_${Math.random().toString(36).slice(2, 8)}`;

  const scopeNode = (localId: string) => `${moduleId}__${localId}`;
  const incomingCount = new Map<string, number>();
  for (const n of pack.nodes) incomingCount.set(n.localId, 0);
  for (const e of pack.edges) {
    incomingCount.set(
      e.targetLocalId,
      (incomingCount.get(e.targetLocalId) ?? 0) + 1
    );
  }

  const studyModule: StudyModule = {
    id: moduleId,
    title: pack.module.title,
    summary: pack.module.summary,
    cramSummary: pack.module.cramSummary,
    mnemonics: pack.module.mnemonics,
    sourceType: pack.module.sourceType,
    sourceName: pack.module.sourceName ?? "Modul Bagikan Teman",
    sourceText: pack.module.sourceText,
    folder: pack.module.folder,
    subjectDomain: pack.module.subjectDomain ?? "conceptual",
    aiProvider: "shared-pack",
    language: pack.module.language,
    depth: pack.module.depth,
    rawContentLength: pack.module.rawContentLength,
    nodeCount: pack.nodes.length,
    flashcardCount: pack.flashcards.length,
    quizCount: pack.quizzes.length,
    createdAt: now,
    updatedAt: now,
  };

  const nodes: ConceptNode[] = pack.nodes.map((n) => ({
    id: scopeNode(n.localId),
    moduleId,
    title: n.title,
    summary: n.summary,
    microLesson: n.microLesson,
    workedExample: n.workedExample,
    examWeight: n.examWeight,
    keyPoints: n.keyPoints,
    difficulty: n.difficulty,
    masteryScore: 0,
    unlocked: masteryGating ? (incomingCount.get(n.localId) ?? 0) === 0 : true,
    fireCredit: 0,
    position: n.position,
    createdAt: now,
    updatedAt: now,
  }));

  const edges: ConceptEdge[] = pack.edges.map((e, idx) => ({
    id: `${moduleId}__edge-${idx + 1}`,
    moduleId,
    sourceNodeId: scopeNode(e.sourceLocalId),
    targetNodeId: scopeNode(e.targetLocalId),
    relation: e.relation,
    weight: e.weight,
    createdAt: now,
  }));

  const emptyDate = new Date(now);
  const flashcards: Flashcard[] = pack.flashcards.map((c, idx) => {
    const empty = createEmptyCard(emptyDate);
    return {
      id: `${moduleId}__card-${idx + 1}`,
      moduleId,
      nodeId: scopeNode(c.nodeLocalId),
      front: c.front,
      back: c.back,
      hint: c.hint,
      tags: c.tags,
      due: empty.due,
      stability: empty.stability,
      difficulty: empty.difficulty,
      scheduled_days: empty.scheduled_days,
      learning_steps: empty.learning_steps,
      reps: empty.reps,
      lapses: empty.lapses,
      state: empty.state,
      createdAt: now,
      updatedAt: now,
    };
  });

  const quizzes: QuizItem[] = pack.quizzes.map((q, idx) => ({
    id: `${moduleId}__quiz-${idx + 1}`,
    moduleId,
    nodeId: scopeNode(q.nodeLocalId),
    format: q.format,
    question: q.question,
    options: q.options,
    correctAnswer: q.correctAnswer,
    explanation: q.explanation,
    difficulty: q.difficulty,
    attempts: 0,
    correctCount: 0,
    misconceptionCount: 0,
    createdAt: now,
    updatedAt: now,
  }));

  const moduleNote: ModuleNote | null = pack.noteContent
    ? {
        id: `${moduleId}__note`,
        moduleId,
        title: pack.module.title,
        content: pack.noteContent,
        xpClaimed: false,
        createdAt: now,
        updatedAt: now,
      }
    : null;

  const podcastScript: PodcastScript | null = pack.podcast
    ? {
        id: `${moduleId}__podcast`,
        moduleId,
        title: pack.podcast.title,
        estimatedMinutes: pack.podcast.estimatedMinutes,
        segments: pack.podcast.segments,
        engineLabel: "Modul Bagikan",
        createdAt: now,
        updatedAt: now,
      }
    : null;

  await db.transaction(
    "rw",
    [
      db.modules,
      db.nodes,
      db.edges,
      db.flashcards,
      db.quizzes,
      db.moduleNotes,
      db.podcastScripts,
    ],
    async () => {
      await db.modules.put(studyModule);
      if (nodes.length > 0) await db.nodes.bulkPut(nodes);
      if (edges.length > 0) await db.edges.bulkPut(edges);
      if (flashcards.length > 0) await db.flashcards.bulkPut(flashcards);
      if (quizzes.length > 0) await db.quizzes.bulkPut(quizzes);
      if (moduleNote) await db.moduleNotes.put(moduleNote);
      if (podcastScript) await db.podcastScripts.put(podcastScript);
    }
  );

  return studyModule;
}
