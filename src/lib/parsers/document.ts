"use client";

import type { ModuleSourceType } from "@/lib/db/dexie";

export const PDF_PAGE_PICKER_THRESHOLD = 15;
export const MAX_SCAN_OCR_PAGES = 10;
export const MAX_SCAN_TOTAL_BASE64_BYTES = 2_800_000; // < 3 MB safe under Vercel 4.5 MB limit
const SCAN_JPEG_MAX_WIDTH = 1280;
const SCAN_JPEG_QUALITY = 0.7;
const MAX_IMAGE_DIMENSION = 1400;
const PDF_WORKER_URL = "/pdf.worker.min.mjs?v=legacy5";

function ensureUint8ArrayHexPolyfill() {
  if (typeof Uint8Array === "undefined") return;
  const proto = Uint8Array.prototype as unknown as {
    toHex?: () => string;
  };
  if (typeof proto.toHex !== "function") {
    Object.defineProperty(Uint8Array.prototype, "toHex", {
      configurable: true,
      writable: true,
      value: function toHex(this: Uint8Array): string {
        let out = "";
        for (let i = 0; i < this.length; i++) {
          out += this[i].toString(16).padStart(2, "0");
        }
        return out;
      },
    });
  }
}

export type SupportedFileKind =
  | "pdf"
  | "docx"
  | "pptx"
  | "txt"
  | "md"
  | "image"
  | "doc_legacy"
  | "unsupported";

export interface PdfChapterRange {
  id: string;
  title: string;
  startPage: number;
  endPage: number;
}

export interface PdfInspection {
  fileName: string;
  numPages: number;
  requiresPageSelection: boolean;
  chapters: PdfChapterRange[];
}

export interface PptxInspection {
  fileName: string;
  slideCount: number;
}

export interface ParsedTextDocument {
  kind: "text";
  sourceType: Exclude<ModuleSourceType, "image">;
  fileName: string;
  text: string;
  pageCount?: number;
  slideCount?: number;
  pageRangeLabel?: string;
  diagramImageDataUrls?: string[];
  diagramPageCount?: number;
}

export interface ParsedImageDocument {
  kind: "image";
  sourceType: "image";
  fileName: string;
  mimeType: string;
  base64DataUrl: string;
  sizeBytes: number;
}

export interface ParsedScannedPdfDocument {
  kind: "pdf_scan";
  sourceType: "pdf";
  fileName: string;
  mimeType: "image/jpeg";
  imageDataUrls: string[];
  ocrPageCount: number;
  totalSelectedPages: number;
  totalPages: number;
  pageRangeLabel: string;
  extractedTextHint?: string;
  totalBase64Bytes: number;
}

export type ParsedDocument =
  | ParsedTextDocument
  | ParsedImageDocument
  | ParsedScannedPdfDocument;

export function detectFileKind(file: File): SupportedFileKind {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();

  if (type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (
    type ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    name.endsWith(".docx")
  ) {
    return "docx";
  }
  if (
    type ===
      "application/vnd.openxmlformats-officedocument.presentationml.presentation" ||
    name.endsWith(".pptx")
  ) {
    return "pptx";
  }
  if (type === "application/msword" || name.endsWith(".doc")) {
    return "doc_legacy";
  }
  if (
    name.endsWith(".md") ||
    name.endsWith(".markdown") ||
    type === "text/markdown"
  ) {
    return "md";
  }
  if (name.endsWith(".txt") || type === "text/plain") {
    return "txt";
  }
  if (
    type.startsWith("image/") ||
    /\.(png|jpe?g|webp|gif|bmp)$/i.test(name)
  ) {
    return "image";
  }
  return "unsupported";
}

function isPdfPasswordError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const maybeErr = err as { name?: string; message?: string; code?: number };
  const name = String(maybeErr.name ?? "");
  const msg = String(maybeErr.message ?? "");
  return (
    name === "PasswordException" ||
    /password|encrypted|no password given/i.test(msg)
  );
}

function formatPdfError(err: unknown, fallback: string): Error {
  if (isPdfPasswordError(err)) {
    return new Error(
      "PDF ini dilindungi password. Hapus proteksi terlebih dahulu sebelum diunggah."
    );
  }
  if (err instanceof Error && err.message.trim()) {
    return new Error(`${fallback}: ${err.message}`);
  }
  return new Error(fallback);
}

async function loadPdfJs() {
  ensureUint8ArrayHexPolyfill();
  const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
  if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_URL;
  }
  return pdfjsLib;
}

function buildFallbackChunks(
  numPages: number,
  chunkSize = 15
): PdfChapterRange[] {
  const ranges: PdfChapterRange[] = [];
  for (let start = 1; start <= numPages; start += chunkSize) {
    const end = Math.min(numPages, start + chunkSize - 1);
    const partIndex = ranges.length + 1;
    ranges.push({
      id: `chunk-${partIndex}`,
      title: `Bagian ${partIndex} (Halaman ${start}–${end})`,
      startPage: start,
      endPage: end,
    });
  }
  return ranges;
}

/**
 * Inspects a PDF in the browser to determine total page count and outline chapters.
 * If numPages > 15, UI prompts the user to select a page range or chapter.
 */
export async function inspectPdfFile(file: File): Promise<PdfInspection> {
  const pdfjsLib = await loadPdfJs();
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
  });

  let pdf;
  try {
    pdf = await loadingTask.promise;
  } catch (err) {
    throw formatPdfError(err, "Gagal membuka file PDF");
  }

  try {
    const numPages = pdf.numPages;
    const chapters: PdfChapterRange[] = [];

    try {
      const outline = await pdf.getOutline();
      if (outline && outline.length > 0) {
        const resolved: { title: string; startPage: number }[] = [];

        for (const item of outline) {
          if (!item.title) continue;
          let dest = item.dest;
          if (typeof dest === "string") {
            dest = await pdf.getDestination(dest);
          }
          if (Array.isArray(dest) && dest[0]) {
            try {
              const pageIdx = await pdf.getPageIndex(dest[0]);
              resolved.push({
                title: item.title.trim(),
                startPage: pageIdx + 1,
              });
            } catch {
              // Skip unresolvable outline destination
            }
          }
        }

        const uniqueSorted = resolved
          .sort((a, b) => a.startPage - b.startPage)
          .filter(
            (entry, idx, arr) =>
              idx === 0 || entry.startPage !== arr[idx - 1].startPage
          );

        for (let i = 0; i < uniqueSorted.length; i++) {
          const curr = uniqueSorted[i];
          const next = uniqueSorted[i + 1];
          const endPage = next
            ? Math.max(curr.startPage, next.startPage - 1)
            : numPages;
          chapters.push({
            id: `chapter-${i + 1}`,
            title: curr.title,
            startPage: curr.startPage,
            endPage,
          });
        }
      }
    } catch {
      // Outline extraction is optional; fall back to chunked ranges below
    }

    const finalChapters =
      chapters.length > 0
        ? chapters
        : buildFallbackChunks(numPages, PDF_PAGE_PICKER_THRESHOLD);

    return {
      fileName: file.name,
      numPages,
      requiresPageSelection: numPages > PDF_PAGE_PICKER_THRESHOLD,
      chapters: finalChapters,
    };
  } finally {
    await loadingTask.destroy();
  }
}

/**
 * Parses a PDF file in the browser.
 * If text extraction returns empty or very sparse text (scanned PDF / image slides),
 * automatically renders up to MAX_SCAN_OCR_PAGES pages to compressed JPEG (< 3 MB total)
 * for Gemini Vision OCR.
 */
export async function parsePdfFile(
  file: File,
  options?: {
    startPage?: number;
    endPage?: number;
    onProgress?: (percent: number, detail?: string) => void;
  }
): Promise<ParsedTextDocument | ParsedScannedPdfDocument> {
  const pdfjsLib = await loadPdfJs();
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
  });

  let pdf;
  try {
    pdf = await loadingTask.promise;
  } catch (err) {
    throw formatPdfError(err, "Gagal membuka file PDF");
  }

  try {
    const total = pdf.numPages;
    const startPage = Math.max(1, Math.min(total, options?.startPage ?? 1));
    const endPage = Math.max(
      startPage,
      Math.min(total, options?.endPage ?? total)
    );
    const totalSelected = endPage - startPage + 1;
    const rangeLabel =
      startPage === 1 && endPage === total
        ? `Semua (${total} hal.)`
        : `Hal. ${startPage}–${endPage} dari ${total}`;

    const chunks: string[] = [];
    const diagramPageNumbers: number[] = [];
    let meaningfulChars = 0;

    for (let pageNum = startPage; pageNum <= endPage; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();

      if (pageText) {
        chunks.push(`[Halaman ${pageNum}]\n${pageText}`);
        meaningfulChars += pageText.replace(/\s+/g, "").length;
      }

      // Detect embedded images/diagrams on text pages (cap at 3 pages for lightweight Vision payload)
      if (diagramPageNumbers.length < 3) {
        try {
          const opList = await page.getOperatorList();
          const hasEmbeddedImage = opList.fnArray.some(
            (fn) =>
              fn === pdfjsLib.OPS.paintImageXObject ||
              fn === pdfjsLib.OPS.paintInlineImageXObject
          );
          if (hasEmbeddedImage) {
            diagramPageNumbers.push(pageNum);
          }
        } catch {
          // Operator list inspection is best-effort
        }
      }

      if (options?.onProgress) {
        const done = pageNum - startPage + 1;
        options.onProgress(Math.round((done / totalSelected) * 70));
      }
    }

    const combinedText = chunks.join("\n\n").trim();
    const avgCharsPerPage = meaningfulChars / Math.max(1, totalSelected);
    const isLikelyScanned = meaningfulChars < 45 || avgCharsPerPage < 20;

    if (!isLikelyScanned && combinedText.length >= 20) {
      const diagramImageDataUrls: string[] = [];
      let diagramBytes = 0;
      const MAX_MIXED_DIAGRAM_BYTES = 1_400_000;

      if (diagramPageNumbers.length > 0 && typeof document !== "undefined") {
        for (let i = 0; i < diagramPageNumbers.length; i++) {
          const pageNum = diagramPageNumbers[i];
          options?.onProgress?.(
            75 + Math.round(((i + 1) / diagramPageNumbers.length) * 20),
            `Mendeteksi diagram/gambar pada halaman ${pageNum} untuk Vision AI...`
          );
          try {
            const page = await pdf.getPage(pageNum);
            const baseViewport = page.getViewport({ scale: 1 });
            const scale = Math.min(1.3, 1024 / Math.max(1, baseViewport.width));
            const viewport = page.getViewport({ scale });

            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(viewport.width));
            canvas.height = Math.max(1, Math.round(viewport.height));
            const ctx = canvas.getContext("2d");
            if (!ctx) continue;

            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvas, canvasContext: ctx, viewport }).promise;

            const jpeg = canvas.toDataURL("image/jpeg", 0.62);
            canvas.width = 0;
            canvas.height = 0;

            if (diagramBytes + jpeg.length <= MAX_MIXED_DIAGRAM_BYTES) {
              diagramImageDataUrls.push(jpeg);
              diagramBytes += jpeg.length;
            }
          } catch {
            // Skip diagram page if canvas render fails
          }
        }
      }

      options?.onProgress?.(100);
      return {
        kind: "text",
        sourceType: "pdf",
        fileName: file.name,
        text: combinedText,
        pageCount: total,
        pageRangeLabel: rangeLabel,
        diagramImageDataUrls:
          diagramImageDataUrls.length > 0 ? diagramImageDataUrls : undefined,
        diagramPageCount:
          diagramImageDataUrls.length > 0
            ? diagramImageDataUrls.length
            : undefined,
      };
    }

    // Auto-Fallback: Render scanned PDF pages to compressed JPEG for Gemini Vision OCR
    const maxPagesToRender = Math.min(totalSelected, MAX_SCAN_OCR_PAGES);
    const imageDataUrls: string[] = [];
    let totalBase64Bytes = 0;

    for (let offset = 0; offset < maxPagesToRender; offset++) {
      const pageNum = startPage + offset;
      options?.onProgress?.(
        70 + Math.round(((offset + 1) / maxPagesToRender) * 28),
        `PDF scan terdeteksi — merender halaman ${pageNum} ke JPEG untuk OCR AI...`
      );

      const page = await pdf.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const scale = Math.min(
        1.6,
        SCAN_JPEG_MAX_WIDTH / Math.max(1, baseViewport.width)
      );
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;

      // Paint white background before rendering so transparent PDFs don't turn black in JPEG
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvas,
        canvasContext: ctx,
        viewport,
      }).promise;

      let jpegDataUrl = canvas.toDataURL("image/jpeg", SCAN_JPEG_QUALITY);
      // If single page JPEG is unusually large (> 420 KB), lower quality gently
      if (jpegDataUrl.length > 420_000) {
        jpegDataUrl = canvas.toDataURL("image/jpeg", 0.56);
      }

      const estimatedBytes = jpegDataUrl.length;
      if (
        imageDataUrls.length > 0 &&
        totalBase64Bytes + estimatedBytes > MAX_SCAN_TOTAL_BASE64_BYTES
      ) {
        break;
      }

      imageDataUrls.push(jpegDataUrl);
      totalBase64Bytes += estimatedBytes;

      // Free canvas memory promptly
      canvas.width = 0;
      canvas.height = 0;
    }

    if (imageDataUrls.length === 0) {
      throw new Error(
        "Gagal merender halaman PDF scan menjadi gambar OCR. Coba unggah screenshot halaman sebagai foto."
      );
    }

    const ocrEndPage = startPage + imageDataUrls.length - 1;
    options?.onProgress?.(100);

    return {
      kind: "pdf_scan",
      sourceType: "pdf",
      fileName: file.name,
      mimeType: "image/jpeg",
      imageDataUrls,
      ocrPageCount: imageDataUrls.length,
      totalSelectedPages: totalSelected,
      totalPages: total,
      pageRangeLabel: `OCR Scan Hal. ${startPage}–${ocrEndPage} (dari ${total} hal.)`,
      extractedTextHint: combinedText || undefined,
      totalBase64Bytes,
    };
  } finally {
    await loadingTask.destroy();
  }
}

export async function parseDocxFile(file: File): Promise<ParsedTextDocument> {
  const mammoth = await import("mammoth");
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  const cleaned = result.value.replace(/\n{3,}/g, "\n\n").trim();

  if (!cleaned) {
    throw new Error(
      "Dokumen DOCX tidak mengandung teks yang bisa dibaca (mungkin hanya berisi gambar). Coba simpan sebagai PDF atau unggah fotonya."
    );
  }

  return {
    kind: "text",
    sourceType: "docx",
    fileName: file.name,
    text: cleaned,
  };
}

function extractXmlSlideParagraphs(xmlText: string): string {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, "application/xml");
    const paragraphs = Array.from(doc.getElementsByTagName("*")).filter(
      (el) => el.localName === "p"
    );

    const lines: string[] = [];
    for (const p of paragraphs) {
      const runs = Array.from(p.getElementsByTagName("*"))
        .filter((el) => el.localName === "t")
        .map((el) => el.textContent ?? "")
        .join("")
        .replace(/\s+/g, " ")
        .trim();
      if (runs) lines.push(runs);
    }

    if (lines.length > 0) {
      return lines.join("\n");
    }
  } catch {
    // Fall back to lightweight regex extraction below
  }

  const matches = Array.from(xmlText.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g))
    .map((m) =>
      m[1]
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .trim()
    )
    .filter(Boolean);
  return matches.join(" ").replace(/\s+/g, " ").trim();
}

export async function inspectPptxFile(file: File): Promise<PptxInspection> {
  const JSZip = (await import("jszip")).default;
  const arrayBuffer = await file.arrayBuffer();
  let zip;
  try {
    zip = await JSZip.loadAsync(arrayBuffer);
  } catch {
    throw new Error(
      "File PPTX tidak valid atau dilindungi password. Pastikan file berformat PowerPoint .pptx standar."
    );
  }

  const slideFiles = Object.keys(zip.files).filter((name) =>
    /^ppt\/slides\/slide\d+\.xml$/i.test(name)
  );
  return {
    fileName: file.name,
    slideCount: slideFiles.length,
  };
}

export async function parsePptxFile(
  file: File,
  onProgress?: (percent: number, detail?: string) => void
): Promise<ParsedTextDocument> {
  const JSZip = (await import("jszip")).default;
  const arrayBuffer = await file.arrayBuffer();
  let zip;
  try {
    zip = await JSZip.loadAsync(arrayBuffer);
  } catch {
    throw new Error(
      "File PPTX gagal dibuka (kemungkinan rusak atau dilindungi password)."
    );
  }

  const slideEntries = Object.keys(zip.files)
    .map((path) => {
      const match = path.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
      return match ? { path, num: Number(match[1]) } : null;
    })
    .filter((entry): entry is { path: string; num: number } => Boolean(entry))
    .sort((a, b) => a.num - b.num);

  if (slideEntries.length === 0) {
    throw new Error(
      "Tidak ditemukan slide di dalam file PPTX ini. Pastikan file berformat .pptx yang valid."
    );
  }

  const notesByNum = new Map<number, string>();
  for (const path of Object.keys(zip.files)) {
    const m = path.match(/^ppt\/notesSlides\/notesSlide(\d+)\.xml$/i);
    if (m) {
      notesByNum.set(Number(m[1]), path);
    }
  }

  const sections: string[] = [];
  for (let i = 0; i < slideEntries.length; i++) {
    const entry = slideEntries[i];
    const slideFile = zip.file(entry.path);
    if (!slideFile) continue;

    const slideXml = await slideFile.async("string");
    const slideText = extractXmlSlideParagraphs(slideXml);

    let notesText = "";
    const notesPath = notesByNum.get(entry.num);
    if (notesPath) {
      const notesFile = zip.file(notesPath);
      if (notesFile) {
        const notesXml = await notesFile.async("string");
        notesText = extractXmlSlideParagraphs(notesXml)
          .replace(/^\d+\s*$/, "")
          .trim();
      }
    }

    if (slideText || notesText) {
      const blockParts = [`[Slide ${entry.num}]`];
      if (slideText) blockParts.push(slideText);
      if (notesText) blockParts.push(`[Catatan Pembicara]\n${notesText}`);
      sections.push(blockParts.join("\n"));
    }

    onProgress?.(
      Math.round(((i + 1) / slideEntries.length) * 100),
      `Membaca Slide ${i + 1}/${slideEntries.length}...`
    );
  }

  const combined = sections.join("\n\n").trim();
  if (!combined || combined.length < 15) {
    throw new Error(
      "Slide PPTX ini tampaknya hanya berisi gambar tanpa teks. Ekspor slide ke PDF lalu unggah agar diproses dengan OCR AI."
    );
  }

  return {
    kind: "text",
    sourceType: "pptx",
    fileName: file.name,
    text: combined,
    slideCount: slideEntries.length,
    pageRangeLabel: `${slideEntries.length} slide`,
  };
}

export async function parseTextOrMarkdownFile(
  file: File,
  kind: "txt" | "md"
): Promise<ParsedTextDocument> {
  const text = (await file.text()).trim();
  if (!text) {
    throw new Error(`File ${file.name} kosong.`);
  }
  return {
    kind: "text",
    sourceType: kind,
    fileName: file.name,
    text,
  };
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Gagal membaca file gambar menjadi base64."));
      }
    };
    reader.onerror = () => reject(new Error("Gagal membaca file gambar."));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Gambar tidak valid atau rusak."));
    img.src = src;
  });
}

/**
 * Converts a note photo/image to a clean compressed JPEG base64 data URL
 * so ingestion stays well below Vercel's 4.5 MB payload cap.
 */
export async function parseImageFile(file: File): Promise<ParsedImageDocument> {
  const rawDataUrl = await readFileAsDataUrl(file);
  const mimeType =
    file.type && file.type.startsWith("image/") ? file.type : "image/jpeg";

  try {
    const img = await loadImageElement(rawDataUrl);
    const maxSide = Math.max(img.width, img.height);
    const needsCompression =
      maxSide > MAX_IMAGE_DIMENSION || rawDataUrl.length > 1_200_000;

    if (!needsCompression) {
      return {
        kind: "image",
        sourceType: "image",
        fileName: file.name,
        mimeType,
        base64DataUrl: rawDataUrl,
        sizeBytes: file.size,
      };
    }

    const scale =
      maxSide > MAX_IMAGE_DIMENSION ? MAX_IMAGE_DIMENSION / maxSide : 1;
    const targetWidth = Math.max(1, Math.round(img.width * scale));
    const targetHeight = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return {
        kind: "image",
        sourceType: "image",
        fileName: file.name,
        mimeType,
        base64DataUrl: rawDataUrl,
        sizeBytes: file.size,
      };
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
    const compressedDataUrl = canvas.toDataURL("image/jpeg", 0.78);

    return {
      kind: "image",
      sourceType: "image",
      fileName: file.name,
      mimeType: "image/jpeg",
      base64DataUrl: compressedDataUrl,
      sizeBytes: Math.round((compressedDataUrl.length * 3) / 4),
    };
  } catch {
    return {
      kind: "image",
      sourceType: "image",
      fileName: file.name,
      mimeType,
      base64DataUrl: rawDataUrl,
      sizeBytes: file.size,
    };
  }
}

export async function parseDocumentFile(
  file: File,
  pdfRange?: { startPage: number; endPage: number },
  onProgress?: (percent: number, detail?: string) => void
): Promise<ParsedDocument> {
  const kind = detectFileKind(file);
  switch (kind) {
    case "pdf":
      return parsePdfFile(file, {
        startPage: pdfRange?.startPage,
        endPage: pdfRange?.endPage,
        onProgress,
      });
    case "docx":
      onProgress?.(50, "Membaca dokumen Word (.docx)...");
      return parseDocxFile(file);
    case "pptx":
      return parsePptxFile(file, onProgress);
    case "doc_legacy":
      throw new Error(
        "File Word lama (.doc) tidak dapat dibaca langsung di browser. Simpan ulang file sebagai .docx atau ekspor ke .pdf terlebih dahulu lalu unggah kembali."
      );
    case "txt":
    case "md":
      onProgress?.(70, "Membaca file teks...");
      return parseTextOrMarkdownFile(file, kind);
    case "image":
      onProgress?.(60, "Mengompres gambar catatan...");
      return parseImageFile(file);
    default:
      throw new Error(
        `Format file "${file.name}" belum didukung. Gunakan .PDF, .DOCX, .PPTX, .TXT, .MD, atau foto (PNG/JPG/WEBP).`
      );
  }
}
