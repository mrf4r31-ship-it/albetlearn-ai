"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createEmptyCard } from "ts-fsrs";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  GraduationCap,
  Layers,
  MessageSquare,
  ShieldAlert,
  Sparkles,
  Swords,
  X,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type Flashcard,
  type QuizItem,
  type StudyModule,
} from "@/lib/db/dexie";
import { RichContent } from "@/components/common/RichContent";
import { playCorrect, playTick } from "@/lib/audio/soundEngine";
import { useSettingsStore } from "@/store/useSettingsStore";
import { LEARNING_UPDATED_EVENT } from "@/lib/cognitive/learningEngine";

interface ModuleReadinessBarProps {
  activeModule: StudyModule;
  refreshSignal: number;
  onJumpToGuidedNode: (nodeId: string) => void;
  onPracticeNode: (nodeId: string) => void;
  onOpenFlashcards: () => void;
  onOpenQuiz: () => void;
  onAskTutor: (prompt: string) => void;
  onDataUpdated: () => Promise<void>;
}

type ClinicTab = "nodes" | "quizzes" | "cards";

export function ModuleReadinessBar({
  activeModule,
  refreshSignal,
  onJumpToGuidedNode,
  onPracticeNode,
  onOpenFlashcards,
  onOpenQuiz,
  onAskTutor,
  onDataUpdated,
}: ModuleReadinessBarProps) {
  const bktThreshold = useSettingsStore((s) => s.cognitive.bktThreshold);

  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [quizzes, setQuizzes] = useState<QuizItem[]>([]);
  const [snapshotMs, setSnapshotMs] = useState<number>(0);
  const [clinicOpen, setClinicOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ClinicTab>("nodes");
  const [savedQuizCardIds, setSavedQuizCardIds] = useState<Set<string>>(
    new Set()
  );
  const [copiedCheatSheet, setCopiedCheatSheet] = useState(false);

  const loadModuleHealth = useCallback(async () => {
    const [modNodes, modCards, modQuizzes] = await Promise.all([
      db.nodes.where("moduleId").equals(activeModule.id).toArray(),
      db.flashcards.where("moduleId").equals(activeModule.id).toArray(),
      db.quizzes.where("moduleId").equals(activeModule.id).toArray(),
    ]);
    setNodes(modNodes);
    setCards(modCards);
    setQuizzes(modQuizzes);
    setSnapshotMs(Date.now());
  }, [activeModule.id]);

  useEffect(() => {
    let active = true;
    const fetchHealth = () => {
      Promise.all([
        db.nodes.where("moduleId").equals(activeModule.id).toArray(),
        db.flashcards.where("moduleId").equals(activeModule.id).toArray(),
        db.quizzes.where("moduleId").equals(activeModule.id).toArray(),
      ])
        .then(([modNodes, modCards, modQuizzes]) => {
          if (!active) return;
          setNodes(modNodes);
          setCards(modCards);
          setQuizzes(modQuizzes);
          setSnapshotMs(Date.now());
        })
        .catch(() => {});
    };
    fetchHealth();
    const onLearningUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ moduleId?: string }>).detail;
      if (!detail?.moduleId || detail.moduleId === activeModule.id) {
        fetchHealth();
      }
    };
    window.addEventListener(LEARNING_UPDATED_EVENT, onLearningUpdated);
    return () => {
      active = false;
      window.removeEventListener(LEARNING_UPDATED_EVENT, onLearningUpdated);
    };
  }, [activeModule.id, refreshSignal]);

  const metrics = useMemo(() => {
    const totalNodes = nodes.length;
    const masteredNodes = nodes.filter(
      (n) => !n.hasMisconception && n.masteryScore >= bktThreshold
    ).length;
    const readinessPct =
      totalNodes > 0
        ? Math.round(
            (nodes.reduce((sum, n) => sum + n.masteryScore, 0) / totalNodes) *
              100
          )
        : 0;

    const dueCards = cards.filter(
      (c) => c.reps === 0 || (snapshotMs > 0 && new Date(c.due).getTime() <= snapshotMs)
    ).length;

    const weakNodes = nodes
      .filter((n) => n.hasMisconception || n.masteryScore < bktThreshold)
      .sort((a, b) => {
        if (Boolean(b.hasMisconception) !== Boolean(a.hasMisconception)) {
          return b.hasMisconception ? 1 : -1;
        }
        return a.masteryScore - b.masteryScore;
      });

    const wrongQuizzes = quizzes
      .filter((q) => (q.misconceptionCount ?? 0) > 0)
      .sort((a, b) => (b.misconceptionCount ?? 0) - (a.misconceptionCount ?? 0));

    const leechCards = cards
      .filter((c) => (c.lapses ?? 0) >= 2)
      .sort((a, b) => (b.lapses ?? 0) - (a.lapses ?? 0));

    const totalWeakCount =
      weakNodes.length + wrongQuizzes.length + leechCards.length;

    return {
      totalNodes,
      masteredNodes,
      readinessPct,
      dueCards,
      weakNodes,
      wrongQuizzes,
      leechCards,
      totalWeakCount,
    };
  }, [nodes, cards, quizzes, bktThreshold, snapshotMs]);

  const handleOpenClinic = () => {
    playTick();
    if (metrics.wrongQuizzes.length > 0 && metrics.weakNodes.length === 0) {
      setActiveTab("quizzes");
    } else if (
      metrics.leechCards.length > 0 &&
      metrics.weakNodes.length === 0 &&
      metrics.wrongQuizzes.length === 0
    ) {
      setActiveTab("cards");
    } else {
      setActiveTab("nodes");
    }
    setClinicOpen(true);
  };

  const handleConvertQuizToFlashcard = async (quiz: QuizItem) => {
    if (savedQuizCardIds.has(quiz.id)) return;
    const now = new Date();
    const nowMs = now.getTime();
    const empty = createEmptyCard(now);

    await db.transaction("rw", [db.flashcards, db.modules], async () => {
      await db.flashcards.put({
        id: `${activeModule.id}__clinic_${quiz.id}_${nowMs}`,
        moduleId: activeModule.id,
        nodeId: quiz.nodeId,
        front: quiz.question,
        back: `${quiz.correctAnswer}\n\n${quiz.explanation}`,
        hint: "Dari Klinik Kelemahan — soal yang pernah meleset",
        tags: ["klinik-kelemahan"],
        due: empty.due,
        stability: empty.stability,
        difficulty: empty.difficulty,
        scheduled_days: empty.scheduled_days,
        learning_steps: empty.learning_steps,
        reps: empty.reps,
        lapses: empty.lapses,
        state: empty.state,
        createdAt: nowMs,
        updatedAt: nowMs,
      });
      const count = await db.flashcards
        .where("moduleId")
        .equals(activeModule.id)
        .count();
      await db.modules.update(activeModule.id, {
        flashcardCount: count,
        updatedAt: nowMs,
      });
    });

    setSavedQuizCardIds((prev) => new Set(prev).add(quiz.id));
    playCorrect(1);
    await loadModuleHealth();
    await onDataUpdated();
  };

  const handleCopyWeakCheatSheet = async () => {
    const lines: string[] = [
      `# Cheat Sheet Kelemahan — ${activeModule.title}`,
      `Kesiapan saat ini: ${metrics.readinessPct}% (${metrics.masteredNodes}/${metrics.totalNodes} konsep dikuasai)`,
      "",
    ];

    if (metrics.weakNodes.length > 0) {
      lines.push("## 1. Konsep Rawan & Miskonsepsi");
      metrics.weakNodes.forEach((n, idx) => {
        lines.push(
          `${idx + 1}. **${n.title}** (${Math.round(n.masteryScore * 100)}%${
            n.hasMisconception ? " · MISKONSEPSI" : ""
          })`
        );
        lines.push(`   - Inti: ${n.microLesson || n.summary}`);
      });
      lines.push("");
    }

    if (metrics.wrongQuizzes.length > 0) {
      lines.push("## 2. Soal Pernah Salah");
      metrics.wrongQuizzes.forEach((q, idx) => {
        lines.push(`${idx + 1}. **T:** ${q.question}`);
        lines.push(`   - **Kunci:** ${q.correctAnswer}`);
        lines.push(`   - **Pembahasan:** ${q.explanation}`);
      });
      lines.push("");
    }

    if (metrics.leechCards.length > 0) {
      lines.push("## 3. Kartu Sering Terlupa");
      metrics.leechCards.forEach((c, idx) => {
        lines.push(
          `${idx + 1}. **Q:** ${c.front} *(lupa ${c.lapses}×)* → **A:** ${c.back}`
        );
      });
    }

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      playCorrect(1);
      setCopiedCheatSheet(true);
      window.setTimeout(() => setCopiedCheatSheet(false), 2500);
    } catch {
      // Fallback ignored if clipboard denied
    }
  };

  if (metrics.totalNodes === 0 && cards.length === 0) return null;

  return (
    <>
      {/* Calm Hairline Module Readiness & Weak-Spot Strip (No Card Soup) */}
      <div
        data-testid="module-readiness-bar"
        className="no-print flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-1 py-1.5 text-xs"
      >
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span className="hidden sm:inline font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Kesiapan
            </span>
            <div className="h-1.5 w-14 sm:w-20 overflow-hidden rounded-full bg-[var(--surface-elevated)]">
              <div
                className="h-full rounded-full bg-[var(--accent-bg)] transition-all duration-300"
                style={{ width: `${Math.max(4, metrics.readinessPct)}%` }}
              />
            </div>
            <span className="font-mono text-[11px] font-bold tabular-nums text-[var(--text-primary)]">
              {metrics.readinessPct}%
            </span>
          </div>

          <span className="text-[var(--border-strong)]">·</span>

          <span className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)] shrink-0">
            <strong className="text-[var(--text-primary)]">
              {metrics.masteredNodes}/{metrics.totalNodes}
            </strong>
            <span className="hidden sm:inline"> konsep</span>
          </span>

          {metrics.dueCards > 0 && (
            <>
              <span className="hidden sm:inline text-[var(--border-strong)]">
                ·
              </span>
              <button
                type="button"
                onClick={() => {
                  playTick();
                  onOpenFlashcards();
                }}
                className="hidden sm:inline-flex min-h-8 items-center gap-1 rounded-lg px-2 py-1 font-mono text-[11px] font-semibold tabular-nums text-[var(--highlight)] transition-colors hover:bg-[var(--highlight-soft)]"
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{metrics.dueCards} due</span>
              </button>
            </>
          )}
        </div>

        <button
          type="button"
          data-testid="open-weak-spot-clinic-btn"
          onClick={handleOpenClinic}
          className={`inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 py-1 text-[11px] font-semibold tabular-nums transition-colors ${
            metrics.totalWeakCount > 0
              ? "border-[var(--status-warn)]/45 bg-[var(--status-warn-soft)] text-[var(--status-warn)] hover:brightness-105"
              : "border-[var(--status-ok)]/40 bg-[var(--status-ok-soft)] text-[var(--status-ok)] hover:brightness-105"
          }`}
        >
          {metrics.totalWeakCount > 0 ? (
            <>
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sm:hidden">Klinik ({metrics.totalWeakCount})</span>
              <span className="hidden sm:inline">Klinik Kelemahan ({metrics.totalWeakCount})</span>
            </>
          ) : (
            <>
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Siap Ujian</span>
            </>
          )}
        </button>
      </div>

      {/* Weak-Spot & Mistake Notebook Drawer */}
      {clinicOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Klinik Kelemahan & Kesalahan Modul"
          data-testid="weak-spot-clinic-dialog"
          className="fixed inset-0 z-50 flex justify-end"
        >
          <div
            onClick={() => setClinicOpen(false)}
            className="fixed inset-0 bg-black/65 backdrop-blur-[2px]"
          />

          <aside className="relative z-10 flex h-full w-full max-w-xl flex-col border-l border-[var(--border-strong)] bg-[var(--surface-panel)] shadow-2xl">
            {/* Header */}
            <div className="flex items-center justify-between gap-3 border-b border-[var(--divider-subtle)] px-5 py-3.5">
              <div className="min-w-0">
                <h2 className="truncate text-sm font-bold text-[var(--text-primary)]">
                  Klinik Kelemahan · {activeModule.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setClinicOpen(false)}
                aria-label="Tutup Klinik Kelemahan"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Clinic Category Tabs */}
            <div className="grid grid-cols-3 gap-1.5 border-b border-[var(--divider-subtle)] bg-[var(--surface-bg)]/60 px-5 py-3">
              {(
                [
                  {
                    id: "nodes" as const,
                    label: "Konsep Rawan",
                    count: metrics.weakNodes.length,
                  },
                  {
                    id: "quizzes" as const,
                    label: "Soal Salah",
                    count: metrics.wrongQuizzes.length,
                  },
                  {
                    id: "cards" as const,
                    label: "Kartu Bandel",
                    count: metrics.leechCards.length,
                  },
                ] as const
              ).map((t) => {
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      playTick();
                      setActiveTab(t.id);
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-bold transition-colors ${
                      active
                        ? "bg-[var(--accent-bg)] text-white"
                        : "border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span className="truncate">{t.label}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                        active
                          ? "bg-white/20 text-white"
                          : "bg-[var(--surface-bg)] text-[var(--text-muted)]"
                      }`}
                    >
                      {t.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Clinic Content List */}
            <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
              {activeTab === "nodes" && (
                <>
                  {metrics.weakNodes.length === 0 ? (
                    <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-6 text-center space-y-1">
                      <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-400" />
                      <div className="text-sm font-bold text-emerald-300">
                        Semua konsep sudah melampaui target mastery!
                      </div>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Pertahankan retensi dengan sesi Flashcard berkala atau
                        tantang Boss Bab.
                      </p>
                    </div>
                  ) : (
                    metrics.weakNodes.map((node) => (
                      <div
                        key={node.id}
                        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {node.hasMisconception && (
                              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
                            )}
                            <h3 className="truncate text-sm font-bold text-[var(--text-primary)]">
                              {node.title}
                            </h3>
                          </div>
                          <span
                            className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-bold ${
                              node.hasMisconception
                                ? "bg-rose-500/18 text-rose-300"
                                : "bg-amber-500/15 text-amber-300"
                            }`}
                          >
                            {node.hasMisconception
                              ? `Miskonsepsi · ${Math.round(node.masteryScore * 100)}%`
                              : `Mastery ${Math.round(node.masteryScore * 100)}%`}
                          </span>
                        </div>
                        <p className="line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                          {node.microLesson || node.summary}
                        </p>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setClinicOpen(false);
                              onJumpToGuidedNode(node.id);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-bg)] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[var(--accent-hover)]"
                          >
                            <GraduationCap className="h-3.5 w-3.5" />
                            <span>Pelajari Bertahap</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setClinicOpen(false);
                              onPracticeNode(node.id);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--highlight)]"
                          >
                            <Layers className="h-3 w-3 text-[var(--highlight)]" />
                            <span>Flashcard</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setClinicOpen(false);
                              onAskTutor(
                                `Konsep "${node.title}" masih menjadi kelemahan saya (mastery ${Math.round(
                                  node.masteryScore * 100
                                )}%). Tolong jelaskan ulang dari dasar pakai analogi singkat dan beri 1 contoh cepat!`
                              );
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--highlight)] hover:border-[var(--highlight)]"
                          >
                            <MessageSquare className="h-3 w-3" />
                            <span>Tanya Tutor</span>
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </>
              )}

              {activeTab === "quizzes" && (
                <>
                  {metrics.wrongQuizzes.length === 0 ? (
                    <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-6 text-center space-y-1">
                      <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-400" />
                      <div className="text-sm font-bold text-emerald-300">
                        Belum ada catatan soal salah di modul ini!
                      </div>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Setiap soal yang meleset di Kuis/Tryout otomatis masuk ke
                        sini agar gampang dibalas.
                      </p>
                    </div>
                  ) : (
                    metrics.wrongQuizzes.map((quiz) => {
                      const alreadySaved = savedQuizCardIds.has(quiz.id);
                      return (
                        <div
                          key={quiz.id}
                          className="rounded-2xl border border-rose-500/30 bg-[var(--surface-bg)] p-4 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="text-xs font-bold text-[var(--text-primary)]">
                              <RichContent content={quiz.question} />
                            </div>
                            <span className="shrink-0 rounded-md bg-rose-500/18 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-300">
                              Salah {quiz.misconceptionCount}×
                            </span>
                          </div>
                          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/8 px-3 py-2 text-xs text-emerald-200">
                            <strong>Kunci:</strong>{" "}
                            <RichContent content={quiz.correctAnswer} />
                          </div>
                          <div className="text-xs leading-relaxed text-[var(--text-secondary)]">
                            <RichContent content={quiz.explanation} />
                          </div>
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            <button
                              type="button"
                              disabled={alreadySaved}
                              onClick={() =>
                                void handleConvertQuizToFlashcard(quiz)
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/50 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-bold text-emerald-300 disabled:opacity-60"
                            >
                              <Layers className="h-3 w-3" />
                              <span>
                                {alreadySaved
                                  ? "Tersimpan di Flashcard ✓"
                                  : "+ Jadikan Flashcard"}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setClinicOpen(false);
                                onAskTutor(
                                  `Saya sering salah di soal ini:\n"${quiz.question}"\nKunci benar: "${quiz.correctAnswer}"\n\nTolong bedah jebakan soalnya dan kasih cara ingat cepat supaya tidak salah lagi!`
                                );
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--highlight)]/45 bg-[var(--accent-soft)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--highlight)]"
                            >
                              <MessageSquare className="h-3 w-3" />
                              <span>Tanya Tutor</span>
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </>
              )}

              {activeTab === "cards" && (
                <>
                  {metrics.leechCards.length === 0 ? (
                    <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-6 text-center space-y-1">
                      <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-400" />
                      <div className="text-sm font-bold text-emerald-300">
                        Tidak ada kartu bandel (sering lupa ≥ 2×)
                      </div>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Kartu Flashcard yang berulang kali terlupa otomatis
                        dikumpulkan di sini agar bisa dibuatkan mnemonik.
                      </p>
                    </div>
                  ) : (
                    metrics.leechCards.map((card) => (
                      <div
                        key={card.id}
                        className="rounded-2xl border border-amber-500/35 bg-[var(--surface-bg)] p-4 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-xs font-bold text-[var(--text-primary)]">
                            <RichContent content={card.front} clozeMode="reveal" />
                          </div>
                          <span className="shrink-0 rounded-md bg-amber-500/18 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                            Lupa {card.lapses}×
                          </span>
                        </div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          <RichContent content={card.back} clozeMode="reveal" />
                        </div>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setClinicOpen(false);
                              onAskTutor(
                                `Saya sudah lupa ${card.lapses}× kartu Flashcard ini:\nPertanyaan: "${card.front}"\nJawaban: "${card.back}"\n\nBuatkan jembatan keledai (mnemonik) yang unik & super gampang nempel agar saya tidak lupa lagi!`
                              );
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-bold text-amber-200"
                          >
                            <Sparkles className="h-3 w-3" />
                            <span>Minta Mnemonik Tutor</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setClinicOpen(false);
                              onPracticeNode(card.nodeId);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-primary)]"
                          >
                            <Layers className="h-3 w-3 text-[var(--highlight)]" />
                            <span>Latih Kartu</span>
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </>
              )}
            </div>

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--divider-subtle)] bg-[var(--surface-bg)] px-5 py-3.5 pb-[max(0.9rem,env(safe-area-inset-bottom))]">
              <button
                type="button"
                disabled={metrics.totalWeakCount === 0}
                onClick={() => void handleCopyWeakCheatSheet()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3 py-2 text-xs font-bold text-[var(--text-primary)] hover:border-[var(--highlight)] disabled:opacity-40"
              >
                {copiedCheatSheet ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="text-emerald-300">Cheat Sheet Tersalin!</span>
                  </>
                ) : (
                  <>
                    <ClipboardCopy className="h-3.5 w-3.5 text-[var(--highlight)]" />
                    <span>Salin Cheat Sheet Kelemahan</span>
                  </>
                )}
              </button>

              {metrics.totalWeakCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setClinicOpen(false);
                    if (metrics.wrongQuizzes.length > 0) {
                      onOpenQuiz();
                    } else if (metrics.weakNodes.length > 0) {
                      onJumpToGuidedNode(metrics.weakNodes[0].id);
                    } else {
                      onOpenFlashcards();
                    }
                  }}
                  className="game-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold"
                >
                  <Swords className="h-3.5 w-3.5" />
                  <span>Mulai Perbaikan</span>
                </button>
              )}
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
