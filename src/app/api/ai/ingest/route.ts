import { NextResponse } from "next/server";
import { generateObject } from "ai";
import {
  executeWithAutoConnectAI,
  getAIProviderStatus,
} from "@/lib/ai/provider";
import {
  generateOfflineModuleOutput,
  type SubjectDomainHint,
} from "@/lib/ai/offlineFallback";
import {
  computeAiCacheKey,
  readAiCache,
  recordAiUsage,
  resolveActorQuota,
  writeAiCache,
} from "@/lib/ai/supabaseGuard";
import {
  IngestRequestSchema,
  ModuleOutputSchema,
  sanitizeModuleOutput,
  type IngestSettings,
  type ModuleOutput,
} from "@/lib/ai/schemas";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_INPUT_CHARS = 65_000;

function buildSystemPrompt(
  settings: IngestSettings,
  subjectInstruction?: string
): string {
  const { extraction, learningModes, cognitive } = settings;

  const languageRule =
    extraction.language === "id"
      ? "Gunakan Bahasa Indonesia yang jernih, akademis namun mudah dicerna."
      : extraction.language === "en"
        ? "Write all outputs in clear, precise academic English."
        : "Gunakan format bilingual (Bahasa Indonesia sebagai utama dengan istilah teknis kunci dalam Bahasa Inggris).";

  const depthRule =
    extraction.depth === "ringkas"
      ? "Kedalaman RINGKAS: microLesson 2–3 kalimat padat langsung ke inti, workedExample singkat dan to-the-point."
      : extraction.depth === "seimbang"
        ? "Kedalaman SEIMBANG: microLesson 4–6 kalimat terstruktur dengan penalaran jelas, workedExample langkah demi langkah."
        : "Kedalaman MENDALAM: microLesson komprehensif (mencakup intuisi, mekanisme, batas kasus, dan miskonsepsi umum), workedExample detail dan analitis.";

  const quizFormatRule =
    extraction.quizFormat === "pilihan_ganda"
      ? "Prioritaskan soal bertipe 'pilihan_ganda' (wajib 4 opsi masuk akal dengan pengecoh berbasis miskonsepsi nyata)."
      : extraction.quizFormat === "esai"
        ? "Prioritaskan soal bertipe 'esai' dan 'studi_kasus' (options kosong [], correctAnswer berisi kunci rubrik padat)."
        : "Campur tipe soal secara proporsional ('pilihan_ganda', 'benar_salah', 'esai', 'studi_kasus').";

  const tutorStyleRule =
    extraction.tutorStyle === "socratic"
      ? "Gaya penjelasan Socratic: pancing pemahaman sebab-akibat dan koreksi asumsi keliru."
      : extraction.tutorStyle === "analogi"
        ? "Gaya penjelasan Analogi: sertakan analogi intuitif yang kuat dalam microLesson dan explanation."
        : "Gaya penjelasan Langsung: lugas, terstruktur, dan tanpa basa-basi.";

  const activeModesList = Object.entries(learningModes)
    .filter(([, enabled]) => enabled)
    .map(([key]) => key)
    .join(", ");

  const targetCards =
    learningModes.recall || learningModes.cram ? extraction.targetCardCount : 0;
  const targetQuizzes = learningModes.quiz
    ? settings.session?.quizQuestionCount ?? extraction.targetQuizCount ?? 10
    : 0;
  const quizDifficulty = settings.session?.quizDifficulty ?? "medium";
  const quizDifficultyNote =
    quizDifficulty === "easy"
      ? "Set tingkat kesulitan kuis ke 'easy' (C1–C2: definisi & identifikasi langsung)."
      : quizDifficulty === "hard"
        ? "Set tingkat kesulitan kuis ke 'hard' (C4–C6: HOTS multi-langkah, studi kasus, pengecoh mirip)."
        : quizDifficulty === "adaptive"
          ? "Bagi tingkat kesulitan kuis secara bertahap ('easy', 'medium', 'hard') sesuai kompleksitas node."
          : "Set tingkat kesulitan kuis ke 'medium' (C3: penerapan konsep & analisis standar).";
  const defaultFireWeight = cognitive
    ? Number((cognitive.fireCreditWeight / 100).toFixed(2))
    : 0.35;

  return [
    "Anda adalah arsitek kurikulum kognitif AlbetLearn.ai yang memecah materi belajar menjadi modul adaptif terstruktur.",
    languageRule,
    depthRule,
    quizFormatRule,
    tutorStyleRule,
    subjectInstruction ? `\nADAPTASI PROFIL MATERI:\n${subjectInstruction}` : "",
    "",
    "ATURAN KETAT STRUKTUR OUTPUT:",
    `- Mode belajar aktif pengguna: [${activeModesList || "graph"}].`,
    `- Hasilkan sekitar ${extraction.targetNodeCount} node konsep (urut dari fondasi ke lanjutan), masing-masing dengan id 'node-1', 'node-2', dst., examWeight (1–5), dan mastery: 0.`,
    `- Bangun array edges sebagai Directed Acyclic Graph (DAG) prasyarat TANPA SIKLUS (source = prasyarat, target = konsep lanjutan, fireWeight sekitar ${defaultFireWeight} pada rentang 0.1–1.0).`,
    targetCards > 0
      ? `- Hasilkan sekitar ${targetCards} flashcards atomik (setiap kartu menguji tepat 1 konsep spesifik dengan hint bermanfaat).`
      : "- Mode Active Recall & Cram sedang nonaktif: kembalikan flashcards sebagai array kosong [].",
    targetQuizzes > 0
      ? `- Hasilkan sekitar ${targetQuizzes} soal quizzes untuk diagnosis pemahaman dan deteksi miskonsepsi. ${quizDifficultyNote} Wajib isi field difficulty pada setiap soal.`
      : "- Mode Interleaved Quiz sedang nonaktif: kembalikan quizzes sebagai array kosong [].",
    "- Selalu sertakan cramSummary (ringkasan kilat H-1 berupa poin-poin padat siap hafal) dan minimal 2 mnemonics yang benar-benar membantu daya ingat.",
    "- Pastikan semua nodeId di flashcards dan quizzes, serta source/target di edges, merujuk persis pada id yang ada di nodes.",
    "- Jangan pernah mengarang fakta di luar konteks materi jika materi sudah spesifik; tetap setia pada sumber.",
  ]
    .filter(Boolean)
    .join("\n");
}

export async function GET(request: Request) {
  const [status, quota] = await Promise.all([
    getAIProviderStatus(),
    resolveActorQuota(request),
  ]);
  return NextResponse.json(
    {
      ...status,
      isGuest: quota.isGuest,
      quotaRemaining: quota.remaining,
      quotaLimit: quota.limit,
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        Pragma: "no-cache",
      },
    }
  );
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const parsedReq = IngestRequestSchema.safeParse(body);

    if (!parsedReq.success) {
      return NextResponse.json(
        {
          error:
            parsedReq.error.issues[0]?.message ??
            "Permintaan ekstraksi materi belum lengkap.",
          code: "INVALID_REQUEST",
        },
        { status: 400 }
      );
    }

    const {
      sourceType,
      sourceName,
      textContent,
      imageDataUrl,
      imageMimeType,
      pageRangeLabel,
      settings,
    } = parsedReq.data;

    const subjectDomain: SubjectDomainHint =
      typeof body.subjectDomain === "string" &&
      ["auto", "stem", "programming", "conceptual", "language", "humanities"].includes(
        body.subjectDomain
      )
        ? (body.subjectDomain as SubjectDomainHint)
        : "auto";

    const subjectInstruction =
      typeof body.subjectInstruction === "string"
        ? body.subjectInstruction
        : undefined;

    const actor = await resolveActorQuota(req);
    const hasImage = Boolean(imageDataUrl);
    const clippedText = textContent
      ? textContent.slice(0, MAX_INPUT_CHARS)
      : "";
    const wasTruncated = Boolean(
      textContent && textContent.length > MAX_INPUT_CHARS
    );

    const cacheKey = computeAiCacheKey([
      actor.userId || "guest",
      clippedText || imageDataUrl?.slice(0, 12_000) || sourceName || "",
      JSON.stringify(settings.extraction),
      JSON.stringify(settings.learningModes),
      JSON.stringify(settings.session ?? {}),
      subjectDomain,
    ]);

    // Check cache first: hit does not call LLM and does not deduct quota
    const cachedModule = await readAiCache<ModuleOutput>(cacheKey);
    if (cachedModule) {
      const validatedCached = ModuleOutputSchema.safeParse(cachedModule);
      if (validatedCached.success) {
        return NextResponse.json({
          module: sanitizeModuleOutput(validatedCached.data),
          meta: {
            engineUsed: "cache",
            cached: true,
            quotaRemaining: actor.remaining,
            quotaLimit: actor.limit,
            isGuest: actor.isGuest,
            truncated: wasTruncated,
          },
        });
      }
    }

    const systemPrompt = buildSystemPrompt(settings, subjectInstruction);
    const headerNote = [
      sourceName
        ? `Sumber file: ${sourceName} (${sourceType.toUpperCase()})`
        : `Sumber: ${sourceType.toUpperCase()}`,
      pageRangeLabel ? `Cakupan halaman: ${pageRangeLabel}` : null,
      wasTruncated
        ? `Catatan: teks dipotong otomatis pada ${MAX_INPUT_CHARS.toLocaleString(
            "id-ID"
          )} karakter pertama.`
        : null,
    ]
      .filter(Boolean)
      .join("\n");

    const userContentParts: (
      | { type: "text"; text: string }
      | { type: "image"; image: string; mediaType?: string }
    )[] = [];

    if (hasImage && imageDataUrl) {
      userContentParts.push({
        type: "text",
        text: `${headerNote}\n\nBaca seluruh teks, diagram, rumus, dan catatan pada gambar berikut secara teliti, lalu ekstrak menjadi modul pembelajaran adaptif sesuai skema.${
          clippedText ? `\n\nCatatan tambahan pengguna:\n${clippedText}` : ""
        }`,
      });
      userContentParts.push({
        type: "image",
        image: imageDataUrl,
        mediaType: imageMimeType,
      });
    } else {
      userContentParts.push({
        type: "text",
        text: `${headerNote}\n\nEkstrak materi berikut menjadi modul pembelajaran adaptif terstruktur sesuai skema:\n\n---\n${clippedText}\n---`,
      });
    }

    const routed = await executeWithAutoConnectAI<ModuleOutput>({
      hasImage,
      quotaAllowed: actor.allowed,
      task: async (candidate) => {
        const { object } = await generateObject({
          model: candidate.model,
          maxRetries: 0,
          schema: ModuleOutputSchema,
          schemaName: "AlbetLearnModuleOutput",
          schemaDescription:
            "Modul pembelajaran adaptif AlbetLearn.ai berisi DAG konsep, flashcards, kuis diagnosis, ringkasan cram H-1, dan mnemonik.",
          system: systemPrompt,
          messages: [
            {
              role: "user",
              content: userContentParts,
            },
          ],
        });
        return sanitizeModuleOutput(object);
      },
      offlineFallback: () =>
        generateOfflineModuleOutput({
          textContent: clippedText,
          sourceName,
          settings,
          subjectDomain,
        }),
    });

    const quotaRemaining =
      routed.tier <= 3
        ? await recordAiUsage({
            actor,
            endpoint: "ingest",
            engineUsed: routed.engineUsed,
          })
        : actor.remaining;

    if (routed.tier <= 3) {
      void writeAiCache({
        cacheKey,
        endpoint: "ingest",
        payload: routed.data,
      });
    }

    return NextResponse.json({
      module: routed.data,
      meta: {
        engineUsed: routed.engineUsed,
        cached: false,
        quotaRemaining,
        quotaLimit: actor.limit,
        isGuest: actor.isGuest,
        truncated: wasTruncated,
      },
    });
  } catch {
    return NextResponse.json(
      {
        error:
          "Permintaan ekstraksi belum dapat diproses saat ini. Coba lagi sebentar lagi.",
        code: "INGEST_FAILED",
      },
      { status: 500 }
    );
  }
}
