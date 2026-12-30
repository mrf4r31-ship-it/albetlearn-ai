"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CalendarClock,
  CalendarPlus,
  Download,
  FileUp,
  Flame,
  Folder,
  MoreHorizontal,
  Pencil,
  Pin,
  Play,
  RefreshCw,
  Share2,
  Shield,
  Sparkles,
  Swords,
  Target,
  Timer,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type Flashcard,
  type QuizItem,
  type StudyLog,
  type StudyModule,
} from "@/lib/db/dexie";
import {
  deleteModuleCascade,
  updateModuleMetadata,
} from "@/lib/db/modulePersistence";
import { exportAlbetLearnBackup } from "@/lib/db/backup";
import { exportSingleModulePack } from "@/lib/db/moduleShare";
import { downloadReviewScheduleIcs } from "@/lib/calendar/icsExport";
import { useAuth } from "@/components/auth/AuthProvider";
import { SUBJECT_PROFILES } from "@/lib/ai/subjectProfiles";
import {
  DAILY_QUEST_TARGETS,
  MAX_STREAK_FREEZES,
  useSettingsStore,
} from "@/store/useSettingsStore";
import { AnimatedProgressBar } from "@/components/common/MotionPrimitives";
import {
  DeleteModuleConfirmModal,
  EditModuleModal,
} from "@/components/common/ModuleManageModals";
import { CbtTryoutModal } from "@/components/modes/CbtTryoutModal";
import { getPlayerRankProgress } from "@/lib/gamification/ranks";
import {
  computeBacklogRecovery,
  computeExamPlans,
  type BacklogSummary,
  type ExamPlanItem,
} from "@/lib/cognitive/examPlanner";
import { playTick } from "@/lib/audio/soundEngine";
import { useCompanionStore } from "@/store/useCompanionStore";

export type QuickContinueTarget = "recall" | "graph" | "quiz";

interface FocusHomeProps {
  modules: StudyModule[];
  onStartTodaySession: () => void;
  onStartBacklogRecovery?: (limit?: number) => void;
  onOpenRankLadder?: () => void;
  onSmartContinue?: (target: QuickContinueTarget, moduleId?: string) => void;
  onStartBossFight?: (moduleId?: string) => void;
  onStartBlitz?: (moduleId?: string) => void;
  onStartRevenge?: (moduleId?: string) => void;
  onQuickRefreshModule?: (moduleId: string) => void;
  onSelectModule: (moduleId: string, navigateToWorkspace?: boolean) => void;
  onModulesChanged?: () => Promise<void>;
  onOpenUploadHub: () => void;
  onOpenAnalytics: () => void;
  onQuickLoadDemo: () => Promise<void>;
}

interface HomeMetrics {
  dueCardsToday: number;
  misconceptionNodes: number;
  avgStabilityDays: number;
  streakDays: number;
  masteryByModule: Record<string, number>;
  freshnessByModule: Record<string, number>;
  priorityModuleId: string | null;
  activeLearningNodeCount: number;
  revengeQuizCount: number;
  revengeModuleId: string | null;
  examPlans: ExamPlanItem[];
  backlog: BacklogSummary;
}

function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function computeStreakDays(logs: StudyLog[]): number {
  if (logs.length === 0) return 0;
  const dayKeys = new Set<string>();
  for (const log of logs) {
    const d = new Date(log.createdAt);
    dayKeys.add(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
  }

  let streak = 0;
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);

  const todayKey = `${cursor.getFullYear()}-${cursor.getMonth()}-${cursor.getDate()}`;
  if (!dayKeys.has(todayKey)) {
    cursor.setDate(cursor.getDate() - 1);
  }

  while (true) {
    const key = `${cursor.getFullYear()}-${cursor.getMonth()}-${cursor.getDate()}`;
    if (!dayKeys.has(key)) break;
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function getFreshnessMeta(freshnessPct: number): {
  label: string;
  color: string;
  needsRefresh: boolean;
} {
  if (freshnessPct >= 85) {
    return { label: "Segar", color: "#22C55E", needsRefresh: false };
  }
  if (freshnessPct >= 60) {
    return { label: "Mulai Pudar", color: "#F59E0B", needsRefresh: true };
  }
  return { label: "Rawan Lupa", color: "#EF4444", needsRefresh: true };
}

export function FocusHome({
  modules,
  onStartTodaySession,
  onStartBacklogRecovery,
  onOpenRankLadder,
  onSmartContinue,
  onStartBossFight,
  onStartBlitz,
  onStartRevenge,
  onQuickRefreshModule,
  onSelectModule,
  onModulesChanged,
  onOpenUploadHub,
  onQuickLoadDemo,
}: FocusHomeProps) {
  const gamification = useSettingsStore((s) => s.gamification);
  const { user, openAuthModal } = useAuth();
  const playerRank = useMemo(
    () => getPlayerRankProgress(gamification.xp),
    [gamification.xp]
  );

  const [metrics, setMetrics] = useState<HomeMetrics>({
    dueCardsToday: 0,
    misconceptionNodes: 0,
    avgStabilityDays: 0,
    streakDays: 0,
    masteryByModule: {},
    freshnessByModule: {},
    priorityModuleId: null,
    activeLearningNodeCount: 0,
    revengeQuizCount: 0,
    revengeModuleId: null,
    examPlans: [],
    backlog: {
      totalDue: 0,
      isOverwhelmed: false,
      recommendedBatchSize: 0,
      estimatedMinutes: 0,
      topPriorityCardIds: [],
    },
  });
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [cbtModalOpen, setCbtModalOpen] = useState(false);
  const [cbtInitialScope, setCbtInitialScope] = useState<string>("all");

  // Module Management state (Delete confirmation, Edit/Rename+Folder, Folder Filter)
  const [selectedFolder, setSelectedFolder] = useState<string>("all");
  const [deleteTarget, setDeleteTarget] = useState<StudyModule | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [editTarget, setEditTarget] = useState<StudyModule | null>(null);
  const [openCardMenuId, setOpenCardMenuId] = useState<string | null>(null);

  // Calendar (.ics) Reminder popover & Guest Safety Banner state
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [examDateInput, setExamDateInput] = useState("");
  const [calendarNotice, setCalendarNotice] = useState<string | null>(null);
  const [guestBannerDismissed, setGuestBannerDismissed] = useState(false);

  const loadMetrics = useCallback(async () => {
    await db.open();
    const [cards, nodes, quizzes, logs]: [
      Flashcard[],
      ConceptNode[],
      QuizItem[],
      StudyLog[],
    ] = await Promise.all([
      db.flashcards.toArray(),
      db.nodes.toArray(),
      db.quizzes.toArray(),
      db.studyLogs.toArray(),
    ]);

    const nowMs = Date.now();
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    const endMs = endOfToday.getTime();

    const dueCardsToday = cards.filter(
      (c) => new Date(c.due).getTime() <= endMs
    ).length;

    const misconceptionNodes = nodes.filter((n) => n.hasMisconception).length;
    const activeLearningNodes = nodes.filter(
      (n) => n.unlocked && n.masteryScore < 0.85
    );

    const reviewedCards = cards.filter((c) => c.stability > 0);
    const avgStabilityDays =
      reviewedCards.length > 0
        ? Number(
            (
              reviewedCards.reduce((sum, c) => sum + c.stability, 0) /
              reviewedCards.length
            ).toFixed(1)
          )
        : 0;

    const masteryTotals = new Map<string, { sum: number; count: number }>();
    for (const node of nodes) {
      const curr = masteryTotals.get(node.moduleId) ?? { sum: 0, count: 0 };
      curr.sum += node.masteryScore;
      curr.count += 1;
      masteryTotals.set(node.moduleId, curr);
    }

    const masteryByModule: Record<string, number> = {};
    for (const [modId, stats] of masteryTotals.entries()) {
      masteryByModule[modId] =
        stats.count > 0 ? Math.round((stats.sum / stats.count) * 100) : 0;
    }

    // Memory Freshness per module based on FSRS due schedule & stability
    const cardsByMod = new Map<string, Flashcard[]>();
    for (const card of cards) {
      const list = cardsByMod.get(card.moduleId) ?? [];
      list.push(card);
      cardsByMod.set(card.moduleId, list);
    }

    const freshnessByModule: Record<string, number> = {};
    for (const mod of modules) {
      const modCards = cardsByMod.get(mod.id) ?? [];
      if (modCards.length === 0) {
        freshnessByModule[mod.id] = Math.max(
          50,
          masteryByModule[mod.id] ?? 50
        );
        continue;
      }
      let scoreSum = 0;
      for (const c of modCards) {
        const dueMs = new Date(c.due).getTime();
        if (c.reps === 0) {
          scoreSum += 55;
        } else if (dueMs > nowMs) {
          const daysRemaining = (dueMs - nowMs) / (1000 * 60 * 60 * 24);
          scoreSum += Math.min(100, 82 + Math.min(18, daysRemaining * 4));
        } else {
          const daysOverdue = (nowMs - dueMs) / (1000 * 60 * 60 * 24);
          scoreSum += Math.max(30, 72 - daysOverdue * 8);
        }
      }
      freshnessByModule[mod.id] = Math.round(scoreSum / modCards.length);
    }

    // Klinik Salah (Revenge Mode) stats
    const wrongQuizzes = quizzes.filter((q) => (q.misconceptionCount ?? 0) > 0);
    const wrongByMod = new Map<string, number>();
    for (const q of wrongQuizzes) {
      wrongByMod.set(q.moduleId, (wrongByMod.get(q.moduleId) ?? 0) + 1);
    }
    let revengeModuleId: string | null = null;
    let maxWrong = 0;
    for (const [mId, count] of wrongByMod.entries()) {
      if (count > maxWrong) {
        maxWrong = count;
        revengeModuleId = mId;
      }
    }

    const priorityModuleId =
      activeLearningNodes[0]?.moduleId ?? modules[0]?.id ?? null;

    const examPlans = computeExamPlans(modules, nodes, cards, quizzes);
    const backlog = computeBacklogRecovery(modules, nodes, cards);

    return {
      dueCardsToday,
      misconceptionNodes,
      avgStabilityDays,
      streakDays: Math.max(computeStreakDays(logs), gamification.streakDays),
      masteryByModule,
      freshnessByModule,
      priorityModuleId,
      activeLearningNodeCount: activeLearningNodes.length,
      revengeQuizCount: wrongQuizzes.length,
      revengeModuleId,
      examPlans,
      backlog,
    };
  }, [gamification.streakDays, modules]);

  useEffect(() => {
    let active = true;
    loadMetrics()
      .then((res) => {
        if (!active) return;
        setMetrics(res);
        const companion = useCompanionStore.getState();
        if (res.backlog.isOverwhelmed || res.dueCardsToday >= 15) {
          void companion.triggerReaction(
            "backlog_high",
            {
              dueCount: res.dueCardsToday,
              streakDays: res.streakDays,
            },
            { speak: false }
          );
        } else {
          void companion.triggerReaction(
            "home_greet",
            {
              dueCount: res.dueCardsToday,
              streakDays: res.streakDays,
            },
            { speak: false }
          );
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [loadMetrics, modules]);

  const existingFolders = useMemo(() => {
    const set = new Set<string>();
    for (const m of modules) {
      if (m.folder?.trim()) set.add(m.folder.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [modules]);

  const hasPinned = useMemo(() => modules.some((m) => m.pinned), [modules]);

  const filteredModules = useMemo(() => {
    const base = modules.filter((m) => {
      if (selectedFolder === "all") return true;
      if (selectedFolder === "__pinned__") return Boolean(m.pinned);
      return m.folder?.trim() === selectedFolder;
    });
    return [...base].sort((a, b) => {
      const pa = a.pinned ? 0 : 1;
      const pb = b.pinned ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return b.updatedAt - a.updatedAt;
    });
  }, [modules, selectedFolder]);

  const todayKey = useMemo(() => getTodayKey(), []);
  const questsToday =
    gamification.dailyQuests?.dateKey === todayKey
      ? gamification.dailyQuests
      : {
          dateKey: todayKey,
          cardsReviewed: 0,
          quizAnswered: 0,
          focusSessions: 0,
          rewardClaimed: false,
        };

  const questItems = [
    {
      id: "cards",
      label: "Review 5 kartu Flashcard",
      current: Math.min(
        DAILY_QUEST_TARGETS.cardsReviewed,
        questsToday.cardsReviewed
      ),
      target: DAILY_QUEST_TARGETS.cardsReviewed,
      done: questsToday.cardsReviewed >= DAILY_QUEST_TARGETS.cardsReviewed,
    },
    {
      id: "quiz",
      label: "Jawab 5 soal Kuis / Boss Fight",
      current: Math.min(
        DAILY_QUEST_TARGETS.quizAnswered,
        questsToday.quizAnswered
      ),
      target: DAILY_QUEST_TARGETS.quizAnswered,
      done: questsToday.quizAnswered >= DAILY_QUEST_TARGETS.quizAnswered,
    },
    {
      id: "session",
      label: "1 sesi Blurting / Catatan / Podcast",
      current: Math.min(
        DAILY_QUEST_TARGETS.focusSessions,
        questsToday.focusSessions
      ),
      target: DAILY_QUEST_TARGETS.focusSessions,
      done: questsToday.focusSessions >= DAILY_QUEST_TARGETS.focusSessions,
    },
  ];
  const questsDoneCount = questItems.filter((q) => q.done).length;
  const questOverallPct = Math.round((questsDoneCount / questItems.length) * 100);

  // Smart 3-minute recommendation logic
  const smartPlan = useMemo<{
    target: QuickContinueTarget;
    badge: string;
    subtitle: string;
  }>(() => {
    if (metrics.dueCardsToday > 0 || metrics.misconceptionNodes > 0) {
      return {
        target: "recall",
        badge: "Prioritas · Flashcard Siap Disegarkan",
        subtitle: `${metrics.dueCardsToday} kartu siap disegarkan & ${metrics.misconceptionNodes} konsep perlu koreksi cepat.`,
      };
    }
    if (metrics.activeLearningNodeCount > 0) {
      return {
        target: "graph",
        badge: "Prioritas · Peta Belajar Aktif",
        subtitle: `${metrics.activeLearningNodeCount} konsep aktif menunggu dikuasai di Peta Belajar.`,
      };
    }
    return {
      target: "quiz",
      badge: "Prioritas · Kuis Adaptif Cepat",
      subtitle:
        "Uji ketajaman ingatan Anda lewat sesi kuis singkat atau Blitz 60 detik berhadiah XP.",
    };
  }, [
    metrics.activeLearningNodeCount,
    metrics.dueCardsToday,
    metrics.misconceptionNodes,
  ]);

  const handleSmartContinue = () => {
    playTick();
    if (smartPlan.target === "recall") {
      onStartTodaySession();
      return;
    }
    if (onSmartContinue) {
      onSmartContinue(smartPlan.target, metrics.priorityModuleId ?? undefined);
    } else {
      onStartTodaySession();
    }
  };

  const handleDemoClick = async () => {
    if (loadingDemo) return;
    playTick();
    setLoadingDemo(true);
    try {
      await onQuickLoadDemo();
    } finally {
      setLoadingDemo(false);
    }
  };

  const handleConfirmDeleteModule = async (moduleId: string) => {
    setDeleting(true);
    try {
      await deleteModuleCascade(moduleId);
      setDeleteTarget(null);
      if (onModulesChanged) {
        await onModulesChanged();
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleSaveEditModule = async (
    moduleId: string,
    patch: { title: string; folder: string; pinned: boolean; examDate?: string }
  ) => {
    await updateModuleMetadata(moduleId, patch);
    setEditTarget(null);
    if (onModulesChanged) {
      await onModulesChanged();
    }
  };

  const handleTogglePin = async (mod: StudyModule) => {
    playTick();
    await updateModuleMetadata(mod.id, { pinned: !mod.pinned });
    if (onModulesChanged) {
      await onModulesChanged();
    }
  };

  const handleExportCalendarIcs = () => {
    playTick();
    const priorityMod =
      modules.find((m) => m.id === metrics.priorityModuleId) ?? modules[0];
    const { eventCount } = downloadReviewScheduleIcs({
      moduleTitle: priorityMod?.title,
      dueCardCount: metrics.dueCardsToday,
      examDate: examDateInput || undefined,
    });
    setCalendarOpen(false);
    setCalendarNotice(
      `${eventCount} pengingat jadwal belajar (.ics) diunduh — buka file untuk langsung masuk kalender HP!`
    );
    window.setTimeout(() => setCalendarNotice(null), 5000);
  };

  const handleShareModule = async (mod: StudyModule) => {
    playTick();
    const { filename } = await exportSingleModulePack(mod.id);
    setCalendarNotice(
      `File modul "${filename}" siap dikirim ke teman (Impor di Upload Hub).`
    );
    window.setTimeout(() => setCalendarNotice(null), 4500);
  };

  const showGuestSafetyBanner =
    !user &&
    !guestBannerDismissed &&
    (modules.length >= 2 || gamification.xp >= 100);

  const priorityMod =
    modules.find((m) => m.id === metrics.priorityModuleId) ?? modules[0] ?? null;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 px-4 py-6 sm:px-8 sm:py-7">
      {/* 1. Game Lobby Hero Mission Banner */}
      <section className="game-hero-banner rounded-3xl p-6 sm:p-7 space-y-5">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#38BDF8]/35 bg-[#2563EB]/20 px-2.5 py-0.5 font-mono text-[10px] font-extrabold uppercase tracking-widest text-[#38BDF8]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#38BDF8] shadow-[0_0_6px_#38BDF8]" />
                <span>{modules.length === 0 ? "MULAI CEPAT" : "MISI UTAMA"}</span>
              </span>
              {modules.length > 0 && (
                <span className="truncate max-w-[260px] text-xs font-semibold text-[var(--text-secondary)]">
                  {priorityMod?.title ?? "Modul Aktif"} · ~3 mnt
                </span>
              )}
            </div>

            <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-3xl">
              {modules.length === 0 ? "Siap Mulai Belajar?" : "Lanjutkan Belajar"}
            </h1>
            <p className="max-w-xl text-sm text-[var(--text-secondary)] line-clamp-1">
              {modules.length === 0
                ? "Unggah PDF, PPTX, link YouTube, ketik topik langsung — atau coba Modul Demo Instan."
                : smartPlan.subtitle}
            </p>
          </div>

          {/* 1 Primary 3D Tactile Game CTA */}
          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            {modules.length > 0 ? (
              <button
                type="button"
                data-testid="smart-continue-btn"
                onClick={handleSmartContinue}
                className="game-btn-primary inline-flex items-center justify-center gap-2.5 rounded-2xl px-6 py-3.5 text-sm font-extrabold tracking-wide"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Lanjutkan · ~3 mnt</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={loadingDemo}
                  onClick={() => void handleDemoClick()}
                  className="game-btn-primary inline-flex items-center justify-center gap-2 rounded-2xl px-6 py-3.5 text-sm font-extrabold disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>
                    {loadingDemo ? "Memuat Demo..." : "Muat Modul Demo"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onOpenUploadHub}
                  className="game-btn-surface inline-flex items-center justify-center gap-1.5 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-4 py-3 text-xs font-bold text-[var(--text-primary)] hover:border-[#38BDF8]/60"
                >
                  <FileUp className="h-3.5 w-3.5 text-[#38BDF8]" />
                  <span>Unggah Materi</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Clean Tactical Arena Quick-Launch Bar */}
        {modules.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--divider-subtle)] pt-4">
            <button
              type="button"
              onClick={() => {
                playTick();
                onStartBossFight?.(
                  metrics.priorityModuleId ?? modules[0]?.id
                );
              }}
              className="game-btn-surface inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)]/85 px-3.5 py-2 text-xs font-bold text-[var(--text-primary)] hover:border-[#38BDF8]/60"
            >
              <Swords className="h-3.5 w-3.5 text-[#38BDF8]" />
              <span>Boss Bab</span>
            </button>
            <button
              type="button"
              data-testid="home-blitz-btn"
              onClick={() => {
                playTick();
                onStartBlitz?.(metrics.priorityModuleId ?? modules[0]?.id);
              }}
              className="game-btn-surface inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)]/85 px-3.5 py-2 text-xs font-bold text-[var(--text-primary)] hover:border-amber-400/60"
            >
              <Timer className="h-3.5 w-3.5 text-amber-400" />
              <span>Blitz 60s</span>
            </button>
            <button
              type="button"
              data-testid="open-cbt-tryout-btn"
              onClick={() => {
                playTick();
                setCbtInitialScope(
                  selectedFolder !== "all" && selectedFolder !== "__pinned__"
                    ? selectedFolder
                    : "all"
                );
                setCbtModalOpen(true);
              }}
              className="game-btn-surface inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)]/85 px-3.5 py-2 text-xs font-bold text-[var(--text-primary)] hover:border-[#38BDF8]/60"
            >
              <Shield className="h-3.5 w-3.5 text-[#38BDF8]" />
              <span>Tryout CBT</span>
            </button>
            <div className="relative">
              <button
                type="button"
                data-testid="calendar-ics-trigger"
                onClick={() => {
                  playTick();
                  setCalendarOpen((o) => !o);
                }}
                className="game-btn-surface inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)]/85 px-3.5 py-2 text-xs font-bold text-[var(--text-secondary)] hover:border-[#38BDF8]/50 hover:text-[var(--text-primary)]"
              >
                <CalendarPlus className="h-3.5 w-3.5 text-[#38BDF8]" />
                <span>Jadwal .ics</span>
              </button>

              {calendarOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setCalendarOpen(false)}
                    aria-hidden="true"
                  />
                  <div
                    data-testid="calendar-ics-popover"
                    className="game-hud-panel fixed inset-x-4 bottom-24 z-50 max-w-[calc(100vw-2rem)] rounded-2xl p-4 shadow-2xl space-y-3 sm:absolute sm:inset-auto sm:left-0 sm:top-11 sm:w-72"
                  >
                    <div>
                      <div className="text-xs font-bold text-[var(--text-primary)]">
                        Jadwal Review ke Kalender (.ics)
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                        Pasang pengingat review (H+2, H+4, H+7) langsung ke kalender HP.
                      </p>
                    </div>
                    <div>
                      <label
                        htmlFor="exam-date-ics"
                        className="text-[11px] font-semibold text-[var(--text-primary)]"
                      >
                        Tanggal Ujian (Opsional)
                      </label>
                      <input
                        id="exam-date-ics"
                        type="date"
                        value={examDateInput}
                        onChange={(e) => setExamDateInput(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                      />
                    </div>
                    <button
                      type="button"
                      data-testid="download-ics-btn"
                      onClick={handleExportCalendarIcs}
                      className="game-btn-primary inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" />
                      <span>Unduh Kalender (.ics)</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </section>

      {calendarNotice && (
        <div className="game-hud-panel flex items-center justify-between gap-2 rounded-2xl px-4 py-2.5 text-xs font-medium text-[var(--text-primary)]">
          <span>{calendarNotice}</span>
          <button
            type="button"
            onClick={() => setCalendarNotice(null)}
            aria-label="Tutup pemberitahuan"
            className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 2. Three Crisp Game HUD Stat Cards: Streak, Kartu Due, Misi Harian */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {/* Card 1: Streak & Rank */}
        <button
          type="button"
          data-testid="home-rank-card"
          onClick={() => {
            playTick();
            onOpenRankLadder?.();
          }}
          className="game-hud-panel group flex flex-col justify-between rounded-2xl p-4 text-left transition-all hover:-translate-y-0.5 hover:border-amber-400/45"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Streak &amp; Liga
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 ring-1 ring-amber-400/25">
              <Flame className="h-4 w-4 fill-current" />
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-extrabold text-[var(--text-primary)]">
              {metrics.streakDays} hr
            </span>
            <span className="truncate text-xs font-semibold text-amber-300/90">
              {playerRank.fullLabel}
            </span>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
            <span>
              Freeze {gamification.streakFreezes}/{MAX_STREAK_FREEZES}
            </span>
            <span className="font-bold text-[#38BDF8] group-hover:translate-x-0.5 transition-transform">
              Lihat Liga ›
            </span>
          </div>
        </button>

        {/* Card 2: Kartu Due */}
        <button
          type="button"
          onClick={() => {
            playTick();
            onStartTodaySession();
          }}
          className="game-hud-panel group flex flex-col justify-between rounded-2xl p-4 text-left transition-all hover:-translate-y-0.5 hover:border-[#38BDF8]/45"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Kartu Due
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[#38BDF8]/15 text-[#38BDF8] ring-1 ring-[#38BDF8]/25">
              <CalendarClock className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-extrabold text-[var(--text-primary)]">
              {metrics.dueCardsToday}
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              siap disegarkan
            </span>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
            <span>Daya ingat ~{metrics.avgStabilityDays} hr</span>
            <span className="font-bold text-[#38BDF8] group-hover:translate-x-0.5 transition-transform">
              Mulai ›
            </span>
          </div>
        </button>

        {/* Card 3: Misi Harian */}
        <div
          data-testid="daily-quests-card"
          className="game-hud-panel flex flex-col justify-between rounded-2xl p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Misi Hari Ini
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-400/25">
              <Target className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2.5 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-extrabold text-[var(--text-primary)]">
              {questsDoneCount}/3
            </span>
            <span className="rounded-full border border-emerald-400/30 bg-emerald-500/12 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
              {questsToday.rewardClaimed ? "SELESAI" : "+50 XP"}
            </span>
          </div>
          <div className="mt-2.5">
            <AnimatedProgressBar
              percent={Math.max(4, questOverallPct)}
              heightClass="h-2"
              colorClass={
                questsToday.rewardClaimed
                  ? "bg-emerald-400"
                  : "bg-gradient-to-r from-[#2563EB] to-[#38BDF8]"
              }
            />
          </div>
        </div>
      </section>

      {/* Exam Countdown Daily Plan (appears only when an exam date is set) */}
      {metrics.examPlans.length > 0 && (
        <section
          data-testid="exam-countdown-planner"
          className="game-hud-panel rounded-2xl p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
              Rencana Menuju Ujian
            </h2>
            <span className="text-xs text-[var(--text-muted)]">
              Jadwal ulang dipadatkan otomatis sebelum hari H
            </span>
          </div>
          <div className="divide-y divide-[var(--divider-subtle)]">
            {metrics.examPlans.slice(0, 3).map((plan) => (
              <div
                key={plan.moduleId}
                className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold text-[var(--text-primary)]">
                      {plan.moduleTitle}
                    </span>
                    <span className="rounded-md border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                      {plan.daysLeft === 0 ? "HARI H" : `H-${plan.daysLeft}`}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Target hari ini: {plan.dailyCardTarget} kartu ·{" "}
                    {plan.dailyNodeTarget} bab (~{plan.estimatedMinutes} mnt)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    playTick();
                    if (onQuickRefreshModule) {
                      onQuickRefreshModule(plan.moduleId);
                    } else {
                      onSelectModule(plan.moduleId, true);
                    }
                  }}
                  className="game-btn-surface inline-flex shrink-0 items-center gap-1 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-3 py-1.5 text-xs font-bold text-[var(--text-primary)] hover:border-[#38BDF8]"
                >
                  <span>Kejar Target</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Smart Backlog Recovery Banner (only when >= 15 cards due) */}
      {metrics.backlog.isOverwhelmed && onStartBacklogRecovery && (
        <section
          data-testid="backlog-recovery-banner"
          className="game-hud-panel flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="space-y-0.5">
            <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
              Cicil {metrics.backlog.recommendedBatchSize} kartu terpenting dulu (~
              {metrics.backlog.estimatedMinutes} mnt)
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Ada {metrics.backlog.totalDue} kartu jatuh tempo — mulai dari yang paling rawan lupa.
            </p>
          </div>
          <button
            type="button"
            data-testid="backlog-recovery-btn"
            onClick={() => {
              playTick();
              onStartBacklogRecovery(metrics.backlog.recommendedBatchSize);
            }}
            className="game-btn-emerald inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-emerald-300"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Cicil {metrics.backlog.recommendedBatchSize} Kartu</span>
          </button>
        </section>
      )}

      {/* Subtle Guest Data Safety Banner */}
      {showGuestSafetyBanner && (
        <section
          data-testid="guest-safety-banner"
          className="game-hud-panel flex flex-col gap-3 rounded-2xl px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-center gap-2.5 text-xs text-[var(--text-secondary)]">
            <Shield className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              <strong className="text-[var(--text-primary)]">Amankan progresmu:</strong>{" "}
              Login Google gratis atau unduh Backup JSON agar data tidak hilang.
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => openAuthModal("login")}
              className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-3 py-1.5 text-xs font-bold text-[var(--text-primary)] hover:border-[#38BDF8]"
            >
              Masuk Akun
            </button>
            <button
              type="button"
              onClick={() => void exportAlbetLearnBackup()}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Download className="h-3 w-3" />
              <span>Backup</span>
            </button>
            <button
              type="button"
              onClick={() => setGuestBannerDismissed(true)}
              aria-label="Tutup pengingat backup"
              className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </section>
      )}

      {/* Klinik Salah (only when wrong quiz items exist) */}
      {metrics.revengeQuizCount > 0 && onStartRevenge && (
        <section
          data-testid="revenge-mode-card"
          className="game-hud-panel flex flex-col gap-3 rounded-2xl border-rose-500/35 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-400 ring-1 ring-rose-500/30">
              <Swords className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
                Klinik Salah · {metrics.revengeQuizCount} soal menunggu dibalas
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Jawab benar untuk melunasi catatan salah (+15 XP/soal).
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="revenge-mode-btn"
            onClick={() => {
              playTick();
              onStartRevenge(metrics.revengeModuleId ?? modules[0]?.id);
            }}
            className="game-btn-crimson inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
          >
            <Zap className="h-3.5 w-3.5" />
            <span>Balas Sekarang</span>
          </button>
        </section>
      )}

      {/* Clean Game Stage Deck: Modul Anda */}
      <section className="game-hud-panel rounded-3xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-extrabold text-[var(--text-primary)]">
                Stage &amp; Modul ({modules.length})
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Pilih modul untuk langsung masuk ke ruang belajar.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenUploadHub}
            className="game-btn-surface inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-3.5 py-2 text-xs font-bold text-[var(--text-primary)] hover:border-[#38BDF8]/60"
          >
            <FileUp className="h-3.5 w-3.5 text-[#38BDF8]" />
            <span>Tambah Materi</span>
          </button>
        </div>

        {(existingFolders.length > 0 || hasPinned) && (
          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                playTick();
                setSelectedFolder("all");
              }}
              className={`rounded-xl px-3 py-1 text-xs font-bold transition-all ${
                selectedFolder === "all"
                  ? "game-tab-active"
                  : "border border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              Semua ({modules.length})
            </button>
            {hasPinned && (
              <button
                type="button"
                onClick={() => {
                  playTick();
                  setSelectedFolder("__pinned__");
                }}
                className={`inline-flex items-center gap-1 rounded-xl px-3 py-1 text-xs font-bold transition-all ${
                  selectedFolder === "__pinned__"
                    ? "game-tab-active"
                    : "border border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Pin className="h-3 w-3" />
                <span>Disematkan</span>
              </button>
            )}
            {existingFolders.map((folderName) => (
              <button
                key={folderName}
                type="button"
                onClick={() => {
                  playTick();
                  setSelectedFolder(folderName);
                }}
                className={`inline-flex items-center gap-1 rounded-xl px-3 py-1 text-xs font-bold transition-all ${
                  selectedFolder === folderName
                    ? "game-tab-active"
                    : "border border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Folder className="h-3 w-3" />
                <span>{folderName}</span>
              </button>
            ))}
          </div>
        )}

        {modules.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-bg)]/50 p-8 text-center">
            <p className="text-sm font-bold text-[var(--text-primary)]">
              Belum ada stage materi tersimpan
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Unggah materi baru atau muat Modul Demo di atas untuk mulai bermain &amp; belajar.
            </p>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {filteredModules.map((mod, idx) => {
              const masteryPct = metrics.masteryByModule[mod.id] ?? 0;
              const freshnessPct = metrics.freshnessByModule[mod.id] ?? 55;
              const freshness = getFreshnessMeta(freshnessPct);
              const domainMeta =
                SUBJECT_PROFILES[mod.subjectDomain ?? "conceptual"] ??
                SUBJECT_PROFILES.conceptual;
              const menuOpen = openCardMenuId === mod.id;

              return (
                <article
                  key={mod.id}
                  data-testid={`module-card-${mod.id}`}
                  className="game-stage-card flex flex-col justify-between gap-3.5 rounded-2xl p-4"
                >
                  <button
                    type="button"
                    onClick={() => onSelectModule(mod.id, true)}
                    className="min-w-0 text-left group"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-md bg-[#2563EB]/20 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-[#38BDF8]">
                          STAGE {String(idx + 1).padStart(2, "0")}
                        </span>
                        <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-muted)]">
                          {domainMeta.shortLabel}
                        </span>
                        {mod.pinned && (
                          <Pin className="h-3 w-3 text-[#38BDF8]" />
                        )}
                      </div>
                      <span
                        className="inline-flex items-center gap-1 font-mono text-[10px] font-bold"
                        style={{ color: freshness.color }}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: freshness.color }}
                        />
                        {freshness.label}
                      </span>
                    </div>

                    <h3 className="mt-2 line-clamp-1 text-sm font-extrabold text-[var(--text-primary)] transition-colors group-hover:text-[#38BDF8]">
                      {mod.title}
                    </h3>

                    <div className="mt-2.5 space-y-1.5">
                      <div className="flex items-center justify-between font-mono text-[11px]">
                        <span className="text-[var(--text-muted)]">
                          {mod.nodeCount} konsep
                        </span>
                        <span className="font-bold text-[var(--text-primary)]">
                          {masteryPct}% paham
                        </span>
                      </div>
                      <div className="game-progress-track h-1.5 w-full overflow-hidden rounded-full">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#2563EB] to-[#38BDF8]"
                          style={{ width: `${Math.max(4, masteryPct)}%` }}
                        />
                      </div>
                    </div>
                  </button>

                  <div className="relative flex items-center justify-between gap-2 border-t border-[var(--divider-subtle)] pt-2.5">
                    <div className="flex items-center gap-1.5">
                      {freshness.needsRefresh && onQuickRefreshModule && (
                        <button
                          type="button"
                          onClick={() => {
                            playTick();
                            onQuickRefreshModule(mod.id);
                          }}
                          className="rounded-xl border border-[#38BDF8]/35 bg-[#38BDF8]/10 px-2.5 py-1.5 text-[11px] font-bold text-[#38BDF8] hover:bg-[#38BDF8]/20"
                        >
                          Segarkan
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSelectModule(mod.id, true)}
                        className="game-btn-cyan inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-extrabold"
                      >
                        <span>Buka</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>

                      <button
                        type="button"
                        aria-label={`Opsi modul ${mod.title}`}
                        aria-expanded={menuOpen}
                        onClick={() =>
                          setOpenCardMenuId((cur) => (cur === mod.id ? null : mod.id))
                        }
                        className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                    </div>

                    {menuOpen && (
                      <>
                        <div
                          className="fixed inset-0 z-30"
                          onClick={() => setOpenCardMenuId(null)}
                          aria-hidden="true"
                        />
                        <div className="game-hud-panel absolute right-0 top-11 z-40 w-44 space-y-0.5 rounded-2xl p-1.5 shadow-2xl">
                          <button
                            type="button"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              void handleTogglePin(mod);
                            }}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-white/[0.06]"
                          >
                            <Pin className="h-3.5 w-3.5" />
                            <span>{mod.pinned ? "Lepas Sematan" : "Sematkan"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              setEditTarget(mod);
                            }}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-white/[0.06]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Ganti Nama &amp; Folder</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              void handleShareModule(mod);
                            }}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-white/[0.06]"
                          >
                            <Share2 className="h-3.5 w-3.5" />
                            <span>Bagikan Modul</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              setDeleteTarget(mod);
                            }}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-rose-400 hover:bg-rose-500/12"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Hapus Modul</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Safe Delete Confirmation Modal */}
      <DeleteModuleConfirmModal
        targetModule={deleteTarget}
        deleting={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDeleteModule}
      />

      {/* Rename & Folder Modal */}
      <EditModuleModal
        key={editTarget?.id ?? "none"}
        targetModule={editTarget}
        existingFolders={existingFolders}
        onCancel={() => setEditTarget(null)}
        onSave={handleSaveEditModule}
      />

      {/* Cross-Module CBT Tryout Simulator */}
      {cbtModalOpen && (
        <CbtTryoutModal
          open={cbtModalOpen}
          modules={modules}
          initialScope={cbtInitialScope}
          onClose={() => setCbtModalOpen(false)}
          onDataUpdated={async () => {
            await onModulesChanged?.();
            const refreshed = await loadMetrics();
            setMetrics(refreshed);
          }}
        />
      )}
    </div>
  );
}
