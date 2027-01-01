"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Award,
  CalendarPlus,
  CheckCircle2,
  ChevronRight,
  Compass,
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
  ShieldCheck,
  Skull,
  SlidersVertical,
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
  onToggleZen,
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
  const dueRingOffset = Math.max(
    12,
    Math.min(144.5, 144.5 - (Math.min(12, metrics.dueCardsToday) / 12) * 144.5)
  );
  const stageRingOffset = Math.max(
    0,
    Math.min(125.6, 125.6 - (priorityMasteryPct / 100) * 125.6)
  );

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 px-4 pt-5 pb-6 sm:px-6">
      {/* HEADER: Kamp Petualang + 2 Circular 44x44px Action Buttons (Zen & Tambah Materi) */}
      <div className="flex items-center justify-between gap-4 pt-1 pb-1">
        <div className="min-w-0">
          <div className="flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--highlight)]">
            <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">Kamp Petualang · {playerRank.fullLabel}</span>
          </div>
          <h1 className="mt-0.5 text-[26px] sm:text-[32px] font-bold tracking-tight leading-tight text-[var(--text-primary)]">
            {modules.length === 0 ? "Siap Mulai Ekspedisi?" : "Ekspedisi Hari Ini"}
          </h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {onToggleZen && (
            <button
              type="button"
              onClick={() => {
                playTick();
                onToggleZen();
              }}
              className="icon-circle-btn"
              aria-label="Aktifkan Mode Zen (Z)"
              title="Mode Fokus Zen (Z)"
            >
              <SlidersVertical className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              playTick();
              onOpenUploadHub();
            }}
            className="icon-circle-btn"
            aria-label="Tambah materi baru"
            title="Tambah Materi Baru"
          >
            <PlusSquare className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* BARIS 1: Grid 2 Kolom Sejajar di Mobile & Desktop (Monster Lupa & Ketahanan Benteng) */}
      <section className="grid grid-cols-2 gap-3.5">
        {/* Kiri: Circular Progress Ring (Kartu Due / Monster Lupa -> Flashcard) */}
        <button
          type="button"
          onClick={() => {
            playTick();
            onStartTodaySession();
          }}
          className="bento-card rpg-frame bento-card-interactive flex min-h-[168px] sm:min-h-[184px] flex-col justify-between p-4 sm:p-5 text-left"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="relative flex h-14 w-14 items-center justify-center">
              <svg className="h-14 w-14 -rotate-90" viewBox="0 0 56 56" aria-hidden="true">
                <circle
                  cx="28"
                  cy="28"
                  r="23"
                  fill="none"
                  stroke="var(--ring-track)"
                  strokeWidth="3.5"
                />
                <circle
                  cx="28"
                  cy="28"
                  r="23"
                  fill="none"
                  stroke="var(--ring-fill)"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeDasharray="144.5"
                  strokeDashoffset={dueRingOffset.toFixed(1)}
                />
              </svg>
              <span className="absolute text-lg font-bold tabular-nums text-[var(--text-primary)]">
                {metrics.dueCardsToday}
              </span>
            </div>
            <span
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--status-warn-soft)] text-[var(--status-warn)]"
              aria-hidden="true"
            >
              <Swords className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-4">
            <div className="text-[15px] font-semibold leading-snug text-[var(--text-primary)]">
              Monster Lupa
            </div>
            <div className="mt-1 truncate text-xs text-[var(--text-muted)]">
              {priorityMod
                ? `${priorityMod.title.split(" ")[0]} · Duel FSRS`
                : "Kartu siap disegarkan"}
            </div>
          </div>
        </button>

        {/* Kanan: Angka Besar Tabular (Ketahanan Benteng / Daya Ingat % -> Progres) */}
        <button
          type="button"
          onClick={() => {
            playTick();
            onOpenAnalytics();
          }}
          className="bento-card rpg-frame bento-card-interactive flex min-h-[168px] sm:min-h-[184px] flex-col justify-between p-4 sm:p-5 text-left"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-[32px] sm:text-[36px] font-bold tracking-tight tabular-nums leading-none text-[var(--text-primary)]">
                {metrics.overallRetentionPct}
              </span>
              <span className="text-sm font-medium text-[var(--text-muted)]">%</span>
            </div>
            <span
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--status-ok-soft)] text-[var(--status-ok)]"
              aria-hidden="true"
            >
              <ShieldCheck className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-4">
            <div className="text-[15px] font-semibold leading-snug text-[var(--text-primary)]">
              Ketahanan Benteng
            </div>
            <div className="mt-1 truncate text-xs text-[var(--text-muted)] tabular-nums">
              {metrics.avgStabilityDays > 0
                ? `Daya ingat ~${metrics.avgStabilityDays} hr · ${metrics.streakDays} hr streak`
                : `Daya ingat stabil · ${metrics.streakDays} hr`}
            </div>
          </div>
        </button>
      </section>

      {/* BARIS 2 (BENTO UTAMA): Dot-Matrix 3 Bulan + Divider + Misi Utama (1 Primary CTA) */}
      <section className="bento-card rpg-frame p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className="font-mono text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
            Jejak Ekspedisi 90 Hari
          </span>
          <span className="inline-flex items-center gap-1 font-mono text-xs font-medium tabular-nums text-[var(--status-warn)]">
            <Flame className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Streak {metrics.streakDays} Hari</span>
          </span>
        </div>

        {/* 3-Month Dot Matrix */}
        <div className="grid grid-cols-3 gap-3 sm:gap-6 border-b border-[var(--border-subtle)] pb-5">
          {metrics.dotMatrixMonths.map((month) => (
            <div key={month.name} className="flex flex-col items-center gap-2">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                {month.name}
              </span>
              <div
                className="grid grid-cols-7 gap-1.5"
                role="img"
                aria-label={`Jejak ekspedisi bulan ${month.name}`}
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

        {/* Misi Utama + 1 Primary CTA */}
        <div className="flex flex-col justify-between gap-4 pt-4 sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
              <svg className="h-12 w-12 -rotate-90" viewBox="0 0 48 48" aria-hidden="true">
                <circle
                  cx="24"
                  cy="24"
                  r="20"
                  fill="none"
                  stroke="var(--ring-track)"
                  strokeWidth="3"
                />
                <circle
                  cx="24"
                  cy="24"
                  r="20"
                  fill="none"
                  stroke="var(--highlight)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray="125.6"
                  strokeDashoffset={stageRingOffset.toFixed(1)}
                />
              </svg>
              <span className="absolute font-mono text-xs font-bold tabular-nums text-[var(--text-primary)]">
                {modules.length > 0 ? "R1" : "00"}
              </span>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[var(--highlight)]">
                  {modules.length === 0 ? "Mulai Cepat" : "Misi Utama"}
                </span>
                {modules.length > 0 && (
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {priorityMasteryPct}% ditaklukkan
                  </span>
                )}
              </div>
              <div className="mt-0.5 truncate text-[15px] font-semibold text-[var(--text-primary)]">
                {priorityMod?.title ?? "Belum ada wilayah belajar"}
              </div>
              <p className="mt-0.5 line-clamp-1 text-xs text-[var(--text-muted)]">
                {modules.length === 0
                  ? "Muat Modul Demo Instan atau unggah PDF/PPTX/Link YouTube."
                  : smartPlan.subtitle}
              </p>
            </div>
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
      </section>

      {/* BARIS 3 (.volume-fill-card): EXP Petualang & Liga -> RankLadderModal */}
      <button
        type="button"
        data-testid="home-rank-card"
        onClick={() => {
          playTick();
          onOpenRankLadder?.();
        }}
        className="bento-card bento-card-interactive volume-fill-card flex w-full items-center justify-between gap-4 px-4 sm:px-5 py-4 text-left"
      >
        <div
          className="volume-fill-bg"
          style={{ width: `${Math.max(6, playerRank.progressPct)}%` }}
        />
        <div className="relative z-10 flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--status-warn)]">
            <Award className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold text-[var(--text-primary)]">
              EXP Petualang · {playerRank.fullLabel}
            </div>
            <div className="mt-0.5 truncate text-xs text-[var(--text-muted)] tabular-nums">
              +{playerRank.xpToNext.toLocaleString("id-ID")} XP menuju {playerRank.nextLabel} · Freeze {gamification.streakFreezes}/{MAX_STREAK_FREEZES}
            </div>
          </div>
        </div>
        <div className="relative z-10 flex shrink-0 items-center gap-2.5">
          <div className="flex items-baseline gap-1">
            <span className="text-2xl font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
              {gamification.xp.toLocaleString("id-ID")}
            </span>
            <span className="font-mono text-xs text-[var(--text-muted)]">XP</span>
          </div>
          <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
        </div>
      </button>

      {/* BARIS 4: Papan Misi Hari Ini + 2 Portal Cepat (Boss Bab & Api Unggun) */}
      <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-12">
        {/* Papan Misi Hari Ini */}
        <div
          data-testid="daily-quests-card"
          className="bento-card rpg-frame p-4 sm:p-5 sm:col-span-8 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <ScrollText className="h-4 w-4 text-[var(--highlight)]" aria-hidden="true" />
              <span>Papan Misi Hari Ini</span>
            </h2>
            <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
              {questsDoneCount} / {questItems.length} ·{" "}
              <strong className="text-[var(--status-ok)]">
                {questsToday.rewardClaimed ? "Diklaim" : "+50 XP"}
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
                className={`flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2 text-left text-xs transition-colors ${
                  q.done
                    ? "border-[var(--border-subtle)] bg-[var(--surface-elevated)]/60 text-[var(--text-muted)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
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

          <div className="pt-1">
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
        </div>

        {/* 2 Portal Cepat: Boss Bab & Api Unggun */}
        <div className="grid grid-cols-2 gap-3 sm:col-span-4 sm:grid-cols-1">
          <button
            type="button"
            onClick={() => {
              playTick();
              onStartBossFight?.(metrics.priorityModuleId ?? modules[0]?.id);
            }}
            className="bento-card bento-card-interactive flex items-center justify-between gap-3 p-4 text-left"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="font-mono text-[10px] font-medium uppercase text-[var(--status-danger)]">
                Gerbang Boss
              </div>
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                Boss Bab
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Rank S/A/B · +50 XP
              </div>
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
              <Skull className="h-5 w-5" aria-hidden="true" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              playTick();
              if (onOpenCampfire) onOpenCampfire();
              else onStartBlitz?.(metrics.priorityModuleId ?? modules[0]?.id);
            }}
            className="bento-card bento-card-interactive flex items-center justify-between gap-3 p-4 text-left"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="font-mono text-[10px] font-medium uppercase text-[var(--status-warn)]">
                Perkemahan
              </div>
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                Api Unggun
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Podcast, Blurting, H-1
              </div>
            </div>
            <div className="campfire-flicker flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--status-warn-soft)] text-[var(--status-warn)]">
              <Flame className="h-5 w-5" aria-hidden="true" />
            </div>
          </button>
        </div>
      </section>

      {/* Secondary Utility Strip (Blitz 60s · Tryout CBT · Jadwal .ics) */}
      {modules.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="home-blitz-btn"
            onClick={() => {
              playTick();
              onStartBlitz?.(metrics.priorityModuleId ?? modules[0]?.id);
            }}
            className="btn-secondary min-h-[38px] px-3 text-xs"
          >
            <Timer className="h-3.5 w-3.5 text-[var(--status-warn)]" aria-hidden="true" />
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
            className="btn-secondary min-h-[38px] px-3 text-xs"
          >
            <Shield className="h-3.5 w-3.5 text-[var(--highlight)]" aria-hidden="true" />
            <span>Tryout CBT</span>
          </button>
          <div className="relative">
            <button
              type="button"
              data-testid="calendar-ics-trigger"
              aria-expanded={calendarOpen}
              aria-controls="calendar-ics-popover"
              onClick={() => {
                playTick();
                setCalendarOpen((o) => !o);
              }}
              className="btn-secondary min-h-[38px] px-3 text-xs"
            >
              <CalendarPlus className="h-3.5 w-3.5 text-[var(--highlight)]" aria-hidden="true" />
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
                  id="calendar-ics-popover"
                  data-testid="calendar-ics-popover"
                  className="bento-card fixed inset-x-4 bottom-28 z-50 max-w-[calc(100vw-2rem)] p-4 shadow-2xl space-y-3 sm:absolute sm:inset-auto sm:left-0 sm:top-11 sm:w-72"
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
      )}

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
            className="game-btn-emerald inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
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

      {/* BARIS 5: Grid Stage & Modul */}
      <section className="space-y-3 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Stage &amp; Wilayah Modul ({modules.length})
            </h2>
          </div>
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
              Belum ada stage materi tersimpan
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Unggah materi baru atau muat Modul Demo di atas untuk mulai bermain &amp; belajar.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
                  className="bento-card rpg-frame flex flex-col justify-between gap-3.5 p-4"
                >
                  <button
                    type="button"
                    onClick={() => onSelectModule(mod.id, true)}
                    className="min-w-0 text-left group"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[11px] font-medium text-[var(--text-muted)]">
                          STAGE {String(idx + 1).padStart(2, "0")}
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
