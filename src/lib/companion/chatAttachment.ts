"use client";

import type { CompanionAttachmentPayload } from "@/lib/companion/makimaPersona";
import { parseDocumentFile } from "@/lib/parsers/document";

export const CHAT_ATTACHMENT_ACCEPT =
  ".pdf,.docx,.pptx,.txt,.md,.png,.jpg,.jpeg,.webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain,text/markdown,image/png,image/jpeg,image/webp";

export interface PreparedChatAttachment extends CompanionAttachmentPayload {
  charCount?: number;
  previewImageUrl?: string;
}

/**
 * Parses a user-uploaded document or photo directly in the browser so Makima / Tutor AI
 * can read, inspect, and teach its contents like a professional teacher.
 */
export async function prepareChatAttachment(
  file: File,
  onProgress?: (detail: string) => void
): Promise<PreparedChatAttachment> {
  if (file.size > 25 * 1024 * 1024) {
    throw new Error("Ukuran file maksimal 25 MB untuk diunggah di kolom chat.");
  }

  onProgress?.(`Membaca "${file.name}"...`);
  const parsed = await parseDocumentFile(
    file,
    undefined,
    (_pct, detail) => {
      if (detail) onProgress?.(detail);
    }
  );

  if (parsed.kind === "image") {
    return {
      name: parsed.fileName,
      kind: "image",
      imageDataUrl: parsed.base64DataUrl,
      previewImageUrl: parsed.base64DataUrl,
      pageInfo: "Foto / Gambar",
    };
  }

  if (parsed.kind === "pdf_scan") {
    const firstImage = parsed.imageDataUrls[0];
    return {
      name: parsed.fileName,
      kind: "pdf",
      textContent: parsed.extractedTextHint?.slice(0, 16_000),
      imageDataUrl: firstImage,
      previewImageUrl: firstImage,
      pageInfo: `${parsed.ocrPageCount} hal. scan`,
      charCount: parsed.extractedTextHint?.length ?? 0,
    };
  }

  if (parsed.kind === "audio") {
    throw new Error(
      "File audio rekaman kuliah dapat diunggah langsung melalui halaman Materi → File untuk transkripsi & ekstraksi modul penuh."
    );
  }

  // Regular extracted text document (PDF, DOCX, PPTX, EPUB, XLSX, CSV, HTML, SRT, Code, TXT, MD)
  const cleanText = parsed.text
    .replace(/\[(?:halaman|page|slide|hal\.?)\s*\d+(?:\s*[-–]\s*\d+)?\]\s*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (cleanText.length < 10 && !parsed.diagramImageDataUrls?.[0]) {
    throw new Error(
      `Teks pada "${file.name}" terlalu sedikit atau kosong. Coba unggah file lain atau foto halamannya.`
    );
  }

  const pageInfo = parsed.pageCount
    ? `${parsed.pageCount} hal.`
    : parsed.slideCount
      ? `${parsed.slideCount} slide`
      : `${Math.max(1, Math.round(cleanText.length / 1000))} rb kar.`;

  return {
    name: parsed.fileName,
    kind: parsed.sourceType,
    textContent: cleanText.slice(0, 16_000),
    imageDataUrl: parsed.diagramImageDataUrls?.[0],
    previewImageUrl: parsed.diagramImageDataUrls?.[0],
    pageInfo,
    charCount: cleanText.length,
  };
}
