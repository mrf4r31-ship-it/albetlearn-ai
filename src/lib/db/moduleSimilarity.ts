import type { StudyModule } from "@/lib/db/dexie";

const STOP_WORDS = new Set([
  "modul",
  "module",
  "bab",
  "chapter",
  "materi",
  "catatan",
  "ringkasan",
  "pertemuan",
  "kuliah",
  "bagian",
  "part",
  "topik",
  "topic",
  "slide",
  "halaman",
  "page",
  "hal",
  "minggu",
  "week",
  "pdf",
  "docx",
  "pptx",
  "txt",
  "file",
  "dan",
  "the",
  "of",
  "in",
  "to",
  "untuk",
  "tentang",
  "pengantar",
  "tahap",
  "persiapan",
  "bersama",
]);

const PLACEHOLDER_TITLE_RE = /^\[?(?:halaman|page|slide|hal\.?)\s*\d*\]?$/i;

function isPlaceholderModuleTitle(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length < 3) return true;
  return PLACEHOLDER_TITLE_RE.test(trimmed);
}

/**
 * Normalizes a module title by stripping punctuation, accents, common wrapper prefixes
 * (e.g., "Modul", "Bab", "Materi", "Catatan"), and extra whitespace.
 */
export function normalizeModuleTitle(raw: string): string {
  const cleaned = raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\.[a-z0-9]{2,5}$/i, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "";

  const tokens = cleaned
    .split(" ")
    .filter((tok) => tok.length >= 2 && !STOP_WORDS.has(tok));

  if (tokens.length === 0) {
    return cleaned;
  }
  return tokens.join(" ");
}

export function tokenizeModuleTitle(raw: string): Set<string> {
  const normalized = normalizeModuleTitle(raw);
  if (!normalized) return new Set();
  return new Set(normalized.split(" ").filter((t) => t.length >= 2));
}

/**
 * Computes Jaccard similarity (0..1) between two normalized module titles,
 * with a containment boost for subset titles like "Kerajaan Mikroorganisme"
 * vs "Modul Kerajaan Mikroorganisme".
 */
export function computeTitleJaccardSimilarity(a: string, b: string): number {
  if (isPlaceholderModuleTitle(a) || isPlaceholderModuleTitle(b)) return 0;
  const normA = normalizeModuleTitle(a);
  const normB = normalizeModuleTitle(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const setA = tokenizeModuleTitle(a);
  const setB = tokenizeModuleTitle(b);
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const tok of setA) {
    if (setB.has(tok)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  const jaccard = union > 0 ? intersection / union : 0;

  // Boost when all tokens of the shorter title appear inside the longer title
  const minSize = Math.min(setA.size, setB.size);
  if (minSize >= 2 && intersection === minSize) {
    return Math.max(jaccard, 0.82);
  }

  return Number(jaccard.toFixed(3));
}

export interface SimilarModuleMatch {
  module: StudyModule;
  similarity: number;
}

export function findSimilarModule(
  candidateTitles: string[],
  existingModules: StudyModule[],
  threshold = 0.65
): SimilarModuleMatch | null {
  let best: SimilarModuleMatch | null = null;
  const cleanCandidates = candidateTitles.filter((t) => t && t.trim().length >= 3);
  if (cleanCandidates.length === 0) return null;

  for (const mod of existingModules) {
    if (mod.archived) continue;
    for (const cand of cleanCandidates) {
      const sim = computeTitleJaccardSimilarity(cand, mod.title);
      const sourceSim = mod.sourceName
        ? computeTitleJaccardSimilarity(cand, mod.sourceName)
        : 0;
      const score = Math.max(sim, sourceSim);
      if (score >= threshold && (!best || score > best.similarity)) {
        best = { module: mod, similarity: score };
      }
    }
  }

  return best;
}

export interface DuplicateModulePair {
  primary: StudyModule;
  duplicate: StudyModule;
  similarity: number;
}

export function findDuplicateModulePairs(
  modules: StudyModule[],
  threshold = 0.65
): DuplicateModulePair[] {
  const active = modules.filter((m) => !m.archived);
  const pairs: DuplicateModulePair[] = [];
  const usedDuplicateIds = new Set<string>();

  for (let i = 0; i < active.length; i++) {
    const a = active[i];
    if (usedDuplicateIds.has(a.id)) continue;
    for (let j = i + 1; j < active.length; j++) {
      const b = active[j];
      if (usedDuplicateIds.has(b.id)) continue;
      const sim = computeTitleJaccardSimilarity(a.title, b.title);
      if (sim >= threshold) {
        // Keep the module with more content (or older creation time) as primary
        const aWeight = a.nodeCount + a.flashcardCount + a.quizCount;
        const bWeight = b.nodeCount + b.flashcardCount + b.quizCount;
        const primary = bWeight > aWeight ? b : a;
        const duplicate = primary.id === a.id ? b : a;
        usedDuplicateIds.add(duplicate.id);
        pairs.push({ primary, duplicate, similarity: sim });
      }
    }
  }

  return pairs;
}
