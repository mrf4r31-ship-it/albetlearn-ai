"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookmarkPlus,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Link2,
  Loader2,
  MessageSquare,
  Plus,
  Search,
  Upload,
  X,
} from "lucide-react";
import { db, type ConceptNode, type StudyModule } from "@/lib/db/dexie";
import { SelectionActionBar } from "@/components/common/SelectionActionBar";
import {
  ACCEPTED_UPLOAD_EXTENSIONS,
  formatSourceTextBlocks,
  parseDocumentFile,
} from "@/lib/parsers/document";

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
  const [appendOpen, setAppendOpen] = useState(false);
  const [appendMode, setAppendMode] = useState<"text" | "url">("text");
  const [appendText, setAppendText] = useState("");
  const [appendUrl, setAppendUrl] = useState("");
  const [appendBusy, setAppendBusy] = useState(false);
  const [appendNotice, setAppendNotice] = useState<string | null>(null);
  const [copiedSource, setCopiedSource] = useState(false);
  const [cleanMode, setCleanMode] = useState(true);
  const appendFileRef = useRef<HTMLInputElement>(null);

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

  const { blocks: sourceBlocks, removedBoilerplateCount } = useMemo(
    () => formatSourceTextBlocks(rawSourceText, { cleanBoilerplate: cleanMode }),
    [rawSourceText, cleanMode]
  );

  const displayedCombinedText = useMemo(
    () =>
      sourceBlocks
        .map((b) => (b.pageBadge ? `[${b.pageBadge}]\n${b.body}` : b.body))
        .join("\n\n"),
    [sourceBlocks]
  );

  const trimmedQuery = query.trim();

  const matchingParagraphIndices = useMemo(() => {
    if (!trimmedQuery) return [];
    const lower = trimmedQuery.toLowerCase();
    const hits: number[] = [];
    sourceBlocks.forEach((block, idx) => {
      if (block.body.toLowerCase().includes(lower)) hits.push(idx);
    });
    return hits;
  }, [sourceBlocks, trimmedQuery]);

  const totalOccurrences = useMemo(() => {
    if (!trimmedQuery) return 0;
    const regex = new RegExp(escapeRegExp(trimmedQuery), "gi");
    const bodiesText = sourceBlocks.map((b) => b.body).join("\n\n");
    return (bodiesText.match(regex) ?? []).length;
  }, [sourceBlocks, trimmedQuery]);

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

  const appendToModuleSourceText = async (label: string, addition: string) => {
    const clean = addition.trim();
    if (!clean) return;
    const base = activeModule.sourceText?.trim() || rawSourceText;
    const combined = `${base}\n\n--- [Tambahan: ${label}] ---\n\n${clean}`.slice(
      0,
      120_000
    );
    await db.modules.update(activeModule.id, {
      sourceText: combined,
      rawContentLength: combined.length,
      updatedAt: Date.now(),
    });
    setAppendNotice(`Materi "${label}" ditambahkan ke Dokumen Sumber.`);
    window.setTimeout(() => setAppendNotice(null), 3500);
    await onDataUpdated();
  };

  const handleAppendSubmit = async () => {
    if (appendBusy) return;
    setAppendBusy(true);
    setAppendNotice(null);
    try {
      if (appendMode === "text") {
        if (appendText.trim().length < 10) {
          setAppendNotice("Masukkan minimal 10 karakter teks.");
          return;
        }
        await appendToModuleSourceText("Catatan Tambahan", appendText);
        setAppendText("");
        setAppendOpen(false);
      } else {
        const trimmedUrl = appendUrl.trim();
        if (!/^https?:\/\//i.test(trimmedUrl)) {
          setAppendNotice("Masukkan tautan valid yang diawali https://.");
          return;
        }
        const res = await fetch("/api/ingest/url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: trimmedUrl }),
        });
        const data = (await res.json()) as {
          title?: string;
          text?: string;
          error?: string;
        };
        if (!res.ok || !data.text) {
          setAppendNotice(data.error ?? "Gagal membaca isi tautan.");
          return;
        }
        await appendToModuleSourceText(data.title || trimmedUrl, data.text);
        setAppendUrl("");
        setAppendOpen(false);
      }
    } catch {
      setAppendNotice("Gagal menambahkan materi ke sumber.");
    } finally {
      setAppendBusy(false);
    }
  };

  const handleAppendFile = async (file: File) => {
    setAppendBusy(true);
    setAppendNotice(null);
    try {
      const parsed = await parseDocumentFile(file);
      if (parsed.kind === "text") {
        await appendToModuleSourceText(parsed.fileName, parsed.text);
        setAppendOpen(false);
      } else {
        setAppendNotice(
          "File gambar/audio/scan diproses lebih optimal di tab Unggah & Modul (pilih Gabungkan ke modul ini)."
        );
      }
    } catch (err) {
      setAppendNotice(
        err instanceof Error ? err.message : "Gagal membaca file tambahan."
      );
    } finally {
      setAppendBusy(false);
    }
  };

  const handleCopyAllSource = async () => {
    try {
      await navigator.clipboard.writeText(displayedCombinedText || rawSourceText);
      setCopiedSource(true);
      window.setTimeout(() => setCopiedSource(false), 1800);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const handleSaveCleanedSourceToDb = async () => {
    if (!displayedCombinedText.trim()) return;
    await db.modules.update(activeModule.id, {
      sourceText: displayedCombinedText,
      rawContentLength: displayedCombinedText.length,
      updatedAt: Date.now(),
    });
    setAppendNotice("Header berulang & slide kosong dibersihkan permanen di AlbetLearnDB.");
    window.setTimeout(() => setAppendNotice(null), 3500);
    await onDataUpdated();
  };

  const handleDownloadSourceMd = () => {
    const safeName = (activeModule.title || "sumber-materi")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60);
    const blob = new Blob(
      [`# ${activeModule.title}\n\n${displayedCombinedText || rawSourceText}\n`],
      {
        type: "text/markdown;charset=utf-8",
      }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeName || "sumber"}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderHighlighted = (text: string) => {
    if (!trimmedQuery) return text;
    const regex = new RegExp(`(${escapeRegExp(trimmedQuery)})`, "gi");
    const parts = text.split(regex);
    return parts.map((part, idx) =>
      part.toLowerCase() === trimmedQuery.toLowerCase() ? (
        <mark
          key={idx}
          className="rounded bg-[var(--highlight-soft)] px-1 py-0.5 font-semibold text-[var(--text-primary)] ring-1 ring-[var(--focus-ring)]/60"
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
      <div className="bento-card p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen className="h-4 w-4 shrink-0 text-[var(--highlight)]" />
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-[var(--text-primary)]">
                Dokumen Sumber: {activeModule.sourceName || activeModule.title}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                {sourceBlocks.length} bagian · {displayedCombinedText.length.toLocaleString("id-ID")} kar
                {removedBoilerplateCount > 0 && cleanMode
                  ? ` · ${removedBoilerplateCount} header berulang dirapikan`
                  : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={appendFileRef}
              type="file"
              accept={ACCEPTED_UPLOAD_EXTENSIONS}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleAppendFile(file);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              data-testid="source-append-toggle"
              onClick={() => setAppendOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-bg)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--highlight)]"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--highlight)]" />
              <span>Tambah Sumber</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyAllSource()}
              aria-label="Salin teks sumber"
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-1.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {copiedSource ? (
                <Check className="h-3.5 w-3.5 text-[#4ade80]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">{copiedSource ? "Tersalin" : "Salin"}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadSourceMd}
              aria-label="Unduh sumber sebagai Markdown"
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-1.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">.MD</span>
            </button>
          </div>
        </div>

        {removedBoilerplateCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-1.5 text-[11px]">
            <span className="text-[var(--text-secondary)]">
              {cleanMode
                ? `Mode Rapi aktif (${removedBoilerplateCount} header/footer slide berulang disembunyikan).`
                : "Menampilkan teks mentah asli dokumen."}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="source-clean-mode-toggle"
                onClick={() => setCleanMode((v) => !v)}
                className="font-semibold text-[var(--highlight)] hover:underline"
              >
                {cleanMode ? "Lihat Mentah" : "Mode Rapi"}
              </button>
              {cleanMode && activeModule.sourceText && (
                <button
                  type="button"
                  onClick={() => void handleSaveCleanedSourceToDb()}
                  className="rounded border border-[var(--border-strong)] bg-[var(--surface-panel)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-primary)] hover:border-[var(--highlight)]"
                >
                  Simpan Rapi
                </button>
              )}
            </div>
          </div>
        )}

        {appendNotice && (
          <div className="rounded-lg border border-[var(--highlight)]/40 bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]">
            {appendNotice}
          </div>
        )}

        {appendOpen && (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAppendMode("text")}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                    appendMode === "text"
                      ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                      : "bg-[var(--surface-panel)] text-[var(--text-secondary)]"
                  }`}
                >
                  Tempel Teks
                </button>
                <button
                  type="button"
                  onClick={() => setAppendMode("url")}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                    appendMode === "url"
                      ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                      : "bg-[var(--surface-panel)] text-[var(--text-secondary)]"
                  }`}
                >
                  <Link2 className="h-3 w-3" />
                  <span>Dari Link</span>
                </button>
                <button
                  type="button"
                  disabled={appendBusy}
                  onClick={() => appendFileRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <Upload className="h-3 w-3" />
                  <span>Dari File</span>
                </button>
              </div>
              <button
                type="button"
                aria-label="Tutup panel tambah sumber"
                onClick={() => setAppendOpen(false)}
                className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {appendMode === "text" ? (
              <textarea
                rows={3}
                value={appendText}
                onChange={(e) => setAppendText(e.target.value)}
                placeholder="Tempel bagian catatan/referensi tambahan ke dokumen sumber modul ini..."
                className="w-full resize-y rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none"
              />
            ) : (
              <input
                type="url"
                value={appendUrl}
                onChange={(e) => setAppendUrl(e.target.value)}
                placeholder="https://youtube.com/... · docs.google.com/... · wikipedia.org/... · github.com/..."
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none"
              />
            )}

            <div className="flex justify-end">
              <button
                type="button"
                disabled={appendBusy}
                onClick={() => void handleAppendSubmit()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-bg)] px-3 py-1.5 text-xs font-bold text-[var(--accent-fg)] disabled:opacity-50"
              >
                {appendBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                <span>Tambahkan ke Sumber</span>
              </button>
            </div>
          </div>
        )}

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
        <div className="bento-card space-y-3 p-4 sm:p-6">
        {sourceBlocks.map((block, idx) => {
          const isFocused = focusedParagraphIdx === idx;
          const hasHit =
            trimmedQuery.length > 0 &&
            block.body.toLowerCase().includes(trimmedQuery.toLowerCase());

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
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] font-bold text-[var(--text-muted)]">
                    §{idx + 1}
                  </span>
                  {block.pageBadge && (
                    <span className="rounded bg-[var(--surface-panel)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
                      {block.pageBadge}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={() => void handleSaveParagraphToCapture(block.body, idx)}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--text-primary)]"
                  >
                    {capturedParagraphIdx === idx ? (
                      <>
                        <Check className="h-3 w-3 text-[var(--status-ok)]" />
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
                          `Jelaskan maksud bagian sumber ini secara sederhana:\n"${block.body.slice(0, 320)}"`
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
                {renderHighlighted(block.body)}
              </p>
            </div>
          );
        })}
        </div>
      </SelectionActionBar>
    </section>
  );
}
