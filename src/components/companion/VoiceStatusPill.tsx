"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronUp, RefreshCw, Volume2, X } from "lucide-react";
import { useCompanionStore } from "@/store/useCompanionStore";
import { playTick } from "@/lib/audio/soundEngine";

interface VoiceStatusPillProps {
  /** Offset from right edge in px (used to clear Makima or Tutor sidebar cleanly) */
  rightOffsetPx?: number;
  /** Offset from bottom edge in px (clears mobile bottom nav) */
  bottomOffsetPx?: number;
  reducedMotion?: boolean;
}

/**
 * Compact, non-blocking bottom-right floating status chip for Gemini TTS cooldown / fallback.
 * Never overlaps page headers, breadcrumbs, filter tabs, or primary action buttons.
 */
export function VoiceStatusPill({
  rightOffsetPx = 16,
  bottomOffsetPx = 14,
  reducedMotion = false,
}: VoiceStatusPillProps) {
  const voiceNotice = useCompanionStore((s) => s.voiceNotice);
  const dismissVoiceNotice = useCompanionStore((s) => s.dismissVoiceNotice);
  const retryGeminiTts = useCompanionStore((s) => s.retryGeminiTts);
  const switchVoiceFromNotice = useCompanionStore((s) => s.switchVoiceFromNotice);

  const [menuOpen, setMenuOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const containerRef = useRef<HTMLDivElement>(null);

  // Live 1-second cooldown countdown while rate-limited
  useEffect(() => {
    if (!voiceNotice?.cooldownUntil) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [voiceNotice?.cooldownUntil, voiceNotice?.id]);

  // Close quick-switch menu on outside click or Escape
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
    if (voiceNotice.reason === "recovered") {
      return "Suara: Gemini TTS Aktif";
    }
    if (voiceNotice.reason === "rate_limit") {
      return remainingSec
        ? `Suara: ${activeFallbackName} (Gemini cooldown ~${remainingSec} dtk)`
        : `Suara: ${activeFallbackName} (Gemini siap dicoba)`;
    }
    if (voiceNotice.reason === "auth_error") {
      return `Suara: ${activeFallbackName} (Token Gemini perlu reset)`;
    }
    if (voiceNotice.reason === "no_key") {
      return `Suara: ${activeFallbackName} (Mode default)`;
    }
    return `Suara: ${activeFallbackName} (Gemini sementara sibuk)`;
  })();

  return (
    <AnimatePresence>
      {voiceNotice && (
        <motion.div
          ref={containerRef}
          key={voiceNotice.id}
          data-testid="makima-voice-notice"
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: 10, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.96 }}
          transition={{ duration: reducedMotion ? 0 : 0.16 }}
          style={{
            right: rightOffsetPx,
            bottom: bottomOffsetPx,
          }}
          className="no-print pointer-events-auto fixed z-40 max-w-[calc(100vw-24px)]"
        >
          {/* Upward Quick-Switch Menu (Coba Lagi | Neural | Browser) */}
          <AnimatePresence>
            {menuOpen && voiceNotice.reason !== "recovered" && (
              <motion.div
                data-testid="makima-voice-switch-menu"
                initial={{ opacity: 0, y: 6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.96 }}
                transition={{ duration: reducedMotion ? 0 : 0.14 }}
                className="mb-1.5 flex items-center justify-end gap-1 rounded-xl border border-[#1E3460] bg-[#0C1730]/96 p-1.5 shadow-xl shadow-blue-950/80 backdrop-blur-xl"
              >
                <button
                  type="button"
                  data-testid="makima-retry-gemini-btn"
                  onClick={() => {
                    playTick();
                    setMenuOpen(false);
                    void retryGeminiTts();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] px-2.5 py-1 text-[11px] font-bold text-white transition-opacity hover:opacity-90"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Coba Lagi</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playTick();
                    setMenuOpen(false);
                    switchVoiceFromNotice("neural");
                  }}
                  className="rounded-lg border border-[#38BDF8]/40 bg-[#132347] px-2.5 py-1 text-[11px] font-semibold text-[#38BDF8] transition-colors hover:border-[#38BDF8]"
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
                  className="rounded-lg border border-[#1E3460] bg-[#060D1F] px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition-colors hover:border-[#38BDF8]/50 hover:text-white"
                >
                  Browser
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Compact Single-Row Floating Status Chip */}
          <div
            className={`inline-flex max-w-full items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] shadow-lg shadow-blue-950/60 backdrop-blur-xl ${
              voiceNotice.reason === "recovered"
                ? "border-emerald-400/45 bg-[#0C1730]/95 text-emerald-100"
                : "border-[#1E3460] bg-[#0C1730]/95 text-slate-200"
            }`}
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                voiceNotice.reason === "recovered"
                  ? "bg-emerald-400"
                  : "bg-amber-400"
              }`}
            />
            <Volume2 className="h-3 w-3 shrink-0 text-[#38BDF8]" />
            <span className="truncate font-medium">{chipLabel}</span>

            {voiceNotice.reason !== "recovered" && (
              <button
                type="button"
                onClick={() => {
                  playTick();
                  setMenuOpen((prev) => !prev);
                }}
                aria-expanded={menuOpen}
                aria-label="Menu ganti sumber suara"
                className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-[#1E3460] bg-[#132347] px-2 py-0.5 text-[10px] font-bold text-[#38BDF8] transition-colors hover:border-[#38BDF8]"
              >
                <span>Ganti</span>
                <ChevronUp
                  className={`h-3 w-3 transition-transform ${
                    menuOpen ? "rotate-180" : ""
                  }`}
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
              className="shrink-0 rounded-full p-0.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
