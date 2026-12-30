"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createEmptyCard } from "ts-fsrs";
import {
  BookmarkPlus,
  Check,
  Layers,
  MessageSquare,
  Sparkles,
} from "lucide-react";
import { db } from "@/lib/db/dexie";
import { useSettingsStore } from "@/store/useSettingsStore";
import { playCorrect, playTick } from "@/lib/audio/soundEngine";

interface SelectionActionBarProps {
  moduleId: string;
  defaultNodeId?: string;
  onAskTutor?: (prompt: string) => void;
  onDataUpdated?: () => Promise<void>;
  children: React.ReactNode;
}

interface FloatingSelection {
  text: string;
  top: number;
  left: number;
}

export function SelectionActionBar({
  moduleId,
  defaultNodeId,
  onAskTutor,
  onDataUpdated,
  children,
}: SelectionActionBarProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const awardXp = useSettingsStore((s) => s.awardXp);

  const [selection, setSelection] = useState<FloatingSelection | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const updateSelection = useCallback(() => {
    const container = containerRef.current;
    if (!container || typeof window === "undefined") return;

    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      setSelection(null);
      return;
    }

    const text = sel.toString().replace(/\s+/g, " ").trim();
    if (text.length < 6 || text.length > 500) {
      setSelection(null);
      return;
    }

    const range = sel.getRangeAt(0);
    const common = range.commonAncestorContainer;
    const commonEl =
      common.nodeType === Node.TEXT_NODE ? common.parentElement : (common as HTMLElement);
    if (!commonEl || !container.contains(commonEl)) {
      setSelection(null);
      return;
    }

    // Do not hijack selection inside editable inputs/textareas
    if (
      commonEl.closest("textarea, input, [contenteditable='true']")
    ) {
      setSelection(null);
      return;
    }

    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      setSelection(null);
      return;
    }

    const centerX = rect.left + rect.width / 2;
    const half = Math.min(170, Math.max(120, window.innerWidth / 2 - 12));
    const clampedLeft = Math.max(
      half,
      Math.min(window.innerWidth - half, centerX)
    );
    const top = Math.max(68, rect.top - 52);

    setSelection({ text, top, left: clampedLeft });
  }, []);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (barRef.current?.contains(e.target as Node)) return;
      setSelection(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelection(null);
    };
    const onScroll = () => setSelection(null);

    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, []);

  const flashNotice = (msg: string) => {
    setFeedback(msg);
    setSelection(null);
    try {
      window.getSelection()?.removeAllRanges();
    } catch {}
    window.setTimeout(() => setFeedback(null), 2400);
  };

  const handleAskTutor = (simpleMode: boolean) => {
    if (!selection || !onAskTutor) return;
    playTick();
    const prompt = simpleMode
      ? `Jelaskan potongan materi ini dengan bahasa paling sederhana & 1 analogi nyata:\n"${selection.text}"`
      : `Tolong bahas & perjelas maksud potongan ini dalam konteks modul:\n"${selection.text}"`;
    onAskTutor(prompt);
    setSelection(null);
    try {
      window.getSelection()?.removeAllRanges();
    } catch {}
  };

  const handleCreateFlashcard = async () => {
    if (!selection) return;
    const now = Date.now();
    const empty = createEmptyCard(new Date(now));
    const snippet =
      selection.text.length > 90
        ? `${selection.text.slice(0, 90)}...`
        : selection.text;

    let resolvedNodeId = defaultNodeId;
    if (!resolvedNodeId) {
      const firstNode = await db.nodes
        .where("moduleId")
        .equals(moduleId)
        .first();
      resolvedNodeId = firstNode?.id ?? `${moduleId}__general`;
    }

    await db.transaction("rw", [db.flashcards, db.modules], async () => {
      await db.flashcards.put({
        id: `${moduleId}__hl_${now}_${Math.random().toString(36).slice(2, 6)}`,
        moduleId,
        nodeId: resolvedNodeId,
        front: `Apa konsep inti & makna dari pernyataan: "${snippet}"?`,
        back: selection.text,
        tags: ["highlight"],
        due: empty.due,
        stability: empty.stability,
        difficulty: empty.difficulty,
        scheduled_days: empty.scheduled_days,
        learning_steps: empty.learning_steps,
        reps: empty.reps,
        lapses: empty.lapses,
        state: empty.state,
        last_review: empty.last_review,
        createdAt: now,
        updatedAt: now,
      });
      const mod = await db.modules.get(moduleId);
      if (mod) {
        await db.modules.update(moduleId, {
          flashcardCount: (mod.flashcardCount ?? 0) + 1,
          updatedAt: now,
        });
      }
    });

    playCorrect(1);
    awardXp(5, "Flashcard dari Highlight", 1);
    await onDataUpdated?.();
    flashNotice("Berhasil dijadikan Flashcard FSRS (+5 XP)!");
  };

  const handleSaveCapture = async () => {
    if (!selection) return;
    const now = Date.now();
    await db.quickCaptures.put({
      id: `cap_${now}_${Math.random().toString(36).slice(2, 6)}`,
      moduleId,
      text: selection.text,
      tags: ["highlight"],
      createdAt: now,
      updatedAt: now,
    });
    playTick();
    awardXp(5, "Simpan Highlight ke Tempel", 1);
    await onDataUpdated?.();
    flashNotice("Tersimpan ke tab Tempel (+5 XP)!");
  };

  return (
    <div
      ref={containerRef}
      onMouseUp={() => window.setTimeout(updateSelection, 10)}
      onKeyUp={() => window.setTimeout(updateSelection, 10)}
      className="relative min-w-0"
    >
      {children}

      {selection && (
        <div
          ref={barRef}
          role="toolbar"
          aria-label="Aksi cepat teks terpilih"
          data-testid="highlight-action-bar"
          style={{
            position: "fixed",
            top: `${selection.top}px`,
            left: `${selection.left}px`,
            transform: "translateX(-50%)",
          }}
          className="no-print z-50 flex max-w-[calc(100vw-16px)] flex-wrap items-center justify-center gap-1 rounded-2xl border border-[var(--highlight)]/65 bg-[#0C1730]/95 px-2 py-1.5 text-[11px] font-bold text-slate-100 shadow-2xl shadow-blue-950/70 backdrop-blur-md"
        >
          {onAskTutor && (
            <>
              <button
                type="button"
                onClick={() => handleAskTutor(false)}
                className="inline-flex items-center gap-1 rounded-xl bg-[#2563EB] px-2.5 py-1 text-white transition-opacity hover:opacity-90"
              >
                <MessageSquare className="h-3 w-3" />
                <span>Tanya Tutor</span>
              </button>
              <button
                type="button"
                onClick={() => handleAskTutor(true)}
                className="inline-flex items-center gap-1 rounded-xl px-2 py-1 text-sky-300 transition-colors hover:bg-white/10"
              >
                <Sparkles className="h-3 w-3" />
                <span>Simpelkan</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => void handleCreateFlashcard()}
            className="inline-flex items-center gap-1 rounded-xl px-2 py-1 text-emerald-300 transition-colors hover:bg-white/10"
          >
            <Layers className="h-3 w-3" />
            <span>Flashcard</span>
          </button>
          <button
            type="button"
            onClick={() => void handleSaveCapture()}
            className="inline-flex items-center gap-1 rounded-xl px-2 py-1 text-slate-200 transition-colors hover:bg-white/10"
          >
            <BookmarkPlus className="h-3 w-3" />
            <span className="hidden sm:inline">Tempel</span>
          </button>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className="no-print fixed bottom-24 left-1/2 z-50 -translate-x-1/2 inline-flex max-w-[calc(100vw-24px)] items-center gap-1.5 rounded-full border border-emerald-400/50 bg-[#0C1730]/95 px-4 py-2 text-center text-xs font-bold text-emerald-300 shadow-xl backdrop-blur-md md:bottom-6"
        >
          <Check className="h-3.5 w-3.5" />
          <span>{feedback}</span>
        </div>
      )}
    </div>
  );
}
