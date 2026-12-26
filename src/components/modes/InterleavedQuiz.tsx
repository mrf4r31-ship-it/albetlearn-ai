"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  Clock,
  Flame,
  ListChecks,
  Loader2,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type QuizItem,
  type StudyModule,
} from "@/lib/db/dexie";
import { syncModuleMasteryGating, updateBktMastery } from "@/lib/cognitive/bkt";
import { propagateFireCredit } from "@/lib/cognitive/fire";
import { getSubjectPromptInstruction } from "@/lib/ai/subjectProfiles";
import { RichContent } from "@/components/common/RichContent";
import { useSettingsStore } from "@/store/useSettingsStore";

interface QuizAnswerRecord {
  quiz: QuizItem;
  userAnswer: string;
  isCorrect: boolean;
  timedOut: boolean;
  durationMs: number;
}

interface InterleavedQuizProps {
  activeModule: StudyModule;
  onDataUpdated: () => Promise<void>;
}

function buildOrderedQuizzes(
  quizzes: QuizItem[],
  nodes: ConceptNode[],
  order: "interleaved" | "berurutan"
): QuizItem[] {
  if (order === "berurutan") {
    const nodeIndex = new Map(nodes.map((n, i) => [n.id, i]));
    return [...quizzes].sort((a, b) => {
      const ia = nodeIndex.get(a.nodeId) ?? 999;
      const ib = nodeIndex.get(b.nodeId) ?? 999;
      if (ia !== ib) return ia - ib;
      return a.createdAt - b.createdAt;
    });
  }

  // Interleaved: group by nodeId, shuffle within groups, then round-robin across nodes
  const groups = new Map<string, QuizItem[]>();
  for (const q of quizzes) {
    const list = groups.get(q.nodeId) ?? [];
    list.push(q);
    groups.set(q.nodeId, list);
  }

  const buckets = Array.from(groups.values()).map((bucket) => {
    const copy = [...bucket];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  });

  // Shuffle bucket order as well
  for (let i = buckets.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [buckets[i], buckets[j]] = [buckets[j], buckets[i]];
  }

  const interleaved: QuizItem[] = [];
  let added = true;
  while (added) {
    added = false;
    for (const bucket of buckets) {
      const next = bucket.shift();
      if (next) {
        interleaved.push(next);
        added = true;
      }
    }
  }
  return interleaved;
}

function estimateEssayCorrect(userText: string, expectedAnswer: string): boolean {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 4);

  const expectedWords = Array.from(new Set(clean(expectedAnswer)));
  if (expectedWords.length === 0) return userText.trim().length >= 15;
  const userSet = new Set(clean(userText));
  const matches = expectedWords.filter((w) => userSet.has(w)).length;
  return matches / expectedWords.length >= 0.3 || userText.trim().length >= 80;
}

function formatTypeLabel(type: QuizItem["format"]): string {
  switch (type) {
    case "pilihan_ganda":
      return "Pilihan Ganda";
    case "benar_salah":
      return "Benar / Salah";
    case "esai":
      return "Esai Singkat";
    case "studi_kasus":
      return "Studi Kasus";
  }
}

export function InterleavedQuiz({
  activeModule,
  onDataUpdated,
}: InterleavedQuizProps) {
  const { session, extraction, cognitive } = useSettingsStore();

  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [allQuizzes, setAllQuizzes] = useState<QuizItem[]>([]);
  const [deck, setDeck] = useState<QuizItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [loading, setLoading] = useState(true);

  // Per-question interaction state
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [essayInput, setEssayInput] = useState("");
  const [essayRevealed, setEssayRevealed] = useState(false);
  const [instantFeedback, setInstantFeedback] =
    useState<QuizAnswerRecord | null>(null);
  const [fireNotice, setFireNotice] = useState<string | null>(null);

  // Timer state
  const [secondsLeft, setSecondsLeft] = useState<number>(
    session.questionTimerSeconds
  );
  const questionStartRef = useRef<number>(0);

  // Completed session records
  const [answers, setAnswers] = useState<QuizAnswerRecord[]>([]);
  const [isFinished, setIsFinished] = useState(false);

  // AI extra quiz generation state
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [genSuccessMsg, setGenSuccessMsg] = useState<string | null>(null);

  const loadQuizData = useCallback(async () => {
    const [modNodes, modQuizzes] = await Promise.all([
      db.nodes.where("moduleId").equals(activeModule.id).toArray(),
      db.quizzes.where("moduleId").equals(activeModule.id).toArray(),
    ]);
    return { modNodes, modQuizzes };
  }, [activeModule.id]);

  const startNewRound = useCallback(
    (sourceQuizzes: QuizItem[], sourceNodes: ConceptNode[]) => {
      const ordered = buildOrderedQuizzes(
        sourceQuizzes,
        sourceNodes,
        session.quizOrder
      );
      setDeck(ordered);
      setCurrentIndex(0);
      setAnswers([]);
      setIsFinished(false);
      setSelectedOption(null);
      setEssayInput("");
      setEssayRevealed(false);
      setInstantFeedback(null);
      setFireNotice(null);
      setSecondsLeft(session.questionTimerSeconds);
      questionStartRef.current = Date.now();
    },
    [session.quizOrder, session.questionTimerSeconds]
  );

  useEffect(() => {
    let active = true;
    loadQuizData()
      .then(({ modNodes, modQuizzes }) => {
        if (!active) return;
        setNodes(modNodes);
        setAllQuizzes(modQuizzes);
        startNewRound(modQuizzes, modNodes);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadQuizData, startNewRound]);

  const currentQuiz = !isFinished ? deck[currentIndex] ?? null : null;

  const nodeMap = useMemo(
    () => new Map<string, ConceptNode>(nodes.map((n) => [n.id, n])),
    [nodes]
  );

  const currentNode = currentQuiz ? nodeMap.get(currentQuiz.nodeId) ?? null : null;
  const isChoiceType =
    currentQuiz !== null &&
    (currentQuiz.format === "pilihan_ganda" ||
      currentQuiz.format === "benar_salah") &&
    Array.isArray(currentQuiz.options) &&
    currentQuiz.options.length > 0;

  const advanceOrFinish = useCallback(
    (nextIndex: number) => {
      if (nextIndex >= deck.length) {
        setIsFinished(true);
        setInstantFeedback(null);
      } else {
        setCurrentIndex(nextIndex);
        setSelectedOption(null);
        setEssayInput("");
        setEssayRevealed(false);
        setInstantFeedback(null);
        setSecondsLeft(session.questionTimerSeconds);
        questionStartRef.current = Date.now();
      }
    },
    [deck.length, session.questionTimerSeconds]
  );

  const persistQuizOutcome = useCallback(
    async (
      quiz: QuizItem,
      userAnswer: string,
      isCorrect: boolean,
      timedOut: boolean
    ) => {
      const nowMs = Date.now();
      const durationMs = Math.max(
        0,
        nowMs - (questionStartRef.current || nowMs)
      );

      // 1. Update quiz attempt & misconception stats
      await db.quizzes.update(quiz.id, {
        attempts: (quiz.attempts ?? 0) + 1,
        correctCount: (quiz.correctCount ?? 0) + (isCorrect ? 1 : 0),
        misconceptionCount:
          (quiz.misconceptionCount ?? 0) + (isCorrect ? 0 : 1),
        lastMisconception: isCorrect ? quiz.lastMisconception : userAnswer,
        updatedAt: nowMs,
      });

      // 2. Update BKT Mastery & FIRe on ConceptNode
      const latestNode = await db.nodes.get(quiz.nodeId);
      let bktBefore = latestNode?.masteryScore ?? 0;
      let bktAfter = bktBefore;
      let fireCreditApplied = 0;

      if (latestNode) {
        bktBefore = latestNode.masteryScore;
        bktAfter = updateBktMastery(bktBefore, isCorrect, {
          confidence: isCorrect ? "ragu" : "yakin",
        });

        const nextHasMisconception =
          !isCorrect && cognitive.misconceptionLoop
            ? true
            : isCorrect && bktAfter >= cognitive.bktThreshold
              ? false
              : latestNode.hasMisconception;

        await db.nodes.update(latestNode.id, {
          masteryScore: bktAfter,
          hasMisconception: nextHasMisconception,
          misconceptionCount:
            (latestNode.misconceptionCount ?? 0) + (isCorrect ? 0 : 1),
          lastReviewedAt: nowMs,
          updatedAt: nowMs,
        });

        if (isCorrect && bktAfter > bktBefore) {
          const fireRes = await propagateFireCredit({
            moduleId: activeModule.id,
            completedNodeId: latestNode.id,
            baseDelta: bktAfter - bktBefore,
            fireEnabled: cognitive.fireEnabled,
            fireCreditWeightPercent: cognitive.fireCreditWeight,
            bktThreshold: cognitive.bktThreshold,
            masteryGating: cognitive.masteryGating,
          });
          fireCreditApplied = fireRes.totalCredit;
          if (fireRes.applied) {
            setFireNotice(
              `FIRe +${Math.round(fireRes.totalCredit * 100)}% mengalir ke ${fireRes.affectedNodes.length} prasyarat`
            );
          } else {
            await syncModuleMasteryGating(activeModule.id, {
              masteryGating: cognitive.masteryGating,
              bktThreshold: cognitive.bktThreshold,
            });
          }
        } else {
          await syncModuleMasteryGating(activeModule.id, {
            masteryGating: cognitive.masteryGating,
            bktThreshold: cognitive.bktThreshold,
          });
        }
      }

      // 3. Log study interaction
      await db.studyLogs.put({
        id: `log_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
        moduleId: activeModule.id,
        nodeId: quiz.nodeId,
        itemId: quiz.id,
        mode: "quiz",
        isCorrect,
        bktBefore,
        bktAfter,
        fireCreditApplied,
        durationMs,
        notes: timedOut ? "Waktu habis" : quiz.format,
        createdAt: nowMs,
      });

      const record: QuizAnswerRecord = {
        quiz,
        userAnswer,
        isCorrect,
        timedOut,
        durationMs,
      };
      setAnswers((prev) => [...prev, record]);

      const refreshedNodes = await db.nodes
        .where("moduleId")
        .equals(activeModule.id)
        .toArray();
      setNodes(refreshedNodes);
      await onDataUpdated();

      if (session.feedbackTiming === "instan") {
        setInstantFeedback(record);
      } else {
        advanceOrFinish(currentIndex + 1);
      }
    },
    [
      activeModule.id,
      advanceOrFinish,
      cognitive.bktThreshold,
      cognitive.fireCreditWeight,
      cognitive.fireEnabled,
      cognitive.masteryGating,
      cognitive.misconceptionLoop,
      currentIndex,
      onDataUpdated,
      session.feedbackTiming,
    ]
  );

  // Per-question countdown timer (respects session.questionTimerSeconds)
  useEffect(() => {
    if (
      session.questionTimerSeconds <= 0 ||
      !currentQuiz ||
      isFinished ||
      instantFeedback !== null
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          void persistQuizOutcome(
            currentQuiz,
            "(Waktu habis — tidak terjawab)",
            false,
            true
          );
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [
    session.questionTimerSeconds,
    currentQuiz,
    isFinished,
    instantFeedback,
    persistQuizOutcome,
  ]);

  const handleSubmitChoice = () => {
    if (!currentQuiz || !selectedOption || instantFeedback) return;
    const isCorrect =
      selectedOption.trim().toLowerCase() ===
      currentQuiz.correctAnswer.trim().toLowerCase();
    void persistQuizOutcome(currentQuiz, selectedOption, isCorrect, false);
  };

  const handleEssayAction = () => {
    if (!currentQuiz || !essayInput.trim()) return;
    if (session.feedbackTiming === "instan") {
      setEssayRevealed(true);
    } else {
      // Mode Ujian: auto-evaluate heuristically & move straight to next question
      const autoOk = estimateEssayCorrect(essayInput, currentQuiz.correctAnswer);
      void persistQuizOutcome(currentQuiz, essayInput.trim(), autoOk, false);
    }
  };

  // End-of-session node weakness stats
  const nodeWeaknessStats = useMemo(() => {
    const statsByNode = new Map<
      string,
      { node: ConceptNode; total: number; correct: number; wrong: number }
    >();

    for (const ans of answers) {
      const node = nodeMap.get(ans.quiz.nodeId);
      if (!node) continue;
      const entry = statsByNode.get(node.id) ?? {
        node,
        total: 0,
        correct: 0,
        wrong: 0,
      };
      entry.total += 1;
      if (ans.isCorrect) entry.correct += 1;
      else entry.wrong += 1;
      statsByNode.set(node.id, entry);
    }

    return Array.from(statsByNode.values())
      .map((item) => ({
        ...item,
        accuracy: item.total > 0 ? Math.round((item.correct / item.total) * 100) : 0,
        masteryPercent: Math.round(item.node.masteryScore * 100),
      }))
      .sort(
        (a, b) =>
          a.accuracy - b.accuracy || a.masteryPercent - b.masteryPercent
      );
  }, [answers, nodeMap]);

  const wrongRecords = useMemo(
    () => answers.filter((a) => !a.isCorrect),
    [answers]
  );

  const handleRetryWrong = () => {
    if (wrongRecords.length === 0) return;
    setGenError(null);
    setGenSuccessMsg(null);
    startNewRound(
      wrongRecords.map((r) => r.quiz),
      nodes
    );
  };

  const handleGenerateMoreQuizzes = async () => {
    if (generating || nodes.length === 0) return;
    setGenerating(true);
    setGenError(null);
    setGenSuccessMsg(null);

    try {
      // Pick up to 3 weakest nodes based on session weakness + lowest BKT mastery
      const weakFromSession = nodeWeaknessStats
        .filter((s) => s.accuracy < 80 || s.wrong > 0)
        .map((s) => s.node);

      const fallbackWeak = [...nodes].sort(
        (a, b) => a.masteryScore - b.masteryScore
      );

      const chosenMap = new Map<string, ConceptNode>();
      for (const n of [...weakFromSession, ...fallbackWeak]) {
        if (chosenMap.size >= 3) break;
        chosenMap.set(n.id, n);
      }

      const targetNodes = Array.from(chosenMap.values());

      const res = await fetch("/api/ai/quiz-gen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          moduleTitle: activeModule.title,
          subjectDomain: activeModule.subjectDomain ?? "auto",
          subjectInstruction: getSubjectPromptInstruction(
            activeModule.subjectDomain ?? "auto",
            "quiz"
          ),
          weakNodes: targetNodes.map((n) => ({
            id: n.id,
            title: n.title,
            microLesson: n.microLesson || n.summary,
            workedExample: n.workedExample,
            masteryScore: n.masteryScore,
            misconceptionCount: n.misconceptionCount ?? 0,
          })),
          existingQuestions: allQuizzes.map((q) => q.question).slice(0, 20),
          settings: {
            language: extraction.language,
            quizFormat: extraction.quizFormat,
            depth: extraction.depth,
            tutorStyle: extraction.tutorStyle,
          },
        }),
      });

      const data = (await res.json()) as {
        quizzes?: {
          id: string;
          nodeId: string;
          type: QuizItem["format"];
          question: string;
          options: string[];
          correctAnswer: string;
          explanation: string;
        }[];
        error?: string;
      };

      if (!res.ok || !data.quizzes || data.quizzes.length === 0) {
        throw new Error(
          data.error ?? "Gagal membuat soal tambahan AI."
        );
      }

      const now = Date.now();
      const newQuizItems: QuizItem[] = data.quizzes.map((q, idx) => ({
        id: `${activeModule.id}__aiq_${now}_${idx + 1}`,
        moduleId: activeModule.id,
        nodeId: q.nodeId,
        format: q.type,
        question: q.question,
        options: q.options.length > 0 ? q.options : undefined,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation,
        difficulty: 3,
        attempts: 0,
        correctCount: 0,
        misconceptionCount: 0,
        createdAt: now + idx,
        updatedAt: now + idx,
      }));

      await db.transaction("rw", [db.quizzes, db.modules], async () => {
        await db.quizzes.bulkPut(newQuizItems);
        const totalQuizzes = await db.quizzes
          .where("moduleId")
          .equals(activeModule.id)
          .count();
        await db.modules.update(activeModule.id, {
          quizCount: totalQuizzes,
          updatedAt: now,
        });
      });

      const updatedQuizzes = [...allQuizzes, ...newQuizItems];
      setAllQuizzes(updatedQuizzes);
      await onDataUpdated();
      setGenSuccessMsg(
        `${newQuizItems.length} soal tambahan tersimpan ke AlbetLearnDB! Memulai sesi soal baru...`
      );
      startNewRound(newQuizItems, nodes);
    } catch (err) {
      setGenError(
        err instanceof Error ? err.message : "Gagal menghasilkan soal AI."
      );
    } finally {
      setGenerating(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-[420px] items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-xs text-[var(--text-secondary)]">
        Menyiapkan bank soal kuis dari AlbetLearnDB...
      </div>
    );
  }

  if (allQuizzes.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-panel)] p-8 text-center">
        <p className="text-sm font-bold text-[var(--text-primary)]">
          Belum ada soal kuis di modul ini.
        </p>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          Anda dapat langsung membuat 5 soal diagnosis dari node konsep yang ada.
        </p>
        <button
          type="button"
          disabled={generating || nodes.length === 0}
          onClick={() => void handleGenerateMoreQuizzes()}
          className="mt-5 inline-flex items-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2.5 text-xs font-bold text-[var(--accent-fg)] disabled:opacity-50"
        >
          {generating ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          <span>Generate 5 Soal Tambahan AI</span>
        </button>
        {genError && (
          <p className="mt-3 text-xs text-[#ef4444]">{genError}</p>
        )}
      </div>
    );
  }

  // END OF SESSION SUMMARY + NODE WEAKNESS BAR CHART
  if (isFinished) {
    const total = answers.length;
    const correct = answers.filter((a) => a.isCorrect).length;
    const scorePct = total > 0 ? Math.round((correct / total) * 100) : 0;

    return (
      <div className="space-y-5">
        {/* Summary Hero */}
        <section className="rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                <CheckCircle2 className="h-3 w-3 text-[#22c55e]" />
                <span>
                  Diagnosis Sesi Selesai ·{" "}
                  {session.feedbackTiming === "akhir_sesi"
                    ? "Mode Ujian"
                    : "Pembahasan Langsung"}
                </span>
              </div>
              <h2 className="mt-2.5 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                Skor {scorePct}%{" "}
                <span className="font-mono text-base font-normal text-[var(--text-secondary)]">
                  ({correct}/{total} benar)
                </span>
              </h2>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Skor penguasaan BKT setiap node dan catatan sesi telah disimpan ke
                AlbetLearnDB.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {wrongRecords.length > 0 && (
                <button
                  type="button"
                  onClick={handleRetryWrong}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#ef4444] bg-[rgba(239,68,68,0.12)] px-3.5 py-2.5 text-xs font-bold text-[#ef4444] hover:bg-[rgba(239,68,68,0.2)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Ulangi Soal Salah ({wrongRecords.length})</span>
                </button>
              )}

              <button
                type="button"
                disabled={generating}
                onClick={() => void handleGenerateMoreQuizzes()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-3.5 py-2.5 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {generating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>Generate Soal Tambahan AI</span>
              </button>

              <button
                type="button"
                onClick={() => startNewRound(allQuizzes, nodes)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Ulangi Semua</span>
              </button>
            </div>
          </div>

          {genError && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-[#ef4444] bg-[rgba(239,68,68,0.1)] p-3 text-xs text-[var(--text-primary)]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#ef4444]" />
              <span>{genError}</span>
            </div>
          )}
          {genSuccessMsg && (
            <div className="mt-4 rounded-xl border border-[#22c55e] bg-[rgba(34,197,94,0.12)] p-3 text-xs font-semibold text-[var(--text-primary)]">
              {genSuccessMsg}
            </div>
          )}
        </section>

        {/* Weakness Bar Chart Per Node */}
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[var(--text-primary)]" />
            <h3 className="text-sm font-bold text-[var(--text-primary)]">
              Grafik Kelemahan per Node Konsep (Terlemah di Atas)
            </h3>
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Menampilkan akurasi kuis sesi ini dibandingkan penguasaan BKT saat ini.
          </p>

          <div className="mt-4 space-y-3">
            {nodeWeaknessStats.map((stat) => {
              const barColor =
                stat.accuracy < 50
                  ? "#ef4444"
                  : stat.accuracy < 80
                    ? "#eab308"
                    : "#22c55e";
              return (
                <div
                  key={stat.node.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[var(--text-primary)]">
                      {stat.node.title}
                    </span>
                    <div className="flex items-center gap-3 font-mono text-[11px]">
                      <span style={{ color: barColor }} className="font-bold">
                        Akurasi {stat.accuracy}% ({stat.correct}/{stat.total})
                      </span>
                      <span className="text-[var(--text-muted)]">
                        BKT {stat.masteryPercent}%
                      </span>
                    </div>
                  </div>
                  <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.max(4, stat.accuracy)}%`,
                        backgroundColor: barColor,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Full Question Review (Critical for Mode Ujian / akhir_sesi) */}
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-6 space-y-3">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            Pembahasan Lengkap ({answers.length} Soal)
          </h3>
          {answers.map((ans, idx) => (
            <div
              key={`${ans.quiz.id}_${idx}`}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="text-xs font-bold text-[var(--text-primary)]">
                  {idx + 1}. {ans.quiz.question}
                </div>
                <span
                  className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase"
                  style={{
                    backgroundColor: ans.isCorrect
                      ? "rgba(34, 197, 94, 0.16)"
                      : "rgba(239, 68, 68, 0.16)",
                    color: ans.isCorrect ? "#22c55e" : "#ef4444",
                  }}
                >
                  {ans.isCorrect ? "Benar" : ans.timedOut ? "Waktu Habis" : "Salah"}
                </span>
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                <strong>Jawaban Anda:</strong> {ans.userAnswer}
              </div>
              <div className="text-xs text-[var(--text-primary)]">
                <strong>Kunci Jawaban:</strong> {ans.quiz.correctAnswer}
              </div>
              <p className="border-t border-[var(--border-subtle)] pt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                {ans.quiz.explanation}
              </p>
            </div>
          ))}
        </section>
      </div>
    );
  }

  // ACTIVE QUESTION VIEW
  if (!currentQuiz) return null;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      {/* Progress + Order + Timer Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4 py-2.5 text-xs">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-mono">
            <ListChecks className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <strong className="text-[var(--text-primary)]">
              {currentIndex + 1}/{deck.length}
            </strong>
          </span>
          <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-0.5 font-mono text-[10px] uppercase text-[var(--text-secondary)]">
            {session.quizOrder === "interleaved" ? "Interleaving" : "Berurutan"}
          </span>
          <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-0.5 font-mono text-[10px] uppercase text-[var(--text-secondary)]">
            {session.feedbackTiming === "instan"
              ? "Pembahasan Langsung"
              : "Mode Ujian"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {session.questionTimerSeconds > 0 ? (
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs font-bold ${
                secondsLeft <= 10
                  ? "border-[#ef4444] bg-[rgba(239,68,68,0.16)] text-[#ef4444]"
                  : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-primary)]"
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>{secondsLeft}s</span>
            </span>
          ) : (
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              Tanpa Timer
            </span>
          )}
        </div>
      </div>

      {fireNotice && (
        <div className="flex items-center gap-2 rounded-xl border border-[#f59e0b] bg-[var(--surface-panel)] px-4 py-2 text-xs font-mono text-[#f59e0b]">
          <Flame className="h-3.5 w-3.5 shrink-0" />
          <span>{fireNotice}</span>
        </div>
      )}

      {/* Question Card */}
      <div className="rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--surface-panel)] p-5 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {currentNode && (
              <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)]">
                {currentNode.title}
              </span>
            )}
            <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[var(--text-secondary)]">
              {formatTypeLabel(currentQuiz.format)}
            </span>
          </div>
          {currentQuiz.misconceptionCount > 0 && (
            <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-[#ef4444]">
              <AlertTriangle className="h-3 w-3" />
              Riwayat salah {currentQuiz.misconceptionCount}x
            </span>
          )}
        </div>

        {(activeModule.subjectDomain === "humanities" ||
          currentQuiz.format === "studi_kasus") && (
          <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-4 py-3 text-xs text-[var(--text-secondary)]">
            <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-primary)]">
              Panduan Skenario & Studi Kasus
            </div>
            <p className="mt-1">
              Analisis konteks kasus dengan alur{" "}
              <strong className="text-[var(--text-primary)]">
                Klaim → Bukti → Penalaran
              </strong>{" "}
              sebelum memilih atau menuliskan jawaban.
            </p>
          </div>
        )}

        <div className="text-base font-bold leading-relaxed text-[var(--text-primary)] sm:text-lg">
          <RichContent content={currentQuiz.question} />
        </div>

        {/* Answer Input: Choice vs Essay */}
        {isChoiceType && currentQuiz.options ? (
          <div className="space-y-2.5">
            {currentQuiz.options.map((option, idx) => {
              const isSelected = selectedOption === option;
              const isCorrectOption =
                option.trim().toLowerCase() ===
                currentQuiz.correctAnswer.trim().toLowerCase();

              let borderClass =
                "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-primary)] hover:border-[var(--border-strong)]";

              if (instantFeedback) {
                if (isCorrectOption) {
                  borderClass =
                    "border-[#22c55e] bg-[rgba(34,197,94,0.14)] text-[var(--text-primary)]";
                } else if (isSelected && !isCorrectOption) {
                  borderClass =
                    "border-[#ef4444] bg-[rgba(239,68,68,0.14)] text-[var(--text-primary)]";
                }
              } else if (isSelected) {
                borderClass =
                  "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]";
              }

              return (
                <button
                  key={`${option}_${idx}`}
                  type="button"
                  disabled={instantFeedback !== null}
                  onClick={() => setSelectedOption(option)}
                  className={`flex w-full items-center gap-3 rounded-xl border-2 px-4 py-3 text-left text-sm font-medium transition-colors ${borderClass}`}
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-current/25 font-mono text-xs font-bold">
                    {String.fromCharCode(65 + idx)}
                  </span>
                  <span className="flex-1">{option}</span>
                </button>
              );
            })}

            {!instantFeedback && (
              <div className="pt-2">
                <button
                  type="button"
                  disabled={!selectedOption}
                  onClick={handleSubmitChoice}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-3 text-sm font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  <span>
                    {session.feedbackTiming === "instan"
                      ? "Periksa Jawaban"
                      : "Simpan & Soal Berikutnya"}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <textarea
              rows={5}
              disabled={instantFeedback !== null}
              value={essayInput}
              onChange={(e) => setEssayInput(e.target.value)}
              placeholder="Tuliskan jawaban dan penalaran Anda dengan ringkas dan jelas..."
              className="w-full resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-bg)] focus:outline-none disabled:opacity-70"
            />

            {!essayRevealed && !instantFeedback && (
              <button
                type="button"
                disabled={essayInput.trim().length < 5}
                onClick={handleEssayAction}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-3 text-sm font-bold text-[var(--accent-fg)] disabled:opacity-40"
              >
                <span>
                  {session.feedbackTiming === "instan"
                    ? "Bandingkan dengan Kunci Rubrik"
                    : "Simpan Jawaban & Lanjut"}
                </span>
                <ArrowRight className="h-4 w-4" />
              </button>
            )}

            {essayRevealed && !instantFeedback && (
              <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-4 space-y-3">
                <div>
                  <div className="font-mono text-[10px] font-bold uppercase text-[var(--text-muted)]">
                    Kunci Jawaban / Rubrik Inti
                  </div>
                  <p className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
                    {currentQuiz.correctAnswer}
                  </p>
                </div>
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {currentQuiz.explanation}
                </p>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      void persistQuizOutcome(
                        currentQuiz,
                        essayInput.trim(),
                        false,
                        false
                      )
                    }
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#ef4444] bg-[rgba(239,68,68,0.12)] px-3 py-2.5 text-xs font-bold text-[#ef4444]"
                  >
                    <X className="h-4 w-4" />
                    <span>Masih Kurang Tepat</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void persistQuizOutcome(
                        currentQuiz,
                        essayInput.trim(),
                        true,
                        false
                      )
                    }
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#22c55e] bg-[rgba(34,197,94,0.14)] px-3 py-2.5 text-xs font-bold text-[#22c55e]"
                  >
                    <Check className="h-4 w-4" />
                    <span>Jawaban Saya Tepat</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Instant Feedback Panel */}
        {instantFeedback && (
          <div
            className="rounded-xl border-2 p-4 space-y-3"
            style={{
              borderColor: instantFeedback.isCorrect ? "#22c55e" : "#ef4444",
              backgroundColor: instantFeedback.isCorrect
                ? "rgba(34, 197, 94, 0.1)"
                : "rgba(239, 68, 68, 0.1)",
            }}
          >
            <div className="flex items-center justify-between">
              <span
                className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider"
                style={{
                  color: instantFeedback.isCorrect ? "#22c55e" : "#ef4444",
                }}
              >
                {instantFeedback.isCorrect ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Jawaban Tepat!</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-4 w-4" />
                    <span>
                      {instantFeedback.timedOut
                        ? "Waktu Habis"
                        : "Belum Tepat — Koreksi Miskonsepsi"}
                    </span>
                  </>
                )}
              </span>
            </div>
            <div className="text-xs leading-relaxed text-[var(--text-primary)]">
              <RichContent content={currentQuiz.explanation} />
            </div>
            <button
              type="button"
              onClick={() => advanceOrFinish(currentIndex + 1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2 text-xs font-bold text-[var(--accent-fg)]"
            >
              <span>
                {currentIndex + 1 >= deck.length
                  ? "Lihat Hasil Diagnosis"
                  : "Soal Berikutnya"}
              </span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
