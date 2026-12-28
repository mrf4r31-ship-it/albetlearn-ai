"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Flame,
  Layers,
  Lock,
  Pencil,
  Plus,
  Save,
  Sparkles,
  StickyNote,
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
import { RichContent } from "@/components/common/RichContent";
import { SpeakButton } from "@/components/common/SpeakButton";
import { ContextualExplain } from "@/components/common/ContextualExplain";
import {
  XpFloater,
  type XpFloatItem,
} from "@/components/common/MotionPrimitives";
import { playNodeUnlock, playTick } from "@/lib/audio/soundEngine";
import { useSettingsStore } from "@/store/useSettingsStore";

interface GraphNodeData extends Record<string, unknown> {
  concept: ConceptNode;
  status: NodeVisualStatus;
  masteryPercent: number;
  bktThresholdPercent: number;
  selected: boolean;
  justMastered: boolean;
}

type ConceptFlowNode = Node<GraphNodeData, "conceptNode">;

const STATUS_STYLES: Record<
  NodeVisualStatus,
  {
    label: string;
    borderColor: string;
    badgeBg: string;
    badgeText: string;
    barColor: string;
    glowShadow?: string;
  }
> = {
  mastered: {
    label: "Mastered",
    borderColor: "#22c55e",
    badgeBg: "rgba(34, 197, 94, 0.16)",
    badgeText: "#22c55e",
    barColor: "#22c55e",
    glowShadow: "0 0 20px rgba(34, 197, 94, 0.18)",
  },
  learning: {
    label: "Aktif",
    borderColor: "#38bdf8",
    badgeBg: "rgba(56, 189, 248, 0.16)",
    badgeText: "#38bdf8",
    barColor: "#38bdf8",
    glowShadow: "0 0 16px rgba(56, 189, 248, 0.14)",
  },
  misconception: {
    label: "Miskonsepsi",
    borderColor: "#ef4444",
    badgeBg: "rgba(239, 68, 68, 0.18)",
    badgeText: "#ef4444",
    barColor: "#ef4444",
  },
  locked: {
    label: "Terkunci",
    borderColor: "#475569",
    badgeBg: "rgba(71, 85, 105, 0.2)",
    badgeText: "#94a3b8",
    barColor: "#475569",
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
      return <CheckCircle2 className={className} />;
    case "learning":
      return <BookOpen className={className} />;
    case "misconception":
      return <AlertTriangle className={className} />;
    case "locked":
      return <Lock className={className} />;
  }
}

const ConceptGraphNode = memo(function ConceptGraphNode({
  data,
}: NodeProps<ConceptFlowNode>) {
  const { concept, status, masteryPercent, selected, justMastered } = data;
  const style = STATUS_STYLES[status];

  return (
    <div
      className={`game-card-foil relative w-[236px] rounded-xl border-2 bg-[var(--surface-panel)] px-3.5 py-3 shadow-sm transition-all ${
        status === "locked" ? "opacity-65 grayscale-[30%]" : ""
      } ${selected ? "ring-2 ring-[var(--accent-bg)] ring-offset-2 ring-offset-[var(--surface-bg)]" : ""}`}
      style={{
        borderColor: style.borderColor,
        boxShadow: style.glowShadow,
      }}
    >
      {/* Skill Tree Mastery Ripple Effect */}
      {justMastered && (
        <motion.span
          aria-hidden="true"
          initial={{ scale: 0.96, opacity: 0.9 }}
          animate={{ scale: 1.18, opacity: 0 }}
          transition={{ duration: 1.1, ease: "easeOut" }}
          className="pointer-events-none absolute -inset-1 rounded-2xl border-2 border-[#22c55e]"
        />
      )}
      <Handle
        type="target"
        position={Position.Top}
        style={{
          width: 8,
          height: 8,
          background: style.borderColor,
          border: "2px solid var(--surface-panel)",
        }}
      />

      <div className="flex items-center justify-between gap-2">
        <span
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider"
          style={{ backgroundColor: style.badgeBg, color: style.badgeText }}
        >
          <StatusIcon status={status} className="h-3 w-3" />
          <span>{style.label}</span>
        </span>
        <span className="font-mono text-[10px] font-semibold text-[var(--text-muted)]">
          Bobot {concept.examWeight ?? concept.difficulty}/5
        </span>
      </div>

      <div className="mt-2 line-clamp-2 text-xs font-bold leading-snug text-[var(--text-primary)]">
        {concept.title}
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--border-subtle)]">
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: `${masteryPercent}%`,
              backgroundColor: style.barColor,
            }}
          />
        </div>
        <span className="font-mono text-[10px] font-bold text-[var(--text-secondary)]">
          {masteryPercent}%
        </span>
      </div>

      <div className="mt-1.5 flex items-center justify-between gap-1 font-mono text-[10px] text-[var(--text-muted)]">
        {concept.fireCredit > 0 ? (
          <span className="inline-flex items-center gap-1">
            <Flame className="h-2.5 w-2.5" style={{ color: "#f59e0b" }} />
            <span>FIRe +{Math.round(concept.fireCredit * 100)}%</span>
          </span>
        ) : (
          <span />
        )}
        {concept.personalNotes?.trim() && (
          <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
            <StickyNote className="h-2.5 w-2.5" />
            <span>Catatan</span>
          </span>
        )}
      </div>

      <Handle
        type="source"
        position={Position.Bottom}
        style={{
          width: 8,
          height: 8,
          background: style.borderColor,
          border: "2px solid var(--surface-panel)",
        }}
      />
    </div>
  );
});

const NODE_TYPES = {
  conceptNode: ConceptGraphNode,
};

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
      }
    };
  }, []);

  const handleChange = (nextVal: string) => {
    setNotes(nextVal);
    setSaveStatus("saving");
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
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
          <StickyNote className="h-3.5 w-3.5" />
          <span>Catatan Pribadi</span>
        </label>
        <span className="font-mono text-[10px] text-[var(--text-muted)]">
          {saveStatus === "saving"
            ? "Menyimpan..."
            : saveStatus === "saved"
              ? "Tersimpan otomatis"
              : "Auto-save aktif"}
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
        placeholder="Tulis pengingat, rumus pribadi, atau contoh dosen untuk konsep ini..."
        className="w-full resize-y rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-2.5 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-bg)] focus:outline-none"
      />
    </div>
  );
}

interface KnowledgeGraphProps {
  activeModule: StudyModule;
  onPracticeNode: (nodeId: string) => void;
  onDataUpdated: () => Promise<void>;
}

export function KnowledgeGraph({
  activeModule,
  onPracticeNode,
  onDataUpdated,
}: KnowledgeGraphProps) {
  const { cognitive, appearance } = useSettingsStore();

  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [edges, setEdges] = useState<ConceptEdge[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [fireToast, setFireToast] = useState<FirePropagationResult | null>(null);
  const [recentlyMasteredIds, setRecentlyMasteredIds] = useState<string[]>([]);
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
        setSelectedNodeId((prev) =>
          prev && modNodes.some((n) => n.id === prev) ? prev : null
        );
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

  // Auto-dismiss FIRe toast after 5 seconds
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

  // Compute live visual statuses dynamically from current Settings Studio values
  const nodeMetaMap = useMemo(() => {
    const map = new Map<
      string,
      {
        status: NodeVisualStatus;
        unlocked: boolean;
        prereqs: ReturnType<typeof getPrerequisiteStatus>;
      }
    >();
    for (const node of nodes) {
      const prereqs = getPrerequisiteStatus(node.id, nodes, edges, gatingConfig);
      const status = computeNodeVisualStatus(
        node,
        prereqs.unlocked,
        cognitive.bktThreshold
      );
      map.set(node.id, { status, unlocked: prereqs.unlocked, prereqs });
    }
    return map;
  }, [nodes, edges, gatingConfig, cognitive.bktThreshold]);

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

  const flowNodes: ConceptFlowNode[] = useMemo(
    () =>
      nodes.map((node, index) => {
        const meta = nodeMetaMap.get(node.id);
        const status: NodeVisualStatus = meta?.status ?? "learning";
        const fallbackX = (index % 3) * 280;
        const fallbackY = Math.floor(index / 3) * 180;
        return {
          id: node.id,
          type: "conceptNode",
          position: node.position ?? { x: fallbackX, y: fallbackY },
          data: {
            concept: node,
            status,
            masteryPercent: Math.round(node.masteryScore * 100),
            bktThresholdPercent: Math.round(cognitive.bktThreshold * 100),
            selected: selectedNodeId === node.id,
            justMastered: recentlyMasteredIds.includes(node.id),
          },
        };
      }),
    [nodes, nodeMetaMap, cognitive.bktThreshold, selectedNodeId, recentlyMasteredIds]
  );

  const flowEdges: Edge[] = useMemo(
    () =>
      edges.map((edge) => {
        const sourceStatus = nodeMetaMap.get(edge.sourceNodeId)?.status ?? "learning";
        const targetUnlocked = nodeMetaMap.get(edge.targetNodeId)?.unlocked ?? true;
        const stroke =
          sourceStatus === "mastered"
            ? "#22c55e"
            : sourceStatus === "misconception"
              ? "#ef4444"
              : targetUnlocked
                ? "#38bdf8"
                : "#475569";

        return {
          id: edge.id,
          source: edge.sourceNodeId,
          target: edge.targetNodeId,
          type: "smoothstep",
          animated:
            cognitive.fireEnabled &&
            !appearance.reducedMotion &&
            targetUnlocked,
          label: cognitive.fireEnabled
            ? `FIRe ${Math.round(edge.weight * 100)}%`
            : undefined,
          labelStyle: {
            fill: "var(--text-secondary)",
            fontSize: 10,
            fontFamily: "var(--font-mono)",
            fontWeight: 600,
          },
          labelBgStyle: {
            fill: "var(--surface-panel)",
            fillOpacity: 0.92,
          },
          labelBgPadding: [4, 2] as [number, number],
          labelBgBorderRadius: 4,
          style: {
            stroke,
            strokeWidth:
              sourceStatus === "mastered"
                ? 2.6
                : targetUnlocked
                  ? 2
                  : 1.4,
            strokeDasharray: !targetUnlocked ? "5 5" : undefined,
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: stroke,
            width: 16,
            height: 16,
          },
        };
      }),
    [edges, nodeMetaMap, cognitive.fireEnabled, appearance.reducedMotion]
  );

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId]
  );

  const selectedMeta = selectedNode
    ? nodeMetaMap.get(selectedNode.id) ?? null
    : null;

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
      setSelectedNodeId(newId);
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
        notes: "Tandai selesai dari Knowledge Graph",
        createdAt: now,
      });

      const { modNodes, modEdges } = await loadGraphData();
      setNodes(modNodes);
      setEdges(modEdges);
      await onDataUpdated();

      // Skill Tree unlock chime + ripple + XP + badge
      playNodeUnlock();
      const rippled = [
        node.id,
        ...fireResult.affectedNodes
          .filter((a) => a.newMastery >= cognitive.bktThreshold)
          .map((a) => a.nodeId),
      ];
      setRecentlyMasteredIds(rippled);
      window.setTimeout(() => {
        setRecentlyMasteredIds([]);
      }, 1500);

      const settingsState = useSettingsStore.getState();
      const xpRes = settingsState.awardXp(20, "Node Mastered!");
      settingsState.unlockBadge("mastery-pioneer");
      settingsState.recordQuestProgress("session");
      const fid = ++floaterSeqRef.current;
      setXpFloaters((prev) => [
        ...prev.slice(-3),
        { id: fid, amount: xpRes.awardedAmount, label: "Mastered" },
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

  if (loading) {
    return (
      <div className="flex h-[520px] items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-xs text-[var(--text-secondary)]">
        Memuat Knowledge Graph dari AlbetLearnDB...
      </div>
    );
  }

  return (
    <div className="relative space-y-3">
      {/* Legend + Status Summary Bar + Manual Node CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          {(
            ["mastered", "learning", "misconception", "locked"] as NodeVisualStatus[]
          ).map((status) => {
            const st = STATUS_STYLES[status];
            return (
              <span key={status} className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: st.borderColor }}
                />
                <span className="font-medium text-[var(--text-secondary)]">
                  {st.label}
                </span>
                <span className="font-mono font-bold text-[var(--text-primary)]">
                  {statusCounts[status]}
                </span>
              </span>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5">
          <span className="hidden lg:inline font-mono text-[11px] text-[var(--text-muted)]">
            Klik node untuk Micro-Lesson & catatan
          </span>
          <button
            type="button"
            onClick={() => setAddModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Tambah Node Manual</span>
          </button>
        </div>
      </div>

      {/* FIRe Notification Toast */}
      <AnimatePresence>
        {fireToast && fireToast.applied && (
          <motion.div
            initial={appearance.reducedMotion ? { opacity: 1 } : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={appearance.reducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
            className="flex items-start justify-between gap-3 rounded-xl border border-[#f59e0b] bg-[var(--surface-panel)] px-4 py-3 text-xs shadow-lg"
          >
            <div className="flex items-start gap-2.5">
              <Flame
                className="mt-0.5 h-4 w-4 shrink-0"
                style={{ color: "#f59e0b" }}
              />
              <div>
                <div className="font-bold text-[var(--text-primary)]">
                  Kredit FIRe mengalir ke {fireToast.affectedNodes.length} prasyarat!
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {fireToast.affectedNodes.map((item) => (
                    <span
                      key={item.nodeId}
                      className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
                    >
                      {item.title}:{" "}
                      <strong className="text-[var(--text-primary)]">
                        +{Math.round(item.credit * 100)}%
                      </strong>{" "}
                      ({Math.round(item.newMastery * 100)}%)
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
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* React Flow DAG Canvas or Empty State */}
      {nodes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-panel)] p-8 text-center">
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            Modul ini belum memiliki node konsep.
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Klik &quot;Tambah Node Manual&quot; di atas atau ekstrak materi baru di
            Upload Hub.
          </p>
        </div>
      ) : (
        <div className="albet-flow relative h-[440px] sm:h-[540px] lg:h-[600px] w-full overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-bg)] touch-none">
          <XpFloater items={xpFloaters} className="right-6 top-5" />
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={NODE_TYPES}
            onNodeClick={(_, clickedNode) => {
              playTick();
              setSelectedNodeId(clickedNode.id);
              setEditingNodeId(null);
            }}
            onPaneClick={() => {
              setSelectedNodeId(null);
              setEditingNodeId(null);
            }}
            fitView
            fitViewOptions={{ padding: 0.22 }}
            minZoom={0.3}
            maxZoom={1.6}
            nodesConnectable={false}
            proOptions={{ hideAttribution: true }}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={20}
              size={1.2}
              color="var(--border-subtle)"
            />
            <Controls position="bottom-right" showInteractive={false} />
          </ReactFlow>
        </div>
      )}

      {/* Add Manual Node Modal */}
      {addModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Tambah Node Konsep Manual"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={() => setAddModalOpen(false)}
            className="fixed inset-0 bg-black/65 backdrop-blur-[2px]"
          />
          <form
            onSubmit={(e) => void handleCreateManualNode(e)}
            className="relative z-10 w-full max-w-lg rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                Tambah Node Konsep Manual
              </h2>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                aria-label="Tutup form node manual"
                className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Judul Konsep *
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
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Micro-Lesson (Penjelasan Inti) *
                </label>
                <textarea
                  rows={3}
                  required
                  value={newMicroLesson}
                  onChange={(e) => setNewMicroLesson(e.target.value)}
                  placeholder="Mendukung Markdown & LaTeX ($F = ma$)"
                  className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-[var(--text-primary)]">
                  Worked Example (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={newWorkedExample}
                  onChange={(e) => setNewWorkedExample(e.target.value)}
                  placeholder="Contoh langkah demi langkah atau studi kasus singkat"
                  className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-2.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-[var(--text-primary)]">
                    Bobot Ujian (1–5)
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
                  <label className="text-xs font-bold text-[var(--text-primary)]">
                    Node Prasyarat (Opsional)
                  </label>
                  <select
                    value={newPrereqId}
                    onChange={(e) => setNewPrereqId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
                  >
                    <option value="">Tanpa prasyarat</option>
                    {nodes.map((n) => (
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
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={creatingNode || !newTitle.trim() || !newMicroLesson.trim()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2 text-xs font-bold text-[var(--accent-fg)] disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Simpan Node</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Node Inspector Drawer */}
      <AnimatePresence>
        {selectedNode && selectedMeta && (
          <div
            className="fixed inset-0 z-40 flex justify-end"
            role="dialog"
            aria-modal="true"
            aria-label={`Detail konsep ${selectedNode.title}`}
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: appearance.reducedMotion ? 0 : 0.15 }}
              onClick={() => {
                setSelectedNodeId(null);
                setEditingNodeId(null);
              }}
              className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
            />

            <motion.aside
              initial={appearance.reducedMotion ? { x: 0 } : { x: "100%" }}
              animate={{ x: 0 }}
              exit={appearance.reducedMotion ? { opacity: 0 } : { x: "100%" }}
              transition={{
                type: "tween",
                duration: appearance.reducedMotion ? 0 : 0.2,
              }}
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
                    <span className="font-mono text-[11px] text-[var(--text-muted)]">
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
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Edit Konsep</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedNodeId(null);
                      setEditingNodeId(null);
                    }}
                    aria-label="Tutup panel konsep"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Drawer Body */}
              <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
                {/* Inline Edit Concept Form */}
                {editingNodeId === selectedNode.id ? (
                  <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-4 space-y-3">
                    <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                      Edit Konsep
                    </div>
                    <div>
                      <label className="text-xs font-bold text-[var(--text-primary)]">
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
                      <label className="text-xs font-bold text-[var(--text-primary)]">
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
                      <label className="text-xs font-bold text-[var(--text-primary)]">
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
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)]"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={savingEdit || !editTitle.trim() || !editMicroLesson.trim()}
                        onClick={() => void handleSaveNodeEdit(selectedNode)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-3.5 py-1.5 text-xs font-bold text-[var(--accent-fg)] disabled:opacity-40"
                      >
                        {savingEdit ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        <span>Simpan Perubahan</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Locked Notice */}
                    {!selectedMeta.unlocked && (
                      <div className="rounded-xl border border-[#71717a] bg-[var(--surface-bg)] p-3.5 text-xs">
                        <div className="flex items-center gap-2 font-bold text-[var(--text-primary)]">
                          <Lock className="h-4 w-4 text-[#a1a1aa]" />
                          <span>Node Terkunci oleh Mastery Gating</span>
                        </div>
                        <p className="mt-1 text-[var(--text-secondary)]">
                          Kuasai {selectedMeta.prereqs.unmetCount} node prasyarat di
                          bawah hingga minimal{" "}
                          <strong className="font-mono text-[var(--text-primary)]">
                            {Math.round(cognitive.bktThreshold * 100)}%
                          </strong>{" "}
                          (atau matikan Mastery Gating di Settings Studio).
                        </p>
                      </div>
                    )}

                    {/* Active Misconception Warning */}
                    {selectedNode.hasMisconception && (
                      <div className="rounded-xl border border-[#ef4444] bg-[rgba(239,68,68,0.1)] p-3.5 text-xs">
                        <div className="flex items-center gap-2 font-bold text-[#ef4444]">
                          <AlertTriangle className="h-4 w-4" />
                          <span>Miskonsepsi Aktif Terdeteksi</span>
                        </div>
                        <p className="mt-1 text-[var(--text-secondary)]">
                          Anda sempat menjawab salah dengan keyakinan tinggi pada
                          konsep ini. Baca ulang Micro-Lesson lalu latih kembali di
                          Active Recall.
                        </p>
                      </div>
                    )}

                    {/* Micro-Lesson */}
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                          <BookOpen className="h-3.5 w-3.5" />
                          <span>Micro-Lesson</span>
                        </div>
                        <SpeakButton
                          text={`${selectedNode.title}. ${
                            selectedNode.microLesson || selectedNode.summary
                          }`}
                          defaultLang={
                            activeModule.language === "en" ? "en-US" : "id-ID"
                          }
                          showLangPicker={activeModule.subjectDomain === "language"}
                          compact
                        />
                      </div>
                      <div className="mt-2.5 text-sm leading-relaxed text-[var(--text-primary)]">
                        <RichContent
                          content={selectedNode.microLesson || selectedNode.summary}
                        />
                      </div>
                    </div>

                    {/* Worked Example */}
                    {(selectedNode.workedExample || selectedNode.keyPoints[0]) && (
                      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-4">
                        <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>Worked Example</span>
                        </div>
                        <div className="mt-2.5 text-sm leading-relaxed text-[var(--text-secondary)]">
                          <RichContent
                            content={
                              selectedNode.workedExample || selectedNode.keyPoints[0]
                            }
                          />
                        </div>
                      </div>
                    )}

                    {/* Contextual AI Explain ("Bingung? Jelaskan Lebih Sederhana") */}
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

                {/* Personal Notes with Auto-Save */}
                <NodePersonalNotesBox
                  key={`notes_${selectedNode.id}`}
                  node={selectedNode}
                  onNotesSaved={handleNotesSaved}
                />

                {/* Prerequisites List */}
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                      Daftar Prasyarat ({selectedMeta.prereqs.prerequisites.length})
                    </span>
                    {cognitive.fireEnabled &&
                      selectedMeta.prereqs.prerequisites.length > 0 && (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#f59e0b]">
                          <Flame className="h-3 w-3" />
                          FIRe {cognitive.fireCreditWeight}% aktif
                        </span>
                      )}
                  </div>

                  {selectedMeta.prereqs.prerequisites.length === 0 ? (
                    <p className="mt-2 text-xs text-[var(--text-secondary)]">
                      Konsep fondasi — tidak memiliki prasyarat sebelumnya.
                    </p>
                  ) : (
                    <div className="mt-2.5 space-y-2">
                      {selectedMeta.prereqs.prerequisites.map(
                        ({ node: prereq, edge, met }) => (
                          <button
                            key={prereq.id}
                            type="button"
                            onClick={() => {
                              setSelectedNodeId(prereq.id);
                              setEditingNodeId(null);
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2 text-left transition-colors hover:border-[var(--border-strong)]"
                          >
                            <div className="min-w-0">
                              <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                                {prereq.title}
                              </div>
                              <div className="font-mono text-[10px] text-[var(--text-muted)]">
                                Penguasaan {Math.round(prereq.masteryScore * 100)}%
                                · bobot FIRe {Math.round(edge.weight * 100)}%
                              </div>
                            </div>
                            <span
                              className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] font-bold"
                              style={{
                                backgroundColor: met
                                  ? "rgba(34, 197, 94, 0.16)"
                                  : "rgba(234, 179, 8, 0.16)",
                                color: met ? "#22c55e" : "#eab308",
                              }}
                            >
                              {met ? "Tercapai" : "Belum"}
                              <ArrowRight className="h-3 w-3" />
                            </span>
                          </button>
                        )
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Drawer Actions */}
              <div className="flex flex-col gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-bg)] px-5 py-4 sm:flex-row">
                <button
                  type="button"
                  disabled={!selectedMeta.unlocked}
                  onClick={() => {
                    setSelectedNodeId(null);
                    setEditingNodeId(null);
                    onPracticeNode(selectedNode.id);
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2.5 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  <Layers className="h-4 w-4" />
                  <span>Latih Node Ini</span>
                </button>

                <button
                  type="button"
                  disabled={!selectedMeta.unlocked || markingId === selectedNode.id}
                  onClick={() => void handleMarkNodeComplete(selectedNode)}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-4 py-2.5 text-xs font-bold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-40"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    {selectedMeta.status === "mastered"
                      ? "Perkuat + Alirkan FIRe"
                      : "Tandai Selesai"}
                  </span>
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
