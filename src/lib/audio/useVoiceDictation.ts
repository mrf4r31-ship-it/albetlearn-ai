"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  extractSpeechRecognitionTranscript,
  type BrowserSpeechRecognition,
} from "@/lib/companion/useVoiceCallMic";

function getSpeechRecCtor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function isMobileClient(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod|Android|Mobile|SamsungBrowser/i.test(ua)) return true;
  return navigator.platform === "MacIntel" && (navigator.maxTouchPoints ?? 0) > 1;
}

function supportsRecorder(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  return Boolean(
    navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === "function" &&
      typeof window.MediaRecorder !== "undefined"
  );
}

function pickRecorderMime(): string {
  if (typeof window === "undefined" || typeof window.MediaRecorder === "undefined") {
    return "";
  }
  if (typeof window.MediaRecorder.isTypeSupported !== "function") return "";
  for (const m of [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4;codecs=mp4a.40.2",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ]) {
    try {
      if (window.MediaRecorder.isTypeSupported(m)) return m;
    } catch {}
  }
  return "";
}

export interface UseVoiceDictationOptions {
  lang?: string;
  continuous?: boolean;
  onFinalText: (text: string) => void;
  onInterimText?: (text: string) => void;
  onError?: (message: string) => void;
}

export interface UseVoiceDictationResult {
  isListening: boolean;
  isTranscribing: boolean;
  supported: boolean;
  start: () => void;
  stop: () => void;
  toggle: () => void;
}

/**
 * Unified, mobile-safe dictation hook for TutorChatSidebar, FeynmanTutor, and QuickCaptureTab.
 * Uses native Web Speech API on desktop Chrome/Edge and MediaRecorder + `/api/ai/stt`
 * on mobile browsers or browsers without SpeechRecognition, with clean unmount release.
 */
export function useVoiceDictation({
  lang = "id-ID",
  continuous = false,
  onFinalText,
  onInterimText,
  onError,
}: UseVoiceDictationOptions): UseVoiceDictationResult {
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);

  const recRef = useRef<BrowserSpeechRecognition | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sessionSeqRef = useRef(0);
  const onFinalRef = useRef(onFinalText);
  const onInterimRef = useRef(onInterimText);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onFinalRef.current = onFinalText;
  }, [onFinalText]);

  useEffect(() => {
    onInterimRef.current = onInterimText;
  }, [onInterimText]);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const releaseStream = useCallback(() => {
    if (streamRef.current) {
      for (const t of streamRef.current.getTracks()) {
        try {
          t.stop();
        } catch {}
      }
      streamRef.current = null;
    }
  }, []);

  const hardAbort = useCallback(() => {
    sessionSeqRef.current += 1;
    if (recRef.current) {
      const rec = recRef.current;
      recRef.current = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.abort?.();
      } catch {
        try {
          rec.stop();
        } catch {}
      }
    }
    if (recorderRef.current) {
      const mr = recorderRef.current;
      recorderRef.current = null;
      mr.ondataavailable = null;
      mr.onstop = null;
      mr.onerror = null;
      try {
        if (mr.state !== "inactive") mr.stop();
      } catch {}
    }
    if (abortRef.current) {
      try {
        abortRef.current.abort();
      } catch {}
      abortRef.current = null;
    }
    releaseStream();
    setIsListening(false);
    setIsTranscribing(false);
    onInterimRef.current?.("");
  }, [releaseStream]);

  useEffect(() => {
    return () => {
      hardAbort();
    };
  }, [hardAbort]);

  const startRecorderMode = useCallback(async () => {
    if (!supportsRecorder()) {
      onErrorRef.current?.(
        "Browser ini belum mendukung rekaman mikrofon. Silakan ketik langsung."
      );
      return;
    }

    const mySession = ++sessionSeqRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      if (mySession !== sessionSeqRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;

      const mime = pickRecorderMime();
      const mr = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
      const chunks: Blob[] = [];

      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      mr.onerror = () => {
        if (mySession !== sessionSeqRef.current) return;
        releaseStream();
        recorderRef.current = null;
        setIsListening(false);
        onErrorRef.current?.("Rekaman suara terhenti. Coba lagi atau ketik langsung.");
      };

      mr.onstop = async () => {
        if (mySession !== sessionSeqRef.current) return;
        recorderRef.current = null;
        releaseStream();
        setIsListening(false);
        onInterimRef.current?.("");

        if (chunks.length === 0) return;
        const blob = new Blob(chunks, {
          type: mr.mimeType || mime || "audio/webm",
        });
        if (blob.size < 400) return;

        setIsTranscribing(true);
        const ctrl = new AbortController();
        abortRef.current = ctrl;
        const timeoutId = window.setTimeout(() => ctrl.abort(), 14_000);
        try {
          const form = new FormData();
          const ext = blob.type.includes("mp4") || blob.type.includes("m4a")
            ? "m4a"
            : blob.type.includes("ogg")
            ? "ogg"
            : "webm";
          form.append("audio", blob, `dictation.${ext}`);
          form.append("lang", lang);

          const res = await fetch("/api/ai/stt", {
            method: "POST",
            body: form,
            signal: ctrl.signal,
          });
          if (mySession !== sessionSeqRef.current) return;
          if (!res.ok) {
            throw new Error("Gagal mengubah suara menjadi teks.");
          }
          const data = (await res.json()) as { text?: string };
          const text = (data.text ?? "").trim();
          if (text) {
            onFinalRef.current(text);
          }
        } catch (err) {
          if (mySession !== sessionSeqRef.current) return;
          if (!(err instanceof DOMException && err.name === "AbortError")) {
            onErrorRef.current?.(
              err instanceof Error
                ? err.message
                : "Gagal memproses suara. Silakan ketik langsung."
            );
          }
        } finally {
          window.clearTimeout(timeoutId);
          if (abortRef.current === ctrl) abortRef.current = null;
          setIsTranscribing(false);
        }
      };

      recorderRef.current = mr;
      try {
        mr.start(300);
      } catch {
        mr.start();
      }
      setIsListening(true);
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        onErrorRef.current?.(
          "Izin mikrofon ditolak browser. Aktifkan izin mikrofon atau ketik langsung."
        );
      } else {
        onErrorRef.current?.("Gagal mengakses mikrofon perangkat.");
      }
      releaseStream();
      setIsListening(false);
    }
  }, [lang, releaseStream]);

  const start = useCallback(() => {
    if (typeof window === "undefined") return;
    if (window.isSecureContext === false) {
      onErrorRef.current?.(
        "Mikrofon memerlukan koneksi HTTPS. Buka halaman lewat HTTPS atau ketik langsung."
      );
      return;
    }

    hardAbort();

    const SpeechCtor = getSpeechRecCtor();
    const useRecorder =
      supportsRecorder() && (!SpeechCtor || isMobileClient());

    if (useRecorder) {
      void startRecorderMode();
      return;
    }

    if (!SpeechCtor) {
      onErrorRef.current?.(
        "Browser ini belum mendukung input mikrofon. Gunakan Chrome/Safari HTTPS atau ketik langsung."
      );
      return;
    }

    const mySession = ++sessionSeqRef.current;
    try {
      const rec = new SpeechCtor();
      rec.lang = lang;
      rec.continuous = continuous;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      let committedLength = 0;
      let latestPreview = "";

      rec.onresult = (ev) => {
        if (mySession !== sessionSeqRef.current) return;
        const { finalized, interim, preview } =
          extractSpeechRecognitionTranscript(ev.results);
        latestPreview = preview;
        if (continuous) {
          if (finalized.length > committedLength) {
            const delta = finalized.slice(committedLength).trim();
            committedLength = finalized.length;
            if (delta) onFinalRef.current(delta);
          }
          onInterimRef.current?.(interim);
        } else {
          onInterimRef.current?.(preview);
        }
      };

      rec.onerror = (ev) => {
        if (mySession !== sessionSeqRef.current) return;
        const code = ev?.error ?? "";
        if (code === "not-allowed") {
          onErrorRef.current?.(
            "Izin mikrofon ditolak browser. Aktifkan izin mikrofon atau ketik langsung."
          );
        } else if (
          (code === "service-not-allowed" || code === "network") &&
          supportsRecorder()
        ) {
          hardAbort();
          void startRecorderMode();
          return;
        } else if (code && code !== "aborted" && code !== "no-speech") {
          onErrorRef.current?.(`Pengenalan suara terhenti (${code}).`);
        }
        setIsListening(false);
        onInterimRef.current?.("");
      };

      rec.onend = () => {
        if (mySession !== sessionSeqRef.current) return;
        recRef.current = null;
        setIsListening(false);
        onInterimRef.current?.("");
        if (!continuous && latestPreview.trim()) {
          onFinalRef.current(latestPreview.trim());
        }
      };

      recRef.current = rec;
      rec.start();
      setIsListening(true);
    } catch {
      if (supportsRecorder()) {
        void startRecorderMode();
      } else {
        onErrorRef.current?.("Gagal mengaktifkan mikrofon. Gunakan input teks.");
        setIsListening(false);
      }
    }
  }, [continuous, hardAbort, lang, startRecorderMode]);

  const stop = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try {
        recorderRef.current.stop();
      } catch {
        hardAbort();
      }
      return;
    }
    if (recRef.current) {
      try {
        recRef.current.stop();
      } catch {
        hardAbort();
      }
      return;
    }
    setIsListening(false);
  }, [hardAbort]);

  const toggle = useCallback(() => {
    if (isListening) stop();
    else start();
  }, [isListening, start, stop]);

  const supported =
    typeof window !== "undefined" &&
    (Boolean(getSpeechRecCtor()) || supportsRecorder());

  return {
    isListening,
    isTranscribing,
    supported,
    start,
    stop,
    toggle,
  };
}
