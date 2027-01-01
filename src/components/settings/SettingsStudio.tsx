"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudOff,
  Database,
  Download,
  Loader2,
  LogIn,
  RefreshCw,
  RotateCcw,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Upload,
  User as UserIcon,
  Volume2,
  Wrench,
  X,
} from "lucide-react";
import {
  LEARNING_MODES,
  normalizeSettingsTab,
  type SettingsTabId,
} from "@/lib/modes";
import { APP_INFO } from "@/lib/appInfo";
import { InstagramIcon } from "@/components/common/InstagramIcon";
import { TikTokIcon } from "@/components/common/TikTokIcon";
import { ModeIcon } from "@/components/shell/ModeIcon";
import { useAuth } from "@/components/auth/AuthProvider";
import {
  exportAlbetLearnBackup,
  importAlbetLearnBackup,
  resetAllAlbetLearnData,
} from "@/lib/db/backup";
import {
  clearCustomVrmModel,
  saveCustomVrmModel,
} from "@/lib/companion/vrmStorage";
import {
  clearTtsAudioCache,
  getTtsCacheStats,
} from "@/lib/companion/ttsClient";
import {
  MAKIMA_NAME,
  type CompanionDepthPreference,
  type PersonaTonePreset,
  type TouchPatiencePreset,
  type VoiceStylePreset,
} from "@/lib/companion/makimaPersona";
import {
  getIndonesianFemaleVoices,
  makimaTelemetryChannel,
  resolveActiveVoiceProfile,
  useCompanionStore,
  VOICE_PROFILE_OPTIONS,
  type RenderQualityMode,
  type VoiceProfileId,
} from "@/store/useCompanionStore";
import { loadMakimaManifest } from "@/lib/companion/manifest";
import {
  DEFAULT_APPEARANCE,
  PRESET_DEFINITIONS,
  useSettingsStore,
  type DailyGoalMinutes,
  type FeedbackTiming,
  type FeynmanVoiceLang,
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
  icon: typeof Sliders;
}[] = [
  { id: "general", label: "Umum", icon: Sliders },
  { id: "study", label: "Belajar", icon: BookOpen },
  { id: "makima", label: "Makima & Suara", icon: Sparkles },
  { id: "advanced", label: "Lanjutan", icon: Wrench },
];

function SettingCard({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-bg)]/70 divide-y divide-[var(--divider-subtle)] ${className}`}
    >
      {children}
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 px-4 py-3.5 text-left transition-colors hover:bg-white/[0.02]"
    >
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-[var(--text-primary)]">
          {label}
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
              ? "translate-x-5.5 bg-white"
              : "translate-x-1 bg-[var(--text-secondary)]"
          }`}
        />
      </span>
    </button>
  );
}

function SegmentedRow<T extends string>({
  label,
  description,
  value,
  options,
  onChange,
  columns,
}: {
  label: string;
  description?: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (next: T) => void;
  columns?: 2 | 3 | 4;
}) {
  const gridClass =
    columns === 4
      ? "grid-cols-2 sm:grid-cols-4"
      : columns === 2
      ? "grid-cols-2"
      : "grid-cols-2 sm:grid-cols-3";

  return (
    <div className="px-4 py-3.5 space-y-2.5">
      <div>
        <div className="text-sm font-semibold text-[var(--text-primary)]">
          {label}
        </div>
        {description && (
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {description}
          </p>
        )}
      </div>
      <div className={`grid gap-1.5 ${gridClass}`}>
        {options.map((opt) => {
          const active = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(opt.value)}
              className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                active
                  ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                  : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              }`}
            >
              {active && <Check className="h-3.5 w-3.5 shrink-0" />}
              <span className="truncate">{opt.label}</span>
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
      className={`px-4 py-3.5 transition-opacity ${
        disabled ? "opacity-45" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-[var(--text-primary)]">
            {label}
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {description}
          </p>
        </div>
        <span className="shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-0.5 font-mono text-xs font-bold text-[var(--text-primary)]">
          {formatValue(value)}
        </span>
      </div>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="albet-slider mt-3 w-full"
      />
    </div>
  );
}

function AccordionGroup({
  title,
  subtitle,
  defaultOpen = false,
  children,
}: {
  title: string;
  subtitle: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-bg)]/70">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-white/[0.02]"
      >
        <div className="min-w-0">
          <div className="text-sm font-bold text-[var(--text-primary)]">
            {title}
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {subtitle}
          </p>
        </div>
        {open ? (
          <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
        ) : (
          <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
        )}
      </button>
      {open && (
        <div className="border-t border-[var(--divider-subtle)] divide-y divide-[var(--divider-subtle)]">
          {children}
        </div>
      )}
    </div>
  );
}

function TabFooterReset({ onReset }: { onReset: () => void }) {
  return (
    <div className="flex justify-end pt-1">
      <button
        type="button"
        onClick={onReset}
        className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:bg-white/[0.04] hover:text-[var(--text-primary)]"
      >
        <RotateCcw className="h-3.5 w-3.5" />
        <span>Kembalikan Default</span>
      </button>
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
  const normalizedTab = normalizeSettingsTab(activeTab);

  const {
    activePreset,
    learningModes,
    extraction,
    cognitive,
    session,
    appearance,
    toggleLearningMode,
    updateExtraction,
    updateCognitive,
    updateSession,
    updateAppearance,
    resetDefaults,
  } = useSettingsStore();

  const {
    user,
    profile,
    syncState,
    lastSyncedAt,
    openAuthModal,
    syncNow,
  } = useAuth();

  const companion = useCompanionStore();

  const [savedIndicator, setSavedIndicator] = useState(false);
  const savedTimerRef = useRef<number | null>(null);

  const flashSaved = useCallback(() => {
    setSavedIndicator(true);
    if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    savedTimerRef.current = window.setTimeout(() => {
      setSavedIndicator(false);
    }, 1800);
  }, []);

  useEffect(() => {
    void useCompanionStore.persist.rehydrate();
  }, []);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    };
  }, []);

  const [dataBusy, setDataBusy] = useState(false);
  const [dataNotice, setDataNotice] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);
  const [resetModalOpen, setResetModalOpen] = useState(false);

  const [vrmBusy, setVrmBusy] = useState(false);
  const [vrmNotice, setVrmNotice] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);
  const [telemetryView, setTelemetryView] = useState(() => ({
    ...makimaTelemetryChannel,
  }));
  const [ttsCacheStats, setTtsCacheStats] = useState({ count: 0, totalKb: 0 });
  const [hasMakimaDepth, setHasMakimaDepth] = useState(true);
  const [browserVoices, setBrowserVoices] = useState<
    { uri: string; name: string; lang: string }[]
  >([]);

  const importInputRef = useRef<HTMLInputElement>(null);
  const vrmInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || (normalizedTab !== "makima" && normalizedTab !== "advanced")) {
      return;
    }
    let active = true;
    void getTtsCacheStats().then((st) => {
      if (active) setTtsCacheStats(st);
    });
    void loadMakimaManifest().then((m) => {
      if (active) setHasMakimaDepth(m.hasDepth);
    });
    const syncVoices = () => {
      const list = getIndonesianFemaleVoices();
      if (active) {
        setBrowserVoices(
          list.slice(0, 12).map((v) => ({
            uri: v.voiceURI,
            name: v.name,
            lang: v.lang,
          }))
        );
      }
    };
    syncVoices();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.addEventListener?.("voiceschanged", syncVoices);
    }
    return () => {
      active = false;
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.removeEventListener?.("voiceschanged", syncVoices);
      }
    };
  }, [open, normalizedTab]);

  useEffect(() => {
    if (!open || normalizedTab !== "advanced" || !companion.debugTelemetryEnabled) {
      return;
    }
    const id = window.setInterval(() => {
      setTelemetryView({ ...makimaTelemetryChannel });
    }, 220);
    return () => window.clearInterval(id);
  }, [open, normalizedTab, companion.debugTelemetryEnabled]);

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

  const handleUploadCustomVrm = async (file: File) => {
    if (vrmBusy) return;
    setVrmBusy(true);
    setVrmNotice(null);
    try {
      const saved = await saveCustomVrmModel(file);
      companion.setCustomVrm(saved.fileName, true);
      flashSaved();
      setVrmNotice({
        type: "ok",
        text: `Model 3D "${saved.fileName}" berhasil dipasang ke ${MAKIMA_NAME}.`,
      });
    } catch (err) {
      setVrmNotice({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Gagal memuat file .vrm kustom.",
      });
    } finally {
      setVrmBusy(false);
    }
  };

  const handleResetCustomVrm = async () => {
    if (vrmBusy) return;
    setVrmBusy(true);
    setVrmNotice(null);
    try {
      await clearCustomVrmModel();
      companion.setCustomVrm(null, false);
      flashSaved();
      setVrmNotice({
        type: "ok",
        text: `${MAKIMA_NAME} dikembalikan ke tampilan 2D bawaan.`,
      });
    } catch {
      setVrmNotice({
        type: "error",
        text: "Gagal mereset model .vrm lokal.",
      });
    } finally {
      setVrmBusy(false);
    }
  };

  const handleExportBackup = async () => {
    if (dataBusy) return;
    setDataBusy(true);
    setDataNotice(null);
    try {
      const { filename, counts } = await exportAlbetLearnBackup();
      setDataNotice({
        type: "ok",
        text: `Backup diekspor ke ${filename} (${counts.modules} modul, ${counts.flashcards} kartu, ${counts.quizzes} soal).`,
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
      flashSaved();
      setDataNotice({
        type: "ok",
        text: `Backup berhasil dipulihkan (${counts.modules} modul, ${counts.flashcards} kartu, ${counts.quizzes} soal).`,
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
        text: "Seluruh data belajar lokal berhasil dihapus bersih.",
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

  const simpleQuizDefault: "5" | "10" =
    session.quizQuestionCount <= 6 ? "5" : "10";

  const activeVoiceProfile = resolveActiveVoiceProfile({
    voiceSource: companion.voiceSource,
    geminiVoice: companion.geminiVoice,
    edgeVoice: companion.edgeVoice,
  });

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Pengaturan"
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
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: appearance.reducedMotion ? 0 : 0.14,
            }}
            className="relative z-10 flex h-dvh w-full max-w-xl flex-col border-l border-[var(--border-strong)] bg-[var(--surface-panel)] shadow-2xl"
          >
            {/* Compact Header with Auto-Save Badge */}
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--highlight)]">
                  <Sliders className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="truncate text-base font-bold tracking-tight text-[var(--text-primary)]">
                      Pengaturan
                    </h2>
                    <AnimatePresence>
                      {savedIndicator && (
                        <motion.span
                          initial={{ opacity: 0, y: -3 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0 }}
                          data-testid="settings-autosave-badge"
                          className="inline-flex items-center gap-1 rounded-full bg-[var(--status-ok-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--status-ok)]"
                        >
                          <Check className="h-3 w-3" />
                          <span>Tersimpan</span>
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </div>
                  <p className="truncate text-xs text-[var(--text-muted)]">
                    Disimpan otomatis.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup Pengaturan"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 4 Clean Tabs */}
            <div className="border-b border-[var(--border-subtle)] px-4 py-2.5">
              <div
                role="tablist"
                aria-label="Tab Pengaturan"
                className="tab-tray grid w-full grid-cols-4"
              >
                {TABS.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = normalizedTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      data-testid={`settings-tab-${tab.id}`}
                      aria-selected={isActive}
                      onClick={() => onTabChange(tab.id)}
                      className="tab-item min-w-0 flex-col sm:flex-row justify-center px-1.5 py-1.5 text-[11px] sm:text-xs"
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tab Content */}
            <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
              {/* TAB 1: UMUM */}
              {normalizedTab === "general" && (
                <>
                  <SettingCard>
                    <div className="px-4 py-3.5 space-y-2.5">
                      <div>
                        <div className="text-sm font-semibold text-[var(--text-primary)]">
                          Tema Tampilan
                        </div>
                        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                          Kontras WCAG 2.2 AA (≥ 4.5:1).
                        </p>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            {
                              value: "obsidian" as ThemeMode,
                              label: "Obsidian",
                              desc: "Bento Gelap",
                              bg: "#121215",
                              fg: "#f8fafc",
                            },
                            {
                              value: "dark" as ThemeMode,
                              label: "Deep Navy",
                              desc: "Navy Klasik",
                              bg: "#0c1730",
                              fg: "#f1f5f9",
                            },
                            {
                              value: "amoled" as ThemeMode,
                              label: "AMOLED",
                              desc: "Hitam Pekat",
                              bg: "#04060c",
                              fg: "#f8fafc",
                            },
                            {
                              value: "light" as ThemeMode,
                              label: "Light Navy",
                              desc: "Terang AA",
                              bg: "#ffffff",
                              fg: "#0b1733",
                            },
                          ] as const
                        ).map((opt) => {
                          const active = appearance.theme === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              data-testid={`settings-theme-${opt.value}`}
                              aria-pressed={active}
                              onClick={() => {
                                updateAppearance({ theme: opt.value });
                                flashSaved();
                              }}
                              style={{
                                backgroundColor: opt.bg,
                                color: opt.fg,
                                borderColor: active
                                  ? "var(--accent-bg)"
                                  : "var(--border-subtle)",
                              }}
                              className="flex flex-col items-start rounded-xl border-2 p-3 text-left transition-transform active:scale-[0.98]"
                            >
                              <div className="flex w-full items-center justify-between gap-1">
                                <span className="text-xs font-semibold">
                                  {opt.label}
                                </span>
                                {active && (
                                  <Check className="h-3.5 w-3.5 text-[#2563eb]" aria-hidden="true" />
                                )}
                              </div>
                              <span className="mt-0.5 text-[10px] opacity-75">
                                {opt.desc}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                      <button
                        type="button"
                        data-testid="settings-theme-system"
                        onClick={() => {
                          updateAppearance({ theme: "system" });
                          flashSaved();
                        }}
                        className={`w-full rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                          appearance.theme === "system"
                            ? "border-[var(--accent-bg)] bg-[var(--accent-soft)] text-[var(--text-primary)] font-semibold"
                            : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                        }`}
                      >
                        Ikut Tema Sistem OS
                      </button>
                    </div>

                    <SegmentedRow<TextSize>
                      label="Ukuran Teks"
                      description="14px / 16px / 18px."
                      value={appearance.textSize}
                      columns={3}
                      options={[
                        { value: "sm", label: "Kecil" },
                        { value: "md", label: "Normal" },
                        { value: "lg", label: "Besar" },
                      ]}
                      onChange={(textSize) => {
                        updateAppearance({ textSize });
                        flashSaved();
                      }}
                    />

                    <ToggleRow
                      label="Kurangi Gerakan"
                      description="Nonaktifkan animasi RPG dan transisi."
                      checked={appearance.reducedMotion}
                      onChange={(reducedMotion) => {
                        updateAppearance({ reducedMotion });
                        flashSaved();
                      }}
                    />

                    <SegmentedRow<string>
                      label="Target Belajar Harian"
                      description="Durasi fokus harian."
                      value={String(appearance.dailyGoalMinutes ?? 15)}
                      columns={3}
                      options={[
                        { value: "5", label: "5 mnt" },
                        { value: "15", label: "15 mnt" },
                        { value: "30", label: "30 mnt" },
                      ]}
                      onChange={(v) => {
                        updateAppearance({
                          dailyGoalMinutes: Number(v) as DailyGoalMinutes,
                        });
                        flashSaved();
                      }}
                    />
                  </SettingCard>

                  {/* Status Akun / Mode Tamu & Sinkronisasi */}
                  <SettingCard>
                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-panel)] border border-[var(--border-subtle)] text-[var(--highlight)]">
                          {user ? (
                            <Cloud className="h-4 w-4 text-emerald-400" />
                          ) : (
                            <UserIcon className="h-4 w-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                            {user && profile
                              ? profile.fullName
                              : "Mode Tamu (Tersimpan di Perangkat Ini)"}
                          </div>
                          <p className="truncate text-xs text-[var(--text-secondary)]">
                            {user && profile
                              ? syncState === "syncing"
                                ? "Sedang menyinkronkan data belajar..."
                                : lastSyncedAt
                                ? `Tersinkronisasi · ${new Date(
                                    lastSyncedAt
                                  ).toLocaleTimeString("id-ID", {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}`
                                : profile.email
                              : "Masuk dengan akun agar progresmu aman di banyak perangkat."}
                          </p>
                        </div>
                      </div>

                      {user ? (
                        <button
                          type="button"
                          disabled={syncState === "syncing"}
                          onClick={() => void syncNow("auto")}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--highlight)] disabled:opacity-50"
                        >
                          {syncState === "syncing" ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5" />
                          )}
                          <span>Sinkronkan</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            openAuthModal("login");
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#1D4ED8]"
                        >
                          <LogIn className="h-3.5 w-3.5" />
                          <span>Masuk Akun</span>
                        </button>
                      )}
                    </div>
                  </SettingCard>

                  {/* Info Developer (Nama & Sosmed) */}
                  <SettingCard>
                    <div
                      data-testid="settings-general-developer-card"
                      className="px-4 py-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                            Info Developer
                          </div>
                          <div className="mt-0.5 text-sm font-extrabold text-[var(--text-primary)]">
                            {APP_INFO.developer}
                          </div>
                          <p className="text-xs text-[var(--text-secondary)]">
                            {APP_INFO.role} · {APP_INFO.name} v{APP_INFO.version}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={APP_INFO.instagram.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="settings-general-instagram-link"
                          aria-label={`Instagram ${APP_INFO.developer} (${APP_INFO.instagram.handle})`}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-pink-400/35 bg-pink-500/10 px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-pink-400 hover:bg-pink-500/20"
                        >
                          <InstagramIcon className="h-3.5 w-3.5 text-pink-400" />
                          <span>Instagram · {APP_INFO.instagram.handle}</span>
                        </a>
                        <a
                          href={APP_INFO.tiktok.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="settings-general-tiktok-link"
                          aria-label={`TikTok ${APP_INFO.developer} (${APP_INFO.tiktok.handle})`}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#38BDF8]/35 bg-[#38BDF8]/10 px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[#38BDF8] hover:bg-[#38BDF8]/20"
                        >
                          <TikTokIcon className="h-3.5 w-3.5 text-[#38BDF8]" />
                          <span>TikTok · {APP_INFO.tiktok.handle}</span>
                        </a>
                      </div>
                    </div>
                  </SettingCard>

                  <TabFooterReset
                    onReset={() => {
                      updateAppearance({
                        theme: DEFAULT_APPEARANCE.theme,
                        textSize: DEFAULT_APPEARANCE.textSize,
                        reducedMotion: DEFAULT_APPEARANCE.reducedMotion,
                        dailyGoalMinutes: DEFAULT_APPEARANCE.dailyGoalMinutes,
                      });
                      flashSaved();
                    }}
                  />
                </>
              )}

              {/* TAB 2: BELAJAR */}
              {normalizedTab === "study" && (
                <>
                  <SettingCard>
                    <SegmentedRow<PersonaTonePreset>
                      label="Nada Persona"
                      description="Atur sifat dan gaya bahasa Makima saat menyapa, menggoda santai, dan membimbing belajarmu."
                      value={companion.personaTone}
                      columns={3}
                      options={[
                        { value: "flirty_soft", label: "Penyayang & Centil" },
                        { value: "warm_calm", label: "Ramah Kalem" },
                        { value: "pro_casual", label: "Profesional Santai" },
                      ]}
                      onChange={(tone) => {
                        companion.setPersonaTone(tone);
                        flashSaved();
                      }}
                    />

                    <SegmentedRow<TouchPatiencePreset>
                      label="Kesabaran Sentuhan"
                      description="Atur seberapa sabar dan centil Makima menanggapi colek/sentuhan sebelum mulai ngambek."
                      value={companion.touchPatience}
                      columns={3}
                      options={[
                        { value: "relaxed", label: "Santai & Susah Marah" },
                        { value: "normal", label: "Normal" },
                        { value: "strict", label: "Cepat Ngambek" },
                      ]}
                      onChange={(patience) => {
                        companion.setTouchPatience(patience);
                        flashSaved();
                      }}
                    />

                    <SegmentedRow<CompanionDepthPreference>
                      label="Gaya Penjelasan Makima"
                      description="Pilih seberapa panjang Makima menjelaskan saat kamu bertanya soal materi."
                      value={companion.replyDepthPreference}
                      columns={3}
                      options={[
                        { value: "ringkas", label: "Ringkas" },
                        { value: "santai", label: "Normal" },
                        { value: "yapping_lengkap", label: "Yapping Lengkap" },
                      ]}
                      onChange={(depth) => {
                        companion.setReplyDepthPreference(depth);
                        flashSaved();
                      }}
                    />

                    <SegmentedRow<"5" | "10">
                      label="Default Preset Kuis"
                      description="Jumlah soal bawaan saat mulai latihan cepat."
                      value={simpleQuizDefault}
                      columns={2}
                      options={[
                        { value: "5", label: "Cepat 5" },
                        { value: "10", label: "Standar 10" },
                      ]}
                      onChange={(val) => {
                        updateSession({
                          quizQuestionCount: val === "5" ? 5 : 10,
                        });
                        flashSaved();
                      }}
                    />

                    <ToggleRow
                      label="Suarakan Penjelasan Otomatis"
                      description="Makima langsung membacakan penjelasannya setiap kali kamu bertanya."
                      checked={companion.autoSpeakExplanations}
                      onChange={(next) => {
                        companion.setAutoSpeakExplanations(next);
                        flashSaved();
                      }}
                    />

                    <ToggleRow
                      label="Kurangi Animasi / Hemat Gerak"
                      description="Tenangkan gerakan layar dan animasi karakter agar lebih ringan di mata."
                      checked={appearance.reducedMotion}
                      onChange={(reducedMotion) => {
                        updateAppearance({ reducedMotion });
                        flashSaved();
                      }}
                    />
                  </SettingCard>

                  <TabFooterReset
                    onReset={() => {
                      companion.setPersonaTone("flirty_soft");
                      companion.setTouchPatience("relaxed");
                      companion.setReplyDepthPreference("santai");
                      companion.setAutoSpeakExplanations(true);
                      updateSession({ quizQuestionCount: 10 });
                      updateAppearance({ reducedMotion: false });
                      flashSaved();
                    }}
                  />
                </>
              )}

              {/* TAB 3: MAKIMA & SUARA (SIMPEL & BEBAS CLUTTER) */}
              {normalizedTab === "makima" && (
                <>
                  <SettingCard>
                    <ToggleRow
                      label="Tampilkan Makima di Layar"
                      description="Munculkan ikon/karakter Makima di sudut layar."
                      checked={companion.enabled}
                      onChange={(next) => {
                        companion.setEnabled(next);
                        flashSaved();
                      }}
                    />

                    <SliderRow
                      label="Ukuran Karakter"
                      description="Skala karakter bebas dari mungil hingga penuh layar (45%–400%)."
                      value={Math.min(400, companion.scalePercent)}
                      min={45}
                      max={400}
                      step={5}
                      formatValue={(v) => `${v}%`}
                      onChange={(pct) => {
                        companion.setScalePercent(pct);
                        flashSaved();
                      }}
                    />

                    <SegmentedRow<VoiceProfileId>
                      label="Suara Makima"
                      description="Pilih suara atau bisukan."
                      value={activeVoiceProfile}
                      columns={2}
                      options={[
                        ...VOICE_PROFILE_OPTIONS.map((opt) => ({
                          value: opt.id as VoiceProfileId,
                          label: opt.label,
                        })),
                        { value: "mute", label: "Bisu" },
                      ]}
                      onChange={(profileId) => {
                        companion.selectVoiceProfile(profileId);
                        flashSaved();
                      }}
                    />

                    {activeVoiceProfile === "gemini_leda" &&
                      companion.voiceNotice &&
                      companion.voiceNotice.reason !== "recovered" && (
                        <div className="px-4 py-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--status-warn)]/40 bg-[var(--status-warn-soft)] px-3 py-2 text-[11px] text-[var(--status-warn)]">
                            <span>{companion.voiceNotice.title}</span>
                            <button
                              type="button"
                              onClick={() => void companion.retryGeminiTts()}
                              className="rounded-md border border-[var(--status-warn)]/50 px-2 py-0.5 text-[10px] font-semibold"
                            >
                              Coba Lagi
                            </button>
                          </div>
                        </div>
                      )}

                    {activeVoiceProfile === "browser" && (
                      <div className="px-4 py-3.5 space-y-1.5">
                        <label
                          htmlFor="makima-simple-browser-voice-select"
                          className="block text-sm font-semibold text-[var(--text-primary)]"
                        >
                          Suara Browser
                        </label>
                        <select
                          id="makima-simple-browser-voice-select"
                          value={companion.browserVoiceUri}
                          onChange={(e) => {
                            companion.setBrowserVoiceUri(e.target.value);
                            flashSaved();
                          }}
                          className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                        >
                          <option value="">Otomatis (Indonesia)</option>
                          {browserVoices.map((v) => (
                            <option key={v.uri} value={v.uri}>
                              {v.name} ({v.lang})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {activeVoiceProfile !== "mute" && (
                      <>
                        <SegmentedRow<VoiceStylePreset>
                          label="Vibe Suara"
                          description="Tempo & nuansa bicara."
                          value={companion.voicePreset}
                          columns={3}
                          options={[
                            { value: "sweet", label: "Ceria" },
                            { value: "alluring", label: "Santai" },
                            { value: "natural", label: "Fokus" },
                          ]}
                          onChange={(preset) => {
                            companion.setVoicePreset(preset);
                            flashSaved();
                          }}
                        />

                        <SliderRow
                          label="Volume"
                          description="0% = bisu."
                          value={Math.round(companion.voiceVolume * 100)}
                          min={0}
                          max={100}
                          step={5}
                          formatValue={(v) => (v === 0 ? "Bisu" : `${v}%`)}
                          onChange={(pct) => {
                            companion.setVoiceVolume(pct / 100);
                            flashSaved();
                          }}
                        />

                        <div className="flex gap-2 px-4 py-3.5">
                          <button
                            type="button"
                            data-testid="settings-test-voice-btn"
                            onClick={() => {
                              if (companion.isSpeaking || companion.isAudioPlaying) {
                                companion.stopVoice();
                              } else {
                                void companion.testVoice();
                              }
                            }}
                            className={`flex-1 inline-flex min-h-[38px] items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition-colors ${
                              companion.isAudioPlaying
                                ? "bg-[var(--status-danger)] text-white"
                                : "bg-[var(--accent-bg)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
                            }`}
                          >
                            {companion.isAudioPlaying ? (
                              <>
                                <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                                <span>Stop</span>
                              </>
                            ) : companion.isSpeaking ? (
                              <>
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                <span>Memuat…</span>
                              </>
                            ) : (
                              <>
                                <Volume2 className="h-4 w-4" aria-hidden="true" />
                                <span>Tes Suara</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              companion.resetPosition();
                              flashSaved();
                            }}
                            className="btn-secondary min-h-[38px] px-3 text-xs"
                          >
                            Reset Posisi
                          </button>
                        </div>
                      </>
                    )}
                  </SettingCard>

                  <TabFooterReset
                    onReset={() => {
                      companion.resetMakimaVoiceDefaults();
                      flashSaved();
                    }}
                  />
                </>
              )}

              {/* TAB 4: LANJUTAN (Terlipat Rapi, Semua Parameter Teknis Tetap Ada) */}
              {normalizedTab === "advanced" && (
                <>
                  {/* 1. Fisika & Visual Makima */}
                  <AccordionGroup
                    title="Visual & Gerak Makima"
                    subtitle="Naturalness, Hair Spring, Depth 2.5D, kilau mata, dan efek shader."
                  >
                    <SegmentedRow<RenderQualityMode>
                      label="Mesin Render Karakter"
                      description="WebGL menghadirkan gerak lentur dan pencahayaan; CSS sangat ringan."
                      value={companion.renderQuality}
                      columns={2}
                      options={[
                        { value: "webgl", label: "WebGL HD" },
                        { value: "css", label: "Ringan CSS" },
                      ]}
                      onChange={(mode) => {
                        companion.setRenderQuality(mode);
                        flashSaved();
                      }}
                    />
                    <SliderRow
                      label="Naturalness (Variasi Gerak Alami)"
                      description="Atur frekuensi kedipan, lirikan kecil, dan pergantian pose otomatis."
                      value={companion.naturalness}
                      min={0}
                      max={100}
                      step={5}
                      formatValue={(v) => `${v}%`}
                      onChange={(v) => {
                        companion.setNaturalness(v);
                        flashSaved();
                      }}
                    />
                    <SliderRow
                      label="Hair Spring (Ayunan Rambut & Dasi)"
                      description="Kekuatan ayunan rambut dan dasi saat Makima bergerak."
                      value={companion.hairSpringStrength}
                      min={0}
                      max={100}
                      step={5}
                      formatValue={(v) => `${v}%`}
                      onChange={(v) => {
                        companion.setHairSpringStrength(v);
                        flashSaved();
                      }}
                    />
                    <SliderRow
                      label="Depth 2.5D"
                      description="Efek paralaks kedalaman wajah dan bahu pada render WebGL."
                      value={companion.depthStrength}
                      min={0}
                      max={100}
                      step={5}
                      disabled={
                        !hasMakimaDepth || companion.renderQuality !== "webgl"
                      }
                      formatValue={(v) => `${v}%`}
                      onChange={(v) => {
                        companion.setDepthStrength(v);
                        flashSaved();
                      }}
                    />
                    <SliderRow
                      label="Kilau Mata & Rim Light"
                      description="Intensitas pantulan cahaya mata dan garis tepi adaptif."
                      value={companion.eyeRimIntensity}
                      min={0}
                      max={100}
                      step={5}
                      disabled={companion.renderQuality !== "webgl"}
                      formatValue={(v) => `${v}%`}
                      onChange={(v) => {
                        companion.setEyeRimIntensity(v);
                        flashSaved();
                      }}
                    />
                    <SliderRow
                      label="Kehalusan Morph Bibir (38–65ms)"
                      description="Durasi cross-fade antar viseme bicara agar transisi mulut mengalir lembut."
                      value={companion.lipMorphMs}
                      min={38}
                      max={65}
                      step={1}
                      formatValue={(v) => `${v}ms`}
                      onChange={(v) => {
                        companion.setLipMorphMs(v);
                        flashSaved();
                      }}
                    />
                    <ToggleRow
                      label="Aura Suara Bicara"
                      description="Tampilkan pendar tipis lembut di belakang siluet Makima seirama energi suara."
                      checked={companion.speechAuraEnabled}
                      onChange={(v) => {
                        companion.setSpeechAuraEnabled(v);
                        flashSaved();
                      }}
                    />
                    <ToggleRow
                      label="Soft Bottom Fade"
                      description="Haluskan bagian bawah karakter saat mengambang di tengah layar."
                      checked={companion.softBottomFadeEnabled}
                      onChange={(v) => {
                        companion.setSoftBottomFadeEnabled(v);
                        flashSaved();
                      }}
                    />
                    <ToggleRow
                      label="Partikel Emosi"
                      description="Tampilkan efek hati, bintang, dan bokeh lembut sesuai suasana hati."
                      checked={companion.emotionParticlesEnabled}
                      onChange={(v) => {
                        companion.setEmotionParticlesEnabled(v);
                        flashSaved();
                      }}
                    />
                    <ToggleRow
                      label="Motion Mask & Halo Defringe"
                      description="Aktifkan pemisahan gerak rambut dan pembersihan tepi karakter."
                      checked={
                        companion.motionMaskEnabled &&
                        companion.defringeRimEnabled
                      }
                      onChange={(v) => {
                        companion.setMotionMaskEnabled(v);
                        companion.setDefringeRimEnabled(v);
                        flashSaved();
                      }}
                    />
                    <ToggleRow
                      label="Efek Melayang & Auto-Blink"
                      description="Gerak melayang pelan, kedip natural, dan lip-sync otomatis."
                      checked={
                        companion.floatingEnabled &&
                        companion.autoBlinkLipSyncEnabled
                      }
                      onChange={(v) => {
                        companion.setFloatingEnabled(v);
                        companion.setAutoBlinkLipSyncEnabled(v);
                        flashSaved();
                      }}
                    />
                    <div className="flex items-center justify-between gap-3 px-4 py-3">
                      <span className="text-xs text-[var(--text-secondary)]">
                        Kembalikan posisi Makima ke pojok kanan bawah
                      </span>
                      <button
                        type="button"
                        data-testid="settings-reset-makima-pos-btn"
                        onClick={() => {
                          companion.resetPosition();
                          flashSaved();
                        }}
                        className="rounded-lg border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--highlight)]"
                      >
                        Reset Posisi
                      </button>
                    </div>
                  </AccordionGroup>

                  {/* 2. Audio UI, Cache & Server TTS Lokal */}
                  <AccordionGroup
                    title="Suara UI, Cache & TTS Lokal"
                    subtitle="Efek suara interaksi UI, hemat kuota kuliah panjang, cache audio offline, dan server TTS lokal."
                  >
                    <ToggleRow
                      label="Pakai Gemini untuk Penjelasan Panjang"
                      description="Matikan untuk menghemat kuota Gemini saat kuliah mini banyak bagian."
                      checked={companion.useGeminiForLongExplain}
                      onChange={(v) => {
                        companion.setUseGeminiForLongExplain(v);
                        flashSaved();
                      }}
                    />
                    <ToggleRow
                      label="Efek Suara Interaksi UI"
                      description="Suara klik halus, kartu dibalik, dan combo jawaban benar."
                      checked={appearance.soundEnabled}
                      onChange={(soundEnabled) => {
                        updateAppearance({ soundEnabled });
                        flashSaved();
                      }}
                    />
                    <div className="px-4 py-3.5 space-y-1.5">
                      <label
                        htmlFor="local-tts-url-input"
                        className="block text-xs font-semibold text-[var(--text-primary)]"
                      >
                        Server TTS Lokal (Opsional)
                      </label>
                      <input
                        id="local-tts-url-input"
                        type="url"
                        value={companion.localTtsUrl}
                        onChange={(e) => {
                          companion.setLocalTtsUrl(e.target.value);
                          flashSaved();
                        }}
                        placeholder="http://localhost:5002/api/tts"
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[#38BDF8] focus:outline-none"
                      />
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Kosongkan jika memakai suara bawaan AlbetLearn.ai.
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-3 px-4 py-3 text-xs">
                      <span className="text-[var(--text-secondary)]">
                        Cache suara offline: {ttsCacheStats.count} klip (
                        {ttsCacheStats.totalKb} KB)
                      </span>
                      <button
                        type="button"
                        disabled={ttsCacheStats.count === 0}
                        onClick={async () => {
                          await clearTtsAudioCache();
                          setTtsCacheStats({ count: 0, totalKb: 0 });
                        }}
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
                      >
                        Bersihkan
                      </button>
                    </div>
                  </AccordionGroup>

                  {/* 3. Mode Belajar, Ekstraksi AI & Mesin Kognitif */}
                  <AccordionGroup
                    title="Mesin Belajar & Ekstraksi AI"
                    subtitle="Mastery Gating, FIRe, target retensi FSRS, bahasa ekstraksi, dan timer kuis."
                  >
                    <div className="px-4 py-3.5 space-y-2">
                      <div className="text-xs font-semibold text-[var(--text-primary)]">
                        Mode Belajar Aktif
                      </div>
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {LEARNING_MODES.map((m) => {
                          const enabled = learningModes[m.id];
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                toggleLearningMode(m.id);
                                flashSaved();
                              }}
                              className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                                enabled
                                  ? "border-[#2563EB]/60 bg-[#2563EB]/12 text-[var(--text-primary)]"
                                  : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-muted)]"
                              }`}
                            >
                              <span className="inline-flex items-center gap-2 truncate">
                                <ModeIcon mode={m.id} className="h-3.5 w-3.5" />
                                <span className="truncate">{m.shortLabel}</span>
                              </span>
                              <span className="font-mono text-[10px]">
                                {enabled ? "ON" : "OFF"}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <SegmentedRow<ContentDepth>
                      label="Kedalaman Ekstraksi Materi"
                      value={extraction.depth}
                      columns={3}
                      options={[
                        { value: "ringkas", label: "Ringkas" },
                        { value: "seimbang", label: "Seimbang" },
                        { value: "mendalam", label: "Mendalam" },
                      ]}
                      onChange={(depth) => {
                        updateExtraction({ depth });
                        flashSaved();
                      }}
                    />

                    <SegmentedRow<ContentLanguage>
                      label="Bahasa Materi AI"
                      value={extraction.language}
                      columns={3}
                      options={[
                        { value: "id", label: "Indonesia" },
                        { value: "en", label: "English" },
                        { value: "bilingual", label: "Bilingual" },
                      ]}
                      onChange={(language) => {
                        updateExtraction({ language });
                        flashSaved();
                      }}
                    />

                    <SegmentedRow<QuizFormatSetting>
                      label="Format Soal Default"
                      value={extraction.quizFormat}
                      columns={3}
                      options={[
                        { value: "campuran", label: "Campuran" },
                        { value: "pilihan_ganda", label: "Pilihan Ganda" },
                        { value: "benar_salah", label: "Benar/Salah" },
                        { value: "esai", label: "Esai" },
                        { value: "studi_kasus", label: "Studi Kasus" },
                      ]}
                      onChange={(quizFormat) => {
                        updateExtraction({ quizFormat });
                        flashSaved();
                      }}
                    />

                    <SegmentedRow<TutorStyle>
                      label="Gaya Tutor Feynman"
                      value={extraction.tutorStyle}
                      columns={3}
                      options={[
                        { value: "socratic", label: "Socratic" },
                        { value: "langsung", label: "Langsung" },
                        { value: "analogi", label: "Analogi" },
                      ]}
                      onChange={(tutorStyle) => {
                        updateExtraction({ tutorStyle });
                        flashSaved();
                      }}
                    />

                    <ToggleRow
                      label="Mastery Gating"
                      description="Kunci materi lanjutan sampai konsep dasarnya cukup dikuasai."
                      checked={cognitive.masteryGating}
                      onChange={(masteryGating) => {
                        updateCognitive({ masteryGating });
                        flashSaved();
                      }}
                    />

                    <ToggleRow
                      label="Kredit Prasyarat Otomatis (FIRe)"
                      description="Saat menguasai materi lanjutan, materi prasyaratnya ikut naik nilainya."
                      checked={cognitive.fireEnabled}
                      onChange={(fireEnabled) => {
                        updateCognitive({ fireEnabled });
                        flashSaved();
                      }}
                    />

                    <ToggleRow
                      label="Kalibrasi Keyakinan & Loop Miskonsepsi"
                      description="Minta tingkat keyakinan sebelum membuka kartu dan ulangi jika yakin tapi salah."
                      checked={
                        cognitive.confidenceCalibration &&
                        cognitive.misconceptionLoop
                      }
                      onChange={(val) => {
                        updateCognitive({
                          confidenceCalibration: val,
                          misconceptionLoop: val,
                        });
                        flashSaved();
                      }}
                    />

                    <SliderRow
                      label="Target Retensi FSRS"
                      description="Semakin tinggi persentase, semakin sering kartu diulang."
                      value={cognitive.fsrsTargetRetention}
                      min={0.75}
                      max={0.97}
                      step={0.01}
                      formatValue={(v) => `${Math.round(v * 100)}%`}
                      onChange={(fsrsTargetRetention) => {
                        updateCognitive({ fsrsTargetRetention });
                        flashSaved();
                      }}
                    />

                    <SliderRow
                      label="Ambang Paham (BKT)"
                      description="Nilai minimal agar sebuah konsep dianggap tuntas."
                      value={cognitive.bktThreshold}
                      min={0.5}
                      max={0.95}
                      step={0.01}
                      formatValue={(v) => `${Math.round(v * 100)}%`}
                      onChange={(bktThreshold) => {
                        updateCognitive({ bktThreshold });
                        flashSaved();
                      }}
                    />

                    <SegmentedRow<QuizDifficultySetting>
                      label="Kesulitan Kuis"
                      value={session.quizDifficulty}
                      columns={4}
                      options={[
                        { value: "easy", label: "Mudah" },
                        { value: "medium", label: "Sedang" },
                        { value: "hard", label: "Sulit" },
                        { value: "adaptive", label: "Adaptif" },
                      ]}
                      onChange={(quizDifficulty) => {
                        updateSession({ quizDifficulty });
                        flashSaved();
                      }}
                    />

                    <SegmentedRow<QuizFocusSetting>
                      label="Fokus Topik Kuis"
                      value={session.quizFocus}
                      columns={2}
                      options={[
                        { value: "all", label: "Semua Topik" },
                        { value: "weak", label: "Topik Lemah" },
                      ]}
                      onChange={(quizFocus) => {
                        updateSession({ quizFocus });
                        flashSaved();
                      }}
                    />

                    <SegmentedRow<QuizOrder>
                      label="Urutan Soal"
                      value={session.quizOrder}
                      columns={2}
                      options={[
                        { value: "interleaved", label: "Campur Lintas Konsep" },
                        { value: "berurutan", label: "Berurutan" },
                      ]}
                      onChange={(quizOrder) => {
                        updateSession({ quizOrder });
                        flashSaved();
                      }}
                    />

                    <SegmentedRow<FeedbackTiming>
                      label="Waktu Pembahasan"
                      value={session.feedbackTiming}
                      columns={2}
                      options={[
                        { value: "instan", label: "Langsung" },
                        { value: "akhir_sesi", label: "Akhir Sesi" },
                      ]}
                      onChange={(feedbackTiming) => {
                        updateSession({ feedbackTiming });
                        flashSaved();
                      }}
                    />

                    <SegmentedRow<RubricStrictness>
                      label="Ketatnya Rubrik Feynman"
                      value={session.rubricStrictness}
                      columns={3}
                      options={[
                        { value: "longgar", label: "Longgar" },
                        { value: "standar", label: "Standar" },
                        { value: "ketat", label: "Ketat" },
                      ]}
                      onChange={(rubricStrictness) => {
                        updateSession({ rubricStrictness });
                        flashSaved();
                      }}
                    />

                    <SegmentedRow<FeynmanVoiceLang>
                      label="Bahasa Mikrofon Feynman"
                      value={session.feynmanVoiceLang}
                      columns={2}
                      options={[
                        { value: "id-ID", label: "Indonesia" },
                        { value: "en-US", label: "English" },
                      ]}
                      onChange={(feynmanVoiceLang) => {
                        updateSession({ feynmanVoiceLang });
                        flashSaved();
                      }}
                    />

                    <SegmentedRow<ThemeMode>
                      label="Tema Lengkap"
                      value={appearance.theme}
                      columns={4}
                      options={[
                        { value: "obsidian", label: "Obsidian" },
                        { value: "dark", label: "Deep Navy" },
                        { value: "amoled", label: "AMOLED" },
                        { value: "light", label: "Light Navy" },
                      ]}
                      onChange={(theme) => {
                        updateAppearance({ theme });
                        flashSaved();
                      }}
                    />

                    <SegmentedRow<TextSize>
                      label="Ukuran Teks Detail"
                      value={appearance.textSize}
                      columns={3}
                      options={[
                        { value: "sm", label: "Kecil" },
                        { value: "md", label: "Normal" },
                        { value: "lg", label: "Besar" },
                      ]}
                      onChange={(textSize) => {
                        updateAppearance({ textSize });
                        flashSaved();
                      }}
                    />
                  </AccordionGroup>

                  {/* 4. Debug & Model .VRM Kustom */}
                  <AccordionGroup
                    title="Debug Telemetry & Model 3D (.vrm)"
                    subtitle="HUD telemetry real-time, wireframe zona sentuh, dan unggah avatar .vrm."
                  >
                    <ToggleRow
                      label="Debug Telemetry"
                      description="Tampilkan metrik FPS, pose, dan fisika karakter di sudut atas Makima."
                      checked={companion.debugTelemetryEnabled}
                      onChange={(v) => {
                        companion.setDebugTelemetryEnabled(v);
                        flashSaved();
                      }}
                    />
                    <ToggleRow
                      label="Wireframe Zona Sentuh"
                      description="Tampilkan kotak koordinat zona sentuh di atas karakter."
                      checked={companion.debugWireframeEnabled}
                      onChange={(v) => {
                        companion.setDebugWireframeEnabled(v);
                        flashSaved();
                      }}
                    />
                    {companion.debugTelemetryEnabled && (
                      <div
                        data-testid="settings-telemetry-readout"
                        className="grid grid-cols-2 gap-x-3 gap-y-1.5 px-4 py-3 font-mono text-[10px] text-[var(--text-secondary)] sm:grid-cols-3"
                      >
                        <div>
                          FPS: <strong className="text-emerald-400">{telemetryView.fps}</strong>
                        </div>
                        <div>
                          Mesh: <strong className="text-[#38BDF8]">{telemetryView.meshTier}</strong>
                        </div>
                        <div>
                          Pose: <strong className="text-[#38BDF8]">{telemetryView.pose}</strong>
                        </div>
                        <div>
                          Gesture: <strong className="text-amber-300">{telemetryView.activeGesture ?? "none"}</strong>
                        </div>
                        <div>
                          Swap: <strong className="text-slate-200">{telemetryView.swapType}</strong>
                        </div>
                        <div>
                          Viseme: <strong className="text-[#38BDF8]">{telemetryView.viseme}</strong>
                        </div>
                        <div className="col-span-2 sm:col-span-2">
                          Bands(L/M/H):{" "}
                          <strong className="text-emerald-300">
                            {telemetryView.voiceBands.low.toFixed(2)} /{" "}
                            {telemetryView.voiceBands.mid.toFixed(2)} /{" "}
                            {telemetryView.voiceBands.high.toFixed(2)}
                          </strong>
                        </div>
                        <div>
                          Zone:{" "}
                          <strong className="text-rose-200">
                            {telemetryView.lastZone}({telemetryView.zoneCount})
                          </strong>
                        </div>
                        <div>
                          Anger: <strong className="text-rose-300">S{telemetryView.angerStage}</strong>
                        </div>
                        <div>
                          Annoy: <strong className="text-amber-300">{Math.round(telemetryView.annoyance)}%</strong>
                        </div>
                        <div>
                          HairLag:{" "}
                          <strong className="text-slate-200">
                            {telemetryView.hairLagX.toFixed(2)},{telemetryView.hairLagY.toFixed(2)}
                          </strong>
                        </div>
                      </div>
                    )}

                    <div className="px-4 py-3.5 space-y-2.5">
                      <div className="text-xs font-semibold text-[var(--text-primary)]">
                        Model 3D .vrm Kustom (Opsional)
                      </div>
                      <input
                        ref={vrmInputRef}
                        type="file"
                        accept=".vrm"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleUploadCustomVrm(file);
                          e.target.value = "";
                        }}
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={vrmBusy}
                          onClick={() => vrmInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--highlight)] disabled:opacity-50"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          <span>{vrmBusy ? "Memuat..." : "Unggah .vrm"}</span>
                        </button>
                        {companion.customVrmName && (
                          <button
                            type="button"
                            disabled={vrmBusy}
                            onClick={() => void handleResetCustomVrm()}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Kembali ke 2D</span>
                          </button>
                        )}
                      </div>
                      {vrmNotice && (
                        <p
                          className={`text-xs ${
                            vrmNotice.type === "ok"
                              ? "text-emerald-400"
                              : "text-rose-400"
                          }`}
                        >
                          {vrmNotice.text}
                        </p>
                      )}
                    </div>
                  </AccordionGroup>

                  {/* 5. Ekspor / Impor / Reset Data */}
                  <AccordionGroup
                    title="Ekspor, Impor & Reset Data"
                    subtitle="Cadangkan atau bersihkan seluruh data belajar di perangkat ini."
                    defaultOpen
                  >
                    <div className="px-4 py-3.5 space-y-3">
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
                          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-3.5 py-2.5 text-xs font-bold text-white hover:bg-[#1D4ED8] disabled:opacity-50"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Ekspor Backup (.json)</span>
                        </button>

                        <button
                          type="button"
                          disabled={dataBusy}
                          onClick={() => importInputRef.current?.click()}
                          className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)] px-3.5 py-2.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--highlight)] disabled:opacity-50"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          <span>Impor Backup (.json)</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={dataBusy}
                        onClick={() => setResetModalOpen(true)}
                        className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-bold text-rose-400 hover:bg-rose-500/18 disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Reset Semua Data</span>
                      </button>

                      {dataNotice && (
                        <div
                          className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
                            dataNotice.type === "ok"
                              ? "border-emerald-500/40 bg-emerald-500/10 text-[var(--text-primary)]"
                              : "border-rose-500/40 bg-rose-500/10 text-[var(--text-primary)]"
                          }`}
                        >
                          {dataNotice.type === "ok" ? (
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                          ) : (
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                          )}
                          <span>{dataNotice.text}</span>
                        </div>
                      )}
                    </div>

                    <div
                      data-testid="settings-developer-card"
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs text-[var(--text-muted)]"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Database className="h-3.5 w-3.5" />
                        <span>
                          {APP_INFO.name} v{APP_INFO.version} ·{" "}
                          <strong className="text-[var(--text-secondary)]">
                            {APP_INFO.developer}
                          </strong>
                        </span>
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={APP_INFO.instagram.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="settings-instagram-link"
                          aria-label={`Instagram ${APP_INFO.developer} (${APP_INFO.instagram.handle})`}
                          className="inline-flex items-center gap-1 rounded-full border border-pink-400/35 bg-[var(--surface-bg)] px-2.5 py-0.5 font-semibold text-[var(--text-secondary)] transition-colors hover:border-pink-400 hover:text-[var(--text-primary)]"
                        >
                          <InstagramIcon className="h-3 w-3 text-pink-400" />
                          <span>{APP_INFO.instagram.handle}</span>
                        </a>
                        <a
                          href={APP_INFO.tiktok.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="settings-tiktok-link"
                          aria-label={`TikTok ${APP_INFO.developer} (${APP_INFO.tiktok.handle})`}
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-0.5 font-semibold text-[var(--text-secondary)] transition-colors hover:border-[#38BDF8]/60 hover:text-[var(--text-primary)]"
                        >
                          <TikTokIcon className="h-3 w-3" />
                          <span>{APP_INFO.tiktok.handle}</span>
                        </a>
                        <span className="inline-flex items-center gap-1 font-mono text-[10px]">
                          <CloudOff className="h-3 w-3" />
                          Offline-First
                        </span>
                      </div>
                    </div>
                  </AccordionGroup>

                  <TabFooterReset
                    onReset={() => {
                      resetDefaults();
                      companion.resetAdvancedDefaults();
                      flashSaved();
                    }}
                  />
                </>
              )}
            </div>

            {/* Subtle Footer */}
            <div className="flex items-center justify-between gap-2 border-t border-[var(--divider-subtle)] bg-[var(--surface-bg)]/60 px-5 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] text-[11px] text-[var(--text-muted)]">
              <span>
                {(PRESET_DEFINITIONS[activePreset] ?? PRESET_DEFINITIONS.mastery_penuh).label} · Auto-Save Aktif
              </span>
              <span>{APP_INFO.name}</span>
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
              <div className="relative z-10 w-full max-w-md space-y-4 rounded-2xl border border-rose-500/60 bg-[var(--surface-panel)] p-5 shadow-2xl">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-400">
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                  <div>
                    <h3
                      id="reset-modal-title"
                      className="text-base font-bold text-[var(--text-primary)]"
                    >
                      Hapus Semua Data Belajar?
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                      Seluruh modul, kartu flashcard, bank soal kuis, catatan, dan
                      riwayat belajar di perangkat ini akan dihapus permanen.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    onClick={() => setResetModalOpen(false)}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={dataBusy}
                    onClick={() => void handleConfirmResetAllData()}
                    className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                  >
                    {dataBusy ? "Menghapus..." : "Ya, Hapus Semua"}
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
