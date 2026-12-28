"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Camera,
  CheckCircle2,
  ClipboardPaste,
  Cloud,
  Cpu,
  FileImage,
  FileText,
  FileUp,
  Layers,
  Link2,
  ListChecks,
  Loader2,
  LogIn,
  Network,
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
  saveModuleOutputToDb,
  updateModuleMetadata,
} from "@/lib/db/modulePersistence";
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

type InputTab = "file" | "paste" | "image" | "url";
type ExtractionStage = "idle" | "parsing" | "ai" | "saving" | "done" | "error";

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
  const [ocrInfoNote, setOcrInfoNote] = useState<string | null>(null);

  // Paste Text state
  const [pasteTitle, setPasteTitle] = useState("");
  const [pasteText, setPasteText] = useState("");

  // Link URL (YouTube / Web Article) state
  const [urlInput, setUrlInput] = useState("");

  // Step-by-Step Solver & Module Share Import state
  const [solverOpen, setSolverOpen] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const shareImportInputRef = useRef<HTMLInputElement>(null);

  // Multi-Source Target: "" creates a new module; otherwise merges into existing module
  const [appendTargetModuleId, setAppendTargetModuleId] = useState<string>("");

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
  const [lastCreatedModule, setLastCreatedModule] =
    useState<StudyModule | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StudyModule | null>(null);
  const [deletingModule, setDeletingModule] = useState(false);
  const [editTarget, setEditTarget] = useState<StudyModule | null>(null);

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
    ocrPageCount?: number;
    originalFile?: File | null;
  }) => {
    setStage("ai");
    setProgressPercent(55);
    setStatusMessage(
      payload.ocrPageCount
        ? `Memproses OCR Gemini Vision pada ${payload.ocrPageCount} halaman PDF scan...`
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

    const response = await fetch("/api/ai/ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceType: payload.sourceType,
        sourceName: payload.sourceName,
        textContent: payload.textContent,
        imageDataUrl: payload.imageDataUrl,
        imageDataUrls: payload.imageDataUrls,
        imageMimeType: payload.imageMimeType,
        pageRangeLabel: payload.pageRangeLabel,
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

    const saveOpts = {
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

    const saved = appendTargetModuleId
      ? await appendSourceToModuleInDb(
          appendTargetModuleId,
          json.module,
          saveOpts
        )
      : await saveModuleOutputToDb(json.module, saveOpts);

    // Archive original file in Supabase Storage (`module-files`) for logged-in users (<=10MB)
    if (
      user &&
      payload.originalFile &&
      (payload.sourceType === "pdf" ||
        payload.sourceType === "docx" ||
        payload.sourceType === "pptx" ||
        payload.sourceType === "image")
    ) {
      void uploadOriginalFileInBackground({
        userId: user.id,
        moduleId: saved.id,
        file: payload.originalFile,
      });
    }

    await onModulesChanged(saved.id);
    if (json.meta) {
      setAiStatus((prev) => ({
        connected: prev?.connected ?? true,
        ready: true,
        modeLabel: prev?.modeLabel ?? "AI Siap Digunakan",
        activeProvider: json.meta!.engineUsed,
        engineLabel: prev?.engineLabel ?? "AI Siap Digunakan",
        provider: json.meta!.engineUsed,
        isGuest: json.meta!.isGuest,
        quotaRemaining: json.meta!.quotaRemaining,
        quotaLimit: json.meta!.quotaLimit,
      }));
    } else {
      void fetchAiStatus();
    }

    setLastCreatedModule(saved);
    setStage("done");
    setProgressPercent(100);
    setStatusMessage(
      json.meta?.cached
        ? `Modul "${saved.title}" dimuat instan dari cache & disimpan ke AlbetLearnDB.`
        : `Modul "${saved.title}" berhasil diproses & disimpan ke AlbetLearnDB.`
    );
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

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
      {/* Header + Calm Zero-Config AI Status + Instant Demo CTA */}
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
                {aiStatus && (
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: "var(--status-ok)" }}
                    />
                    {aiStatus.modeLabel ??
                      (aiStatus.isGuest ? "Mode Tamu" : "AI Siap Digunakan")}{" "}
                    · Sisa {aiStatus.quotaRemaining}/{aiStatus.quotaLimit}
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-[var(--text-secondary)]">
                Unggah PDF (teks maupun scan OCR), DOCX, slide PPTX, TXT/MD,
                tempel teks, atau foto catatan untuk dipecah otomatis menjadi DAG
                konsep, flashcard FSRS, kuis, dan ringkasan Cram H-1.
              </p>

              {!user && (
                <button
                  type="button"
                  onClick={() => openAuthModal("login")}
                  className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)] hover:underline"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>
                    Login Google untuk kuota AI lebih besar (40/hari) &
                    sinkronisasi cloud
                  </span>
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap shrink-0 items-center gap-2">
            <button
              type="button"
              data-testid="open-step-solver-btn"
              onClick={() => setSolverOpen(true)}
              className="game-btn-cyan inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-extrabold"
            >
              <Wrench className="h-3.5 w-3.5" />
              <span>Bedah Soal Step-by-Step</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleLoadDemoModule()}
              className="game-btn-primary inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-black disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              <span>Muat Modul Demo Instan</span>
            </button>
          </div>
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
                {learningModes.quiz ? session.quizQuestionCount : 0}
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

      {/* Input Tabs + Ingestion Form */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-5 sm:p-6">
        {/* Compact Unified Options Row: Subject Profile + Multi-Source Target */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2">
          <div className="flex items-center gap-1.5 overflow-x-auto py-0.5">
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
                  className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    active
                      ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                      : "border-transparent bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {prof.shortLabel}
                </button>
              );
            })}
          </div>

          {modules.length > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[10px] font-bold uppercase text-[var(--highlight)]">
                Simpan:
              </span>
              <select
                aria-label="Tujuan Ekstraksi Modul"
                value={appendTargetModuleId}
                onChange={(e) => setAppendTargetModuleId(e.target.value)}
                className="max-w-[220px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] focus:border-[var(--highlight)] focus:outline-none"
              >
                <option value="">+ Modul Baru</option>
                {modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    Gabungkan ke: {m.title}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Metode Input Materi"
          className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-1.5 sm:grid-cols-4"
        >
          {(
            [
              { id: "file", label: "File Dokumen", icon: Upload },
              { id: "url", label: "Link YouTube / Web", icon: Link2 },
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
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {lastCreatedModule.quizCount > 0 && (
                <button
                  type="button"
                  onClick={() => setDiagnosticModule(lastCreatedModule)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-bold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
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
              Modul Tersimpan di AlbetLearnDB ({modules.length})
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Seluruh modul tersimpan lokal, siap dipakai offline, atau dibagikan
              ke teman sekelas.
            </p>
          </div>

          <div className="flex items-center gap-2">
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

        {modules.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface-bg)] px-4 py-8 text-center">
            <p className="text-sm font-medium text-[var(--text-secondary)]">
              Belum ada modul tersimpan.
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Unggah materi di atas atau klik &ldquo;Muat Modul Demo Instan&rdquo;
              untuk mulai belajar sekarang.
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
                        {mod.storagePath && (
                          <span
                            title="File asli tersimpan di cloud"
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
                          >
                            <Cloud className="h-2.5 w-2.5" />
                            <span>Cloud</span>
                          </span>
                        )}
                        {isSelected && (
                          <span className="rounded-md bg-[var(--accent-bg)] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[var(--accent-fg)]">
                            Aktif
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleShareModulePack(mod)}
                          title="Bagikan modul ke teman (.albetlearn.json)"
                          aria-label={`Bagikan modul ${mod.title}`}
                          className="rounded-lg p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--highlight)]"
                        >
                          <Share2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditTarget(mod)}
                          title="Ganti Nama & Folder"
                          aria-label={`Edit modul ${mod.title}`}
                          className="rounded-lg p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(mod)}
                          title="Hapus materi dari AlbetLearnDB"
                          aria-label={`Hapus modul ${mod.title}`}
                          className="rounded-lg p-1 text-[var(--text-muted)] transition-colors hover:bg-[#ef4444]/15 hover:text-[#ef4444]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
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
