"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Volume2, VolumeX } from "lucide-react";
import {
  getIndonesianFemaleVoices,
  unlockCompanionAudioForMobile,
  useCompanionStore,
} from "@/store/useCompanionStore";
import {
  resolveServerTtsAudio,
  stopAllGlobalTtsAudio,
} from "@/lib/companion/ttsClient";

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
    () => typeof window !== "undefined",
    () => false
  );

  const [speaking, setSpeaking] = useState(false);
  const [lang, setLang] = useState(defaultLang);
  const speakingRef = useRef(false);
  const tokenRef = useRef(0);
  const watchdogRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);

  const cleanupMedia = () => {
    if (watchdogRef.current) {
      window.clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    if (audioElRef.current) {
      try {
        audioElRef.current.onended = null;
        audioElRef.current.onerror = null;
        audioElRef.current.pause();
        audioElRef.current.src = "";
      } catch {}
      audioElRef.current = null;
    }
    if (audioUrlRef.current) {
      try {
        URL.revokeObjectURL(audioUrlRef.current);
      } catch {}
      audioUrlRef.current = null;
    }
    if (
      speakingRef.current &&
      typeof window !== "undefined" &&
      "speechSynthesis" in window
    ) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
  };

  useEffect(() => {
    return () => {
      tokenRef.current += 1;
      cleanupMedia();
      speakingRef.current = false;
    };
  }, []);

  if (!supported) return null;

  const stopLocalSpeak = () => {
    tokenRef.current += 1;
    cleanupMedia();
    speakingRef.current = false;
    setSpeaking(false);
  };

  const speakWithBrowserFallback = (clean: string, myToken: number) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      speakingRef.current = false;
      setSpeaking(false);
      return;
    }

    const st = useCompanionStore.getState();
    const effectiveRate = Math.max(0.75, Math.min(1.4, st.voiceRate || 1.0));
    const effectivePitch = Math.max(0.8, Math.min(1.3, st.voicePitch || 1.0));
    // Explicit user click on "Dengar" is always audible even if volume slider was dragged to 0
    const effectiveVol = st.voiceVolume > 0.05 ? st.voiceVolume : 0.85;
    const isId = lang.toLowerCase().startsWith("id");
    const chosenIdVoice = isId
      ? (() => {
          const ranked = getIndonesianFemaleVoices();
          if (st.browserVoiceUri) {
            return (
              ranked.find((v) => v.voiceURI === st.browserVoiceUri) ??
              ranked[0] ??
              null
            );
          }
          return ranked[0] ?? null;
        })()
      : null;

    const chunks = splitSpeechClauses(clean, 145);
    window.speechSynthesis.cancel();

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
      utterance.rate = effectiveRate;
      utterance.pitch = effectivePitch;
      utterance.volume = effectiveVol;
      if (chosenIdVoice) utterance.voice = chosenIdVoice;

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

      const estMs = Math.max(
        4200,
        Math.round((chunkText.length * 95) / Math.max(0.75, effectiveRate)) + 3200
      );
      watchdogRef.current = window.setTimeout(advance, estMs);
      window.speechSynthesis.speak(utterance);
    };

    speakChunk(0);
  };

  const handleToggleSpeak = async () => {
    if (typeof window === "undefined") return;
    if (speaking) {
      stopLocalSpeak();
      return;
    }

    const clean = stripMarkdownForSpeech(text);
    if (!clean) return;

    unlockCompanionAudioForMobile();
    // Single-voice lock: stop any active Makima voice-over so voices never collide!
    useCompanionStore.getState().stopVoice();
    stopAllGlobalTtsAudio();

    const myToken = ++tokenRef.current;
    speakingRef.current = true;
    setSpeaking(true);

    const st = useCompanionStore.getState();
    const isIndonesian = lang.toLowerCase().startsWith("id");
    const useServerVoice =
      isIndonesian &&
      (st.voiceSource === "neural" ||
        st.voiceSource === "gemini" ||
        st.voiceSource === "elevenlabs");

    // Synchronize Indonesian "Dengar" playback with user's exact voice-over settings!
    if (useServerVoice) {
      const chunks = splitSpeechClauses(clean, 340);
      const effectiveVol = st.voiceVolume > 0.05 ? st.voiceVolume : 0.85;
      const serverProvider: "gemini" | "neural" | "elevenlabs" =
        st.voiceSource === "gemini" && chunks.length > 1 && !st.useGeminiForLongExplain
          ? "neural"
          : (st.voiceSource as "gemini" | "neural" | "elevenlabs");

      for (let i = 0; i < chunks.length; i++) {
        if (tokenRef.current !== myToken) return;
        const ctrl = new AbortController();
        abortRef.current = ctrl;
        try {
          const res = await resolveServerTtsAudio({
            text: chunks[i],
            provider: serverProvider,
            tone: "calm",
            voiceStyle: st.voiceStyle,
            preset: st.voicePreset,
            geminiVoice: st.geminiVoice,
            edgeVoice: st.edgeVoice,
            rate: st.voiceRate,
            pitch: st.voicePitch,
            localTtsUrl: st.localTtsUrl,
            signal: ctrl.signal,
          });
          if (abortRef.current === ctrl) abortRef.current = null;
          if (tokenRef.current !== myToken) return;

          if (!res.blob) {
            speakWithBrowserFallback(chunks.slice(i).join(" "), myToken);
            return;
          }

          // Prefetch next chunk in parallel while current chunk plays
          if (chunks[i + 1]) {
            void resolveServerTtsAudio({
              text: chunks[i + 1],
              provider: serverProvider,
              tone: "calm",
              voiceStyle: st.voiceStyle,
              preset: st.voicePreset,
              geminiVoice: st.geminiVoice,
              edgeVoice: st.edgeVoice,
              rate: st.voiceRate,
              pitch: st.voicePitch,
              localTtsUrl: st.localTtsUrl,
            }).catch(() => {});
          }

          const url = URL.createObjectURL(res.blob);
          audioUrlRef.current = url;
          const audio = new Audio(url);
          audio.volume = Math.max(0, Math.min(1, effectiveVol));
          audio.setAttribute("playsinline", "true");
          audioElRef.current = audio;

          await new Promise<void>((resolve) => {
            let settled = false;
            const finish = () => {
              if (settled) return;
              settled = true;
              if (watchdogRef.current) {
                window.clearTimeout(watchdogRef.current);
                watchdogRef.current = null;
              }
              if (audioUrlRef.current === url) {
                URL.revokeObjectURL(url);
                audioUrlRef.current = null;
              }
              if (audioElRef.current === audio) {
                audioElRef.current = null;
              }
              resolve();
            };
            audio.onended = finish;
            audio.onerror = finish;
            watchdogRef.current = window.setTimeout(
              finish,
              Math.max(10_000, Math.round(chunks[i].length * 110 + 4000))
            );
            audio.play().catch(finish);
          });
        } catch {
          if (tokenRef.current !== myToken) return;
          speakWithBrowserFallback(chunks.slice(i).join(" "), myToken);
          return;
        }
      }

      if (tokenRef.current === myToken) {
        speakingRef.current = false;
        setSpeaking(false);
      }
      return;
    }

    speakWithBrowserFallback(clean, myToken);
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
        onClick={() => void handleToggleSpeak()}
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
