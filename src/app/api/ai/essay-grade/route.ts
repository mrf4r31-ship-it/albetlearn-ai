import { NextResponse } from "next/server";
import { generateObject } from "ai";
import { z } from "zod";
import {
  executeWithAutoConnectAI,
  formatEngineDisplayLabel,
} from "@/lib/ai/provider";
import {
  evaluateOfflineEssayRubric,
  type OfflineEssayRubricResult,
} from "@/lib/ai/offlineFallback";
import {
  recordAiUsage,
  resolveActorQuota,
} from "@/lib/ai/supabaseGuard";

export const maxDuration = 60;

const EssayGradeRequestSchema = z.object({
  topicTitle: z.string().min(1).max(200),
  question: z.string().min(5).max(2000),
  expectedAnswer: z.string().min(1).max(3000),
  explanation: z.string().max(3000).default(""),
  userAnswer: z.string().min(5).max(5000),
  language: z.enum(["id", "en", "bilingual"]).optional(),
});

const RubricAspectSchema = z.object({
  score: z.number().int().min(0).max(100),
  feedback: z.string().min(5),
});

const EssayGradeOutputSchema = z.object({
  overallScore: z.number().int().min(0).max(100),
  passed: z.boolean(),
  conceptAccuracy: RubricAspectSchema,
  pointCompleteness: RubricAspectSchema,
  applicationExample: RubricAspectSchema,
  specificFeedback: z.string().min(10),
  modelAnswerHighlights: z.array(z.string().min(4)).min(1).max(4),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = EssayGradeRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Jawaban uraian terlalu singkat untuk dinilai rubrik AI.",
          code: "INVALID_REQUEST",
        },
        { status: 400 }
      );
    }

    const {
      topicTitle,
      question,
      expectedAnswer,
      explanation,
      userAnswer,
      language = "id",
    } = parsed.data;
    const actor = await resolveActorQuota(req);

    const languageRule =
      language === "en"
        ? "Write rubric feedback in concise, constructive English."
        : language === "bilingual"
          ? "Tulis umpan balik rubrik dalam Bahasa Indonesia dengan istilah teknis Inggris."
          : "Tulis umpan balik rubrik dalam Bahasa Indonesia yang spesifik, konstruktif, dan langsung bisa diperbaiki.";

    const systemPrompt = [
      "Anda adalah penilai rubrik Esai & Studi Kasus AlbetLearn.ai.",
      languageRule,
      "Nilai jawaban pelajar secara adil pada 3 aspek rubrik (masing-masing 0–100):",
      "1. conceptAccuracy (Ketepatan Konsep): bobot 40%",
      "2. pointCompleteness (Kelengkapan Poin): bobot 35%",
      "3. applicationExample (Contoh / Penerapan): bobot 25%",
      "Tetapkan overallScore (0–100), passed = overallScore >= 70, specificFeedback (saran perbaikan konkret), dan modelAnswerHighlights (poin kunci jawaban ideal).",
    ].join("\n");

    const prompt = [
      `Topik: ${topicTitle}`,
      `Soal Esai/Studi Kasus: ${question}`,
      `Kunci Jawaban Referensi: ${expectedAnswer}`,
      explanation ? `Pembahasan Tambahan: ${explanation}` : "",
      `Jawaban Pelajar:\n${userAnswer.trim()}`,
    ]
      .filter(Boolean)
      .join("\n\n");

    const routed = await executeWithAutoConnectAI<OfflineEssayRubricResult>({
      hasImage: false,
      quotaAllowed: actor.allowed,
      task: async (candidate, abortSignal) => {
        const { object } = await generateObject({
          model: candidate.model,
          maxRetries: 0,
          abortSignal,
          schema: EssayGradeOutputSchema,
          schemaName: "AlbetLearnEssayRubric",
          schemaDescription:
            "Penilaian rubrik 3 aspek untuk soal uraian dan studi kasus.",
          system: systemPrompt,
          prompt,
        });
        const normalizedScore = Math.min(
          100,
          Math.max(0, Math.round(object.overallScore))
        );
        return {
          ...object,
          overallScore: normalizedScore,
          passed: normalizedScore >= 70,
        };
      },
      offlineFallback: () =>
        evaluateOfflineEssayRubric({
          question,
          expectedAnswer,
          explanation,
          userAnswer,
          language,
        }),
    });

    const quotaRemaining =
      routed.tier <= 3
        ? await recordAiUsage({
            actor,
            endpoint: "essay-grade",
            engineUsed: routed.engineUsed,
          })
        : actor.remaining;

    return NextResponse.json({
      grade: routed.data,
      meta: {
        engineUsed: routed.engineUsed,
        engineLabel: formatEngineDisplayLabel(routed.engineUsed),
        quotaRemaining,
        quotaLimit: actor.limit,
        isGuest: actor.isGuest,
      },
    });
  } catch {
    return NextResponse.json(
      {
        error: "Penilaian rubrik AI gagal diproses. Silakan coba lagi.",
        code: "ESSAY_GRADE_FAILED",
      },
      { status: 500 }
    );
  }
}
