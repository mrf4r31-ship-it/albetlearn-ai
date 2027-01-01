"use client";

import { useEffect, useRef, useState } from "react";
import type {
  EmotionType,
  GazeHint,
  GestureType,
  SpeechTone,
} from "@/lib/companion/makimaPersona";
import {
  getPosePrewarmUrls,
  resolveManifestPreloadUrls,
  resolvePoseCalibration,
  supportsVp9AlphaWebm,
  type MakimaManifest,
  type MotionMaskKey,
  type PoseCalibrationEntry,
  type VisualPoseId,
} from "@/lib/companion/manifest";
import {
  sampleDeterministicSyllableLipSync,
  type LiveSpectralSample,
  type SpeechVisemeTimeline,
} from "@/lib/companion/speechViseme";
import {
  TEST_TALK_LONG_PHRASE,
  TEST_TALK_LONG_TIMELINE,
} from "@/lib/companion/lipSyncEngine";
import {
  createMotionPhysicsState,
  easeInOutCubic,
  resolveFrameFromManifest,
  rgbToCss,
  smoothstep01,
  stepMotionPhysics,
  triggerBodyTouchImpulse,
  triggerKineticGesture,
  triggerManualBlink,
  triggerPoseTransitionAnticipation,
  triggerSpeechPreRoll,
  triggerStartleMicroHop,
  type BodyTouchImpulse,
  type CompanionTelemetrySnapshot,
  type MeshQualityTier,
} from "@/lib/companion/motionPhysics";
import type { KineticGestureId } from "@/lib/companion/gestureLibrary";
import { sampleChoreographyPose } from "@/lib/companion/speechChoreography";
import { getPoseFaceRig } from "@/lib/companion/faceRigConfig";
import { triggerDirectorProceduralBlink } from "@/lib/companion/animationDirector";
import { ensureAlphaMaskLoaded } from "@/lib/companion/alphaHitTest";
import { makimaLipSyncChannel } from "@/store/useCompanionStore";

export type RenderQualityMode = "webgl" | "css";

export interface MakimaLiveCanvasProps {
  manifest: MakimaManifest;
  width: number;
  height: number;
  visualPose: VisualPoseId;
  manualPoseLocked?: boolean;
  emotion: EmotionType;
  gesture: GestureType;
  speechTone: SpeechTone;
  gazeHint?: GazeHint;
  angerStage?: 0 | 1 | 2 | 3;
  annoyance?: number;
  isSpeaking: boolean;
  renderQuality: RenderQualityMode;
  motionIntensity: number; // 0..100
  naturalness?: number; // 0..100 (Intensitas Gerak Alami)
  hairSpringStrength?: number; // 0..100 (Kekuatan Ayunan Rambut)
  depthStrength: number; // 0..100
  eyeRimIntensity?: number; // 0..100 (Kilau Mata & Rim Light)
  lipMorphMs?: number; // 38..65ms dual-frame viseme morph cross-fade
  speechAuraEnabled?: boolean; // subtle thin speech aura behind silhouette
  lastTouchedZone?: string;
  lastZoneCount?: number;
  motionMaskEnabled?: boolean;
  defringeRimEnabled: boolean;
  softBottomFade: number; // 0..1
  floatingEnabled: boolean;
  autoBlinkLipSync: boolean;
  reducedMotion: boolean;
  testBlinkTick: number;
  testTalkActive: boolean;
  startleTick: number;
  /** Latest triggered procedural kinetic gesture from store/director */
  activeKineticGesture?: {
    seq: number;
    id: KineticGestureId;
    directionSign?: number;
  } | null;
  /** Live drag velocity ref updated by Framer Motion drag handler (normalized -1..1) */
  dragVelocityRef: React.MutableRefObject<{ x: number; y: number }>;
  /** Optional zero-latency ref for firing localized body-zone touch/headpat physics impulses */
  touchImpulseRef?: React.MutableRefObject<{
    seq: number;
    impulse: BodyTouchImpulse | null;
  }>;
  /** Optional callback to mirror mood glow color to surrounding radial aura */
  onGlowColorFrame?: (cssRgba: string) => void;
  /** Optional callback to mirror sound ring level */
  onAudioLevelFrame?: (level: number) => void;
  /** Optional callback to mirror active resolved frame URL & calibration for alpha hit-testing */
  onActiveFrameChange?: (url: string, cal: PoseCalibrationEntry) => void;
  /** Optional throttled (~8Hz) telemetry callback for Debug Telemetry HUD */
  onTelemetryFrame?: (snapshot: CompanionTelemetrySnapshot) => void;
}

const HD_GRID_COLS = 40;
const HD_GRID_ROWS = 52;
const LOW_GRID_COLS = 24;
const LOW_GRID_ROWS = 32;
const CHEST_PIVOT_UV_X = 0.51;
const CHEST_PIVOT_UV_Y = 0.56;

function buildVertexShaderSource(supportsVertexTexture: boolean): string {
  return `
precision mediump float;

attribute vec2 aUv;
varying vec2 vUv;

uniform float uTime;
uniform vec2 uPivot;
uniform float uBreathChest;
uniform float uBreathShoulder;
uniform float uBreathHair;
uniform vec2 uLook;
uniform vec2 uTorsoFollow;
uniform float uHeadTilt;
uniform vec2 uDragVel;
uniform float uMotionScale;
uniform vec2 uHairLag;
uniform float uBodySway;
uniform float uShoulderRoll;
uniform float uTieSwing;
uniform float uMouthOpen;
uniform float uJawDrop;
uniform float uJawDropScale;
uniform float uBrowLift;
uniform float uCheekRaise;
uniform float uWeightShift;
uniform vec4 uMouthBox;
uniform float uMouthGuardMinX;
uniform float uIsProfile;
uniform vec2 uProcBlink;
uniform vec4 uLeftEyeBox;
uniform vec4 uRightEyeBox;
uniform vec2 uTouchUV;
uniform float uTouchAmp;
uniform float uTouchRadius;
uniform vec2 uTouchDir;
uniform float uTouchStrength;
uniform float uAspect;
uniform float uTouchKind;
uniform float uHasMotionMask;
uniform float uMotionMaskReady;
uniform float uMotionMaskWeight;
${supportsVertexTexture ? "uniform sampler2D uMotionMask;" : ""}

void main() {
  vUv = aUv;
  float m = uMotionScale;
  vec2 pos = aUv * 2.0 - 1.0;
  vec2 pivotNdc = uPivot * 2.0 - 1.0;

  // Procedural UV region weights (fallback whenever motion_mask texture is unavailable)
  float distCenter = abs(vUv.x - 0.514);
  float sideLockMask =
    smoothstep(0.08, 0.34, distCenter) *
    smoothstep(0.54, 0.74, vUv.y) *
    (1.0 - smoothstep(0.88, 0.97, vUv.y));
  float bangsMask =
    (1.0 - smoothstep(0.02, 0.22, distCenter)) *
    smoothstep(0.78, 0.85, vUv.y) *
    (1.0 - smoothstep(0.92, 0.98, vUv.y));
  float braidTailMask =
    smoothstep(0.10, 0.44, distCenter) *
    smoothstep(0.22, 0.58, vUv.y) *
    (1.0 - smoothstep(0.70, 0.84, vUv.y));
  float tieMask =
    (1.0 - smoothstep(0.015, 0.065, distCenter)) *
    smoothstep(0.28, 0.36, vUv.y) *
    (1.0 - smoothstep(0.56, 0.64, vUv.y));
  float tiePendulumW = smoothstep(0.62, 0.30, vUv.y);

  float chestBand =
    smoothstep(0.36, 0.54, vUv.y) * (1.0 - smoothstep(0.66, 0.82, vUv.y));
  float shoulderRegion =
    smoothstep(0.46, 0.64, vUv.y) *
    (1.0 - smoothstep(0.70, 0.80, vUv.y)) *
    smoothstep(0.10, 0.38, abs(vUv.x - 0.5));
  float headW = smoothstep(0.64, 0.92, vUv.y);
  float neckFollowW = smoothstep(0.48, 0.69, vUv.y) * (1.0 - headW) * 0.34;

  float procMaskR = clamp(
    sideLockMask + bangsMask * 0.42 + braidTailMask + tieMask * tiePendulumW * 0.85,
    0.0,
    1.0
  );
  float procMaskG = clamp(chestBand * 0.88 + shoulderRegion * 0.65, 0.0, 1.0);
  float procMaskB = clamp(headW + neckFollowW, 0.0, 1.0);

  vec3 baseMask = vec3(procMaskR, procMaskG, procMaskB);
${
  supportsVertexTexture
    ? `  if (uHasMotionMask > 0.5) {
    vec3 sampledMask = texture2D(uMotionMask, vUv).rgb;
    baseMask = mix(baseMask, sampledMask, clamp(uMotionMaskReady, 0.0, 1.0));
  }`
    : ""
}

  // Smoothly damped to 0 on 3/4 side pose or when Motion Mask is disabled
  float maskActiveW = clamp(uMotionMaskWeight, 0.0, 1.0);
  vec3 mask = baseMask * maskActiveW;

  // 1. Channel Green (mask.g): Volume-Preserving Asymmetric Breathing around Upper Chest Pivot
  // Lively Live2D ribcage expansion (+2.4% Y / -0.75% X) + phase-lagged shoulders
  vec2 fromPivot = pos - pivotNdc;
  float chestScaleY = uBreathChest * 0.024 * mask.g * m;
  float chestScaleX = -uBreathChest * 0.0075 * mask.g * m;
  pos.x += fromPivot.x * chestScaleX;
  pos.y += fromPivot.y * chestScaleY + uBreathChest * 0.0078 * mask.g * m;
  // Phase-lagged shoulders (t - 0.10s) rise gently right behind the ribcage
  pos.y += uBreathShoulder * 0.0062 * shoulderRegion * mask.g * m;

  // Weighted Torso Follow-Through + Grounded Hip-Anchored Counter-Balance Weight Shift
  float torsoWeight = smoothstep(0.14, 0.74, vUv.y);
  float hipAnchorShift = smoothstep(0.06, 0.78, vUv.y);
  pos.x += (uBodySway * 0.0052 + uTorsoFollow.x * 0.0088 + uWeightShift * 0.0058 * hipAnchorShift) * torsoWeight * m;
  pos.y += -uTorsoFollow.y * 0.0040 * torsoWeight * m;

  // 2. Channel Red (mask.r): Fluid 2nd-Order Secondary Hair / Braid / Tie Lag + Layered Breeze
  float hairWave1 = sin(uTime * 1.532 + vUv.y * 5.2);
  float hairWave2 = sin(uTime * 0.938 - vUv.y * 3.6 + vUv.x * 2.1);
  float hairWave3 = sin(uTime * 0.556 + vUv.y * 2.4 - vUv.x * 1.4);
  float layeredHairWave = hairWave1 * 0.52 + hairWave2 * 0.31 + hairWave3 * 0.17;
  float lowerTipBias = 1.0 - smoothstep(0.45, 0.72, vUv.y);

  pos.x += (
    layeredHairWave * 0.0054 +
    uHairLag.x * 0.0185 +
    uTieSwing * 0.0095 * lowerTipBias -
    uDragVel.x * 0.017
  ) * mask.r * m;
  pos.y += (
    hairWave2 * 0.0018 +
    uHairLag.y * 0.0095 +
    uBreathHair * 0.0042
  ) * mask.r * m;

  // 3. Channel Blue (mask.b): Expressive Solid Head Parallax & Fluid Neck Tilt (zero jelly pinch)
  vec2 neckPivot = vec2(pivotNdc.x, 0.30);
  float headAngle = clamp((uHeadTilt * 0.0082 + uLook.x * 0.0064) * mask.b * m, -0.092, 0.092);
  float ca = cos(headAngle);
  float sa = sin(headAngle);
  vec2 relHead = pos - neckPivot;
  pos = neckPivot + vec2(
    relHead.x * ca - relHead.y * sa,
    relHead.x * sa + relHead.y * ca
  );

  pos.x += uLook.x * 0.0110 * mask.b * m;
  pos.y += -uLook.y * 0.0068 * mask.b * m;

  // 3a. Perspective-safe breathing & gaze on poses with damped mask (e.g. 3/4 side pose)
  float dampedW = 1.0 - maskActiveW;
  if (dampedW > 0.001) {
    float smoothUpper = smoothstep(0.18, 0.90, vUv.y);
    pos.x += fromPivot.x * (-uBreathChest * 0.0035) * smoothUpper * dampedW * m;
    pos.y += (fromPivot.y * (uBreathChest * 0.011) + uBreathChest * 0.0032) * smoothUpper * dampedW * m;
    pos.x += uLook.x * 0.0038 * smoothUpper * dampedW * m;
    pos.y += -uLook.y * 0.0022 * smoothUpper * dampedW * m;
  }

  // 3b. Dynamic Jaw/Chin Micro-Drop (0..2.2px below mouth line, fading to 0 at collar/neck).
  // STRICTLY guarded by uJawDropScale = 0 on hand-at-chin poses (idle_lip, think, think_alt, sleepy, side, cute_cheek, flustered)!
  if (uJawDrop > 0.02 && uJawDropScale > 0.01 && uIsProfile < 0.5) {
    float chinCenterY = uMouthBox.y - 0.022;
    float chinMask =
      (1.0 - smoothstep(0.020, 0.078, abs(vUv.x - uMouthBox.x))) *
      smoothstep(uMouthBox.y - 0.056, chinCenterY, vUv.y) *
      (1.0 - smoothstep(uMouthBox.y - 0.005, uMouthBox.y + 0.007, vUv.y)) *
      smoothstep(uMouthGuardMinX, uMouthGuardMinX + 0.012, vUv.x);
    // ~2.2px on 1344px height = 0.00327 NDC max
    pos.y -= uJawDrop * uJawDropScale * 0.0032 * chinMask * m;
  }

  // 3c. Speaking Brow Emphasis Lift (0..1.4px above eyeLineYNorm on vocal emphasis peaks)
  if (uBrowLift > 0.02 && uIsProfile < 0.5) {
    vec2 browL = (vUv - vec2(uLeftEyeBox.x, uLeftEyeBox.y + 0.024)) * vec2(22.0, 62.0);
    vec2 browR = (vUv - vec2(uRightEyeBox.x, uRightEyeBox.y + 0.024)) * vec2(22.0, 62.0);
    float browMask = clamp(exp(-dot(browL, browL)) + exp(-dot(browR, browR)), 0.0, 1.0);
    // ~1.4px on 1344px height = 0.00208 NDC max
    pos.y += uBrowLift * 0.0020 * browMask * m;
  }

  // 3d. Warm Speaking Cheek Raise (0..1.0px subtle smiling cheek lift on affectionate/proud/teasing/shy tones)
  if (uCheekRaise > 0.02 && uIsProfile < 0.5) {
    vec2 chkL = (vUv - vec2(uLeftEyeBox.x - 0.006, uLeftEyeBox.y - 0.036)) * vec2(24.0, 42.0);
    vec2 chkR = (vUv - vec2(uRightEyeBox.x + 0.006, uRightEyeBox.y - 0.036)) * vec2(24.0, 42.0);
    float chkMask = clamp(exp(-dot(chkL, chkL)) + exp(-dot(chkR, chkR)), 0.0, 1.0);
    // ~1.0px on 1344px height = 0.00148 NDC max
    pos.y += uCheekRaise * 0.0014 * chkMask * m;
  }

  // Subtle eyelid vertex micro-dip for procedural blink poses (locked to faceRig eye boxes)
  if (uProcBlink.x > 0.02 && uLeftEyeBox.z > 0.001) {
    vec2 dL = (vUv - uLeftEyeBox.xy) * vec2(26.0, 75.0);
    pos.y -= uProcBlink.x * exp(-dot(dL, dL)) * 0.0038;
  }
  if (uProcBlink.y > 0.02 && uRightEyeBox.z > 0.001) {
    vec2 dR = (vUv - uRightEyeBox.xy) * vec2(26.0, 75.0);
    pos.y -= uProcBlink.y * exp(-dot(dR, dR)) * 0.0038;
  }

  // 4. Grounded Chest-Pivot Drag Shear / Follow-Through (upper torso leans cleanly, lower hips stay grounded)
  float upperFromPivot = smoothstep(uPivot.y - 0.28, 0.94, vUv.y);
  pos.x -= uDragVel.x * 0.010 * upperFromPivot * m;
  pos.y += uDragVel.y * 0.007 * upperFromPivot * m;

  // 5. Localized Radial Touch Spring (2nd-order damped vertex deformation right at clicked UV)
  if (abs(uTouchAmp) > 0.0005 && uTouchStrength > 0.001) {
    vec2 tDelta = vUv - uTouchUV;
    tDelta.x *= uAspect;
    float tDist = length(tDelta);
    float tRad = max(uTouchRadius, 0.04);
    float tFalloff = exp(-(tDist * tDist) / (2.0 * tRad * tRad));
    vec2 pushVec = normalize(tDelta + vec2(0.0001));

    // Smooth localized indent + elastic push outward + directional recoil follow-through
    pos.xy += pushVec * tFalloff * uTouchAmp * 0.018 * uTouchStrength * m;
    pos.y  -= tFalloff * uTouchAmp * 0.012 * uTouchStrength * m;
    pos.xy += uTouchDir * tFalloff * uTouchAmp * 0.009 * uTouchStrength * m;

    // Subtle secondary hair wave when patting crown or brushing hair locks
    float hairTouchMask = mix(
      sideLockMask + braidTailMask,
      mask.r,
      uHasMotionMask * uMotionMaskReady * maskActiveW
    );
    if (uTouchKind < 1.5) {
      float crownW = smoothstep(0.66, 0.96, vUv.y);
      pos.y -= uTouchAmp * 0.010 * crownW * (0.4 + 0.6 * tFalloff) * uTouchStrength * m;
      pos.x += sign(vUv.x - 0.5) * uTouchAmp * 0.007 * clamp(hairTouchMask + bangsMask * 0.6, 0.0, 1.0) * uTouchStrength * m;
    } else if (uTouchKind > 2.5 && uTouchKind < 3.5) {
      float wave = sin(vUv.y * 12.0 - uTime * 9.5) * 0.5 + 0.5;
      pos.x += uTouchDir.x * uTouchAmp * 0.009 * hairTouchMask * wave * uTouchStrength * m;
    }
  }

  // Slight inset padding so edge displacements never clip canvas bounds
  pos *= 0.962;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;
}

const FRAGMENT_SHADER_SRC = `
precision mediump float;

varying vec2 vUv;

uniform sampler2D uTexA;
uniform sampler2D uTexB;
uniform sampler2D uDepthTex;

uniform vec4 uCalA; // (scale, offsetX, offsetY, originY)
uniform vec4 uCalB;
uniform float uBlend;
uniform float uIsDifferentSilhouette;
uniform float uDepthWeight;
uniform float uDepthWeightA;
uniform float uDepthWeightB;
uniform float uDepthStrength;
uniform vec2 uLook;
uniform vec2 uEyeLook;
uniform float uEyeTrackWeight;
uniform float uEyeCatchlight;
uniform vec2 uProcBlink;
uniform vec4 uLeftEyeBox;
uniform vec4 uRightEyeBox;
uniform vec4 uMouthBox;
uniform float uProcMouthOpen;
uniform float uMouthRoundness;
uniform float uMouthSmileBias;
uniform float uMouthEraseScale;
uniform float uMouthGuardMinX;
uniform float uFaceTiltRad;
uniform float uMouthTiltRad;
uniform float uSleepyLid;
uniform float uMoodShadow;
uniform float uAngerLevel;
uniform float uHeadTilt;
uniform vec2 uDragVel;
uniform float uGlintRimIntensity;
uniform float uDefringeRim;
uniform vec3 uRimColor;
uniform float uBottomFade;
uniform float uBlush;
uniform float uTouchBlush;
uniform float uSpeechGlow;
uniform vec2 uTouchUV;
uniform float uTouchRipple;
uniform vec3 uTouchColor;
uniform vec2 uTexelSize;

// Aspect ratio of Makima v2 canvas (836 / 1344 = 0.62202) for distortion-free tilted rotation
const float CANVAS_ASPECT = 0.62202;

vec2 rotateFaceDelta(vec2 deltaUv, float angleRad) {
  float c = cos(angleRad);
  float s = sin(angleRad);
  vec2 metric = vec2(deltaUv.x * CANVAS_ASPECT, deltaUv.y);
  vec2 rot = vec2(metric.x * c + metric.y * s, -metric.x * s + metric.y * c);
  return vec2(rot.x / CANVAS_ASPECT, rot.y);
}

vec2 unrotateFaceDelta(vec2 localDelta, float angleRad) {
  return rotateFaceDelta(localDelta, -angleRad);
}

vec2 calibrateUv(vec2 uv, vec4 cal) {
  vec2 pivot = vec2(0.5, cal.w);
  vec2 shifted = uv - vec2(cal.y, cal.z);
  return (shifted - pivot) / max(cal.x, 0.01) + pivot;
}

vec2 applyLiveIrisShift(vec2 uv) {
  if (uEyeTrackWeight <= 0.01) return uv;
  // Tight inner-iris mask so upper/lower eyelashes NEVER warp when Makima shifts her gaze!
  vec2 dL = (uv - uLeftEyeBox.xy) / max(uLeftEyeBox.zw * vec2(0.58, 0.72), vec2(0.001));
  vec2 dR = (uv - uRightEyeBox.xy) / max(uRightEyeBox.zw * vec2(0.58, 0.72), vec2(0.001));
  float mL = step(0.001, uLeftEyeBox.z) * (1.0 - smoothstep(0.28, 0.96, length(dL)));
  float mR = step(0.001, uRightEyeBox.z) * (1.0 - smoothstep(0.28, 0.96, length(dR)));
  float eyeMask = clamp(mL + mR, 0.0, 1.0) * uEyeTrackWeight;
  vec2 shift = vec2(uEyeLook.x * 0.0032, -uEyeLook.y * 0.0014) * eyeMask;
  return clamp(uv - shift, vec2(0.002), vec2(0.998));
}

vec4 sampleWithDepth(sampler2D tex, vec2 uv, float layerDepthMask) {
  if (uv.x <= 0.001 || uv.x >= 0.999 || uv.y <= 0.001 || uv.y >= 0.999) {
    return vec4(0.0);
  }
  vec2 eyeUv = applyLiveIrisShift(uv);
  vec4 baseCol = texture2D(tex, eyeUv);
  float dw = layerDepthMask * uDepthWeight * uDepthStrength;
  if (dw <= 0.00005 || baseCol.a < 0.05) {
    return baseCol;
  }
  float d = texture2D(uDepthTex, eyeUv).r;
  float edgeSafe = smoothstep(0.05, 0.35, baseCol.a);
  vec2 offset = (d - 0.5) * vec2(uLook.x, -uLook.y) * dw * edgeSafe;
  vec2 dUv = clamp(eyeUv - offset, vec2(0.002), vec2(0.998));
  vec4 dispCol = texture2D(tex, dUv);
  if (dispCol.a < 0.05) {
    return baseCol;
  }
  return mix(baseCol, dispCol, edgeSafe);
}

float sampleBlendedAlpha(vec2 uvA, vec2 uvB, vec2 delta, float blendT) {
  vec2 aUv = uvA + delta;
  vec2 bUv = uvB + delta;
  float aA = (aUv.x > 0.001 && aUv.x < 0.999 && aUv.y > 0.001 && aUv.y < 0.999)
    ? texture2D(uTexA, aUv).a
    : 0.0;
  float aB = (bUv.x > 0.001 && bUv.x < 0.999 && bUv.y > 0.001 && bUv.y < 0.999)
    ? texture2D(uTexB, bUv).a
    : 0.0;
  return mix(aA, aB, blendT);
}

void main() {
  vec2 uvA = calibrateUv(vUv, uCalA);
  vec2 uvB = calibrateUv(vUv, uCalB);

  vec4 colA = sampleWithDepth(uTexA, uvA, uDepthWeightA);
  vec4 colB = sampleWithDepth(uTexB, uvB, uDepthWeightB);

  float blendT = clamp(uBlend, 0.0, 1.0);
  vec4 col;

  if (uIsDifferentSilhouette > 0.5 && blendT > 0.001 && blendT < 0.999) {
    // Two-Phase Anti-Ghosting Swap for arm/body pose changes:
    // 1) Shared torso/head cross-dissolves cleanly with midpoint opacity compensation on t in [0.30, 0.70]
    // 2) Non-overlapping arms/hands use a crisp handoff so outgoing hand clears before incoming hand peaks!
    float overlap = smoothstep(0.15, 0.65, min(colA.a, colB.a));
    float midWindow = smoothstep(0.24, 0.36, blendT) * (1.0 - smoothstep(0.64, 0.76, blendT));

    // Shared silhouette blend + gentle midpoint alpha boost toward max(aA, aB)
    vec4 bodyCol = mix(colA, colB, blendT);
    float maxA = max(colA.a, colB.a);
    if (bodyCol.a > 0.004) {
      float boostedBodyA = mix(bodyCol.a, maxA, midWindow * 0.65);
      bodyCol = vec4((bodyCol.rgb / bodyCol.a) * boostedBodyA, boostedBodyA);
    }

    // Crisp non-overlapping limb handoff (eliminates faded 50%/50% double-hand ghosting!)
    float wA = 1.0 - smoothstep(0.28, 0.50, blendT);
    float wB = smoothstep(0.46, 0.68, blendT);
    vec4 limbCol = colA * wA + colB * wB;
    // Gently reinforce dominant active limb opacity at midpoint so hands stay solid
    float domA = max(colA.a * wA, colB.a * wB);
    if (limbCol.a > 0.004) {
      float targetLimbA = mix(limbCol.a, min(maxA, domA * 1.22), midWindow * 0.45);
      limbCol = vec4((limbCol.rgb / limbCol.a) * targetLimbA, targetLimbA);
    }

    col = mix(limbCol, bodyCol, overlap);
  } else {
    // Same-Silhouette Swap (blink, viseme, smile): smooth cross-dissolve + alpha compensation against flicker
    float st = smoothstep(0.0, 1.0, blendT);
    col = mix(colA, colB, st);
    float midWindow = smoothstep(0.20, 0.45, st) * (1.0 - smoothstep(0.55, 0.80, st));
    float maxA = max(colA.a, colB.a);
    if (col.a > 0.004 && min(colA.a, colB.a) > 0.04) {
      float compA = mix(col.a, maxA, midWindow * 0.42);
      col = vec4((col.rgb / col.a) * compA, compA);
    }
  }

  if (col.a <= 0.003) {
    // Thin Speech Aura Ring strictly BEHIND silhouette when Makima speaks (opacity <= 0.16, never covers face or UI)
    if (uSpeechGlow > 0.02 && vUv.y > 0.08) {
      vec2 auraStep = uTexelSize * 8.5;
      float nA =
        sampleBlendedAlpha(uvA, uvB, vec2(-auraStep.x, 0.0), blendT) +
        sampleBlendedAlpha(uvA, uvB, vec2( auraStep.x, 0.0), blendT) +
        sampleBlendedAlpha(uvA, uvB, vec2(0.0,  auraStep.y), blendT) +
        sampleBlendedAlpha(uvA, uvB, vec2(0.0, -auraStep.y), blendT) +
        sampleBlendedAlpha(uvA, uvB, vec2(-auraStep.x * 0.72,  auraStep.y * 0.72), blendT) +
        sampleBlendedAlpha(uvA, uvB, vec2( auraStep.x * 0.72,  auraStep.y * 0.72), blendT) +
        sampleBlendedAlpha(uvA, uvB, vec2(-auraStep.x * 0.72, -auraStep.y * 0.72), blendT) +
        sampleBlendedAlpha(uvA, uvB, vec2( auraStep.x * 0.72, -auraStep.y * 0.72), blendT);
      float halo = clamp(nA * 0.125, 0.0, 1.0) * smoothstep(0.08, 0.35, vUv.y);
      float auraAlpha = halo * clamp(uSpeechGlow, 0.0, 1.0) * 0.16;
      if (auraAlpha > 0.002) {
        gl_FragColor = vec4(uRimColor * auraAlpha, auraAlpha);
        return;
      }
    }
    gl_FragColor = vec4(0.0);
    return;
  }

  // Fragment Defringe & Adaptive Directional Rim Light for Deep Navy (#060D1F)
  if (uDefringeRim > 0.5) {
    float safeA = max(col.a, 0.004);
    vec3 straight = col.rgb / safeA;

    // Softly clean white semi-transparent halo fringe (alpha ~ 0.05..0.45)
    float fringeBand = smoothstep(0.04, 0.14, col.a) * (1.0 - smoothstep(0.32, 0.48, col.a));
    float luma = dot(straight, vec3(0.299, 0.587, 0.114));
    float maxC = max(max(straight.r, straight.g), straight.b);
    float minC = min(min(straight.r, straight.g), straight.b);
    float sat = maxC - minC;
    float whiteHalo = fringeBand * smoothstep(0.56, 0.90, luma) * (1.0 - smoothstep(0.08, 0.32, sat));
    vec3 deepNavy = vec3(0.024, 0.051, 0.122);
    straight = mix(straight, mix(deepNavy, uRimColor, 0.28), whiteHalo * 0.72);

    // Thin neighbor-alpha rim light biased toward cursor direction & emotion color
    vec2 stepUv = uTexelSize * 2.2;
    float aL = sampleBlendedAlpha(uvA, uvB, vec2(-stepUv.x, 0.0), blendT);
    float aR = sampleBlendedAlpha(uvA, uvB, vec2( stepUv.x, 0.0), blendT);
    float aU = sampleBlendedAlpha(uvA, uvB, vec2(0.0,  stepUv.y), blendT);
    float aD = sampleBlendedAlpha(uvA, uvB, vec2(0.0, -stepUv.y), blendT);
    vec2 outGrad = vec2(aL - aR, aD - aU);
    float edgeMag = clamp(length(outGrad), 0.0, 1.0);
    vec2 lightDir = normalize(vec2(uLook.x * 0.85, -uLook.y * 0.55 + 0.48));
    float dirBoost = clamp(dot(normalize(outGrad + vec2(0.0001)), lightDir) * 0.5 + 0.5, 0.0, 1.0);
    float rimFactor = edgeMag * smoothstep(0.18, 0.85, col.a) * (0.32 + 0.68 * dirBoost);
    rimFactor *= smoothstep(0.12, 0.56, vUv.y);
    // Boost rim slightly into deep crimson when Makima reaches cold anger (uAngerLevel -> 1)
    float glintRim = clamp(uGlintRimIntensity, 0.0, 1.0);
    float rimStrength = mix(0.26, 0.38, clamp(uAngerLevel, 0.0, 1.0)) * (0.22 + 0.78 * glintRim);
    straight += uRimColor * rimFactor * rimStrength;

    // Normal-from-Depth 2.5D Dynamic Lighting (Set 1 idleFrames via uDepthTex central differences)
    float depthLightMask = clamp(uDepthWeight * uDepthWeightB * (uDepthStrength / 0.0085), 0.0, 1.0);
    if (depthLightMask > 0.01 && col.a > 0.35) {
      vec2 dStep = uTexelSize * 2.0;
      float dC = texture2D(uDepthTex, uvB).r;
      float dL = texture2D(uDepthTex, clamp(uvB - vec2(dStep.x, 0.0), vec2(0.002), vec2(0.998))).r;
      float dR = texture2D(uDepthTex, clamp(uvB + vec2(dStep.x, 0.0), vec2(0.002), vec2(0.998))).r;
      float dU = texture2D(uDepthTex, clamp(uvB + vec2(0.0, dStep.y), vec2(0.002), vec2(0.998))).r;
      float dD = texture2D(uDepthTex, clamp(uvB - vec2(0.0, dStep.y), vec2(0.002), vec2(0.998))).r;
      vec3 synthNormal = normalize(vec3((dL - dR) * 2.8, (dD - dU) * 2.8, 1.0));
      vec3 keyLightDir = normalize(vec3(0.32 + uLook.x * 0.45, 0.42 - uLook.y * 0.30, 0.85));
      float ndotl = clamp(dot(synthNormal, keyLightDir), 0.0, 1.0);
      // Clean anime cel-safe directional highlight (max +8%) + soft neck/hair cavity recess (-5%)
      float highlight = smoothstep(0.55, 0.98, ndotl) * 0.08 * depthLightMask;
      float avgNb = (dL + dR + dU + dD) * 0.25;
      float cavity = clamp((avgNb - dC) * 4.5, 0.0, 1.0) * 0.05 * depthLightMask;
      vec3 keyTint = mix(vec3(0.97, 0.99, 1.04), vec3(1.03, 1.02, 1.0), 0.55);
      straight = straight * (1.0 - cavity) + straight * keyTint * highlight;
    }

    // Soft ambient wrap for consistent Deep Navy 3D volume across all poses
    float horizCurve = clamp((vUv.x - 0.514) * 3.1, -1.0, 1.0);
    float keyDot = horizCurve * (uLook.x * 0.55 + 0.25) + (vUv.y - 0.52) * 0.16;
    vec3 warmKey = vec3(1.025, 1.01, 0.99);
    vec3 coolWrap = vec3(0.945, 0.97, 1.035);
    straight *= mix(coolWrap, warmKey, clamp(keyDot * 0.42 + 0.52, 0.0, 1.0));

    // Silky Anisotropic Hair Sheen Band (+5-7% clean glint on coral hair shifting with head tilt/drag)
    float isCoralHair = smoothstep(0.38, 0.58, straight.r) * smoothstep(0.11, 0.24, straight.r - straight.g) * smoothstep(0.10, 0.22, straight.r - straight.b);
    float crownBand = smoothstep(0.815, 0.875, vUv.y) * (1.0 - smoothstep(0.915, 0.958, vUv.y));
    float sheenCenter = 0.514 + uLook.x * 0.065 + uHeadTilt * 0.008 - uDragVel.x * 0.05;
    float sheenArc = exp(-pow((vUv.x - sheenCenter) / 0.125, 2.0)) * exp(-pow((vUv.y - (0.892 - abs(vUv.x - sheenCenter) * 0.18)) / 0.019, 2.0));
    float sideHairBand = smoothstep(0.45, 0.72, vUv.y) * (1.0 - smoothstep(0.76, 0.86, vUv.y)) * smoothstep(0.10, 0.28, abs(vUv.x - 0.514));
    float sideGlint = exp(-pow((vUv.y - (0.64 + uHeadTilt * 0.006)) / 0.045, 2.0)) * sideHairBand * 0.45;
    straight += vec3(1.0, 0.90, 0.86) * isCoralHair * (crownBand * sheenArc + sideGlint) * (0.065 + 0.095 * glintRim);

    float cleanA = col.a * smoothstep(0.02, 0.075, col.a);
    col = vec4(straight * cleanA, cleanA);
  }

  // Calibrated face UV locks catchlights, tilted eyelids, guarded mouth, blush & shadow across poses
  vec2 faceUv = uvB;

  // Subtle Eye Specular Glint Tracking (HD Game crisp tiny highlight, alpha ~0.22-0.32, max ~2.5px shift)
  float blinkDamp = 1.0 - smoothstep(0.20, 0.36, max(uProcBlink.x, uProcBlink.y));
  if (uEyeCatchlight > 0.02 && blinkDamp > 0.02 && col.a > 0.45) {
    // Max ~2.5px shift on 836x1344 => 0.0030 X, 0.0019 Y
    vec2 glintOff = vec2(-0.0036 + clamp(uEyeLook.x, -1.0, 1.0) * 0.0030, 0.0022 - clamp(uEyeLook.y, -1.0, 1.0) * 0.0019);
    vec2 gL = (faceUv - (uLeftEyeBox.xy + glintOff)) / vec2(0.0034, 0.0024);
    vec2 gR = (faceUv - (uRightEyeBox.xy + glintOff)) / vec2(0.0034, 0.0024);
    float glintL = step(0.001, uLeftEyeBox.z) * exp(-dot(gL, gL));
    float glintR = step(0.001, uRightEyeBox.z) * exp(-dot(gR, gR));
    float glintAlpha = mix(0.22, 0.34, clamp(uGlintRimIntensity, 0.0, 1.0));
    float glint = clamp(glintL + glintR, 0.0, 1.0) * uEyeCatchlight * blinkDamp * glintAlpha;
    col.rgb += vec3(1.0, 0.99, 0.95) * glint * col.a;
  }

  // Hair strand protection helper (keeps Makima's coral bangs crisp IN FRONT of procedural eyelids!)
  vec3 currentStraightFace = col.rgb / max(col.a, 0.004);
  float isCoralBangPixel =
    smoothstep(0.34, 0.50, currentStraightFace.r) *
    smoothstep(0.11, 0.22, currentStraightFace.r - currentStraightFace.g) *
    smoothstep(0.09, 0.20, currentStraightFace.r - currentStraightFace.b);
  float bangSafe = 1.0 - isCoralBangPixel;

  // Natural Tilted Asymmetric Anime Eyelid Sweep v2 (full sclera coverage + curved anime lash arch + eyelid crease + bang protection!)
  float lidFactorL = max(uProcBlink.x, uSleepyLid * 0.42 * step(0.001, uLeftEyeBox.z));
  float lidFactorR = max(uProcBlink.y, uSleepyLid * 0.42 * step(0.001, uRightEyeBox.z));
  if ((lidFactorL > 0.03 || lidFactorR > 0.03) && col.a > 0.45 && bangSafe > 0.02) {
    vec2 eL = rotateFaceDelta(faceUv - uLeftEyeBox.xy, uFaceTiltRad);
    vec2 eR = rotateFaceDelta(faceUv - uRightEyeBox.xy, uFaceTiltRad);

    // Almond eye coverage spanning full sclera + upper & lower lashes so 0% yellow iris ever leaks at corners
    vec2 nL = eL / max(uLeftEyeBox.zw * vec2(1.10, 1.24), vec2(0.001));
    vec2 nR = eR / max(uRightEyeBox.zw * vec2(1.10, 1.24), vec2(0.001));
    float eyeAreaL = step(0.001, uLeftEyeBox.z) * (1.0 - smoothstep(0.78, 1.06, length(nL))) * bangSafe;
    float eyeAreaR = step(0.001, uRightEyeBox.z) * (1.0 - smoothstep(0.78, 1.06, length(nR))) * bangSafe;

    float tL = smoothstep(0.03, 0.96, clamp(lidFactorL, 0.0, 1.0));
    float tR = smoothstep(0.03, 0.96, clamp(lidFactorR, 0.0, 1.0));
    float ryL = max(uLeftEyeBox.w, 0.008);
    float ryR = max(uRightEyeBox.w, 0.008);
    float xNormL = clamp(eL.x / max(uLeftEyeBox.z, 0.008), -1.2, 1.2);
    float xNormR = clamp(eR.x / max(uRightEyeBox.z, 0.008), -1.2, 1.2);

    // Upper eyelid sweeps cleanly down; near full close it also covers the lower iris/lash rim completely
    float curveL = mix(-0.42, 0.28, smoothstep(0.55, 1.0, tL)) * ryL * (xNormL * xNormL);
    float curveR = mix(-0.42, 0.28, smoothstep(0.55, 1.0, tR)) * ryR * (xNormR * xNormR);
    float lidEdgeL = mix(ryL * 1.12, -ryL * 0.44, tL) + curveL;
    float lidEdgeR = mix(ryR * 1.12, -ryR * 0.44, tR) + curveR;
    // Lower eyelid rises gently during final 30% of closure so lower sclera/iris is 100% sealed!
    float lowerSealL = mix(-ryL * 1.15, lidEdgeL - ryL * 0.08, smoothstep(0.68, 0.98, tL));
    float lowerSealR = mix(-ryR * 1.15, lidEdgeR - ryR * 0.08, smoothstep(0.68, 0.98, tR));

    float skinMaskL = max(
      smoothstep(lidEdgeL - 0.0018, lidEdgeL + 0.0014, eL.y),
      1.0 - smoothstep(lowerSealL - 0.0014, lowerSealL + 0.0018, eL.y)
    ) * eyeAreaL * smoothstep(0.03, 0.16, tL);
    float skinMaskR = max(
      smoothstep(lidEdgeR - 0.0018, lidEdgeR + 0.0014, eR.y),
      1.0 - smoothstep(lowerSealR - 0.0014, lowerSealR + 0.0018, eR.y)
    ) * eyeAreaR * smoothstep(0.03, 0.16, tR);

    // Tapered anime eyelash stroke (crisp ~2.2px at center, tapering cleanly toward corners)
    float lashWidthL = max(0.0012, 0.0019 * (1.0 - 0.42 * xNormL * xNormL));
    float lashWidthR = max(0.0012, 0.0019 * (1.0 - 0.42 * xNormR * xNormR));
    float cornerFadeL = 1.0 - smoothstep(0.86, 1.08, abs(xNormL));
    float cornerFadeR = 1.0 - smoothstep(0.86, 1.08, abs(xNormR));
    float lashL = exp(-pow((eL.y - lidEdgeL) / lashWidthL, 2.0)) * eyeAreaL * cornerFadeL * smoothstep(0.06, 0.24, tL);
    float lashR = exp(-pow((eR.y - lidEdgeR) / lashWidthR, 2.0)) * eyeAreaR * cornerFadeR * smoothstep(0.06, 0.24, tR);

    // Subtle thin anime eyelid crease ~3.5px above the closed lash line
    float creaseEdgeL = lidEdgeL + ryL * 0.34 - ryL * 0.12 * xNormL * xNormL;
    float creaseEdgeR = lidEdgeR + ryR * 0.34 - ryR * 0.12 * xNormR * xNormR;
    float creaseL = exp(-pow((eL.y - creaseEdgeL) / 0.0009, 2.0)) * eyeAreaL * (1.0 - smoothstep(0.60, 0.92, abs(xNormL))) * smoothstep(0.35, 0.85, tL) * 0.34;
    float creaseR = exp(-pow((eR.y - creaseEdgeR) / 0.0009, 2.0)) * eyeAreaR * (1.0 - smoothstep(0.60, 0.92, abs(xNormR))) * smoothstep(0.35, 0.85, tR) * 0.34;

    // Sample clean cheek skin right beneath each eye for seamless color match across blush/angry/shadow poses
    vec2 skinUvL = clamp(uLeftEyeBox.xy + unrotateFaceDelta(vec2(0.0, -ryL * 1.65), uFaceTiltRad), vec2(0.02), vec2(0.98));
    vec2 skinUvR = clamp(uRightEyeBox.xy + unrotateFaceDelta(vec2(0.0, -ryR * 1.65), uFaceTiltRad), vec2(0.02), vec2(0.98));
    vec4 sL = texture2D(uTexB, skinUvL);
    vec4 sR = texture2D(uTexB, skinUvR);
    vec3 fallbackSkin = vec3(0.962, 0.862, 0.822);
    vec3 rawSkinL = sL.a > 0.7 ? (sL.rgb / max(sL.a, 0.004)) : fallbackSkin;
    vec3 rawSkinR = sR.a > 0.7 ? (sR.rgb / max(sR.a, 0.004)) : fallbackSkin;
    // Guard against dark/non-skin sample (e.g. bangs or finger)
    vec3 skinL = mix(fallbackSkin, rawSkinL, smoothstep(0.62, 0.82, rawSkinL.r) * 0.78);
    vec3 skinR = mix(fallbackSkin, rawSkinR, smoothstep(0.62, 0.82, rawSkinR.r) * 0.78);
    // Gentle warm eyelid shade toward upper brow
    skinL *= mix(1.0, 0.965, clamp((eL.y - lidEdgeL) / (ryL * 1.4), 0.0, 1.0));
    skinR *= mix(1.0, 0.965, clamp((eR.y - lidEdgeR) / (ryR * 1.4), 0.0, 1.0));

    vec3 lashInk = vec3(0.16, 0.09, 0.11);
    vec3 creaseInk = vec3(0.56, 0.36, 0.34);

    if (skinMaskL + lashL > 0.005) {
      vec3 lidColL = mix(skinL, creaseInk, creaseL);
      lidColL = mix(lidColL, lashInk, smoothstep(0.18, 0.78, lashL));
      float covL = clamp(max(skinMaskL, lashL), 0.0, 1.0);
      col.rgb = mix(col.rgb, lidColL * col.a, covL);
    }
    if (skinMaskR + lashR > 0.005) {
      vec3 lidColR = mix(skinR, creaseInk, creaseR);
      lidColR = mix(lidColR, lashInk, smoothstep(0.18, 0.78, lashR));
      float covR = clamp(max(skinMaskR, lashR), 0.0, 1.0);
      col.rgb = mix(col.rgb, lidColR * col.a, covR);
    }
  }

  // Procedural Anime Multi-Viseme Mouth v2 (Clean Lip Erase + Anime "D"/O Shape + Upper Teeth + Rose Tongue + Crisp Lineart!)
  if (uProcMouthOpen > 0.045 && uMouthBox.z > 0.001 && col.a > 0.45 && bangSafe > 0.05) {
    float fingerSafe = smoothstep(uMouthGuardMinX, uMouthGuardMinX + 0.007, faceUv.x) * bangSafe;
    if (fingerSafe > 0.001) {
      vec2 mDelta = rotateFaceDelta(faceUv - uMouthBox.xy, uMouthTiltRad);
      float openAmt = clamp(uProcMouthOpen, 0.0, 1.0);
      float appear = smoothstep(0.045, 0.16, openAmt);
      float roundness = clamp(uMouthRoundness, 0.0, 1.0);

      // Pass 1: Clean Lip-Erase blends out original closed smile/smirk/open lines seamlessly into local lip-surround skin!
      float eraseRx = uMouthBox.z * max(1.38, uMouthEraseScale);
      float eraseRy = uMouthBox.w * 1.72;
      vec2 eNorm = vec2(mDelta.x / max(eraseRx, 0.001), mDelta.y / max(eraseRy, 0.001));
      float eraseMask = (1.0 - smoothstep(0.68, 1.02, length(eNorm))) * fingerSafe * appear;
      if (eraseMask > 0.005) {
        vec2 aboveLipUv = clamp(uMouthBox.xy + unrotateFaceDelta(vec2(mDelta.x * 0.40, eraseRy * 1.18), uMouthTiltRad), vec2(0.02), vec2(0.98));
        vec2 belowLipUv = clamp(uMouthBox.xy + unrotateFaceDelta(vec2(mDelta.x * 0.30, -eraseRy * 1.22), uMouthTiltRad), vec2(0.02), vec2(0.98));
        vec4 sAbove = texture2D(uTexB, aboveLipUv);
        vec4 sBelow = texture2D(uTexB, belowLipUv);
        vec3 fallbackLipSkin = vec3(0.968, 0.878, 0.842);
        vec3 cAbove = sAbove.a > 0.7 ? (sAbove.rgb / max(sAbove.a, 0.004)) : fallbackLipSkin;
        vec3 cBelow = sBelow.a > 0.7 ? (sBelow.rgb / max(sBelow.a, 0.004)) : fallbackLipSkin;
        float okA = smoothstep(0.72, 0.88, cAbove.r);
        float okB = smoothstep(0.72, 0.88, cBelow.r);
        vec3 cleanA = mix(fallbackLipSkin, cAbove, okA);
        vec3 cleanB = mix(fallbackLipSkin, cBelow, okB);
        float vertMix = clamp(eNorm.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 patchSkin = mix(cleanB, cleanA, vertMix);
        col.rgb = mix(col.rgb, patchSkin * col.a, eraseMask * 0.99);
      }

      // Pass 2: Anime "D" / Crescent / Rounded-"O" Mouth matching Makima's native idle_open_open.webp style
      float mRx = uMouthBox.z * mix(0.62 + 0.38 * openAmt, 0.42 + 0.24 * openAmt, roundness);
      float mRy = uMouthBox.w * mix(0.22 + 0.84 * openAmt, 0.34 + 0.80 * openAmt, roundness);
      float nx = mDelta.x / max(mRx, 0.001);
      float nyShift = mDelta.y + openAmt * mRy * 0.16;

      if (abs(nx) < 1.16) {
        float nx2 = clamp(nx * nx, 0.0, 1.25);
        // Upper lip arch shaped gently by mood smileBias; lower lip curves deeper like authentic anime lineart
        float smileCurve = uMouthSmileBias * 0.26 * (1.0 - roundness * 0.75);
        float topY = mRy * (0.46 + smileCurve * (nx2 - 0.35) - (0.24 + roundness * 0.22) * nx2);
        float botY = -mRy * (0.94 - 0.88 * nx2) * (0.82 + 0.24 * openAmt);
        float aaY = max(0.0009, mRy * 0.14);

        float inTop = smoothstep(topY + aaY, topY - aaY, nyShift);
        float inBot = smoothstep(botY - aaY, botY + aaY, nyShift);
        float inX = 1.0 - smoothstep(0.88, 1.04, abs(nx));
        float cavity = inTop * inBot * inX * fingerSafe * appear;

        // Vertical position inside open mouth (0 = bottom lip, 1 = upper lip)
        float tVert = clamp((nyShift - botY) / max(topY - botY, 0.0006), 0.0, 1.0);
        // Warm anime tongue arch in lower cavity + burgundy-maroon interior + soft creamy-white upper teeth strip
        float tongueMask = smoothstep(0.48 - 0.16 * nx2, 0.18, tVert);
        vec3 deepCavity = vec3(0.39, 0.14, 0.19);
        vec3 roseTongue = vec3(0.84, 0.48, 0.52);
        vec3 mouthFillCol = mix(deepCavity, roseTongue, tongueMask);

        float teethVis = smoothstep(0.73, 0.85, tVert) * (1.0 - roundness * 0.74) * smoothstep(0.18, 0.42, openAmt);
        mouthFillCol = mix(mouthFillCol, vec3(0.99, 0.965, 0.955), teethVis * 0.92);

        // Crisp anime upper lip ink line & thinner softer lower lip contour
        float upperStroke = exp(-pow((nyShift - topY) / max(0.0010, aaY * 0.85), 2.0)) * inX * fingerSafe * appear;
        float lowerStroke = exp(-pow((nyShift - botY) / max(0.0008, aaY * 0.72), 2.0)) * (1.0 - smoothstep(0.76, 1.0, abs(nx))) * fingerSafe * appear * 0.58;
        // Subtle lower-lip chin shadow directly beneath open bottom lip
        float lowerShade = exp(-pow((nyShift - (botY - mRy * 0.24)) / max(0.0012, mRy * 0.22), 2.0)) * (1.0 - smoothstep(0.45, 0.85, abs(nx))) * fingerSafe * appear * 0.14 * openAmt;

        col.rgb = mix(col.rgb, col.rgb * 0.86, lowerShade);
        col.rgb = mix(col.rgb, mouthFillCol * col.a, cavity * 0.95);
        col.rgb = mix(col.rgb, vec3(0.20, 0.10, 0.12) * col.a, upperStroke * 0.88);
        col.rgb = mix(col.rgb, vec3(0.36, 0.17, 0.20) * col.a, lowerStroke * 0.78);
      }
    }
  }

  // Cold Fury / Angry Gaze Sharpening (uAngerLevel 0..1):
  // Lowers inner top eyelid/brow edge ~15-22% slanted toward nose bridge while strictly protecting red bangs!
  if (uAngerLevel > 0.04 && col.a > 0.45) {
    float safeColA = max(col.a, 0.004);
    vec3 straightNow = col.rgb / safeColA;
    // Guard against coral-red bangs so hair strands over forehead stay completely crisp
    float isRedHair = smoothstep(0.36, 0.52, straightNow.r) *
      smoothstep(0.12, 0.22, straightNow.r - straightNow.g) *
      smoothstep(0.10, 0.20, straightNow.r - straightNow.b);
    float hairSafe = 1.0 - isRedHair;

    vec2 eL = rotateFaceDelta(faceUv - uLeftEyeBox.xy, uFaceTiltRad);
    vec2 eR = rotateFaceDelta(faceUv - uRightEyeBox.xy, uFaceTiltRad);
    vec2 bL = eL / max(uLeftEyeBox.zw * vec2(1.12, 1.35), vec2(0.001));
    vec2 bR = eR / max(uRightEyeBox.zw * vec2(1.12, 1.35), vec2(0.001));
    float eyeAreaL = step(0.001, uLeftEyeBox.z) * exp(-dot(bL, bL) * 1.1) * hairSafe;
    float eyeAreaR = step(0.001, uRightEyeBox.z) * exp(-dot(bR, bR) * 1.1) * hairSafe;

    // Slant downward toward inner nose bridge (left eye inner = +eL.x, right eye inner = -eR.x)
    float slantDepth = 0.0052 * clamp(uAngerLevel, 0.0, 1.0);
    float angryEdgeL = 0.0068 - max(0.0, eL.x / max(uLeftEyeBox.z, 0.001)) * slantDepth;
    float angryEdgeR = 0.0068 - max(0.0, -eR.x / max(uRightEyeBox.z, 0.001)) * slantDepth;

    float lidL = smoothstep(angryEdgeL - 0.0018, angryEdgeL + 0.0014, eL.y) * eyeAreaL;
    float lidR = smoothstep(angryEdgeR - 0.0018, angryEdgeR + 0.0014, eR.y) * eyeAreaR;
    float lashAngL = exp(-pow((eL.y - angryEdgeL) / 0.0016, 2.0)) * eyeAreaL;
    float lashAngR = exp(-pow((eR.y - angryEdgeR) / 0.0016, 2.0)) * eyeAreaR;

    float angryCover = clamp((lidL + lidR) * 0.78 + (lashAngL + lashAngR) * 0.85, 0.0, 1.0) * smoothstep(0.08, 0.9, uAngerLevel);
    float angryLash = clamp(lashAngL + lashAngR, 0.0, 1.0);

    vec3 coldSkin = vec3(0.86, 0.76, 0.74);
    vec3 coldLash = vec3(0.14, 0.06, 0.09);
    vec3 sharpLidCol = mix(coldSkin, coldLash, smoothstep(0.18, 0.75, angryLash));
    col.rgb = mix(col.rgb, sharpLidCol * col.a, angryCover);

    // Subtle -6% moody darkening & thin crimson vignette shadow at peak anger
    float dimFactor = 1.0 - 0.06 * clamp(uAngerLevel, 0.0, 1.0);
    col.rgb *= dimFactor;
  }

  // Expressive anime forehead/upper-face moody shadow veil (Cold Fury / Pout)
  if (uMoodShadow > 0.02 && col.a > 0.35) {
    float faceX = 1.0 - smoothstep(0.06, 0.20, abs(faceUv.x - 0.513));
    float browShade = smoothstep(0.765, 0.855, faceUv.y) * (1.0 - smoothstep(0.90, 0.96, faceUv.y)) * faceX;
    vec3 dreadTint = vec3(0.09, 0.05, 0.15);
    col.rgb = mix(col.rgb, dreadTint * col.a, browShade * uMoodShadow * 0.42);
  }

  // Warm Cheek Blush + Touch Micro-Blush Boost directly beneath both eyes
  float totalBlush = clamp(uBlush + uTouchBlush * 0.75, 0.0, 1.0);
  if (totalBlush > 0.01 && col.a > 0.25) {
    vec2 leftCheek = (faceUv - (uLeftEyeBox.xy - vec2(0.003, 0.041))) * vec2(22.0, 34.0);
    vec2 rightCheek = (faceUv - (uRightEyeBox.xy - vec2(-0.003, 0.041))) * vec2(22.0, 34.0);
    float blushMask = exp(-dot(leftCheek, leftCheek)) + exp(-dot(rightCheek, rightCheek));
    blushMask = clamp(blushMask, 0.0, 1.0) * totalBlush * 0.36;
    vec3 blushTint = vec3(1.0, 0.40, 0.54);
    col.rgb = mix(col.rgb, blushTint * col.a, blushMask);
  }

  // Textless thin luminous touch ripple right on the touched silhouette point (~0.18 opacity, 300ms fade)
  if (uTouchRipple > 0.001 && uTouchRipple < 0.995 && col.a > 0.14) {
    vec2 aspectDelta = (vUv - uTouchUV) * vec2(CANVAS_ASPECT, 1.0);
    float d = length(aspectDelta);
    float ringR = 0.012 + uTouchRipple * 0.13;
    float ring = exp(-pow((d - ringR) / 0.020, 2.0));
    float core = exp(-pow(d / (0.038 + uTouchRipple * 0.024), 2.0)) * (1.0 - uTouchRipple);
    float fade = (1.0 - uTouchRipple) * (1.0 - uTouchRipple);
    float glowAmt = (ring * 0.20 + core * 0.14) * fade * smoothstep(0.14, 0.45, col.a);
    col.rgb += uTouchColor * glowAmt * col.a;
  }

  // Soft Bottom Fade when floating mid/upper screen (reduced near bottom edge)
  if (uBottomFade > 0.001) {
    float fadeRange = 0.08 + 0.12 * uBottomFade;
    float fadeCurve = smoothstep(0.0, fadeRange, vUv.y);
    float fadeMul = mix(1.0, fadeCurve, uBottomFade);
    col *= fadeMul;
  }

  gl_FragColor = col;
}
`;

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createGridBuffers(
  gl: WebGLRenderingContext,
  cols: number,
  rows: number
): {
  uvBuffer: WebGLBuffer;
  indexBuffer: WebGLBuffer;
  indexCount: number;
} | null {
  const vertsX = cols + 1;
  const vertsY = rows + 1;
  const uvs = new Float32Array(vertsX * vertsY * 2);
  let ptr = 0;
  for (let r = 0; r < vertsY; r++) {
    const v = r / rows;
    for (let c = 0; c < vertsX; c++) {
      const u = c / cols;
      uvs[ptr++] = u;
      uvs[ptr++] = v;
    }
  }

  const indices = new Uint16Array(cols * rows * 6);
  let idx = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i0 = r * vertsX + c;
      const i1 = i0 + 1;
      const i2 = i0 + vertsX;
      const i3 = i2 + 1;
      indices[idx++] = i0;
      indices[idx++] = i1;
      indices[idx++] = i2;
      indices[idx++] = i1;
      indices[idx++] = i3;
      indices[idx++] = i2;
    }
  }

  const uvBuffer = gl.createBuffer();
  const indexBuffer = gl.createBuffer();
  if (!uvBuffer || !indexBuffer) return null;

  gl.bindBuffer(gl.ARRAY_BUFFER, uvBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, uvs, gl.STATIC_DRAW);

  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

  return { uvBuffer, indexBuffer, indexCount: indices.length };
}

function createSolidTexture(
  gl: WebGLRenderingContext,
  r: number,
  g: number,
  b: number,
  a: number
): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array([r, g, b, a])
  );
  return tex;
}

function uploadImageTexture(
  gl: WebGLRenderingContext,
  img: HTMLImageElement,
  premultiply: boolean
): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply ? 1 : 0);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  return tex;
}

function loadImageElement(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** Synthesizes realistic phoneme-synced 3-band Indonesian speech for `Test Talk` (m/b/p, o/u, a, i/e, commas, ellipses) */
function sampleTestTalkSpectral(tSec: number, out: LiveSpectralSample): void {
  const sample = sampleDeterministicSyllableLipSync({
    spokenText: TEST_TALK_LONG_PHRASE,
    elapsedSec: tSec % 11.5,
    rate: 1.02,
    lastBoundaryCharIndex: -1,
    lastBoundaryAtSec: 0,
  });
  out.rms = sample.rms;
  out.lowBand = sample.lowBand;
  out.midBand = sample.midBand;
  out.highBand = sample.highBand;
  out.progress = sample.progress;
  out.charIndex = sample.charIndex;
}

export function MakimaLiveCanvas(props: MakimaLiveCanvasProps) {
  const {
    manifest,
    width,
    height,
    visualPose,
    renderQuality,
    defringeRimEnabled,
    softBottomFade,
    testBlinkTick,
    testTalkActive,
    startleTick,
  } = props;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const motionWrapperRef = useRef<HTMLDivElement>(null);
  const cssFallbackRef = useRef<HTMLDivElement>(null);
  const cssImgARef = useRef<HTMLImageElement>(null);
  const cssImgBRef = useRef<HTMLImageElement>(null);
  const cssLeftLidRef = useRef<HTMLDivElement>(null);
  const cssRightLidRef = useRef<HTMLDivElement>(null);

  const [webglBroken, setWebglBroken] = useState(false);
  const [webglReady, setWebglReady] = useState(false);
  const [vp9Supported, setVp9Supported] = useState(false);
  const [failedLoopUrl, setFailedLoopUrl] = useState<string | null>(null);
  const [diagState, setDiagState] = useState<{
    frameUrl: string;
    depthActive: boolean;
    motionMaskMode: "idle" | "lip" | "procedural" | "damped";
    swapType: "same-silhouette" | "different-silhouette";
    meshTier: MeshQualityTier;
    activeGesture: KineticGestureId | null;
  }>(() => ({
    frameUrl:
      manifest.idleFrames.idle_open_closed ??
      "/companion/makima/idle_open_closed.webp",
    depthActive: manifest.hasDepth,
    motionMaskMode: manifest.hasMotionMask ? "idle" : "procedural",
    swapType: "same-silhouette",
    meshTier: "40x52",
    activeGesture: null,
  }));

  const useWebgl = renderQuality === "webgl" && !webglBroken;

  const propsRef = useRef(props);
  useEffect(() => {
    propsRef.current = props;
  });

  const physicsRef = useRef(createMotionPhysicsState());
  const cursorRef = useRef({ x: 0, y: 0, lastMovedAt: 0 });
  const testTalkClockRef = useRef(0);
  const prevTestBlinkRef = useRef(testBlinkTick);
  const prevStartleRef = useRef(startleTick);
  const lastTouchSeqRef = useRef(0);
  const lastGestureSeqRef = useRef(0);
  const meshTierRef = useRef<MeshQualityTier>("40x52");
  const lowFpsAccumRef = useRef(0);
  const lastChoreoBeatKeyRef = useRef<string | null>(null);

  const activeLayerRef = useRef<{
    urlA: string;
    urlB: string;
    calA: PoseCalibrationEntry;
    calB: PoseCalibrationEntry;
    depthA: boolean;
    depthB: boolean;
    set1B: boolean;
    motionMaskKey: MotionMaskKey | null;
    hasNativeBlink: boolean;
    hasNativeTalk: boolean;
    gestureGroup: string;
  }>({
    urlA:
      manifest.idleFrames.idle_open_closed ??
      "/companion/makima/idle_open_closed.webp",
    urlB:
      manifest.idleFrames.idle_open_closed ??
      "/companion/makima/idle_open_closed.webp",
    calA: resolvePoseCalibration(manifest, "idle"),
    calB: resolvePoseCalibration(manifest, "idle"),
    depthA: manifest.hasDepth,
    depthB: manifest.hasDepth,
    set1B: true,
    motionMaskKey: "idle",
    hasNativeBlink: true,
    hasNativeTalk: true,
    gestureGroup: "idle",
  });

  const glStateRef = useRef<{
    gl: WebGLRenderingContext;
    program: WebGLProgram;
    aUvLoc: number;
    hdGrid: { uvBuffer: WebGLBuffer; indexBuffer: WebGLBuffer; indexCount: number };
    lowGrid: { uvBuffer: WebGLBuffer; indexBuffer: WebGLBuffer; indexCount: number };
    boundMeshTier: MeshQualityTier;
    textures: Map<string, WebGLTexture>;
    pendingUploads: Set<string>;
    depthTex: WebGLTexture | null;
    motionMaskIdleTex: WebGLTexture | null;
    motionMaskLipTex: WebGLTexture | null;
    supportsVertexTexture: boolean;
    fallbackTransparentTex: WebGLTexture;
    fallbackDepthTex: WebGLTexture;
    fallbackMotionMaskTex: WebGLTexture;
    indexCount: number;
    uniforms: Record<string, WebGLUniformLocation | null>;
    ensureTextureLoaded: (url: string) => void;
    bindMeshTier: (tier: MeshQualityTier) => void;
  } | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) setVp9Supported(supportsVp9AlphaWebm());
    });
    return () => {
      active = false;
    };
  }, []);

  // Trigger manual blink from `Test Blink` button (native + procedural tilted eyelid!)
  useEffect(() => {
    if (testBlinkTick !== prevTestBlinkRef.current) {
      prevTestBlinkRef.current = testBlinkTick;
      triggerManualBlink(physicsRef.current.blink);
      triggerDirectorProceduralBlink(physicsRef.current.director, false);
    }
  }, [testBlinkTick]);

  // Trigger double-tap startle micro-hop
  useEffect(() => {
    if (startleTick !== prevStartleRef.current) {
      prevStartleRef.current = startleTick;
      triggerStartleMicroHop(physicsRef.current);
    }
  }, [startleTick]);

  useEffect(() => {
    if (testTalkActive) {
      testTalkClockRef.current = 0;
      triggerSpeechPreRoll(physicsRef.current, 0.11);
    }
  }, [testTalkActive]);

  // Pre-warm GPU viseme/smile/blink textures whenever active pose changes so speech never drops frames
  useEffect(() => {
    const st = glStateRef.current;
    if (!st) return;
    const urls = getPosePrewarmUrls(manifest, visualPose);
    for (let i = 0; i < urls.length; i++) {
      st.ensureTextureLoaded(urls[i]);
    }
  }, [manifest, visualPose, webglReady]);

  // Global pointer tracking for smooth VTuber gaze & 2.5D depth parallax
  useEffect(() => {
    const onMove = (e: PointerEvent | MouseEvent) => {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      cursorRef.current.x = (e.clientX / w) * 2 - 1;
      cursorRef.current.y = (e.clientY / h) * 2 - 1;
      cursorRef.current.lastMovedAt = performance.now();
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  // Progressive preload for CSS fallback
  useEffect(() => {
    const { eager, lazy } = resolveManifestPreloadUrls(manifest);
    eager.forEach((url) => {
      const img = new Image();
      img.decoding = "async";
      img.src = url;
    });

    if (lazy.length === 0) return;
    let cancelled = false;
    let handle = 0;
    const win = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    const runLazy = () => {
      if (cancelled) return;
      lazy.forEach((url) => {
        const img = new Image();
        img.decoding = "async";
        img.src = url;
      });
    };

    if (typeof win.requestIdleCallback === "function") {
      handle = win.requestIdleCallback(runLazy, { timeout: 1500 });
      return () => {
        cancelled = true;
        win.cancelIdleCallback?.(handle);
      };
    }
    handle = window.setTimeout(runLazy, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [manifest]);

  // Initialize WebGL context, 32x40 soft-mesh grid, shaders, and preload textures onto GPU
  useEffect(() => {
    if (!useWebgl) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let disposed = false;
    const markBroken = () => {
      void Promise.resolve().then(() => {
        if (!disposed) setWebglBroken(true);
      });
    };

    let gl: WebGLRenderingContext | null = null;
    try {
      gl = canvas.getContext("webgl", {
        alpha: true,
        antialias: true,
        premultipliedAlpha: true,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: "high-performance",
      });
    } catch {
      gl = null;
    }

    if (!gl) {
      markBroken();
      return;
    }

    const maxVertexTexUnits =
      (gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) as number) || 0;
    const supportsVertexTexture = maxVertexTexUnits > 0;

    const vs = compileShader(
      gl,
      gl.VERTEX_SHADER,
      buildVertexShaderSource(supportsVertexTexture)
    );
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      markBroken();
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      markBroken();
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      markBroken();
      return;
    }

    const hdGrid = createGridBuffers(gl, HD_GRID_COLS, HD_GRID_ROWS);
    const lowGrid = createGridBuffers(gl, LOW_GRID_COLS, LOW_GRID_ROWS);
    const fallbackTransparentTex = createSolidTexture(gl, 0, 0, 0, 0);
    const fallbackDepthTex = createSolidTexture(gl, 128, 128, 128, 255);
    const fallbackMotionMaskTex = createSolidTexture(gl, 0, 0, 0, 255);
    if (
      !hdGrid ||
      !lowGrid ||
      !fallbackTransparentTex ||
      !fallbackDepthTex ||
      !fallbackMotionMaskTex
    ) {
      gl.deleteProgram(program);
      markBroken();
      return;
    }

    gl.useProgram(program);
    const aUvLoc = gl.getAttribLocation(program, "aUv");
    const bindGrid = (g: { uvBuffer: WebGLBuffer; indexBuffer: WebGLBuffer }) => {
      gl!.bindBuffer(gl!.ARRAY_BUFFER, g.uvBuffer);
      gl!.enableVertexAttribArray(aUvLoc);
      gl!.vertexAttribPointer(aUvLoc, 2, gl!.FLOAT, false, 0, 0);
      gl!.bindBuffer(gl!.ELEMENT_ARRAY_BUFFER, g.indexBuffer);
    };
    meshTierRef.current = "40x52";
    lowFpsAccumRef.current = 0;
    bindGrid(hdGrid);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);

    const uniforms: Record<string, WebGLUniformLocation | null> = {
      uTime: gl.getUniformLocation(program, "uTime"),
      uPivot: gl.getUniformLocation(program, "uPivot"),
      uBreathChest: gl.getUniformLocation(program, "uBreathChest"),
      uBreathShoulder: gl.getUniformLocation(program, "uBreathShoulder"),
      uBreathHair: gl.getUniformLocation(program, "uBreathHair"),
      uLook: gl.getUniformLocation(program, "uLook"),
      uTorsoFollow: gl.getUniformLocation(program, "uTorsoFollow"),
      uEyeLook: gl.getUniformLocation(program, "uEyeLook"),
      uEyeTrackWeight: gl.getUniformLocation(program, "uEyeTrackWeight"),
      uEyeCatchlight: gl.getUniformLocation(program, "uEyeCatchlight"),
      uHeadTilt: gl.getUniformLocation(program, "uHeadTilt"),
      uDragVel: gl.getUniformLocation(program, "uDragVel"),
      uMotionScale: gl.getUniformLocation(program, "uMotionScale"),
      uHairLag: gl.getUniformLocation(program, "uHairLag"),
      uBodySway: gl.getUniformLocation(program, "uBodySway"),
      uShoulderRoll: gl.getUniformLocation(program, "uShoulderRoll"),
      uTieSwing: gl.getUniformLocation(program, "uTieSwing"),
      uMouthOpen: gl.getUniformLocation(program, "uMouthOpen"),
      uJawDrop: gl.getUniformLocation(program, "uJawDrop"),
      uJawDropScale: gl.getUniformLocation(program, "uJawDropScale"),
      uBrowLift: gl.getUniformLocation(program, "uBrowLift"),
      uCheekRaise: gl.getUniformLocation(program, "uCheekRaise"),
      uWeightShift: gl.getUniformLocation(program, "uWeightShift"),
      uMouthBox: gl.getUniformLocation(program, "uMouthBox"),
      uProcMouthOpen: gl.getUniformLocation(program, "uProcMouthOpen"),
      uMouthRoundness: gl.getUniformLocation(program, "uMouthRoundness"),
      uMouthSmileBias: gl.getUniformLocation(program, "uMouthSmileBias"),
      uMouthEraseScale: gl.getUniformLocation(program, "uMouthEraseScale"),
      uMouthGuardMinX: gl.getUniformLocation(program, "uMouthGuardMinX"),
      uIsProfile: gl.getUniformLocation(program, "uIsProfile"),
      uFaceTiltRad: gl.getUniformLocation(program, "uFaceTiltRad"),
      uMouthTiltRad: gl.getUniformLocation(program, "uMouthTiltRad"),
      uProcBlink: gl.getUniformLocation(program, "uProcBlink"),
      uLeftEyeBox: gl.getUniformLocation(program, "uLeftEyeBox"),
      uRightEyeBox: gl.getUniformLocation(program, "uRightEyeBox"),
      uSleepyLid: gl.getUniformLocation(program, "uSleepyLid"),
      uMoodShadow: gl.getUniformLocation(program, "uMoodShadow"),
      uAngerLevel: gl.getUniformLocation(program, "uAngerLevel"),
      uTouchUV: gl.getUniformLocation(program, "uTouchUV"),
      uTouchAmp: gl.getUniformLocation(program, "uTouchAmp"),
      uTouchRadius: gl.getUniformLocation(program, "uTouchRadius"),
      uTouchDir: gl.getUniformLocation(program, "uTouchDir"),
      uTouchStrength: gl.getUniformLocation(program, "uTouchStrength"),
      uAspect: gl.getUniformLocation(program, "uAspect"),
      uTouchKind: gl.getUniformLocation(program, "uTouchKind"),
      uTouchRipple: gl.getUniformLocation(program, "uTouchRipple"),
      uTouchColor: gl.getUniformLocation(program, "uTouchColor"),
      uBlush: gl.getUniformLocation(program, "uBlush"),
      uTouchBlush: gl.getUniformLocation(program, "uTouchBlush"),
      uSpeechGlow: gl.getUniformLocation(program, "uSpeechGlow"),
      uTexA: gl.getUniformLocation(program, "uTexA"),
      uTexB: gl.getUniformLocation(program, "uTexB"),
      uDepthTex: gl.getUniformLocation(program, "uDepthTex"),
      uMotionMask: supportsVertexTexture
        ? gl.getUniformLocation(program, "uMotionMask")
        : null,
      uHasMotionMask: gl.getUniformLocation(program, "uHasMotionMask"),
      uMotionMaskReady: gl.getUniformLocation(program, "uMotionMaskReady"),
      uMotionMaskWeight: gl.getUniformLocation(program, "uMotionMaskWeight"),
      uCalA: gl.getUniformLocation(program, "uCalA"),
      uCalB: gl.getUniformLocation(program, "uCalB"),
      uBlend: gl.getUniformLocation(program, "uBlend"),
      uIsDifferentSilhouette: gl.getUniformLocation(
        program,
        "uIsDifferentSilhouette"
      ),
      uDepthWeight: gl.getUniformLocation(program, "uDepthWeight"),
      uDepthWeightA: gl.getUniformLocation(program, "uDepthWeightA"),
      uDepthWeightB: gl.getUniformLocation(program, "uDepthWeightB"),
      uDepthStrength: gl.getUniformLocation(program, "uDepthStrength"),
      uGlintRimIntensity: gl.getUniformLocation(program, "uGlintRimIntensity"),
      uDefringeRim: gl.getUniformLocation(program, "uDefringeRim"),
      uRimColor: gl.getUniformLocation(program, "uRimColor"),
      uBottomFade: gl.getUniformLocation(program, "uBottomFade"),
      uTexelSize: gl.getUniformLocation(program, "uTexelSize"),
    };

    gl.uniform1i(uniforms.uTexA, 0);
    gl.uniform1i(uniforms.uTexB, 1);
    gl.uniform1i(uniforms.uDepthTex, 2);
    if (uniforms.uMotionMask !== null) {
      gl.uniform1i(uniforms.uMotionMask, 3);
    }
    gl.uniform2f(uniforms.uPivot, CHEST_PIVOT_UV_X, CHEST_PIVOT_UV_Y);
    gl.uniform2f(
      uniforms.uTexelSize,
      1 / Math.max(1, manifest.canvasSize.width),
      1 / Math.max(1, manifest.canvasSize.height)
    );
    gl.uniform1f(
      uniforms.uAspect,
      manifest.canvasSize.width / Math.max(1, manifest.canvasSize.height)
    );

    const textures = new Map<string, WebGLTexture>();
    const pendingUploads = new Set<string>();
    const glCtx = gl;

    const uploadSingleUrl = async (url: string) => {
      if (disposed || textures.has(url) || pendingUploads.has(url)) return;
      pendingUploads.add(url);
      const img = await loadImageElement(url);
      pendingUploads.delete(url);
      if (!disposed && img && glStateRef.current) {
        const tex = uploadImageTexture(glCtx, img, true);
        if (tex) textures.set(url, tex);
      }
    };

    glStateRef.current = {
      gl,
      program,
      aUvLoc,
      hdGrid,
      lowGrid,
      boundMeshTier: "40x52",
      textures,
      pendingUploads,
      depthTex: null,
      motionMaskIdleTex: null,
      motionMaskLipTex: null,
      supportsVertexTexture,
      fallbackTransparentTex,
      fallbackDepthTex,
      fallbackMotionMaskTex,
      indexCount: hdGrid.indexCount,
      uniforms,
      ensureTextureLoaded: (url: string) => {
        void uploadSingleUrl(url);
      },
      bindMeshTier: (tier: MeshQualityTier) => {
        const cur = glStateRef.current;
        if (!cur || cur.boundMeshTier === tier) return;
        const target = tier === "24x32" ? cur.lowGrid : cur.hdGrid;
        cur.gl.bindBuffer(cur.gl.ARRAY_BUFFER, target.uvBuffer);
        cur.gl.enableVertexAttribArray(cur.aUvLoc);
        cur.gl.vertexAttribPointer(cur.aUvLoc, 2, cur.gl.FLOAT, false, 0, 0);
        cur.gl.bindBuffer(cur.gl.ELEMENT_ARRAY_BUFFER, target.indexBuffer);
        cur.indexCount = target.indexCount;
        cur.boundMeshTier = tier;
      },
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglBroken(true);
      setWebglReady(false);
    };
    const onContextRestored = () => {
      setWebglBroken(false);
    };
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);

    let lazyHandle: number | null = null;
    let lazyUsingIdle = false;
    const winIdle = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    const uploadAllTextures = async () => {
      const { eager, lazy } = resolveManifestPreloadUrls(manifest);
      const priorityUrl =
        manifest.idleFrames.idle_open_closed ?? eager[0] ?? null;

      if (priorityUrl) {
        await uploadSingleUrl(priorityUrl);
        if (!disposed) setWebglReady(true);
      }

      const auxTasks: Promise<void>[] = [];
      if (manifest.hasDepth && manifest.depthUrl) {
        auxTasks.push(
          loadImageElement(manifest.depthUrl).then((depthImg) => {
            if (!disposed && depthImg && glStateRef.current) {
              const dTex = uploadImageTexture(glCtx, depthImg, false);
              if (dTex) glStateRef.current.depthTex = dTex;
            }
          })
        );
      }
      if (supportsVertexTexture && manifest.hasMotionMask) {
        const idleMaskUrl = manifest.motionMasks.idle ?? manifest.motionMaskUrl;
        const lipMaskUrl = manifest.motionMasks.lip;
        if (idleMaskUrl) {
          auxTasks.push(
            loadImageElement(idleMaskUrl).then((maskImg) => {
              if (!disposed && maskImg && glStateRef.current) {
                const mTex = uploadImageTexture(glCtx, maskImg, false);
                if (mTex) glStateRef.current.motionMaskIdleTex = mTex;
              }
            })
          );
        }
        if (lipMaskUrl) {
          auxTasks.push(
            loadImageElement(lipMaskUrl).then((maskImg) => {
              if (!disposed && maskImg && glStateRef.current) {
                const mTex = uploadImageTexture(glCtx, maskImg, false);
                if (mTex) glStateRef.current.motionMaskLipTex = mTex;
              }
            })
          );
        }
      }

      const restEager = eager.filter((u) => u !== priorityUrl);
      await Promise.all([
        ...auxTasks,
        ...restEager.map((url) => uploadSingleUrl(url)),
      ]);

      if (disposed || lazy.length === 0) return;
      let cursor = 0;
      const BATCH_SIZE = 5;

      const pumpLazyBatch = () => {
        if (disposed || cursor >= lazy.length) return;
        const slice = lazy.slice(cursor, cursor + BATCH_SIZE);
        cursor += BATCH_SIZE;
        void Promise.all(slice.map((url) => uploadSingleUrl(url))).then(() => {
          if (disposed || cursor >= lazy.length) return;
          scheduleNextLazy();
        });
      };

      const scheduleNextLazy = () => {
        if (typeof winIdle.requestIdleCallback === "function") {
          lazyUsingIdle = true;
          lazyHandle = winIdle.requestIdleCallback(pumpLazyBatch, {
            timeout: 1200,
          });
        } else {
          lazyUsingIdle = false;
          lazyHandle = window.setTimeout(pumpLazyBatch, 140);
        }
      };

      scheduleNextLazy();
    };

    void uploadAllTextures();

    return () => {
      disposed = true;
      if (lazyHandle !== null) {
        if (lazyUsingIdle) winIdle.cancelIdleCallback?.(lazyHandle);
        else window.clearTimeout(lazyHandle);
      }
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      if (glStateRef.current) {
        const st = glStateRef.current;
        st.textures.forEach((t) => st.gl.deleteTexture(t));
        st.textures.clear();
        if (st.depthTex) st.gl.deleteTexture(st.depthTex);
        if (st.motionMaskIdleTex) st.gl.deleteTexture(st.motionMaskIdleTex);
        if (st.motionMaskLipTex) st.gl.deleteTexture(st.motionMaskLipTex);
        st.gl.deleteTexture(st.fallbackTransparentTex);
        st.gl.deleteTexture(st.fallbackDepthTex);
        st.gl.deleteTexture(st.fallbackMotionMaskTex);
        st.gl.deleteBuffer(hdGrid.uvBuffer);
        st.gl.deleteBuffer(hdGrid.indexBuffer);
        st.gl.deleteBuffer(lowGrid.uvBuffer);
        st.gl.deleteBuffer(lowGrid.indexBuffer);
        st.gl.deleteProgram(st.program);
        glStateRef.current = null;
      }
    };
  }, [manifest, useWebgl]);

  // Keep WebGL backing store crisp at min(dpr, 2)
  useEffect(() => {
    if (!useWebgl) return;
    const canvas = canvasRef.current;
    const st = glStateRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(2, Math.round(width * dpr));
    const targetH = Math.max(2, Math.round(height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      if (st) {
        st.gl.viewport(0, 0, targetW, targetH);
      }
    }
  }, [width, height, useWebgl, webglReady]);

  // Single centralized 60/120/144Hz frame-rate independent rAF loop with Smart Pause on document.hidden
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let lastTelemetryEmit = 0;
    let lastDiagUrl = activeLayerRef.current.urlB;
    let lastDiagDepth = activeLayerRef.current.depthB;
    let lastDiagMaskMode: "idle" | "lip" | "procedural" | "damped" =
      propsRef.current.manifest.hasMotionMask ? "idle" : "procedural";
    let lastDiagSwapType: "same-silhouette" | "different-silhouette" =
      "same-silhouette";
    let lastDiagMeshTier: MeshQualityTier = "40x52";
    let lastDiagGesture: KineticGestureId | null = null;
    let wasSpeakingPrev = false;
    let paused = typeof document !== "undefined" && document.hidden;

    // Reusable zero-allocation scratch buffers inside rAF loop (0 GC stutter at 60/120/144Hz)
    const spectralSample: LiveSpectralSample = {
      rms: 0,
      lowBand: 0,
      midBand: 0,
      highBand: 0,
      progress: 0,
      charIndex: -1,
    };
    const telemetryBands = { low: 0, mid: 0, high: 0 };

    const tick = (now: number) => {
      if (paused) return;
      rafId = window.requestAnimationFrame(tick);

      const dt = Math.min(Math.max((now - lastTime) / 1000, 0.001), 0.05);
      lastTime = now;

      const p = propsRef.current;
      const phys = physicsRef.current;

      // Consume queued localized body-zone touch / headpat impulse at 0-frame latency
      if (
        p.touchImpulseRef?.current &&
        p.touchImpulseRef.current.seq !== lastTouchSeqRef.current
      ) {
        lastTouchSeqRef.current = p.touchImpulseRef.current.seq;
        if (p.touchImpulseRef.current.impulse) {
          triggerBodyTouchImpulse(phys, p.touchImpulseRef.current.impulse);
        }
      }

      // Consume queued procedural kinetic gesture at 0-frame latency
      if (
        p.activeKineticGesture &&
        p.activeKineticGesture.seq !== lastGestureSeqRef.current
      ) {
        lastGestureSeqRef.current = p.activeKineticGesture.seq;
        triggerKineticGesture(phys, p.activeKineticGesture.id, {
          force: true,
          directionSign: p.activeKineticGesture.directionSign,
        });
      }

      // Auto-Quality Governor: smoothly downshift 40x52 -> 24x32 if avg FPS < 42 continuously for 2.0s
      if (
        meshTierRef.current === "40x52" &&
        phys.elapsed > 3.0 &&
        glStateRef.current
      ) {
        if (phys.smoothedFps < 42) {
          lowFpsAccumRef.current += dt;
          if (lowFpsAccumRef.current >= 2.0) {
            meshTierRef.current = "24x32";
            glStateRef.current.bindMeshTier("24x32");
          }
        } else {
          lowFpsAccumRef.current = Math.max(0, lowFpsAccumRef.current - dt * 0.5);
        }
      }

      // Audio + spectral formant + Indonesian phoneme timeline source (zero-allocation)
      let speakingNow = false;
      spectralSample.rms = 0;
      spectralSample.lowBand = 0;
      spectralSample.midBand = 0;
      spectralSample.highBand = 0;
      spectralSample.progress = 0;
      spectralSample.charIndex = -1;
      let visemeTimeline: SpeechVisemeTimeline | null = null;

      if (p.testTalkActive) {
        speakingNow = true;
        testTalkClockRef.current += dt;
        sampleTestTalkSpectral(testTalkClockRef.current, spectralSample);
        visemeTimeline = TEST_TALK_LONG_TIMELINE;
      } else if (makimaLipSyncChannel.speaking) {
        speakingNow = true;
        spectralSample.rms = makimaLipSyncChannel.rms;
        spectralSample.lowBand = makimaLipSyncChannel.lowBand;
        spectralSample.midBand = makimaLipSyncChannel.midBand;
        spectralSample.highBand = makimaLipSyncChannel.highBand;
        spectralSample.progress = makimaLipSyncChannel.progress;
        spectralSample.charIndex = makimaLipSyncChannel.charIndex;
        visemeTimeline = makimaLipSyncChannel.timeline;
      }

      // Trigger subtle ~110ms breath pre-roll & pre-warm pose + choreography GPU viseme textures when speech begins
      if (speakingNow && !wasSpeakingPrev) {
        triggerSpeechPreRoll(phys, 0.11);
        if (glStateRef.current) {
          const posesToWarm = new Set<VisualPoseId>([p.visualPose]);
          if (makimaLipSyncChannel.choreography?.beats) {
            for (const b of makimaLipSyncChannel.choreography.beats) {
              posesToWarm.add(b.visualPose);
            }
          }
          for (const poseId of posesToWarm) {
            const preUrls = getPosePrewarmUrls(p.manifest, poseId);
            for (let i = 0; i < preUrls.length; i++) {
              glStateRef.current.ensureTextureLoaded(preUrls[i]);
            }
          }
        }
      }
      wasSpeakingPrev = speakingNow;

      const cursorIdleSec = (now - cursorRef.current.lastMovedAt) / 1000;
      const cursorActive = cursorIdleSec <= 3.5;
      const motionScale = Math.max(0, Math.min(1, p.motionIntensity / 100));
      const naturalnessScale = Math.max(
        0,
        Math.min(1, (p.naturalness ?? 80) / 100)
      );
      const hairSpringScale = Math.max(
        0,
        Math.min(1, (p.hairSpringStrength ?? 75) / 100)
      );

      const layer = activeLayerRef.current;
      const maskEnabled = p.motionMaskEnabled ?? true;
      const targetDepthWeight =
        p.manifest.hasDepth && layer.depthB ? 1.0 : 0.0;
      const targetMotionMaskWeight =
        maskEnabled && layer.motionMaskKey !== null ? 1.0 : 0.0;
      const activeMaskTex =
        layer.motionMaskKey === "lip"
          ? glStateRef.current?.motionMaskLipTex ??
            glStateRef.current?.motionMaskIdleTex ??
            null
          : layer.motionMaskKey === "idle"
          ? glStateRef.current?.motionMaskIdleTex ?? null
          : null;
      const motionMaskLoaded = Boolean(
        glStateRef.current?.supportsVertexTexture && activeMaskTex
      );

      // Resolve clause-synced mid-speech pose & kinetic gesture choreography right on live audio progress
      let effectiveVisualPose: VisualPoseId = p.visualPose;
      if (
        speakingNow &&
        !p.manualPoseLocked &&
        makimaLipSyncChannel.choreography
      ) {
        const beat = sampleChoreographyPose(
          makimaLipSyncChannel.choreography,
          spectralSample.progress
        );
        if (beat) {
          effectiveVisualPose = beat.visualPose;
          const beatKey = `${beat.atProgress.toFixed(2)}:${beat.visualPose}:${beat.kineticGesture ?? ""}`;
          if (beatKey !== lastChoreoBeatKeyRef.current) {
            lastChoreoBeatKeyRef.current = beatKey;
            if (!p.reducedMotion && motionScale > 0.1) {
              if (beat.kineticGesture) {
                triggerKineticGesture(phys, beat.kineticGesture, {
                  force: beat.atProgress === 0,
                  directionSign: phys.lookX >= 0 ? 1 : -1,
                });
              }
              if (beat.nod) {
                phys.nodSpring.velocity += 13 * motionScale;
              }
            }
          }
        }
      } else {
        lastChoreoBeatKeyRef.current = null;
      }

      const stepRes = stepMotionPhysics(phys, {
        dt,
        cursorX: cursorRef.current.x,
        cursorY: cursorRef.current.y,
        cursorActive,
        cursorIdleSec,
        naturalness: naturalnessScale,
        hairSpringStrength: hairSpringScale,
        dragTargetVelX: p.dragVelocityRef.current.x,
        dragTargetVelY: p.dragVelocityRef.current.y,
        floatingEnabled: p.floatingEnabled,
        reducedMotion: p.reducedMotion,
        motionScale,
        spectralSample,
        visemeTimeline,
        isSpeaking: speakingNow,
        autoBlinkLipSync: p.autoBlinkLipSync,
        visualPose: effectiveVisualPose,
        emotion: p.emotion,
        gesture: p.gesture,
        speechTone: p.speechTone,
        gazeHint: p.gazeHint,
        angerStage: p.angerStage ?? 0,
        targetDepthWeight,
        targetMotionMaskWeight,
        motionMaskLoaded,
      });

      // Decay raw drag velocity smoothly toward 0 when not actively moving
      p.dragVelocityRef.current.x *= Math.exp(-12 * dt);
      p.dragVelocityRef.current.y *= Math.exp(-12 * dt);

      // Hold *_smile for 1.2-1.6s after speech ends on positive moods
      const preferSmileRest =
        phys.holdSmilePostSpeech ||
        effectiveVisualPose === "smile" ||
        p.emotion === "happy" ||
        p.emotion === "proud" ||
        p.emotion === "joy" ||
        p.speechTone === "affectionate";

      const resolved = resolveFrameFromManifest({
        manifest: p.manifest,
        visualPose: effectiveVisualPose,
        eyeStage: stepRes.eyeStage,
        viseme: stepRes.viseme,
        isSpeaking: speakingNow,
        preferSmileRest,
      });

      // Trigger Two-Phase Anti-Ghosting Cross-Dissolve whenever frame URL changes
      if (resolved.url !== layer.urlB) {
        const isDifferentSilhouette =
          resolved.isGestureSwitchKey !== layer.gestureGroup;
        layer.urlA = layer.urlB;
        layer.calA = layer.calB;
        layer.depthA = layer.depthB;

        layer.urlB = resolved.url;
        layer.calB = resolved.calibration;
        layer.depthB = resolved.depthCompatible;
        layer.set1B = resolved.isSet1;
        layer.motionMaskKey = resolved.motionMaskKey;
        layer.hasNativeBlink = resolved.hasNativeBlink;
        layer.hasNativeTalk = resolved.hasNativeTalk;
        layer.gestureGroup = resolved.isGestureSwitchKey;

        ensureAlphaMaskLoaded(resolved.url);
        p.onActiveFrameChange?.(resolved.url, resolved.calibration);

        if (
          glStateRef.current &&
          !glStateRef.current.textures.has(resolved.url)
        ) {
          glStateRef.current.ensureTextureLoaded(resolved.url);
        }

        triggerPoseTransitionAnticipation(
          phys,
          isDifferentSilhouette,
          p.autoBlinkLipSync,
          speakingNow && !isDifferentSilhouette,
          p.lipMorphMs ?? 50
        );
      }

      // Sync diagnostic attributes only on change
      const depthNowActive =
        p.manifest.hasDepth && layer.depthB && p.depthStrength > 0;
      const nextMaskTexReady = Boolean(
        glStateRef.current?.supportsVertexTexture &&
          (layer.motionMaskKey === "lip"
            ? glStateRef.current?.motionMaskLipTex ??
              glStateRef.current?.motionMaskIdleTex
            : layer.motionMaskKey === "idle"
            ? glStateRef.current?.motionMaskIdleTex
            : null)
      );
      const maskModeNow: "idle" | "lip" | "procedural" | "damped" =
        !maskEnabled || layer.motionMaskKey === null
          ? "damped"
          : nextMaskTexReady
          ? layer.motionMaskKey
          : "procedural";
      const activeGestureNow = phys.gestureRuntime.activeId;
      if (
        layer.urlB !== lastDiagUrl ||
        depthNowActive !== lastDiagDepth ||
        maskModeNow !== lastDiagMaskMode ||
        phys.swapType !== lastDiagSwapType ||
        meshTierRef.current !== lastDiagMeshTier ||
        activeGestureNow !== lastDiagGesture
      ) {
        lastDiagUrl = layer.urlB;
        lastDiagDepth = depthNowActive;
        lastDiagMaskMode = maskModeNow;
        lastDiagSwapType = phys.swapType;
        lastDiagMeshTier = meshTierRef.current;
        lastDiagGesture = activeGestureNow;
        setDiagState({
          frameUrl: layer.urlB,
          depthActive: depthNowActive,
          motionMaskMode: maskModeNow,
          swapType: phys.swapType,
          meshTier: meshTierRef.current,
          activeGesture: activeGestureNow,
        });
      }

      // Emit lightweight debug telemetry (~8Hz) ONLY when subscriber is attached
      if (p.onTelemetryFrame && now - lastTelemetryEmit >= 125) {
        lastTelemetryEmit = now;
        const blinkStateLabel = layer.hasNativeBlink
          ? `native:${stepRes.eyeStage}`
          : phys.procBlinkLeft > 0.1 || phys.procBlinkRight > 0.1
          ? `proc:${Math.round(Math.max(phys.procBlinkLeft, phys.procBlinkRight) * 100)}%`
          : "proc:open";
        telemetryBands.low = phys.voiceLow;
        telemetryBands.mid = phys.voiceMid;
        telemetryBands.high = phys.voiceHigh;
        p.onTelemetryFrame({
          pose: effectiveVisualPose,
          breathPhase: phys.breathPhase01,
          headSpringX: phys.lookSpringX.value,
          headSpringY: phys.lookSpringY.value,
          hairLagX: phys.hairSpringX.value,
          hairLagY: phys.hairSpringY.value,
          blinkState: blinkStateLabel,
          swapType: phys.swapType,
          fps: Math.round(phys.smoothedFps),
          meshTier: meshTierRef.current,
          activeGesture: phys.gestureRuntime.activeId,
          angerStage: p.angerStage ?? 0,
          annoyance: Math.round(p.annoyance ?? 0),
          viseme: phys.activeViseme,
          voiceBands: telemetryBands,
          lastZone: p.lastTouchedZone ?? "-",
          zoneCount: p.lastZoneCount ?? 0,
        });
      }

      // Apply GPU-composited container transform pivoted at upper chest (51%, 44%)
      if (motionWrapperRef.current) {
        motionWrapperRef.current.style.transform = `translate3d(${stepRes.transformX.toFixed(
          2
        )}px, ${stepRes.transformY.toFixed(2)}px, 0) rotate(${stepRes.transformRotateDeg.toFixed(
          3
        )}deg) scale(${stepRes.transformScale.toFixed(4)})`;
        motionWrapperRef.current.setAttribute(
          "data-touch-amp",
          phys.touchSpring.value.toFixed(3)
        );
        motionWrapperRef.current.setAttribute(
          "data-anger-level",
          phys.angerLevel.toFixed(2)
        );
        motionWrapperRef.current.setAttribute(
          "data-fps",
          String(Math.round(phys.smoothedFps))
        );
      }

      p.onGlowColorFrame?.(rgbToCss(phys.glowRgb, 0.3));
      p.onAudioLevelFrame?.(speakingNow ? phys.mouthOpen : 0);

      const isDifferentSilhouette = phys.swapType === "different-silhouette";
      const easedBlend = isDifferentSilhouette
        ? easeInOutCubic(phys.poseBlend)
        : smoothstep01(phys.poseBlend);

      const faceRig = getPoseFaceRig(effectiveVisualPose);
      if (motionWrapperRef.current) {
        motionWrapperRef.current.setAttribute("data-viseme", phys.activeViseme);
        motionWrapperRef.current.setAttribute(
          "data-jaw-drop-scale",
          String(faceRig.jawDropScale)
        );
        motionWrapperRef.current.setAttribute(
          "data-voice-bands",
          `${phys.voiceLow.toFixed(2)},${phys.voiceMid.toFixed(2)},${phys.voiceHigh.toFixed(2)}`
        );
      }

      // Render branch A: WebGL Soft-Mesh (32x40 grid)
      const st = glStateRef.current;
      if (st && p.renderQuality === "webgl" && !webglBroken) {
        const {
          gl,
          textures,
          uniforms,
          fallbackTransparentTex,
          fallbackDepthTex,
          fallbackMotionMaskTex,
        } = st;
        const texA =
          textures.get(layer.urlA) ??
          textures.get(layer.urlB) ??
          fallbackTransparentTex;
        const texB = textures.get(layer.urlB) ?? texA;
        const depthTex = st.depthTex ?? fallbackDepthTex;
        const boundMaskTex =
          (layer.motionMaskKey === "lip"
            ? st.motionMaskLipTex ?? st.motionMaskIdleTex
            : layer.motionMaskKey === "idle"
            ? st.motionMaskIdleTex
            : null) ?? fallbackMotionMaskTex;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const canvas = canvasRef.current;
        if (canvas) {
          const targetW = Math.max(2, Math.round(p.width * dpr));
          const targetH = Math.max(2, Math.round(p.height * dpr));
          if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
          }
          gl.viewport(0, 0, canvas.width, canvas.height);
        }

        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(st.program);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texA);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, texB);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, depthTex);
        if (st.supportsVertexTexture) {
          gl.activeTexture(gl.TEXTURE3);
          gl.bindTexture(gl.TEXTURE_2D, boundMaskTex);
        }

        gl.uniform1f(uniforms.uTime, phys.elapsed);
        gl.uniform2f(uniforms.uPivot, CHEST_PIVOT_UV_X, CHEST_PIVOT_UV_Y);
        gl.uniform1f(uniforms.uBreathChest, phys.breathChest);
        gl.uniform1f(uniforms.uBreathShoulder, phys.breathShoulder);
        gl.uniform1f(uniforms.uBreathHair, phys.breathHair);
        gl.uniform1f(
          uniforms.uHasMotionMask,
          st.supportsVertexTexture && boundMaskTex !== fallbackMotionMaskTex
            ? 1.0
            : 0.0
        );
        gl.uniform1f(uniforms.uMotionMaskReady, phys.motionMaskReadyBlend);
        gl.uniform1f(uniforms.uMotionMaskWeight, phys.motionMaskWeight);
        gl.uniform2f(uniforms.uLook, phys.lookX, phys.lookY);
        gl.uniform2f(
          uniforms.uTorsoFollow,
          phys.torsoSpringX.value,
          phys.torsoSpringY.value
        );
        gl.uniform2f(uniforms.uEyeLook, phys.eyeLookX, phys.eyeLookY);

        const openEyeFactor = Math.max(
          0,
          1 -
            Math.max(phys.eyeClosed, phys.procBlinkLeft, phys.procBlinkRight) *
              1.4
        );
        const eyeTrackW =
          faceRig.allowIrisTrack && !p.reducedMotion
            ? openEyeFactor * motionScale
            : 0;
        const catchlightW =
          faceRig.allowCatchlight &&
          effectiveVisualPose !== "angry" &&
          effectiveVisualPose !== "annoyed" &&
          p.emotion !== "angry" &&
          p.speechTone !== "stern" &&
          !p.reducedMotion
            ? openEyeFactor *
              (p.emotion === "joy" ||
              effectiveVisualPose === "celebrate" ||
              effectiveVisualPose === "heart_hands" ||
              effectiveVisualPose === "cute_cheek" ||
              effectiveVisualPose === "cute_peace" ||
              effectiveVisualPose === "flustered" ||
              effectiveVisualPose === "shy"
                ? 1.0
                : 0.72)
            : 0;

        const allowProcBlink =
          !layer.hasNativeBlink && p.autoBlinkLipSync && !p.reducedMotion;
        const procBlinkL =
          allowProcBlink && faceRig.leftEye.enabled ? phys.procBlinkLeft : 0;
        const procBlinkR =
          allowProcBlink && faceRig.rightEye.enabled ? phys.procBlinkRight : 0;

        // Procedural talking mouth activates ONLY on poses lacking native talkingPoses
        const procMouthOpen =
          !layer.hasNativeTalk &&
          faceRig.mouth.enabled &&
          p.autoBlinkLipSync &&
          phys.procMouthOpen > 0.02
            ? phys.procMouthOpen
            : 0;

        gl.uniform1f(uniforms.uEyeTrackWeight, eyeTrackW);
        gl.uniform1f(uniforms.uEyeCatchlight, catchlightW);
        gl.uniform1f(uniforms.uHeadTilt, phys.headTilt.value);
        gl.uniform2f(
          uniforms.uDragVel,
          phys.dragVelX.value,
          phys.dragVelY.value
        );
        gl.uniform1f(uniforms.uMotionScale, p.reducedMotion ? 0 : motionScale);
        gl.uniform2f(
          uniforms.uHairLag,
          phys.hairSpringX.value,
          phys.hairSpringY.value
        );
        gl.uniform1f(uniforms.uBodySway, phys.bodySwayX);
        gl.uniform1f(uniforms.uShoulderRoll, phys.shoulderRoll);
        gl.uniform1f(uniforms.uTieSwing, phys.tieSpringX.value);
        gl.uniform1f(uniforms.uMouthOpen, speakingNow ? phys.mouthOpen : 0);
        gl.uniform1f(uniforms.uJawDrop, phys.jawDrop);
        gl.uniform1f(uniforms.uJawDropScale, faceRig.jawDropScale);
        gl.uniform1f(uniforms.uBrowLift, phys.browLift);
        gl.uniform1f(uniforms.uCheekRaise, phys.cheekRaise);
        gl.uniform1f(uniforms.uWeightShift, phys.weightShiftX);
        gl.uniform4f(
          uniforms.uMouthBox,
          faceRig.mouth.cx,
          faceRig.mouth.cy,
          faceRig.mouth.enabled ? faceRig.mouth.rx : 0,
          faceRig.mouth.enabled ? faceRig.mouth.ry : 0
        );
        gl.uniform1f(uniforms.uProcMouthOpen, procMouthOpen);
        gl.uniform1f(uniforms.uMouthRoundness, phys.mouthRoundness);
        gl.uniform1f(uniforms.uMouthSmileBias, faceRig.mouth.smileBias);
        gl.uniform1f(uniforms.uMouthEraseScale, faceRig.mouth.eraseWidthScale);
        gl.uniform1f(uniforms.uMouthGuardMinX, faceRig.mouth.guardMinX);
        gl.uniform1f(uniforms.uIsProfile, faceRig.isProfile ? 1.0 : 0.0);
        gl.uniform1f(
          uniforms.uFaceTiltRad,
          (faceRig.tiltDeg * Math.PI) / 180
        );
        gl.uniform1f(
          uniforms.uMouthTiltRad,
          ((faceRig.mouth.mouthTiltDeg ?? faceRig.tiltDeg) * Math.PI) / 180
        );
        gl.uniform2f(uniforms.uProcBlink, procBlinkL, procBlinkR);
        gl.uniform4f(
          uniforms.uLeftEyeBox,
          faceRig.leftEye.cx,
          faceRig.leftEye.cy,
          faceRig.leftEye.enabled ? faceRig.leftEye.rx : 0,
          faceRig.leftEye.enabled ? faceRig.leftEye.ry : 0
        );
        gl.uniform4f(
          uniforms.uRightEyeBox,
          faceRig.rightEye.cx,
          faceRig.rightEye.cy,
          faceRig.rightEye.enabled ? faceRig.rightEye.rx : 0,
          faceRig.rightEye.enabled ? faceRig.rightEye.ry : 0
        );
        gl.uniform1f(
          uniforms.uSleepyLid,
          !faceRig.isProfile && !p.reducedMotion ? phys.sleepyLid : 0
        );
        gl.uniform1f(uniforms.uMoodShadow, phys.moodShadow);
        gl.uniform1f(uniforms.uAngerLevel, phys.angerLevel);
        gl.uniform2f(uniforms.uTouchUV, phys.touchU, phys.touchV);
        gl.uniform1f(uniforms.uTouchAmp, phys.touchSpring.value);
        gl.uniform1f(uniforms.uTouchRadius, phys.touchRadius);
        gl.uniform2f(uniforms.uTouchDir, phys.touchDirX, phys.touchDirY);
        gl.uniform1f(uniforms.uTouchStrength, phys.touchStrength);
        gl.uniform1f(
          uniforms.uAspect,
          p.manifest.canvasSize.width / Math.max(1, p.manifest.canvasSize.height)
        );
        gl.uniform1f(uniforms.uTouchKind, phys.touchKindCode);
        gl.uniform1f(uniforms.uTouchRipple, phys.touchRippleProgress);
        gl.uniform3f(
          uniforms.uTouchColor,
          phys.touchRgb[0],
          phys.touchRgb[1],
          phys.touchRgb[2]
        );
        gl.uniform1f(uniforms.uBlush, phys.blushIntensity);
        gl.uniform1f(uniforms.uTouchBlush, phys.touchBlush);
        gl.uniform1f(
          uniforms.uSpeechGlow,
          (p.speechAuraEnabled ?? true) && !p.reducedMotion
            ? phys.speechGlow
            : 0
        );

        gl.uniform4f(
          uniforms.uCalA,
          layer.calA.scale,
          layer.calA.offsetX,
          layer.calA.offsetY,
          layer.calA.originY
        );
        gl.uniform4f(
          uniforms.uCalB,
          layer.calB.scale,
          layer.calB.offsetX,
          layer.calB.offsetY,
          layer.calB.originY
        );

        gl.uniform1f(uniforms.uBlend, easedBlend);
        gl.uniform1f(
          uniforms.uIsDifferentSilhouette,
          isDifferentSilhouette ? 1.0 : 0.0
        );
        gl.uniform1f(uniforms.uDepthWeight, phys.depthWeight);
        gl.uniform1f(uniforms.uDepthWeightA, layer.depthA ? 1.0 : 0.0);
        gl.uniform1f(uniforms.uDepthWeightB, layer.depthB ? 1.0 : 0.0);
        const depthNorm = p.reducedMotion
          ? 0
          : (Math.max(0, Math.min(100, p.depthStrength)) / 100) * 0.0085;
        gl.uniform1f(uniforms.uDepthStrength, depthNorm);

        const glintRimNorm = p.reducedMotion
          ? 0.3
          : Math.max(0, Math.min(100, p.eyeRimIntensity ?? 80)) / 100;
        gl.uniform1f(uniforms.uGlintRimIntensity, glintRimNorm);
        gl.uniform1f(uniforms.uDefringeRim, p.defringeRimEnabled ? 1.0 : 0.0);
        gl.uniform3f(
          uniforms.uRimColor,
          phys.glowRgb[0],
          phys.glowRgb[1],
          phys.glowRgb[2]
        );
        gl.uniform1f(
          uniforms.uBottomFade,
          Math.max(0, Math.min(1, p.softBottomFade))
        );

        gl.drawElements(gl.TRIANGLES, st.indexCount, gl.UNSIGNED_SHORT, 0);
      } else {
        // Render branch B: Lightweight CSS Fallback with Asymmetric Breath, Spring Settle & Two-Phase Anti-Ghosting Swap
        const cssRoot = cssFallbackRef.current;
        const imgA = cssImgARef.current;
        const imgB = cssImgBRef.current;
        if (cssRoot) {
          const rimAlpha = phys.angerLevel > 0.5 ? 0.42 : 0.34;
          const dimCss =
            phys.angerLevel > 0.35
              ? ` brightness(${(1 - 0.06 * phys.angerLevel).toFixed(3)})`
              : "";
          cssRoot.style.filter = p.defringeRimEnabled
            ? `drop-shadow(0 8px 18px ${rgbToCss(phys.glowRgb, rimAlpha)})${dimCss}`
            : dimCss.trim() || "none";
        }
        // Volume-preserving asymmetric breathing (+1.6% Y / -0.5% X) + localized CSS touch squash/dip
        const touchSquash = p.reducedMotion
          ? 0
          : Math.max(-0.025, Math.min(0.025, phys.touchSpring.value * 0.015));
        const breathScaleY = p.reducedMotion
          ? 1
          : 1 + phys.breathChest * 0.016 * motionScale - touchSquash;
        const breathScaleX = p.reducedMotion
          ? 1
          : 1 - phys.breathChest * 0.005 * motionScale + touchSquash * 0.65;

        // Two-phase anti-ghosting opacity curves for CSS fallback
        const opA = isDifferentSilhouette
          ? 1 - smoothstep01((easedBlend - 0.24) / 0.3)
          : 1 - easedBlend;
        const opB = isDifferentSilhouette
          ? smoothstep01((easedBlend - 0.38) / 0.32)
          : easedBlend;

        if (imgA) {
          if (imgA.getAttribute("data-src") !== layer.urlA) {
            imgA.setAttribute("data-src", layer.urlA);
            imgA.src = layer.urlA;
          }
          imgA.style.opacity = Math.max(0, Math.min(1, opA)).toFixed(3);
          imgA.style.transform = `translate3d(${(layer.calA.offsetX * 100).toFixed(
            2
          )}%, ${(-layer.calA.offsetY * 100).toFixed(2)}%, 0) scale(${(
            layer.calA.scale * breathScaleX
          ).toFixed(4)}, ${(layer.calA.scale * breathScaleY).toFixed(4)})`;
        }
        if (imgB) {
          if (imgB.getAttribute("data-src") !== layer.urlB) {
            imgB.setAttribute("data-src", layer.urlB);
            imgB.src = layer.urlB;
          }
          imgB.style.opacity = Math.max(0, Math.min(1, opB)).toFixed(3);
          imgB.style.transform = `translate3d(${(layer.calB.offsetX * 100).toFixed(
            2
          )}%, ${(-layer.calB.offsetY * 100).toFixed(2)}%, 0) scale(${(
            layer.calB.scale * breathScaleX
          ).toFixed(4)}, ${(layer.calB.scale * breathScaleY).toFixed(4)})`;
        }

        // Rotated procedural eyelid overlay in CSS fallback for poses without native blink sprite
        const allowCssProcBlink =
          !layer.hasNativeBlink && p.autoBlinkLipSync && !p.reducedMotion;
        const leftLidEl = cssLeftLidRef.current;
        if (leftLidEl) {
          const blinkL =
            allowCssProcBlink && faceRig.leftEye.enabled ? phys.procBlinkLeft : 0;
          if (blinkL > 0.04) {
            leftLidEl.style.opacity = Math.min(0.95, blinkL).toFixed(3);
            leftLidEl.style.left = `${(faceRig.leftEye.cx * 100).toFixed(2)}%`;
            leftLidEl.style.top = `${((1 - faceRig.leftEye.cy) * 100).toFixed(2)}%`;
            leftLidEl.style.width = `${(faceRig.leftEye.rx * 220).toFixed(2)}%`;
            leftLidEl.style.height = `${(faceRig.leftEye.ry * 215 * blinkL).toFixed(2)}%`;
            leftLidEl.style.transform = `translate(-50%, -50%) rotate(${faceRig.tiltDeg.toFixed(1)}deg)`;
          } else {
            leftLidEl.style.opacity = "0";
          }
        }
        const rightLidEl = cssRightLidRef.current;
        if (rightLidEl) {
          const blinkR =
            allowCssProcBlink && faceRig.rightEye.enabled ? phys.procBlinkRight : 0;
          if (blinkR > 0.04) {
            rightLidEl.style.opacity = Math.min(0.95, blinkR).toFixed(3);
            rightLidEl.style.left = `${(faceRig.rightEye.cx * 100).toFixed(2)}%`;
            rightLidEl.style.top = `${((1 - faceRig.rightEye.cy) * 100).toFixed(2)}%`;
            rightLidEl.style.width = `${(faceRig.rightEye.rx * 220).toFixed(2)}%`;
            rightLidEl.style.height = `${(faceRig.rightEye.ry * 215 * blinkR).toFixed(2)}%`;
            rightLidEl.style.transform = `translate(-50%, -50%) rotate(${faceRig.tiltDeg.toFixed(1)}deg)`;
          } else {
            rightLidEl.style.opacity = "0";
          }
        }
      }
    };

    const startLoop = () => {
      if (paused) return;
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(tick);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        paused = true;
        window.cancelAnimationFrame(rafId);
      } else {
        paused = false;
        startLoop();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    startLoop();

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.cancelAnimationFrame(rafId);
    };
  }, [webglBroken]);

  const candidateLoopUrl = manifest.loops[visualPose];
  const activeLoopUrl =
    vp9Supported && candidateLoopUrl && failedLoopUrl !== candidateLoopUrl
      ? candidateLoopUrl
      : undefined;

  const cssMaskStyle =
    softBottomFade > 0.05
      ? {
          WebkitMaskImage: `linear-gradient(to bottom, black ${Math.round(
            92 - softBottomFade * 14
          )}%, transparent 100%)`,
          maskImage: `linear-gradient(to bottom, black ${Math.round(
            92 - softBottomFade * 14
          )}%, transparent 100%)`,
        }
      : undefined;

  return (
    <div
      ref={motionWrapperRef}
      data-testid="makima-live-canvas-root"
      data-renderer={useWebgl ? "webgl" : "css"}
      data-webgl-ready={useWebgl && webglReady ? "true" : "false"}
      data-visual-pose={visualPose}
      data-frame-url={diagState.frameUrl}
      data-depth-active={diagState.depthActive ? "true" : "false"}
      data-motion-mask-mode={diagState.motionMaskMode}
      data-swap-type={diagState.swapType}
      data-mesh-tier={diagState.meshTier}
      data-active-gesture={diagState.activeGesture ?? "none"}
      data-bottom-fade={softBottomFade.toFixed(2)}
      style={{
        width,
        height,
        // Pivoted at upper chest/shoulder (UV 0.51, 0.56 -> CSS 51%, 44%) so drag & gaze tilt feel grounded
        transformOrigin: "51% 44%",
        willChange: "transform",
      }}
      className="pointer-events-none relative select-none"
    >
      {activeLoopUrl ? (
        <video
          src={activeLoopUrl}
          autoPlay
          loop
          muted
          playsInline
          onError={() => setFailedLoopUrl(activeLoopUrl)}
          style={cssMaskStyle}
          className="pointer-events-none h-full w-full object-contain"
        />
      ) : useWebgl ? (
        <>
          <canvas
            ref={canvasRef}
            data-testid="makima-webgl-canvas"
            style={{ width, height, display: "block" }}
            className="pointer-events-none h-full w-full"
          />
          {!webglReady && (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={diagState.frameUrl}
              alt="Makima"
              draggable={false}
              style={cssMaskStyle}
              className="pointer-events-none absolute inset-0 h-full w-full object-contain"
            />
          )}
        </>
      ) : (
        <div
          ref={cssFallbackRef}
          data-testid="makima-css-fallback"
          style={{
            ...cssMaskStyle,
            filter: defringeRimEnabled
              ? "drop-shadow(0 8px 18px rgba(56, 189, 248, 0.24))"
              : undefined,
          }}
          className="pointer-events-none relative h-full w-full"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={cssImgARef}
            src={diagState.frameUrl}
            data-src={diagState.frameUrl}
            alt=""
            aria-hidden="true"
            draggable={false}
            style={{ transformOrigin: "51% 44%", opacity: 0 }}
            className="pointer-events-none absolute inset-0 h-full w-full object-contain"
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={cssImgBRef}
            src={diagState.frameUrl}
            data-src={diagState.frameUrl}
            alt="Makima"
            draggable={false}
            style={{ transformOrigin: "51% 44%", opacity: 1 }}
            className="pointer-events-none absolute inset-0 h-full w-full object-contain"
          />
          <div
            ref={cssLeftLidRef}
            aria-hidden="true"
            style={{
              opacity: 0,
              background:
                "linear-gradient(180deg, #F6DAC8 0%, #ECC3AF 78%, #2E1A1E 100%)",
            }}
            className="pointer-events-none absolute rounded-full"
          />
          <div
            ref={cssRightLidRef}
            aria-hidden="true"
            style={{
              opacity: 0,
              background:
                "linear-gradient(180deg, #F6DAC8 0%, #ECC3AF 78%, #2E1A1E 100%)",
            }}
            className="pointer-events-none absolute rounded-full"
          />
        </div>
      )}
    </div>
  );
}
