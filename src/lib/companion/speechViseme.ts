"use client";

export type PhonemeViseme = "closed" | "smile" | "mid" | "open" | "o";

export interface VisemeSegment {
  /** Normalized position in utterance (0..1) */
  start: number;
  end: number;
  /** Original character index in normalized spoken text */
  charIndex: number;
  shape: PhonemeViseme;
  isPause: boolean;
  emphasis: boolean;
}

export interface SpeechVisemeTimeline {
  text: string;
  segments: VisemeSegment[];
}

export interface LiveSpectralSample {
  rms: number; // 0..1
  lowBand: number; // 0..1 (~200-900Hz: o/u/a warmth)
  midBand: number; // 0..1 (~900-2200Hz: a/e articulation)
  highBand: number; // 0..1 (~2200-5200Hz: i/e/s/c sibilance)
  progress: number; // 0..1 playback ratio
  charIndex: number; // >=0 when Web Speech API onboundary provides exact char offset
}

interface RawToken {
  charIndex: number;
  weight: number;
  shape: PhonemeViseme;
  isPause: boolean;
  emphasis: boolean;
}

/**
 * Parses Indonesian spoken text into a weighted phoneme-viseme timeline.
 * Accurately separates open 'a', rounded 'o/u/w', narrow 'e/i/y/s/c',
 * bilabial closures 'm/p/b', and breath pauses on punctuation/ellipses.
 */
export function buildIndonesianVisemeTimeline(
  rawText: string
): SpeechVisemeTimeline {
  const text = rawText.trim();
  if (!text) {
    return { text: "", segments: [] };
  }

  const tokens: RawToken[] = [];
  let i = 0;

  while (i < text.length) {
    const ch = text[i];
    const lower = ch.toLowerCase();

    // Ellipsis ("..." or "…") -> lingering intimate pause
    if (ch === "…" || text.slice(i, i + 3) === "...") {
      tokens.push({
        charIndex: i,
        weight: 2.8,
        shape: "closed",
        isPause: true,
        emphasis: true,
      });
      i += ch === "…" ? 1 : 3;
      continue;
    }

    // Sentence boundaries (., !, ?) -> clear breath pause + expressive emphasis
    if (ch === "." || ch === "!" || ch === "?") {
      tokens.push({
        charIndex: i,
        weight: 2.3,
        shape: "closed",
        isPause: true,
        emphasis: ch === "!" || ch === "?",
      });
      i += 1;
      continue;
    }

    // Clause boundaries (,, ;, :, —) -> soft short pause
    if (ch === "," || ch === ";" || ch === ":" || ch === "—") {
      tokens.push({
        charIndex: i,
        weight: 1.45,
        shape: "closed",
        isPause: true,
        emphasis: false,
      });
      i += 1;
      continue;
    }

    // Word spaces -> tiny articulation gap
    if (/\s/.test(ch)) {
      tokens.push({
        charIndex: i,
        weight: 0.38,
        shape: "closed",
        isPause: false,
        emphasis: false,
      });
      i += 1;
      continue;
    }

    // Indonesian diphthongs: "au" -> open->o, "ai"/"ei" -> open/mid->mid, "oi" -> o->mid
    const pair = text.slice(i, i + 2).toLowerCase();
    if (pair === "au") {
      tokens.push({ charIndex: i, weight: 0.95, shape: "open", isPause: false, emphasis: false });
      tokens.push({ charIndex: i + 1, weight: 0.85, shape: "o", isPause: false, emphasis: false });
      i += 2;
      continue;
    }
    if (pair === "ai") {
      tokens.push({ charIndex: i, weight: 0.9, shape: "open", isPause: false, emphasis: false });
      tokens.push({ charIndex: i + 1, weight: 0.8, shape: "mid", isPause: false, emphasis: false });
      i += 2;
      continue;
    }
    if (pair === "ng" || pair === "ny" || pair === "sy") {
      tokens.push({
        charIndex: i,
        weight: 0.42,
        shape: "mid",
        isPause: false,
        emphasis: false,
      });
      i += 2;
      continue;
    }

    // Core vowels
    if (lower === "a") {
      tokens.push({
        charIndex: i,
        weight: 1.4,
        shape: "open",
        isPause: false,
        emphasis: false,
      });
    } else if (lower === "o" || lower === "u") {
      tokens.push({
        charIndex: i,
        weight: 1.32,
        shape: "o",
        isPause: false,
        emphasis: false,
      });
    } else if (lower === "e" || lower === "i") {
      tokens.push({
        charIndex: i,
        weight: 1.18,
        shape: "mid",
        isPause: false,
        emphasis: false,
      });
    } else if (lower === "m" || lower === "p" || lower === "b") {
      // Bilabial lip closure: visibly seals lips right before releasing the vowel
      tokens.push({
        charIndex: i,
        weight: 0.52,
        shape: "closed",
        isPause: false,
        emphasis: false,
      });
    } else if (lower === "w") {
      tokens.push({
        charIndex: i,
        weight: 0.62,
        shape: "o",
        isPause: false,
        emphasis: false,
      });
    } else if (
      lower === "s" ||
      lower === "c" ||
      lower === "z" ||
      lower === "y" ||
      lower === "f" ||
      lower === "v"
    ) {
      tokens.push({
        charIndex: i,
        weight: 0.46,
        shape: "mid",
        isPause: false,
        emphasis: false,
      });
    } else if (/[a-z]/.test(lower)) {
      // Alveolar/velar consonants blend gently into mid transition
      tokens.push({
        charIndex: i,
        weight: 0.34,
        shape: "mid",
        isPause: false,
        emphasis: false,
      });
    }

    i += 1;
  }

  const totalWeight = tokens.reduce((acc, t) => acc + t.weight, 0);
  if (totalWeight <= 0) return { text, segments: [] };

  let cursor = 0;
  const segments: VisemeSegment[] = tokens.map((t) => {
    const start = cursor / totalWeight;
    cursor += t.weight;
    const end = cursor / totalWeight;
    return {
      start,
      end,
      charIndex: t.charIndex,
      shape: t.shape,
      isPause: t.isPause,
      emphasis: t.emphasis,
    };
  });

  return { text, segments };
}

/**
 * Looks up the active phoneme segment by playback progress (0..1) or Web Speech charIndex.
 */
function findActiveSegment(
  timeline: SpeechVisemeTimeline | null,
  progress: number,
  charIndex: number
): VisemeSegment | null {
  if (!timeline || timeline.segments.length === 0) return null;
  const segs = timeline.segments;

  if (charIndex >= 0) {
    // Web Speech API onboundary supplies exact char offset in text
    let best = segs[0];
    for (let i = 0; i < segs.length; i++) {
      if (segs[i].charIndex <= charIndex) best = segs[i];
      else break;
    }
    return best;
  }

  const clamped = Math.max(0, Math.min(0.9999, progress));
  // Binary search across sorted [start, end) intervals
  let lo = 0;
  let hi = segs.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const s = segs[mid];
    if (clamped < s.start) hi = mid - 1;
    else if (clamped >= s.end) lo = mid + 1;
    else return s;
  }
  return segs[Math.min(segs.length - 1, Math.max(0, lo))];
}

/**
 * Hybrid Audio-Phoneme + Real-Time FFT Formant Viseme Resolver.
 * Guarantees:
 * 1. Mouth closes immediately during actual audio silences (zero flapping during pauses).
 * 2. Vowel shapes match spoken Indonesian syllables ('a' -> open, 'o/u' -> o, 'e/i' -> mid, 'm/p/b' -> closed).
 * 3. Real-time AnalyserNode FFT formant ratios refine openness & prevent drift on long sentences.
 */
export function resolveSyncedViseme(params: {
  timeline: SpeechVisemeTimeline | null;
  sample: LiveSpectralSample;
  preferSmileRest: boolean;
}): {
  shape: PhonemeViseme;
  isClausePause: boolean;
  hasEmphasis: boolean;
} {
  const { timeline, sample, preferSmileRest } = params;
  const { rms, lowBand, midBand, highBand, progress, charIndex } = sample;
  const restShape: PhonemeViseme = preferSmileRest ? "smile" : "closed";

  // 1. Strict Voice Activity Gate: close lips cleanly during actual silence/breaths
  if (rms < 0.055) {
    return { shape: restShape, isClausePause: true, hasEmphasis: false };
  }

  const seg = findActiveSegment(timeline, progress, charIndex);

  // 2. If timeline exists, fuse exact Indonesian phoneme with live spectral energy
  if (seg) {
    if (seg.isPause && rms < 0.24) {
      return {
        shape: restShape,
        isClausePause: true,
        hasEmphasis: seg.emphasis,
      };
    }

    // Soft whisper / trailing syllable: soften wide 'open' to 'mid' so lips stay delicate
    if (rms < 0.16) {
      return {
        shape: seg.shape === "closed" ? "closed" : "mid",
        isClausePause: false,
        hasEmphasis: seg.emphasis,
      };
    }

    // Live FFT formant cross-check so real audio overrides minor TTS pacing variance
    if (seg.shape === "closed") {
      // If speaker is loudly vocalizing right now (timing slightly ahead/behind), follow live FFT
      if (rms > 0.34) {
        if (lowBand > highBand * 1.38 && lowBand > midBand * 1.05) {
          return { shape: "o", isClausePause: false, hasEmphasis: seg.emphasis };
        }
        return {
          shape: rms > 0.48 ? "open" : "mid",
          isClausePause: false,
          hasEmphasis: seg.emphasis,
        };
      }
      return { shape: "closed", isClausePause: false, hasEmphasis: seg.emphasis };
    }

    if (seg.shape === "o") {
      // Rounded vowel 'o'/'u': keep 'o' unless crisp high sibilant clearly dominates
      if (highBand > lowBand * 1.65 && rms < 0.42) {
        return { shape: "mid", isClausePause: false, hasEmphasis: seg.emphasis };
      }
      return { shape: "o", isClausePause: false, hasEmphasis: seg.emphasis };
    }

    if (seg.shape === "open") {
      // Open vowel 'a': modulate between 'mid' (soft) and 'open' (clear/loud)
      if (rms < 0.25) {
        return { shape: "mid", isClausePause: false, hasEmphasis: seg.emphasis };
      }
      return { shape: "open", isClausePause: false, hasEmphasis: seg.emphasis };
    }

    // seg.shape === "mid" ('e', 'i', consonants)
    if (rms > 0.62 && midBand > highBand * 1.25) {
      return { shape: "open", isClausePause: false, hasEmphasis: seg.emphasis };
    }
    if (rms > 0.56 && lowBand > highBand * 1.55) {
      return { shape: "o", isClausePause: false, hasEmphasis: seg.emphasis };
    }
    return { shape: "mid", isClausePause: false, hasEmphasis: seg.emphasis };
  }

  // 3. Fallback when no text timeline is present: pure audioLevel (0..1) + FFT classification
  if (rms < 0.14) {
    return { shape: restShape, isClausePause: false, hasEmphasis: false };
  }
  if (rms > 0.7) {
    return { shape: "o", isClausePause: false, hasEmphasis: false };
  }
  if (rms >= 0.38) {
    if (lowBand > highBand * 1.45 && lowBand > midBand * 1.15 && rms > 0.56) {
      return { shape: "o", isClausePause: false, hasEmphasis: false };
    }
    return { shape: "open", isClausePause: false, hasEmphasis: false };
  }
  return { shape: "mid", isClausePause: false, hasEmphasis: false };
}

/**
 * Deterministic Syllable Lip-Sync Oscillator for Web Speech API fallback.
 * Chrome/Edge `id-ID` voices often omit `onboundary` events; this derives
 * reproducible vowel-driven audio levels & viseme progress directly from
 * the normalized spoken text's vowels (`a/e/i/o/u`) and punctuation pauses.
 */
export function sampleDeterministicSyllableLipSync(params: {
  spokenText: string;
  elapsedSec: number;
  rate: number;
  lastBoundaryCharIndex: number;
  lastBoundaryAtSec: number;
}): LiveSpectralSample {
  const {
    spokenText,
    elapsedSec,
    rate,
    lastBoundaryCharIndex,
    lastBoundaryAtSec,
  } = params;
  const clean = spokenText.trim();
  if (!clean) {
    return {
      rms: 0,
      lowBand: 0,
      midBand: 0,
      highBand: 0,
      progress: 0,
      charIndex: -1,
    };
  }

  // Approximate natural Indonesian speech rate (~13.5 chars/sec at rate=1.0)
  const charsPerSec = Math.max(8, 13.5 * Math.max(0.7, Math.min(1.5, rate)));
  const estDurationSec = Math.max(0.75, clean.length / charsPerSec);

  let effectiveCharFloat = elapsedSec * charsPerSec;
  if (lastBoundaryCharIndex >= 0 && elapsedSec - lastBoundaryAtSec < 1.2) {
    // Anchor to real onboundary offset and advance smoothly from there
    effectiveCharFloat =
      lastBoundaryCharIndex + Math.max(0, elapsedSec - lastBoundaryAtSec) * charsPerSec;
  }

  const charIdx = Math.min(clean.length - 1, Math.max(0, Math.floor(effectiveCharFloat)));
  const progress = Math.max(0, Math.min(0.999, effectiveCharFloat / Math.max(1, clean.length)));
  const ch = clean[charIdx]?.toLowerCase() ?? " ";

  // Smooth deterministic syllable wave (peaks mid-syllable, dips at boundaries)
  const frac = effectiveCharFloat - Math.floor(effectiveCharFloat);
  const syllableEnv = 0.58 + 0.42 * Math.sin(frac * Math.PI);

  if (ch === "." || ch === "," || ch === "!" || ch === "?" || ch === "…" || ch === ";" || ch === ":") {
    return {
      rms: 0.03,
      lowBand: 0.02,
      midBand: 0.02,
      highBand: 0.02,
      progress,
      charIndex: charIdx,
    };
  }
  if (/\s/.test(ch)) {
    return {
      rms: 0.06,
      lowBand: 0.04,
      midBand: 0.05,
      highBand: 0.04,
      progress,
      charIndex: charIdx,
    };
  }
  if (ch === "m" || ch === "p" || ch === "b") {
    return {
      rms: 0.07,
      lowBand: 0.05,
      midBand: 0.06,
      highBand: 0.05,
      progress,
      charIndex: charIdx,
    };
  }
  if (ch === "o" || ch === "u" || ch === "w") {
    const level = Math.min(0.92, 0.78 * syllableEnv);
    return {
      rms: level,
      lowBand: 0.82 * syllableEnv,
      midBand: 0.36 * syllableEnv,
      highBand: 0.14 * syllableEnv,
      progress,
      charIndex: charIdx,
    };
  }
  if (ch === "a") {
    const level = Math.min(0.68, 0.58 * syllableEnv);
    return {
      rms: level,
      lowBand: 0.36 * syllableEnv,
      midBand: 0.74 * syllableEnv,
      highBand: 0.22 * syllableEnv,
      progress,
      charIndex: charIdx,
    };
  }
  if (ch === "e" || ch === "i" || ch === "y") {
    const level = Math.min(0.36, 0.31 * syllableEnv);
    return {
      rms: level,
      lowBand: 0.16 * syllableEnv,
      midBand: 0.48 * syllableEnv,
      highBand: 0.66 * syllableEnv,
      progress,
      charIndex: charIdx,
    };
  }

  // Consonants bridge smoothly toward the nearest upcoming vowel within 2 chars
  const next1 = clean[charIdx + 1]?.toLowerCase() ?? "";
  const next2 = clean[charIdx + 2]?.toLowerCase() ?? "";
  const upcoming = next1 === "a" || next1 === "o" || next1 === "u" || next1 === "e" || next1 === "i"
    ? next1
    : next2;
  const baseRms =
    upcoming === "o" || upcoming === "u"
      ? 0.44
      : upcoming === "a"
      ? 0.38
      : 0.24;
  const level = Math.min(0.85, baseRms * syllableEnv * (elapsedSec > estDurationSec * 1.15 ? 0.5 : 1));
  return {
    rms: level,
    lowBand: (upcoming === "o" || upcoming === "u" ? 0.55 : 0.25) * syllableEnv,
    midBand: 0.45 * syllableEnv,
    highBand: (upcoming === "e" || upcoming === "i" ? 0.52 : 0.28) * syllableEnv,
    progress,
    charIndex: charIdx,
  };
}

/** Built-in ~4.2s Indonesian demo phrase for `Test Talk` to showcase phrase-based choreography */
export const TEST_TALK_DEMO_PHRASE =
  "Halo sayang… tarik napas sebentar ya. Pelan-pelan saja, aku selalu di sini menemani kamu belajar sampai benar-benar paham.";
export const TEST_TALK_DEMO_TIMELINE = buildIndonesianVisemeTimeline(
  TEST_TALK_DEMO_PHRASE
);
