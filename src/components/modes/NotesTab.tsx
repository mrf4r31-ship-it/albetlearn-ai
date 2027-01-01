"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Bold,
  BookOpen,
  CheckCircle2,
  Columns2,
  Download,
  Eye,
  EyeOff,
  FileDown,
  FileText,
  GitBranch,
  Italic,
  LayoutPanelLeft,
  List,
  ListOrdered,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Search,
  Sigma,
  Sparkles,
  Table2,
  Underline,
  Undo2,
  X,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type ModuleNote,
  type QuizItem,
  type StudyModule,
} from "@/lib/db/dexie";
import { updateBktMastery } from "@/lib/cognitive/bkt";
import { RichContent } from "@/components/common/RichContent";
import { SelectionActionBar } from "@/components/common/SelectionActionBar";
import { NextStepBar } from "@/components/common/NextStepBar";
import { playCorrect, playTick, playWrong } from "@/lib/audio/soundEngine";
import { useSettingsStore } from "@/store/useSettingsStore";
import { useCompanionStore } from "@/store/useCompanionStore";

interface NotesTabProps {
  activeModule: StudyModule;
  onAskTutor?: (prompt: string) => void;
  onStartQuickQuiz?: () => void;
  onDataUpdated: () => Promise<void>;
}

type NoteViewMode = "preview" | "cornell" | "split" | "edit";

interface ParsedNoteSection {
  id: string;
  heading: string;
  body: string;
  examWeight?: number;
}

function parseMarkdownSections(
  markdown: string,
  nodes: ConceptNode[]
): ParsedNoteSection[] {
  const lines = markdown.split(/\r?\n/);
  const sections: ParsedNoteSection[] = [];
  let currentHeading: string | null = null;
  let buf: string[] = [];

  const seenHeadings = new Map<string, number>();

  const flush = () => {
    if (!currentHeading) return;
    const body = buf.join("\n").trim();
    if (!body) return;
    const cleanHeadingBase = currentHeading
      .replace(/^\d+\.\s*/, "")
      .replace(/\[(?:halaman|page|slide|hal\.?)\s*\d+(?:\s*[-–]\s*\d+)?\]\s*/gi, "")
      .trim();
    if (!cleanHeadingBase) return;
    const key = cleanHeadingBase.toLowerCase();
    const seen = seenHeadings.get(key) ?? 0;
    seenHeadings.set(key, seen + 1);
    const cleanHeading = seen > 0 ? `${cleanHeadingBase} (${seen + 1})` : cleanHeadingBase;

    const matchedNode = nodes.find(
      (n) =>
        n.title.trim().toLowerCase() === cleanHeadingBase.toLowerCase() ||
        cleanHeadingBase.toLowerCase().includes(n.title.trim().toLowerCase())
    );
    sections.push({
      id: `sec_${sections.length + 1}`,
      heading: cleanHeading,
      body,
      examWeight: matchedNode
        ? (matchedNode.examWeight ?? matchedNode.difficulty)
        : undefined,
    });
  };

  for (const line of lines) {
    const h2 = line.match(/^##\s+(.+)$/);
    if (h2) {
      flush();
      currentHeading = h2[1].trim();
      buf = [];
    } else if (currentHeading) {
      buf.push(line);
    }
  }
  flush();
  return sections;
}

function sanitizeMermaidLabel(input: string): string {
  return input
    .replace(/["`[\](){}|<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 38);
}

function cleanNoteText(input: string): string {
  return input
    .replace(/\[(?:halaman|page|slide|hal\.?)\s*\d+(?:\s*[-–]\s*\d+)?\]\s*/gi, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function buildAutoStructuredNote(
  studyModule: StudyModule,
  nodes: ConceptNode[]
): string {
  const cleanTitle = cleanNoteText(studyModule.title) || studyModule.title;
  const cleanSummary = cleanNoteText(studyModule.summary) || studyModule.summary;
  const lines: string[] = [
    `# ${cleanTitle}`,
    "",
    `> **Inti:** ${cleanSummary}`,
    "",
  ];

  // Deduplicate node titles cleanly for diagram and headings
  const usedTitles = new Map<string, number>();
  const normalizedNodes = nodes.map((n, idx) => {
    const base = cleanNoteText(n.title) || `Konsep ${idx + 1}`;
    const key = base.toLowerCase();
    const count = usedTitles.get(key) ?? 0;
    usedTitles.set(key, count + 1);
    return {
      ...n,
      cleanTitle: count > 0 ? `${base} (${count + 1})` : base,
      cleanLesson: cleanNoteText(n.microLesson || n.summary) || n.summary,
      cleanExample: n.workedExample ? cleanNoteText(n.workedExample) : "",
    };
  });

  if (normalizedNodes.length >= 2) {
    const flowNodes = normalizedNodes.slice(0, 5);
    lines.push("## Alur Keterkaitan Konsep");
    lines.push("");
    lines.push("```mermaid");
    lines.push("flowchart LR");
    flowNodes.forEach((n, idx) => {
      lines.push(`  N${idx + 1}["${idx + 1}. ${sanitizeMermaidLabel(n.cleanTitle)}"]`);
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

  normalizedNodes.forEach((node, idx) => {
    lines.push(`## ${idx + 1}. ${node.cleanTitle}`);
    lines.push(`> **Inti:** ${node.cleanLesson}`);
    if (node.cleanExample) {
      lines.push("");
      lines.push(`**Contoh / Penerapan:** ${node.cleanExample}`);
    }
    if (node.personalNotes?.trim()) {
      lines.push("");
      lines.push(`- <u>Catatan Pribadi:</u> ${node.personalNotes.trim()}`);
    }
    lines.push("");
  });

  if (normalizedNodes.length > 0) {
    lines.push("## Ringkasan Matriks Konsep");
    lines.push("");
    lines.push("| No | Konsep Utama | Bobot Ujian | Penguasaan |");
    lines.push("| --- | --- | --- | --- |");
    normalizedNodes.forEach((node, idx) => {
      const weight = `${node.examWeight ?? node.difficulty}/5`;
      const mastery = `${Math.round(node.masteryScore * 100)}%`;
      lines.push(`| ${idx + 1} | ${node.cleanTitle} | ${weight} | ${mastery} |`);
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
  onStartQuickQuiz,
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
  const [searchQuery, setSearchQuery] = useState("");
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [undoSnapshot, setUndoSnapshot] = useState<string | null>(null);
  const [activeSectionFilter, setActiveSectionFilter] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const articleRef = useRef<HTMLElement>(null);
  const saveTimerRef = useRef<number | null>(null);
  const noteId = `${activeModule.id}__note`;
  const loading = loadedNoteId !== noteId;

  const activeModuleRef = useRef(activeModule);
  useEffect(() => {
    activeModuleRef.current = activeModule;
  }, [activeModule]);

  const draftContentRef = useRef(content);
  const lastSavedContentRef = useRef(content);

  const persistNote = useCallback(
    async (nextContent: string, nextXpClaimed?: boolean) => {
      setSaveState("saving");
      const now = Date.now();
      const mod = activeModuleRef.current;
      const existing = await db.moduleNotes.get(noteId);
      const record: ModuleNote = {
        id: noteId,
        moduleId: mod.id,
        title: mod.title,
        content: nextContent,
        xpClaimed:
          typeof nextXpClaimed === "boolean"
            ? nextXpClaimed
            : (existing?.xpClaimed ?? false),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await db.moduleNotes.put(record);
      lastSavedContentRef.current = nextContent;
      setSaveState("saved");
      await onDataUpdated();
    },
    [noteId, onDataUpdated]
  );

  useEffect(() => {
    let active = true;
    const mod = activeModuleRef.current;
    Promise.all([
      db.moduleNotes.get(noteId),
      db.nodes.where("moduleId").equals(mod.id).toArray(),
      db.quizzes.where("moduleId").equals(mod.id).toArray(),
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
        setUndoSnapshot(null);
        setActiveSectionFilter(null);
        setCornellHideBody(false);
        setCornellRevealedRows({});
        setConfirmRegen(false);
        setSearchQuery("");
        if (savedNote && savedNote.content.trim().length > 0) {
          setContent(savedNote.content);
          draftContentRef.current = savedNote.content;
          lastSavedContentRef.current = savedNote.content;
          setXpClaimed(Boolean(savedNote.xpClaimed));
        } else {
          const generated = buildAutoStructuredNote(mod, modNodes);
          setContent(generated);
          draftContentRef.current = generated;
          lastSavedContentRef.current = generated;
          setXpClaimed(false);
          const now = Date.now();
          await db.moduleNotes.put({
            id: noteId,
            moduleId: mod.id,
            title: mod.title,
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
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        if (draftContentRef.current !== lastSavedContentRef.current) {
          const pendingText = draftContentRef.current;
          const flushMod = activeModuleRef.current;
          void db.moduleNotes.get(noteId).then((existing) => {
            const now = Date.now();
            return db.moduleNotes.put({
              id: noteId,
              moduleId: flushMod.id,
              title: flushMod.title,
              content: pendingText,
              xpClaimed: existing?.xpClaimed ?? false,
              createdAt: existing?.createdAt ?? now,
              updatedAt: now,
            });
          });
          lastSavedContentRef.current = pendingText;
        }
      }
    };
  }, [activeModule.id, noteId]);

  const handleContentChange = (nextVal: string) => {
    setContent(nextVal);
    draftContentRef.current = nextVal;
    setSaveState("saving");
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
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
    setUndoSnapshot(content);
    setConfirmRegen(false);
    const regenerated = buildAutoStructuredNote(activeModule, nodes);
    setContent(regenerated);
    draftContentRef.current = regenerated;
    await persistNote(regenerated);
  };

  const handleUndoRegenerate = async () => {
    if (!undoSnapshot) return;
    const restored = undoSnapshot;
    setUndoSnapshot(null);
    setContent(restored);
    draftContentRef.current = restored;
    await persistNote(restored);
  };

  const handleExportMarkdown = () => {
    playTick();
    const safeName = activeModule.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60);
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeName || "catatan"}-albetlearn.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const parsedSections = useMemo(
    () => parseMarkdownSections(content, nodes),
    [content, nodes]
  );

  const searchMatchesCount = useMemo(() => {
    const q = searchQuery.trim();
    if (q.length < 2) return 0;
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return (content.match(new RegExp(escaped, "gi")) ?? []).length;
  }, [content, searchQuery]);

  const previewContent = useMemo(() => {
    if (!activeSectionFilter) return content;
    const target = parsedSections.find((s) => s.id === activeSectionFilter);
    if (!target) return content;
    return `## ${target.heading}\n\n${target.body}`;
  }, [activeSectionFilter, content, parsedSections]);

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const key = e.key.toLowerCase();
    if (key === "b") {
      e.preventDefault();
      applyFormat("**", "**", "kata penting");
    } else if (key === "i") {
      e.preventDefault();
      applyFormat("*", "*", "istilah miring");
    } else if (key === "u") {
      e.preventDefault();
      applyFormat("<u>", "</u>", "teks bergaris bawah");
    }
  };

  const handleQuickQuizAnswer = useCallback(
    async (q: QuizItem, opt: string) => {
      const optCorrect =
        opt.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();
      setQuickQuizPicked(opt);
      const now = new Date().getTime();

      if (optCorrect) {
        playCorrect(1);
        if (!quickQuizDoneIds.has(q.id)) {
          setQuickQuizDoneIds((prev) => new Set(prev).add(q.id));
          awardXp(10, "Uji Paham Kilat Catatan", 1);
        }
      } else {
        playWrong();
      }

      try {
        await db.transaction("rw", [db.quizzes, db.nodes, db.studyLogs], async () => {
          await db.quizzes.update(q.id, {
            attempts: (q.attempts ?? 0) + 1,
            correctCount: (q.correctCount ?? 0) + (optCorrect ? 1 : 0),
            misconceptionCount: (q.misconceptionCount ?? 0) + (optCorrect ? 0 : 1),
            updatedAt: now,
          });
          if (q.nodeId) {
            const node = await db.nodes.get(q.nodeId);
            if (node) {
              const nextMastery = updateBktMastery(node.masteryScore, optCorrect);
              await db.nodes.update(node.id, {
                masteryScore: nextMastery,
                hasMisconception: optCorrect ? node.hasMisconception : true,
                updatedAt: now,
              });
            }
          }
          await db.studyLogs.put({
            id: `log_note_check_${now}_${q.id}`,
            moduleId: activeModule.id,
            nodeId: q.nodeId,
            mode: "quiz",
            isCorrect: optCorrect,
            durationMs: 12_000,
            notes: "Uji Paham Kilat Catatan",
            createdAt: now,
          });
        });
        await onDataUpdated();
      } catch {
        // Non-blocking persistence error
      }
    },
    [activeModule.id, awardXp, onDataUpdated, quickQuizDoneIds]
  );

  const handleCompleteNotesSession = async () => {
    if (xpClaimed) return;
    setXpClaimed(true);
    await persistNote(content, true);
    playCorrect(2);
    awardXp(20, "Menyelesaikan Catatan Modul");
    useSettingsStore.getState().recordQuestProgress("session");
    void useCompanionStore.getState().triggerReaction(
      "note_done",
      { moduleTitle: activeModule.title },
      { force: true }
    );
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
            className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-[var(--surface-bg)]/90 p-1"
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

          {/* Action Buttons: Max 2 visible + ⋯ for secondary (.MD, PDF, Susun Ulang) */}
          <div className="relative flex flex-wrap items-center gap-2">
            <span className="font-mono text-[10px] font-medium text-[var(--text-muted)]">
              {saveState === "saving" ? "Menyimpan..." : "Tersimpan"}
            </span>

            {confirmRegen ? (
              <div className="inline-flex items-center gap-1 rounded-xl border border-amber-400/50 bg-amber-500/12 px-2 py-1 text-[11px]">
                <span className="font-semibold text-amber-200">Susun ulang?</span>
                <button
                  type="button"
                  onClick={() => void handleRegenerateNotes()}
                  className="rounded-lg bg-amber-400 px-2 py-0.5 font-bold text-[#060D1F]"
                >
                  Ya
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmRegen(false)}
                  className="rounded-lg px-1.5 py-0.5 font-semibold text-[var(--text-secondary)] hover:text-white"
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleCompleteNotesSession()}
                disabled={xpClaimed}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  xpClaimed
                    ? "border border-[var(--status-ok)]/40 bg-[var(--status-ok-soft)] text-[var(--status-ok)]"
                    : "bg-[var(--accent-bg)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{xpClaimed ? "Selesai" : "Tandai Selesai"}</span>
              </button>
            )}

            <button
              type="button"
              aria-label="Aksi catatan lainnya"
              aria-expanded={actionsMenuOpen}
              onClick={() => setActionsMenuOpen((o) => !o)}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            {actionsMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setActionsMenuOpen(false)}
                  aria-hidden="true"
                />
                <div className="absolute right-0 top-10 z-40 w-44 space-y-0.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-1.5 shadow-2xl">
                  <button
                    type="button"
                    onClick={() => {
                      setActionsMenuOpen(false);
                      handleExportPdf();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-white/[0.06]"
                  >
                    <FileDown className="h-3.5 w-3.5 text-[#38BDF8]" />
                    <span>Ekspor PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActionsMenuOpen(false);
                      handleExportMarkdown();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-white/[0.06]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Unduh Markdown (.md)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActionsMenuOpen(false);
                      setConfirmRegen(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-secondary)] hover:bg-white/[0.06] hover:text-[var(--text-primary)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Susun Ulang</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Undo banner after regenerate */}
        {undoSnapshot && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#38BDF8]/40 bg-[#132347]/65 px-3 py-2 text-xs">
            <span className="text-[var(--text-primary)]">
              Catatan baru saja disusun ulang. Ingin mengembalikan catatan sebelumnya?
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleUndoRegenerate()}
                className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] px-2.5 py-1 font-bold text-white hover:bg-[#1D4ED8]"
              >
                <Undo2 className="h-3.5 w-3.5" />
                <span>Urungkan</span>
              </button>
              <button
                type="button"
                onClick={() => setUndoSnapshot(null)}
                aria-label="Tutup banner urungkan"
                className="rounded-lg p-1 text-[var(--text-muted)] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Quick Search + Outline TOC in Read / Cornell / Split Modes */}
        {viewMode !== "edit" && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)]/70 pt-3">
            <div className="albet-no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-0.5">
              <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                <BookOpen className="h-3 w-3 text-[var(--highlight)]" />
                Sub-bab:
              </span>
              <button
                type="button"
                onClick={() => {
                  playTick();
                  setActiveSectionFilter(null);
                }}
                className={`shrink-0 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${
                  activeSectionFilter === null
                    ? "bg-[var(--accent-soft)] text-[var(--highlight)]"
                    : "bg-[var(--surface-bg)]/70 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                Semua ({parsedSections.length})
              </button>
              {parsedSections.map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => {
                    playTick();
                    setActiveSectionFilter((prev) =>
                      prev === sec.id ? null : sec.id
                    );
                  }}
                  className={`max-w-[175px] shrink-0 truncate rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${
                    activeSectionFilter === sec.id
                      ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                      : "bg-[var(--surface-bg)]/70 text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {sec.heading}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari istilah..."
                  aria-label="Cari di catatan"
                  className="w-36 sm:w-44 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] py-1 pl-8 pr-6 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label="Hapus pencarian"
                    className="absolute right-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              {searchQuery.trim().length >= 2 && (
                <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--highlight)]">
                  {searchMatchesCount} cocok
                </span>
              )}
              {onAskTutor && (
                <button
                  type="button"
                  aria-label="Ringkas catatan dengan AI"
                  title="Ringkas catatan dengan AI"
                  onClick={() =>
                    onAskTutor(
                      `Buat ringkasan 5 baris dari catatan modul "${activeModule.title}" dan sebutkan 1 jebakan ujian utamanya.`
                    )
                  }
                  className="inline-flex min-h-8 min-w-8 items-center justify-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs font-semibold text-[var(--highlight)] hover:border-[var(--highlight)]"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Ringkas AI</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Rich Text Formatting Toolbar — shown cleanly in Split/Edit modes */}
        {(viewMode === "edit" || viewMode === "split") && (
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
        )}
      </div>

      {/* Guided Next-Step after marking Catatan complete */}
      {xpClaimed && onStartQuickQuiz && (
        <NextStepBar
          testId="notes-next-step-bar"
          eyebrow="Catatan Selesai · Uji Ingatan"
          description="Jangan biarkan catatan hanya dibaca pasif — kunci langsung dengan 5 soal pemanasan cepat."
          actionLabel="Uji Cepat 5 Soal"
          estimate="~3 mnt"
          accent="emerald"
          onAction={onStartQuickQuiz}
        />
      )}

      {/* Editor & Rendered Notes Surface */}
      <div
        className={`grid gap-4 ${
          viewMode === "split" ? "grid-cols-1 lg:grid-cols-2" : "grid-cols-1"
        }`}
      >
        {(viewMode === "edit" || viewMode === "split") && (
          <div className="no-print flex min-w-0 flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4">
            <div className="mb-2 flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              <span>Editor Markdown · Ctrl+B/I/U</span>
              <span>{content.length} karakter</span>
            </div>
            <textarea
              ref={textareaRef}
              value={content}
              onChange={(e) => handleContentChange(e.target.value)}
              onKeyDown={handleEditorKeyDown}
              onBlur={() => {
                if (saveTimerRef.current) {
                  window.clearTimeout(saveTimerRef.current);
                  saveTimerRef.current = null;
                }
                if (content !== lastSavedContentRef.current) {
                  void persistNote(content);
                }
              }}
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
            <article
              ref={articleRef}
              className="albet-print-notes bento-card rpg-frame min-w-0 p-5 sm:p-7"
            >
              <div className="mb-4 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
                <div className="min-w-0">
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--highlight)]">
                    Catatan Terstruktur
                  </div>
                  <div className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                    {activeModule.sourceName || activeModule.title}
                  </div>
                </div>
                <span className="no-print shrink-0 rounded-md bg-[var(--surface-elevated)] px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--text-secondary)]">
                  {parsedSections.length || nodes.length} sub-bab
                </span>
              </div>

              <div className="max-w-[70ch]">
                <RichContent
                  content={previewContent}
                  className="text-sm leading-relaxed text-[var(--text-primary)]"
                />
              </div>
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
                  Cornell Notes · Sinkron dengan Catatan Aktif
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

            {/* Cornell 2-Column Rows: Synced to parsed Markdown sections (fallback to nodes) */}
            <div className="divide-y divide-[var(--border-subtle)]">
              <div className="hidden md:grid md:grid-cols-12 bg-[var(--surface-bg)] font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <div className="md:col-span-4 border-r border-[var(--border-subtle)] px-5 py-2">
                  Kata Kunci &amp; Pertanyaan Pemandu
                </div>
                <div className="md:col-span-8 px-5 py-2">
                  Catatan Inti &amp; Contoh Penerapan
                </div>
              </div>

              {(() => {
                const cornellRows: ParsedNoteSection[] =
                  parsedSections.length > 0
                    ? activeSectionFilter
                      ? parsedSections.filter((s) => s.id === activeSectionFilter)
                      : parsedSections
                    : nodes.map((node) => ({
                        id: node.id,
                        heading: node.title,
                        examWeight: node.examWeight ?? node.difficulty,
                        body: [
                          `> **Inti:** ${node.microLesson || node.summary}`,
                          node.workedExample
                            ? `\n**Contoh:** ${node.workedExample}`
                            : "",
                          node.personalNotes?.trim()
                            ? `\n- <u>Catatan Pribadi:</u> ${node.personalNotes.trim()}`
                            : "",
                        ]
                          .filter(Boolean)
                          .join("\n"),
                      }));

                const filteredRows =
                  searchQuery.trim().length >= 2
                    ? cornellRows.filter((r) =>
                        `${r.heading} ${r.body}`
                          .toLowerCase()
                          .includes(searchQuery.trim().toLowerCase())
                      )
                    : cornellRows;

                if (filteredRows.length === 0) {
                  return (
                    <div className="p-6 text-xs text-[var(--text-secondary)]">
                      {searchQuery.trim().length >= 2 ? (
                        <span>
                          Tidak ada bagian Cornell yang cocok dengan &ldquo;
                          {searchQuery}&rdquo;.
                        </span>
                      ) : (
                        <RichContent content={content} />
                      )}
                    </div>
                  );
                }

                return filteredRows.map((row, idx) => {
                  const isHidden =
                    cornellHideBody && !cornellRevealedRows[row.id];

                  return (
                    <div
                      key={row.id}
                      className="grid grid-cols-1 md:grid-cols-12"
                    >
                      {/* Left Cue Column */}
                      <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-[var(--border-subtle)] bg-[var(--surface-bg)]/60 p-4 sm:p-5 space-y-2">
                        <span className="inline-flex rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--highlight)]">
                          Cue #{idx + 1}
                          {row.examWeight ? ` · Bobot ${row.examWeight}/5` : ""}
                        </span>
                        <h3 className="text-sm font-extrabold text-[var(--text-primary)]">
                          {row.heading}
                        </h3>
                        <p className="text-xs italic text-[var(--text-secondary)]">
                          &ldquo;Jelaskan poin inti dan penerapan nyata dari{" "}
                          {row.heading}.&rdquo;
                        </p>
                      </div>

                      {/* Right Note Body Column */}
                      <div className="md:col-span-8 p-4 sm:p-5">
                        {isHidden ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setCornellRevealedRows((prev) => ({
                                  ...prev,
                                  [row.id]: true,
                                }))
                              }
                              className="no-print flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--highlight)]/60 bg-[var(--surface-bg)] px-4 py-6 text-center transition-colors hover:bg-[var(--accent-soft)]"
                            >
                              <Eye className="h-4 w-4 text-[var(--highlight)]" />
                              <span className="text-xs font-bold text-[var(--highlight)]">
                                Isi disembunyikan untuk uji mandiri
                              </span>
                              <span className="text-[11px] text-[var(--text-muted)]">
                                Ucapkan jawabanmu dulu, lalu klik untuk membuka
                              </span>
                            </button>
                            <div className="hidden print:block">
                              <RichContent
                                content={row.body}
                                className="text-sm text-[var(--text-primary)]"
                              />
                            </div>
                          </>
                        ) : (
                          <RichContent
                            content={row.body}
                            className="text-sm text-[var(--text-primary)]"
                          />
                        )}
                      </div>
                    </div>
                  );
                });
              })()}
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
          className="no-print rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--highlight)]" />
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[var(--highlight)]">
                  Uji Paham Kilat · Langsung dari Catatan
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Cek pemahamanmu tanpa pindah tab · +10 Rank XP tiap jawaban benar
                </p>
              </div>
            </div>
            <span className="rounded-md bg-[var(--surface-bg)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--text-secondary)]">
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
                        onClick={() => void handleQuickQuizAnswer(q, opt)}
                        className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-left text-xs transition-all ${cls}`}
                      >
                        <span className="mt-0.5 font-mono text-[10px] font-black text-[var(--highlight)]">
                          {String.fromCharCode(65 + idx)}.
                        </span>
                        <span className="min-w-0 flex-1 leading-snug text-[var(--text-primary)]">
                          <RichContent content={opt} />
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
                          ? "Tepat! +10 Rank XP · Mastery BKT diperbarui"
                          : `Belum tepat — Kunci: ${q.correctAnswer}`}
                      </div>
                      {q.explanation && (
                        <div className="text-[11px] text-[var(--text-secondary)]">
                          <RichContent content={q.explanation} />
                        </div>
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
