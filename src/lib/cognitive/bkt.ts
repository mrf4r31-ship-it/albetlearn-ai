import { db, type ConceptEdge, type ConceptNode } from "@/lib/db/dexie";

export type ConfidenceLevel = "tebak" | "ragu" | "yakin";

export type NodeVisualStatus = "mastered" | "learning" | "misconception" | "locked";

export interface BktUpdateOptions {
  confidence?: ConfidenceLevel | null;
  pSlip?: number;
  pGuess?: number;
  pTransit?: number;
}

export interface MasteryGatingConfig {
  masteryGating: boolean;
  bktThreshold: number;
}

export interface PrerequisiteCheckItem {
  node: ConceptNode;
  edge: ConceptEdge;
  met: boolean;
}

export interface PrerequisiteStatus {
  unlocked: boolean;
  prerequisites: PrerequisiteCheckItem[];
  unmetCount: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, Number(value.toFixed(4))));
}

/**
 * Bayesian Knowledge Tracing (BKT) mastery probability update.
 * Incorporates confidence calibration so "Benar + Tebak" gives conservative gain
 * and "Salah + Yakin" (active misconception) applies a steeper diagnostic drop.
 */
export function updateBktMastery(
  priorMastery: number,
  isCorrect: boolean,
  options?: BktUpdateOptions
): number {
  // Use a sensible non-zero effective prior when starting from 0 so Bayes update can move
  const prior = Math.min(0.99, Math.max(0.15, priorMastery));
  const confidence = options?.confidence ?? null;

  let pSlip = options?.pSlip ?? 0.1;
  let pGuess = options?.pGuess ?? 0.2;
  let pTransit = options?.pTransit ?? 0.25;

  if (confidence === "tebak") {
    pGuess = isCorrect ? 0.45 : 0.25;
    pTransit = isCorrect ? 0.12 : 0.08;
  } else if (confidence === "ragu") {
    pGuess = 0.22;
    pTransit = isCorrect ? 0.24 : 0.1;
  } else if (confidence === "yakin") {
    pSlip = isCorrect ? 0.06 : 0.05;
    pGuess = isCorrect ? 0.1 : 0.15;
    pTransit = isCorrect ? 0.35 : 0.0;
  }

  let posterior: number;
  if (isCorrect) {
    const numerator = prior * (1 - pSlip);
    const denominator = numerator + (1 - prior) * pGuess;
    posterior = denominator > 0 ? numerator / denominator : prior;
  } else {
    const numerator = prior * pSlip;
    const denominator = numerator + (1 - prior) * (1 - pGuess);
    posterior = denominator > 0 ? numerator / denominator : prior * 0.5;
  }

  let updated = posterior + (1 - posterior) * pTransit;

  // Enforce monotonic intuition for learner feedback:
  if (isCorrect) {
    const minGain =
      confidence === "yakin" ? 0.24 : confidence === "tebak" ? 0.08 : 0.16;
    updated = Math.max(updated, priorMastery + minGain);
  } else if (confidence === "yakin") {
    // Active misconception: pull below prior decisively without ever increasing 0% mastery
    const floorVal = priorMastery < 0.05 ? 0 : 0.05;
    updated = Math.min(updated, priorMastery, Math.max(floorVal, priorMastery - 0.22));
  } else {
    const floorVal = priorMastery < 0.05 ? 0 : 0.05;
    updated = Math.min(updated, priorMastery, Math.max(floorVal, priorMastery - 0.1));
  }

  return clamp01(updated);
}

/**
 * Checks whether all prerequisite nodes meet the BKT threshold when Mastery Gating is active.
 */
export function getPrerequisiteStatus(
  nodeId: string,
  allNodes: ConceptNode[],
  allEdges: ConceptEdge[],
  config: MasteryGatingConfig
): PrerequisiteStatus {
  const nodeMap = new Map(allNodes.map((n) => [n.id, n]));
  const incomingEdges = allEdges.filter((e) => e.targetNodeId === nodeId);

  const prerequisites: PrerequisiteCheckItem[] = [];
  for (const edge of incomingEdges) {
    const prereqNode = nodeMap.get(edge.sourceNodeId);
    if (!prereqNode) continue;
    prerequisites.push({
      node: prereqNode,
      edge,
      met: prereqNode.masteryScore >= config.bktThreshold,
    });
  }

  const unmetCount = prerequisites.filter((p) => !p.met).length;
  const unlocked = !config.masteryGating || unmetCount === 0;

  return {
    unlocked,
    prerequisites,
    unmetCount,
  };
}

export function isNodeUnlocked(
  nodeId: string,
  allNodes: ConceptNode[],
  allEdges: ConceptEdge[],
  config: MasteryGatingConfig
): boolean {
  return getPrerequisiteStatus(nodeId, allNodes, allEdges, config).unlocked;
}

/**
 * Maps a node's mastery, lock status, and misconception flag to its visual DAG status:
 * - locked (Abu-abu)
 * - misconception (Merah)
 * - mastered (Hijau)
 * - learning (Kuning)
 */
export function computeNodeVisualStatus(
  node: ConceptNode,
  unlocked: boolean,
  bktThreshold: number
): NodeVisualStatus {
  if (!unlocked) return "locked";
  if (node.hasMisconception) return "misconception";
  if (node.masteryScore >= bktThreshold) return "mastered";
  return "learning";
}

/**
 * Recomputes and persists the `unlocked` state of every node in a module
 * based on current Mastery Gating & BKT threshold settings.
 */
export async function syncModuleMasteryGating(
  moduleId: string,
  config: MasteryGatingConfig
): Promise<ConceptNode[]> {
  const [nodes, edges] = await Promise.all([
    db.nodes.where("moduleId").equals(moduleId).toArray(),
    db.edges.where("moduleId").equals(moduleId).toArray(),
  ]);

  const now = Date.now();
  const updates: ConceptNode[] = [];

  for (const node of nodes) {
    const nextUnlocked = isNodeUnlocked(node.id, nodes, edges, config);
    if (node.unlocked !== nextUnlocked) {
      const updated = { ...node, unlocked: nextUnlocked, updatedAt: now };
      updates.push(updated);
    }
  }

  if (updates.length > 0) {
    await db.nodes.bulkPut(updates);
  }

  return nodes.map((n) => {
    const changed = updates.find((u) => u.id === n.id);
    return changed ?? n;
  });
}
