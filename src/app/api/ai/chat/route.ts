import { NextResponse } from "next/server";
import { generateObject, generateText } from "ai";
import { z } from "zod";
import type { AgentAction } from "@/lib/companion/agentActions";
import {
  executeWithAutoConnectAI,
  formatEngineDisplayLabel,
} from "@/lib/ai/provider";
import {
  generateOfflineChatReply,
  type OfflineChatReplyResult,
} from "@/lib/ai/offlineFallback";
import {
  buildMakimaStateContextInstruction,
  getPersonaToneInstruction,
  MAKIMA_NAME,
  MAKIMA_SYSTEM_PROMPT,
  type PersonaTonePreset,
} from "@/lib/companion/makimaPersona";
import {
  computeAiCacheKey,
  readAiCache,
  recordAiUsage,
  resolveActorQuota,
  writeAiCache,
} from "@/lib/ai/supabaseGuard";

export const maxDuration = 60;

const ChatRequestSchema = z.object({
  moduleTitle: z.string().min(1).max(240),
  moduleSummary: z.string().max(6000).default(""),
  sourceExcerpt: z.string().max(6000).optional(),
  nodeSummaries: z
    .array(
      z.object({
        title: z.string().max(240),
        summary: z.string().max(2000),
      })
    )
    .max(50)
    .optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(4000),
      })
    )
    .max(12)
    .optional(),
  message: z.string().min(1).max(2000),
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
  personaTone: z.enum(["flirty_soft", "warm_calm", "pro_casual"]).optional(),
  teacherMode: z.boolean().optional(),
  attachment: z
    .object({
      name: z.string().min(1).max(200),
      kind: z.string().max(40).default("file"),
      textContent: z.string().max(18_000).optional(),
      imageDataUrl: z.string().startsWith("data:image/").max(3_200_000).optional(),
      pageInfo: z.string().max(80).optional(),
    })
    .optional(),
  bondLevel: z.number().min(1).max(99).optional(),
  angerStage: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).optional(),
  screenSnapshot: z
    .object({
      activeView: z.string().max(120).optional(),
      visibleHeading: z.string().max(160).optional(),
      selectedText: z.string().max(700).optional(),
      visibleExcerpt: z.string().max(2600).optional(),
      visibleActions: z.array(z.string().max(60)).max(15).optional(),
      capturedAt: z.number().optional(),
    })
    .optional(),
});

const TutorAgentActionSchema = z.object({
  type: z.enum([
    "navigate",
    "select_module",
    "create_flashcards",
    "create_quizzes",
    "create_concept_node",
    "append_note",
    "mark_node_mastered",
    "update_setting",
    "create_module",
    "resize_companion",
    "control_companion",
    "manage_module",
    "interact_screen",
    "control_pomodoro",
  ]),
  label: z.string().max(120).optional(),
  target: z.string().max(40).optional(),
  moduleQuery: z.string().max(200).optional(),
  openWorkspace: z.boolean().optional(),
  cards: z
    .array(
      z.object({
        front: z.string().min(2).max(600),
        back: z.string().min(2).max(1200),
        hint: z.string().max(300).optional(),
        nodeTitle: z.string().max(160).optional(),
      })
    )
    .max(10)
    .optional(),
  questions: z
    .array(
      z.object({
        question: z.string().min(4).max(800),
        options: z.array(z.string().max(300)).max(5).optional(),
        correctAnswer: z.string().min(1).max(400),
        explanation: z.string().max(800).optional(),
        difficulty: z.enum(["easy", "medium", "hard"]).optional(),
        nodeTitle: z.string().max(160).optional(),
      })
    )
    .max(8)
    .optional(),
  title: z.string().max(160).optional(),
  microLesson: z.string().max(1600).optional(),
  workedExample: z.string().max(1200).optional(),
  examWeight: z.number().min(1).max(5).optional(),
  heading: z.string().max(160).optional(),
  markdown: z.string().max(5000).optional(),
  nodeQuery: z.string().max(200).optional(),
  setting: z.string().max(60).optional(),
  value: z.union([z.string(), z.number(), z.boolean()]).optional(),
  textContent: z.string().max(12_000).optional(),
  scalePercent: z.number().min(55).max(165).optional(),
  delta: z.number().min(-60).max(60).optional(),
  voiceSource: z.enum(["gemini", "neural", "elevenlabs", "browser", "mute"]).optional(),
  geminiVoice: z.enum(["auto", "Leda", "Achernar", "Despina", "Aoede", "Kore"]).optional(),
  edgeVoice: z
    .enum(["id-ID-GadisNeural", "ms-MY-YasminNeural"])
    .optional(),
  voicePreset: z.enum(["sweet", "alluring", "natural"]).optional(),
  voiceVolume: z.number().min(0).max(100).optional(),
  pose: z.string().max(40).optional(),
  chatCommand: z.enum(["clear", "new_tab", "test_voice"]).optional(),
  operation: z.string().max(40).optional(),
  newTitle: z.string().max(160).optional(),
  examDate: z.string().max(40).optional(),
  targetText: z.string().max(120).optional(),
  direction: z.enum(["down", "up", "top", "bottom"]).optional(),
  command: z.enum(["start", "pause", "reset"]).optional(),
  minutes: z.number().optional(),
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
  actions: z.array(TutorAgentActionSchema).max(5).optional(),
});

interface TutorChatRouteResult extends OfflineChatReplyResult {
  actions?: AgentAction[];
}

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
      personaTone = "flirty_soft",
      teacherMode = false,
      attachment,
      bondLevel = 1,
      angerStage = 0,
      screenSnapshot,
    } = parsed.data;

    const actor = await resolveActorQuota(req);
    const hasAttachment = Boolean(attachment);
    const hasImage = Boolean(attachment?.imageDataUrl);
    const effectiveTeacherMode = Boolean(teacherMode || hasAttachment);

    const cacheKey = computeAiCacheKey([
      "tutor-chat-makima-v6",
      actor.userId || "guest",
      moduleTitle,
      personaTone,
      String(effectiveTeacherMode),
      attachment?.name ?? "",
      attachment?.textContent?.slice(0, 180) ?? "",
      hasImage ? String(attachment?.imageDataUrl?.length ?? 0) : "",
      String(angerStage),
      screenSnapshot?.visibleHeading ?? "",
      screenSnapshot?.selectedText?.slice(0, 120) ?? "",
      screenSnapshot?.visibleExcerpt?.slice(0, 160) ?? "",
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
      .slice(-12)
      .map((m) => `${m.role === "user" ? "Pelajar" : "Tutor"}: ${m.content}`)
      .join("\n");

    const stateRule = buildMakimaStateContextInstruction({
      bondLevel,
      angerStage,
    });

    const systemPrompt = [
      MAKIMA_SYSTEM_PROMPT,
      getPersonaToneInstruction(personaTone as PersonaTonePreset),
      stateRule,
      languageRule,
      effectiveTeacherMode
        ? [
            "MODE GURU TERBAIK DI DUNIA + AI AGENT PENUH AKTIF:",
            "- Ajarkan dari akar konsep (First Principles) dengan kejelasan seorang profesor/guru privat terbaik di dunia, selalu nyambung dengan riwayat obrolan & layar aktif pengguna.",
            "- Susun jawaban super rapi: 1) `> **Inti Emas:** ...`, 2) Penjelasan bertahap bernomor dengan **istilah kunci ditebalkan**, tabel Markdown bila membandingkan, dan LaTeX `$...$` bila ada rumus, 3) 1 Analogi dunia nyata yang spesifik dengan topiknya, 4) 1 Contoh konkret langkah demi langkah + 1 jebakan ujian, 5) 1 Pertanyaan cek pemahaman singkat.",
            "- Jika pengguna melampirkan file/foto materi atau meminta baca layar, bedah isi nyatanya secara akurat.",
            "- Jika pengguna memerintahkan tindakan di aplikasi (buka fitur/halaman, buat flashcard/kuis/catatan/konsep/modul, klik tombol/opsi di layar, isi input, scroll, atur Pomodoro, ubah suara/ukuran karakter, ubah pengaturan, atau kelola modul), sertakan array `actions` yang sesuai!",
          ].join("\n")
        : [
            "ATURAN JAWABAN PANEL TUTOR + AI AGENT:",
            "- Dasarkan jawaban pada konteks modul, layar aktif, & riwayat obrolan; tangkap kata ganti ('itu', 'tadi', 'bagian ini') agar obrolan selalu cerdas dan nyambung.",
            "- Ringkas, padat, mudah dipindai (gunakan blok '> **Inti:** ...', daftar bernomor, bold kata kunci, dan LaTeX $...$ bila ada rumus).",
            "- Jika pengguna memerintahkan aksi di aplikasi (buka fitur, buat flashcard/kuis/catatan, klik tombol layar, atur Pomodoro/suara/tema/modul), keluarkan array `actions` yang valid.",
          ].join("\n"),
    ]
      .filter(Boolean)
      .join("\n\n");

    const cleanAttachmentText = attachment?.textContent
      ? attachment.textContent
          .replace(/\[(?:halaman|page|slide|hal\.?)\s*\d+(?:\s*[-–]\s*\d+)?\]\s*/gi, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 12_000)
      : "";

    const prompt = [
      `Modul: ${moduleTitle} (Domain: ${subjectDomain})`,
      moduleSummary ? `Ringkasan Modul: ${moduleSummary}` : "",
      nodesContext ? `Daftar Konsep:\n${nodesContext}` : "",
      sourceExcerpt ? `Cuplikan Sumber Asli:\n${sourceExcerpt.slice(0, 3000)}` : "",
      attachment
        ? `File Lampiran Pengguna: ${attachment.name} (${attachment.kind.toUpperCase()}${attachment.pageInfo ? ` · ${attachment.pageInfo}` : ""})`
        : "",
      cleanAttachmentText
        ? `Isi Teks File Lampiran:\n---\n${cleanAttachmentText}\n---`
        : "",
      screenSnapshot?.visibleExcerpt
        ? [
            `LAYAR AKTIF PENGGUNA SAAT INI (LIVE SCREEN READER — ${screenSnapshot.activeView || "Workspace"}):`,
            screenSnapshot.visibleHeading
              ? `- Judul terlihat: ${screenSnapshot.visibleHeading}`
              : "",
            screenSnapshot.selectedText
              ? `- Teks diblok pengguna: "${screenSnapshot.selectedText}"`
              : "",
            `- Konten layar saat ini:\n---\n${screenSnapshot.visibleExcerpt.slice(
              0,
              2000
            )}\n---`,
          ]
            .filter(Boolean)
            .join("\n")
        : "",
      historyText ? `Riwayat Obrolan Terakhir:\n${historyText}` : "",
      `Pertanyaan Pelajar: ${message.trim()}`,
    ]
      .filter(Boolean)
      .join("\n\n");

    const routed = await executeWithAutoConnectAI<TutorChatRouteResult>({
      hasImage,
      quotaAllowed: actor.allowed,
      task: async (candidate, abortSignal) => {
        const imageDataUrl = attachment?.imageDataUrl;
        const inferredMime =
          imageDataUrl?.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/)?.[1] ||
          "image/jpeg";

        const baseCall = {
          model: candidate.model,
          maxRetries: 0,
          abortSignal,
          schema: ChatOutputSchema,
          schemaName: "AlbetLearnTutorChat",
          schemaDescription:
            "Balasan Tutor AI kontekstual dalam Markdown/LaTeX beserta saran pertanyaan lanjutan.",
          system: systemPrompt,
        };

        try {
          const { object } = imageDataUrl
            ? await generateObject({
                ...baseCall,
                messages: [
                  {
                    role: "user",
                    content: [
                      {
                        type: "text",
                        text: `${prompt}\n\nBaca gambar/foto materi terlampir secara teliti lalu jelaskan dengan sistematis seperti guru terbaik di dunia.`,
                      },
                      {
                        type: "image",
                        image: imageDataUrl,
                        mediaType: inferredMime,
                      },
                    ],
                  },
                ],
              })
            : await generateObject({
                ...baseCall,
                prompt,
              });
          return {
            reply: object.reply.trim(),
            suggestedFollowUps: object.suggestedFollowUps,
            actions: Array.isArray(object.actions)
              ? (object.actions as unknown as AgentAction[])
              : undefined,
          };
        } catch (objErr) {
          if (abortSignal.aborted) throw objErr;
          const textRes = imageDataUrl
            ? await generateText({
                model: candidate.model,
                maxRetries: 0,
                abortSignal,
                system: systemPrompt,
                messages: [
                  {
                    role: "user",
                    content: [
                      {
                        type: "text",
                        text: `${prompt}\n\nJelaskan gambar/foto materi ini secara sistematis seperti guru terbaik di dunia.`,
                      },
                      {
                        type: "image",
                        image: imageDataUrl,
                        mediaType: inferredMime,
                      },
                    ],
                  },
                ],
              })
            : await generateText({
                model: candidate.model,
                maxRetries: 0,
                abortSignal,
                system: systemPrompt,
                prompt,
              });
          const plain = textRes.text.trim();
          if (plain.length < 4) throw objErr;
          return {
            reply: plain,
            suggestedFollowUps: [
              "Beri contoh soal & pembahasannya",
              "Ringkas jadi 3 poin ujian",
              "Uji pemahamanku",
            ],
          };
        }
      },
      offlineFallback: () => {
        const base = generateOfflineChatReply({
          moduleTitle: attachment?.name
            ? attachment.name.replace(/\.[^.]+$/, "")
            : moduleTitle,
          moduleSummary: cleanAttachmentText || moduleSummary,
          sourceExcerpt: cleanAttachmentText || sourceExcerpt,
          nodeSummaries,
          message,
          language,
        });
        const closingLine =
          personaTone === "pro_casual"
            ? `_${MAKIMA_NAME}: Pelajari langkah demi langkah dengan tenang. Fokus pada poin intinya terlebih dahulu._`
            : personaTone === "warm_calm"
            ? `_${MAKIMA_NAME}: Pelan-pelan saja ya… aku temani sampai konsep ini benar-benar jernih untukmu._`
            : `_${MAKIMA_NAME}: Pelan-pelan saja, sayang… perhatikan polanya, aku mengawasimu sampai benar-benar paham._`;
        return {
          ...base,
          reply: `${base.reply}\n\n${closingLine}`,
        };
      },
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
      actions: routed.data.actions,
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
