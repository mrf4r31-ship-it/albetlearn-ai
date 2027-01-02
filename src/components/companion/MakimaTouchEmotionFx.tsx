"use client";

import { AnimatePresence, motion } from "framer-motion";
import type {
  EmotionType,
  GestureType,
  SpeechTone,
} from "@/lib/companion/makimaPersona";
import type { VisualPoseId } from "@/lib/companion/manifest";
import type { MakimaBodyZone } from "@/lib/companion/bodyZones";

export interface ActiveTouchFx {
  id: number;
  zone: MakimaBodyZone;
  xPct: number;
  yPct: number;
  accentHex: string;
}

interface MakimaTouchEmotionFxProps {
  touchFx: ActiveTouchFx | null;
  visualPose: VisualPoseId;
  emotion: EmotionType;
  gesture: GestureType;
  speechTone: SpeechTone;
  angerStage?: 0 | 1 | 2 | 3;
  enabled: boolean;
  reducedMotion: boolean;
  /** Compact scale for floating corner companion vs full-scale AI Studio */
  compact?: boolean;
  testIdPrefix?: string;
}

const BURST_ANGLES = [-135, -90, -45, -165, -15, 25] as const;

type EmotionFxMood =
  | "angry_fury"
  | "pout_anger"
  | "flustered_sweat"
  | "shocked_bolt"
  | "cute_kawaii"
  | "shy_heart"
  | "smug_glint"
  | "tease_spark"
  | "celebrate_gold"
  | "think_dots"
  | "sleepy_zzz"
  | "none";

function resolveEmotionFxMood(
  visualPose: VisualPoseId,
  emotion: EmotionType,
  gesture: GestureType,
  speechTone: SpeechTone,
  angerStage: 0 | 1 | 2 | 3 = 0
): EmotionFxMood {
  if (angerStage >= 3 || visualPose === "angry" || emotion === "angry") {
    return "angry_fury";
  }
  if (angerStage === 2) {
    return "pout_anger";
  }
  if (
    visualPose === "shocked" ||
    visualPose === "startle" ||
    gesture === "startle"
  ) {
    return "shocked_bolt";
  }
  if (visualPose === "flustered") return "flustered_sweat";
  if (
    visualPose === "annoyed" ||
    visualPose === "pout" ||
    gesture === "pout" ||
    gesture === "warn" ||
    emotion === "pout"
  ) {
    return "pout_anger";
  }
  if (
    visualPose === "cute_peace" ||
    visualPose === "cute_cheek" ||
    visualPose === "heart_hands"
  ) {
    return "cute_kawaii";
  }
  if (visualPose === "smug") return "smug_glint";
  if (
    visualPose === "shy" ||
    gesture === "shy" ||
    emotion === "shy" ||
    speechTone === "affectionate"
  ) {
    return "shy_heart";
  }
  if (
    visualPose === "celebrate" ||
    visualPose === "praise_clap" ||
    gesture === "celebrate" ||
    gesture === "reward" ||
    gesture === "praise" ||
    emotion === "proud" ||
    emotion === "joy"
  ) {
    return "celebrate_gold";
  }
  if (
    visualPose === "tease" ||
    visualPose === "idle_lip" ||
    gesture === "tease" ||
    emotion === "tease" ||
    emotion === "winking"
  ) {
    return "tease_spark";
  }
  if (visualPose === "think" || gesture === "think") return "think_dots";
  if (visualPose === "sleepy") return "sleepy_zzz";
  return "none";
}

function getParticleShapeForZone(zone: MakimaBodyZone): "heart" | "star" | "wind" | "warn" {
  if (zone === "head_top" || zone === "face_cheek" || zone === "ear_neck") {
    return "heart";
  }
  if (zone === "hair") return "wind";
  if (zone === "chest" || zone === "waist_hand") return "warn";
  return "star";
}

export function MakimaTouchEmotionFx({
  touchFx,
  visualPose,
  emotion,
  gesture,
  speechTone,
  angerStage = 0,
  enabled,
  reducedMotion,
  compact = false,
  testIdPrefix = "makima",
}: MakimaTouchEmotionFxProps) {
  const mood = resolveEmotionFxMood(
    visualPose,
    emotion,
    gesture,
    speechTone,
    angerStage
  );
  const scale = compact ? 0.78 : 1;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-30 overflow-visible"
    >
      {/* 1. TEXTLESS LOCALIZED TOUCH RIPPLE GLOW (opacity ~0.18, fades in 300ms — ZERO text badges!) */}
      <AnimatePresence>
        {touchFx && !reducedMotion && (
          <div
            key={touchFx.id}
            style={{
              left: `${touchFx.xPct}%`,
              top: `${touchFx.yPct}%`,
            }}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
          >
            <motion.span
              data-testid={`${testIdPrefix}-touch-ripple-ring`}
              initial={{ opacity: 0.24, scale: 0.25 }}
              animate={{ opacity: 0, scale: compact ? 1.85 : 2.2 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
              style={{
                borderColor: `${touchFx.accentHex}99`,
                backgroundColor: `${touchFx.accentHex}2e`,
                boxShadow: `0 0 14px ${touchFx.accentHex}44`,
              }}
              className="absolute left-1/2 top-1/2 h-10 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full border"
            />

            {BURST_ANGLES.slice(0, 4).map((deg, idx) => {
              const rad = (deg * Math.PI) / 180;
              const dist = (compact ? 20 : 32) + (idx % 2) * 10;
              const tx = Math.cos(rad) * dist;
              const ty = Math.sin(rad) * dist - 6;
              const shape = getParticleShapeForZone(touchFx.zone);
              if (shape === "warn") return null;

              return (
                <motion.span
                  key={idx}
                  initial={{ opacity: 0, x: 0, y: 0, scale: 0.45 }}
                  animate={{
                    opacity: [0, 0.72, 0],
                    x: tx,
                    y: ty,
                    scale: [0.5, 1.0 * scale, 0.65],
                  }}
                  transition={{
                    duration: 0.46 + (idx % 2) * 0.08,
                    ease: "easeOut",
                  }}
                  style={{ color: touchFx.accentHex }}
                  className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 select-none"
                >
                  {shape === "heart" ? (
                    <svg
                      width={11 * scale}
                      height={11 * scale}
                      viewBox="0 0 24 24"
                      fill="currentColor"
                    >
                      <path d="M12 21s-7.5-4.8-9.5-9.2C1 8.5 3.3 5 6.8 5c2 0 3.7 1.1 5.2 2.8C13.5 6.1 15.2 5 17.2 5 20.7 5 23 8.5 21.5 11.8 19.5 16.2 12 21 12 21z" />
                    </svg>
                  ) : shape === "wind" ? (
                    <svg
                      width={12 * scale}
                      height={12 * scale}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                    >
                      <path d="M4 14c4-5 10-5 15-1" />
                    </svg>
                  ) : (
                    <svg
                      width={10 * scale}
                      height={10 * scale}
                      viewBox="0 0 24 24"
                      fill="currentColor"
                    >
                      <path d="M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6L12 2z" />
                    </svg>
                  )}
                </motion.span>
              );
            })}
          </div>
        )}
      </AnimatePresence>

      {/* 2. EXPRESSIVE ANIME EMOTION AURA EFFECTS (keyed unmount prevents Framer Motion AnimatePresence from leaking repeat:Infinity child loops) */}
      {enabled && !reducedMotion && mood !== "none" && (
        <div key={`fx-wrap-${mood}`} className="pointer-events-none absolute inset-0">
          {/* ANGRY: Makima Cold Fury — pulsing crimson anger cross + dark menace aura */}
          {mood === "angry_fury" && (
            <motion.div
              key="fx-angry-fury"
              data-testid={`${testIdPrefix}-emotion-fx`}
              data-emotion-fx="angry_fury"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.2 }}
              className="pointer-events-none absolute inset-0"
            >
              <motion.div
                animate={{ opacity: [0.18, 0.38, 0.18] }}
                transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
                className="absolute inset-x-4 top-6 bottom-12 rounded-full bg-[radial-gradient(circle_at_50%_30%,rgba(239,68,68,0.42),transparent_68%)] blur-xl"
              />
              {/* Pulsing Crimson Anime Fury Vein Mark */}
              <motion.svg
                width={28 * scale}
                height={28 * scale}
                viewBox="0 0 32 32"
                fill="none"
                stroke="#EF4444"
                strokeWidth="3.5"
                strokeLinecap="round"
                style={{ right: "21%", top: "12%" }}
                animate={{ scale: [0.9, 1.24, 0.92], rotate: [-5, 5, -5] }}
                transition={{ duration: 0.55, repeat: Infinity, ease: "easeInOut" }}
                className="absolute drop-shadow-[0_0_12px_rgba(239,68,68,0.9)]"
              >
                <path d="M13 5c0 4-3 7-7 7" />
                <path d="M19 5c0 4 3 7 7 7" />
                <path d="M13 27c0-4-3-7-7-7" />
                <path d="M19 27c0-4 3-7 7-7" />
              </motion.svg>
              {/* Dark Menacing Anime Dread Lines */}
              {[
                { left: "18%", top: "16%" },
                { left: "22%", top: "24%" },
                { left: "78%", top: "22%" },
              ].map((line, i) => (
                <motion.span
                  key={i}
                  style={{ left: line.left, top: line.top }}
                  animate={{ opacity: [0.25, 0.85, 0.25], y: [0, -6, 0] }}
                  transition={{ duration: 1.1, repeat: Infinity, delay: i * 0.25 }}
                  className="absolute h-7 w-0.5 rounded-full bg-gradient-to-b from-rose-500 to-transparent"
                />
              ))}
            </motion.div>
          )}

          {/* FLUSTERED: Anime Sweat Drop + Intense Blush Hearts */}
          {mood === "flustered_sweat" && (
            <motion.div
              key="fx-flustered"
              data-testid={`${testIdPrefix}-emotion-fx`}
              data-emotion-fx="flustered_sweat"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pointer-events-none absolute inset-0"
            >
              {/* Crisp Anime Sweat Drop sliding at temple */}
              <motion.svg
                width={18 * scale}
                height={24 * scale}
                viewBox="0 0 20 28"
                style={{ right: "26%", top: "16%" }}
                animate={{ y: [0, 10, 0], opacity: [0.3, 0.95, 0.3] }}
                transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
                className="absolute drop-shadow-[0_0_8px_rgba(56,189,248,0.8)]"
              >
                <path
                  d="M10 2C10 2 3 12 3 18a7 7 0 0 0 14 0C17 12 10 2 10 2z"
                  fill="#7DD3FC"
                  stroke="#E0F2FE"
                  strokeWidth="1.5"
                />
              </motion.svg>
              {[
                { left: "24%", top: "22%", delay: 0, size: 13 },
                { left: "72%", top: "26%", delay: 0.4, size: 11 },
              ].map((h, i) => (
                <motion.svg
                  key={i}
                  width={h.size * scale}
                  height={h.size * scale}
                  viewBox="0 0 24 24"
                  fill="#FB7185"
                  style={{ left: h.left, top: h.top }}
                  animate={{ y: [6, -16], opacity: [0, 0.95, 0], scale: [0.6, 1.15, 0.8] }}
                  transition={{ duration: 1.6, repeat: Infinity, delay: h.delay }}
                  className="absolute drop-shadow-[0_0_8px_rgba(251,113,133,0.7)]"
                >
                  <path d="M12 21s-7.5-4.8-9.5-9.2C1 8.5 3.3 5 6.8 5c2 0 3.7 1.1 5.2 2.8C13.5 6.1 15.2 5 17.2 5 20.7 5 23 8.5 21.5 11.8 19.5 16.2 12 21 12 21z" />
                </motion.svg>
              ))}
            </motion.div>
          )}

          {/* CUTE KAWAII (cute_peace / cute_cheek / heart_hands): Floating Pastel Hearts + Kawaii Stars */}
          {mood === "cute_kawaii" && (
            <motion.div
              key="fx-cute-kawaii"
              data-testid={`${testIdPrefix}-emotion-fx`}
              data-emotion-fx="cute_kawaii"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pointer-events-none absolute inset-0"
            >
              {[
                { left: "22%", top: "20%", delay: 0, kind: "heart", color: "#FB7185" },
                { left: "75%", top: "17%", delay: 0.35, kind: "star", color: "#FBBF24" },
                { left: "28%", top: "34%", delay: 0.7, kind: "star", color: "#F472B6" },
                { left: "71%", top: "30%", delay: 1.0, kind: "heart", color: "#FDA4AF" },
              ].map((p, i) => (
                <motion.svg
                  key={i}
                  width={15 * scale}
                  height={15 * scale}
                  viewBox="0 0 24 24"
                  fill={p.color}
                  style={{ left: p.left, top: p.top }}
                  animate={{
                    y: [6, -18],
                    opacity: [0, 1, 0],
                    scale: [0.55, 1.2, 0.75],
                    rotate: [0, i % 2 === 0 ? 18 : -18],
                  }}
                  transition={{ duration: 1.85, repeat: Infinity, delay: p.delay }}
                  className="absolute drop-shadow-[0_0_8px_rgba(251,113,133,0.65)]"
                >
                  {p.kind === "heart" ? (
                    <path d="M12 21s-7.5-4.8-9.5-9.2C1 8.5 3.3 5 6.8 5c2 0 3.7 1.1 5.2 2.8C13.5 6.1 15.2 5 17.2 5 20.7 5 23 8.5 21.5 11.8 19.5 16.2 12 21 12 21z" />
                  ) : (
                    <path d="M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6L12 2z" />
                  )}
                </motion.svg>
              ))}
            </motion.div>
          )}

          {/* SHY / AFFECTIONATE / HEADPAT */}
          {mood === "shy_heart" && (
            <motion.div
              key="fx-shy-heart"
              data-testid={`${testIdPrefix}-emotion-fx`}
              data-emotion-fx="shy_heart"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pointer-events-none absolute inset-0"
            >
              {[
                { left: "26%", top: "24%", delay: 0, size: 14 },
                { left: "73%", top: "20%", delay: 0.45, size: 12 },
                { left: "66%", top: "13%", delay: 0.9, size: 10 },
              ].map((h, i) => (
                <motion.svg
                  key={i}
                  width={h.size * scale}
                  height={h.size * scale}
                  viewBox="0 0 24 24"
                  fill="#FB7185"
                  style={{ left: h.left, top: h.top }}
                  animate={{
                    y: [6, -18],
                    opacity: [0, 0.95, 0],
                    scale: [0.65, 1.15, 0.85],
                    x: [0, i % 2 === 0 ? -5 : 5, 0],
                  }}
                  transition={{
                    duration: 1.9,
                    repeat: Infinity,
                    delay: h.delay,
                    ease: "easeOut",
                  }}
                  className="absolute drop-shadow-[0_0_8px_rgba(251,113,133,0.65)]"
                >
                  <path d="M12 21s-7.5-4.8-9.5-9.2C1 8.5 3.3 5 6.8 5c2 0 3.7 1.1 5.2 2.8C13.5 6.1 15.2 5 17.2 5 20.7 5 23 8.5 21.5 11.8 19.5 16.2 12 21 12 21z" />
                </motion.svg>
              ))}
            </motion.div>
          )}

          {/* POUT / ANNOYED */}
          {mood === "pout_anger" && (
            <motion.div
              key="fx-pout-anger"
              data-testid={`${testIdPrefix}-emotion-fx`}
              data-emotion-fx="pout_anger"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pointer-events-none absolute inset-0"
            >
              <motion.svg
                width={24 * scale}
                height={24 * scale}
                viewBox="0 0 32 32"
                fill="none"
                stroke="#FB7185"
                strokeWidth="3.2"
                strokeLinecap="round"
                style={{ right: "24%", top: "14%" }}
                animate={{ scale: [0.88, 1.16, 0.92], rotate: [-4, 4, -4] }}
                transition={{ duration: 0.75, repeat: Infinity, ease: "easeInOut" }}
                className="absolute drop-shadow-[0_0_8px_rgba(251,113,133,0.75)]"
              >
                <path d="M13 5c0 4-3 7-7 7" />
                <path d="M19 5c0 4 3 7 7 7" />
                <path d="M13 27c0-4-3-7-7-7" />
                <path d="M19 27c0-4 3-7 7-7" />
              </motion.svg>
              {[
                { left: "22%", top: "24%", delay: 0 },
                { left: "74%", top: "27%", delay: 0.5 },
              ].map((s, idx) => (
                <motion.svg
                  key={idx}
                  width={22 * scale}
                  height={18 * scale}
                  viewBox="0 0 24 20"
                  fill="none"
                  stroke="#C4B5FD"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  style={{ left: s.left, top: s.top }}
                  animate={{ opacity: [0, 0.88, 0], y: [4, -14], scale: [0.7, 1.15] }}
                  transition={{ duration: 1.45, repeat: Infinity, delay: s.delay }}
                  className="absolute"
                >
                  <path d="M4 13c2-4 6-4 8-1 2-3 6-3 8 1" />
                </motion.svg>
              ))}
            </motion.div>
          )}

          {/* SHOCKED / STARTLE: Electric Amber Shock Lines + !? */}
          {mood === "shocked_bolt" && (
            <motion.div
              key="fx-shocked"
              data-testid={`${testIdPrefix}-emotion-fx`}
              data-emotion-fx="shocked_bolt"
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              className="pointer-events-none absolute inset-0"
            >
              <motion.svg
                width={56 * scale}
                height={28 * scale}
                viewBox="0 0 60 30"
                fill="none"
                stroke="#FBBF24"
                strokeWidth="3.2"
                strokeLinecap="round"
                style={{ left: "50%", top: "5%" }}
                animate={{ scale: [0.85, 1.18, 0.95] }}
                transition={{ duration: 0.45, repeat: Infinity }}
                className="absolute -translate-x-1/2 drop-shadow-[0_0_10px_rgba(251,191,36,0.8)]"
              >
                <path d="M14 24L8 8" />
                <path d="M30 22V4" />
                <path d="M46 24L52 8" />
              </motion.svg>
              <motion.span
                style={{ right: "22%", top: "14%" }}
                animate={{ scale: [0.8, 1.2, 0.95], rotate: [-6, 8, -4] }}
                transition={{ duration: 0.6, repeat: Infinity }}
                className="absolute font-mono text-base font-black text-amber-300 drop-shadow-[0_0_8px_rgba(251,191,36,0.85)]"
              >
                !?
              </motion.span>
            </motion.div>
          )}

          {/* SMUG: Confident Golden Glint */}
          {mood === "smug_glint" && (
            <motion.div
              key="fx-smug"
              data-testid={`${testIdPrefix}-emotion-fx`}
              data-emotion-fx="smug_glint"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pointer-events-none absolute inset-0"
            >
              <motion.svg
                width={20 * scale}
                height={20 * scale}
                viewBox="0 0 24 24"
                fill="#FBBF24"
                style={{ right: "25%", top: "18%" }}
                animate={{ scale: [0.4, 1.3, 0.4], rotate: [0, 45, 90], opacity: [0.3, 1, 0.3] }}
                transition={{ duration: 1.5, repeat: Infinity }}
                className="absolute drop-shadow-[0_0_10px_rgba(251,191,36,0.85)]"
              >
                <path d="M12 1l2.8 8.2L23 12l-8.2 2.8L12 23l-2.8-8.2L1 12l8.2-2.8L12 1z" />
              </motion.svg>
            </motion.div>
          )}

          {/* TEASE / IDLE_LIP */}
          {mood === "tease_spark" && (
            <motion.div
              key="fx-tease-spark"
              data-testid={`${testIdPrefix}-emotion-fx`}
              data-emotion-fx="tease_spark"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pointer-events-none absolute inset-0"
            >
              <motion.span
                style={{ right: "23%", top: "17%" }}
                animate={{ y: [4, -14], opacity: [0, 0.95, 0], rotate: [-8, 12] }}
                transition={{ duration: 1.8, repeat: Infinity, ease: "easeOut" }}
                className="absolute font-bold text-[var(--highlight)] drop-shadow-[0_0_8px_rgba(56,189,248,0.7)]"
              >
                ♪
              </motion.span>
              {[
                { left: "24%", top: "20%", delay: 0.2, color: "#FBBF24" },
                { left: "75%", top: "29%", delay: 0.7, color: "#38BDF8" },
              ].map((sp, i) => (
                <motion.svg
                  key={i}
                  width={13 * scale}
                  height={13 * scale}
                  viewBox="0 0 24 24"
                  fill={sp.color}
                  style={{ left: sp.left, top: sp.top }}
                  animate={{ scale: [0.3, 1.15, 0.3], opacity: [0, 0.95, 0], rotate: [0, 45, 90] }}
                  transition={{ duration: 1.5, repeat: Infinity, delay: sp.delay }}
                  className="absolute"
                >
                  <path d="M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6L12 2z" />
                </motion.svg>
              ))}
            </motion.div>
          )}

          {/* CELEBRATE / PRAISE */}
          {mood === "celebrate_gold" && (
            <motion.div
              key="fx-celebrate-gold"
              data-testid={`${testIdPrefix}-emotion-fx`}
              data-emotion-fx="celebrate_gold"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pointer-events-none absolute inset-0"
            >
              {[
                { left: "22%", top: "18%", delay: 0, color: "#FBBF24", size: 15 },
                { left: "76%", top: "16%", delay: 0.35, color: "#38BDF8", size: 13 },
                { left: "28%", top: "36%", delay: 0.7, color: "#38BDF8", size: 11 },
                { left: "72%", top: "34%", delay: 1.0, color: "#FBBF24", size: 14 },
              ].map((s, i) => (
                <motion.svg
                  key={i}
                  width={s.size * scale}
                  height={s.size * scale}
                  viewBox="0 0 24 24"
                  fill={s.color}
                  style={{ left: s.left, top: s.top }}
                  animate={{ scale: [0.3, 1.25, 0.3], opacity: [0, 1, 0], y: [4, -12, 4], rotate: [0, 60, 120] }}
                  transition={{ duration: 1.6, repeat: Infinity, delay: s.delay }}
                  className="absolute drop-shadow-[0_0_8px_rgba(251,191,36,0.55)]"
                >
                  <path d="M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6L12 2z" />
                </motion.svg>
              ))}
            </motion.div>
          )}

          {/* THINK */}
          {mood === "think_dots" && (
            <motion.div
              key="fx-think"
              data-testid={`${testIdPrefix}-emotion-fx`}
              data-emotion-fx="think_dots"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              style={{ right: "20%", top: "14%" }}
              className="pointer-events-none absolute flex items-center gap-1 rounded-full border border-[var(--highlight)]/45 bg-[var(--surface-bg)]/80 px-2 py-0.5 font-mono text-xs font-black text-[var(--highlight)]"
            >
              {[0, 1, 2].map((d) => (
                <motion.span
                  key={d}
                  animate={{ opacity: [0.25, 1, 0.25], y: [0, -2, 0] }}
                  transition={{ duration: 1.0, repeat: Infinity, delay: d * 0.2 }}
                >
                  •
                </motion.span>
              ))}
            </motion.div>
          )}

          {/* SLEEPY */}
          {mood === "sleepy_zzz" && (
            <motion.div
              key="fx-sleepy"
              data-testid={`${testIdPrefix}-emotion-fx`}
              data-emotion-fx="sleepy_zzz"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pointer-events-none absolute inset-0"
            >
              {[
                { char: "z", delay: 0, size: "text-xs" },
                { char: "Z", delay: 0.75, size: "text-sm" },
              ].map((item, i) => (
                <motion.span
                  key={i}
                  style={{ right: "22%", top: "16%" }}
                  animate={{ y: [0, -20], x: [0, 8], opacity: [0, 0.85, 0] }}
                  transition={{ duration: 2.2, repeat: Infinity, delay: item.delay }}
                  className={`absolute font-mono font-bold text-slate-300 ${item.size}`}
                >
                  {item.char}
                </motion.span>
              ))}
            </motion.div>
          )}
        </div>
      )}
    </div>
  );
}
