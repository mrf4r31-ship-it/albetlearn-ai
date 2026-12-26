import { NextResponse } from "next/server";
import { generateObject } from "ai";
import {
  AIProviderConfigError,
  getAIProviderStatus,
  resolveAIModel,
} from "@/lib/ai/provider";
import {
  IngestRequestSchema,
  ModuleOutputSchema,
  sanitizeModuleOutput,
  type IngestSettings,
} from "@/lib/ai/schemas";

const MAX_INPUT_CHARS = 65_000;

function buildSystemPrompt(settings: IngestSettings): string {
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
  const targetQuizzes = learningModes.quiz ? extraction.targetQuizCount : 0;
  const defaultFireWeight = cognitive
    ? Number((cognitive.fireCreditWeight / 100).toFixed(2))
    : 0.35;

  return [
    "Anda adalah arsitek kurikulum kognitif AlbetLearn.ai yang memecah materi belajar menjadi modul adaptif terstruktur.",
    languageRule,
    depthRule,
    quizFormatRule,
    tutorStyleRule,
    "",
    "ATURAN KETAT STRUKTUR OUTPUT:",
    `- Mode belajar aktif pengguna: [${activeModesList || "graph"}].`,
    `- Hasilkan sekitar ${extraction.targetNodeCount} node konsep (urut dari fondasi ke lanjutan), masing-masing dengan id 'node-1', 'node-2', dst., examWeight (1–5), dan mastery: 0.`,
    `- Bangun array edges sebagai Directed Acyclic Graph (DAG) prasyarat TANPA SIKLUS (source = prasyarat, target = konsep lanjutan, fireWeight sekitar ${defaultFireWeight} pada rentang 0.1–1.0).`,
    targetCards > 0
      ? `- Hasilkan sekitar ${targetCards} flashcards atomik (setiap kartu menguji tepat 1 konsep spesifik dengan hint bermanfaat).`
      : "- Mode Active Recall & Cram sedang nonaktif: kembalikan flashcards sebagai array kosong [].",
    targetQuizzes > 0
      ? `- Hasilkan sekitar ${targetQuizzes} soal quizzes untuk diagnosis pemahaman dan deteksi miskonsepsi.`
      : "- Mode Interleaved Quiz sedang nonaktif: kembalikan quizzes sebagai array kosong [].",
    "- Selalu sertakan cramSummary (ringkasan kilat H-1 berupa poin-poin padat siap hafal) dan minimal 2 mnemonics yang benar-benar membantu daya ingat.",
    "- Pastikan semua nodeId di flashcards dan quizzes, serta source/target di edges, merujuk persis pada id yang ada di nodes.",
    "- Jangan pernah mengarang fakta di luar konteks materi jika materi sudah spesifik; tetap setia pada sumber.",
  ].join("\n");
}

export async function GET() {
  const status = getAIProviderStatus();
  return NextResponse.json(status);
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsedReq = IngestRequestSchema.safeParse(body);

    if (!parsedReq.success) {
      return NextResponse.json(
        {
          error:
            parsedReq.error.issues[0]?.message ??
            "Permintaan ingesti tidak valid.",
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

    const hasImage = Boolean(imageDataUrl);
    const resolved = resolveAIModel({ hasImage });

    if (hasImage && !resolved.supportsVision) {
      return NextResponse.json(
        {
          error: `Provider ${resolved.provider.toUpperCase()} (${resolved.modelId}) saat ini belum dikonfigurasi untuk input gambar/foto. Gunakan Gemini (gemini-2.5-flash) atau atur GROQ_VISION_MODEL / OLLAMA_VISION_MODEL di .env.local.`,
          code: "VISION_NOT_SUPPORTED",
        },
        { status: 400 }
      );
    }

    const systemPrompt = buildSystemPrompt(settings);
    const clippedText = textContent
      ? textContent.slice(0, MAX_INPUT_CHARS)
      : "";
    const wasTruncated = Boolean(
      textContent && textContent.length > MAX_INPUT_CHARS
    );

    const headerNote = [
      sourceName ? `Sumber file: ${sourceName} (${sourceType.toUpperCase()})` : `Sumber: ${sourceType.toUpperCase()}`,
      pageRangeLabel ? `Cakupan halaman: ${pageRangeLabel}` : null,
      wasTruncated
        ? `Catatan: teks dipotong otomatis pada ${MAX_INPUT_CHARS.toLocaleString("id-ID")} karakter pertama agar muat jendela konteks.`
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

    const { object } = await generateObject({
      model: resolved.model,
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

    const sanitized = sanitizeModuleOutput(object);

    return NextResponse.json({
      module: sanitized,
      meta: {
        provider: resolved.provider,
        modelId: resolved.modelId,
        truncated: wasTruncated,
      },
    });
  } catch (err) {
    if (err instanceof AIProviderConfigError) {
      return NextResponse.json(
        {
          error: err.message,
          code: "API_KEY_MISSING",
          provider: err.provider,
          missingEnvVar: err.missingEnvVar,
        },
        { status: 503 }
      );
    }

    const message =
      err instanceof Error ? err.message : "Terjadi kesalahan saat ekstraksi AI.";

    // Provide friendly error when connection to local Ollama or upstream provider fails
    const isAuthError =
      /api[_\s-]?key|unauthorized|401|403|invalid_api_key/i.test(message);
    const isNetworkError =
      /ECONNREFUSED|fetch failed|ENOTFOUND|ETIMEDOUT/i.test(message);

    if (isAuthError) {
      return NextResponse.json(
        {
          error:
            "Autentikasi API key AI ditolak. Periksa kembali nilai API key Anda di .env.local, atau gunakan 'Muat Modul Demo Instan'.",
          code: "API_AUTH_ERROR",
        },
        { status: 401 }
      );
    }

    if (isNetworkError) {
      return NextResponse.json(
        {
          error:
            "Tidak dapat terhubung ke layanan AI (periksa koneksi internet atau pastikan server Ollama lokal sedang berjalan). Anda tetap dapat menggunakan 'Muat Modul Demo Instan' secara offline.",
          code: "AI_NETWORK_ERROR",
        },
        { status: 503 }
      );
    }

    return NextResponse.json(
      {
        error: `Gagal mengekstrak materi dengan AI: ${message}`,
        code: "INGEST_FAILED",
      },
      { status: 500 }
    );
  }
}
