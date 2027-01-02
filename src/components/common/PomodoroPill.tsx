"use client";

import { useEffect, useRef, useState } from "react";
import { Coffee, Pause, Play, RotateCcw, Timer } from "lucide-react";
import { playQuestComplete, playTick } from "@/lib/audio/soundEngine";
import { useSettingsStore } from "@/store/useSettingsStore";

type PomodoroPhase = "focus" | "break";

const FOCUS_PRESETS = [15, 25, 50] as const;

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/**
 * Compact Pomodoro Focus Timer pill integrated into the top bar & Zen Mode.
 * Completes a focus block -> chimes gently + awards +25 XP + Daily Quest session credit.
 */
export function PomodoroPill() {
  const [openMenu, setOpenMenu] = useState(false);
  const [phase, setPhase] = useState<PomodoroPhase>("focus");
  const [focusMinutes, setFocusMinutes] = useState<15 | 25 | 50>(25);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const completedTickRef = useRef(false);

  // Allow AI Agent to start / pause / reset Pomodoro timer programmatically
  useEffect(() => {
    const onAgentPomodoro = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          command?: "start" | "pause" | "reset";
          minutes?: 15 | 25 | 50;
        }>
      ).detail;
      if (!detail?.command) return;
      playTick();
      if (
        detail.minutes === 15 ||
        detail.minutes === 25 ||
        detail.minutes === 50
      ) {
        setPhase("focus");
        setFocusMinutes(detail.minutes);
        setSecondsLeft(detail.minutes * 60);
      }
      if (detail.command === "start") {
        setRunning(true);
      } else if (detail.command === "pause") {
        setRunning(false);
      } else if (detail.command === "reset") {
        setRunning(false);
        const mins =
          detail.minutes === 15 ||
          detail.minutes === 25 ||
          detail.minutes === 50
            ? detail.minutes
            : focusMinutes;
        setPhase("focus");
        setSecondsLeft(mins * 60);
      }
    };
    window.addEventListener("albetlearn:pomodoro", onAgentPomodoro);
    return () =>
      window.removeEventListener("albetlearn:pomodoro", onAgentPomodoro);
  }, [focusMinutes]);

  useEffect(() => {
    if (!openMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openMenu]);

  useEffect(() => {
    if (!running) return;
    completedTickRef.current = false;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  useEffect(() => {
    if (!running || secondsLeft > 0 || completedTickRef.current) return;
    completedTickRef.current = true;
    playQuestComplete();
    if (phase === "focus") {
      const store = useSettingsStore.getState();
      store.awardXp(25, `Fokus Pomodoro ${focusMinutes} Menit`, 1, {
        bypassAiCooldown: true,
      });
      store.recordQuestProgress("session");
    }
    const timer = window.setTimeout(() => {
      setRunning(false);
      if (phase === "focus") {
        setPhase("break");
        setSecondsLeft(5 * 60);
      } else {
        setPhase("focus");
        setSecondsLeft(focusMinutes * 60);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [running, secondsLeft, phase, focusMinutes]);

  const handleSelectMinutes = (mins: 15 | 25 | 50) => {
    playTick();
    setRunning(false);
    setPhase("focus");
    setFocusMinutes(mins);
    setSecondsLeft(mins * 60);
  };

  const handleReset = () => {
    playTick();
    setRunning(false);
    setSecondsLeft(phase === "focus" ? focusMinutes * 60 : 5 * 60);
  };

  return (
    <div className="relative">
      <button
        type="button"
        data-testid="pomodoro-pill-btn"
        onClick={() => {
          playTick();
          setOpenMenu((prev) => !prev);
        }}
        title={`Timer Fokus (${formatClock(secondsLeft)})`}
        aria-label="Timer Fokus Pomodoro"
        className={`relative z-50 inline-flex h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl border text-xs font-medium tabular-nums transition-colors ${
          running
            ? phase === "focus"
              ? "border-[var(--accent-bg)] bg-[var(--accent-soft)] px-2.5 font-mono text-xs font-semibold text-[var(--highlight)]"
              : "border-[var(--status-ok)] bg-[var(--status-ok-soft)] px-2.5 font-mono text-xs font-semibold text-[var(--status-ok)]"
            : "w-[38px] border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
        }`}
      >
        {phase === "break" ? (
          <Coffee className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Timer className="h-3.5 w-3.5 shrink-0" />
        )}
        {running && <span>{formatClock(secondsLeft)}</span>}
      </button>

      {openMenu && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setOpenMenu(false)}
            aria-hidden="true"
          />
          <div
            data-testid="pomodoro-popover"
            className="fixed right-3 top-16 z-50 w-[min(16rem,calc(100vw-1.5rem))] rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-4 shadow-2xl space-y-3 sm:absolute sm:right-0 sm:top-11 sm:w-64"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--highlight)]">
                {phase === "focus" ? "Pomodoro Fokus" : "Jeda Istirahat"}
              </span>
              <span className="font-mono text-[10px] text-[var(--status-ok)]">
                +25 XP / siklus
              </span>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] py-3 text-center font-mono text-2xl font-black text-[var(--text-primary)]">
              {formatClock(secondsLeft)}
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {FOCUS_PRESETS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => handleSelectMinutes(mins)}
                  className={`rounded-lg border py-1 font-mono text-[11px] font-bold transition-colors ${
                    focusMinutes === mins && phase === "focus"
                      ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {mins} mnt
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  playTick();
                  setRunning((r) => !r);
                }}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-3 py-2 text-xs font-bold text-[var(--accent-fg)] hover:opacity-90"
              >
                {running ? (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    <span>Jeda</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    <span>Mulai</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleReset}
                aria-label="Reset timer Pomodoro"
                className="inline-flex items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-2 text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
