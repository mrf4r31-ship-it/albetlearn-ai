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
  ChevronDown,
  ChevronUp,
  Eye,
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
  QUICK_EMOTION_PRESETS,
  resolveActiveVoiceProfile,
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
  VISUAL_POSE_TEST_OPTIONS,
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
  getDebugTouchZoneBoxes,
  resolveCalibratedTouchZone,
  type CalibratedTouchHit,
} from "@/lib/companion/touchZones";
import { KINETIC_GESTURE_LIST } from "@/lib/companion/gestureLibrary";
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
    debugWireframeEnabled,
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
    triggerKineticGesture,
    setMotionMaskEnabled,
    setEmotionParticlesEnabled,
    selectVoiceProfile,
    setBrowserVoiceUri,
    setVoicePreset,
    setYapSpeed,
    setReplyDepthPreference,
    setVoiceVolume,
    toggleMute,
    setVisualPoseOverride,
    expressEmotion,
    triggerTestBlink,
    setTestTalkActive,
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

  const { extraction, awardXp } = useSettingsStore();

  const bondProgress = useMemo(() => getBondProgress(bondXp), [bondXp]);

  const [manifest, setManifest] = useState<MakimaManifest>(FALLBACK_MANIFEST);
  const [activeTab, setActiveTab] = useState<StudioTab>("chat");
  const [viewportWidth, setViewportWidth] = useState(1440);
  const [viewportHeight, setViewportHeight] = useState(860);
  const [studioFullScreen, setStudioFullScreen] = useState(false);
  const [startleTick, setStartleTick] = useState(0);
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
  const [poseDeckOpen, setPoseDeckOpen] = useState(false);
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
  const testTalkTimerRef = useRef<number | null>(null);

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
      setViewportWidth(window.innerWidth);
      setViewportHeight(window.innerHeight);
    };
    syncW();
    window.addEventListener("resize", syncW);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setStudioFullScreen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      active = false;
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", syncW);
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
    if (activeTab === "chat") {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages.length, activeTab]);

  useEffect(() => {
    return () => {
      if (testTalkTimerRef.current) window.clearTimeout(testTalkTimerRef.current);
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
    isEchoGuarding,
    liveTranscript,
    callError,
    toggleVoiceCall: handleToggleVoiceCall,
    toggleMic: handleToggleMic,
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

  const handleToggleTestTalk = () => {
    playTick();
    if (testTalkActive) {
      if (testTalkTimerRef.current) {
        window.clearTimeout(testTalkTimerRef.current);
        testTalkTimerRef.current = null;
      }
      setTestTalkActive(false);
      return;
    }
    setTestTalkActive(true);
    if (testTalkTimerRef.current) window.clearTimeout(testTalkTimerRef.current);
    testTalkTimerRef.current = window.setTimeout(() => {
      testTalkTimerRef.current = null;
      setTestTalkActive(false);
    }, 11500);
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
      playCorrect(2);
      awardXp(10, "Bedah Soal Step-by-Step AI");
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
    awardXp(5, "Simpan Bedah Soal ke Flashcard");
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
    awardXp(5, "Simpan Penjelasan AI ke Flashcard");
    setSavedFlashcardOk(true);
    await onDataUpdated();
  };

  // Full-stage responsive 9:16 portrait sizing scaled freely by user's preferred character size up to full screen
  const aspect =
    manifest.canvasSize.width / Math.max(1, manifest.canvasSize.height);
  const baseStageHeight =
    viewportWidth < 640 ? 340 : viewportWidth < 1024 ? 420 : 510;
  const maxFullHeight = Math.max(300, viewportHeight - (studioFullScreen ? 150 : 120));
  const maxFullWidth = Math.max(240, viewportWidth - (studioFullScreen ? 24 : 40));
  const maxHeightFromWidth = Math.floor(maxFullWidth / Math.max(0.3, aspect));
  const maxUsableHeight = Math.min(maxFullHeight, maxHeightFromWidth);
  const maxStudioScalePct = Math.max(
    180,
    Math.min(500, Math.round((maxUsableHeight / Math.max(180, baseStageHeight)) * 100))
  );
  const stageScaleMul = studioFullScreen
    ? Math.max(0.6, Math.min(maxStudioScalePct / 100, Math.max(scalePercent, 145) / 100))
    : Math.max(0.55, Math.min(maxStudioScalePct / 100, scalePercent / 100));
  const rawStageHeight = Math.round(
    studioFullScreen
      ? Math.min(maxUsableHeight, Math.max(maxUsableHeight * 0.88, baseStageHeight * stageScaleMul))
      : Math.min(maxUsableHeight, baseStageHeight * stageScaleMul)
  );
  const stageHeight = Math.max(220, rawStageHeight);
  const stageWidth = Math.min(
    maxFullWidth,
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

  return (
    <div
      data-testid="makima-ai-studio-page"
      className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-4 py-4 sm:px-6 sm:py-5"
    >
      {/* Clean Compact Studio Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
              Makima AI Studio
            </h1>
            <span
              data-testid="makima-bond-badge"
              title={`Bond XP: ${bondProgress.bondXp}`}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-rose-300"
            >
              <Heart className="h-3 w-3 fill-rose-400 text-rose-400" aria-hidden="true" />
              <span>
                Bond Lv.{bondProgress.level} · {bondProgress.title}
              </span>
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
            <span>Pendamping live, Telepon AI &amp; Alat Belajar.</span>
            <span className="hidden sm:inline-flex items-center gap-1.5 font-mono text-[10px] tabular-nums">
              <span className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--ring-track)]">
                <span
                  className="block h-full rounded-full bg-[var(--accent-bg)]"
                  style={{ width: `${Math.max(8, bondProgress.progressPct)}%` }}
                />
              </span>
              {bondProgress.currentInLevel}/{bondProgress.neededForNext} Bond
            </span>
          </div>
        </div>

        {/* Active Module Context Picker + Voice Call CTA */}
        <div className="flex flex-wrap items-center gap-2">
          {modules.length > 0 && (
            <select
              aria-label="Konteks Modul AI Studio"
              value={activeModule?.id ?? ""}
              onChange={(e) => {
                if (e.target.value) onSelectModule(e.target.value);
              }}
              className="max-w-[190px] sm:max-w-[230px] truncate rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
            >
              {modules.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            data-testid="ai-studio-voice-call-btn"
            onClick={handleToggleVoiceCall}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition-colors ${
              voiceCallActive
                ? "bg-[var(--status-danger)] text-white hover:brightness-110"
                : "border border-[var(--status-ok)]/50 bg-[var(--status-ok-soft)] text-[var(--status-ok)] hover:brightness-105"
            }`}
          >
            {voiceCallActive ? (
              <>
                <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Akhiri</span>
              </>
            ) : (
              <>
                <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Telepon Makima</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Compact Non-Blocking Voice Status Pill (bottom-right) */}
      <VoiceStatusPill
        rightOffsetPx={viewportWidth < 768 ? 12 : 16}
        bottomOffsetPx={viewportWidth < 768 ? 76 : 14}
        reducedMotion={reducedMotion}
      />

      {/* Main Split Full-Screen Studio Grid */}
      <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
        {/* LEFT: Full-Scale VTuber Character Stage (supports True Full-Screen) */}
        <section
          data-testid="ai-studio-character-stage"
          data-fullscreen={studioFullScreen ? "true" : "false"}
          className={
            studioFullScreen
              ? "fixed inset-0 z-[75] flex flex-col justify-between overflow-hidden bg-[var(--surface-bg)]/98 p-4 sm:p-6 backdrop-blur-md"
              : "bento-card rpg-frame relative flex min-w-0 flex-col justify-between overflow-hidden p-4 lg:col-span-5"
          }
        >
          {/* Studio Top Status Strip */}
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-1">
              <span className="relative flex h-2 w-2 shrink-0">
                {(isAudioPlaying || testTalkActive) && !reducedMotion && (
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--highlight)] opacity-75" />
                )}
                <span
                  className={`relative inline-flex h-2 w-2 rounded-full ${
                    isAudioPlaying || testTalkActive
                      ? "bg-[var(--highlight)]"
                      : isThinking
                        ? "animate-pulse bg-[var(--status-warn)]"
                        : "bg-[var(--status-ok)]"
                  }`}
                />
              </span>
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                {isAudioPlaying || testTalkActive
                  ? "Berbicara"
                  : isThinking
                  ? "Berpikir…"
                  : VISUAL_POSE_LABELS[activeVisualPose]}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <div
                data-testid="studio-character-resize-controls"
                className="inline-flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-0.5 text-[10px] font-semibold text-[var(--text-primary)]"
              >
                <button
                  type="button"
                  onClick={() => {
                    playTick();
                    const effectiveBase = Math.min(scalePercent, maxStudioScalePct);
                    setScalePercent(effectiveBase - 15);
                  }}
                  disabled={scalePercent <= 45}
                  aria-label="Perkecil karakter Makima"
                  title="Perkecil karakter"
                  className="flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--surface-hover)] hover:text-[var(--highlight)] disabled:opacity-35"
                >
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playTick();
                    setStudioFullScreen(false);
                    setScalePercent(100);
                  }}
                  title="Reset ukuran ke 100%"
                  className="min-h-7 px-1.5 font-mono text-[11px] tabular-nums text-[var(--highlight)] hover:text-[var(--text-primary)]"
                >
                  {scalePercent}%
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playTick();
                    const next = Math.min(maxStudioScalePct, scalePercent + 20);
                    setScalePercent(next);
                  }}
                  disabled={scalePercent >= maxStudioScalePct}
                  aria-label="Perbesar karakter Makima"
                  title="Perbesar karakter sampai penuh layar"
                  className="flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--surface-hover)] hover:text-[var(--highlight)] disabled:opacity-35"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              <button
                type="button"
                data-testid="studio-fullscreen-btn"
                onClick={() => {
                  playTick();
                  setStudioFullScreen((prev) => {
                    const next = !prev;
                    if (next && scalePercent < 160) {
                      setScalePercent(Math.min(maxStudioScalePct, 180));
                    }
                    return next;
                  });
                }}
                aria-label={
                  studioFullScreen
                    ? "Keluar layar penuh Makima"
                    : "Perbesar Makima penuh layar"
                }
                title={
                  studioFullScreen
                    ? "Keluar layar penuh (Esc)"
                    : "Perbesar penuh layar"
                }
                className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[10px] font-semibold transition-colors ${
                  studioFullScreen
                    ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-white"
                    : "border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                }`}
              >
                {studioFullScreen ? (
                  <>
                    <Minimize2 className="h-3 w-3" aria-hidden="true" />
                    <span className="hidden sm:inline">Normal</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="h-3 w-3" aria-hidden="true" />
                    <span className="hidden sm:inline">Penuh</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  playTick();
                  setPoseDeckOpen((v) => !v);
                }}
                aria-expanded={poseDeckOpen}
                title="Buka kontrol pose & ekspresi"
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors ${
                  poseDeckOpen
                    ? "border-[var(--accent-bg)] bg-[var(--accent-soft)] text-[var(--highlight)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                <span>Pose</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  playTick();
                  toggleMute();
                }}
                aria-label={isMuted ? "Nyalakan suara" : "Bisukan suara"}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-1.5 text-[var(--highlight)] hover:border-[var(--border-strong)]"
              >
                {isMuted ? (
                  <VolumeX className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {/* Atmospheric Radial Glow & Bokeh Backdrop */}
          <div
            ref={stageGlowRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-6 rounded-full blur-3xl transition-colors"
            style={{
              background:
                "radial-gradient(circle at 50% 48%, rgba(56, 189, 248, 0.28) 0%, rgba(6,13,31,0) 70%)",
            }}
          />
          {emotionParticlesEnabled && !reducedMotion && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden"
            >
              {[
                { left: "14%", top: "24%", size: 10, dur: 6.2 },
                { left: "82%", top: "28%", size: 7, dur: 7.4 },
                { left: "22%", top: "62%", size: 6, dur: 5.8 },
                { left: "78%", top: "58%", size: 9, dur: 8.1 },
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
                    y: [0, -14, 0],
                    opacity: [0.15, 0.5, 0.15],
                  }}
                  transition={{
                    duration: b.dur,
                    repeat: Infinity,
                    delay: i * 0.9,
                    ease: "easeInOut",
                  }}
                  className="absolute rounded-full bg-[#38BDF8] blur-[1.5px]"
                />
              ))}
            </div>
          )}

          {/* Full-Scale Interactive Makima Live Canvas with Organic Touch Physics & Headpat */}
          <div className="relative z-10 my-2 flex flex-1 flex-col items-center justify-end">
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
                softBottomFade={softBottomFadeEnabled ? 0.35 : 0}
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

              {/* Textless Touch Ripple & Expressive SVG Emotion Aura FX */}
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

              {debugWireframeEnabled && (
                <div
                  data-testid="ai-studio-touch-wireframe"
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-30"
                >
                  {getDebugTouchZoneBoxes(activeVisualPose).map((box, idx) => (
                    <div
                      key={`${box.id}-${idx}`}
                      style={{
                        left: `${box.leftPct}%`,
                        top: `${box.topPct}%`,
                        width: `${box.widthPct}%`,
                        height: `${box.heightPct}%`,
                      }}
                      className={`absolute border border-dashed ${
                        box.isHandOverride
                          ? "border-amber-400/90 bg-amber-400/10"
                          : "border-[#38BDF8]/75 bg-[#38BDF8]/5"
                      }`}
                    >
                      <span className="bg-[#060D1F]/80 px-0.5 font-mono text-[8px] font-bold text-slate-200">
                        {box.id}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-1 text-center text-[11px] text-[var(--text-muted)]">
              <span>Sentuh karakter untuk berinteraksi.</span>
            </div>
          </div>

          {/* Live Voice Level Meter + Live Subtitle & Babak Playback Controls + 13-Pose Studio Deck */}
          <div className="relative z-10 space-y-2.5">
            {yapPlayback?.active ? (
              <div
                data-testid="studio-yap-controls"
                className="rounded-2xl border border-[#38BDF8]/50 bg-[#060D1F]/92 px-3.5 py-2.5 text-xs leading-relaxed text-slate-100 backdrop-blur-md space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="inline-flex items-center rounded-md bg-[#2563EB]/30 px-1.5 py-0.5 font-mono text-[9px] font-extrabold uppercase text-[#38BDF8]">
                      Babak {yapPlayback.currentIndex + 1}/{yapPlayback.total}
                    </span>
                    <span className="truncate font-mono text-[10px] font-bold text-amber-300">
                      {yapPlayback.currentLabel}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        playTick();
                        skipPrevYapSegment();
                      }}
                      disabled={yapPlayback.currentIndex <= 0}
                      aria-label="Bagian sebelumnya"
                      title="Bagian sebelumnya"
                      className="flex h-6 w-6 items-center justify-center rounded-lg border border-[#1E3460] bg-[#132347] text-slate-200 hover:border-[#38BDF8] disabled:opacity-35"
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
                      className="inline-flex h-6 items-center gap-1 rounded-lg bg-[#2563EB] px-2 text-[10px] font-bold text-white hover:opacity-90"
                    >
                      {yapPlayback.paused ? (
                        <>
                          <Play className="h-3 w-3" />
                          <span>Lanjut</span>
                        </>
                      ) : (
                        <>
                          <Pause className="h-3 w-3" />
                          <span>Jeda</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      data-testid="studio-yap-speed-btn"
                      onClick={() => {
                        playTick();
                        const nextSpeed =
                          yapSpeed < 1.2 ? 1.25 : yapSpeed < 1.45 ? 1.5 : 1.0;
                        setYapSpeed(nextSpeed);
                      }}
                      title="Kecepatan putar Kuliah Mini (1.0× – 1.5×)"
                      className="inline-flex h-6 items-center rounded-lg border border-[#1E3460] bg-[#132347] px-1.5 font-mono text-[10px] font-bold text-amber-300 hover:border-[#38BDF8]"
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
                      aria-label="Lewati bagian ini"
                      title="Lewati bagian ini"
                      className="inline-flex h-6 items-center gap-0.5 rounded-lg border border-[#1E3460] bg-[#132347] px-1.5 text-[10px] font-bold text-[#38BDF8] hover:border-[#38BDF8]"
                    >
                      <span>Skip</span>
                      <SkipForward className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      data-testid="studio-yap-stop-btn"
                      onClick={() => {
                        playTick();
                        stopYap();
                      }}
                      aria-label="Hentikan kuliah mini"
                      title="Hentikan"
                      className="flex h-6 w-6 items-center justify-center rounded-lg border border-[#1E3460] bg-[#132347] text-slate-300 hover:border-rose-400 hover:text-rose-300"
                    >
                      <Square className="h-2.5 w-2.5" />
                    </button>
                  </div>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-[#132347]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#2563EB] to-[#38BDF8] transition-all duration-300"
                    style={{
                      width: `${Math.round(
                        ((yapPlayback.currentIndex + 1) /
                          Math.max(1, yapPlayback.total)) *
                          100
                      )}%`,
                    }}
                  />
                </div>
                <p
                  data-testid="studio-yap-subtitle"
                  className="line-clamp-3 text-[11px] leading-relaxed text-slate-100"
                >
                  {yapPlayback.currentText}
                </p>
              </div>
            ) : (
              currentBubble && (
                <div className="rounded-2xl border border-[#38BDF8]/30 bg-[#060D1F]/85 px-3.5 py-2 text-xs leading-relaxed text-slate-100 backdrop-blur-md">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="font-mono text-[9px] font-black uppercase tracking-widest text-amber-300">
                      {MAKIMA_NAME}
                    </span>
                    <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[#132347]">
                      <div
                        ref={audioBarRef}
                        className="h-full rounded-full bg-gradient-to-r from-[#2563EB] to-[#38BDF8] transition-all duration-75"
                        style={{ width: "6%", opacity: 0.28 }}
                      />
                    </div>
                  </div>
                  <p className="line-clamp-3">{currentBubble}</p>
                </div>
              )
            )}

            {/* Clean Quick Mood Strip + Collapsible Full Pose Studio Deck */}
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <button
                  type="button"
                  data-testid="studio-pose-deck-toggle"
                  aria-expanded={poseDeckOpen}
                  onClick={() => {
                    playTick();
                    setPoseDeckOpen((v) => !v);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-1 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--highlight)] hover:text-[var(--text-primary)]"
                >
                  <span>Pose ({VISUAL_POSE_TEST_OPTIONS.length})</span>
                  {poseDeckOpen ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </button>

                <div className="flex items-center gap-1">
                  {visualPoseOverride && (
                    <button
                      type="button"
                      onClick={() => setVisualPoseOverride(null, false)}
                      className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      Auto
                    </button>
                  )}
                  <span className="font-mono text-[9px] text-[var(--text-muted)]">
                    {poseDeckOpen ? "Lipat" : "Semua"}
                  </span>
                </div>
              </div>

              {/* Essential 1-Line Quick Mood & Pose Bar (Clean by default) */}
              {!poseDeckOpen && (
                <div className="flex flex-wrap items-center gap-1">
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
                        className={`rounded-lg border px-2 py-1 text-[10px] font-bold transition-colors ${
                          active
                            ? "border-[#38BDF8] bg-[#2563EB] text-white"
                            : "border-[#1E3460] bg-[#132347]/70 text-slate-300 hover:border-[#38BDF8]/70 hover:text-[#38BDF8]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    data-testid="studio-emotion-affectionate"
                    onClick={() => {
                      playTick();
                      void expressEmotion("affectionate");
                    }}
                    className={`rounded-lg border px-2 py-1 text-[10px] font-bold transition-colors ${
                      emotion === "joy" && activeVisualPose === "heart_hands"
                        ? "border-amber-400 bg-amber-500/25 text-amber-200"
                        : "border-[#1E3460] bg-[#0C1730] text-slate-300 hover:border-amber-400/70 hover:text-amber-200"
                    }`}
                  >
                    Hangat
                  </button>
                </div>
              )}

              {/* Full Expanded Studio Deck (21 Poses + 10 Gestures + 12 Emotions + Blink/Talk Test) */}
              {poseDeckOpen && (
                <div className="space-y-2 pt-0.5">
                  <div className="flex flex-wrap gap-1">
                    {VISUAL_POSE_TEST_OPTIONS.map((opt) => {
                      const active = activeVisualPose === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`studio-pose-${opt.id}`}
                          onClick={() => {
                            playTick();
                            if (opt.id === "startle" || opt.id === "shocked") setStartleTick((t) => t + 1);
                            setVisualPoseOverride(opt.id, true);
                          }}
                          className={`rounded-lg border px-2 py-1 text-[10px] font-bold transition-colors ${
                            active
                              ? "border-[#38BDF8] bg-[#2563EB] text-white"
                              : "border-[#1E3460] bg-[#132347]/70 text-slate-300 hover:border-[#38BDF8]/70 hover:text-[#38BDF8]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="border-t border-[#1E3460] pt-1.5">
                    <div className="mb-1 flex items-center justify-between px-0.5">
                      <span className="font-mono text-[9px] font-bold uppercase tracking-widest text-[#38BDF8]">
                        Gestur Kinetik ({KINETIC_GESTURE_LIST.length})
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          data-testid="ai-studio-blink-btn"
                          onClick={() => {
                            playTick();
                            triggerTestBlink();
                          }}
                          title="Uji Kedip 3-Tahap"
                          className="inline-flex items-center gap-1 rounded-md border border-[#1E3460] bg-[#132347]/90 px-1.5 py-0.5 text-[9px] font-bold text-slate-200 hover:border-[#38BDF8] hover:text-[#38BDF8]"
                        >
                          <Eye className="h-2.5 w-2.5" />
                          <span>Blink</span>
                        </button>
                        <button
                          type="button"
                          data-testid="ai-studio-talk-btn"
                          onClick={handleToggleTestTalk}
                          title="Uji Lip-Sync 4 Viseme"
                          className={`rounded-md border px-1.5 py-0.5 text-[9px] font-bold transition-colors ${
                            testTalkActive
                              ? "border-[#38BDF8] bg-[#38BDF8]/25 text-[#38BDF8]"
                              : "border-[#1E3460] bg-[#132347]/90 text-slate-200 hover:border-[#38BDF8] hover:text-[#38BDF8]"
                          }`}
                        >
                          Talk
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {KINETIC_GESTURE_LIST.slice(0, 10).map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          data-testid={`studio-gesture-${g.id}`}
                          onClick={() => {
                            playTick();
                            triggerKineticGesture(g.id);
                          }}
                          className={`rounded-lg border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                            activeKineticGesture?.id === g.id
                              ? "border-[#38BDF8] bg-[#2563EB] text-white"
                              : "border-[#1E3460] bg-[#0C1730] text-slate-300 hover:border-[#38BDF8]/70 hover:text-[#38BDF8]"
                          }`}
                        >
                          {g.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="border-t border-[#1E3460] pt-1.5">
                    <div className="mb-1 px-0.5 font-mono text-[9px] font-bold uppercase tracking-widest text-amber-300">
                      Ekspresi Emosi Real-Time
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {QUICK_EMOTION_PRESETS.map((em) => (
                        <button
                          key={em.id}
                          type="button"
                          data-testid={`studio-emotion-${em.id}`}
                          onClick={() => {
                            playTick();
                            if (em.id === "shocked") setStartleTick((t) => t + 1);
                            void expressEmotion(em.id);
                          }}
                          className={`rounded-lg border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                            emotion === em.emotion && activeVisualPose === em.visualPose
                              ? "border-amber-400 bg-amber-500/25 text-amber-200"
                              : "border-[#1E3460] bg-[#0C1730] text-slate-300 hover:border-amber-400/70 hover:text-amber-200"
                          }`}
                        >
                          {em.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* RIGHT: Full AI Tutor, Voice Call, AI Study Toolbox & Character/Voice Controls */}
        <section className="bento-card flex min-w-0 flex-col overflow-hidden lg:col-span-7">
          {/* 3 Studio Tabs */}
          <div className="border-b border-[var(--border-subtle)] p-2.5">
            <div
              role="tablist"
              aria-label="Tab Makima AI Studio"
              className="tab-tray grid w-full grid-cols-3"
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
              className={`relative flex min-h-[440px] flex-1 flex-col ${
                isDraggingFile ? "ring-2 ring-inset ring-[#38BDF8]" : ""
              }`}
            >
              {isDraggingFile && (
                <div className="pointer-events-none absolute inset-3 z-20 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#38BDF8] bg-[#060D1F]/90 text-center backdrop-blur-sm">
                  <Paperclip className="h-6 w-6 text-[#38BDF8]" />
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
                            ? "border-[#38BDF8] bg-[#2563EB]/25 text-[var(--text-primary)]"
                            : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[#38BDF8]/50 hover:text-[var(--text-primary)]"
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
                    className="inline-flex items-center gap-1 rounded-xl border border-[#38BDF8]/45 bg-[#2563EB]/18 px-2.5 py-1 text-[11px] font-bold text-[#38BDF8] transition-colors hover:bg-[#2563EB]/30"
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
                            : isSpeaking
                            ? "animate-pulse bg-[#38BDF8]"
                            : "bg-amber-400"
                        }`}
                      />
                      <span className="truncate font-bold text-emerald-200">
                        {isListening
                          ? liveTranscript || "Mendengarkan suaramu secara hands-free…"
                          : isThinking
                          ? "Makima sedang menyiapkan jawaban…"
                          : isSpeaking || isAudioPlaying
                          ? "Makima sedang berbicara… (mic otomatis mute)"
                          : isEchoGuarding
                          ? "Menyiapkan mikrofon…"
                          : "Telepon 2-arah aktif"}
                      </span>
                    </div>
                    {(isSpeaking || isAudioPlaying) && (
                      <button
                        type="button"
                        onClick={handleBargeIn}
                        className="rounded-lg border border-[#38BDF8]/50 bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] font-bold text-[#38BDF8]"
                      >
                        Potong &amp; Bicara
                      </button>
                    )}
                  </div>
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
                          playTick();
                          void expressEmotion(btn.id, { speak: true });
                        }}
                        className="rounded-lg border border-emerald-400/25 bg-[var(--surface-bg)]/80 px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-emerald-400/60 hover:text-[var(--text-primary)]"
                      >
                        {btn.label}
                      </button>
                    ))}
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
              <div className="flex-1 space-y-3 overflow-y-auto p-4 max-h-[460px]">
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
                                : "border border-[#38BDF8]/30 bg-[var(--surface-bg)] text-[var(--text-primary)]"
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
                                          : "border-[#38BDF8]/40 bg-[#2563EB]/20 text-[#38BDF8]"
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
                                          className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface-panel)] px-2.5 py-1 text-[10px] font-bold text-[var(--highlight)] hover:border-[#38BDF8]"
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
                                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-0.5 text-[10px] font-bold text-[var(--highlight)] hover:border-[#38BDF8]"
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
                      <div className="inline-flex items-center gap-2 rounded-xl border border-[#38BDF8]/30 bg-[var(--surface-bg)] px-3.5 py-2 text-xs italic text-[var(--text-secondary)]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#38BDF8]" />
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
                      className="shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] font-semibold text-[var(--highlight)] hover:border-[#38BDF8]"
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
                        : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[#38BDF8]"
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
                            ? "border-[#38BDF8] bg-[#2563EB] text-white"
                            : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[#38BDF8]/60 hover:text-[var(--text-primary)]"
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
                    <div className="inline-flex items-center gap-2 text-[11px] font-semibold text-[#38BDF8]">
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
                        className="flex items-center justify-between gap-2 rounded-xl border border-[#38BDF8]/40 bg-[#132347]/70 px-2.5 py-1.5"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {pendingAttachment.previewImageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={pendingAttachment.previewImageUrl}
                              alt={pendingAttachment.name}
                              className="h-8 w-8 shrink-0 rounded-lg object-cover border border-[#38BDF8]/30"
                            />
                          ) : (
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2563EB]/25 text-[#38BDF8]">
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
                            className="rounded-lg border border-[#38BDF8]/45 bg-[#2563EB]/20 px-2 py-1 text-[10px] font-bold text-[#38BDF8] hover:bg-[#2563EB]/30 disabled:opacity-40"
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
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)] text-[var(--text-secondary)] transition-colors hover:border-[#38BDF8] hover:text-[#38BDF8] disabled:opacity-40"
                >
                  {attachmentLoadingMsg ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#38BDF8]" />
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
                      : "border-[var(--border-strong)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[#38BDF8] hover:text-[#38BDF8]"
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
                  className="min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3.5 py-2.5 text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[#38BDF8] focus:outline-none"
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
            <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5 max-h-[600px]">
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
                    className="w-full resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[#38BDF8] focus:outline-none"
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
                      <span className="font-mono text-[10px] font-bold text-[#22c55e]">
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
                        className="inline-flex items-center gap-1 rounded-lg border border-[#38BDF8]/40 bg-[var(--surface-panel)] px-2.5 py-1 text-[10px] font-bold text-[#38BDF8]"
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
                                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[#38BDF8] focus:outline-none"
                                />
                              </div>
                            )}
                            {open && (
                              <div className="mt-2 rounded-lg border border-[#38BDF8]/30 bg-[var(--surface-bg)] p-2.5 text-xs space-y-1">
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
                    className="w-full resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[#38BDF8] focus:outline-none"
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
                          className="inline-flex items-center gap-1 rounded-lg border border-[#38BDF8]/40 bg-[var(--surface-panel)] px-2.5 py-1 text-[10px] font-bold text-[#38BDF8]"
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
                    <div className="rounded-xl border border-[#38BDF8]/35 bg-[var(--surface-panel)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)]">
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
                  <div className="rounded-2xl border border-[#38BDF8]/30 bg-[var(--surface-bg)] p-4 sm:p-5 space-y-4">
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
                                : "border-[#38BDF8]/35 bg-[#132347] text-[#38BDF8]"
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
                            ? "border border-[#38BDF8]/50 bg-[#132347] text-[#38BDF8] hover:bg-[#1A2F5E]"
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
                          <span className="font-mono font-semibold text-[#38BDF8]">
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
                              className={`rounded-xl border p-3 text-left transition-all ${
                                active
                                  ? isVoiceMuted
                                    ? "border-amber-400/50 bg-amber-500/10 text-[var(--text-primary)]"
                                    : "border-[#38BDF8] bg-[#2563EB]/20 text-[var(--text-primary)] shadow-[0_0_16px_rgba(56,189,248,0.14)]"
                                  : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[#38BDF8]/50 hover:text-[var(--text-primary)]"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="text-xs font-extrabold">
                                  {opt.label}
                                </span>
                                <span
                                  className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                                    active && !isVoiceMuted
                                      ? "bg-[#38BDF8]/20 text-[#38BDF8]"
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
                        <div className="rounded-xl border border-[#38BDF8]/35 bg-[#132347]/60 px-3 py-2.5 text-[11px] leading-relaxed text-slate-200 space-y-1.5">
                          <div>
                            <strong className="text-[#38BDF8]">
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
                            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] focus:border-[#38BDF8] focus:outline-none"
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
                              className={`rounded-xl border p-3 text-left transition-all ${
                                active
                                  ? "border-[#38BDF8] bg-[#2563EB]/20 text-[var(--text-primary)] shadow-[0_0_16px_rgba(56,189,248,0.16)]"
                                  : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[#38BDF8]/50 hover:text-[var(--text-primary)]"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="text-xs font-extrabold">
                                  {opt.label}
                                </span>
                                {active && (
                                  <Check className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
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

                    {/* 4. Volume Suara (Real-Time) */}
                    <div className="space-y-2 border-t border-[var(--border-subtle)]/70 pt-4">
                      <div className="flex items-center justify-between text-xs font-bold text-[var(--text-primary)]">
                        <span>Volume Suara</span>
                        <span className="font-mono text-[var(--highlight)]">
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

              {/* 5. 1 Toggle: Efek Animasi Penuh */}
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
                        ? "border-[#38BDF8]/50 bg-[var(--surface-bg)] text-[var(--text-primary)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-bg)]/70 text-[var(--text-secondary)]"
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="text-xs font-extrabold text-[var(--text-primary)]">
                        Efek Animasi Penuh
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        Gerak WebGL halus, ayunan rambut &amp; partikel emosi real-time
                      </div>
                    </div>
                    <span
                      className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                        fullAnimOn ? "bg-[#2563EB]" : "bg-[var(--surface-elevated)]"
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
      </div>
    </div>
  );
}
