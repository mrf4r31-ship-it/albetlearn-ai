import { NextResponse } from "next/server";
import { generateObject } from "ai";
import { z } from "zod";
import { executeWithAutoConnectAI } from "@/lib/ai/provider";
import {
  evaluateOfflineFeynman,
  type SubjectDomainHint,
} from "@/lib/ai/offlineFallback";
import {
  computeAiCacheKey,
  readAiCache,
  recordAiUsage,
  resolveActorQuota,
  writeAiCache,
} from "@/lib/ai/supabaseGuard";

export const maxDuration = 60;

const FeynmanRequestSchema = z.object({
  moduleTitle: z.string().min(1),
  subjectDomain: z
    .enum(["auto", "stem", "programming", "conceptual", "language", "humanities"])
    .optional(),
  subjectInstruction: z.string().optional(),
  node: z.object({
    id: z.string().min(1),
    title: z.string().min(1),
    microLesson: z.string().min(1),
    workedExample: z.string().optional(),
    masteryScore: z.number().min(0).max(1),
  }),
  prerequisites: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(1),
        masteryScore: z.number().min(0).max(1),
      })
    )
    .optional(),
  explanation: z
    .string()
    .trim()
    .min(
      10,
      "Jelaskan minimal 10 karakter agar tutor dapat mengevaluasi pemahaman Anda."
    ),
  conversationHistory: z
    .array(
      z.object({
        role: z.enum(["user", "tutor"]),
        text: z.string().min(1),
      })
    )
    .max(12)
    .optional(),
  settings: z.object({
    language: z.enum(["id", "en", "bilingual"]),
    tutorStyle: z.enum(["socratic", "langsung", "analogi"]),
    rubricStrictness: z.enum(["longgar", "standar", "ketat"]),
    bktThreshold: z.number().min(0.5).max(0.95).optional(),
  }),
});

export const FeynmanEvaluationSchema = z.object({
  score: z
    .number()
    .min(0)
    .max(100)
    .describe(
      "Skor pemahaman keseluruhan 0–100 sesuai standar ketatnya rubrik."
    ),
  accuracy: z
    .number()
    .min(0)
    .max(100)
    .describe("Skor akurasi faktual & kebenaran konsep dari 0 sampai 100."),
  passed: z
    .boolean()
    .describe(
      "True jika penjelasan pengguna telah melampaui ambang paham rubrik, false jika masih ada celah penting."
    ),
  strengths: z
    .array(z.string())
    .describe("1–3 aspek konsep yang sudah dipahami dan dijelaskan dengan benar."),
  logicGaps: z
    .array(z.string())
    .describe(
      "Daftar celah logika, penjelasan berputar, atau jargon yang belum dibuktikan pemahamannya."
    ),
  missingPrerequisites: z
    .array(z.string())
    .describe(
      "Daftar konsep prasyarat yang tampak masih bolong atau tertukar dalam penjelasan pengguna."
    ),
  socraticQuestion: z
    .string()
    .min(1)
    .describe(
      "TEPAT 1 pertanyaan pemandu Socratic yang tajam untuk membantu pengguna menemukan perbaikan sendiri TANPA langsung membocorkan jawaban lengkap."
    ),
  feedbackSummary: z
    .string()
    .min(1)
    .describe(
      "Ringkasan evaluasi 1–2 kalimat sesuai gaya tutor (socratic/langsung/analogi) tanpa langsung memberi jawaban kunci."
    ),
});

export type FeynmanEvaluation = z.infer<typeof FeynmanEvaluationSchema>;

function passScoreForStrictness(
  strictness: "longgar" | "standar" | "ketat"
): number {
  if (strictness === "longgar") return 65;
  if (strictness === "ketat") return 85;
  return 75;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = FeynmanRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Permintaan evaluasi Feynman tidak valid.",
          code: "INVALID_REQUEST",
        },
        { status: 400 }
      );
    }

    const {
      moduleTitle,
      node,
      prerequisites,
      explanation,
      conversationHistory,
      settings,
      subjectDomain = "auto",
      subjectInstruction,
    } = parsed.data;

    const passCutoff = passScoreForStrictness(settings.rubricStrictness);
    const actor = await resolveActorQuota(req);

    const cacheKey = computeAiCacheKey([
      "feynman",
      actor.userId || "guest",
      node.id,
      explanation,
      JSON.stringify(conversationHistory ?? []),
      settings.rubricStrictness,
      settings.tutorStyle,
      settings.language,
      subjectDomain,
    ]);

    const cachedEval = await readAiCache<FeynmanEvaluation>(cacheKey);
    if (cachedEval) {
      const valid = FeynmanEvaluationSchema.safeParse(cachedEval);
      if (valid.success) {
        return NextResponse.json({
          evaluation: valid.data,
          meta: {
            engineUsed: "cache",
            cached: true,
            quotaRemaining: actor.remaining,
            quotaLimit: actor.limit,
            isGuest: actor.isGuest,
            passCutoff,
          },
        });
      }
    }

    const languageRule =
      settings.language === "id"
        ? "Berikan seluruh evaluasi dan pertanyaan Socratic dalam Bahasa Indonesia yang jernih."
        : settings.language === "en"
          ? "Write the full rubric evaluation and Socratic question in clear English."
          : "Gunakan Bahasa Indonesia dengan istilah teknis utama dalam Bahasa Inggris.";

    const styleRule =
      settings.tutorStyle === "socratic"
        ? "Gaya Tutor SOCRATIC: hangat, analitis, dan membimbing lewat pertanyaan balik yang menantang asumsi."
        : settings.tutorStyle === "analogi"
          ? "Gaya Tutor ANALOGI: kaitkan pertanyaan pemandu dengan analogi kehidupan nyata yang mudah dibayangkan."
          : "Gaya Tutor LANGSUNG: tegas, ringkas, to-the-point menunjukkan celah tanpa basa-basi (namun tetap tidak langsung membocorkan jawaban utuh).";

    const strictnessRule =
      settings.rubricStrictness === "ketat"
        ? `Rubrik KETAT (ambang lulus >= ${passCutoff}): tuntut ketepatan mekanisme sebab-akibat, tanpa jargon kosong, dan selaras dengan konsep prasyarat.`
        : settings.rubricStrictness === "longgar"
          ? `Rubrik LONGGAR (ambang lulus >= ${passCutoff}): hargai intuisi utama meski istilah teknis belum sempurna.`
          : `Rubrik STANDAR (ambang lulus >= ${passCutoff}): seimbang antara intuisi sederhana dan ketepatan konsep inti.`;

    const prereqText =
      prerequisites && prerequisites.length > 0
        ? prerequisites
            .map(
              (p) =>
                `- ${p.title} (mastery saat ini: ${Math.round(
                  p.masteryScore * 100
                )}%)`
            )
            .join("\n")
        : "Tidak ada prasyarat khusus (konsep fondasi).";

    const historyText =
      conversationHistory && conversationHistory.length > 0
        ? `\nRiwayat dialog sebelumnya:\n${conversationHistory
            .map((h) => `${h.role === "user" ? "Pelajar" : "Tutor"}: ${h.text}`)
            .join("\n")}\n`
        : "";

    const systemPrompt = [
      "Anda adalah Tutor Feynman & Socratic AI pada AlbetLearn.ai.",
      languageRule,
      styleRule,
      strictnessRule,
      subjectInstruction ? `Adaptasi Profil Materi:\n${subjectInstruction}` : "",
      "",
      "ATURAN KERAS PEDAGOGI:",
      "- Nilai penjelasan pengguna dibandingkan referensi materi inti di bawah.",
      "- JANGAN PERNAH langsung membocorkan penjelasan/jawaban lengkap pada `feedbackSummary` maupun `socraticQuestion`.",
      "- Berikan TEPAT 1 `socraticQuestion` yang memicu pelajar berpikir dan memperbaiki celah logikanya sendiri.",
      `- Tetapkan passed=true hanya jika score >= ${passCutoff}. Jika sudah lulus, jadikan socraticQuestion sebagai pertanyaan pendalaman/transfer ke kasus baru.`,
    ]
      .filter(Boolean)
      .join("\n");

    const prompt = [
      `Modul: ${moduleTitle}`,
      `Konsep yang Dijelaskan: ${node.title}`,
      `Referensi Micro-Lesson:\n${node.microLesson}`,
      node.workedExample ? `Referensi Worked Example:\n${node.workedExample}` : "",
      `Daftar Prasyarat Konsep:\n${prereqText}`,
      historyText,
      `Penjelasan Terbaru Pelajar:\n"""\n${explanation}\n"""`,
    ]
      .filter(Boolean)
      .join("\n\n");

    const routed = await executeWithAutoConnectAI<FeynmanEvaluation>({
      hasImage: false,
      quotaAllowed: actor.allowed,
      task: async (candidate, abortSignal) => {
        const { object } = await generateObject({
          model: candidate.model,
          maxRetries: 0,
          abortSignal,
          schema: FeynmanEvaluationSchema,
          schemaName: "AlbetLearnFeynmanEvaluation",
          schemaDescription:
            "Evaluasi rubrik Feynman & 1 pertanyaan Socratic tanpa membocorkan jawaban.",
          system: systemPrompt,
          prompt,
        });

        const normalizedScore = Math.min(100, Math.max(0, Math.round(object.score)));
        const normalizedAccuracy = Math.min(
          100,
          Math.max(0, Math.round(object.accuracy))
        );
        return {
          ...object,
          score: normalizedScore,
          accuracy: normalizedAccuracy,
          passed: normalizedScore >= passCutoff,
          strengths: object.strengths ?? [],
          logicGaps: object.logicGaps ?? [],
          missingPrerequisites: object.missingPrerequisites ?? [],
        };
      },
      offlineFallback: () =>
        evaluateOfflineFeynman({
          node,
          prerequisites,
          explanation,
          rubricStrictness: settings.rubricStrictness,
          tutorStyle: settings.tutorStyle,
          language: settings.language,
          subjectDomain: subjectDomain as SubjectDomainHint,
        }),
    });

    const quotaRemaining =
      routed.tier <= 3
        ? await recordAiUsage({
            actor,
            endpoint: "feynman",
            engineUsed: routed.engineUsed,
          })
        : actor.remaining;

    if (routed.tier <= 3) {
      void writeAiCache({
        cacheKey,
        endpoint: "feynman",
        payload: routed.data,
      });
    }

    return NextResponse.json({
      evaluation: routed.data,
      meta: {
        engineUsed: routed.engineUsed,
        cached: false,
        quotaRemaining,
        quotaLimit: actor.limit,
        isGuest: actor.isGuest,
        passCutoff,
      },
    });
  } catch {
    return NextResponse.json(
      {
        error: "Evaluasi Feynman belum dapat diproses. Silakan coba lagi.",
        code: "FEYNMAN_FAILED",
      },
      { status: 500 }
    );
  }
}
