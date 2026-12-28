"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bot,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type StudyModule,
  type TutorMessage,
} from "@/lib/db/dexie";
import { RichContent } from "@/components/common/RichContent";
import { StepSolverModal } from "@/components/common/StepSolverModal";
import { useSettingsStore } from "@/store/useSettingsStore";

const QUICK_PROMPT_CHIPS = [
  "Jelaskan konsep utama",
  "Buat ringkasan 5 baris",
  "Beri contoh soal",
];

interface TutorChatSidebarProps {
  open: boolean;
  onClose: () => void;
  activeModule: StudyModule | null;
  pendingPrompt?: { id: number; text: string } | null;
  onPendingPromptConsumed?: () => void;
  onDataUpdated?: () => Promise<void>;
}

export function TutorChatSidebar({
  open,
  onClose,
  activeModule,
  pendingPrompt,
  onPendingPromptConsumed,
  onDataUpdated,
}: TutorChatSidebarProps) {
  const { extraction } = useSettingsStore();

  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [engineLabel, setEngineLabel] = useState<string | null>(null);
  const [followUps, setFollowUps] = useState<string[]>(QUICK_PROMPT_CHIPS);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [solverOpen, setSolverOpen] = useState(false);

  const listEndRef = useRef<HTMLDivElement>(null);
  const consumedPromptIdRef = useRef<number | null>(null);
  const moduleId = activeModule?.id ?? null;

  useEffect(() => {
    let active = true;
    if (!moduleId) {
      Promise.resolve().then(() => {
        if (!active) return;
        setMessages([]);
        setNodes([]);
      });
      return () => {
        active = false;
      };
    }
    Promise.all([
      db.tutorMessages.where("moduleId").equals(moduleId).sortBy("createdAt"),
      db.nodes.where("moduleId").equals(moduleId).toArray(),
    ])
      .then(([savedMsgs, savedNodes]) => {
        if (!active) return;
        setMessages(savedMsgs);
        setNodes(savedNodes);
        setErrorMsg(null);
      })
      .catch(() => {
        if (active) {
          setMessages([]);
          setNodes([]);
        }
      });

    return () => {
      active = false;
    };
  }, [moduleId]);

  useEffect(() => {
    if (!open) return;
    listEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, open]);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || !activeModule || sending) return;

      setSending(true);
      setErrorMsg(null);
      setInput("");

      const now = Date.now();
      const userMsg: TutorMessage = {
        id: `tmsg_${now}_u_${Math.random().toString(36).slice(2, 6)}`,
        moduleId: activeModule.id,
        role: "user",
        content: trimmed,
        createdAt: now,
      };

      const nextHistory = [...messages, userMsg];
      setMessages(nextHistory);
      await db.tutorMessages.put(userMsg);

      try {
        const res = await fetch("/api/ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            moduleTitle: activeModule.title,
            moduleSummary: activeModule.summary,
            sourceExcerpt: activeModule.sourceText?.slice(0, 4000),
            nodeSummaries: nodes.map((n) => ({
              title: n.title,
              summary: n.microLesson || n.summary,
            })),
            history: nextHistory.slice(-8).map((m) => ({
              role: m.role,
              content: m.content,
            })),
            message: trimmed,
            subjectDomain: activeModule.subjectDomain ?? "auto",
            language: extraction.language,
          }),
        });

        const data = (await res.json()) as {
          reply?: string;
          suggestedFollowUps?: string[];
          meta?: { engineLabel?: string };
          error?: string;
        };

        if (!res.ok || !data.reply) {
          throw new Error(
            data.error || "Tutor AI sedang tidak dapat dihubungi."
          );
        }

        const assistantMsg: TutorMessage = {
          id: `tmsg_${Date.now()}_a_${Math.random().toString(36).slice(2, 6)}`,
          moduleId: activeModule.id,
          role: "assistant",
          content: data.reply,
          createdAt: Date.now(),
        };

        await db.tutorMessages.put(assistantMsg);
        setMessages((prev) => [...prev, assistantMsg]);
        if (data.meta?.engineLabel) {
          setEngineLabel(data.meta.engineLabel);
        }
        if (
          Array.isArray(data.suggestedFollowUps) &&
          data.suggestedFollowUps.length > 0
        ) {
          setFollowUps(data.suggestedFollowUps.slice(0, 3));
        }
        if (onDataUpdated) await onDataUpdated();
      } catch (err) {
        const fallbackMsg: TutorMessage = {
          id: `tmsg_${Date.now()}_a_fb`,
          moduleId: activeModule.id,
          role: "assistant",
          content: `> **Inti (${activeModule.title}):** ${activeModule.summary}\n\n_(Mode cadangan offline aktif karena koneksi terputus.)_`,
          createdAt: Date.now(),
        };
        await db.tutorMessages.put(fallbackMsg);
        setMessages((prev) => [...prev, fallbackMsg]);
        setErrorMsg(
          err instanceof Error ? err.message : "Menggunakan balasan offline."
        );
      } finally {
        setSending(false);
      }
    },
    [activeModule, extraction.language, messages, nodes, onDataUpdated, sending]
  );

  // Trigger external injected prompt (e.g., from Tempel "Jelaskan AI" or Sumber)
  useEffect(() => {
    if (!open || !pendingPrompt || !activeModule || sending) return;
    if (consumedPromptIdRef.current === pendingPrompt.id) return;
    consumedPromptIdRef.current = pendingPrompt.id;
    void sendMessage(pendingPrompt.text);
    onPendingPromptConsumed?.();
  }, [open, pendingPrompt, activeModule, sending, sendMessage, onPendingPromptConsumed]);

  const handleClearHistory = async () => {
    if (!activeModule) return;
    await db.tutorMessages.where("moduleId").equals(activeModule.id).delete();
    setMessages([]);
    setFollowUps(QUICK_PROMPT_CHIPS);
    if (onDataUpdated) await onDataUpdated();
  };

  if (!open) return null;

  const panelBody = (
    <div
      aria-label="Sidebar Tutor AI"
      data-testid="tutor-chat-sidebar"
      className="flex h-full flex-col bg-[var(--surface-panel)] text-[var(--text-primary)]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--highlight)]/40 bg-[var(--accent-bg)] text-[var(--accent-fg)]">
            <Bot className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="truncate text-xs font-extrabold tracking-tight text-[var(--text-primary)]">
                Tutor AI 24/7
              </h2>
              <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e]" />
            </div>
            <p className="truncate font-mono text-[10px] text-[var(--text-muted)]">
              {engineLabel || (activeModule ? activeModule.title : "Siap membantu")}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => void handleClearHistory()}
              aria-label="Hapus riwayat chat modul ini"
              title="Bersihkan riwayat obrolan"
              className="rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setSolverOpen(true)}
            title="Bedah Soal Step-by-Step"
            aria-label="Buka Bedah Soal Step-by-Step"
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-1 text-[10px] font-bold text-[var(--highlight)] transition-colors hover:border-[var(--highlight)]"
          >
            <Wrench className="h-3 w-3" />
            <span>Bedah Soal</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup Tutor AI"
            className="rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Chat Messages */}
      <div className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3.5">
        {!activeModule ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 text-center text-xs text-[var(--text-secondary)]">
            Pilih atau muat modul terlebih dahulu agar Tutor AI memahami konteks
            materi Anda.
          </div>
        ) : messages.length === 0 ? (
          <div className="space-y-3">
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3.5 text-xs leading-relaxed text-[var(--text-secondary)]">
              <div className="mb-1.5 flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-[var(--highlight)]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Konteks Modul Aktif</span>
              </div>
              Saya sudah membaca ringkasan &amp;{" "}
              <strong className="text-[var(--text-primary)]">
                {nodes.length} konsep
              </strong>{" "}
              dari <strong className="text-[var(--text-primary)]">{activeModule.title}</strong>.
              Tanyakan apa saja atau pilih pertanyaan cepat di bawah!
            </div>

            <div className="space-y-1.5">
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Pertanyaan Cepat
              </div>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PROMPT_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={sending}
                    onClick={() => void sendMessage(chip)}
                    className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-2.5 py-1.5 text-left text-xs font-semibold text-[var(--highlight)] transition-colors hover:border-[var(--highlight)] hover:bg-[var(--surface-hover)] disabled:opacity-50"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${
                msg.role === "user" ? "items-end" : "items-start"
              }`}
            >
              <div
                className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs ${
                  msg.role === "user"
                    ? "bg-[var(--accent-bg)] text-[var(--accent-fg)] font-medium"
                    : "border border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-primary)]"
                }`}
              >
                {msg.role === "user" ? (
                  <p className="whitespace-pre-wrap leading-relaxed">
                    {msg.content}
                  </p>
                ) : (
                  <RichContent content={msg.content} className="text-xs" />
                )}
              </div>
            </div>
          ))
        )}

        {sending && (
          <div className="flex items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--highlight)]" />
            <span>Tutor AI sedang menyusun jawaban...</span>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
            {errorMsg}
          </div>
        )}
        <div ref={listEndRef} />
      </div>

      {/* Quick Chips Bar when conversation started */}
      {activeModule && messages.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto border-t border-[var(--border-subtle)] px-3.5 py-2">
          {followUps.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={sending}
              onClick={() => void sendMessage(chip)}
              className="shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--highlight)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              {chip}
            </button>
          ))}
        </div>
      )}

      {/* Input Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="border-t border-[var(--border-subtle)] p-3"
      >
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={!activeModule || sending}
            placeholder={
              activeModule
                ? "Tanya tentang modul ini..."
                : "Muat modul terlebih dahulu..."
            }
            aria-label="Tanya Tutor AI"
            className="min-w-0 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!activeModule || sending || !input.trim()}
            aria-label="Kirim pesan ke Tutor AI"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-bg)] text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </form>
    </div>
  );

  return (
    <>
      {/* Mobile & Tablet Backdrop */}
      <div
        className="no-print fixed inset-0 z-40 bg-black/60 backdrop-blur-xs xl:hidden"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Single Responsive Container: Persistent Right Split-Screen on xl+, Slide-Over Drawer on <xl */}
      <aside
        aria-label="Panel Tutor AI"
        className="no-print fixed inset-y-0 right-0 z-50 flex h-dvh w-full max-w-sm shrink-0 flex-col border-l border-[var(--border-strong)] bg-[var(--surface-panel)] shadow-2xl xl:sticky xl:inset-auto xl:top-[57px] xl:z-auto xl:h-[calc(100dvh-57px)] xl:w-[340px] xl:max-w-none xl:border-[var(--border-subtle)] xl:shadow-none"
      >
        {panelBody}
      </aside>

      <StepSolverModal
        open={solverOpen}
        onClose={() => setSolverOpen(false)}
        moduleTitle={activeModule?.title}
        subjectDomain={activeModule?.subjectDomain}
      />
    </>
  );
}

export function TutorToggleButton({
  open,
  onClick,
}: {
  open: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={open}
      className={`no-print inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
        open
          ? "border-[var(--highlight)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
          : "border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:border-[var(--highlight)]"
      }`}
    >
      <MessageSquare className="h-3.5 w-3.5" />
      <span>Tutor AI</span>
    </button>
  );
}
