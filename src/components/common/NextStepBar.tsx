"use client";

import { ArrowRight, Clock, Sparkles } from "lucide-react";
import { playTick } from "@/lib/audio/soundEngine";

export interface NextStepBarProps {
  /** Short context label, e.g. "Langkah Berikutnya" */
  eyebrow?: string;
  /** Concise recommendation text explaining why */
  description: string;
  /** Primary button label */
  actionLabel: string;
  /** Estimated duration tag, e.g. "~2 mnt" */
  estimate: string;
  onAction: () => void;
  /** Optional secondary quick action */
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
  accent?: "blue" | "amber" | "emerald";
  testId?: string;
}

/**
 * Compact Guided Next-Step Action Bar shown across core study modes so learners
 * always have one clear, low-friction next action with a time estimate.
 */
export function NextStepBar({
  eyebrow = "Langkah Berikutnya",
  description,
  actionLabel,
  estimate,
  onAction,
  secondaryLabel,
  onSecondaryAction,
  accent = "blue",
  testId = "next-step-bar",
}: NextStepBarProps) {
  const accentBorder =
    accent === "amber"
      ? "border-amber-400/40"
      : accent === "emerald"
      ? "border-emerald-400/40"
      : "border-[var(--highlight)]/35";

  const accentText =
    accent === "amber"
      ? "text-amber-300"
      : accent === "emerald"
      ? "text-emerald-300"
      : "text-[var(--highlight)]";

  const btnClass =
    accent === "amber"
      ? "game-btn-amber"
      : accent === "emerald"
      ? "bg-emerald-600 text-white hover:bg-emerald-500"
      : "game-btn-primary";

  return (
    <div
      data-testid={testId}
      className={`no-print flex flex-col gap-3 rounded-2xl border ${accentBorder} bg-[var(--surface-panel)]/95 px-4 py-3 sm:flex-row sm:items-center sm:justify-between`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <div
          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-bg)] ${accentText}`}
        >
          <Sparkles className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`font-mono text-[10px] font-bold uppercase tracking-wider ${accentText}`}
            >
              {eyebrow}
            </span>
            <span className="inline-flex items-center gap-1 rounded-md bg-[var(--surface-bg)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
              <Clock className="h-2.5 w-2.5" />
              {estimate}
            </span>
          </div>
          <p className="mt-0.5 text-xs leading-snug text-[var(--text-secondary)]">
            {description}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {secondaryLabel && onSecondaryAction && (
          <button
            type="button"
            onClick={() => {
              playTick();
              onSecondaryAction();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--highlight)]"
          >
            <span>{secondaryLabel}</span>
          </button>
        )}
        <button
          type="button"
          data-testid={`${testId}-action`}
          onClick={() => {
            playTick();
            onAction();
          }}
          className={`${btnClass} inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition-opacity`}
        >
          <span>{actionLabel}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
