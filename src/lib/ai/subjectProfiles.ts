import type { SubjectDomain } from "@/lib/db/dexie";

export interface SubjectProfileDefinition {
  id: SubjectDomain;
  label: string;
  shortLabel: string;
  description: string;
  ingestPrompt: string;
  quizPrompt: string;
  feynmanPrompt: string;
}

export const SUBJECT_PROFILES: Record<SubjectDomain, SubjectProfileDefinition> = {
  auto: {
    id: "auto",
    label: "Deteksi Otomatis",
    shortLabel: "Auto",
    description: "Otomatis mendeteksi bidang materi dari isi teks/dokumen.",
    ingestPrompt:
      "Sesuaikan format penjelasan, contoh, flashcard, dan kuis dengan karakter disiplin ilmu materi.",
    quizPrompt: "Sesuaikan tipe soal dengan sifat materi sumber.",
    feynmanPrompt: "Nilai kejelasan mekanisme dan alur logika penjelasan.",
  },
  stem: {
    id: "stem",
    label: "Eksakta & Hitungan",
    shortLabel: "STEM",
    description: "Rumus LaTeX, worked example bertahap, & syarat pakai rumus.",
    ingestPrompt: [
      "Domain STEM (Eksakta & Hitungan):",
      "- Tulis semua persamaan dan rumus menggunakan format LaTeX inline ($...$) dan blok ($$...$$).",
      "- workedExample WAJIB berbentuk penyelesaian langkah demi langkah (Diketahui → Rumus & Syarat Berlaku → Substitusi → Hasil & Satuan).",
      "- Flashcards wajib menguji rumus kunci DAN syarat/asumsi kapan rumus boleh dipakai.",
    ].join("\n"),
    quizPrompt:
      "Sertakan soal hitungan bertahap, analisis satuan/batas syarat rumus, dan pengecoh dari kesalahan aljabar/asumsi umum. Gunakan LaTeX ($...$ / $$...$$).",
    feynmanPrompt:
      "Evaluasi ketepatan hukum/rumus, pemahaman fisis/matematis di balik variabel, serta syarat berlakunya persamaan.",
  },
  programming: {
    id: "programming",
    label: "Pemrograman & IT",
    shortLabel: "Coding",
    description: "Blok kode sintaksis, code tracing, dan soal debugging.",
    ingestPrompt: [
      "Domain PEMROGRAMAN & IT:",
      "- Gunakan fenced code blocks (```ts, ```py, ```sql, dll.) pada microLesson dan workedExample.",
      "- workedExample harus memuat contoh kode kerja + penjelasan eksekusi baris demi baris (tracing).",
      "- Quizzes fokus pada code tracing (memprediksi output), debugging (menemukan bug), dan kompleksitas/arsitektur.",
    ].join("\n"),
    quizPrompt:
      "Buat soal code tracing (prediksi output potongan kode) dan debugging (temukan bug & perbaikan) menggunakan blok kode Markdown.",
    feynmanPrompt:
      "Nilai ketepatan alur eksekusi, edge cases, struktur data/algoritma, dan jelaskan celah logika implementasi tanpa memberi solusi kode utuh.",
  },
  conceptual: {
    id: "conceptual",
    label: "Konseptual & Hafalan",
    shortLabel: "Konsep",
    description: "Kartu Cloze Deletion {{kata_kunci}}, mnemonik kuat & peta hierarki.",
    ingestPrompt: [
      "Domain KONSEPTUAL & HAFALAN (Biologi, Kedokteran, Sejarah, Hukum dasar, Psikologi):",
      "- Susun DAG sebagai peta hierarki / hubungan sebab-akibat yang tegas.",
      "- Flashcards WAJIB banyak memakai format Cloze Deletion dengan tanda kurung kurawal ganda, contoh: 'Proses penguatan sinapsis akibat aktivasi berulang disebut {{Long-Term Potentiation (LTP)}}.'",
      "- Buat mnemonics yang kreatif, singkat, dan sangat mudah diingat.",
    ].join("\n"),
    quizPrompt:
      "Fokus membedakan konsep yang mirip/sering tertukar dan hubungan sebab-akibat hierarkis.",
    feynmanPrompt:
      "Uji apakah pelajar benar-benar memahami mekanisme dan perbedaan antarkonsep, bukan sekadar menghafal definisi permukaan.",
  },
  language: {
    id: "language",
    label: "Bahasa Asing",
    shortLabel: "Bahasa",
    description: "Kosakata + konteks kalimat, terjemahan, & audio pelafalan TTS.",
    ingestPrompt: [
      "Domain BAHASA ASING:",
      "- Setiap node membahas kelompok kosakata, pola tata bahasa (grammar pattern), atau ekspresi situasional lengkap dengan contoh kalimat alami + terjemahan.",
      "- Flashcards: sisi depan memuat frasa/kalimat target atau Cloze Deletion {{kata}} dalam konteks kalimat; sisi belakang memuat arti, nuansa pemakaian, dan catatan pelafalan.",
      "- Quizzes: uji pemilihan kata yang tepat dalam konteks kalimat dan koreksi tata bahasa.",
    ].join("\n"),
    quizPrompt:
      "Uji ketepatan penggunaan kosakata/tata bahasa di dalam kalimat alami serta deteksi kesalahan terjemahan literal.",
    feynmanPrompt:
      "Nilai ketepatan nuansa makna, konteks pemakaian kalimat, dan pola tata bahasa yang dijelaskan pelajar.",
  },
  humanities: {
    id: "humanities",
    label: "Sosial, Bisnis & Esai",
    shortLabel: "Sosial",
    description: "Studi kasus nyata & rubrik argumen Klaim → Bukti → Penalaran.",
    ingestPrompt: [
      "Domain SOSIAL, BISNIS, EKONOMI & ESAI:",
      "- microLesson tekankan kerangka berpikir, teori utama, trade-off, dan implikasi praktis.",
      "- workedExample sajikan sebagai mini studi kasus nyata (Konteks → Analisis → Keputusan).",
      "- Quizzes banyak memakai tipe 'studi_kasus' dan 'esai' yang menguji argumen terstruktur (Klaim → Bukti → Penalaran).",
    ].join("\n"),
    quizPrompt:
      "Prioritaskan soal studi kasus kontekstual dan esai analitis yang menuntut struktur argumen Klaim → Bukti → Penalaran.",
    feynmanPrompt:
      "Evaluasi secara khusus struktur argumen pelajar menggunakan rubrik: (1) Klaim utama jelas, (2) Bukti/contoh mendukung, (3) Penalaran kausal logis dan mempertimbangkan sudut pandang/risiko.",
  },
};

export const SUBJECT_DOMAIN_ORDER: SubjectDomain[] = [
  "auto",
  "stem",
  "programming",
  "conceptual",
  "language",
  "humanities",
];

/**
 * Lightweight deterministic detector for subject domain when user selects "auto".
 */
export function detectSubjectDomain(
  text: string
): Exclude<SubjectDomain, "auto"> {
  const sample = text.slice(0, 12_000);
  if (!sample.trim()) return "conceptual";

  const scores: Record<Exclude<SubjectDomain, "auto">, number> = {
    stem: 0,
    programming: 0,
    conceptual: 1,
    language: 0,
    humanities: 0,
  };

  // Programming indicators
  const progMatches = sample.match(
    /(```|\bfunction\b|\bconst\b|\breturn\b|\bclass\b|\bimport\b|\bSELECT\b|\bFROM\b|\basync\b|\bawait\b|=>|\bconsole\.log\b|\bdef\s+\w+\(|\bAPI\b|\balgoritma\b|\bkompleksitas\s*O\()/gi
  );
  scores.programming += (progMatches?.length ?? 0) * 2;

  // STEM indicators
  const stemMatches = sample.match(
    /(\$\$|\\frac|\\sum|\\int|\bsin\b|\bcos\b|\blog\b|\bintegral\b|\bturunan\b|\bmatriks\b|\bvektor\b|\btermodinamika\b|\bnewton\b|\bproton\b|\bmolaritas\b|\bprobabilitas\b|\bpersamaan\b|\b[a-z]\s*=\s*[\d(])/gi
  );
  scores.stem += (stemMatches?.length ?? 0) * 2;

  // Language learning indicators
  const langMatches = sample.match(
    /(\bvocabulary\b|\bkosakata\b|\bgrammar\b|\btata bahasa\b|\bpronunciation\b|\bpelafalan\b|\bterjemahan\b|\bkanji\b|\bhiragana\b|\btense\b|\bverb\b|\badjective\b|\bfrasa\b)/gi
  );
  scores.language += (langMatches?.length ?? 0) * 2.5;

  // Humanities / business / essay indicators
  const humMatches = sample.match(
    /(\bstudi kasus\b|\bstrategi bisnis\b|\bmanajemen\b|\bmakroekonomi\b|\bsosiologi\b|\bkebijakan publik\b|\bhukum\b|\betika\b|\bfilsafat\b|\bmarketing\b|\bkeunggulan kompetitif\b|\bsejarah\b|\bargumen\b|\bstakeholder\b)/gi
  );
  scores.humanities += (humMatches?.length ?? 0) * 2.2;

  let best: Exclude<SubjectDomain, "auto"> = "conceptual";
  let bestScore = scores.conceptual;

  for (const key of ["programming", "stem", "language", "humanities"] as const) {
    if (scores[key] > bestScore && scores[key] >= 4) {
      best = key;
      bestScore = scores[key];
    }
  }

  return best;
}

export function resolveEffectiveSubjectDomain(
  selected: SubjectDomain | undefined,
  textSample?: string
): Exclude<SubjectDomain, "auto"> {
  if (selected && selected !== "auto") return selected;
  return detectSubjectDomain(textSample ?? "");
}

export function getSubjectPromptInstruction(
  domain: SubjectDomain,
  stage: "ingest" | "quiz" | "feynman"
): string {
  const profile = SUBJECT_PROFILES[domain] ?? SUBJECT_PROFILES.conceptual;
  if (stage === "ingest") return profile.ingestPrompt;
  if (stage === "quiz") return profile.quizPrompt;
  return profile.feynmanPrompt;
}
