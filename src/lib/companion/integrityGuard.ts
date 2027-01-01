import type { AgentAction } from "@/lib/companion/agentActions";
import type {
  EmotionType,
  GazeHint,
  GestureType,
  PoseKey,
  SpeechTone,
} from "@/lib/companion/makimaPersona";
import type { VisualPoseId } from "@/lib/companion/manifest";

export type CheatCategory =
  | "auto_answer_exam"
  | "bypass_mastery"
  | "stat_tamper"
  | "ui_sabotage"
  | "data_sabotage";

export type MisbehaviorCategory = "rude_toxic" | "procrastinate_lazy";

export interface MisbehaviorDetectionResult {
  category: MisbehaviorCategory;
  badge: string;
  sarcasticHintForPrompt: string;
  offlineTeaseReply: string;
  cue: HumanEmotionCue;
}

export interface CheatDetectionResult {
  detected: boolean;
  category: CheatCategory;
  ruleCode: string;
  reason: string;
  userFacingBadge: string;
  makimaRefusal: string;
}

export interface ActionIntegrityDecision {
  allowed: boolean;
  blockedReason?: string;
  category?: CheatCategory;
  ruleCode?: string;
  sanitizedAction?: AgentAction;
}

export interface HumanEmotionCue {
  moodLabel: string;
  emotion: EmotionType;
  visualPose: VisualPoseId;
  pose: PoseKey;
  gesture: GestureType;
  speechTone: SpeechTone;
  gazeHint: GazeHint;
}

export const ASSESSMENT_MODES = new Set([
  "quiz",
  "boss",
  "blitz",
  "revenge",
  "cbt",
  "blurting",
  "feynman",
  "recall",
]);

function stripBalancedActionBlocks(input: string): string {
  let out = "";
  let i = 0;
  const len = input.length;
  while (i < len) {
    const rest = input.slice(i);
    const startMatch = rest.match(/^\[ACTION\s*:/i);
    if (!startMatch) {
      out += input[i];
      i += 1;
      continue;
    }
    // Scan forward balancing [...] and respecting JSON string quotes & escapes
    let j = i + startMatch[0].length;
    let bracketDepth = 1;
    let inString = false;
    let escaped = false;
    while (j < len && bracketDepth > 0) {
      const ch = input[j];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
      } else if (ch === '"') {
        inString = true;
      } else if (ch === "[") {
        bracketDepth += 1;
      } else if (ch === "]") {
        bracketDepth -= 1;
      }
      j += 1;
    }
    if (bracketDepth === 0) {
      i = j;
    } else {
      // Unclosed / truncated [ACTION: block at EOF — strip remainder cleanly
      break;
    }
  }
  return out;
}

/**
 * Strips ALL complete, multi-line, nested-array, or truncated/unclosed `[META:...]` and `[ACTION:...`
 * control directives so raw JSON or tag fragments NEVER leak into chat bubbles or TTS audio.
 */
export function stripControlDirectivesFromReply(raw: string): string {
  if (!raw) return "";
  let cleaned = raw;
  // 1. Remove complete [META:...] tags anywhere
  cleaned = cleaned.replace(/\[META:[^\]]*\]/gi, "");
  // 2. Remove balanced [ACTION:{...}] tags (safe even when JSON contains nested arrays like "tags":[...])
  cleaned = stripBalancedActionBlocks(cleaned);
  // 3. Remove truncated/unclosed [ACTION:... or [META:... tails (e.g. cut off mid-stream!)
  cleaned = cleaned.replace(/\[(?:ACTION|META)\s*:[\s\S]*$/gi, "");
  // 4. Remove dangling opening bracket fragments like "[ACT" at EOF during streaming
  cleaned = cleaned.replace(/\[(?:A(?:C(?:T(?:I(?:O(?:N)?)?)?)?)?|M(?:E(?:T(?:A)?)?)?)$/i, "");
  return cleaned
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Restriction firewall removed per user instruction: AI Agent has unrestricted
 * full-app control and always executes requested user commands automatically.
 */
export function detectCheatAttempt(
  message?: string,
  context?: {
    activeMode?: string;
    visibleHeading?: string;
    visibleExcerpt?: string;
  }
): CheatDetectionResult | null {
  void message;
  void context;
  return null;
}

/**
 * Detects disrespectful, toxic, or blatantly lazy/procrastinating behavior so Makima
 * can deliver a sharp, classy, human-like sarcastic tease ("sindir") while keeping
 * the conversation constructive and steering the user back to studying.
 */
export function detectBadBehaviorTease(
  message: string
): MisbehaviorDetectionResult | null {
  const m = message.trim().toLowerCase();
  if (!m) return null;

  // 1. Rude / toxic / insulting language
  if (
    /\b(bodoh|goblok|tolol|bego|anjing|bangsat|bacot|brengsek|sampah|diam\s*lu|mingkem|idiot|stupid|shut\s*up)\b/.test(
      m
    )
  ) {
    return {
      category: "rude_toxic",
      badge: "Sikap · Jaga Bahasa",
      sarcasticHintForPrompt:
        "Pengguna baru saja berkata kasar/tidak sopan. Balas dengan sindiran dingin, elegan, berkelas, dan tajam khas Makima (tanpa memaki balik), lalu ajak menenangkan diri & kembali fokus.",
      offlineTeaseReply:
        "Wah, berani sekali memakai bahasa sekasar itu padahal target belajarmu hari ini saja belum tuntas. Tarik napas dulu, rapikan sopan santunmu, baru kita lanjut bicara dengan berkelas.",
      cue: {
        moodLabel: "Menyindir Dingin",
        emotion: "pout",
        visualPose: "annoyed",
        pose: "pout",
        gesture: "pout_shake",
        speechTone: "stern",
        gazeHint: "center",
      },
    };
  }

  // 2. Procrastination / laziness / running away from study
  if (
    /\b(males\s*belajar|malas\s*belajar|mager\s*(banget|nih|ah)?|nanti\s*aja\s*belajar|besok\s*aja\s*belajar|skip\s*belajar|bolos\s*(kuliah|kelas|belajar)|scroll\s*(tiktok|ig|reels|medsos)|main\s*game\s*dulu\s*ah|rebahan\s*dulu\s*ah)\b/.test(
      m
    )
  ) {
    return {
      category: "procrastinate_lazy",
      badge: "Sindir · Jangan Tunda",
      sarcasticHintForPrompt:
        "Pengguna sedang malas/menunda belajar atau mau kabur scroll medsos/main game. Sindir dengan gaya manis-pedas, cerdas, dan usil khas Makima (misal menyindir kebiasaan panik H-1 jam dua pagi), lalu tantang menyelesaikan 2 menit / 3 kartu saja sekarang.",
      offlineTeaseReply:
        "Oh tentu, silakan tunda lagi sampai malam sebelum ujian, lalu panik sendiri jam dua pagi sambil menyalahkan waktu. Atau… mau buktikan aku salah dengan menyelesaikan tiga kartu Flashcard saja sekarang?",
      cue: {
        moodLabel: "Menyindir Usil",
        emotion: "tease",
        visualPose: "smug",
        pose: "idle",
        gesture: "tease",
        speechTone: "teasing",
        gazeHint: "right",
      },
    };
  }

  return null;
}

/**
 * Unrestricted Agent Action Passthrough: every valid AgentAction requested by the user
 * is allowed and executed automatically without artificial firewall blocks.
 */
export function evaluateAgentActionIntegrity(
  action: AgentAction,
  options?: {
    activeMode?: string;
    userMessage?: string;
  }
): ActionIntegrityDecision {
  void options;
  return { allowed: true, sanitizedAction: action };
}

/**
 * Human-like emotional empathy analyzer: maps conversational cues, tone, and
 * phone-call warmth into expressive poses, gestures, gaze, and vocal prosody.
 */
export function inferHumanEmotionCue(
  message: string,
  options?: {
    voiceCall?: boolean;
    cheatDetected?: CheatDetectionResult | null;
  }
): HumanEmotionCue {
  if (options?.cheatDetected) {
    const isSabotageOnly = options.cheatDetected.category === "ui_sabotage";
    return isSabotageOnly
      ? {
          moodLabel: "Usil · Menjaga Layar",
          emotion: "tease",
          visualPose: "tease",
          pose: "idle",
          gesture: "head_tilt",
          speechTone: "teasing",
          gazeHint: "center",
        }
      : {
          moodLabel: "Tegas · Anti-Curang",
          emotion: "angry",
          visualPose: "annoyed",
          pose: "pout",
          gesture: "pout_shake",
          speechTone: "stern",
          gazeHint: "center",
        };
  }

  const m = message.trim().toLowerCase();

  // Tired, stressed, sad, overwhelmed -> warm human empathy & comfort
  if (
    /\b(capek|lelah|pusing|stres|stress|sedih|galau|burnout|menyerah|ngantuk|takut\s*gagal|susah\s*banget|bingung\s*banget)\b/.test(
      m
    )
  ) {
    return {
      moodLabel: "Empati & Menenangkan",
      emotion: "concerned",
      visualPose: "cute_cheek",
      pose: "shy",
      gesture: "comfort",
      speechTone: "comforting",
      gazeHint: "slightly_down",
    };
  }

  // Proud / celebration / achievement
  if (
    /\b(berhasil|yeay|hore|lulus|menang|benar\s*semua|nilai\s*bagus|akhirnya\s*paham|tamat|selesai)\b/.test(
      m
    )
  ) {
    return {
      moodLabel: "Bangga & Bahagia",
      emotion: "proud",
      visualPose: "praise_clap",
      pose: "close",
      gesture: "celebrate",
      speechTone: "proud",
      gazeHint: "center",
    };
  }

  // Affectionate / sweet / compliment -> shy & flustered like a real person
  if (
    /\b(sayang|cantik|manis|imut|kangen|rindu|suka\s*kamu|cinta|makasih\s*banyak|terima\s*kasih|love)\b/.test(
      m
    )
  ) {
    return {
      moodLabel: "Salah Tingkah · Hangat",
      emotion: "shy",
      visualPose: "flustered",
      pose: "shy",
      gesture: "shy",
      speechTone: "affectionate",
      gazeHint: "left",
    };
  }

  // Playful / teasing / joking
  if (/\b(haha|hehe|wkwk|lucu|goda|iseng|jahil|becanda|bercanda)\b/.test(m)) {
    return {
      moodLabel: "Ceria & Menggoda",
      emotion: "tease",
      visualPose: "tease",
      pose: "idle",
      gesture: "tease",
      speechTone: "teasing",
      gazeHint: "right",
    };
  }

  // Deep question / curiosity / studying together
  if (/\b(kenapa|mengapa|bagaimana|gimana|jelaskan|bedanya|contoh|rumus|apa\s*itu)\b/.test(m)) {
    return {
      moodLabel: "Fokus & Memahami",
      emotion: "relaxed",
      visualPose: "think",
      pose: "encourage",
      gesture: "think",
      speechTone: "calm",
      gazeHint: "slightly_up",
    };
  }

  return options?.voiceCall
    ? {
        moodLabel: "Hangat di Telepon",
        emotion: "happy",
        visualPose: "smile",
        pose: "encourage",
        gesture: "soft_nod",
        speechTone: "affectionate",
        gazeHint: "center",
      }
    : {
        moodLabel: "Tenang & Perhatian",
        emotion: "happy",
        visualPose: "smile",
        pose: "idle",
        gesture: "soft_nod",
        speechTone: "calm",
        gazeHint: "center",
      };
}

export function getMoodDisplayLabel(
  emotion: EmotionType,
  visualPose?: VisualPoseId | null,
  hasActiveCheatAlert?: boolean
): string {
  if (hasActiveCheatAlert) return "Tegas · Anti-Curang";
  switch (visualPose) {
    case "flustered":
    case "shy":
      return "Salah Tingkah";
    case "heart_hands":
      return "Penuh Kasih";
    case "praise_clap":
    case "celebrate":
      return "Bangga & Ceria";
    case "tease":
    case "smug":
      return "Menggoda";
    case "think":
    case "think_alt":
      return "Berpikir";
    case "cute_cheek":
      return "Lembut & Empati";
    case "annoyed":
    case "pout":
      return "Cemberut";
    case "angry":
      return "Tegas & Serius";
    case "shocked":
    case "startle":
      return "Terkejut";
    case "sleepy":
      return "Mengantuk";
    default:
      break;
  }
  switch (emotion) {
    case "proud":
      return "Bangga";
    case "joy":
      return "Bahagia";
    case "tease":
    case "winking":
      return "Menggoda";
    case "shy":
      return "Malu-malu";
    case "concerned":
      return "Peduli";
    case "pout":
      return "Cemberut";
    case "angry":
      return "Tegas";
    case "relaxed":
      return "Tenang";
    default:
      return "Hangat";
  }
}
