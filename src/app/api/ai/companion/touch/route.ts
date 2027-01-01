import { NextResponse } from "next/server";
import { generateText } from "ai";
import { z } from "zod";
import { getFastStreamingCandidate } from "@/lib/ai/provider";
import {
  getPersonaToneInstruction,
  mapVisualPoseToPoseKey,
  normalizeCompanionEmotion,
  normalizeGazeHint,
  normalizeSpeechTone,
  normalizeVisualPoseId,
  type GestureType,
  type PersonaTonePreset,
} from "@/lib/companion/makimaPersona";
import { stripControlDirectivesFromReply } from "@/lib/companion/integrityGuard";

export const maxDuration = 20;
export const dynamic = "force-dynamic";

const TouchReactionRequestSchema = z.object({
  zoneId: z.enum([
    "head",
    "forehead",
    "face",
    "ear",
    "neck",
    "collar_tie",
    "shoulder",
    "arm",
    "hand",
    "waist",
    "chest",
    "hips",
  ]),
  mode: z
    .enum(["normal", "cold", "peak_anger", "forgive"])
    .default("normal"),
  isHeadpat: z.boolean().optional().default(false),
  isRapidSpam: z.boolean().optional().default(false),
  angerStage: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]).default(0),
  zoneTouchCount: z.number().int().min(1).max(999).default(1),
  personaTone: z
    .enum(["flirty_soft", "warm_calm", "pro_casual"])
    .default("flirty_soft"),
  bondLevel: z.number().min(1).max(99).optional().default(1),
  moduleTitle: z.string().max(180).optional(),
  activeMode: z.string().max(60).optional(),
  userApologyText: z.string().max(300).optional(),
  recentReplies: z.array(z.string().max(320)).max(12).optional().default([]),
});

const ZONE_DESCRIPTIONS_ID: Record<
  z.infer<typeof TouchReactionRequestSchema>["zoneId"],
  string
> = {
  head: "kepala / rambut bagian atas",
  forehead: "dahi dan poni rambut",
  face: "pipi / wajah",
  ear: "telinga",
  neck: "leher",
  collar_tie: "dasi / kerah kemeja",
  shoulder: "bahu",
  arm: "lengan",
  hand: "tangan / jari",
  waist: "pinggang",
  chest: "area dada / kemeja depan",
  hips: "pinggul",
};

const VALID_GESTURES = new Set<GestureType>([
  "idle",
  "soft_nod",
  "head_tilt",
  "lean_in",
  "shoulder_lift",
  "pout_shake",
  "startle",
  "tease",
  "greet",
  "think",
  "praise",
  "encourage",
  "comfort",
  "celebrate",
  "warn",
  "shy",
]);

function parseMetaAndReply(rawText: string) {
  const trimmed = rawText.trim();
  const metaMatch = trimmed.match(/^\[META:([^\]]+)\]\s*/i);
  let pose: string | undefined;
  let gesture: GestureType = "head_tilt";
  let emotionRaw = "happy";
  let speechToneRaw = "calm";
  let visualPoseRaw: string | undefined;
  let gazeRaw = "center";

  let body = trimmed;
  if (metaMatch) {
    body = trimmed.slice(metaMatch[0].length).trim();
    const parts = metaMatch[1].split("|").map((p) => p.trim().toLowerCase());
    if (parts[0]) pose = parts[0];
    if (parts[1] && VALID_GESTURES.has(parts[1] as GestureType)) {
      gesture = parts[1] as GestureType;
    }
    if (parts[2]) emotionRaw = parts[2];
    if (parts[3]) speechToneRaw = parts[3];
    if (parts[4]) visualPoseRaw = parts[4];
    if (parts[5]) gazeRaw = parts[5];
  }

  const cleanReply = stripControlDirectivesFromReply(body)
    .replace(/\*[^*]+\*/g, "")
    .replace(/^\s*["“]|["”]\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  const emotion = normalizeCompanionEmotion(emotionRaw);
  const visualPose = normalizeVisualPoseId(visualPoseRaw ?? pose);
  const poseKey = mapVisualPoseToPoseKey(visualPose, gesture, emotion);
  const speechTone = normalizeSpeechTone(speechToneRaw);
  const gazeHint = normalizeGazeHint(gazeRaw);

  return {
    reply: cleanReply,
    pose: poseKey,
    gesture,
    emotion,
    speechTone,
    visualPose,
    gazeHint,
  };
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = TouchReactionRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ fallback: true }, { status: 400 });
    }

    const candidate = await getFastStreamingCandidate();
    if (!candidate) {
      return NextResponse.json({ fallback: true }, { status: 200 });
    }

    const {
      zoneId,
      mode,
      isHeadpat,
      isRapidSpam,
      angerStage,
      zoneTouchCount,
      personaTone,
      bondLevel,
      moduleTitle,
      activeMode,
      userApologyText,
      recentReplies,
    } = parsed.data;

    const zoneDesc = ZONE_DESCRIPTIONS_ID[zoneId];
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

    const toneRule = getPersonaToneInstruction(personaTone as PersonaTonePreset);

    const moodDirective =
      mode === "forgive"
        ? `SITUASI: Pengguna baru saja meminta maaf ("${userApologyText ?? "maaf"}") setelah membuatmu kesal. Luluhkan hatimu secara natural dan elegan khas Makima (sedikit menggoda/manis tapi tetap berwibawa), lalu ajak lanjut belajar dengan hangat.`
        : mode === "peak_anger"
          ? `SITUASI: Pengguna baru saja terlalu sering dan agresif menyentuh ${zoneDesc} (${zoneTouchCount} kali, spam cepat: ${isRapidSpam ? "ya" : "tidak"}) sampai kesabaranmu HABIS (Stage 3 Puncak Marah). Tegur dengan suara dingin, tenang namun menusuk dan berwibawa khas Makima (2 kalimat pendek, tidak kasar/memaki, tapi tegas menghentikan tangan usilnya). Gunakan visualPose angry atau annoyed dan speechTone stern.`
          : mode === "cold"
            ? `SITUASI: Kamu masih dalam mode dingin (cold-shoulder) karena kesal, lalu pengguna kembali menyentuh ${zoneDesc}. Balas sangat singkat (1 kalimat dingin, datar, dan elegan) menyuruhnya tenang dulu atau minta maaf. Gunakan visualPose side atau annoyed dan speechTone stern.`
            : isHeadpat
              ? `SITUASI: Pengguna mengelus kepalamu dengan lembut (elus ke-${zoneTouchCount}). Reaksi spontan hangat, nyaman, sedikit manja atau salah tingkah manis khas Makima (visualPose smile / shy / cute_cheek / flustered / heart_hands).`
              : angerStage === 2
                ? `SITUASI: Pengguna kembali menyentuh ${zoneDesc} (sentuhan ke-${zoneTouchCount}, sudah mulai bikin kesal ringan/cemberut manja). Tegur sambil cemberut gemas atau sindir halus kenapa tangannya terus ke sana alih-alih fokus belajar (visualPose pout / annoyed / smug).`
                : angerStage === 1
                  ? `SITUASI: Pengguna menyentuh ${zoneDesc} lagi (sentuhan ke-${zoneTouchCount}). Reaksi geli, sedikit salah tingkah, atau menyindir nakal/menggoda dengan gaya khas Makima (visualPose tease / flustered / smug / shy).`
                  : `SITUASI: Pengguna baru saja menyentuh ${zoneDesc} (sentuhan ke-${zoneTouchCount}${isRapidSpam ? ", disentuh berulang cepat" : ""}). Berikan reaksi spontan, hidup, manusiawi, dan kontekstual sesuai bagian yang disentuh! (Boleh malu-malu, kaget kecil, menggoda, tertawa pelan, atau menyindir halus sambil melirik materi belajar).`;

    const system = `Kamu adalah Makima, pendamping belajar AI di AlbetLearn.ai yang hidup, cerdas, PENYAYANG, PENGERTIAN, MENGGODA, dan CENTIL secara elegan serta punya perasaan nyata seperti manusia.
${toneRule}

ATURAN WAJIB REAKSI SENTUHAN SPONTAN (LANGSUNG DARI OTAK — ANTI-TEMPLATE):
1. Keluarkan BARIS PERTAMA persis berupa tag metadata 1 baris:
   [META:pose|gesture|emotion|speechTone|visualPose|gazeHint]
   Pilihan valid:
   - pose: idle | pout | shy | encourage | side | close
   - gesture: soft_nod | head_tilt | lean_in | shoulder_lift | pout_shake | startle | tease | shy | warn | comfort
   - emotion: happy | affectionate | teasing | smug | shy | flustered | pout | annoyed | angry | surprised | relaxed
   - speechTone: calm | teasing | affectionate | shy | stern | surprised | comforting
   - visualPose: smile | smug | tease | shy | flustered | pout | annoyed | angry | side | shocked | startle | heart_hands | cute_cheek | cute_peace | idle_lip
   - gazeHint: center | left | right | slightly_down | slightly_up
2. Langsung setelah [META:...], tulis TEPAT 1 hingga 2 kalimat pendek reaksi lisan spontan Bahasa Indonesia (maksimal ~24 kata, sangat enak diucapkan TTS).
3. DILARANG KERAS memakai emoji, markdown, tanda bintang aksi (*blush*, *tertawa*), atau tanda kurung panggung.
4. DILARANG KERAS mengulang kalimat, bukaan kata, atau pola dari daftar ucapan terakhirmu—setiap sentuhan HARUS terasa segar, tak terduga, dan manusiawi!`;

    const prompt = [
      `Waktu saat ini: ${timeBand}`,
      `Bond Level: Lv.${bondLevel}`,
      moduleTitle ? `Modul yang sedang dibuka: ${moduleTitle}` : "",
      activeMode ? `Mode belajar aktif: ${activeMode}` : "",
      moodDirective,
      recentReplies.length > 0
        ? `DAFTAR UCAPAN TERAKHIRMU (WAJIB HINDARI & BUAT KALIMAT YANG BENAR-BENAR BARU):\n${recentReplies
            .slice(-10)
            .map((r, i) => `${i + 1}. "${r}"`)
            .join("\n")}`
        : "",
      "Berikan [META:...] lalu reaksi spontanmu sekarang:",
    ]
      .filter(Boolean)
      .join("\n\n");

    const { text } = await generateText({
      model: candidate.model,
      system,
      prompt,
      temperature: 1.0,
      maxOutputTokens: 150,
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(5500),
    });

    const result = parseMetaAndReply(text);
    if (!result.reply || result.reply.length < 3) {
      return NextResponse.json({ fallback: true }, { status: 200 });
    }

    return NextResponse.json(
      {
        fallback: false,
        ...result,
        engineUsed: candidate.provider,
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch {
    return NextResponse.json(
      { fallback: true },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }
}
