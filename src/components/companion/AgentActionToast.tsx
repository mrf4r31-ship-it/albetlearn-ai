"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  X,
  Zap,
} from "lucide-react";
import { useCompanionStore } from "@/store/useCompanionStore";
import {
  AGENT_NAV_LABELS,
  executeAgentAction,
} from "@/lib/companion/agentActions";
import { playTick } from "@/lib/audio/soundEngine";

interface AgentActionToastProps {
  reducedMotion?: boolean;
}

/**
 * Floating real-time execution HUD for Makima AI Agent.
 * Displays live step-by-step status as Makima navigates pages, operates screen controls,
 * adjusts settings, starts Pomodoro, or creates study items automatically for the user.
 */
export function AgentActionToast({
  reducedMotion = false,
}: AgentActionToastProps) {
  const liveAgentActivity = useCompanionStore((s) => s.liveAgentActivity);
  const dismissLiveAgentActivity = useCompanionStore(
    (s) => s.dismissLiveAgentActivity
  );

  const visible = liveAgentActivity.length > 0;
  const anyRunning = liveAgentActivity.some((a) => a.status === "running");

  return (
    <div
      className="no-print pointer-events-none fixed inset-x-0 top-16 z-50 flex justify-center px-3"
      aria-live="polite"
      data-testid="makima-agent-live-hud"
    >
      <AnimatePresence>
        {visible && (
          <motion.div
            key="makima-agent-hud-card"
            initial={{ opacity: 0, y: -14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: reducedMotion ? 0 : 0.18 }}
            className="pointer-events-auto w-full max-w-md rounded-2xl border border-[var(--highlight)]/45 bg-[#0C1730]/96 p-2.5 shadow-2xl shadow-blue-950/80 backdrop-blur-xl"
          >
            <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-1.5">
                <span className="relative flex h-2 w-2">
                  {anyRunning && (
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--highlight)] opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex h-2 w-2 rounded-full ${
                      anyRunning ? "bg-[var(--highlight)]" : "bg-emerald-400"
                    }`}
                  />
                </span>
                <Zap className="h-3.5 w-3.5 text-[var(--highlight)]" />
                <span className="font-mono text-[10px] font-extrabold uppercase tracking-wider text-[var(--highlight)]">
                  {anyRunning
                    ? "Makima Agent · Mengakses Fitur Real-Time"
                    : "Makima Agent · Aksi Selesai"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  playTick();
                  dismissLiveAgentActivity();
                }}
                aria-label="Tutup status aksi agent"
                className="rounded-lg p-0.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="space-y-1.5">
              {liveAgentActivity.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-start justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-xs ${
                    item.status === "running"
                      ? "border-[var(--highlight)]/35 bg-[var(--surface-elevated)] text-sky-100"
                      : item.status === "done"
                      ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-100"
                      : "border-rose-500/35 bg-rose-500/10 text-rose-100"
                  }`}
                >
                  <div className="flex min-w-0 items-start gap-2">
                    {item.status === "running" ? (
                      <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin text-[var(--highlight)]" />
                    ) : item.status === "done" ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : (
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-bold leading-snug">
                        {item.label}
                      </p>
                      {item.detail && (
                        <p className="truncate text-[11px] opacity-80">
                          {item.detail}
                        </p>
                      )}
                    </div>
                  </div>

                  {item.status === "done" && item.followUpTarget && (
                    <button
                      type="button"
                      onClick={() => {
                        playTick();
                        void executeAgentAction({
                          type: "navigate",
                          target: item.followUpTarget!,
                        });
                      }}
                      className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-[var(--highlight)]/40 bg-[#0C1730] px-2 py-0.5 text-[10px] font-bold text-[var(--highlight)] transition-colors hover:bg-[var(--surface-elevated)]"
                    >
                      <span>{AGENT_NAV_LABELS[item.followUpTarget]}</span>
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
