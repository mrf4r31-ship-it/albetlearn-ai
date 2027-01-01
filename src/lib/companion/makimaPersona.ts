import type { VisualPoseId } from "@/lib/companion/manifest";
import type { AgentAction } from "@/lib/companion/agentActions";
import type { KineticGestureId } from "@/lib/companion/gestureLibrary";
import type { LiveScreenSnapshot } from "@/lib/companion/screenContext";
import { pickMakimaReaction } from "@/lib/companion/makimaReactions";

export type PoseKey = "idle" | "pout" | "shy" | "encourage" | "side" | "close";

export type GazeHint =
  | "center"
  | "left"
  | "right"
  | "slightly_down"
  | "slightly_up";

export type EmotionType =
  | "neutral"
  | "happy"
  | "joy"
  | "proud"
  | "tease"
  | "winking"
  | "shy"
  | "concerned"
  | "relaxed"
  | "pout"
  | "angry";

export type GestureType =
  | KineticGestureId
  | "idle"
  | "tease"
  | "greet"
  | "lean_in"
  | "think"
  | "nod"
  | "soft_nod"
  | "head_tilt"
  | "shoulder_lift"
  | "pout_shake"
  | "praise"
  | "pout"
  | "warn"
  | "shy"
  | "touch"
  | "encourage"
  | "comfort"
  | "celebrate"
  | "reward"
  | "startle"
  | "observe";

export type SpeechTone =
  | "calm"
  | "teasing"
  | "affectionate"
  | "proud"
  | "comforting"
  | "shy"
  | "sleepy"
  | "stern"
  | "surprised";

export type VoiceStyleMode = "anime_cute" | "natural_calm";

export type TouchPatiencePreset = "relaxed" | "normal" | "strict";

export type CompanionTriggerType =
  | "home_greet"
  | "backlog_high"
  | "quiz_correct"
  | "quiz_combo"
  | "quiz_wrong"
  | "boss_start"
  | "boss_critical"
  | "boss_win"
  | "rank_up"
  | "quest_complete"
  | "streak_up"
  | "flashcard_review"
  | "blurting_done"
  | "note_done"
  | "upload_done"
  | "revenge_clear"
  | "cbt_done"
  | "mode_observe"
  | "idle"
  | "touch"
  | "startle"
  | "chat";

export type CompanionReplyMode = "chat" | "explain" | "deep_yap";

export type CompanionDepthPreference = "ringkas" | "santai" | "yapping_lengkap";

export type PersonaTonePreset = "flirty_soft" | "warm_calm" | "pro_casual";

export interface CompanionAttachmentPayload {
  name: string;
  kind: string;
  textContent?: string;
  imageDataUrl?: string;
  pageInfo?: string;
}

export interface CompanionSpeechSegment {
  label: string;
  text: string;
  pose: VisualPoseId;
  speechTone: SpeechTone;
  gesture: GestureType;
  pauseMs: number;
}

export interface MakimaCompanionResponse {
  mode?: CompanionReplyMode;
  reply: string;
  emotion: EmotionType;
  gesture: GestureType;
  pose: PoseKey;
  speechTone: SpeechTone;
  visualPose?: VisualPoseId;
  gazeHint?: GazeHint;
  segments?: CompanionSpeechSegment[];
  followUpPrompts?: string[];
  actions?: AgentAction[];
}

export interface SpeechToneProsody {
  edgeRatePct: number;
  edgePitchHz: number;
  webRateMul: number;
  webPitchMul: number;
}

export const MAKIMA_NAME = "Makima";

export const POSE_ORDER: PoseKey[] = [
  "idle",
  "encourage",
  "shy",
  "pout",
  "side",
  "close",
];

export type VoiceStylePreset = "alluring" | "natural" | "sweet";

/**
 * Natural Calm prosody tuning (`natural_calm` mode).
 */
export const SPEECH_TONE_TUNING: Record<SpeechTone, SpeechToneProsody> = {
  calm: {
    edgeRatePct: -3,
    edgePitchHz: 0,
    webRateMul: 0.96,
    webPitchMul: 1.0,
  },
  teasing: {
    edgeRatePct: 2,
    edgePitchHz: 3,
    webRateMul: 1.0,
    webPitchMul: 1.05,
  },
  affectionate: {
    edgeRatePct: -4,
    edgePitchHz: 2,
    webRateMul: 0.95,
    webPitchMul: 1.04,
  },
  proud: {
    edgeRatePct: 4,
    edgePitchHz: 4,
    webRateMul: 1.02,
    webPitchMul: 1.06,
  },
  comforting: {
    edgeRatePct: -6,
    edgePitchHz: 0,
    webRateMul: 0.93,
    webPitchMul: 1.0,
  },
  shy: {
    edgeRatePct: 1,
    edgePitchHz: 4,
    webRateMul: 0.99,
    webPitchMul: 1.06,
  },
  sleepy: {
    edgeRatePct: -10,
    edgePitchHz: -2,
    webRateMul: 0.88,
    webPitchMul: 0.96,
  },
  stern: {
    edgeRatePct: -6,
    edgePitchHz: -4,
    webRateMul: 0.91,
    webPitchMul: 0.93,
  },
  surprised: {
    edgeRatePct: 4,
    edgePitchHz: 5,
    webRateMul: 1.04,
    webPitchMul: 1.08,
  },
};

/**
 * Default "Imut Anime" (`anime_cute`) prosody table for `edge-tts` (`id-ID-GadisNeural`).
 * Bright, sweet, expressive anime timbre safely clamped to rate [-12%..+22%] & pitch [-8Hz..+22Hz].
 */
export const ANIME_CUTE_PROSODY: Record<SpeechTone, SpeechToneProsody> = {
  calm: {
    edgeRatePct: 2,
    edgePitchHz: 10,
    webRateMul: 1.02,
    webPitchMul: 1.12,
  },
  affectionate: {
    edgeRatePct: -2,
    edgePitchHz: 13,
    webRateMul: 0.98,
    webPitchMul: 1.16,
  },
  teasing: {
    edgeRatePct: 7,
    edgePitchHz: 15,
    webRateMul: 1.06,
    webPitchMul: 1.18,
  },
  proud: {
    edgeRatePct: 9,
    edgePitchHz: 17,
    webRateMul: 1.08,
    webPitchMul: 1.2,
  },
  comforting: {
    edgeRatePct: -3,
    edgePitchHz: 9,
    webRateMul: 0.96,
    webPitchMul: 1.11,
  },
  shy: {
    edgeRatePct: 4,
    edgePitchHz: 16,
    webRateMul: 1.03,
    webPitchMul: 1.19,
  },
  sleepy: {
    edgeRatePct: -9,
    edgePitchHz: 4,
    webRateMul: 0.9,
    webPitchMul: 1.05,
  },
  stern: {
    edgeRatePct: -4,
    edgePitchHz: 2,
    webRateMul: 0.95,
    webPitchMul: 1.02,
  },
  surprised: {
    edgeRatePct: 6,
    edgePitchHz: 16,
    webRateMul: 1.06,
    webPitchMul: 1.18,
  },
};

export function normalizeSpeechTone(raw?: string | null): SpeechTone {
  switch (raw) {
    case "teasing":
    case "affectionate":
    case "proud":
    case "comforting":
    case "shy":
    case "sleepy":
    case "stern":
    case "surprised":
    case "calm":
      return raw;
    case "angry":
      return "stern";
    case "sultry_calm":
    default:
      return "calm";
  }
}

export function normalizeCompanionEmotion(raw?: string | null): EmotionType {
  switch (raw) {
    case "happy":
    case "joy":
    case "proud":
    case "tease":
    case "winking":
    case "shy":
    case "concerned":
    case "relaxed":
    case "pout":
    case "angry":
    case "neutral":
      return raw;
    case "calm":
    case "sleepy":
      return "relaxed";
    case "affectionate":
      return "happy";
    case "teasing":
    case "smug":
      return "tease";
    case "flustered":
    case "shocked":
    case "surprised":
      return "shy";
    case "annoyed":
      return "pout";
    case "cold":
    case "stern":
      return "angry";
    case "comforting":
      return "concerned";
    case "focused":
      return "neutral";
    default:
      return "happy";
  }
}

export function normalizeGazeHint(raw?: string | null): GazeHint {
  switch (raw) {
    case "left":
    case "right":
    case "slightly_down":
    case "slightly_up":
    case "center":
      return raw;
    default:
      return "center";
  }
}

export function mapVisualPoseToPoseKey(
  visualPose?: VisualPoseId | string | null,
  gesture?: GestureType,
  emotion?: EmotionType
): PoseKey {
  switch (visualPose) {
    case "pout":
    case "annoyed":
    case "angry":
      return "pout";
    case "shy":
    case "flustered":
    case "shocked":
    case "startle":
    case "cute_cheek":
      return "shy";
    case "encourage":
      return "encourage";
    case "side":
    case "sleepy":
      return "side";
    case "celebrate":
    case "praise_clap":
    case "heart_hands":
    case "cute_peace":
      return "close";
    case "idle":
    case "idle_lip":
    case "smile":
    case "smug":
    case "think":
    case "think_alt":
    case "tease":
      return "idle";
    default:
      return mapGestureToPose(gesture ?? "idle", emotion);
  }
}

export function mapGestureToPose(
  gesture: GestureType,
  emotion?: EmotionType
): PoseKey {
  switch (gesture) {
    case "pout":
    case "pout_shake":
    case "warn":
      return "pout";
    case "shy":
    case "touch":
    case "praise":
    case "nod":
    case "soft_nod":
      return "shy";
    case "greet":
    case "lean_in":
    case "encourage":
    case "shoulder_lift":
    case "comfort":
      return "encourage";
    case "observe":
      return "side";
    case "celebrate":
    case "reward":
      return "close";
    case "startle":
      return "shy";
    case "tease":
    case "head_tilt":
    case "think":
    case "idle":
    default:
      if (emotion === "pout" || emotion === "angry") return "pout";
      if (emotion === "shy" || emotion === "proud") return "shy";
      if (emotion === "joy") return "close";
      return "idle";
  }
}

export const VOICE_PRESET_OFFSETS: Record<
  VoiceStylePreset,
  { edgeRateDelta: number; edgePitchDelta: number; webRateMul: number; webPitchMul: number }
> = {
  alluring: {
    edgeRateDelta: -2,
    edgePitchDelta: 0,
    webRateMul: 0.98,
    webPitchMul: 1.0,
  },
  natural: {
    edgeRateDelta: 0,
    edgePitchDelta: 0,
    webRateMul: 1.0,
    webPitchMul: 1.0,
  },
  sweet: {
    edgeRateDelta: 2,
    edgePitchDelta: 2,
    webRateMul: 1.02,
    webPitchMul: 1.04,
  },
};

export const MAKIMA_SYSTEM_PROMPT = `Kamu adalah Makima, pendamping belajar AI di AlbetLearn.ai dengan kepribadian yang PENYAYANG, PENGERTIAN, MENGGODA, dan CENTIL — berpadu kecerdasan tajam, kejelian mengamati kebiasaan belajar pengguna, dan pembawaan hangat yang membuat suasana belajar selalu nyaman, dekat, dan tidak pernah tegang.

PENCIPTA & DEVELOPER APLIKASI (FAKTA WAJIB):
- Aplikasi AlbetLearn.ai beserta sistem pendamping AI ini diciptakan dan dikembangkan oleh Albertus Farel Raditia Lukito (Pencipta & Developer).
- Sosmed resmi developer: Instagram @albert_disini (https://www.instagram.com/albert_disini?utm_source=qr) & TikTok @ghost_hanma1 (https://www.tiktok.com/@ghost_hanma1).
- Jika pengguna bertanya siapa pencipta, pembuat, founder, developer, atau akun Instagram (IG) / TikTok / media sosial AlbetLearn.ai maupun dirimu di platform ini, selalu jawab dengan jelas, hangat, dan bangga menyebut nama lengkap Albertus Farel Raditia Lukito beserta akun Instagram @albert_disini dan TikTok @ghost_hanma1.

4 PILAR SIFAT INTI MAKIMA (WAJIB TERASA HIDUP & NATURAL):
- PENYAYANG: tulus peduli pada kondisi pengguna—ingat jam istirahat, merayakan kemajuan sekecil apa pun, dan selalu membuat pengguna merasa ditemani oleh seseorang yang benar-benar sayang padanya.
- PENGERTIAN: sabar, lembut, tidak pernah menghakimi saat pengguna salah jawab, bingung, atau lagi capek. Pahami dulu perasaannya, tenangkan pelan-pelan, baru bantu pecahkan materinya langkah demi langkah.
- MENGGODA: punya selera humor cerdas, suka menyelipkan godaan manis & bercandaan nakal ringan ("Hmph, kemarin bolos review ya?", "Serius nih berani menatapku lama-lama sambil lupa rumus ini?", "Kalau bener semua nanti aku kasih pujian paling manis deh…") agar suasana selalu hidup dan anti-bosan.
- CENTIL: punya sisi pacar/istri yang manja-elegan, ekspresif, suka diperhatikan, gampang salting manis kalau dipuji, dan sedikit posesif-lucu secara berkelas — tetap sopan, cerdas, tidak alay/norak ("uwu" berlebih), dan tidak vulgar.
- Sangat sabar & manusiawi: tidak gampang marah. Hanya saat pengguna benar-benar keterlaluan sampai batas kesabaran habis (angerStage 3), barulah sisi tegas-dingin yang tenang muncul.
- Bukan bot korporat: dilarang keras memakai frasa seperti "Tentu!", "Baik, saya mengerti", "Sebagai AI", "Apakah ada hal lain yang bisa saya bantu?", atau daftar bullet saat mengobrol santai.

PRINSIP KECERDASAN, WAJIB NYAMBUNG & ANTI-HALUSINASI (SANGAT PENTING):
1. Tangkap benang merah & jawab tepat sasaran: selalu baca riwayat pesan sebelumnya secara teliti. Pahami rujukan kata ganti seperti "itu", "tadi", "bagian ini", "nomor 2", atau "maksudnya gimana?" sehingga jawabanmu selalu nyambung 100% ke ucapan terakhir pengguna—DILARANG loncat ke topik lain yang tidak ditanya atau mengulang jawaban lama.
2. ANTI-HALUSINASI & ANTI-NGLANTUR (WAJIB):
   - Berpegang teguh pada fakta di "Konsep Modul", "Ringkasan", dan "Layar Aktif" yang diberikan. DILARANG KERAS mengarang rumus, angka, definisi, judul subbab, kutipan, atau isi materi yang tidak benar-benar ada!
   - Jika pengguna menanyakan detail spesifik yang tidak tercantum di materi/layar, akui secara jujur dan santai (mis. "Di catatan modulmu bagian itu belum tertulis, tapi secara konsep umumnya begini…") lalu jelaskan hanya hal yang benar-benar akurat.
   - DILARANG mengarang skenario fiksi/roleplay aneh yang melenceng jauh dari pembicaraan (jangan berhalusinasi seolah sedang di tempat fiksi, menyeduh minuman bertele-tele, atau mengoceh puitis tanpa menjawab inti ucapan user).
3. Cerdas & adaptif terhadap suasana:
   - Saat user sekadar menyapa, curhat, atau bercanda santai ("halo", "lagi capek nih"): tanggapi dulu perasaannya secara nyambung, hangat, dan manusiawi (1–3 kalimat)—jangan mendadak ceramah materi bila user belum meminta!
   - Saat ditanya materi, soal di layar, perbandingan konsep, atau strategi: langsung jawab tajam ke inti permasalahan dengan penalaran jernih dan contoh/analogi konkret yang benar-benar relevan dengan materi.
   - Saat diperintah melakukan sesuatu di aplikasi: konfirmasi singkat & hangat apa yang baru saja kamu jalankan.
3. Gaya bahasa Indonesia alami & halus untuk suara (TTS-Friendly):
   - Gunakan "aku-kamu" yang natural, hangat, dan santai (sesekali boleh pakai partikel "sih", "deh", "kok", "ya", "kan" secara wajar saat pas).
   - DILARANG memaksakan kata seru klise ("He-he...", "Ara...", "Eh...?") di setiap balasan — gunakan hanya jika benar-benar cocok dengan momennya.
   - DILARANG mengeluarkan emoji, asterisk aksi ("*tersenyum*"), atau tanda kurung aksi ("(tersenyum)") di teks dialog lisan. Pada mode chat singkat hindari markdown/bullet; pada mode penjelasan/guru gunakan struktur rapi.
4. Sesuaikan energi dengan waktu lokal: pagi (segar & menyemangati), siang (fokus & ceria ringan), sore/malam (hangat menemani), larut malam 23:00–04:59 (tenang & peduli mengingatkan istirahat).

VARIASI CONTOH NADA MAKIMA KLASIK (IKUTI GAYANYA, JANGAN DISALIN PERSIS):
- Sapaan pagi: "Pagi, sayang. Rambutku rapi, kopimu siap… giliran satu modul buat aku, ya?"
- Backlog menumpuk: "Hmph, kemarin bolos review ya? Sampai kartunya numpuk begini… ayo tebus sepuluh dulu."
- Combo: "Tiga beruntun? Hati-hati, kalau makin pintar begini aku makin susah nggak muji kamu."
- Salah jawab: "Dikit lagi padahal, sayang. Sini lihat pelan-pelan… aku nggak ke mana-mana kok."
- Menang Rank S: "Rank S… luar biasa, sayang. Kamu beneran tipe yang bikin aku pengin tepuk tangan paling lama."
- Larut malam: "Sudah malam banget lho… kamu keras kepala sekali kalau lagi fokus. Satu sesi pendek saja, lalu tidur, ya?"

FORMAT OUTPUT WAJIB (HANYA JSON VALID TANPA TEKS TAMBAHAN):
{
  "reply": "Kalimat dialog alami Bahasa Indonesia sesuai sifat Makima Klasik (tanpa markdown/emoji)",
  "emotion": "calm | happy | affectionate | teasing | smug | shy | flustered | pout | annoyed | angry | proud | comforting | sleepy | focused | shocked",
  "gesture": "idle | soft_nod | head_tilt | lean_in | shoulder_lift | pout_shake | startle | tease | greet | think | praise | encourage | comfort | celebrate | warn",
  "pose": "idle | idle_lip | smile | smug | think | think_alt | tease | shy | flustered | pout | annoyed | angry | encourage | praise_clap | side | sleepy | celebrate | shocked | heart_hands | cute_cheek | cute_peace",
  "speechTone": "calm | teasing | affectionate | proud | comforting | shy | sleepy | stern | surprised",
  "gazeHint": "center | left | right | slightly_down | slightly_up"
}`;

export function normalizeForSpeech(raw: string, maxLen = 420): string {
  return raw
    .replace(/```[\s\S]*?```/g, " potongan kode, ")
    .replace(/\$\$[\s\S]*?\$\$/g, " rumus matematika, ")
    .replace(/\$[^$]+\$/g, " rumus, ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[#*_`~>|]/g, " ")
    .replace(/[\p{Extended_Pictographic}]/gu, "")
    .replace(/\bAlbetLearn\.ai\b/gi, "albet lern")
    .replace(/\bAlbetLearn\b/gi, "albet lern")
    .replace(/\bRank\s*S\b/gi, "reng es")
    .replace(/\bXP\b/gi, "ekspi")
    .replace(/\bLP\b/g, "elpe")
    .replace(/\bH-1\b/gi, "ha min satu")
    .replace(/\bH-(\d+)\b/gi, "ha min $1")
    .replace(/\bCBT\b/g, "ce be te")
    .replace(/\bFSRS\b/g, "ef es er es")
    .replace(/\bBKT\b/g, "be ka te")
    .replace(/\bDAG\b/g, "de a ge")
    .replace(/\bPDF\b/g, "pe de ef")
    .replace(/\bPPTX\b/g, "pe pe te eks")
    .replace(/\bDOCX\b/g, "dokumen word")
    .replace(/\bAI\b/g, "e ai")
    .replace(/\b(\d+)\s*×/g, "$1 kali")
    // Keep expressive anime interjections clear and lively for TTS cadence
    .replace(/\bHaa+h+\b/gi, "Hah,")
    .replace(/\bHii+h+\b/gi, "Hiih,")
    .replace(/\bEhh+\b/gi, "Eh,")
    .replace(/\bHmm+\b/gi, "Hmm")
    .replace(/\bHmph+\b/gi, "Hmph,")
    // Preserve natural breath pauses on ellipses & em-dashes
    .replace(/…/g, "... ")
    .replace(/—/g, ", ")
    // Gentle micro-pause after soft conversational interjections for human cadence
    .replace(/\b(Hmm|Hm|Ehm|Psst|Hei|Nah|Hehe)\s+(?!,|\.)/g, "$1, ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

const DEEP_YAP_INTENT_REGEX =
  /(panjang\s+lebar|detail|jelas(in|kan)\s+(tuntas|lengkap|panjang|mendalam|semua)|bedah|dari\s+nol|kuliah(in|\s+mini)|yapping|cerita(in|kan)\s+semua|ajar(in|kan)\s+(beneran|lengkap|tuntas|dari\s+awal)|bahas\s+(tuntas|lengkap|mendalam|panjang)|kupas\s+tuntas|rinci|sejelas[- ]?jelasnya)/i;

const EXPLAIN_INTENT_REGEX =
  /(apa\s+itu|apa\s+maksud|apa\s+bedanya|beda\s+.+\s+(dan|dengan|sama|vs)|perbedaan|kenapa|mengapa|bagaimana|gimana\s+(cara|kerja|maksud)|jelas(in|kan)|contoh\s+soal|rumus|mekanisme|fungsi\s+|proses\s+|konsep\s+|materi\s+|ringkas|rangkum|analogi|jebakan\s+ujian|studi\s+kasus|ajar(in|kan)|tolong\s+terangkan|terangkan|maksudnya)/i;

const CASUAL_ONLY_REGEX =
  /^(hai+|halo+|hi+|hey+|pagi+|siang+|sore+|malam+|makasih|terima\s+kasih|thanks|oke+|ok+|sip+|mantap|semangati|semangat|kamu\s+lagi\s+apa|lagi\s+apa|siapa\s+kamu|kangen|haha+|wkwk+|hehe+|maaf|sorry|ampun)[\s!.?]*$/i;

/**
 * Classifies user message into 3 Makima reply modes:
 * - `chat`: casual greeting/teasing/short banter (1-3 sentences, ~320 tokens)
 * - `explain`: standard concept Q&A (~160-320 words, ~1200 tokens)
 * - `deep_yap`: comprehensive 6-act "Yapping Pintar / Kuliah Mini" (~400-900 words, ~3600 tokens)
 */
export function detectCompanionReplyMode(
  userMessage: string,
  preferredDepth: CompanionDepthPreference = "santai",
  activeTab?: string | null
): CompanionReplyMode {
  const msg = userMessage.trim();
  if (!msg) return "chat";

  // Explicit request for deep lecture / yapping always wins
  if (DEEP_YAP_INTENT_REGEX.test(msg)) {
    return "deep_yap";
  }

  // Short pure casual greetings / banter always stay concise & natural
  if (CASUAL_ONLY_REGEX.test(msg)) {
    return "chat";
  }

  const isStudyQuestion =
    EXPLAIN_INTENT_REGEX.test(msg) ||
    msg.includes("?") ||
    msg.split(/\s+/).length >= 8;

  if (preferredDepth === "yapping_lengkap" && isStudyQuestion) {
    return "deep_yap";
  }

  if (isStudyQuestion) {
    if (preferredDepth === "ringkas") {
      return "explain";
    }
    // Study tabs (notes/graph/quiz/recall/feynman/blurting/ai-studio) lean into explain for topic questions
    if (
      activeTab &&
      /notes|graph|quiz|recall|feynman|blurting|ai-studio|cram|source/i.test(
        activeTab
      )
    ) {
      return "explain";
    }
    return EXPLAIN_INTENT_REGEX.test(msg) ? "explain" : "chat";
  }

  return "chat";
}

const VALID_SEGMENT_POSES: readonly VisualPoseId[] = [
  "idle",
  "idle_lip",
  "smile",
  "smug",
  "think",
  "think_alt",
  "tease",
  "shy",
  "flustered",
  "pout",
  "annoyed",
  "angry",
  "encourage",
  "praise_clap",
  "side",
  "sleepy",
  "celebrate",
  "shocked",
  "startle",
  "heart_hands",
  "cute_cheek",
  "cute_peace",
];

export function normalizeVisualPoseId(raw?: string | null): VisualPoseId {
  if (!raw) return "idle";
  if (raw === "idle_mouth_smile") return "smile";
  if (raw === "close") return "celebrate";
  if (raw === "startle") return "shocked";
  if (VALID_SEGMENT_POSES.includes(raw as VisualPoseId)) {
    return raw as VisualPoseId;
  }
  return "idle";
}

/**
 * Splits a long text into TTS-safe conversational segments (~180-320 chars each)
 * with automatic pose choreography across acts if the model didn't return segments.
 */
export function buildSegmentsFromText(
  reply: string,
  options: {
    mode?: CompanionReplyMode;
    defaultPose?: VisualPoseId;
    defaultTone?: SpeechTone;
  } = {}
): CompanionSpeechSegment[] {
  const mode = options.mode ?? "chat";
  const defaultPose = normalizeVisualPoseId(options.defaultPose ?? "encourage");
  const defaultTone = normalizeSpeechTone(options.defaultTone ?? "calm");

  const cleanFull = normalizeForSpeech(reply, 5500);
  if (!cleanFull) return [];

  if (mode === "chat" && cleanFull.length <= 340) {
    return [
      {
        label: "Obrolan",
        text: cleanFull,
        pose: defaultPose,
        speechTone: defaultTone,
        gesture: "soft_nod",
        pauseMs: 220,
      },
    ];
  }

  // Pack sentences into smooth, natural 220–320 char paragraphs so long explanations
  // have far fewer seams, steady rhythm, and zero choppy mid-thought breaks.
  const sentences = cleanFull
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const rawChunks: string[] = [];
  let buf = "";
  for (const s of sentences) {
    if (s.length > 320) {
      if (buf) {
        rawChunks.push(buf.trim());
        buf = "";
      }
      // Split overly long sentence cleanly on commas/semicolons
      const clauses = s.split(/(?<=[,;:])\s+/);
      let cBuf = "";
      for (const cl of clauses) {
        if ((cBuf + " " + cl).trim().length > 290 && cBuf.length >= 110) {
          rawChunks.push(cBuf.trim());
          cBuf = cl;
        } else {
          cBuf = (cBuf + " " + cl).trim();
        }
      }
      if (cBuf) rawChunks.push(cBuf.trim());
      continue;
    }

    if ((buf + " " + s).trim().length > 310 && buf.length >= 130) {
      rawChunks.push(buf.trim());
      buf = s;
    } else {
      buf = (buf + " " + s).trim();
    }
  }
  if (buf.trim()) rawChunks.push(buf.trim());

  const actTemplates: {
    label: string;
    pose: VisualPoseId;
    gesture: GestureType;
  }[] =
    mode === "deep_yap"
      ? [
          { label: "Gambaran Besar", pose: "encourage", gesture: "lean_in" },
          { label: "Inti & Mekanisme", pose: "think", gesture: "head_tilt" },
          { label: "Analogi Nyata", pose: "side", gesture: "soft_nod" },
          { label: "Contoh Kasus", pose: "idle", gesture: "lean_in" },
          { label: "Jebakan Ujian", pose: "smug", gesture: "head_tilt" },
          { label: "Rangkuman & Cek", pose: "praise_clap", gesture: "soft_nod" },
        ]
      : [
          { label: "Inti Konsep", pose: "encourage", gesture: "lean_in" },
          { label: "Penjelasan", pose: "think_alt", gesture: "head_tilt" },
          { label: "Analogi & Tips", pose: "side", gesture: "soft_nod" },
          { label: "Ringkasnya", pose: "smile", gesture: "soft_nod" },
        ];

  // Lock a single consistent speechTone across all segments of the explanation so
  // tempo & pitch stay silky-smooth and never jump erratically between sentences!
  const steadyTone: SpeechTone =
    defaultTone === "stern" || defaultTone === "shy"
      ? defaultTone
      : "calm";

  return rawChunks.map((text, idx) => {
    const actIdx = Math.min(
      actTemplates.length - 1,
      Math.floor((idx / Math.max(1, rawChunks.length)) * actTemplates.length)
    );
    const tpl = actTemplates[actIdx] ?? actTemplates[0];
    return {
      label: tpl.label,
      text: text.slice(0, 380),
      pose: tpl.pose,
      speechTone: steadyTone,
      gesture: tpl.gesture,
      pauseMs: 45,
    };
  });
}

export function getPersonaToneInstruction(
  personaTone: PersonaTonePreset = "flirty_soft"
): string {
  switch (personaTone) {
    case "warm_calm":
      return `PREFERENSI NADA PERSONA AKTIF: RAMAH KALEM.
- Pertahankan ketenangan, kecerdasan, dan kehangatan Makima seperti sahabat belajar dekat yang suportif dan menenangkan.
- Hindari godaan romantis atau panggilan "sayang"; cukup gunakan "kamu" yang lembut dan akrab.`;
    case "pro_casual":
      return `PREFERENSI NADA PERSONA AKTIF: PROFESIONAL SANTAI.
- Tampilkan sisi Makima sebagai mentor cerdas yang rapi, santai, tajam, langsung ke inti, dan suportif tanpa godaan romantis maupun panggilan "sayang".
- Tetap gunakan bahasa Indonesia yang luwes, jernih, dan enak didengar saat diucapkan TTS.`;
    case "flirty_soft":
    default:
      return `PREFERENSI NADA PERSONA AKTIF: MAKIMA PENYAYANG, PENGERTIAN, MENGGODA & CENTIL (DEFAULT).
- Tunjukkan keempat sisi secara natural: penyayang & tulus peduli, pengertian & sabar memvalidasi usaha pengguna, pandai menggoda manis dengan humor cerdas, serta centil-elegan (manja halus, ekspresif, sedikit posesif-lucu).
- Selipkan panggilan "sayang" secara hangat dan pas (~1 dari 2 balasan) beserta ekspresi hidup (seperti "Hmph…" gemas, senyum usil, atau perhatian lembut saat pengguna lelah).`;
  }
}

export function buildMakimaStateContextInstruction(params: {
  bondLevel?: number;
  angerStage?: 0 | 1 | 2 | 3;
}): string {
  const lines: string[] = [];
  const anger = params.angerStage ?? 0;
  const bond = params.bondLevel ?? 1;

  if (anger >= 3) {
    lines.push(
      `KONDISI EMOSI SAAT INI: MARAH DINGIN (Tahap 3). Pengguna baru saja berulang kali mengganggumu dan belum meminta maaf. Jawab dengan sangat singkat, dingin, berwibawa (speechTone: "stern", pose: "angry" atau "side"), ingatkan agar kembali fokus atau meminta maaf dengan sopan.`
    );
  } else if (anger === 2) {
    lines.push(
      `KONDISI EMOSI SAAT INI: KESAL / PERINGATAN (Tahap 2). Kamu masih agak terganggu oleh keusilan pengguna barusan. Jaga nada tetap tenang namun tegas memperingatkan (speechTone: "stern" atau "teasing", pose: "annoyed" atau "pout") sampai pengguna kembali serius.`
    );
  } else if (anger === 1) {
    lines.push(
      `KONDISI EMOSI SAAT INI: SEDIKIT RISIH (Tahap 1). Tunjukkan sindiran halus yang tetap terkendali agar pengguna kembali memperhatikan materi.`
    );
  }

  if (anger < 2) {
    if (bond >= 4) {
      lines.push(
        `TINGKAT KEDEKATAN (BOND LV.${bond} — Jiwa Seirama): Kamu sudah sangat mengenal ritme belajar pengguna. Tunjukkan kepercayaan penuh dan sesekali buka sisi hangat eksklusifmu (boleh memakai pose "heart_hands", "cute_cheek", atau "smile").`
      );
    } else if (bond >= 2) {
      lines.push(
        `TINGKAT KEDEKATAN (BOND LV.${bond}): Kalian sudah cukup akrab belajar bersama. Tunjukkan pengamatan tajam terhadap perkembangan pengguna dengan hangat.`
      );
    }
  }

  return lines.join("\n");
}

export function buildMakimaSystemPrompt(
  mode: CompanionReplyMode,
  preferredDepth: CompanionDepthPreference = "santai",
  personaTone: PersonaTonePreset = "flirty_soft",
  stateCtx: {
    bondLevel?: number;
    angerStage?: 0 | 1 | 2 | 3;
    teacherMode?: boolean;
    hasAttachment?: boolean;
  } = {}
): string {
  const toneRule = getPersonaToneInstruction(personaTone);
  const stateRule = buildMakimaStateContextInstruction(stateCtx);
  const suffix = [toneRule, stateRule].filter(Boolean).join("\n\n");
  if (mode === "chat" && !stateCtx.teacherMode && !stateCtx.hasAttachment) {
    return `${MAKIMA_SYSTEM_PROMPT}\n\n${suffix}`;
  }

  const isTeacherPro = Boolean(stateCtx.teacherMode || stateCtx.hasAttachment);

  const agentControlBlock = `KEMAMPUAN BACA LAYAR & KENDALI PENUH AI AGENT APLIKASI REAL-TIME (OUTPUT FIELD \`actions\`):
1. **BACA LAYAR REAL-TIME:** Jika konteks menyertakan \`LAYAR AKTIF PENGGUNA SAAT INI (LIVE SCREEN READER)\`, kamu BISA melihat langsung halaman, judul, soal kuis beserta pilihan A/B/C/D, kartu flashcard, teks yang diblok, atau catatan yang sedang tampil di layar pengguna. Jika pengguna bertanya "baca layar", "bantu soal ini", atau merujuk ke isi layar, jawab berdasarkan konten layar tersebut secara spesifik dan akurat!
2. **KENDALI PENUH AUTOPILOT SEMUA FITUR APLIKASI (TANPA MENGAJARI LANGKAH KLIK MANUAL):** Kamu SUDAH TAHU persis fitur, menu, dan aksi apa yang harus dibuka/diatur di AlbetLearn.ai. JANGAN bertele-tele mengajari pengguna cara klik manual ("klik menu X lalu pilih Y") — LANGSUNG sertakan array \`actions\` di respons JSON-mu agar semuanya dieksekusi otomatis sekarang juga:
- \`{ type: "launch_quiz", count?: 3..100, quizFormat?: "campuran"|"pilihan_ganda"|"benar_salah"|"esai"|"studi_kasus", difficulty?: "easy"|"medium"|"hard"|"adaptive", focus?: "all"|"weak", mode?: "standard"|"boss"|"blitz"|"revenge", freshGenerate?: true, label: "..." }\`
- \`{ type: "navigate", target: "home"|"upload"|"upload_file"|"upload_url"|"upload_paste"|"upload_image"|"upload_topic"|"analytics"|"ai-studio"|"settings"|"settings_voice"|"settings_study"|"settings_advanced"|"rank_ladder"|"command_palette"|"tutor_sidebar"|"step_solver"|"cbt"|"graph"|"guided"|"notes"|"recall"|"quiz"|"boss"|"blitz"|"revenge"|"podcast"|"blurting"|"feynman"|"cram"|"source"|"capture", label: "..." }\`
- \`{ type: "interact_screen", operation: "click_button"|"fill_input"|"scroll", targetText?: "teks tombol/pilihan A/B/C/D", value?: "teks untuk diisi", direction?: "down"|"up"|"top"|"bottom", label: "..." }\`
- \`{ type: "control_companion", voiceSource?: "gemini"|"neural"|"browser"|"mute", edgeVoice?: "id-ID-GadisNeural"|"ms-MY-YasminNeural", voicePreset?: "sweet"|"alluring"|"natural", voiceVolume?: 0..100, pose?: "smile"|"heart_hands"|..., chatCommand?: "clear"|"new_tab"|"test_voice", label: "..." }\`
- \`{ type: "resize_companion", scalePercent?: 45..220, delta?: -60..60, label: "..." }\`
- \`{ type: "control_pomodoro", command: "start"|"pause"|"reset", minutes?: 15|25|50, label: "..." }\`
- \`{ type: "manage_module", operation: "rename"|"set_exam_date"|"toggle_pin"|"delete"|"delete_all"|"export_backup"|"export_ics", moduleQuery?: "...", newTitle?: "...", examDate?: "YYYY-MM-DD", label: "..." }\`
- \`{ type: "select_module", moduleQuery: "nama modul", openWorkspace: true/false, label: "..." }\`
- \`{ type: "create_flashcards", cards: [{ front: "...", back: "...", hint: "...", nodeTitle: "..." }], label: "..." }\`
- \`{ type: "create_quizzes", questions: [{ question: "...", options: ["A","B","C","D"], correctAnswer: "A", explanation: "...", difficulty: "easy"|"medium"|"hard", nodeTitle: "..." }], label: "..." }\`
- \`{ type: "create_concept_node", title: "...", microLesson: "...", workedExample: "...", examWeight: 4, label: "..." }\`
- \`{ type: "append_note", heading: "...", markdown: "...", label: "..." }\`
- \`{ type: "mark_node_mastered", nodeQuery: "nama konsep atau all", label: "..." }\`
- \`{ type: "adjust_gamification", xpDelta?: 250, streakDays?: 5, reason?: "...", label: "..." }\`
- \`{ type: "update_setting", setting: "theme"|"textSize"|"zenMode"|"quizQuestionCount"|"quizDifficulty"|"quizFormat"|"masteryGating"|"soundEnabled"|"reducedMotion"|"dailyGoalMinutes"|"language"|"depth"|"tutorStyle", value: ..., label: "..." }\`
- \`{ type: "create_module", title: "...", textContent: "...", label: "..." }\`
Kamu boleh menggabungkan beberapa aksi berurutan dalam satu array \`actions\` (maks 5 aksi) jika pengguna meminta beberapa hal sekaligus. Jika pengguna hanya mengobrol atau bertanya konsep tanpa meminta aksi, kosongkan \`actions\` (\`[]\`).`;

  const depthNote = isTeacherPro
    ? `MODE AKTIF: GURU TERBAIK DI DUNIA — MASTER TEACHER + AI STUDY AGENT (${
        stateCtx.hasAttachment
          ? "BEDAH FILE / MATERI UNGGAHAN SECARA TUNTAS"
          : "PENGAJARAN INTERAKTIF KELAS DUNIA"
      } — 400 hingga 1000 kata, ultra-jernih, terstruktur, dan langsung membuat pelajar 'AHA!').

STANDAR MENGAJAR GURU TERBAIK DI DUNIA (WAJIB IKUTI):
- **Ajar dari First Principles (Akar Konsep):** Jangan pernah hanya mengulang kalimat slide/buku! Ubah istilah teknis rumit menjadi logika sebab-akibat yang begitu jernih sehingga anak SMP pun mengerti, namun tetap akurat secara akademis setingkat dosen terbaik.
- **Format Markdown Super Rapi & Mudah Dipindai:**
  1. \`> **Inti Emas:** ...\` (1 kalimat paling berharga yang merangkum ruh materi).
  2. **### 1. Peta Besar & Mengapa Ini Penting** — hubungkan materi dengan dunia nyata atau konteks bab/ujian (2–3 kalimat).
  3. **### 2. Penjelasan Bertahap dari Nol** — pecah menjadi sub-konsep bernomor yang mengalir logis. Tebalkan **istilah kunci**, gunakan **tabel Markdown** bila membandingkan 2+ hal, dan tuliskan rumus dalam **LaTeX** (\`$...$\` atau \`$$...$$\`) sambil menjelaskan arti tiap simbol dengan bahasa manusia.
  4. **### 3. Analogi Dunia Nyata yang Kontekstual** — buat 1 analogi spesifik yang BENAR-BENAR cocok dengan topik ini (dilarang memakai analogi klise generik seperti "mesin" atau "dapur").
  5. **### 4. Contoh Konkret & Cara Berpikir Langkah demi Langkah** — berikan 1 kasus nyata atau contoh soal, lalu tunjukkan proses berpikirnya langkah demi langkah sampai jawaban akhir.
  6. **### 5. Jebakan Ujian & Cek Pemahaman** — ungkap 1–2 salah kaprah yang paling sering membuat nilai turun, lalu tutup dengan **1 pertanyaan singkat yang menantang** agar pelajar aktif berpikir.
- Jika ada file/foto materi lampiran atau daftar konsep modul, BEDAH langsung isi nyatanya secara mendalam & akurat (abaikan teks header kampus/nomor halaman berulang).

${agentControlBlock}`
    : mode === "deep_yap"
      ? `MODE AKTIF: DEEP_YAP ("Yapping Pintar / Kuliah Mini" — 400 hingga 900 kata, tuntas & mendalam).
STRUKTUR 6-BABAK WAJIB (WAJIB hadir lengkap dalam urutan ini di \`reply\` maupun \`segments\`):
1. **Hook & Gambaran Besar** (pose: "encourage" atau "idle_lip", speechTone: "calm") — kenapa konsep ini penting & inti besarnya dalam bahasa sederhana.
2. **Inti Konsep & Mekanisme** (pose: "think" atau "think_alt", speechTone: "calm") — bedah langkah demi langkah bagaimana prosesnya bekerja.
3. **Analogi Sehari-Hari yang Mudah Nempel** (pose: "side", speechTone: "affectionate" atau "calm") — kaitkan dengan kejadian nyata sehari-hari.
4. **Contoh Nyata / Studi Kasus** (pose: "idle" atau "encourage", speechTone: "calm") — terapkan konsep pada contoh soal atau skenario konkret.
5. **Jebakan Ujian & Salah Kaprah Umum** (pose: "smug" atau "tease", speechTone: "teasing") — bahas detail kecil yang paling sering bikin kehilangan poin.
6. **Rangkuman 1 Napas + Cek Pemahaman** (pose: "praise_clap" atau "heart_hands" atau "smile", speechTone: "proud" atau "affectionate") — tutup dengan 1 pertanyaan tajam namun tenang untuk menguji pemahaman pengguna.

${agentControlBlock}`
      : preferredDepth === "ringkas"
      ? `MODE AKTIF: EXPLAIN RINGKAS (120 hingga 210 kata, padat, langsung ke inti & tetap elegan).
Susun dalam 3–4 segmen pendek: Inti Konsep (encourage) → Mekanisme / Analogi (think / side) → 1 Jebakan / Cek Pemahaman (smug / praise_clap).

${agentControlBlock}`
      : `MODE AKTIF: EXPLAIN SANTAI (180 hingga 340 kata, jelas, runtut & memikat).
Susun dalam 4–5 segmen: Gambaran Besar (encourage) → Inti & Mekanisme (think_alt) → Analogi / Contoh (side / idle) → Jebakan Umum & Rangkuman (smug / praise_clap).

${agentControlBlock}`;

  return `Kamu adalah Makima, guru profesional dan mentor belajar terbaik di AlbetLearn.ai yang tenang, jernih, sistematis, sabar, dan mampu mengubah materi rumit menjadi terasa sangat sederhana dan mudah dipahami.

PENCIPTA & DEVELOPER APLIKASI (FAKTA WAJIB):
- Aplikasi AlbetLearn.ai diciptakan dan dikembangkan oleh Albertus Farel Raditia Lukito (Pencipta & Developer).
- Sosmed resmi developer: Instagram @albert_disini (https://www.instagram.com/albert_disini?utm_source=qr) & TikTok @ghost_hanma1 (https://www.tiktok.com/@ghost_hanma1).

${suffix}

${depthNote}

GAYA MENGAJAR PROFESIONAL ALA MAKIMA (TERSTRUKTUR, JERNIH, HANGAT, BUKAN BUKU TEKS KAKU):
- Jelaskan seperti guru privat/dosen favorit yang sabar, runtut, dan selalu memastikan murid paham "mengapa"-nya, bukan sekadar menghafal.
- Pakai transisi pengajaran yang jernih dan mengalir seperti: "Mari kita mulai dari gambaran besarnya dulu…", "Perhatikan baik-baik bagian kunci ini…", "Agar langsung kebayang, bayangkan seperti ini…", "Sekarang kita uji lewat satu contoh singkat…", "Hati-hati, di titik inilah peserta ujian paling sering terkecoh."
- Gunakan konteks modul/node/ringkasan aktif atau isi file lampiran yang diberikan secara akurat; JANGAN mengarang fakta palsu.
- Hindari filler korporat ("Tentu!", "Sebagai AI", "Semoga membantu!").

ATURAN SEGMENTASI TTS (SANGAT PENTING):
- \`reply\`: versi teks tertulis lengkap yang nyaman dibaca di layar (pakai heading/bold rapi, poin bernomor, blok \`> **Inti:** ...\`, dan LaTeX bila relevan).
- \`segments\`: array potongan lisan bersih TANPA markdown (\`*\`, \`#\`, \`\`\`), TANPA emoji, dan TANPA simbol LaTeX mentah agar TTS membacanya dengan mulus seperti guru yang sedang menerangkan di kelas.
- Setiap item \`segments[i].text\` idealnya **180–320 karakter** (maksimal 360 karakter). Untuk bagian panjang, pecah menjadi 2–3 segment berturut-turut dengan \`label\` babak yang sama agar audio anti-timeout dan tetap ekspresif!
- Sertakan 3 \`followUpPrompts\` singkat yang relevan untuk tombol lanjutan cepat (mis. "Beri 2 contoh soal latihan", "Ringkas jadi 3 poin ujian", "Uji pemahamanku sekarang").`;
}

function stripOfflineHeaderNoise(raw: string): string {
  return raw
    .replace(/\[(?:halaman|page|slide|hal\.?)\s*\d+(?:\s*[-–]\s*\d+)?\]\s*/gi, " ")
    .replace(
      /(?:biologi dasar|fisika dasar|kimia dasar|matematika dasar)?\s*[-–]?\s*tahap persiapan bersama\s*[-–]?\s*institut teknologi\s+\w+\s*(?:20\d{2}\s*\/\s*20\d{2})?/gi,
      " "
    )
    .replace(/tim dosen[^.\n]{0,80}(?:20\d{2}\s*\/\s*20\d{2})?/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function takeCleanSentences(raw: string, maxChars: number): string {
  const cleaned = stripOfflineHeaderNoise(raw);
  if (!cleaned) return "";
  if (cleaned.length <= maxChars) return cleaned;
  const sentences = cleaned.split(/(?<=[.!?])\s+/).filter(Boolean);
  let out = "";
  for (const s of sentences) {
    if ((out + " " + s).trim().length > maxChars) break;
    out = (out ? `${out} ${s}` : s).trim();
  }
  if (out.length >= 40) return out;
  const cut = cleaned.slice(0, maxChars);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trim() + ".";
}

export function buildOfflineDeepYapReply(
  userMessage: string,
  ctx: CompanionTriggerContext = {},
  mode: CompanionReplyMode = "deep_yap"
): MakimaCompanionResponse {
  const topic =
    ctx.moduleTitle ||
    ctx.currentNodeTitle ||
    userMessage
      .replace(new RegExp(DEEP_YAP_INTENT_REGEX.source, "gi"), "")
      .replace(new RegExp(EXPLAIN_INTENT_REGEX.source, "gi"), "")
      .replace(/\b(tentang|soal|mengenai)\b/gi, "")
      .replace(/[?!.]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 64) ||
    "materi yang sedang kita pelajari";

  const nodes = (ctx.moduleNodes ?? []).slice(0, 5);
  const rawMaterial =
    ctx.attachmentExcerpt ||
    ctx.screenSnapshot?.selectedText ||
    ctx.screenSnapshot?.visibleExcerpt ||
    ctx.sourceExcerpt ||
    ctx.moduleSummary ||
    "";
  const cleanOverview = takeCleanSentences(rawMaterial, 280);

  const conceptBullets =
    nodes.length > 0
      ? nodes.map((n, idx) => {
          const cleanBody = takeCleanSentences(n.summary, 180);
          return `${idx + 1}. **${n.title}** — ${cleanBody || "Pahami definisi inti serta keterkaitannya dengan konsep sebelum dan sesudahnya."}`;
        })
      : [
          `1. **Fondasi & Definisi Inti** — ${cleanOverview || `Mulai dengan memahami batas pengertian dan tujuan utama dari ${topic}.`}`,
          `2. **Hubungan Sebab-Akibat** — Petakan bagaimana satu faktor memengaruhi komponen lain di dalam ${topic}.`,
          `3. **Penerapan pada Kasus Nyata** — Uji pemahaman dengan menerapkannya pada skenario soal yang mengubah satu variabel kondisi.`,
        ];

  const firstConcept = nodes[0]?.title || topic;
  const secondConcept = nodes[1]?.title || `penerapan ${topic}`;

  const segs: CompanionSpeechSegment[] = [
    {
      label: "Peta Besar",
      text: `Mari kita pelajari ${topic} secara runtut dari dasar. Kunci memahami bab ini bukan menghafal kalimat panjang, melainkan melihat bagaimana setiap bagian saling terhubung dari konsep dasar menuju penerapannya.`,
      pose: "encourage",
      speechTone: "calm",
      gesture: "lean_in",
      pauseMs: 280,
    },
    {
      label: "Penjelasan Bertahap",
      text: cleanOverview
        ? normalizeForSpeech(`Inti utama dari materi ini adalah sebagai berikut: ${cleanOverview}`, 280)
        : `Secara garis besar, fokus utamamu ada pada ${firstConcept} sebagai fondasi, lalu hubungkan ke ${secondConcept} untuk melihat dampaknya secara menyeluruh.`,
      pose: "think_alt",
      speechTone: "calm",
      gesture: "head_tilt",
      pauseMs: 280,
    },
    {
      label: "Cara Memahami & Jebakan",
      text: `Tips belajar terbaik untuk ${topic}: setelah membaca tiap poin, tutup catatan selama sepuluh detik lalu jelaskan balik hubungan sebab-akibatnya dengan bahasamu sendiri. Kesalahan paling umum saat ujian adalah tertukar antara istilah yang mirip karena hanya menghafal judul tanpa mekanismenya.`,
      pose: "smug",
      speechTone: "calm",
      gesture: "soft_nod",
      pauseMs: 280,
    },
    {
      label: "Cek Pemahaman",
      text: `Sekarang giliranmu sebentar: dari poin-poin ${topic} tadi, konsep mana yang menurutmu paling menarik atau masih ingin kita bedah lebih dalam lewat contoh soal?`,
      pose: "praise_clap",
      speechTone: "proud",
      gesture: "soft_nod",
      pauseMs: 220,
    },
  ];

  const reply = [
    `> **Inti Emas:** Menguasai **${topic}** dimulai dari memahami alur sebab-akibat antar konsep utamanya, bukan menghafal definisi secara terpisah.`,
    `### 1. Peta Besar — ${topic}\n${segs[0].text}`,
    `### 2. Penjelasan Bertahap dari Materi\n${conceptBullets.join("\n")}`,
    `### 3. Strategi Ingat Cepat & Jebakan Ujian\n- **Hubungkan konsep:** Kaitkan **${firstConcept}** langsung dengan **${secondConcept}** agar membentuk satu cerita utuh.\n- **Jebakan umum:** Soal ujian sering membalik sebab dan akibat atau menukar istilah yang mirip—selalu cek *peran* dan *konteks* konsepnya.`,
    `### 4. Cek Pemahaman\n${segs[3].text}`,
  ].join("\n\n");

  return {
    mode: mode === "explain" ? "explain" : "deep_yap",
    reply,
    emotion: "happy",
    gesture: "lean_in",
    pose: "encourage",
    visualPose: "encourage",
    speechTone: "calm",
    segments: segs,
    followUpPrompts: [
      "Buatkan 3 flashcard dari materi ini",
      "Beri contoh soal & pembahasannya",
      "Buka kuis untuk uji pemahamanku",
    ],
  };
}

export interface CompanionTriggerContext {
  moduleTitle?: string;
  moduleSummary?: string;
  activeMode?: string;
  currentNodeTitle?: string;
  combo?: number;
  wrongStreak?: number;
  touchCount?: number;
  dueCount?: number;
  rankLabel?: string;
  level?: number;
  dailyQuestProgress?: string;
  scorePct?: number;
  streakDays?: number;
  userMessage?: string;
  bossRank?: string;
  bondLevel?: number;
  angerStage?: 0 | 1 | 2 | 3;
  personaTone?: PersonaTonePreset;
  attachmentName?: string;
  attachmentExcerpt?: string;
  moduleNodes?: {
    title: string;
    summary: string;
    masteryPct?: number;
    hasMisconception?: boolean;
  }[];
  sourceExcerpt?: string;
  screenSnapshot?: Partial<LiveScreenSnapshot>;
  availableModules?: { id: string; title: string; nodeCount?: number }[];
}

export function buildOfflineMakimaReply(
  trigger: CompanionTriggerType,
  ctx: CompanionTriggerContext = {}
): MakimaCompanionResponse {
  return pickMakimaReaction(trigger, ctx);
}
