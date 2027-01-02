"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Flame,
  Gift,
  GitMerge,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Swords,
  Target,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type Flashcard,
  type StudyLog,
  type StudyModule,
} from "@/lib/db/dexie";
import {
  findDuplicateModulePairs,
  type DuplicateModulePair,
} from "@/lib/db/moduleSimilarity";
import { mergeModulesInDb } from "@/lib/db/modulePersistence";
import { DAILY_QUEST_TARGETS, useSettingsStore } from "@/store/useSettingsStore";
import { playTick } from "@/lib/audio/soundEngine";

interface StudyAnalyticsProps {
  onPracticeRiskNode: (moduleId: string, nodeId: string) => void;
  onOpenFlashcards?: () => void;
  onOpenUploadHub?: () => void;
  onModulesChanged?: () => Promise<void>;
}

interface DayActivity {
  dateKey: string;
  label: string;
  count: number;
}

interface ModuleMasteryRow {
  moduleId: string;
  title: string;
  avgMastery: number;
  masteredCount: number;
  totalNodes: number;
}

interface AtRiskNodeRow {
  node: ConceptNode;
  moduleTitle: string;
  minStability: number;
  riskReason: string;
}

interface CalibrationBucket {
  id: "tebak" | "ragu" | "yakin";
  label: string;
  total: number;
  correct: number;
  accuracy: number;
}

const EXPEDITION_CHESTS = [
  { day: 3, title: "Peti Perunggu", xp: 30, rewardLabel: "+30 XP" },
  { day: 7, title: "Peti Perak", xp: 60, rewardLabel: "+60 XP" },
  { day: 14, title: "Peti Emas", xp: 100, rewardLabel: "+100 XP" },
  { day: 30, title: "Peti Mythic", xp: 200, rewardLabel: "+200 XP · Lencana" },
] as const;

const CHEST_STORAGE_KEY = "albetlearn-claimed-chests-v1";

export function StudyAnalytics({
  onPracticeRiskNode,
  onOpenFlashcards,
  onOpenUploadHub,
  onModulesChanged,
}: StudyAnalyticsProps) {
  const bktThreshold = useSettingsStore((s) => s.cognitive.bktThreshold);
  const gamification = useSettingsStore((s) => s.gamification);
  const awardXp = useSettingsStore((s) => s.awardXp);

  const [claimedChestDays, setClaimedChestDays] = useState<number[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(CHEST_STORAGE_KEY);
      const parsed = raw ? (JSON.parse(raw) as number[]) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const handleClaimChest = (day: number, title: string, xp: number) => {
    if (claimedChestDays.includes(day)) return;
    playTick();
    const next = [...claimedChestDays, day];
    setClaimedChestDays(next);
    try {
      window.localStorage.setItem(CHEST_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage restrictions
    }
    awardXp(xp, `${title} (Hari ${day})`, 1, {
      dedupeKey: `streak_chest_${day}`,
      bypassAiCooldown: true,
    });
    if (day === 30) {
      useSettingsStore.getState().unlockBadge("expedition-30d");
    }
  };

  const todayQuestProgress = (() => {
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
      2,
      "0"
    )}-${String(now.getDate()).padStart(2, "0")}`;
    const q =
      gamification.dailyQuests?.dateKey === todayKey
        ? gamification.dailyQuests
        : { cardsReviewed: 0, quizAnswered: 0, focusSessions: 0, rewardClaimed: false };
    const done =
      (q.cardsReviewed >= DAILY_QUEST_TARGETS.cardsReviewed ? 1 : 0) +
      (q.quizAnswered >= DAILY_QUEST_TARGETS.quizAnswered ? 1 : 0) +
      (q.focusSessions >= DAILY_QUEST_TARGETS.focusSessions ? 1 : 0);
    return { done, q };
  })();

  const [loading, setLoading] = useState(true);
  const [heatmap, setHeatmap] = useState<DayActivity[]>([]);
  const [streakDays, setStreakDays] = useState(0);
  const [totalSessions, setTotalSessions] = useState(0);
  const [moduleRows, setModuleRows] = useState<ModuleMasteryRow[]>([]);
  const [duplicatePairs, setDuplicatePairs] = useState<DuplicateModulePair[]>([]);
  const [mergingDuplicates, setMergingDuplicates] = useState(false);
  const [atRiskNodes, setAtRiskNodes] = useState<AtRiskNodeRow[]>([]);
  const [calibration, setCalibration] = useState<CalibrationBucket[]>([]);
  const [totalCalibratedSamples, setTotalCalibratedSamples] = useState(0);
  const [yakinSampleCount, setYakinSampleCount] = useState(0);
  const [yakinAccuracy, setYakinAccuracy] = useState(0);
  const [overconfidenceRate, setOverconfidenceRate] = useState(0);

  const loadAnalytics = useCallback(async () => {
    await db.open();
    const [modules, nodes, cards, logs]: [
      StudyModule[],
      ConceptNode[],
      Flashcard[],
      StudyLog[],
    ] = await Promise.all([
      db.modules.toArray(),
      db.nodes.toArray(),
      db.flashcards.toArray(),
      db.studyLogs.toArray(),
    ]);

    const activeModules = modules.filter((m) => !m.archived);
    const activeModIds = new Set(activeModules.map((m) => m.id));
    const modMap = new Map(activeModules.map((m) => [m.id, m]));
    const dupPairs = findDuplicateModulePairs(activeModules, 0.65);

    // 1. 30-day Activity Heatmap + Streak
    const countsByDay = new Map<string, number>();
    for (const log of logs) {
      const d = new Date(log.createdAt);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
        2,
        "0"
      )}-${String(d.getDate()).padStart(2, "0")}`;
      countsByDay.set(key, (countsByDay.get(key) ?? 0) + 1);
    }

    const days: DayActivity[] = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    for (let offset = 29; offset >= 0; offset--) {
      const d = new Date(today);
      d.setDate(today.getDate() - offset);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
        2,
        "0"
      )}-${String(d.getDate()).padStart(2, "0")}`;
      days.push({
        dateKey: key,
        label: d.toLocaleDateString("id-ID", {
          day: "2-digit",
          month: "short",
        }),
        count: countsByDay.get(key) ?? 0,
      });
    }

    let streak = 0;
    const cursor = new Date(today);
    const todayKey = `${cursor.getFullYear()}-${String(
      cursor.getMonth() + 1
    ).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`;
    if (!countsByDay.has(todayKey)) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (true) {
      const key = `${cursor.getFullYear()}-${String(
        cursor.getMonth() + 1
      ).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`;
      if (!countsByDay.has(key)) break;
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }

    // 2. Per-Module Mastery (active non-archived modules)
    const mRows: ModuleMasteryRow[] = activeModules.map((mod) => {
      const modNodes = nodes.filter((n) => n.moduleId === mod.id);
      const avg =
        modNodes.length > 0
          ? Math.round(
              (modNodes.reduce((s, n) => s + n.masteryScore, 0) /
                modNodes.length) *
                100
            )
          : 0;
      const masteredCount = modNodes.filter(
        (n) => n.masteryScore >= bktThreshold
      ).length;
      return {
        moduleId: mod.id,
        title: mod.title,
        avgMastery: avg,
        masteredCount,
        totalNodes: modNodes.length,
      };
    });

    // 3. At-Risk Nodes (Active misconception, low BKT mastery, or low stability)
    const minStabilityByNode = new Map<string, number>();
    for (const card of cards) {
      const curr = minStabilityByNode.get(card.nodeId);
      if (curr === undefined || card.stability < curr) {
        minStabilityByNode.set(card.nodeId, card.stability);
      }
    }

    const riskRows: AtRiskNodeRow[] = nodes
      .filter(
        (n) =>
          activeModIds.has(n.moduleId) &&
          (n.hasMisconception || n.masteryScore < bktThreshold)
      )
      .map((n) => {
        const stability = minStabilityByNode.get(n.id) ?? 0;
        const reason = n.hasMisconception
          ? "Miskonsepsi Aktif"
          : n.masteryScore < 0.35
            ? "Mastery Rendah"
            : stability < 2
              ? "Stabilitas Memori Rapuh"
              : "Belum Mencapai Ambang BKT";
        return {
          node: n,
          moduleTitle: modMap.get(n.moduleId)?.title ?? "Modul",
          minStability: Number(stability.toFixed(1)),
          riskReason: reason,
        };
      })
      .sort((a, b) => {
        if (Boolean(b.node.hasMisconception) !== Boolean(a.node.hasMisconception)) {
          return b.node.hasMisconception ? 1 : -1;
        }
        return a.node.masteryScore - b.node.masteryScore;
      })
      .slice(0, 8);

    // 4. Confidence Calibration Accuracy (Tebak <=2, Ragu ==3, Yakin >=4)
    const buckets: {
      id: "tebak" | "ragu" | "yakin";
      label: string;
      match: (c: number) => boolean;
      total: number;
      correct: number;
    }[] = [
      { id: "tebak", label: "Tebak", match: (c: number) => c <= 2, total: 0, correct: 0 },
      { id: "ragu", label: "Ragu", match: (c: number) => c === 3, total: 0, correct: 0 },
      { id: "yakin", label: "Yakin", match: (c: number) => c >= 4, total: 0, correct: 0 },
    ];

    for (const log of logs) {
      if (typeof log.confidence !== "number" || typeof log.isCorrect !== "boolean") {
        continue;
      }
      const bucket = buckets.find((b) => b.match(log.confidence!));
      if (!bucket) continue;
      bucket.total += 1;
      if (log.isCorrect) bucket.correct += 1;
    }

    const calRows: CalibrationBucket[] = buckets.map((b) => ({
      id: b.id,
      label: b.label,
      total: b.total,
      correct: b.correct,
      accuracy: b.total > 0 ? Math.round((b.correct / b.total) * 100) : 0,
    }));

    const totalCal = buckets.reduce((sum, b) => sum + b.total, 0);
    const yakinBucket = buckets[2];
    const yakinAcc =
      yakinBucket.total > 0
        ? Math.round((yakinBucket.correct / yakinBucket.total) * 100)
        : 0;
    const overconf =
      yakinBucket.total > 0
        ? Math.round(
            ((yakinBucket.total - yakinBucket.correct) / yakinBucket.total) * 100
          )
        : 0;

    return {
      days,
      streak,
      totalLogs: logs.length,
      mRows,
      dupPairs,
      riskRows,
      calRows,
      totalCal,
      yakinTotal: yakinBucket.total,
      yakinAcc,
      overconf,
    };
  }, [bktThreshold]);

  const reloadAnalytics = useCallback(async () => {
    const res = await loadAnalytics();
    setHeatmap(res.days);
    setStreakDays(res.streak);
    setTotalSessions(res.totalLogs);
    setModuleRows(res.mRows);
    setDuplicatePairs(res.dupPairs);
    setAtRiskNodes(res.riskRows);
    setCalibration(res.calRows);
    setTotalCalibratedSamples(res.totalCal);
    setYakinSampleCount(res.yakinTotal);
    setYakinAccuracy(res.yakinAcc);
    setOverconfidenceRate(res.overconf);
    setLoading(false);
  }, [loadAnalytics]);

  useEffect(() => {
    let active = true;
    loadAnalytics()
      .then((res) => {
        if (!active) return;
        setHeatmap(res.days);
        setStreakDays(res.streak);
        setTotalSessions(res.totalLogs);
        setModuleRows(res.mRows);
        setDuplicatePairs(res.dupPairs);
        setAtRiskNodes(res.riskRows);
        setCalibration(res.calRows);
        setTotalCalibratedSamples(res.totalCal);
        setYakinSampleCount(res.yakinTotal);
        setYakinAccuracy(res.yakinAcc);
        setOverconfidenceRate(res.overconf);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadAnalytics]);

  const handleMergeAllDuplicates = async () => {
    if (duplicatePairs.length === 0 || mergingDuplicates) return;
    setMergingDuplicates(true);
    try {
      for (const pair of duplicatePairs) {
        await mergeModulesInDb(pair.primary.id, pair.duplicate.id);
      }
      await onModulesChanged?.();
      await reloadAnalytics();
    } finally {
      setMergingDuplicates(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-1 items-center justify-center p-8 text-xs text-[var(--text-secondary)]">
        Menghitung analitik belajar dari AlbetLearnDB...
      </div>
    );
  }

  const effectiveStreak = Math.max(streakDays, gamification.streakDays);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 px-4 pt-4 pb-8 sm:px-6 sm:pt-5">
      {/* Minimal Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-[26px] font-bold tracking-tight leading-tight text-[var(--text-primary)]">
            Progres Belajar
          </h1>
        </div>
        <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
          {effectiveStreak} hr · {totalSessions} aksi
        </span>
      </div>

      {/* PETI HADIAH JALUR EKSPEDISI (Hari 3 / 7 / 14 / 30) */}
      <section
        data-testid="expedition-chests"
        className="bento-card p-4 sm:p-5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Hadiah Streak
          </h2>
          <span className="font-mono text-xs tabular-nums text-[var(--status-warn)]">
            {effectiveStreak}/30 hari
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {EXPEDITION_CHESTS.map((chest) => {
            const unlocked = effectiveStreak >= chest.day;
            const claimed = claimedChestDays.includes(chest.day);
            const claimable = unlocked && !claimed;
            return (
              <button
                key={chest.day}
                type="button"
                disabled={!claimable}
                onClick={() => handleClaimChest(chest.day, chest.title, chest.xp)}
                className={`flex flex-col justify-between gap-2 rounded-2xl border p-3.5 text-left transition-colors ${
                  claimable
                    ? "cursor-pointer border-[var(--status-warn)] bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)]"
                    : "cursor-default border-[var(--border-subtle)] bg-[var(--surface-elevated)] opacity-70"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    Hari {chest.day}
                  </span>
                  {claimed ? (
                    <CheckCircle2 className="h-4 w-4 text-[var(--status-ok)]" aria-hidden="true" />
                  ) : unlocked ? (
                    <Gift className="h-4 w-4 text-[var(--status-warn)]" aria-hidden="true" />
                  ) : (
                    <Lock className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                  )}
                </div>
                <div>
                  <div className="text-xs font-semibold text-[var(--text-primary)]">
                    {chest.title}
                  </div>
                  <div
                    className={`mt-0.5 font-mono text-[11px] tabular-nums ${
                      claimable
                        ? "text-[var(--status-warn)] font-semibold"
                        : "text-[var(--text-muted)]"
                    }`}
                  >
                    {claimed
                      ? "Diklaim"
                      : claimable
                        ? `Klaim ${chest.rewardLabel}`
                        : chest.rewardLabel}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* BLOK 1: Jalur Streak / Aktivitas 30 Hari + 3 Ringkasan Angka */}
      <section
        data-testid="expedition-path-30d"
        className="bento-card rpg-frame p-5 space-y-5"
      >
        {/* 3 Summary Metrics */}
        <div className="grid grid-cols-3 gap-3 border-b border-[var(--divider-subtle)] pb-4">
          <div>
            <div className="text-xs text-[var(--text-secondary)]">Streak</div>
            <div className="mt-1 flex items-center gap-1.5 font-mono text-xl font-bold tabular-nums text-[var(--text-primary)]">
              <Flame className="h-4 w-4 text-amber-400" />
              <span>{effectiveStreak} hr</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--text-secondary)]">Total Aksi</div>
            <div className="mt-1 font-mono text-xl font-bold text-[var(--text-primary)]">
              {totalSessions}
            </div>
          </div>
          <div>
            <div className="text-xs text-[var(--text-secondary)]">Misi Hari Ini</div>
            <div className="mt-1 flex items-center gap-1.5 font-mono text-xl font-bold text-[var(--text-primary)]">
              <Target className="h-4 w-4 text-emerald-400" />
              <span>{todayQuestProgress.done}/3</span>
            </div>
          </div>
        </div>

        {(() => {
          const activeDaysCount = heatmap.filter((d) => d.count > 0).length;
          return (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  Aktivitas 30 Hari Terakhir
                </h2>
                <span className="text-xs text-[var(--text-secondary)]">
                  {activeDaysCount} hari aktif
                </span>
              </div>

              <div className="grid grid-cols-10 gap-1.5 sm:grid-cols-15">
                {heatmap.map((day) => {
                  const bg =
                    day.count === 0
                      ? "var(--surface-bg)"
                      : day.count <= 3
                      ? "var(--accent-soft)"
                      : day.count <= 8
                      ? "var(--dot-mid)"
                      : "var(--accent-bg)";
                  return (
                    <div
                      key={day.dateKey}
                      title={`${day.label}: ${day.count} aktivitas belajar`}
                      className="flex aspect-square items-center justify-center rounded-lg border border-[var(--border-subtle)] font-mono text-[10px] font-semibold tabular-nums"
                      style={{
                        backgroundColor: bg,
                        color: day.count > 3 ? "var(--accent-fg)" : "var(--text-secondary)",
                      }}
                    >
                      {day.count > 0 ? day.count : ""}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </section>

      {/* Per-Module Mastery + Confidence Calibration */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="bento-card rpg-frame p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-[var(--text-primary)]" />
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                Penguasaan per Modul
              </h2>
            </div>
            {onOpenUploadHub && (
              <button
                type="button"
                onClick={() => {
                  playTick();
                  onOpenUploadHub();
                }}
                className="text-xs font-semibold text-[var(--highlight)] hover:underline"
              >
                Kelola / Rapikan
              </button>
            )}
          </div>

          {duplicatePairs.length > 0 && (
            <div
              data-testid="analytics-duplicate-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/45 bg-amber-500/10 px-3.5 py-2.5 text-xs"
            >
              <span className="text-amber-200">
                Terdeteksi <strong>{duplicatePairs.length}</strong> pasangan modul mirip (
                {duplicatePairs[0].duplicate.title} ≈ {duplicatePairs[0].primary.title}).
              </span>
              <button
                type="button"
                disabled={mergingDuplicates}
                onClick={() => void handleMergeAllDuplicates()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-2.5 py-1 text-[11px] font-bold text-[#060D1F] hover:opacity-90 disabled:opacity-50"
              >
                <GitMerge className="h-3.5 w-3.5" />
                <span>{mergingDuplicates ? "Menggabungkan..." : "Gabungkan Duplikat"}</span>
              </button>
            </div>
          )}

          {moduleRows.length === 0 ? (
            <p className="text-sm text-[var(--text-secondary)]">
              Belum ada modul untuk dianalisis.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]/70">
              {moduleRows.map((row) => (
                <div
                  key={row.moduleId}
                  className="py-3 first:pt-0 last:pb-0"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-bold text-[var(--text-primary)]">
                      {row.title}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] font-bold text-[var(--text-primary)]">
                      {row.avgMastery}% ({row.masteredCount}/{row.totalNodes})
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--surface-bg)]">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.max(4, row.avgMastery)}%`,
                        backgroundColor:
                          row.avgMastery >= Math.round(bktThreshold * 100)
                            ? "#22c55e"
                            : "#eab308",
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section
          data-testid="calibration-widget"
          className="bento-card rpg-frame p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--text-primary)]" />
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                Akurasi Kalibrasi Keyakinan
              </h2>
            </div>

            {yakinSampleCount >= 3 && yakinAccuracy < 70 ? (
              <span
                data-testid="overconfidence-badge"
                className="inline-flex items-center gap-1 rounded-md border border-[var(--status-danger)]/45 bg-[var(--status-danger-soft)] px-2 py-0.5 font-mono text-[10px] font-bold text-[#f87171]"
              >
                <AlertTriangle className="h-3 w-3" />
                Overconfidence · Yakin {yakinAccuracy}% (&lt;70%)
              </span>
            ) : yakinSampleCount >= 3 ? (
              <span
                data-testid="calibration-healthy-badge"
                className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300"
              >
                <CheckCircle2 className="h-3 w-3" />
                Kalibrasi Sehat · Yakin {yakinAccuracy}%
              </span>
            ) : (
              <span className="rounded-md bg-[var(--surface-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
                {totalCalibratedSamples > 0
                  ? `${totalCalibratedSamples} sampel · Overconf ${overconfidenceRate}%`
                  : "0/5 kartu"}
              </span>
            )}
          </div>

          <p className="text-xs text-[var(--text-muted)]">
            Bandingkan keyakinan (Tebak, Ragu, Yakin) dengan akurasi aktual.
          </p>

          {totalCalibratedSamples === 0 ? (
            <div
              data-testid="calibration-empty-cta"
              className="flex flex-col items-start justify-between gap-3 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-elevated)] p-4 sm:flex-row sm:items-center"
            >
              <div>
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Review 5 kartu untuk membuka kalibrasi
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  Pilih Tebak, Ragu, atau Yakin sebelum membuka kartu Flashcard.
                </p>
              </div>
              {onOpenFlashcards && (
                <button
                  type="button"
                  data-testid="calibration-open-flashcards-btn"
                  onClick={() => {
                    playTick();
                    onOpenFlashcards();
                  }}
                  className="btn-primary min-h-[38px] shrink-0 text-xs"
                >
                  <span>Review Flashcard</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="divide-y divide-[var(--border-subtle)]/70">
                {calibration.map((bucket) => {
                  const isOverconfBar =
                    bucket.id === "yakin" &&
                    bucket.total >= 3 &&
                    bucket.accuracy < 70;
                  return (
                    <div
                      key={bucket.label}
                      data-testid={`calibration-row-${bucket.id}`}
                      className="py-3 first:pt-0 last:pb-0"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-[var(--text-primary)]">
                          {bucket.label}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                          {bucket.total > 0
                            ? `${bucket.accuracy}% benar (${bucket.correct}/${bucket.total})`
                            : "Belum ada sampel"}
                        </span>
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--surface-bg)]">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${bucket.total > 0 ? Math.max(4, bucket.accuracy) : 0}%`,
                            backgroundColor: isOverconfBar
                              ? "#ef4444"
                              : bucket.id === "yakin" && bucket.total > 0
                                ? "#22c55e"
                                : "var(--accent-bg)",
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {totalCalibratedSamples < 5 && onOpenFlashcards && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)]/70 pt-3 text-xs">
                  <span className="text-[var(--text-secondary)]">
                    Review{" "}
                    <strong className="text-[var(--text-primary)]">
                      {5 - totalCalibratedSamples} kartu lagi
                    </strong>{" "}
                    untuk kalibrasi penuh (min. 3 sampel Yakin untuk deteksi
                    overconfidence).
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      playTick();
                      onOpenFlashcards();
                    }}
                    className="inline-flex items-center gap-1 font-bold text-[var(--highlight)] hover:underline"
                  >
                    <span>Lanjut Flashcard</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* BLOK 3: Benteng Diserang! (Topik Rawan Lupa + Pertahankan 3 mnt!) */}
      <section
        data-testid="fortress-under-attack"
        className="bento-card rpg-frame p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert
              className="h-4 w-4"
              style={{
                color:
                  atRiskNodes.length > 0
                    ? "var(--status-warn)"
                    : "var(--status-ok)",
              }}
              aria-hidden="true"
            />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Benteng Diserang! (Topik Rawan Lupa)
            </h2>
          </div>
          {atRiskNodes.length > 0 && (
            <span className="font-mono text-xs tabular-nums text-[var(--status-warn)]">
              {atRiskNodes.length} topik kritis
            </span>
          )}
        </div>
        <p className="text-xs text-[var(--text-muted)]">
          {atRiskNodes.length > 0
            ? "Latih konsep di bawah ini sebentar agar tidak lupa saat ujian."
            : "Semua topik sudah stabil. Pertahankan ritme belajarmu!"}
        </p>

        {atRiskNodes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border-subtle)] p-5 text-center text-xs text-[var(--text-muted)]">
            Tidak ada topik rawan lupa saat ini.
          </div>
        ) : (
          <div className="space-y-2.5 pt-1">
            {atRiskNodes.map((item) => (
              <div
                key={item.node.id}
                className="flex flex-col gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                      {item.node.title}
                    </span>
                    <span className="rounded-md bg-[var(--surface-panel)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                      {item.riskReason}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    <span>{item.moduleTitle}</span>
                    <span>·</span>
                    <span>Ketahanan {Math.round(item.node.masteryScore * 100)}%</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onPracticeRiskNode(item.node.moduleId, item.node.id)
                  }
                  className="btn-primary min-h-[38px] shrink-0 text-xs"
                >
                  <Swords className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Pertahankan (3 mnt)!</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
