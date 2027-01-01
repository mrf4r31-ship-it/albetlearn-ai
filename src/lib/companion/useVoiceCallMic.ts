"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  getCompanionSpeechEchoState,
  unlockCompanionAudioForMobile,
  useCompanionStore,
  type SpokenEchoEntry,
} from "@/store/useCompanionStore";
import type { CompanionTriggerContext } from "@/lib/companion/makimaPersona";
import { playTick } from "@/lib/audio/soundEngine";

export interface BrowserSpeechRecognitionEvent {
  results: ArrayLike<{ isFinal?: boolean; 0: { transcript: string } }>;
}

export interface BrowserSpeechRecognitionErrorEvent {
  error?: string;
}

export interface BrowserSpeechRecognition {
  lang: string;
  continuous?: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((ev: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

export type ActiveVoiceEngine = "speech_api" | "cloud_vad";

/**
 * Post-speech acoustic echo guard (ms):
 * Waits briefly after WebAudio / HTMLAudio / WebSpeech `onended` so OS audio buffers,
 * phone/laptop speakers, and room reverberation decay before reopening the mic.
 */
export const POST_SPEECH_ECHO_GUARD_MS = 560;

/** Faster guard when hardware AEC (`echoCancellation: true`) VAD stream is active */
const VAD_AEC_ECHO_GUARD_MS = 380;

/** Short buffer-flush settle when user explicitly taps Barge-In ("Potong & Bicara") */
export const BARGE_IN_ECHO_GUARD_MS = 180;

/** Window (ms) after Makima finishes speaking during which residual echo text is filtered */
const ECHO_TEXT_WINDOW_MS = 4_200;

/** Silence commit delays for SpeechRecognition so mobile browsers that stall `onend` still send immediately */
const SPEECH_FINAL_COMMIT_MS = 850;
const SPEECH_INTERIM_COMMIT_MS = 1_550;

/** VAD timing constants for real-time mobile MediaRecorder + /api/ai/stt */
const VAD_SPEECH_MIN_ACTIVE_MS = 160;
const VAD_SILENCE_COMMIT_MS = 1_050;
const VAD_MAX_UTTERANCE_MS = 18_000;
const VAD_IDLE_RECYCLE_MS = 10_000;

/** Global single-owner microphone lock so Makima2DStage, MakimaAiStudio, and PodcastMode never collide */
let globalActiveOwnerId: string | null = null;
let globalAbortOwnerFn: (() => void) | null = null;

function normalizeEchoText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function wordsRoughlyMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length >= 5 && b.length >= 5) {
    if (a.startsWith(b.slice(0, 5)) || b.startsWith(a.slice(0, 5))) return true;
    if (a.includes(b) || b.includes(a)) return true;
  }
  return false;
}

/**
 * Deduplicates and joins SpeechRecognitionResultList safely across desktop & Android Chrome
 * (where `ev.results` frequently emits overlapping cumulative interim entries or omits spaces).
 */
export function extractSpeechRecognitionTranscript(
  results: BrowserSpeechRecognitionEvent["results"]
): { finalized: string; interim: string; preview: string; hasFinal: boolean } {
  const finalParts: string[] = [];
  const interimParts: string[] = [];

  for (let i = 0; i < results.length; i++) {
    const item = results[i];
    const text = (item?.[0]?.transcript ?? "").replace(/\s+/g, " ").trim();
    if (!text) continue;

    if (item?.isFinal) {
      const prev = finalParts[finalParts.length - 1];
      if (!prev) {
        finalParts.push(text);
      } else if (text.toLowerCase() === prev.toLowerCase()) {
        continue;
      } else if (text.toLowerCase().startsWith(prev.toLowerCase())) {
        // Android Chrome cumulative replacement
        finalParts[finalParts.length - 1] = text;
      } else {
        finalParts.push(text);
      }
    } else {
      const prev = interimParts[interimParts.length - 1];
      if (!prev) {
        interimParts.push(text);
      } else if (text.toLowerCase() === prev.toLowerCase()) {
        continue;
      } else if (text.toLowerCase().startsWith(prev.toLowerCase())) {
        interimParts[interimParts.length - 1] = text;
      } else {
        interimParts.push(text);
      }
    }
  }

  const finalized = finalParts.join(" ").replace(/\s+/g, " ").trim();
  let interim = interimParts.join(" ").replace(/\s+/g, " ").trim();

  // Android Chrome sometimes repeats finalized prefix inside the trailing interim item
  if (
    finalized &&
    interim &&
    interim.toLowerCase().startsWith(finalized.toLowerCase())
  ) {
    interim = interim.slice(finalized.length).trim();
  }

  const preview = [finalized, interim].filter(Boolean).join(" ").trim();
  return {
    finalized,
    interim,
    preview,
    hasFinal: finalParts.length > 0,
  };
}

/**
 * Pure acoustic-echo detector: identifies when the browser microphone picks up
 * Makima's own recent TTS speaker output (full phrase, tail fragment, or slightly
 * ASR-garbled echo) while never rejecting normal short user replies ("iya", "oke", "halo").
 */
export function isLikelyAiEchoTranscript(
  transcript: string,
  recentEntries: readonly SpokenEchoEntry[],
  nowMs: number = Date.now()
): boolean {
  const normT = normalizeEchoText(transcript);
  if (!normT) return false;

  const recent = recentEntries.filter(
    (entry) =>
      entry.text.trim().length > 0 && nowMs - entry.endedAt <= ECHO_TEXT_WINDOW_MS
  );
  if (recent.length === 0) return false;

  const tWords = normT.split(" ").filter(Boolean);
  if (tWords.length === 0) return false;

  const normalizedEntries = recent.map((entry) => ({
    norm: normalizeEchoText(entry.text),
    ageMs: Math.max(0, nowMs - entry.endedAt),
  }));
  const combinedAiNorm = normalizedEntries.map((e) => e.norm).join(" ").trim();
  if (!combinedAiNorm) return false;

  // 1. Exact/substring match for multi-word phrases or >=10 chars
  if ((tWords.length >= 3 || normT.length >= 10) && combinedAiNorm.includes(normT)) {
    return true;
  }

  // 2. Short tail echo (2+ words, >=7 chars) captured immediately after Makima stopped speaking
  const newestAgeMs = Math.min(...normalizedEntries.map((e) => e.ageMs));
  if (
    newestAgeMs <= 1_450 &&
    tWords.length >= 2 &&
    normT.length >= 7 &&
    normalizedEntries.some((e) => e.ageMs <= 1_450 && e.norm.includes(normT))
  ) {
    return true;
  }

  // 3. Fuzzy token-overlap match for noisy speaker/room ASR echoes
  const aiWords = combinedAiNorm.split(" ").filter(Boolean);
  const aiWordSet = new Set(aiWords);
  const contentWords = tWords.filter((w) => w.length >= 3);
  const checkWords = contentWords.length >= 2 ? contentWords : tWords;

  let matchedCount = 0;
  for (const w of checkWords) {
    if (aiWordSet.has(w) || aiWords.some((aw) => wordsRoughlyMatch(w, aw))) {
      matchedCount += 1;
    }
  }

  const ratio = matchedCount / checkWords.length;
  if (tWords.length >= 3 && matchedCount >= 2 && ratio >= 0.65) {
    return true;
  }
  if (
    tWords.length === 2 &&
    newestAgeMs <= 1_250 &&
    matchedCount === 2 &&
    checkWords.some((w) => w.length >= 5)
  ) {
    return true;
  }

  return false;
}

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function isIosLikeDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  // iPadOS 13+ reports MacIntel with touch points
  return navigator.platform === "MacIntel" && (navigator.maxTouchPoints ?? 0) > 1;
}

function isMobileBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  if (isIosLikeDevice()) return true;
  return /Android|webOS|BlackBerry|IEMobile|Opera Mini|Mobile|SamsungBrowser/i.test(
    navigator.userAgent || ""
  );
}

function supportsMediaRecorderVad(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  return Boolean(
    navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === "function" &&
      typeof window.MediaRecorder !== "undefined"
  );
}

function pickBestRecorderMimeType(): string {
  if (typeof window === "undefined" || typeof window.MediaRecorder === "undefined") {
    return "";
  }
  if (typeof window.MediaRecorder.isTypeSupported !== "function") {
    return "";
  }
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4;codecs=mp4a.40.2",
    "audio/mp4",
    "audio/ogg;codecs=opus",
    "audio/ogg",
  ];
  for (const mime of candidates) {
    try {
      if (window.MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {}
  }
  return "";
}

export interface UseVoiceCallMicOptions {
  /** Unique identifier for this view ("makima-stage", "makima-studio", or "podcast-live-studio") */
  ownerId: string;
  /** True only when this component is visibly active and allowed to own the mic */
  isOwnerActive: boolean;
  contextPayload: CompanionTriggerContext;
  greetingText: string;
  /** Optional external busy signal (e.g. while Podcast Studio is streaming a custom reply) */
  externalBusy?: boolean;
  onBeforeSendTranscript?: () => void;
  /** Optional custom transcript consumer (defaults to companion store `sendChat`) */
  onTranscript?: (spokenText: string, continuousCall: boolean) => void | Promise<void>;
  /** Optional custom call-start hook (replaces default static greeting speech) */
  onStartCall?: () => void;
}

export interface UseVoiceCallMicResult {
  isListening: boolean;
  isTranscribing: boolean;
  isEchoGuarding: boolean;
  liveTranscript: string;
  micLevel: number;
  voiceEngine: ActiveVoiceEngine;
  callError: string | null;
  toggleVoiceCall: () => void;
  startVoiceCall: () => boolean;
  stopVoiceCall: () => void;
  toggleMic: () => void;
  commitNow: () => void;
  bargeIn: () => void;
  clearCallError: () => void;
}

/**
 * Shared Hybrid Real-Time 2-Way Voice Call & Mic controller for Makima.
 * Works reliably across Desktop AND Mobile (Android Chrome, iOS Safari, iOS Chrome/Firefox,
 * Samsung Internet, Firefox Mobile):
 * 1. Synchronously unlocks mobile WebAudio + HTMLAudio inside user tap gestures.
 * 2. Engine A (`speech_api`): Enhanced Web Speech API with Android duplicate dedup + active
 *    silence-commit timer so mobile browsers that stall `onend` still dispatch immediately.
 * 3. Engine B (`cloud_vad`): Persistent `getUserMedia` (hardware AEC/NS/AGC) + real-time
 *    adaptive RMS VAD + `MediaRecorder` -> `/api/ai/stt` (Groq Whisper / Gemini Audio).
 *    Automatically activates on iOS, browsers without SpeechRecognition, or whenever
 *    SpeechRecognition errors / drops on mobile.
 * 4. Strict half-duplex echo guard + single-owner mic lock + Screen Wake Lock.
 */
export function useVoiceCallMic({
  ownerId,
  isOwnerActive,
  contextPayload,
  greetingText,
  externalBusy = false,
  onBeforeSendTranscript,
  onTranscript,
  onStartCall,
}: UseVoiceCallMicOptions): UseVoiceCallMicResult {
  const voiceCallActive = useCompanionStore((s) => s.voiceCallActive);
  const isSpeaking = useCompanionStore((s) => s.isSpeaking);
  const isAudioPlaying = useCompanionStore((s) => s.isAudioPlaying);
  const isThinking = useCompanionStore((s) => s.isThinking);
  const isTurnActive = useCompanionStore((s) => s.isTurnActive);
  const yapActive = useCompanionStore((s) =>
    Boolean(s.yapPlayback?.active && !s.yapPlayback.paused)
  );
  const setVoiceCallActive = useCompanionStore((s) => s.setVoiceCallActive);
  const stopVoice = useCompanionStore((s) => s.stopVoice);
  const sendChat = useCompanionStore((s) => s.sendChat);

  const isAiBusy =
    externalBusy ||
    isSpeaking ||
    isAudioPlaying ||
    isThinking ||
    isTurnActive ||
    yapActive;

  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [micLevel, setMicLevel] = useState(0);
  const [voiceEngine, setVoiceEngine] = useState<ActiveVoiceEngine>(() => {
    if (typeof window === "undefined") return "speech_api";
    if (
      (!getSpeechRecognitionCtor() || isMobileBrowser()) &&
      supportsMediaRecorderVad()
    ) {
      return "cloud_vad";
    }
    return "speech_api";
  });
  const [callError, setCallError] = useState<string | null>(null);

  // Core refs
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const speechCommitTimerRef = useRef<number | null>(null);
  const commitSpeechFnRef = useRef<(() => void) | null>(null);
  const sessionSeqRef = useRef(0);
  const isOwnerActiveRef = useRef(isOwnerActive);
  const contextPayloadRef = useRef(contextPayload);
  const onBeforeSendRef = useRef(onBeforeSendTranscript);
  const onTranscriptRef = useRef(onTranscript);
  const onStartCallRef = useRef(onStartCall);
  const bargeInRequestedRef = useRef(false);
  const openedViaBargeInRef = useRef(false);
  const manualListenRef = useRef(false);
  const manualListenPendingRef = useRef(false);

  // Mobile resilience & hybrid engine refs
  const speechApiFailedRef = useRef(false);
  const cloudVadUnavailableRef = useRef(false);
  const rapidEmptyExitsRef = useRef(0);
  const isTranscribingRef = useRef(false);
  const sttAbortRef = useRef<AbortController | null>(null);

  // Persistent MediaStream + VAD + MediaRecorder refs (keeps iOS/Android mic alive across turns!)
  const persistentStreamRef = useRef<MediaStream | null>(null);
  const streamAcquirePromiseRef = useRef<Promise<MediaStream | null> | null>(null);
  const vadAudioCtxRef = useRef<AudioContext | null>(null);
  const vadSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const vadAnalyserRef = useRef<AnalyserNode | null>(null);
  const vadRafRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const commitVadFnRef = useRef<(() => void) | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  useEffect(() => {
    isOwnerActiveRef.current = isOwnerActive;
  }, [isOwnerActive]);

  useEffect(() => {
    contextPayloadRef.current = contextPayload;
  }, [contextPayload]);

  useEffect(() => {
    onBeforeSendRef.current = onBeforeSendTranscript;
  }, [onBeforeSendTranscript]);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  useEffect(() => {
    onStartCallRef.current = onStartCall;
  }, [onStartCall]);

  const shouldUseCloudVad = useCallback((): boolean => {
    if (!supportsMediaRecorderVad() || cloudVadUnavailableRef.current) {
      return false;
    }
    if (!getSpeechRecognitionCtor()) return true;
    // Prefer persistent hardware-AEC VAD + server STT on ALL mobile browsers
    // (eliminates Android Chrome beep/focus drops & iOS Safari webkitSpeechRecognition stalls!)
    if (isMobileBrowser()) return true;
    if (speechApiFailedRef.current) return true;
    return false;
  }, []);

  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  const clearSpeechCommitTimer = useCallback(() => {
    if (speechCommitTimerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(speechCommitTimerRef.current);
      speechCommitTimerRef.current = null;
    }
  }, []);

  const stopVadLoopAndRecorderOnly = useCallback(() => {
    if (vadRafRef.current !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(vadRafRef.current);
      vadRafRef.current = null;
    }
    commitVadFnRef.current = null;
    const mr = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (mr) {
      mr.ondataavailable = null;
      mr.onstop = null;
      mr.onerror = null;
      try {
        if (mr.state !== "inactive") {
          mr.stop();
        }
      } catch {}
    }
  }, []);

  const releasePersistentMicStream = useCallback(() => {
    stopVadLoopAndRecorderOnly();
    streamAcquirePromiseRef.current = null;
    if (vadSourceRef.current) {
      try {
        vadSourceRef.current.disconnect();
      } catch {}
      vadSourceRef.current = null;
    }
    vadAnalyserRef.current = null;
    if (vadAudioCtxRef.current) {
      try {
        void vadAudioCtxRef.current.close();
      } catch {}
      vadAudioCtxRef.current = null;
    }
    if (persistentStreamRef.current) {
      for (const track of persistentStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {}
      }
      persistentStreamRef.current = null;
    }
  }, [stopVadLoopAndRecorderOnly]);

  const releaseWakeLock = useCallback(() => {
    const wl = wakeLockRef.current;
    wakeLockRef.current = null;
    if (wl) {
      void wl.release().catch(() => {});
    }
  }, []);

  const requestWakeLock = useCallback(() => {
    if (typeof navigator === "undefined") return;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock || wakeLockRef.current) return;
    void nav.wakeLock
      .request("screen")
      .then((sentinel) => {
        if (!useCompanionStore.getState().voiceCallActive) {
          void sentinel.release().catch(() => {});
          return;
        }
        wakeLockRef.current = sentinel;
      })
      .catch(() => {});
  }, []);

  /**
   * Acquires (or reuses) a single persistent hardware-AEC microphone stream for the entire call.
   * Keeping the stream alive across turns avoids mobile re-prompts and iOS audio session resets.
   */
  const ensurePersistentMicStream = useCallback(async (): Promise<MediaStream | null> => {
    if (
      persistentStreamRef.current &&
      persistentStreamRef.current.getAudioTracks().some((t) => t.readyState === "live")
    ) {
      if (
        vadAudioCtxRef.current &&
        (vadAudioCtxRef.current.state === "suspended" ||
          (vadAudioCtxRef.current.state as string) === "interrupted")
      ) {
        void vadAudioCtxRef.current.resume().catch(() => {});
      }
      return persistentStreamRef.current;
    }

    if (streamAcquirePromiseRef.current) {
      return streamAcquirePromiseRef.current;
    }

    if (!supportsMediaRecorderVad()) return null;

    const promise = (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });
        persistentStreamRef.current = stream;

        const AudioCtxCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtxCtor) {
          if (!vadAudioCtxRef.current || vadAudioCtxRef.current.state === "closed") {
            vadAudioCtxRef.current = new AudioCtxCtor();
          }
          if (vadAudioCtxRef.current.state === "suspended") {
            await vadAudioCtxRef.current.resume().catch(() => {});
          }
          const src = vadAudioCtxRef.current.createMediaStreamSource(stream);
          const analyser = vadAudioCtxRef.current.createAnalyser();
          analyser.fftSize = 1024;
          analyser.smoothingTimeConstant = 0.25;
          src.connect(analyser);
          vadSourceRef.current = src;
          vadAnalyserRef.current = analyser;
        }
        return stream;
      } catch (err) {
        const errName = err instanceof Error ? err.name : "";
        if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
          setCallError(
            "Izin mikrofon ditolak. Aktifkan izin mikrofon di pengaturan browser HP untuk Mode Telepon."
          );
          setVoiceCallActive(false);
        } else if (errName === "NotFoundError" || errName === "DevicesNotFoundError") {
          setCallError("Mikrofon tidak ditemukan di perangkat ini.");
          setVoiceCallActive(false);
        } else {
          setCallError(
            "Gagal membuka mikrofon perangkat. Pastikan tidak ada aplikasi lain yang memakai mikrofon."
          );
        }
        return null;
      } finally {
        streamAcquirePromiseRef.current = null;
      }
    })();

    streamAcquirePromiseRef.current = promise;
    return promise;
  }, [setVoiceCallActive]);

  /**
   * Pure external-system abort (no synchronous setState, safe inside effects):
   * Hard-aborts any active SpeechRecognition or VAD recorder without allowing
   * Makima's speaker output to flush into `onresult` or `/api/ai/stt`.
   */
  const abortMicHardware = useCallback(
    (options?: { cancelStt?: boolean; releaseStream?: boolean }) => {
      sessionSeqRef.current += 1;
      clearRestartTimer();
      clearSpeechCommitTimer();
      commitSpeechFnRef.current = null;
      manualListenRef.current = false;

      const rec = recognitionRef.current;
      recognitionRef.current = null;
      if (rec) {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        try {
          if (typeof rec.abort === "function") {
            rec.abort();
          } else {
            rec.stop();
          }
        } catch {}
      }

      stopVadLoopAndRecorderOnly();

      if (options?.cancelStt && sttAbortRef.current) {
        try {
          sttAbortRef.current.abort();
        } catch {}
        sttAbortRef.current = null;
        isTranscribingRef.current = false;
      }

      if (options?.releaseStream) {
        releasePersistentMicStream();
      }

      if (globalActiveOwnerId === ownerId) {
        globalActiveOwnerId = null;
        globalAbortOwnerFn = null;
      }
    },
    [
      clearRestartTimer,
      clearSpeechCommitTimer,
      ownerId,
      releasePersistentMicStream,
      stopVadLoopAndRecorderOnly,
    ]
  );

  const abortMicImmediately = useCallback(
    (options?: { cancelStt?: boolean; releaseStream?: boolean }) => {
      abortMicHardware(options);
      setIsListening(false);
      setLiveTranscript("");
      setMicLevel(0);
      if (options?.cancelStt) {
        setIsTranscribing(false);
      }
    },
    [abortMicHardware]
  );

  const dispatchCapturedSpeech = useCallback(
    (rawSpoken: string, continuousCall: boolean) => {
      const endEcho = getCompanionSpeechEchoState();
      if (endEcho.isBusySpeaking) return false;

      let spoken = rawSpoken.replace(/\s+/g, " ").trim();
      if (spoken && isLikelyAiEchoTranscript(spoken, endEcho.recentSpokenEntries)) {
        spoken = "";
      }
      useCompanionStore.getState().setListeningCue(false);
      if (!spoken) return false;

      onBeforeSendRef.current?.();
      if (onTranscriptRef.current) {
        void onTranscriptRef.current(spoken, continuousCall);
      } else {
        void sendChat(spoken, contextPayloadRef.current, {
          voiceCall: continuousCall,
        });
      }
      return true;
    },
    [sendChat]
  );

  const startListeningRef = useRef<(continuous: boolean) => void>(() => {});

  const scheduleSafeRestart = useCallback(
    (delayMs: number) => {
      const armTimer = (waitMs: number) => {
        clearRestartTimer();
        if (typeof window === "undefined") return;
        if (
          !isOwnerActiveRef.current ||
          !useCompanionStore.getState().voiceCallActive
        ) {
          return;
        }
        restartTimerRef.current = window.setTimeout(() => {
          restartTimerRef.current = null;
          if (
            !isOwnerActiveRef.current ||
            !useCompanionStore.getState().voiceCallActive ||
            isTranscribingRef.current
          ) {
            return;
          }
          const echoState = getCompanionSpeechEchoState();
          if (echoState.isBusySpeaking) {
            armTimer(220);
            return;
          }
          const elapsed = Date.now() - echoState.lastSpeechEndedAt;
          const baseGuard = shouldUseCloudVad()
            ? VAD_AEC_ECHO_GUARD_MS
            : POST_SPEECH_ECHO_GUARD_MS;
          const requiredGuard = bargeInRequestedRef.current
            ? BARGE_IN_ECHO_GUARD_MS
            : baseGuard;
          if (echoState.lastSpeechEndedAt > 0 && elapsed < requiredGuard) {
            armTimer(requiredGuard - elapsed + 30);
            return;
          }
          bargeInRequestedRef.current = false;
          startListeningRef.current(true);
        }, Math.max(60, Math.round(waitMs)));
      };

      armTimer(delayMs);
    },
    [clearRestartTimer, shouldUseCloudVad]
  );

  /**
   * Engine B: Universal Mobile Real-Time VAD + MediaRecorder -> /api/ai/stt
   * Works reliably on iOS Safari, iOS Chrome/Firefox, Android Chrome/Firefox/Samsung,
   * and as automatic failover if native Web Speech API fails or drops silently.
   */
  const startCloudVadListening = useCallback(
    async (continuousCall: boolean) => {
      if (typeof window === "undefined" || !isOwnerActiveRef.current) return;

      const echoState = getCompanionSpeechEchoState();
      if (echoState.isBusySpeaking) {
        if (continuousCall && useCompanionStore.getState().voiceCallActive) {
          scheduleSafeRestart(240);
        }
        return;
      }

      if (globalActiveOwnerId && globalActiveOwnerId !== ownerId) {
        try {
          globalAbortOwnerFn?.();
        } catch {}
      }

      abortMicImmediately({ cancelStt: false, releaseStream: false });
      setVoiceEngine("cloud_vad");
      setCallError(null);

      const mySession = sessionSeqRef.current;
      const stream = await ensurePersistentMicStream();
      if (mySession !== sessionSeqRef.current || !isOwnerActiveRef.current) {
        return;
      }
      if (!stream) {
        return;
      }

      // Double-check AI didn't start speaking while getUserMedia was resolving
      if (getCompanionSpeechEchoState().isBusySpeaking) {
        if (continuousCall && useCompanionStore.getState().voiceCallActive) {
          scheduleSafeRestart(240);
        }
        return;
      }

      const mimeType = pickBestRecorderMimeType();
      let recorder: MediaRecorder;
      try {
        recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);
      } catch {
        try {
          recorder = new MediaRecorder(stream);
        } catch {
          setCallError("Perangkat tidak mendukung perekaman audio mikrofon.");
          if (continuousCall) setVoiceCallActive(false);
          return;
        }
      }

      const chunks: Blob[] = [];
      let speechDetected = false;
      let speechActiveAccumMs = 0;
      let lastSpeechAtMs = 0;
      let lastFrameMs = performance.now();
      let lastLevelUiMs = 0;
      let noiseFloor = 0.014;
      let calibratingUntilMs = performance.now() + 340;
      let finalized = false;
      let forcedCommit = false;
      let discardOnStop = false;
      const startedAtMs = performance.now();

      const analyser = vadAnalyserRef.current;
      const timeDomainBuf = analyser
        ? new Uint8Array(analyser.fftSize)
        : null;

      const transcribeAudioBlob = async (blob: Blob) => {
        if (mySession !== sessionSeqRef.current) return;
        if (blob.size < 450) {
          if (
            continuousCall &&
            isOwnerActiveRef.current &&
            useCompanionStore.getState().voiceCallActive
          ) {
            scheduleSafeRestart(180);
          }
          return;
        }

        isTranscribingRef.current = true;
        setIsTranscribing(true);
        setLiveTranscript("Memproses suaramu…");

        const ctrl = new AbortController();
        sttAbortRef.current = ctrl;
        const timeoutId = window.setTimeout(() => ctrl.abort(), 14_000);

        try {
          const form = new FormData();
          const finalMime = blob.type || mimeType || "audio/webm";
          const ext = finalMime.includes("mp4") || finalMime.includes("m4a")
            ? "m4a"
            : finalMime.includes("ogg")
            ? "ogg"
            : "webm";
          form.append("audio", blob, `voice.${ext}`);
          form.append("lang", "id-ID");

          const res = await fetch("/api/ai/stt", {
            method: "POST",
            body: form,
            signal: ctrl.signal,
          });

          if (mySession !== sessionSeqRef.current) return;

          if (!res.ok) {
            // If server STT is unconfigured (503) and browser SpeechRecognition exists,
            // fall back automatically to native Web Speech API without interrupting the call!
            if (res.status === 503 && getSpeechRecognitionCtor()) {
              cloudVadUnavailableRef.current = true;
              isTranscribingRef.current = false;
              setIsTranscribing(false);
              setLiveTranscript("");
              releasePersistentMicStream();
              if (
                continuousCall &&
                isOwnerActiveRef.current &&
                useCompanionStore.getState().voiceCallActive
              ) {
                scheduleSafeRestart(180);
              }
              return;
            }
            const errBody = (await res.json().catch(() => ({}))) as {
              error?: string;
            };
            throw new Error(
              errBody.error || "Gagal mengubah suara menjadi teks."
            );
          }

          const data = (await res.json()) as { text?: string };
          const text = (data.text ?? "").trim();

          isTranscribingRef.current = false;
          setIsTranscribing(false);
          setLiveTranscript("");

          if (text) {
            const sent = dispatchCapturedSpeech(text, continuousCall);
            if (sent) return;
          }

          // Empty speech / background noise / filtered echo -> seamlessly resume listening
          if (
            continuousCall &&
            isOwnerActiveRef.current &&
            useCompanionStore.getState().voiceCallActive
          ) {
            scheduleSafeRestart(220);
          }
        } catch (err) {
          if (mySession !== sessionSeqRef.current) return;
          isTranscribingRef.current = false;
          setIsTranscribing(false);
          setLiveTranscript("");
          if (!(err instanceof DOMException && err.name === "AbortError")) {
            setCallError(
              err instanceof Error
                ? err.message
                : "Koneksi suara sempat terputus — mencoba mendengarkan lagi."
            );
          }
          if (
            continuousCall &&
            isOwnerActiveRef.current &&
            useCompanionStore.getState().voiceCallActive
          ) {
            scheduleSafeRestart(900);
          }
        } finally {
          window.clearTimeout(timeoutId);
          if (sttAbortRef.current === ctrl) {
            sttAbortRef.current = null;
          }
        }
      };

      const finishSegment = (mode: "commit" | "recycle") => {
        if (finalized) return;
        finalized = true;
        discardOnStop = mode === "recycle";
        if (mode === "commit") forcedCommit = true;

        if (vadRafRef.current !== null) {
          window.cancelAnimationFrame(vadRafRef.current);
          vadRafRef.current = null;
        }
        commitVadFnRef.current = null;
        setIsListening(false);
        setMicLevel(0);

        try {
          if (recorder.state !== "inactive") {
            recorder.stop();
          }
        } catch {
          if (
            mode === "recycle" &&
            continuousCall &&
            isOwnerActiveRef.current &&
            useCompanionStore.getState().voiceCallActive
          ) {
            scheduleSafeRestart(120);
          }
        }
      };

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };

      recorder.onerror = () => {
        if (mySession !== sessionSeqRef.current) return;
        finishSegment("recycle");
      };

      recorder.onstop = () => {
        if (mySession !== sessionSeqRef.current) return;
        if (mediaRecorderRef.current === recorder) {
          mediaRecorderRef.current = null;
        }
        if (globalActiveOwnerId === ownerId) {
          globalActiveOwnerId = null;
          globalAbortOwnerFn = null;
        }
        manualListenRef.current = false;
        setIsListening(false);
        setMicLevel(0);

        if (discardOnStop) {
          if (
            continuousCall &&
            isOwnerActiveRef.current &&
            useCompanionStore.getState().voiceCallActive
          ) {
            scheduleSafeRestart(100);
          }
          return;
        }

        const shouldSend = speechDetected || forcedCommit;
        if (!shouldSend || chunks.length === 0) {
          if (
            continuousCall &&
            isOwnerActiveRef.current &&
            useCompanionStore.getState().voiceCallActive
          ) {
            scheduleSafeRestart(220);
          }
          return;
        }

        const audioBlob = new Blob(chunks, {
          type: recorder.mimeType || mimeType || "audio/webm",
        });
        void transcribeAudioBlob(audioBlob);
      };

      mediaRecorderRef.current = recorder;
      commitVadFnRef.current = () => finishSegment("commit");
      globalActiveOwnerId = ownerId;
      globalAbortOwnerFn = () =>
        abortMicImmediately({ cancelStt: false, releaseStream: false });
      manualListenRef.current = !continuousCall;
      manualListenPendingRef.current = false;

      try {
        try {
          recorder.start(300);
        } catch {
          // Some older mobile Safari builds reject timeslice argument
          recorder.start();
        }
        setIsListening(true);
        useCompanionStore.getState().setListeningCue(true);
      } catch {
        mediaRecorderRef.current = null;
        commitVadFnRef.current = null;
        setIsListening(false);
        if (
          continuousCall &&
          isOwnerActiveRef.current &&
          useCompanionStore.getState().voiceCallActive
        ) {
          scheduleSafeRestart(600);
        }
        return;
      }

      const tickVad = () => {
        if (finalized || mySession !== sessionSeqRef.current) return;

        // Real-time half-duplex guard: abort immediately if Makima starts speaking
        if (getCompanionSpeechEchoState().isBusySpeaking) {
          abortMicImmediately({ cancelStt: false, releaseStream: false });
          return;
        }

        const now = performance.now();
        const dt = Math.min(120, Math.max(8, now - lastFrameMs));
        lastFrameMs = now;
        const elapsedMs = now - startedAtMs;

        if (analyser && timeDomainBuf) {
          analyser.getByteTimeDomainData(timeDomainBuf);
          let sumSq = 0;
          for (let i = 0; i < timeDomainBuf.length; i++) {
            const v = (timeDomainBuf[i] - 128) / 128;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / timeDomainBuf.length);

          // Adaptive room noise floor calibration during silence (never absorb immediate user speech!)
          if (now < calibratingUntilMs && rms < 0.048) {
            noiseFloor = Math.min(0.038, Math.max(0.008, noiseFloor * 0.85 + rms * 0.15));
          } else if (!speechDetected && rms < noiseFloor * 1.4) {
            noiseFloor = Math.min(0.038, Math.max(0.008, noiseFloor * 0.96 + rms * 0.04));
          }

          const startThreshold = Math.max(0.02, noiseFloor * 2.25);
          const sustainThreshold = Math.max(0.014, noiseFloor * 1.55);

          if (now - lastLevelUiMs >= 65) {
            lastLevelUiMs = now;
            const normalizedLvl = Math.max(
              0,
              Math.min(1, (rms - noiseFloor * 0.7) / 0.14)
            );
            setMicLevel(normalizedLvl);
          }

          if (!speechDetected) {
            if (rms >= startThreshold) {
              speechActiveAccumMs += dt;
              if (speechActiveAccumMs >= VAD_SPEECH_MIN_ACTIVE_MS) {
                speechDetected = true;
                lastSpeechAtMs = now;
                setLiveTranscript("Mendengarkan suaramu…");
              }
            } else {
              speechActiveAccumMs = Math.max(0, speechActiveAccumMs - dt * 0.6);
            }
          } else {
            if (rms >= sustainThreshold) {
              lastSpeechAtMs = now;
            } else if (now - lastSpeechAtMs >= VAD_SILENCE_COMMIT_MS) {
              finishSegment("commit");
              return;
            }
          }
        } else {
          // No AnalyserNode fallback -> commit after 6s or manual tap
          if (elapsedMs >= 6_000) {
            speechDetected = true;
            finishSegment("commit");
            return;
          }
        }

        if (speechDetected && elapsedMs >= VAD_MAX_UTTERANCE_MS) {
          finishSegment("commit");
          return;
        }

        if (!speechDetected && continuousCall && elapsedMs >= VAD_IDLE_RECYCLE_MS) {
          // Recycle idle buffer cleanly so pre-speech silence never bloats upload size
          finishSegment("recycle");
          return;
        }

        vadRafRef.current = window.requestAnimationFrame(tickVad);
      };

      calibratingUntilMs = performance.now() + 220;
      vadRafRef.current = window.requestAnimationFrame(tickVad);
    },
    [
      abortMicImmediately,
      dispatchCapturedSpeech,
      ensurePersistentMicStream,
      ownerId,
      releasePersistentMicStream,
      scheduleSafeRestart,
      setVoiceCallActive,
    ]
  );

  /**
   * Engine A: Enhanced Web Speech API with mobile silence-commit timer,
   * Android Chrome cumulative deduplication, and automatic failover to Engine B.
   */
  const startSpeechApiListening = useCallback(
    (continuousCall: boolean) => {
      if (typeof window === "undefined") return;
      if (!isOwnerActiveRef.current) return;

      const SpeechRec = getSpeechRecognitionCtor();
      if (!SpeechRec) {
        if (supportsMediaRecorderVad()) {
          void startCloudVadListening(continuousCall);
          return;
        }
        setCallError(
          "Browser ini belum mendukung mikrofon suara. Gunakan Chrome/Safari HTTPS untuk Mode Telepon."
        );
        if (continuousCall) setVoiceCallActive(false);
        return;
      }

      const echoState = getCompanionSpeechEchoState();
      if (echoState.isBusySpeaking) {
        if (continuousCall && useCompanionStore.getState().voiceCallActive) {
          scheduleSafeRestart(260);
        }
        return;
      }

      if (globalActiveOwnerId && globalActiveOwnerId !== ownerId) {
        try {
          globalAbortOwnerFn?.();
        } catch {}
      }

      abortMicImmediately({ cancelStt: false, releaseStream: false });
      setVoiceEngine("speech_api");
      setCallError(null);

      const mySession = sessionSeqRef.current;
      const startedAtMs = Date.now();
      const rec = new SpeechRec();
      rec.lang = "id-ID";
      rec.continuous = false;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      let finalCaptured = "";
      let lastInterimCaptured = "";
      let fatalMicError = false;
      let dispatched = false;
      let switchedToFallback = false;
      let gotAnyResult = false;

      const commitCapturedNow = () => {
        if (dispatched || mySession !== sessionSeqRef.current) return;
        const rawCandidate = (finalCaptured || lastInterimCaptured).trim();
        if (!rawCandidate) return;

        dispatched = true;
        clearSpeechCommitTimer();
        commitSpeechFnRef.current = null;

        // Cleanly stop recognition so mobile browser releases mic right away
        if (recognitionRef.current === rec) {
          recognitionRef.current = null;
        }
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        try {
          rec.stop();
        } catch {}

        if (globalActiveOwnerId === ownerId) {
          globalActiveOwnerId = null;
          globalAbortOwnerFn = null;
        }
        manualListenRef.current = false;
        setIsListening(false);
        setLiveTranscript("");
        setMicLevel(0);

        const sent = dispatchCapturedSpeech(rawCandidate, continuousCall);
        if (
          !sent &&
          continuousCall &&
          isOwnerActiveRef.current &&
          useCompanionStore.getState().voiceCallActive
        ) {
          scheduleSafeRestart(360);
        }
      };

      commitSpeechFnRef.current = commitCapturedNow;

      rec.onresult = (ev) => {
        if (dispatched || mySession !== sessionSeqRef.current) return;

        const liveEcho = getCompanionSpeechEchoState();
        if (liveEcho.isBusySpeaking) {
          abortMicImmediately({ cancelStt: false, releaseStream: false });
          return;
        }

        // Ignore residual speaker tail arriving immediately after speech ends
        if (
          !openedViaBargeInRef.current &&
          liveEcho.lastSpeechEndedAt > 0 &&
          Date.now() - liveEcho.lastSpeechEndedAt < 480 &&
          startedAtMs - liveEcho.lastSpeechEndedAt < 600
        ) {
          return;
        }

        const { finalized, preview, hasFinal } =
          extractSpeechRecognitionTranscript(ev.results);
        if (!preview) return;

        gotAnyResult = true;
        rapidEmptyExitsRef.current = 0;

        if (isLikelyAiEchoTranscript(preview, liveEcho.recentSpokenEntries)) {
          setLiveTranscript("");
          return;
        }

        setLiveTranscript(preview);
        setMicLevel(0.68);
        lastInterimCaptured = preview;
        if (
          finalized &&
          !isLikelyAiEchoTranscript(finalized, liveEcho.recentSpokenEntries)
        ) {
          finalCaptured = finalized;
        }

        // Active end-of-utterance timer: guarantees mobile browsers that never fire
        // `onend` after `onresult` STILL commit and send the user's message to AI!
        clearSpeechCommitTimer();
        const commitWaitMs = hasFinal
          ? SPEECH_FINAL_COMMIT_MS
          : SPEECH_INTERIM_COMMIT_MS;
        speechCommitTimerRef.current = window.setTimeout(() => {
          speechCommitTimerRef.current = null;
          commitCapturedNow();
        }, commitWaitMs);
      };

      rec.onerror = (ev) => {
        if (dispatched || mySession !== sessionSeqRef.current) return;
        const code = ev?.error ?? "";

        // If user already spoke valid words before a transient error (e.g. "aborted" / "network"),
        // commit those words instead of throwing them away!
        if (
          (finalCaptured || lastInterimCaptured).trim() &&
          code !== "not-allowed"
        ) {
          commitCapturedNow();
          return;
        }

        if (code === "not-allowed") {
          fatalMicError = true;
          setCallError(
            "Akses mikrofon ditolak. Izinkan mikrofon di browser untuk Mode Telepon."
          );
          if (continuousCall) setVoiceCallActive(false);
          setIsListening(false);
          setLiveTranscript("");
          return;
        }

        // Seamless mobile failover to Cloud VAD + /api/ai/stt on SpeechRecognition service failures!
        if (
          (code === "service-not-allowed" ||
            code === "network" ||
            code === "language-not-supported" ||
            code === "audio-capture") &&
          supportsMediaRecorderVad()
        ) {
          speechApiFailedRef.current = true;
          switchedToFallback = true;
          abortMicImmediately({ cancelStt: false, releaseStream: false });
          void startCloudVadListening(continuousCall);
          return;
        }

        if (code === "service-not-allowed" || code === "audio-capture") {
          fatalMicError = true;
          setCallError(
            "Mikrofon tidak dapat diakses browser ini. Pastikan izin mikrofon aktif dan dibuka lewat HTTPS."
          );
          if (continuousCall) setVoiceCallActive(false);
        }

        setIsListening(false);
        setLiveTranscript("");
      };

      rec.onend = () => {
        if (dispatched || switchedToFallback || mySession !== sessionSeqRef.current) {
          return;
        }
        clearSpeechCommitTimer();
        commitSpeechFnRef.current = null;
        if (recognitionRef.current === rec) {
          recognitionRef.current = null;
        }
        if (globalActiveOwnerId === ownerId) {
          globalActiveOwnerId = null;
          globalAbortOwnerFn = null;
        }
        manualListenRef.current = false;
        setIsListening(false);
        setLiveTranscript("");
        setMicLevel(0);

        if (fatalMicError) return;

        const candidate = (finalCaptured || lastInterimCaptured).trim();
        if (candidate) {
          dispatched = true;
          const sent = dispatchCapturedSpeech(candidate, continuousCall);
          if (sent) return;
        }

        // Mobile health check: if SpeechRecognition closes immediately (<1.2s) with zero results
        // twice in a row on a mobile browser, auto-upgrade to universal Cloud VAD + /api/ai/stt!
        const durationMs = Date.now() - startedAtMs;
        if (!gotAnyResult && durationMs < 1_200 && isMobileBrowser()) {
          rapidEmptyExitsRef.current += 1;
          if (rapidEmptyExitsRef.current >= 2 && supportsMediaRecorderVad()) {
            speechApiFailedRef.current = true;
            void startCloudVadListening(continuousCall);
            return;
          }
        }

        if (
          continuousCall &&
          isOwnerActiveRef.current &&
          useCompanionStore.getState().voiceCallActive
        ) {
          scheduleSafeRestart(360);
        }
      };

      recognitionRef.current = rec;
      globalActiveOwnerId = ownerId;
      globalAbortOwnerFn = () =>
        abortMicImmediately({ cancelStt: false, releaseStream: false });
      manualListenRef.current = !continuousCall;
      manualListenPendingRef.current = false;

      try {
        rec.start();
        setIsListening(true);
        useCompanionStore.getState().setListeningCue(true);
      } catch {
        recognitionRef.current = null;
        commitSpeechFnRef.current = null;
        if (globalActiveOwnerId === ownerId) {
          globalActiveOwnerId = null;
          globalAbortOwnerFn = null;
        }
        manualListenRef.current = false;
        setIsListening(false);

        if (isMobileBrowser() && supportsMediaRecorderVad()) {
          speechApiFailedRef.current = true;
          void startCloudVadListening(continuousCall);
          return;
        }

        if (
          continuousCall &&
          isOwnerActiveRef.current &&
          useCompanionStore.getState().voiceCallActive
        ) {
          scheduleSafeRestart(560);
        }
      }
    },
    [
      abortMicImmediately,
      clearSpeechCommitTimer,
      dispatchCapturedSpeech,
      ownerId,
      scheduleSafeRestart,
      setVoiceCallActive,
      startCloudVadListening,
    ]
  );

  const startListeningNow = useCallback(
    (continuousCall: boolean) => {
      if (typeof window === "undefined") return;
      if (!isOwnerActiveRef.current) return;

      if (window.isSecureContext === false) {
        setCallError(
          "Mikrofon diblokir karena alamat masih HTTP (bukan HTTPS). Buka aplikasi lewat HTTPS agar Mode Telepon bekerja di HP."
        );
        if (continuousCall) setVoiceCallActive(false);
        return;
      }

      if (shouldUseCloudVad()) {
        void startCloudVadListening(continuousCall);
      } else {
        startSpeechApiListening(continuousCall);
      }
    },
    [
      setVoiceCallActive,
      shouldUseCloudVad,
      startCloudVadListening,
      startSpeechApiListening,
    ]
  );

  useEffect(() => {
    startListeningRef.current = startListeningNow;
  }, [startListeningNow]);

  // Core Half-Duplex Reactive State Machine:
  // - Whenever Makima speaks / thinks / streams / plays TTS -> IMMEDIATELY pause/abort active listening.
  // - Whenever Makima finishes & call is active on this visible owner -> wait short echo guard, then open mic.
  useEffect(() => {
    if (!isOwnerActive || isAiBusy) {
      const hadActiveMic =
        recognitionRef.current !== null || mediaRecorderRef.current !== null;
      abortMicHardware({
        cancelStt: !isOwnerActive,
        releaseStream: !isOwnerActive && !voiceCallActive,
      });
      if (hadActiveMic) {
        Promise.resolve().then(() => {
          setIsListening(false);
          setLiveTranscript("");
          setMicLevel(0);
        });
      }
      return;
    }

    if (voiceCallActive) {
      requestWakeLock();
      if (
        recognitionRef.current !== null ||
        mediaRecorderRef.current !== null ||
        isTranscribingRef.current
      ) {
        return;
      }
      const echoState = getCompanionSpeechEchoState();
      const baseGuard = shouldUseCloudVad()
        ? VAD_AEC_ECHO_GUARD_MS
        : POST_SPEECH_ECHO_GUARD_MS;
      const guardMs = bargeInRequestedRef.current
        ? BARGE_IN_ECHO_GUARD_MS
        : baseGuard;
      const elapsed =
        echoState.lastSpeechEndedAt > 0
          ? Date.now() - echoState.lastSpeechEndedAt
          : guardMs;
      const waitMs = Math.max(90, guardMs - elapsed);
      scheduleSafeRestart(waitMs);
      return;
    }

    // Voice call is OFF: release screen wake lock and persistent mic stream
    releaseWakeLock();
    if (!manualListenPendingRef.current) {
      clearRestartTimer();
      if (!manualListenRef.current && !isTranscribingRef.current) {
        releasePersistentMicStream();
      }
    }
  }, [
    abortMicHardware,
    clearRestartTimer,
    isAiBusy,
    isOwnerActive,
    releasePersistentMicStream,
    releaseWakeLock,
    requestWakeLock,
    scheduleSafeRestart,
    shouldUseCloudVad,
    voiceCallActive,
  ]);

  // Mobile tab visibility recovery: resume audio & re-arm mic when user switches back to the call tab
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        isOwnerActiveRef.current &&
        useCompanionStore.getState().voiceCallActive
      ) {
        unlockCompanionAudioForMobile();
        requestWakeLock();
        if (
          !getCompanionSpeechEchoState().isBusySpeaking &&
          !recognitionRef.current &&
          !mediaRecorderRef.current &&
          !isTranscribingRef.current
        ) {
          scheduleSafeRestart(220);
        }
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [requestWakeLock, scheduleSafeRestart]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      releaseWakeLock();
      abortMicHardware({ cancelStt: true, releaseStream: true });
    };
  }, [abortMicHardware, releaseWakeLock]);

  const stopVoiceCall = useCallback(() => {
    releaseWakeLock();
    abortMicImmediately({ cancelStt: true, releaseStream: true });
    setCallError(null);
    setVoiceCallActive(false);
  }, [abortMicImmediately, releaseWakeLock, setVoiceCallActive]);

  const startVoiceCall = useCallback((): boolean => {
    // 1. MUST unlock mobile AudioContext + HTMLAudioElement synchronously inside the tap gesture!
    unlockCompanionAudioForMobile();

    if (typeof window !== "undefined" && window.isSecureContext === false) {
      setCallError(
        "Mikrofon diblokir browser karena halaman dibuka lewat HTTP. Gunakan link HTTPS (Vercel/tunnel) agar Mode Telepon bekerja di HP."
      );
      return false;
    }

    const hasSpeechApi = Boolean(getSpeechRecognitionCtor());
    const hasCloudVad = supportsMediaRecorderVad();

    if (!hasSpeechApi && !hasCloudVad) {
      setCallError(
        "Browser ini belum mendukung mikrofon otomatis — kamu tetap bisa mengetik di kolom obrolan live."
      );
      return false;
    }

    abortMicImmediately({ cancelStt: true, releaseStream: false });
    setCallError(null);
    bargeInRequestedRef.current = false;
    openedViaBargeInRef.current = false;
    rapidEmptyExitsRef.current = 0;

    // 2. On iOS or browsers using Cloud VAD, request the persistent mic stream RIGHT INSIDE the user gesture
    //    so mobile Safari/Chrome grants permission cleanly and never blocks restarting after Makima speaks!
    if (shouldUseCloudVad()) {
      setVoiceEngine("cloud_vad");
      void ensurePersistentMicStream();
    } else {
      setVoiceEngine("speech_api");
    }

    setVoiceCallActive(true);
    requestWakeLock();

    if (onStartCallRef.current) {
      onStartCallRef.current();
    } else {
      // speakText sets `isSpeaking = true` synchronously -> mic waits cleanly until greeting finishes!
      void useCompanionStore
        .getState()
        .speakText(greetingText, "affectionate", {
          priority: "critical",
          suppressPendingDrain: true,
        });
    }
    return true;
  }, [
    abortMicImmediately,
    ensurePersistentMicStream,
    greetingText,
    requestWakeLock,
    setVoiceCallActive,
    shouldUseCloudVad,
  ]);

  const toggleVoiceCall = useCallback(() => {
    unlockCompanionAudioForMobile();
    playTick();
    if (useCompanionStore.getState().voiceCallActive) {
      stopVoiceCall();
      return;
    }
    startVoiceCall();
  }, [startVoiceCall, stopVoiceCall]);

  /** Immediately flush & send whatever the user has spoken so far (great for noisy mobile rooms!) */
  const commitNow = useCallback(() => {
    unlockCompanionAudioForMobile();
    if (commitSpeechFnRef.current) {
      commitSpeechFnRef.current();
      return;
    }
    if (commitVadFnRef.current) {
      commitVadFnRef.current();
      return;
    }
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {
        abortMicImmediately({ cancelStt: false, releaseStream: false });
      }
    }
  }, [abortMicImmediately]);

  const bargeIn = useCallback(() => {
    unlockCompanionAudioForMobile();
    bargeInRequestedRef.current = true;
    openedViaBargeInRef.current = true;
    abortMicImmediately({ cancelStt: true, releaseStream: false });
    stopVoice();
    playTick();
    if (shouldUseCloudVad()) {
      void ensurePersistentMicStream();
    }
    scheduleSafeRestart(BARGE_IN_ECHO_GUARD_MS);
  }, [
    abortMicImmediately,
    ensurePersistentMicStream,
    scheduleSafeRestart,
    shouldUseCloudVad,
    stopVoice,
  ]);

  const toggleMic = useCallback(() => {
    unlockCompanionAudioForMobile();

    if (typeof window !== "undefined" && window.isSecureContext === false) {
      setCallError(
        "Mikrofon diblokir karena halaman masih HTTP. Buka lewat HTTPS agar suara bisa dikirim."
      );
      return;
    }

    if (isListening) {
      // Stop gracefully & immediately commit/send what the user just spoke!
      commitNow();
      return;
    }

    const wasAudioPlaying = getCompanionSpeechEchoState().isBusySpeaking;
    abortMicImmediately({ cancelStt: true, releaseStream: false });
    stopVoice();
    playTick();

    const continuous = useCompanionStore.getState().voiceCallActive;
    if (continuous) {
      bargeInRequestedRef.current = true;
      openedViaBargeInRef.current = true;
      if (shouldUseCloudVad()) {
        void ensurePersistentMicStream();
      }
      scheduleSafeRestart(wasAudioPlaying ? BARGE_IN_ECHO_GUARD_MS : 100);
      return;
    }

    if (shouldUseCloudVad()) {
      void ensurePersistentMicStream();
    }

    // Manual push-to-talk: wait briefly if we just stopped Makima's audio so speaker tail clears
    if (wasAudioPlaying) {
      openedViaBargeInRef.current = true;
      manualListenPendingRef.current = true;
      restartTimerRef.current = window.setTimeout(() => {
        restartTimerRef.current = null;
        manualListenPendingRef.current = false;
        startListeningRef.current(false);
      }, BARGE_IN_ECHO_GUARD_MS);
    } else {
      openedViaBargeInRef.current = false;
      startListeningNow(false);
    }
  }, [
    abortMicImmediately,
    commitNow,
    ensurePersistentMicStream,
    isListening,
    scheduleSafeRestart,
    shouldUseCloudVad,
    startListeningNow,
    stopVoice,
  ]);

  const clearCallError = useCallback(() => setCallError(null), []);

  const effectiveIsListening =
    isOwnerActive && !isAiBusy && !isTranscribing && isListening;
  const effectiveLiveTranscript =
    isOwnerActive && !isAiBusy ? liveTranscript : "";
  const effectiveIsEchoGuarding =
    isOwnerActive &&
    voiceCallActive &&
    !isAiBusy &&
    !isTranscribing &&
    !effectiveIsListening &&
    !callError;

  return {
    isListening: effectiveIsListening,
    isTranscribing: isOwnerActive && isTranscribing,
    isEchoGuarding: effectiveIsEchoGuarding,
    liveTranscript: effectiveLiveTranscript,
    micLevel: effectiveIsListening ? micLevel : 0,
    voiceEngine,
    callError,
    toggleVoiceCall,
    startVoiceCall,
    stopVoiceCall,
    toggleMic,
    commitNow,
    bargeIn,
    clearCallError,
  };
}
