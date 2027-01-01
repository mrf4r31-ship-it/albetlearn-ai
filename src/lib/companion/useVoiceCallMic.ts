"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  getCompanionSpeechEchoState,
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

/**
 * Post-speech acoustic echo guard (ms):
 * Waits after WebAudio / HTMLAudio / WebSpeech `onended` so OS audio buffers,
 * laptop/Bluetooth speakers, and room reverberation decay before reopening the mic.
 */
export const POST_SPEECH_ECHO_GUARD_MS = 950;

/** Short buffer-flush settle when user explicitly taps Barge-In ("Potong & Bicara") */
export const BARGE_IN_ECHO_GUARD_MS = 280;

/** Window (ms) after Makima finishes speaking during which residual echo text is filtered */
const ECHO_TEXT_WINDOW_MS = 5_500;

/** Global single-owner microphone lock so Makima2DStage and MakimaAiStudio never collide */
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
    (entry) => entry.text.trim().length > 0 && nowMs - entry.endedAt <= ECHO_TEXT_WINDOW_MS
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

  // 2. Short tail echo (2+ words, >=6 chars) captured right after Makima stopped speaking
  const newestAgeMs = Math.min(...normalizedEntries.map((e) => e.ageMs));
  if (
    newestAgeMs <= 2_600 &&
    tWords.length >= 2 &&
    normT.length >= 6 &&
    normalizedEntries.some((e) => e.ageMs <= 2_600 && e.norm.includes(normT))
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
  if (tWords.length >= 3 && matchedCount >= 2 && ratio >= 0.6) {
    return true;
  }
  if (
    tWords.length === 2 &&
    newestAgeMs <= 2_400 &&
    matchedCount === 2 &&
    checkWords.some((w) => w.length >= 4)
  ) {
    return true;
  }

  return false;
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
  isEchoGuarding: boolean;
  liveTranscript: string;
  callError: string | null;
  toggleVoiceCall: () => void;
  startVoiceCall: () => boolean;
  stopVoiceCall: () => void;
  toggleMic: () => void;
  bargeIn: () => void;
  clearCallError: () => void;
}

function getSpeechRecognitionCtor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

/**
 * Shared half-duplex Voice Call & Mic controller for Makima.
 * Guarantees Makima's own TTS voice NEVER enters the phone call microphone:
 * 1. Immediately aborts SpeechRecognition whenever Makima is thinking, streaming, or speaking.
 * 2. Waits for a post-speech acoustic echo guard (~950ms) before reopening the mic.
 * 3. Enforces a global single-owner lock across floating Makima and AI Studio.
 * 4. Drops any residual speaker echo whose transcript matches Makima's recent speech.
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
  const [liveTranscript, setLiveTranscript] = useState("");
  const [callError, setCallError] = useState<string | null>(null);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const restartTimerRef = useRef<number | null>(null);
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

  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  /**
   * Pure external-system abort (no synchronous setState, safe inside effects):
   * Hard-aborts any active SpeechRecognition session without allowing buffered
   * audio (e.g. Makima's speaker output) to flush into `onresult` or `onend`.
   */
  const abortMicHardware = useCallback(() => {
    sessionSeqRef.current += 1;
    clearRestartTimer();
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

    if (globalActiveOwnerId === ownerId) {
      globalActiveOwnerId = null;
      globalAbortOwnerFn = null;
    }
  }, [clearRestartTimer, ownerId]);

  const abortMicImmediately = useCallback(() => {
    abortMicHardware();
    setIsListening(false);
    setLiveTranscript("");
  }, [abortMicHardware]);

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
            !useCompanionStore.getState().voiceCallActive
          ) {
            return;
          }
          const echoState = getCompanionSpeechEchoState();
          if (echoState.isBusySpeaking) {
            // Audio engine (e.g. WebSpeech) still draining -> wait briefly and recheck
            armTimer(260);
            return;
          }
          const elapsed = Date.now() - echoState.lastSpeechEndedAt;
          const requiredGuard = bargeInRequestedRef.current
            ? BARGE_IN_ECHO_GUARD_MS
            : POST_SPEECH_ECHO_GUARD_MS;
          if (echoState.lastSpeechEndedAt > 0 && elapsed < requiredGuard) {
            armTimer(requiredGuard - elapsed + 40);
            return;
          }
          bargeInRequestedRef.current = false;
          startListeningRef.current(true);
        }, Math.max(80, Math.round(waitMs)));
      };

      armTimer(delayMs);
    },
    [clearRestartTimer]
  );

  const startListeningNow = useCallback(
    (continuousCall: boolean) => {
      if (typeof window === "undefined") return;
      if (!isOwnerActiveRef.current) return;

      const SpeechRec = getSpeechRecognitionCtor();
      if (!SpeechRec) {
        setCallError(
          "Browser ini belum mendukung mikrofon suara. Gunakan Chrome/Edge untuk Mode Telepon."
        );
        if (continuousCall) setVoiceCallActive(false);
        return;
      }

      // Hard gate: NEVER open the mic while Makima is speaking, thinking, or draining audio
      const echoState = getCompanionSpeechEchoState();
      if (echoState.isBusySpeaking) {
        if (continuousCall && useCompanionStore.getState().voiceCallActive) {
          scheduleSafeRestart(320);
        }
        return;
      }

      // Release any other component that currently owns the global microphone
      if (globalActiveOwnerId && globalActiveOwnerId !== ownerId) {
        try {
          globalAbortOwnerFn?.();
        } catch {}
      }

      abortMicImmediately();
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

      rec.onresult = (ev) => {
        if (mySession !== sessionSeqRef.current) return;

        // Real-time half-duplex guard: if Makima started speaking mid-listen, abort immediately
        const liveEcho = getCompanionSpeechEchoState();
        if (liveEcho.isBusySpeaking) {
          abortMicImmediately();
          return;
        }

        // Ignore residual speaker audio arriving within the immediate post-speech tail
        // (bypassed when user explicitly clicked Barge-In)
        if (
          !openedViaBargeInRef.current &&
          liveEcho.lastSpeechEndedAt > 0 &&
          Date.now() - liveEcho.lastSpeechEndedAt < 650 &&
          startedAtMs - liveEcho.lastSpeechEndedAt < 750
        ) {
          return;
        }

        let interim = "";
        let finalized = "";
        for (let i = 0; i < ev.results.length; i++) {
          const item = ev.results[i];
          const text = item?.[0]?.transcript ?? "";
          if (item?.isFinal) finalized += text;
          else interim += text;
        }

        const preview = (finalized + " " + interim).trim();
        if (!preview) return;

        // Filter out residual speaker echo matching Makima's own recent voice
        if (isLikelyAiEchoTranscript(preview, liveEcho.recentSpokenEntries)) {
          setLiveTranscript("");
          return;
        }

        setLiveTranscript(preview);
        if (!isLikelyAiEchoTranscript(preview, liveEcho.recentSpokenEntries)) {
          lastInterimCaptured = preview;
        }
        const cleanFinal = finalized.trim();
        if (
          cleanFinal &&
          !isLikelyAiEchoTranscript(cleanFinal, liveEcho.recentSpokenEntries)
        ) {
          finalCaptured = cleanFinal;
        }
      };

      rec.onerror = (ev) => {
        if (mySession !== sessionSeqRef.current) return;
        const code = ev?.error ?? "";
        if (
          code === "not-allowed" ||
          code === "service-not-allowed" ||
          code === "audio-capture"
        ) {
          fatalMicError = true;
          setCallError(
            "Akses mikrofon ditolak atau tidak ditemukan. Izinkan mikrofon di browser untuk Mode Telepon."
          );
          if (continuousCall) {
            setVoiceCallActive(false);
          }
        }
        setIsListening(false);
        setLiveTranscript("");
      };

      rec.onend = () => {
        if (mySession !== sessionSeqRef.current) return;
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

        if (fatalMicError) return;

        const endEcho = getCompanionSpeechEchoState();
        // If Makima is speaking/busy right now, discard anything captured during overlap
        if (endEcho.isBusySpeaking) {
          return;
        }

        let spoken = (finalCaptured || lastInterimCaptured).trim();
        if (spoken && isLikelyAiEchoTranscript(spoken, endEcho.recentSpokenEntries)) {
          spoken = "";
        }
        useCompanionStore.getState().setListeningCue(false);

        if (spoken) {
          onBeforeSendRef.current?.();
          if (onTranscriptRef.current) {
            void onTranscriptRef.current(spoken, continuousCall);
          } else {
            void sendChat(spoken, contextPayloadRef.current, {
              voiceCall: continuousCall,
            });
          }
          return;
        }

        // No speech (or dropped echo) during continuous call -> safely reopen mic
        if (
          continuousCall &&
          isOwnerActiveRef.current &&
          useCompanionStore.getState().voiceCallActive
        ) {
          scheduleSafeRestart(520);
        }
      };

      recognitionRef.current = rec;
      globalActiveOwnerId = ownerId;
      globalAbortOwnerFn = abortMicImmediately;
      manualListenRef.current = !continuousCall;
      manualListenPendingRef.current = false;

      try {
        rec.start();
        setIsListening(true);
        useCompanionStore.getState().setListeningCue(true);
      } catch {
        recognitionRef.current = null;
        if (globalActiveOwnerId === ownerId) {
          globalActiveOwnerId = null;
          globalAbortOwnerFn = null;
        }
        manualListenRef.current = false;
        setIsListening(false);
        if (
          continuousCall &&
          isOwnerActiveRef.current &&
          useCompanionStore.getState().voiceCallActive
        ) {
          scheduleSafeRestart(700);
        }
      }
    },
    [
      abortMicImmediately,
      ownerId,
      scheduleSafeRestart,
      sendChat,
      setVoiceCallActive,
    ]
  );

  useEffect(() => {
    startListeningRef.current = startListeningNow;
  }, [startListeningNow]);

  // Core Half-Duplex Reactive State Machine:
  // - Whenever Makima speaks / thinks / streams / plays TTS -> IMMEDIATELY abort mic hardware.
  // - Whenever Makima finishes & call is active on this visible owner -> wait echo guard, then open mic.
  useEffect(() => {
    if (!isOwnerActive || isAiBusy) {
      const hadRec = recognitionRef.current !== null;
      abortMicHardware();
      if (hadRec) {
        Promise.resolve().then(() => {
          setIsListening(false);
          setLiveTranscript("");
        });
      }
      return;
    }

    if (voiceCallActive) {
      if (recognitionRef.current !== null) return;
      const echoState = getCompanionSpeechEchoState();
      const guardMs = bargeInRequestedRef.current
        ? BARGE_IN_ECHO_GUARD_MS
        : POST_SPEECH_ECHO_GUARD_MS;
      const elapsed =
        echoState.lastSpeechEndedAt > 0
          ? Date.now() - echoState.lastSpeechEndedAt
          : guardMs;
      const waitMs = Math.max(120, guardMs - elapsed);
      scheduleSafeRestart(waitMs);
      return;
    }

    // Voice call is OFF: clear any leftover continuous restart timers without cancelling an explicit manual push-to-talk
    if (!manualListenPendingRef.current) {
      clearRestartTimer();
    }
  }, [
    abortMicHardware,
    clearRestartTimer,
    isAiBusy,
    isOwnerActive,
    scheduleSafeRestart,
    voiceCallActive,
  ]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      abortMicHardware();
    };
  }, [abortMicHardware]);

  const stopVoiceCall = useCallback(() => {
    abortMicImmediately();
    setCallError(null);
    setVoiceCallActive(false);
  }, [abortMicImmediately, setVoiceCallActive]);

  const startVoiceCall = useCallback((): boolean => {
    if (!getSpeechRecognitionCtor()) {
      setCallError(
        "Browser ini belum mendukung mikrofon otomatis — kamu tetap bisa mengetik di kolom obrolan live."
      );
      return false;
    }

    abortMicImmediately();
    setCallError(null);
    bargeInRequestedRef.current = false;
    setVoiceCallActive(true);
    if (onStartCallRef.current) {
      onStartCallRef.current();
    } else {
      // speakText sets `isSpeaking = true` synchronously -> mic stays strictly muted until
      // greeting finishes + POST_SPEECH_ECHO_GUARD_MS (950ms) acoustic decay!
      void useCompanionStore
        .getState()
        .speakText(greetingText, "affectionate", {
          priority: "critical",
          suppressPendingDrain: true,
        });
    }
    return true;
  }, [abortMicImmediately, greetingText, setVoiceCallActive]);

  const toggleVoiceCall = useCallback(() => {
    playTick();
    if (useCompanionStore.getState().voiceCallActive) {
      stopVoiceCall();
      return;
    }
    startVoiceCall();
  }, [startVoiceCall, stopVoiceCall]);

  const bargeIn = useCallback(() => {
    bargeInRequestedRef.current = true;
    openedViaBargeInRef.current = true;
    abortMicImmediately();
    stopVoice();
    playTick();
    // Wait a brief 280ms for speaker audio buffer flush, then open mic
    scheduleSafeRestart(BARGE_IN_ECHO_GUARD_MS);
  }, [abortMicImmediately, scheduleSafeRestart, stopVoice]);

  const toggleMic = useCallback(() => {
    if (isListening) {
      // Stop gracefully so browser finalizes what the user just said
      const rec = recognitionRef.current;
      try {
        rec?.stop();
      } catch {
        abortMicImmediately();
      }
      setIsListening(false);
      return;
    }

    const wasAudioPlaying = getCompanionSpeechEchoState().isBusySpeaking;
    abortMicImmediately();
    stopVoice();
    playTick();

    const continuous = useCompanionStore.getState().voiceCallActive;
    if (continuous) {
      bargeInRequestedRef.current = true;
      openedViaBargeInRef.current = true;
      scheduleSafeRestart(wasAudioPlaying ? BARGE_IN_ECHO_GUARD_MS : 120);
      return;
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
    isListening,
    scheduleSafeRestart,
    startListeningNow,
    stopVoice,
  ]);

  const clearCallError = useCallback(() => setCallError(null), []);

  const effectiveIsListening = isOwnerActive && !isAiBusy && isListening;
  const effectiveLiveTranscript =
    isOwnerActive && !isAiBusy ? liveTranscript : "";
  const effectiveIsEchoGuarding =
    isOwnerActive &&
    voiceCallActive &&
    !isAiBusy &&
    !effectiveIsListening &&
    !callError;

  return {
    isListening: effectiveIsListening,
    isEchoGuarding: effectiveIsEchoGuarding,
    liveTranscript: effectiveLiveTranscript,
    callError,
    toggleVoiceCall,
    startVoiceCall,
    stopVoiceCall,
    toggleMic,
    bargeIn,
    clearCallError,
  };
}
