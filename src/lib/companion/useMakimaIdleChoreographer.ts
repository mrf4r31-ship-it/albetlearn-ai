"use client";

import { useEffect, useRef, useState } from "react";
import type { VisualPoseId } from "@/lib/companion/manifest";
import {
  AntiRepeatWeightedSelector,
  pickNextIdleStance,
  resolveMoodLayer,
} from "@/lib/companion/animationDirector";
import { useCompanionStore } from "@/store/useCompanionStore";

interface UseMakimaIdleChoreographerOptions {
  enabled: boolean;
  /** Min/max interval between organic idle stance transitions (ms, default 22–38s) */
  minIntervalMs?: number;
  maxIntervalMs?: number;
  /** Include think_alt in the stance pool */
  includeAlt?: boolean;
  /** User setting "Variasi Gerak Alami" (0..100); 0 disables idle rotation */
  naturalness?: number;
  reducedMotion?: boolean;
  /** Optional long-inactivity nudge callback (fires only after genuine user inactivity) */
  longIdleMs?: number;
  onLongIdle?: () => void;
  /** Pause stance rotation when chat drawer is open */
  pauseWhenChatOpen?: boolean;
}

/**
 * Shared Living Idle Choreographer powered by `animationDirector`'s weighted
 * anti-repeat selector (3-item ring buffer):
 * 1. Smoothly rotates stance (`idle ↔ idle_lip ↔ side ↔ think`, plus warm `smile`
 *    or late-night `sleepy` at 23:00–04:59) every ~22–38s when `naturalness > 0`.
 * 2. Tracks real user inactivity independently so the 68s idle check-in nudge
 *    never gets overwritten by pose cycling.
 */
export function useMakimaIdleChoreographer({
  enabled,
  minIntervalMs = 24_000,
  maxIntervalMs = 38_000,
  includeAlt = true,
  naturalness = 80,
  reducedMotion = false,
  longIdleMs = 68_000,
  onLongIdle,
  pauseWhenChatOpen = false,
}: UseMakimaIdleChoreographerOptions): VisualPoseId | null {
  const [autoIdlePose, setAutoIdlePose] = useState<VisualPoseId | null>(null);
  const lastUserActivityRef = useRef(0);
  const lastPoseCycleAtRef = useRef(0);
  const onLongIdleRef = useRef(onLongIdle);
  const selectorRef = useRef<AntiRepeatWeightedSelector<VisualPoseId> | null>(
    null
  );

  useEffect(() => {
    onLongIdleRef.current = onLongIdle;
  });

  // Track real user activity for the long-inactivity check-in nudge ONLY
  useEffect(() => {
    if (!enabled || !onLongIdle) return;
    lastUserActivityRef.current = Date.now();
    const markActive = () => {
      lastUserActivityRef.current = Date.now();
    };
    window.addEventListener("pointerdown", markActive, { passive: true });
    window.addEventListener("keydown", markActive, { passive: true });
    window.addEventListener("mousemove", markActive, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", markActive);
      window.removeEventListener("keydown", markActive);
      window.removeEventListener("mousemove", markActive);
    };
  }, [enabled, onLongIdle]);

  // Independent living stance rotation + long-inactivity check
  useEffect(() => {
    if (!enabled || reducedMotion) return;

    if (!selectorRef.current) {
      selectorRef.current = new AntiRepeatWeightedSelector<VisualPoseId>(3);
    }

    const nowInit = Date.now();
    lastPoseCycleAtRef.current = nowInit;
    if (lastUserActivityRef.current === 0) {
      lastUserActivityRef.current = nowInit;
    }

    // Higher naturalness -> slightly livelier stance pacing within [minIntervalMs, maxIntervalMs]
    const natNorm = Math.max(0, Math.min(1, naturalness / 100));
    const speedFactor = 1.25 - natNorm * 0.35; // 1.25 at low naturalness -> 0.90 at 100%
    const span = Math.max(2_000, maxIntervalMs - minIntervalMs);
    const computeNextGap = () =>
      Math.round((minIntervalMs + Math.random() * span) * speedFactor);

    let nextPoseGapMs = computeNextGap();
    let timerId = 0;

    const tick = () => {
      timerId = window.setTimeout(() => {
        const now = Date.now();
        const st = useCompanionStore.getState();
        const busy =
          (pauseWhenChatOpen && st.chatOpen) ||
          st.minimized ||
          st.isSpeaking ||
          st.isThinking ||
          st.testTalkActive ||
          st.visualPoseOverride !== null;

        if (!busy) {
          // 1. Weighted anti-repeat stance transition (`idle ↔ idle_lip ↔ side ↔ think`, warm smile, late-night sleepy)
          if (natNorm > 0.02 && now - lastPoseCycleAtRef.current >= nextPoseGapMs) {
            const moodLayer = resolveMoodLayer(
              st.visualPoseOverride ?? "idle",
              st.emotion,
              st.gesture,
              st.speechTone
            );
            const picked = pickNextIdleStance(selectorRef.current!, {
              hour: new Date().getHours(),
              moodLayer,
              includeAlt,
            });
            lastPoseCycleAtRef.current = now;
            nextPoseGapMs = computeNextGap();
            setAutoIdlePose(picked);
          }

          // 2. Genuine long-inactivity nudge (never reset by stance rotation!)
          if (
            onLongIdleRef.current &&
            now - lastUserActivityRef.current >= longIdleMs
          ) {
            lastUserActivityRef.current = now;
            onLongIdleRef.current();
          }
        }

        tick();
      }, 3_500);
    };

    tick();
    return () => window.clearTimeout(timerId);
  }, [
    enabled,
    includeAlt,
    longIdleMs,
    maxIntervalMs,
    minIntervalMs,
    naturalness,
    pauseWhenChatOpen,
    reducedMotion,
  ]);

  return reducedMotion || naturalness <= 0 ? null : autoIdlePose;
}
