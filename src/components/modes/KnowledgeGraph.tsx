"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Compass,
  Crown,
  FileText,
  Flag,
  Flame,
  GraduationCap,
  Layers,
  Lock,
  Map as MapIcon,
  MessageSquare,
  Pencil,
  Plus,
  Save,
  ShieldAlert,
  Sparkles,
  StickyNote,
  Swords,
  X,
} from "lucide-react";
import {
  db,
  type ConceptEdge,
  type ConceptNode,
  type StudyModule,
} from "@/lib/db/dexie";
import {
  computeNodeVisualStatus,
  getPrerequisiteStatus,
  syncModuleMasteryGating,
  type NodeVisualStatus,
} from "@/lib/cognitive/bkt";
import {
  propagateFireCredit,
  type FirePropagationResult,
} from "@/lib/cognitive/fire";
import { emitLearningDataChanged } from "@/lib/cognitive/learningEngine";
import { RichContent } from "@/components/common/RichContent";
import { SpeakButton } from "@/components/common/SpeakButton";
import { ContextualExplain } from "@/components/common/ContextualExplain";
import { GuidedLessonView } from "@/components/modes/GuidedLessonView";
import {
  XpFloater,
  type XpFloatItem,
} from "@/components/common/MotionPrimitives";
import { playNodeUnlock, playTick } from "@/lib/audio/soundEngine";
import { useSettingsStore } from "@/store/useSettingsStore";

const STATUS_STYLES: Record<
  NodeVisualStatus,
  {
    label: string;
    color: string;
    stroke: string;
    badgeBg: string;
    badgeText: string;
    glow: string;
  }
> = {
  mastered: {
    label: "Dikuasai",
    color: "var(--status-ok)",
    stroke: "#4ade80",
    badgeBg: "var(--status-ok-soft)",
    badgeText: "var(--status-ok)",
    glow: "rgba(74, 222, 128, 0.22)",
  },
  learning: {
    label: "Aktif",
    color: "var(--highlight)",
    stroke: "#60a5fa",
    badgeBg: "var(--accent-soft)",
    badgeText: "var(--highlight)",
    glow: "rgba(96, 165, 250, 0.26)",
  },
  misconception: {
    label: "Diserang",
    color: "var(--status-warn)",
    stroke: "#fbbf24",
    badgeBg: "var(--status-warn-soft)",
    badgeText: "var(--status-warn)",
    glow: "rgba(251, 191, 36, 0.26)",
  },
  locked: {
    label: "Berkabut",
    color: "var(--text-muted)",
    stroke: "#64748b",
    badgeBg: "var(--surface-elevated)",
    badgeText: "var(--text-muted)",
    glow: "rgba(100, 116, 139, 0.1)",
  },
};

function StatusIcon({
  status,
  className,
}: {
  status: NodeVisualStatus;
  className?: string;
}) {
  switch (status) {
    case "mastered":
      return <Flag className={className} aria-hidden="true" />;
    case "learning":
      return <Compass className={className} aria-hidden="true" />;
    case "misconception":
      return <Flame className={className} aria-hidden="true" />;
    case "locked":
      return <Lock className={className} aria-hidden="true" />;
  }
}

/**
 * Topologically orders concept nodes so Pos 01 is always a foundation node
 * and subsequent conquest posts flow cleanly toward the Boss Gate.
 */
function orderNodesForConquest(
  nodes: ConceptNode[],
  edges: ConceptEdge[]
): ConceptNode[] {
  if (nodes.length <= 1) return nodes;
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const inDegree = new Map<string, number>();
  const children = new Map<string, string[]>();

  for (const n of nodes) {
    inDegree.set(n.id, 0);
    children.set(n.id, []);
  }
  for (const e of edges) {
    if (!nodeMap.has(e.sourceNodeId) || !nodeMap.has(e.targetNodeId)) continue;
    if (e.sourceNodeId === e.targetNodeId) continue;
    inDegree.set(e.targetNodeId, (inDegree.get(e.targetNodeId) ?? 0) + 1);
    children.get(e.sourceNodeId)!.push(e.targetNodeId);
  }

  const queue: string[] = [];
  for (const n of nodes) {
    if ((inDegree.get(n.id) ?? 0) === 0) queue.push(n.id);
  }

  const result: ConceptNode[] = [];
  const visited = new Set<string>();

  while (queue.length > 0) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const node = nodeMap.get(id);
    if (node) result.push(node);
    for (const next of children.get(id) ?? []) {
      const rem = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, rem);
      if (rem === 0 && !visited.has(next)) queue.push(next);
    }
  }

  for (const n of nodes) {
    if (!visited.has(n.id)) result.push(n);
  }
  return result;
}

function truncateLabel(raw: string, maxLen: number): string {
  const clean = raw.replace(/^\d+[\.\)]\s*/, "").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function buildSmoothConnector(
  from: { x: number; y: number },
  to: { x: number; y: number },
  verticalMode: boolean
): string {
  if (verticalMode) {
    const midY = (from.y + to.y) / 2;
    return `M ${from.x} ${from.y} C ${from.x} ${midY}, ${to.x} ${midY}, ${to.x} ${to.y}`;
  }
  // Same row horizontal curve vs row-to-row snake turn
  const dy = Math.abs(to.y - from.y);
  if (dy < 50) {
    const midX = (from.x + to.x) / 2;
    const archY = (from.y + to.y) / 2 + (from.x < to.x ? -18 : 18);
    return `M ${from.x} ${from.y} Q ${midX} ${archY} ${to.x} ${to.y}`;
  }
  // Smooth serpentine U-turn between rows
  const turnOffset = from.x > 400 ? 64 : -64;
  return `M ${from.x} ${from.y} C ${from.x + turnOffset} ${from.y + 42}, ${to.x + turnOffset} ${to.y - 42}, ${to.x} ${to.y}`;
}

function NodePersonalNotesBox({
  node,
  onNotesSaved,
}: {
  node: ConceptNode;
  onNotesSaved: (nodeId: string, notes: string) => void;
}) {
  const [notes, setNotes] = useState(node.personalNotes ?? "");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">(
    node.personalNotes ? "saved" : "idle"
  );
  const timerRef = useRef<number | null>(null);
  const lastSavedRef = useRef<string>(node.personalNotes ?? "");
  const draftRef = useRef<string>(node.personalNotes ?? "");

  const flushSave = useCallback(
    async (value: string) => {
      if (value === lastSavedRef.current) return;
      setSaveStatus("saving");
      const now = new Date().getTime();
      await db.nodes.update(node.id, {
        personalNotes: value,
        updatedAt: now,
      });
      lastSavedRef.current = value;
      onNotesSaved(node.id, value);
      setSaveStatus("saved");
    },
    [node.id, onNotesSaved]
  );

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
        if (draftRef.current !== lastSavedRef.current) {
          const val = draftRef.current;
          void db.nodes.update(node.id, {
            personalNotes: val,
            updatedAt: Date.now(),
          });
          lastSavedRef.current = val;
        }
      }
    };
  }, [node.id]);

  const handleChange = (nextVal: string) => {
    setNotes(nextVal);
    draftRef.current = nextVal;
    setSaveStatus("saving");
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void flushSave(nextVal);
    }, 450);
  };

  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={`personal-notes-${node.id}`}
          className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]"
        >
          <StickyNote className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Catatan Pribadi</span>
        </label>
        <span className="font-mono text-[10px] text-[var(--text-muted)]">
          {saveStatus === "saving"
            ? "Menyimpan..."
            : saveStatus === "saved"
              ? "Tersimpan otomatis"
              : "Auto-save"}
        </span>
      </div>
      <textarea
        id={`personal-notes-${node.id}`}
        aria-label="Catatan Pribadi"
        rows={3}
        value={notes}
        onChange={(e) => handleChange(e.target.value)}
        onBlur={() => {
          if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current);
            timerRef.current = null;
          }
          void flushSave(notes);
        }}
        placeholder="Tulis pengingat, rumus pribadi, atau contoh dosen..."
        className="w-full resize-y rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-2.5 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-bg)] focus:outline-none"
      />
    </div>
  );
}

interface KnowledgeGraphProps {
  activeModule: StudyModule;
  initialViewMode?: "map" | "guided";
  initialGuidedNodeId?: string | null;
  onPracticeNode: (nodeId: string) => void;
  onStartBossFight?: () => void;
  onAskTutor?: (prompt: string) => void;
  onActiveNodeChange?: (nodeTitle: string | null) => void;
  onDataUpdated: () => Promise<void>;
}

export function KnowledgeGraph({
  activeModule,
  initialViewMode = "map",
  initialGuidedNodeId = null,
  onPracticeNode,
  onStartBossFight,
  onAskTutor,
  onActiveNodeChange,
  onDataUpdated,
}: KnowledgeGraphProps) {
  const { cognitive, appearance } = useSettingsStore();

  const [viewMode, setViewMode] = useState<"map" | "guided">(initialViewMode);

  // Listen for AI Agent trigger to switch cleanly between Map & Belajar Bertahap (Guided)
  useEffect(() => {
    const onGraphView = (ev: Event) => {
      const detail = (ev as CustomEvent<{ view?: "map" | "guided" }>).detail;
      if (detail?.view === "guided" || detail?.view === "map") {
        setViewMode(detail.view);
      }
    };
    window.addEventListener("albetlearn:graph-view", onGraphView);
    return () => window.removeEventListener("albetlearn:graph-view", onGraphView);
  }, []);
  const [guidedNodeId, setGuidedNodeId] = useState<string | null>(
    initialGuidedNodeId
  );
  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [edges, setEdges] = useState<ConceptEdge[]>([]);
  const [loading, setLoading] = useState(true);
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [fireToast, setFireToast] = useState<FirePropagationResult | null>(null);
  const [xpFloaters, setXpFloaters] = useState<XpFloatItem[]>([]);
  const floaterSeqRef = useRef(0);

  // Edit Node inline state
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editMicroLesson, setEditMicroLesson] = useState("");
  const [editWorkedExample, setEditWorkedExample] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Add Manual Node modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newMicroLesson, setNewMicroLesson] = useState("");
  const [newWorkedExample, setNewWorkedExample] = useState("");
  const [newExamWeight, setNewExamWeight] = useState(3);
  const [newPrereqId, setNewPrereqId] = useState("");
  const [creatingNode, setCreatingNode] = useState(false);

  const moduleId = activeModule.id;

  const loadGraphData = useCallback(async () => {
    const [modNodes, modEdges] = await Promise.all([
      db.nodes.where("moduleId").equals(moduleId).toArray(),
      db.edges.where("moduleId").equals(moduleId).toArray(),
    ]);
    return { modNodes, modEdges };
  }, [moduleId]);

  useEffect(() => {
    let active = true;
    loadGraphData()
      .then(({ modNodes, modEdges }) => {
        if (!active) return;
        setNodes(modNodes);
        setEdges(modEdges);
        setFocusedNodeId((prev) =>
          prev && modNodes.some((n) => n.id === prev) ? prev : null
        );
        setDrawerOpen(false);
        setEditingNodeId(null);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadGraphData]);

  useEffect(() => {
    if (!initialGuidedNodeId) return;
    const id = window.requestAnimationFrame(() => {
      setGuidedNodeId(initialGuidedNodeId);
      setViewMode("guided");
    });
    return () => window.cancelAnimationFrame(id);
  }, [initialGuidedNodeId]);

  const reloadGraphFromDb = useCallback(async () => {
    const { modNodes, modEdges } = await loadGraphData();
    setNodes(modNodes);
    setEdges(modEdges);
    await onDataUpdated();
  }, [loadGraphData, onDataUpdated]);

  const handleGuidedNodeChange = useCallback(
    (_nodeId: string, nodeTitle: string) => {
      onActiveNodeChange?.(nodeTitle);
    },
    [onActiveNodeChange]
  );

  useEffect(() => {
    if (!fireToast) return;
    const timer = window.setTimeout(() => setFireToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [fireToast]);

  const gatingConfig = useMemo(
    () => ({
      masteryGating: cognitive.masteryGating,
      bktThreshold: cognitive.bktThreshold,
    }),
    [cognitive.masteryGating, cognitive.bktThreshold]
  );

  const orderedNodes = useMemo(
    () => orderNodesForConquest(nodes, edges),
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
    for (const node of orderedNodes) {
      const prereqs = getPrerequisiteStatus(
        node.id,
        orderedNodes,
        edges,
        gatingConfig
      );
      const status = computeNodeVisualStatus(
        node,
        prereqs.unlocked,
        cognitive.bktThreshold
      );
      map.set(node.id, { status, unlocked: prereqs.unlocked, prereqs });
    }
    return map;
  }, [orderedNodes, edges, gatingConfig, cognitive.bktThreshold]);

  const statusCounts = useMemo(() => {
    const counts: Record<NodeVisualStatus, number> = {
      mastered: 0,
      learning: 0,
      misconception: 0,
      locked: 0,
    };
    for (const meta of nodeMetaMap.values()) {
      counts[meta.status] += 1;
    }
    return counts;
  }, [nodeMetaMap]);

  const nextQuestNodeId = useMemo(() => {
    const ranked = orderedNodes
      .map((node) => ({ node, meta: nodeMetaMap.get(node.id) }))
      .filter((item) => Boolean(item.meta));

    const atRisk = ranked
      .filter((i) => i.meta?.status === "misconception")
      .sort((a, b) => a.node.masteryScore - b.node.masteryScore)[0];
    if (atRisk) return atRisk.node.id;

    const learning = ranked
      .filter(
        (i) =>
          i.meta?.status === "learning" &&
          i.node.masteryScore < cognitive.bktThreshold &&
          i.node.masteryScore > 0
      )
      .sort((a, b) => a.node.masteryScore - b.node.masteryScore)[0];
    if (learning) return learning.node.id;

    const fresh = ranked.find(
      (i) => i.meta?.status === "learning" && i.node.masteryScore === 0
    );
    return fresh?.node.id ?? orderedNodes[0]?.id ?? null;
  }, [orderedNodes, nodeMetaMap, cognitive.bktThreshold]);

  const regionConquestPct = useMemo(() => {
    if (orderedNodes.length === 0) return 0;
    return Math.round(
      (orderedNodes.reduce((sum, n) => sum + n.masteryScore, 0) /
        orderedNodes.length) *
        100
    );
  }, [orderedNodes]);

  const activeNodeId = focusedNodeId ?? nextQuestNodeId;
  const selectedNode = useMemo(
    () => orderedNodes.find((n) => n.id === activeNodeId) ?? null,
    [orderedNodes, activeNodeId]
  );
  const selectedNodeIndex = useMemo(
    () => orderedNodes.findIndex((n) => n.id === activeNodeId),
    [orderedNodes, activeNodeId]
  );
  const selectedMeta = selectedNode
    ? nodeMetaMap.get(selectedNode.id) ?? null
    : null;

  useEffect(() => {
    onActiveNodeChange?.(selectedNode?.title ?? null);
    return () => onActiveNodeChange?.(null);
  }, [selectedNode?.title, onActiveNodeChange]);

  // Desktop Serpentine Conquest Trail coordinates (4 posts per row + Boss Gate at end)
  const desktopMapLayout = useMemo(() => {
    const totalStops = orderedNodes.length + (onStartBossFight ? 1 : 0);
    const cols = 4;
    const width = 820;
    const padX = 112;
    const usableW = width - padX * 2;
    const rowHeight = 152;
    const topY = 82;
    const colXs = Array.from(
      { length: cols },
      (_, c) => Math.round(padX + (usableW / (cols - 1)) * c)
    );
    const waveY = [-14, 14, -10, 12];

    const coords: { x: number; y: number }[] = [];
    for (let i = 0; i < totalStops; i++) {
      const row = Math.floor(i / cols);
      const colInRow = i % cols;
      const isReversed = row % 2 === 1;
      const col = isReversed ? cols - 1 - colInRow : colInRow;
      coords.push({
        x: colXs[col],
        y: topY + row * rowHeight + waveY[col],
      });
    }

    const rows = Math.max(1, Math.ceil(totalStops / cols));
    const height = topY + (rows - 1) * rowHeight + 102;
    const nodeCoords = coords.slice(0, orderedNodes.length);
    const bossCoord = onStartBossFight ? coords[orderedNodes.length] : null;
    return { width, height, nodeCoords, bossCoord };
  }, [orderedNodes.length, onStartBossFight]);

  // Mobile S-Curve Vertical Conquest Trail coordinates (centered safe zone inside 340px wide SVG so labels never clip or collide with right edge)
  const mobileMapLayout = useMemo(() => {
    const totalStops = orderedNodes.length + (onStartBossFight ? 1 : 0);
    const width = 340;
    const stepY = 98;
    const topY = 62;
    const patternX = [118, 212, 126, 206];

    const coords: { x: number; y: number }[] = [];
    for (let i = 0; i < totalStops; i++) {
      const isBossStop = onStartBossFight && i === totalStops - 1;
      coords.push({
        x: isBossStop ? 170 : patternX[i % patternX.length],
        y: topY + i * stepY,
      });
    }
    const height = topY + Math.max(0, totalStops - 1) * stepY + 74;
    const nodeCoords = coords.slice(0, orderedNodes.length);
    const bossCoord = onStartBossFight ? coords[orderedNodes.length] : null;
    return { width, height, nodeCoords, bossCoord };
  }, [orderedNodes.length, onStartBossFight]);

  const beginEditNode = (node: ConceptNode) => {
    setEditingNodeId(node.id);
    setEditTitle(node.title);
    setEditMicroLesson(node.microLesson || node.summary);
    setEditWorkedExample(node.workedExample || node.keyPoints[0] || "");
  };

  const handleSaveNodeEdit = async (node: ConceptNode) => {
    if (!editTitle.trim() || !editMicroLesson.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      const now = new Date().getTime();
      const updatedFields = {
        title: editTitle.trim(),
        summary: editMicroLesson.trim().slice(0, 240),
        microLesson: editMicroLesson.trim(),
        workedExample: editWorkedExample.trim() || undefined,
        updatedAt: now,
      };
      await db.nodes.update(node.id, updatedFields);
      setNodes((prev) =>
        prev.map((n) => (n.id === node.id ? { ...n, ...updatedFields } : n))
      );
      setEditingNodeId(null);
      await onDataUpdated();
    } finally {
      setSavingEdit(false);
    }
  };

  const handleNotesSaved = useCallback(
    (nodeId: string, notesValue: string) => {
      setNodes((prev) =>
        prev.map((n) =>
          n.id === nodeId ? { ...n, personalNotes: notesValue } : n
        )
      );
      void onDataUpdated();
    },
    [onDataUpdated]
  );

  const handleCreateManualNode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newMicroLesson.trim() || creatingNode) return;
    setCreatingNode(true);

    try {
      const now = new Date().getTime();
      const newId = `${moduleId}__manual_${now}`;
      const maxY = nodes.reduce(
        (acc, n) => Math.max(acc, n.position?.y ?? 0),
        0
      );
      const colX = (nodes.length % 3) * 280;

      const createdNode: ConceptNode = {
        id: newId,
        moduleId,
        title: newTitle.trim(),
        summary: newMicroLesson.trim().slice(0, 240),
        microLesson: newMicroLesson.trim(),
        workedExample: newWorkedExample.trim() || undefined,
        examWeight: Math.min(5, Math.max(1, newExamWeight)),
        keyPoints: newWorkedExample.trim() ? [newWorkedExample.trim()] : [],
        difficulty: Math.min(5, Math.max(1, newExamWeight)) as 1 | 2 | 3 | 4 | 5,
        masteryScore: 0,
        unlocked: !newPrereqId || !cognitive.masteryGating,
        fireCredit: 0,
        hasMisconception: false,
        misconceptionCount: 0,
        position: { x: colX, y: maxY + 190 },
        createdAt: now,
        updatedAt: now,
      };

      const createdEdge: ConceptEdge | null = newPrereqId
        ? {
            id: `${moduleId}__edge_${now}`,
            moduleId,
            sourceNodeId: newPrereqId,
            targetNodeId: newId,
            relation: "prerequisite",
            weight: Number((cognitive.fireCreditWeight / 100).toFixed(2)),
            createdAt: now,
          }
        : null;

      await db.transaction("rw", [db.nodes, db.edges, db.modules], async () => {
        await db.nodes.put(createdNode);
        if (createdEdge) {
          await db.edges.put(createdEdge);
        }
        const totalNodes = await db.nodes
          .where("moduleId")
          .equals(moduleId)
          .count();
        await db.modules.update(moduleId, {
          nodeCount: totalNodes,
          updatedAt: now,
        });
      });

      await syncModuleMasteryGating(moduleId, gatingConfig);
      const { modNodes, modEdges } = await loadGraphData();
      setNodes(modNodes);
      setEdges(modEdges);
      setFocusedNodeId(newId);
      setAddModalOpen(false);
      setNewTitle("");
      setNewMicroLesson("");
      setNewWorkedExample("");
      setNewExamWeight(3);
      setNewPrereqId("");
      await onDataUpdated();
    } finally {
      setCreatingNode(false);
    }
  };

  const handleMarkNodeComplete = async (node: ConceptNode) => {
    if (markingId) return;
    setMarkingId(node.id);
    try {
      const now = new Date().getTime();
      const targetMastery = Math.max(
        node.masteryScore,
        Math.min(1, Math.max(cognitive.bktThreshold + 0.05, 0.92))
      );
      const delta = Math.max(0.25, targetMastery - node.masteryScore);

      await db.nodes.update(node.id, {
        masteryScore: Number(targetMastery.toFixed(4)),
        hasMisconception: false,
        lastReviewedAt: now,
        updatedAt: now,
      });

      const fireResult = await propagateFireCredit({
        moduleId,
        completedNodeId: node.id,
        baseDelta: delta,
        fireEnabled: cognitive.fireEnabled,
        fireCreditWeightPercent: cognitive.fireCreditWeight,
        bktThreshold: cognitive.bktThreshold,
        masteryGating: cognitive.masteryGating,
      });

      if (!fireResult.applied) {
        await syncModuleMasteryGating(moduleId, gatingConfig);
      }

      await db.studyLogs.put({
        id: `log_${now}_${Math.random().toString(36).slice(2, 7)}`,
        moduleId,
        nodeId: node.id,
        mode: "graph",
        isCorrect: true,
        bktBefore: node.masteryScore,
        bktAfter: Number(targetMastery.toFixed(4)),
        fireCreditApplied: fireResult.totalCredit,
        durationMs: 0,
        notes: "Tandai selesai dari Peta Penaklukan",
        createdAt: now,
      });

      const { modNodes, modEdges } = await loadGraphData();
      setNodes(modNodes);
      setEdges(modEdges);
      // Auto-advance focus to the next unconquered Pos so the conquest trail flows effortlessly!
      const reordered = orderNodesForConquest(modNodes, modEdges);
      const curIdx = reordered.findIndex((n) => n.id === node.id);
      const nextPos =
        reordered.slice(curIdx + 1).find((n) => n.masteryScore < cognitive.bktThreshold) ??
        reordered.find((n) => n.id !== node.id && n.masteryScore < cognitive.bktThreshold) ??
        null;
      if (nextPos) {
        setFocusedNodeId(nextPos.id);
      }
      emitLearningDataChanged(moduleId, "graph");
      await onDataUpdated();

      playNodeUnlock();

      // Strict Rank Rule: manual Pos checkoff updates the map without granting free Rank XP
      // (XP & Rank are earned strictly through solo Quizzes, Flashcards, Boss, Blurting, or Feynman)
      const settingsState = useSettingsStore.getState();
      settingsState.unlockBadge("mastery-pioneer");
      const fid = ++floaterSeqRef.current;
      setXpFloaters((prev) => [
        ...prev.slice(-3),
        { id: fid, amount: 0, label: "Pos Ditandai" },
      ]);
      window.setTimeout(() => {
        setXpFloaters((prev) => prev.filter((item) => item.id !== fid));
      }, 1100);

      if (fireResult.applied) {
        setFireToast(fireResult);
      }
    } finally {
      setMarkingId(null);
    }
  };

  const renderConquestSvg = (verticalMode: boolean) => {
    const layout = verticalMode ? mobileMapLayout : desktopMapLayout;
    const { width, height, nodeCoords, bossCoord } = layout;
    const rOuter = 26;
    const ringCirc = 2 * Math.PI * rOuter;
    const bossUnlocked =
      statusCounts.mastered > 0 ||
      regionConquestPct >= 50 ||
      !cognitive.masteryGating;

    return (
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block h-auto w-full select-none"
        role="img"
        aria-label={`Peta Pos Level Penaklukan ${activeModule.title}`}
      >
        <defs>
          <pattern
            id={`conquest-grid-${verticalMode ? "m" : "d"}`}
            width="28"
            height="28"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="1.5" cy="1.5" r="1" fill="rgba(148,163,184,0.12)" />
          </pattern>
          <radialGradient
            id={`aura-active-${verticalMode ? "m" : "d"}`}
            cx="50%"
            cy="50%"
            r="50%"
          >
            <stop offset="0%" stopColor="rgba(96,165,250,0.3)" />
            <stop offset="100%" stopColor="rgba(96,165,250,0)" />
          </radialGradient>
          <radialGradient
            id={`aura-risk-${verticalMode ? "m" : "d"}`}
            cx="50%"
            cy="50%"
            r="50%"
          >
            <stop offset="0%" stopColor="rgba(251,191,36,0.28)" />
            <stop offset="100%" stopColor="rgba(251,191,36,0)" />
          </radialGradient>
          <radialGradient
            id={`aura-boss-${verticalMode ? "m" : "d"}`}
            cx="50%"
            cy="50%"
            r="50%"
          >
            <stop offset="0%" stopColor="rgba(248,113,113,0.28)" />
            <stop offset="100%" stopColor="rgba(248,113,113,0)" />
          </radialGradient>
        </defs>

        {/* Subtle topographic dot grid */}
        <rect
          width={width}
          height={height}
          fill={`url(#conquest-grid-${verticalMode ? "m" : "d"})`}
        />

        {/* Expedition Conquest Trail Paths */}
        {orderedNodes.map((node, idx) => {
          const from = nodeCoords[idx];
          const to =
            idx < orderedNodes.length - 1 ? nodeCoords[idx + 1] : bossCoord;
          if (!from || !to) return null;

          const isLastToBoss = idx === orderedNodes.length - 1;
          const fromStatus = nodeMetaMap.get(node.id)?.status ?? "learning";
          const nextNode =
            idx < orderedNodes.length - 1 ? orderedNodes[idx + 1] : null;
          const toUnlocked = nextNode
            ? (nodeMetaMap.get(nextNode.id)?.unlocked ?? true)
            : bossUnlocked;

          const pathD = buildSmoothConnector(from, to, verticalMode);
          const isMasteredSeg = fromStatus === "mastered" && !isLastToBoss;
          const strokeColor = isLastToBoss
            ? "#f87171"
            : isMasteredSeg
              ? "#4ade80"
              : toUnlocked
                ? "#60a5fa"
                : "#475569";

          return (
            <g key={`trail-${node.id}`}>
              {/* Road Base */}
              <path
                d={pathD}
                fill="none"
                stroke="var(--border-subtle)"
                strokeWidth="7"
                strokeLinecap="round"
              />
              {/* Active Conquest Trail */}
              <path
                d={pathD}
                fill="none"
                stroke={strokeColor}
                strokeWidth={isMasteredSeg ? 3 : 2.4}
                strokeLinecap="round"
                strokeOpacity={toUnlocked || isMasteredSeg || isLastToBoss ? 0.85 : 0.45}
                strokeDasharray={
                  isLastToBoss
                    ? "5 5"
                    : !isMasteredSeg && !toUnlocked
                      ? "4 6"
                      : undefined
                }
                className={
                  !isLastToBoss &&
                  !isMasteredSeg &&
                  toUnlocked &&
                  !appearance.reducedMotion
                    ? "map-route-active"
                    : undefined
                }
              />
            </g>
          );
        })}

        {/* Level Post Medallions (POS 01 .. POS N) */}
        {orderedNodes.map((node, idx) => {
          const pt = nodeCoords[idx];
          if (!pt) return null;
          const meta = nodeMetaMap.get(node.id);
          const status: NodeVisualStatus = meta?.status ?? "learning";
          const st = STATUS_STYLES[status];
          const isSelected = activeNodeId === node.id;
          const isNextQuest = nextQuestNodeId === node.id && status !== "locked";
          const isAtRisk = status === "misconception";
          const isLocked = status === "locked";
          const masteryPct = Math.round(node.masteryScore * 100);
          const dashOffset = ringCirc * (1 - masteryPct / 100);
          const posCode = `POS ${String(idx + 1).padStart(2, "0")}`;
          const shortTitle = truncateLabel(
            node.title,
            verticalMode ? 19 : 22
          );
          const starCount =
            masteryPct >= 85 ? 3 : masteryPct >= 50 ? 2 : masteryPct > 0 ? 1 : 0;

          return (
            <g
              key={node.id}
              role="button"
              tabIndex={0}
              aria-label={`${posCode}: ${node.title}, ${st.label}, ${masteryPct}%`}
              data-testid={
                isNextQuest
                  ? "archipelago-next-quest-node"
                  : isAtRisk
                    ? "archipelago-at-risk-node"
                    : isLocked
                      ? "archipelago-fog-node"
                      : "archipelago-node"
              }
              onClick={() => {
                playTick();
                const alreadyFocused = activeNodeId === node.id;
                setFocusedNodeId(node.id);
                setEditingNodeId(null);
                // On mobile (or tapping an already-selected Pos on desktop), immediately open the Pos briefing drawer so tapping feels instant & never buried below the map!
                if (verticalMode || alreadyFocused) {
                  setDrawerOpen(true);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  playTick();
                  setFocusedNodeId(node.id);
                  setEditingNodeId(null);
                  setDrawerOpen(true);
                }
              }}
              style={{ cursor: "pointer", outline: "none" }}
            >
              {/* Soft Aura for Active Quest or Diserang */}
              {(isNextQuest || isAtRisk) && (
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r="48"
                  fill={`url(#${isAtRisk ? "aura-risk" : "aura-active"}-${verticalMode ? "m" : "d"})`}
                />
              )}

              {/* Pulsing Beacon Ring on Next Quest Post */}
              {isNextQuest && !appearance.reducedMotion && (
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r="34"
                  fill="none"
                  stroke={st.stroke}
                  strokeWidth="1.6"
                  className="quest-beacon-ring"
                  style={{ transformBox: "fill-box", transformOrigin: "center" }}
                />
              )}

              {/* Selection Outer Halo */}
              {isSelected && (
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r="33"
                  fill="none"
                  stroke="var(--text-primary)"
                  strokeWidth="1.75"
                  strokeDasharray="3 3"
                  opacity="0.7"
                />
              )}

              {/* Post Progress Track */}
              <circle
                cx={pt.x}
                cy={pt.y}
                r={rOuter}
                fill="var(--surface-panel)"
                stroke="var(--border-subtle)"
                strokeWidth="3.5"
                opacity={isLocked ? 0.58 : 1}
              />

              {/* Post Mastery Progress Arc */}
              {!isLocked && masteryPct > 0 && (
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={rOuter}
                  fill="none"
                  stroke={st.stroke}
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeDasharray={ringCirc}
                  strokeDashoffset={dashOffset}
                  transform={`rotate(-90 ${pt.x} ${pt.y})`}
                />
              )}

              {/* Inner Medallion Disc */}
              <circle
                cx={pt.x}
                cy={pt.y}
                r="21"
                fill={isSelected ? "var(--surface-elevated)" : "var(--surface-bg)"}
                stroke={isSelected ? "var(--text-primary)" : st.stroke}
                strokeWidth={isSelected ? "2" : "1.4"}
                opacity={isLocked ? 0.62 : 1}
              />

              {/* Center Level Number / % / Lock */}
              {isLocked ? (
                <text
                  x={pt.x}
                  y={pt.y + 4}
                  textAnchor="middle"
                  fill="var(--text-muted)"
                  fontFamily="var(--font-mono), monospace"
                  fontSize="11"
                  fontWeight="700"
                >
                  {String(idx + 1).padStart(2, "0")}
                </text>
              ) : (
                <>
                  <text
                    x={pt.x}
                    y={pt.y + 2}
                    textAnchor="middle"
                    fill="var(--text-primary)"
                    fontFamily="var(--font-mono), monospace"
                    fontSize="11.5"
                    fontWeight="800"
                  >
                    {masteryPct > 0 ? `${masteryPct}%` : String(idx + 1).padStart(2, "0")}
                  </text>
                  {/* 3 Tiny Mastery Stars inside bottom of medallion */}
                  <g transform={`translate(${pt.x}, ${pt.y + 11})`}>
                    {[-7, 0, 7].map((dx, sIdx) => (
                      <circle
                        key={dx}
                        cx={dx}
                        cy={0}
                        r={1.7}
                        fill={sIdx < starCount ? st.stroke : "var(--border-strong)"}
                      />
                    ))}
                  </g>
                </>
              )}

              {/* Top Stage Tag Pill (POS 01 / QUEST / DISERANG!) */}
              <g transform={`translate(${pt.x}, ${pt.y - 43})`}>
                <rect
                  x={isAtRisk ? -34 : isNextQuest ? -30 : -24}
                  y="-9"
                  width={isAtRisk ? 68 : isNextQuest ? 60 : 48}
                  height="16"
                  rx="8"
                  fill={
                    isAtRisk
                      ? "rgba(251, 191, 36, 0.2)"
                      : isNextQuest
                        ? "rgba(37, 99, 235, 0.26)"
                        : "var(--surface-elevated)"
                  }
                  stroke={
                    isAtRisk
                      ? "#fbbf24"
                      : isNextQuest
                        ? "#60a5fa"
                        : "var(--border-subtle)"
                  }
                  strokeWidth="1"
                />
                <text
                  x="0"
                  y="2.5"
                  textAnchor="middle"
                  fill={
                    isAtRisk
                      ? "#fbbf24"
                      : isNextQuest
                        ? "#60a5fa"
                        : "var(--text-muted)"
                  }
                  fontFamily="var(--font-mono), monospace"
                  fontSize="8.5"
                  fontWeight="700"
                >
                  {isAtRisk ? "DISERANG!" : isNextQuest ? "QUEST" : posCode}
                </text>
              </g>

              {/* Post Title Below Medallion */}
              <text
                x={pt.x}
                y={pt.y + 44}
                textAnchor="middle"
                fill={
                  isSelected
                    ? "var(--text-primary)"
                    : isLocked
                      ? "var(--text-muted)"
                      : "var(--text-secondary)"
                }
                fontFamily="var(--font-sans), Inter, sans-serif"
                fontSize={verticalMode ? "10.5" : "11"}
                fontWeight={isSelected || isNextQuest ? "700" : "500"}
              >
                {shortTitle}
              </text>
            </g>
          );
        })}

        {/* Final Boss Gate Outpost (Diamond Crest) */}
        {bossCoord && onStartBossFight && (
          <g
            role="button"
            tabIndex={0}
            aria-label="Gerbang Boss Bab — Masuk Arena Boss"
            data-testid="archipelago-boss-gate-node"
            onClick={() => {
              playTick();
              onStartBossFight();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                playTick();
                onStartBossFight();
              }
            }}
            style={{ cursor: "pointer", outline: "none" }}
          >
            <circle
              cx={bossCoord.x}
              cy={bossCoord.y}
              r="46"
              fill={`url(#aura-boss-${verticalMode ? "m" : "d"})`}
            />
            <polygon
              points={`${bossCoord.x},${bossCoord.y - 30} ${bossCoord.x + 30},${bossCoord.y} ${bossCoord.x},${bossCoord.y + 30} ${bossCoord.x - 30},${bossCoord.y}`}
              fill="var(--surface-panel)"
              stroke="#f87171"
              strokeWidth="2.4"
            />
            <polygon
              points={`${bossCoord.x},${bossCoord.y - 22} ${bossCoord.x + 22},${bossCoord.y} ${bossCoord.x},${bossCoord.y + 22} ${bossCoord.x - 22},${bossCoord.y}`}
              fill="rgba(248, 113, 113, 0.14)"
              stroke="#fbbf24"
              strokeWidth="1"
              strokeOpacity="0.65"
            />
            <text
              x={bossCoord.x}
              y={bossCoord.y + 4}
              textAnchor="middle"
              fill="#f87171"
              fontFamily="var(--font-mono), monospace"
              fontSize="10.5"
              fontWeight="800"
            >
              BOSS
            </text>
            <text
              x={bossCoord.x}
              y={bossCoord.y + 46}
              textAnchor="middle"
              fill="#f87171"
              fontFamily="var(--font-sans), Inter, sans-serif"
              fontSize="11"
              fontWeight="700"
            >
              Gerbang Boss
            </text>
          </g>
        )}
      </svg>
    );
  };

  if (loading) {
    return (
      <div className="bento-card flex h-[360px] items-center justify-center text-xs text-[var(--text-muted)]">
        Memuat Peta Penaklukan...
      </div>
    );
  }

  return (
    <div className="relative space-y-3.5">
      <XpFloater items={xpFloaters} className="right-4 top-2" />

      {/* Conquest Region Header */}
      <section
        data-testid="archipelago-region-header"
        className="bento-card rpg-frame px-4 py-3.5 sm:px-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--highlight)]">
              <Compass className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--highlight)]">
                Peta Pos · FIRe
              </div>
              <h2 className="truncate text-sm font-bold text-[var(--text-primary)]">
                {activeModule.title}
              </h2>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 w-full sm:w-auto">
            <div
              role="tablist"
              aria-label="Tampilan Mode Peta"
              className="tab-tray"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "map"}
                data-testid="graph-view-map-btn"
                onClick={() => {
                  playTick();
                  setViewMode("map");
                }}
                className="tab-item text-[11px]"
              >
                <MapIcon className="h-3 w-3" aria-hidden="true" />
                <span>Peta</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === "guided"}
                data-testid="graph-view-guided-btn"
                onClick={() => {
                  playTick();
                  setViewMode("guided");
                }}
                className="tab-item text-[11px]"
              >
                <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Bertahap</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {onStartBossFight && (
                <button
                  type="button"
                  data-testid="archipelago-boss-btn"
                  onClick={() => {
                    playTick();
                    onStartBossFight();
                  }}
                  className="btn-secondary min-h-[36px] px-2.5 sm:px-3 text-xs text-[var(--status-warn)]"
                >
                  <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Boss</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setAddModalOpen(true)}
                aria-label="Tambah Pos Baru"
                className="btn-secondary min-h-[36px] px-2.5 sm:px-3 text-xs"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Pos</span>
              </button>
            </div>
          </div>
        </div>

        {/* Progres Penaklukan Bar */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Penaklukan · {statusCounts.mastered}/{orderedNodes.length} Pos
            </span>
            <span className="font-mono text-xs font-bold tabular-nums text-[var(--highlight)]">
              {regionConquestPct}%
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--ring-track)]">
            <div
              className="h-full rounded-full bg-[var(--accent-bg)] transition-all duration-500"
              style={{ width: `${Math.max(4, regionConquestPct)}%` }}
            />
          </div>
        </div>
      </section>

      {/* FIRe Notification Toast */}
      <AnimatePresence>
        {fireToast && fireToast.applied && (
          <motion.div
            initial={
              appearance.reducedMotion ? { opacity: 1 } : { opacity: 0, y: -8 }
            }
            animate={{ opacity: 1, y: 0 }}
            exit={
              appearance.reducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }
            }
            className="bento-card flex items-start justify-between gap-3 border-[var(--status-warn)] px-4 py-3 text-xs"
          >
            <div className="flex items-start gap-2.5">
              <Flame
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warn)]"
                aria-hidden="true"
              />
              <div>
                <div className="font-semibold text-[var(--text-primary)]">
                  Kredit FIRe mengalir ke {fireToast.affectedNodes.length}{" "}
                  prasyarat!
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {fireToast.affectedNodes.map((item) => (
                    <span
                      key={item.nodeId}
                      className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
                    >
                      {item.title}:{" "}
                      <strong className="text-[var(--text-primary)]">
                        +{Math.round(item.credit * 100)}%
                      </strong>
                    </span>
                  ))}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setFireToast(null)}
              aria-label="Tutup notifikasi FIRe"
              className="rounded-md p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Conquest Map OR Guided View */}
      {orderedNodes.length === 0 ? (
        <div className="bento-card p-8 text-center">
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            Belum ada pos level di modul ini.
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Klik tombol + Pos untuk menambah konsep baru.
          </p>
        </div>
      ) : viewMode === "guided" ? (
        <GuidedLessonView
          activeModule={activeModule}
          nodes={orderedNodes}
          edges={edges}
          initialNodeId={guidedNodeId}
          onSelectNodeChange={handleGuidedNodeChange}
          onPracticeNode={onPracticeNode}
          onStartBossFight={onStartBossFight}
          onAskTutor={onAskTutor}
          onNodesUpdated={reloadGraphFromDb}
          onFirePropagated={(res) => {
            if (res.applied) setFireToast(res);
          }}
        />
      ) : (
        <div className="space-y-3">
          {/* Active / Selected Pos Quest Card placed ABOVE the map so the next step is immediately visible on mobile & desktop! */}
          {selectedNode && selectedMeta && (
            <section
              data-testid="conquest-pos-briefing"
              className="bento-card rpg-frame flex flex-col justify-between gap-3.5 p-4 sm:flex-row sm:items-center sm:p-5"
            >
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider"
                    style={{
                      backgroundColor: STATUS_STYLES[selectedMeta.status].badgeBg,
                      color: STATUS_STYLES[selectedMeta.status].badgeText,
                    }}
                  >
                    <StatusIcon
                      status={selectedMeta.status}
                      className="h-3 w-3"
                    />
                    <span>
                      POS {String(Math.max(0, selectedNodeIndex) + 1).padStart(2, "0")}/
                      {String(orderedNodes.length).padStart(2, "0")} ·{" "}
                      {STATUS_STYLES[selectedMeta.status].label}
                    </span>
                  </span>
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-[var(--text-secondary)]">
                    Mastery {Math.round(selectedNode.masteryScore * 100)}%
                  </span>
                  {selectedNode.fireCredit > 0 && (
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--status-warn)]">
                      <Flame className="h-3 w-3" aria-hidden="true" />
                      FIRe +{Math.round(selectedNode.fireCredit * 100)}%
                    </span>
                  )}
                </div>

                <h3 className="text-sm sm:text-base font-bold tracking-tight text-[var(--text-primary)]">
                  {selectedNode.title}
                </h3>

                <p className="line-clamp-2 max-w-[60ch] text-xs leading-relaxed text-[var(--text-secondary)]">
                  {selectedNode.microLesson || selectedNode.summary}
                </p>

                {selectedMeta.prereqs.prerequisites.length > 0 && (
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Prasyarat:{" "}
                    {selectedMeta.prereqs.prerequisites
                      .map((p) => p.node.title)
                      .join(", ")}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={!selectedMeta.unlocked}
                  onClick={() => {
                    playTick();
                    setGuidedNodeId(selectedNode.id);
                    setViewMode("guided");
                  }}
                  className="btn-primary min-h-[40px] flex-1 sm:flex-none px-4 text-xs"
                >
                  {selectedMeta.unlocked ? (
                    <Swords className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {!selectedMeta.unlocked
                      ? "Terkunci"
                      : selectedNode.hasMisconception
                        ? "Pertahankan Pos"
                        : `Taklukkan Pos ${String(Math.max(0, selectedNodeIndex) + 1).padStart(2, "0")}`}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!selectedMeta.unlocked}
                  onClick={() => {
                    playTick();
                    onPracticeNode(selectedNode.id);
                  }}
                  className="btn-secondary min-h-[40px] px-3 text-xs disabled:opacity-45"
                >
                  <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Flashcard</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playTick();
                    setDrawerOpen(true);
                  }}
                  className="btn-secondary min-h-[40px] px-3 text-xs"
                >
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Detail</span>
                </button>
              </div>
            </section>
          )}

          {/* Interactive Conquest Level-Post Map Canvas */}
          <div
            data-testid="conquest-level-map"
            className="bento-card rpg-frame overflow-hidden"
          >
            {/* Desktop Serpentine Map */}
            <div className="hidden sm:block bg-[var(--surface-bg)] px-2 py-2">
              {renderConquestSvg(false)}
            </div>

            {/* Mobile Vertical S-Curve Map */}
            <div className="block sm:hidden bg-[var(--surface-bg)] px-2 py-2">
              {renderConquestSvg(true)}
            </div>

            {/* Compact Map Legend Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4 py-2.5 text-[11px] text-[var(--text-muted)]">
              <div className="flex flex-wrap items-center gap-3">
                {(
                  [
                    "mastered",
                    "learning",
                    "misconception",
                    "locked",
                  ] as NodeVisualStatus[]
                ).map((status) => {
                  const st = STATUS_STYLES[status];
                  return (
                    <span
                      key={status}
                      className="inline-flex items-center gap-1.5"
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: st.stroke }}
                      />
                      <span>{st.label}</span>
                      <span className="font-mono font-semibold tabular-nums text-[var(--text-secondary)]">
                        {statusCounts[status]}
                      </span>
                    </span>
                  );
                })}
              </div>
              <span className="font-mono text-[10px]">
                Ketuk pos untuk buka
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Add Manual Post Modal */}
      {addModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Tambah Pos Konsep Manual"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={() => setAddModalOpen(false)}
            className="fixed inset-0 bg-black/70 backdrop-blur-[2px]"
          />
          <form
            onSubmit={(e) => void handleCreateManualNode(e)}
            className="bento-card rpg-frame relative z-10 max-h-[90dvh] w-full max-w-lg overflow-y-auto p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                Tambah Pos Konsep Manual
              </h2>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                aria-label="Tutup form pos manual"
                className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-[var(--text-primary)]">
                  Judul Pos / Konsep *
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Contoh: Hukum Kekekalan Momentum"
                  className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--text-primary)]">
                  Micro-Lesson *
                </label>
                <textarea
                  rows={3}
                  required
                  value={newMicroLesson}
                  onChange={(e) => setNewMicroLesson(e.target.value)}
                  placeholder="Penjelasan inti (mendukung Markdown & LaTeX)"
                  className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--text-primary)]">
                  Contoh Penerapan (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={newWorkedExample}
                  onChange={(e) => setNewWorkedExample(e.target.value)}
                  placeholder="Contoh singkat atau studi kasus"
                  className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[var(--text-primary)]">
                    Bobot Ujian
                  </label>
                  <select
                    value={newExamWeight}
                    onChange={(e) => setNewExamWeight(Number(e.target.value))}
                    className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
                  >
                    {[1, 2, 3, 4, 5].map((w) => (
                      <option key={w} value={w}>
                        Bobot {w}/5
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-[var(--text-primary)]">
                    Pos Prasyarat
                  </label>
                  <select
                    value={newPrereqId}
                    onChange={(e) => setNewPrereqId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
                  >
                    <option value="">Tanpa prasyarat</option>
                    {orderedNodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="btn-secondary min-h-[38px] text-xs"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={
                  creatingNode || !newTitle.trim() || !newMicroLesson.trim()
                }
                className="btn-primary min-h-[38px] text-xs"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Simpan Pos</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Post Inspector Drawer (Detail, Edit, Personal Notes, FIRe, Mark Complete) */}
      <AnimatePresence>
        {drawerOpen && selectedNode && selectedMeta && (
          <div
            className="fixed inset-0 z-50 flex justify-end"
            role="dialog"
            aria-modal="true"
            aria-label={`Detail konsep ${selectedNode.title}`}
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: appearance.reducedMotion ? 0 : 0.14 }}
              onClick={() => {
                setDrawerOpen(false);
                setEditingNodeId(null);
              }}
              className="fixed inset-0 bg-black/70 backdrop-blur-[2px]"
            />

            <motion.aside
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: appearance.reducedMotion ? 0 : 0.14 }}
              className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-[var(--border-strong)] bg-[var(--surface-panel)] shadow-2xl"
            >
              {/* Drawer Header */}
              <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider"
                      style={{
                        backgroundColor: STATUS_STYLES[selectedMeta.status].badgeBg,
                        color: STATUS_STYLES[selectedMeta.status].badgeText,
                      }}
                    >
                      <StatusIcon
                        status={selectedMeta.status}
                        className="h-3 w-3"
                      />
                      <span>{STATUS_STYLES[selectedMeta.status].label}</span>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      BKT {Math.round(selectedNode.masteryScore * 100)}% /{" "}
                      {Math.round(cognitive.bktThreshold * 100)}%
                    </span>
                  </div>
                  <h2 className="mt-2 text-base font-bold leading-snug text-[var(--text-primary)]">
                    {selectedNode.title}
                  </h2>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      editingNodeId === selectedNode.id
                        ? setEditingNodeId(null)
                        : beginEditNode(selectedNode)
                    }
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      editingNodeId === selectedNode.id
                        ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      setEditingNodeId(null);
                    }}
                    aria-label="Tutup panel konsep"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Drawer Body */}
              <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
                {editingNodeId === selectedNode.id ? (
                  <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-4 space-y-3">
                    <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                      Edit Konsep
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[var(--text-primary)]">
                        Judul Konsep
                      </label>
                      <input
                        type="text"
                        aria-label="Judul Konsep"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[var(--text-primary)]">
                        Micro-Lesson
                      </label>
                      <textarea
                        rows={4}
                        aria-label="Isi Micro-Lesson"
                        value={editMicroLesson}
                        onChange={(e) => setEditMicroLesson(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[var(--text-primary)]">
                        Worked Example
                      </label>
                      <textarea
                        rows={3}
                        aria-label="Isi Worked Example"
                        value={editWorkedExample}
                        onChange={(e) => setEditWorkedExample(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                      />
                    </div>
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setEditingNodeId(null)}
                        className="btn-secondary min-h-[34px] text-xs"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={
                          savingEdit ||
                          !editTitle.trim() ||
                          !editMicroLesson.trim()
                        }
                        onClick={() => void handleSaveNodeEdit(selectedNode)}
                        className="btn-primary min-h-[34px] text-xs"
                      >
                        {savingEdit ? (
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Save className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>Simpan</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {!selectedMeta.unlocked && (
                      <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-3.5 text-xs">
                        <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                          <Lock
                            className="h-4 w-4 text-[var(--text-muted)]"
                            aria-hidden="true"
                          />
                          <span>Pos Terkunci oleh Mastery Gating</span>
                        </div>
                        <p className="mt-1 text-[var(--text-secondary)]">
                          Kuasai {selectedMeta.prereqs.unmetCount} pos prasyarat
                          minimal {Math.round(cognitive.bktThreshold * 100)}%.
                        </p>
                      </div>
                    )}

                    {selectedNode.hasMisconception && (
                      <div className="rounded-xl border border-[var(--status-danger)]/50 bg-[var(--status-danger-soft)] p-3.5 text-xs">
                        <div className="flex items-center gap-2 font-semibold text-[var(--status-danger)]">
                          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                          <span>Miskonsepsi Terdeteksi</span>
                        </div>
                        <p className="mt-1 text-[var(--text-secondary)]">
                          Baca ulang Micro-Lesson lalu latih di Flashcard.
                        </p>
                      </div>
                    )}

                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Micro-Lesson</span>
                        </div>
                        <SpeakButton
                          text={`${selectedNode.title}. ${
                            selectedNode.microLesson || selectedNode.summary
                          }`}
                          defaultLang={
                            activeModule.language === "en" ? "en-US" : "id-ID"
                          }
                          showLangPicker={
                            activeModule.subjectDomain === "language"
                          }
                          compact
                        />
                      </div>
                      <div className="mt-2.5 text-sm leading-relaxed text-[var(--text-primary)]">
                        <RichContent
                          content={
                            selectedNode.microLesson || selectedNode.summary
                          }
                        />
                      </div>
                    </div>

                    {(selectedNode.workedExample ||
                      selectedNode.keyPoints[0]) && (
                      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-4">
                        <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Worked Example</span>
                        </div>
                        <div className="mt-2.5 text-sm leading-relaxed text-[var(--text-secondary)]">
                          <RichContent
                            content={
                              selectedNode.workedExample ||
                              selectedNode.keyPoints[0]
                            }
                          />
                        </div>
                      </div>
                    )}

                    <ContextualExplain
                      key={`explain_${selectedNode.id}`}
                      topicTitle={selectedNode.title}
                      content={`${selectedNode.microLesson || selectedNode.summary}\n\n${
                        selectedNode.workedExample || ""
                      }`}
                      subjectDomain={activeModule.subjectDomain}
                      language={activeModule.language}
                    />
                  </>
                )}

                <NodePersonalNotesBox
                  key={`notes_${selectedNode.id}`}
                  node={selectedNode}
                  onNotesSaved={handleNotesSaved}
                />

                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                      Prasyarat ({selectedMeta.prereqs.prerequisites.length})
                    </span>
                    {cognitive.fireEnabled &&
                      selectedMeta.prereqs.prerequisites.length > 0 && (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--status-warn)]">
                          <Flame className="h-3 w-3" aria-hidden="true" />
                          FIRe {cognitive.fireCreditWeight}%
                        </span>
                      )}
                  </div>

                  {selectedMeta.prereqs.prerequisites.length === 0 ? (
                    <p className="mt-2 text-xs text-[var(--text-muted)]">
                      Pos fondasi — tanpa prasyarat.
                    </p>
                  ) : (
                    <div className="mt-2.5 space-y-2">
                      {selectedMeta.prereqs.prerequisites.map(
                        ({ node: prereq, edge, met }) => (
                          <button
                            key={prereq.id}
                            type="button"
                            onClick={() => {
                              setFocusedNodeId(prereq.id);
                              setEditingNodeId(null);
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2 text-left transition-colors hover:border-[var(--border-strong)]"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                                {prereq.title}
                              </div>
                              <div className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                                {Math.round(prereq.masteryScore * 100)}% · FIRe{" "}
                                {Math.round(edge.weight * 100)}%
                              </div>
                            </div>
                            <span
                              className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] font-bold"
                              style={{
                                backgroundColor: met
                                  ? "var(--status-ok-soft)"
                                  : "var(--status-warn-soft)",
                                color: met
                                  ? "var(--status-ok)"
                                  : "var(--status-warn)",
                              }}
                            >
                              {met ? "Tercapai" : "Belum"}
                              <ArrowRight
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                            </span>
                          </button>
                        )
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Drawer Footer */}
              <div className="flex flex-col gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-bg)] px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      playTick();
                      setGuidedNodeId(selectedNode.id);
                      setDrawerOpen(false);
                      setEditingNodeId(null);
                      setViewMode("guided");
                    }}
                    className="btn-secondary min-h-[38px] flex-1 text-xs"
                  >
                    <GraduationCap
                      className="h-3.5 w-3.5 text-[var(--highlight)]"
                      aria-hidden="true"
                    />
                    <span>Belajar Bertahap</span>
                  </button>
                  {onAskTutor && (
                    <button
                      type="button"
                      onClick={() => {
                        playTick();
                        const title = selectedNode.title;
                        setDrawerOpen(false);
                        setEditingNodeId(null);
                        onAskTutor(
                          `Jelaskan konsep "${title}" secara sederhana dengan analogi dan 1 jebakan ujian.`
                        );
                      }}
                      className="btn-secondary min-h-[38px] flex-1 text-xs"
                    >
                      <MessageSquare
                        className="h-3.5 w-3.5 text-[var(--highlight)]"
                        aria-hidden="true"
                      />
                      <span>Tanya Tutor</span>
                    </button>
                  )}
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    disabled={!selectedMeta.unlocked}
                    onClick={() => {
                      setDrawerOpen(false);
                      setEditingNodeId(null);
                      onPracticeNode(selectedNode.id);
                    }}
                    className="btn-primary min-h-[40px] flex-1 text-xs"
                  >
                    <Layers className="h-4 w-4" aria-hidden="true" />
                    <span>Latih Pos Ini</span>
                  </button>

                  <button
                    type="button"
                    disabled={
                      !selectedMeta.unlocked || markingId === selectedNode.id
                    }
                    onClick={() => void handleMarkNodeComplete(selectedNode)}
                    className="btn-secondary min-h-[40px] flex-1 text-xs"
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {selectedMeta.status === "mastered"
                        ? "Perkuat + FIRe"
                        : "Tandai Takluk"}
                    </span>
                  </button>
                </div>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
