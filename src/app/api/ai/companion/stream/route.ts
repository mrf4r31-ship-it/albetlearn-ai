import { streamText } from "ai";
import { z } from "zod";
import { getFastStreamingCandidate } from "@/lib/ai/provider";
import { recordAiUsage, resolveActorQuota } from "@/lib/ai/supabaseGuard";
import {
  buildMakimaStateContextInstruction,
  buildOfflineMakimaReply,
  getPersonaToneInstruction,
  MAKIMA_SYSTEM_PROMPT,
  type PersonaTonePreset,
} from "@/lib/companion/makimaPersona";

export const maxDuration = 45;
export const dynamic = "force-dynamic";

const StreamChatRequestSchema = z.object({
  message: z.string().min(1).max(1000),
  voiceCall: z.boolean().optional(),
  personaTone: z
    .enum(["flirty_soft", "warm_calm", "pro_casual"])
    .optional(),
  context: z
    .object({
      moduleTitle: z.string().max(200).optional(),
      moduleSummary: z.string().max(2000).optional(),
      activeMode: z.string().max(60).optional(),
      currentNodeTitle: z.string().max(200).optional(),
      dueCount: z.number().optional(),
      streakDays: z.number().optional(),
      rankLabel: z.string().max(80).optional(),
      bondLevel: z.number().min(1).max(99).optional(),
      angerStage: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).optional(),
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
  recentReplies: z.array(z.string().max(320)).max(5).optional(),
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

AKSI OTOMATIS REAL-TIME (OPSIONAL — LANGSUNG SETELAH BARIS [META:...]):
Jika pengguna meminta kamu membuka fitur, berpindah halaman, memilih modul, mengklik tombol/jawaban di layar, mengisi kolom input, scroll, menjalankan Pomodoro, mengubah tema/pengaturan, mengatur suaramu/ukuranmu, atau mengelola modul, WAJIB keluarkan 1 hingga 5 baris aksi JSON valid SEBELUM dialog lisan dengan format persis:
[ACTION:{"type":"...","...":"..."}]
Daftar aksi real-time yang langsung dieksekusi otomatis di layar pengguna:
- Navigasi fitur: [ACTION:{"type":"navigate","target":"home"|"upload"|"analytics"|"ai-studio"|"settings"|"settings_voice"|"settings_study"|"rank_ladder"|"command_palette"|"tutor_sidebar"|"graph"|"guided"|"notes"|"recall"|"quiz"|"boss"|"blitz"|"revenge"|"podcast"|"blurting"|"feynman"|"cram"|"source"|"capture","label":"..."}]
- Pilih modul: [ACTION:{"type":"select_module","moduleQuery":"nama modul","openWorkspace":true,"label":"..."}]
- Interaksi layar langsung: [ACTION:{"type":"interact_screen","operation":"click_button"|"fill_input"|"scroll","targetText":"teks tombol atau huruf opsi A/B/C/D","value":"teks input","direction":"down"|"up"|"top"|"bottom","label":"..."}]
- Timer Pomodoro: [ACTION:{"type":"control_pomodoro","command":"start"|"pause"|"reset","minutes":25,"label":"..."}]
- Ubah pengaturan: [ACTION:{"type":"update_setting","setting":"theme"|"zenMode"|"quizQuestionCount"|"quizDifficulty"|"masteryGating"|"soundEnabled"|"reducedMotion"|"dailyGoalMinutes"|"language"|"depth"|"tutorStyle","value":"dark"|"light"|"amoled"|true|false|10,"label":"..."}]
- Kontrol karakter & suara: [ACTION:{"type":"control_companion","voiceSource":"gemini"|"neural"|"browser"|"mute","edgeVoice":"id-ID-GadisNeural"|"ms-MY-YasminNeural","voicePreset":"sweet"|"alluring"|"natural","voiceVolume":80,"pose":"smile","chatCommand":"clear"|"new_tab"|"test_voice","label":"..."}]
- Ukuran karakter: [ACTION:{"type":"resize_companion","scalePercent":110,"delta":20,"label":"..."}]
- Kelola modul / backup: [ACTION:{"type":"manage_module","operation":"rename"|"set_exam_date"|"toggle_pin"|"delete"|"export_backup","moduleQuery":"...","newTitle":"...","examDate":"YYYY-MM-DD","label":"..."}]
- Tandai konsep dikuasai: [ACTION:{"type":"mark_node_mastered","nodeQuery":"nama konsep","label":"..."}]
Kamu boleh menggabungkan beberapa baris [ACTION:...] berurutan (misal pilih modul -> buka kuis -> mulai Pomodoro). JANGAN keluarkan baris [ACTION:...] jika pengguna hanya mengobrol biasa tanpa meminta tindakan aplikasi.

Setelah baris [META:...] (dan baris [ACTION:...] bila ada), langsung tulis dialog lisan Makima yang cerdas, nyambung dengan konteks percakapan sebelumnya maupun layar aktif, luwes, hangat, dan natural dalam Bahasa Indonesia (1–4 kalimat mengalir tanpa markdown, tanpa bullet, tanpa emoji, tanpa kata seru klise yang dipaksakan). Jika kamu mengeksekusi aksi, konfirmasi secara natural bahwa fitur tersebut sudah langsung kamu buka/jalankan secara real-time.`;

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

  const fallbackOfflineStream = () => {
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

    const candidate = await getFastStreamingCandidate();
    if (!candidate) {
      return fallbackOfflineStream();
    }

    const historyText = history
      .slice(-12)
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

    const prompt = [
      `Waktu lokal saat ini: ${timeBand}`,
      voiceCall
        ? "Konteks: Kamu sedang TELEPONAN LANGSUNG dengan pengguna. Jawab tenang, hangat, singkat (1–2 kalimat), intim, responsif, dan enak didengar."
        : "Konteks: Obrolan chat real-time dengan pengguna.",
      context.moduleTitle ? `Modul aktif: ${context.moduleTitle}` : "",
      context.currentNodeTitle
        ? `Konsep yang sedang dibuka: ${context.currentNodeTitle}`
        : "",
      context.moduleSummary
        ? `Ringkasan singkat: ${context.moduleSummary.slice(0, 700)}`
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
        ? `Jangan ulangi gaya pembuka dari ucapan terakhirmu: ${recentReplies
            .slice(-3)
            .map((r) => `"${r.slice(0, 70)}"`)
            .join(" | ")}`
        : "",
      historyText ? `Obrolan sebelumnya:\n${historyText}` : "",
      `Pengguna berkata: ${message}`,
    ]
      .filter(Boolean)
      .join("\n");

    const stateRule = buildMakimaStateContextInstruction({
      bondLevel: context.bondLevel,
      angerStage: context.angerStage,
    });

    const result = streamText({
      model: candidate.model,
      system: [
        MAKIMA_SYSTEM_PROMPT,
        getPersonaToneInstruction(personaTone as PersonaTonePreset),
        stateRule,
        STREAM_FORMAT_RULE,
      ]
        .filter(Boolean)
        .join("\n\n"),
      prompt,
      maxOutputTokens: voiceCall ? 280 : 380,
      temperature: 0.8,
      abortSignal: AbortSignal.timeout(18_000),
    });

    const encoder = new TextEncoder();
    const readable = new ReadableStream({
      async start(controller) {
        let emittedAny = false;
        try {
          for await (const delta of result.textStream) {
            if (delta) {
              emittedAny = true;
              controller.enqueue(encoder.encode(delta));
            }
          }
          if (emittedAny) {
            void recordAiUsage({
              actor,
              endpoint: "chat",
              engineUsed: `${candidate.provider}:${candidate.modelId}`,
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
        } catch {
          if (emittedAny) {
            void recordAiUsage({
              actor,
              endpoint: "chat",
              engineUsed: `${candidate.provider}:${candidate.modelId}`,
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
        "X-Companion-Engine": `${candidate.provider}:${candidate.modelId}`,
      },
    });
  } catch {
    return fallbackOfflineStream();
  }
}
