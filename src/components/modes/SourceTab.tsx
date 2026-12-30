"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookmarkPlus,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  Search,
  X,
} from "lucide-react";
import { db, type ConceptNode, type StudyModule } from "@/lib/db/dexie";
import { SelectionActionBar } from "@/components/common/SelectionActionBar";

interface SourceTabProps {
  activeModule: StudyModule;
  initialQuery?: string;
  onAskTutor?: (prompt: string) => void;
  onDataUpdated: () => Promise<void>;
}

function buildFallbackSourceText(
  studyModule: StudyModule,
  nodes: ConceptNode[]
): string {
  const parts: string[] = [
    `${studyModule.title.toUpperCase()}`,
    "",
    studyModule.summary,
  ];
  nodes.forEach((n, idx) => {
    parts.push(
      "",
      `${idx + 1}. ${n.title}`,
      n.microLesson || n.summary,
      n.workedExample ? `Contoh: ${n.workedExample}` : ""
    );
  });
  return parts.filter((line) => line !== undefined).join("\n");
}

function createCaptureRecord(moduleId: string, text: string) {
  const now = new Date().getTime();
  const suffix =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : String(now);
  return {
    id: `cap_${now}_${suffix}`,
    moduleId,
    text,
    tags: ["sumber"],
    createdAt: now,
    updatedAt: now,
  };
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function SourceTab({
  activeModule,
  initialQuery = "",
  onAskTutor,
  onDataUpdated,
}: SourceTabProps) {
  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [query, setQuery] = useState(initialQuery);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const [capturedParagraphIdx, setCapturedParagraphIdx] = useState<
    number | null
  >(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setQuery(initialQuery);
      setActiveMatchIdx(0);
    }, 0);
    return () => window.clearTimeout(t);
  }, [initialQuery, activeModule.id]);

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

  const rawSourceText = useMemo(() => {
    if (activeModule.sourceText && activeModule.sourceText.trim().length > 0) {
      return activeModule.sourceText;
    }
    return buildFallbackSourceText(activeModule, nodes);
  }, [activeModule, nodes]);

  const paragraphs = useMemo(
    () =>
      rawSourceText
        .replace(/\r\n/g, "\n")
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean),
    [rawSourceText]
  );

  const trimmedQuery = query.trim();

  const matchingParagraphIndices = useMemo(() => {
    if (!trimmedQuery) return [];
    const lower = trimmedQuery.toLowerCase();
    const hits: number[] = [];
    paragraphs.forEach((p, idx) => {
      if (p.toLowerCase().includes(lower)) hits.push(idx);
    });
    return hits;
  }, [paragraphs, trimmedQuery]);

  const totalOccurrences = useMemo(() => {
    if (!trimmedQuery) return 0;
    const regex = new RegExp(escapeRegExp(trimmedQuery), "gi");
    return (rawSourceText.match(regex) ?? []).length;
  }, [rawSourceText, trimmedQuery]);

  const clampedMatchIdx =
    matchingParagraphIndices.length > 0
      ? activeMatchIdx % matchingParagraphIndices.length
      : 0;
  const focusedParagraphIdx =
    matchingParagraphIndices.length > 0
      ? matchingParagraphIndices[clampedMatchIdx]
      : null;

  const paragraphRefs = useRef<Record<number, HTMLDivElement | null>>({});

  useEffect(() => {
    if (focusedParagraphIdx === null) return;
    const el = paragraphRefs.current[focusedParagraphIdx];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [focusedParagraphIdx]);

  const handleSaveParagraphToCapture = async (text: string, idx: number) => {
    await db.quickCaptures.put(createCaptureRecord(activeModule.id, text));
    setCapturedParagraphIdx(idx);
    window.setTimeout(() => setCapturedParagraphIdx(null), 1800);
    await onDataUpdated();
  };

  const renderHighlighted = (text: string) => {
    if (!trimmedQuery) return text;
    const regex = new RegExp(`(${escapeRegExp(trimmedQuery)})`, "gi");
    const parts = text.split(regex);
    return parts.map((part, idx) =>
      part.toLowerCase() === trimmedQuery.toLowerCase() ? (
        <mark
          key={idx}
          className="rounded bg-[#38bdf8]/30 px-1 py-0.5 font-semibold text-[var(--text-primary)] ring-1 ring-[#38bdf8]/60"
        >
          {part}
        </mark>
      ) : (
        <span key={idx}>{part}</span>
      )
    );
  };

  return (
    <section className="space-y-4">
      {/* Search & Verification Bar */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen className="h-4 w-4 shrink-0 text-[var(--highlight)]" />
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-[var(--text-primary)]">
                Dokumen Sumber: {activeModule.sourceName || activeModule.title}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                {activeModule.sourceText
                  ? "Teks sumber asli tersimpan lokal — cari kata kunci untuk memverifikasi catatan AI."
                  : "Menampilkan arsip teks terkompilasi modul untuk verifikasi cepat."}
              </p>
            </div>
          </div>
          <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
            {paragraphs.length} paragraf · {rawSourceText.length.toLocaleString("id-ID")} kar
          </span>
        </div>

        {/* Search Input + Match Navigator */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 w-full flex-1 sm:min-w-[220px] sm:w-auto">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              role="searchbox"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveMatchIdx(0);
              }}
              placeholder="Cari kata kunci di teks sumber (mis. LTP, FSRS, rumus)..."
              aria-label="Cari kata kunci di dokumen sumber"
              className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] py-2 pl-9 pr-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Hapus pencarian"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {trimmedQuery && (
            <div className="flex items-center gap-1.5">
              <span
                data-testid="source-match-count"
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1.5 font-mono text-[11px] font-bold text-[var(--highlight)]"
              >
                {totalOccurrences} cocok
              </span>
              <button
                type="button"
                disabled={matchingParagraphIndices.length === 0}
                onClick={() =>
                  setActiveMatchIdx((prev) =>
                    prev === 0
                      ? Math.max(0, matchingParagraphIndices.length - 1)
                      : prev - 1
                  )
                }
                aria-label="Hasil sebelumnya"
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-1.5 text-[var(--text-secondary)] hover:border-[var(--highlight)] disabled:opacity-40"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={matchingParagraphIndices.length === 0}
                onClick={() =>
                  setActiveMatchIdx((prev) => prev + 1)
                }
                aria-label="Hasil berikutnya"
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-1.5 text-[var(--text-secondary)] hover:border-[var(--highlight)] disabled:opacity-40"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Concept Quick-Search Chips */}
        {nodes.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[10px] font-bold uppercase text-[var(--text-muted)]">
              Lompat Konsep:
            </span>
            {nodes.slice(0, 6).map((node) => {
              const keyword = node.title.split(/[&(–—]/)[0].trim();
              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => {
                    setQuery(keyword);
                    setActiveMatchIdx(0);
                  }}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--highlight)] hover:text-[var(--text-primary)]"
                >
                  {keyword}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Source Document Reader (Highlight any sentence to Ask Tutor / Create Flashcard) */}
      <SelectionActionBar
        moduleId={activeModule.id}
        defaultNodeId={nodes[0]?.id}
        onAskTutor={onAskTutor}
        onDataUpdated={onDataUpdated}
      >
        <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-6">
        {paragraphs.map((para, idx) => {
          const isFocused = focusedParagraphIdx === idx;
          const hasHit =
            trimmedQuery.length > 0 &&
            para.toLowerCase().includes(trimmedQuery.toLowerCase());

          return (
            <div
              key={idx}
              ref={(el) => {
                paragraphRefs.current[idx] = el;
              }}
              className={`group rounded-xl border p-3.5 transition-colors ${
                isFocused
                  ? "border-[var(--highlight)] bg-[var(--accent-soft)]"
                  : hasHit
                    ? "border-[var(--border-strong)] bg-[var(--surface-elevated)]/70"
                    : "border-[var(--border-subtle)]/70 bg-[var(--surface-bg)]"
              }`}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-bold text-[var(--text-muted)]">
                  §{idx + 1}
                </span>
                <div className="flex items-center gap-1.5 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={() => void handleSaveParagraphToCapture(para, idx)}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--text-primary)]"
                  >
                    {capturedParagraphIdx === idx ? (
                      <>
                        <Check className="h-3 w-3 text-[#22c55e]" />
                        <span>Tersimpan</span>
                      </>
                    ) : (
                      <>
                        <BookmarkPlus className="h-3 w-3" />
                        <span>Ke Tempel</span>
                      </>
                    )}
                  </button>
                  {onAskTutor && (
                    <button
                      type="button"
                      onClick={() =>
                        onAskTutor(
                          `Jelaskan maksud bagian sumber ini secara sederhana:\n"${para.slice(0, 320)}"`
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-0.5 text-[10px] font-semibold text-[var(--highlight)] hover:border-[var(--highlight)]"
                    >
                      <MessageSquare className="h-3 w-3" />
                      <span>Tanya Tutor</span>
                    </button>
                  )}
                </div>
              </div>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-primary)]">
                {renderHighlighted(para)}
              </p>
            </div>
          );
        })}
        </div>
      </SelectionActionBar>
    </section>
  );
}
