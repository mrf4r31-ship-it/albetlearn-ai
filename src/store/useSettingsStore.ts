"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type {
  ContentDepth,
  ContentLanguage,
  LearningModeId,
  QuizDifficultySetting,
  QuizFocusSetting,
} from "@/lib/db/dexie";

export type PresetId =
  | "mastery_penuh"
  | "kebut_ujian"
  | "fokus_konsep_esai"
  | "hafalan_kilat"
  | "kustom";

export type QuizFormatSetting = "pilihan_ganda" | "esai" | "campuran";
export type TutorStyle = "socratic" | "langsung" | "analogi";
export type QuizOrder = "interleaved" | "berurutan";
export type FeedbackTiming = "instan" | "akhir_sesi";
export type FeynmanVoiceLang = "id-ID" | "en-US";
export type RubricStrictness = "longgar" | "standar" | "ketat";
export type ThemeMode = "dark" | "amoled" | "light";
export type TextSize = "sm" | "md" | "lg";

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
  zenMode: boolean;
  reducedMotion: boolean;
}

export interface GamificationState {
  xp: number;
  level: number;
  streakDays: number;
  lastStudyDate: string | null;
}

export interface XpRewardEvent {
  id: number;
  amount: number;
  reason: string;
}

export interface SettingsConfig {
  learningModes: LearningModesSettings;
  extraction: ExtractionSettings;
  cognitive: CognitiveSettings;
  session: SessionSettings;
  appearance: AppearanceSettings;
}

export const DEFAULT_GAMIFICATION: GamificationState = {
  xp: 0,
  level: 1,
  streakDays: 0,
  lastStudyDate: null,
};

function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getYesterdayKey(date: Date = new Date()): string {
  const prev = new Date(date.getTime() - 24 * 60 * 60 * 1000);
  return getLocalDateKey(prev);
}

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
  theme: "dark",
  textSize: "md",
  zenMode: false,
  reducedMotion: false,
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
  awardXp: (amount: number, reason: string) => void;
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

      awardXp: (amount, reason) =>
        set((state) => {
          const safeAmount = Math.max(1, Math.round(amount));
          const now = new Date();
          const today = getLocalDateKey(now);
          const yesterday = getYesterdayKey(now);
          const prevDate = state.gamification.lastStudyDate;

          let nextStreak = state.gamification.streakDays;
          if (!prevDate) {
            nextStreak = 1;
          } else if (prevDate === today) {
            nextStreak = Math.max(1, state.gamification.streakDays);
          } else if (prevDate === yesterday) {
            nextStreak = Math.max(1, state.gamification.streakDays) + 1;
          } else {
            nextStreak = 1;
          }

          const nextXp = Math.max(0, state.gamification.xp) + safeAmount;
          const nextLevel = computeLevelFromXp(nextXp);

          return {
            gamification: {
              xp: nextXp,
              level: nextLevel,
              streakDays: nextStreak,
              lastStudyDate: today,
            },
            lastXpEvent: {
              id: now.getTime() + Math.floor(Math.random() * 1000),
              amount: safeAmount,
              reason,
            },
          };
        }),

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
      storage: createJSONStorage(() => localStorage),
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
              ? Math.max(3, Math.min(30, Math.round(persisted.session.quizQuestionCount)))
              : legacyQuizCount ?? currentState.session.quizQuestionCount,
        };

        const mergedGamification: GamificationState = {
          ...currentState.gamification,
          ...(persisted.gamification ?? {}),
          xp: Math.max(0, Number(persisted.gamification?.xp ?? currentState.gamification.xp) || 0),
          streakDays: Math.max(
            0,
            Number(persisted.gamification?.streakDays ?? currentState.gamification.streakDays) || 0
          ),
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
