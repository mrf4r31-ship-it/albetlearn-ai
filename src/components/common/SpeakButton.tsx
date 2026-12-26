"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Volume2, VolumeX } from "lucide-react";

export const TTS_LANGUAGES = [
  { code: "id-ID", label: "ID" },
  { code: "en-US", label: "EN" },
  { code: "ja-JP", label: "JA" },
  { code: "ko-KR", label: "KO" },
  { code: "de-DE", label: "DE" },
  { code: "fr-FR", label: "FR" },
] as const;

interface SpeakButtonProps {
  text: string;
  defaultLang?: string;
  showLangPicker?: boolean;
  compact?: boolean;
}

function stripMarkdownForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\$\$[\s\S]*?\$\$/g, " ")
    .replace(/\{\{([^}]+)\}\}/g, "$1")
    .replace(/[*_`#>~]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function SpeakButton({
  text,
  defaultLang = "id-ID",
  showLangPicker = false,
  compact = false,
}: SpeakButtonProps) {
  const supported = useSyncExternalStore(
    () => () => {},
    () => typeof window !== "undefined" && "speechSynthesis" in window,
    () => false
  );

  const [speaking, setSpeaking] = useState(false);
  const [lang, setLang] = useState(defaultLang);

  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  if (!supported) return null;

  const handleToggleSpeak = () => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }

    const clean = stripMarkdownForSpeech(text);
    if (!clean) return;

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = lang;
    utterance.rate = 0.96;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);

    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  return (
    <div className="inline-flex items-center gap-1">
      {showLangPicker && (
        <select
          aria-label="Bahasa audio pelafalan"
          value={lang}
          onChange={(e) => setLang(e.target.value)}
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-1.5 py-1 font-mono text-[10px] font-semibold text-[var(--text-secondary)] focus:border-[var(--accent-bg)] focus:outline-none"
        >
          {TTS_LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.label}
            </option>
          ))}
        </select>
      )}
      <button
        type="button"
        onClick={handleToggleSpeak}
        aria-label={speaking ? "Hentikan suara" : "Dengarkan pelafalan"}
        title={speaking ? "Hentikan audio" : `Bacakan (${lang})`}
        className={`inline-flex items-center gap-1.5 rounded-lg border font-semibold transition-colors ${
          compact ? "px-2 py-1 text-[11px]" : "px-2.5 py-1.5 text-xs"
        } ${
          speaking
            ? "border-[var(--accent-bg)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
            : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
        }`}
      >
        {speaking ? (
          <VolumeX className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Volume2 className="h-3.5 w-3.5 shrink-0" />
        )}
        {!compact && <span>{speaking ? "Stop" : "Dengar"}</span>}
      </button>
    </div>
  );
}
