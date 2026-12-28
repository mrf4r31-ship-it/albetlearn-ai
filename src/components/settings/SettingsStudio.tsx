"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  Cpu,
  Crown,
  Database,
  Download,
  Eye,
  Flame,
  LayoutGrid,
  Repeat,
  RotateCcw,
  Sliders,
  Timer,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { LEARNING_MODES, type SettingsTabId } from "@/lib/modes";
import { ModeIcon } from "@/components/shell/ModeIcon";
import {
  exportAlbetLearnBackup,
  importAlbetLearnBackup,
  resetAllAlbetLearnData,
} from "@/lib/db/backup";
import {
  PRESET_DEFINITIONS,
  useSettingsStore,
  type FeynmanVoiceLang,
  type FeedbackTiming,
  type PresetId,
  type QuizDifficultySetting,
  type QuizFocusSetting,
  type QuizFormatSetting,
  type QuizOrder,
  type RubricStrictness,
  type TextSize,
  type ThemeMode,
  type TutorStyle,
} from "@/store/useSettingsStore";
import type { ContentDepth, ContentLanguage } from "@/lib/db/dexie";

interface SettingsStudioProps {
  open: boolean;
  activeTab: SettingsTabId;
  onTabChange: (tab: SettingsTabId) => void;
  onDataChanged: () => Promise<void>;
  onClose: () => void;
}

const TABS: {
  id: SettingsTabId;
  label: string;
  shortLabel: string;
  icon: typeof LayoutGrid;
}[] = [
  { id: "modes", label: "Mode Belajar", shortLabel: "Mode", icon: LayoutGrid },
  { id: "extraction", label: "Ekstraksi & AI", shortLabel: "AI", icon: Cpu },
  { id: "cognitive", label: "Mesin Kognitif", shortLabel: "Kognitif", icon: Brain },
  { id: "session", label: "Kuis, Feynman & Drill", shortLabel: "Sesi", icon: Timer },
  { id: "appearance", label: "Tampilan & Data", shortLabel: "Tampilan", icon: Eye },
];

const PRESET_ORDER: PresetId[] = [
  "mastery_penuh",
  "kebut_ujian",
  "fokus_konsep_esai",
  "hafalan_kilat",
  "kustom",
];

function PresetIcon({
  presetId,
  className,
}: {
  presetId: PresetId;
  className?: string;
}) {
  switch (presetId) {
    case "mastery_penuh":
      return <Crown className={className} />;
    case "kebut_ujian":
      return <Flame className={className} />;
    case "fokus_konsep_esai":
      return <BookOpen className={className} />;
    case "hafalan_kilat":
      return <Repeat className={className} />;
    case "kustom":
      return <Sliders className={className} />;
  }
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
  badge,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  badge?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="w-full flex items-center justify-between gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-4 py-3.5 text-left transition-colors hover:border-[var(--border-strong)]"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-[var(--text-primary)]">
            {label}
          </span>
          {badge && (
            <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
              {badge}
            </span>
          )}
        </div>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
          {description}
        </p>
      </div>
      <span
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
          checked
            ? "border-[var(--accent-bg)] bg-[var(--accent-bg)]"
            : "border-[var(--border-strong)] bg-[var(--surface-panel)]"
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full transition-transform ${
            checked
              ? "translate-x-5.5 bg-[var(--accent-fg)]"
              : "translate-x-1 bg-[var(--text-secondary)]"
          }`}
        />
      </span>
    </button>
  );
}

function SegmentedOption<T extends string>({
  label,
  description,
  value,
  options,
  onChange,
}: {
  label: string;
  description?: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (next: T) => void;
}) {
  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-4">
      <div className="mb-3">
        <div className="text-sm font-semibold text-[var(--text-primary)]">
          {label}
        </div>
        {description && (
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {description}
          </p>
        )}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {options.map((opt) => {
          const active = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => onChange(opt.value)}
              className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                active
                  ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                  : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              }`}
            >
              {active && <Check className="h-3.5 w-3.5 shrink-0" />}
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function SliderRow({
  label,
  description,
  value,
  min,
  max,
  step = 1,
  formatValue,
  disabled = false,
  onChange,
}: {
  label: string;
  description: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  formatValue: (v: number) => string;
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <div
      className={`rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] p-4 transition-opacity ${
        disabled ? "opacity-45" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-[var(--text-primary)]">
            {label}
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {description}
          </p>
        </div>
        <span className="shrink-0 rounded-md border border-[var(--border-strong)] bg-[var(--surface-panel)] px-2 py-0.5 font-mono text-xs font-bold text-[var(--text-primary)]">
          {formatValue(value)}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="albet-slider mt-3 w-full"
      />
      <div className="mt-1 flex justify-between font-mono text-[10px] text-[var(--text-muted)]">
        <span>{formatValue(min)}</span>
        <span>{formatValue(max)}</span>
      </div>
    </div>
  );
}

export function SettingsStudio({
  open,
  activeTab,
  onTabChange,
  onDataChanged,
  onClose,
}: SettingsStudioProps) {
  const {
    activePreset,
    learningModes,
    extraction,
    cognitive,
    session,
    appearance,
    applyPreset,
    toggleLearningMode,
    updateExtraction,
    updateCognitive,
    updateSession,
    updateAppearance,
    resetDefaults,
  } = useSettingsStore();

  const [dataBusy, setDataBusy] = useState(false);
  const [dataNotice, setDataNotice] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);
  const [resetModalOpen, setResetModalOpen] = useState(false);

  const importInputRef = useRef<HTMLInputElement>(null);

  const enabledModeCount = Object.values(learningModes).filter(Boolean).length;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (resetModalOpen) setResetModalOpen(false);
        else onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, resetModalOpen, onClose]);

  const handleExportBackup = async () => {
    if (dataBusy) return;
    setDataBusy(true);
    setDataNotice(null);
    try {
      const { filename, counts } = await exportAlbetLearnBackup();
      setDataNotice({
        type: "ok",
        text: `Backup diekspor ke ${filename} (${counts.modules} modul, ${counts.nodes} node, ${counts.flashcards} kartu, ${counts.quizzes} soal, ${counts.studyLogs} log).`,
      });
    } catch (err) {
      setDataNotice({
        type: "error",
        text:
          err instanceof Error ? err.message : "Gagal mengekspor backup JSON.",
      });
    } finally {
      setDataBusy(false);
    }
  };

  const handleImportFile = async (file: File) => {
    if (dataBusy) return;
    setDataBusy(true);
    setDataNotice(null);
    try {
      const text = await file.text();
      const counts = await importAlbetLearnBackup(text);
      await onDataChanged();
      setDataNotice({
        type: "ok",
        text: `Backup berhasil dipulihkan (${counts.modules} modul, ${counts.nodes} node, ${counts.flashcards} kartu, ${counts.quizzes} soal).`,
      });
    } catch (err) {
      setDataNotice({
        type: "error",
        text:
          err instanceof Error ? err.message : "Gagal mengimpor file backup.",
      });
    } finally {
      setDataBusy(false);
    }
  };

  const handleConfirmResetAllData = async () => {
    if (dataBusy) return;
    setDataBusy(true);
    setDataNotice(null);
    try {
      await resetAllAlbetLearnData();
      await onDataChanged();
      setResetModalOpen(false);
      setDataNotice({
        type: "ok",
        text: "Seluruh data modul, node, kartu FSRS, kuis, dan log belajar di AlbetLearnDB telah dihapus.",
      });
    } catch (err) {
      setDataNotice({
        type: "error",
        text:
          err instanceof Error ? err.message : "Gagal mereset data lokal.",
      });
    } finally {
      setDataBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Settings Studio"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: appearance.reducedMotion ? 0 : 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/70 backdrop-blur-[2px]"
          />

          <motion.aside
            initial={appearance.reducedMotion ? { x: 0 } : { x: "100%" }}
            animate={{ x: 0 }}
            exit={appearance.reducedMotion ? { opacity: 0 } : { x: "100%" }}
            transition={{
              type: "tween",
              duration: appearance.reducedMotion ? 0 : 0.2,
            }}
            className="relative z-10 flex h-dvh w-full max-w-2xl flex-col border-l border-[var(--border-strong)] bg-[var(--surface-panel)] shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5 sm:py-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--accent-bg)] text-[var(--accent-fg)]">
                  <Sliders className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="truncate text-base font-bold tracking-tight text-[var(--text-primary)]">
                      Settings Studio
                    </h2>
                    <span className="hidden sm:inline-flex items-center rounded-md border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                      Real-Time
                    </span>
                  </div>
                  <p className="truncate text-xs text-[var(--text-secondary)]">
                    Preset aktif:{" "}
                    <span className="font-semibold text-[var(--text-primary)]">
                      {PRESET_DEFINITIONS[activePreset].label}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={resetDefaults}
                  title="Reset pengaturan ke bawaan"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-2.5 py-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Reset</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Tutup Settings Studio"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* 5 Quick Presets Strip */}
            <div className="border-b border-[var(--border-subtle)] bg-[var(--surface-bg)] px-4 py-3 sm:px-5 sm:py-3.5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[var(--text-muted)]">
                  5 Preset Cepat
                </span>
                <span className="text-[11px] text-[var(--text-secondary)] truncate max-w-[65%]">
                  {PRESET_DEFINITIONS[activePreset].shortDesc}
                </span>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1 snap-x">
                {PRESET_ORDER.map((presetId) => {
                  const preset = PRESET_DEFINITIONS[presetId];
                  const isSelected = activePreset === presetId;
                  return (
                    <button
                      key={presetId}
                      type="button"
                      onClick={() => applyPreset(presetId)}
                      className={`inline-flex shrink-0 snap-start items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                        isSelected
                          ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <PresetIcon presetId={presetId} className="h-3.5 w-3.5" />
                      <span>{preset.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 5 Tabs Navigation */}
            <div
              role="tablist"
              aria-label="Kategori Pengaturan"
              className="grid grid-cols-5 border-b border-[var(--border-subtle)] bg-[var(--surface-panel)] px-1.5 pt-1.5 sm:px-2 sm:pt-2"
            >
              {TABS.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => onTabChange(tab.id)}
                    className={`flex min-h-[48px] flex-col items-center justify-center gap-1 border-b-2 px-1 py-2 text-[11px] font-semibold transition-colors ${
                      isActive
                        ? "border-[var(--accent-bg)] text-[var(--text-primary)]"
                        : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span className="truncate max-w-full sm:hidden">
                      {tab.shortLabel}
                    </span>
                    <span className="hidden sm:inline truncate max-w-full">
                      {tab.id === "appearance" ? "Tampilan & Data" : tab.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Tab Content */}
            <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-5 sm:py-5 space-y-3">
              {activeTab === "modes" && (
                <>
                  <div className="mb-1 flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">
                        Mode Belajar Aktif ({enabledModeCount}/5)
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Mode yang dimatikan langsung disembunyikan dari navigasi
                        utama.
                      </p>
                    </div>
                  </div>
                  <div className="space-y-2.5">
                    {LEARNING_MODES.map((mode) => {
                      const enabled = learningModes[mode.id];
                      return (
                        <button
                          key={mode.id}
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          onClick={() => toggleLearningMode(mode.id)}
                          className={`w-full flex items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left transition-colors ${
                            enabled
                              ? "border-[var(--border-strong)] bg-[var(--surface-elevated)]"
                              : "border-[var(--border-subtle)] bg-[var(--surface-bg)] opacity-65 hover:opacity-90"
                          }`}
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <div
                              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                                enabled
                                  ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                                  : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-muted)]"
                              }`}
                            >
                              <ModeIcon mode={mode.id} className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-[var(--text-primary)]">
                                {mode.label}
                              </div>
                              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                                {mode.tagline}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                              enabled
                                ? "border-[var(--accent-bg)] bg-[var(--accent-bg)]"
                                : "border-[var(--border-strong)] bg-[var(--surface-panel)]"
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 rounded-full transition-transform ${
                                enabled
                                  ? "translate-x-5.5 bg-[var(--accent-fg)]"
                                  : "translate-x-1 bg-[var(--text-secondary)]"
                              }`}
                            />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              {activeTab === "extraction" && (
                <>
                  <SegmentedOption<ContentDepth>
                    label="Kedalaman Materi"
                    description="Menentukan detail ringkasan konsep dan kerumitan turunan saat ingesti AI."
                    value={extraction.depth}
                    options={[
                      { value: "ringkas", label: "Ringkas" },
                      { value: "seimbang", label: "Seimbang" },
                      { value: "mendalam", label: "Mendalam" },
                    ]}
                    onChange={(depth) => updateExtraction({ depth })}
                  />

                  <SegmentedOption<ContentLanguage>
                    label="Bahasa Ekstraksi"
                    description="Bahasa output untuk node konsep, kartu flashcard, dan soal kuis."
                    value={extraction.language}
                    options={[
                      { value: "id", label: "Indonesia" },
                      { value: "en", label: "English" },
                      { value: "bilingual", label: "Bilingual" },
                    ]}
                    onChange={(language) => updateExtraction({ language })}
                  />

                  <SegmentedOption<QuizFormatSetting>
                    label="Format Kuis Default"
                    description="Jenis soal utama yang dihasilkan saat memecah modul belajar."
                    value={extraction.quizFormat}
                    options={[
                      { value: "pilihan_ganda", label: "Pilihan Ganda" },
                      { value: "esai", label: "Esai" },
                      { value: "campuran", label: "Campuran" },
                    ]}
                    onChange={(quizFormat) => updateExtraction({ quizFormat })}
                  />

                  <SegmentedOption<TutorStyle>
                    label="Gaya Tutor AI"
                    description="Cara AI menuntun jawaban saat sesi Feynman & pembahasan miskonsepsi."
                    value={extraction.tutorStyle}
                    options={[
                      { value: "socratic", label: "Socratic" },
                      { value: "langsung", label: "Langsung" },
                      { value: "analogi", label: "Analogi" },
                    ]}
                    onChange={(tutorStyle) => updateExtraction({ tutorStyle })}
                  />

                  <SliderRow
                    label="Target Jumlah Node Konsep"
                    description="Perkiraan jumlah simpul konsep pada Knowledge Graph per modul."
                    value={extraction.targetNodeCount}
                    min={4}
                    max={30}
                    formatValue={(v) => `${v} node`}
                    onChange={(targetNodeCount) =>
                      updateExtraction({ targetNodeCount })
                    }
                  />

                  <SliderRow
                    label="Target Jumlah Kartu Flashcard"
                    description="Jumlah kartu Active Recall FSRS yang diekstrak dari satu modul."
                    value={extraction.targetCardCount}
                    min={5}
                    max={60}
                    formatValue={(v) => `${v} kartu`}
                    onChange={(targetCardCount) =>
                      updateExtraction({ targetCardCount })
                    }
                  />
                </>
              )}

              {activeTab === "cognitive" && (
                <>
                  <ToggleRow
                    label="Mastery Gating"
                    description="Bahasa awam: Materi lanjutan terkunci dulu sampai kamu benar-benar paham konsep dasarnya."
                    checked={cognitive.masteryGating}
                    badge="PRASYARAT"
                    onChange={(masteryGating) =>
                      updateCognitive({ masteryGating })
                    }
                  />

                  <ToggleRow
                    label="FIRe (Fractional Implicit Repetition)"
                    description="Bahasa awam: Saat kamu menguasai materi lanjutan, materi prasyaratnya otomatis ikut dapat nilai tambah."
                    checked={cognitive.fireEnabled}
                    badge="FIRe"
                    onChange={(fireEnabled) => updateCognitive({ fireEnabled })}
                  />

                  <SliderRow
                    label="Bobot Kredit FIRe (%)"
                    description="Bahasa awam: Seberapa besar bonus nilai yang mengalir mundur ke konsep prasyarat setiap kali kamu lancar."
                    value={cognitive.fireCreditWeight}
                    min={10}
                    max={80}
                    step={5}
                    disabled={!cognitive.fireEnabled}
                    formatValue={(v) => `${v}%`}
                    onChange={(fireCreditWeight) =>
                      updateCognitive({ fireCreditWeight })
                    }
                  />

                  <ToggleRow
                    label="Confidence Calibration"
                    description="Bahasa awam: Pilih tingkat yakin sebelum buka jawaban, supaya ketahuan mana yang paham betulan vs cuma merasa bisa."
                    checked={cognitive.confidenceCalibration}
                    onChange={(confidenceCalibration) =>
                      updateCognitive({ confidenceCalibration })
                    }
                  />

                  <ToggleRow
                    label="Loop Miskonsepsi"
                    description="Bahasa awam: Kalau kamu yakin banget tapi ternyata salah, kartu langsung diulang lagi 2 langkah kemudian."
                    checked={cognitive.misconceptionLoop}
                    onChange={(misconceptionLoop) =>
                      updateCognitive({ misconceptionLoop })
                    }
                  />

                  <SliderRow
                    label="BKT Mastery Threshold"
                    description="Bahasa awam: Batas minimal skor paham agar sebuah topik dianggap tuntas (berwarna hijau)."
                    value={cognitive.bktThreshold}
                    min={0.5}
                    max={0.95}
                    step={0.01}
                    formatValue={(v) => `${Math.round(v * 100)}%`}
                    onChange={(bktThreshold) =>
                      updateCognitive({ bktThreshold })
                    }
                  />

                  <SliderRow
                    label="Target Retensi FSRS"
                    description="Bahasa awam: Jadwal pengulangan pintar — makin tinggi target ingat, makin sering kartu muncul agar tidak lupa."
                    value={cognitive.fsrsTargetRetention}
                    min={0.75}
                    max={0.97}
                    step={0.01}
                    formatValue={(v) => `${Math.round(v * 100)}%`}
                    onChange={(fsrsTargetRetention) =>
                      updateCognitive({ fsrsTargetRetention })
                    }
                  />
                </>
              )}

              {activeTab === "session" && (
                <>
                  <SliderRow
                    label="Jumlah Soal Kuis"
                    description="Sumber tunggal jumlah soal (3–30) untuk ekstraksi modul baru, sesi kuis, dan generate soal AI."
                    value={session.quizQuestionCount}
                    min={3}
                    max={30}
                    step={1}
                    formatValue={(v) => `${v} soal`}
                    onChange={(quizQuestionCount) =>
                      updateSession({ quizQuestionCount })
                    }
                  />

                  <SegmentedOption<QuizDifficultySetting>
                    label="Tingkat Kesulitan Kuis"
                    description="Adaptif otomatis membagi kesulitan berdasarkan skor penguasaan (BKT) tiap konsep."
                    value={session.quizDifficulty}
                    options={[
                      { value: "easy", label: "Mudah" },
                      { value: "medium", label: "Sedang" },
                      { value: "hard", label: "Sulit (HOTS)" },
                      { value: "adaptive", label: "Adaptif" },
                    ]}
                    onChange={(quizDifficulty) =>
                      updateSession({ quizDifficulty })
                    }
                  />

                  <SegmentedOption<QuizFocusSetting>
                    label="Fokus Topik Kuis"
                    description="Pilih apakah kuis mencakup seluruh konsep modul atau fokus pada topik terlemah."
                    value={session.quizFocus}
                    options={[
                      { value: "all", label: "Semua Topik" },
                      { value: "weak", label: "Topik Lemah Saja" },
                    ]}
                    onChange={(quizFocus) => updateSession({ quizFocus })}
                  />

                  <SegmentedOption<QuizOrder>
                    label="Urutan Soal Kuis"
                    description="Interleaving mencampur lintas konsep untuk retensi jangka panjang."
                    value={session.quizOrder}
                    options={[
                      { value: "interleaved", label: "Interleaving" },
                      { value: "berurutan", label: "Berurutan" },
                    ]}
                    onChange={(quizOrder) => updateSession({ quizOrder })}
                  />

                  <SegmentedOption<FeedbackTiming>
                    label="Waktu Pembahasan"
                    description="Tampilkan umpan balik segera setelah menjawab atau di akhir sesi kuis."
                    value={session.feedbackTiming}
                    options={[
                      { value: "instan", label: "Instan" },
                      { value: "akhir_sesi", label: "Akhir Sesi" },
                    ]}
                    onChange={(feedbackTiming) =>
                      updateSession({ feedbackTiming })
                    }
                  />

                  <SliderRow
                    label="Timer Per Soal"
                    description="Batas waktu per soal kuis (0 detik = tanpa batas waktu)."
                    value={session.questionTimerSeconds}
                    min={0}
                    max={120}
                    step={15}
                    formatValue={(v) => (v === 0 ? "Nonaktif" : `${v} dtk`)}
                    onChange={(questionTimerSeconds) =>
                      updateSession({ questionTimerSeconds })
                    }
                  />

                  <ToggleRow
                    label="Input Suara Feynman"
                    description="Aktifkan dikte suara Web Speech API saat menjelaskan konsep pada mode Feynman."
                    checked={session.feynmanVoiceEnabled}
                    badge="VOICE"
                    onChange={(feynmanVoiceEnabled) =>
                      updateSession({ feynmanVoiceEnabled })
                    }
                  />

                  <SegmentedOption<FeynmanVoiceLang>
                    label="Bahasa Suara Feynman"
                    description="Kode bahasa pengenalan suara untuk sesi Feynman Voice."
                    value={session.feynmanVoiceLang}
                    options={[
                      { value: "id-ID", label: "Indonesia (id-ID)" },
                      { value: "en-US", label: "English (en-US)" },
                    ]}
                    onChange={(feynmanVoiceLang) =>
                      updateSession({ feynmanVoiceLang })
                    }
                  />

                  <SegmentedOption<RubricStrictness>
                    label="Ketatnya Rubrik Penilaian"
                    description="Standar evaluasi tutor AI terhadap penjelasan Feynman dan jawaban esai."
                    value={session.rubricStrictness}
                    options={[
                      { value: "longgar", label: "Longgar" },
                      { value: "standar", label: "Standar" },
                      { value: "ketat", label: "Ketat" },
                    ]}
                    onChange={(rubricStrictness) =>
                      updateSession({ rubricStrictness })
                    }
                  />

                  <SliderRow
                    label="Durasi Drill Cram H-1"
                    description="Durasi default satu putaran Fast-Recall Cram menjelang ujian."
                    value={session.drillDurationMinutes}
                    min={3}
                    max={30}
                    step={1}
                    formatValue={(v) => `${v} menit`}
                    onChange={(drillDurationMinutes) =>
                      updateSession({ drillDurationMinutes })
                    }
                  />
                </>
              )}

              {activeTab === "appearance" && (
                <>
                  <SegmentedOption<ThemeMode>
                    label="Tema Biru Tua & Kontras Tinggi"
                    description="Deep Navy sebagai identitas utama, AMOLED untuk layar OLED, atau Light Navy untuk ruang terang."
                    value={appearance.theme}
                    options={[
                      { value: "dark", label: "Deep Navy" },
                      { value: "amoled", label: "AMOLED" },
                      { value: "light", label: "Light Navy" },
                    ]}
                    onChange={(theme) => updateAppearance({ theme })}
                  />

                  <SegmentedOption<TextSize>
                    label="Ukuran Teks"
                    description="Menskalakan tipografi seluruh antarmuka secara proporsional."
                    value={appearance.textSize}
                    options={[
                      { value: "sm", label: "Kecil (SM)" },
                      { value: "md", label: "Standar (MD)" },
                      { value: "lg", label: "Besar (LG)" },
                    ]}
                    onChange={(textSize) => updateAppearance({ textSize })}
                  />

                  <ToggleRow
                    label="Mode Zen (Shortcut: Z)"
                    description="Sembunyikan sidebar & elemen navigasi sekunder untuk fokus penuh tanpa distraksi."
                    checked={appearance.zenMode}
                    badge="FOKUS"
                    onChange={(zenMode) => updateAppearance({ zenMode })}
                  />

                  <ToggleRow
                    label="Efek Suara Tactile (Web Audio)"
                    description="Suara umpan balik tipis saat membalik kartu, combo benar pentatonik, dan naik level."
                    checked={appearance.soundEnabled}
                    badge="AUDIO"
                    onChange={(soundEnabled) =>
                      updateAppearance({ soundEnabled })
                    }
                  />

                  {appearance.soundEnabled && (
                    <SliderRow
                      label="Volume Efek Suara"
                      description="Atur tingkat kenyaringan efek suara prosedural."
                      value={Math.round((appearance.soundVolume ?? 0.4) * 100)}
                      min={10}
                      max={100}
                      step={5}
                      formatValue={(v) => `${v}%`}
                      onChange={(pct) =>
                        updateAppearance({ soundVolume: pct / 100 })
                      }
                    />
                  )}

                  <ToggleRow
                    label="Reduced Motion"
                    description="Matikan transisi dan animasi gerak non-esensial di seluruh aplikasi."
                    checked={appearance.reducedMotion}
                    onChange={(reducedMotion) =>
                      updateAppearance({ reducedMotion })
                    }
                  />

                  {/* Backup & Data Management (AlbetLearnDB) */}
                  <div className="mt-2 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-4 space-y-3">
                    <div className="flex items-center gap-2">
                      <Database className="h-4 w-4 text-[var(--text-primary)]" />
                      <div>
                        <h3 className="text-sm font-bold text-[var(--text-primary)]">
                          Backup & Manajemen Data (AlbetLearnDB)
                        </h3>
                        <p className="text-xs text-[var(--text-secondary)]">
                          Ekspor/impor seluruh modul, DAG, kartu FSRS, kuis, dan
                          riwayat belajar tervalidasi Zod.
                        </p>
                      </div>
                    </div>

                    <input
                      ref={importInputRef}
                      type="file"
                      accept=".json,application/json"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleImportFile(file);
                        e.target.value = "";
                      }}
                    />

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        disabled={dataBusy}
                        onClick={() => void handleExportBackup()}
                        className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-3.5 py-2.5 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-50"
                      >
                        <Download className="h-4 w-4" />
                        <span>Export Backup (.json)</span>
                      </button>

                      <button
                        type="button"
                        disabled={dataBusy}
                        onClick={() => importInputRef.current?.click()}
                        className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3.5 py-2.5 text-xs font-bold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-50"
                      >
                        <Upload className="h-4 w-4" />
                        <span>Import Backup (.json)</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={dataBusy}
                      onClick={() => setResetModalOpen(true)}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#ef4444] bg-[rgba(239,68,68,0.1)] px-3.5 py-2.5 text-xs font-bold text-[#ef4444] transition-colors hover:bg-[rgba(239,68,68,0.18)] disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                      <span>Reset Semua Data</span>
                    </button>

                    {dataNotice && (
                      <div
                        className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
                          dataNotice.type === "ok"
                            ? "border-[#22c55e] bg-[rgba(34,197,94,0.1)] text-[var(--text-primary)]"
                            : "border-[#ef4444] bg-[rgba(239,68,68,0.1)] text-[var(--text-primary)]"
                        }`}
                      >
                        {dataNotice.type === "ok" ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#22c55e]" />
                        ) : (
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#ef4444]" />
                        )}
                        <span>{dataNotice.text}</span>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--surface-bg)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-[11px] text-[var(--text-muted)] sm:px-5">
              <span className="font-mono">albetlearn-settings-v1</span>
              <span>Tersimpan lokal & offline-first</span>
            </div>
          </motion.aside>

          {/* Reset All Data Confirmation Modal */}
          {resetModalOpen && (
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="reset-modal-title"
              className="fixed inset-0 z-60 flex items-center justify-center p-4"
            >
              <div
                onClick={() => setResetModalOpen(false)}
                className="fixed inset-0 bg-black/75"
              />
              <div className="relative z-10 w-full max-w-md rounded-2xl border-2 border-[#ef4444] bg-[var(--surface-panel)] p-5 shadow-2xl space-y-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[rgba(239,68,68,0.16)] text-[#ef4444]">
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                  <div>
                    <h3
                      id="reset-modal-title"
                      className="text-base font-bold text-[var(--text-primary)]"
                    >
                      Hapus Semua Data AlbetLearnDB?
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                      Tindakan ini akan menghapus permanen seluruh modul, node
                      Knowledge Graph, kartu FSRS, bank soal kuis, dan riwayat
                      belajar lokal. Ekspor backup JSON terlebih dahulu jika Anda
                      masih memerlukannya.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={() => setResetModalOpen(false)}
                    className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)]"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={dataBusy}
                    onClick={() => void handleConfirmResetAllData()}
                    className="rounded-xl border border-[#ef4444] bg-[#ef4444] px-4 py-2 text-xs font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {dataBusy ? "Menghapus..." : "Ya, Hapus Semua Data"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </AnimatePresence>
  );
}
