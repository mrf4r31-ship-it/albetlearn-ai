"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Flame, Sparkles } from "lucide-react";
import { useSettingsStore } from "@/store/useSettingsStore";

/**
 * Triggers a clean, minimal Deep Navy / Cyan / White confetti burst.
 * Automatically skipped on SSR or when reducedMotion is enabled.
 */
export function triggerMinimalConfetti(options?: {
  originY?: number;
  particleCount?: number;
}): void {
  if (typeof window === "undefined") return;
  try {
    const reduced = useSettingsStore.getState().appearance.reducedMotion;
    if (reduced) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    void import("canvas-confetti")
      .then((mod) => {
        const confetti = mod.default;
        confetti({
          particleCount: options?.particleCount ?? 42,
          spread: 62,
          startVelocity: 32,
          ticks: 130,
          scalar: 0.85,
          origin: { y: options?.originY ?? 0.65 },
          colors: ["#2563EB", "#38BDF8", "#F1F5F9", "#60A5FA"],
          disableForReducedMotion: true,
        });
      })
      .catch(() => {
        // Non-critical visual enhancement
      });
  } catch {
    // Never throw from celebratory FX
  }
}

export interface XpFloaterEvent {
  id: number;
  amount: number;
  label?: string;
}

export type XpFloatItem = XpFloaterEvent;

/**
 * Subtle floating "+10 XP" text that rises and fades cleanly.
 * Supports either a single `event` or a stacked list of `items`.
 */
export function XpFloater({
  event,
  items,
  className = "",
}: {
  event?: XpFloaterEvent | null;
  items?: XpFloatItem[];
  className?: string;
}) {
  const reducedMotion = useSettingsStore((s) => s.appearance.reducedMotion);
  const list: XpFloaterEvent[] = items
    ? items
    : event
      ? [event]
      : [];

  return (
    <div
      aria-live="polite"
      className={`pointer-events-none absolute z-30 flex flex-col items-end gap-1 select-none ${className}`}
    >
      <AnimatePresence>
        {list.map((entry) => (
          <motion.div
            key={entry.id}
            initial={
              reducedMotion
                ? { opacity: 1, y: 0 }
                : { opacity: 0, y: 6, scale: 0.9 }
            }
            animate={
              reducedMotion
                ? { opacity: 1, y: 0 }
                : {
                    opacity: [0, 1, 1, 0],
                    y: [6, -12, -22, -30],
                    scale: [0.92, 1.05, 1, 0.96],
                  }
            }
            exit={{ opacity: 0 }}
            transition={{
              duration: reducedMotion ? 0.15 : 1.05,
              ease: "easeOut",
            }}
            className="inline-flex items-center gap-1 rounded-full border border-[#38bdf8]/50 bg-[#0c1730]/95 px-2.5 py-1 font-mono text-xs font-extrabold text-[#38bdf8] shadow-lg shadow-sky-950/40"
          >
            <Sparkles className="h-3 w-3" />
            <span>+{entry.amount} XP</span>
            {entry.label && (
              <span className="text-[10px] font-semibold text-[#f1f5f9]/80">
                · {entry.label}
              </span>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

/**
 * Elastic spring progress bar in Deep Navy / Cyan palette.
 */
export function AnimatedProgressBar({
  percent,
  color,
  colorClass = "bg-gradient-to-r from-[#2563eb] to-[#38bdf8]",
  heightClass = "h-2",
  shakeKey = 0,
}: {
  percent: number;
  color?: string;
  colorClass?: string;
  heightClass?: string;
  shakeKey?: number;
}) {
  const reducedMotion = useSettingsStore((s) => s.appearance.reducedMotion);
  const clamped = Math.max(0, Math.min(100, percent));

  return (
    <motion.div
      key={shakeKey > 0 ? `bar-shake-${shakeKey}` : "bar-steady"}
      animate={
        !reducedMotion && shakeKey > 0
          ? { x: [0, -6, 6, -4, 4, 0] }
          : { x: 0 }
      }
      transition={{ duration: 0.28, ease: "easeOut" }}
      className={`w-full overflow-hidden rounded-full bg-[var(--surface-elevated)] ${heightClass}`}
    >
      <motion.div
        initial={false}
        animate={{ width: `${clamped}%` }}
        transition={
          reducedMotion
            ? { duration: 0.05 }
            : { type: "spring", stiffness: 210, damping: 24, mass: 0.6 }
        }
        style={color ? { backgroundColor: color } : undefined}
        className={`h-full rounded-full ${color ? "" : colorClass}`}
      />
    </motion.div>
  );
}

/**
 * Compact SVG elastic progress ring for Daily Quests & Mastery displays.
 */
export function AnimatedProgressRing({
  percent,
  size = 44,
  strokeWidth = 4,
  label,
}: {
  percent: number;
  size?: number;
  strokeWidth?: number;
  label?: string;
}) {
  const reducedMotion = useSettingsStore((s) => s.appearance.reducedMotion);
  const clamped = Math.max(0, Math.min(100, percent));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--border-subtle)"
          strokeWidth={strokeWidth}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#38BDF8"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={false}
          animate={{ strokeDashoffset: dashOffset }}
          transition={
            reducedMotion
              ? { duration: 0.05 }
              : { type: "spring", stiffness: 180, damping: 22 }
          }
        />
      </svg>
      {label && (
        <span className="absolute font-mono text-[10px] font-extrabold text-[var(--text-primary)]">
          {label}
        </span>
      )}
    </div>
  );
}

/**
 * Clean cyan-glowing Combo Multiplier badge (x1 to x4) with subtle pulse on combo gain.
 */
export function ComboBadge({
  combo,
  className = "",
}: {
  combo: number;
  className?: string;
}) {
  const reducedMotion = useSettingsStore((s) => s.appearance.reducedMotion);
  const multiplier = combo >= 8 ? 4 : combo >= 5 ? 3 : combo >= 2 ? 2 : 1;

  if (combo < 2) return null;

  return (
    <motion.span
      key={combo}
      initial={reducedMotion ? { opacity: 1 } : { scale: 0.85, opacity: 0.7 }}
      animate={reducedMotion ? { opacity: 1 } : { scale: [1.14, 1], opacity: 1 }}
      transition={{ duration: 0.22, ease: "easeOut" }}
      data-testid="combo-badge"
      className={`inline-flex items-center gap-1 rounded-full border border-[#38bdf8]/60 bg-[#38bdf8]/15 px-2.5 py-0.5 font-mono text-[11px] font-extrabold text-[#38bdf8] shadow-[0_0_12px_rgba(56,189,248,0.28)] ${className}`}
    >
      <Flame className="h-3 w-3 shrink-0" />
      <span>
        {combo} Combo · {multiplier}× XP
      </span>
    </motion.span>
  );
}
