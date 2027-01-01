"use client";

export type KineticGestureId =
  // Ramah & Hangat (4)
  | "greet_wave_bounce"
  | "headpat_lean"
  | "warm_tilt"
  | "happy_hop"
  // Bermain & Manja (4)
  | "shy_cover_shrink"
  | "tickle_flinch"
  | "tease_wink_lean"
  | "playful_sway"
  // Mengajar & Fokus (5)
  | "lecture_lean_in"
  | "soft_nod"
  | "curious_double_tilt"
  | "glance_away_return"
  | "clap_pulse"
  // Kaget, Kesal & Marah (5)
  | "startle_recoil"
  | "pout_shake"
  | "exasperated_sigh"
  | "cold_glare_lock"
  | "turn_away_dismiss"
  // Ambient malam (bonus)
  | "sleepy_drift";

export type GestureCategory =
  | "warm"
  | "playful"
  | "lecture"
  | "anger"
  | "ambient";

export type GestureParticleBurst =
  | "sparkle"
  | "hearts"
  | "steam"
  | "anger_vein"
  | "exclaim"
  | "zzz";

export interface KineticGestureDef {
  id: KineticGestureId;
  label: string;
  category: GestureCategory;
  /** Priority: anger/boss_win (4) > quiz/lecture (3) > touch (2) > idle (1) */
  priority: 1 | 2 | 3 | 4;
  durationMs: number;
  /** Keyframe scale profile: anticipate (t≈0.15) -> peak (t≈0.45) -> settle (1.0) */
  scaleCurve: {
    anticipate: number;
    peak: number;
    settle: number;
  };
  offsetX: number; // px
  offsetY: number; // px
  bodyTiltDeg: number;
  headTiltDeg: number;
  shoulderShrug: number; // -1..1
  breathBoost: number; // 0..0.6
  gazeTarget?: { x: number; y: number };
  hairImpulseX: number;
  hairImpulseY: number;
  blushBoost: number; // 0..1
  rimColorOverride?: [number, number, number];
  angerOverlay?: number; // 0..1
  oscillations?: number; // >1 for shake / double-tilt / sway
  particleBurst?: GestureParticleBurst;
}

export const KINETIC_GESTURES: Record<KineticGestureId, KineticGestureDef> = {
  // --- RAMAH & HANGAT ---
  greet_wave_bounce: {
    id: "greet_wave_bounce",
    label: "Sapa Ceria",
    category: "warm",
    priority: 2,
    durationMs: 1120,
    scaleCurve: { anticipate: 0.994, peak: 1.014, settle: 1.0 },
    offsetX: 1.8,
    offsetY: -3.2,
    bodyTiltDeg: 1.0,
    headTiltDeg: 1.6,
    shoulderShrug: 0.22,
    breathBoost: 0.16,
    gazeTarget: { x: 0, y: -0.04 },
    hairImpulseX: 1.2,
    hairImpulseY: 1.5,
    blushBoost: 0.2,
    rimColorOverride: [56 / 255, 189 / 255, 248 / 255],
    particleBurst: "sparkle",
  },
  headpat_lean: {
    id: "headpat_lean",
    label: "Elus Manja",
    category: "warm",
    priority: 2,
    durationMs: 1360,
    scaleCurve: { anticipate: 0.995, peak: 0.99, settle: 1.0 },
    offsetX: 1.4,
    offsetY: 2.4,
    bodyTiltDeg: 0.9,
    headTiltDeg: 2.1,
    shoulderShrug: -0.1,
    breathBoost: 0.16,
    gazeTarget: { x: 0.05, y: 0.12 },
    hairImpulseX: 0.9,
    hairImpulseY: 1.7,
    blushBoost: 0.65,
    rimColorOverride: [251 / 255, 113 / 255, 133 / 255],
    particleBurst: "hearts",
  },
  warm_tilt: {
    id: "warm_tilt",
    label: "Miring Hangat",
    category: "warm",
    priority: 2,
    durationMs: 1240,
    scaleCurve: { anticipate: 0.997, peak: 1.008, settle: 1.0 },
    offsetX: 1.4,
    offsetY: -1.1,
    bodyTiltDeg: 1.1,
    headTiltDeg: 1.8,
    shoulderShrug: 0.09,
    breathBoost: 0.12,
    gazeTarget: { x: 0.06, y: 0.02 },
    hairImpulseX: 1.0,
    hairImpulseY: 0.6,
    blushBoost: 0.34,
    rimColorOverride: [251 / 255, 113 / 255, 133 / 255],
    particleBurst: "hearts",
  },
  happy_hop: {
    id: "happy_hop",
    label: "Lompat Senang",
    category: "warm",
    priority: 3,
    durationMs: 1080,
    scaleCurve: { anticipate: 0.988, peak: 1.02, settle: 1.0 },
    offsetX: 0,
    offsetY: -4.4,
    bodyTiltDeg: 0.65,
    headTiltDeg: -1.0,
    shoulderShrug: 0.28,
    breathBoost: 0.22,
    gazeTarget: { x: 0, y: -0.07 },
    hairImpulseX: 0.9,
    hairImpulseY: 2.1,
    blushBoost: 0.32,
    rimColorOverride: [251 / 255, 191 / 255, 36 / 255],
    particleBurst: "sparkle",
  },

  // --- BERMAIN & MANJA ---
  shy_cover_shrink: {
    id: "shy_cover_shrink",
    label: "Malu Ciut",
    category: "playful",
    priority: 2,
    durationMs: 1300,
    scaleCurve: { anticipate: 0.995, peak: 0.984, settle: 1.0 },
    offsetX: -1.8,
    offsetY: 1.9,
    bodyTiltDeg: -1.2,
    headTiltDeg: -1.8,
    shoulderShrug: 0.26,
    breathBoost: 0.18,
    gazeTarget: { x: -0.18, y: 0.16 },
    hairImpulseX: -1.4,
    hairImpulseY: 1.1,
    blushBoost: 0.78,
    rimColorOverride: [251 / 255, 113 / 255, 133 / 255],
    particleBurst: "hearts",
  },
  tickle_flinch: {
    id: "tickle_flinch",
    label: "Geli Kaget",
    category: "playful",
    priority: 2,
    durationMs: 980,
    scaleCurve: { anticipate: 0.99, peak: 0.992, settle: 1.0 },
    offsetX: 2.8,
    offsetY: -2.0,
    bodyTiltDeg: 1.4,
    headTiltDeg: 1.9,
    shoulderShrug: 0.36,
    breathBoost: 0.26,
    gazeTarget: { x: 0.14, y: -0.04 },
    hairImpulseX: 2.1,
    hairImpulseY: 1.4,
    blushBoost: 0.72,
    oscillations: 2,
    rimColorOverride: [251 / 255, 113 / 255, 133 / 255],
    particleBurst: "exclaim",
  },
  tease_wink_lean: {
    id: "tease_wink_lean",
    label: "Goda Condong",
    category: "playful",
    priority: 3,
    durationMs: 1320,
    scaleCurve: { anticipate: 0.996, peak: 1.016, settle: 1.0 },
    offsetX: 1.6,
    offsetY: -1.9,
    bodyTiltDeg: 1.15,
    headTiltDeg: 1.75,
    shoulderShrug: 0.12,
    breathBoost: 0.14,
    gazeTarget: { x: 0.06, y: -0.03 },
    hairImpulseX: 1.4,
    hairImpulseY: 0.8,
    blushBoost: 0.28,
    rimColorOverride: [251 / 255, 113 / 255, 133 / 255],
    particleBurst: "sparkle",
  },
  playful_sway: {
    id: "playful_sway",
    label: "Goyang Santai",
    category: "playful",
    priority: 1,
    durationMs: 1620,
    scaleCurve: { anticipate: 0.998, peak: 1.006, settle: 1.0 },
    offsetX: 2.6,
    offsetY: -0.9,
    bodyTiltDeg: 1.25,
    headTiltDeg: 1.55,
    shoulderShrug: 0.1,
    breathBoost: 0.1,
    hairImpulseX: 1.6,
    hairImpulseY: 0.8,
    blushBoost: 0.18,
    oscillations: 2,
    particleBurst: "sparkle",
  },

  // --- MENGAJAR & FOKUS ---
  lecture_lean_in: {
    id: "lecture_lean_in",
    label: "Condong Jelaskan",
    category: "lecture",
    priority: 3,
    durationMs: 1380,
    scaleCurve: { anticipate: 0.996, peak: 1.014, settle: 1.0 },
    offsetX: -1.1,
    offsetY: -2.0,
    bodyTiltDeg: -0.55,
    headTiltDeg: 1.05,
    shoulderShrug: 0.12,
    breathBoost: 0.14,
    gazeTarget: { x: -0.05, y: -0.03 },
    hairImpulseX: -0.9,
    hairImpulseY: 0.7,
    blushBoost: 0.05,
    rimColorOverride: [56 / 255, 189 / 255, 248 / 255],
  },
  soft_nod: {
    id: "soft_nod",
    label: "Angguk Lembut",
    category: "lecture",
    priority: 2,
    durationMs: 880,
    scaleCurve: { anticipate: 0.998, peak: 1.004, settle: 1.0 },
    offsetX: 0,
    offsetY: 2.2,
    bodyTiltDeg: 0.25,
    headTiltDeg: 0.65,
    shoulderShrug: -0.06,
    breathBoost: 0.08,
    gazeTarget: { x: 0, y: 0.08 },
    hairImpulseX: 0.3,
    hairImpulseY: 1.1,
    blushBoost: 0.06,
  },
  curious_double_tilt: {
    id: "curious_double_tilt",
    label: "Penasaran 2×",
    category: "lecture",
    priority: 2,
    durationMs: 1420,
    scaleCurve: { anticipate: 0.997, peak: 1.007, settle: 1.0 },
    offsetX: 1.5,
    offsetY: -0.8,
    bodyTiltDeg: 1.05,
    headTiltDeg: 1.9,
    shoulderShrug: 0.12,
    breathBoost: 0.11,
    gazeTarget: { x: 0.12, y: -0.05 },
    hairImpulseX: 1.4,
    hairImpulseY: 0.7,
    blushBoost: 0.05,
    oscillations: 2,
  },
  glance_away_return: {
    id: "glance_away_return",
    label: "Lirik & Kembali",
    category: "lecture",
    priority: 1,
    durationMs: 1520,
    scaleCurve: { anticipate: 1.0, peak: 0.996, settle: 1.0 },
    offsetX: -1.9,
    offsetY: 0.5,
    bodyTiltDeg: -0.9,
    headTiltDeg: -1.35,
    shoulderShrug: 0.04,
    breathBoost: 0.08,
    gazeTarget: { x: -0.36, y: 0.06 },
    hairImpulseX: -1.1,
    hairImpulseY: 0.45,
    blushBoost: 0.08,
  },
  clap_pulse: {
    id: "clap_pulse",
    label: "Tepuk Bangga",
    category: "lecture",
    priority: 4,
    durationMs: 1180,
    scaleCurve: { anticipate: 0.992, peak: 1.018, settle: 1.0 },
    offsetX: 0,
    offsetY: -3.2,
    bodyTiltDeg: 0.55,
    headTiltDeg: 1.1,
    shoulderShrug: 0.26,
    breathBoost: 0.2,
    gazeTarget: { x: 0, y: -0.05 },
    hairImpulseX: 1.0,
    hairImpulseY: 1.7,
    blushBoost: 0.26,
    oscillations: 2,
    rimColorOverride: [251 / 255, 191 / 255, 36 / 255],
    particleBurst: "sparkle",
  },

  // --- KAGET, KESAL & MARAH ---
  startle_recoil: {
    id: "startle_recoil",
    label: "Kaget Mundur",
    category: "anger",
    priority: 3,
    durationMs: 880,
    scaleCurve: { anticipate: 0.982, peak: 0.99, settle: 1.0 },
    offsetX: -2.6,
    offsetY: -3.0,
    bodyTiltDeg: -1.35,
    headTiltDeg: -1.7,
    shoulderShrug: 0.42,
    breathBoost: 0.34,
    gazeTarget: { x: 0.04, y: -0.06 },
    hairImpulseX: -2.2,
    hairImpulseY: 1.8,
    blushBoost: 0.48,
    particleBurst: "exclaim",
  },
  pout_shake: {
    id: "pout_shake",
    label: "Geleng Kesal",
    category: "anger",
    priority: 4,
    durationMs: 1140,
    scaleCurve: { anticipate: 0.995, peak: 1.004, settle: 1.0 },
    offsetX: 2.8,
    offsetY: 0.8,
    bodyTiltDeg: -1.15,
    headTiltDeg: -1.65,
    shoulderShrug: 0.22,
    breathBoost: 0.24,
    gazeTarget: { x: -0.14, y: 0.05 },
    hairImpulseX: 2.1,
    hairImpulseY: 0.9,
    blushBoost: 0.2,
    oscillations: 2,
    rimColorOverride: [167 / 255, 139 / 255, 250 / 255],
    angerOverlay: 0.42,
    particleBurst: "steam",
  },
  exasperated_sigh: {
    id: "exasperated_sigh",
    label: "Hela Napas",
    category: "anger",
    priority: 3,
    durationMs: 1480,
    scaleCurve: { anticipate: 1.007, peak: 0.992, settle: 1.0 },
    offsetX: -1.0,
    offsetY: 2.6,
    bodyTiltDeg: -0.85,
    headTiltDeg: -1.2,
    shoulderShrug: -0.32,
    breathBoost: 0.42,
    gazeTarget: { x: 0, y: 0.14 },
    hairImpulseX: -0.7,
    hairImpulseY: 1.2,
    blushBoost: 0.05,
    rimColorOverride: [167 / 255, 139 / 255, 250 / 255],
    angerOverlay: 0.35,
    particleBurst: "steam",
  },
  cold_glare_lock: {
    id: "cold_glare_lock",
    label: "Tatap Dingin",
    category: "anger",
    priority: 4,
    durationMs: 1540,
    scaleCurve: { anticipate: 0.993, peak: 1.016, settle: 1.0 },
    offsetX: 0,
    offsetY: -1.6,
    bodyTiltDeg: 0,
    headTiltDeg: -0.7,
    shoulderShrug: 0.1,
    breathBoost: 0.14,
    gazeTarget: { x: 0, y: -0.04 },
    hairImpulseX: -1.6,
    hairImpulseY: 0.9,
    blushBoost: 0,
    oscillations: 1,
    rimColorOverride: [239 / 255, 68 / 255, 68 / 255],
    angerOverlay: 0.95,
    particleBurst: "anger_vein",
  },
  turn_away_dismiss: {
    id: "turn_away_dismiss",
    label: "Berpaling Dingin",
    category: "anger",
    priority: 4,
    durationMs: 1400,
    scaleCurve: { anticipate: 0.995, peak: 0.99, settle: 1.0 },
    offsetX: 2.8,
    offsetY: 1.0,
    bodyTiltDeg: 1.4,
    headTiltDeg: 1.75,
    shoulderShrug: 0.15,
    breathBoost: 0.18,
    gazeTarget: { x: 0.35, y: 0.08 },
    hairImpulseX: 1.9,
    hairImpulseY: 0.9,
    blushBoost: 0,
    rimColorOverride: [239 / 255, 68 / 255, 68 / 255],
    angerOverlay: 0.8,
    particleBurst: "anger_vein",
  },

  // --- AMBIENT MALAM ---
  sleepy_drift: {
    id: "sleepy_drift",
    label: "Kantuk Malam",
    category: "ambient",
    priority: 1,
    durationMs: 2100,
    scaleCurve: { anticipate: 1.0, peak: 0.994, settle: 1.0 },
    offsetX: 1.2,
    offsetY: 2.2,
    bodyTiltDeg: 1.1,
    headTiltDeg: 1.7,
    shoulderShrug: -0.2,
    breathBoost: 0.28,
    gazeTarget: { x: 0.06, y: 0.18 },
    hairImpulseX: 0.6,
    hairImpulseY: 0.8,
    blushBoost: 0.06,
    rimColorOverride: [100 / 255, 116 / 255, 139 / 255],
    particleBurst: "zzz",
  },
};

/** Ordered list of the 18 primary procedural kinetic gestures for UI & Demo All Gestures */
export const KINETIC_GESTURE_LIST: readonly KineticGestureDef[] = [
  KINETIC_GESTURES.greet_wave_bounce,
  KINETIC_GESTURES.headpat_lean,
  KINETIC_GESTURES.warm_tilt,
  KINETIC_GESTURES.happy_hop,
  KINETIC_GESTURES.shy_cover_shrink,
  KINETIC_GESTURES.tickle_flinch,
  KINETIC_GESTURES.tease_wink_lean,
  KINETIC_GESTURES.playful_sway,
  KINETIC_GESTURES.lecture_lean_in,
  KINETIC_GESTURES.soft_nod,
  KINETIC_GESTURES.curious_double_tilt,
  KINETIC_GESTURES.glance_away_return,
  KINETIC_GESTURES.clap_pulse,
  KINETIC_GESTURES.startle_recoil,
  KINETIC_GESTURES.pout_shake,
  KINETIC_GESTURES.exasperated_sigh,
  KINETIC_GESTURES.cold_glare_lock,
  KINETIC_GESTURES.turn_away_dismiss,
];

const gestureCategoryRing = new Map<string, KineticGestureId[]>();

/** Picks a gesture from a category candidate list without repeating the last 3 picks */
export function pickAntiRepeatGesture(
  bucketKey: string,
  candidates: readonly KineticGestureId[]
): KineticGestureId {
  if (candidates.length <= 1) return candidates[0] ?? "soft_nod";
  const hist = gestureCategoryRing.get(bucketKey) ?? [];
  const win = Math.min(3, candidates.length - 1);
  const blocked = new Set(hist.slice(-win));
  const fresh = candidates.filter((id) => !blocked.has(id));
  const pool = fresh.length > 0 ? fresh : candidates;
  const chosen = pool[Math.floor(Math.random() * pool.length)] ?? candidates[0];
  gestureCategoryRing.set(bucketKey, [...hist, chosen].slice(-3));
  return chosen;
}

/** Resolves the best kinetic gesture automatically for study/companion events */
export function resolveGestureForEvent(event: string): KineticGestureId {
  switch (event) {
    case "home_greet":
      return pickAntiRepeatGesture("greet", [
        "greet_wave_bounce",
        "warm_tilt",
        "playful_sway",
      ]);
    case "quiz_combo":
      return pickAntiRepeatGesture("combo", [
        "clap_pulse",
        "happy_hop",
        "tease_wink_lean",
      ]);
    case "quiz_correct":
    case "flashcard_review":
      return pickAntiRepeatGesture("correct", ["soft_nod", "warm_tilt", "happy_hop"]);
    case "quiz_wrong":
      return pickAntiRepeatGesture("wrong", ["curious_double_tilt", "warm_tilt", "soft_nod"]);
    case "boss_start":
      return "lecture_lean_in";
    case "boss_critical":
      return "tease_wink_lean";
    case "boss_win":
    case "rank_up":
    case "quest_complete":
      return pickAntiRepeatGesture("win", ["happy_hop", "clap_pulse"]);
    case "blurting_done":
    case "note_done":
    case "revenge_clear":
      return pickAntiRepeatGesture("done", ["clap_pulse", "warm_tilt", "happy_hop"]);
    case "startle":
      return "startle_recoil";
    case "idle": {
      const h = new Date().getHours();
      if (h >= 23 || h < 5) return "sleepy_drift";
      return pickAntiRepeatGesture("idle", [
        "glance_away_return",
        "playful_sway",
        "curious_double_tilt",
      ]);
    }
    default:
      return "soft_nod";
  }
}

/**
 * Additive Spring-Blended Gesture Runtime stepped inside the single rAF loop.
 * Never cuts off ongoing motion sharply — smoothly blends via weighted exponential damping.
 */
export interface GestureRuntimeState {
  activeId: KineticGestureId | null;
  activePriority: number;
  elapsedSec: number;
  durationSec: number;
  directionSign: number;

  // Smoothly blended additive outputs
  scaleDelta: number;
  offsetX: number;
  offsetY: number;
  bodyTiltDeg: number;
  headTiltDeg: number;
  shoulderShrug: number;
  breathBoost: number;
  gazeX: number;
  gazeY: number;
  gazeWeight: number;
  blushBoost: number;
  angerOverlay: number;
  rimOverride: [number, number, number] | null;
  rimOverrideWeight: number;
  pendingHairImpulseX: number;
  pendingHairImpulseY: number;
  activeParticleBurst: GestureParticleBurst | null;
}

export function createGestureRuntimeState(): GestureRuntimeState {
  return {
    activeId: null,
    activePriority: 0,
    elapsedSec: 0,
    durationSec: 1,
    directionSign: 1,
    scaleDelta: 0,
    offsetX: 0,
    offsetY: 0,
    bodyTiltDeg: 0,
    headTiltDeg: 0,
    shoulderShrug: 0,
    breathBoost: 0,
    gazeX: 0,
    gazeY: 0,
    gazeWeight: 0,
    blushBoost: 0,
    angerOverlay: 0,
    rimOverride: null,
    rimOverrideWeight: 0,
    pendingHairImpulseX: 0,
    pendingHairImpulseY: 0,
    activeParticleBurst: null,
  };
}

export function triggerKineticGestureOnRuntime(
  rt: GestureRuntimeState,
  id: KineticGestureId,
  options?: { force?: boolean; directionSign?: number }
): boolean {
  const def = KINETIC_GESTURES[id];
  if (!def) return false;

  // Respect priority unless forced or previous gesture is past 72% settle phase
  const progress = rt.durationSec > 0 ? rt.elapsedSec / rt.durationSec : 1;
  if (
    !options?.force &&
    rt.activeId &&
    progress < 0.72 &&
    def.priority < rt.activePriority
  ) {
    return false;
  }

  rt.activeId = id;
  rt.activePriority = def.priority;
  rt.elapsedSec = 0;
  rt.durationSec = Math.max(0.35, def.durationMs / 1000);
  rt.directionSign =
    typeof options?.directionSign === "number"
      ? options.directionSign >= 0
        ? 1
        : -1
      : 1;
  rt.pendingHairImpulseX += def.hairImpulseX * rt.directionSign;
  rt.pendingHairImpulseY += def.hairImpulseY;
  rt.activeParticleBurst = def.particleBurst ?? null;
  if (def.rimColorOverride) {
    rt.rimOverride = [...def.rimColorOverride];
  }
  return true;
}

function dampVal(curr: number, target: number, lambda: number, dt: number): number {
  return curr + (target - curr) * (1 - Math.exp(-lambda * dt));
}

function evalScaleCurve(
  t01: number,
  curve: KineticGestureDef["scaleCurve"]
): number {
  if (t01 < 0.18) {
    const k = t01 / 0.18;
    const s = k * k * (3 - 2 * k);
    return 1 + (curve.anticipate - 1) * s;
  }
  if (t01 < 0.5) {
    const k = (t01 - 0.18) / 0.32;
    const s = k * k * (3 - 2 * k);
    return curve.anticipate + (curve.peak - curve.anticipate) * s;
  }
  const k = Math.min(1, (t01 - 0.5) / 0.5);
  const s = k * k * (3 - 2 * k);
  return curve.peak + (curve.settle - curve.peak) * s;
}

/**
 * Evaluates the active kinetic gesture curve & smoothly blends additive values
 * so idle breath, gaze springs, and hair lag continue flowing seamlessly underneath.
 */
export function stepKineticGestureRuntime(
  rt: GestureRuntimeState,
  dt: number,
  reducedMotion: boolean
): void {
  if (reducedMotion || !rt.activeId) {
    rt.activeId = null;
    rt.activePriority = 0;
    rt.activeParticleBurst = null;
    rt.scaleDelta = dampVal(rt.scaleDelta, 0, 9, dt);
    rt.offsetX = dampVal(rt.offsetX, 0, 9, dt);
    rt.offsetY = dampVal(rt.offsetY, 0, 9, dt);
    rt.bodyTiltDeg = dampVal(rt.bodyTiltDeg, 0, 9, dt);
    rt.headTiltDeg = dampVal(rt.headTiltDeg, 0, 9, dt);
    rt.shoulderShrug = dampVal(rt.shoulderShrug, 0, 9, dt);
    rt.breathBoost = dampVal(rt.breathBoost, 0, 7, dt);
    rt.gazeWeight = dampVal(rt.gazeWeight, 0, 8, dt);
    rt.blushBoost = dampVal(rt.blushBoost, 0, 3.2, dt);
    rt.angerOverlay = dampVal(rt.angerOverlay, 0, 4.5, dt);
    rt.rimOverrideWeight = dampVal(rt.rimOverrideWeight, 0, 4.5, dt);
    return;
  }

  const def = KINETIC_GESTURES[rt.activeId];
  rt.elapsedSec += dt;
  const t = Math.min(1, rt.elapsedSec / Math.max(0.25, rt.durationSec));

  // Silky C2-continuous smooth bell envelope (zero velocity & zero acceleration at t=0 and t=1 -> zero stiff snap!)
  const rawSin = Math.max(0, Math.sin(t * Math.PI));
  const env = Math.pow(rawSin, 1.65);
  const osc =
    def.oscillations && def.oscillations > 1
      ? Math.sin(t * Math.PI * def.oscillations) * Math.pow(rawSin, 1.15)
      : env;
  const sign = rt.directionSign;

  const targetScaleDelta = (evalScaleCurve(t, def.scaleCurve) - 1) * (0.35 + 0.65 * env);
  const targetOffX = def.offsetX * osc * sign;
  const targetOffY = def.offsetY * env;
  const targetBodyTilt = def.bodyTiltDeg * osc * sign;
  const targetHeadTilt = def.headTiltDeg * osc * sign;
  const targetShrug = def.shoulderShrug * env;
  const targetBreath = def.breathBoost * env;
  const targetBlush = def.blushBoost * env;
  const targetAnger = (def.angerOverlay ?? 0) * env;
  const targetRimW = def.rimColorOverride ? env * 0.78 : 0;

  // Fluid, weighted damping lambdas (8.5..11.5) for graceful organic follow-through without robotic stiffness
  rt.scaleDelta = dampVal(rt.scaleDelta, targetScaleDelta, 10.5, dt);
  rt.offsetX = dampVal(rt.offsetX, targetOffX, 10.0, dt);
  rt.offsetY = dampVal(rt.offsetY, targetOffY, 10.0, dt);
  rt.bodyTiltDeg = dampVal(rt.bodyTiltDeg, targetBodyTilt, 9.5, dt);
  rt.headTiltDeg = dampVal(rt.headTiltDeg, targetHeadTilt, 9.8, dt);
  rt.shoulderShrug = dampVal(rt.shoulderShrug, targetShrug, 9.2, dt);
  rt.breathBoost = dampVal(rt.breathBoost, targetBreath, 7.5, dt);
  rt.blushBoost = dampVal(rt.blushBoost, targetBlush, 6.8, dt);
  rt.angerOverlay = dampVal(rt.angerOverlay, targetAnger, 8.0, dt);
  rt.rimOverrideWeight = dampVal(rt.rimOverrideWeight, targetRimW, 6.8, dt);

  if (def.gazeTarget) {
    rt.gazeX = dampVal(rt.gazeX, def.gazeTarget.x * sign, 10.5, dt);
    rt.gazeY = dampVal(rt.gazeY, def.gazeTarget.y, 10.5, dt);
    rt.gazeWeight = dampVal(rt.gazeWeight, env * 0.78, 9.5, dt);
  } else {
    rt.gazeWeight = dampVal(rt.gazeWeight, 0, 8.0, dt);
  }

  if (t >= 1) {
    rt.activeId = null;
    rt.activePriority = 0;
    rt.activeParticleBurst = null;
  }
}
