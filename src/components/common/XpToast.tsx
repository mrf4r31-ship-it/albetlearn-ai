"use client";

import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Sparkles } from "lucide-react";
import {
  playLevelUp,
  playQuestComplete,
} from "@/lib/audio/soundEngine";
import { triggerMinimalConfetti } from "@/components/common/MotionPrimitives";
import { useSettingsStore } from "@/store/useSettingsStore";

export function XpToast() {
  const lastXpEvent = useSettingsStore((s) => s.lastXpEvent);
  const clearLastXpEvent = useSettingsStore((s) => s.clearLastXpEvent);

  useEffect(() => {
    if (!lastXpEvent) return;
    if (lastXpEvent.questReward) {
      playQuestComplete();
      triggerMinimalConfetti({ particleCount: 48, originY: 0.72 });
    } else if (lastXpEvent.leveledUp) {
      playLevelUp();
      triggerMinimalConfetti({ particleCount: 42, originY: 0.72 });
    }
    const timer = window.setTimeout(() => {
      clearLastXpEvent();
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [lastXpEvent, clearLastXpEvent]);

  return (
    <div
      aria-live="polite"
      className="no-print pointer-events-none fixed right-4 bottom-24 z-50 md:bottom-5"
    >
      <AnimatePresence>
        {lastXpEvent && (
          <motion.div
            key={lastXpEvent.id}
            initial={{ opacity: 0, y: 12, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.94 }}
            transition={{ duration: 0.2 }}
            data-testid="xp-toast"
            className="flex items-center gap-2 rounded-2xl border border-[var(--highlight)]/60 bg-[var(--surface-panel)] px-3.5 py-2.5 shadow-xl shadow-blue-950/35"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent-bg)] text-[var(--accent-fg)]">
              <Sparkles className="h-3.5 w-3.5" />
            </span>
            <div className="leading-tight">
              <div className="font-mono text-xs font-extrabold text-[var(--highlight)]">
                +{lastXpEvent.amount} XP
              </div>
              <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                {lastXpEvent.reason}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
