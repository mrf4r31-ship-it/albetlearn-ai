"use client";

import type {
  EmotionType,
  GazeHint,
  GestureType,
  SpeechTone,
} from "@/lib/companion/makimaPersona";
import type { VisualPoseId } from "@/lib/companion/manifest";
import { getPoseFaceRig } from "@/lib/companion/faceRigConfig";

/**
 * Multi-Layer Biomechanical Animation Axes:
 * 1. BaseStance: idle | idle_lip | side | think | think_alt
 * 2. MoodLayer: calm | warm | teasing | shy | pout | proud | sleepy
 * 3. SpeakingAccent: none | soft_nod | head_tilt | lean_in | shoulder_lift
 * 4. AmbientMicroBehavior: stillness windows (4-9s), 3-period layered drift (4.1/6.7/11.3s),
 *    micro-saccades (>3.5s idle, ~40ms dart, 2-4.5s hold), asymmetric procedural blink
 */
export type BaseStance = "idle" | "idle_lip" | "side" | "think" | "think_alt";

export type MoodLayer =
  | "calm"
  | "warm"
  | "teasing"
  | "shy"
  | "pout"
  | "proud"
  | "sleepy";

export type SpeakingAccent =
  | "none"
  | "soft_nod"
  | "head_tilt"
  | "lean_in"
  | "shoulder_lift";

export interface WeightedOption<T> {
  value: T;
  weight: number;
}

/**
 * Weighted random selector with a 3-entry anti-repeat ring buffer.
 * Guarantees organic, non-repetitive pose & accent combinations.
 */
export class AntiRepeatWeightedSelector<T> {
  private readonly history: T[] = [];
  private readonly maxHistory: number;

  constructor(maxHistory = 3) {
    this.maxHistory = maxHistory;
  }

  pick(options: readonly WeightedOption<T>[]): T {
    if (options.length === 0) {
      throw new Error("AntiRepeatWeightedSelector requires at least 1 option");
    }
    if (options.length === 1) return options[0].value;

    const recentWindow = Math.min(this.maxHistory, options.length - 1);
    const blocked = new Set(this.history.slice(-recentWindow));
    const filtered = options.filter(
      (opt) => !blocked.has(opt.value) && opt.weight > 0
    );
    const pool =
      filtered.length > 0
        ? filtered
        : options.filter((opt) => opt.weight > 0);
    const activePool = pool.length > 0 ? pool : options;

    const totalWeight = activePool.reduce(
      (sum, item) => sum + Math.max(0.01, item.weight),
      0
    );
    let r = Math.random() * totalWeight;
    let chosen = activePool[activePool.length - 1].value;

    for (const item of activePool) {
      r -= Math.max(0.01, item.weight);
      if (r <= 0) {
        chosen = item.value;
        break;
      }
    }

    this.history.push(chosen);
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }
    return chosen;
  }
}

/** Maps active companion emotion/pose/tone into the canonical MoodLayer axis */
export function resolveMoodLayer(
  visualPose: VisualPoseId,
  emotion: EmotionType,
  gesture: GestureType,
  speechTone: SpeechTone
): MoodLayer {
  if (visualPose === "sleepy") return "sleepy";
  if (
    visualPose === "pout" ||
    emotion === "pout" ||
    emotion === "angry" ||
    gesture === "pout" ||
    gesture === "warn" ||
    speechTone === "stern"
  ) {
    return "pout";
  }
  if (
    visualPose === "celebrate" ||
    visualPose === "praise_clap" ||
    emotion === "proud" ||
    emotion === "joy" ||
    gesture === "celebrate" ||
    gesture === "praise" ||
    speechTone === "proud"
  ) {
    return "proud";
  }
  if (
    visualPose === "shy" ||
    visualPose === "startle" ||
    emotion === "shy" ||
    gesture === "shy" ||
    speechTone === "surprised"
  ) {
    return "shy";
  }
  if (
    visualPose === "tease" ||
    emotion === "tease" ||
    emotion === "winking" ||
    gesture === "tease" ||
    speechTone === "teasing"
  ) {
    return "teasing";
  }
  if (
    visualPose === "smile" ||
    emotion === "happy" ||
    speechTone === "affectionate"
  ) {
    return "warm";
  }
  return "calm";
}

/** Maps active visualPose onto its BaseStance family */
export function resolveBaseStance(visualPose: VisualPoseId): BaseStance {
  if (visualPose === "side") return "side";
  if (visualPose === "think") return "think";
  if (visualPose === "think_alt") return "think_alt";
  if (visualPose === "idle_lip") return "idle_lip";
  return "idle";
}

/**
 * Picks the next natural idle stance (`idle ↔ idle_lip ↔ side ↔ think`, plus occasional
 * `smile` on warm mood or `sleepy` late at night 23:00–04:59) using a 3-item anti-repeat ring buffer.
 */
export function pickNextIdleStance(
  selector: AntiRepeatWeightedSelector<VisualPoseId>,
  params: {
    hour: number;
    moodLayer: MoodLayer;
    includeAlt?: boolean;
  }
): VisualPoseId {
  const isLateNight = params.hour >= 23 || params.hour < 5;
  const warmBoost =
    params.moodLayer === "warm" || params.moodLayer === "proud" ? 1.45 : 0.65;

  const options: WeightedOption<VisualPoseId>[] = [
    { value: "idle", weight: 2.2 },
    { value: "idle_lip", weight: 2.0 },
    { value: "side", weight: 1.55 },
    { value: "think", weight: 1.35 },
    { value: "smile", weight: warmBoost },
  ];

  if (params.includeAlt) {
    options.push({ value: "think_alt", weight: 0.95 });
  }
  if (isLateNight) {
    options.push({ value: "sleepy", weight: 2.35 });
  }

  return selector.pick(options);
}

/** Internal state of the multi-layer organic Animation Director */
export interface AnimationDirectorState {
  elapsed: number;
  /** Random per-session phase offsets so no two sessions ever trace the exact same drift curve */
  phaseA: number;
  phaseB: number;
  phaseC: number;
  phaseSlow: number;

  /** Natural Stillness Window (~4-9s poised calm alternating with gentle drift) */
  stillnessActive: boolean;
  stillnessTimer: number;
  stillnessBlend: number; // 1 = poised stillness, 0 = gentle drift

  /** Gaze micro-saccades (active when user cursor is idle > 3.5s) */
  saccadeTargetX: number;
  saccadeTargetY: number;
  saccadeCurrentX: number;
  saccadeCurrentY: number;
  saccadeHoldTimer: number;
  saccadeBurstTimer: number; // ~40ms fast dart window
  cursorBlend: number; // 1 = live user cursor, 0 = director micro-saccades

  /** Asymmetric procedural blink controller (left/right 12..28ms offset + 220ms pose-transition guard) */
  procBlinkPhase: "idle" | "closing" | "closed" | "opening";
  procBlinkTimer: number;
  procBlinkCloseDur: number;
  procBlinkHoldDur: number;
  procBlinkOpenDur: number;
  procBlinkNextIn: number;
  procBlinkDoubleQueued: boolean;
  procBlinkLeadRight: boolean;
  procBlinkLeftVal: number;
  procBlinkRightVal: number;
  /** Suppresses procedural blink to 0 for ~220ms during pose cross-dissolves across mismatched tiltDeg */
  transitionBlinkSuppressTimer: number;

  /** Phrase-based speaking choreography (lean-in, peak micro-nod >1.3s, >180ms pause hold, post-speech exhale/smile) */
  speakingAccent: SpeakingAccent;
  accentTimer: number;
  sinceLastNodSec: number;
  silenceDurationSec: number;
  speechDurationSec: number;
  wasSpeaking: boolean;
  prevAudioLevel: number;
  speechBreathBoost: number;
  softExhaleTimer: number;
  postSpeechSmileTimer: number;
  speechAccentTilt: number;
  speechAccentLean: number;
  speechAccentShoulder: number;
  accentSign: number;
  accentSelector: AntiRepeatWeightedSelector<SpeakingAccent>;
}

export function createAnimationDirectorState(): AnimationDirectorState {
  return {
    elapsed: 0,
    phaseA: Math.random() * Math.PI * 2,
    phaseB: Math.random() * Math.PI * 2,
    phaseC: Math.random() * Math.PI * 2,
    phaseSlow: Math.random() * Math.PI * 2,

    stillnessActive: true,
    stillnessTimer: 4.5 + Math.random() * 4.0,
    stillnessBlend: 0.75,

    saccadeTargetX: 0,
    saccadeTargetY: 0,
    saccadeCurrentX: 0,
    saccadeCurrentY: 0,
    saccadeHoldTimer: 2.2 + Math.random() * 2.0,
    saccadeBurstTimer: 0,
    cursorBlend: 0,

    procBlinkPhase: "idle",
    procBlinkTimer: 0,
    procBlinkCloseDur: 0.045,
    procBlinkHoldDur: 0.095,
    procBlinkOpenDur: 0.055,
    procBlinkNextIn: 2.8 + Math.random() * 2.4,
    procBlinkDoubleQueued: false,
    procBlinkLeadRight: false,
    procBlinkLeftVal: 0,
    procBlinkRightVal: 0,
    transitionBlinkSuppressTimer: 0,

    speakingAccent: "none",
    accentTimer: 0,
    sinceLastNodSec: 0.8,
    silenceDurationSec: 0,
    speechDurationSec: 0,
    wasSpeaking: false,
    prevAudioLevel: 0,
    speechBreathBoost: 0,
    softExhaleTimer: 0,
    postSpeechSmileTimer: 0,
    speechAccentTilt: 0,
    speechAccentLean: 0,
    speechAccentShoulder: 0,
    accentSign: 1,
    accentSelector: new AntiRepeatWeightedSelector<SpeakingAccent>(3),
  };
}

/** Called whenever a pose transition begins — suppresses procedural eyelids for ~220ms */
export function notifyDirectorPoseTransition(
  dir: AnimationDirectorState,
  isDifferentSilhouette: boolean
): void {
  if (isDifferentSilhouette) {
    dir.transitionBlinkSuppressTimer = 0.22;
    dir.procBlinkLeftVal = 0;
    dir.procBlinkRightVal = 0;
  }
}

/** Triggers an immediate asymmetric procedural blink (e.g. from Test Blink or touch) */
export function triggerDirectorProceduralBlink(
  dir: AnimationDirectorState,
  cozy = false
): void {
  dir.procBlinkPhase = "closing";
  dir.procBlinkTimer = 0;
  dir.procBlinkCloseDur = cozy ? 0.088 : 0.052;
  dir.procBlinkHoldDur = cozy ? 0.22 : 0.042;
  dir.procBlinkOpenDur = cozy ? 0.14 : 0.115;
  dir.procBlinkDoubleQueued = false;
  dir.procBlinkLeadRight = Math.random() < 0.5;
}

export interface AnimationDirectorInput {
  dt: number;
  visualPose: VisualPoseId;
  emotion: EmotionType;
  gesture: GestureType;
  speechTone: SpeechTone;
  gazeHint?: GazeHint;
  isSpeaking: boolean;
  audioLevel: number; // 0..1 smoothed rms
  isClausePause: boolean;
  cursorX: number; // -1..1
  cursorY: number; // -1..1
  /** Seconds since the user last moved the mouse/pointer */
  cursorIdleSec: number;
  /** User setting "Intensitas Gerak Alami" (0..1) */
  naturalness: number;
  /** User setting "Intensitas Gerak" (0..1) */
  motionScale: number;
  floatingEnabled: boolean;
  autoBlinkEnabled: boolean;
  reducedMotion: boolean;
}

export interface AnimationDirectorOutput {
  baseStance: BaseStance;
  moodLayer: MoodLayer;
  speakingAccent: SpeakingAccent;
  stillnessBlend: number;

  /** Organic 3-frequency incommensurate layered drift (4.1s, 6.7s, 11.3s; floatY ±5px, floatX ±2px) */
  levitateX: number;
  levitateY: number;
  levitateRotDeg: number;
  headSwayX: number;
  headSwayTiltDeg: number;
  hairBreezeX: number;
  hairBreezeY: number;
  breathDriftMul: number;

  /** Gaze targets blended seamlessly between user cursor & natural micro-saccades */
  gazeLookX: number;
  gazeLookY: number;
  eyeSaccadeX: number;
  eyeSaccadeY: number;

  /** Asymmetric procedural blink values per eye (0..1), 0 during 220ms pose transitions & disabled eyes */
  procBlinkLeft: number;
  procBlinkRight: number;

  /** Phrase-based speaking choreography outputs */
  speechBreathBoost: number;
  speechNodImpulse: number;
  speechAccentTiltDeg: number;
  speechAccentLean: number; // 0..1 (1 = warm +0.012 scale, -2px lean-in)
  speechAccentShoulder: number; // positive = subtle lift, negative = soft exhale drop
  softExhaleBoost: number; // 0..0.38 extra breath depth after finishing long phrase
  holdSmilePostSpeech: boolean;
  triggerPostSpeechBlink: boolean;
}

function expDamp(curr: number, target: number, lambda: number, dt: number): number {
  return curr + (target - curr) * (1 - Math.exp(-lambda * dt));
}

function pickContextualSaccadeTarget(
  stance: BaseStance,
  mood: MoodLayer,
  isSpeaking: boolean
): { x: number; y: number } {
  if (stance === "side") {
    // Glance gently toward left workspace content area
    return {
      x: -0.36 + Math.random() * 0.22,
      y: -0.05 + Math.random() * 0.18,
    };
  }
  if (stance === "think" || stance === "think_alt") {
    // Slightly downward or thoughtful side glance
    const lookDown = Math.random() < 0.6;
    return {
      x: (Math.random() < 0.5 ? -1 : 1) * (0.14 + Math.random() * 0.22),
      y: lookDown ? 0.1 + Math.random() * 0.16 : -(0.1 + Math.random() * 0.12),
    };
  }
  if (mood === "shy") {
    return {
      x: (Math.random() - 0.5) * 0.26,
      y: 0.08 + Math.random() * 0.16,
    };
  }
  if (mood === "sleepy") {
    return {
      x: (Math.random() - 0.5) * 0.16,
      y: 0.08 + Math.random() * 0.12,
    };
  }
  if (isSpeaking) {
    // Calm conversational eye contact with subtle micro-shifts
    return {
      x: (Math.random() - 0.5) * 0.22,
      y: (Math.random() - 0.5) * 0.12,
    };
  }
  // Poised fixation around center/slightly left toward user workspace
  return {
    x: -0.05 + (Math.random() - 0.5) * 0.36,
    y: (Math.random() - 0.5) * 0.2,
  };
}

const PHRASE_PEAK_ACCENTS: Record<
  MoodLayer,
  readonly WeightedOption<SpeakingAccent>[]
> = {
  calm: [
    { value: "soft_nod", weight: 2.3 },
    { value: "head_tilt", weight: 1.6 },
    { value: "shoulder_lift", weight: 0.9 },
  ],
  warm: [
    { value: "soft_nod", weight: 2.2 },
    { value: "head_tilt", weight: 1.8 },
    { value: "lean_in", weight: 1.1 },
  ],
  teasing: [
    { value: "head_tilt", weight: 2.4 },
    { value: "soft_nod", weight: 1.3 },
    { value: "lean_in", weight: 1.2 },
  ],
  shy: [
    { value: "head_tilt", weight: 2.1 },
    { value: "soft_nod", weight: 1.5 },
  ],
  pout: [
    { value: "head_tilt", weight: 1.8 },
    { value: "shoulder_lift", weight: 1.5 },
    { value: "soft_nod", weight: 1.1 },
  ],
  proud: [
    { value: "soft_nod", weight: 2.4 },
    { value: "shoulder_lift", weight: 1.6 },
    { value: "head_tilt", weight: 1.1 },
  ],
  sleepy: [
    { value: "head_tilt", weight: 1.6 },
    { value: "soft_nod", weight: 1.1 },
  ],
};

/**
 * Steps the biomechanical multi-layer Animation Director once per rAF frame.
 */
export function stepAnimationDirector(
  dir: AnimationDirectorState,
  input: AnimationDirectorInput
): AnimationDirectorOutput {
  const dt = Math.min(Math.max(input.dt, 0.0001), 0.05);
  dir.elapsed += dt;

  const baseStance = resolveBaseStance(input.visualPose);
  const moodLayer = resolveMoodLayer(
    input.visualPose,
    input.emotion,
    input.gesture,
    input.speechTone
  );
  const faceRig = getPoseFaceRig(input.visualPose);

  const naturalness = input.reducedMotion
    ? 0
    : Math.max(0, Math.min(1, input.naturalness));
  const motion = input.reducedMotion
    ? 0
    : Math.max(0, Math.min(1, input.motionScale));
  const organicScale = motion * (0.2 + 0.8 * naturalness);

  // 1. Natural Stillness Window (~4-9s calm stillness alternating with ~5-9s gentle drift)
  dir.stillnessTimer -= dt;
  if (dir.stillnessTimer <= 0) {
    dir.stillnessActive = !dir.stillnessActive;
    dir.stillnessTimer = dir.stillnessActive
      ? 4.0 + Math.random() * 5.0 // 4..9s poised stillness
      : 5.0 + Math.random() * 4.5; // 5..9.5s gentle drift
  }
  const targetStillness =
    input.reducedMotion || (!input.isSpeaking && dir.stillnessActive)
      ? 1
      : input.isSpeaking
      ? 0.25
      : 0;
  dir.stillnessBlend = expDamp(dir.stillnessBlend, targetStillness, 1.9, dt);

  // During calm poise window, gently soften motion to ~58% (NEVER freeze stiff like a statue!)
  const bodyDriftPresence = 1 - dir.stillnessBlend * 0.42;
  const hairBreezePresence = 1 - dir.stillnessBlend * 0.25;

  // 2. Layered Drift — 3 incommensurate periods (4.1s, 6.7s, 11.3s) at subtle amplitude (floatY ±5px, floatX ±2px)
  const t = dir.elapsed;
  const w1 = (Math.PI * 2) / 4.1;
  const w2 = (Math.PI * 2) / 6.7;
  const w3 = (Math.PI * 2) / 11.3;
  const wSlow = (Math.PI * 2) / 17.9;

  const slowMod = 0.86 + 0.14 * Math.sin(t * wSlow + dir.phaseSlow);
  const driftY =
    (Math.sin(t * w1 + dir.phaseA) * 0.54 +
      Math.sin(t * w2 + dir.phaseB) * 0.3 +
      Math.sin(t * w3 + dir.phaseC) * 0.16) *
    slowMod;
  const driftX =
    (Math.sin(t * w2 + dir.phaseA + 1.1) * 0.5 +
      Math.sin(t * w3 + dir.phaseB + 0.4) * 0.33 +
      Math.sin(t * w1 * 0.77 + dir.phaseC) * 0.17) *
    slowMod;
  const driftRot =
    (Math.sin(t * w3 + dir.phaseA + 2.1) * 0.52 +
      Math.sin(t * w2 + dir.phaseC + 0.8) * 0.31 +
      Math.sin(t * w1 * 0.63 + dir.phaseB) * 0.17) *
    slowMod;

  const floatScale = input.floatingEnabled ? organicScale * bodyDriftPresence : 0;
  const levitateY = Math.max(-6.5, Math.min(6.5, driftY * 5.8 * floatScale));
  const levitateX = Math.max(-3.2, Math.min(3.2, driftX * 2.8 * floatScale));
  const levitateRotDeg = driftRot * 0.62 * floatScale;

  // Fluid, poised head micro-sway that stays softly alive even during calm poise
  const headSwayX = driftX * 0.34 * organicScale * bodyDriftPresence;
  const headSwayTiltDeg = driftRot * 0.98 * organicScale * bodyDriftPresence;

  // Whisper-light hair micro-breeze remains softly alive even during stillness
  const hairBreezeX =
    (Math.sin(t * w1 * 1.12 + dir.phaseB) * 0.5 +
      Math.sin(t * w2 * 1.06 + dir.phaseC) * 0.32 +
      Math.sin(t * w3 * 1.18 + dir.phaseA) * 0.18) *
    slowMod *
    organicScale *
    hairBreezePresence;
  const hairBreezeY =
    (Math.sin(t * w2 + dir.phaseA + 1.7) * 0.6 +
      Math.sin(t * w3 + dir.phaseB + 0.9) * 0.4) *
    0.4 *
    organicScale *
    hairBreezePresence;
  const breathDriftMul = 1 + 0.04 * Math.sin(t * wSlow + dir.phaseB) * naturalness;

  // 3. Gaze Micro-Saccades when cursor is idle > 3.5s (~40ms quick dart, 2.0-4.5s fixation hold)
  const cursorIsActive = input.cursorIdleSec <= 3.5;
  dir.cursorBlend = expDamp(dir.cursorBlend, cursorIsActive ? 1 : 0, 5.2, dt);

  dir.saccadeHoldTimer -= dt;
  let triggeredGazeShiftBlink = false;
  if (dir.saccadeHoldTimer <= 0) {
    const prevTargetX = dir.saccadeTargetX;
    const nextTarget = pickContextualSaccadeTarget(
      baseStance,
      moodLayer,
      input.isSpeaking
    );
    dir.saccadeTargetX = nextTarget.x * naturalness;
    dir.saccadeTargetY = nextTarget.y * naturalness;
    if (Math.abs(dir.saccadeTargetX - prevTargetX) > 0.22 && Math.random() < 0.28) {
      triggeredGazeShiftBlink = true;
    }
    // Fast ~42ms eye saccade dart, then hold fixation for ~2.0..4.5s
    dir.saccadeBurstTimer = 0.036 + Math.random() * 0.012;
    dir.saccadeHoldTimer =
      moodLayer === "sleepy"
        ? 3.0 + Math.random() * 2.2
        : 2.0 + Math.random() * 2.5;
  }
  if (dir.saccadeBurstTimer > 0) {
    dir.saccadeBurstTimer = Math.max(0, dir.saccadeBurstTimer - dt);
  }
  const saccadeLambda = dir.saccadeBurstTimer > 0 ? 48 : 11;
  dir.saccadeCurrentX = expDamp(
    dir.saccadeCurrentX,
    dir.saccadeTargetX,
    saccadeLambda,
    dt
  );
  dir.saccadeCurrentY = expDamp(
    dir.saccadeCurrentY,
    dir.saccadeTargetY,
    saccadeLambda,
    dt
  );

  const gazeBiasX =
    input.gazeHint === "left"
      ? -0.26
      : input.gazeHint === "right"
      ? 0.26
      : 0;
  const gazeBiasY =
    input.gazeHint === "slightly_down"
      ? 0.18
      : input.gazeHint === "slightly_up"
      ? -0.18
      : 0;

  const gazeLookX =
    Math.max(
      -1,
      Math.min(
        1,
        input.cursorX * dir.cursorBlend +
          dir.saccadeCurrentX * (1 - dir.cursorBlend) +
          gazeBiasX * (1 - dir.cursorBlend * 0.65)
      )
    ) * motion;
  const gazeLookY =
    Math.max(
      -1,
      Math.min(
        1,
        input.cursorY * dir.cursorBlend +
          dir.saccadeCurrentY * (1 - dir.cursorBlend) +
          gazeBiasY * (1 - dir.cursorBlend * 0.65)
      )
    ) * motion;
  const eyeSaccadeX = Math.max(-1, Math.min(1, gazeLookX));
  const eyeSaccadeY = Math.max(-1, Math.min(1, gazeLookY));

  // 4. Asymmetric & Contextual Procedural Blinking (220ms pose-transition suppression!)
  if (dir.transitionBlinkSuppressTimer > 0) {
    dir.transitionBlinkSuppressTimer = Math.max(
      0,
      dir.transitionBlinkSuppressTimer - dt
    );
  }

  const isSleepyMood = moodLayer === "sleepy";
  if (!input.autoBlinkEnabled || input.reducedMotion) {
    dir.procBlinkPhase = "idle";
    dir.procBlinkLeftVal = expDamp(dir.procBlinkLeftVal, 0, 20, dt);
    dir.procBlinkRightVal = expDamp(dir.procBlinkRightVal, 0, 20, dt);
  } else {
    if (dir.procBlinkPhase === "idle") {
      dir.procBlinkNextIn -= dt;
      const shouldStartNaturalBlink =
        dir.transitionBlinkSuppressTimer <= 0 &&
        (dir.procBlinkNextIn <= 0 ||
          (triggeredGazeShiftBlink && dir.procBlinkNextIn < 2.2));
      if (shouldStartNaturalBlink) {
        dir.procBlinkPhase = "closing";
        dir.procBlinkTimer = 0;
        // Human-like asymmetric blink curve: snappy close (~52ms), crisp hold (~38ms), graceful soft open (~115ms)
        dir.procBlinkCloseDur = isSleepyMood
          ? 0.115 + Math.random() * 0.035
          : 0.048 + Math.random() * 0.016;
        dir.procBlinkHoldDur = isSleepyMood
          ? 0.15 + Math.random() * 0.06
          : 0.034 + Math.random() * 0.018;
        dir.procBlinkOpenDur = isSleepyMood
          ? 0.165 + Math.random() * 0.045
          : 0.105 + Math.random() * 0.032;
        dir.procBlinkDoubleQueued = !isSleepyMood && Math.random() < 0.16;
        dir.procBlinkLeadRight = Math.random() < 0.5;
      }
    } else {
      dir.procBlinkTimer += dt;
      if (
        dir.procBlinkPhase === "closing" &&
        dir.procBlinkTimer >= dir.procBlinkCloseDur
      ) {
        dir.procBlinkPhase = "closed";
        dir.procBlinkTimer = 0;
      } else if (
        dir.procBlinkPhase === "closed" &&
        dir.procBlinkTimer >= dir.procBlinkHoldDur
      ) {
        dir.procBlinkPhase = "opening";
        dir.procBlinkTimer = 0;
      } else if (
        dir.procBlinkPhase === "opening" &&
        dir.procBlinkTimer >= dir.procBlinkOpenDur
      ) {
        dir.procBlinkPhase = "idle";
        dir.procBlinkTimer = 0;
        if (dir.procBlinkDoubleQueued) {
          dir.procBlinkDoubleQueued = false;
          dir.procBlinkNextIn = 0.14 + Math.random() * 0.07;
        } else {
          dir.procBlinkNextIn = isSleepyMood
            ? 3.8 + Math.random() * 3.0
            : 2.8 + Math.random() * 2.8;
        }
      }
    }

    const lagSec = Math.max(0.01, Math.min(0.024, faceRig.asymmetryMs / 1000));
    const evalEyeTarget = (delaySec: number): number => {
      if (dir.procBlinkPhase === "idle") return 0;
      const tEye = dir.procBlinkTimer - delaySec;
      if (dir.procBlinkPhase === "closing") {
        if (tEye <= 0) return 0;
        const p = Math.min(1, tEye / Math.max(0.01, dir.procBlinkCloseDur));
        // Snappy gravity-assisted eyelid drop (ease-in-quad blended with smoothstep)
        return p * p * (1.35 - 0.35 * p);
      }
      if (dir.procBlinkPhase === "closed") return 1;
      if (tEye <= 0) return 1;
      const p = Math.min(1, tEye / Math.max(0.01, dir.procBlinkOpenDur));
      // Smooth elastic lift back open (ease-out-cubic)
      const inv = 1 - p;
      return inv * inv * inv;
    };

    const rawLead = evalEyeTarget(0);
    const rawLag = evalEyeTarget(lagSec);
    const suppress = dir.transitionBlinkSuppressTimer > 0;
    const allowProc = !faceRig.hasNativeBlink && !suppress;

    const targetL =
      allowProc && faceRig.leftEye.enabled
        ? dir.procBlinkLeadRight
          ? rawLag
          : rawLead
        : 0;
    const targetR =
      allowProc && faceRig.rightEye.enabled
        ? dir.procBlinkLeadRight
          ? rawLead
          : rawLag
        : 0;

    if (suppress) {
      dir.procBlinkLeftVal = 0;
      dir.procBlinkRightVal = 0;
    } else {
      dir.procBlinkLeftVal = expDamp(dir.procBlinkLeftVal, targetL, 38, dt);
      dir.procBlinkRightVal = expDamp(dir.procBlinkRightVal, targetR, 38, dt);
    }
  }

  // 5. Phrase-Based Speaking Choreography (replaces per-syllable bobbing!)
  let speechNodImpulse = 0;
  let triggerPostSpeechBlink = false;

  dir.accentTimer = Math.max(0, dir.accentTimer - dt);
  dir.softExhaleTimer = Math.max(0, dir.softExhaleTimer - dt);
  dir.postSpeechSmileTimer = Math.max(0, dir.postSpeechSmileTimer - dt);
  dir.sinceLastNodSec += dt;

  const levelRise = input.audioLevel - dir.prevAudioLevel;
  dir.prevAudioLevel = input.audioLevel;

  const justStartedSpeaking = input.isSpeaking && !dir.wasSpeaking;
  const justFinishedSpeaking = !input.isSpeaking && dir.wasSpeaking;

  if (justStartedSpeaking) {
    // Warm lean-in right as a new spoken reply begins
    dir.speechDurationSec = 0;
    dir.silenceDurationSec = 0;
    dir.sinceLastNodSec = 0.75; // allow first peak nod naturally ~0.55s+ into phrase
    dir.speakingAccent = "lean_in";
    dir.accentTimer = 0.9;
    dir.softExhaleTimer = 0;
    dir.postSpeechSmileTimer = 0;
  }

  if (input.isSpeaking) {
    dir.speechDurationSec += dt;
    const inQuietGap = input.audioLevel < 0.11 || input.isClausePause;
    if (inQuietGap) {
      dir.silenceDurationSec += dt;
    } else {
      dir.silenceDurationSec = 0;
    }

    // Hold steady during mid-sentence pauses > 180ms (zero fidget/sway!)
    const holdingMidPause = dir.silenceDurationSec >= 0.18;

    // On vocal energy peak with >= 1.3s gap since last nod -> 1 gentle micro-nod OR head tilt shift
    if (
      !holdingMidPause &&
      motion > 0.05 &&
      input.audioLevel > 0.34 &&
      levelRise > 0.018 &&
      dir.sinceLastNodSec > 1.3
    ) {
      const nextAccent = dir.accentSelector.pick(
        PHRASE_PEAK_ACCENTS[moodLayer] ?? PHRASE_PEAK_ACCENTS.calm
      );
      dir.speakingAccent = nextAccent;
      dir.accentTimer = 0.78 + Math.random() * 0.38;
      dir.sinceLastNodSec = 0;
      dir.accentSign = Math.random() < 0.5 ? -1 : 1;

      if (nextAccent === "soft_nod") {
        speechNodImpulse = (0.85 + input.audioLevel * 0.3) * motion;
      }
    }
  } else if (justFinishedSpeaking) {
    // Soft exhale (shoulders settle slightly) + ~35% calm blink + 1.2-1.6s smile hold on positive mood
    const wasLongPhrase = dir.speechDurationSec >= 2.0;
    dir.softExhaleTimer = wasLongPhrase ? 1.35 : 0.85;
    dir.speakingAccent = "none";
    dir.accentTimer = 0;

    if (input.autoBlinkEnabled && !input.reducedMotion && Math.random() < 0.35) {
      triggerPostSpeechBlink = true;
    }

    const isPositiveMood =
      moodLayer === "warm" ||
      moodLayer === "proud" ||
      moodLayer === "calm" ||
      moodLayer === "teasing";
    if (isPositiveMood) {
      dir.postSpeechSmileTimer = 1.2 + Math.random() * 0.4; // 1.2..1.6s warm smile hold
    }
  }

  dir.wasSpeaking = input.isSpeaking;
  if (dir.accentTimer <= 0 && !justStartedSpeaking) {
    dir.speakingAccent = "none";
  }

  // Smooth phrase-level targets (steady hold on mid-sentence pauses > 180ms)
  const holdingMidPause = input.isSpeaking && dir.silenceDurationSec >= 0.18;
  const targetBreathBoost =
    input.isSpeaking && !holdingMidPause && input.audioLevel > 0.24
      ? Math.min(0.075, (input.audioLevel - 0.2) * 0.1) * organicScale
      : dir.softExhaleTimer > 0
      ? -0.06 * motion
      : 0;
  dir.speechBreathBoost = expDamp(
    dir.speechBreathBoost,
    targetBreathBoost,
    targetBreathBoost > dir.speechBreathBoost ? 10 : 5.5,
    dt
  );

  const gestureTiltBias =
    input.gesture === "head_tilt"
      ? 1.25 * organicScale
      : input.gesture === "pout_shake"
      ? Math.sin(t * 7.5) * 0.7 * organicScale
      : 0;

  const targetAccentTilt = holdingMidPause
    ? dir.speechAccentTilt // hold current tilt steady during >180ms silence
    : (dir.speakingAccent === "head_tilt"
        ? dir.accentSign * 1.15 * organicScale
        : 0) + gestureTiltBias;

  // Warm lean-in while speaking (`scale +0.012`, `y -2px` when lean = 1)
  const targetAccentLean = input.isSpeaking
    ? (dir.speakingAccent === "lean_in" ? 1.0 : 0.72) * motion
    : input.gesture === "lean_in"
    ? 0.65 * organicScale
    : 0;

  const targetAccentShoulder =
    dir.softExhaleTimer > 0
      ? -0.065 * motion // soft exhale shoulder drop
      : holdingMidPause
      ? 0
      : dir.speakingAccent === "shoulder_lift" || input.gesture === "shoulder_lift"
      ? 0.065 * organicScale
      : 0;

  dir.speechAccentTilt = expDamp(dir.speechAccentTilt, targetAccentTilt, 6.2, dt);
  dir.speechAccentLean = expDamp(dir.speechAccentLean, targetAccentLean, 5.8, dt);
  dir.speechAccentShoulder = expDamp(
    dir.speechAccentShoulder,
    targetAccentShoulder,
    6.5,
    dt
  );

  const softExhaleBoost =
    dir.softExhaleTimer > 0
      ? Math.min(0.32, (dir.softExhaleTimer / 1.35) * 0.32) * motion
      : 0;

  return {
    baseStance,
    moodLayer,
    speakingAccent: dir.speakingAccent,
    stillnessBlend: dir.stillnessBlend,
    levitateX,
    levitateY,
    levitateRotDeg,
    headSwayX,
    headSwayTiltDeg,
    hairBreezeX,
    hairBreezeY,
    breathDriftMul,
    gazeLookX,
    gazeLookY,
    eyeSaccadeX,
    eyeSaccadeY,
    procBlinkLeft: dir.procBlinkLeftVal,
    procBlinkRight: dir.procBlinkRightVal,
    speechBreathBoost: dir.speechBreathBoost,
    speechNodImpulse,
    speechAccentTiltDeg: dir.speechAccentTilt,
    speechAccentLean: dir.speechAccentLean,
    speechAccentShoulder: dir.speechAccentShoulder,
    softExhaleBoost,
    holdSmilePostSpeech: !input.isSpeaking && dir.postSpeechSmileTimer > 0,
    triggerPostSpeechBlink,
  };
}
