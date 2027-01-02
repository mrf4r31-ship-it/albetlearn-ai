"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  HelpCircle,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type QuizItem,
  type StudyModule,
} from "@/lib/db/dexie";
import {
  syncModuleMasteryGating,
  updateBktMastery,
  type ConfidenceLevel,
} from "@/lib/cognitive/bkt";
import { propagateFireCredit } from "@/lib/cognitive/fire";
import { confidenceToNumeric } from "@/lib/cognitive/fsrs";
import { RichContent } from "@/components/common/RichContent";
import { useSettingsStore } from "@/store/useSettingsStore";

interface DiagnosticTestProps {
  studyModule: StudyModule;
  onComplete: () => Promise<void>;
  onSkip: () => void;
}

interface DiagnosticOutcome {
  nodeId: string;
  nodeTitle: string;
  isCorrect: boolean;
  confidence: ConfidenceLevel;
  autoMastered: boolean;
}

const CONFIDENCE_BTNS: {
  id: ConfidenceLevel;
  label: string;
  icon: typeof HelpCircle;
}[] = [
  { id: "tebak", label: "Tebak", icon: HelpCircle },
  { id: "ragu", label: "Ragu", icon: AlertCircle },
  { id: "yakin", label: "Yakin", icon: ShieldCheck },
];

export function DiagnosticTest({
  studyModule,
  onComplete,
  onSkip,
}: DiagnosticTestProps) {
  const { cognitive } = useSettingsStore();

  const [questions, setQuestions] = useState<QuizItem[]>([]);
  const [nodesMap, setNodesMap] = useState<Map<string, ConceptNode>>(new Map());
  const [loading, setLoading] = useState(true);

  const [index, setIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [essayAnswer, setEssayAnswer] = useState("");
  const [confidence, setConfidence] = useState<ConfidenceLevel>("yakin");
  const [outcomes, setOutcomes] = useState<DiagnosticOutcome[]>([]);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      db.quizzes.where("moduleId").equals(studyModule.id).toArray(),
      db.nodes.where("moduleId").equals(studyModule.id).toArray(),
    ])
      .then(([allQuizzes, allNodes]) => {
        if (!active) return;
        const nMap = new Map(allNodes.map((n) => [n.id, n]));
        // Pick up to 5 questions covering distinct nodes first
        const seenNodes = new Set<string>();
        const picked: QuizItem[] = [];
        for (const q of allQuizzes) {
          if (picked.length >= 5) break;
          if (!seenNodes.has(q.nodeId)) {
            seenNodes.add(q.nodeId);
            picked.push(q);
          }
        }
        for (const q of allQuizzes) {
          if (picked.length >= 5) break;
          if (!picked.some((p) => p.id === q.id)) picked.push(q);
        }

        setNodesMap(nMap);
        setQuestions(picked);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [studyModule.id]);

  const current = questions[index] ?? null;
  const isChoice =
    current !== null &&
    Array.isArray(current.options) &&
    current.options.length > 0;

  const handleSubmit = async () => {
    if (!current) return;
    const userAnswer = isChoice ? selectedOption ?? "" : essayAnswer.trim();
    if (!userAnswer) return;

    const isCorrect = isChoice
      ? userAnswer.trim().toLowerCase() ===
        current.correctAnswer.trim().toLowerCase()
      : userAnswer.length >= 25;

    const autoMastered = isCorrect && confidence === "yakin";
    const nowMs = Date.now();
    const node = await db.nodes.get(current.nodeId);

    let bktBefore = node?.masteryScore ?? 0;
    let bktAfter = bktBefore;
    let fireApplied = 0;

    if (node) {
      bktBefore = node.masteryScore;
      bktAfter = autoMastered
        ? Math.min(1, Math.max(0.92, cognitive.bktThreshold + 0.05))
        : updateBktMastery(bktBefore, isCorrect, { confidence });

      await db.nodes.update(node.id, {
        masteryScore: Number(bktAfter.toFixed(4)),
        hasMisconception: !isCorrect && confidence === "yakin",
        lastReviewedAt: nowMs,
        updatedAt: nowMs,
      });

      if (autoMastered || (isCorrect && bktAfter > bktBefore)) {
        const fireRes = await propagateFireCredit({
          moduleId: studyModule.id,
          completedNodeId: node.id,
          baseDelta: Math.max(0.15, bktAfter - bktBefore),
          fireEnabled: cognitive.fireEnabled,
          fireCreditWeightPercent: cognitive.fireCreditWeight,
          bktThreshold: cognitive.bktThreshold,
          masteryGating: cognitive.masteryGating,
        });
        fireApplied = fireRes.totalCredit;
        if (!fireRes.applied) {
          await syncModuleMasteryGating(studyModule.id, {
            masteryGating: cognitive.masteryGating,
            bktThreshold: cognitive.bktThreshold,
          });
        }
      }
    }

    await db.studyLogs.put({
      id: `log_diag_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
      moduleId: studyModule.id,
      nodeId: current.nodeId,
      itemId: current.id,
      mode: "quiz",
      isCorrect,
      confidence: confidenceToNumeric(confidence),
      bktBefore,
      bktAfter,
      fireCreditApplied: fireApplied,
      durationMs: 0,
      notes: autoMastered
        ? "Tes Diagnostik: Auto-Mastered (Benar + Yakin)"
        : "Tes Diagnostik Awal",
      createdAt: nowMs,
    });

    setOutcomes((prev) => [
      ...prev,
      {
        nodeId: current.nodeId,
        nodeTitle: nodesMap.get(current.nodeId)?.title ?? "Konsep",
        isCorrect,
        confidence,
        autoMastered,
      },
    ]);

    if (index + 1 >= questions.length) {
      setFinished(true);
    } else {
      setIndex((i) => i + 1);
      setSelectedOption(null);
      setEssayAnswer("");
      setConfidence("yakin");
    }
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-6 text-center text-xs text-[var(--text-secondary)]">
        Menyiapkan Tes Diagnostik Cepat...
      </div>
    );
  }

  if (questions.length === 0) {
    return (
      <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-6 text-center space-y-3">
        <p className="text-sm font-semibold text-[var(--text-primary)]">
          Modul belum memiliki soal diagnostik.
        </p>
        <button
          type="button"
          onClick={onSkip}
          className="rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2 text-xs font-bold text-[var(--accent-fg)]"
        >
          Lanjut ke Ruang Belajar
        </button>
      </div>
    );
  }

  if (finished) {
    const masteredCount = outcomes.filter((o) => o.autoMastered).length;
    const priorityCount = outcomes.length - masteredCount;

    return (
      <section className="rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--surface-panel)] p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--status-ok-soft)] px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[var(--status-ok)]">
              <CheckCircle2 className="h-3 w-3" />
              <span>Tes Diagnostik Selesai</span>
            </span>
            <h2 className="mt-2 text-lg font-bold text-[var(--text-primary)]">
              {masteredCount} Konsep Otomatis Mastered · {priorityCount} Fokus
              Belajar
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Konsep yang Anda jawab benar dengan keyakinan tinggi langsung
              ditandai hijau (Mastered) agar waktu belajar fokus ke materi baru.
            </p>
          </div>
        </div>

        <div className="space-y-2">
          {outcomes.map((o, idx) => (
            <div
              key={`${o.nodeId}_${idx}`}
              className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2.5 text-xs"
            >
              <span className="font-semibold text-[var(--text-primary)]">
                {o.nodeTitle}
              </span>
              <span
                className="rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase"
                style={{
                  backgroundColor: o.autoMastered
                    ? "rgba(34, 197, 94, 0.16)"
                    : o.isCorrect
                      ? "rgba(234, 179, 8, 0.16)"
                      : "rgba(239, 68, 68, 0.16)",
                  color: o.autoMastered
                    ? "#22c55e"
                    : o.isCorrect
                      ? "#eab308"
                      : "#ef4444",
                }}
              >
                {o.autoMastered
                  ? "Mastered"
                  : o.isCorrect
                    ? "Perlu Penguatan"
                    : "Prioritas"}
              </span>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void onComplete()}
          className="inline-flex items-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-5 py-2.5 text-xs font-bold text-[var(--accent-fg)]"
        >
          <span>Mulai Belajar di Knowledge Graph</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--surface-panel)] p-5 sm:p-6 space-y-4">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[var(--text-primary)]" />
          <span className="text-xs font-bold text-[var(--text-primary)]">
            Tes Diagnostik Cepat ({index + 1}/{questions.length})
          </span>
        </div>
        <button
          type="button"
          onClick={onSkip}
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <X className="h-3 w-3" />
          <span>Lewati</span>
        </button>
      </div>

      {current && (
        <>
          <div className="text-xs font-semibold text-[var(--text-muted)]">
            Konsep: {nodesMap.get(current.nodeId)?.title ?? "Materi"}
          </div>

          <div className="text-base font-bold text-[var(--text-primary)]">
            <RichContent content={current.question} />
          </div>

          {isChoice && current.options ? (
            <div className="space-y-2">
              {current.options.map((opt, i) => {
                const active = selectedOption === opt;
                return (
                  <button
                    key={`${opt}_${i}`}
                    type="button"
                    onClick={() => setSelectedOption(opt)}
                    className={`flex w-full items-start gap-2.5 rounded-xl border-2 px-3.5 py-2.5 text-left text-xs font-medium transition-colors ${
                      active
                        ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <span className="font-mono font-bold">
                      {String.fromCharCode(65 + i)}.
                    </span>
                    <span className="flex-1">{opt}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <textarea
              rows={3}
              value={essayAnswer}
              onChange={(e) => setEssayAnswer(e.target.value)}
              placeholder="Tuliskan jawaban singkat Anda..."
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3 text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
            />
          )}

          {/* Confidence Picker */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3">
            <div className="mb-2 text-[11px] font-semibold text-[var(--text-secondary)]">
              Tingkat Keyakinan (Benar + Yakin = Otomatis Mastered):
            </div>
            <div className="grid grid-cols-3 gap-2">
              {CONFIDENCE_BTNS.map((btn) => {
                const Icon = btn.icon;
                const active = confidence === btn.id;
                return (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => setConfidence(btn.id)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-bold transition-colors ${
                      active
                        ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)]"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{btn.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={isChoice ? !selectedOption : essayAnswer.trim().length < 5}
              onClick={() => void handleSubmit()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2.5 text-xs font-bold text-[var(--accent-fg)] disabled:opacity-40"
            >
              <span>
                {index + 1 >= questions.length
                  ? "Selesaikan Diagnostik"
                  : "Lanjut"}
              </span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </>
      )}
    </section>
  );
}
