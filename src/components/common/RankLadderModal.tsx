"use client";

import { useEffect } from "react";
import {
  CheckCircle2,
  Flame,
  Lock,
  Shield,
  Sparkles,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import {
  RANK_TIERS,
  getPlayerRankProgress,
} from "@/lib/gamification/ranks";
import { RankBadge } from "@/components/common/RankBadge";

interface RankLadderModalProps {
  open: boolean;
  xp: number;
  level: number;
  streakDays: number;
  streakFreezes: number;
  earnedBadgesCount: number;
  onClose: () => void;
}

const RANK_XP_SOURCES = [
  { label: "Tryout CBT Lintas Modul (mandiri ≥60%)", xp: "+60 XP" },
  { label: "Taklukkan Boss Bab (mandiri)", xp: "+40–60 XP" },
  { label: "Selesaikan 3/3 Misi Harian (mandiri)", xp: "+50 XP" },
  { label: "1 Siklus Pomodoro Fokus penuh", xp: "+25 XP" },
  { label: "Lulus Feynman / Blurting (mandiri)", xp: "+15–20 XP" },
  { label: "Flashcard / Kuis Benar (tanpa AI)", xp: "+10 XP" },
];

export function RankLadderModal({
  open,
  xp,
  level,
  streakDays,
  streakFreezes,
  earnedBadgesCount,
  onClose,
}: RankLadderModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const progress = getPlayerRankProgress(xp);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Liga Rank Belajar AlbetLearn.ai"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
        onClick={onClose}
      />

      <div className="bento-card rpg-frame relative z-10 flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Trophy className="h-4 w-4 text-[var(--status-warn)]" aria-hidden="true" />
            <div>
              <div className="font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--status-warn)]">
                Sistem Rank Belajar
              </div>
              <h2 className="text-base font-bold tracking-tight text-[var(--text-primary)]">
                Tangga Liga (Iron → Mythic)
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela rank"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Strict Anti-AI-Assist Rank Rule Banner */}
          <div className="flex items-start gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2.5 text-xs">
            <Shield className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-ok)]" aria-hidden="true" />
            <div className="text-[var(--text-secondary)]">
              <strong className="text-[var(--text-primary)]">Aturan Rank Ketat:</strong>{" "}
              XP hanya bertambah dari jawaban mandiri. Bantuan AI (Makima, Tutor, Bedah Soal) ={" "}
              <strong className="text-[var(--status-warn)]">0 XP</strong> · Maks{" "}
              <span className="font-mono tabular-nums text-[var(--text-primary)]">450 XP/hari</span>.
            </div>
          </div>

          {/* Active Player Rank Hero (Clean 1-Level Surface, No Card Soup) */}
          <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center gap-4">
              <RankBadge
                tierId={progress.tier.id}
                division={progress.division}
                mythicStars={progress.mythicStars}
                size="lg"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="text-lg font-bold tracking-tight"
                    style={{ color: progress.tier.accentColor }}
                  >
                    {progress.fullLabel}
                  </span>
                  <span className="rounded-md bg-[var(--surface-panel)] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[var(--text-primary)]">
                    {progress.lp} / 100 LP
                  </span>
                  <span className="rounded-md bg-[var(--surface-panel)] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    Lv.{level}
                  </span>
                </div>
                <p className="mt-0.5 text-xs font-medium text-[var(--text-secondary)]">
                  Gelar: {progress.tier.indonesianTitle} · {progress.tier.perk}
                </p>

                <div className="mt-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-medium tabular-nums">
                    <span className="font-mono text-[var(--text-primary)]">
                      {xp.toLocaleString("id-ID")} XP total
                    </span>
                    <span className="font-mono text-[var(--text-muted)]">
                      +{progress.xpToNext.toLocaleString("id-ID")} XP →{" "}
                      <strong className="text-[var(--text-primary)]">
                        {progress.nextLabel}
                      </strong>
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--ring-track)]">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.max(4, progress.progressPct)}%`,
                        backgroundColor: progress.tier.accentColor,
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 border-t border-[var(--border-subtle)] pt-3 text-center">
              <div className="py-1">
                <div className="inline-flex items-center gap-1 font-mono text-sm font-bold tabular-nums text-[var(--status-warn)]">
                  <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{streakDays} hr</span>
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">Streak Aktif</div>
              </div>
              <div className="py-1">
                <div className="inline-flex items-center gap-1 font-mono text-sm font-bold tabular-nums text-[var(--highlight)]">
                  <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{streakFreezes}/2</span>
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">Perisai Streak</div>
              </div>
              <div className="py-1">
                <div className="inline-flex items-center gap-1 font-mono text-sm font-bold tabular-nums text-[var(--status-ok)]">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{earnedBadgesCount}</span>
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">Trofi Terbuka</div>
              </div>
            </div>
          </div>

          {/* 8-Tier Ladder */}
          <div className="space-y-2.5">
            <h3 className="font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Tangga Liga (8 Tier · Divisi III → II → I)
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {RANK_TIERS.map((tier) => {
                const isCurrent = tier.id === progress.tier.id;
                const isUnlocked = xp >= tier.minXp;
                const divInfo = tier.hasDivisions
                  ? `${tier.minXp.toLocaleString("id-ID")}+ XP`
                  : `★1+ (${tier.minXp.toLocaleString("id-ID")}+ XP)`;

                return (
                  <div
                    key={tier.id}
                    className={`flex items-center gap-2.5 rounded-xl border p-2.5 transition-colors ${
                      isCurrent
                        ? "border-[var(--accent-bg)] bg-[var(--accent-soft)]"
                        : isUnlocked
                        ? "border-[var(--border-subtle)] bg-[var(--surface-elevated)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-elevated)] opacity-60"
                    }`}
                  >
                    <RankBadge
                      tierId={tier.id}
                      division={isCurrent ? progress.division : tier.hasDivisions ? "I" : null}
                      mythicStars={isCurrent ? progress.mythicStars : tier.id === "mythic" ? 1 : 0}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                          {tier.name} · {tier.indonesianTitle}
                        </span>
                        {isCurrent ? (
                          <span className="shrink-0 font-mono text-[9px] font-bold text-[var(--highlight)]">
                            RANKMU
                          </span>
                        ) : isUnlocked ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--status-ok)]" aria-hidden="true" />
                        ) : (
                          <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                        )}
                      </div>
                      <p className="mt-0.5 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                        {divInfo}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* How to Rank Up Fast */}
          <div className="border-t border-[var(--border-subtle)] pt-4">
            <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <Zap className="h-3.5 w-3.5 text-[var(--highlight)]" aria-hidden="true" />
              <span>Cara Cepat Naik Rank</span>
            </div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {RANK_XP_SOURCES.map((src) => (
                <div
                  key={src.label}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface-elevated)] px-3 py-2 text-[11px]"
                >
                  <span className="text-[var(--text-secondary)]">{src.label}</span>
                  <span className="shrink-0 font-mono font-semibold tabular-nums text-[var(--highlight)]">
                    {src.xp}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
