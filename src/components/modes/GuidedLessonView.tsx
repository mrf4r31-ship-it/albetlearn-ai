"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createEmptyCard } from "ts-fsrs";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Crown,
  Eye,
  Flame,
  Layers,
  Lock,
  MessageSquare,
  Sparkles,
  StickyNote,
  Swords,
  X,
} from "lucide-react";
import {
  db,
  type ConceptEdge,
  type ConceptNode,
  type Flashcard,
  type QuizItem,
  type StudyModule,
} from "@/lib/db/dexie";
import {
  computeNodeVisualStatus,
  getPrerequisiteStatus,
  syncModuleMasteryGating,
  updateBktMastery,
  type NodeVisualStatus,
} from "@/lib/cognitive/bkt";
import {
  propagateFireCredit,
  type FirePropagationResult,
} from "@/lib/cognitive/fire";
import { Rating, scheduleFlashcardReview } from "@/lib/cognitive/fsrs";
import { RichContent } from "@/components/common/RichContent";
import { SpeakButton } from "@/components/common/SpeakButton";
import { ContextualExplain } from "@/components/common/ContextualExplain";
import { SelectionActionBar } from "@/components/common/SelectionActionBar";
import {
  playCorrect,
  playNodeUnlock,
  playTick,
  playWrong,
} from "@/lib/audio/soundEngine";
import { useSettingsStore } from "@/store/useSettingsStore";

interface GuidedLessonViewProps {
  activeModule: StudyModule;
  nodes: ConceptNode[];
  edges: ConceptEdge[];
  initialNodeId?: string | null;
  onSelectNodeChange?: (nodeId: string, nodeTitle: string) => void;
  onPracticeNode: (nodeId: string) => void;
  onStartBossFight?: () => void;
  onAskTutor?: (prompt: string) => void;
  onNodesUpdated: () => Promise<void>;
  onFirePropagated?: (res: FirePropagationResult) => void;
}

/**
 * Topologically orders module nodes (prerequisites first) so the learner
 * always progresses from foundations to advanced concepts.
 */
function orderNodesTopologically(
  nodes: ConceptNode[],
  edges: ConceptEdge[]
): ConceptNode[] {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();

  for (const n of nodes) {
    inDegree.set(n.id, 0);
    outgoing.set(n.id, []);
  }

  for (const e of edges) {
    if (!nodeMap.has(e.sourceNodeId) || !nodeMap.has(e.targetNodeId)) continue;
    if (e.sourceNodeId === e.targetNodeId) continue;
    outgoing.get(e.sourceNodeId)!.push(e.targetNodeId);
    inDegree.set(e.targetNodeId, (inDegree.get(e.targetNodeId) ?? 0) + 1);
  }

  const queue: ConceptNode[] = nodes
    .filter((n) => (inDegree.get(n.id) ?? 0) === 0)
    .sort((a, b) => a.createdAt - b.createdAt);

  const ordered: ConceptNode[] = [];
  const visited = new Set<string>();

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (visited.has(curr.id)) continue;
    visited.add(curr.id);
    ordered.push(curr);

    const nextIds = outgoing.get(curr.id) ?? [];
    for (const nextId of nextIds) {
      const deg = (inDegree.get(nextId) ?? 1) - 1;
      inDegree.set(nextId, deg);
      if (deg <= 0 && !visited.has(nextId)) {
        const nextNode = nodeMap.get(nextId);
        if (nextNode) queue.push(nextNode);
      }
    }
  }

  // Append any remaining nodes (in case of disconnected/cyclic legacy data)
  for (const n of nodes) {
    if (!visited.has(n.id)) ordered.push(n);
  }

  return ordered;
}

export function GuidedLessonView({
  activeModule,
  nodes,
  edges,
  initialNodeId,
  onSelectNodeChange,
  onPracticeNode,
  onStartBossFight,
  onAskTutor,
  onNodesUpdated,
  onFirePropagated,
}: GuidedLessonViewProps) {
  const { cognitive } = useSettingsStore();
  const awardXp = useSettingsStore((s) => s.awardXp);

  const gatingConfig = useMemo(
    () => ({
      masteryGating: cognitive.masteryGating,
      bktThreshold: cognitive.bktThreshold,
    }),
    [cognitive.masteryGating, cognitive.bktThreshold]
  );

  const orderedNodes = useMemo(
    () => orderNodesTopologically(nodes, edges),
    [nodes, edges]
  );

  const nodeMetaMap = useMemo(() => {
    const map = new Map<
      string,
      {
        status: NodeVisualStatus;
        unlocked: boolean;
        prereqs: ReturnType<typeof getPrerequisiteStatus>;
      }
    >();
    for (const n of orderedNodes) {
      const prereqs = getPrerequisiteStatus(n.id, nodes, edges, gatingConfig);
      const status = computeNodeVisualStatus(
        n,
        prereqs.unlocked,
        cognitive.bktThreshold
      );
      map.set(n.id, { status, unlocked: prereqs.unlocked, prereqs });
    }
    return map;
  }, [orderedNodes, nodes, edges, gatingConfig, cognitive.bktThreshold]);

  // Pick smart default step: initialNodeId -> misconception -> first active unmastered -> first node
  const smartDefaultNodeId = useMemo(() => {
    if (initialNodeId && orderedNodes.some((n) => n.id === initialNodeId)) {
      return initialNodeId;
    }
    const atRisk = orderedNodes.find((n) => n.hasMisconception);
    if (atRisk) return atRisk.id;
    const activeUnmastered = orderedNodes.find((n) => {
      const meta = nodeMetaMap.get(n.id);
      return (
        meta?.unlocked && n.masteryScore < cognitive.bktThreshold
      );
    });
    if (activeUnmastered) return activeUnmastered.id;
    return orderedNodes[0]?.id ?? null;
  }, [initialNodeId, orderedNodes, nodeMetaMap, cognitive.bktThreshold]);

  const [currentNodeId, setCurrentNodeId] = useState<string | null>(
    smartDefaultNodeId
  );

  // Sync if initialNodeId explicitly changes from outside (e.g., Clinic jump)
  const lastInitialRef = useRef<string | null | undefined>(initialNodeId);
  useEffect(() => {
    if (initialNodeId && initialNodeId !== lastInitialRef.current) {
      lastInitialRef.current = initialNodeId;
      if (orderedNodes.some((n) => n.id === initialNodeId)) {
        const id = window.requestAnimationFrame(() =>
          setCurrentNodeId(initialNodeId)
        );
        return () => window.cancelAnimationFrame(id);
      }
    }
  }, [initialNodeId, orderedNodes]);

  const activeNode = useMemo(() => {
    const found = orderedNodes.find((n) => n.id === currentNodeId);
    return found ?? orderedNodes[0] ?? null;
  }, [orderedNodes, currentNodeId]);

  const activeIndex = activeNode
    ? orderedNodes.findIndex((n) => n.id === activeNode.id)
    : 0;
  const activeMeta = activeNode ? nodeMetaMap.get(activeNode.id) ?? null : null;

  useEffect(() => {
    if (activeNode) {
      onSelectNodeChange?.(activeNode.id, activeNode.title);
    }
  }, [activeNode, onSelectNodeChange]);

  // Load node-specific quizzes & flashcards for Active Check-in
  const [nodeQuizzes, setNodeQuizzes] = useState<QuizItem[]>([]);
  const [nodeCards, setNodeCards] = useState<Flashcard[]>([]);
  const [checkIdx, setCheckIdx] = useState(0);
  const [pickedOption, setPickedOption] = useState<string | null>(null);
  const [cardRevealed, setCardRevealed] = useState(false);
  const [checkPassedMap, setCheckPassedMap] = useState<Record<string, boolean>>(
    {}
  );
  const [savedMistakeCardIds, setSavedMistakeCardIds] = useState<Set<string>>(
    new Set()
  );
  const [selfSummary, setSelfSummary] = useState("");
  const [personalNote, setPersonalNote] = useState("");
  const [noteStatus, setNoteStatus] = useState<"idle" | "saving" | "saved">(
    "idle"
  );
  const [completing, setCompleting] = useState(false);

  const noteTimerRef = useRef<number | null>(null);
  const activeNodeId = activeNode?.id ?? null;

  useEffect(() => {
    if (!activeNodeId) return;
    let active = true;

    const resetFrame = window.requestAnimationFrame(() => {
      if (!active) return;
      setCheckIdx(0);
      setPickedOption(null);
      setCardRevealed(false);
      setSelfSummary("");
    });

    Promise.all([
      db.nodes.get(activeNodeId),
      db.quizzes.where("nodeId").equals(activeNodeId).toArray(),
      db.flashcards.where("nodeId").equals(activeNodeId).toArray(),
    ])
      .then(([freshNode, qs, cs]) => {
        if (!active) return;
        const savedNote = freshNode?.personalNotes ?? "";
        setPersonalNote(savedNote);
        setNoteStatus(savedNote ? "saved" : "idle");
        const mcqFirst = [...qs].sort((a, b) => {
          const aChoice =
            Array.isArray(a.options) && a.options.length >= 2 ? 0 : 1;
          const bChoice =
            Array.isArray(b.options) && b.options.length >= 2 ? 0 : 1;
          if (aChoice !== bChoice) return aChoice - bChoice;
          return (b.misconceptionCount ?? 0) - (a.misconceptionCount ?? 0);
        });
        setNodeQuizzes(mcqFirst.slice(0, 3));
        setNodeCards(cs.slice(0, 3));
      })
      .catch(() => {
        if (!active) return;
        setNodeQuizzes([]);
        setNodeCards([]);
      });

    return () => {
      active = false;
      window.cancelAnimationFrame(resetFrame);
      if (noteTimerRef.current) {
        window.clearTimeout(noteTimerRef.current);
        noteTimerRef.current = null;
      }
    };
  }, [activeNodeId]);

  const handleNoteChange = (val: string) => {
    if (!activeNode) return;
    setPersonalNote(val);
    setNoteStatus("saving");
    if (noteTimerRef.current) window.clearTimeout(noteTimerRef.current);
    const targetId = activeNode.id;
    noteTimerRef.current = window.setTimeout(async () => {
      noteTimerRef.current = null;
      await db.nodes.update(targetId, {
        personalNotes: val,
        updatedAt: new Date().getTime(),
      });
      setNoteStatus("saved");
      await onNodesUpdated();
    }, 450);
  };

  // Interactive Quiz Check-in inside the concept lesson
  const mcqChecks = useMemo(
    () =>
      nodeQuizzes.filter((q) => Array.isArray(q.options) && q.options.length >= 2),
    [nodeQuizzes]
  );
  const activeCheckQuiz = mcqChecks[checkIdx] ?? null;
  const activeCheckCard = !activeCheckQuiz ? nodeCards[checkIdx] ?? null : null;

  const handleAnswerInlineQuiz = async (quiz: QuizItem, option: string) => {
    if (!activeNode || pickedOption !== null) return;
    const isCorrect =
      option.trim().toLowerCase() === quiz.correctAnswer.trim().toLowerCase();
    setPickedOption(option);

    const nowMs = new Date().getTime();
    if (isCorrect) {
      playCorrect(1);
      setCheckPassedMap((prev) => ({ ...prev, [activeNode.id]: true }));
      awardXp(10, "Cek Paham Konsep Bertahap", 1);
    } else {
      playWrong();
    }

    const freshNode = await db.nodes.get(activeNode.id);
    const bktBefore = freshNode?.masteryScore ?? activeNode.masteryScore;
    const bktAfter = updateBktMastery(bktBefore, isCorrect, {
      confidence: isCorrect ? "yakin" : "ragu",
    });

    await db.transaction("rw", [db.quizzes, db.nodes, db.studyLogs], async () => {
      await db.quizzes.update(quiz.id, {
        attempts: (quiz.attempts ?? 0) + 1,
        correctCount: (quiz.correctCount ?? 0) + (isCorrect ? 1 : 0),
        misconceptionCount: isCorrect
          ? Math.max(0, (quiz.misconceptionCount ?? 0) - 1)
          : (quiz.misconceptionCount ?? 0) + 1,
        lastMisconception: isCorrect
          ? quiz.lastMisconception
          : `Salah saat Cek Paham Bertahap: memilih "${option}"`,
        updatedAt: nowMs,
      });

      await db.nodes.update(activeNode.id, {
        masteryScore: Number(bktAfter.toFixed(4)),
        hasMisconception: isCorrect ? false : freshNode?.hasMisconception,
        lastReviewedAt: nowMs,
        updatedAt: nowMs,
      });

      await db.studyLogs.put({
        id: `log_guided_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
        moduleId: activeModule.id,
        nodeId: activeNode.id,
        itemId: quiz.id,
        mode: "graph",
        isCorrect,
        bktBefore,
        bktAfter,
        durationMs: 0,
        notes: "Cek Paham Interaktif (Belajar Bertahap)",
        createdAt: nowMs,
      });
    });

    if (isCorrect) {
      const fireRes = await propagateFireCredit({
        moduleId: activeModule.id,
        completedNodeId: activeNode.id,
        baseDelta: Math.max(0.12, bktAfter - bktBefore),
        fireEnabled: cognitive.fireEnabled,
        fireCreditWeightPercent: cognitive.fireCreditWeight,
        bktThreshold: cognitive.bktThreshold,
        masteryGating: cognitive.masteryGating,
      });
      if (!fireRes.applied) {
        await syncModuleMasteryGating(activeModule.id, gatingConfig);
      } else {
        onFirePropagated?.(fireRes);
      }
    }

    await onNodesUpdated();
  };

  const handleRateInlineCard = async (card: Flashcard, remembered: boolean) => {
    if (!activeNode) return;
    const now = new Date();
    const nowMs = now.getTime();
    if (remembered) {
      playCorrect(1);
      setCheckPassedMap((prev) => ({ ...prev, [activeNode.id]: true }));
      awardXp(8, "Cek Ingatan Bertahap", 1);
    } else {
      playWrong();
    }

    const freshCard = (await db.flashcards.get(card.id)) ?? card;
    const scheduled = scheduleFlashcardReview(
      freshCard,
      remembered ? Rating.Good : Rating.Again,
      cognitive.fsrsTargetRetention,
      now,
      activeModule.examDate
    );

    const freshNode = await db.nodes.get(activeNode.id);
    const bktBefore = freshNode?.masteryScore ?? activeNode.masteryScore;
    const bktAfter = updateBktMastery(bktBefore, remembered, {
      confidence: remembered ? "yakin" : "tebak",
    });

    await db.transaction(
      "rw",
      [db.flashcards, db.nodes, db.studyLogs],
      async () => {
        await db.flashcards.update(card.id, scheduled.updatedFields);
        await db.nodes.update(activeNode.id, {
          masteryScore: Number(bktAfter.toFixed(4)),
          hasMisconception: remembered ? false : freshNode?.hasMisconception,
          lastReviewedAt: nowMs,
          updatedAt: nowMs,
        });
        await db.studyLogs.put({
          id: `log_guided_fc_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
          moduleId: activeModule.id,
          nodeId: activeNode.id,
          itemId: card.id,
          mode: "recall",
          isCorrect: remembered,
          rating: remembered ? Rating.Good : Rating.Again,
          bktBefore,
          bktAfter,
          durationMs: 0,
          notes: "Cek Ingatan Kartu (Belajar Bertahap)",
          createdAt: nowMs,
        });
      }
    );

    await syncModuleMasteryGating(activeModule.id, gatingConfig);
    await onNodesUpdated();

    if (checkIdx + 1 < nodeCards.length) {
      setCheckIdx((i) => i + 1);
      setCardRevealed(false);
    }
  };

  const handleSaveMistakeToFlashcard = async (quiz: QuizItem) => {
    if (savedMistakeCardIds.has(quiz.id)) return;
    const now = new Date();
    const nowMs = now.getTime();
    const empty = createEmptyCard(now);
    await db.transaction("rw", [db.flashcards, db.modules], async () => {
      await db.flashcards.put({
        id: `${activeModule.id}__qfix_${quiz.id}_${nowMs}`,
        moduleId: activeModule.id,
        nodeId: quiz.nodeId,
        front: quiz.question,
        back: `${quiz.correctAnswer}\n\n${quiz.explanation}`,
        hint: `Perhatikan jebakan pada konsep ${activeNode?.title ?? activeModule.title}`,
        tags: ["dari-cek-paham"],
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
    setSavedMistakeCardIds((prev) => new Set(prev).add(quiz.id));
    playCorrect(1);
    await onNodesUpdated();
  };

  const handleCompleteAndNext = async () => {
    if (!activeNode || completing) return;
    setCompleting(true);
    try {
      const nowMs = new Date().getTime();
      const targetMastery = Math.max(
        activeNode.masteryScore,
        Math.min(1, Math.max(cognitive.bktThreshold + 0.05, 0.9))
      );
      const delta = Math.max(0.2, targetMastery - activeNode.masteryScore);

      // Save optional self-summary reflection into personal notes if provided
      const mergedNotes =
        selfSummary.trim().length > 0
          ? [personalNote.trim(), `Inti bahasaku: ${selfSummary.trim()}`]
              .filter(Boolean)
              .join("\n")
          : personalNote;

      await db.nodes.update(activeNode.id, {
        masteryScore: Number(targetMastery.toFixed(4)),
        hasMisconception: false,
        personalNotes: mergedNotes || activeNode.personalNotes,
        lastReviewedAt: nowMs,
        updatedAt: nowMs,
      });

      const fireRes = await propagateFireCredit({
        moduleId: activeModule.id,
        completedNodeId: activeNode.id,
        baseDelta: delta,
        fireEnabled: cognitive.fireEnabled,
        fireCreditWeightPercent: cognitive.fireCreditWeight,
        bktThreshold: cognitive.bktThreshold,
        masteryGating: cognitive.masteryGating,
      });

      if (!fireRes.applied) {
        await syncModuleMasteryGating(activeModule.id, gatingConfig);
      } else {
        onFirePropagated?.(fireRes);
      }

      await db.studyLogs.put({
        id: `log_guided_done_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
        moduleId: activeModule.id,
        nodeId: activeNode.id,
        mode: "graph",
        isCorrect: true,
        bktBefore: activeNode.masteryScore,
        bktAfter: Number(targetMastery.toFixed(4)),
        fireCreditApplied: fireRes.totalCredit,
        durationMs: 0,
        notes: "Selesai Konsep (Mode Belajar Bertahap)",
        createdAt: nowMs,
      });

      playNodeUnlock();
      const settingsState = useSettingsStore.getState();
      // Strict Rank Rule: manual step advance does not grant free Rank XP (earn XP via Cek Paham/Ingatan)
      settingsState.recordQuestProgress("session");

      await onNodesUpdated();

      // Auto-advance to the next step if available
      if (activeIndex + 1 < orderedNodes.length) {
        setCurrentNodeId(orderedNodes[activeIndex + 1].id);
      }
    } finally {
      setCompleting(false);
    }
  };

  if (!activeNode || !activeMeta) {
    return (
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-8 text-center text-sm text-[var(--text-secondary)]">
        Belum ada konsep pada modul ini.
      </div>
    );
  }

  const allMastered = orderedNodes.every(
    (n) => n.masteryScore >= cognitive.bktThreshold && !n.hasMisconception
  );
  const masteryPct = Math.round(activeNode.masteryScore * 100);
  const isNodePassed =
    Boolean(checkPassedMap[activeNode.id]) ||
    activeNode.masteryScore >= cognitive.bktThreshold;

  return (
    <div data-testid="guided-lesson-view" className="space-y-4">
      {/* Stepper Strip: Linear Path Through Prerequisites */}
      <div className="bento-card p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--highlight)]">
              Pos {activeIndex + 1} / {orderedNodes.length}
            </span>
            <span className="text-xs font-medium text-[var(--text-muted)]">
              Alur Prasyarat Terstruktur
            </span>
          </div>
          <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
            {orderedNodes.filter((n) => n.masteryScore >= cognitive.bktThreshold && !n.hasMisconception).length}/{orderedNodes.length} dikuasai
          </span>
        </div>

        <div className="albet-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {orderedNodes.map((n, idx) => {
            const m = nodeMetaMap.get(n.id);
            const isCurrent = n.id === activeNode.id;
            const status = m?.status ?? "learning";
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => {
                  playTick();
                  setCurrentNodeId(n.id);
                }}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  isCurrent
                    ? "border-[var(--accent-bg)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
                    : status === "mastered"
                      ? "border-[var(--status-ok)]/40 bg-[var(--status-ok-soft)] text-[var(--status-ok)]"
                      : status === "misconception"
                        ? "border-[var(--status-danger)]/45 bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                        : status === "locked"
                          ? "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-muted)] opacity-65"
                          : "border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                }`}
              >
                <span className="font-mono text-[10px]">
                  {status === "mastered" ? (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : status === "misconception" ? (
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : status === "locked" ? (
                    <Lock className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    `${idx + 1}.`
                  )}
                </span>
                <span className="max-w-[140px] truncate">{n.title}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Guided Lesson Card */}
      <article className="bento-card rpg-frame p-5 sm:p-6 space-y-5">
        {/* 3-Phase Structured Mini Stepper */}
        <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
          <span className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-semibold text-[var(--highlight)]">
            1. Pahami Inti
          </span>
          <span aria-hidden="true">→</span>
          <span
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold ${
              isNodePassed
                ? "bg-[var(--status-ok-soft)] text-[var(--status-ok)]"
                : "bg-[var(--surface-elevated)] text-[var(--text-secondary)]"
            }`}
          >
            2. Cek Paham
          </span>
          <span aria-hidden="true">→</span>
          <span
            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold ${
              personalNote.trim()
                ? "bg-[var(--status-ok-soft)] text-[var(--status-ok)]"
                : "bg-[var(--surface-elevated)] text-[var(--text-secondary)]"
            }`}
          >
            3. Catat &amp; Kuasai
          </span>
        </div>
        {/* Concept Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--divider-subtle)] pb-4">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase"
                style={{
                  backgroundColor:
                    activeMeta.status === "mastered"
                      ? "rgba(34,197,94,0.16)"
                      : activeMeta.status === "misconception"
                        ? "rgba(239,68,68,0.18)"
                        : activeMeta.status === "locked"
                          ? "rgba(100,116,139,0.22)"
                          : "rgba(56,189,248,0.16)",
                  color:
                    activeMeta.status === "mastered"
                      ? "#22c55e"
                      : activeMeta.status === "misconception"
                        ? "#ef4444"
                        : activeMeta.status === "locked"
                          ? "#94a3b8"
                          : "#38bdf8",
                }}
              >
                {activeMeta.status === "mastered"
                  ? "Mastered"
                  : activeMeta.status === "misconception"
                    ? "Miskonsepsi"
                    : activeMeta.status === "locked"
                      ? "Terkunci Prasyarat"
                      : "Aktif Dipelajari"}
              </span>
              <span className="font-mono text-[11px] font-semibold text-[var(--text-muted)]">
                Penguasaan {masteryPct}% · Bobot Ujian{" "}
                {activeNode.examWeight ?? activeNode.difficulty}/5
              </span>
            </div>
            <h2 className="text-lg font-extrabold tracking-tight text-[var(--text-primary)] sm:text-xl">
              {activeNode.title}
            </h2>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <SpeakButton
              text={`${activeNode.title}. ${activeNode.microLesson || activeNode.summary}`}
              defaultLang={activeModule.language === "en" ? "en-US" : "id-ID"}
              showLangPicker={activeModule.subjectDomain === "language"}
              compact
            />
            {onAskTutor && (
              <button
                type="button"
                data-testid="guided-ask-tutor-btn"
                onClick={() => {
                  playTick();
                  onAskTutor(
                    `Bantu saya memahami konsep "${activeNode.title}" dengan sangat jelas, berikan analogi kehidupan nyata, dan 1 jebakan yang sering muncul di ujian.`
                  );
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--highlight)]/45 bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-bold text-[var(--highlight)] transition-colors hover:bg-[var(--accent-soft)]"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Tanya Tutor</span>
              </button>
            )}
          </div>
        </div>

        {/* Locked Prerequisite Notice */}
        {!activeMeta.unlocked && (
          <div className="rounded-xl border border-amber-400/45 bg-amber-500/10 p-4 text-xs space-y-2">
            <div className="flex items-center gap-2 font-bold text-amber-300">
              <Lock className="h-4 w-4 shrink-0" />
              <span>
                Disarankan kuasai {activeMeta.prereqs.unmetCount} konsep prasyarat
                dulu
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {activeMeta.prereqs.prerequisites
                .filter((p) => !p.met)
                .map(({ node: prereq }) => (
                  <button
                    key={prereq.id}
                    type="button"
                    onClick={() => setCurrentNodeId(prereq.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-400/40 bg-[var(--surface-bg)] px-2.5 py-1 text-[11px] font-bold text-[var(--text-primary)] hover:border-[var(--highlight)]"
                  >
                    <span>Ke Prasyarat: {prereq.title}</span>
                    <ArrowRight className="h-3 w-3" />
                  </button>
                ))}
            </div>
          </div>
        )}

        {/* Active Misconception Alert */}
        {activeNode.hasMisconception && (
          <div className="rounded-xl border border-rose-500/50 bg-rose-500/10 p-3.5 text-xs">
            <div className="flex items-center gap-2 font-bold text-rose-400">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>Perbaikan Miskonsepsi Diperlukan</span>
            </div>
            <p className="mt-1 text-[var(--text-secondary)]">
              Kamu sempat salah dengan keyakinan tinggi di konsep ini. Baca ulang
              inti materi dengan teliti lalu jawab Cek Paham di bawah untuk
              menghapus tanda miskonsepsi.
            </p>
          </div>
        )}

        {/* STEP 1: Micro-Lesson + Worked Example (Highlight-to-Ask enabled!) */}
        <SelectionActionBar
          moduleId={activeModule.id}
          defaultNodeId={activeNode.id}
          onAskTutor={onAskTutor}
          onDataUpdated={onNodesUpdated}
        >
          <div className="space-y-4">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 sm:p-5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-extrabold uppercase tracking-widest text-[var(--highlight)]">
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>1 · Inti Konsep (Blok teks untuk Tanya Tutor / +Flashcard)</span>
                </span>
              </div>
              <div className="text-sm leading-relaxed text-[var(--text-primary)] sm:text-[15px]">
                <RichContent
                  content={activeNode.microLesson || activeNode.summary}
                />
              </div>
            </div>

            {(activeNode.workedExample || activeNode.keyPoints[0]) && (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-4 sm:p-5 space-y-2">
                <div className="flex items-center gap-1.5 font-mono text-[10px] font-extrabold uppercase tracking-widest text-amber-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Contoh Nyata &amp; Penerapan</span>
                </div>
                <div className="text-sm leading-relaxed text-[var(--text-secondary)]">
                  <RichContent
                    content={
                      activeNode.workedExample || activeNode.keyPoints[0]
                    }
                  />
                </div>
              </div>
            )}
          </div>
        </SelectionActionBar>

        {/* Instant Simplify / Analogy Explainer */}
        <ContextualExplain
          key={`guided_explain_${activeNode.id}`}
          topicTitle={activeNode.title}
          content={`${activeNode.microLesson || activeNode.summary}\n\n${activeNode.workedExample || ""}`}
          subjectDomain={activeModule.subjectDomain}
          language={activeModule.language}
        />

        {/* STEP 2: Inline Active Check-in (Quiz MCQ / Flashcard / Self-Recall) */}
        <section
          data-testid="guided-active-check"
          className="rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] p-4 sm:p-5 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--accent-soft)] font-mono text-xs font-bold text-[var(--highlight)]">
                2
              </span>
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  Cek Paham Aktif
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Uji langsung sebelum lanjut ke pos berikutnya.
                </p>
              </div>
            </div>
            {isNodePassed && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-ok)]/40 bg-[var(--status-ok-soft)] px-2.5 py-0.5 font-mono text-[10px] font-bold text-[var(--status-ok)]">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                <span>Teruji</span>
              </span>
            )}
          </div>

          {activeCheckQuiz ? (
            <div className="space-y-3">
              <div className="text-sm font-bold leading-snug text-[var(--text-primary)]">
                <RichContent content={activeCheckQuiz.question} />
              </div>

              <div className="grid grid-cols-1 gap-2">
                {(activeCheckQuiz.options ?? []).map((opt, idx) => {
                  const isPicked = pickedOption === opt;
                  const isCorrectOpt =
                    opt.trim().toLowerCase() ===
                    activeCheckQuiz.correctAnswer.trim().toLowerCase();
                  const revealed = pickedOption !== null;
                  const letter = String.fromCharCode(65 + idx);
                  return (
                    <button
                      key={`${activeCheckQuiz.id}_opt_${idx}`}
                      type="button"
                      disabled={revealed}
                      onClick={() =>
                        void handleAnswerInlineQuiz(activeCheckQuiz, opt)
                      }
                      className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-all ${
                        revealed
                          ? isCorrectOpt
                            ? "border-emerald-400 bg-emerald-500/15 text-emerald-200"
                            : isPicked
                              ? "border-rose-400 bg-rose-500/15 text-rose-200"
                              : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-muted)] opacity-65"
                          : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-primary)] hover:border-[var(--highlight)]"
                      }`}
                    >
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-current/30 font-mono text-[10px] font-bold">
                        {letter}
                      </span>
                      <span className="flex-1 leading-relaxed">
                        <RichContent content={opt} />
                      </span>
                    </button>
                  );
                })}
              </div>

              {pickedOption !== null && (() => {
                const correct =
                  pickedOption.trim().toLowerCase() ===
                  activeCheckQuiz.correctAnswer.trim().toLowerCase();
                return (
                  <div
                    className={`rounded-xl border p-3.5 text-xs space-y-2.5 ${
                      correct
                        ? "border-emerald-400/50 bg-emerald-500/10"
                        : "border-rose-400/50 bg-rose-500/10"
                    }`}
                  >
                    <div
                      className={`font-bold ${
                        correct ? "text-emerald-300" : "text-rose-300"
                      }`}
                    >
                      {correct
                        ? "Tepat sekali! (+10 XP · BKT & FIRe diperbarui)"
                        : `Belum tepat — kunci jawaban: ${activeCheckQuiz.correctAnswer}`}
                    </div>
                    <div className="leading-relaxed text-[var(--text-secondary)]">
                      <RichContent content={activeCheckQuiz.explanation} />
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {!correct && (
                        <>
                          <button
                            type="button"
                            disabled={savedMistakeCardIds.has(activeCheckQuiz.id)}
                            onClick={() =>
                              void handleSaveMistakeToFlashcard(activeCheckQuiz)
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/50 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-bold text-emerald-300 disabled:opacity-60"
                          >
                            <Layers className="h-3 w-3" />
                            <span>
                              {savedMistakeCardIds.has(activeCheckQuiz.id)
                                ? "Tersimpan di Flashcard ✓"
                                : "+ Jadikan Flashcard Pengingat"}
                            </span>
                          </button>
                          {onAskTutor && (
                            <button
                              type="button"
                              onClick={() =>
                                onAskTutor(
                                  `Saya salah menjawab soal cek paham di konsep "${activeNode.title}".\nSoal: ${activeCheckQuiz.question}\nJawaban saya: ${pickedOption}\nJawaban benar: ${activeCheckQuiz.correctAnswer}\n\nTolong jelaskan kenapa pilihan saya salah dan bagaimana cara cepat membedakannya!`
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--highlight)]/50 bg-[var(--accent-soft)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--highlight)]"
                            >
                              <MessageSquare className="h-3 w-3" />
                              <span>Tanya Tutor Kenapa Salah</span>
                            </button>
                          )}
                        </>
                      )}
                      {checkIdx + 1 < mcqChecks.length && (
                        <button
                          type="button"
                          onClick={() => {
                            setCheckIdx((i) => i + 1);
                            setPickedOption(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--text-primary)]"
                        >
                          <span>Soal Cek Lainnya</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : activeCheckCard ? (
            <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4">
              <div className="text-sm font-bold text-[var(--text-primary)]">
                <RichContent
                  content={activeCheckCard.front}
                  clozeMode={cardRevealed ? "reveal" : "hide"}
                />
              </div>
              {!cardRevealed ? (
                <button
                  type="button"
                  onClick={() => {
                    playTick();
                    setCardRevealed(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-bg)] px-3.5 py-2 text-xs font-bold text-white hover:bg-[var(--accent-hover)]"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>Cek Jawaban Kartu</span>
                </button>
              ) : (
                <div className="space-y-3 border-t border-[var(--divider-subtle)] pt-3">
                  <div className="text-xs leading-relaxed text-[var(--text-primary)]">
                    <RichContent
                      content={activeCheckCard.back}
                      clozeMode="reveal"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void handleRateInlineCard(activeCheckCard, false)
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/50 bg-rose-500/12 px-3 py-2 text-xs font-bold text-rose-300"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>Belum Ingat</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleRateInlineCard(activeCheckCard, true)
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-300"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Ingat &amp; Paham (+8 XP)</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <label
                htmlFor="guided-self-summary"
                className="block text-xs font-semibold text-[var(--text-secondary)]"
              >
                Tulis 1 kalimat inti konsep ini dengan bahasamu sendiri (otomatis
                tersimpan ke catatan pribadi):
              </label>
              <textarea
                id="guided-self-summary"
                rows={2}
                value={selfSummary}
                onChange={(e) => setSelfSummary(e.target.value)}
                placeholder="Intinya, konsep ini menjelaskan bahwa..."
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none"
              />
            </div>
          )}
        </section>

        {/* STEP 3: Personal Notes Auto-Save */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <label
              htmlFor="guided-personal-note"
              className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]"
            >
              <StickyNote className="h-3.5 w-3.5" />
              <span>Catatan Pribadi Konsep Ini</span>
            </label>
            <span className="font-mono text-[10px] text-[var(--text-muted)]">
              {noteStatus === "saving"
                ? "Menyimpan..."
                : noteStatus === "saved"
                  ? "Tersimpan otomatis"
                  : "Auto-save"}
            </span>
          </div>
          <textarea
            id="guided-personal-note"
            rows={2}
            value={personalNote}
            onChange={(e) => handleNoteChange(e.target.value)}
            placeholder="Catat rumus kunci, singkatan hafalan, atau poin penting dosen..."
            className="w-full resize-none rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none"
          />
        </div>

        {/* Footer Navigation Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--divider-subtle)] pt-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={activeIndex <= 0}
              onClick={() => {
                playTick();
                setCurrentNodeId(orderedNodes[activeIndex - 1].id);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-xs font-bold text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-35"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Sebelumnya</span>
            </button>

            <button
              type="button"
              disabled={!activeMeta.unlocked}
              onClick={() => onPracticeNode(activeNode.id)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-xs font-bold text-[var(--text-primary)] hover:border-[var(--highlight)] disabled:opacity-40"
            >
              <Layers className="h-3.5 w-3.5 text-[var(--highlight)]" />
              <span>Latih Kartu ({nodeCards.length})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeIndex + 1 < orderedNodes.length && (
              <button
                type="button"
                onClick={() => {
                  playTick();
                  setCurrentNodeId(orderedNodes[activeIndex + 1].id);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <span>Lewati</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              data-testid="guided-complete-next-btn"
              disabled={!activeMeta.unlocked || completing}
              onClick={() => void handleCompleteAndNext()}
              className="btn-primary min-h-[40px] px-4 text-xs"
            >
              {cognitive.fireEnabled && (
                <Flame className="h-3.5 w-3.5 text-[var(--status-warn)]" aria-hidden="true" />
              )}
              <span>
                {activeIndex + 1 < orderedNodes.length
                  ? "Kuasai & Lanjut Pos Berikutnya"
                  : "Tandai Pos Terakhir Selesai"}
              </span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </article>

      {/* Completion Celebration Banner when all concepts mastered */}
      {allMastered && onStartBossFight && (
        <div className="bento-card rpg-frame flex flex-col gap-3 border-[var(--status-warn)]/50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--status-warn-soft)] text-[var(--status-warn)]">
              <Crown className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <div className="text-sm font-bold text-[var(--text-primary)]">
                Semua {orderedNodes.length} Pos Dikuasai!
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                Uji ketahanan ingatanmu di Arena Boss Bab.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              playTick();
              onStartBossFight();
            }}
            className="btn-primary min-h-[40px] shrink-0 text-xs"
          >
            <Swords className="h-4 w-4" aria-hidden="true" />
            <span>Tantang Boss Bab</span>
          </button>
        </div>
      )}
    </div>
  );
}
