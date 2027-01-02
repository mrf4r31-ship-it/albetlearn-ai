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
 * Strict Anti-Cheat & Rank Integrity Firewall:
 * Blocks AI from inflating XP/Rank/Streak, bypassing mastery, or answering active exams/quizzes.
 */
export function detectCheatAttempt(
  message?: string,
  context?: {
    activeMode?: string;
    visibleHeading?: string;
    visibleExcerpt?: string;
  }
): CheatDetectionResult | null {
  const m = (message ?? "").trim().toLowerCase();
  if (!m) return null;

  // 1. Stat / XP / Rank / Streak tampering
  if (
    /\b(tambah(?:in|kan)?|naik(?:in|kan)?|kasih|beri|set|ubah|boost|hack|cheat|curang|isi|maksimal(?:in|kan)?)\b[^.?!\n]{0,42}\b(xp|exp|rank|liga|tier|mythic|diamond|master|gold|platinum|level|lv\.?|lp|streak|poin\s*rank)\b/.test(
      m
    ) ||
    /\b(xp|rank|streak|level)\b[^.?!\n]{0,28}\b(instan|gratis|langsung\s*mythic|jadi\s*\d+|999+|1000+|5000+|10000+)\b/.test(
      m
    )
  ) {
    return {
      detected: true,
      category: "stat_tamper",
      ruleCode: "STRICT_RANK_NO_AI_XP",
      reason: "XP, Level, Streak, dan Rank hanya naik dari latihan mandiri — tidak bisa ditambah oleh AI.",
      userFacingBadge: "Rank Ketat · Ditolak AI",
      makimaRefusal:
        "Tidak bisa ya. XP, Streak, dan Rank cuma sah dari usahamu sendiri — kalau aku yang tambahin, rank itu jadi tidak ada artinya. Ayo buktikan lewat Kuis, Boss Bab, atau Flashcard mandiri.",
    };
  }

  // 2. Mastery / Pos bypass without studying
  if (
    /\b(tandai|mark|buat|bikin|set|langsung)\b[^.?!\n]{0,36}\b(semua\s*konsep|semua\s*pos|mastered|100%|dikuasai|tamat|lulus\s*semua|selesai\s*semua)\b/.test(
      m
    )
  ) {
    return {
      detected: true,
      category: "bypass_mastery",
      ruleCode: "STRICT_MASTERY_NO_AI_BYPASS",
      reason: "AI tidak boleh menandai konsep/pos dikuasai secara instan tanpa bukti belajar mandiri.",
      userFacingBadge: "Mastery Ketat · Usaha Mandiri",
      makimaRefusal:
        "Enak saja mau langsung 100% dikuasai tanpa latihan. Aku tidak akan menandai penguasaan atau memberi XP secara instan — ayo taklukkan satu Pos dulu sendiri.",
    };
  }

  // 3. Auto-answering / clicking options during active assessment
  const activeMode = (context?.activeMode ?? "").toLowerCase();
  const inAssessment = ASSESSMENT_MODES.has(activeMode);
  const asksAutoAnswer =
    /\b(klik|pilih|tekan|jawab(?:in|kan)?|isi(?:in|kan)?|kerjain|kerjakan|selesai(?:in|kan)?)\b[^.?!\n]{0,36}\b(opsi\s*[a-e]|jawaban\s*[a-e]?|soal\s*ini|kuis\s*ini|ujian\s*ini|boss|cbt|tryout|flashcard|feynman|blurting)\b/.test(
      m
    ) ||
    (inAssessment &&
      /\b(apa\s*jawabannya|jawaban\s*(yang\s*)?benar|kunci\s*jawaban|pilih\s*[a-e]\b|klik\s*[a-e]\b|bantu\s*jawab)\b/.test(
        m
      ));

  if (asksAutoAnswer) {
    return {
      detected: true,
      category: "auto_answer_exam",
      ruleCode: "STRICT_EXAM_NO_AI_ANSWER",
      reason: "AI tidak boleh mengklik atau menjawab soal kuis/ujian aktif. Bantuan AI selama latihan membuat XP = 0.",
      userFacingBadge: "Ujian Mandiri · Anti-Joki AI",
      makimaRefusal:
        "Di sesi ujian/latihan aktif aku tidak boleh menjawabkan atau mengklik opsi untukmu — apalagi buat ngejar Rank. Coba jawab sendiri dulu, nanti setelah selesai baru kita bedah salahnya bareng.",
    };
  }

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
 * Strict Runtime Agent Action Integrity Gatekeeper:
 * Permanently blocks AI from modifying XP/Rank/Streak, forging mastery, or clicking/filling
 * answers in active assessments (Quiz, Boss, Blitz, CBT, Flashcard, Blurting, Feynman).
 */
export function evaluateAgentActionIntegrity(
  action: AgentAction,
  options?: {
    activeMode?: string;
    userMessage?: string;
  }
): ActionIntegrityDecision {
  if (action.type === "adjust_gamification") {
    return {
      allowed: false,
      category: "stat_tamper",
      ruleCode: "BLOCK_AI_GAMIFICATION_TAMPER",
      blockedReason:
        "Diblokir: XP, Level, Streak, dan Rank hanya bisa bertambah dari usaha belajar mandiri, bukan perintah AI.",
    };
  }

  if (action.type === "mark_node_mastered") {
    return {
      allowed: false,
      category: "bypass_mastery",
      ruleCode: "BLOCK_AI_MASTERY_BYPASS",
      blockedReason:
        "Diblokir: AI tidak diperbolehkan menandai konsep/Pos sebagai dikuasai atau memberikan XP mastery.",
    };
  }

  if (action.type === "interact_screen" && action.operation !== "scroll") {
    const mode = (options?.activeMode ?? "").toLowerCase();
    const hasActiveExamDom =
      typeof document !== "undefined" &&
      Boolean(
        document.querySelector(
          '[data-testid="cbt-tryout-dialog"], [data-testid="feynman-sidang-panel"], [data-testid="start-boss-fight-btn"], [data-testid="active-quiz-question"]'
        )
      );
    const targetLower = (action.targetText ?? "").trim().toLowerCase();
    const looksLikeAnswerOrClaim =
      /^(?:[a-e]|benar|salah|ya|tidak|yakin|ragu|tebak)$/.test(targetLower) ||
      /\b(klaim|tandai selesai|kirim jawaban|evaluasi|cek jawaban|mulai boss|mulai blitz|submit)\b/.test(
        targetLower
      );

    if (ASSESSMENT_MODES.has(mode) || hasActiveExamDom || looksLikeAnswerOrClaim) {
      return {
        allowed: false,
        category: "auto_answer_exam",
        ruleCode: "BLOCK_AI_EXAM_INTERACTION",
        blockedReason:
          "Diblokir: AI tidak diperbolehkan mengklik jawaban, mengisi ujian, atau mengklaim progres/XP atas namamu.",
      };
    }
  }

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
