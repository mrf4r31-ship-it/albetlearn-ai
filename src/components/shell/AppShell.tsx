"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { ModeWorkspace, type DbSnapshot } from "@/components/shell/ModeWorkspace";
import { SettingsStudio } from "@/components/settings/SettingsStudio";
import { UploadHub } from "@/components/ingest/UploadHub";
import { SourceTab } from "@/components/modes/SourceTab";
import { QuickCaptureTab } from "@/components/modes/QuickCaptureTab";
import {
  FocusHome,
  type QuickContinueTarget,
} from "@/components/home/FocusHome";
import { StudyAnalytics } from "@/components/analytics/StudyAnalytics";
import { MakimaAiStudio } from "@/components/ai-studio/MakimaAiStudio";
import {
  registerAppAgentBridge,
  type AgentNavigationTarget,
} from "@/lib/companion/agentActions";
import { AuthProvider, useAuth } from "@/components/auth/AuthProvider";
import { AuthModal } from "@/components/auth/AuthModal";
import { AccountMenu } from "@/components/auth/AccountMenu";
import { QuickOnboardingModal } from "@/components/onboarding/QuickOnboardingModal";
import { LandingShowcase } from "@/components/landing/LandingShowcase";
import { XpToast } from "@/components/common/XpToast";
import { PomodoroPill } from "@/components/common/PomodoroPill";
import { RankBadge } from "@/components/common/RankBadge";
import { RankLadderModal } from "@/components/common/RankLadderModal";
import { CommandPaletteModal } from "@/components/common/CommandPaletteModal";
import { CompanionHost } from "@/components/companion/CompanionHost";
import { AgentActionToast } from "@/components/companion/AgentActionToast";
import { useCompanionStore } from "@/store/useCompanionStore";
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
        root.dataset.theme = prefersLight ? "light" : "dark";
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

  // React to Rank Up, Daily Quest 3/3, and Streak milestones via Makima Companion
  useEffect(() => {
    if (!lastXpEvent || activeView === "landing") return;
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
        case "guided":
        case "graph":
          closeOverlays();
          setQuizLaunchPreset("standard");
          handleSelectMode("graph");
          break;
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

  useEffect(() => {
    registerAppAgentBridge({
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
    });
    return () => registerAppAgentBridge(null);
  }, []);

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
      <QuickOnboardingModal />
      <div className="game-stage-bg flex min-h-dvh w-full bg-[var(--surface-bg)] text-[var(--text-primary)]">
        {/* Desktop Slim Game Command Rail (`w-[232px]`): 5 Main Items + RPG Rank Card + Settings */}
        {!appearance.zenMode && (
          <aside className="no-print hidden md:flex md:w-[232px] md:shrink-0 md:flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-panel)]/95 backdrop-blur-md shadow-[4px_0_24px_-16px_rgba(2,6,23,0.7)]">
            {/* Brand Emblem */}
            <div className="flex h-14 items-center border-b border-[var(--divider-subtle)] px-4">
              <button
                type="button"
                onClick={() => {
                  playTick();
                  setActiveView("home");
                }}
                className="flex items-center gap-2.5 min-w-0 text-left group"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#3B82F6] to-[#2563EB] text-white shadow-[0_0_16px_-3px_rgba(56,189,248,0.6)] ring-1 ring-[#93C5FD]/40 transition-transform group-hover:scale-105">
                  <BrainCircuit className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-extrabold tracking-tight text-[var(--text-primary)] leading-tight">
                    AlbetLearn.ai
                  </div>
                  <div className="font-mono text-[9px] font-bold uppercase tracking-[0.16em] text-[#38BDF8]/80">
                    Study RPG
                  </div>
                </div>
              </button>
            </div>

            {/* 5 Main Game Navigation Items */}
            <nav
              aria-label="Navigasi Utama"
              className="flex-1 space-y-1.5 overflow-y-auto px-3 py-4"
            >
              {primaryNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={item.testId}
                    onClick={() => {
                      playTick();
                      if (item.id === "upload") {
                        setMateriSubTab("upload");
                      }
                      setActiveView(item.id);
                    }}
                    className={`relative flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition-all ${
                      isActive
                        ? "game-tab-active"
                        : "border border-transparent text-[var(--text-secondary)] hover:border-[var(--border-subtle)] hover:bg-white/[0.04] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-[#38BDF8] shadow-[0_0_10px_#38BDF8]"
                      />
                    )}
                    <span className="inline-flex items-center gap-2.5 min-w-0">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge && (
                      <span
                        className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                          isActive
                            ? "bg-white/20 text-white"
                            : "border border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Sidebar Footer: RPG Player Rank Card + Settings */}
            <div className="space-y-2 border-t border-[var(--divider-subtle)] p-3">
              <button
                type="button"
                data-testid="player-rpg-card"
                onClick={() => {
                  playTick();
                  setRankLadderOpen(true);
                }}
                className="game-hud-panel w-full rounded-xl p-2.5 text-left transition-all hover:border-[#38BDF8]/45"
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
                        className="truncate text-xs font-extrabold leading-tight"
                        style={{ color: playerRank.tier.accentColor }}
                      >
                        {playerRank.fullLabel}
                      </span>
                      <span className="shrink-0 rounded bg-[#2563EB]/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#38BDF8]">
                        LV.{gamification.level}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                      {gamification.xp} XP
                    </div>
                  </div>
                </div>
                <div className="game-progress-track mt-2 h-1.5 w-full overflow-hidden rounded-full">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.max(5, playerRank.progressPct)}%`,
                      backgroundColor: playerRank.tier.accentColor,
                    }}
                  />
                </div>
              </button>

              <button
                type="button"
                data-testid="sidebar-settings-btn"
                onClick={() => {
                  playTick();
                  handleOpenSettings("general");
                }}
                className="flex w-full items-center gap-2.5 rounded-xl border border-transparent px-3 py-2 text-left text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--border-subtle)] hover:bg-white/[0.04] hover:text-[var(--text-primary)]"
              >
                <SlidersHorizontal className="h-4 w-4 shrink-0 text-[var(--highlight)]" />
                <span>Pengaturan</span>
              </button>
            </div>
          </aside>
        )}

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Ultra-Slim Game Resource Top HUD Bar (`h-14`, zero clipping) */}
          <header className="sticky top-0 z-30 flex h-14 min-w-0 items-center justify-between gap-2 border-b border-[var(--divider-subtle)] bg-[var(--surface-bg)]/88 px-3 backdrop-blur-md sm:px-5">
            {/* Left: Mobile/Zen Brand + Active Stage/Module Capsule */}
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveView("home")}
                aria-label="AlbetLearn.ai Beranda"
                className={`items-center gap-2 shrink-0 text-left ${
                  appearance.zenMode ? "flex" : "flex md:hidden"
                }`}
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#3B82F6] to-[#2563EB] text-white shadow-[0_0_12px_-2px_rgba(56,189,248,0.5)]">
                  <BrainCircuit className="h-4 w-4" />
                </div>
              </button>

              {modules.length > 0 ? (
                <div className="relative flex min-w-0 w-full max-w-[250px] items-center">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute left-2.5 h-2 w-2 rounded-full bg-[#38BDF8] shadow-[0_0_8px_#38BDF8]"
                  />
                  <select
                    aria-label="Pilih Modul Aktif"
                    value={activeModule?.id ?? ""}
                    onChange={(e) => {
                      if (e.target.value) {
                        handleSelectModule(e.target.value, false);
                      }
                    }}
                    className="game-hud-pill h-8 w-full max-w-[250px] cursor-pointer appearance-none truncate rounded-xl pl-6 pr-7 text-xs font-bold text-[var(--text-primary)] transition-colors hover:border-[#38BDF8]/50 focus:border-[#38BDF8] focus:outline-none"
                  >
                    {modules.map((mod) => (
                      <option key={mod.id} value={mod.id}>
                        {mod.title}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-[var(--text-muted)]" />
                </div>
              ) : (
                <span className="game-hud-pill inline-flex items-center gap-1.5 truncate max-w-[210px] rounded-xl px-2.5 py-1 text-xs font-semibold text-[var(--text-muted)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                  <span>Belum ada modul</span>
                </span>
              )}
            </div>

            {/* Right: Max 5 Compact Game HUD Controls (Cari, Streak · XP, Timer, Suara, ⋯) */}
            <div className="flex shrink-0 items-center gap-1.5">
              {/* 1. Cari (Ctrl+K, icon-only below 1280px) */}
              <button
                type="button"
                data-testid="open-command-palette-btn"
                onClick={() => {
                  playTick();
                  setCommandPaletteOpen(true);
                }}
                title="Cari cepat (Ctrl+K)"
                aria-label="Buka Pencarian Cepat Ctrl+K"
                className="game-hud-pill inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:border-[#38BDF8]/50 hover:text-[var(--text-primary)]"
              >
                <Search className="h-3.5 w-3.5 text-[var(--highlight)]" />
                <span className="hidden xl:inline">Cari</span>
                <kbd className="hidden xl:inline rounded bg-[var(--surface-bg)] px-1 py-0.5 font-mono text-[9px] text-[var(--text-muted)]">
                  Ctrl K
                </kbd>
              </button>

              {/* 2. Compact Streak · XP Resource Capsule */}
              <button
                type="button"
                data-testid="gamification-badges"
                onClick={() => {
                  playTick();
                  setRankLadderOpen(true);
                }}
                title={`Streak ${gamification.streakDays} hari · ${gamification.xp} XP`}
                aria-label={`Streak ${gamification.streakDays} hari, ${gamification.xp} XP`}
                className="game-hud-pill inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl px-2.5 font-mono text-[11px] font-bold transition-colors hover:border-[#38BDF8]/50"
              >
                <span className="inline-flex items-center gap-0.5 text-amber-400">
                  <Flame className="h-3.5 w-3.5 shrink-0 fill-current" />
                  <span>{gamification.streakDays}</span>
                </span>
                <span className="text-[var(--text-muted)]">·</span>
                <span className="text-emerald-400">{gamification.xp} XP</span>
              </button>

              {/* 3. Timer Fokus Icon (opens 25:00 popover) */}
              <PomodoroPill />

              {/* 4. Suara / Mute Icon */}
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
                className={`game-hud-pill inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors ${
                  appearance.soundEnabled
                    ? "text-[var(--highlight)] hover:border-[#38BDF8]/50"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                {appearance.soundEnabled ? (
                  <Volume2 className="h-3.5 w-3.5" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" />
                )}
              </button>

              {/* 5. Menu ⋯ (Zen Mode, Status AI Cloud, Mode Tamu / Akun, Pengaturan) */}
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
            className={`flex flex-1 flex-col ${
              !appearance.zenMode ? "pb-20 md:pb-0" : ""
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
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 pb-2 sm:px-8">
                  <div
                    role="tablist"
                    aria-label="Sub-tab Materi"
                    className="game-tab-tray inline-flex items-center gap-1 rounded-2xl p-1"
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
                          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all ${
                            active
                              ? "game-tab-active"
                              : "text-[var(--text-secondary)] hover:bg-white/[0.05] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          <span>{sub.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  {activeModule && materiSubTab !== "upload" && (
                    <span className="game-hud-pill truncate max-w-[220px] rounded-xl px-2.5 py-1 text-xs font-semibold text-[var(--text-muted)]">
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
            className="no-print fixed bottom-4 left-4 z-40 inline-flex items-center gap-1.5 rounded-full border border-[#38BDF8]/50 bg-[var(--surface-panel)]/95 px-3.5 py-2 text-xs font-bold text-[#38BDF8] shadow-xl backdrop-blur-md transition-colors hover:bg-[#2563EB] hover:text-white"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            <span>Keluar Zen (Z)</span>
          </button>
        )}

        {/* Mobile Bottom Navigation Bar: 5 Clean Icons (Beranda, Materi, Belajar, Makima, Progres) */}
        {!appearance.zenMode && (
          <nav
            aria-label="Navigasi Utama Mobile"
            data-testid="mobile-bottom-nav"
            className="no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-[var(--divider-subtle)] bg-[var(--surface-panel)]/95 px-1 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden"
          >
            {primaryNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    playTick();
                    if (item.id === "upload") setMateriSubTab("upload");
                    setActiveView(item.id);
                  }}
                  className={`relative flex min-h-[46px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 transition-all ${
                    isActive
                      ? "bg-[#2563EB]/20 text-[#38BDF8]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0.5 h-0.5 w-6 rounded-full bg-[#38BDF8] shadow-[0_0_8px_#38BDF8]"
                    />
                  )}
                  <Icon
                    className="h-4 w-4 shrink-0"
                    strokeWidth={isActive ? 2.4 : 1.9}
                  />
                  <span className="truncate max-w-full text-[10px] font-semibold leading-none">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </nav>
        )}

        {/* Settings Studio Slide-Over (4 Tabs, Auto-Save) */}
        <SettingsStudio
          open={settingsOpen}
          activeTab={settingsTab}
          onTabChange={setSettingsTab}
          onDataChanged={() => refreshDatabase()}
          onClose={() => setSettingsOpen(false)}
        />
        <RankLadderModal
          open={rankLadderOpen}
          xp={gamification.xp}
          level={gamification.level}
          streakDays={gamification.streakDays}
          streakFreezes={gamification.streakFreezes}
          earnedBadgesCount={(gamification.earnedBadges ?? []).length}
          onClose={() => setRankLadderOpen(false)}
        />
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
