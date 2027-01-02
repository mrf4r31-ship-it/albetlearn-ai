"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createEmptyCard } from "ts-fsrs";
import {
  AlertCircle,
  AlertTriangle,
  Brain,
  CheckCircle2,
  Clock,
  Gem,
  Layers,
  Loader2,
  MessageSquare,
  Pause,
  Play,
  RotateCcw,
  Send,
  Shield,
  Sparkles,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type Flashcard,
  type StudyModule,
  type WorkspaceTabId,
} from "@/lib/db/dexie";
import {
  computeSmartModuleNextAction,
  recordBatchLearningOutcomes,
  type SmartModuleNextAction,
} from "@/lib/cognitive/learningEngine";
import type { OfflineBlurtingResult } from "@/lib/ai/offlineFallback";
import { NextStepBar } from "@/components/common/NextStepBar";
import {
  playCorrect,
  playCrystalChime,
  playTick,
  playTimerTick,
} from "@/lib/audio/soundEngine";
import { useSettingsStore } from "@/store/useSettingsStore";
import { useCompanionStore } from "@/store/useCompanionStore";

const BLURT_STOPWORDS = new Set([
  "yang", "dan", "atau", "dari", "pada", "untuk", "dengan", "dalam", "adalah",
  "sebagai", "oleh", "antara", "serta", "tentang", "sistem", "konsep", "dasar",
  "materi", "bab", "the", "and", "for", "with", "from", "into", "of", "in",
]);

function stemIndoWord(raw: string): string {
  let w = raw.toLowerCase().replace(/[^a-z0-9\u00c0-\u024f]/g, "");
  if (w.length < 4) return w;
  w = w.replace(/(kannya|nya|kan|an|lah|kah|ing|ed|es|s)$/i, "");
  w = w.replace(/^(meng|meny|men|mem|me|peng|peny|pen|pem|ber|ter|per|di|ke|se)/i, "");
  return w.length >= 3 ? w : raw.toLowerCase().replace(/[^a-z0-9\u00c0-\u024f]/g, "");
}

function tokenizeStems(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !BLURT_STOPWORDS.has(w));
  const out = new Set<string>();
  for (const tok of tokens) {
    out.add(tok);
    const stemmed = stemIndoWord(tok);
    if (stemmed.length >= 3) out.add(stemmed);
  }
  return out;
}

function isConceptLitInText(node: ConceptNode, userTextLower: string, userStems: Set<string>): boolean {
  if (!userTextLower || userTextLower.length < 3) return false;
  const titleLower = node.title.trim().toLowerCase();
  if (titleLower.length >= 3 && userTextLower.includes(titleLower)) return true;

  const titleWords = titleLower
    .replace(/[^a-z0-9\u00c0-\u024f\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !BLURT_STOPWORDS.has(w));

  if (titleWords.length === 0) return false;
  let hits = 0;
  for (const w of titleWords) {
    const stem = stemIndoWord(w);
    if (
      userStems.has(w) ||
      (stem.length >= 3 && userStems.has(stem)) ||
      (w.length >= 5 && userTextLower.includes(w.slice(0, Math.max(4, w.length - 1))))
    ) {
      hits += 1;
    }
  }
  const required = titleWords.length === 1 ? 1 : Math.min(2, Math.ceil(titleWords.length * 0.5));
  return hits >= required;
}

interface BlurtingModeProps {
  activeModule: StudyModule;
  focusNodeId?: string | null;
  onPracticeNode?: (nodeId: string) => void;
  onSwitchMode?: (mode: WorkspaceTabId) => void;
  onStartBossFight?: () => void;
  onAskTutor?: (prompt: string) => void;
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
  focusNodeId = null,
  onPracticeNode,
  onSwitchMode,
  onStartBossFight,
  onAskTutor,
  onDataUpdated,
}: BlurtingModeProps) {
  const { extraction } = useSettingsStore();
  const awardXp = useSettingsStore((s) => s.awardXp);
  const litCrystalIdsRef = useRef<Set<string>>(new Set());
  const [smartNext, setSmartNext] = useState<SmartModuleNextAction | null>(null);

  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [selectedScope, setSelectedScope] = useState<string>(
    () => focusNodeId ?? "all"
  );
  const [durationMinutes, setDurationMinutes] = useState<3 | 5>(3);
  const [secondsLeft, setSecondsLeft] = useState<number>(180);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);

  const [userText, setUserText] = useState("");
  const [evaluating, setEvaluating] = useState(false);
  const [result, setResult] = useState<OfflineBlurtingResult | null>(null);
  const [previousRoundScore, setPreviousRoundScore] = useState<number | null>(
    null
  );
  const [roundNumber, setRoundNumber] = useState<number>(1);
  const [timeUpNotice, setTimeUpNotice] = useState<boolean>(false);
  const [engineLabel, setEngineLabel] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [addedMissedCount, setAddedMissedCount] = useState<number | null>(null);
  const [addingMissed, setAddingMissed] = useState(false);
  const [revealedHintText, setRevealedHintText] = useState<string | null>(null);
  const evalAbortRef = useRef<AbortController | null>(null);
  const activeModuleIdRef = useRef(activeModule.id);

  useEffect(() => {
    activeModuleIdRef.current = activeModule.id;
  }, [activeModule.id]);

  useEffect(() => {
    let active = true;
    evalAbortRef.current?.abort();
    // Reset blurting state cleanly ONLY when switching modules (never on timer toggle!)
    const resetTimer = window.setTimeout(() => {
      if (!active) return;
      setSelectedScope("all");
      setTimerRunning(false);
      setSecondsLeft(180);
      setDurationMinutes(3);
      setUserText("");
      setEvaluating(false);
      setResult(null);
      setPreviousRoundScore(null);
      setRoundNumber(1);
      setTimeUpNotice(false);
      setEngineLabel(null);
      setErrorMsg(null);
      setAddedMissedCount(null);
      setAddingMissed(false);
      setRevealedHintText(null);
      litCrystalIdsRef.current = new Set();
    }, 0);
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
      evalAbortRef.current?.abort();
      window.clearTimeout(resetTimer);
    };
  }, [activeModule.id]);

  useEffect(() => {
    if (!timerRunning) return;
    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) return 0;
        if (prev <= 6) {
          playTimerTick();
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [timerRunning]);

  useEffect(() => {
    if (!timerRunning || secondsLeft > 0) return;
    const t = window.setTimeout(() => {
      setTimerRunning(false);
      setTimeUpNotice(true);
    }, 0);
    return () => window.clearTimeout(t);
  }, [timerRunning, secondsLeft]);

  const targetNodes = useMemo(() => {
    if (selectedScope === "all") return nodes;
    return nodes.filter((n) => n.id === selectedScope);
  }, [nodes, selectedScope]);

  const targetTitle = useMemo(() => {
    if (selectedScope === "all") return activeModule.title;
    return targetNodes[0]?.title ?? activeModule.title;
  }, [activeModule.title, selectedScope, targetNodes]);

  // Live Concept Crystal ignition via lightweight client-side stem/keyword matching
  const crystalStates = useMemo(() => {
    const trimmed = userText.trim().toLowerCase();
    const stems = trimmed.length >= 3 ? tokenizeStems(trimmed) : new Set<string>();
    return targetNodes.map((node) => ({
      id: node.id,
      title: node.title,
      lit: isConceptLitInText(node, trimmed, stems),
    }));
  }, [targetNodes, userText]);

  const litCrystalCount = useMemo(
    () => crystalStates.filter((c) => c.lit).length,
    [crystalStates]
  );

  const examShieldPct = useMemo(() => {
    if (crystalStates.length === 0) return 100;
    return Math.max(
      0,
      Math.round(((crystalStates.length - litCrystalCount) / crystalStates.length) * 100)
    );
  }, [crystalStates.length, litCrystalCount]);

  // Play soft chime whenever a new crystal ignites
  useEffect(() => {
    let newlyLitIdx = -1;
    crystalStates.forEach((c, idx) => {
      if (c.lit && !litCrystalIdsRef.current.has(c.id)) {
        litCrystalIdsRef.current.add(c.id);
        newlyLitIdx = idx;
      } else if (!c.lit && litCrystalIdsRef.current.has(c.id)) {
        litCrystalIdsRef.current.delete(c.id);
      }
    });
    if (newlyLitIdx >= 0) {
      playCrystalChime(newlyLitIdx);
    }
  }, [crystalStates]);

  const handleSelectDuration = (mins: 3 | 5) => {
    playTick();
    setDurationMinutes(mins);
    setTimerRunning(false);
    setTimeUpNotice(false);
    setSecondsLeft(mins * 60);
  };

  const handleResetSession = () => {
    setTimerRunning(false);
    setTimeUpNotice(false);
    setSecondsLeft(durationMinutes * 60);
    setUserText("");
    setResult(null);
    setErrorMsg(null);
    setAddedMissedCount(null);
    setRevealedHintText(null);
    litCrystalIdsRef.current = new Set();
  };

  const handleStartNextRound = () => {
    if (result) setPreviousRoundScore(result.score);
    setRoundNumber((r) => r + 1);
    setTimerRunning(false);
    setTimeUpNotice(false);
    setSecondsLeft(durationMinutes * 60);
    setUserText("");
    setResult(null);
    setErrorMsg(null);
    setAddedMissedCount(null);
    setRevealedHintText(null);
    litCrystalIdsRef.current = new Set();
    playTick();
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

    const reqModuleId = activeModule.id;
    evalAbortRef.current?.abort();
    const ctrl = new AbortController();
    evalAbortRef.current = ctrl;

    setTimerRunning(false);
    setEvaluating(true);
    setErrorMsg(null);
    setAddedMissedCount(null);

    try {
      const payloadNodes =
        targetNodes.length > 0
          ? targetNodes.slice(0, 24).map((n) => ({
              title: n.title.slice(0, 160),
              microLesson: (n.microLesson || n.summary || n.title).slice(0, 950),
              workedExample: n.workedExample?.slice(0, 950),
            }))
          : [
              {
                title: activeModule.title.slice(0, 160),
                microLesson: (activeModule.summary || activeModule.title).slice(0, 950),
              },
            ];

      const res = await fetch("/api/ai/blurting", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({
          topicTitle: targetTitle.slice(0, 200),
          targetNodes: payloadNodes,
          userText: trimmed.slice(0, 7800),
          language: extraction.language,
        }),
      });

      const data = (await res.json()) as {
        evaluation?: OfflineBlurtingResult;
        meta?: { engineLabel?: string };
        error?: string;
      };

      if (ctrl.signal.aborted || activeModuleIdRef.current !== reqModuleId) {
        return;
      }

      if (!res.ok || !data.evaluation) {
        throw new Error(data.error || "Evaluasi Blurting belum berhasil.");
      }

      const evaluation = data.evaluation;
      setResult(evaluation);
      setTimeUpNotice(false);
      setEngineLabel(data.meta?.engineLabel ?? "AI Evaluator");

      // Persist blurting session via Unified Learning Engine (BKT + FIRe + Mastery Gating + StudyLog)
      const elapsedMs = Math.max(
        5_000,
        (durationMinutes * 60 - secondsLeft) * 1000
      );
      const passed = evaluation.score >= 70;
      const missedTitles = new Set(
        evaluation.missedConcepts.map((m) => m.concept.trim().toLowerCase())
      );

      try {
        const batchRes = await recordBatchLearningOutcomes({
          moduleId: reqModuleId,
          mode: "recall",
          outcomes: targetNodes.map((node) => {
            const titleLow = node.title.trim().toLowerCase();
            const isMissed = Array.from(missedTitles).some(
              (mt) =>
                mt === titleLow ||
                mt.includes(titleLow) ||
                titleLow.includes(mt)
            );
            return {
              nodeId: node.id,
              isCorrect: !isMissed && passed,
              flagMisconception: isMissed,
            };
          }),
          overallPassed: passed,
          durationMs: elapsedMs,
          primaryNodeId:
            selectedScope !== "all" ? selectedScope : targetNodes[0]?.id,
          notes: `Blurting Ronde ${roundNumber}: skor ${evaluation.score}/100`,
          questType: "session",
        });

        if (activeModuleIdRef.current === reqModuleId) {
          setNodes(batchRes.updatedNodes);
          const nextAct = await computeSmartModuleNextAction(
            reqModuleId,
            "blurting"
          );
          if (activeModuleIdRef.current === reqModuleId) {
            setSmartNext(nextAct);
          }
        }
        await onDataUpdated();
      } catch {
        // Non-blocking persistence
      }

      if (activeModuleIdRef.current !== reqModuleId) return;
      playCorrect(2);
      if (data.evaluation.score >= 40) {
        awardXp(15, "Menyelesaikan Sesi Blurting", 1, {
          dedupeKey: `blurting_${reqModuleId}_${selectedScope}`,
        });
      }
      useCompanionStore.getState().awardBondXp(12, "blurting");
      void useCompanionStore.getState().triggerReaction(
        "blurting_done",
        { moduleTitle: activeModule.title },
        { force: true }
      );
    } catch (err) {
      if (
        (err instanceof DOMException && err.name === "AbortError") ||
        activeModuleIdRef.current !== reqModuleId
      ) {
        return;
      }
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal mengevaluasi Blurting."
      );
    } finally {
      if (evalAbortRef.current === ctrl) {
        setEvaluating(false);
      }
    }
  };

  const handleAddMissedToFlashcards = async () => {
    if (
      !result ||
      result.missedConcepts.length === 0 ||
      addingMissed ||
      addedMissedCount !== null
    ) {
      return;
    }
    setAddingMissed(true);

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
    setAddingMissed(false);
    await onDataUpdated();
  };

  const wordCount = userText.trim()
    ? userText.trim().split(/\s+/).filter(Boolean).length
    : 0;

  return (
    <section className="space-y-4">
      {/* Clean 1-Layer Control Strip: Scope Picker + 3/5 Min Timer */}
      <div className="bento-card rpg-frame p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--highlight)]">
              <Brain className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[var(--text-primary)] sm:text-base">
                Blurting
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Tulis ulang dari ingatan · +15 XP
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
                  ? "border-[var(--status-danger)] bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                  : "border-[var(--border-strong)] bg-[var(--surface-bg)] text-[var(--highlight)]"
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>{formatTimer(secondsLeft)}</span>
            </span>

            <button
              type="button"
              onClick={() => {
                if (!timerRunning && secondsLeft === 0) {
                  setSecondsLeft(durationMinutes * 60);
                  setTimeUpNotice(false);
                }
                setTimerRunning((r) => !r);
              }}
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

      {/* Live Concept Crystals + Perisai Ujian Strip */}
      {crystalStates.length > 0 && (
        <div
          data-testid="blurting-crystals"
          className="bento-card rpg-frame p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Gem className="h-4 w-4 text-[var(--highlight)]" />
              <span className="text-xs font-extrabold text-[var(--text-primary)]">
                Kristal Penguasaan ({litCrystalCount}/{crystalStates.length} menyala)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase text-amber-300">
                <Shield className="h-3.5 w-3.5" />
                <span>Perisai Ujian: {examShieldPct}%</span>
              </span>
            </div>
          </div>

          {/* Perisai Ujian Progress Bar (shrinks as crystals ignite) */}
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-bg)]">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${examShieldPct}%`,
                background:
                  examShieldPct === 0
                    ? "#22c55e"
                    : examShieldPct <= 40
                      ? "linear-gradient(90deg, #38BDF8, #22c55e)"
                      : "linear-gradient(90deg, #2563EB, #38BDF8)",
              }}
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {crystalStates.map((crystal, idx) => (
              <span
                key={crystal.id}
                data-testid={crystal.lit ? "blurting-crystal-lit" : "blurting-crystal-dim"}
                title={crystal.lit ? `Terkonfirmasi: ${crystal.title}` : `Konsep #${idx + 1} belum terdeteksi`}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-all ${
                  crystal.lit
                    ? "crystal-lit"
                    : "border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-muted)]"
                }`}
              >
                <Gem
                  className={`h-3 w-3 shrink-0 ${
                    crystal.lit ? "text-[var(--highlight)]" : "opacity-40"
                  }`}
                />
                <span className="max-w-[160px] truncate">
                  {crystal.lit ? crystal.title : `Kristal #${idx + 1}`}
                </span>
              </span>
            ))}
          </div>
        </div>
      )}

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

        {timeUpNotice && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/55 bg-amber-500/12 px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-amber-200">
              Waktu habis! Siap mengevaluasi apa yang sudah Anda tulis?
            </span>
            <button
              type="button"
              disabled={evaluating || userText.trim().length < 10}
              onClick={() => void handleSubmitBlurting()}
              className="rounded-lg bg-amber-400 px-3 py-1 font-bold text-[#060D1F] disabled:opacity-40"
            >
              Evaluasi Sekarang
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="flex items-center gap-2 rounded-xl border border-[var(--status-danger)]/60 bg-[var(--status-danger-soft)] px-3 py-2 text-xs text-[var(--text-primary)]">
            <AlertCircle className="h-4 w-4 shrink-0 text-[var(--status-danger)]" />
            <span>{errorMsg}</span>
          </div>
        )}

        {revealedHintText && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--highlight)]/40 bg-[var(--surface-elevated)]/65 px-3 py-2 text-xs text-[var(--text-primary)]">
            <span>
              <strong className="text-[var(--highlight)]">Petunjuk Konsep:</strong>{" "}
              {revealedHintText}
            </span>
            <button
              type="button"
              onClick={() => setRevealedHintText(null)}
              className="text-[10px] font-bold text-[var(--text-muted)] hover:text-white"
            >
              Tutup
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const nextUnlit = crystalStates.find((c) => !c.lit);
                if (!nextUnlit) {
                  setRevealedHintText("Semua kristal konsep sudah menyala! Siap dievaluasi.");
                  return;
                }
                const matched = targetNodes.find((n) => n.id === nextUnlit.id);
                const firstWords = matched?.title.split(/\s+/).slice(0, 2).join(" ") ?? nextUnlit.title;
                setRevealedHintText(
                  `Coba ingat konsep tentang "${firstWords}..."`
                );
                playTick();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--highlight)]/35 bg-[var(--surface-elevated)] px-3 py-2 text-xs font-semibold text-[var(--highlight)] hover:border-[var(--highlight)]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Intip 1 Petunjuk</span>
            </button>
            <button
            type="button"
            onClick={handleResetSession}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
              <span>Bersihkan Kertas</span>
            </button>
          </div>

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
                <span className="rounded-md bg-[var(--status-ok-soft)] px-2 py-0.5 font-mono text-[10px] font-extrabold text-[var(--status-ok)]">
                  +15 XP
                </span>
              </div>
              <h3 className="mt-2 text-lg font-extrabold text-[var(--text-primary)]">
                Skor Cakupan Ingatan (Ronde {roundNumber}): {result.score}/100
                {previousRoundScore !== null && (
                  <span
                    className={`ml-2 rounded-md px-2 py-0.5 font-mono text-xs ${
                      result.score >= previousRoundScore
                        ? "bg-emerald-500/15 text-emerald-400"
                        : "bg-rose-500/15 text-rose-400"
                    }`}
                  >
                    {result.score >= previousRoundScore ? "+" : ""}
                    {result.score - previousRoundScore} dari Ronde {roundNumber - 1}
                  </span>
                )}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                {result.summaryFeedback}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleStartNextRound}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-3.5 py-2.5 text-xs font-bold text-[var(--text-primary)] hover:border-[var(--highlight)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Ronde {roundNumber + 1} (Ulangi Tanpa Melihat)</span>
              </button>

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

              {onAskTutor &&
                (result.missedConcepts.length > 0 ||
                  result.needsDeepening.length > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      playTick();
                      const missedList = result.missedConcepts
                        .map((m) => `- ${m.concept}`)
                        .join("\n");
                      const deepenList = result.needsDeepening
                        .map((d) => `- ${d}`)
                        .join("\n");
                      onAskTutor(
                        `Saya baru selesai latihan Blurting pada "${targetTitle}" (skor ${result.score}/100).\n${
                          missedList
                            ? `Konsep yang terlewat:\n${missedList}\n`
                            : ""
                        }${
                          deepenList
                            ? `Perlu diperdalam:\n${deepenList}\n`
                            : ""
                        }\nTolong rangkumkan inti singkat + jembatan keledai agar di ronde berikutnya saya ingat semua!`
                      );
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--highlight)]/45 bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs font-bold text-[var(--highlight)] hover:bg-[var(--accent-soft)]"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    <span>Bahas dengan Tutor</span>
                  </button>
                )}
            </div>
          </div>

          {/* 3 Columns: Sudah Benar | Perlu Diperdalam | Terlewat */}
          <div className="grid gap-3 md:grid-cols-3">
            {/* 1. Sudah Benar */}
            <div className="rounded-2xl border border-[var(--status-ok)]/45 bg-[#22c55e]/8 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[var(--status-ok)]">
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
                      className="rounded-lg border border-[var(--status-ok)]/25 bg-[var(--surface-bg)] px-2.5 py-2"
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
            <div className="rounded-2xl border border-[var(--status-danger)]/45 bg-[#ef4444]/8 p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[var(--status-danger)]">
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
                      className="rounded-lg border border-[var(--status-danger)]/30 bg-[var(--surface-bg)] p-2.5 space-y-1"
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
          {/* Smart Cross-Feature Next Step Bar (eliminates dead-end after Blurting) */}
          {(onSwitchMode || onPracticeNode) && (
            <NextStepBar
              testId="blurting-next-step-bar"
              eyebrow={
                addedMissedCount !== null
                  ? "Kartu Tambahan Siap Dilatih"
                  : smartNext?.eyebrow ?? "Langkah Berikutnya"
              }
              description={
                addedMissedCount !== null
                  ? `${addedMissedCount} kartu baru dari konsep terlewat sudah masuk Flashcard. Langsung kunci ke memori aktif!`
                  : smartNext?.description ??
                    (result.missedConcepts.length > 0
                      ? "Kunci konsep yang terlewat di Flashcard atau cek progres Pos Penaklukan."
                      : "Ingatanmu sudah solid — validasi lewat Kuis Adaptif atau Boss Bab.")
              }
              actionLabel={
                addedMissedCount !== null
                  ? "Latih di Flashcard"
                  : smartNext?.actionLabel ?? "Lanjut Flashcard"
              }
              estimate={smartNext?.estimate ?? "~2 mnt"}
              accent={
                addedMissedCount !== null
                  ? "emerald"
                  : smartNext?.accent ?? "blue"
              }
              onAction={() => {
                if (addedMissedCount !== null) {
                  if (focusNodeId && onPracticeNode) {
                    onPracticeNode(focusNodeId);
                  } else {
                    onSwitchMode?.("recall");
                  }
                  return;
                }
                if (smartNext?.target === "boss" && onStartBossFight) {
                  onStartBossFight();
                } else if (
                  smartNext?.target === "recall" &&
                  smartNext.focusNodeId &&
                  onPracticeNode
                ) {
                  onPracticeNode(smartNext.focusNodeId);
                } else if (smartNext?.target && smartNext.target !== "boss") {
                  onSwitchMode?.(smartNext.target);
                } else {
                  onSwitchMode?.("recall");
                }
              }}
              secondaryLabel={onSwitchMode ? "Ke Peta Pos" : undefined}
              onSecondaryAction={
                onSwitchMode ? () => onSwitchMode("graph") : undefined
              }
            />
          )}
        </div>
      )}
    </section>
  );
}
