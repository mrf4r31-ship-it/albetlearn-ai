import { NextResponse } from "next/server";
import { generateObject } from "ai";
import { z } from "zod";
import {
  executeWithAutoConnectAI,
  formatEngineDisplayLabel,
} from "@/lib/ai/provider";
import {
  generateOfflineExplain,
  type ExplainMode,
  type OfflineExplainResult,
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

const ExplainRequestSchema = z.object({
  topicTitle: z.string().min(1).max(200),
  content: z.string().min(1).max(6000),
  userQuestion: z.string().max(600).optional(),
  mode: z.enum(["simpler", "analogy", "example", "custom"]).default("simpler"),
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
  language: z.enum(["id", "en", "bilingual"]).optional(),
});

const ExplainOutputSchema = z.object({
  keyTakeaway: z
    .string()
    .min(1)
    .describe("1 kalimat inti paling mudah diingat sebagai pegangan cepat."),
  markdown: z
    .string()
    .min(1)
    .describe(
      "Penjelasan ringkas dan terstruktur dalam Markdown (dukung LaTeX $...$ jika eksakta dan blok kode jika pemrograman)."
    ),
});

function buildModeInstruction(
  mode: ExplainMode,
  userQuestion?: string
): string {
  switch (mode) {
    case "analogy":
      return "Gunakan 1 analogi kehidupan sehari-hari yang kuat dan konkret, lalu petakan bagian analogi tersebut kembali ke konsep aslinya.";
    case "example":
      return "Berikan 1 contoh nyata atau studi kasus langkah demi langkah yang mudah diikuti, beserta poin jebakan umum.";
    case "custom":
      return `Jawab langsung pertanyaan spesifik pengguna: "${userQuestion?.trim() || "Jelaskan bagian yang paling membingungkan"}" secara ringkas, ramah, dan tanpa bertele-tele.`;
    case "simpler":
    default:
      return "Jelaskan ulang dengan bahasa sehari-hari yang sangat sederhana (seperti menjelaskan ke pemula/SMA), pecah menjadi 2–3 poin pendek tanpa jargon rumit.";
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = ExplainRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Permintaan penjelasan tidak valid.",
          code: "INVALID_REQUEST",
        },
        { status: 400 }
      );
    }

    const {
      topicTitle,
      content,
      userQuestion,
      mode,
      subjectDomain = "auto",
      language = "id",
    } = parsed.data;

    const actor = await resolveActorQuota(req);

    const cacheKey = computeAiCacheKey([
      "explain-v1",
      actor.userId || "guest",
      topicTitle,
      content.slice(0, 1200),
      mode,
      userQuestion?.trim().toLowerCase() ?? "",
      subjectDomain,
      language,
    ]);

    const cached = await readAiCache<OfflineExplainResult>(cacheKey);
    if (cached && typeof cached.markdown === "string") {
      return NextResponse.json({
        explanation: cached,
        meta: {
          engineUsed: "cache",
          engineLabel: formatEngineDisplayLabel("cache"),
          cached: true,
          quotaRemaining: actor.remaining,
          quotaLimit: actor.limit,
          isGuest: actor.isGuest,
        },
      });
    }

    const languageRule =
      language === "en"
        ? "Write in clear, friendly English."
        : language === "bilingual"
          ? "Gunakan Bahasa Indonesia yang ramah dengan istilah teknis kunci dalam Bahasa Inggris."
          : "Gunakan Bahasa Indonesia yang ramah, jernih, dan mudah dicerna.";

    const systemPrompt = [
      "Anda adalah tutor pribadi adaptif AlbetLearn.ai yang membantu pelajar memahami konsep membingungkan secara instan.",
      languageRule,
      buildModeInstruction(mode, userQuestion),
      "FORMAT WAJIB:",
      "- Panjang penjelasan ringkas (maksimal ~160 kata) agar langsung terbaca tanpa melelahkan.",
      "- Gunakan Markdown rapi (heading kecil, bullet points, bold kata kunci, LaTeX $...$ bila ada rumus, atau fenced code block bila pemrograman).",
      "- Hindari pembukaan basa-basi seperti 'Tentu, saya akan membantu...'; langsung masuk ke inti penjelasan.",
    ].join("\n");

    const routed = await executeWithAutoConnectAI<OfflineExplainResult>({
      hasImage: false,
      quotaAllowed: actor.allowed,
      task: async (candidate) => {
        const { object } = await generateObject({
          model: candidate.model,
          maxRetries: 0,
          schema: ExplainOutputSchema,
          schemaName: "AlbetLearnContextualExplain",
          schemaDescription:
            "Penjelasan kontekstual ringkas dalam Markdown/LaTeX beserta 1 kalimat intisari.",
          system: systemPrompt,
          prompt: `Topik: ${topicTitle}\nProfil Materi: ${subjectDomain}\n\nKonteks Materi:\n${content.slice(
            0,
            3500
          )}${
            userQuestion?.trim()
              ? `\n\nPertanyaan Pengguna: ${userQuestion.trim()}`
              : ""
          }`,
        });
        return {
          keyTakeaway: object.keyTakeaway.trim(),
          markdown: object.markdown.trim(),
        };
      },
      offlineFallback: () =>
        generateOfflineExplain({
          topicTitle,
          content,
          userQuestion,
          mode,
          subjectDomain: subjectDomain as SubjectDomainHint,
          language,
        }),
    });

    const quotaRemaining =
      routed.tier <= 3
        ? await recordAiUsage({
            actor,
            endpoint: "explain",
            engineUsed: routed.engineUsed,
          })
        : actor.remaining;

    if (routed.tier <= 3) {
      void writeAiCache({
        cacheKey,
        endpoint: "explain",
        payload: routed.data,
      });
    }

    return NextResponse.json({
      explanation: routed.data,
      meta: {
        engineUsed: routed.engineUsed,
        engineLabel: formatEngineDisplayLabel(routed.engineUsed),
        cached: false,
        quotaRemaining,
        quotaLimit: actor.limit,
        isGuest: actor.isGuest,
      },
    });
  } catch {
    return NextResponse.json(
      {
        error: "Penjelasan belum dapat dibuat saat ini. Silakan coba lagi.",
        code: "EXPLAIN_FAILED",
      },
      { status: 500 }
    );
  }
}
