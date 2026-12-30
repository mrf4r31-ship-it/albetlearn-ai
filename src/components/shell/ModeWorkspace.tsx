"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  FileUp,
  MoreHorizontal,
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
import { KnowledgeGraph } from "@/components/modes/KnowledgeGraph";
import { ActiveRecall } from "@/components/modes/ActiveRecall";
import { InterleavedQuiz } from "@/components/modes/InterleavedQuiz";
import { FeynmanTutor } from "@/components/modes/FeynmanTutor";
import { CramMode } from "@/components/modes/CramMode";
import { NotesTab } from "@/components/modes/NotesTab";
import { SourceTab } from "@/components/modes/SourceTab";
import { QuickCaptureTab } from "@/components/modes/QuickCaptureTab";
import { PodcastMode } from "@/components/modes/PodcastMode";
import { BlurtingMode } from "@/components/modes/BlurtingMode";
import {
  TutorChatSidebar,
  TutorToggleButton,
} from "@/components/common/TutorChatSidebar";
import { ModuleReadinessBar } from "@/components/common/ModuleReadinessBar";
import { useSettingsStore } from "@/store/useSettingsStore";
import { playTick } from "@/lib/audio/soundEngine";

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

const EXTRA_STUDY_TABS: { id: WorkspaceTabId; label: string }[] = [
  { id: "podcast", label: "Podcast" },
  { id: "blurting", label: "Blurting" },
  { id: "feynman", label: "Feynman" },
  { id: "cram", label: "Mode H-1" },
];

export function ModeWorkspace({
  activeMode,
  activeModule,
  allModulesRecall = false,
  backlogBatchLimit = null,
  openTutorSignal = 0,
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
  const [moreTabsOpen, setMoreTabsOpen] = useState(false);
  const [moduleNodes, setModuleNodes] = useState<ConceptNode[]>([]);
  const [sourceVerifyQuery, setSourceVerifyQuery] = useState<string>("");
  const [activeNodeTitle, setActiveNodeTitle] = useState<string | null>(null);
  const [guidedJumpNodeId, setGuidedJumpNodeId] = useState<string | null>(null);
  const moreDropdownRef = useRef<HTMLDivElement>(null);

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
      setSourceVerifyQuery(keyword);
      onSwitchMode("source");
    },
    [onSwitchMode, onVerifyInSource]
  );

  // Close `Lainnya ▾` dropdown on outside click / Escape
  useEffect(() => {
    if (!moreTabsOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        moreDropdownRef.current &&
        !moreDropdownRef.current.contains(e.target as Node)
      ) {
        setMoreTabsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreTabsOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [moreTabsOpen]);

  // Persistent Split-Screen AI Tutor Sidebar state
  const [tutorOpen, setTutorOpen] = useState(false);
  const [userClosedTutor, setUserClosedTutor] = useState(false);
  const [pendingTutorPrompt, setPendingTutorPrompt] = useState<{
    id: number;
    text: string;
  } | null>(null);

  const activeModuleId = activeModule?.id ?? null;

  useEffect(() => {
    onTutorOpenChange?.(tutorOpen && !appearance.zenMode);
    return () => onTutorOpenChange?.(false);
  }, [tutorOpen, appearance.zenMode, onTutorOpenChange]);

  useEffect(() => {
    if (!openTutorSignal) return;
    const id = window.requestAnimationFrame(() => {
      setTutorOpen(true);
      setUserClosedTutor(false);
    });
    return () => window.cancelAnimationFrame(id);
  }, [openTutorSignal]);

  // Auto-open Tutor AI sidebar on wide desktop (xl >= 1280px) for Catatan
  useEffect(() => {
    if (!activeMode || userClosedTutor) return;
    const isDesktopWide =
      typeof window !== "undefined" && window.innerWidth >= 1280;
    if (isDesktopWide && activeMode === "notes") {
      const id = window.requestAnimationFrame(() => {
        setTutorOpen(true);
      });
      return () => window.cancelAnimationFrame(id);
    }
  }, [activeMode, userClosedTutor]);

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

  const handleToggleTutor = () => {
    setTutorOpen((prev) => {
      const next = !prev;
      if (!next) setUserClosedTutor(true);
      else setUserClosedTutor(false);
      return next;
    });
  };

  const handleCloseTutor = () => {
    setTutorOpen(false);
    setUserClosedTutor(true);
  };

  const handleAskTutor = useCallback((prompt: string) => {
    setTutorOpen(true);
    setUserClosedTutor(false);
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
            className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-bold text-white hover:bg-[#1D4ED8]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Buka Pengaturan</span>
          </button>
          <button
            type="button"
            onClick={onOpenUploadHub}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)]"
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
  const activeExtraTab = EXTRA_STUDY_TABS.find((t) => t.id === activeMode);

  return (
    <div className="flex w-full flex-1 items-start">
      {/* Main Content Column */}
      <div className="mx-auto flex min-w-0 w-full max-w-5xl flex-1 flex-col gap-5 px-4 py-4 sm:px-6 sm:py-5">
        {/* Game Stage Ribbon inside Belajar: Peta · Catatan · Flashcard · Kuis · Boss · Lainnya ▾ */}
        {!appearance.zenMode && (
          <div className="no-print flex flex-wrap items-center justify-between gap-2">
            <nav
              aria-label="Tab Alur Belajar"
              data-testid="belajar-horizontal-tabs"
              className="game-tab-tray flex min-w-0 flex-wrap items-center gap-1 rounded-2xl p-1"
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
                    data-testid={`belajar-tab-${tab.id}`}
                    onClick={() => onSwitchMode(tab.id)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all ${
                      isActive
                        ? "game-tab-active"
                        : "text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <ModeIcon mode={tab.id} className="h-3.5 w-3.5 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}

              {/* Boss Tab */}
              <button
                type="button"
                data-testid="belajar-tab-boss"
                onClick={() => {
                  playTick();
                  if (onStartBossFight) {
                    onStartBossFight();
                  } else {
                    onSwitchMode("quiz");
                  }
                }}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all ${
                  isBossActive
                    ? "game-btn-amber border-amber-300/60 shadow-sm"
                    : "text-amber-300/90 hover:bg-amber-500/12 hover:text-amber-200"
                }`}
              >
                <Swords className="h-3.5 w-3.5 shrink-0" />
                <span>Boss</span>
              </button>

              {/* Dropdown Lainnya ▾ (Podcast, Blurting, Feynman, Mode H-1) */}
              <div ref={moreDropdownRef} className="relative">
                <button
                  type="button"
                  data-testid="belajar-tab-more"
                  aria-expanded={moreTabsOpen}
                  onClick={() => {
                    playTick();
                    setMoreTabsOpen((v) => !v);
                  }}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold transition-all ${
                    activeExtraTab
                      ? "game-tab-active"
                      : "text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {activeExtraTab ? (
                    <>
                      <ModeIcon
                        mode={activeExtraTab.id}
                        className="h-3.5 w-3.5 shrink-0"
                      />
                      <span>{activeExtraTab.label}</span>
                    </>
                  ) : (
                    <>
                      <MoreHorizontal className="h-3.5 w-3.5 shrink-0" />
                      <span>Lainnya</span>
                    </>
                  )}
                  <ChevronDown className="h-3 w-3 opacity-80" />
                </button>

                {moreTabsOpen && (
                  <div
                    data-testid="belajar-tab-more-menu"
                    className="game-hud-panel absolute left-0 top-11 z-40 w-44 space-y-0.5 rounded-2xl p-1.5 shadow-2xl"
                  >
                    {EXTRA_STUDY_TABS.map((item) => {
                      const active = activeMode === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          data-testid={`belajar-extra-${item.id}`}
                          onClick={() => {
                            setMoreTabsOpen(false);
                            onSwitchMode(item.id);
                          }}
                          className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-bold transition-all ${
                            active
                              ? "game-tab-active"
                              : "text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          <ModeIcon mode={item.id} className="h-3.5 w-3.5 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </nav>

            {/* Right Clean Contextual HUD Actions */}
            <div className="flex shrink-0 items-center gap-1.5">
              {activeModule && (
                <button
                  type="button"
                  onClick={() => setSummaryOpen((prev) => !prev)}
                  aria-expanded={summaryOpen}
                  className={`game-hud-pill inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-bold transition-colors ${
                    summaryOpen
                      ? "border-[#38BDF8]/60 text-[#38BDF8]"
                      : "text-[var(--text-secondary)] hover:border-[#38BDF8]/40 hover:text-[var(--text-primary)]"
                  }`}
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Ringkasan</span>
                  {summaryOpen ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </button>
              )}
              <TutorToggleButton open={tutorOpen} onClick={handleToggleTutor} />
            </div>
          </div>
        )}

        {/* Clean 1-Line Stage Header + Collapsible Summary Drawer */}
        {!appearance.zenMode && (
          <div className="no-print space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-2 w-2 rounded-full bg-[#38BDF8] shadow-[0_0_8px_#38BDF8]" />
                  <h1 className="text-lg font-extrabold tracking-tight text-[var(--text-primary)] sm:text-xl">
                    {isBossActive ? "Boss Bab" : meta.label}
                  </h1>
                </div>
                <p className="mt-0.5 text-xs sm:text-sm text-[var(--text-secondary)] line-clamp-1">
                  {meta.tagline}
                </p>
              </div>
              {activeModule && (
                <span className="game-hud-pill truncate max-w-[240px] rounded-xl px-3 py-1 font-mono text-[11px] font-semibold text-[var(--text-secondary)]">
                  {activeModule.title}
                </span>
              )}
            </div>

            {summaryOpen && activeModule && (
              <div className="game-hud-panel rounded-2xl p-4 space-y-3">
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {activeModule.summary}
                </p>

                {moduleNodes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 border-t border-[var(--divider-subtle)] pt-3">
                    {moduleNodes.map((node) => {
                      const pct = Math.round(node.masteryScore * 100);
                      const dotColor = node.hasMisconception
                        ? "#ef4444"
                        : node.masteryScore >= cognitive.bktThreshold
                        ? "#22c55e"
                        : "#38bdf8";
                      return (
                        <button
                          key={node.id}
                          type="button"
                          onClick={() => onPracticeNode(node.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[#38BDF8]/60"
                        >
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: dotColor }}
                          />
                          <span className="max-w-[180px] truncate">
                            {node.title}
                          </span>
                          <span className="font-mono text-[10px] text-[var(--text-muted)]">
                            {pct}%
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeModule && (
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
            )}
          </div>
        )}

        {/* Active Study Views */}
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

            {activeMode === "source" && activeModule && (
              <SourceTab
                key={`${activeModule.id}__${sourceVerifyQuery}`}
                activeModule={activeModule}
                initialQuery={sourceVerifyQuery}
                onAskTutor={handleAskTutor}
                onDataUpdated={onDataUpdated}
              />
            )}

            {activeMode === "capture" && activeModule && (
              <QuickCaptureTab
                activeModule={activeModule}
                onAskTutor={handleAskTutor}
                onDataUpdated={onDataUpdated}
              />
            )}

            {activeMode === "podcast" && activeModule && (
              <PodcastMode
                activeModule={activeModule}
                onDataUpdated={onDataUpdated}
              />
            )}

            {activeMode === "blurting" && activeModule && (
              <BlurtingMode
                activeModule={activeModule}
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
                onAskTutor={handleAskTutor}
                onDataUpdated={onDataUpdated}
              />
            )}

            {activeMode === "cram" && activeModule && (
              <CramMode
                activeModule={activeModule}
                onAskTutor={handleAskTutor}
                onDataUpdated={onDataUpdated}
              />
            )}
          </>
        ) : (
          /* Clean Empty Module State */
          <section className="mx-auto my-8 flex w-full max-w-lg flex-col items-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-8 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2563EB]/15 text-[#38BDF8]">
              <Sparkles className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-base font-bold text-[var(--text-primary)]">
              Belum ada materi untuk dipelajari
            </h2>
            <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
              Unggah PDF, PPTX, link YouTube, atau muat Modul Demo di tab{" "}
              <strong>Materi</strong> untuk mulai belajar.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onOpenUploadHub}
                className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#1D4ED8]"
              >
                <FileUp className="h-3.5 w-3.5" />
                <span>Buka Materi</span>
              </button>
              <button
                type="button"
                onClick={onGoHome}
                className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-4 py-2.5 text-xs font-semibold text-[var(--text-primary)]"
              >
                <span>Kembali ke Beranda</span>
              </button>
            </div>
          </section>
        )}
      </div>

      {/* Persistent Split-Screen AI Tutor Sidebar */}
      <TutorChatSidebar
        open={tutorOpen && !appearance.zenMode}
        onClose={handleCloseTutor}
        activeModule={activeModule}
        activeMode={activeMode}
        activeNodeTitle={activeNodeTitle}
        pendingPrompt={pendingTutorPrompt}
        onPendingPromptConsumed={() => setPendingTutorPrompt(null)}
        onVerifyInSource={handleVerifyInSource}
        onDataUpdated={onDataUpdated}
      />
    </div>
  );
}
