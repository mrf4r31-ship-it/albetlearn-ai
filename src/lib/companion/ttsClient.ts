"use client";

import {
  normalizeForSpeech,
  type SpeechTone,
  type VoiceStyleMode,
  type VoiceStylePreset,
} from "@/lib/companion/makimaPersona";
import {
  humanizeIndonesianTTS,
  resolveVoiceVibePreset,
} from "@/lib/companion/ttsProsody";

const DB_NAME = "AlbetLearnTtsCache";
const STORE_NAME = "clips";
const MAX_CACHED_CLIPS = 120;

let staticAudioMapCache: Record<string, string> | null = null;
let staticAudioMapPromise: Promise<Record<string, string>> | null = null;
let clientGeminiCooldownUntil = 0;
const memoryClipCache = new Map<string, Blob>();
const MAX_MEMORY_CLIPS = 32;
// Deduplicate concurrent prefetch + live playback requests for the exact same clip
const inFlightTtsRequests = new Map<string, Promise<ServerTtsResult>>();

let globalAudioToken = 0;
let activeGlobalAudioStop: (() => void) | null = null;

export function clearClientGeminiCooldown(): void {
  clientGeminiCooldownUntil = 0;
}

/**
 * Hard single-voice lock: immediately terminates any currently decoding or playing
 * WebAudio source AND cancels browser Web Speech so two voices can NEVER collide.
 */
export function stopAllGlobalTtsAudio(): void {
  globalAudioToken += 1;
  if (activeGlobalAudioStop) {
    const stopFn = activeGlobalAudioStop;
    activeGlobalAudioStop = null;
    try {
      stopFn();
    } catch {}
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {}
  }
}

function saveMemoryClip(key: string, blob: Blob): void {
  if (memoryClipCache.has(key)) memoryClipCache.delete(key);
  memoryClipCache.set(key, blob);
  if (memoryClipCache.size > MAX_MEMORY_CLIPS) {
    const oldest = memoryClipCache.keys().next().value;
    if (oldest) memoryClipCache.delete(oldest);
  }
}

/**
 * Layer 1: Optional Static Audio Bank (`public/audio/makima/audio-map.json`).
 * Fetched ONCE per session (guaranteed 200 OK, 0 404).
 */
export function loadStaticAudioMap(): Promise<Record<string, string>> {
  if (staticAudioMapCache) return Promise.resolve(staticAudioMapCache);
  if (staticAudioMapPromise) return staticAudioMapPromise;
  staticAudioMapPromise = fetch("/audio/makima/audio-map.json", {
    cache: "force-cache",
  })
    .then(async (res) => {
      if (!res.ok) return {};
      const data = (await res.json()) as Record<string, string>;
      staticAudioMapCache = data && typeof data === "object" ? data : {};
      return staticAudioMapCache;
    })
    .catch(() => {
      staticAudioMapCache = {};
      return {};
    });
  return staticAudioMapPromise;
}

interface CachedClipRecord {
  key: string;
  mimeType: string;
  buffer: ArrayBuffer;
  sizeBytes: number;
  createdAt: number;
  lastUsedAt: number;
}

/** Fast deterministic FNV-1a 64-bit hex hash fallback when WebCrypto is unavailable */
function fnv1aHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, "0") +
    (h2 >>> 0).toString(16).padStart(8, "0")
  );
}

/**
 * Computes a collision-resistant cache key hash from:
 * `(normalizeForSpeech(text) + provider + voice + voiceStyle + speechTone + roundedRate + roundedPitch)`
 */
export async function computeTtsCacheKey(params: {
  text: string;
  provider: string;
  voice: string;
  voiceStyle?: VoiceStyleMode;
  speechTone?: SpeechTone;
  seriousColdAnger?: boolean;
  rate: number;
  pitch: number;
}): Promise<string> {
  const normalized = normalizeForSpeech(params.text);
  const styleTag = params.voiceStyle ?? "anime_cute";
  const toneTag = params.speechTone ?? "calm";
  const coldTag = params.seriousColdAnger ? "cold" : "std";
  const raw = `v14-female-only|${normalized}|${params.provider}|${params.voice}|${styleTag}|${toneTag}|${coldTag}|${params.rate.toFixed(
    2
  )}|${params.pitch.toFixed(2)}`;

  if (
    typeof window !== "undefined" &&
    window.crypto?.subtle &&
    typeof TextEncoder !== "undefined"
  ) {
    try {
      const digest = await window.crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(raw)
      );
      const bytes = new Uint8Array(digest);
      let hex = "";
      for (let i = 0; i < 16; i++) {
        hex += bytes[i].toString(16).padStart(2, "0");
      }
      return `tts_${hex}`;
    } catch {
      // Fall back to FNV-1a below
    }
  }
  return `tts_${fnv1aHex(raw)}`;
}

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: "key" });
          store.createIndex("lastUsedAt", "lastUsedAt", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function readCachedTtsAudio(key: string): Promise<Blob | null> {
  const db = await openCacheDb();
  if (!db) return null;
  try {
    const rec = await new Promise<CachedClipRecord | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(key);
      getReq.onsuccess = () => {
        const found = (getReq.result as CachedClipRecord | undefined) ?? null;
        if (found) {
          found.lastUsedAt = Date.now();
          store.put(found);
        }
        resolve(found);
      };
      getReq.onerror = () => resolve(null);
    });
    db.close();
    if (!rec || !rec.buffer || rec.buffer.byteLength < 128) return null;
    return new Blob([rec.buffer], { type: rec.mimeType || "audio/mpeg" });
  } catch {
    db.close();
    return null;
  }
}

export async function writeCachedTtsAudio(
  key: string,
  blob: Blob
): Promise<void> {
  if (!blob || blob.size < 128 || blob.size > 4 * 1024 * 1024) return;
  const db = await openCacheDb();
  if (!db) return;
  try {
    const buffer = await blob.arrayBuffer();
    const now = Date.now();
    const record: CachedClipRecord = {
      key,
      mimeType: blob.type || "audio/mpeg",
      buffer,
      sizeBytes: buffer.byteLength,
      createdAt: now,
      lastUsedAt: now,
    };

    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.put(record);

      // Trim oldest LRU entries when exceeding MAX_CACHED_CLIPS (~140 clips)
      const countReq = store.count();
      countReq.onsuccess = () => {
        const excess = countReq.result - MAX_CACHED_CLIPS;
        if (excess > 0) {
          const idx = store.index("lastUsedAt");
          let deleted = 0;
          const cursorReq = idx.openCursor();
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (cursor && deleted < excess) {
              cursor.delete();
              deleted += 1;
              cursor.continue();
            }
          };
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IndexedDB quota errors silently
  } finally {
    db.close();
  }
}

export async function getTtsCacheStats(): Promise<{
  count: number;
  totalKb: number;
}> {
  const db = await openCacheDb();
  if (!db) return { count: 0, totalKb: 0 };
  try {
    const records = await new Promise<CachedClipRecord[]>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as CachedClipRecord[]) ?? []);
      req.onerror = () => resolve([]);
    });
    const totalBytes = records.reduce((sum, r) => sum + (r.sizeBytes || 0), 0);
    return {
      count: records.length,
      totalKb: Math.round(totalBytes / 1024),
    };
  } catch {
    return { count: 0, totalKb: 0 };
  } finally {
    db.close();
  }
}

export async function clearTtsAudioCache(): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore
  } finally {
    db.close();
  }
}

export type TtsFallbackReason =
  | "rate_limit"
  | "auth_error"
  | "no_key"
  | "unavailable";

export interface ServerTtsResult {
  blob: Blob | null;
  fromCache: boolean;
  actualProvider: string;
  fallbackReason: TtsFallbackReason | null;
  cooldownUntil: number | null;
}

/**
 * 4-Layer Quota-Saving TTS Resolver:
 * (1) Optional static bank (`public/audio/makima/audio-map.json`, checked once, 0 404)
 * (2) Persistent IndexedDB cache (LRU 120 clips)
 * (3) Optional self-hosted Local Anime TTS Server (`localTtsUrl`: POST `{ text, speechTone }`)
 * (4) Official Server TTS (`edge-tts` `id-ID-GadisNeural` tuned `anime_cute` / Gemini TTS / ElevenLabs)
 */
export async function resolveServerTtsAudio(params: {
  text: string;
  provider: "gemini" | "neural" | "elevenlabs";
  tone: SpeechTone;
  voiceStyle?: VoiceStyleMode;
  seriousColdAnger?: boolean;
  preset: VoiceStylePreset;
  geminiVoice?: string;
  edgeVoice?: string;
  rate: number;
  pitch: number;
  localTtsUrl?: string;
  resetGeminiCooldown?: boolean;
  signal?: AbortSignal;
}): Promise<ServerTtsResult> {
  const {
    text,
    provider,
    tone,
    voiceStyle = "anime_cute",
    seriousColdAnger = false,
    preset,
    geminiVoice = "auto",
    edgeVoice = "id-ID-GadisNeural",
    rate,
    pitch,
    localTtsUrl,
    resetGeminiCooldown,
    signal,
  } = params;

  // Keep longer spoken chunks intact up to 640 chars with Indonesian prosody humanization
  const normalized = humanizeIndonesianTTS(text, 640) || normalizeForSpeech(text, 620);
  const resolvedVibe = resolveVoiceVibePreset(preset, tone);

  // Layer 1: Optional Static Audio Bank (`public/audio/makima/audio-map.json`)
  try {
    const map = await loadStaticAudioMap();
    const staticUrl = map[normalized] ?? map[text.trim()];
    if (staticUrl) {
      const staticRes = await fetch(staticUrl, { signal });
      if (staticRes.ok) {
        const staticBlob = await staticRes.blob();
        if (staticBlob.size > 128) {
          return {
            blob: staticBlob,
            fromCache: true,
            actualProvider: "static-bank",
            fallbackReason: null,
            cooldownUntil: null,
          };
        }
      }
    }
  } catch {
    // Continue to cache & server
  }

  const cleanLocalUrl = localTtsUrl?.trim();
  const effectiveProviderKey = cleanLocalUrl ? "local-tts" : provider;
  const voiceTag = `${preset}:${
    cleanLocalUrl
      ? "local-anime-tts"
      : provider === "gemini"
      ? `gemini-tts:${geminiVoice}`
      : provider === "elevenlabs"
      ? "elevenlabs"
      : edgeVoice
  }`;

  const cacheKey = await computeTtsCacheKey({
    text: normalized,
    provider: effectiveProviderKey,
    voice: voiceTag,
    voiceStyle,
    speechTone: tone,
    seriousColdAnger,
    rate,
    pitch,
  });

  // Layer 2: Instant Memory + Persistent IndexedDB Cache (0ms lookup, 0 network request!)
  if (resetGeminiCooldown) {
    clientGeminiCooldownUntil = 0;
  } else {
    const cached =
      memoryClipCache.get(cacheKey) ?? (await readCachedTtsAudio(cacheKey));
    if (cached) {
      saveMemoryClip(cacheKey, cached);
      const cachedLabel = cleanLocalUrl
        ? "Local Anime TTS"
        : provider === "gemini"
        ? `Gemini TTS - ${geminiVoice === "auto" ? "Leda" : geminiVoice}`
        : provider === "elevenlabs"
        ? "ElevenLabs"
        : edgeVoice === "ms-MY-YasminNeural"
        ? "Edge Neural - Yasmin (Lembut)"
        : "Edge Neural - Gadis (ID)";
      return {
        blob: cached,
        fromCache: true,
        actualProvider: cachedLabel,
        fallbackReason: null,
        cooldownUntil: null,
      };
    }
    if (
      !cleanLocalUrl &&
      provider === "gemini" &&
      Date.now() < clientGeminiCooldownUntil
    ) {
      const edgeFallbackKey = await computeTtsCacheKey({
        text: normalized,
        provider: "neural",
        voice: `${preset}:${edgeVoice}`,
        voiceStyle,
        speechTone: tone,
        seriousColdAnger,
        rate,
        pitch,
      });
      const cachedEdge =
        memoryClipCache.get(edgeFallbackKey) ??
        (await readCachedTtsAudio(edgeFallbackKey));
      if (cachedEdge) {
        saveMemoryClip(edgeFallbackKey, cachedEdge);
        const edgeLabel =
          edgeVoice === "ms-MY-YasminNeural"
            ? "Edge Neural - Yasmin (Lembut)"
            : "Edge Neural - Gadis (ID)";
        return {
          blob: cachedEdge,
          fromCache: true,
          actualProvider: edgeLabel,
          fallbackReason: "rate_limit",
          cooldownUntil: clientGeminiCooldownUntil,
        };
      }
    }
  }

  // Layer 3 & 4: Deduplicated Server/Local TTS fetch (reuses active prefetch promise -> 0 duplicate Edge connections!)
  if (!resetGeminiCooldown && !signal?.aborted) {
    const existingInFlight = inFlightTtsRequests.get(cacheKey);
    if (existingInFlight) {
      try {
        return await existingInFlight;
      } catch {
        // Fall through to fresh request if shared prefetch failed
      }
    }
  }

  const runNetworkFetch = async (): Promise<ServerTtsResult> => {
    // Layer 3: Optional Self-Hosted Local Anime TTS Server (GPT-SoVITS / F5-TTS / Fish Speech)
    if (cleanLocalUrl) {
      try {
        const localRes = await fetch(cleanLocalUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: normalized, speechTone: tone }),
          signal,
        });
        if (localRes.ok) {
          const localBlob = await localRes.blob();
          if (localBlob.size > 128) {
            saveMemoryClip(cacheKey, localBlob);
            void writeCachedTtsAudio(cacheKey, localBlob);
            return {
              blob: localBlob,
              fromCache: false,
              actualProvider: "local-anime-tts",
              fallbackReason: null,
              cooldownUntil: null,
            };
          }
        }
      } catch {
        // Gracefully fall through to built-in server TTS
      }
    }

    // Layer 4: Server TTS (`/api/ai/tts` — Rp0 Gratis edge-tts `id-ID-GadisNeural` + FFmpeg Seiyuu Chain)
    const res = await fetch("/api/ai/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: normalized,
        speechTone: tone,
        provider,
        voiceStyle,
        seriousColdAnger,
        preset,
        geminiVoice,
        edgeVoice,
        vibePreset: resolvedVibe,
        rate,
        pitch,
        resetGeminiCooldown: Boolean(resetGeminiCooldown),
      }),
      signal,
    });

    const actualProvider = res.headers.get("x-tts-provider") || provider;
    const headerReason = res.headers.get(
      "x-tts-fallback-reason"
    ) as TtsFallbackReason | null;
    const headerCooldownRaw = res.headers.get("x-tts-cooldown-until");
    const cooldownUntil = headerCooldownRaw
      ? Number(headerCooldownRaw) || null
      : null;

    if (!res.ok || !res.headers.get("content-type")?.includes("audio/")) {
      let jsonReason = headerReason;
      let jsonCooldown = cooldownUntil;
      try {
        const data = (await res.json()) as {
          fallbackReason?: TtsFallbackReason | null;
          cooldownUntil?: number | null;
        };
        if (data.fallbackReason) jsonReason = data.fallbackReason;
        if (data.cooldownUntil) jsonCooldown = data.cooldownUntil;
      } catch {}
      return {
        blob: null,
        fromCache: false,
        actualProvider: "web-speech",
        fallbackReason:
          jsonReason ?? (provider === "gemini" ? "unavailable" : null),
        cooldownUntil: jsonCooldown,
      };
    }

    const blob = await res.blob();
    if (blob.size <= 128) {
      return {
        blob: null,
        fromCache: false,
        actualProvider: "web-speech",
        fallbackReason: headerReason,
        cooldownUntil,
      };
    }

    // Only save under the requested provider cache key when the actual provider matches
    const usedFallback =
      provider === "gemini" && !actualProvider.toLowerCase().includes("gemini");
    if (!usedFallback) {
      saveMemoryClip(cacheKey, blob);
      void writeCachedTtsAudio(cacheKey, blob);
    } else {
      clientGeminiCooldownUntil =
        cooldownUntil && cooldownUntil > Date.now()
          ? cooldownUntil
          : Date.now() + 90_000;
      const edgeKey = await computeTtsCacheKey({
        text: normalized,
        provider: "neural",
        voice: `${preset}:${edgeVoice}`,
        voiceStyle,
        speechTone: tone,
        seriousColdAnger,
        rate,
        pitch,
      });
      saveMemoryClip(edgeKey, blob);
      void writeCachedTtsAudio(edgeKey, blob);
    }

    return {
      blob,
      fromCache: false,
      actualProvider,
      fallbackReason: headerReason,
      cooldownUntil,
    };
  };

  const promise = runNetworkFetch();
  if (!signal) {
    inFlightTtsRequests.set(cacheKey, promise);
  }
  try {
    return await promise;
  } finally {
    if (inFlightTtsRequests.get(cacheKey) === promise) {
      inFlightTtsRequests.delete(cacheKey);
    }
  }
}

/**
 * Single Web Audio Graph ("Anime Brightness Studio EQ"):
 * Source -> Highpass(95Hz) -> Lowshelf(220Hz, +0.8dB) -> Peaking(3200Hz, -2.0dB, Q 1.3)
 * -> Highshelf(6500Hz, +2.2dB) -> DynamicsCompressor(-18dB, ratio 3, attack 0.008, release 0.14)
 * -> AnalyserNode(fftSize 256, smoothing 0.45) -> GainNode(volume) -> destination.
 *
 * Uses `decodeAudioData()` + `AudioBufferSourceNode` so it is 100% immune to double
 * `createMediaElementSource` errors and gives exact 3-band FFT lip-sync!
 */
export interface AnimeEqPlaybackHandle {
  stop: () => void;
  pause: () => void;
  resume: () => void;
  setVolume: (volume: number) => void;
  isPaused: () => boolean;
  finished: Promise<void>;
}

export async function startAudioBlobWithAnimeEq(params: {
  ctx: AudioContext;
  blob: Blob;
  volume: number;
  animeEqEnabled: boolean;
  extraCutePitchSt: number; // 0..2 semitones
  playbackSpeed?: number; // 1.0..1.5
  isCancelled?: () => boolean;
  onAnalyserFrame: (
    freqBuf: Uint8Array,
    timeBuf: Uint8Array,
    sampleRate: number,
    fftSize: number,
    progress: number
  ) => void;
  onPlayStart?: () => void;
}): Promise<AnimeEqPlaybackHandle | null> {
  const {
    ctx,
    blob,
    volume,
    animeEqEnabled,
    extraCutePitchSt,
    playbackSpeed = 1.0,
    isCancelled,
    onAnalyserFrame,
    onPlayStart,
  } = params;

  // Claim exclusive global audio slot before any async decode begins
  stopAllGlobalTtsAudio();
  const myAudioToken = globalAudioToken;

  try {
    if (isCancelled?.() || myAudioToken !== globalAudioToken) return null;
    if (ctx.state === "suspended") {
      await ctx.resume().catch(() => {});
    }
    if (isCancelled?.() || myAudioToken !== globalAudioToken) return null;
    // If browser kept AudioContext suspended, bail cleanly to HTMLAudioElement fallback instead of silent stall!
    if (ctx.state !== "running") {
      return null;
    }
    const rawArr = await blob.arrayBuffer();
    if (isCancelled?.() || myAudioToken !== globalAudioToken) return null;
    const audioBuffer = await ctx.decodeAudioData(rawArr.slice(0));
    if (isCancelled?.() || myAudioToken !== globalAudioToken) return null;

    let sourceNode: AudioBufferSourceNode | null = null;
    let rafId: number | null = null;
    let watchdogTimer: number | null = null;
    let stopped = false;
    let paused = false;
    let startedAtCtxTime = 0;
    let offsetSec = 0;

    // Optional light anime pitch shift (0..+2 semitones) combined with chunked playback speed
    const clampedSt = Math.max(0, Math.min(2, extraCutePitchSt));
    const pitchMul = clampedSt > 0.01 ? Math.pow(2, clampedSt / 12) : 1.0;
    const speedMul = Math.max(0.75, Math.min(1.5, playbackSpeed));
    const effectivePlaybackRate = Math.max(0.75, Math.min(1.65, pitchMul * speedMul));

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.45;

    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(Math.max(0, Math.min(1, volume)), ctx.currentTime);

    // Transparent Studio Audio Path: server audio is already warm-studio mastered
    // (Gemini Native Human TTS or FFmpeg Warm Condenser Mic), so skip redundant double-EQ
    // and double-compression that cause metallic/harsh artifacts.
    const eqNodes: AudioNode[] = [];
    const chainInput: AudioNode = analyser;
    void animeEqEnabled;

    analyser.connect(gainNode);
    gainNode.connect(ctx.destination);

    // Pre-allocated zero-GC FFT scratch buffers
    const freqBuf = new Uint8Array(analyser.frequencyBinCount);
    const timeBuf = new Uint8Array(analyser.fftSize);

    let resolveDone!: () => void;
    const finished = new Promise<void>((res) => {
      resolveDone = res;
    });

    const stopRaf = () => {
      if (rafId !== null && typeof window !== "undefined") {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const clearWatchdog = () => {
      if (watchdogTimer !== null && typeof window !== "undefined") {
        window.clearTimeout(watchdogTimer);
        watchdogTimer = null;
      }
    };

    const disconnectGraph = () => {
      for (const n of eqNodes) {
        try {
          n.disconnect();
        } catch {}
      }
      try {
        analyser.disconnect();
      } catch {}
      try {
        gainNode.disconnect();
      } catch {}
    };

    const finishCleanly = () => {
      if (stopped) return;
      stopped = true;
      paused = false;
      if (activeGlobalAudioStop === finishCleanly) {
        activeGlobalAudioStop = null;
      }
      stopRaf();
      clearWatchdog();
      try {
        if (sourceNode) {
          sourceNode.onended = null;
          sourceNode.stop();
          sourceNode.disconnect();
        }
      } catch {}
      sourceNode = null;
      disconnectGraph();
      resolveDone();
    };

    const startFromOffset = (startSec: number) => {
      if (stopped || isCancelled?.() || myAudioToken !== globalAudioToken) {
        finishCleanly();
        return;
      }
      clearWatchdog();
      const clampedStart = Math.max(0, Math.min(audioBuffer.duration, startSec));
      const remainingPlaySec = Math.max(
        0.1,
        (audioBuffer.duration - clampedStart) / effectivePlaybackRate
      );

      if (activeGlobalAudioStop && activeGlobalAudioStop !== finishCleanly) {
        const prevStop = activeGlobalAudioStop;
        activeGlobalAudioStop = null;
        try {
          prevStop();
        } catch {}
      }
      activeGlobalAudioStop = finishCleanly;

      const src = ctx.createBufferSource();
      src.buffer = audioBuffer;
      src.playbackRate.value = effectivePlaybackRate;
      src.connect(chainInput);
      sourceNode = src;
      startedAtCtxTime = ctx.currentTime;
      offsetSec = clampedStart;

      src.onended = () => {
        if (stopped || paused) return;
        finishCleanly();
      };

      // Safety watchdog guarantees multi-segment playback NEVER hangs if Chrome drops `onended`
      if (typeof window !== "undefined") {
        watchdogTimer = window.setTimeout(() => {
          watchdogTimer = null;
          if (!stopped && !paused) {
            finishCleanly();
          }
        }, Math.round(remainingPlaySec * 1000 + 2600));
      }

      const tick = () => {
        if (stopped || paused) return;
        analyser.getByteFrequencyData(freqBuf);
        analyser.getByteTimeDomainData(timeBuf);
        const played =
          offsetSec + (ctx.currentTime - startedAtCtxTime) * effectivePlaybackRate;
        const progress =
          audioBuffer.duration > 0
            ? Math.max(0, Math.min(1, played / audioBuffer.duration))
            : 0;
        onAnalyserFrame(
          freqBuf,
          timeBuf,
          ctx.sampleRate,
          analyser.fftSize,
          progress
        );
        rafId = window.requestAnimationFrame(tick);
      };

      src.start(0, clampedStart);
      onPlayStart?.();
      rafId = window.requestAnimationFrame(tick);
    };

    startFromOffset(0);

    return {
      stop: () => {
        finishCleanly();
      },
      pause: () => {
        if (stopped || paused) return;
        paused = true;
        stopRaf();
        clearWatchdog();
        offsetSec = Math.min(
          audioBuffer.duration,
          offsetSec + (ctx.currentTime - startedAtCtxTime) * effectivePlaybackRate
        );
        try {
          if (sourceNode) {
            sourceNode.onended = null;
            sourceNode.stop();
            sourceNode.disconnect();
            sourceNode = null;
          }
        } catch {}
      },
      resume: () => {
        if (stopped || !paused) return;
        paused = false;
        if (ctx.state === "suspended") {
          void ctx.resume().catch(() => {});
        }
        if (offsetSec >= audioBuffer.duration - 0.04) {
          finishCleanly();
          return;
        }
        startFromOffset(offsetSec);
      },
      setVolume: (nextVol: number) => {
        if (stopped) return;
        const clamped = Math.max(0, Math.min(1, nextVol));
        try {
          gainNode.gain.cancelScheduledValues(ctx.currentTime);
          gainNode.gain.setTargetAtTime(clamped, ctx.currentTime, 0.02);
        } catch {
          try {
            gainNode.gain.value = clamped;
          } catch {}
        }
      },
      isPaused: () => paused,
      finished,
    };
  } catch {
    return null;
  }
}

export async function resetServerGeminiTtsCooldown(): Promise<boolean> {
  try {
    const res = await fetch("/api/ai/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reset_gemini_cooldown" }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
