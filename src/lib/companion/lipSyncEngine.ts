"use client";

import {
  buildIndonesianVisemeTimeline,
  resolveSyncedViseme,
  type LiveSpectralSample,
  type PhonemeViseme,
  type SpeechVisemeTimeline,
} from "@/lib/companion/speechViseme";
import type { EmotionType, SpeechTone } from "@/lib/companion/makimaPersona";

export interface LipSyncVoiceBands {
  low: number; // 120-450Hz (jaw openness / main vowel energy)
  mid: number; // 450-1600Hz (mid vowels e/i clarity)
  high: number; // 1600-4200Hz (fricatives s/t/k/f -> keep narrower)
  rms: number;
  openness: number; // continuous 0..1
  roundness: number; // continuous 0..1
}

export interface LipSyncFrameOutput {
  viseme: PhonemeViseme;
  openness: number;
  roundness: number;
  jawDrop: number; // 0..1 normalized (shader multiplies by 2.2px * uJawDropScale)
  browLift: number; // 0..1 normalized (shader multiplies by 1.4px)
  cheekRaise: number; // 0..1 normalized (shader multiplies by 1.0px)
  speechGlow: number; // 0..1 speech aura intensity behind silhouette
  preRollInhale: number; // 0..1 chest breath lift right before speech starts
  isClausePause: boolean;
  lowBand: number;
  midBand: number;
  highBand: number;
}

export interface LipSyncEngineState {
  // Asymmetric smoothed voice envelopes
  envLow: number;
  envMid: number;
  envHigh: number;
  envRms: number;
  prevRms: number;

  // Continuous lip geometry
  openness: number;
  roundness: number;

  // Viseme state machine with Schmitt-trigger hysteresis + co-articulation bridge
  currentViseme: PhonemeViseme;
  queuedTargetViseme: PhonemeViseme | null;
  holdElapsedSec: number;
  bridgeRemainingSec: number;
  isClausePause: boolean;

  // Pre-roll breath before first syllable (~100-140ms)
  preRollRemainingSec: number;
  preRollTotalSec: number;

  // Full-face micro-expression coupling (2nd-order brow/cheek spring)
  browSpringVal: number;
  browSpringVel: number;
  cheekRaiseVal: number;
  speechGlowVal: number;

  // Reusable zero-allocation output object
  output: LipSyncFrameOutput;
}

/**
 * Rich Indonesian Test Talk phrase covering bilabial closures (m/b/p),
 * rounded vowels (o/u), open vowels (a), narrow vowels (i/e), commas, and ellipses.
 */
export const TEST_TALK_LONG_PHRASE =
  "Halo sayang… coba tarik napas pelan, lalu perhatikan bibirku ya. Mulai dari huruf m, b, p yang merapat lembut, lalu vokal o, u yang membulat, a yang terbuka alami, serta e dan i yang manis… nah, sekarang materimu terasa jauh lebih hidup, kan?";

export const TEST_TALK_LONG_TIMELINE: SpeechVisemeTimeline =
  buildIndonesianVisemeTimeline(TEST_TALK_LONG_PHRASE);

export function createLipSyncEngineState(): LipSyncEngineState {
  return {
    envLow: 0,
    envMid: 0,
    envHigh: 0,
    envRms: 0,
    prevRms: 0,
    openness: 0,
    roundness: 0,
    currentViseme: "closed",
    queuedTargetViseme: null,
    holdElapsedSec: 0,
    bridgeRemainingSec: 0,
    isClausePause: false,
    preRollRemainingSec: 0,
    preRollTotalSec: 0.12,
    browSpringVal: 0,
    browSpringVel: 0,
    cheekRaiseVal: 0,
    speechGlowVal: 0,
    output: {
      viseme: "closed",
      openness: 0,
      roundness: 0,
      jawDrop: 0,
      browLift: 0,
      cheekRaise: 0,
      speechGlow: 0,
      preRollInhale: 0,
      isClausePause: false,
      lowBand: 0,
      midBand: 0,
      highBand: 0,
    },
  };
}

export function triggerLipSyncPreRoll(
  state: LipSyncEngineState,
  durationSec = 0.12
): void {
  state.preRollTotalSec = Math.max(0.08, Math.min(0.16, durationSec));
  state.preRollRemainingSec = state.preRollTotalSec;
}

/**
 * Zero-allocation 3-band FFT vocal analyzer:
 * - Low  (120-450 Hz): fundamental + open jaw energy
 * - Mid  (450-1600 Hz): vowel clarity (e/i/a formants)
 * - High (1600-4200 Hz): fricatives & sharp consonants (s/t/k/f -> narrow lip guard)
 */
export function computeVoiceBandsFromFft(
  freqData: Uint8Array,
  timeData: Uint8Array,
  sampleRate: number,
  fftSize: number,
  out: LipSyncVoiceBands
): void {
  const binHz = Math.max(1, sampleRate / Math.max(64, fftSize));
  const maxBin = freqData.length - 1;

  const lowStart = Math.max(1, Math.floor(120 / binHz));
  const lowEnd = Math.min(maxBin, Math.max(lowStart, Math.ceil(450 / binHz)));
  const midStart = Math.min(maxBin, Math.max(lowEnd + 1, Math.floor(450 / binHz)));
  const midEnd = Math.min(maxBin, Math.max(midStart, Math.ceil(1600 / binHz)));
  const highStart = Math.min(maxBin, Math.max(midEnd + 1, Math.floor(1600 / binHz)));
  const highEnd = Math.min(maxBin, Math.max(highStart, Math.ceil(4200 / binHz)));

  let lowSum = 0;
  for (let i = lowStart; i <= lowEnd; i++) lowSum += freqData[i];
  const low = Math.min(1, lowSum / (Math.max(1, lowEnd - lowStart + 1) * 185));

  let midSum = 0;
  for (let i = midStart; i <= midEnd; i++) midSum += freqData[i];
  const mid = Math.min(1, midSum / (Math.max(1, midEnd - midStart + 1) * 165));

  let highSum = 0;
  for (let i = highStart; i <= highEnd; i++) highSum += freqData[i];
  const high = Math.min(1, highSum / (Math.max(1, highEnd - highStart + 1) * 135));

  let sumSq = 0;
  for (let i = 0; i < timeData.length; i++) {
    const v = (timeData[i] - 128) / 128;
    sumSq += v * v;
  }
  const rms = Math.min(1, Math.sqrt(sumSq / Math.max(1, timeData.length)) * 5.0);

  // High fricative energy (s/t/k/f) narrows jaw opening slightly so lips don't flap wide on sibilants
  const fricativeGuard = Math.max(0, high - mid * 0.85) * 0.48;
  const openness = Math.max(
    0,
    Math.min(1, low * 0.56 + mid * 0.48 + rms * 0.24 - fricativeGuard)
  );
  const roundness = Math.max(
    0,
    Math.min(1, (low * 1.15 - high * 0.72) * (0.45 + 0.55 * rms))
  );

  out.low = low;
  out.mid = mid;
  out.high = high;
  out.rms = rms;
  out.openness = openness;
  out.roundness = roundness;
}

function asymDamp(curr: number, target: number, attackLambda: number, releaseLambda: number, dt: number): number {
  const lambda = target > curr ? attackLambda : releaseLambda;
  return curr + (target - curr) * (1 - Math.exp(-lambda * dt));
}

function isWideShape(v: PhonemeViseme): boolean {
  return v === "open" || v === "o";
}

function isClosedShape(v: PhonemeViseme): boolean {
  return v === "closed" || v === "smile";
}

/**
 * Zero-allocation frame step for realistic speech animation:
 * - Asymmetric envelope (fast attack ~20, smooth release ~11)
 * - Schmitt-trigger hysteresis + 70-90ms minimum viseme hold (zero lip chatter)
 * - Co-articulation bridge (`open/o <-> closed` always flows through `mid` for ~42ms)
 * - Breath pre-roll (~110ms) + coupled jaw drop, brow emphasis lift, cheek smile warmth, speech glow
 */
export function stepLipSyncEngine(
  state: LipSyncEngineState,
  sample: LiveSpectralSample,
  timeline: SpeechVisemeTimeline | null,
  isSpeaking: boolean,
  emotion: EmotionType,
  speechTone: SpeechTone,
  dt: number,
  enabled: boolean
): LipSyncFrameOutput {
  const out = state.output;
  const clampedDt = Math.min(Math.max(dt, 0.0005), 0.05);

  const active = enabled && isSpeaking;
  const rawRms = active ? Math.max(0, Math.min(1, sample.rms)) : 0;
  const rawLow = active ? Math.max(0, Math.min(1, sample.lowBand)) : 0;
  const rawMid = active ? Math.max(0, Math.min(1, sample.midBand)) : 0;
  const rawHigh = active ? Math.max(0, Math.min(1, sample.highBand)) : 0;

  state.prevRms = state.envRms;
  // Asymmetric vocal envelope: fast attack (20), gentle release (11)
  state.envRms = asymDamp(state.envRms, rawRms, 20, 11, clampedDt);
  state.envLow = asymDamp(state.envLow, rawLow, 20, 11, clampedDt);
  state.envMid = asymDamp(state.envMid, rawMid, 20, 11, clampedDt);
  state.envHigh = asymDamp(state.envHigh, rawHigh, 22, 12, clampedDt);

  const fricativeDamp = Math.max(0, state.envHigh - state.envMid * 0.85) * 0.44;
  const targetOpenness = active
    ? Math.max(
        0,
        Math.min(
          1,
          state.envLow * 0.54 + state.envMid * 0.46 + state.envRms * 0.22 - fricativeDamp
        )
      )
    : 0;
  const targetRoundness = active
    ? Math.max(
        0,
        Math.min(1, (state.envLow * 1.15 - state.envHigh * 0.72) * (0.45 + 0.55 * state.envRms))
      )
    : 0;

  state.openness = asymDamp(state.openness, targetOpenness, 20, 11, clampedDt);
  state.roundness = asymDamp(state.roundness, targetRoundness, 18, 10, clampedDt);

  // Breath pre-roll (~100-140ms before speech starts): subtle chest inhale + slight lip parting
  let preRollInhale = 0;
  if (state.preRollRemainingSec > 0) {
    state.preRollRemainingSec = Math.max(0, state.preRollRemainingSec - clampedDt);
    const p = 1 - state.preRollRemainingSec / Math.max(0.05, state.preRollTotalSec);
    preRollInhale = Math.sin(p * Math.PI);
  }

  const preferSmileRest =
    emotion === "happy" ||
    emotion === "proud" ||
    emotion === "joy" ||
    emotion === "tease" ||
    speechTone === "affectionate" ||
    speechTone === "proud" ||
    speechTone === "teasing";
  const restShape: PhonemeViseme = preferSmileRest ? "smile" : "closed";

  state.holdElapsedSec += clampedDt;

  // Handle co-articulation intermediate `mid` bridge (~42ms)
  if (state.bridgeRemainingSec > 0) {
    state.bridgeRemainingSec = Math.max(0, state.bridgeRemainingSec - clampedDt);
    if (state.bridgeRemainingSec <= 0 && state.queuedTargetViseme) {
      state.currentViseme = state.queuedTargetViseme;
      state.queuedTargetViseme = null;
      state.holdElapsedSec = 0;
    }
  } else if (preRollInhale > 0.35 && !active) {
    // Gentle lip parting right as Makima inhales before speaking
    state.currentViseme = "mid";
    state.isClausePause = false;
  } else if (!enabled || (!active && state.envRms < 0.045)) {
    // Transition smoothly to rest via `mid` if previously wide open
    if (isWideShape(state.currentViseme) && state.holdElapsedSec >= 0.045) {
      state.currentViseme = "mid";
      state.queuedTargetViseme = restShape;
      state.bridgeRemainingSec = 0.042;
      state.holdElapsedSec = 0;
    } else if (state.currentViseme !== restShape && state.holdElapsedSec >= 0.055) {
      state.currentViseme = restShape;
      state.holdElapsedSec = 0;
    }
    state.isClausePause = false;
  } else {
    // Fuse Indonesian phoneme timeline with live 3-band FFT formants
    const resolved = resolveSyncedViseme({
      timeline,
      sample: {
        rms: state.envRms,
        lowBand: state.envLow,
        midBand: state.envMid,
        highBand: state.envHigh,
        progress: sample.progress,
        charIndex: sample.charIndex,
      },
      preferSmileRest,
    });

    state.isClausePause = resolved.isClausePause || state.envRms < 0.105;

    // Schmitt-trigger hysteresis (enter threshold > exit threshold -> zero jitter at border volumes)
    let desired: PhonemeViseme = resolved.shape;
    const cur = state.currentViseme;
    const openVal = state.openness;
    const roundVal = state.roundness;

    if (isClosedShape(cur)) {
      // Must clearly exceed 0.17 to leave closed state (prevents noise chatter)
      if (!isClosedShape(desired) && openVal < 0.17 && state.envRms < 0.16) {
        desired = cur;
      }
    } else if (cur === "mid") {
      // Stay in mid until energy drops clearly below 0.11
      if (isClosedShape(desired) && openVal > 0.11 && state.envRms > 0.11 && !resolved.isClausePause) {
        desired = "mid";
      } else if (desired === "open" && openVal < 0.36) {
        desired = "mid";
      } else if (desired === "o" && roundVal < 0.34 && state.envLow < 0.38) {
        desired = "mid";
      }
    } else if (cur === "open") {
      if (desired === "mid" && openVal > 0.32) {
        desired = "open";
      }
    } else if (cur === "o") {
      if (desired === "open" && roundVal > 0.44 && state.envLow > state.envHigh * 1.15) {
        desired = "o";
      }
    }

    // Minimum hold ~68-88ms (slightly shorter on bilabial closures so m/b/p reads crisp)
    const minHoldSec = isClosedShape(desired) ? 0.058 : 0.072;
    if (desired !== cur && state.holdElapsedSec >= minHoldSec) {
      // Co-articulation rule: NEVER snap directly between wide (`open`/`o`) and `closed`/`smile`!
      if (
        (isWideShape(cur) && isClosedShape(desired)) ||
        (isClosedShape(cur) && isWideShape(desired))
      ) {
        state.currentViseme = "mid";
        state.queuedTargetViseme = desired;
        state.bridgeRemainingSec = 0.04;
        state.holdElapsedSec = 0;
      } else {
        state.currentViseme = desired;
        state.holdElapsedSec = 0;
      }
    }
  }

  // Full-face micro-expression coupling while speaking:
  // 1) Brow emphasis spring (omega=7.0, zeta=0.90) kicks gently on vocal energy spikes & exclamation emphasis
  const energyRise = Math.max(0, state.envRms - state.prevRms);
  const emphasisSpike =
    active && (energyRise > 0.045 || state.envRms > 0.52)
      ? Math.min(1, energyRise * 8.5 + (state.envRms > 0.52 ? 0.45 : 0))
      : 0;
  const browTarget =
    emotion === "angry" || speechTone === "stern"
      ? 0
      : Math.min(1, emphasisSpike * 0.85 + (speechTone === "surprised" ? 0.5 : 0));
  const browOmega = 7.0;
  const browZeta = 0.9;
  const browAcc =
    -browOmega * browOmega * (state.browSpringVal - browTarget) -
    2 * browZeta * browOmega * state.browSpringVel;
  state.browSpringVel += browAcc * clampedDt;
  state.browSpringVal = Math.max(
    0,
    Math.min(1, state.browSpringVal + state.browSpringVel * clampedDt)
  );

  // 2) Smiling cheek raise on warm/affectionate/proud/teasing/shy tones while speaking
  const isWarmVoice =
    speechTone === "affectionate" ||
    speechTone === "proud" ||
    speechTone === "teasing" ||
    speechTone === "shy" ||
    emotion === "happy" ||
    emotion === "joy";
  const cheekTarget = active && isWarmVoice ? 0.55 + state.openness * 0.45 : 0;
  state.cheekRaiseVal = asymDamp(state.cheekRaiseVal, cheekTarget, 7.5, 4.5, clampedDt);

  // 3) Subtle speech aura glow behind Makima's silhouette (smooth, zero bar flicker)
  const glowTarget = active ? Math.min(1, 0.25 + state.envRms * 0.95) : 0;
  state.speechGlowVal = asymDamp(state.speechGlowVal, glowTarget, 9.0, 5.0, clampedDt);

  // 4) Continuous jaw micro-drop derived from viseme + openness (0..1)
  const visemeJawWeight =
    state.currentViseme === "open"
      ? 0.95
      : state.currentViseme === "o"
      ? 0.82
      : state.currentViseme === "mid"
      ? 0.44
      : 0;
  const jawDrop = active
    ? Math.max(0, Math.min(1, visemeJawWeight * 0.6 + state.openness * 0.5))
    : preRollInhale * 0.2;

  out.viseme = state.currentViseme;
  out.openness = state.openness;
  out.roundness = state.roundness;
  out.jawDrop = jawDrop;
  out.browLift = state.browSpringVal;
  out.cheekRaise = state.cheekRaiseVal;
  out.speechGlow = state.speechGlowVal;
  out.preRollInhale = preRollInhale;
  out.isClausePause = state.isClausePause;
  out.lowBand = state.envLow;
  out.midBand = state.envMid;
  out.highBand = state.envHigh;

  return out;
}
