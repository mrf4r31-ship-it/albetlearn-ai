"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AlertCircle,
  AlertTriangle,
  Award,
  CheckCircle2,
  Flame,
  Gem,
  HelpCircle,
  Loader2,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  db,
  type ConceptEdge,
  type ConceptNode,
  type StudyModule,
} from "@/lib/db/dexie";
import {
  getPrerequisiteStatus,
  syncModuleMasteryGating,
} from "@/lib/cognitive/bkt";
import { propagateFireCredit } from "@/lib/cognitive/fire";
import { getSubjectPromptInstruction } from "@/lib/ai/subjectProfiles";
import { RichContent } from "@/components/common/RichContent";
import type { FeynmanEvaluation } from "@/app/api/ai/feynman/route";
import { playCorrect } from "@/lib/audio/soundEngine";
import { useCompanionStore } from "@/store/useCompanionStore";
import { useSettingsStore } from "@/store/useSettingsStore";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

interface WindowWithSpeech extends Window {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
}

interface SocraticTurn {
  id: string;
  role: "user" | "tutor";
  text: string;
  evaluation?: FeynmanEvaluation;
}

interface FeynmanTutorProps {
  activeModule: StudyModule;
  onAskTutor?: (prompt: string) => void;
  onDataUpdated: () => Promise<void>;
}

export function FeynmanTutor({
  activeModule,
  onAskTutor,
  onDataUpdated,
}: FeynmanTutorProps) {
  const { session, extraction, cognitive, appearance } = useSettingsStore();

  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [edges, setEdges] = useState<ConceptEdge[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [freePracticeMode, setFreePracticeMode] = useState(false);
  const [loading, setLoading] = useState(true);

  // Voice & Input state (SSR-safe Web Speech API detection)
  const speechSupported = useSyncExternalStore(
    () => () => {},
    () => {
      const win = window as WindowWithSpeech;
      return Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
    },
    () => false
  );
  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [inputText, setInputText] = useState("");
  const [interimText, setInterimText] = useState("");

  // Socratic Conversation & Evaluation state
  const [turns, setTurns] = useState<SocraticTurn[]>([]);
  const [latestEvaluation, setLatestEvaluation] =
    useState<FeynmanEvaluation | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [masteryBoostBanner, setMasteryBoostBanner] = useState<string | null>(
    null
  );

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const evalAbortRef = useRef<AbortController | null>(null);
  const turnStartRef = useRef<number>(0);

  const detachAndStopVoice = useCallback(() => {
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {}
    }
    setIsListening(false);
    setInterimText("");
  }, []);

  // Ensure voice recognition & in-flight evaluation stop cleanly on unmount
  useEffect(() => {
    return () => {
      evalAbortRef.current?.abort();
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      if (rec) {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        try {
          rec.stop();
        } catch {}
      }
    };
  }, []);

  const loadData = useCallback(async () => {
    const [modNodes, modEdges] = await Promise.all([
      db.nodes.where("moduleId").equals(activeModule.id).toArray(),
      db.edges.where("moduleId").equals(activeModule.id).toArray(),
    ]);
    return { modNodes, modEdges };
  }, [activeModule.id]);

  useEffect(() => {
    let active = true;
    // Stop active voice & in-flight evaluation cleanly when switching modules
    evalAbortRef.current?.abort();
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {}
    }
    loadData()
      .then(({ modNodes, modEdges }) => {
        if (!active) return;
        setSubmitting(false);
        setIsListening(false);
        setInterimText("");
        setVoiceError(null);
        setInputText("");
        setTurns([]);
        setLatestEvaluation(null);
        setApiError(null);
        setMasteryBoostBanner(null);
        setNodes(modNodes);
        setEdges(modEdges);
        const cog = useSettingsStore.getState().cognitive;
        const gatingConfig = {
          masteryGating: cog.masteryGating,
          bktThreshold: cog.bktThreshold,
        };
        const firstUnlocked =
          modNodes.find(
            (n) =>
              getPrerequisiteStatus(n.id, modNodes, modEdges, gatingConfig)
                .unlocked && n.masteryScore < cog.bktThreshold
          ) ??
          modNodes.find(
            (n) =>
              getPrerequisiteStatus(n.id, modNodes, modEdges, gatingConfig)
                .unlocked
          ) ??
          modNodes[0] ??
          null;
        setSelectedNodeId((prev) =>
          prev && modNodes.some((n) => n.id === prev)
            ? prev
            : firstUnlocked?.id ?? null
        );
        setLoading(false);
        turnStartRef.current = Date.now();
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadData]);

  const gatingConfig = useMemo(
    () => ({
      masteryGating: cognitive.masteryGating,
      bktThreshold: cognitive.bktThreshold,
    }),
    [cognitive.masteryGating, cognitive.bktThreshold]
  );

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId]
  );

  const selectedPrereqs = useMemo(() => {
    if (!selectedNode) return null;
    return getPrerequisiteStatus(selectedNode.id, nodes, edges, gatingConfig);
  }, [selectedNode, nodes, edges, gatingConfig]);

  const stopVoice = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    setIsListening(false);
    setInterimText("");
  }, []);

  const toggleVoice = () => {
    setVoiceError(null);
    if (isListening) {
      stopVoice();
      return;
    }

    const win = window as WindowWithSpeech;
    const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setVoiceError(
        "Browser ini belum mendukung Web Speech API. Gunakan input teks di bawah."
      );
      return;
    }

    try {
      const recognition = new SpeechCtor();
      recognition.lang = session.feynmanVoiceLang;
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onresult = (event) => {
        let finalChunk = "";
        let interimChunk = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result[0]?.transcript ?? "";
          if (result.isFinal) {
            finalChunk += text + " ";
          } else {
            interimChunk += text;
          }
        }
        if (finalChunk.trim()) {
          setInputText((prev) =>
            prev.trim() ? `${prev.trim()} ${finalChunk.trim()}` : finalChunk.trim()
          );
        }
        setInterimText(interimChunk);
      };

      recognition.onerror = (event) => {
        if (event.error === "not-allowed") {
          setVoiceError(
            "Izin mikrofon ditolak browser. Aktifkan izin mikrofon atau ketik penjelasan Anda."
          );
        } else if (event.error !== "aborted") {
          setVoiceError(`Pengenalan suara terhenti (${event.error}).`);
        }
        setIsListening(false);
        setInterimText("");
      };

      recognition.onend = () => {
        setIsListening(false);
        setInterimText("");
      };

      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
    } catch {
      setVoiceError("Gagal mengaktifkan mikrofon. Gunakan input teks.");
      setIsListening(false);
    }
  };

  const handleSelectNode = useCallback(
    (nodeId: string) => {
      evalAbortRef.current?.abort();
      detachAndStopVoice();
      setSubmitting(false);
      setSelectedNodeId(nodeId);
      setTurns([]);
      setLatestEvaluation(null);
      setInputText("");
      setApiError(null);
      setMasteryBoostBanner(null);
      turnStartRef.current = new Date().getTime();
    },
    [detachAndStopVoice]
  );

  const handleEvaluate = async () => {
    if (!selectedNode || submitting) return;
    const combinedRaw = [inputText.trim(), interimText.trim()]
      .filter(Boolean)
      .join(" ")
      .trim();
    if (combinedRaw.length < 10) {
      setApiError("Jelaskan minimal 10 karakter dengan bahasa Anda sendiri.");
      return;
    }
    const explanation = combinedRaw;

    detachAndStopVoice();
    setInputText(explanation);
    evalAbortRef.current?.abort();
    const ctrl = new AbortController();
    evalAbortRef.current = ctrl;
    setSubmitting(true);
    setApiError(null);
    setMasteryBoostBanner(null);

    try {
      const historyPayload = turns.slice(-12).map((t) => ({
        role: t.role,
        text: t.text.slice(0, 1200),
      }));

      const res = await fetch("/api/ai/feynman", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({
          moduleTitle: activeModule.title,
          subjectDomain: activeModule.subjectDomain ?? "auto",
          subjectInstruction: getSubjectPromptInstruction(
            activeModule.subjectDomain ?? "auto",
            "feynman"
          ),
          node: {
            id: selectedNode.id,
            title: selectedNode.title,
            microLesson:
              selectedNode.microLesson ||
              selectedNode.summary ||
              selectedNode.title,
            workedExample: selectedNode.workedExample,
            masteryScore: selectedNode.masteryScore,
          },
          prerequisites: (selectedPrereqs?.prerequisites ?? []).map((p) => ({
            id: p.node.id,
            title: p.node.title,
            masteryScore: p.node.masteryScore,
          })),
          explanation,
          conversationHistory: historyPayload,
          settings: {
            language: extraction.language,
            tutorStyle: extraction.tutorStyle,
            rubricStrictness: session.rubricStrictness,
            bktThreshold: cognitive.bktThreshold,
          },
        }),
      });

      const data = (await res.json()) as {
        evaluation?: FeynmanEvaluation;
        meta?: { passCutoff: number };
        error?: string;
      };

      if (!res.ok || !data.evaluation) {
        throw new Error(
          data.error ?? "Gagal mengevaluasi penjelasan dengan Tutor AI."
        );
      }

      const evaluation = data.evaluation;
      const nowMs = Date.now();
      const durationMs = Math.max(0, nowMs - (turnStartRef.current || nowMs));

      // Append user & tutor turns
      setTurns((prev) => [
        ...prev,
        { id: `u_${nowMs}`, role: "user", text: explanation },
        {
          id: `t_${nowMs + 1}`,
          role: "tutor",
          text: `${evaluation.feedbackSummary}\n\nPertanyaan Pemandu: ${evaluation.socraticQuestion}`,
          evaluation,
        },
      ]);
      setLatestEvaluation(evaluation);
      setInputText("");
      turnStartRef.current = Date.now();

      // Update AlbetLearnDB mastery when passing rubric threshold (or partial nudge)
      const latestNode = await db.nodes.get(selectedNode.id);
      let bktBefore = latestNode?.masteryScore ?? 0;
      let bktAfter = bktBefore;
      let fireCreditApplied = 0;

      if (latestNode) {
        bktBefore = latestNode.masteryScore;
        if (evaluation.passed) {
          const scoreNormalized = evaluation.score / 100;
          bktAfter = Math.min(
            1,
            Number(
              Math.max(
                bktBefore + 0.25,
                cognitive.bktThreshold + 0.04,
                scoreNormalized
              ).toFixed(4)
            )
          );

          await db.nodes.update(latestNode.id, {
            masteryScore: bktAfter,
            hasMisconception: false,
            lastReviewedAt: nowMs,
            updatedAt: nowMs,
          });

          const fireRes = await propagateFireCredit({
            moduleId: activeModule.id,
            completedNodeId: latestNode.id,
            baseDelta: Math.max(0.2, bktAfter - bktBefore),
            fireEnabled: cognitive.fireEnabled,
            fireCreditWeightPercent: cognitive.fireCreditWeight,
            bktThreshold: cognitive.bktThreshold,
            masteryGating: cognitive.masteryGating,
          });
          fireCreditApplied = fireRes.totalCredit;
          if (!fireRes.applied) {
            await syncModuleMasteryGating(activeModule.id, gatingConfig);
          }

          setMasteryBoostBanner(
            fireRes.applied
              ? `Lulus ambang paham! Mastery "${latestNode.title}" naik ke ${Math.round(
                  bktAfter * 100
                )}% (+FIRe ${Math.round(fireRes.totalCredit * 100)}% ke ${
                  fireRes.affectedNodes.length
                } prasyarat).`
              : `Lulus ambang paham! Mastery "${latestNode.title}" otomatis naik ke ${Math.round(
                  bktAfter * 100
                )}% di AlbetLearnDB.`
          );
          playCorrect(3);
          useSettingsStore
            .getState()
            .awardXp(20, "Lulus Sesi Feynman");
          useSettingsStore.getState().recordQuestProgress("session");
          useCompanionStore.getState().awardBondXp(15, "feynman");
        } else if (evaluation.score >= 45) {
          bktAfter = Math.min(
            Math.max(0, cognitive.bktThreshold - 0.05),
            Number((bktBefore + 0.08).toFixed(4))
          );
          if (bktAfter > bktBefore) {
            await db.nodes.update(latestNode.id, {
              masteryScore: bktAfter,
              lastReviewedAt: nowMs,
              updatedAt: nowMs,
            });
          }
        }
      }

      await db.studyLogs.put({
        id: `log_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
        moduleId: activeModule.id,
        nodeId: selectedNode.id,
        mode: "feynman",
        isCorrect: evaluation.passed,
        bktBefore,
        bktAfter,
        fireCreditApplied,
        durationMs,
        notes: `Feynman skor ${evaluation.score}/100 (${session.rubricStrictness})`,
        createdAt: nowMs,
      });

      const { modNodes, modEdges } = await loadData();
      setNodes(modNodes);
      setEdges(modEdges);
      await onDataUpdated();
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : "Gagal mengevaluasi penjelasan."
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-[420px] items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-xs text-[var(--text-secondary)]">
        Menyiapkan Tutor Feynman & Socratic AI...
      </div>
    );
  }

  if (nodes.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-panel)] p-8 text-center text-xs text-[var(--text-secondary)]">
        Belum ada konsep di modul ini untuk dilatih dengan Teknik Feynman.
      </div>
    );
  }

  return (
    <div className="grid gap-5 lg:grid-cols-12">
      {/* Left: Node Picker */}
      <aside className="space-y-2.5 lg:col-span-4">
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Pilih Konsep ({nodes.length})
            </h2>
            {cognitive.masteryGating && (
              <button
                type="button"
                onClick={() => setFreePracticeMode((v) => !v)}
                className={`rounded-lg border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                  freePracticeMode
                    ? "border-[#38BDF8]/60 bg-[#2563EB]/20 text-[#38BDF8]"
                    : "border-amber-400/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
                }`}
              >
                {freePracticeMode ? "Mode Bebas Aktif" : "Buka Semua"}
              </button>
            )}
          </div>

          <div className="mt-3 space-y-2 max-h-[480px] overflow-y-auto pr-1">
            {nodes.map((node) => {
              const prereqInfo = getPrerequisiteStatus(
                node.id,
                nodes,
                edges,
                gatingConfig
              );
              const isUnlocked = freePracticeMode || prereqInfo.unlocked;
              const isSelected = node.id === selectedNodeId;
              const pct = Math.round(node.masteryScore * 100);
              const isMastered = node.masteryScore >= cognitive.bktThreshold;

              return (
                <button
                  key={node.id}
                  type="button"
                  disabled={!isUnlocked}
                  onClick={() => handleSelectNode(node.id)}
                  className={`w-full rounded-xl border p-3 text-left transition-colors disabled:opacity-45 ${
                    isSelected
                      ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-bold leading-snug">
                      {node.title}
                    </span>
                    {!isUnlocked ? (
                      <Lock className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    ) : isMastered ? (
                      <CheckCircle2
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: isSelected ? "currentColor" : "#22c55e" }}
                      />
                    ) : node.hasMisconception ? (
                      <AlertTriangle
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: isSelected ? "currentColor" : "#ef4444" }}
                      />
                    ) : null}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] opacity-80">
                    <span>Mastery {pct}%</span>
                    <span>Bobot {node.examWeight ?? node.difficulty}/5</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      {/* Right: Feynman Composer + Rubric Card + Socratic Thread */}
      <div className="space-y-4 lg:col-span-8">
        {selectedNode && (
          <>
            {/* Active Concept Prompt Banner */}
            <section
              data-testid="feynman-sidang-panel"
              className="bento-card rpg-frame p-5 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-md border border-[#38BDF8]/40 bg-[#2563EB]/15 px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase tracking-wider text-[#38BDF8]">
                      <ShieldCheck className="h-3 w-3" />
                      <span>Sidang Konsep · Ruang Ujian Ksatria</span>
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-400/35 bg-emerald-500/12 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                      <Award className="h-3 w-3" />
                      <span>Hadiah Lulus: +20 XP · +15 Bond</span>
                    </span>
                  </div>
                  <h2 className="mt-2 text-lg font-bold text-[var(--text-primary)]">
                    Jelaskan &ldquo;{selectedNode.title}&rdquo; dengan bahasa Anda
                    sendiri
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    Bayangkan Anda sedang mengajar pemula tanpa melihat catatan.
                    Majelis Socratic ({extraction.tutorStyle}) menilai ketajaman konsep
                    dan membuka Segel Penguasaan bila mencapai rubrik lulus.
                  </p>
                  {activeModule.subjectDomain === "humanities" && (
                    <div className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
                      <strong className="text-[var(--text-primary)]">
                        Rubrik Sosial & Esai:{" "}
                      </strong>
                      Susun argumen Anda dengan urutan{" "}
                      <span className="font-mono font-semibold text-[var(--text-primary)]">
                        Klaim → Bukti → Penalaran
                      </span>
                      .
                    </div>
                  )}
                </div>

                {turns.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleSelectNode(selectedNode.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset Sesi</span>
                  </button>
                )}
              </div>

              {/* Crystal Seal Progress Indicator (Rubrik 0–100) */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)]/80 px-3.5 py-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--highlight)]">
                    <Gem className="h-3.5 w-3.5" />
                    <span>Segel Penguasaan · Rubrik 0–100</span>
                  </span>
                  <span className="font-mono text-[11px] font-extrabold text-[var(--text-primary)]">
                    {latestEvaluation ? `${latestEvaluation.score}/100` : "Menunggu Pembelaan"}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-panel)]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${latestEvaluation ? Math.max(4, latestEvaluation.score) : 0}%`,
                      background: latestEvaluation?.passed
                        ? "linear-gradient(90deg, #22c55e, #38BDF8)"
                        : "linear-gradient(90deg, #2563EB, #38BDF8)",
                    }}
                  />
                </div>
              </div>
            </section>

            {/* Mastery Boost Celebration Banner */}
            {masteryBoostBanner && (
              <div className="flex items-start gap-2.5 rounded-xl border-2 border-[#22c55e] bg-[rgba(34,197,94,0.12)] px-4 py-3 text-xs font-semibold text-[var(--text-primary)]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#22c55e]" />
                <span>{masteryBoostBanner}</span>
              </div>
            )}

            {/* Rubric Evaluation Card */}
            {latestEvaluation && (
              <section className="rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
                  <div className="flex items-center gap-4">
                    <div>
                      <div className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
                        Skor Rubrik
                      </div>
                      <div className="font-mono text-2xl font-bold text-[var(--text-primary)]">
                        {latestEvaluation.score}
                        <span className="text-xs font-normal text-[var(--text-muted)]">
                          /100
                        </span>
                      </div>
                    </div>
                    <div className="h-8 w-px bg-[var(--border-subtle)]" />
                    <div>
                      <div className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
                        Akurasi
                      </div>
                      <div className="font-mono text-2xl font-bold text-[var(--text-primary)]">
                        {latestEvaluation.accuracy}%
                      </div>
                    </div>
                  </div>

                  <span
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-mono text-xs font-bold uppercase"
                    style={{
                      backgroundColor: latestEvaluation.passed
                        ? "rgba(34, 197, 94, 0.16)"
                        : "rgba(234, 179, 8, 0.16)",
                      color: latestEvaluation.passed ? "#22c55e" : "#eab308",
                    }}
                  >
                    {latestEvaluation.passed ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <Flame className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {latestEvaluation.passed
                        ? "Segel Terbuka · +20 XP & +15 Bond"
                        : "Perlu Pendalaman"}
                    </span>
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {latestEvaluation.feedbackSummary}
                </p>

                <div className="grid gap-3 sm:grid-cols-2">
                  {/* Logic Gaps */}
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-[#eab308]">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>Celah Logika</span>
                    </div>
                    {latestEvaluation.logicGaps.length === 0 ? (
                      <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                        Tidak ada celah logika signifikan ditemukan.
                      </p>
                    ) : (
                      <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[var(--text-secondary)]">
                        {latestEvaluation.logicGaps.map((gap, i) => (
                          <li key={i}>{gap}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Missing Prerequisites */}
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-[#ef4444]">
                      <AlertCircle className="h-3.5 w-3.5" />
                      <span>Prasyarat yang Bolong</span>
                    </div>
                    {latestEvaluation.missingPrerequisites.length === 0 ? (
                      <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                        Fondasi prasyarat sudah selaras.
                      </p>
                    ) : (
                      <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[var(--text-secondary)]">
                        {latestEvaluation.missingPrerequisites.map((mp, i) => (
                          <li key={i}>{mp}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {/* Socratic Guiding Question */}
                <div className="rounded-xl border-2 border-[var(--accent-bg)] bg-[var(--surface-bg)] p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-primary)]">
                      <HelpCircle className="h-3.5 w-3.5" />
                      <span>Pertanyaan Pemandu Socratic</span>
                    </div>
                    {onAskTutor && selectedNode && (
                      <button
                        type="button"
                        onClick={() => {
                          const gaps = [
                            ...latestEvaluation.logicGaps,
                            ...latestEvaluation.missingPrerequisites,
                          ]
                            .slice(0, 4)
                            .join("; ");
                          onAskTutor(
                            `Saya sedang latihan Feynman untuk konsep "${selectedNode.title}" (skor ${latestEvaluation.score}/100).${
                              gaps ? ` Celah yang terdeteksi: ${gaps}.` : ""
                            } Bantu saya memahami celah ini dengan analogi sederhana tanpa langsung mengerjakan ulang seluruh penjelasan saya.`
                          );
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#38BDF8]/45 bg-[#2563EB]/15 px-2.5 py-1 text-[11px] font-bold text-[#38BDF8] hover:bg-[#2563EB]/25"
                      >
                        <MessageSquare className="h-3 w-3" />
                        <span>Minta Petunjuk Tutor</span>
                      </button>
                    )}
                  </div>
                  <div className="text-sm font-semibold leading-relaxed text-[var(--text-primary)]">
                    <RichContent content={latestEvaluation.socraticQuestion} />
                  </div>
                </div>
              </section>
            )}

            {/* Socratic Multi-Turn History */}
            {turns.length > 0 && (
              <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 space-y-2.5 max-h-64 overflow-y-auto">
                <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-[var(--text-muted)]">
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>Riwayat Dialog Socratic ({turns.length / 2} Putaran)</span>
                </div>
                {turns.map((turn) => (
                  <div
                    key={turn.id}
                    className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                      turn.role === "user"
                        ? "ml-6 border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--text-primary)]"
                        : "mr-6 border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)]"
                    }`}
                  >
                    <div className="mb-1 font-mono text-[10px] font-bold uppercase text-[var(--text-muted)]">
                      {turn.role === "user" ? "Penjelasan Anda" : "Tutor Socratic"}
                    </div>
                    <div className="whitespace-pre-line">{turn.text}</div>
                  </div>
                ))}
              </section>
            )}

            {/* Explanation Composer + Web Speech API Microphone */}
            <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[var(--text-primary)]">
                  {turns.length === 0
                    ? "Penjelasan Anda"
                    : "Jawab Pertanyaan Socratic / Perbaiki Penjelasan"}
                </span>

                {/* Voice Controls with Graceful Fallback */}
                {session.feynmanVoiceEnabled ? (
                  speechSupported ? (
                    <button
                      type="button"
                      onClick={toggleVoice}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                        isListening
                          ? "border-[#ef4444] bg-[rgba(239,68,68,0.16)] text-[#ef4444]"
                          : "border-[var(--border-strong)] bg-[var(--surface-bg)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                      }`}
                    >
                      {isListening ? (
                        <>
                          <MicOff
                            className={`h-3.5 w-3.5 ${
                              appearance.reducedMotion ? "" : "animate-pulse"
                            }`}
                          />
                          <span>Hentikan Rekam ({session.feynmanVoiceLang})</span>
                        </>
                      ) : (
                        <>
                          <Mic className="h-3.5 w-3.5" />
                          <span>Rekam Suara ({session.feynmanVoiceLang})</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      Web Speech API tidak tersedia di browser ini — gunakan teks
                    </span>
                  )
                ) : (
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                    Suara dinonaktifkan di Settings
                  </span>
                )}
              </div>

              {voiceError && (
                <div className="rounded-lg border border-[#eab308] bg-[rgba(234,179,8,0.1)] px-3 py-2 text-xs text-[var(--text-primary)]">
                  {voiceError}
                </div>
              )}

              {turns.length === 0 && inputText.trim().length === 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[10px] font-bold uppercase text-[var(--text-muted)]">
                    Bantuan Kerangka:
                  </span>
                  {[
                    {
                      label: "1. Definisi Inti",
                      tpl: `Intinya, ${selectedNode.title} adalah `,
                    },
                    {
                      label: "2. Cara Kerja",
                      tpl: `Proses kerjanya dimulai dari ..., lalu berdampak pada `,
                    },
                    {
                      label: "3. Contoh Nyata",
                      tpl: `Contoh nyatanya di kehidupan sehari-hari adalah `,
                    },
                  ].map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() =>
                        setInputText((prev) =>
                          prev.trim() ? `${prev.trim()}\n${chip.tpl}` : chip.tpl
                        )
                      }
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--highlight)] hover:border-[#38BDF8]"
                    >
                      + {chip.label}
                    </button>
                  ))}
                </div>
              )}

              <textarea
                rows={5}
                value={
                  interimText
                    ? `${inputText}${inputText ? " " : ""}${interimText}`
                    : inputText
                }
                onChange={(e) => {
                  setInterimText("");
                  setInputText(e.target.value);
                }}
                placeholder={
                  turns.length === 0
                    ? "Mulai jelaskan konsep ini secara sederhana seolah mengajar teman..."
                    : "Tanggapi pertanyaan pemandu Socratic di atas untuk menambal celah logika..."
                }
                className="w-full resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-bg)] focus:outline-none"
              />

              {apiError && (
                <div className="flex items-start gap-2 rounded-xl border border-[#ef4444] bg-[rgba(239,68,68,0.1)] p-3 text-xs text-[var(--text-primary)]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#ef4444]" />
                  <span>{apiError}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  {inputText.trim().length} karakter
                </span>
                <button
                  type="button"
                  disabled={submitting || inputText.trim().length < 10}
                  onClick={() => void handleEvaluate()}
                  className="inline-flex items-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2.5 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-45"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : turns.length === 0 ? (
                    <Sparkles className="h-4 w-4" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  <span>
                    {submitting
                      ? "Mengevaluasi Rubrik..."
                      : turns.length === 0
                        ? "Evaluasi dengan Tutor AI"
                        : "Kirim Jawaban Socratic"}
                  </span>
                </button>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
