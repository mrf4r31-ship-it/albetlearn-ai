"use client";

import { useState } from "react";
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
  FileUp,
  Flame,
  HelpCircle,
  Layers,
  ListChecks,
  LogIn,
  Mic,
  Moon,
  Network,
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

type ShowcaseFeatureId = "upload" | "graph" | "recall" | "quiz" | "feynman";

interface ShowcaseFeatureItem {
  id: ShowcaseFeatureId;
  num: string;
  title: string;
  shortTitle: string;
  tagline: string;
  badge: string;
  highlights: string[];
  icon: typeof FileUp;
}

const SHOWCASE_FEATURES: ShowcaseFeatureItem[] = [
  {
    id: "upload",
    num: "01",
    title: "Upload Multi-Format & Deteksi Materi Otomatis",
    shortTitle: "Upload Multi-Format",
    tagline:
      "Unggah PDF (dengan pemilih bab jika >15 hal), DOCX, TXT/MD, tempel teks, atau foto catatan — otomatis disesuaikan ke 5 profil materi (STEM/LaTeX, Pemrograman, Konseptual, Bahasa, Humanities).",
    badge: "Zero-Config AI",
    highlights: [
      "Parsing lokal cepat di browser sebelum dikirim ke AI",
      "Auto-detect rumus LaTeX, blok kode, hingga kosakata bahasa",
      "Tetap jalan 100% dengan Smart Engine Lokal saat offline",
    ],
    icon: FileUp,
  },
  {
    id: "graph",
    num: "02",
    title: "Peta Konsep Interaktif (Knowledge Graph + FIRe)",
    shortTitle: "Knowledge Graph & FIRe",
    tagline:
      "Visualisasi DAG prasyarat dengan 4 warna status penguasaan. Kuasai konsep lanjutan dan kredit FIRe otomatis mengalir ke prasyaratnya — lengkap dengan Edit Konsep & Catatan Pribadi auto-save.",
    badge: "BKT + FIRe",
    highlights: [
      "Mastery Gating mencegah loncat materi sebelum fondasi kuat",
      "Kredit FIRe mengalir mundur ke prasyarat secara proporsional",
      "Catatan Pribadi auto-save & tambah node manual kapan saja",
    ],
    icon: Network,
  },
  {
    id: "recall",
    num: "03",
    title: "Active Recall FSRS + Cloze Deletion + Audio",
    shortTitle: "Active Recall FSRS",
    tagline:
      "Jadwal pengulangan ilmiah berbasis ts-fsrs, kartu isian {{Cloze Deletion}}, audio pelafalan Web Speech TTS, kalibrasi keyakinan (Tebak/Ragu/Yakin), serta Loop Miskonsepsi otomatis.",
    badge: "ts-fsrs + TTS",
    highlights: [
      "Salah + Yakin otomatis ditandai merah & diulang 2 langkah lagi",
      "Keyboard shortcuts cepat: 1/2/3, Space balik kartu, ← / → nilai",
      "Edit, hapus, dan buat kartu Cloze manual dalam 1 klik",
    ],
    icon: Layers,
  },
  {
    id: "quiz",
    num: "04",
    title: "Kuis Adaptif (3–30 Soal, Mudah–Sulit HOTS)",
    shortTitle: "Kuis Adaptif & Diagnosis",
    tagline:
      "Atur jumlah 3–30 soal, pilih tingkat kesulitan (Mudah, Sedang, Sulit HOTS, atau Adaptif berbasis BKT), fokus semua topik atau topik lemah saja, lalu lihat grafik kelemahan per konsep.",
    badge: "Bloom C1–C6",
    highlights: [
      "Pembagian 2 batch otomatis untuk >15 soal tanpa terpotong",
      "Mode Pembahasan Langsung atau Mode Ujian dengan timer",
      "Tanya AI 'Jelaskan Lebih Sederhana' langsung pada soal salah",
    ],
    icon: ListChecks,
  },
  {
    id: "feynman",
    num: "05",
    title: "Tutor Feynman Socratic & Mode Kebut H-1",
    shortTitle: "Feynman AI & Cram H-1",
    tagline:
      "Jelaskan ulang konsep dengan suara atau teks; Tutor Socratic menilai akurasi & celah logika tanpa membocorkan jawaban. Jelang ujian, aktifkan Cram H-1 dengan intisari prioritas, mnemonics & Drill Kilat.",
    badge: "Voice + H-1",
    highlights: [
      "Input suara Web Speech API (Indonesia & English) + fallback teks",
      "Tanya AI kontekstual: Bahasa Awam, Beri Analogi, Contoh Nyata",
      "Drill Kilat berbatas waktu dengan combo counter & prioritas ujian",
    ],
    icon: Mic,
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
    sub: "Langsung pecah ke 5 mode",
    icon: Upload,
    accent: "#fbbf24",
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

  const [activeFeature, setActiveFeature] =
    useState<ShowcaseFeatureId>("upload");
  const [previewCardFlipped, setPreviewCardFlipped] = useState(false);
  const [previewDifficulty, setPreviewDifficulty] = useState<
    "easy" | "medium" | "hard"
  >("hard");
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [loadingDemo, setLoadingDemo] = useState(false);

  const selectedFeature =
    SHOWCASE_FEATURES.find((f) => f.id === activeFeature) ??
    SHOWCASE_FEATURES[0];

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
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)]/90 px-4 py-2.5 shadow-lg shadow-black/20 backdrop-blur-md">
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
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-3.5 py-2 text-xs font-bold text-[var(--accent-fg)] shadow-sm transition-opacity hover:opacity-90"
            >
              <span>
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

          {/* Hero Mini Workspace Preview Strip */}
          <div className="mx-auto mt-10 max-w-4xl rounded-3xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-4 sm:p-6 text-left shadow-2xl shadow-black/30">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-[#ef4444]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#f59e0b]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#22c55e]" />
                <span className="ml-2 font-mono text-[11px] font-semibold text-[var(--text-secondary)]">
                  AlbetLearn.ai Workspace · Deep Navy
                </span>
              </div>
              <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-0.5 font-mono text-[10px] font-bold text-[var(--highlight)]">
                1 Materi → 5 Mode Adaptif
              </span>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4">
                <div className="font-mono text-[10px] font-bold uppercase text-[var(--highlight)]">
                  Input Materi
                </div>
                <div className="mt-1.5 text-sm font-bold text-[var(--text-primary)]">
                  PDF 42 hal · Catatan Kuliah
                </div>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Deteksi otomatis profil{" "}
                  <strong className="text-[var(--text-primary)]">STEM</strong>{" "}
                  dengan rumus LaTeX & prasyarat DAG.
                </p>
              </div>

              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4">
                <div className="font-mono text-[10px] font-bold uppercase text-[#22c55e]">
                  Mesin Kognitif Aktif
                </div>
                <div className="mt-1.5 text-sm font-bold text-[var(--text-primary)]">
                  FSRS 90% · BKT · FIRe 35%
                </div>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Prioritas otomatis untuk kartu jatuh tempo & deteksi
                  miskonsepsi Salah + Yakin.
                </p>
              </div>

              <div className="rounded-2xl border border-[var(--accent-bg)]/60 bg-[var(--surface-elevated)] p-4">
                <div className="font-mono text-[10px] font-bold uppercase text-[var(--highlight)]">
                  Tanya AI Kontekstual
                </div>
                <div className="mt-1.5 text-sm font-bold text-[var(--text-primary)]">
                  &quot;Jelaskan Lebih Sederhana&quot;
                </div>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Minta bahasa awam, analogi sehari-hari, atau contoh nyata
                  langsung dari kartu & kuis.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* INTERACTIVE FEATURE SHOWCASE (#fitur) */}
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
              Klik salah satu dari 5 pilar fitur di bawah untuk melihat
              pratinjau interaktif cara kerja AlbetLearn.ai.
            </p>
          </div>

          {/* Interactive Tabs + Live Preview Stage */}
          <div className="mt-10 grid gap-6 lg:grid-cols-12">
            {/* Left Selector Column (5 Numbered Feature Cards) */}
            <div
              role="tablist"
              aria-label="Showcase Fitur AlbetLearn.ai"
              className="flex flex-col gap-2.5 lg:col-span-5"
            >
              {SHOWCASE_FEATURES.map((feat) => {
                const Icon = feat.icon;
                const isActive = activeFeature === feat.id;
                return (
                  <button
                    key={feat.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveFeature(feat.id)}
                    className={`group flex w-full items-start gap-3.5 rounded-2xl border p-4 text-left transition-all ${
                      isActive
                        ? "border-[var(--highlight)] bg-[var(--surface-elevated)] shadow-md shadow-blue-950/25"
                        : "border-[var(--border-subtle)] bg-[var(--surface-panel)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-elevated)]/60"
                    }`}
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                        isActive
                          ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--highlight)]"
                      }`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] font-bold text-[var(--highlight)]">
                          {feat.num} · {feat.badge}
                        </span>
                      </div>
                      <div className="mt-0.5 text-sm font-bold text-[var(--text-primary)]">
                        {feat.shortTitle}
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-[var(--text-secondary)]">
                        {feat.tagline}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Right Interactive Live Preview Stage */}
            <div className="flex flex-col justify-between rounded-3xl border-2 border-[var(--border-strong)] bg-[var(--surface-panel)] p-5 sm:p-7 lg:col-span-7">
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-4">
                  <div>
                    <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--highlight)]">
                      Fitur {selectedFeature.num} · {selectedFeature.badge}
                    </span>
                    <h3 className="mt-1 text-xl font-bold text-[var(--text-primary)]">
                      {selectedFeature.title}
                    </h3>
                  </div>
                </div>

                <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                  {selectedFeature.tagline}
                </p>

                {/* Live Interactive Preview Widget per Feature */}
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 sm:p-5">
                  {activeFeature === "upload" && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-bold text-[var(--highlight)]">
                          CONTOH EKSTRAKSI INSTAN
                        </span>
                        <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--highlight)]">
                          Auto-Detect: STEM
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3">
                          <div className="font-mono text-[10px] text-[var(--text-muted)]">
                            Dokumen Sumber
                          </div>
                          <div className="mt-1 text-xs font-bold text-[var(--text-primary)]">
                            Termodinamika_Bab4.pdf
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] text-[var(--highlight)]">
                            Hal 1–12 terpilih
                          </div>
                        </div>
                        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3">
                          <div className="font-mono text-[10px] text-[var(--text-muted)]">
                            Hasil Pecahan AI
                          </div>
                          <div className="mt-1 text-xs font-bold text-[var(--text-primary)]">
                            10 Node · 20 Kartu · 10 Soal
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] text-[#22c55e]">
                            Lolos validasi DAG + Zod
                          </div>
                        </div>
                        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3">
                          <div className="font-mono text-[10px] text-[var(--text-muted)]">
                            Status Mesin AI
                          </div>
                          <div className="mt-1 text-xs font-bold text-[var(--text-primary)]">
                            Zero-Config Siap Pakai
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                            Cloud + Fallback Offline
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {activeFeature === "graph" && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-bold text-[var(--highlight)]">
                          SIMULASI PETA PRASYARAT & FIRE
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-[#f59e0b]">
                          <Flame className="h-3 w-3" /> FIRe +35%
                        </span>
                      </div>
                      <div className="grid gap-2.5 sm:grid-cols-3">
                        <div className="rounded-xl border-2 border-[#22c55e] bg-[var(--surface-panel)] p-3">
                          <span className="rounded bg-[rgba(34,197,94,0.16)] px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#22c55e]">
                            MASTERED · 92%
                          </span>
                          <div className="mt-1.5 text-xs font-bold text-[var(--text-primary)]">
                            1. Potensial Aksi
                          </div>
                          <div className="mt-1 font-mono text-[10px] text-[#f59e0b]">
                            +14% kredit FIRe masuk
                          </div>
                        </div>
                        <div className="rounded-xl border-2 border-[#eab308] bg-[var(--surface-panel)] p-3">
                          <span className="rounded bg-[rgba(234,179,8,0.16)] px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#eab308]">
                            LEARNING · 64%
                          </span>
                          <div className="mt-1.5 text-xs font-bold text-[var(--text-primary)]">
                            2. Plastisitas Sinaptik
                          </div>
                          <div className="mt-1 font-mono text-[10px] text-[var(--text-secondary)]">
                            Catatan pribadi tersimpan
                          </div>
                        </div>
                        <div className="rounded-xl border-2 border-[#71717a] bg-[var(--surface-panel)] p-3 opacity-80">
                          <span className="rounded bg-[rgba(113,113,122,0.2)] px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#a1a1aa]">
                            LOCKED · GATING
                          </span>
                          <div className="mt-1.5 text-xs font-bold text-[var(--text-primary)]">
                            3. Konsolidasi Memori
                          </div>
                          <div className="mt-1 font-mono text-[10px] text-[var(--text-muted)]">
                            Terbuka di BKT ≥ 85%
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {activeFeature === "recall" && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-bold text-[var(--highlight)]">
                          COBA BALIK KARTU CLOZE INTERAKTIF
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--text-secondary)]">
                          <Volume2 className="h-3 w-3 text-[var(--highlight)]" />
                          Audio TTS Siap
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPreviewCardFlipped((f) => !f)}
                        className="w-full rounded-xl border-2 border-[var(--border-strong)] bg-[var(--surface-panel)] p-4 text-left transition-colors hover:border-[var(--highlight)]"
                      >
                        <div className="flex items-center justify-between text-[10px] font-mono text-[var(--text-muted)]">
                          <span>
                            {previewCardFlipped ? "JAWABAN TERBUKA" : "PERTANYAAN CLOZE"}
                          </span>
                          <span className="text-[var(--highlight)] font-bold">
                            Klik untuk balik ↻
                          </span>
                        </div>
                        <div className="mt-2 text-sm font-bold text-[var(--text-primary)]">
                          {previewCardFlipped ? (
                            <>
                              Proses penguatan koneksi antar neuron akibat
                              stimulasi berulang disebut{" "}
                              <span className="rounded bg-[rgba(34,197,94,0.18)] px-1.5 py-0.5 text-[#22c55e]">
                                Long-Term Potentiation (LTP)
                              </span>
                              .
                            </>
                          ) : (
                            <>
                              Proses penguatan koneksi antar neuron akibat
                              stimulasi berulang disebut{" "}
                              <span className="rounded border border-dashed border-[var(--highlight)] px-2 py-0.5 font-mono text-[var(--highlight)]">
                                [ ... ]
                              </span>
                              .
                            </>
                          )}
                        </div>
                      </button>
                    </div>
                  )}

                  {activeFeature === "quiz" && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-bold text-[var(--highlight)]">
                          ATUR KESULITAN & JUMLAH SOAL (3–30)
                        </span>
                        <div className="flex gap-1">
                          {(
                            [
                              { id: "easy", label: "Mudah" },
                              { id: "medium", label: "Sedang" },
                              { id: "hard", label: "Sulit HOTS" },
                            ] as const
                          ).map((lvl) => (
                            <button
                              key={lvl.id}
                              type="button"
                              onClick={() => setPreviewDifficulty(lvl.id)}
                              className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold transition-colors ${
                                previewDifficulty === lvl.id
                                  ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                                  : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)]"
                              }`}
                            >
                              {lvl.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5 space-y-2">
                        <div className="flex items-center justify-between text-[10px] font-mono">
                          <span className="text-[var(--text-secondary)]">
                            SOAL 1/15 · INTERLEAVED
                          </span>
                          <span
                            className="rounded px-1.5 py-0.5 font-bold uppercase"
                            style={{
                              color:
                                previewDifficulty === "easy"
                                  ? "#22c55e"
                                  : previewDifficulty === "medium"
                                    ? "#eab308"
                                    : "#ef4444",
                              backgroundColor:
                                previewDifficulty === "easy"
                                  ? "rgba(34,197,94,0.16)"
                                  : previewDifficulty === "medium"
                                    ? "rgba(234,179,8,0.16)"
                                    : "rgba(239,68,68,0.16)",
                            }}
                          >
                            {previewDifficulty === "easy"
                              ? "Mudah · C1–C2"
                              : previewDifficulty === "medium"
                                ? "Sedang · C3"
                                : "Sulit · HOTS C4–C6"}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-[var(--text-primary)]">
                          {previewDifficulty === "easy"
                            ? "Manakah definisi yang paling tepat menggambarkan Spaced Repetition?"
                            : previewDifficulty === "medium"
                              ? "Jika seorang mahasiswa belajar 3 bab berbeda secara bergantian, metode apa yang diterapkan?"
                              : "Sebuah kartu dijawab salah dengan keyakinan tinggi 2x berturut-turut. Bagaimana penyesuaian jadwal FSRS dan status node BKT yang paling tepat?"}
                        </p>
                      </div>
                    </div>
                  )}

                  {activeFeature === "feynman" && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-bold text-[var(--highlight)]">
                          TUTOR SOCRATIC & DRILL CRAM H-1
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-[#22c55e]">
                          <Zap className="h-3 w-3" /> Skor Rubrik 88/100
                        </span>
                      </div>
                      <div className="space-y-2">
                        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3 text-xs text-[var(--text-secondary)]">
                          <span className="font-bold text-[var(--text-primary)]">
                            Pertanyaan Pemandu Socratic:
                          </span>{" "}
                          &quot;Penjelasanmu tentang mekanisme inti sudah tepat.
                          Kalau salah satu syarat awalnya dihilangkan, bagian
                          mana yang akan gagal terlebih dulu?&quot;
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                          <span className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2 py-1 text-[var(--highlight)]">
                            <HelpCircle className="h-3 w-3" />
                            Bingung? Jelaskan Lebih Sederhana
                          </span>
                          <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-1 text-[var(--text-secondary)]">
                            Beri Analogi
                          </span>
                          <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-1 text-[var(--text-secondary)]">
                            Drill Kilat H-1
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Highlights Checklist */}
                <ul className="space-y-2">
                  {selectedFeature.highlights.map((item) => (
                    <li
                      key={item}
                      className="flex items-start gap-2 text-xs text-[var(--text-primary)]"
                    >
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--highlight)]" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
                <span className="text-xs text-[var(--text-muted)]">
                  Semua 5 mode terhubung langsung ke AlbetLearnDB lokal Anda.
                </span>
                <button
                  type="button"
                  onClick={onStartLearning}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90"
                >
                  <span>Coba Fitur Ini Sekarang</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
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
          <div className="flex items-center gap-2">
            <BrainCircuit className="h-4 w-4 text-[var(--highlight)]" />
            <span className="font-bold text-[var(--text-primary)]">
              AlbetLearn.ai
            </span>
            <span>· Adaptive Offline-First AI Learning</span>
          </div>
          <div className="flex items-center gap-4">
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
