"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  Download,
  FileUp,
  Flame,
  Folder,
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
  TrendingUp,
  Trophy,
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
import {
  AnimatedProgressBar,
  AnimatedProgressRing,
} from "@/components/common/MotionPrimitives";
import {
  DeleteModuleConfirmModal,
  EditModuleModal,
} from "@/components/common/ModuleManageModals";
import { RankBadge } from "@/components/common/RankBadge";
import { CbtTryoutModal } from "@/components/modes/CbtTryoutModal";
import { getPlayerRankProgress } from "@/lib/gamification/ranks";
import {
  computeBacklogRecovery,
  computeExamPlans,
  type BacklogSummary,
  type ExamPlanItem,
} from "@/lib/cognitive/examPlanner";
import { playTick } from "@/lib/audio/soundEngine";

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

function getModuleRank(masteryPct: number): {
  label: string;
  color: string;
  bg: string;
} {
  if (masteryPct >= 95) {
    return {
      label: "Diamond",
      color: "#38BDF8",
      bg: "rgba(56, 189, 248, 0.16)",
    };
  }
  if (masteryPct >= 80) {
    return {
      label: "Gold",
      color: "#F59E0B",
      bg: "rgba(245, 158, 11, 0.16)",
    };
  }
  if (masteryPct >= 55) {
    return {
      label: "Silver",
      color: "#CBD5E1",
      bg: "rgba(203, 213, 225, 0.14)",
    };
  }
  if (masteryPct >= 25) {
    return {
      label: "Bronze",
      color: "#D97706",
      bg: "rgba(217, 119, 6, 0.14)",
    };
  }
  return {
    label: "Pemula",
    color: "#94A3B8",
    bg: "rgba(148, 163, 184, 0.12)",
  };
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

const ACHIEVEMENT_MEDALS = [
  {
    id: "first-boss",
    title: "Penakluk Boss",
    hint: "Kalahkan 1 Boss Fight",
    color: "#38BDF8",
  },
  {
    id: "blitz-champion",
    title: "Juara Blitz",
    hint: "Cetak rekor Blitz 60s",
    color: "#F59E0B",
  },
  {
    id: "quest-master",
    title: "Master Misi",
    hint: "Tuntaskan 3/3 Daily Quests",
    color: "#22C55E",
  },
  {
    id: "mastery-pioneer",
    title: "Perintis Mastery",
    hint: "Kuasai node di Skill Tree",
    color: "#A855F7",
  },
] as const;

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
        if (active) setMetrics(res);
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

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-7">
      {/* Primary Action Hero: Clean Game Command Center */}
      <section className="game-hud-card rounded-2xl border border-[var(--border-strong)]/90 bg-[var(--surface-panel)] p-6 sm:p-7">
        {/* Subtle RPG HUD Corner Brackets */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-3 h-3 w-3 rounded-tl border-l-2 border-t-2 border-[#38BDF8]/45"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-3 top-3 h-3 w-3 rounded-tr border-r-2 border-t-2 border-[#38BDF8]/45"
        />

        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-3 min-w-0">
            <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--highlight)]">
              <Sparkles className="h-3 w-3" />
              <span>Focus Home · AlbetLearn.ai</span>
            </div>

            <div>
              <h1 className="text-2xl font-black tracking-tight text-[var(--text-primary)] sm:text-3xl">
                {modules.length === 0
                  ? "Siap Mulai Belajar?"
                  : "Lanjut Belajar · 3 Menit"}
              </h1>
              <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-[var(--text-secondary)]">
                {modules.length === 0
                  ? "Unggah PDF, DOCX, atau slide PPTX — atau coba Modul Demo Instan dalam 1 klik."
                  : smartPlan.subtitle}
              </p>
            </div>

            {/* Clean Inline Telemetry Strip (replaces 4 heavy stacked stat boxes) */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                <CalendarClock className="h-3.5 w-3.5 text-[var(--highlight)]" />
                <strong className="font-mono text-[var(--text-primary)]">
                  {metrics.dueCardsToday}
                </strong>
                <span>kartu siap</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                <Flame className="h-3.5 w-3.5 text-[#f59e0b]" />
                <strong className="font-mono text-[var(--text-primary)]">
                  {metrics.streakDays} hr
                </strong>
                <span>streak</span>
                <span
                  title="Pelindung streak otomatis"
                  className="inline-flex items-center gap-0.5 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--highlight)]"
                >
                  <Shield className="h-2.5 w-2.5" />
                  {gamification.streakFreezes}/{MAX_STREAK_FREEZES}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                <TrendingUp className="h-3.5 w-3.5 text-[#22c55e]" />
                <strong className="font-mono text-[var(--text-primary)]">
                  {metrics.avgStabilityDays} hr
                </strong>
                <span>daya ingat</span>
              </span>
              {metrics.misconceptionNodes > 0 && (
                <span className="inline-flex items-center gap-1 font-semibold text-[#ef4444]">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>{metrics.misconceptionNodes} perlu koreksi</span>
                </span>
              )}
              {modules.length > 0 && (
                <div className="relative">
                  <button
                    type="button"
                    data-testid="calendar-ics-trigger"
                    onClick={() => {
                      playTick();
                      setCalendarOpen((o) => !o);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--highlight)] transition-colors hover:border-[var(--highlight)]"
                  >
                    <CalendarPlus className="h-3 w-3" />
                    <span>Pengingat Kalender</span>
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
                        className="absolute left-0 top-8 z-50 w-72 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-4 shadow-2xl space-y-3"
                      >
                        <div>
                          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--highlight)]">
                            Jadwal Review FSRS (.ics)
                          </div>
                          <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                            Pasang alarm review otomatis (H+2, H+4, H+7) langsung ke
                            Google Calendar / HP tanpa perlu notifikasi browser.
                          </p>
                        </div>

                        <div>
                          <label
                            htmlFor="exam-date-ics"
                            className="text-[11px] font-bold text-[var(--text-primary)]"
                          >
                            Tanggal Ujian (Opsional)
                          </label>
                          <input
                            id="exam-date-ics"
                            type="date"
                            value={examDateInput}
                            onChange={(e) => setExamDateInput(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                          />
                        </div>

                        <button
                          type="button"
                          data-testid="download-ics-btn"
                          onClick={handleExportCalendarIcs}
                          className="game-btn-primary inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-black"
                        >
                          <CalendarPlus className="h-3.5 w-3.5" />
                          <span>Unduh ke Kalender HP (.ics)</span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Focused Action Stack: 1 Primary CTA + 3-Pill Arcade Row (Boss · Blitz · CBT) */}
          <div className="flex flex-col gap-2.5 lg:shrink-0 lg:min-w-[290px]">
            {modules.length > 0 ? (
              <>
                <button
                  type="button"
                  data-testid="smart-continue-btn"
                  onClick={handleSmartContinue}
                  className="game-btn-primary inline-flex items-center justify-center gap-2.5 rounded-xl px-5 py-3.5 text-sm font-black tracking-wide"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>Lanjut Belajar · 3 Menit</span>
                </button>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      playTick();
                      onStartBossFight?.(
                        metrics.priorityModuleId ?? modules[0]?.id
                      );
                    }}
                    className="game-btn-cyan inline-flex items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-[11px] font-extrabold"
                  >
                    <Swords className="h-3.5 w-3.5 shrink-0" />
                    <span>Boss Fight</span>
                  </button>
                  <button
                    type="button"
                    data-testid="home-blitz-btn"
                    onClick={() => {
                      playTick();
                      onStartBlitz?.(
                        metrics.priorityModuleId ?? modules[0]?.id
                      );
                    }}
                    className="game-btn-amber inline-flex items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-[11px] font-black"
                  >
                    <Timer className="h-3.5 w-3.5 shrink-0" />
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
                    className="game-btn-surface inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-2.5 py-2 text-[11px] font-extrabold text-[var(--text-primary)] hover:border-[var(--highlight)]"
                  >
                    <Shield className="h-3.5 w-3.5 shrink-0 text-[var(--highlight)]" />
                    <span className="sm:hidden">Tryout</span>
                    <span className="hidden sm:inline">Tryout CBT</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    playTick();
                    onStartTodaySession();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 py-0.5 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:text-[var(--highlight)]"
                >
                  <Zap className="h-3.5 w-3.5 text-[var(--highlight)]" />
                  <span>Mulai Sesi Hari Ini (Semua Modul)</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={loadingDemo}
                  onClick={() => void handleDemoClick()}
                  className="game-btn-primary inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3.5 text-sm font-black disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>
                    {loadingDemo ? "Memuat Demo..." : "Muat Modul Demo Instan"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onOpenUploadHub}
                  className="game-btn-surface inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-4 py-2.5 text-xs font-bold text-[var(--text-primary)] hover:border-[var(--highlight)]"
                >
                  <FileUp className="h-3.5 w-3.5" />
                  <span>Upload Materi Sendiri</span>
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {calendarNotice && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--highlight)]/45 bg-[var(--accent-soft)] px-4 py-2.5 text-xs font-semibold text-[var(--text-primary)]">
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

      {/* Sleek Competitive Game Rank Ribbon (Iron III -> Mythic) */}
      <section
        data-testid="home-rank-card"
        className="game-hud-card rounded-2xl border px-4 py-3 transition-colors"
        style={{
          borderColor: playerRank.tier.borderColor,
          background: playerRank.tier.bgTint,
        }}
      >
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <RankBadge
              tierId={playerRank.tier.id}
              division={playerRank.division}
              mythicStars={playerRank.mythicStars}
              size="sm"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span
                  className="text-sm font-black tracking-tight"
                  style={{ color: playerRank.tier.accentColor }}
                >
                  {playerRank.fullLabel}
                </span>
                <span className="rounded bg-[var(--surface-bg)]/85 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--text-primary)]">
                  {playerRank.lp}/100 LP
                </span>
                <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                  {playerRank.tier.indonesianTitle}
                </span>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <div className="h-1.5 max-w-[240px] flex-1 overflow-hidden rounded-full bg-[var(--surface-bg)]/85">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${Math.max(4, playerRank.progressPct)}%`,
                      background: `linear-gradient(90deg, ${playerRank.tier.color}, ${playerRank.tier.accentColor})`,
                    }}
                  />
                </div>
                <span className="font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
                  +{playerRank.xpToNext} XP → {playerRank.nextLabel}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            data-testid="open-rank-ladder-btn"
            onClick={() => {
              playTick();
              onOpenRankLadder?.();
            }}
            className="game-btn-surface inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-3 py-1.5 text-xs font-extrabold text-[var(--text-primary)] hover:border-[var(--highlight)]"
          >
            <Trophy className="h-3.5 w-3.5 text-amber-400" />
            <span>Tangga Rank</span>
          </button>
        </div>
      </section>

      {/* Exam Countdown Daily Plan (appears whenever a module has an upcoming examDate) */}
      {metrics.examPlans.length > 0 && (
        <section
          data-testid="exam-countdown-planner"
          className="rounded-2xl border border-[var(--highlight)]/45 bg-[var(--surface-panel)] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-[var(--highlight)]" />
              <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
                Rencana Belajar Mundur Ujian (H-X)
              </h2>
            </div>
            <span className="font-mono text-[10px] font-bold text-[var(--highlight)]">
              Jadwal FSRS otomatis dipadatkan sebelum hari H
            </span>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            {metrics.examPlans.slice(0, 4).map((plan) => (
              <div
                key={plan.moduleId}
                className="flex flex-col justify-between gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-extrabold text-[var(--text-primary)]">
                      {plan.moduleTitle}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                      Target hari ini:{" "}
                      <strong className="text-[var(--text-primary)]">
                        {plan.dailyCardTarget} kartu · {plan.dailyNodeTarget} bab
                        {plan.dailyQuizTarget > 0
                          ? ` · ${plan.dailyQuizTarget} soal`
                          : ""}
                      </strong>{" "}
                      (~{plan.estimatedMinutes} mnt)
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-lg border px-2 py-0.5 font-mono text-[11px] font-black ${
                      plan.urgency === "critical"
                        ? "border-rose-500/50 bg-rose-500/15 text-rose-400"
                        : plan.urgency === "soon"
                        ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                        : "border-sky-500/50 bg-sky-500/15 text-sky-300"
                    }`}
                  >
                    {plan.daysLeft === 0 ? "HARI H!" : `H-${plan.daysLeft}`}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                    Kesiapan: {plan.readinessPct}% · Ujian {plan.examDate}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        playTick();
                        setCbtInitialScope(`mod:${plan.moduleId}`);
                        setCbtModalOpen(true);
                      }}
                      className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface-panel)] px-2 py-1 text-[11px] font-bold text-[var(--text-primary)] hover:border-[var(--highlight)]"
                    >
                      Tryout
                    </button>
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
                      className="game-btn-cyan inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-extrabold"
                    >
                      <span>Kejar Target</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Smart Backlog Recovery Banner (Anti-Guilt when >= 15 cards are due) */}
      {metrics.backlog.isOverwhelmed && onStartBacklogRecovery && (
        <section
          data-testid="backlog-recovery-banner"
          className="flex flex-col gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="space-y-0.5">
            <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-emerald-400">
              Mode Cicil Ringan · Smart Backlog Recovery
            </div>
            <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
              Ada {metrics.backlog.totalDue} kartu menumpuk — santai, cicil{" "}
              {metrics.backlog.recommendedBatchSize} kartu terpenting dulu (~
              {metrics.backlog.estimatedMinutes} mnt)
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Sistem otomatis memilih kartu paling rawan lupa &amp; terdekat dengan ujian agar kamu bisa mulai tanpa stres.
            </p>
          </div>
          <button
            type="button"
            data-testid="backlog-recovery-btn"
            onClick={() => {
              playTick();
              onStartBacklogRecovery(metrics.backlog.recommendedBatchSize);
            }}
            className="game-btn-emerald inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-extrabold"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Cicil {metrics.backlog.recommendedBatchSize} Kartu</span>
          </button>
        </section>
      )}

      {/* Subtle Guest Data Safety Banner (protects guest progress when XP >= 100 or modules >= 2) */}
      {showGuestSafetyBanner && (
        <section
          data-testid="guest-safety-banner"
          className="flex flex-col gap-3 rounded-2xl border border-[#f59e0b]/45 bg-[#f59e0b]/10 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-center gap-2.5 text-xs text-[var(--text-primary)]">
            <Shield className="h-4 w-4 shrink-0 text-[#f59e0b]" />
            <span>
              <strong>Amankan progres belajarmu:</strong> Data Mode Tamu hanya
              tersimpan di browser ini. Login Google gratis atau unduh Backup JSON.
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => openAuthModal("login")}
              className="rounded-lg border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-3 py-1.5 text-[11px] font-bold text-[var(--accent-fg)]"
            >
              Login Google
            </button>
            <button
              type="button"
              onClick={() => void exportAlbetLearnBackup()}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--text-primary)]"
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

      {/* Klinik Salah (Revenge Mode) — Appears when user has past wrong quiz items */}
      {metrics.revengeQuizCount > 0 && onStartRevenge && (
        <section
          data-testid="revenge-mode-card"
          className="flex flex-col gap-3 rounded-2xl border border-[#ef4444]/45 bg-[rgba(239,68,68,0.08)] p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#ef4444]/40 bg-[#ef4444]/15 text-[#ef4444]">
              <Swords className="h-5 w-5" />
            </div>
            <div>
              <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#ef4444]">
                Klinik Salah · Revenge Mode
              </div>
              <h2 className="mt-0.5 text-sm font-extrabold text-[var(--text-primary)]">
                {metrics.revengeQuizCount} soal pernah salah menunggu ditaklukkan
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Jawab benar untuk melunasi catatan salah &amp; klaim bonus +15 XP per
                soal.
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
            className="game-btn-crimson inline-flex shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold"
          >
            <Zap className="h-3.5 w-3.5" />
            <span>Balas Sekarang!</span>
          </button>
        </section>
      )}

      {/* Daily Quests (RPG Quest Board) */}
      <section
        data-testid="daily-quests-card"
        className="game-hud-card rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <AnimatedProgressRing
              percent={questOverallPct}
              size={46}
              strokeWidth={4}
              label={`${questsDoneCount}/3`}
            />
            <div>
              <div className="flex items-center gap-2">
                <Target className="h-4 w-4 text-[var(--highlight)]" />
                <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
                  Daily Quests · Misi Harian
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                {questsToday.rewardClaimed
                  ? "Semua 3 misi hari ini tuntas! Bonus +50 XP & +1 Streak Freeze telah diklaim."
                  : "Selesaikan 3/3 misi hari ini untuk bonus +50 XP & +1 Streak Freeze."}
              </p>
            </div>
          </div>

          <span
            className={`rounded-lg border px-2.5 py-1 font-mono text-[10px] font-bold uppercase ${
              questsToday.rewardClaimed
                ? "border-[#22c55e]/50 bg-[#22c55e]/15 text-[#22c55e]"
                : "border-[var(--highlight)]/40 bg-[var(--accent-soft)] text-[var(--highlight)]"
            }`}
          >
            {questsToday.rewardClaimed
              ? "3/3 Selesai · Diklaim"
              : "Reward: +50 XP + 1 Freeze"}
          </span>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {questItems.map((quest) => {
            const pct = Math.round((quest.current / quest.target) * 100);
            const canLaunch = !quest.done && modules.length > 0;
            const handleLaunchQuest = () => {
              if (!canLaunch) return;
              playTick();
              const targetModId = metrics.priorityModuleId ?? modules[0]?.id;
              if (quest.id === "cards") {
                if (onSmartContinue) onSmartContinue("recall", targetModId);
                else onStartTodaySession();
              } else if (quest.id === "quiz") {
                if (onSmartContinue) onSmartContinue("quiz", targetModId);
                else if (targetModId) onSelectModule(targetModId, true);
              } else if (targetModId) {
                onSelectModule(targetModId, true);
              }
            };
            return (
              <button
                key={quest.id}
                type="button"
                disabled={!canLaunch}
                onClick={handleLaunchQuest}
                className={`group rounded-xl border p-3.5 space-y-2 text-left transition-all ${
                  quest.done
                    ? "border-[#22c55e]/45 bg-[#22c55e]/8 cursor-default"
                    : canLaunch
                    ? "border-[var(--border-subtle)] bg-[var(--surface-bg)] hover:border-[var(--highlight)]/70 hover:bg-[var(--surface-elevated)] cursor-pointer"
                    : "border-[var(--border-subtle)] bg-[var(--surface-bg)] opacity-80 cursor-default"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[var(--text-primary)] leading-snug">
                    {quest.label}
                  </span>
                  {quest.done ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#22c55e]" />
                  ) : (
                    <span className="shrink-0 font-mono text-[11px] font-bold text-[var(--highlight)]">
                      {quest.current}/{quest.target}
                    </span>
                  )}
                </div>
                <AnimatedProgressBar
                  percent={pct}
                  heightClass="h-1.5"
                  colorClass={
                    quest.done
                      ? "bg-[#22c55e]"
                      : "bg-gradient-to-r from-[#2563eb] to-[#38bdf8]"
                  }
                />
                {canLaunch && (
                  <div className="inline-flex items-center gap-1 text-[10px] font-bold text-[var(--highlight)] opacity-80 group-hover:opacity-100">
                    <span>Kerjakan sekarang</span>
                    <ArrowRight className="h-2.5 w-2.5" />
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Compact Trophy & Achievement Shelf */}
        <div
          data-testid="trophy-shelf"
          className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)]/70 pt-3.5"
        >
          <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mr-1">
            <Trophy className="h-3 w-3 text-[#f59e0b]" />
            <span>Trofi ({(gamification.earnedBadges ?? []).length}/{ACHIEVEMENT_MEDALS.length})</span>
          </span>
          {ACHIEVEMENT_MEDALS.map((medal) => {
            const unlocked = (gamification.earnedBadges ?? []).includes(
              medal.id
            );
            return (
              <span
                key={medal.id}
                title={unlocked ? `${medal.title} — Terbuka!` : `${medal.title}: ${medal.hint}`}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 font-mono text-[10px] font-bold transition-all ${
                  unlocked
                    ? "bg-[var(--surface-bg)] text-[var(--text-primary)] shadow-sm"
                    : "border-[var(--border-subtle)]/70 bg-[var(--surface-bg)]/40 text-[var(--text-muted)] opacity-60"
                }`}
                style={
                  unlocked
                    ? {
                        borderColor: `${medal.color}88`,
                        boxShadow: `0 0 10px ${medal.color}28`,
                      }
                    : undefined
                }
              >
                <Award
                  className="h-3 w-3 shrink-0"
                  style={{ color: unlocked ? medal.color : "currentColor" }}
                />
                <span>{medal.title}</span>
              </span>
            );
          })}
        </div>
      </section>

      {/* Module Library Quick Grid + Folder Filter + Delete/Edit/Pin + Freshness & Rank */}
      <section className="game-hud-card rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Daftar Modul Anda ({modules.length})
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Pantau pangkat, segarkan ingatan yang mulai pudar, atau atur &amp;
              hapus materi kapan saja.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenUploadHub}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>Tambah Modul</span>
          </button>
        </div>

        {/* Folder & Pin Filter Pills */}
        {(existingFolders.length > 0 || hasPinned) && (
          <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                playTick();
                setSelectedFolder("all");
              }}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                selectedFolder === "all"
                  ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                  : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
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
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  selectedFolder === "__pinned__"
                    ? "border-[var(--highlight)] bg-[var(--accent-soft)] text-[var(--highlight)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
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
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  selectedFolder === folderName
                    ? "border-[var(--highlight)] bg-[var(--accent-soft)] text-[var(--highlight)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Folder className="h-3 w-3" />
                <span>{folderName}</span>
              </button>
            ))}
          </div>
        )}

        {modules.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface-bg)] p-8 text-center">
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              Pustaka belajar masih kosong
            </p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Klik &ldquo;Upload Materi&rdquo; atau &ldquo;Muat Modul Demo
              Instan&rdquo; di atas untuk memulai.
            </p>
          </div>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {filteredModules.map((mod) => {
              const masteryPct = metrics.masteryByModule[mod.id] ?? 0;
              const freshnessPct = metrics.freshnessByModule[mod.id] ?? 55;
              const rank = getModuleRank(masteryPct);
              const freshness = getFreshnessMeta(freshnessPct);
              const blitzBest = gamification.blitzBestScores?.[mod.id] ?? 0;
              const domainMeta =
                SUBJECT_PROFILES[mod.subjectDomain ?? "conceptual"] ??
                SUBJECT_PROFILES.conceptual;

              return (
                <article
                  key={mod.id}
                  data-testid={`module-card-${mod.id}`}
                  className={`game-card-foil group flex flex-col justify-between rounded-xl border bg-[var(--surface-bg)] p-4 transition-all hover:-translate-y-0.5 ${
                    mod.pinned
                      ? "border-[var(--highlight)]/70"
                      : "border-[var(--border-subtle)] hover:border-[var(--highlight)]"
                  }`}
                >
                  <div>
                    {/* Top Badges + Manage Actions (Pin / Edit / Delete) */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase"
                          style={{
                            color: rank.color,
                            backgroundColor: rank.bg,
                          }}
                        >
                          <Award className="h-2.5 w-2.5" />
                          {rank.label}
                        </span>
                        <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                          {domainMeta.shortLabel}
                        </span>
                        {mod.folder && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-[var(--highlight)]/30 bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--highlight)]">
                            <Folder className="h-2.5 w-2.5" />
                            {mod.folder}
                          </span>
                        )}
                        {blitzBest > 0 && (
                          <span
                            title="Rekor Pribadi Blitz 60 Detik"
                            className="inline-flex items-center gap-1 rounded-md border border-[#f59e0b]/40 bg-[#f59e0b]/12 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#f59e0b]"
                          >
                            <Trophy className="h-2.5 w-2.5" />
                            PB {blitzBest}
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleShareModule(mod)}
                          aria-label={`Bagikan materi ${mod.title}`}
                          title="Bagikan Modul ke Teman (.albetlearn.json)"
                          className="rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--highlight)]"
                        >
                          <Share2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleTogglePin(mod)}
                          aria-label={
                            mod.pinned
                              ? `Lepas sematan ${mod.title}`
                              : `Sematkan ${mod.title}`
                          }
                          title={mod.pinned ? "Lepas Sematan" : "Sematkan di Atas"}
                          className={`rounded-lg p-1.5 transition-colors ${
                            mod.pinned
                              ? "bg-[var(--accent-soft)] text-[var(--highlight)]"
                              : "text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            playTick();
                            setEditTarget(mod);
                          }}
                          aria-label={`Edit materi ${mod.title}`}
                          title="Ganti Nama & Folder"
                          className="rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            playTick();
                            setDeleteTarget(mod);
                          }}
                          aria-label={`Hapus materi ${mod.title}`}
                          title="Hapus Materi"
                          className="rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[#ef4444]/15 hover:text-[#ef4444]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Clickable Module Title & 1-Line Summary */}
                    <button
                      type="button"
                      onClick={() => onSelectModule(mod.id, true)}
                      className="mt-3 block w-full text-left"
                    >
                      <h3 className="text-sm font-extrabold text-[var(--text-primary)] transition-colors group-hover:text-[var(--highlight)] line-clamp-1">
                        {mod.title}
                      </h3>
                      <p className="mt-1 text-xs text-[var(--text-secondary)] line-clamp-1">
                        {mod.summary}
                      </p>
                    </button>
                  </div>

                  {/* Clean Progress + Freshness + Action Row */}
                  <div className="mt-4 space-y-2.5 pt-1">
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: freshness.color }}
                        />
                        <span style={{ color: freshness.color }}>
                          Memori {freshnessPct}% · {freshness.label}
                        </span>
                      </span>
                      <span className="font-bold text-[var(--text-primary)]">
                        Paham {masteryPct}%
                      </span>
                    </div>

                    <AnimatedProgressBar
                      percent={Math.max(4, masteryPct)}
                      heightClass="h-1.5"
                    />

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="font-mono text-[10px] text-[var(--text-muted)]">
                        {mod.nodeCount} konsep · {mod.flashcardCount} kartu
                      </span>

                      <div className="flex items-center gap-1.5">
                        {freshness.needsRefresh && onQuickRefreshModule && (
                          <button
                            type="button"
                            onClick={() => {
                              playTick();
                              onQuickRefreshModule(mod.id);
                            }}
                            className="game-btn-cyan inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-mono text-[10px] font-extrabold"
                          >
                            <RefreshCw className="h-2.5 w-2.5" />
                            <span>Segarkan</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onSelectModule(mod.id, true)}
                          className="game-btn-surface inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3 py-1 text-[11px] font-extrabold text-[var(--text-primary)] hover:border-[var(--highlight)]"
                        >
                          <span>Belajar</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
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
