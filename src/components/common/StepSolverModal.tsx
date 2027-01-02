"use client";

import { useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Lightbulb,
  Loader2,
  RotateCcw,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import type { StepSolverResult } from "@/app/api/ai/solve-steps/route";
import { RichContent } from "@/components/common/RichContent";
import { playCorrect, playTick } from "@/lib/audio/soundEngine";
import { markAiAssistanceUsed } from "@/lib/gamification/xpIntegrity";
import { useSettingsStore } from "@/store/useSettingsStore";

interface StepSolverModalProps {
  open: boolean;
  onClose: () => void;
  moduleTitle?: string;
  subjectDomain?: string;
  initialProblem?: string;
}

export function StepSolverModal({
  open,
  onClose,
  moduleTitle,
  subjectDomain,
  initialProblem = "",
}: StepSolverModalProps) {
  const language = useSettingsStore((s) => s.extraction.language);
  const [problemText, setProblemText] = useState(initialProblem);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [solution, setSolution] = useState<StepSolverResult | null>(null);
  const [engineLabel, setEngineLabel] = useState<string | null>(null);

  const [stepIdx, setStepIdx] = useState(0);
  const [showHint, setShowHint] = useState(false);
  const [attemptText, setAttemptText] = useState("");
  const [stepRevealed, setStepRevealed] = useState(false);
  const [completed, setCompleted] = useState(false);

  if (!open) return null;

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (problemText.trim().length < 6 || loading) return;
    playTick();
    setLoading(true);
    setError(null);
    setSolution(null);
    setStepIdx(0);
    setShowHint(false);
    setAttemptText("");
    setStepRevealed(false);
    setCompleted(false);

    try {
      const res = await fetch("/api/ai/solve-steps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          problemText: problemText.trim(),
          moduleTitle,
          subjectDomain,
          language,
        }),
      });
      const data = (await res.json()) as {
        solution?: StepSolverResult;
        meta?: { engineLabel?: string };
        error?: string;
      };
      if (!res.ok || !data.solution) {
        throw new Error(data.error || "Gagal membedah soal.");
      }
      setSolution(data.solution);
      setEngineLabel(data.meta?.engineLabel ?? "Tutor AI");
      markAiAssistanceUsed("step_solver");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal membedah soal saat ini."
      );
    } finally {
      setLoading(false);
    }
  };

  const currentStep = solution?.steps[stepIdx] ?? null;

  const handleNextStep = () => {
    if (!solution) return;
    playCorrect(stepIdx + 1);
    if (stepIdx + 1 >= solution.steps.length) {
      setCompleted(true);
    } else {
      setStepIdx((i) => i + 1);
      setShowHint(false);
      setAttemptText("");
      setStepRevealed(false);
    }
  };

  const handleReset = () => {
    playTick();
    setSolution(null);
    setError(null);
    setStepIdx(0);
    setShowHint(false);
    setAttemptText("");
    setStepRevealed(false);
    setCompleted(false);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Bedah Soal Step-by-Step"
      data-testid="step-solver-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/70 backdrop-blur-[2px]"
      />

      <div className="game-hud-card relative z-10 flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--highlight)]">
              <Wrench className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-extrabold text-[var(--text-primary)]">
                Bedah Soal Step-by-Step
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                Dipandu langkah demi langkah — bukan langsung bocoran kunci jawaban
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup Bedah Soal"
            className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!solution ? (
            <form onSubmit={(e) => void handleAnalyze(e)} className="space-y-4">
              <div>
                <label
                  htmlFor="step-solver-input"
                  className="text-xs font-bold text-[var(--text-primary)]"
                >
                  Tempel Soal Sulit (Matematika, Fisika, Coding, atau Studi Kasus)
                </label>
                <textarea
                  id="step-solver-input"
                  rows={5}
                  value={problemText}
                  onChange={(e) => setProblemText(e.target.value)}
                  placeholder="Contoh: Sebuah benda bermassa 4 kg didorong dengan gaya 20 N pada bidang licin. Hitung percepatan dan jarak tempuhnya dalam 5 detik jika mulai dari diam!"
                  className="mt-1.5 w-full resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none"
                />
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-[var(--status-danger)]/50 bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--text-primary)]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-danger)]" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                data-testid="step-solver-submit-btn"
                disabled={loading || problemText.trim().length < 6}
                className="game-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-black disabled:opacity-45"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                <span>
                  {loading
                    ? "Memecah Soal Menjadi Langkah..."
                    : "Bedah Soal Sekarang (Dipandu Bertahap)"}
                </span>
              </button>
            </form>
          ) : completed ? (
            <div
              data-testid="step-solver-complete"
              className="space-y-4 rounded-2xl border border-[var(--status-ok)]/50 bg-[var(--status-ok-soft)] p-5 text-center"
            >
              <CheckCircle2 className="mx-auto h-10 w-10 text-[var(--status-ok)]" />
              <div>
                <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--status-ok)]">
                  Semua {solution.steps.length} Langkah Tuntas · +20 XP
                </div>
                <h3 className="mt-1 text-lg font-black text-[var(--text-primary)]">
                  Mantap! Kamu Berhasil Membedah Soal Ini
                </h3>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5 text-left text-xs leading-relaxed text-[var(--text-primary)]">
                <strong className="text-[var(--highlight)]">Inti Pola Soal: </strong>
                <RichContent content={solution.finalTakeaway} />
              </div>
              <button
                type="button"
                onClick={handleReset}
                className="game-btn-primary inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-black"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Bedah Soal Lain</span>
              </button>
            </div>
          ) : (
            currentStep && (
              <div className="space-y-4">
                {/* Progress Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-2 font-mono font-bold text-[var(--highlight)]">
                    <span>
                      Langkah {stepIdx + 1} dari {solution.steps.length}
                    </span>
                    {engineLabel && (
                      <span className="rounded bg-[var(--surface-bg)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
                        {engineLabel}
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    Ganti Soal
                  </button>
                </div>

                {/* Step Progress Dots */}
                <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${solution.steps.length}, 1fr)` }}>
                  {solution.steps.map((s, idx) => (
                    <div
                      key={s.stepNumber}
                      className={`h-1.5 rounded-full transition-colors ${
                        idx < stepIdx
                          ? "bg-[#22c55e]"
                          : idx === stepIdx
                            ? "bg-[var(--highlight)]"
                            : "bg-[var(--surface-elevated)]"
                      }`}
                    />
                  ))}
                </div>

                {/* Current Step Card */}
                <div
                  data-testid="step-solver-active-step"
                  className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-4 space-y-3"
                >
                  <div>
                    <h3 className="text-sm font-extrabold text-[var(--text-primary)]">
                      {currentStep.stepNumber}. {currentStep.title}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {currentStep.goal}
                    </p>
                  </div>

                  {/* Collapsible Hint */}
                  <div>
                    {showHint ? (
                      <div className="rounded-lg border border-[var(--status-warn)]/40 bg-[var(--status-warn-soft)] px-3 py-2 text-xs text-[var(--text-primary)]">
                        <strong className="text-[var(--status-warn)]">Petunjuk: </strong>
                        {currentStep.hint}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          playTick();
                          setShowHint(true);
                        }}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--status-warn)] hover:underline"
                      >
                        <Lightbulb className="h-3.5 w-3.5" />
                        <span>Butuh petunjuk langkah ini?</span>
                      </button>
                    )}
                  </div>

                  {/* User Attempt Box */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-[var(--text-primary)]">
                      {currentStep.checkPrompt}
                    </label>
                    <textarea
                      rows={3}
                      disabled={stepRevealed}
                      value={attemptText}
                      onChange={(e) => setAttemptText(e.target.value)}
                      placeholder="Coba kerjakan langkah ini dulu dengan singkat..."
                      className="w-full resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none disabled:opacity-75"
                    />
                  </div>

                  {!stepRevealed ? (
                    <button
                      type="button"
                      data-testid="step-solver-reveal-btn"
                      onClick={() => {
                        playTick();
                        setStepRevealed(true);
                      }}
                      className="game-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-black"
                    >
                      <span>Buka Pembahasan Langkah {currentStep.stepNumber}</span>
                    </button>
                  ) : (
                    <div className="space-y-3 rounded-xl border border-[var(--status-ok)]/45 bg-[var(--status-ok-soft)] p-3.5">
                      <div className="font-mono text-[10px] font-bold uppercase text-[var(--status-ok)]">
                        Penyelesaian Langkah {currentStep.stepNumber}
                      </div>
                      <div className="text-xs font-semibold leading-relaxed text-[var(--text-primary)]">
                        <RichContent content={currentStep.expectedSolution} />
                      </div>
                      <div className="border-t border-[var(--status-ok)]/25 pt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                        <RichContent content={currentStep.explanation} />
                      </div>
                      <button
                        type="button"
                        data-testid="step-solver-next-btn"
                        onClick={handleNextStep}
                        className="game-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-black"
                      >
                        <span>
                          {stepIdx + 1 >= solution.steps.length
                            ? "Selesai & Klaim +20 XP"
                            : `Lanjut ke Langkah ${stepIdx + 2}`}
                        </span>
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
