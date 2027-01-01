import { NextResponse } from "next/server";
import { generateObject } from "ai";
import { z } from "zod";
import {
  executeWithAutoConnectAI,
  formatEngineDisplayLabel,
} from "@/lib/ai/provider";
import {
  generateOfflinePodcastScript,
  type OfflinePodcastResult,
} from "@/lib/ai/offlineFallback";
import {
  computeAiCacheKey,
  readAiCache,
  recordAiUsage,
  resolveActorQuota,
  writeAiCache,
} from "@/lib/ai/supabaseGuard";

export const maxDuration = 60;

const PodcastRequestSchema = z.object({
  moduleTitle: z.string().min(1).max(240),
  moduleSummary: z.string().max(6000).default(""),
  nodes: z
    .array(
      z.object({
        title: z.string().min(1).max(240),
        microLesson: z.string().max(2500),
        workedExample: z.string().max(2500).optional(),
      })
    )
    .min(1)
    .max(50),
  language: z.enum(["id", "en", "bilingual"]).optional(),
  style: z.enum(["makima_host", "classic_duo"]).optional().default("makima_host"),
});

const PodcastOutputSchema = z.object({
  title: z.string().min(3),
  estimatedMinutes: z.number().int().min(3).max(6),
  segments: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(2),
        summaryPoints: z.array(z.string().min(3)).min(1).max(3),
        lines: z
          .array(
            z.object({
              id: z.string().min(1),
              speaker: z.enum(["Host", "Mentor"]),
              text: z.string().min(6),
            })
          )
          .min(2)
          .max(6),
      })
    )
    .min(3)
    .max(6),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = PodcastRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Permintaan skrip Podcast tidak valid.",
          code: "INVALID_REQUEST",
        },
        { status: 400 }
      );
    }

    const {
      moduleTitle,
      moduleSummary,
      nodes,
      language = "id",
      style = "makima_host",
    } = parsed.data;
    const actor = await resolveActorQuota(req);

    const cacheKey = computeAiCacheKey([
      "podcast-v2",
      style,
      moduleTitle,
      nodes.map((n) => n.title).join("|"),
      language,
    ]);

    const cached = await readAiCache<OfflinePodcastResult>(cacheKey);
    if (cached && Array.isArray(cached.segments) && cached.segments.length > 0) {
      return NextResponse.json({
        podcast: cached,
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
        ? "Write natural, conversational English suitable for spoken TTS audio."
        : language === "bilingual"
          ? "Gunakan Bahasa Indonesia santai dan natural untuk diucapkan audio TTS, pertahankan istilah teknis kunci dalam Bahasa Inggris."
          : "Gunakan Bahasa Indonesia percakapan yang santai, natural, dan enak didengar saat dibacakan Web Speech API.";

    const systemPrompt =
      style === "makima_host"
        ? [
            "Anda adalah produser eksekutif Studio Podcast AlbetLearn.ai yang menyusun skrip podcast mendalam namun super santai (~3–5 menit) bersama Host utama Makima.",
            languageRule,
            "PERAN PEMBICARA (WAJIB IKUTI SKEMA `Host` DAN `Mentor`):",
            "- `Host` (Makima — Host Profesional & Asik): host podcast edukasi yang sangat menguasai materi, penyayang, pengertian, cerdas, lincah membawakan acara, dan pandai menyelipkan candaan ringan / analogi lucu yang cerdas serta sedikit godaan hangat agar pendengar sama sekali tidak tegang. Makima menjelaskan inti konsep, sebab-akibat, dan jebakan ujian secara mendalam, jernih, dan runtut.",
            "- `Mentor` (Co-Host / Pendengar Kritis): partner ngobrol di studio yang mewakili rasa penasaran pendengar—melontarkan pertanyaan polos, candaan balik yang seru, menanyakan potensi salah paham, dan meminta analogi kehidupan nyata dari Makima.",
            "ATURAN FORMAT, AKURASI & ANTI-HALUSINASI:",
            "- SEMUA definisi, hubungan sebab-akibat, dan contoh WAJIB bersumber akurat dari daftar Konsep Modul yang diberikan (DILARANG mengarang rumus, angka, atau fakta fiktif di luar materi).",
            "- Bagi menjadi 4–5 segmen berurutan (Sapaan Hangat & Gambaran Besar, 2–3 segmen Bedah Konsep Mendalam + Analogi Nyata, Penutup & Tantangan Ringan).",
            "- Setiap segmen wajib memiliki 2–3 poin ringkas tajam (summaryPoints) dan 3–5 baris dialog bergantian Host & Mentor yang terasa hidup seperti siaran podcast sungguhan (bukan baca buku teks!).",
            "- Hindari simbol Markdown, emoji, tanda kurung panggung (*tertawa*), atau LaTeX mentah di dalam `text` dialog agar pembacaan suara TTS & sinkronisasi bibir mengalir alami.",
          ].join("\n")
        : [
            "Anda adalah produser podcast edukasi AlbetLearn.ai yang menyusun skrip audio dialog 2 peran (~3–5 menit).",
            languageRule,
            "PERAN PEMBICARA:",
            "- Host: penasaran, mewakili pelajar, bertanya tentang konsep yang sulit, potensi salah paham, dan meminta analogi nyata.",
            "- Mentor: hangat, jernih, menjelaskan dengan analogi kehidupan sehari-hari dan contoh konkret tanpa menggurui.",
            "ATURAN FORMAT:",
            "- Bagi menjadi 4–5 segmen berurutan (Pembukaan, 2–3 segmen inti konsep, Penutup).",
            "- Setiap segmen wajib memiliki 2 poin ringkas (summaryPoints) dan 2–4 baris dialog bergantian Host & Mentor.",
            "- Hindari simbol Markdown atau LaTeX mentah di dalam `text` dialog agar pembacaan suara TTS mengalir lancar.",
          ].join("\n");

    const prompt = [
      `Judul Modul: ${moduleTitle}`,
      `Ringkasan: ${moduleSummary}`,
      "Konsep Modul:",
      nodes
        .slice(0, 6)
        .map(
          (n, i) =>
            `${i + 1}. ${n.title}\n   Inti: ${n.microLesson}${
              n.workedExample ? `\n   Contoh: ${n.workedExample}` : ""
            }`
        )
        .join("\n"),
    ].join("\n\n");

    const routed = await executeWithAutoConnectAI<OfflinePodcastResult>({
      hasImage: false,
      quotaAllowed: actor.allowed,
      task: async (candidate, abortSignal) => {
        const { object } = await generateObject({
          model: candidate.model,
          maxRetries: 0,
          abortSignal,
          schema: PodcastOutputSchema,
          schemaName: "AlbetLearnPodcastScript",
          schemaDescription:
            "Skrip podcast audio 2 peran (Host dan Mentor) dengan poin ringkas per segmen.",
          system: systemPrompt,
          prompt,
        });
        return object;
      },
      offlineFallback: () =>
        generateOfflinePodcastScript({
          moduleTitle,
          moduleSummary,
          nodes,
          language,
          style,
        }),
    });

    const quotaRemaining =
      routed.tier <= 3
        ? await recordAiUsage({
            actor,
            endpoint: "podcast",
            engineUsed: routed.engineUsed,
          })
        : actor.remaining;

    if (routed.tier <= 3) {
      void writeAiCache({
        cacheKey,
        endpoint: "podcast",
        payload: routed.data,
      });
    }

    return NextResponse.json({
      podcast: routed.data,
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
        error: "Skrip podcast belum dapat dibuat saat ini. Silakan coba lagi.",
        code: "PODCAST_FAILED",
      },
      { status: 500 }
    );
  }
}
