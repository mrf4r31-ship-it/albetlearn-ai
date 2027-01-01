import { NextResponse } from "next/server";
import { generateObject, generateText } from "ai";
import { z } from "zod";
import {
  hasAppAgentIntent,
  sanitizeAgentActionList,
  type AgentAction,
} from "@/lib/companion/agentActions";
import {
  detectBadBehaviorTease,
  stripControlDirectivesFromReply,
} from "@/lib/companion/integrityGuard";
import {
  executeWithAutoConnectAI,
  formatEngineDisplayLabel,
} from "@/lib/ai/provider";
import {
  buildMakimaSystemPrompt,
  buildOfflineDeepYapReply,
  buildOfflineMakimaReply,
  buildSegmentsFromText,
  detectCompanionReplyMode,
  mapGestureToPose,
  mapVisualPoseToPoseKey,
  normalizeCompanionEmotion,
  normalizeForSpeech,
  normalizeGazeHint,
  normalizeSpeechTone,
  normalizeVisualPoseId,
  type CompanionDepthPreference,
  type CompanionReplyMode,
  type CompanionSpeechSegment,
  type CompanionTriggerType,
  type GestureType,
  type MakimaCompanionResponse,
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

const CompanionRequestSchema = z.object({
  trigger: z
    .enum([
      "home_greet",
      "backlog_high",
      "quiz_correct",
      "quiz_combo",
      "quiz_wrong",
      "boss_start",
      "boss_critical",
      "boss_win",
      "rank_up",
      "quest_complete",
      "streak_up",
      "flashcard_review",
      "blurting_done",
      "note_done",
      "upload_done",
      "revenge_clear",
      "cbt_done",
      "mode_observe",
      "idle",
      "touch",
      "startle",
      "chat",
    ])
    .default("chat"),
  message: z.string().max(2000).optional(),
  preferredDepth: z
    .enum(["ringkas", "santai", "yapping_lengkap"])
    .optional(),
  personaTone: z
    .enum(["flirty_soft", "warm_calm", "pro_casual"])
    .optional(),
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
  replyModeOverride: z.enum(["chat", "explain", "deep_yap"]).optional(),
  context: z
    .object({
      moduleTitle: z.string().max(200).optional(),
      moduleSummary: z.string().max(3200).optional(),
      activeMode: z.string().max(60).optional(),
      currentNodeTitle: z.string().max(200).optional(),
      combo: z.number().optional(),
      dueCount: z.number().optional(),
      rankLabel: z.string().max(80).optional(),
      level: z.number().optional(),
      dailyQuestProgress: z.string().max(80).optional(),
      scorePct: z.number().optional(),
      streakDays: z.number().optional(),
      bossRank: z.string().max(20).optional(),
      bondLevel: z.number().min(1).max(99).optional(),
      angerStage: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).optional(),
      moduleNodes: z
        .array(
          z.object({
            title: z.string().max(200),
            summary: z.string().max(1000),
            masteryPct: z.number().optional(),
            hasMisconception: z.boolean().optional(),
          })
        )
        .max(25)
        .optional(),
      sourceExcerpt: z.string().max(9000).optional(),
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
      availableModules: z
        .array(
          z.object({
            id: z.string().max(120),
            title: z.string().max(200),
            nodeCount: z.number().optional(),
          })
        )
        .max(25)
        .optional(),
    })
    .optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(1600),
      })
    )
    .max(12)
    .optional(),
  recentReplies: z.array(z.string().max(420)).max(6).optional(),
});

const SpeechSegmentSchema = z.object({
  label: z.string().min(1).max(90).default("Penjelasan"),
  text: z.string().min(2).max(1800),
  pose: z.string().optional().default("encourage"),
  speechTone: z.string().optional().default("calm"),
  gesture: z.string().optional().default("soft_nod"),
  pauseMs: z.number().min(100).max(1200).optional().default(260),
});

const LooseAgentActionSchema = z.object({
  type: z.enum([
    "navigate",
    "select_module",
    "create_flashcards",
    "create_quizzes",
    "create_concept_node",
    "append_note",
    "create_quick_capture",
    "mark_node_mastered",
    "adjust_gamification",
    "launch_quiz",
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
  count: z.number().min(3).max(100).optional(),
  quizFormat: z
    .enum(["pilihan_ganda", "benar_salah", "esai", "studi_kasus", "campuran"])
    .optional(),
  difficulty: z.enum(["easy", "medium", "hard", "adaptive"]).optional(),
  focus: z.enum(["all", "weak"]).optional(),
  mode: z.enum(["standard", "boss", "blitz", "revenge"]).optional(),
  freshGenerate: z.boolean().optional(),
  scalePercent: z.number().min(45).max(500).optional(),
  delta: z.number().min(-150).max(250).optional(),
  xpDelta: z.number().min(1).max(50_000).optional(),
  streakDays: z.number().min(0).max(9999).optional(),
  reason: z.string().max(120).optional(),
  voiceSource: z.enum(["gemini", "neural", "elevenlabs", "browser", "mute"]).optional(),
  geminiVoice: z.enum(["auto", "Leda", "Achernar", "Despina", "Aoede", "Kore"]).optional(),
  edgeVoice: z
    .enum(["id-ID-GadisNeural", "ms-MY-YasminNeural"])
    .optional(),
  voicePreset: z.enum(["sweet", "alluring", "natural"]).optional(),
  personaTone: z.enum(["flirty_soft", "warm_calm", "pro_casual"]).optional(),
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
    .max(12)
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
    .max(10)
    .optional(),
  title: z.string().max(160).optional(),
  microLesson: z.string().max(1600).optional(),
  workedExample: z.string().max(1200).optional(),
  examWeight: z.number().min(1).max(5).optional(),
  heading: z.string().max(160).optional(),
  markdown: z.string().max(5000).optional(),
  text: z.string().max(2000).optional(),
  tags: z.array(z.string().max(30)).max(5).optional(),
  nodeQuery: z.string().max(200).optional(),
  setting: z.string().max(60).optional(),
  value: z.union([z.string(), z.number(), z.boolean()]).optional(),
  textContent: z.string().max(12_000).optional(),
});

const CompanionOutputSchema = z.object({
  mode: z.enum(["chat", "explain", "deep_yap"]).optional(),
  reply: z
    .string()
    .min(2)
    .max(12_000)
    .describe(
      "Jawaban Makima Bahasa Indonesia (singkat 1–3 kalimat pada mode chat; terstruktur super rapi ala guru terbaik di dunia pada mode explain/deep_yap/teacher)."
    ),
  emotion: z.string().default("happy"),
  gesture: z.string().default("soft_nod"),
  pose: z.string().default("encourage"),
  visualPose: z.string().optional(),
  speechTone: z.string().default("calm"),
  gazeHint: z.string().optional(),
  segments: z.array(SpeechSegmentSchema).max(24).optional(),
  followUpPrompts: z.array(z.string().min(2).max(160)).max(5).optional(),
  actions: z.array(LooseAgentActionSchema).max(5).optional(),
});

function sanitizeAgentActions(
  rawList?: z.infer<typeof LooseAgentActionSchema>[]
): AgentAction[] | undefined {
  return sanitizeAgentActionList(rawList);
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = CompanionRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Permintaan companion Makima tidak valid." },
        { status: 400 }
      );
    }

    const {
      trigger,
      message,
      preferredDepth = "santai",
      personaTone = "flirty_soft",
      teacherMode = false,
      attachment,
      replyModeOverride,
      context = {},
      history = [],
      recentReplies = [],
    } = parsed.data;
    const actor = await resolveActorQuota(req);

    const hasAttachment = Boolean(attachment);
    const hasImage = Boolean(attachment?.imageDataUrl);
    const effectiveTeacherMode = Boolean(teacherMode || hasAttachment);

    const replyMode: CompanionReplyMode =
      replyModeOverride ??
      (hasAttachment || teacherMode
        ? preferredDepth === "ringkas"
          ? "explain"
          : "deep_yap"
        : trigger === "chat" && message
        ? detectCompanionReplyMode(
            message,
            preferredDepth as CompanionDepthPreference,
            context.activeMode
          )
        : "chat");

    const maxOutputTokens =
      replyMode === "deep_yap" ? 3600 : replyMode === "explain" ? 1600 : 320;
    const totalBudgetMs =
      hasAttachment || replyMode === "deep_yap"
        ? 38_000
        : replyMode === "explain"
        ? 26_000
        : 20_000;
    const providerTimeoutsMs =
      hasAttachment || replyMode === "deep_yap"
        ? { gemini: 28_000, groq: 16_000, openrouter: 16_000 }
        : replyMode === "explain"
        ? { gemini: 20_000, groq: 14_000, openrouter: 14_000 }
        : { gemini: 15_000, groq: 10_000, openrouter: 10_000 };

    const cacheKey = computeAiCacheKey([
      "makima-companion-v7",
      trigger,
      replyMode,
      preferredDepth,
      personaTone,
      String(effectiveTeacherMode),
      attachment?.name ?? "",
      attachment?.textContent?.slice(0, 180) ?? "",
      hasImage ? String(attachment?.imageDataUrl?.length ?? 0) : "",
      String(context.bondLevel ?? 1),
      String(context.angerStage ?? 0),
      message?.trim().toLowerCase() ?? "",
      context.moduleTitle ?? "",
      context.activeMode ?? "",
      context.currentNodeTitle ?? "",
      String(context.combo ?? ""),
      context.rankLabel ?? "",
      history
        .slice(-2)
        .map((h) => `${h.role}:${h.content.slice(0, 80)}`)
        .join("|"),
      recentReplies.slice(-2).join("|").slice(0, 120),
    ]);

    const isLiveAgentOrScreenRequest = Boolean(
      (message && hasAppAgentIntent(message)) ||
        (message && /\b(layar|screen|soal ini|tampil|sekarang|halaman ini)\b/i.test(message))
    );

    const cached = isLiveAgentOrScreenRequest
      ? null
      : await readAiCache<MakimaCompanionResponse>(cacheKey);
    if (cached && typeof cached.reply === "string") {
      return NextResponse.json({
        ...cached,
        pose: cached.pose ?? mapGestureToPose(cached.gesture, cached.emotion),
        meta: {
          engineUsed: "cache",
          engineLabel: formatEngineDisplayLabel("cache"),
          cached: true,
        },
      });
    }

    const historyBlock = history
      .slice(-6)
      .map((m) => `${m.role === "user" ? "Pengguna" : "Makima"}: ${m.content}`)
      .join("\n");

    const localHour = new Date().getHours();
    const timeBand =
      localHour >= 23 || localHour < 5
        ? `larut malam (${localHour}:00)`
        : localHour < 11
        ? `pagi (${localHour}:00)`
        : localHour < 15
        ? `siang (${localHour}:00)`
        : localHour < 19
        ? `sore (${localHour}:00)`
        : `malam (${localHour}:00)`;

    const attachmentTextClean = attachment?.textContent
      ? attachment.textContent
          .replace(/\[(?:halaman|page|slide|hal\.?)\s*\d+(?:\s*[-–]\s*\d+)?\]\s*/gi, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 12_000)
      : "";

    const prompt = [
      `Waktu lokal saat ini: ${timeBand}`,
      `Mode respons diminta: ${replyMode} (preferensi kedalaman: ${preferredDepth}, mode guru profesional: ${effectiveTeacherMode ? "AKTIF" : "tidak"})`,
      `Peristiwa saat ini: ${trigger}`,
      context.moduleTitle ? `Modul aktif: ${context.moduleTitle}` : "",
      context.activeMode ? `Mode aktif: ${context.activeMode}` : "",
      context.currentNodeTitle ? `Topik/Node terbuka: ${context.currentNodeTitle}` : "",
      context.moduleSummary
        ? `Ringkasan / Catatan modul aktif:\n${context.moduleSummary.slice(
            0,
            replyMode === "deep_yap" ? 2400 : 1200
          )}`
        : "",
      Array.isArray(context.moduleNodes) && context.moduleNodes.length > 0
        ? `Daftar Konsep Lengkap Modul Aktif (${context.moduleNodes.length} konsep):\n${context.moduleNodes
            .slice(0, 14)
            .map(
              (n, i) =>
                `${i + 1}. ${n.title} (Mastery ${n.masteryPct ?? 0}%${
                  n.hasMisconception ? ", MISKONSEPSI" : ""
                }): ${n.summary.slice(0, 260)}`
            )
            .join("\n")}`
        : "",
      context.sourceExcerpt
        ? `Cuplikan Isi Dokumen Sumber Asli Modul:\n---\n${context.sourceExcerpt.slice(
            0,
            5500
          )}\n---`
        : "",
      Array.isArray(context.availableModules) && context.availableModules.length > 0
        ? `Daftar Semua Modul di Pustaka Pengguna: ${context.availableModules
            .slice(0, 12)
            .map((m) => `"${m.title}" (${m.nodeCount ?? 0} konsep)`)
            .join(", ")}`
        : "",
      context.screenSnapshot?.visibleExcerpt
        ? [
            `LAYAR AKTIF PENGGUNA SAAT INI (LIVE SCREEN READER):`,
            context.screenSnapshot.activeView
              ? `- Tampilan aktif: ${context.screenSnapshot.activeView}`
              : "",
            context.screenSnapshot.visibleHeading
              ? `- Judul terlihat: ${context.screenSnapshot.visibleHeading}`
              : "",
            context.screenSnapshot.selectedText
              ? `- Teks yang sedang diblok pengguna: "${context.screenSnapshot.selectedText}"`
              : "",
            `- Konten yang sedang tampil di layar:\n---\n${context.screenSnapshot.visibleExcerpt.slice(
              0,
              2200
            )}\n---`,
            context.screenSnapshot.visibleActions?.length
              ? `- Tombol/fitur terlihat: ${context.screenSnapshot.visibleActions.join(", ")}`
              : "",
          ]
            .filter(Boolean)
            .join("\n")
        : "",
      attachment
        ? `FILE / MATERI LAMPIRAN PENGGUNA: "${attachment.name}" (${attachment.kind.toUpperCase()}${attachment.pageInfo ? ` · ${attachment.pageInfo}` : ""})`
        : "",
      attachmentTextClean
        ? `ISI MATERI LAMPIRAN (WAJIB DIPAHAMI & DIJELASKAN SEPERTI GURU PROFESIONAL):\n---\n${attachmentTextClean}\n---`
        : "",
      typeof context.dueCount === "number"
        ? `Kartu jatuh tempo: ${context.dueCount}`
        : "",
      typeof context.streakDays === "number"
        ? `Streak harian: ${context.streakDays} hari`
        : "",
      context.rankLabel ? `Rank/Level: ${context.rankLabel}${context.level ? ` (Lv.${context.level})` : ""}` : "",
      context.dailyQuestProgress
        ? `Progres Daily Quests: ${context.dailyQuestProgress}`
        : "",
      typeof context.combo === "number" ? `Combo benar: ${context.combo}×` : "",
      typeof context.scorePct === "number" ? `Skor: ${context.scorePct}%` : "",
      historyBlock ? `Riwayat obrolan terakhir:\n${historyBlock}` : "",
      recentReplies.length > 0
        ? `Ucapan terakhirmu (WAJIB gunakan kalimat & variasi pembukaan yang berbeda, jangan diulang): ${recentReplies
            .slice(-4)
            .map((r) => `"${r.slice(0, 90)}"`)
            .join(" | ")}`
        : "",
      message
        ? `Pesan / permintaan pengguna kepada Makima: ${message}`
        : hasAttachment
        ? "Pengguna mengunggah file materi ini dan meminta penjelasan runtut seperti guru profesional."
        : "",
      message && detectBadBehaviorTease(message)
        ? `CATATAN SIKAP PENGGUNA (WAJIB SINDIR ELEGAN): ${detectBadBehaviorTease(message)!.sarcasticHintForPrompt}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    const systemPrompt = buildMakimaSystemPrompt(
      replyMode,
      preferredDepth as CompanionDepthPreference,
      personaTone as PersonaTonePreset,
      {
        bondLevel: context.bondLevel,
        angerStage: context.angerStage,
        teacherMode: effectiveTeacherMode,
        hasAttachment,
      }
    );

    const routed = await executeWithAutoConnectAI<MakimaCompanionResponse>({
      hasImage,
      quotaAllowed: actor.allowed,
      totalBudgetMs,
      providerTimeoutsMs,
      task: async (candidate, abortSignal) => {
        const imageDataUrl = attachment?.imageDataUrl;
        const inferredMime =
          imageDataUrl?.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/)?.[1] ||
          "image/jpeg";

        const baseCall = {
          model: candidate.model,
          maxRetries: 0,
          maxOutputTokens,
          abortSignal,
          schema: CompanionOutputSchema,
          schemaName: "MakimaCompanionReply",
          schemaDescription: effectiveTeacherMode
            ? "Penjelasan guru profesional terstruktur dari Makima (Peta Materi, Penjelasan Bertahap, Analogi, Contoh Soal, Jebakan & Cek Pemahaman) lengkap dengan segments TTS bersih dan followUpPrompts."
            : replyMode === "deep_yap"
            ? "Kuliah mini 6-babak Makima lengkap dengan reply tertulis, segments TTS bersih (~180-320 karakter/segment), pose per bagian, dan followUpPrompts."
            : replyMode === "explain"
            ? "Penjelasan konsep terstruktur Makima lengkap dengan reply tertulis, segments TTS bersih, dan followUpPrompts."
            : "Respons real-time Makima (reply singkat, emotion, gesture, pose, speechTone).",
          system: systemPrompt,
        };

        let object: z.infer<typeof CompanionOutputSchema>;
        try {
          const resObj = imageDataUrl
            ? await generateObject({
                ...baseCall,
                messages: [
                  {
                    role: "user",
                    content: [
                      {
                        type: "text",
                        text: `${prompt}\n\nBaca gambar/foto materi terlampir secara teliti (teks, rumus, diagram, soal), lalu jelaskan isinya secara runtut dan sangat mudah dipahami seperti guru terbaik di dunia.`,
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
          object = resObj.object;
        } catch (objErr) {
          // Schema-resilience fallback: if provider fails strict JSON object schema, get rich plain Markdown via generateText!
          if (abortSignal.aborted) throw objErr;
          const textRes = imageDataUrl
            ? await generateText({
                model: candidate.model,
                maxRetries: 0,
                maxOutputTokens,
                abortSignal,
                system: `${systemPrompt}\n\nTulis jawaban lengkap dalam format Markdown rapi (tanpa membungkus dengan JSON).`,
                messages: [
                  {
                    role: "user",
                    content: [
                      {
                        type: "text",
                        text: `${prompt}\n\nJelaskan isi gambar/foto materi terlampir secara sistematis seperti guru terbaik di dunia.`,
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
                maxOutputTokens,
                abortSignal,
                system: `${systemPrompt}\n\nTulis jawaban lengkap dalam format Markdown rapi (tanpa membungkus dengan JSON).`,
                prompt,
              });
          const plainReply = textRes.text.trim();
          if (plainReply.length < 4) throw objErr;
          object = {
            mode: replyMode,
            reply: plainReply,
            emotion: "happy",
            gesture: "lean_in",
            pose: "encourage",
            visualPose: "encourage",
            speechTone: "calm",
            followUpPrompts: [
              "Buatkan 3 flashcard dari penjelasan tadi",
              "Beri 2 contoh soal & pembahasan",
              "Simpan rangkuman ini ke Catatan",
            ],
          };
        }
        const normalizedEmotion = normalizeCompanionEmotion(object.emotion);
        const normalizedGesture = object.gesture as GestureType;
        const resolvedVisualPose = normalizeVisualPoseId(
          object.visualPose ?? object.pose
        );
        const resolvedPoseKey = mapVisualPoseToPoseKey(
          resolvedVisualPose,
          normalizedGesture,
          normalizedEmotion
        );
        const resolvedTone = normalizeSpeechTone(object.speechTone);
        const resolvedReply = stripControlDirectivesFromReply(object.reply.trim());

        // Normalize & re-chunk any overly long segments so every TTS chunk stays anti-timeout (<360 chars)
        let normalizedSegments: CompanionSpeechSegment[] | undefined;
        if (Array.isArray(object.segments) && object.segments.length > 0) {
          const flat: CompanionSpeechSegment[] = [];
          for (const seg of object.segments) {
            const cleanText = normalizeForSpeech(seg.text, 900);
            if (!cleanText) continue;
            const segPose = normalizeVisualPoseId(seg.pose);
            const segTone = normalizeSpeechTone(seg.speechTone);
            const segGesture = (seg.gesture as GestureType) || "soft_nod";
            const segPause = Math.max(140, Math.min(650, Math.round(seg.pauseMs || 280)));
            if (cleanText.length <= 210) {
              flat.push({
                label: seg.label.trim() || "Penjelasan",
                text: cleanText,
                pose: segPose,
                speechTone: segTone,
                gesture: segGesture,
                pauseMs: segPause,
              });
            } else {
              const splitSubs = buildSegmentsFromText(cleanText, {
                mode: replyMode,
                defaultPose: segPose,
                defaultTone: segTone,
              });
              for (const sub of splitSubs) {
                flat.push({
                  ...sub,
                  label: seg.label.trim() || sub.label,
                  pose: segPose,
                  speechTone: segTone,
                  gesture: segGesture,
                  pauseMs: segPause,
                });
              }
            }
          }
          normalizedSegments = flat.length > 0 ? flat : undefined;
        }

        if (!normalizedSegments && replyMode !== "chat") {
          normalizedSegments = buildSegmentsFromText(resolvedReply, {
            mode: replyMode,
            defaultPose: resolvedVisualPose,
            defaultTone: resolvedTone,
          });
        }

        const followUpPrompts =
          Array.isArray(object.followUpPrompts) &&
          object.followUpPrompts.length > 0
            ? object.followUpPrompts.map((p) => p.trim()).filter(Boolean).slice(0, 3)
            : replyMode !== "chat"
            ? ["Contoh soalnya dong", "Ringkas jadi 3 poin", "Uji pemahamanku"]
            : undefined;

        const sanitizedActions = sanitizeAgentActions(object.actions);

        return {
          mode: object.mode ?? replyMode,
          reply: resolvedReply,
          emotion: normalizedEmotion,
          gesture: normalizedGesture,
          pose: resolvedPoseKey,
          visualPose: resolvedVisualPose,
          speechTone: resolvedTone,
          gazeHint: normalizeGazeHint(object.gazeHint),
          segments: normalizedSegments,
          followUpPrompts,
          actions: sanitizedActions,
        };
      },
      offlineFallback: () =>
        effectiveTeacherMode || replyMode === "deep_yap" || replyMode === "explain"
          ? buildOfflineDeepYapReply(
              message ?? (attachment ? `Jelaskan isi materi ${attachment.name}` : ""),
              {
                ...context,
                moduleTitle: attachment?.name
                  ? attachment.name.replace(/\.[^.]+$/, "")
                  : context.moduleTitle,
                moduleSummary: attachmentTextClean || context.moduleSummary,
                attachmentName: attachment?.name,
                attachmentExcerpt: attachmentTextClean,
              },
              replyMode === "chat" ? "explain" : replyMode
            )
          : buildOfflineMakimaReply(trigger as CompanionTriggerType, {
              ...context,
              personaTone: personaTone as PersonaTonePreset,
              userMessage: message,
            }),
    });

    if (routed.tier <= 3) {
      await recordAiUsage({
        actor,
        endpoint: "chat",
        engineUsed: routed.engineUsed,
      });
      void writeAiCache({
        cacheKey,
        endpoint: "chat",
        payload: routed.data,
      });
    }

    return NextResponse.json({
      ...routed.data,
      meta: {
        engineUsed: routed.engineUsed,
        engineLabel: formatEngineDisplayLabel(routed.engineUsed),
        cached: false,
      },
    });
  } catch {
    const fallback = buildOfflineMakimaReply("chat");
    return NextResponse.json(fallback, { status: 200 });
  }
}
