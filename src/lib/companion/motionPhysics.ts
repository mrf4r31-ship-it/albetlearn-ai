"use client";

import type {
  EmotionType,
  GazeHint,
  GestureType,
  SpeechTone,
} from "@/lib/companion/makimaPersona";
import {
  isDepthCompatibleUrl,
  isIdleSet1Url,
  resolveMotionMaskKeyForPose,
  resolvePoseCalibration,
  type MakimaManifest,
  type MotionMaskKey,
  type PoseCalibrationEntry,
  type VisualPoseId,
} from "@/lib/companion/manifest";
import {
  createLipSyncEngineState,
  stepLipSyncEngine,
  triggerLipSyncPreRoll,
  type LipSyncEngineState,
} from "@/lib/companion/lipSyncEngine";
import {
  resolveSyncedViseme,
  type LiveSpectralSample,
  type PhonemeViseme,
  type SpeechVisemeTimeline,
} from "@/lib/companion/speechViseme";
import {
  createAnimationDirectorState,
  notifyDirectorPoseTransition,
  stepAnimationDirector,
  triggerDirectorProceduralBlink,
  type AnimationDirectorState,
  type SpeakingAccent,
} from "@/lib/companion/animationDirector";
import {
  createGestureRuntimeState,
  stepKineticGestureRuntime,
  triggerKineticGestureOnRuntime,
  type GestureRuntimeState,
  type KineticGestureId,
} from "@/lib/companion/gestureLibrary";

export type VisemeShape = PhonemeViseme;
export type EyeStage = "open" | "half" | "closed";
export type PoseSwapType = "same-silhouette" | "different-silhouette";
export type MeshQualityTier = "40x52" | "24x32";

export interface Spring1D {
  value: number;
  velocity: number;
}

export interface CompanionTelemetrySnapshot {
  pose: VisualPoseId;
  breathPhase: number; // 0..1
  headSpringX: number;
  headSpringY: number;
  hairLagX: number;
  hairLagY: number;
  blinkState: string;
  swapType: PoseSwapType;
  fps: number;
  meshTier?: MeshQualityTier;
  activeGesture?: KineticGestureId | null;
  angerStage?: 0 | 1 | 2 | 3;
  annoyance?: number;
  viseme?: VisemeShape;
  voiceBands?: { low: number; mid: number; high: number };
  lastZone?: string;
  zoneCount?: number;
}

/** Frame-rate independent exponential damping (60Hz / 120Hz / 144Hz identical feel) */
export function damp(
  current: number,
  target: number,
  lambda: number,
  dt: number
): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

/** Smoothstep 0..1 */
export function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/** Smooth cubic ease-out */
export function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

/** Tight cubic ease-in-out for different-silhouette anti-ghosting swaps */
export function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

/**
 * 2nd-Order Damped Spring Integrator (semi-implicit Euler) with automatic sub-stepping
 * whenever `dt > 0.016` so springs remain rock-solid across 30/60/120/144Hz displays.
 */
export function stepDampedSpring(
  spring: Spring1D,
  target: number,
  omega: number,
  zeta: number,
  dt: number
): number {
  const clampedDt = Math.min(Math.max(dt, 0.0001), 0.05);
  const subSteps = clampedDt > 0.016 ? Math.ceil(clampedDt / 0.016) : 1;
  const h = clampedDt / subSteps;
  const omegaSq = omega * omega;
  const twoZetaOmega = 2 * zeta * omega;

  for (let i = 0; i < subSteps; i++) {
    const a = -omegaSq * (spring.value - target) - twoZetaOmega * spring.velocity;
    spring.velocity += a * h;
    spring.value += spring.velocity * h;
  }
  return spring.value;
}

/** Backwards-compatible alias for underdamped spring stepping */
export function stepUnderdampedSpring(
  spring: Spring1D,
  target: number,
  omega: number,
  dampingRatio: number,
  dt: number
): number {
  return stepDampedSpring(spring, target, omega, dampingRatio, dt);
}

/** Backwards-compatible alias for critically damped spring stepping */
export function stepCriticallyDampedSpring(
  spring: Spring1D,
  target: number,
  omega: number,
  dt: number
): number {
  return stepDampedSpring(spring, target, omega, 0.96, dt);
}

/**
 * Asymmetric Human Breathing Curve (NOT symmetric sin(t)) on normalized phase ∈ [0, 1):
 * - 0.00–0.36 (Inhale): smooth ease-in-out (0 → 1)
 * - 0.36–0.44 (Apex pause): gentle peak hold (1 → 0.97)
 * - 0.44–0.90 (Exhale): longer relaxed descent (0.97 → 0, soft cubic taper)
 * - 0.90–1.00 (Still rest): calm rest at base (0)
 */
export function sampleBreathCurve(phase: number): number {
  const p = ((phase % 1) + 1) % 1;

  if (p < 0.36) {
    const t = p / 0.36;
    return smoothstep01(t);
  }
  if (p < 0.44) {
    const t = (p - 0.36) / 0.08;
    return 1.0 - 0.03 * smoothstep01(t);
  }
  if (p < 0.9) {
    const t = (p - 0.44) / 0.46;
    // Soft cubic descent with longer relaxed exhale tail
    const s = smoothstep01(t);
    return 0.97 * Math.pow(Math.max(0, 1 - s), 1.25);
  }
  return 0;
}

/** Adaptive Rim Light & ambient mood tint RGB (normalized 0..1), synced to emotion/tone even while talking */
export function getEmotionRimRgb(
  visualPose: VisualPoseId,
  emotion: EmotionType,
  gesture: GestureType,
  speechTone: SpeechTone = "calm"
): [number, number, number] {
  if (
    visualPose === "angry" ||
    emotion === "angry" ||
    speechTone === "stern"
  ) {
    return [239 / 255, 68 / 255, 68 / 255]; // Crimson Cold Fury #EF4444
  }
  if (visualPose === "sleepy") {
    return [100 / 255, 116 / 255, 139 / 255]; // Slate blue #64748B
  }
  if (
    visualPose === "annoyed" ||
    visualPose === "pout" ||
    gesture === "pout" ||
    gesture === "warn" ||
    emotion === "pout"
  ) {
    return [167 / 255, 139 / 255, 250 / 255]; // Soft indigo #A78BFA
  }
  if (
    visualPose === "smug" ||
    visualPose === "shocked" ||
    visualPose === "praise_clap" ||
    visualPose === "celebrate" ||
    gesture === "celebrate" ||
    gesture === "reward" ||
    gesture === "praise" ||
    speechTone === "proud" ||
    emotion === "proud" ||
    emotion === "joy"
  ) {
    return [251 / 255, 191 / 255, 36 / 255]; // Warm amber #FBBF24
  }
  if (
    visualPose === "cute_peace" ||
    visualPose === "cute_cheek" ||
    visualPose === "heart_hands" ||
    visualPose === "flustered" ||
    visualPose === "shy" ||
    visualPose === "startle" ||
    gesture === "shy" ||
    gesture === "touch" ||
    emotion === "shy" ||
    speechTone === "affectionate" ||
    speechTone === "surprised"
  ) {
    return [251 / 255, 113 / 255, 133 / 255]; // Soft rose #FB7185
  }
  return [56 / 255, 189 / 255, 248 / 255];
}

export function rgbToCss(rgb: [number, number, number], alpha = 1): string {
  const r = Math.round(rgb[0] * 255);
  const g = Math.round(rgb[1] * 255);
  const b = Math.round(rgb[2] * 255);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * 3-Stage Soft Blink State Machine (Set 1, Set 2, celebrate)
 * Interval 2.8s - 5.6s, ~18% double blink probability.
 */
export interface BlinkController {
  stage: EyeStage;
  eyeClosedValue: number;
  phase: "idle" | "closing" | "closed" | "opening";
  phaseTimer: number;
  closedDuration: number;
  nextBlinkIn: number;
  doubleBlinkQueued: boolean;
}

export function createBlinkController(): BlinkController {
  return {
    stage: "open",
    eyeClosedValue: 0,
    phase: "idle",
    phaseTimer: 0,
    closedDuration: 0.095,
    nextBlinkIn: 2.8 + Math.random() * 2.2,
    doubleBlinkQueued: false,
  };
}

export function triggerManualBlink(ctrl: BlinkController): void {
  ctrl.phase = "closing";
  ctrl.phaseTimer = 0;
  ctrl.closedDuration = 0.095;
  ctrl.doubleBlinkQueued = false;
  ctrl.stage = "half";
}

/** Gentle, slower cozy eye-close for headpats and affectionate touches */
export function triggerCozyBlink(ctrl: BlinkController): void {
  ctrl.phase = "closing";
  ctrl.phaseTimer = 0;
  ctrl.closedDuration = 0.26;
  ctrl.doubleBlinkQueued = false;
  ctrl.stage = "half";
}

export function stepBlinkController(
  ctrl: BlinkController,
  dt: number,
  enabled: boolean,
  isSleepy = false
): EyeStage {
  if (!enabled) {
    ctrl.phase = "idle";
    ctrl.stage = "open";
    ctrl.eyeClosedValue = damp(ctrl.eyeClosedValue, 0, 14, dt);
    return "open";
  }

  if (ctrl.phase === "idle") {
    ctrl.nextBlinkIn -= dt;
    ctrl.stage = "open";
    ctrl.eyeClosedValue = damp(ctrl.eyeClosedValue, 0, 18, dt);
    if (ctrl.nextBlinkIn <= 0) {
      ctrl.phase = "closing";
      ctrl.phaseTimer = 0;
      ctrl.closedDuration = isSleepy
        ? 0.15 + Math.random() * 0.06
        : 0.048 + Math.random() * 0.024;
      ctrl.doubleBlinkQueued = !isSleepy && Math.random() < 0.16;
      ctrl.stage = "half";
    }
    return ctrl.stage;
  }

  ctrl.phaseTimer += dt;
  // Asymmetric human eyelid cadence: snappy close (~36ms), brief hold (~55ms), graceful softer open (~72ms)
  const closeDur = isSleepy ? 0.088 : 0.036;
  const openDur = isSleepy ? 0.125 : 0.072;
  if (ctrl.phase === "closing") {
    ctrl.stage = "half";
    ctrl.eyeClosedValue = damp(ctrl.eyeClosedValue, 0.55, isSleepy ? 16 : 28, dt);
    if (ctrl.phaseTimer >= closeDur) {
      ctrl.phase = "closed";
      ctrl.phaseTimer = 0;
      ctrl.stage = "closed";
    }
  } else if (ctrl.phase === "closed") {
    ctrl.stage = "closed";
    ctrl.eyeClosedValue = damp(ctrl.eyeClosedValue, 1.0, isSleepy ? 18 : 32, dt);
    if (ctrl.phaseTimer >= ctrl.closedDuration) {
      ctrl.phase = "opening";
      ctrl.phaseTimer = 0;
      ctrl.stage = "half";
    }
  } else if (ctrl.phase === "opening") {
    ctrl.stage = "half";
    ctrl.eyeClosedValue = damp(ctrl.eyeClosedValue, 0.45, isSleepy ? 15 : 26, dt);
    if (ctrl.phaseTimer >= openDur) {
      ctrl.phase = "idle";
      ctrl.phaseTimer = 0;
      ctrl.stage = "open";
      if (ctrl.doubleBlinkQueued) {
        ctrl.doubleBlinkQueued = false;
        ctrl.nextBlinkIn = 0.13 + Math.random() * 0.06;
      } else {
        ctrl.nextBlinkIn = isSleepy
          ? 3.8 + Math.random() * 3.0
          : 2.8 + Math.random() * 2.8;
      }
    }
  }

  return ctrl.stage;
}

/**
 * Hybrid Phoneme + Real-Time FFT Formant Lip-Sync Controller
 */
export interface LipSyncController {
  smoothedRms: number;
  smoothedLow: number;
  smoothedMid: number;
  smoothedHigh: number;
  activeViseme: VisemeShape;
  holdElapsed: number;
  isClausePause: boolean;
}

export function createLipSyncController(): LipSyncController {
  return {
    smoothedRms: 0,
    smoothedLow: 0,
    smoothedMid: 0,
    smoothedHigh: 0,
    activeViseme: "closed",
    holdElapsed: 0,
    isClausePause: false,
  };
}

export function stepLipSyncController(
  ctrl: LipSyncController,
  sample: LiveSpectralSample,
  timeline: SpeechVisemeTimeline | null,
  isSpeaking: boolean,
  emotion: EmotionType,
  dt: number,
  enabled: boolean
): {
  viseme: VisemeShape;
  mouthOpen: number;
  isClausePause: boolean;
} {
  const targetRms =
    enabled && isSpeaking ? Math.max(0, Math.min(1, sample.rms)) : 0;
  const rmsLambda = targetRms > ctrl.smoothedRms ? 18 : 10;
  ctrl.smoothedRms = damp(ctrl.smoothedRms, targetRms, rmsLambda, dt);
  ctrl.smoothedLow = damp(
    ctrl.smoothedLow,
    isSpeaking ? sample.lowBand : 0,
    18,
    dt
  );
  ctrl.smoothedMid = damp(
    ctrl.smoothedMid,
    isSpeaking ? sample.midBand : 0,
    18,
    dt
  );
  ctrl.smoothedHigh = damp(
    ctrl.smoothedHigh,
    isSpeaking ? sample.highBand : 0,
    18,
    dt
  );

  ctrl.holdElapsed += dt;

  const preferSmileWhenQuiet =
    emotion === "happy" ||
    emotion === "proud" ||
    emotion === "joy" ||
    emotion === "tease";

  if (!enabled || (!isSpeaking && ctrl.smoothedRms < 0.05)) {
    const restShape: VisemeShape = preferSmileWhenQuiet ? "smile" : "closed";
    if (ctrl.activeViseme !== restShape && ctrl.holdElapsed >= 0.05) {
      ctrl.activeViseme = restShape;
      ctrl.holdElapsed = 0;
    }
    ctrl.isClausePause = false;
    return {
      viseme: ctrl.activeViseme,
      mouthOpen: ctrl.smoothedRms,
      isClausePause: false,
    };
  }

  const synced = resolveSyncedViseme({
    timeline,
    sample: {
      rms: ctrl.smoothedRms,
      lowBand: ctrl.smoothedLow,
      midBand: ctrl.smoothedMid,
      highBand: ctrl.smoothedHigh,
      progress: sample.progress,
      charIndex: sample.charIndex,
    },
    preferSmileRest: preferSmileWhenQuiet,
  });

  ctrl.isClausePause = synced.isClausePause || ctrl.smoothedRms < 0.1;

  // Hysteresis around audioLevel boundaries to prevent lip chatter
  let nextShape = synced.shape;
  const lvl = ctrl.smoothedRms;
  if (ctrl.activeViseme === "o" && nextShape === "open" && lvl > 0.64) {
    nextShape = "o";
  } else if (ctrl.activeViseme === "open" && nextShape === "mid" && lvl > 0.34) {
    nextShape = "open";
  } else if (
    ctrl.activeViseme === "mid" &&
    (nextShape === "closed" || nextShape === "smile") &&
    lvl > 0.11
  ) {
    nextShape = "mid";
  }

  const minHold =
    nextShape === "closed" || nextShape === "smile" ? 0.035 : 0.052;
  if (nextShape !== ctrl.activeViseme && ctrl.holdElapsed >= minHold) {
    ctrl.activeViseme = nextShape;
    ctrl.holdElapsed = 0;
  }

  return {
    viseme: ctrl.activeViseme,
    mouthOpen: ctrl.smoothedRms,
    isClausePause: ctrl.isClausePause,
  };
}

/**
 * Resolves the exact texture URL from `manifest.json` v2 for the current visual pose,
 * blink stage, and viseme shape.
 */
export function resolveFrameFromManifest(params: {
  manifest: MakimaManifest;
  visualPose: VisualPoseId;
  eyeStage: EyeStage;
  viseme: VisemeShape;
  isSpeaking: boolean;
  preferSmileRest: boolean;
}): {
  url: string;
  calibration: PoseCalibrationEntry;
  depthCompatible: boolean;
  isSet1: boolean;
  motionMaskKey: MotionMaskKey | null;
  hasNativeBlink: boolean;
  hasNativeTalk: boolean;
  isGestureSwitchKey: string;
} {
  const {
    manifest,
    visualPose,
    eyeStage,
    viseme,
    isSpeaking,
    preferSmileRest,
  } = params;

  const cal = resolvePoseCalibration(manifest, visualPose);
  const motionMaskKey = resolveMotionMaskKeyForPose(manifest, visualPose);
  const fallbackSet1 =
    manifest.idleFrames.idle_open_closed ??
    Object.values(manifest.idleFrames)[0] ??
    "/companion/makima/idle_open_closed.webp";

  const mouthIsOpen =
    isSpeaking && (viseme === "mid" || viseme === "open" || viseme === "o");

  // Set 2: Finger-on-lip idle & talking set (11 frames)
  if (visualPose === "idle_lip") {
    const f = manifest.idleLipFrames;
    const baseOpenClosed = f.lip_open_closed ?? fallbackSet1;
    const baseOpenOpen = f.lip_open_open ?? baseOpenClosed;
    const baseClosedClosed = f.lip_closed_closed ?? baseOpenClosed;
    const baseClosedOpen = f.lip_closed_open ?? baseClosedClosed;

    let url = baseOpenClosed;

    if (eyeStage === "closed") {
      if (mouthIsOpen) {
        if (viseme === "o" && f.lip_mouth_o_closed) {
          url = f.lip_mouth_o_closed;
        } else if (viseme === "mid" && f.lip_mouth_mid_closed) {
          url = f.lip_mouth_mid_closed;
        } else {
          url = baseClosedOpen;
        }
      } else {
        url = baseClosedClosed;
      }
    } else if (eyeStage === "half") {
      if (mouthIsOpen && f.lip_half_open) {
        url = f.lip_half_open;
      } else if (f.lip_half_closed) {
        url = f.lip_half_closed;
      } else {
        url = mouthIsOpen ? baseOpenOpen : baseOpenClosed;
      }
    } else {
      if (isSpeaking) {
        if (viseme === "o") url = f.lip_mouth_o ?? baseOpenOpen;
        else if (viseme === "open") url = baseOpenOpen;
        else if (viseme === "mid") url = f.lip_mouth_mid ?? baseOpenOpen;
        else if (viseme === "smile" && f.lip_mouth_smile) {
          url = f.lip_mouth_smile;
        } else {
          url = baseOpenClosed;
        }
      } else if (preferSmileRest && f.lip_mouth_smile) {
        url = f.lip_mouth_smile;
      } else {
        url = baseOpenClosed;
      }
    }

    return {
      url,
      calibration: cal,
      depthCompatible: isDepthCompatibleUrl(manifest, url),
      isSet1: isIdleSet1Url(manifest, url),
      motionMaskKey,
      hasNativeBlink: true,
      hasNativeTalk: true,
      isGestureSwitchKey: "idle_lip",
    };
  }

  // Set 1: Hands-down idle, smile & talking set (11 frames — aligned with depth.png & motion_mask.png!)
  if (visualPose === "idle" || visualPose === "smile") {
    const f = manifest.idleFrames;
    const baseOpenClosed = f.idle_open_closed ?? fallbackSet1;
    const baseOpenOpen = f.idle_open_open ?? baseOpenClosed;
    const baseClosedClosed = f.idle_closed_closed ?? baseOpenClosed;
    const baseClosedOpen = f.idle_closed_open ?? baseClosedClosed;

    let url = baseOpenClosed;

    if (eyeStage === "closed") {
      if (mouthIsOpen) {
        if (viseme === "o" && f.idle_mouth_o_closed) {
          url = f.idle_mouth_o_closed;
        } else if (viseme === "mid" && f.idle_mouth_mid_closed) {
          url = f.idle_mouth_mid_closed;
        } else {
          url = baseClosedOpen;
        }
      } else {
        url = baseClosedClosed;
      }
    } else if (eyeStage === "half") {
      if (mouthIsOpen && f.idle_half_open) {
        url = f.idle_half_open;
      } else if (f.idle_half_closed) {
        url = f.idle_half_closed;
      } else {
        url = mouthIsOpen ? baseOpenOpen : baseOpenClosed;
      }
    } else {
      if (isSpeaking) {
        if (viseme === "o") url = f.idle_mouth_o ?? baseOpenOpen;
        else if (viseme === "open") url = baseOpenOpen;
        else if (viseme === "mid") url = f.idle_mouth_mid ?? baseOpenOpen;
        else if (
          (viseme === "smile" || visualPose === "smile") &&
          f.idle_mouth_smile
        ) {
          url = f.idle_mouth_smile;
        } else {
          url = baseOpenClosed;
        }
      } else if (
        (visualPose === "smile" || preferSmileRest) &&
        f.idle_mouth_smile
      ) {
        url = f.idle_mouth_smile;
      } else {
        url = baseOpenClosed;
      }
    }

    return {
      url,
      calibration: cal,
      depthCompatible: isDepthCompatibleUrl(manifest, url),
      isSet1: isIdleSet1Url(manifest, url),
      motionMaskKey,
      hasNativeBlink: true,
      hasNativeTalk: true,
      isGestureSwitchKey: "idle",
    };
  }

  // Canonicalize legacy/alias pose IDs to Makima v2 poses (guaranteed zero 404)
  let poseKey: string = visualPose;
  if (visualPose === "startle" || visualPose === "shocked") {
    poseKey = manifest.poses.shocked ? "shocked" : "shy";
  } else if (visualPose === "cute_peace" || visualPose === "smug") {
    poseKey = manifest.poses[visualPose] ? visualPose : "tease";
  } else if (visualPose === "cute_cheek" || visualPose === "flustered") {
    poseKey = manifest.poses[visualPose] ? visualPose : "shy";
  } else if (visualPose === "heart_hands") {
    poseKey = manifest.poses.heart_hands ? "heart_hands" : "celebrate";
  } else if (visualPose === "annoyed" || visualPose === "angry") {
    poseKey = manifest.poses[visualPose] ? visualPose : "pout";
  }

  const basePoseUrl =
    manifest.poses[poseKey as keyof typeof manifest.poses] ?? fallbackSet1;
  const blinkFrames = manifest.blinkPoses[poseKey];
  const talkFrames = manifest.talkingPoses[poseKey];
  const smileUrl = manifest.smilePoses[poseKey];

  let finalUrl = basePoseUrl;
  const hasNativeBlink = Boolean(blinkFrames?.half || blinkFrames?.closed);
  const hasNativeTalk = Boolean(talkFrames?.mid || talkFrames?.open || talkFrames?.o);

  if (eyeStage === "closed" && blinkFrames?.closed) {
    finalUrl = blinkFrames.closed;
  } else if (eyeStage === "half" && blinkFrames?.half) {
    finalUrl = blinkFrames.half;
  } else if (mouthIsOpen && talkFrames) {
    if (poseKey === "pout") {
      finalUrl =
        viseme === "o" || viseme === "open"
          ? talkFrames.o ?? basePoseUrl
          : basePoseUrl;
    } else if (viseme === "o") {
      finalUrl = talkFrames.o ?? talkFrames.open ?? talkFrames.mid ?? basePoseUrl;
    } else if (viseme === "open") {
      finalUrl = talkFrames.open ?? talkFrames.mid ?? talkFrames.o ?? basePoseUrl;
    } else {
      finalUrl = talkFrames.mid ?? talkFrames.open ?? talkFrames.o ?? basePoseUrl;
    }
  } else if (!isSpeaking && preferSmileRest && smileUrl) {
    finalUrl = smileUrl;
  }

  return {
    url: finalUrl,
    calibration: cal,
    depthCompatible: isDepthCompatibleUrl(manifest, finalUrl),
    isSet1: isIdleSet1Url(manifest, finalUrl),
    motionMaskKey,
    hasNativeBlink,
    hasNativeTalk,
    isGestureSwitchKey: poseKey,
  };
}

/**
 * Centralized Biomechanical VTuber Motion State stepped inside the single rAF loop
 */
export interface MotionPhysicsState {
  elapsed: number;
  smoothedFps: number;

  /** Asymmetric human breathing state (4.4-5.2s per cycle + 3 phase-lagged signals) */
  breathPhase01: number; // 0..1 normalized cycle phase
  breathCycleDuration: number; // 4.4..5.2s varied per cycle
  breathPhase: number; // radians mirror (breathPhase01 * 2π)
  breathChest: number; // 0..1+ at t
  breathShoulder: number; // 0..1+ at t - 0.10s
  breathHair: number; // 0..1+ at t - 0.18s
  breathValue: number; // centered -1..1 for backwards-compatible consumers
  sighTimer: number;
  sighAmount: number;

  /** Low-pass filtered pointer & drag inputs (EMA alpha = 1 - exp(-14 * dt)) */
  filteredCursorX: number;
  filteredCursorY: number;
  filteredDragVelX: number;
  filteredDragVelY: number;

  /** Eye -> Head -> Torso/Shoulder biomechanical hierarchy */
  eyeLookX: number;
  eyeLookY: number;
  lookSpringX: Spring1D; // omega=8.2, zeta=0.92
  lookSpringY: Spring1D; // omega=8.2, zeta=0.92
  lookX: number;
  lookY: number;
  torsoSpringX: Spring1D; // omega=4.6, zeta=0.96 (follows 28% of head target)
  torsoSpringY: Spring1D; // omega=4.6, zeta=0.96
  headTilt: Spring1D; // omega=10.5, zeta=0.88

  /** Secondary hair / braid / tie lag springs (omega=6.0, zeta=0.62) */
  hairSpringX: Spring1D;
  hairSpringY: Spring1D;
  tieSpringX: Spring1D;
  bodySwayX: number;
  shoulderRoll: number;

  /** Drag inertia springs & organic levitation */
  dragVelX: Spring1D;
  dragVelY: Spring1D;
  floatX: number;
  floatY: number;
  floatRot: number;

  /** Mouth, blink, lip-sync coupling & pose transition state */
  mouthOpen: number;
  procMouthOpen: number;
  mouthRoundness: number;
  jawDrop: number;
  browLift: number;
  cheekRaise: number;
  speechGlow: number;
  voiceLow: number;
  voiceMid: number;
  voiceHigh: number;
  activeViseme: VisemeShape;
  weightShiftX: number; // slow hip-anchored counter-balance shift (-1..1 -> ±2.5px)
  eyeClosed: number;
  poseBlend: number;
  poseBlendDuration: number;
  poseBlendIsMajor: boolean;
  swapType: PoseSwapType;
  landingImpulsePending: boolean;
  depthWeight: number;
  motionMaskWeight: number;
  motionMaskReadyBlend: number;

  /** Expressive micro-shading & adaptive rim glow */
  moodShadow: number;
  sleepyLid: number;
  glowRgb: [number, number, number];

  /** Two-phase Anticipation (~55ms) -> Dissolve (~165ms) -> Settle (omega=10.5, zeta=0.88) */
  anticipationTimer: number;
  poseScaleSpring: Spring1D;
  poseDipYSpring: Spring1D;

  /** Phrase-based speaking lean-in & micro-nod (NO per-syllable bounce!) */
  nodSpring: Spring1D;
  leanSpring: Spring1D;
  startleSpring: Spring1D;
  holdSmilePostSpeech: boolean;

  /** Localized interactive body-zone radial touch spring & micro-blush boost */
  touchU: number;
  touchV: number;
  touchDirX: number;
  touchDirY: number;
  touchRadius: number;
  touchStrength: number;
  touchKindCode: number; // 0=none, 1=pat, 2=poke, 3=hair, 4=recoil
  touchSpring: Spring1D; // omega=15.0, zeta=0.52 (localized fabric/body recoil)
  touchScaleDipSpring: Spring1D; // brief -0.025 torso recoil / squash dip
  touchRippleProgress: number; // 0..1 over 300ms
  touchRgb: [number, number, number];
  touchBlush: number; // 0..1 soft rose blush boost from cute/playful touches
  blushIntensity: number;

  /** Tiered anger visual level (0..1) + sharp horizontal anger micro-shake */
  angerLevel: number;
  angerShakeSpring: Spring1D;

  /** Multi-layer organic Animation Director + asymmetric procedural eyelids */
  director: AnimationDirectorState;
  /** Additive 18-Gesture Procedural Kinetic Runtime */
  gestureRuntime: GestureRuntimeState;
  /** Dual-source 3-band FFT + Indonesian Phoneme Co-Articulation Lip-Sync Engine */
  lipSyncEngine: LipSyncEngineState;
  procBlinkLeft: number;
  procBlinkRight: number;
  speakingAccent: SpeakingAccent;
  stillnessBlend: number;
  blink: BlinkController;
  lipSync: LipSyncController;

  /** Reusable zero-allocation step output object */
  stepResult: {
    eyeStage: EyeStage;
    viseme: VisemeShape;
    transformX: number;
    transformY: number;
    transformRotateDeg: number;
    transformScale: number;
  };
}

export function createMotionPhysicsState(): MotionPhysicsState {
  const initCycle = 4.4 + Math.random() * 0.8;
  return {
    elapsed: 0,
    smoothedFps: 60,

    breathPhase01: Math.random() * 0.25,
    breathCycleDuration: initCycle,
    breathPhase: 0,
    breathChest: 0,
    breathShoulder: 0,
    breathHair: 0,
    breathValue: 0,
    sighTimer: 18,
    sighAmount: 0,

    filteredCursorX: 0,
    filteredCursorY: 0,
    filteredDragVelX: 0,
    filteredDragVelY: 0,

    eyeLookX: 0,
    eyeLookY: 0,
    lookSpringX: { value: 0, velocity: 0 },
    lookSpringY: { value: 0, velocity: 0 },
    lookX: 0,
    lookY: 0,
    torsoSpringX: { value: 0, velocity: 0 },
    torsoSpringY: { value: 0, velocity: 0 },
    headTilt: { value: 0, velocity: 0 },

    hairSpringX: { value: 0, velocity: 0 },
    hairSpringY: { value: 0, velocity: 0 },
    tieSpringX: { value: 0, velocity: 0 },
    bodySwayX: 0,
    shoulderRoll: 0,

    dragVelX: { value: 0, velocity: 0 },
    dragVelY: { value: 0, velocity: 0 },
    floatX: 0,
    floatY: 0,
    floatRot: 0,

    mouthOpen: 0,
    procMouthOpen: 0,
    mouthRoundness: 0,
    jawDrop: 0,
    browLift: 0,
    cheekRaise: 0,
    speechGlow: 0,
    voiceLow: 0,
    voiceMid: 0,
    voiceHigh: 0,
    activeViseme: "closed",
    weightShiftX: 0,
    eyeClosed: 0,
    poseBlend: 1,
    poseBlendDuration: 0.24,
    poseBlendIsMajor: false,
    swapType: "same-silhouette",
    landingImpulsePending: false,
    depthWeight: 1,
    motionMaskWeight: 1,
    motionMaskReadyBlend: 0,

    moodShadow: 0,
    sleepyLid: 0,
    glowRgb: [56 / 255, 189 / 255, 248 / 255],

    anticipationTimer: 0,
    poseScaleSpring: { value: 1, velocity: 0 },
    poseDipYSpring: { value: 0, velocity: 0 },

    nodSpring: { value: 0, velocity: 0 },
    leanSpring: { value: 0, velocity: 0 },
    startleSpring: { value: 0, velocity: 0 },
    holdSmilePostSpeech: false,

    touchU: 0.5,
    touchV: 0.72,
    touchDirX: 0,
    touchDirY: -1,
    touchRadius: 0.13,
    touchStrength: 0,
    touchKindCode: 0,
    touchSpring: { value: 0, velocity: 0 },
    touchScaleDipSpring: { value: 0, velocity: 0 },
    touchRippleProgress: 1,
    touchRgb: [56 / 255, 189 / 255, 248 / 255],
    touchBlush: 0,
    blushIntensity: 0,

    angerLevel: 0,
    angerShakeSpring: { value: 0, velocity: 0 },

    director: createAnimationDirectorState(),
    gestureRuntime: createGestureRuntimeState(),
    lipSyncEngine: createLipSyncEngineState(),
    procBlinkLeft: 0,
    procBlinkRight: 0,
    speakingAccent: "none",
    stillnessBlend: 0.75,
    blink: createBlinkController(),
    lipSync: createLipSyncController(),
    stepResult: {
      eyeStage: "open",
      viseme: "closed",
      transformX: 0,
      transformY: 0,
      transformRotateDeg: 0,
      transformScale: 1,
    },
  };
}

export function triggerSpeechPreRoll(
  state: MotionPhysicsState,
  durationSec = 0.12
): void {
  triggerLipSyncPreRoll(state.lipSyncEngine, durationSec);
}

/** Triggers one of the 18 procedural kinetic gestures additively on the physics state */
export function triggerKineticGesture(
  state: MotionPhysicsState,
  id: KineticGestureId,
  options?: { force?: boolean; directionSign?: number }
): boolean {
  return triggerKineticGestureOnRuntime(state.gestureRuntime, id, options);
}

export interface MotionStepInput {
  dt: number;
  cursorX: number; // -1..1
  cursorY: number; // -1..1
  cursorActive: boolean;
  /** Seconds since user last moved pointer (drives >3.5s micro-saccade takeover) */
  cursorIdleSec?: number;
  /** User setting "Intensitas Gerak Alami" (0..1) */
  naturalness?: number;
  /** User setting "Kekuatan Ayunan Rambut (Hair Spring)" (0..1) */
  hairSpringStrength?: number;
  dragTargetVelX: number; // normalized -1..1
  dragTargetVelY: number; // normalized -1..1
  floatingEnabled: boolean;
  reducedMotion: boolean;
  motionScale: number; // 0..1
  spectralSample: LiveSpectralSample;
  visemeTimeline: SpeechVisemeTimeline | null;
  isSpeaking: boolean;
  autoBlinkLipSync: boolean;
  visualPose: VisualPoseId;
  emotion: EmotionType;
  gesture: GestureType;
  speechTone: SpeechTone;
  gazeHint?: GazeHint;
  angerStage?: 0 | 1 | 2 | 3;
  targetDepthWeight: number; // 0 or 1
  targetMotionMaskWeight?: number; // 1 on Set 1/Set 2, 0 on side or when disabled
  motionMaskLoaded?: boolean;
}

/**
 * Initiates a Two-Phase Anti-Ghosting Cross-Dissolve:
 * - `same-silhouette` (blink, viseme, smile within same pose): smooth ~220-260ms dissolve (or crisp 140ms on rapid live visemes)
 * - `different-silhouette` (arm/body pose swap): ~55ms anticipation dip (2-3px, scale 0.985) -> fast ~165ms cubic swap
 *   -> ~220ms uProcBlink suppression -> follow-through hair/shoulder landing impulse!
 */
export function triggerPoseTransitionAnticipation(
  state: MotionPhysicsState,
  isDifferentSilhouette: boolean,
  autoBlinkLipSync: boolean,
  isRapidSpeechViseme = false,
  lipMorphMs = 50
): void {
  state.poseBlend = 0;
  state.poseBlendIsMajor = isDifferentSilhouette;
  state.swapType = isDifferentSilhouette
    ? "different-silhouette"
    : "same-silhouette";

  if (isDifferentSilhouette) {
    // Graceful 215ms cubic handoff with gentle anticipation (zero jerky pop, zero ghosting)
    state.poseBlendDuration = 0.215;
    // Soft ~48ms anticipation micro-dip (1.4px, scale 0.991)
    state.anticipationTimer = 0.048;
    // Queue subtle hair/shoulder follow-through impulse right as the new pose lands
    state.landingImpulsePending = true;
    // Reset uProcBlink = 0 for ~240ms across mismatched tiltDeg and defer native blink until arm swap lands
    notifyDirectorPoseTransition(state.director, true);
    if (autoBlinkLipSync && state.blink.phase === "idle") {
      state.blink.nextBlinkIn = Math.max(state.blink.nextBlinkIn, 0.26);
    }
  } else {
    // Dual-frame viseme morph cross-fade (~38-65ms) during speech; smooth ~240ms dissolve for blink/smile
    const morphSec = Math.max(0.038, Math.min(0.065, lipMorphMs / 1000));
    state.poseBlendDuration = isRapidSpeechViseme ? morphSec : 0.24;
    state.landingImpulsePending = false;
  }
}

export function triggerStartleMicroHop(state: MotionPhysicsState): void {
  state.startleSpring.velocity = -110;
  state.hairSpringY.velocity += 2.2;
}

export interface BodyTouchImpulse {
  u: number; // 0..1 left-to-right
  v: number; // 0..1 bottom-to-top
  kind: "pat" | "poke" | "hair" | "recoil";
  area?: "head" | "face" | "shoulder" | "torso" | "lower";
  radius?: number;
  strength: number;
  accentHex?: string;
  triggerBlink?: boolean;
  cozyBlink?: boolean;
  blushBoost?: number;
  angerShake?: boolean;
}

function hexToRgb01(hex?: string): [number, number, number] {
  if (!hex) return [56 / 255, 189 / 255, 248 / 255];
  const clean = hex.replace("#", "").trim();
  if (clean.length !== 6) return [56 / 255, 189 / 255, 248 / 255];
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return [56 / 255, 189 / 255, 248 / 255];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function triggerBodyTouchImpulse(
  state: MotionPhysicsState,
  impulse: BodyTouchImpulse
): void {
  const u = Math.max(0.05, Math.min(0.95, impulse.u));
  const v = Math.max(0.05, Math.min(0.95, impulse.v));
  state.touchU = u;
  state.touchV = v;
  state.touchKindCode =
    impulse.kind === "pat"
      ? 1
      : impulse.kind === "poke"
      ? 2
      : impulse.kind === "hair"
      ? 3
      : 4;
  state.touchRadius = Math.max(0.06, Math.min(0.22, impulse.radius ?? 0.13));
  const s = Math.max(0.45, Math.min(1.6, impulse.strength));
  state.touchStrength = s;
  state.touchRippleProgress = 0;
  state.touchRgb = hexToRgb01(impulse.accentHex);

  // Away-from-click direction vector for localized recoil & follow-through
  const awayX = u < 0.5 ? 1 : -1;
  const area =
    impulse.area ??
    (impulse.kind === "pat"
      ? "head"
      : impulse.kind === "recoil"
      ? "torso"
      : impulse.kind === "hair"
      ? "lower"
      : "face");

  // Inject crisp 2nd-order velocity impulse into localized radial mesh spring (omega=15.0, zeta=0.52)
  state.touchSpring.velocity += 14.5 * s;

  if (area === "head") {
    // Headpat: gentle downward dip, warm head lean following touch u, cozy hair sway
    state.touchDirX = (u - 0.5) * 0.6;
    state.touchDirY = -1.0;
    state.nodSpring.velocity += 22 * s;
    state.poseDipYSpring.velocity += 18 * s;
    state.touchScaleDipSpring.velocity -= 0.12 * s;
    state.headTilt.velocity += (u - 0.5) * 5.2 * s;
    state.hairSpringY.velocity += 2.6 * s;
    state.hairSpringX.velocity += (u - 0.5) * 3.2 * s;
  } else if (area === "face") {
    // Face/cheek: subtle tilt away from touchUV.x + soft hair follow-through
    state.touchDirX = awayX * 0.9;
    state.touchDirY = 0.25;
    state.headTilt.velocity += awayX * 4.4 * s;
    state.lookSpringX.velocity += awayX * 2.2 * s;
    state.hairSpringX.velocity += awayX * 3.6 * s;
    state.hairSpringY.velocity += 1.4 * s;
  } else if (area === "shoulder") {
    // Shoulder/arm: quick shrug up-down + twist away from clicked side
    state.touchDirX = awayX * 1.0;
    state.touchDirY = 0.45;
    state.torsoSpringY.velocity -= 2.4 * s;
    state.torsoSpringX.velocity += awayX * 2.4 * s;
    state.shoulderRoll = Math.min(1, state.shoulderRoll + 0.45 * s);
    state.headTilt.velocity += awayX * 3.2 * s;
    state.hairSpringX.velocity += awayX * 4.4 * s;
    state.tieSpringX.velocity += awayX * 3.2 * s;
  } else if (area === "torso") {
    // Torso: quick flinch/recoil backward (scale -0.025, micro-hop -3px, raised shoulder) + strongest cloth/body spring
    state.touchDirX = awayX * 0.85;
    state.touchDirY = 0.55;
    state.touchScaleDipSpring.velocity -= 0.36 * s; // drives ~ -0.025 scale dip
    state.startleSpring.velocity -= 46 * s; // drives ~ -3px micro-hop
    state.torsoSpringX.velocity += awayX * 3.0 * s;
    state.torsoSpringY.velocity -= 1.8 * s;
    state.shoulderRoll = Math.min(1, state.shoulderRoll + 0.55 * s);
    state.headTilt.velocity += awayX * 3.8 * s;
    state.hairSpringX.velocity -= awayX * 4.6 * s;
    state.hairSpringY.velocity += 2.6 * s;
    state.tieSpringX.velocity -= awayX * 4.2 * s;
  } else {
    // Hands / lower / hair: light swing from chest pivot + secondary hair/tie follow-through
    state.touchDirX = awayX * 0.8;
    state.touchDirY = 0.2;
    state.torsoSpringX.velocity += awayX * 1.9 * s;
    state.headTilt.velocity += awayX * 2.0 * s;
    state.hairSpringX.velocity += awayX * 4.8 * s;
    state.hairSpringY.velocity += 1.8 * s;
    state.tieSpringX.velocity += awayX * 4.0 * s;
  }

  if (impulse.angerShake) {
    // Crisp horizontal micro-shake when hitting annoyance stage 2/3
    state.angerShakeSpring.velocity += awayX * 72;
  }

  if (impulse.cozyBlink && state.blink.phase === "idle") {
    triggerCozyBlink(state.blink);
    triggerDirectorProceduralBlink(state.director, true);
  } else if (impulse.triggerBlink && state.blink.phase === "idle") {
    triggerManualBlink(state.blink);
    triggerDirectorProceduralBlink(state.director, false);
  }
  if (impulse.blushBoost && impulse.blushBoost > 0) {
    state.touchBlush = Math.min(
      1,
      Math.max(state.touchBlush, impulse.blushBoost)
    );
    state.blushIntensity = Math.min(
      1,
      Math.max(state.blushIntensity, impulse.blushBoost * 0.85)
    );
  }
}

export function stepMotionPhysics(
  state: MotionPhysicsState,
  input: MotionStepInput
): {
  eyeStage: EyeStage;
  viseme: VisemeShape;
  transformX: number;
  transformY: number;
  transformRotateDeg: number;
  transformScale: number;
} {
  const dt = Math.min(Math.max(input.dt, 0.0001), 0.05);
  const instFps = 1 / dt;
  state.smoothedFps = state.smoothedFps + (instFps - state.smoothedFps) * 0.08;

  const activeMotion = input.reducedMotion ? 0 : input.motionScale;
  const naturalness = input.reducedMotion
    ? 0
    : Math.max(0, Math.min(1, input.naturalness ?? 0.8));
  const hairSpringScale = input.reducedMotion
    ? 0
    : Math.max(0, Math.min(1, input.hairSpringStrength ?? 0.75)) * activeMotion;

  state.elapsed += dt;

  // 1. Low-Pass Filter Pointer & Drag (EMA alpha = 1 - exp(-14 * dt)) with peak clamping
  const lpAlpha = 1 - Math.exp(-14 * dt);
  const clampedCursorX = Math.max(-1, Math.min(1, input.cursorX));
  const clampedCursorY = Math.max(-1, Math.min(1, input.cursorY));
  state.filteredCursorX += (clampedCursorX - state.filteredCursorX) * lpAlpha;
  state.filteredCursorY += (clampedCursorY - state.filteredCursorY) * lpAlpha;

  const clampedDragX = Math.max(-1, Math.min(1, input.dragTargetVelX));
  const clampedDragY = Math.max(-1, Math.min(1, input.dragTargetVelY));
  state.filteredDragVelX += (clampedDragX - state.filteredDragVelX) * lpAlpha;
  state.filteredDragVelY += (clampedDragY - state.filteredDragVelY) * lpAlpha;

  // 2. Step dual-source 3-band FFT + Indonesian Phoneme Lip-Sync Engine & native 3-stage blink
  const isSleepyPose = input.visualPose === "sleepy";
  const lipOut = stepLipSyncEngine(
    state.lipSyncEngine,
    input.spectralSample,
    input.visemeTimeline,
    input.isSpeaking,
    input.emotion,
    input.speechTone,
    dt,
    input.autoBlinkLipSync
  );
  state.mouthOpen = lipOut.openness;
  const visemeAperture =
    lipOut.viseme === "open"
      ? Math.max(0.76, Math.min(1.0, 0.56 + lipOut.openness * 0.48))
      : lipOut.viseme === "o"
      ? Math.max(0.62, Math.min(0.92, 0.46 + lipOut.openness * 0.44))
      : lipOut.viseme === "mid"
      ? Math.max(0.32, Math.min(0.58, 0.24 + lipOut.openness * 0.36))
      : 0;
  const procMouthLambda = visemeAperture > state.procMouthOpen ? 26 : 18;
  state.procMouthOpen = damp(
    state.procMouthOpen,
    input.isSpeaking && input.autoBlinkLipSync ? visemeAperture : 0,
    procMouthLambda,
    dt
  );
  const targetRound =
    lipOut.viseme === "o"
      ? 0.9
      : lipOut.viseme === "open"
      ? Math.max(0.14, lipOut.roundness * 0.45)
      : lipOut.viseme === "mid"
      ? Math.max(0.08, lipOut.roundness * 0.3)
      : 0;
  state.mouthRoundness = damp(state.mouthRoundness, targetRound, 18, dt);
  state.jawDrop = lipOut.jawDrop;
  state.browLift = lipOut.browLift;
  state.cheekRaise = lipOut.cheekRaise;
  state.speechGlow = lipOut.speechGlow;
  state.voiceLow = lipOut.lowBand;
  state.voiceMid = lipOut.midBand;
  state.voiceHigh = lipOut.highBand;
  state.activeViseme = lipOut.viseme;

  const dirOut = stepAnimationDirector(state.director, {
    dt,
    visualPose: input.visualPose,
    emotion: input.emotion,
    gesture: input.gesture,
    speechTone: input.speechTone,
    gazeHint: input.gazeHint,
    isSpeaking: input.isSpeaking,
    audioLevel: lipOut.openness,
    isClausePause: lipOut.isClausePause,
    cursorX: state.filteredCursorX,
    cursorY: state.filteredCursorY,
    cursorIdleSec:
      typeof input.cursorIdleSec === "number"
        ? input.cursorIdleSec
        : input.cursorActive
        ? 0
        : 5,
    naturalness,
    motionScale: activeMotion,
    floatingEnabled: input.floatingEnabled,
    autoBlinkEnabled: input.autoBlinkLipSync,
    reducedMotion: input.reducedMotion,
  });

  // Trigger post-speech calm blink (~35% chance) on BOTH native & procedural controllers
  if (dirOut.triggerPostSpeechBlink && state.blink.phase === "idle") {
    triggerManualBlink(state.blink);
    triggerDirectorProceduralBlink(state.director, false);
  }

  const eyeStage = stepBlinkController(
    state.blink,
    dt,
    input.autoBlinkLipSync,
    isSleepyPose
  );
  state.eyeClosed = state.blink.eyeClosedValue;
  state.procBlinkLeft = dirOut.procBlinkLeft;
  state.procBlinkRight = dirOut.procBlinkRight;
  state.speakingAccent = dirOut.speakingAccent;
  state.stillnessBlend = dirOut.stillnessBlend;
  state.holdSmilePostSpeech = dirOut.holdSmilePostSpeech;

  // 2b. Step additive 18-gesture procedural kinetic runtime
  const gRt = state.gestureRuntime;
  stepKineticGestureRuntime(gRt, dt, input.reducedMotion);
  if (
    !input.reducedMotion &&
    (Math.abs(gRt.pendingHairImpulseX) > 0.001 ||
      Math.abs(gRt.pendingHairImpulseY) > 0.001)
  ) {
    state.hairSpringX.velocity += gRt.pendingHairImpulseX * Math.max(0.35, hairSpringScale);
    state.hairSpringY.velocity += gRt.pendingHairImpulseY * Math.max(0.35, hairSpringScale);
    state.tieSpringX.velocity += gRt.pendingHairImpulseX * 0.75 * Math.max(0.35, hairSpringScale);
    gRt.pendingHairImpulseX = 0;
    gRt.pendingHairImpulseY = 0;
  }

  // 3. Asymmetric Human Breathing Curve (4.4–5.2s per cycle + 3 phase-lagged signals)
  const breathRateMul = isSleepyPose
    ? 0.88
    : input.emotion === "joy" || input.visualPose === "celebrate"
    ? 1.08
    : 1.0;
  state.breathPhase01 +=
    (dt / Math.max(3.6, state.breathCycleDuration)) *
    breathRateMul *
    dirOut.breathDriftMul;
  if (state.breathPhase01 >= 1) {
    state.breathPhase01 -= 1;
    // Slight organic variation each breath cycle (4.4–5.2s) so it never loops mechanically
    state.breathCycleDuration = isSleepyPose
      ? 4.9 + Math.random() * 0.7
      : 4.4 + Math.random() * 0.8;
  }
  state.breathPhase = state.breathPhase01 * Math.PI * 2;

  // Periodic subtle deep sigh + post-speech soft exhale + sleepy amplitude boost
  state.sighTimer -= dt;
  if (state.sighTimer <= 0) {
    state.sighTimer = 22 + Math.random() * 11;
    state.sighAmount = 0.22 * (0.4 + 0.6 * naturalness);
  }
  state.sighAmount = damp(state.sighAmount, 0, 0.38, dt);

  const sleepyBoost = isSleepyPose ? 0.16 : 0;
  const breathAmp =
    (1 + state.sighAmount + dirOut.softExhaleBoost + sleepyBoost) *
    (input.reducedMotion ? 0 : Math.max(0.25, activeMotion));

  const shoulderLagPhase = 0.1 / Math.max(3.6, state.breathCycleDuration);
  const hairLagPhase = 0.18 / Math.max(3.6, state.breathCycleDuration);

  const rawChest = sampleBreathCurve(state.breathPhase01);
  const rawShoulder = sampleBreathCurve(state.breathPhase01 - shoulderLagPhase);
  const rawHair = sampleBreathCurve(state.breathPhase01 - hairLagPhase);

  state.breathChest = Math.max(
    0,
    Math.min(
      1.45,
      rawChest * breathAmp +
        dirOut.speechBreathBoost * 1.4 +
        lipOut.preRollInhale * 0.34 +
        gRt.breathBoost
    )
  );
  state.breathShoulder = Math.max(
    0,
    Math.min(
      1.45,
      rawShoulder * breathAmp +
        dirOut.speechAccentShoulder * 1.8 +
        lipOut.preRollInhale * 0.24 +
        gRt.shoulderShrug * 0.45
    )
  );
  state.breathHair = Math.max(0, Math.min(1.45, rawHair * breathAmp + gRt.breathBoost * 0.5));
  state.breathValue = state.breathChest * 2 - 1;

  // Counter-balance hip-anchored slow weight shift (±2.5px gentle grounded presence)
  const weightShiftTarget =
    !input.reducedMotion && activeMotion > 0.05
      ? (Math.sin(state.elapsed * 0.42) * 0.62 +
          Math.sin(state.elapsed * 0.27 + 1.4) * 0.38) *
        (1 - dirOut.stillnessBlend * 0.72) *
        activeMotion *
        naturalness
      : 0;
  state.weightShiftX = damp(state.weightShiftX, weightShiftTarget, 2.4, dt);

  // 4. Biomechanical Hierarchy: Eyes (fastest) -> Head (omega=8.2, zeta=0.92) -> Torso/Shoulders (omega=4.6, zeta=0.96, 28%)
  const isSternMood =
    input.emotion === "angry" ||
    input.visualPose === "angry" ||
    input.speechTone === "stern";

  const baseTargetHeadX = isSternMood ? dirOut.gazeLookX * 0.35 : dirOut.gazeLookX;
  const baseTargetHeadY = isSternMood
    ? dirOut.gazeLookY * 0.25
    : input.visualPose === "shy" || input.emotion === "shy"
    ? dirOut.gazeLookY + 0.08 * activeMotion
    : input.visualPose === "think" || input.visualPose === "think_alt"
    ? dirOut.gazeLookY - 0.08 * activeMotion
    : dirOut.gazeLookY;

  const gw = gRt.gazeWeight * activeMotion;
  const targetHeadX = baseTargetHeadX * (1 - gw) + gRt.gazeX * gw;
  const targetHeadY = baseTargetHeadY * (1 - gw) + gRt.gazeY * gw;

  // Eyes dart ahead first (snappy ~40ms saccades)
  const targetEyeX = dirOut.eyeSaccadeX * (1 - gw) + gRt.gazeX * gw;
  const targetEyeY = dirOut.eyeSaccadeY * (1 - gw) + gRt.gazeY * gw;
  state.eyeLookX = damp(state.eyeLookX, targetEyeX, 22, dt);
  state.eyeLookY = damp(state.eyeLookY, targetEyeY, 22, dt);

  // Head follows eyes cleanly via 2nd-order damped spring (omega=8.2, zeta=0.92)
  stepDampedSpring(state.lookSpringX, targetHeadX, 8.2, 0.92, dt);
  stepDampedSpring(state.lookSpringY, targetHeadY, 8.2, 0.92, dt);
  state.lookX = state.lookSpringX.value;
  state.lookY = state.lookSpringY.value;

  // Torso / Shoulders follow only 28% of head target with heavier mass (omega=4.6, zeta=0.96)
  stepDampedSpring(state.torsoSpringX, targetHeadX * 0.28, 4.6, 0.96, dt);
  stepDampedSpring(state.torsoSpringY, targetHeadY * 0.28, 4.6, 0.96, dt);

  // Drag inertia (filtered + clamped, settled cleanly via omega=10.5, zeta=0.88)
  stepDampedSpring(
    state.dragVelX,
    state.filteredDragVelX * activeMotion,
    10.5,
    0.88,
    dt
  );
  stepDampedSpring(
    state.dragVelY,
    state.filteredDragVelY * activeMotion,
    10.5,
    0.88,
    dt
  );

  // 5. Secondary Hair / Braid / Tie Lag (omega=6.0, zeta=0.62)
  // Driven by the VELOCITY DERIVATIVE of head, shoulders, and drag — gentle lag, subtle overshoot, calm settle!
  const clampedHeadVelX = Math.max(-2.4, Math.min(2.4, state.lookSpringX.velocity));
  const clampedHeadVelY = Math.max(-2.4, Math.min(2.4, state.lookSpringY.velocity));
  const clampedTorsoVelX = Math.max(-1.6, Math.min(1.6, state.torsoSpringX.velocity));
  const clampedTorsoVelY = Math.max(-1.6, Math.min(1.6, state.torsoSpringY.velocity));

  const hairTargetX =
    (-clampedHeadVelX * 0.16 -
      clampedTorsoVelX * 0.22 -
      state.dragVelX.value * 0.48 -
      state.headTilt.velocity * 0.014) *
      hairSpringScale +
    dirOut.hairBreezeX * 0.34 * (0.25 + 0.75 * hairSpringScale);

  const hairTargetY =
    (-clampedHeadVelY * 0.12 -
      clampedTorsoVelY * 0.18 -
      state.dragVelY.value * 0.28 +
      (state.breathHair - 0.5) * 0.08) *
      hairSpringScale +
    dirOut.hairBreezeY * 0.26 * (0.25 + 0.75 * hairSpringScale);

  stepDampedSpring(state.hairSpringX, hairTargetX, 6.0, 0.62, dt);
  stepDampedSpring(state.hairSpringY, hairTargetY, 6.0, 0.62, dt);

  const tieTargetX =
    (-clampedTorsoVelX * 0.24 -
      state.torsoSpringX.value * 0.2 -
      state.dragVelX.value * 0.52) *
      hairSpringScale +
    dirOut.hairBreezeX * 0.22 * (0.25 + 0.75 * hairSpringScale);
  stepDampedSpring(state.tieSpringX, tieTargetX, 6.0, 0.62, dt);

  // Grounded upper body sway driven by torso spring + stillness-gated drift
  state.bodySwayX = damp(
    state.bodySwayX,
    dirOut.headSwayX + state.torsoSpringX.value * 0.55,
    4.6,
    dt
  );
  state.shoulderRoll = damp(
    state.shoulderRoll,
    (state.breathShoulder - 0.35) * 0.16 * activeMotion +
      dirOut.speechAccentShoulder * 1.1,
    5.2,
    dt
  );

  // 6. Localized Radial Touch Spring (omega=15.0, zeta=0.52) & 300ms ripple + anger level
  stepDampedSpring(state.touchSpring, 0, 15.0, 0.52, dt);
  stepDampedSpring(state.touchScaleDipSpring, 0, 14.0, 0.68, dt);
  stepDampedSpring(state.angerShakeSpring, 0, 28.0, 0.36, dt);

  if (state.touchRippleProgress < 1) {
    state.touchRippleProgress = Math.min(1, state.touchRippleProgress + dt / 0.3);
  }
  if (
    Math.abs(state.touchSpring.value) < 0.0015 &&
    Math.abs(state.touchSpring.velocity) < 0.008
  ) {
    state.touchSpring.value = 0;
    state.touchSpring.velocity = 0;
    if (state.touchKindCode !== 0 && state.touchRippleProgress >= 1) {
      state.touchKindCode = 0;
      state.touchStrength = 0;
    }
  }

  const angerStageNum = input.angerStage ?? 0;
  const hasNativeSternEyes =
    input.visualPose === "angry" || input.visualPose === "annoyed";
  // Native angry/annoyed artwork already has Makima's sharp furrowed brows; keep shader overlay subtle so brows never double-darken
  const targetAngerLevel = hasNativeSternEyes
    ? input.visualPose === "angry"
      ? 0.28
      : 0.14
    : Math.min(
        1,
        Math.max(
          angerStageNum >= 3 || input.emotion === "angry"
            ? 1.0
            : angerStageNum === 2
            ? 0.42
            : angerStageNum === 1
            ? 0.14
            : 0.0,
          gRt.angerOverlay
        )
      );
  state.angerLevel = damp(state.angerLevel, targetAngerLevel, 6.2, dt);

  const moodBlushTarget = Math.min(
    1,
    Math.max(
      // Native-blush sprites only need a light atmospheric enhancement
      input.visualPose === "flustered"
        ? 0.36
        : input.visualPose === "cute_peace" ||
          input.visualPose === "cute_cheek" ||
          input.visualPose === "heart_hands"
        ? 0.24
        : input.visualPose === "shy" || input.emotion === "shy"
        ? 0.54
        : input.visualPose === "shocked" ||
          input.visualPose === "startle" ||
          input.speechTone === "surprised"
        ? 0.2
        : input.visualPose === "celebrate" || input.emotion === "joy"
        ? 0.24
        : input.speechTone === "affectionate"
        ? 0.22
        : 0,
      gRt.blushBoost
    )
  );
  const blushLambda = moodBlushTarget > state.blushIntensity ? 4.5 : 0.65;
  state.blushIntensity = damp(state.blushIntensity, moodBlushTarget, blushLambda, dt);
  // Dedicated touch micro-blush decays gently over ~3.5s
  state.touchBlush = damp(state.touchBlush, 0, 0.48, dt);

  const targetMoodShadow =
    isSternMood || angerStageNum >= 3
      ? 0.78
      : angerStageNum === 2 ||
        input.visualPose === "annoyed" ||
        input.visualPose === "pout" ||
        input.emotion === "pout"
      ? 0.28
      : 0;
  state.moodShadow = damp(state.moodShadow, targetMoodShadow, 5.2, dt);

  const targetSleepyLid =
    input.visualPose === "sleepy"
      ? 0.32
      : input.emotion === "concerned"
      ? 0.14
      : 0;
  state.sleepyLid = damp(state.sleepyLid, targetSleepyLid, 4.5, dt);

  // 7. Expressive head tilt, phrase micro-nod (y +2px -> return), warm lean-in (scale +0.012, y -2px)
  let moodTiltBias = 0;
  if (isSternMood) moodTiltBias = 0;
  else if (input.visualPose === "smug") moodTiltBias = 0.95;
  else if (input.visualPose === "annoyed") moodTiltBias = -0.55;
  else if (input.visualPose === "flustered") moodTiltBias = -1.35;
  else if (input.visualPose === "cute_cheek") moodTiltBias = 1.15;
  else if (input.visualPose === "cute_peace") moodTiltBias = 1.25;
  else if (input.visualPose === "heart_hands") moodTiltBias = 0.65;
  else if (input.visualPose === "shocked") moodTiltBias = -0.4;
  else if (input.visualPose === "tease" || input.speechTone === "teasing") moodTiltBias = 1.25;
  else if (input.visualPose === "shy" || input.emotion === "shy") moodTiltBias = -1.15;
  else if (input.visualPose === "think") moodTiltBias = -0.95;
  else if (input.visualPose === "sleepy") moodTiltBias = 1.35;
  else if (input.visualPose === "pout" || input.emotion === "pout") moodTiltBias = -0.9;
  else if (input.visualPose === "side") moodTiltBias = -0.55;
  else if (input.speechTone === "comforting") moodTiltBias = 0.85;

  const breathHeadMicroTilt = (state.breathChest - 0.45) * 0.46 * activeMotion;
  // Smooth organic conversational head sway (1.85 + 3.05 rad/s — never jittery bobblehead!)
  const vocalHeadRhythm =
    input.isSpeaking && activeMotion > 0.05
      ? (Math.sin(state.elapsed * 1.85 + state.director.phaseA) * 0.65 +
          Math.sin(state.elapsed * 3.05 + state.director.phaseB) * 0.35) *
        Math.min(1, 0.24 + state.mouthOpen * 0.95) *
        0.58 *
        activeMotion
      : 0;
  const targetHeadTilt =
    (state.lookX * 1.75 + moodTiltBias) * activeMotion +
    breathHeadMicroTilt +
    vocalHeadRhythm +
    dirOut.headSwayTiltDeg +
    dirOut.speechAccentTiltDeg +
    gRt.headTiltDeg * activeMotion;
  // Fluid critically-weighted head spring (omega=7.2, zeta=0.86 -> silky organic motion, zero snap!)
  stepDampedSpring(state.headTilt, targetHeadTilt, 7.2, 0.86, dt);

  // Phrase-peak gentle micro-nod impulse (produces ~1.6px natural nod then settles smoothly)
  if (dirOut.speechNodImpulse > 0 && activeMotion > 0.05) {
    state.nodSpring.velocity += 15 * dirOut.speechNodImpulse;
  }
  stepDampedSpring(state.nodSpring, 0, 8.8, 0.9, dt);

  // Phrase lean-in spring (omega=8.5, zeta=0.90)
  stepDampedSpring(state.leanSpring, dirOut.speechAccentLean, 8.5, 0.9, dt);

  // Layered drift levitation
  state.floatX = damp(state.floatX, dirOut.levitateX, 5.0, dt);
  state.floatY = damp(state.floatY, dirOut.levitateY, 5.0, dt);
  state.floatRot = damp(state.floatRot, dirOut.levitateRotDeg, 5.0, dt);

  // Startle double-click micro-hop
  stepDampedSpring(state.startleSpring, 0, 11.5, 0.88, dt);

  // Two-phase pose Anticipation (~48ms, soft dip 1.4px, scale 0.991) -> Settle (omega=8.8, zeta=0.90)
  if (state.anticipationTimer > 0) {
    state.anticipationTimer = Math.max(0, state.anticipationTimer - dt);
  }
  const targetScale =
    state.anticipationTimer > 0 ? 1 - 0.009 * activeMotion : 1;
  const targetDipY = state.anticipationTimer > 0 ? 1.4 * activeMotion : 0;
  stepDampedSpring(state.poseScaleSpring, targetScale, 8.8, 0.9, dt);
  stepDampedSpring(state.poseDipYSpring, targetDipY, 8.8, 0.9, dt);

  // Advance cross-dissolve blend factor & trigger gentle follow-through landing impulse on different-silhouette swaps
  if (state.poseBlend < 1) {
    const step = input.reducedMotion
      ? 1
      : dt / Math.max(0.04, state.poseBlendDuration);
    state.poseBlend = Math.min(1, state.poseBlend + step);

    if (state.landingImpulsePending && state.poseBlend >= 0.82) {
      state.landingImpulsePending = false;
      if (!input.reducedMotion && activeMotion > 0.05) {
        const dirSign = state.lookX >= 0 ? 1 : -1;
        state.hairSpringX.velocity += dirSign * 1.4 * hairSpringScale;
        state.hairSpringY.velocity += 1.2 * hairSpringScale;
        state.tieSpringX.velocity += dirSign * 1.1 * hairSpringScale;
        state.torsoSpringY.velocity += 0.45 * activeMotion;
        state.headTilt.velocity += dirSign * 1.25 * activeMotion;
      }
    }
  }

  // Smooth depth weight damping (strictly Set 1 only)
  const depthLambda = input.targetDepthWeight < state.depthWeight ? 20 : 7;
  state.depthWeight = damp(
    state.depthWeight,
    input.targetDepthWeight,
    depthLambda,
    dt
  );

  // Smooth motion_mask weight damping (0 on side pose or when toggle OFF)
  const targetMotionMaskW = input.targetMotionMaskWeight ?? 0;
  const motionMaskLambda =
    targetMotionMaskW < state.motionMaskWeight ? 20 : 7;
  state.motionMaskWeight = damp(
    state.motionMaskWeight,
    targetMotionMaskW,
    motionMaskLambda,
    dt
  );
  state.motionMaskReadyBlend = damp(
    state.motionMaskReadyBlend,
    input.motionMaskLoaded ? 1 : 0,
    8,
    dt
  );

  // Adaptive rim-light & mood glow RGB (with optional additive gesture rim color override)
  const baseRgb = getEmotionRimRgb(
    input.visualPose,
    input.emotion,
    input.gesture,
    input.speechTone
  );
  const rimW = gRt.rimOverride ? gRt.rimOverrideWeight : 0;
  const targetRgb: [number, number, number] = gRt.rimOverride
    ? [
        baseRgb[0] * (1 - rimW) + gRt.rimOverride[0] * rimW,
        baseRgb[1] * (1 - rimW) + gRt.rimOverride[1] * rimW,
        baseRgb[2] * (1 - rimW) + gRt.rimOverride[2] * rimW,
      ]
    : baseRgb;
  state.glowRgb[0] = damp(state.glowRgb[0], targetRgb[0], 5.5, dt);
  state.glowRgb[1] = damp(state.glowRgb[1], targetRgb[1], 5.5, dt);
  state.glowRgb[2] = damp(state.glowRgb[2], targetRgb[2], 5.5, dt);

  // Container transform pivoted at upper chest (51%, 44%) with grounded natural weight shift (±3.2px)
  const weightShiftPx = state.weightShiftX * 3.2;
  const weightCounterTiltDeg = -state.weightShiftX * 0.55;
  const lookRotDeg = Math.max(
    -3.4,
    Math.min(
      3.4,
      state.floatRot +
        weightCounterTiltDeg +
        state.headTilt.value * 0.54 +
        state.torsoSpringX.value * 1.2 +
        gRt.bodyTiltDeg * activeMotion
    )
  );
  const dragRotDeg = Math.max(-4.2, Math.min(4.2, -state.dragVelX.value * 3.8));
  const transformRotateDeg = Math.max(-4.4, Math.min(4.4, lookRotDeg + dragRotDeg));

  const leanOffsetY = -1.6 * state.leanSpring.value;
  const exhaleShoulderDropY = dirOut.speechAccentShoulder < 0 ? -dirOut.speechAccentShoulder * 14 : 0;

  const breathLiftY = -(state.breathChest - 0.35) * 1.25 * activeMotion;
  const transformX =
    state.floatX +
    weightShiftPx +
    state.torsoSpringX.value * 3.6 * activeMotion +
    gRt.offsetX * activeMotion +
    Math.max(-3.2, Math.min(3.2, state.angerShakeSpring.value * 0.14 * activeMotion));
  const transformY =
    state.floatY +
    breathLiftY +
    state.torsoSpringY.value * 2.2 * activeMotion +
    state.poseDipYSpring.value +
    leanOffsetY +
    exhaleShoulderDropY +
    gRt.offsetY * activeMotion +
    Math.max(-1.2, Math.min(2.0, state.nodSpring.value * 0.11)) +
    Math.max(-3.2, Math.min(3.2, state.startleSpring.value * 0.06));
  const touchScaleDip = Math.max(
    -0.032,
    Math.min(0.02, state.touchScaleDipSpring.value * activeMotion)
  );
  const transformScale =
    state.poseScaleSpring.value *
    (1 + state.leanSpring.value * 0.012 + touchScaleDip + gRt.scaleDelta * activeMotion);

  // Zero-allocation reusable step result
  const res = state.stepResult;
  res.eyeStage = eyeStage;
  res.viseme = lipOut.viseme;
  res.transformX = transformX;
  res.transformY = transformY;
  res.transformRotateDeg = transformRotateDeg;
  res.transformScale = transformScale;
  return res;
}
