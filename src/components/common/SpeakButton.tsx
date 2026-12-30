"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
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

function splitSpeechClauses(text: string, maxLen = 145): string[] {
  const sentences = text
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const out: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= maxLen) {
      out.push(sentence);
      continue;
    }
    const parts = sentence.split(/(?<=[,;:])\s+/);
    let buf = "";
    for (const part of parts) {
      if ((buf ? `${buf} ${part}` : part).length <= maxLen) {
        buf = buf ? `${buf} ${part}` : part;
      } else {
        if (buf) out.push(buf);
        if (part.length <= maxLen) {
          buf = part;
        } else {
          const words = part.split(/\s+/);
          let wbuf = "";
          for (const w of words) {
            if ((wbuf ? `${wbuf} ${w}` : w).length <= maxLen) {
              wbuf = wbuf ? `${wbuf} ${w}` : w;
            } else {
              if (wbuf) out.push(wbuf);
              wbuf = w;
            }
          }
          buf = wbuf;
        }
      }
    }
    if (buf) out.push(buf);
  }
  return out.length > 0 ? out : [text];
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
  const speakingRef = useRef(false);
  const tokenRef = useRef(0);
  const watchdogRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      tokenRef.current += 1;
      if (watchdogRef.current) {
        window.clearTimeout(watchdogRef.current);
        watchdogRef.current = null;
      }
      // Only cancel speechSynthesis if THIS button was actively speaking,
      // so unmounting idle buttons never kills Makima or Podcast audio.
      if (
        speakingRef.current &&
        typeof window !== "undefined" &&
        "speechSynthesis" in window
      ) {
        window.speechSynthesis.cancel();
      }
      speakingRef.current = false;
    };
  }, []);

  if (!supported) return null;

  const stopLocalSpeak = () => {
    tokenRef.current += 1;
    if (watchdogRef.current) {
      window.clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
    if (
      speakingRef.current &&
      typeof window !== "undefined" &&
      "speechSynthesis" in window
    ) {
      window.speechSynthesis.cancel();
    }
    speakingRef.current = false;
    setSpeaking(false);
  };

  const handleToggleSpeak = () => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (speaking) {
      stopLocalSpeak();
      return;
    }

    const clean = stripMarkdownForSpeech(text);
    if (!clean) return;

    const myToken = ++tokenRef.current;
    const chunks = splitSpeechClauses(clean, 145);
    window.speechSynthesis.cancel();
    speakingRef.current = true;
    setSpeaking(true);

    const speakChunk = (idx: number) => {
      if (tokenRef.current !== myToken) return;
      if (idx >= chunks.length) {
        if (watchdogRef.current) {
          window.clearTimeout(watchdogRef.current);
          watchdogRef.current = null;
        }
        speakingRef.current = false;
        setSpeaking(false);
        return;
      }
      const chunkText = chunks[idx];
      const utterance = new SpeechSynthesisUtterance(chunkText);
      utterance.lang = lang;
      utterance.rate = 0.96;

      let settled = false;
      const advance = () => {
        if (settled) return;
        settled = true;
        if (watchdogRef.current) {
          window.clearTimeout(watchdogRef.current);
          watchdogRef.current = null;
        }
        if (tokenRef.current !== myToken) return;
        speakChunk(idx + 1);
      };

      utterance.onend = advance;
      utterance.onerror = () => {
        if (settled) return;
        settled = true;
        if (watchdogRef.current) {
          window.clearTimeout(watchdogRef.current);
          watchdogRef.current = null;
        }
        speakingRef.current = false;
        setSpeaking(false);
      };

      const estMs = Math.max(4200, Math.round(chunkText.length * 95) + 3200);
      watchdogRef.current = window.setTimeout(advance, estMs);
      window.speechSynthesis.speak(utterance);
    };

    speakChunk(0);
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
