"use client";

import { useEffect, useState } from "react";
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

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          setRunning(false);
          playQuestComplete();
          if (phase === "focus") {
            const store = useSettingsStore.getState();
            store.awardXp(25, `Fokus Pomodoro ${focusMinutes} Menit`);
            store.recordQuestProgress("session");
            setPhase("break");
            return 5 * 60;
          } else {
            setPhase("focus");
            return focusMinutes * 60;
          }
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, phase, focusMinutes]);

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
        title="Timer Fokus Pomodoro (25/5)"
        aria-label="Timer Fokus Pomodoro"
        className={`relative z-50 hidden md:inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] font-bold transition-colors ${
          running
            ? phase === "focus"
              ? "border-[#38BDF8]/65 bg-[var(--accent-soft)] text-[var(--highlight)]"
              : "border-[#22c55e]/60 bg-[#22c55e]/15 text-[#22c55e]"
            : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
        }`}
      >
        {phase === "break" ? (
          <Coffee className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Timer className="h-3.5 w-3.5 shrink-0" />
        )}
        <span>{formatClock(secondsLeft)}</span>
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
            className="absolute right-0 top-10 z-50 w-64 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-4 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--highlight)]">
                {phase === "focus" ? "Pomodoro Fokus" : "Jeda Istirahat"}
              </span>
              <span className="font-mono text-[10px] text-[#22c55e]">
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
