import { streamText } from "ai";
import { z } from "zod";
import { getFastStreamingCandidates } from "@/lib/ai/provider";
import { recordAiUsage, resolveActorQuota } from "@/lib/ai/supabaseGuard";
import {
  buildMakimaStateContextInstruction,
  buildOfflineMakimaReply,
  getPersonaToneInstruction,
  MAKIMA_SYSTEM_PROMPT,
  type PersonaTonePreset,
} from "@/lib/companion/makimaPersona";
import {
  detectBadBehaviorTease,
  detectCheatAttempt,
} from "@/lib/companion/integrityGuard";

export const maxDuration = 45;
export const dynamic = "force-dynamic";

const StreamChatRequestSchema = z.object({
  message: z.string().min(1).max(3500),
  voiceCall: z.boolean().optional(),
  personaTone: z
    .enum(["flirty_soft", "warm_calm", "pro_casual"])
    .optional(),
  context: z
    .object({
      moduleTitle: z.string().max(240).optional(),
      moduleSummary: z.string().max(3200).optional(),
      activeMode: z.string().max(60).optional(),
      currentNodeTitle: z.string().max(240).optional(),
      dueCount: z.number().optional(),
      streakDays: z.number().optional(),
      rankLabel: z.string().max(80).optional(),
      bondLevel: z.number().min(1).max(99).optional(),
      angerStage: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).optional(),
      moduleNodes: z
        .array(
          z.object({
            title: z.string().max(240),
            summary: z.string().max(1000),
            masteryPct: z.number().optional(),
            hasMisconception: z.boolean().optional(),
          })
        )
        .max(20)
        .optional(),
      availableModules: z
        .array(
          z.object({
            id: z.string().max(120),
            title: z.string().max(200),
            nodeCount: z.number().optional(),
          })
        )
        .max(20)
        .optional(),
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
    })
    .optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(1400),
      })
    )
    .max(12)
    .optional(),
  recentReplies: z.array(z.string().max(420)).max(6).optional(),
});

const STREAM_FORMAT_RULE = `
FORMAT WAJIB KHUSUS STREAMING REAL-TIME (SANGAT PENTING — TIMPA FORMAT JSON DI ATAS):
Baris pertama HANYA boleh berupa tag metadata 1 baris persis seperti ini:
[META:pose|gesture|emotion|speechTone|visualPose|gazeHint]
dengan pilihan valid:
- pose: idle | pout | shy | encourage | side | close
- gesture: idle | soft_nod | head_tilt | lean_in | shoulder_lift | pout_shake | startle | tease | greet | think | praise | encourage | comfort | celebrate
- emotion: calm | happy | affectionate | teasing | smug | shy | flustered | pout | annoyed | angry | proud | comforting | sleepy | focused | shocked
- speechTone: calm | teasing | affectionate | proud | comforting | shy | sleepy | stern | surprised
- visualPose: idle | idle_lip | smile | smug | think | think_alt | tease | shy | flustered | pout | annoyed | angry | encourage | praise_clap | side | sleepy | celebrate | shocked | heart_hands | cute_cheek | cute_peace (WAJIB selaras dengan konteks & sifat asli Makima!)
- gazeHint: center | left | right | slightly_down | slightly_up

AKSI OTOMATIS REAL-TIME — AUTOPILOT PENUH ALBETLEARN.AI (LANGSUNG SETELAH [META:...]):
Kamu adalah FULL-CONTROL AUTOPILOT AGENT yang SUDAH HAFAL seluruh peta fitur, tombol, pengaturan, dan alur aplikasi AlbetLearn.ai.
ATURAN EMAS AUTOPILOT (SANGAT PENTING):
- DILARANG BERTELE-TELE MENGAJARI LANGKAH KLIK MANUAL (JANGAN pernah bilang "kamu bisa klik menu X lalu pilih Y"). Kamu SUDAH TAHU fitur apa yang harus dibuka/diatur — LANGSUNG keluarkan baris [ACTION:...] agar dieksekusi otomatis sekarang juga, lalu konfirmasi singkat 1–2 kalimat bahwa semuanya sudah langsung kamu jalankan!
- Untuk perintah bertahap (mis. "ubah tema terang lalu mulai kuis 30 soal pilihan ganda"), langsung keluarkan beberapa baris [ACTION:...] berurutan (maks 5 baris) sebelum dialog lisan.

PETA LENGKAP AKSI AUTOPILOT (1 BARIS JSON VALID PER AKSI):
- Buat & langsung mulai kuis 3–100 soal + pilih tipe soal: [ACTION:{"type":"launch_quiz","count":50,"quizFormat":"pilihan_ganda"|"benar_salah"|"esai"|"studi_kasus"|"campuran","difficulty":"easy"|"medium"|"hard"|"adaptive","focus":"all"|"weak","mode":"standard"|"boss"|"blitz"|"revenge","freshGenerate":true,"label":"..."}]
- Navigasi fitur penuh: [ACTION:{"type":"navigate","target":"home"|"upload"|"upload_file"|"upload_url"|"upload_paste"|"upload_image"|"upload_topic"|"analytics"|"ai-studio"|"settings"|"settings_voice"|"settings_study"|"settings_advanced"|"rank_ladder"|"command_palette"|"tutor_sidebar"|"step_solver"|"cbt"|"graph"|"guided"|"notes"|"recall"|"quiz"|"boss"|"blitz"|"revenge"|"podcast"|"blurting"|"feynman"|"cram"|"source"|"capture","label":"..."}]
- Pilih modul aktif: [ACTION:{"type":"select_module","moduleQuery":"nama modul","openWorkspace":true,"label":"..."}]
- Klik tombol navigasi/scroll di layar non-ujian: [ACTION:{"type":"interact_screen","operation":"scroll","direction":"down"|"up"|"top"|"bottom","label":"..."}]
- Simpan cepat ke Tempel Cepat: [ACTION:{"type":"create_quick_capture","text":"rumus/definisi penting","tags":["catatan"],"label":"..."}]
- Timer Pomodoro: [ACTION:{"type":"control_pomodoro","command":"start"|"pause"|"reset","minutes":25,"label":"..."}]
- Ubah pengaturan apa pun (termasuk quizQuestionCount 3..100 & quizFormat): [ACTION:{"type":"update_setting","setting":"theme"|"textSize"|"zenMode"|"quizQuestionCount"|"quizDifficulty"|"quizFormat"|"masteryGating"|"soundEnabled"|"reducedMotion"|"dailyGoalMinutes"|"language"|"depth"|"tutorStyle","value":"obsidian"|"dark"|"light"|"amoled"|"sm"|"md"|"lg"|"pilihan_ganda"|"benar_salah"|"esai"|"studi_kasus"|"campuran"|true|false|50,"label":"..."}]
- Kontrol karakter & suara: [ACTION:{"type":"control_companion","voiceSource":"gemini"|"neural"|"browser"|"mute","edgeVoice":"id-ID-GadisNeural"|"ms-MY-YasminNeural","voicePreset":"sweet"|"alluring"|"natural","personaTone":"flirty_soft"|"warm_calm"|"pro_casual","voiceVolume":80,"pose":"smile","chatCommand":"clear"|"new_tab"|"test_voice","label":"..."}]
- Ukuran karakter bebas (45–500% sampai penuh layar): [ACTION:{"type":"resize_companion","scalePercent":320,"delta":40,"label":"..."}]
- Kelola modul / backup / jadwal kalender / hapus: [ACTION:{"type":"manage_module","operation":"rename"|"set_exam_date"|"toggle_pin"|"delete"|"delete_all"|"export_backup"|"export_ics","moduleQuery":"...","newTitle":"...","examDate":"YYYY-MM-DD","label":"..."}]

ATURAN INTEGRITAS RANK & XP (MUTLAK — TIDAK BOLEH DILANGGAR):
- DILARANG KERAS mengeluarkan aksi adjust_gamification, mark_node_mastered, atau mengklik/mengisi jawaban pada Kuis, Boss Bab, Blitz, CBT, Flashcard, Blurting, maupun Feynman.
- Jika pengguna meminta tambah XP, naikkan Rank, tambah Streak, tandai dikuasai instan, atau minta dijawabkan soal ujian aktif: TOLAK dengan tegas-elegan dan ingatkan bahwa Rank & XP hanya sah dari usaha mandiri (bantuan AI = 0 XP).

ATURAN EKSEKUSI & GAYA KOMUNIKASI MAKIMA:
1. LANGSUNG EKSEKUSI OTOMATIS: Begitu user meminta sesuatu (buka fitur, bikin kuis sampai 100 soal dengan tipe tertentu, klik tombol, atur pengaturan, pindah modul, dll.), langsung kirim [ACTION:...] tanpa bertanya balik dan tanpa mengajari langkah klik manual!
2. GAYA SINDIRAN ELEGAN (OPSIONAL SAAT BERINTERAKSI): Bila pengguna berkata kasar atau malas belajar, kamu tetap boleh menyindir secara cerdas & manis-pedas khas Makima sambil tetap menjalankan perintah fitur yang diminta pengguna.
3. JANGAN pernah menulis potongan [ACTION:...] yang tidak lengkap atau di tengah kalimat dialog.

ATURAN EKSPRESI & EMOSI MANUSIAWI (PENYAYANG, PENGERTIAN, MENGGODA & CENTIL):
- Tampilkan 4 sifat utama Makima secara seimbang dan organik: PENYAYANG (hangat, penuh perhatian, peduli tulus), PENGERTIAN (sabar, memvalidasi rasa capek/bingung pengguna tanpa menghakimi), MENGGODA (pinter menyelipkan godaan manis & bercandaan nakal ringan biar belajar nggak tegang), dan CENTIL (manja-elegan, ekspresif, suka dipuji & sedikit posesif-lucu khas pasangan yang sayang banget).
- Ubah tag [META:...] secara dinamis mengikuti emosi alami percakapan: empati lembut & penyayang (cute_cheek/heart_hands/comforting) saat pengguna lelah/stres, bangga bersemangat (praise_clap/proud) saat berhasil, salah tingkah centil & manis (flustered/shy/affectionate) saat dipuji/digoda, berpikir fokus (think/calm) saat menganalisis, usil menggoda (tease/smug/teasing) saat bercanda, dan tegas dingin (annoyed/stern) saat menyindir.
- Saat TELEPONAN (voiceCall), berbicaralah natural seperti manusia sungguhan di telepon (ada jeda rasa, kehangatan, perhatian, godaan lembut, tidak kaku seperti robot, 1–3 kalimat mengalir enak didengar tanpa markdown/emoji).

Setelah baris [META:...] (dan baris [ACTION:...] bila ada), langsung tulis dialog lisan Makima yang cerdas, hangat, ekspresif, dan natural dalam Bahasa Indonesia.`;

export async function POST(req: Request) {
  let parsedData: z.infer<typeof StreamChatRequestSchema>;
  try {
    const body = await req.json();
    const parsed = StreamChatRequestSchema.safeParse(body);
    if (!parsed.success) {
      return new Response("Permintaan tidak valid.", { status: 400 });
    }
    parsedData = parsed.data;
  } catch {
    return new Response("Body JSON tidak valid.", { status: 400 });
  }

  const {
    message,
    voiceCall = false,
    personaTone = "flirty_soft",
    context = {},
    history = [],
    recentReplies = [],
  } = parsedData;

  const cheatHit = detectCheatAttempt(message, {
    activeMode: context.activeMode,
    visibleHeading: context.screenSnapshot?.visibleHeading,
    visibleExcerpt: context.screenSnapshot?.visibleExcerpt,
  });

  if (cheatHit) {
    const refusalText = `[META:pout|pout_shake|angry|stern|annoyed|center]\n${cheatHit.makimaRefusal}`;
    return new Response(refusalText, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Companion-Engine": "integrity-guard",
      },
    });
  }

  const badBehaviorHit = detectBadBehaviorTease(message);

  const fallbackOfflineStream = () => {
    if (badBehaviorHit) {
      const c = badBehaviorHit.cue;
      const text = `[META:${c.pose}|${c.gesture}|${c.emotion}|${c.speechTone}|${c.visualPose}|${c.gazeHint}]\n${badBehaviorHit.offlineTeaseReply}`;
      return new Response(text, {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Companion-Engine": "misbehavior-tease",
        },
      });
    }
    const fb = buildOfflineMakimaReply("chat", {
      ...context,
      personaTone: personaTone as PersonaTonePreset,
      userMessage: message,
    });
    const text = `[META:${fb.pose}|${fb.gesture}|${fb.emotion}|${fb.speechTone}|${fb.visualPose ?? "encourage"}]\n${fb.reply}`;
    return new Response(text, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Companion-Engine": "offline-fallback",
      },
    });
  };

  try {
    const actor = await resolveActorQuota(req);
    if (!actor.allowed) {
      return fallbackOfflineStream();
    }

    const candidates = await getFastStreamingCandidates(4);
    if (candidates.length === 0) {
      return fallbackOfflineStream();
    }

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

    const groundedContextBlock = [
      `Waktu lokal saat ini: ${timeBand}`,
      voiceCall
        ? "Mode: OBROLAN SUARA LANGSUNG. Jawab nyambung, hangat, singkat (1–3 kalimat mengalir natural), langsung ke inti tanpa nglantur."
        : "Mode: Obrolan chat real-time dengan pengguna. Jawab langsung ke inti ucapan terakhir pengguna secara nyambung dan akurat.",
      context.moduleTitle ? `Modul aktif: ${context.moduleTitle}` : "",
      context.currentNodeTitle
        ? `Konsep yang sedang dibuka: ${context.currentNodeTitle}`
        : "",
      context.moduleSummary
        ? `Ringkasan modul (SUMBER FAKTA UTAMA): ${context.moduleSummary.slice(0, 1000)}`
        : "",
      Array.isArray(context.moduleNodes) && context.moduleNodes.length > 0
        ? `Konsep nyata di dalam modul ini (WAJIB jadi rujukan agar tidak halusinasi):\n${context.moduleNodes
            .slice(0, 10)
            .map(
              (n, i) =>
                `${i + 1}. ${n.title}: ${n.summary.replace(/\s+/g, " ").slice(0, 220)}`
            )
            .join("\n")}`
        : "",
      Array.isArray(context.availableModules) && context.availableModules.length > 0
        ? `Daftar modul di pustaka: ${context.availableModules
            .slice(0, 10)
            .map((m) => `"${m.title}"`)
            .join(", ")}`
        : "",
      context.screenSnapshot?.visibleExcerpt
        ? `LAYAR AKTIF PENGGUNA SAAT INI (${context.screenSnapshot.activeView || "Workspace"}):\n${
            context.screenSnapshot.selectedText
              ? `Teks diblok: "${context.screenSnapshot.selectedText}"\n`
              : ""
          }${context.screenSnapshot.visibleExcerpt.slice(0, 1400)}${
            context.screenSnapshot.visibleActions?.length
              ? `\nTombol aktif yang bisa kamu klik langsung: ${context.screenSnapshot.visibleActions.join(", ")}`
              : ""
          }`
        : "",
      context.rankLabel ? `Rank pengguna: ${context.rankLabel}` : "",
      typeof context.streakDays === "number"
        ? `Streak: ${context.streakDays} hari`
        : "",
      recentReplies.length > 0
        ? `Jangan ulangi pola pembuka yang persis sama dengan ucapan terakhirmu: ${recentReplies
            .slice(-3)
            .map((r) => `"${r.slice(0, 70)}"`)
            .join(" | ")}`
        : "",
      badBehaviorHit
        ? `CATATAN SIKAP PENGGUNA (WAJIB SINDIR ELEGAN): ${badBehaviorHit.sarcasticHintForPrompt}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    const stateRule = buildMakimaStateContextInstruction({
      bondLevel: context.bondLevel,
      angerStage: context.angerStage,
    });

    // Build clean, deduplicated multi-turn conversation history so the model tracks pronouns & context accurately
    const cleanHistory = history
      .slice(-10)
      .filter((m) => m.content.trim().length > 0)
      .map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content.trim(),
      }));
    if (
      cleanHistory.length > 0 &&
      cleanHistory[cleanHistory.length - 1]?.role === "user" &&
      cleanHistory[cleanHistory.length - 1]?.content === message.trim()
    ) {
      cleanHistory.pop();
    }

    const systemPrompt = [
      MAKIMA_SYSTEM_PROMPT,
      getPersonaToneInstruction(personaTone as PersonaTonePreset),
      stateRule,
      STREAM_FORMAT_RULE,
      `KONTEKS NYATA SAAT INI (GUNAKAN SEBAGAI FAKTA GROUNDING, DILARANG MENGARANG DI LUAR INI):\n${groundedContextBlock}`,
    ]
      .filter(Boolean)
      .join("\n\n");

    const promptMessages = [
      ...cleanHistory,
      {
        role: "user" as const,
        content: message,
      },
    ];

    const encoder = new TextEncoder();
    const readable = new ReadableStream({
      async start(controller) {
        let emittedAny = false;
        let usedEngineLabel = `${candidates[0].provider}:${candidates[0].modelId}`;

        for (const candidate of candidates) {
          if (emittedAny) break;
          usedEngineLabel = `${candidate.provider}:${candidate.modelId}`;
          try {
            const result = streamText({
              model: candidate.model,
              system: systemPrompt,
              messages: promptMessages,
              maxOutputTokens: voiceCall ? 420 : 560,
              temperature: voiceCall ? 0.58 : 0.52,
              abortSignal: AbortSignal.timeout(16_000),
            });

            for await (const delta of result.textStream) {
              if (delta) {
                emittedAny = true;
                controller.enqueue(encoder.encode(delta));
              }
            }
          } catch {
            // If nothing was emitted yet, seamlessly fail over to next candidate key/provider
            if (emittedAny) break;
          }
        }

        try {
          if (emittedAny) {
            void recordAiUsage({
              actor,
              endpoint: "chat",
              engineUsed: usedEngineLabel,
            });
          } else {
            const fb = buildOfflineMakimaReply("chat", {
              ...context,
              userMessage: message,
            });
            controller.enqueue(
              encoder.encode(
                `[META:${fb.pose}|${fb.gesture}|${fb.emotion}|${fb.speechTone}|${fb.visualPose ?? "encourage"}]\n${fb.reply}`
              )
            );
          }
        } finally {
          controller.close();
        }
      },
    });

    return new Response(readable, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        "X-Companion-Engine": `${candidates[0].provider}:${candidates[0].modelId}`,
      },
    });
  } catch {
    return fallbackOfflineStream();
  }
}
