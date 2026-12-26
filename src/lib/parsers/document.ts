"use client";

import type { ModuleSourceType } from "@/lib/db/dexie";

export const PDF_PAGE_PICKER_THRESHOLD = 15;
const MAX_IMAGE_DIMENSION = 1600;
const PDF_WORKER_URL = "/pdf.worker.min.mjs";

export type SupportedFileKind = "pdf" | "docx" | "txt" | "md" | "image" | "unsupported";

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

export interface ParsedTextDocument {
  kind: "text";
  sourceType: Exclude<ModuleSourceType, "image">;
  fileName: string;
  text: string;
  pageCount?: number;
  pageRangeLabel?: string;
}

export interface ParsedImageDocument {
  kind: "image";
  sourceType: "image";
  fileName: string;
  mimeType: string;
  base64DataUrl: string;
  sizeBytes: number;
}

export type ParsedDocument = ParsedTextDocument | ParsedImageDocument;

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
  if (name.endsWith(".md") || name.endsWith(".markdown") || type === "text/markdown") {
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

async function loadPdfJs() {
  const pdfjsLib = await import("pdfjs-dist");
  if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_URL;
  }
  return pdfjsLib;
}

function buildFallbackChunks(numPages: number, chunkSize = 15): PdfChapterRange[] {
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
 * If numPages > 15, UI should prompt the user to select a page range or chapter.
 */
export async function inspectPdfFile(file: File): Promise<PdfInspection> {
  const pdfjsLib = await loadPdfJs();
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;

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
      chapters.length > 0 ? chapters : buildFallbackChunks(numPages, PDF_PAGE_PICKER_THRESHOLD);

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

export async function parsePdfFile(
  file: File,
  options?: {
    startPage?: number;
    endPage?: number;
    onProgress?: (percent: number) => void;
  }
): Promise<ParsedTextDocument> {
  const pdfjsLib = await loadPdfJs();
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;

  try {
    const total = pdf.numPages;
    const startPage = Math.max(1, Math.min(total, options?.startPage ?? 1));
    const endPage = Math.max(startPage, Math.min(total, options?.endPage ?? total));
    const totalSelected = endPage - startPage + 1;

    const chunks: string[] = [];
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
      }

      if (options?.onProgress) {
        const done = pageNum - startPage + 1;
        options.onProgress(Math.round((done / totalSelected) * 100));
      }
    }

    const combinedText = chunks.join("\n\n").trim();
    if (!combinedText) {
      throw new Error(
        "Teks tidak dapat diekstrak dari rentang halaman PDF ini (kemungkinan berupa PDF hasil scan gambar). Coba unggah foto/screenshot halaman sebagai gambar."
      );
    }

    return {
      kind: "text",
      sourceType: "pdf",
      fileName: file.name,
      text: combinedText,
      pageCount: total,
      pageRangeLabel:
        startPage === 1 && endPage === total
          ? `Semua (${total} hal.)`
          : `Hal. ${startPage}–${endPage} dari ${total}`,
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
    throw new Error("Dokumen DOCX tidak mengandung teks yang bisa dibaca.");
  }

  return {
    kind: "text",
    sourceType: "docx",
    fileName: file.name,
    text: cleaned,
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
 * Converts a note photo/image to a clean base64 data URL.
 * Automatically downscales oversized camera photos (>1600px) so ingestion stays fast.
 */
export async function parseImageFile(file: File): Promise<ParsedImageDocument> {
  const rawDataUrl = await readFileAsDataUrl(file);
  const mimeType = file.type && file.type.startsWith("image/") ? file.type : "image/jpeg";

  try {
    const img = await loadImageElement(rawDataUrl);
    const maxSide = Math.max(img.width, img.height);

    if (maxSide <= MAX_IMAGE_DIMENSION) {
      return {
        kind: "image",
        sourceType: "image",
        fileName: file.name,
        mimeType,
        base64DataUrl: rawDataUrl,
        sizeBytes: file.size,
      };
    }

    const scale = MAX_IMAGE_DIMENSION / maxSide;
    const targetWidth = Math.round(img.width * scale);
    const targetHeight = Math.round(img.height * scale);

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

    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
    const outputMime = mimeType === "image/png" ? "image/png" : "image/jpeg";
    const compressedDataUrl = canvas.toDataURL(outputMime, 0.86);

    return {
      kind: "image",
      sourceType: "image",
      fileName: file.name,
      mimeType: outputMime,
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
  onProgress?: (percent: number) => void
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
      onProgress?.(50);
      return parseDocxFile(file);
    case "txt":
    case "md":
      onProgress?.(70);
      return parseTextOrMarkdownFile(file, kind);
    case "image":
      onProgress?.(60);
      return parseImageFile(file);
    default:
      throw new Error(
        `Format file "${file.name}" belum didukung. Gunakan PDF, DOCX, TXT, MD, atau gambar (PNG/JPG/WEBP).`
      );
  }
}
