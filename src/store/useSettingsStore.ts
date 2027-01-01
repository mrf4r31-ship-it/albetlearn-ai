"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeBrowserStorage } from "@/lib/storage/safeStorage";
import type {
  ContentDepth,
  ContentLanguage,
  LearningModeId,
  QuizDifficultySetting,
  QuizFocusSetting,
} from "@/lib/db/dexie";
import {
  getPlayerRankProgress,
  type RankTierId,
} from "@/lib/gamification/ranks";

export type PresetId =
  | "mastery_penuh"
  | "kebut_ujian"
  | "fokus_konsep_esai"
  | "hafalan_kilat"
  | "kustom";

export type QuizFormatSetting =
  | "pilihan_ganda"
  | "benar_salah"
  | "esai"
  | "studi_kasus"
  | "campuran";
export type TutorStyle = "socratic" | "langsung" | "analogi";
export type QuizOrder = "interleaved" | "berurutan";
export type FeedbackTiming = "instan" | "akhir_sesi";
export type FeynmanVoiceLang = "id-ID" | "en-US";
export type RubricStrictness = "longgar" | "standar" | "ketat";
export type ThemeMode = "obsidian" | "dark" | "light" | "system" | "amoled";
export type TextSize = "sm" | "md" | "lg";
export type DailyGoalMinutes = 5 | 15 | 30;

export interface LearningModesSettings {
  graph: boolean;
  recall: boolean;
  quiz: boolean;
  feynman: boolean;
  cram: boolean;
}

export interface ExtractionSettings {
  depth: ContentDepth;
  language: ContentLanguage;
  quizFormat: QuizFormatSetting;
  tutorStyle: TutorStyle;
  targetNodeCount: number;
  targetCardCount: number;
}

export interface CognitiveSettings {
  masteryGating: boolean;
  fireEnabled: boolean;
  fireCreditWeight: number;
  confidenceCalibration: boolean;
  misconceptionLoop: boolean;
  bktThreshold: number;
  fsrsTargetRetention: number;
}

export type { QuizDifficultySetting, QuizFocusSetting };

export interface SessionSettings {
  quizOrder: QuizOrder;
  feedbackTiming: FeedbackTiming;
  questionTimerSeconds: number;
  quizQuestionCount: number;
  quizDifficulty: QuizDifficultySetting;
  quizFocus: QuizFocusSetting;
  feynmanVoiceEnabled: boolean;
  feynmanVoiceLang: FeynmanVoiceLang;
  rubricStrictness: RubricStrictness;
  drillDurationMinutes: number;
}

export interface AppearanceSettings {
  theme: ThemeMode;
  textSize: TextSize;
  dailyGoalMinutes: DailyGoalMinutes;
  zenMode: boolean;
  reducedMotion: boolean;
  soundEnabled: boolean;
  soundVolume: number;
}

export interface DailyQuestsState {
  dateKey: string;
  cardsReviewed: number;
  quizAnswered: number;
  focusSessions: number;
  rewardClaimed: boolean;
}

export interface GamificationState {
  xp: number;
  level: number;
  streakDays: number;
  lastStudyDate: string | null;
  streakFreezes: number;
  earnedBadges: string[];
  dailyQuests: DailyQuestsState;
  blitzBestScores?: Record<string, number>;
  blitzDailyXpRuns?: { dateKey: string; count: number };
}

export interface XpRewardEvent {
  id: number;
  amount: number;
  reason: string;
  leveledUp?: boolean;
  questReward?: boolean;
  rankedUpTo?: {
    fullLabel: string;
    tierId: RankTierId;
    division: string | null;
    mythicStars: number;
  };
}

export interface SettingsConfig {
  learningModes: LearningModesSettings;
  extraction: ExtractionSettings;
  cognitive: CognitiveSettings;
  session: SessionSettings;
  appearance: AppearanceSettings;
}

export const DAILY_QUEST_TARGETS = {
  cardsReviewed: 5,
  quizAnswered: 5,
  focusSessions: 1,
} as const;

export const MAX_STREAK_FREEZES = 2;

export function getComboMultiplier(combo: number): 1 | 2 | 3 | 4 {
  if (combo >= 8) return 4;
  if (combo >= 5) return 3;
  if (combo >= 2) return 2;
  return 1;
}

function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getDateOffsetKey(daysBack: number, date: Date = new Date()): string {
  const prev = new Date(date.getTime() - daysBack * 24 * 60 * 60 * 1000);
  return getLocalDateKey(prev);
}

export function createFreshDailyQuests(dateKey: string): DailyQuestsState {
  return {
    dateKey,
    cardsReviewed: 0,
    quizAnswered: 0,
    focusSessions: 0,
    rewardClaimed: false,
  };
}

export const DEFAULT_GAMIFICATION: GamificationState = {
  xp: 0,
  level: 1,
  streakDays: 0,
  lastStudyDate: null,
  streakFreezes: 1,
  earnedBadges: [],
  dailyQuests: createFreshDailyQuests(""),
  blitzBestScores: {},
};

export function computeLevelFromXp(xp: number): number {
  return Math.max(1, Math.floor(Math.max(0, xp) / 100) + 1);
}

export interface PresetDefinition {
  id: PresetId;
  label: string;
  shortDesc: string;
  config?: Omit<SettingsConfig, "appearance">;
}

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: "obsidian",
  textSize: "md",
  dailyGoalMinutes: 15,
  zenMode: false,
  reducedMotion: false,
  soundEnabled: true,
  soundVolume: 0.4,
};

export const PRESET_DEFINITIONS: Record<PresetId, PresetDefinition> = {
  mastery_penuh: {
    id: "mastery_penuh",
    label: "Mastery Penuh",
    shortDesc: "5 mode aktif, FIRe penuh, Mastery Gating & retensi FSRS 90%.",
    config: {
      learningModes: {
        graph: true,
        recall: true,
        quiz: true,
        feynman: true,
        cram: true,
      },
      extraction: {
        depth: "mendalam",
        language: "id",
        quizFormat: "campuran",
        tutorStyle: "socratic",
        targetNodeCount: 14,
        targetCardCount: 24,
      },
      cognitive: {
        masteryGating: true,
        fireEnabled: true,
        fireCreditWeight: 35,
        confidenceCalibration: true,
        misconceptionLoop: true,
        bktThreshold: 0.85,
        fsrsTargetRetention: 0.9,
      },
      session: {
        quizOrder: "interleaved",
        feedbackTiming: "instan",
        questionTimerSeconds: 60,
        quizQuestionCount: 10,
        quizDifficulty: "medium",
        quizFocus: "all",
        feynmanVoiceEnabled: true,
        feynmanVoiceLang: "id-ID",
        rubricStrictness: "standar",
        drillDurationMinutes: 10,
      },
    },
  },
  kebut_ujian: {
    id: "kebut_ujian",
    label: "Kebut Ujian (H-1)",
    shortDesc: "Fokus Recall, Kuis cepat & Cram H-1 tanpa hambatan gating.",
    config: {
      learningModes: {
        graph: false,
        recall: true,
        quiz: true,
        feynman: false,
        cram: true,
      },
      extraction: {
        depth: "ringkas",
        language: "id",
        quizFormat: "pilihan_ganda",
        tutorStyle: "langsung",
        targetNodeCount: 8,
        targetCardCount: 30,
      },
      cognitive: {
        masteryGating: false,
        fireEnabled: true,
        fireCreditWeight: 20,
        confidenceCalibration: true,
        misconceptionLoop: true,
        bktThreshold: 0.7,
        fsrsTargetRetention: 0.85,
      },
      session: {
        quizOrder: "interleaved",
        feedbackTiming: "instan",
        questionTimerSeconds: 30,
        quizQuestionCount: 15,
        quizDifficulty: "adaptive",
        quizFocus: "weak",
        feynmanVoiceEnabled: false,
        feynmanVoiceLang: "id-ID",
        rubricStrictness: "longgar",
        drillDurationMinutes: 15,
      },
    },
  },
  fokus_konsep_esai: {
    id: "fokus_konsep_esai",
    label: "Fokus Konsep & Esai",
    shortDesc: "Graf konsep, kuis esai mendalam, dan Feynman rubrik ketat.",
    config: {
      learningModes: {
        graph: true,
        recall: false,
        quiz: true,
        feynman: true,
        cram: false,
      },
      extraction: {
        depth: "mendalam",
        language: "id",
        quizFormat: "esai",
        tutorStyle: "socratic",
        targetNodeCount: 16,
        targetCardCount: 12,
      },
      cognitive: {
        masteryGating: true,
        fireEnabled: true,
        fireCreditWeight: 45,
        confidenceCalibration: true,
        misconceptionLoop: true,
        bktThreshold: 0.88,
        fsrsTargetRetention: 0.92,
      },
      session: {
        quizOrder: "berurutan",
        feedbackTiming: "akhir_sesi",
        questionTimerSeconds: 0,
        quizQuestionCount: 8,
        quizDifficulty: "hard",
        quizFocus: "all",
        feynmanVoiceEnabled: true,
        feynmanVoiceLang: "id-ID",
        rubricStrictness: "ketat",
        drillDurationMinutes: 8,
      },
    },
  },
  hafalan_kilat: {
    id: "hafalan_kilat",
    label: "Hafalan Kilat",
    shortDesc: "Active Recall FSRS + Fast-Recall Cram berulang cepat.",
    config: {
      learningModes: {
        graph: false,
        recall: true,
        quiz: false,
        feynman: false,
        cram: true,
      },
      extraction: {
        depth: "ringkas",
        language: "id",
        quizFormat: "pilihan_ganda",
        tutorStyle: "analogi",
        targetNodeCount: 8,
        targetCardCount: 36,
      },
      cognitive: {
        masteryGating: false,
        fireEnabled: false,
        fireCreditWeight: 25,
        confidenceCalibration: false,
        misconceptionLoop: true,
        bktThreshold: 0.75,
        fsrsTargetRetention: 0.93,
      },
      session: {
        quizOrder: "interleaved",
        feedbackTiming: "instan",
        questionTimerSeconds: 20,
        quizQuestionCount: 10,
        quizDifficulty: "easy",
        quizFocus: "all",
        feynmanVoiceEnabled: false,
        feynmanVoiceLang: "id-ID",
        rubricStrictness: "longgar",
        drillDurationMinutes: 12,
      },
    },
  },
  kustom: {
    id: "kustom",
    label: "Kustom",
    shortDesc: "Konfigurasi bebas yang disesuaikan langsung oleh pengguna.",
  },
};

const INITIAL_CONFIG: SettingsConfig = {
  ...PRESET_DEFINITIONS.mastery_penuh.config!,
  appearance: { ...DEFAULT_APPEARANCE },
};

export interface SettingsStoreState extends SettingsConfig {
  activePreset: PresetId;
  gamification: GamificationState;
  lastXpEvent: XpRewardEvent | null;
  hasHydrated: boolean;

  applyPreset: (presetId: PresetId) => void;
  toggleLearningMode: (mode: LearningModeId) => void;
  setLearningModes: (patch: Partial<LearningModesSettings>) => void;
  updateExtraction: (patch: Partial<ExtractionSettings>) => void;
  updateCognitive: (patch: Partial<CognitiveSettings>) => void;
  updateSession: (patch: Partial<SessionSettings>) => void;
  updateAppearance: (patch: Partial<AppearanceSettings>) => void;
  awardXp: (amount: number, reason: string, multiplier?: number) => {
    awardedAmount: number;
    leveledUp: boolean;
  };
  recordQuestProgress: (
    kind: "card" | "quiz" | "session",
    delta?: number
  ) => { allCompletedJustNow: boolean };
  unlockBadge: (badgeId: string) => void;
  recordBlitzScore: (
    moduleId: string,
    score: number
  ) => { isNewBest: boolean; bestScore: number };
  consumeBlitzXpAllowance: () => { xpAllowed: boolean; runsUsedToday: number };
  clearLastXpEvent: () => void;
  resetDefaults: () => void;
  setHasHydrated: (hydrated: boolean) => void;
}

export const SETTINGS_STORAGE_KEY = "albetlearn-settings-v1";

export const useSettingsStore = create<SettingsStoreState>()(
  persist(
    (set) => ({
      activePreset: "mastery_penuh",
      gamification: { ...DEFAULT_GAMIFICATION },
      lastXpEvent: null,
      hasHydrated: false,
      ...INITIAL_CONFIG,

      applyPreset: (presetId) => {
        if (presetId === "kustom") {
          set({ activePreset: "kustom" });
          return;
        }
        const preset = PRESET_DEFINITIONS[presetId];
        if (!preset.config) return;
        set((state) => ({
          activePreset: presetId,
          learningModes: { ...preset.config!.learningModes },
          extraction: { ...preset.config!.extraction },
          cognitive: { ...preset.config!.cognitive },
          session: { ...preset.config!.session },
          appearance: state.appearance,
        }));
      },

      toggleLearningMode: (mode) =>
        set((state) => ({
          activePreset: "kustom",
          learningModes: {
            ...state.learningModes,
            [mode]: !state.learningModes[mode],
          },
        })),

      setLearningModes: (patch) =>
        set((state) => ({
          activePreset: "kustom",
          learningModes: { ...state.learningModes, ...patch },
        })),

      updateExtraction: (patch) =>
        set((state) => ({
          activePreset: "kustom",
          extraction: { ...state.extraction, ...patch },
        })),

      updateCognitive: (patch) =>
        set((state) => ({
          activePreset: "kustom",
          cognitive: { ...state.cognitive, ...patch },
        })),

      updateSession: (patch) =>
        set((state) => ({
          activePreset: "kustom",
          session: { ...state.session, ...patch },
        })),

      updateAppearance: (patch) =>
        set((state) => ({
          appearance: { ...state.appearance, ...patch },
        })),

      awardXp: (amount, reason, multiplier = 1) => {
        let outcome = { awardedAmount: 0, leveledUp: false };
        set((state) => {
          const safeMult = Math.max(1, Math.min(4, Math.round(multiplier)));
          const safeAmount = Math.max(1, Math.round(amount * safeMult));
          const now = new Date();
          const today = getLocalDateKey(now);
          const yesterday = getDateOffsetKey(1, now);
          const twoDaysAgo = getDateOffsetKey(2, now);
          const prevDate = state.gamification.lastStudyDate;

          let nextStreak = state.gamification.streakDays;
          let nextFreezes = Math.max(
            0,
            Math.min(MAX_STREAK_FREEZES, state.gamification.streakFreezes ?? 1)
          );

          if (!prevDate) {
            nextStreak = 1;
          } else if (prevDate === today) {
            nextStreak = Math.max(1, state.gamification.streakDays);
          } else if (prevDate === yesterday) {
            nextStreak = Math.max(1, state.gamification.streakDays) + 1;
          } else if (prevDate === twoDaysAgo && nextFreezes > 0) {
            // Auto-consume 1 Streak Freeze to preserve streak across a 1-day gap
            nextFreezes -= 1;
            nextStreak = Math.max(1, state.gamification.streakDays) + 1;
          } else {
            nextStreak = 1;
          }

          const prevLevel = state.gamification.level;
          const prevRank = getPlayerRankProgress(state.gamification.xp);
          const nextXp = Math.max(0, state.gamification.xp) + safeAmount;
          const nextLevel = computeLevelFromXp(nextXp);
          const nextRank = getPlayerRankProgress(nextXp);
          const leveledUp = nextLevel > prevLevel;
          const rankedUpTo =
            nextRank.rankIndex > prevRank.rankIndex
              ? {
                  fullLabel: nextRank.fullLabel,
                  tierId: nextRank.tier.id,
                  division: nextRank.division,
                  mythicStars: nextRank.mythicStars,
                }
              : undefined;

          outcome = { awardedAmount: safeAmount, leveledUp };

          const activeQuests =
            state.gamification.dailyQuests?.dateKey === today
              ? state.gamification.dailyQuests
              : createFreshDailyQuests(today);

          const nextBadges = Array.from(
            new Set([
              ...(state.gamification.earnedBadges ?? []),
              ...(safeMult >= 4 ? ["combo-4x"] : []),
            ])
          );

          return {
            gamification: {
              ...state.gamification,
              xp: nextXp,
              level: nextLevel,
              streakDays: nextStreak,
              lastStudyDate: today,
              streakFreezes: nextFreezes,
              earnedBadges: nextBadges,
              dailyQuests: activeQuests,
            },
            lastXpEvent: {
              id: now.getTime() + Math.floor(Math.random() * 1000),
              amount: safeAmount,
              reason:
                safeMult > 1 ? `${reason} (${safeMult}× Combo)` : reason,
              leveledUp,
              rankedUpTo,
            },
          };
        });
        return outcome;
      },

      recordQuestProgress: (kind, delta = 1) => {
        let allCompletedJustNow = false;
        set((state) => {
          const now = new Date();
          const today = getLocalDateKey(now);
          const baseQuests =
            state.gamification.dailyQuests?.dateKey === today
              ? state.gamification.dailyQuests
              : createFreshDailyQuests(today);

          const nextQuests: DailyQuestsState = {
            ...baseQuests,
            cardsReviewed:
              kind === "card"
                ? baseQuests.cardsReviewed + delta
                : baseQuests.cardsReviewed,
            quizAnswered:
              kind === "quiz"
                ? baseQuests.quizAnswered + delta
                : baseQuests.quizAnswered,
            focusSessions:
              kind === "session"
                ? baseQuests.focusSessions + delta
                : baseQuests.focusSessions,
          };

          const allDone =
            nextQuests.cardsReviewed >= DAILY_QUEST_TARGETS.cardsReviewed &&
            nextQuests.quizAnswered >= DAILY_QUEST_TARGETS.quizAnswered &&
            nextQuests.focusSessions >= DAILY_QUEST_TARGETS.focusSessions;

          if (allDone && !nextQuests.rewardClaimed) {
            allCompletedJustNow = true;
            nextQuests.rewardClaimed = true;
            const bonusXp = 50;
            const prevRank = getPlayerRankProgress(state.gamification.xp);
            const nextXp = Math.max(0, state.gamification.xp) + bonusXp;
            const nextLevel = computeLevelFromXp(nextXp);
            const nextRank = getPlayerRankProgress(nextXp);
            const rankedUpTo =
              nextRank.rankIndex > prevRank.rankIndex
                ? {
                    fullLabel: nextRank.fullLabel,
                    tierId: nextRank.tier.id,
                    division: nextRank.division,
                    mythicStars: nextRank.mythicStars,
                  }
                : undefined;
            const nextFreezes = Math.min(
              MAX_STREAK_FREEZES,
              (state.gamification.streakFreezes ?? 0) + 1
            );
            const nextBadges = Array.from(
              new Set([
                ...(state.gamification.earnedBadges ?? []),
                "quest-master",
              ])
            );

            return {
              gamification: {
                ...state.gamification,
                xp: nextXp,
                level: nextLevel,
                streakFreezes: nextFreezes,
                earnedBadges: nextBadges,
                dailyQuests: nextQuests,
              },
              lastXpEvent: {
                id: now.getTime() + Math.floor(Math.random() * 1000) + 7,
                amount: bonusXp,
                reason: "Daily Quests 3/3 (+1 Streak Freeze)",
                leveledUp:
                  nextLevel > state.gamification.level ||
                  Boolean(state.lastXpEvent?.leveledUp),
                questReward: true,
                rankedUpTo: rankedUpTo ?? state.lastXpEvent?.rankedUpTo,
              },
            };
          }

          return {
            gamification: {
              ...state.gamification,
              dailyQuests: nextQuests,
            },
          };
        });
        return { allCompletedJustNow };
      },

      unlockBadge: (badgeId) =>
        set((state) => {
          const existing = state.gamification.earnedBadges ?? [];
          if (existing.includes(badgeId)) return state;
          return {
            gamification: {
              ...state.gamification,
              earnedBadges: [...existing, badgeId],
            },
          };
        }),

      recordBlitzScore: (moduleId, score) => {
        let isNewBest = false;
        let bestScore = Math.max(0, Math.round(score));
        set((state) => {
          const prevMap = state.gamification.blitzBestScores ?? {};
          const prevBest = prevMap[moduleId] ?? 0;
          if (bestScore > prevBest) {
            isNewBest = true;
            return {
              gamification: {
                ...state.gamification,
                blitzBestScores: {
                  ...prevMap,
                  [moduleId]: bestScore,
                },
              },
            };
          }
          bestScore = prevBest;
          return state;
        });
        return { isNewBest, bestScore };
      },

      consumeBlitzXpAllowance: () => {
        const MAX_DAILY_BLITZ_XP_RUNS = 3;
        let xpAllowed = true;
        let runsUsedToday = 1;
        set((state) => {
          const today = getLocalDateKey(new Date());
          const prev = state.gamification.blitzDailyXpRuns;
          const prevCount = prev?.dateKey === today ? prev.count : 0;
          if (prevCount >= MAX_DAILY_BLITZ_XP_RUNS) {
            xpAllowed = false;
            runsUsedToday = prevCount;
            return state;
          }
          runsUsedToday = prevCount + 1;
          xpAllowed = true;
          return {
            gamification: {
              ...state.gamification,
              blitzDailyXpRuns: { dateKey: today, count: runsUsedToday },
            },
          };
        });
        return { xpAllowed, runsUsedToday };
      },

      clearLastXpEvent: () => set({ lastXpEvent: null }),

      resetDefaults: () =>
        set({
          activePreset: "mastery_penuh",
          learningModes: { ...PRESET_DEFINITIONS.mastery_penuh.config!.learningModes },
          extraction: { ...PRESET_DEFINITIONS.mastery_penuh.config!.extraction },
          cognitive: { ...PRESET_DEFINITIONS.mastery_penuh.config!.cognitive },
          session: { ...PRESET_DEFINITIONS.mastery_penuh.config!.session },
          appearance: { ...DEFAULT_APPEARANCE },
        }),

      setHasHydrated: (hydrated) => set({ hasHydrated: hydrated }),
    }),
    {
      name: SETTINGS_STORAGE_KEY,
      storage: createJSONStorage(() => safeBrowserStorage),
      skipHydration: true,
      partialize: (state) => ({
        activePreset: state.activePreset,
        gamification: state.gamification,
        learningModes: state.learningModes,
        extraction: state.extraction,
        cognitive: state.cognitive,
        session: state.session,
        appearance: state.appearance,
      }),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Partial<SettingsStoreState>;
        const rawExtraction = (persisted.extraction ?? {}) as Partial<ExtractionSettings> & {
          targetQuizCount?: number;
        };
        const legacyQuizCount =
          typeof rawExtraction.targetQuizCount === "number"
            ? Math.max(3, Math.min(30, Math.round(rawExtraction.targetQuizCount)))
            : undefined;
        const { targetQuizCount: _ignoredLegacyQuizCount, ...cleanExtraction } =
          rawExtraction;
        void _ignoredLegacyQuizCount;

        const mergedSession: SessionSettings = {
          ...currentState.session,
          ...(persisted.session ?? {}),
          quizQuestionCount:
            typeof persisted.session?.quizQuestionCount === "number"
              ? Math.max(3, Math.min(100, Math.round(persisted.session.quizQuestionCount)))
              : legacyQuizCount ?? currentState.session.quizQuestionCount,
        };

        const mergedGamification: GamificationState = {
          ...currentState.gamification,
          ...(persisted.gamification ?? {}),
          xp: Math.max(
            0,
            Number(persisted.gamification?.xp ?? currentState.gamification.xp) || 0
          ),
          streakDays: Math.max(
            0,
            Number(
              persisted.gamification?.streakDays ??
                currentState.gamification.streakDays
            ) || 0
          ),
          streakFreezes: Math.max(
            0,
            Math.min(
              MAX_STREAK_FREEZES,
              Number(
                persisted.gamification?.streakFreezes ??
                  currentState.gamification.streakFreezes
              )
            )
          ),
          earnedBadges: Array.isArray(persisted.gamification?.earnedBadges)
            ? persisted.gamification.earnedBadges
            : currentState.gamification.earnedBadges,
          dailyQuests: persisted.gamification?.dailyQuests
            ? {
                ...currentState.gamification.dailyQuests,
                ...persisted.gamification.dailyQuests,
              }
            : currentState.gamification.dailyQuests,
          blitzBestScores:
            persisted.gamification?.blitzBestScores &&
            typeof persisted.gamification.blitzBestScores === "object"
              ? persisted.gamification.blitzBestScores
              : {},
          level: computeLevelFromXp(
            Number(persisted.gamification?.xp ?? currentState.gamification.xp) || 0
          ),
        };

        return {
          ...currentState,
          ...persisted,
          gamification: mergedGamification,
          learningModes: {
            ...currentState.learningModes,
            ...(persisted.learningModes ?? {}),
          },
          extraction: {
            ...currentState.extraction,
            ...cleanExtraction,
          },
          cognitive: {
            ...currentState.cognitive,
            ...(persisted.cognitive ?? {}),
          },
          session: mergedSession,
          appearance: {
            ...currentState.appearance,
            ...(persisted.appearance ?? {}),
          },
        };
      },
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    }
  )
);
