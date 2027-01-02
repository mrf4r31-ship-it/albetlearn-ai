"use client";

import { useState } from "react";
import {
  ArrowRight,
  BrainCircuit,
  ChevronDown,
  FileText,
  Image as ImageIcon,
  Layers,
  LogIn,
  Mic,
  Moon,
  PlayCircle,
  Sparkles,
  Sun,
  Swords,
  Volume2,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { useSettingsStore } from "@/store/useSettingsStore";
import { APP_INFO } from "@/lib/appInfo";
import { InstagramIcon } from "@/components/common/InstagramIcon";
import { TikTokIcon } from "@/components/common/TikTokIcon";
import { LiveWorkspacePreview } from "@/components/landing/LiveWorkspacePreview";

const FORMAT_ITEMS = [
  { label: "PDF + OCR", icon: FileText },
  { label: "PPTX / DOCX", icon: FileText },
  { label: "YouTube", icon: PlayCircle },
  { label: "Foto Catatan", icon: ImageIcon },
  { label: "Topik AI", icon: Sparkles },
] as const;

const FAQ_ITEMS = [
  {
    q: "Gratis dan langsung pakai?",
    a: "Ya, tanpa API key. Data tersimpan lokal di browser atau sinkron lewat akun Google.",
  },
  {
    q: "Bisa dipakai saat offline?",
    a: "Bisa. Semua modul, catatan, flashcard, dan kuis tersimpan di perangkatmu.",
  },
  {
    q: "Hasil AI bisa diedit manual?",
    a: "Bisa. Catatan, peta konsep, kartu, dan soal kuis bisa diubah langsung kapan saja.",
  },
] as const;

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

  const handleToggleTheme = () => {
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

      {/* Floating Pill Navbar (Pelajarin.ai Clean-Room Pattern) */}
      <header className="sticky top-0 z-40 px-4 pt-3 pb-2 sm:px-6">
        <div
          className="mx-auto flex max-w-5xl items-center justify-between gap-2 rounded-full border border-[var(--border-subtle)] px-3.5 py-2 sm:px-4 backdrop-blur-md"
          style={{ background: "var(--surface-dock)" }}
        >
          <a href="#top" className="flex min-w-0 items-center gap-2 text-left">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--highlight)]">
              <BrainCircuit className="h-4 w-4" aria-hidden="true" />
            </div>
            <span className="truncate text-sm font-bold tracking-tight text-[var(--text-primary)]">
              AlbetLearn.ai
            </span>
          </a>

          <nav
            aria-label="Navigasi Landing"
            className="hidden md:flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]"
          >
            {[
              { href: "#simulator", label: "Demo" },
              { href: "#fitur", label: "Fitur" },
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

          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label="Ganti tema gelap atau terang"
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
              <span>{moduleCount > 0 ? "Lanjut" : "Mulai"}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="outline-none">
        {/* HERO + LIVE SIMULATOR */}
        <section
          id="top"
          className="navy-hero-glow relative overflow-hidden px-4 pt-8 pb-10 sm:px-6 sm:pt-12 sm:pb-14"
        >
          <div className="mx-auto max-w-5xl text-center">
            <h1 className="mx-auto max-w-2xl text-3xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-5xl leading-[1.12]">
              Belajar Lebih Cepat,{" "}
              <span className="text-[var(--highlight)]">Paham Lebih Dalam</span>
            </h1>

            <p className="mx-auto mt-3 max-w-md text-sm text-[var(--text-secondary)] sm:text-base">
              Unggah materi apa pun — langsung siap latihan.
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
                <span>{loadingDemo ? "Menyiapkan..." : "Coba Modul Demo"}</span>
              </button>
            </div>

            {/* Live Interactive Workspace Simulator */}
            <div id="simulator" className="scroll-mt-20">
              <LiveWorkspacePreview onStartLearning={onStartLearning} />
            </div>
          </div>
        </section>

        {/* NUMBERED VISUAL BENTO GRID (#fitur — Pelajarin.ai Pattern: Visual Micro-UI, Zero Text Walls) */}
        <section
          id="fitur"
          className="scroll-mt-20 px-4 py-8 sm:px-6 sm:py-10"
        >
          <div className="mx-auto max-w-5xl grid grid-cols-1 gap-4 md:grid-cols-12">
            {/* 01: Peta Pos & Catatan */}
            <article className="bento-card flex flex-col justify-between gap-4 p-5 md:col-span-7">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold tracking-tight text-[var(--text-primary)]">
                  Peta Pos &amp; Catatan
                </h2>
                <span className="font-mono text-xs font-semibold text-[var(--text-muted)]">
                  01
                </span>
              </div>

              {/* Micro UI Preview */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  {[
                    { num: "01", label: "Dasar", state: "done" },
                    { num: "02", label: "Inti", state: "active" },
                    { num: "03", label: "Kasus", state: "next" },
                  ].map((step, i) => (
                    <div key={step.num} className="flex flex-1 items-center gap-1.5">
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold ${
                          step.state === "done"
                            ? "bg-[var(--status-ok-soft)] text-[var(--status-ok)]"
                            : step.state === "active"
                              ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                              : "bg-[var(--surface-elevated)] text-[var(--text-muted)]"
                        }`}
                      >
                        {step.num}
                      </span>
                      <span className="truncate text-xs font-medium text-[var(--text-secondary)]">
                        {step.label}
                      </span>
                      {i < 2 && (
                        <span className="hidden sm:block h-px flex-1 bg-[var(--border-subtle)]" />
                      )}
                    </div>
                  ))}
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--ring-track)]">
                  <div className="h-full w-2/3 rounded-full bg-[var(--accent-bg)]" />
                </div>
              </div>
            </article>

            {/* 02: Flashcard FSRS */}
            <article className="bento-card flex flex-col justify-between gap-4 p-5 md:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold tracking-tight text-[var(--text-primary)]">
                  Flashcard FSRS
                </h2>
                <span className="font-mono text-xs font-semibold text-[var(--text-muted)]">
                  02
                </span>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5 space-y-3">
                <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                  <Layers className="h-3.5 w-3.5 text-[var(--highlight)]" aria-hidden="true" />
                  <span className="truncate">Siklus Calvin berlangsung di…</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-center font-mono text-[10px] font-semibold">
                  <span className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] py-1.5 text-[var(--text-muted)]">
                    Tebak
                  </span>
                  <span className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] py-1.5 text-[var(--status-warn)]">
                    Ragu
                  </span>
                  <span className="rounded-lg border border-[var(--accent-bg)] bg-[var(--accent-soft)] py-1.5 text-[var(--highlight)]">
                    Yakin
                  </span>
                </div>
              </div>
            </article>

            {/* 03: Kuis & Boss Bab */}
            <article className="bento-card flex flex-col justify-between gap-4 p-5 md:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold tracking-tight text-[var(--text-primary)]">
                  Kuis &amp; Boss Bab
                </h2>
                <span className="font-mono text-xs font-semibold text-[var(--text-muted)]">
                  03
                </span>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                    <Swords className="h-3.5 w-3.5 text-[var(--status-danger)]" aria-hidden="true" />
                    <span>Boss Bab</span>
                  </span>
                  <span className="font-mono text-[11px] font-bold tabular-nums text-[var(--status-ok)]">
                    Rank S · 94%
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px] text-[var(--text-secondary)]">
                  <span className="rounded-lg bg-[var(--surface-panel)] px-2 py-1 text-center">
                    PG
                  </span>
                  <span className="rounded-lg bg-[var(--surface-panel)] px-2 py-1 text-center">
                    Esai AI
                  </span>
                  <span className="rounded-lg bg-[var(--surface-panel)] px-2 py-1 text-center">
                    Blitz 60s
                  </span>
                </div>
              </div>
            </article>

            {/* 04: Makima AI Studio (Signature High-Contrast Spotlight Card) */}
            <article className="bento-card flex flex-col justify-between gap-4 border-[var(--accent-bg)]/40 bg-[var(--surface-elevated)] p-5 md:col-span-7">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold tracking-tight text-[var(--text-primary)]">
                  Makima AI Studio
                </h2>
                <span className="font-mono text-xs font-semibold text-[var(--highlight)]">
                  04
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3.5">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent-bg)] text-[var(--accent-fg)]">
                    <Mic className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      Telepon 2-Arah &amp; Bedah Soal
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                      <Volume2 className="h-3 w-3 text-[var(--highlight)]" aria-hidden="true" />
                      <span>Voice Live · Podcast · Feynman</span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onStartLearning}
                  className="btn-secondary min-h-[34px] px-3 text-xs"
                >
                  <span>Buka</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            </article>
          </div>
        </section>

        {/* SUPPORTED FORMATS STRIP (#format) */}
        <section id="format" className="scroll-mt-20 px-4 py-4 sm:px-6">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-2">
            {FORMAT_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <span
                  key={item.label}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)]"
                >
                  <Icon className="h-3.5 w-3.5 text-[var(--highlight)]" aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
              );
            })}
          </div>
        </section>

        {/* COMPACT FAQ (#faq) */}
        <section id="faq" className="scroll-mt-20 px-4 py-10 sm:px-6">
          <div className="mx-auto max-w-2xl">
            <h2 className="text-center text-lg font-bold tracking-tight text-[var(--text-primary)]">
              FAQ
            </h2>

            <div className="mt-4 space-y-2">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaqIndex === idx;
                return (
                  <div key={item.q} className="bento-card overflow-hidden">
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
      </main>

      {/* CLEAN FOOTER */}
      <footer className="mx-auto mt-4 flex max-w-5xl flex-col items-center justify-between gap-3 border-t border-[var(--border-subtle)] px-4 py-6 text-xs text-[var(--text-muted)] sm:flex-row sm:px-6">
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

        <div className="flex flex-wrap items-center justify-center gap-2">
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
