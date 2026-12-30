"use client";

import { useSettingsStore } from "@/store/useSettingsStore";

/**
 * Pentatonic scale frequencies (C5, D5, E5, G5, A5, C6) for rising combo pitch.
 */
const PENTATONIC_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5] as const;

let sharedAudioCtx: AudioContext | null = null;
let unlockListenersAttached = false;

function getAudioContextClass(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function getOrCreateContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = getAudioContextClass();
  if (!Ctor) return null;

  try {
    if (!sharedAudioCtx) {
      sharedAudioCtx = new Ctor();
    }
    if (sharedAudioCtx.state === "suspended") {
      void sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Registers one-time global pointer/key unlock listeners safely in the browser
 * so Web Audio API unlocks automatically on the user's first interaction.
 */
export function ensureAudioUnlockListeners(): void {
  if (typeof window === "undefined" || unlockListenersAttached) return;
  unlockListenersAttached = true;

  const unlock = () => {
    try {
      const ctx = getOrCreateContext();
      if (ctx && ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }
    } catch {
      // Never throw on blocked audio
    }
  };

  window.addEventListener("pointerdown", unlock, { once: true, passive: true });
  window.addEventListener("keydown", unlock, { once: true, passive: true });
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

function playToneSteps(steps: ToneStep[]): void {
  if (typeof window === "undefined") return;
  const { enabled, volume } = readAudioSettings();
  if (!enabled || volume <= 0.001) return;

  const ctx = getOrCreateContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(volume * 0.28, now);
    masterGain.connect(ctx.destination);

    for (const step of steps) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      const t0 = now + (step.startOffset ?? 0);
      const tEnd = t0 + step.duration;
      const peak = Math.max(0.01, step.gain ?? 0.8);

      osc.type = step.type ?? "sine";
      osc.frequency.setValueAtTime(step.freq, t0);
      if (step.endFreq && step.endFreq !== step.freq) {
        osc.frequency.exponentialRampToValueAtTime(
          Math.max(40, step.endFreq),
          tEnd
        );
      }

      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(peak, t0 + Math.min(0.012, step.duration * 0.25));
      env.gain.exponentialRampToValueAtTime(0.0001, tEnd);

      osc.connect(env);
      env.connect(masterGain);

      osc.start(t0);
      osc.stop(tEnd + 0.02);
    }
  } catch {
    // Gracefully ignore autoplay / audio device errors
  }
}

/** Subtle tactile UI click */
export function playTick(): void {
  playToneSteps([
    { freq: 880, endFreq: 640, type: "sine", duration: 0.032, gain: 0.42 },
  ]);
}

/** Crisp tactile flashcard flip */
export function playFlip(): void {
  playToneSteps([
    { freq: 310, endFreq: 560, type: "triangle", duration: 0.075, gain: 0.48 },
    {
      freq: 620,
      endFreq: 740,
      type: "sine",
      startOffset: 0.03,
      duration: 0.06,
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
    { freq: base, type: "sine", duration: 0.14, gain: 0.72 },
    {
      freq: shimmer,
      type: "triangle",
      startOffset: 0.045,
      duration: 0.16,
      gain: 0.38,
    },
  ]);
}

/** Gentle low muted thud for incorrect answer */
export function playWrong(): void {
  playToneSteps([
    { freq: 215, endFreq: 152, type: "triangle", duration: 0.14, gain: 0.65 },
    {
      freq: 155,
      endFreq: 128,
      type: "sine",
      startOffset: 0.06,
      duration: 0.13,
      gain: 0.45,
    },
  ]);
}

/** Crystalline rising arpeggio when mastering/unlocking a Skill Tree node */
export function playNodeUnlock(): void {
  playToneSteps([
    { freq: 523.25, type: "sine", startOffset: 0, duration: 0.13, gain: 0.6 },
    { freq: 659.25, type: "sine", startOffset: 0.07, duration: 0.14, gain: 0.65 },
    { freq: 783.99, type: "sine", startOffset: 0.14, duration: 0.16, gain: 0.7 },
    {
      freq: 1046.5,
      type: "triangle",
      startOffset: 0.21,
      duration: 0.24,
      gain: 0.55,
    },
  ]);
}

/** Warm 4-note reward chime for completing Daily Quests */
export function playQuestComplete(): void {
  playToneSteps([
    { freq: 659.25, type: "sine", startOffset: 0, duration: 0.12, gain: 0.6 },
    { freq: 783.99, type: "sine", startOffset: 0.08, duration: 0.13, gain: 0.65 },
    { freq: 987.77, type: "sine", startOffset: 0.16, duration: 0.16, gain: 0.7 },
    {
      freq: 1318.5,
      type: "triangle",
      startOffset: 0.24,
      duration: 0.26,
      gain: 0.6,
    },
  ]);
}

/** Clean chord cascade for Level Up & Boss Victory */
export function playLevelUp(): void {
  playToneSteps([
    { freq: 523.25, type: "sine", startOffset: 0, duration: 0.16, gain: 0.6 },
    { freq: 659.25, type: "sine", startOffset: 0.08, duration: 0.18, gain: 0.65 },
    { freq: 783.99, type: "sine", startOffset: 0.16, duration: 0.2, gain: 0.7 },
    { freq: 1046.5, type: "sine", startOffset: 0.24, duration: 0.28, gain: 0.75 },
    {
      freq: 1318.5,
      type: "triangle",
      startOffset: 0.32,
      duration: 0.34,
      gain: 0.55,
    },
  ]);
}

/** Soft high woodblock-like timer tick */
export function playTimerTick(): void {
  playToneSteps([
    { freq: 1120, endFreq: 860, type: "sine", duration: 0.025, gain: 0.3 },
  ]);
}

/** Golden critical strike chime for Yakin Critical Hit / Boss Critical */
export function playCriticalHit(): void {
  playToneSteps([
    { freq: 587.33, endFreq: 880, type: "triangle", startOffset: 0, duration: 0.09, gain: 0.72 },
    { freq: 880, type: "sine", startOffset: 0.04, duration: 0.14, gain: 0.68 },
    { freq: 1174.66, type: "triangle", startOffset: 0.09, duration: 0.18, gain: 0.52 },
  ]);
}

/** Resonant shield crack sound for Yakin Recoil (-1 Focus Shield) */
export function playShieldRecoil(): void {
  playToneSteps([
    { freq: 240, endFreq: 110, type: "sawtooth", startOffset: 0, duration: 0.14, gain: 0.42 },
    { freq: 160, endFreq: 92, type: "triangle", startOffset: 0.05, duration: 0.16, gain: 0.5 },
  ]);
}

/** Delicate rising crystal chime as Blurting concept crystals ignite live */
export function playCrystalChime(crystalIndex = 0): void {
  const idx = Math.max(0, crystalIndex) % PENTATONIC_HZ.length;
  const freq = PENTATONIC_HZ[idx] * 1.25;
  playToneSteps([
    { freq, type: "sine", duration: 0.11, gain: 0.42 },
    { freq: freq * 1.5, type: "triangle", startOffset: 0.025, duration: 0.1, gain: 0.22 },
  ]);
}
