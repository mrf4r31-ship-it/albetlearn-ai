import { NextResponse } from "next/server";
import { generateObject } from "ai";
import { z } from "zod";
import {
  executeWithAutoConnectAI,
  formatEngineDisplayLabel,
} from "@/lib/ai/provider";
import {
  generateOfflineQuizBatch,
  type OfflineQuizItem,
  type SubjectDomainHint,
} from "@/lib/ai/offlineFallback";
import {
  computeAiCacheKey,
  readAiCache,
  recordAiUsage,
  resolveActorQuota,
  writeAiCache,
} from "@/lib/ai/supabaseGuard";
import { ModuleQuizSchema } from "@/lib/ai/schemas";
import type { QuizDifficulty, QuizDifficultySetting } from "@/lib/db/dexie";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const FocusNodeSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  microLesson: z.string().min(1),
  workedExample: z.string().optional(),
  masteryScore: z.number().min(0).max(1),
  misconceptionCount: z.number().int().min(0).optional(),
});

const QuizGenRequestSchema = z
  .object({
    moduleTitle: z.string().min(1).optional(),
    moduleText: z.string().max(12_000).optional(),
    count: z.number().int().min(3).max(100).default(10),
    difficulty: z.enum(["easy", "medium", "hard", "adaptive"]).default("medium"),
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
    subjectInstruction: z.string().optional(),
    focusNodes: z.array(FocusNodeSchema).min(1).optional(),
    weakNodes: z.array(FocusNodeSchema).min(1).optional(),
    existingQuestions: z.array(z.string()).max(150).optional(),
    language: z.enum(["id", "en", "bilingual"]).optional(),
    quizFormat: z
      .enum([
        "pilihan_ganda",
        "benar_salah",
        "esai",
        "studi_kasus",
        "campuran",
      ])
      .optional(),
    settings: z
      .object({
        language: z.enum(["id", "en", "bilingual"]),
        quizFormat: z.enum([
          "pilihan_ganda",
          "benar_salah",
          "esai",
          "studi_kasus",
          "campuran",
        ]),
        depth: z.enum(["ringkas", "seimbang", "mendalam"]).optional(),
        tutorStyle: z.enum(["socratic", "langsung", "analogi"]).optional(),
      })
      .optional(),
  })
  .refine(
    (data) =>
      (Array.isArray(data.focusNodes) && data.focusNodes.length > 0) ||
      (Array.isArray(data.weakNodes) && data.weakNodes.length > 0),
    { message: "Minimal satu node konsep fokus diperlukan untuk membuat soal." }
  );

export const QuizBatchOutputSchema = z.object({
  quizzes: z
    .array(ModuleQuizSchema)
    .min(1)
    .max(18)
    .describe(
      "Daftar soal diagnosis baru sesuai jumlah yang diminta, wajib memuat field difficulty ('easy' | 'medium' | 'hard')."
    ),
});

function buildDifficultyPrompt(
  difficulty: QuizDifficultySetting,
  nodes: z.infer<typeof FocusNodeSchema>[]
): string {
  switch (difficulty) {
    case "easy":
      return [
        "TINGKAT KESULITAN: MUDAH (C1–C2).",
        "- Fokus pada definisi, konsep inti, dan identifikasi langsung.",
        "- Set field `difficulty` setiap soal menjadi `'easy'`.",
      ].join("\n");
    case "medium":
      return [
        "TINGKAT KESULITAN: SEDANG (C3).",
        "- Fokus pada penerapan rumus/konsep, perbandingan antarkonsep, dan analisis standar.",
        "- Set field `difficulty` setiap soal menjadi `'medium'`.",
      ].join("\n");
    case "hard":
      return [
        "TINGKAT KESULITAN: SULIT / HOTS (C4–C6).",
        "- Fokus pada penalaran multi-langkah, studi kasus nyata, evaluasi batas syarat, dan pengecoh logis yang sangat mirip.",
        "- Set field `difficulty` setiap soal menjadi `'hard'`.",
      ].join("\n");
    case "adaptive": {
      const breakdown = nodes
        .map((n) => {
          const pct = Math.round(n.masteryScore * 100);
          const targetDiff =
            pct < 45
              ? "easy–medium (scaffolding bertahap)"
              : pct < 78
                ? "medium–hard"
                : "hard (HOTS analisis mendalam)";
          return `  - ${n.title} (mastery ${pct}%): prioritaskan ${targetDiff}`;
        })
        .join("\n");
      return [
        "TINGKAT KESULITAN: ADAPTIF BERBASIS PENGUASAAN BKT.",
        "- Bagi proporsi kesulitan otomatis per node:",
        breakdown,
        "- Isi field `difficulty` setiap soal secara akurat ('easy', 'medium', atau 'hard').",
      ].join("\n");
    }
  }
}

function defaultDifficultyForNode(
  setting: QuizDifficultySetting,
  masteryScore: number
): QuizDifficulty {
  if (setting === "easy" || setting === "medium" || setting === "hard") {
    return setting;
  }
  if (masteryScore < 0.45) return "easy";
  if (masteryScore < 0.78) return "medium";
  return "hard";
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = QuizGenRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Permintaan pembuatan soal tambahan tidak valid.",
          code: "INVALID_REQUEST",
        },
        { status: 400 }
      );
    }

    const {
      moduleTitle = "Modul Belajar",
      moduleText,
      count,
      difficulty,
      existingQuestions = [],
      subjectDomain = "auto",
      subjectInstruction,
    } = parsed.data;

    const targetNodes = parsed.data.focusNodes ?? parsed.data.weakNodes ?? [];
    const language = parsed.data.language ?? parsed.data.settings?.language ?? "id";
    const quizFormat =
      parsed.data.quizFormat ?? parsed.data.settings?.quizFormat ?? "campuran";

    const actor = await resolveActorQuota(req);

    const existingFingerprint = existingQuestions
      .slice(-40)
      .map((q) => q.trim().toLowerCase().slice(0, 48))
      .join("|");

    // Note: include existingQuestions fingerprint + count + difficulty + format in cache key
    const cacheKey = computeAiCacheKey([
      "quiz-gen-v3",
      actor.userId || "guest",
      moduleTitle,
      targetNodes.map((n) => `${n.id}:${Math.round(n.masteryScore * 10)}`).join(","),
      String(count),
      difficulty,
      existingFingerprint,
      String(existingQuestions.length),
      language,
      quizFormat,
      subjectDomain,
    ]);

    const cachedBatch = await readAiCache<OfflineQuizItem[]>(cacheKey);
    if (
      cachedBatch &&
      Array.isArray(cachedBatch) &&
      cachedBatch.length === count
    ) {
      return NextResponse.json({
        quizzes: cachedBatch,
        meta: {
          engineUsed: "cache",
          engineLabel: formatEngineDisplayLabel("cache"),
          cached: true,
          generatedCount: cachedBatch.length,
          quotaRemaining: actor.remaining,
          quotaLimit: actor.limit,
          isGuest: actor.isGuest,
        },
      });
    }

    const languageRule =
      language === "id"
        ? "Gunakan Bahasa Indonesia yang jernih dan akademis."
        : language === "en"
          ? "Write all questions, options, and explanations in clear academic English."
          : "Gunakan Bahasa Indonesia dengan istilah teknis kunci dalam Bahasa Inggris (bilingual).";

    const formatRule =
      quizFormat === "pilihan_ganda"
        ? "Seluruh soal WAJIB bertipe 'pilihan_ganda' dengan tepat 4 opsi masuk akal dan pengecoh berbasis miskonsepsi nyata."
        : quizFormat === "benar_salah"
          ? "Seluruh soal WAJIB bertipe 'benar_salah' dengan options persis ['Benar', 'Salah'] (atau ['True', 'False'] jika English) dan correctAnswer persis salah satunya."
          : quizFormat === "esai"
            ? "Seluruh soal WAJIB bertipe 'esai' dengan options kosong [] dan correctAnswer berupa kunci rubrik padat."
            : quizFormat === "studi_kasus"
              ? "Seluruh soal WAJIB bertipe 'studi_kasus' berbasis skenario analisis nyata HOTS dengan options kosong [] dan correctAnswer berupa kunci rubrik komprehensif."
              : "Campur tipe soal secara seimbang ('pilihan_ganda', 'benar_salah', 'esai', 'studi_kasus').";

    const difficultyRule = buildDifficultyPrompt(difficulty, targetNodes);

    const nodesContext = targetNodes
      .map(
        (n, idx) =>
          `${idx + 1}. [nodeId: ${n.id}] ${n.title} (mastery: ${Math.round(
            n.masteryScore * 100
          )}%, miskonsepsi: ${n.misconceptionCount ?? 0})\n   Inti: ${
            n.microLesson
          }${n.workedExample ? `\n   Contoh: ${n.workedExample}` : ""}`
      )
      .join("\n\n");

    const nodeLookup = new Map(targetNodes.map((n) => [n.id, n]));
    const fallbackNode = targetNodes[0];

    // Split into batches of max 15 questions (supports up to 100 questions cleanly without token truncation!)
    const batchSizes: number[] = [];
    let remaining = count;
    while (remaining > 0) {
      const nextChunk = Math.min(15, remaining);
      batchSizes.push(nextChunk);
      remaining -= nextChunk;
    }

    const buildSystemPrompt = (batchCount: number) =>
      [
        "Anda adalah pembuat soal diagnosis kognitif AlbetLearn.ai.",
        languageRule,
        formatRule,
        difficultyRule,
        subjectInstruction ? `Profil materi:\n${subjectInstruction}` : "",
        "ATURAN WAJIB:",
        `- Hasilkan TEPAT ${batchCount} soal baru yang menargetkan daftar node di bawah.`,
        "- Setiap soal WAJIB menggunakan field `nodeId` persis seperti tertulis di [nodeId: ...].",
        "- Setiap soal WAJIB mengisi field `difficulty` ('easy' | 'medium' | 'hard').",
        "- JANGAN mengulang atau memparafrase terlalu mirip dengan daftar pertanyaan yang sudah ada.",
        "- Untuk pilihan_ganda: berikan tepat 4 opsi dan correctAnswer persis sama dengan salah satu opsi.",
        "- Untuk benar_salah: options ['Benar', 'Salah'] (atau ['True', 'False'] jika English) dan correctAnswer persis cocok.",
        "- Untuk esai/studi_kasus: options [].",
        "- Sertakan explanation mendalam untuk mengoreksi miskonsepsi.",
      ]
        .filter(Boolean)
        .join("\n");

    const routed = await executeWithAutoConnectAI<OfflineQuizItem[]>({
      hasImage: false,
      quotaAllowed: actor.allowed,
      totalBudgetMs: 52_000,
      task: async (candidate, abortSignal) => {
        const accumulated: OfflineQuizItem[] = [];
        const seenQuestions = new Set(
          existingQuestions.map((q) => q.trim().toLowerCase())
        );
        const seenIds = new Set<string>();

        for (let bIdx = 0; bIdx < batchSizes.length; bIdx++) {
          const batchCount = batchSizes[bIdx];
          const avoidPool = [
            ...existingQuestions,
            ...accumulated.map((a) => a.question),
          ].slice(-30);

          const avoidBlock =
            avoidPool.length > 0
              ? `\nHindari mengulang pertanyaan yang sudah ada berikut:\n${avoidPool
                  .map((q) => `- ${q}`)
                  .join("\n")}`
              : "";

          const moduleTextBlock = moduleText?.trim()
            ? `\nRingkasan Konteks Modul:\n${moduleText.trim().slice(0, 2500)}`
            : "";

          const { object } = await generateObject({
            model: candidate.model,
            maxRetries: 0,
            abortSignal,
            schema: QuizBatchOutputSchema,
            schemaName: "AlbetLearnQuizBatch",
            schemaDescription: `Tepat ${batchCount} soal diagnosis baru dengan field difficulty ('easy' | 'medium' | 'hard').`,
            system: buildSystemPrompt(batchCount),
            prompt: `Modul: ${moduleTitle}${moduleTextBlock}\n\nDaftar Node Target:\n${nodesContext}${avoidBlock}\n\nHasilkan TEPAT ${batchCount} soal baru sekarang (Batch ${
              bIdx + 1
            }/${batchSizes.length}).`,
          });

          for (const rawQ of object.quizzes) {
            if (accumulated.length >= count) break;
            const normStem = rawQ.question.trim().toLowerCase();
            if (!normStem || seenQuestions.has(normStem)) continue;
            seenQuestions.add(normStem);

            const matchedNode = nodeLookup.get(rawQ.nodeId) ?? fallbackNode;
            const resolvedDiff: QuizDifficulty =
              rawQ.difficulty ??
              defaultDifficultyForNode(difficulty, matchedNode.masteryScore);

            const baseId =
              rawQ.id.trim() || `ai-quiz-${Date.now()}-${accumulated.length + 1}`;
            let uniqueId = baseId;
            let suffix = 2;
            while (seenIds.has(uniqueId)) {
              uniqueId = `${baseId}-b${bIdx + 1}-${suffix++}`;
            }
            seenIds.add(uniqueId);

            const forcedType: OfflineQuizItem["type"] =
              quizFormat === "campuran" ? rawQ.type : quizFormat;
            const normalizedOptions =
              forcedType === "benar_salah"
                ? language === "en"
                  ? ["True", "False"]
                  : ["Benar", "Salah"]
                : forcedType === "esai" || forcedType === "studi_kasus"
                  ? []
                  : Array.isArray(rawQ.options) && rawQ.options.length >= 2
                    ? rawQ.options
                    : [
                        rawQ.correctAnswer.trim(),
                        "Alternatif pengecoh A",
                        "Alternatif pengecoh B",
                        "Alternatif pengecoh C",
                      ];

            let normalizedCorrect = rawQ.correctAnswer.trim();
            if (forcedType === "benar_salah") {
              const lowerAns = normalizedCorrect.toLowerCase();
              const isFalse =
                /\b(salah|false|tidak\s*benar|keliru|incorrect|no)\b/.test(lowerAns) &&
                !/\b(tidak\s*salah)\b/.test(lowerAns);
              normalizedCorrect = isFalse
                ? normalizedOptions[1]
                : normalizedOptions[0];
            } else if (
              forcedType === "pilihan_ganda" &&
              normalizedOptions.length >= 2
            ) {
              const exact = normalizedOptions.find(
                (o) => o.trim().toLowerCase() === normalizedCorrect.toLowerCase()
              );
              if (exact) {
                normalizedCorrect = exact;
              } else {
                const letterMatch = normalizedCorrect.match(/^([A-D])(?:[.)\s:]|$)/i);
                const letterIdx = letterMatch
                  ? letterMatch[1].toUpperCase().charCodeAt(0) - 65
                  : -1;
                if (letterIdx >= 0 && letterIdx < normalizedOptions.length) {
                  normalizedCorrect = normalizedOptions[letterIdx];
                } else {
                  const partial = normalizedOptions.find(
                    (o) =>
                      o.toLowerCase().includes(normalizedCorrect.toLowerCase()) ||
                      normalizedCorrect.toLowerCase().includes(o.toLowerCase())
                  );
                  normalizedCorrect = partial ?? normalizedOptions[0];
                }
              }
            }

            accumulated.push({
              id: uniqueId,
              nodeId: matchedNode.id,
              type: forcedType,
              difficulty: resolvedDiff,
              question: rawQ.question.trim(),
              options: normalizedOptions,
              correctAnswer: normalizedCorrect,
              explanation: rawQ.explanation.trim(),
            });
          }
        }

        // Guarantee exact `count` even if LLM returned slightly fewer unique items
        if (accumulated.length < count) {
          const missing = count - accumulated.length;
          const filler = generateOfflineQuizBatch({
            weakNodes: targetNodes,
            count: missing,
            difficulty,
            existingQuestions: [
              ...existingQuestions,
              ...accumulated.map((a) => a.question),
            ],
            language,
            quizFormat,
            subjectDomain: subjectDomain as SubjectDomainHint,
          });
          accumulated.push(...filler);
        }

        return accumulated.slice(0, count);
      },
      offlineFallback: () =>
        generateOfflineQuizBatch({
          weakNodes: targetNodes,
          count,
          difficulty,
          existingQuestions,
          language,
          quizFormat,
          subjectDomain: subjectDomain as SubjectDomainHint,
        }),
    });

    const quotaRemaining =
      routed.tier <= 3
        ? await recordAiUsage({
            actor,
            endpoint: "quiz-gen",
            engineUsed: routed.engineUsed,
          })
        : actor.remaining;

    if (routed.tier <= 3) {
      void writeAiCache({
        cacheKey,
        endpoint: "quiz-gen",
        payload: routed.data,
      });
    }

    return NextResponse.json({
      quizzes: routed.data,
      meta: {
        engineUsed: routed.engineUsed,
        engineLabel: formatEngineDisplayLabel(routed.engineUsed),
        cached: false,
        generatedCount: routed.data.length,
        quotaRemaining,
        quotaLimit: actor.limit,
        isGuest: actor.isGuest,
      },
    });
  } catch {
    return NextResponse.json(
      {
        error: "Gagal menyiapkan soal tambahan saat ini. Silakan coba lagi.",
        code: "QUIZ_GEN_FAILED",
      },
      { status: 500 }
    );
  }
}
