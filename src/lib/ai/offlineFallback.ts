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
]);

function splitSentences(text: string): string[] {
  return text
    .replace(/\r\n/g, "\n")
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= 18);
}

function extractKeyTerms(text: string, limit = 6): string[] {
  const counts = new Map<string, number>();
  const words = text
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w.toLowerCase()));

  for (const word of words) {
    const key = word.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, limit)
    .map(([w]) => w.charAt(0).toUpperCase() + w.slice(1));
}

function makeTitleFromText(text: string, sourceName?: string): string {
  const firstLine = text
    .split(/\n/)
    .map((l) => l.replace(/^#+\s*/, "").trim())
    .find((l) => l.length >= 4 && l.length <= 90);
  if (firstLine) return firstLine;
  if (sourceName) {
    return sourceName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
  }
  const terms = extractKeyTerms(text, 3);
  return terms.length > 0 ? `Ringkasan Materi: ${terms.join(" & ")}` : "Modul Belajar Adaptif";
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

  const effectiveText =
    rawText.length >= 20
      ? rawText
      : `Catatan visual dari ${sourceName || "gambar catatan"}. Materi ini mencakup konsep inti, definisi utama, hubungan sebab-akibat antar bagian, penerapan praktis pada soal ujian, dan poin evaluasi pemahaman mandiri.`;

  const isEnglish = settings.extraction.language === "en";
  const title = makeTitleFromText(effectiveText, sourceName);

  // Split into sections by paragraphs/headings first, falling back to sentence groups
  const rawBlocks = effectiveText
    .split(/\n{2,}|(?=^#{1,3}\s)/m)
    .map((b) => b.replace(/\s+/g, " ").trim())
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
    const baseTerm = extractKeyTerms(effectiveText, 4)[chunks.length] || `Topik ${chunks.length + 1}`;
    chunks.push(
      `Pendalaman konsep ${baseTerm} dalam konteks ${title} beserta penerapannya pada situasi ujian.`
    );
  }

  const nodes = chunks.map((chunk, idx) => {
    const terms = extractKeyTerms(chunk, 3);
    const headingMatch = chunk.match(/^#+\s*([^.\n]{4,60})/);
    const nodeTitle =
      headingMatch?.[1]?.trim() ||
      (terms.length >= 2
        ? `${terms[0]} & ${terms[1]}`
        : terms[0] || `${isEnglish ? "Concept" : "Konsep"} ${idx + 1}`);

    const blockSentences = splitSentences(chunk);
    const microLesson =
      settings.extraction.depth === "ringkas"
        ? (blockSentences.slice(0, 2).join(" ") || chunk.slice(0, 240))
        : (blockSentences.slice(0, 4).join(" ") || chunk.slice(0, 420));

    const exampleSnippet =
      blockSentences[blockSentences.length - 1] || chunk.slice(0, 200);

    return {
      id: `node-${idx + 1}`,
      title: nodeTitle.slice(0, 72),
      microLesson,
      workedExample: formatWorkedExampleByDomain(
        nodeTitle,
        exampleSnippet,
        subjectDomain
      ),
      examWeight: idx === 0 || idx === chunks.length - 1 ? 5 : ((idx % 3) + 3),
      mastery: 0,
    };
  });

  // Build acyclic prerequisite DAG (foundation -> branching -> synthesis)
  const edges: ModuleOutput["edges"] = [];
  const defaultFire = settings.cognitive
    ? Number((settings.cognitive.fireCreditWeight / 100).toFixed(2))
    : 0.35;

  for (let i = 1; i < nodes.length; i++) {
    const prereqIndex = i <= 2 ? 0 : Math.max(0, i - 2);
    edges.push({
      source: nodes[prereqIndex].id,
      target: nodes[i].id,
      fireWeight: Math.min(1, Math.max(0.2, defaultFire)),
    });
    if (i >= 3 && i - 1 !== prereqIndex) {
      edges.push({
        source: nodes[i - 1].id,
        target: nodes[i].id,
        fireWeight: 0.3,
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
  quizFormat: "pilihan_ganda" | "esai" | "campuran";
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
  const count = Math.min(30, Math.max(1, params.count ?? 5));
  const isEn = language === "en";
  const usedStems = new Set(
    existingQuestions.map((q) => q.trim().toLowerCase())
  );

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
    } else if (quizFormat === "esai") {
      type =
        itemDifficulty === "hard" || i % 2 === 1 ? "studi_kasus" : "esai";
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
      const distractors = [
        otherNodes[variant % Math.max(1, otherNodes.length)]?.microLesson
          .slice(0, 140)
          .trim() ||
          `Kebalikan dari prinsip ${node.title} tanpa mempertimbangkan prasyarat utamanya.`,
        otherNodes[(variant + 1) % Math.max(1, otherNodes.length)]?.microLesson
          .slice(0, 140)
          .trim() ||
          `Pendekatan pasif yang mengabaikan mekanisme inti pada ${node.title}.`,
        isEn
          ? `A surface assumption that separates "${node.title}" from its core mechanism (case #${variant + 1}).`
          : `Asumsi permukaan yang memisahkan "${node.title}" dari syarat dan mekanisme utamanya.`,
      ];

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
