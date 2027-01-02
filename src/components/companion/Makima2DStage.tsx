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
  GripHorizontal,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Pause,
  Phone,
  PhoneOff,
  Play,
  Send,
  Settings,
  ShieldAlert,
  SkipForward,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  unlockCompanionAudioForMobile,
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
  resolveCalibratedTouchZone,
  type CalibratedTouchHit,
} from "@/lib/companion/touchZones";
import {
  AGENT_NAV_LABELS,
  executeAgentAction,
} from "@/lib/companion/agentActions";
import { getMoodDisplayLabel } from "@/lib/companion/integrityGuard";
import { captureLiveScreenContext } from "@/lib/companion/screenContext";
import { VoiceStatusPill } from "@/components/companion/VoiceStatusPill";
import { useMakimaIdleChoreographer } from "@/lib/companion/useMakimaIdleChoreographer";
import { useVoiceCallMic } from "@/lib/companion/useVoiceCallMic";
import type { BodyTouchImpulse } from "@/lib/companion/motionPhysics";
import { playFlip, playTick } from "@/lib/audio/soundEngine";

const CHAT_BOX_STORAGE_KEY = "albetlearn_makima_chat_box_v1";

interface FloatingChatBoxGeom {
  x: number | null;
  y: number | null;
  width: number;
  height: number;
}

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
    activeKineticGesture,
    motionMaskEnabled,
    defringeRimEnabled,
    softBottomFadeEnabled,
    autoBlinkLipSyncEnabled,
    emotionParticlesEnabled,
    voiceSource,
    replyDepthPreference,
    yapPlayback,
    chatOpen,
    minimized,
    isSpeaking,
    isAudioPlaying,
    isThinking,
    isPodcastPlaying,
    voiceCallActive,
    lastCheatAlert,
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
    hideBubble,
    clearChat,
    clearCheatAlert,
    expressEmotion,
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

  const [manifest, setManifest] = useState<MakimaManifest>(FALLBACK_MANIFEST);
  const [viewport, setViewport] = useState({ width: 1440, height: 900 });
  const [hovered, setHovered] = useState(false);
  const [mobileControlsOpen, setMobileControlsOpen] = useState(false);
  const [startleTick] = useState(0);
  const [liveDragOffsetY, setLiveDragOffsetY] = useState(0);
  const [touchRipple, setTouchRipple] = useState<ActiveTouchFx | null>(null);
  const [osReducedMotion, setOsReducedMotion] = useState(false);
  const [measuredPillWidth, setMeasuredPillWidth] = useState<number>(172);
  const [callSeconds, setCallSeconds] = useState(0);

  // Live call duration timer while Mode Telepon is active
  useEffect(() => {
    if (!voiceCallActive) {
      const t = window.setTimeout(() => setCallSeconds(0), 0);
      return () => window.clearTimeout(t);
    }
    const id = window.setInterval(() => {
      setCallSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [voiceCallActive]);

  const [chatBox, setChatBox] = useState<FloatingChatBoxGeom>(() => {
    if (typeof window !== "undefined") {
      try {
        const raw = window.localStorage.getItem(CHAT_BOX_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<FloatingChatBoxGeom>;
          if (
            typeof parsed.width === "number" &&
            typeof parsed.height === "number"
          ) {
            return {
              x: typeof parsed.x === "number" ? parsed.x : null,
              y: typeof parsed.y === "number" ? parsed.y : null,
              width: parsed.width,
              height: parsed.height,
            };
          }
        }
      } catch {}
    }
    return { x: null, y: null, width: 340, height: 400 };
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(CHAT_BOX_STORAGE_KEY, JSON.stringify(chatBox));
    } catch {}
  }, [chatBox]);

  const effectiveReducedMotion = reducedMotion || osReducedMotion;

  const [chatInput, setChatInput] = useState("");
  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(false);
  const [mobileDockDimmed, setMobileDockDimmed] = useState(false);
  const [mobileDockActivityTick, setMobileDockActivityTick] = useState(0);
  const [isResizing, setIsResizing] = useState(false);

  const bumpMobileDockActivity = useCallback(() => {
    setMobileDockDimmed(false);
    setMobileDockActivityTick((t) => t + 1);
  }, []);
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

  // Track viewport size cleanly (including mobile visualViewport for iOS/Android soft keyboards!)
  useEffect(() => {
    const syncViewport = () => {
      const vv = window.visualViewport;
      setViewport({
        width: Math.round(vv?.width ?? window.innerWidth),
        height: Math.round(vv?.height ?? window.innerHeight),
      });
    };
    syncViewport();
    window.addEventListener("resize", syncViewport);
    window.visualViewport?.addEventListener("resize", syncViewport);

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
      window.visualViewport?.removeEventListener("resize", syncViewport);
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
      activeView !== "ai-studio" &&
      !(activeView === "mode" && activeMode === "podcast"),
    minIntervalMs: 24_000,
    maxIntervalMs: 38_000,
    includeAlt: true,
    naturalness,
    reducedMotion: effectiveReducedMotion,
    longIdleMs: 68_000,
    onLongIdle: handleLongIdleNudge,
    pauseWhenChatOpen: true,
  });

  // Mobile Auto-Fade / Auto-Hide: gently dims into background after 1.8s idle
  // and disappears completely after 3.6s so Makima's silhouette stays 100% unobstructed.
  useEffect(() => {
    const mobileActive = viewport.width < 768;
    if (
      !mobileActive ||
      (!mobileControlsOpen && !mobileSettingsOpen && !voiceCallActive)
    ) {
      return;
    }

    if (mobileSettingsOpen) {
      const closeTimer = window.setTimeout(() => {
        setMobileSettingsOpen(false);
        setMobileDockDimmed(true);
      }, 7000);
      const onOutsidePointerDown = (ev: PointerEvent) => {
        const target = ev.target as Node | null;
        if (
          target &&
          (pillRef.current?.contains(target) ||
            anchorRef.current?.contains(target))
        ) {
          return;
        }
        setMobileSettingsOpen(false);
        setMobileDockDimmed(false);
        if (!voiceCallActive) {
          setMobileControlsOpen(false);
        }
      };
      window.addEventListener("pointerdown", onOutsidePointerDown, {
        capture: true,
        passive: true,
      });
      return () => {
        window.clearTimeout(closeTimer);
        window.removeEventListener("pointerdown", onOutsidePointerDown, {
          capture: true,
        });
      };
    }

    const dimTimer = window.setTimeout(() => {
      setMobileDockDimmed(true);
    }, 1800);

    const hideTimer = !voiceCallActive
      ? window.setTimeout(() => {
          setMobileControlsOpen(false);
          setMobileDockDimmed(false);
        }, 3600)
      : null;

    return () => {
      window.clearTimeout(dimTimer);
      if (hideTimer !== null) window.clearTimeout(hideTimer);
    };
  }, [
    viewport.width,
    mobileControlsOpen,
    mobileSettingsOpen,
    voiceCallActive,
    mobileDockActivityTick,
  ]);

  // Measure Hover Control Pill width whenever visible so left/right viewport clamp is exact
  const showControlsNow =
    hovered || mobileControlsOpen || mobileSettingsOpen || voiceCallActive;
  useEffect(() => {
    if (!showControlsNow) return;
    const el = pillRef.current;
    if (!el) return;
    const measure = () => {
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
  }, [showControlsNow, chatOpen, mobileSettingsOpen, voiceCallActive, viewport.width]);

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
    !minimized &&
    !zenMode &&
    activeView !== "landing" &&
    activeView !== "ai-studio" &&
    !(activeView === "mode" && activeMode === "podcast") &&
    !tutorSidebarOpen;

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
    ownerId: "makima-stage",
    isOwnerActive: isStageMicOwnerActive,
    contextPayload,
    greetingText:
      "Halo… aku sudah tersambung. Katakan saja apa yang sedang kamu pikirkan, aku mendengarkan.",
    onBeforeSendTranscript: clearStageChatInput,
  });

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

  if (
    !enabled ||
    activeView === "landing" ||
    activeView === "ai-studio" ||
    (activeView === "mode" && activeMode === "podcast")
  ) {
    return null;
  }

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

  // Lock exact aspect ratio matching manifest.canvasSize (836x1344) for zero stretching
  const aspectRatio =
    manifest.canvasSize.width / Math.max(1, manifest.canvasSize.height);
  const baseHeight = isMobile ? 148 : 232;
  // Allow user to freely enlarge Makima all the way up to full viewport height/width!
  const maxFullHeight = Math.max(240, viewport.height - 16);
  const maxFullWidth = Math.max(160, viewport.width - 16);
  const maxHeightByWidth = Math.floor(maxFullWidth / Math.max(0.2, aspectRatio));
  const maxAllowedHeight = Math.min(maxFullHeight, maxHeightByWidth);
  const maxScalePct = Math.min(
    500,
    Math.max(180, Math.round((maxAllowedHeight / baseHeight) * 100))
  );
  const effectiveScalePct = Math.max(45, Math.min(maxScalePct, scalePercent));
  const userScale = effectiveScalePct / 100;
  const isNearFullScreen = effectiveScalePct >= Math.round(maxScalePct * 0.88);
  const charHeight = Math.round(baseHeight * userScale);
  const charWidth = Math.round(charHeight * aspectRatio);

  // Compute clamped pixel coordinates (normal size clears sidebar & mobile dock; full-screen relaxes margins so she fills the screen!)
  const rightSafePadding = isNearFullScreen ? 8 : isMobile ? 10 : 16;
  const bottomSafePadding = isNearFullScreen ? 8 : isMobile ? 86 : 16;
  const topSafePadding = isNearFullScreen ? 8 : 64;
  const leftSafePadding = isNearFullScreen ? 8 : isMobile ? 10 : 244;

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

  // Smart side selection so bubble & drawer NEVER clip viewport or cover header / sidebar
  const centerX = computedLeft + charWidth / 2;
  const centerY = computedTop + charHeight / 2;
  const isOnRightHalf = centerX >= (viewport.width + (isMobile ? 0 : 232)) * 0.5;
  const isNearTop = centerY < viewport.height * 0.42 || computedTop < 140;

  // Compute guaranteed safe bubble screen coordinates
  const bubbleWidth = isMobile ? Math.min(200, viewport.width - 24) : 224;
  const estimatedBubbleHeight = 96;
  const rawBubbleLeft = isNearTop
    ? isOnRightHalf
      ? computedLeft - bubbleWidth - 10
      : computedLeft + charWidth + 10
    : isOnRightHalf
    ? computedLeft + charWidth - bubbleWidth
    : computedLeft;
  const safeBubbleLeft = Math.max(
    leftSafePadding,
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
  // Guaranteed safe viewport clamping for compact Hover / Mobile Control Pill
  const minPillWidth = isMobile ? 108 : 156;
  const maxPillWidth = Math.max(minPillWidth, viewport.width - leftSafePadding - 16);
  const effectivePillWidth = Math.min(
    maxPillWidth,
    Math.max(minPillWidth, measuredPillWidth)
  );
  const rawPillScreenLeft = computedLeft + (charWidth - effectivePillWidth) / 2;
  const clampedPillScreenLeft = Math.max(
    leftSafePadding,
    Math.min(viewport.width - effectivePillWidth - 12, rawPillScreenLeft)
  );
  const pillOffsetX = Math.round(clampedPillScreenLeft - computedLeft);

  // Place VoiceStatusPill cleanly clear of BOTH Makima AND her Hover Control Pill
  const pillRightOffset =
    !isMobile && isOnRightHalf && viewport.height - (computedTop + charHeight) < 88
      ? Math.max(charWidth, effectivePillWidth) + rightSafePadding + 20
      : 16;

  // Clamped movable & resizable floating Chat Window geometry
  const chatMinW = isMobile ? Math.min(310, viewport.width - 16) : 320;
  const chatMaxW = Math.max(chatMinW, Math.min(560, viewport.width - 16));
  const chatMinH = 240;
  const chatMaxH = Math.max(
    chatMinH,
    Math.min(680, viewport.height - (isMobile ? 156 : 24))
  );
  const preferredDefaultW = isMobile ? Math.min(362, viewport.width - 16) : 356;
  const preferredDefaultH = isMobile ? Math.min(315, chatMaxH) : 410;
  const resolvedChatW = Math.max(
    chatMinW,
    Math.min(chatMaxW, chatBox.x === null ? preferredDefaultW : chatBox.width)
  );
  const resolvedChatH = Math.max(
    chatMinH,
    Math.min(chatMaxH, chatBox.y === null ? preferredDefaultH : chatBox.height)
  );
  const defaultChatX = isMobile
    ? Math.max(8, Math.round((viewport.width - resolvedChatW) / 2))
    : Math.max(
        leftSafePadding,
        Math.min(
          viewport.width - resolvedChatW - 16,
          isOnRightHalf
            ? computedLeft - resolvedChatW - 14
            : computedLeft + charWidth + 14
        )
      );
  const defaultChatY = isMobile
    ? Math.max(64, viewport.height - resolvedChatH - 88)
    : Math.max(16, viewport.height - resolvedChatH - 18);
  const resolvedChatX = Math.max(
    8,
    Math.min(viewport.width - resolvedChatW - 8, chatBox.x ?? defaultChatX)
  );
  const resolvedChatY = Math.max(
    isMobile ? 64 : 8,
    Math.min(
      viewport.height - resolvedChatH - (isMobile ? 84 : 8),
      chatBox.y ?? defaultChatY
    )
  );

  const effectiveChatOpen = !isMobile && chatOpen;

  // Prevent chat box from burying Makima's face on desktop:
  // - Mobile: chat drawer is hidden so Makima stays neatly positioned where the user placed her.
  // - Desktop: if chat overlaps Makima's face zone, smoothly shift Makima beside the chat box so her expressions stay visible!
  const charCenterX = computedLeft + charWidth / 2;
  const charHeadY = computedTop + charHeight * 0.28;
  const desktopChatCoversFace =
    effectiveChatOpen &&
    charCenterX >= resolvedChatX - 18 &&
    charCenterX <= resolvedChatX + resolvedChatW + 18 &&
    charHeadY >= resolvedChatY - 12 &&
    charHeadY <= resolvedChatY + resolvedChatH + 12;

  const desktopSafeSideLeft =
    resolvedChatX + resolvedChatW + charWidth + 12 <= viewport.width
      ? resolvedChatX + resolvedChatW + 10
      : Math.max(leftSafePadding, resolvedChatX - charWidth - 10);

  const activeCharLeft = desktopChatCoversFace
    ? desktopSafeSideLeft
    : computedLeft;
  const activeCharTop = computedTop;

  const liveMoodLabel = getMoodDisplayLabel(
    emotion,
    activeVisualPose,
    Boolean(lastCheatAlert)
  );
  const formattedCallTimer = `${String(Math.floor(callSeconds / 60)).padStart(
    2,
    "0"
  )}:${String(callSeconds % 60).padStart(2, "0")}`;

  const handleChatDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    // Ignore drag start on interactive buttons inside header
    if ((e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const originX = resolvedChatX;
    const originY = resolvedChatY;

    const onMove = (ev: PointerEvent) => {
      const nextX = Math.max(
        8,
        Math.min(
          viewport.width - resolvedChatW - 8,
          Math.round(originX + (ev.clientX - startClientX))
        )
      );
      const nextY = Math.max(
        8,
        Math.min(
          viewport.height - resolvedChatH - (isMobile ? 84 : 8),
          Math.round(originY + (ev.clientY - startClientY))
        )
      );
      setChatBox((prev) => ({ ...prev, x: nextX, y: nextY }));
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleChatResizeStart = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const originW = resolvedChatW;
    const originH = resolvedChatH;
    const originX = resolvedChatX;
    const originY = resolvedChatY;

    const onMove = (ev: PointerEvent) => {
      const maxAvailW = Math.min(chatMaxW, viewport.width - originX - 8);
      const maxAvailH = Math.min(
        chatMaxH,
        viewport.height - originY - (isMobile ? 84 : 8)
      );
      const nextW = Math.max(
        chatMinW,
        Math.min(maxAvailW, Math.round(originW + (ev.clientX - startClientX)))
      );
      const nextH = Math.max(
        chatMinH,
        Math.min(maxAvailH, Math.round(originH + (ev.clientY - startClientY)))
      );
      setChatBox((prev) => ({ ...prev, width: nextW, height: nextH }));
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleCycleChatSize = () => {
    playTick();
    if (isMobile) {
      const isLarge = resolvedChatH > viewport.height * 0.5;
      const nextH = isLarge
        ? Math.min(310, chatMaxH)
        : Math.min(Math.round(viewport.height * 0.64), chatMaxH);
      const nextW = Math.min(viewport.width - 16, chatMaxW);
      setChatBox((prev) => ({
        ...prev,
        width: nextW,
        height: nextH,
        x: Math.max(8, Math.round((viewport.width - nextW) / 2)),
        y: Math.max(12, viewport.height - nextH - 88),
      }));
      return;
    }

    const presets = [
      { width: 310, height: 330 },
      { width: 360, height: 430 },
      { width: 460, height: 550 },
    ];
    const nextIdx =
      resolvedChatW < 340 ? 1 : resolvedChatW < 420 ? 2 : 0;
    const target = presets[nextIdx];
    const clampedW = Math.min(chatMaxW, target.width);
    const clampedH = Math.min(chatMaxH, target.height);
    setChatBox((prev) => ({
      width: clampedW,
      height: clampedH,
      x: Math.max(8, Math.min(viewport.width - clampedW - 8, prev.x ?? resolvedChatX)),
      y: Math.max(8, Math.min(viewport.height - clampedH - 8, prev.y ?? resolvedChatY)),
    }));
  };

  const handleCycleReplyDepth = () => {
    playTick();
    const order: CompanionDepthPreference[] = [
      "ringkas",
      "santai",
      "yapping_lengkap",
    ];
    const idx = order.indexOf(replyDepthPreference);
    setReplyDepthPreference(order[(idx + 1) % order.length]);
  };

  const isMuted = voiceSource === "mute";
  const showControls = hovered || mobileControlsOpen;
  const miniAvatarUrl =
    manifest.idleFrames.idle_open_closed ??
    "/companion/makima/idle_open_closed.webp";

  const handleDragStart = () => {
    draggedDistanceRef.current = 0;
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
        45,
        Math.min(maxScalePct, Math.round(start.startScale + deltaPx * 0.85))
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
    if (isMobile) {
      setMobileSettingsOpen(false);
    } else if (!chatOpen) {
      setChatOpen(true);
    }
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
      setMobileControlsOpen((prev) => {
        const next = !prev;
        if (!next) {
          setMobileSettingsOpen(false);
          setMobileDockDimmed(false);
        } else {
          bumpMobileDockActivity();
        }
        return next;
      });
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

  // Mode Zen or Minimized: sleek unobtrusive corner pill (never overlaps KPI cards, dropzone, or reading text)
  // Tapping the corner pill expands Makima's live animated character on BOTH desktop and mobile!
  if (minimized || zenMode) {
    return (
      <div
        className="no-print pointer-events-none fixed inset-0 z-40"
        data-testid="makima-companion-layer"
      >
        <VoiceStatusPill
          rightOffsetPx={isMobile ? 12 : 16}
          topOffsetPx={isMobile ? 62 : undefined}
          bottomOffsetPx={isMobile ? undefined : 68}
          reducedMotion={effectiveReducedMotion}
        />
        <button
          type="button"
          data-testid="makima-2d-minimized"
          onClick={() => {
            playTick();
            setMinimized(false);
            if (isMobile) {
              setMobileControlsOpen(true);
              setMobileSettingsOpen(false);
              bumpMobileDockActivity();
            } else if (!zenMode) {
              setChatOpen(true);
            }
          }}
          style={{
            right: isMobile ? (viewport.width >= 480 ? 16 : 10) : 16,
            bottom: isMobile ? (viewport.width >= 480 ? 20 : 78) : 16,
          }}
          className={`pointer-events-auto fixed inline-flex items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--surface-panel)]/95 text-xs font-semibold text-[var(--text-primary)] shadow-xl backdrop-blur-md transition-transform hover:scale-[1.03] hover:border-[var(--highlight)] ${
            isMobile ? "h-10 w-10 p-1" : "min-h-[40px] gap-2 py-1.5 pr-3 pl-1.5"
          }`}
          aria-label={`Tampilkan ${MAKIMA_NAME}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={miniAvatarUrl}
            alt={MAKIMA_NAME}
            className={`rounded-full border border-[var(--border-strong)] bg-[var(--surface-elevated)] object-cover object-top ${
              isMobile ? "h-8 w-8" : "h-7 w-7"
            }`}
          />
          {!isMobile && (
            <>
              <span>{MAKIMA_NAME}</span>
              <Sparkles className="h-3.5 w-3.5 text-[var(--highlight)]" aria-hidden="true" />
            </>
          )}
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
      {/* Compact Non-Blocking Floating Voice Status Pill (top-right on mobile so it NEVER overlaps bottom dock!) */}
      <VoiceStatusPill
        rightOffsetPx={isMobile ? 12 : pillRightOffset}
        topOffsetPx={isMobile ? 62 : undefined}
        bottomOffsetPx={isMobile ? undefined : 14}
        reducedMotion={effectiveReducedMotion}
      />

      {/* Movable & Resizable Obsidian Bento Chat Window (Desktop only — hidden on mobile for clean unobtrusive stage!) */}
      <AnimatePresence>
        {effectiveChatOpen && (
          <motion.section
            key="makima-chat-drawer"
            data-testid="makima-chat-drawer"
            aria-label={`Obrolan dengan ${MAKIMA_NAME}`}
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={{ duration: reducedMotion ? 0 : 0.14 }}
            style={{
              left: resolvedChatX,
              top: resolvedChatY,
              width: resolvedChatW,
              height: resolvedChatH,
            }}
            className="pointer-events-auto fixed z-50 flex flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)]/98 text-[var(--text-primary)] shadow-2xl backdrop-blur-xl"
          >
            {/* Draggable Header Bar (Drag anywhere on screen!) */}
            <div
              data-testid="makima-chat-drag-handle"
              onPointerDown={handleChatDragStart}
              title="Tarik untuk memindahkan kolom chat"
              className="flex cursor-grab items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-2 select-none touch-none active:cursor-grabbing"
            >
              <div className="flex items-center gap-2 min-w-0">
                <GripHorizontal
                  className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                  aria-hidden="true"
                />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={miniAvatarUrl}
                  alt={MAKIMA_NAME}
                  className="h-6 w-6 shrink-0 rounded-full border border-[var(--border-strong)] bg-[var(--surface-bg)] object-cover object-top"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        lastCheatAlert
                          ? "bg-[var(--status-danger)]"
                          : isSpeaking || testTalkActive
                            ? "animate-ping bg-[var(--highlight)]"
                            : "bg-[var(--status-ok)]"
                      }`}
                    />
                    <span className="shrink-0 text-xs font-bold tracking-tight text-[var(--text-primary)]">
                      {MAKIMA_NAME}
                    </span>
                    <span
                      data-testid="makima-live-mood-badge"
                      className={`truncate rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${
                        lastCheatAlert
                          ? "bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                          : "bg-[var(--surface-bg)] text-[var(--text-secondary)]"
                      }`}
                    >
                      {liveMoodLabel}
                    </span>
                  </div>
                  {activeModuleTitle && (
                    <p className="truncate text-[10px] text-[var(--text-muted)]">
                      {activeModuleTitle}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  data-testid="makima-call-toggle-btn"
                  onClick={handleToggleVoiceCall}
                  title={
                    voiceCallActive
                      ? "Akhiri Telepon"
                      : "Telepon Makima"
                  }
                  aria-label={
                    voiceCallActive ? "Akhiri telepon Makima" : "Telepon Makima"
                  }
                  className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold transition-colors ${
                    voiceCallActive
                      ? "bg-[var(--status-danger)] text-white"
                      : "border border-[var(--status-ok)]/45 bg-[var(--status-ok-soft)] text-[var(--status-ok)]"
                  }`}
                >
                  {voiceCallActive ? (
                    <PhoneOff className="h-3 w-3 shrink-0" aria-hidden="true" />
                  ) : (
                    <Phone className="h-3 w-3 shrink-0" aria-hidden="true" />
                  )}
                  <span>{voiceCallActive ? "Tutup" : "Telepon"}</span>
                </button>
                <button
                  type="button"
                  data-testid="makima-chat-size-toggle"
                  onClick={handleCycleChatSize}
                  title="Perbesar / perkecil ukuran kolom chat"
                  aria-label="Ubah ukuran kolom chat Makima"
                  className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                >
                  {resolvedChatW >= 420 || (isMobile && resolvedChatH > viewport.height * 0.5) ? (
                    <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      playTick();
                      onOpenSettings();
                    }}
                    title="Pengaturan Makima"
                    aria-label="Pengaturan Makima"
                    className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--highlight)]"
                  >
                    <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setChatOpen(false)}
                  aria-label="Tutup obrolan Makima"
                  className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {voiceCallActive && (
              <div
                data-testid="makima-voice-call-hud"
                className="space-y-1.5 border-b border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        isListening
                          ? "animate-ping bg-emerald-400"
                          : isTranscribing || isThinking
                          ? "animate-pulse bg-amber-400"
                          : isSpeaking || isAudioPlaying
                          ? "animate-pulse bg-[var(--highlight)]"
                          : "bg-amber-400"
                      }`}
                    />
                    <span className="truncate font-semibold text-emerald-200">
                      {isTranscribing
                        ? "Mengirim suaramu ke AI…"
                        : isListening
                        ? liveTranscript || "Mendengarkan suaramu…"
                        : isThinking
                        ? "Makima merespons…"
                        : isSpeaking || isAudioPlaying
                        ? "Makima berbicara…"
                        : isEchoGuarding
                        ? "Menyiapkan mikrofon…"
                        : "Telepon tersambung"}
                    </span>
                    {isListening && (
                      <span
                        aria-hidden="true"
                        className="inline-flex h-3.5 items-end gap-0.5 shrink-0"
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
                            className="w-0.5 rounded-full bg-emerald-400 transition-[height] duration-75"
                          />
                        ))}
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="font-mono text-[10px] tabular-nums text-emerald-300/90">
                      {formattedCallTimer}
                    </span>
                    {isListening && (
                      <button
                        type="button"
                        data-testid="makima-voice-commit-btn"
                        onClick={handleCommitVoiceNow}
                        className="rounded-md border border-emerald-400/50 bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/30"
                      >
                        Kirim
                      </button>
                    )}
                    {(isSpeaking || isAudioPlaying || isThinking) && (
                      <button
                        type="button"
                        onClick={handleBargeIn}
                        className="rounded-md border border-[var(--highlight)]/50 bg-[var(--surface-panel)] px-2 py-0.5 text-[10px] font-bold text-[var(--highlight)] hover:bg-[var(--surface-elevated)]"
                      >
                        Bicara
                      </button>
                    )}
                  </div>
                </div>

                {/* Live Phone Emotional Interaction Strip — interact with Makima's emotions mid-call! */}
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        { id: "happy", label: "Sapa" },
                        { id: "tease", label: "Goda" },
                        { id: "cute_cheek", label: "Semangati" },
                        { id: "proud", label: "Puji" },
                      ] as const
                    ).map((btn) => (
                      <button
                        key={btn.id}
                        type="button"
                        data-testid={`call-emotion-${btn.id}`}
                        onClick={() => {
                          unlockCompanionAudioForMobile();
                          playTick();
                          void expressEmotion(btn.id, { speak: true });
                        }}
                        className="rounded-md border border-emerald-400/25 bg-[var(--surface-bg)]/80 px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] transition-colors hover:border-emerald-400/60 hover:text-[var(--text-primary)]"
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>
                  <span className="font-mono text-[9px] text-emerald-300/75">
                    {voiceEngine === "cloud_vad" ? "HD Mobile Voice" : "Live Speech"}
                  </span>
                </div>
              </div>
            )}

            {lastCheatAlert && (
              <div
                data-testid="makima-integrity-alert"
                className="flex items-start justify-between gap-2 border-b border-[var(--status-danger)]/40 bg-[var(--status-danger-soft)] px-3 py-2 text-[10px]"
              >
                <div className="flex items-start gap-1.5 min-w-0">
                  <ShieldAlert
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-danger)]"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="font-bold text-[var(--status-danger)]">
                      {lastCheatAlert.userFacingBadge}
                    </div>
                    <p className="text-[var(--text-secondary)] leading-snug">
                      {lastCheatAlert.reason}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={clearCheatAlert}
                  aria-label="Tutup peringatan anti-curang"
                  className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            )}

            {callError && (
              <div className="border-b border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-[10px] text-rose-300">
                {callError}
              </div>
            )}

            <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3 text-xs">
              {messages.length === 0 ? (
                <div className="space-y-2">
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-2 leading-relaxed text-[var(--text-primary)]">
                    &ldquo;{currentBubble}&rdquo;
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      "Baca layar ini",
                      "Ringkas materi aktif",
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
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--highlight)] hover:border-[var(--border-strong)]"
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
                            ? "bg-[var(--accent-bg)] text-[var(--accent-fg)] font-medium"
                            : "border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-primary)] space-y-1.5"
                        }`}
                      >
                        {m.role === "assistant" && m.mode && m.mode !== "chat" && (
                          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-1">
                            <span className="font-mono text-[9px] font-extrabold uppercase tracking-wider text-[var(--highlight)]">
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
                          <div className="space-y-1">
                            {m.agentReceipts.map((rc) => {
                              const isBlocked = Boolean(rc.blockedByIntegrity || !rc.ok);
                              return (
                                <div
                                  key={rc.id}
                                  data-testid={
                                    rc.blockedByIntegrity
                                      ? "integrity-blocked-receipt"
                                      : undefined
                                  }
                                  className={`flex flex-wrap items-center justify-between gap-1 rounded-lg border p-2 text-[10px] ${
                                    isBlocked
                                      ? "border-[var(--status-danger)]/45 bg-[var(--status-danger-soft)]"
                                      : "border-emerald-400/35 bg-emerald-500/10"
                                  }`}
                                >
                                  <span
                                    className={`inline-flex items-center gap-1 font-semibold ${
                                      isBlocked
                                        ? "text-[var(--status-danger)]"
                                        : "text-emerald-200"
                                    }`}
                                  >
                                    {isBlocked ? (
                                      <ShieldAlert className="h-3 w-3 shrink-0 text-[var(--status-danger)]" />
                                    ) : (
                                      <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400" />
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
                                      className="rounded border border-emerald-400/45 bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-200 hover:bg-emerald-500/25"
                                    >
                                      Buka {AGENT_NAV_LABELS[rc.followUpTarget]} →
                                    </button>
                                  )}
                                </div>
                              );
                            })}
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
                                  className="rounded-md border border-[var(--highlight)]/35 bg-[var(--surface-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--highlight)] hover:border-[var(--highlight)]"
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
                className="flex items-center justify-between gap-2 border-t border-[var(--highlight)]/35 bg-[var(--surface-elevated)] px-3 py-1.5 text-[10px]"
              >
                <span className="truncate font-mono font-bold text-[var(--highlight)]">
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
                    className="inline-flex items-center gap-0.5 rounded-md bg-[var(--accent-bg)] px-1.5 py-0.5 font-bold text-white"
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
                    className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-1.5 py-0.5 font-mono font-bold text-amber-300 hover:border-[var(--highlight)]"
                  >
                    {yapSpeed.toFixed(yapSpeed === 1.25 ? 2 : 1)}×
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playTick();
                      skipNextYapSegment();
                    }}
                    className="inline-flex items-center gap-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-1.5 py-0.5 font-bold text-[var(--highlight)]"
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

            {/* Single Clean Action Bar: Baca Layar + Style Cycle + Clear */}
            <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1.5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="makima-read-screen-btn"
                  disabled={isThinking}
                  onClick={handleTriggerReadScreen}
                  title="Baca konten yang sedang tampil di layar"
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--accent-bg)] bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--highlight)] hover:opacity-90 disabled:opacity-40"
                >
                  <Eye className="h-2.5 w-2.5" aria-hidden="true" />
                  <span>Baca Layar</span>
                </button>
                <button
                  type="button"
                  data-testid="floating-depth-toggle"
                  onClick={handleCycleReplyDepth}
                  title="Klik untuk ganti gaya jawaban"
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  Gaya:{" "}
                  <strong className="text-[var(--text-primary)]">
                    {replyDepthPreference === "ringkas"
                      ? "Ringkas"
                      : replyDepthPreference === "santai"
                        ? "Santai"
                        : "Lengkap"}
                  </strong>
                </button>
              </div>
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={clearChat}
                  aria-label="Hapus obrolan Makima"
                  title="Bersihkan obrolan"
                  className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!chatInput.trim()) return;
                unlockCompanionAudioForMobile();
                const txt = chatInput;
                setChatInput("");
                void sendChat(txt, {
                  ...contextPayload,
                  screenSnapshot: captureLiveScreenContext(
                    `${activeView}${activeMode ? ` · ${activeMode}` : ""}`
                  ),
                });
              }}
              className="relative flex items-center gap-1.5 border-t border-[var(--border-subtle)] bg-[var(--surface-bg)] p-2.5 pr-6"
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
                    ? "animate-pulse border-[var(--status-danger)] bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                }`}
              >
                {isListening ? (
                  <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={`Ngobrol dengan ${MAKIMA_NAME}…`}
                aria-label="Kirim pesan ke Makima"
                className="min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!chatInput.trim() || isThinking}
                aria-label="Kirim ke Makima"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-bg)] text-[var(--accent-fg)] disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              {/* Corner Drag-to-Resize Grip (bottom-right) */}
              <button
                type="button"
                data-testid="makima-chat-resize-handle"
                onPointerDown={handleChatResizeStart}
                aria-label="Tarik sudut untuk ubah ukuran kolom chat"
                title="Tarik untuk memperbesar/memperkecil kolom chat"
                className="absolute right-0.5 bottom-0.5 flex h-5 w-5 cursor-nwse-resize items-end justify-end rounded-br-xl p-1 text-[var(--text-muted)] hover:text-[var(--highlight)] touch-none"
              >
                <svg
                  viewBox="0 0 10 10"
                  className="h-2.5 w-2.5"
                  aria-hidden="true"
                >
                  <path
                    d="M 9 2 L 2 9 M 9 6 L 6 9"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </form>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Frameless Draggable Floating Makima Anchor (visible on BOTH desktop & mobile — cleanly peeking above chat on mobile!) */}
      <motion.div
        ref={anchorRef}
        key={`${activeCharLeft}_${activeCharTop}`}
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
          left: activeCharLeft,
          top: activeCharTop,
          width: charWidth,
          height: charHeight,
        }}
        className="pointer-events-none fixed z-45 select-none touch-none"
      >
        {/* Smart Speech Bubble — strictly avoids page header (top >= 116px), breadcrumbs & podcast controls */}
        <AnimatePresence mode="wait">
          {!effectiveChatOpen && !isPodcastPlaying && bubbleVisible && currentBubble && (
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
              className="pointer-events-auto absolute z-20 max-h-[96px] overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)]/95 px-3 py-2 text-left shadow-xl backdrop-blur-md"
            >
              <div className="mb-0.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-black uppercase tracking-wider text-amber-300 truncate">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      isSpeaking || testTalkActive
                        ? "animate-ping bg-[var(--highlight)]"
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
                        className="rounded p-0.5 text-[var(--highlight)] hover:bg-white/10"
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
                        className="rounded p-0.5 text-[var(--highlight)] hover:bg-white/10"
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
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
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
                className="absolute rounded-full bg-[var(--highlight)] blur-[1px]"
              />
            ))}
          </div>
        )}

        {/* Audio-Reactive Soft Sound Ring */}
        <div
          ref={soundRingRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-3 bottom-8 top-10 rounded-full border border-[var(--highlight)]/55 opacity-0"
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
            const step = e.deltaY < 0 ? 10 : -10;
            setScalePercent(Math.min(maxScalePct, Math.max(45, scalePercent + step)));
          }}
          className="pointer-events-auto relative h-full w-full cursor-grab active:cursor-grabbing"
        >
          {/* Direct Drag-to-Resize Corner Handle (Desktop only — mobile uses clean presets inside docked menu) */}
          {!isMobile && (showControls || isResizing) && (
            <button
              type="button"
              data-testid="makima-resize-handle"
              onPointerDown={handleResizePointerDown}
              onClick={(e) => e.stopPropagation()}
              title={`Tarik untuk ubah ukuran Makima (45%–${maxScalePct}% penuh layar)`}
              aria-label="Tarik untuk ubah ukuran karakter Makima"
              className={`pointer-events-auto absolute top-3 z-40 flex h-6 w-6 cursor-nwse-resize items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--surface-panel)]/95 text-[var(--highlight)] shadow-lg transition-transform hover:scale-110 ${
                isOnRightHalf ? "left-2" : "right-2"
              }`}
            >
              <Maximize2 className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
          {isResizing && (
            <div className="pointer-events-none absolute left-1/2 top-3 z-50 -translate-x-1/2 rounded-full border border-[var(--border-strong)] bg-[var(--surface-panel)]/95 px-2.5 py-0.5 font-mono text-[10px] font-bold text-[var(--highlight)] shadow-lg">
              {effectiveScalePct}%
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
          />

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

        {/* Character-Attached Control Dock (positioned cleanly BELOW character feet so silhouette stays 100% unobstructed; auto-dims & fades away when idle on mobile) */}
        <AnimatePresence>
          {(showControls || (isMobile && (voiceCallActive || mobileSettingsOpen))) && (
            <motion.div
              ref={pillRef}
              data-testid="makima-mini-controls"
              initial={{ opacity: 0, y: 4, scale: 0.94 }}
              animate={{
                opacity:
                  isMobile && mobileDockDimmed && !mobileSettingsOpen
                    ? voiceCallActive
                      ? 0.42
                      : 0.28
                    : 1,
                y: 0,
                scale: 1,
              }}
              exit={{ opacity: 0, y: 3, scale: 0.94 }}
              transition={{
                duration: reducedMotion ? 0 : mobileDockDimmed ? 0.45 : 0.16,
              }}
              onMouseEnter={handleEnterHover}
              onMouseLeave={handleLeaveHover}
              onPointerDown={isMobile ? bumpMobileDockActivity : undefined}
              style={{
                left: pillOffsetX,
                top: isMobile ? "calc(100% + 4px)" : "calc(100% + 2px)",
                maxWidth: maxPillWidth,
              }}
              className="pointer-events-auto absolute z-50 flex flex-col items-center gap-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Mobile Quick-Settings Popover neatly floating above the dock (never covers face) */}
              <AnimatePresence>
                {isMobile && mobileSettingsOpen && (
                  <motion.div
                    data-testid="makima-mobile-quick-settings"
                    initial={{ opacity: 0, y: 6, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.96 }}
                    transition={{ duration: reducedMotion ? 0 : 0.14 }}
                    style={{ bottom: "calc(100% + 6px)" }}
                    className="absolute w-[196px] rounded-2xl border border-white/15 bg-[var(--surface-panel)]/88 p-2 text-[var(--text-primary)] shadow-2xl backdrop-blur-xl"
                  >
                    <div className="mb-1.5 flex items-center justify-between px-0.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                        Atur {MAKIMA_NAME}
                      </span>
                      <span className="rounded-full bg-white/5 px-1.5 py-0.5 font-mono text-[9px] text-[var(--text-muted)]">
                        {effectiveScalePct}%
                      </span>
                    </div>

                    {/* Clean 3-preset Character Size Selector */}
                    <div className="mb-1.5 grid grid-cols-3 gap-0.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)]/80 p-0.5">
                      {[
                        { label: "Kecil", pct: 75 },
                        { label: "Normal", pct: 100 },
                        { label: "Besar", pct: 130 },
                      ].map((preset) => {
                        const active =
                          Math.abs(effectiveScalePct - preset.pct) <= 12;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => {
                              playTick();
                              bumpMobileDockActivity();
                              setScalePercent(preset.pct);
                            }}
                            className={`rounded-lg py-1 text-[10px] font-semibold transition-colors ${
                              active
                                ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>

                    {/* Compact Utility Actions */}
                    <div className="flex flex-col gap-1">
                      <button
                        type="button"
                        onClick={handleTriggerReadScreen}
                        className="flex w-full items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)]/85 px-2.5 py-1.5 text-left text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--highlight)]"
                      >
                        <Eye className="h-3.5 w-3.5 shrink-0 text-[var(--highlight)]" aria-hidden="true" />
                        <span>Baca Layar Ini</span>
                      </button>

                      {onOpenSettings && (
                        <button
                          type="button"
                          onClick={() => {
                            playTick();
                            setMobileSettingsOpen(false);
                            setMobileControlsOpen(false);
                            onOpenSettings();
                          }}
                          className="flex w-full items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)]/85 px-2.5 py-1.5 text-left text-[11px] font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                        >
                          <Settings className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Pengaturan Lengkap</span>
                        </button>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Main Whisper-Light Compact Dock Pill */}
              <div
                className={`flex items-center justify-center whitespace-nowrap rounded-full backdrop-blur-md transition-colors ${
                  isMobile
                    ? "gap-0.5 border border-white/12 bg-[var(--surface-panel)]/70 px-1 py-0.5 shadow-lg"
                    : "gap-1 border border-[var(--border-strong)] bg-[var(--surface-panel)]/92 px-2 py-1 shadow-xl"
                }`}
              >
                {isMobile ? (
                  <>
                    <button
                      type="button"
                      data-testid="makima-call-toggle-btn"
                      onClick={() => {
                        playTick();
                        bumpMobileDockActivity();
                        setMobileSettingsOpen(false);
                        handleToggleVoiceCall();
                      }}
                      aria-label={
                        voiceCallActive
                          ? "Akhiri telepon Makima"
                          : "Telepon Makima"
                      }
                      title={voiceCallActive ? "Akhiri Telepon" : "Telepon"}
                      className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors ${
                        voiceCallActive
                          ? "bg-[var(--status-danger)] text-white"
                          : "text-[var(--status-ok)] hover:bg-white/10"
                      }`}
                    >
                      {voiceCallActive ? (
                        <PhoneOff className="h-3 w-3 shrink-0" aria-hidden="true" />
                      ) : (
                        <Phone className="h-3 w-3 shrink-0" aria-hidden="true" />
                      )}
                    </button>

                    <button
                      type="button"
                      data-testid="makima-voice-toggle-btn"
                      onClick={() => {
                        playTick();
                        bumpMobileDockActivity();
                        toggleMute();
                      }}
                      aria-label={
                        isMuted ? "Nyalakan suara Makima" : "Bisukan suara Makima"
                      }
                      title={isMuted ? "Suara Makima Bisu" : "Bisukan Suara Makima"}
                      className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors ${
                        isMuted
                          ? "text-[var(--text-muted)] hover:bg-white/10 hover:text-[var(--text-primary)]"
                          : "text-[var(--highlight)] hover:bg-white/10"
                      }`}
                    >
                      {isMuted ? (
                        <VolumeX className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Volume2 className="h-3 w-3" aria-hidden="true" />
                      )}
                    </button>

                    <button
                      type="button"
                      data-testid="makima-mobile-settings-btn"
                      onClick={() => {
                        playTick();
                        bumpMobileDockActivity();
                        setMobileSettingsOpen((prev) => !prev);
                      }}
                      aria-label="Pengaturan cepat Makima"
                      title="Atur karakter & fitur"
                      className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors ${
                        mobileSettingsOpen
                          ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                          : "text-[var(--text-secondary)] hover:bg-white/10 hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <Settings className="h-3 w-3" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      data-testid="makima-minimize-btn"
                      onClick={() => {
                        playTick();
                        setMobileSettingsOpen(false);
                        setMobileControlsOpen(false);
                        setMobileDockDimmed(false);
                        setMinimized(true);
                      }}
                      aria-label="Kecilkan Makima"
                      title="Lipat ke sudut"
                      className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-white/10 hover:text-[var(--text-primary)]"
                    >
                      <Minimize2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      data-testid="makima-chat-toggle-btn"
                      onClick={() => {
                        playTick();
                        setChatOpen(!chatOpen);
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-bg)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--accent-fg)] transition-opacity hover:opacity-90"
                    >
                      <MessageSquare className="h-2.5 w-2.5" aria-hidden="true" />
                      <span>{chatOpen ? "Tutup" : "Ngobrol"}</span>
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
                          ? "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          : "text-[var(--highlight)] hover:bg-[var(--surface-hover)]"
                      }`}
                    >
                      {isMuted ? (
                        <VolumeX className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Volume2 className="h-3 w-3" aria-hidden="true" />
                      )}
                    </button>

                    <button
                      type="button"
                      data-testid="makima-fullscreen-toggle-btn"
                      onClick={() => {
                        playTick();
                        setScalePercent(isNearFullScreen ? 100 : maxScalePct);
                      }}
                      aria-label={
                        isNearFullScreen
                          ? "Kembalikan ukuran normal Makima"
                          : "Perbesar Makima penuh layar"
                      }
                      title={
                        isNearFullScreen ? "Ukuran Normal (100%)" : "Penuh Layar"
                      }
                      className="rounded-full p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--highlight)]"
                    >
                      <Maximize2 className="h-3 w-3" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      data-testid="makima-minimize-btn"
                      onClick={() => {
                        playTick();
                        setMinimized(true);
                      }}
                      aria-label="Kecilkan Makima"
                      title="Lipat ke sudut"
                      className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                    >
                      <Minimize2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </>
                )}
              </div>

              {/* Mobile Live Voice Call Compact Status Pill (sits softly below the icon dock when call is active) */}
              {isMobile && voiceCallActive && (
                <div
                  data-testid="makima-voice-call-hud"
                  className="flex max-w-[210px] items-center gap-1.5 rounded-full border border-emerald-500/30 bg-[var(--surface-panel)]/80 px-2 py-0.5 text-[9px] shadow-md backdrop-blur-md"
                >
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      isListening
                        ? "animate-ping bg-emerald-400"
                        : isTranscribing || isThinking
                          ? "animate-pulse bg-amber-400"
                          : isSpeaking || isAudioPlaying
                            ? "animate-pulse bg-[var(--highlight)]"
                            : "bg-emerald-400"
                    }`}
                  />
                  <span className="truncate font-semibold text-emerald-200">
                    {isTranscribing
                      ? "Mengirim…"
                      : isListening
                        ? liveTranscript || `Dengar · ${formattedCallTimer}`
                        : isThinking
                          ? "Merespons…"
                          : isSpeaking || isAudioPlaying
                            ? "Berbicara…"
                            : `Tersambung · ${formattedCallTimer}`}
                  </span>
                  {isListening && (
                    <button
                      type="button"
                      onClick={() => {
                        playTick();
                        bumpMobileDockActivity();
                        handleCommitVoiceNow();
                      }}
                      className="shrink-0 rounded-full bg-emerald-500/25 px-1.5 py-0.5 text-[9px] font-bold text-emerald-200 hover:bg-emerald-500/40"
                    >
                      Kirim
                    </button>
                  )}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
