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
  { label: "Selesaikan Tryout CBT Lintas Modul", xp: "+60 XP" },
  { label: "Taklukkan Boss Fight Modul", xp: "+50 XP" },
  { label: "Selesaikan 3/3 Misi Harian", xp: "+50 XP" },
  { label: "1 Siklus Pomodoro Fokus", xp: "+25 XP" },
  { label: "Tebus Soal di Klinik Salah", xp: "+15 XP" },
  { label: "Review Kartu Uji Jujur / Kuis Benar", xp: "+10 XP" },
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

      <div className="relative z-10 flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] shadow-2xl shadow-blue-950/60">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--surface-bg)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Trophy className="h-4 w-4 text-amber-400" />
            <div>
              <h2 className="text-sm font-extrabold tracking-tight text-[var(--text-primary)]">
                Sistem Rank Belajar (Iron → Mythic)
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Naikkan divisi & tier dengan belajar konsisten, Uji Jujur, dan Tryout CBT.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela rank"
            className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Active Player Rank Hero */}
          <div
            className="rounded-2xl border p-4 sm:p-5"
            style={{
              background: progress.tier.bgTint,
              borderColor: progress.tier.borderColor,
              boxShadow: progress.tier.glowShadow,
            }}
          >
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
                    className="text-xl font-black tracking-tight"
                    style={{ color: progress.tier.accentColor }}
                  >
                    {progress.fullLabel}
                  </span>
                  <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)]/80 px-2 py-0.5 font-mono text-[11px] font-bold text-[var(--text-primary)]">
                    {progress.lp} / 100 LP
                  </span>
                  <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)]/80 px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-secondary)]">
                    Lv.{level}
                  </span>
                </div>
                <p className="mt-0.5 text-xs font-semibold text-[var(--text-primary)]">
                  Gelar: {progress.tier.indonesianTitle}
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                  {progress.tier.perk}
                </p>

                <div className="mt-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold">
                    <span className="font-mono text-[var(--text-primary)]">
                      {xp.toLocaleString("id-ID")} XP total
                    </span>
                    <span className="font-mono text-[var(--text-secondary)]">
                      +{progress.xpToNext.toLocaleString("id-ID")} XP lagi →{" "}
                      <strong style={{ color: progress.tier.accentColor }}>
                        {progress.nextLabel}
                      </strong>
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-bg)]/90 ring-1 ring-white/10">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.max(4, progress.progressPct)}%`,
                        background: `linear-gradient(90deg, ${progress.tier.color}, ${progress.tier.accentColor})`,
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 border-t border-white/10 pt-3 text-center">
              <div className="rounded-xl bg-[var(--surface-bg)]/70 px-2 py-2">
                <div className="inline-flex items-center gap-1 font-mono text-sm font-black text-amber-400">
                  <Flame className="h-3.5 w-3.5" />
                  <span>{streakDays} hr</span>
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">Streak Aktif</div>
              </div>
              <div className="rounded-xl bg-[var(--surface-bg)]/70 px-2 py-2">
                <div className="inline-flex items-center gap-1 font-mono text-sm font-black text-sky-400">
                  <Shield className="h-3.5 w-3.5" />
                  <span>{streakFreezes}/2</span>
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">Perisai Streak</div>
              </div>
              <div className="rounded-xl bg-[var(--surface-bg)]/70 px-2 py-2">
                <div className="inline-flex items-center gap-1 font-mono text-sm font-black text-emerald-400">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{earnedBadgesCount}</span>
                </div>
                <div className="text-[10px] text-[var(--text-muted)]">Trofi Terbuka</div>
              </div>
            </div>
          </div>

          {/* 8-Tier Ladder */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Tangga Liga (8 Tier · Divisi III → II → I)
            </h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {RANK_TIERS.map((tier) => {
                const isCurrent = tier.id === progress.tier.id;
                const isUnlocked = xp >= tier.minXp;
                const divInfo = tier.hasDivisions
                  ? `III · II · I (${tier.minXp.toLocaleString("id-ID")}+ XP)`
                  : `★1, ★2, ★3... (${tier.minXp.toLocaleString("id-ID")}+ XP)`;

                return (
                  <div
                    key={tier.id}
                    className={`flex items-center gap-3 rounded-xl border p-3 transition-colors ${
                      isCurrent
                        ? "ring-1 ring-[var(--highlight)]/60"
                        : isUnlocked
                        ? "border-[var(--border-subtle)] bg-[var(--surface-bg)]"
                        : "border-[var(--border-subtle)]/60 bg-[var(--surface-bg)]/50 opacity-65"
                    }`}
                    style={
                      isCurrent
                        ? {
                            borderColor: tier.borderColor,
                            background: tier.bgTint,
                          }
                        : undefined
                    }
                  >
                    <RankBadge
                      tierId={tier.id}
                      division={isCurrent ? progress.division : tier.hasDivisions ? "I" : null}
                      mythicStars={isCurrent ? progress.mythicStars : tier.id === "mythic" ? 1 : 0}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="truncate text-xs font-extrabold"
                          style={{ color: isUnlocked ? tier.accentColor : "var(--text-secondary)" }}
                        >
                          {tier.name} · {tier.indonesianTitle}
                        </span>
                        {isCurrent ? (
                          <span className="shrink-0 rounded bg-[var(--accent-bg)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--accent-fg)]">
                            RANKMU
                          </span>
                        ) : isUnlocked ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                        ) : (
                          <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                        )}
                      </div>
                      <p className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                        {divInfo}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* How to Rank Up Fast */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
              <Zap className="h-3.5 w-3.5 text-[var(--highlight)]" />
              <span>Cara Cepat Naik Rank</span>
            </div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {RANK_XP_SOURCES.map((src) => (
                <div
                  key={src.label}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)]/70 bg-[var(--surface-panel)] px-2.5 py-1.5 text-[11px]"
                >
                  <span className="text-[var(--text-secondary)]">{src.label}</span>
                  <span className="shrink-0 font-mono font-bold text-[var(--highlight)]">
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
