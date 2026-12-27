import { NextResponse } from "next/server";
import { generateObject } from "ai";
import { z } from "zod";
import {
  executeWithAutoConnectAI,
  formatEngineDisplayLabel,
} from "@/lib/ai/provider";
import {
  generateOfflineChatReply,
  type OfflineChatReplyResult,
} from "@/lib/ai/offlineFallback";
import {
  computeAiCacheKey,
  readAiCache,
  recordAiUsage,
  resolveActorQuota,
  writeAiCache,
} from "@/lib/ai/supabaseGuard";

export const maxDuration = 60;

const ChatRequestSchema = z.object({
  moduleTitle: z.string().min(1).max(200),
  moduleSummary: z.string().max(4000).default(""),
  sourceExcerpt: z.string().max(6000).optional(),
  nodeSummaries: z
    .array(
      z.object({
        title: z.string().max(160),
        summary: z.string().max(800),
      })
    )
    .max(20)
    .optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(1500),
      })
    )
    .max(12)
    .optional(),
  message: z.string().min(1).max(1200),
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

const ChatOutputSchema = z.object({
  reply: z
    .string()
    .min(1)
    .describe(
      "Jawaban Tutor AI terstruktur dalam Markdown rapi (dukung LaTeX $...$ dan blok kode bila relevan)."
    ),
  suggestedFollowUps: z
    .array(z.string().min(2).max(80))
    .min(2)
    .max(3)
    .describe("2–3 chip pertanyaan lanjutan singkat untuk pelajar."),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = ChatRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Pesan obrolan Tutor AI tidak valid.",
          code: "INVALID_REQUEST",
        },
        { status: 400 }
      );
    }

    const {
      moduleTitle,
      moduleSummary,
      sourceExcerpt = "",
      nodeSummaries = [],
      history = [],
      message,
      subjectDomain = "auto",
      language = "id",
    } = parsed.data;

    const actor = await resolveActorQuota(req);

    const cacheKey = computeAiCacheKey([
      "tutor-chat-v1",
      actor.userId || "guest",
      moduleTitle,
      message.trim().toLowerCase(),
      history
        .slice(-2)
        .map((h) => `${h.role}:${h.content.slice(0, 120)}`)
        .join("|"),
      language,
    ]);

    const cached = await readAiCache<OfflineChatReplyResult>(cacheKey);
    if (cached && typeof cached.reply === "string") {
      return NextResponse.json({
        reply: cached.reply,
        suggestedFollowUps: cached.suggestedFollowUps ?? [],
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
        ? "Answer in clear, helpful English."
        : language === "bilingual"
          ? "Jawab dalam Bahasa Indonesia yang jernih dengan istilah teknis kunci dalam Bahasa Inggris."
          : "Jawab dalam Bahasa Indonesia yang jernih, terstruktur, dan ramah.";

    const nodesContext = nodeSummaries
      .slice(0, 10)
      .map((n, i) => `${i + 1}. ${n.title}: ${n.summary}`)
      .join("\n");

    const historyText = history
      .slice(-6)
      .map((m) => `${m.role === "user" ? "Pelajar" : "Tutor"}: ${m.content}`)
      .join("\n");

    const systemPrompt = [
      "Anda adalah Tutor AI 24/7 milik AlbetLearn.ai yang mendampingi pelajar di panel split-screen.",
      languageRule,
      "ATURAN JAWABAN:",
      "- Dasarkan jawaban pada konteks modul & dokumen sumber yang diberikan; jangan mengarang fakta di luar materi jika tidak diminta.",
      "- Ringkas, padat, mudah dipindai (gunakan blok '> **Inti:** ...', daftar bernomor, bold kata kunci, dan LaTeX $...$ bila ada rumus).",
      "- Langsung ke inti jawaban tanpa pembukaan basa-basi.",
    ].join("\n");

    const prompt = [
      `Modul: ${moduleTitle} (Domain: ${subjectDomain})`,
      moduleSummary ? `Ringkasan Modul: ${moduleSummary}` : "",
      nodesContext ? `Daftar Konsep:\n${nodesContext}` : "",
      sourceExcerpt ? `Cuplikan Sumber Asli:\n${sourceExcerpt.slice(0, 3000)}` : "",
      historyText ? `Riwayat Obrolan Terakhir:\n${historyText}` : "",
      `Pertanyaan Pelajar: ${message.trim()}`,
    ]
      .filter(Boolean)
      .join("\n\n");

    const routed = await executeWithAutoConnectAI<OfflineChatReplyResult>({
      hasImage: false,
      quotaAllowed: actor.allowed,
      task: async (candidate) => {
        const { object } = await generateObject({
          model: candidate.model,
          maxRetries: 0,
          schema: ChatOutputSchema,
          schemaName: "AlbetLearnTutorChat",
          schemaDescription:
            "Balasan Tutor AI kontekstual dalam Markdown/LaTeX beserta saran pertanyaan lanjutan.",
          system: systemPrompt,
          prompt,
        });
        return {
          reply: object.reply.trim(),
          suggestedFollowUps: object.suggestedFollowUps,
        };
      },
      offlineFallback: () =>
        generateOfflineChatReply({
          moduleTitle,
          moduleSummary,
          sourceExcerpt,
          nodeSummaries,
          message,
          language,
        }),
    });

    const quotaRemaining =
      routed.tier <= 3
        ? await recordAiUsage({
            actor,
            endpoint: "chat",
            engineUsed: routed.engineUsed,
          })
        : actor.remaining;

    if (routed.tier <= 3) {
      void writeAiCache({
        cacheKey,
        endpoint: "chat",
        payload: routed.data,
      });
    }

    return NextResponse.json({
      reply: routed.data.reply,
      suggestedFollowUps: routed.data.suggestedFollowUps,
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
        error: "Tutor AI belum dapat membalas saat ini. Silakan coba lagi.",
        code: "CHAT_FAILED",
      },
      { status: 500 }
    );
  }
}
