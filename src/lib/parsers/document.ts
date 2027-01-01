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

export const MAX_AUDIO_FILE_BYTES = 3_000_000; // <= 3 MB safe under Vercel 4.5 MB limit

export const ACCEPTED_UPLOAD_EXTENSIONS = [
  ".pdf",
  ".docx",
  ".pptx",
  ".odt",
  ".odp",
  ".epub",
  ".xlsx",
  ".ods",
  ".csv",
  ".tsv",
  ".txt",
  ".md",
  ".markdown",
  ".rtf",
  ".html",
  ".htm",
  ".srt",
  ".vtt",
  ".json",
  ".yaml",
  ".yml",
  ".xml",
  ".js",
  ".ts",
  ".tsx",
  ".jsx",
  ".py",
  ".java",
  ".c",
  ".cpp",
  ".h",
  ".cs",
  ".go",
  ".rs",
  ".php",
  ".rb",
  ".sql",
  ".sh",
  ".css",
  ".mp3",
  ".wav",
  ".m4a",
  ".ogg",
  ".webm",
  ".aac",
  "image/*",
  "audio/*",
].join(",");

export type SupportedFileKind =
  | "pdf"
  | "docx"
  | "pptx"
  | "epub"
  | "xlsx"
  | "ods"
  | "odt"
  | "odp"
  | "csv"
  | "html"
  | "rtf"
  | "subtitle"
  | "code"
  | "txt"
  | "md"
  | "image"
  | "audio"
  | "share_pack"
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

export interface ParsedAudioDocument {
  kind: "audio";
  sourceType: "text";
  fileName: string;
  mimeType: string;
  base64DataUrl: string;
  sizeBytes: number;
}

export type ParsedDocument =
  | ParsedTextDocument
  | ParsedImageDocument
  | ParsedScannedPdfDocument
  | ParsedAudioDocument;

const CODE_AND_DATA_EXT_RE =
  /\.(js|mjs|cjs|ts|tsx|jsx|py|java|c|cpp|cc|h|hpp|cs|go|rs|php|rb|sql|sh|bash|zsh|css|scss|json|yaml|yml|xml|toml|ini|tex)$/i;

export function detectFileKind(file: File): SupportedFileKind {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();

  if (name.endsWith(".albetlearn.json")) return "share_pack";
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
  if (type === "application/epub+zip" || name.endsWith(".epub")) return "epub";
  if (
    type ===
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    name.endsWith(".xlsx")
  ) {
    return "xlsx";
  }
  if (
    type === "application/vnd.oasis.opendocument.spreadsheet" ||
    name.endsWith(".ods")
  ) {
    return "ods";
  }
  if (
    type === "application/vnd.oasis.opendocument.text" ||
    name.endsWith(".odt")
  ) {
    return "odt";
  }
  if (
    type === "application/vnd.oasis.opendocument.presentation" ||
    name.endsWith(".odp")
  ) {
    return "odp";
  }
  if (type === "application/msword" || name.endsWith(".doc")) {
    return "doc_legacy";
  }
  if (
    type === "text/csv" ||
    type === "text/tab-separated-values" ||
    name.endsWith(".csv") ||
    name.endsWith(".tsv")
  ) {
    return "csv";
  }
  if (
    type === "text/html" ||
    type === "application/xhtml+xml" ||
    name.endsWith(".html") ||
    name.endsWith(".htm")
  ) {
    return "html";
  }
  if (
    type === "application/rtf" ||
    type === "text/rtf" ||
    name.endsWith(".rtf")
  ) {
    return "rtf";
  }
  if (name.endsWith(".srt") || name.endsWith(".vtt") || type === "text/vtt") {
    return "subtitle";
  }
  if (
    name.endsWith(".md") ||
    name.endsWith(".markdown") ||
    type === "text/markdown"
  ) {
    return "md";
  }
  if (CODE_AND_DATA_EXT_RE.test(name)) {
    return "code";
  }
  if (name.endsWith(".txt") || type === "text/plain") {
    return "txt";
  }
  if (
    type.startsWith("image/") ||
    /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(name)
  ) {
    return "image";
  }
  if (
    type.startsWith("audio/") ||
    /\.(mp3|wav|m4a|ogg|opus|aac|flac|webm)$/i.test(name)
  ) {
    return "audio";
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

interface PdfTextItemLike {
  str?: string;
  hasEOL?: boolean;
  transform?: number[];
}

/**
 * Reconstructs real visual lines & bullet points from PDF.js textContent items
 * using baseline Y-coordinates (`transform[5]`) and `hasEOL` flags instead of
 * smashing the entire page into a single run-on string.
 */
function reconstructPdfPageLines(items: unknown[]): string[] {
  const rawLines: string[] = [];
  let currentLine = "";
  let lastY: number | null = null;
  let prevHasEOL = false;

  const flushLine = () => {
    const cleaned = currentLine.replace(/[ \t]{2,}/g, " ").trim();
    if (cleaned) {
      // Split inline bullet markers (•, ▪, ◦, ●) onto crisp separate lines
      const bulletSplit = cleaned
        .replace(/\s*([•▪◦●‣])\s*/g, "\n• ")
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
      rawLines.push(...bulletSplit);
    }
    currentLine = "";
  };

  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as PdfTextItemLike;
    const str = typeof item.str === "string" ? item.str : "";
    const y =
      Array.isArray(item.transform) && typeof item.transform[5] === "number"
        ? item.transform[5]
        : null;

    const yChanged = lastY !== null && y !== null && Math.abs(y - lastY) > 4.2;
    if ((yChanged || prevHasEOL) && currentLine.trim().length > 0) {
      flushLine();
    }

    if (str) {
      if (
        currentLine.length > 0 &&
        !currentLine.endsWith(" ") &&
        !str.startsWith(" ") &&
        !/^[,.;:!?)\]]/.test(str)
      ) {
        currentLine += " ";
      }
      currentLine += str;
    }

    if (y !== null) lastY = y;
    prevHasEOL = Boolean(item.hasEOL);
  }
  flushLine();

  return rawLines;
}

function normalizeBoilerplateKey(line: string): string {
  return line
    .replace(/\b\d+\s*(?:\/|of|dari)\s*\d+\b/gi, "#")
    .replace(/\b(?:hal(?:aman)?\.?|page|slide)\s*\d+\b/gi, "#")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function isStandalonePageNumberLine(line: string): boolean {
  const t = line.trim();
  return (
    /^\d{1,4}$/.test(t) ||
    /^\d{1,4}\s*(?:\/|of|dari)\s*\d{1,4}$/i.test(t) ||
    /^(?:hal(?:aman)?\.?|page|slide)\s*\d{1,4}$/i.test(t)
  );
}

/**
 * Strips repeated cross-page slide headers/footers & standalone page numbers
 * so campus/template footers (e.g. repeated on 35/35 slides) never pollute
 * AI extraction or trick sparse-slide Vision OCR detection.
 */
export function stripRepeatedSlideBoilerplate(
  pageLinesList: { pageNum: number; lines: string[]; hasImage: boolean }[]
): { pageNum: number; cleanText: string; hasImage: boolean }[] {
  const totalPages = pageLinesList.length;
  const linePageCounts = new Map<string, number>();

  if (totalPages >= 3) {
    for (const entry of pageLinesList) {
      const seenOnPage = new Set<string>();
      for (const line of entry.lines) {
        const key = normalizeBoilerplateKey(line);
        if (key.length < 6 || key.length > 180) continue;
        if (seenOnPage.has(key)) continue;
        seenOnPage.add(key);
        linePageCounts.set(key, (linePageCounts.get(key) ?? 0) + 1);
      }
    }
  }

  const repeatThreshold = Math.max(3, Math.ceil(totalPages * 0.4));
  const repeatedBoilerplateKeys = new Set<string>();
  for (const [key, pageCount] of linePageCounts.entries()) {
    if (pageCount >= repeatThreshold) {
      repeatedBoilerplateKeys.add(key);
    }
  }

  return pageLinesList.map((entry) => {
    const filtered = entry.lines.filter((line) => {
      if (isStandalonePageNumberLine(line)) return false;
      const key = normalizeBoilerplateKey(line);
      if (repeatedBoilerplateKeys.has(key)) return false;
      return true;
    });
    return {
      pageNum: entry.pageNum,
      cleanText: filtered.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
      hasImage: entry.hasImage,
    };
  });
}

/**
 * Parses a PDF file in the browser.
 * Preserves visual line breaks & bullets, strips repeated slide headers/footers,
 * prioritizes image-only/diagram slides for Vision AI, and auto-falls back to
 * full Vision OCR when text is sparse (scanned PDFs).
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

    const rawPages: { pageNum: number; lines: string[]; hasImage: boolean }[] = [];

    for (let pageNum = startPage; pageNum <= endPage; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      const lines = reconstructPdfPageLines(textContent.items as unknown[]);

      let hasImage = false;
      try {
        const opList = await page.getOperatorList();
        hasImage = opList.fnArray.some(
          (fn) =>
            fn === pdfjsLib.OPS.paintImageXObject ||
            fn === pdfjsLib.OPS.paintInlineImageXObject
        );
      } catch {
        // Operator list inspection is best-effort
      }

      rawPages.push({ pageNum, lines, hasImage });

      if (options?.onProgress) {
        const done = pageNum - startPage + 1;
        options.onProgress(Math.round((done / totalSelected) * 65));
      }
    }

    // Strip repeated slide headers/footers BEFORE measuring meaningful text & image-only slides!
    const cleanedPages = stripRepeatedSlideBoilerplate(rawPages);

    const chunks: string[] = [];
    const sparseImagePages: number[] = [];
    const otherImagePages: number[] = [];
    let meaningfulChars = 0;

    for (const p of cleanedPages) {
      const charCount = p.cleanText.replace(/\s+/g, "").length;
      if (charCount > 0) {
        chunks.push(`[Halaman ${p.pageNum}]\n${p.cleanText}`);
        meaningfulChars += charCount;
      }
      if (p.hasImage) {
        if (charCount < 45) {
          sparseImagePages.push(p.pageNum);
        } else if (p.pageNum > startPage) {
          otherImagePages.push(p.pageNum);
        }
      }
    }

    // Prioritize image-only/diagram slides first (e.g. visual diagrams with no body text),
    // then fill remaining slots up to 5 pages within safe JPEG payload budget.
    const diagramPageNumbers = [
      ...sparseImagePages,
      ...otherImagePages,
    ].slice(0, 5);

    const combinedText = chunks.join("\n\n").trim();
    const avgCharsPerPage = meaningfulChars / Math.max(1, totalSelected);
    const isLikelyScanned = meaningfulChars < 45 || avgCharsPerPage < 20;

    if (!isLikelyScanned && combinedText.length >= 20) {
      const diagramImageDataUrls: string[] = [];
      let diagramBytes = 0;
      const MAX_MIXED_DIAGRAM_BYTES = 1_800_000;

      if (diagramPageNumbers.length > 0 && typeof document !== "undefined") {
        for (let i = 0; i < diagramPageNumbers.length; i++) {
          const pageNum = diagramPageNumbers[i];
          options?.onProgress?.(
            70 + Math.round(((i + 1) / diagramPageNumbers.length) * 25),
            `Mendeteksi diagram/gambar pada halaman ${pageNum} untuk Vision AI...`
          );
          try {
            const page = await pdf.getPage(pageNum);
            const baseViewport = page.getViewport({ scale: 1 });
            const scale = Math.min(1.25, 1024 / Math.max(1, baseViewport.width));
            const viewport = page.getViewport({ scale });

            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(viewport.width));
            canvas.height = Math.max(1, Math.round(viewport.height));
            const ctx = canvas.getContext("2d");
            if (!ctx) continue;

            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvas, canvasContext: ctx, viewport }).promise;

            const jpeg = canvas.toDataURL("image/jpeg", 0.6);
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

/**
 * Cleans SRT/VTT subtitle transcripts or pasted HTML markup into clean readable text.
 */
export function cleanPastedTranscriptOrMarkup(raw: string): string {
  const input = raw.replace(/\r\n/g, "\n").trim();
  if (!input) return "";

  // Detect HTML markup
  if (/<(html|body|article|div|p|h[1-6]|li|section)\b/i.test(input)) {
    const cleaned = extractReadableTextFromHtml(input);
    if (cleaned.length >= 20) return cleaned;
  }

  // Detect SRT / VTT timestamps or YouTube transcript lines (e.g. "00:01:23,400 --> 00:01:26,000" or "01:23")
  const hasSrtArrow = /\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}\s*-->\s*\d{1,2}:\d{2}/i.test(
    input
  );
  const lines = input.split("\n");
  const out: string[] = [];
  let lastLine = "";

  for (const rawLine of lines) {
    const line = rawLine
      .replace(/<[^>]+>/g, " ")
      .replace(/\{\\[^}]+\}/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!line) continue;
    if (/^WEBVTT/i.test(line)) continue;
    if (/^(NOTE|STYLE|REGION)\b/i.test(line) && hasSrtArrow) continue;
    if (/^\d+$/.test(line) && hasSrtArrow) continue;
    if (/^\d{1,2}:\d{2}(?::\d{2})?[.,]\d{3}\s*-->/.test(line)) continue;
    if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(line)) continue;
    if (line === lastLine) continue;
    out.push(line);
    lastLine = line;
  }

  if (hasSrtArrow) {
    // Join short subtitle lines into cohesive paragraphs (~5 sentences per paragraph)
    const paragraphs: string[] = [];
    let buffer: string[] = [];
    for (const seg of out) {
      buffer.push(seg);
      if (buffer.join(" ").length >= 340 && /[.!?]$/.test(seg)) {
        paragraphs.push(buffer.join(" "));
        buffer = [];
      }
    }
    if (buffer.length > 0) paragraphs.push(buffer.join(" "));
    return paragraphs.join("\n\n").trim();
  }

  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function extractReadableTextFromHtml(html: string): string {
  try {
    if (typeof DOMParser !== "undefined") {
      const parser = new DOMParser();
      const doc = parser.parseFromString(html, "text/html");
      doc
        .querySelectorAll("script,style,noscript,svg,nav,footer,aside,iframe,form")
        .forEach((el) => el.remove());

      const root =
        doc.querySelector("article") ||
        doc.querySelector("main") ||
        doc.body ||
        doc.documentElement;

      const blocks: string[] = [];
      const walk = (node: Node) => {
        if (node.nodeType === Node.TEXT_NODE) {
          const t = (node.textContent ?? "").replace(/\s+/g, " ").trim();
          if (t) blocks.push(t);
          return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const el = node as HTMLElement;
        const tag = el.tagName.toLowerCase();
        if (/^h[1-6]$/.test(tag)) {
          const headingText = (el.textContent ?? "").replace(/\s+/g, " ").trim();
          if (headingText) {
            const level = Number(tag[1]);
            blocks.push(`\n${"#".repeat(Math.min(3, level))} ${headingText}\n`);
          }
          return;
        }
        if (tag === "li") {
          const liText = (el.textContent ?? "").replace(/\s+/g, " ").trim();
          if (liText) blocks.push(`- ${liText}\n`);
          return;
        }
        if (tag === "p" || tag === "pre" || tag === "blockquote") {
          const pText = (el.textContent ?? "").replace(/\s+/g, " ").trim();
          if (pText) blocks.push(`${pText}\n`);
          return;
        }
        for (const child of Array.from(el.childNodes)) {
          walk(child);
        }
      };

      walk(root);
      const joined = blocks
        .join(" ")
        .replace(/ *\n */g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
      if (joined.length >= 20) return joined;
    }
  } catch {
    // Fallback to regex strip below
  }

  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/(p|div|h[1-6]|li|tr|br|section|article)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function parseHtmlFile(file: File): Promise<ParsedTextDocument> {
  const raw = await file.text();
  const text = extractReadableTextFromHtml(raw);
  if (text.length < 15) {
    throw new Error(`File HTML "${file.name}" tidak memiliki konten teks yang cukup.`);
  }
  return {
    kind: "text",
    sourceType: "txt",
    fileName: file.name,
    text,
  };
}

export async function parseSubtitleFile(file: File): Promise<ParsedTextDocument> {
  const raw = await file.text();
  const text = cleanPastedTranscriptOrMarkup(raw);
  if (text.length < 15) {
    throw new Error(`File subtitle "${file.name}" kosong atau tidak valid.`);
  }
  return {
    kind: "text",
    sourceType: "txt",
    fileName: file.name,
    text: `[Transkrip Subtitle: ${file.name}]\n\n${text}`,
  };
}

export async function parseRtfFile(file: File): Promise<ParsedTextDocument> {
  const raw = await file.text();
  const text = raw
    .replace(/\{\\\*[^{}]*\}/g, " ")
    .replace(/\\par[d]?/g, "\n")
    .replace(/\\tab/g, " ")
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16))
    )
    .replace(/\\[a-z]+-?\d* ?/gi, "")
    .replace(/[{}]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (text.length < 15) {
    throw new Error(`File RTF "${file.name}" tidak mengandung teks yang dapat dibaca.`);
  }
  return {
    kind: "text",
    sourceType: "txt",
    fileName: file.name,
    text,
  };
}

function parseDelimitedRows(raw: string, delimiter: "," | "\t"): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inQuotes) {
      if (ch === '"' && raw[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n") {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

export async function parseCsvFile(file: File): Promise<ParsedTextDocument> {
  const raw = await file.text();
  const isTsv = file.name.toLowerCase().endsWith(".tsv");
  const rows = parseDelimitedRows(raw, isTsv ? "\t" : ",");
  if (rows.length === 0) {
    throw new Error(`File tabel "${file.name}" kosong.`);
  }
  const capped = rows.slice(0, 250);
  const header = capped[0];
  const lines = [
    `[Data Tabel: ${file.name} (${rows.length} baris)]`,
    header.join(" | "),
    header.map(() => "---").join(" | "),
    ...capped.slice(1).map((r) => r.join(" | ")),
  ];
  return {
    kind: "text",
    sourceType: "md",
    fileName: file.name,
    text: lines.join("\n").trim(),
  };
}

export async function parseCodeOrDataFile(file: File): Promise<ParsedTextDocument> {
  const raw = (await file.text()).trim();
  if (!raw) {
    throw new Error(`File "${file.name}" kosong.`);
  }
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "text";
  return {
    kind: "text",
    sourceType: "md",
    fileName: file.name,
    text: `[File Kode / Data: ${file.name} (.${ext})]\n\n\`\`\`${ext}\n${raw.slice(0, 40_000)}\n\`\`\``,
  };
}

export async function parseEpubFile(
  file: File,
  onProgress?: (percent: number, detail?: string) => void
): Promise<ParsedTextDocument> {
  const JSZip = (await import("jszip")).default;
  const arrayBuffer = await file.arrayBuffer();
  let zip;
  try {
    zip = await JSZip.loadAsync(arrayBuffer);
  } catch {
    throw new Error(`E-Book EPUB "${file.name}" gagal dibuka (rusak atau terenkripsi DRM).`);
  }

  onProgress?.(25, "Membaca struktur bab E-Book (.epub)...");

  // Try to follow META-INF/container.xml -> OPF spine order
  const orderedHtmlPaths: string[] = [];
  try {
    const containerXml = await zip.file("META-INF/container.xml")?.async("string");
    const opfPathMatch = containerXml?.match(/full-path="([^"]+)"/i);
    if (opfPathMatch?.[1]) {
      const opfPath = opfPathMatch[1];
      const opfDir = opfPath.includes("/")
        ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1)
        : "";
      const opfXml = await zip.file(opfPath)?.async("string");
      if (opfXml && typeof DOMParser !== "undefined") {
        const doc = new DOMParser().parseFromString(opfXml, "application/xml");
        const manifest = new Map<string, string>();
        Array.from(doc.getElementsByTagName("*"))
          .filter((el) => el.localName === "item")
          .forEach((el) => {
            const id = el.getAttribute("id");
            const href = el.getAttribute("href");
            if (id && href) manifest.set(id, decodeURIComponent(opfDir + href));
          });
        Array.from(doc.getElementsByTagName("*"))
          .filter((el) => el.localName === "itemref")
          .forEach((el) => {
            const idref = el.getAttribute("idref");
            const href = idref ? manifest.get(idref) : undefined;
            if (href && /\.(x?html?|htm)$/i.test(href) && zip.file(href)) {
              orderedHtmlPaths.push(href);
            }
          });
      }
    }
  } catch {
    // Fallback to zip enumeration below
  }

  const chapterPaths =
    orderedHtmlPaths.length > 0
      ? orderedHtmlPaths
      : Object.keys(zip.files)
          .filter((p) => /\.(x?html?|htm)$/i.test(p) && !/toc|nav/i.test(p))
          .sort();

  const sections: string[] = [];
  let charBudget = 0;
  const maxChapters = Math.min(chapterPaths.length, 40);

  for (let i = 0; i < maxChapters; i++) {
    const entry = zip.file(chapterPaths[i]);
    if (!entry) continue;
    const html = await entry.async("string");
    const text = extractReadableTextFromHtml(html);
    if (text.length >= 25) {
      sections.push(`[Bab ${sections.length + 1}]\n${text}`);
      charBudget += text.length;
    }
    onProgress?.(
      25 + Math.round(((i + 1) / Math.max(1, maxChapters)) * 70),
      `Membaca bab ${i + 1}/${maxChapters} EPUB...`
    );
    if (charBudget >= 55_000) break;
  }

  const combined = sections.join("\n\n").trim();
  if (combined.length < 25) {
    throw new Error(`E-Book "${file.name}" tidak memiliki teks terbaca (mungkin dilindungi DRM).`);
  }

  onProgress?.(100);
  return {
    kind: "text",
    sourceType: "txt",
    fileName: file.name,
    text: combined,
    pageCount: sections.length,
    pageRangeLabel: `${sections.length} bab EPUB`,
  };
}

export async function parseXlsxFile(
  file: File,
  onProgress?: (percent: number, detail?: string) => void
): Promise<ParsedTextDocument> {
  const JSZip = (await import("jszip")).default;
  const arrayBuffer = await file.arrayBuffer();
  let zip;
  try {
    zip = await JSZip.loadAsync(arrayBuffer);
  } catch {
    throw new Error(`Spreadsheet "${file.name}" rusak atau dilindungi password.`);
  }

  onProgress?.(25, "Membaca tabel Excel (.xlsx)...");
  const sharedStrings: string[] = [];
  const sharedFile = zip.file("xl/sharedStrings.xml");
  if (sharedFile) {
    const xml = await sharedFile.async("string");
    const parser = new DOMParser();
    const doc = parser.parseFromString(xml, "application/xml");
    Array.from(doc.getElementsByTagName("*"))
      .filter((el) => el.localName === "si")
      .forEach((si) => {
        const txt = Array.from(si.getElementsByTagName("*"))
          .filter((el) => el.localName === "t")
          .map((el) => el.textContent ?? "")
          .join("")
          .trim();
        sharedStrings.push(txt);
      });
  }

  const sheetPaths = Object.keys(zip.files)
    .filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(p))
    .sort();

  if (sheetPaths.length === 0) {
    throw new Error(`Tidak ada worksheet ditemukan di "${file.name}".`);
  }

  const sheetBlocks: string[] = [];
  for (let i = 0; i < Math.min(sheetPaths.length, 6); i++) {
    const sheetXml = await zip.file(sheetPaths[i])?.async("string");
    if (!sheetXml) continue;
    const parser = new DOMParser();
    const doc = parser.parseFromString(sheetXml, "application/xml");
    const rows = Array.from(doc.getElementsByTagName("*")).filter(
      (el) => el.localName === "row"
    );
    const lines: string[] = [];
    for (const rowEl of rows.slice(0, 180)) {
      const cells = Array.from(rowEl.getElementsByTagName("*")).filter(
        (el) => el.localName === "c"
      );
      const values: string[] = [];
      for (const cell of cells) {
        const typeAttr = cell.getAttribute("t");
        const vEl = Array.from(cell.getElementsByTagName("*")).find(
          (el) => el.localName === "v"
        );
        const isEl = Array.from(cell.getElementsByTagName("*")).find(
          (el) => el.localName === "is"
        );
        let val = "";
        if (typeAttr === "s" && vEl?.textContent) {
          const idx = Number.parseInt(vEl.textContent, 10);
          val = sharedStrings[idx] ?? "";
        } else if (isEl) {
          val = (isEl.textContent ?? "").trim();
        } else if (vEl?.textContent) {
          val = vEl.textContent.trim();
        }
        if (val) values.push(val);
      }
      if (values.length > 0) lines.push(values.join(" | "));
    }
    if (lines.length > 0) {
      sheetBlocks.push(`[Sheet ${i + 1}]\n${lines.join("\n")}`);
    }
    onProgress?.(30 + Math.round(((i + 1) / sheetPaths.length) * 65));
  }

  const combined = sheetBlocks.join("\n\n").trim();
  if (combined.length < 15) {
    throw new Error(`Spreadsheet "${file.name}" tidak memiliki data teks.`);
  }
  onProgress?.(100);
  return {
    kind: "text",
    sourceType: "md",
    fileName: file.name,
    text: combined,
    pageRangeLabel: `${sheetBlocks.length} sheet`,
  };
}

export async function parseOpenDocumentFile(
  file: File,
  kind: "odt" | "odp" | "ods"
): Promise<ParsedTextDocument> {
  const JSZip = (await import("jszip")).default;
  const arrayBuffer = await file.arrayBuffer();
  let zip;
  try {
    zip = await JSZip.loadAsync(arrayBuffer);
  } catch {
    throw new Error(`File OpenDocument "${file.name}" gagal dibuka.`);
  }

  const contentXml = await zip.file("content.xml")?.async("string");
  if (!contentXml) {
    throw new Error(`File "${file.name}" tidak memiliki content.xml yang valid.`);
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(contentXml, "application/xml");
  const lines: string[] = [];

  if (kind === "ods") {
    const rows = Array.from(doc.getElementsByTagName("*")).filter(
      (el) => el.localName === "table-row"
    );
    for (const row of rows.slice(0, 200)) {
      const cells = Array.from(row.getElementsByTagName("*"))
        .filter((el) => el.localName === "table-cell")
        .map((c) => (c.textContent ?? "").replace(/\s+/g, " ").trim())
        .filter(Boolean);
      if (cells.length > 0) lines.push(cells.join(" | "));
    }
  } else {
    Array.from(doc.getElementsByTagName("*"))
      .filter((el) => el.localName === "p" || el.localName === "h")
      .forEach((el) => {
        const t = (el.textContent ?? "").replace(/\s+/g, " ").trim();
        if (t) lines.push(el.localName === "h" ? `## ${t}` : t);
      });
  }

  const combined = lines.join("\n").trim();
  if (combined.length < 15) {
    throw new Error(`File "${file.name}" tidak mengandung teks yang dapat dibaca.`);
  }

  return {
    kind: "text",
    sourceType: kind === "odp" ? "pptx" : "txt",
    fileName: file.name,
    text: combined,
  };
}

export async function parseAudioFile(file: File): Promise<ParsedAudioDocument> {
  if (file.size > MAX_AUDIO_FILE_BYTES) {
    throw new Error(
      `Ukuran file audio "${file.name}" (${(file.size / 1024 / 1024).toFixed(1)} MB) melebihi batas 3 MB. Kompres ke MP3/M4A <= 3 MB atau gunakan fitur Rekam Suara di tab Teks.`
    );
  }
  const dataUrl = await readFileAsDataUrl(file);
  const inferredMime =
    file.type && file.type.startsWith("audio/")
      ? file.type
      : file.name.toLowerCase().endsWith(".wav")
        ? "audio/wav"
        : file.name.toLowerCase().endsWith(".ogg")
          ? "audio/ogg"
          : file.name.toLowerCase().endsWith(".m4a")
            ? "audio/mp4"
            : file.name.toLowerCase().endsWith(".webm")
              ? "audio/webm"
              : "audio/mpeg";

  return {
    kind: "audio",
    sourceType: "text",
    fileName: file.name,
    mimeType: inferredMime,
    base64DataUrl: dataUrl,
    sizeBytes: file.size,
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
    case "epub":
      return parseEpubFile(file, onProgress);
    case "xlsx":
      return parseXlsxFile(file, onProgress);
    case "odt":
    case "odp":
    case "ods":
      onProgress?.(55, `Membaca dokumen ${kind.toUpperCase()}...`);
      return parseOpenDocumentFile(file, kind);
    case "csv":
      onProgress?.(60, "Membaca data tabel CSV/TSV...");
      return parseCsvFile(file);
    case "html":
      onProgress?.(60, "Mengekstrak teks halaman HTML...");
      return parseHtmlFile(file);
    case "rtf":
      onProgress?.(60, "Membaca dokumen RTF...");
      return parseRtfFile(file);
    case "subtitle":
      onProgress?.(65, "Membersihkan transkrip subtitle...");
      return parseSubtitleFile(file);
    case "code":
      onProgress?.(65, "Membaca file kode / data...");
      return parseCodeOrDataFile(file);
    case "audio":
      onProgress?.(60, "Menyiapkan rekaman audio untuk transkripsi AI...");
      return parseAudioFile(file);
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
        `Format file "${file.name}" belum didukung. Gunakan PDF, DOCX, PPTX, EPUB, XLSX, CSV, HTML, SRT/VTT, Kode, Audio, atau Foto.`
      );
  }
}

export interface FormattedSourceBlock {
  index: number;
  pageBadge?: string;
  body: string;
}

/**
 * Cleans legacy or newly-extracted `sourceText` into crisp, readable blocks:
 * - Extracts `[Halaman N]` / `[Slide N]` / `[Bab N]` into clean `pageBadge` labels
 * - Removes repeated cross-slide institutional headers/footers (both full-line & inline prefixes)
 * - Breaks inline bullet markers (`•`, `▪`, `◦`) onto clean separate lines
 * - Drops empty boilerplate-only slides (e.g. slides that only contained a footer)
 */
export function formatSourceTextBlocks(
  rawSourceText: string,
  options?: { cleanBoilerplate?: boolean }
): {
  blocks: FormattedSourceBlock[];
  removedBoilerplateCount: number;
} {
  const cleanBoilerplate = options?.cleanBoilerplate ?? true;
  const rawBlocks = rawSourceText
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const parsed = rawBlocks.map((block) => {
    const markerMatch = block.match(
      /^\[(Halaman|Slide|Bab|Hal\.?)\s*(\d+(?:\s*[-–]\s*\d+)?)\]\s*\n?/i
    );
    if (!markerMatch) {
      return { pageBadge: undefined, body: block };
    }
    const kindWord = markerMatch[1].toLowerCase().startsWith("slide")
      ? "Slide"
      : markerMatch[1].toLowerCase().startsWith("bab")
        ? "Bab"
        : "Hal.";
    return {
      pageBadge: `${kindWord} ${markerMatch[2]}`,
      body: block.slice(markerMatch[0].length).trim(),
    };
  });

  if (!cleanBoilerplate || parsed.length < 3) {
    return {
      blocks: parsed
        .filter((b) => b.body.length > 0)
        .map((b, i) => ({ index: i, ...b })),
      removedBoilerplateCount: 0,
    };
  }

  // 1. Detect repeated inline prefix phrases (4-14 words appearing at the start of >= 3 blocks or >= 35% of blocks)
  const prefixCounts = new Map<string, { raw: string; count: number }>();
  const minRepeat = Math.max(3, Math.ceil(parsed.length * 0.35));

  for (const item of parsed) {
    const firstLine = item.body.split("\n")[0]?.trim() ?? "";
    const words = firstLine.split(/\s+/).filter(Boolean);
    const maxLen = Math.min(14, words.length);
    for (let len = 4; len <= maxLen; len++) {
      const phrase = words.slice(0, len).join(" ");
      if (phrase.length < 22) continue;
      const key = phrase.toLowerCase();
      const prev = prefixCounts.get(key);
      if (prev) prev.count += 1;
      else prefixCounts.set(key, { raw: phrase, count: 1 });
    }
  }

  // Pick the LONGEST repeated prefix that meets the repeat threshold
  const longestPrefix = Array.from(prefixCounts.values())
    .filter((entry) => entry.count >= minRepeat)
    .sort((a, b) => b.raw.length - a.raw.length || b.count - a.count)[0];

  const prefixRegex = longestPrefix
    ? new RegExp(
        `^${longestPrefix.raw
          .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
          .replace(/\s+/g, "\\s+")}\\s*[-–—:|]*\\s*`,
        "i"
      )
    : null;

  // 2. Also detect exact repeated full lines across >= minRepeat blocks
  const lineFreq = new Map<string, number>();
  for (const item of parsed) {
    const seen = new Set<string>();
    for (const line of item.body.split("\n")) {
      const key = normalizeBoilerplateKey(line);
      if (key.length < 8 || key.length > 180 || seen.has(key)) continue;
      seen.add(key);
      lineFreq.set(key, (lineFreq.get(key) ?? 0) + 1);
    }
  }
  const repeatedLines = new Set<string>();
  for (const [k, cnt] of lineFreq.entries()) {
    if (cnt >= minRepeat) repeatedLines.add(k);
  }

  let removedBoilerplateCount = 0;
  const cleanedBlocks: FormattedSourceBlock[] = [];

  for (const item of parsed) {
    let text = item.body;
    if (prefixRegex && prefixRegex.test(text)) {
      text = text.replace(prefixRegex, "").trim();
      removedBoilerplateCount += 1;
    }

    const lines = text
      .split("\n")
      .filter((line) => {
        if (isStandalonePageNumberLine(line)) {
          removedBoilerplateCount += 1;
          return false;
        }
        if (repeatedLines.has(normalizeBoilerplateKey(line))) {
          removedBoilerplateCount += 1;
          return false;
        }
        return true;
      })
      .flatMap((line) =>
        line
          .replace(/\s*([•▪◦●‣])\s*/g, "\n• ")
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean)
      );

    const finalBody = lines.join("\n").trim();
    if (!finalBody) {
      removedBoilerplateCount += 1;
      continue;
    }

    cleanedBlocks.push({
      index: cleanedBlocks.length,
      pageBadge: item.pageBadge,
      body: finalBody,
    });
  }

  return {
    blocks:
      cleanedBlocks.length > 0
        ? cleanedBlocks
        : parsed
            .filter((b) => b.body.length > 0)
            .map((b, i) => ({ index: i, ...b })),
    removedBoilerplateCount,
  };
}

/**
 * Guarantees multi-image Vision payloads (up to 8 photos or diagrams) ALWAYS stay safely
 * below Vercel's 4.5 MB request body limit by adaptively downscaling/re-compressing JPEG
 * when the combined base64 length exceeds `maxTotalBytes` (default 2.8 MB).
 */
export async function fitImagesWithinPayloadBudget(
  imageDataUrls: string[],
  maxTotalBytes: number = MAX_SCAN_TOTAL_BASE64_BYTES
): Promise<string[]> {
  if (imageDataUrls.length === 0) return [];
  const initialTotal = imageDataUrls.reduce((acc, s) => acc + s.length, 0);
  if (initialTotal <= maxTotalBytes || typeof document === "undefined") {
    return imageDataUrls;
  }

  const perImageBudget = Math.max(
    180_000,
    Math.floor(maxTotalBytes / imageDataUrls.length)
  );
  const compressed: string[] = [];
  let runningBytes = 0;

  for (const dataUrl of imageDataUrls) {
    let nextUrl = dataUrl;
    if (dataUrl.length > perImageBudget) {
      try {
        const img = await loadImageElement(dataUrl);
        const maxSide = Math.max(img.width, img.height);
        const targetMax = imageDataUrls.length >= 5 ? 960 : 1120;
        const scale = maxSide > targetMax ? targetMax / maxSide : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          nextUrl = canvas.toDataURL("image/jpeg", 0.62);
          if (nextUrl.length > perImageBudget) {
            nextUrl = canvas.toDataURL("image/jpeg", 0.48);
          }
          canvas.width = 0;
          canvas.height = 0;
        }
      } catch {
        // Keep original if canvas re-compression fails
      }
    }

    if (compressed.length > 0 && runningBytes + nextUrl.length > maxTotalBytes) {
      break;
    }
    compressed.push(nextUrl);
    runningBytes += nextUrl.length;
  }

  return compressed;
}
