"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Bold,
  CheckCircle2,
  Columns2,
  Eye,
  EyeOff,
  FileDown,
  FileText,
  GitBranch,
  Italic,
  LayoutPanelLeft,
  List,
  ListOrdered,
  Pencil,
  RotateCcw,
  Sigma,
  Sparkles,
  Table2,
  Underline,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type ModuleNote,
  type QuizItem,
  type StudyModule,
} from "@/lib/db/dexie";
import { RichContent } from "@/components/common/RichContent";
import { SelectionActionBar } from "@/components/common/SelectionActionBar";
import { playCorrect, playTick, playWrong } from "@/lib/audio/soundEngine";
import { useSettingsStore } from "@/store/useSettingsStore";

interface NotesTabProps {
  activeModule: StudyModule;
  onAskTutor?: (prompt: string) => void;
  onDataUpdated: () => Promise<void>;
}

type NoteViewMode = "preview" | "cornell" | "split" | "edit";

function sanitizeMermaidLabel(input: string): string {
  return input
    .replace(/["`[\](){}|<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 38);
}

function buildAutoStructuredNote(
  studyModule: StudyModule,
  nodes: ConceptNode[]
): string {
  const lines: string[] = [
    `# ${studyModule.title}`,
    "",
    `> **Inti:** ${studyModule.summary}`,
    "",
  ];

  if (nodes.length >= 2) {
    const flowNodes = nodes.slice(0, 5);
    lines.push("## Alur Keterkaitan Konsep");
    lines.push("");
    lines.push("```mermaid");
    lines.push("flowchart LR");
    flowNodes.forEach((n, idx) => {
      lines.push(`  N${idx + 1}["${idx + 1}. ${sanitizeMermaidLabel(n.title)}"]`);
      if (idx > 0) {
        lines.push(`  N${idx} --> N${idx + 1}`);
      }
    });
    lines.push("```");
    lines.push("");
  }

  if (studyModule.subjectDomain === "stem") {
    lines.push(
      `> **Rumus & Relasi Kunci:** Gunakan notasi LaTeX untuk meninjau keterkaitan variabel, misalnya $$R(t) = e^{-t / S}$$`,
      ""
    );
  }

  nodes.forEach((node, idx) => {
    lines.push(`## ${idx + 1}. ${node.title}`);
    lines.push(`> **Inti:** ${node.microLesson || node.summary}`);
    if (node.workedExample) {
      lines.push("");
      lines.push(`**Contoh / Penerapan:** ${node.workedExample}`);
    }
    if (node.personalNotes?.trim()) {
      lines.push("");
      lines.push(`- <u>Catatan Pribadi:</u> ${node.personalNotes.trim()}`);
    }
    lines.push("");
  });

  if (nodes.length > 0) {
    lines.push("## Ringkasan Matriks Konsep");
    lines.push("");
    lines.push("| No | Konsep Utama | Bobot Ujian | Penguasaan |");
    lines.push("| --- | --- | --- | --- |");
    nodes.forEach((node, idx) => {
      const weight = `${node.examWeight ?? node.difficulty}/5`;
      const mastery = `${Math.round(node.masteryScore * 100)}%`;
      lines.push(`| ${idx + 1} | ${node.title} | ${weight} | ${mastery} |`);
    });
    lines.push("");
  }

  if (studyModule.cramSummary) {
    lines.push("## Poin Kilat Siap Ujian");
    lines.push(studyModule.cramSummary);
  }

  return lines.join("\n").trim();
}

export function NotesTab({
  activeModule,
  onAskTutor,
  onDataUpdated,
}: NotesTabProps) {
  const awardXp = useSettingsStore((s) => s.awardXp);

  const [viewMode, setViewMode] = useState<NoteViewMode>("preview");
  const [cornellHideBody, setCornellHideBody] = useState(false);
  const [cornellRevealedRows, setCornellRevealedRows] = useState<
    Record<string, boolean>
  >({});
  const [content, setContent] = useState("");
  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [quickQuizzes, setQuickQuizzes] = useState<QuizItem[]>([]);
  const [quickQuizIdx, setQuickQuizIdx] = useState(0);
  const [quickQuizPicked, setQuickQuizPicked] = useState<string | null>(null);
  const [quickQuizDoneIds, setQuickQuizDoneIds] = useState<Set<string>>(new Set());
  const [xpClaimed, setXpClaimed] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "saving">("saved");
  const [loadedNoteId, setLoadedNoteId] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const saveTimerRef = useRef<number | null>(null);
  const noteId = `${activeModule.id}__note`;
  const loading = loadedNoteId !== noteId;

  const persistNote = useCallback(
    async (nextContent: string, nextXpClaimed?: boolean) => {
      setSaveState("saving");
      const now = Date.now();
      const existing = await db.moduleNotes.get(noteId);
      const record: ModuleNote = {
        id: noteId,
        moduleId: activeModule.id,
        title: activeModule.title,
        content: nextContent,
        xpClaimed:
          typeof nextXpClaimed === "boolean"
            ? nextXpClaimed
            : (existing?.xpClaimed ?? false),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await db.moduleNotes.put(record);
      setSaveState("saved");
      await onDataUpdated();
    },
    [activeModule.id, activeModule.title, noteId, onDataUpdated]
  );

  useEffect(() => {
    let active = true;
    Promise.all([
      db.moduleNotes.get(noteId),
      db.nodes.where("moduleId").equals(activeModule.id).toArray(),
      db.quizzes.where("moduleId").equals(activeModule.id).toArray(),
    ])
      .then(async ([savedNote, modNodes, modQuizzes]) => {
        if (!active) return;
        setNodes(modNodes);
        const mcqPool = modQuizzes
          .filter((q) => Array.isArray(q.options) && q.options.length >= 2)
          .slice(0, 3);
        setQuickQuizzes(mcqPool);
        setQuickQuizIdx(0);
        setQuickQuizPicked(null);
        setQuickQuizDoneIds(new Set());
        if (savedNote && savedNote.content.trim().length > 0) {
          setContent(savedNote.content);
          setXpClaimed(Boolean(savedNote.xpClaimed));
        } else {
          const generated = buildAutoStructuredNote(activeModule, modNodes);
          setContent(generated);
          setXpClaimed(false);
          const now = Date.now();
          await db.moduleNotes.put({
            id: noteId,
            moduleId: activeModule.id,
            title: activeModule.title,
            content: generated,
            xpClaimed: false,
            createdAt: now,
            updatedAt: now,
          });
        }
        setLoadedNoteId(noteId);
      })
      .catch(() => {
        if (active) setLoadedNoteId(noteId);
      });

    return () => {
      active = false;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [activeModule, noteId]);

  const handleContentChange = (nextVal: string) => {
    setContent(nextVal);
    setSaveState("saving");
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void persistNote(nextVal);
    }, 450);
  };

  const applyFormat = (
    prefix: string,
    suffix = "",
    placeholder = "teks"
  ) => {
    const el = textareaRef.current;
    if (viewMode === "preview" || viewMode === "cornell") {
      setViewMode("split");
      const appended = `${content}\n${prefix}${placeholder}${suffix}`;
      handleContentChange(appended);
      return;
    }
    if (!el) return;
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const selected = content.slice(start, end) || placeholder;
    const next =
      content.slice(0, start) + prefix + selected + suffix + content.slice(end);
    handleContentChange(next);
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(
        start + prefix.length,
        start + prefix.length + selected.length
      );
    });
  };

  const handleRegenerateNotes = async () => {
    const regenerated = buildAutoStructuredNote(activeModule, nodes);
    setContent(regenerated);
    await persistNote(regenerated);
  };

  const handleCompleteNotesSession = async () => {
    if (xpClaimed) return;
    setXpClaimed(true);
    await persistNote(content, true);
    playCorrect(2);
    awardXp(20, "Menyelesaikan Catatan Modul");
    useSettingsStore.getState().recordQuestProgress("session");
  };

  const handleExportPdf = () => {
    if (viewMode === "edit") {
      setViewMode("preview");
      window.setTimeout(() => window.print(), 120);
      return;
    }
    window.print();
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-8 text-center text-xs text-[var(--text-secondary)]">
        Menyusun catatan terstruktur modul...
      </div>
    );
  }

  return (
    <section className="space-y-4">
      {/* Toolbar & Actions */}
      <div className="no-print flex flex-col gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* View Mode Switch */}
          <div
            role="tablist"
            aria-label="Mode Tampilan Catatan"
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-1"
          >
            {(
              [
                { id: "preview", label: "Baca", icon: Eye },
                { id: "cornell", label: "Cornell", icon: LayoutPanelLeft },
                { id: "split", label: "Split", icon: Columns2 },
                { id: "edit", label: "Edit", icon: Pencil },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = viewMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    playTick();
                    setViewMode(tab.id);
                  }}
                  className={`relative inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? "text-[var(--accent-fg)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="notes-view-pill"
                      transition={{ type: "spring", stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-lg bg-[var(--accent-bg)]"
                    />
                  )}
                  <Icon className="relative z-10 h-3.5 w-3.5" />
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[10px] font-semibold text-[var(--text-muted)]">
              {saveState === "saving"
                ? "Menyimpan..."
                : "Tersimpan di AlbetLearnDB"}
            </span>

            <button
              type="button"
              onClick={() => void handleRegenerateNotes()}
              title="Susun ulang catatan otomatis dari seluruh konsep modul"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Susun Ulang</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCompleteNotesSession()}
              disabled={xpClaimed}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                xpClaimed
                  ? "border-[#22c55e]/50 bg-[#22c55e]/15 text-[#22c55e]"
                  : "border-[var(--highlight)]/60 bg-[var(--accent-soft)] text-[var(--highlight)] hover:bg-[var(--accent-bg)] hover:text-[var(--accent-fg)]"
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>{xpClaimed ? "Selesai (+20 XP)" : "Selesai Catatan (+20 XP)"}</span>
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-3 py-1.5 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90"
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>Ekspor PDF</span>
            </button>
          </div>
        </div>

        {/* Rich Text Formatting Toolbar (B / I / U / List / Table / Inti / LaTeX) */}
        <div
          role="toolbar"
          aria-label="Toolbar Format Catatan"
          className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-3"
        >
          <button
            type="button"
            onClick={() => applyFormat("**", "**", "kata penting")}
            title="Tebal (Bold)"
            aria-label="Format Tebal"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs font-bold text-[var(--text-primary)] hover:border-[var(--highlight)]"
          >
            <Bold className="h-3.5 w-3.5" />
            <span>B</span>
          </button>

          <button
            type="button"
            onClick={() => applyFormat("*", "*", "istilah miring")}
            title="Miring (Italic)"
            aria-label="Format Miring"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs font-semibold italic text-[var(--text-primary)] hover:border-[var(--highlight)]"
          >
            <Italic className="h-3.5 w-3.5" />
            <span>I</span>
          </button>

          <button
            type="button"
            onClick={() => applyFormat("<u>", "</u>", "teks bergaris bawah")}
            title="Garis Bawah (Underline)"
            aria-label="Format Garis Bawah"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs font-semibold underline text-[var(--text-primary)] hover:border-[var(--highlight)]"
          >
            <Underline className="h-3.5 w-3.5" />
            <span>U</span>
          </button>

          <span className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />

          <button
            type="button"
            onClick={() => applyFormat("\n- ", "", "Poin penting")}
            title="Daftar Poin"
            aria-label="Sisipkan Daftar Poin"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--text-primary)]"
          >
            <List className="h-3.5 w-3.5" />
            <span>List</span>
          </button>

          <button
            type="button"
            onClick={() => applyFormat("\n1. ", "", "Langkah pertama")}
            title="Daftar Bernomor"
            aria-label="Sisipkan Daftar Bernomor"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--text-primary)]"
          >
            <ListOrdered className="h-3.5 w-3.5" />
            <span>1.2.3</span>
          </button>

          <button
            type="button"
            onClick={() =>
              applyFormat(
                "\n| Konsep | Penjelasan | Contoh |\n| --- | --- | --- |\n| ",
                " | Ringkasan singkat | Kasus nyata |\n",
                "Istilah"
              )
            }
            title="Sisipkan Tabel"
            aria-label="Sisipkan Tabel"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--text-primary)]"
          >
            <Table2 className="h-3.5 w-3.5" />
            <span>Tabel</span>
          </button>

          <button
            type="button"
            onClick={() => applyFormat("\n> **Inti:** ", "\n", "Kesimpulan utama")}
            title="Sisipkan Blok Inti"
            aria-label="Sisipkan Blok Inti"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--highlight)]/40 bg-[var(--accent-soft)] px-2.5 py-1.5 text-xs font-bold text-[var(--highlight)] hover:border-[var(--highlight)]"
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Inti:</span>
          </button>

          <button
            type="button"
            onClick={() => applyFormat("$$", "$$", "E = mc^2")}
            title="Sisipkan Rumus LaTeX"
            aria-label="Sisipkan Rumus LaTeX"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--text-primary)]"
          >
            <Sigma className="h-3.5 w-3.5" />
            <span>LaTeX</span>
          </button>

          <button
            type="button"
            onClick={() =>
              applyFormat(
                "\n```mermaid\nflowchart TD\n  A[",
                "] --> B[Proses Inti]\n  B --> C[Hasil Akhir]\n```\n",
                "Konsep Awal"
              )
            }
            title="Sisipkan Diagram Mermaid (flowchart/sequence/timeline)"
            aria-label="Sisipkan Diagram Mermaid"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--highlight)] hover:border-[var(--highlight)]"
          >
            <GitBranch className="h-3.5 w-3.5" />
            <span>Mermaid</span>
          </button>

          {onAskTutor && (
            <button
              type="button"
              onClick={() =>
                onAskTutor(
                  `Buat ringkasan 5 baris dari catatan modul "${activeModule.title}" dan sebutkan 1 jebakan ujian utamanya.`
                )
              }
              className="ml-auto inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs font-semibold text-[var(--highlight)] hover:border-[var(--highlight)]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Ringkas via Tutor AI</span>
            </button>
          )}
        </div>
      </div>

      {/* Editor & Rendered Notes Surface */}
      <div
        className={`grid gap-4 ${
          viewMode === "split" ? "grid-cols-1 lg:grid-cols-2" : "grid-cols-1"
        }`}
      >
        {(viewMode === "edit" || viewMode === "split") && (
          <div className="no-print flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4">
            <div className="mb-2 flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              <span>Editor Markdown &amp; LaTeX</span>
              <span>{content.length} karakter</span>
            </div>
            <textarea
              ref={textareaRef}
              value={content}
              onChange={(e) => handleContentChange(e.target.value)}
              onBlur={() => void persistNote(content)}
              aria-label="Editor Catatan Modul"
              rows={20}
              className="min-h-[420px] w-full flex-1 resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5 font-mono text-xs leading-relaxed text-[var(--text-primary)] focus:border-[var(--highlight)] focus:outline-none"
            />
          </div>
        )}

        {(viewMode === "preview" || viewMode === "split") && (
          <SelectionActionBar
            moduleId={activeModule.id}
            defaultNodeId={nodes[0]?.id}
            onAskTutor={onAskTutor}
            onDataUpdated={onDataUpdated}
          >
            <article className="albet-print-notes rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-7">
              <div className="mb-4 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
                <div>
                  <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--highlight)]">
                    Catatan Terstruktur · Blok Teks untuk Aksi AI
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                    Sumber: {activeModule.sourceName || activeModule.title}
                  </div>
                </div>
                <span className="no-print rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
                  {nodes.length} sub-bab
                </span>
              </div>

              <RichContent
                content={content}
                className="text-sm text-[var(--text-primary)]"
              />
            </article>
          </SelectionActionBar>
        )}

        {viewMode === "cornell" && (
          <SelectionActionBar
            moduleId={activeModule.id}
            defaultNodeId={nodes[0]?.id}
            onAskTutor={onAskTutor}
            onDataUpdated={onDataUpdated}
          >
            <article
              data-testid="cornell-notes-view"
              className="albet-print-notes rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] overflow-hidden"
            >
            {/* Cornell Header + Sembunyikan Isi Self-Test Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-5 py-3.5">
              <div>
                <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--highlight)]">
                  Cornell Notes · Metode Uji Mandiri
                </div>
                <h2 className="mt-0.5 text-base font-extrabold text-[var(--text-primary)]">
                  {activeModule.title}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => {
                  setCornellHideBody((prev) => !prev);
                  setCornellRevealedRows({});
                }}
                aria-pressed={cornellHideBody}
                className={`no-print inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                  cornellHideBody
                    ? "border-[var(--highlight)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                    : "border-[var(--border-strong)] bg-[var(--surface-bg)] text-[var(--text-primary)] hover:border-[var(--highlight)]"
                }`}
              >
                {cornellHideBody ? (
                  <>
                    <Eye className="h-3.5 w-3.5" />
                    <span>Tampilkan Semua Isi</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="h-3.5 w-3.5" />
                    <span>Sembunyikan Isi</span>
                  </>
                )}
              </button>
            </div>

            {/* Cornell 2-Column Rows: Left Cue / Question | Right Notes */}
            <div className="divide-y divide-[var(--border-subtle)]">
              <div className="hidden md:grid md:grid-cols-12 bg-[var(--surface-bg)] font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <div className="md:col-span-4 border-r border-[var(--border-subtle)] px-5 py-2">
                  Kata Kunci &amp; Pertanyaan Pemandu
                </div>
                <div className="md:col-span-8 px-5 py-2">
                  Catatan Inti &amp; Contoh Penerapan
                </div>
              </div>

              {nodes.length === 0 ? (
                <div className="p-6 text-xs text-[var(--text-secondary)]">
                  <RichContent content={content} />
                </div>
              ) : (
                nodes.map((node, idx) => {
                  const isHidden =
                    cornellHideBody && !cornellRevealedRows[node.id];
                  const rowContent = [
                    `> **Inti:** ${node.microLesson || node.summary}`,
                    node.workedExample
                      ? `\n**Contoh:** ${node.workedExample}`
                      : "",
                    node.personalNotes?.trim()
                      ? `\n- <u>Catatan Pribadi:</u> ${node.personalNotes.trim()}`
                      : "",
                  ]
                    .filter(Boolean)
                    .join("\n");

                  return (
                    <div
                      key={node.id}
                      className="grid grid-cols-1 md:grid-cols-12"
                    >
                      {/* Left Cue Column */}
                      <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-[var(--border-subtle)] bg-[var(--surface-bg)]/60 p-4 sm:p-5 space-y-2">
                        <span className="inline-flex rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--highlight)]">
                          Cue #{idx + 1} · Bobot {node.examWeight ?? node.difficulty}/5
                        </span>
                        <h3 className="text-sm font-extrabold text-[var(--text-primary)]">
                          {node.title}
                        </h3>
                        <p className="text-xs italic text-[var(--text-secondary)]">
                          &ldquo;Apa prinsip inti dan contoh nyata dari{" "}
                          {node.title}?&rdquo;
                        </p>
                      </div>

                      {/* Right Note Body Column */}
                      <div className="md:col-span-8 p-4 sm:p-5">
                        {isHidden ? (
                          <button
                            type="button"
                            onClick={() =>
                              setCornellRevealedRows((prev) => ({
                                ...prev,
                                [node.id]: true,
                              }))
                            }
                            className="flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--highlight)]/60 bg-[var(--surface-bg)] px-4 py-6 text-center transition-colors hover:bg-[var(--accent-soft)]"
                          >
                            <Eye className="h-4 w-4 text-[var(--highlight)]" />
                            <span className="text-xs font-bold text-[var(--highlight)]">
                              Isi disembunyikan untuk uji mandiri
                            </span>
                            <span className="text-[11px] text-[var(--text-muted)]">
                              Ucapkan jawabanmu dulu, lalu klik untuk membuka
                            </span>
                          </button>
                        ) : (
                          <RichContent
                            content={rowContent}
                            className="text-sm text-[var(--text-primary)]"
                          />
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Cornell Bottom Summary Box */}
            <div className="border-t-2 border-[var(--border-strong)] bg-[var(--surface-bg)] p-5 space-y-2">
              <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--highlight)]">
                Ringkasan Bawah (Cornell Summary)
              </div>
              <p className="text-xs sm:text-sm leading-relaxed text-[var(--text-primary)]">
                {activeModule.summary}
              </p>
            </div>
          </article>
          </SelectionActionBar>
        )}
      </div>

      {/* Inline Quick Check (Uji Paham Kilat tanpa pindah tab) */}
      {quickQuizzes.length > 0 && viewMode !== "edit" && (
        <section
          data-testid="notes-inline-quick-check"
          className="no-print rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-5 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--highlight)]" />
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[var(--highlight)]">
                  Uji Paham Kilat · Langsung dari Catatan
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Cek pemahamanmu tanpa pindah tab · +10 Rank XP tiap jawaban benar
                </p>
              </div>
            </div>
            <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--text-secondary)]">
              Soal {quickQuizIdx + 1}/{quickQuizzes.length}
            </span>
          </div>

          {(() => {
            const q = quickQuizzes[quickQuizIdx];
            if (!q) return null;
            const isAnswered = quickQuizPicked !== null;
            const isRight =
              isAnswered &&
              quickQuizPicked.trim().toLowerCase() ===
                q.correctAnswer.trim().toLowerCase();

            return (
              <div className="space-y-2.5">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5 text-xs font-semibold leading-relaxed text-[var(--text-primary)]">
                  <RichContent content={q.question} />
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  {(q.options ?? []).map((opt, idx) => {
                    const picked = quickQuizPicked === opt;
                    const optCorrect =
                      opt.trim().toLowerCase() ===
                      q.correctAnswer.trim().toLowerCase();
                    let cls =
                      "border-[var(--border-subtle)] bg-[var(--surface-bg)] hover:border-[var(--highlight)]";
                    if (isAnswered) {
                      if (optCorrect) {
                        cls =
                          "border-emerald-500/65 bg-emerald-500/15 text-emerald-200";
                      } else if (picked) {
                        cls = "border-rose-500/65 bg-rose-500/15 text-rose-200";
                      } else {
                        cls =
                          "border-[var(--border-subtle)] bg-[var(--surface-bg)] opacity-55";
                      }
                    }

                    return (
                      <button
                        key={`${q.id}_${idx}`}
                        type="button"
                        disabled={isAnswered}
                        onClick={() => {
                          setQuickQuizPicked(opt);
                          if (optCorrect) {
                            playCorrect(1);
                            if (!quickQuizDoneIds.has(q.id)) {
                              setQuickQuizDoneIds((prev) => new Set(prev).add(q.id));
                              awardXp(10, "Uji Paham Kilat Catatan", 1);
                            }
                          } else {
                            playWrong();
                          }
                        }}
                        className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-left text-xs transition-all ${cls}`}
                      >
                        <span className="mt-0.5 font-mono text-[10px] font-black text-[var(--highlight)]">
                          {String.fromCharCode(65 + idx)}.
                        </span>
                        <span className="leading-snug text-[var(--text-primary)]">
                          {opt}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {isAnswered && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2.5 text-xs">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div
                        className={`font-bold ${
                          isRight ? "text-emerald-400" : "text-rose-400"
                        }`}
                      >
                        {isRight
                          ? "Tepat! +10 Rank XP"
                          : `Belum tepat — Kunci: ${q.correctAnswer}`}
                      </div>
                      {q.explanation && (
                        <p className="text-[11px] text-[var(--text-secondary)]">
                          {q.explanation}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        playTick();
                        setQuickQuizIdx((i) => (i + 1) % quickQuizzes.length);
                        setQuickQuizPicked(null);
                      }}
                      className="game-btn-primary shrink-0 rounded-xl px-3 py-1.5 text-[11px] font-extrabold"
                    >
                      {quickQuizIdx + 1 < quickQuizzes.length
                        ? "Soal Berikutnya"
                        : "Ulangi Cek Kilat"}
                    </button>
                  </div>
                )}
              </div>
            );
          })()}
        </section>
      )}
    </section>
  );
}
