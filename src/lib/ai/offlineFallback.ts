import {
  ModuleOutputSchema,
  sanitizeModuleOutput,
  type IngestSettings,
  type ModuleOutput,
} from "@/lib/ai/schemas";
import type { QuizDifficulty, QuizDifficultySetting } from "@/lib/db/dexie";

export type SubjectDomainHint =
  | "auto"
  | "stem"
  | "programming"
  | "conceptual"
  | "language"
  | "humanities";

export interface OfflineQuizItem {
  id: string;
  nodeId: string;
  type: "pilihan_ganda" | "esai" | "benar_salah" | "studi_kasus";
  difficulty: QuizDifficulty;
  question: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
}

export interface OfflineFeynmanResult {
  score: number;
  accuracy: number;
  passed: boolean;
  strengths: string[];
  logicGaps: string[];
  missingPrerequisites: string[];
  socraticQuestion: string;
  feedbackSummary: string;
}

const STOPWORDS = new Set([
  "yang", "dan", "atau", "dari", "pada", "untuk", "dengan", "adalah", "dalam",
  "tidak", "akan", "oleh", "sebagai", "karena", "juga", "dapat", "lebih", "saat",
  "bahwa", "agar", "secara", "yaitu", "merupakan", "tersebut", "antara", "seperti",
  "this", "that", "with", "from", "have", "were", "their", "about", "which", "into",
  "when", "where", "there", "these", "those", "been", "being", "than", "then",
  "halaman", "page", "slide", "tahap", "persiapan", "bersama", "institut",
  "teknologi", "universitas", "fakultas", "dosen", "semester", "tahun", "ajaran",
  "minggu", "pertemuan", "materi", "modul", "bab", "dasar",
]);

const PAGE_MARKER_REGEX = /^\s*\[(?:halaman|page|slide|hal\.?)\s*\d+(?:\s*[-–]\s*\d+)?\]\s*$/i;
const INLINE_PAGE_MARKER_REGEX = /\[(?:halaman|page|slide|hal\.?)\s*\d+(?:\s*[-–]\s*\d+)?\]\s*/gi;

function stripRepeatedInlineHeaders(text: string): string {
  // Detect any 5-to-12-word phrase repeated 3+ times (classic PDF slide header/footer inline)
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 40) return text;

  const winSizes = [10, 8, 6, 5];
  let result = text;

  for (const size of winSizes) {
    const tokens = result.split(/\s+/).filter(Boolean);
    if (tokens.length < size * 3) continue;
    const freq = new Map<string, number>();
    for (let i = 0; i <= tokens.length - size; i++) {
      const phrase = tokens.slice(i, i + size).join(" ");
      if (phrase.length < 24) continue;
      const key = phrase.toLowerCase();
      freq.set(key, (freq.get(key) ?? 0) + 1);
    }

    const repeated = Array.from(freq.entries())
      .filter(([, count]) => count >= 3)
      .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
      .slice(0, 6);

    for (const [phraseLower] of repeated) {
      const escaped = phraseLower
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/\s+/g, "\\s+");
      result = result.replace(new RegExp(escaped, "gi"), " ");
    }
  }

  return result.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function cleanSourceBoilerplate(raw: string): string {
  const normalized = raw.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");

  // Detect lines that repeat 3+ times across slides/pages (institutional headers/footers)
  const lineFreq = new Map<string, number>();
  for (const line of lines) {
    const trimmed = line.replace(INLINE_PAGE_MARKER_REGEX, "").replace(/\s+/g, " ").trim();
    if (trimmed.length >= 12 && trimmed.length <= 140) {
      const key = trimmed.toLowerCase();
      lineFreq.set(key, (lineFreq.get(key) ?? 0) + 1);
    }
  }

  const repeatedLines = new Set<string>();
  for (const [key, count] of lineFreq.entries()) {
    if (count >= 3) repeatedLines.add(key);
  }

  const cleanedLines: string[] = [];
  for (const line of lines) {
    const stripped = line.replace(INLINE_PAGE_MARKER_REGEX, "").trim();
    if (!stripped || PAGE_MARKER_REGEX.test(line)) continue;
    const normKey = stripped.replace(/\s+/g, " ").toLowerCase();
    if (repeatedLines.has(normKey)) continue;
    cleanedLines.push(stripped);
  }

  const joined = stripRepeatedInlineHeaders(
    cleanedLines.join("\n").replace(/\n{3,}/g, "\n\n").trim()
  );
  return joined.length >= 20
    ? joined
    : normalized.replace(INLINE_PAGE_MARKER_REGEX, " ").replace(/\s+/g, " ").trim();
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .replace(INLINE_PAGE_MARKER_REGEX, " ")
    .replace(/\s*[•▪◦●‣]\s*/g, "\n")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= 18);
}

function extractKeyTerms(text: string, limit = 6): string[] {
  const counts = new Map<string, number>();
  const words = text
    .replace(INLINE_PAGE_MARKER_REGEX, " ")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 4 && !/^\d+$/.test(w) && !STOPWORDS.has(w.toLowerCase()));

  for (const word of words) {
    const key = word.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, limit)
    .map(([w]) => w.charAt(0).toUpperCase() + w.slice(1));
}

function cleanFileNameToTitle(sourceName: string): string {
  return sourceName
    .replace(/\.[^.]+$/, "")
    .replace(/[_]+/g, " ")
    .replace(/\s*-\s*/g, " — ")
    .replace(/\s+/g, " ")
    .trim();
}

function isLowSignalTitleLine(line: string): boolean {
  if (!line || line.length < 4 || line.length > 90) return true;
  if (PAGE_MARKER_REGEX.test(line)) return true;
  if (/^\[.*\]$/.test(line)) return true;
  if (/^\d+(\s*\/\s*\d+)?$/.test(line)) return true;
  if (
    /(tahap persiapan bersama|institut teknologi|universitas|fakultas|tim dosen|capaian pembelajaran|cpmk|\b20\d{2}\s*\/\s*20\d{2}\b)/i.test(
      line
    )
  ) {
    return true;
  }
  return false;
}

function makeTitleFromText(text: string, sourceName?: string): string {
  const cleanedSource = sourceName ? cleanFileNameToTitle(sourceName) : "";
  if (
    cleanedSource.length >= 4 &&
    !/^(document|file|untitled|scan|image|img|foto|catatan|paste|notes?)\b/i.test(
      cleanedSource
    )
  ) {
    return cleanedSource.slice(0, 88);
  }

  const firstGoodLine = text
    .split(/\n/)
    .map((l) =>
      l
        .replace(INLINE_PAGE_MARKER_REGEX, "")
        .replace(/^#+\s*/, "")
        .trim()
    )
    .find((l) => !isLowSignalTitleLine(l));

  if (firstGoodLine) return firstGoodLine.slice(0, 88);
  if (cleanedSource.length >= 3) return cleanedSource.slice(0, 88);

  const terms = extractKeyTerms(text, 3);
  return terms.length > 0
    ? `Ringkasan Materi: ${terms.join(" & ")}`
    : "Modul Belajar Adaptif";
}

function buildClozeText(sentence: string, keyword: string): string {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`\\b${escaped}\\b`, "i");
  if (regex.test(sentence)) {
    return sentence.replace(regex, `{{${keyword}}}`);
  }
  return `Konsep inti terkait {{${keyword}}}: ${sentence}`;
}

function formatWorkedExampleByDomain(
  title: string,
  snippet: string,
  domain: SubjectDomainHint
): string {
  switch (domain) {
    case "stem":
      return `Langkah penyelesaian untuk **${title}**:\n1. Identifikasi variabel yang diketahui dan syarat berlakunya.\n2. Terapkan relasi utama secara bertahap: $$\\text{Output} = f(\\text{Input})$$\n3. Verifikasi satuan & intuisi: ${snippet}`;
    case "programming":
      return `Contoh tracing untuk **${title}**:\n\`\`\`ts\n// Penerapan konsep: ${title}\nfunction evaluateConcept(input: string) {\n  return input.trim().toLowerCase();\n}\n\`\`\`\nAnalisis: ${snippet}`;
    case "language":
      return `Contoh pemakaian dalam konteks kalimat (**${title}**):\n- Konteks: "${snippet}"\n- Latihan: Ucapkan kalimat ini keras-keras lalu ubah subjeknya untuk menguji kelancaran.`;
    case "humanities":
      return `Studi Kasus & Kerangka Argumen (**${title}**):\n- **Klaim:** ${title} berperan langsung terhadap dinamika kasus.\n- **Bukti:** ${snippet}\n- **Penalaran:** Hubungkan bukti tersebut dengan dampak jangka panjangnya.`;
    default:
      return `Contoh penerapan **${title}**: ${snippet}`;
  }
}

/**
 * Deterministic Offline Smart Engine (Tier 4):
 * Splits any text or image note into a rich, Zod-validated ModuleOutput
 * so users always get a complete adaptive study module even offline or when quotas are full.
 */
export function generateOfflineModuleOutput(params: {
  textContent?: string;
  sourceName?: string;
  settings: IngestSettings;
  subjectDomain?: SubjectDomainHint;
}): ModuleOutput {
  const { settings, sourceName, subjectDomain = "conceptual" } = params;
  const rawText = (params.textContent || "").trim();
  const cleanedRawText = rawText.length >= 20 ? cleanSourceBoilerplate(rawText) : rawText;

  const effectiveText =
    cleanedRawText.length >= 20
      ? cleanedRawText
      : `Catatan visual dari ${sourceName || "gambar catatan"}. Materi ini mencakup konsep inti, definisi utama, hubungan sebab-akibat antar bagian, penerapan praktis pada soal ujian, dan poin evaluasi pemahaman mandiri.`;

  const isEnglish = settings.extraction.language === "en";
  const title = makeTitleFromText(effectiveText, sourceName);

  // Split into sections by paragraphs/headings first, falling back to sentence groups
  const rawBlocks = effectiveText
    .split(/\n{2,}|(?=^#{1,3}\s)/m)
    .map((b) => b.replace(INLINE_PAGE_MARKER_REGEX, " ").replace(/\s+/g, " ").trim())
    .filter((b) => b.length >= 25);

  const sentences = splitSentences(effectiveText);
  const desiredNodes = Math.min(
    Math.max(4, settings.extraction.targetNodeCount),
    10
  );

  const chunks: string[] = [];
  if (rawBlocks.length >= 3) {
    const step = Math.max(1, Math.ceil(rawBlocks.length / desiredNodes));
    for (let i = 0; i < rawBlocks.length && chunks.length < desiredNodes; i += step) {
      chunks.push(rawBlocks.slice(i, i + step).join(" "));
    }
  } else if (sentences.length >= 3) {
    const perNode = Math.max(1, Math.ceil(sentences.length / desiredNodes));
    for (let i = 0; i < sentences.length && chunks.length < desiredNodes; i += perNode) {
      chunks.push(sentences.slice(i, i + perNode).join(" "));
    }
  } else {
    chunks.push(
      effectiveText,
      `Hubungan konsep utama dan mekanisme kerja pada ${title}.`,
      `Penerapan praktis dan contoh kasus dari ${title}.`,
      `Kesalahan umum (miskonsepsi) dan strategi evaluasi ${title}.`
    );
  }

  // Ensure at least 4 nodes for a meaningful DAG
  while (chunks.length < 4) {
    const baseTerm = extractKeyTerms(effectiveText, 6)[chunks.length] || `Topik ${chunks.length + 1}`;
    chunks.push(
      `Pendalaman konsep ${baseTerm} dalam konteks ${title} beserta penerapannya pada situasi ujian.`
    );
  }

  const usedNodeTitles = new Set<string>();
  const nodes = chunks.map((chunk, idx) => {
    const terms = extractKeyTerms(chunk, 6);
    const headingMatch = chunk.match(/^#+\s*([^.\n]{4,60})/);
    const rawHeading = headingMatch?.[1]?.replace(INLINE_PAGE_MARKER_REGEX, "").trim();

    let candidateTitle =
      rawHeading && !isLowSignalTitleLine(rawHeading)
        ? rawHeading
        : terms.length >= 2
          ? `${terms[0]} & ${terms[1]}`
          : terms[0] || `${isEnglish ? "Concept" : "Konsep"} ${idx + 1}`;

    // Guarantee unique, descriptive island titles (never duplicate "Persiapan & Teknologi" x3!)
    if (usedNodeTitles.has(candidateTitle.toLowerCase())) {
      const altPair =
        terms.length >= 3
          ? `${terms[0]} & ${terms[2]}`
          : terms.length >= 4
            ? `${terms[1]} & ${terms[3]}`
            : null;
      if (altPair && !usedNodeTitles.has(altPair.toLowerCase())) {
        candidateTitle = altPair;
      } else {
        const altSingle = terms.find((t) => !usedNodeTitles.has(t.toLowerCase()));
        candidateTitle = altSingle
          ? `${altSingle} (${isEnglish ? "Part" : "Bagian"} ${idx + 1})`
          : `${candidateTitle} (${idx + 1})`;
      }
    }
    usedNodeTitles.add(candidateTitle.toLowerCase());

    const blockSentences = splitSentences(chunk);
    const microLesson =
      settings.extraction.depth === "ringkas"
        ? (blockSentences.slice(0, 2).join(" ") || chunk.slice(0, 240))
        : (blockSentences.slice(0, 4).join(" ") || chunk.slice(0, 420));

    const exampleSnippet =
      blockSentences[blockSentences.length - 1] || chunk.slice(0, 200);

    return {
      id: `node-${idx + 1}`,
      title: candidateTitle.slice(0, 72),
      microLesson,
      workedExample: formatWorkedExampleByDomain(
        candidateTitle,
        exampleSnippet,
        subjectDomain
      ),
      examWeight: idx === 0 || idx === chunks.length - 1 ? 5 : ((idx % 3) + 3),
      mastery: 0,
    };
  });

  // Build branching Adventure Archipelago DAG (root -> parallel tiers of 2-3 -> capstone Boss Gate)
  const edges: ModuleOutput["edges"] = [];
  const defaultFire = settings.cognitive
    ? Number((settings.cognitive.fireCreditWeight / 100).toFixed(2))
    : 0.35;
  const fireWeight = Math.min(1, Math.max(0.2, defaultFire));

  if (nodes.length <= 4) {
    for (let i = 1; i < nodes.length; i++) {
      edges.push({
        source: nodes[i === nodes.length - 1 && nodes.length === 4 ? 1 : 0].id,
        target: nodes[i].id,
        fireWeight,
      });
    }
    if (nodes.length === 4) {
      edges.push({
        source: nodes[2].id,
        target: nodes[3].id,
        fireWeight: 0.3,
      });
    }
  } else {
    // Tier 0: root (index 0)
    // Middle tiers: rows of 3 islands; Final node: capstone Boss Gate converging from last tier
    const middleEnd = nodes.length - 1;
    const tierWidth = nodes.length >= 7 ? 3 : 2;
    const tiers: number[][] = [[0]];
    for (let idx = 1; idx < middleEnd; idx += tierWidth) {
      const tier: number[] = [];
      for (let k = idx; k < Math.min(middleEnd, idx + tierWidth); k++) {
        tier.push(k);
      }
      tiers.push(tier);
    }
    tiers.push([middleEnd]);

    for (let t = 1; t < tiers.length; t++) {
      const prevTier = tiers[t - 1];
      const currTier = tiers[t];
      currTier.forEach((targetIdx, pos) => {
        if (t === tiers.length - 1) {
          // Capstone Boss Gate converges from previous tier branches
          prevTier.forEach((srcIdx) => {
            edges.push({
              source: nodes[srcIdx].id,
              target: nodes[targetIdx].id,
              fireWeight,
            });
          });
        } else {
          const parentIdx = prevTier[pos % prevTier.length];
          edges.push({
            source: nodes[parentIdx].id,
            target: nodes[targetIdx].id,
            fireWeight,
          });
        }
      });
    }
  }

  // Generate flashcards if recall or cram mode is enabled
  const includeCards = settings.learningModes.recall || settings.learningModes.cram;
  const maxCards = includeCards
    ? Math.min(Math.max(4, settings.extraction.targetCardCount), nodes.length * 2)
    : 0;

  const flashcards: ModuleOutput["flashcards"] = [];
  for (let i = 0; i < maxCards; i++) {
    const node = nodes[i % nodes.length];
    const terms = extractKeyTerms(node.microLesson, 2);
    const keyTerm = terms[0] || node.title;
    const isSecondPass = i >= nodes.length;

    let front: string;
    if (subjectDomain === "conceptual" && !isSecondPass) {
      front = buildClozeText(node.microLesson.slice(0, 180), keyTerm);
    } else if (subjectDomain === "language") {
      front = isEnglish
        ? `Explain the usage and meaning of "${node.title}" in context.`
        : `Apa makna dan penggunaan istilah "${node.title}" dalam konteks kalimat?`;
    } else if (isSecondPass) {
      front = isEnglish
        ? `How is "${node.title}" applied in a concrete example?`
        : `Bagaimana penerapan nyata dari konsep "${node.title}"?`;
    } else {
      front = isEnglish
        ? `What is the core principle of "${node.title}"?`
        : `Apa prinsip inti dari "${node.title}"?`;
    }

    flashcards.push({
      id: `card-${i + 1}`,
      nodeId: node.id,
      front,
      back: isSecondPass ? node.workedExample : node.microLesson,
      hint: isEnglish
        ? `Focus on key term: ${keyTerm}`
        : `Ingat kata kunci: ${keyTerm}`,
    });
  }

  // Generate quizzes if quiz mode is enabled (respects quizQuestionCount & quizDifficulty)
  const includeQuizzes = settings.learningModes.quiz;
  const requestedQuizCount =
    settings.session?.quizQuestionCount ??
    settings.extraction.targetQuizCount ??
    10;
  const requestedQuizDifficulty: QuizDifficultySetting =
    settings.session?.quizDifficulty ?? "medium";
  const maxQuizzes = includeQuizzes
    ? Math.min(30, Math.max(3, requestedQuizCount))
    : 0;

  const quizzes = includeQuizzes
    ? generateOfflineQuizBatch({
        weakNodes: nodes.map((n) => ({
          id: n.id,
          title: n.title,
          microLesson: n.microLesson,
          workedExample: n.workedExample,
          masteryScore: 0,
        })),
        count: maxQuizzes,
        difficulty: requestedQuizDifficulty,
        language: settings.extraction.language,
        quizFormat: settings.extraction.quizFormat,
        subjectDomain,
      })
    : [];

  const summary =
    splitSentences(effectiveText).slice(0, 3).join(" ") ||
    `Modul "${title}" disusun secara adaptif menjadi ${nodes.length} simpul konsep berurutan beserta kartu active recall dan soal diagnosis.`;

  const cramSummary = nodes
    .map(
      (n) =>
        `• **${n.title}** (Bobot ${n.examWeight}/5): ${n.microLesson.slice(0, 150)}${
          n.microLesson.length > 150 ? "..." : ""
        }`
    )
    .join("\n");

  const acronym = nodes
    .slice(0, 5)
    .map((n) => n.title.trim().charAt(0).toUpperCase())
    .join("-");

  const mnemonics: ModuleOutput["mnemonics"] = [
    {
      concept: `Urutan Inti ${title}`,
      mnemonic: acronym || "P-K-A-E",
      explanation: nodes
        .slice(0, 5)
        .map((n) => `${n.title.trim().charAt(0).toUpperCase()} = ${n.title}`)
        .join(" · "),
    },
    {
      concept: "Kunci Anti-Miskonsepsi",
      mnemonic: "I-C-U (Inti – Contoh – Uji)",
      explanation:
        "Pahami Inti konsep, telusuri Contoh penerapan, lalu Uji tanpa melihat catatan.",
    },
  ];

  const output = sanitizeModuleOutput({
    title,
    summary,
    nodes,
    edges,
    flashcards,
    quizzes,
    cramSummary,
    mnemonics,
  });

  return ModuleOutputSchema.parse(output);
}

function resolveItemDifficulty(
  setting: QuizDifficultySetting,
  nodeMastery: number,
  index: number
): QuizDifficulty {
  if (setting === "easy" || setting === "medium" || setting === "hard") {
    return setting;
  }
  // Adaptive: weak nodes get easy->medium scaffolding, strong nodes get medium->hard HOTS
  if (nodeMastery < 0.45) {
    return index % 2 === 0 ? "easy" : "medium";
  }
  if (nodeMastery < 0.78) {
    return index % 3 === 0 ? "hard" : "medium";
  }
  return index % 4 === 0 ? "medium" : "hard";
}

export function generateOfflineQuizBatch(params: {
  weakNodes: {
    id: string;
    title: string;
    microLesson: string;
    workedExample?: string;
    masteryScore?: number;
  }[];
  count?: number;
  difficulty?: QuizDifficultySetting;
  existingQuestions?: string[];
  language: "id" | "en" | "bilingual";
  quizFormat:
    | "pilihan_ganda"
    | "benar_salah"
    | "esai"
    | "studi_kasus"
    | "campuran";
  subjectDomain?: SubjectDomainHint;
}): OfflineQuizItem[] {
  const {
    weakNodes,
    language,
    quizFormat,
    subjectDomain = "conceptual",
    difficulty = "medium",
    existingQuestions = [],
  } = params;
  const count = Math.min(100, Math.max(1, params.count ?? 5));
  const isEn = language === "en";
  const usedStems = new Set(
    existingQuestions.map((q) => q.trim().toLowerCase())
  );

  if (!Array.isArray(weakNodes) || weakNodes.length === 0) {
    return [];
  }

  const results: OfflineQuizItem[] = [];
  for (let i = 0; i < count; i++) {
    const node = weakNodes[i % weakNodes.length];
    const otherNodes = weakNodes.filter((n) => n.id !== node.id);
    const variant = Math.floor(i / weakNodes.length);
    const itemDifficulty = resolveItemDifficulty(
      difficulty,
      node.masteryScore ?? 0.3,
      i
    );

    let type: OfflineQuizItem["type"];
    if (quizFormat === "pilihan_ganda") {
      type = "pilihan_ganda";
    } else if (quizFormat === "benar_salah") {
      type = "benar_salah";
    } else if (quizFormat === "esai") {
      type = "esai";
    } else if (quizFormat === "studi_kasus") {
      type = "studi_kasus";
    } else {
      const cycle: OfflineQuizItem["type"][] =
        itemDifficulty === "hard"
          ? ["studi_kasus", "pilihan_ganda", "esai", "pilihan_ganda", "studi_kasus"]
          : itemDifficulty === "easy"
            ? ["pilihan_ganda", "benar_salah", "pilihan_ganda", "benar_salah", "esai"]
            : subjectDomain === "humanities"
              ? ["studi_kasus", "pilihan_ganda", "esai", "benar_salah", "studi_kasus"]
              : ["pilihan_ganda", "pilihan_ganda", "benar_salah", "studi_kasus", "esai"];
      type = cycle[i % cycle.length];
    }

    const coreSnippet = node.microLesson.slice(0, 140).trim();
    const exampleSnippet = (node.workedExample || node.microLesson)
      .slice(0, 140)
      .trim();

    let questionText = "";

    if (type === "pilihan_ganda") {
      const correct = variant % 2 === 1 && node.workedExample ? exampleSnippet : coreSnippet;
      const fallbackDistractors = [
        isEn
          ? `The opposite of "${node.title}" ignoring its core prerequisite.`
          : `Kebalikan dari prinsip ${node.title} tanpa mempertimbangkan prasyarat utamanya.`,
        isEn
          ? `A passive approach that bypasses the core mechanism of "${node.title}".`
          : `Pendekatan pasif yang mengabaikan mekanisme inti pada ${node.title}.`,
        isEn
          ? `A surface assumption that separates "${node.title}" from its core mechanism (case #${variant + 1}).`
          : `Asumsi permukaan yang memisahkan "${node.title}" dari syarat dan mekanisme utamanya.`,
      ];

      const candidateDistractors = [
        ...otherNodes.map((n) => n.microLesson.slice(0, 140).trim()),
        ...fallbackDistractors,
      ];
      const seenOpts = new Set<string>([correct.toLowerCase()]);
      const distractors: string[] = [];
      for (const cand of candidateDistractors) {
        if (distractors.length >= 3) break;
        const norm = cand.toLowerCase();
        if (!cand || seenOpts.has(norm)) continue;
        seenOpts.add(norm);
        distractors.push(cand);
      }
      while (distractors.length < 3) {
        distractors.push(
          isEn
            ? `Unrelated interpretation #${distractors.length + 1} for "${node.title}".`
            : `Interpretasi alternatif #${distractors.length + 1} yang tidak sesuai mekanisme "${node.title}".`
        );
      }

      const allOpts = [correct, ...distractors];
      const shift = i % 4;
      const rotated = [...allOpts.slice(shift), ...allOpts.slice(0, shift)];

      const stemsId: Record<QuizDifficulty, string[]> = {
        easy: [
          `Manakah definisi atau pernyataan dasar yang paling tepat mengenai "${node.title}"?`,
          `Identifikasi konsep inti yang menjadi ciri utama dari "${node.title}":`,
          `Pernyataan manakah yang secara langsung menjelaskan pengertian "${node.title}"?`,
        ],
        medium: [
          `Dalam penerapan standar, pernyataan manakah yang paling akurat mencerminkan cara kerja "${node.title}"?`,
          `Bagaimana "${node.title}" diterapkan secara tepat dibandingkan konsep terkait lainnya?`,
          `Manakah analisis penerapan yang benar terkait mekanisme "${node.title}"?`,
        ],
        hard: [
          `Analisis HOTS: Jika suatu kasus gagal memenuhi prinsip "${node.title}", simpulan diagnostik manakah yang paling tepat?`,
          `Evaluasi multi-langkah: Di antara skenario berikut, manakah yang secara kritis membuktikan berlakunya "${node.title}"?`,
          `Bandingkan dampak kesalahan penerapan "${node.title}" — manakah evaluasi yang paling akurat secara konseptual?`,
        ],
      };

      const stemsEn: Record<QuizDifficulty, string[]> = {
        easy: [
          `Which core statement most directly defines "${node.title}"?`,
          `Identify the foundational concept behind "${node.title}":`,
        ],
        medium: [
          `Which statement best reflects how "${node.title}" is applied in standard practice?`,
          `How does "${node.title}" operate when applied to a concrete problem?`,
        ],
        hard: [
          `Multi-step analysis: Which diagnostic conclusion best evaluates a failure in applying "${node.title}"?`,
          `Critical evaluation: Which reasoning accurately distinguishes "${node.title}" under edge conditions?`,
        ],
      };

      const pool = isEn ? stemsEn[itemDifficulty] : stemsId[itemDifficulty];
      questionText = pool[variant % pool.length];
      if (usedStems.has(questionText.toLowerCase())) {
        questionText = `${questionText} (Fokus #${i + 1})`;
      }
      usedStems.add(questionText.toLowerCase());

      results.push({
        id: `offline-quiz-${Date.now()}-${i + 1}`,
        nodeId: node.id,
        type: "pilihan_ganda",
        difficulty: itemDifficulty,
        question: questionText,
        options: rotated,
        correctAnswer: correct,
        explanation: `${node.title}: ${node.microLesson}`,
      });
    } else if (type === "benar_salah") {
      const opts = isEn ? ["True", "False"] : ["Benar", "Salah"];
      const isFalseStatement = variant % 2 === 0;
      questionText = isFalseStatement
        ? isEn
          ? `True or False: Mastering "${node.title}" only requires memorizing isolated terms without understanding its mechanism.`
          : `Benar atau Salah: Memahami "${node.title}" cukup dilakukan dengan menghafal istilah luarnya tanpa memahami mekanisme dasarnya.`
        : isEn
          ? `True or False: "${node.title}" relies on understanding its underlying principle and applying it accurately.`
          : `Benar atau Salah: Penerapan "${node.title}" yang tepat menuntut pemahaman atas prinsip dasar dan syarat berlakunya.`;
      if (usedStems.has(questionText.toLowerCase())) {
        questionText = `${questionText} (Butir #${i + 1})`;
      }
      usedStems.add(questionText.toLowerCase());

      results.push({
        id: `offline-quiz-${Date.now()}-${i + 1}`,
        nodeId: node.id,
        type: "benar_salah",
        difficulty: itemDifficulty,
        question: questionText,
        options: opts,
        correctAnswer: isFalseStatement ? opts[1] : opts[0],
        explanation: `Pembahasan ${node.title}: ${node.microLesson}`,
      });
    } else {
      const isCase = type === "studi_kasus";
      questionText = isCase
        ? isEn
          ? `Case Scenario (${itemDifficulty.toUpperCase()}): A practitioner misapplies "${node.title}" in a real context. Diagnose the root cause and propose a step-by-step fix.`
          : `Studi Kasus (${itemDifficulty === "hard" ? "HOTS" : "Analisis"}): Seseorang keliru menerapkan "${node.title}" dalam situasi nyata (kasus #${variant + 1}). Diagnosis akar kesalahannya dan susun perbaikan langkah demi langkah!`
        : isEn
          ? `Explain "${node.title}" in your own words and demonstrate one concrete application (#${variant + 1}).`
          : `Jelaskan inti konsep "${node.title}" dengan bahasa Anda sendiri beserta satu contoh penerapan konkretnya!`;
      if (usedStems.has(questionText.toLowerCase())) {
        questionText = `${questionText} (Skenario #${i + 1})`;
      }
      usedStems.add(questionText.toLowerCase());

      results.push({
        id: `offline-quiz-${Date.now()}-${i + 1}`,
        nodeId: node.id,
        type,
        difficulty: itemDifficulty,
        question: questionText,
        options: [],
        correctAnswer: node.workedExample
          ? `${node.microLesson} Contoh: ${node.workedExample}`
          : node.microLesson,
        explanation: `Kunci pembahasan ${node.title}: ${node.microLesson}`,
      });
    }
  }

  return results;
}

export function evaluateOfflineFeynman(params: {
  node: {
    title: string;
    microLesson: string;
    workedExample?: string;
  };
  prerequisites?: { title: string; masteryScore: number }[];
  explanation: string;
  rubricStrictness: "longgar" | "standar" | "ketat";
  tutorStyle: "socratic" | "langsung" | "analogi";
  language: "id" | "en" | "bilingual";
  subjectDomain?: SubjectDomainHint;
}): OfflineFeynmanResult {
  const {
    node,
    prerequisites = [],
    explanation,
    rubricStrictness,
    tutorStyle,
    language,
    subjectDomain,
  } = params;

  const passCutoff =
    rubricStrictness === "longgar" ? 65 : rubricStrictness === "ketat" ? 85 : 75;

  const refTerms = extractKeyTerms(
    `${node.title} ${node.microLesson} ${node.workedExample ?? ""}`,
    10
  ).map((t) => t.toLowerCase());

  const lowerExp = explanation.toLowerCase();
  const matchedTerms = refTerms.filter((t) => lowerExp.includes(t));
  const coverageRatio = refTerms.length > 0 ? matchedTerms.length / refTerms.length : 0.5;

  const wordCount = explanation.trim().split(/\s+/).filter(Boolean).length;
  const hasReasoning =
    /(karena|sehingga|akibat|menyebabkan|contoh|misal|artinya|sebab|therefore|because|example|means)/i.test(
      explanation
    );

  const depthScore = Math.min(30, wordCount * 1.4);
  const conceptScore = Math.min(55, coverageRatio * 70);
  const reasoningBonus = hasReasoning ? 15 : 4;

  const strictnessAdjustment =
    rubricStrictness === "ketat" ? -6 : rubricStrictness === "longgar" ? 6 : 0;

  const score = Math.min(
    98,
    Math.max(25, Math.round(depthScore + conceptScore + reasoningBonus + strictnessAdjustment))
  );
  const accuracy = Math.min(98, Math.max(30, Math.round(coverageRatio * 85 + (hasReasoning ? 15 : 5))));
  const passed = score >= passCutoff;

  const missingTerms = refTerms.filter((t) => !lowerExp.includes(t)).slice(0, 3);
  const weakPrereqs = prerequisites
    .filter((p) => p.masteryScore < 0.7 && !lowerExp.includes(p.title.toLowerCase().split(" ")[0]))
    .map((p) => p.title);

  const isEn = language === "en";

  const strengths: string[] = [];
  if (matchedTerms.length > 0) {
    strengths.push(
      isEn
        ? `Correctly anchored key ideas: ${matchedTerms.slice(0, 3).join(", ")}.`
        : `Sudah menyinggung elemen kunci: ${matchedTerms.slice(0, 3).join(", ")}.`
    );
  }
  if (hasReasoning) {
    strengths.push(
      isEn
        ? "Used clear cause-and-effect or concrete examples in your explanation."
        : "Sudah menyertakan alur sebab-akibat atau contoh konkret."
    );
  }
  if (strengths.length === 0) {
    strengths.push(
      isEn
        ? "Good initial effort explaining the concept in your own words."
        : "Upaya awal yang baik untuk menyusun penjelasan dengan bahasa sendiri."
    );
  }

  const logicGaps: string[] = [];
  if (!hasReasoning) {
    logicGaps.push(
      subjectDomain === "humanities"
        ? "Belum memperlihatkan alur Klaim → Bukti → Penalaran secara eksplisit."
        : isEn
          ? "Missing explicit cause-and-effect link or concrete example."
          : "Belum terlihat hubungan sebab-akibat atau contoh konkret yang membuktikan pemahaman."
    );
  }
  if (missingTerms.length > 0 && !passed) {
    logicGaps.push(
      isEn
        ? `Several core aspects have not yet been unpacked (${missingTerms.join(", ")}).`
        : `Beberapa aspek inti konsep belum dijelaskan secara tuntas (${missingTerms.join(", ")}).`
    );
  }
  if (wordCount < 18 && !passed) {
    logicGaps.push(
      isEn
        ? "Explanation is still too brief to verify deep understanding."
        : "Penjelasan masih terlalu singkat untuk menguji pemahaman mendalam."
    );
  }

  const socraticQuestion = passed
    ? isEn
      ? `Great mastery of "${node.title}"! If one core assumption in this concept changed unexpectedly, how would the outcome shift?`
      : `Pemahaman Anda tentang "${node.title}" sudah solid! Jika salah satu kondisi prasyaratnya berubah drastis, bagaimana dampak akhirnya?`
    : tutorStyle === "analogi"
      ? `Coba bayangkan menjelaskan "${node.title}" ke teman lewat analogi sehari-hari — bagian mana yang berperan seperti "${missingTerms[0] ?? "mekanisme utamanya"}" dan mengapa itu penting?`
      : `Jika seseorang bertanya *mengapa* "${node.title}" bekerja demikian (terkait aspek "${missingTerms[0] ?? "prinsip intinya"}"), bagaimana Anda menjelaskannya tanpa mengulang istilah definisi?`;

  const feedbackSummary = passed
    ? isEn
      ? `Strong explanation passing the ${rubricStrictness} rubric threshold (${score}/100).`
      : `Penjelasan Anda sudah jelas dan lolos ambang rubrik ${rubricStrictness} (${score}/100).`
    : tutorStyle === "langsung"
      ? `Skor ${score}/100 (target ${passCutoff}). Perjelas mekanisme sebab-akibat dan tutup celah logika di bawah sebelum lanjut.`
      : `Arah pemahaman sudah terbentuk (${score}/100), namun masih ada celah penting yang bisa Anda temukan lewat pertanyaan pemandu di bawah.`;

  return {
    score,
    accuracy,
    passed,
    strengths,
    logicGaps,
    missingPrerequisites: weakPrereqs,
    socraticQuestion,
    feedbackSummary,
  };
}

export type ExplainMode = "simpler" | "analogy" | "example" | "custom";

export interface OfflineExplainResult {
  markdown: string;
  keyTakeaway: string;
}

export function generateOfflineExplain(params: {
  topicTitle: string;
  content: string;
  userQuestion?: string;
  mode: ExplainMode;
  subjectDomain?: SubjectDomainHint;
  language?: "id" | "en" | "bilingual";
}): OfflineExplainResult {
  const {
    topicTitle,
    content,
    userQuestion,
    mode,
    subjectDomain = "auto",
    language = "id",
  } = params;

  const isEn = language === "en";
  const sentences = splitSentences(content);
  const coreIdea =
    sentences[0] ||
    content.trim().slice(0, 220) ||
    (isEn
      ? `${topicTitle} describes the core mechanism behind this concept.`
      : `${topicTitle} menjelaskan mekanisme inti di balik konsep ini.`);
  const secondIdea = sentences[1] || "";
  const terms = extractKeyTerms(`${topicTitle} ${content}`, 4);
  const keyTermList =
    terms.length > 0 ? terms.map((t) => `**${t}**`).join(", ") : `**${topicTitle}**`;

  if (mode === "analogy") {
    const analogyLine =
      subjectDomain === "programming"
        ? isEn
          ? `Think of **${topicTitle}** like a strict factory assembly line: every input passes through clear rules before producing an output.`
          : `Bayangkan **${topicTitle}** seperti jalur perakitan otomatis: setiap input melewati aturan langkah yang pasti sebelum menghasilkan output.`
        : subjectDomain === "stem"
          ? isEn
            ? `Think of **${topicTitle}** like a balanced scale: changing one variable immediately shifts the connected quantity in a predictable way.`
            : `Bayangkan **${topicTitle}** seperti timbangan yang terhubung: saat satu besaran diubah, besaran lain berubah secara terukur sesuai aturan.`
          : isEn
            ? `Think of **${topicTitle}** like building a house: you lock the core foundation first (${keyTermList}) before stacking higher details on top.`
            : `Bayangkan **${topicTitle}** seperti menyusun peta jalan: pahami titik utamanya dulu (${keyTermList}) sebelum menghubungkan cabang detail lainnya.`;

    return {
      keyTakeaway: isEn
        ? `Anchor ${topicTitle} to a concrete mental image.`
        : `Ikat ${topicTitle} pada gambaran sehari-hari agar mudah diingat.`,
      markdown: [
        isEn ? `### Everyday Analogy: ${topicTitle}` : `### Analogi Sederhana: ${topicTitle}`,
        analogyLine,
        "",
        isEn ? "**How it maps back to the concept:**" : "**Kaitannya dengan konsep asli:**",
        `- ${coreIdea}`,
        secondIdea ? `- ${secondIdea}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    };
  }

  if (mode === "example") {
    const exampleBlock = formatWorkedExampleByDomain(
      topicTitle,
      coreIdea,
      subjectDomain
    );
    return {
      keyTakeaway: isEn
        ? `Verify ${topicTitle} through a step-by-step concrete case.`
        : `Pahami ${topicTitle} lewat alur contoh nyata langkah demi langkah.`,
      markdown: [
        isEn ? `### Concrete Example: ${topicTitle}` : `### Contoh Nyata: ${topicTitle}`,
        exampleBlock,
        "",
        isEn
          ? `**Checklist to watch:** Focus on ${keyTermList} when applying this in exam questions.`
          : `**Poin penting saat mengerjakan soal:** Perhatikan peran ${keyTermList} agar tidak terjebak pengecoh.`,
      ].join("\n"),
    };
  }

  if (mode === "custom" && userQuestion?.trim()) {
    return {
      keyTakeaway: isEn
        ? `Direct answer focused on your question about ${topicTitle}.`
        : `Jawaban terfokus untuk pertanyaan Anda mengenai ${topicTitle}.`,
      markdown: [
        isEn
          ? `### Answer to: "${userQuestion.trim()}"`
          : `### Jawaban untuk: "${userQuestion.trim()}"`,
        isEn
          ? `In the context of **${topicTitle}**, the key principle is:`
          : `Dalam konteks **${topicTitle}**, prinsip utamanya adalah:`,
        `> ${coreIdea}`,
        secondIdea ? `\n${secondIdea}` : "",
        "",
        isEn
          ? `**Quick Tip:** Connect your question back to ${keyTermList}, then test yourself by restating the cause-and-effect in 1 sentence.`
          : `**Langkah Cepat:** Hubungkan pertanyaan Anda ke kata kunci ${keyTermList}, lalu coba sebutkan kembali hubungan sebab-akibatnya dalam 1 kalimat.`,
      ]
        .filter(Boolean)
        .join("\n"),
    };
  }

  // Default: "simpler"
  return {
    keyTakeaway: isEn
      ? `Core summary of ${topicTitle} in plain language.`
      : `Inti ${topicTitle} dalam bahasa sehari-hari.`,
    markdown: [
      isEn
        ? `### Plain-Language Breakdown: ${topicTitle}`
        : `### Penjelasan Bahasa Awam: ${topicTitle}`,
      isEn
        ? `In simple terms, **${topicTitle}** means:`
        : `Secara sederhana, **${topicTitle}** intinya adalah:`,
      `- **Inti Utama:** ${coreIdea}`,
      secondIdea ? `- **Detail Pendukung:** ${secondIdea}` : "",
      `- **Kata Kunci yang Wajib Diingat:** ${keyTermList}`,
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

export interface OfflineChatReplyResult {
  reply: string;
  suggestedFollowUps: string[];
}

export function generateOfflineChatReply(params: {
  moduleTitle: string;
  moduleSummary: string;
  sourceExcerpt?: string;
  nodeSummaries?: { title: string; summary: string }[];
  message: string;
  language?: "id" | "en" | "bilingual";
}): OfflineChatReplyResult {
  const {
    moduleTitle,
    moduleSummary,
    sourceExcerpt = "",
    nodeSummaries = [],
    message,
    language = "id",
  } = params;

  const isEn = language === "en";
  const qLower = message.toLowerCase();

  // 0. App creator, developer & social media inquiry
  if (
    /(siapa.*(buat|bikin|cipta|develop|pengembang|pembuat|pencipta|founder|owner|punya)|yang (nyiptain|menciptakan|bikin|buat|mengembangkan)|creator|developer|instagram|\big\b|tiktok|sosmed|sosial media)/i.test(
      qLower
    )
  ) {
    return {
      reply: isEn
        ? `> **Developer:** **Albertus Farel Raditia Lukito**\n> **Instagram:** [@albert_disini](https://www.instagram.com/albert_disini?utm_source=qr)\n> **TikTok:** [@ghost_hanma1](https://www.tiktok.com/@ghost_hanma1)\n\n**AlbetLearn.ai** was created and developed by **Albertus Farel Raditia Lukito** as an adaptive offline-first AI learning platform.`
        : `> **Developer:** **Albertus Farel Raditia Lukito**\n> **Instagram:** [@albert_disini](https://www.instagram.com/albert_disini?utm_source=qr)\n> **TikTok:** [@ghost_hanma1](https://www.tiktok.com/@ghost_hanma1)\n\nAplikasi **AlbetLearn.ai** diciptakan dan dikembangkan oleh **Albertus Farel Raditia Lukito** sebagai platform belajar AI adaptif offline-first.`,
      suggestedFollowUps: [
        "Jelaskan konsep utama modul ini",
        "Buat ringkasan 5 baris",
        "Beri contoh soal latihan",
      ],
    };
  }

  // 1. 5-line summary request
  if (/(ringkas|5 baris|rangkum|summary|summarize)/i.test(qLower)) {
    const lines = nodeSummaries
      .slice(0, 5)
      .map(
        (n, i) =>
          `${i + 1}. **${n.title}**: ${n.summary.slice(0, 120)}${
            n.summary.length > 120 ? "..." : ""
          }`
      );
    const body =
      lines.length > 0
        ? lines.join("\n")
        : splitSentences(`${moduleSummary} ${sourceExcerpt}`)
            .slice(0, 5)
            .map((s, i) => `${i + 1}. ${s}`)
            .join("\n");
    return {
      reply: [
        isEn
          ? `### 5-Line Summary: ${moduleTitle}`
          : `### Ringkasan 5 Baris: ${moduleTitle}`,
        body,
      ].join("\n\n"),
      suggestedFollowUps: [
        "Beri contoh soal",
        "Jelaskan konsep utama",
        "Apa kesalahan umum di materi ini?",
      ],
    };
  }

  // 2. Sample question request
  if (/(contoh soal|latihan|kuis|pertanyaan ujian|question|quiz)/i.test(qLower)) {
    const focusNode = nodeSummaries[0];
    const focusTitle = focusNode?.title ?? moduleTitle;
    const focusAnswer = focusNode?.summary ?? moduleSummary;
    return {
      reply: [
        isEn
          ? `### Practice Question: ${focusTitle}`
          : `### Contoh Soal Latihan: ${focusTitle}`,
        isEn
          ? `**Question:** Explain how **${focusTitle}** operates in practice and why ignoring its core prerequisite leads to errors.`
          : `**Soal:** Jelaskan cara kerja **${focusTitle}** dalam penerapan nyata serta dampak yang muncul jika prinsip dasarnya diabaikan!`,
        "",
        isEn ? "**Key Answer Guide:**" : "**Kunci Pembahasan Singkat:**",
        `> ${focusAnswer.slice(0, 260)}`,
      ].join("\n"),
      suggestedFollowUps: [
        "Buat ringkasan 5 baris",
        "Jelaskan dengan analogi sederhana",
        "Tanya soal yang lebih sulit",
      ],
    };
  }

  // 3. Match user query against nodes or source excerpt
  const queryTerms = extractKeyTerms(message, 5).map((t) => t.toLowerCase());
  const matchedNode = nodeSummaries.find((n) =>
    queryTerms.some(
      (t) =>
        n.title.toLowerCase().includes(t) || n.summary.toLowerCase().includes(t)
    )
  );

  if (matchedNode) {
    return {
      reply: [
        `### ${matchedNode.title}`,
        `> **Inti:** ${matchedNode.summary}`,
        "",
        isEn
          ? `This concept sits inside **${moduleTitle}**. Try restating it in your own words or turning it into a Cloze flashcard.`
          : `Konsep ini adalah bagian kunci dari modul **${moduleTitle}**. Coba uji pemahamanmu dengan membuat 1 kartu recall atau menjelaskan ulang tanpa melihat catatan.`,
      ].join("\n"),
      suggestedFollowUps: [
        "Beri contoh soal",
        "Buat ringkasan 5 baris",
        "Jelaskan lebih sederhana",
      ],
    };
  }

  // 4. General core concept explanation
  const topNodes = nodeSummaries
    .slice(0, 3)
    .map((n) => `- **${n.title}**: ${n.summary.slice(0, 140)}`)
    .join("\n");

  return {
    reply: [
      isEn
        ? `### Core Concept Overview: ${moduleTitle}`
        : `### Penjelasan Konsep Utama: ${moduleTitle}`,
      `> **Inti:** ${moduleSummary}`,
      topNodes ? `\n${topNodes}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
    suggestedFollowUps: [
      "Buat ringkasan 5 baris",
      "Beri contoh soal",
      "Apa hubungan antar konsepnya?",
    ],
  };
}

export interface OfflinePodcastResult {
  title: string;
  estimatedMinutes: number;
  segments: {
    id: string;
    title: string;
    summaryPoints: string[];
    lines: {
      id: string;
      speaker: "Host" | "Mentor";
      text: string;
    }[];
  }[];
}

export function generateOfflinePodcastScript(params: {
  moduleTitle: string;
  moduleSummary: string;
  nodes: { title: string; microLesson: string; workedExample?: string }[];
  language?: "id" | "en" | "bilingual";
  style?: "makima_host" | "classic_duo";
}): OfflinePodcastResult {
  const {
    moduleTitle,
    moduleSummary,
    nodes,
    language = "id",
    style = "makima_host",
  } = params;
  const isEn = language === "en";
  const isMakimaHost = style === "makima_host";
  const picked = nodes.slice(0, 4);

  const segments: OfflinePodcastResult["segments"] = [
    {
      id: "seg-intro",
      title: isEn
        ? "Opening & Big Picture"
        : isMakimaHost
          ? "Sapaan Studio Makima & Peta Besar"
          : "Pembukaan & Gambaran Besar",
      summaryPoints: [
        moduleTitle,
        moduleSummary.slice(0, 110) + (moduleSummary.length > 110 ? "..." : ""),
      ],
      lines: isMakimaHost
        ? [
            {
              id: "l-intro-1",
              speaker: "Host",
              text: isEn
                ? `Welcome to AlbetLearn Live Studio with me, Makima! Relax your shoulders, grab a drink, and let's unpack "${moduleTitle}" together without any exam stress.`
                : `Halo, selamat datang di Studio Podcast AlbetLearn bareng aku, Makima! Sini santai dulu, tarik napas, jangan pasang muka tegang gitu dong. Hari ini kita bedah "${moduleTitle}" pelan-pelan biar langsung nyantol di kepala.`,
            },
            {
              id: "l-intro-2",
              speaker: "Mentor",
              text: isEn
                ? `Honestly Makima, the syllabus for "${moduleTitle}" looks intimidating. Can you give us the big picture in plain language first?`
                : `Jujur nih Makima, pas lihat materi "${moduleTitle}" bawaannya pengin rebahan dulu. Gambaran besarnya biar gampang kebayang itu kayak gimana sih?`,
            },
            {
              id: "l-intro-3",
              speaker: "Host",
              text: isEn
                ? `Haha, no napping on my watch! Think of it like a city map before zooming into tiny alleys. Simply put: ${moduleSummary}`
                : `Hehe, ketahuan kan mau kabur rebahan. Tenang, aku jelasin kayak lihat peta kota dari atas dulu biar nggak nyasar. Inti besarnya begini: ${moduleSummary}`,
            },
          ]
        : [
            {
              id: "l-intro-1",
              speaker: "Host",
              text: isEn
                ? `Welcome back to AlbetLearn Podcast! Today we're unpacking "${moduleTitle}". Honestly, at first glance this topic feels pretty dense. Where should we start?`
                : `Halo pendengar AlbetLearn Podcast! Hari ini kita bakal ngobrol santai soal "${moduleTitle}". Jujur, kalau baca teks panjangnya lumayan bikin pusing ya. Mulai dari mana dulu nih, Mentor?`,
            },
            {
              id: "l-intro-2",
              speaker: "Mentor",
              text: isEn
                ? `Great question! Think of it like looking at a city map before zooming into street level. In short: ${moduleSummary}`
                : `Pertanyaan bagus! Bayangkan seperti melihat peta kota dulu sebelum masuk ke gang kecil. Intinya begini: ${moduleSummary}`,
            },
          ],
    },
  ];

  picked.forEach((node, idx) => {
    const cleanLesson = node.microLesson.replace(/\s+/g, " ").trim();
    const cleanExample = (node.workedExample || "").replace(/\s+/g, " ").trim();
    segments.push({
      id: `seg-${idx + 1}`,
      title: `${idx + 1}. ${node.title}`,
      summaryPoints: [
        cleanLesson.slice(0, 120) + (cleanLesson.length > 120 ? "..." : ""),
        cleanExample
          ? cleanExample.slice(0, 110) + (cleanExample.length > 110 ? "..." : "")
          : isEn
            ? `Real-world mental model for ${node.title}`
            : `Analogi & penerapan nyata ${node.title}`,
      ],
      lines: isMakimaHost
        ? [
            {
              id: `l-${idx + 1}-1`,
              speaker: "Mentor",
              text: isEn
                ? `Okay, next up is "${node.title}". Why do so many people get tangled up on this part during tests?`
                : `Oke lanjut ke "${node.title}" nih. Kenapa sih banyak orang sering ketuker atau malah nge-blank pas bagian ini keluar di soal?`,
            },
            {
              id: `l-${idx + 1}-2`,
              speaker: "Host",
              text: isEn
                ? `Because people try to memorize the jargon instead of the logic! Listen closely, the heart of "${node.title}" is actually super clean: ${cleanLesson}`
                : `Soalnya kebanyakan orang langsung hafal istilah rumitnya tanpa paham logikanya. Sini dengerin baik-baik ya, inti dari "${node.title}" itu sebenarnya rapi banget: ${cleanLesson}`,
            },
            {
              id: `l-${idx + 1}-3`,
              speaker: "Mentor",
              text: isEn
                ? `Ooh, that clicks way better! Got a fun real-life analogy so it stays glued in memory?`
                : `Wih, langsung agak terang nih! Biar makin lengket di ingatan, ada contoh nyata atau analogi santainya nggak, Makima?`,
            },
            {
              id: `l-${idx + 1}-4`,
              speaker: "Host",
              text: cleanExample
                ? isEn
                  ? `Of course I do! Picture this everyday case: ${cleanExample}. See? Way less scary than a textbook paragraph.`
                  : `Pasti ada dong, buat kamu apa sih yang nggak. Coba bayangkan contoh ini: ${cleanExample}. Nah, jauh lebih ramah di otak daripada paragraf buku tebal, kan?`
                : isEn
                  ? `Think of "${node.title}" like learning your favorite song chorus—once you feel the rhythm of the core idea, every verse falls into place effortlessly.`
                  : `Bayangkan "${node.title}" itu kayak menghafal reff lagu favoritmu: sekali kamu tangkap irama logika dasarnya, detail lainnya bakal ikut mengalir sendiri tanpa perlu dihafal kaku.`,
            },
          ]
        : [
            {
              id: `l-${idx + 1}-1`,
              speaker: "Host",
              text: isEn
                ? `Now let's tackle "${node.title}". Why do learners often get tripped up by this part?`
                : `Sekarang kita masuk ke bagian "${node.title}". Bagian ini sering banget bikin ketuker saat ujian, sebenarnya cara kerja intinya gimana sih?`,
            },
            {
              id: `l-${idx + 1}-2`,
              speaker: "Mentor",
              text: isEn
                ? `Here is the key idea: ${cleanLesson}`
                : `Kuncinya sederhana kok: ${cleanLesson}`,
            },
            {
              id: `l-${idx + 1}-3`,
              speaker: "Host",
              text: isEn
                ? `Wait, could you give a concrete real-life example so it sticks faster?`
                : `Biar makin nempel di kepala, ada analogi atau contoh nyata yang gampang dibayangin nggak?`,
            },
            {
              id: `l-${idx + 1}-4`,
              speaker: "Mentor",
              text: cleanExample
                ? isEn
                  ? `Sure! Look at this example: ${cleanExample}`
                  : `Ada banget! Coba bayangkan contoh ini: ${cleanExample}`
                : isEn
                  ? `Think of "${node.title}" like training a muscle: short, focused repetitions beat cramming everything in one night.`
                  : `Bayangkan "${node.title}" seperti menyusun pondasi rumah: kalau prinsip dasarnya kokoh, konsep lanjutannya bakal jauh lebih mudah dipahami.`,
            },
          ],
    });
  });

  segments.push({
    id: "seg-outro",
    title: isEn ? "Quick Recap & Action Step" : "Penutup & Langkah Praktik",
    summaryPoints: [
      isEn
        ? "Recap the core connections without looking at notes"
        : "Uji ulang inti materi tanpa melihat catatan",
      isEn
        ? "Continue to Blurting or Active Recall FSRS"
        : "Lanjut ke mode Blurting atau Active Recall FSRS",
    ],
    lines: isMakimaHost
      ? [
          {
            id: "l-outro-1",
            speaker: "Mentor",
            text: isEn
              ? `That actually makes so much more sense now, Makima! What's our best next move right after listening?`
              : `Wah, ternyata kalau dibahas bareng Makima pakai analogi begini langsung kebayang jelas ya! Habis dengerin ini, langkah paling ampuh buat ngunci ingatan apa nih?`,
          },
          {
            id: "l-outro-2",
            speaker: "Host",
            text: isEn
              ? `Jump straight into Blurting Mode for 3 minutes and write down everything you remember from "${moduleTitle}"—or hop over to Podcast Interaktif so we can quiz each other live!`
              : `Langsung buka tab Blurting selama 3 menit, tulis semua yang kamu ingat tentang "${moduleTitle}" tanpa menyontek — atau pindah ke Podcast Interaktif biar kita tanya jawab santai bareng aku!`,
          },
        ]
      : [
          {
            id: "l-outro-1",
            speaker: "Host",
            text: isEn
              ? `That actually makes so much more sense now! What's our best next move right after listening?`
              : `Wah, ternyata kalau dibahas pakai analogi begini langsung kebayang jelas ya! Habis dengerin ini, langkah paling ampuh buat ngunci ingatan apa nih?`,
          },
          {
            id: "l-outro-2",
            speaker: "Mentor",
            text: isEn
              ? `Jump straight into Blurting Mode for 3 minutes and write down everything you remember from "${moduleTitle}"—that locks it into long-term memory!`
              : `Langsung buka tab Blurting selama 3 menit, lalu tulis semua hal yang barusan kita obrolin tentang "${moduleTitle}" tanpa menyontek. Dijamin langsung nempel!`,
          },
        ],
  });

  return {
    title: isEn
      ? `Podcast Deep Dive: ${moduleTitle}`
      : `Podcast Santai: ${moduleTitle}`,
    estimatedMinutes: Math.max(3, Math.min(5, segments.length)),
    segments,
  };
}

export interface OfflineBlurtingResult {
  score: number;
  summaryFeedback: string;
  alreadyCorrect: string[];
  needsDeepening: string[];
  missedConcepts: {
    concept: string;
    explanation: string;
    flashcardFront: string;
    flashcardBack: string;
  }[];
}

export function evaluateOfflineBlurting(params: {
  topicTitle: string;
  targetNodes: { title: string; microLesson: string; workedExample?: string }[];
  userText: string;
  language?: "id" | "en" | "bilingual";
}): OfflineBlurtingResult {
  const { topicTitle, targetNodes, userText, language = "id" } = params;
  const isEn = language === "en";
  const lowerInput = userText.toLowerCase();

  const alreadyCorrect: string[] = [];
  const needsDeepening: string[] = [];
  const missedConcepts: OfflineBlurtingResult["missedConcepts"] = [];

  for (const node of targetNodes) {
    const terms = extractKeyTerms(
      `${node.title} ${node.microLesson}`,
      6
    ).map((t) => t.toLowerCase());
    const matched = terms.filter((t) => lowerInput.includes(t));
    const ratio = terms.length > 0 ? matched.length / terms.length : 0;

    if (ratio >= 0.45) {
      alreadyCorrect.push(
        isEn
          ? `${node.title}: You accurately recalled key ideas (${matched.slice(0, 3).join(", ")}).`
          : `${node.title}: Anda sudah menangkap poin kuncinya (${matched.slice(0, 3).join(", ")}).`
      );
    } else if (ratio > 0) {
      needsDeepening.push(
        isEn
          ? `${node.title}: Partially recalled (${matched.join(", ")}), expand on the core mechanism: ${node.microLesson.slice(0, 120)}`
          : `${node.title}: Baru tersentuh sebagian (${matched.join(", ")}); perdalam mekanisme intinya: ${node.microLesson.slice(0, 120)}`
      );
    } else {
      missedConcepts.push({
        concept: node.title,
        explanation: node.microLesson,
        flashcardFront: isEn
          ? `Explain the core principle of "${node.title}" (${topicTitle})`
          : `Apa prinsip inti dan cara kerja dari "${node.title}"?`,
        flashcardBack: node.microLesson,
      });
    }
  }

  const realCorrectCount = alreadyCorrect.length;
  const total = Math.max(1, targetNodes.length);
  const rawScore = Math.round(
    ((realCorrectCount * 1 + needsDeepening.length * 0.5) / total) * 100
  );
  const score = Math.min(100, Math.max(realCorrectCount === 0 && needsDeepening.length === 0 ? 10 : 15, rawScore));

  if (alreadyCorrect.length === 0 && userText.trim().length >= 30) {
    alreadyCorrect.push(
      isEn
        ? `Good active retrieval effort on ${topicTitle} from a blank page.`
        : `Upaya memanggil ingatan mandiri untuk "${topicTitle}" sudah mulai terbentuk.`
    );
  }

  return {
    score,
    summaryFeedback: isEn
      ? `You recalled ${realCorrectCount} core concepts clearly, with ${needsDeepening.length} to deepen and ${missedConcepts.length} missed items ready for Flashcards.`
      : `Anda sudah mengingat ${realCorrectCount} konsep dengan baik, ${needsDeepening.length} perlu diperdalam, dan ${missedConcepts.length} konsep terlewat siap dijadikan Flashcard.`,
    alreadyCorrect,
    needsDeepening,
    missedConcepts,
  };
}

export interface OfflineEssayRubricResult {
  overallScore: number;
  passed: boolean;
  conceptAccuracy: { score: number; feedback: string };
  pointCompleteness: { score: number; feedback: string };
  applicationExample: { score: number; feedback: string };
  specificFeedback: string;
  modelAnswerHighlights: string[];
}

export function evaluateOfflineEssayRubric(params: {
  question: string;
  expectedAnswer: string;
  explanation: string;
  userAnswer: string;
  language?: "id" | "en" | "bilingual";
}): OfflineEssayRubricResult {
  const { expectedAnswer, explanation, userAnswer, language = "id" } = params;
  const isEn = language === "en";
  const lower = userAnswer.toLowerCase();
  const wordCount = userAnswer.trim().split(/\s+/).filter(Boolean).length;

  const refTerms = extractKeyTerms(`${expectedAnswer} ${explanation}`, 8).map(
    (t) => t.toLowerCase()
  );
  const matched = refTerms.filter((t) => lower.includes(t));
  const coverage = refTerms.length > 0 ? matched.length / refTerms.length : 0.5;

  const hasExample =
    /(contoh|misal|seperti|kasus|ketika|saat|penerapan|example|instance|scenario|when|case)/i.test(
      userAnswer
    );
  const hasReasoning =
    /(karena|sehingga|akibat|menyebabkan|artinya|maka|because|therefore|leads to|means)/i.test(
      userAnswer
    );

  const conceptScore = Math.min(
    100,
    Math.max(20, Math.round(coverage * 75 + (hasReasoning ? 22 : 8)))
  );
  const completenessScore = Math.min(
    100,
    Math.max(20, Math.round(coverage * 60 + Math.min(38, wordCount * 1.1)))
  );
  const exampleScore = Math.min(
    100,
    Math.max(20, hasExample ? 82 + Math.min(15, matched.length * 4) : 45)
  );

  const overallScore = Math.round(
    conceptScore * 0.4 + completenessScore * 0.35 + exampleScore * 0.25
  );
  const missingTerms = refTerms.filter((t) => !lower.includes(t)).slice(0, 3);

  return {
    overallScore,
    passed: overallScore >= 70,
    conceptAccuracy: {
      score: conceptScore,
      feedback:
        conceptScore >= 75
          ? isEn
            ? "Core concept terminology and causal logic are accurate."
            : "Ketepatan istilah konsep dan alur sebab-akibat sudah kuat."
          : isEn
            ? `Anchor your explanation tighter around core ideas: ${missingTerms.join(", ") || "key mechanism"}.`
            : `Pertegas konsep inti terutama terkait: ${missingTerms.join(", ") || "mekanisme utama"}.`,
    },
    pointCompleteness: {
      score: completenessScore,
      feedback:
        completenessScore >= 75
          ? isEn
            ? "Answer covers the main rubric points thoroughly."
            : "Cakupan poin jawaban sudah lengkap dan terstruktur."
          : isEn
            ? "Add 1–2 supporting points to make the reasoning more complete."
            : "Tambahkan 1–2 poin pendukung agar argumen lebih utuh dan tidak melompat.",
    },
    applicationExample: {
      score: exampleScore,
      feedback: hasExample
        ? isEn
          ? "Concrete example/application is clearly integrated."
          : "Sudah menyertakan contoh/penerapan nyata yang membantu verifikasi pemahaman."
        : isEn
          ? "Include one concrete case or real-world example to earn full marks."
          : "Sertakan 1 contoh kasus atau penerapan nyata agar skor rubrik maksimal.",
    },
    specificFeedback:
      overallScore >= 70
        ? isEn
          ? "Solid essay response! To push closer to 100, sharpen any missing key terms and connect your example explicitly to the underlying principle."
          : "Jawaban uraian Anda sudah baik dan lulus ambang rubrik! Untuk skor lebih maksimal, pertajam istilah kunci yang belum disebut dan kaitkan contoh langsung ke prinsip dasarnya."
        : isEn
          ? `Revise your answer by explaining ${missingTerms.join(", ") || "the main cause-effect mechanism"} and adding a concrete example.`
          : `Perbaiki jawaban dengan menegaskan mekanisme sebab-akibat (${missingTerms.join(", ") || "poin inti"}) serta menambahkan 1 contoh penerapan konkret.`,
    modelAnswerHighlights: splitSentences(`${expectedAnswer} ${explanation}`).slice(
      0,
      3
    ),
  };
}
