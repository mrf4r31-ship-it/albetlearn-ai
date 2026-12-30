"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  BookOpen,
  Bot,
  CheckCircle2,
  FileText,
  Layers,
  ListChecks,
  MessageSquare,
  PlayCircle,
  RotateCw,
  Send,
  Sparkles,
} from "lucide-react";

type DemoSourceId = "bio" | "fisika" | "coding";
type DemoTabId = "notes" | "flashcard" | "quiz" | "tutor";

interface DemoPreset {
  id: DemoSourceId;
  badge: string;
  sourceLabel: string;
  title: string;
  domain: string;
  noteSummary: string;
  highlightSentence: string;
  highlightExplain: string;
  bulletPoints: string[];
  cardFront: string;
  cardBack: string;
  quizQuestion: string;
  quizOptions: { label: string; isCorrect: boolean }[];
  quizExplanation: string;
  tutorWelcome: string;
  tutorChips: { label: string; reply: string }[];
}

const DEMO_PRESETS: DemoPreset[] = [
  {
    id: "bio",
    badge: "PDF 48 hal",
    sourceLabel: "Biologi · Fotosintesis.pdf",
    title: "Fotosintesis & Siklus Calvin",
    domain: "Konseptual",
    noteSummary:
      "Fotosintesis mengubah energi cahaya menjadi energi kimia (ATP & NADPH) di tilakoid, lalu memfiksasi CO₂ menjadi glukosa di stroma.",
    highlightSentence:
      "Reaksi terang terjadi di membran tilakoid dan menghasilkan ATP, NADPH, serta O₂.",
    highlightExplain:
      "Bayangkan membran tilakoid seperti panel surya: cahaya matahari mengisi 'baterai' ATP & NADPH, lalu baterai itu dipakai di pabrik stroma (Siklus Calvin) untuk merakit gula!",
    bulletPoints: [
      "1. Reaksi Terang (Tilakoid): Fotolisis air melepas O₂ + membentuk ATP & NADPH.",
      "2. Siklus Calvin (Stroma): Enzim RuBisCO mengikat CO₂ menjadi glukosa tanpa cahaya langsung.",
      "3. Faktor pembatas utama: intensitas cahaya, kadar CO₂, dan suhu enzim.",
    ],
    cardFront:
      "Di mana Siklus Calvin berlangsung, dan 2 molekul energi apa yang dipasok dari reaksi terang?",
    cardBack:
      "Berlangsung di stroma kloroplas, menggunakan pasokan ATP dan NADPH dari reaksi terang di membran tilakoid.",
    quizQuestion:
      "Jika pasokan cahaya tiba-tiba dihentikan, mengapa Siklus Calvin ikut melambat meski disebut reaksi gelap?",
    quizOptions: [
      {
        label: "Karena Siklus Calvin tetap bergantung pada ATP & NADPH dari reaksi terang",
        isCorrect: true,
      },
      {
        label: "Karena oksigen dari stroma langsung menghancurkan klorofil",
        isCorrect: false,
      },
      {
        label: "Karena CO₂ hanya bisa masuk saat ada sinar UV",
        isCorrect: false,
      },
    ],
    quizExplanation:
      "Tepat! 'Reaksi gelap' bukan berarti terjadi di gelap total, melainkan tidak langsung memakai foton — ia tetap butuh ATP & NADPH dari reaksi terang.",
    tutorWelcome:
      "Saya sudah memetakan 48 halaman PDF Fotosintesis menjadi 6 konsep utama. Mau coba analogi singkat atau contoh soal HOTS?",
    tutorChips: [
      {
        label: "Beda reaksi terang & gelap?",
        reply:
          "Reaksi terang = 'panel surya' di tilakoid (cahaya → ATP + NADPH + O₂). Siklus Calvin = 'pabrik perakitan' di stroma (ATP + NADPH + CO₂ → glukosa).",
      },
      {
        label: "Jembatan keledai RuBisCO",
        reply:
          "Ingat: RuBisCO = 'RUmah BISnis CO₂' — enzim pertama yang menangkap CO₂ masuk ke Siklus Calvin!",
      },
    ],
  },
  {
    id: "fisika",
    badge: "PPTX 32 slide",
    sourceLabel: "Fisika · Hukum_Newton.pptx",
    title: "Hukum Newton & Dinamika Gaya",
    domain: "STEM · LaTeX",
    noteSummary:
      "Percepatan benda berbanding lurus dengan resultan gaya total dan berbanding terbalik dengan massanya (ΣF = m · a).",
    highlightSentence:
      "Gaya aksi dan reaksi (Hukum III) bekerja pada dua benda berbeda sehingga tidak saling meniadakan.",
    highlightExplain:
      "Saat kamu mendorong dinding, gaya tanganmu bekerja pada DINDING, sedangkan gaya reaksi bekerja pada TUBUHMU — makanya kamu terdorong mundur, bukan diam nol!",
    bulletPoints: [
      "1. Hukum I (Inersia): Jika ΣF = 0, benda diam tetap diam atau bergerak lurus beraturan (GLB).",
      "2. Hukum II (Dinamika): a = ΣF / m — massa makin besar, percepatan makin kecil.",
      "3. Hukum III (Aksi–Reaksi): F₁₂ = −F₂₁, besar sama, arah berlawanan, beda benda.",
    ],
    cardFront:
      "Sebuah balok 5 kg ditarik gaya 25 N dan ditahan gaya gesek 5 N. Berapa percepatannya?",
    cardBack:
      "ΣF = 25 N − 5 N = 20 N, maka a = ΣF / m = 20 / 5 = 4 m/s².",
    quizQuestion:
      "Sebuah mobil melaju konstan 60 km/jam di jalan tol lurus datar. Berapa resultan gaya total (ΣF) pada mobil?",
    quizOptions: [
      { label: "Nol (ΣF = 0), karena kecepatan konstan berarti a = 0", isCorrect: true },
      { label: "Sama dengan massa mobil dikali 60", isCorrect: false },
      { label: "Lebih besar dari gaya gesek agar tetap bergerak", isCorrect: false },
    ],
    quizExplanation:
      "Benar! Kecepatan konstan berarti percepatan a = 0, sehingga menurut Hukum I & II Newton, ΣF = m·0 = 0.",
    tutorWelcome:
      "Slide Hukum Newton siap! Klik chip di bawah atau ketik soal hitungan yang ingin dibedah langkah demi langkah.",
    tutorChips: [
      {
        label: "Kenapa gaya aksi-reaksi tidak nol?",
        reply:
          "Karena bekerja pada DUA benda berbeda. Gaya hanya saling meniadakan jika bekerja pada benda yang sama!",
      },
      {
        label: "Langkah cepat soal bidang miring",
        reply:
          "1) Gambar gaya berat W = m·g ke bawah. 2) Urai jadi W·sin(θ) sejajar bidang & W·cos(θ) tegak lurus bidang. 3) Pakai ΣF = m·a.",
      },
    ],
  },
  {
    id: "coding",
    badge: "YouTube 18 mnt",
    sourceLabel: "YouTube · Merge Sort Visual",
    title: "Algoritma Divide & Conquer: Merge Sort",
    domain: "Coding",
    noteSummary:
      "Merge Sort membelah array secara rekursif hingga 1 elemen, lalu menggabungkannya kembali secara terurut dengan kompleksitas stabil O(n log n).",
    highlightSentence:
      "Merge Sort selalu O(n log n) di kasus terbaik, rata-rata, maupun terburuk karena pembelahan selalu seimbang.",
    highlightExplain:
      "Berbeda dengan Quick Sort yang bisa melambat jadi O(n²) jika pivotnya jelek, Merge Sort selalu memotong array persis di tengah — seperti melipat kertas dua sama besar tiap tahap.",
    bulletPoints: [
      "1. Divide: Bagi array jadi 2 bagian hingga panjang = 1 (O(log n) level).",
      "2. Conquer & Merge: Gabungkan dua sub-array terurut dalam waktu O(n) tiap level.",
      "3. Trade-off: Stabil & konsisten O(n log n), tapi butuh memori tambahan O(n).",
    ],
    cardFront:
      "Mengapa kompleksitas waktu terburuk Merge Sort tetap O(n log n), dan apa kelemahan utamanya?",
    cardBack:
      "Karena array selalu dibagi dua tepat di tengah (kedalaman log n × kerja merge n). Kelemahannya: butuh ruang memori ekstra O(n).",
    quizQuestion:
      "Kapan Merge Sort lebih disukai dibanding Quick Sort pada sistem produksi?",
    quizOptions: [
      {
        label: "Saat butuh jaminan waktu terburuk O(n log n) & urutan stabil (stable sort)",
        isCorrect: true,
      },
      {
        label: "Saat memori RAM sangat terbatas dan wajib in-place O(1)",
        isCorrect: false,
      },
      {
        label: "Saat data hanya berisi 2 angka saja",
        isCorrect: false,
      },
    ],
    quizExplanation:
      "Tepat! Merge Sort bersifat stable dan menjamin O(n log n) tanpa risiko worst-case O(n²) seperti Quick Sort.",
    tutorWelcome:
      "Transkrip video Merge Sort sudah diekstrak! Tanyakan analisis kompleksitas atau perbandingan dengan Quick Sort.",
    tutorChips: [
      {
        label: "Beda Merge Sort vs Quick Sort",
        reply:
          "Merge Sort: selalu O(n log n), stable, tapi butuh memori O(n). Quick Sort: in-place O(log n) memori, cepat rata-rata, tapi worst-case O(n²).",
      },
      {
        label: "Apa itu 'stable sort'?",
        reply:
          "Jika dua item punya nilai kunci sama (misal dua siswa sama-sama nilai 90), urutan relatif asli mereka tidak tertukar setelah diurutkan.",
      },
    ],
  },
];

interface LiveWorkspacePreviewProps {
  onStartLearning: () => void;
}

export function LiveWorkspacePreview({
  onStartLearning,
}: LiveWorkspacePreviewProps) {
  const [sourceId, setSourceId] = useState<DemoSourceId>("bio");
  const [activeTab, setActiveTab] = useState<DemoTabId>("notes");
  const [cardFlipped, setCardFlipped] = useState(false);
  const [quizPickedIdx, setQuizPickedIdx] = useState<number | null>(null);
  const [demoXp, setDemoXp] = useState(0);
  const [tutorMsgs, setTutorMsgs] = useState<
    { id: string; role: "user" | "assistant"; text: string }[]
  >([]);
  const [tutorInput, setTutorInput] = useState("");

  const preset =
    DEMO_PRESETS.find((p) => p.id === sourceId) ?? DEMO_PRESETS[0];

  const handleSelectSource = (id: DemoSourceId) => {
    setSourceId(id);
    setCardFlipped(false);
    setQuizPickedIdx(null);
    setTutorMsgs([]);
  };

  const handleHighlightAsk = () => {
    setActiveTab("tutor");
    setTutorMsgs([
      {
        id: `hl_u_${Date.now()}`,
        role: "user",
        text: `Jelaskan simpel: "${preset.highlightSentence}"`,
      },
      {
        id: `hl_a_${Date.now() + 1}`,
        role: "assistant",
        text: preset.highlightExplain,
      },
    ]);
  };

  const handleSendTutor = (e: React.FormEvent) => {
    e.preventDefault();
    const q = tutorInput.trim();
    if (!q) return;
    setTutorMsgs((prev) => [
      ...prev.slice(-2),
      { id: `u_${Date.now()}`, role: "user", text: q },
      {
        id: `a_${Date.now() + 1}`,
        role: "assistant",
        text: `Dalam konteks "${preset.title}": ${preset.noteSummary} Coba uji langsung lewat tab Flashcard atau Kuis di sebelah!`,
      },
    ]);
    setTutorInput("");
  };

  return (
    <div
      data-testid="live-workspace-preview"
      className="mx-auto mt-10 max-w-5xl overflow-hidden rounded-3xl border border-[var(--border-strong)] bg-[var(--surface-panel)] text-left shadow-2xl shadow-blue-950/40"
    >
      {/* Top Interactive Window Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-bg)] px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-[#2563eb]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#38bdf8]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#22c55e]" />
          <span className="ml-1.5 font-mono text-[11px] font-bold text-[var(--text-primary)]">
            Live Workspace Simulator · Coba Langsung
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-lg border border-[var(--highlight)]/40 bg-[var(--accent-soft)] px-2.5 py-0.5 font-mono text-[10px] font-black text-[var(--highlight)]">
            <Sparkles className="h-3 w-3" />
            <span>Demo XP: +{demoXp}</span>
          </span>
          <button
            type="button"
            onClick={onStartLearning}
            className="hidden sm:inline-flex items-center gap-1 rounded-lg bg-[var(--accent-bg)] px-2.5 py-1 text-[11px] font-bold text-[var(--accent-fg)] hover:opacity-90"
          >
            <span>Buka Full App</span>
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Source Preset Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-elevated)]/55 px-4 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] mr-1">
            Pilih Materi Demo:
          </span>
          {DEMO_PRESETS.map((item) => {
            const active = item.id === sourceId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectSource(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-all ${
                  active
                    ? "border-[var(--highlight)] bg-[var(--accent-bg)] text-[var(--accent-fg)] shadow-sm"
                    : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                }`}
              >
                {item.id === "coding" ? (
                  <PlayCircle className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <FileText className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{item.badge}</span>
              </button>
            );
          })}
        </div>

        <span className="font-mono text-[10px] font-semibold text-[var(--highlight)]">
          Profil Auto: {preset.domain}
        </span>
      </div>

      {/* Main Split Simulator Body */}
      <div className="grid lg:grid-cols-[200px_1fr]">
        {/* Mini Left Mode Rail */}
        <div className="albet-no-scrollbar flex min-w-0 gap-1.5 overflow-x-auto border-b border-[var(--border-subtle)] bg-[var(--surface-bg)]/60 p-3 lg:flex-col lg:border-r lg:border-b-0">
          {(
            [
              { id: "notes", label: "Catatan", icon: BookOpen },
              { id: "flashcard", label: "Flashcard 3D", icon: Layers },
              { id: "quiz", label: "Kuis (+10 XP)", icon: ListChecks },
              { id: "tutor", label: "Tutor AI 24/7", icon: MessageSquare },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition-colors ${
                  active
                    ? "text-[var(--accent-fg)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="landing-sim-tab-pill"
                    transition={{ type: "spring", stiffness: 380, damping: 30 }}
                    className="absolute inset-0 rounded-xl bg-[var(--accent-bg)]"
                  />
                )}
                <Icon className="relative z-10 h-3.5 w-3.5 shrink-0" />
                <span className="relative z-10 whitespace-nowrap">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Interactive Tab Stage */}
        <div className="min-h-[290px] p-4 sm:p-5">
          <AnimatePresence mode="wait">
            {activeTab === "notes" && (
              <motion.div
                key={`notes_${preset.id}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-mono text-[10px] font-bold uppercase text-[var(--highlight)]">
                      {preset.sourceLabel} → Catatan Terstruktur
                    </div>
                    <h3 className="text-base font-extrabold text-[var(--text-primary)]">
                      {preset.title}
                    </h3>
                  </div>
                  <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-400">
                    Siap dalam 3 detik
                  </span>
                </div>

                <div className="rounded-xl border-l-2 border-[var(--highlight)] bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-primary)]">
                  <strong className="text-[var(--highlight)]">Inti: </strong>
                  {preset.noteSummary}
                </div>

                {/* Interactive Highlight-to-Ask Demo Sentence */}
                <div className="rounded-xl border border-dashed border-[var(--highlight)]/60 bg-[var(--surface-bg)] p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded bg-[#38bdf8]/20 px-1.5 py-0.5 text-xs font-semibold text-[var(--text-primary)]">
                      {preset.highlightSentence}
                    </span>
                    <button
                      type="button"
                      onClick={handleHighlightAsk}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--accent-bg)] px-2.5 py-1 text-[11px] font-bold text-[var(--accent-fg)] hover:opacity-90"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>Highlight → Tanya Tutor AI</span>
                    </button>
                  </div>
                </div>

                <ul className="space-y-1.5 text-xs text-[var(--text-secondary)]">
                  {preset.bulletPoints.map((pt) => (
                    <li
                      key={pt}
                      className="rounded-lg border border-[var(--border-subtle)]/70 bg-[var(--surface-bg)] px-3 py-2"
                    >
                      {pt}
                    </li>
                  ))}
                </ul>
              </motion.div>
            )}

            {activeTab === "flashcard" && (
              <motion.div
                key={`card_${preset.id}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="flex h-full flex-col justify-between space-y-4"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-[10px] font-bold uppercase text-[var(--highlight)]">
                    Smart Flashcard FSRS · Klik Kartu untuk Balik
                  </span>
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                    {cardFlipped ? "Sisi Belakang (Jawaban)" : "Sisi Depan (Pertanyaan)"}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (!cardFlipped) setDemoXp((x) => x + 5);
                    setCardFlipped((f) => !f);
                  }}
                  className="game-card-foil flex min-h-[170px] w-full flex-col items-center justify-center rounded-2xl border border-[var(--highlight)]/55 bg-[var(--surface-bg)] p-6 text-center transition-transform hover:scale-[1.01]"
                >
                  <p className="text-sm sm:text-base font-bold leading-relaxed text-[var(--text-primary)]">
                    {cardFlipped ? preset.cardBack : preset.cardFront}
                  </p>
                  <span className="mt-4 inline-flex items-center gap-1.5 font-mono text-[11px] font-bold text-[var(--highlight)]">
                    <RotateCw className="h-3.5 w-3.5" />
                    <span>
                      {cardFlipped
                        ? "Klik untuk kembali ke pertanyaan"
                        : "Klik untuk balik kartu (+5 XP)"}
                    </span>
                  </span>
                </button>

                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-[var(--text-muted)]">
                  <span>Jadwal FSRS: Lupa (10 mnt) · Ragu (2 hr) · Paham (6 hr)</span>
                  <span className="text-emerald-400 font-bold">Mode Uji Jujur tersedia</span>
                </div>
              </motion.div>
            )}

            {activeTab === "quiz" && (
              <motion.div
                key={`quiz_${preset.id}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="space-y-3"
              >
                <div className="font-mono text-[10px] font-bold uppercase text-[var(--highlight)]">
                  Simulasi Kuis Adaptif · Pilih Jawaban
                </div>
                <p className="text-sm font-bold leading-relaxed text-[var(--text-primary)]">
                  {preset.quizQuestion}
                </p>
                <div className="space-y-2">
                  {preset.quizOptions.map((opt, idx) => {
                    const picked = quizPickedIdx === idx;
                    const answered = quizPickedIdx !== null;
                    let cls =
                      "border-[var(--border-subtle)] bg-[var(--surface-bg)] hover:border-[var(--highlight)]";
                    if (answered) {
                      if (opt.isCorrect) {
                        cls = "border-emerald-500/65 bg-emerald-500/15";
                      } else if (picked) {
                        cls = "border-rose-500/65 bg-rose-500/15";
                      } else {
                        cls = "border-[var(--border-subtle)] bg-[var(--surface-bg)] opacity-55";
                      }
                    }

                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => {
                          if (quizPickedIdx === null && opt.isCorrect) {
                            setDemoXp((x) => x + 10);
                          }
                          setQuizPickedIdx(idx);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold text-[var(--text-primary)] transition-all ${cls}`}
                      >
                        <span>
                          <strong className="mr-2 font-mono text-[var(--highlight)]">
                            {String.fromCharCode(65 + idx)}.
                          </strong>
                          {opt.label}
                        </span>
                        {answered && opt.isCorrect && (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                        )}
                      </button>
                    );
                  })}
                </div>
                {quizPickedIdx !== null && (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
                    <strong className="text-emerald-400">+10 Rank XP · </strong>
                    {preset.quizExplanation}
                  </div>
                )}
              </motion.div>
            )}

            {activeTab === "tutor" && (
              <motion.div
                key={`tutor_${preset.id}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="flex h-full flex-col justify-between space-y-3"
              >
                <div className="space-y-2.5 max-h-[200px] overflow-y-auto pr-1">
                  <div className="flex items-start gap-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-bg)] text-[var(--accent-fg)]">
                      <Bot className="h-3.5 w-3.5" />
                    </span>
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-xs leading-relaxed text-[var(--text-primary)]">
                      {preset.tutorWelcome}
                    </div>
                  </div>

                  {tutorMsgs.map((m) => (
                    <div
                      key={m.id}
                      className={`flex ${
                        m.role === "user" ? "justify-end" : "justify-start"
                      }`}
                    >
                      <div
                        className={`max-w-[88%] rounded-xl px-3 py-2 text-xs leading-relaxed ${
                          m.role === "user"
                            ? "bg-[var(--accent-bg)] text-[var(--accent-fg)] font-semibold"
                            : "border border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-primary)]"
                        }`}
                      >
                        {m.text}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {preset.tutorChips.map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        onClick={() =>
                          setTutorMsgs((prev) => [
                            ...prev.slice(-2),
                            { id: `cu_${Date.now()}`, role: "user", text: chip.label },
                            { id: `ca_${Date.now() + 1}`, role: "assistant", text: chip.reply },
                          ])
                        }
                        className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[var(--highlight)] hover:border-[var(--highlight)]"
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>

                  <form onSubmit={handleSendTutor} className="flex gap-2">
                    <input
                      type="text"
                      value={tutorInput}
                      onChange={(e) => setTutorInput(e.target.value)}
                      placeholder="Coba tanya apa saja ke Tutor AI..."
                      aria-label="Coba tanya Tutor AI di simulator"
                      className="min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none"
                    />
                    <button
                      type="submit"
                      aria-label="Kirim pertanyaan demo"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  </form>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
