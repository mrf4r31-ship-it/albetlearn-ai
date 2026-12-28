"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Database,
  FileUp,
  Gauge,
  HardDrive,
  Home,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type StudyModule,
  type WorkspaceTabId,
} from "@/lib/db/dexie";
import {
  LEARNING_MODE_MAP,
  STUDY_TOOL_MAP,
  STUDY_TOOL_TABS,
  isStudyToolTab,
  type SettingsTabId,
} from "@/lib/modes";
import { ModeIcon } from "@/components/shell/ModeIcon";
import { KnowledgeGraph } from "@/components/modes/KnowledgeGraph";
import { ActiveRecall } from "@/components/modes/ActiveRecall";
import { InterleavedQuiz } from "@/components/modes/InterleavedQuiz";
import { FeynmanTutor } from "@/components/modes/FeynmanTutor";
import { CramMode } from "@/components/modes/CramMode";
import { NotesTab } from "@/components/modes/NotesTab";
import { SourceTab } from "@/components/modes/SourceTab";
import { QuickCaptureTab } from "@/components/modes/QuickCaptureTab";
import { PodcastMode } from "@/components/modes/PodcastMode";
import { BlurtingMode } from "@/components/modes/BlurtingMode";
import {
  TutorChatSidebar,
  TutorToggleButton,
} from "@/components/common/TutorChatSidebar";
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
  activeMode: WorkspaceTabId | null;
  activeModule: StudyModule | null;
  allModulesRecall?: boolean;
  backlogBatchLimit?: number | null;
  focusNodeId: string | null;
  initialQuizPracticeMode?: "standard" | "boss" | "blitz" | "revenge";
  dbSnapshot: DbSnapshot;
  onClearFocusNode: () => void;
  onExitAllModulesRecall?: () => void;
  onPracticeNode: (nodeId: string) => void;
  onSwitchMode: (mode: WorkspaceTabId) => void;
  onGoHome: () => void;
  onDataUpdated: () => Promise<void>;
  onOpenSettings: (tab?: SettingsTabId) => void;
  onOpenUploadHub: () => void;
}

export function ModeWorkspace({
  activeMode,
  activeModule,
  allModulesRecall = false,
  backlogBatchLimit = null,
  focusNodeId,
  initialQuizPracticeMode = "standard",
  dbSnapshot,
  onClearFocusNode,
  onExitAllModulesRecall,
  onPracticeNode,
  onSwitchMode,
  onGoHome,
  onDataUpdated,
  onOpenSettings,
  onOpenUploadHub,
}: ModeWorkspaceProps) {
  const { activePreset, extraction, cognitive, session, appearance } =
    useSettingsStore();
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [moduleNodes, setModuleNodes] = useState<ConceptNode[]>([]);
  const [sourceVerifyQuery, setSourceVerifyQuery] = useState<string>("");

  const handleVerifyInSource = useCallback(
    (keyword: string) => {
      setSourceVerifyQuery(keyword);
      onSwitchMode("source");
    },
    [onSwitchMode]
  );

  // Persistent Split-Screen AI Tutor Sidebar state
  const [tutorOpen, setTutorOpen] = useState(false);
  const [userClosedTutor, setUserClosedTutor] = useState(false);
  const [pendingTutorPrompt, setPendingTutorPrompt] = useState<{
    id: number;
    text: string;
  } | null>(null);

  const activeModuleId = activeModule?.id ?? null;

  // Auto-open Tutor AI sidebar by default on wide desktop (xl >= 1280px) for Catatan & Sumber
  useEffect(() => {
    if (!activeMode || userClosedTutor) return;
    const isDesktopWide =
      typeof window !== "undefined" && window.innerWidth >= 1280;
    if (isDesktopWide && (activeMode === "notes" || activeMode === "source")) {
      const id = window.requestAnimationFrame(() => {
        setTutorOpen(true);
      });
      return () => window.cancelAnimationFrame(id);
    }
  }, [activeMode, userClosedTutor]);

  const handleToggleTutor = () => {
    setTutorOpen((prev) => {
      const next = !prev;
      if (!next) setUserClosedTutor(true);
      else setUserClosedTutor(false);
      return next;
    });
  };

  const handleCloseTutor = () => {
    setTutorOpen(false);
    setUserClosedTutor(true);
  };

  const handleAskTutor = useCallback((prompt: string) => {
    setTutorOpen(true);
    setUserClosedTutor(false);
    setPendingTutorPrompt({ id: Date.now(), text: prompt });
  }, []);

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

  const meta = isStudyToolTab(activeMode)
    ? STUDY_TOOL_MAP[activeMode]
    : LEARNING_MODE_MAP[activeMode];

  const liveParams: { label: string; value: string }[] = (() => {
    switch (activeMode) {
      case "notes":
        return [
          {
            label: "Tampilan",
            value: "Baca · Cornell · Split",
          },
          {
            label: "Diagram & Rumus",
            value: "Mermaid + LaTeX",
          },
          {
            label: "Ekspor",
            value: "PDF Bersih (Print)",
          },
          {
            label: "Sub-Bab Konsep",
            value: activeModule ? `${activeModule.nodeCount} konsep` : "0",
          },
        ];
      case "podcast":
        return [
          { label: "Format Audio", value: "Dialog Host & Mentor" },
          { label: "Mesin Suara", value: "Web Speech Gratis" },
          { label: "Kecepatan", value: "0.8× – 1.5×" },
          { label: "Penyimpanan", value: "Simpan ke AlbetLearnDB" },
        ];
      case "blurting":
        return [
          { label: "Timer Uji", value: "3 atau 5 Menit" },
          { label: "Diagnosis AI", value: "3 Kategori Cakupan" },
          { label: "Aksi Terlewat", value: "1-Klik ke Flashcard" },
          { label: "Reward Sesi", value: "+15 XP" },
        ];
      case "source":
        return [
          {
            label: "Tipe Sumber",
            value: activeModule?.sourceType.toUpperCase() ?? "TEKS",
          },
          {
            label: "Pencarian",
            value: "Highlight Real-Time",
          },
          {
            label: "Verifikasi AI",
            value: "Teks Sumber Asli",
          },
          {
            label: "Panjang Sumber",
            value: activeModule
              ? `${activeModule.rawContentLength.toLocaleString("id-ID")} kar`
              : "0",
          },
        ];
      case "capture":
        return [
          { label: "Quick Capture", value: "Tersimpan Lokal" },
          { label: "Konversi 1-Klik", value: "Flashcard / Soal" },
          { label: "Asisten", value: "Jelaskan AI" },
          { label: "Notasi", value: "LaTeX & Cloze" },
        ];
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
    <div className="flex w-full flex-1 items-start">
      {/* Main Content Column */}
      <div className="mx-auto flex min-w-0 w-full max-w-6xl flex-1 flex-col gap-4 px-4 py-4 sm:px-6 sm:py-5">
        {/* Compact Breadcrumb + Mobile Study Tools Strip (hidden in Zen Mode) */}
        {!appearance.zenMode && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2">
          <nav
            aria-label="Breadcrumb Workspace"
            className="flex min-w-0 items-center gap-1.5 text-xs text-[var(--text-muted)]"
          >
            <button
              type="button"
              onClick={onGoHome}
              className="inline-flex shrink-0 items-center gap-1 font-semibold text-[var(--text-secondary)] transition-colors hover:text-[var(--highlight)]"
            >
              <Home className="h-3.5 w-3.5" />
              <span>Beranda</span>
            </button>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
            <span className="max-w-[160px] truncate font-medium text-[var(--text-secondary)] sm:max-w-[260px]">
              {activeModule ? activeModule.title : "Belum ada modul"}
            </span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
            <span className="truncate font-bold text-[var(--highlight)]">
              {meta.shortLabel}
            </span>
          </nav>

          {/* Mobile/Compact Quick Strip for Catatan / Sumber / Tempel / Podcast / Blurting */}
          <div className="flex max-w-full items-center gap-1 overflow-x-auto pb-0.5 md:hidden">
            {STUDY_TOOL_TABS.map((tool) => {
              const active = activeMode === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => onSwitchMode(tool.id)}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${
                    active
                      ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)]"
                  }`}
                >
                  <ModeIcon mode={tool.id} className="h-3 w-3" />
                  <span>{tool.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
        )}

        {/* Slim, Focus-First Mode Header Bar (hidden in Zen Mode) */}
        {!appearance.zenMode && (
        <section className="no-print rounded-2xl border border-[var(--border-subtle)]/80 bg-[var(--surface-panel)]/90 px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-bg)] text-[var(--accent-fg)] shadow-sm">
                <ModeIcon mode={activeMode} className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-base font-extrabold tracking-tight text-[var(--text-primary)] sm:text-lg">
                    {meta.label}
                  </h1>
                  {activeModule && (
                    <span className="hidden sm:inline max-w-[220px] truncate rounded-md bg-[var(--surface-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                      {activeModule.title}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[var(--text-muted)] line-clamp-1">
                  {meta.tagline}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {activeModule && (
                <button
                  type="button"
                  onClick={() => setSummaryOpen((prev) => !prev)}
                  aria-expanded={summaryOpen}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    summaryOpen
                      ? "border-[var(--highlight)]/50 bg-[var(--accent-soft)] text-[var(--highlight)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Ringkasan</span>
                  {summaryOpen ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </button>
              )}
              <TutorToggleButton open={tutorOpen} onClick={handleToggleTutor} />
              <button
                type="button"
                onClick={() => onOpenSettings(meta.defaultSettingsTab)}
                title="Atur parameter mode ini"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Atur</span>
              </button>
            </div>
          </div>

          {/* Expandable Summary, Concept Chips & Live Parameters (hidden by default so gameplay stays front-and-center!) */}
          {summaryOpen && activeModule && (
            <div className="mt-3 space-y-3 border-t border-[var(--border-subtle)] pt-3">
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
                        : "#38bdf8";
                    return (
                      <button
                        key={node.id}
                        type="button"
                        onClick={() => onPracticeNode(node.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--highlight)]"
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

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {liveParams.map((param) => (
                  <div
                    key={param.label}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2"
                  >
                    <div className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                      <Gauge className="h-3 w-3 shrink-0" />
                      <span className="truncate">{param.label}</span>
                    </div>
                    <div className="mt-0.5 font-mono text-xs font-bold capitalize text-[var(--text-primary)]">
                      {param.value}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
        )}

        {/* Active Study Tabs (Catatan, Sumber, Tempel) & Learning Modes (1–5) */}
        {activeModule || (activeMode === "recall" && allModulesRecall) ? (
          <>
            {activeMode === "notes" && activeModule && (
              <NotesTab
                activeModule={activeModule}
                onAskTutor={handleAskTutor}
                onDataUpdated={onDataUpdated}
              />
            )}

            {activeMode === "source" && activeModule && (
              <SourceTab
                key={`${activeModule.id}__${sourceVerifyQuery}`}
                activeModule={activeModule}
                initialQuery={sourceVerifyQuery}
                onAskTutor={handleAskTutor}
                onDataUpdated={onDataUpdated}
              />
            )}

            {activeMode === "capture" && activeModule && (
              <QuickCaptureTab
                activeModule={activeModule}
                onAskTutor={handleAskTutor}
                onDataUpdated={onDataUpdated}
              />
            )}

            {activeMode === "podcast" && activeModule && (
              <PodcastMode
                activeModule={activeModule}
                onDataUpdated={onDataUpdated}
              />
            )}

            {activeMode === "blurting" && activeModule && (
              <BlurtingMode
                activeModule={activeModule}
                onDataUpdated={onDataUpdated}
              />
            )}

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
                backlogBatchLimit={backlogBatchLimit}
                focusNodeId={focusNodeId}
                onClearFocusNode={onClearFocusNode}
                onExitAllModulesMode={onExitAllModulesRecall}
                onOpenGraph={() => onSwitchMode("graph")}
                onVerifyInSource={handleVerifyInSource}
                onDataUpdated={onDataUpdated}
              />
            )}

            {activeMode === "quiz" && activeModule && (
              <InterleavedQuiz
                activeModule={activeModule}
                initialPracticeMode={initialQuizPracticeMode}
                onVerifyInSource={handleVerifyInSource}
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
                  <span>Catatan, Sumber, Tempel &amp; 5 Mode Belajar Siap</span>
                </div>
                <h2 className="mt-4 text-lg font-bold tracking-tight text-[var(--text-primary)]">
                  Belum ada modul di AlbetLearnDB
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                  Buka <strong>Upload Hub</strong> untuk mengekstrak PDF, DOCX,
                  TXT/MD, teks, atau foto catatan — atau klik{" "}
                  <strong>Muat Modul Demo Instan</strong> agar langsung mencoba
                  seluruh ruang belajar AlbetLearn.ai.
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

      {/* Persistent Split-Screen AI Tutor Sidebar (Desktop Right / Mobile Drawer, hidden in Zen Mode) */}
      <TutorChatSidebar
        open={tutorOpen && !appearance.zenMode}
        onClose={handleCloseTutor}
        activeModule={activeModule}
        pendingPrompt={pendingTutorPrompt}
        onPendingPromptConsumed={() => setPendingTutorPrompt(null)}
        onVerifyInSource={handleVerifyInSource}
        onDataUpdated={onDataUpdated}
      />
    </div>
  );
}
