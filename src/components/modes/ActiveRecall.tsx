"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Eye,
  Flame,
  HelpCircle,
  Layers,
  Lightbulb,
  Network,
  RotateCcw,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type Flashcard,
  type StudyModule,
} from "@/lib/db/dexie";
import {
  isNodeUnlocked,
  syncModuleMasteryGating,
  updateBktMastery,
  type ConfidenceLevel,
} from "@/lib/cognitive/bkt";
import { propagateFireCredit } from "@/lib/cognitive/fire";
import {
  Rating,
  State,
  confidenceToNumeric,
  mapOutcomeToFsrsGrade,
  previewFlashcardIntervals,
  scheduleFlashcardReview,
  type Grade,
} from "@/lib/cognitive/fsrs";
import {
  RichContent,
  extractClozeAnswers,
  hasClozeSyntax,
} from "@/components/common/RichContent";
import { SpeakButton } from "@/components/common/SpeakButton";
import { useSettingsStore } from "@/store/useSettingsStore";

interface QueueItem {
  queueKey: string;
  card: Flashcard;
  isMisconceptionRetry: boolean;
}

interface ActiveRecallProps {
  activeModule: StudyModule | null;
  allModulesMode?: boolean;
  focusNodeId: string | null;
  onClearFocusNode: () => void;
  onExitAllModulesMode?: () => void;
  onOpenGraph: () => void;
  onDataUpdated: () => Promise<void>;
}

const CONFIDENCE_OPTIONS: {
  id: ConfidenceLevel;
  label: string;
  hint: string;
  icon: typeof HelpCircle;
}[] = [
  { id: "tebak", label: "Tebak", hint: "Ragu berat / menebak", icon: HelpCircle },
  { id: "ragu", label: "Ragu", hint: "Ingat sebagian", icon: AlertCircle },
  { id: "yakin", label: "Yakin", hint: "Mantap & pasti", icon: ShieldCheck },
];

function stateLabel(state: State): string {
  switch (state) {
    case State.New:
      return "Baru";
    case State.Learning:
      return "Belajar";
    case State.Review:
      return "Review";
    case State.Relearning:
      return "Ulang";
    default:
      return "Kartu";
  }
}

export function ActiveRecall({
  activeModule,
  allModulesMode = false,
  focusNodeId,
  onClearFocusNode,
  onExitAllModulesMode,
  onOpenGraph,
  onDataUpdated,
}: ActiveRecallProps) {
  const { cognitive, appearance } = useSettingsStore();

  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [lockedCardCount, setLockedCardCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const [isFlipped, setIsFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [selectedConfidence, setSelectedConfidence] =
    useState<ConfidenceLevel | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Live feedback banners
  const [misconceptionAlert, setMisconceptionAlert] = useState<string | null>(
    null
  );
  const [fireNotice, setFireNotice] = useState<string | null>(null);
  const [lastOutcomeBadge, setLastOutcomeBadge] = useState<string | null>(null);

  // Session counters
  const [reviewedCount, setReviewedCount] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [misconceptionsCaught, setMisconceptionsCaught] = useState(0);
  const [sessionId, setSessionId] = useState(0);

  const cardShownAtRef = useRef<number>(0);

  const activeModuleId = activeModule?.id ?? null;

  const buildQueue = useCallback(async () => {
    const [modCards, modNodes, modEdges] = allModulesMode
      ? await Promise.all([
          db.flashcards.toArray(),
          db.nodes.toArray(),
          db.edges.toArray(),
        ])
      : activeModuleId
        ? await Promise.all([
            db.flashcards.where("moduleId").equals(activeModuleId).toArray(),
            db.nodes.where("moduleId").equals(activeModuleId).toArray(),
            db.edges.where("moduleId").equals(activeModuleId).toArray(),
          ])
        : [[], [], []];

    const gatingConfig = {
      masteryGating: cognitive.masteryGating,
      bktThreshold: cognitive.bktThreshold,
    };

    const nodeLookup = new Map(modNodes.map((n) => [n.id, n]));

    const unlockedNodeIds = new Set(
      modNodes
        .filter((n) => isNodeUnlocked(n.id, modNodes, modEdges, gatingConfig))
        .map((n) => n.id)
    );

    const filteredByFocus = focusNodeId
      ? modCards.filter((c) => c.nodeId === focusNodeId)
      : modCards;

    let locked = 0;
    const eligible = filteredByFocus.filter((card) => {
      if (!cognitive.masteryGating || focusNodeId || allModulesMode) return true;
      const ok = unlockedNodeIds.has(card.nodeId);
      if (!ok) locked += 1;
      return ok;
    });

    // Prioritize misconception nodes & overdue/due cards first
    const nowMs = Date.now();
    eligible.sort((a, b) => {
      const aMisc = nodeLookup.get(a.nodeId)?.hasMisconception ? 0 : 1;
      const bMisc = nodeLookup.get(b.nodeId)?.hasMisconception ? 0 : 1;
      if (aMisc !== bMisc) return aMisc - bMisc;

      const aDue = new Date(a.due).getTime();
      const bDue = new Date(b.due).getTime();
      const aOverdue = aDue <= nowMs ? 0 : 1;
      const bOverdue = bDue <= nowMs ? 0 : 1;
      if (aOverdue !== bOverdue) return aOverdue - bOverdue;
      return aDue - bDue;
    });

    const items: QueueItem[] = eligible.map((card, i) => ({
      queueKey: `${card.id}__init_${i}`,
      card,
      isMisconceptionRetry: Boolean(
        allModulesMode && nodeLookup.get(card.nodeId)?.hasMisconception
      ),
    }));

    return { modNodes, modEdges, items, locked };
  }, [
    activeModuleId,
    allModulesMode,
    focusNodeId,
    cognitive.masteryGating,
    cognitive.bktThreshold,
  ]);

  useEffect(() => {
    let active = true;
    buildQueue()
      .then(({ modNodes, items, locked }) => {
        if (!active) return;
        setNodes(modNodes);
        setQueue(items);
        setLockedCardCount(locked);
        setIsFlipped(false);
        setShowHint(false);
        setSelectedConfidence(null);
        setMisconceptionAlert(null);
        setFireNotice(null);
        setLastOutcomeBadge(null);
        setReviewedCount(0);
        setCorrectCount(0);
        setMisconceptionsCaught(0);
        setLoading(false);
        cardShownAtRef.current = Date.now();
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [buildQueue, sessionId]);

  const currentItem = queue[0] ?? null;

  const nodeMap = useMemo(
    () => new Map<string, ConceptNode>(nodes.map((n) => [n.id, n])),
    [nodes]
  );

  const currentNode = currentItem
    ? nodeMap.get(currentItem.card.nodeId) ?? null
    : null;

  const focusedNode = focusNodeId ? nodeMap.get(focusNodeId) ?? null : null;

  // Live interval preview for the active card based on Settings targetRetention
  const intervalPreview = useMemo(() => {
    if (!currentItem) return null;
    return previewFlashcardIntervals(
      currentItem.card,
      cognitive.fsrsTargetRetention
    );
  }, [currentItem, cognitive.fsrsTargetRetention]);

  const calibrationRequired = cognitive.confidenceCalibration;
  const canReveal = !calibrationRequired || selectedConfidence !== null;

  const handleReveal = () => {
    if (!canReveal) return;
    setIsFlipped(true);
  };

  const commitReview = async (
    isCorrect: boolean,
    explicitGrade?: Grade
  ) => {
    if (!currentItem || submitting) return;
    setSubmitting(true);

    try {
      const now = new Date();
      const nowMs = now.getTime();
      const durationMs = Math.max(0, nowMs - (cardShownAtRef.current || nowMs));
      const confidence = calibrationRequired ? selectedConfidence : null;

      const mapping = mapOutcomeToFsrsGrade(isCorrect, confidence);
      const grade: Grade = explicitGrade ?? mapping.grade;
      const isActiveMisconception =
        !isCorrect && confidence === "yakin";

      // 1. Update FSRS card schedule in AlbetLearnDB
      const scheduled = scheduleFlashcardReview(
        currentItem.card,
        grade,
        cognitive.fsrsTargetRetention,
        now
      );

      await db.flashcards.update(currentItem.card.id, scheduled.updatedFields);

      // 2. Update BKT Mastery & Misconception flag on ConceptNode
      const latestNode = await db.nodes.get(currentItem.card.nodeId);
      let bktBefore = latestNode?.masteryScore ?? 0;
      let bktAfter = bktBefore;
      let fireCreditApplied = 0;

      const cardModuleId = currentItem.card.moduleId;

      if (latestNode) {
        bktBefore = latestNode.masteryScore;
        bktAfter = updateBktMastery(bktBefore, isCorrect, { confidence });

        const nextHasMisconception = isActiveMisconception
          ? true
          : isCorrect && (confidence !== "tebak" || bktAfter >= cognitive.bktThreshold)
            ? false
            : latestNode.hasMisconception;

        await db.nodes.update(latestNode.id, {
          masteryScore: bktAfter,
          hasMisconception: nextHasMisconception,
          misconceptionCount: isActiveMisconception
            ? (latestNode.misconceptionCount ?? 0) + 1
            : latestNode.misconceptionCount ?? 0,
          lastReviewedAt: nowMs,
          updatedAt: nowMs,
        });

        // 3. Propagate FIRe credit upstream on mastery gain
        if (isCorrect && bktAfter > bktBefore) {
          const fireRes = await propagateFireCredit({
            moduleId: cardModuleId,
            completedNodeId: latestNode.id,
            baseDelta: bktAfter - bktBefore,
            fireEnabled: cognitive.fireEnabled,
            fireCreditWeightPercent: cognitive.fireCreditWeight,
            bktThreshold: cognitive.bktThreshold,
            masteryGating: cognitive.masteryGating,
          });
          fireCreditApplied = fireRes.totalCredit;
          if (fireRes.applied) {
            setFireNotice(
              `FIRe +${Math.round(fireRes.totalCredit * 100)}% mengalir ke ${fireRes.affectedNodes.length} prasyarat`
            );
          } else {
            setFireNotice(null);
            await syncModuleMasteryGating(cardModuleId, {
              masteryGating: cognitive.masteryGating,
              bktThreshold: cognitive.bktThreshold,
            });
          }
        } else {
          setFireNotice(null);
          await syncModuleMasteryGating(cardModuleId, {
            masteryGating: cognitive.masteryGating,
            bktThreshold: cognitive.bktThreshold,
          });
        }
      }

      // 4. Write StudyLog to AlbetLearnDB
      await db.studyLogs.put({
        id: `log_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
        moduleId: cardModuleId,
        nodeId: currentItem.card.nodeId,
        itemId: currentItem.card.id,
        mode: "recall",
        isCorrect,
        rating: grade,
        confidence: confidenceToNumeric(confidence),
        bktBefore,
        bktAfter,
        fireCreditApplied,
        durationMs,
        notes: mapping.diagnosisLabel,
        createdAt: nowMs,
      });

      // 5. Update session queue — Misconception Loop re-inserts 2 steps ahead
      const updatedCard: Flashcard = {
        ...currentItem.card,
        ...scheduled.updatedFields,
      };

      setQueue((prev) => {
        const remaining = prev.slice(1);
        if (isActiveMisconception && cognitive.misconceptionLoop) {
          const insertIndex = Math.min(remaining.length, 2);
          const reinserted: QueueItem = {
            queueKey: `${updatedCard.id}__misc_${nowMs}`,
            card: updatedCard,
            isMisconceptionRetry: true,
          };
          const nextQueue = [...remaining];
          nextQueue.splice(insertIndex, 0, reinserted);
          return nextQueue;
        }
        return remaining;
      });

      if (isActiveMisconception) {
        setMisconceptionsCaught((c) => c + 1);
        setMisconceptionAlert(
          cognitive.misconceptionLoop
            ? "Miskonsepsi Aktif (Salah + Yakin)! Node ditandai merah dan kartu disisipkan ulang 2 langkah lagi."
            : "Miskonsepsi Aktif (Salah + Yakin)! Node ditandai merah di Knowledge Graph."
        );
      } else {
        setMisconceptionAlert(null);
      }

      setLastOutcomeBadge(
        `${mapping.diagnosisLabel} → ${mapping.ratingLabel} (${scheduled.intervalLabel})`
      );
      setReviewedCount((c) => c + 1);
      if (isCorrect) setCorrectCount((c) => c + 1);

      // Refresh local nodes & global DB counters
      const refreshedNodes = allModulesMode
        ? await db.nodes.toArray()
        : activeModule
          ? await db.nodes.where("moduleId").equals(activeModule.id).toArray()
          : [];
      setNodes(refreshedNodes);
      await onDataUpdated();

      // Reset card UI state for next item
      setIsFlipped(false);
      setShowHint(false);
      setSelectedConfidence(null);
      cardShownAtRef.current = Date.now();
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-[420px] items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-xs text-[var(--text-secondary)]">
        Menyiapkan antrean kartu FSRS dari AlbetLearnDB...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Queue Telemetry & Node Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-mono">
            <Layers className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <strong className="text-[var(--text-primary)]">{queue.length}</strong>{" "}
            <span className="text-[var(--text-secondary)]">tersisa</span>
          </span>
          <span className="font-mono text-[var(--text-secondary)]">
            Selesai:{" "}
            <strong className="text-[var(--text-primary)]">{reviewedCount}</strong>
          </span>
          {misconceptionsCaught > 0 && (
            <span className="inline-flex items-center gap-1 rounded-md bg-[rgba(239,68,68,0.16)] px-2 py-0.5 font-mono text-[11px] font-bold text-[#ef4444]">
              <AlertTriangle className="h-3 w-3" />
              {misconceptionsCaught} miskonsepsi
            </span>
          )}
          {lockedCardCount > 0 && (
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              ({lockedCardCount} kartu terkunci Mastery Gating)
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {allModulesMode && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-bg)] bg-[var(--surface-bg)] px-2.5 py-1 text-[11px] font-bold text-[var(--text-primary)]">
              <span>Sesi Hari Ini (Semua Modul)</span>
              {onExitAllModulesMode && (
                <button
                  type="button"
                  onClick={onExitAllModulesMode}
                  aria-label="Kembali ke satu modul"
                  className="rounded p-0.5 hover:bg-[var(--surface-hover)]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          )}
          {focusedNode && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-bg)] bg-[var(--surface-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)]">
              <span className="max-w-[160px] truncate">
                Fokus: {focusedNode.title}
              </span>
              <button
                type="button"
                onClick={onClearFocusNode}
                aria-label="Hapus filter node"
                className="rounded p-0.5 hover:bg-[var(--surface-hover)]"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}
          <span className="font-mono text-[11px] text-[var(--text-muted)]">
            Retensi {Math.round(cognitive.fsrsTargetRetention * 100)}%
          </span>
        </div>
      </div>

      {/* Misconception Alert Banner */}
      <AnimatePresence>
        {misconceptionAlert && (
          <motion.div
            initial={appearance.reducedMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="flex items-start justify-between gap-3 rounded-xl border-2 border-[#ef4444] bg-[rgba(239,68,68,0.12)] px-4 py-3 text-xs"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#ef4444]" />
              <span className="font-semibold text-[var(--text-primary)]">
                {misconceptionAlert}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMisconceptionAlert(null)}
              className="rounded p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Last FSRS Outcome & FIRe Mini Strip */}
      {(lastOutcomeBadge || fireNotice) && !misconceptionAlert && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-4 py-2 text-[11px]">
          {lastOutcomeBadge && (
            <span className="font-mono text-[var(--text-secondary)]">
              {lastOutcomeBadge}
            </span>
          )}
          {fireNotice && (
            <span className="inline-flex items-center gap-1 font-mono font-semibold text-[#f59e0b]">
              <Flame className="h-3.5 w-3.5" />
              {fireNotice}
            </span>
          )}
        </div>
      )}

      {/* Main Flashcard Stage or Session Complete */}
      {!currentItem ? (
        <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border-strong)] bg-[var(--accent-bg)] text-[var(--accent-fg)]">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-[var(--text-primary)]">
            {reviewedCount > 0
              ? "Sesi Active Recall Selesai!"
              : "Tidak Ada Kartu Tersedia"}
          </h2>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
            {reviewedCount > 0
              ? `${reviewedCount} kartu ditinjau · Akurasi ${Math.round(
                  (correctCount / reviewedCount) * 100
                )}% · ${misconceptionsCaught} miskonsepsi terdeteksi.`
              : lockedCardCount > 0
                ? "Semua kartu tersisa masih terkunci oleh Mastery Gating. Kuasai node prasyarat di Knowledge Graph terlebih dahulu."
                : "Modul ini belum memiliki kartu flashcard."}
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            {focusNodeId && (
              <button
                type="button"
                onClick={onClearFocusNode}
                className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)]"
              >
                <span>Tampilkan Semua Kartu Modul</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSessionId((s) => s + 1)}
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2 text-xs font-bold text-[var(--accent-fg)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Ulangi Sesi</span>
            </button>
            <button
              type="button"
              onClick={onOpenGraph}
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)]"
            >
              <Network className="h-3.5 w-3.5" />
              <span>Lihat Knowledge Graph</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="mx-auto w-full max-w-3xl space-y-4">
          {/* Flip Card Container */}
          <div style={{ perspective: 1200 }}>
            <motion.div
              key={`${currentItem.queueKey}-${isFlipped ? "back" : "front"}`}
              initial={
                appearance.reducedMotion
                  ? { opacity: 1 }
                  : { opacity: 0.25, rotateY: isFlipped ? -18 : 18 }
              }
              animate={
                appearance.reducedMotion
                  ? { opacity: 1 }
                  : { opacity: 1, rotateY: 0 }
              }
              transition={{
                duration: appearance.reducedMotion ? 0 : 0.24,
                ease: "easeOut",
              }}
              className={`min-h-[290px] flex flex-col justify-between rounded-2xl border-2 bg-[var(--surface-panel)] p-6 sm:p-8 ${
                currentItem.isMisconceptionRetry
                  ? "border-[#ef4444]"
                  : "border-[var(--border-strong)]"
              }`}
            >
              {/* Card Header Meta */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {currentNode && (
                    <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)]">
                      {currentNode.title}
                    </span>
                  )}
                  <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                    {stateLabel(currentItem.card.state)} · reps {currentItem.card.reps}
                  </span>
                  {currentItem.isMisconceptionRetry && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[rgba(239,68,68,0.18)] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#ef4444]">
                      <AlertTriangle className="h-3 w-3" />
                      Loop Miskonsepsi
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <SpeakButton
                    text={isFlipped ? currentItem.card.back : currentItem.card.front}
                    defaultLang={
                      activeModule?.language === "en" ? "en-US" : "id-ID"
                    }
                    showLangPicker={activeModule?.subjectDomain === "language"}
                    compact
                  />
                  <span className="font-mono text-[10px] uppercase tracking-widest text-[var(--text-muted)]">
                    {isFlipped ? "Jawaban" : "Pertanyaan"}
                  </span>
                </div>
              </div>

              {/* Card Body (Supports Markdown, KaTeX, Code Blocks & Cloze Deletion {{...}}) */}
              <div className="my-6">
                {!isFlipped ? (
                  <>
                    {hasClozeSyntax(currentItem.card.front) && (
                      <span className="mb-2 inline-block rounded-md border border-[var(--border-strong)] bg-[var(--surface-bg)] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                        Cloze Deletion
                      </span>
                    )}
                    <div className="text-lg font-bold leading-snug text-[var(--text-primary)] sm:text-xl">
                      <RichContent
                        content={currentItem.card.front}
                        clozeMode="hide"
                      />
                    </div>

                    {currentItem.card.hint && (
                      <div className="mt-4">
                        {showHint ? (
                          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
                            <span className="font-semibold text-[var(--text-primary)]">
                              Petunjuk:{" "}
                            </span>
                            {currentItem.card.hint}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setShowHint(true)}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          >
                            <Lightbulb className="h-3.5 w-3.5" />
                            <span>Tampilkan Petunjuk</span>
                          </button>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="space-y-4">
                    <div className="text-xs text-[var(--text-muted)]">
                      <RichContent
                        content={currentItem.card.front}
                        clozeMode="reveal"
                      />
                    </div>
                    {hasClozeSyntax(currentItem.card.front) && (
                      <div className="flex flex-wrap gap-1.5">
                        {extractClozeAnswers(currentItem.card.front).map(
                          (ans, idx) => (
                            <span
                              key={`${ans}_${idx}`}
                              className="rounded-lg border border-[#22c55e] bg-[rgba(34,197,94,0.14)] px-2.5 py-1 font-mono text-xs font-bold text-[#22c55e]"
                            >
                              {ans}
                            </span>
                          )
                        )}
                      </div>
                    )}
                    <div className="border-t border-[var(--border-subtle)] pt-4 text-base font-semibold leading-relaxed text-[var(--text-primary)] sm:text-lg">
                      <RichContent
                        content={currentItem.card.back}
                        clozeMode="reveal"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Card Footer Status */}
              <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3 text-[11px] text-[var(--text-muted)]">
                {currentNode ? (
                  <span className="font-mono">
                    Mastery node: {Math.round(currentNode.masteryScore * 100)}%
                  </span>
                ) : (
                  <span />
                )}
                {selectedConfidence && (
                  <span className="font-mono font-semibold text-[var(--text-primary)] uppercase">
                    Keyakinan: {selectedConfidence}
                  </span>
                )}
              </div>
            </motion.div>
          </div>

          {/* Controls Below Card */}
          {!isFlipped ? (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 sm:p-5 space-y-4">
              {calibrationRequired && (
                <div>
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-xs font-bold text-[var(--text-primary)]">
                      Pilih Tingkat Keyakinan Sebelum Membuka Jawaban *
                    </span>
                    <span className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
                      Confidence Calibration
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {CONFIDENCE_OPTIONS.map((opt) => {
                      const Icon = opt.icon;
                      const active = selectedConfidence === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSelectedConfidence(opt.id)}
                          className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-3 py-3 text-center transition-colors ${
                            active
                              ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                              : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                          <span className="text-xs font-bold">{opt.label}</span>
                          <span className="hidden sm:block text-[10px] opacity-80">
                            {opt.hint}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={!canReveal}
                onClick={handleReveal}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-3 text-sm font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-35"
              >
                <Eye className="h-4 w-4" />
                <span>
                  {canReveal
                    ? "Buka Jawaban"
                    : "Pilih Tebak / Ragu / Yakin untuk Membuka Jawaban"}
                </span>
              </button>
            </div>
          ) : calibrationRequired ? (
            /* Confidence-Calibrated Auto FSRS Mapping Controls */
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between text-xs">
                <span className="font-bold text-[var(--text-primary)]">
                  Apakah ingatan Anda sesuai dengan jawaban di atas?
                </span>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">
                  Rating FSRS otomatis
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {(() => {
                  const wrongMap = mapOutcomeToFsrsGrade(false, selectedConfidence);
                  const rightMap = mapOutcomeToFsrsGrade(true, selectedConfidence);
                  const isMisconceptionRisk = selectedConfidence === "yakin";
                  return (
                    <>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void commitReview(false)}
                        className={`flex flex-col items-start rounded-xl border-2 px-4 py-3 text-left transition-colors disabled:opacity-50 ${
                          isMisconceptionRisk
                            ? "border-[#ef4444] bg-[rgba(239,68,68,0.12)] hover:bg-[rgba(239,68,68,0.2)]"
                            : "border-[var(--border-strong)] bg-[var(--surface-bg)] hover:bg-[var(--surface-hover)]"
                        }`}
                      >
                        <div className="flex w-full items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--text-primary)]">
                            <X className="h-4 w-4 text-[#ef4444]" />
                            <span>Salah</span>
                          </span>
                          <span className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
                            {wrongMap.ratingLabel} ·{" "}
                            {intervalPreview?.[wrongMap.grade]}
                          </span>
                        </div>
                        <span className="mt-1 text-[11px] text-[var(--text-secondary)]">
                          {isMisconceptionRisk
                            ? cognitive.misconceptionLoop
                              ? "Tandai Miskonsepsi Aktif + sisip ulang 2 langkah lagi"
                              : "Tandai Miskonsepsi Aktif pada node"
                            : wrongMap.diagnosisLabel}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void commitReview(true)}
                        className="flex flex-col items-start rounded-xl border-2 border-[#22c55e] bg-[rgba(34,197,94,0.12)] px-4 py-3 text-left transition-colors hover:bg-[rgba(34,197,94,0.2)] disabled:opacity-50"
                      >
                        <div className="flex w-full items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--text-primary)]">
                            <Check className="h-4 w-4 text-[#22c55e]" />
                            <span>Benar</span>
                          </span>
                          <span className="font-mono text-[11px] font-bold text-[var(--text-secondary)]">
                            {rightMap.ratingLabel} ·{" "}
                            {intervalPreview?.[rightMap.grade]}
                          </span>
                        </div>
                        <span className="mt-1 text-[11px] text-[var(--text-secondary)]">
                          {rightMap.diagnosisLabel}
                        </span>
                      </button>
                    </>
                  );
                })()}
              </div>
            </div>
          ) : (
            /* Direct 4-Grade FSRS Controls when Confidence Calibration is OFF */
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 sm:p-5">
              <div className="mb-3 text-xs font-bold text-[var(--text-primary)]">
                Nilai Tingkat Kesulitan Recall (FSRS)
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(
                  [
                    {
                      grade: Rating.Again,
                      label: "Again",
                      correct: false,
                      accent: "#ef4444",
                    },
                    {
                      grade: Rating.Hard,
                      label: "Hard",
                      correct: true,
                      accent: "#eab308",
                    },
                    {
                      grade: Rating.Good,
                      label: "Good",
                      correct: true,
                      accent: "#22c55e",
                    },
                    {
                      grade: Rating.Easy,
                      label: "Easy",
                      correct: true,
                      accent: "#38bdf8",
                    },
                  ] as const
                ).map((btn) => (
                  <button
                    key={btn.label}
                    type="button"
                    disabled={submitting}
                    onClick={() => void commitReview(btn.correct, btn.grade)}
                    className="flex flex-col items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-3 py-3 transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-50"
                  >
                    <span
                      className="text-xs font-bold"
                      style={{ color: btn.accent }}
                    >
                      {btn.label}
                    </span>
                    <span className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                      {intervalPreview?.[btn.grade]}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
