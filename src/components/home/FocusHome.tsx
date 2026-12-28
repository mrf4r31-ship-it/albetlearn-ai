"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  FileUp,
  Flame,
  Layers,
  Play,
  Shield,
  Sparkles,
  Swords,
  Target,
  TrendingUp,
  Zap,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type Flashcard,
  type StudyLog,
  type StudyModule,
} from "@/lib/db/dexie";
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
import { playTick } from "@/lib/audio/soundEngine";

export type QuickContinueTarget = "recall" | "graph" | "quiz";

interface FocusHomeProps {
  modules: StudyModule[];
  onStartTodaySession: () => void;
  onSmartContinue?: (target: QuickContinueTarget, moduleId?: string) => void;
  onStartBossFight?: (moduleId?: string) => void;
  onSelectModule: (moduleId: string, navigateToWorkspace?: boolean) => void;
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
  priorityModuleId: string | null;
  activeLearningNodeCount: number;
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

export function FocusHome({
  modules,
  onStartTodaySession,
  onSmartContinue,
  onStartBossFight,
  onSelectModule,
  onOpenUploadHub,
  onOpenAnalytics,
  onQuickLoadDemo,
}: FocusHomeProps) {
  const gamification = useSettingsStore((s) => s.gamification);

  const [metrics, setMetrics] = useState<HomeMetrics>({
    dueCardsToday: 0,
    misconceptionNodes: 0,
    avgStabilityDays: 0,
    streakDays: 0,
    masteryByModule: {},
    priorityModuleId: null,
    activeLearningNodeCount: 0,
  });
  const [loadingDemo, setLoadingDemo] = useState(false);

  const loadMetrics = useCallback(async () => {
    await db.open();
    const [cards, nodes, logs]: [Flashcard[], ConceptNode[], StudyLog[]] =
      await Promise.all([
        db.flashcards.toArray(),
        db.nodes.toArray(),
        db.studyLogs.toArray(),
      ]);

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

    const priorityModuleId =
      activeLearningNodes[0]?.moduleId ?? modules[0]?.id ?? null;

    return {
      dueCardsToday,
      misconceptionNodes,
      avgStabilityDays,
      streakDays: Math.max(computeStreakDays(logs), gamification.streakDays),
      masteryByModule,
      priorityModuleId,
      activeLearningNodeCount: activeLearningNodes.length,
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
        badge: "Prioritas · Flashcard Jatuh Tempo",
        subtitle: `${metrics.dueCardsToday} kartu FSRS & ${metrics.misconceptionNodes} miskonsepsi siap ditinjau kilat.`,
      };
    }
    if (metrics.activeLearningNodeCount > 0) {
      return {
        target: "graph",
        badge: "Prioritas · Skill Tree Aktif",
        subtitle: `${metrics.activeLearningNodeCount} node konsep aktif menunggu dikuasai di Peta Belajar.`,
      };
    }
    return {
      target: "quiz",
      badge: "Prioritas · Kuis Adaptif Cepat",
      subtitle: "Uji ketajaman ingatan Anda lewat sesi kuis singkat berhadiah XP.",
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

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 px-4 py-6 sm:px-8 sm:py-7">
      {/* Primary Action Hero: "Lanjut Belajar · 3 Menit" */}
      <section className="rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--surface-panel)] p-5 sm:p-7 shadow-lg shadow-blue-950/15">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--highlight)]">
                <Sparkles className="h-3 w-3" />
                <span>Focus Home · AlbetLearn.ai</span>
              </span>
              {modules.length > 0 && (
                <span className="rounded-md border border-[var(--highlight)]/35 bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--highlight)]">
                  {smartPlan.badge}
                </span>
              )}
            </div>

            <h1 className="text-2xl font-black tracking-tight text-[var(--text-primary)] sm:text-3xl">
              {modules.length === 0
                ? "Siap Memulai Belajar Adaptif?"
                : "Lanjut Belajar · 3 Menit"}
            </h1>
            <p className="max-w-xl text-sm text-[var(--text-secondary)]">
              {modules.length === 0
                ? "Unggah PDF (teks/scan OCR), DOCX, slide PPTX, atau muat Modul Demo Instan untuk merasakan belajar adaptif berbasis bukti."
                : smartPlan.subtitle}
            </p>
          </div>

          <div className="flex flex-col gap-2 lg:shrink-0 lg:min-w-[240px]">
            {modules.length > 0 ? (
              <>
                <button
                  type="button"
                  data-testid="smart-continue-btn"
                  onClick={handleSmartContinue}
                  className="inline-flex items-center justify-center gap-2.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-5 py-3.5 text-sm font-black text-[var(--accent-fg)] shadow-md shadow-blue-950/25 transition-opacity hover:opacity-90"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>Lanjut Belajar · 3 Menit</span>
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      playTick();
                      onStartTodaySession();
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-3 py-2 text-xs font-bold text-[var(--text-primary)] hover:border-[var(--highlight)]"
                  >
                    <Zap className="h-3.5 w-3.5 text-[var(--highlight)]" />
                    <span>Mulai Sesi Hari Ini</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playTick();
                      onStartBossFight?.(
                        metrics.priorityModuleId ?? modules[0]?.id
                      );
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--highlight)]/45 bg-[var(--accent-soft)] px-3 py-2 text-xs font-bold text-[var(--highlight)] hover:bg-[var(--accent-bg)] hover:text-[var(--accent-fg)]"
                  >
                    <Swords className="h-3.5 w-3.5" />
                    <span>Boss Fight</span>
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                disabled={loadingDemo}
                onClick={() => void handleDemoClick()}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-5 py-3.5 text-sm font-black text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                <span>
                  {loadingDemo ? "Memuat Demo..." : "Muat Modul Demo Instan"}
                </span>
              </button>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onOpenUploadHub}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <FileUp className="h-3.5 w-3.5" />
                <span>Upload Materi</span>
              </button>
              <button
                type="button"
                onClick={onOpenAnalytics}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <BarChart3 className="h-3.5 w-3.5" />
                <span>Analitik</span>
              </button>
            </div>
          </div>
        </div>

        {/* 4 Key Focus Metrics */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5">
            <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-[var(--text-muted)]">
              <CalendarClock className="h-3.5 w-3.5 text-[var(--highlight)]" />
              <span>Jatuh Tempo</span>
            </div>
            <div className="mt-1 font-mono text-2xl font-black text-[var(--text-primary)]">
              {metrics.dueCardsToday}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              kartu FSRS hari ini
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5">
            <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-[var(--text-muted)]">
              <TrendingUp className="h-3.5 w-3.5 text-[var(--highlight)]" />
              <span>Memory Stability</span>
            </div>
            <div className="mt-1 font-mono text-2xl font-black text-[var(--text-primary)]">
              {metrics.avgStabilityDays}
              <span className="ml-1 text-xs font-semibold text-[var(--text-muted)]">
                hr
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              rata-rata daya tahan
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5">
            <div className="flex items-center justify-between gap-1 font-mono text-[10px] uppercase text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1">
                <Flame className="h-3.5 w-3.5 text-[var(--highlight)]" />
                <span>Streak</span>
              </span>
              <span
                title="Streak Freeze melindungi streak jika terlewat 1 hari"
                className="inline-flex items-center gap-0.5 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--highlight)]"
              >
                <Shield className="h-2.5 w-2.5" />
                {gamification.streakFreezes}/{MAX_STREAK_FREEZES}
              </span>
            </div>
            <div className="mt-1 font-mono text-2xl font-black text-[var(--text-primary)]">
              {metrics.streakDays}
              <span className="ml-1 text-xs font-semibold text-[var(--text-muted)]">
                hr
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Freeze pelindung aktif
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5">
            <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-[var(--text-muted)]">
              <AlertTriangle
                className="h-3.5 w-3.5"
                style={{
                  color:
                    metrics.misconceptionNodes > 0 ? "#ef4444" : "currentColor",
                }}
              />
              <span>Miskonsepsi</span>
            </div>
            <div
              className="mt-1 font-mono text-2xl font-black"
              style={{
                color:
                  metrics.misconceptionNodes > 0
                    ? "#ef4444"
                    : "var(--text-primary)",
              }}
            >
              {metrics.misconceptionNodes}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              node perlu koreksi
            </div>
          </div>
        </div>
      </section>

      {/* Daily Quests (3 Misi Harian Otomatis) */}
      <section
        data-testid="daily-quests-card"
        className="rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-5"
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
            return (
              <div
                key={quest.id}
                className={`rounded-xl border p-3.5 space-y-2 transition-colors ${
                  quest.done
                    ? "border-[#22c55e]/45 bg-[#22c55e]/8"
                    : "border-[var(--border-subtle)] bg-[var(--surface-bg)]"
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
              </div>
            );
          })}
        </div>
      </section>

      {/* Module Library Quick Grid */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Daftar Modul Anda ({modules.length})
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Pilih modul untuk membuka Skill Tree, Catatan Cornell, Kuis &amp;
              Boss Fight, atau Flashcard FSRS.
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
            {modules.map((mod) => {
              const masteryPct = metrics.masteryByModule[mod.id] ?? 0;
              const domainMeta =
                SUBJECT_PROFILES[mod.subjectDomain ?? "conceptual"] ??
                SUBJECT_PROFILES.conceptual;

              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => onSelectModule(mod.id, true)}
                  className="group flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 text-left transition-colors hover:border-[var(--highlight)]"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                          {domainMeta.shortLabel}
                        </span>
                        <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[var(--text-muted)]">
                          {mod.sourceType}
                        </span>
                      </div>
                      <ArrowRight className="h-4 w-4 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--highlight)]" />
                    </div>

                    <h3 className="mt-2.5 text-sm font-bold text-[var(--text-primary)] line-clamp-2">
                      {mod.title}
                    </h3>
                    <p className="mt-1 text-xs text-[var(--text-secondary)] line-clamp-2">
                      {mod.summary}
                    </p>
                  </div>

                  <div className="mt-4 space-y-2">
                    <div className="flex items-center justify-between font-mono text-[10px] text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-2">
                        <span className="inline-flex items-center gap-1">
                          <BookOpen className="h-3 w-3 text-[var(--text-muted)]" />
                          {mod.nodeCount} node
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Layers className="h-3 w-3 text-[var(--text-muted)]" />
                          {mod.flashcardCount} kartu
                        </span>
                      </span>
                      <span className="font-bold text-[var(--text-primary)]">
                        Mastery {masteryPct}%
                      </span>
                    </div>
                    <AnimatedProgressBar
                      percent={Math.max(4, masteryPct)}
                      heightClass="h-1.5"
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
