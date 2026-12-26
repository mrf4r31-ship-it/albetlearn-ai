"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Flame,
  Gauge,
  Layers,
  ShieldCheck,
  Target,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type Flashcard,
  type StudyLog,
  type StudyModule,
} from "@/lib/db/dexie";
import { useSettingsStore } from "@/store/useSettingsStore";

interface StudyAnalyticsProps {
  onPracticeRiskNode: (moduleId: string, nodeId: string) => void;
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
  label: string;
  total: number;
  correct: number;
  accuracy: number;
}

export function StudyAnalytics({ onPracticeRiskNode }: StudyAnalyticsProps) {
  const bktThreshold = useSettingsStore((s) => s.cognitive.bktThreshold);

  const [loading, setLoading] = useState(true);
  const [heatmap, setHeatmap] = useState<DayActivity[]>([]);
  const [streakDays, setStreakDays] = useState(0);
  const [totalSessions, setTotalSessions] = useState(0);
  const [moduleRows, setModuleRows] = useState<ModuleMasteryRow[]>([]);
  const [atRiskNodes, setAtRiskNodes] = useState<AtRiskNodeRow[]>([]);
  const [calibration, setCalibration] = useState<CalibrationBucket[]>([]);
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

    const modMap = new Map(modules.map((m) => [m.id, m]));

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

    // 2. Per-Module Mastery
    const mRows: ModuleMasteryRow[] = modules.map((mod) => {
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
        (n) => n.hasMisconception || n.masteryScore < bktThreshold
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

    // 4. Confidence Calibration Accuracy
    const buckets = [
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
      label: b.label,
      total: b.total,
      correct: b.correct,
      accuracy: b.total > 0 ? Math.round((b.correct / b.total) * 100) : 0,
    }));

    const yakinBucket = buckets[2];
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
      riskRows,
      calRows,
      overconf,
    };
  }, [bktThreshold]);

  useEffect(() => {
    let active = true;
    loadAnalytics()
      .then((res) => {
        if (!active) return;
        setHeatmap(res.days);
        setStreakDays(res.streak);
        setTotalSessions(res.totalLogs);
        setModuleRows(res.mRows);
        setAtRiskNodes(res.riskRows);
        setCalibration(res.calRows);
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

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-1 items-center justify-center p-8 text-xs text-[var(--text-secondary)]">
        Menghitung analitik belajar dari AlbetLearnDB...
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
      {/* Header */}
      <section className="flex flex-col gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--accent-bg)] text-[var(--accent-fg)]">
            <BarChart3 className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
              Dashboard Analitik Belajar
            </h1>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Heatmap konsistensi 30 hari, penguasaan modul, topik rawan lupa,
              dan akurasi kalibrasi keyakinan.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2 text-center">
            <div className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--text-muted)]">
              <Flame className="h-3 w-3 text-[#f59e0b]" />
              <span>STREAK</span>
            </div>
            <div className="font-mono text-base font-black text-[var(--text-primary)]">
              {streakDays} hr
            </div>
          </div>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2 text-center">
            <div className="font-mono text-[10px] text-[var(--text-muted)]">
              TOTAL AKSI
            </div>
            <div className="font-mono text-base font-black text-[var(--text-primary)]">
              {totalSessions}
            </div>
          </div>
        </div>
      </section>

      {/* 30-Day Activity Heatmap */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[var(--text-primary)]">
            Heatmap Aktivitas 30 Hari Terakhir
          </h2>
          <span className="font-mono text-[10px] text-[var(--text-muted)]">
            Sumber: AlbetLearnDB studyLogs
          </span>
        </div>

        <div className="mt-4 grid grid-cols-10 gap-1.5 sm:grid-cols-15">
          {heatmap.map((day) => {
            const bg =
              day.count === 0
                ? "var(--surface-bg)"
                : day.count <= 3
                  ? "rgba(34, 197, 94, 0.30)"
                  : day.count <= 8
                    ? "rgba(34, 197, 94, 0.62)"
                    : "#22c55e";
            return (
              <div
                key={day.dateKey}
                title={`${day.label}: ${day.count} aktivitas belajar`}
                className="flex aspect-square flex-col items-center justify-center rounded-lg border border-[var(--border-subtle)] font-mono text-[10px] font-bold transition-transform hover:scale-105"
                style={{
                  backgroundColor: bg,
                  color: day.count > 8 ? "#052e16" : "var(--text-secondary)",
                }}
              >
                {day.count > 0 ? day.count : ""}
              </div>
            );
          })}
        </div>
      </section>

      {/* Per-Module Mastery + Confidence Calibration */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-[var(--text-primary)]" />
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Penguasaan per Modul
            </h2>
          </div>

          {moduleRows.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              Belum ada modul untuk dianalisis.
            </p>
          ) : (
            <div className="space-y-3">
              {moduleRows.map((row) => (
                <div
                  key={row.moduleId}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-bold text-[var(--text-primary)]">
                      {row.title}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] font-bold text-[var(--text-primary)]">
                      {row.avgMastery}% ({row.masteredCount}/{row.totalNodes})
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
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

        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--text-primary)]" />
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                Akurasi Kalibrasi Keyakinan
              </h2>
            </div>
            <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--text-secondary)]">
              Overconfidence: {overconfidenceRate}%
            </span>
          </div>

          <p className="text-xs text-[var(--text-secondary)]">
            Membandingkan tingkat keyakinan sebelum membuka jawaban dengan
            akurasi aktual untuk mendeteksi ilusi kompetensi.
          </p>

          <div className="space-y-3">
            {calibration.map((bucket) => (
              <div
                key={bucket.label}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[var(--text-primary)]">
                    {bucket.label}
                  </span>
                  <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                    {bucket.total > 0
                      ? `${bucket.accuracy}% benar (${bucket.correct}/${bucket.total})`
                      : "Belum ada data"}
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent-bg)] transition-all"
                    style={{ width: `${bucket.total > 0 ? Math.max(4, bucket.accuracy) : 0}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* At-Risk Nodes with 1-Click Practice */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-[#ef4444]" />
          <h2 className="text-sm font-bold text-[var(--text-primary)]">
            Topik Rawan Lupa (At-Risk Nodes)
          </h2>
        </div>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
          Prioritaskan latihan pada konsep berikut untuk mencegah lupa sebelum
          ujian.
        </p>

        {atRiskNodes.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface-bg)] p-6 text-center text-xs text-[var(--text-secondary)]">
            Tidak ada topik rawan lupa saat ini. Pertahankan ritme belajar Anda!
          </div>
        ) : (
          <div className="mt-4 space-y-2.5">
            {atRiskNodes.map((item) => (
              <div
                key={item.node.id}
                className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-[var(--text-primary)]">
                      {item.node.title}
                    </span>
                    <span
                      className="rounded-md px-2 py-0.5 font-mono text-[10px] font-bold"
                      style={{
                        backgroundColor: item.node.hasMisconception
                          ? "rgba(239, 68, 68, 0.16)"
                          : "rgba(234, 179, 8, 0.16)",
                        color: item.node.hasMisconception
                          ? "#ef4444"
                          : "#eab308",
                      }}
                    >
                      {item.riskReason}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 font-mono text-[10px] text-[var(--text-muted)]">
                    <span>{item.moduleTitle}</span>
                    <span className="inline-flex items-center gap-1">
                      <Gauge className="h-3 w-3" />
                      BKT {Math.round(item.node.masteryScore * 100)}%
                    </span>
                    <span>Stability {item.minStability} hr</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onPracticeRiskNode(item.node.moduleId, item.node.id)
                  }
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-3.5 py-2 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90"
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>Latih Sekarang</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
