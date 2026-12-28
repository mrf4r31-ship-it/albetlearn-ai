"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createEmptyCard } from "ts-fsrs";
import {
  BookOpen,
  Bot,
  Check,
  Columns2,
  Layers,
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
import { playCorrect, playTick } from "@/lib/audio/soundEngine";

const QUICK_PROMPT_CHIPS = [
  "Jelaskan konsep utama",
  "Buat ringkasan 5 baris",
  "Beri contoh soal",
];

function createTutorFlashcardRecord(params: {
  moduleId: string;
  nodeId: string;
  front: string;
  back: string;
}) {
  const now = new Date();
  const nowMs = now.getTime();
  const empty = createEmptyCard(now);
  return {
    id: `${params.moduleId}__tutor_${nowMs}_${Math.random().toString(36).slice(2, 5)}`,
    moduleId: params.moduleId,
    nodeId: params.nodeId,
    front: params.front,
    back: params.back,
    tags: ["tutor-ai"],
    due: empty.due,
    stability: empty.stability,
    difficulty: empty.difficulty,
    scheduled_days: empty.scheduled_days,
    learning_steps: empty.learning_steps,
    reps: empty.reps,
    lapses: empty.lapses,
    state: empty.state,
    last_review: empty.last_review,
    createdAt: nowMs,
    updatedAt: nowMs,
  };
}

interface TutorChatSidebarProps {
  open: boolean;
  onClose: () => void;
  activeModule: StudyModule | null;
  pendingPrompt?: { id: number; text: string } | null;
  onPendingPromptConsumed?: () => void;
  onVerifyInSource?: (keyword: string) => void;
  onDataUpdated?: () => Promise<void>;
}

export function TutorChatSidebar({
  open,
  onClose,
  activeModule,
  pendingPrompt,
  onPendingPromptConsumed,
  onVerifyInSource,
  onDataUpdated,
}: TutorChatSidebarProps) {
  const { extraction, appearance, awardXp } = useSettingsStore();

  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [engineLabel, setEngineLabel] = useState<string | null>(null);
  const [followUps, setFollowUps] = useState<string[]>(QUICK_PROMPT_CHIPS);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [solverOpen, setSolverOpen] = useState(false);
  const [wideDesktop, setWideDesktop] = useState(false);
  const [savedCardMsgIds, setSavedCardMsgIds] = useState<Set<string>>(new Set());
  const [typingMsgId, setTypingMsgId] = useState<string | null>(null);
  const [typingCharCount, setTypingCharCount] = useState<number>(0);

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
        if (!appearance.reducedMotion) {
          setTypingMsgId(assistantMsg.id);
          setTypingCharCount(24);
        }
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
    [
      activeModule,
      appearance.reducedMotion,
      extraction.language,
      messages,
      nodes,
      onDataUpdated,
      sending,
    ]
  );

  // Smooth streaming-like typing reveal for the newest AI reply
  useEffect(() => {
    if (!typingMsgId) return;
    const target = messages.find((m) => m.id === typingMsgId);
    if (!target || typingCharCount >= target.content.length) {
      const doneTimer = window.setTimeout(() => setTypingMsgId(null), 10);
      return () => window.clearTimeout(doneTimer);
    }
    const timer = window.setTimeout(() => {
      setTypingCharCount((c) => Math.min(target.content.length, c + 18));
    }, 14);
    return () => window.clearTimeout(timer);
  }, [typingMsgId, typingCharCount, messages]);

  const handleSaveReplyAsFlashcard = async (msg: TutorMessage, msgIndex: number) => {
    if (!activeModule || savedCardMsgIds.has(msg.id)) return;
    const prevUserMsg = [...messages.slice(0, msgIndex)]
      .reverse()
      .find((m) => m.role === "user");
    const front = prevUserMsg
      ? prevUserMsg.content.slice(0, 180)
      : `Poin inti dari Tutor AI (${activeModule.title})`;
    const targetNodeId = nodes[0]?.id ?? `${activeModule.id}__general`;
    const record = createTutorFlashcardRecord({
      moduleId: activeModule.id,
      nodeId: targetNodeId,
      front,
      back: msg.content.slice(0, 900),
    });

    await db.transaction("rw", [db.flashcards, db.modules], async () => {
      await db.flashcards.put(record);
      await db.modules.update(activeModule.id, {
        flashcardCount: (activeModule.flashcardCount ?? 0) + 1,
        updatedAt: record.updatedAt,
      });
    });

    setSavedCardMsgIds((prev) => new Set(prev).add(msg.id));
    playCorrect(1);
    awardXp(5, "Flashcard dari Tutor AI", 1);
    if (onDataUpdated) await onDataUpdated();
  };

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
            onClick={() => {
              playTick();
              setWideDesktop((w) => !w);
            }}
            title={wideDesktop ? "Kecilkan panel Tutor" : "Lebarkan panel Tutor"}
            aria-label="Ubah lebar panel Tutor AI"
            className="hidden xl:inline-flex rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          >
            <Columns2 className="h-3.5 w-3.5" />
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
          messages.map((msg, msgIndex) => {
            const isTyping = msg.role === "assistant" && msg.id === typingMsgId;
            const visibleContent = isTyping
              ? msg.content.slice(0, typingCharCount)
              : msg.content;
            const savedAsCard = savedCardMsgIds.has(msg.id);

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-[94%] rounded-2xl px-3.5 py-2.5 text-xs ${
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
                    <>
                      <RichContent content={visibleContent} className="text-xs" />
                      {isTyping && (
                        <span className="ml-0.5 inline-block h-3 w-1.5 animate-pulse bg-[var(--highlight)] align-middle" />
                      )}
                    </>
                  )}
                </div>

                {/* Action Chips under every AI reply */}
                {msg.role === "assistant" && !isTyping && activeModule && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-1">
                    <button
                      type="button"
                      disabled={savedAsCard}
                      onClick={() => void handleSaveReplyAsFlashcard(msg, msgIndex)}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                        savedAsCard
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                          : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {savedAsCard ? (
                        <>
                          <Check className="h-2.5 w-2.5" />
                          <span>Tersimpan</span>
                        </>
                      ) : (
                        <>
                          <Layers className="h-2.5 w-2.5 text-emerald-400" />
                          <span>+ Flashcard</span>
                        </>
                      )}
                    </button>
                    {onVerifyInSource && (
                      <button
                        type="button"
                        onClick={() => {
                          const keyword =
                            nodes[0]?.title.split(/[&(–—]/)[0].trim() ||
                            activeModule.title.split(/\s+/)[0];
                          onVerifyInSource(keyword);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-0.5 text-[10px] font-bold text-[var(--highlight)] hover:border-[var(--highlight)]"
                      >
                        <BookOpen className="h-2.5 w-2.5" />
                        <span>Cek Sumber</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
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
        className={`no-print fixed inset-y-0 right-0 z-50 flex h-dvh w-full max-w-sm shrink-0 flex-col border-l border-[var(--border-strong)] bg-[var(--surface-panel)] shadow-2xl transition-[width] duration-200 xl:sticky xl:inset-auto xl:top-[57px] xl:z-auto xl:h-[calc(100dvh-57px)] xl:max-w-none xl:border-[var(--border-subtle)] xl:shadow-none ${
          wideDesktop ? "xl:w-[440px]" : "xl:w-[340px]"
        }`}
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
