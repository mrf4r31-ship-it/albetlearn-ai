import {
  db,
  type ConceptNode,
  type LearningModeId,
  type StudyLog,
} from "@/lib/db/dexie";
import type { Rating } from "ts-fsrs";
import {
  syncModuleMasteryGating,
  updateBktMastery,
  type ConfidenceLevel,
} from "@/lib/cognitive/bkt";
import {
  propagateFireCredit,
  type FirePropagationResult,
} from "@/lib/cognitive/fire";
import { useSettingsStore } from "@/store/useSettingsStore";

export const LEARNING_UPDATED_EVENT = "albetlearn:learning-updated";

export interface LearningUpdatedDetail {
  moduleId: string;
  mode?: string;
  timestamp: number;
}

/**
 * Broadcasts an immediate in-browser signal whenever any study mode commits
 * BKT, FIRe, FSRS, or mastery changes so ReadinessBar, ModeWorkspace Next-Step,
 * FocusHome, and Analytics refresh with zero stale state.
 */
export function emitLearningDataChanged(moduleId: string, mode?: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<LearningUpdatedDetail>(LEARNING_UPDATED_EVENT, {
      detail: { moduleId, mode, timestamp: Date.now() },
    })
  );
}

export interface RecordLearningOutcomeParams {
  moduleId: string;
  nodeId: string;
  mode: LearningModeId;
  isCorrect: boolean;
  confidence?: ConfidenceLevel | null;
  rating?: Rating;
  itemId?: string;
  durationMs?: number;
  notes?: string;
  /** Explicitly flag active misconception on miss (e.g. missed in Blurting or Salah+Yakin) */
  flagMisconception?: boolean;
  /** Optional gentle exposure boost (e.g. Podcast/Notes) capped so passive review never falsely masters */
  exposureBoost?: { delta: number; maxCap: number };
  /** Optional quest progress hook */
  questType?: "card" | "quiz" | "session";
}

export interface RecordLearningOutcomeResult {
  node: ConceptNode | null;
  bktBefore: number;
  bktAfter: number;
  fireResult: FirePropagationResult;
  unlockedNewPos: boolean;
}

const EMPTY_FIRE: FirePropagationResult = {
  applied: false,
  totalCredit: 0,
  affectedNodes: [],
};

/**
 * Single Source of Truth for committing a concept-level learning outcome:
 * 1. Updates BKT mastery (or bounded exposure lift) atomically on the fresh ConceptNode
 * 2. Resolves or flags misconceptions consistently against `bktThreshold`
 * 3. Propagates FIRe credit upstream to prerequisite Pos Penaklukan
 * 4. Re-syncs Mastery Gating locks across the module immediately
 * 5. Writes a standardized StudyLog row (keeps Home, Analytics, Streak & Readiness 100% synced)
 * 6. Optionally advances Daily Quest progress
 */
export async function recordLearningOutcome(
  params: RecordLearningOutcomeParams
): Promise<RecordLearningOutcomeResult> {
  const {
    moduleId,
    nodeId,
    mode,
    isCorrect,
    confidence = null,
    rating,
    itemId,
    durationMs = 0,
    notes,
    flagMisconception = false,
    exposureBoost,
    questType,
  } = params;

  const settings = useSettingsStore.getState();
  const { bktThreshold, fireEnabled, fireCreditWeight, masteryGating } =
    settings.cognitive;
  const nowMs = Date.now();

  const freshNode = await db.nodes.get(nodeId);
  let bktBefore = freshNode?.masteryScore ?? 0;
  let bktAfter = bktBefore;
  let updatedNode: ConceptNode | null = freshNode ?? null;
  let fireResult: FirePropagationResult = EMPTY_FIRE;
  let unlockedNewPos = false;

  if (freshNode) {
    bktBefore = freshNode.masteryScore;
    if (exposureBoost) {
      bktAfter =
        bktBefore < exposureBoost.maxCap
          ? Number(
              Math.min(
                exposureBoost.maxCap,
                bktBefore + exposureBoost.delta
              ).toFixed(4)
            )
          : bktBefore;
    } else {
      bktAfter = updateBktMastery(bktBefore, isCorrect, { confidence });
    }

    const nextHasMisconception = flagMisconception
      ? true
      : isCorrect && bktAfter >= bktThreshold
        ? false
        : freshNode.hasMisconception;

    const nextMisconceptionCount = flagMisconception
      ? (freshNode.misconceptionCount ?? 0) + 1
      : freshNode.misconceptionCount ?? 0;

    updatedNode = {
      ...freshNode,
      masteryScore: bktAfter,
      hasMisconception: nextHasMisconception,
      misconceptionCount: nextMisconceptionCount,
      lastReviewedAt: nowMs,
      updatedAt: nowMs,
    };

    await db.nodes.update(freshNode.id, {
      masteryScore: updatedNode.masteryScore,
      hasMisconception: updatedNode.hasMisconception,
      misconceptionCount: updatedNode.misconceptionCount,
      lastReviewedAt: nowMs,
      updatedAt: nowMs,
    });

    const gain = Number((bktAfter - bktBefore).toFixed(4));
    const prevUnlockedCount = (
      await db.nodes.where("moduleId").equals(moduleId).toArray()
    ).filter((n) => n.unlocked).length;

    if (gain >= 0.02 && !exposureBoost) {
      fireResult = await propagateFireCredit({
        moduleId,
        completedNodeId: freshNode.id,
        baseDelta: gain,
        fireEnabled,
        fireCreditWeightPercent: fireCreditWeight,
        bktThreshold,
        masteryGating,
      });
    }

    const syncedNodes = await syncModuleMasteryGating(moduleId, {
      masteryGating,
      bktThreshold,
    });
    const nextUnlockedCount = syncedNodes.filter((n) => n.unlocked).length;
    unlockedNewPos = nextUnlockedCount > prevUnlockedCount;
  }

  const logEntry: StudyLog = {
    id: `log_${mode}_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
    moduleId,
    nodeId,
    itemId,
    mode,
    isCorrect,
    rating,
    bktBefore,
    bktAfter,
    fireCreditApplied: fireResult.applied ? fireResult.totalCredit : 0,
    durationMs,
    notes,
    createdAt: nowMs,
  };
  await db.studyLogs.put(logEntry);
  await db.modules.update(moduleId, { updatedAt: nowMs }).catch(() => {});

  if (questType) {
    settings.recordQuestProgress(questType);
  }

  emitLearningDataChanged(moduleId, mode);

  return {
    node: updatedNode,
    bktBefore,
    bktAfter,
    fireResult,
    unlockedNewPos,
  };
}

export interface BatchNodeOutcomeInput {
  nodeId: string;
  isCorrect: boolean;
  flagMisconception?: boolean;
  exposureBoost?: { delta: number; maxCap: number };
}

export interface RecordBatchLearningOutcomesParams {
  moduleId: string;
  mode: LearningModeId;
  outcomes: BatchNodeOutcomeInput[];
  overallPassed: boolean;
  durationMs: number;
  notes: string;
  primaryNodeId?: string;
  questType?: "card" | "quiz" | "session";
}

export interface RecordBatchLearningOutcomesResult {
  updatedNodes: ConceptNode[];
  fireResult: FirePropagationResult;
  unlockedNewPos: boolean;
}

/**
 * Atomic multi-concept outcome commit for session-wide modes (Blurting, Podcast, etc.):
 * - Updates every evaluated concept consistently with BKT & misconception rules
 * - Propagates FIRe credit from the top-gaining mastered concept
 * - Syncs Mastery Gating ONCE so dependent Pos Penaklukan unlock immediately
 * - Writes one unified StudyLog row so Home, Streak & Analytics stay 100% accurate
 */
export async function recordBatchLearningOutcomes(
  params: RecordBatchLearningOutcomesParams
): Promise<RecordBatchLearningOutcomesResult> {
  const {
    moduleId,
    mode,
    outcomes,
    overallPassed,
    durationMs,
    notes,
    primaryNodeId,
    questType,
  } = params;

  const settings = useSettingsStore.getState();
  const { bktThreshold, fireEnabled, fireCreditWeight, masteryGating } =
    settings.cognitive;
  const nowMs = Date.now();

  const beforeNodes = await db.nodes
    .where("moduleId")
    .equals(moduleId)
    .toArray();
  const prevUnlockedCount = beforeNodes.filter((n) => n.unlocked).length;
  const nodeMap = new Map(beforeNodes.map((n) => [n.id, n]));

  let topGainNodeId: string | null = null;
  let topGainDelta = 0;

  await db.transaction("rw", [db.nodes, db.studyLogs], async () => {
    for (const item of outcomes) {
      const freshNode = nodeMap.get(item.nodeId);
      if (!freshNode) continue;

      const before = freshNode.masteryScore;
      const after = item.exposureBoost
        ? before < item.exposureBoost.maxCap
          ? Number(
              Math.min(
                item.exposureBoost.maxCap,
                before + item.exposureBoost.delta
              ).toFixed(4)
            )
          : before
        : updateBktMastery(before, item.isCorrect);

      const nextHasMisconception = item.flagMisconception
        ? true
        : item.isCorrect && after >= bktThreshold
          ? false
          : freshNode.hasMisconception;

      const nextMisconceptionCount = item.flagMisconception
        ? (freshNode.misconceptionCount ?? 0) + 1
        : freshNode.misconceptionCount ?? 0;

      await db.nodes.update(freshNode.id, {
        masteryScore: after,
        hasMisconception: nextHasMisconception,
        misconceptionCount: nextMisconceptionCount,
        lastReviewedAt: nowMs,
        updatedAt: nowMs,
      });

      const delta = Number((after - before).toFixed(4));
      if (!item.exposureBoost && delta > topGainDelta) {
        topGainDelta = delta;
        topGainNodeId = freshNode.id;
      }
    }

    await db.studyLogs.put({
      id: `log_${mode}_batch_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
      moduleId,
      nodeId: primaryNodeId ?? outcomes[0]?.nodeId,
      mode,
      isCorrect: overallPassed,
      durationMs: Math.max(1_000, durationMs),
      notes,
      createdAt: nowMs,
    });
  });

  let fireResult: FirePropagationResult = EMPTY_FIRE;
  if (topGainNodeId && topGainDelta >= 0.04) {
    fireResult = await propagateFireCredit({
      moduleId,
      completedNodeId: topGainNodeId,
      baseDelta: topGainDelta,
      fireEnabled,
      fireCreditWeightPercent: fireCreditWeight,
      bktThreshold,
      masteryGating,
    });
  }

  const syncedNodes = await syncModuleMasteryGating(moduleId, {
    masteryGating,
    bktThreshold,
  });
  await db.modules.update(moduleId, { updatedAt: nowMs }).catch(() => {});
  const unlockedNewPos =
    syncedNodes.filter((n) => n.unlocked).length > prevUnlockedCount;

  if (questType) {
    settings.recordQuestProgress(questType);
  }

  emitLearningDataChanged(moduleId, mode);

  return {
    updatedNodes: syncedNodes,
    fireResult,
    unlockedNewPos,
  };
}

export type SmartNextActionTarget = "graph" | "notes" | "recall" | "quiz" | "boss" | "feynman";

export interface SmartModuleNextAction {
  target: SmartNextActionTarget;
  focusNodeId?: string;
  eyebrow: string;
  description: string;
  actionLabel: string;
  /** Compact 1–3 word pill label for ModeWorkspace top bar (desktop & mobile) */
  shortLabel: string;
  estimate: string;
  accent: "blue" | "amber" | "emerald";
}

/**
 * Inspects real Dexie state for a module and returns the highest-leverage next study
 * action across modes so no feature ever ends in a dead end.
 */
export async function computeSmartModuleNextAction(
  moduleId: string,
  currentMode: LearningModeId | "blurting" | "podcast" | "notes" | "source" | "capture"
): Promise<SmartModuleNextAction | null> {
  const [nodes, cards, logCount] = await Promise.all([
    db.nodes.where("moduleId").equals(moduleId).toArray(),
    db.flashcards.where("moduleId").equals(moduleId).toArray(),
    db.studyLogs.where("moduleId").equals(moduleId).count(),
  ]);

  if (nodes.length === 0) return null;

  const bktThreshold = useSettingsStore.getState().cognitive.bktThreshold;
  const nowMs = Date.now();
  const misconceptionNode = nodes
    .filter((n) => n.hasMisconception)
    .sort((a, b) => a.masteryScore - b.masteryScore)[0];
  const dueCards = cards.filter(
    (c) => (c.reps ?? 0) === 0 || new Date(c.due).getTime() <= nowMs
  );
  const avgMastery =
    nodes.reduce((sum, n) => sum + n.masteryScore, 0) / nodes.length;
  const nextWeakNode = nodes
    .filter((n) => n.unlocked && n.masteryScore < bktThreshold)
    .sort((a, b) => a.masteryScore - b.masteryScore)[0];

  // 1. Active misconception -> direct targeted repair
  if (misconceptionNode) {
    if (currentMode !== "recall") {
      return {
        target: "recall",
        focusNodeId: misconceptionNode.id,
        eyebrow: "Perbaiki Celah Pemahaman",
        description: `Konsep "${misconceptionNode.title}" masih rawan miskonsepsi — kunci ulang lewat Flashcard terfokus.`,
        actionLabel: "Latih Flashcard Konsep Ini",
        shortLabel: "Koreksi Kartu",
        estimate: "~2 mnt",
        accent: "amber",
      };
    }
    return {
      target: "quiz",
      focusNodeId: misconceptionNode.id,
      eyebrow: "Uji Ulang Pemahaman",
      description: `Buktikan miskonsepsi di "${misconceptionNode.title}" sudah tuntas lewat Kuis Adaptif.`,
      actionLabel: "Lanjut Kuis Perbaikan",
      shortLabel: "Kuis Koreksi",
      estimate: "~3 mnt",
      accent: "amber",
    };
  }

  // 2. Fresh module (0 logs) currently on Peta -> read structured Catatan first
  if (logCount === 0 && currentMode === "graph") {
    return {
      target: "notes",
      eyebrow: "Pahami Inti Materi",
      description: "Baca ringkasan terstruktur terlebih dahulu sebelum masuk latihan memori.",
      actionLabel: "Buka Catatan",
      shortLabel: "Catatan",
      estimate: "~2 mnt",
      accent: "blue",
    };
  }

  // 3. High mastery ready for Boss Bab
  if (avgMastery >= 0.72 && currentMode !== "quiz") {
    return {
      target: "boss",
      eyebrow: "Siap Penaklukan Akhir",
      description: `Penguasaan modul sudah ${Math.round(avgMastery * 100)}%. Saatnya uji tuntas di Arena Boss Bab!`,
      actionLabel: "Tantang Boss Bab",
      shortLabel: "Boss Bab",
      estimate: "~4 mnt",
      accent: "emerald",
    };
  }

  // 4. Due Flashcards waiting
  if (dueCards.length >= 2 && currentMode !== "recall") {
    return {
      target: "recall",
      focusNodeId: nextWeakNode?.id,
      eyebrow: "Kunci Memori Aktif",
      description: `Ada ${dueCards.length} kartu jatuh tempo yang siap dikunci ke memori jangka panjang.`,
      actionLabel: "Review Flashcard",
      shortLabel: `Flashcard (${dueCards.length})`,
      estimate: "~2 mnt",
      accent: "blue",
    };
  }

  // 5. Next unmastered Pos on the Conquest Map
  if (nextWeakNode && currentMode !== "graph") {
    return {
      target: "graph",
      focusNodeId: nextWeakNode.id,
      eyebrow: "Lanjut Pos Penaklukan",
      description: `Pos "${nextWeakNode.title}" (${Math.round(nextWeakNode.masteryScore * 100)}%) menunggu untuk ditaklukkan.`,
      actionLabel: "Buka Peta Pos",
      shortLabel: "Peta Pos",
      estimate: "~3 mnt",
      accent: "blue",
    };
  }

  // 6. Otherwise test via Adaptive Quiz
  return {
    target: "quiz",
    eyebrow: "Validasi Pemahaman",
    description:
      "Uji ketajaman konsep dengan soal adaptif agar progres Pos Penaklukan naik lebih cepat.",
    actionLabel: "Mulai Kuis Cepat",
    shortLabel: "Kuis Adaptif",
    estimate: "~3 mnt",
    accent: "emerald",
  };
}
