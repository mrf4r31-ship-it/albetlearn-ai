"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  CalendarClock,
  FileUp,
  Flame,
  Layers,
  Play,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type Flashcard,
  type StudyLog,
  type StudyModule,
} from "@/lib/db/dexie";
import { SUBJECT_PROFILES } from "@/lib/ai/subjectProfiles";

interface FocusHomeProps {
  modules: StudyModule[];
  onStartTodaySession: () => void;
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

  // Allow counting from yesterday if user hasn't studied today yet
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
  onSelectModule,
  onOpenUploadHub,
  onOpenAnalytics,
  onQuickLoadDemo,
}: FocusHomeProps) {
  const [metrics, setMetrics] = useState<HomeMetrics>({
    dueCardsToday: 0,
    misconceptionNodes: 0,
    avgStabilityDays: 0,
    streakDays: 0,
    masteryByModule: {},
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

    return {
      dueCardsToday,
      misconceptionNodes,
      avgStabilityDays,
      streakDays: computeStreakDays(logs),
      masteryByModule,
    };
  }, []);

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

  const totalActionItems = metrics.dueCardsToday + metrics.misconceptionNodes;

  const handleDemoClick = async () => {
    if (loadingDemo) return;
    setLoadingDemo(true);
    try {
      await onQuickLoadDemo();
    } finally {
      setLoadingDemo(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
      {/* Hero Focus Card */}
      <section className="rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--surface-panel)] p-6 sm:p-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--text-secondary)]">
              <Sparkles className="h-3 w-3 text-[var(--text-primary)]" />
              <span>Focus Home · AlbetLearn.ai v2.0</span>
            </span>
            <h1 className="text-2xl font-black tracking-tight text-[var(--text-primary)] sm:text-3xl">
              {modules.length === 0
                ? "Siap Memulai Belajar Adaptif?"
                : totalActionItems > 0
                  ? `${metrics.dueCardsToday} Kartu Jatuh Tempo & ${metrics.misconceptionNodes} Miskonsepsi`
                  : "Semua Target Hari Ini Terkendali!"}
            </h1>
            <p className="max-w-xl text-sm text-[var(--text-secondary)]">
              {modules.length === 0
                ? "Unggah materi PDF, DOCX, teks, atau foto catatan — atau muat Modul Demo Instan untuk langsung merasakan 5 mode belajar adaptif."
                : "Satu tombol menggabungkan kartu FSRS jatuh tempo dan node miskonsepsi merah lintas semua modul Anda."}
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:shrink-0">
            {modules.length > 0 ? (
              <button
                type="button"
                onClick={onStartTodaySession}
                className="inline-flex items-center justify-center gap-2.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-6 py-3.5 text-sm font-black text-[var(--accent-fg)] transition-opacity hover:opacity-90"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Mulai Sesi Hari Ini</span>
              </button>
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
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-3.5 py-2 text-xs font-bold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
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
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5">
            <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-[var(--text-muted)]">
              <CalendarClock className="h-3.5 w-3.5" />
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
              <TrendingUp className="h-3.5 w-3.5" />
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
            <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-[var(--text-muted)]">
              <Flame className="h-3.5 w-3.5 text-[#f59e0b]" />
              <span>Streak Harian</span>
            </div>
            <div className="mt-1 font-mono text-2xl font-black text-[var(--text-primary)]">
              {metrics.streakDays}
              <span className="ml-1 text-xs font-semibold text-[var(--text-muted)]">
                hr
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              konsistensi belajar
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

      {/* Module Library Quick Grid */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Daftar Modul Anda ({modules.length})
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Pilih modul untuk membuka peta konsep, kartu FSRS, kuis, Feynman,
              atau Cram H-1.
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
                  className="group flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 text-left transition-colors hover:border-[var(--accent-bg)]"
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
                      <ArrowRight className="h-4 w-4 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--text-primary)]" />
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
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                      <div
                        className="h-full rounded-full bg-[var(--accent-bg)] transition-all"
                        style={{ width: `${Math.max(4, masteryPct)}%` }}
                      />
                    </div>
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
