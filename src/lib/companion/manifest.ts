"use client";

import type {
  EmotionType,
  GestureType,
  PoseKey,
  SpeechTone,
} from "@/lib/companion/makimaPersona";

export type IdleFrameKey =
  | "idle_open_closed"
  | "idle_half_closed"
  | "idle_closed_closed"
  | "idle_mouth_mid"
  | "idle_open_open"
  | "idle_mouth_o"
  | "idle_closed_open"
  | "idle_half_open"
  | "idle_mouth_smile"
  | "idle_mouth_mid_closed"
  | "idle_mouth_o_closed";

export type LipFrameKey =
  | "lip_open_closed"
  | "lip_half_closed"
  | "lip_closed_closed"
  | "lip_mouth_mid"
  | "lip_open_open"
  | "lip_mouth_o"
  | "lip_closed_open"
  | "lip_half_open"
  | "lip_mouth_smile"
  | "lip_mouth_mid_closed"
  | "lip_mouth_o_closed";

export type PoseAssetKey =
  | "think"
  | "think_alt"
  | "tease"
  | "shy"
  | "pout"
  | "encourage"
  | "praise_clap"
  | "side"
  | "sleepy"
  | "celebrate"
  | "cute_peace"
  | "cute_cheek"
  | "heart_hands"
  | "flustered"
  | "shocked"
  | "smug"
  | "annoyed"
  | "angry";

export type VisualPoseId =
  | "idle"
  | "idle_lip"
  | "smile"
  | "think"
  | "think_alt"
  | "tease"
  | "shy"
  | "pout"
  | "encourage"
  | "praise_clap"
  | "side"
  | "sleepy"
  | "celebrate"
  | "startle"
  | "cute_peace"
  | "cute_cheek"
  | "heart_hands"
  | "flustered"
  | "shocked"
  | "smug"
  | "annoyed"
  | "angry";

export type MotionMaskKey = "idle" | "lip";

export interface TalkingPoseFrames {
  mid?: string;
  open?: string;
  o?: string;
}

export interface BlinkPoseFrames {
  half?: string;
  closed?: string;
}

export interface ManifestCalibrationRaw {
  scale: number;
  /** Horizontal offset in source canvas pixels (836px width) */
  offsetX: number;
  /** Vertical offset in source canvas pixels (1344px height, + downward) */
  offsetY: number;
  headTopYNorm?: number;
  headCenterXNorm?: number;
  eyeLineYNorm?: number;
  shoulderWidthPx?: number;
  bottomWidthPct?: number;
  depthEnabled?: boolean;
  motionMaskKey?: MotionMaskKey | null;
}

export interface MakimaManifest {
  version: number;
  canvasSize: {
    width: number;
    height: number;
  };
  safePaddingX: number;
  idleFrames: Partial<Record<IdleFrameKey, string>>;
  idleLipFrames: Partial<Record<LipFrameKey, string>>;
  poses: Partial<Record<PoseAssetKey, string>>;
  talkingPoses: Partial<Record<string, TalkingPoseFrames>>;
  smilePoses: Partial<Record<string, string>>;
  blinkPoses: Partial<Record<string, BlinkPoseFrames>>;
  loops: Record<string, string>;
  hasDepth: boolean;
  depthUrl: string | null;
  depthCompatibleSets: string[];
  hasMotionMask: boolean;
  motionMaskUrl: string | null;
  motionMasks: Partial<Record<MotionMaskKey, string>>;
  preloadGroups: {
    eager: string[];
    lazy: string[];
  };
  calibration: Record<string, ManifestCalibrationRaw>;
}

export interface PoseCalibrationEntry {
  scale: number;
  /** Horizontal offset in normalized UV width (+ shifts character right, - shifts left) */
  offsetX: number;
  /** Vertical offset in normalized UV height (+ shifts character up, - shifts down) */
  offsetY: number;
  /** Vertical scale pivot in UV space (0 = bottom edge, 1 = top edge) */
  originY: number;
}

/**
 * Fallback calibration entries (overridden automatically by `manifest.json` v2 `calibration` table).
 */
export const POSE_CALIBRATION: Record<VisualPoseId, PoseCalibrationEntry> = {
  idle: { scale: 1.0, offsetX: -0.2 / 836, offsetY: 0.0, originY: 0.795 },
  smile: { scale: 1.0, offsetX: -0.2 / 836, offsetY: 0.0, originY: 0.795 },
  idle_lip: { scale: 1.0, offsetX: 0.7 / 836, offsetY: 0.0, originY: 0.795 },
  think: { scale: 1.0, offsetX: -0.2 / 836, offsetY: 0.0, originY: 0.795 },
  think_alt: { scale: 1.0, offsetX: 0.7 / 836, offsetY: 0.0, originY: 0.795 },
  tease: { scale: 1.0, offsetX: 0.7 / 836, offsetY: 0.0, originY: 0.795 },
  shy: { scale: 1.0, offsetX: 0.7 / 836, offsetY: 0.0, originY: 0.795 },
  pout: { scale: 1.0, offsetX: 0.7 / 836, offsetY: 0.0, originY: 0.795 },
  encourage: { scale: 1.0, offsetX: 0.7 / 836, offsetY: 0.0, originY: 0.795 },
  praise_clap: { scale: 1.0, offsetX: 0.7 / 836, offsetY: 0.0, originY: 0.795 },
  side: { scale: 1.04, offsetX: -2.5 / 836, offsetY: 1.0 / 1344, originY: 0.795 },
  sleepy: { scale: 1.0, offsetX: 0.7 / 836, offsetY: 0.0, originY: 0.795 },
  celebrate: { scale: 1.0, offsetX: 0.7 / 836, offsetY: 1.0 / 1344, originY: 0.795 },
  startle: { scale: 1.0, offsetX: -0.2 / 836, offsetY: 0.0, originY: 0.795 },
  cute_peace: { scale: 1.0, offsetX: -0.2 / 836, offsetY: 0.0, originY: 0.795 },
  cute_cheek: { scale: 1.0, offsetX: -0.2 / 836, offsetY: 0.0, originY: 0.795 },
  heart_hands: { scale: 1.0, offsetX: -0.2 / 836, offsetY: 0.0, originY: 0.795 },
  flustered: { scale: 1.0, offsetX: -0.2 / 836, offsetY: 0.0, originY: 0.795 },
  shocked: { scale: 1.0, offsetX: -0.2 / 836, offsetY: 0.0, originY: 0.795 },
  smug: { scale: 1.0, offsetX: -0.2 / 836, offsetY: 0.0, originY: 0.795 },
  annoyed: { scale: 1.0, offsetX: -0.2 / 836, offsetY: 0.0, originY: 0.795 },
  angry: { scale: 1.0, offsetX: -0.2 / 836, offsetY: 0.0, originY: 0.795 },
};

/** Canonical Makima v2.1 test poses (21 distinct expressions) exposed in Hover Control Pill & Studio Deck */
export const VISUAL_POSE_TEST_OPTIONS: {
  id: VisualPoseId;
  label: string;
}[] = [
  { id: "idle", label: "Santai" },
  { id: "idle_lip", label: "Jari Bibir" },
  { id: "smile", label: "Senyum" },
  { id: "smug", label: "Smug" },
  { id: "tease", label: "Goda" },
  { id: "think", label: "Berpikir" },
  { id: "think_alt", label: "Analisis" },
  { id: "encourage", label: "Arahkan" },
  { id: "praise_clap", label: "Apresiasi" },
  { id: "celebrate", label: "Selebrasi" },
  { id: "heart_hands", label: "Hati" },
  { id: "cute_cheek", label: "Lembut" },
  { id: "cute_peace", label: "Peace" },
  { id: "shy", label: "Tersipu" },
  { id: "flustered", label: "Salah Tingkah" },
  { id: "shocked", label: "Terkejut" },
  { id: "pout", label: "Cemberut" },
  { id: "annoyed", label: "Peringatan" },
  { id: "angry", label: "Marah Dingin" },
  { id: "side", label: "Mengamati" },
  { id: "sleepy", label: "Larut Malam" },
];

export const VISUAL_POSE_LABELS: Record<VisualPoseId, string> = {
  idle: "Santai",
  idle_lip: "Jari di Bibir",
  smile: "Tersenyum",
  think: "Berpikir",
  think_alt: "Berpikir (Lip)",
  tease: "Menggoda",
  shy: "Manja",
  pout: "Cemberut",
  encourage: "Semangat",
  praise_clap: "Tepuk Tangan",
  side: "Mengamati",
  sleepy: "Mengantuk",
  celebrate: "Selebrasi",
  startle: "Terkejut",
  cute_peace: "Sok Imut",
  cute_cheek: "Gemas",
  heart_hands: "Sayang",
  flustered: "Salah Tingkah",
  shocked: "Terkejut",
  smug: "Percaya Diri",
  annoyed: "Kesal",
  angry: "Marah Dingin",
};

export const FALLBACK_MANIFEST: MakimaManifest = {
  version: 2,
  canvasSize: { width: 836, height: 1344 },
  safePaddingX: 40,
  idleFrames: {
    idle_open_closed: "/companion/makima/idle_open_closed.webp",
  },
  idleLipFrames: {},
  poses: {},
  talkingPoses: {},
  smilePoses: {},
  blinkPoses: {},
  loops: {},
  hasDepth: false,
  depthUrl: null,
  depthCompatibleSets: ["idleFrames"],
  hasMotionMask: false,
  motionMaskUrl: null,
  motionMasks: {},
  preloadGroups: {
    eager: ["idle_open_closed"],
    lazy: [],
  },
  calibration: {},
};

let manifestPromise: Promise<MakimaManifest> | null = null;
let cachedManifest: MakimaManifest | null = null;

/**
 * Fetches `/companion/makima/manifest.json` ONCE per session.
 * Zero speculative HEAD requests -> guaranteed 0 404 responses.
 */
export function loadMakimaManifest(): Promise<MakimaManifest> {
  if (cachedManifest) return Promise.resolve(cachedManifest);
  if (manifestPromise) return manifestPromise;

  manifestPromise = fetch("/companion/makima/manifest.json?v=2", {
    cache: "no-store",
  })
    .then(async (res) => {
      if (!res.ok) throw new Error(`Manifest HTTP ${res.status}`);
      const raw = (await res.json()) as Partial<MakimaManifest>;
      const motionMasks: Partial<Record<MotionMaskKey, string>> = {};
      if (raw.motionMasks?.idle) motionMasks.idle = raw.motionMasks.idle;
      if (raw.motionMasks?.lip) motionMasks.lip = raw.motionMasks.lip;
      if (!motionMasks.idle && raw.motionMaskUrl) {
        motionMasks.idle = raw.motionMaskUrl;
      }
      const hasMotionMask = Boolean(
        raw.hasMotionMask && (motionMasks.idle || motionMasks.lip)
      );

      const normalized: MakimaManifest = {
        version: typeof raw.version === "number" ? raw.version : 2,
        canvasSize:
          raw.canvasSize &&
          typeof raw.canvasSize.width === "number" &&
          typeof raw.canvasSize.height === "number"
            ? raw.canvasSize
            : { width: 836, height: 1344 },
        safePaddingX: typeof raw.safePaddingX === "number" ? raw.safePaddingX : 40,
        idleFrames: raw.idleFrames ?? {},
        idleLipFrames: raw.idleLipFrames ?? {},
        poses: raw.poses ?? {},
        talkingPoses: raw.talkingPoses ?? {},
        smilePoses: raw.smilePoses ?? {},
        blinkPoses: raw.blinkPoses ?? {},
        loops: raw.loops ?? {},
        hasDepth: Boolean(raw.hasDepth && raw.depthUrl),
        depthUrl: raw.hasDepth && raw.depthUrl ? raw.depthUrl : null,
        depthCompatibleSets: Array.isArray(raw.depthCompatibleSets)
          ? raw.depthCompatibleSets
          : ["idleFrames"],
        hasMotionMask,
        motionMaskUrl: hasMotionMask ? motionMasks.idle ?? null : null,
        motionMasks: hasMotionMask ? motionMasks : {},
        preloadGroups: {
          eager: Array.isArray(raw.preloadGroups?.eager)
            ? raw.preloadGroups.eager
            : [],
          lazy: Array.isArray(raw.preloadGroups?.lazy)
            ? raw.preloadGroups.lazy
            : [],
        },
        calibration:
          raw.calibration && typeof raw.calibration === "object"
            ? raw.calibration
            : {},
      };
      cachedManifest = normalized;
      return normalized;
    })
    .catch(() => {
      cachedManifest = FALLBACK_MANIFEST;
      return FALLBACK_MANIFEST;
    });

  return manifestPromise;
}

/** Build a lookup dictionary from frame key (e.g. "think_talk_mid") -> manifest URL */
export function buildManifestUrlLookup(
  manifest: MakimaManifest
): Map<string, string> {
  const map = new Map<string, string>();
  const register = (key: string, url?: string) => {
    if (url) map.set(key, url);
  };

  for (const [k, url] of Object.entries(manifest.idleFrames)) {
    register(k, url);
  }
  for (const [k, url] of Object.entries(manifest.idleLipFrames)) {
    register(k, url);
  }
  for (const [k, url] of Object.entries(manifest.poses)) {
    register(k, url);
  }
  for (const [poseKey, tp] of Object.entries(manifest.talkingPoses)) {
    if (!tp) continue;
    register(`${poseKey}_talk_mid`, tp.mid);
    register(`${poseKey}_talk_open`, tp.open);
    register(`${poseKey}_talk_o`, tp.o);
  }
  for (const [poseKey, url] of Object.entries(manifest.smilePoses)) {
    register(`${poseKey}_smile`, url);
  }
  for (const [poseKey, bp] of Object.entries(manifest.blinkPoses)) {
    if (!bp) continue;
    register(`${poseKey}_half`, bp.half);
    register(`${poseKey}_closed`, bp.closed);
  }
  return map;
}

/**
 * Returns deduplicated `eager` (first paint) and `lazy` (idle background) image URL lists
 * strictly from `manifest.json` v2 so zero speculative or 404 requests ever occur.
 */
export function resolveManifestPreloadUrls(manifest: MakimaManifest): {
  eager: string[];
  lazy: string[];
} {
  const lookup = buildManifestUrlLookup(manifest);
  const eagerSet = new Set<string>();
  const lazySet = new Set<string>();

  for (const key of manifest.preloadGroups.eager) {
    const url = lookup.get(key);
    if (url) eagerSet.add(url);
  }
  for (const key of manifest.preloadGroups.lazy) {
    const url = lookup.get(key);
    if (url && !eagerSet.has(url)) lazySet.add(url);
  }

  // Ensure any remaining manifest URLs not explicitly listed are still included in lazy
  for (const url of lookup.values()) {
    if (!eagerSet.has(url)) lazySet.add(url);
  }

  return {
    eager: Array.from(eagerSet),
    lazy: Array.from(lazySet),
  };
}

/**
 * Returns every viseme/smile/blink texture URL needed for a pose so WebGL can pre-warm
 * all textures onto the GPU BEFORE a spoken chunk begins (zero mid-syllable black flash/stutter).
 */
export function getPosePrewarmUrls(
  manifest: MakimaManifest,
  pose: VisualPoseId
): string[] {
  const urls = new Set<string>();
  const add = (u?: string) => {
    if (u) urls.add(u);
  };

  if (pose === "idle" || pose === "smile") {
    Object.values(manifest.idleFrames).forEach(add);
    return Array.from(urls);
  }
  if (pose === "idle_lip") {
    Object.values(manifest.idleLipFrames).forEach(add);
    return Array.from(urls);
  }

  const key = pose === "startle" ? "shocked" : pose;
  add(manifest.poses[key as PoseAssetKey]);
  add(manifest.smilePoses[key]);
  const tp = manifest.talkingPoses[key];
  if (tp) {
    add(tp.mid);
    add(tp.open);
    add(tp.o);
  }
  const bp = manifest.blinkPoses[key];
  if (bp) {
    add(bp.half);
    add(bp.closed);
  }
  return Array.from(urls);
}

/** Returns true ONLY if the URL belongs to Set 1 (`idleFrames`) */
export function isIdleSet1Url(
  manifest: MakimaManifest,
  url: string
): boolean {
  return Object.values(manifest.idleFrames).includes(url);
}

/** Returns true ONLY if the URL belongs to Set 1 (`idleFrames`) where `depth.png` aligns */
export function isDepthCompatibleUrl(
  manifest: MakimaManifest,
  url: string
): boolean {
  if (!manifest.hasDepth || !manifest.depthUrl) return false;
  if (!manifest.depthCompatibleSets.includes("idleFrames")) return false;
  return isIdleSet1Url(manifest, url);
}

/** Maps a VisualPoseId to its canonical calibration key in `manifest.json` v2 */
export function getCalibrationKeyForPose(pose: VisualPoseId): string {
  if (pose === "idle" || pose === "smile") return "idle_open_closed";
  if (pose === "idle_lip") return "lip_open_closed";
  if (pose === "startle") return "shocked";
  return pose;
}

/**
 * Resolves normalized UV calibration `(scale, offsetX, offsetY, originY)` directly from
 * `manifest.json` v2 `calibration[pose]` (converting pixel offsets on 836×1344 to UV space).
 */
export function resolvePoseCalibration(
  manifest: MakimaManifest,
  pose: VisualPoseId
): PoseCalibrationEntry {
  const key = getCalibrationKeyForPose(pose);
  const raw = manifest.calibration[key];
  if (!raw) {
    return POSE_CALIBRATION[pose] ?? POSE_CALIBRATION.idle;
  }

  const canvasW = Math.max(1, manifest.canvasSize.width || 836);
  const canvasH = Math.max(1, manifest.canvasSize.height || 1344);
  const eyeLineYNorm =
    typeof raw.eyeLineYNorm === "number" ? raw.eyeLineYNorm : 0.205;

  return {
    scale: typeof raw.scale === "number" && raw.scale > 0 ? raw.scale : 1.0,
    offsetX: (typeof raw.offsetX === "number" ? raw.offsetX : 0) / canvasW,
    // WebGL UV Y goes upward while pixel offsetY goes downward -> invert sign
    offsetY: -(typeof raw.offsetY === "number" ? raw.offsetY : 0) / canvasH,
    originY: Math.max(0.1, Math.min(0.95, 1 - eyeLineYNorm)),
  };
}

/**
 * Resolves which motion mask texture (`"idle"`, `"lip"`, or `null` for `side`)
 * matches the given pose according to `manifest.json` v2 `calibration[pose].motionMaskKey`.
 */
export function resolveMotionMaskKeyForPose(
  manifest: MakimaManifest,
  pose: VisualPoseId
): MotionMaskKey | null {
  if (pose === "side") return null;
  const key = getCalibrationKeyForPose(pose);
  const raw = manifest.calibration[key];
  if (raw && "motionMaskKey" in raw) {
    return raw.motionMaskKey ?? null;
  }
  if (
    pose === "idle" ||
    pose === "smile" ||
    pose === "think" ||
    pose === "smug" ||
    pose === "annoyed" ||
    pose === "angry" ||
    pose === "flustered" ||
    pose === "shocked" ||
    pose === "startle" ||
    pose === "heart_hands" ||
    pose === "cute_cheek" ||
    pose === "cute_peace"
  ) {
    return "idle";
  }
  return "lip";
}

/**
 * Maps existing companion store state (`pose`, `gesture`, `emotion`, `speechTone`, `isThinking`)
 * plus optional manual override or auto-idle pose to the final `VisualPoseId`.
 * Note: In Makima v2, gesture poses have native `talkingPoses`, so we NO LONGER force
 * gesture poses back to `idle` while speaking!
 */
export function resolveVisualPose(params: {
  pose: PoseKey;
  gesture: GestureType;
  emotion: EmotionType;
  speechTone?: SpeechTone;
  isThinking: boolean;
  isSpeaking: boolean;
  audioPlaying?: boolean;
  visualPoseOverride: VisualPoseId | null;
  autoIdlePose: VisualPoseId | null;
}): VisualPoseId {
  const {
    pose,
    gesture,
    emotion,
    isThinking,
    isSpeaking,
    visualPoseOverride,
    autoIdlePose,
  } = params;

  if (visualPoseOverride) {
    return visualPoseOverride;
  }

  if (isThinking || gesture === "think") return "think";
  if (gesture === "startle" || params.speechTone === "surprised") return "shocked";
  if (emotion === "angry" || params.speechTone === "stern") return "angry";
  if (gesture === "warn") return "annoyed";
  if (gesture === "celebrate" || gesture === "reward") return "celebrate";
  if (gesture === "praise") return "praise_clap";
  if (gesture === "tease" || emotion === "tease" || emotion === "winking") {
    return "tease";
  }
  if (gesture === "pout" || pose === "pout" || emotion === "pout") {
    return "pout";
  }
  if (gesture === "shy" || pose === "shy" || emotion === "shy") {
    return "shy";
  }
  if (gesture === "observe" || pose === "side") {
    return "side";
  }
  if (gesture === "encourage" || gesture === "comfort" || pose === "encourage") {
    return "encourage";
  }
  if (pose === "close") {
    return emotion === "joy" ? "heart_hands" : "praise_clap";
  }
  if (gesture === "nod" && (emotion === "proud" || emotion === "happy")) {
    return "smile";
  }

  // Calm idle state: honor auto-idle choreographer when not actively speaking/reacting
  if (pose === "idle" && gesture === "idle") {
    if (autoIdlePose && !isSpeaking) return autoIdlePose;
    if (
      !isSpeaking &&
      (emotion === "happy" || emotion === "proud" || emotion === "joy")
    ) {
      return "smile";
    }
    return "idle";
  }

  return "idle";
}

/**
 * Checks whether the current browser can decode VP9 alpha WebM loops.
 */
export function supportsVp9AlphaWebm(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const video = document.createElement("video");
    const support = video.canPlayType('video/webm; codecs="vp9"');
    return support === "probably" || support === "maybe";
  } catch {
    return false;
  }
}
