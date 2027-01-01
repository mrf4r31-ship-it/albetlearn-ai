import { z } from "zod";

export const ModuleNodeSchema = z.object({
  id: z
    .string()
    .min(1)
    .describe(
      "ID unik singkat untuk node konsep dalam modul ini (contoh: 'node-1', 'node-2')."
    ),
  title: z
    .string()
    .min(1)
    .describe("Judul konsep yang ringkas, jelas, dan mudah dipindai."),
  microLesson: z
    .string()
    .min(1)
    .describe(
      "Penjelasan inti konsep (micro-lesson) yang padat, terstruktur, dan langsung ke poin utama sesuai kedalaman materi."
    ),
  workedExample: z
    .string()
    .min(1)
    .describe(
      "Contoh konkret langkah demi langkah atau studi kasus penerapan konsep agar mudah dipahami."
    ),
  examWeight: z
    .number()
    .optional()
    .default(3)
    .describe(
      "Bobot kepentingan konsep dalam ujian dari 1 (dasar/pendukung) hingga 5 (sangat krusial/sering keluar)."
    ),
  mastery: z
    .number()
    .optional()
    .default(0)
    .describe(
      "Skor penguasaan awal konsep dalam skala 0 sampai 1. Selalu isi dengan angka 0."
    ),
});

export const ModuleEdgeSchema = z.object({
  source: z
    .string()
    .min(1)
    .describe(
      "ID node prasyarat (fondasi) yang harus dipahami terlebih dahulu."
    ),
  target: z
    .string()
    .min(1)
    .describe(
      "ID node lanjutan yang bergantung pada node source. Tidak boleh membentuk siklus (harus DAG murni)."
    ),
  fireWeight: z
    .number()
    .optional()
    .default(0.35)
    .describe(
      "Bobot kredit Fractional Implicit Repetition (FIRe) antara 0.1 sampai 1.0 yang mengalir dari target ke source."
    ),
});

export const ModuleFlashcardSchema = z.object({
  id: z
    .string()
    .min(1)
    .describe("ID unik flashcard (contoh: 'card-1', 'card-2')."),
  nodeId: z
    .string()
    .min(1)
    .describe("ID node konsep terkait yang ada di array nodes."),
  front: z
    .string()
    .min(1)
    .describe(
      "Pertanyaan pemicu active recall di sisi depan kartu yang spesifik dan atomik."
    ),
  back: z
    .string()
    .min(1)
    .describe("Jawaban ringkas, akurat, dan mudah diverifikasi di sisi belakang."),
  hint: z
    .string()
    .optional()
    .default("")
    .describe(
      "Petunjuk singkat (cue) untuk membantu mengingat tanpa langsung membocorkan jawaban."
    ),
});

export const QuizDifficultySchema = z.enum(["easy", "medium", "hard"]);

export const ModuleQuizSchema = z.object({
  id: z
    .string()
    .min(1)
    .describe("ID unik soal kuis (contoh: 'quiz-1', 'quiz-2')."),
  nodeId: z
    .string()
    .min(1)
    .describe("ID node konsep yang diuji oleh soal ini."),
  type: z
    .enum(["pilihan_ganda", "esai", "benar_salah", "studi_kasus"])
    .describe(
      "Tipe soal diagnosis: pilihan_ganda, esai, benar_salah, atau studi_kasus."
    ),
  difficulty: QuizDifficultySchema.optional().describe(
    "Tingkat kesulitan soal: 'easy' (C1–C2 definisi/identifikasi), 'medium' (C3 penerapan/analisis standar), atau 'hard' (C4–C6 HOTS multi-langkah/studi kasus)."
  ),
  question: z
    .string()
    .min(1)
    .describe("Teks pertanyaan kuis yang menguji pemahaman dan deteksi miskonsepsi."),
  options: z
    .array(z.string())
    .optional()
    .default([])
    .describe(
      "Daftar 4 pilihan jawaban untuk pilihan_ganda atau 2 pilihan ['Benar', 'Salah'] untuk benar_salah. Kosongkan ([]) untuk esai/studi_kasus."
    ),
  correctAnswer: z
    .string()
    .min(1)
    .describe(
      "Jawaban benar yang persis cocok dengan salah satu options (untuk pilihan_ganda/benar_salah) atau kunci rubrik ringkas (untuk esai/studi_kasus)."
    ),
  explanation: z
    .string()
    .min(1)
    .describe(
      "Pembahasan mendalam mengapa jawaban tersebut benar sekaligus mengoreksi miskonsepsi umum."
    ),
});

export const ModuleMnemonicSchema = z.object({
  concept: z
    .string()
    .min(1)
    .describe("Nama konsep atau urutan materi yang dibantu dihafal."),
  mnemonic: z
    .string()
    .min(1)
    .describe("Akronim, jembatan keledai, atau frasa mnemonik singkat yang melekat."),
  explanation: z
    .string()
    .min(1)
    .describe("Penjabaran singkat arti setiap bagian mnemonik."),
});

export const ModuleOutputSchema = z.object({
  title: z
    .string()
    .min(1)
    .describe("Judul modul pembelajaran yang ringkas, deskriptif, dan jelas."),
  summary: z
    .string()
    .min(1)
    .describe("Ringkasan eksekutif modul dalam 2–4 kalimat padat."),
  nodes: z
    .array(ModuleNodeSchema)
    .min(1)
    .describe(
      "Daftar simpul konsep (Knowledge Graph) yang tersusun dari fondasi hingga konsep lanjutan."
    ),
  edges: z
    .array(ModuleEdgeSchema)
    .describe(
      "Daftar relasi prasyarat berarah tanpa siklus (DAG) dari konsep prasyarat (source) ke konsep lanjutan (target)."
    ),
  flashcards: z
    .array(ModuleFlashcardSchema)
    .describe(
      "Daftar kartu Active Recall FSRS. Boleh kosong jika mode recall & cram keduanya nonaktif."
    ),
  quizzes: z
    .array(ModuleQuizSchema)
    .describe(
      "Daftar soal Interleaved Quiz & Diagnosis. Boleh kosong jika mode quiz nonaktif."
    ),
  cramSummary: z
    .string()
    .min(1)
    .describe(
      "Lembar contekan kilat H-1 (bullet points padat, rumus kunci, jebakan ujian umum)."
    ),
  mnemonics: z
    .array(ModuleMnemonicSchema)
    .describe(
      "Kumpulan jembatan keledai / mnemonik untuk membantu retensi cepat konsep paling rawan tertukar."
    ),
});

export type ModuleOutput = z.infer<typeof ModuleOutputSchema>;

export const IngestSettingsSchema = z.object({
  learningModes: z.object({
    graph: z.boolean(),
    recall: z.boolean(),
    quiz: z.boolean(),
    feynman: z.boolean(),
    cram: z.boolean(),
  }),
  extraction: z.object({
    depth: z.enum(["ringkas", "seimbang", "mendalam"]),
    language: z.enum(["id", "en", "bilingual"]),
    quizFormat: z.enum([
      "pilihan_ganda",
      "benar_salah",
      "esai",
      "studi_kasus",
      "campuran",
    ]),
    tutorStyle: z.enum(["socratic", "langsung", "analogi"]),
    targetNodeCount: z.number().int().min(3).max(30),
    targetCardCount: z.number().int().min(0).max(60),
    targetQuizCount: z.number().int().min(0).max(100).optional(),
  }),
  cognitive: z
    .object({
      masteryGating: z.boolean(),
      fireEnabled: z.boolean(),
      fireCreditWeight: z.number().min(10).max(80),
      bktThreshold: z.number().min(0.5).max(0.95),
      fsrsTargetRetention: z.number().min(0.75).max(0.97),
    })
    .optional(),
  session: z
    .object({
      quizQuestionCount: z.number().int().min(3).max(100).optional(),
      quizDifficulty: z.enum(["easy", "medium", "hard", "adaptive"]).optional(),
      quizFocus: z.enum(["all", "weak"]).optional(),
    })
    .optional(),
});

export type IngestSettings = z.infer<typeof IngestSettingsSchema>;

export const IngestRequestSchema = z
  .object({
    sourceType: z.enum(["pdf", "docx", "pptx", "txt", "md", "text", "image"]),
    sourceName: z.string().optional(),
    textContent: z.string().optional(),
    imageDataUrl: z.string().startsWith("data:image/").optional(),
    imageDataUrls: z.array(z.string().startsWith("data:image/")).max(10).optional(),
    imageMimeType: z.string().optional(),
    pdfDataUrl: z.string().startsWith("data:application/pdf").optional(),
    audioDataUrl: z.string().startsWith("data:audio/").optional(),
    audioMimeType: z.string().optional(),
    pageRangeLabel: z.string().optional(),
    isTopicGenerator: z.boolean().optional(),
    settings: IngestSettingsSchema,
  })
  .refine(
    (data) =>
      (typeof data.textContent === "string" && data.textContent.trim().length >= 20) ||
      (typeof data.imageDataUrl === "string" && data.imageDataUrl.startsWith("data:image/")) ||
      (Array.isArray(data.imageDataUrls) && data.imageDataUrls.length > 0) ||
      (typeof data.pdfDataUrl === "string" && data.pdfDataUrl.startsWith("data:application/pdf")) ||
      (typeof data.audioDataUrl === "string" && data.audioDataUrl.startsWith("data:audio/")),
    {
      message:
        "Masukkan minimal 20 karakter teks materi atau unggah dokumen PDF, gambar, atau rekaman audio yang valid.",
    }
  );

export type IngestRequest = z.infer<typeof IngestRequestSchema>;

/**
 * Normalizes AI output and guarantees:
 * 1. Every node has mastery = 0
 * 2. Every edge connects valid distinct nodes and forms a strict cycle-free DAG
 * 3. Every flashcard/quiz points to an existing nodeId
 */
const RAW_PAGE_TAG_RE = /\[(?:halaman|page|slide|hal\.?)\s*\d+(?:\s*[-–]\s*\d+)?\]\s*/gi;

function stripPageTags(text: string): string {
  return text.replace(RAW_PAGE_TAG_RE, " ").replace(/\s{2,}/g, " ").trim();
}

export function sanitizeModuleOutput(raw: ModuleOutput): ModuleOutput {
  const seenNodeIds = new Set<string>();
  const seenNodeTitles = new Map<string, number>();
  const nodes = raw.nodes.map((node, index) => {
    let id = node.id.trim() || `node-${index + 1}`;
    if (seenNodeIds.has(id)) {
      id = `${id}-${index + 1}`;
    }
    seenNodeIds.add(id);

    const cleanedTitleBase = stripPageTags(node.title) || `Konsep ${index + 1}`;
    const titleKey = cleanedTitleBase.toLowerCase();
    const prevCount = seenNodeTitles.get(titleKey) ?? 0;
    seenNodeTitles.set(titleKey, prevCount + 1);
    const uniqueTitle =
      prevCount > 0 ? `${cleanedTitleBase} (${prevCount + 1})` : cleanedTitleBase;

    return {
      ...node,
      id,
      title: uniqueTitle,
      microLesson: stripPageTags(node.microLesson) || node.microLesson,
      workedExample: stripPageTags(node.workedExample) || node.workedExample,
      examWeight: Math.min(5, Math.max(1, Math.round(node.examWeight))),
      mastery: 0,
    };
  });

  const cleanModuleTitle =
    stripPageTags(raw.title) ||
    nodes[0]?.title ||
    "Modul Belajar Adaptif";
  const cleanModuleSummary = stripPageTags(raw.summary) || raw.summary;

  const validNodeIds = new Set(nodes.map((n) => n.id));
  const fallbackNodeId = nodes[0]?.id ?? "node-1";

  // Build strict DAG by adding edges only if they do not create a cycle
  const adjacency = new Map<string, Set<string>>();
  for (const id of validNodeIds) {
    adjacency.set(id, new Set());
  }

  const canReach = (start: string, goal: string): boolean => {
    const visited = new Set<string>();
    const stack = [start];
    while (stack.length > 0) {
      const current = stack.pop()!;
      if (current === goal) return true;
      if (visited.has(current)) continue;
      visited.add(current);
      const nextSet = adjacency.get(current);
      if (nextSet) {
        for (const next of nextSet) {
          if (!visited.has(next)) stack.push(next);
        }
      }
    }
    return false;
  };

  const edgeKeys = new Set<string>();
  const edges: ModuleOutput["edges"] = [];
  for (const edge of raw.edges) {
    if (!validNodeIds.has(edge.source) || !validNodeIds.has(edge.target)) continue;
    if (edge.source === edge.target) continue;
    const key = `${edge.source}->${edge.target}`;
    if (edgeKeys.has(key)) continue;
    // Adding source -> target would create a cycle iff target can already reach source
    if (canReach(edge.target, edge.source)) continue;

    edgeKeys.add(key);
    adjacency.get(edge.source)!.add(edge.target);
    edges.push({
      source: edge.source,
      target: edge.target,
      fireWeight: Math.min(1, Math.max(0.1, Number(edge.fireWeight.toFixed(2)))),
    });
  }

  const seenCardIds = new Set<string>();
  const flashcards = raw.flashcards.map((card, index) => {
    const baseId = card.id.trim() || `card-${index + 1}`;
    let uniqueId = baseId;
    let suffix = 2;
    while (seenCardIds.has(uniqueId)) {
      uniqueId = `${baseId}-${suffix++}`;
    }
    seenCardIds.add(uniqueId);
    return {
      ...card,
      id: uniqueId,
      nodeId: validNodeIds.has(card.nodeId) ? card.nodeId : fallbackNodeId,
      hint: card.hint ?? "",
    };
  });

  const seenQuizIds = new Set<string>();
  const quizzes = raw.quizzes.map((quiz, index) => {
    const baseId = quiz.id.trim() || `quiz-${index + 1}`;
    let uniqueId = baseId;
    let suffix = 2;
    while (seenQuizIds.has(uniqueId)) {
      uniqueId = `${baseId}-${suffix++}`;
    }
    seenQuizIds.add(uniqueId);
    return {
      ...quiz,
      id: uniqueId,
      nodeId: validNodeIds.has(quiz.nodeId) ? quiz.nodeId : fallbackNodeId,
      difficulty: quiz.difficulty ?? "medium",
      options: Array.isArray(quiz.options) ? quiz.options : [],
    };
  });

  return {
    ...raw,
    title: cleanModuleTitle,
    summary: cleanModuleSummary,
    nodes,
    edges,
    flashcards,
    quizzes,
    mnemonics: Array.isArray(raw.mnemonics) ? raw.mnemonics : [],
  };
}
