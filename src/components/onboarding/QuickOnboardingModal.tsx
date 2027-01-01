"use client";

import { useEffect, useRef, useState } from "react";
import {
  BrainCircuit,
  Code2,
  Crown,
  Flame,
  Languages,
  Sparkles,
  X,
} from "lucide-react";
import { useSettingsStore } from "@/store/useSettingsStore";

export const ONBOARDING_STORAGE_KEY = "albetlearn-onboarding-done-v1";

type OnboardingGoalId = "exam" | "mastery" | "language" | "programming";

const GOAL_CARDS: {
  id: OnboardingGoalId;
  title: string;
  subtitle: string;
  badge: string;
  icon: typeof Flame;
}[] = [
  {
    id: "exam",
    title: "Kebut Ujian H-1",
    subtitle: "Flashcard cepat, kuis kilat, dan lembar Mode H-1.",
    badge: "Cepat",
    icon: Flame,
  },
  {
    id: "mastery",
    title: "Kuliah Rutin / Mastery",
    subtitle: "Peta konsep FIRe, FSRS retensi 90%, dan Boss Bab.",
    badge: "Rekomendasi",
    icon: Crown,
  },
  {
    id: "language",
    title: "Belajar Bahasa",
    subtitle: "Kosakata FSRS bilingual plus latihan suara Feynman.",
    badge: "Bilingual",
    icon: Languages,
  },
  {
    id: "programming",
    title: "Pemrograman & IT",
    subtitle: "Peta konsep mendalam dan bedah kode bertahap.",
    badge: "Praktik",
    icon: Code2,
  },
];

export function QuickOnboardingModal() {
  const {
    applyPreset,
    setLearningModes,
    updateExtraction,
    updateSession,
  } = useSettingsStore();

  const [open, setOpen] = useState(false);
  const dialogPanelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      try {
        const done = window.localStorage.getItem(ONBOARDING_STORAGE_KEY);
        if (done !== "1") {
          previousFocusRef.current =
            document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null;
          setOpen(true);
        }
      } catch {
        // Ignore storage restrictions
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      dialogPanelRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  const markDone = () => {
    try {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, "1");
    } catch {
      // Ignore storage errors
    }
    setOpen(false);
    window.requestAnimationFrame(() => {
      previousFocusRef.current?.focus?.();
    });
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        try {
          window.localStorage.setItem(ONBOARDING_STORAGE_KEY, "1");
        } catch {
          // Ignore storage errors
        }
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const handleChooseGoal = (goal: OnboardingGoalId) => {
    if (goal === "exam") {
      applyPreset("kebut_ujian");
    } else if (goal === "mastery") {
      applyPreset("mastery_penuh");
    } else if (goal === "language") {
      applyPreset("hafalan_kilat");
      setLearningModes({ feynman: true });
      updateExtraction({ language: "bilingual", tutorStyle: "analogi" });
      updateSession({ feynmanVoiceEnabled: true });
    } else if (goal === "programming") {
      applyPreset("fokus_konsep_esai");
      setLearningModes({ recall: true });
      updateExtraction({ depth: "mendalam", quizFormat: "campuran" });
      updateSession({ quizDifficulty: "adaptive", quizQuestionCount: 10 });
    }
    markDone();
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        onClick={markDone}
        aria-hidden="true"
        className="fixed inset-0 bg-black/70 backdrop-blur-[2px]"
      />
      <div
        ref={dialogPanelRef}
        tabIndex={-1}
        className="bento-card rpg-frame relative z-10 max-h-[90dvh] w-full max-w-xl overflow-y-auto p-6 shadow-2xl space-y-5 outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--highlight)]">
              <BrainCircuit className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--highlight)]">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                <span>Setup Cepat · 1 Klik</span>
              </div>
              <h2
                id="onboarding-dialog-title"
                className="mt-0.5 text-lg font-bold tracking-tight text-[var(--text-primary)]"
              >
                Apa tujuan belajarmu hari ini?
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                Pilih preset — bisa diubah kapan saja di Pengaturan.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={markDone}
            aria-label="Tutup onboarding"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {GOAL_CARDS.map((card) => {
            const Icon = card.icon;
            const isRecommended = card.id === "mastery";
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => handleChooseGoal(card.id)}
                className={`group flex flex-col items-start rounded-2xl border p-4 text-left transition-colors ${
                  isRecommended
                    ? "border-[var(--accent-bg)] bg-[var(--accent-soft)] hover:opacity-95"
                    : "border-[var(--border-subtle)] bg-[var(--surface-elevated)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)]"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <Icon
                    className={`h-4 w-4 ${
                      isRecommended
                        ? "text-[var(--highlight)]"
                        : card.id === "exam"
                          ? "text-[var(--status-warn)]"
                          : card.id === "language"
                            ? "text-[var(--status-ok)]"
                            : "text-[var(--highlight)]"
                    }`}
                    aria-hidden="true"
                  />
                  <span
                    className={`font-mono text-[10px] font-medium ${
                      isRecommended
                        ? "text-[var(--highlight)]"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    {isRecommended ? "Rekomendasi" : card.badge}
                  </span>
                </div>
                <div className="mt-2.5 text-sm font-semibold text-[var(--text-primary)]">
                  {card.title}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {card.subtitle}
                </p>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3.5">
          <span className="text-[11px] text-[var(--text-muted)]">
            Bisa diubah kapan saja di Pengaturan Studio.
          </span>
          <button
            type="button"
            onClick={markDone}
            className="btn-secondary min-h-[38px] text-xs"
          >
            Lewati
          </button>
        </div>
      </div>
    </div>
  );
}
