"use client";

import { motion } from "framer-motion";
import {
  CheckCircle2,
  Flame,
  RotateCcw,
  Sparkles,
  Target,
  Trophy,
  Zap,
} from "lucide-react";
import {
  DAILY_QUEST_TARGETS,
  useSettingsStore,
} from "@/store/useSettingsStore";
import { AnimatedProgressBar } from "@/components/common/MotionPrimitives";

interface SessionRecapCardProps {
  badgeLabel: string;
  headline: string;
  subtitle: string;
  xpEarned: number;
  accuracyPercent: number;
  maxCombo: number;
  scoreDisplay?: string;
  isNewPersonalBest?: boolean;
  personalBestLabel?: string;
  primaryAction: {
    label: string;
    onClick: () => void;
  };
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
}

export function SessionRecapCard({
  badgeLabel,
  headline,
  subtitle,
  xpEarned,
  accuracyPercent,
  maxCombo,
  scoreDisplay,
  isNewPersonalBest = false,
  personalBestLabel,
  primaryAction,
  secondaryAction,
}: SessionRecapCardProps) {
  const { gamification, appearance } = useSettingsStore();
  const quests = gamification.dailyQuests;

  const questDoneCount =
    (quests.cardsReviewed >= DAILY_QUEST_TARGETS.cardsReviewed ? 1 : 0) +
    (quests.quizAnswered >= DAILY_QUEST_TARGETS.quizAnswered ? 1 : 0) +
    (quests.focusSessions >= DAILY_QUEST_TARGETS.focusSessions ? 1 : 0);

  return (
    <motion.section
      data-testid="session-recap-card"
      initial={
        appearance.reducedMotion ? { opacity: 1 } : { opacity: 0, y: 10, scale: 0.98 }
      }
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: appearance.reducedMotion ? 0 : 0.25 }}
      className="game-hud-card rounded-2xl border-2 border-[var(--highlight)]/50 bg-[var(--surface-panel)] p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--highlight)]/40 bg-[var(--accent-soft)] px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--highlight)]">
              <CheckCircle2 className="h-3 w-3" />
              <span>{badgeLabel}</span>
            </span>
            {isNewPersonalBest && (
              <span className="inline-flex items-center gap-1 rounded-md border border-[var(--status-warn)]/50 bg-[var(--status-warn-soft)] px-2.5 py-0.5 font-mono text-[10px] font-extrabold uppercase text-[var(--status-warn)]">
                <Trophy className="h-3 w-3" />
                <span>Rekor Pribadi Baru!</span>
              </span>
            )}
          </div>
          <h2 className="mt-2 text-xl font-black tracking-tight text-[var(--text-primary)] sm:text-2xl">
            {headline}
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {subtitle}
          </p>
        </div>

        {scoreDisplay && (
          <div className="rounded-2xl border border-[var(--highlight)]/40 bg-[var(--surface-bg)] px-4 py-2.5 text-right">
            <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
              Skor Sesi
            </div>
            <div className="font-mono text-2xl font-black text-[var(--highlight)]">
              {scoreDisplay}
            </div>
            {personalBestLabel && (
              <div className="font-mono text-[10px] text-[var(--text-muted)]">
                {personalBestLabel}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 4 Compact Dopamine Metrics */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-3">
          <div className="inline-flex items-center gap-1 font-mono text-[10px] uppercase text-[var(--text-muted)]">
            <Sparkles className="h-3 w-3 text-[var(--status-ok)]" />
            <span>XP Sesi</span>
          </div>
          <div className="mt-1 font-mono text-lg font-black text-[var(--status-ok)]">
            +{xpEarned}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-3">
          <div className="inline-flex items-center gap-1 font-mono text-[10px] uppercase text-[var(--text-muted)]">
            <Target className="h-3 w-3 text-[var(--highlight)]" />
            <span>Akurasi</span>
          </div>
          <div className="mt-1 font-mono text-lg font-black text-[var(--text-primary)]">
            {accuracyPercent}%
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-3">
          <div className="inline-flex items-center gap-1 font-mono text-[10px] uppercase text-[var(--text-muted)]">
            <Flame className="h-3 w-3 text-[var(--status-warn)]" />
            <span>Rekor Combo</span>
          </div>
          <div className="mt-1 font-mono text-lg font-black text-[var(--text-primary)]">
            ×{Math.max(1, maxCombo)}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-3">
          <div className="inline-flex items-center gap-1 font-mono text-[10px] uppercase text-[var(--text-muted)]">
            <Zap className="h-3 w-3 text-[var(--highlight)]" />
            <span>Misi Harian</span>
          </div>
          <div className="mt-1 font-mono text-lg font-black text-[var(--highlight)]">
            {questDoneCount}/3
          </div>
        </div>
      </div>

      {/* Mini Level Progress Strip */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2.5 space-y-1.5">
        <div className="flex items-center justify-between font-mono text-[10px] font-bold">
          <span className="text-[var(--text-secondary)]">
            Level {gamification.level} · {gamification.xp} XP total
          </span>
          <span className="text-[var(--highlight)]">
            {100 - (gamification.xp % 100)} XP lagi ke Lv.{gamification.level + 1}
          </span>
        </div>
        <AnimatedProgressBar
          percent={gamification.xp % 100}
          heightClass="h-1.5"
        />
      </div>

      {/* Zero Dead-End Next Action Buttons */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={primaryAction.onClick}
          className="game-btn-primary inline-flex flex-1 min-w-[180px] items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-black"
        >
          <RotateCcw className="h-4 w-4" />
          <span>{primaryAction.label}</span>
        </button>

        {secondaryAction && (
          <button
            type="button"
            onClick={secondaryAction.onClick}
            className="game-btn-surface inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-4 py-3 text-xs font-bold text-[var(--text-primary)] hover:border-[var(--highlight)]"
          >
            <span>{secondaryAction.label}</span>
          </button>
        )}
      </div>
    </motion.section>
  );
}
