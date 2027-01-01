"use client";

import type { VisualPoseId } from "@/lib/companion/manifest";

export interface EyeRigBox {
  /** Normalized UV center X (0 = left, 1 = right) on 836x1344 padded v2 portrait */
  cx: number;
  /** Normalized UV center Y (0 = bottom, 1 = top) on 836x1344 padded v2 portrait */
  cy: number;
  /** Half-width radius in UV units (spans full sclera + upper/lower lashes) */
  rx: number;
  /** Half-height radius in UV units (spans full vertical eye opening) */
  ry: number;
  /** Whether procedural eyelid blinking & iris tracking apply to this eye */
  enabled: boolean;
}

export interface MouthRigBox {
  /** Normalized UV center X (0 = left, 1 = right) */
  cx: number;
  /** Normalized UV center Y (0 = bottom, 1 = top) */
  cy: number;
  /** Half-width radius in UV units */
  rx: number;
  /** Half-height radius in UV units */
  ry: number;
  /** Enable WebGL procedural mouth fallback when pose lacks native talkingPoses */
  enabled: boolean;
  /**
   * Minimum safe UV X coordinate where procedural mouth/jaw deformation may draw.
   * Crucial for `sleepy` so her left hand/fingertips near the left cheek/lip remain untouched.
   */
  guardMinX: number;
  /**
   * Multiplier on `rx` for the clean lip-erase pass so wide original smile lines
   * (e.g. `smug`, `heart_hands`, `cute_cheek`) disappear cleanly before drawing the open anime mouth.
   */
  eraseWidthScale: number;
  /**
   * Emotional curvature bias (-1 = stern/frown, 0 = neutral, +1 = warm smile)
   * shaping the procedural upper lip arch when speaking.
   */
  smileBias: number;
  /**
   * Optional independent mouth tilt angle (degrees, + = right corner higher).
   * Needed for 3/4 profile poses like `side` where eye perspective tilts negatively (-6.4°)
   * while the drawn smile tilts gently upward (+6.9°). Falls back to `PoseFaceRig.tiltDeg`.
   */
  mouthTiltDeg?: number;
}

export interface PoseFaceRig {
  leftEye: EyeRigBox;
  rightEye: EyeRigBox;
  mouth: MouthRigBox;
  /** True when manifest provides real native blink texture frames */
  hasNativeBlink: boolean;
  /** True when manifest provides native multi-viseme talking frames */
  hasNativeTalk: boolean;
  /** True for 3/4 profile poses (`side`) */
  isProfile: boolean;
  /** Base artwork head roll angle (degrees, + = right eye higher than left eye) for eyelid/mouth alignment */
  tiltDeg: number;
  /** Subtle asymmetric eyelid close lag between left & right eye (10..24 ms) */
  asymmetryMs: number;
  /** Whether subtle iris tracking is safe on this pose */
  allowIrisTrack: boolean;
  /** Whether specular eye catchlight is safe on this pose */
  allowCatchlight: boolean;
  /**
   * Multiplier (0..1) for dynamic jaw/chin micro-drop while speaking.
   * Strictly 0 on poses where hands/fingers touch chin or lip (`idle_lip`, `think`, `think_alt`, `sleepy`, `side`, `cute_cheek`, `flustered`)
   * so fingers NEVER stretch!
   */
  jawDropScale: number;
}

// Pixel-calibrated Set 1 level-head geometry (`idle`, `smile`, `smug`, `angry`, `annoyed`, `heart_hands`, `cute_cheek`, `cute_peace`)
// Measured directly on 836x1344: L_iris=(371.3, 282.1 -> u=0.4441, v=0.7901), R_iris=(485.6, 279.0 -> u=0.5809, v=0.7924)
const LEVEL_LEFT_EYE: EyeRigBox = {
  cx: 0.444,
  cy: 0.7902,
  rx: 0.036,
  ry: 0.0145,
  enabled: true,
};

const LEVEL_RIGHT_EYE: EyeRigBox = {
  cx: 0.581,
  cy: 0.7924,
  rx: 0.036,
  ry: 0.0145,
  enabled: true,
};

const LEVEL_MOUTH_NATIVE: MouthRigBox = {
  cx: 0.515,
  cy: 0.7265,
  rx: 0.023,
  ry: 0.0105,
  enabled: false,
  guardMinX: 0.0,
  eraseWidthScale: 1.4,
  smileBias: 0.25,
};

// Pixel-calibrated Set 2 tilted-head geometry (`idle_lip`, `tease`, `shy`, `pout`, `encourage`, `praise_clap`, `celebrate`)
// Measured directly on 836x1344: L_iris=(382.6, 291.0 -> u=0.4577, v=0.7835), R_iris=(496.6, 270.0 -> u=0.5940, v=0.7991), tilt=+10.4 deg
const TILTED_LEFT_EYE: EyeRigBox = {
  cx: 0.4577,
  cy: 0.7836,
  rx: 0.037,
  ry: 0.0152,
  enabled: true,
};

const TILTED_RIGHT_EYE: EyeRigBox = {
  cx: 0.594,
  cy: 0.7991,
  rx: 0.037,
  ry: 0.0152,
  enabled: true,
};

const TILTED_MOUTH_NATIVE: MouthRigBox = {
  cx: 0.541,
  cy: 0.7268,
  rx: 0.022,
  ry: 0.0105,
  enabled: false,
  guardMinX: 0.0,
  eraseWidthScale: 1.42,
  smileBias: 0.25,
};

const DISABLED_LEVEL_LEFT_EYE: EyeRigBox = {
  ...LEVEL_LEFT_EYE,
  enabled: false,
};

const DISABLED_TILTED_LEFT_EYE: EyeRigBox = {
  ...TILTED_LEFT_EYE,
  enabled: false,
};

/**
 * Per-pose pixel-calibrated face, eyelid, and mouth rig table for Makima VTuber v2 (836x1344).
 * - Set 1 (`idle`, `smile`), Set 2 (`idle_lip`), and `celebrate` use real native blink frames.
 * - `tease` & `cute_peace` are winking: `leftEye.enabled` is strictly FALSE so procedural eyelids never smudge the wink!
 * - `sleepy` uses tilted procedural eyelids + procedural talking mouth with `guardMinX: 438/836` protecting her left fingers.
 * - `side` uses exact measured 3/4 profile eyes & mouth with negative head roll (`tiltDeg: -6.4`).
 */
export const FACE_RIG_CONFIG: Record<VisualPoseId, PoseFaceRig> = {
  idle: {
    leftEye: LEVEL_LEFT_EYE,
    rightEye: LEVEL_RIGHT_EYE,
    mouth: LEVEL_MOUTH_NATIVE,
    hasNativeBlink: true,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 1.4,
    asymmetryMs: 14,
    allowIrisTrack: true,
    allowCatchlight: true,
    jawDropScale: 1.0,
  },
  smile: {
    leftEye: LEVEL_LEFT_EYE,
    rightEye: LEVEL_RIGHT_EYE,
    mouth: { ...LEVEL_MOUTH_NATIVE, smileBias: 0.65 },
    hasNativeBlink: true,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 1.4,
    asymmetryMs: 14,
    allowIrisTrack: true,
    allowCatchlight: true,
    jawDropScale: 1.0,
  },
  idle_lip: {
    leftEye: TILTED_LEFT_EYE,
    rightEye: TILTED_RIGHT_EYE,
    mouth: TILTED_MOUTH_NATIVE,
    hasNativeBlink: true,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 10.4,
    asymmetryMs: 16,
    allowIrisTrack: true,
    allowCatchlight: true,
    jawDropScale: 0.0,
  },
  think: {
    // Sideways thoughtful glance on Set 1 base: L=(363.4, 279.6), R=(479.2, 279.7)
    leftEye: { cx: 0.436, cy: 0.7918, rx: 0.036, ry: 0.0148, enabled: true },
    rightEye: { cx: 0.576, cy: 0.792, rx: 0.036, ry: 0.0148, enabled: true },
    mouth: LEVEL_MOUTH_NATIVE,
    hasNativeBlink: false,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 0.5,
    asymmetryMs: 18,
    allowIrisTrack: true,
    allowCatchlight: true,
    jawDropScale: 0.0,
  },
  think_alt: {
    // Sideways thoughtful glance on Set 2 tilted base: L=(371.9, 291.7), R=(487.6, 271.7)
    leftEye: { cx: 0.448, cy: 0.7832, rx: 0.036, ry: 0.015, enabled: true },
    rightEye: { cx: 0.586, cy: 0.7978, rx: 0.036, ry: 0.015, enabled: true },
    mouth: TILTED_MOUTH_NATIVE,
    hasNativeBlink: false,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 10.2,
    asymmetryMs: 18,
    allowIrisTrack: true,
    allowCatchlight: true,
    jawDropScale: 0.0,
  },
  tease: {
    // Winking pose: L_eye MUST remain disabled so wink never gets corrupted!
    leftEye: DISABLED_TILTED_LEFT_EYE,
    rightEye: { ...TILTED_RIGHT_EYE, enabled: true },
    mouth: { ...TILTED_MOUTH_NATIVE, smileBias: 0.65 },
    hasNativeBlink: false,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 10.4,
    asymmetryMs: 16,
    allowIrisTrack: false,
    allowCatchlight: false,
    jawDropScale: 1.0,
  },
  shy: {
    leftEye: TILTED_LEFT_EYE,
    rightEye: TILTED_RIGHT_EYE,
    mouth: { ...TILTED_MOUTH_NATIVE, smileBias: 0.35 },
    hasNativeBlink: false,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 10.4,
    asymmetryMs: 20,
    allowIrisTrack: true,
    allowCatchlight: true,
    jawDropScale: 1.0,
  },
  pout: {
    leftEye: TILTED_LEFT_EYE,
    rightEye: TILTED_RIGHT_EYE,
    mouth: { ...TILTED_MOUTH_NATIVE, smileBias: -0.45 },
    hasNativeBlink: false,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 10.4,
    asymmetryMs: 14,
    allowIrisTrack: true,
    allowCatchlight: true,
    jawDropScale: 1.0,
  },
  encourage: {
    leftEye: TILTED_LEFT_EYE,
    rightEye: TILTED_RIGHT_EYE,
    mouth: { ...TILTED_MOUTH_NATIVE, smileBias: 0.55 },
    hasNativeBlink: false,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 10.4,
    asymmetryMs: 16,
    allowIrisTrack: true,
    allowCatchlight: true,
    jawDropScale: 1.0,
  },
  praise_clap: {
    leftEye: TILTED_LEFT_EYE,
    rightEye: TILTED_RIGHT_EYE,
    mouth: { ...TILTED_MOUTH_NATIVE, smileBias: 0.65 },
    hasNativeBlink: false,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 10.4,
    asymmetryMs: 15,
    allowIrisTrack: true,
    allowCatchlight: true,
    jawDropScale: 1.0,
  },
  side: {
    // Pixel-calibrated 3/4 left-facing profile on 836x1344:
    // L_eye=(330.1, 239.9), R_eye=(395.5, 247.2), drawn smile line x=343..385 y=339..345 -> center=(364, 342)
    leftEye: {
      cx: 0.3949,
      cy: 0.8215,
      rx: 0.029,
      ry: 0.0155,
      enabled: true,
    },
    rightEye: {
      cx: 0.4731,
      cy: 0.8161,
      rx: 0.032,
      ry: 0.015,
      enabled: true,
    },
    mouth: {
      cx: 0.4354,
      cy: 0.7455,
      rx: 0.0225,
      ry: 0.0112,
      enabled: true,
      guardMinX: 0.382,
      eraseWidthScale: 1.78,
      smileBias: 0.28,
      mouthTiltDeg: 6.9,
    },
    hasNativeBlink: false,
    hasNativeTalk: false,
    isProfile: true,
    tiltDeg: -6.4,
    asymmetryMs: 16,
    allowIrisTrack: false,
    allowCatchlight: false,
    jawDropScale: 0.0,
  },
  sleepy: {
    // Pixel-calibrated sleepy Set 2 eyes: L=(383.1, 293.1), R=(496.6, 272.4), mouth=(451.4, 375.1)
    leftEye: {
      cx: 0.4583,
      cy: 0.7819,
      rx: 0.036,
      ry: 0.0138,
      enabled: true,
    },
    rightEye: {
      cx: 0.594,
      cy: 0.7973,
      rx: 0.036,
      ry: 0.0138,
      enabled: true,
    },
    mouth: {
      cx: 0.5399,
      cy: 0.7209,
      rx: 0.0205,
      ry: 0.0108,
      enabled: true,
      // Strict guard protecting her left fingers touching near cheek/lip (438 / 836 = 0.5239)
      guardMinX: 438 / 836,
      eraseWidthScale: 1.48,
      smileBias: -0.1,
    },
    hasNativeBlink: false,
    hasNativeTalk: false,
    isProfile: false,
    tiltDeg: 10.4,
    asymmetryMs: 22,
    allowIrisTrack: false,
    allowCatchlight: false,
    jawDropScale: 0.0,
  },
  celebrate: {
    leftEye: TILTED_LEFT_EYE,
    rightEye: TILTED_RIGHT_EYE,
    mouth: { ...TILTED_MOUTH_NATIVE, smileBias: 0.75 },
    hasNativeBlink: true,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 10.4,
    asymmetryMs: 16,
    allowIrisTrack: true,
    allowCatchlight: true,
    jawDropScale: 1.0,
  },
  startle: {
    leftEye: { ...LEVEL_LEFT_EYE, cy: 0.7933, ry: 0.0172 },
    rightEye: { ...LEVEL_RIGHT_EYE, cy: 0.7956, ry: 0.0172 },
    mouth: {
      ...LEVEL_MOUTH_NATIVE,
      cx: 0.515,
      cy: 0.7206,
    },
    hasNativeBlink: true,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 1.4,
    asymmetryMs: 12,
    allowIrisTrack: true,
    allowCatchlight: true,
    jawDropScale: 0.85,
  },
  cute_peace: {
    // Left eye winking on Set 1 base; right eye & mouth use crisp native sprites!
    leftEye: DISABLED_LEVEL_LEFT_EYE,
    rightEye: LEVEL_RIGHT_EYE,
    mouth: {
      ...LEVEL_MOUTH_NATIVE,
      cx: 0.5181,
      cy: 0.7284,
      smileBias: 0.65,
    },
    hasNativeBlink: true,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 1.4,
    asymmetryMs: 15,
    allowIrisTrack: false,
    allowCatchlight: true,
    jawDropScale: 1.0,
  },
  cute_cheek: {
    leftEye: LEVEL_LEFT_EYE,
    rightEye: LEVEL_RIGHT_EYE,
    mouth: {
      ...LEVEL_MOUTH_NATIVE,
      cx: 0.5163,
      cy: 0.728,
      guardMinX: 0.452,
      smileBias: 0.65,
    },
    hasNativeBlink: true,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 1.4,
    asymmetryMs: 16,
    allowIrisTrack: true,
    allowCatchlight: true,
    jawDropScale: 0.0,
  },
  heart_hands: {
    leftEye: LEVEL_LEFT_EYE,
    rightEye: LEVEL_RIGHT_EYE,
    mouth: {
      ...LEVEL_MOUTH_NATIVE,
      cx: 0.516,
      cy: 0.728,
      smileBias: 0.65,
    },
    hasNativeBlink: true,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 1.4,
    asymmetryMs: 16,
    allowIrisTrack: true,
    allowCatchlight: true,
    jawDropScale: 1.0,
  },
  flustered: {
    // Native talking + blink sprites on Set 1 base; hand near cheek -> keep jawDropScale = 0
    leftEye: { cx: 0.4335, cy: 0.7893, rx: 0.036, ry: 0.0155, enabled: true },
    rightEye: { cx: 0.5735, cy: 0.7905, rx: 0.036, ry: 0.0155, enabled: true },
    mouth: {
      ...LEVEL_MOUTH_NATIVE,
      cx: 0.5161,
      cy: 0.7215,
      smileBias: -0.15,
    },
    hasNativeBlink: true,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 1.0,
    asymmetryMs: 18,
    allowIrisTrack: true,
    allowCatchlight: true,
    jawDropScale: 0.0,
  },
  shocked: {
    // Native talking + blink sprites on Set 1 base
    leftEye: { cx: 0.4448, cy: 0.7933, rx: 0.037, ry: 0.0175, enabled: true },
    rightEye: { cx: 0.5807, cy: 0.7956, rx: 0.037, ry: 0.0175, enabled: true },
    mouth: {
      ...LEVEL_MOUTH_NATIVE,
      cx: 0.515,
      cy: 0.7206,
      smileBias: -0.1,
    },
    hasNativeBlink: true,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 1.4,
    asymmetryMs: 12,
    allowIrisTrack: true,
    allowCatchlight: true,
    jawDropScale: 0.85,
  },
  smug: {
    // Native talking (mid/open/o) + blink (half/closed) sprites: 0% smirk corner artifacts!
    leftEye: LEVEL_LEFT_EYE,
    rightEye: LEVEL_RIGHT_EYE,
    mouth: {
      ...LEVEL_MOUTH_NATIVE,
      cx: 0.5204,
      cy: 0.7286,
      smileBias: 0.55,
    },
    hasNativeBlink: true,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 1.4,
    asymmetryMs: 15,
    allowIrisTrack: true,
    allowCatchlight: true,
    jawDropScale: 1.0,
  },
  annoyed: {
    leftEye: LEVEL_LEFT_EYE,
    rightEye: LEVEL_RIGHT_EYE,
    mouth: {
      ...LEVEL_MOUTH_NATIVE,
      cx: 0.5153,
      cy: 0.7264,
      smileBias: -0.45,
    },
    hasNativeBlink: true,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 1.4,
    asymmetryMs: 14,
    allowIrisTrack: true,
    allowCatchlight: false,
    jawDropScale: 1.0,
  },
  angry: {
    leftEye: LEVEL_LEFT_EYE,
    rightEye: LEVEL_RIGHT_EYE,
    mouth: {
      ...LEVEL_MOUTH_NATIVE,
      cx: 0.5152,
      cy: 0.7275,
      smileBias: -0.6,
    },
    hasNativeBlink: true,
    hasNativeTalk: true,
    isProfile: false,
    tiltDeg: 1.4,
    asymmetryMs: 12,
    allowIrisTrack: true,
    allowCatchlight: false,
    jawDropScale: 1.0,
  },
};

export function getPoseFaceRig(pose: VisualPoseId): PoseFaceRig {
  return FACE_RIG_CONFIG[pose] ?? FACE_RIG_CONFIG.idle;
}
