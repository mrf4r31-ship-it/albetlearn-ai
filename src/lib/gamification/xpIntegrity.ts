/**
 * Strict XP & Rank Integrity Guard
 *
 * Enforces:
 * 1. Zero XP / Zero Rank progression when AI assistance (Makima, Tutor AI,
 *    ContextualExplain, StepSolver) is used during an active question/session
 *    or within the active AI-assist cooldown window.
 * 2. Hard per-event XP cap, daily XP cap, per-entity daily deduplication,
 *    and anti-spam pacing so Rank reflects genuine solo mastery only.
 */

export type AiAssistChannel =
  | "makima_chat"
  | "tutor_sidebar"
  | "contextual_explain"
  | "step_solver"
  | "ai_explainer"
  | "agent_action";

export const MAX_SINGLE_XP_AWARD = 60;
export const MAX_DAILY_RANK_XP = 450;
export const AI_ASSIST_COOLDOWN_MS = 90_000;
export const MIN_XP_PACE_MS = 1_100;

interface AiAssistTracker {
  lastAssistAt: number;
  lastChannel: AiAssistChannel | null;
  epoch: number;
}

const tracker: AiAssistTracker = {
  lastAssistAt: 0,
  lastChannel: null,
  epoch: 0,
};

/**
 * Call whenever the user consults any AI helper (Makima, Tutor Sidebar,
 * ContextualExplain, Step Solver, or Instant Explainer). Any active quiz,
 * flashcard, CBT, blurting, or Feynman attempt started before this moment
 * is immediately tainted -> 0 XP & no Rank progress.
 */
export function markAiAssistanceUsed(channel: AiAssistChannel): void {
  tracker.lastAssistAt = Date.now();
  tracker.lastChannel = channel;
  tracker.epoch += 1;
}

export function getAiAssistSnapshot(): Readonly<AiAssistTracker> {
  return { ...tracker };
}

/**
 * Returns true if the user consulted any AI helper at or after `startedAtMs`,
 * or within a brief grace window just before starting (prevents copy-paste right before clicking).
 */
export function wasAiAssistedSince(
  startedAtMs: number,
  preStartGraceMs = 15_000
): boolean {
  if (!tracker.lastAssistAt || !startedAtMs) return false;
  return tracker.lastAssistAt >= startedAtMs - preStartGraceMs;
}

/**
 * Returns true if AI assistance was used recently (within AI_ASSIST_COOLDOWN_MS).
 */
export function isUnderAiAssistCooldown(nowMs = Date.now()): boolean {
  if (!tracker.lastAssistAt) return false;
  return nowMs - tracker.lastAssistAt < AI_ASSIST_COOLDOWN_MS;
}

/**
 * Deterministic lightweight integrity seal for persisted XP so casual localStorage
 * tampering cannot jump straight to Mythic Rank.
 */
export function computeXpIntegritySeal(xp: number, dailyEarned: number): string {
  const safeXp = Math.max(0, Math.floor(Number(xp) || 0));
  const safeDaily = Math.max(0, Math.floor(Number(dailyEarned) || 0));
  let h = 2166136261 >>> 0;
  const payload = `albetlearn:strict-rank-v1:${safeXp}:${safeDaily}`;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return `v1_${h.toString(36)}`;
}
