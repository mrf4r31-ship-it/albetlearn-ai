"use client";

import { useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowRight,
  BookOpen,
  BrainCircuit,
  Camera,
  CheckCircle2,
  ChevronDown,
  Cpu,
  FileCode2,
  FileText,
  Headphones,
  Layers,
  ListChecks,
  LogIn,
  MessageSquare,
  Mic,
  Moon,
  Network,
  RotateCw,
  Send,
  ShieldCheck,
  Sparkles,
  Sun,
  Upload,
  Volume2,
  WifiOff,
  Zap,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { useSettingsStore } from "@/store/useSettingsStore";
import { APP_INFO } from "@/lib/appInfo";
import { InstagramIcon } from "@/components/common/InstagramIcon";
import { TikTokIcon } from "@/components/common/TikTokIcon";
import { LiveWorkspacePreview } from "@/components/landing/LiveWorkspacePreview";

interface DemoTutorMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
}

const TUTOR_QUICK_PROMPTS: { label: string; prompt: string; reply: string }[] =
  [
    {
      label: "Analogi singkat",
      prompt: "Jelaskan FSRS dengan analogi singkat!",
      reply:
        "Bayangkan FSRS seperti pengingat menyiram tanaman tepat sebelum layu — bukan setiap jam (boros waktu) dan bukan setelah kering (lupa total).",
    },
    {
      label: "Ringkas 3 baris",
      prompt: "Buat ringkasan 3 baris bab memori kerja.",
      reply:
        "1) Memori kerja hanya memuat ±4 unit aktif.\n2) Chunking menggabungkan detail jadi 1 pola utuh.\n3) Active Recall memindahkan pola itu ke memori jangka panjang.",
    },
    {
      label: "Contoh soal",
      prompt: "Beri 1 contoh soal cepat!",
      reply:
        "Soal: Mengapa interleaving unggul saat ujian campuran? Jawaban: Karena melatih otak memilih strategi yang tepat, bukan sekadar mengulang 1 rumus.",
    },
  ];

const BENTO_QUIZ_OPTIONS = [
  {
    id: "A",
    text: "Membaca ulang catatan dengan stabilo 4 kali",
    isCorrect: false,
    feedback:
      "Membaca ulang pasif memicu ilusi kefasihan. Coba pilih strategi yang memaksa otak menarik jawaban mandiri!",
  },
  {
    id: "B",
    text: "Active Recall + jadwal FSRS tepat sebelum lupa",
    isCorrect: true,
    feedback:
      "Tepat! Active Recall memperkuat jalur retrieval dan FSRS melipatgandakan Memory Stability.",
  },
  {
    id: "C",
    text: "Menghafal 1 bab penuh sekaligus di malam ujian",
    isCorrect: false,
    feedback:
      "Cramming tanpa jeda cepat memudar oleh kurva lupa Ebbinghaus.",
  },
];

const EXTRA_FLAGSHIP_MODES = [
  {
    id: "peta-konsep",
    title: "Peta Konsep",
    badge: "DAG + FIRe",
    desc: "Graf prasyarat interaktif dengan Mastery Gating & kredit repetisi mundur otomatis.",
    icon: Network,
  },
  {
    id: "podcast-ai",
    title: "Podcast AI",
    badge: "2 Peran TTS",
    desc: "Dialog santai Host & Mentor gratis via Web Speech API dengan transkrip sinkron & kecepatan 0.8×–1.5×.",
    icon: Headphones,
  },
  {
    id: "blurting",
    title: "Blurting",
    badge: "Kertas Kosong",
    desc: "Uji ingatan 3/5 menit tanpa catatan; AI memetakan konsep terlewat & tambah 1-klik ke Flashcard (+15 XP).",
    icon: Mic,
  },
  {
    id: "mode-h1",
    title: "Mode H-1",
    badge: "Cram & Rubrik",
    desc: "Drill kilat berbatas waktu, mnemonics, plus latihan Esai & Studi Kasus dinilai Rubrik AI 3 aspek.",
    icon: Zap,
  },
];

const SUPPORTED_FORMATS = [
  {
    label: "PDF & Buku",
    sub: "Pemilih halaman & bab (>15 hal)",
    icon: FileText,
    accent: "#38bdf8",
  },
  {
    label: "Dokumen DOCX",
    sub: "Modul dosen & makalah Word",
    icon: BookOpen,
    accent: "#60a5fa",
  },
  {
    label: "TXT & Markdown",
    sub: "Catatan kuliah, kode & rumus",
    icon: FileCode2,
    accent: "#818cf8",
  },
  {
    label: "Foto Catatan",
    sub: "Kamera papan tulis / buku tulis",
    icon: Camera,
    accent: "#34d399",
  },
  {
    label: "Paste Teks Instan",
    sub: "Langsung pecah ke mode belajar",
    icon: Upload,
    accent: "#2563eb",
  },
];

const FAQ_ITEMS = [
  {
    q: "Apakah AlbetLearn.ai gratis dan perlu memasukkan API key?",
    a: "Gratis langsung pakai tanpa pernah diminta mengisi API key. Anda bisa mulai dalam Mode Tamu (10 request AI/hari + Smart Engine Lokal tanpa batas) atau login Google untuk kuota 40 request AI/hari serta sinkronisasi cloud.",
  },
  {
    q: "Apakah bisa dipakai saat offline atau sinyal tidak stabil?",
    a: "Ya. Seluruh modul, peta konsep, kartu FSRS, soal kuis, dan catatan pribadi tersimpan lokal di browser melalui IndexedDB (AlbetLearnDB). Anda juga dapat mengekspor/impor backup JSON kapan saja.",
  },
  {
    q: "Bagaimana cara kerja FSRS, BKT, dan FIRe secara singkat?",
    a: "FSRS menjadwalkan kartu tepat sebelum Anda lupa, BKT menghitung probabilitas pemahaman per konsep, dan FIRe mengalirkan bonus penguasaan dari materi lanjutan ke materi prasyaratnya secara otomatis.",
  },
  {
    q: "Bisakah hasil ekstraksi AI saya edit atau tambah catatan sendiri?",
    a: "Bisa. Anda bebas mengedit konsep, menambah node manual, menulis Catatan Pribadi auto-save, membuat/mengedit kartu Cloze flashcard, serta mengoreksi typo pada soal kuis langsung di aplikasi.",
  },
  {
    q: "Apa keunggulan tema Deep Navy dan Mode Zen?",
    a: "Palet Biru Tua (Deep Navy) dirancang dengan kontras tinggi (WCAG AA) agar mata tetap nyaman selama sesi belajar panjang malam maupun siang, plus opsi AMOLED, Light Navy, dan Mode Zen bebas distraksi.",
  },
];

interface LandingShowcaseProps {
  moduleCount: number;
  onStartLearning: () => void;
  onLoadDemoAndStart: () => Promise<void>;
}

export function LandingShowcase({
  moduleCount,
  onStartLearning,
  onLoadDemoAndStart,
}: LandingShowcaseProps) {
  const { user, openAuthModal } = useAuth();
  const { appearance, updateAppearance } = useSettingsStore();

  const [notesCompactView, setNotesCompactView] = useState(true);
  const [tutorMessages, setTutorMessages] = useState<DemoTutorMessage[]>([
    {
      id: "m1",
      role: "assistant",
      text: "Halo! Saya Tutor AI AlbetLearn. Klik salah satu chip prompt di bawah atau ketik pertanyaan untuk mencoba.",
    },
  ]);
  const [tutorInput, setTutorInput] = useState("");
  const [previewCardFlipped, setPreviewCardFlipped] = useState(false);
  const [selectedQuizOption, setSelectedQuizOption] = useState<string | null>(
    null
  );
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [loadingDemo, setLoadingDemo] = useState(false);

  const msgSeqRef = useRef(2);
  const selectedQuizChoice =
    BENTO_QUIZ_OPTIONS.find((opt) => opt.id === selectedQuizOption) ?? null;

  const handleTutorQuickPrompt = (item: (typeof TUTOR_QUICK_PROMPTS)[number]) => {
    msgSeqRef.current += 1;
    const seq = msgSeqRef.current;
    setTutorMessages((prev) => [
      ...prev.slice(-2),
      { id: `u_${seq}`, role: "user", text: item.prompt },
      { id: `a_${seq}`, role: "assistant", text: item.reply },
    ]);
  };

  const handleTutorCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = tutorInput.trim();
    if (!q) return;
    msgSeqRef.current += 1;
    const seq = msgSeqRef.current;
    const isCreatorQ =
      /(siapa.*(buat|bikin|cipta|develop|pengembang|pembuat|pencipta|founder|owner)|yang (nyiptain|menciptakan|bikin|buat)|creator|developer|instagram|\big\b|tiktok|sosmed|sosial media)/i.test(
        q
      );
    setTutorMessages((prev) => [
      ...prev.slice(-2),
      { id: `u_${seq}`, role: "user", text: q },
      {
        id: `a_${seq}`,
        role: "assistant",
        text: isCreatorQ
          ? `AlbetLearn.ai diciptakan dan dikembangkan oleh ${APP_INFO.developer} (${APP_INFO.role}). Ikuti sosmed resmi developer di Instagram ${APP_INFO.instagram.handle} (${APP_INFO.instagram.url}) & TikTok ${APP_INFO.tiktok.handle} (${APP_INFO.tiktok.url}).`
          : `Inti jawaban untuk "${q}": Hubungkan definisi dasarnya dengan 1 contoh kasus, lalu uji lewat Active Recall agar tersimpan permanen di memori jangka panjang.`,
      },
    ]);
    setTutorInput("");
  };

  const handleToggleLightNavy = () => {
    updateAppearance({
      theme: appearance.theme === "light" ? "dark" : "light",
    });
  };

  const handleQuickDemo = async () => {
    if (loadingDemo) return;
    setLoadingDemo(true);
    try {
      await onLoadDemoAndStart();
    } finally {
      setLoadingDemo(false);
    }
  };

  return (
    <div className="min-h-dvh w-full bg-[var(--surface-bg)] text-[var(--text-primary)]">
      {/* Floating Pill Navbar */}
      <header className="sticky top-0 z-40 px-4 pt-3 pb-2 sm:px-6">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 sm:gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)]/90 px-3 py-2.5 sm:px-4 shadow-lg shadow-black/20 backdrop-blur-md">
          <a
            href="#top"
            className="flex items-center gap-2.5 min-w-0 text-left"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--highlight)]/40 bg-[var(--accent-bg)] text-[var(--accent-fg)] shadow-sm">
              <BrainCircuit className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-tight text-[var(--text-primary)]">
                AlbetLearn.ai
              </div>
              <div className="hidden sm:flex items-center gap-1 font-mono text-[10px] text-[var(--highlight)]">
                <span>ADAPTIVE AI LEARNING</span>
              </div>
            </div>
          </a>

          <nav
            aria-label="Navigasi Landing"
            className="hidden md:flex items-center gap-1 text-xs font-semibold text-[var(--text-secondary)]"
          >
            {[
              { href: "#fitur", label: "Fitur" },
              { href: "#format", label: "Format" },
              { href: "#cara-kerja", label: "Cara Kerja" },
              { href: "#faq", label: "FAQ" },
            ].map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="rounded-lg px-3 py-1.5 transition-colors hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleLightNavy}
              aria-label="Ganti tema Deep Navy atau Light Navy"
              title={
                appearance.theme === "light"
                  ? "Beralih ke Deep Navy"
                  : "Beralih ke Light Navy"
              }
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              {appearance.theme === "light" ? (
                <Moon className="h-4 w-4" />
              ) : (
                <Sun className="h-4 w-4" />
              )}
            </button>

            {!user && (
              <button
                type="button"
                onClick={() => openAuthModal("login")}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3.5 py-2 text-xs font-bold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-hover)]"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Masuk</span>
              </button>
            )}

            <button
              type="button"
              onClick={onStartLearning}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-3 py-2 sm:px-3.5 text-xs font-bold text-[var(--accent-fg)] shadow-sm transition-opacity hover:opacity-90"
            >
              <span className="sm:hidden">
                {moduleCount > 0 ? "Lanjut" : "Mulai"}
              </span>
              <span className="hidden sm:inline">
                {moduleCount > 0 ? "Lanjut Belajar" : "Mulai Belajar Gratis"}
              </span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* HERO SECTION */}
      <section
        id="top"
        className="navy-hero-glow relative overflow-hidden px-4 pt-12 pb-16 sm:px-6 sm:pt-16 sm:pb-20"
      >
        <div className="mx-auto max-w-5xl text-center">
          <div className="inline-flex flex-wrap items-center justify-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--surface-panel)]/90 px-3.5 py-1.5 font-mono text-[11px] font-semibold text-[var(--highlight)]">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Offline-First · Zero-Config AI · 5 Mode Kognitif</span>
          </div>

          <h1 className="mx-auto mt-6 max-w-4xl text-4xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-5xl lg:text-6xl leading-[1.08]">
            Ubah Materi Panjang Jadi{" "}
            <span className="text-[var(--highlight)] underline decoration-[var(--accent-bg)] decoration-4 underline-offset-8">
              Penguasaan Nyata
            </span>
          </h1>

          <p className="mx-auto mt-5 max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
            Unggah PDF, DOCX, catatan Markdown, atau foto papan tulis.{" "}
            <strong className="text-[var(--text-primary)]">AlbetLearn.ai</strong>{" "}
            langsung memecahnya menjadi Peta Konsep FIRe, Active Recall FSRS,
            Kuis Adaptif HOTS, Tutor Feynman, dan Drill Cram H-1.
          </p>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <span>
              Developer:{" "}
              <strong className="font-extrabold text-[var(--text-primary)] underline decoration-[#38BDF8] decoration-2 underline-offset-4">
                {APP_INFO.developer}
              </strong>
            </span>
            <a
              href={APP_INFO.instagram.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Instagram ${APP_INFO.developer} (${APP_INFO.instagram.handle})`}
              className="inline-flex items-center gap-1.5 rounded-full border border-pink-400/40 bg-[var(--surface-panel)]/90 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-pink-400 hover:text-pink-300"
            >
              <InstagramIcon className="h-3 w-3 text-pink-400" />
              <span>{APP_INFO.instagram.handle}</span>
            </a>
            <a
              href={APP_INFO.tiktok.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`TikTok ${APP_INFO.developer} (${APP_INFO.tiktok.handle})`}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--surface-panel)]/90 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[#38BDF8] hover:text-[#38BDF8]"
            >
              <TikTokIcon className="h-3 w-3" />
              <span>{APP_INFO.tiktok.handle}</span>
            </a>
          </div>

          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <button
              type="button"
              onClick={onStartLearning}
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-2xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-7 py-3.5 text-sm font-bold text-[var(--accent-fg)] shadow-lg shadow-blue-950/30 transition-opacity hover:opacity-95"
            >
              <span>Mulai Belajar Gratis</span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              disabled={loadingDemo}
              onClick={() => void handleQuickDemo()}
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] px-6 py-3.5 text-sm font-bold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-elevated)] disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4 text-[var(--highlight)]" />
              <span>
                {loadingDemo
                  ? "Menyiapkan Modul Demo..."
                  : "Coba Modul Demo Instan"}
              </span>
            </button>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#22c55e]" />
              Tanpa API Key & Tanpa Kartu Kredit
            </span>
            <span className="inline-flex items-center gap-1.5">
              <WifiOff className="h-3.5 w-3.5 text-[var(--highlight)]" />
              Simpan Lokal Offline-First (IndexedDB)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-[var(--highlight)]" />
              Mode Tamu atau Sync Google Cloud
            </span>
          </div>

          {/* Live Interactive Hero Workspace Simulator */}
          <LiveWorkspacePreview onStartLearning={onStartLearning} />
        </div>
      </section>

      {/* ASYMMETRIC BENTO FEATURE SHOWCASE (#fitur) */}
      <section
        id="fitur"
        className="scroll-mt-24 border-t border-[var(--border-subtle)] px-4 py-16 sm:px-6 sm:py-20"
      >
        <div className="mx-auto max-w-6xl">
          <div className="text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--highlight)]">
              <Cpu className="h-3 w-3" />
              <span>Fitur Unggulan AlbetLearn.ai</span>
            </span>
            <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-4xl">
              Semua Mode Belajar dalam Satu Sistem Terpadu
            </h2>
            <p className="mx-auto mt-2.5 max-w-2xl text-sm text-[var(--text-secondary)]">
              Coba langsung setiap kartu interaktif di bawah — dari ringkasan
              otomatis, Tutor AI 24/7, Smart Flashcards FSRS, hingga kuis
              adaptif berhadiah XP.
            </p>
          </div>

          {/* Asymmetric Bento Grid: 01 Wide, 02 Tall (deep slate accent), 03 & 04 below 01 */}
          <div
            aria-label="Grid Bento Fitur AlbetLearn.ai"
            className="mt-10 grid grid-cols-1 gap-4 lg:grid-cols-12"
          >
            {/* KARTU 01 — WIDE: Ringkasan & Catatan Otomatis */}
            <article className="flex flex-col justify-between rounded-3xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-5 sm:p-6 shadow-lg shadow-blue-950/15 lg:col-span-8">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="max-w-xl">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent-bg)] font-mono text-xs font-extrabold text-[var(--accent-fg)]">
                      01
                    </span>
                    <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[var(--highlight)]">
                      Cornell · Mermaid · LaTeX · PDF
                    </span>
                  </div>
                  <h3 className="mt-3 text-xl font-extrabold tracking-tight text-[var(--text-primary)]">
                    Ringkasan &amp; Catatan Otomatis
                  </h3>
                  <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-[var(--text-secondary)]">
                    Pecah ratusan halaman PDF atau slide kuliah menjadi catatan
                    terstruktur dengan blok{" "}
                    <strong className="text-[var(--text-primary)]">Inti:</strong>
                    , heading bernomor, rumus LaTeX, dan verifikasi teks sumber.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setNotesCompactView((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-1.5 font-mono text-[11px] font-bold text-[var(--highlight)] transition-colors hover:bg-[var(--surface-hover)]"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    {notesCompactView ? "Lihat Teks Mentah" : "Ringkas ke 6 Inti"}
                  </span>
                </button>
              </div>

              {/* Animated Visual: 184 hal -> 6 poin inti */}
              <div className="mt-5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 font-mono text-[11px] font-bold text-[var(--text-secondary)]">
                      <FileText className="h-3.5 w-3.5 text-[var(--highlight)]" />
                      184 hal
                    </span>
                    <ArrowRight className="h-4 w-4 text-[var(--highlight)]" />
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--highlight)]/40 bg-[var(--accent-soft)] px-2.5 py-1 font-mono text-[11px] font-extrabold text-[var(--highlight)]">
                      <Sparkles className="h-3.5 w-3.5" />6 poin inti
                    </span>
                  </div>
                  <span className="font-mono text-[10px] font-bold text-[#22c55e]">
                    Kompresi Kognitif 96%
                  </span>
                </div>

                {/* Animated Progress Pipeline Bar */}
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[var(--surface-elevated)]">
                  <motion.div
                    initial={{ width: "28%" }}
                    animate={{ width: notesCompactView ? "96%" : "42%" }}
                    transition={{ duration: 0.7, ease: "easeOut" }}
                    className="h-full rounded-full bg-gradient-to-r from-[#2563eb] via-[#38bdf8] to-[#22c55e]"
                  />
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5">
                    <div className="font-mono text-[10px] font-bold uppercase text-[var(--highlight)]">
                      {notesCompactView
                        ? "Catatan Terstruktur AI"
                        : "Sumber Mentah (Hal 1–184)"}
                    </div>
                    {notesCompactView ? (
                      <div className="mt-2 space-y-2 text-xs">
                        <div className="rounded-lg border-l-2 border-[var(--highlight)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-[var(--text-primary)]">
                          <span className="font-bold text-[var(--highlight)]">
                            Inti:
                          </span>{" "}
                          Retensi memuncak saat review dilakukan tepat sebelum
                          ambang lupa (R ≈ 90%).
                        </div>
                        <div className="space-y-1 text-[11px] text-[var(--text-secondary)]">
                          <div>1. Kapasitas Memori Kerja (±4 unit)</div>
                          <div>2. Long-Term Potentiation (LTP)</div>
                          <div>3. Stabilitas Memori FSRS (D-S-R)</div>
                        </div>
                      </div>
                    ) : (
                      <p className="mt-2 text-[11px] leading-relaxed text-[var(--text-muted)]">
                        &ldquo;Bab IV — Konsolidasi Memori dan Mekanisme
                        Sinaptik. Dalam eksperimen longitudinal 184 halaman,
                        subjek yang melakukan pembacaan pasif berulang
                        menunjukkan penurunan skor signifikan...&rdquo;
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5">
                    <div>
                      <div className="font-mono text-[10px] font-bold uppercase text-[var(--text-muted)]">
                        Toolbar &amp; Aksi Cepat
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[10px]">
                        {["Cornell", "Mermaid", "B/I/U", "Tabel", "LaTeX"].map((tool) => (
                          <span
                            key={tool}
                            className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-0.5 font-bold text-[var(--text-primary)]"
                          >
                            {tool}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5 text-[11px]">
                      <span className="text-[var(--text-secondary)]">
                        Sinkron AlbetLearnDB
                      </span>
                      <span className="rounded-md bg-[var(--accent-bg)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--accent-fg)]">
                        Ekspor PDF Bersih
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </article>

            {/* KARTU 02 — TALL (Deep Slate Accent): Tutor AI 24/7 */}
            <article className="flex flex-col justify-between rounded-3xl border-2 border-[#2e4d8a] bg-gradient-to-b from-[#0b1936] via-[#09152d] to-[#060d1f] p-5 sm:p-6 text-[#f1f5f9] shadow-xl shadow-blue-950/30 lg:col-span-4 lg:row-span-2">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#2563eb] font-mono text-xs font-extrabold text-white">
                      02
                    </span>
                    <span className="rounded-md border border-[#38bdf8]/35 bg-[#38bdf8]/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#38bdf8]">
                      Split-Screen Tutor
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#4ade80]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#4ade80]" />
                    24/7 Aktif
                  </span>
                </div>

                <h3 className="mt-3 text-xl font-extrabold tracking-tight text-white">
                  Tutor AI 24/7
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#cbd5e1]">
                  Tanya bagian catatan atau dokumen sumber yang membingungkan
                  langsung di panel kanan — lengkap dengan konteks modul Anda.
                </p>

                {/* Interactive Chat Preview */}
                <div
                  aria-label="Pratinjau Chat Tutor AI"
                  className="mt-4 flex flex-col gap-2.5 rounded-2xl border border-[#1e3460] bg-[#060d1f]/80 p-3.5"
                >
                  <div className="flex items-center gap-1.5 border-b border-[#1e3460] pb-2 font-mono text-[10px] font-bold uppercase tracking-wider text-[#38bdf8]">
                    <MessageSquare className="h-3.5 w-3.5" />
                    <span>Coba Klik Prompt Tutor</span>
                  </div>

                  <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                    {tutorMessages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`rounded-xl px-3 py-2 text-xs leading-relaxed whitespace-pre-line ${
                          msg.role === "user"
                            ? "ml-6 bg-[#2563eb] text-white font-medium"
                            : "mr-3 border border-[#1e3460] bg-[#132347] text-[#e2e8f0]"
                        }`}
                      >
                        {msg.text}
                      </div>
                    ))}
                  </div>

                  {/* Clickable Quick Prompt Chips */}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {TUTOR_QUICK_PROMPTS.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => handleTutorQuickPrompt(item)}
                        className="rounded-lg border border-[#2e4d8a] bg-[#0c1730] px-2.5 py-1 text-[11px] font-semibold text-[#7dd3fc] transition-colors hover:border-[#38bdf8] hover:bg-[#132347] hover:text-white"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>

                  <form
                    onSubmit={handleTutorCustomSubmit}
                    className="mt-1 flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      value={tutorInput}
                      onChange={(e) => setTutorInput(e.target.value)}
                      placeholder="Coba ketik pertanyaan..."
                      aria-label="Coba ketik pertanyaan ke Tutor AI"
                      className="min-w-0 flex-1 rounded-xl border border-[#1e3460] bg-[#0c1730] px-3 py-2 text-xs text-white placeholder:text-[#7b91b0] focus:border-[#38bdf8] focus:outline-none"
                    />
                    <button
                      type="submit"
                      aria-label="Kirim prompt pratinjau"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#2563eb] text-white transition-opacity hover:opacity-90"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  </form>
                </div>
              </div>

              <button
                type="button"
                onClick={onStartLearning}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#2563eb] px-4 py-2.5 text-xs font-bold text-white transition-opacity hover:opacity-90"
              >
                <span>Buka Tutor di Workspace</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </article>

            {/* KARTU 03: Smart Flashcards FSRS (Clickable Flip Card) */}
            <article className="flex flex-col justify-between rounded-3xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-5 sm:p-6 shadow-lg shadow-blue-950/15 lg:col-span-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent-bg)] font-mono text-xs font-extrabold text-[var(--accent-fg)]">
                      03
                    </span>
                    <span className="font-mono text-[10px] font-bold uppercase text-[var(--highlight)]">
                      ts-fsrs · Cloze · TTS
                    </span>
                  </div>
                  <Layers className="h-4 w-4 text-[var(--highlight)]" />
                </div>

                <h3 className="mt-3 text-lg font-extrabold tracking-tight text-[var(--text-primary)]">
                  Smart Flashcards FSRS
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                  Jadwal ilmiah tepat sebelum lupa dengan deteksi miskonsepsi
                  Salah + Yakin.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setPreviewCardFlipped((f) => !f)}
                aria-pressed={previewCardFlipped}
                className="mt-4 w-full rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--surface-bg)] p-4 text-left transition-all hover:border-[var(--highlight)]"
              >
                <div className="flex items-center justify-between font-mono text-[10px] font-bold">
                  <span className="text-[var(--highlight)]">
                    {previewCardFlipped ? "BELAKANG · JAWABAN" : "DEPAN · CLOZE"}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                    <RotateCw className="h-3 w-3 text-[var(--highlight)]" />
                    Klik balik
                  </span>
                </div>

                <div className="mt-2.5 min-h-[68px] text-xs sm:text-sm font-bold leading-relaxed text-[var(--text-primary)]">
                  {previewCardFlipped ? (
                    <>
                      Penguatan sinapsis akibat stimulasi berulang disebut{" "}
                      <span className="rounded bg-[rgba(34,197,94,0.18)] px-1.5 py-0.5 text-[#22c55e]">
                        Long-Term Potentiation (LTP)
                      </span>
                      .
                    </>
                  ) : (
                    <>
                      Penguatan sinapsis akibat stimulasi berulang disebut{" "}
                      <span className="rounded border border-dashed border-[var(--highlight)] px-2 py-0.5 font-mono text-[var(--highlight)]">
                        [ ... ]
                      </span>
                      .
                    </>
                  )}
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 font-mono text-[10px] text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1">
                    <Volume2 className="h-3 w-3 text-[var(--highlight)]" />
                    Audio Siap
                  </span>
                  <span className="font-bold text-[#22c55e]">
                    Retensi 90% · +5 XP
                  </span>
                </div>
              </button>
            </article>

            {/* KARTU 04: Kuis Interaktif Adaptif (+10 XP indicator) */}
            <article className="flex flex-col justify-between rounded-3xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-5 sm:p-6 shadow-lg shadow-blue-950/15 lg:col-span-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent-bg)] font-mono text-xs font-extrabold text-[var(--accent-fg)]">
                      04
                    </span>
                    <span className="font-mono text-[10px] font-bold uppercase text-[var(--highlight)]">
                      HOTS · Esai Rubrik AI
                    </span>
                  </div>

                  {selectedQuizChoice?.isCorrect ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#22c55e]/50 bg-[#22c55e]/15 px-2.5 py-0.5 font-mono text-[11px] font-extrabold text-[#22c55e]">
                      <Sparkles className="h-3 w-3" />
                      +10 XP
                    </span>
                  ) : (
                    <ListChecks className="h-4 w-4 text-[var(--highlight)]" />
                  )}
                </div>

                <h3 className="mt-3 text-lg font-extrabold tracking-tight text-[var(--text-primary)]">
                  Kuis Interaktif Adaptif
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                  Coba pilih jawaban paling efektif untuk retensi jangka panjang:
                </p>

                <div className="mt-3 space-y-1.5">
                  {BENTO_QUIZ_OPTIONS.map((opt) => {
                    const isPicked = selectedQuizOption === opt.id;
                    const stateClass = !isPicked
                      ? "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-primary)] hover:border-[var(--highlight)]"
                      : opt.isCorrect
                        ? "border-[#22c55e] bg-[rgba(34,197,94,0.14)] text-[var(--text-primary)]"
                        : "border-[#ef4444] bg-[rgba(239,68,68,0.12)] text-[var(--text-primary)]";

                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSelectedQuizOption(opt.id)}
                        className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors ${stateClass}`}
                      >
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--surface-panel)] font-mono text-[10px] font-bold text-[var(--highlight)]">
                          {opt.id}
                        </span>
                        <span className="flex-1 leading-snug">{opt.text}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-3 min-h-[40px] rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3 py-2 text-[11px] leading-snug">
                {selectedQuizChoice ? (
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[var(--text-secondary)]">
                      {selectedQuizChoice.feedback}
                    </span>
                    {selectedQuizChoice.isCorrect && (
                      <span className="shrink-0 rounded-md bg-[#22c55e]/20 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-[#22c55e]">
                        +10 XP
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="text-[var(--text-muted)]">
                    Klik salah satu opsi di atas untuk melihat umpan balik
                    instan &amp; raihan XP.
                  </span>
                )}
              </div>
            </article>
          </div>

          {/* Strip Tambahan Mode Unggulan Lain */}
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {EXTRA_FLAGSHIP_MODES.map((mode) => {
              const Icon = mode.icon;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={onStartLearning}
                  className="group flex items-start gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 text-left transition-all hover:border-[var(--highlight)] hover:bg-[var(--surface-elevated)]"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] text-[var(--highlight)] transition-colors group-hover:bg-[var(--accent-bg)] group-hover:text-[var(--accent-fg)]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-[var(--text-primary)]">
                        {mode.title}
                      </span>
                      <span className="rounded bg-[var(--surface-bg)] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-[var(--highlight)]">
                        {mode.badge}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {mode.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* FORMATS SECTION (#format) */}
      <section
        id="format"
        className="scroll-mt-24 border-t border-[var(--border-subtle)] bg-[var(--surface-panel)]/45 px-4 py-16 sm:px-6"
      >
        <div className="mx-auto max-w-6xl">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--highlight)]">
                Multimodal Ingestion
              </span>
              <h2 className="mt-1.5 text-2xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-3xl">
                Dukung Berbagai Format Sumber Belajar
              </h2>
            </div>
            <p className="max-w-md text-xs text-[var(--text-secondary)]">
              Diproses langsung di browser dengan adaptasi otomatis untuk STEM,
              Pemrograman, Konseptual, Bahasa Asing, dan Sosial/Humanities.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
            {SUPPORTED_FORMATS.map((fmt) => {
              const Icon = fmt.icon;
              return (
                <div
                  key={fmt.label}
                  className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 transition-colors hover:border-[var(--highlight)]"
                  style={{ borderTopWidth: 3, borderTopColor: fmt.accent }}
                >
                  <div
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)]"
                    style={{ color: fmt.accent }}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="mt-3 text-sm font-bold text-[var(--text-primary)]">
                    {fmt.label}
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {fmt.sub}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* HOW IT WORKS (#cara-kerja) */}
      <section
        id="cara-kerja"
        className="scroll-mt-24 border-t border-[var(--border-subtle)] px-4 py-16 sm:px-6"
      >
        <div className="mx-auto max-w-6xl">
          <div className="text-center">
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--highlight)]">
              Alur Belajar Terarah
            </span>
            <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-3xl">
              Dari Dokumen Mentah ke Siap Ujian dalam 3 Langkah
            </h2>
          </div>

          <div className="mt-9 grid gap-4 md:grid-cols-3">
            {[
              {
                step: "01",
                title: "Unggah Materi atau Muat Demo",
                desc: "Masukkan PDF, DOCX, catatan teks, atau foto papan tulis. AI memecahnya otomatis menjadi simpul konsep, kartu FSRS, soal kuis, dan ringkasan H-1.",
              },
              {
                step: "02",
                title: "Latihan Adaptif & Tanya AI",
                desc: "Pelajari peta prasyarat, uji ingatan dengan keyboard shortcuts, kerjakan kuis 3–30 soal, dan klik 'Jelaskan Lebih Sederhana' kapan pun menemui bagian sulit.",
              },
              {
                step: "03",
                title: "Pantau Retensi & Kuasai Topik Lemah",
                desc: "Focus Home mengumpulkan kartu jatuh tempo lintas modul, sementara Dashboard Analitik menyoroti Topik Rawan Lupa agar waktu belajarmu selalu tepat sasaran.",
              },
            ].map((item) => (
              <div
                key={item.step}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-6"
              >
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-bg)] font-mono text-xs font-extrabold text-[var(--accent-fg)]">
                  {item.step}
                </span>
                <h3 className="mt-4 text-base font-bold text-[var(--text-primary)]">
                  {item.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ SECTION (#faq) */}
      <section
        id="faq"
        className="scroll-mt-24 border-t border-[var(--border-subtle)] bg-[var(--surface-panel)]/45 px-4 py-16 sm:px-6"
      >
        <div className="mx-auto max-w-3xl">
          <div className="text-center">
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--highlight)]">
              Pertanyaan Umum
            </span>
            <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-3xl">
              Yang Sering Ditanyakan Pelajar
            </h2>
          </div>

          <div className="mt-8 space-y-2.5">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaqIndex === idx;
              return (
                <div
                  key={item.q}
                  className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] overflow-hidden"
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]/60"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[var(--highlight)] transition-transform ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="border-t border-[var(--border-subtle)] px-5 py-3.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* FINAL CTA + FOOTER */}
      <section className="border-t border-[var(--border-subtle)] px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-4xl rounded-3xl border-2 border-[var(--border-strong)] bg-gradient-to-br from-[var(--surface-panel)] to-[var(--surface-elevated)] p-7 sm:p-10 text-center">
          <h2 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            Siap Belajar Lebih Terstruktur Hari Ini?
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-xs sm:text-sm text-[var(--text-secondary)]">
            Masuk langsung ke workspace AlbetLearn.ai sebagai Tamu (offline)
            atau sinkronkan progres lintas perangkat dengan akun Google.
          </p>
          <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <button
              type="button"
              onClick={onStartLearning}
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-2xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-7 py-3.5 text-sm font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90"
            >
              <span>Mulai Belajar Gratis</span>
              <ArrowRight className="h-4 w-4" />
            </button>
            {!user && (
              <button
                type="button"
                onClick={() => openAuthModal("login")}
                className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-6 py-3.5 text-sm font-bold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-hover)]"
              >
                <LogIn className="h-4 w-4" />
                <span>Masuk dengan Google / Email</span>
              </button>
            )}
          </div>
        </div>

        <footer className="mx-auto mt-10 flex max-w-6xl flex-col items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-6 text-xs text-[var(--text-muted)] sm:flex-row">
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-center sm:justify-start sm:text-left">
            <BrainCircuit className="h-4 w-4 text-[var(--highlight)]" />
            <span className="font-bold text-[var(--text-primary)]">
              {APP_INFO.name}
            </span>
            <span>· {APP_INFO.tagline}</span>
            <span className="hidden sm:inline">·</span>
            <span>
              Diciptakan &amp; dikembangkan oleh{" "}
              <strong className="font-extrabold text-[var(--text-primary)] underline decoration-[#38BDF8] decoration-2 underline-offset-4">
                {APP_INFO.developer}
              </strong>
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <a
              href={APP_INFO.instagram.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Instagram ${APP_INFO.developer} (${APP_INFO.instagram.handle})`}
              className="inline-flex items-center gap-1.5 rounded-full border border-pink-400/35 bg-[var(--surface-panel)] px-2.5 py-1 font-semibold text-[var(--text-secondary)] transition-colors hover:border-pink-400 hover:text-[var(--text-primary)]"
            >
              <InstagramIcon className="h-3.5 w-3.5 text-pink-400" />
              <span>{APP_INFO.instagram.handle}</span>
            </a>
            <a
              href={APP_INFO.tiktok.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`TikTok ${APP_INFO.developer} (${APP_INFO.tiktok.handle})`}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 font-semibold text-[var(--text-secondary)] transition-colors hover:border-[#38BDF8]/60 hover:text-[var(--text-primary)]"
            >
              <TikTokIcon className="h-3.5 w-3.5" />
              <span>{APP_INFO.tiktok.handle}</span>
            </a>
            <a href="#fitur" className="hover:text-[var(--text-primary)]">
              Fitur
            </a>
            <a href="#format" className="hover:text-[var(--text-primary)]">
              Format
            </a>
            <a href="#faq" className="hover:text-[var(--text-primary)]">
              FAQ
            </a>
          </div>
        </footer>
      </section>
    </div>
  );
}
