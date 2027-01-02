"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  FileUp,
  MessageSquare,
  SlidersHorizontal,
  Sparkles,
  Swords,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type StudyModule,
  type WorkspaceTabId,
} from "@/lib/db/dexie";
import {
  LEARNING_MODE_MAP,
  STUDY_TOOL_MAP,
  isStudyToolTab,
  type SettingsTabId,
} from "@/lib/modes";
import { ModeIcon } from "@/components/shell/ModeIcon";
import { ModuleReadinessBar } from "@/components/common/ModuleReadinessBar";
import { useSettingsStore } from "@/store/useSettingsStore";
import { playTick } from "@/lib/audio/soundEngine";
import {
  LEARNING_UPDATED_EVENT,
  computeSmartModuleNextAction,
  type SmartModuleNextAction,
} from "@/lib/cognitive/learningEngine";

function ModeViewSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Memuat mode belajar"
      className="bento-card space-y-4 p-5 sm:p-6"
    >
      <div className="skeleton-box h-6 w-48" />
      <div className="skeleton-box h-4 w-72 max-w-full" />
      <div className="skeleton-box h-64 w-full" />
    </div>
  );
}

const KnowledgeGraph = dynamic(
  () => import("@/components/modes/KnowledgeGraph").then((m) => m.KnowledgeGraph),
  { loading: () => <ModeViewSkeleton /> }
);
const ActiveRecall = dynamic(
  () => import("@/components/modes/ActiveRecall").then((m) => m.ActiveRecall),
  { loading: () => <ModeViewSkeleton /> }
);
const InterleavedQuiz = dynamic(
  () => import("@/components/modes/InterleavedQuiz").then((m) => m.InterleavedQuiz),
  { loading: () => <ModeViewSkeleton /> }
);
const FeynmanTutor = dynamic(
  () => import("@/components/modes/FeynmanTutor").then((m) => m.FeynmanTutor),
  { loading: () => <ModeViewSkeleton /> }
);
const CramMode = dynamic(
  () => import("@/components/modes/CramMode").then((m) => m.CramMode),
  { loading: () => <ModeViewSkeleton /> }
);
const NotesTab = dynamic(
  () => import("@/components/modes/NotesTab").then((m) => m.NotesTab),
  { loading: () => <ModeViewSkeleton /> }
);
const PodcastMode = dynamic(
  () => import("@/components/modes/PodcastMode").then((m) => m.PodcastMode),
  { loading: () => <ModeViewSkeleton /> }
);
const BlurtingMode = dynamic(
  () => import("@/components/modes/BlurtingMode").then((m) => m.BlurtingMode),
  { loading: () => <ModeViewSkeleton /> }
);
const TutorChatSidebar = dynamic(() =>
  import("@/components/common/TutorChatSidebar").then((m) => m.TutorChatSidebar)
);

export interface DbSnapshot {
  ready: boolean;
  modules: number;
  nodes: number;
  edges: number;
  flashcards: number;
  quizzes: number;
  studyLogs: number;
}

interface ModeWorkspaceProps {
  activeMode: WorkspaceTabId | null;
  activeModule: StudyModule | null;
  allModulesRecall?: boolean;
  backlogBatchLimit?: number | null;
  openTutorSignal?: number;
  externalTutorPrompt?: { id: number; text: string } | null;
  onExternalTutorPromptConsumed?: () => void;
  onTutorOpenChange?: (open: boolean) => void;
  focusNodeId: string | null;
  initialQuizPracticeMode?: "standard" | "boss" | "blitz" | "revenge";
  dbSnapshot: DbSnapshot;
  onClearFocusNode: () => void;
  onExitAllModulesRecall?: () => void;
  onPracticeNode: (nodeId: string) => void;
  onStartBossFight?: () => void;
  onSwitchMode: (mode: WorkspaceTabId) => void;
  onVerifyInSource?: (keyword: string) => void;
  onGoHome: () => void;
  onDataUpdated: () => Promise<void>;
  onOpenSettings: (tab?: SettingsTabId) => void;
  onOpenUploadHub: () => void;
}

const EXTRA_STUDY_TABS: {
  id: WorkspaceTabId;
  label: string;
  desc: string;
}[] = [
  { id: "podcast", label: "Podcast", desc: "Dengar dialog & obrolan suara live" },
  { id: "blurting", label: "Blurting", desc: "Tulis ulang dari ingatan kosong" },
  { id: "feynman", label: "Feynman", desc: "Jelaskan ulang ke tutor AI" },
  { id: "cram", label: "Mode H-1", desc: "Ringkasan kilat & mnemonik ujian" },
];

export function ModeWorkspace({
  activeMode,
  activeModule,
  allModulesRecall = false,
  backlogBatchLimit = null,
  openTutorSignal = 0,
  externalTutorPrompt = null,
  onExternalTutorPromptConsumed,
  onTutorOpenChange,
  focusNodeId,
  initialQuizPracticeMode = "standard",
  dbSnapshot,
  onClearFocusNode,
  onExitAllModulesRecall,
  onPracticeNode,
  onStartBossFight,
  onSwitchMode,
  onVerifyInSource,
  onGoHome,
  onDataUpdated,
  onOpenSettings,
  onOpenUploadHub,
}: ModeWorkspaceProps) {
  const { cognitive, appearance } = useSettingsStore();
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [moreModesOpen, setMoreModesOpen] = useState(false);
  const [moduleNodes, setModuleNodes] = useState<ConceptNode[]>([]);
  const [smartNext, setSmartNext] = useState<SmartModuleNextAction | null>(null);
  const [activeNodeTitle, setActiveNodeTitle] = useState<string | null>(null);
  const [guidedJumpNodeId, setGuidedJumpNodeId] = useState<string | null>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  const handleJumpToGuidedNode = useCallback(
    (nodeId: string) => {
      setGuidedJumpNodeId(nodeId);
      onSwitchMode("graph");
    },
    [onSwitchMode]
  );

  const handleStartQuickQuiz5 = useCallback(() => {
    useSettingsStore.getState().updateSession({ quizQuestionCount: 5 });
    onSwitchMode("quiz");
  }, [onSwitchMode]);

  const handleVerifyInSource = useCallback(
    (keyword: string) => {
      if (onVerifyInSource) {
        onVerifyInSource(keyword);
        return;
      }
      onSwitchMode("source");
    },
    [onSwitchMode, onVerifyInSource]
  );

  // Persistent Split-Screen AI Tutor Sidebar state (lazy-loaded on demand)
  const [tutorOpen, setTutorOpen] = useState(false);
  const [pendingTutorPrompt, setPendingTutorPrompt] = useState<{
    id: number;
    text: string;
  } | null>(null);

  const activeModuleId = activeModule?.id ?? null;

  // Live Cognitive Next-Step Engine: refreshes on module/mode change & live learning events
  useEffect(() => {
    if (!activeModuleId || !activeMode) return;
    let active = true;
    const refreshNext = () => {
      void computeSmartModuleNextAction(activeModuleId, activeMode)
        .then((res) => {
          if (active) setSmartNext(res);
        })
        .catch(() => {});
    };
    refreshNext();
    const onLearningUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ moduleId?: string }>).detail;
      if (!detail?.moduleId || detail.moduleId === activeModuleId) {
        refreshNext();
      }
    };
    window.addEventListener(LEARNING_UPDATED_EVENT, onLearningUpdated);
    return () => {
      active = false;
      window.removeEventListener(LEARNING_UPDATED_EVENT, onLearningUpdated);
    };
  }, [activeModuleId, activeMode, dbSnapshot.studyLogs, dbSnapshot.nodes, dbSnapshot.flashcards]);

  useEffect(() => {
    onTutorOpenChange?.(tutorOpen && !appearance.zenMode);
    return () => onTutorOpenChange?.(false);
  }, [tutorOpen, appearance.zenMode, onTutorOpenChange]);

  useEffect(() => {
    if (!openTutorSignal) return;
    const id = window.requestAnimationFrame(() => {
      setTutorOpen(true);
    });
    return () => window.cancelAnimationFrame(id);
  }, [openTutorSignal]);

  useEffect(() => {
    let wasDesktopWide =
      typeof window !== "undefined" && window.innerWidth >= 1280;
    const onResize = () => {
      const nowWide = window.innerWidth >= 1280;
      if (wasDesktopWide && !nowWide) {
        setTutorOpen(false);
      }
      wasDesktopWide = nowWide;
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!moreModesOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        moreMenuRef.current &&
        !moreMenuRef.current.contains(e.target as Node)
      ) {
        setMoreModesOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreModesOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [moreModesOpen]);

  const handleToggleTutor = () => {
    playTick();
    setTutorOpen((prev) => !prev);
  };

  const handleCloseTutor = () => {
    setTutorOpen(false);
  };

  const handleAskTutor = useCallback((prompt: string) => {
    setTutorOpen(true);
    setPendingTutorPrompt({ id: Date.now(), text: prompt });
  }, []);

  useEffect(() => {
    if (!activeModuleId || !summaryOpen) return;
    let active = true;
    db.nodes
      .where("moduleId")
      .equals(activeModuleId)
      .toArray()
      .then((rows) => {
        if (active) setModuleNodes(rows);
      })
      .catch(() => {
        if (active) setModuleNodes([]);
      });
    return () => {
      active = false;
    };
  }, [activeModuleId, summaryOpen, dbSnapshot.nodes]);

  if (!activeMode) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-6 py-16 text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)]">
          <SlidersHorizontal className="h-5 w-5 text-[var(--highlight)]" />
        </div>
        <h1 className="text-lg font-bold text-[var(--text-primary)]">
          Semua Mode Belajar Dinonaktifkan
        </h1>
        <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
          Aktifkan minimal satu mode belajar di Pengaturan → Lanjutan untuk mulai.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => onOpenSettings("advanced")}
            className="btn-primary text-xs"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Buka Pengaturan</span>
          </button>
          <button
            type="button"
            onClick={onOpenUploadHub}
            className="btn-secondary text-xs"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>Ke Materi</span>
          </button>
        </div>
      </div>
    );
  }

  const meta = isStudyToolTab(activeMode)
    ? STUDY_TOOL_MAP[activeMode]
    : LEARNING_MODE_MAP[activeMode];

  const isBossActive = activeMode === "quiz" && initialQuizPracticeMode === "boss";
  const activeExtraTab = EXTRA_STUDY_TABS.find((t) => t.id === activeMode) ?? null;

  // Live Cognitive Next-Step Action (data-driven from BKT, FSRS due cards & misconceptions)
  const nextStructuredStep: {
    label: string;
    title: string;
    action: () => void;
  } | null = smartNext
    ? {
        label: smartNext.shortLabel,
        title: `${smartNext.eyebrow}: ${smartNext.description}`,
        action: () => {
          if (smartNext.target === "boss" && onStartBossFight) {
            onStartBossFight();
            return;
          }
          if (smartNext.focusNodeId && smartNext.target === "recall") {
            onPracticeNode(smartNext.focusNodeId);
            return;
          }
          onSwitchMode(smartNext.target === "boss" ? "quiz" : smartNext.target);
        },
      }
    : activeMode === "graph"
      ? { label: "Catatan", title: "Lanjut ke Catatan", action: () => onSwitchMode("notes") }
      : activeMode === "notes"
        ? { label: "Flashcard", title: "Lanjut ke Flashcard", action: () => onSwitchMode("recall") }
        : activeMode === "recall"
          ? { label: "Kuis", title: "Lanjut ke Kuis", action: () => onSwitchMode("quiz") }
          : activeMode === "quiz" && !isBossActive && onStartBossFight
            ? { label: "Boss", title: "Lanjut ke Boss Bab", action: onStartBossFight }
            : null;

  return (
    <div className="flex w-full flex-1 items-start">
      {/* Main Content Column */}
      <div className="mx-auto flex min-w-0 w-full max-w-5xl flex-1 flex-col gap-3.5 px-4 py-3.5 sm:px-6 sm:py-4">
        <h1 className="sr-only">
          {isBossActive ? "Boss Bab" : meta.label}
          {activeModule ? ` — ${activeModule.title}` : ""}
        </h1>

        {/* Clean Free-Choice Study Navigation (Mobile: 1 scrollable mode strip + 1 clean utility row; Desktop: unified bar) */}
        {!appearance.zenMode && (
          <div className="no-print space-y-2.5">
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              {/* Free-Choice Core Mode Tabs (single clean row, zero awkward wrapping) */}
              <nav
                aria-label="Tab Fitur Belajar"
                data-testid="belajar-horizontal-tabs"
                className="tab-tray albet-no-scrollbar w-full flex-nowrap md:w-auto"
              >
                {(
                  [
                    { id: "graph" as const, label: "Peta" },
                    { id: "notes" as const, label: "Catatan" },
                    { id: "recall" as const, label: "Flashcard" },
                    { id: "quiz" as const, label: "Kuis" },
                  ] as const
                ).map((tab) => {
                  const isActive =
                    tab.id === "quiz"
                      ? activeMode === "quiz" && !isBossActive
                      : activeMode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      aria-current={isActive ? "page" : undefined}
                      data-testid={`belajar-tab-${tab.id}`}
                      onClick={() => onSwitchMode(tab.id)}
                      className="tab-item shrink-0 px-2.5 sm:px-3"
                    >
                      <ModeIcon mode={tab.id} className="h-3.5 w-3.5 shrink-0" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}

                <button
                  type="button"
                  aria-current={isBossActive ? "page" : undefined}
                  data-testid="belajar-tab-boss"
                  onClick={() => {
                    playTick();
                    if (onStartBossFight) {
                      onStartBossFight();
                    } else {
                      onSwitchMode("quiz");
                    }
                  }}
                  className={`tab-item shrink-0 px-2.5 sm:px-3 ${
                    isBossActive
                      ? "!border-[var(--status-danger)] !bg-[var(--status-danger-soft)] !text-[var(--status-danger)]"
                      : "!text-[var(--status-danger)]"
                  }`}
                >
                  <Swords className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Boss</span>
                </button>
              </nav>

              {/* Secondary Tools Row: Lainnya + Ringkasan + Tutor AI */}
              <div className="flex items-center justify-between gap-1.5 md:justify-end">
                {/* Progressive Disclosure Dropdown for Extra Practice Modes (Podcast, Blurting, Feynman, Mode H-1) */}
                <div ref={moreMenuRef} className="relative shrink-0">
                  <button
                    type="button"
                    data-testid="belajar-more-modes-btn"
                    aria-expanded={moreModesOpen}
                    aria-haspopup="menu"
                    onClick={() => {
                      playTick();
                      setMoreModesOpen((v) => !v);
                    }}
                    className={`inline-flex min-h-[42px] sm:min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors ${
                      activeExtraTab
                        ? "border-[var(--accent-bg)] bg-[var(--accent-soft)] font-semibold text-[var(--text-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {activeExtraTab ? (
                      <>
                        <ModeIcon
                          mode={activeExtraTab.id}
                          className="h-3.5 w-3.5 shrink-0 text-[var(--highlight)]"
                        />
                        <span>{activeExtraTab.label}</span>
                      </>
                    ) : (
                      <span>Lainnya</span>
                    )}
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${
                        moreModesOpen ? "rotate-180" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  {moreModesOpen && (
                    <div
                      role="menu"
                      data-testid="belajar-extra-modes-strip"
                      className="bento-card absolute left-0 md:left-auto md:right-0 top-[calc(100%+6px)] z-50 w-60 max-w-[calc(100vw-2rem)] space-y-1 p-1.5 shadow-2xl"
                    >
                      {EXTRA_STUDY_TABS.map((item) => {
                        const active = activeMode === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            role="menuitem"
                            aria-current={active ? "page" : undefined}
                            data-testid={`belajar-extra-${item.id}`}
                            onClick={() => {
                              playTick();
                              setMoreModesOpen(false);
                              onSwitchMode(item.id);
                            }}
                            className={`flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                              active
                                ? "bg-[var(--accent-soft)] text-[var(--text-primary)]"
                                : "text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-elevated)] text-[var(--highlight)]">
                              <ModeIcon mode={item.id} className="h-3.5 w-3.5" />
                            </span>
                            <span className="min-w-0">
                              <span className="block text-xs font-semibold text-[var(--text-primary)]">
                                {item.label}
                              </span>
                              <span className="block text-[11px] leading-snug text-[var(--text-muted)]">
                                {item.desc}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {activeModule && (
                    <button
                      type="button"
                      onClick={() => {
                        playTick();
                        setSummaryOpen((prev) => !prev);
                      }}
                      aria-label="Tampilkan atau sembunyikan ringkasan modul"
                      aria-expanded={summaryOpen}
                      title="Ringkasan modul"
                      className={`inline-flex min-h-[42px] sm:min-h-[38px] items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 text-xs font-medium transition-colors ${
                        summaryOpen
                          ? "border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--highlight)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="hidden sm:inline">Ringkasan</span>
                      {summaryOpen ? (
                        <ChevronUp className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3 w-3" aria-hidden="true" />
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="tutor-sidebar-toggle"
                    onClick={handleToggleTutor}
                    aria-pressed={tutorOpen}
                    className={`inline-flex min-h-[42px] sm:min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                      tutorOpen
                        ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tutor AI</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Expandable Module Summary Panel (only when opened) */}
            {summaryOpen && activeModule && (
              <div className="bento-card p-4 space-y-3">
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {activeModule.summary}
                </p>

                {moduleNodes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 border-t border-[var(--border-subtle)] pt-3">
                    {moduleNodes.map((node) => {
                      const pct = Math.round(node.masteryScore * 100);
                      const dotColor = node.hasMisconception
                        ? "var(--status-danger)"
                        : node.masteryScore >= cognitive.bktThreshold
                        ? "var(--status-ok)"
                        : "var(--highlight)";
                      return (
                        <button
                          key={node.id}
                          type="button"
                          onClick={() => onPracticeNode(node.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
                        >
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: dotColor }}
                          />
                          <span className="max-w-[180px] truncate">
                            {node.title}
                          </span>
                          <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                            {pct}%
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Compact Readiness Strip + Guided Next Step */}
            {activeModule && (
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <ModuleReadinessBar
                    activeModule={activeModule}
                    refreshSignal={
                      dbSnapshot.studyLogs +
                      dbSnapshot.nodes +
                      dbSnapshot.flashcards +
                      dbSnapshot.quizzes
                    }
                    onJumpToGuidedNode={handleJumpToGuidedNode}
                    onPracticeNode={onPracticeNode}
                    onOpenFlashcards={() => onSwitchMode("recall")}
                    onOpenQuiz={() => onSwitchMode("quiz")}
                    onAskTutor={handleAskTutor}
                    onDataUpdated={onDataUpdated}
                  />
                </div>
                {nextStructuredStep && (
                  <button
                    type="button"
                    data-testid="belajar-next-step-btn"
                    onClick={() => {
                      playTick();
                      nextStructuredStep.action();
                    }}
                    title={nextStructuredStep.title}
                    className="inline-flex min-h-[36px] sm:min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 sm:px-3 text-[11px] sm:text-xs font-semibold text-[var(--highlight)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-elevated)]"
                  >
                    <span className="hidden sm:inline">Lanjut:</span>
                    <span className="max-w-[104px] sm:max-w-none truncate">{nextStructuredStep.label}</span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Active Study Views (Code-Split per Mode) */}
        {activeModule || (activeMode === "recall" && allModulesRecall) ? (
          <>
            {activeMode === "notes" && activeModule && (
              <NotesTab
                activeModule={activeModule}
                onAskTutor={handleAskTutor}
                onStartQuickQuiz={handleStartQuickQuiz5}
                onDataUpdated={onDataUpdated}
              />
            )}

            {activeMode === "podcast" && activeModule && (
              <PodcastMode
                activeModule={activeModule}
                onSwitchMode={onSwitchMode}
                onStartBossFight={onStartBossFight}
                onDataUpdated={onDataUpdated}
              />
            )}

            {activeMode === "blurting" && activeModule && (
              <BlurtingMode
                activeModule={activeModule}
                focusNodeId={focusNodeId}
                onPracticeNode={onPracticeNode}
                onSwitchMode={onSwitchMode}
                onStartBossFight={onStartBossFight}
                onAskTutor={handleAskTutor}
                onDataUpdated={onDataUpdated}
              />
            )}

            {activeMode === "graph" && activeModule && (
              <KnowledgeGraph
                activeModule={activeModule}
                initialGuidedNodeId={guidedJumpNodeId}
                onPracticeNode={onPracticeNode}
                onStartBossFight={onStartBossFight}
                onAskTutor={handleAskTutor}
                onActiveNodeChange={setActiveNodeTitle}
                onDataUpdated={onDataUpdated}
              />
            )}

            {activeMode === "recall" && (
              <ActiveRecall
                activeModule={activeModule}
                allModulesMode={allModulesRecall}
                backlogBatchLimit={backlogBatchLimit}
                focusNodeId={focusNodeId}
                onClearFocusNode={onClearFocusNode}
                onExitAllModulesMode={onExitAllModulesRecall}
                onOpenGraph={() => onSwitchMode("graph")}
                onStartQuickQuiz={handleStartQuickQuiz5}
                onStartBossFight={onStartBossFight}
                onAskTutor={handleAskTutor}
                onActiveNodeChange={setActiveNodeTitle}
                onVerifyInSource={handleVerifyInSource}
                onDataUpdated={onDataUpdated}
              />
            )}

            {activeMode === "quiz" && activeModule && (
              <InterleavedQuiz
                activeModule={activeModule}
                initialPracticeMode={initialQuizPracticeMode}
                onOpenFlashcards={() => onSwitchMode("recall")}
                onAskTutor={handleAskTutor}
                onActiveNodeChange={setActiveNodeTitle}
                onVerifyInSource={handleVerifyInSource}
                onDataUpdated={onDataUpdated}
              />
            )}

            {activeMode === "feynman" && activeModule && (
              <FeynmanTutor
                activeModule={activeModule}
                focusNodeId={focusNodeId}
                onPracticeNode={onPracticeNode}
                onSwitchMode={onSwitchMode}
                onStartBossFight={onStartBossFight}
                onAskTutor={handleAskTutor}
                onDataUpdated={onDataUpdated}
              />
            )}

            {activeMode === "cram" && activeModule && (
              <CramMode
                activeModule={activeModule}
                onSwitchMode={onSwitchMode}
                onStartBossFight={onStartBossFight}
                onAskTutor={handleAskTutor}
                onDataUpdated={onDataUpdated}
              />
            )}
          </>
        ) : (
          /* Clean Empty Module State */
          <section className="bento-card mx-auto my-8 flex w-full max-w-lg flex-col items-center p-8 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--highlight)]">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-base font-bold text-[var(--text-primary)]">
              Belum ada materi aktif
            </h2>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Unggah materi atau muat Modul Demo di tab Materi untuk mulai belajar.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onOpenUploadHub}
                className="btn-primary px-4 text-xs"
              >
                <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Buka Materi</span>
              </button>
              <button
                type="button"
                onClick={onGoHome}
                className="btn-secondary px-4 text-xs"
              >
                <span>Ke Beranda</span>
              </button>
            </div>
          </section>
        )}
      </div>

      {/* Persistent Split-Screen AI Tutor Sidebar (mounted lazily only when opened!) */}
      {tutorOpen && !appearance.zenMode && (
        <TutorChatSidebar
          open={true}
          onClose={handleCloseTutor}
          activeModule={activeModule}
          activeMode={activeMode}
          activeNodeTitle={activeNodeTitle}
          pendingPrompt={externalTutorPrompt ?? pendingTutorPrompt}
          onPendingPromptConsumed={() => {
            if (externalTutorPrompt) {
              onExternalTutorPromptConsumed?.();
            } else {
              setPendingTutorPrompt(null);
            }
          }}
          onVerifyInSource={handleVerifyInSource}
          onDataUpdated={onDataUpdated}
        />
      )}
    </div>
  );
}
