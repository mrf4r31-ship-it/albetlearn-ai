"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Play,
  ShieldCheck,
  Sparkles,
  Trophy,
  X,
  XCircle,
} from "lucide-react";
import { db, type QuizItem, type StudyModule } from "@/lib/db/dexie";
import { syncModuleMasteryGating, updateBktMastery } from "@/lib/cognitive/bkt";
import { propagateFireCredit } from "@/lib/cognitive/fire";
import { emitLearningDataChanged } from "@/lib/cognitive/learningEngine";
import { RichContent } from "@/components/common/RichContent";
import { useSettingsStore } from "@/store/useSettingsStore";
import { useCompanionStore } from "@/store/useCompanionStore";
import {
  playLevelUp,
  playTick,
  playTimerTick,
} from "@/lib/audio/soundEngine";
import { triggerMinimalConfetti } from "@/components/common/MotionPrimitives";

interface CbtTryoutModalProps {
  open: boolean;
  modules: StudyModule[];
  initialScope?: string; // "all" or folder name
  onClose: () => void;
  onDataUpdated: () => Promise<void>;
}

interface TryoutQuestion extends QuizItem {
  moduleTitle: string;
}

type TryoutPhase = "setup" | "running" | "result";

function formatClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function CbtTryoutModal({
  open,
  modules,
  initialScope = "all",
  onClose,
  onDataUpdated,
}: CbtTryoutModalProps) {
  const { awardXp, recordQuestProgress } = useSettingsStore();

  const [scope, setScope] = useState<string>(initialScope);
  const [allQuizzes, setAllQuizzes] = useState<QuizItem[]>([]);
  const [questionCount, setQuestionCount] = useState<number>(10);
  const [durationMinutes, setDurationMinutes] = useState<number>(10);

  const [phase, setPhase] = useState<TryoutPhase>("setup");
  const [questions, setQuestions] = useState<TryoutQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [flaggedIds, setFlaggedIds] = useState<Set<string>>(new Set());
  const [remainingSeconds, setRemainingSeconds] = useState(600);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [confirmEarlySubmit, setConfirmEarlySubmit] = useState(false);
  const [reviewFilter, setReviewFilter] = useState<"wrong" | "all">("wrong");

  const folders = useMemo(
    () =>
      Array.from(
        new Set(
          modules
            .map((m) => m.folder?.trim())
            .filter((f): f is string => Boolean(f))
        )
      ).sort((a, b) => a.localeCompare(b, "id")),
    [modules]
  );

  useEffect(() => {
    if (!open) return;
    let active = true;
    db.quizzes
      .toArray()
      .then((rows) => {
        if (active) setAllQuizzes(rows);
      })
      .catch(() => {
        if (active) setAllQuizzes([]);
      });
    return () => {
      active = false;
    };
  }, [open]);

  const moduleMap = useMemo(
    () => new Map(modules.map((m) => [m.id, m])),
    [modules]
  );

  const eligiblePool = useMemo(() => {
    const allowedModuleIds = new Set(
      modules
        .filter((m) => {
          if (scope === "all") return true;
          if (scope.startsWith("mod:")) return m.id === scope.slice(4);
          return (m.folder?.trim() || "") === scope;
        })
        .map((m) => m.id)
    );
    return allQuizzes
      .filter(
        (q) =>
          allowedModuleIds.has(q.moduleId) &&
          Array.isArray(q.options) &&
          q.options.length >= 2
      )
      .map((q) => ({
        ...q,
        moduleTitle: moduleMap.get(q.moduleId)?.title ?? "Modul",
      }));
  }, [allQuizzes, modules, moduleMap, scope]);

  const finishTryout = useCallback(async () => {
    if (submitting || phase !== "running") return;
    setSubmitting(true);
    try {
      const now = Date.now();
      let correctTotal = 0;
      const affectedModules = new Set<string>();
      const fireJobs: { moduleId: string; nodeId: string; delta: number }[] = [];
      const moduleResults = new Map<
        string,
        { correct: number; total: number }
      >();

      await db.transaction(
        "rw",
        [db.quizzes, db.nodes, db.studyLogs],
        async () => {
          for (const q of questions) {
            const chosen = answers[q.id];
            const isCorrect = Boolean(
              chosen &&
                chosen.trim().toLowerCase() ===
                  q.correctAnswer.trim().toLowerCase()
            );
            if (isCorrect) correctTotal += 1;
            affectedModules.add(q.moduleId);
            const bucket = moduleResults.get(q.moduleId) ?? {
              correct: 0,
              total: 0,
            };
            bucket.total += 1;
            if (isCorrect) bucket.correct += 1;
            moduleResults.set(q.moduleId, bucket);

            await db.quizzes.update(q.id, {
              attempts: (q.attempts ?? 0) + 1,
              correctCount: (q.correctCount ?? 0) + (isCorrect ? 1 : 0),
              misconceptionCount:
                (q.misconceptionCount ?? 0) + (isCorrect ? 0 : 1),
              updatedAt: now,
            });

            if (q.nodeId) {
              const node = await db.nodes.get(q.nodeId);
              if (node) {
                const nextMastery = updateBktMastery(
                  node.masteryScore,
                  isCorrect
                );
                await db.nodes.update(node.id, {
                  masteryScore: nextMastery,
                  hasMisconception: isCorrect ? node.hasMisconception : true,
                  lastReviewedAt: now,
                  updatedAt: now,
                });
                if (isCorrect && nextMastery > node.masteryScore) {
                  fireJobs.push({
                    moduleId: q.moduleId,
                    nodeId: node.id,
                    delta: nextMastery - node.masteryScore,
                  });
                }
              }
            }
          }

          const avgDurationPerQuestion = Math.max(
            1000,
            Math.round((elapsedSeconds * 1000) / Math.max(1, questions.length))
          );
          let logIdx = 0;
          for (const [modId, stats] of moduleResults.entries()) {
            await db.studyLogs.put({
              id: `log_cbt_${now}_${logIdx++}`,
              moduleId: modId,
              mode: "quiz",
              isCorrect: stats.correct >= Math.ceil(stats.total * 0.6),
              durationMs: avgDurationPerQuestion * stats.total,
              createdAt: now + logIdx,
            });
          }
        }
      );

      const { cognitive } = useSettingsStore.getState();
      for (const job of fireJobs) {
        await propagateFireCredit({
          moduleId: job.moduleId,
          completedNodeId: job.nodeId,
          baseDelta: job.delta,
          fireEnabled: cognitive.fireEnabled,
          fireCreditWeightPercent: cognitive.fireCreditWeight,
          bktThreshold: cognitive.bktThreshold,
          masteryGating: cognitive.masteryGating,
        });
      }
      for (const modId of affectedModules) {
        await syncModuleMasteryGating(modId, {
          masteryGating: cognitive.masteryGating,
          bktThreshold: cognitive.bktThreshold,
        });
        emitLearningDataChanged(modId, "quiz");
      }

      const pct =
        questions.length > 0
          ? Math.round((correctTotal / questions.length) * 100)
          : 0;
      if (pct >= 60) {
        const xpReward = pct >= 70 ? 60 : 35;
        awardXp(xpReward, `Tryout CBT (${pct}%)`, 1, {
          dedupeKey: `cbt_${questions[0]?.id ?? "session"}_${pct}`,
        });
      }
      recordQuestProgress("quiz", Math.min(5, questions.length));
      recordQuestProgress("session", 1);

      if (pct >= 70) {
        playLevelUp();
        triggerMinimalConfetti({ particleCount: 55, originY: 0.68 });
      } else {
        playTick();
      }

      void useCompanionStore
        .getState()
        .triggerReaction("cbt_done", { scorePct: pct }, { force: true });

      setPhase("result");
      await onDataUpdated();
    } finally {
      setSubmitting(false);
    }
  }, [
    answers,
    awardXp,
    elapsedSeconds,
    onDataUpdated,
    phase,
    questions,
    recordQuestProgress,
    submitting,
  ]);

  const finishTryoutRef = useRef(finishTryout);
  const autoSubmittedRef = useRef(false);
  useEffect(() => {
    finishTryoutRef.current = finishTryout;
  }, [finishTryout]);

  useEffect(() => {
    if (phase === "running") {
      autoSubmittedRef.current = false;
    }
  }, [phase, open]);

  // Countdown timer when running (stable interval, pure state updater)
  useEffect(() => {
    if (!open || phase !== "running") return;
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
      setRemainingSeconds((prev) => {
        if (prev <= 1) return 0;
        if (prev <= 11) {
          playTimerTick();
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, phase]);

  // Auto-submit once when countdown hits 0
  useEffect(() => {
    if (open && phase === "running" && remainingSeconds === 0 && !autoSubmittedRef.current) {
      autoSubmittedRef.current = true;
      void finishTryoutRef.current();
    }
  }, [open, phase, remainingSeconds]);

  const resultStats = useMemo(() => {
    if (phase !== "result" || questions.length === 0) return null;
    let correct = 0;
    const byModule = new Map<
      string,
      { title: string; correct: number; total: number }
    >();
    for (const q of questions) {
      const chosen = answers[q.id];
      const isCorrect = Boolean(
        chosen &&
          chosen.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase()
      );
      if (isCorrect) correct += 1;
      const entry = byModule.get(q.moduleId) ?? {
        title: q.moduleTitle,
        correct: 0,
        total: 0,
      };
      entry.total += 1;
      if (isCorrect) entry.correct += 1;
      byModule.set(q.moduleId, entry);
    }
    const scorePct = Math.round((correct / questions.length) * 100);
    const grade =
      scorePct >= 90 ? "S" : scorePct >= 75 ? "A" : scorePct >= 60 ? "B" : "C";
    return {
      correct,
      wrong: questions.length - correct,
      scorePct,
      grade,
      moduleBreakdown: Array.from(byModule.values()).sort(
        (a, b) => a.correct / a.total - b.correct / b.total
      ),
    };
  }, [answers, phase, questions]);

  // Keyboard shortcuts during CBT exam: A-D / 1-4 answer, ArrowLeft/Right navigate, F flag
  useEffect(() => {
    if (!open || phase !== "running") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const q = questions[currentIdx];
      if (!q) return;
      const key = e.key.toLowerCase();
      if (key === "arrowright") {
        e.preventDefault();
        setCurrentIdx((i) => Math.min(questions.length - 1, i + 1));
      } else if (key === "arrowleft") {
        e.preventDefault();
        setCurrentIdx((i) => Math.max(0, i - 1));
      } else if (key === "f") {
        e.preventDefault();
        playTick();
        setFlaggedIds((prev) => {
          const next = new Set(prev);
          if (next.has(q.id)) next.delete(q.id);
          else next.add(q.id);
          return next;
        });
      } else {
        const idxMap: Record<string, number> = {
          "1": 0,
          a: 0,
          "2": 1,
          b: 1,
          "3": 2,
          c: 2,
          "4": 3,
          d: 3,
        };
        const optIdx = idxMap[key];
        const opt = optIdx !== undefined ? q.options?.[optIdx] : undefined;
        if (opt) {
          e.preventDefault();
          playTick();
          setAnswers((prev) => ({ ...prev, [q.id]: opt }));
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, phase, questions, currentIdx]);

  if (!open) return null;

  const startTryout = () => {
    if (eligiblePool.length === 0) return;
    // Prioritize less-mastered / wrong questions + shuffle for realistic exam mix
    const sorted = [...eligiblePool].sort((a, b) => {
      const aErr = (a.attempts ?? 0) - (a.correctCount ?? 0);
      const bErr = (b.attempts ?? 0) - (b.correctCount ?? 0);
      if (bErr !== aErr) return bErr - aErr;
      return Math.random() - 0.5;
    });
    const count = Math.min(questionCount, sorted.length);
    const chosen = sorted.slice(0, count).sort(() => Math.random() - 0.5);
    setQuestions(chosen);
    setCurrentIdx(0);
    setAnswers({});
    setFlaggedIds(new Set());
    setRemainingSeconds(durationMinutes * 60);
    setElapsedSeconds(0);
    playTick();
    setPhase("running");
  };

  const currentQuestion = questions[currentIdx];
  const answeredCount = Object.keys(answers).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Simulasi Tryout CBT Lintas Modul"
      className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-5"
    >
      <div
        className="fixed inset-0 bg-black/80 backdrop-blur-[2px]"
        onClick={phase === "running" ? undefined : onClose}
      />

      <div className="relative z-10 flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] shadow-2xl shadow-blue-950/60">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-bg)] px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--highlight)]" />
            <h2 className="truncate text-sm font-extrabold text-[var(--text-primary)]">
              Simulasi Tryout CBT Lintas Modul
            </h2>
            {phase === "running" && (
              <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[11px] font-bold text-[var(--highlight)]">
                {answeredCount}/{questions.length} terjawab
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {phase === "running" && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs font-black ${
                  remainingSeconds <= 60
                    ? "animate-pulse border-rose-500/60 bg-rose-500/15 text-rose-400"
                    : "border-[var(--border-strong)] bg-[var(--surface-panel)] text-[var(--text-primary)]"
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                <span>{formatClock(remainingSeconds)}</span>
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Tryout CBT"
              className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {phase === "setup" && (
            <div className="mx-auto max-w-xl space-y-5">
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4">
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  Gabungkan soal dari beberapa modul dalam satu sesi ujian berwaktu ala{" "}
                  <strong className="text-[var(--text-primary)]">CBT UTBK / UTS / UAS</strong>.
                  Jawaban tidak dibocorkan di tengah jalan — tersedia peta nomor soal, tanda{" "}
                  <strong className="text-amber-400">Ragu-ragu</strong>, dan rapor kelemahan per bab.
                </p>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Cakupan Materi (Mata Kuliah / Folder)
                </label>
                <select
                  aria-label="Cakupan Tryout CBT"
                  value={scope}
                  onChange={(e) => setScope(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-3.5 py-2.5 text-sm font-semibold text-[var(--text-primary)] focus:border-[var(--highlight)] focus:outline-none"
                >
                  <option value="all">
                    Semua Modul Tersimpan ({modules.length} modul)
                  </option>
                  {folders.map((f) => (
                    <option key={f} value={f}>
                      Folder: {f}
                    </option>
                  ))}
                  {modules.map((m) => (
                    <option key={m.id} value={`mod:${m.id}`}>
                      Modul: {m.title}
                    </option>
                  ))}
                </select>
                <p className="font-mono text-[11px] text-[var(--highlight)]">
                  Bank soal pilihan ganda tersedia: {eligiblePool.length} soal
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <span className="text-xs font-bold text-[var(--text-secondary)]">
                    Jumlah Soal
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {[5, 10, 15, 20].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setQuestionCount(n)}
                        className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-bold transition-colors ${
                          questionCount === n
                            ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                            : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs font-bold text-[var(--text-secondary)]">
                    Batas Waktu (Menit)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {[5, 10, 15, 25].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setDurationMinutes(m)}
                        className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-bold transition-colors ${
                          durationMinutes === m
                            ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                            : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {m} mnt
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {eligiblePool.length === 0 ? (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-300">
                  Belum ada soal pilihan ganda di cakupan ini. Unggah materi atau muat Modul Demo terlebih dahulu.
                </div>
              ) : (
                <button
                  type="button"
                  data-testid="start-cbt-btn"
                  onClick={startTryout}
                  className="game-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-extrabold"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>
                    Mulai Tryout CBT ({Math.min(questionCount, eligiblePool.length)} Soal ·{" "}
                    {durationMinutes} Menit)
                  </span>
                </button>
              )}
            </div>
          )}

          {phase === "running" && currentQuestion && (
            <div className="grid gap-5 lg:grid-cols-[1fr_220px]">
              {/* Question Column */}
              <div className="min-w-0 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded-lg bg-[var(--accent-bg)] px-2.5 py-1 font-mono text-xs font-black text-[var(--accent-fg)]">
                      Soal #{currentIdx + 1}
                    </span>
                    <span className="max-w-[240px] truncate rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)]">
                      {currentQuestion.moduleTitle}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      playTick();
                      setFlaggedIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(currentQuestion.id)) {
                          next.delete(currentQuestion.id);
                        } else {
                          next.add(currentQuestion.id);
                        }
                        return next;
                      });
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors ${
                      flaggedIds.has(currentQuestion.id)
                        ? "border-amber-400/60 bg-amber-500/15 text-amber-300"
                        : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Flag className="h-3.5 w-3.5" />
                    <span>
                      {flaggedIds.has(currentQuestion.id)
                        ? "Ditandai Ragu"
                        : "Tandai Ragu-ragu"}
                    </span>
                  </button>
                </div>

                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 sm:p-5">
                  <RichContent
                    content={currentQuestion.question}
                    className="text-sm font-semibold leading-relaxed text-[var(--text-primary)]"
                  />
                </div>

                <div className="space-y-2">
                  {(currentQuestion.options ?? []).map((opt, idx) => {
                    const letter = String.fromCharCode(65 + idx);
                    const selected = answers[currentQuestion.id] === opt;
                    return (
                      <button
                        key={`${currentQuestion.id}_${idx}`}
                        type="button"
                        onClick={() => {
                          playTick();
                          setAnswers((prev) => ({
                            ...prev,
                            [currentQuestion.id]: opt,
                          }));
                        }}
                        className={`game-option-tile flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-all ${
                          selected
                            ? "border-[var(--highlight)] bg-[var(--accent-soft)] ring-1 ring-[var(--highlight)]/60"
                            : "border-[var(--border-subtle)] bg-[var(--surface-bg)] hover:border-[var(--border-strong)]"
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono text-xs font-black ${
                            selected
                              ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                              : "border border-[var(--border-strong)] bg-[var(--surface-panel)] text-[var(--text-secondary)]"
                          }`}
                        >
                          {letter}
                        </span>
                        <div className="min-w-0 flex-1 text-xs leading-relaxed text-[var(--text-primary)]">
                          <RichContent content={opt} />
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Prev / Next Navigation */}
                <div className="flex items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    disabled={currentIdx === 0}
                    onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2 text-xs font-bold text-[var(--text-primary)] disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span>Sebelumnya</span>
                  </button>

                  {currentIdx < questions.length - 1 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setCurrentIdx((i) =>
                          Math.min(questions.length - 1, i + 1)
                        )
                      }
                      className="game-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold"
                    >
                      <span>Soal Berikutnya</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void finishTryout()}
                      className="game-btn-emerald inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Kumpulkan Tryout</span>
                    </button>
                  )}
                </div>
              </div>

              {/* CBT Question Map Sidebar */}
              <aside className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Peta Nomor Soal
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {questions.map((q, idx) => {
                    const isCurrent = idx === currentIdx;
                    const isAnswered = Boolean(answers[q.id]);
                    const isFlagged = flaggedIds.has(q.id);
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => setCurrentIdx(idx)}
                        className={`flex h-9 items-center justify-center rounded-lg border font-mono text-xs font-bold transition-all ${
                          isCurrent
                            ? "border-[var(--highlight)] ring-2 ring-[var(--highlight)]/50"
                            : ""
                        } ${
                          isFlagged
                            ? "border-amber-400/70 bg-amber-500/20 text-amber-300"
                            : isAnswered
                            ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                            : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-1 border-t border-[var(--border-subtle)] pt-2.5 text-[10px] text-[var(--text-muted)]">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500/40 border border-emerald-400" />
                    <span>Sudah dijawab ({answeredCount})</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-amber-500/40 border border-amber-400" />
                    <span>Ragu-ragu ({flaggedIds.size})</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-[var(--surface-panel)] border border-[var(--border-subtle)]" />
                    <span>Belum dijawab ({questions.length - answeredCount})</span>
                  </div>
                  <p className="pt-1 text-[9px] text-[var(--text-muted)]">
                    Pintasan: <kbd className="font-mono">A–D</kbd> jawab ·{" "}
                    <kbd className="font-mono">←/→</kbd> pindah ·{" "}
                    <kbd className="font-mono">F</kbd> ragu
                  </p>
                </div>

                {confirmEarlySubmit ? (
                  <div className="mt-2 space-y-1.5 rounded-xl border border-amber-400/50 bg-amber-500/10 p-2.5 text-[11px]">
                    <p className="font-semibold text-amber-200">
                      Masih ada {questions.length - answeredCount} belum dijawab
                      {flaggedIds.size > 0 ? ` & ${flaggedIds.size} ragu` : ""}. Tetap kumpulkan?
                    </p>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => {
                          setConfirmEarlySubmit(false);
                          void finishTryout();
                        }}
                        className="game-btn-emerald flex-1 rounded-lg px-2 py-1 text-[10px] font-extrabold"
                      >
                        Ya, Kumpulkan
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmEarlySubmit(false)}
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-1 text-[10px] font-bold text-[var(--text-secondary)]"
                      >
                        Cek Lagi
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      if (
                        answeredCount < questions.length ||
                        flaggedIds.size > 0
                      ) {
                        setConfirmEarlySubmit(true);
                      } else {
                        void finishTryout();
                      }
                    }}
                    className="game-btn-emerald mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Selesai & Nilai</span>
                  </button>
                )}
              </aside>
            </div>
          )}

          {phase === "result" && resultStats && (
            <div className="space-y-5">
              {/* Score Banner */}
              <div className="rounded-2xl border border-[var(--highlight)]/45 bg-gradient-to-br from-[#0F234A] via-[#0C1730] to-[#081226] p-5 text-center sm:text-left">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="flex h-16 w-16 items-center justify-center rounded-2xl border-2 border-[var(--highlight)] bg-[var(--accent-bg)] font-mono text-3xl font-black text-white shadow-lg shadow-sky-500/25">
                      {resultStats.grade}
                    </div>
                    <div>
                      <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--highlight)]">
                        <Trophy className="h-3.5 w-3.5" />
                        <span>Rapor Simulasi Tryout CBT</span>
                      </div>
                      <h3 className="text-2xl font-black text-white">
                        Skor {resultStats.scorePct} / 100
                      </h3>
                      <p className="text-xs text-slate-300">
                        Benar {resultStats.correct} · Salah {resultStats.wrong} · Waktu{" "}
                        {formatClock(elapsedSeconds)}
                      </p>
                    </div>
                  </div>
                  <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-2 font-mono text-xs font-extrabold text-emerald-300">
                    <Sparkles className="h-4 w-4" />
                    <span>+{resultStats.scorePct >= 70 ? 60 : 35} Rank XP</span>
                  </div>
                </div>
              </div>

              {/* Per-Module Weakness Breakdown */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <Award className="h-3.5 w-3.5 text-[var(--highlight)]" />
                  <span>Analisis Performa per Modul</span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {resultStats.moduleBreakdown.map((m) => {
                    const pct = Math.round((m.correct / m.total) * 100);
                    return (
                      <div
                        key={m.title}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs font-bold">
                          <span className="truncate text-[var(--text-primary)]">
                            {m.title}
                          </span>
                          <span
                            className={`shrink-0 font-mono ${
                              pct >= 75
                                ? "text-emerald-400"
                                : pct >= 50
                                ? "text-amber-400"
                                : "text-rose-400"
                            }`}
                          >
                            {m.correct}/{m.total} ({pct}%)
                          </span>
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-elevated)]">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.max(4, pct)}%`,
                              backgroundColor:
                                pct >= 75
                                  ? "#22C55E"
                                  : pct >= 50
                                  ? "#F59E0B"
                                  : "#EF4444",
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Review Questions (Toggle Wrong Only vs All) */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                    <span>
                      Pembahasan ({resultStats.wrong} salah otomatis masuk Klinik Salah)
                    </span>
                  </div>
                  <div className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-0.5 text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => setReviewFilter("wrong")}
                      className={`rounded-md px-2 py-0.5 ${
                        reviewFilter === "wrong"
                          ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                          : "text-[var(--text-secondary)]"
                      }`}
                    >
                      Hanya Salah ({resultStats.wrong})
                    </button>
                    <button
                      type="button"
                      onClick={() => setReviewFilter("all")}
                      className={`rounded-md px-2 py-0.5 ${
                        reviewFilter === "all"
                          ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                          : "text-[var(--text-secondary)]"
                      }`}
                    >
                      Semua ({questions.length})
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                  {questions.map((q, idx) => {
                    const chosen = answers[q.id];
                    const isCorrect = Boolean(
                      chosen &&
                        chosen.trim().toLowerCase() ===
                          q.correctAnswer.trim().toLowerCase()
                    );
                    if (reviewFilter === "wrong" && isCorrect) return null;
                    return (
                      <div
                        key={q.id}
                        className={`rounded-xl border bg-[var(--surface-bg)] p-3.5 text-xs space-y-1.5 ${
                          isCorrect
                            ? "border-emerald-500/35"
                            : "border-rose-500/35"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`font-mono text-[10px] font-bold ${
                              isCorrect ? "text-emerald-400" : "text-rose-400"
                            }`}
                          >
                            Soal #{idx + 1} · {q.moduleTitle}
                          </span>
                          {isCorrect ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 text-rose-400" />
                          )}
                        </div>
                        <RichContent
                          content={q.question}
                          className="font-semibold text-[var(--text-primary)]"
                        />
                        <div
                          className={`text-[11px] ${
                            isCorrect ? "text-emerald-300" : "text-rose-300"
                          }`}
                        >
                          Jawabanmu: {chosen || "(Tidak dijawab)"}
                        </div>
                        {!isCorrect && (
                          <div className="text-[11px] font-semibold text-emerald-300">
                            Kunci: {q.correctAnswer}
                          </div>
                        )}
                        {q.explanation && (
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            {q.explanation}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPhase("setup")}
                  className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-4 py-2 text-xs font-bold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                >
                  Ulangi Tryout Baru
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="game-btn-primary rounded-xl px-4 py-2 text-xs font-extrabold"
                >
                  Selesai
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
