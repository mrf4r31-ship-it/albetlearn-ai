"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeBrowserStorage } from "@/lib/storage/safeStorage";
import { db } from "@/lib/db/dexie";
import { type BodyZoneHitResult } from "@/lib/companion/bodyZones";
import {
  computeAngerStageForPatience,
  computeTouchAnnoyanceDelta,
  RAPID_SPAM_THRESHOLD_MS,
  type CalibratedTouchHit,
  type TouchZoneId,
} from "@/lib/companion/touchZones";
import {
  KINETIC_GESTURES,
  resolveGestureForEvent,
  type KineticGestureId,
} from "@/lib/companion/gestureLibrary";
import {
  adaptLineForPersonaTone,
  pickColdShoulderReaction,
  pickForgiveReaction,
  pickMarahYapScript,
  pickTouchMoodReaction,
  pickZoneTouchReaction,
} from "@/lib/companion/makimaReactions";
import {
  agentActionSignature,
  detectDirectUserAgentAction,
  detectDirectUserAgentActions,
  executeAgentActionSequence,
  hasAppAgentIntent,
  needsHeavyStructuredAgent,
  sanitizeSingleAgentAction,
  type AgentAction,
  type AgentActionReceipt,
  type AgentNavigationTarget,
} from "@/lib/companion/agentActions";
import {
  detectBadBehaviorTease,
  detectCheatAttempt,
  inferHumanEmotionCue,
  stripControlDirectivesFromReply,
  type CheatDetectionResult,
} from "@/lib/companion/integrityGuard";
import { markAiAssistanceUsed } from "@/lib/gamification/xpIntegrity";
import { captureLiveScreenContext } from "@/lib/companion/screenContext";
import {
  ANIME_CUTE_PROSODY,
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
  POSE_ORDER,
  SPEECH_TONE_TUNING,
  VOICE_PRESET_OFFSETS,
  type CompanionAttachmentPayload,
  type CompanionDepthPreference,
  type CompanionReplyMode,
  type CompanionSpeechSegment,
  type CompanionTriggerContext,
  type CompanionTriggerType,
  type EmotionType,
  type GazeHint,
  type GestureType,
  type MakimaCompanionResponse,
  type PersonaTonePreset,
  type PoseKey,
  type SpeechTone,
  type TouchPatiencePreset,
  type VoiceStyleMode,
  type VoiceStylePreset,
} from "@/lib/companion/makimaPersona";
import {
  clearClientGeminiCooldown,
  prewarmDecodedAudioBuffer,
  resetServerGeminiTtsCooldown,
  resolveServerTtsAudio,
  startAudioBlobWithAnimeEq,
  stopAllGlobalTtsAudio,
  type AnimeEqPlaybackHandle,
  type TtsFallbackReason,
} from "@/lib/companion/ttsClient";
import type { EdgeVoiceChoice } from "@/lib/companion/ttsProsody";
import {
  computeVoiceBandsFromFft,
  type LipSyncVoiceBands,
} from "@/lib/companion/lipSyncEngine";
import type { VisualPoseId } from "@/lib/companion/manifest";
import {
  buildIndonesianVisemeTimeline,
  sampleDeterministicSyllableLipSync,
  type SpeechVisemeTimeline,
} from "@/lib/companion/speechViseme";
import {
  buildSpeechChoreography,
  type SpeechChoreographyPlan,
} from "@/lib/companion/speechChoreography";

export type RenderQualityMode = "webgl" | "css";

export type MakimaVisualPreset = "light" | "balanced" | "battery";

export type VoiceSourceMode =
  | "gemini"
  | "neural"
  | "elevenlabs"
  | "browser"
  | "mute"
  // Legacy value normalized safely to "gemini"
  | "custom";

export type VoiceProfileId =
  | "edge_gadis"
  | "edge_yasmin"
  | "gemini_leda"
  | "browser"
  | "mute";

export const VOICE_PROFILE_OPTIONS: {
  id: Exclude<VoiceProfileId, "mute">;
  label: string;
  desc: string;
  badge: string;
  engineSource: string;
  modelCode: string;
}[] = [
  {
    id: "edge_gadis",
    label: "Gadis · Indonesia",
    desc: "Suara cewek Indonesia natural & halus",
    badge: "Edge · Rp0",
    engineSource: "Microsoft Edge Neural",
    modelCode: "id-ID-GadisNeural",
  },
  {
    id: "edge_yasmin",
    label: "Yasmin · Lembut",
    desc: "Suara wanita paling lembut & tenang",
    badge: "Edge · Rp0",
    engineSource: "Microsoft Edge Neural",
    modelCode: "ms-MY-YasminNeural",
  },
  {
    id: "gemini_leda",
    label: "Gemini TTS · Leda",
    desc: "Suara studio AI wanita ekspresif (API Gemini)",
    badge: "Gemini AI",
    engineSource: "Google Gemini AI TTS",
    modelCode: "gemini-3.8-flash-tts · Leda",
  },
  {
    id: "browser",
    label: "Browser · Offline",
    desc: "Suara wanita bawaan perangkat",
    badge: "Offline",
    engineSource: "Browser Web Speech",
    modelCode: "Suara Lokal Perangkat",
  },
];

export function resolveActiveVoiceProfile(state: {
  voiceSource: VoiceSourceMode;
  geminiVoice: GeminiVoiceChoice;
  edgeVoice: EdgeVoiceChoice;
}): VoiceProfileId {
  const src = normalizeVoiceSource(state.voiceSource);
  if (src === "mute") return "mute";
  if (src === "browser") return "browser";
  if (src === "gemini") return "gemini_leda";
  if (state.edgeVoice === "ms-MY-YasminNeural") return "edge_yasmin";
  return "edge_gadis";
}

export type GeminiVoiceChoice =
  | "auto"
  | "Leda"
  | "Achernar"
  | "Despina"
  | "Aoede"
  | "Kore";

export interface CompanionChatTab {
  id: string;
  title: string;
  messages: CompanionChatMessage[];
  createdAt: number;
  updatedAt: number;
}

const DEFAULT_CHAT_TAB_ID = "tab_utama";

function createEmptyChatTab(index = 1, id?: string): CompanionChatTab {
  const now = Date.now();
  return {
    id: id ?? `tab_${now}_${Math.random().toString(36).slice(2, 6)}`,
    title: index <= 1 ? "Obrolan Utama" : `Obrolan ${index}`,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}

function deriveChatTabTitle(
  currentTitle: string,
  msgs: CompanionChatMessage[]
): string {
  const isDefaultTitle =
    /^Obrolan(\s+(Utama|Baru|\d+))?$/i.test(currentTitle.trim());
  if (!isDefaultTitle) return currentTitle;
  const firstUser = msgs.find((m) => m.role === "user" && m.content.trim());
  if (!firstUser) return currentTitle;
  const clean = firstUser.content.replace(/\s+/g, " ").trim();
  return clean.length > 26 ? `${clean.slice(0, 26)}…` : clean;
}

function syncActiveChatTabMessages(
  tabs: CompanionChatTab[],
  activeTabId: string,
  nextMessages: CompanionChatMessage[]
): { chatTabs: CompanionChatTab[]; activeChatTabId: string } {
  const now = Date.now();
  const safeTabs =
    tabs.length > 0 ? tabs : [createEmptyChatTab(1, DEFAULT_CHAT_TAB_ID)];
  const exists = safeTabs.some((t) => t.id === activeTabId);
  const targetId = exists ? activeTabId : safeTabs[0].id;
  const nextTabs = safeTabs.map((t) =>
    t.id === targetId
      ? {
          ...t,
          title:
            nextMessages.length === 0
              ? t.id === DEFAULT_CHAT_TAB_ID
                ? "Obrolan Utama"
                : t.title
              : deriveChatTabTitle(t.title, nextMessages),
          messages: nextMessages.slice(-30),
          updatedAt: now,
        }
      : t
  );
  return { chatTabs: nextTabs.slice(-8), activeChatTabId: targetId };
}

export interface LiveAgentActivityItem {
  id: string;
  label: string;
  detail?: string;
  status: "running" | "done" | "error";
  followUpTarget?: AgentNavigationTarget;
  updatedAt: number;
}

export interface VoiceFallbackNotice {
  id: number;
  reason: TtsFallbackReason | "recovered";
  title: string;
  message: string;
  activeFallback: "gemini" | "neural" | "browser";
  cooldownUntil: number | null;
}

/**
 * Numeric Priority Levels (Anti-Cut-Off Queue):
 * 6: Direct interactive user chat / Test Voice
 * 5: rank_up / level_up
 * 4: boss_win / quest_all (quest_complete)
 * 3: boss_event (boss_start, boss_critical) / revenge_done (revenge_clear) / cbt_done
 * 2: quiz_feedback (quiz_correct, quiz_combo, quiz_wrong) / ingest (upload_done) / blurting / note / streak / backlog
 * 1: touch / startle
 * 0: idle_nudge / mode_observe
 */
export type SpeechPriority = "critical" | "queued" | "ambient" | number;

export type QuickEmotionPresetId =
  | "happy"
  | "affectionate"
  | "smug"
  | "tease"
  | "flustered"
  | "cute_cheek"
  | "proud"
  | "think"
  | "annoyed"
  | "angry"
  | "shocked"
  | "sleepy";

export interface QuickEmotionPreset {
  id: QuickEmotionPresetId;
  label: string;
  emotion: EmotionType;
  visualPose: VisualPoseId;
  pose: PoseKey;
  gesture: GestureType;
  speechTone: SpeechTone;
  lines: string[];
}

export const QUICK_EMOTION_PRESETS: readonly QuickEmotionPreset[] = [
  {
    id: "happy",
    label: "Hangat",
    emotion: "happy",
    visualPose: "smile",
    pose: "idle",
    gesture: "greet",
    speechTone: "calm",
    lines: [
      "Senang melihatmu tetap menjaga ritme hari ini. Pelan saja… aku di sini mengawasi sampai semua tuntas.",
      "Kalau kamu duduk tenang dan fokus begini, suasananya terasa jauh lebih rapi. Mari kita lanjutkan satu bagian lagi.",
      "Senyuman tenangmu hari ini meyakinkan. Tunjukkan padaku seberapa jauh kamu bisa melangkah hari ini.",
    ],
  },
  {
    id: "affectionate",
    label: "Apresiasi",
    emotion: "joy",
    visualPose: "heart_hands",
    pose: "close",
    gesture: "celebrate",
    speechTone: "affectionate",
    lines: [
      "Kamu menuruti seluruh rencananya dengan sangat baik hari ini… sebagai hadiahnya, terimalah apresiasi paling tulus dariku.",
      "Jarang sekali aku menunjukkan sisi sehangat ini, sayang. Kamu benar-benar pantas menerimanya.",
      "Usahamu hari ini tidak luput dari pengamatanku. Tetaplah di sisiku seperti ini, ya.",
    ],
  },
  {
    id: "smug",
    label: "Percaya Diri",
    emotion: "proud",
    visualPose: "smug",
    pose: "idle",
    gesture: "lean_in",
    speechTone: "teasing",
    lines: [
      "Seperti dugaanku… begitu kamu mau mengikuti arahanku, hasilnya langsung terlihat rapi.",
      "Menarik sekali. Coba buktikan padaku bahwa bab berikutnya juga bisa kamu taklukkan semudah ini.",
      "Tenang saja, selama kamu tetap di jalur ini, tidak ada soal yang terlalu sulit untuk kita kendalikan.",
    ],
  },
  {
    id: "tease",
    label: "Menggoda",
    emotion: "tease",
    visualPose: "tease",
    pose: "idle",
    gesture: "tease",
    speechTone: "teasing",
    lines: [
      "Hehe… ketahuan ya, dari tadi perhatianmu lebih banyak ke arahku daripada ke materinya? Boleh saja, asal satu soal lagi selesai.",
      "Sedang mencari perhatianku? Manis sekali… tapi tunjukkan dulu seberapa tajam fokusmu hari ini.",
      "Jangan menatapku sambil tersenyum begitu… nanti aku curiga kamu lupa apa yang barusan kamu baca.",
    ],
  },
  {
    id: "flustered",
    label: "Salah Tingkah",
    emotion: "shy",
    visualPose: "flustered",
    pose: "shy",
    gesture: "shy",
    speechTone: "affectionate",
    lines: [
      "Eh… tunggu sebentar. Kamu tidak perlu mengatakannya sedekat itu… baiklah, terima kasih sudah perhatian.",
      "Hmm… aku jarang sekali kehilangan ketenangan, tapi kamu rupanya cukup pandai membuatku lengah.",
      "Jangan memandangiku terus saat aku sedang seperti ini… kembalikan perhatianmu ke materi dulu, ya.",
    ],
  },
  {
    id: "cute_cheek",
    label: "Lembut",
    emotion: "shy",
    visualPose: "cute_cheek",
    pose: "shy",
    gesture: "comfort",
    speechTone: "affectionate",
    lines: [
      "Melihatmu berusaha dengan sungguh-sungguh seperti ini… jujur saja, terasa sangat menyenangkan.",
      "Kalau kamu butuh jeda sebentar untuk menenangkan pikiran, duduk saja di sini. Aku tidak akan ke mana-mana.",
      "Kamu tahu, kan? Aku paling menghargai ketekunan yang tenang dan konsisten seperti milikmu.",
    ],
  },
  {
    id: "proud",
    label: "Bangga",
    emotion: "proud",
    visualPose: "praise_clap",
    pose: "encourage",
    gesture: "praise",
    speechTone: "proud",
    lines: [
      "Rapi dan terukur… caramu membedah konsep barusan sangat mengesankan. Aku benar-benar bangga padamu.",
      "Tepuk tangan khusus dariku. Disiplin sekonsisten ini tidak mudah dijaga, tetapi kamu melakukannya dengan elegan.",
      "Lihat sendiri progresmu—pelan, pasti, dan semakin tajam. Pertahankan standar tinggi ini, sayang.",
    ],
  },
  {
    id: "think",
    label: "Analisis",
    emotion: "relaxed",
    visualPose: "think",
    pose: "idle",
    gesture: "think",
    speechTone: "calm",
    lines: [
      "Sebentar… mari kita amati polanya dari sudut yang lebih tenang. Kuncinya hampir selalu bersembunyi di detail kecil.",
      "Menarik. Jika kita pecah menjadi dua sebab-akibat yang sederhana, strukturnya langsung terlihat jernih.",
      "Tarik napas dulu dan hubungkan dengan konsep sebelumnya… kamu pasti langsung melihat benang merahnya.",
    ],
  },
  {
    id: "annoyed",
    label: "Peringatan",
    emotion: "pout",
    visualPose: "annoyed",
    pose: "pout",
    gesture: "warn",
    speechTone: "stern",
    lines: [
      "Cukup dulu bercandanya. Kamu tahu sendiri ada target yang masih menunggu untuk kamu selesaikan.",
      "Aku sudah memberi ruang untuk santai sebentar, tetapi jangan sampai kendali fokusmu lepas begitu saja.",
      "Hentikan gangguan kecil itu dan kembali ke layar materimu. Aku masih mengawasimu dari sini.",
    ],
  },
  {
    id: "angry",
    label: "Marah Dingin",
    emotion: "angry",
    visualPose: "angry",
    pose: "pout",
    gesture: "warn",
    speechTone: "stern",
    lines: [
      "Cukup. Aku tidak suka mengulang peringatan dua kali. Duduk tenang, tatap materimu, dan selesaikan sekarang.",
      "Jangan menguji batas kesabaranku. Potensimu terlalu besar untuk disia-siakan dengan sikap main-main seperti ini.",
      "Alihkan perhatianmu kembali ke modul detik ini juga. Lima menit fokus penuh, tanpa alasan.",
    ],
  },
  {
    id: "shocked",
    label: "Terkejut",
    emotion: "shy",
    visualPose: "shocked",
    pose: "shy",
    gesture: "startle",
    speechTone: "surprised",
    lines: [
      "Eh—! Jangan muncul mendadak seperti itu… bahkan aku pun bisa lengah kalau tanpa aba-aba.",
      "Tunggu… kamu benar-benar baru saja mengejutkanku. Baiklah, kuakui reaksimu cukup cepat.",
      "Pelan sedikit… beri aku satu detik untuk merapikan kembali ketenanganku dulu.",
    ],
  },
  {
    id: "sleepy",
    label: "Larut Malam",
    emotion: "relaxed",
    visualPose: "sleepy",
    pose: "side",
    gesture: "comfort",
    speechTone: "comforting",
    lines: [
      "Sudah selarut ini… matamu juga pasti mulai berat, kan? Minum air hangat dulu, istirahat itu bagian dari strategi.",
      "Pelan saja… saat kepala sudah penuh, tidur yang cukup jauh lebih efektif untuk mengunci ingatanmu.",
      "Tutup satu poin ringan ini saja, setelah itu kamu istirahat. Aku tidak menerima alasan begadang lagi.",
    ],
  },
] as const;

export interface CompanionChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  mode?: CompanionReplyMode;
  teacherMode?: boolean;
  attachmentName?: string;
  attachmentKind?: string;
  attachmentPageInfo?: string;
  agentReceipts?: AgentActionReceipt[];
  segments?: CompanionSpeechSegment[];
  followUpPrompts?: string[];
  emotion?: EmotionType;
  gesture?: GestureType;
  pose?: PoseKey;
  speechTone?: SpeechTone;
  createdAt: number;
}

export interface YapPlaybackState {
  active: boolean;
  paused: boolean;
  mode: CompanionReplyMode;
  currentIndex: number;
  total: number;
  currentLabel: string;
  currentText: string;
  segments: CompanionSpeechSegment[];
}

export interface CompanionViewportPosition {
  xRatio: number;
  yRatio: number;
}

export const DEFAULT_COMPANION_POSITION: CompanionViewportPosition = {
  xRatio: 0.988,
  yRatio: 0.982,
};

/** Schema version for companion anchor position (v2 resets legacy top-left anchors to bottom-right) */
export const COMPANION_POSITION_SCHEMA_VERSION = 2;

function isInvalidOrLegacyTopLeftPosition(
  pos: CompanionViewportPosition | undefined,
  schemaVersion: number
): boolean {
  if (
    !pos ||
    typeof pos.xRatio !== "number" ||
    typeof pos.yRatio !== "number" ||
    !Number.isFinite(pos.xRatio) ||
    !Number.isFinite(pos.yRatio)
  ) {
    return true;
  }
  // Reset any saved position sitting in the top-left header/title area (x < 22% && y < 32%,
  // or legacy bottom-right-edge ratio equivalent on older schema versions).
  if (pos.xRatio < 0.22 && pos.yRatio < 0.32) {
    return true;
  }
  if (
    schemaVersion < COMPANION_POSITION_SCHEMA_VERSION &&
    pos.xRatio < 0.36 &&
    pos.yRatio < 0.54
  ) {
    return true;
  }
  return false;
}

export type BondStudySource =
  | "flashcard"
  | "quiz"
  | "boss"
  | "blurting"
  | "feynman"
  | "quest"
  | "podcast";

export interface BondProgressInfo {
  level: number;
  title: string;
  bondXp: number;
  currentInLevel: number;
  neededForNext: number;
  progressPct: number;
}

const BOND_THRESHOLDS = [0, 50, 120, 220, 350] as const;
const BOND_TITLES = [
  "Rekan Baru",
  "Partner Fokus",
  "Penjaga Ritme",
  "Sahabat Belajar",
  "Jiwa Seirama",
] as const;

export function getBondProgress(rawXp: number): BondProgressInfo {
  const bondXp = Math.max(0, Math.floor(Number.isFinite(rawXp) ? rawXp : 0));
  if (bondXp < BOND_THRESHOLDS[BOND_THRESHOLDS.length - 1]) {
    let lvl = 1;
    for (let i = 1; i < BOND_THRESHOLDS.length; i++) {
      if (bondXp >= BOND_THRESHOLDS[i]) lvl = i + 1;
    }
    const floor = BOND_THRESHOLDS[lvl - 1];
    const ceil = BOND_THRESHOLDS[lvl];
    const span = Math.max(1, ceil - floor);
    const current = bondXp - floor;
    return {
      level: lvl,
      title: BOND_TITLES[lvl - 1] ?? "Sahabat Belajar",
      bondXp,
      currentInLevel: current,
      neededForNext: span,
      progressPct: Math.min(100, Math.round((current / span) * 100)),
    };
  }
  const extraXp = bondXp - BOND_THRESHOLDS[BOND_THRESHOLDS.length - 1];
  const extraLevels = Math.floor(extraXp / 150);
  const current = extraXp % 150;
  return {
    level: 5 + extraLevels,
    title: "Jiwa Seirama",
    bondXp,
    currentInLevel: current,
    neededForNext: 150,
    progressPct: Math.min(100, Math.round((current / 150) * 100)),
  };
}

export type AngerStage = 0 | 1 | 2 | 3;

export function computeAngerStage(
  annoyance: number,
  patience: TouchPatiencePreset = "relaxed"
): AngerStage {
  return computeAngerStageForPatience(annoyance, patience);
}

const APOLOGY_REGEX =
  /\b(maaf|maafin|maafkan|sorry|sory|ampun|salahku|nggak lagi|gak lagi|tidak lagi|janji fokus|janji belajar|jangan marah)\b/i;

const ANNOYANCE_DECAY_DELAY_MS = 4_000;
const ANNOYANCE_DECAY_PER_SEC = 5.5;
const COLD_SHOULDER_DURATION_MS = 10_000;
const COLD_SHOULDER_BUBBLE_INTERVAL_MS = 4_000;

export type VrmLoadStatus = "idle" | "loading" | "vrm" | "error";

interface CompanionStoreState {
  enabled: boolean;
  bondXp: number;
  bondLevel: number;
  lastBondSource: BondStudySource | null;
  annoyance: number; // 0..100
  angerStage: AngerStage; // 0=calm, 1=startled/mild, 2=pout/annoyed, 3=cold angry
  lastDisturbAt: number;
  silentCooldownUntil: number;
  lastColdShoulderReplyAt: number;
  floatingEnabled: boolean;
  scalePercent: number;
  position: CompanionViewportPosition;
  positionSchemaVersion: number;
  renderQuality: RenderQualityMode;
  motionIntensity: number;
  naturalness: number;
  hairSpringStrength: number;
  depthStrength: number;
  eyeRimIntensity: number;
  debugTelemetryEnabled: boolean;
  debugWireframeEnabled: boolean;
  activeKineticGesture: {
    seq: number;
    id: KineticGestureId;
    directionSign?: number;
  } | null;
  motionMaskEnabled: boolean;
  defringeRimEnabled: boolean;
  softBottomFadeEnabled: boolean;
  autoBlinkLipSyncEnabled: boolean;
  emotionParticlesEnabled: boolean;
  voiceSource: VoiceSourceMode;
  lastUnmutedVoiceSource: "gemini" | "neural" | "elevenlabs" | "browser";
  geminiVoice: GeminiVoiceChoice;
  edgeVoice: EdgeVoiceChoice;
  voiceStyle: VoiceStyleMode;
  voicePreset: VoiceStylePreset;
  personaTone: PersonaTonePreset;
  touchPatience: TouchPatiencePreset;
  lipMorphMs: number;
  speechAuraEnabled: boolean;
  extraCutePitchSt: number;
  seriousColdAngerVoice: boolean;
  yapSpeed: number;
  lastTouchedZone: string;
  lastZoneTouchCount: number;
  zoneTouchCounts: Record<string, number>;
  autoSpeakExplanations: boolean;
  studioEqEnabled: boolean;
  useGeminiForLongExplain: boolean;
  localTtsUrl: string;
  visualPreset: MakimaVisualPreset;
  replyDepthPreference: CompanionDepthPreference;
  browserVoiceUri: string;
  voiceRate: number;
  voicePitch: number;
  voiceVolume: number;
  voiceTuningVersion: number;
  voiceNotice: VoiceFallbackNotice | null;
  liveAgentActivity: LiveAgentActivityItem[];
  lastActiveTtsProvider: string | null;
  yapPlayback: YapPlaybackState | null;

  chatOpen: boolean;
  minimized: boolean;
  isSpeaking: boolean;
  isAudioPlaying: boolean;
  isThinking: boolean;
  isTurnActive: boolean;
  isPodcastPlaying: boolean;
  voiceCallActive: boolean;
  cheatAlertCount: number;
  lastCheatAlert: (CheatDetectionResult & { detectedAt: number }) | null;

  emotion: EmotionType;
  gesture: GestureType;
  pose: PoseKey;
  gazeHint: GazeHint;
  visualPoseOverride: VisualPoseId | null;
  manualPoseLocked: boolean;
  testBlinkTick: number;
  testTalkActive: boolean;
  speechTone: SpeechTone;
  gestureSeq: number;
  currentBubble: string;
  bubbleVisible: boolean;
  messages: CompanionChatMessage[];
  chatTabs: CompanionChatTab[];
  activeChatTabId: string;
  recentReplies: string[];

  useCustomVrm: boolean;
  customVrmName: string | null;
  vrmReloadTick: number;
  vrmLoadStatus: VrmLoadStatus;

  setEnabled: (enabled: boolean) => void;
  awardBondXp: (
    amount: number,
    source: BondStudySource
  ) => { leveledUp: boolean; newLevel: number };
  tickAnnoyanceDecay: (nowMs?: number) => void;
  calmDownAnnoyance: (
    amount?: number,
    options?: { reset?: boolean; speakForgive?: boolean }
  ) => void;
  setFloatingEnabled: (floatingEnabled: boolean) => void;
  setScalePercent: (scalePercent: number) => void;
  setPosition: (pos: CompanionViewportPosition) => void;
  resetPosition: () => void;
  setRenderQuality: (mode: RenderQualityMode) => void;
  setMotionIntensity: (pct: number) => void;
  setNaturalness: (pct: number) => void;
  setHairSpringStrength: (pct: number) => void;
  setDepthStrength: (pct: number) => void;
  setEyeRimIntensity: (pct: number) => void;
  setDebugTelemetryEnabled: (enabled: boolean) => void;
  setDebugWireframeEnabled: (enabled: boolean) => void;
  triggerKineticGesture: (id: KineticGestureId, directionSign?: number) => void;
  setMotionMaskEnabled: (enabled: boolean) => void;
  setDefringeRimEnabled: (enabled: boolean) => void;
  setSoftBottomFadeEnabled: (enabled: boolean) => void;
  setAutoBlinkLipSyncEnabled: (enabled: boolean) => void;
  setEmotionParticlesEnabled: (enabled: boolean) => void;
  setVisualPoseOverride: (pose: VisualPoseId | null, manual?: boolean) => void;
  triggerTestBlink: () => void;
  setTestTalkActive: (active: boolean) => void;

  setVoiceSource: (source: VoiceSourceMode) => void;
  setVoiceStyle: (style: VoiceStyleMode) => void;
  setVoicePreset: (preset: VoiceStylePreset) => void;
  setGeminiVoice: (voice: GeminiVoiceChoice) => void;
  setEdgeVoice: (voice: EdgeVoiceChoice) => void;
  selectVoiceProfile: (profileId: VoiceProfileId) => void;
  setPersonaTone: (tone: PersonaTonePreset) => void;
  setTouchPatience: (patience: TouchPatiencePreset) => void;
  setLipMorphMs: (ms: number) => void;
  setSpeechAuraEnabled: (enabled: boolean) => void;
  setExtraCutePitchSt: (st: number) => void;
  setSeriousColdAngerVoice: (enabled: boolean) => void;
  setYapSpeed: (speed: number) => void;
  setAutoSpeakExplanations: (enabled: boolean) => void;
  setStudioEqEnabled: (enabled: boolean) => void;
  setUseGeminiForLongExplain: (enabled: boolean) => void;
  setLocalTtsUrl: (url: string) => void;
  applyVisualPreset: (preset: MakimaVisualPreset) => void;
  resetMakimaVoiceDefaults: () => void;
  resetAdvancedDefaults: () => void;
  setReplyDepthPreference: (depth: CompanionDepthPreference) => void;
  toggleMute: () => void;
  setBrowserVoiceUri: (uri: string) => void;
  setVoiceRate: (rate: number) => void;
  setVoicePitch: (pitch: number) => void;
  setVoiceVolume: (volume: number) => void;
  dismissVoiceNotice: () => void;
  dismissLiveAgentActivity: () => void;
  retryGeminiTts: () => Promise<void>;
  switchVoiceFromNotice: (target: "neural" | "browser" | "elevenlabs") => void;

  setChatOpen: (open: boolean) => void;
  setMinimized: (minimized: boolean) => void;
  setPodcastPlaying: (playing: boolean) => void;
  setVoiceCallActive: (active: boolean) => void;
  setListeningCue: (listening: boolean) => void;
  clearCheatAlert: () => void;
  setPose: (pose: PoseKey) => void;
  cyclePose: () => void;

  setCustomVrm: (name: string | null, active: boolean) => void;
  setVrmLoadStatus: (status: VrmLoadStatus) => void;
  bumpVrmReload: () => void;

  hideBubble: () => void;
  clearChat: () => void;
  createChatTab: (title?: string) => void;
  switchChatTab: (tabId: string) => void;
  deleteChatTab: (tabId: string) => void;
  stopVoice: () => void;
  speakSegments: (
    segments: CompanionSpeechSegment[],
    mode?: CompanionReplyMode,
    startIndex?: number
  ) => Promise<void>;
  pauseYap: () => void;
  resumeYap: () => void;
  skipNextYapSegment: () => void;
  skipPrevYapSegment: () => void;
  stopYap: () => void;
  speakText: (
    text: string,
    tone?: SpeechTone,
    options?: {
      priority?: SpeechPriority;
      category?: string;
      providerOverride?: "gemini" | "neural" | "elevenlabs" | "browser";
      resetGeminiCooldown?: boolean;
      suppressPendingDrain?: boolean;
      disableMidSpeechChoreography?: boolean;
      isSegmentChunk?: boolean;
    }
  ) => Promise<void>;
  testVoice: () => Promise<void>;
  triggerReaction: (
    trigger: CompanionTriggerType,
    context?: CompanionTriggerContext,
    options?: { useAi?: boolean; force?: boolean; speak?: boolean }
  ) => Promise<void>;
  triggerBodyZoneReaction: (
    hit: CalibratedTouchHit | BodyZoneHitResult,
    options?: { speak?: boolean; context?: CompanionTriggerContext }
  ) => Promise<{
    angerStage: AngerStage;
    inColdShoulder: boolean;
    reachedPeakAnger: boolean;
  }>;
  expressEmotion: (
    presetId: QuickEmotionPresetId,
    options?: { speak?: boolean }
  ) => Promise<void>;
  sendChat: (
    userText: string,
    context?: CompanionTriggerContext,
    options?: {
      voiceCall?: boolean;
      forceMode?: CompanionReplyMode;
      teacherMode?: boolean;
      attachment?: CompanionAttachmentPayload;
      onSpeechDone?: () => void;
    }
  ) => Promise<void>;
}

/** Shared high-frequency hybrid lip-sync & audio-reactive channel read at 60/120/144fps */
export const makimaLipSyncChannel = {
  rms: 0,
  lowBand: 0,
  midBand: 0,
  highBand: 0,
  progress: 0,
  charIndex: -1,
  timeline: null as SpeechVisemeTimeline | null,
  choreography: null as SpeechChoreographyPlan | null,
  speaking: false,
  tone: "calm" as SpeechTone,
  boundaryPulse: 0,
};

/** Lightweight live telemetry channel updated at ~8Hz only when Debug Telemetry is enabled */
export const makimaTelemetryChannel = {
  pose: "idle" as VisualPoseId,
  breathPhase: 0,
  headSpringX: 0,
  headSpringY: 0,
  hairLagX: 0,
  hairLagY: 0,
  blinkState: "native:open",
  swapType: "same-silhouette" as "same-silhouette" | "different-silhouette",
  fps: 60,
  meshTier: "40x52" as "40x52" | "24x32",
  activeGesture: null as KineticGestureId | null,
  angerStage: 0 as AngerStage,
  annoyance: 0,
  viseme: "closed" as "closed" | "smile" | "mid" | "open" | "o",
  voiceBands: { low: 0, mid: 0, high: 0 },
  lastZone: "-",
  zoneCount: 0,
};

function mapSegmentGestureToKinetic(raw?: string): KineticGestureId {
  if (raw && raw in KINETIC_GESTURES) {
    return raw as KineticGestureId;
  }
  switch (raw) {
    case "lean_in":
      return "lecture_lean_in";
    case "head_tilt":
      return "curious_double_tilt";
    case "shoulder_lift":
      return "playful_sway";
    case "soft_nod":
      return "soft_nod";
    case "pout":
      return "pout_shake";
    case "warn":
      return "cold_glare_lock";
    case "tease":
      return "tease_wink_lean";
    case "celebrate":
      return "happy_hop";
    case "praise":
      return "clap_pulse";
    case "shy":
      return "shy_cover_shrink";
    default:
      return "soft_nod";
  }
}

interface QueuedSpeechItem {
  text: string;
  tone: SpeechTone;
  priority: number;
  category: string;
  createdAt: number;
  bubbleUpdate?: {
    reply: string;
    emotion: EmotionType;
    gesture: GestureType;
    pose: PoseKey;
    visualPose: VisualPoseId | null;
    speechTone: SpeechTone;
  };
}

const QUEUE_TTL_MS = 6_000;
const QUEUE_MAX_LEN = 4;
const TOUCH_ESCALATION_WINDOW_MS = 12_000;

// Strict single-channel speech coordination & priority queue
let speechGeneration = 0;
let turnSequence = 0;
let touchAiRequestSeq = 0;
let touchAiAbortController: AbortController | null = null;

interface AiTouchBrainResult {
  reply: string;
  pose: PoseKey;
  gesture: GestureType;
  emotion: EmotionType;
  speechTone: SpeechTone;
  visualPose: VisualPoseId;
  gazeHint: GazeHint;
}

async function requestAiTouchBrain(payload: {
  zoneId: TouchZoneId;
  mode: "normal" | "cold" | "peak_anger" | "forgive";
  isHeadpat?: boolean;
  isRapidSpam?: boolean;
  angerStage: AngerStage;
  zoneTouchCount: number;
  personaTone: PersonaTonePreset;
  bondLevel: number;
  moduleTitle?: string;
  activeMode?: string;
  userApologyText?: string;
  recentReplies: string[];
}): Promise<{ seq: number; data: AiTouchBrainResult | null; aborted: boolean }> {
  const mySeq = ++touchAiRequestSeq;
  if (touchAiAbortController) {
    touchAiAbortController.abort();
  }
  const controller = new AbortController();
  touchAiAbortController = controller;
  try {
    const res = await fetch("/api/ai/companion/touch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) return { seq: mySeq, data: null, aborted: false };
    const json = (await res.json()) as Partial<AiTouchBrainResult> & {
      fallback?: boolean;
    };
    if (json.fallback || !json.reply) {
      return { seq: mySeq, data: null, aborted: false };
    }
    return {
      seq: mySeq,
      data: {
        reply: json.reply,
        pose: (json.pose as PoseKey) ?? "idle",
        gesture: (json.gesture as GestureType) ?? "head_tilt",
        emotion: (json.emotion as EmotionType) ?? "happy",
        speechTone: normalizeSpeechTone(json.speechTone),
        visualPose: (json.visualPose as VisualPoseId) ?? "smile",
        gazeHint: (json.gazeHint as GazeHint) ?? "center",
      },
      aborted: false,
    };
  } catch (err) {
    const aborted =
      controller.signal.aborted ||
      (err instanceof Error && err.name === "AbortError");
    return { seq: mySeq, data: null, aborted };
  } finally {
    if (touchAiAbortController === controller) {
      touchAiAbortController = null;
    }
  }
}
let isAudioBusy = false;
let isStreamDraining = false;
let currentSpeechPriority = -1;
let lastSpeechEndedAt = 0;
let speechQueue: QueuedSpeechItem[] = [];
let pendingDrainTimer: number | null = null;
let activeFetchAbort: AbortController | null = null;
let activeChatStreamAbort: AbortController | null = null;

function abortActiveChatStreamInternal(): void {
  if (activeChatStreamAbort) {
    try {
      activeChatStreamAbort.abort();
    } catch {}
    activeChatStreamAbort = null;
  }
}

export interface SpokenEchoEntry {
  text: string;
  startedAt: number;
  endedAt: number;
}

const MAX_SPOKEN_ECHO_ENTRIES = 8;
let recentSpokenEntries: SpokenEchoEntry[] = [];

function recordSpokenStart(text: string): SpokenEchoEntry {
  const now = Date.now();
  const entry: SpokenEchoEntry = {
    text,
    startedAt: now,
    endedAt: now,
  };
  recentSpokenEntries = [
    ...recentSpokenEntries.filter((e) => now - e.endedAt < 24_000),
    entry,
  ].slice(-MAX_SPOKEN_ECHO_ENTRIES);
  return entry;
}

function markSpokenEnded(entry?: SpokenEchoEntry | null): void {
  const now = Date.now();
  lastSpeechEndedAt = now;
  if (entry) {
    entry.endedAt = now;
  } else if (recentSpokenEntries.length > 0) {
    recentSpokenEntries[recentSpokenEntries.length - 1].endedAt = now;
  }
}

let activeAudioEl: HTMLAudioElement | null = null;
let mobileUnlockedAudioEl: HTMLAudioElement | null = null;
let activeEqHandle: AnimeEqPlaybackHandle | null = null;
let activeSourceNode: MediaElementAudioSourceNode | null = null;
let activeAudioUrl: string | null = null;
let activeAudioCtx: AudioContext | null = null;

// Tiny 44-byte valid silent WAV (8kHz mono PCM) for iOS/Android autoplay unlock
const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

let companionAudioAutoUnlockAttached = false;

function createInteractiveCompanionAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtxCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtxCtor) return null;
  try {
    return new AudioCtxCtor({ latencyHint: "interactive" });
  } catch {
    try {
      return new AudioCtxCtor();
    } catch {
      return null;
    }
  }
}

/**
 * Keeps Makima's Web Audio context warm and unlocked across pointer/touch/keyboard
 * gestures and tab visibility switches so proactive reactions and first replies
 * play instantly with zero autoplay stall.
 */
export function ensureCompanionAudioAutoUnlock(): void {
  if (typeof window === "undefined" || companionAudioAutoUnlockAttached) return;
  companionAudioAutoUnlockAttached = true;

  const warmIfSuspended = () => {
    try {
      if (!activeAudioCtx || activeAudioCtx.state === "closed") {
        activeAudioCtx = createInteractiveCompanionAudioContext();
      }
      if (
        activeAudioCtx &&
        activeAudioCtx.state !== "running" &&
        activeAudioCtx.state !== "closed"
      ) {
        void activeAudioCtx.resume().catch(() => {});
      }
    } catch {
      // Non-fatal
    }
  };

  window.addEventListener("pointerdown", warmIfSuspended, {
    capture: true,
    passive: true,
  });
  window.addEventListener("touchend", warmIfSuspended, {
    capture: true,
    passive: true,
  });
  window.addEventListener("keydown", warmIfSuspended, {
    capture: true,
    passive: true,
  });
  document.addEventListener("visibilitychange", () => {
    if (
      document.visibilityState === "visible" &&
      activeAudioCtx &&
      activeAudioCtx.state !== "running" &&
      activeAudioCtx.state !== "closed"
    ) {
      void activeAudioCtx.resume().catch(() => {});
    }
  });
}

/**
 * Speculatively prefetches & pre-decodes an upcoming voice-over line into RAM
 * (`AudioBuffer`) so when the current sentence finishes, the next plays with 0ms gap!
 */
export function prefetchCompanionVoiceLine(
  rawText: string,
  rawTone: SpeechTone = "calm",
  options?: {
    priority?: number;
    category?: string;
    providerOverride?: "gemini" | "neural" | "elevenlabs" | "browser";
  }
): void {
  if (typeof window === "undefined") return;
  const st = useCompanionStore.getState();
  if (!st.enabled || st.isPodcastPlaying) return;
  const activeVoiceSource = normalizeVoiceSource(st.voiceSource);
  if (activeVoiceSource === "mute" || activeVoiceSource === "browser") return;

  const spoken = normalizeForSpeech(
    stripControlDirectivesFromReply(rawText),
    620
  );
  if (!spoken || spoken.length < 3) return;

  const tone = normalizeSpeechTone(rawTone);
  const priorityNum = options?.priority ?? 6;
  const category = options?.category ?? `p${priorityNum}`;
  const isSpecialMoment =
    priorityNum >= 4 ||
    st.geminiVoice !== "auto" ||
    category === "test_voice" ||
    category === "retry_gemini" ||
    category === "chat" ||
    category === "chat_s1" ||
    category === "chat_s2" ||
    category === "podcast_auto_host" ||
    category === "podcast_live_qa";
  const resolvedSource =
    options?.providerOverride ??
    (activeVoiceSource === "gemini" && !isSpecialMoment
      ? "neural"
      : activeVoiceSource);
  if (
    resolvedSource !== "gemini" &&
    resolvedSource !== "neural" &&
    resolvedSource !== "elevenlabs"
  ) {
    return;
  }

  const isColdAngry =
    st.angerStage === 3 && (tone === "stern" || st.seriousColdAngerVoice);
  const effectiveRate = Math.max(
    0.7,
    Math.min(1.35, st.voiceRate + (isColdAngry ? -0.04 : 0))
  );
  const effectivePitch = Math.max(
    0.75,
    Math.min(1.3, st.voicePitch + (isColdAngry ? -0.05 : 0))
  );

  void resolveServerTtsAudio({
    text: spoken,
    provider: resolvedSource,
    tone,
    voiceStyle: st.voiceStyle,
    seriousColdAnger: st.seriousColdAngerVoice && st.angerStage === 3,
    preset: st.voicePreset,
    geminiVoice: st.geminiVoice,
    edgeVoice: st.edgeVoice,
    rate: effectiveRate,
    pitch: effectivePitch,
    localTtsUrl: st.localTtsUrl,
  })
    .then((res) => {
      if (res.blob && activeAudioCtx) {
        void prewarmDecodedAudioBuffer(activeAudioCtx, res.blob);
      }
    })
    .catch(() => {});
}

/**
 * MUST be called synchronously inside a user tap/click handler (e.g. "Telepon Makima",
 * "Bicara", Mic button, or Send) so iOS Safari and Android Chrome unlock both
 * Web Audio (`AudioContext`) and `HTMLAudioElement` for the entire voice call session.
 */
export function unlockCompanionAudioForMobile(): void {
  if (typeof window === "undefined") return;

  try {
    if (!activeAudioCtx || activeAudioCtx.state === "closed") {
      activeAudioCtx = createInteractiveCompanionAudioContext();
    }
    if (activeAudioCtx) {
      if (
        activeAudioCtx.state === "suspended" ||
        (activeAudioCtx.state as string) === "interrupted"
      ) {
        void activeAudioCtx.resume().catch(() => {});
      }
      // Play a 1-sample silent buffer synchronously to permanently unlock iOS WebAudio
      const silentBuf = activeAudioCtx.createBuffer(1, 1, 22050);
      const src = activeAudioCtx.createBufferSource();
      src.buffer = silentBuf;
      src.connect(activeAudioCtx.destination);
      src.start(0);
    }
  } catch {
    // Non-fatal
  }

  try {
    if (!mobileUnlockedAudioEl) {
      const el = new Audio();
      el.preload = "auto";
      el.setAttribute("playsinline", "true");
      (el as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
      mobileUnlockedAudioEl = el;
    }
    // Only prime the shared element when it is not actively playing TTS
    if (
      activeAudioEl !== mobileUnlockedAudioEl &&
      mobileUnlockedAudioEl.paused
    ) {
      mobileUnlockedAudioEl.muted = true;
      mobileUnlockedAudioEl.src = SILENT_WAV_DATA_URI;
      const playPromise = mobileUnlockedAudioEl.play();
      if (playPromise && typeof playPromise.then === "function") {
        void playPromise
          .then(() => {
            if (
              mobileUnlockedAudioEl &&
              activeAudioEl !== mobileUnlockedAudioEl
            ) {
              mobileUnlockedAudioEl.pause();
              mobileUnlockedAudioEl.muted = false;
            }
          })
          .catch(() => {
            if (mobileUnlockedAudioEl) {
              mobileUnlockedAudioEl.muted = false;
            }
          });
      }
    }
  } catch {
    // Non-fatal
  }
}
const reusableVoiceBands: LipSyncVoiceBands = {
  low: 0,
  mid: 0,
  high: 0,
  rms: 0,
  openness: 0,
  roundness: 0,
};
let activeRafId: number | null = null;
let bubbleHideTimer: number | null = null;
let returnToIdleTimer: number | null = null;
let webSpeechPulseTimer: number | null = null;
let lastUnmutedSource: "gemini" | "neural" | "elevenlabs" | "browser" = "gemini";
let voiceNoticeAutoDismissTimer: number | null = null;
let liveAgentDismissTimer: number | null = null;

// Chunked multi-segment ("Yapping Pintar / Kuliah Mini") playback coordination
let yapSessionSeq = 0;
let yapPausedFlag = false;
let yapPauseWaitTimer: number | null = null;
let yapResumeResolver: (() => void) | null = null;

function cancelYapLoopInternal() {
  yapSessionSeq += 1;
  yapPausedFlag = false;
  if (yapPauseWaitTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(yapPauseWaitTimer);
    yapPauseWaitTimer = null;
  }
  if (yapResumeResolver) {
    const r = yapResumeResolver;
    yapResumeResolver = null;
    r();
  }
}

// Track consecutive errors & 12-second touch escalation window
let consecutiveWrongCount = 0;
let recentTouchTimestamps: number[] = [];

const cooldownMap = new Map<string, number>();

const COOLDOWN_BY_TRIGGER: Partial<Record<CompanionTriggerType, number>> = {
  home_greet: 30_000,
  backlog_high: 45_000,
  quiz_correct: 9_000,
  quiz_combo: 6_500,
  quiz_wrong: 7_500,
  flashcard_review: 12_000,
  mode_observe: 18_000,
  idle: 55_000,
  touch: 900,
  startle: 1_500,
};

function normalizeVoiceSource(
  src: VoiceSourceMode
): "gemini" | "neural" | "elevenlabs" | "browser" | "mute" {
  if (src === "mute") return "mute";
  if (src === "browser") return "browser";
  if (src === "gemini") return "gemini";
  if (src === "neural" || src === "elevenlabs") return "neural";
  return "neural";
}

function buildVoiceNoticeForReason(
  reason: TtsFallbackReason,
  fallbackTarget: "neural" | "browser",
  cooldownUntil: number | null
): VoiceFallbackNotice {
  const fallbackLabel =
    fallbackTarget === "neural"
      ? "Neural Server (id-ID-GadisNeural)"
      : "Browser Web Speech";
  const now = Date.now();
  const effectiveCooldownUntil =
    reason === "rate_limit"
      ? cooldownUntil && cooldownUntil > now
        ? cooldownUntil
        : now + 60_000
      : cooldownUntil;
  const waitSec =
    effectiveCooldownUntil && effectiveCooldownUntil > now
      ? Math.max(5, Math.ceil((effectiveCooldownUntil - now) / 1000))
      : null;

  if (reason === "rate_limit") {
    return {
      id: now,
      reason,
      title: `Suara: ${fallbackTarget === "neural" ? "Neural" : "Browser"}`,
      message: `Gemini TTS cooldown${
        waitSec ? ` ~${waitSec} dtk` : ""
      }, otomatis memakai ${fallbackLabel}.`,
      activeFallback: fallbackTarget,
      cooldownUntil: effectiveCooldownUntil,
    };
  }
  if (reason === "auth_error") {
    return {
      id: now,
      reason,
      title: "Token Gemini TTS Perlu Reset",
      message: `Sementara memakai ${fallbackLabel}.`,
      activeFallback: fallbackTarget,
      cooldownUntil: effectiveCooldownUntil,
    };
  }
  if (reason === "no_key") {
    return {
      id: now,
      reason,
      title: `Suara: ${fallbackTarget === "neural" ? "Neural" : "Browser"}`,
      message: `Memakai ${fallbackLabel}.`,
      activeFallback: fallbackTarget,
      cooldownUntil: null,
    };
  }
  return {
    id: now,
    reason: "unavailable",
    title: `Suara: ${fallbackTarget === "neural" ? "Neural" : "Browser"}`,
    message: `Gemini TTS sementara sibuk, memakai ${fallbackLabel}.`,
    activeFallback: fallbackTarget,
    cooldownUntil: effectiveCooldownUntil,
  };
}

function toNumericPriority(p?: SpeechPriority): number {
  if (typeof p === "number") return p;
  if (p === "critical") return 6;
  if (p === "queued") return 2;
  if (p === "ambient") return 0;
  return 2;
}

/**
 * Exact priority ranking:
 * rank_up / level_up (5) > boss_win / quest_all (4) > boss_event / revenge_done (3) >
 * quiz_feedback / ingest (2) > touch (1) > idle_nudge (0)
 */
function getNumericPriorityForTrigger(trigger: CompanionTriggerType): number {
  switch (trigger) {
    case "chat":
      return 6;
    case "rank_up":
      return 5;
    case "boss_win":
    case "quest_complete":
      return 4;
    case "boss_start":
    case "boss_critical":
    case "revenge_clear":
    case "cbt_done":
      return 3;
    case "quiz_combo":
    case "quiz_wrong":
    case "quiz_correct":
    case "upload_done":
    case "blurting_done":
    case "note_done":
    case "flashcard_review":
    case "streak_up":
    case "backlog_high":
    case "home_greet":
      return 2;
    case "touch":
    case "startle":
      return 1;
    case "idle":
    case "mode_observe":
    default:
      return 0;
  }
}

function pruneExpiredQueue(now = Date.now()) {
  speechQueue = speechQueue.filter((item) => now - item.createdAt <= QUEUE_TTL_MS);
}

function enqueueSpeechItem(item: QueuedSpeechItem) {
  const now = Date.now();
  pruneExpiredQueue(now);
  // Replace older item in same category so rapid events don't duplicate
  const existingIdx = speechQueue.findIndex((q) => q.category === item.category);
  if (existingIdx !== -1) {
    speechQueue[existingIdx] = item;
  } else {
    speechQueue.push(item);
  }
  speechQueue.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return b.createdAt - a.createdAt;
  });
  if (speechQueue.length > QUEUE_MAX_LEN) {
    speechQueue = speechQueue.slice(0, QUEUE_MAX_LEN);
  }
}

function registerTouchInWindow(now = Date.now()): number {
  recentTouchTimestamps = recentTouchTimestamps.filter(
    (ts) => now - ts <= TOUCH_ESCALATION_WINDOW_MS
  );
  recentTouchTimestamps.push(now);
  return recentTouchTimestamps.length;
}

function clearReturnToIdleTimer() {
  if (returnToIdleTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(returnToIdleTimer);
    returnToIdleTimer = null;
  }
}

function stopMediaOnlyInternal() {
  const hadActiveAudio = Boolean(
    activeEqHandle ||
      (activeAudioEl && !activeAudioEl.paused && !activeAudioEl.ended) ||
      makimaLipSyncChannel.speaking ||
      (typeof window !== "undefined" &&
        "speechSynthesis" in window &&
        window.speechSynthesis.speaking)
  );
  stopAllGlobalTtsAudio();
  if (hadActiveAudio) {
    markSpokenEnded();
  }
  if (activeFetchAbort) {
    try {
      activeFetchAbort.abort();
    } catch {}
    activeFetchAbort = null;
  }
  if (activeRafId !== null && typeof window !== "undefined") {
    window.cancelAnimationFrame(activeRafId);
    activeRafId = null;
  }
  if (webSpeechPulseTimer !== null && typeof window !== "undefined") {
    window.clearInterval(webSpeechPulseTimer);
    webSpeechPulseTimer = null;
  }
  if (activeEqHandle) {
    try {
      activeEqHandle.stop();
    } catch {}
    activeEqHandle = null;
  }
  if (activeSourceNode) {
    try {
      activeSourceNode.disconnect();
    } catch {}
    activeSourceNode = null;
  }
  if (activeAudioEl) {
    try {
      activeAudioEl.onplay = null;
      activeAudioEl.onended = null;
      activeAudioEl.onerror = null;
      activeAudioEl.pause();
      activeAudioEl.src = "";
    } catch {}
    activeAudioEl = null;
  }
  if (activeAudioUrl) {
    try {
      URL.revokeObjectURL(activeAudioUrl);
    } catch {}
    activeAudioUrl = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {}
  }
  makimaLipSyncChannel.rms = 0;
  makimaLipSyncChannel.lowBand = 0;
  makimaLipSyncChannel.midBand = 0;
  makimaLipSyncChannel.highBand = 0;
  makimaLipSyncChannel.progress = 0;
  makimaLipSyncChannel.charIndex = -1;
  makimaLipSyncChannel.boundaryPulse = 0;
  makimaLipSyncChannel.speaking = false;
}

function stopAllPlaybackInternal(clearQueue = true) {
  speechGeneration += 1;
  isAudioBusy = false;
  currentSpeechPriority = -1;
  clearReturnToIdleTimer();
  if (pendingDrainTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(pendingDrainTimer);
    pendingDrainTimer = null;
  }
  if (clearQueue) {
    speechQueue = [];
  }
  makimaLipSyncChannel.choreography = null;
  stopMediaOnlyInternal();
}

export function getIndonesianFemaleVoices(): SpeechSynthesisVoice[] {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return [];
  const voices = window.speechSynthesis.getVoices();
  if (voices.length === 0) return [];

  const maleRegex =
    /(ardi|andika|male|david|mark|guy|daniel|ryan|adam|george|james|richard|sean|osman|stefan|pablo)/i;
  const femaleRegex =
    /(gadis|damayanti|google bahasa indonesia|yasmin|aria|jenny|nanami|samantha|zira|hazel|susan|female|indonesian)/i;
  const neuralRegex = /(natural|online|neural|google)/i;

  // Strictly prefer non-male voices for Makima (female character)
  const nonMale = voices.filter((v) => !maleRegex.test(v.name));
  const candidatePool = nonMale.length > 0 ? nonMale : voices;

  const score = (v: SpeechSynthesisVoice) => {
    const lang = v.lang.toLowerCase();
    const isId = lang.startsWith("id");
    const isMs = lang.startsWith("ms");
    return (
      (isId ? 200 : isMs ? 120 : 0) +
      (neuralRegex.test(v.name) ? 35 : 0) +
      (femaleRegex.test(v.name) ? 50 : 0)
    );
  };

  const sorted = [...candidatePool].sort((a, b) => score(b) - score(a));
  const regional = sorted.filter((v) => {
    const lang = v.lang.toLowerCase();
    return lang.startsWith("id") || lang.startsWith("ms");
  });
  const others = sorted
    .filter((v) => !regional.includes(v))
    .slice(0, 6);
  return [...regional, ...others];
}

function pickSelectedBrowserVoice(
  preferredUri: string
): SpeechSynthesisVoice | null {
  const ranked = getIndonesianFemaleVoices();
  if (ranked.length === 0) return null;
  if (preferredUri) {
    const exact = ranked.find((v) => v.voiceURI === preferredUri);
    if (exact) return exact;
  }
  return ranked[0] ?? null;
}

export const useCompanionStore = create<CompanionStoreState>()(
  persist(
    (set, get) => {
      /**
       * Schedules a natural post-speech settle (1.4–1.6s showing `*_smile` on positive mood)
       * before gliding smoothly back to `idle` / `idle_lip` (never overrides manual Pose Picker lock).
       */
      const scheduleReturnToIdle = (delayMs = 1500) => {
        if (typeof window === "undefined") return;
        clearReturnToIdleTimer();
        returnToIdleTimer = window.setTimeout(() => {
          returnToIdleTimer = null;
          const st = get();
          if (isAudioBusy || st.isSpeaking || st.testTalkActive) return;
          if (st.manualPoseLocked) return;
          const now = Date.now();
          // During cold-shoulder cooldown, turn subtly to side pose & hold cold anger expression
          if (st.angerStage === 3 && now < st.silentCooldownUntil) {
            set({
              pose: "side",
              gesture: "warn",
              gazeHint: "center",
              visualPoseOverride: "side",
              emotion: "angry",
              speechTone: "stern",
            });
            return;
          }
          if (st.angerStage === 2) {
            set({
              pose: "pout",
              gesture: "pout",
              gazeHint: "center",
              visualPoseOverride: "pout",
              emotion: "pout",
              speechTone: "teasing",
            });
            return;
          }
          set((s) => ({
            pose: "idle",
            gesture: "idle",
            gazeHint: "center",
            visualPoseOverride: null,
            // Smoothly settle strong moods so forehead shadow & crimson aura never get stuck!
            emotion:
              s.emotion === "joy" || s.emotion === "proud"
                ? "happy"
                : s.emotion === "angry" ||
                  s.emotion === "pout" ||
                  s.emotion === "concerned"
                ? "relaxed"
                : s.emotion,
            speechTone:
              s.speechTone === "stern" || s.speechTone === "surprised"
                ? "calm"
                : s.speechTone,
          }));
        }, delayMs);
      };

      const scheduleBubbleAutoHide = (delayMs = 5200) => {
        if (typeof window === "undefined") return;
        if (bubbleHideTimer) window.clearTimeout(bubbleHideTimer);
        bubbleHideTimer = window.setTimeout(() => {
          if (!get().chatOpen && !isAudioBusy && !get().isSpeaking) {
            set({ bubbleVisible: false });
          }
        }, delayMs);
      };

      return {
        enabled: true,
        bondXp: 0,
        bondLevel: 1,
        lastBondSource: null,
        annoyance: 0,
        angerStage: 0,
        lastDisturbAt: 0,
        silentCooldownUntil: 0,
        lastColdShoulderReplyAt: 0,
        floatingEnabled: true,
        scalePercent: 100,
        position: DEFAULT_COMPANION_POSITION,
        positionSchemaVersion: COMPANION_POSITION_SCHEMA_VERSION,
        renderQuality: "webgl",
        motionIntensity: 85,
        naturalness: 80,
        hairSpringStrength: 75,
        depthStrength: 70,
        eyeRimIntensity: 80,
        debugTelemetryEnabled: false,
        debugWireframeEnabled: false,
        activeKineticGesture: null,
        motionMaskEnabled: true,
        defringeRimEnabled: true,
        softBottomFadeEnabled: true,
        autoBlinkLipSyncEnabled: true,
        emotionParticlesEnabled: true,
        voiceSource: "neural",
        lastUnmutedVoiceSource: "neural",
        geminiVoice: "Leda",
        edgeVoice: "id-ID-GadisNeural",
        voiceStyle: "anime_cute",
        voicePreset: "sweet",
        personaTone: "flirty_soft",
        touchPatience: "relaxed",
        lipMorphMs: 50,
        speechAuraEnabled: true,
        extraCutePitchSt: 0,
        seriousColdAngerVoice: false,
        yapSpeed: 1.0,
        lastTouchedZone: "-",
        lastZoneTouchCount: 0,
        zoneTouchCounts: {},
        autoSpeakExplanations: true,
        studioEqEnabled: true,
        useGeminiForLongExplain: false,
        localTtsUrl: "",
        visualPreset: "balanced",
        replyDepthPreference: "santai",
        browserVoiceUri: "",
        voiceRate: 0.98,
        voicePitch: 1.0,
        voiceVolume: 0.85,
        voiceTuningVersion: 4,
        voiceNotice: null,
        liveAgentActivity: [],
        lastActiveTtsProvider: null,
        yapPlayback: null,

        chatOpen: false,
        minimized: true,
        isSpeaking: false,
        isAudioPlaying: false,
        isThinking: false,
        isTurnActive: false,
        isPodcastPlaying: false,
        voiceCallActive: false,
        cheatAlertCount: 0,
        lastCheatAlert: null,

        emotion: "happy",
        gesture: "idle",
        pose: "idle",
        gazeHint: "center",
        visualPoseOverride: null,
        manualPoseLocked: false,
        testBlinkTick: 0,
        testTalkActive: false,
        speechTone: "calm",
        gestureSeq: 0,
        currentBubble:
          "Akhirnya kamu datang juga, sayang… duduk dekat sini sebentar ya, tiga menit saja bersamaku.",
        bubbleVisible: true,
        messages: [],
        chatTabs: [createEmptyChatTab(1, DEFAULT_CHAT_TAB_ID)],
        activeChatTabId: DEFAULT_CHAT_TAB_ID,
        recentReplies: [],

        useCustomVrm: false,
        customVrmName: null,
        vrmReloadTick: 0,
        vrmLoadStatus: "idle",

        setEnabled: (enabled) => {
          if (!enabled) stopAllPlaybackInternal(true);
          set({ enabled, isSpeaking: false, isAudioPlaying: false });
        },

        awardBondXp: (amount, source) => {
          const safeAdd = Math.max(1, Math.min(50, Math.round(amount)));
          const prev = get();
          const prevInfo = getBondProgress(prev.bondXp);
          const nextXp = prev.bondXp + safeAdd;
          const nextInfo = getBondProgress(nextXp);
          const leveledUp = nextInfo.level > prevInfo.level;
          // Genuine studying naturally calms Makima down immediately (resets annoyance & clears cold shoulder)
          const nextAnnoyance = 0;
          const nextStage = computeAngerStage(nextAnnoyance, prev.touchPatience);
          set({
            bondXp: nextXp,
            bondLevel: nextInfo.level,
            lastBondSource: source,
            annoyance: nextAnnoyance,
            angerStage: nextStage,
            silentCooldownUntil: 0,
          });
          return { leveledUp, newLevel: nextInfo.level };
        },

        tickAnnoyanceDecay: (nowMs = Date.now()) => {
          const st = get();
          if (st.annoyance <= 0 && st.angerStage === 0 && st.silentCooldownUntil === 0) {
            return;
          }
          const elapsedSinceDisturb = nowMs - st.lastDisturbAt;
          if (elapsedSinceDisturb < ANNOYANCE_DECAY_DELAY_MS) {
            return;
          }
          const decayStep = ANNOYANCE_DECAY_PER_SEC; // called at ~1s cadence (-5.5/s fast soft decay!)
          const nextAnnoyance = Math.max(0, Number((st.annoyance - decayStep).toFixed(1)));
          const nextStage = computeAngerStage(nextAnnoyance, st.touchPatience);
          const cooldownExpired =
            st.silentCooldownUntil > 0 && nowMs >= st.silentCooldownUntil;

          set((s) => ({
            annoyance: nextAnnoyance,
            angerStage: nextStage,
            silentCooldownUntil:
              nextStage < 3 || cooldownExpired ? 0 : s.silentCooldownUntil,
            // Smoothly soften visual pose once anger decays back to warm calm
            ...(s.angerStage >= 2 && nextStage === 0 && !s.manualPoseLocked
              ? {
                  pose: "idle" as PoseKey,
                  gesture: "idle" as GestureType,
                  emotion: "happy" as EmotionType,
                  visualPoseOverride: null,
                  speechTone: "calm" as SpeechTone,
                }
              : s.angerStage === 3 && nextStage === 2 && !s.manualPoseLocked
              ? {
                  pose: "pout" as PoseKey,
                  gesture: "pout" as GestureType,
                  emotion: "pout" as EmotionType,
                  visualPoseOverride: "pout" as VisualPoseId,
                  speechTone: "teasing" as SpeechTone,
                }
              : {}),
          }));
        },

        calmDownAnnoyance: (amount = 55, options = {}) => {
          const st = get();
          const nextAnnoyance = options.reset
            ? 0
            : Math.max(0, st.annoyance - Math.abs(amount));
          const nextStage = computeAngerStage(nextAnnoyance, st.touchPatience);

          if (options.speakForgive && (st.annoyance >= 20 || st.angerStage >= 1)) {
            const forgive = pickForgiveReaction();
            const forgiveText = adaptLineForPersonaTone(
              forgive.reply,
              st.personaTone
            );
            clearReturnToIdleTimer();
            set((s) => ({
              annoyance: nextAnnoyance,
              angerStage: nextStage,
              silentCooldownUntil: 0,
              lastColdShoulderReplyAt: 0,
              currentBubble: forgiveText,
              bubbleVisible: true,
              emotion: forgive.emotion,
              gesture: forgive.gesture,
              pose: forgive.pose,
              visualPoseOverride: s.manualPoseLocked
                ? s.visualPoseOverride
                : forgive.visualPose ?? "smile",
              speechTone: forgive.speechTone,
              gestureSeq: s.gestureSeq + 1,
              recentReplies: [...s.recentReplies.slice(-5), forgiveText],
            }));
            if (
              st.enabled &&
              normalizeVoiceSource(st.voiceSource) !== "mute" &&
              !st.isPodcastPlaying
            ) {
              void get().speakText(forgiveText, forgive.speechTone, {
                priority: 6,
                category: "forgive",
              });
            } else {
              scheduleReturnToIdle(3200);
              scheduleBubbleAutoHide(5500);
            }
            return;
          }

          set((s) => ({
            annoyance: nextAnnoyance,
            angerStage: nextStage,
            silentCooldownUntil: nextStage < 3 ? 0 : s.silentCooldownUntil,
            ...(nextStage === 0 && s.angerStage >= 2 && !s.manualPoseLocked
              ? {
                  pose: "idle" as PoseKey,
                  gesture: "idle" as GestureType,
                  emotion: "happy" as EmotionType,
                  visualPoseOverride: "smile" as VisualPoseId,
                  speechTone: "calm" as SpeechTone,
                }
              : {}),
          }));
        },

        setFloatingEnabled: (floatingEnabled) => set({ floatingEnabled }),

        setScalePercent: (scalePercent) =>
          set({
            scalePercent: Math.max(45, Math.min(500, Math.round(scalePercent))),
          }),

        setPosition: (position) =>
          set({
            position: {
              xRatio: Math.max(0.06, Math.min(0.998, position.xRatio)),
              yRatio: Math.max(0.12, Math.min(0.995, position.yRatio)),
            },
            positionSchemaVersion: COMPANION_POSITION_SCHEMA_VERSION,
          }),

        resetPosition: () =>
          set({
            position: DEFAULT_COMPANION_POSITION,
            positionSchemaVersion: COMPANION_POSITION_SCHEMA_VERSION,
          }),

        setRenderQuality: (renderQuality) => set({ renderQuality }),
        setMotionIntensity: (motionIntensity) =>
          set({
            motionIntensity: Math.max(
              0,
              Math.min(100, Math.round(motionIntensity))
            ),
          }),
        setNaturalness: (naturalness) =>
          set({
            naturalness: Math.max(0, Math.min(100, Math.round(naturalness))),
          }),
        setHairSpringStrength: (hairSpringStrength) =>
          set({
            hairSpringStrength: Math.max(
              0,
              Math.min(100, Math.round(hairSpringStrength))
            ),
          }),
        setDepthStrength: (depthStrength) =>
          set({
            depthStrength: Math.max(
              0,
              Math.min(100, Math.round(depthStrength))
            ),
          }),
        setEyeRimIntensity: (eyeRimIntensity) =>
          set({
            eyeRimIntensity: Math.max(
              0,
              Math.min(100, Math.round(eyeRimIntensity))
            ),
          }),
        setDebugTelemetryEnabled: (debugTelemetryEnabled) =>
          set({ debugTelemetryEnabled }),
        setDebugWireframeEnabled: (debugWireframeEnabled) =>
          set({ debugWireframeEnabled }),
        triggerKineticGesture: (id, directionSign) =>
          set((s) => ({
            activeKineticGesture: {
              seq: (s.activeKineticGesture?.seq ?? 0) + 1,
              id,
              directionSign,
            },
            gestureSeq: s.gestureSeq + 1,
          })),
        setMotionMaskEnabled: (motionMaskEnabled) =>
          set({ motionMaskEnabled }),
        setDefringeRimEnabled: (defringeRimEnabled) =>
          set({ defringeRimEnabled }),
        setSoftBottomFadeEnabled: (softBottomFadeEnabled) =>
          set({ softBottomFadeEnabled }),
        setAutoBlinkLipSyncEnabled: (autoBlinkLipSyncEnabled) =>
          set({ autoBlinkLipSyncEnabled }),
        setEmotionParticlesEnabled: (emotionParticlesEnabled) =>
          set({ emotionParticlesEnabled }),
        setVisualPoseOverride: (visualPoseOverride, manual = true) => {
          if (visualPoseOverride !== null && manual) {
            clearReturnToIdleTimer();
          }
          set((s) => ({
            visualPoseOverride,
            manualPoseLocked: visualPoseOverride !== null ? manual : false,
            gestureSeq: s.gestureSeq + 1,
          }));
        },
        triggerTestBlink: () =>
          set((s) => ({ testBlinkTick: s.testBlinkTick + 1 })),
        setTestTalkActive: (testTalkActive) => set({ testTalkActive }),

        setVoiceSource: (rawSource) => {
          const voiceSource = normalizeVoiceSource(rawSource);
          stopAllPlaybackInternal(true);
          if (voiceSource !== "mute") {
            lastUnmutedSource = voiceSource;
          }
          if (voiceSource === "gemini") {
            clearClientGeminiCooldown();
          }
          set((s) => ({
            voiceSource,
            lastUnmutedVoiceSource:
              voiceSource !== "mute" ? voiceSource : s.lastUnmutedVoiceSource,
            voiceNotice: null,
            isSpeaking: false,
            isAudioPlaying: false,
          }));
        },

        dismissVoiceNotice: () => {
          if (voiceNoticeAutoDismissTimer !== null && typeof window !== "undefined") {
            window.clearTimeout(voiceNoticeAutoDismissTimer);
            voiceNoticeAutoDismissTimer = null;
          }
          set({ voiceNotice: null });
        },

        dismissLiveAgentActivity: () => {
          if (liveAgentDismissTimer !== null && typeof window !== "undefined") {
            window.clearTimeout(liveAgentDismissTimer);
            liveAgentDismissTimer = null;
          }
          set({ liveAgentActivity: [] });
        },

        switchVoiceFromNotice: (target) => {
          lastUnmutedSource = target;
          if (voiceNoticeAutoDismissTimer !== null && typeof window !== "undefined") {
            window.clearTimeout(voiceNoticeAutoDismissTimer);
            voiceNoticeAutoDismissTimer = null;
          }
          set({
            voiceSource: target,
            lastUnmutedVoiceSource: target,
            voiceNotice: null,
          });
        },

        retryGeminiTts: async () => {
          await resetServerGeminiTtsCooldown();
          lastUnmutedSource = "gemini";
          set({
            voiceSource: "gemini",
            lastUnmutedVoiceSource: "gemini",
            voiceNotice: null,
          });
          const sample = adaptLineForPersonaTone(
            "Halo, sayang… suara Gemini TTS sudah diaktifkan kembali. Terdengar jauh lebih tenang dan jernih sekarang, kan?",
            get().personaTone
          );
          await get().speakText(sample, "affectionate", {
            priority: 6,
            category: "retry_gemini",
            providerOverride: "gemini",
            resetGeminiCooldown: true,
          });
        },

        setVoiceStyle: (voiceStyle) => {
          stopAllPlaybackInternal(true);
          set({ voiceStyle, isSpeaking: false, isAudioPlaying: false });
        },

        setVoicePreset: (voicePreset) => {
          stopAllPlaybackInternal(true);
          set({ voicePreset, isSpeaking: false, isAudioPlaying: false });
        },

        setGeminiVoice: (geminiVoice) => {
          stopAllPlaybackInternal(true);
          clearClientGeminiCooldown();
          set({
            geminiVoice,
            voiceNotice: null,
            isSpeaking: false,
            isAudioPlaying: false,
          });
        },

        setEdgeVoice: (edgeVoice) => {
          stopAllPlaybackInternal(true);
          const safeFemaleVoice: EdgeVoiceChoice =
            edgeVoice === "ms-MY-YasminNeural"
              ? "ms-MY-YasminNeural"
              : "id-ID-GadisNeural";
          set({
            edgeVoice: safeFemaleVoice,
            lastActiveTtsProvider: null,
            isSpeaking: false,
            isAudioPlaying: false,
          });
        },

        selectVoiceProfile: (profileId) => {
          cancelYapLoopInternal();
          stopAllPlaybackInternal(true);
          clearClientGeminiCooldown();
          if (profileId === "mute") {
            set({
              voiceSource: "mute",
              voiceNotice: null,
              lastActiveTtsProvider: null,
              isSpeaking: false,
              isAudioPlaying: false,
              yapPlayback: null,
            });
            return;
          }
          if (profileId === "browser") {
            lastUnmutedSource = "browser";
            set({
              voiceSource: "browser",
              lastUnmutedVoiceSource: "browser",
              voiceNotice: null,
              lastActiveTtsProvider: null,
              isSpeaking: false,
              isAudioPlaying: false,
              yapPlayback: null,
            });
            return;
          }
          if (profileId === "gemini_leda") {
            lastUnmutedSource = "gemini";
            set({
              voiceSource: "gemini",
              lastUnmutedVoiceSource: "gemini",
              geminiVoice: "Leda",
              edgeVoice: "id-ID-GadisNeural",
              voiceNotice: null,
              lastActiveTtsProvider: null,
              isSpeaking: false,
              isAudioPlaying: false,
              yapPlayback: null,
            });
            return;
          }
          lastUnmutedSource = "neural";
          const nextEdge: EdgeVoiceChoice =
            profileId === "edge_yasmin"
              ? "ms-MY-YasminNeural"
              : "id-ID-GadisNeural";
          set({
            voiceSource: "neural",
            lastUnmutedVoiceSource: "neural",
            edgeVoice: nextEdge,
            voiceNotice: null,
            lastActiveTtsProvider: null,
            isSpeaking: false,
            isAudioPlaying: false,
            yapPlayback: null,
          });
        },

        setPersonaTone: (personaTone) =>
          set({
            personaTone,
            voicePreset:
              personaTone === "flirty_soft"
                ? "alluring"
                : personaTone === "warm_calm"
                ? "sweet"
                : "natural",
          }),

        setTouchPatience: (touchPatience) =>
          set((s) => ({
            touchPatience,
            angerStage: computeAngerStage(s.annoyance, touchPatience),
          })),

        setLipMorphMs: (lipMorphMs) =>
          set({
            lipMorphMs: Math.max(38, Math.min(65, Math.round(lipMorphMs))),
          }),

        setSpeechAuraEnabled: (speechAuraEnabled) => set({ speechAuraEnabled }),

        setExtraCutePitchSt: (extraCutePitchSt) =>
          set({
            extraCutePitchSt: Math.max(
              0,
              Math.min(2, Number(extraCutePitchSt.toFixed(2)))
            ),
          }),

        setSeriousColdAngerVoice: (seriousColdAngerVoice) =>
          set({ seriousColdAngerVoice }),

        setYapSpeed: (yapSpeed) => {
          const clamped = Math.max(1.0, Math.min(1.5, Number(yapSpeed.toFixed(2))));
          if (activeEqHandle) {
            try {
              activeEqHandle.setPlaybackSpeed(clamped);
            } catch {}
          }
          if (activeAudioEl) {
            try {
              activeAudioEl.playbackRate = clamped;
            } catch {}
          }
          set({ yapSpeed: clamped });
        },

        setAutoSpeakExplanations: (autoSpeakExplanations) =>
          set({ autoSpeakExplanations }),

        setStudioEqEnabled: (studioEqEnabled) => set({ studioEqEnabled }),

        setUseGeminiForLongExplain: (useGeminiForLongExplain) =>
          set({ useGeminiForLongExplain }),

        setLocalTtsUrl: (localTtsUrl) => set({ localTtsUrl: localTtsUrl.trim() }),

        applyVisualPreset: (preset) => {
          if (preset === "light") {
            set({
              visualPreset: "light",
              renderQuality: "css",
              motionIntensity: 35,
              naturalness: 40,
              hairSpringStrength: 35,
              depthStrength: 0,
              eyeRimIntensity: 40,
              emotionParticlesEnabled: false,
              floatingEnabled: false,
            });
          } else if (preset === "battery") {
            set({
              visualPreset: "battery",
              renderQuality: "webgl",
              motionIntensity: 55,
              naturalness: 60,
              hairSpringStrength: 55,
              depthStrength: 45,
              eyeRimIntensity: 55,
              emotionParticlesEnabled: false,
              floatingEnabled: true,
              useGeminiForLongExplain: false,
            });
          } else {
            set({
              visualPreset: "balanced",
              renderQuality: "webgl",
              motionIntensity: 85,
              naturalness: 80,
              hairSpringStrength: 75,
              depthStrength: 70,
              eyeRimIntensity: 80,
              motionMaskEnabled: true,
              defringeRimEnabled: true,
              softBottomFadeEnabled: true,
              floatingEnabled: true,
              autoBlinkLipSyncEnabled: true,
              emotionParticlesEnabled: true,
              useGeminiForLongExplain: false,
            });
          }
        },

        resetMakimaVoiceDefaults: () => {
          cancelYapLoopInternal();
          stopAllPlaybackInternal(true);
          lastUnmutedSource = "neural";
          set({
            enabled: true,
            scalePercent: 100,
            visualPreset: "balanced",
            renderQuality: "webgl",
            voiceSource: "neural",
            lastUnmutedVoiceSource: "neural",
            edgeVoice: "id-ID-GadisNeural",
            geminiVoice: "Leda",
            voiceStyle: "anime_cute",
            voicePreset: "sweet",
            voiceVolume: 0.85,
            browserVoiceUri: "",
            voiceNotice: null,
            lastActiveTtsProvider: null,
            isSpeaking: false,
            isAudioPlaying: false,
            yapPlayback: null,
            position: DEFAULT_COMPANION_POSITION,
            positionSchemaVersion: COMPANION_POSITION_SCHEMA_VERSION,
          });
        },

        resetAdvancedDefaults: () =>
          set({
            motionIntensity: 85,
            naturalness: 80,
            hairSpringStrength: 75,
            depthStrength: 70,
            eyeRimIntensity: 80,
            lipMorphMs: 50,
            speechAuraEnabled: true,
            extraCutePitchSt: 0,
            seriousColdAngerVoice: false,
            motionMaskEnabled: true,
            defringeRimEnabled: true,
            softBottomFadeEnabled: true,
            floatingEnabled: true,
            autoBlinkLipSyncEnabled: true,
            emotionParticlesEnabled: true,
            studioEqEnabled: true,
            useGeminiForLongExplain: false,
            localTtsUrl: "",
            voiceRate: 0.95,
            voicePitch: 0.96,
            debugTelemetryEnabled: false,
            debugWireframeEnabled: false,
          }),

        setReplyDepthPreference: (replyDepthPreference) =>
          set({ replyDepthPreference }),

        toggleMute: () => {
          const st = get();
          const current = normalizeVoiceSource(st.voiceSource);
          if (current === "mute") {
            const target = st.lastUnmutedVoiceSource || lastUnmutedSource || "neural";
            lastUnmutedSource = target;
            set({ voiceSource: target });
          } else {
            lastUnmutedSource = current;
            cancelYapLoopInternal();
            stopAllPlaybackInternal(true);
            set({
              voiceSource: "mute",
              lastUnmutedVoiceSource: current,
              isSpeaking: false,
              isAudioPlaying: false,
              yapPlayback: null,
            });
          }
        },

        setBrowserVoiceUri: (browserVoiceUri) => {
          stopAllPlaybackInternal(true);
          set({ browserVoiceUri, isSpeaking: false, isAudioPlaying: false });
        },
        setVoiceRate: (voiceRate) => {
          const clamped = Math.max(
            0.75,
            Math.min(1.35, Number(voiceRate.toFixed(2)))
          );
          set({ voiceRate: clamped });
        },
        setVoicePitch: (voicePitch) =>
          set({
            voicePitch: Math.max(
              0.8,
              Math.min(1.3, Number(voicePitch.toFixed(2)))
            ),
          }),
        setVoiceVolume: (voiceVolume) => {
          const clamped = Math.max(
            0,
            Math.min(1.0, Number(voiceVolume.toFixed(2)))
          );
          if (activeEqHandle) {
            try {
              activeEqHandle.setVolume(clamped);
            } catch {}
          }
          if (activeAudioEl) {
            try {
              activeAudioEl.volume = clamped;
            } catch {}
          }
          set({ voiceVolume: clamped });
        },

        setChatOpen: (chatOpen) =>
          set((s) => ({
            chatOpen,
            minimized: chatOpen ? false : s.minimized,
          })),

        setMinimized: (minimized) =>
          set({
            minimized,
            chatOpen: minimized ? false : get().chatOpen,
          }),

        setPodcastPlaying: (playing) => {
          if (playing) {
            cancelYapLoopInternal();
            stopAllPlaybackInternal(true);
            set({
              isPodcastPlaying: true,
              isSpeaking: false,
              isAudioPlaying: false,
              voiceCallActive: false,
              yapPlayback: null,
              bubbleVisible: false,
              pose: "side",
              gesture: "observe",
              visualPoseOverride: null,
              manualPoseLocked: false,
            });
          } else {
            set({ isPodcastPlaying: false });
          }
        },

        setVoiceCallActive: (voiceCallActive) => {
          if (!voiceCallActive) {
            turnSequence += 1;
            isStreamDraining = false;
            abortActiveChatStreamInternal();
            cancelYapLoopInternal();
            stopAllPlaybackInternal(true);
            set({
              voiceCallActive: false,
              isSpeaking: false,
              isAudioPlaying: false,
              isThinking: false,
              isTurnActive: false,
              yapPlayback: null,
            });
          } else {
            // Clear stale queued background utterances so they never fire into the call mic
            speechQueue = [];
            if (pendingDrainTimer !== null && typeof window !== "undefined") {
              window.clearTimeout(pendingDrainTimer);
              pendingDrainTimer = null;
            }
            const cur = get();
            const unmutedVoice =
              normalizeVoiceSource(cur.voiceSource) === "mute"
                ? cur.lastUnmutedVoiceSource || "neural"
                : cur.voiceSource;
            set({
              voiceCallActive: true,
              voiceSource: unmutedVoice,
              manualPoseLocked: false,
              chatOpen: true,
              minimized: false,
              emotion: "happy",
              visualPoseOverride: "smile",
              pose: "encourage",
              gazeHint: "center",
              gesture: "greet",
              gestureSeq: cur.gestureSeq + 1,
            });
          }
        },

        setListeningCue: (listening) => {
          const s = get();
          if (!s.voiceCallActive || s.isSpeaking || s.isThinking) return;
          if (listening) {
            set({
              gazeHint: "center",
              gesture: "head_tilt",
              visualPoseOverride: s.manualPoseLocked
                ? s.visualPoseOverride
                : "idle",
              gestureSeq: s.gestureSeq + 1,
            });
          }
        },

        clearCheatAlert: () => set({ lastCheatAlert: null }),

        setPose: (pose) =>
          set((s) => ({
            pose,
            visualPoseOverride: null,
            manualPoseLocked: false,
            gestureSeq: s.gestureSeq + 1,
          })),

        cyclePose: () => {
          const curr = get().pose;
          const idx = POSE_ORDER.indexOf(curr);
          const next = POSE_ORDER[(idx + 1) % POSE_ORDER.length];
          set((s) => ({
            pose: next,
            visualPoseOverride: null,
            manualPoseLocked: false,
            gesture:
              next === "pout"
                ? "pout"
                : next === "shy"
                ? "shy"
                : next === "close"
                ? "celebrate"
                : next === "side"
                ? "observe"
                : next === "encourage"
                ? "encourage"
                : "idle",
            gestureSeq: s.gestureSeq + 1,
          }));
        },

        setCustomVrm: (customVrmName, active) =>
          set((s) => ({
            customVrmName,
            useCustomVrm: Boolean(customVrmName && active),
            vrmReloadTick: s.vrmReloadTick + 1,
            vrmLoadStatus: customVrmName && active ? "loading" : "idle",
          })),

        setVrmLoadStatus: (vrmLoadStatus) => set({ vrmLoadStatus }),

        bumpVrmReload: () =>
          set((s) => ({
            vrmReloadTick: s.vrmReloadTick + 1,
            vrmLoadStatus: s.useCustomVrm ? "loading" : "idle",
          })),

        hideBubble: () => set({ bubbleVisible: false }),

        clearChat: () =>
          set((s) => {
            const synced = syncActiveChatTabMessages(
              s.chatTabs,
              s.activeChatTabId,
              []
            );
            return {
              messages: [],
              ...synced,
              yapPlayback: null,
            };
          }),

        createChatTab: (title) => {
          cancelYapLoopInternal();
          stopAllPlaybackInternal(true);
          set((s) => {
            const safeTabs =
              s.chatTabs.length > 0
                ? s.chatTabs
                : [createEmptyChatTab(1, DEFAULT_CHAT_TAB_ID)];
            const newTab = createEmptyChatTab(safeTabs.length + 1);
            if (title?.trim()) newTab.title = title.trim().slice(0, 28);
            const nextTabs = [...safeTabs, newTab].slice(-8);
            return {
              chatTabs: nextTabs,
              activeChatTabId: newTab.id,
              messages: [],
              isThinking: false,
              yapPlayback: null,
              currentBubble:
                "Tab obrolan baru sudah siap! Mau bahas materi apa atau tanya apa sekarang?",
              bubbleVisible: true,
            };
          });
        },

        switchChatTab: (tabId) =>
          set((s) => {
            const found = s.chatTabs.find((t) => t.id === tabId);
            if (!found) return {};
            return {
              activeChatTabId: found.id,
              messages: found.messages,
              yapPlayback: null,
            };
          }),

        deleteChatTab: (tabId) =>
          set((s) => {
            const remaining = s.chatTabs.filter((t) => t.id !== tabId);
            if (remaining.length === 0) {
              const fresh = createEmptyChatTab(1, DEFAULT_CHAT_TAB_ID);
              return {
                chatTabs: [fresh],
                activeChatTabId: fresh.id,
                messages: [],
                yapPlayback: null,
              };
            }
            const nextActive =
              s.activeChatTabId === tabId
                ? remaining[remaining.length - 1]
                : remaining.find((t) => t.id === s.activeChatTabId) ??
                  remaining[0];
            return {
              chatTabs: remaining,
              activeChatTabId: nextActive.id,
              messages: nextActive.messages,
              yapPlayback: null,
            };
          }),

        stopVoice: () => {
          turnSequence += 1;
          isStreamDraining = false;
          abortActiveChatStreamInternal();
          cancelYapLoopInternal();
          stopAllPlaybackInternal(true);
          set({
            isSpeaking: false,
            isAudioPlaying: false,
            isThinking: false,
            isTurnActive: false,
            yapPlayback: null,
          });
        },

        stopYap: () => {
          turnSequence += 1;
          isStreamDraining = false;
          abortActiveChatStreamInternal();
          cancelYapLoopInternal();
          stopAllPlaybackInternal(true);
          set({
            isSpeaking: false,
            isAudioPlaying: false,
            isThinking: false,
            isTurnActive: false,
            yapPlayback: null,
          });
          scheduleReturnToIdle(1200);
        },

        pauseYap: () => {
          const cur = get().yapPlayback;
          if (!cur || !cur.active || cur.paused) return;
          yapPausedFlag = true;
          try {
            if (activeEqHandle && !activeEqHandle.isPaused()) {
              activeEqHandle.pause();
            } else if (activeAudioEl && !activeAudioEl.paused) {
              activeAudioEl.pause();
            } else if (
              typeof window !== "undefined" &&
              "speechSynthesis" in window &&
              window.speechSynthesis.speaking
            ) {
              window.speechSynthesis.pause();
            }
          } catch {}
          makimaLipSyncChannel.speaking = false;
          makimaLipSyncChannel.rms = 0;
          set({
            isAudioPlaying: false,
            yapPlayback: { ...cur, paused: true },
          });
        },

        resumeYap: () => {
          const cur = get().yapPlayback;
          if (!cur || !cur.active || !cur.paused) return;
          yapPausedFlag = false;
          set({ yapPlayback: { ...cur, paused: false } });
          if (yapResumeResolver) {
            const r = yapResumeResolver;
            yapResumeResolver = null;
            r();
          }
          try {
            if (activeEqHandle && activeEqHandle.isPaused()) {
              makimaLipSyncChannel.speaking = true;
              set({ isAudioPlaying: true });
              activeEqHandle.resume();
            } else if (activeAudioEl && activeAudioEl.paused && !activeAudioEl.ended) {
              makimaLipSyncChannel.speaking = true;
              set({ isAudioPlaying: true });
              void activeAudioEl.play().catch(() => {});
            } else if (
              typeof window !== "undefined" &&
              "speechSynthesis" in window &&
              window.speechSynthesis.paused
            ) {
              makimaLipSyncChannel.speaking = true;
              set({ isAudioPlaying: true });
              window.speechSynthesis.resume();
            } else if (!isAudioBusy) {
              // Recover cleanly if browser speechSynthesis dropped paused utterance
              void get().speakSegments(cur.segments, cur.mode, cur.currentIndex);
            }
          } catch {}
        },

        skipNextYapSegment: () => {
          const cur = get().yapPlayback;
          if (!cur || !cur.active) return;
          const nextIdx = cur.currentIndex + 1;
          if (nextIdx >= cur.total) {
            get().stopYap();
            return;
          }
          void get().speakSegments(cur.segments, cur.mode, nextIdx);
        },

        skipPrevYapSegment: () => {
          const cur = get().yapPlayback;
          if (!cur || !cur.active) return;
          const prevIdx = Math.max(0, cur.currentIndex - 1);
          void get().speakSegments(cur.segments, cur.mode, prevIdx);
        },

        speakSegments: async (segments, mode = "deep_yap", startIndex = 0) => {
          // Normalize & auto-split only truly oversized segments (>340 chars) into smooth
          // 220–320 char paragraphs so long explanations flow seamlessly without choppy cuts!
          const cleanSegments: CompanionSpeechSegment[] = [];
          for (const rawSeg of segments) {
            const trimmed = rawSeg.text.trim();
            if (!trimmed) continue;
            if (trimmed.length <= 340) {
              cleanSegments.push(rawSeg);
            } else {
              const splitSubs = buildSegmentsFromText(trimmed, {
                mode,
                defaultPose: normalizeVisualPoseId(rawSeg.pose),
                defaultTone: normalizeSpeechTone(rawSeg.speechTone),
              });
              for (const sub of splitSubs) {
                cleanSegments.push({
                  ...sub,
                  label: rawSeg.label || sub.label,
                  pose: normalizeVisualPoseId(rawSeg.pose),
                  speechTone: sub.speechTone,
                  gesture: rawSeg.gesture || sub.gesture,
                  pauseMs: 45,
                });
              }
            }
          }
          if (cleanSegments.length === 0) return;

          cancelYapLoopInternal();
          stopAllPlaybackInternal(true);
          const mySession = yapSessionSeq;
          const start = Math.max(0, Math.min(cleanSegments.length - 1, startIndex));

          // Lock ONE consistent tone & ONE consistent TTS provider for the ENTIRE explanation
          // so Makima's voice, pitch, and tempo never switch or jump mid-lecture!
          const firstTone = normalizeSpeechTone(cleanSegments[start]?.speechTone);
          const lockedLectureTone: SpeechTone =
            firstTone === "stern" || firstTone === "shy" ? firstTone : "calm";

          const initSt = get();
          const initSrc = normalizeVoiceSource(initSt.voiceSource);
          let lockedProviderOverride: "gemini" | "neural" | "elevenlabs" | undefined =
            initSrc === "gemini" &&
            cleanSegments.length > 1 &&
            !initSt.useGeminiForLongExplain
              ? "neural"
              : initSrc === "gemini" ||
                  initSrc === "neural" ||
                  initSrc === "elevenlabs"
                ? initSrc
                : undefined;

          const waitIfPaused = async () => {
            if (!yapPausedFlag) return;
            await new Promise<void>((resolve) => {
              yapResumeResolver = resolve;
            });
          };

          const sleepPause = async (ms: number) => {
            if (ms <= 0) return;
            await new Promise<void>((resolve) => {
              yapPauseWaitTimer = window.setTimeout(() => {
                yapPauseWaitTimer = null;
                resolve();
              }, ms);
            });
          };

          const voiceMutedOrPodcast = () =>
            !get().enabled ||
            get().isPodcastPlaying ||
            normalizeVoiceSource(get().voiceSource) === "mute";

          for (let i = start; i < cleanSegments.length; i++) {
            if (mySession !== yapSessionSeq) return;
            await waitIfPaused();
            if (mySession !== yapSessionSeq) return;

            const seg = cleanSegments[i];
            const segPose = normalizeVisualPoseId(seg.pose);
            const visualTone = normalizeSpeechTone(seg.speechTone);
            const segGesture = seg.gesture || "soft_nod";
            const segPoseKey = mapVisualPoseToPoseKey(
              segPose,
              segGesture,
              visualTone === "teasing"
                ? "tease"
                : visualTone === "proud"
                ? "proud"
                : "happy"
            );

            const segKinetic = mapSegmentGestureToKinetic(seg.gesture);
            clearReturnToIdleTimer();
            set((s) => ({
              currentBubble: seg.text,
              bubbleVisible: true,
              pose: segPoseKey,
              gesture: segGesture,
              emotion:
                visualTone === "stern"
                  ? "angry"
                  : visualTone === "teasing"
                  ? "tease"
                  : visualTone === "proud"
                  ? "proud"
                  : visualTone === "affectionate"
                  ? "happy"
                  : "relaxed",
              speechTone: lockedLectureTone,
              visualPoseOverride: s.manualPoseLocked
                ? s.visualPoseOverride
                : segPose,
              activeKineticGesture: {
                seq: (s.activeKineticGesture?.seq ?? 0) + 1,
                id: segKinetic,
              },
              gestureSeq: s.gestureSeq + 1,
              yapPlayback: {
                active: true,
                paused: false,
                mode,
                currentIndex: i,
                total: cleanSegments.length,
                currentLabel: seg.label || `Bagian ${i + 1}`,
                currentText: seg.text,
                segments: cleanSegments,
              },
            }));

            // Lookahead prefetch of segment i+1 (and i+2 if short) using the EXACT locked provider & tone
            // so the next AudioBuffer is ALREADY decoded in RAM before segment i finishes -> 0ms gap!
            if (
              !voiceMutedOrPodcast() &&
              (lockedProviderOverride === "gemini" ||
                lockedProviderOverride === "neural" ||
                lockedProviderOverride === "elevenlabs")
            ) {
              const nextSeg1 = cleanSegments[i + 1];
              if (nextSeg1) {
                prefetchCompanionVoiceLine(nextSeg1.text, lockedLectureTone, {
                  priority: 6,
                  category: `yap_seg_${i + 1}`,
                  providerOverride: lockedProviderOverride,
                });
              }
            }

            if (voiceMutedOrPodcast()) {
              // In mute mode, pace live subtitles smoothly so user can still step through with Skip/Pause
              await sleepPause(Math.min(5200, Math.max(2600, seg.text.length * 22)));
            } else {
              try {
                await get().speakText(seg.text, lockedLectureTone, {
                  priority: 6,
                  category: `yap_seg_${i}`,
                  providerOverride: lockedProviderOverride,
                  suppressPendingDrain: true,
                  isSegmentChunk: true,
                });
                // If Gemini fell back to Edge Neural on segment i, lock remaining segments to
                // Edge Neural so the voice stays 100% consistent instead of flip-flopping!
                const activeProv = (get().lastActiveTtsProvider ?? "").toLowerCase();
                if (
                  lockedProviderOverride === "gemini" &&
                  activeProv.includes("edge")
                ) {
                  lockedProviderOverride = "neural";
                }
              } catch {
                // Never abort remaining segments on a transient single-segment glitch
              }
            }

            if (mySession !== yapSessionSeq) return;
            await waitIfPaused();
            if (mySession !== yapSessionSeq) return;

            if (i < cleanSegments.length - 1) {
              await sleepPause(45);
            }
          }

          if (mySession === yapSessionSeq) {
            set({ yapPlayback: null });
            scheduleReturnToIdle(1800);
            scheduleBubbleAutoHide(6000);
          }
        },

        speakText: async (rawText, rawTone = "calm", options = {}) => {
          const state = get();
          const activeVoiceSource = normalizeVoiceSource(state.voiceSource);
          if (
            typeof window === "undefined" ||
            !state.enabled ||
            activeVoiceSource === "mute" ||
            state.voiceVolume <= 0.005 ||
            state.isPodcastPlaying
          ) {
            scheduleReturnToIdle(2800);
            return;
          }

          const fullCleanSpoken = normalizeForSpeech(
            stripControlDirectivesFromReply(rawText),
            4000
          );
          if (!fullCleanSpoken) return;

          // Auto-chunk long single-call explanations (>340 chars) into smooth multi-segment playback
          // so Makima NEVER truncates at 420 chars or hits Edge/WebSpeech length timeouts!
          if (!options.isSegmentChunk && fullCleanSpoken.length > 340) {
            const autoSegments = buildSegmentsFromText(fullCleanSpoken, {
              mode: "explain",
              defaultPose: get().visualPoseOverride ?? "encourage",
              defaultTone: normalizeSpeechTone(rawTone),
            });
            if (autoSegments.length > 1) {
              await get().speakSegments(autoSegments, "explain", 0);
              return;
            }
          }

          // Instant Head/Tail Parallel Pipeline for medium voice-overs (150–340 chars):
          // Speak short Sentence 1 immediately (~400ms TTFA) while Sentence 2+ synthesizes
          // & pre-decodes in parallel in RAM for a seamless 0ms handoff!
          if (
            !options.isSegmentChunk &&
            fullCleanSpoken.length > 150 &&
            (activeVoiceSource === "gemini" ||
              activeVoiceSource === "neural" ||
              activeVoiceSource === "elevenlabs")
          ) {
            const headMatch = fullCleanSpoken.match(/^(.{22,145}?[.!?])\s+([\s\S]{18,})$/);
            if (headMatch) {
              const headText = headMatch[1].trim();
              const tailText = headMatch[2].trim();
              const headPriorityNum = toNumericPriority(options.priority);
              const splitTone = normalizeSpeechTone(rawTone);
              // Fire tail prefetch + pre-decode at t=0ms in parallel with head!
              prefetchCompanionVoiceLine(tailText, splitTone, {
                priority: headPriorityNum,
                category: options.category,
                providerOverride: options.providerOverride,
              });
              const genBeforeHead = speechGeneration;
              await get().speakText(headText, splitTone, {
                ...options,
                suppressPendingDrain: true,
                isSegmentChunk: true,
              });
              // Only continue to tail if nothing preempted head during playback
              if (
                speechGeneration === genBeforeHead + 1 &&
                get().enabled &&
                !get().isPodcastPlaying &&
                normalizeVoiceSource(get().voiceSource) !== "mute"
              ) {
                await get().speakText(tailText, splitTone, {
                  ...options,
                  isSegmentChunk: true,
                });
              }
              return;
            }
          }

          const spoken = fullCleanSpoken.slice(0, 620);

          const tone = normalizeSpeechTone(rawTone);
          const priorityNum = toNumericPriority(options.priority);
          const category = options.category ?? `p${priorityNum}`;

          // Protect active multi-segment Kuliah Mini / long explanation from being cut off
          // during the brief ~280ms inter-segment breath gap by lower-priority events!
          const yapCurrentlyActive = Boolean(
            get().yapPlayback?.active && !get().yapPlayback?.paused
          );
          if (yapCurrentlyActive && !options.isSegmentChunk && priorityNum < 6) {
            if (priorityNum >= 2) {
              enqueueSpeechItem({
                text: spoken,
                tone,
                priority: priorityNum,
                category,
                createdAt: Date.now(),
              });
            }
            return;
          }

          // Priority Speech Queue (Anti-Cut-Off):
          // Never cut off an equal-or-higher priority utterance!
          if (isAudioBusy) {
            if (priorityNum <= 0) {
              // Idle nudge never interrupts or queues over active speech
              return;
            }
            const shouldPreempt =
              priorityNum >= 6 ||
              (priorityNum >= 5 && currentSpeechPriority <= 2);
            if (!shouldPreempt) {
              enqueueSpeechItem({
                text: spoken,
                tone,
                priority: priorityNum,
                category,
                createdAt: Date.now(),
              });
              return;
            }
            // Preempt lower-priority speech cleanly without discarding higher queued items
            stopAllPlaybackInternal(priorityNum >= 6);
          } else if (
            priorityNum <= 0 &&
            Date.now() - lastSpeechEndedAt < 1500
          ) {
            return;
          }

          // Acquire single speech channel lock
          clearReturnToIdleTimer();
          const myGen = ++speechGeneration;
          isAudioBusy = true;
          currentSpeechPriority = priorityNum;
          const spokenEchoEntry = recordSpokenStart(spoken);
          makimaLipSyncChannel.tone = tone;
          makimaLipSyncChannel.timeline = buildIndonesianVisemeTimeline(spoken);
          makimaLipSyncChannel.choreography = options.disableMidSpeechChoreography
            ? null
            : buildSpeechChoreography({
                text: spoken,
                basePose:
                  get().visualPoseOverride ??
                  (get().emotion === "angry" || tone === "stern"
                    ? "angry"
                    : get().pose === "pout"
                    ? "annoyed"
                    : get().pose === "shy"
                    ? "shy"
                    : get().pose === "encourage"
                    ? "encourage"
                    : get().pose === "side"
                    ? "side"
                    : get().pose === "close"
                    ? "celebrate"
                    : "idle"),
                emotion: get().emotion,
                speechTone: tone,
              });
          makimaLipSyncChannel.progress = 0;
          makimaLipSyncChannel.charIndex = -1;
          set({ isSpeaking: true, isAudioPlaying: false });

          const finishAndDrain = () => {
            if (myGen !== speechGeneration) return;
            makimaLipSyncChannel.choreography = null;
            stopMediaOnlyInternal();
            isAudioBusy = false;
            currentSpeechPriority = -1;
            markSpokenEnded(spokenEchoEntry);
            set({ isSpeaking: false, isAudioPlaying: false });

            pruneExpiredQueue();
            if (
              !options.suppressPendingDrain &&
              !isStreamDraining &&
              !get().voiceCallActive &&
              speechQueue.length > 0 &&
              get().enabled &&
              normalizeVoiceSource(get().voiceSource) !== "mute" &&
              !get().isPodcastPlaying
            ) {
              const nextItem = speechQueue.shift()!;
              if (pendingDrainTimer) window.clearTimeout(pendingDrainTimer);
              pendingDrainTimer = window.setTimeout(() => {
                pendingDrainTimer = null;
                if (!isAudioBusy && myGen === speechGeneration) {
                  if (nextItem.bubbleUpdate) {
                    const u = nextItem.bubbleUpdate;
                    set((s) => ({
                      currentBubble: u.reply,
                      bubbleVisible: true,
                      emotion: u.emotion,
                      gesture: u.gesture,
                      pose: u.pose,
                      visualPoseOverride: s.manualPoseLocked
                        ? s.visualPoseOverride
                        : u.visualPose,
                      speechTone: u.speechTone,
                      gestureSeq: s.gestureSeq + 1,
                      recentReplies: [...s.recentReplies.slice(-5), u.reply],
                    }));
                  }
                  void get().speakText(nextItem.text, nextItem.tone, {
                    priority: nextItem.priority,
                    category: nextItem.category,
                  });
                }
              }, 110);
              return;
            }

            // No more queued items -> hold warm settle expression for ~1.5s, then return smoothly to idle
            scheduleReturnToIdle(1500);
            scheduleBubbleAutoHide(4800);
          };

          // 1. 4-Layer Quota-Saving Server TTS (Static Bank -> IndexedDB Cache -> Local TTS -> Auto edge-tts / Gemini TTS)
          // Auto (Hemat Kuota) routes routine lines (priority <= 2) to tuned edge-tts & saves Gemini for special moments!
          const isSpecialMoment =
            priorityNum >= 4 ||
            get().geminiVoice !== "auto" ||
            category === "test_voice" ||
            category === "retry_gemini" ||
            category === "chat" ||
            category === "chat_s1" ||
            category === "chat_s2";
          const resolvedSource =
            options.providerOverride ??
            (activeVoiceSource === "gemini" && !isSpecialMoment
              ? "neural"
              : activeVoiceSource);
          if (
            resolvedSource === "gemini" ||
            resolvedSource === "neural" ||
            resolvedSource === "elevenlabs"
          ) {
            try {
              const controller = new AbortController();
              activeFetchAbort = controller;
              const timeoutId = window.setTimeout(
                () => controller.abort(),
                12_000
              );

              const stNow = get();
              const isColdAngry =
                stNow.angerStage === 3 &&
                (tone === "stern" || stNow.seriousColdAngerVoice);
              const effectiveServerRate = Math.max(
                0.7,
                Math.min(1.35, stNow.voiceRate + (isColdAngry ? -0.04 : 0))
              );
              const effectiveServerPitch = Math.max(
                0.75,
                Math.min(1.3, stNow.voicePitch + (isColdAngry ? -0.05 : 0))
              );

              const serverRes = await resolveServerTtsAudio({
                text: spoken,
                provider: resolvedSource,
                tone,
                voiceStyle: stNow.voiceStyle,
                seriousColdAnger:
                  stNow.seriousColdAngerVoice && stNow.angerStage === 3,
                preset: stNow.voicePreset,
                geminiVoice: stNow.geminiVoice,
                edgeVoice: stNow.edgeVoice,
                rate: effectiveServerRate,
                pitch: effectiveServerPitch,
                localTtsUrl: stNow.localTtsUrl,
                resetGeminiCooldown: options.resetGeminiCooldown,
                signal: controller.signal,
              });

              window.clearTimeout(timeoutId);
              if (activeFetchAbort === controller) activeFetchAbort = null;
              if (myGen !== speechGeneration) return;

              const actualProvider = serverRes.actualProvider;
              set({ lastActiveTtsProvider: actualProvider });

              // Surface clear non-blocking pill when Gemini TTS hits rate limit / token reset / fallback
              if (resolvedSource === "gemini") {
                if (serverRes.fallbackReason) {
                  const fallbackTarget: "neural" | "browser" =
                    serverRes.blob && actualProvider !== "web-speech"
                      ? "neural"
                      : "browser";
                  const notice = buildVoiceNoticeForReason(
                    serverRes.fallbackReason,
                    fallbackTarget,
                    serverRes.cooldownUntil
                  );
                  if (voiceNoticeAutoDismissTimer !== null) {
                    window.clearTimeout(voiceNoticeAutoDismissTimer);
                    voiceNoticeAutoDismissTimer = null;
                  }
                  set({ voiceNotice: notice });
                } else if (
                  actualProvider.toLowerCase().includes("gemini") &&
                  (get().voiceNotice || options.resetGeminiCooldown)
                ) {
                  set({
                    voiceNotice: {
                      id: Date.now(),
                      reason: "recovered",
                      title: "Gemini TTS Aktif & Natural",
                      message: `Suara Makima sekarang memakai ${actualProvider} dengan kualitas natural realistis.`,
                      activeFallback: "gemini",
                      cooldownUntil: null,
                    },
                  });
                  if (voiceNoticeAutoDismissTimer !== null) {
                    window.clearTimeout(voiceNoticeAutoDismissTimer);
                  }
                  voiceNoticeAutoDismissTimer = window.setTimeout(() => {
                    voiceNoticeAutoDismissTimer = null;
                    if (get().voiceNotice?.reason === "recovered") {
                      set({ voiceNotice: null });
                    }
                  }, 4200);
                }
              }

              const blob = serverRes.blob;
              if (
                blob &&
                blob.size > 128 &&
                !get().isPodcastPlaying &&
                normalizeVoiceSource(get().voiceSource) !== "mute"
              ) {
                stopMediaOnlyInternal();

                // Primary Web Audio path: single decodeAudioData() -> Anime Brightness Studio EQ -> 3-band FFT Lip-Sync
                if (!activeAudioCtx || activeAudioCtx.state === "closed") {
                  activeAudioCtx = createInteractiveCompanionAudioContext();
                }

                if (activeAudioCtx) {
                  if (
                    activeAudioCtx.state === "suspended" ||
                    (activeAudioCtx.state as string) === "interrupted"
                  ) {
                    await activeAudioCtx.resume().catch(() => {});
                  }
                  const stPlay = get();
                  const handle = await startAudioBlobWithAnimeEq({
                    ctx: activeAudioCtx,
                    blob,
                    volume: stPlay.voiceVolume,
                    animeEqEnabled: stPlay.studioEqEnabled,
                    extraCutePitchSt: stPlay.extraCutePitchSt,
                    playbackSpeed: stPlay.yapPlayback?.active
                      ? stPlay.yapSpeed
                      : 1.0,
                    isCancelled: () => myGen !== speechGeneration,
                    onPlayStart: () => {
                      if (myGen !== speechGeneration) return;
                      makimaLipSyncChannel.speaking = true;
                      set({ isAudioPlaying: true });
                    },
                    onAnalyserFrame: (
                      freqBuf,
                      timeBuf,
                      sampleRate,
                      fftSize,
                      progress
                    ) => {
                      if (myGen !== speechGeneration) return;
                      computeVoiceBandsFromFft(
                        freqBuf,
                        timeBuf,
                        sampleRate,
                        fftSize,
                        reusableVoiceBands
                      );
                      makimaLipSyncChannel.rms = reusableVoiceBands.rms;
                      makimaLipSyncChannel.lowBand = reusableVoiceBands.low;
                      makimaLipSyncChannel.midBand = reusableVoiceBands.mid;
                      makimaLipSyncChannel.highBand = reusableVoiceBands.high;
                      makimaLipSyncChannel.progress = progress;
                      makimaLipSyncChannel.charIndex = -1;
                      makimaLipSyncChannel.speaking = true;
                    },
                  });

                  if (handle) {
                    if (myGen !== speechGeneration) {
                      handle.stop();
                      return;
                    }
                    activeEqHandle = handle;
                    await handle.finished;
                    if (activeEqHandle === handle) activeEqHandle = null;
                    finishAndDrain();
                    return;
                  }
                }

                // Fallback HTMLAudioElement path if AudioContext decode failed or stayed suspended
                if (myGen !== speechGeneration) return;
                stopMediaOnlyInternal();
                const url = URL.createObjectURL(blob);
                activeAudioUrl = url;
                const audio = mobileUnlockedAudioEl ?? new Audio();
                audio.muted = false;
                audio.crossOrigin = "anonymous";
                audio.setAttribute("playsinline", "true");
                (audio as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
                audio.src = url;
                audio.volume = Math.max(0, Math.min(1, get().voiceVolume));
                const stAudio = get();
                if (stAudio.yapPlayback?.active && stAudio.yapSpeed > 1.01) {
                  audio.playbackRate = stAudio.yapSpeed;
                }
                activeAudioEl = audio;
                const startedAt = performance.now() / 1000;
                audio.onplay = () => {
                  if (myGen !== speechGeneration) return;
                  makimaLipSyncChannel.speaking = true;
                  set({ isAudioPlaying: true });
                  webSpeechPulseTimer = window.setInterval(() => {
                    const el = activeAudioEl;
                    const elapsedSec =
                      el && Number.isFinite(el.currentTime)
                        ? el.currentTime
                        : performance.now() / 1000 - startedAt;
                    const sample = sampleDeterministicSyllableLipSync({
                      spokenText: spoken,
                      elapsedSec,
                      rate: get().voiceRate,
                      lastBoundaryCharIndex: -1,
                      lastBoundaryAtSec: 0,
                    });
                    makimaLipSyncChannel.rms = sample.rms;
                    makimaLipSyncChannel.lowBand = sample.lowBand;
                    makimaLipSyncChannel.midBand = sample.midBand;
                    makimaLipSyncChannel.highBand = sample.highBand;
                    makimaLipSyncChannel.progress =
                      el && el.duration > 0 && Number.isFinite(el.duration)
                        ? Math.max(0, Math.min(1, el.currentTime / el.duration))
                        : sample.progress;
                    makimaLipSyncChannel.charIndex = sample.charIndex;
                  }, 45);
                };

                await new Promise<void>((resolve) => {
                  let settled = false;
                  const watchdog = window.setTimeout(() => {
                    if (settled) return;
                    settled = true;
                    finishAndDrain();
                    resolve();
                  }, Math.max(12_000, Math.round(spoken.length * 115 + 4500)));
                  const done = () => {
                    if (settled) return;
                    settled = true;
                    window.clearTimeout(watchdog);
                    finishAndDrain();
                    resolve();
                  };
                  audio.onended = done;
                  audio.onerror = done;
                  audio.play().catch(done);
                });
                return;
              }
            } catch {
              if (myGen !== speechGeneration) return;
              // Fall through smoothly to Browser Web Speech API
            }
          }

          // 2. Browser Web Speech API + Deterministic Syllable Lip-Sync Oscillator Fallback
          // Sub-chunked (<=145 chars) + keep-alive + watchdog to defeat Chrome's 15-second silent cutoff bug!
          if (myGen !== speechGeneration) return;
          if (
            !("speechSynthesis" in window) ||
            get().isPodcastPlaying ||
            normalizeVoiceSource(get().voiceSource) === "mute"
          ) {
            finishAndDrain();
            return;
          }

          try {
            stopMediaOnlyInternal();
            const stWeb = get();
            const prosodyTable =
              stWeb.voiceStyle === "anime_cute"
                ? ANIME_CUTE_PROSODY
                : SPEECH_TONE_TUNING;
            const prosody = prosodyTable[tone] ?? prosodyTable.calm;
            const presetOffset =
              VOICE_PRESET_OFFSETS[stWeb.voicePreset] ??
              VOICE_PRESET_OFFSETS.alluring;
            const isColdAngryWeb =
              stWeb.angerStage === 3 &&
              (tone === "stern" || stWeb.seriousColdAngerVoice);
            const yapMul = stWeb.yapPlayback?.active ? stWeb.yapSpeed : 1.0;
            const webRate = Math.max(
              0.7,
              Math.min(
                1.5,
                stWeb.voiceRate *
                  prosody.webRateMul *
                  presetOffset.webRateMul *
                  yapMul +
                  (isColdAngryWeb ? -0.05 : 0)
              )
            );
            const webPitch = Math.max(
              0.75,
              Math.min(
                1.55,
                stWeb.voicePitch *
                  prosody.webPitchMul *
                  presetOffset.webPitchMul +
                  stWeb.extraCutePitchSt * 0.06 +
                  (isColdAngryWeb ? -0.07 : 0)
              )
            );
            const webVol = Math.max(0, Math.min(1.0, stWeb.voiceVolume));
            if (webVol <= 0.001) {
              finishAndDrain();
              return;
            }
            const chosenVoice = pickSelectedBrowserVoice(get().browserVoiceUri);
            set({
              lastActiveTtsProvider: chosenVoice
                ? `Browser (${chosenVoice.name.slice(0, 26)})`
                : "Browser Web Speech",
            });

            // Split into <=145-char natural sub-clauses so Chrome speechSynthesis NEVER dies at ~15s!
            const rawSentences = spoken.split(/(?<=[.!?…])\s+/);
            const subChunks: string[] = [];
            let buf = "";
            for (const s of rawSentences) {
              if (!buf) buf = s;
              else if (buf.length + 1 + s.length <= 145) buf += " " + s;
              else {
                subChunks.push(buf);
                buf = s;
              }
            }
            if (buf) subChunks.push(buf);
            const safeChunks = subChunks.flatMap((c) =>
              c.length <= 165 ? [c] : c.split(/(?<=,|;)\s+/).filter(Boolean)
            );

            const totalSafeChars = Math.max(
              1,
              safeChunks.reduce((sum, c) => sum + c.length, 0)
            );
            let chunkCharOffset = 0;

            for (const chunkText of safeChunks) {
              if (myGen !== speechGeneration) return;
              if (
                get().isPodcastPlaying ||
                normalizeVoiceSource(get().voiceSource) === "mute"
              ) {
                break;
              }
              const thisChunkOffset = chunkCharOffset;
              chunkCharOffset += chunkText.length;
              await new Promise<void>((resolve) => {
                const utter = new SpeechSynthesisUtterance(chunkText);
                utter.lang = "id-ID";
                utter.rate = webRate;
                utter.pitch = webPitch;
                utter.volume = webVol;
                if (chosenVoice) utter.voice = chosenVoice;

                let utterStartSec = 0;
                let lastBoundaryCharIndex = -1;
                let lastBoundaryAtSec = 0;
                let started = false;
                let settled = false;

                const clearPulse = () => {
                  if (webSpeechPulseTimer !== null) {
                    window.clearInterval(webSpeechPulseTimer);
                    webSpeechPulseTimer = null;
                  }
                };

                // If browser speechSynthesis never fires `onstart` within 2.6s (e.g.
                // stuck Chrome TTS engine or OS without speech voices), don't freeze
                // silently for 15s+ — release cleanly so multi-segment lectures continue.
                const startWatchdog = window.setTimeout(() => {
                  if (settled || started) return;
                  settled = true;
                  window.clearTimeout(watchdog);
                  clearPulse();
                  try {
                    window.speechSynthesis.cancel();
                  } catch {}
                  resolve();
                }, 2600);

                const watchdog = window.setTimeout(() => {
                  if (settled) return;
                  settled = true;
                  window.clearTimeout(startWatchdog);
                  clearPulse();
                  try {
                    window.speechSynthesis.cancel();
                  } catch {}
                  resolve();
                }, Math.max(8500, Math.round((chunkText.length * 120) / webRate + 3500)));

                const done = () => {
                  if (settled) return;
                  settled = true;
                  window.clearTimeout(startWatchdog);
                  window.clearTimeout(watchdog);
                  clearPulse();
                  resolve();
                };

                utter.onstart = () => {
                  started = true;
                  window.clearTimeout(startWatchdog);
                  if (myGen !== speechGeneration) {
                    window.speechSynthesis.cancel();
                    done();
                    return;
                  }
                  utterStartSec = performance.now() / 1000;
                  makimaLipSyncChannel.speaking = true;
                  set({ isAudioPlaying: true });
                  clearPulse();
                  webSpeechPulseTimer = window.setInterval(() => {
                    const elapsedSec = Math.max(
                      0,
                      performance.now() / 1000 - utterStartSec
                    );
                    const sample = sampleDeterministicSyllableLipSync({
                      spokenText: chunkText,
                      elapsedSec,
                      rate: webRate,
                      lastBoundaryCharIndex,
                      lastBoundaryAtSec,
                    });
                    makimaLipSyncChannel.rms = sample.rms;
                    makimaLipSyncChannel.lowBand = sample.lowBand;
                    makimaLipSyncChannel.midBand = sample.midBand;
                    makimaLipSyncChannel.highBand = sample.highBand;
                    makimaLipSyncChannel.progress = Math.max(
                      0,
                      Math.min(
                        1,
                        (thisChunkOffset + sample.progress * chunkText.length) /
                          totalSafeChars
                      )
                    );
                    makimaLipSyncChannel.charIndex =
                      sample.charIndex >= 0
                        ? thisChunkOffset + sample.charIndex
                        : -1;
                  }, 45);
                };
                utter.onboundary = (ev) => {
                  makimaLipSyncChannel.boundaryPulse = 1.0;
                  if (typeof ev.charIndex === "number" && ev.charIndex >= 0) {
                    lastBoundaryCharIndex = ev.charIndex;
                    lastBoundaryAtSec = Math.max(
                      0,
                      performance.now() / 1000 - utterStartSec
                    );
                  }
                };
                utter.onend = done;
                utter.onerror = done;
                window.speechSynthesis.speak(utter);
              });
            }
            finishAndDrain();
          } catch {
            finishAndDrain();
          }
        },

        testVoice: async () => {
          stopAllPlaybackInternal(true);
          const stTest = get();
          if (normalizeVoiceSource(stTest.voiceSource) === "mute") {
            const target =
              stTest.lastUnmutedVoiceSource || lastUnmutedSource || "neural";
            lastUnmutedSource = target;
            set({ voiceSource: target });
          }
          if (stTest.voiceVolume <= 0) {
            set({ voiceVolume: 0.85 });
          }
          const currentSrc = normalizeVoiceSource(get().voiceSource);
          if (currentSrc === "gemini") {
            clearClientGeminiCooldown();
          }
          const preset = get().voicePreset;
          const sample =
            preset === "natural"
              ? "Halo, suaraku sudah jernih dan siap menemanimu belajar. Ayo kita pahami materi hari ini pelan-pelan sampai benar-benar paham."
              : preset === "alluring"
              ? "Hmm, halo kamu. Duduk dekat sini sebentar ya, suaraku sudah terdengar hangat dan lembut di telingamu kan?"
              : "Eh, kamu beneran klik tes suara nih? Hehe, dengerin baik-baik ya, suaraku sekarang jauh lebih lembut dan natural buat nemenin kamu belajar.";
          const testVisualPose: VisualPoseId =
            preset === "natural"
              ? "encourage"
              : preset === "alluring"
              ? "smug"
              : "heart_hands";
          const testTone: SpeechTone =
            preset === "natural"
              ? "calm"
              : preset === "alluring"
              ? "teasing"
              : "affectionate";
          set((s) => ({
            currentBubble: sample,
            bubbleVisible: true,
            pose: preset === "natural" ? "encourage" : "idle",
            visualPoseOverride: s.manualPoseLocked
              ? s.visualPoseOverride
              : testVisualPose,
            gesture: "greet",
            emotion: preset === "natural" ? "happy" : "proud",
            speechTone: testTone,
            gestureSeq: s.gestureSeq + 1,
          }));
          await get().speakText(sample, testTone, {
            priority: 6,
            category: "test_voice",
            resetGeminiCooldown: currentSrc === "gemini",
            suppressPendingDrain: true,
          });
        },

        expressEmotion: async (presetId, options = {}) => {
          const preset = QUICK_EMOTION_PRESETS.find((p) => p.id === presetId);
          if (!preset) return;
          const recent = get().recentReplies;
          const tonePref = get().personaTone;
          const adaptedLines = preset.lines.map((l) =>
            adaptLineForPersonaTone(l, tonePref)
          );
          const freshLines = adaptedLines.filter((l) => !recent.includes(l));
          const pool = freshLines.length > 0 ? freshLines : adaptedLines;
          const reply = pool[Math.floor(Math.random() * pool.length)];

          const gazeForPreset: GazeHint =
            preset.id === "think"
              ? "slightly_up"
              : preset.id === "flustered" || preset.id === "sleepy"
              ? "slightly_down"
              : "center";
          const kineticForPreset: KineticGestureId =
            preset.id === "angry"
              ? "cold_glare_lock"
              : preset.id === "annoyed"
              ? "pout_shake"
              : preset.id === "shocked"
              ? "startle_recoil"
              : preset.id === "flustered"
              ? "shy_cover_shrink"
              : preset.id === "smug" || preset.id === "tease"
              ? "tease_wink_lean"
              : preset.id === "proud"
              ? "clap_pulse"
              : preset.id === "affectionate"
              ? "warm_tilt"
              : preset.id === "sleepy"
              ? "sleepy_drift"
              : "soft_nod";
          clearReturnToIdleTimer();
          set((s) => ({
            currentBubble: reply,
            bubbleVisible: true,
            emotion: preset.emotion,
            gesture: preset.gesture,
            pose: preset.pose,
            gazeHint: gazeForPreset,
            visualPoseOverride: preset.visualPose,
            manualPoseLocked: false,
            speechTone: preset.speechTone,
            activeKineticGesture: {
              seq: (s.activeKineticGesture?.seq ?? 0) + 1,
              id: kineticForPreset,
            },
            gestureSeq: s.gestureSeq + 1,
            recentReplies: [...s.recentReplies.slice(-5), reply],
          }));

          const shouldSpeak = options.speak ?? true;
          if (
            shouldSpeak &&
            get().enabled &&
            normalizeVoiceSource(get().voiceSource) !== "mute" &&
            !get().isPodcastPlaying
          ) {
            await get().speakText(reply, preset.speechTone, {
              priority: 6,
              category: `emotion_${preset.id}`,
            });
          } else {
            scheduleReturnToIdle(3200);
            scheduleBubbleAutoHide(5500);
          }
        },

        triggerBodyZoneReaction: async (hit, options = {}) => {
          const state = get();
          if (!state.enabled) {
            return {
              angerStage: state.angerStage,
              inColdShoulder: false,
              reachedPeakAnger: false,
            };
          }

          const now = Date.now();
          const patience = state.touchPatience;
          // Fast soft decay after 4s undisturbed (-5.5/s)
          let baseAnnoyance = state.annoyance;
          if (
            state.lastDisturbAt > 0 &&
            now - state.lastDisturbAt > ANNOYANCE_DECAY_DELAY_MS &&
            baseAnnoyance > 0
          ) {
            const decaySecs =
              (now - state.lastDisturbAt - ANNOYANCE_DECAY_DELAY_MS) / 1000;
            baseAnnoyance = Math.max(
              0,
              baseAnnoyance - decaySecs * ANNOYANCE_DECAY_PER_SEC
            );
          }

          const calHit = hit as Partial<CalibratedTouchHit>;
          const zoneId: TouchZoneId =
            calHit.zoneId ??
            (hit.zone === "head_top"
              ? "head"
              : hit.zone === "face_eyes"
              ? "forehead"
              : hit.zone === "face_cheek"
              ? "face"
              : hit.zone === "ear_neck"
              ? "ear"
              : hit.zone === "tie_collar"
              ? "collar_tie"
              : hit.zone === "shoulder_arm"
              ? "shoulder"
              : hit.zone === "chest"
              ? "chest"
              : "hips");

          const isHeadpatRub = Boolean(hit.isHeadpat && zoneId === "head");
          const prevZoneCount = state.zoneTouchCounts[zoneId] ?? 0;
          const nextZoneCount = prevZoneCount + 1;
          const nextZoneCounts = {
            ...state.zoneTouchCounts,
            [zoneId]: nextZoneCount,
          };

          const inColdShoulder =
            state.silentCooldownUntil > now &&
            computeAngerStage(baseAnnoyance, patience) >= 3;
          const dirSign = hit.uvPoint.u < 0.5 ? 1 : -1;

          // Cold-shoulder mode: headpat still soothes! Otherwise brief cold bubble every ~4s without audio spam
          if (inColdShoulder && !isHeadpatRub) {
            const nextAnnoyance = Math.min(100, Math.max(95, baseAnnoyance + 2));
            const canShowColdLine =
              now - state.lastColdShoulderReplyAt >=
              COLD_SHOULDER_BUBBLE_INTERVAL_MS;
            if (canShowColdLine) {
              const coldFallback =
                pickTouchMoodReaction("cold") ?? pickColdShoulderReaction();
              set((s) => ({
                annoyance: nextAnnoyance,
                angerStage: 3,
                lastDisturbAt: now,
                lastColdShoulderReplyAt: now,
                lastTouchedZone: zoneId,
                lastZoneTouchCount: nextZoneCount,
                zoneTouchCounts: nextZoneCounts,
                emotion: "angry",
                gesture: "warn",
                pose: "side",
                visualPoseOverride: s.manualPoseLocked
                  ? s.visualPoseOverride
                  : "side",
                speechTone: "stern",
                activeKineticGesture: {
                  seq: (s.activeKineticGesture?.seq ?? 0) + 1,
                  id: "turn_away_dismiss",
                  directionSign: dirSign,
                },
                gestureSeq: s.gestureSeq + 1,
              }));
              void requestAiTouchBrain({
                zoneId,
                mode: "cold",
                isHeadpat: false,
                isRapidSpam: false,
                angerStage: 3,
                zoneTouchCount: nextZoneCount,
                personaTone: state.personaTone,
                bondLevel: state.bondLevel,
                moduleTitle: options.context?.moduleTitle,
                activeMode: options.context?.activeMode,
                recentReplies: get().recentReplies.slice(-10),
              }).then(({ seq, data, aborted }) => {
                if (aborted || seq !== touchAiRequestSeq) return;
                const finalReply = data?.reply || coldFallback.reply;
                set((s) => ({
                  currentBubble: finalReply,
                  bubbleVisible: true,
                  emotion: data?.emotion ?? "angry",
                  gesture: data?.gesture ?? "warn",
                  pose: data?.pose ?? "side",
                  visualPoseOverride: s.manualPoseLocked
                    ? s.visualPoseOverride
                    : data?.visualPose ?? "side",
                  gazeHint: data?.gazeHint ?? s.gazeHint,
                  speechTone: data?.speechTone ?? "stern",
                  recentReplies: [...s.recentReplies.slice(-9), finalReply],
                }));
                scheduleBubbleAutoHide(4200);
              });
            } else {
              set((s) => ({
                annoyance: nextAnnoyance,
                angerStage: 3,
                lastDisturbAt: now,
                lastTouchedZone: zoneId,
                lastZoneTouchCount: nextZoneCount,
                zoneTouchCounts: nextZoneCounts,
                activeKineticGesture: {
                  seq: (s.activeKineticGesture?.seq ?? 0) + 1,
                  id: "turn_away_dismiss",
                  directionSign: dirSign,
                },
              }));
            }
            return {
              angerStage: 3,
              inColdShoulder: true,
              reachedPeakAnger: false,
            };
          }

          // High-patience annoyance calculation (relaxed default: stage 0: 0-39, stage 1: 40-69, stage 2: 70-94, stage 3: 95-100)
          const timeSinceLastTouch =
            state.lastDisturbAt > 0 ? now - state.lastDisturbAt : 9999;
          const isRapidSpam =
            !isHeadpatRub && timeSinceLastTouch < RAPID_SPAM_THRESHOLD_MS;
          const delta = computeTouchAnnoyanceDelta(zoneId, {
            isHeadpat: isHeadpatRub,
            isRapidSpam,
            patience,
          });

          const nextAnnoyance = Math.max(0, Math.min(100, baseAnnoyance + delta));
          const prevStage = computeAngerStage(baseAnnoyance, patience);
          const nextStage = computeAngerStage(nextAnnoyance, patience);
          const reachedPeakAnger = nextStage === 3 && prevStage < 3;
          const nextCooldownUntil = reachedPeakAnger
            ? now + COLD_SHOULDER_DURATION_MS
            : nextStage < 3
            ? 0
            : state.silentCooldownUntil;

          registerTouchInWindow(now);

          // Stage 3 (95-100): ONLY after sustained heavy spam -> live AI brain stern reaction (offline fallback: marah_yap)
          if (reachedPeakAnger) {
            const script = pickMarahYapScript({ zoneId, isRapidSpam });
            clearReturnToIdleTimer();
            set((s) => ({
              annoyance: nextAnnoyance,
              angerStage: 3,
              lastDisturbAt: now,
              silentCooldownUntil: nextCooldownUntil,
              lastColdShoulderReplyAt: now,
              lastTouchedZone: zoneId,
              lastZoneTouchCount: nextZoneCount,
              zoneTouchCounts: nextZoneCounts,
              emotion: "angry",
              gesture: "warn",
              pose: "pout",
              visualPoseOverride: s.manualPoseLocked
                ? s.visualPoseOverride
                : "angry",
              speechTone: "stern",
              activeKineticGesture: {
                seq: (s.activeKineticGesture?.seq ?? 0) + 1,
                id: "cold_glare_lock",
                directionSign: dirSign,
              },
              gestureSeq: s.gestureSeq + 1,
            }));

            const shouldSpeak = options.speak ?? true;
            void requestAiTouchBrain({
              zoneId,
              mode: "peak_anger",
              isHeadpat: false,
              isRapidSpam,
              angerStage: 3,
              zoneTouchCount: nextZoneCount,
              personaTone: state.personaTone,
              bondLevel: state.bondLevel,
              moduleTitle: options.context?.moduleTitle,
              activeMode: options.context?.activeMode,
              recentReplies: get().recentReplies.slice(-10),
            }).then(({ seq, data, aborted }) => {
              if (aborted || seq !== touchAiRequestSeq) return;
              if (data) {
                set((s) => ({
                  currentBubble: data.reply,
                  bubbleVisible: true,
                  emotion: data.emotion,
                  gesture: data.gesture,
                  pose: data.pose,
                  visualPoseOverride: s.manualPoseLocked
                    ? s.visualPoseOverride
                    : data.visualPose,
                  gazeHint: data.gazeHint,
                  speechTone: data.speechTone,
                  recentReplies: [...s.recentReplies.slice(-9), data.reply],
                }));
                if (
                  shouldSpeak &&
                  normalizeVoiceSource(get().voiceSource) !== "mute" &&
                  !get().isPodcastPlaying
                ) {
                  void get().speakText(data.reply, data.speechTone, {
                    priority: 3,
                    category: "touch_peak_anger",
                  });
                } else {
                  scheduleReturnToIdle(3200);
                  scheduleBubbleAutoHide(5500);
                }
              } else {
                set((s) => ({
                  currentBubble: script.segments[0]?.text ?? script.reply,
                  bubbleVisible: true,
                  recentReplies: [...s.recentReplies.slice(-9), script.reply],
                }));
                if (shouldSpeak && !get().isPodcastPlaying) {
                  void get().speakSegments(script.segments, "explain", 0);
                } else {
                  scheduleReturnToIdle(2600);
                  scheduleBubbleAutoHide(5500);
                }
              }
            });

            return {
              angerStage: 3,
              inColdShoulder: false,
              reachedPeakAnger: true,
            };
          }

          // Stage 0 / 1 / 2 -> Dedicated 12-zone cute, flirty, teasing, or cute-pout reaction!
          const picked = pickZoneTouchReaction({
            zoneId,
            isHeadpat: isHeadpatRub,
            angerStage: nextStage,
            zoneTouchCount: nextZoneCount,
            ctx: {
              ...options.context,
              personaTone: state.personaTone,
            },
          });

          const tone = normalizeSpeechTone(picked.speechTone);
          const shouldSpeak = options.speak ?? true;
          const touchVisualPose: VisualPoseId =
            picked.visualPose ?? (nextStage === 2 ? "pout" : "shy");
          const touchKineticId: KineticGestureId = picked.kineticGesture;

          // Short throttle on voice/bubble spam (420ms), while ALWAYS persisting annoyance, zoneCount & recoil
          const lastBubbleAt = cooldownMap.get("zone_touch_bubble") ?? 0;
          const shouldEmitBubble =
            nextStage !== prevStage || now - lastBubbleAt >= 420;
          if (shouldEmitBubble) {
            cooldownMap.set("zone_touch_bubble", now);
          }

          if (isAudioBusy && currentSpeechPriority > 1) {
            set((s) => ({
              annoyance: nextAnnoyance,
              angerStage: nextStage,
              lastDisturbAt: now,
              silentCooldownUntil: nextCooldownUntil,
              lastTouchedZone: zoneId,
              lastZoneTouchCount: nextZoneCount,
              zoneTouchCounts: nextZoneCounts,
              pose: picked.pose,
              gesture: picked.gesture,
              emotion: picked.emotion,
              visualPoseOverride: s.manualPoseLocked
                ? s.visualPoseOverride
                : touchVisualPose,
              activeKineticGesture: {
                seq: (s.activeKineticGesture?.seq ?? 0) + 1,
                id: touchKineticId,
                directionSign: dirSign,
              },
              gestureSeq: s.gestureSeq + 1,
            }));
            return {
              angerStage: nextStage,
              inColdShoulder: false,
              reachedPeakAnger: false,
            };
          }

          clearReturnToIdleTimer();
          // 0ms immediate physical/facial recoil reaction on touch (zero lag!)
          set((s) => ({
            annoyance: nextAnnoyance,
            angerStage: nextStage,
            lastDisturbAt: now,
            silentCooldownUntil: nextCooldownUntil,
            lastTouchedZone: zoneId,
            lastZoneTouchCount: nextZoneCount,
            zoneTouchCounts: nextZoneCounts,
            emotion: picked.emotion,
            gesture: picked.gesture,
            pose: picked.pose,
            visualPoseOverride: s.manualPoseLocked
              ? s.visualPoseOverride
              : touchVisualPose,
            speechTone: tone,
            activeKineticGesture: {
              seq: (s.activeKineticGesture?.seq ?? 0) + 1,
              id: touchKineticId,
              directionSign: dirSign,
            },
            gestureSeq: s.gestureSeq + 1,
          }));

          if (shouldEmitBubble) {
            // Live AI Brain Touch Reaction (non-template, spontaneous, aware of zone, mood & recent replies!)
            void requestAiTouchBrain({
              zoneId,
              mode: "normal",
              isHeadpat: isHeadpatRub,
              isRapidSpam,
              angerStage: nextStage,
              zoneTouchCount: nextZoneCount,
              personaTone: state.personaTone,
              bondLevel: state.bondLevel,
              moduleTitle: options.context?.moduleTitle,
              activeMode: options.context?.activeMode,
              recentReplies: get().recentReplies.slice(-10),
            }).then(({ seq, data, aborted }) => {
              if (aborted || seq !== touchAiRequestSeq) return;
              const finalReply = data?.reply || picked.reply;
              const finalTone = data?.speechTone ?? tone;
              const finalEmotion = data?.emotion ?? picked.emotion;
              const finalGesture = data?.gesture ?? picked.gesture;
              const finalPose = data?.pose ?? picked.pose;
              const finalVisual = data?.visualPose ?? touchVisualPose;
              const finalGaze = data?.gazeHint;

              set((s) => ({
                currentBubble: finalReply,
                bubbleVisible: true,
                recentReplies: [...s.recentReplies.slice(-9), finalReply],
                emotion: finalEmotion,
                gesture: finalGesture,
                pose: finalPose,
                visualPoseOverride: s.manualPoseLocked
                  ? s.visualPoseOverride
                  : finalVisual,
                ...(finalGaze ? { gazeHint: finalGaze } : {}),
                speechTone: finalTone,
              }));

              const cur = get();
              if (
                shouldSpeak &&
                normalizeVoiceSource(cur.voiceSource) !== "mute" &&
                !cur.isPodcastPlaying
              ) {
                void cur.speakText(finalReply, finalTone, {
                  priority: 1,
                  category: `touch_${zoneId}`,
                });
              } else {
                scheduleReturnToIdle(3200);
                scheduleBubbleAutoHide(5200);
              }
            });
          } else {
            scheduleReturnToIdle(3200);
          }

          return {
            angerStage: nextStage,
            inColdShoulder: false,
            reachedPeakAnger: false,
          };
        },

        triggerReaction: async (trigger, context = {}, options = {}) => {
          const state = get();
          if (!state.enabled) return;

          // Never interrupt or bleed background/study voice triggers into an active phone call
          if (state.voiceCallActive && getNumericPriorityForTrigger(trigger) < 6) {
            return;
          }

          // Never interrupt or collide with active speech, Kuliah Mini, voice call, or AI thinking on ambient idle/observe triggers
          if (
            (trigger === "idle" || trigger === "mode_observe") &&
            (isAudioBusy ||
              state.isAudioPlaying ||
              state.isSpeaking ||
              state.isThinking ||
              state.isTurnActive ||
              state.voiceCallActive ||
              Boolean(state.yapPlayback?.active))
          ) {
            return;
          }

          // Update wrong streak counter for salah pertama vs salah beruntun
          if (trigger === "quiz_wrong") {
            consecutiveWrongCount += 1;
          } else if (
            trigger === "quiz_correct" ||
            trigger === "quiz_combo" ||
            trigger === "revenge_clear"
          ) {
            consecutiveWrongCount = 0;
          }

          const now = Date.now();
          const cooldown = COOLDOWN_BY_TRIGGER[trigger] ?? 4_000;
          const lastRun = cooldownMap.get(trigger) ?? 0;
          if (!options.force && now - lastRun < cooldown) return;
          cooldownMap.set(trigger, now);

          const enrichedCtx: CompanionTriggerContext = {
            ...context,
            bondLevel: context.bondLevel ?? get().bondLevel,
            angerStage: context.angerStage ?? get().angerStage,
            personaTone: context.personaTone ?? get().personaTone,
            wrongStreak:
              trigger === "quiz_wrong"
                ? context.wrongStreak ?? consecutiveWrongCount
                : context.wrongStreak,
            touchCount:
              trigger === "touch"
                ? context.touchCount ?? registerTouchInWindow(now)
                : context.touchCount,
          };

          const priorityNum = getNumericPriorityForTrigger(trigger);

          const applyPayload = (res: MakimaCompanionResponse) => {
            const tone = normalizeSpeechTone(res.speechTone);
            const pose = res.pose ?? mapGestureToPose(res.gesture, res.emotion);
            const resolvedVisualPose = res.visualPose ?? null;
            const shouldSpeak =
              options.speak ??
              (trigger !== "home_greet" && trigger !== "mode_observe");

            // Anti-cut-off: if speaking and incoming reaction does not preempt, enqueue BOTH bubble + speech!
            const shouldPreempt =
              priorityNum >= 6 ||
              (priorityNum >= 5 && currentSpeechPriority <= 2);

            if (isAudioBusy && !shouldPreempt) {
              if (shouldSpeak && priorityNum >= 1) {
                enqueueSpeechItem({
                  text: normalizeForSpeech(res.reply),
                  tone,
                  priority: priorityNum,
                  category: trigger,
                  createdAt: Date.now(),
                  bubbleUpdate: {
                    reply: res.reply,
                    emotion: res.emotion,
                    gesture: res.gesture,
                    pose,
                    visualPose: resolvedVisualPose,
                    speechTone: tone,
                  },
                });
              }
              return;
            }

            clearReturnToIdleTimer();
            const autoKinetic = resolveGestureForEvent(trigger);
            set((s) => ({
              currentBubble: res.reply,
              bubbleVisible: true,
              emotion: normalizeCompanionEmotion(res.emotion),
              gesture: res.gesture,
              pose,
              gazeHint: normalizeGazeHint(res.gazeHint),
              visualPoseOverride: s.manualPoseLocked
                ? s.visualPoseOverride
                : resolvedVisualPose,
              speechTone: tone,
              activeKineticGesture: {
                seq: (s.activeKineticGesture?.seq ?? 0) + 1,
                id: autoKinetic,
              },
              gestureSeq: s.gestureSeq + 1,
              recentReplies: [...s.recentReplies.slice(-5), res.reply],
            }));

            if (
              shouldSpeak &&
              normalizeVoiceSource(get().voiceSource) !== "mute" &&
              !get().isPodcastPlaying
            ) {
              void get().speakText(res.reply, tone, {
                priority: priorityNum,
                category: trigger,
              });
            } else {
              scheduleReturnToIdle(3600);
              scheduleBubbleAutoHide(6500);
            }
          };

          if (options.useAi) {
            try {
              const res = await fetch("/api/ai/companion", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                signal:
                  typeof AbortSignal !== "undefined" &&
                  typeof AbortSignal.timeout === "function"
                    ? AbortSignal.timeout(34_000)
                    : undefined,
                body: JSON.stringify({
                  trigger,
                  personaTone: get().personaTone,
                  context: enrichedCtx,
                  recentReplies: get().recentReplies.slice(-4),
                }),
              });
              if (res.ok) {
                const data = (await res.json()) as MakimaCompanionResponse;
                if (data.reply) {
                  applyPayload(data);
                  return;
                }
              }
            } catch {
              // Fall back to rich anti-repeat Makima reaction bank
            }
          }

          const offline = buildOfflineMakimaReply(trigger, enrichedCtx);
          applyPayload(offline);
        },

        sendChat: async (userText, context = {}, options = {}) => {
          markAiAssistanceUsed("makima_chat");
          const attachment = options.attachment;
          const trimmed =
            userText.trim() ||
            (attachment
              ? `Tolong jelaskan isi materi dari file "${attachment.name}" secara runtut seperti guru profesional.`
              : "");
          if (!trimmed) return;

          const cheatHit = detectCheatAttempt(trimmed, {
            activeMode: context.activeMode,
            visibleHeading: context.screenSnapshot?.visibleHeading,
            visibleExcerpt: context.screenSnapshot?.visibleExcerpt,
          });
          if (cheatHit) {
            const nowMs = Date.now();
            set((state) => ({
              lastCheatAlert: { ...cheatHit, detectedAt: nowMs },
              isThinking: false,
              emotion: "angry",
              visualPoseOverride: "annoyed",
              pose: "pout",
              gesture: "pout_shake",
              speechTone: "stern",
              currentBubble: cheatHit.makimaRefusal,
              messages: [
                ...state.messages.slice(-40),
                {
                  id: `u_${nowMs}`,
                  role: "user",
                  content: trimmed,
                  createdAt: nowMs,
                },
                {
                  id: `a_${nowMs + 1}`,
                  role: "assistant",
                  content: cheatHit.makimaRefusal,
                  createdAt: nowMs + 1,
                  speechTone: "stern",
                },
              ],
            }));
            void get().speakText(cheatHit.makimaRefusal, "stern", {
              priority: "critical",
            });
            return;
          }
          if (get().isThinking) {
            if (!options.voiceCall) return;
            // In live 2-way voice call, a new spoken turn preempts any stalled/in-flight turn cleanly!
            abortActiveChatStreamInternal();
            stopAllPlaybackInternal(true);
            set({ isThinking: false, isSpeaking: false, isAudioPlaying: false });
          }

          const effectiveTeacherMode = Boolean(options.teacherMode || attachment);
          const nowMs = Date.now();
          const userMsg: CompanionChatMessage = {
            id: `mk_u_${nowMs}_${Math.random().toString(36).slice(2, 5)}`,
            role: "user",
            content: trimmed,
            attachmentName: attachment?.name,
            attachmentKind: attachment?.kind,
            attachmentPageInfo: attachment?.pageInfo,
            teacherMode: effectiveTeacherMode,
            createdAt: nowMs,
          };
          const assistantId = `mk_a_${nowMs}_${Math.random().toString(36).slice(2, 5)}`;

          const myTurnSeq = ++turnSequence;
          set({ isTurnActive: true });

          // Natural Apology Detection: melts Makima's anger with a spontaneous AI Brain forgiveness line!
          const currentState = get();
          if (
            (currentState.annoyance >= 20 || currentState.angerStage >= 1) &&
            APOLOGY_REGEX.test(trimmed)
          ) {
            set({ isThinking: true });
            const VALID_TOUCH_ZONES = new Set<TouchZoneId>([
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
            ]);
            const safeZoneId: TouchZoneId = VALID_TOUCH_ZONES.has(
              currentState.lastTouchedZone as TouchZoneId
            )
              ? (currentState.lastTouchedZone as TouchZoneId)
              : "head";
            const forgiveFallback =
              pickTouchMoodReaction("berdamai") ?? pickForgiveReaction();
            const aiForgive = await requestAiTouchBrain({
              zoneId: safeZoneId,
              mode: "forgive",
              angerStage: 0,
              zoneTouchCount: 1,
              personaTone: currentState.personaTone,
              bondLevel: currentState.bondLevel,
              moduleTitle: context.moduleTitle?.slice(0, 180),
              activeMode: context.activeMode?.slice(0, 60),
              userApologyText: trimmed.slice(0, 280),
              recentReplies: currentState.recentReplies
                .slice(-10)
                .map((r) => r.slice(0, 300)),
            });
            const forgive = aiForgive.data
              ? {
                  reply: aiForgive.data.reply,
                  emotion: aiForgive.data.emotion,
                  gesture: aiForgive.data.gesture,
                  pose: aiForgive.data.pose,
                  visualPose: aiForgive.data.visualPose,
                  speechTone: aiForgive.data.speechTone,
                }
              : forgiveFallback;
            const assistantMsg: CompanionChatMessage = {
              id: assistantId,
              role: "assistant",
              content: forgive.reply,
              emotion: forgive.emotion,
              gesture: forgive.gesture,
              pose: forgive.pose,
              speechTone: forgive.speechTone,
              createdAt: Date.now(),
            };
            clearReturnToIdleTimer();
            set((s) => {
              const nextMsgs = [...s.messages.slice(-16), userMsg, assistantMsg];
              const synced = syncActiveChatTabMessages(
                s.chatTabs,
                s.activeChatTabId,
                nextMsgs
              );
              return {
                annoyance: 0,
                angerStage: 0,
                silentCooldownUntil: 0,
                lastColdShoulderReplyAt: 0,
                messages: nextMsgs,
                ...synced,
                isThinking: false,
                currentBubble: forgive.reply,
                bubbleVisible: true,
                emotion: forgive.emotion,
                gesture: forgive.gesture,
                pose: forgive.pose,
                visualPoseOverride: s.manualPoseLocked
                  ? s.visualPoseOverride
                  : forgive.visualPose ?? "smile",
                speechTone: forgive.speechTone,
                activeKineticGesture: {
                  seq: (s.activeKineticGesture?.seq ?? 0) + 1,
                  id: "warm_tilt",
                },
                gestureSeq: s.gestureSeq + 1,
                recentReplies: [...s.recentReplies.slice(-9), forgive.reply],
              };
            });
            try {
              if (
                get().enabled &&
                !get().isPodcastPlaying &&
                normalizeVoiceSource(get().voiceSource) !== "mute"
              ) {
                await get().speakText(forgive.reply, forgive.speechTone, {
                  priority: 6,
                  category: "forgive_chat",
                  suppressPendingDrain: true,
                });
              } else {
                scheduleReturnToIdle(3200);
                scheduleBubbleAutoHide(5500);
              }
            } finally {
              if (myTurnSeq === turnSequence) {
                set({ isTurnActive: false });
              }
              options.onSpeechDone?.();
            }
            return;
          }

          const scheduleAgentActivityDismiss = (delayMs = 4600) => {
            if (typeof window === "undefined") return;
            if (liveAgentDismissTimer !== null) {
              window.clearTimeout(liveAgentDismissTimer);
            }
            liveAgentDismissTimer = window.setTimeout(() => {
              liveAgentDismissTimer = null;
              const current = get().liveAgentActivity;
              if (current.every((item) => item.status !== "running")) {
                set({ liveAgentActivity: [] });
              }
            }, delayMs);
          };

          const runRealtimeActions = async (
            actions: AgentAction[],
            executedSigs?: Set<string>
          ): Promise<AgentActionReceipt[]> => {
            const unique: AgentAction[] = [];
            for (const act of actions) {
              const sig = agentActionSignature(act);
              if (executedSigs?.has(sig)) continue;
              executedSigs?.add(sig);
              unique.push(act);
            }
            if (unique.length === 0) return [];
            if (liveAgentDismissTimer !== null && typeof window !== "undefined") {
              window.clearTimeout(liveAgentDismissTimer);
              liveAgentDismissTimer = null;
            }
            const receipts = await executeAgentActionSequence(unique, {
              activeMode: context.activeMode,
              userMessage: trimmed,
              onStepStart: (stepId, _act, label) => {
                set((s) => ({
                  liveAgentActivity: [
                    ...s.liveAgentActivity.slice(-4),
                    {
                      id: stepId,
                      label,
                      status: "running",
                      updatedAt: Date.now(),
                    },
                  ],
                }));
              },
              onStepDone: (stepId, receipt) => {
                set((s) => ({
                  liveAgentActivity: s.liveAgentActivity.map((item) =>
                    item.id === stepId
                      ? {
                          ...item,
                          label: receipt.label,
                          detail: receipt.detail,
                          status: receipt.ok ? "done" : "error",
                          followUpTarget: receipt.followUpTarget,
                          updatedAt: Date.now(),
                        }
                      : item
                  ),
                }));
              },
            });
            scheduleAgentActivityDismiss(4600);
            return receipts;
          };

          const nextMessages = [...get().messages.slice(-24), userMsg];
          const directUserAction = detectDirectUserAgentAction(trimmed);
          const needsHeavyAgent = needsHeavyStructuredAgent(trimmed);
          const wantsFastRealtimeAgent =
            Boolean(directUserAction) ||
            (hasAppAgentIntent(trimmed) && !needsHeavyAgent);
          const useStructuredEndpoint =
            Boolean(attachment) ||
            needsHeavyAgent ||
            (options.forceMode === "explain" || options.forceMode === "deep_yap") ||
            (effectiveTeacherMode && !wantsFastRealtimeAgent);

          const replyMode: CompanionReplyMode =
            options.forceMode ??
            (wantsFastRealtimeAgent && !attachment && !needsHeavyAgent
              ? "chat"
              : effectiveTeacherMode
              ? get().replyDepthPreference === "ringkas"
                ? "explain"
                : "deep_yap"
              : needsHeavyAgent
              ? "explain"
              : options.voiceCall
              ? "chat"
              : detectCompanionReplyMode(
                  trimmed,
                  get().replyDepthPreference,
                  context.activeMode
                ));

          const liveScreen =
            context.screenSnapshot ??
            captureLiveScreenContext(
              context.activeMode || context.moduleTitle || "AlbetLearn.ai"
            );

          const misbehaviorDetected = !attachment
            ? detectBadBehaviorTease(trimmed)
            : null;
          const empathyCue = misbehaviorDetected
            ? misbehaviorDetected.cue
            : inferHumanEmotionCue(trimmed, {
                voiceCall: options.voiceCall,
              });

          set((s) => {
            const synced = syncActiveChatTabMessages(
              s.chatTabs,
              s.activeChatTabId,
              nextMessages
            );
            return {
              messages: nextMessages,
              ...synced,
              isThinking: true,
              gesture: empathyCue.gesture,
              emotion: empathyCue.emotion,
              pose: empathyCue.pose,
              gazeHint: empathyCue.gazeHint,
              visualPoseOverride: s.manualPoseLocked
                ? s.visualPoseOverride
                : replyMode === "deep_yap"
                ? "think"
                : empathyCue.visualPose,
              gestureSeq: s.gestureSeq + 1,
            };
          });

          cancelYapLoopInternal();
          stopAllPlaybackInternal(true);
          set({ yapPlayback: null });

          let hydratedNodes = context.moduleNodes;
          if (
            (!hydratedNodes || hydratedNodes.length === 0) &&
            context.moduleTitle
          ) {
            try {
              const matchedMod = await db.modules
                .where("title")
                .equals(context.moduleTitle)
                .first();
              if (matchedMod) {
                const modNodes = await db.nodes
                  .where("moduleId")
                  .equals(matchedMod.id)
                  .toArray();
                hydratedNodes = modNodes.slice(0, 10).map((n) => ({
                  title: n.title,
                  summary: (n.microLesson || n.summary || n.title).slice(0, 260),
                  masteryPct: Math.round((n.masteryScore ?? 0) * 100),
                  hasMisconception: Boolean(n.hasMisconception),
                }));
              }
            } catch {
              // Ignore IndexedDB hydration hiccups
            }
          }

          const chatContextWithState: CompanionTriggerContext = {
            ...context,
            moduleNodes: hydratedNodes,
            screenSnapshot: liveScreen,
            bondLevel: context.bondLevel ?? get().bondLevel,
            angerStage: context.angerStage ?? get().angerStage,
            personaTone: get().personaTone,
          };

          // Structured Explanation / Teacher Mode / File Upload / Heavy Content Agent Path via /api/ai/companion
          if (
            useStructuredEndpoint ||
            replyMode === "explain" ||
            replyMode === "deep_yap"
          ) {
            isStreamDraining = true;
            try {
              const res = await fetch("/api/ai/companion", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                signal:
                  typeof AbortSignal !== "undefined" &&
                  typeof AbortSignal.timeout === "function"
                    ? AbortSignal.timeout(attachment ? 44_000 : 38_000)
                    : undefined,
                body: JSON.stringify({
                  trigger: "chat",
                  message: trimmed.slice(0, 2000),
                  preferredDepth: get().replyDepthPreference,
                  personaTone: get().personaTone,
                  teacherMode: effectiveTeacherMode,
                  attachment,
                  replyModeOverride: replyMode,
                  context: {
                    ...chatContextWithState,
                    moduleSummary: chatContextWithState.moduleSummary?.slice(0, 3000),
                    moduleNodes: chatContextWithState.moduleNodes?.slice(0, 18),
                  },
                  recentReplies: get()
                    .recentReplies.slice(-4)
                    .map((r) => r.slice(0, 300)),
                  history: nextMessages
                    .slice(0, -1)
                    .slice(-12)
                    .map((m) => ({
                      role: m.role,
                      content: m.content.slice(0, 1200),
                    })),
                }),
              });

              let payload: MakimaCompanionResponse;
              if (res.ok) {
                const data = (await res.json()) as MakimaCompanionResponse;
                payload = data?.reply
                  ? data
                  : buildOfflineDeepYapReply(trimmed, context, replyMode);
              } else {
                payload = buildOfflineDeepYapReply(trimmed, context, replyMode);
              }

              // Execute AI Agent Actions returned by LLM (or direct user command fallback) with live HUD
              const actionsToRun: AgentAction[] =
                Array.isArray(payload.actions) && payload.actions.length > 0
                  ? payload.actions
                  : directUserAction
                  ? [directUserAction]
                  : [];

              const receipts = await runRealtimeActions(actionsToRun.slice(0, 5));

              const finalMode = payload.mode ?? replyMode;
              const finalSegments =
                Array.isArray(payload.segments) && payload.segments.length > 0
                  ? payload.segments
                  : buildSegmentsFromText(payload.reply, {
                      mode: finalMode,
                      defaultPose: payload.visualPose ?? "encourage",
                      defaultTone: payload.speechTone ?? "calm",
                    });
              const followUps =
                Array.isArray(payload.followUpPrompts) &&
                payload.followUpPrompts.length > 0
                  ? payload.followUpPrompts
                  : [
                      "Buatkan 3 flashcard dari penjelasan ini",
                      "Beri contoh soal & pembahasannya",
                      "Simpan rangkuman ini ke Catatan",
                    ];

              const assistantMsg: CompanionChatMessage = {
                id: assistantId,
                role: "assistant",
                content: payload.reply,
                mode: finalMode,
                teacherMode: effectiveTeacherMode,
                agentReceipts: receipts.length > 0 ? receipts : undefined,
                segments: finalSegments,
                followUpPrompts: followUps,
                emotion: payload.emotion,
                gesture: payload.gesture,
                pose: payload.pose,
                speechTone: payload.speechTone,
                createdAt: Date.now(),
              };

              set((s) => {
                const nextMsgs = [...s.messages.slice(-17), assistantMsg];
                const synced = syncActiveChatTabMessages(
                  s.chatTabs,
                  s.activeChatTabId,
                  nextMsgs
                );
                return {
                  messages: nextMsgs,
                  ...synced,
                  isThinking: false,
                  currentBubble: finalSegments[0]?.text ?? payload.reply,
                  bubbleVisible: true,
                  emotion: payload.emotion,
                  gesture: payload.gesture,
                  pose: payload.pose,
                  visualPoseOverride: s.manualPoseLocked
                    ? s.visualPoseOverride
                    : finalSegments[0]?.pose ?? payload.visualPose ?? "encourage",
                  speechTone: payload.speechTone,
                  gestureSeq: s.gestureSeq + 1,
                  recentReplies: [
                    ...s.recentReplies.slice(-5),
                    payload.reply.slice(0, 180),
                  ],
                };
              });

              if (
                myTurnSeq === turnSequence &&
                finalSegments.length > 0 &&
                (get().autoSpeakExplanations || Boolean(options.voiceCall))
              ) {
                await get().speakSegments(finalSegments, finalMode, 0);
              }
            } catch {
              const offlineReceipts = directUserAction
                ? await runRealtimeActions([directUserAction])
                : [];
              const fallback = buildOfflineDeepYapReply(
                trimmed,
                chatContextWithState,
                replyMode
              );
              const segs =
                fallback.segments ??
                buildSegmentsFromText(fallback.reply, { mode: replyMode });
              const assistantMsg: CompanionChatMessage = {
                id: assistantId,
                role: "assistant",
                content: fallback.reply,
                mode: replyMode,
                agentReceipts:
                  offlineReceipts.length > 0 ? offlineReceipts : undefined,
                segments: segs,
                followUpPrompts: fallback.followUpPrompts,
                emotion: fallback.emotion,
                gesture: fallback.gesture,
                pose: fallback.pose,
                speechTone: fallback.speechTone,
                createdAt: Date.now(),
              };
              set((s) => {
                const nextMsgs = [...s.messages.slice(-17), assistantMsg];
                const synced = syncActiveChatTabMessages(
                  s.chatTabs,
                  s.activeChatTabId,
                  nextMsgs
                );
                return {
                  messages: nextMsgs,
                  ...synced,
                  isThinking: false,
                  currentBubble: segs[0]?.text ?? fallback.reply,
                  bubbleVisible: true,
                  emotion: fallback.emotion,
                  gesture: fallback.gesture,
                  pose: fallback.pose,
                  visualPoseOverride: s.manualPoseLocked
                    ? s.visualPoseOverride
                    : segs[0]?.pose ?? "encourage",
                  speechTone: fallback.speechTone,
                  gestureSeq: s.gestureSeq + 1,
                };
              });
              if (
                myTurnSeq === turnSequence &&
                segs.length > 0 &&
                (get().autoSpeakExplanations || Boolean(options.voiceCall))
              ) {
                await get().speakSegments(segs, replyMode, 0);
              }
            } finally {
              isStreamDraining = false;
              if (myTurnSeq === turnSequence) {
                set({ isTurnActive: false });
              }
              options.onSpeechDone?.();
            }
            return;
          }

          isStreamDraining = true;

          const parseMetaHeader = (
            line: string
          ): {
            pose: PoseKey;
            gesture: GestureType;
            emotion: EmotionType;
            speechTone: SpeechTone;
            visualPose: VisualPoseId | null;
            gazeHint: GazeHint;
          } | null => {
            const m = line.match(
              /^\[META:([a-z_]+)\|([a-z_]+)\|([a-z_]+)\|([a-z_]+)(?:\|([a-z_]+))?(?:\|([a-z_]+))?\]/i
            );
            if (!m) return null;
            const validPoses: PoseKey[] = [
              "idle",
              "pout",
              "shy",
              "encourage",
              "side",
              "close",
            ];
            const validVisualPoses: VisualPoseId[] = [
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
            const p = validPoses.includes(m[1] as PoseKey)
              ? (m[1] as PoseKey)
              : "shy";
            const g = m[2] as GestureType;
            const e = normalizeCompanionEmotion(m[3]);
            const t = normalizeSpeechTone(m[4]);
            const vp =
              m[5] && validVisualPoses.includes(m[5] as VisualPoseId)
                ? (m[5] as VisualPoseId)
                : null;
            const gh = normalizeGazeHint(m[6]);
            return {
              pose: p,
              gesture: g,
              emotion: e,
              speechTone: t,
              visualPose: vp,
              gazeHint: gh,
            };
          };

          const executedActionSigs = new Set<string>();
          const streamReceipts: AgentActionReceipt[] = [];
          const directBatchActions = detectDirectUserAgentActions(trimmed);
          const executedDirectTypes = new Set<AgentAction["type"]>();

          // Instant 0ms autopilot execution for single OR multi-step user commands!
          if (directBatchActions.length > 0) {
            for (const act of directBatchActions) {
              executedDirectTypes.add(act.type);
            }
            const instantReceipts = await runRealtimeActions(
              directBatchActions,
              executedActionSigs
            );
            streamReceipts.push(...instantReceipts);
          }

          abortActiveChatStreamInternal();
          const streamCtrl = new AbortController();
          activeChatStreamAbort = streamCtrl;
          const streamTimeoutId =
            typeof window !== "undefined"
              ? window.setTimeout(() => streamCtrl.abort(), 24_000)
              : null;

          try {
            const res = await fetch("/api/ai/companion/stream", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal: streamCtrl.signal,
              body: JSON.stringify({
                message: trimmed.slice(0, 3400),
                voiceCall: Boolean(options.voiceCall),
                personaTone: get().personaTone,
                context: {
                  ...chatContextWithState,
                  moduleTitle: chatContextWithState.moduleTitle?.slice(0, 240),
                  currentNodeTitle: chatContextWithState.currentNodeTitle?.slice(0, 240),
                  moduleSummary: chatContextWithState.moduleSummary?.slice(0, 3000),
                  moduleNodes: chatContextWithState.moduleNodes?.slice(0, 18),
                },
                recentReplies: get()
                  .recentReplies.slice(-4)
                  .map((r) => r.slice(0, 300)),
                history: nextMessages.slice(0, -1).slice(-10).map((m) => ({
                  role: m.role,
                  content: m.content.slice(0, 1200),
                })),
              }),
            });

            if (!res.ok || !res.body) {
              throw new Error("Stream unavailable");
            }

            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let rawBuffer = "";
            let headerParsed = false;
            let parsingActionLines = true;
            let fullReply = "";
            let metaPose: PoseKey = "shy";
            let metaGesture: GestureType = "encourage";
            let metaEmotion: EmotionType = "happy";
            let metaVisualPose: VisualPoseId | null = null;
            let metaGazeHint: GazeHint = "center";
            let activeTone: SpeechTone = "affectionate";
            let firstSentenceTriggered = false;
            let firstSpokenRaw = "";
            let firstSpokenPromise: Promise<void> | null = null;
            let liveActionQueuePromise: Promise<void> = Promise.resolve();
            let prevStreamWasViewSwitch = false;

            const enqueueLiveStreamActionLine = (line: string) => {
              const m = line.match(/^\[ACTION:([\s\S]+)\]$/i);
              if (!m?.[1]) return;
              try {
                const parsedJson: unknown = JSON.parse(m[1].trim());
                const cleanAction = sanitizeSingleAgentAction(parsedJson);
                if (!cleanAction) return;
                // Prevent LLM stream from duplicating or contradicting an already-executed 0ms direct command
                if (
                  (executedDirectTypes.has("launch_quiz") &&
                    (cleanAction.type === "launch_quiz" ||
                      cleanAction.type === "navigate")) ||
                  (executedDirectTypes.has("navigate") &&
                    (cleanAction.type === "navigate" ||
                      cleanAction.type === "launch_quiz")) ||
                  (executedDirectTypes.has("mark_node_mastered") &&
                    cleanAction.type === "mark_node_mastered") ||
                  (executedDirectTypes.has("adjust_gamification") &&
                    cleanAction.type === "adjust_gamification") ||
                  (executedDirectTypes.has("resize_companion") &&
                    (cleanAction.type === "resize_companion" ||
                      cleanAction.type === "navigate" ||
                      (cleanAction.type === "update_setting" &&
                        cleanAction.setting === "zenMode")))
                ) {
                  return;
                }
                const sig = agentActionSignature(cleanAction);
                if (executedActionSigs.has(sig)) return;
                const needsSettle =
                  prevStreamWasViewSwitch &&
                  (cleanAction.type === "interact_screen" ||
                    cleanAction.type === "navigate");
                prevStreamWasViewSwitch =
                  cleanAction.type === "navigate" ||
                  cleanAction.type === "select_module";

                liveActionQueuePromise = liveActionQueuePromise.then(async () => {
                  if (needsSettle) {
                    await new Promise<void>((resolve) =>
                      window.setTimeout(resolve, 340)
                    );
                  }
                  const rcs = await runRealtimeActions(
                    [cleanAction],
                    executedActionSigs
                  );
                  if (rcs.length > 0) {
                    streamReceipts.push(...rcs);
                    const snapshotReceipts = [...streamReceipts];
                    set((s) => ({
                      messages: s.messages.map((msg) =>
                        msg.id === assistantId
                          ? { ...msg, agentReceipts: snapshotReceipts }
                          : msg
                      ),
                    }));
                  }
                });
              } catch {
                // Ignore malformed JSON directive gracefully
              }
            };

            set((s) => ({
              messages: [
                ...s.messages.slice(-17),
                {
                  id: assistantId,
                  role: "assistant",
                  content: "",
                  agentReceipts:
                    streamReceipts.length > 0 ? [...streamReceipts] : undefined,
                  createdAt: Date.now(),
                },
              ],
            }));

            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              rawBuffer += decoder.decode(value, { stream: true });

              if (!headerParsed) {
                const nlIdx = rawBuffer.indexOf("\n");
                if (nlIdx !== -1) {
                  const firstLine = rawBuffer.slice(0, nlIdx).trim();
                  const parsedMeta = parseMetaHeader(firstLine);
                  if (parsedMeta) {
                    metaPose = parsedMeta.pose;
                    metaGesture = parsedMeta.gesture;
                    metaEmotion = parsedMeta.emotion;
                    metaVisualPose = parsedMeta.visualPose;
                    metaGazeHint = parsedMeta.gazeHint;
                    activeTone = parsedMeta.speechTone;
                    rawBuffer = rawBuffer.slice(nlIdx + 1);
                  }
                  headerParsed = true;
                  set((s) => ({
                    pose: metaPose,
                    gesture: metaGesture,
                    emotion: metaEmotion,
                    gazeHint: metaGazeHint,
                    speechTone: activeTone,
                    visualPoseOverride: s.manualPoseLocked
                      ? s.visualPoseOverride
                      : metaVisualPose,
                    gestureSeq: s.gestureSeq + 1,
                  }));
                } else if (
                  rawBuffer.length > 64 &&
                  !rawBuffer.startsWith("[META:")
                ) {
                  headerParsed = true;
                } else {
                  continue;
                }
              }

              // Real-time [ACTION:{...}] directive extraction & immediate live execution
              let waitingForActionLine = false;
              while (parsingActionLines) {
                const leadTrim = rawBuffer.trimStart();
                if (!leadTrim) {
                  waitingForActionLine = true;
                  break;
                }
                if (leadTrim.toUpperCase().startsWith("[ACTION:")) {
                  const nlIdx = leadTrim.indexOf("\n");
                  if (nlIdx === -1) {
                    waitingForActionLine = true;
                    break;
                  }
                  const actionLine = leadTrim.slice(0, nlIdx).trim();
                  rawBuffer = leadTrim.slice(nlIdx + 1);
                  enqueueLiveStreamActionLine(actionLine);
                  continue;
                }
                if (
                  leadTrim.length < 8 &&
                  "[ACTION:".startsWith(leadTrim.toUpperCase())
                ) {
                  waitingForActionLine = true;
                  break;
                }
                parsingActionLines = false;
              }
              if (waitingForActionLine) continue;

              fullReply = stripControlDirectivesFromReply(rawBuffer);
              if (fullReply) {
                set((s) => ({
                  isThinking: false,
                  currentBubble: fullReply,
                  bubbleVisible: true,
                  messages: s.messages.map((m) =>
                    m.id === assistantId
                      ? {
                          ...m,
                          content: fullReply,
                          agentReceipts:
                            streamReceipts.length > 0
                              ? [...streamReceipts]
                              : m.agentReceipts,
                          pose: metaPose,
                          gesture: metaGesture,
                          emotion: metaEmotion,
                          speechTone: activeTone,
                        }
                      : m
                  ),
                }));

                // Sentence-level streaming TTS: start speaking Sentence 1 immediately while Sentence 2+ streams!
                // Pass `isSegmentChunk: true` so Sentence 1 is never double-split & always locks consistent voice!
                if (!firstSentenceTriggered && myTurnSeq === turnSequence) {
                  const sMatch =
                    fullReply.match(/^(.{12,}?[.!?])\s+/) ??
                    fullReply.match(/^(.{42,}?[,;:])\s+/);
                  const stNow = get();
                  const canSpeakNow =
                    stNow.enabled &&
                    !stNow.isPodcastPlaying &&
                    stNow.voiceVolume > 0.005 &&
                    (stNow.autoSpeakExplanations || Boolean(options?.voiceCall)) &&
                    normalizeVoiceSource(stNow.voiceSource) !== "mute";
                  if (sMatch && canSpeakNow) {
                    firstSentenceTriggered = true;
                    firstSpokenRaw = sMatch[1].trim();
                    const srcS1 = normalizeVoiceSource(stNow.voiceSource);
                    // If user is in deep/long explain mode with Gemini disabled for long replies,
                    // start Sentence 1 with Edge Neural immediately so voice NEVER changes mid-reply!
                    const s1ProviderOverride =
                      srcS1 === "gemini" &&
                      !stNow.useGeminiForLongExplain &&
                      (stNow.replyDepthPreference === "yapping_lengkap" ||
                        options?.forceMode === "explain" ||
                        options?.forceMode === "deep_yap")
                        ? ("neural" as const)
                        : undefined;
                    firstSpokenPromise = get().speakText(
                      firstSpokenRaw,
                      activeTone === "stern" || activeTone === "shy"
                        ? activeTone
                        : "calm",
                      {
                        priority: 6,
                        category: "chat_s1",
                        providerOverride: s1ProviderOverride,
                        suppressPendingDrain: true,
                        isSegmentChunk: true,
                      }
                    );
                  }
                }
              }
            }

            // Flush any trailing [ACTION:...] line (complete or truncated) and strictly sanitize reply text
            const trailingStrippedLines: string[] = [];
            const rawCleaned = headerParsed
              ? rawBuffer.trim()
              : rawBuffer.replace(/^\[META:[^\]]+\]\s*/i, "").trim();
            for (const line of rawCleaned.split("\n")) {
              const tLine = line.trim();
              if (/^\[ACTION:[\s\S]+\]$/i.test(tLine)) {
                enqueueLiveStreamActionLine(tLine);
              } else if (/^\[(?:ACTION|META)\s*:/i.test(tLine)) {
                // Drop truncated/unclosed control directive so raw JSON NEVER leaks into bubble!
                continue;
              } else {
                trailingStrippedLines.push(line);
              }
            }
            fullReply = stripControlDirectivesFromReply(
              trailingStrippedLines.join("\n")
            );

            await liveActionQueuePromise;

            if (directUserAction && streamReceipts.length === 0) {
              const fallbackRcs = await runRealtimeActions(
                [directUserAction],
                executedActionSigs
              );
              streamReceipts.push(...fallbackRcs);
            }

            if (!fullReply) {
              if (streamReceipts.length > 0) {
                fullReply = `Sudah kulaksanakan secara langsung: ${streamReceipts
                  .map((r) => r.detail)
                  .join(" ")}`;
              } else {
                const fb = misbehaviorDetected
                  ? {
                      reply: misbehaviorDetected.offlineTeaseReply,
                      pose: misbehaviorDetected.cue.pose,
                      gesture: misbehaviorDetected.cue.gesture,
                      emotion: misbehaviorDetected.cue.emotion,
                      speechTone: misbehaviorDetected.cue.speechTone,
                    }
                  : buildOfflineMakimaReply("chat", {
                      ...chatContextWithState,
                      userMessage: trimmed,
                    });
                fullReply = fb.reply;
                metaPose = fb.pose;
                metaGesture = fb.gesture;
                metaEmotion = fb.emotion;
                activeTone = fb.speechTone;
              }
            }

            set((s) => {
              const nextMsgs = s.messages.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      content: fullReply,
                      agentReceipts:
                        streamReceipts.length > 0 ? streamReceipts : undefined,
                      pose: metaPose,
                      gesture: metaGesture,
                      emotion: metaEmotion,
                      speechTone: activeTone,
                    }
                  : m
              );
              const synced = syncActiveChatTabMessages(
                s.chatTabs,
                s.activeChatTabId,
                nextMsgs
              );
              return {
                isThinking: false,
                currentBubble: fullReply,
                bubbleVisible: true,
                pose: metaPose,
                gesture: metaGesture,
                emotion: metaEmotion,
                speechTone: activeTone,
                visualPoseOverride: s.manualPoseLocked
                  ? s.visualPoseOverride
                  : metaVisualPose,
                recentReplies: [
                  ...s.recentReplies.slice(-5),
                  fullReply.slice(0, 240),
                ],
                messages: nextMsgs,
                ...synced,
              };
            });

            if (firstSentenceTriggered && firstSpokenPromise) {
              const remainingRaw = fullReply.startsWith(firstSpokenRaw)
                ? fullReply.slice(firstSpokenRaw.length).trim()
                : "";
              const steadyChatTone: SpeechTone =
                activeTone === "stern" || activeTone === "shy"
                  ? activeTone
                  : "calm";
              const stPrefetch = get();
              const srcNow = normalizeVoiceSource(stPrefetch.voiceSource);
              const isMultiSegRemain = remainingRaw.length > 320;
              const remainSegs = isMultiSegRemain
                ? buildSegmentsFromText(remainingRaw, {
                    mode: "explain",
                    defaultPose: metaVisualPose ?? "encourage",
                    defaultTone: steadyChatTone,
                  })
                : null;

              // Match exact provider used for remaining playback so prefetch is a 100% cache hit
              // and voice stays consistent across the entire reply!
              const remainProviderOverride: "gemini" | "neural" | "elevenlabs" | undefined =
                srcNow === "gemini" &&
                isMultiSegRemain &&
                !stPrefetch.useGeminiForLongExplain
                  ? "neural"
                  : srcNow === "gemini" ||
                      srcNow === "neural" ||
                      srcNow === "elevenlabs"
                    ? srcNow
                    : undefined;

              // Prefetch the very next chunk (either full remainingRaw or Segment 0 of remainSegs)
              // while Sentence 1 is still speaking -> 0ms pause gap!
              const nextPrefetchText = remainSegs
                ? remainSegs[0]?.text ?? ""
                : remainingRaw;
              if (
                nextPrefetchText.length >= 4 &&
                remainProviderOverride &&
                !stPrefetch.isPodcastPlaying
              ) {
                prefetchCompanionVoiceLine(nextPrefetchText, steadyChatTone, {
                  priority: 6,
                  category: remainSegs ? "yap_seg_0" : "chat_s2",
                  providerOverride: remainProviderOverride,
                });
              }

              await firstSpokenPromise;

              // Check `myTurnSeq === turnSequence` (not fragile `+ 1` gen arithmetic) so
              // Sentence 2+ NEVER gets silently dropped after Sentence 1 finishes!
              if (
                myTurnSeq === turnSequence &&
                remainingRaw.length >= 4 &&
                get().enabled &&
                !get().isPodcastPlaying &&
                get().voiceVolume > 0.005 &&
                (get().autoSpeakExplanations || Boolean(options?.voiceCall)) &&
                normalizeVoiceSource(get().voiceSource) !== "mute"
              ) {
                if (remainSegs && remainSegs.length > 1) {
                  await get().speakSegments(remainSegs, "explain", 0);
                } else {
                  await get().speakText(remainingRaw, steadyChatTone, {
                    priority: 6,
                    category: "chat_s2",
                    providerOverride: remainProviderOverride,
                    suppressPendingDrain: true,
                    isSegmentChunk: true,
                  });
                }
              }
            } else if (
              myTurnSeq === turnSequence &&
              (get().autoSpeakExplanations || Boolean(options?.voiceCall))
            ) {
              await get().speakText(fullReply, activeTone, {
                priority: 6,
                category: "chat",
                suppressPendingDrain: true,
              });
            }
          } catch {
            if (directUserAction && streamReceipts.length === 0) {
              const offlineRcs = await runRealtimeActions(
                [directUserAction],
                executedActionSigs
              );
              streamReceipts.push(...offlineRcs);
            }
            const fallback = buildOfflineMakimaReply("chat", {
              ...chatContextWithState,
              userMessage: trimmed,
            });
            const fallbackReply =
              streamReceipts.length > 0
                ? `Langsung kubereskan secara real-time: ${streamReceipts
                    .map((r) => r.detail)
                    .join(" ")}`
                : fallback.reply;
            const assistantMsg: CompanionChatMessage = {
              id: assistantId,
              role: "assistant",
              content: fallbackReply,
              agentReceipts:
                streamReceipts.length > 0 ? [...streamReceipts] : undefined,
              emotion: fallback.emotion,
              gesture: fallback.gesture,
              pose: fallback.pose,
              speechTone: fallback.speechTone,
              createdAt: Date.now(),
            };
            set((s) => {
              const nextMsgs = [
                ...s.messages.filter((m) => m.id !== assistantId).slice(-17),
                assistantMsg,
              ];
              const synced = syncActiveChatTabMessages(
                s.chatTabs,
                s.activeChatTabId,
                nextMsgs
              );
              return {
                messages: nextMsgs,
                ...synced,
                isThinking: false,
                currentBubble: fallbackReply,
                bubbleVisible: true,
                emotion: fallback.emotion,
                gesture: fallback.gesture,
                pose: fallback.pose,
                visualPoseOverride: s.manualPoseLocked
                  ? s.visualPoseOverride
                  : fallback.visualPose ?? null,
                speechTone: fallback.speechTone,
                gestureSeq: s.gestureSeq + 1,
                recentReplies: [...s.recentReplies.slice(-5), fallbackReply],
              };
            });
            if (myTurnSeq === turnSequence) {
              await get().speakText(fallbackReply, fallback.speechTone, {
                priority: 6,
                category: "chat",
                suppressPendingDrain: true,
              });
            }
          } finally {
            if (streamTimeoutId !== null && typeof window !== "undefined") {
              window.clearTimeout(streamTimeoutId);
            }
            if (activeChatStreamAbort === streamCtrl) {
              activeChatStreamAbort = null;
            }
            isStreamDraining = false;
            if (myTurnSeq === turnSequence) {
              set({ isThinking: false, isTurnActive: false });
            }
            options.onSpeechDone?.();
          }
        },
      };
    },
    {
      name: "albetlearn-companion-makima-v3",
      storage: createJSONStorage(() => safeBrowserStorage),
      skipHydration: true,
      partialize: (state) => ({
        enabled: state.enabled,
        bondXp: state.bondXp,
        bondLevel: state.bondLevel,
        floatingEnabled: state.floatingEnabled,
        scalePercent: state.scalePercent,
        position: state.position,
        positionSchemaVersion: state.positionSchemaVersion,
        renderQuality: state.renderQuality,
        motionIntensity: state.motionIntensity,
        naturalness: state.naturalness,
        hairSpringStrength: state.hairSpringStrength,
        depthStrength: state.depthStrength,
        eyeRimIntensity: state.eyeRimIntensity,
        debugTelemetryEnabled: state.debugTelemetryEnabled,
        debugWireframeEnabled: state.debugWireframeEnabled,
        motionMaskEnabled: state.motionMaskEnabled,
        defringeRimEnabled: state.defringeRimEnabled,
        softBottomFadeEnabled: state.softBottomFadeEnabled,
        autoBlinkLipSyncEnabled: state.autoBlinkLipSyncEnabled,
        emotionParticlesEnabled: state.emotionParticlesEnabled,
        voiceSource: normalizeVoiceSource(state.voiceSource),
        lastUnmutedVoiceSource: state.lastUnmutedVoiceSource,
        geminiVoice: state.geminiVoice,
        edgeVoice: state.edgeVoice,
        voiceStyle: state.voiceStyle,
        voicePreset: state.voicePreset,
        personaTone: state.personaTone,
        touchPatience: state.touchPatience,
        lipMorphMs: state.lipMorphMs,
        speechAuraEnabled: state.speechAuraEnabled,
        extraCutePitchSt: state.extraCutePitchSt,
        seriousColdAngerVoice: state.seriousColdAngerVoice,
        yapSpeed: state.yapSpeed,
        autoSpeakExplanations: state.autoSpeakExplanations,
        studioEqEnabled: state.studioEqEnabled,
        useGeminiForLongExplain: state.useGeminiForLongExplain,
        localTtsUrl: state.localTtsUrl,
        visualPreset: state.visualPreset,
        replyDepthPreference: state.replyDepthPreference,
        browserVoiceUri: state.browserVoiceUri,
        voiceRate: state.voiceRate,
        voicePitch: state.voicePitch,
        voiceVolume: state.voiceVolume,
        voiceTuningVersion: state.voiceTuningVersion,
        minimized: state.minimized,
        useCustomVrm: state.useCustomVrm,
        customVrmName: state.customVrmName,
        messages: state.messages.slice(-30),
        chatTabs: state.chatTabs.slice(-8).map((t) => ({
          ...t,
          messages: t.messages.slice(-30),
        })),
        activeChatTabId: state.activeChatTabId,
      }),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Partial<CompanionStoreState>;
        const persistedSchemaVer =
          typeof persisted.positionSchemaVersion === "number"
            ? persisted.positionSchemaVersion
            : 0;
        const safePosition = isInvalidOrLegacyTopLeftPosition(
          persisted.position,
          persistedSchemaVer
        )
          ? DEFAULT_COMPANION_POSITION
          : persisted.position!;
        const persistedBondXp =
          typeof persisted.bondXp === "number" && Number.isFinite(persisted.bondXp)
            ? Math.max(0, Math.floor(persisted.bondXp))
            : currentState.bondXp;
        const bondInfo = getBondProgress(persistedBondXp);
        // Migrate untouched v1 default (rate=1.0, pitch=1.05) to v2 velvety close-mic defaults (0.95 / 0.96)
        const persistedVoiceVer =
          typeof persisted.voiceTuningVersion === "number"
            ? persisted.voiceTuningVersion
            : 1;
        const migratedRate =
          persistedVoiceVer < 3 &&
          (persisted.voiceRate === undefined ||
            persisted.voiceRate === 1.0 ||
            persisted.voiceRate === 0.95)
            ? 0.98
            : typeof persisted.voiceRate === "number"
            ? persisted.voiceRate
            : currentState.voiceRate;
        const migratedPitch =
          persistedVoiceVer < 3 &&
          (persisted.voicePitch === undefined ||
            persisted.voicePitch === 1.05 ||
            persisted.voicePitch === 0.96)
            ? 1.0
            : typeof persisted.voicePitch === "number"
            ? persisted.voicePitch
            : currentState.voicePitch;
        return {
          ...currentState,
          ...persisted,
          voiceRate: migratedRate,
          voicePitch: migratedPitch,
          voiceTuningVersion: 4,
          voiceStyle:
            persisted.voiceStyle === "natural_calm"
              ? "natural_calm"
              : "anime_cute",
          touchPatience:
            persisted.touchPatience === "normal" ||
            persisted.touchPatience === "strict"
              ? persisted.touchPatience
              : "relaxed",
          lipMorphMs:
            typeof persisted.lipMorphMs === "number"
              ? Math.max(38, Math.min(65, Math.round(persisted.lipMorphMs)))
              : currentState.lipMorphMs,
          speechAuraEnabled:
            typeof persisted.speechAuraEnabled === "boolean"
              ? persisted.speechAuraEnabled
              : currentState.speechAuraEnabled,
          extraCutePitchSt: 0,
          seriousColdAngerVoice:
            typeof persisted.seriousColdAngerVoice === "boolean"
              ? persisted.seriousColdAngerVoice
              : currentState.seriousColdAngerVoice,
          yapSpeed:
            typeof persisted.yapSpeed === "number"
              ? Math.max(1.0, Math.min(1.5, persisted.yapSpeed))
              : currentState.yapSpeed,
          bondXp: bondInfo.bondXp,
          bondLevel: bondInfo.level,
          position: safePosition,
          positionSchemaVersion: COMPANION_POSITION_SCHEMA_VERSION,
          voiceSource: (() => {
            const rawSrc = normalizeVoiceSource(
              persisted.voiceSource ?? currentState.voiceSource
            );
            // v4 migration: migrate legacy elevenlabs or pre-v4 gemini (which had stale Ardi fallback)
            // to reliable Rp0 female Edge Neural; preserve intentional v4+ Gemini selection
            if (rawSrc === "elevenlabs") return "neural";
            if (persistedVoiceVer < 4 && rawSrc === "gemini") {
              return "neural";
            }
            return rawSrc;
          })(),
          lastUnmutedVoiceSource: (() => {
            const rawSrc = normalizeVoiceSource(
              persisted.voiceSource ?? currentState.voiceSource
            );
            const cleanSrc =
              rawSrc === "browser"
                ? "browser"
                : rawSrc === "gemini" && persistedVoiceVer >= 4
                ? "gemini"
                : rawSrc === "mute"
                ? persisted.lastUnmutedVoiceSource === "browser"
                  ? "browser"
                  : persisted.lastUnmutedVoiceSource === "gemini" &&
                    persistedVoiceVer >= 4
                  ? "gemini"
                  : "neural"
                : "neural";
            lastUnmutedSource = cleanSrc;
            return cleanSrc;
          })(),
          geminiVoice:
            persisted.geminiVoice === "auto" ||
            persisted.geminiVoice === "Leda" ||
            persisted.geminiVoice === "Achernar" ||
            persisted.geminiVoice === "Despina" ||
            persisted.geminiVoice === "Aoede" ||
            persisted.geminiVoice === "Kore"
              ? persisted.geminiVoice
              : "Leda",
          edgeVoice:
            persisted.edgeVoice === "ms-MY-YasminNeural"
              ? "ms-MY-YasminNeural"
              : "id-ID-GadisNeural",
          ...(() => {
            const pTabs = Array.isArray(persisted.chatTabs)
              ? persisted.chatTabs.filter(
                  (t): t is CompanionChatTab =>
                    Boolean(t && typeof t.id === "string" && Array.isArray(t.messages))
                )
              : [];
            if (pTabs.length > 0) {
              const activeTab =
                pTabs.find((t) => t.id === persisted.activeChatTabId) ??
                pTabs[0];
              return {
                chatTabs: pTabs.slice(-8),
                activeChatTabId: activeTab.id,
                messages: activeTab.messages,
              };
            }
            const legacyMsgs = Array.isArray(persisted.messages)
              ? persisted.messages
              : currentState.messages;
            const initialTab = createEmptyChatTab(1, DEFAULT_CHAT_TAB_ID);
            initialTab.messages = legacyMsgs;
            initialTab.title = deriveChatTabTitle(initialTab.title, legacyMsgs);
            return {
              chatTabs: [initialTab],
              activeChatTabId: initialTab.id,
              messages: legacyMsgs,
            };
          })(),
          motionMaskEnabled:
            typeof persisted.motionMaskEnabled === "boolean"
              ? persisted.motionMaskEnabled
              : currentState.motionMaskEnabled,
          naturalness:
            typeof persisted.naturalness === "number"
              ? Math.max(0, Math.min(100, Math.round(persisted.naturalness)))
              : currentState.naturalness,
          hairSpringStrength:
            typeof persisted.hairSpringStrength === "number"
              ? Math.max(
                  0,
                  Math.min(100, Math.round(persisted.hairSpringStrength))
                )
              : currentState.hairSpringStrength,
          debugTelemetryEnabled:
            typeof persisted.debugTelemetryEnabled === "boolean"
              ? persisted.debugTelemetryEnabled
              : currentState.debugTelemetryEnabled,
          debugWireframeEnabled:
            typeof persisted.debugWireframeEnabled === "boolean"
              ? persisted.debugWireframeEnabled
              : currentState.debugWireframeEnabled,
          eyeRimIntensity:
            typeof persisted.eyeRimIntensity === "number"
              ? Math.max(0, Math.min(100, Math.round(persisted.eyeRimIntensity)))
              : currentState.eyeRimIntensity,
        };
      },
    }
  )
);

/**
 * Synchronous half-duplex audio & echo snapshot read by the voice-call mic controller.
 * Ensures the microphone is strictly muted while Makima is fetching, streaming, speaking,
 * or draining any TTS audio, and supplies recent spoken utterances for echo rejection.
 */
export function getCompanionSpeechEchoState(): {
  isBusySpeaking: boolean;
  lastSpeechEndedAt: number;
  recentSpokenEntries: readonly SpokenEchoEntry[];
} {
  const st = useCompanionStore.getState();
  const browserSpeaking =
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    Boolean(window.speechSynthesis.speaking || window.speechSynthesis.pending);
  const htmlAudioPlaying = Boolean(
    activeAudioEl && !activeAudioEl.paused && !activeAudioEl.ended
  );
  const eqPlaying = Boolean(activeEqHandle && !activeEqHandle.isPaused());
  const isBusySpeaking = Boolean(
    isAudioBusy ||
      isStreamDraining ||
      browserSpeaking ||
      htmlAudioPlaying ||
      eqPlaying ||
      makimaLipSyncChannel.speaking ||
      st.isSpeaking ||
      st.isAudioPlaying ||
      st.isThinking ||
      st.isTurnActive ||
      (st.yapPlayback?.active && !st.yapPlayback.paused)
  );
  return {
    isBusySpeaking,
    lastSpeechEndedAt,
    recentSpokenEntries,
  };
}
