"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { motion } from "framer-motion";
import { createEmptyCard } from "ts-fsrs";
import {
  BookOpen,
  BrainCircuit,
  Calculator,
  Check,
  CheckCircle2,
  FileText,
  GraduationCap,
  Heart,
  Layers,
  Lightbulb,
  Loader2,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Minus,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  Pause,
  Phone,
  PhoneOff,
  Play,
  Plus,
  Send,
  ShieldAlert,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from "lucide-react";
import { db, type Flashcard, type StudyModule } from "@/lib/db/dexie";
import {
  getBondProgress,
  getIndonesianFemaleVoices,
  resolveActiveVoiceProfile,
  unlockCompanionAudioForMobile,
  useCompanionStore,
  VOICE_PROFILE_OPTIONS,
} from "@/store/useCompanionStore";
import { useSettingsStore } from "@/store/useSettingsStore";
import {
  MAKIMA_NAME,
  type CompanionDepthPreference,
  type CompanionTriggerContext,
  type VoiceStylePreset,
} from "@/lib/companion/makimaPersona";
import {
  FALLBACK_MANIFEST,
  loadMakimaManifest,
  resolvePoseCalibration,
  resolveVisualPose,
  VISUAL_POSE_LABELS,
  type MakimaManifest,
  type PoseCalibrationEntry,
  type VisualPoseId,
} from "@/lib/companion/manifest";
import {
  domPointToCalibratedUv,
  ensureAlphaMaskLoaded,
  isSilhouetteOpaqueAtUv,
} from "@/lib/companion/alphaHitTest";
import { MakimaLiveCanvas } from "@/components/companion/MakimaLiveCanvas";
import {
  MakimaTouchEmotionFx,
  type ActiveTouchFx,
} from "@/components/companion/MakimaTouchEmotionFx";
import {
  computeAngerStageForPatience,
  computeTouchAnnoyanceDelta,
  resolveCalibratedTouchZone,
  type CalibratedTouchHit,
} from "@/lib/companion/touchZones";
import { VoiceStatusPill } from "@/components/companion/VoiceStatusPill";
import { useMakimaIdleChoreographer } from "@/lib/companion/useMakimaIdleChoreographer";
import { useVoiceCallMic } from "@/lib/companion/useVoiceCallMic";
import type { BodyTouchImpulse } from "@/lib/companion/motionPhysics";
import { RichContent } from "@/components/common/RichContent";
import {
  CHAT_ATTACHMENT_ACCEPT,
  prepareChatAttachment,
  type PreparedChatAttachment,
} from "@/lib/companion/chatAttachment";
import {
  AGENT_NAV_LABELS,
  executeAgentAction,
} from "@/lib/companion/agentActions";
import type { StepSolverResult } from "@/app/api/ai/solve-steps/route";
import { playCorrect, playTick } from "@/lib/audio/soundEngine";
import { markAiAssistanceUsed } from "@/lib/gamification/xpIntegrity";

type StudioTab = "chat" | "tools" | "studio";
type ExplainToolMode = "simpler" | "analogy" | "example";

interface MakimaAiStudioProps {
  modules: StudyModule[];
  activeModule: StudyModule | null;
  onSelectModule: (moduleId: string) => void;
  onDataUpdated: () => Promise<void>;
  streakDays: number;
  level: number;
  rankLabel: string;
  reducedMotion: boolean;
}

export function MakimaAiStudio({
  modules,
  activeModule,
  onSelectModule,
  onDataUpdated,
  streakDays,
  level,
  rankLabel,
  reducedMotion,
}: MakimaAiStudioProps) {
  const {
    bondXp,
    scalePercent,
    floatingEnabled,
    renderQuality,
    motionIntensity,
    naturalness,
    hairSpringStrength,
    depthStrength,
    eyeRimIntensity,
    lipMorphMs,
    speechAuraEnabled,
    touchPatience,
    yapSpeed,
    lastTouchedZone,
    lastZoneTouchCount,
    activeKineticGesture,
    motionMaskEnabled,
    defringeRimEnabled,
    softBottomFadeEnabled,
    autoBlinkLipSyncEnabled,
    emotionParticlesEnabled,
    voiceSource,
    lastUnmutedVoiceSource,
    geminiVoice,
    edgeVoice,
    browserVoiceUri,
    voicePreset,
    replyDepthPreference,
    voiceRate,
    voiceVolume,
    voiceNotice,
    lastActiveTtsProvider,
    yapPlayback,
    isSpeaking,
    isAudioPlaying,
    isThinking,
    voiceCallActive,
    lastCheatAlert,
    clearCheatAlert,
    emotion,
    gesture,
    pose,
    gazeHint,
    speechTone,
    annoyance,
    angerStage,
    visualPoseOverride,
    manualPoseLocked,
    testBlinkTick,
    testTalkActive,
    currentBubble,
    messages,
    chatTabs,
    activeChatTabId,
    setScalePercent,
    setFloatingEnabled,
    setRenderQuality,
    setMotionMaskEnabled,
    setEmotionParticlesEnabled,
    selectVoiceProfile,
    setBrowserVoiceUri,
    setVoicePreset,
    setYapSpeed,
    setReplyDepthPreference,
    setVoiceRate,
    setVoiceVolume,
    toggleMute,
    setVisualPoseOverride,
    expressEmotion,
    clearChat,
    createChatTab,
    switchChatTab,
    deleteChatTab,
    stopVoice,
    speakSegments,
    pauseYap,
    resumeYap,
    skipNextYapSegment,
    skipPrevYapSegment,
    stopYap,
    speakText,
    testVoice,
    retryGeminiTts,
    triggerBodyZoneReaction,
    tickAnnoyanceDecay,
    sendChat,
  } = useCompanionStore();

  const { extraction } = useSettingsStore();

  const bondProgress = useMemo(() => getBondProgress(bondXp), [bondXp]);

  const [manifest, setManifest] = useState<MakimaManifest>(FALLBACK_MANIFEST);
  const [activeTab, setActiveTab] = useState<StudioTab>("chat");
  const [panelOpen, setPanelOpen] = useState(false);
  const [subtitleDismissed, setSubtitleDismissed] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(1440);
  const [viewportHeight, setViewportHeight] = useState(860);
  const [studioFullScreen, setStudioFullScreen] = useState(false);
  const [startleTick] = useState(0);
  const [touchRipple, setTouchRipple] = useState<ActiveTouchFx | null>(null);
  const activeStageFrameRef = useRef<{ url: string; cal: PoseCalibrationEntry }>({
    url:
      FALLBACK_MANIFEST.idleFrames.idle_open_closed ??
      "/companion/makima/idle_open_closed.webp",
    cal: resolvePoseCalibration(FALLBACK_MANIFEST, "idle"),
  });

  // Chat input state (voice call & mic managed by shared half-duplex useVoiceCallMic)
  const [chatInput, setChatInput] = useState("");

  // AI Toolbox — Step-by-Step Solver
  const [solverProblem, setSolverProblem] = useState("");
  const [solverLoading, setSolverLoading] = useState(false);
  const [solverResult, setSolverResult] = useState<StepSolverResult | null>(null);
  const [solverEngine, setSolverEngine] = useState<string | null>(null);
  const [solverError, setSolverError] = useState<string | null>(null);
  const [revealedSteps, setRevealedSteps] = useState<Record<number, boolean>>({});
  const [stepAttempts, setStepAttempts] = useState<Record<number, string>>({});
  const [solverSavedOk, setSolverSavedOk] = useState(false);
  const [moduleWeakNodeTitle, setModuleWeakNodeTitle] = useState<string | undefined>(undefined);
  const [moduleDueCount, setModuleDueCount] = useState<number | undefined>(undefined);
  const [moduleNodesContext, setModuleNodesContext] = useState<
    { title: string; summary: string; masteryPct?: number; hasMisconception?: boolean }[]
  >([]);
  const [agentBannerNotice, setAgentBannerNotice] = useState<string | null>(null);

  // AI Toolbox — Instant Explainer & Analogy -> Save to Flashcard
  const [explainText, setExplainText] = useState("");
  const [explainMode, setExplainMode] = useState<ExplainToolMode>("simpler");
  const [explainLoading, setExplainLoading] = useState(false);
  const [explainResult, setExplainResult] = useState<{
    keyTakeaway: string;
    markdown: string;
  } | null>(null);
  const [explainEngine, setExplainEngine] = useState<string | null>(null);
  const [explainError, setExplainError] = useState<string | null>(null);
  const [savedFlashcardOk, setSavedFlashcardOk] = useState(false);
  const [teacherMode, setTeacherMode] = useState(true);
  const [pendingAttachment, setPendingAttachment] =
    useState<PreparedChatAttachment | null>(null);
  const [attachmentLoadingMsg, setAttachmentLoadingMsg] = useState<string | null>(
    null
  );
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const chatFileInputRef = useRef<HTMLInputElement>(null);
  const [browserVoices, setBrowserVoices] = useState<
    { uri: string; name: string; lang: string }[]
  >([]);

  useEffect(() => {
    let active = true;
    const syncBrowserVoices = () => {
      if (typeof window === "undefined") return;
      const list = getIndonesianFemaleVoices().map((v) => ({
        uri: v.voiceURI,
        name: v.name,
        lang: v.lang,
      }));
      if (active) setBrowserVoices(list);
    };
    syncBrowserVoices();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.addEventListener?.(
        "voiceschanged",
        syncBrowserVoices
      );
      return () => {
        active = false;
        window.speechSynthesis.removeEventListener?.(
          "voiceschanged",
          syncBrowserVoices
        );
      };
    }
    return () => {
      active = false;
    };
  }, [activeTab]);

  // Refs
  const chatEndRef = useRef<HTMLDivElement>(null);
  const dragVelocityRef = useRef({ x: 0, y: 0 });
  const touchImpulseRef = useRef<{
    seq: number;
    impulse: BodyTouchImpulse | null;
  }>({ seq: 0, impulse: null });
  const headRubAccumRef = useRef({ lastX: 0, dist: 0, lastFiredAt: 0 });
  const touchRippleTimerRef = useRef<number | null>(null);
  const stageGlowRef = useRef<HTMLDivElement>(null);
  const audioBarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void useCompanionStore.persist.rehydrate();
    let active = true;
    void loadMakimaManifest().then((loaded) => {
      if (active) {
        setManifest(loaded);
        const initUrl =
          loaded.idleFrames.idle_open_closed ??
          "/companion/makima/idle_open_closed.webp";
        activeStageFrameRef.current = {
          url: initUrl,
          cal: resolvePoseCalibration(loaded, "idle"),
        };
        ensureAlphaMaskLoaded(initUrl);
      }
    });
    const syncW = () => {
      const vv = window.visualViewport;
      setViewportWidth(Math.round(vv?.width ?? window.innerWidth));
      setViewportHeight(Math.round(vv?.height ?? window.innerHeight));
    };
    syncW();
    window.addEventListener("resize", syncW);
    window.visualViewport?.addEventListener("resize", syncW);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setStudioFullScreen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      active = false;
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", syncW);
      window.visualViewport?.removeEventListener("resize", syncW);
    };
  }, []);

  // Shared Living Idle Choreographer inside Makima AI Studio (weighted anti-repeat stance rotation)
  const studioAutoIdlePose = useMakimaIdleChoreographer({
    enabled: true,
    minIntervalMs: 18_000,
    maxIntervalMs: 30_000,
    includeAlt: true,
    naturalness,
    reducedMotion,
    pauseWhenChatOpen: false,
  });

  useEffect(() => {
    if (panelOpen && activeTab === "chat") {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages.length, activeTab, panelOpen]);

  // Re-show subtle subtitle automatically whenever Makima speaks a new line
  const lastBubbleRef = useRef(currentBubble);
  useEffect(() => {
    if (currentBubble && currentBubble !== lastBubbleRef.current) {
      lastBubbleRef.current = currentBubble;
      const t = window.setTimeout(() => setSubtitleDismissed(false), 0);
      return () => window.clearTimeout(t);
    }
  }, [currentBubble]);

  useEffect(() => {
    return () => {
      if (touchRippleTimerRef.current) {
        window.clearTimeout(touchRippleTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!activeModule?.id) {
      Promise.resolve().then(() => {
        if (!active) return;
        setModuleWeakNodeTitle(undefined);
        setModuleDueCount(undefined);
        setModuleNodesContext([]);
      });
      return () => {
        active = false;
      };
    }
    const nowMs = Date.now();
    Promise.all([
      db.nodes.where("moduleId").equals(activeModule.id).toArray(),
      db.flashcards.where("moduleId").equals(activeModule.id).toArray(),
    ])
      .then(([modNodes, modCards]) => {
        if (!active) return;
        const weakest = [...modNodes].sort(
          (a, b) => a.masteryScore - b.masteryScore
        )[0];
        const dueCount = modCards.filter(
          (c) => new Date(c.due).getTime() <= nowMs || c.reps === 0
        ).length;
        setModuleWeakNodeTitle(weakest?.title);
        setModuleDueCount(dueCount);
        setModuleNodesContext(
          modNodes.slice(0, 18).map((n) => ({
            title: n.title,
            summary: (n.microLesson || n.summary || n.title).slice(0, 600),
            masteryPct: Math.round(n.masteryScore * 100),
            hasMisconception: Boolean(n.hasMisconception),
          }))
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeModule?.id]);

  const contextPayload: CompanionTriggerContext = useMemo(
    () => ({
      moduleTitle: activeModule?.title,
      moduleSummary: activeModule?.summary,
      currentNodeTitle: moduleWeakNodeTitle,
      dueCount: moduleDueCount,
      moduleNodes: moduleNodesContext,
      sourceExcerpt: activeModule?.sourceText?.slice(0, 7500),
      availableModules: modules.slice(0, 18).map((m) => ({
        id: m.id,
        title: m.title,
        nodeCount: m.nodeCount,
      })),
      activeMode: "ai-studio",
      streakDays,
      level,
      rankLabel,
    }),
    [
      activeModule?.sourceText,
      activeModule?.summary,
      activeModule?.title,
      level,
      moduleDueCount,
      moduleNodesContext,
      moduleWeakNodeTitle,
      modules,
      rankLabel,
      streakDays,
    ]
  );

  const clearStudioChatInput = useCallback(() => {
    setChatInput("");
  }, []);

  const {
    isListening,
    isTranscribing,
    isEchoGuarding,
    liveTranscript,
    micLevel,
    voiceEngine,
    callError,
    toggleVoiceCall: handleToggleVoiceCall,
    toggleMic: handleToggleMic,
    commitNow: handleCommitVoiceNow,
    bargeIn: handleBargeIn,
  } = useVoiceCallMic({
    ownerId: "makima-studio",
    isOwnerActive: true,
    contextPayload,
    greetingText:
      "Kita sudah di ruang khusus sekarang… mau membedah materi dengan tenang, atau sekadar berbicara dulu?",
    onBeforeSendTranscript: clearStudioChatInput,
  });

  const handleAttachChatFile = async (file: File | null | undefined) => {
    if (!file) return;
    setAttachmentError(null);
    setAttachmentLoadingMsg(`Membaca "${file.name}"...`);
    try {
      const prepared = await prepareChatAttachment(file, (detail) =>
        setAttachmentLoadingMsg(detail)
      );
      setPendingAttachment(prepared);
      setTeacherMode(true);
      playTick();
    } catch (err) {
      setAttachmentError(
        err instanceof Error ? err.message : "Gagal membaca file lampiran."
      );
    } finally {
      setAttachmentLoadingMsg(null);
    }
  };

  const handleSendStudioMessage = (
    overrideText?: string,
    extraOpts?: { forceMode?: "chat" | "explain" | "deep_yap"; teacherMode?: boolean }
  ) => {
    unlockCompanionAudioForMobile();
    const textToSend = (overrideText ?? chatInput).trim();
    const attachmentToSend = pendingAttachment ?? undefined;
    if ((!textToSend && !attachmentToSend) || isThinking) return;
    if (overrideText === undefined) setChatInput("");
    setPendingAttachment(null);
    setAttachmentError(null);
    void sendChat(textToSend, contextPayload, {
      teacherMode: extraOpts?.teacherMode ?? teacherMode,
      forceMode: extraOpts?.forceMode,
      attachment: attachmentToSend,
    });
  };

  const fireStageZoneTouch = useCallback(
    (
      hit: CalibratedTouchHit,
      normX: number,
      normYTop: number,
      calibratedUv?: { u: number; v: number }
    ) => {
      const delta = computeTouchAnnoyanceDelta(hit.zoneId, {
        patience: touchPatience,
        isRapidSpam: false,
        isHeadpat: hit.isHeadpat,
      });
      const predictedAnnoyance = Math.max(0, Math.min(100, annoyance + delta));
      const predictedStage = computeAngerStageForPatience(
        predictedAnnoyance,
        touchPatience
      );
      const willShakeAnger = angerStage >= 3 || predictedStage >= 3;

      touchImpulseRef.current = {
        seq: touchImpulseRef.current.seq + 1,
        impulse: {
          u: calibratedUv?.u ?? hit.uvPoint.u,
          v: calibratedUv?.v ?? hit.uvPoint.v,
          kind: hit.touchKind,
          area: hit.area,
          radius: hit.touchRadius,
          strength: hit.forceStrength,
          accentHex: willShakeAnger ? "#EF4444" : hit.accentHex,
          triggerBlink: hit.triggerBlink,
          cozyBlink: hit.cozyBlink && predictedStage < 2,
          blushBoost: predictedStage >= 3 ? 0.1 : hit.blushBoost,
          angerShake: willShakeAnger,
        },
      };

      const rippleId = Date.now();
      setTouchRipple({
        id: rippleId,
        zone: hit.zone,
        xPct: Math.max(12, Math.min(88, normX * 100)),
        yPct: Math.max(10, Math.min(88, normYTop * 100)),
        accentHex: willShakeAnger ? "#EF4444" : hit.accentHex,
      });
      if (touchRippleTimerRef.current) {
        window.clearTimeout(touchRippleTimerRef.current);
      }
      touchRippleTimerRef.current = window.setTimeout(() => {
        setTouchRipple(null);
      }, 360);

      void triggerBodyZoneReaction(hit, { context: contextPayload });
    },
    [angerStage, annoyance, contextPayload, touchPatience, triggerBodyZoneReaction]
  );

  useEffect(() => {
    if (annoyance <= 0 && angerStage === 0) return;
    const id = window.setInterval(() => {
      tickAnnoyanceDecay();
    }, 1000);
    return () => window.clearInterval(id);
  }, [angerStage, annoyance, tickAnnoyanceDecay]);

  const handleStageFrameChange = useCallback(
    (url: string, cal: PoseCalibrationEntry) => {
      activeStageFrameRef.current = { url, cal };
      ensureAlphaMaskLoaded(url);
    },
    []
  );

  const isTypingStudioChat =
    activeTab === "chat" && chatInput.trim().length > 0 && !isSpeaking && !isThinking;

  const activeVisualPose: VisualPoseId = useMemo(() => {
    if (visualPoseOverride) return visualPoseOverride;
    if (isTypingStudioChat) return "think_alt";
    return resolveVisualPose({
      pose,
      gesture,
      emotion,
      speechTone,
      isThinking,
      isSpeaking: isSpeaking || testTalkActive,
      audioPlaying: isAudioPlaying || testTalkActive,
      visualPoseOverride,
      autoIdlePose: studioAutoIdlePose,
    });
  }, [
    emotion,
    gesture,
    isAudioPlaying,
    isSpeaking,
    isThinking,
    isTypingStudioChat,
    pose,
    speechTone,
    studioAutoIdlePose,
    testTalkActive,
    visualPoseOverride,
  ]);

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const mapped = domPointToCalibratedUv(
      e.clientX,
      e.clientY,
      rect,
      activeStageFrameRef.current.cal
    );
    if (
      !isSilhouetteOpaqueAtUv(
        activeStageFrameRef.current.url,
        mapped.calU,
        mapped.calV
      )
    ) {
      headRubAccumRef.current.dist = 0;
      headRubAccumRef.current.lastX = 0;
      return;
    }

    // Gentle back-and-forth pointer stroke over Makima's head = cozy Headpat!
    if (mapped.normYTop <= 0.24 && mapped.normX >= 0.26 && mapped.normX <= 0.74) {
      const rub = headRubAccumRef.current;
      const dx = rub.lastX > 0 ? Math.abs(e.clientX - rub.lastX) : 0;
      rub.lastX = e.clientX;
      if (dx > 1 && dx < 55) {
        rub.dist += dx;
      }
      const now = Date.now();
      if (rub.dist >= 85 && now - rub.lastFiredAt > 2400) {
        rub.dist = 0;
        rub.lastFiredAt = now;
        playTick();
        const hit = resolveCalibratedTouchZone(mapped.normX, mapped.normYTop, {
          visualPose: activeVisualPose,
          isHeadpatRub: true,
          isMobile: viewportWidth < 768,
        });
        fireStageZoneTouch(hit, mapped.normX, mapped.normYTop, {
          u: mapped.calU,
          v: mapped.calV,
        });
      }
    } else {
      headRubAccumRef.current.dist = 0;
      headRubAccumRef.current.lastX = 0;
    }
  };

  const handleStageBodyClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mapped = domPointToCalibratedUv(
      e.clientX,
      e.clientY,
      rect,
      activeStageFrameRef.current.cal
    );
    // Alpha hit-testing: ignore clicks on transparent margin outside silhouette
    if (
      !isSilhouetteOpaqueAtUv(
        activeStageFrameRef.current.url,
        mapped.calU,
        mapped.calV
      )
    ) {
      return;
    }

    playTick();

    const storeSnap = useCompanionStore.getState();
    const hit = resolveCalibratedTouchZone(mapped.normX, mapped.normYTop, {
      visualPose: activeVisualPose,
      isHeadpatRub: false,
      isMobile: viewportWidth < 768,
      lastZoneId: storeSnap.lastTouchedZone,
      lastTouchAgeMs: Date.now() - (storeSnap.lastDisturbAt || 0),
    });
    fireStageZoneTouch(hit, mapped.normX, mapped.normYTop, {
      u: mapped.calU,
      v: mapped.calV,
    });
  };

  const handleGlowFrame = useCallback((cssRgba: string) => {
    if (stageGlowRef.current) {
      stageGlowRef.current.style.background = `radial-gradient(circle at 50% 48%, ${cssRgba} 0%, rgba(6,13,31,0) 70%)`;
    }
  }, []);

  const handleAudioLevelFrame = useCallback((lvl: number) => {
    if (audioBarRef.current) {
      const pct = Math.min(100, Math.round(lvl * 100));
      audioBarRef.current.style.width = `${Math.max(4, pct)}%`;
      audioBarRef.current.style.opacity = lvl > 0.04 ? "1" : "0.28";
    }
  }, []);

  const handleRunSolver = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = solverProblem.trim();
    if (trimmed.length < 6 || solverLoading) return;
    setSolverLoading(true);
    setSolverError(null);
    setRevealedSteps({});
    setStepAttempts({});
    setSolverSavedOk(false);
    try {
      const res = await fetch("/api/ai/solve-steps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          problemText: trimmed,
          moduleTitle: activeModule?.title,
          subjectDomain: activeModule?.subjectDomain ?? "auto",
          language: extraction.language,
        }),
      });
      const data = (await res.json()) as {
        solution?: StepSolverResult;
        meta?: { engineLabel?: string };
        error?: string;
      };
      if (!res.ok || !data.solution) {
        throw new Error(data.error || "Gagal membedah soal.");
      }
      setSolverResult(data.solution);
      setSolverEngine(data.meta?.engineLabel ?? "AI Solver");
      markAiAssistanceUsed("step_solver");
      playCorrect(2);
    } catch (err) {
      setSolverError(
        err instanceof Error ? err.message : "Gagal membedah soal."
      );
    } finally {
      setSolverLoading(false);
    }
  };

  const handleSaveSolverToFlashcard = async () => {
    if (!solverResult || !activeModule) return;
    const now = new Date();
    const nowMs = now.getTime();
    const empty = createEmptyCard(now);
    const modNodes = await db.nodes
      .where("moduleId")
      .equals(activeModule.id)
      .toArray();
    const card: Flashcard = {
      id: `${activeModule.id}__solver_${nowMs}`,
      moduleId: activeModule.id,
      nodeId: modNodes[0]?.id ?? `${activeModule.id}__node-1`,
      front: solverProblem.trim().slice(0, 220),
      back: `${solverResult.finalTakeaway}\n\n${solverResult.steps
        .map((s) => `${s.stepNumber}. **${s.title}**: ${s.expectedSolution}`)
        .join("\n")
        .slice(0, 600)}`,
      hint: solverResult.steps[0]?.hint,
      tags: ["solver", "ai-studio"],
      due: empty.due,
      stability: empty.stability,
      difficulty: empty.difficulty,
      scheduled_days: empty.scheduled_days,
      learning_steps: empty.learning_steps,
      reps: empty.reps,
      lapses: empty.lapses,
      state: empty.state,
      createdAt: nowMs,
      updatedAt: nowMs,
    };
    await db.transaction("rw", [db.flashcards, db.modules], async () => {
      await db.flashcards.put(card);
      const count = await db.flashcards
        .where("moduleId")
        .equals(activeModule.id)
        .count();
      await db.modules.update(activeModule.id, {
        flashcardCount: count,
        updatedAt: nowMs,
      });
    });
    setSolverSavedOk(true);
    playCorrect(1);
    await onDataUpdated();
  };

  const handleRunExplain = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = explainText.trim();
    if (trimmed.length < 4 || explainLoading) return;
    setExplainLoading(true);
    setExplainError(null);
    setSavedFlashcardOk(false);
    try {
      const res = await fetch("/api/ai/explain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topicTitle: activeModule?.title ?? "Konsep Belajar",
          content: trimmed,
          mode: explainMode,
          subjectDomain: activeModule?.subjectDomain ?? "auto",
          language: extraction.language,
        }),
      });
      const data = (await res.json()) as {
        explanation?: { keyTakeaway: string; markdown: string };
        meta?: { engineLabel?: string };
        error?: string;
      };
      if (!res.ok || !data.explanation) {
        throw new Error(data.error || "Penjelasan belum dapat dibuat.");
      }
      setExplainResult(data.explanation);
      setExplainEngine(data.meta?.engineLabel ?? "AI Explainer");
      markAiAssistanceUsed("ai_explainer");
      playCorrect(1);
    } catch (err) {
      setExplainError(
        err instanceof Error ? err.message : "Gagal membuat penjelasan."
      );
    } finally {
      setExplainLoading(false);
    }
  };

  const handleSaveExplainToFlashcard = async () => {
    if (!explainResult || !activeModule) return;
    const now = new Date();
    const nowMs = now.getTime();
    const empty = createEmptyCard(now);
    const modNodes = await db.nodes
      .where("moduleId")
      .equals(activeModule.id)
      .toArray();
    const card: Flashcard = {
      id: `${activeModule.id}__aistudio_${nowMs}`,
      moduleId: activeModule.id,
      nodeId: modNodes[0]?.id ?? `${activeModule.id}__node-1`,
      front: `Jelaskan inti dari: "${explainText.trim().slice(0, 140)}"`,
      back: `${explainResult.keyTakeaway}\n\n${explainResult.markdown.slice(0, 420)}`,
      tags: ["ai-studio"],
      due: empty.due,
      stability: empty.stability,
      difficulty: empty.difficulty,
      scheduled_days: empty.scheduled_days,
      learning_steps: empty.learning_steps,
      reps: empty.reps,
      lapses: empty.lapses,
      state: empty.state,
      createdAt: nowMs,
      updatedAt: nowMs,
    };
    await db.transaction("rw", [db.flashcards, db.modules], async () => {
      await db.flashcards.put(card);
      const count = await db.flashcards
        .where("moduleId")
        .equals(activeModule.id)
        .count();
      await db.modules.update(activeModule.id, {
        flashcardCount: count,
        updatedAt: nowMs,
      });
    });
    setSavedFlashcardOk(true);
    await onDataUpdated();
  };

  // Full-stage responsive 9:16 portrait sizing tailored for both Mobile and Desktop full-bleed viewport
  const aspect =
    manifest.canvasSize.width / Math.max(1, manifest.canvasSize.height);
  const isMobileVp = viewportWidth < 768;
  const isDesktopVp = viewportWidth >= 1024;
  const chromeHeight = studioFullScreen
    ? 124
    : isMobileVp
      ? 236
      : 186;
  const availableStageWidth = studioFullScreen
    ? Math.max(240, viewportWidth - 24)
    : isDesktopVp
      ? Math.max(300, viewportWidth - 236 - (panelOpen ? 444 : 0) - 48)
      : Math.max(240, viewportWidth - 24);
  const maxFullHeight = Math.max(280, viewportHeight - chromeHeight);
  const maxHeightFromWidth = Math.floor(availableStageWidth / Math.max(0.32, aspect));
  const maxUsableHeight = Math.min(maxFullHeight, maxHeightFromWidth);
  const baseStageHeight = Math.round(maxUsableHeight * 0.92);
  const maxStudioScalePct = Math.max(
    140,
    Math.min(260, Math.round((maxUsableHeight / Math.max(200, baseStageHeight)) * 115))
  );
  const userScaleFactor = Math.max(0.65, Math.min(1.25, scalePercent / 100));
  const stageHeight = Math.max(
    240,
    Math.min(maxUsableHeight, Math.round(baseStageHeight * userScaleFactor))
  );
  const stageWidth = Math.min(
    availableStageWidth,
    Math.round(stageHeight * aspect)
  );
  const isMuted = voiceSource === "mute";

  const quickStudyChips = useMemo(
    () =>
      activeModule
        ? [
            `Ringkas inti "${activeModule.title}"`,
            `Uji 1 soal cepat`,
            `Beri analogi sederhana`,
            `Apa jebakan ujian utama?`,
          ]
        : [
            "Bantu fokus 5 menit",
            "Tips hafalan cepat H-1",
            "Semangati aku belajar",
            "Cara kerja FSRS singkat",
          ],
    [activeModule]
  );

  const openPanelToTab = (tab: StudioTab) => {
    playTick();
    setActiveTab(tab);
    setPanelOpen(true);
  };

  return (
    <div
      data-testid="makima-ai-studio-page"
      className="relative flex w-full flex-1 flex-col overflow-hidden h-[calc(100dvh-56px-62px-env(safe-area-inset-bottom))] md:h-[calc(100dvh-56px)] lg:flex-row"
    >
      {/* Compact Non-Blocking Voice Status Pill (only when chat panel closed) */}
      {!panelOpen && (
        <VoiceStatusPill
          rightOffsetPx={isMobileVp ? 12 : 16}
          bottomOffsetPx={isMobileVp ? 148 : 88}
          reducedMotion={reducedMotion}
        />
      )}

      {/* FULL-STAGE MAKIMA HERO VIEWPORT (100% width by default on Desktop & Mobile; shares nicely when Desktop chat opens) */}
      <section
        data-testid="ai-studio-character-stage"
        data-fullscreen={studioFullScreen ? "true" : "false"}
        data-chat-open={panelOpen ? "true" : "false"}
        className={
          studioFullScreen
            ? "fixed inset-0 z-[75] flex flex-col justify-between overflow-hidden bg-[var(--surface-bg)] px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6"
            : "relative flex min-h-0 min-w-0 flex-1 flex-col justify-between overflow-hidden bg-[var(--surface-bg)] px-3 py-3 sm:px-6 sm:py-4"
        }
      >
        {/* Minimal Floating Top Strip: Status Left, Chat & Controls Right */}
        <div className="relative z-20 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-panel)]/90 px-3 py-1.5 backdrop-blur-sm">
              <span className="relative flex h-2 w-2 shrink-0">
                {(isAudioPlaying || testTalkActive || isListening) && !reducedMotion && (
                  <span
                    className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${
                      isListening ? "bg-[var(--status-ok)]" : "bg-[var(--highlight)]"
                    }`}
                  />
                )}
                <span
                  className={`relative inline-flex h-2 w-2 rounded-full ${
                    isListening
                      ? "bg-[var(--status-ok)]"
                      : isAudioPlaying || testTalkActive
                        ? "bg-[var(--highlight)]"
                        : isThinking || isTranscribing
                          ? "animate-pulse bg-[var(--status-warn)]"
                          : "bg-[var(--status-ok)]"
                  }`}
                />
              </span>
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                {MAKIMA_NAME}
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                ·{" "}
                {isListening
                  ? "Mendengarkan"
                  : isTranscribing || isThinking
                    ? "Berpikir…"
                    : isAudioPlaying || testTalkActive
                      ? "Berbicara"
                      : VISUAL_POSE_LABELS[activeVisualPose]}
              </span>
            </div>

            <span
              data-testid="makima-bond-badge"
              title={`Bond XP: ${bondProgress.bondXp}`}
              className="hidden sm:inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-panel)]/85 px-2.5 py-1 font-mono text-[11px] tabular-nums text-[var(--text-secondary)]"
            >
              <Heart className="h-3 w-3 fill-rose-400 text-rose-400" aria-hidden="true" />
              <span>Lv.{bondProgress.level}</span>
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              data-testid="studio-open-voice-settings-btn"
              onClick={() => openPanelToTab("studio")}
              aria-label="Pengaturan suara dan gaya Makima"
              title="Pengaturan suara & gaya"
              className="inline-flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)]/90 text-[var(--text-secondary)] backdrop-blur-sm transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <Sliders className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="studio-fullscreen-btn"
              onClick={() => {
                playTick();
                setStudioFullScreen((prev) => !prev);
              }}
              aria-label={
                studioFullScreen ? "Keluar layar penuh" : "Tampilan layar penuh"
              }
              title={studioFullScreen ? "Keluar layar penuh (Esc)" : "Layar penuh"}
              className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)]/90 text-[var(--text-secondary)] backdrop-blur-sm transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              {studioFullScreen ? (
                <Minimize2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              data-testid="studio-toggle-chat-btn"
              aria-expanded={panelOpen}
              onClick={() => {
                playTick();
                setPanelOpen((prev) => {
                  const next = !prev;
                  if (next) setStudioFullScreen(false);
                  return next;
                });
              }}
              className={`inline-flex h-11 sm:h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold backdrop-blur-sm transition-colors ${
                panelOpen
                  ? "border-[var(--accent-bg)] bg-[var(--accent-soft)] text-[var(--highlight)]"
                  : "border-[var(--border-subtle)] bg-[var(--surface-panel)]/90 text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              }`}
            >
              {panelOpen ? (
                <>
                  <PanelRightClose className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Tutup Chat</span>
                </>
              ) : (
                <>
                  <PanelRightOpen className="h-4 w-4" aria-hidden="true" />
                  <span>Chat</span>
                  {messages.length > 0 && (
                    <span className="rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--highlight)]">
                      {messages.length}
                    </span>
                  )}
                </>
              )}
            </button>
          </div>
        </div>

        {/* Calm Atmospheric Radial Backdrop */}
        <div
          ref={stageGlowRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 top-10 bottom-16 mx-auto max-w-xl rounded-full blur-3xl transition-colors"
          style={{
            background:
              "radial-gradient(circle at 50% 48%, rgba(56, 189, 248, 0.18) 0%, rgba(15,20,25,0) 70%)",
          }}
        />
        {emotionParticlesEnabled && !reducedMotion && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden"
          >
            {[
              { left: "18%", top: "24%", size: 8, dur: 6.4 },
              { left: "80%", top: "28%", size: 6, dur: 7.6 },
              { left: "24%", top: "62%", size: 5, dur: 5.9 },
              { left: "76%", top: "58%", size: 7, dur: 8.2 },
            ].map((b, i) => (
              <motion.span
                key={i}
                style={{
                  left: b.left,
                  top: b.top,
                  width: b.size,
                  height: b.size,
                }}
                animate={{
                  y: [0, -12, 0],
                  opacity: [0.12, 0.36, 0.12],
                }}
                transition={{
                  duration: b.dur,
                  repeat: Infinity,
                  delay: i * 0.9,
                  ease: "easeInOut",
                }}
                className="absolute rounded-full bg-[var(--highlight)] blur-[1.5px]"
              />
            ))}
          </div>
        )}

        {/* Full-Scale Interactive Makima Live Canvas */}
        <div className="relative z-10 flex min-h-0 flex-1 flex-col items-center justify-end">
          <div
            data-testid="ai-studio-body-hitbox"
            data-anger-stage={angerStage}
            data-annoyance={Math.round(annoyance)}
            onClick={handleStageBodyClick}
            onPointerMove={handleStagePointerMove}
            onPointerLeave={() => {
              headRubAccumRef.current.dist = 0;
              headRubAccumRef.current.lastX = 0;
            }}
            style={{ width: stageWidth, height: stageHeight }}
            className="relative cursor-pointer select-none"
          >
            <MakimaLiveCanvas
              manifest={manifest}
              width={stageWidth}
              height={stageHeight}
              visualPose={activeVisualPose}
              manualPoseLocked={manualPoseLocked}
              emotion={emotion}
              gesture={gesture}
              speechTone={speechTone}
              gazeHint={gazeHint}
              angerStage={angerStage}
              annoyance={annoyance}
              isSpeaking={isAudioPlaying || testTalkActive}
              renderQuality={renderQuality}
              motionIntensity={motionIntensity}
              naturalness={naturalness}
              hairSpringStrength={hairSpringStrength}
              depthStrength={depthStrength}
              eyeRimIntensity={eyeRimIntensity}
              lipMorphMs={lipMorphMs}
              speechAuraEnabled={speechAuraEnabled}
              lastTouchedZone={lastTouchedZone}
              lastZoneCount={lastZoneTouchCount}
              motionMaskEnabled={motionMaskEnabled}
              defringeRimEnabled={defringeRimEnabled}
              softBottomFade={softBottomFadeEnabled ? 0.38 : 0}
              floatingEnabled={floatingEnabled}
              autoBlinkLipSync={autoBlinkLipSyncEnabled}
              reducedMotion={reducedMotion}
              testBlinkTick={testBlinkTick}
              testTalkActive={testTalkActive}
              startleTick={startleTick}
              activeKineticGesture={activeKineticGesture}
              dragVelocityRef={dragVelocityRef}
              touchImpulseRef={touchImpulseRef}
              onActiveFrameChange={handleStageFrameChange}
              onGlowColorFrame={handleGlowFrame}
              onAudioLevelFrame={handleAudioLevelFrame}
            />

            <MakimaTouchEmotionFx
              touchFx={touchRipple}
              visualPose={isThinking ? "think" : activeVisualPose}
              emotion={emotion}
              gesture={gesture}
              speechTone={speechTone}
              angerStage={angerStage}
              enabled={emotionParticlesEnabled}
              reducedMotion={reducedMotion}
              testIdPrefix="ai-studio"
            />
          </div>
        </div>

        {/* Bottom Floating Subtitle (clean, dismissible) + Ultra-Simple Action Pill */}
        <div className="relative z-20 mx-auto flex w-full max-w-lg flex-col items-center gap-2 pt-2">
          {/* Active Voice Call Live Strip (visible directly on stage even when chat is hidden!) */}
          {voiceCallActive && (
            <div className="flex w-full items-center justify-between gap-2 rounded-2xl border border-[var(--status-ok)]/35 bg-[var(--surface-panel)]/92 px-3.5 py-2 text-xs backdrop-blur-md">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    isListening
                      ? "animate-ping bg-[var(--status-ok)]"
                      : isTranscribing || isThinking
                        ? "animate-pulse bg-[var(--status-warn)]"
                        : "bg-[var(--highlight)]"
                  }`}
                />
                <span className="truncate font-medium text-[var(--text-primary)]">
                  {isTranscribing
                    ? "Mengirim suara…"
                    : isListening
                      ? liveTranscript || "Silakan bicara…"
                      : isThinking
                        ? "Menyiapkan jawaban…"
                        : isSpeaking || isAudioPlaying
                          ? "Makima berbicara…"
                          : isEchoGuarding
                            ? "Menyiapkan mikrofon…"
                            : "Telepon aktif"}
                </span>
                {isListening && (
                  <span
                    aria-hidden="true"
                    className="inline-flex h-3.5 shrink-0 items-end gap-0.5"
                  >
                    {[0.4, 0.8, 1.0, 0.6].map((mul, idx) => (
                      <span
                        key={idx}
                        style={{
                          height: `${Math.max(
                            24,
                            Math.min(100, Math.round((0.2 + micLevel * 0.95) * mul * 100))
                          )}%`,
                        }}
                        className="w-0.5 rounded-full bg-[var(--status-ok)] transition-[height] duration-75"
                      />
                    ))}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {isListening && (
                  <button
                    type="button"
                    onClick={handleCommitVoiceNow}
                    className="rounded-lg bg-[var(--status-ok-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--status-ok)]"
                  >
                    Kirim
                  </button>
                )}
                {(isSpeaking || isAudioPlaying || isThinking) && (
                  <button
                    type="button"
                    onClick={handleBargeIn}
                    className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[var(--highlight)]"
                  >
                    Potong
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Live Yap Mini-Lecture Controls OR Clean 2-line Subtitle */}
          {yapPlayback?.active ? (
            <div
              data-testid="studio-yap-controls"
              className="w-full space-y-2 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)]/92 px-3.5 py-2.5 text-xs backdrop-blur-md"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-mono text-[11px] font-semibold text-[var(--highlight)]">
                  Babak {yapPlayback.currentIndex + 1}/{yapPlayback.total} · {yapPlayback.currentLabel}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      playTick();
                      skipPrevYapSegment();
                    }}
                    disabled={yapPlayback.currentIndex <= 0}
                    aria-label="Bagian sebelumnya"
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-primary)] disabled:opacity-35"
                  >
                    <SkipBack className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    data-testid="studio-yap-pause-btn"
                    onClick={() => {
                      playTick();
                      if (yapPlayback.paused) resumeYap();
                      else pauseYap();
                    }}
                    aria-label={yapPlayback.paused ? "Lanjutkan" : "Jeda"}
                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--accent-bg)] px-2.5 text-[11px] font-semibold text-[var(--accent-fg)]"
                  >
                    {yapPlayback.paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                    <span>{yapPlayback.paused ? "Lanjut" : "Jeda"}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="studio-yap-speed-btn"
                    onClick={() => {
                      playTick();
                      const nextSpeed = yapSpeed < 1.2 ? 1.25 : yapSpeed < 1.45 ? 1.5 : 1.0;
                      setYapSpeed(nextSpeed);
                    }}
                    className="inline-flex h-7 items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2 font-mono text-[10px] font-semibold tabular-nums text-[var(--text-primary)]"
                  >
                    {yapSpeed.toFixed(yapSpeed === 1.25 ? 2 : 1)}×
                  </button>
                  <button
                    type="button"
                    data-testid="studio-yap-skip-btn"
                    onClick={() => {
                      playTick();
                      skipNextYapSegment();
                    }}
                    aria-label="Lewati bagian"
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--highlight)]"
                  >
                    <SkipForward className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    data-testid="studio-yap-stop-btn"
                    onClick={() => {
                      playTick();
                      stopYap();
                    }}
                    aria-label="Hentikan"
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:text-[var(--status-danger)]"
                  >
                    <Square className="h-2.5 w-2.5" />
                  </button>
                </div>
              </div>
              <p
                data-testid="studio-yap-subtitle"
                className="line-clamp-2 text-xs leading-relaxed text-[var(--text-primary)]"
              >
                {yapPlayback.currentText}
              </p>
            </div>
          ) : (
            currentBubble &&
            !subtitleDismissed && (
              <div className="flex w-full items-start gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)]/88 px-3.5 py-2 text-xs leading-relaxed text-[var(--text-primary)] backdrop-blur-md">
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2">{currentBubble}</p>
                  <div className="mt-1.5 h-1 w-16 overflow-hidden rounded-full bg-[var(--ring-track)]">
                    <div
                      ref={audioBarRef}
                      className="h-full rounded-full bg-[var(--highlight)] transition-all duration-75"
                      style={{ width: "6%", opacity: 0.28 }}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSubtitleDismissed(true)}
                  aria-label="Sembunyikan teks dialog"
                  className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )
          )}

          {callError && !panelOpen && (
            <div className="w-full rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger-soft)] px-3 py-1.5 text-center text-xs text-[var(--status-danger)]">
              {callError}
            </div>
          )}

          {/* Clean Floating 4-Control Dock (1 Primary CTA: Telepon + Mic + Mute + Chat) */}
          <div className="inline-flex items-center gap-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)]/95 p-1.5 shadow-xl backdrop-blur-md">
            <button
              type="button"
              data-testid="ai-studio-voice-call-btn"
              onClick={handleToggleVoiceCall}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-xs font-semibold transition-colors ${
                voiceCallActive
                  ? "bg-[var(--status-danger)] text-white hover:brightness-110"
                  : "bg-[var(--accent-bg)] text-[var(--accent-fg)] hover:brightness-110"
              }`}
            >
              {voiceCallActive ? (
                <>
                  <PhoneOff className="h-4 w-4" aria-hidden="true" />
                  <span>Akhiri</span>
                </>
              ) : (
                <>
                  <Phone className="h-4 w-4" aria-hidden="true" />
                  <span>Telepon</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleToggleMic}
              aria-label={isListening ? "Hentikan mikrofon" : "Bicara sekali"}
              title={isListening ? "Hentikan mikrofon" : "Bicara singkat"}
              className={`flex h-11 w-11 items-center justify-center rounded-xl border transition-colors ${
                isListening
                  ? "border-[var(--status-danger)] bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                  : "border-transparent bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              }`}
            >
              {isListening ? (
                <MicOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Mic className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                playTick();
                toggleMute();
              }}
              aria-label={isMuted ? "Nyalakan suara" : "Bisukan suara"}
              title={isMuted ? "Nyalakan suara" : "Bisukan suara"}
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-transparent bg-[var(--surface-elevated)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              {isMuted ? (
                <VolumeX className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
              ) : (
                <Volume2 className="h-4 w-4 text-[var(--highlight)]" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              data-testid="studio-dock-chat-btn"
              onClick={() => {
                playTick();
                setPanelOpen((prev) => {
                  const next = !prev;
                  if (next) setStudioFullScreen(false);
                  return next;
                });
              }}
              aria-label={panelOpen ? "Sembunyikan kolom chat" : "Buka kolom chat"}
              className={`inline-flex h-11 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition-colors ${
                panelOpen
                  ? "border-[var(--accent-bg)] bg-[var(--accent-soft)] text-[var(--highlight)]"
                  : "border-transparent bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              }`}
            >
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
              <span>{panelOpen ? "Sembunyikan" : "Obrolan"}</span>
            </button>
          </div>
        </div>
      </section>

      {/* COLLAPSIBLE CHAT, ALAT AI & SUARA PANEL (Desktop side column | Mobile full overlay drawer) */}
      {panelOpen && (
        <section
          data-testid="ai-studio-side-panel"
          className="fixed inset-x-0 top-14 bottom-[calc(62px+env(safe-area-inset-bottom))] z-40 flex min-h-0 flex-col border-t border-[var(--border-subtle)] bg-[var(--surface-panel)] lg:static lg:inset-auto lg:z-auto lg:h-full lg:w-[420px] xl:w-[450px] lg:shrink-0 lg:border-t-0 lg:border-l"
        >
          {/* Panel Header: 3 Clear Tabs + Prominent Hide Button */}
          <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] p-2.5">
            <div
              role="tablist"
              aria-label="Tab Makima AI Studio"
              className="tab-tray grid flex-1 grid-cols-3"
            >
              {(
                [
                  { id: "chat", label: "Obrolan", icon: MessageSquare },
                  { id: "tools", label: "Alat AI", icon: Wand2 },
                  { id: "studio", label: "Suara", icon: Sliders },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`ai-studio-tab-${tab.id}`}
                    onClick={() => {
                      playTick();
                      setActiveTab(tab.id);
                    }}
                    className="tab-item justify-center text-xs"
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              data-testid="studio-close-panel-btn"
              onClick={() => {
                playTick();
                setPanelOpen(false);
              }}
              aria-label="Sembunyikan kolom chat"
              title="Sembunyikan kolom chat"
              className="flex h-11 w-11 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* TAB 1: OBROLAN & TELEPON LIVE */}
          {activeTab === "chat" && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (!isDraggingFile) setIsDraggingFile(true);
              }}
              onDragLeave={(e) => {
                if (e.currentTarget === e.target) setIsDraggingFile(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFile(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) void handleAttachChatFile(dropped);
              }}
              className={`relative flex min-h-0 flex-1 flex-col ${
                isDraggingFile ? "ring-2 ring-inset ring-[var(--accent-bg)]" : ""
              }`}
            >
              {isDraggingFile && (
                <div className="pointer-events-none absolute inset-3 z-20 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--highlight)] bg-[var(--surface-panel)]/95 text-center backdrop-blur-sm">
                  <Paperclip className="h-6 w-6 text-[var(--highlight)]" />
                  <p className="text-xs font-extrabold text-white">
                    Lepaskan file PDF, PPTX, DOCX, atau Foto di sini
                  </p>
                  <p className="text-[11px] text-slate-300">
                    {MAKIMA_NAME} akan langsung membedah &amp; menjelaskannya seperti guru profesional
                  </p>
                </div>
              )}
              {/* Multi-Tab Chat Bar + Tab Baru & Bersihkan Chat */}
              <div
                data-testid="studio-chat-tabs-bar"
                className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-bg)]/80 px-3 py-2"
              >
                <div className="albet-no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
                  {chatTabs.map((tab) => {
                    const isActive = tab.id === activeChatTabId;
                    return (
                      <div
                        key={tab.id}
                        className={`inline-flex max-w-[175px] shrink-0 items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                          isActive
                            ? "border-[var(--highlight)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
                            : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--highlight)]/50 hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            playTick();
                            switchChatTab(tab.id);
                          }}
                          className="truncate text-left"
                          title={tab.title}
                        >
                          {tab.title}
                        </button>
                        {tab.messages.length > 0 && (
                          <span className="rounded bg-white/10 px-1 font-mono text-[9px] text-[var(--text-muted)]">
                            {tab.messages.length}
                          </span>
                        )}
                        {chatTabs.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              playTick();
                              deleteChatTab(tab.id);
                            }}
                            aria-label={`Tutup tab ${tab.title}`}
                            title="Tutup tab"
                            className="ml-0.5 rounded p-0.5 text-[var(--text-muted)] hover:bg-white/10 hover:text-rose-300"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="studio-new-chat-tab-btn"
                    onClick={() => {
                      playTick();
                      createChatTab();
                    }}
                    title="Buka tab obrolan baru tanpa menghapus obrolan lama"
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--highlight)]/45 bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--highlight)] transition-colors hover:bg-[var(--accent-soft)]"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Tab Baru</span>
                  </button>
                  <button
                    type="button"
                    data-testid="studio-clear-chat-btn"
                    disabled={messages.length === 0}
                    onClick={() => {
                      playTick();
                      clearChat();
                    }}
                    title="Bersihkan seluruh pesan di tab obrolan ini"
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] font-bold text-[var(--text-secondary)] transition-colors hover:border-rose-400/50 hover:text-rose-300 disabled:opacity-40"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span className="hidden sm:inline">Bersihkan</span>
                  </button>
                </div>
              </div>

              {voiceCallActive && (
                <div className="space-y-2 border-b border-emerald-500/30 bg-emerald-500/12 px-4 py-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                          isListening
                            ? "animate-ping bg-emerald-400"
                            : isTranscribing || isThinking
                            ? "animate-pulse bg-amber-400"
                            : isSpeaking || isAudioPlaying
                            ? "animate-pulse bg-[var(--highlight)]"
                            : "bg-amber-400"
                        }`}
                      />
                      <span className="truncate font-bold text-emerald-200">
                        {isTranscribing
                          ? "Mengirim suaramu ke AI…"
                          : isListening
                          ? liveTranscript || "Mendengarkan suaramu secara hands-free…"
                          : isThinking
                          ? "Makima sedang menyiapkan jawaban…"
                          : isSpeaking || isAudioPlaying
                          ? "Makima sedang berbicara… (mic otomatis mute)"
                          : isEchoGuarding
                          ? "Menyiapkan mikrofon…"
                          : "Telepon 2-arah aktif"}
                      </span>
                      {isListening && (
                        <span
                          aria-hidden="true"
                          className="inline-flex h-4 items-end gap-0.5 shrink-0"
                        >
                          {[0.35, 0.75, 1.0, 0.6].map((mul, idx) => (
                            <span
                              key={idx}
                              style={{
                                height: `${Math.max(
                                  25,
                                  Math.min(100, Math.round((0.2 + micLevel * 0.95) * mul * 100))
                                )}%`,
                              }}
                              className="w-1 rounded-full bg-emerald-400 transition-[height] duration-75"
                            />
                          ))}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {isListening && (
                        <button
                          type="button"
                          onClick={handleCommitVoiceNow}
                          className="rounded-lg border border-emerald-400/50 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/30"
                        >
                          Kirim Suara
                        </button>
                      )}
                      {(isSpeaking || isAudioPlaying || isThinking) && (
                        <button
                          type="button"
                          onClick={handleBargeIn}
                          className="rounded-lg border border-[var(--highlight)]/50 bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] font-bold text-[var(--highlight)]"
                        >
                          Potong &amp; Bicara
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: "happy", label: "Sapa Hangat" },
                          { id: "tease", label: "Goda" },
                          { id: "cute_cheek", label: "Minta Semangat" },
                          { id: "flustered", label: "Puji Makima" },
                        ] as const
                      ).map((btn) => (
                        <button
                          key={btn.id}
                          type="button"
                          onClick={() => {
                            unlockCompanionAudioForMobile();
                            playTick();
                            void expressEmotion(btn.id, { speak: true });
                          }}
                          className="rounded-lg border border-emerald-400/25 bg-[var(--surface-bg)]/80 px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-emerald-400/60 hover:text-[var(--text-primary)]"
                        >
                          {btn.label}
                        </button>
                      ))}
                    </div>
                    <span className="font-mono text-[10px] text-emerald-300/75">
                      {voiceEngine === "cloud_vad" ? "HD Mobile Voice" : "Live Speech"}
                    </span>
                  </div>
                </div>
              )}

              {lastCheatAlert && (
                <div className="flex items-start justify-between gap-2 border-b border-[var(--status-danger)]/40 bg-[var(--status-danger-soft)] px-4 py-2 text-xs">
                  <div className="flex items-start gap-2 min-w-0">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-danger)]" />
                    <div className="min-w-0">
                      <div className="font-bold text-[var(--status-danger)]">
                        {lastCheatAlert.userFacingBadge}
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {lastCheatAlert.reason}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={clearCheatAlert}
                    aria-label="Tutup peringatan anti-curang"
                    className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {callError && (
                <div className="border-b border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-300">
                  {callError}
                </div>
              )}

              {/* Messages Timeline */}
              <div className="flex-1 space-y-3 overflow-y-auto p-4">
                {messages.length === 0 ? (
                  <div className="space-y-3">
                    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-4">
                      <div className="flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--highlight)]">
                        <BrainCircuit className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{MAKIMA_NAME}</span>
                      </div>
                      <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-primary)]">
                        &ldquo;{currentBubble}&rdquo;
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {quickStudyChips.map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => handleSendStudioMessage(chip)}
                          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-2 text-left text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    {messages.map((m, mIdx) => {
                      const isLatestAssistant =
                        m.role === "assistant" && mIdx === messages.length - 1;
                      return (
                        <div
                          key={m.id}
                          className={`flex ${
                            m.role === "user" ? "justify-end" : "justify-start"
                          }`}
                        >
                          <div
                            className={`min-w-0 max-w-[92%] rounded-2xl px-4 py-2.5 text-xs sm:text-sm leading-relaxed ${
                              m.role === "user"
                                ? "bg-[var(--accent-bg)] text-[var(--accent-fg)] font-medium"
                                : "border border-[var(--highlight)]/30 bg-[var(--surface-bg)] text-[var(--text-primary)]"
                            }`}
                          >
                            {m.role === "assistant" ? (
                              <div className="space-y-2.5">
                                {(m.teacherMode || (m.mode && m.mode !== "chat")) && (
                                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)]/70 pb-1.5">
                                    <span
                                      data-testid="makima-reply-mode-badge"
                                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase tracking-wider ${
                                        m.teacherMode
                                          ? "border-emerald-400/45 bg-emerald-500/15 text-emerald-300"
                                          : "border-[var(--highlight)]/40 bg-[var(--accent-soft)] text-[var(--highlight)]"
                                      }`}
                                    >
                                      {m.teacherMode ? (
                                        <GraduationCap className="h-3 w-3" />
                                      ) : (
                                        <Sparkles className="h-3 w-3" />
                                      )}
                                      <span>
                                        {m.teacherMode
                                          ? `Guru Profesional · ${m.segments?.length ?? 5} Bagian`
                                          : m.mode === "deep_yap"
                                          ? `Kuliah Mini · ${m.segments?.length ?? 6} Bagian`
                                          : "Penjelasan Konsep"}
                                      </span>
                                    </span>
                                  </div>
                                )}

                                <RichContent content={m.content} />

                                {/* AI Agent Executed Action Receipts (with Anti-Cheat Integrity styling) */}
                                {m.agentReceipts && m.agentReceipts.length > 0 && (
                                  <div className="space-y-1.5">
                                    {m.agentReceipts.map((rc) => {
                                      const isBlocked = Boolean(rc.blockedByIntegrity || !rc.ok);
                                      return (
                                        <div
                                          key={rc.id}
                                          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2.5 text-[11px] ${
                                            isBlocked
                                              ? "border-[var(--status-danger)]/45 bg-[var(--status-danger-soft)]"
                                              : "border-emerald-400/35 bg-emerald-500/10"
                                          }`}
                                        >
                                          <span
                                            className={`inline-flex items-center gap-1.5 font-semibold ${
                                              isBlocked
                                                ? "text-[var(--status-danger)]"
                                                : "text-[var(--text-primary)]"
                                            }`}
                                          >
                                            {isBlocked ? (
                                              <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[var(--status-danger)]" />
                                            ) : (
                                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                                            )}
                                            <span>{rc.detail}</span>
                                          </span>
                                          {rc.ok && rc.followUpTarget && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                void executeAgentAction({
                                                  type: "navigate",
                                                  target: rc.followUpTarget!,
                                                })
                                              }
                                              className="rounded-md border border-emerald-400/45 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/25"
                                            >
                                              Buka {AGENT_NAV_LABELS[rc.followUpTarget]} →
                                            </button>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                  {isLatestAssistant &&
                                  m.followUpPrompts &&
                                  m.followUpPrompts.length > 0 ? (
                                    <div className="flex flex-wrap gap-1.5">
                                      {m.followUpPrompts.map((fp) => (
                                        <button
                                          key={fp}
                                          type="button"
                                          onClick={() =>
                                            handleSendStudioMessage(fp)
                                          }
                                          className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface-panel)] px-2.5 py-1 text-[10px] font-bold text-[var(--highlight)] hover:border-[var(--highlight)]"
                                        >
                                          {fp}
                                        </button>
                                      ))}
                                    </div>
                                  ) : (
                                    <span />
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (m.segments && m.segments.length > 0) {
                                        void speakSegments(
                                          m.segments,
                                          m.mode ?? "deep_yap",
                                          0
                                        );
                                      } else {
                                        void speakText(
                                          m.content,
                                          m.speechTone ?? "affectionate",
                                          { priority: "critical" }
                                        );
                                      }
                                    }}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-0.5 text-[10px] font-bold text-[var(--highlight)] hover:border-[var(--highlight)]"
                                  >
                                    <Volume2 className="h-3 w-3" />
                                    <span>
                                      {m.segments && m.segments.length > 1
                                        ? "Putar Kuliah Mini"
                                        : "Dengarkan"}
                                    </span>
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-1.5">
                                {m.attachmentName && (
                                  <div className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-2 py-0.5 text-[11px] font-bold">
                                    <FileText className="h-3 w-3 shrink-0" />
                                    <span className="max-w-[200px] truncate">
                                      {m.attachmentName}
                                    </span>
                                    {m.attachmentPageInfo && (
                                      <span className="opacity-80">
                                        · {m.attachmentPageInfo}
                                      </span>
                                    )}
                                  </div>
                                )}
                                <p className="whitespace-pre-wrap">{m.content}</p>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {isThinking && (
                      <div className="inline-flex items-center gap-2 rounded-xl border border-[var(--highlight)]/30 bg-[var(--surface-bg)] px-3.5 py-2 text-xs italic text-[var(--text-secondary)]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--highlight)]" />
                        <span>{MAKIMA_NAME} sedang memikirkan jawaban untukmu…</span>
                      </div>
                    )}
                    <div ref={chatEndRef} />
                  </>
                )}
              </div>

              {/* Quick chips strip when chat already has messages */}
              {messages.length > 0 && (
                <div className="albet-no-scrollbar flex items-center gap-1.5 overflow-x-auto border-t border-[var(--border-subtle)] bg-[var(--surface-bg)]/60 px-3 py-2">
                  {quickStudyChips.slice(0, 4).map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => handleSendStudioMessage(chip)}
                      className="shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] font-semibold text-[var(--highlight)] hover:border-[var(--highlight)]"
                    >
                      {chip}
                    </button>
                  ))}
                  {activeModule && (
                    <button
                      type="button"
                      onClick={async () => {
                        const latestAi = [...messages]
                          .reverse()
                          .find((x) => x.role === "assistant");
                        if (!latestAi) return;
                        const receipt = await executeAgentAction({
                          type: "append_note",
                          heading: `Catatan Guru AI · ${activeModule.title.slice(0, 36)}`,
                          markdown: latestAi.content,
                        });
                        setAgentBannerNotice(receipt.detail);
                        window.setTimeout(() => setAgentBannerNotice(null), 3500);
                      }}
                      title="Simpan penjelasan terakhir Makima langsung ke Catatan modul"
                      className="shrink-0 rounded-lg border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/20"
                    >
                      + Simpan ke Catatan
                    </button>
                  )}
                </div>
              )}

              {/* Depth Mode + Mode Guru Profesional Selector Strip */}
              <div
                data-testid="studio-depth-toggle"
                className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-bg)]/85 px-3 py-2"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="studio-teacher-mode-toggle"
                    aria-pressed={teacherMode}
                    onClick={() => {
                      playTick();
                      setTeacherMode((v) => !v);
                    }}
                    title="Aktifkan agar Makima menjelaskan materi secara sistematis seperti guru profesional"
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-0.5 text-[10px] font-extrabold transition-colors ${
                      teacherMode
                        ? "border-emerald-400/70 bg-emerald-500/20 text-emerald-300"
                        : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--highlight)]"
                    }`}
                  >
                    <GraduationCap className="h-3 w-3" />
                    <span>Mode Guru {teacherMode ? "Aktif" : "Mati"}</span>
                  </button>
                  <span className="hidden sm:inline font-mono text-[10px] text-[var(--border-strong)]">
                    |
                  </span>
                  {(
                    [
                      { id: "ringkas", label: "Ringkas" },
                      { id: "santai", label: "Santai" },
                      { id: "yapping_lengkap", label: "Mendalam" },
                    ] as { id: CompanionDepthPreference; label: string }[]
                  ).map((opt) => {
                    const active = replyDepthPreference === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`studio-depth-${opt.id}`}
                        aria-pressed={active}
                        onClick={() => {
                          playTick();
                          setReplyDepthPreference(opt.id);
                        }}
                        className={`rounded-lg border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                          active
                            ? "border-[var(--highlight)] bg-[var(--accent-bg)] text-white"
                            : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--highlight)]/60 hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  data-testid="studio-quick-deep-yap-btn"
                  disabled={isThinking}
                  onClick={() =>
                    handleSendStudioMessage(
                      pendingAttachment
                        ? `Tolong bedah dan ajarkan isi materi dari "${pendingAttachment.name}" dari dasar seperti guru profesional.`
                        : activeModule
                        ? `Ajarkan dari nol seperti guru profesional tentang ${moduleWeakNodeTitle || activeModule.title}`
                        : "Ajarkan dari nol seperti guru profesional cara belajar efektif dengan Active Recall dan FSRS",
                      { forceMode: "deep_yap", teacherMode: true }
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/12 px-2 py-0.5 text-[10px] font-bold text-amber-200 hover:bg-amber-500/20 disabled:opacity-40"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>Kuliah Mini</span>
                </button>
              </div>

              {agentBannerNotice && (
                <div className="border-t border-emerald-400/35 bg-emerald-500/12 px-3 py-1.5 text-[11px] font-semibold text-emerald-200">
                  {agentBannerNotice}
                </div>
              )}

              {/* Pending File Attachment Preview & Quick Teacher Prompts */}
              {(pendingAttachment || attachmentLoadingMsg || attachmentError) && (
                <div className="border-t border-[var(--border-subtle)] bg-[var(--surface-bg)]/95 px-3 py-2 space-y-1.5">
                  {attachmentLoadingMsg && (
                    <div className="inline-flex items-center gap-2 text-[11px] font-semibold text-[var(--highlight)]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>{attachmentLoadingMsg}</span>
                    </div>
                  )}
                  {attachmentError && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300">
                      <span>{attachmentError}</span>
                      <button
                        type="button"
                        onClick={() => setAttachmentError(null)}
                        aria-label="Tutup pesan error lampiran"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                  {pendingAttachment && (
                    <div className="space-y-1.5">
                      <div
                        data-testid="studio-chat-attachment-chip"
                        className="flex items-center justify-between gap-2 rounded-xl border border-[var(--highlight)]/40 bg-[var(--surface-elevated)] px-2.5 py-1.5"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {pendingAttachment.previewImageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={pendingAttachment.previewImageUrl}
                              alt={pendingAttachment.name}
                              className="h-8 w-8 shrink-0 rounded-lg object-cover border border-[var(--highlight)]/30"
                            />
                          ) : (
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--highlight)]">
                              <FileText className="h-4 w-4" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="truncate text-xs font-bold text-[var(--text-primary)]">
                              {pendingAttachment.name}
                            </div>
                            <div className="font-mono text-[10px] text-emerald-300">
                              {pendingAttachment.kind.toUpperCase()}
                              {pendingAttachment.pageInfo
                                ? ` · ${pendingAttachment.pageInfo}`
                                : ""}{" "}
                              · Siap dibahas Guru AI
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPendingAttachment(null)}
                          aria-label="Hapus file lampiran"
                          className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-white/10 hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          "Jelaskan materi file ini dari dasar seperti guru profesional",
                          "Rangkum poin paling penting untuk ujian dari file ini",
                          "Buatkan 3 contoh soal & pembahasan dari file ini",
                        ].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            disabled={isThinking}
                            onClick={() =>
                              handleSendStudioMessage(preset, {
                                teacherMode: true,
                                forceMode: "deep_yap",
                              })
                            }
                            className="rounded-lg border border-emerald-400/35 bg-emerald-500/10 px-2 py-1 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-40"
                          >
                            {preset.replace(" dari file ini", "").replace(" file ini", "")}
                          </button>
                        ))}
                        {pendingAttachment.textContent && (
                          <button
                            type="button"
                            disabled={isThinking}
                            onClick={async () => {
                              const att = pendingAttachment;
                              if (!att?.textContent) return;
                              const receipt = await executeAgentAction({
                                type: "create_module",
                                title: att.name.replace(/\.[^.]+$/, ""),
                                textContent: att.textContent,
                              });
                              setPendingAttachment(null);
                              setAgentBannerNotice(receipt.detail);
                              window.setTimeout(() => setAgentBannerNotice(null), 4500);
                            }}
                            className="rounded-lg border border-[var(--highlight)]/45 bg-[var(--accent-soft)] px-2 py-1 text-[10px] font-bold text-[var(--highlight)] hover:bg-[var(--accent-soft)] disabled:opacity-40"
                          >
                            + Jadikan Modul Belajar
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Chat Input Bar (Upload File + Mic + Input + Send) */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendStudioMessage();
                }}
                className="flex items-center gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3"
              >
                <input
                  ref={chatFileInputRef}
                  type="file"
                  accept={CHAT_ATTACHMENT_ACCEPT}
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleAttachChatFile(f);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  data-testid="studio-chat-upload-btn"
                  disabled={Boolean(attachmentLoadingMsg) || isThinking}
                  onClick={() => chatFileInputRef.current?.click()}
                  aria-label="Unggah file materi (PDF, DOCX, PPTX, Foto)"
                  title="Unggah PDF, PPTX, DOCX, TXT, atau Foto materi untuk dibahas Makima"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)] text-[var(--text-secondary)] transition-colors hover:border-[var(--highlight)] hover:text-[var(--highlight)] disabled:opacity-40"
                >
                  {attachmentLoadingMsg ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[var(--highlight)]" />
                  ) : (
                    <Paperclip className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleToggleMic}
                  aria-label={isListening ? "Hentikan mikrofon" : "Bicara via mikrofon"}
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                    isListening
                      ? "animate-pulse border-rose-500 bg-rose-500/20 text-rose-400"
                      : "border-[var(--border-strong)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--highlight)]"
                  }`}
                >
                  {isListening ? (
                    <MicOff className="h-4 w-4" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </button>
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onPaste={(e) => {
                    const imgFile = Array.from(e.clipboardData.files || []).find(
                      (f) => f.type.startsWith("image/")
                    );
                    if (imgFile) {
                      e.preventDefault();
                      void handleAttachChatFile(imgFile);
                    }
                  }}
                  placeholder={
                    pendingAttachment
                      ? `Tanyakan bagian tertentu dari "${pendingAttachment.name}" atau langsung klik Kirim…`
                      : teacherMode
                      ? `Tanya materi atau unggah PDF/foto untuk dijelaskan ${MAKIMA_NAME}…`
                      : `Tanyakan materi atau ngobrol langsung dengan ${MAKIMA_NAME}…`
                  }
                  aria-label="Kirim pesan di Makima AI Studio"
                  className="min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3.5 py-2.5 text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={(!chatInput.trim() && !pendingAttachment) || isThinking}
                  aria-label="Kirim pesan"
                  className="game-btn-primary inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-4 text-xs font-extrabold disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Kirim</span>
                </button>
              </form>
            </div>
          )}

          {/* TAB 2: ALAT AI BELAJAR (STEP SOLVER + INSTANT EXPLAINER) */}
          {activeTab === "tools" && (
            <div className="flex-1 space-y-4 overflow-y-auto p-4">
              {modules.length > 0 && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2">
                  <span className="text-xs font-medium text-[var(--text-muted)]">
                    Modul
                  </span>
                  <select
                    aria-label="Konteks Modul AI Studio"
                    value={activeModule?.id ?? ""}
                    onChange={(e) => {
                      if (e.target.value) onSelectModule(e.target.value);
                    }}
                    className="max-w-[230px] truncate rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                  >
                    {modules.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {/* Tool 1: Step-by-Step AI Solver */}
              <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Calculator className="h-4 w-4 text-[var(--highlight)]" />
                    <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
                      Bedah Soal Step-by-Step AI
                    </h2>
                  </div>
                  <span className="rounded-md bg-[var(--surface-panel)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--highlight)]">
                    +10 XP · Matematika / Sains / Konsep
                  </span>
                </div>

                <form onSubmit={(e) => void handleRunSolver(e)} className="space-y-2.5">
                  <textarea
                    rows={3}
                    value={solverProblem}
                    onChange={(e) => setSolverProblem(e.target.value)}
                    placeholder="Tempel soal hitungan, algoritma, atau kasus konseptual yang ingin dibedah langkah demi langkah…"
                    className="w-full resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none"
                  />
                  {solverError && (
                    <p className="text-xs text-rose-400">{solverError}</p>
                  )}
                  <button
                    type="submit"
                    disabled={solverLoading || solverProblem.trim().length < 6}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-bg)] px-4 py-2 text-xs font-bold text-[var(--accent-fg)] disabled:opacity-40"
                  >
                    {solverLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    <span>{solverLoading ? "Membedah Soal..." : "Bedah Langkah demi Langkah"}</span>
                  </button>
                </form>

                {solverResult && (
                  <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-bold text-[var(--status-ok)]">
                        {solverEngine ?? "AI Solver"}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void speakText(
                            solverResult.finalTakeaway,
                            "calm",
                            { priority: "critical" }
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--highlight)]/40 bg-[var(--surface-panel)] px-2.5 py-1 text-[10px] font-bold text-[var(--highlight)]"
                      >
                        <Volume2 className="h-3 w-3" />
                        <span>Bacakan Intinya oleh {MAKIMA_NAME}</span>
                      </button>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {solverResult.problemSummary}
                    </p>
                    <div className="space-y-2">
                      {solverResult.steps.map((st) => {
                        const open = Boolean(revealedSteps[st.stepNumber]);
                        return (
                          <div
                            key={st.stepNumber}
                            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3 space-y-1.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[var(--text-primary)]">
                                Langkah {st.stepNumber}: {st.title}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setRevealedSteps((prev) => ({
                                    ...prev,
                                    [st.stepNumber]: !prev[st.stepNumber],
                                  }))
                                }
                                className="rounded-md border border-[var(--border-strong)] px-2 py-0.5 text-[10px] font-bold text-[var(--highlight)]"
                              >
                                {open ? "Sembunyikan Solusi" : "Lihat Solusi"}
                              </button>
                            </div>
                            <p className="text-[11px] text-[var(--text-secondary)]">
                              <strong>Tujuan:</strong> {st.goal}
                            </p>
                            <p className="text-[11px] text-[var(--text-secondary)]">
                              <strong>Petunjuk:</strong> {st.hint}
                            </p>
                            {st.checkPrompt && (
                              <div className="space-y-1 pt-1">
                                <label className="block text-[11px] font-semibold text-[var(--highlight)]">
                                  Coba sendiri: {st.checkPrompt}
                                </label>
                                <input
                                  type="text"
                                  value={stepAttempts[st.stepNumber] ?? ""}
                                  onChange={(e) =>
                                    setStepAttempts((prev) => ({
                                      ...prev,
                                      [st.stepNumber]: e.target.value,
                                    }))
                                  }
                                  placeholder="Tulis percobaan langkahmu di sini sebelum buka solusi..."
                                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none"
                                />
                              </div>
                            )}
                            {open && (
                              <div className="mt-2 rounded-lg border border-[var(--highlight)]/30 bg-[var(--surface-bg)] p-2.5 text-xs space-y-1">
                                <RichContent content={st.expectedSolution} />
                                <p className="text-[11px] text-[var(--text-muted)]">
                                  {st.explanation}
                                </p>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-[var(--text-primary)]">
                      <div className="min-w-0 flex-1">
                        <strong className="text-emerald-400">Inti Kunci:</strong>{" "}
                        {solverResult.finalTakeaway}
                      </div>
                      {activeModule && (
                        <button
                          type="button"
                          disabled={solverSavedOk}
                          onClick={() => void handleSaveSolverToFlashcard()}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-400/50 bg-emerald-500/20 px-2.5 py-1 text-[10px] font-bold text-emerald-300 disabled:opacity-60"
                        >
                          {solverSavedOk ? (
                            <>
                              <Check className="h-3 w-3" />
                              <span>Tersimpan</span>
                            </>
                          ) : (
                            <>
                              <Layers className="h-3 w-3" />
                              <span>Simpan ke Flashcard (+5 XP)</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Tool 2: Instant Explainer & Analogy -> Save to Flashcard */}
              <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Lightbulb className="h-4 w-4 text-amber-400" />
                    <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
                      Penjelas &amp; Analogi AI Instan
                    </h2>
                  </div>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: "simpler", label: "Sederhana" },
                        { id: "analogy", label: "Analogi" },
                        { id: "example", label: "Contoh" },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setExplainMode(m.id)}
                        className={`rounded-lg border px-2 py-1 text-[10px] font-bold transition-colors ${
                          explainMode === m.id
                            ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                            : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <form onSubmit={(e) => void handleRunExplain(e)} className="space-y-2.5">
                  <textarea
                    rows={3}
                    value={explainText}
                    onChange={(e) => setExplainText(e.target.value)}
                    placeholder="Tempel istilah, paragraf sulit, atau rumus yang ingin disederhanakan oleh AI…"
                    className="w-full resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none"
                  />
                  {explainError && (
                    <p className="text-xs text-rose-400">{explainError}</p>
                  )}
                  <button
                    type="submit"
                    disabled={explainLoading || explainText.trim().length < 4}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-bg)] px-4 py-2 text-xs font-bold text-[var(--accent-fg)] disabled:opacity-40"
                  >
                    {explainLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <BookOpen className="h-3.5 w-3.5" />
                    )}
                    <span>{explainLoading ? "Menyusun Penjelasan..." : "Jelaskan Sekarang"}</span>
                  </button>
                </form>

                {explainResult && (
                  <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-bold text-[var(--highlight)]">
                        {explainEngine ?? "AI Explainer"}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            void speakText(
                              explainResult.keyTakeaway,
                              "comforting",
                              { priority: "critical" }
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--highlight)]/40 bg-[var(--surface-panel)] px-2.5 py-1 text-[10px] font-bold text-[var(--highlight)]"
                        >
                          <Volume2 className="h-3 w-3" />
                          <span>Bacakan</span>
                        </button>
                        {activeModule && (
                          <button
                            type="button"
                            disabled={savedFlashcardOk}
                            onClick={() => void handleSaveExplainToFlashcard()}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/45 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-bold text-emerald-300 disabled:opacity-70"
                          >
                            {savedFlashcardOk ? (
                              <>
                                <CheckCircle2 className="h-3 w-3" />
                                <span>Tersimpan di Flashcard!</span>
                              </>
                            ) : (
                              <>
                                <Layers className="h-3 w-3" />
                                <span>Simpan ke Flashcard (+5 XP)</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--highlight)]/35 bg-[var(--surface-panel)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)]">
                      Inti: {explainResult.keyTakeaway}
                    </div>
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3 text-xs">
                      <RichContent content={explainResult.markdown} />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: PENGATURAN SUARA & ANIMASI (ULTRA-SIMPLE, 100% CEWEK & BEKERJA) */}
          {activeTab === "studio" && (
            <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
              {(() => {
                const isVoiceMuted = voiceSource === "mute";
                const activeProfile = resolveActiveVoiceProfile({
                  voiceSource: isVoiceMuted ? lastUnmutedVoiceSource : voiceSource,
                  geminiVoice,
                  edgeVoice,
                });
                const activeOption =
                  VOICE_PROFILE_OPTIONS.find((o) => o.id === activeProfile) ??
                  VOICE_PROFILE_OPTIONS[0];
                const volumePct = Math.round(voiceVolume * 100);
                return (
                  <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 sm:p-5 space-y-4">
                    {/* 1. Header + Badge Suara Aktif + Tombol Tes Suara / Hentikan */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
                            Pengaturan Suara
                          </h2>
                          <span
                            className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold ${
                              isVoiceMuted
                                ? "border-amber-400/40 bg-amber-500/15 text-amber-300"
                                : "border-[var(--highlight)]/35 bg-[var(--surface-elevated)] text-[var(--highlight)]"
                            }`}
                          >
                            {isVoiceMuted ? "Bisu" : activeOption.label}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-secondary)]">
                          Pilih suara {MAKIMA_NAME}, gaya bicara, dan volume — langsung aktif
                        </p>
                      </div>
                      <button
                        type="button"
                        data-testid="ai-studio-test-voice-btn"
                        onClick={() => {
                          unlockCompanionAudioForMobile();
                          playTick();
                          if (isSpeaking || isAudioPlaying) {
                            stopVoice();
                          } else {
                            void testVoice();
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold transition-colors ${
                          isAudioPlaying
                            ? "bg-rose-500 text-white hover:bg-rose-600"
                            : isSpeaking
                            ? "border border-[var(--highlight)]/50 bg-[var(--surface-elevated)] text-[var(--highlight)] hover:bg-[var(--surface-hover)]"
                            : "game-btn-primary"
                        }`}
                      >
                        {isAudioPlaying ? (
                          <>
                            <Square className="h-3 w-3 fill-current" />
                            <span>Hentikan</span>
                          </>
                        ) : isSpeaking ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Menyiapkan…</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5 fill-current" />
                            <span>Tes Suara</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Info Sumber Model Suara Aktif */}
                    <div
                      data-testid="studio-active-voice-source-info"
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)]/85 px-3 py-2.5 text-[11px] space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[var(--text-muted)]">
                          Sumber Model Aktif
                        </span>
                        <span className="font-mono font-bold text-[var(--text-primary)]">
                          {isVoiceMuted
                            ? "Bisu (Suara Dimatikan)"
                            : `${activeOption.engineSource} · ${activeOption.modelCode}`}
                        </span>
                      </div>
                      {!isVoiceMuted && lastActiveTtsProvider && (
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)]/60 pt-1">
                          <span className="text-[var(--text-muted)]">
                            Audio Terakhir Diputar
                          </span>
                          <span className="font-mono font-semibold text-[var(--highlight)]">
                            {lastActiveTtsProvider}
                          </span>
                        </div>
                      )}
                    </div>

                    {isVoiceMuted && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                        <span className="inline-flex items-center gap-1.5">
                          <VolumeX className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                          <span>Suara {MAKIMA_NAME} sedang dibisukan.</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            playTick();
                            toggleMute();
                          }}
                          className="rounded-lg border border-amber-300/45 bg-amber-400/20 px-2.5 py-1 text-[11px] font-bold text-amber-100 hover:bg-amber-400/30"
                        >
                          Aktifkan Suara
                        </button>
                      </div>
                    )}

                    {/* 2. Suara Makima (4 Pilihan Wanita dengan Label Sumber Jelas) */}
                    <div className="space-y-2">
                      <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        Suara {MAKIMA_NAME}
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {VOICE_PROFILE_OPTIONS.map((opt) => {
                          const active = activeProfile === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              data-testid={`studio-voice-profile-${opt.id}`}
                              aria-pressed={active && !isVoiceMuted}
                              onClick={() => {
                                playTick();
                                selectVoiceProfile(opt.id);
                              }}
                              className={`rounded-xl border p-3 text-left transition-colors ${
                                active
                                  ? isVoiceMuted
                                    ? "border-[var(--status-warn)]/50 bg-[var(--status-warn-soft)] text-[var(--text-primary)]"
                                    : "border-[var(--accent-bg)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
                                  : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="text-xs font-extrabold">
                                  {opt.label}
                                </span>
                                <span
                                  className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                                    active && !isVoiceMuted
                                      ? "bg-[var(--highlight-soft)] text-[var(--highlight)]"
                                      : "bg-white/[0.05] text-[var(--text-muted)]"
                                  }`}
                                >
                                  {opt.badge}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                                {opt.desc}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {/* Info Jelas Saat Memilih Gemini TTS Agar Tidak Bingung / Terasa Aneh */}
                      {!isVoiceMuted && activeProfile === "gemini_leda" && (
                        <div className="rounded-xl border border-[var(--highlight)]/35 bg-[var(--surface-elevated)] px-3 py-2.5 text-[11px] leading-relaxed text-slate-200 space-y-1.5">
                          <div>
                            <strong className="text-[var(--highlight)]">
                              Info Mode Gemini TTS (Leda):
                            </strong>{" "}
                            Suara diproses studio AI Google (lebih ekspresif, jeda awal 1–3 detik, memakai kuota API Gemini). Jika kuota Gemini penuh/sibuk, suara otomatis beralih ke cadangan wanita{" "}
                            <strong className="text-white">
                              Edge Neural · Gadis (ID)
                            </strong>{" "}
                            agar tetap halus dan tidak terputus.
                          </div>
                          {voiceNotice && voiceNotice.reason !== "recovered" && (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/35 bg-amber-500/12 px-2.5 py-1.5 text-amber-200">
                              <span>
                                <strong className="text-amber-100">
                                  {voiceNotice.title}:
                                </strong>{" "}
                                {voiceNotice.message}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  playTick();
                                  void retryGeminiTts();
                                }}
                                className="shrink-0 rounded-md border border-amber-300/45 bg-amber-400/20 px-2 py-0.5 text-[10px] font-bold text-amber-100 hover:bg-amber-400/30"
                              >
                                Coba Gemini Lagi
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {activeProfile === "browser" && (
                        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)]/80 p-3 space-y-1.5">
                          <label
                            htmlFor="studio-browser-voice-select"
                            className="block font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]"
                          >
                            Suara Browser Terpasang
                          </label>
                          <select
                            id="studio-browser-voice-select"
                            value={browserVoiceUri}
                            onChange={(e) => setBrowserVoiceUri(e.target.value)}
                            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] focus:border-[var(--highlight)] focus:outline-none"
                          >
                            <option value="">Otomatis (Wanita Indonesia)</option>
                            {browserVoices.map((v) => (
                              <option key={v.uri} value={v.uri}>
                                {v.name} ({v.lang})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>

                    {/* 3. 3 Tombol Vibe Suara */}
                    <div className="space-y-2 border-t border-[var(--border-subtle)]/70 pt-4">
                      <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        Vibe Suara
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        {(
                          [
                            {
                              value: "sweet",
                              label: "Manja & Ceria",
                              desc: "Hangat & lincah",
                            },
                            {
                              value: "alluring",
                              label: "Lembut & Santai",
                              desc: "Pelan & menenangkan",
                            },
                            {
                              value: "natural",
                              label: "Fokus Belajar",
                              desc: "Jernih & terarah",
                            },
                          ] as { value: VoiceStylePreset; label: string; desc: string }[]
                        ).map((opt) => {
                          const active = voicePreset === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              data-testid={`studio-vibe-${opt.value}`}
                              aria-pressed={active}
                              onClick={() => {
                                playTick();
                                setVoicePreset(opt.value);
                              }}
                              className={`rounded-xl border p-3 text-left transition-colors ${
                                active
                                  ? "border-[var(--accent-bg)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
                                  : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="text-xs font-extrabold">
                                  {opt.label}
                                </span>
                                {active && (
                                  <Check className="h-3.5 w-3.5 shrink-0 text-[var(--highlight)]" />
                                )}
                              </div>
                              <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                                {opt.desc}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 4. Kecepatan Bicara & Volume Suara (Sinkron Real-Time) */}
                    <div className="space-y-2 border-t border-[var(--border-subtle)]/70 pt-4">
                      <div className="flex items-center justify-between text-xs font-bold text-[var(--text-primary)]">
                        <span>Kecepatan Bicara</span>
                        <span className="font-mono tabular-nums text-[var(--highlight)]">
                          {voiceRate.toFixed(2)}×
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Kecepatan Bicara"
                        min={80}
                        max={130}
                        step={5}
                        value={Math.round(voiceRate * 100)}
                        onChange={(e) =>
                          setVoiceRate(Number(e.target.value) / 100)
                        }
                        className="albet-slider w-full"
                      />
                    </div>

                    <div className="space-y-2 border-t border-[var(--border-subtle)]/70 pt-4">
                      <div className="flex items-center justify-between text-xs font-bold text-[var(--text-primary)]">
                        <span>Volume Suara</span>
                        <span className="font-mono tabular-nums text-[var(--highlight)]">
                          {volumePct === 0 ? "0% (Bisu)" : `${volumePct}%`}
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Volume Suara"
                        min={0}
                        max={100}
                        step={5}
                        value={volumePct}
                        onChange={(e) =>
                          setVoiceVolume(Number(e.target.value) / 100)
                        }
                        className="albet-slider w-full"
                      />
                    </div>
                  </div>
                );
              })()}

              {/* 5. Ekspresi & Ukuran Karakter (disimpan rapi di tab Suara agar panggung Makima bersih) */}
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    Ekspresi &amp; Ukuran Karakter
                  </span>
                  {visualPoseOverride && (
                    <button
                      type="button"
                      onClick={() => setVisualPoseOverride(null, false)}
                      className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      Auto
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: "idle" as const, label: "Santai" },
                      { id: "heart_hands" as const, label: "Hati" },
                      { id: "think" as const, label: "Berpikir" },
                      { id: "praise_clap" as const, label: "Apresiasi" },
                    ] as const
                  ).map((opt) => {
                    const active = activeVisualPose === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`studio-pose-${opt.id}`}
                        onClick={() => {
                          playTick();
                          setVisualPoseOverride(opt.id, true);
                        }}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                          active
                            ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                            : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                  {(
                    [
                      { id: "affectionate" as const, label: "Hangat" },
                      { id: "tease" as const, label: "Goda" },
                    ] as const
                  ).map((em) => (
                    <button
                      key={em.id}
                      type="button"
                      data-testid={`studio-emotion-${em.id}`}
                      onClick={() => {
                        unlockCompanionAudioForMobile();
                        playTick();
                        void expressEmotion(em.id);
                      }}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                    >
                      {em.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
                  <span className="text-xs text-[var(--text-secondary)]">
                    Ukuran Karakter
                  </span>
                  <div
                    data-testid="studio-character-resize-controls"
                    className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-0.5 text-xs font-semibold text-[var(--text-primary)]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        playTick();
                        setScalePercent(Math.max(65, scalePercent - 10));
                      }}
                      disabled={scalePercent <= 65}
                      aria-label="Perkecil karakter Makima"
                      className="flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--surface-hover)] disabled:opacity-35"
                    >
                      <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        playTick();
                        setScalePercent(100);
                      }}
                      title="Reset ke 100%"
                      className="px-2 font-mono text-[11px] tabular-nums text-[var(--highlight)]"
                    >
                      {scalePercent}%
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        playTick();
                        setScalePercent(Math.min(maxStudioScalePct, scalePercent + 10));
                      }}
                      disabled={scalePercent >= maxStudioScalePct}
                      aria-label="Perbesar karakter Makima"
                      className="flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--surface-hover)] disabled:opacity-35"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>

              {/* 6. Toggle: Efek Animasi Penuh */}
              {(() => {
                const fullAnimOn =
                  renderQuality === "webgl" && emotionParticlesEnabled;
                return (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={fullAnimOn}
                    data-testid="studio-full-animation-toggle"
                    onClick={() => {
                      playTick();
                      const next = !fullAnimOn;
                      setRenderQuality(next ? "webgl" : "css");
                      setEmotionParticlesEnabled(next);
                      setFloatingEnabled(next);
                      setMotionMaskEnabled(next);
                    }}
                    className={`flex w-full items-center justify-between gap-4 rounded-2xl border p-4 text-left transition-colors ${
                      fullAnimOn
                        ? "border-[var(--accent-bg)]/50 bg-[var(--surface-bg)] text-[var(--text-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-bg)]/70 text-[var(--text-secondary)]"
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-[var(--text-primary)]">
                        Efek Animasi Penuh
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Gerak WebGL halus &amp; partikel emosi
                      </div>
                    </div>
                    <span
                      className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                        fullAnimOn ? "bg-[var(--accent-bg)]" : "bg-[var(--surface-elevated)]"
                      }`}
                    >
                      <span
                        className={`h-5 w-5 rounded-full bg-white shadow transition-transform ${
                          fullAnimOn ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </span>
                  </button>
                );
              })()}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
