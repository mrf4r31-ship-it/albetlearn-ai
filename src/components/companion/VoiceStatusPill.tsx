"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronUp, RefreshCw, Volume2, X } from "lucide-react";
import { useCompanionStore } from "@/store/useCompanionStore";
import { playTick } from "@/lib/audio/soundEngine";

interface VoiceStatusPillProps {
  rightOffsetPx?: number;
  bottomOffsetPx?: number;
  topOffsetPx?: number;
  reducedMotion?: boolean;
}

/**
 * Compact Obsidian Bento floating status chip for TTS fallback / cooldown.
 * Docks top-right on mobile (never overlaps bottom Pill Dock) and bottom-right on desktop.
 */
export function VoiceStatusPill({
  rightOffsetPx = 16,
  bottomOffsetPx,
  topOffsetPx,
  reducedMotion = false,
}: VoiceStatusPillProps) {
  const voiceNotice = useCompanionStore((s) => s.voiceNotice);
  const dismissVoiceNotice = useCompanionStore((s) => s.dismissVoiceNotice);
  const retryGeminiTts = useCompanionStore((s) => s.retryGeminiTts);
  const switchVoiceFromNotice = useCompanionStore((s) => s.switchVoiceFromNotice);

  const [menuOpen, setMenuOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!voiceNotice?.cooldownUntil) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [voiceNotice?.cooldownUntil, voiceNotice?.id]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const remainingSec =
    voiceNotice?.cooldownUntil && voiceNotice.cooldownUntil > nowMs
      ? Math.max(1, Math.ceil((voiceNotice.cooldownUntil - nowMs) / 1000))
      : null;

  const activeFallbackName =
    voiceNotice?.activeFallback === "browser"
      ? "Browser"
      : voiceNotice?.activeFallback === "gemini"
        ? "Gemini"
        : "Neural";

  const chipLabel = (() => {
    if (!voiceNotice) return "";
    if (voiceNotice.reason === "recovered") return "Gemini TTS Aktif";
    if (voiceNotice.reason === "rate_limit") {
      return remainingSec
        ? `${activeFallbackName} · Gemini ~${remainingSec} dtk`
        : `${activeFallbackName} · Gemini siap`;
    }
    if (voiceNotice.reason === "auth_error") {
      return `${activeFallbackName} · Reset token`;
    }
    if (voiceNotice.reason === "no_key") {
      return `${activeFallbackName} · Default`;
    }
    return `${activeFallbackName} · Cadangan aktif`;
  })();

  const isTopDocked = typeof topOffsetPx === "number";

  return (
    <AnimatePresence>
      {voiceNotice && (
        <motion.div
          ref={containerRef}
          key={voiceNotice.id}
          data-testid="makima-voice-notice"
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: isTopDocked ? -6 : 8, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: isTopDocked ? -4 : 6, scale: 0.96 }}
          transition={{ duration: reducedMotion ? 0 : 0.14 }}
          style={{
            right: rightOffsetPx,
            ...(isTopDocked
              ? { top: topOffsetPx }
              : { bottom: bottomOffsetPx ?? 14 }),
          }}
          className="no-print pointer-events-auto fixed z-40 max-w-[calc(100vw-24px)]"
        >
          {/* Compact Single-Row Obsidian Status Chip */}
          <div
            className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] shadow-xl backdrop-blur-xl ${
              voiceNotice.reason === "recovered"
                ? "border-[var(--status-ok)]/40 bg-[var(--surface-panel)]/95 text-[var(--status-ok)]"
                : "border-[var(--border-strong)] bg-[var(--surface-panel)]/95 text-[var(--text-secondary)]"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                voiceNotice.reason === "recovered"
                  ? "bg-[var(--status-ok)]"
                  : "bg-[var(--status-warn)]"
              }`}
            />
            <Volume2
              className="h-3 w-3 shrink-0 text-[var(--highlight)]"
              aria-hidden="true"
            />
            <span className="truncate font-mono text-[10px] font-medium">
              {chipLabel}
            </span>

            {voiceNotice.reason !== "recovered" && (
              <button
                type="button"
                onClick={() => {
                  playTick();
                  setMenuOpen((prev) => !prev);
                }}
                aria-expanded={menuOpen}
                aria-label="Menu ganti sumber suara"
                className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2 py-0.5 text-[10px] font-semibold text-[var(--highlight)] transition-colors hover:border-[var(--border-strong)]"
              >
                <span>Ganti</span>
                <ChevronUp
                  className={`h-3 w-3 transition-transform ${
                    menuOpen
                      ? isTopDocked
                        ? ""
                        : "rotate-180"
                      : isTopDocked
                        ? "rotate-180"
                        : ""
                  }`}
                  aria-hidden="true"
                />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                dismissVoiceNotice();
              }}
              aria-label="Tutup pemberitahuan suara"
              className="shrink-0 rounded-full p-0.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>

          {/* Quick-Switch Menu */}
          <AnimatePresence>
            {menuOpen && voiceNotice.reason !== "recovered" && (
              <motion.div
                data-testid="makima-voice-switch-menu"
                initial={{ opacity: 0, y: isTopDocked ? -4 : 6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: isTopDocked ? -2 : 4, scale: 0.96 }}
                transition={{ duration: reducedMotion ? 0 : 0.12 }}
                className={`flex items-center justify-end gap-1 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)]/98 p-1.5 shadow-xl backdrop-blur-xl ${
                  isTopDocked ? "mt-1.5" : "absolute right-0 bottom-full mb-1.5"
                }`}
              >
                <button
                  type="button"
                  data-testid="makima-retry-gemini-btn"
                  onClick={() => {
                    playTick();
                    setMenuOpen(false);
                    void retryGeminiTts();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-fg)] hover:opacity-90"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  <span>Coba Lagi</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playTick();
                    setMenuOpen(false);
                    switchVoiceFromNotice("neural");
                  }}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--highlight)] hover:border-[var(--border-strong)]"
                >
                  Neural
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playTick();
                    setMenuOpen(false);
                    switchVoiceFromNotice("browser");
                  }}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  Browser
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
