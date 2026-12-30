"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  BookOpen,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Cloud,
  Cpu,
  FileImage,
  FileText,
  GitMerge,
  Link2,
  Loader2,
  LogIn,
  MoreHorizontal,
  Pencil,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Wrench,
  X,
} from "lucide-react";
import {
  db,
  type ModuleSourceType,
  type StudyModule,
  type SubjectDomain,
} from "@/lib/db/dexie";
import {
  appendSourceToModuleInDb,
  deleteModuleCascade,
  mergeModulesInDb,
  saveModuleOutputToDb,
  updateModuleMetadata,
  type SaveModuleOptions,
} from "@/lib/db/modulePersistence";
import {
  findDuplicateModulePairs,
  findSimilarModule,
  type SimilarModuleMatch,
} from "@/lib/db/moduleSimilarity";
import { NextStepBar } from "@/components/common/NextStepBar";
import {
  exportSingleModulePack,
  importSingleModulePack,
} from "@/lib/db/moduleShare";
import {
  DeleteModuleConfirmModal,
  EditModuleModal,
} from "@/components/common/ModuleManageModals";
import { StepSolverModal } from "@/components/common/StepSolverModal";
import {
  DEMO_MODULE_OUTPUT,
  DEMO_SOURCE_TEXT,
} from "@/lib/ai/demoModule";
import {
  SUBJECT_DOMAIN_ORDER,
  SUBJECT_PROFILES,
  getSubjectPromptInstruction,
  resolveEffectiveSubjectDomain,
} from "@/lib/ai/subjectProfiles";
import type { ModuleOutput } from "@/lib/ai/schemas";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useAuth } from "@/components/auth/AuthProvider";
import { DiagnosticTest } from "@/components/modes/DiagnosticTest";
import {
  PDF_PAGE_PICKER_THRESHOLD,
  detectFileKind,
  inspectPdfFile,
  inspectPptxFile,
  parseDocumentFile,
  parseImageFile,
  type ParsedImageDocument,
  type PdfInspection,
  type PptxInspection,
} from "@/lib/parsers/document";
import type { SettingsTabId } from "@/lib/modes";
import { useSettingsStore } from "@/store/useSettingsStore";
import { useCompanionStore } from "@/store/useCompanionStore";

type InputTab = "file" | "url" | "paste" | "image" | "topic";
type TopicLevel = "pemula" | "menengah" | "lanjutan";
type ExtractionStage = "idle" | "parsing" | "ai" | "saving" | "done" | "error";

const TOPIC_QUICK_IDEAS = [
  {
    label: "Termodinamika & Entropi",
    focus: "Hukum 0–2 Termodinamika, mesin kalor, dan contoh hitungan UTS.",
  },
  {
    label: "React Hooks & Lifecycle",
    focus: "useState, useEffect, useMemo, jebakan re-render, dan best practice.",
  },
  {
    label: "Sistem Saraf Manusia",
    focus: "Neuron, potensial aksi, sinapsis, neurotransmiter, dan sistem saraf pusat.",
  },
  {
    label: "Dasar Laporan Keuangan",
    focus: "Neraca, laba rugi, arus kas, dan cara membaca rasio keuangan inti.",
  },
] as const;

const MAX_CLOUD_FILE_BYTES = 10 * 1024 * 1024; // 10MB

interface AiStatusSummary {
  connected?: boolean;
  ready: boolean;
  modeLabel?: string;
  activeProvider?: string;
  engineLabel: string;
  provider: string;
  isGuest: boolean;
  quotaRemaining: number;
  quotaLimit: number;
}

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

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 96);
}

interface IngestApiResponsePayload {
  module?: ModuleOutput;
  meta?: {
    engineUsed: string;
    cached: boolean;
    quotaRemaining: number;
    quotaLimit: number;
    isGuest: boolean;
    truncated?: boolean;
  };
  error?: string;
}

async function parseSafeIngestResponse(
  response: Response
): Promise<IngestApiResponsePayload> {
  const rawText = await response.text();
  let parsed: IngestApiResponsePayload | null = null;
  if (rawText.trim()) {
    try {
      parsed = JSON.parse(rawText) as IngestApiResponsePayload;
    } catch {
      parsed = null;
    }
  }

  if (response.ok && parsed) {
    return parsed;
  }

  if (parsed?.error) {
    throw new Error(parsed.error);
  }

  if (
    response.status === 413 ||
    /entity too large|payload too large|body exceeded/i.test(rawText)
  ) {
    throw new Error(
      "Ukuran file atau halaman scan terlalu besar untuk batas server (4,5 MB). Coba pilih rentang halaman yang lebih sedikit atau kompres gambar terlebih dahulu."
    );
  }

  if (
    response.status === 504 ||
    response.status === 502 ||
    /timeout|gateway|function_invocation_timeout/i.test(rawText)
  ) {
    throw new Error(
      "Server membutuhkan waktu terlalu lama memproses dokumen ini (timeout). Coba pilih rentang halaman yang lebih ringkas atau ulangi sebentar lagi."
    );
  }

  if (
    response.status === 429 ||
    /rate[_\s-]?limit|too many requests|quota/i.test(rawText)
  ) {
    throw new Error(
      "Batas permintaan AI sementara tercapai. Tunggu beberapa saat lalu coba lagi."
    );
  }

  throw new Error(
    `Materi belum dapat diproses saat ini (HTTP ${response.status}). Silakan coba lagi sebentar lagi.`
  );
}

async function uploadOriginalFileInBackground(params: {
  userId: string;
  moduleId: string;
  file: File;
}) {
  if (params.file.size > MAX_CLOUD_FILE_BYTES) return;
  const supabase = createSupabaseBrowserClient();
  if (!supabase) return;

  const storagePath = `${params.userId}/${params.moduleId}/${sanitizeFilename(
    params.file.name
  )}`;

  try {
    const { error } = await supabase.storage
      .from("module-files")
      .upload(storagePath, params.file, {
        upsert: true,
        contentType: params.file.type || undefined,
      });

    if (!error) {
      await db.modules.update(params.moduleId, {
        storagePath,
        updatedAt: Date.now(),
      });
    }
  } catch {
    // Best-effort cloud archive; offline module remains fully usable
  }
}

export function UploadHub({
  modules,
  activeModuleId,
  onSelectModule,
  onModulesChanged,
  onOpenSettings,
}: UploadHubProps) {
  const { learningModes, extraction, cognitive, session } = useSettingsStore();
  const { user, openAuthModal } = useAuth();

  const [inputTab, setInputTab] = useState<InputTab>("file");
  const [selectedDomain, setSelectedDomain] = useState<SubjectDomain>("auto");
  const [aiStatus, setAiStatus] = useState<AiStatusSummary | null>(null);
  const [diagnosticModule, setDiagnosticModule] = useState<StudyModule | null>(
    null
  );

  // Drag & Drop File state
  const [isDragging, setIsDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pdfInspection, setPdfInspection] = useState<PdfInspection | null>(null);
  const [pptxInspection, setPptxInspection] = useState<PptxInspection | null>(
    null
  );
  const [pdfStartPage, setPdfStartPage] = useState(1);
  const [pdfEndPage, setPdfEndPage] = useState(15);
  const [pdfStartInput, setPdfStartInput] = useState("1");
  const [pdfEndInput, setPdfEndInput] = useState("15");
  const [ocrInfoNote, setOcrInfoNote] = useState<string | null>(null);

  // Paste Text state
  const [pasteTitle, setPasteTitle] = useState("");
  const [pasteText, setPasteText] = useState("");

  // Link URL (YouTube / Web Article) state
  const [urlInput, setUrlInput] = useState("");

  // Topic-to-Module Generator state (Belajar dari Nol tanpa upload file)
  const [topicTitle, setTopicTitle] = useState("");
  const [topicLevel, setTopicLevel] = useState<TopicLevel>("menengah");
  const [topicFocus, setTopicFocus] = useState("");

  // Step-by-Step Solver & Module Share Import state
  const [solverOpen, setSolverOpen] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const shareImportInputRef = useRef<HTMLInputElement>(null);

  // Multi-Source Target & Collapsible Opsi Lanjutan (default folded, domain = Auto)
  const [appendTargetModuleId, setAppendTargetModuleId] = useState<string>("");
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // Duplicate module detection modal & Saved module organize mode
  const [pendingDuplicate, setPendingDuplicate] = useState<{
    match: SimilarModuleMatch;
    moduleOutput: ModuleOutput;
    saveOpts: SaveModuleOptions;
    originalFile?: File | null;
    meta?: IngestApiResponsePayload["meta"];
  } | null>(null);
  const [resolvingDuplicate, setResolvingDuplicate] = useState(false);
  const [manageMode, setManageMode] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [mergingDuplicates, setMergingDuplicates] = useState(false);

  // Image / Camera state (supports up to 5 multi-page photos)
  const [selectedImageFile, setSelectedImageFile] = useState<File | null>(null);
  const [parsedImage, setParsedImage] = useState<ParsedImageDocument | null>(
    null
  );
  const [parsedImages, setParsedImages] = useState<ParsedImageDocument[]>([]);
  const [imageNote, setImageNote] = useState("");

  // Extraction progress state
  const [stage, setStage] = useState<ExtractionStage>("idle");
  const [progressPercent, setProgressPercent] = useState(0);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [truncatedNotice, setTruncatedNotice] = useState<string | null>(null);
  const [lastCreatedModule, setLastCreatedModule] =
    useState<StudyModule | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StudyModule | null>(null);
  const [deletingModule, setDeletingModule] = useState(false);
  const [editTarget, setEditTarget] = useState<StudyModule | null>(null);
  const [openMenuModId, setOpenMenuModId] = useState<string | null>(null);

  const ingestAbortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const fetchAiStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/ai/status", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as AiStatusSummary;
      setAiStatus(data);
    } catch {
      setAiStatus({
        connected: false,
        ready: true,
        modeLabel: "Smart Engine Lokal",
        activeProvider: "smart-offline",
        engineLabel: "Smart Engine Lokal Aktif",
        provider: "smart-offline",
        isGuest: !user,
        quotaRemaining: user ? 40 : 10,
        quotaLimit: user ? 40 : 10,
      });
    }
  }, [user]);

  useEffect(() => {
    let active = true;
    fetch("/api/ai/status", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<AiStatusSummary>) : null))
      .then((data) => {
        if (active && data) setAiStatus(data);
      })
      .catch(() => {
        if (active) {
          setAiStatus({
            connected: false,
            ready: true,
            modeLabel: "Smart Engine Lokal",
            activeProvider: "smart-offline",
            engineLabel: "Smart Engine Lokal Aktif",
            provider: "smart-offline",
            isGuest: !user,
            quotaRemaining: user ? 40 : 10,
            quotaLimit: user ? 40 : 10,
          });
        }
      });
    return () => {
      active = false;
    };
  }, [user]);

  const isBusy = stage === "parsing" || stage === "ai" || stage === "saving";

  const resetFeedback = () => {
    setErrorMessage(null);
    setLastCreatedModule(null);
    setOcrInfoNote(null);
  };

  const handleIncomingFile = async (file: File) => {
    resetFeedback();
    const kind = detectFileKind(file);

    if (kind === "doc_legacy") {
      setSelectedFile(null);
      setPdfInspection(null);
      setPptxInspection(null);
      setErrorMessage(
        "File Word lama (.doc) tidak dapat dibaca langsung di browser. Simpan ulang file sebagai .docx atau ekspor ke .pdf terlebih dahulu lalu unggah kembali."
      );
      setStage("error");
      return;
    }

    if (kind === "unsupported") {
      setSelectedFile(null);
      setPdfInspection(null);
      setPptxInspection(null);
      setErrorMessage(
        `Format "${file.name}" belum didukung. Gunakan PDF, DOCX, PPTX, TXT, MD, atau gambar (PNG/JPG/WEBP).`
      );
      setStage("error");
      return;
    }

    if (kind === "image") {
      setInputTab("image");
      setSelectedImageFile(file);
      setStage("parsing");
      setProgressPercent(45);
      setStatusMessage("Menyiapkan gambar catatan...");
      try {
        const imgDoc = await parseImageFile(file);
        setParsedImage(imgDoc);
        setParsedImages((prev) => [...prev, imgDoc].slice(0, 5));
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
    setPptxInspection(null);

    if (kind === "pdf") {
      setStage("parsing");
      setProgressPercent(25);
      setStatusMessage("Memeriksa jumlah halaman & daftar bab PDF...");
      try {
        const info = await inspectPdfFile(file);
        setPdfInspection(info);
        const initialEnd = info.requiresPageSelection
          ? Math.min(info.numPages, PDF_PAGE_PICKER_THRESHOLD)
          : info.numPages;
        setPdfStartPage(1);
        setPdfEndPage(initialEnd);
        setPdfStartInput("1");
        setPdfEndInput(String(initialEnd));
        setStage("idle");
        setProgressPercent(0);
        setStatusMessage("");
      } catch (err) {
        setSelectedFile(null);
        setPdfInspection(null);
        setStage("error");
        setErrorMessage(
          err instanceof Error ? err.message : "Gagal memeriksa file PDF."
        );
      }
      return;
    }

    if (kind === "pptx") {
      setStage("parsing");
      setProgressPercent(25);
      setStatusMessage("Memeriksa jumlah slide PowerPoint (.pptx)...");
      try {
        const info = await inspectPptxFile(file);
        setPptxInspection(info);
        setStage("idle");
        setProgressPercent(0);
        setStatusMessage("");
      } catch (err) {
        setSelectedFile(null);
        setPptxInspection(null);
        setStage("error");
        setErrorMessage(
          err instanceof Error ? err.message : "Gagal memeriksa file PPTX."
        );
      }
    }
  };

  const runAiIngest = async (payload: {
    sourceType: ModuleSourceType;
    sourceName?: string;
    textContent?: string;
    imageDataUrl?: string;
    imageDataUrls?: string[];
    imageMimeType?: string;
    pageRangeLabel?: string;
    isTopicGenerator?: boolean;
    ocrPageCount?: number;
    originalFile?: File | null;
  }) => {
    setStage("ai");
    setProgressPercent(55);
    setStatusMessage(
      payload.ocrPageCount
        ? `Memproses OCR Gemini Vision pada ${payload.ocrPageCount} halaman PDF scan...`
        : payload.isTopicGenerator
          ? `Merancang kurikulum, alur bertahap, flashcard & kuis untuk "${payload.sourceName || "topik Anda"}"...`
          : "Mengekstrak DAG konsep, flashcard FSRS, kuis diagnosis & cram H-1..."
    );

    const effectiveDomain = resolveEffectiveSubjectDomain(
      selectedDomain,
      payload.textContent || payload.sourceName
    );
    const subjectInstruction = getSubjectPromptInstruction(
      effectiveDomain,
      "ingest"
    );

    ingestAbortRef.current?.abort();
    const controller = new AbortController();
    ingestAbortRef.current = controller;
    setTruncatedNotice(null);

    const response = await fetch("/api/ai/ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        sourceType: payload.sourceType,
        sourceName: payload.sourceName,
        textContent: payload.textContent,
        imageDataUrl: payload.imageDataUrl,
        imageDataUrls: payload.imageDataUrls,
        imageMimeType: payload.imageMimeType,
        pageRangeLabel: payload.pageRangeLabel,
        isTopicGenerator: payload.isTopicGenerator,
        subjectDomain: effectiveDomain,
        subjectInstruction,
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
          session: {
            quizQuestionCount: session.quizQuestionCount,
            quizDifficulty: session.quizDifficulty,
            quizFocus: session.quizFocus,
          },
        },
      }),
    });

    const json = await parseSafeIngestResponse(response);

    if (!json.module) {
      throw new Error(
        json.error ?? "Materi belum dapat diproses saat ini. Silakan coba lagi."
      );
    }

    setStage("saving");
    setProgressPercent(88);
    setStatusMessage(
      appendTargetModuleId
        ? "Menggabungkan sumber baru ke modul terpilih..."
        : "Menyimpan modul ke AlbetLearnDB..."
    );

    const saveOpts: SaveModuleOptions = {
      sourceType: payload.sourceType,
      sourceName: payload.sourceName,
      sourceText: payload.textContent,
      subjectDomain: effectiveDomain,
      aiProvider: json.meta?.engineUsed || "auto-ai",
      language: extraction.language,
      depth: extraction.depth,
      rawContentLength:
        payload.textContent?.length ??
        payload.imageDataUrl?.length ??
        payload.imageDataUrls?.reduce((acc, s) => acc + s.length, 0) ??
        0,
      masteryGating: cognitive.masteryGating,
    };

    // Detect similar existing module (>= 65% Jaccard similarity) when creating a new module
    if (!appendTargetModuleId) {
      const similar = findSimilarModule(
        [json.module.title, payload.sourceName ?? ""].filter(Boolean),
        modules,
        0.65
      );
      if (similar) {
        setPendingDuplicate({
          match: similar,
          moduleOutput: json.module,
          saveOpts,
          originalFile: payload.originalFile,
          meta: json.meta,
        });
        setStage("idle");
        setProgressPercent(0);
        setStatusMessage("");
        return;
      }
    }

    await finalizeModuleSave({
      targetMergeModuleId: appendTargetModuleId || null,
      moduleOutput: json.module,
      saveOpts,
      originalFile: payload.originalFile,
      meta: json.meta,
    });
  };

  const finalizeModuleSave = async (params: {
    targetMergeModuleId: string | null;
    moduleOutput: ModuleOutput;
    saveOpts: SaveModuleOptions;
    originalFile?: File | null;
    meta?: IngestApiResponsePayload["meta"];
  }) => {
    setStage("saving");
    setProgressPercent(88);
    setStatusMessage(
      params.targetMergeModuleId
        ? "Menggabungkan sumber baru ke modul terpilih..."
        : "Menyimpan modul ke AlbetLearnDB..."
    );

    const saved = params.targetMergeModuleId
      ? await appendSourceToModuleInDb(
          params.targetMergeModuleId,
          params.moduleOutput,
          params.saveOpts
        )
      : await saveModuleOutputToDb(params.moduleOutput, params.saveOpts);

    // Archive original file in Supabase Storage (`module-files`) for logged-in users (<=10MB)
    if (
      user &&
      params.originalFile &&
      (params.saveOpts.sourceType === "pdf" ||
        params.saveOpts.sourceType === "docx" ||
        params.saveOpts.sourceType === "pptx" ||
        params.saveOpts.sourceType === "image")
    ) {
      void uploadOriginalFileInBackground({
        userId: user.id,
        moduleId: saved.id,
        file: params.originalFile,
      });
    }

    await onModulesChanged(saved.id);
    if (params.meta) {
      setAiStatus((prev) => ({
        connected: prev?.connected ?? true,
        ready: true,
        modeLabel: prev?.modeLabel ?? "AI Siap Digunakan",
        activeProvider: params.meta!.engineUsed,
        engineLabel: prev?.engineLabel ?? "AI Siap Digunakan",
        provider: params.meta!.engineUsed,
        isGuest: params.meta!.isGuest,
        quotaRemaining: params.meta!.quotaRemaining,
        quotaLimit: params.meta!.quotaLimit,
      }));
    } else {
      void fetchAiStatus();
    }

    setLastCreatedModule(saved);
    setStage("done");
    setProgressPercent(100);
    if ((params.meta as { truncated?: boolean } | undefined)?.truncated) {
      setTruncatedNotice(
        "Dokumen melebihi 36.000 karakter sehingga dipadatkan otomatis. Gunakan pemilih rentang halaman atau gabungkan bab berikutnya ke modul ini agar semua detail ikut terproses."
      );
    }
    void useCompanionStore.getState().triggerReaction(
      "upload_done",
      { moduleTitle: saved.title },
      { force: true }
    );
    setStatusMessage(
      params.targetMergeModuleId
        ? `Sumber baru berhasil digabungkan ke modul "${saved.title}".`
        : params.meta?.cached
          ? `Modul "${saved.title}" dimuat instan dari cache & disimpan ke AlbetLearnDB.`
          : `Modul "${saved.title}" berhasil diproses & disimpan ke AlbetLearnDB.`
    );
  };

  const handleResolveDuplicate = async (choice: "merge" | "new" | "cancel") => {
    if (!pendingDuplicate || resolvingDuplicate) return;
    if (choice === "cancel") {
      setPendingDuplicate(null);
      return;
    }
    setResolvingDuplicate(true);
    const snapshot = pendingDuplicate;
    setPendingDuplicate(null);
    try {
      await finalizeModuleSave({
        targetMergeModuleId: choice === "merge" ? snapshot.match.module.id : null,
        moduleOutput: snapshot.moduleOutput,
        saveOpts: snapshot.saveOpts,
        originalFile: snapshot.originalFile,
        meta: snapshot.meta,
      });
    } catch (err) {
      setStage("error");
      setErrorMessage(
        err instanceof Error ? err.message : "Gagal menyimpan modul."
      );
    } finally {
      setResolvingDuplicate(false);
    }
  };

  const handleMergeDuplicatePairs = async () => {
    const pairs = findDuplicateModulePairs(modules, 0.65);
    if (pairs.length === 0 || mergingDuplicates) return;
    setMergingDuplicates(true);
    try {
      for (const pair of pairs) {
        await mergeModulesInDb(pair.primary.id, pair.duplicate.id);
      }
      await onModulesChanged();
      setShareFeedback(
        `${pairs.length} pasangan modul duplikat berhasil digabungkan dengan rapi.`
      );
      window.setTimeout(() => setShareFeedback(null), 4000);
    } finally {
      setMergingDuplicates(false);
    }
  };

  const handleToggleArchiveModule = async (mod: StudyModule) => {
    await updateModuleMetadata(mod.id, { archived: !mod.archived });
    await onModulesChanged();
  };

  const handleExtractFile = async () => {
    if (!selectedFile || isBusy) return;
    resetFeedback();

    try {
      setStage("parsing");
      setProgressPercent(15);
      setStatusMessage(`Membaca ${selectedFile.name} secara lokal di browser...`);

      const pdfRange = pdfInspection
        ? {
            startPage: Math.max(1, Math.min(pdfInspection.numPages, pdfStartPage)),
            endPage: Math.max(
              Math.max(1, pdfStartPage),
              Math.min(pdfInspection.numPages, pdfEndPage)
            ),
          }
        : undefined;

      const parsed = await parseDocumentFile(
        selectedFile,
        pdfRange,
        (pct, detail) => {
          setProgressPercent(Math.min(48, Math.round(pct * 0.48)));
          if (detail) setStatusMessage(detail);
        }
      );

      if (parsed.kind === "image") {
        await runAiIngest({
          sourceType: "image",
          sourceName: parsed.fileName,
          imageDataUrl: parsed.base64DataUrl,
          imageMimeType: parsed.mimeType,
          originalFile: selectedFile,
        });
      } else if (parsed.kind === "pdf_scan") {
        const sizeKb = Math.round(parsed.totalBase64Bytes / 1024);
        const capHint =
          parsed.ocrPageCount < parsed.totalSelectedPages
            ? ` (dibatasi ${parsed.ocrPageCount} dari ${parsed.totalSelectedPages} halaman agar aman di bawah 3 MB)`
            : "";
        setOcrInfoNote(
          `Mode OCR PDF Scan aktif: ${parsed.ocrPageCount} halaman dikompres ke JPEG (${sizeKb} KB)${capHint}.`
        );
        await runAiIngest({
          sourceType: "pdf",
          sourceName: parsed.fileName,
          textContent: parsed.extractedTextHint,
          imageDataUrls: parsed.imageDataUrls,
          imageMimeType: parsed.mimeType,
          pageRangeLabel: parsed.pageRangeLabel,
          ocrPageCount: parsed.ocrPageCount,
          originalFile: selectedFile,
        });
      } else {
        if (parsed.diagramImageDataUrls && parsed.diagramImageDataUrls.length > 0) {
          setOcrInfoNote(
            `PDF campuran: ${parsed.diagramImageDataUrls.length} halaman bergambar/diagram terdeteksi & ikut dianalisis Vision AI bersama teks.`
          );
        }
        await runAiIngest({
          sourceType: parsed.sourceType,
          sourceName: parsed.fileName,
          textContent: parsed.text,
          imageDataUrls: parsed.diagramImageDataUrls,
          imageMimeType: parsed.diagramImageDataUrls ? "image/jpeg" : undefined,
          pageRangeLabel: parsed.pageRangeLabel,
          originalFile: selectedFile,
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
        err instanceof Error ? err.message : "Gagal memproses teks materi."
      );
    }
  };

  const handleGenerateFromTopic = async () => {
    if (isBusy) return;
    resetFeedback();

    const cleanTopic = topicTitle.trim();
    if (cleanTopic.length < 3) {
      setStage("error");
      setErrorMessage(
        "Masukkan nama topik yang ingin dipelajari (minimal 3 karakter)."
      );
      return;
    }

    const levelDescription =
      topicLevel === "pemula"
        ? "Pemula dari nol — mulai dari intuisi paling dasar, definisi sederhana, analogi sehari-hari, dan contoh bertahap."
        : topicLevel === "lanjutan"
          ? "Lanjutan / HOTS — bahas mekanisme mendalam, analisis kasus kompleks, edge-case, dan soal penalaran tingkat tinggi."
          : "Menengah / Siap Ujian — seimbangkan fondasi konsep, rumus/penerapan inti, dan jebakan soal yang paling sering muncul di ujian.";

    const structuredBrief = [
      `TOPIK PEMBELAJARAN: ${cleanTopic}`,
      `LEVEL TARGET: ${levelDescription}`,
      topicFocus.trim()
        ? `FOKUS / SILABUS / TUJUAN PENGGUNA: ${topicFocus.trim()}`
        : "FOKUS: Susun kurikulum inti paling esensial, urut dari prasyarat fondasi sampai konsep terapan dan soal latihan ujian.",
      "",
      "Susun modul belajar lengkap berisi peta prasyarat konsep (DAG), penjelasan inti + contoh nyata tiap konsep, kartu Flashcard FSRS atomik, soal Kuis diagnosis beserta pembahasan, lembar cram H-1, dan jembatan keledai (mnemonik).",
    ].join("\n");

    try {
      await runAiIngest({
        sourceType: "text",
        sourceName: cleanTopic,
        textContent: structuredBrief,
        isTopicGenerator: true,
      });
    } catch (err) {
      setStage("error");
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Gagal membuat modul dari topik ini."
      );
    }
  };

  const handleExtractUrl = async () => {
    if (isBusy) return;
    resetFeedback();

    const trimmed = urlInput.trim();
    if (!/^https?:\/\//i.test(trimmed)) {
      setStage("error");
      setErrorMessage(
        "Masukkan tautan lengkap yang diawali https:// (YouTube atau artikel web)."
      );
      return;
    }

    try {
      setStage("parsing");
      setProgressPercent(25);
      setStatusMessage(
        "Mengambil transkrip YouTube / teks artikel dari tautan..."
      );

      const urlRes = await fetch("/api/ingest/url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: trimmed }),
      });

      const urlData = (await urlRes.json()) as {
        kind?: "youtube" | "article";
        title?: string;
        text?: string;
        error?: string;
      };

      if (!urlRes.ok || !urlData.text) {
        throw new Error(
          urlData.error ??
            "Gagal membaca isi tautan. Pastikan halaman bersifat publik."
        );
      }

      setOcrInfoNote(
        urlData.kind === "youtube"
          ? `Transkrip YouTube berhasil diambil (${urlData.text.length.toLocaleString("id-ID")} karakter).`
          : `Teks artikel web berhasil diambil (${urlData.text.length.toLocaleString("id-ID")} karakter).`
      );

      await runAiIngest({
        sourceType: "text",
        sourceName: urlData.title || trimmed,
        textContent: urlData.text,
      });
    } catch (err) {
      setStage("error");
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Gagal mengekstrak materi dari tautan."
      );
    }
  };

  const handleShareModulePack = async (mod: StudyModule) => {
    try {
      const { filename } = await exportSingleModulePack(mod.id);
      setShareFeedback(
        `Paket modul "${filename}" diunduh — kirim file ini ke teman untuk langsung diimpor!`
      );
      window.setTimeout(() => setShareFeedback(null), 4500);
    } catch (err) {
      setShareFeedback(
        err instanceof Error ? err.message : "Gagal mengekspor modul bagikan."
      );
    }
  };

  const handleImportSharedPack = async (file: File) => {
    try {
      const raw = await file.text();
      const imported = await importSingleModulePack(raw, cognitive.masteryGating);
      await onModulesChanged(imported.id);
      setShareFeedback(
        `Modul "${imported.title}" (${imported.nodeCount} konsep, ${imported.flashcardCount} kartu) berhasil diimpor!`
      );
      window.setTimeout(() => setShareFeedback(null), 4500);
    } catch (err) {
      setShareFeedback(
        err instanceof Error ? err.message : "Gagal mengimpor file modul."
      );
    }
  };

  const handleExtractImage = async () => {
    const activeImages =
      parsedImages.length > 0 ? parsedImages : parsedImage ? [parsedImage] : [];
    if (activeImages.length === 0 || isBusy) return;
    resetFeedback();

    try {
      const isMulti = activeImages.length > 1;
      await runAiIngest({
        sourceType: "image",
        sourceName: isMulti
          ? `${activeImages[0].fileName} (+${activeImages.length - 1} foto)`
          : activeImages[0].fileName,
        imageDataUrl: isMulti ? undefined : activeImages[0].base64DataUrl,
        imageDataUrls: isMulti
          ? activeImages.map((img) => img.base64DataUrl)
          : undefined,
        imageMimeType: activeImages[0].mimeType,
        textContent: imageNote.trim() || undefined,
        originalFile: selectedImageFile,
      });
    } catch (err) {
      setStage("error");
      setErrorMessage(
        err instanceof Error ? err.message : "Gagal memproses gambar catatan."
      );
    }
  };

  const handleLoadDemoModule = async () => {
    if (isBusy) return;
    resetFeedback();

    try {
      setStage("saving");
      setProgressPercent(60);
      setStatusMessage("Menyiapkan Modul Demo Instan ke AlbetLearnDB...");

      const saved = await saveModuleOutputToDb(DEMO_MODULE_OUTPUT, {
        sourceType: "text",
        sourceName: "Modul Demo Instan",
        sourceText: DEMO_SOURCE_TEXT,
        subjectDomain: selectedDomain === "auto" ? "conceptual" : selectedDomain,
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
      setStatusMessage(`Modul Demo "${saved.title}" siap digunakan!`);
    } catch (err) {
      setStage("error");
      setErrorMessage(
        err instanceof Error ? err.message : "Gagal memuat modul demo."
      );
    }
  };

  const handleConfirmDeleteModule = async (moduleId: string) => {
    setDeletingModule(true);
    try {
      await deleteModuleCascade(moduleId);
      setDeleteTarget(null);
      await onModulesChanged();
    } finally {
      setDeletingModule(false);
    }
  };

  const handleSaveEditModule = async (
    moduleId: string,
    patch: { title: string; folder: string; pinned: boolean; examDate?: string }
  ) => {
    await updateModuleMetadata(moduleId, patch);
    setEditTarget(null);
    await onModulesChanged();
  };

  const existingFolders = Array.from(
    new Set(modules.map((m) => m.folder?.trim()).filter(Boolean) as string[])
  ).sort((a, b) => a.localeCompare(b));

  const activeModesCount = Object.values(learningModes).filter(Boolean).length;
  const activeModulesList = modules.filter((m) => !m.archived);
  const archivedModulesList = modules.filter((m) => Boolean(m.archived));
  const displayedModules = showArchived ? archivedModulesList : activeModulesList;
  const duplicatePairs = findDuplicateModulePairs(activeModulesList, 0.65);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 px-4 py-5 sm:px-8 sm:py-6">
      {/* Clean Header + 2 Secondary Buttons (Muat Demo, Bedah Soal) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
              Unggah Materi
            </h1>
            {aiStatus && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)]">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: "var(--status-ok)" }}
                />
                <span>
                  {aiStatus.quotaRemaining}/{aiStatus.quotaLimit} kuota
                </span>
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-[var(--text-secondary)] line-clamp-1">
            Ubah PDF, slide PPTX, link YouTube, teks, foto catatan — atau cukup ketik topik untuk dibuatkan modul belajar otomatis.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleLoadDemoModule()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[#38BDF8] disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#38BDF8]" />
            <span>Muat Demo</span>
          </button>
          <button
            type="button"
            data-testid="open-step-solver-btn"
            onClick={() => setSolverOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <Wrench className="h-3.5 w-3.5 text-[#38BDF8]" />
            <span>Bedah Soal</span>
          </button>
        </div>
      </div>

      {!user && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-4 py-2.5 text-xs text-[var(--text-secondary)]">
          <span>Login Google untuk kuota AI 40/hari dan sinkronisasi otomatis.</span>
          <button
            type="button"
            onClick={() => openAuthModal("login")}
            className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#38BDF8] hover:underline"
          >
            <LogIn className="h-3.5 w-3.5" />
            <span>Masuk</span>
          </button>
        </div>
      )}

      {/* Inline Diagnostic Test when chosen after module creation */}
      {diagnosticModule && (
        <DiagnosticTest
          studyModule={diagnosticModule}
          onComplete={async () => {
            const modId = diagnosticModule.id;
            setDiagnosticModule(null);
            await onModulesChanged(modId);
            onSelectModule(modId, true);
          }}
          onSkip={() => {
            const modId = diagnosticModule.id;
            setDiagnosticModule(null);
            onSelectModule(modId, true);
          }}
        />
      )}

      {/* Input Tabs (File | Link | Teks | Foto | Topik AI) + Roomy Dropzone + Folded Opsi Lanjutan */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-6">
        <div
          role="tablist"
          aria-label="Metode Input Materi"
          className="inline-grid w-full grid-cols-5 gap-1 rounded-xl bg-[var(--surface-bg)] p-1 sm:w-auto"
        >
          {(
            [
              { id: "file", label: "File", icon: Upload },
              { id: "url", label: "Link", icon: Link2 },
              { id: "paste", label: "Teks", icon: ClipboardPaste },
              { id: "image", label: "Foto", icon: Camera },
              { id: "topic", label: "Topik AI", icon: Sparkles },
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
                data-testid={`upload-tab-${tab.id}`}
                onClick={() => {
                  setInputTab(tab.id);
                  resetFeedback();
                }}
                className={`flex items-center justify-center gap-1 rounded-lg px-2.5 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-semibold transition-colors ${
                  active
                    ? "bg-[#2563EB] text-white"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 5: TOPIK AI (BELAJAR DARI NOL TANPA UPLOAD FILE) */}
        {inputTab === "topic" && (
          <div data-testid="topic-generator-panel" className="mt-5 space-y-4">
            <div className="rounded-xl border border-[#38BDF8]/35 bg-[#2563EB]/10 p-3.5 text-xs text-[var(--text-secondary)]">
              <strong className="text-[#38BDF8]">
                Belajar dari Nol Tanpa File:
              </strong>{" "}
              Cukup ketik topik atau bab yang ingin kamu kuasai — AI langsung
              menyusun Alur Belajar Bertahap, Peta Konsep, Catatan, Flashcard
              FSRS, Kuis, &amp; Mode H-1.
            </div>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="topic-title-input"
                  className="text-xs font-bold text-[var(--text-primary)]"
                >
                  Topik / Bab yang Ingin Dipelajari *
                </label>
                <input
                  id="topic-title-input"
                  data-testid="topic-title-input"
                  type="text"
                  value={topicTitle}
                  onChange={(e) => setTopicTitle(e.target.value)}
                  placeholder="Contoh: Integral Parsial & Substitusi, SQL Joins & Indexing, Perang Diponegoro..."
                  className="mt-1.5 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[#38BDF8] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-bold text-[var(--text-primary)]">
                  Target Level Pemahaman
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      {
                        id: "pemula" as const,
                        label: "Pemula",
                        hint: "Dari nol & analogi",
                      },
                      {
                        id: "menengah" as const,
                        label: "Siap Ujian",
                        hint: "Inti & contoh soal",
                      },
                      {
                        id: "lanjutan" as const,
                        label: "Lanjutan",
                        hint: "HOTS & studi kasus",
                      },
                    ] as const
                  ).map((lvl) => {
                    const active = topicLevel === lvl.id;
                    return (
                      <button
                        key={lvl.id}
                        type="button"
                        onClick={() => setTopicLevel(lvl.id)}
                        className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                          active
                            ? "border-[#38BDF8] bg-[#2563EB]/20 text-[var(--text-primary)]"
                            : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                        }`}
                      >
                        <div className="text-xs font-bold">{lvl.label}</div>
                        <div className="text-[10px] opacity-80">{lvl.hint}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label
                  htmlFor="topic-focus-input"
                  className="text-xs font-bold text-[var(--text-primary)]"
                >
                  Fokus / Silabus / Tujuan (Opsional)
                </label>
                <textarea
                  id="topic-focus-input"
                  rows={2}
                  value={topicFocus}
                  onChange={(e) => setTopicFocus(e.target.value)}
                  placeholder="Contoh: Fokus untuk UTS besok, sertakan rumus utama, contoh hitungan, dan jebakan soal."
                  className="mt-1.5 w-full resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[#38BDF8] focus:outline-none"
                />
              </div>

              {/* Quick Topic Inspiration Chips */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                  Ide cepat:
                </span>
                {TOPIC_QUICK_IDEAS.map((idea) => (
                  <button
                    key={idea.label}
                    type="button"
                    onClick={() => {
                      setTopicTitle(idea.label);
                      setTopicFocus(idea.focus);
                    }}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] transition-colors hover:border-[#38BDF8]/60 hover:text-[var(--text-primary)]"
                  >
                    {idea.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              data-testid="topic-generate-submit-btn"
              disabled={isBusy || topicTitle.trim().length < 3}
              onClick={() => void handleGenerateFromTopic()}
              className="game-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-black disabled:opacity-40"
            >
              {isBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              <span>Buat Modul Belajar Lengkap dengan AI</span>
            </button>
          </div>
        )}

        {/* TAB 2: LINK YOUTUBE / ARTIKEL WEB */}
        {inputTab === "url" && (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl border border-[var(--highlight)]/35 bg-[var(--accent-soft)] p-3.5 text-xs text-[var(--text-secondary)]">
              <strong className="text-[var(--highlight)]">
                YouTube &amp; Artikel Web Otomatis:
              </strong>{" "}
              Tempel tautan video YouTube (bersubtitle) atau artikel blog/Wikipedia.
              AlbetLearn menarik transkrip/teksnya otomatis lalu memecahnya jadi
              Catatan, Flashcard, dan Kuis.
            </div>

            <div>
              <label
                htmlFor="url-ingest-input"
                className="text-xs font-bold text-[var(--text-primary)]"
              >
                Tautan YouTube atau Artikel Web
              </label>
              <input
                id="url-ingest-input"
                data-testid="url-ingest-input"
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... atau https://id.wikipedia.org/wiki/..."
                className="mt-1.5 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none"
              />
            </div>

            <button
              type="button"
              data-testid="url-ingest-submit-btn"
              disabled={isBusy || !urlInput.trim()}
              onClick={() => void handleExtractUrl()}
              className="game-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs font-black disabled:opacity-40"
            >
              {isBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Link2 className="h-4 w-4" />
              )}
              <span>Ambil &amp; Ekstrak Materi dari Tautan</span>
            </button>
          </div>
        )}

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
                accept=".pdf,.docx,.pptx,.txt,.md,.markdown,image/*"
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
                Tarik &amp; lepas file di sini, atau klik untuk memilih
              </p>
              <p className="mt-1 font-mono text-xs text-[var(--text-muted)]">
                Mendukung .PDF (teks &amp; scan OCR) · .DOCX · .PPTX · .TXT · .MD · Foto Catatan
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
                        {pdfInspection
                          ? ` · ${pdfInspection.numPages} halaman`
                          : pptxInspection
                            ? ` · ${pptxInspection.slideCount} slide terbaca`
                            : ""}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFile(null);
                      setPdfInspection(null);
                      setPptxInspection(null);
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
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                        PDF Besar ({pdfInspection.numPages} Halaman &gt;{" "}
                        {PDF_PAGE_PICKER_THRESHOLD})
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        Pilih bab atau rentang halaman yang ingin diekstrak agar
                        hasil materi lebih fokus dan tajam.
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                      <button
                        type="button"
                        onClick={() => {
                          setPdfStartPage(1);
                          setPdfEndPage(pdfInspection.numPages);
                          setPdfStartInput("1");
                          setPdfEndInput(String(pdfInspection.numPages));
                        }}
                        className={`rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${
                          pdfStartPage === 1 &&
                          pdfEndPage === pdfInspection.numPages
                            ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                            : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <span className="font-semibold">Semua Halaman</span>{" "}
                        <span className="font-mono text-[10px] opacity-80">
                          (p.1–{pdfInspection.numPages})
                        </span>
                      </button>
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
                              setPdfStartInput(String(ch.startPage));
                              setPdfEndInput(String(ch.endPage));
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

                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <label className="block">
                        <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                          Dari Halaman
                        </span>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={pdfInspection.numPages}
                          value={pdfStartInput}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setPdfStartInput(raw);
                            const parsed = Number.parseInt(raw, 10);
                            if (Number.isFinite(parsed) && parsed >= 1) {
                              const clamped = Math.min(
                                pdfInspection.numPages,
                                parsed
                              );
                              setPdfStartPage(clamped);
                              if (clamped > pdfEndPage) {
                                setPdfEndPage(clamped);
                                setPdfEndInput(String(clamped));
                              }
                            }
                          }}
                          onBlur={() => {
                            const parsed = Number.parseInt(pdfStartInput, 10);
                            const safeStart = Math.max(
                              1,
                              Math.min(
                                pdfInspection.numPages,
                                Number.isFinite(parsed) ? parsed : 1
                              )
                            );
                            setPdfStartPage(safeStart);
                            setPdfStartInput(String(safeStart));
                            if (safeStart > pdfEndPage) {
                              setPdfEndPage(safeStart);
                              setPdfEndInput(String(safeStart));
                            }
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
                          inputMode="numeric"
                          min={pdfStartPage}
                          max={pdfInspection.numPages}
                          value={pdfEndInput}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setPdfEndInput(raw);
                            const parsed = Number.parseInt(raw, 10);
                            if (
                              Number.isFinite(parsed) &&
                              parsed >= pdfStartPage
                            ) {
                              setPdfEndPage(
                                Math.min(pdfInspection.numPages, parsed)
                              );
                            }
                          }}
                          onBlur={() => {
                            const parsed = Number.parseInt(pdfEndInput, 10);
                            const safeEnd = Math.max(
                              pdfStartPage,
                              Math.min(
                                pdfInspection.numPages,
                                Number.isFinite(parsed)
                                  ? parsed
                                  : pdfInspection.numPages
                              )
                            );
                            setPdfEndPage(safeEnd);
                            setPdfEndInput(String(safeEnd));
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
              multiple
              className="hidden"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []).slice(0, 5);
                void (async () => {
                  for (const file of files) {
                    await handleIncomingFile(file);
                  }
                })();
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
                <span>Pilih 1–5 Foto / Papan Tulis</span>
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

            {(parsedImages.length > 0 || parsedImage) && (
              <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    {(parsedImages.length > 0 ? parsedImages : parsedImage ? [parsedImage] : []).length} Foto Siap Ekstrak (maks 5 halaman)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setParsedImage(null);
                      setParsedImages([]);
                      setSelectedImageFile(null);
                    }}
                    aria-label="Hapus semua foto terpilih"
                    className="rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    Bersihkan
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {(parsedImages.length > 0 ? parsedImages : parsedImage ? [parsedImage] : []).map((img, idx) => (
                    <div
                      key={`${img.fileName}_${idx}`}
                      className="relative overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-1.5"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={img.base64DataUrl}
                        alt={img.fileName}
                        className="h-20 w-full rounded object-cover"
                      />
                      <div className="mt-1 truncate text-[10px] font-medium text-[var(--text-secondary)]">
                        Hal. {idx + 1} · {(img.sizeBytes / 1024).toFixed(0)} KB
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setParsedImages((prev) => {
                            const next = prev.filter((_, i) => i !== idx);
                            if (next.length === 0) {
                              setParsedImage(null);
                              setSelectedImageFile(null);
                            } else {
                              setParsedImage(next[0]);
                            }
                            return next;
                          });
                        }}
                        aria-label={`Hapus foto ${idx + 1}`}
                        className="absolute top-1 right-1 rounded-full bg-black/75 p-1 text-white hover:bg-rose-600"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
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
                    <span>
                      Ekstrak{" "}
                      {(parsedImages.length > 0 ? parsedImages.length : 1) > 1
                        ? `${parsedImages.length} Foto Catatan`
                        : "Foto Catatan"}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* OCR Info Note for Scanned PDFs */}
        {ocrInfoNote && (
          <div className="mt-4 rounded-xl border border-[var(--highlight)]/45 bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--text-primary)]">
            <span className="font-bold text-[var(--highlight)]">OCR PDF Scan:</span>{" "}
            {ocrInfoNote}
          </div>
        )}

        {/* Extraction Progress Bar + Abort Button */}
        {isBusy && (
          <div className="mt-5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="inline-flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{statusMessage}</span>
              </span>
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-[var(--text-primary)]">
                  {progressPercent}%
                </span>
                <button
                  type="button"
                  onClick={() => {
                    ingestAbortRef.current?.abort();
                    ingestAbortRef.current = null;
                    setStage("idle");
                    setProgressPercent(0);
                    setStatusMessage("");
                    setErrorMessage("Proses ekstraksi dibatalkan oleh pengguna.");
                  }}
                  className="rounded-lg border border-rose-500/50 bg-rose-500/12 px-2.5 py-1 text-[11px] font-bold text-rose-300 hover:bg-rose-500/20"
                >
                  Batalkan
                </button>
              </div>
            </div>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
              <div
                className="h-full rounded-full bg-[var(--accent-bg)] transition-all duration-300"
                style={{ width: `${Math.max(8, progressPercent)}%` }}
              />
            </div>
          </div>
        )}

        {/* Document Truncation Warning */}
        {truncatedNotice && stage === "done" && (
          <div className="mt-4 flex items-start justify-between gap-2 rounded-xl border border-amber-400/50 bg-amber-500/12 px-3.5 py-2.5 text-xs text-amber-100">
            <span>
              <strong className="text-amber-300">Catatan Panjang Dokumen:</strong>{" "}
              {truncatedNotice}
            </span>
            <button
              type="button"
              onClick={() => setTruncatedNotice(null)}
              aria-label="Tutup peringatan pemotongan dokumen"
              className="shrink-0 rounded p-0.5 text-amber-300 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Collapsible Opsi Lanjutan (Bidang Spesifik, Gabung ke Modul, & Kedalaman Ekstraksi) */}
        <div className="mt-4 border-t border-[var(--border-subtle)]/70 pt-3">
          <button
            type="button"
            data-testid="upload-advanced-toggle"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 text-left text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <span className="inline-flex items-center gap-1.5">
              {advancedOpen ? (
                <ChevronDown className="h-3.5 w-3.5 text-[var(--highlight)]" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-[var(--highlight)]" />
              )}
              <span>Opsi Lanjutan</span>
              <span className="rounded-md bg-[var(--surface-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
                Bidang: {SUBJECT_PROFILES[selectedDomain].shortLabel}
                {appendTargetModuleId ? " · Gabung Modul" : " · Modul Baru"}
              </span>
            </span>
            <span className="font-mono text-[10px] text-[var(--text-muted)]">
              {advancedOpen ? "Lipat" : "Ubah bidang / gabung"}
            </span>
          </button>

          {advancedOpen && (
            <div
              data-testid="upload-advanced-panel"
              className="mt-3 space-y-3 rounded-xl bg-[var(--surface-bg)]/70 p-3.5"
            >
              <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
                <span className="shrink-0 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mr-1">
                  Bidang:
                </span>
                {SUBJECT_DOMAIN_ORDER.map((domainId) => {
                  const prof = SUBJECT_PROFILES[domainId];
                  const active = selectedDomain === domainId;
                  return (
                    <button
                      key={domainId}
                      type="button"
                      title={prof.description}
                      onClick={() => setSelectedDomain(domainId)}
                      className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                        active
                          ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                          : "bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {prof.shortLabel}
                    </button>
                  );
                })}
              </div>

              {activeModulesList.length > 0 && (
                <div className="flex w-full flex-wrap items-center gap-2 border-t border-[var(--border-subtle)]/60 pt-2.5">
                  <span className="shrink-0 font-mono text-[10px] font-bold uppercase text-[var(--text-muted)]">
                    Tujuan Simpan:
                  </span>
                  <select
                    aria-label="Tujuan Ekstraksi Modul"
                    value={appendTargetModuleId}
                    onChange={(e) => setAppendTargetModuleId(e.target.value)}
                    className="min-w-0 flex-1 sm:flex-none sm:max-w-[260px] rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)] focus:border-[var(--highlight)] focus:outline-none"
                  >
                    <option value="">+ Modul Baru (otomatis cek duplikat)</option>
                    {activeModulesList.map((m) => (
                      <option key={m.id} value={m.id}>
                        Gabungkan ke: {m.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)]/60 pt-2.5 text-xs text-[var(--text-secondary)]">
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                  <Cpu className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <strong className="uppercase text-[var(--text-primary)]">
                    {extraction.depth}
                  </strong>
                  · {extraction.language.toUpperCase()} · {extraction.targetNodeCount} node ·{" "}
                  {learningModes.recall || learningModes.cram ? extraction.targetCardCount : 0} kartu ·{" "}
                  {learningModes.quiz ? session.quizQuestionCount : 0} soal ({activeModesCount}/5 mode)
                </span>
                <button
                  type="button"
                  onClick={() => onOpenSettings("advanced")}
                  className="inline-flex items-center gap-1 font-semibold text-[var(--highlight)] hover:underline"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>Ubah di Pengaturan</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Success Feedback + Guided Next Step */}
        {stage === "done" && lastCreatedModule && (
          <div className="mt-5 space-y-3">
            <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-4 sm:flex-row sm:items-center sm:justify-between">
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
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {lastCreatedModule.quizCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setDiagnosticModule(lastCreatedModule)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-bold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Tes Diagnostik Cepat (5 Soal)</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onSelectModule(lastCreatedModule.id, true)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-3.5 py-2 text-xs font-bold text-[var(--accent-fg)]"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>Buka Modul</span>
                </button>
              </div>
            </div>

            <NextStepBar
              testId="upload-next-step-bar"
              description={`Peta konsep "${lastCreatedModule.title}" sudah siap dijelajahi agar kamu melihat gambaran besarnya dulu.`}
              actionLabel="Mulai Jelajahi Peta Konsep"
              estimate="~2 mnt"
              onAction={() => onSelectModule(lastCreatedModule.id, true)}
            />
          </div>
        )}

        {/* Calm Friendly Error Banner (Zero technical jargon) */}
        {stage === "error" && errorMessage && (
          <div className="mt-5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-4">
            <div className="flex items-start gap-2.5">
              <AlertCircle
                className="mt-0.5 h-5 w-5 shrink-0"
                style={{ color: "var(--status-warn)" }}
              />
              <div className="text-xs leading-relaxed text-[var(--text-primary)]">
                <div className="font-bold">Belum Dapat Memproses Materi</div>
                <p className="mt-1 text-[var(--text-secondary)]">
                  {errorMessage}
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Saved Modules List (AlbetLearnDB) */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold tracking-tight text-[var(--text-primary)]">
              Modul Tersimpan di AlbetLearnDB ({activeModulesList.length})
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Seluruh modul tersimpan lokal, siap dipakai offline, atau dibagikan
              ke teman sekelas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {duplicatePairs.length > 0 && (
              <button
                type="button"
                data-testid="merge-duplicates-btn"
                disabled={mergingDuplicates}
                onClick={() => void handleMergeDuplicatePairs()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
              >
                <GitMerge className="h-3.5 w-3.5" />
                <span>
                  {mergingDuplicates
                    ? "Menggabungkan..."
                    : `Gabungkan Duplikat (${duplicatePairs.length})`}
                </span>
              </button>
            )}

            <button
              type="button"
              data-testid="manage-modules-toggle"
              onClick={() => setManageMode((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                manageMode
                  ? "border-[var(--highlight)] bg-[var(--accent-soft)] text-[var(--highlight)]"
                  : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>{manageMode ? "Selesai Rapikan" : "Kelola / Rapikan"}</span>
            </button>

            {archivedModulesList.length > 0 && (
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  showArchived
                    ? "border-[var(--highlight)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Archive className="h-3.5 w-3.5" />
                <span>Arsip ({archivedModulesList.length})</span>
              </button>
            )}

            <input
              ref={shareImportInputRef}
              type="file"
              accept=".json,.albetlearn.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImportSharedPack(file);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              data-testid="import-shared-module-btn"
              onClick={() => shareImportInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-3 py-1.5 text-xs font-bold text-[var(--text-primary)] hover:border-[var(--highlight)]"
            >
              <Upload className="h-3.5 w-3.5 text-[var(--highlight)]" />
              <span>Impor Modul Teman</span>
            </button>
          </div>
        </div>

        {shareFeedback && (
          <div className="mt-3 rounded-xl border border-[var(--highlight)]/45 bg-[var(--accent-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)]">
            {shareFeedback}
          </div>
        )}

        {displayedModules.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface-bg)] px-4 py-8 text-center">
            <p className="text-sm font-medium text-[var(--text-secondary)]">
              {showArchived
                ? "Tidak ada modul yang diarsipkan."
                : "Belum ada modul tersimpan."}
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {showArchived
                ? "Klik tombol Arsip lagi untuk kembali ke daftar modul aktif."
                : "Unggah materi di atas atau klik \"Muat Modul Demo Instan\" untuk mulai belajar sekarang."}
            </p>
          </div>
        ) : (
          <div className="mt-4 divide-y divide-[var(--divider-subtle)]">
            {displayedModules.map((mod) => {
              const isSelected = mod.id === activeModuleId;
              const menuOpen = openMenuModId === mod.id;
              return (
                <div
                  key={mod.id}
                  className="flex flex-col gap-3 py-4 first:pt-1 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-bg)] text-[var(--highlight)]">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-sm font-bold text-[var(--text-primary)]">
                          {mod.title}
                        </h3>
                        <span className="rounded bg-[var(--surface-bg)] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[var(--text-muted)]">
                          {mod.sourceType}
                        </span>
                        {isSelected && (
                          <span className="rounded bg-[#2563EB]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#38BDF8]">
                            Aktif
                          </span>
                        )}
                        {mod.storagePath && (
                          <Cloud className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 font-mono text-[11px] text-[var(--text-secondary)]">
                        <span>{mod.nodeCount} konsep</span>
                        <span>·</span>
                        <span>{mod.flashcardCount} kartu</span>
                        <span>·</span>
                        <span>{mod.quizCount} soal</span>
                        <span className="hidden sm:inline text-[var(--text-muted)]">
                          · {formatDateShort(mod.createdAt)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="relative flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectModule(mod.id, true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[#38BDF8]"
                    >
                      <BookOpen className="h-3.5 w-3.5 text-[#38BDF8]" />
                      <span>Buka</span>
                    </button>

                    <button
                      type="button"
                      aria-label={`Opsi modul ${mod.title}`}
                      aria-expanded={menuOpen}
                      onClick={() =>
                        setOpenMenuModId((cur) => (cur === mod.id ? null : mod.id))
                      }
                      className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>

                    {menuOpen && (
                      <>
                        <div
                          className="fixed inset-0 z-30"
                          onClick={() => setOpenMenuModId(null)}
                          aria-hidden="true"
                        />
                        <div className="absolute right-0 top-9 z-40 w-44 space-y-0.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-1.5 shadow-2xl">
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuModId(null);
                              setEditTarget(mod);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-white/[0.06]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Ganti Nama &amp; Folder</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuModId(null);
                              void handleShareModulePack(mod);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-white/[0.06]"
                          >
                            <Share2 className="h-3.5 w-3.5" />
                            <span>Bagikan ke Teman</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuModId(null);
                              void handleToggleArchiveModule(mod);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-white/[0.06]"
                          >
                            {mod.archived ? (
                              <ArchiveRestore className="h-3.5 w-3.5" />
                            ) : (
                              <Archive className="h-3.5 w-3.5" />
                            )}
                            <span>{mod.archived ? "Pulihkan" : "Arsipkan"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuModId(null);
                              setDeleteTarget(mod);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-rose-400 hover:bg-rose-500/12"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Hapus Modul</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Duplicate Module Detection Dialog (>= 65% similarity) */}
      {pendingDuplicate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Modul Serupa Terdeteksi"
          data-testid="duplicate-module-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={() => void handleResolveDuplicate("cancel")}
            className="fixed inset-0 bg-black/70 backdrop-blur-[2px]"
          />
          <div className="relative z-10 w-full max-w-md space-y-4 rounded-2xl border border-amber-400/50 bg-[var(--surface-panel)] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-500/15 text-amber-300">
                  <GitMerge className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
                    Modul Serupa Terdeteksi ({Math.round(pendingDuplicate.match.similarity * 100)}% mirip)
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                    Materi baru tampak mirip dengan modul yang sudah tersimpan di
                    AlbetLearnDB. Pilih cara menyimpannya agar daftar modul tetap rapi.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleResolveDuplicate("cancel")}
                aria-label="Tutup dialog duplikat"
                className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5 text-xs">
              <div>
                <span className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
                  Materi Baru:
                </span>
                <div className="font-bold text-[var(--text-primary)]">
                  {pendingDuplicate.moduleOutput.title}
                </div>
              </div>
              <div className="border-t border-[var(--border-subtle)]/70 pt-2">
                <span className="font-mono text-[10px] uppercase text-amber-300">
                  Modul Lama Tersimpan:
                </span>
                <div className="font-bold text-[var(--text-primary)]">
                  {pendingDuplicate.match.module.title}
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                  {pendingDuplicate.match.module.nodeCount} konsep ·{" "}
                  {pendingDuplicate.match.module.flashcardCount} kartu ·{" "}
                  {pendingDuplicate.match.module.quizCount} soal
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                data-testid="duplicate-merge-btn"
                disabled={resolvingDuplicate}
                onClick={() => void handleResolveDuplicate("merge")}
                className="game-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold disabled:opacity-50"
              >
                <GitMerge className="h-4 w-4" />
                <span>Gabung ke Modul Lama (Disarankan)</span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="duplicate-save-new-btn"
                  disabled={resolvingDuplicate}
                  onClick={() => void handleResolveDuplicate("new")}
                  className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-3 py-2 text-xs font-bold text-[var(--text-primary)] hover:border-[var(--highlight)] disabled:opacity-50"
                >
                  Simpan Sebagai Modul Baru
                </button>
                <button
                  type="button"
                  data-testid="duplicate-cancel-btn"
                  disabled={resolvingDuplicate}
                  onClick={() => void handleResolveDuplicate("cancel")}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                >
                  Batal
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <DeleteModuleConfirmModal
        targetModule={deleteTarget}
        deleting={deletingModule}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDeleteModule}
      />

      <EditModuleModal
        key={editTarget?.id ?? "none"}
        targetModule={editTarget}
        existingFolders={existingFolders}
        onCancel={() => setEditTarget(null)}
        onSave={handleSaveEditModule}
      />

      <StepSolverModal
        open={solverOpen}
        onClose={() => setSolverOpen(false)}
        subjectDomain={selectedDomain}
      />
    </div>
  );
}
