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
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Compass,
  Crown,
  Flame,
  GraduationCap,
  Layers,
  LayoutGrid,
  Lock,
  Map as MapIcon,
  Maximize2,
  MessageSquare,
  Navigation,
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
import { computeArchipelagoLayout } from "@/lib/db/modulePersistence";
import { RichContent } from "@/components/common/RichContent";
import { SpeakButton } from "@/components/common/SpeakButton";
import { ContextualExplain } from "@/components/common/ContextualExplain";
import { NextStepBar } from "@/components/common/NextStepBar";
import { GuidedLessonView } from "@/components/modes/GuidedLessonView";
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
  isNextQuest: boolean;
  isBossGate: boolean;
  unlockHint?: string;
  reducedMotion: boolean;
  onEnterBossArena?: () => void;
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
  const {
    concept,
    status,
    masteryPercent,
    selected,
    justMastered,
    isNextQuest,
    isBossGate,
    unlockHint,
    reducedMotion,
    onEnterBossArena,
  } = data;
  const style = STATUS_STYLES[status];

  const isLocked = status === "locked";
  const isAtRisk = status === "misconception";

  const borderColor = isBossGate
    ? isLocked
      ? "#6d28d9"
      : "#f59e0b"
    : isAtRisk
      ? "#f97316"
      : isNextQuest
        ? "#38bdf8"
        : style.borderColor;

  const boxShadow = isBossGate
    ? isLocked
      ? "0 0 14px rgba(109, 40, 217, 0.22)"
      : "0 0 24px rgba(245, 158, 11, 0.35), 0 0 12px rgba(139, 92, 246, 0.28)"
    : isAtRisk
      ? "0 0 18px rgba(239, 68, 68, 0.28)"
      : isNextQuest
        ? "0 0 22px rgba(56, 189, 248, 0.36)"
        : style.glowShadow;

  return (
    <div
      data-testid={
        isBossGate
          ? "archipelago-boss-gate-node"
          : isNextQuest
            ? "archipelago-next-quest-node"
            : isAtRisk
              ? "archipelago-at-risk-node"
              : isLocked
                ? "archipelago-fog-node"
                : "archipelago-node"
      }
      className={`game-card-foil relative w-[246px] overflow-visible rounded-2xl border-2 px-3.5 py-3 shadow-sm transition-all ${
        isBossGate
          ? "bg-gradient-to-br from-[#132347] via-[#1b1f4b] to-[#0C1730]"
          : isAtRisk
            ? "bg-gradient-to-br from-[#2a121b] via-[#19162d] to-[#0C1730]"
            : "bg-[var(--surface-panel)]"
      } ${selected ? "ring-2 ring-[var(--accent-bg)] ring-offset-2 ring-offset-[var(--surface-bg)]" : ""}`}
      style={{
        borderColor,
        boxShadow,
      }}
    >
      {/* Active Quest Node: Soft Cyan Aura Pulse (respects reducedMotion) */}
      {isNextQuest && !isLocked && !reducedMotion && (
        <motion.span
          aria-hidden="true"
          animate={{ opacity: [0.3, 0.8, 0.3], scale: [1, 1.03, 1] }}
          transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
          className="pointer-events-none absolute -inset-1 rounded-2xl border-2 border-[#38BDF8]/70"
        />
      )}

      {/* Boss Gate Crown / Shield Ribbon */}
      {isBossGate && (
        <div className="pointer-events-none absolute -top-3 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-full border border-amber-400/70 bg-gradient-to-r from-amber-500/90 to-violet-600/90 px-2.5 py-0.5 font-mono text-[9px] font-black uppercase tracking-wider text-white shadow-md">
          <span className="inline-flex items-center gap-1">
            <Crown className="h-2.5 w-2.5" />
            <span>Gerbang Boss</span>
          </span>
        </div>
      )}

      {/* Next Quest Marker */}
      {!isBossGate && isNextQuest && !isLocked && (
        <div className="pointer-events-none absolute -top-2.5 right-3 z-20 whitespace-nowrap rounded-full border border-[#38BDF8]/70 bg-[#0C1730] px-2 py-0.5 font-mono text-[9px] font-extrabold uppercase tracking-wider text-[#38BDF8] shadow">
          Quest Berikutnya
        </div>
      )}

      {/* At-Risk "Diserang!" Badge */}
      {isAtRisk && (
        <div className="pointer-events-none absolute -top-2.5 right-3 z-20 whitespace-nowrap rounded-full border border-[#ef4444]/80 bg-[#7f1d1d] px-2 py-0.5 font-mono text-[9px] font-extrabold uppercase tracking-wider text-amber-200 shadow">
          <span className="inline-flex items-center gap-1">
            <ShieldAlert className="h-2.5 w-2.5" />
            <span>Diserang!</span>
          </span>
        </div>
      )}

      {/* Skill Tree Mastery Ripple Effect */}
      {justMastered && !reducedMotion && (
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
          width: 9,
          height: 9,
          background: borderColor,
          border: "2px solid var(--surface-panel)",
        }}
      />

      <div className={isLocked ? "opacity-55" : ""}>
        <div className="flex items-center justify-between gap-2">
          <span
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider"
            style={{ backgroundColor: style.badgeBg, color: style.badgeText }}
          >
            <StatusIcon status={status} className="h-3 w-3" />
            <span>{isAtRisk ? "Diserang" : style.label}</span>
          </span>
          <span className="font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
            Bobot {concept.examWeight ?? concept.difficulty}/5
          </span>
        </div>

        <div className="mt-2 line-clamp-2 text-xs font-bold leading-snug text-[var(--text-primary)]">
          {concept.title}
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-bg)]">
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${masteryPercent}%`,
                backgroundColor: isBossGate && !isLocked ? "#f59e0b" : style.barColor,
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
          {isBossGate && !isLocked && onEnterBossArena ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                playTick();
                onEnterBossArena();
              }}
              className="inline-flex items-center gap-1 rounded-md bg-amber-400 px-2 py-0.5 font-mono text-[9px] font-black uppercase text-[#060D1F] hover:opacity-90"
            >
              <Swords className="h-2.5 w-2.5" />
              <span>Arena Boss</span>
            </button>
          ) : concept.personalNotes?.trim() ? (
            <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
              <StickyNote className="h-2.5 w-2.5" />
              <span>Catatan</span>
            </span>
          ) : null}
        </div>
      </div>

      {/* Fog of War Overlay for Locked Archipelago Islands */}
      {isLocked && (
        <div
          aria-label="Terkunci oleh Fog of War"
          className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center rounded-2xl bg-[#060D1F]/72 px-3 text-center backdrop-blur-[1.5px]"
        >
          <div className="flex h-7 w-7 items-center justify-center rounded-full border border-slate-500/40 bg-[#0C1730]/90 text-slate-300">
            <Lock className="h-3.5 w-3.5" />
          </div>
          <span className="mt-1.5 font-mono text-[9px] font-bold uppercase tracking-wider text-slate-300">
            Kabut Wilayah
          </span>
          <span className="mt-0.5 line-clamp-2 text-[10px] leading-tight text-slate-300">
            {unlockHint || "Selesaikan pulau prasyarat"}
          </span>
        </div>
      )}

      <Handle
        type="source"
        position={Position.Bottom}
        style={{
          width: 9,
          height: 9,
          background: borderColor,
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
  const [guidedNodeId, setGuidedNodeId] = useState<string | null>(
    initialGuidedNodeId
  );
  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [edges, setEdges] = useState<ConceptEdge[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [fireToast, setFireToast] = useState<FirePropagationResult | null>(null);
  const [recentlyMasteredIds, setRecentlyMasteredIds] = useState<string[]>([]);
  const [xpFloaters, setXpFloaters] = useState<XpFloatItem[]>([]);
  const floaterSeqRef = useRef(0);
  const flowInstanceRef = useRef<ReactFlowInstance<ConceptFlowNode, Edge> | null>(null);
  const [arrangingMap, setArrangingMap] = useState(false);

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

  // Sync external guided-lesson jump (e.g., from Weak-Spot Clinic)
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

  // Identify Boss Gate (terminal capstone node with no outgoing edges & highest depth/weight)
  const bossGateNodeId = useMemo(() => {
    if (nodes.length === 0) return null;
    const sourcesWithChildren = new Set(edges.map((e) => e.sourceNodeId));
    const terminals = nodes.filter((n) => !sourcesWithChildren.has(n.id));
    const candidates = terminals.length > 0 ? terminals : nodes;
    const sorted = [...candidates].sort((a, b) => {
      const yDiff = (b.position?.y ?? 0) - (a.position?.y ?? 0);
      if (yDiff !== 0) return yDiff;
      return (b.examWeight ?? b.difficulty) - (a.examWeight ?? a.difficulty);
    });
    return sorted[0]?.id ?? null;
  }, [nodes, edges]);

  const nextQuestNodeId = useMemo(() => {
    const ranked = nodes
      .map((node) => ({ node, meta: nodeMetaMap.get(node.id) }))
      .filter((item) => Boolean(item.meta));

    const atRisk = ranked
      .filter((i) => i.node.hasMisconception)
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
    return fresh?.node.id ?? null;
  }, [nodes, nodeMetaMap, cognitive.bktThreshold]);

  const regionConquestPct = useMemo(() => {
    if (nodes.length === 0) return 0;
    return Math.round(
      (nodes.reduce((sum, n) => sum + n.masteryScore, 0) / nodes.length) * 100
    );
  }, [nodes]);

  // Detect skinny vertical legacy layouts (e.g., 18 nodes in 1 column) and auto-compute clean Archipelago layout
  const computedLayoutMap = useMemo(() => {
    if (nodes.length === 0) return null;
    const xs = nodes.map((n) => n.position?.x ?? 0);
    const ys = nodes.map((n) => n.position?.y ?? 0);
    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanY = Math.max(...ys) - Math.min(...ys);
    const isSkinnyPole = nodes.length >= 6 && spanY > Math.max(480, spanX * 2.1);
    const missingPositions = nodes.some((n) => !n.position);
    if (!isSkinnyPole && !missingPositions) return null;

    return computeArchipelagoLayout(
      nodes.map((n) => n.id),
      edges.map((e) => ({ source: e.sourceNodeId, target: e.targetNodeId }))
    );
  }, [nodes, edges]);

  const flowNodes: ConceptFlowNode[] = useMemo(
    () =>
      nodes.map((node, index) => {
        const meta = nodeMetaMap.get(node.id);
        const status: NodeVisualStatus = meta?.status ?? "learning";
        const fallbackX = (index % 3) * 310;
        const fallbackY = Math.floor(index / 3) * 185;
        const resolvedPos =
          computedLayoutMap?.[node.id] ??
          node.position ?? { x: fallbackX, y: fallbackY };
        const blockingPrereqs =
          meta?.prereqs.prerequisites
            .filter((p) => !p.met)
            .map((p) => p.node.title) ?? [];
        const unlockHint =
          blockingPrereqs.length > 0
            ? `Kuasai: ${blockingPrereqs[0].slice(0, 32)}${blockingPrereqs.length > 1 ? ` (+${blockingPrereqs.length - 1})` : ""}`
            : undefined;
        return {
          id: node.id,
          type: "conceptNode",
          position: resolvedPos,
          data: {
            concept: node,
            status,
            masteryPercent: Math.round(node.masteryScore * 100),
            bktThresholdPercent: Math.round(cognitive.bktThreshold * 100),
            selected: selectedNodeId === node.id,
            justMastered: recentlyMasteredIds.includes(node.id),
            isNextQuest: nextQuestNodeId === node.id,
            isBossGate: bossGateNodeId === node.id,
            unlockHint,
            reducedMotion: appearance.reducedMotion,
            onEnterBossArena: onStartBossFight,
          },
        };
      }),
    [
      nodes,
      computedLayoutMap,
      nodeMetaMap,
      cognitive.bktThreshold,
      selectedNodeId,
      recentlyMasteredIds,
      nextQuestNodeId,
      bossGateNodeId,
      appearance.reducedMotion,
      onStartBossFight,
    ]
  );

  const focusOnNodeId = useCallback(
    (targetId: string | null) => {
      const inst = flowInstanceRef.current;
      if (!inst || !targetId) return;
      const target = flowNodes.find((n) => n.id === targetId);
      if (!target) return;
      inst.setCenter(target.position.x + 123, target.position.y + 68, {
        zoom: 0.92,
        duration: appearance.reducedMotion ? 0 : 420,
      });
    },
    [flowNodes, appearance.reducedMotion]
  );

  const handleAutoArrangeMap = useCallback(async () => {
    if (arrangingMap || nodes.length === 0) return;
    playTick();
    setArrangingMap(true);
    try {
      const layout = computeArchipelagoLayout(
        nodes.map((n) => n.id),
        edges.map((e) => ({ source: e.sourceNodeId, target: e.targetNodeId }))
      );
      const now = Date.now();
      await db.transaction("rw", db.nodes, async () => {
        for (const n of nodes) {
          const pos = layout[n.id];
          if (pos) {
            await db.nodes.update(n.id, { position: pos, updatedAt: now });
          }
        }
      });
      setNodes((prev) =>
        prev.map((n) => (layout[n.id] ? { ...n, position: layout[n.id] } : n))
      );
      window.setTimeout(() => {
        flowInstanceRef.current?.fitView({
          padding: 0.22,
          duration: appearance.reducedMotion ? 0 : 380,
        });
      }, 60);
    } finally {
      setArrangingMap(false);
    }
  }, [arrangingMap, nodes, edges, appearance.reducedMotion]);

  const flowEdges: Edge[] = useMemo(
    () =>
      edges.map((edge) => {
        const sourceStatus = nodeMetaMap.get(edge.sourceNodeId)?.status ?? "learning";
        const targetUnlocked = nodeMetaMap.get(edge.targetNodeId)?.unlocked ?? true;
        const isMasteredPath = sourceStatus === "mastered";
        const stroke =
          isMasteredPath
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
            !appearance.reducedMotion &&
            (isMasteredPath || (cognitive.fireEnabled && targetUnlocked)),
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
            strokeWidth: isMasteredPath ? 3.2 : targetUnlocked ? 2.2 : 1.4,
            strokeDasharray: !targetUnlocked ? "5 5" : undefined,
            filter: isMasteredPath
              ? "drop-shadow(0 0 6px rgba(34, 197, 94, 0.55))"
              : targetUnlocked
                ? "drop-shadow(0 0 4px rgba(56, 189, 248, 0.35))"
                : undefined,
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

  useEffect(() => {
    onActiveNodeChange?.(selectedNode?.title ?? null);
    return () => onActiveNodeChange?.(null);
  }, [selectedNode?.title, onActiveNodeChange]);

  // Priority next node: At Risk (misconception) > Unlocked & belum mastered > Baru (mastery 0)
  const priorityRecommendation = useMemo(() => {
    if (nodes.length === 0) return null;
    const avgMasteryPct = Math.round(
      (nodes.reduce((sum, n) => sum + n.masteryScore, 0) / nodes.length) * 100
    );

    const ranked = nodes
      .map((node) => ({
        node,
        meta: nodeMetaMap.get(node.id),
      }))
      .filter((item) => Boolean(item.meta));

    const atRisk = ranked
      .filter((i) => i.node.hasMisconception)
      .sort((a, b) => a.node.masteryScore - b.node.masteryScore)[0];
    if (atRisk) {
      return {
        kind: "node" as const,
        node: atRisk.node,
        reason: "Miskonsepsi aktif — perbaiki konsep ini terlebih dahulu",
        estimate: "~2 mnt",
        avgMasteryPct,
      };
    }

    const unlockedUnmastered = ranked
      .filter(
        (i) =>
          i.meta?.status === "learning" &&
          i.node.masteryScore < cognitive.bktThreshold &&
          i.node.masteryScore > 0
      )
      .sort((a, b) => a.node.masteryScore - b.node.masteryScore)[0];
    if (unlockedUnmastered) {
      return {
        kind: "node" as const,
        node: unlockedUnmastered.node,
        reason: `Sedang dipelajari (${Math.round(unlockedUnmastered.node.masteryScore * 100)}%) — selesaikan agar node lanjutan terbuka`,
        estimate: "~2 mnt",
        avgMasteryPct,
      };
    }

    const freshUnlocked = ranked.find(
      (i) => i.meta?.status === "learning" && i.node.masteryScore === 0
    );
    if (freshUnlocked) {
      return {
        kind: "node" as const,
        node: freshUnlocked.node,
        reason: "Konsep baru yang sudah terbuka — pelajari Micro-Lesson & latihan cepat",
        estimate: "~2 mnt",
        avgMasteryPct,
      };
    }

    return {
      kind: "boss" as const,
      node: null,
      reason: `Penguasaan modul sudah ${avgMasteryPct}%! Saatnya uji ketahanan di Arena Boss Bab.`,
      estimate: "~4 mnt",
      avgMasteryPct,
    };
  }, [nodes, nodeMetaMap, cognitive.bktThreshold]);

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
      {/* Skill Archipelago Region Header & Progres Penaklukan */}
      <section
        data-testid="archipelago-region-header"
        className="rounded-2xl border border-[#38BDF8]/30 bg-gradient-to-r from-[#0C1730] via-[#101F40] to-[#0C1730] px-4 py-3.5 sm:px-5 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#38BDF8]/40 bg-[#132347] text-[#38BDF8]">
              <Compass className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#38BDF8]">
                Skill Archipelago · Peta Dunia
              </div>
              <h2 className="truncate text-sm font-extrabold text-[var(--text-primary)]">
                Region: {activeModule.title}
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Switcher: Peta Visual vs Belajar Bertahap */}
            <div
              role="tablist"
              aria-label="Tampilan Mode Peta"
              className="inline-flex items-center gap-0.5 rounded-xl border border-[var(--border-subtle)] bg-[#060D1F]/80 p-0.5"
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
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  viewMode === "map"
                    ? "bg-[#2563EB] text-white"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <MapIcon className="h-3 w-3" />
                <span>Peta Visual</span>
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
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  viewMode === "guided"
                    ? "bg-[#2563EB] text-white"
                    : "text-[#38BDF8] hover:bg-white/[0.06]"
                }`}
              >
                <GraduationCap className="h-3.5 w-3.5" />
                <span>Belajar Bertahap</span>
              </button>
            </div>

            {onStartBossFight && (
              <button
                type="button"
                data-testid="archipelago-boss-btn"
                onClick={() => {
                  playTick();
                  onStartBossFight();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/55 bg-amber-500/15 px-2.5 py-1.5 text-xs font-bold text-amber-200 transition-colors hover:bg-amber-500/25"
              >
                <Crown className="h-3.5 w-3.5 text-amber-300" />
                <span>Gerbang Boss</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setAddModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-bg)] px-3 py-1.5 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Tambah Pulau</span>
            </button>
          </div>
        </div>

        {/* Progres Penaklukan Glowing Bar + Legend */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              Progres Penaklukan · {statusCounts.mastered}/{nodes.length} Pulau Dikuasai
            </span>
            <span className="font-mono text-xs font-black text-[#38BDF8]">
              {regionConquestPct}%
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[#060D1F]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#2563EB] via-[#38BDF8] to-[#22c55e] shadow-[0_0_12px_rgba(56,189,248,0.6)] transition-all duration-500"
              style={{ width: `${Math.max(4, regionConquestPct)}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3.5 pt-0.5 text-[11px]">
            {(
              ["mastered", "learning", "misconception", "locked"] as NodeVisualStatus[]
            ).map((status) => {
              const st = STATUS_STYLES[status];
              return (
                <span key={status} className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: st.borderColor }}
                  />
                  <span className="font-medium text-[var(--text-secondary)]">
                    {status === "misconception"
                      ? "Diserang"
                      : status === "locked"
                        ? "Berkabut"
                        : st.label}
                  </span>
                  <span className="font-mono font-bold text-[var(--text-primary)]">
                    {statusCounts[status]}
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      </section>

      {/* Guided Next-Step Action Bar: At Risk > Unlocked > Baru, or Boss Bab when mastery >= 60% */}
      {priorityRecommendation && (
        priorityRecommendation.avgMasteryPct >= 60 && onStartBossFight ? (
          <NextStepBar
            testId="graph-next-step-bar"
            eyebrow="Penguasaan Modul ≥ 60%"
            description={`Penguasaan modul sudah ${priorityRecommendation.avgMasteryPct}%! Uji pemahamanmu melawan Boss Bab sekarang.`}
            actionLabel="Tantang Boss Bab"
            estimate="~4 mnt"
            accent="amber"
            onAction={onStartBossFight}
            secondaryLabel={
              priorityRecommendation.node
                ? `Buka: ${priorityRecommendation.node.title.slice(0, 26)}`
                : undefined
            }
            onSecondaryAction={
              priorityRecommendation.node
                ? () => setSelectedNodeId(priorityRecommendation.node!.id)
                : undefined
            }
          />
        ) : priorityRecommendation.node ? (
          <NextStepBar
            testId="graph-next-step-bar"
            eyebrow="Prioritas Konsep Berikutnya"
            description={`${priorityRecommendation.node.title} — ${priorityRecommendation.reason}`}
            actionLabel={
              viewMode === "guided"
                ? "Fokus Konsep Ini"
                : "Mulai Belajar Bertahap"
            }
            estimate={priorityRecommendation.estimate}
            accent={priorityRecommendation.node.hasMisconception ? "amber" : "blue"}
            onAction={() => {
              setGuidedNodeId(priorityRecommendation.node!.id);
              setViewMode("guided");
            }}
            secondaryLabel="Latih Flashcard"
            onSecondaryAction={() => onPracticeNode(priorityRecommendation.node!.id)}
          />
        ) : null
      )}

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

      {/* Guided Step-by-Step View OR React Flow DAG Canvas */}
      {nodes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-panel)] p-8 text-center">
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            Modul ini belum memiliki node konsep.
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Klik &quot;Tambah Pulau&quot; di atas atau ekstrak materi baru di
            Upload Hub.
          </p>
        </div>
      ) : viewMode === "guided" ? (
        <GuidedLessonView
          activeModule={activeModule}
          nodes={nodes}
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
        <div className="albet-flow relative h-[460px] sm:h-[560px] lg:h-[620px] w-full overflow-hidden rounded-2xl border border-[#38BDF8]/25 bg-gradient-to-b from-[#071126] via-[#060D1F] to-[#08132A] touch-none">
          <XpFloater items={xpFloaters} className="right-6 top-5" />

          {/* Clean Floating Adventure Map Toolbar */}
          <div className="pointer-events-auto absolute left-3 top-3 z-20 flex flex-wrap items-center gap-1.5 rounded-xl border border-[#38BDF8]/25 bg-[#060D1F]/88 p-1 backdrop-blur-md shadow-lg">
            {nextQuestNodeId && (
              <button
                type="button"
                data-testid="graph-focus-quest-btn"
                onClick={() => {
                  playTick();
                  setSelectedNodeId(nextQuestNodeId);
                  focusOnNodeId(nextQuestNodeId);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB]/25 px-2.5 py-1 text-[11px] font-bold text-[#38BDF8] transition-colors hover:bg-[#2563EB]/40"
              >
                <Navigation className="h-3 w-3" />
                <span>Fokus Quest</span>
              </button>
            )}
            <button
              type="button"
              data-testid="graph-fit-all-btn"
              onClick={() => {
                playTick();
                flowInstanceRef.current?.fitView({
                  padding: 0.22,
                  duration: appearance.reducedMotion ? 0 : 350,
                });
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[var(--text-secondary)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
            >
              <Maximize2 className="h-3 w-3" />
              <span className="hidden sm:inline">Semua</span>
            </button>
            <button
              type="button"
              data-testid="graph-arrange-btn"
              disabled={arrangingMap}
              onClick={() => void handleAutoArrangeMap()}
              title="Rapikan tata letak peta archipelago secara otomatis"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[var(--text-secondary)] transition-colors hover:bg-white/[0.06] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <LayoutGrid className="h-3 w-3" />
              <span className="hidden sm:inline">Rapikan</span>
            </button>
            {nodes.length >= 4 && (
              <select
                aria-label="Lompat ke Pulau Konsep"
                value={selectedNodeId ?? ""}
                onChange={(e) => {
                  const id = e.target.value;
                  if (!id) return;
                  playTick();
                  setSelectedNodeId(id);
                  focusOnNodeId(id);
                }}
                className="max-w-[155px] truncate rounded-lg border border-[var(--border-subtle)] bg-[#0C1730] px-2 py-1 text-[11px] font-semibold text-[var(--text-primary)] focus:border-[#38BDF8] focus:outline-none"
              >
                <option value="">Lompat Pulau…</option>
                {nodes.map((n, idx) => (
                  <option key={n.id} value={n.id}>
                    {idx + 1}. {n.title}
                  </option>
                ))}
              </select>
            )}
          </div>

          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={NODE_TYPES}
            onInit={(instance) => {
              flowInstanceRef.current = instance;
              if (nodes.length >= 9 && nextQuestNodeId) {
                const target = flowNodes.find((n) => n.id === nextQuestNodeId);
                if (target) {
                  window.requestAnimationFrame(() => {
                    instance.setCenter(
                      target.position.x + 123,
                      target.position.y + 68,
                      { zoom: 0.86, duration: 0 }
                    );
                  });
                }
              }
            }}
            onNodeClick={(_, clickedNode) => {
              playTick();
              setSelectedNodeId(clickedNode.id);
              setEditingNodeId(null);
            }}
            onPaneClick={() => {
              setSelectedNodeId(null);
              setEditingNodeId(null);
            }}
            fitView={nodes.length < 9}
            fitViewOptions={{ padding: 0.24 }}
            minZoom={0.35}
            maxZoom={1.6}
            nodesConnectable={false}
            proOptions={{ hideAttribution: true }}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={22}
              size={1.25}
              color="rgba(56, 189, 248, 0.14)"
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
            className="relative z-10 max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-5 shadow-2xl space-y-4"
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
            className="fixed inset-0 z-50 flex justify-end"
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
              <div className="flex flex-col gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-bg)] px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      playTick();
                      setGuidedNodeId(selectedNode.id);
                      setSelectedNodeId(null);
                      setEditingNodeId(null);
                      setViewMode("guided");
                    }}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#38BDF8]/50 bg-[#2563EB]/15 px-3 py-2 text-xs font-bold text-[#38BDF8] hover:bg-[#2563EB]/25"
                  >
                    <GraduationCap className="h-3.5 w-3.5" />
                    <span>Belajar Bertahap</span>
                  </button>
                  {onAskTutor && (
                    <button
                      type="button"
                      onClick={() => {
                        playTick();
                        const title = selectedNode.title;
                        setSelectedNodeId(null);
                        setEditingNodeId(null);
                        onAskTutor(
                          `Bantu saya memahami konsep "${title}" dengan penjelasan sederhana, analogi, dan poin penting yang sering diujikan.`
                        );
                      }}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2 text-xs font-bold text-[var(--text-primary)] hover:border-[#38BDF8]"
                    >
                      <MessageSquare className="h-3.5 w-3.5 text-[#38BDF8]" />
                      <span>Tanya Tutor</span>
                    </button>
                  )}
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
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
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
