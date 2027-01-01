"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { MotionConfig } from "framer-motion";
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  BrainCircuit,
  ChevronDown,
  ClipboardPlus,
  FileUp,
  Flame,
  FolderOpen,
  Home,
  Minimize2,
  Search,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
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
  isStudyToolTab,
  normalizeSettingsTab,
  type SettingsTabId,
} from "@/lib/modes";
import { useSettingsStore } from "@/store/useSettingsStore";
import { type DbSnapshot } from "@/components/shell/ModeWorkspace";
import {
  FocusHome,
  type QuickContinueTarget,
} from "@/components/home/FocusHome";
import {
  registerAppAgentBridge,
  type AgentNavigationTarget,
  type AppAgentBridge,
} from "@/lib/companion/agentActions";
import { AuthProvider, useAuth } from "@/components/auth/AuthProvider";
import { AuthModal } from "@/components/auth/AuthModal";
import { AccountMenu } from "@/components/auth/AccountMenu";
import { QuickOnboardingModal } from "@/components/onboarding/QuickOnboardingModal";
import { XpToast } from "@/components/common/XpToast";
import { PomodoroPill } from "@/components/common/PomodoroPill";
import { RankBadge } from "@/components/common/RankBadge";
import { CompanionHost } from "@/components/companion/CompanionHost";
import { AgentActionToast } from "@/components/companion/AgentActionToast";

function ViewLoadingSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Memuat tampilan"
      className="mx-auto w-full max-w-5xl flex-1 space-y-4 px-4 py-6 sm:px-6"
    >
      <div className="skeleton-box h-10 w-56" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="skeleton-box h-36 w-full" />
        <div className="skeleton-box h-36 w-full" />
      </div>
      <div className="skeleton-box h-64 w-full" />
    </div>
  );
}

const ModeWorkspace = dynamic(
  () =>
    import("@/components/shell/ModeWorkspace").then((m) => m.ModeWorkspace),
  { loading: () => <ViewLoadingSkeleton /> }
);
const UploadHub = dynamic(
  () => import("@/components/ingest/UploadHub").then((m) => m.UploadHub),
  { loading: () => <ViewLoadingSkeleton /> }
);
const SourceTab = dynamic(
  () => import("@/components/modes/SourceTab").then((m) => m.SourceTab),
  { loading: () => <ViewLoadingSkeleton /> }
);
const QuickCaptureTab = dynamic(
  () =>
    import("@/components/modes/QuickCaptureTab").then((m) => m.QuickCaptureTab),
  { loading: () => <ViewLoadingSkeleton /> }
);
const StudyAnalytics = dynamic(
  () =>
    import("@/components/analytics/StudyAnalytics").then(
      (m) => m.StudyAnalytics
    ),
  { loading: () => <ViewLoadingSkeleton /> }
);
const MakimaAiStudio = dynamic(
  () =>
    import("@/components/ai-studio/MakimaAiStudio").then(
      (m) => m.MakimaAiStudio
    ),
  { loading: () => <ViewLoadingSkeleton /> }
);
const LandingShowcase = dynamic(
  () =>
    import("@/components/landing/LandingShowcase").then(
      (m) => m.LandingShowcase
    ),
  { loading: () => <ViewLoadingSkeleton /> }
);
const SettingsStudio = dynamic(() =>
  import("@/components/settings/SettingsStudio").then((m) => m.SettingsStudio)
);
const RankLadderModal = dynamic(() =>
  import("@/components/common/RankLadderModal").then((m) => m.RankLadderModal)
);
const CommandPaletteModal = dynamic(() =>
  import("@/components/common/CommandPaletteModal").then(
    (m) => m.CommandPaletteModal
  )
);
import {
  ensureCompanionAudioAutoUnlock,
  useCompanionStore,
} from "@/store/useCompanionStore";
import { getPlayerRankProgress } from "@/lib/gamification/ranks";
import {
  ensureAudioUnlockListeners,
  playTick,
} from "@/lib/audio/soundEngine";

const WORKSPACE_ENTERED_KEY = "albetlearn-entered-workspace-v1";

type ShellView = "landing" | "home" | "upload" | "mode" | "ai-studio" | "analytics";
type MateriSubTab = "upload" | "source" | "capture";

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
    gamification,
    lastXpEvent,
    learningModes,
    extraction,
    cognitive,
    appearance,
    updateAppearance,
  } = useSettingsStore();
  const { user, notifyLocalChange, authNotice, clearAuthNotice } = useAuth();
  const [aiStatus, setAiStatus] = useState<HeaderAiStatus | null>(null);

  const [activeView, setActiveView] = useState<ShellView>("landing");
  const [materiSubTab, setMateriSubTab] = useState<MateriSubTab>("upload");
  const [materiSourceQuery, setMateriSourceQuery] = useState<string>("");
  const [selectedMode, setSelectedMode] = useState<WorkspaceTabId>("graph");
  const [quizLaunchPreset, setQuizLaunchPreset] = useState<
    "standard" | "boss" | "blitz" | "revenge"
  >("standard");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTabId>("general");
  const [rankLadderOpen, setRankLadderOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [backlogBatchLimit, setBacklogBatchLimit] = useState<number | null>(null);
  const [tutorSidebarOpen, setTutorSidebarOpen] = useState(false);
  const [openTutorSignal, setOpenTutorSignal] = useState(0);
  const [externalTutorPrompt, setExternalTutorPrompt] = useState<{
    id: number;
    text: string;
  } | null>(null);

  const playerRank = useMemo(
    () => getPlayerRankProgress(gamification.xp),
    [gamification.xp]
  );

  const [dbSnapshot, setDbSnapshot] = useState<DbSnapshot>(INITIAL_DB_SNAPSHOT);
  const [modules, setModules] = useState<StudyModule[]>([]);
  const [activeModuleId, setActiveModuleId] = useState<string | null>(null);
  const [focusNodeId, setFocusNodeId] = useState<string | null>(null);
  const [allModulesRecall, setAllModulesRecall] = useState(false);

  // Rehydrate Zustand persisted settings safely on client mount & unlock Web Audio
  useEffect(() => {
    void useSettingsStore.persist.rehydrate();
    ensureAudioUnlockListeners();
    ensureCompanionAudioAutoUnlock();
  }, []);

  // Global keyboard shortcut 'Ctrl+K' / 'Cmd+K' & 'Z' for Zen Mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        if (activeView === "landing") return;
        e.preventDefault();
        playTick();
        setCommandPaletteOpen((prev) => !prev);
        return;
      }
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
      if (activeView === "landing" || settingsOpen || commandPaletteOpen) return;
      e.preventDefault();
      playTick();
      const currentZen = useSettingsStore.getState().appearance.zenMode;
      updateAppearance({ zenMode: !currentZen });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeView, settingsOpen, commandPaletteOpen, updateAppearance]);

  // Restore workspace view for returning users unless explicitly visiting landing anchor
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

  // Apply appearance settings (including "system" theme) directly to <html>
  useEffect(() => {
    const root = document.documentElement;
    const applyResolvedTheme = () => {
      if (appearance.theme === "system") {
        const prefersLight =
          typeof window !== "undefined" &&
          typeof window.matchMedia === "function" &&
          window.matchMedia("(prefers-color-scheme: light)").matches;
        root.dataset.theme = prefersLight ? "light" : "obsidian";
      } else {
        root.dataset.theme = appearance.theme;
      }
    };

    applyResolvedTheme();
    root.dataset.textSize = appearance.textSize;
    root.dataset.reducedMotion = String(appearance.reducedMotion);

    if (
      appearance.theme === "system" &&
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function"
    ) {
      const mq = window.matchMedia("(prefers-color-scheme: light)");
      mq.addEventListener?.("change", applyResolvedTheme);
      return () => mq.removeEventListener?.("change", applyResolvedTheme);
    }
    return undefined;
  }, [appearance.theme, appearance.textSize, appearance.reducedMotion]);

  // Fetch compact AI status for overflow menu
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
    const [rawModules, nodes, edges, flashcards, quizzes, studyLogs] =
      await Promise.all([
        db.modules.orderBy("createdAt").reverse().toArray(),
        db.nodes.count(),
        db.edges.count(),
        db.flashcards.count(),
        db.quizzes.count(),
        db.studyLogs.count(),
      ]);

    // Auto-heal legacy broken placeholder titles like "[Halaman 1]" from sourceName
    const placeholderRe = /^\[(?:halaman|page|slide|hal\.?)\s*\d+(?:\s*[-–]\s*\d+)?\]$/i;
    const allModules = await Promise.all(
      rawModules.map(async (mod) => {
        if (!placeholderRe.test(mod.title.trim()) || !mod.sourceName) return mod;
        const healed = mod.sourceName
          .split("+")[0]
          .replace(/\.[^.]+$/, "")
          .replace(/[_]+/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 88);
        if (!healed || placeholderRe.test(healed)) return mod;
        const updated = { ...mod, title: healed, updatedAt: Date.now() };
        try {
          await db.modules.update(mod.id, { title: healed, updatedAt: updated.updatedAt });
        } catch {
          // Non-blocking
        }
        return updated;
      })
    );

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

  // Calm observe reaction when entering Catatan, Blurting, or Podcast
  useEffect(() => {
    if (activeView !== "mode") return;
    if (
      activeMode === "notes" ||
      activeMode === "blurting" ||
      activeMode === "podcast"
    ) {
      void useCompanionStore.getState().triggerReaction(
        "mode_observe",
        {
          activeMode,
          moduleTitle: activeModule?.title,
        },
        { speak: false }
      );
    }
  }, [activeView, activeMode, activeModule?.title]);

  const lastHandledXpIdRef = useRef<number | null>(null);

  // React to Rank Up, Daily Quest 3/3, and Streak milestones via Makima Companion (deduplicated per event id)
  useEffect(() => {
    if (!lastXpEvent || activeView === "landing") return;
    if (lastHandledXpIdRef.current === lastXpEvent.id) return;
    lastHandledXpIdRef.current = lastXpEvent.id;
    const companion = useCompanionStore.getState();
    if (lastXpEvent.rankedUpTo) {
      void companion.triggerReaction(
        "rank_up",
        {
          rankLabel: lastXpEvent.rankedUpTo.fullLabel,
          moduleTitle: activeModule?.title,
        },
        { force: true }
      );
    } else if (lastXpEvent.questReward) {
      companion.awardBondXp(25, "quest");
      void companion.triggerReaction(
        "quest_complete",
        {
          streakDays: gamification.streakDays,
          moduleTitle: activeModule?.title,
        },
        { force: true }
      );
    } else if (lastXpEvent.leveledUp) {
      void companion.triggerReaction(
        "streak_up",
        {
          streakDays: gamification.streakDays,
          moduleTitle: activeModule?.title,
        },
        { force: true }
      );
    }
  }, [lastXpEvent, activeView, activeModule?.title, gamification.streakDays]);

  const handleOpenSettings = (tab?: SettingsTabId | string) => {
    if (tab) setSettingsTab(normalizeSettingsTab(tab));
    else setSettingsTab("general");
    setSettingsOpen(true);
  };

  const handleSelectMode = (mode: WorkspaceTabId) => {
    playTick();
    if (mode === "source" || mode === "capture") {
      setMateriSubTab(mode);
      setActiveView("upload");
      return;
    }
    setSelectedMode(mode);
    setAllModulesRecall(false);
    setBacklogBatchLimit(null);
    if (mode !== "recall") setFocusNodeId(null);
    if (mode !== "quiz") setQuizLaunchPreset("standard");
    setActiveView("mode");
  };

  const handleVerifyInSource = (keyword: string) => {
    playTick();
    setMateriSourceQuery(keyword);
    setMateriSubTab("source");
    setActiveView("upload");
  };

  const handleAskTutorFromMateri = useCallback((prompt: string) => {
    const clean = prompt.trim();
    if (!clean) return;
    playTick();
    setExternalTutorPrompt({ id: Date.now(), text: clean });
    setActiveView("mode");
    setOpenTutorSignal((n) => n + 1);
  }, []);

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
    setBacklogBatchLimit(null);
    if (!learningModes.recall) {
      useSettingsStore.getState().setLearningModes({ recall: true });
    }
    setSelectedMode("recall");
    setActiveView("mode");
  };

  const handlePracticeNode = (nodeId: string) => {
    setAllModulesRecall(false);
    setBacklogBatchLimit(null);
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
    setBacklogBatchLimit(null);
    if (!learningModes.recall) {
      useSettingsStore.getState().setLearningModes({ recall: true });
    }
    setSelectedMode("recall");
    setActiveView("mode");
  };

  const handleStartBacklogRecovery = (limit = 10) => {
    setFocusNodeId(null);
    setAllModulesRecall(true);
    setBacklogBatchLimit(limit);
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
    setBacklogBatchLimit(null);
    setFocusNodeId(null);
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

  // Register Full-App AI Agent Bridge so Makima AI Agent can navigate & control every app feature live
  const activeModuleIdRef = useRef<string | null>(activeModuleId);
  useEffect(() => {
    activeModuleIdRef.current = activeModuleId;
  }, [activeModuleId]);

  const agentNavRef = useRef<(target: AgentNavigationTarget) => void>(() => {});
  const agentSelectModRef = useRef<(id: string, openWorkspace?: boolean) => void>(
    () => {}
  );
  const agentRefreshRef = useRef<(preferredModuleId?: string) => Promise<void>>(
    async () => {}
  );

  useEffect(() => {
    agentNavRef.current = (target: AgentNavigationTarget) => {
      const closeOverlays = () => {
        setSettingsOpen(false);
        setRankLadderOpen(false);
        setCommandPaletteOpen(false);
      };
      switch (target) {
        case "home":
          closeOverlays();
          setActiveView("home");
          break;
        case "upload":
          closeOverlays();
          setMateriSubTab("upload");
          setActiveView("upload");
          break;
        case "upload_file":
        case "upload_url":
        case "upload_paste":
        case "upload_image":
        case "upload_topic": {
          closeOverlays();
          setMateriSubTab("upload");
          setActiveView("upload");
          const tabKey = target.replace("upload_", "");
          const fireTab = () =>
            window.dispatchEvent(
              new CustomEvent("albetlearn:upload-tab", { detail: { tab: tabKey } })
            );
          fireTab();
          window.setTimeout(fireTab, 160);
          break;
        }
        case "step_solver": {
          closeOverlays();
          setMateriSubTab("upload");
          setActiveView("upload");
          const fireSolver = () =>
            window.dispatchEvent(new CustomEvent("albetlearn:open-solver"));
          fireSolver();
          window.setTimeout(fireSolver, 160);
          break;
        }
        case "cbt": {
          closeOverlays();
          setActiveView("home");
          const fireCbt = () =>
            window.dispatchEvent(new CustomEvent("albetlearn:open-cbt"));
          fireCbt();
          window.setTimeout(fireCbt, 160);
          break;
        }
        case "source":
          closeOverlays();
          setMateriSubTab("source");
          setActiveView("upload");
          break;
        case "capture":
          closeOverlays();
          setMateriSubTab("capture");
          setActiveView("upload");
          break;
        case "analytics":
          closeOverlays();
          setActiveView("analytics");
          break;
        case "ai-studio":
          closeOverlays();
          setActiveView("ai-studio");
          break;
        case "settings":
          setRankLadderOpen(false);
          setCommandPaletteOpen(false);
          handleOpenSettings("general");
          break;
        case "settings_voice":
          setRankLadderOpen(false);
          setCommandPaletteOpen(false);
          handleOpenSettings("makima");
          break;
        case "settings_study":
          setRankLadderOpen(false);
          setCommandPaletteOpen(false);
          handleOpenSettings("study");
          break;
        case "settings_advanced":
          setRankLadderOpen(false);
          setCommandPaletteOpen(false);
          handleOpenSettings("advanced");
          break;
        case "rank_ladder":
          setSettingsOpen(false);
          setCommandPaletteOpen(false);
          setRankLadderOpen(true);
          break;
        case "command_palette":
          setSettingsOpen(false);
          setRankLadderOpen(false);
          setCommandPaletteOpen(true);
          break;
        case "tutor_sidebar":
          closeOverlays();
          if (activeView !== "mode") {
            setActiveView("mode");
          }
          setOpenTutorSignal((n) => n + 1);
          break;
        case "boss":
          closeOverlays();
          handleStartBossFight(activeModuleIdRef.current ?? undefined);
          break;
        case "blitz":
          closeOverlays();
          handleStartBlitz(activeModuleIdRef.current ?? undefined);
          break;
        case "revenge":
          closeOverlays();
          handleStartRevenge(activeModuleIdRef.current ?? undefined);
          break;
        case "guided": {
          closeOverlays();
          setQuizLaunchPreset("standard");
          handleSelectMode("graph");
          const fireGuided = () =>
            window.dispatchEvent(
              new CustomEvent("albetlearn:graph-view", {
                detail: { view: "guided" },
              })
            );
          fireGuided();
          window.setTimeout(fireGuided, 160);
          break;
        }
        case "graph": {
          closeOverlays();
          setQuizLaunchPreset("standard");
          handleSelectMode("graph");
          const fireMap = () =>
            window.dispatchEvent(
              new CustomEvent("albetlearn:graph-view", { detail: { view: "map" } })
            );
          fireMap();
          window.setTimeout(fireMap, 160);
          break;
        }
        default:
          closeOverlays();
          setQuizLaunchPreset("standard");
          handleSelectMode(target);
          break;
      }
    };
    agentSelectModRef.current = handleSelectModule;
    agentRefreshRef.current = refreshDatabase;
  });

  const bridgeInstanceRef = useRef<AppAgentBridge | null>(null);

  const ensureBridgeInstance = useCallback((): AppAgentBridge => {
    if (!bridgeInstanceRef.current) {
      bridgeInstanceRef.current = {
        navigate: (target) => agentNavRef.current(target),
        selectModule: (id, openWorkspace) =>
          agentSelectModRef.current(id, openWorkspace),
        refreshData: (preferredModuleId) =>
          agentRefreshRef.current(preferredModuleId),
        getActiveModuleId: () => activeModuleIdRef.current,
        resizeCompanion: (scalePercent, delta) => {
          const comp = useCompanionStore.getState();
          const target =
            typeof scalePercent === "number"
              ? scalePercent
              : comp.scalePercent + (delta ?? 0);
          comp.setScalePercent(target);
          return useCompanionStore.getState().scalePercent;
        },
        controlCompanion: (cmd) => {
          const comp = useCompanionStore.getState();
          const notes: string[] = [];
          if (cmd.voiceSource) {
            comp.setVoiceSource(cmd.voiceSource);
            notes.push(`sumber suara -> ${cmd.voiceSource}`);
          }
          if (cmd.geminiVoice) {
            comp.setGeminiVoice(cmd.geminiVoice);
            notes.push(`suara Gemini -> ${cmd.geminiVoice}`);
          }
          if (cmd.edgeVoice) {
            comp.setEdgeVoice(cmd.edgeVoice);
            notes.push(`suara Edge -> ${cmd.edgeVoice}`);
          }
          if (cmd.voicePreset) {
            comp.setVoicePreset(cmd.voicePreset);
            notes.push(`vibe -> ${cmd.voicePreset}`);
          }
          if (cmd.personaTone) {
            comp.setPersonaTone(cmd.personaTone);
            notes.push(`gaya bicara -> ${cmd.personaTone}`);
          }
          if (typeof cmd.voiceVolume === "number") {
            const vol = Math.max(0, Math.min(100, Math.round(cmd.voiceVolume)));
            comp.setVoiceVolume(vol / 100);
            notes.push(`volume -> ${vol}%`);
          }
          if (cmd.pose) {
            comp.setVisualPoseOverride(
              cmd.pose as Parameters<typeof comp.setVisualPoseOverride>[0],
              true
            );
            notes.push(`ekspresi -> ${cmd.pose}`);
          }
          if (cmd.chatCommand === "clear") {
            comp.clearChat();
            notes.push("riwayat chat dibersihkan");
          } else if (cmd.chatCommand === "new_tab") {
            comp.createChatTab();
            notes.push("tab chat baru dibuka");
          } else if (cmd.chatCommand === "test_voice") {
            void comp.testVoice();
            notes.push("tes suara diputar");
          }
          return notes.length > 0
            ? `Pengaturan Makima diperbarui: ${notes.join(", ")}.`
            : "Pengaturan Makima diperbarui.";
        },
      };
    }
    return bridgeInstanceRef.current;
  }, []);

  // Keep global bridge permanently alive across React StrictMode & Next.js Turbopack HMR
  useEffect(() => {
    registerAppAgentBridge(ensureBridgeInstance());
  });

  useEffect(() => {
    const inst = ensureBridgeInstance();
    registerAppAgentBridge(inst);
    const handleBridgeEvent = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          kind:
            | "navigate"
            | "select_module"
            | "refresh_data"
            | "resize_companion"
            | "control_companion";
          target?: AgentNavigationTarget;
          moduleId?: string;
          openWorkspace?: boolean;
          preferredModuleId?: string;
          scalePercent?: number;
          delta?: number;
          resultScale?: number;
          cmd?: Parameters<NonNullable<AppAgentBridge["controlCompanion"]>>[0];
          resultSummary?: string;
          handled?: boolean;
        }>
      ).detail;
      if (!detail) return;
      if (detail.kind === "navigate" && detail.target) {
        agentNavRef.current(detail.target);
        detail.handled = true;
      } else if (detail.kind === "select_module" && detail.moduleId) {
        agentSelectModRef.current(detail.moduleId, detail.openWorkspace);
        detail.handled = true;
      } else if (detail.kind === "refresh_data") {
        void agentRefreshRef.current(detail.preferredModuleId);
        detail.handled = true;
      } else if (detail.kind === "resize_companion" && inst.resizeCompanion) {
        detail.resultScale = inst.resizeCompanion(
          detail.scalePercent,
          detail.delta
        );
        detail.handled = true;
      } else if (
        detail.kind === "control_companion" &&
        detail.cmd &&
        inst.controlCompanion
      ) {
        detail.resultSummary = inst.controlCompanion(detail.cmd);
        detail.handled = true;
      }
    };
    window.addEventListener("albetlearn:agent-bridge", handleBridgeEvent);
    return () => {
      window.removeEventListener("albetlearn:agent-bridge", handleBridgeEvent);
    };
  }, [ensureBridgeInstance]);

  const primaryNavItems: {
    id: ShellView;
    label: string;
    icon: typeof Home;
    badge?: string;
    testId?: string;
  }[] = [
    { id: "home", label: "Beranda", icon: Home, testId: "nav-beranda-btn" },
    {
      id: "upload",
      label: "Materi",
      icon: FolderOpen,
      badge: modules.length > 0 ? String(modules.length) : undefined,
      testId: "nav-materi-btn",
    },
    { id: "mode", label: "Belajar", icon: BookOpen, testId: "nav-belajar-btn" },
    {
      id: "ai-studio",
      label: "Makima",
      icon: Sparkles,
      testId: "nav-ai-studio-btn",
    },
    {
      id: "analytics",
      label: "Progres",
      icon: BarChart3,
      testId: "nav-progres-btn",
    },
  ];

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
      <a href="#main-content" className="albet-skip-link">
        Lewati ke konten utama
      </a>
      <QuickOnboardingModal />
      <div className="game-stage-bg flex min-h-dvh w-full bg-[var(--surface-bg)] text-[var(--text-primary)]">
        {/* Desktop Sidebar (`w-[232px]`): 5 Main Items + Compact Rank Card + Settings */}
        {!appearance.zenMode && (
          <aside className="no-print hidden md:flex md:w-[232px] md:shrink-0 md:sticky md:top-0 md:h-dvh md:flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-bg)]">
            {/* Brand Emblem */}
            <div className="flex h-14 items-center border-b border-[var(--border-subtle)] px-4">
              <button
                type="button"
                onClick={() => {
                  playTick();
                  setActiveView("home");
                }}
                className="flex items-center gap-2.5 min-w-0 text-left group"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--highlight)] transition-transform group-hover:scale-105">
                  <BrainCircuit className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold tracking-tight text-[var(--text-primary)] leading-tight">
                    AlbetLearn.ai
                  </div>
                  <div className="text-[11px] font-medium text-[var(--text-muted)]">
                    Ruang Belajar
                  </div>
                </div>
              </button>
            </div>

            {/* 5 Main Navigation Items */}
            <nav
              aria-label="Navigasi Utama"
              className="flex-1 space-y-1 overflow-y-auto px-3 py-4"
            >
              {primaryNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={isActive ? "page" : undefined}
                    data-testid={item.testId}
                    onClick={() => {
                      playTick();
                      if (item.id === "upload") {
                        setMateriSubTab("upload");
                      }
                      setActiveView(item.id);
                    }}
                    className={`relative flex w-full min-h-[44px] items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm font-medium transition-colors ${
                      isActive
                        ? "border border-[var(--border-subtle)] bg-[var(--surface-panel)] font-semibold text-[var(--text-primary)]"
                        : "border border-transparent text-[var(--text-muted)] hover:bg-[var(--surface-panel)]/70 hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span className="inline-flex items-center gap-3 min-w-0">
                      <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge && (
                      <span className="rounded-md bg-[var(--surface-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--text-secondary)]">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Sidebar Footer: Compact Rank Card + Settings */}
            <div className="space-y-2 border-t border-[var(--border-subtle)] p-3">
              <button
                type="button"
                data-testid="player-rpg-card"
                onClick={() => {
                  playTick();
                  setRankLadderOpen(true);
                }}
                className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3 text-left transition-colors hover:border-[var(--border-strong)]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <RankBadge
                    tierId={playerRank.tier.id}
                    division={playerRank.division}
                    mythicStars={playerRank.mythicStars}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className="truncate text-xs font-semibold leading-tight"
                        style={{ color: playerRank.tier.accentColor }}
                      >
                        {playerRank.fullLabel}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        LV.{gamification.level}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--ring-track)]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.max(5, playerRank.progressPct)}%`,
                      backgroundColor: "var(--ring-fill)",
                    }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  <span>{gamification.xp.toLocaleString("id-ID")} XP</span>
                  <span>{playerRank.lp} / 100 LP</span>
                </div>
              </button>

              <button
                type="button"
                data-testid="sidebar-settings-btn"
                onClick={() => {
                  playTick();
                  handleOpenSettings("general");
                }}
                className="flex min-h-[40px] w-full items-center gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2 text-left text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[var(--highlight)]" aria-hidden="true" />
                <span>Pengaturan</span>
              </button>
            </div>
          </aside>
        )}

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Sticky Top HUD Bar (Safe-area aware for notched mobile & PWA) */}
          <header className="sticky top-0 z-40 flex min-h-14 min-w-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-bg)] px-4 pt-[env(safe-area-inset-top)] md:px-6">
            {/* Left: Mobile/Zen Brand + Active Module Switcher */}
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveView("home")}
                aria-label="AlbetLearn.ai Beranda"
                className={`items-center gap-2 shrink-0 text-left ${
                  appearance.zenMode ? "flex" : "flex md:hidden"
                }`}
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--highlight)]">
                  <BrainCircuit className="h-4 w-4" aria-hidden="true" />
                </div>
              </button>

              {modules.length > 0 ? (
                <div className="relative flex min-w-0 w-full sm:max-w-[260px] items-center">
                  <select
                    aria-label="Pilih Modul Aktif"
                    value={activeModule?.id ?? ""}
                    onChange={(e) => {
                      if (e.target.value) {
                        handleSelectModule(e.target.value, false);
                      }
                    }}
                    className="h-[38px] w-full cursor-pointer appearance-none truncate rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] pl-3 pr-8 text-xs sm:text-sm font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
                  >
                    {modules
                      .filter((mod) => !mod.archived || mod.id === activeModule?.id)
                      .map((mod) => (
                        <option key={mod.id} value={mod.id}>
                          {mod.title}
                        </option>
                      ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                </div>
              ) : (
                <span className="inline-flex h-[38px] items-center gap-1.5 truncate max-w-[210px] rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 text-xs font-medium text-[var(--text-muted)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--status-warn)]" aria-hidden="true" />
                  <span>Belum ada modul</span>
                </span>
              )}
            </div>

            {/* Right: Clean Responsive HUD (Mobile: Cari, Streak, Akun; Desktop+: +Pomodoro, Suara) */}
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {/* 1. Cari (Ctrl+K) */}
              <button
                type="button"
                data-testid="open-command-palette-btn"
                onClick={() => {
                  playTick();
                  setCommandPaletteOpen(true);
                }}
                title="Cari cepat (Ctrl+K)"
                aria-label="Buka Pencarian Cepat Ctrl+K"
                className="inline-flex h-[38px] min-w-[38px] shrink-0 items-center justify-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
                <span className="hidden lg:inline">Cari</span>
                <kbd className="hidden xl:inline rounded bg-[var(--surface-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                  Ctrl K
                </kbd>
              </button>

              {/* 2. Streak · XP Capsule (Compact Streak on narrow mobile so module title stays readable) */}
              <button
                type="button"
                data-testid="gamification-badges"
                onClick={() => {
                  playTick();
                  setRankLadderOpen(true);
                }}
                title={`Streak ${gamification.streakDays} hari · ${gamification.xp} XP`}
                aria-label={`Streak ${gamification.streakDays} hari, ${gamification.xp} XP`}
                className="inline-flex h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 sm:px-3 font-mono text-xs font-medium tabular-nums text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
              >
                <span className="inline-flex items-center gap-1 text-[var(--status-warn)]">
                  <Flame className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{gamification.streakDays}</span>
                </span>
                <span className="hidden sm:inline text-[var(--border-strong)]">·</span>
                <span className="hidden sm:inline">
                  {gamification.xp.toLocaleString("id-ID")} XP
                </span>
              </button>

              {/* 3. Pomodoro Timer (Tablet/Desktop header; mobile uses uncluttered top bar) */}
              <div className="hidden sm:block">
                <PomodoroPill />
              </div>

              {/* 4. Suara / Mute */}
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
                    ? "Suara Aktif"
                    : "Suara Senyap"
                }
                className="hidden sm:inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
              >
                {appearance.soundEnabled ? (
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                )}
              </button>

              {/* 5. Menu Akun / Pengaturan */}
              <AccountMenu
                aiStatus={aiStatus}
                zenMode={appearance.zenMode}
                onToggleZen={() => {
                  playTick();
                  updateAppearance({ zenMode: !appearance.zenMode });
                }}
                onOpenSettings={() => handleOpenSettings("general")}
                onOpenLanding={handleOpenLandingShowcase}
              />
            </div>
          </header>

          {authNotice && (
            <div className="mx-4 mt-3 flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4 py-2.5 text-xs sm:mx-6">
              <div className="flex items-center gap-2 text-[var(--text-primary)]">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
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
            id="main-content"
            tabIndex={-1}
            className={`flex flex-1 flex-col outline-none ${
              !appearance.zenMode ? "pb-24 md:pb-12" : ""
            }`}
          >
            {activeView === "home" ? (
              <FocusHome
                modules={modules}
                onStartTodaySession={handleStartTodaySession}
                onStartBacklogRecovery={handleStartBacklogRecovery}
                onOpenRankLadder={() => setRankLadderOpen(true)}
                onSmartContinue={handleSmartContinue}
                onStartBossFight={handleStartBossFight}
                onStartBlitz={handleStartBlitz}
                onStartRevenge={handleStartRevenge}
                onOpenCampfire={() => handleSelectMode("podcast")}
                onToggleZen={() => {
                  playTick();
                  updateAppearance({ zenMode: !appearance.zenMode });
                }}
                onQuickRefreshModule={handleQuickRefreshModule}
                onSelectModule={handleSelectModule}
                onModulesChanged={() => refreshDatabase()}
                onOpenUploadHub={() => {
                  setMateriSubTab("upload");
                  setActiveView("upload");
                }}
                onOpenAnalytics={() => setActiveView("analytics")}
                onQuickLoadDemo={handleQuickLoadDemo}
              />
            ) : activeView === "upload" ? (
              <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col">
                {/* Sub-Tab Strip inside Materi: Unggah & Modul | Sumber | Tempel */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-5 pb-2 sm:px-6">
                  <div
                    role="tablist"
                    aria-label="Sub-tab Materi"
                    className="tab-tray"
                  >
                    {(
                      [
                        { id: "upload" as const, label: "Unggah & Modul", icon: FileUp },
                        { id: "source" as const, label: "Sumber", icon: BookOpen },
                        { id: "capture" as const, label: "Tempel", icon: ClipboardPlus },
                      ] as const
                    ).map((sub) => {
                      const Icon = sub.icon;
                      const active = materiSubTab === sub.id;
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          data-testid={`materi-subtab-${sub.id}`}
                          onClick={() => {
                            playTick();
                            setMateriSubTab(sub.id);
                          }}
                          className="tab-item"
                        >
                          <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{sub.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  {activeModule && materiSubTab !== "upload" && (
                    <span className="truncate max-w-[220px] rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)]">
                      {activeModule.title}
                    </span>
                  )}
                </div>

                {materiSubTab === "upload" ? (
                  <UploadHub
                    modules={modules}
                    activeModuleId={activeModuleId}
                    onSelectModule={handleSelectModule}
                    onModulesChanged={refreshDatabase}
                    onOpenSettings={handleOpenSettings}
                  />
                ) : materiSubTab === "source" ? (
                  <div className="px-4 py-5 sm:px-8">
                    {activeModule ? (
                      <SourceTab
                        key={`${activeModule.id}__${materiSourceQuery}`}
                        activeModule={activeModule}
                        initialQuery={materiSourceQuery}
                        onAskTutor={handleAskTutorFromMateri}
                        onDataUpdated={() => refreshDatabase()}
                      />
                    ) : (
                      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-8 text-center text-sm text-[var(--text-secondary)]">
                        Pilih atau unggah modul dulu di tab <strong>Unggah &amp; Modul</strong> untuk membaca sumber aslinya.
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="px-4 py-5 sm:px-8">
                    {activeModule ? (
                      <QuickCaptureTab
                        activeModule={activeModule}
                        onAskTutor={handleAskTutorFromMateri}
                        onDataUpdated={() => refreshDatabase()}
                      />
                    ) : (
                      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-8 text-center text-sm text-[var(--text-secondary)]">
                        Pilih atau unggah modul dulu di tab <strong>Unggah &amp; Modul</strong> untuk menyimpan catatan cepat.
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : activeView === "analytics" ? (
              <StudyAnalytics
                onPracticeRiskNode={handlePracticeRiskNode}
                onOpenFlashcards={handleStartTodaySession}
                onOpenUploadHub={() => {
                  setMateriSubTab("upload");
                  setActiveView("upload");
                }}
                onModulesChanged={() => refreshDatabase()}
              />
            ) : activeView === "ai-studio" ? (
              <MakimaAiStudio
                modules={modules}
                activeModule={activeModule}
                onSelectModule={(id) => handleSelectModule(id, false)}
                onDataUpdated={() => refreshDatabase()}
                streakDays={gamification.streakDays}
                level={gamification.level}
                rankLabel={playerRank.fullLabel}
                reducedMotion={appearance.reducedMotion}
              />
            ) : (
              <ModeWorkspace
                activeMode={activeMode}
                activeModule={activeModule}
                allModulesRecall={allModulesRecall}
                backlogBatchLimit={backlogBatchLimit}
                openTutorSignal={openTutorSignal}
                externalTutorPrompt={externalTutorPrompt}
                onExternalTutorPromptConsumed={() => setExternalTutorPrompt(null)}
                onTutorOpenChange={setTutorSidebarOpen}
                focusNodeId={focusNodeId}
                initialQuizPracticeMode={quizLaunchPreset}
                dbSnapshot={dbSnapshot}
                onClearFocusNode={() => setFocusNodeId(null)}
                onExitAllModulesRecall={() => {
                  setAllModulesRecall(false);
                  setBacklogBatchLimit(null);
                }}
                onPracticeNode={handlePracticeNode}
                onStartBossFight={() =>
                  handleStartBossFight(activeModuleId ?? modules[0]?.id)
                }
                onSwitchMode={handleSelectMode}
                onVerifyInSource={handleVerifyInSource}
                onGoHome={() => setActiveView("home")}
                onDataUpdated={() => refreshDatabase()}
                onOpenSettings={handleOpenSettings}
                onOpenUploadHub={() => {
                  setMateriSubTab("upload");
                  setActiveView("upload");
                }}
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
            className="no-print btn-secondary fixed bottom-5 left-5 z-40 rounded-full text-xs shadow-xl"
          >
            <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Keluar Zen (Z)</span>
          </button>
        )}

        {/* Mobile Clean Labeled Bottom Navigation (< 768px): 5 Clear 44px+ Touch Targets with Labels */}
        {!appearance.zenMode && (
          <nav
            aria-label="Navigasi Utama Mobile"
            data-testid="mobile-bottom-nav"
            className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border-subtle)] bg-[var(--surface-panel)]/95 backdrop-blur-md md:hidden"
            style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
          >
            <div className="mx-auto grid max-w-md grid-cols-5 px-1.5 py-1.5">
              {primaryNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={item.label}
                    aria-current={isActive ? "page" : undefined}
                    onClick={() => {
                      playTick();
                      if (item.id === "upload") setMateriSubTab("upload");
                      setActiveView(item.id);
                    }}
                    className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 transition-colors ${
                      isActive
                        ? "bg-[var(--accent-soft)] text-[var(--highlight)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Icon
                      className="h-[18px] w-[18px] shrink-0"
                      strokeWidth={isActive ? 2.2 : 1.8}
                      aria-hidden="true"
                    />
                    <span
                      className={`max-w-full truncate text-[10px] leading-tight ${
                        isActive ? "font-semibold" : "font-medium"
                      }`}
                    >
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>
        )}

        {/* Settings Studio Slide-Over (mounted lazily only when open) */}
        {settingsOpen && (
          <SettingsStudio
            open={settingsOpen}
            activeTab={settingsTab}
            onTabChange={setSettingsTab}
            onDataChanged={() => refreshDatabase()}
            onClose={() => setSettingsOpen(false)}
          />
        )}
        {rankLadderOpen && (
          <RankLadderModal
            open={rankLadderOpen}
            xp={gamification.xp}
            level={gamification.level}
            streakDays={gamification.streakDays}
            streakFreezes={gamification.streakFreezes}
            earnedBadgesCount={(gamification.earnedBadges ?? []).length}
            onClose={() => setRankLadderOpen(false)}
          />
        )}
        {commandPaletteOpen && (
          <CommandPaletteModal
            open={commandPaletteOpen}
            modules={modules}
            onClose={() => setCommandPaletteOpen(false)}
            onGoHome={() => setActiveView("home")}
            onOpenAiStudio={() => setActiveView("ai-studio")}
            onOpenUpload={() => {
              setMateriSubTab("upload");
              setActiveView("upload");
            }}
            onOpenAnalytics={() => setActiveView("analytics")}
            onOpenRankLadder={() => setRankLadderOpen(true)}
            onOpenSettings={() => handleOpenSettings("general")}
            onToggleZen={() => updateAppearance({ zenMode: !appearance.zenMode })}
            onSelectMode={(mode) => handleSelectMode(mode)}
            onSelectModule={(modId) => handleSelectModule(modId, true)}
            onPracticeConcept={(modId, nodeId) =>
              handlePracticeRiskNode(modId, nodeId)
            }
            onStartBossFight={() =>
              handleStartBossFight(activeModuleId ?? modules[0]?.id)
            }
            onStartBlitz={() => handleStartBlitz(activeModuleId ?? modules[0]?.id)}
          />
        )}
        <XpToast />
        <AgentActionToast reducedMotion={appearance.reducedMotion} />
        <CompanionHost
          activeView={activeView}
          activeMode={activeMode}
          zenMode={appearance.zenMode}
          reducedMotion={appearance.reducedMotion}
          tutorSidebarOpen={activeView === "mode" && tutorSidebarOpen}
          activeModuleTitle={activeModule?.title}
          activeModuleSummary={activeModule?.summary}
          streakDays={gamification.streakDays}
          level={gamification.level}
          rankLabel={playerRank.fullLabel}
          dailyQuestProgress={(() => {
            const q = gamification.dailyQuests;
            if (!q) return "0/3";
            const now = new Date();
            const todayKey = `${now.getFullYear()}-${String(
              now.getMonth() + 1
            ).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
            if (q.dateKey !== todayKey) return "0/3";
            const done =
              (q.cardsReviewed >= 5 ? 1 : 0) +
              (q.quizAnswered >= 5 ? 1 : 0) +
              (q.focusSessions >= 1 ? 1 : 0);
            return `${done}/3`;
          })()}
          onOpenSettings={() => handleOpenSettings("makima")}
        />
      </div>
    </MotionConfig>
  );
}
