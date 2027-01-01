"use client";

import { useState } from "react";
import {
  ArrowRight,
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  HardDrive,
  LogIn,
  Moon,
  Sparkles,
  Sun,
  User,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { useSettingsStore } from "@/store/useSettingsStore";
import { APP_INFO } from "@/lib/appInfo";
import { InstagramIcon } from "@/components/common/InstagramIcon";
import { TikTokIcon } from "@/components/common/TikTokIcon";
import { LiveWorkspacePreview } from "@/components/landing/LiveWorkspacePreview";

const CORE_PILLARS = [
  {
    code: "01 · PETA KEPULAUAN",
    tone: "var(--highlight)",
    title: "Skill Archipelago & FIRe",
    desc: "Peta prasyarat visual dengan Kabut Wilayah dan aliran kredit mastery otomatis.",
  },
  {
    code: "02 · DUEL MONSTER LUPA",
    tone: "var(--status-warn)",
    title: "Flashcard FSRS + Kalibrasi",
    desc: "Uji keyakinan sebelum balik kartu — CRIT 2× saat tepat, deteksi salah + yakin.",
  },
  {
    code: "03 · ARENA BOSS BAB",
    tone: "var(--status-danger)",
    title: "Kuis Adaptif & Liga Rank",
    desc: "Tantang Boss berfase untuk meraih Rank S/A/B dan naik liga Iron hingga Mythic.",
  },
] as const;

const EXTRA_MODES = [
  { label: "Catatan Cornell", sub: "Inti, LaTeX & Mermaid" },
  { label: "Makima Studio", sub: "Live karakter & Telepon AI" },
  { label: "Podcast & Blurting", sub: "Audio 2 peran & uji ingat" },
  { label: "Feynman & Mode H-1", sub: "Sidang konsep & contekan kilat" },
] as const;

const FORMAT_CHIPS = [
  ".PDF + OCR",
  ".PPTX / .DOCX",
  "YouTube URL",
  "Foto Catatan",
  "Teks & Topik AI",
] as const;

const FAQ_ITEMS = [
  {
    q: "Apakah AlbetLearn.ai gratis dan tanpa API key?",
    a: "Gratis langsung pakai tanpa API key. Gunakan Mode Tamu offline-first atau masuk Google untuk sinkronisasi cloud.",
  },
  {
    q: "Apakah bisa dipakai saat offline atau sinyal tidak stabil?",
    a: "Ya. Modul, peta konsep, kartu FSRS, soal kuis, dan catatan tersimpan lokal di browser lewat IndexedDB (AlbetLearnDB).",
  },
  {
    q: "Apa beda FSRS, BKT, dan FIRe?",
    a: "FSRS menjadwalkan review tepat sebelum lupa, BKT mengukur penguasaan tiap konsep, dan FIRe mengalirkan kredit review ke konsep prasyarat.",
  },
  {
    q: "Bisakah hasil ekstraksi AI diedit manual?",
    a: "Bisa. Kamu bebas mengubah catatan, kartu Cloze, node peta konsep, maupun soal kuis langsung di workspace.",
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

  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null);
  const [loadingDemo, setLoadingDemo] = useState(false);

  const handleToggleLightNavy = () => {
    updateAppearance({
      theme: appearance.theme === "light" ? "obsidian" : "light",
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
      <a href="#main-content" className="albet-skip-link">
        Lewati ke konten utama
      </a>

      {/* Floating Pill Navbar */}
      <header className="sticky top-0 z-40 px-4 pt-3 pb-2 sm:px-6">
        <div
          className="mx-auto flex max-w-5xl items-center justify-between gap-2 sm:gap-3 rounded-full border border-[var(--border-subtle)] px-3.5 py-2 sm:px-4 backdrop-blur-md"
          style={{ background: "var(--surface-dock)" }}
        >
          <a href="#top" className="flex items-center gap-2.5 min-w-0 text-left">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--highlight)]">
              <BrainCircuit className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-tight text-[var(--text-primary)] leading-none">
                AlbetLearn.ai
              </div>
              <div className="hidden sm:block font-mono text-[10px] text-[var(--text-muted)] mt-0.5">
                ADAPTIVE STUDY RPG
              </div>
            </div>
          </a>

          <nav
            aria-label="Navigasi Landing"
            className="hidden md:flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]"
          >
            {[
              { href: "#simulator", label: "Simulator" },
              { href: "#fitur", label: "Fitur Inti" },
              { href: "#format", label: "Format" },
              { href: "#faq", label: "FAQ" },
            ].map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="rounded-full px-3 py-1.5 transition-colors hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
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
                  ? "Beralih ke Obsidian Bento"
                  : "Beralih ke Light Navy"
              }
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              {appearance.theme === "light" ? (
                <Moon className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Sun className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            {!user && (
              <button
                type="button"
                onClick={() => openAuthModal("login")}
                className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Masuk</span>
              </button>
            )}

            <button
              type="button"
              onClick={onStartLearning}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--accent-bg)] px-4 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)]"
            >
              <span className="sm:hidden">
                {moduleCount > 0 ? "Lanjut" : "Mulai"}
              </span>
              <span className="hidden sm:inline">
                {moduleCount > 0 ? "Lanjut Belajar" : "Mulai Gratis"}
              </span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="outline-none">
        {/* HERO + LIVE SIMULATOR */}
        <section
          id="top"
          className="navy-hero-glow relative overflow-hidden px-4 pt-8 pb-12 sm:px-6 sm:pt-12 sm:pb-16"
        >
          <div className="mx-auto max-w-5xl text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-1 font-mono text-[11px] font-medium text-[var(--text-secondary)]">
              <span
                className="h-1.5 w-1.5 rounded-full bg-[var(--status-ok)]"
                aria-hidden="true"
              />
              <span>Offline-First · Zero-Config AI · Study RPG</span>
            </div>

            <h1 className="mx-auto mt-4 max-w-2xl text-3xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-5xl leading-[1.12]">
              Ubah Materi Panjang Jadi{" "}
              <span className="text-[var(--highlight)]">Penguasaan Nyata</span>
            </h1>

            <p className="mx-auto mt-3.5 max-w-xl text-sm leading-relaxed text-[var(--text-secondary)] sm:text-base">
              Unggah PDF, slide, link YouTube, atau foto catatan — langsung jadi
              Peta Konsep, Flashcard FSRS, Boss Bab, dan Tutor Makima.
            </p>

            <div className="mt-6 flex flex-col items-center justify-center gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={onStartLearning}
                className="btn-primary w-full sm:w-auto px-6 text-sm"
              >
                <span>Mulai Belajar Gratis</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                disabled={loadingDemo}
                onClick={() => void handleQuickDemo()}
                className="btn-secondary w-full sm:w-auto px-5 text-sm"
              >
                <Sparkles
                  className="h-4 w-4 text-[var(--highlight)]"
                  aria-hidden="true"
                />
                <span>
                  {loadingDemo
                    ? "Menyiapkan Demo..."
                    : "Coba Modul Demo Instan"}
                </span>
              </button>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1">
                <CheckCircle2
                  className="h-3.5 w-3.5 text-[var(--status-ok)]"
                  aria-hidden="true"
                />
                Tanpa API Key
              </span>
              <span className="inline-flex items-center gap-1">
                <HardDrive
                  className="h-3.5 w-3.5 text-[var(--highlight)]"
                  aria-hidden="true"
                />
                IndexedDB Offline-First
              </span>
              <span className="inline-flex items-center gap-1">
                <User className="h-3.5 w-3.5" aria-hidden="true" />
                {APP_INFO.developer}
              </span>
            </div>

            {/* Live Interactive Bento Workspace Simulator */}
            <div id="simulator" className="scroll-mt-20">
              <LiveWorkspacePreview onStartLearning={onStartLearning} />
            </div>
          </div>
        </section>

        {/* CORE BENTO PILLARS (#fitur) */}
        <section
          id="fitur"
          className="scroll-mt-20 px-4 py-8 sm:px-6 sm:py-10"
        >
          <div className="mx-auto max-w-5xl space-y-4">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              {CORE_PILLARS.map((item) => (
                <article
                  key={item.code}
                  className="bento-card p-5 space-y-2 text-left"
                >
                  <div
                    className="font-mono text-[11px] font-semibold"
                    style={{ color: item.tone }}
                  >
                    {item.code}
                  </div>
                  <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
                    {item.title}
                  </h2>
                  <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                    {item.desc}
                  </p>
                </article>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {EXTRA_MODES.map((m) => (
                <button
                  key={m.label}
                  type="button"
                  onClick={onStartLearning}
                  className="bento-card-interactive p-4 text-left"
                >
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    {m.label}
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                    {m.sub}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* SUPPORTED FORMATS STRIP (#format) */}
        <section id="format" className="scroll-mt-20 px-4 py-4 sm:px-6">
          <div className="bento-card mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Mendukung Berbagai Sumber Belajar
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                Adaptasi otomatis untuk STEM, Coding, Bahasa, dan Konseptual.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 font-mono text-xs">
              {FORMAT_CHIPS.map((chip) => (
                <span
                  key={chip}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 py-1 text-[var(--text-secondary)]"
                >
                  {chip}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* COMPACT FAQ (#faq) */}
        <section id="faq" className="scroll-mt-20 px-4 py-10 sm:px-6">
          <div className="mx-auto max-w-3xl">
            <h2 className="text-center text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
              Pertanyaan Umum
            </h2>

            <div className="mt-5 space-y-2">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaqIndex === idx;
                return (
                  <div
                    key={item.q}
                    className="bento-card overflow-hidden"
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={`faq-panel-${idx}`}
                      onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-sm font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-elevated)]/60"
                    >
                      <span>{item.q}</span>
                      <ChevronDown
                        aria-hidden="true"
                        className={`h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform ${
                          isOpen ? "rotate-180 text-[var(--highlight)]" : ""
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div
                        id={`faq-panel-${idx}`}
                        className="border-t border-[var(--border-subtle)] px-4 py-3 text-xs leading-relaxed text-[var(--text-secondary)]"
                      >
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* FINAL CTA */}
        <section className="px-4 py-6 sm:px-6">
          <div className="bento-card rpg-frame mx-auto flex max-w-5xl flex-col items-center justify-between gap-4 p-6 text-center sm:flex-row sm:text-left">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-[var(--text-primary)] sm:text-xl">
                Siap mulai belajar lebih fokus?
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                Langsung pakai sebagai Tamu offline atau sinkronkan dengan Google.
              </p>
            </div>
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
              <button
                type="button"
                onClick={onStartLearning}
                className="btn-primary px-5 text-xs sm:text-sm"
              >
                <span>Buka Workspace</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
              {!user && (
                <button
                  type="button"
                  onClick={() => openAuthModal("login")}
                  className="btn-secondary px-4 text-xs sm:text-sm"
                >
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Masuk Google</span>
                </button>
              )}
            </div>
          </div>
        </section>
      </main>

      {/* CLEAN FOOTER */}
      <footer className="mx-auto mt-6 flex max-w-5xl flex-col items-center justify-between gap-3 border-t border-[var(--border-subtle)] px-4 py-6 text-xs text-[var(--text-muted)] sm:flex-row sm:px-6">
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 sm:justify-start">
          <BrainCircuit
            className="h-4 w-4 text-[var(--highlight)]"
            aria-hidden="true"
          />
          <span className="font-semibold text-[var(--text-primary)]">
            {APP_INFO.name}
          </span>
          <span>·</span>
          <span>{APP_INFO.developer}</span>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <a
            href={APP_INFO.instagram.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Instagram ${APP_INFO.developer} (${APP_INFO.instagram.handle})`}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <InstagramIcon className="h-3 w-3 text-pink-400" />
            <span>{APP_INFO.instagram.handle}</span>
          </a>
          <a
            href={APP_INFO.tiktok.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`TikTok ${APP_INFO.developer} (${APP_INFO.tiktok.handle})`}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            <TikTokIcon className="h-3 w-3" />
            <span>{APP_INFO.tiktok.handle}</span>
          </a>
        </div>
      </footer>
    </div>
  );
}
