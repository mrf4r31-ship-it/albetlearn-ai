"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Camera,
  CheckCircle2,
  ClipboardPaste,
  Cpu,
  FileImage,
  FileText,
  FileUp,
  Layers,
  ListChecks,
  Loader2,
  Network,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type { ModuleSourceType, StudyModule } from "@/lib/db/dexie";
import {
  deleteModuleCascade,
  saveModuleOutputToDb,
} from "@/lib/db/modulePersistence";
import { DEMO_MODULE_OUTPUT } from "@/lib/ai/demoModule";
import type { ModuleOutput } from "@/lib/ai/schemas";
import type { AIProviderStatus } from "@/lib/ai/provider";
import {
  PDF_PAGE_PICKER_THRESHOLD,
  detectFileKind,
  inspectPdfFile,
  parseDocumentFile,
  parseImageFile,
  type ParsedImageDocument,
  type PdfInspection,
} from "@/lib/parsers/document";
import type { SettingsTabId } from "@/lib/modes";
import { useSettingsStore } from "@/store/useSettingsStore";

type InputTab = "file" | "paste" | "image";

type ExtractionStage = "idle" | "parsing" | "ai" | "saving" | "done" | "error";

interface UploadHubProps {
  modules: StudyModule[];
  activeModuleId: string | null;
  onSelectModule: (moduleId: string, navigateToWorkspace?: boolean) => void;
  onModulesChanged: (newlyCreatedId?: string) => Promise<void>;
  onOpenSettings: (tab?: SettingsTabId) => void;
}

function formatDateShort(ts: number): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date(ts));
  } catch {
    return "";
  }
}

export function UploadHub({
  modules,
  activeModuleId,
  onSelectModule,
  onModulesChanged,
  onOpenSettings,
}: UploadHubProps) {
  const { learningModes, extraction, cognitive } = useSettingsStore();

  const [inputTab, setInputTab] = useState<InputTab>("file");
  const [providerStatus, setProviderStatus] = useState<AIProviderStatus | null>(
    null
  );

  // Drag & Drop File state
  const [isDragging, setIsDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pdfInspection, setPdfInspection] = useState<PdfInspection | null>(null);
  const [pdfStartPage, setPdfStartPage] = useState(1);
  const [pdfEndPage, setPdfEndPage] = useState(15);

  // Paste Text state
  const [pasteTitle, setPasteTitle] = useState("");
  const [pasteText, setPasteText] = useState("");

  // Image / Camera state
  const [parsedImage, setParsedImage] = useState<ParsedImageDocument | null>(
    null
  );
  const [imageNote, setImageNote] = useState("");

  // Extraction progress state
  const [stage, setStage] = useState<ExtractionStage>("idle");
  const [progressPercent, setProgressPercent] = useState(0);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [lastCreatedModule, setLastCreatedModule] =
    useState<StudyModule | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    async function fetchProviderStatus() {
      try {
        const res = await fetch("/api/ai/ingest");
        if (!res.ok) return;
        const data = (await res.json()) as AIProviderStatus;
        if (active) setProviderStatus(data);
      } catch {
        // Offline mode: safely ignore status check
      }
    }
    void fetchProviderStatus();
    return () => {
      active = false;
    };
  }, []);

  const isBusy = stage === "parsing" || stage === "ai" || stage === "saving";

  const resetFeedback = () => {
    setErrorMessage(null);
    setErrorCode(null);
    setLastCreatedModule(null);
  };

  const handleIncomingFile = async (file: File) => {
    resetFeedback();
    const kind = detectFileKind(file);

    if (kind === "unsupported") {
      setErrorMessage(
        `Format "${file.name}" belum didukung. Gunakan PDF, DOCX, TXT, MD, atau gambar (PNG/JPG/WEBP).`
      );
      setStage("error");
      return;
    }

    if (kind === "image") {
      setInputTab("image");
      setStage("parsing");
      setProgressPercent(45);
      setStatusMessage("Mengonversi gambar catatan ke base64...");
      try {
        const imgDoc = await parseImageFile(file);
        setParsedImage(imgDoc);
        setStage("idle");
        setProgressPercent(0);
        setStatusMessage("");
      } catch (err) {
        setStage("error");
        setErrorMessage(
          err instanceof Error ? err.message : "Gagal membaca file gambar."
        );
      }
      return;
    }

    setInputTab("file");
    setSelectedFile(file);
    setPdfInspection(null);

    if (kind === "pdf") {
      setStage("parsing");
      setProgressPercent(25);
      setStatusMessage("Memeriksa jumlah halaman & daftar bab PDF...");
      try {
        const info = await inspectPdfFile(file);
        setPdfInspection(info);
        setPdfStartPage(1);
        setPdfEndPage(
          info.requiresPageSelection
            ? Math.min(info.numPages, PDF_PAGE_PICKER_THRESHOLD)
            : info.numPages
        );
        setStage("idle");
        setProgressPercent(0);
        setStatusMessage("");
      } catch (err) {
        setStage("error");
        setErrorMessage(
          err instanceof Error
            ? `Gagal membuka PDF: ${err.message}`
            : "Gagal memeriksa file PDF."
        );
      }
    }
  };

  const runAiIngest = async (payload: {
    sourceType: ModuleSourceType;
    sourceName?: string;
    textContent?: string;
    imageDataUrl?: string;
    imageMimeType?: string;
    pageRangeLabel?: string;
  }) => {
    setStage("ai");
    setProgressPercent(55);
    setStatusMessage(
      "Mengekstrak DAG konsep, flashcard FSRS, kuis diagnosis & cram H-1 via AI..."
    );

    const response = await fetch("/api/ai/ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...payload,
        settings: {
          learningModes,
          extraction,
          cognitive: {
            masteryGating: cognitive.masteryGating,
            fireEnabled: cognitive.fireEnabled,
            fireCreditWeight: cognitive.fireCreditWeight,
            bktThreshold: cognitive.bktThreshold,
            fsrsTargetRetention: cognitive.fsrsTargetRetention,
          },
        },
      }),
    });

    const json = (await response.json()) as {
      module?: ModuleOutput;
      meta?: { provider: string; modelId: string };
      error?: string;
      code?: string;
    };

    if (!response.ok || !json.module) {
      setErrorCode(json.code ?? "INGEST_FAILED");
      throw new Error(
        json.error ?? "Gagal mengekstrak materi. Periksa konfigurasi AI Anda."
      );
    }

    setStage("saving");
    setProgressPercent(88);
    setStatusMessage("Menyimpan modul ke AlbetLearnDB (IndexedDB)...");

    const saved = await saveModuleOutputToDb(json.module, {
      sourceType: payload.sourceType,
      sourceName: payload.sourceName,
      aiProvider: json.meta
        ? `${json.meta.provider}:${json.meta.modelId}`
        : "ai",
      language: extraction.language,
      depth: extraction.depth,
      rawContentLength:
        payload.textContent?.length ?? payload.imageDataUrl?.length ?? 0,
      masteryGating: cognitive.masteryGating,
    });

    await onModulesChanged(saved.id);
    setLastCreatedModule(saved);
    setStage("done");
    setProgressPercent(100);
    setStatusMessage(`Modul "${saved.title}" berhasil disimpan ke AlbetLearnDB.`);
  };

  const handleExtractFile = async () => {
    if (!selectedFile || isBusy) return;
    resetFeedback();

    try {
      setStage("parsing");
      setProgressPercent(15);
      setStatusMessage(`Membaca ${selectedFile.name} secara lokal di browser...`);

      const pdfRange =
        pdfInspection
          ? {
              startPage: Math.max(1, Math.min(pdfInspection.numPages, pdfStartPage)),
              endPage: Math.max(
                Math.max(1, pdfStartPage),
                Math.min(pdfInspection.numPages, pdfEndPage)
              ),
            }
          : undefined;

      const parsed = await parseDocumentFile(selectedFile, pdfRange, (pct) => {
        setProgressPercent(Math.min(45, Math.round(pct * 0.45)));
      });

      if (parsed.kind === "image") {
        await runAiIngest({
          sourceType: "image",
          sourceName: parsed.fileName,
          imageDataUrl: parsed.base64DataUrl,
          imageMimeType: parsed.mimeType,
        });
      } else {
        await runAiIngest({
          sourceType: parsed.sourceType,
          sourceName: parsed.fileName,
          textContent: parsed.text,
          pageRangeLabel: parsed.pageRangeLabel,
        });
      }
    } catch (err) {
      setStage("error");
      setErrorMessage(
        err instanceof Error ? err.message : "Terjadi kesalahan saat ekstraksi."
      );
    }
  };

  const handleExtractPaste = async () => {
    if (isBusy) return;
    resetFeedback();

    const trimmed = pasteText.trim();
    if (trimmed.length < 20) {
      setStage("error");
      setErrorMessage("Tempelkan minimal 20 karakter materi terlebih dahulu.");
      return;
    }

    try {
      await runAiIngest({
        sourceType: "text",
        sourceName: pasteTitle.trim() || "Catatan Teks Langsung",
        textContent: trimmed,
      });
    } catch (err) {
      setStage("error");
      setErrorMessage(
        err instanceof Error ? err.message : "Gagal mengekstrak teks materi."
      );
    }
  };

  const handleExtractImage = async () => {
    if (!parsedImage || isBusy) return;
    resetFeedback();

    try {
      await runAiIngest({
        sourceType: "image",
        sourceName: parsedImage.fileName,
        imageDataUrl: parsedImage.base64DataUrl,
        imageMimeType: parsedImage.mimeType,
        textContent: imageNote.trim() || undefined,
      });
    } catch (err) {
      setStage("error");
      setErrorMessage(
        err instanceof Error ? err.message : "Gagal mengekstrak gambar catatan."
      );
    }
  };

  const handleLoadDemoModule = async () => {
    if (isBusy) return;
    resetFeedback();

    try {
      setStage("saving");
      setProgressPercent(60);
      setStatusMessage("Menyiapkan Modul Demo Instan offline ke AlbetLearnDB...");

      const saved = await saveModuleOutputToDb(DEMO_MODULE_OUTPUT, {
        sourceType: "text",
        sourceName: "Modul Demo Instan (Offline)",
        aiProvider: "demo-offline",
        language: "id",
        depth: extraction.depth,
        rawContentLength: 2400,
        masteryGating: cognitive.masteryGating,
      });

      await onModulesChanged(saved.id);
      setLastCreatedModule(saved);
      setStage("done");
      setProgressPercent(100);
      setStatusMessage(
        `Modul Demo "${saved.title}" siap digunakan tanpa API key!`
      );
    } catch (err) {
      setStage("error");
      setErrorMessage(
        err instanceof Error ? err.message : "Gagal memuat modul demo."
      );
    }
  };

  const handleDeleteModule = async (moduleId: string) => {
    await deleteModuleCascade(moduleId);
    await onModulesChanged();
  };

  const activeModesCount = Object.values(learningModes).filter(Boolean).length;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
      {/* Header + Instant Demo CTA */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--accent-bg)] text-[var(--accent-fg)]">
              <FileUp className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
                  Upload Hub & Ingesti AI
                </h1>
                {providerStatus && (
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{
                        backgroundColor: providerStatus.configured
                          ? "var(--status-ok)"
                          : "var(--status-warn)",
                      }}
                    />
                    {providerStatus.provider} · {providerStatus.modelId}
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                Unggah PDF, DOCX, TXT/MD, tempel teks, atau foto catatan untuk
                dipecah otomatis menjadi DAG konsep, flashcard FSRS, kuis, dan
                ringkasan Cram H-1.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleLoadDemoModule()}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2.5 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            <span>Muat Modul Demo Instan</span>
          </button>
        </div>

        {/* Active Settings Strip */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
              <Cpu className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              <strong className="text-[var(--text-primary)] uppercase">
                {extraction.depth}
              </strong>
              · {extraction.language.toUpperCase()}
            </span>
            <span>
              Target:{" "}
              <strong className="font-mono text-[var(--text-primary)]">
                {extraction.targetNodeCount}
              </strong>{" "}
              node ·{" "}
              <strong className="font-mono text-[var(--text-primary)]">
                {learningModes.recall || learningModes.cram
                  ? extraction.targetCardCount
                  : 0}
              </strong>{" "}
              kartu ·{" "}
              <strong className="font-mono text-[var(--text-primary)]">
                {learningModes.quiz ? extraction.targetQuizCount : 0}
              </strong>{" "}
              soal
            </span>
            <span>
              Mode aktif:{" "}
              <strong className="font-mono text-[var(--text-primary)]">
                {activeModesCount}/5
              </strong>
            </span>
          </div>

          <button
            type="button"
            onClick={() => onOpenSettings("extraction")}
            className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)] hover:underline"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Ubah di Settings</span>
          </button>
        </div>
      </section>

      {/* Input Tabs + Ingestion Form */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-6">
        <div
          role="tablist"
          aria-label="Metode Input Materi"
          className="grid grid-cols-3 gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-1.5"
        >
          {(
            [
              { id: "file", label: "File Dokumen", icon: Upload },
              { id: "paste", label: "Paste Teks", icon: ClipboardPaste },
              { id: "image", label: "Foto / Kamera", icon: Camera },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = inputTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setInputTab(tab.id);
                  resetFeedback();
                }}
                className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: FILE DROPZONE */}
        {inputTab === "file" && (
          <div className="mt-5 space-y-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) void handleIncomingFile(dropped);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
                isDragging
                  ? "border-[var(--accent-bg)] bg-[var(--surface-hover)]"
                  : "border-[var(--border-strong)] bg-[var(--surface-bg)] hover:bg-[var(--surface-elevated)]"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,.txt,.md,.markdown,image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleIncomingFile(file);
                  e.target.value = "";
                }}
              />
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)]">
                <Upload className="h-5 w-5 text-[var(--text-primary)]" />
              </div>
              <p className="mt-3 text-sm font-semibold text-[var(--text-primary)]">
                Tarik & lepas file di sini, atau klik untuk memilih
              </p>
              <p className="mt-1 font-mono text-xs text-[var(--text-muted)]">
                Mendukung .PDF · .DOCX · .TXT · .MD · Foto Catatan (PNG/JPG/WEBP)
              </p>
            </div>

            {selectedFile && (
              <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] p-4 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <FileText className="h-5 w-5 shrink-0 text-[var(--text-primary)]" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {selectedFile.name}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--text-secondary)]">
                        {(selectedFile.size / 1024).toFixed(1)} KB
                        {pdfInspection ? ` · ${pdfInspection.numPages} halaman` : ""}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFile(null);
                      setPdfInspection(null);
                    }}
                    aria-label="Hapus file terpilih"
                    className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* PDF > 15 pages range / chapter picker */}
                {pdfInspection && pdfInspection.requiresPageSelection && (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                          PDF Besar ({pdfInspection.numPages} Halaman &gt;{" "}
                          {PDF_PAGE_PICKER_THRESHOLD})
                        </div>
                        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                          Pilih bab atau rentang halaman yang ingin diekstrak agar
                          hasil AI tajam dan hemat token.
                        </p>
                      </div>
                    </div>

                    {/* Chapters / Chunks chips */}
                    <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                      {pdfInspection.chapters.map((ch) => {
                        const isSelected =
                          pdfStartPage === ch.startPage &&
                          pdfEndPage === ch.endPage;
                        return (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={() => {
                              setPdfStartPage(ch.startPage);
                              setPdfEndPage(ch.endPage);
                            }}
                            className={`rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                              isSelected
                                ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                                : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            <span className="font-semibold">{ch.title}</span>{" "}
                            <span className="font-mono text-[10px] opacity-80">
                              (p.{ch.startPage}–{ch.endPage})
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Manual Start / End Page inputs */}
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <label className="block">
                        <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                          Dari Halaman
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={pdfInspection.numPages}
                          value={pdfStartPage}
                          onChange={(e) => {
                            const val = Math.max(
                              1,
                              Math.min(
                                pdfInspection.numPages,
                                Number(e.target.value) || 1
                              )
                            );
                            setPdfStartPage(val);
                            if (val > pdfEndPage) setPdfEndPage(val);
                          }}
                          className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                          Sampai Halaman
                        </span>
                        <input
                          type="number"
                          min={pdfStartPage}
                          max={pdfInspection.numPages}
                          value={pdfEndPage}
                          onChange={(e) => {
                            const val = Math.max(
                              pdfStartPage,
                              Math.min(
                                pdfInspection.numPages,
                                Number(e.target.value) || pdfStartPage
                              )
                            );
                            setPdfEndPage(val);
                          }}
                          className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                        />
                      </label>
                    </div>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleExtractFile()}
                    className="inline-flex items-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2.5 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {isBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                    <span>
                      {pdfInspection?.requiresPageSelection
                        ? `Ekstrak Halaman ${pdfStartPage}–${pdfEndPage}`
                        : "Ekstrak Dokumen dengan AI"}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: PASTE TEXT */}
        {inputTab === "paste" && (
          <div className="mt-5 space-y-3">
            <input
              type="text"
              value={pasteTitle}
              onChange={(e) => setPasteTitle(e.target.value)}
              placeholder="Label sumber opsional (mis. Catatan Kuliah Bab 4 — Termodinamika)"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-bg)] focus:outline-none"
            />
            <textarea
              rows={8}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="Tempelkan materi kuliah, ringkasan bab, transkrip video, atau catatan belajar Anda di sini (minimal 20 karakter)..."
              className="w-full resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-bg)] focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="font-mono text-xs text-[var(--text-muted)]">
                {pasteText.trim().length.toLocaleString("id-ID")} karakter
              </span>
              <div className="flex items-center gap-2">
                {pasteText.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPasteText("")}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    Bersihkan
                  </button>
                )}
                <button
                  type="button"
                  disabled={isBusy || pasteText.trim().length < 20}
                  onClick={() => void handleExtractPaste()}
                  className="inline-flex items-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2.5 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-45"
                >
                  {isBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  <span>Ekstrak Teks dengan AI</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: IMAGE / CAMERA */}
        {inputTab === "image" && (
          <div className="mt-5 space-y-4">
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleIncomingFile(file);
                e.target.value = "";
              }}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleIncomingFile(file);
                e.target.value = "";
              }}
            />

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="flex items-center justify-center gap-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-4 py-5 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-elevated)]"
              >
                <FileImage className="h-5 w-5" />
                <span>Pilih Foto / Screenshot</span>
              </button>
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="flex items-center justify-center gap-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-4 py-5 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-elevated)]"
              >
                <Camera className="h-5 w-5" />
                <span>Ambil Foto Kamera</span>
              </button>
            </div>

            {parsedImage && (
              <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={parsedImage.base64DataUrl}
                      alt={parsedImage.fileName}
                      className="h-16 w-16 shrink-0 rounded-lg border border-[var(--border-subtle)] object-cover"
                    />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                        {parsedImage.fileName}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--text-secondary)]">
                        {parsedImage.mimeType} ·{" "}
                        {(parsedImage.sizeBytes / 1024).toFixed(1)} KB (Base64 siap)
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setParsedImage(null)}
                    aria-label="Hapus foto terpilih"
                    className="rounded-lg border border-[var(--border-subtle)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <input
                  type="text"
                  value={imageNote}
                  onChange={(e) => setImageNote(e.target.value)}
                  placeholder="Konteks tambahan opsional (mis. papan tulis kuliah Fisika Dasar)"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-bg)] focus:outline-none"
                />

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleExtractImage()}
                    className="inline-flex items-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2.5 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {isBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                    <span>Ekstrak Foto Catatan</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Extraction Progress Bar */}
        {isBusy && (
          <div className="mt-5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-4">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="inline-flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{statusMessage}</span>
              </span>
              <span className="font-mono font-bold text-[var(--text-primary)]">
                {progressPercent}%
              </span>
            </div>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
              <div
                className="h-full rounded-full bg-[var(--accent-bg)] transition-all duration-300"
                style={{ width: `${Math.max(8, progressPercent)}%` }}
              />
            </div>
          </div>
        )}

        {/* Success Feedback */}
        {stage === "done" && lastCreatedModule && (
          <div className="mt-5 flex flex-col gap-3 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <CheckCircle2
                className="mt-0.5 h-5 w-5 shrink-0"
                style={{ color: "var(--status-ok)" }}
              />
              <div>
                <div className="text-sm font-bold text-[var(--text-primary)]">
                  {statusMessage}
                </div>
                <p className="mt-0.5 font-mono text-xs text-[var(--text-secondary)]">
                  {lastCreatedModule.nodeCount} node ·{" "}
                  {lastCreatedModule.flashcardCount} kartu FSRS ·{" "}
                  {lastCreatedModule.quizCount} soal kuis
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectModule(lastCreatedModule.id, true)}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-3.5 py-2 text-xs font-bold text-[var(--accent-fg)]"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>Buka Modul</span>
            </button>
          </div>
        )}

        {/* Friendly Error Banner */}
        {stage === "error" && errorMessage && (
          <div className="mt-5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <AlertCircle
                className="mt-0.5 h-5 w-5 shrink-0"
                style={{ color: "var(--status-warn)" }}
              />
              <div className="text-xs leading-relaxed text-[var(--text-primary)]">
                <div className="font-bold">Ekstraksi Belum Dapat Dilanjutkan</div>
                <p className="mt-1 text-[var(--text-secondary)]">{errorMessage}</p>
              </div>
            </div>
            {(errorCode === "API_KEY_MISSING" ||
              errorCode === "API_AUTH_ERROR" ||
              errorCode === "AI_NETWORK_ERROR") && (
              <div className="flex flex-wrap items-center gap-2 pl-7">
                <button
                  type="button"
                  onClick={() => void handleLoadDemoModule()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-3 py-1.5 text-xs font-bold text-[var(--accent-fg)]"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Muat Modul Demo Instan (Tanpa API Key)</span>
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Saved Modules List (AlbetLearnDB) */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold tracking-tight text-[var(--text-primary)]">
              Modul Tersimpan di AlbetLearnDB ({modules.length})
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Seluruh modul tersimpan lokal di browser Anda dan siap dipakai
              offline.
            </p>
          </div>
        </div>

        {modules.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface-bg)] px-4 py-8 text-center">
            <p className="text-sm font-medium text-[var(--text-secondary)]">
              Belum ada modul tersimpan.
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Unggah materi di atas atau klik &ldquo;Muat Modul Demo Instan&rdquo;
              untuk mengisi AlbetLearnDB sekarang.
            </p>
          </div>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {modules.map((mod) => {
              const isSelected = mod.id === activeModuleId;
              return (
                <div
                  key={mod.id}
                  className={`flex flex-col justify-between rounded-xl border p-4 transition-colors ${
                    isSelected
                      ? "border-[var(--accent-bg)] bg-[var(--surface-elevated)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-bg)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                          {mod.sourceType}
                        </span>
                        {mod.aiProvider && (
                          <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                            {mod.aiProvider}
                          </span>
                        )}
                        {isSelected && (
                          <span className="rounded-md bg-[var(--accent-bg)] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[var(--accent-fg)]">
                            Aktif
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteModule(mod.id)}
                        title="Hapus modul dari AlbetLearnDB"
                        aria-label={`Hapus modul ${mod.title}`}
                        className="rounded-lg p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <h3 className="mt-2.5 text-sm font-bold text-[var(--text-primary)] line-clamp-2">
                      {mod.title}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)] line-clamp-2">
                      {mod.summary}
                    </p>
                  </div>

                  <div className="mt-4 space-y-3">
                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[var(--text-secondary)]">
                      <span className="inline-flex items-center gap-1">
                        <Network className="h-3 w-3 text-[var(--text-muted)]" />
                        {mod.nodeCount} node
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Layers className="h-3 w-3 text-[var(--text-muted)]" />
                        {mod.flashcardCount} kartu
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <ListChecks className="h-3 w-3 text-[var(--text-muted)]" />
                        {mod.quizCount} soal
                      </span>
                    </div>

                    <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
                      <span className="font-mono text-[10px] text-[var(--text-muted)]">
                        {formatDateShort(mod.createdAt)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelectModule(mod.id, true)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                          isSelected
                            ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                            : "border-[var(--border-strong)] bg-[var(--surface-panel)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                        }`}
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        <span>Buka di Ruang Belajar</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
