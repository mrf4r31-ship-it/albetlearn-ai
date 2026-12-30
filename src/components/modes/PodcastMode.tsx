"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  CheckCircle2,
  Clock,
  Flame,
  Headphones,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Save,
  SkipBack,
  SkipForward,
  Sparkles,
  Square,
  Volume2,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type PodcastDialogueLine,
  type PodcastScript,
  type StudyModule,
} from "@/lib/db/dexie";
import { playCorrect, playTick } from "@/lib/audio/soundEngine";
import { useCompanionStore } from "@/store/useCompanionStore";
import { useSettingsStore } from "@/store/useSettingsStore";

interface PodcastModeProps {
  activeModule: StudyModule;
  onDataUpdated: () => Promise<void>;
}

interface FlatLineItem {
  flatIndex: number;
  segmentIndex: number;
  segmentTitle: string;
  line: PodcastDialogueLine;
}

const SPEED_OPTIONS = [0.8, 1.0, 1.25, 1.5] as const;

function scoreVoiceNaturalness(voice: SpeechSynthesisVoice): number {
  const n = voice.name.toLowerCase();
  let score = 0;
  if (n.includes("natural")) score += 50;
  if (n.includes("online") || n.includes("neural") || n.includes("wavenet")) score += 45;
  if (n.includes("gadis") || n.includes("ardi")) score += 40;
  if (n.includes("google")) score += 35;
  if (n.includes("microsoft")) score += 15;
  if (!voice.localService) score += 10;
  return score;
}

function getRankedVoices(langPrefix: string): SpeechSynthesisVoice[] {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return [];
  }
  const all = window.speechSynthesis.getVoices();
  if (all.length === 0) return [];

  const matching = all.filter((v) =>
    v.lang.toLowerCase().startsWith(langPrefix.toLowerCase())
  );
  const pool = matching.length > 0 ? matching : all;
  return [...pool].sort(
    (a, b) => scoreVoiceNaturalness(b) - scoreVoiceNaturalness(a)
  );
}

function pickTwoVoices(
  langPrefix: string,
  hostVoiceUri?: string,
  mentorVoiceUri?: string
): {
  hostVoice: SpeechSynthesisVoice | null;
  mentorVoice: SpeechSynthesisVoice | null;
} {
  const ranked = getRankedVoices(langPrefix);
  if (ranked.length === 0) return { hostVoice: null, mentorVoice: null };

  const hostVoice =
    (hostVoiceUri ? ranked.find((v) => v.voiceURI === hostVoiceUri) : null) ??
    ranked[0] ??
    null;
  const mentorVoice =
    (mentorVoiceUri
      ? ranked.find((v) => v.voiceURI === mentorVoiceUri)
      : null) ??
    ranked.find((v) => v.voiceURI !== hostVoice?.voiceURI) ??
    ranked[0] ??
    null;

  return { hostVoice, mentorVoice };
}

export function PodcastMode({
  activeModule,
  onDataUpdated,
}: PodcastModeProps) {
  const { extraction, session } = useSettingsStore();
  const awardXp = useSettingsStore((s) => s.awardXp);

  const ttsSupported = useSyncExternalStore(
    () => () => {},
    () => typeof window !== "undefined" && "speechSynthesis" in window,
    () => false
  );

  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [script, setScript] = useState<PodcastScript | null>(null);
  const [loadedModuleId, setLoadedModuleId] = useState<string | null>(null);

  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  // Audio playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [rate, setRate] = useState<number>(1.0);
  const [activeLineIdx, setActiveLineIdx] = useState<number>(0);
  const [availableVoices, setAvailableVoices] = useState<
    { uri: string; name: string }[]
  >([]);
  const [hostVoiceUri, setHostVoiceUri] = useState("");
  const [mentorVoiceUri, setMentorVoiceUri] = useState("");

  const playbackTokenRef = useRef(0);
  const rateRef = useRef(rate);
  const lineRefs = useRef<Record<number, HTMLButtonElement | null>>({});

  useEffect(() => {
    rateRef.current = rate;
  }, [rate]);

  useEffect(() => {
    if (!ttsSupported) return;
    const langPrefix =
      extraction.language === "en"
        ? "en"
        : (session.feynmanVoiceLang || "id-ID").slice(0, 2);
    const syncVoices = () => {
      const ranked = getRankedVoices(langPrefix);
      setAvailableVoices(
        ranked.slice(0, 10).map((v) => ({ uri: v.voiceURI, name: v.name }))
      );
    };
    syncVoices();
    window.speechSynthesis.addEventListener?.("voiceschanged", syncVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.("voiceschanged", syncVoices);
    };
  }, [ttsSupported, extraction.language, session.feynmanVoiceLang]);

  const scriptId = `${activeModule.id}__podcast`;
  const loading = loadedModuleId !== activeModule.id;
  const isPlayingRef = useRef(false);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  const stopSpeech = useCallback(() => {
    playbackTokenRef.current += 1;
    if (
      isPlayingRef.current &&
      typeof window !== "undefined" &&
      "speechSynthesis" in window
    ) {
      window.speechSynthesis.cancel();
    }
    isPlayingRef.current = false;
    setIsPlaying(false);
    setIsPaused(false);
    useCompanionStore.getState().setPodcastPlaying(false);
  }, []);

  useEffect(() => {
    return () => {
      if (isPlayingRef.current) {
        if (typeof window !== "undefined" && "speechSynthesis" in window) {
          window.speechSynthesis.cancel();
        }
        useCompanionStore.getState().setPodcastPlaying(false);
      }
      isPlayingRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    // Stop previous module podcast audio only if podcast was actually playing
    playbackTokenRef.current += 1;
    if (isPlayingRef.current) {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      useCompanionStore.getState().setPodcastPlaying(false);
      isPlayingRef.current = false;
    }
    Promise.all([
      db.nodes.where("moduleId").equals(activeModule.id).toArray(),
      db.podcastScripts.get(scriptId),
    ])
      .then(([modNodes, savedScript]) => {
        if (!active) return;
        setIsPlaying(false);
        setIsPaused(false);
        setNodes(modNodes);
        setScript(savedScript ?? null);
        setActiveLineIdx(0);
        setLoadedModuleId(activeModule.id);
      })
      .catch(() => {
        if (active) setLoadedModuleId(activeModule.id);
      });
    return () => {
      active = false;
    };
  }, [activeModule.id, scriptId]);

  const flatLines: FlatLineItem[] = useMemo(() => {
    if (!script) return [];
    const list: FlatLineItem[] = [];
    script.segments.forEach((seg, sIdx) => {
      seg.lines.forEach((line) => {
        list.push({
          flatIndex: list.length,
          segmentIndex: sIdx,
          segmentTitle: seg.title,
          line,
        });
      });
    });
    return list;
  }, [script]);

  const activeSegmentIndex =
    flatLines[activeLineIdx]?.segmentIndex ?? 0;

  const speakFromIndex = useCallback(
    (startIndex: number) => {
      if (!ttsSupported || flatLines.length === 0) return;
      if (startIndex < 0 || startIndex >= flatLines.length) {
        stopSpeech();
        return;
      }

      const token = playbackTokenRef.current + 1;
      playbackTokenRef.current = token;
      window.speechSynthesis.cancel();

      const langCode =
        extraction.language === "en"
          ? "en-US"
          : session.feynmanVoiceLang || "id-ID";
      const { hostVoice, mentorVoice } = pickTwoVoices(
        langCode.slice(0, 2),
        hostVoiceUri || undefined,
        mentorVoiceUri || undefined
      );

      const speakStep = (idx: number) => {
        if (playbackTokenRef.current !== token) return;
        if (idx >= flatLines.length) {
          setIsPlaying(false);
          setIsPaused(false);
          useCompanionStore.getState().setPodcastPlaying(false);
          playCorrect(2);
          awardXp(15, "Selesai Mendengar Audio Lore");
          useSettingsStore.getState().recordQuestProgress("session");
          useCompanionStore.getState().awardBondXp(8, "podcast");
          return;
        }

        const item = flatLines[idx];
        setActiveLineIdx(idx);
        setIsPlaying(true);
        setIsPaused(false);
        useCompanionStore.getState().setPodcastPlaying(true);

        lineRefs.current[idx]?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });

        const splitForWebSpeech = (raw: string): string[] => {
          const clean = raw.replace(/\s+/g, " ").trim();
          if (clean.length <= 145) return [clean];
          const sentences = clean.split(/(?<=[.!?…])\s+/);
          const out: string[] = [];
          let buf = "";
          for (const s of sentences) {
            if (!buf) {
              buf = s;
            } else if (buf.length + 1 + s.length <= 145) {
              buf += " " + s;
            } else {
              out.push(buf);
              buf = s;
            }
          }
          if (buf) out.push(buf);
          return out.flatMap((chunk) =>
            chunk.length <= 160
              ? [chunk]
              : chunk.split(/(?<=,|;)\s+/).filter(Boolean)
          );
        };

        const subChunks = splitForWebSpeech(item.line.text);
        let subIdx = 0;

        const speakSubChunk = () => {
          if (playbackTokenRef.current !== token) return;
          if (subIdx >= subChunks.length) {
            speakStep(idx + 1);
            return;
          }
          const chunkText = subChunks[subIdx];
          const utter = new SpeechSynthesisUtterance(chunkText);
          utter.lang = langCode;
          utter.rate = rateRef.current;

          if (item.line.speaker === "Host") {
            utter.pitch = 1.12;
            if (hostVoice) utter.voice = hostVoice;
          } else {
            utter.pitch = 0.88;
            if (mentorVoice) utter.voice = mentorVoice;
          }

          let settled = false;
          // Guard against Chrome's ~15s speechSynthesis hang where `onend` never fires
          const watchdog = window.setTimeout(() => {
            if (settled || playbackTokenRef.current !== token) return;
            settled = true;
            try {
              window.speechSynthesis.cancel();
            } catch {}
            subIdx += 1;
            speakSubChunk();
          }, Math.max(9000, Math.round((chunkText.length * 115) / Math.max(0.7, rateRef.current) + 3500)));

          utter.onend = () => {
            window.clearTimeout(watchdog);
            if (settled || playbackTokenRef.current !== token) return;
            settled = true;
            subIdx += 1;
            speakSubChunk();
          };

          utter.onerror = () => {
            window.clearTimeout(watchdog);
            if (settled || playbackTokenRef.current !== token) return;
            settled = true;
            // Advance gracefully to next line instead of silently dying on a single chunk glitch
            speakStep(idx + 1);
          };

          window.speechSynthesis.speak(utter);
        };

        speakSubChunk();
      };

      speakStep(startIndex);
    },
    [
      awardXp,
      extraction.language,
      flatLines,
      hostVoiceUri,
      mentorVoiceUri,
      session.feynmanVoiceLang,
      stopSpeech,
      ttsSupported,
    ]
  );

  const handlePlayPause = () => {
    if (!ttsSupported || flatLines.length === 0) return;
    if (isPlaying && !isPaused) {
      window.speechSynthesis.pause();
      setIsPaused(true);
      useCompanionStore.getState().setPodcastPlaying(false);
      return;
    }
    if (isPlaying && isPaused) {
      useCompanionStore.getState().setPodcastPlaying(true);
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
        setIsPaused(false);
      } else {
        // Recover cleanly on browsers where speechSynthesis.pause() cleared the utterance
        speakFromIndex(activeLineIdx);
      }
      return;
    }
    speakFromIndex(activeLineIdx);
  };

  const handleSpeedChange = (nextRate: number) => {
    playTick();
    setRate(nextRate);
    rateRef.current = nextRate;
    if (isPlaying && !isPaused) {
      speakFromIndex(activeLineIdx);
    }
  };

  const handleJumpSegment = (segmentIdx: number) => {
    const firstLine = flatLines.find((f) => f.segmentIndex === segmentIdx);
    if (!firstLine) return;
    setActiveLineIdx(firstLine.flatIndex);
    if (ttsSupported) {
      speakFromIndex(firstLine.flatIndex);
    }
  };

  const handleGenerateScript = async () => {
    if (generating) return;
    stopSpeech();
    setGenerating(true);
    setErrorMsg(null);
    setSaveNotice(null);

    try {
      // Pick up to 12 representative concepts evenly across the module (prioritizing higher examWeight)
      const sampledNodes =
        nodes.length <= 12
          ? nodes
          : [...nodes]
              .sort(
                (a, b) =>
                  (b.examWeight ?? b.difficulty) - (a.examWeight ?? a.difficulty) ||
                  a.masteryScore - b.masteryScore
              )
              .slice(0, 12);

      const targetNodes =
        sampledNodes.length > 0
          ? sampledNodes.map((n) => ({
              title: n.title.slice(0, 160),
              microLesson: (n.microLesson || n.summary || n.title).slice(0, 950),
              workedExample: n.workedExample?.slice(0, 950),
            }))
          : [
              {
                title: activeModule.title.slice(0, 160),
                microLesson: (activeModule.summary || activeModule.title).slice(0, 950),
              },
            ];

      const res = await fetch("/api/ai/podcast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          moduleTitle: activeModule.title.slice(0, 200),
          moduleSummary: (activeModule.summary || "").slice(0, 3800),
          nodes: targetNodes,
          language: extraction.language,
        }),
      });

      const data = (await res.json()) as {
        podcast?: {
          title: string;
          estimatedMinutes: number;
          segments: PodcastScript["segments"];
        };
        meta?: { engineLabel?: string };
        error?: string;
      };

      if (!res.ok || !data.podcast) {
        throw new Error(data.error || "Gagal menyusun skrip Podcast.");
      }

      const now = new Date().getTime();
      const built: PodcastScript = {
        id: scriptId,
        moduleId: activeModule.id,
        title: data.podcast.title,
        estimatedMinutes: data.podcast.estimatedMinutes,
        segments: data.podcast.segments,
        engineLabel: data.meta?.engineLabel,
        createdAt: script?.createdAt ?? now,
        updatedAt: now,
      };

      setScript(built);
      setActiveLineIdx(0);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Skrip Podcast gagal dibuat."
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveScript = async () => {
    if (!script) return;
    const now = new Date().getTime();
    const record: PodcastScript = {
      ...script,
      updatedAt: now,
    };
    await db.podcastScripts.put(record);
    setScript(record);
    setSaveNotice("Skrip Podcast tersimpan di AlbetLearnDB!");
    window.setTimeout(() => setSaveNotice(null), 2600);
    await onDataUpdated();
  };

  if (loading) {
    return (
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-8 text-center text-xs text-[var(--text-secondary)]">
        Memuat ruang Podcast Audio...
      </div>
    );
  }

  return (
    <section className="space-y-4">
      {/* Clean 1-Layer Studio Header & Generator Card */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--highlight)]/40 bg-[var(--accent-soft)] text-[var(--highlight)]">
              <Headphones className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-[var(--text-primary)]">
                  {script ? script.title : `Podcast 2 Peran · ${activeModule.title}`}
                </h2>
                {script && (
                  <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--highlight)]">
                    ~{script.estimatedMinutes} menit · {script.segments.length} segmen
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Dialog santai antara <strong className="text-[var(--highlight)]">Host</strong>{" "}
                (bertanya konsep sulit) dan{" "}
                <strong className="text-[#22c55e]">Mentor</strong> (menjelaskan
                dengan analogi nyata) menggunakan Web Speech API gratis.
              </p>
            </div>
          </div>

          {script && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleSaveScript()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-3 py-2 text-xs font-bold text-[var(--text-primary)] transition-colors hover:border-[var(--highlight)]"
              >
                <Save className="h-3.5 w-3.5 text-[var(--highlight)]" />
                <span>Simpan Skrip</span>
              </button>
              <button
                type="button"
                disabled={generating}
                onClick={() => void handleGenerateScript()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-3.5 py-2 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {generating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>
                  {generating ? "Menyusun Dialog AI..." : "Buat Ulang Skrip"}
                </span>
              </button>
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-[#ef4444]/60 bg-[#ef4444]/10 px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
            {errorMsg}
          </div>
        )}

        {saveNotice && (
          <div className="flex items-center gap-2 rounded-xl border border-[#22c55e]/50 bg-[#22c55e]/12 px-3.5 py-2 text-xs font-semibold text-[#22c55e]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{saveNotice}</span>
          </div>
        )}

        {/* Audio Player Bar */}
        {script && flatLines.length > 0 && (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!ttsSupported || activeLineIdx <= 0}
                  onClick={() => speakFromIndex(Math.max(0, activeLineIdx - 1))}
                  aria-label="Baris sebelumnya"
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  <SkipBack className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  disabled={!ttsSupported}
                  onClick={handlePlayPause}
                  aria-label={isPlaying && !isPaused ? "Jeda Podcast" : "Putar Podcast"}
                  className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  {isPlaying && !isPaused ? (
                    <>
                      <Pause className="h-4 w-4" />
                      <span>Jeda</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" />
                      <span>{isPaused ? "Lanjutkan" : "Putar Audio"}</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={!isPlaying}
                  onClick={stopSpeech}
                  aria-label="Hentikan Podcast"
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[#ef4444] hover:text-[#ef4444] disabled:opacity-40"
                >
                  <Square className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  disabled={!ttsSupported || activeLineIdx >= flatLines.length - 1}
                  onClick={() =>
                    speakFromIndex(Math.min(flatLines.length - 1, activeLineIdx + 1))
                  }
                  aria-label="Baris berikutnya"
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  <SkipForward className="h-4 w-4" />
                </button>
              </div>

              {/* Speed Controls 0.8x - 1.5x */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase text-[var(--text-muted)]">
                  <Volume2 className="h-3.5 w-3.5 text-[var(--highlight)]" />
                  Kecepatan
                </span>
                {SPEED_OPTIONS.map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => handleSpeedChange(spd)}
                    className={`rounded-lg border px-2 py-1 font-mono text-[11px] font-bold transition-colors ${
                      rate === spd
                        ? "border-[var(--highlight)] bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    {spd}×
                  </button>
                ))}
              </div>
            </div>

            {/* Progress Bar */}
            <div className="space-y-1">
              <div className="flex items-center justify-between font-mono text-[10px] text-[var(--text-muted)]">
                <span>
                  Dialog {activeLineIdx + 1}/{flatLines.length} ·{" "}
                  <strong className="text-[var(--text-primary)]">
                    {flatLines[activeLineIdx]?.segmentTitle}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    stopSpeech();
                    setActiveLineIdx(0);
                  }}
                  className="inline-flex items-center gap-1 text-[var(--highlight)] hover:underline"
                >
                  <RotateCcw className="h-3 w-3" />
                  Ulangi
                </button>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-elevated)]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#2563eb] to-[#38bdf8] transition-all"
                  style={{
                    width: `${Math.round(((activeLineIdx + 1) / flatLines.length) * 100)}%`,
                  }}
                />
              </div>
            </div>

            {!ttsSupported && (
              <p className="text-[11px] text-[var(--text-muted)]">
                Web Speech API tidak terdeteksi pada browser ini — Anda tetap dapat
                membaca dan menavigasi seluruh transkrip 2 peran di bawah.
              </p>
            )}

            {/* Optional Neural Voice Picker (when browser exposes multiple voices) */}
            {ttsSupported && availableVoices.length >= 2 && (
              <div className="grid grid-cols-1 gap-2 border-t border-[var(--border-subtle)]/70 pt-2.5 sm:grid-cols-2">
                <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                  <span className="shrink-0 font-mono text-[10px] font-bold uppercase text-[var(--highlight)]">
                    Suara Host
                  </span>
                  <select
                    aria-label="Pilih Suara Host"
                    value={hostVoiceUri}
                    onChange={(e) => setHostVoiceUri(e.target.value)}
                    className="min-w-0 flex-1 truncate rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
                  >
                    <option value="">Otomatis (Suara Terbaik)</option>
                    {availableVoices.map((v) => (
                      <option key={v.uri} value={v.uri}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                  <span className="shrink-0 font-mono text-[10px] font-bold uppercase text-[#22c55e]">
                    Suara Mentor
                  </span>
                  <select
                    aria-label="Pilih Suara Mentor"
                    value={mentorVoiceUri}
                    onChange={(e) => setMentorVoiceUri(e.target.value)}
                    className="min-w-0 flex-1 truncate rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
                  >
                    <option value="">Otomatis (Suara Terbaik)</option>
                    {availableVoices.map((v) => (
                      <option key={v.uri} value={v.uri}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            {/* Segment Jump Chips */}
            <div className="flex flex-wrap gap-1.5 pt-1">
              {script.segments.map((seg, idx) => (
                <button
                  key={seg.id}
                  type="button"
                  onClick={() => handleJumpSegment(idx)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    activeSegmentIndex === idx
                      ? "border-[var(--highlight)] bg-[var(--accent-soft)] text-[var(--highlight)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  {seg.title}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Empty State — Audio Lore / Api Unggun */}
      {!script ? (
        <div
          data-testid="podcast-audio-lore-empty"
          className="relative overflow-hidden rounded-2xl border border-amber-400/35 bg-gradient-to-br from-[#0C1730] via-[#132347] to-[#1a1f36] p-7 sm:p-9 text-center space-y-4"
        >
          {/* Soft Warm Campfire Glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-4 h-36 w-56 -translate-x-1/2 rounded-full opacity-35 blur-3xl"
            style={{
              background:
                "radial-gradient(circle, rgba(245,158,11,0.55) 0%, rgba(234,88,12,0.18) 55%, transparent 75%)",
            }}
          />

          <div className="relative mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-400/45 bg-amber-500/15 text-amber-300 shadow-[0_0_24px_rgba(245,158,11,0.22)]">
            <Flame className="h-7 w-7" />
          </div>

          <div className="relative space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-500/12 px-3 py-0.5 font-mono text-[10px] font-extrabold uppercase tracking-widest text-amber-300">
              <Headphones className="h-3 w-3" />
              <span>Audio Lore — Api Unggun</span>
            </div>
            <h3 className="text-base sm:text-lg font-extrabold text-[var(--text-primary)]">
              Dengarkan Kisah Ringkasan &ldquo;{activeModule.title}&rdquo;
            </h3>
            <p className="mx-auto max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
              Istirahatkan matamu sejenak di dekat api unggun. Host &amp; Mentor akan
              membahas inti materi dengan analogi santai sementara suara Makima
              otomatis hening selama audio diputar.
            </p>
          </div>

          <div className="relative flex flex-wrap items-center justify-center gap-2 text-[11px] font-mono font-bold">
            <span className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)]/80 px-2.5 py-1 text-[var(--text-secondary)]">
              <Clock className="h-3.5 w-3.5 text-[#38BDF8]" />
              <span>~3–5 mnt</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-500/12 px-2.5 py-1 text-emerald-300">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Bonus +15 XP · +8 Bond</span>
            </span>
          </div>

          <div className="relative pt-1">
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerateScript()}
              className="game-btn-primary inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-extrabold disabled:opacity-50"
            >
              {generating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Flame className="h-4 w-4" />
              )}
              <span>
                {generating ? "Menyalakan Api Unggun..." : "Buat Kisah Ringkasan"}
              </span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {script.segments.map((seg, sIdx) => {
            const segmentLines = flatLines.filter((f) => f.segmentIndex === sIdx);
            return (
              <article
                key={seg.id}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    {seg.title}
                  </h3>
                  <button
                    type="button"
                    onClick={() => handleJumpSegment(sIdx)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-2 py-1 font-mono text-[10px] font-bold text-[var(--highlight)] hover:border-[var(--highlight)]"
                  >
                    <Play className="h-3 w-3" />
                    <span>Putar Segmen</span>
                  </button>
                </div>

                {/* Key Takeaways for Segment */}
                {seg.summaryPoints.length > 0 && (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] px-3.5 py-2.5">
                    <div className="font-mono text-[10px] font-bold uppercase text-[var(--highlight)]">
                      Poin Ringkas Segmen
                    </div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-[var(--text-secondary)]">
                      {seg.summaryPoints.map((pt, pIdx) => (
                        <li key={pIdx}>{pt}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Dialogue Transcript Lines */}
                <div className="space-y-2">
                  {segmentLines.map((item) => {
                    const isActive = item.flatIndex === activeLineIdx;
                    const isHost = item.line.speaker === "Host";
                    return (
                      <button
                        key={item.line.id}
                        ref={(el) => {
                          lineRefs.current[item.flatIndex] = el;
                        }}
                        type="button"
                        onClick={() => {
                          setActiveLineIdx(item.flatIndex);
                          if (ttsSupported) speakFromIndex(item.flatIndex);
                        }}
                        className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-all ${
                          isActive
                            ? "border-[var(--highlight)] bg-[var(--accent-soft)] shadow-sm"
                            : "border-[var(--border-subtle)] bg-[var(--surface-bg)] hover:border-[var(--border-strong)]"
                        }`}
                      >
                        <span
                          className={`mt-0.5 shrink-0 rounded-md px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase ${
                            isHost
                              ? "bg-[#2563eb]/20 text-[var(--highlight)]"
                              : "bg-[#22c55e]/20 text-[#22c55e]"
                          }`}
                        >
                          {item.line.speaker}
                        </span>
                        <span className="flex-1 text-xs sm:text-sm leading-relaxed text-[var(--text-primary)]">
                          {item.line.text}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
