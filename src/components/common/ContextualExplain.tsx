"use client";

import { useState } from "react";
import {
  AlertCircle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Lightbulb,
  Loader2,
  Send,
  Sparkles,
} from "lucide-react";
import type { ContentLanguage, SubjectDomain } from "@/lib/db/dexie";
import { RichContent } from "@/components/common/RichContent";
import { markAiAssistanceUsed } from "@/lib/gamification/xpIntegrity";

type ExplainMode = "simpler" | "analogy" | "example" | "custom";

interface ExplainApiResponse {
  explanation?: {
    markdown: string;
    keyTakeaway: string;
  };
  meta?: {
    engineUsed: string;
    engineLabel?: string;
    cached?: boolean;
  };
  error?: string;
}

interface ContextualExplainProps {
  topicTitle: string;
  content: string;
  subjectDomain?: SubjectDomain;
  language?: ContentLanguage;
  compact?: boolean;
}

const MODE_CHIPS: {
  id: Exclude<ExplainMode, "custom">;
  label: string;
  icon: typeof Sparkles;
}[] = [
  { id: "simpler", label: "Bahasa Awam", icon: Sparkles },
  { id: "analogy", label: "Beri Analogi", icon: Lightbulb },
  { id: "example", label: "Contoh Nyata", icon: BookOpen },
];

export function ContextualExplain({
  topicTitle,
  content,
  subjectDomain = "auto",
  language = "id",
  compact = false,
}: ContextualExplainProps) {
  const [expanded, setExpanded] = useState(false);
  const [activeMode, setActiveMode] = useState<ExplainMode | null>(null);
  const [customQuestion, setCustomQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    markdown: string;
    keyTakeaway: string;
    engineLabel: string;
  } | null>(null);

  const runExplain = async (mode: ExplainMode, question?: string) => {
    if (loading) return;
    markAiAssistanceUsed("contextual_explain");
    setExpanded(true);
    setActiveMode(mode);
    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/ai/explain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topicTitle,
          content,
          userQuestion: question?.trim() || undefined,
          mode,
          subjectDomain,
          language,
        }),
      });

      const data = (await res.json()) as ExplainApiResponse;
      if (!res.ok || !data.explanation) {
        throw new Error(
          data.error ?? "Penjelasan belum dapat dimuat saat ini."
        );
      }

      setResult({
        markdown: data.explanation.markdown,
        keyTakeaway: data.explanation.keyTakeaway,
        engineLabel: data.meta?.engineLabel ?? "Smart Engine Lokal",
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memuat penjelasan AI."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleToggleTrigger = () => {
    if (!expanded && !result) {
      void runExplain("simpler");
    } else {
      setExpanded((prev) => !prev);
    }
  };

  const handleAskCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (customQuestion.trim().length < 3) return;
    void runExplain("custom", customQuestion);
  };

  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)]">
      <button
        type="button"
        onClick={handleToggleTrigger}
        className={`flex w-full items-center justify-between gap-2 text-left transition-colors hover:bg-[var(--surface-elevated)] rounded-xl ${
          compact ? "px-3 py-2 text-xs" : "px-3.5 py-2.5 text-xs"
        }`}
      >
        <span className="inline-flex items-center gap-2 font-bold text-[var(--text-primary)]">
          <HelpCircle className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
          <span>Bingung? Jelaskan Lebih Sederhana</span>
        </span>
        {expanded ? (
          <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
        )}
      </button>

      {expanded && (
        <div className="border-t border-[var(--border-subtle)] px-3.5 py-3 space-y-3">
          {/* Quick Mode Chips */}
          <div className="flex flex-wrap gap-1.5">
            {MODE_CHIPS.map((chip) => {
              const Icon = chip.icon;
              const isSelected = activeMode === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  disabled={loading}
                  onClick={() => void runExplain(chip.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                    isSelected
                      ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  <span>{chip.label}</span>
                </button>
              );
            })}
          </div>

          {/* Short Custom Question Input */}
          <form onSubmit={handleAskCustom} className="flex gap-1.5">
            <input
              type="text"
              value={customQuestion}
              disabled={loading}
              onChange={(e) => setCustomQuestion(e.target.value)}
              placeholder="Atau tanyakan bagian yang bikin bingung..."
              aria-label="Pertanyaan singkat tentang konsep ini"
              className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-bg)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || customQuestion.trim().length < 3}
              aria-label="Kirim pertanyaan"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-2.5 py-1.5 text-xs font-bold text-[var(--accent-fg)] disabled:opacity-40"
            >
              <Send className="h-3 w-3" />
              <span className="hidden sm:inline">Tanya</span>
            </button>
          </form>

          {/* Loading / Error / Result */}
          {loading && (
            <div className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2.5 text-xs text-[var(--text-secondary)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              <span>Menyusun penjelasan yang lebih mudah dicerna...</span>
            </div>
          )}

          {error && !loading && (
            <div className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)] bg-[var(--status-danger-soft)] px-3 py-2 text-xs text-[var(--text-primary)]">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-danger)]" />
              <span>{error}</span>
            </div>
          )}

          {result && !loading && (
            <div
              data-testid="contextual-explain-result"
              className="rounded-xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-3.5 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2">
                <span className="text-[11px] font-bold text-[var(--text-primary)]">
                  {result.keyTakeaway}
                </span>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">
                  {result.engineLabel}
                </span>
              </div>
              <div className="text-xs leading-relaxed text-[var(--text-primary)]">
                <RichContent content={result.markdown} />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
