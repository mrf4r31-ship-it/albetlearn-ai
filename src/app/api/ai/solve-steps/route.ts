import { NextResponse } from "next/server";
import { generateObject } from "ai";
import { z } from "zod";
import {
  executeWithAutoConnectAI,
  formatEngineDisplayLabel,
} from "@/lib/ai/provider";
import {
  computeAiCacheKey,
  readAiCache,
  recordAiUsage,
  resolveActorQuota,
  writeAiCache,
} from "@/lib/ai/supabaseGuard";

export const maxDuration = 60;

const SolveStepSchema = z.object({
  stepNumber: z.number().int().min(1),
  title: z.string().min(1),
  goal: z.string().min(1),
  hint: z.string().min(1),
  checkPrompt: z.string().min(1),
  expectedSolution: z.string().min(1),
  explanation: z.string().min(1),
});

const StepSolverOutputSchema = z.object({
  problemSummary: z.string().min(1),
  steps: z.array(SolveStepSchema).min(2).max(5),
  finalTakeaway: z.string().min(1),
});

export type StepSolverResult = z.infer<typeof StepSolverOutputSchema>;

const RequestSchema = z.object({
  problemText: z.string().trim().min(6).max(4000),
  moduleTitle: z.string().max(200).optional(),
  subjectDomain: z.string().max(40).optional(),
  language: z.enum(["id", "en", "bilingual"]).optional(),
});

function buildOfflineStepSolver(
  problemText: string,
  moduleTitle?: string
): StepSolverResult {
  const clean = problemText.trim().slice(0, 220);
  const topic = moduleTitle?.trim() || "soal ini";
  return {
    problemSummary: `Memecah "${clean}${problemText.length > 220 ? "..." : ""}" secara terstruktur agar tidak langsung menebak hasil akhir.`,
    steps: [
      {
        stepNumber: 1,
        title: "Identifikasi Diketahui & Ditanyakan",
        goal: "Pisahkan data/fakta yang diberikan soal dari target akhir yang diminta.",
        hint: "Tulis daftar variabel, angka, kondisi batas, atau kata kunci penting dari soal.",
        checkPrompt:
          "Tuliskan apa saja yang diketahui dan apa yang sebenarnya ditanyakan soal ini:",
        expectedSolution: `Fokuskan pada variabel inti dan syarat utama dalam ${topic}, lalu catat target hasil akhirnya secara eksplisit.`,
        explanation:
          "Mayoritas kesalahan pengerjaan terjadi karena langsung menghitung/menjawab sebelum memetakan syarat soal.",
      },
      {
        stepNumber: 2,
        title: "Pilih Rumus / Prinsip / Strategi",
        goal: "Tentukan konsep atau rumus yang menghubungkan data diketahui dengan target.",
        hint: "Cek apakah ada prasyarat khusus (misalnya satuan, urutan operasi, atau hukum dasar).",
        checkPrompt:
          "Rumus, prinsip, atau langkah strategi apa yang paling tepat digunakan di sini?",
        expectedSolution: `Hubungkan data dari Langkah 1 dengan prinsip utama pada ${topic} dan pastikan satuan/syaratnya konsisten.`,
        explanation:
          "Memilih strategi secara sadar melatih transfer ilmu ke soal ujian baru yang berbeda angka atau kasus.",
      },
      {
        stepNumber: 3,
        title: "Eksekusi & Verifikasi Hasil",
        goal: "Substitusi nilai atau susun penalaran langkah demi langkah, lalu cek kewajaran jawaban.",
        hint: "Periksa ulang tanda (+/-), satuan akhir, atau cek balik jawaban ke kondisi awal soal.",
        checkPrompt:
          "Tuliskan hasil eksekusi dan 1 alasan mengapa jawabanmu masuk akal:",
        expectedSolution:
          "Susun hasil akhir secara runtut dan lakukan pengecekan balik terhadap syarat awal soal untuk memastikan tidak ada kekeliruan logika.",
        explanation:
          "Verifikasi balik menangkap 70%+ kesalahan hitung atau kesalahan baca sebelum jawaban dikumpulkan.",
      },
    ],
    finalTakeaway:
      "Biasakan selalu mengikuti alur: Petakan Diketahui → Pilih Prinsip → Eksekusi → Cek Kewajaran.",
  };
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = RequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Tuliskan soal minimal 6 karakter agar bisa dibedah bertahap." },
        { status: 400 }
      );
    }

    const {
      problemText,
      moduleTitle,
      subjectDomain = "auto",
      language = "id",
    } = parsed.data;

    const actor = await resolveActorQuota(req);
    const cacheKey = computeAiCacheKey([
      "solve-steps-v1",
      problemText.slice(0, 500),
      moduleTitle ?? "",
      subjectDomain,
      language,
    ]);

    const cached = await readAiCache<StepSolverResult>(cacheKey);
    if (cached) {
      return NextResponse.json({
        solution: cached,
        meta: {
          engineUsed: "cache",
          engineLabel: formatEngineDisplayLabel("cache"),
          cached: true,
        },
      });
    }

    const langRule =
      language === "en"
        ? "Write in clear, encouraging academic English."
        : "Gunakan Bahasa Indonesia yang jernih, runtut, dan mudah dipahami pelajar.";

    const routed = await executeWithAutoConnectAI<StepSolverResult>({
      hasImage: false,
      quotaAllowed: actor.allowed,
      task: async (candidate) => {
        const { object } = await generateObject({
          model: candidate.model,
          maxRetries: 0,
          abortSignal: AbortSignal.timeout(25_000),
          schema: StepSolverOutputSchema,
          schemaName: "AlbetLearnStepSolver",
          schemaDescription:
            "Pecahan soal langkah-demi-langkah (3-4 langkah) bergaya Socratic scaffolding.",
          system: [
            "Anda adalah tutor Bedah Soal Step-by-Step AlbetLearn.ai.",
            langRule,
            "ATURAN PEDAGOGI:",
            "- Pecah soal menjadi 3 sampai 4 langkah logis berurutan (bukan langsung membuang jawaban akhir di langkah 1).",
            "- Setiap langkah WAJIB punya: title, goal, hint (petunjuk tanpa membocorkan seluruh jawaban), checkPrompt (pertanyaan cek pemahaman untuk dikerjakan siswa di langkah itu), expectedSolution (penyelesaian langkah tersebut), dan explanation (mengapa langkah itu benar).",
            "- Untuk soal Matematika/Fisika/Kimia, gunakan LaTeX ($...$ atau $$...$$) dengan rapi.",
            "- Untuk soal Coding, tunjukkan logika algoritma/pseudocode per langkah.",
          ].join("\n"),
          prompt: `Konteks Modul: ${moduleTitle ?? "Umum"} (Domain: ${subjectDomain})\n\nSoal yang ingin dibedah:\n${problemText}`,
        });
        return object;
      },
      offlineFallback: () => buildOfflineStepSolver(problemText, moduleTitle),
    });

    if (routed.tier <= 3) {
      await recordAiUsage({
        actor,
        endpoint: "solve-steps",
        engineUsed: routed.engineUsed,
      });
      void writeAiCache({
        cacheKey,
        endpoint: "solve-steps",
        payload: routed.data,
      });
    }

    return NextResponse.json({
      solution: routed.data,
      meta: {
        engineUsed: routed.engineUsed,
        engineLabel: formatEngineDisplayLabel(routed.engineUsed),
        cached: false,
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Gagal membedah soal saat ini. Silakan coba lagi." },
      { status: 500 }
    );
  }
}
