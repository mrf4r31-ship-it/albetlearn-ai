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
  Headphones,
  Loader2,
  MessageCircle,
  Mic,
  MicOff,
  Pause,
  PhoneOff,
  Play,
  Radio,
  RotateCcw,
  Save,
  Send,
  SkipBack,
  SkipForward,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  db,
  type ConceptNode,
  type PodcastDialogueLine,
  type PodcastScript,
  type StudyModule,
  type WorkspaceTabId,
} from "@/lib/db/dexie";
import { recordBatchLearningOutcomes } from "@/lib/cognitive/learningEngine";
import { NextStepBar } from "@/components/common/NextStepBar";
import { playCorrect, playTick } from "@/lib/audio/soundEngine";
import {
  prefetchCompanionVoiceLine,
  useCompanionStore,
} from "@/store/useCompanionStore";
import { useSettingsStore } from "@/store/useSettingsStore";
import {
  FALLBACK_MANIFEST,
  loadMakimaManifest,
  type MakimaManifest,
  type VisualPoseId,
} from "@/lib/companion/manifest";
import { MakimaLiveCanvas } from "@/components/companion/MakimaLiveCanvas";
import {
  normalizeCompanionEmotion,
  normalizeGazeHint,
  normalizeSpeechTone,
  normalizeVisualPoseId,
  type GestureType,
  type SpeechTone,
} from "@/lib/companion/makimaPersona";
import { stripControlDirectivesFromReply } from "@/lib/companion/integrityGuard";
import { useVoiceCallMic } from "@/lib/companion/useVoiceCallMic";

interface PodcastModeProps {
  activeModule: StudyModule;
  onSwitchMode?: (mode: WorkspaceTabId) => void;
  onStartBossFight?: () => void;
  onDataUpdated: () => Promise<void>;
}

interface FlatLineItem {
  flatIndex: number;
  segmentIndex: number;
  segmentTitle: string;
  line: PodcastDialogueLine;
}

type PodcastStudioTab = "live_talkshow" | "auto_podcast";

interface StudioBanterTurn {
  id: string;
  role: "user" | "host";
  text: string;
  topicTitle?: string;
}

const SPEED_OPTIONS = [0.8, 1.0, 1.25, 1.5] as const;

function formatTimerClock(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function parseHostMetaAndClean(raw: string): {
  reply: string;
  visualPose: VisualPoseId;
  speechTone: SpeechTone;
  gesture: GestureType;
  emotion: ReturnType<typeof normalizeCompanionEmotion>;
  gazeHint: ReturnType<typeof normalizeGazeHint>;
} {
  const trimmed = raw.trim();
  const metaMatch = trimmed.match(/^\[META:([^\]]+)\]\s*/i);
  let body = trimmed;
  let visualPose: VisualPoseId = "smile";
  let speechTone: SpeechTone = "affectionate";
  let gesture: GestureType = "head_tilt";
  let emotion = normalizeCompanionEmotion("happy");
  let gazeHint = normalizeGazeHint("center");

  if (metaMatch) {
    body = trimmed.slice(metaMatch[0].length).trim();
    const parts = metaMatch[1].split("|").map((p) => p.trim().toLowerCase());
    if (parts[1]) gesture = parts[1] as GestureType;
    if (parts[2]) emotion = normalizeCompanionEmotion(parts[2]);
    if (parts[3]) speechTone = normalizeSpeechTone(parts[3]);
    if (parts[4]) visualPose = normalizeVisualPoseId(parts[4]);
    else if (parts[0]) visualPose = normalizeVisualPoseId(parts[0]);
    if (parts[5]) gazeHint = normalizeGazeHint(parts[5]);
  }

  const reply = stripControlDirectivesFromReply(body)
    .replace(/\*[^*]+\*/g, "")
    .replace(/\s+/g, " ")
    .trim();

  return { reply, visualPose, speechTone, gesture, emotion, gazeHint };
}

function extractStreamPreviewText(rawSoFar: string): string {
  const withoutCompleteMeta = rawSoFar.replace(/^\[META:[^\]]*\]\s*/i, "");
  if (/^\[META:/i.test(withoutCompleteMeta) && !withoutCompleteMeta.includes("]")) {
    return "";
  }
  return stripControlDirectivesFromReply(withoutCompleteMeta)
    .replace(/\*[^*]+\*/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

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

function pickCoHostVoice(
  langPrefix: string,
  mentorVoiceUri?: string
): SpeechSynthesisVoice | null {
  const ranked = getRankedVoices(langPrefix);
  if (ranked.length === 0) return null;
  return (
    (mentorVoiceUri ? ranked.find((v) => v.voiceURI === mentorVoiceUri) : null) ??
    ranked.find((v) => !v.name.toLowerCase().includes("gadis")) ??
    ranked[0] ??
    null
  );
}

export function PodcastMode({
  activeModule,
  onSwitchMode,
  onStartBossFight,
  onDataUpdated,
}: PodcastModeProps) {
  const { extraction, session, appearance } = useSettingsStore();
  const awardXp = useSettingsStore((s) => s.awardXp);
  const [episodeCompleted, setEpisodeCompleted] = useState(false);

  // Companion live state for Host Makima stage (shared across both Podcast modes)
  const companionEmotion = useCompanionStore((s) => s.emotion);
  const companionGesture = useCompanionStore((s) => s.gesture);
  const companionSpeechTone = useCompanionStore((s) => s.speechTone);
  const companionGazeHint = useCompanionStore((s) => s.gazeHint);
  const companionVisualPose = useCompanionStore((s) => s.visualPoseOverride);
  const companionIsSpeaking = useCompanionStore((s) => s.isSpeaking);
  const companionIsAudioPlaying = useCompanionStore((s) => s.isAudioPlaying);
  const companionVoiceSource = useCompanionStore((s) => s.voiceSource);
  const companionVoiceCallActive = useCompanionStore((s) => s.voiceCallActive);
  const companionRenderQuality = useCompanionStore((s) => s.renderQuality);
  const companionMotionIntensity = useCompanionStore((s) => s.motionIntensity);
  const companionNaturalness = useCompanionStore((s) => s.naturalness);
  const companionHairSpring = useCompanionStore((s) => s.hairSpringStrength);
  const companionDepthStrength = useCompanionStore((s) => s.depthStrength);
  const companionEyeRim = useCompanionStore((s) => s.eyeRimIntensity);
  const companionLipMorphMs = useCompanionStore((s) => s.lipMorphMs);
  const companionSpeechAura = useCompanionStore((s) => s.speechAuraEnabled);
  const companionMotionMask = useCompanionStore((s) => s.motionMaskEnabled);
  const companionDefringe = useCompanionStore((s) => s.defringeRimEnabled);
  const companionSoftBottom = useCompanionStore((s) => s.softBottomFadeEnabled);
  const companionAutoBlink = useCompanionStore((s) => s.autoBlinkLipSyncEnabled);
  const companionKineticGesture = useCompanionStore((s) => s.activeKineticGesture);
  const companionToggleMute = useCompanionStore((s) => s.toggleMute);
  const companionPersonaTone = useCompanionStore((s) => s.personaTone);
  const companionBondXp = useCompanionStore((s) => s.bondXp);

  const ttsSupported = useSyncExternalStore(
    () => () => {},
    () => typeof window !== "undefined" && "speechSynthesis" in window,
    () => false
  );

  // 2 Podcast AI Types:
  // 1. `live_talkshow`: Podcast Interaktif (ngobrol langsung 2 arah real-time bersama user)
  // 2. `auto_podcast`: Podcast Otomatis (episode siap dengar dipandu Host Makima & Co-Host)
  const [studioTab, setStudioTab] = useState<PodcastStudioTab>("live_talkshow");
  const [manifest, setManifest] = useState<MakimaManifest>(FALLBACK_MANIFEST);
  const [viewportWidth, setViewportWidth] = useState(1280);

  // Mode 1 — Real-Time Interactive Podcast state
  const [liveSessionActive, setLiveSessionActive] = useState(false);
  const [liveSeconds, setLiveSeconds] = useState(0);
  const [activeTopicIdx, setActiveTopicIdx] = useState(0);
  const [coveredTopicIds, setCoveredTopicIds] = useState<string[]>([]);
  const [hostSubtitle, setHostSubtitle] = useState<string>(
    `Halo! Aku Makima, host podcast pribadimu untuk "${activeModule.title}". Klik Mulai Siaran Live buat ngobrol langsung, atau pilih Podcast Otomatis kalau mau santai mendengarkan!`
  );
  const [studioTurns, setStudioTurns] = useState<StudioBanterTurn[]>([]);
  const [streamingHostText, setStreamingHostText] = useState("");
  const [studioInput, setStudioInput] = useState("");
  const [studioAsking, setStudioAsking] = useState(false);
  const [savedSummaryNotice, setSavedSummaryNotice] = useState<string | null>(null);

  // Mode 2 — Auto Ready-to-Listen Podcast state
  const [nodes, setNodes] = useState<ConceptNode[]>([]);
  const [autoScript, setAutoScript] = useState<PodcastScript | null>(null);
  const [loadedModuleId, setLoadedModuleId] = useState<string | null>(null);
  const [generatingAuto, setGeneratingAuto] = useState(false);
  const [autoErrorMsg, setAutoErrorMsg] = useState<string | null>(null);
  const [autoSaveNotice, setAutoSaveNotice] = useState<string | null>(null);

  const [isAutoPlaying, setIsAutoPlaying] = useState(false);
  const [isAutoPaused, setIsAutoPaused] = useState(false);
  const [rate, setRate] = useState<number>(1.0);
  const [activeLineIdx, setActiveLineIdx] = useState<number>(0);
  const [autoSubtitle, setAutoSubtitle] = useState<string>(
    `Siap memutar episode otomatis "${activeModule.title}" bareng Host Makima & Co-Host.`
  );
  const [availableVoices, setAvailableVoices] = useState<
    { uri: string; name: string }[]
  >([]);
  const [coHostVoiceUri, setCoHostVoiceUri] = useState("");

  const playbackTokenRef = useRef(0);
  const rateRef = useRef(rate);
  const hostDragVelocityRef = useRef({ x: 0, y: 0 });
  const savedCompanionRateRef = useRef<number | null>(null);
  const askAbortRef = useRef<AbortController | null>(null);
  const autoGenAbortRef = useRef<AbortController | null>(null);
  const activeModuleIdRef = useRef(activeModule.id);
  const autoEpisodeAwardedRef = useRef(false);
  const autoGenAttemptedModuleRef = useRef<string | null>(null);
  const studioTurnsRef = useRef<StudioBanterTurn[]>(studioTurns);
  const lineRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const studioEndRef = useRef<HTMLDivElement | null>(null);
  const isAutoPlayingRef = useRef(false);

  useEffect(() => {
    activeModuleIdRef.current = activeModule.id;
  }, [activeModule.id]);

  useEffect(() => {
    rateRef.current = rate;
  }, [rate]);

  useEffect(() => {
    studioTurnsRef.current = studioTurns;
  }, [studioTurns]);

  useEffect(() => {
    isAutoPlayingRef.current = isAutoPlaying;
  }, [isAutoPlaying]);

  useEffect(() => {
    let active = true;
    void loadMakimaManifest().then((loaded) => {
      if (active) setManifest(loaded);
    });
    const syncW = () => setViewportWidth(window.innerWidth);
    syncW();
    window.addEventListener("resize", syncW);
    return () => {
      active = false;
      window.removeEventListener("resize", syncW);
    };
  }, []);

  // On-Air live timer
  useEffect(() => {
    if (!liveSessionActive) return;
    const id = window.setInterval(() => {
      setLiveSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [liveSessionActive]);

  useEffect(() => {
    if (studioTurns.length > 0 || streamingHostText) {
      studioEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [studioTurns, streamingHostText]);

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

  const autoScriptId = `${activeModule.id}__podcast_auto`;
  const loading = loadedModuleId !== activeModule.id;

  const stopAutoPlayback = useCallback(() => {
    playbackTokenRef.current += 1;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    useCompanionStore.getState().stopVoice();
    isAutoPlayingRef.current = false;
    setIsAutoPlaying(false);
    setIsAutoPaused(false);
    useCompanionStore.getState().setPodcastPlaying(false);
  }, []);

  // Grounded module nodes payload for anti-hallucination across all live podcast turns
  const groundedModuleNodes = useMemo(
    () =>
      nodes.slice(0, 12).map((n) => ({
        title: n.title,
        summary: (n.microLesson || n.summary || n.title).slice(0, 320),
        masteryPct: Math.round((n.masteryScore ?? 0) * 100),
        hasMisconception: Boolean(n.hasMisconception),
      })),
    [nodes]
  );

  const activeTopicNode: ConceptNode | null =
    nodes.length > 0 ? (nodes[activeTopicIdx] ?? nodes[0] ?? null) : null;

  // =========================================================================
  // MODE 1 ENGINE: REAL-TIME INTERACTIVE LIVE TALKSHOW (ANTI-HALLUCINATION)
  // =========================================================================
  const sendLivePodcastTurn = useCallback(
    async (
      userDisplayText: string | null,
      options: {
        isOpening?: boolean;
        topicOverrideIdx?: number;
        hiddenDirective?: string;
      } = {}
    ) => {
      if (studioAsking && !options.isOpening) return;

      const targetIdx =
        typeof options.topicOverrideIdx === "number"
          ? Math.max(0, Math.min(Math.max(0, nodes.length - 1), options.topicOverrideIdx))
          : activeTopicIdx;
      const targetNode = nodes[targetIdx] ?? nodes[0] ?? null;

      if (targetNode) {
        setActiveTopicIdx(targetIdx);
        setCoveredTopicIds((prev) =>
          prev.includes(targetNode.id) ? prev : [...prev, targetNode.id]
        );
      }

      if (!liveSessionActive) {
        setLiveSessionActive(true);
      }

      const compNow = useCompanionStore.getState();
      compNow.setPodcastPlaying(false);
      compNow.stopVoice();

      if (userDisplayText) {
        setStudioTurns((prev) => [
          ...prev.slice(-18),
          {
            id: `u-${Date.now()}`,
            role: "user",
            text: userDisplayText,
            topicTitle: targetNode?.title,
          },
        ]);
      }

      setStudioAsking(true);
      setStreamingHostText("");
      useCompanionStore.setState({
        emotion: "happy",
        gesture: "head_tilt",
        visualPoseOverride: "think",
        speechTone: "calm",
        gazeHint: "center",
      });

      const uncoveredList = nodes
        .filter((n) => n.id !== targetNode?.id && !coveredTopicIds.includes(n.id))
        .slice(0, 4)
        .map((n) => n.title)
        .join(", ");

      const topicMaterial = targetNode
        ? `TOPIK AKTIF (SUMBER FAKTA WAJIB): "${targetNode.title}"\n- Inti materi: ${(targetNode.microLesson || targetNode.summary || "").slice(0, 750)}${
            targetNode.workedExample
              ? `\n- Contoh/Kasus nyata di modul: ${targetNode.workedExample.slice(0, 460)}`
              : ""
          }`
        : `TOPIK AKTIF: "${activeModule.title}"\n- Ringkasan modul: ${(activeModule.summary || "").slice(0, 800)}`;

      const promptBody = options.isOpening
        ? `[PODCAST INTERAKTIF LIVE 2 ARAH — PEMBUKAAN] Kamu adalah Makima, Host Podcast profesional yang asik, santai, penyayang, pengertian, pintar bercanda & tidak kaku. Kamu baru membuka siaran PODCAST LIVE bersama pengguna sebagai Tamu/Co-Host membahas modul "${activeModule.title}".\n${topicMaterial}\nATURAN KETAT:\n- Gunakan HANYA fakta nyata dari topik aktif di atas (dilarang mengarang fakta/rumus di luar materi).\n- Sapa pengguna dengan hangat & santai, berikan 1 pengantar/analogi singkat tentang topik aktif agar langsung kebayang, lalu lempar 1 pertanyaan obrolan ringan ke pengguna agar mereka menjawab balik. (Maksimal 3 kalimat lisan natural, tanpa markdown/emoji/bullet).`
        : `[PODCAST INTERAKTIF LIVE 2 ARAH — NGOBROL REAL-TIME] Kamu adalah Makima, Host Podcast profesional yang asik, santai, penyayang, pengertian, pintar bercanda & tidak kaku. Kamu sedang siaran LIVE ngobrol dua arah bersama pengguna (Co-Host) tentang modul "${activeModule.title}".\n${topicMaterial}${
            uncoveredList ? `\nTopik lanjutan yang belum dibahas: ${uncoveredList}` : ""
          }\nATURAN KETAT ANTI-HALUSINASI & NYAMBUNG:\n1. WAJIB tanggapi ucapan terakhir pengguna secara langsung, nyambung, dan spesifik (jangan mengabaikan atau melenceng dari maksud pengguna).\n2. Semua penjelasan konsep WAJIB akurat sesuai materi modul di atas (dilarang mengarang istilah/angka/fakta fiktif; jika detail belum ada di catatan modul, katakan jujur secara santai).\n3. Perdalam pemahaman lewat 1 analogi sehari-hari atau poin sebab-akibat yang jernih, lalu tutup dengan 1 pertanyaan umpan santai agar obrolan terus mengalir 2 arah (2–4 kalimat lisan natural, tanpa markdown/emoji/bullet).\n${
            options.hiddenDirective ? `ARAHAN TAMBAHAN: ${options.hiddenDirective}\n` : ""
          }Pengguna (Co-Host) berkata: "${userDisplayText ?? ""}"`;

      const buildFallbackReply = (): string => {
        const topicName = targetNode?.title ?? activeModule.title;
        const lessonBit = (targetNode?.microLesson || activeModule.summary || "").slice(
          0,
          170
        );
        if (options.isOpening) {
          return `Halo, selamat datang di Podcast Live bareng aku, Makima! Santai aja bahunya ya, hari ini kita ngobrol asik buat memahami "${topicName}". Sebelum kita kupas lebih dalam, menurutmu sendiri apa inti pertama yang terlintas soal "${topicName}"?`;
        }
        const q = userDisplayText ?? "";
        if (/analogi|kocak|lucu/i.test(q)) {
          return `Siap! Bayangin "${topicName}" itu seperti resep masakan andalan: kalau kamu sudah paham peran tiap bahan dasarnya, mau soalnya dibolak-balik gimana pun kamu tetap tahu hasilnya. Gimana, analogi ini bikin konsepnya lebih kebayang nggak?`;
        }
        if (/canda|bercanda|tegang|bosan/i.test(q)) {
          return `Hmph, ketahuan deh mulai serius banget mukanya! Tarik napas dulu, kan ada aku yang nemenin siaran biar belajar nggak kerasa tegang. Nah sekarang udah rileks dikit, mau lanjut bedah "${topicName}" atau tebak-tebakan santai?`;
        }
        if (/uji|tes|pertanyaan|kuis/i.test(q)) {
          return `Oke, giliran aku lempar tantangan santai buat Co-Host favoritku! Coba jelaskan pakai bahasamu sendiri, apa inti paling penting dari "${topicName}"? Santai aja, nggak usah takut salah.`;
        }
        return `Nah, poin bagus banget! Di "${topicName}", intinya begini: ${lessonBit}. Menurutmu bagian mana yang paling gampang ketuker dan pengin kita bedah bareng sekarang?`;
      };

      let ctrl: AbortController | null = null;
      try {
        askAbortRef.current?.abort();
        ctrl = new AbortController();
        askAbortRef.current = ctrl;

        const res = await fetch("/api/ai/companion/stream", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: ctrl.signal,
          body: JSON.stringify({
            message: promptBody.slice(0, 3400),
            voiceCall: true,
            personaTone: companionPersonaTone,
            context: {
              moduleTitle: activeModule.title.slice(0, 200),
              moduleSummary: (activeModule.summary || "").slice(0, 2000),
              moduleNodes: groundedModuleNodes.slice(0, 16),
              activeMode: "podcast_live_talkshow",
              currentNodeTitle: (targetNode?.title ?? activeModule.title).slice(0, 200),
              bondLevel: Math.max(1, Math.floor(companionBondXp / 60) + 1),
            },
            history: studioTurnsRef.current.slice(-10).map((t) => ({
              role: t.role === "user" ? "user" : "assistant",
              content: t.text.slice(0, 1200),
            })),
          }),
        });

        let rawText = "";
        if (res.ok && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value) {
              rawText += decoder.decode(value, { stream: true });
              const livePreview = extractStreamPreviewText(rawText);
              if (livePreview) {
                setStreamingHostText(livePreview);
                setHostSubtitle(livePreview);
              }
            }
          }
          rawText += decoder.decode();
        } else if (res.ok) {
          rawText = await res.text();
        }

        if (ctrl.signal.aborted) return;

        const parsed = parseHostMetaAndClean(rawText);
        const finalReply =
          parsed.reply && parsed.reply.length >= 6
            ? parsed.reply
            : buildFallbackReply();

        setStreamingHostText("");
        setHostSubtitle(finalReply);
        setStudioTurns((prev) => [
          ...prev.slice(-19),
          {
            id: `h-${Date.now()}`,
            role: "host",
            text: finalReply,
            topicTitle: targetNode?.title,
          },
        ]);

        const comp = useCompanionStore.getState();
        comp.setPodcastPlaying(false);
        useCompanionStore.setState({
          emotion: parsed.emotion,
          gesture: parsed.gesture,
          visualPoseOverride: parsed.visualPose,
          speechTone: parsed.speechTone,
          gazeHint: parsed.gazeHint,
        });

        if (!options.isOpening) {
          awardXp(5, "Obrolan Live Podcast Makima");
          comp.awardBondXp(3, "podcast");
          useSettingsStore.getState().recordQuestProgress("session");
        }

        if (comp.enabled && comp.voiceSource !== "mute") {
          await comp.speakText(finalReply, parsed.speechTone, {
            priority: "critical",
            category: "podcast_live_qa",
            suppressPendingDrain: true,
          });
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        const fbReply = buildFallbackReply();
        setStreamingHostText("");
        setHostSubtitle(fbReply);
        setStudioTurns((prev) => [
          ...prev.slice(-19),
          {
            id: `h-${Date.now()}`,
            role: "host",
            text: fbReply,
            topicTitle: targetNode?.title,
          },
        ]);
        const comp = useCompanionStore.getState();
        comp.setPodcastPlaying(false);
        useCompanionStore.setState({
          emotion: "happy",
          gesture: "soft_nod",
          visualPoseOverride: "smile",
          speechTone: "affectionate",
          gazeHint: "center",
        });
        if (comp.enabled && comp.voiceSource !== "mute") {
          await comp.speakText(fbReply, "affectionate", {
            priority: "critical",
            category: "podcast_live_qa",
            suppressPendingDrain: true,
          });
        }
      } finally {
        if (!ctrl || askAbortRef.current === ctrl) {
          setStudioAsking(false);
        }
      }
    },
    [
      activeModule.summary,
      activeModule.title,
      activeTopicIdx,
      awardXp,
      companionBondXp,
      companionPersonaTone,
      coveredTopicIds,
      groundedModuleNodes,
      liveSessionActive,
      nodes,
      studioAsking,
    ]
  );

  const podcastVoiceContext = useMemo(
    () => ({
      moduleTitle: activeModule.title,
      moduleSummary: activeModule.summary,
      moduleNodes: groundedModuleNodes,
      activeMode: "podcast_live_talkshow",
      currentNodeTitle: activeTopicNode?.title ?? activeModule.title,
      personaTone: companionPersonaTone,
    }),
    [
      activeModule.summary,
      activeModule.title,
      activeTopicNode?.title,
      companionPersonaTone,
      groundedModuleNodes,
    ]
  );

  const handleVoiceTranscript = useCallback(
    async (spokenText: string) => {
      await sendLivePodcastTurn(spokenText);
    },
    [sendLivePodcastTurn]
  );

  const handleStartOpeningOnCall = useCallback(() => {
    void sendLivePodcastTurn(null, { isOpening: true, topicOverrideIdx: activeTopicIdx });
  }, [activeTopicIdx, sendLivePodcastTurn]);

  const {
    isListening,
    isTranscribing,
    isEchoGuarding,
    liveTranscript,
    micLevel,
    callError,
    startVoiceCall,
    stopVoiceCall,
    toggleMic,
    commitNow,
    bargeIn,
    clearCallError,
  } = useVoiceCallMic({
    ownerId: "podcast-live-studio",
    isOwnerActive: studioTab === "live_talkshow",
    contextPayload: podcastVoiceContext,
    greetingText: `Halo, selamat datang di studio live bareng Makima untuk "${activeModule.title}".`,
    externalBusy: studioAsking,
    onTranscript: handleVoiceTranscript,
    onStartCall: handleStartOpeningOnCall,
  });

  const handlePodcastBargeIn = useCallback(() => {
    askAbortRef.current?.abort();
    setStudioAsking(false);
    setStreamingHostText("");
    bargeIn();
  }, [bargeIn]);

  const handleStartOrEndLiveShow = useCallback(() => {
    playTick();
    if (liveSessionActive) {
      askAbortRef.current?.abort();
      stopVoiceCall();
      useCompanionStore.getState().stopVoice();
      setLiveSessionActive(false);
      setStudioAsking(false);
      setStreamingHostText("");
      setHostSubtitle(
        `Siaran live selesai (${formatTimerClock(liveSeconds)}). Keren banget ngobrol bareng kamu hari ini! Kapan pun mau on-air lagi, tinggal klik Mulai Siaran Live.`
      );
      if (studioTurnsRef.current.length >= 2) {
        playCorrect(1);
        awardXp(15, "Selesai Siaran Podcast Live");
        useCompanionStore.getState().awardBondXp(8, "podcast");
      }
      return;
    }

    stopAutoPlayback();
    clearCallError();
    setLiveSeconds(0);
    setLiveSessionActive(true);
    const micStarted = startVoiceCall();
    if (!micStarted) {
      void sendLivePodcastTurn(null, { isOpening: true, topicOverrideIdx: activeTopicIdx });
    }
  }, [
    activeTopicIdx,
    awardXp,
    clearCallError,
    liveSeconds,
    liveSessionActive,
    sendLivePodcastTurn,
    startVoiceCall,
    stopAutoPlayback,
    stopVoiceCall,
  ]);

  // =========================================================================
  // MODE 2 ENGINE: PODCAST OTOMATIS SIAP DENGAR (HOST MAKIMA + CO-HOST)
  // =========================================================================
  const generateAutoPodcast = useCallback(
    async (modNodes: ConceptNode[], autoPlayAfter = false) => {
      if (generatingAuto) return null;
      const reqModuleId = activeModule.id;
      stopAutoPlayback();
      autoGenAbortRef.current?.abort();
      const ctrl = new AbortController();
      autoGenAbortRef.current = ctrl;
      setGeneratingAuto(true);
      setAutoErrorMsg(null);
      setAutoSaveNotice(null);

      try {
        const sampledNodes =
          modNodes.length <= 12
            ? modNodes
            : [...modNodes]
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
          signal: ctrl.signal,
          body: JSON.stringify({
            moduleTitle: activeModule.title.slice(0, 200),
            moduleSummary: (activeModule.summary || "").slice(0, 3800),
            nodes: targetNodes,
            language: extraction.language,
            style: "makima_host",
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

        if (ctrl.signal.aborted || activeModuleIdRef.current !== reqModuleId) {
          return null;
        }

        if (!res.ok || !data.podcast) {
          throw new Error(data.error || "Episode Podcast Otomatis gagal disusun.");
        }

        const now = Date.now();
        const built: PodcastScript = {
          id: autoScriptId,
          moduleId: reqModuleId,
          title: data.podcast.title,
          estimatedMinutes: data.podcast.estimatedMinutes,
          segments: data.podcast.segments,
          engineLabel: data.meta?.engineLabel,
          createdAt: autoScript?.createdAt ?? now,
          updatedAt: now,
        };

        // Auto-save to Dexie so it is immediately ready next time!
        await db.podcastScripts.put(built);
        if (ctrl.signal.aborted || activeModuleIdRef.current !== reqModuleId) {
          return null;
        }
        autoEpisodeAwardedRef.current = false;
        setAutoScript(built);
        setActiveLineIdx(0);
        setAutoSubtitle(
          built.segments[0]?.lines[0]?.text ??
            `Episode "${built.title}" siap didengarkan!`
        );
        if (!autoPlayAfter) {
          void onDataUpdated();
        }
        return built;
      } catch (err) {
        if (
          (err instanceof DOMException && err.name === "AbortError") ||
          activeModuleIdRef.current !== reqModuleId
        ) {
          return null;
        }
        setAutoErrorMsg(
          err instanceof Error
            ? err.message
            : "Episode Podcast Otomatis belum berhasil dibuat."
        );
        return null;
      } finally {
        if (autoGenAbortRef.current === ctrl) {
          setGeneratingAuto(false);
        }
      }
    },
    [
      activeModule.id,
      activeModule.summary,
      activeModule.title,
      autoScript,
      autoScriptId,
      extraction.language,
      generatingAuto,
      onDataUpdated,
      stopAutoPlayback,
    ]
  );

  // Clean up everything on unmount
  useEffect(() => {
    savedCompanionRateRef.current = useCompanionStore.getState().voiceRate;
    return () => {
      playbackTokenRef.current += 1;
      askAbortRef.current?.abort();
      autoGenAbortRef.current?.abort();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      const comp = useCompanionStore.getState();
      comp.setVoiceCallActive(false);
      comp.stopVoice();
      comp.setPodcastPlaying(false);
      if (savedCompanionRateRef.current !== null) {
        comp.setVoiceRate(savedCompanionRateRef.current);
      }
      isAutoPlayingRef.current = false;
    };
  }, []);

  // Load module nodes & ready-to-listen auto episode when module changes
  useEffect(() => {
    let active = true;
    playbackTokenRef.current += 1;
    askAbortRef.current?.abort();
    autoGenAbortRef.current?.abort();
    stopVoiceCall();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    const comp = useCompanionStore.getState();
    comp.setVoiceCallActive(false);
    comp.stopVoice();
    comp.setPodcastPlaying(false);
    isAutoPlayingRef.current = false;
    autoGenAttemptedModuleRef.current = null;
    autoEpisodeAwardedRef.current = false;

    Promise.all([
      db.nodes.where("moduleId").equals(activeModule.id).toArray(),
      db.podcastScripts.get(autoScriptId),
    ])
      .then(([modNodes, savedAuto]) => {
        if (!active) return;
        setIsAutoPlaying(false);
        setIsAutoPaused(false);
        setGeneratingAuto(false);
        setAutoErrorMsg(null);
        setAutoSaveNotice(null);
        setSavedSummaryNotice(null);
        setStudioInput("");
        setLiveSessionActive(false);
        setLiveSeconds(0);
        setStudioAsking(false);
        setStreamingHostText("");
        setStudioTurns([]);
        setActiveTopicIdx(0);
        setCoveredTopicIds([]);
        setNodes(modNodes);
        setAutoScript(savedAuto ?? null);
        setActiveLineIdx(0);
        setHostSubtitle(
          `Halo! Aku Makima, host podcast pribadimu untuk "${activeModule.title}". Klik Mulai Siaran Live buat ngobrol langsung, atau pilih Podcast Otomatis kalau mau santai mendengarkan!`
        );
        setAutoSubtitle(
          savedAuto?.segments[0]?.lines[0]?.text ??
            `Episode otomatis "${activeModule.title}" siap disusun & didengarkan.`
        );
        setLoadedModuleId(activeModule.id);
      })
      .catch(() => {
        if (active) setLoadedModuleId(activeModule.id);
      });
    return () => {
      active = false;
    };
  }, [activeModule.id, activeModule.title, autoScriptId, stopVoiceCall]);

  // Auto-prepare the Ready-to-Listen Podcast episode the moment user switches to `auto_podcast` tab!
  useEffect(() => {
    if (
      studioTab !== "auto_podcast" ||
      loading ||
      autoScript ||
      generatingAuto ||
      autoGenAttemptedModuleRef.current === activeModule.id
    ) {
      return;
    }
    autoGenAttemptedModuleRef.current = activeModule.id;
    void generateAutoPodcast(nodes, false);
  }, [
    activeModule.id,
    autoScript,
    generateAutoPodcast,
    generatingAuto,
    loading,
    nodes,
    studioTab,
  ]);

  const flatLines: FlatLineItem[] = useMemo(() => {
    if (!autoScript) return [];
    const list: FlatLineItem[] = [];
    autoScript.segments.forEach((seg, sIdx) => {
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
  }, [autoScript]);

  const activeSegmentIndex = flatLines[activeLineIdx]?.segmentIndex ?? 0;

  const speakAutoFromIndex = useCallback(
    (startIndex: number) => {
      if (flatLines.length === 0) return;
      if (startIndex < 0 || startIndex >= flatLines.length) {
        stopAutoPlayback();
        return;
      }

      const token = playbackTokenRef.current + 1;
      playbackTokenRef.current = token;
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      const compStart = useCompanionStore.getState();
      compStart.stopVoice();
      compStart.setPodcastPlaying(false);
      compStart.setVoiceRate(Math.min(1.35, Math.max(0.75, rateRef.current)));

      const langCode =
        extraction.language === "en"
          ? "en-US"
          : session.feynmanVoiceLang || "id-ID";
      const coHostVoice = pickCoHostVoice(
        langCode.slice(0, 2),
        coHostVoiceUri || undefined
      );

      const speakStep = (idx: number) => {
        if (playbackTokenRef.current !== token) return;
        if (idx >= flatLines.length) {
          setIsAutoPlaying(false);
          setIsAutoPaused(false);
          setActiveLineIdx(0);
          isAutoPlayingRef.current = false;
          useCompanionStore.getState().setPodcastPlaying(false);
          playCorrect(2);
          if (!autoEpisodeAwardedRef.current) {
            autoEpisodeAwardedRef.current = true;
            setEpisodeCompleted(true);
            awardXp(15, "Selesai Mendengar Podcast Otomatis");
            useCompanionStore.getState().awardBondXp(10, "podcast");
            // Log genuine podcast study telemetry & gentle exposure lift so Analytics, Streak & Pos stay in sync
            void recordBatchLearningOutcomes({
              moduleId: activeModule.id,
              mode: "graph",
              outcomes: nodes.slice(0, 8).map((n) => ({
                nodeId: n.id,
                isCorrect: true,
                exposureBoost: { delta: 0.06, maxCap: 0.45 },
              })),
              overallPassed: true,
              durationMs: Math.max(60_000, flatLines.length * 6_000),
              notes: `Podcast Otomatis selesai (${flatLines.length} dialog)`,
              questType: "session",
            })
              .then(() => onDataUpdated())
              .catch(() => {});
          }
          setAutoSubtitle(
            "Episode selesai! Gimana, makin kebayang kan? Kalau mau ngobrol langsung atau tanya bagian tertentu, klik tab Podcast Interaktif ya!"
          );
          useCompanionStore.setState({
            emotion: "proud",
            gesture: "praise",
            visualPoseOverride: "praise_clap",
            speechTone: "proud",
            gazeHint: "center",
          });
          return;
        }

        const item = flatLines[idx];
        setActiveLineIdx(idx);
        setIsAutoPlaying(true);
        setIsAutoPaused(false);
        isAutoPlayingRef.current = true;

        lineRefs.current[idx]?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });

        const comp = useCompanionStore.getState();
        const isMutedNow = comp.voiceSource === "mute";

        // Host = Makima (live voice + synced lip-sync & gestures!)
        if (item.line.speaker === "Host") {
          comp.setPodcastPlaying(false);
          setAutoSubtitle(item.line.text);
          const hostPoses: VisualPoseId[] = [
            "smile",
            "encourage",
            "tease",
            "cute_cheek",
            "idle_lip",
          ];
          const hostTones: SpeechTone[] = [
            "affectionate",
            "calm",
            "teasing",
            "proud",
          ];
          const chosenPose = hostPoses[idx % hostPoses.length] ?? "smile";
          const chosenTone = hostTones[idx % hostTones.length] ?? "affectionate";
          useCompanionStore.setState({
            emotion: chosenTone === "teasing" ? "tease" : "happy",
            gesture: idx % 2 === 0 ? "head_tilt" : "lean_in",
            visualPoseOverride: chosenPose,
            speechTone: chosenTone,
            gazeHint: idx % 3 === 0 ? "center" : "slightly_up",
          });

          if (isMutedNow || !comp.enabled) {
            const silentMs = Math.max(
              2600,
              Math.min(
                6500,
                Math.round((item.line.text.length * 42) / Math.max(0.8, rateRef.current))
              )
            );
            window.setTimeout(() => {
              if (playbackTokenRef.current === token) speakStep(idx + 1);
            }, silentMs);
            return;
          }

          // Lookahead prefetch: while Host Makima speaks line `idx`, pre-synthesize & decode
          // the next upcoming Host Makima line so transitions have near-0ms silence!
          for (let look = idx + 1; look <= Math.min(idx + 3, flatLines.length - 1); look++) {
            const upcoming = flatLines[look];
            if (upcoming && upcoming.line.speaker === "Host") {
              const nextTone = hostTones[look % hostTones.length] ?? "affectionate";
              prefetchCompanionVoiceLine(upcoming.line.text, nextTone, {
                priority: 6,
                category: "podcast_auto_host",
              });
              break;
            }
          }

          void comp
            .speakText(item.line.text, chosenTone, {
              priority: "critical",
              category: "podcast_auto_host",
              suppressPendingDrain: true,
            })
            .finally(() => {
              if (playbackTokenRef.current !== token) return;
              window.setTimeout(() => {
                if (playbackTokenRef.current === token) speakStep(idx + 1);
              }, 90);
            });
          return;
        }

        // Co-Host line (attentive Makima + contrasting voice or silent timer)
        // Prefetch the next Host Makima reply while Co-Host is speaking for instant zero-gap cue!
        for (let look = idx + 1; look <= Math.min(idx + 2, flatLines.length - 1); look++) {
          const upcoming = flatLines[look];
          if (upcoming && upcoming.line.speaker === "Host") {
            const hostTonesLook: SpeechTone[] = [
              "affectionate",
              "calm",
              "teasing",
              "proud",
            ];
            prefetchCompanionVoiceLine(
              upcoming.line.text,
              hostTonesLook[look % hostTonesLook.length] ?? "affectionate",
              { priority: 6, category: "podcast_auto_host" }
            );
            break;
          }
        }
        comp.setPodcastPlaying(false);
        useCompanionStore.setState({
          emotion: "relaxed",
          gesture: "soft_nod",
          visualPoseOverride: "think",
          speechTone: "calm",
          gazeHint: "slightly_down",
        });
        setAutoSubtitle(`Co-Host: "${item.line.text}"`);

        if (!ttsSupported || isMutedNow) {
          const readMs = Math.max(
            2400,
            Math.min(
              6200,
              Math.round((item.line.text.length * 42) / Math.max(0.8, rateRef.current))
            )
          );
          window.setTimeout(() => {
            if (playbackTokenRef.current === token) speakStep(idx + 1);
          }, readMs);
          return;
        }

        const splitForWebSpeech = (raw: string): string[] => {
          const clean = raw.replace(/\s+/g, " ").trim();
          if (clean.length <= 145) return [clean];
          const sentences = clean.split(/(?<=[.!?…])\s+/);
          const out: string[] = [];
          let buf = "";
          for (const s of sentences) {
            if (!buf) buf = s;
            else if (buf.length + 1 + s.length <= 145) buf += " " + s;
            else {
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
          utter.pitch = 0.88;
          if (coHostVoice) utter.voice = coHostVoice;

          let settled = false;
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
            speakStep(idx + 1);
          };

          window.speechSynthesis.speak(utter);
        };

        speakSubChunk();
      };

      speakStep(startIndex);
    },
    [
      activeModule.id,
      awardXp,
      coHostVoiceUri,
      extraction.language,
      flatLines,
      nodes,
      onDataUpdated,
      session.feynmanVoiceLang,
      stopAutoPlayback,
      ttsSupported,
    ]
  );

  const handleAutoPlayPause = () => {
    if (flatLines.length === 0) return;
    playTick();
    if (isAutoPlaying && !isAutoPaused) {
      playbackTokenRef.current += 1;
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      useCompanionStore.getState().stopVoice();
      setIsAutoPaused(true);
      return;
    }
    if (isAutoPlaying && isAutoPaused) {
      setIsAutoPaused(false);
      speakAutoFromIndex(activeLineIdx);
      return;
    }
    const startIdx =
      activeLineIdx >= flatLines.length - 1 ? 0 : activeLineIdx;
    speakAutoFromIndex(startIdx);
  };

  const handleSpeedChange = (nextRate: number) => {
    playTick();
    setRate(nextRate);
    rateRef.current = nextRate;
    useCompanionStore
      .getState()
      .setVoiceRate(Math.min(1.35, Math.max(0.75, nextRate)));
    if (isAutoPlaying && !isAutoPaused) {
      speakAutoFromIndex(activeLineIdx);
    }
  };

  const handleJumpSegment = (segmentIdx: number) => {
    const firstLine = flatLines.find((f) => f.segmentIndex === segmentIdx);
    if (!firstLine) return;
    playTick();
    setActiveLineIdx(firstLine.flatIndex);
    speakAutoFromIndex(firstLine.flatIndex);
  };

  const handleSaveAutoScript = async () => {
    if (!autoScript) return;
    const record: PodcastScript = { ...autoScript, updatedAt: Date.now() };
    await db.podcastScripts.put(record);
    setAutoScript(record);
    setAutoSaveNotice("Episode Podcast Otomatis tersimpan!");
    window.setTimeout(() => setAutoSaveNotice(null), 2600);
    await onDataUpdated();
  };

  // Interactive helpers
  const handleSelectTopic = (idx: number) => {
    const picked = nodes[idx];
    if (!picked || studioAsking) return;
    playTick();
    void sendLivePodcastTurn(`Yuk kita bahas topik "${picked.title}" sekarang!`, {
      topicOverrideIdx: idx,
      hiddenDirective: `Bawa obrolan podcast secara mulus ke topik "${picked.title}", jelaskan intinya dengan santai & analogi menarik, lalu lempar 1 pertanyaan pancingan ke pengguna.`,
    });
  };

  const handleNextTopicCue = () => {
    if (nodes.length === 0 || studioAsking) return;
    const nextUncoveredIdx = nodes.findIndex(
      (n, idx) => idx !== activeTopicIdx && !coveredTopicIds.includes(n.id)
    );
    const nextIdx =
      nextUncoveredIdx >= 0 ? nextUncoveredIdx : (activeTopicIdx + 1) % nodes.length;
    handleSelectTopic(nextIdx);
  };

  const handleReplayStudioReply = useCallback((replyText: string) => {
    playTick();
    const comp = useCompanionStore.getState();
    comp.setPodcastPlaying(false);
    setHostSubtitle(replyText);
    if (comp.voiceSource === "mute") {
      comp.toggleMute();
    }
    void useCompanionStore.getState().speakText(replyText, "affectionate", {
      priority: "critical",
      category: "podcast_live_qa",
      suppressPendingDrain: true,
    });
  }, []);

  const handleSaveLiveNotes = async () => {
    if (studioTurns.length === 0) return;
    playTick();
    const now = Date.now();
    const summaryLines = studioTurns
      .slice(-8)
      .map((t) => `${t.role === "host" ? "Makima" : "Kamu"}: ${t.text}`)
      .join("\n");
    await db.quickCaptures.put({
      id: `${activeModule.id}__podcast_live_${now}`,
      moduleId: activeModule.id,
      text: `Ringkasan Podcast Live (${activeModule.title}):\n${summaryLines}`,
      tags: ["podcast-live", "makima"],
      createdAt: now,
      updatedAt: now,
    });
    awardXp(10, "Simpan Ringkasan Podcast Live");
    setSavedSummaryNotice("Poin obrolan tersimpan di tab Tempel!");
    window.setTimeout(() => setSavedSummaryNotice(null), 2800);
    await onDataUpdated();
  };

  const handleAskSegmentLive = (segmentTitle: string) => {
    playTick();
    stopAutoPlayback();
    setStudioTab("live_talkshow");
    void sendLivePodcastTurn(
      `Makima, tadi di bagian "${segmentTitle}" aku mau tanya lebih dalam dong biar makin paham!`
    );
  };

  const hostCanvasHeight = viewportWidth < 640 ? 224 : 276;
  const hostCanvasAspect =
    manifest.canvasSize.width / Math.max(1, manifest.canvasSize.height);
  const hostCanvasWidth = Math.round(hostCanvasHeight * hostCanvasAspect);
  const hostVisualPose: VisualPoseId = companionVisualPose ?? "smile";
  const hostIsMuted = companionVoiceSource === "mute";
  const makimaBusyTalking =
    companionIsAudioPlaying || companionIsSpeaking || studioAsking;

  if (loading) {
    return (
      <div className="bento-card p-8 text-center text-xs text-[var(--text-secondary)]">
        Memuat studio Podcast AI...
      </div>
    );
  }

  return (
    <section className="space-y-4">
      {/* Main Studio Card (Obsidian Bento 1-level surface) */}
      <div className="bento-card rpg-frame p-4 sm:p-5 space-y-4">
        {/* Studio Header + 2 Clear Podcast AI Types + 1 Primary CTA */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                liveSessionActive || (isAutoPlaying && !isAutoPaused)
                  ? "bg-rose-500/15 text-rose-400"
                  : "bg-[var(--status-warn-soft)] text-[var(--status-warn)]"
              }`}
            >
              {studioTab === "live_talkshow" ? (
                <Radio className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Headphones className="h-5 w-5" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-wider">
                <span
                  className={
                    liveSessionActive || (isAutoPlaying && !isAutoPaused)
                      ? "text-rose-400"
                      : "text-[var(--status-warn)]"
                  }
                >
                  {studioTab === "live_talkshow"
                    ? liveSessionActive
                      ? "ON AIR · Podcast Interaktif 2 Arah"
                      : "Podcast Interaktif · Ngobrol Real-Time"
                    : isAutoPlaying && !isAutoPaused
                      ? "ON AIR · Podcast Otomatis Makima"
                      : "Podcast Otomatis · Siap Didengar"}
                </span>
                {liveSessionActive && studioTab === "live_talkshow" && (
                  <span
                    data-testid="podcast-onair-timer"
                    className="rounded-md bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-rose-300"
                  >
                    {formatTimerClock(liveSeconds)}
                  </span>
                )}
                {autoScript && studioTab === "auto_podcast" && (
                  <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--highlight)]">
                    ~{autoScript.estimatedMinutes} mnt · {autoScript.segments.length} segmen
                  </span>
                )}
              </div>
              <h2 className="mt-0.5 truncate text-base font-bold text-[var(--text-primary)]">
                {studioTab === "live_talkshow"
                  ? `Podcast Interaktif · ${activeModule.title}`
                  : autoScript?.title ?? `Podcast Otomatis · ${activeModule.title}`}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                {studioTab === "live_talkshow"
                  ? "Ngobrol langsung 2 arah (suara & chat) bareng Host Makima — asik, santai, tidak kaku, fokus memahami materi."
                  : "Episode siap dengar dipandu Host Makima & Co-Host — tinggal tekan Putar untuk menguasai inti materi tanpa tegang."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 2 Podcast Types Switcher */}
            <div
              role="tablist"
              aria-label="Pilih Jenis Podcast AI"
              className="tab-tray inline-flex items-center"
            >
              <button
                type="button"
                role="tab"
                data-testid="podcast-tab-interactive"
                aria-selected={studioTab === "live_talkshow"}
                onClick={() => {
                  playTick();
                  stopAutoPlayback();
                  setStudioTab("live_talkshow");
                }}
                className="tab-item text-xs"
              >
                <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Interaktif Live</span>
              </button>
              <button
                type="button"
                role="tab"
                data-testid="podcast-tab-auto"
                aria-selected={studioTab === "auto_podcast"}
                onClick={() => {
                  playTick();
                  if (liveSessionActive) {
                    askAbortRef.current?.abort();
                    stopVoiceCall();
                    useCompanionStore.getState().stopVoice();
                    setLiveSessionActive(false);
                  }
                  setStudioTab("auto_podcast");
                }}
                className="tab-item text-xs"
              >
                <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Otomatis Siap Dengar</span>
              </button>
            </div>

            {/* 1 Primary CTA per active mode */}
            {studioTab === "live_talkshow" ? (
              <button
                type="button"
                data-testid="podcast-live-toggle-btn"
                onClick={handleStartOrEndLiveShow}
                className={
                  liveSessionActive
                    ? "inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-500/60 bg-rose-500/15 px-3.5 text-xs font-semibold text-rose-300 transition-colors hover:bg-rose-500/25"
                    : "btn-primary min-h-[40px] px-4 text-xs"
                }
              >
                {liveSessionActive ? (
                  <>
                    <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Akhiri Siaran</span>
                  </>
                ) : (
                  <>
                    <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Mulai Siaran Live</span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                data-testid="podcast-auto-primary-btn"
                disabled={generatingAuto}
                onClick={() => {
                  if (autoScript && flatLines.length > 0) {
                    handleAutoPlayPause();
                  } else {
                    void generateAutoPodcast(nodes, false);
                  }
                }}
                className="btn-primary min-h-[40px] px-4 text-xs disabled:opacity-50"
              >
                {generatingAuto ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Menyiapkan Episode…</span>
                  </>
                ) : isAutoPlaying && !isAutoPaused ? (
                  <>
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Jeda Podcast</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {isAutoPaused
                        ? "Lanjutkan"
                        : autoScript
                          ? "Putar Podcast"
                          : "Siapkan Episode"}
                    </span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* ============================================================
            MODE 1: PODCAST INTERAKTIF (NGOBROL LIVE REAL-TIME)
           ============================================================ */}
        {studioTab === "live_talkshow" && (
          <>
            {/* Interactive Module Topic Agenda Strip */}
            {nodes.length > 0 && (
              <div
                data-testid="podcast-topic-agenda"
                className="space-y-1.5 border-t border-[var(--border-subtle)] pt-3"
              >
                <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--text-muted)]">
                  <span className="uppercase tracking-wider">
                    Agenda Topik Materi (klik untuk bahas langsung)
                  </span>
                  <span className="tabular-nums text-[var(--highlight)]">
                    {coveredTopicIds.length}/{nodes.length} dibahas
                  </span>
                </div>
                <div className="albet-no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
                  {nodes.map((node, idx) => {
                    const isActiveTopic = idx === activeTopicIdx;
                    const isCovered = coveredTopicIds.includes(node.id);
                    return (
                      <button
                        key={node.id}
                        type="button"
                        disabled={studioAsking}
                        onClick={() => handleSelectTopic(idx)}
                        className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs transition-colors disabled:opacity-50 ${
                          isActiveTopic
                            ? "border-[var(--highlight)] bg-[var(--accent-soft)] font-semibold text-[var(--text-primary)]"
                            : "border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {isCovered ? (
                          <CheckCircle2
                            className="h-3.5 w-3.5 shrink-0 text-[var(--status-ok)]"
                            aria-hidden="true"
                          />
                        ) : (
                          <span className="font-mono text-[10px] text-[var(--text-muted)]">
                            {idx + 1}.
                          </span>
                        )}
                        <span className="max-w-[180px] truncate">{node.title}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Live Studio 2-Column Stage */}
            <div
              data-testid="podcast-makima-host-stage"
              className="grid grid-cols-1 gap-4 border-t border-[var(--border-subtle)] pt-4 lg:grid-cols-12"
            >
              {/* LEFT: Animated Live Host Makima + Half-Duplex Voice HUD */}
              <div className="flex min-w-0 flex-col justify-between gap-2.5 rounded-2xl bg-[var(--surface-bg)] p-3.5 lg:col-span-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1">
                    <span className="relative flex h-2 w-2 shrink-0">
                      {(makimaBusyTalking || isListening) &&
                        !appearance.reducedMotion && (
                          <span
                            className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${
                              isListening ? "bg-emerald-400" : "bg-rose-400"
                            }`}
                          />
                        )}
                      <span
                        className={`relative inline-flex h-2 w-2 rounded-full ${
                          isListening
                            ? "bg-emerald-400"
                            : makimaBusyTalking
                              ? "bg-rose-400"
                              : liveSessionActive
                                ? "bg-[var(--highlight)]"
                                : "bg-[var(--status-ok)]"
                        }`}
                      />
                    </span>
                    <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-primary)]">
                      {isListening
                        ? "Giliranmu · Mic Aktif"
                        : companionIsAudioPlaying || companionIsSpeaking
                          ? "ON AIR · Host Makima"
                          : studioAsking
                            ? "Meracik Obrolan..."
                            : hostIsMuted
                              ? "Studio · Suara Bisu"
                              : liveSessionActive
                                ? "Siaran Live Aktif"
                                : "Studio Siap · Makima"}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      playTick();
                      companionToggleMute();
                    }}
                    aria-label={
                      hostIsMuted
                        ? "Nyalakan suara Host Makima"
                        : "Bisukan suara Host Makima"
                    }
                    title={
                      hostIsMuted ? "Nyalakan suara Makima" : "Bisukan suara Makima"
                    }
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--highlight)] hover:border-[var(--border-strong)]"
                  >
                    {hostIsMuted ? (
                      <VolumeX className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>

                {/* Live Animated Character */}
                <div className="flex flex-col items-center justify-end overflow-hidden pt-1">
                  <div
                    style={{ width: hostCanvasWidth, height: hostCanvasHeight }}
                    className="relative max-w-full"
                  >
                    <MakimaLiveCanvas
                      manifest={manifest}
                      width={hostCanvasWidth}
                      height={hostCanvasHeight}
                      visualPose={
                        studioAsking
                          ? "think"
                          : isListening
                            ? "encourage"
                            : hostVisualPose
                      }
                      emotion={companionEmotion}
                      gesture={companionGesture}
                      speechTone={companionSpeechTone}
                      gazeHint={companionGazeHint}
                      isSpeaking={companionIsAudioPlaying}
                      renderQuality={companionRenderQuality}
                      motionIntensity={companionMotionIntensity}
                      naturalness={companionNaturalness}
                      hairSpringStrength={companionHairSpring}
                      depthStrength={companionDepthStrength}
                      eyeRimIntensity={companionEyeRim}
                      lipMorphMs={companionLipMorphMs}
                      speechAuraEnabled={companionSpeechAura}
                      motionMaskEnabled={companionMotionMask}
                      defringeRimEnabled={companionDefringe}
                      softBottomFade={companionSoftBottom ? 0.35 : 0}
                      floatingEnabled={false}
                      autoBlinkLipSync={companionAutoBlink}
                      reducedMotion={appearance.reducedMotion}
                      testBlinkTick={0}
                      testTalkActive={false}
                      startleTick={0}
                      dragVelocityRef={hostDragVelocityRef}
                      activeKineticGesture={companionKineticGesture}
                    />
                  </div>
                </div>

                {/* Half-Duplex Real-Time Mic & Barge-In Strip */}
                {(liveSessionActive || isListening || isTranscribing || companionVoiceCallActive) && (
                  <div
                    data-testid="podcast-voice-hud"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2 text-[11px]"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2 text-[var(--text-secondary)]">
                      {makimaBusyTalking ? (
                        <span>Makima on-air… (mic otomatis mute)</span>
                      ) : isTranscribing ? (
                        <span className="font-medium text-amber-300">
                          Mengirim suaramu ke studio…
                        </span>
                      ) : isListening ? (
                        <>
                          <span className="truncate font-medium text-emerald-300">
                            {liveTranscript
                              ? `Kamu: "${liveTranscript}"`
                              : "Mikrofon terbuka — bicara santai sekarang!"}
                          </span>
                          <span
                            aria-hidden="true"
                            className="inline-flex h-3.5 items-end gap-0.5 shrink-0"
                          >
                            {[0.35, 0.75, 1.0, 0.6].map((mul, idx) => (
                              <span
                                key={idx}
                                style={{
                                  height: `${Math.max(
                                    25,
                                    Math.min(100, Math.round((0.2 + micLevel * 0.95) * mul * 100))
                                  )}%`,
                                }}
                                className="w-0.5 rounded-full bg-emerald-400 transition-[height] duration-75"
                              />
                            ))}
                          </span>
                        </>
                      ) : isEchoGuarding ? (
                        <span>Menyiapkan giliran bicaramu…</span>
                      ) : (
                        <span>Tekan tombol Mic untuk bicara langsung.</span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {isListening && (
                        <button
                          type="button"
                          onClick={commitNow}
                          className="shrink-0 rounded-lg border border-emerald-400/50 bg-emerald-500/20 px-2.5 py-1 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/30"
                        >
                          Kirim
                        </button>
                      )}
                      {makimaBusyTalking && companionVoiceCallActive && (
                        <button
                          type="button"
                          onClick={handlePodcastBargeIn}
                          className="shrink-0 rounded-lg border border-[var(--highlight)]/60 bg-[var(--accent-soft)] px-2.5 py-1 text-[10px] font-semibold text-[var(--highlight)] hover:brightness-110"
                        >
                          Potong &amp; Bicara
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {callError && (
                  <div className="rounded-xl border border-[var(--status-warn)]/40 bg-[var(--status-warn-soft)] px-3 py-2 text-[11px] text-[var(--status-warn)]">
                    {callError}
                  </div>
                )}

                {/* Live Host Subtitle */}
                <div className="border-t border-[var(--border-subtle)] pt-2.5 text-xs leading-relaxed text-[var(--text-primary)]">
                  <span className="mr-1.5 font-mono text-[10px] font-bold uppercase text-[var(--highlight)]">
                    Makima:
                  </span>
                  <span>{hostSubtitle}</span>
                </div>
              </div>

              {/* RIGHT: Real-Time Two-Way Conversation Stream */}
              <div
                data-testid="podcast-live-qa"
                className="flex min-w-0 flex-col justify-between gap-3 rounded-2xl bg-[var(--surface-bg)] p-3.5 sm:p-4 lg:col-span-7"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <MessageCircle
                        className="h-4 w-4 shrink-0 text-[var(--highlight)]"
                        aria-hidden="true"
                      />
                      <h3 className="truncate text-xs font-bold text-[var(--text-primary)] sm:text-sm">
                        Obrolan Live · Host Makima &amp; Kamu
                      </h3>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {studioTurns.length >= 2 && (
                        <button
                          type="button"
                          onClick={() => void handleSaveLiveNotes()}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--text-primary)]"
                        >
                          <Save className="h-3 w-3 text-[var(--highlight)]" />
                          <span>Simpan Poin</span>
                        </button>
                      )}
                      {studioTurns.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            playTick();
                            setStudioTurns([]);
                            setStreamingHostText("");
                            setCoveredTopicIds([]);
                          }}
                          aria-label="Bersihkan transkrip obrolan podcast"
                          title="Bersihkan transkrip"
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                        >
                          <RotateCcw className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {savedSummaryNotice && (
                    <div className="flex items-center gap-1.5 rounded-lg border border-[#22c55e]/40 bg-[#22c55e]/10 px-2.5 py-1.5 text-[11px] font-semibold text-[#22c55e]">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span>{savedSummaryNotice}</span>
                    </div>
                  )}

                  {/* 4 Quick Co-Host Direction Chips */}
                  <div className="flex flex-wrap gap-1.5">
                    {nodes.length > 1 && (
                      <button
                        type="button"
                        disabled={studioAsking}
                        onClick={handleNextTopicCue}
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] font-medium text-[var(--highlight)] transition-colors hover:border-[var(--highlight)] disabled:opacity-50"
                      >
                        Topik berikutnya
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={studioAsking}
                      onClick={() =>
                        void sendLivePodcastTurn(
                          "Kasih analogi kehidupan sehari-hari yang kocak buat bagian ini dong!"
                        )
                      }
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--highlight)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                      Analogi kocak
                    </button>
                    <button
                      type="button"
                      disabled={studioAsking}
                      onClick={() =>
                        void sendLivePodcastTurn(
                          "Coba uji aku pakai 1 pertanyaan kasus santai buat ngecek pemahamanku!"
                        )
                      }
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--highlight)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                      Uji aku sekarang
                    </button>
                    <button
                      type="button"
                      disabled={studioAsking}
                      onClick={() =>
                        void sendLivePodcastTurn(
                          "Bercanda santai bentar dong Makima biar nggak tegang!"
                        )
                      }
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--highlight)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                      Bercanda bentar
                    </button>
                  </div>
                </div>

                {/* Real-Time Streaming Conversation Thread */}
                <div className="max-h-[290px] min-h-[160px] flex-1 space-y-2.5 overflow-y-auto rounded-xl bg-[var(--surface-panel)]/70 p-3">
                  {studioTurns.length === 0 && !streamingHostText ? (
                    <div className="space-y-2 py-2 text-xs leading-relaxed text-[var(--text-muted)]">
                      <p>
                        Klik <strong className="text-[var(--text-primary)]">Mulai Siaran Live</strong> di kanan atas untuk langsung ngobrol dua arah pakai suara bersama Host Makima — atau klik topik materi di atas dan mulai mengobrol lewat mikrofon maupun ketikan.
                      </p>
                      <p className="text-[11px]">
                        Mau santai mendengarkan saja tanpa perlu mengetik/bicara? Pindah ke tab <strong className="text-[var(--text-primary)]">Otomatis Siap Dengar</strong> di atas!
                      </p>
                    </div>
                  ) : (
                    <>
                      {studioTurns.map((turn) => (
                        <div
                          key={turn.id}
                          className={`flex flex-col ${
                            turn.role === "user" ? "items-end" : "items-start"
                          }`}
                        >
                          <span className="mb-0.5 px-1 font-mono text-[10px] text-[var(--text-muted)]">
                            {turn.role === "user"
                              ? "Kamu · Co-Host"
                              : `Makima · Host${turn.topicTitle ? ` (${turn.topicTitle})` : ""}`}
                          </span>
                          <div
                            className={`max-w-[90%] rounded-xl px-3 py-2 text-xs leading-relaxed ${
                              turn.role === "user"
                                ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                                : "border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-primary)]"
                            }`}
                          >
                            {turn.text}
                          </div>
                          {turn.role === "host" && (
                            <button
                              type="button"
                              onClick={() => handleReplayStudioReply(turn.text)}
                              aria-label="Putar ulang suara Host Makima"
                              className="mt-1 inline-flex items-center gap-1 px-1 text-[10px] font-medium text-[var(--text-muted)] hover:text-[var(--highlight)]"
                            >
                              <Volume2 className="h-3 w-3" aria-hidden="true" />
                              <span>Dengarkan</span>
                            </button>
                          )}
                        </div>
                      ))}

                      {streamingHostText && (
                        <div className="flex flex-col items-start">
                          <span className="mb-0.5 px-1 font-mono text-[10px] text-[var(--highlight)]">
                            Makima · Host (live…)
                          </span>
                          <div className="max-w-[90%] rounded-xl border border-[var(--highlight)]/40 bg-[var(--surface-elevated)] px-3 py-2 text-xs leading-relaxed text-[var(--text-primary)]">
                            {streamingHostText}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                  {studioAsking && !streamingHostText && (
                    <div className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--highlight)]" />
                      <span>Makima sedang menyiapkan tanggapannya…</span>
                    </div>
                  )}
                  <div ref={studioEndRef} />
                </div>

                {/* Live Voice Mic + Text Input Bar */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const text = studioInput.trim();
                    if (!text || studioAsking) return;
                    setStudioInput("");
                    void sendLivePodcastTurn(text);
                  }}
                  className="flex items-center gap-2"
                >
                  <button
                    type="button"
                    data-testid="podcast-mic-btn"
                    onClick={toggleMic}
                    disabled={studioAsking && !companionVoiceCallActive}
                    aria-label={
                      isListening
                        ? "Hentikan dan kirim suara ke Host Makima"
                        : "Bicara langsung ke Host Makima"
                    }
                    title={
                      isListening
                        ? "Klik untuk kirim suara sekarang"
                        : "Tekan untuk bicara ke Host Makima"
                    }
                    className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors disabled:opacity-40 ${
                      isListening
                        ? "border-emerald-400 bg-emerald-500/20 text-emerald-300"
                        : "border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--highlight)]"
                    }`}
                  >
                    {isListening ? (
                      <MicOff className="h-4 w-4" />
                    ) : (
                      <Mic className="h-4 w-4" />
                    )}
                  </button>
                  <input
                    type="text"
                    data-testid="podcast-host-input"
                    value={studioInput}
                    onChange={(e) => setStudioInput(e.target.value)}
                    disabled={studioAsking}
                    placeholder="Jawab Makima, tanya konsep, atau ngobrol santai di sini..."
                    className="min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-3 py-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--highlight)] focus:outline-none"
                  />
                  <button
                    type="submit"
                    data-testid="podcast-host-send"
                    disabled={studioAsking || !studioInput.trim()}
                    aria-label="Kirim pesan ke Host Makima"
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-bg)] text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    {studioAsking ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                  </button>
                </form>
              </div>
            </div>
          </>
        )}

        {/* ============================================================
            MODE 2: PODCAST OTOMATIS SIAP DENGAR (HOST MAKIMA + CO-HOST)
           ============================================================ */}
        {studioTab === "auto_podcast" && (
          <div
            data-testid="podcast-auto-panel"
            className="space-y-4 border-t border-[var(--border-subtle)] pt-4"
          >
            {autoErrorMsg && (
              <div className="rounded-xl border border-[#ef4444]/60 bg-[#ef4444]/10 px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
                {autoErrorMsg}
              </div>
            )}

            {autoSaveNotice && (
              <div className="flex items-center gap-2 rounded-xl border border-[#22c55e]/50 bg-[#22c55e]/12 px-3.5 py-2 text-xs font-semibold text-[#22c55e]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{autoSaveNotice}</span>
              </div>
            )}

            {generatingAuto && !autoScript ? (
              <div
                data-testid="podcast-auto-skeleton"
                className="flex flex-col items-center justify-center gap-3 rounded-2xl bg-[var(--surface-bg)] p-8 text-center"
              >
                <Loader2 className="h-7 w-7 animate-spin text-[var(--highlight)]" />
                <div className="space-y-1">
                  <p className="text-sm font-bold text-[var(--text-primary)]">
                    Makima sedang meracik episode otomatis &ldquo;{activeModule.title}&rdquo;…
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Menyusun segmen pembahasan mendalam + analogi santai agar langsung siap didengarkan.
                  </p>
                </div>
              </div>
            ) : !autoScript ? (
              <div
                data-testid="podcast-audio-lore-empty"
                className="flex flex-col items-start justify-between gap-4 rounded-2xl bg-[var(--surface-bg)] p-5 sm:flex-row sm:items-center"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    <span>Podcast Otomatis · Host Makima &amp; Co-Host</span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1 tabular-nums text-[var(--text-secondary)]">
                      <Clock className="h-3 w-3 text-[var(--highlight)]" />
                      ~3–5 mnt
                    </span>
                    <span>·</span>
                    <span className="text-[var(--status-ok)]">+15 XP · +10 Bond</span>
                  </div>
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    Siapkan Episode Siap Dengar &ldquo;{activeModule.title}&rdquo;
                  </h3>
                  <p className="max-w-[58ch] text-xs leading-relaxed text-[var(--text-secondary)]">
                    Host Makima &amp; Co-Host akan membawakan seluruh konsep modul secara runtut, santai, dan mudah dicerna — tinggal tekan Putar!
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="podcast-generate-btn"
                  disabled={generatingAuto}
                  onClick={() => void generateAutoPodcast(nodes, false)}
                  className="btn-primary shrink-0 px-4 text-xs disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>Susun Episode Siap Dengar</span>
                </button>
              </div>
            ) : (
              <>
                {/* 2-Column Clean Player + Animated Host Makima Stage */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  {/* Left: Compact Animated Host Makima Stage */}
                  <div className="flex min-w-0 flex-col justify-between gap-2.5 rounded-2xl bg-[var(--surface-bg)] p-3.5 lg:col-span-5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1">
                        <span
                          className={`h-2 w-2 rounded-full ${
                            isAutoPlaying && !isAutoPaused
                              ? "bg-rose-400"
                              : "bg-[var(--status-ok)]"
                          }`}
                        />
                        <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-primary)]">
                          {isAutoPlaying && !isAutoPaused
                            ? "Memutar Episode"
                            : isAutoPaused
                              ? "Episode Dijeda"
                              : "Episode Siap Putar"}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          playTick();
                          companionToggleMute();
                        }}
                        aria-label={
                          hostIsMuted
                            ? "Nyalakan suara Podcast Otomatis"
                            : "Bisukan suara Podcast Otomatis"
                        }
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--highlight)] hover:border-[var(--border-strong)]"
                      >
                        {hostIsMuted ? (
                          <VolumeX className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>

                    <div className="flex flex-col items-center justify-end overflow-hidden pt-1">
                      <div
                        style={{ width: hostCanvasWidth, height: hostCanvasHeight }}
                        className="relative max-w-full"
                      >
                        <MakimaLiveCanvas
                          manifest={manifest}
                          width={hostCanvasWidth}
                          height={hostCanvasHeight}
                          visualPose={hostVisualPose}
                          emotion={companionEmotion}
                          gesture={companionGesture}
                          speechTone={companionSpeechTone}
                          gazeHint={companionGazeHint}
                          isSpeaking={companionIsAudioPlaying}
                          renderQuality={companionRenderQuality}
                          motionIntensity={companionMotionIntensity}
                          naturalness={companionNaturalness}
                          hairSpringStrength={companionHairSpring}
                          depthStrength={companionDepthStrength}
                          eyeRimIntensity={companionEyeRim}
                          lipMorphMs={companionLipMorphMs}
                          speechAuraEnabled={companionSpeechAura}
                          motionMaskEnabled={companionMotionMask}
                          defringeRimEnabled={companionDefringe}
                          softBottomFade={companionSoftBottom ? 0.35 : 0}
                          floatingEnabled={false}
                          autoBlinkLipSync={companionAutoBlink}
                          reducedMotion={appearance.reducedMotion}
                          testBlinkTick={0}
                          testTalkActive={false}
                          startleTick={0}
                          dragVelocityRef={hostDragVelocityRef}
                          activeKineticGesture={companionKineticGesture}
                        />
                      </div>
                    </div>

                    <div className="border-t border-[var(--border-subtle)] pt-2.5 text-xs leading-relaxed text-[var(--text-primary)]">
                      {autoSubtitle}
                    </div>
                  </div>

                  {/* Right: Clean Playback Deck + Segment Jump */}
                  <div className="flex min-w-0 flex-col justify-between gap-3.5 rounded-2xl bg-[var(--surface-bg)] p-4 lg:col-span-7">
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={activeLineIdx <= 0}
                            onClick={() =>
                              speakAutoFromIndex(Math.max(0, activeLineIdx - 1))
                            }
                            aria-label="Baris sebelumnya"
                            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--highlight)] disabled:opacity-40"
                          >
                            <SkipBack className="h-4 w-4" />
                          </button>

                          <button
                            type="button"
                            data-testid="podcast-play-pause-btn"
                            onClick={handleAutoPlayPause}
                            aria-label={
                              isAutoPlaying && !isAutoPaused
                                ? "Jeda Podcast Otomatis"
                                : "Putar Podcast Otomatis"
                            }
                            className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--accent-bg)] px-4 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90"
                          >
                            {isAutoPlaying && !isAutoPaused ? (
                              <>
                                <Pause className="h-4 w-4" />
                                <span>Jeda</span>
                              </>
                            ) : (
                              <>
                                <Play className="h-4 w-4" />
                                <span>
                                  {isAutoPaused ? "Lanjutkan" : "Putar Episode"}
                                </span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={!isAutoPlaying}
                            onClick={stopAutoPlayback}
                            aria-label="Hentikan Podcast Otomatis"
                            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[#ef4444] hover:text-[#ef4444] disabled:opacity-40"
                          >
                            <Square className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            disabled={activeLineIdx >= flatLines.length - 1}
                            onClick={() =>
                              speakAutoFromIndex(
                                Math.min(flatLines.length - 1, activeLineIdx + 1)
                              )
                            }
                            aria-label="Baris berikutnya"
                            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--highlight)] disabled:opacity-40"
                          >
                            <SkipForward className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {SPEED_OPTIONS.map((spd) => (
                            <button
                              key={spd}
                              type="button"
                              onClick={() => handleSpeedChange(spd)}
                              className={`rounded-lg border px-2 py-1 font-mono text-[11px] font-bold tabular-nums transition-colors ${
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
                        <div className="flex items-center justify-between font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                          <span>
                            Dialog {activeLineIdx + 1}/{flatLines.length} ·{" "}
                            <strong className="text-[var(--text-primary)]">
                              {flatLines[activeLineIdx]?.segmentTitle}
                            </strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              stopAutoPlayback();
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
                            className="h-full rounded-full bg-[var(--accent-bg)] transition-all"
                            style={{
                              width: `${Math.round(
                                ((activeLineIdx + 1) / Math.max(1, flatLines.length)) * 100
                              )}%`,
                            }}
                          />
                        </div>
                      </div>

                      {/* Segment Jump Chips */}
                      <div className="space-y-1.5 pt-1">
                        <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                          Lompat ke Segmen Episode
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {autoScript.segments.map((seg, idx) => (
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
                    </div>

                    {/* Footer utility bar: Co-Host voice + Save + Regenerate */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
                      {ttsSupported && availableVoices.length >= 2 ? (
                        <label className="flex min-w-0 flex-1 items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                          <span className="shrink-0 font-mono text-[10px] font-bold uppercase text-[#22c55e]">
                            Co-Host
                          </span>
                          <select
                            aria-label="Pilih Suara Co-Host"
                            value={coHostVoiceUri}
                            onChange={(e) => setCoHostVoiceUri(e.target.value)}
                            className="min-w-0 max-w-[200px] flex-1 truncate rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
                          >
                            <option value="">Otomatis</option>
                            {availableVoices.map((v) => (
                              <option key={v.uri} value={v.uri}>
                                {v.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : (
                        <span className="text-[11px] text-[var(--text-muted)]">
                          Host: Suara Makima (Pengaturan)
                        </span>
                      )}

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleSaveAutoScript()}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--highlight)]"
                        >
                          <Save className="h-3 w-3 text-[var(--highlight)]" />
                          <span>Simpan</span>
                        </button>
                        <button
                          type="button"
                          disabled={generatingAuto}
                          onClick={() => void generateAutoPodcast(nodes, false)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50"
                        >
                          {generatingAuto ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Sparkles className="h-3 w-3" />
                          )}
                          <span>Buat Baru</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Clickable Episode Transcript + 1-click "Tanya Live ke Makima" per segment */}
                <div className="space-y-3.5">
                  {autoScript.segments.map((seg, sIdx) => {
                    const segmentLines = flatLines.filter(
                      (f) => f.segmentIndex === sIdx
                    );
                    return (
                      <article
                        key={seg.id}
                        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2">
                          <h3 className="text-sm font-bold text-[var(--text-primary)]">
                            {seg.title}
                          </h3>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleAskSegmentLive(seg.title)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-1 font-mono text-[10px] font-semibold text-[var(--text-secondary)] hover:border-[var(--highlight)] hover:text-[var(--text-primary)]"
                            >
                              <Mic className="h-3 w-3 text-[var(--highlight)]" />
                              <span>Tanya Live</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleJumpSegment(sIdx)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-1 font-mono text-[10px] font-bold text-[var(--highlight)] hover:border-[var(--highlight)]"
                            >
                              <Play className="h-3 w-3" />
                              <span>Putar</span>
                            </button>
                          </div>
                        </div>

                        {seg.summaryPoints.length > 0 && (
                          <ul className="list-disc space-y-0.5 pl-4 text-xs text-[var(--text-secondary)]">
                            {seg.summaryPoints.map((pt, pIdx) => (
                              <li key={pIdx}>{pt}</li>
                            ))}
                          </ul>
                        )}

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
                                  speakAutoFromIndex(item.flatIndex);
                                }}
                                className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-all ${
                                  isActive
                                    ? "border-[var(--highlight)] bg-[var(--accent-soft)]"
                                    : "border-[var(--border-subtle)] bg-[var(--surface-panel)] hover:border-[var(--border-strong)]"
                                }`}
                              >
                                <span
                                  className={`mt-0.5 shrink-0 rounded-md px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase ${
                                    isHost
                                      ? "bg-[#2563eb]/20 text-[var(--highlight)]"
                                      : "bg-[#22c55e]/20 text-[#22c55e]"
                                  }`}
                                >
                                  {isHost ? "Makima · Host" : "Co-Host"}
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

                {/* Cross-Feature Next Step Bar after completing Podcast Episode */}
                {episodeCompleted && (onSwitchMode || onStartBossFight) && (
                  <div className="pt-2">
                    <NextStepBar
                      testId="podcast-next-step-bar"
                      eyebrow="Episode Selesai · Kunci Ingatan"
                      description="Ubah pemahaman audio dari podcast ini menjadi memori jangka panjang lewat Flashcard atau Kuis Adaptif."
                      actionLabel="Lanjut Flashcard"
                      estimate="~2 mnt"
                      accent="emerald"
                      onAction={() => onSwitchMode?.("recall")}
                      secondaryLabel={
                        onStartBossFight ? "Tantang Boss" : "Mulai Kuis"
                      }
                      onSecondaryAction={() => {
                        if (onStartBossFight) onStartBossFight();
                        else onSwitchMode?.("quiz");
                      }}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
