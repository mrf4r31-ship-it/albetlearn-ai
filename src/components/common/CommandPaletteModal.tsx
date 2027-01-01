"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  FileUp,
  Home,
  Maximize2,
  Search,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Timer,
  Trophy,
  X,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type StudyModule,
  type WorkspaceTabId,
} from "@/lib/db/dexie";
import { playTick } from "@/lib/audio/soundEngine";

export interface CommandPaletteAction {
  id: string;
  group: "Aksi Cepat" | "Mode Belajar" | "Modul" | "Konsep & Bab";
  title: string;
  subtitle?: string;
  keywords: string;
  onSelect: () => void;
}

interface CommandPaletteModalProps {
  open: boolean;
  modules: StudyModule[];
  onClose: () => void;
  onGoHome: () => void;
  onOpenAiStudio?: () => void;
  onOpenUpload: () => void;
  onOpenAnalytics: () => void;
  onOpenRankLadder: () => void;
  onOpenSettings: () => void;
  onToggleZen: () => void;
  onSelectMode: (mode: WorkspaceTabId) => void;
  onSelectModule: (moduleId: string) => void;
  onPracticeConcept: (moduleId: string, nodeId: string) => void;
  onStartBossFight: () => void;
  onStartBlitz: () => void;
}

export function CommandPaletteModal({
  open,
  modules,
  onClose,
  onGoHome,
  onOpenAiStudio,
  onOpenUpload,
  onOpenAnalytics,
  onOpenRankLadder,
  onOpenSettings,
  onToggleZen,
  onSelectMode,
  onSelectModule,
  onPracticeConcept,
  onStartBossFight,
  onStartBlitz,
}: CommandPaletteModalProps) {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    let active = true;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    db.nodes
      .toArray()
      .then((rows) => {
        if (active) setNodes(rows);
      })
      .catch(() => {
        if (active) setNodes([]);
      });
    return () => {
      active = false;
      window.clearTimeout(timer);
      const opener = previousFocusRef.current;
      if (opener && opener.isConnected) {
        window.requestAnimationFrame(() => opener.focus());
      }
    };
  }, [open]);

  const moduleTitleMap = useMemo(
    () => new Map(modules.map((m) => [m.id, m.title])),
    [modules]
  );

  const allItems = useMemo<CommandPaletteAction[]>(() => {
    const quick: CommandPaletteAction[] = [
      {
        id: "cmd_home",
        group: "Aksi Cepat",
        title: "Focus Home",
        subtitle: "Ringkasan belajar, Misi Harian & Rencana Ujian",
        keywords: "beranda home fokus",
        onSelect: onGoHome,
      },
      ...(onOpenAiStudio
        ? [
            {
              id: "cmd_ai_studio",
              group: "Aksi Cepat" as const,
              title: "Buka Makima AI Studio (Full Karakter & Alat AI)",
              subtitle:
                "Karakter Makima layar penuh, telepon suara 2-arah, Solver & Analogi",
              keywords:
                "ai makima studio vtuber karakter telepon suara solver analogi chat",
              onSelect: onOpenAiStudio,
            },
          ]
        : []),
      {
        id: "cmd_upload",
        group: "Aksi Cepat",
        title: "Upload Materi Baru (PDF / PPTX / Link / Foto)",
        subtitle: "Buat modul baru atau gabungkan sumber",
        keywords: "upload unggah pdf pptx youtube foto",
        onSelect: onOpenUpload,
      },
      {
        id: "cmd_rank",
        group: "Aksi Cepat",
        title: "Lihat Tangga Rank (Iron → Mythic)",
        subtitle: "Cek divisi, LP, dan cara cepat naik rank",
        keywords: "rank liga iron bronze silver gold diamond mythic trofi",
        onSelect: onOpenRankLadder,
      },
      {
        id: "cmd_boss",
        group: "Aksi Cepat",
        title: "Mulai Boss Fight",
        subtitle: "Tantangan 8–10 soal dari konsep terlemah",
        keywords: "boss fight ujian lawan hp",
        onSelect: onStartBossFight,
      },
      {
        id: "cmd_blitz",
        group: "Aksi Cepat",
        title: "Mulai Blitz 60 Detik",
        subtitle: "Speedrun kuis cepat untuk combo XP",
        keywords: "blitz 60s cepat speedrun",
        onSelect: onStartBlitz,
      },
      {
        id: "cmd_analytics",
        group: "Aksi Cepat",
        title: "Buka Dashboard Analitik",
        subtitle: "Heatmap 30 hari & topik rawan lupa",
        keywords: "analitik statistik heatmap",
        onSelect: onOpenAnalytics,
      },
      {
        id: "cmd_zen",
        group: "Aksi Cepat",
        title: "Toggle Mode Zen (Fokus Penuh)",
        subtitle: "Sembunyikan sidebar & gangguan (Shortcut: Z)",
        keywords: "zen fokus focus fullscreen",
        onSelect: onToggleZen,
      },
      {
        id: "cmd_settings",
        group: "Aksi Cepat",
        title: "Buka Settings Studio",
        subtitle: "Preset belajar, tema Deep/Light Navy, backup JSON",
        keywords: "settings pengaturan tema backup",
        onSelect: onOpenSettings,
      },
    ];

    const modeItems: CommandPaletteAction[] = (
      [
        ["graph", "Belajar · Peta Konsep (DAG + FIRe)", "peta konsep graph belajar"],
        ["notes", "Belajar · Catatan Cornell & Mermaid", "catatan notes cornell mermaid pdf"],
        ["recall", "Belajar · Flashcard Active Recall (FSRS)", "flashcard kartu recall fsrs"],
        ["quiz", "Belajar · Kuis Adaptif, Esai & Boss", "kuis quiz latihan soal esai"],
        ["podcast", "Latihan · Podcast AI (2 Peran)", "podcast audio dengar"],
        ["blurting", "Latihan · Blurting (Kertas Kosong)", "blurting uji ingatan"],
        ["feynman", "Latihan · Feynman Voice & Socratic AI", "feynman tutor suara ajar ulang"],
        ["cram", "Latihan · Mode H-1 (Cram & Mnemonics)", "cram h-1 sks cepat"],
        ["source", "Materi · Dokumen Sumber Asli", "sumber source verifikasi"],
        ["capture", "Materi · Ruang Tempel Cepat", "tempel capture catatan cepat"],
      ] as [WorkspaceTabId, string, string][]
    ).map(([id, title, keywords]) => ({
      id: `mode_${id}`,
      group: "Mode Belajar",
      title,
      keywords,
      onSelect: () => onSelectMode(id),
    }));

    const activeMods = modules.filter((m) => !m.archived);
    const activeModIdSet = new Set(activeMods.map((m) => m.id));
    const modItems: CommandPaletteAction[] = activeMods.map((m) => ({
      id: `mod_${m.id}`,
      group: "Modul",
      title: m.title,
      subtitle: `${m.nodeCount} konsep · ${m.flashcardCount} kartu${m.folder ? ` · ${m.folder}` : ""}`,
      keywords: `${m.title} ${m.folder ?? ""} ${m.sourceName ?? ""}`,
      onSelect: () => onSelectModule(m.id),
    }));

    const nodeItems: CommandPaletteAction[] = nodes
      .filter((n) => activeModIdSet.has(n.moduleId))
      .map((n) => ({
        id: `node_${n.id}`,
        group: "Konsep & Bab",
        title: n.title,
        subtitle: `Latih konsep · ${moduleTitleMap.get(n.moduleId) ?? "Modul"}`,
        keywords: `${n.title} ${n.summary}`,
        onSelect: () => onPracticeConcept(n.moduleId, n.id),
      }));

    return [...quick, ...modeItems, ...modItems, ...nodeItems];
  }, [
    modules,
    nodes,
    moduleTitleMap,
    onGoHome,
    onOpenAiStudio,
    onOpenUpload,
    onOpenRankLadder,
    onStartBossFight,
    onStartBlitz,
    onOpenAnalytics,
    onToggleZen,
    onOpenSettings,
    onSelectMode,
    onSelectModule,
    onPracticeConcept,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems.slice(0, 14);
    const terms = q.split(/\s+/).filter(Boolean);
    return allItems
      .filter((item) => {
        const hay = `${item.title} ${item.subtitle ?? ""} ${item.keywords}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      })
      .slice(0, 16);
  }, [allItems, query]);

  const clampedIdx =
    filtered.length > 0 ? Math.min(activeIdx, filtered.length - 1) : 0;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => {
          if (filtered.length === 0) return 0;
          const cur = Math.min(i, filtered.length - 1);
          return (cur + 1) % filtered.length;
        });
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => {
          if (filtered.length === 0) return 0;
          const cur = Math.min(i, filtered.length - 1);
          return (cur - 1 + filtered.length) % filtered.length;
        });
      } else if (
        e.key === "Enter" &&
        filtered[clampedIdx] &&
        !(e.target instanceof HTMLButtonElement)
      ) {
        e.preventDefault();
        playTick();
        filtered[clampedIdx].onSelect();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, filtered, clampedIdx, onClose]);

  if (!open) return null;

  const renderIcon = (item: CommandPaletteAction) => {
    if (item.id === "cmd_home") return <Home className="h-4 w-4 text-[var(--highlight)]" />;
    if (item.id === "cmd_upload") return <FileUp className="h-4 w-4 text-[var(--highlight)]" />;
    if (item.id === "cmd_rank") return <Trophy className="h-4 w-4 text-amber-400" />;
    if (item.id === "cmd_boss") return <Swords className="h-4 w-4 text-sky-400" />;
    if (item.id === "cmd_blitz") return <Timer className="h-4 w-4 text-amber-400" />;
    if (item.id === "cmd_analytics") return <BarChart3 className="h-4 w-4 text-emerald-400" />;
    if (item.id === "cmd_zen") return <Maximize2 className="h-4 w-4 text-[var(--highlight)]" />;
    if (item.id === "cmd_settings") return <SlidersHorizontal className="h-4 w-4 text-[var(--text-secondary)]" />;
    if (item.group === "Modul") return <BookOpen className="h-4 w-4 text-[var(--highlight)]" />;
    return <Sparkles className="h-4 w-4 text-[var(--highlight)]" />;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pencarian & Perintah Cepat"
      data-testid="command-palette-modal"
      className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[10vh]"
    >
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-[2px]"
        onClick={onClose}
      />

      <div className="relative z-10 flex w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] shadow-2xl shadow-blue-950/70">
        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] bg-[var(--surface-bg)] px-4 py-3 focus-within:ring-2 focus-within:ring-inset focus-within:ring-[var(--focus-ring)]">
          <Search className="h-4 w-4 shrink-0 text-[var(--highlight)]" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            placeholder="Lompat ke modul, bab, Tangga Rank, Tryout, Boss Fight..."
            aria-label="Cari perintah, modul, atau konsep"
            className="min-w-0 flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <kbd className="hidden sm:inline rounded border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
            ESC
          </kbd>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pencarian cepat"
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-[60dvh] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              Tidak ada hasil untuk &ldquo;{query}&rdquo;. Coba kata kunci lain.
            </div>
          ) : (
            <div
              role="listbox"
              aria-label="Daftar perintah dan modul"
              className="space-y-1"
            >
              {filtered.map((item, idx) => {
                const active = idx === clampedIdx;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => {
                      playTick();
                      item.onSelect();
                      onClose();
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                      active
                        ? "bg-[var(--accent-soft)] text-[var(--text-primary)] ring-1 ring-[var(--highlight)]/45"
                        : "text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)]">
                        {renderIcon(item)}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-[var(--text-primary)]">
                          {item.title}
                        </div>
                        {item.subtitle && (
                          <div className="truncate text-[11px] text-[var(--text-muted)]">
                            {item.subtitle}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="rounded-md bg-[var(--surface-bg)] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-[var(--text-muted)]">
                        {item.group}
                      </span>
                      {active && (
                        <ArrowRight className="h-3.5 w-3.5 text-[var(--highlight)]" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--surface-bg)] px-4 py-2 font-mono text-[10px] text-[var(--text-muted)]">
          <span>↑/↓ pilih · Enter buka</span>
          <span>Ctrl + K kapan saja</span>
        </div>
      </div>
    </div>
  );
}
