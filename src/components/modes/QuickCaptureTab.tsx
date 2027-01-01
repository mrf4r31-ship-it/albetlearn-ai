"use client";

import { useEffect, useRef, useState } from "react";
import { createEmptyCard } from "ts-fsrs";
import {
  BookOpen,
  CheckCircle2,
  ClipboardPaste,
  ClipboardPlus,
  Layers,
  ListChecks,
  Mic,
  MicOff,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type Flashcard,
  type QuickCapture,
  type QuizItem,
  type StudyModule,
} from "@/lib/db/dexie";
import { RichContent, hasClozeSyntax } from "@/components/common/RichContent";
import { useSettingsStore } from "@/store/useSettingsStore";

interface QuickCaptureTabProps {
  activeModule: StudyModule;
  onAskTutor?: (prompt: string) => void;
  onDataUpdated: () => Promise<void>;
}

function deriveCardFromSnippet(snippet: string, moduleTitle: string): {
  front: string;
  back: string;
} {
  const clean = snippet.trim();
  if (hasClozeSyntax(clean)) {
    const plainBack = clean.replace(/\{\{([^}]+)\}\}/g, "$1");
    return { front: clean, back: plainBack };
  }

  const colonIdx = clean.indexOf(":");
  if (colonIdx > 4 && colonIdx < 80) {
    return {
      front: `Apa yang dimaksud dengan ${clean.slice(0, colonIdx).trim()}?`,
      back: clean.slice(colonIdx + 1).trim() || clean,
    };
  }

  const eqIdx = clean.indexOf("=");
  if (eqIdx > 0 && eqIdx < 50 && clean.length < 180) {
    return {
      front: `Tuliskan rumus / relasi untuk ${clean.slice(0, eqIdx).trim()} (${moduleTitle})!`,
      back: clean,
    };
  }

  const firstSentence = clean.split(/(?<=[.!?])\s+/)[0] || clean.slice(0, 90);
  return {
    front: `Jelaskan inti catatan berikut (${moduleTitle}): "${firstSentence.slice(0, 110)}${firstSentence.length > 110 ? "..." : ""}"`,
    back: clean,
  };
}

export function QuickCaptureTab({
  activeModule,
  onAskTutor,
  onDataUpdated,
}: QuickCaptureTabProps) {
  const awardXp = useSettingsStore((s) => s.awardXp);

  const [captures, setCaptures] = useState<QuickCapture[]>([]);
  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [draft, setDraft] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isDictating, setIsDictating] = useState(false);
  const speechRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    return () => {
      try {
        speechRef.current?.stop();
      } catch {
        // Ignore
      }
      speechRef.current = null;
    };
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      db.quickCaptures.where("moduleId").equals(activeModule.id).toArray(),
      db.nodes.where("moduleId").equals(activeModule.id).toArray(),
    ])
      .then(([savedCaps, modNodes]) => {
        if (!active) return;
        setCaptures(
          [...savedCaps].sort((a, b) => b.createdAt - a.createdAt)
        );
        setNodes(modNodes);
        setDraft("");
        setFeedback(null);
      })
      .catch(() => {
        if (active) {
          setCaptures([]);
          setNodes([]);
        }
      });
    return () => {
      active = false;
    };
  }, [activeModule.id]);

  const showNotice = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 3200);
  };

  const handleSaveCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    const now = Date.now();
    const item: QuickCapture = {
      id: `cap_${now}_${Math.random().toString(36).slice(2, 6)}`,
      moduleId: activeModule.id,
      text: trimmed,
      tags: trimmed.includes("$") ? ["rumus"] : ["catatan"],
      createdAt: now,
      updatedAt: now,
    };
    await db.quickCaptures.put(item);
    setCaptures((prev) => [item, ...prev]);
    setDraft("");
    showNotice("Potongan catatan tersimpan lokal di AlbetLearnDB.");
    await onDataUpdated();
  };

  const handleDeleteCapture = async (id: string) => {
    await db.quickCaptures.delete(id);
    setCaptures((prev) => prev.filter((c) => c.id !== id));
    await onDataUpdated();
  };

  const handleConvertToFlashcard = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const targetNode = nodes[0];
    const now = new Date();
    const nowMs = now.getTime();
    const empty = createEmptyCard(now);
    const { front, back } = deriveCardFromSnippet(trimmed, activeModule.title);

    const card: Flashcard = {
      id: `${activeModule.id}__cap_card_${nowMs}`,
      moduleId: activeModule.id,
      nodeId: targetNode?.id ?? `${activeModule.id}__node-1`,
      front,
      back,
      tags: hasClozeSyntax(front) ? ["quick-capture", "cloze"] : ["quick-capture"],
      due: empty.due,
      stability: empty.stability,
      difficulty: empty.difficulty,
      scheduled_days: empty.scheduled_days,
      learning_steps: empty.learning_steps,
      reps: empty.reps,
      lapses: empty.lapses,
      state: empty.state,
      createdAt: nowMs,
      updatedAt: nowMs,
    };

    await db.transaction("rw", [db.flashcards, db.modules], async () => {
      await db.flashcards.put(card);
      const count = await db.flashcards
        .where("moduleId")
        .equals(activeModule.id)
        .count();
      await db.modules.update(activeModule.id, {
        flashcardCount: count,
        updatedAt: nowMs,
      });
    });

    awardXp(5, "Ubah Tempel jadi Flashcard");
    showNotice("Berhasil diubah menjadi 1 kartu Flashcard di Active Recall!");
    await onDataUpdated();
  };

  const handleConvertToQuiz = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const targetNode = nodes[0];
    const nowMs = Date.now();
    const { front, back } = deriveCardFromSnippet(trimmed, activeModule.title);
    const clozeMatches = Array.from(front.matchAll(/\{\{([^}]+)\}\}/g)).map(
      (m) => m[1].trim()
    );
    const safeQuestion =
      clozeMatches.length > 0
        ? front.replace(/\{\{([^}]+)\}\}/g, "____")
        : front;
    const safeAnswer =
      clozeMatches.length > 0 ? clozeMatches.join("; ") : back;

    const quiz: QuizItem = {
      id: `${activeModule.id}__cap_quiz_${nowMs}`,
      moduleId: activeModule.id,
      nodeId: targetNode?.id ?? `${activeModule.id}__node-1`,
      format: "esai",
      difficulty: "medium",
      question: safeQuestion,
      correctAnswer: safeAnswer,
      explanation: `Berdasarkan catatan Quick Capture Anda: ${trimmed}`,
      attempts: 0,
      correctCount: 0,
      misconceptionCount: 0,
      createdAt: nowMs,
      updatedAt: nowMs,
    };

    await db.transaction("rw", [db.quizzes, db.modules], async () => {
      await db.quizzes.put(quiz);
      const count = await db.quizzes
        .where("moduleId")
        .equals(activeModule.id)
        .count();
      await db.modules.update(activeModule.id, {
        quizCount: count,
        updatedAt: nowMs,
      });
    });

    awardXp(5, "Ubah Tempel jadi Soal");
    showNotice("Berhasil diubah menjadi 1 soal latihan di Interleaved Quiz!");
    await onDataUpdated();
  };

  const handleExplainCapture = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || !onAskTutor) return;
    onAskTutor(
      `Jelaskan potongan catatan/rumus berikut secara sederhana beserta 1 contoh aplikasinya:\n"${trimmed}"`
    );
  };

  const handlePasteClipboard = async () => {
    try {
      const clip = (await navigator.clipboard.readText()).trim();
      if (!clip) {
        showNotice("Clipboard sedang kosong.");
        return;
      }
      setDraft((prev) => (prev.trim() ? `${prev}\n${clip}` : clip));
    } catch {
      showNotice("Gunakan Ctrl+V / Tempel langsung di kotak teks.");
    }
  };

  const handleToggleDictation = () => {
    if (isDictating) {
      try {
        speechRef.current?.stop();
      } catch {
        // Ignore
      }
      speechRef.current = null;
      setIsDictating(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0?: { transcript?: string } }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0?: { transcript?: string } }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      showNotice("Browser belum mendukung dikte suara. Gunakan Chrome/Edge.");
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = "id-ID";
      rec.continuous = true;
      rec.interimResults = false;
      rec.onresult = (ev) => {
        const parts: string[] = [];
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          if (r?.isFinal && r[0]?.transcript) {
            parts.push(r[0].transcript.trim());
          }
        }
        if (parts.length > 0) {
          setDraft((prev) => (prev.trim() ? `${prev} ${parts.join(" ")}` : parts.join(" ")));
        }
      };
      rec.onerror = () => {
        setIsDictating(false);
        speechRef.current = null;
      };
      rec.onend = () => {
        setIsDictating(false);
        speechRef.current = null;
      };
      speechRef.current = rec;
      rec.start();
      setIsDictating(true);
    } catch {
      setIsDictating(false);
      showNotice("Gagal mengakses mikrofon.");
    }
  };

  const handleAppendToSource = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const base = activeModule.sourceText?.trim() || "";
    const combined = base
      ? `${base}\n\n--- [Dari Tempel Cepat] ---\n${trimmed}`.slice(0, 120_000)
      : trimmed;
    await db.modules.update(activeModule.id, {
      sourceText: combined,
      rawContentLength: combined.length,
      updatedAt: Date.now(),
    });
    showNotice("Potongan ditambahkan ke Dokumen Sumber modul.");
    await onDataUpdated();
  };

  return (
    <section className="space-y-4">
      {/* Quick Capture Composer */}
      <form
        onSubmit={(e) => void handleSaveCapture(e)}
        className="bento-card p-4 sm:p-5 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardPlus className="h-4 w-4 text-[var(--highlight)]" />
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Tempel Cepat (Quick Capture)
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handlePasteClipboard()}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--text-primary)]"
            >
              <ClipboardPaste className="h-3 w-3 text-[var(--highlight)]" />
              <span>Clipboard</span>
            </button>
            <button
              type="button"
              onClick={handleToggleDictation}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                isDictating
                  ? "border-[var(--status-danger)] bg-[var(--status-danger-soft)] text-[var(--status-danger)]"
                  : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--text-primary)]"
              }`}
            >
              {isDictating ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3 text-[var(--highlight)]" />}
              <span>{isDictating ? "Stop" : "Suara"}</span>
            </button>
            <span className="hidden sm:inline font-mono text-[10px] text-[var(--text-muted)]">
              LaTeX $...$ · Cloze &#123;&#123;...&#125;&#125;
            </span>
          </div>
        </div>

        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={4}
          placeholder="Tempel rumus, definisi penting, kutipan dosen, atau kartu Cloze (contoh: Stabilitas memori di FSRS diukur dalam {{hari}} hingga retensi turun ke 90%)..."
          aria-label="Tempel potongan teks atau rumus cepat"
          className="w-full resize-y rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-3 text-xs leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={!draft.trim()}
              onClick={() => void handleConvertToFlashcard(draft)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--highlight)] disabled:opacity-40"
            >
              <Layers className="h-3.5 w-3.5 text-[var(--highlight)]" />
              <span>Ubah jadi Flashcard</span>
            </button>
            <button
              type="button"
              disabled={!draft.trim()}
              onClick={() => void handleConvertToQuiz(draft)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--highlight)] disabled:opacity-40"
            >
              <ListChecks className="h-3.5 w-3.5 text-[var(--highlight)]" />
              <span>Ubah jadi Soal</span>
            </button>
            {onAskTutor && (
              <button
                type="button"
                disabled={!draft.trim()}
                onClick={() => handleExplainCapture(draft)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--highlight)]/50 bg-[var(--accent-soft)] px-2.5 py-1.5 text-xs font-bold text-[var(--highlight)] transition-colors hover:bg-[var(--accent-bg)] hover:text-[var(--accent-fg)] disabled:opacity-40"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Jelaskan AI</span>
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={!draft.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Simpan Tempelan</span>
          </button>
        </div>

        {feedback && (
          <div className="flex items-center gap-2 rounded-xl border border-[#22c55e]/40 bg-[#22c55e]/12 px-3 py-2 text-xs font-semibold text-[#22c55e]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{feedback}</span>
          </div>
        )}
      </form>

      {/* Saved Snippets List */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
            Tempelan Tersimpan ({captures.length})
          </span>
        </div>

        {captures.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface-panel)] p-8 text-center text-xs text-[var(--text-secondary)]">
            Belum ada tempelan cepat untuk modul ini. Tempel rumus, definisi,
            atau potongan catatan di kotak atas lalu ubah jadi Flashcard, Soal,
            atau minta penjelasan AI dalam 1 klik.
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {captures.map((cap) => (
              <article
                key={cap.id}
                className="bento-card flex flex-col justify-between p-4"
              >
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      {new Intl.DateTimeFormat("id-ID", {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      }).format(new Date(cap.createdAt))}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteCapture(cap.id)}
                      aria-label="Hapus tempelan"
                      className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-elevated)] hover:text-[#ef4444]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <RichContent
                    content={cap.text}
                    className="text-xs text-[var(--text-primary)]"
                  />
                </div>

                <div className="mt-4 flex flex-wrap gap-1.5 border-t border-[var(--border-subtle)] pt-3">
                  <button
                    type="button"
                    onClick={() => void handleConvertToFlashcard(cap.text)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--highlight)]"
                  >
                    <Layers className="h-3 w-3 text-[var(--highlight)]" />
                    <span>Ubah jadi Flashcard</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleConvertToQuiz(cap.text)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--highlight)]"
                  >
                    <ListChecks className="h-3 w-3 text-[var(--highlight)]" />
                    <span>Ubah jadi Soal</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAppendToSource(cap.text)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--text-primary)]"
                  >
                    <BookOpen className="h-3 w-3" />
                    <span>Ke Sumber</span>
                  </button>
                  {onAskTutor && (
                    <button
                      type="button"
                      onClick={() => handleExplainCapture(cap.text)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--highlight)]/40 bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--highlight)] hover:bg-[var(--accent-bg)] hover:text-[var(--accent-fg)]"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>Jelaskan AI</span>
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
