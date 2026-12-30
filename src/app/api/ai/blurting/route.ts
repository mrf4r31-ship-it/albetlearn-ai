import { NextResponse } from "next/server";
import { generateObject } from "ai";
import { z } from "zod";
import {
  executeWithAutoConnectAI,
  formatEngineDisplayLabel,
} from "@/lib/ai/provider";
import {
  evaluateOfflineBlurting,
  type OfflineBlurtingResult,
} from "@/lib/ai/offlineFallback";
import {
  recordAiUsage,
  resolveActorQuota,
} from "@/lib/ai/supabaseGuard";

export const maxDuration = 60;

const BlurtingRequestSchema = z.object({
  topicTitle: z.string().min(1).max(240),
  targetNodes: z
    .array(
      z.object({
        title: z.string().min(1).max(240),
        microLesson: z.string().max(2500),
        workedExample: z.string().max(2500).optional(),
      })
    )
    .min(1)
    .max(50),
  userText: z.string().min(10).max(8000),
  language: z.enum(["id", "en", "bilingual"]).optional(),
});

const BlurtingOutputSchema = z.object({
  score: z.number().int().min(0).max(100),
  summaryFeedback: z.string().min(10),
  alreadyCorrect: z.array(z.string().min(4)).max(8),
  needsDeepening: z.array(z.string().min(4)).max(8),
  missedConcepts: z
    .array(
      z.object({
        concept: z.string().min(2),
        explanation: z.string().min(6),
        flashcardFront: z.string().min(6),
        flashcardBack: z.string().min(6),
      })
    )
    .max(8),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = BlurtingRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Teks Blurting minimal 10 karakter agar dapat dievaluasi.",
          code: "INVALID_REQUEST",
        },
        { status: 400 }
      );
    }

    const { topicTitle, targetNodes, userText, language = "id" } = parsed.data;
    const actor = await resolveActorQuota(req);

    const languageRule =
      language === "en"
        ? "Write all feedback and flashcards in clear English."
        : language === "bilingual"
          ? "Tulis evaluasi dalam Bahasa Indonesia dengan istilah kunci dalam Bahasa Inggris."
          : "Tulis evaluasi dan flashcard korektif dalam Bahasa Indonesia yang jernih dan memotivasi.";

    const systemPrompt = [
      "Anda adalah evaluator metode Blurting (Active Recall dari kertas kosong) di AlbetLearn.ai.",
      languageRule,
      "Bandingkan ketikan ingatan pelajar dengan konsep referensi secara objektif dan pecah ke 3 kelompok tegas:",
      "1. alreadyCorrect (Sudah Benar): poin yang sudah tepat diingat pelajar.",
      "2. needsDeepening (Perlu Diperdalam): poin yang sudah disinggung tapi masih parsial atau kurang mekanismenya.",
      "3. missedConcepts (Terlewat): konsep penting yang sama sekali belum disebut, lengkap dengan pertanyaan & jawaban flashcard siap pakai.",
    ].join("\n");

    const prompt = [
      `Topik Blurting: ${topicTitle}`,
      "Konsep Referensi:",
      targetNodes
        .slice(0, 14)
        .map(
          (n, i) =>
            `${i + 1}. ${n.title}: ${n.microLesson.slice(0, 400)}${
              n.workedExample ? ` (Contoh: ${n.workedExample.slice(0, 240)})` : ""
            }`
        )
        .join("\n"),
      `Ketikan Ingatan Pelajar:\n${userText.trim()}`,
    ].join("\n\n");

    const routed = await executeWithAutoConnectAI<OfflineBlurtingResult>({
      hasImage: false,
      quotaAllowed: actor.allowed,
      task: async (candidate, abortSignal) => {
        const { object } = await generateObject({
          model: candidate.model,
          maxRetries: 0,
          abortSignal,
          schema: BlurtingOutputSchema,
          schemaName: "AlbetLearnBlurtingEvaluation",
          schemaDescription:
            "Evaluasi 3 kategori Blurting (Sudah Benar, Perlu Diperdalam, Terlewat) dengan saran flashcard.",
          system: systemPrompt,
          prompt,
        });
        return object;
      },
      offlineFallback: () =>
        evaluateOfflineBlurting({
          topicTitle,
          targetNodes,
          userText,
          language,
        }),
    });

    const quotaRemaining =
      routed.tier <= 3
        ? await recordAiUsage({
            actor,
            endpoint: "blurting",
            engineUsed: routed.engineUsed,
          })
        : actor.remaining;

    return NextResponse.json({
      evaluation: routed.data,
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
        error: "Evaluasi Blurting gagal diproses saat ini. Silakan coba lagi.",
        code: "BLURTING_FAILED",
      },
      { status: 500 }
    );
  }
}
