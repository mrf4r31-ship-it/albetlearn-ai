"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import {
  AlertCircle,
  Award,
  BarChart3,
  BrainCircuit,
  ChevronDown,
  ChevronRight,
  Compass,
  FileUp,
  Flame,
  Home,
  Layers2,
  Maximize2,
  Minimize2,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from "lucide-react";
import {
  db,
  type StudyModule,
  type WorkspaceTabId,
} from "@/lib/db/dexie";
import { saveModuleOutputToDb } from "@/lib/db/modulePersistence";
import { DEMO_MODULE_OUTPUT, DEMO_SOURCE_TEXT } from "@/lib/ai/demoModule";
import {
  LEARNING_MODES,
  STUDY_TOOL_TABS,
  isStudyToolTab,
  type SettingsTabId,
} from "@/lib/modes";
import { PRESET_DEFINITIONS, useSettingsStore } from "@/store/useSettingsStore";
import { ModeIcon } from "@/components/shell/ModeIcon";
import { ModeWorkspace, type DbSnapshot } from "@/components/shell/ModeWorkspace";
import { SettingsStudio } from "@/components/settings/SettingsStudio";
import { UploadHub } from "@/components/ingest/UploadHub";
import {
  FocusHome,
  type QuickContinueTarget,
} from "@/components/home/FocusHome";
import { StudyAnalytics } from "@/components/analytics/StudyAnalytics";
import { AuthProvider, useAuth } from "@/components/auth/AuthProvider";
import { AuthModal } from "@/components/auth/AuthModal";
import { AccountMenu } from "@/components/auth/AccountMenu";
import { QuickOnboardingModal } from "@/components/onboarding/QuickOnboardingModal";
import { LandingShowcase } from "@/components/landing/LandingShowcase";
import { XpToast } from "@/components/common/XpToast";
import { PomodoroPill } from "@/components/common/PomodoroPill";
import {
  ensureAudioUnlockListeners,
  playTick,
} from "@/lib/audio/soundEngine";

const WORKSPACE_ENTERED_KEY = "albetlearn-entered-workspace-v1";

type ShellView = "landing" | "home" | "upload" | "analytics" | "mode";

interface HeaderAiStatus {
  connected: boolean;
  modeLabel: string;
  activeProvider: string;
  quotaRemaining: number;
  quotaLimit: number;
}

const INITIAL_DB_SNAPSHOT: DbSnapshot = {
  ready: false,
  modules: 0,
  nodes: 0,
  edges: 0,
  flashcards: 0,
  quizzes: 0,
  studyLogs: 0,
};

function getPlayerRankTitle(level: number): string {
  if (level >= 15) return "Grandmaster";
  if (level >= 10) return "Lore Sage";
  if (level >= 6) return "Tactician";
  if (level >= 3) return "Apprentice";
  return "Novice";
}

export function AppShell() {
  const [refreshTick, setRefreshTick] = useState(0);
  const triggerExternalRefresh = useCallback(async () => {
    setRefreshTick((t) => t + 1);
  }, []);

  return (
    <AuthProvider onCloudPulled={triggerExternalRefresh}>
      <AppShellInner externalRefreshTick={refreshTick} />
      <AuthModal />
    </AuthProvider>
  );
}

function AppShellInner({ externalRefreshTick }: { externalRefreshTick: number }) {
  const {
    activePreset,
    gamification,
    learningModes,
    extraction,
    cognitive,
    appearance,
    updateAppearance,
  } = useSettingsStore();
  const { user, notifyLocalChange, authNotice, clearAuthNotice } = useAuth();
  const [aiStatus, setAiStatus] = useState<HeaderAiStatus | null>(null);

  const [activeView, setActiveView] = useState<ShellView>("landing");
  const [selectedMode, setSelectedMode] = useState<WorkspaceTabId>("graph");
  const [studioOpen, setStudioOpen] = useState(false);
  const [mobileStudioOpen, setMobileStudioOpen] = useState(false);
  const [quizLaunchPreset, setQuizLaunchPreset] = useState<
    "standard" | "boss" | "blitz" | "revenge"
  >("standard");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTabId>("modes");

  const [dbSnapshot, setDbSnapshot] = useState<DbSnapshot>(INITIAL_DB_SNAPSHOT);
  const [modules, setModules] = useState<StudyModule[]>([]);
  const [activeModuleId, setActiveModuleId] = useState<string | null>(null);
  const [focusNodeId, setFocusNodeId] = useState<string | null>(null);
  const [allModulesRecall, setAllModulesRecall] = useState(false);

  // Rehydrate Zustand persisted settings safely on client mount & unlock Web Audio on first click
  useEffect(() => {
    void useSettingsStore.persist.rehydrate();
    ensureAudioUnlockListeners();
  }, []);

  // Global keyboard shortcut 'Z' to toggle Zen / Focus Mode (safe outside text inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.toLowerCase() !== "z") return;
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (activeView === "landing" || settingsOpen) return;
      e.preventDefault();
      playTick();
      const currentZen = useSettingsStore.getState().appearance.zenMode;
      updateAppearance({ zenMode: !currentZen });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeView, settingsOpen, updateAppearance]);

  // Restore workspace view for returning users unless explicitly visiting a landing anchor (#fitur, etc.)
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      try {
        const hash = window.location.hash;
        const isLandingAnchor =
          hash === "#fitur" ||
          hash === "#format" ||
          hash === "#cara-kerja" ||
          hash === "#faq";
        if (isLandingAnchor) {
          setActiveView("landing");
          return;
        }
        const entered = window.localStorage.getItem(WORKSPACE_ENTERED_KEY);
        if (entered === "1") {
          setActiveView("home");
        }
      } catch {
        // Ignore storage restrictions
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Auto-enter workspace after completing login from Landing
  useEffect(() => {
    if (!user) return;
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      try {
        window.localStorage.setItem(WORKSPACE_ENTERED_KEY, "1");
      } catch {
        // Ignore
      }
      setActiveView((prev) => (prev === "landing" ? "home" : prev));
    });
    return () => {
      active = false;
    };
  }, [user]);

  // Apply appearance settings (theme, textSize, reducedMotion) directly to <html>
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = appearance.theme;
    root.dataset.textSize = appearance.textSize;
    root.dataset.reducedMotion = String(appearance.reducedMotion);
  }, [appearance.theme, appearance.textSize, appearance.reducedMotion]);

  // Fetch compact AI status for top bar indicator (never exposes API keys)
  useEffect(() => {
    let active = true;
    fetch("/api/ai/status", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<HeaderAiStatus>) : null))
      .then((data) => {
        if (active && data) setAiStatus(data);
      })
      .catch(() => {
        if (active) {
          setAiStatus({
            connected: false,
            modeLabel: "Smart Engine Lokal",
            activeProvider: "smart-offline",
            quotaRemaining: user ? 40 : 10,
            quotaLimit: user ? 40 : 10,
          });
        }
      });
    return () => {
      active = false;
    };
  }, [user]);

  const readDbState = useCallback(async () => {
    await db.open();
    const [allModules, nodes, edges, flashcards, quizzes, studyLogs] =
      await Promise.all([
        db.modules.orderBy("createdAt").reverse().toArray(),
        db.nodes.count(),
        db.edges.count(),
        db.flashcards.count(),
        db.quizzes.count(),
        db.studyLogs.count(),
      ]);
    return {
      allModules,
      snapshot: {
        ready: true,
        modules: allModules.length,
        nodes,
        edges,
        flashcards,
        quizzes,
        studyLogs,
      } satisfies DbSnapshot,
    };
  }, []);

  const refreshDatabase = useCallback(
    async (preferredModuleId?: string) => {
      try {
        const { allModules, snapshot } = await readDbState();
        setModules(allModules);
        setDbSnapshot(snapshot);
        setActiveModuleId((prev) => {
          if (
            preferredModuleId &&
            allModules.some((m) => m.id === preferredModuleId)
          ) {
            return preferredModuleId;
          }
          if (prev && allModules.some((m) => m.id === prev)) {
            return prev;
          }
          return allModules[0]?.id ?? null;
        });
        notifyLocalChange();
      } catch {
        setDbSnapshot((prev) => ({ ...prev, ready: false }));
      }
    },
    [readDbState, notifyLocalChange]
  );

  useEffect(() => {
    let active = true;
    readDbState()
      .then(({ allModules, snapshot }) => {
        if (!active) return;
        setModules(allModules);
        setDbSnapshot(snapshot);
        setActiveModuleId((prev) => {
          if (prev && allModules.some((m) => m.id === prev)) return prev;
          return allModules[0]?.id ?? null;
        });
      })
      .catch(() => {
        if (!active) return;
        setDbSnapshot((prev) => ({ ...prev, ready: false }));
      });
    return () => {
      active = false;
    };
  }, [readDbState, externalRefreshTick]);

  const enabledModes = useMemo(
    () => LEARNING_MODES.filter((mode) => learningModes[mode.id]),
    [learningModes]
  );

  // If the selected learning mode was turned off in Settings Studio, fall back cleanly
  const activeMode: WorkspaceTabId | null = useMemo(() => {
    if (isStudyToolTab(selectedMode)) return selectedMode;
    if (enabledModes.length === 0) return null;
    if (learningModes[selectedMode]) return selectedMode;
    return enabledModes[0].id;
  }, [enabledModes, learningModes, selectedMode]);

  const activeModule = useMemo(
    () => modules.find((m) => m.id === activeModuleId) ?? null,
    [modules, activeModuleId]
  );

  const handleOpenSettings = (tab?: SettingsTabId) => {
    if (tab) setSettingsTab(tab);
    setSettingsOpen(true);
  };

  const handleSelectMode = (mode: WorkspaceTabId) => {
    playTick();
    setSelectedMode(mode);
    setAllModulesRecall(false);
    setMobileStudioOpen(false);
    if (mode !== "recall") setFocusNodeId(null);
    if (mode !== "quiz") setQuizLaunchPreset("standard");
    if (
      mode === "podcast" ||
      mode === "blurting" ||
      mode === "feynman" ||
      mode === "cram" ||
      mode === "source" ||
      mode === "capture"
    ) {
      setStudioOpen(true);
    }
    setActiveView("mode");
  };

  const handleSmartContinue = (
    target: QuickContinueTarget,
    moduleId?: string
  ) => {
    if (moduleId) setActiveModuleId(moduleId);
    setQuizLaunchPreset("standard");
    if (target === "recall") {
      handleStartTodaySession();
      return;
    }
    if (target === "graph" && !learningModes.graph) {
      useSettingsStore.getState().setLearningModes({ graph: true });
    }
    if (target === "quiz" && !learningModes.quiz) {
      useSettingsStore.getState().setLearningModes({ quiz: true });
    }
    handleSelectMode(target);
  };

  const handleStartBossFight = (moduleId?: string) => {
    if (moduleId) setActiveModuleId(moduleId);
    if (!learningModes.quiz) {
      useSettingsStore.getState().setLearningModes({ quiz: true });
    }
    setQuizLaunchPreset("boss");
    setSelectedMode("quiz");
    setAllModulesRecall(false);
    setActiveView("mode");
  };

  const handleStartBlitz = (moduleId?: string) => {
    if (moduleId) setActiveModuleId(moduleId);
    if (!learningModes.quiz) {
      useSettingsStore.getState().setLearningModes({ quiz: true });
    }
    setQuizLaunchPreset("blitz");
    setSelectedMode("quiz");
    setAllModulesRecall(false);
    setActiveView("mode");
  };

  const handleStartRevenge = (moduleId?: string) => {
    if (moduleId) setActiveModuleId(moduleId);
    if (!learningModes.quiz) {
      useSettingsStore.getState().setLearningModes({ quiz: true });
    }
    setQuizLaunchPreset("revenge");
    setSelectedMode("quiz");
    setAllModulesRecall(false);
    setActiveView("mode");
  };

  const handleQuickRefreshModule = (moduleId: string) => {
    setActiveModuleId(moduleId);
    setFocusNodeId(null);
    setAllModulesRecall(false);
    if (!learningModes.recall) {
      useSettingsStore.getState().setLearningModes({ recall: true });
    }
    setSelectedMode("recall");
    setActiveView("mode");
  };

  const coreNavItems = useMemo(() => {
    const items: {
      id: WorkspaceTabId;
      label: string;
      ariaLabel: string;
    }[] = [];
    if (learningModes.graph) {
      items.push({
        id: "graph",
        label: "Belajar",
        ariaLabel: "Belajar — Knowledge Graph & FIRe",
      });
    }
    items.push({
      id: "notes",
      label: "Catatan",
      ariaLabel: "Catatan",
    });
    if (learningModes.quiz) {
      items.push({
        id: "quiz",
        label: "Kuis",
        ariaLabel: "Kuis — Interleaved Quiz & Diagnosis",
      });
    }
    if (learningModes.recall) {
      items.push({
        id: "recall",
        label: "Flashcard",
        ariaLabel: "Flashcard — Active Recall FSRS",
      });
    }
    return items;
  }, [learningModes.graph, learningModes.quiz, learningModes.recall]);

  const studioNavItems = useMemo(() => {
    const items: {
      id: WorkspaceTabId;
      label: string;
      ariaLabel: string;
    }[] = [
      { id: "podcast", label: "Podcast", ariaLabel: "Podcast" },
      { id: "blurting", label: "Blurting", ariaLabel: "Blurting" },
    ];
    if (learningModes.feynman) {
      items.push({
        id: "feynman",
        label: "Esai",
        ariaLabel: "Esai — Feynman Voice & Socratic AI",
      });
    }
    if (learningModes.cram) {
      items.push({
        id: "cram",
        label: "Mode H-1",
        ariaLabel: "Mode H-1 — Fast-Recall Cram H-1",
      });
    }
    items.push(
      { id: "source", label: "Sumber", ariaLabel: "Sumber" },
      { id: "capture", label: "Tempel", ariaLabel: "Tempel" }
    );
    return items;
  }, [learningModes.cram, learningModes.feynman]);

  const handlePracticeNode = (nodeId: string) => {
    setAllModulesRecall(false);
    setFocusNodeId(nodeId);
    if (!learningModes.recall) {
      useSettingsStore.getState().setLearningModes({ recall: true });
    }
    setSelectedMode("recall");
    setActiveView("mode");
  };

  const handlePracticeRiskNode = (moduleId: string, nodeId: string) => {
    setActiveModuleId(moduleId);
    handlePracticeNode(nodeId);
  };

  const handleStartTodaySession = () => {
    setFocusNodeId(null);
    setAllModulesRecall(true);
    if (!learningModes.recall) {
      useSettingsStore.getState().setLearningModes({ recall: true });
    }
    setSelectedMode("recall");
    setActiveView("mode");
  };

  const handleEnterWorkspace = useCallback(() => {
    try {
      window.localStorage.setItem(WORKSPACE_ENTERED_KEY, "1");
    } catch {
      // Ignore
    }
    setActiveView("home");
  }, []);

  const handleOpenLandingShowcase = useCallback(() => {
    setActiveView("landing");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const handleQuickLoadDemo = async () => {
    const saved = await saveModuleOutputToDb(DEMO_MODULE_OUTPUT, {
      sourceType: "text",
      sourceName: "Modul Demo Instan",
      sourceText: DEMO_SOURCE_TEXT,
      subjectDomain: "conceptual",
      aiProvider: "demo-offline",
      language: "id",
      depth: extraction.depth,
      rawContentLength: DEMO_SOURCE_TEXT.length,
      masteryGating: cognitive.masteryGating,
    });
    await refreshDatabase(saved.id);
    setActiveModuleId(saved.id);
    setAllModulesRecall(false);
    try {
      window.localStorage.setItem(WORKSPACE_ENTERED_KEY, "1");
    } catch {
      // Ignore
    }
    setActiveView("mode");
  };

  const handleSelectModule = (moduleId: string, navigateToWorkspace = false) => {
    setActiveModuleId(moduleId);
    setFocusNodeId(null);
    setAllModulesRecall(false);
    if (navigateToWorkspace) {
      setActiveView("mode");
    }
  };

  if (activeView === "landing") {
    return (
      <MotionConfig reducedMotion={appearance.reducedMotion ? "always" : "user"}>
        <LandingShowcase
          moduleCount={modules.length}
          onStartLearning={handleEnterWorkspace}
          onLoadDemoAndStart={handleQuickLoadDemo}
        />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion={appearance.reducedMotion ? "always" : "user"}>
      <QuickOnboardingModal />
      <div className="game-stage-bg flex min-h-dvh w-full bg-[var(--surface-bg)] text-[var(--text-primary)]">
        {/* Desktop Slim Sidebar Rail (hidden in Mode Zen) */}
        {!appearance.zenMode && (
          <aside className="no-print hidden md:flex md:w-56 md:shrink-0 md:flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-panel)]">
            {/* Brand */}
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3.5 py-3.5">
              <button
                type="button"
                onClick={() => setActiveView("home")}
                className="flex items-center gap-2.5 min-w-0 text-left"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--accent-bg)] text-[var(--accent-fg)]">
                  <BrainCircuit className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold tracking-tight text-[var(--text-primary)]">
                    AlbetLearn.ai
                  </div>
                  <div className="flex items-center gap-1 font-mono text-[9px] text-[var(--text-muted)]">
                    <WifiOff className="h-2.5 w-2.5" />
                    <span>OFFLINE-FIRST · v2.7</span>
                  </div>
                </div>
              </button>
            </div>

            {/* Primary Navigation + 3 Study Tools + Dynamic 5-Mode Navigation */}
            <nav
              aria-label="Navigasi Utama"
              className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3.5"
            >
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => setActiveView("home")}
                  className={`flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                    activeView === "home"
                      ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                      : "border-transparent text-[var(--text-secondary)] hover:border-[var(--border-subtle)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Home className="h-4 w-4 shrink-0" />
                  <span className="truncate text-xs font-bold">Focus Home</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveView("upload")}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                    activeView === "upload"
                      ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5 min-w-0">
                    <FileUp className="h-4 w-4 shrink-0" />
                    <span className="truncate text-xs font-bold">Upload Hub</span>
                  </span>
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                      activeView === "upload"
                        ? "bg-[var(--accent-fg)]/15 text-[var(--accent-fg)]"
                        : "bg-[var(--surface-bg)] text-[var(--text-secondary)]"
                    }`}
                  >
                    {modules.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveView("analytics")}
                  className={`flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                    activeView === "analytics"
                      ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                      : "border-transparent text-[var(--text-secondary)] hover:border-[var(--border-subtle)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <BarChart3 className="h-4 w-4 shrink-0" />
                  <span className="truncate text-xs font-bold">Analitik</span>
                </button>
              </div>

              {/* 4 Mode Inti: Belajar, Catatan, Kuis, Flashcard */}
              <div className="space-y-1">
                <div className="px-2 pb-1 font-mono text-[10px] font-semibold uppercase tracking-widest text-[var(--highlight)]">
                  Mode Inti ({coreNavItems.length})
                </div>
                {coreNavItems.map((item) => {
                  const isActive =
                    activeView === "mode" && activeMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-label={item.ariaLabel}
                      onClick={() => handleSelectMode(item.id)}
                      className={`relative group flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                        isActive
                          ? "border-[var(--accent-bg)] text-[var(--accent-fg)]"
                          : "border-transparent bg-transparent text-[var(--text-secondary)] hover:border-[var(--border-subtle)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="sidebar-active-pill"
                          transition={{
                            type: "spring",
                            stiffness: 380,
                            damping: 30,
                          }}
                          className="absolute inset-0 rounded-xl bg-[var(--accent-bg)]"
                        />
                      )}
                      <ModeIcon
                        mode={item.id}
                        className="relative z-10 h-4 w-4 shrink-0"
                        strokeWidth={isActive ? 2.25 : 1.9}
                      />
                      <span className="relative z-10 truncate text-xs font-bold">
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Studio Collapsible Group: Podcast, Blurting, Esai, Mode H-1, Sumber, Tempel */}
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    playTick();
                    setStudioOpen((prev) => !prev);
                  }}
                  aria-expanded={studioOpen}
                  aria-label="Toggle grup Studio"
                  className="flex w-full items-center justify-between rounded-xl border border-[var(--border-subtle)]/70 bg-[var(--surface-bg)]/60 px-2.5 py-2 text-left transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <span className="inline-flex items-center gap-2 font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--text-secondary)]">
                    <Layers2 className="h-3.5 w-3.5 text-[var(--highlight)]" />
                    <span>Studio ({studioNavItems.length})</span>
                  </span>
                  {studioOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  )}
                </button>

                <AnimatePresence initial={false}>
                  {studioOpen && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.18 }}
                      className="space-y-1 overflow-hidden pl-1 pt-0.5"
                    >
                      {studioNavItems.map((item) => {
                        const isActive =
                          activeView === "mode" && activeMode === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            aria-label={item.ariaLabel}
                            onClick={() => handleSelectMode(item.id)}
                            className={`relative group flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors ${
                              isActive
                                ? "border-[var(--accent-bg)] text-[var(--accent-fg)]"
                                : "border-transparent bg-transparent text-[var(--text-secondary)] hover:border-[var(--border-subtle)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {isActive && (
                              <motion.span
                                layoutId="sidebar-active-pill"
                                transition={{
                                  type: "spring",
                                  stiffness: 380,
                                  damping: 30,
                                }}
                                className="absolute inset-0 rounded-xl bg-[var(--accent-bg)]"
                              />
                            )}
                            <ModeIcon
                              mode={item.id}
                              className="relative z-10 h-4 w-4 shrink-0"
                              strokeWidth={isActive ? 2.25 : 1.9}
                            />
                            <span className="relative z-10 truncate text-xs font-semibold">
                              {item.label}
                            </span>
                          </button>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </nav>

            {/* Sidebar Footer: RPG Player Status Card + Preset + Settings */}
            <div className="space-y-2 border-t border-[var(--border-subtle)] p-3">
              {/* Compact Player RPG Card */}
              <div
                data-testid="player-rpg-card"
                className="game-hud-card rounded-xl border border-[var(--border-strong)]/80 bg-[var(--surface-bg)] p-2.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#38BDF8]/50 bg-gradient-to-br from-[#2563EB] to-[#0EA5E9] font-mono text-[11px] font-black text-white shadow-sm shadow-sky-500/30">
                      {gamification.level}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-[11px] font-extrabold text-[var(--text-primary)] leading-tight">
                        {getPlayerRankTitle(gamification.level)}
                      </div>
                      <div className="font-mono text-[9px] text-[var(--highlight)]">
                        {gamification.xp % 100}/100 XP · {(gamification.earnedBadges ?? []).length}/4 Trofi
                      </div>
                    </div>
                  </div>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-elevated)]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#2563EB] via-[#38BDF8] to-[#22C55E] transition-all duration-300"
                    style={{ width: `${Math.max(4, gamification.xp % 100)}%` }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-[11px]">
                <span className="text-[var(--text-muted)]">Preset</span>
                <span className="truncate max-w-[130px] font-semibold text-[var(--text-primary)]">
                  {PRESET_DEFINITIONS[activePreset].label}
                </span>
              </div>

              <button
                type="button"
                onClick={handleOpenLandingShowcase}
                className="flex w-full items-center gap-2 rounded-xl border border-transparent px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--border-subtle)] hover:bg-[var(--surface-bg)] hover:text-[var(--text-primary)]"
              >
                <Compass className="h-3.5 w-3.5 text-[var(--highlight)]" />
                <span>Halaman Fitur (#fitur)</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenSettings()}
                className="flex w-full items-center justify-between rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-2.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-hover)]"
              >
                <span className="inline-flex items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4" />
                  <span>Settings Studio</span>
                </span>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">
                  5 Tab
                </span>
              </button>
            </div>
          </aside>
        )}

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Bar */}
          <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-bg)]/90 px-4 py-3 backdrop-blur-md sm:px-6">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setActiveView("home")}
                aria-label="AlbetLearn.ai Focus Home"
                className={`items-center gap-2 text-left ${
                  appearance.zenMode ? "flex" : "flex md:hidden"
                }`}
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--accent-bg)] text-[var(--accent-fg)]">
                  <BrainCircuit className="h-4 w-4" />
                </div>
                <span className="hidden sm:inline truncate text-sm font-bold tracking-tight text-[var(--text-primary)]">
                  AlbetLearn.ai
                </span>
              </button>

              {!appearance.zenMode && (
                <div className="hidden md:flex items-center gap-2 text-xs text-[var(--text-secondary)] min-w-0">
                  {modules.length > 0 ? (
                    <div className="relative flex items-center">
                      <select
                        aria-label="Pilih Modul Aktif"
                        value={activeModule?.id ?? ""}
                        onChange={(e) => {
                          if (e.target.value) {
                            handleSelectModule(e.target.value, false);
                          }
                        }}
                        className="max-w-[280px] cursor-pointer appearance-none truncate rounded-xl border border-[var(--border-subtle)]/80 bg-[var(--surface-panel)] py-1.5 pl-3 pr-8 text-xs font-bold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] focus:border-[var(--highlight)] focus:outline-none"
                      >
                        {modules.map((mod) => (
                          <option key={mod.id} value={mod.id}>
                            {mod.title}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
                    </div>
                  ) : (
                    <span className="truncate max-w-[240px] rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)]">
                      Belum ada modul
                    </span>
                  )}
                </div>
              )}

              {appearance.zenMode && (
                <div className="hidden sm:flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-1">
                  <button
                    type="button"
                    onClick={() => setActiveView("home")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                      activeView === "home"
                        ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Home className="h-3.5 w-3.5" />
                    <span>Home</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveView("upload")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                      activeView === "upload"
                        ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <FileUp className="h-3.5 w-3.5" />
                    <span>Upload</span>
                  </button>
                  {STUDY_TOOL_TABS.map((tool) => {
                    const isActive =
                      activeView === "mode" && activeMode === tool.id;
                    return (
                      <button
                        key={tool.id}
                        type="button"
                        onClick={() => handleSelectMode(tool.id)}
                        title={tool.label}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold transition-colors ${
                          isActive
                            ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <ModeIcon mode={tool.id} className="h-3.5 w-3.5" />
                        <span className="hidden xl:inline">{tool.shortLabel}</span>
                      </button>
                    );
                  })}
                  {enabledModes.map((mode) => {
                    const isActive =
                      activeView === "mode" && activeMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => handleSelectMode(mode.id)}
                        title={mode.label}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                          isActive
                            ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <ModeIcon mode={mode.id} className="h-3.5 w-3.5" />
                        <span>{mode.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Controls + Game HUD Streak, Level & XP Resource Bar */}
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <div
                data-testid="gamification-badges"
                aria-label={`Streak ${gamification.streakDays} hari, Level ${gamification.level}, ${gamification.xp} XP`}
                className="flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-strong)]/80 bg-[var(--surface-panel)] px-2.5 py-1 font-mono text-[10px] font-extrabold shadow-sm"
              >
                <span
                  title="Streak Belajar Harian"
                  className="inline-flex items-center gap-0.5 text-[#f59e0b]"
                >
                  <Flame className="h-3.5 w-3.5 shrink-0 fill-current" />
                  <span>{gamification.streakDays}</span>
                </span>
                <span className="text-[var(--border-strong)]">|</span>
                <span
                  title="Level Belajar"
                  className="inline-flex items-center gap-1 text-[var(--highlight)]"
                >
                  <Award className="h-3.5 w-3.5 shrink-0" />
                  <span>Lv.{gamification.level}</span>
                </span>
                <span className="hidden sm:inline text-[var(--border-strong)]">
                  |
                </span>
                <span
                  title="Total XP"
                  className="hidden sm:inline-flex items-center gap-0.5 text-[#22c55e]"
                >
                  <Sparkles className="h-3 w-3 shrink-0" />
                  <span>{gamification.xp} XP</span>
                </span>
              </div>

              {aiStatus && (
                <span
                  title={`Status Mesin AI: ${aiStatus.modeLabel}`}
                  className="hidden 2xl:inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)]"
                >
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor: aiStatus.connected
                        ? "var(--status-ok)"
                        : "var(--status-warn)",
                    }}
                  />
                  <span>{aiStatus.modeLabel}</span>
                  <span className="text-[var(--text-muted)]">
                    · {aiStatus.quotaRemaining}/{aiStatus.quotaLimit}
                  </span>
                </span>
              )}
              <button
                type="button"
                onClick={() => setActiveView("upload")}
                aria-label="Buka Upload Hub"
                className={`inline-flex md:hidden items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-semibold transition-colors ${
                  activeView === "upload"
                    ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-primary)]"
                }`}
              >
                <FileUp className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setActiveView("analytics")}
                aria-label="Buka Analitik"
                className={`inline-flex md:hidden items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-semibold transition-colors ${
                  activeView === "analytics"
                    ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-primary)]"
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" />
              </button>

              <PomodoroPill />

              <button
                type="button"
                onClick={() => {
                  const next = !appearance.soundEnabled;
                  updateAppearance({ soundEnabled: next });
                  if (next) {
                    window.setTimeout(() => playTick(), 20);
                  }
                }}
                aria-label={
                  appearance.soundEnabled
                    ? "Matikan efek suara"
                    : "Aktifkan efek suara"
                }
                title={
                  appearance.soundEnabled
                    ? "Suara Aktif (Klik untuk senyap)"
                    : "Suara Senyap (Klik untuk aktifkan)"
                }
                className={`inline-flex shrink-0 items-center justify-center rounded-lg border px-2 py-1.5 text-xs font-semibold transition-colors ${
                  appearance.soundEnabled
                    ? "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--highlight)] hover:border-[var(--border-strong)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                {appearance.soundEnabled ? (
                  <Volume2 className="h-3.5 w-3.5" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  playTick();
                  updateAppearance({ zenMode: !appearance.zenMode });
                }}
                title={
                  appearance.zenMode
                    ? "Keluar Mode Zen (Shortcut: Z)"
                    : "Aktifkan Mode Zen (Shortcut: Z)"
                }
                className={`hidden sm:inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  appearance.zenMode
                    ? "border-[var(--highlight)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                }`}
              >
                {appearance.zenMode ? (
                  <Minimize2 className="h-3.5 w-3.5" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" />
                )}
                <span className="hidden lg:inline">
                  {appearance.zenMode ? "Keluar Zen (Z)" : "Mode Zen"}
                </span>
              </button>

              <AccountMenu />

              <button
                type="button"
                onClick={() => handleOpenSettings()}
                aria-label="Buka Settings Studio"
                className="inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-panel)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-hover)] sm:px-3"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Settings</span>
              </button>
            </div>
          </header>

          {authNotice && (
            <div className="mx-4 mt-3 flex items-center justify-between gap-3 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)] px-4 py-2.5 text-xs sm:mx-6">
              <div className="flex items-center gap-2 text-[var(--text-primary)]">
                <AlertCircle className="h-4 w-4 shrink-0 text-[#f59e0b]" />
                <span>{authNotice}</span>
              </div>
              <button
                type="button"
                onClick={clearAuthNotice}
                aria-label="Tutup pesan autentikasi"
                className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Main Workspace */}
          <main
            className={`flex flex-1 flex-col ${
              !appearance.zenMode && enabledModes.length > 0
                ? "pb-24 md:pb-0"
                : ""
            }`}
          >
            {activeView === "home" ? (
              <FocusHome
                modules={modules}
                onStartTodaySession={handleStartTodaySession}
                onSmartContinue={handleSmartContinue}
                onStartBossFight={handleStartBossFight}
                onStartBlitz={handleStartBlitz}
                onStartRevenge={handleStartRevenge}
                onQuickRefreshModule={handleQuickRefreshModule}
                onSelectModule={handleSelectModule}
                onModulesChanged={() => refreshDatabase()}
                onOpenUploadHub={() => setActiveView("upload")}
                onOpenAnalytics={() => setActiveView("analytics")}
                onQuickLoadDemo={handleQuickLoadDemo}
              />
            ) : activeView === "upload" ? (
              <UploadHub
                modules={modules}
                activeModuleId={activeModuleId}
                onSelectModule={handleSelectModule}
                onModulesChanged={refreshDatabase}
                onOpenSettings={handleOpenSettings}
              />
            ) : activeView === "analytics" ? (
              <StudyAnalytics onPracticeRiskNode={handlePracticeRiskNode} />
            ) : (
              <ModeWorkspace
                activeMode={activeMode}
                activeModule={activeModule}
                allModulesRecall={allModulesRecall}
                focusNodeId={focusNodeId}
                initialQuizPracticeMode={quizLaunchPreset}
                dbSnapshot={dbSnapshot}
                onClearFocusNode={() => setFocusNodeId(null)}
                onExitAllModulesRecall={() => setAllModulesRecall(false)}
                onPracticeNode={handlePracticeNode}
                onSwitchMode={handleSelectMode}
                onGoHome={() => setActiveView("home")}
                onDataUpdated={() => refreshDatabase()}
                onOpenSettings={handleOpenSettings}
                onOpenUploadHub={() => setActiveView("upload")}
              />
            )}
          </main>
        </div>

        {/* Floating Clear Exit Zen Pill */}
        {appearance.zenMode && (
          <button
            type="button"
            data-testid="zen-exit-button"
            onClick={() => {
              playTick();
              updateAppearance({ zenMode: false });
            }}
            className="no-print fixed bottom-4 left-4 z-40 inline-flex items-center gap-1.5 rounded-full border border-[var(--highlight)]/60 bg-[var(--surface-panel)]/95 px-3.5 py-2 text-xs font-bold text-[var(--highlight)] shadow-xl backdrop-blur-md transition-colors hover:bg-[var(--accent-bg)] hover:text-[var(--accent-fg)]"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            <span>Keluar Zen (Z)</span>
          </button>
        )}

        {/* Mobile Bottom Navigation Bar: 4 Core Modes + Studio Popover Sheet */}
        {!appearance.zenMode && (
          <>
            <AnimatePresence>
              {mobileStudioOpen && (
                <div className="no-print fixed inset-0 z-40 md:hidden">
                  <div
                    className="fixed inset-0 bg-black/55 backdrop-blur-xs"
                    onClick={() => setMobileStudioOpen(false)}
                    aria-hidden="true"
                  />
                  <motion.div
                    initial={{ opacity: 0, y: 24 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 20 }}
                    transition={{ duration: 0.18 }}
                    role="dialog"
                    aria-label="Menu Studio Mobile"
                    className="fixed inset-x-3 bottom-20 z-50 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-3.5 shadow-2xl"
                  >
                    <div className="mb-2.5 flex items-center justify-between">
                      <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--highlight)]">
                        Studio AlbetLearn
                      </span>
                      <button
                        type="button"
                        onClick={() => setMobileStudioOpen(false)}
                        aria-label="Tutup menu Studio"
                        className="rounded-lg p-1 text-[var(--text-muted)]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {studioNavItems.map((item) => {
                        const isActive =
                          activeView === "mode" && activeMode === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectMode(item.id)}
                            className={`flex flex-col items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 text-center transition-colors ${
                              isActive
                                ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                                : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-primary)]"
                            }`}
                          >
                            <ModeIcon mode={item.id} className="h-4 w-4" />
                            <span className="truncate max-w-full text-[11px] font-semibold">
                              {item.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </motion.div>
                </div>
              )}
            </AnimatePresence>

            <nav
              aria-label="Navigasi Mode Mobile"
              className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around gap-1 border-t border-[var(--border-subtle)] bg-[var(--surface-panel)]/95 px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden"
            >
              {coreNavItems.map((item) => {
                const isActive =
                  activeView === "mode" && activeMode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={item.ariaLabel}
                    onClick={() => handleSelectMode(item.id)}
                    className={`flex min-h-[46px] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 transition-colors ${
                      isActive
                        ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <ModeIcon
                      mode={item.id}
                      className="h-4 w-4 shrink-0"
                      strokeWidth={isActive ? 2.25 : 1.9}
                    />
                    <span className="truncate max-w-full text-[10px] font-semibold leading-none">
                      {item.label}
                    </span>
                  </button>
                );
              })}

              <button
                type="button"
                aria-expanded={mobileStudioOpen}
                onClick={() => {
                  playTick();
                  setMobileStudioOpen((prev) => !prev);
                }}
                className={`flex min-h-[46px] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 transition-colors ${
                  mobileStudioOpen ||
                  (activeView === "mode" &&
                    studioNavItems.some((s) => s.id === activeMode))
                    ? "bg-[var(--accent-soft)] text-[var(--highlight)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Layers2 className="h-4 w-4 shrink-0" />
                <span className="truncate max-w-full text-[10px] font-semibold leading-none">
                  Studio
                </span>
              </button>
            </nav>
          </>
        )}

        {/* Settings Studio Slide-Over */}
        <SettingsStudio
          open={settingsOpen}
          activeTab={settingsTab}
          onTabChange={setSettingsTab}
          onDataChanged={() => refreshDatabase()}
          onClose={() => setSettingsOpen(false)}
        />
        <XpToast />
      </div>
    </MotionConfig>
  );
}
