import { db, type ConceptEdge, type ConceptNode } from "@/lib/db/dexie";
import { syncModuleMasteryGating } from "@/lib/cognitive/bkt";

export interface FireAffectedNode {
  nodeId: string;
  title: string;
  credit: number;
  previousMastery: number;
  newMastery: number;
  hop: number;
}

export interface FirePropagationParams {
  moduleId: string;
  completedNodeId: string;
  baseDelta: number;
  fireEnabled: boolean;
  fireCreditWeightPercent: number;
  bktThreshold: number;
  masteryGating: boolean;
}

export interface FirePropagationResult {
  applied: boolean;
  totalCredit: number;
  affectedNodes: FireAffectedNode[];
}

const MIN_PROPAGATION_CREDIT = 0.01;
const MAX_HOPS = 4;

/**
 * Fractional Implicit Repetition (FIRe) engine:
 * When an advanced concept node is practiced or mastered, flows fractional
 * mastery credit upstream to all prerequisite ancestor nodes in AlbetLearnDB,
 * scaled by both the user's Settings Studio `fireCreditWeight` (%) and each edge's `weight`.
 */
export async function propagateFireCredit(
  params: FirePropagationParams
): Promise<FirePropagationResult> {
  const {
    moduleId,
    completedNodeId,
    baseDelta,
    fireEnabled,
    fireCreditWeightPercent,
    bktThreshold,
    masteryGating,
  } = params;

  if (!fireEnabled || baseDelta <= 0 || fireCreditWeightPercent <= 0) {
    return { applied: false, totalCredit: 0, affectedNodes: [] };
  }

  const [nodes, edges] = await Promise.all([
    db.nodes.where("moduleId").equals(moduleId).toArray(),
    db.edges.where("moduleId").equals(moduleId).toArray(),
  ]);

  const nodeMap = new Map<string, ConceptNode>(nodes.map((n) => [n.id, n]));
  const incomingByTarget = new Map<string, ConceptEdge[]>();

  for (const edge of edges) {
    const list = incomingByTarget.get(edge.targetNodeId) ?? [];
    list.push(edge);
    incomingByTarget.set(edge.targetNodeId, list);
  }

  // BFS upstream from completedNodeId -> prerequisites (sourceNodeId)
  const settingsRatio = Math.min(1, Math.max(0.05, fireCreditWeightPercent / 100));
  const creditByNode = new Map<string, { credit: number; hop: number }>();

  interface QueueItem {
    nodeId: string;
    incomingCredit: number;
    hop: number;
  }

  const queue: QueueItem[] = [
    { nodeId: completedNodeId, incomingCredit: baseDelta, hop: 0 },
  ];
  const visitedPaths = new Set<string>([completedNodeId]);

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.hop >= MAX_HOPS) continue;

    const prereqEdges = incomingByTarget.get(current.nodeId) ?? [];
    for (const edge of prereqEdges) {
      const prereqId = edge.sourceNodeId;
      if (prereqId === completedNodeId || !nodeMap.has(prereqId)) continue;

      const edgeFactor = Math.min(1, Math.max(0.1, edge.weight || 0.35));
      const propagated = Number(
        (current.incomingCredit * settingsRatio * (0.5 + edgeFactor * 0.5)).toFixed(4)
      );

      if (propagated < MIN_PROPAGATION_CREDIT) continue;

      const existing = creditByNode.get(prereqId);
      const nextHop = current.hop + 1;
      creditByNode.set(prereqId, {
        credit: Number(
          Math.min(0.45, (existing?.credit ?? 0) + propagated).toFixed(4)
        ),
        hop: existing ? Math.min(existing.hop, nextHop) : nextHop,
      });

      const pathKey = `${prereqId}@${nextHop}`;
      if (!visitedPaths.has(pathKey)) {
        visitedPaths.add(pathKey);
        queue.push({
          nodeId: prereqId,
          incomingCredit: propagated,
          hop: nextHop,
        });
      }
    }
  }

  if (creditByNode.size === 0) {
    return { applied: false, totalCredit: 0, affectedNodes: [] };
  }

  const now = Date.now();
  const updatedNodes: ConceptNode[] = [];
  const affectedNodes: FireAffectedNode[] = [];
  let totalCredit = 0;

  for (const [nodeId, info] of creditByNode.entries()) {
    const node = nodeMap.get(nodeId);
    if (!node) continue;

    const previousMastery = node.masteryScore;
    const newMastery = Math.min(
      1,
      Number((previousMastery + info.credit).toFixed(4))
    );
    const actualDelta = Number((newMastery - previousMastery).toFixed(4));
    if (actualDelta < MIN_PROPAGATION_CREDIT) continue;
    const credited = actualDelta;

    const updated: ConceptNode = {
      ...node,
      masteryScore: newMastery,
      fireCredit: Number(((node.fireCredit ?? 0) + credited).toFixed(4)),
      hasMisconception:
        newMastery >= bktThreshold ? false : node.hasMisconception,
      lastReviewedAt: now,
      updatedAt: now,
    };

    updatedNodes.push(updated);
    totalCredit = Number((totalCredit + credited).toFixed(4));
    affectedNodes.push({
      nodeId: node.id,
      title: node.title,
      credit: credited,
      previousMastery,
      newMastery,
      hop: info.hop,
    });
  }

  if (updatedNodes.length > 0) {
    await db.nodes.bulkPut(updatedNodes);
    await syncModuleMasteryGating(moduleId, { masteryGating, bktThreshold });
  }

  affectedNodes.sort((a, b) => a.hop - b.hop || b.credit - a.credit);

  return {
    applied: affectedNodes.length > 0,
    totalCredit,
    affectedNodes,
  };
}
