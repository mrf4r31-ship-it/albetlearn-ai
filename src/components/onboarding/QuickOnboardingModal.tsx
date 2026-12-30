"use client";

import { useEffect, useState } from "react";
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
    subtitle:
      "Fokus Active Recall cepat, Kuis adaptif, dan Cram H-1 tanpa penguncian materi.",
    badge: "Preset Kebut Ujian",
    icon: Flame,
  },
  {
    id: "mastery",
    title: "Kuliah Rutin / Mastery",
    subtitle:
      "Semua 5 mode aktif lengkap dengan peta prasyarat, FIRe, dan retensi jangka panjang 90%.",
    badge: "Preset Mastery Penuh",
    icon: Crown,
  },
  {
    id: "language",
    title: "Belajar Bahasa",
    subtitle:
      "Fokus hafalan kosakata FSRS, Cram harian, plus latihan pelafalan & suara Feynman.",
    badge: "Bilingual + Voice",
    icon: Languages,
  },
  {
    id: "programming",
    title: "Pemrograman & IT",
    subtitle:
      "Materi mendalam dengan peta konsep, latihan debugging, dan penjelasan Feynman ketat.",
    badge: "Konsep & Praktik",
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

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      try {
        const done = window.localStorage.getItem(ONBOARDING_STORAGE_KEY);
        if (done !== "1") {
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

  const markDone = () => {
    try {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, "1");
    } catch {
      // Ignore storage errors
    }
    setOpen(false);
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
      aria-label="Onboarding Cepat AlbetLearn.ai"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        onClick={markDone}
        className="fixed inset-0 bg-black/70 backdrop-blur-[2px]"
      />
      <div className="relative z-10 max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-5 sm:p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--accent-bg)] text-[var(--accent-fg)]">
              <BrainCircuit className="h-5 w-5" />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                <Sparkles className="h-3 w-3" />
                <span>Setup Cepat 30 Detik</span>
              </div>
              <h2 className="mt-0.5 text-lg font-bold tracking-tight text-[var(--text-primary)]">
                Apa tujuan belajarmu hari ini?
              </h2>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                AlbetLearn.ai akan menyesuaikan mode belajar dan preset secara
                otomatis. Kamu bisa mengubahnya kapan saja di Settings Studio.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={markDone}
            aria-label="Tutup onboarding"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {GOAL_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => handleChooseGoal(card.id)}
                className="group flex flex-col items-start rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 text-left transition-colors hover:border-[var(--accent-bg)] hover:bg-[var(--surface-elevated)]"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-panel)] text-[var(--text-primary)] group-hover:bg-[var(--accent-bg)] group-hover:text-[var(--accent-fg)]">
                    <Icon className="h-4 w-4" />
                  </div>
                  <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-muted)]">
                    {card.badge}
                  </span>
                </div>
                <div className="mt-3 text-sm font-bold text-[var(--text-primary)]">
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
            Hanya muncul sekali saat pertama membuka aplikasi.
          </span>
          <button
            type="button"
            onClick={markDone}
            className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-4 py-2 text-xs font-bold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          >
            Lewati
          </button>
        </div>
      </div>
    </div>
  );
}
