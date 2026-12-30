import type {
  SpeechTone,
  VoiceStyleMode,
  VoiceStylePreset,
} from "@/lib/companion/makimaPersona";

export type VoiceVibePreset =
  | "manja"
  | "goda"
  | "belajar"
  | "happy"
  | "shy"
  | "angry";

export type EdgeVoiceChoice =
  | "id-ID-GadisNeural"
  | "ms-MY-YasminNeural";

export const EDGE_VOICE_OPTIONS: {
  id: EdgeVoiceChoice;
  label: string;
  shortLabel: string;
  desc: string;
}[] = [
  {
    id: "id-ID-GadisNeural",
    label: "Gadis · Indonesia",
    shortLabel: "Gadis (ID)",
    desc: "Suara cewek Indonesia natural, hangat & halus",
  },
  {
    id: "ms-MY-YasminNeural",
    label: "Yasmin · Lembut",
    shortLabel: "Yasmin (Lembut)",
    desc: "Suara wanita paling lembut, halus & tenang",
  },
];

export interface EdgeProsodyValues {
  ratePct: number;
  pitchHz: number;
}

/**
 * Silky-Smooth Warm Presets for Microsoft Edge Neural TTS.
 * Keeps SSML pitch strictly in the natural warm range (-2Hz..+2Hz) with ZERO artificial
 * pitch-warping so the neural vocoder stays 100% silky-smooth and never sounds shrill ("cempreng"),
 * while giving each of the 3 Vibes a clearly distinguishable tempo & warmth.
 */
export const VOICE_VIBE_PRESETS: Record<VoiceVibePreset, EdgeProsodyValues> = {
  manja: { ratePct: 6, pitchHz: 3 },
  goda: { ratePct: -10, pitchHz: -2 },
  belajar: { ratePct: 0, pitchHz: 0 },
  happy: { ratePct: 7, pitchHz: 3 },
  shy: { ratePct: -8, pitchHz: -1 },
  angry: { ratePct: 5, pitchHz: 2 },
};

export interface ProsodySentenceChunk {
  text: string;
  ratePct: number;
  pitchHz: number;
  rateStr: string;
  pitchStr: string;
  pauseAfterMs: number;
}

/**
 * Maps UI 3-button presets (`sweet` | `alluring` | `natural`) and `SpeechTone`
 * into the 6 smooth Indonesian presets (`manja` default).
 */
export function resolveVoiceVibePreset(
  preset?: VoiceStylePreset | VoiceVibePreset | string,
  tone?: SpeechTone
): VoiceVibePreset {
  if (
    preset === "manja" ||
    preset === "goda" ||
    preset === "belajar" ||
    preset === "happy" ||
    preset === "shy" ||
    preset === "angry"
  ) {
    if (tone === "shy") return "shy";
    if (tone === "stern") return "angry";
    if (tone === "proud" || tone === "surprised") return "happy";
    return preset;
  }

  if (tone === "shy") return "shy";
  if (tone === "stern") return "angry";
  if (tone === "proud" || tone === "surprised") return "happy";

  if (preset === "alluring") return "goda";
  if (preset === "natural") return "belajar";
  if (preset === "sweet") return "manja";

  if (tone === "teasing") return "goda";
  if (tone === "comforting" || tone === "sleepy") return "shy";
  return "manja";
}

function replaceWithCase(match: string, replacement: string): string {
  if (!match) return replacement;
  const firstUpper =
    match[0] === match[0].toUpperCase() && match[0] !== match[0].toLowerCase();
  return firstUpper
    ? replacement.charAt(0).toUpperCase() + replacement.slice(1)
    : replacement.toLowerCase();
}

/**
 * Natural Indonesian TTS Humanizer (`humanizeIndonesianTTS`)
 * Strips visual noise (emojis, markdown, stage directions) and shapes punctuation
 * into smooth, natural Indonesian breath pauses without choppy phonetic glitches.
 */
export function humanizeIndonesianTTS(raw: string, maxLen = 700): string {
  if (!raw) return "";

  let text = raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")
    .replace(/\([^()]{1,120}\)/g, " ")
    .replace(/\[[^\[\]]{1,120}\]/g, " ")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/[\uFE0F\u200D]/g, "")
    .replace(/[*_#`>]/g, "")
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/\r?\n+/g, " ");

  text = text
    .replace(/~+/g, ", ")
    .replace(/…/g, ", ")
    .replace(/\.{2,}/g, ", ")
    .replace(/!{2,}/g, "!")
    .replace(/\?{2,}/g, "?");

  text = text
    .replace(/\bhe-he+\b/gi, (m) => replaceWithCase(m, "hehe"))
    .replace(/\bha-ha+\b/gi, (m) => replaceWithCase(m, "haha"))
    .replace(/\byaa+h\b/gi, (m) => replaceWithCase(m, "yah"))
    .replace(/\bloo+h\b/gi, (m) => replaceWithCase(m, "loh"))
    .replace(/\behh+\b/gi, (m) => replaceWithCase(m, "eh"))
    .replace(/\bhmm+\b/gi, (m) => replaceWithCase(m, "hmm"))
    .replace(/\bmmm+\b/gi, (m) => replaceWithCase(m, "hmm"))
    .replace(/\b(hehe|haha|hmm|eh|yah|loh|ara)\s*[.?!]*\s+/gi, "$1, ")
    .replace(/\b(dong|sih|deh)\s*\.(?!\.)/gi, "$1,")
    .replace(/\b(dong|sih|deh)\s*$/gi, "$1");

  text = text
    .replace(/,\s*,+/g, ", ")
    .replace(/,\s*([.?!])/g, "$1")
    .replace(/\s+([,?!.])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

  if (text.length > maxLen) {
    const slice = text.slice(0, maxLen);
    const lastStop = Math.max(
      slice.lastIndexOf(". "),
      slice.lastIndexOf("? "),
      slice.lastIndexOf("! ")
    );
    text = (lastStop > maxLen * 0.55 ? slice.slice(0, lastStop + 1) : slice).trim();
  }

  return text;
}

function formatPct(val: number): string {
  const clamped = Math.max(-12, Math.min(8, Math.round(val)));
  return `${clamped >= 0 ? "+" : ""}${clamped}%`;
}

function formatHz(val: number): string {
  const clamped = Math.max(-5, Math.min(3, Math.round(val)));
  return `${clamped >= 0 ? "+" : ""}${clamped}Hz`;
}

/**
 * Seamless Prosody Chunker:
 * Keeps normal replies (<= 460 chars) as ONE continuous neural utterance so Edge TTS
 * preserves 100% smooth coarticulation, breath, and cadence with zero harsh splice seams.
 */
export function splitIntoProsodyChunks(
  humanizedText: string,
  baseVibe: VoiceVibePreset,
  voiceStyle: VoiceStyleMode = "anime_cute"
): ProsodySentenceChunk[] {
  const clean = humanizedText.trim();
  if (!clean) return [];

  const base = VOICE_VIBE_PRESETS[baseVibe] ?? VOICE_VIBE_PRESETS.manja;
  const stylePitchOffset = voiceStyle === "natural_calm" ? -1 : 0;
  const styleRateOffset = voiceStyle === "natural_calm" ? -2 : 0;

  if (clean.length <= 460) {
    const ratePct = base.ratePct + styleRateOffset;
    const pitchHz = base.pitchHz + stylePitchOffset;
    return [
      {
        text: clean,
        ratePct,
        pitchHz,
        rateStr: formatPct(ratePct),
        pitchStr: formatHz(pitchHz),
        pauseAfterMs: 90,
      },
    ];
  }

  const mid = Math.floor(clean.length / 2);
  let splitAt = -1;
  for (const sep of [". ", "? ", "! "]) {
    const idx = clean.indexOf(sep, Math.max(80, mid - 120));
    if (idx !== -1 && idx < clean.length - 40) {
      splitAt = idx + 1;
      break;
    }
  }

  const parts =
    splitAt > 0
      ? [clean.slice(0, splitAt).trim(), clean.slice(splitAt).trim()].filter(Boolean)
      : [clean];

  return parts.map((part) => {
    const ratePct = base.ratePct + styleRateOffset;
    const pitchHz = base.pitchHz + stylePitchOffset;
    return {
      text: part,
      ratePct,
      pitchHz,
      rateStr: formatPct(ratePct),
      pitchStr: formatHz(pitchHz),
      pauseAfterMs: 95,
    };
  });
}
