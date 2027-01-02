"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Brain,
  Check,
  Clock,
  Eye,
  Flame,
  MessageSquare,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type Flashcard,
  type QuizItem,
  type StudyModule,
  type WorkspaceTabId,
} from "@/lib/db/dexie";
import { recordLearningOutcome } from "@/lib/cognitive/learningEngine";
import { Rating, scheduleFlashcardReview } from "@/lib/cognitive/fsrs";
import { RichContent } from "@/components/common/RichContent";
import { NextStepBar } from "@/components/common/NextStepBar";
import { useSettingsStore } from "@/store/useSettingsStore";

type CramSubTab = "priority" | "mnemonics" | "drill";

interface DrillCardItem {
  id: string;
  nodeId: string;
  nodeTitle: string;
  examWeight: number;
  prompt: string;
  answer: string;
  flashcard?: Flashcard;
}

interface CramModeProps {
  activeModule: StudyModule;
  onSwitchMode?: (mode: WorkspaceTabId) => void;
  onStartBossFight?: () => void;
  onAskTutor?: (prompt: string) => void;
  onDataUpdated: () => Promise<void>;
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function CramMode({
  activeModule,
  onSwitchMode,
  onStartBossFight,
  onAskTutor,
  onDataUpdated,
}: CramModeProps) {
  const { session, cognitive } = useSettingsStore();

  const [subTab, setSubTab] = useState<CramSubTab>("priority");
  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [flashcards, setFlashcards] = useState<Flashcard[]>([]);
  const [quizzes, setQuizzes] = useState<QuizItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Mnemonics reveal toggle state
  const [revealedMnemonics, setRevealedMnemonics] = useState<
    Record<number, boolean>
  >({});

  // Drill Kilat state
  const totalDrillSeconds = Math.max(1, session.drillDurationMinutes) * 60;
  const [drillState, setDrillState] = useState<"ready" | "running" | "finished">(
    "ready"
  );
  const [secondsLeft, setSecondsLeft] = useState(totalDrillSeconds);
  const [drillDeck, setDrillDeck] = useState<DrillCardItem[]>([]);
  const [drillIdx, setDrillIdx] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);

  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [score, setScore] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);

  const itemStartRef = useRef<number>(0);
  const drillAwardedRef = useRef<boolean>(false);

  const loadData = useCallback(async () => {
    const [modNodes, modCards, modQuizzes] = await Promise.all([
      db.nodes.where("moduleId").equals(activeModule.id).toArray(),
      db.flashcards.where("moduleId").equals(activeModule.id).toArray(),
      db.quizzes.where("moduleId").equals(activeModule.id).toArray(),
    ]);
    return { modNodes, modCards, modQuizzes };
  }, [activeModule.id]);

  useEffect(() => {
    let active = true;
    loadData()
      .then(({ modNodes, modCards, modQuizzes }) => {
        if (!active) return;
        setNodes(modNodes);
        setFlashcards(modCards);
        setQuizzes(modQuizzes);
        setDrillState("ready");
        setDrillDeck([]);
        setDrillIdx(0);
        setShowAnswer(false);
        setCombo(0);
        setBestCombo(0);
        setScore(0);
        setAnsweredCount(0);
        setCorrectCount(0);
        setRevealedMnemonics({});
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadData]);

  const displaySeconds = drillState === "ready" ? totalDrillSeconds : secondsLeft;

  // Drill countdown interval (pure state updater)
  useEffect(() => {
    if (drillState !== "running") return;
    drillAwardedRef.current = false;
    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [drillState]);

  // Finish drill cleanly once timer reaches 0 (StrictMode-safe: ref only guards XP, never blocks transition!)
  useEffect(() => {
    if (drillState !== "running" || secondsLeft > 0) {
      return;
    }
    if (!drillAwardedRef.current) {
      drillAwardedRef.current = true;
      useSettingsStore.getState().awardXp(20, "Selesai Drill Cram H-1");
    }
    const t = window.setTimeout(() => setDrillState("finished"), 0);
    return () => window.clearTimeout(t);
  }, [drillState, secondsLeft]);

  // Priority-sorted nodes: highest examWeight first, then lowest masteryScore first
  const priorityNodes = useMemo(() => {
    return [...nodes].sort((a, b) => {
      const wa = a.examWeight ?? a.difficulty;
      const wb = b.examWeight ?? b.difficulty;
      if (wb !== wa) return wb - wa;
      if (Boolean(b.hasMisconception) !== Boolean(a.hasMisconception)) {
        return b.hasMisconception ? 1 : -1;
      }
      return a.masteryScore - b.masteryScore;
    });
  }, [nodes]);

  const nodeMap = useMemo(
    () => new Map<string, ConceptNode>(nodes.map((n) => [n.id, n])),
    [nodes]
  );

  // Build prioritized Drill Kilat deck
  const buildDrillDeck = useCallback((): DrillCardItem[] => {
    const items: DrillCardItem[] = [];

    for (const card of flashcards) {
      const node = nodeMap.get(card.nodeId);
      items.push({
        id: card.id,
        nodeId: card.nodeId,
        nodeTitle: node?.title ?? "Konsep",
        examWeight: node?.examWeight ?? node?.difficulty ?? 3,
        prompt: card.front,
        answer: card.back,
        flashcard: card,
      });
    }

    if (items.length < 5) {
      for (const q of quizzes) {
        const node = nodeMap.get(q.nodeId);
        items.push({
          id: q.id,
          nodeId: q.nodeId,
          nodeTitle: node?.title ?? "Konsep",
          examWeight: node?.examWeight ?? node?.difficulty ?? 3,
          prompt: q.question,
          answer: q.correctAnswer,
        });
      }
    }

    // Sort by highest examWeight, active misconception, lowest node mastery
    items.sort((a, b) => {
      const na = nodeMap.get(a.nodeId);
      const nb = nodeMap.get(b.nodeId);
      if (b.examWeight !== a.examWeight) return b.examWeight - a.examWeight;
      if (Boolean(nb?.hasMisconception) !== Boolean(na?.hasMisconception)) {
        return nb?.hasMisconception ? 1 : -1;
      }
      return (na?.masteryScore ?? 0) - (nb?.masteryScore ?? 0);
    });

    return items;
  }, [flashcards, quizzes, nodeMap]);

  const startDrill = () => {
    const prepared = buildDrillDeck();
    if (prepared.length === 0) return;
    setDrillDeck(prepared);
    setDrillIdx(0);
    setShowAnswer(false);
    setCombo(0);
    setBestCombo(0);
    setScore(0);
    setAnsweredCount(0);
    setCorrectCount(0);
    setSecondsLeft(totalDrillSeconds);
    setDrillState("running");
    itemStartRef.current = Date.now();
  };

  const currentDrillItem =
    drillDeck.length > 0 ? drillDeck[drillIdx % drillDeck.length] : null;

  const handleDrillAnswer = useCallback(
    async (isCorrect: boolean) => {
      if (drillState !== "running" || !currentDrillItem) return;

      const now = new Date();
      const nowMs = now.getTime();
      const durationMs = Math.max(0, nowMs - (itemStartRef.current || nowMs));

      const nextCombo = isCorrect ? combo + 1 : 0;
      const pointsGained = isCorrect ? 100 + Math.min(nextCombo, 10) * 20 : 0;

      setCombo(nextCombo);
      setBestCombo((prev) => Math.max(prev, nextCombo));
      setScore((prev) => prev + pointsGained);
      setAnsweredCount((prev) => prev + 1);
      if (isCorrect) {
        setCorrectCount((prev) => prev + 1);
        useSettingsStore.getState().awardXp(5, "Drill Kilat Benar");
      }

      // Advance smoothly (looping deck continuously until timer finishes)
      setDrillIdx((prev) => prev + 1);
      setShowAnswer(false);
      itemStartRef.current = nowMs;

      // Persist lightweight updates to AlbetLearnDB in background using fresh FSRS card state
      try {
        if (currentDrillItem.flashcard) {
          const freshCard =
            (await db.flashcards.get(currentDrillItem.flashcard.id)) ??
            currentDrillItem.flashcard;
          const scheduled = scheduleFlashcardReview(
            freshCard,
            isCorrect ? Rating.Good : Rating.Again,
            cognitive.fsrsTargetRetention,
            now,
            activeModule.examDate
          );
          await db.flashcards.update(freshCard.id, scheduled.updatedFields);
        }

        const outcome = await recordLearningOutcome({
          moduleId: activeModule.id,
          nodeId: currentDrillItem.nodeId,
          mode: "cram",
          isCorrect,
          confidence: isCorrect ? "ragu" : "tebak",
          rating: isCorrect ? Rating.Good : Rating.Again,
          itemId: currentDrillItem.id,
          durationMs,
          notes: `Drill Kilat combo x${nextCombo}`,
          questType: "card",
        });

        if (outcome.node) {
          const updatedNode = outcome.node;
          setNodes((prev) =>
            prev.map((n) => (n.id === updatedNode.id ? updatedNode : n))
          );
        }

        await onDataUpdated();
      } catch {
        // Keep drill responsive even if background write hiccups
      }
    },
    [
      activeModule.examDate,
      activeModule.id,
      cognitive.fsrsTargetRetention,
      combo,
      currentDrillItem,
      drillState,
      onDataUpdated,
    ]
  );

  // Keyboard shortcuts during Drill Kilat (Space to reveal, 1=Salah, 2=Benar), ignoring editable inputs
  useEffect(() => {
    if (subTab !== "drill" || drillState !== "running") return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === "Space" && !showAnswer) {
        e.preventDefault();
        setShowAnswer(true);
      } else if (showAnswer && (e.key === "1" || e.key === "ArrowLeft")) {
        e.preventDefault();
        void handleDrillAnswer(false);
      } else if (showAnswer && (e.key === "2" || e.key === "ArrowRight")) {
        e.preventDefault();
        void handleDrillAnswer(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [subTab, drillState, showAnswer, handleDrillAnswer]);

  if (loading) {
    return (
      <div className="flex h-[420px] items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-xs text-[var(--text-secondary)]">
        Menyiapkan paket Fast-Recall Cram H-1...
      </div>
    );
  }

  const mnemonics = activeModule.mnemonics ?? [];

  return (
    <div className="space-y-5">
      {/* 3 Sub-Tabs Switcher */}
      <div
        role="tablist"
        aria-label="Sub-mode Cram H-1"
        className="tab-tray grid w-full grid-cols-3"
      >
        {(
          [
            {
              id: "priority",
              label: "Intisari Prioritas",
              icon: Flame,
              count: priorityNodes.length,
            },
            {
              id: "mnemonics",
              label: "Kartu Mnemonics",
              icon: Brain,
              count: mnemonics.length,
            },
            {
              id: "drill",
              label: "Drill Kilat",
              icon: Zap,
              count: `${session.drillDurationMinutes}m`,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubTab(tab.id)}
              className="tab-item justify-center"
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{tab.label}</span>
              <span className="hidden sm:inline rounded bg-[var(--surface-bg)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* SUB-TAB 1: INTISARI PRIORITAS UJIAN */}
      {subTab === "priority" && (
        <div className="space-y-4">
          {activeModule.cramSummary && (() => {
            const cramItems = activeModule.cramSummary
              .split(/\n+|(?=\s*•\s+)/)
              .map((line) => line.replace(/^\s*(?:•\s*|[-*]\s+)/, "").trim())
              .filter((line) => line.length >= 6);
            return (
              <section className="bento-card rpg-frame p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--highlight)]">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Lembar Contekan Kilat H-1</span>
                  </div>
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                    {cramItems.length} poin inti
                  </span>
                </div>
                {cramItems.length >= 2 ? (
                  <ul className="mt-3 space-y-2">
                    {cramItems.map((item, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)]/80 px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed text-[var(--text-primary)]"
                      >
                        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[var(--accent-soft)] font-mono text-[10px] font-bold text-[var(--highlight)]">
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <RichContent content={item} />
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="mt-3 text-sm leading-relaxed text-[var(--text-primary)]">
                    <RichContent content={activeModule.cramSummary} />
                  </div>
                )}
              </section>
            );
          })()}

          <section className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Urutan Prioritas Ujian (Bobot Tertinggi → Mastery Terendah)
              </h2>
            </div>

            {priorityNodes.map((node, index) => {
              const weight = node.examWeight ?? node.difficulty;
              const masteryPct = Math.round(node.masteryScore * 100);
              const urgent =
                weight >= 4 &&
                (masteryPct < Math.round(cognitive.bktThreshold * 100) ||
                  node.hasMisconception);

              return (
                <article
                  key={node.id}
                  className={`rounded-2xl border p-5 ${
                    node.hasMisconception
                      ? "border-[var(--status-danger)] bg-[var(--surface-panel)]"
                      : urgent
                        ? "border-[var(--border-strong)] bg-[var(--surface-panel)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-panel)]"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-bg)] font-mono text-xs font-bold text-[var(--text-primary)]">
                        #{index + 1}
                      </span>
                      <h3 className="text-sm font-bold text-[var(--text-primary)] sm:text-base">
                        {node.title}
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] font-bold">
                      <span className="rounded-md border border-[var(--border-strong)] bg-[var(--surface-bg)] px-2 py-0.5 text-[var(--text-primary)]">
                        BOBOT {weight}/5
                      </span>
                      <span
                        className="rounded-md px-2 py-0.5"
                        style={{
                          backgroundColor:
                            masteryPct >= Math.round(cognitive.bktThreshold * 100)
                              ? "rgba(34, 197, 94, 0.16)"
                              : "rgba(234, 179, 8, 0.16)",
                          color:
                            masteryPct >= Math.round(cognitive.bktThreshold * 100)
                              ? "#22c55e"
                              : "#eab308",
                        }}
                      >
                        MASTERY {masteryPct}%
                      </span>
                      {node.hasMisconception && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[var(--status-danger-soft)] px-2 py-0.5 text-[var(--status-danger)]">
                          <AlertTriangle className="h-3 w-3" />
                          MISKONSEPSI
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
                    <RichContent
                      content={node.microLesson || node.summary}
                    />
                  </div>

                  {node.workedExample && (
                    <div className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                      <strong className="text-[var(--text-primary)]">
                        Contoh Cepat:{" "}
                      </strong>
                      <RichContent content={node.workedExample} className="mt-1" />
                    </div>
                  )}

                  {onAskTutor && (
                    <div className="mt-3 flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          onAskTutor(
                            `Saya sedang kebut H-1 untuk konsep prioritas tinggi "${node.title}" (bobot ${weight}/5). Berikan 3 poin paling sering keluar di ujian & 1 jebakan soal yang harus diwaspadai!`
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--highlight)]/40 bg-[var(--accent-soft)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--highlight)] hover:bg-[var(--accent-bg)]/22"
                      >
                        <MessageSquare className="h-3 w-3" />
                        <span>Tanya Jebakan Ujian ke Tutor</span>
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </section>
        </div>
      )}

      {/* SUB-TAB 2: KARTU MNEMONICS */}
      {subTab === "mnemonics" && (
        <div>
          {mnemonics.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-panel)] p-8 text-center text-xs text-[var(--text-secondary)]">
              Modul ini belum memiliki kartu mnemonik.
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {mnemonics.map((item, idx) => {
                const revealed = Boolean(revealedMnemonics[idx]);
                return (
                  <button
                    key={`${item.concept}_${idx}`}
                    type="button"
                    onClick={() =>
                      setRevealedMnemonics((prev) => ({
                        ...prev,
                        [idx]: !prev[idx],
                      }))
                    }
                    className="flex flex-col justify-between rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--surface-panel)] p-5 text-left transition-colors hover:bg-[var(--surface-elevated)]"
                  >
                    <div>
                      <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                        {item.concept}
                      </span>
                      <div className="mt-2 text-xl font-black tracking-tight text-[var(--text-primary)]">
                        {item.mnemonic}
                      </div>
                    </div>

                    <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
                      {revealed ? (
                        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                          {item.explanation}
                        </p>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[var(--text-muted)]">
                          <Eye className="h-3.5 w-3.5" />
                          <span>Ketuk untuk buka penjabaran mnemonik</span>
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: DRILL KILAT */}
      {subTab === "drill" && (
        <div className="mx-auto w-full max-w-3xl space-y-4">
          {drillState === "ready" && (
            <section className="rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--surface-panel)] p-7 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--border-strong)] bg-[var(--accent-bg)] text-[var(--accent-fg)]">
                <Zap className="h-7 w-7" />
              </div>
              <h2 className="mt-4 text-xl font-bold text-[var(--text-primary)]">
                Drill Kilat H-1 ({session.drillDurationMinutes} Menit)
              </h2>
              <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
                Putaran cepat memprioritaskan konsep berbobot ujian tertinggi &
                mastery terendah. Bangun <strong>Combo</strong> beruntun untuk
                skor maksimal! (Pintasan: <kbd className="font-mono">Space</kbd>{" "}
                buka jawaban, <kbd className="font-mono">1</kbd> Salah,{" "}
                <kbd className="font-mono">2</kbd> Benar).
              </p>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={flashcards.length === 0 && quizzes.length === 0}
                  onClick={startDrill}
                  className="inline-flex items-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-6 py-3 text-sm font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-45"
                >
                  <Play className="h-4 w-4" />
                  <span>Mulai Drill Kilat</span>
                </button>
              </div>
            </section>
          )}

          {drillState === "running" && currentDrillItem && (
            <>
              {/* Live Drill HUD */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div
                  className={`rounded-xl border px-3 py-2.5 text-center ${
                    secondsLeft <= 30
                      ? "border-[var(--status-danger)] bg-[var(--status-danger-soft)]"
                      : "border-[var(--border-strong)] bg-[var(--surface-panel)]"
                  }`}
                >
                  <div className="flex items-center justify-center gap-1 font-mono text-[10px] text-[var(--text-muted)]">
                    <Clock className="h-3 w-3" />
                    <span>WAKTU</span>
                  </div>
                  <div
                    className={`mt-0.5 font-mono text-base font-black ${
                      secondsLeft <= 30
                        ? "text-[var(--status-danger)]"
                        : "text-[var(--text-primary)]"
                    }`}
                  >
                    {formatClock(displaySeconds)}
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2.5 text-center">
                  <div className="font-mono text-[10px] text-[var(--text-muted)]">
                    COMBO
                  </div>
                  <div
                    className="mt-0.5 font-mono text-base font-black"
                    style={{
                      color: combo >= 3 ? "#f59e0b" : "var(--text-primary)",
                    }}
                  >
                    x{combo}
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2.5 text-center">
                  <div className="font-mono text-[10px] text-[var(--text-muted)]">
                    SKOR
                  </div>
                  <div className="mt-0.5 font-mono text-base font-black text-[var(--text-primary)]">
                    {score}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setDrillState("finished")}
                  className="flex flex-col items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <Square className="h-3.5 w-3.5" />
                  <span className="mt-0.5 font-mono text-[10px] font-bold">
                    AKHIRI
                  </span>
                </button>
              </div>

              {/* Rapid Drill Card */}
              <div className="min-h-[260px] flex flex-col justify-between rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--surface-panel)] p-6">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)]">
                    {currentDrillItem.nodeTitle}
                  </span>
                  <span className="font-mono text-[10px] font-bold text-[var(--text-muted)]">
                    BOBOT {currentDrillItem.examWeight}/5 · #{answeredCount + 1}
                  </span>
                </div>

                <div className="my-5 space-y-4">
                  <div className="text-lg font-bold leading-snug text-[var(--text-primary)]">
                    <RichContent
                      content={currentDrillItem.prompt}
                      clozeMode={showAnswer ? "reveal" : "hide"}
                    />
                  </div>

                  {showAnswer && (
                    <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-4 text-sm font-semibold leading-relaxed text-[var(--text-primary)]">
                      <RichContent
                        content={currentDrillItem.answer}
                        clozeMode="reveal"
                      />
                    </div>
                  )}
                </div>

                {!showAnswer ? (
                  <button
                    type="button"
                    onClick={() => setShowAnswer(true)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-3 text-sm font-bold text-[var(--accent-fg)]"
                  >
                    <Eye className="h-4 w-4" />
                    <span>Buka Jawaban (Space)</span>
                  </button>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => void handleDrillAnswer(false)}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border-2 border-[var(--status-danger)] bg-[var(--status-danger-soft)] px-4 py-3.5 text-sm font-bold text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)]"
                    >
                      <X className="h-4 w-4" />
                      <span>Salah (1)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDrillAnswer(true)}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border-2 border-[var(--status-ok)] bg-[var(--status-ok-soft)] px-4 py-3.5 text-sm font-bold text-[var(--status-ok)] hover:bg-[var(--status-ok-soft)]"
                    >
                      <Check className="h-4 w-4" />
                      <span>Benar (2)</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          {drillState === "finished" && (
            <section className="rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--surface-panel)] p-7 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--border-strong)] bg-[var(--accent-bg)] text-[var(--accent-fg)]">
                <Trophy className="h-7 w-7" />
              </div>
              <h2 className="mt-4 text-xl font-bold text-[var(--text-primary)]">
                Skor Akhir Drill Kilat
              </h2>
              <div className="mt-2 font-mono text-4xl font-black text-[var(--text-primary)]">
                {score}
              </div>

              <div className="mt-5 grid grid-cols-3 gap-2.5">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3">
                  <div className="font-mono text-[10px] text-[var(--text-muted)]">
                    AKURASI
                  </div>
                  <div className="mt-1 font-mono text-lg font-bold text-[var(--text-primary)]">
                    {answeredCount > 0
                      ? Math.round((correctCount / answeredCount) * 100)
                      : 0}
                    %
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3">
                  <div className="font-mono text-[10px] text-[var(--text-muted)]">
                    BEST COMBO
                  </div>
                  <div className="mt-1 font-mono text-lg font-bold text-[var(--status-warn)]">
                    x{bestCombo}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3">
                  <div className="font-mono text-[10px] text-[var(--text-muted)]">
                    DIJAWAB
                  </div>
                  <div className="mt-1 font-mono text-lg font-bold text-[var(--text-primary)]">
                    {answeredCount}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={startDrill}
                className="mt-6 inline-flex items-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-5 py-2.5 text-xs font-bold text-[var(--accent-fg)]"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Mulai Drill Baru</span>
              </button>

              {(onSwitchMode || onStartBossFight) && (
                <div className="mt-5 text-left">
                  <NextStepBar
                    testId="cram-next-step-bar"
                    eyebrow="Lanjut dari Drill H-1"
                    description={
                      answeredCount > 0 && correctCount / answeredCount >= 0.75
                        ? "Akurasi drillmu tinggi! Langsung validasi tuntas di Arena Boss Bab (+50 XP)."
                        : "Perkuat bagian yang masih meleset lewat Kuis Adaptif atau Peta Pos."
                    }
                    actionLabel={
                      answeredCount > 0 &&
                      correctCount / answeredCount >= 0.75 &&
                      onStartBossFight
                        ? "Tantang Boss Bab"
                        : "Lanjut Kuis Adaptif"
                    }
                    estimate="~3 mnt"
                    accent={
                      answeredCount > 0 && correctCount / answeredCount >= 0.75
                        ? "emerald"
                        : "blue"
                    }
                    onAction={() => {
                      if (
                        answeredCount > 0 &&
                        correctCount / answeredCount >= 0.75 &&
                        onStartBossFight
                      ) {
                        onStartBossFight();
                      } else {
                        onSwitchMode?.("quiz");
                      }
                    }}
                    secondaryLabel={onSwitchMode ? "Ke Peta Pos" : undefined}
                    onSecondaryAction={
                      onSwitchMode ? () => onSwitchMode("graph") : undefined
                    }
                  />
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
