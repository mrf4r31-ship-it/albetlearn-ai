import { NextResponse } from "next/server";
import { generateObject } from "ai";
import { z } from "zod";
import { executeWithAutoConnectAI } from "@/lib/ai/provider";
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

export const maxDuration = 60;

const QuizGenRequestSchema = z.object({
  moduleTitle: z.string().min(1),
  subjectDomain: z
    .enum(["auto", "stem", "programming", "conceptual", "language", "humanities"])
    .optional(),
  subjectInstruction: z.string().optional(),
  weakNodes: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(1),
        microLesson: z.string().min(1),
        workedExample: z.string().optional(),
        masteryScore: z.number().min(0).max(1),
        misconceptionCount: z.number().int().min(0).optional(),
      })
    )
    .min(1),
  existingQuestions: z.array(z.string()).max(30).optional(),
  settings: z.object({
    language: z.enum(["id", "en", "bilingual"]),
    quizFormat: z.enum(["pilihan_ganda", "esai", "campuran"]),
    depth: z.enum(["ringkas", "seimbang", "mendalam"]).optional(),
    tutorStyle: z.enum(["socratic", "langsung", "analogi"]).optional(),
  }),
});

export const QuizBatchOutputSchema = z.object({
  quizzes: z
    .array(ModuleQuizSchema)
    .min(1)
    .max(8)
    .describe(
      "Tepat 5 soal diagnosis tambahan yang menargetkan node terlemah dan miskonsepsi."
    ),
});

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
      moduleTitle,
      weakNodes,
      existingQuestions,
      settings,
      subjectDomain = "auto",
      subjectInstruction,
    } = parsed.data;

    const actor = await resolveActorQuota(req);
    const cacheKey = computeAiCacheKey([
      "quiz-gen",
      actor.userId || "guest",
      moduleTitle,
      weakNodes.map((n) => n.id).join(","),
      String(existingQuestions?.length ?? 0),
      settings.language,
      settings.quizFormat,
      subjectDomain,
    ]);

    const cachedBatch = await readAiCache<OfflineQuizItem[]>(cacheKey);
    if (cachedBatch && Array.isArray(cachedBatch) && cachedBatch.length > 0) {
      return NextResponse.json({
        quizzes: cachedBatch,
        meta: {
          engineUsed: "cache",
          cached: true,
          quotaRemaining: actor.remaining,
          quotaLimit: actor.limit,
          isGuest: actor.isGuest,
        },
      });
    }

    const languageRule =
      settings.language === "id"
        ? "Gunakan Bahasa Indonesia yang jernih dan akademis."
        : settings.language === "en"
          ? "Write all questions, options, and explanations in clear academic English."
          : "Gunakan Bahasa Indonesia dengan istilah teknis kunci dalam Bahasa Inggris (bilingual).";

    const formatRule =
      settings.quizFormat === "pilihan_ganda"
        ? "Seluruh 5 soal WAJIB bertipe 'pilihan_ganda' dengan tepat 4 opsi masuk akal dan pengecoh berbasis miskonsepsi nyata."
        : settings.quizFormat === "esai"
          ? "Seluruh 5 soal WAJIB bertipe 'esai' atau 'studi_kasus' dengan options kosong [] dan correctAnswer berupa kunci rubrik padat."
          : "Campur tipe soal secara seimbang ('pilihan_ganda', 'benar_salah', 'esai', 'studi_kasus').";

    const nodesContext = weakNodes
      .map(
        (n, idx) =>
          `${idx + 1}. [nodeId: ${n.id}] ${n.title} (mastery: ${Math.round(
            n.masteryScore * 100
          )}%, miskonsepsi: ${n.misconceptionCount ?? 0})\n   Inti: ${
            n.microLesson
          }${n.workedExample ? `\n   Contoh: ${n.workedExample}` : ""}`
      )
      .join("\n\n");

    const avoidList =
      existingQuestions && existingQuestions.length > 0
        ? `\nHindari mengulang pertanyaan yang sudah ada berikut:\n${existingQuestions
            .slice(0, 15)
            .map((q) => `- ${q}`)
            .join("\n")}`
        : "";

    const systemPrompt = [
      "Anda adalah pembuat soal diagnosis kognitif AlbetLearn.ai.",
      languageRule,
      formatRule,
      subjectInstruction ? `Profil materi:\n${subjectInstruction}` : "",
      "ATURAN WAJIB:",
      "- Hasilkan TEPAT 5 soal tambahan yang menargetkan node-node terlemah berikut.",
      "- Setiap soal WAJIB menggunakan field `nodeId` persis seperti yang tertulis di [nodeId: ...].",
      "- Fokus membongkar celah pemahaman & miskonsepsi, bukan hafalan permukaan.",
      "- Untuk pilihan_ganda: berikan tepat 4 opsi dan correctAnswer persis sama dengan salah satu opsi.",
      "- Untuk benar_salah: options ['Benar', 'Salah'] (atau ['True', 'False'] jika English) dan correctAnswer persis cocok.",
      "- Untuk esai/studi_kasus: options [].",
      "- Sertakan explanation mendalam untuk mengoreksi kesalahan berpikir.",
    ]
      .filter(Boolean)
      .join("\n");

    const validNodeIds = new Set(weakNodes.map((n) => n.id));
    const fallbackId = weakNodes[0].id;

    const routed = await executeWithAutoConnectAI<OfflineQuizItem[]>({
      hasImage: false,
      quotaAllowed: actor.allowed,
      task: async (candidate) => {
        const { object } = await generateObject({
          model: candidate.model,
          schema: QuizBatchOutputSchema,
          schemaName: "AlbetLearnWeakNodeQuizBatch",
          schemaDescription:
            "5 soal diagnosis tambahan untuk memperbaiki node terlemah pada modul AlbetLearn.ai.",
          system: systemPrompt,
          prompt: `Modul: ${moduleTitle}\n\nDaftar Node Terlemah:\n${nodesContext}${avoidList}\n\nHasilkan tepat 5 soal diagnosis baru sekarang.`,
        });

        return object.quizzes.slice(0, 5).map((q, idx) => ({
          ...q,
          id: q.id.trim() || `ai-quiz-${Date.now()}-${idx + 1}`,
          nodeId: validNodeIds.has(q.nodeId) ? q.nodeId : fallbackId,
          options: Array.isArray(q.options) ? q.options : [],
        }));
      },
      offlineFallback: () =>
        generateOfflineQuizBatch({
          weakNodes,
          count: 5,
          language: settings.language,
          quizFormat: settings.quizFormat,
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
        cached: false,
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
