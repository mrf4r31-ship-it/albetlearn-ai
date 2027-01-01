"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import {
  ArrowRight,
  Award,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileUp,
  Flame,
  Folder,
  Gift,
  MoreHorizontal,
  Pencil,
  Pin,
  Play,
  PlusSquare,
  RefreshCw,
  ScrollText,
  Share2,
  Shield,
  Sparkles,
  Swords,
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
const CbtTryoutModal = dynamic(() =>
  import("@/components/modes/CbtTryoutModal").then((m) => m.CbtTryoutModal)
);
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
  onOpenCampfire?: () => void;
  onToggleZen?: () => void;
  onQuickRefreshModule?: (moduleId: string) => void;
  onSelectModule: (moduleId: string, navigateToWorkspace?: boolean) => void;
  onModulesChanged?: () => Promise<void>;
  onOpenUploadHub: () => void;
  onOpenAnalytics: () => void;
  onQuickLoadDemo: () => Promise<void>;
}

interface MonthDotMatrix {
  name: string;
  levels: number[];
}

interface HomeMetrics {
  dueCardsToday: number;
  misconceptionNodes: number;
  avgStabilityDays: number;
  overallRetentionPct: number;
  streakDays: number;
  masteryByModule: Record<string, number>;
  freshnessByModule: Record<string, number>;
  dotMatrixMonths: MonthDotMatrix[];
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

function buildThreeMonthDotMatrix(logs: StudyLog[]): MonthDotMatrix[] {
  const countsByDate = new Map<string, number>();
  for (const log of logs) {
    const d = new Date(log.createdAt);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    countsByDate.set(key, (countsByDate.get(key) ?? 0) + 1);
  }

  const now = new Date();
  const months: MonthDotMatrix[] = [];
  for (let offset = 2; offset >= 0; offset--) {
    const base = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const name = base.toLocaleDateString("id-ID", { month: "short" });
    const daysInMonth = new Date(
      base.getFullYear(),
      base.getMonth() + 1,
      0
    ).getDate();
    const levels: number[] = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const key = `${base.getFullYear()}-${base.getMonth()}-${day}`;
      const count = countsByDate.get(key) ?? 0;
      levels.push(count === 0 ? 0 : count <= 2 ? 1 : count <= 6 ? 2 : 3);
    }
    months.push({ name, levels });
  }
  return months;
}

function getFreshnessMeta(freshnessPct: number): {
  label: string;
  color: string;
  needsRefresh: boolean;
} {
  if (freshnessPct >= 85) {
    return { label: "Wilayah Aman", color: "var(--status-ok)", needsRefresh: false };
  }
  if (freshnessPct >= 60) {
    return { label: "Mulai Pudar", color: "var(--status-warn)", needsRefresh: true };
  }
  return { label: "Rawan Lupa", color: "var(--status-danger)", needsRefresh: true };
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
  onOpenCampfire,
  onQuickRefreshModule,
  onSelectModule,
  onModulesChanged,
  onOpenUploadHub,
  onOpenAnalytics,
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
    overallRetentionPct: 100,
    streakDays: 0,
    masteryByModule: {},
    freshnessByModule: {},
    dotMatrixMonths: buildThreeMonthDotMatrix([]),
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
  const [activityOpen, setActivityOpen] = useState(false);
  const [examDateInput, setExamDateInput] = useState("");
  const [calendarNotice, setCalendarNotice] = useState<string | null>(null);
  const [guestBannerDismissed, setGuestBannerDismissed] = useState(false);

  // Listen for AI Agent trigger to open Cross-Module CBT Tryout directly
  useEffect(() => {
    const onOpenCbt = () => {
      setCbtInitialScope("all");
      setCbtModalOpen(true);
    };
    window.addEventListener("albetlearn:open-cbt", onOpenCbt);
    return () => window.removeEventListener("albetlearn:open-cbt", onOpenCbt);
  }, []);

  // Close popovers & card action menus cleanly with Escape
  useEffect(() => {
    if (!calendarOpen && !openCardMenuId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCalendarOpen(false);
        setOpenCardMenuId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [calendarOpen, openCardMenuId]);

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
    const freshnessValues = Object.values(freshnessByModule);
    const overallRetentionPct =
      freshnessValues.length > 0
        ? Math.round(
            freshnessValues.reduce((acc, v) => acc + v, 0) /
              freshnessValues.length
          )
        : 100;
    const dotMatrixMonths = buildThreeMonthDotMatrix(logs);

    return {
      dueCardsToday,
      misconceptionNodes,
      avgStabilityDays,
      overallRetentionPct,
      streakDays: Math.max(computeStreakDays(logs), gamification.streakDays),
      masteryByModule,
      freshnessByModule,
      dotMatrixMonths,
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
        badge: "Flashcard Due",
        subtitle:
          metrics.misconceptionNodes > 0
            ? `${metrics.dueCardsToday} kartu due · ${metrics.misconceptionNodes} perlu koreksi`
            : `${metrics.dueCardsToday} kartu siap disegarkan · ~3 mnt`,
      };
    }
    if (metrics.activeLearningNodeCount > 0) {
      return {
        target: "graph",
        badge: "Peta Aktif",
        subtitle: `${metrics.activeLearningNodeCount} konsep aktif · ~3 mnt`,
      };
    }
    return {
      target: "quiz",
      badge: "Kuis Adaptif",
      subtitle: "Sesi cepat 5 soal · ~2 mnt",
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
  const priorityMasteryPct = priorityMod
    ? (metrics.masteryByModule[priorityMod.id] ?? 0)
    : 0;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 sm:gap-5 px-3.5 pt-4 pb-8 sm:px-6 sm:pt-5">
      {/* HEADER: Clean 3-Second Orientation + Single Action */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-medium text-[var(--text-muted)]">
            Beranda · {playerRank.fullLabel}
          </div>
          <h1 className="mt-0.5 text-xl sm:text-[28px] font-bold tracking-tight leading-tight text-[var(--text-primary)]">
            {modules.length === 0 ? "Mulai Belajar Hari Ini" : "Fokus Hari Ini"}
          </h1>
        </div>
        <button
          type="button"
          onClick={() => {
            playTick();
            onOpenUploadHub();
          }}
          className="btn-secondary min-h-[42px] shrink-0 px-3 sm:px-3.5 text-xs"
          aria-label="Tambah materi baru"
        >
          <PlusSquare className="h-4 w-4 text-[var(--highlight)]" aria-hidden="true" />
          <span className="hidden sm:inline">Tambah Materi</span>
        </button>
      </div>

      {/* SECTION 1: HERO FOKUS UTAMA (1 Primary CTA + 3-Stat Summary Strip + Collapsible 90-Day Trail) */}
      <section className="bento-card overflow-hidden">
        <div className="flex flex-col justify-between gap-4 p-4 sm:p-5 sm:flex-row sm:items-center">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-[var(--highlight)]">
                {modules.length === 0 ? "Langkah Pertama" : "Rekomendasi Utama"}
              </span>
              {modules.length > 0 && (
                <>
                  <span className="text-[var(--border-strong)]">·</span>
                  <span className="font-mono tabular-nums text-[var(--text-muted)]">
                    {priorityMasteryPct}% dikuasai
                  </span>
                </>
              )}
            </div>
            <div className="truncate text-base sm:text-lg font-bold text-[var(--text-primary)]">
              {priorityMod?.title ?? "Belum ada modul belajar"}
            </div>
            <p className="max-w-[60ch] text-xs leading-relaxed text-[var(--text-secondary)]">
              {modules.length === 0
                ? "Muat Modul Demo Instan atau unggah PDF, PPTX, catatan, maupun link YouTube untuk mulai."
                : smartPlan.subtitle}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {modules.length > 0 ? (
              <button
                type="button"
                data-testid="smart-continue-btn"
                onClick={handleSmartContinue}
                className="btn-primary w-full sm:w-auto text-sm"
              >
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                <span>Lanjutkan · ~3 mnt</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={loadingDemo}
                  onClick={() => void handleDemoClick()}
                  className="btn-primary w-full sm:w-auto text-sm"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>{loadingDemo ? "Memuat Demo..." : "Muat Modul Demo"}</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenUploadHub}
                  className="btn-secondary w-full sm:w-auto text-xs"
                >
                  <FileUp className="h-3.5 w-3.5 text-[var(--highlight)]" aria-hidden="true" />
                  <span>Unggah Materi</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Integrated 3-Metric Strip (No Card Soup: clean 1px dividers) */}
        <div className="grid grid-cols-3 divide-x divide-[var(--divider-subtle)] border-t border-[var(--divider-subtle)] bg-[var(--surface-bg)]/45">
          <button
            type="button"
            onClick={() => {
              playTick();
              onStartTodaySession();
            }}
            className="flex flex-col items-start px-4 py-3 text-left transition-colors hover:bg-[var(--surface-hover)]/45"
          >
            <span className="text-[11px] font-medium text-[var(--text-muted)]">
              Kartu Due
            </span>
            <span className="mt-0.5 text-lg font-bold tabular-nums text-[var(--text-primary)]">
              {metrics.dueCardsToday}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              playTick();
              onOpenAnalytics();
            }}
            className="flex flex-col items-start px-4 py-3 text-left transition-colors hover:bg-[var(--surface-hover)]/45"
          >
            <span className="text-[11px] font-medium text-[var(--text-muted)]">
              Daya Ingat
            </span>
            <span className="mt-0.5 text-lg font-bold tabular-nums text-[var(--text-primary)]">
              {metrics.overallRetentionPct}%
            </span>
          </button>

          <button
            type="button"
            data-testid="home-rank-card"
            onClick={() => {
              playTick();
              onOpenRankLadder?.();
            }}
            className="flex items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-[var(--surface-hover)]/45"
          >
            <div className="min-w-0">
              <span className="flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
                <Award className="h-3 w-3 shrink-0 text-[var(--status-warn)]" aria-hidden="true" />
                <span className="truncate">{playerRank.fullLabel}</span>
              </span>
              <span className="mt-0.5 block text-lg font-bold tabular-nums text-[var(--text-primary)]">
                {gamification.xp.toLocaleString("id-ID")}{" "}
                <span className="text-[11px] font-medium text-[var(--text-muted)]">XP</span>
              </span>
            </div>
            <ChevronRight className="hidden sm:block h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          </button>
        </div>

        {/* Progressive Disclosure: 90-Day Activity Trail (collapsed by default to keep Home calm) */}
        <div className="border-t border-[var(--divider-subtle)] px-4 py-2">
          <button
            type="button"
            aria-expanded={activityOpen}
            onClick={() => {
              playTick();
              setActivityOpen((v) => !v);
            }}
            className="flex w-full items-center justify-between gap-2 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Flame className="h-3.5 w-3.5 text-[var(--status-warn)]" aria-hidden="true" />
              <span>
                Streak {metrics.streakDays} hari · Freeze {gamification.streakFreezes}/{MAX_STREAK_FREEZES}
              </span>
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
              <span>{activityOpen ? "Tutup jejak" : "Jejak 90 hari"}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${
                  activityOpen ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </span>
          </button>

          {activityOpen && (
            <div className="grid grid-cols-3 gap-3 sm:gap-6 pt-3 pb-2">
              {metrics.dotMatrixMonths.map((month) => (
                <div key={month.name} className="flex flex-col items-center gap-2">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">
                    {month.name}
                  </span>
                  <div
                    className="grid grid-cols-7 gap-1.5"
                    role="img"
                    aria-label={`Jejak belajar bulan ${month.name}`}
                  >
                    {month.levels.map((lvl, idx) => (
                      <span
                        key={`${month.name}-${idx}`}
                        className="matrix-dot"
                        data-level={lvl}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* SECTION 2: Misi Hari Ini + Latihan Cepat (Clean 2-Column Bento) */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-12">
        {/* Misi Hari Ini */}
        <div
          data-testid="daily-quests-card"
          className="bento-card p-4 sm:p-5 sm:col-span-7 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <ScrollText className="h-4 w-4 text-[var(--highlight)]" aria-hidden="true" />
              <span>Misi Hari Ini</span>
            </h2>
            <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
              {questsDoneCount}/{questItems.length} ·{" "}
              <strong className="text-[var(--status-ok)]">
                {questsToday.rewardClaimed ? "Selesai" : "+50 XP"}
              </strong>
            </span>
          </div>

          <div className="space-y-2">
            {questItems.map((q) => (
              <button
                key={q.id}
                type="button"
                onClick={() => {
                  playTick();
                  if (q.id === "cards") onStartTodaySession();
                  else if (q.id === "quiz") onSmartContinue?.("quiz", priorityMod?.id);
                  else onOpenCampfire?.();
                }}
                className={`flex min-h-[42px] w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                  q.done
                    ? "border-[var(--border-subtle)] bg-[var(--surface-bg)]/50 text-[var(--text-muted)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-elevated)]/70 text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  {q.done ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--status-ok)]" aria-hidden="true" />
                  ) : (
                    <Gift className="h-4 w-4 shrink-0 text-[var(--status-warn)]" aria-hidden="true" />
                  )}
                  <span className={`truncate ${q.done ? "line-through" : "font-medium"}`}>
                    {q.label}
                  </span>
                </span>
                <span
                  className={`shrink-0 rounded-md px-2 py-0.5 font-mono text-[11px] tabular-nums ${
                    q.done
                      ? "text-[var(--status-ok)]"
                      : "bg-[var(--accent-soft)] text-[var(--highlight)]"
                  }`}
                >
                  {q.done ? "Selesai" : `${q.current}/${q.target}`}
                </span>
              </button>
            ))}
          </div>

          <AnimatedProgressBar
            percent={Math.max(4, questOverallPct)}
            heightClass="h-1.5"
            colorClass={
              questsToday.rewardClaimed
                ? "bg-[var(--status-ok)]"
                : "bg-[var(--accent-bg)]"
            }
          />
        </div>

        {/* Latihan Cepat (Single Grouped Card — Law of Proximity) */}
        <div className="bento-card flex flex-col justify-between gap-3 p-4 sm:p-5 sm:col-span-5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Latihan &amp; Alat Cepat
          </h2>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                playTick();
                onStartBossFight?.(metrics.priorityModuleId ?? modules[0]?.id);
              }}
              className="flex min-h-[56px] flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)]/70 p-3 text-left transition-colors hover:border-[var(--border-strong)]"
            >
              <Swords className="h-4 w-4 text-[var(--status-danger)]" aria-hidden="true" />
              <div>
                <div className="text-xs font-semibold text-[var(--text-primary)]">Boss Bab</div>
                <div className="text-[10px] text-[var(--text-muted)]">Uji tuntas +50 XP</div>
              </div>
            </button>

            <button
              type="button"
              data-testid="home-blitz-btn"
              onClick={() => {
                playTick();
                onStartBlitz?.(metrics.priorityModuleId ?? modules[0]?.id);
              }}
              className="flex min-h-[56px] flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)]/70 p-3 text-left transition-colors hover:border-[var(--border-strong)]"
            >
              <Timer className="h-4 w-4 text-[var(--status-warn)]" aria-hidden="true" />
              <div>
                <div className="text-xs font-semibold text-[var(--text-primary)]">Blitz 60s</div>
                <div className="text-[10px] text-[var(--text-muted)]">Latihan kilat</div>
              </div>
            </button>

            <button
              type="button"
              data-testid="open-cbt-tryout-btn"
              disabled={modules.length === 0}
              onClick={() => {
                playTick();
                setCbtInitialScope(
                  selectedFolder !== "all" && selectedFolder !== "__pinned__"
                    ? selectedFolder
                    : "all"
                );
                setCbtModalOpen(true);
              }}
              className="flex min-h-[56px] flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)]/70 p-3 text-left transition-colors hover:border-[var(--border-strong)] disabled:opacity-45"
            >
              <Shield className="h-4 w-4 text-[var(--highlight)]" aria-hidden="true" />
              <div>
                <div className="text-xs font-semibold text-[var(--text-primary)]">Tryout CBT</div>
                <div className="text-[10px] text-[var(--text-muted)]">Simulasi ujian</div>
              </div>
            </button>

            <div className="relative">
              <button
                type="button"
                data-testid="calendar-ics-trigger"
                aria-expanded={calendarOpen}
                aria-controls="calendar-ics-popover"
                disabled={modules.length === 0}
                onClick={() => {
                  playTick();
                  setCalendarOpen((o) => !o);
                }}
                className="flex min-h-[56px] w-full flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)]/70 p-3 text-left transition-colors hover:border-[var(--border-strong)] disabled:opacity-45"
              >
                <CalendarPlus className="h-4 w-4 text-[var(--highlight)]" aria-hidden="true" />
                <div>
                  <div className="text-xs font-semibold text-[var(--text-primary)]">Jadwal .ics</div>
                  <div className="text-[10px] text-[var(--text-muted)]">Kalender HP</div>
                </div>
              </button>

              {calendarOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setCalendarOpen(false)}
                    aria-hidden="true"
                  />
                  <div
                    id="calendar-ics-popover"
                    data-testid="calendar-ics-popover"
                    className="bento-card fixed inset-x-4 bottom-28 z-50 max-w-[calc(100vw-2rem)] p-4 shadow-2xl space-y-3 sm:absolute sm:inset-auto sm:right-0 sm:top-16 sm:w-72"
                  >
                    <div>
                      <div className="text-xs font-semibold text-[var(--text-primary)]">
                        Jadwal Review ke Kalender (.ics)
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                        Pasang pengingat review (H+2, H+4, H+7) langsung ke kalender HP.
                      </p>
                    </div>
                    <div>
                      <label
                        htmlFor="exam-date-ics"
                        className="text-[11px] font-medium text-[var(--text-secondary)]"
                      >
                        Tanggal Ujian (Opsional)
                      </label>
                      <input
                        id="exam-date-ics"
                        type="date"
                        value={examDateInput}
                        onChange={(e) => setExamDateInput(e.target.value)}
                        className="mt-1 w-full min-h-[40px] rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                      />
                    </div>
                    <button
                      type="button"
                      data-testid="download-ics-btn"
                      onClick={handleExportCalendarIcs}
                      className="btn-primary min-h-[40px] w-full text-xs"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Unduh Kalender (.ics)</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {calendarNotice && (
        <div className="bento-card flex items-center justify-between gap-2 px-4 py-3 text-xs font-medium text-[var(--text-primary)]">
          <span>{calendarNotice}</span>
          <button
            type="button"
            onClick={() => setCalendarNotice(null)}
            aria-label="Tutup pemberitahuan"
            className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Exam Countdown Daily Plan (appears only when an exam date is set) */}
      {metrics.examPlans.length > 0 && (
        <section
          data-testid="exam-countdown-planner"
          className="bento-card p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Rencana Ujian
            </h2>
            <span className="text-[11px] text-[var(--text-muted)]">
              Target harian otomatis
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
                    <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                      {plan.moduleTitle}
                    </span>
                    <span className="rounded-md bg-[var(--status-warn-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--status-warn)]">
                      {plan.daysLeft === 0 ? "HARI H" : `H-${plan.daysLeft}`}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs tabular-nums text-[var(--text-muted)]">
                    {plan.dailyCardTarget} kartu · {plan.dailyNodeTarget} bab (~{plan.estimatedMinutes} mnt)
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
                  className="btn-secondary min-h-[36px] shrink-0 px-3 text-xs"
                >
                  <span>Mulai</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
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
          className="bento-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Cicil {metrics.backlog.recommendedBatchSize} kartu prioritas (~{metrics.backlog.estimatedMinutes} mnt)
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              {metrics.backlog.totalDue} kartu jatuh tempo
            </p>
          </div>
          <button
            type="button"
            data-testid="backlog-recovery-btn"
            onClick={() => {
              playTick();
              onStartBacklogRecovery(metrics.backlog.recommendedBatchSize);
            }}
            className="btn-secondary min-h-[38px] shrink-0 px-3.5 text-xs text-[var(--status-ok)]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cicil {metrics.backlog.recommendedBatchSize} Kartu</span>
          </button>
        </section>
      )}

      {/* Subtle Guest Data Safety Banner */}
      {showGuestSafetyBanner && (
        <section
          data-testid="guest-safety-banner"
          className="bento-card flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-center gap-2.5 text-xs text-[var(--text-secondary)]">
            <Shield className="h-4 w-4 shrink-0 text-[var(--status-warn)]" aria-hidden="true" />
            <span>Masuk akun atau backup JSON agar progres tersimpan aman.</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => openAuthModal("login")}
              className="btn-secondary min-h-[34px] px-3 text-xs"
            >
              Masuk
            </button>
            <button
              type="button"
              onClick={() => void exportAlbetLearnBackup()}
              className="btn-ghost min-h-[34px] px-2.5 text-xs"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Backup</span>
            </button>
            <button
              type="button"
              onClick={() => setGuestBannerDismissed(true)}
              aria-label="Tutup pengingat backup"
              className="rounded-lg p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      {/* Klinik Salah (only when wrong quiz items exist) */}
      {metrics.revengeQuizCount > 0 && onStartRevenge && (
        <section
          data-testid="revenge-mode-card"
          className="bento-card flex flex-col gap-3 border-[var(--status-danger)]/35 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
              <Swords className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Klinik Salah · {metrics.revengeQuizCount} soal
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Ulangi soal yang pernah keliru (+15 XP/soal)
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
            className="btn-secondary min-h-[38px] shrink-0 border-[var(--status-danger)]/40 px-3.5 text-xs text-[var(--status-danger)]"
          >
            <Zap className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Latih Sekarang</span>
          </button>
        </section>
      )}

      {/* SECTION 3: Modul Belajarmu */}
      <section className="space-y-3.5 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Modul Belajarmu ({modules.length})
          </h2>
          <button
            type="button"
            onClick={onOpenUploadHub}
            className="text-xs font-medium text-[var(--highlight)] hover:underline"
          >
            + Unggah modul baru
          </button>
        </div>

        {(existingFolders.length > 0 || hasPinned) && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                playTick();
                setSelectedFolder("all");
              }}
              className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                selectedFolder === "all"
                  ? "border-[var(--accent-bg)] bg-[var(--accent-soft)] font-semibold text-[var(--text-primary)]"
                  : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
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
                className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                  selectedFolder === "__pinned__"
                    ? "border-[var(--accent-bg)] bg-[var(--accent-soft)] font-semibold text-[var(--text-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Pin className="h-3 w-3" aria-hidden="true" />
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
                className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                  selectedFolder === folderName
                    ? "border-[var(--accent-bg)] bg-[var(--accent-soft)] font-semibold text-[var(--text-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Folder className="h-3 w-3" aria-hidden="true" />
                <span>{folderName}</span>
              </button>
            ))}
          </div>
        )}

        {modules.length === 0 ? (
          <div className="bento-card p-8 text-center">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              Belum ada modul tersimpan
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Unggah materi baru atau muat Modul Demo di atas untuk mulai belajar.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
                  className="bento-card flex flex-col justify-between gap-3.5 p-4"
                >
                  <button
                    type="button"
                    onClick={() => onSelectModule(mod.id, true)}
                    className="min-w-0 text-left group"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[11px] font-medium text-[var(--text-muted)]">
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <span className="rounded bg-[var(--surface-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                          {domainMeta.shortLabel}
                        </span>
                        {mod.pinned && (
                          <Pin className="h-3 w-3 text-[var(--highlight)]" aria-hidden="true" />
                        )}
                      </div>
                      <span
                        className="text-[11px] font-medium"
                        style={{ color: freshness.color }}
                      >
                        {freshness.label}
                      </span>
                    </div>

                    <h3 className="mt-2 line-clamp-1 text-sm font-semibold text-[var(--text-primary)] transition-colors group-hover:text-[var(--highlight)]">
                      {mod.title}
                    </h3>

                    <div className="mt-2.5 space-y-1.5">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--ring-track)]">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(4, masteryPct)}%`,
                            backgroundColor: "var(--ring-fill)",
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        <span>{masteryPct}% paham</span>
                        <span>{mod.nodeCount} konsep</span>
                      </div>
                    </div>
                  </button>

                  <div className="relative flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5">
                    <div className="flex items-center gap-1.5">
                      {freshness.needsRefresh && onQuickRefreshModule && (
                        <button
                          type="button"
                          onClick={() => {
                            playTick();
                            onQuickRefreshModule(mod.id);
                          }}
                          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--highlight)] hover:border-[var(--border-strong)]"
                        >
                          Segarkan
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSelectModule(mod.id, true)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-1 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)]"
                      >
                        <span>Buka</span>
                        <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        aria-label={`Opsi modul ${mod.title}`}
                        aria-expanded={menuOpen}
                        onClick={() =>
                          setOpenCardMenuId((cur) => (cur === mod.id ? null : mod.id))
                        }
                        className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      >
                        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>

                    {menuOpen && (
                      <>
                        <div
                          className="fixed inset-0 z-30"
                          onClick={() => setOpenCardMenuId(null)}
                          aria-hidden="true"
                        />
                        <div className="bento-card absolute right-0 top-11 z-40 w-44 space-y-0.5 p-1.5 shadow-2xl">
                          <button
                            type="button"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              void handleTogglePin(mod);
                            }}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                          >
                            <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{mod.pinned ? "Lepas Sematan" : "Sematkan"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              setEditTarget(mod);
                            }}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Ganti Nama &amp; Folder</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              void handleShareModule(mod);
                            }}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                          >
                            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Bagikan Modul</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenCardMenuId(null);
                              setDeleteTarget(mod);
                            }}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs font-medium text-[var(--status-danger)] hover:bg-[var(--status-danger-soft)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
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
