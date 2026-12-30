"use client";

import type { VisualPoseId } from "@/lib/companion/manifest";
import type { KineticGestureId } from "@/lib/companion/gestureLibrary";
import type { TouchPatiencePreset } from "@/lib/companion/makimaPersona";
import type {
  BodyZoneHitResult,
  MakimaBodyArea,
  MakimaBodyZone,
  TouchPhysicsKind,
} from "@/lib/companion/bodyZones";

export const MAKIMA_CANVAS_W = 836;
export const MAKIMA_CANVAS_H = 1344;
export const TOUCH_ALPHA_THRESHOLD = 20;
export const TOUCH_DRAG_GUARD_PX = 6;
export const RAPID_SPAM_THRESHOLD_MS = 650;

/** 12 Calibrated Anatomical Touch Zones on Makima v2 836×1344 portrait */
export type TouchZoneId =
  | "head"
  | "forehead"
  | "face"
  | "ear"
  | "neck"
  | "collar_tie"
  | "shoulder"
  | "arm"
  | "hand"
  | "waist"
  | "chest"
  | "hips";

export type TouchReactionMood =
  | "manja"
  | "senang"
  | "risih"
  | "kesal"
  | "marah_yap"
  | "cold"
  | "berdamai";

export interface PixelZoneBox {
  id: TouchZoneId;
  /** Measured canvas pixel coordinates on 836×1344 portrait */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  isHandOverride?: boolean;
}

export interface NormalizedDebugBox {
  id: TouchZoneId;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  isHandOverride: boolean;
}

/**
 * Pose-specific hand & arm overrides evaluated BEFORE BASE_ZONES (`small-first` priority)
 * so clicking Makima's hands resolves accurately as `hand` on every active pose!
 */
export const POSE_HAND_OVERRIDES: Partial<
  Record<VisualPoseId, readonly PixelZoneBox[]>
> = {
  shy: [
    { id: "hand", x1: 318, y1: 540, x2: 530, y2: 730, isHandOverride: true },
  ],
  praise_clap: [
    { id: "hand", x1: 310, y1: 480, x2: 548, y2: 710, isHandOverride: true },
  ],
  celebrate: [
    { id: "hand", x1: 155, y1: 340, x2: 335, y2: 560, isHandOverride: true },
    { id: "hand", x1: 520, y1: 340, x2: 705, y2: 560, isHandOverride: true },
  ],
  encourage: [
    { id: "hand", x1: 118, y1: 375, x2: 300, y2: 595, isHandOverride: true },
  ],
  tease: [
    { id: "hand", x1: 465, y1: 375, x2: 635, y2: 575, isHandOverride: true },
  ],
  idle_lip: [
    { id: "hand", x1: 350, y1: 355, x2: 515, y2: 520, isHandOverride: true },
  ],
  think: [
    { id: "hand", x1: 340, y1: 375, x2: 520, y2: 565, isHandOverride: true },
  ],
  think_alt: [
    { id: "hand", x1: 345, y1: 365, x2: 530, y2: 550, isHandOverride: true },
  ],
  sleepy: [
    { id: "hand", x1: 270, y1: 335, x2: 438, y2: 525, isHandOverride: true },
  ],
  side: [
    { id: "hand", x1: 265, y1: 720, x2: 485, y2: 960, isHandOverride: true },
  ],
  angry: [
    { id: "hand", x1: 160, y1: 450, x2: 395, y2: 685, isHandOverride: true },
  ],
  annoyed: [
    { id: "hand", x1: 585, y1: 410, x2: 765, y2: 675, isHandOverride: true },
  ],
  smug: [
    { id: "hand", x1: 315, y1: 515, x2: 485, y2: 715, isHandOverride: true },
  ],
  heart_hands: [
    { id: "hand", x1: 255, y1: 530, x2: 625, y2: 745, isHandOverride: true },
  ],
  shocked: [
    { id: "hand", x1: 55, y1: 495, x2: 205, y2: 730, isHandOverride: true },
    { id: "hand", x1: 650, y1: 495, x2: 795, y2: 730, isHandOverride: true },
  ],
  cute_peace: [
    { id: "hand", x1: 185, y1: 330, x2: 355, y2: 615, isHandOverride: true },
  ],
  cute_cheek: [
    { id: "hand", x1: 280, y1: 270, x2: 385, y2: 495, isHandOverride: true },
    { id: "hand", x1: 475, y1: 270, x2: 590, y2: 495, isHandOverride: true },
  ],
  flustered: [
    { id: "hand", x1: 465, y1: 365, x2: 595, y2: 575, isHandOverride: true },
    { id: "hand", x1: 455, y1: 650, x2: 645, y2: 815, isHandOverride: true },
  ],
};

/**
 * Base 12 anatomical hit-zones measured on Makima v2 836×1344 canvas, ordered `small-first`
 * (ear -> neck -> collar_tie -> forehead -> face -> head -> hand -> chest -> waist -> shoulder -> arm -> hips).
 */
export const BASE_ZONES: readonly PixelZoneBox[] = [
  // 1. Sensitive ears (left & right)
  { id: "ear", x1: 286, y1: 258, x2: 344, y2: 354 },
  { id: "ear", x1: 512, y1: 258, x2: 572, y2: 354 },
  // 2. Neck (under chin, above collar)
  { id: "neck", x1: 368, y1: 416, x2: 488, y2: 486 },
  // 3. Collar & Black Tie knot
  { id: "collar_tie", x1: 356, y1: 486, x2: 500, y2: 612 },
  // 4. Forehead & Bangs
  { id: "forehead", x1: 332, y1: 162, x2: 526, y2: 266 },
  // 5. Face / Cheeks / Lips
  { id: "face", x1: 338, y1: 266, x2: 520, y2: 416 },
  // 6. Crown / Top of Head (headpat soothing zone)
  { id: "head", x1: 262, y1: 32, x2: 596, y2: 185 },
  // 7. Lower resting hands (Set 1 idle arms at sides)
  { id: "hand", x1: 66, y1: 1120, x2: 196, y2: 1338 },
  { id: "hand", x1: 660, y1: 1120, x2: 790, y2: 1338 },
  // 8. Chest / Mid Torso
  { id: "chest", x1: 282, y1: 598, x2: 576, y2: 838 },
  // 9. Waist
  { id: "waist", x1: 294, y1: 838, x2: 564, y2: 966 },
  // 10. Left & Right Shoulders
  { id: "shoulder", x1: 175, y1: 478, x2: 356, y2: 635 },
  { id: "shoulder", x1: 500, y1: 478, x2: 682, y2: 635 },
  // 11. Left & Right Arms / Sleeves
  { id: "arm", x1: 95, y1: 635, x2: 282, y2: 1120 },
  { id: "arm", x1: 576, y1: 635, x2: 755, y2: 1120 },
  // 12. Hips / Lower Silhouette
  { id: "hips", x1: 205, y1: 966, x2: 650, y2: 1336 },
];

export interface CalibratedTouchHit extends BodyZoneHitResult {
  zoneId: TouchZoneId;
  kineticGesture: KineticGestureId;
  preferredMood: TouchReactionMood;
}

/**
 * Computes Makima's anger stage (0..3) according to the active TouchPatiencePreset:
 * - `relaxed` ("Santai & Susah Marah" — DEFAULT): 0-39 playful | 40-69 flustered tease | 70-94 cute pout | 95-100 cold anger
 * - `normal`: 0-29 | 30-59 | 60-84 | 85-100
 * - `strict` ("Cepat Ngambek"): 0-24 | 25-49 | 50-79 | 80-100
 */
export function computeAngerStageForPatience(
  annoyance: number,
  patience: TouchPatiencePreset = "relaxed"
): 0 | 1 | 2 | 3 {
  if (patience === "strict") {
    if (annoyance >= 80) return 3;
    if (annoyance >= 50) return 2;
    if (annoyance >= 25) return 1;
    return 0;
  }
  if (patience === "normal") {
    if (annoyance >= 85) return 3;
    if (annoyance >= 60) return 2;
    if (annoyance >= 30) return 1;
    return 0;
  }
  // Default: "relaxed" ("Santai & Susah Marah")
  if (annoyance >= 95) return 3;
  if (annoyance >= 70) return 2;
  if (annoyance >= 40) return 1;
  return 0;
}

/**
 * Computes annoyance delta for a touched body zone under the active patience preset.
 * On `relaxed` (default): Makima stays cute, flirty, and playful — chest/hips take ~11+ clicks to reach stage 3!
 */
export function computeTouchAnnoyanceDelta(
  zoneId: TouchZoneId,
  options: {
    isHeadpat?: boolean;
    isRapidSpam?: boolean;
    patience?: TouchPatiencePreset;
  } = {}
): number {
  const patience = options.patience ?? "relaxed";
  const isRapid = Boolean(options.isRapidSpam);

  if (options.isHeadpat) return -10;

  let baseDelta = 0;
  switch (zoneId) {
    case "hand":
      baseDelta = -4;
      break;
    case "face":
    case "collar_tie":
      baseDelta = isRapid ? 2 : -2;
      break;
    case "head":
    case "forehead":
    case "shoulder":
    case "arm":
      baseDelta = isRapid ? 2 : 0;
      break;
    case "ear":
      baseDelta = 3;
      break;
    case "neck":
      baseDelta = 4;
      break;
    case "waist":
      baseDelta = 5;
      break;
    case "chest":
    case "hips":
      baseDelta = 9;
      break;
    default:
      baseDelta = 0;
  }

  // Ultra-rapid spam (<650ms, non-headpat) adds a light +3 bonus only on positive/neutral zones
  const rapidBonus =
    isRapid && zoneId !== "hand" && baseDelta >= 0 ? 3 : 0;

  const total = baseDelta + rapidBonus;
  if (total <= 0) return total;

  const mul =
    patience === "strict" ? 2.1 : patience === "normal" ? 1.45 : 1.0;
  return Math.round(total * mul);
}

function mapZoneIdToProfile(zoneId: TouchZoneId): {
  zone: MakimaBodyZone;
  area: MakimaBodyArea;
  touchKind: TouchPhysicsKind;
  radius: number;
  strength: number;
  annoyanceDelta: number;
  accentHex: string;
  isSensitive: boolean;
  triggerBlink: boolean;
  cozyBlink?: boolean;
  blushBoost: number;
  kineticGesture: KineticGestureId;
  preferredMood: TouchReactionMood;
} {
  switch (zoneId) {
    case "head":
      return {
        zone: "head_top",
        area: "head",
        touchKind: "pat",
        radius: 0.13,
        strength: 0.95,
        annoyanceDelta: 0,
        accentHex: "#FB7185",
        isSensitive: false,
        triggerBlink: true,
        cozyBlink: true,
        blushBoost: 0.35,
        kineticGesture: "headpat_lean",
        preferredMood: "manja",
      };
    case "forehead":
      return {
        zone: "face_eyes",
        area: "face",
        touchKind: "poke",
        radius: 0.1,
        strength: 0.9,
        annoyanceDelta: 0,
        accentHex: "#38BDF8",
        isSensitive: false,
        triggerBlink: true,
        blushBoost: 0.25,
        kineticGesture: "tease_wink_lean",
        preferredMood: "manja",
      };
    case "face":
      return {
        zone: "face_cheek",
        area: "face",
        touchKind: "poke",
        radius: 0.1,
        strength: 0.95,
        annoyanceDelta: -2,
        accentHex: "#FB7185",
        isSensitive: false,
        triggerBlink: true,
        blushBoost: 0.45,
        kineticGesture: "shy_cover_shrink",
        preferredMood: "manja",
      };
    case "ear":
      return {
        zone: "ear_neck",
        area: "face",
        touchKind: "poke",
        radius: 0.1,
        strength: 1.05,
        annoyanceDelta: 3,
        accentHex: "#FB7185",
        isSensitive: true,
        triggerBlink: true,
        blushBoost: 0.42,
        kineticGesture: "tickle_flinch",
        preferredMood: "risih",
      };
    case "neck":
      return {
        zone: "ear_neck",
        area: "face",
        touchKind: "poke",
        radius: 0.1,
        strength: 1.05,
        annoyanceDelta: 4,
        accentHex: "#FB7185",
        isSensitive: true,
        triggerBlink: true,
        blushBoost: 0.45,
        kineticGesture: "tickle_flinch",
        preferredMood: "risih",
      };
    case "collar_tie":
      return {
        zone: "tie_collar",
        area: "torso",
        touchKind: "poke",
        radius: 0.11,
        strength: 0.95,
        annoyanceDelta: -2,
        accentHex: "#FBBF24",
        isSensitive: false,
        triggerBlink: false,
        blushBoost: 0.35,
        kineticGesture: "warm_tilt",
        preferredMood: "manja",
      };
    case "shoulder":
      return {
        zone: "shoulder_arm",
        area: "shoulder",
        touchKind: "poke",
        radius: 0.13,
        strength: 0.92,
        annoyanceDelta: 0,
        accentHex: "#38BDF8",
        isSensitive: false,
        triggerBlink: false,
        blushBoost: 0.2,
        kineticGesture: "greet_wave_bounce",
        preferredMood: "senang",
      };
    case "arm":
      return {
        zone: "shoulder_arm",
        area: "shoulder",
        touchKind: "poke",
        radius: 0.12,
        strength: 0.92,
        annoyanceDelta: 0,
        accentHex: "#38BDF8",
        isSensitive: false,
        triggerBlink: false,
        blushBoost: 0.22,
        kineticGesture: "playful_sway",
        preferredMood: "senang",
      };
    case "hand":
      return {
        zone: "shoulder_arm",
        area: "shoulder",
        touchKind: "poke",
        radius: 0.11,
        strength: 0.9,
        annoyanceDelta: -4,
        accentHex: "#38BDF8",
        isSensitive: false,
        triggerBlink: false,
        blushBoost: 0.3,
        kineticGesture: "happy_hop",
        preferredMood: "senang",
      };
    case "waist":
      return {
        zone: "waist_hand",
        area: "lower",
        touchKind: "recoil",
        radius: 0.13,
        strength: 1.05,
        annoyanceDelta: 5,
        accentHex: "#FB7185",
        isSensitive: true,
        triggerBlink: true,
        blushBoost: 0.45,
        kineticGesture: "tickle_flinch",
        preferredMood: "risih",
      };
    case "chest":
      return {
        zone: "chest",
        area: "torso",
        touchKind: "recoil",
        radius: 0.14,
        strength: 1.15,
        annoyanceDelta: 9,
        accentHex: "#FB7185",
        isSensitive: true,
        triggerBlink: true,
        blushBoost: 0.55,
        kineticGesture: "shy_cover_shrink",
        preferredMood: "risih",
      };
    case "hips":
    default:
      return {
        zone: "waist_hand",
        area: "lower",
        touchKind: "recoil",
        radius: 0.13,
        strength: 1.05,
        annoyanceDelta: 9,
        accentHex: "#FB7185",
        isSensitive: true,
        triggerBlink: true,
        blushBoost: 0.48,
        kineticGesture: "playful_sway",
        preferredMood: "risih",
      };
  }
}

/**
 * Resolves a normalized top-left point `(normX, normYTop)` on Makima's 836×1344 canvas
 * with `POSE_HAND_OVERRIDES` checked before `BASE_ZONES` (`small-first`).
 */
export function resolveCalibratedTouchZone(
  normX: number,
  normYTop: number,
  options?: {
    visualPose?: VisualPoseId;
    isHeadpatRub?: boolean;
    isMobile?: boolean;
    lastZoneId?: string;
    lastTouchAgeMs?: number;
  }
): CalibratedTouchHit {
  const x = Math.max(0.01, Math.min(0.99, normX));
  const y = Math.max(0.01, Math.min(0.99, normYTop));
  const px = x * MAKIMA_CANVAS_W;
  const py = y * MAKIMA_CANVAS_H;
  const pad = options?.isMobile ? 16 : 0;

  let matchedId: TouchZoneId = "hips";

  if (options?.isHeadpatRub) {
    matchedId = "head";
  } else {
    // Keep anatomical boundary zone continuity when Makima raises her hands in shy/flustered/smug reactions
    const preserveBoundaryTarget =
      (options?.lastZoneId === "chest" ||
        options?.lastZoneId === "waist" ||
        options?.lastZoneId === "hips") &&
      (options?.lastTouchAgeMs ?? 9999) < 3500;
    const handBoxes =
      !preserveBoundaryTarget && options?.visualPose
        ? POSE_HAND_OVERRIDES[options.visualPose] ?? []
        : [];
    const ordered = [...handBoxes, ...BASE_ZONES];
    for (const box of ordered) {
      if (
        px >= box.x1 - pad &&
        px <= box.x2 + pad &&
        py >= box.y1 - pad &&
        py <= box.y2 + pad
      ) {
        matchedId = box.id;
        break;
      }
    }
  }

  const profile = mapZoneIdToProfile(matchedId);
  return {
    zoneId: matchedId,
    zone: profile.zone,
    area: profile.area,
    isHeadpat: Boolean(options?.isHeadpatRub || matchedId === "head"),
    touchRadius: profile.radius,
    annoyanceDelta: options?.isHeadpatRub ? -10 : profile.annoyanceDelta,
    accentHex: profile.accentHex,
    touchKind: profile.touchKind,
    isSensitive: profile.isSensitive,
    uvPoint: { u: x, v: 1 - y },
    forceStrength: profile.strength,
    triggerBlink: profile.triggerBlink,
    cozyBlink: profile.cozyBlink,
    blushBoost: profile.blushBoost,
    kineticGesture: profile.kineticGesture,
    preferredMood: profile.preferredMood,
  };
}

/** Returns normalized bounding boxes for optional Wireframe Zona Sentuh (Debug) overlay */
export function getDebugTouchZoneBoxes(
  visualPose?: VisualPoseId
): NormalizedDebugBox[] {
  const handBoxes = visualPose ? POSE_HAND_OVERRIDES[visualPose] ?? [] : [];
  return [...handBoxes, ...BASE_ZONES].map((b) => ({
    id: b.id,
    leftPct: (b.x1 / MAKIMA_CANVAS_W) * 100,
    topPct: (b.y1 / MAKIMA_CANVAS_H) * 100,
    widthPct: ((b.x2 - b.x1) / MAKIMA_CANVAS_W) * 100,
    heightPct: ((b.y2 - b.y1) / MAKIMA_CANVAS_H) * 100,
    isHandOverride: Boolean(b.isHandOverride),
  }));
}
