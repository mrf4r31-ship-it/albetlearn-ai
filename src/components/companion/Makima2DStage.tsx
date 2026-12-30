"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AnimatePresence,
  motion,
  type PanInfo,
} from "framer-motion";
import {
  CheckCircle2,
  Eye,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Minus,
  Pause,
  Phone,
  PhoneOff,
  Play,
  Plus,
  Send,
  Settings,
  SkipForward,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  makimaTelemetryChannel,
  QUICK_EMOTION_PRESETS,
  useCompanionStore,
} from "@/store/useCompanionStore";
import {
  MAKIMA_NAME,
  type CompanionDepthPreference,
  type CompanionTriggerContext,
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
  isSilhouetteOpaqueAtClientPoint,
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
import {
  KINETIC_GESTURE_LIST,
} from "@/lib/companion/gestureLibrary";
import {
  AGENT_NAV_LABELS,
  executeAgentAction,
  type AgentNavigationTarget,
} from "@/lib/companion/agentActions";
import { captureLiveScreenContext } from "@/lib/companion/screenContext";
import { VoiceStatusPill } from "@/components/companion/VoiceStatusPill";
import { useMakimaIdleChoreographer } from "@/lib/companion/useMakimaIdleChoreographer";
import { useVoiceCallMic } from "@/lib/companion/useVoiceCallMic";
import type {
  BodyTouchImpulse,
  CompanionTelemetrySnapshot,
} from "@/lib/companion/motionPhysics";
import { playFlip, playTick } from "@/lib/audio/soundEngine";

const TEST_ALL_POSES_SEQUENCE: readonly VisualPoseId[] = [
  "idle",
  "idle_lip",
  "smile",
  "smug",
  "think",
  "think_alt",
  "tease",
  "shy",
  "flustered",
  "cute_cheek",
  "cute_peace",
  "heart_hands",
  "encourage",
  "praise_clap",
  "celebrate",
  "shocked",
  "pout",
  "annoyed",
  "angry",
  "side",
  "sleepy",
];

export interface CompanionHostProps {
  activeView: string;
  activeMode?: string | null;
  zenMode: boolean;
  reducedMotion: boolean;
  tutorSidebarOpen?: boolean;
  activeModuleTitle?: string | null;
  activeModuleSummary?: string | null;
  dueCount?: number;
  streakDays?: number;
  level?: number;
  rankLabel?: string;
  dailyQuestProgress?: string;
  onOpenSettings?: () => void;
}

export function Makima2DStage({
  activeView,
  activeMode,
  zenMode,
  reducedMotion,
  tutorSidebarOpen = false,
  activeModuleTitle,
  activeModuleSummary,
  dueCount,
  streakDays,
  level,
  rankLabel,
  dailyQuestProgress,
  onOpenSettings,
}: CompanionHostProps) {
  const {
    enabled,
    floatingEnabled,
    scalePercent,
    position,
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
    debugTelemetryEnabled,
    debugWireframeEnabled,
    activeKineticGesture,
    motionMaskEnabled,
    defringeRimEnabled,
    softBottomFadeEnabled,
    autoBlinkLipSyncEnabled,
    emotionParticlesEnabled,
    voiceSource,
    voiceNotice,
    replyDepthPreference,
    yapPlayback,
    chatOpen,
    minimized,
    isSpeaking,
    isAudioPlaying,
    isThinking,
    isPodcastPlaying,
    voiceCallActive,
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
    bubbleVisible,
    messages,
    setScalePercent,
    setPosition,
    setChatOpen,
    setMinimized,
    setReplyDepthPreference,
    toggleMute,
    setVisualPoseOverride,
    expressEmotion,
    triggerTestBlink,
    triggerKineticGesture,
    setTestTalkActive,
    hideBubble,
    clearChat,
    speakSegments,
    pauseYap,
    resumeYap,
    skipNextYapSegment,
    stopYap,
    setYapSpeed,
    triggerReaction,
    triggerBodyZoneReaction,
    tickAnnoyanceDecay,
    sendChat,
  } = useCompanionStore();

  const constraintsRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const bodyHitRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);
  const hoverLeaveTimerRef = useRef<number | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const draggedDistanceRef = useRef(0);
  const dragVelocityRef = useRef({ x: 0, y: 0 });
  const activeFrameRef = useRef<{ url: string; cal: PoseCalibrationEntry }>({
    url:
      FALLBACK_MANIFEST.idleFrames.idle_open_closed ??
      "/companion/makima/idle_open_closed.webp",
    cal: resolvePoseCalibration(FALLBACK_MANIFEST, "idle"),
  });
  const touchImpulseRef = useRef<{
    seq: number;
    impulse: BodyTouchImpulse | null;
  }>({ seq: 0, impulse: null });
  const headRubAccumRef = useRef({ lastX: 0, dist: 0, lastFiredAt: 0 });
  const touchRippleTimerRef = useRef<number | null>(null);
  const glowAuraRef = useRef<HTMLDivElement>(null);
  const soundRingRef = useRef<HTMLDivElement>(null);
  const telemetryHudRef = useRef<HTMLDivElement>(null);
  const testTalkTimerRef = useRef<number | null>(null);
  const testAllPosesTimerRef = useRef<number | null>(null);
  const demoGesturesTimerRef = useRef<number | null>(null);

  const [manifest, setManifest] = useState<MakimaManifest>(FALLBACK_MANIFEST);
  const [viewport, setViewport] = useState({ width: 1440, height: 900 });
  const [hovered, setHovered] = useState(false);
  const [poseMenuOpen, setPoseMenuOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState<"pose" | "gesture">("pose");
  const [mobileControlsOpen, setMobileControlsOpen] = useState(false);
  const [startleTick, setStartleTick] = useState(0);
  const [liveDragOffsetY, setLiveDragOffsetY] = useState(0);
  const [touchRipple, setTouchRipple] = useState<ActiveTouchFx | null>(null);
  const [osReducedMotion, setOsReducedMotion] = useState(false);
  const [testAllPosesIndex, setTestAllPosesIndex] = useState<number | null>(null);
  const [demoGestureIndex, setDemoGestureIndex] = useState<number | null>(null);
  const [measuredPillWidth, setMeasuredPillWidth] = useState<number>(296);

  const effectiveReducedMotion = reducedMotion || osReducedMotion;

  const [chatInput, setChatInput] = useState("");
  const [isResizing, setIsResizing] = useState(false);
  const resizeStartRef = useRef<{
    clientX: number;
    clientY: number;
    startScale: number;
  } | null>(null);

  // Rehydrate companion store safely on mount & load manifest ONCE (zero 404)
  useEffect(() => {
    void useCompanionStore.persist.rehydrate();
    let active = true;
    void loadMakimaManifest().then((loaded) => {
      if (active) {
        setManifest(loaded);
        const initUrl =
          loaded.idleFrames.idle_open_closed ??
          "/companion/makima/idle_open_closed.webp";
        activeFrameRef.current = {
          url: initUrl,
          cal: resolvePoseCalibration(loaded, "idle"),
        };
        ensureAlphaMaskLoaded(initUrl);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Natural passive annoyance decay (~3.5 pts/s after 6s undisturbed)
  useEffect(() => {
    if (annoyance <= 0 && angerStage === 0) return;
    const id = window.setInterval(() => {
      tickAnnoyanceDecay();
    }, 1000);
    return () => window.clearInterval(id);
  }, [angerStage, annoyance, tickAnnoyanceDecay]);

  // True silhouette click-through: toggle body hitbox pointerEvents based on live alpha mask
  useEffect(() => {
    const onWindowPointerMove = (e: PointerEvent) => {
      const hitEl = bodyHitRef.current;
      if (!hitEl) return;
      // Keep pointer-events auto while actively dragging
      if (e.buttons !== 0 && draggedDistanceRef.current > 2) {
        hitEl.style.pointerEvents = "auto";
        return;
      }
      const rect = hitEl.getBoundingClientRect();
      const insideRect =
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom;
      if (!insideRect) {
        // Restore auto when cursor leaves bounding box so initial hover/click on silhouette works cleanly
        hitEl.style.pointerEvents = "auto";
        return;
      }
      const opaque = isSilhouetteOpaqueAtClientPoint(
        activeFrameRef.current.url,
        e.clientX,
        e.clientY,
        rect,
        activeFrameRef.current.cal
      );
      hitEl.style.pointerEvents = opaque ? "auto" : "none";
    };

    window.addEventListener("pointermove", onWindowPointerMove, {
      passive: true,
    });
    return () =>
      window.removeEventListener("pointermove", onWindowPointerMove);
  }, []);

  const handleActiveFrameChange = useCallback(
    (url: string, cal: PoseCalibrationEntry) => {
      activeFrameRef.current = { url, cal };
      ensureAlphaMaskLoaded(url);
    },
    []
  );

  // Track viewport size cleanly & auto-clamp on resize + respect OS prefers-reduced-motion
  useEffect(() => {
    const syncViewport = () => {
      setViewport({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };
    syncViewport();
    window.addEventListener("resize", syncViewport);

    const mq =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    const syncMotionPref = () => {
      setOsReducedMotion(Boolean(mq?.matches));
    };
    syncMotionPref();
    mq?.addEventListener?.("change", syncMotionPref);

    return () => {
      window.removeEventListener("resize", syncViewport);
      mq?.removeEventListener?.("change", syncMotionPref);
    };
  }, []);

  const handleLongIdleNudge = useCallback(() => {
    void triggerReaction("idle", {
      moduleTitle: activeModuleTitle ?? undefined,
    });
  }, [activeModuleTitle, triggerReaction]);

  // Shared Living Idle Choreographer (24–38s weighted anti-repeat stance rotation + reliable 68s idle check-in)
  const autoIdlePose = useMakimaIdleChoreographer({
    enabled:
      enabled &&
      !tutorSidebarOpen &&
      activeView !== "landing" &&
      activeView !== "ai-studio",
    minIntervalMs: 24_000,
    maxIntervalMs: 38_000,
    includeAlt: true,
    naturalness,
    reducedMotion: effectiveReducedMotion,
    longIdleMs: 68_000,
    onLongIdle: handleLongIdleNudge,
    pauseWhenChatOpen: true,
  });

  // Measure Hover Control Pill width whenever visible so left/right viewport clamp is exact
  const showControlsNow = hovered || mobileControlsOpen || poseMenuOpen;
  useEffect(() => {
    if (!showControlsNow) return;
    const el = pillRef.current;
    if (!el) return;
    const measure = () => {
      // offsetWidth returns exact unscaled layout width even during Framer Motion scale entrance
      const w = Math.ceil(el.offsetWidth || el.getBoundingClientRect().width);
      if (w > 40) setMeasuredPillWidth(w);
    };
    measure();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    return undefined;
  }, [showControlsNow, chatOpen, testTalkActive, viewport.width]);

  const handleEnterHover = useCallback(() => {
    if (hoverLeaveTimerRef.current) {
      window.clearTimeout(hoverLeaveTimerRef.current);
      hoverLeaveTimerRef.current = null;
    }
    setHovered(true);
  }, []);

  const handleLeaveHover = useCallback(() => {
    if (hoverLeaveTimerRef.current) {
      window.clearTimeout(hoverLeaveTimerRef.current);
    }
    hoverLeaveTimerRef.current = window.setTimeout(() => {
      hoverLeaveTimerRef.current = null;
      setHovered(false);
    }, 280);
  }, []);

  // Close Pose Picker cleanly when clicking outside the companion
  useEffect(() => {
    if (!poseMenuOpen) return;
    const onOutsidePointerDown = (e: PointerEvent) => {
      if (
        anchorRef.current &&
        e.target instanceof Node &&
        !anchorRef.current.contains(e.target)
      ) {
        setPoseMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", onOutsidePointerDown);
    return () => window.removeEventListener("pointerdown", onOutsidePointerDown);
  }, [poseMenuOpen]);

  // Scroll chat drawer to newest reply
  useEffect(() => {
    if (chatOpen) {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [messages.length, chatOpen]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (hoverLeaveTimerRef.current) {
        window.clearTimeout(hoverLeaveTimerRef.current);
      }
      if (testTalkTimerRef.current) {
        window.clearTimeout(testTalkTimerRef.current);
      }
      if (testAllPosesTimerRef.current) {
        window.clearInterval(testAllPosesTimerRef.current);
      }
      if (demoGesturesTimerRef.current) {
        window.clearInterval(demoGesturesTimerRef.current);
      }
      if (touchRippleTimerRef.current) {
        window.clearTimeout(touchRippleTimerRef.current);
      }
      // Do NOT call stopVoice() on unmount — voice playback belongs to global
      // useCompanionStore and must keep playing seamlessly when switching views
      // or opening Studio/drawers.
    };
  }, []);

  const contextPayload: CompanionTriggerContext = useMemo(
    () => ({
      moduleTitle: activeModuleTitle ?? undefined,
      moduleSummary: activeModuleSummary ?? undefined,
      activeMode: activeMode ?? activeView,
      dueCount,
      streakDays,
      level,
      rankLabel,
      dailyQuestProgress,
    }),
    [
      activeMode,
      activeModuleSummary,
      activeModuleTitle,
      activeView,
      dailyQuestProgress,
      dueCount,
      level,
      rankLabel,
      streakDays,
    ]
  );

  const clearStageChatInput = useCallback(() => {
    setChatInput("");
  }, []);

  const isStageMicOwnerActive =
    enabled &&
    activeView !== "landing" &&
    activeView !== "ai-studio" &&
    !tutorSidebarOpen;

  const {
    isListening,
    isEchoGuarding,
    liveTranscript,
    callError,
    toggleVoiceCall: handleToggleVoiceCall,
    toggleMic: handleToggleMic,
    bargeIn: handleBargeIn,
  } = useVoiceCallMic({
    ownerId: "makima-stage",
    isOwnerActive: isStageMicOwnerActive,
    contextPayload,
    greetingText:
      "Halo… aku sudah tersambung. Katakan saja apa yang sedang kamu pikirkan, aku mendengarkan.",
    onBeforeSendTranscript: clearStageChatInput,
  });

  const stopTestAllPoses = useCallback(() => {
    if (testAllPosesTimerRef.current) {
      window.clearInterval(testAllPosesTimerRef.current);
      testAllPosesTimerRef.current = null;
    }
    setTestAllPosesIndex(null);
  }, []);

  const handleToggleTestAllPoses = useCallback(() => {
    playTick();
    if (testAllPosesTimerRef.current !== null) {
      stopTestAllPoses();
      setVisualPoseOverride(null, false);
      return;
    }
    let idx = 0;
    setTestAllPosesIndex(0);
    setVisualPoseOverride(TEST_ALL_POSES_SEQUENCE[0], true);
    testAllPosesTimerRef.current = window.setInterval(() => {
      idx += 1;
      if (idx >= TEST_ALL_POSES_SEQUENCE.length) {
        stopTestAllPoses();
        setVisualPoseOverride(null, false);
        return;
      }
      setTestAllPosesIndex(idx);
      setVisualPoseOverride(TEST_ALL_POSES_SEQUENCE[idx], true);
    }, 1200);
  }, [setVisualPoseOverride, stopTestAllPoses]);

  const handleToggleTestTalk = useCallback(() => {
    playTick();
    if (testTalkActive) {
      if (testTalkTimerRef.current) {
        window.clearTimeout(testTalkTimerRef.current);
        testTalkTimerRef.current = null;
      }
      setTestTalkActive(false);
      return;
    }
    // ~11.5s multi-clause Indonesian phrase test directly on the CURRENTLY ACTIVE pose!
    setTestTalkActive(true);
    if (testTalkTimerRef.current) window.clearTimeout(testTalkTimerRef.current);
    testTalkTimerRef.current = window.setTimeout(() => {
      testTalkTimerRef.current = null;
      setTestTalkActive(false);
    }, 11500);
  }, [setTestTalkActive, testTalkActive]);

  const stopDemoGestures = useCallback(() => {
    if (demoGesturesTimerRef.current) {
      window.clearInterval(demoGesturesTimerRef.current);
      demoGesturesTimerRef.current = null;
    }
    setDemoGestureIndex(null);
  }, []);

  const handleToggleDemoGestures = useCallback(() => {
    playTick();
    if (demoGesturesTimerRef.current !== null) {
      stopDemoGestures();
      return;
    }
    stopTestAllPoses();
    let idx = 0;
    setDemoGestureIndex(0);
    triggerKineticGesture(KINETIC_GESTURE_LIST[0].id);
    demoGesturesTimerRef.current = window.setInterval(() => {
      idx += 1;
      if (idx >= KINETIC_GESTURE_LIST.length) {
        stopDemoGestures();
        return;
      }
      setDemoGestureIndex(idx);
      triggerKineticGesture(KINETIC_GESTURE_LIST[idx].id);
    }, 1800);
  }, [stopDemoGestures, stopTestAllPoses, triggerKineticGesture]);

  const handleTelemetryFrame = useCallback((snap: CompanionTelemetrySnapshot) => {
    makimaTelemetryChannel.pose = snap.pose;
    makimaTelemetryChannel.breathPhase = snap.breathPhase;
    makimaTelemetryChannel.headSpringX = snap.headSpringX;
    makimaTelemetryChannel.headSpringY = snap.headSpringY;
    makimaTelemetryChannel.hairLagX = snap.hairLagX;
    makimaTelemetryChannel.hairLagY = snap.hairLagY;
    makimaTelemetryChannel.blinkState = snap.blinkState;
    makimaTelemetryChannel.swapType = snap.swapType;
    makimaTelemetryChannel.fps = snap.fps;
    makimaTelemetryChannel.meshTier = snap.meshTier ?? "40x52";
    makimaTelemetryChannel.activeGesture = snap.activeGesture ?? null;
    makimaTelemetryChannel.viseme = snap.viseme ?? "closed";
    makimaTelemetryChannel.voiceBands = snap.voiceBands ?? {
      low: 0,
      mid: 0,
      high: 0,
    };
    makimaTelemetryChannel.lastZone = snap.lastZone ?? "none";
    makimaTelemetryChannel.zoneCount = snap.zoneCount ?? 0;
    makimaTelemetryChannel.angerStage = snap.angerStage ?? 0;
    makimaTelemetryChannel.annoyance = snap.annoyance ?? 0;

    if (telemetryHudRef.current) {
      const vb = snap.voiceBands ?? { low: 0, mid: 0, high: 0 };
      telemetryHudRef.current.textContent =
        `${snap.fps}fps | ${snap.meshTier ?? "40x52"} | pose:${snap.pose} | ` +
        `gest:${snap.activeGesture ?? "idle"} | vis:${snap.viseme ?? "closed"} ` +
        `[${vb.low.toFixed(2)}/${vb.mid.toFixed(2)}/${vb.high.toFixed(2)}] | ` +
        `z:${snap.lastZone ?? "none"}(${snap.zoneCount ?? 0}) | S${snap.angerStage ?? 0}(${snap.annoyance ?? 0}%) | ` +
        `hair:${snap.hairLagX.toFixed(2)},${snap.hairLagY.toFixed(2)}`;
    }
  }, []);

  const handleGlowFrame = useCallback((cssRgba: string) => {
    if (glowAuraRef.current) {
      glowAuraRef.current.style.background = `radial-gradient(circle at 50% 54%, ${cssRgba} 0%, rgba(6,13,31,0) 72%)`;
    }
  }, []);

  const handleAudioLevelFrame = useCallback((levelVal: number) => {
    if (!soundRingRef.current) return;
    const scale = 0.92 + levelVal * 0.22;
    const opacity = levelVal > 0.05 ? Math.min(0.6, 0.14 + levelVal * 0.5) : 0;
    soundRingRef.current.style.transform = `scale(${scale.toFixed(3)})`;
    soundRingRef.current.style.opacity = opacity.toFixed(3);
  }, []);

  const isUserTypingChat = chatOpen && chatInput.trim().length > 0 && !isSpeaking && !isThinking;

  const activeVisualPose: VisualPoseId = useMemo(() => {
    if (visualPoseOverride) return visualPoseOverride;
    if (isUserTypingChat) return "think_alt";
    if (hovered && pose === "idle" && gesture === "idle" && !isSpeaking && !isThinking) {
      return "smile";
    }
    return resolveVisualPose({
      pose,
      gesture,
      emotion,
      speechTone,
      isThinking,
      isSpeaking: isSpeaking || testTalkActive,
      audioPlaying: isAudioPlaying || testTalkActive,
      visualPoseOverride,
      autoIdlePose,
    });
  }, [
    autoIdlePose,
    emotion,
    gesture,
    hovered,
    isAudioPlaying,
    isSpeaking,
    isThinking,
    isUserTypingChat,
    pose,
    speechTone,
    testTalkActive,
    visualPoseOverride,
  ]);

  // Keep expressive emotion particles synced to active emotion/gesture even while lip-syncing
  const particleMood: VisualPoseId =
    isAudioPlaying && !visualPoseOverride
      ? gesture === "pout" || gesture === "warn" || emotion === "pout"
        ? "pout"
        : gesture === "shy" ||
          gesture === "touch" ||
          emotion === "shy" ||
          speechTone === "affectionate"
        ? "shy"
        : gesture === "celebrate" ||
          gesture === "reward" ||
          gesture === "praise" ||
          emotion === "proud" ||
          emotion === "joy"
        ? "celebrate"
        : activeVisualPose
      : activeVisualPose;

  if (!enabled || activeView === "landing" || activeView === "ai-studio") return null;

  const isMobile = viewport.width < 768;

  // Single-Presence Rule: hide floating Makima seamlessly while right Tutor panel is open
  // (Makima's compact expressive avatar is rendered inside the Tutor panel header instead)
  if (tutorSidebarOpen) {
    return (
      <div
        className="no-print pointer-events-none fixed inset-0 z-40"
        data-testid="makima-companion-layer"
      >
        <VoiceStatusPill
          rightOffsetPx={viewport.width >= 1280 ? 356 : 14}
          bottomOffsetPx={isMobile ? 76 : 14}
          reducedMotion={effectiveReducedMotion}
        />
      </div>
    );
  }

  const userScale = Math.max(0.55, Math.min(1.65, scalePercent / 100));

  // Lock exact 9:16 aspect ratio matching manifest.canvasSize (756x1344) for zero stretching
  const aspectRatio =
    manifest.canvasSize.width / Math.max(1, manifest.canvasSize.height);
  const baseHeight = isMobile ? 172 : 236;
  const charHeight = Math.round(baseHeight * userScale);
  const charWidth = Math.round(charHeight * aspectRatio);

  // Compute clamped pixel coordinates from saved viewport ratio (default bottom-right)
  const rightSafePadding = isMobile ? 8 : 12;
  const bottomSafePadding = isMobile ? (voiceNotice ? 118 : 82) : 12;
  const topSafePadding = 68;
  const leftSafePadding = 12;

  const maxLeft = Math.max(
    leftSafePadding,
    viewport.width - charWidth - rightSafePadding
  );
  const maxTop = Math.max(
    topSafePadding,
    viewport.height - charHeight - bottomSafePadding
  );

  const computedLeft = Math.max(
    leftSafePadding,
    Math.min(maxLeft, Math.round(position.xRatio * viewport.width - charWidth))
  );
  const computedTop = Math.max(
    topSafePadding,
    Math.min(maxTop, Math.round(position.yRatio * viewport.height - charHeight))
  );

  // Dynamic Soft Bottom Fade: smooth fade when floating mid/top, gentler near bottom edge
  const effectiveBottomGap = Math.max(
    0,
    viewport.height - (computedTop + liveDragOffsetY + charHeight)
  );
  const softBottomFadeValue = !softBottomFadeEnabled
    ? 0
    : effectiveBottomGap <= 28
    ? 0.22
    : Math.min(1, 0.22 + ((effectiveBottomGap - 28) / 96) * 0.78);

  // Smart side selection so bubble & drawer NEVER clip viewport or cover header (top < 110px)
  const centerX = computedLeft + charWidth / 2;
  const centerY = computedTop + charHeight / 2;
  const isOnRightHalf = centerX >= viewport.width * 0.5;
  const isNearTop = centerY < viewport.height * 0.42 || computedTop < 140;

  // Compute guaranteed safe bubble screen coordinates:
  // Always anchor neatly ABOVE Makima's head (aligned to her outer edge) so it NEVER
  // protrudes sideways across quiz answer buttons or workspace content!
  const bubbleWidth = isMobile ? Math.min(198, viewport.width - 28) : 220;
  const estimatedBubbleHeight = 96;
  const rawBubbleLeft = isNearTop
    ? isOnRightHalf
      ? computedLeft - bubbleWidth - 10
      : computedLeft + charWidth + 10
    : isOnRightHalf
    ? computedLeft + charWidth - bubbleWidth
    : computedLeft;
  const safeBubbleLeft = Math.max(
    12,
    Math.min(viewport.width - bubbleWidth - 12, rawBubbleLeft)
  );
  const rawBubbleTop = isNearTop
    ? Math.max(116, computedTop + (isMobile ? charHeight + 6 : 56))
    : computedTop - estimatedBubbleHeight - 8;
  const safeBubbleTop = Math.max(
    116,
    Math.min(
      viewport.height - estimatedBubbleHeight - (isMobile ? 84 : 16),
      rawBubbleTop
    )
  );
  const bubbleOffsetX = safeBubbleLeft - computedLeft;
  const bubbleOffsetY = safeBubbleTop - computedTop;
  // Guaranteed safe viewport clamping for Hover Control Pill (minimum 12px margin from BOTH left & right edges!)
  const maxPillWidth = Math.max(180, viewport.width - 24);
  const effectivePillWidth = Math.min(maxPillWidth, Math.max(292, measuredPillWidth));
  const rawPillScreenLeft = computedLeft + (charWidth - effectivePillWidth) / 2;
  const clampedPillScreenLeft = Math.max(
    12,
    Math.min(viewport.width - effectivePillWidth - 12, rawPillScreenLeft)
  );
  const pillOffsetX = Math.round(clampedPillScreenLeft - computedLeft);

  // Place VoiceStatusPill cleanly clear of BOTH Makima AND her full Hover Control Pill
  const pillRightOffset =
    !isMobile && isOnRightHalf && viewport.height - (computedTop + charHeight) < 88
      ? Math.max(charWidth, effectivePillWidth) + rightSafePadding + 20
      : 16;

  const isMuted = voiceSource === "mute";
  const showControls = hovered || mobileControlsOpen || poseMenuOpen;
  const miniAvatarUrl =
    manifest.idleFrames.idle_open_closed ??
    "/companion/makima/idle_open_closed.webp";

  const handleDragStart = () => {
    draggedDistanceRef.current = 0;
    setPoseMenuOpen(false);
  };

  const handleDrag = (
    _: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo
  ) => {
    draggedDistanceRef.current = Math.hypot(info.offset.x, info.offset.y);
    dragVelocityRef.current.x = Math.max(
      -1,
      Math.min(1, info.velocity.x / 900)
    );
    dragVelocityRef.current.y = Math.max(
      -1,
      Math.min(1, info.velocity.y / 900)
    );
    setLiveDragOffsetY(info.offset.y);
  };

  const handleDragEnd = (
    _: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo
  ) => {
    const moved = Math.hypot(info.offset.x, info.offset.y);
    draggedDistanceRef.current = moved;
    setLiveDragOffsetY(0);
    const nextLeft = Math.max(
      leftSafePadding,
      Math.min(maxLeft, computedLeft + info.offset.x)
    );
    const nextTop = Math.max(
      topSafePadding,
      Math.min(maxTop, computedTop + info.offset.y)
    );
    setPosition({
      xRatio: Math.min(
        0.998,
        (nextLeft + charWidth) / Math.max(1, viewport.width)
      ),
      yRatio: Math.min(
        0.995,
        (nextTop + charHeight) / Math.max(1, viewport.height)
      ),
    });
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    resizeStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      startScale: scalePercent,
    };
    setIsResizing(true);

    const onMove = (ev: PointerEvent) => {
      const start = resizeStartRef.current;
      if (!start) return;
      const dx = isOnRightHalf
        ? start.clientX - ev.clientX
        : ev.clientX - start.clientX;
      const dy = start.clientY - ev.clientY;
      const deltaPx = (dx + dy) * 0.55;
      const nextPct = Math.max(
        55,
        Math.min(165, Math.round(start.startScale + deltaPx * 0.65))
      );
      setScalePercent(nextPct);
    };

    const onUp = () => {
      resizeStartRef.current = null;
      setIsResizing(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleTriggerReadScreen = () => {
    playTick();
    if (!chatOpen) setChatOpen(true);
    const snap = captureLiveScreenContext(
      `${activeView}${activeMode ? ` · ${activeMode}` : ""}`
    );
    void sendChat(
      "Baca layar yang sedang terbuka sekarang, lalu jelaskan inti atau bantu aku menyelesaikan apa yang ada di layar ini.",
      { ...contextPayload, screenSnapshot: snap },
      { forceMode: "explain", teacherMode: true }
    );
  };

  const handleBodyPointerDown = (e: React.PointerEvent) => {
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
    draggedDistanceRef.current = 0;
  };

  const fireZoneTouch = (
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
  };

  const handleBodyPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    // Allow cozy headpat rubbing across the crown when not dragging
    if (e.buttons !== 0 || draggedDistanceRef.current > 4) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const mapped = domPointToCalibratedUv(
      e.clientX,
      e.clientY,
      rect,
      activeFrameRef.current.cal
    );
    if (!isSilhouetteOpaqueAtUv(activeFrameRef.current.url, mapped.calU, mapped.calV)) {
      headRubAccumRef.current.dist = 0;
      headRubAccumRef.current.lastX = 0;
      return;
    }

    if (mapped.normYTop <= 0.24 && mapped.normX >= 0.26 && mapped.normX <= 0.74) {
      const rub = headRubAccumRef.current;
      const dx = rub.lastX > 0 ? Math.abs(e.clientX - rub.lastX) : 0;
      rub.lastX = e.clientX;
      if (dx > 1 && dx < 45) {
        rub.dist += dx;
      }
      const now = Date.now();
      if (rub.dist >= 78 && now - rub.lastFiredAt > 2400) {
        rub.dist = 0;
        rub.lastFiredAt = now;
        playFlip();
        const hit = resolveCalibratedTouchZone(mapped.normX, mapped.normYTop, {
          visualPose: activeVisualPose,
          isHeadpatRub: true,
          isMobile,
        });
        fireZoneTouch(hit, mapped.normX, mapped.normYTop, {
          u: mapped.calU,
          v: mapped.calV,
        });
      }
    } else {
      headRubAccumRef.current.dist = 0;
      headRubAccumRef.current.lastX = 0;
    }
  };

  const handleBodyClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // Strictly ignore clicks after dragging (> 6px travel)
    if (draggedDistanceRef.current > 6) {
      draggedDistanceRef.current = 0;
      return;
    }
    if (pointerStartRef.current) {
      const dist = Math.hypot(
        e.clientX - pointerStartRef.current.x,
        e.clientY - pointerStartRef.current.y
      );
      if (dist > 6) return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const mapped = domPointToCalibratedUv(
      e.clientX,
      e.clientY,
      rect,
      activeFrameRef.current.cal
    );

    // Alpha hit-test guard: transparent pixels outside Makima's silhouette never trigger body touch
    if (!isSilhouetteOpaqueAtUv(activeFrameRef.current.url, mapped.calU, mapped.calV)) {
      return;
    }

    if (isMobile) {
      setMobileControlsOpen((prev) => !prev);
    }

    playTick();

    const storeSnap = useCompanionStore.getState();
    const hit = resolveCalibratedTouchZone(mapped.normX, mapped.normYTop, {
      visualPose: activeVisualPose,
      isHeadpatRub: false,
      isMobile,
      lastZoneId: storeSnap.lastTouchedZone,
      lastTouchAgeMs: Date.now() - (storeSnap.lastDisturbAt || 0),
    });
    fireZoneTouch(hit, mapped.normX, mapped.normYTop, {
      u: mapped.calU,
      v: mapped.calV,
    });
  };

  // Mode Zen or Minimized: sleek unobtrusive floating circular Makima pill
  if (minimized || zenMode) {
    return (
      <div
        className="no-print pointer-events-none fixed inset-0 z-40"
        data-testid="makima-companion-layer"
      >
        <VoiceStatusPill
          rightOffsetPx={isMobile ? 12 : 16}
          bottomOffsetPx={isMobile ? 132 : 66}
          reducedMotion={effectiveReducedMotion}
        />
        <button
          type="button"
          data-testid="makima-2d-minimized"
          onClick={() => {
            playTick();
            setMinimized(false);
            if (!zenMode) setChatOpen(true);
          }}
          style={{
            right: isMobile ? 12 : 16,
            bottom: isMobile ? 84 : 16,
          }}
          className="pointer-events-auto fixed inline-flex items-center gap-2 rounded-full border border-[#38BDF8]/50 bg-[#0C1730]/92 py-1.5 pr-3 pl-1.5 text-xs font-bold text-slate-100 shadow-xl shadow-blue-950/70 backdrop-blur-md transition-transform hover:scale-105"
          aria-label={`Tampilkan ${MAKIMA_NAME}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={miniAvatarUrl}
            alt={MAKIMA_NAME}
            className="h-7 w-7 rounded-full border border-[#38BDF8]/40 bg-[#132347] object-cover object-top"
          />
          <span>{MAKIMA_NAME}</span>
          <Sparkles className="h-3.5 w-3.5 text-[#38BDF8]" />
        </button>
      </div>
    );
  }

  return (
    <div
      ref={constraintsRef}
      data-testid="makima-companion-layer"
      className="no-print pointer-events-none fixed inset-0 z-40 overflow-hidden"
    >
      {/* Compact Non-Blocking Floating Voice Status Pill (bottom-right, never covers headers) */}
      <VoiceStatusPill
        rightOffsetPx={isMobile ? 12 : pillRightOffset}
        bottomOffsetPx={isMobile ? 76 : 14}
        reducedMotion={effectiveReducedMotion}
      />

      {/* Separate Deep Navy Chat Drawer (opens opposite side of Makima so it never blocks her) */}
      <AnimatePresence>
        {chatOpen && (
          <motion.section
            key="makima-chat-drawer"
            data-testid="makima-chat-drawer"
            aria-label={`Obrolan dengan ${MAKIMA_NAME}`}
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ duration: reducedMotion ? 0 : 0.2 }}
            style={{
              left: isMobile
                ? 12
                : isOnRightHalf
                ? Math.max(16, computedLeft - 336)
                : Math.min(viewport.width - 336, computedLeft + charWidth + 16),
              bottom: isMobile ? Math.min(charHeight + 92, viewport.height * 0.48) : 20,
              width: isMobile ? Math.min(366, viewport.width - 24) : 322,
            }}
            className={`pointer-events-auto fixed flex flex-col overflow-hidden rounded-2xl border border-[#38BDF8]/45 bg-[#0C1730]/96 text-slate-100 shadow-2xl shadow-blue-950/80 backdrop-blur-xl ${
              isMobile ? "max-h-[44dvh]" : "max-h-[min(430px,62dvh)]"
            }`}
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[#132347]/90 px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isSpeaking || testTalkActive
                        ? "animate-ping bg-[#38BDF8]"
                        : "bg-amber-400"
                    }`}
                  />
                  <span className="truncate text-xs font-extrabold tracking-tight text-white">
                    {MAKIMA_NAME}
                  </span>
                  <span className="rounded bg-[#2563EB]/30 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#38BDF8]">
                    {VISUAL_POSE_LABELS[activeVisualPose]}
                  </span>
                </div>
                <p className="truncate text-[10px] text-slate-400">
                  {activeModuleTitle
                    ? `Menemani: ${activeModuleTitle}`
                    : "Pendamping Belajar Pribadimu"}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="makima-call-toggle-btn"
                  onClick={handleToggleVoiceCall}
                  title={
                    voiceCallActive
                      ? "Akhiri Telepon Hands-Free"
                      : "Telepon Makima (Ngobrol Suara 2 Arah)"
                  }
                  aria-label={
                    voiceCallActive ? "Akhiri telepon Makima" : "Telepon Makima"
                  }
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-extrabold transition-colors ${
                    voiceCallActive
                      ? "bg-rose-500 text-white hover:bg-rose-600"
                      : "border border-emerald-500/45 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                  }`}
                >
                  {voiceCallActive ? (
                    <>
                      <PhoneOff className="h-3 w-3" />
                      <span>Tutup</span>
                    </>
                  ) : (
                    <>
                      <Phone className="h-3 w-3" />
                      <span>Telepon</span>
                    </>
                  )}
                </button>
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={clearChat}
                    aria-label="Hapus obrolan Makima"
                    className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      playTick();
                      onOpenSettings();
                    }}
                    title="Pengaturan Suara & Visual Makima"
                    aria-label="Pengaturan Makima"
                    className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-[#38BDF8]"
                  >
                    <Settings className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setChatOpen(false)}
                  aria-label="Tutup obrolan Makima"
                  className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {voiceCallActive && (
              <div
                data-testid="makima-voice-call-hud"
                className="flex items-center justify-between gap-2 border-b border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      isListening
                        ? "animate-ping bg-emerald-400"
                        : isSpeaking
                        ? "animate-pulse bg-[#38BDF8]"
                        : "bg-amber-400"
                    }`}
                  />
                  <span className="truncate font-semibold text-emerald-200">
                    {isListening
                      ? liveTranscript || "Mendengarkan suaramu…"
                      : isThinking
                      ? "Makima merespons…"
                      : isSpeaking || isAudioPlaying
                      ? "Makima berbicara… (mic mute)"
                      : isEchoGuarding
                      ? "Menyiapkan mikrofon…"
                      : "Telepon tersambung"}
                  </span>
                </div>
                {(isSpeaking || isAudioPlaying) && (
                  <button
                    type="button"
                    onClick={handleBargeIn}
                    className="shrink-0 rounded-md border border-[#38BDF8]/50 bg-[#0C1730] px-2 py-0.5 text-[10px] font-bold text-[#38BDF8] hover:bg-[#132347]"
                  >
                    Bicara
                  </button>
                )}
              </div>
            )}

            {callError && (
              <div className="border-b border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-[10px] text-rose-300">
                {callError}
              </div>
            )}

            <div className="flex-1 space-y-2.5 overflow-y-auto p-3 text-xs">
              {messages.length === 0 ? (
                <div className="space-y-2">
                  <div className="rounded-xl border border-[#38BDF8]/30 bg-[#132347]/70 px-3 py-2.5 leading-relaxed text-slate-100">
                    &ldquo;{currentBubble}&rdquo;
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      "Baca layar ini & bantu jelaskan",
                      "Buka Flashcard Modul Ini",
                      "Semangati aku belajar dong",
                    ].map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => {
                          if (chip.toLowerCase().includes("baca layar")) {
                            handleTriggerReadScreen();
                          } else {
                            void sendChat(chip, {
                              ...contextPayload,
                              screenSnapshot: captureLiveScreenContext(
                                `${activeView}${activeMode ? ` · ${activeMode}` : ""}`
                              ),
                            });
                          }
                        }}
                        className="rounded-lg border border-[var(--border-strong)] bg-[#060D1F] px-2.5 py-1 text-[11px] font-semibold text-[#38BDF8] hover:border-[#38BDF8]"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m, idx) => {
                  const isLatestAssistant =
                    m.role === "assistant" && idx === messages.length - 1;
                  return (
                    <div
                      key={m.id}
                      className={`flex ${
                        m.role === "user" ? "justify-end" : "justify-start"
                      }`}
                    >
                      <div
                        className={`max-w-[90%] rounded-xl px-3 py-2 leading-relaxed ${
                          m.role === "user"
                            ? "bg-[#2563EB] text-white font-medium"
                            : "border border-[#38BDF8]/30 bg-[#132347]/80 text-slate-100 space-y-1.5"
                        }`}
                      >
                        {m.role === "assistant" && m.mode && m.mode !== "chat" && (
                          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-1">
                            <span className="font-mono text-[9px] font-extrabold uppercase tracking-wider text-[#38BDF8]">
                              {m.mode === "deep_yap"
                                ? `Kuliah Mini · ${m.segments?.length ?? 6} Bagian`
                                : "Penjelasan"}
                            </span>
                            {m.segments && m.segments.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  void speakSegments(
                                    m.segments!,
                                    m.mode ?? "deep_yap",
                                    0
                                  )
                                }
                                className="inline-flex items-center gap-0.5 text-[9px] font-bold text-amber-300 hover:underline"
                              >
                                <Volume2 className="h-2.5 w-2.5" />
                                <span>Putar</span>
                              </button>
                            )}
                          </div>
                        )}
                        <div className="whitespace-pre-wrap">{m.content}</div>
                        {m.agentReceipts && m.agentReceipts.length > 0 && (
                          <div className="space-y-1 rounded-lg border border-emerald-400/35 bg-emerald-500/10 p-2">
                            {m.agentReceipts.map((rc) => (
                              <div
                                key={rc.id}
                                className="flex flex-wrap items-center justify-between gap-1 text-[10px]"
                              >
                                <span className="inline-flex items-center gap-1 font-semibold text-emerald-200">
                                  <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400" />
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
                                    className="rounded border border-emerald-400/45 bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-200 hover:bg-emerald-500/25"
                                  >
                                    Buka {AGENT_NAV_LABELS[rc.followUpTarget]} →
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                        {isLatestAssistant &&
                          m.followUpPrompts &&
                          m.followUpPrompts.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-1">
                              {m.followUpPrompts.map((fp) => (
                                <button
                                  key={fp}
                                  type="button"
                                  onClick={() => void sendChat(fp, contextPayload)}
                                  className="rounded-md border border-[#38BDF8]/35 bg-[#060D1F] px-2 py-0.5 text-[10px] font-semibold text-[#38BDF8] hover:border-[#38BDF8]"
                                >
                                  {fp}
                                </button>
                              ))}
                            </div>
                          )}
                      </div>
                    </div>
                  );
                })
              )}
              {isThinking && (
                <div className="text-[11px] italic text-slate-400">
                  {MAKIMA_NAME} sedang memikirkan jawaban manis untukmu…
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Active Kuliah Mini Playback Bar inside Drawer */}
            {yapPlayback?.active && (
              <div
                data-testid="drawer-yap-controls"
                className="flex items-center justify-between gap-2 border-t border-[#38BDF8]/35 bg-[#132347]/90 px-3 py-1.5 text-[10px]"
              >
                <span className="truncate font-mono font-bold text-[#38BDF8]">
                  Babak {yapPlayback.currentIndex + 1}/{yapPlayback.total} ·{" "}
                  {yapPlayback.currentLabel}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      playTick();
                      if (yapPlayback.paused) resumeYap();
                      else pauseYap();
                    }}
                    className="inline-flex items-center gap-0.5 rounded-md bg-[#2563EB] px-1.5 py-0.5 font-bold text-white"
                  >
                    {yapPlayback.paused ? (
                      <Play className="h-2.5 w-2.5" />
                    ) : (
                      <Pause className="h-2.5 w-2.5" />
                    )}
                    <span>{yapPlayback.paused ? "Lanjut" : "Jeda"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playTick();
                      const nextSpeed =
                        yapSpeed < 1.2 ? 1.25 : yapSpeed < 1.45 ? 1.5 : 1.0;
                      setYapSpeed(nextSpeed);
                    }}
                    title="Kecepatan putar Kuliah Mini (1.0× – 1.5×)"
                    className="rounded-md border border-[#1E3460] bg-[#060D1F] px-1.5 py-0.5 font-mono font-bold text-amber-300 hover:border-[#38BDF8]"
                  >
                    {yapSpeed.toFixed(yapSpeed === 1.25 ? 2 : 1)}×
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playTick();
                      skipNextYapSegment();
                    }}
                    className="inline-flex items-center gap-0.5 rounded-md border border-[#1E3460] bg-[#060D1F] px-1.5 py-0.5 font-bold text-[#38BDF8]"
                  >
                    <SkipForward className="h-2.5 w-2.5" />
                    <span>Skip</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playTick();
                      stopYap();
                    }}
                    aria-label="Hentikan"
                    className="rounded-md p-1 text-slate-300 hover:text-rose-300"
                  >
                    <Square className="h-2.5 w-2.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Quick Screen Reader + App Feature Launcher Strip */}
            <div
              data-testid="floating-agent-quick-launcher"
              className="albet-no-scrollbar flex items-center gap-1 overflow-x-auto border-t border-[var(--border-subtle)] bg-[#081228]/95 px-2.5 py-1.5"
            >
              <button
                type="button"
                data-testid="makima-read-screen-btn"
                disabled={isThinking}
                onClick={handleTriggerReadScreen}
                title="Baca konten yang sedang tampil di layar saat ini"
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#38BDF8]/55 bg-[#2563EB]/25 px-2 py-0.5 text-[10px] font-extrabold text-[#38BDF8] hover:bg-[#2563EB]/40 disabled:opacity-40"
              >
                <Eye className="h-2.5 w-2.5" />
                <span>Baca Layar</span>
              </button>
              {(
                [
                  { target: "graph" as AgentNavigationTarget, label: "Peta" },
                  { target: "notes" as AgentNavigationTarget, label: "Catatan" },
                  { target: "recall" as AgentNavigationTarget, label: "Flashcard" },
                  { target: "quiz" as AgentNavigationTarget, label: "Kuis" },
                  { target: "boss" as AgentNavigationTarget, label: "Boss" },
                  { target: "podcast" as AgentNavigationTarget, label: "Podcast" },
                  { target: "upload" as AgentNavigationTarget, label: "Materi" },
                  { target: "settings_voice" as AgentNavigationTarget, label: "Suara" },
                ] as const
              ).map((item) => (
                <button
                  key={item.target}
                  type="button"
                  onClick={() => {
                    playTick();
                    void executeAgentAction({
                      type: "navigate",
                      target: item.target,
                      label: `Buka ${item.label}`,
                    });
                  }}
                  className="shrink-0 rounded-md border border-[#1E3460] bg-[#0C1730] px-2 py-0.5 text-[10px] font-bold text-slate-300 transition-colors hover:border-[#38BDF8] hover:text-[#38BDF8]"
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* Compact Depth Toggle Strip */}
            <div
              data-testid="floating-depth-toggle"
              className="flex items-center justify-between gap-1 border-t border-[var(--border-subtle)] bg-[#0C1730]/95 px-2.5 py-1.5"
            >
              <span className="font-mono text-[9px] font-bold uppercase text-slate-400">
                Mode:
              </span>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: "ringkas", label: "Ringkas" },
                    { id: "santai", label: "Santai" },
                    { id: "yapping_lengkap", label: "Yapping Lengkap" },
                  ] as { id: CompanionDepthPreference; label: string }[]
                ).map((opt) => {
                  const active = replyDepthPreference === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        playTick();
                        setReplyDepthPreference(opt.id);
                      }}
                      className={`rounded-md border px-1.5 py-0.5 text-[9px] font-bold transition-colors ${
                        active
                          ? "border-[#38BDF8] bg-[#2563EB] text-white"
                          : "border-[#1E3460] bg-[#060D1F] text-slate-300 hover:border-[#38BDF8]/60"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!chatInput.trim()) return;
                const txt = chatInput;
                setChatInput("");
                void sendChat(txt, {
                  ...contextPayload,
                  screenSnapshot: captureLiveScreenContext(
                    `${activeView}${activeMode ? ` · ${activeMode}` : ""}`
                  ),
                });
              }}
              className="flex items-center gap-1.5 border-t border-[var(--border-subtle)] bg-[#060D1F]/92 p-2.5"
            >
              <button
                type="button"
                data-testid="makima-ptt-mic-btn"
                onClick={handleToggleMic}
                aria-label={
                  isListening
                    ? "Hentikan mikrofon"
                    : "Push-to-Talk suara ke Makima"
                }
                title="Bicara ke Makima (id-ID)"
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                  isListening
                    ? "animate-pulse border-rose-500 bg-rose-500/20 text-rose-400"
                    : "border-[var(--border-strong)] bg-[#0C1730] text-slate-300 hover:border-[#38BDF8] hover:text-[#38BDF8]"
                }`}
              >
                {isListening ? (
                  <MicOff className="h-3.5 w-3.5" />
                ) : (
                  <Mic className="h-3.5 w-3.5" />
                )}
              </button>
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={`Ngobrol dengan ${MAKIMA_NAME}…`}
                aria-label="Kirim pesan ke Makima"
                className="min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[#0C1730] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-400 focus:border-[#38BDF8] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!chatInput.trim() || isThinking}
                aria-label="Kirim ke Makima"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#2563EB] text-white disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Frameless Draggable Floating Makima Anchor (pointer-events-none outer shell for native click-through!) */}
      <motion.div
        ref={anchorRef}
        key={`${computedLeft}_${computedTop}`}
        data-testid="makima-2d-companion"
        data-anger-stage={angerStage}
        data-annoyance={Math.round(annoyance)}
        drag
        dragConstraints={constraintsRef}
        dragMomentum={false}
        dragElastic={0.08}
        onDragStart={handleDragStart}
        onDrag={handleDrag}
        onDragEnd={handleDragEnd}
        style={{
          left: computedLeft,
          top: computedTop,
          width: charWidth,
          height: charHeight,
        }}
        className="pointer-events-none fixed select-none touch-none"
      >
        {/* Smart Speech Bubble — strictly avoids page header (top >= 116px), breadcrumbs & podcast controls */}
        <AnimatePresence mode="wait">
          {!chatOpen && !isPodcastPlaying && bubbleVisible && currentBubble && (
            <motion.div
              key={currentBubble}
              data-testid="makima-speech-bubble"
              data-bubble-side={isOnRightHalf ? "left" : "right"}
              data-bubble-vertical={isNearTop ? "below" : "above"}
              initial={{ opacity: 0, y: isNearTop ? -6 : 6, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: isNearTop ? -4 : 4, scale: 0.95 }}
              transition={{ duration: reducedMotion ? 0 : 0.2 }}
              style={{
                width: bubbleWidth,
                left: bubbleOffsetX,
                top: bubbleOffsetY,
              }}
              className="pointer-events-auto absolute z-20 max-h-[96px] overflow-hidden rounded-2xl border border-[#38BDF8]/40 bg-[#0C1730]/94 px-3 py-2 text-left shadow-lg shadow-blue-950/75 backdrop-blur-md"
            >
              <div className="mb-0.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-black uppercase tracking-wider text-amber-300 truncate">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      isSpeaking || testTalkActive
                        ? "animate-ping bg-[#38BDF8]"
                        : "bg-amber-400"
                    }`}
                  />
                  <span className="truncate">
                    {yapPlayback?.active
                      ? `${yapPlayback.currentIndex + 1}/${yapPlayback.total} · ${yapPlayback.currentLabel}`
                      : MAKIMA_NAME}
                  </span>
                </span>
                <div className="flex shrink-0 items-center gap-0.5">
                  {yapPlayback?.active && (
                    <>
                      <button
                        type="button"
                        data-testid="floating-yap-pause-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          playTick();
                          if (yapPlayback.paused) resumeYap();
                          else pauseYap();
                        }}
                        aria-label={yapPlayback.paused ? "Lanjutkan" : "Jeda"}
                        className="rounded p-0.5 text-[#38BDF8] hover:bg-white/10"
                      >
                        {yapPlayback.paused ? (
                          <Play className="h-3 w-3" />
                        ) : (
                          <Pause className="h-3 w-3" />
                        )}
                      </button>
                      <button
                        type="button"
                        data-testid="floating-yap-skip-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          playTick();
                          skipNextYapSegment();
                        }}
                        aria-label="Lewati bagian"
                        className="rounded p-0.5 text-[#38BDF8] hover:bg-white/10"
                      >
                        <SkipForward className="h-3 w-3" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (yapPlayback?.active) stopYap();
                      hideBubble();
                    }}
                    aria-label="Tutup dialog Makima"
                    className="rounded p-0.5 text-slate-400 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </div>
              <p className="line-clamp-3 text-[11px] leading-snug text-slate-200">
                {yapPlayback?.active ? yapPlayback.currentText : currentBubble}
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Ambient Radial Mood Glow behind transparent silhouette (zero box border) */}
        <div
          ref={glowAuraRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-1 bottom-4 top-8 rounded-full blur-2xl"
          style={{
            background:
              "radial-gradient(circle at 50% 54%, rgba(56, 189, 248, 0.28) 0%, rgba(6,13,31,0) 72%)",
          }}
        />

        {/* Delicate Cyan Bokeh Orbs behind shoulders */}
        {emotionParticlesEnabled && !reducedMotion && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-visible"
          >
            {[
              { left: "10%", top: "36%", size: 7, dur: 5.4, delay: 0 },
              { left: "86%", top: "30%", size: 5, dur: 6.8, delay: 1.3 },
              { left: "16%", top: "54%", size: 4, dur: 7.2, delay: 2.1 },
            ].map((orb, i) => (
              <motion.span
                key={i}
                style={{
                  left: orb.left,
                  top: orb.top,
                  width: orb.size,
                  height: orb.size,
                }}
                animate={{
                  y: [0, -10, 0],
                  opacity: [0.16, 0.48, 0.16],
                  scale: [0.85, 1.15, 0.85],
                }}
                transition={{
                  duration: orb.dur,
                  repeat: Infinity,
                  delay: orb.delay,
                  ease: "easeInOut",
                }}
                className="absolute rounded-full bg-[#38BDF8] blur-[1px]"
              />
            ))}
          </div>
        )}

        {/* Audio-Reactive Soft Sound Ring */}
        <div
          ref={soundRingRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-3 bottom-8 top-10 rounded-full border border-[#38BDF8]/55 opacity-0"
        />

        {/* Interactive Silhouette Hit Area (dynamic alpha click-through) + WebGL Soft-Mesh / CSS Canvas */}
        <div
          ref={bodyHitRef}
          onMouseEnter={handleEnterHover}
          onMouseLeave={handleLeaveHover}
          onPointerDown={handleBodyPointerDown}
          onPointerMove={handleBodyPointerMove}
          onClick={handleBodyClick}
          onWheel={(e) => {
            if (!e.ctrlKey) return;
            e.preventDefault();
            const step = e.deltaY < 0 ? 5 : -5;
            setScalePercent(scalePercent + step);
          }}
          className="pointer-events-auto relative h-full w-full cursor-grab active:cursor-grabbing"
        >
          {/* Direct Drag-to-Resize Corner Handle (visible on hover or while resizing) */}
          {(showControls || isResizing) && (
            <button
              type="button"
              data-testid="makima-resize-handle"
              onPointerDown={handleResizePointerDown}
              onClick={(e) => e.stopPropagation()}
              title="Tarik untuk memperbesar/memperkecil karakter Makima (55%–165%)"
              aria-label="Tarik untuk ubah ukuran karakter Makima"
              className={`pointer-events-auto absolute top-2 z-40 flex h-6 w-6 cursor-nwse-resize items-center justify-center rounded-full border border-[#38BDF8]/70 bg-[#0C1730]/95 text-[#38BDF8] shadow-lg transition-transform hover:scale-110 ${
                isOnRightHalf ? "left-1" : "right-1"
              }`}
            >
              <Maximize2 className="h-3 w-3" />
            </button>
          )}
          {isResizing && (
            <div className="pointer-events-none absolute left-1/2 top-2 z-50 -translate-x-1/2 rounded-full border border-[#38BDF8]/60 bg-[#0C1730]/95 px-2.5 py-0.5 font-mono text-[10px] font-extrabold text-[#38BDF8] shadow-lg">
              {scalePercent}%
            </div>
          )}
          <MakimaLiveCanvas
            manifest={manifest}
            width={charWidth}
            height={charHeight}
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
            softBottomFade={softBottomFadeValue}
            floatingEnabled={floatingEnabled}
            autoBlinkLipSync={autoBlinkLipSyncEnabled}
            reducedMotion={effectiveReducedMotion}
            testBlinkTick={testBlinkTick}
            testTalkActive={testTalkActive}
            startleTick={startleTick}
            activeKineticGesture={activeKineticGesture}
            dragVelocityRef={dragVelocityRef}
            touchImpulseRef={touchImpulseRef}
            onActiveFrameChange={handleActiveFrameChange}
            onGlowColorFrame={handleGlowFrame}
            onAudioLevelFrame={handleAudioLevelFrame}
            onTelemetryFrame={
              debugTelemetryEnabled ? handleTelemetryFrame : undefined
            }
          />

          {debugTelemetryEnabled && (
            <div
              ref={telemetryHudRef}
              data-testid="makima-debug-telemetry"
              className={`pointer-events-none absolute -top-7 z-30 max-w-[calc(100vw-24px)] truncate whitespace-nowrap rounded-lg border border-[#38BDF8]/40 bg-[#060D1F]/90 px-2 py-0.5 font-mono text-[9px] font-semibold text-[#38BDF8] shadow-lg backdrop-blur-md ${
                isOnRightHalf ? "right-0" : "left-0"
              }`}
            >
              pose:{activeVisualPose} | telemetry ready
            </div>
          )}

          {debugWireframeEnabled && (
            <div
              data-testid="makima-touch-wireframe"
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
                  <span className="bg-[#060D1F]/80 px-0.5 font-mono text-[7px] font-bold text-slate-200">
                    {box.id}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Textless Touch Ripple & Expressive SVG Emotion Aura FX */}
          <MakimaTouchEmotionFx
            touchFx={touchRipple}
            visualPose={isThinking ? "think" : particleMood}
            emotion={emotion}
            gesture={gesture}
            speechTone={speechTone}
            angerStage={angerStage}
            enabled={emotionParticlesEnabled}
            reducedMotion={reducedMotion}
            compact
            testIdPrefix="makima"
          />
        </div>

        {/* Pose Picker Popover (direct test for all 13 poses) */}
        <AnimatePresence>
          {poseMenuOpen && (
            <motion.div
              data-testid="makima-pose-picker"
              initial={{ opacity: 0, y: 6, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.95 }}
              transition={{ duration: reducedMotion ? 0 : 0.14 }}
              onClick={(e) => e.stopPropagation()}
              style={{
                bottom: isMobile ? 34 : 18,
                ...(isOnRightHalf
                  ? {
                      right: isMobile
                        ? Math.max(0, computedLeft + charWidth - viewport.width + 8)
                        : charWidth + 10,
                    }
                  : {
                      left: isMobile ? Math.max(0, 8 - computedLeft) : charWidth + 10,
                    }),
              }}
              className="pointer-events-auto absolute z-40 w-[min(266px,calc(100vw-16px))] rounded-2xl border border-[#38BDF8]/45 bg-[#0C1730]/96 p-2 shadow-2xl shadow-blue-950/90 backdrop-blur-xl"
            >
              {/* Tabs: Pose (default) | Gestur (18 Kinetic Gestures) */}
              <div className="mb-1.5 flex items-center justify-between gap-1 px-0.5">
                <div className="inline-flex rounded-lg border border-[#1E3460] bg-[#060D1F] p-0.5">
                  <button
                    type="button"
                    data-testid="makima-picker-tab-pose"
                    onClick={() => {
                      playTick();
                      setPickerTab("pose");
                    }}
                    className={`rounded-md px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider transition-colors ${
                      pickerTab === "pose"
                        ? "bg-[#2563EB] text-white"
                        : "text-slate-300 hover:text-white"
                    }`}
                  >
                    Pose ({VISUAL_POSE_TEST_OPTIONS.length})
                  </button>
                  <button
                    type="button"
                    data-testid="makima-picker-tab-gesture"
                    onClick={() => {
                      playTick();
                      setPickerTab("gesture");
                    }}
                    className={`rounded-md px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider transition-colors ${
                      pickerTab === "gesture"
                        ? "bg-[#2563EB] text-white"
                        : "text-slate-300 hover:text-white"
                    }`}
                  >
                    Gestur (18)
                  </button>
                </div>
                {visualPoseOverride && (
                  <button
                    type="button"
                    onClick={() => setVisualPoseOverride(null, false)}
                    className="text-[9px] font-semibold text-slate-400 hover:text-white"
                  >
                    Auto
                  </button>
                )}
              </div>

              {pickerTab === "pose" ? (
                <>
                  <div className="grid max-h-[168px] grid-cols-3 gap-1 overflow-y-auto pr-0.5">
                    {VISUAL_POSE_TEST_OPTIONS.map((opt) => {
                      const active = activeVisualPose === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`makima-pose-opt-${opt.id}`}
                          onClick={() => {
                            playTick();
                            stopTestAllPoses();
                            if (opt.id === "startle" || opt.id === "shocked") {
                              setStartleTick((t) => t + 1);
                            }
                            setVisualPoseOverride(opt.id, true);
                          }}
                          className={`rounded-lg border px-1.5 py-1 text-[10px] font-bold transition-colors ${
                            active
                              ? "border-[#38BDF8] bg-[#2563EB] text-white"
                              : "border-[#1E3460] bg-[#132347]/80 text-slate-200 hover:border-[#38BDF8]/70 hover:text-[#38BDF8]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-2 border-t border-[#1E3460] pt-1.5">
                    <div className="mb-1 px-0.5 font-mono text-[9px] font-bold uppercase tracking-widest text-[#38BDF8]">
                      Uji Gerak pada Pose Aktif
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        data-testid="makima-pose-test-blink-btn"
                        onClick={() => {
                          playTick();
                          triggerTestBlink();
                        }}
                        className="rounded-lg border border-[#1E3460] bg-[#132347] px-1.5 py-1 text-[10px] font-bold text-slate-100 hover:border-[#38BDF8] hover:text-[#38BDF8]"
                      >
                        Test Blink
                      </button>
                      <button
                        type="button"
                        data-testid="makima-pose-test-talk-btn"
                        onClick={handleToggleTestTalk}
                        className={`rounded-lg border px-1.5 py-1 text-[10px] font-bold transition-colors ${
                          testTalkActive
                            ? "border-[#38BDF8] bg-[#2563EB] text-white"
                            : "border-[#1E3460] bg-[#132347] text-slate-100 hover:border-[#38BDF8] hover:text-[#38BDF8]"
                        }`}
                      >
                        {testTalkActive ? "Stop Talk" : "Test Talk"}
                      </button>
                      <button
                        type="button"
                        data-testid="makima-test-all-poses-btn"
                        onClick={handleToggleTestAllPoses}
                        className={`rounded-lg border px-1.5 py-1 text-[10px] font-bold transition-colors ${
                          testAllPosesIndex !== null
                            ? "border-amber-400 bg-amber-500/25 text-amber-200"
                            : "border-[#1E3460] bg-[#132347] text-slate-100 hover:border-[#38BDF8] hover:text-[#38BDF8]"
                        }`}
                      >
                        {testAllPosesIndex !== null
                          ? `Stop ${testAllPosesIndex + 1}/${TEST_ALL_POSES_SEQUENCE.length}`
                          : "Test All Poses"}
                      </button>
                    </div>
                  </div>
                  <div className="mt-2 border-t border-[#1E3460] pt-1.5">
                    <div className="mb-1 px-0.5 font-mono text-[9px] font-bold uppercase tracking-widest text-amber-300">
                      Ekspresi Emosi (Suara + Aura)
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {QUICK_EMOTION_PRESETS.map((em) => (
                        <button
                          key={em.id}
                          type="button"
                          data-testid={`makima-emotion-opt-${em.id}`}
                          onClick={() => {
                            playTick();
                            if (em.id === "shocked") setStartleTick((t) => t + 1);
                            void expressEmotion(em.id);
                          }}
                          className={`rounded-md border px-1.5 py-0.5 text-[9px] font-bold transition-colors ${
                            emotion === em.emotion && activeVisualPose === em.visualPose
                              ? "border-amber-400 bg-amber-500/25 text-amber-200"
                              : "border-[#1E3460] bg-[#060D1F] text-slate-300 hover:border-amber-400/70 hover:text-amber-200"
                          }`}
                        >
                          {em.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <div className="space-y-1.5">
                  <div className="grid max-h-[196px] grid-cols-2 gap-1 overflow-y-auto pr-0.5">
                    {KINETIC_GESTURE_LIST.map((g) => {
                      const active = activeKineticGesture?.id === g.id;
                      return (
                        <button
                          key={g.id}
                          type="button"
                          data-testid={`makima-gesture-opt-${g.id}`}
                          onClick={() => {
                            playTick();
                            stopDemoGestures();
                            triggerKineticGesture(g.id);
                          }}
                          className={`truncate rounded-lg border px-1.5 py-1 text-left text-[9.5px] font-bold transition-colors ${
                            active
                              ? "border-[#38BDF8] bg-[#2563EB] text-white"
                              : "border-[#1E3460] bg-[#132347]/80 text-slate-200 hover:border-[#38BDF8]/70 hover:text-[#38BDF8]"
                          }`}
                        >
                          {g.label}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    data-testid="makima-demo-all-gestures-btn"
                    onClick={handleToggleDemoGestures}
                    className={`w-full rounded-lg border px-2 py-1.5 text-[10px] font-extrabold transition-colors ${
                      demoGestureIndex !== null
                        ? "border-amber-400 bg-amber-500/25 text-amber-200"
                        : "border-[#38BDF8]/50 bg-[#2563EB] text-white hover:opacity-90"
                    }`}
                  >
                    {demoGestureIndex !== null
                      ? `Stop Demo (${demoGestureIndex + 1}/${KINETIC_GESTURE_LIST.length})`
                      : "Demo Semua Gestur (18)"}
                  </button>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Mini Hover Control Pill — clamped strictly >=12px from BOTH left & right viewport edges */}
        <AnimatePresence>
          {showControls && (
            <motion.div
              ref={pillRef}
              data-testid="makima-mini-controls"
              initial={{ opacity: 0, y: 6, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 4, scale: 0.94 }}
              transition={{ duration: reducedMotion ? 0 : 0.16 }}
              onMouseEnter={handleEnterHover}
              onMouseLeave={handleLeaveHover}
              style={{
                left: pillOffsetX,
                maxWidth: maxPillWidth,
              }}
              className="pointer-events-auto absolute -bottom-2 z-50 flex flex-wrap sm:flex-nowrap items-center justify-center gap-1 sm:whitespace-nowrap rounded-2xl sm:rounded-full border border-[#38BDF8]/45 bg-[#0C1730]/95 px-2 py-1 shadow-xl shadow-blue-950/85 backdrop-blur-md"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                data-testid="makima-chat-toggle-btn"
                onClick={() => {
                  playTick();
                  setChatOpen(!chatOpen);
                }}
                className="inline-flex items-center gap-1 rounded-full bg-[#2563EB] px-2 py-0.5 text-[10px] font-extrabold text-white transition-opacity hover:opacity-90"
              >
                <MessageSquare className="h-2.5 w-2.5" />
                <span>{chatOpen ? "Tutup" : "Ngobrol"}</span>
              </button>

              <button
                type="button"
                data-testid="makima-pose-picker-btn"
                onClick={() => {
                  playTick();
                  setPoseMenuOpen((prev) => !prev);
                }}
                title={`Pilih pose uji (${VISUAL_POSE_LABELS[activeVisualPose]})`}
                className={`rounded-full border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                  poseMenuOpen
                    ? "border-[#38BDF8] bg-[#2563EB] text-white"
                    : "border-[#1E3460] bg-[#132347] text-[#38BDF8] hover:border-[#38BDF8]"
                }`}
              >
                Pose
              </button>

              {/* Direct Quick Resize (- / % / +) */}
              <div
                data-testid="makima-scale-controls"
                className="inline-flex items-center rounded-full border border-[#1E3460] bg-[#132347] px-0.5 py-0.5"
              >
                <button
                  type="button"
                  data-testid="makima-scale-down-btn"
                  disabled={scalePercent <= 55}
                  onClick={() => {
                    playTick();
                    setScalePercent(scalePercent - 10);
                  }}
                  aria-label="Perkecil karakter"
                  title="Perkecil karakter"
                  className="rounded-full p-0.5 text-slate-200 hover:bg-white/10 hover:text-[#38BDF8] disabled:opacity-35"
                >
                  <Minus className="h-2.5 w-2.5" />
                </button>
                <button
                  type="button"
                  data-testid="makima-scale-reset-btn"
                  onClick={() => {
                    playTick();
                    setScalePercent(100);
                  }}
                  title="Klik untuk reset ukuran ke 100%"
                  className="px-1 font-mono text-[9px] font-bold text-[#38BDF8] hover:text-white"
                >
                  {scalePercent}%
                </button>
                <button
                  type="button"
                  data-testid="makima-scale-up-btn"
                  disabled={scalePercent >= 165}
                  onClick={() => {
                    playTick();
                    setScalePercent(scalePercent + 10);
                  }}
                  aria-label="Perbesar karakter"
                  title="Perbesar karakter"
                  className="rounded-full p-0.5 text-slate-200 hover:bg-white/10 hover:text-[#38BDF8] disabled:opacity-35"
                >
                  <Plus className="h-2.5 w-2.5" />
                </button>
              </div>

              <button
                type="button"
                data-testid="makima-test-blink-btn"
                onClick={() => {
                  playTick();
                  triggerTestBlink();
                }}
                title="Uji Kedip 3-Tahap"
                className="inline-flex items-center gap-0.5 rounded-full border border-[#1E3460] bg-[#132347] px-1.5 py-0.5 text-[10px] font-bold text-slate-200 hover:border-[#38BDF8] hover:text-[#38BDF8]"
              >
                <Eye className="h-2.5 w-2.5" />
                <span>Blink</span>
              </button>

              <button
                type="button"
                data-testid="makima-test-talk-btn"
                onClick={handleToggleTestTalk}
                title="Uji Lip-Sync 4 Viseme + Micro-Bounce"
                className={`rounded-full border px-1.5 py-0.5 text-[10px] font-bold transition-colors ${
                  testTalkActive
                    ? "border-[#38BDF8] bg-[#38BDF8]/25 text-[#38BDF8]"
                    : "border-[#1E3460] bg-[#132347] text-slate-200 hover:border-[#38BDF8] hover:text-[#38BDF8]"
                }`}
              >
                Talk
              </button>

              <button
                type="button"
                data-testid="makima-voice-toggle-btn"
                onClick={() => {
                  playTick();
                  toggleMute();
                }}
                aria-label={
                  isMuted ? "Nyalakan suara Makima" : "Bisukan suara Makima"
                }
                title={isMuted ? "Suara Makima Bisu" : "Bisukan Suara Makima"}
                className={`rounded-full p-1 transition-colors ${
                  isMuted
                    ? "text-slate-400 hover:text-white"
                    : "text-[#38BDF8] hover:bg-white/10"
                }`}
              >
                {isMuted ? (
                  <VolumeX className="h-3 w-3" />
                ) : (
                  <Volume2 className="h-3 w-3" />
                )}
              </button>

              <button
                type="button"
                data-testid="makima-minimize-btn"
                onClick={() => {
                  playTick();
                  setMinimized(true);
                }}
                aria-label="Kecilkan Makima"
                title="Mini"
                className="rounded-full p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <Minimize2 className="h-3 w-3" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
