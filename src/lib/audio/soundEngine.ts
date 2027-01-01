"use client";

import { useSettingsStore } from "@/store/useSettingsStore";

/**
 * Pentatonic scale frequencies (C5, D5, E5, G5, A5, C6) for rising combo pitch.
 */
const PENTATONIC_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5] as const;

let sharedAudioCtx: AudioContext | null = null;
let sharedMasterGain: GainNode | null = null;
let unlockListenersAttached = false;
let lastTickPlayedAt = 0;
let lastTimerTickPlayedAt = 0;

function getAudioContextClass(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function createInteractiveAudioContext(): AudioContext | null {
  const Ctor = getAudioContextClass();
  if (!Ctor) return null;
  try {
    return new Ctor({ latencyHint: "interactive" });
  } catch {
    try {
      return new Ctor();
    } catch {
      return null;
    }
  }
}

function ensureMasterBus(ctx: AudioContext): GainNode {
  if (sharedMasterGain && sharedMasterGain.context === ctx) {
    return sharedMasterGain;
  }
  const master = ctx.createGain();
  master.gain.setValueAtTime(1, ctx.currentTime);

  // Transparent soft limiter prevents clipping when rapid combos/chimes overlap
  try {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-10, ctx.currentTime);
    comp.knee.setValueAtTime(12, ctx.currentTime);
    comp.ratio.setValueAtTime(6, ctx.currentTime);
    comp.attack.setValueAtTime(0.002, ctx.currentTime);
    comp.release.setValueAtTime(0.08, ctx.currentTime);
    master.connect(comp);
    comp.connect(ctx.destination);
  } catch {
    master.connect(ctx.destination);
  }

  sharedMasterGain = master;
  return master;
}

function primeSilentSample(ctx: AudioContext): void {
  try {
    const silentBuf = ctx.createBuffer(1, 1, Math.max(8000, ctx.sampleRate || 22050));
    const src = ctx.createBufferSource();
    src.buffer = silentBuf;
    src.connect(ctx.destination);
    src.start(0);
    src.onended = () => {
      try {
        src.disconnect();
      } catch {}
    };
  } catch {
    // Non-fatal
  }
}

function getOrCreateContext(): AudioContext | null {
  if (typeof window === "undefined") return null;

  try {
    if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
      sharedAudioCtx = createInteractiveAudioContext();
      sharedMasterGain = null;
    }
    if (!sharedAudioCtx) return null;
    ensureMasterBus(sharedAudioCtx);
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Registers lightweight persistent unlock listeners across pointer, touch, keyboard,
 * and tab visibility changes so Web Audio stays warm and instantly responsive even
 * on iOS Safari / Android Chrome after backgrounding or voice calls.
 */
export function ensureAudioUnlockListeners(): void {
  if (typeof window === "undefined" || unlockListenersAttached) return;
  unlockListenersAttached = true;

  const unlockIfNeeded = () => {
    try {
      const ctx = getOrCreateContext();
      if (!ctx) return;
      if (ctx.state === "running") return;
      void ctx
        .resume()
        .then(() => {
          if (ctx.state === "running") {
            primeSilentSample(ctx);
          }
        })
        .catch(() => {});
    } catch {
      // Never throw on blocked audio
    }
  };

  window.addEventListener("pointerdown", unlockIfNeeded, {
    capture: true,
    passive: true,
  });
  window.addEventListener("touchend", unlockIfNeeded, {
    capture: true,
    passive: true,
  });
  window.addEventListener("keydown", unlockIfNeeded, {
    capture: true,
    passive: true,
  });
  document.addEventListener("visibilitychange", () => {
    if (
      document.visibilityState === "visible" &&
      sharedAudioCtx &&
      sharedAudioCtx.state !== "running" &&
      sharedAudioCtx.state !== "closed"
    ) {
      void sharedAudioCtx.resume().catch(() => {});
    }
  });
}

function readAudioSettings(): { enabled: boolean; volume: number } {
  try {
    const state = useSettingsStore.getState();
    const enabled = state.appearance.soundEnabled ?? true;
    const rawVol = state.appearance.soundVolume ?? 0.4;
    const volume = Math.max(0, Math.min(1, Number.isFinite(rawVol) ? rawVol : 0.4));
    return { enabled, volume };
  } catch {
    return { enabled: false, volume: 0 };
  }
}

interface ToneStep {
  freq: number;
  endFreq?: number;
  type?: OscillatorType;
  startOffset?: number;
  duration: number;
  gain?: number;
}

function scheduleToneStepsNow(
  ctx: AudioContext,
  steps: ToneStep[],
  volume: number
): void {
  try {
    const master = ensureMasterBus(ctx);
    const now = ctx.currentTime;
    const baseGain = volume * 0.3;

    for (const step of steps) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      const t0 = now + (step.startOffset ?? 0);
      const tEnd = t0 + step.duration;
      const peak = Math.max(0.005, (step.gain ?? 0.8) * baseGain);
      // Ultra-snappy 4ms click-free attack for instant tactile feel
      const attack = Math.min(0.004, step.duration * 0.2);

      osc.type = step.type ?? "sine";
      osc.frequency.setValueAtTime(step.freq, t0);
      if (step.endFreq && step.endFreq !== step.freq) {
        osc.frequency.exponentialRampToValueAtTime(
          Math.max(40, step.endFreq),
          tEnd
        );
      }

      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(peak, t0 + attack);
      env.gain.exponentialRampToValueAtTime(0.0001, tEnd);

      osc.connect(env);
      env.connect(master);

      osc.onended = () => {
        try {
          osc.disconnect();
          env.disconnect();
        } catch {}
      };

      osc.start(t0);
      osc.stop(tEnd + 0.015);
    }
  } catch {
    // Gracefully ignore audio device errors
  }
}

function playToneSteps(steps: ToneStep[]): void {
  if (typeof window === "undefined") return;
  const { enabled, volume } = readAudioSettings();
  if (!enabled || volume <= 0.001) return;

  const ctx = getOrCreateContext();
  if (!ctx) return;

  // Fast path (99% of interactions): context already running -> zero-latency schedule!
  if (ctx.state === "running") {
    scheduleToneStepsNow(ctx, steps, volume);
    return;
  }

  // First-tap / post-background path: await resume cleanly, drop only if stale (>180ms)
  const requestedAt = performance.now();
  void ctx
    .resume()
    .then(() => {
      if (ctx.state === "running" && performance.now() - requestedAt <= 180) {
        scheduleToneStepsNow(ctx, steps, volume);
      }
    })
    .catch(() => {});
}

/** Subtle crisp tactile UI click (micro-deduped to prevent double-tap phase clash) */
export function playTick(): void {
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  if (now - lastTickPlayedAt < 24) return;
  lastTickPlayedAt = now;
  playToneSteps([
    { freq: 920, endFreq: 660, type: "sine", duration: 0.028, gain: 0.44 },
  ]);
}

/** Crisp tactile flashcard flip */
export function playFlip(): void {
  playToneSteps([
    { freq: 320, endFreq: 580, type: "triangle", duration: 0.068, gain: 0.48 },
    {
      freq: 640,
      endFreq: 760,
      type: "sine",
      startOffset: 0.026,
      duration: 0.055,
      gain: 0.28,
    },
  ]);
}

/** Rising pentatonic chime keyed to current combo (C5–D5–E5–G5–A5–C6) */
export function playCorrect(comboCount = 1): void {
  const idx = Math.max(0, Math.min(PENTATONIC_HZ.length - 1, comboCount - 1));
  const base = PENTATONIC_HZ[idx];
  const shimmer = base * 1.498; // clean fifth harmonic
  playToneSteps([
    { freq: base, type: "sine", duration: 0.13, gain: 0.72 },
    {
      freq: shimmer,
      type: "triangle",
      startOffset: 0.04,
      duration: 0.15,
      gain: 0.38,
    },
  ]);
}

/** Gentle low muted thud for incorrect answer */
export function playWrong(): void {
  playToneSteps([
    { freq: 215, endFreq: 152, type: "triangle", duration: 0.13, gain: 0.65 },
    {
      freq: 155,
      endFreq: 128,
      type: "sine",
      startOffset: 0.055,
      duration: 0.12,
      gain: 0.45,
    },
  ]);
}

/** Crystalline rising arpeggio when mastering/unlocking a Skill Tree node */
export function playNodeUnlock(): void {
  playToneSteps([
    { freq: 523.25, type: "sine", startOffset: 0, duration: 0.12, gain: 0.6 },
    { freq: 659.25, type: "sine", startOffset: 0.065, duration: 0.13, gain: 0.65 },
    { freq: 783.99, type: "sine", startOffset: 0.13, duration: 0.15, gain: 0.7 },
    {
      freq: 1046.5,
      type: "triangle",
      startOffset: 0.195,
      duration: 0.22,
      gain: 0.55,
    },
  ]);
}

/** Warm 4-note reward chime for completing Daily Quests */
export function playQuestComplete(): void {
  playToneSteps([
    { freq: 659.25, type: "sine", startOffset: 0, duration: 0.11, gain: 0.6 },
    { freq: 783.99, type: "sine", startOffset: 0.075, duration: 0.12, gain: 0.65 },
    { freq: 987.77, type: "sine", startOffset: 0.15, duration: 0.15, gain: 0.7 },
    {
      freq: 1318.5,
      type: "triangle",
      startOffset: 0.225,
      duration: 0.24,
      gain: 0.6,
    },
  ]);
}

/** Clean chord cascade for Level Up & Boss Victory */
export function playLevelUp(): void {
  playToneSteps([
    { freq: 523.25, type: "sine", startOffset: 0, duration: 0.15, gain: 0.6 },
    { freq: 659.25, type: "sine", startOffset: 0.075, duration: 0.17, gain: 0.65 },
    { freq: 783.99, type: "sine", startOffset: 0.15, duration: 0.19, gain: 0.7 },
    { freq: 1046.5, type: "sine", startOffset: 0.225, duration: 0.26, gain: 0.75 },
    {
      freq: 1318.5,
      type: "triangle",
      startOffset: 0.3,
      duration: 0.32,
      gain: 0.55,
    },
  ]);
}

/** Soft high woodblock-like timer tick */
export function playTimerTick(): void {
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  if (now - lastTimerTickPlayedAt < 60) return;
  lastTimerTickPlayedAt = now;
  playToneSteps([
    { freq: 1120, endFreq: 860, type: "sine", duration: 0.022, gain: 0.3 },
  ]);
}

/** Golden critical strike chime for Yakin Critical Hit / Boss Critical */
export function playCriticalHit(): void {
  playToneSteps([
    { freq: 587.33, endFreq: 880, type: "triangle", startOffset: 0, duration: 0.085, gain: 0.72 },
    { freq: 880, type: "sine", startOffset: 0.036, duration: 0.13, gain: 0.68 },
    { freq: 1174.66, type: "triangle", startOffset: 0.082, duration: 0.17, gain: 0.52 },
  ]);
}

/** Resonant shield crack sound for Yakin Recoil (-1 Focus Shield) */
export function playShieldRecoil(): void {
  playToneSteps([
    { freq: 240, endFreq: 110, type: "sawtooth", startOffset: 0, duration: 0.13, gain: 0.42 },
    { freq: 160, endFreq: 92, type: "triangle", startOffset: 0.045, duration: 0.15, gain: 0.5 },
  ]);
}

/** Delicate rising crystal chime as Blurting concept crystals ignite live */
export function playCrystalChime(crystalIndex = 0): void {
  const idx = Math.max(0, crystalIndex) % PENTATONIC_HZ.length;
  const freq = PENTATONIC_HZ[idx] * 1.25;
  playToneSteps([
    { freq, type: "sine", duration: 0.1, gain: 0.42 },
    { freq: freq * 1.5, type: "triangle", startOffset: 0.022, duration: 0.095, gain: 0.22 },
  ]);
}
