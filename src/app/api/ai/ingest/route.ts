import { NextResponse } from "next/server";
import { generateObject, generateText } from "ai";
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

const MAX_INPUT_CHARS = 36_000;

/**
 * Smart document truncation that preserves:
 * - Opening foundations (first 50%)
 * - Key headings / slide/page markers from the middle section (~25%)
 * - Closing conclusions & summary sections (last 25%)
 */
/**
 * Strips repeated cross-slide institutional headers/footers & standalone page numbers
 * server-side before smart truncation so token budget is spent on real study material.
 */
function stripServerIngestBoilerplate(rawText: string): string {
  const blocks = rawText
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  if (blocks.length < 3) return rawText.trim();

  const minRepeat = Math.max(3, Math.ceil(blocks.length * 0.35));
  const prefixCounts = new Map<string, { raw: string; count: number }>();

  for (const block of blocks) {
    const body = block.replace(/^\[(?:Halaman|Slide|Bab|Hal\.?)\s*\d+[^\]]*\]\s*\n?/i, "");
    const firstLine = body.split("\n")[0]?.trim() ?? "";
    const words = firstLine.split(/\s+/).filter(Boolean);
    for (let len = 4; len <= Math.min(14, words.length); len++) {
      const phrase = words.slice(0, len).join(" ");
      if (phrase.length < 22) continue;
      const key = phrase.toLowerCase();
      const prev = prefixCounts.get(key);
      if (prev) prev.count += 1;
      else prefixCounts.set(key, { raw: phrase, count: 1 });
    }
  }

  const topPrefix = Array.from(prefixCounts.values())
    .filter((entry) => entry.count >= minRepeat)
    .sort((a, b) => b.raw.length - a.raw.length || b.count - a.count)[0];

  if (!topPrefix) return rawText.trim();
  const re = new RegExp(
    topPrefix.raw
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/\s+/g, "\\s+"),
    "gi"
  );
  const cleaned = rawText
    .replace(re, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned.length >= 40 ? cleaned : rawText.trim();
}

function smartTruncateDocumentText(
  rawText: string,
  maxChars: number = MAX_INPUT_CHARS
): { text: string; truncated: boolean } {
  const normalized = stripServerIngestBoilerplate(rawText);
  if (normalized.length <= maxChars) {
    return { text: normalized, truncated: false };
  }

  const headLen = Math.floor(maxChars * 0.5);
  const tailLen = Math.floor(maxChars * 0.25);
  const midBudget = maxChars - headLen - tailLen - 160;

  const head = normalized.slice(0, headLen).trim();
  const tail = normalized.slice(normalized.length - tailLen).trim();
  const middle = normalized.slice(headLen, normalized.length - tailLen);

  // Pull structural markers (headings, slides, pages, numbered points) from middle
  const midLines = middle.split("\n");
  const importantMid: string[] = [];
  let midUsed = 0;

  for (const line of midLines) {
    const t = line.trim();
    if (!t) continue;
    const isStructural =
      /^(\[Halaman|\[Slide|#+|\d+[\.\)]|Bab\s|Bagian\s|Kesimpulan|Ringkasan|Definisi|Rumus)/i.test(
        t
      ) || (t.length >= 12 && t.length <= 120 && t === t.toUpperCase());
    if (isStructural && midUsed + t.length + 1 <= midBudget) {
      importantMid.push(t);
      midUsed += t.length + 1;
    }
  }

  if (midUsed < Math.floor(midBudget * 0.4)) {
    const extraSample = middle
      .slice(0, Math.max(0, midBudget - midUsed))
      .trim();
    if (extraSample) importantMid.push(extraSample);
  }

  const combined = [
    head,
    importantMid.length > 0
      ? `\n[... Ringkasan Bagian Tengah & Heading Penting ...]\n${importantMid.join("\n")}\n`
      : "\n[... Bagian tengah dipadatkan otomatis ...]\n",
    tail,
  ].join("\n");

  return { text: combined.slice(0, maxChars), truncated: true };
}

function buildSystemPrompt(
  settings: IngestSettings,
  subjectInstruction?: string,
  isTopicGenerator?: boolean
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
      : extraction.quizFormat === "benar_salah"
        ? "Prioritaskan soal bertipe 'benar_salah' dengan options ['Benar', 'Salah'] dan pernyataan konseptual tajam."
        : extraction.quizFormat === "esai"
          ? "Prioritaskan soal bertipe 'esai' (options kosong [], correctAnswer berisi kunci rubrik padat)."
          : extraction.quizFormat === "studi_kasus"
            ? "Prioritaskan soal bertipe 'studi_kasus' berbasis skenario nyata HOTS (options kosong [], correctAnswer berisi rubrik analisis)."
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
    isTopicGenerator
      ? "- MODE KURIKULUM DARI TOPIK: Pengguna ingin mempelajari topik dari awal tanpa dokumen sumber. Susun materi kurikulum yang akurat secara ilmiah, runtut dari dasar ke lanjutan, lengkap dengan rumus/contoh konkret, miskonsepsi umum, flashcard atomik, soal kuis bertingkat, lembar cram H-1, dan mnemonik yang kuat."
      : "- Jangan pernah mengarang fakta di luar konteks materi jika materi sudah spesifik; tetap setia pada sumber.",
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
      imageDataUrls,
      imageMimeType,
      pdfDataUrl,
      audioDataUrl,
      audioMimeType,
      pageRangeLabel,
      isTopicGenerator,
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
    const allImages = [
      ...(imageDataUrl ? [imageDataUrl] : []),
      ...(Array.isArray(imageDataUrls) ? imageDataUrls : []),
    ].slice(0, 10);
    const hasImage = allImages.length > 0;
    const hasPdf = Boolean(
      pdfDataUrl && pdfDataUrl.startsWith("data:application/pdf")
    );
    const hasAudio = Boolean(audioDataUrl && audioDataUrl.startsWith("data:audio/"));

    const { text: clippedText, truncated: wasTruncated } = textContent
      ? smartTruncateDocumentText(textContent, MAX_INPUT_CHARS)
      : { text: "", truncated: false };

    const imageFingerprint = allImages
      .map((img) => {
        const len = img.length;
        const mid = Math.max(0, Math.floor(len / 2) - 512);
        return `${len}:${img.slice(0, 512)}:${img.slice(mid, mid + 512)}:${img.slice(-512)}`;
      })
      .join("|");

    const pdfFingerprint = pdfDataUrl
      ? `pdf:${pdfDataUrl.length}:${pdfDataUrl.slice(0, 256)}:${pdfDataUrl.slice(-256)}`
      : "";

    const audioFingerprint = audioDataUrl
      ? `audio:${audioDataUrl.length}:${audioDataUrl.slice(0, 256)}:${audioDataUrl.slice(-256)}`
      : "";

    const cacheKey = computeAiCacheKey([
      actor.userId || "guest",
      clippedText || sourceName || "",
      imageFingerprint,
      pdfFingerprint,
      audioFingerprint,
      JSON.stringify(settings.extraction),
      JSON.stringify(settings.learningModes),
      JSON.stringify(settings.session ?? {}),
      subjectDomain,
      isTopicGenerator ? "topic" : "doc",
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

    const systemPrompt = buildSystemPrompt(
      settings,
      subjectInstruction,
      isTopicGenerator
    );
    const headerNote = [
      sourceName
        ? `Sumber file: ${sourceName} (${sourceType.toUpperCase()})`
        : `Sumber: ${sourceType.toUpperCase()}`,
      pageRangeLabel ? `Cakupan halaman/slide: ${pageRangeLabel}` : null,
      wasTruncated
        ? `Catatan: dokumen panjang diringkas cerdas ke ${MAX_INPUT_CHARS.toLocaleString(
            "id-ID"
          )} karakter inti (awal, heading penting, & akhir).`
        : null,
    ]
      .filter(Boolean)
      .join("\n");

    const userContentParts: (
      | { type: "text"; text: string }
      | { type: "image"; image: string; mediaType?: string }
      | { type: "file"; data: string; mediaType: string }
    )[] = [];

    if (hasAudio && audioDataUrl) {
      const inferredAudioMime =
        audioDataUrl.match(/^data:(audio\/[a-zA-Z0-9.+-]+);base64,/)?.[1] ||
        audioMimeType ||
        "audio/mpeg";
      userContentParts.push({
        type: "text",
        text: `${headerNote}\n\nDengarkan dan transkripsikan inti penjelasan dari rekaman audio/kuliah berikut secara teliti, lalu ekstrak seluruh konsep utama, contoh, flashcard, soal kuis, dan ringkasan cram H-1 menjadi modul pembelajaran adaptif lengkap sesuai skema.${
          clippedText ? `\n\nCatatan konteks tambahan:\n${clippedText}` : ""
        }`,
      });
      userContentParts.push({
        type: "file",
        data: audioDataUrl,
        mediaType: inferredAudioMime,
      });
    } else if (hasPdf && pdfDataUrl) {
      userContentParts.push({
        type: "text",
        text: `${headerNote}\n\nBaca dan analisis langsung dokumen PDF berikut (seluruh teks, rumus, tabel, dan diagramnya) secara teliti, lalu ekstrak menjadi modul pembelajaran adaptif lengkap sesuai skema.${
          clippedText ? `\n\nEkstraksi teks pendamping:\n${clippedText}` : ""
        }`,
      });
      userContentParts.push({
        type: "file",
        data: pdfDataUrl,
        mediaType: "application/pdf",
      });
    } else if (hasImage) {
      userContentParts.push({
        type: "text",
        text: `${headerNote}\n\nBaca seluruh teks, diagram, tabel, rumus, dan catatan pada ${
          allImages.length > 1
            ? `${allImages.length} halaman scan dokumen`
            : "gambar catatan"
        } berikut secara teliti (OCR Vision), lalu ekstrak menjadi modul pembelajaran adaptif lengkap sesuai skema.${
          clippedText ? `\n\nTeks/catatan tambahan yang terbaca:\n${clippedText}` : ""
        }`,
      });
      for (const imgUrl of allImages) {
        const inferredMime =
          imgUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/)?.[1] ||
          imageMimeType ||
          "image/jpeg";
        userContentParts.push({
          type: "image",
          image: imgUrl,
          mediaType: inferredMime,
        });
      }
    } else if (isTopicGenerator) {
      userContentParts.push({
        type: "text",
        text: `${headerNote}\n\nRancang dan susun modul pembelajaran lengkap dari awal secara akurat dan terstruktur berdasarkan permintaan topik berikut:\n\n---\n${clippedText}\n---`,
      });
    } else {
      userContentParts.push({
        type: "text",
        text: `${headerNote}\n\nEkstrak materi berikut menjadi modul pembelajaran adaptif terstruktur sesuai skema:\n\n---\n${clippedText}\n---`,
      });
    }

    const routed = await executeWithAutoConnectAI<ModuleOutput>({
      hasImage: hasImage || hasAudio || hasPdf,
      quotaAllowed: actor.allowed,
      totalBudgetMs: 50_000,
      providerTimeoutsMs: {
        gemini: 32_000,
        groq: 14_000,
        openrouter: 14_000,
      },
      task: async (candidate, abortSignal) => {
        try {
          const { object } = await generateObject({
            model: candidate.model,
            maxRetries: 0,
            abortSignal,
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
        } catch (objErr) {
          // Schema-resilience fallback: if strict structured output fails on a provider,
          // recover valid JSON via generateText before falling back to another tier.
          if (abortSignal.aborted) throw objErr;
          const { text } = await generateText({
            model: candidate.model,
            maxRetries: 0,
            abortSignal,
            system: `${systemPrompt}\n\nPENTING: Kembalikan HANYA 1 objek JSON valid (tanpa markdown codefence) dengan properti: title, summary, nodes (array of {id, title, microLesson, workedExample, examWeight, mastery}), edges (array of {source, target, fireWeight}), flashcards (array of {id, nodeId, front, back, hint}), quizzes (array of {id, nodeId, type, difficulty, question, options, correctAnswer, explanation}), cramSummary, mnemonics (array of {concept, mnemonic, explanation}).`,
            messages: [
              {
                role: "user",
                content: userContentParts,
              },
            ],
          });
          const jsonMatch = text.match(/\{[\s\S]*\}/);
          if (!jsonMatch) throw objErr;
          const parsedJson: unknown = JSON.parse(jsonMatch[0]);
          const validated = ModuleOutputSchema.safeParse(parsedJson);
          if (!validated.success) throw objErr;
          return sanitizeModuleOutput(validated.data);
        }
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
