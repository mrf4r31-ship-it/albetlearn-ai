"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, type PanInfo } from "framer-motion";
import { createEmptyCard } from "ts-fsrs";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  Eye,
  Flame,
  HelpCircle,
  Layers,
  Lightbulb,
  List,
  MessageSquare,
  MoreHorizontal,
  Network,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Skull,
  Sparkles,
  Swords,
  Trash2,
  Undo2,
  X,
  Zap,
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
import { emitLearningDataChanged } from "@/lib/cognitive/learningEngine";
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
import { ContextualExplain } from "@/components/common/ContextualExplain";
import {
  ComboBadge,
  XpFloater,
  type XpFloatItem,
} from "@/components/common/MotionPrimitives";
import { SessionRecapCard } from "@/components/common/SessionRecapCard";
import { NextStepBar } from "@/components/common/NextStepBar";
import {
  playCorrect,
  playCriticalHit,
  playFlip,
  playShieldRecoil,
  playTick,
  playWrong,
} from "@/lib/audio/soundEngine";
import { useCompanionStore } from "@/store/useCompanionStore";
import {
  getComboMultiplier,
  useSettingsStore,
} from "@/store/useSettingsStore";

interface QueueItem {
  queueKey: string;
  card: Flashcard;
  isMisconceptionRetry: boolean;
}

interface ReviewUndoSnapshot {
  prevCard: Flashcard;
  prevNode: ConceptNode | null;
  prevQueue: QueueItem[];
  wasCorrect: boolean;
  wasMisconception: boolean;
  logId?: string;
}

interface ActiveRecallProps {
  activeModule: StudyModule | null;
  allModulesMode?: boolean;
  backlogBatchLimit?: number | null;
  focusNodeId: string | null;
  onClearFocusNode: () => void;
  onExitAllModulesMode?: () => void;
  onOpenGraph: () => void;
  onStartQuickQuiz?: () => void;
  onStartBossFight?: () => void;
  onAskTutor?: (prompt: string) => void;
  onActiveNodeChange?: (nodeTitle: string | null) => void;
  onVerifyInSource?: (keyword: string) => void;
  onDataUpdated: () => Promise<void>;
}

const CONFIDENCE_OPTIONS: {
  id: ConfidenceLevel;
  label: string;
  hint: string;
  combatHint: string;
  shortcut: string;
  icon: typeof HelpCircle;
}[] = [
  {
    id: "tebak",
    label: "Tebak",
    hint: "Ragu berat / menebak",
    combatHint: "Aman · 1 DMG",
    shortcut: "1",
    icon: HelpCircle,
  },
  {
    id: "ragu",
    label: "Ragu",
    hint: "Ingat sebagian",
    combatHint: "Standar · 1 DMG",
    shortcut: "2",
    icon: AlertCircle,
  },
  {
    id: "yakin",
    label: "Yakin",
    hint: "Mantap & pasti",
    combatHint: "2× CRIT / Recoil",
    shortcut: "3",
    icon: ShieldCheck,
  },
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

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

function computeHonestMatch(
  typed: string,
  expected: string
): { percent: number; matched: string[]; missed: string[] } {
  const tokenize = (s: string) =>
    Array.from(
      new Set(
        s
          .toLowerCase()
          .replace(/[^a-z0-9\u00c0-\u024f\s]/g, " ")
          .split(/\s+/)
          .filter((w) => w.length >= 4)
      )
    );
  const expectedWords = tokenize(expected);
  const typedSet = new Set(tokenize(typed));
  if (expectedWords.length === 0) {
    return { percent: typed.trim().length >= 3 ? 100 : 0, matched: [], missed: [] };
  }
  const matched = expectedWords.filter((w) => typedSet.has(w));
  const missed = expectedWords.filter((w) => !typedSet.has(w));
  const percent = Math.round((matched.length / expectedWords.length) * 100);
  return { percent, matched: matched.slice(0, 8), missed: missed.slice(0, 6) };
}

export function ActiveRecall({
  activeModule,
  allModulesMode = false,
  backlogBatchLimit = null,
  focusNodeId,
  onClearFocusNode,
  onExitAllModulesMode,
  onOpenGraph,
  onStartQuickQuiz,
  onStartBossFight,
  onAskTutor,
  onActiveNodeChange,
  onVerifyInSource,
  onDataUpdated,
}: ActiveRecallProps) {
  const { cognitive, appearance } = useSettingsStore();

  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [allEligibleCards, setAllEligibleCards] = useState<Flashcard[]>([]);
  const [dueCountToday, setDueCountToday] = useState(0);
  const [queueFilter, setQueueFilter] = useState<"due" | "all">("due");
  const [recallMenuOpen, setRecallMenuOpen] = useState(false);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [lockedCardCount, setLockedCardCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [undoSnapshot, setUndoSnapshot] = useState<ReviewUndoSnapshot | null>(
    null
  );
  const [deckBrowserOpen, setDeckBrowserOpen] = useState(false);
  const [deckBrowserSnapshotMs, setDeckBrowserSnapshotMs] = useState(0);
  const [deckSearch, setDeckSearch] = useState("");
  const [deckFilterTag, setDeckFilterTag] = useState<"all" | "due" | "leech">(
    "all"
  );

  const [isFlipped, setIsFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [honestMode, setHonestMode] = useState(false);
  const [honestInput, setHonestInput] = useState("");
  const [freePracticeOverride, setFreePracticeOverride] = useState(false);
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
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [sessionXpEarned, setSessionXpEarned] = useState(0);
  const [swipeDir, setSwipeDir] = useState<"left" | "up" | "right" | null>(null);
  const [xpFloaters, setXpFloaters] = useState<XpFloatItem[]>([]);
  const floaterSeqRef = useRef(0);
  const [sessionId, setSessionId] = useState(0);

  // Duel Melawan Monster Lupa (RPG Layer)
  const MAX_PLAYER_SHIELDS = 3;
  const [playerShields, setPlayerShields] = useState<number>(MAX_PLAYER_SHIELDS);
  const [monsterMaxHp, setMonsterMaxHp] = useState<number>(1);
  const [monsterHp, setMonsterHp] = useState<number>(1);
  const [combatCallout, setCombatCallout] = useState<{
    id: number;
    text: string;
    tone: "crit" | "hit" | "recoil" | "safe";
  } | null>(null);
  const [recoilFlash, setRecoilFlash] = useState(false);
  const [critFlash, setCritFlash] = useState(false);
  const combatTimerRef = useRef<number | null>(null);

  // CRUD Modal & Inline Edit state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newNodeId, setNewNodeId] = useState("");
  const [newFront, setNewFront] = useState("");
  const [newBack, setNewBack] = useState("");
  const [newHint, setNewHint] = useState("");
  const [creatingCard, setCreatingCard] = useState(false);

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editFront, setEditFront] = useState("");
  const [editBack, setEditBack] = useState("");
  const [editHint, setEditHint] = useState("");
  const [savingCardEdit, setSavingCardEdit] = useState(false);
  const [confirmDeleteCardId, setConfirmDeleteCardId] = useState<string | null>(
    null
  );

  const cardShownAtRef = useRef<number>(0);

  const activeModuleId = activeModule?.id ?? null;
  const activeModuleExamDate = activeModule?.examDate;
  const [moduleExamDateMap, setModuleExamDateMap] = useState<
    Record<string, string | undefined>
  >({});

  const buildQueue = useCallback(async () => {
    const [modCards, modNodes, modEdges, allMods] = allModulesMode
      ? await Promise.all([
          db.flashcards.toArray(),
          db.nodes.toArray(),
          db.edges.toArray(),
          db.modules.toArray(),
        ])
      : activeModuleId
        ? await Promise.all([
            db.flashcards.where("moduleId").equals(activeModuleId).toArray(),
            db.nodes.where("moduleId").equals(activeModuleId).toArray(),
            db.edges.where("moduleId").equals(activeModuleId).toArray(),
            Promise.resolve([]),
          ])
        : [[], [], [], []];

    const examDates: Record<string, string | undefined> = {};
    for (const m of allMods) {
      examDates[m.id] = m.examDate;
    }
    if (activeModuleId) {
      examDates[activeModuleId] = activeModuleExamDate;
    }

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
      if (
        !cognitive.masteryGating ||
        freePracticeOverride ||
        focusNodeId ||
        allModulesMode
      ) {
        return true;
      }
      const ok = unlockedNodeIds.has(card.nodeId);
      if (!ok) locked += 1;
      return ok;
    });

    const nowMs = new Date().getTime();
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

    const dueOnly = eligible.filter(
      (c) => new Date(c.due).getTime() <= nowMs || c.reps === 0
    );

    const activePool =
      queueFilter === "due" && !focusNodeId ? dueOnly : eligible;

    const limited =
      backlogBatchLimit && backlogBatchLimit > 0
        ? activePool.slice(0, backlogBatchLimit)
        : activePool;

    const items: QueueItem[] = limited.map((card, i) => ({
      queueKey: `${card.id}__init_${i}`,
      card,
      isMisconceptionRetry: Boolean(
        allModulesMode && nodeLookup.get(card.nodeId)?.hasMisconception
      ),
    }));

    return {
      modNodes,
      modEdges,
      eligible,
      dueTodayCount: dueOnly.length,
      items,
      locked,
      examDates,
    };
  }, [
    activeModuleId,
    activeModuleExamDate,
    allModulesMode,
    backlogBatchLimit,
    focusNodeId,
    freePracticeOverride,
    queueFilter,
    cognitive.masteryGating,
    cognitive.bktThreshold,
  ]);

  useEffect(() => {
    let active = true;
    buildQueue()
      .then(
        ({ modNodes, eligible, dueTodayCount, items, locked, examDates }) => {
          if (!active) return;
          setNodes(modNodes);
          setAllEligibleCards(eligible);
          setDueCountToday(dueTodayCount);
          setModuleExamDateMap(examDates);
          setQueue(items);
          setLockedCardCount(locked);
          setUndoSnapshot(null);
          setIsFlipped(false);
          setShowHint(false);
          setHonestInput("");
          setSelectedConfidence(null);
          setMisconceptionAlert(null);
          setFireNotice(null);
          setLastOutcomeBadge(null);
          setReviewedCount(0);
          setCorrectCount(0);
          setMisconceptionsCaught(0);
          setCombo(0);
          setMaxCombo(0);
          setSessionXpEarned(0);
          setPlayerShields(MAX_PLAYER_SHIELDS);
          const initialMonsterHp = Math.max(1, items.length);
          setMonsterMaxHp(initialMonsterHp);
          setMonsterHp(initialMonsterHp);
          setCombatCallout(null);
          setRecoilFlash(false);
          setCritFlash(false);
          setConfirmDeleteCardId(null);
          setLoading(false);
          cardShownAtRef.current = new Date().getTime();
        }
      )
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

  const currentCardExamDate = currentItem
    ? moduleExamDateMap[currentItem.card.moduleId] ??
      (currentItem.card.moduleId === activeModule?.id
        ? activeModule?.examDate
        : undefined)
    : activeModule?.examDate;

  // Report active flashcard concept node up to ModeWorkspace for Tutor Context Chip
  useEffect(() => {
    onActiveNodeChange?.(currentNode?.title ?? null);
    return () => onActiveNodeChange?.(null);
  }, [currentNode?.title, onActiveNodeChange]);

  const moduleAvgMasteryPct = useMemo(() => {
    if (nodes.length === 0) return 0;
    const sum = nodes.reduce((acc, n) => acc + n.masteryScore, 0);
    return Math.round((sum / nodes.length) * 100);
  }, [nodes]);

  const intervalPreview = useMemo(() => {
    if (!currentItem) return null;
    return previewFlashcardIntervals(
      currentItem.card,
      cognitive.fsrsTargetRetention,
      new Date(),
      currentCardExamDate
    );
  }, [currentItem, cognitive.fsrsTargetRetention, currentCardExamDate]);

  const spawnXpFloater = useCallback((amount: number, label?: string) => {
    const id = ++floaterSeqRef.current;
    setXpFloaters((prev) => [...prev.slice(-3), { id, amount, label }]);
    window.setTimeout(() => {
      setXpFloaters((prev) => prev.filter((item) => item.id !== id));
    }, 1050);
  }, []);

  const triggerCombatBanner = useCallback(
    (text: string, tone: "crit" | "hit" | "recoil" | "safe") => {
      if (combatTimerRef.current) {
        window.clearTimeout(combatTimerRef.current);
      }
      setCombatCallout({ id: Date.now(), text, tone });
      if (tone === "crit") {
        setCritFlash(true);
        window.setTimeout(() => setCritFlash(false), 520);
      } else if (tone === "recoil") {
        setRecoilFlash(true);
        window.setTimeout(() => setRecoilFlash(false), 480);
      }
      combatTimerRef.current = window.setTimeout(() => {
        setCombatCallout(null);
      }, 2200);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (combatTimerRef.current) window.clearTimeout(combatTimerRef.current);
    };
  }, []);

  const calibrationRequired = cognitive.confidenceCalibration;
  const honestReady = !honestMode || honestInput.trim().length >= 3;
  const canReveal =
    (!calibrationRequired || selectedConfidence !== null) && honestReady;

  const handleReveal = useCallback(() => {
    if (!canReveal) return;
    playFlip();
    setIsFlipped(true);
  }, [canReveal]);

  const commitReview = useCallback(
    async (isCorrect: boolean, explicitGrade?: Grade) => {
      if (!currentItem || submitting) return;
      setSubmitting(true);

      try {
        const now = new Date();
        const nowMs = now.getTime();
        const durationMs = Math.max(0, nowMs - (cardShownAtRef.current || nowMs));
        const inferredConfidence: ConfidenceLevel | null =
          selectedConfidence ??
          (explicitGrade === Rating.Easy
            ? "yakin"
            : explicitGrade === Rating.Good
              ? "ragu"
              : explicitGrade === Rating.Hard || explicitGrade === Rating.Again
                ? "tebak"
                : null);
        const confidence = calibrationRequired
          ? selectedConfidence
          : inferredConfidence;

        const mapping = mapOutcomeToFsrsGrade(isCorrect, confidence);
        const grade: Grade = explicitGrade ?? mapping.grade;
        const isActiveMisconception = !isCorrect && confidence === "yakin";
        const logId = `log_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;

        // 1. Capture Undo snapshot before mutating DB
        const latestNode = await db.nodes.get(currentItem.card.nodeId);
        const snapshotBeforeReview: ReviewUndoSnapshot = {
          prevCard: { ...currentItem.card },
          prevNode: latestNode ? { ...latestNode } : null,
          prevQueue: [...queue],
          wasCorrect: isCorrect,
          wasMisconception: isActiveMisconception,
          logId,
        };

        // 2. Update FSRS card schedule in AlbetLearnDB (auto-capped before card's own module examDate)
        const scheduled = scheduleFlashcardReview(
          currentItem.card,
          grade,
          cognitive.fsrsTargetRetention,
          now,
          currentCardExamDate
        );

        await db.flashcards.update(currentItem.card.id, scheduled.updatedFields);

        // 3. Update BKT Mastery & Misconception flag on ConceptNode
        let bktBefore = latestNode?.masteryScore ?? 0;
        let bktAfter = bktBefore;
        let fireCreditApplied = 0;

        const cardModuleId = currentItem.card.moduleId;

        if (latestNode) {
          bktBefore = latestNode.masteryScore;
          bktAfter = updateBktMastery(bktBefore, isCorrect, { confidence });

          const nextHasMisconception = isActiveMisconception
            ? true
            : isCorrect &&
                (confidence !== "tebak" || bktAfter >= cognitive.bktThreshold)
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

        // 4. Write StudyLog (including confidence calibration) to AlbetLearnDB
        await db.studyLogs.put({
          id: logId,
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

        setUndoSnapshot(snapshotBeforeReview);
        setLastOutcomeBadge(
          `${mapping.diagnosisLabel} → ${mapping.ratingLabel} (${scheduled.intervalLabel})`
        );
        const nextReviewed = reviewedCount + 1;
        setReviewedCount(nextReviewed);
        const settingsState = useSettingsStore.getState();
        settingsState.recordQuestProgress("card");

        // Duel Melawan Monster Lupa: map confidence risk-reward directly to battle
        const effectiveConf: ConfidenceLevel = confidence ?? "ragu";
        if (isCorrect) {
          setCorrectCount((c) => c + 1);
          const nextCombo = combo + 1;
          setCombo(nextCombo);
          setMaxCombo((m) => Math.max(m, nextCombo));
          const mult = getComboMultiplier(nextCombo);
          const isCritical = effectiveConf === "yakin";
          const damage = isCritical ? 2 : 1;
          setMonsterHp((hp) => Math.max(0, hp - damage));

          if (isCritical) {
            playCriticalHit();
            triggerCombatBanner("-2 CRITICAL! Serangan Yakin tepat sasaran!", "crit");
          } else if (effectiveConf === "tebak") {
            playCorrect(nextCombo);
            triggerCombatBanner("-1 Serangan Aman (Tebak berhasil)", "safe");
          } else {
            playCorrect(nextCombo);
            triggerCombatBanner("-1 Serangan Standar mengenai Monster Lupa", "hit");
          }

          void useCompanionStore
            .getState()
            .triggerReaction(
              nextCombo >= 3 ? "quiz_combo" : "flashcard_review",
              { combo: nextCombo, moduleTitle: activeModule?.title }
            );
          const xpRes = settingsState.awardXp(
            isCritical ? 7 : 5,
            isCritical ? "Critical Recall (Yakin)" : "Recall Benar",
            mult,
            {
              startedAt: cardShownAtRef.current,
              dedupeKey: `recall_${currentItem.card.id}`,
            }
          );
          if (xpRes.awardedAmount > 0) {
            setSessionXpEarned((x) => x + xpRes.awardedAmount);
            spawnXpFloater(
              xpRes.awardedAmount,
              isCritical
                ? "-2 CRITICAL!"
                : mult > 1
                  ? `×${mult}`
                  : undefined
            );
          }
        } else {
          setCombo(0);
          if (effectiveConf === "yakin") {
            setPlayerShields((s) => Math.max(0, s - 1));
            playShieldRecoil();
            triggerCombatBanner(
              "RECOIL! -1 Perisai Fokus · Evaluasi lembut agar tak terjebak yakin palsu.",
              "recoil"
            );
          } else if (effectiveConf === "ragu") {
            playWrong();
            triggerCombatBanner(
              "Serangan meleset · Perisai aman, kartu dijadwalkan ulang.",
              "safe"
            );
          } else {
            playWrong();
            triggerCombatBanner(
              "Tebakan aman · Tanpa recoil, konsep siap dipelajari ulang.",
              "safe"
            );
          }
          void useCompanionStore
            .getState()
            .triggerReaction("quiz_wrong", {
              moduleTitle: activeModule?.title,
            });
          // Strict Rank Rule: wrong recall earns 0 XP (prevents mashing "Lupa" to farm Rank)
        }

        // Award real study Bond XP every 3 reviews or on completing the queue
        const isLastInSession = queue.length <= 1 && !isActiveMisconception;
        if (nextReviewed % 3 === 0 || isLastInSession) {
          useCompanionStore
            .getState()
            .awardBondXp(isLastInSession ? 8 : 4, "flashcard");
        }

        const refreshedNodes = allModulesMode
          ? await db.nodes.toArray()
          : activeModuleId
            ? await db.nodes.where("moduleId").equals(activeModuleId).toArray()
            : [];
        setNodes(refreshedNodes);
        if (activeModuleId) emitLearningDataChanged(activeModuleId, "recall");
        await onDataUpdated();

        setIsFlipped(false);
        setShowHint(false);
        setHonestInput("");
        setSelectedConfidence(null);
        setSwipeDir(null);
        setConfirmDeleteCardId(null);
        cardShownAtRef.current = new Date().getTime();
      } finally {
        setSubmitting(false);
      }
    },
    [
      currentCardExamDate,
      activeModule?.title,
      activeModuleId,
      allModulesMode,
      calibrationRequired,
      cognitive.bktThreshold,
      cognitive.fireCreditWeight,
      cognitive.fireEnabled,
      cognitive.fsrsTargetRetention,
      cognitive.masteryGating,
      cognitive.misconceptionLoop,
      combo,
      currentItem,
      onDataUpdated,
      queue,
      reviewedCount,
      selectedConfidence,
      spawnXpFloater,
      submitting,
      triggerCombatBanner,
    ]
  );

  const handleUndoLastReview = useCallback(async () => {
    if (!undoSnapshot || submitting) return;
    setSubmitting(true);
    try {
      await db.flashcards.put(undoSnapshot.prevCard);
      if (undoSnapshot.prevNode) {
        await db.nodes.put(undoSnapshot.prevNode);
      }
      if (undoSnapshot.logId) {
        await db.studyLogs.delete(undoSnapshot.logId);
      }
      setQueue(undoSnapshot.prevQueue);
      setReviewedCount((c) => Math.max(0, c - 1));
      if (undoSnapshot.wasCorrect) {
        setCorrectCount((c) => Math.max(0, c - 1));
      }
      if (undoSnapshot.wasMisconception) {
        setMisconceptionsCaught((c) => Math.max(0, c - 1));
      }
      setUndoSnapshot(null);
      setIsFlipped(false);
      setShowHint(false);
      setSelectedConfidence(null);
      setMisconceptionAlert(null);
      setFireNotice(null);
      setLastOutcomeBadge("Penilaian terakhir dibatalkan (Undo)");
      playTick();
      await onDataUpdated();
    } finally {
      setSubmitting(false);
    }
  }, [onDataUpdated, submitting, undoSnapshot]);

  const handleExportAnkiCsv = useCallback(() => {
    playTick();
    const escapeCsv = (val: string) =>
      `"${val.replace(/\r?\n/g, " ").replace(/"/g, '""')}"`;
    const rows = [
      ["Front", "Back", "Hint", "Tags"].join(","),
      ...allEligibleCards.map((c) =>
        [
          escapeCsv(c.front),
          escapeCsv(c.back),
          escapeCsv(c.hint ?? ""),
          escapeCsv((c.tags ?? []).join(" ")),
        ].join(",")
      ),
    ];
    const blob = new Blob([rows.join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeTitle = (activeModule?.title || "flashcards")
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, "-")
      .slice(0, 48);
    a.href = url;
    a.download = `${safeTitle}-anki.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [activeModule?.title, allEligibleCards]);

  const handleCardDrag = useCallback(
    (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
      if (!isFlipped || submitting) {
        if (swipeDir !== null) setSwipeDir(null);
        return;
      }
      const { x, y } = info.offset;
      if (x < -55 && Math.abs(x) > Math.abs(y)) {
        setSwipeDir("left");
      } else if (x > 55 && Math.abs(x) > Math.abs(y)) {
        setSwipeDir("right");
      } else if (y < -55 && Math.abs(y) >= Math.abs(x)) {
        setSwipeDir("up");
      } else {
        setSwipeDir(null);
      }
    },
    [isFlipped, submitting, swipeDir]
  );

  const handleCardDragEnd = useCallback(
    (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
      setSwipeDir(null);
      if (!isFlipped || submitting) return;
      const { x, y } = info.offset;
      if (x < -95 && Math.abs(x) > Math.abs(y)) {
        // Left = Lupa (Again)
        void commitReview(false, calibrationRequired ? undefined : Rating.Again);
      } else if (x > 95 && Math.abs(x) > Math.abs(y)) {
        // Right = Paham (Good)
        void commitReview(true, calibrationRequired ? undefined : Rating.Good);
      } else if (y < -85 && Math.abs(y) >= Math.abs(x)) {
        // Up = Ragu (Hard)
        void commitReview(true, Rating.Hard);
      }
    },
    [calibrationRequired, commitReview, isFlipped, submitting]
  );

  // Keyboard shortcuts: Space (flip), H (hint), 1/2/3/4 (confidence or FSRS ratings), ArrowLeft/ArrowRight, Ctrl+Z (Undo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (addModalOpen || editModalOpen || deckBrowserOpen) return;
      if (isEditableElement(e.target)) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        if (undoSnapshot && !submitting) {
          e.preventDefault();
          void handleUndoLastReview();
        }
        return;
      }

      if (!currentItem) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (!isFlipped) {
        if (e.key.toLowerCase() === "h" && currentItem.card.hint) {
          e.preventDefault();
          setShowHint((v) => !v);
          return;
        }
        if (calibrationRequired) {
          if (e.key === "1") {
            e.preventDefault();
            setSelectedConfidence("tebak");
            return;
          }
          if (e.key === "2") {
            e.preventDefault();
            setSelectedConfidence("ragu");
            return;
          }
          if (e.key === "3") {
            e.preventDefault();
            setSelectedConfidence("yakin");
            return;
          }
        }
        if (e.code === "Space" && canReveal) {
          e.preventDefault();
          handleReveal();
        }
      } else if (!submitting) {
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          void commitReview(false, calibrationRequired ? undefined : Rating.Again);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          void commitReview(true, calibrationRequired ? undefined : Rating.Good);
        } else if (!calibrationRequired) {
          if (e.key === "1") {
            e.preventDefault();
            void commitReview(false, Rating.Again);
          } else if (e.key === "2") {
            e.preventDefault();
            void commitReview(true, Rating.Hard);
          } else if (e.key === "3") {
            e.preventDefault();
            void commitReview(true, Rating.Good);
          } else if (e.key === "4") {
            e.preventDefault();
            void commitReview(true, Rating.Easy);
          }
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    addModalOpen,
    editModalOpen,
    deckBrowserOpen,
    undoSnapshot,
    handleUndoLastReview,
    currentItem,
    isFlipped,
    calibrationRequired,
    canReveal,
    handleReveal,
    submitting,
    commitReview,
  ]);

  const openAddCardModal = () => {
    setNewNodeId(focusNodeId || currentNode?.id || nodes[0]?.id || "");
    setNewFront("");
    setNewBack("");
    setNewHint("");
    setAddModalOpen(true);
  };

  const handleCreateManualCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFront.trim() || !newBack.trim() || creatingCard) return;
    const chosenNode = nodeMap.get(newNodeId) ?? nodes[0];
    if (!chosenNode) return;

    setCreatingCard(true);
    try {
      const now = new Date();
      const nowMs = now.getTime();
      const empty = createEmptyCard(now);
      const created: Flashcard = {
        id: `${chosenNode.moduleId}__card_manual_${nowMs}`,
        moduleId: chosenNode.moduleId,
        nodeId: chosenNode.id,
        front: newFront.trim(),
        back: newBack.trim(),
        hint: newHint.trim() || undefined,
        tags: hasClozeSyntax(newFront) ? ["manual", "cloze"] : ["manual"],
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
      };

      await db.transaction("rw", [db.flashcards, db.modules], async () => {
        await db.flashcards.put(created);
        const total = await db.flashcards
          .where("moduleId")
          .equals(chosenNode.moduleId)
          .count();
        await db.modules.update(chosenNode.moduleId, {
          flashcardCount: total,
          updatedAt: nowMs,
        });
      });

      setQueue((prev) => [
        {
          queueKey: `${created.id}__manual_${nowMs}`,
          card: created,
          isMisconceptionRetry: false,
        },
        ...prev,
      ]);
      setAllEligibleCards((prev) => [created, ...prev]);
      setDueCountToday((d) => d + 1);
      setIsFlipped(false);
      setShowHint(false);
      setSelectedConfidence(null);
      setHonestInput("");
      cardShownAtRef.current = nowMs;
      setAddModalOpen(false);
      await onDataUpdated();
    } finally {
      setCreatingCard(false);
    }
  };

  const openEditCurrentCard = () => {
    if (!currentItem) return;
    setEditFront(currentItem.card.front);
    setEditBack(currentItem.card.back);
    setEditHint(currentItem.card.hint ?? "");
    setEditModalOpen(true);
  };

  const handleSaveCardEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentItem || !editFront.trim() || !editBack.trim() || savingCardEdit) {
      return;
    }
    setSavingCardEdit(true);
    try {
      const nowMs = new Date().getTime();
      const patch = {
        front: editFront.trim(),
        back: editBack.trim(),
        hint: editHint.trim() || undefined,
        updatedAt: nowMs,
      };
      await db.flashcards.update(currentItem.card.id, patch);
      setQueue((prev) =>
        prev.map((item) =>
          item.card.id === currentItem.card.id
            ? { ...item, card: { ...item.card, ...patch } }
            : item
        )
      );
      setAllEligibleCards((prev) =>
        prev.map((c) => (c.id === currentItem.card.id ? { ...c, ...patch } : c))
      );
      setEditModalOpen(false);
      await onDataUpdated();
    } finally {
      setSavingCardEdit(false);
    }
  };

  const handleDeleteCurrentCard = async (card: Flashcard) => {
    const nowMs = new Date().getTime();
    await db.transaction("rw", [db.flashcards, db.modules], async () => {
      await db.flashcards.delete(card.id);
      const total = await db.flashcards
        .where("moduleId")
        .equals(card.moduleId)
        .count();
      await db.modules.update(card.moduleId, {
        flashcardCount: total,
        updatedAt: nowMs,
      });
    });

    setQueue((prev) => prev.filter((item) => item.card.id !== card.id));
    setAllEligibleCards((prev) => {
      const next = prev.filter((c) => c.id !== card.id);
      const endOfToday = new Date();
      endOfToday.setHours(23, 59, 59, 999);
      setDueCountToday(
        next.filter((c) => new Date(c.due).getTime() <= endOfToday.getTime()).length
      );
      return next;
    });
    setIsFlipped(false);
    setShowHint(false);
    setSelectedConfidence(null);
    setHonestInput("");
    cardShownAtRef.current = nowMs;
    setConfirmDeleteCardId(null);
    await onDataUpdated();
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
      {/* Top Queue Telemetry & Clean Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--border-subtle)]/80 bg-[var(--surface-panel)] px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Due Today vs All Cards Clean Mode Switch */}
          {!focusNodeId && (
            <div
              role="tablist"
              aria-label="Mode Antrean Flashcard"
              className="inline-flex items-center rounded-lg bg-[var(--surface-bg)]/90 p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={queueFilter === "due"}
                onClick={() => {
                  playTick();
                  setQueueFilter("due");
                }}
                className={`rounded-md px-2 py-1 text-[11px] font-bold transition-colors ${
                  queueFilter === "due"
                    ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                Due ({dueCountToday})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={queueFilter === "all"}
                onClick={() => {
                  playTick();
                  setQueueFilter("all");
                }}
                className={`rounded-md px-2 py-1 text-[11px] font-bold transition-colors ${
                  queueFilter === "all"
                    ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                Semua ({allEligibleCards.length})
              </button>
            </div>
          )}

          <span className="inline-flex items-center gap-1.5 font-mono">
            <Layers className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <strong className="text-[var(--text-primary)]">{queue.length}</strong>{" "}
            <span className="text-[var(--text-secondary)]">tersisa</span>
          </span>
          <span className="font-mono text-[var(--text-secondary)]">
            Selesai:{" "}
            <strong className="text-[var(--text-primary)]">{reviewedCount}</strong>
          </span>
          <ComboBadge combo={combo} />
          {misconceptionsCaught > 0 && (
            <span className="inline-flex items-center gap-1 rounded-md bg-[var(--status-danger-soft)] px-2 py-0.5 font-mono text-[11px] font-bold text-[var(--status-danger)]">
              <AlertTriangle className="h-3 w-3" />
              {misconceptionsCaught} miskonsepsi
            </span>
          )}
          {lockedCardCount > 0 && !freePracticeOverride && (
            <button
              type="button"
              data-testid="recall-unlock-all-btn"
              onClick={() => {
                playTick();
                setFreePracticeOverride(true);
              }}
              title="Buka semua kartu tanpa menunggu prasyarat peta konsep"
              className="inline-flex items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-200 transition-colors hover:border-amber-400/70 hover:bg-amber-500/20"
            >
              <span>Buka {lockedCardCount} Terkunci</span>
            </button>
          )}
          {freePracticeOverride && cognitive.masteryGating && !focusNodeId && !allModulesMode && (
            <button
              type="button"
              onClick={() => {
                playTick();
                setFreePracticeOverride(false);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--highlight)]/40 bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--highlight)] hover:bg-[var(--accent-soft)]"
            >
              <span>Mode Bebas Aktif · Kunci Prasyarat</span>
            </button>
          )}
        </div>

        <div className="relative flex flex-wrap items-center gap-1.5">
          {allModulesMode && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)]">
              <span>
                {backlogBatchLimit
                  ? `Cicil ${backlogBatchLimit} Kartu`
                  : "Semua Modul"}
              </span>
              {onExitAllModulesMode && (
                <button
                  type="button"
                  onClick={onExitAllModulesMode}
                  aria-label="Kembali ke satu modul"
                  className="rounded p-0.5 hover:bg-white/[0.06]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          )}
          {focusedNode && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)]">
              <span className="max-w-[140px] truncate">
                {focusedNode.title}
              </span>
              <button
                type="button"
                onClick={onClearFocusNode}
                aria-label="Hapus filter node"
                className="rounded p-0.5 hover:bg-white/[0.06]"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}

          {/* Visible Primary/Key Controls (max 2 buttons + ⋯) */}
          <button
            type="button"
            data-testid="honest-mode-toggle"
            aria-pressed={honestMode}
            onClick={() => {
              playTick();
              setHonestMode((prev) => !prev);
              setHonestInput("");
            }}
            title="Ketik jawaban dari ingatan sebelum membuka kartu"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
              honestMode
                ? "border-[var(--highlight)]/50 bg-[var(--accent-soft)] text-[var(--highlight)]"
                : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>Uji Jujur</span>
          </button>

          {nodes.length > 0 && (
            <button
              type="button"
              onClick={openAddCardModal}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--highlight)]"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--highlight)]" />
              <span>Tambah</span>
            </button>
          )}

          <button
            type="button"
            aria-label="Opsi Flashcard lainnya"
            aria-expanded={recallMenuOpen}
            onClick={() => setRecallMenuOpen((o) => !o)}
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          {recallMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setRecallMenuOpen(false)}
                aria-hidden="true"
              />
              <div className="absolute right-0 top-10 z-40 w-48 space-y-0.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-1.5 shadow-2xl">
                {undoSnapshot && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setRecallMenuOpen(false);
                      void handleUndoLastReview();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-amber-300 hover:bg-white/[0.06]"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    <span>Batalkan Penilaian (Undo)</span>
                  </button>
                )}
                {allEligibleCards.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      playTick();
                      setRecallMenuOpen(false);
                      setDeckBrowserSnapshotMs(new Date().getTime());
                      setDeckBrowserOpen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-white/[0.06]"
                  >
                    <List className="h-3.5 w-3.5 text-[var(--highlight)]" />
                    <span>Daftar Kartu ({allEligibleCards.length})</span>
                  </button>
                )}
                <div className="px-2.5 py-1.5 font-mono text-[10px] text-[var(--text-muted)]">
                  Target retensi: {Math.round(cognitive.fsrsTargetRetention * 100)}%
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Misconception Alert Banner */}
      <AnimatePresence>
        {misconceptionAlert && (
          <motion.div
            initial={appearance.reducedMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="flex items-start justify-between gap-3 rounded-xl border-2 border-[var(--status-danger)] bg-[var(--status-danger-soft)] px-4 py-3 text-xs"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-danger)]" />
              <span className="font-semibold text-[var(--text-primary)]">
                {misconceptionAlert}
              </span>
            </div>
            <button
              type="button"
              aria-label="Tutup peringatan miskonsepsi"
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
            <span className="inline-flex items-center gap-1 font-mono font-semibold text-[var(--status-warn)]">
              <Flame className="h-3.5 w-3.5" />
              {fireNotice}
            </span>
          )}
        </div>
      )}

      {/* Main Flashcard Stage or Session Complete */}
      {!currentItem ? (
        reviewedCount > 0 ? (
          <div className="mx-auto w-full max-w-2xl space-y-4">
            <SessionRecapCard
              badgeLabel="Active Recall Selesai"
              headline={`${reviewedCount} Kartu Berhasil Disegarkan!`}
              subtitle={`Akurasi ${Math.round(
                (correctCount / reviewedCount) * 100
              )}% · ${misconceptionsCaught} miskonsepsi terdeteksi & jadwal ulang otomatis tersimpan.`}
              xpEarned={Math.max(5, sessionXpEarned)}
              accuracyPercent={Math.round((correctCount / reviewedCount) * 100)}
              maxCombo={maxCombo}
              scoreDisplay={`${correctCount}/${reviewedCount}`}
              primaryAction={{
                label: "Ulangi 1 Ronde Lagi",
                onClick: () => setSessionId((s) => s + 1),
              }}
              secondaryAction={
                focusNodeId
                  ? {
                      label: "Tampilkan Semua Kartu",
                      onClick: onClearFocusNode,
                    }
                  : {
                      label: "Buka Peta Belajar",
                      onClick: onOpenGraph,
                    }
              }
            />
            {moduleAvgMasteryPct >= 60 && onStartBossFight ? (
              <NextStepBar
                eyebrow="Siap Tantangan Bab"
                description={`Penguasaan modul sudah mencapai ${moduleAvgMasteryPct}%! Uji ketahananmu di Arena Boss Bab.`}
                actionLabel="Tantang Boss Bab"
                estimate="~4 mnt"
                accent="amber"
                onAction={onStartBossFight}
              />
            ) : onStartQuickQuiz ? (
              <NextStepBar
                description="Kunci ingatan barusan dengan 5 soal pemanasan cepat lintas konsep."
                actionLabel="Uji Cepat 5 Soal"
                estimate="~3 mnt"
                onAction={onStartQuickQuiz}
              />
            ) : null}
          </div>
        ) : (
        <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border-strong)] bg-[var(--accent-bg)] text-[var(--accent-fg)]">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-[var(--text-primary)]">
            {queueFilter === "due" && allEligibleCards.length > 0
              ? "Semua Kartu Jatuh Tempo Hari Ini Beres!"
              : "Tidak Ada Kartu Tersedia"}
          </h2>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
            {queueFilter === "due" && allEligibleCards.length > 0
              ? `Tidak ada kartu yang due saat ini (${allEligibleCards.length} kartu terjadwal aman). Anda tetap bisa latihan bebas kapan saja.`
              : lockedCardCount > 0
                ? "Semua kartu tersisa masih terkunci oleh Mastery Gating. Kuasai node prasyarat di Knowledge Graph terlebih dahulu."
                : "Modul ini belum memiliki kartu flashcard."}
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            {queueFilter === "due" && allEligibleCards.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  playTick();
                  setQueueFilter("all");
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2 text-xs font-bold text-[var(--accent-fg)]"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Latihan Bebas Semua Kartu ({allEligibleCards.length})</span>
              </button>
            )}
            {lockedCardCount > 0 && !freePracticeOverride && (
              <button
                type="button"
                onClick={() => {
                  playTick();
                  setFreePracticeOverride(true);
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-amber-400/50 bg-amber-500/15 px-4 py-2 text-xs font-bold text-amber-200 hover:bg-amber-500/25"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Latihan Bebas ({lockedCardCount} Kartu Terkunci)</span>
              </button>
            )}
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
        )
      ) : (
        <div className="mx-auto w-full max-w-3xl space-y-3.5">
          {/* Compact Monster Lupa Duel HUD */}
          <div
            data-testid="monster-lupa-hud"
            className={`bento-card rpg-frame px-4 py-3.5 transition-colors ${
              critFlash
                ? "!border-[var(--status-warn)]"
                : recoilFlash
                  ? "hit-shake !border-[var(--status-danger)]"
                  : ""
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Player Focus Shields */}
              <div className="flex items-center gap-2">
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-xl border ${
                    playerShields <= 1
                      ? "border-[var(--status-danger)]/60 bg-[var(--status-danger-soft)] text-[#f87171]"
                      : "border-[var(--highlight)]/45 bg-[var(--accent-soft)] text-[var(--highlight)]"
                  }`}
                >
                  {playerShields <= 1 ? (
                    <ShieldAlert className="h-4 w-4" />
                  ) : (
                    <Shield className="h-4 w-4" />
                  )}
                </div>
                <div>
                  <div className="font-mono text-[9px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Perisai Fokus
                  </div>
                  <div
                    data-testid="player-shields"
                    className="mt-0.5 flex items-center gap-1"
                  >
                    {Array.from({ length: MAX_PLAYER_SHIELDS }).map((_, idx) => {
                      const active = idx < playerShields;
                      return (
                        <span
                          key={idx}
                          className={`inline-flex h-4 w-5 items-center justify-center rounded border text-[9px] font-black transition-all ${
                            active
                              ? "border-[var(--highlight)]/65 bg-[var(--highlight-soft)] text-[var(--highlight)]"
                              : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-muted)] opacity-45"
                          }`}
                        >
                          <Shield className="h-2.5 w-2.5" />
                        </span>
                      );
                    })}
                    <span className="ml-1 font-mono text-[10px] font-bold text-[var(--text-secondary)]">
                      {playerShields}/{MAX_PLAYER_SHIELDS}
                    </span>
                  </div>
                </div>
              </div>

              <span className="hidden sm:inline-flex items-center gap-1 font-mono text-[10px] font-extrabold uppercase tracking-widest text-[var(--text-muted)]">
                <Swords className="h-3.5 w-3.5 text-[var(--highlight)]" />
                <span>Duel</span>
              </span>

              {/* Monster Lupa HP */}
              <div className="min-w-[180px] flex-1 max-w-[270px]">
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="inline-flex items-center gap-1 font-mono font-extrabold uppercase tracking-wider text-rose-300">
                    <Skull className="h-3.5 w-3.5 text-rose-400" />
                    <span>Monster Lupa</span>
                  </span>
                  <span
                    data-testid="monster-lupa-hp"
                    className="font-mono font-bold text-[var(--text-primary)]"
                  >
                    {monsterHp}/{monsterMaxHp} HP
                  </span>
                </div>
                <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--surface-bg)]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.max(
                        monsterHp > 0 ? 6 : 0,
                        Math.round((monsterHp / Math.max(1, monsterMaxHp)) * 100)
                      )}%`,
                      background:
                        monsterHp / Math.max(1, monsterMaxHp) <= 0.35
                          ? "linear-gradient(90deg, #f59e0b, #ef4444)"
                          : "linear-gradient(90deg, #f43f5e, #fb7185)",
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Live Critical / Recoil Callout Strip */}
            <AnimatePresence mode="wait">
              {combatCallout && (
                <motion.div
                  key={combatCallout.id}
                  data-testid="combat-callout"
                  initial={
                    appearance.reducedMotion
                      ? { opacity: 1 }
                      : { opacity: 0, y: -4 }
                  }
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className={`mt-2.5 flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] font-bold ${
                    combatCallout.tone === "crit"
                      ? "border-amber-400/55 bg-amber-500/15 text-amber-200"
                      : combatCallout.tone === "recoil"
                        ? "border-[var(--status-danger)]/60 bg-[var(--status-danger-soft)] text-rose-200"
                        : combatCallout.tone === "hit"
                          ? "border-[var(--highlight)]/45 bg-[var(--highlight-soft)] text-[#7dd3fc]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)]"
                  }`}
                >
                  {combatCallout.tone === "crit" ? (
                    <Zap className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                  ) : combatCallout.tone === "recoil" ? (
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#f87171]" />
                  ) : (
                    <Swords className="h-3.5 w-3.5 shrink-0 text-[var(--highlight)]" />
                  )}
                  <span>{combatCallout.text}</span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Flip Card Container — 3D Spring Flip + Tactile Drag/Swipe */}
          <div className="relative" style={{ perspective: 1400 }}>
            <XpFloater items={xpFloaters} className="right-5 top-3" />
            <motion.div
              key={`${currentItem.queueKey}-${isFlipped ? "back" : "front"}`}
              initial={
                appearance.reducedMotion
                  ? { opacity: 1 }
                  : { opacity: 0.15, rotateY: isFlipped ? -90 : 90, scale: 0.98 }
              }
              animate={
                appearance.reducedMotion
                  ? { opacity: 1 }
                  : recoilFlash
                    ? { opacity: 1, rotateY: 0, scale: 1, x: [0, -7, 7, -4, 4, 0] }
                    : { opacity: 1, rotateY: 0, scale: 1, x: 0 }
              }
              transition={
                appearance.reducedMotion
                  ? { duration: 0 }
                  : {
                      type: "spring",
                      stiffness: 320,
                      damping: 26,
                      mass: 0.85,
                    }
              }
              drag={isFlipped && !appearance.reducedMotion}
              dragSnapToOrigin
              dragElastic={0.45}
              onDrag={handleCardDrag}
              onDragEnd={handleCardDragEnd}
              whileDrag={{ scale: 1.015, cursor: "grabbing" }}
              style={{ transformStyle: "preserve-3d" }}
              className={`bento-card rpg-frame rpg-foil-card relative min-h-[290px] flex flex-col justify-between overflow-hidden p-6 sm:p-8 transition-colors ${
                isFlipped ? "cursor-grab active:cursor-grabbing" : ""
              } ${
                swipeDir === "left"
                  ? "border-2 border-[var(--status-danger)] bg-[var(--status-danger-soft)]"
                  : swipeDir === "up"
                    ? "border-2 border-[var(--status-warn)] bg-[var(--status-warn-soft)]"
                    : swipeDir === "right"
                      ? "border-2 border-[var(--status-ok)] bg-[var(--status-ok-soft)]"
                      : currentItem.isMisconceptionRetry
                        ? "border-2 border-[var(--status-danger)]"
                        : "border-[var(--border-strong)]/80"
              }`}
            >
              {/* Collectible Card Rarity Top Trim */}
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute inset-x-0 top-0 h-1 ${
                  currentItem.isMisconceptionRetry
                    ? "bg-[var(--status-danger)]"
                    : (currentNode?.masteryScore ?? 0) >= 0.8
                      ? "bg-[var(--status-ok)]"
                      : "bg-[var(--accent-bg)]"
                }`}
              />
              {/* Directional Swipe Tint Badge */}
              <AnimatePresence>
                {swipeDir && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    className={`pointer-events-none absolute right-5 top-5 z-20 rounded-xl border-2 px-3 py-1 font-mono text-xs font-extrabold uppercase tracking-wider shadow-md ${
                      swipeDir === "left"
                        ? "border-[var(--status-danger)] bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                        : swipeDir === "up"
                          ? "border-[var(--status-warn)] bg-[var(--status-warn-soft)] text-[var(--status-warn)]"
                          : "border-[var(--status-ok)] bg-[var(--status-ok-soft)] text-[var(--status-ok)]"
                    }`}
                  >
                    {swipeDir === "left"
                      ? "← Lupa (Again)"
                      : swipeDir === "up"
                        ? "↑ Ragu (Hard)"
                        : "Paham (Good) →"}
                  </motion.div>
                )}
              </AnimatePresence>
              {/* Card Header Meta + Edit/Delete Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {currentNode && (
                    <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)]">
                      {currentNode.title}
                    </span>
                  )}
                  <span className="rounded-md bg-[var(--surface-elevated)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
                    {currentItem.card.reps === 0
                      ? "Kartu Baru"
                      : `${stateLabel(currentItem.card.state)} · Ulang ${currentItem.card.reps}×`}
                  </span>
                  {currentItem.card.lapses >= 4 && (
                    <span
                      title="Kartu ini sering terlupa — pertimbangkan untuk menambah petunjuk atau memecahnya menjadi kartu lebih kecil"
                      className="inline-flex items-center gap-1 rounded-md border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300"
                    >
                      <AlertCircle className="h-3 w-3" />
                      Sering Lupa ({currentItem.card.lapses}×)
                    </span>
                  )}
                  {currentItem.isMisconceptionRetry && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[var(--status-danger-soft)] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[var(--status-danger)]">
                      <AlertTriangle className="h-3 w-3" />
                      Loop Miskonsepsi
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <SpeakButton
                    text={isFlipped ? currentItem.card.back : currentItem.card.front}
                    defaultLang={
                      activeModule?.language === "en" ? "en-US" : "id-ID"
                    }
                    showLangPicker={activeModule?.subjectDomain === "language"}
                    compact
                  />
                  {onVerifyInSource && !allModulesMode && (
                    <button
                      type="button"
                      data-testid="verify-card-source-btn"
                      onClick={() => {
                        const keyword =
                          currentNode?.title ||
                          currentItem.card.front
                            .replace(/[{}?.,!]/g, "")
                            .split(/\s+/)
                            .filter((w) => w.length >= 4)
                            .slice(0, 2)
                            .join(" ");
                        onVerifyInSource(keyword);
                      }}
                      title="Verifikasi paragraf aslinya di tab Sumber"
                      className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--highlight)] hover:border-[var(--highlight)]"
                    >
                      <span>Sumber</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={openEditCurrentCard}
                    aria-label="Edit Kartu"
                    title="Edit Kartu"
                    className="inline-flex min-h-8 min-w-8 items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Edit Kartu</span>
                  </button>

                  {confirmDeleteCardId === currentItem.card.id ? (
                    <span className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[var(--status-danger)] bg-[var(--status-danger-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--status-danger)]">
                      <button
                        type="button"
                        onClick={() => void handleDeleteCurrentCard(currentItem.card)}
                        className="hover:underline"
                      >
                        Hapus?
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteCardId(null)}
                        aria-label="Batal hapus kartu"
                        className="flex h-6 w-6 items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteCardId(currentItem.card.id)}
                      aria-label="Hapus Kartu"
                      title="Hapus Kartu"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-muted)] hover:border-[var(--status-danger)] hover:text-[var(--status-danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}

                  <span className="ml-1 font-mono text-[10px] uppercase tracking-widest text-[var(--text-muted)]">
                    {isFlipped ? "Jawaban" : "Pertanyaan"}
                  </span>
                </div>
              </div>

              {/* Card Body */}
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

                    {/* Mode Uji Jujur: Ketik Jawaban dari Ingatan Sebelum Membuka */}
                    {honestMode && (
                      <div className="mt-4 space-y-1.5">
                        <label
                          htmlFor="honest-recall-input"
                          className="block font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--highlight)]"
                        >
                          Mode Uji Jujur — Ketik jawaban dari ingatanmu dulu
                        </label>
                        <textarea
                          id="honest-recall-input"
                          data-testid="honest-recall-input"
                          rows={2}
                          value={honestInput}
                          onChange={(e) => setHonestInput(e.target.value)}
                          placeholder="Tulis inti jawaban dengan kata-katamu sendiri sebelum membuka kunci..."
                          className="w-full resize-none rounded-xl border border-[var(--highlight)]/45 bg-[var(--surface-bg)] p-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none"
                        />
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

                    {/* Side-by-side Honest Mode comparison */}
                    {honestMode && honestInput.trim().length > 0 && (() => {
                      const cmp = computeHonestMatch(
                        honestInput,
                        currentItem.card.back
                      );
                      return (
                        <div
                          data-testid="honest-comparison-box"
                          className="rounded-xl border border-[var(--highlight)]/45 bg-[var(--surface-bg)] p-3.5 space-y-2"
                        >
                          <div className="flex items-center justify-between font-mono text-[10px] font-bold">
                            <span className="uppercase text-[var(--highlight)]">
                              Jawaban Ketikanmu
                            </span>
                            <span
                              style={{
                                color:
                                  cmp.percent >= 55
                                    ? "#22c55e"
                                    : cmp.percent >= 30
                                      ? "#f59e0b"
                                      : "#ef4444",
                              }}
                            >
                              Kecocokan kata kunci: {cmp.percent}%
                            </span>
                          </div>
                          <p className="text-xs leading-relaxed text-[var(--text-primary)]">
                            {honestInput}
                          </p>
                          {(cmp.matched.length > 0 || cmp.missed.length > 0) && (
                            <div className="flex flex-wrap gap-1 pt-1">
                              {cmp.matched.map((w) => (
                                <span
                                  key={`m_${w}`}
                                  className="rounded bg-[var(--status-ok-soft)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--status-ok)]"
                                >
                                  ✓ {w}
                                </span>
                              ))}
                              {cmp.missed.map((w) => (
                                <span
                                  key={`x_${w}`}
                                  className="rounded bg-[var(--status-warn-soft)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--status-warn)]"
                                >
                                  · {w}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                    {hasClozeSyntax(currentItem.card.front) && (
                      <div className="flex flex-wrap gap-1.5">
                        {extractClozeAnswers(currentItem.card.front).map(
                          (ans, idx) => (
                            <span
                              key={`${ans}_${idx}`}
                              className="rounded-lg border border-[var(--status-ok)] bg-[var(--status-ok-soft)] px-2.5 py-1 font-mono text-xs font-bold text-[var(--status-ok)]"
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

                    {/* Contextual AI Explain directly inside Answer panel */}
                    <ContextualExplain
                      key={`explain_${currentItem.queueKey}`}
                      topicTitle={currentNode?.title ?? currentItem.card.front.slice(0, 80)}
                      content={`Pertanyaan: ${currentItem.card.front}\nJawaban: ${currentItem.card.back}`}
                      subjectDomain={activeModule?.subjectDomain}
                      language={activeModule?.language}
                      compact
                    />

                    {/* Direct Tutor & Mnemonic Helpers */}
                    {onAskTutor && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          data-testid="flashcard-ask-tutor-btn"
                          onClick={() => {
                            playTick();
                            onAskTutor(
                              `Bantu saya benar-benar paham kartu ini (${currentNode?.title ?? "Flashcard"}):\nPertanyaan: ${currentItem.card.front}\nJawaban: ${currentItem.card.back}\n\nJelaskan alasan di balik jawabannya dengan contoh singkat!`
                            );
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--highlight)]/40 bg-[var(--accent-soft)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--highlight)] transition-colors hover:bg-[var(--accent-bg)]/22"
                        >
                          <MessageSquare className="h-3 w-3" />
                          <span>Tanya Tutor</span>
                        </button>
                        <button
                          type="button"
                          data-testid="flashcard-mnemonic-btn"
                          onClick={() => {
                            playTick();
                            onAskTutor(
                              `Buatkan jembatan keledai (mnemonik) yang unik & super mudah diingat untuk kartu Flashcard ini:\nPertanyaan: ${currentItem.card.front}\nJawaban: ${currentItem.card.back}`
                            );
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/12 px-2.5 py-1.5 text-[11px] font-bold text-amber-200 transition-colors hover:bg-amber-500/20"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>Minta Mnemonik</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Card Footer Status */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)]/70 pt-3 text-[11px] text-[var(--text-muted)]">
                {currentNode ? (
                  <span className="font-mono">
                    Tingkat paham: {Math.round(currentNode.masteryScore * 100)}%
                  </span>
                ) : (
                  <span />
                )}
                {isFlipped && (
                  <span className="font-mono text-[10px] text-[var(--highlight)]">
                    Geser kartu: ← Lupa · ↑ Ragu · → Paham
                  </span>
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
                      Seberapa yakin kamu tahu jawabannya?
                    </span>
                    <span className="hidden sm:inline font-mono text-[10px] uppercase text-[var(--text-muted)]">
                      Tombol 1 · 2 · 3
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
                          onClick={() => {
                            playTick();
                            setSelectedConfidence(opt.id);
                          }}
                          className={`game-option-tile relative flex flex-col items-center justify-center gap-1 rounded-xl border-2 px-3 py-3 text-center ${
                            active
                              ? "border-[var(--highlight)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                              : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          <kbd
                            aria-hidden="true"
                            className="hidden sm:inline-flex absolute right-2 top-2 rounded border border-current/25 px-1.5 py-0.5 font-mono text-[9px] font-bold opacity-70"
                          >
                            {opt.shortcut}
                          </kbd>
                          <Icon className="h-4 w-4" />
                          <span className="text-xs font-bold">{opt.label}</span>
                          <span className="hidden sm:block text-[10px] opacity-80">
                            {opt.hint}
                          </span>
                          <span
                            className={`mt-0.5 rounded px-1.5 py-0.5 font-mono text-[9px] font-extrabold ${
                              active
                                ? "bg-black/20 text-current"
                                : opt.id === "yakin"
                                  ? "bg-amber-500/15 text-amber-300"
                                  : opt.id === "ragu"
                                    ? "bg-[var(--highlight-soft)] text-[#7dd3fc]"
                                    : "bg-emerald-500/12 text-emerald-300"
                            }`}
                          >
                            {opt.combatHint}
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
                className="game-btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-black disabled:opacity-35"
              >
                <Eye className="h-4 w-4" />
                <span>
                  {canReveal
                    ? "Buka Jawaban"
                    : "Pilih Tebak / Ragu / Yakin untuk Membuka Jawaban"}
                </span>
                {canReveal && (
                  <kbd
                    aria-hidden="true"
                    className="hidden sm:inline-flex rounded border border-current/30 px-1.5 py-0.5 font-mono text-[10px] opacity-80"
                  >
                    Space
                  </kbd>
                )}
              </button>
            </div>
          ) : calibrationRequired ? (
            /* Confidence-Calibrated Auto FSRS Mapping Controls */
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between text-xs">
                <span className="font-bold text-[var(--text-primary)]">
                  Apakah ingatan Anda sesuai dengan jawaban di atas?
                </span>
                <span className="hidden sm:inline font-mono text-[10px] text-[var(--text-muted)]">
                  Shortcut: ← Salah · → Benar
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
                        className={`game-option-tile flex flex-col items-start rounded-xl border-2 px-4 py-3 text-left disabled:opacity-50 ${
                          isMisconceptionRisk
                            ? "border-[var(--status-danger)] bg-[var(--status-danger-soft)] hover:bg-[var(--status-danger-soft)]"
                            : "border-[var(--border-strong)] bg-[var(--surface-bg)] hover:bg-[var(--surface-hover)]"
                        }`}
                      >
                        <div className="flex w-full items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--text-primary)]">
                            <X className="h-4 w-4 text-[var(--status-danger)]" />
                            <span>Salah</span>
                            <kbd
                              aria-hidden="true"
                              className="hidden sm:inline-flex rounded border border-[var(--border-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]"
                            >
                              ←
                            </kbd>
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
                        className="game-btn-emerald flex flex-col items-start rounded-xl px-4 py-3 text-left disabled:opacity-50"
                      >
                        <div className="flex w-full items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--text-primary)]">
                            <Check className="h-4 w-4 text-[var(--status-ok)]" />
                            <span>Benar</span>
                            <kbd
                              aria-hidden="true"
                              className="hidden sm:inline-flex rounded border border-[var(--status-ok)]/40 px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]"
                            >
                              →
                            </kbd>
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
              <div className="mb-3 flex items-center justify-between text-xs">
                <span className="font-bold text-[var(--text-primary)]">
                  Nilai Tingkat Kesulitan Recall (FSRS)
                </span>
                <span className="hidden sm:inline font-mono text-[10px] text-[var(--text-muted)]">
                  Shortcut: ← Again · → Good
                </span>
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

      {/* Add Manual Flashcard Modal */}
      {addModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Tambah Flashcard Manual"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={() => setAddModalOpen(false)}
            className="fixed inset-0 bg-black/65 backdrop-blur-[2px]"
          />
          <form
            onSubmit={(e) => void handleCreateManualCard(e)}
            className="relative z-10 max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                Tambah Flashcard Manual
              </h2>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                aria-label="Tutup form tambah kartu"
                className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Node Konsep Terkait
                </label>
                <select
                  value={newNodeId}
                  onChange={(e) => setNewNodeId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-xs text-[var(--text-primary)]"
                >
                  {nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Sisi Depan / Pertanyaan *
                </label>
                <textarea
                  rows={3}
                  required
                  value={newFront}
                  onChange={(e) => setNewFront(e.target.value)}
                  placeholder="Gunakan {{kata kunci}} untuk membuat kartu Cloze Deletion otomatis"
                  className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                />
                <p className="mt-1 font-mono text-[10px] text-[var(--text-muted)]">
                  Tip Cloze: contoh &quot;Proses penguatan sinapsis disebut {"{{LTP}}"}&quot;
                </p>
              </div>

              <div>
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Sisi Belakang / Jawaban *
                </label>
                <textarea
                  rows={3}
                  required
                  value={newBack}
                  onChange={(e) => setNewBack(e.target.value)}
                  placeholder="Jawaban ringkas & akurat (mendukung Markdown/LaTeX)"
                  className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Petunjuk / Hint (Opsional)
                </label>
                <input
                  type="text"
                  value={newHint}
                  onChange={(e) => setNewHint(e.target.value)}
                  placeholder="Petunjuk singkat tanpa membocorkan jawaban"
                  className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={creatingCard || !newFront.trim() || !newBack.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2 text-xs font-bold text-[var(--accent-fg)] disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Simpan Kartu</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Current Flashcard Modal */}
      {editModalOpen && currentItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit Kartu Flashcard"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={() => setEditModalOpen(false)}
            className="fixed inset-0 bg-black/65 backdrop-blur-[2px]"
          />
          <form
            onSubmit={(e) => void handleSaveCardEdit(e)}
            className="relative z-10 max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                Edit Kartu Flashcard
              </h2>
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                aria-label="Tutup form edit kartu"
                className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Sisi Depan / Pertanyaan *
                </label>
                <textarea
                  rows={3}
                  required
                  aria-label="Edit Sisi Depan Kartu"
                  value={editFront}
                  onChange={(e) => setEditFront(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Sisi Belakang / Jawaban *
                </label>
                <textarea
                  rows={3}
                  required
                  aria-label="Edit Sisi Belakang Kartu"
                  value={editBack}
                  onChange={(e) => setEditBack(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Petunjuk / Hint
                </label>
                <input
                  type="text"
                  aria-label="Edit Petunjuk Kartu"
                  value={editHint}
                  onChange={(e) => setEditHint(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingCardEdit || !editFront.trim() || !editBack.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2 text-xs font-bold text-[var(--accent-fg)] disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" />
                <span>Simpan Perubahan</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Deck Browser & Anki CSV Export Modal */}
      {deckBrowserOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Daftar Kartu Flashcard"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={() => setDeckBrowserOpen(false)}
            className="fixed inset-0 bg-black/65 backdrop-blur-[2px]"
          />
          <div className="relative z-10 flex max-h-[85dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-5 py-3.5">
              <div>
                <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
                  Daftar Kartu ({allEligibleCards.length} Kartu)
                </h2>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Cari kartu, pantau kartu sering lupa, atau ekspor CSV untuk Anki
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportAnkiCsv}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-3 py-1.5 text-xs font-bold text-[var(--accent-fg)] hover:opacity-90"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Ekspor Anki (.csv)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeckBrowserOpen(false)}
                  aria-label="Tutup daftar kartu"
                  className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-bg)] px-5 py-3">
              <div className="relative flex-1 min-w-[160px]">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={deckSearch}
                  onChange={(e) => setDeckSearch(e.target.value)}
                  placeholder="Cari pertanyaan atau jawaban kartu..."
                  aria-label="Cari kartu di deck browser"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-primary)] focus:border-[var(--highlight)] focus:outline-none"
                />
              </div>
              <div className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-0.5 text-[11px]">
                {(
                  [
                    { id: "all", label: "Semua" },
                    { id: "due", label: "Due" },
                    { id: "leech", label: "Sering Lupa" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDeckFilterTag(tab.id)}
                    className={`rounded-lg px-2.5 py-1 font-bold transition-colors ${
                      deckFilterTag === tab.id
                        ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {(() => {
                const nowMs = deckBrowserSnapshotMs;
                const filteredCards = allEligibleCards.filter((c) => {
                  if (
                    deckFilterTag === "due" &&
                    new Date(c.due).getTime() > nowMs &&
                    c.reps > 0
                  ) {
                    return false;
                  }
                  if (deckFilterTag === "leech" && c.lapses < 4) return false;
                  if (deckSearch.trim()) {
                    const q = deckSearch.trim().toLowerCase();
                    if (
                      !`${c.front} ${c.back} ${c.hint ?? ""}`
                        .toLowerCase()
                        .includes(q)
                    ) {
                      return false;
                    }
                  }
                  return true;
                });

                if (filteredCards.length === 0) {
                  return (
                    <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                      Tidak ada kartu yang cocok dengan filter ini.
                    </div>
                  );
                }

                return filteredCards.map((c, idx) => (
                  <div
                    key={c.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-[var(--text-muted)]">
                        <span>#{idx + 1}</span>
                        <span>· {stateLabel(c.state)}</span>
                        <span>· Ulang {c.reps}×</span>
                        {c.lapses >= 4 && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-bold text-amber-300">
                            Sering Lupa {c.lapses}×
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-bold text-[var(--text-primary)] line-clamp-2">
                        <RichContent content={c.front} clozeMode="reveal" />
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] line-clamp-2">
                        <RichContent content={c.back} />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteCurrentCard(c)}
                      aria-label={`Hapus kartu ${idx + 1}`}
                      className="shrink-0 rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-muted)] hover:border-[var(--status-danger)] hover:text-[var(--status-danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ));
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
