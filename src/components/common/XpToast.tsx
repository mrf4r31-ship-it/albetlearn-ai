"use client";

import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ShieldAlert, Sparkles, Trophy } from "lucide-react";
import {
  playLevelUp,
  playQuestComplete,
} from "@/lib/audio/soundEngine";
import { triggerMinimalConfetti } from "@/components/common/MotionPrimitives";
import { RankBadge } from "@/components/common/RankBadge";
import { getTierById } from "@/lib/gamification/ranks";
import { useSettingsStore } from "@/store/useSettingsStore";

export function XpToast() {
  const lastXpEvent = useSettingsStore((s) => s.lastXpEvent);
  const clearLastXpEvent = useSettingsStore((s) => s.clearLastXpEvent);

  useEffect(() => {
    if (!lastXpEvent) return;
    if (lastXpEvent.rankedUpTo) {
      playLevelUp();
      triggerMinimalConfetti({ particleCount: 64, originY: 0.65 });
    } else if (lastXpEvent.questReward) {
      playQuestComplete();
      triggerMinimalConfetti({ particleCount: 48, originY: 0.72 });
    } else if (lastXpEvent.leveledUp) {
      playLevelUp();
      triggerMinimalConfetti({ particleCount: 42, originY: 0.72 });
    }
    const timer = window.setTimeout(
      () => {
        clearLastXpEvent();
      },
      lastXpEvent.rankedUpTo ? 4200 : 2800
    );
    return () => window.clearTimeout(timer);
  }, [lastXpEvent, clearLastXpEvent]);

  const rankMeta = lastXpEvent?.rankedUpTo
    ? getTierById(lastXpEvent.rankedUpTo.tierId)
    : null;

  return (
    <div
      aria-live="polite"
      className="no-print pointer-events-none fixed right-4 bottom-24 z-50 md:bottom-5"
    >
      <AnimatePresence>
        {lastXpEvent && (
          <motion.div
            key={lastXpEvent.id}
            initial={{ opacity: 0, y: 14, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.94 }}
            transition={{ duration: 0.22 }}
            data-testid="xp-toast"
            className="flex items-center gap-2.5 rounded-2xl border bg-[var(--surface-panel)] px-3.5 py-2.5 shadow-xl shadow-blue-950/45"
            style={
              lastXpEvent.blockedByAi || lastXpEvent.blockedByCap
                ? {
                    borderColor: "var(--status-warn)",
                  }
                : rankMeta
                  ? {
                      borderColor: rankMeta.borderColor,
                      boxShadow: rankMeta.glowShadow,
                    }
                  : {
                      borderColor: "var(--border-strong)",
                    }
            }
          >
            {lastXpEvent.blockedByAi || lastXpEvent.blockedByCap ? (
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--status-warn-soft)] text-[var(--status-warn)]">
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            ) : lastXpEvent.rankedUpTo ? (
              <RankBadge
                tierId={lastXpEvent.rankedUpTo.tierId}
                division={lastXpEvent.rankedUpTo.division}
                mythicStars={lastXpEvent.rankedUpTo.mythicStars}
                size="sm"
              />
            ) : (
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent-bg)] text-[var(--accent-fg)]">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            )}
            <div className="leading-tight">
              {lastXpEvent.blockedByAi || lastXpEvent.blockedByCap ? (
                <>
                  <div className="font-mono text-xs font-extrabold text-[var(--status-warn)]">
                    0 XP · Sistem Rank Ketat
                  </div>
                  <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                    {lastXpEvent.reason}
                  </div>
                </>
              ) : lastXpEvent.rankedUpTo && rankMeta ? (
                <>
                  <div
                    className="flex items-center gap-1 font-mono text-[11px] font-black uppercase tracking-wider"
                    style={{ color: rankMeta.accentColor }}
                  >
                    <Trophy className="h-3 w-3" />
                    <span>RANK UP · {lastXpEvent.rankedUpTo.fullLabel}!</span>
                  </div>
                  <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                    +{lastXpEvent.amount} XP · {lastXpEvent.reason}
                  </div>
                </>
              ) : (
                <>
                  <div className="font-mono text-xs font-extrabold text-[var(--highlight)]">
                    +{lastXpEvent.amount} XP
                  </div>
                  <div className="text-[11px] font-medium text-[var(--text-secondary)]">
                    {lastXpEvent.reason}
                  </div>
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
