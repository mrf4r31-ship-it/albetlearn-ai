"use client";

import { useEffect, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Database,
  FileUp,
  Gauge,
  HardDrive,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type LearningModeId,
  type StudyModule,
} from "@/lib/db/dexie";
import { LEARNING_MODE_MAP, type SettingsTabId } from "@/lib/modes";
import { ModeIcon } from "@/components/shell/ModeIcon";
import { KnowledgeGraph } from "@/components/modes/KnowledgeGraph";
import { ActiveRecall } from "@/components/modes/ActiveRecall";
import { InterleavedQuiz } from "@/components/modes/InterleavedQuiz";
import { FeynmanTutor } from "@/components/modes/FeynmanTutor";
import { CramMode } from "@/components/modes/CramMode";
import { PRESET_DEFINITIONS, useSettingsStore } from "@/store/useSettingsStore";

export interface DbSnapshot {
  ready: boolean;
  modules: number;
  nodes: number;
  edges: number;
  flashcards: number;
  quizzes: number;
  studyLogs: number;
}

interface ModeWorkspaceProps {
  activeMode: LearningModeId | null;
  activeModule: StudyModule | null;
  allModulesRecall?: boolean;
  focusNodeId: string | null;
  dbSnapshot: DbSnapshot;
  onClearFocusNode: () => void;
  onExitAllModulesRecall?: () => void;
  onPracticeNode: (nodeId: string) => void;
  onSwitchMode: (mode: LearningModeId) => void;
  onDataUpdated: () => Promise<void>;
  onOpenSettings: (tab?: SettingsTabId) => void;
  onOpenUploadHub: () => void;
}

export function ModeWorkspace({
  activeMode,
  activeModule,
  allModulesRecall = false,
  focusNodeId,
  dbSnapshot,
  onClearFocusNode,
  onExitAllModulesRecall,
  onPracticeNode,
  onSwitchMode,
  onDataUpdated,
  onOpenSettings,
  onOpenUploadHub,
}: ModeWorkspaceProps) {
  const { activePreset, extraction, cognitive, session, appearance } =
    useSettingsStore();
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [moduleNodes, setModuleNodes] = useState<ConceptNode[]>([]);

  const activeModuleId = activeModule?.id ?? null;

  useEffect(() => {
    if (!activeModuleId || !summaryOpen) return;
    let active = true;
    db.nodes
      .where("moduleId")
      .equals(activeModuleId)
      .toArray()
      .then((rows) => {
        if (active) setModuleNodes(rows);
      })
      .catch(() => {
        if (active) setModuleNodes([]);
      });
    return () => {
      active = false;
    };
  }, [activeModuleId, summaryOpen, dbSnapshot.nodes]);

  if (!activeMode) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center px-6 py-16 text-center">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)]">
          <SlidersHorizontal className="h-6 w-6 text-[var(--text-primary)]" />
        </div>
        <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
          Semua Mode Belajar Dinonaktifkan
        </h1>
        <p className="mt-2 max-w-md text-sm text-[var(--text-secondary)]">
          Aktifkan minimal satu mode belajar atau pilih preset cepat di Settings
          Studio untuk mulai menggunakan ruang kerja AlbetLearn.ai.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => onOpenSettings("modes")}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-fg)] transition-opacity hover:opacity-90"
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span>Buka Settings Studio</span>
          </button>
          <button
            type="button"
            onClick={onOpenUploadHub}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)] px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-hover)]"
          >
            <FileUp className="h-4 w-4" />
            <span>Buka Upload Hub</span>
          </button>
        </div>
      </div>
    );
  }

  const meta = LEARNING_MODE_MAP[activeMode];

  const liveParams: { label: string; value: string }[] = (() => {
    switch (activeMode) {
      case "graph":
        return [
          {
            label: "Mastery Gating",
            value: cognitive.masteryGating ? "Aktif" : "Nonaktif",
          },
          {
            label: "FIRe Kredit",
            value: cognitive.fireEnabled
              ? `Aktif (${cognitive.fireCreditWeight}%)`
              : "Nonaktif",
          },
          {
            label: "BKT Threshold",
            value: `${Math.round(cognitive.bktThreshold * 100)}%`,
          },
          {
            label: "Node Modul",
            value: activeModule
              ? `${activeModule.nodeCount} node`
              : `${extraction.targetNodeCount} target`,
          },
        ];
      case "recall":
        return [
          {
            label: "Target Retensi FSRS",
            value: `${Math.round(cognitive.fsrsTargetRetention * 100)}%`,
          },
          {
            label: "Confidence Calibration",
            value: cognitive.confidenceCalibration ? "Aktif" : "Nonaktif",
          },
          {
            label: "Loop Miskonsepsi",
            value: cognitive.misconceptionLoop ? "Aktif" : "Nonaktif",
          },
          {
            label: "Kartu Modul",
            value: activeModule
              ? `${activeModule.flashcardCount} kartu`
              : `${extraction.targetCardCount} target`,
          },
        ];
      case "quiz":
        return [
          {
            label: "Urutan Soal",
            value:
              session.quizOrder === "interleaved" ? "Interleaving" : "Berurutan",
          },
          {
            label: "Pembahasan",
            value: session.feedbackTiming === "instan" ? "Langsung" : "Mode Ujian",
          },
          {
            label: "Timer Soal",
            value:
              session.questionTimerSeconds === 0
                ? "Nonaktif"
                : `${session.questionTimerSeconds} dtk`,
          },
          {
            label: "Bank Soal",
            value: activeModule
              ? `${activeModule.quizCount} soal`
              : `${session.quizQuestionCount} target`,
          },
        ];
      case "feynman":
        return [
          {
            label: "Input Suara",
            value: session.feynmanVoiceEnabled
              ? `Aktif (${session.feynmanVoiceLang})`
              : "Teks saja",
          },
          { label: "Gaya Tutor", value: extraction.tutorStyle },
          { label: "Rubrik Penilaian", value: session.rubricStrictness },
          {
            label: "BKT Threshold",
            value: `${Math.round(cognitive.bktThreshold * 100)}%`,
          },
        ];
      case "cram":
        return [
          { label: "Durasi Drill", value: `${session.drillDurationMinutes} menit` },
          {
            label: "Target Retensi FSRS",
            value: `${Math.round(cognitive.fsrsTargetRetention * 100)}%`,
          },
          {
            label: "Loop Miskonsepsi",
            value: cognitive.misconceptionLoop ? "Prioritas" : "Nonaktif",
          },
          { label: "Kedalaman", value: extraction.depth },
        ];
    }
  })();

  const dbStats = [
    { label: "Modules", count: dbSnapshot.modules },
    { label: "Nodes", count: dbSnapshot.nodes },
    { label: "Edges", count: dbSnapshot.edges },
    { label: "Flashcards", count: dbSnapshot.flashcards },
    { label: "Quizzes", count: dbSnapshot.quizzes },
    { label: "Study Logs", count: dbSnapshot.studyLogs },
  ];

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-5 px-4 py-5 sm:px-8 sm:py-6">
      {/* Mode Hero Header */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--accent-bg)] text-[var(--accent-fg)]">
              <ModeIcon mode={activeMode} className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-[var(--text-primary)] sm:text-xl">
                  {meta.label}
                </h1>
                {activeModule && (
                  <span className="max-w-[260px] truncate rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-primary)]">
                    {activeModule.title}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                {meta.tagline}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onOpenUploadHub}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-3 py-2 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90"
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>Upload Hub</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenSettings(meta.defaultSettingsTab)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-hover)]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Parameter</span>
            </button>
          </div>
        </div>

        {/* Real-Time Parameter Telemetry */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {liveParams.map((param) => (
            <div
              key={param.label}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2.5"
            >
              <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                <Gauge className="h-3 w-3 shrink-0" />
                <span className="truncate">{param.label}</span>
              </div>
              <div className="mt-0.5 font-mono text-xs font-bold capitalize text-[var(--text-primary)]">
                {param.value}
              </div>
            </div>
          ))}
        </div>

        {/* Ringkasan Instan & Peta Konsep Cepat (Collapsible 1-Click Bar) */}
        {activeModule && (
          <div className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)]">
            <button
              type="button"
              onClick={() => setSummaryOpen((prev) => !prev)}
              aria-expanded={summaryOpen}
              className="flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <BookOpen className="h-3.5 w-3.5 shrink-0 text-[var(--highlight)]" />
                <span className="truncate">
                  Ringkasan Instan & Daftar Konsep ({activeModule.nodeCount} konsep)
                </span>
              </span>
              {summaryOpen ? (
                <ChevronUp className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" />
              )}
            </button>

            {summaryOpen && (
              <div className="border-t border-[var(--border-subtle)] px-3.5 py-3 space-y-3">
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {activeModule.summary}
                </p>
                {moduleNodes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {moduleNodes.map((node) => {
                      const pct = Math.round(node.masteryScore * 100);
                      const dotColor = node.hasMisconception
                        ? "#ef4444"
                        : node.masteryScore >= cognitive.bktThreshold
                          ? "#22c55e"
                          : "#eab308";
                      return (
                        <button
                          key={node.id}
                          type="button"
                          onClick={() => onPracticeNode(node.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--highlight)]"
                        >
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: dotColor }}
                          />
                          <span className="max-w-[180px] truncate">
                            {node.title}
                          </span>
                          <span className="font-mono text-[10px] text-[var(--text-muted)]">
                            {pct}%
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Active Learning Modes (1–5) */}
      {activeModule || (activeMode === "recall" && allModulesRecall) ? (
        <>
          {activeMode === "graph" && activeModule && (
            <KnowledgeGraph
              activeModule={activeModule}
              onPracticeNode={onPracticeNode}
              onDataUpdated={onDataUpdated}
            />
          )}

          {activeMode === "recall" && (
            <ActiveRecall
              activeModule={activeModule}
              allModulesMode={allModulesRecall}
              focusNodeId={focusNodeId}
              onClearFocusNode={onClearFocusNode}
              onExitAllModulesMode={onExitAllModulesRecall}
              onOpenGraph={() => onSwitchMode("graph")}
              onDataUpdated={onDataUpdated}
            />
          )}

          {activeMode === "quiz" && activeModule && (
            <InterleavedQuiz
              activeModule={activeModule}
              onDataUpdated={onDataUpdated}
            />
          )}

          {activeMode === "feynman" && activeModule && (
            <FeynmanTutor
              activeModule={activeModule}
              onDataUpdated={onDataUpdated}
            />
          )}

          {activeMode === "cram" && activeModule && (
            <CramMode
              activeModule={activeModule}
              onDataUpdated={onDataUpdated}
            />
          )}
        </>
      ) : (
        /* Empty Module State + AlbetLearnDB Snapshot */
        <section className="grid gap-4 md:grid-cols-5">
          <div className="flex flex-col justify-between rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--surface-panel)] p-6 md:col-span-3">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-1 font-mono text-[11px] font-semibold text-[var(--text-secondary)]">
                <Sparkles className="h-3 w-3 text-[var(--text-primary)]" />
                <span>5 Mode Belajar Siap Digunakan</span>
              </div>
              <h2 className="mt-4 text-lg font-bold tracking-tight text-[var(--text-primary)]">
                Belum ada modul di AlbetLearnDB
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                Buka <strong>Upload Hub</strong> untuk mengekstrak PDF, DOCX,
                TXT/MD, teks, atau foto catatan — atau klik{" "}
                <strong>Muat Modul Demo Instan</strong> agar langsung mencoba
                seluruh 5 mode belajar.
              </p>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onOpenUploadHub}
                className="inline-flex items-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2 text-xs font-semibold text-[var(--accent-fg)] transition-opacity hover:opacity-90"
              >
                <FileUp className="h-3.5 w-3.5" />
                <span>Buka Upload Hub</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenSettings("appearance")}
                className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
              >
                <span>
                  Tema: {appearance.theme.toUpperCase()} · Teks:{" "}
                  {appearance.textSize.toUpperCase()}
                </span>
              </button>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 md:col-span-2">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Database className="h-4 w-4 text-[var(--text-primary)]" />
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    AlbetLearnDB
                  </h3>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{
                      backgroundColor: dbSnapshot.ready
                        ? "var(--status-ok)"
                        : "var(--status-warn)",
                    }}
                  />
                  {dbSnapshot.ready ? "INDEXEDDB OK" : "MEMUAT..."}
                </span>
              </div>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Penyimpanan lokal offline-first via Dexie.js.
              </p>

              <div className="mt-4 grid grid-cols-3 gap-2">
                {dbStats.map((item) => (
                  <div
                    key={item.label}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-2.5 text-center"
                  >
                    <div className="font-mono text-base font-bold text-[var(--text-primary)]">
                      {item.count}
                    </div>
                    <div className="mt-0.5 truncate text-[10px] text-[var(--text-muted)]">
                      {item.label}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <HardDrive className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <span>Preset</span>
              </span>
              <span className="font-semibold text-[var(--text-primary)]">
                {PRESET_DEFINITIONS[activePreset].label}
              </span>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
