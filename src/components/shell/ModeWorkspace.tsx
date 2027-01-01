"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  FileUp,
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
  const [moduleNodes, setModuleNodes] = useState<ConceptNode[]>([]);
  const [sourceVerifyQuery, setSourceVerifyQuery] = useState<string>("");
  const [activeNodeTitle, setActiveNodeTitle] = useState<string | null>(null);
  const [guidedJumpNodeId, setGuidedJumpNodeId] = useState<string | null>(null);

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

  // Persistent Split-Screen AI Tutor Sidebar state (opened on demand via Tutor AI button)
  const [tutorOpen, setTutorOpen] = useState(false);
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

  const handleToggleTutor = () => {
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

  // Structured next-step flow: Peta -> Catatan -> Flashcard -> Kuis -> Boss
  const nextStructuredStep: {
    label: string;
    action: () => void;
  } | null =
    activeMode === "graph"
      ? { label: "Lanjut: Catatan", action: () => onSwitchMode("notes") }
      : activeMode === "notes"
        ? { label: "Lanjut: Flashcard", action: () => onSwitchMode("recall") }
        : activeMode === "recall"
          ? { label: "Lanjut: Kuis", action: () => onSwitchMode("quiz") }
          : activeMode === "quiz" && !isBossActive && onStartBossFight
            ? { label: "Tantang Boss", action: onStartBossFight }
            : null;

  return (
    <div className="flex w-full flex-1 items-start">
      {/* Main Content Column */}
      <div className="mx-auto flex min-w-0 w-full max-w-5xl flex-1 flex-col gap-3 px-4 py-3 sm:px-6 sm:py-4">
        {/* Clean Full-Visibility Study Mode Bar (strict single-row horizontal scroll on narrow/tablet, full clean row on desktop) */}
        {!appearance.zenMode && (
          <div className="no-print space-y-2">
            {/* Row 1: Structured Core Flow (1.Peta · 2.Catatan · 3.Flashcard · 4.Kuis · 5.Boss) */}
            <div className="flex items-center justify-between gap-2">
              <nav
                aria-label="Tab Alur Belajar"
                data-testid="belajar-horizontal-tabs"
                className="tab-tray albet-no-scrollbar w-full flex-nowrap lg:w-auto"
              >
                {(
                  [
                    { id: "graph" as const, step: "1", label: "Peta" },
                    { id: "notes" as const, step: "2", label: "Catatan" },
                    { id: "recall" as const, step: "3", label: "Flashcard" },
                    { id: "quiz" as const, step: "4", label: "Kuis" },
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
                      <span
                        className={`hidden sm:inline-flex h-4 w-4 items-center justify-center rounded-full font-mono text-[10px] font-bold ${
                          isActive
                            ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                            : "bg-[var(--surface-bg)] text-[var(--text-muted)]"
                        }`}
                      >
                        {tab.step}
                      </span>
                      <ModeIcon mode={tab.id} className="h-3.5 w-3.5 shrink-0" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}

                {/* Step 5: Boss Tab */}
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

              {/* Desktop Right Contextual Actions (hidden below lg so tab tray stays strictly single-row!) */}
              <div className="hidden lg:flex shrink-0 items-center gap-1.5">
                {activeModule && (
                  <button
                    type="button"
                    onClick={() => setSummaryOpen((prev) => !prev)}
                    aria-label="Tampilkan atau sembunyikan ringkasan modul"
                    aria-expanded={summaryOpen}
                    title="Ringkasan modul"
                    className={`btn-secondary min-h-[38px] px-3 text-xs ${
                      summaryOpen
                        ? "border-[var(--border-strong)] text-[var(--highlight)]"
                        : ""
                    }`}
                  >
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Ringkasan</span>
                    {summaryOpen ? (
                      <ChevronUp className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3 w-3" aria-hidden="true" />
                    )}
                  </button>
                )}
                <TutorToggleButton open={tutorOpen} onClick={handleToggleTutor} />
              </div>
            </div>

            {/* Row 2: Visible Practice Modes Strip (strictly single-row horizontal strip at every viewport) */}
            <div className="flex items-center justify-between gap-2">
              <div
                role="navigation"
                aria-label="Mode Latihan Tambahan"
                data-testid="belajar-extra-modes-strip"
                className="albet-no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto"
              >
                <span className="hidden sm:inline shrink-0 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mr-0.5">
                  Latihan:
                </span>
                {EXTRA_STUDY_TABS.map((item) => {
                  const active = activeMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={active ? "page" : undefined}
                      data-testid={`belajar-extra-${item.id}`}
                      onClick={() => {
                        playTick();
                        onSwitchMode(item.id);
                      }}
                      className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-medium transition-colors ${
                        active
                          ? "border-[var(--accent-bg)] bg-[var(--accent-soft)] font-semibold text-[var(--text-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <ModeIcon mode={item.id} className="h-3.5 w-3.5 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {nextStructuredStep && activeModule && (
                <button
                  type="button"
                  data-testid="belajar-next-step-btn"
                  onClick={() => {
                    playTick();
                    nextStructuredStep.action();
                  }}
                  className="hidden lg:inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-1 text-xs font-semibold text-[var(--highlight)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)]"
                >
                  <span>{nextStructuredStep.label}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Clean Compact Stage Header (on mobile, Ringkasan + Tutor AI sit inline beside title to save vertical space!) */}
        {!appearance.zenMode && (
          <div className="no-print space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <h1 className="truncate text-lg font-bold tracking-tight text-[var(--text-primary)] sm:text-xl">
                  {isBossActive ? "Boss Bab" : meta.label}
                </h1>
                {activeModule && (
                  <span className="hidden md:inline truncate max-w-[240px] font-mono text-[11px] text-[var(--text-muted)]">
                    · {activeModule.title}
                  </span>
                )}
              </div>
              <div className="flex lg:hidden shrink-0 items-center gap-1.5">
                {activeModule && (
                  <button
                    type="button"
                    onClick={() => setSummaryOpen((prev) => !prev)}
                    aria-label="Tampilkan atau sembunyikan ringkasan modul"
                    aria-expanded={summaryOpen}
                    title="Ringkasan modul"
                    className={`btn-secondary min-h-[34px] px-2.5 text-xs ${
                      summaryOpen
                        ? "border-[var(--border-strong)] text-[var(--highlight)]"
                        : ""
                    }`}
                  >
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Ringkasan</span>
                  </button>
                )}
                <TutorToggleButton open={tutorOpen} onClick={handleToggleTutor} />
              </div>
            </div>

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
          <section className="bento-card mx-auto my-8 flex w-full max-w-lg flex-col items-center p-8 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--highlight)]">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-base font-bold text-[var(--text-primary)]">
              Belum ada materi aktif
            </h2>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Unggah materi atau muat Modul Demo di tab Materi.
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
