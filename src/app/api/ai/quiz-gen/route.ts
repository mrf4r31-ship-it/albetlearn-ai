import { NextResponse } from "next/server";
import { generateObject } from "ai";
import { z } from "zod";
import { AIProviderConfigError, resolveAIModel } from "@/lib/ai/provider";
import { ModuleQuizSchema } from "@/lib/ai/schemas";

const QuizGenRequestSchema = z.object({
  moduleTitle: z.string().min(1),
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

const QuizBatchOutputSchema = z.object({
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

    const { moduleTitle, weakNodes, existingQuestions, settings } = parsed.data;
    const resolved = resolveAIModel({ hasImage: false });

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
      "ATURAN WAJIB:",
      "- Hasilkan TEPAT 5 soal tambahan yang menargetkan node-node terlemah berikut.",
      "- Setiap soal WAJIB menggunakan field `nodeId` persis seperti yang tertulis di [nodeId: ...].",
      "- Fokus membongkar celah pemahaman & miskonsepsi, bukan hafalan permukaan.",
      "- Untuk pilihan_ganda: berikan tepat 4 opsi dan correctAnswer persis sama dengan salah satu opsi.",
      "- Untuk benar_salah: options ['Benar', 'Salah'] (atau ['True', 'False'] jika English) dan correctAnswer persis cocok.",
      "- Untuk esai/studi_kasus: options [].",
      "- Sertakan explanation mendalam untuk mengoreksi kesalahan berpikir.",
    ].join("\n");

    const { object } = await generateObject({
      model: resolved.model,
      schema: QuizBatchOutputSchema,
      schemaName: "AlbetLearnWeakNodeQuizBatch",
      schemaDescription:
        "5 soal diagnosis tambahan untuk memperbaiki node terlemah pada modul AlbetLearn.ai.",
      system: systemPrompt,
      prompt: `Modul: ${moduleTitle}\n\nDaftar Node Terlemah:\n${nodesContext}${avoidList}\n\nHasilkan tepat 5 soal diagnosis baru sekarang.`,
    });

    const validNodeIds = new Set(weakNodes.map((n) => n.id));
    const fallbackId = weakNodes[0].id;

    const normalized = object.quizzes.slice(0, 5).map((q, idx) => ({
      ...q,
      id: q.id.trim() || `ai-quiz-${Date.now()}-${idx + 1}`,
      nodeId: validNodeIds.has(q.nodeId) ? q.nodeId : fallbackId,
      options: Array.isArray(q.options) ? q.options : [],
    }));

    return NextResponse.json({
      quizzes: normalized,
      meta: {
        provider: resolved.provider,
        modelId: resolved.modelId,
      },
    });
  } catch (err) {
    if (err instanceof AIProviderConfigError) {
      return NextResponse.json(
        {
          error: err.message,
          code: "API_KEY_MISSING",
        },
        { status: 503 }
      );
    }

    const message =
      err instanceof Error ? err.message : "Gagal membuat soal tambahan AI.";
    const isAuthError = /api[_\s-]?key|unauthorized|401|403/i.test(message);
    const isNetworkError = /ECONNREFUSED|fetch failed|ENOTFOUND|ETIMEDOUT/i.test(
      message
    );

    if (isAuthError) {
      return NextResponse.json(
        {
          error:
            "Autentikasi API key AI ditolak. Periksa konfigurasi di .env.local.",
          code: "API_AUTH_ERROR",
        },
        { status: 401 }
      );
    }

    if (isNetworkError) {
      return NextResponse.json(
        {
          error:
            "Tidak dapat terhubung ke layanan AI. Periksa koneksi internet atau server Ollama lokal.",
          code: "AI_NETWORK_ERROR",
        },
        { status: 503 }
      );
    }

    return NextResponse.json(
      { error: `Gagal menghasilkan soal tambahan: ${message}`, code: "QUIZ_GEN_FAILED" },
      { status: 500 }
    );
  }
}
