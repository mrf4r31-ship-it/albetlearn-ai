"use client";

import { useEffect, useMemo, useState } from "react";
import { createEmptyCard } from "ts-fsrs";
import {
  AlertCircle,
  AlertTriangle,
  Brain,
  CheckCircle2,
  Clock,
  Layers,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Send,
  Sparkles,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type Flashcard,
  type StudyModule,
} from "@/lib/db/dexie";
import type { OfflineBlurtingResult } from "@/lib/ai/offlineFallback";
import { playCorrect, playTick, playTimerTick } from "@/lib/audio/soundEngine";
import { useSettingsStore } from "@/store/useSettingsStore";

interface BlurtingModeProps {
  activeModule: StudyModule;
  onDataUpdated: () => Promise<void>;
}

function formatTimer(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function BlurtingMode({
  activeModule,
  onDataUpdated,
}: BlurtingModeProps) {
  const { extraction } = useSettingsStore();
  const awardXp = useSettingsStore((s) => s.awardXp);

  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [selectedScope, setSelectedScope] = useState<string>("all");
  const [durationMinutes, setDurationMinutes] = useState<3 | 5>(3);
  const [secondsLeft, setSecondsLeft] = useState<number>(180);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);

  const [userText, setUserText] = useState("");
  const [evaluating, setEvaluating] = useState(false);
  const [result, setResult] = useState<OfflineBlurtingResult | null>(null);
  const [engineLabel, setEngineLabel] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [addedMissedCount, setAddedMissedCount] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    db.nodes
      .where("moduleId")
      .equals(activeModule.id)
      .toArray()
      .then((rows) => {
        if (active) setNodes(rows);
      })
      .catch(() => {
        if (active) setNodes([]);
      });
    return () => {
      active = false;
    };
  }, [activeModule.id]);

  useEffect(() => {
    if (!timerRunning) return;
    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          setTimerRunning(false);
          return 0;
        }
        if (prev <= 6) {
          playTimerTick();
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [timerRunning]);

  const targetNodes = useMemo(() => {
    if (selectedScope === "all") return nodes;
    return nodes.filter((n) => n.id === selectedScope);
  }, [nodes, selectedScope]);

  const targetTitle = useMemo(() => {
    if (selectedScope === "all") return activeModule.title;
    return targetNodes[0]?.title ?? activeModule.title;
  }, [activeModule.title, selectedScope, targetNodes]);

  const handleSelectDuration = (mins: 3 | 5) => {
    playTick();
    setDurationMinutes(mins);
    setTimerRunning(false);
    setSecondsLeft(mins * 60);
  };

  const handleResetSession = () => {
    setTimerRunning(false);
    setSecondsLeft(durationMinutes * 60);
    setUserText("");
    setResult(null);
    setErrorMsg(null);
    setAddedMissedCount(null);
  };

  const handleSubmitBlurting = async () => {
    const trimmed = userText.trim();
    if (trimmed.length < 10) {
      setErrorMsg(
        "Tuliskan minimal 10 karakter dari ingatan Anda terlebih dahulu."
      );
      return;
    }
    if (evaluating) return;

    setTimerRunning(false);
    setEvaluating(true);
    setErrorMsg(null);
    setAddedMissedCount(null);

    try {
      const payloadNodes =
        targetNodes.length > 0
          ? targetNodes.map((n) => ({
              title: n.title,
              microLesson: n.microLesson || n.summary,
              workedExample: n.workedExample,
            }))
          : [
              {
                title: activeModule.title,
                microLesson: activeModule.summary,
              },
            ];

      const res = await fetch("/api/ai/blurting", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topicTitle: targetTitle,
          targetNodes: payloadNodes,
          userText: trimmed,
          language: extraction.language,
        }),
      });

      const data = (await res.json()) as {
        evaluation?: OfflineBlurtingResult;
        meta?: { engineLabel?: string };
        error?: string;
      };

      if (!res.ok || !data.evaluation) {
        throw new Error(data.error || "Evaluasi Blurting belum berhasil.");
      }

      setResult(data.evaluation);
      setEngineLabel(data.meta?.engineLabel ?? "AI Evaluator");
      playCorrect(2);
      awardXp(15, "Menyelesaikan Sesi Blurting");
      useSettingsStore.getState().recordQuestProgress("session");
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengevaluasi Blurting."
      );
    } finally {
      setEvaluating(false);
    }
  };

  const handleAddMissedToFlashcards = async () => {
    if (!result || result.missedConcepts.length === 0) return;

    const now = new Date();
    const nowMs = now.getTime();
    const fallbackNodeId = targetNodes[0]?.id ?? nodes[0]?.id ?? `${activeModule.id}__node-1`;

    const newCards: Flashcard[] = result.missedConcepts.map((item, idx) => {
      const empty = createEmptyCard(now);
      const matchedNode = nodes.find(
        (n) => n.title.toLowerCase() === item.concept.toLowerCase()
      );
      return {
        id: `${activeModule.id}__blurt_card_${nowMs}_${idx + 1}`,
        moduleId: activeModule.id,
        nodeId: matchedNode?.id ?? fallbackNodeId,
        front: item.flashcardFront,
        back: item.flashcardBack,
        hint: `Dari konsep terlewat Blurting: ${item.concept}`,
        tags: ["blurting", "missed"],
        due: empty.due,
        stability: empty.stability,
        difficulty: empty.difficulty,
        scheduled_days: empty.scheduled_days,
        learning_steps: empty.learning_steps,
        reps: empty.reps,
        lapses: empty.lapses,
        state: empty.state,
        createdAt: nowMs + idx,
        updatedAt: nowMs + idx,
      };
    });

    await db.transaction("rw", [db.flashcards, db.modules], async () => {
      await db.flashcards.bulkPut(newCards);
      const count = await db.flashcards
        .where("moduleId")
        .equals(activeModule.id)
        .count();
      await db.modules.update(activeModule.id, {
        flashcardCount: count,
        updatedAt: nowMs,
      });
    });

    setAddedMissedCount(newCards.length);
    await onDataUpdated();
  };

  const wordCount = userText.trim()
    ? userText.trim().split(/\s+/).filter(Boolean).length
    : 0;

  return (
    <section className="space-y-4">
      {/* Control Strip: Scope Picker + 3/5 Min Timer */}
      <div className="rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--highlight)]/40 bg-[var(--accent-soft)] text-[var(--highlight)]">
              <Brain className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                Blurting — Uji Ingatan dari Kertas Kosong
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Pilih topik, nyalakan timer 3 atau 5 menit, lalu ketik semua yang
                Anda ingat tanpa melihat catatan. AI memetakan yang sudah benar,
                perlu diperdalam, dan terlewat (+15 XP).
              </p>
            </div>
          </div>

          {/* Timer Display & Controls */}
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-1">
              {([3, 5] as const).map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => handleSelectDuration(mins)}
                  className={`rounded-lg px-2.5 py-1 font-mono text-xs font-bold transition-colors ${
                    durationMinutes === mins
                      ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {mins} mnt
                </button>
              ))}
            </div>

            <span
              data-testid="blurting-timer"
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-xs font-extrabold ${
                secondsLeft <= 30 && timerRunning
                  ? "border-[#ef4444] bg-[#ef4444]/15 text-[#ef4444]"
                  : "border-[var(--border-strong)] bg-[var(--surface-bg)] text-[var(--highlight)]"
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>{formatTimer(secondsLeft)}</span>
            </span>

            <button
              type="button"
              onClick={() => setTimerRunning((r) => !r)}
              aria-label={timerRunning ? "Jeda timer Blurting" : "Mulai timer Blurting"}
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:border-[var(--highlight)]"
            >
              {timerRunning ? (
                <Pause className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Topic / Node Selector */}
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor="blurting-topic-select"
            className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]"
          >
            Target Topik:
          </label>
          <select
            id="blurting-topic-select"
            aria-label="Pilih Topik Blurting"
            value={selectedScope}
            onChange={(e) => {
              setSelectedScope(e.target.value);
              setResult(null);
            }}
            className="max-w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] focus:border-[var(--highlight)] focus:outline-none"
          >
            <option value="all">
              Seluruh Modul ({nodes.length} konsep)
            </option>
            {nodes.map((node) => (
              <option key={node.id} value={node.id}>
                {node.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Blank Paper Canvas */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--highlight)]">
            Kertas Kosong · {targetTitle}
          </span>
          <span className="font-mono text-[10px] text-[var(--text-muted)]">
            {wordCount} kata
          </span>
        </div>

        <textarea
          rows={8}
          value={userText}
          onChange={(e) => {
            setUserText(e.target.value);
            if (!timerRunning && secondsLeft === durationMinutes * 60 && e.target.value.length > 0) {
              setTimerRunning(true);
            }
          }}
          placeholder="Tutup catatan Anda! Ketik semua definisi, hubungan sebab-akibat, rumus, dan contoh yang berhasil Anda ingat sekarang..."
          aria-label="Ketikan ingatan Blurting"
          className="w-full resize-y rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-4 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none"
        />

        {errorMsg && (
          <div className="flex items-center gap-2 rounded-xl border border-[#ef4444]/60 bg-[#ef4444]/10 px-3 py-2 text-xs text-[var(--text-primary)]">
            <AlertCircle className="h-4 w-4 shrink-0 text-[#ef4444]" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleResetSession}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Bersihkan Kertas</span>
          </button>

          <button
            type="button"
            disabled={evaluating || userText.trim().length < 10}
            onClick={() => void handleSubmitBlurting()}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2.5 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            {evaluating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            <span>
              {evaluating
                ? "Mengevaluasi Ingatan..."
                : "Evaluasi Blurting (+15 XP)"}
            </span>
          </button>
        </div>
      </div>

      {/* 3-Group Evaluation Result */}
      {result && (
        <div
          data-testid="blurting-result"
          className="space-y-4 rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--surface-panel)] p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--highlight)]">
                  <Sparkles className="h-3 w-3" />
                  {engineLabel || "Evaluasi AI"}
                </span>
                <span className="rounded-md bg-[#22c55e]/15 px-2 py-0.5 font-mono text-[10px] font-extrabold text-[#22c55e]">
                  +15 XP
                </span>
              </div>
              <h3 className="mt-2 text-lg font-extrabold text-[var(--text-primary)]">
                Skor Cakupan Ingatan: {result.score}/100
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                {result.summaryFeedback}
              </p>
            </div>

            {result.missedConcepts.length > 0 && (
              <button
                type="button"
                disabled={addedMissedCount !== null}
                onClick={() => void handleAddMissedToFlashcards()}
                className="inline-flex items-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2.5 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                <Layers className="h-4 w-4" />
                <span>
                  {addedMissedCount !== null
                    ? `${addedMissedCount} Konsep Ditambahkan ke Flashcard!`
                    : `Tambahkan yang Terlewat ke Flashcard (${result.missedConcepts.length})`}
                </span>
              </button>
            )}
          </div>

          {/* 3 Columns: Sudah Benar | Perlu Diperdalam | Terlewat */}
          <div className="grid gap-3 md:grid-cols-3">
            {/* 1. Sudah Benar */}
            <div className="rounded-2xl border border-[#22c55e]/45 bg-[#22c55e]/8 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#22c55e]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Sudah Benar ({result.alreadyCorrect.length})</span>
              </div>
              {result.alreadyCorrect.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  Belum ada poin yang cocok penuh. Coba ulangi setelah membaca
                  ringkasan.
                </p>
              ) : (
                <ul className="space-y-1.5 text-xs leading-relaxed text-[var(--text-primary)]">
                  {result.alreadyCorrect.map((item, idx) => (
                    <li
                      key={idx}
                      className="rounded-lg border border-[#22c55e]/25 bg-[var(--surface-bg)] px-2.5 py-2"
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* 2. Perlu Diperdalam */}
            <div className="rounded-2xl border border-[var(--highlight)]/45 bg-[var(--accent-soft)] p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[var(--highlight)]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>Perlu Diperdalam ({result.needsDeepening.length})</span>
              </div>
              {result.needsDeepening.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  Tidak ada konsep parsial — mantap!
                </p>
              ) : (
                <ul className="space-y-1.5 text-xs leading-relaxed text-[var(--text-primary)]">
                  {result.needsDeepening.map((item, idx) => (
                    <li
                      key={idx}
                      className="rounded-lg border border-[var(--highlight)]/25 bg-[var(--surface-bg)] px-2.5 py-2"
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* 3. Terlewat */}
            <div className="rounded-2xl border border-[#ef4444]/45 bg-[#ef4444]/8 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#ef4444]">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Terlewat ({result.missedConcepts.length})</span>
              </div>
              {result.missedConcepts.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">
                  Luar biasa! Tidak ada konsep inti yang terlewat.
                </p>
              ) : (
                <ul className="space-y-2 text-xs leading-relaxed text-[var(--text-primary)]">
                  {result.missedConcepts.map((item, idx) => (
                    <li
                      key={idx}
                      className="rounded-lg border border-[#ef4444]/30 bg-[var(--surface-bg)] p-2.5 space-y-1"
                    >
                      <div className="font-bold text-[var(--text-primary)]">
                        {item.concept}
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {item.explanation}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
