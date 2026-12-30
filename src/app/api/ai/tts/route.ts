import { NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { getPrimaryGeminiApiKey } from "@/lib/ai/provider";
import {
  normalizeSpeechTone,
  type SpeechTone,
  type VoiceStyleMode,
  type VoiceStylePreset,
} from "@/lib/companion/makimaPersona";
import {
  humanizeIndonesianTTS,
  resolveVoiceVibePreset,
  splitIntoProsodyChunks,
  type EdgeVoiceChoice,
  type ProsodySentenceChunk,
  type VoiceVibePreset,
} from "@/lib/companion/ttsProsody";

const execFileAsync = promisify(execFile);

export const runtime = "nodejs";
export const maxDuration = 30;
export const dynamic = "force-dynamic";

/**
 * Silky-Smooth Warm Studio FFmpeg Polish Chain (Anti-Cempreng):
 * - ZERO pitch-warping, ZERO rubberband/atempo phase-vocoder grain!
 * - Highpass 85Hz + soft lowpass 9.2kHz (eliminates digital MP3 hiss/fizz for ultra-smooth finish)
 * - Warm close-mic body (+2.4dB @ 230Hz) so the voice never sounds thin or tinny
 * - Anti-cempreng nasal cut (-3.8dB @ 2.3kHz) + velvet de-esser (-3.2dB @ 4.6kHz)
 * - Ultra-gentle 1.8:1 dynamics + broadcast loudness norm at 128kbps MP3
 */
const SILKY_WARM_POLISH_CHAIN =
  "silenceremove=start_periods=1:start_duration=0.03:start_threshold=-50dB," +
  "highpass=f=85," +
  "lowpass=f=9200," +
  "equalizer=f=230:width_type=q:width=0.9:g=2.4," +
  "equalizer=f=2300:width_type=q:width=1.1:g=-3.8," +
  "equalizer=f=4600:width_type=q:width=1.5:g=-3.2," +
  "acompressor=threshold=-20dB:ratio=1.8:attack=22:release=180," +
  "loudnorm=I=-16:TP=-1.5:LRA=11";

interface FfmpegCapabilities {
  available: boolean;
}

let ffmpegCapsCache: FfmpegCapabilities | null = null;

async function getFfmpegCapabilities(): Promise<FfmpegCapabilities> {
  if (ffmpegCapsCache !== null) return ffmpegCapsCache;
  try {
    await execFileAsync("ffmpeg", ["-version"], { timeout: 3000 });
    ffmpegCapsCache = { available: true };
  } catch {
    ffmpegCapsCache = { available: false };
  }
  return ffmpegCapsCache;
}

const TtsRequestSchema = z.object({
  text: z.string().min(1).max(750),
  speechTone: z
    .enum([
      "calm",
      "sultry_calm",
      "teasing",
      "affectionate",
      "proud",
      "comforting",
      "shy",
      "sleepy",
      "stern",
      "angry",
      "surprised",
    ])
    .default("calm"),
  provider: z
    .enum(["auto", "gemini", "neural", "elevenlabs", "custom"])
    .default("auto"),
  voiceStyle: z.enum(["anime_cute", "natural_calm"]).default("anime_cute"),
  seriousColdAnger: z.boolean().default(false),
  preset: z.enum(["alluring", "natural", "sweet"]).default("sweet"),
  geminiVoice: z
    .enum(["auto", "Leda", "Achernar", "Despina", "Aoede", "Kore"])
    .optional(),
  edgeVoice: z
    .string()
    .optional()
    .transform((v): EdgeVoiceChoice =>
      v === "ms-MY-YasminNeural" ? "ms-MY-YasminNeural" : "id-ID-GadisNeural"
    ),
  vibePreset: z
    .enum(["manja", "goda", "belajar", "happy", "shy", "angry"])
    .optional(),
  rate: z.number().min(0.65).max(1.5).default(0.98),
  pitch: z.number().min(0.7).max(1.4).default(1.0),
  resetGeminiCooldown: z.boolean().optional(),
});

interface TtsCacheEntry {
  audio: Buffer;
  contentType: string;
  provider: string;
  expiresAt: number;
}

type GeminiFailureReason = "rate_limit" | "auth_error" | "no_key" | "unavailable";

const TTS_CACHE = new Map<string, TtsCacheEntry>();
const TTS_CACHE_TTL_MS = 10 * 60 * 1000;
const TTS_CACHE_MAX = 60;

/** Single-project Gemini TTS cooldown state so UI can notify user clearly on limit / token reset */
let geminiCooldownUntil = 0;
let geminiLastFailureReason: GeminiFailureReason | null = null;
const GEMINI_RATE_LIMIT_COOLDOWN_MS = 2 * 60 * 1000; // 2 minutes
const GEMINI_AUTH_ERROR_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes (until user resets token / clicks retry)

/** Official Gemini TTS model cascade (single official project key — no multi-account rotation) */
const GEMINI_TTS_MODELS = [
  "gemini-3.8-flash-tts",
  "gemini-3.8-flash-lite-tts",
  "gemini-3.1-flash-tts-preview",
  "gemini-2.5-flash-preview-tts",
] as const;

function ensureWavContainer(raw: Buffer, sampleRate = 24000): Buffer {
  if (
    raw.byteLength >= 12 &&
    raw.toString("ascii", 0, 4) === "RIFF" &&
    raw.toString("ascii", 8, 12) === "WAVE"
  ) {
    return raw;
  }
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + raw.byteLength, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(raw.byteLength, 40);
  return Buffer.concat([header, raw]);
}

function readTtsCache(key: string): TtsCacheEntry | null {
  const hit = TTS_CACHE.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    TTS_CACHE.delete(key);
    return null;
  }
  return hit;
}

function writeTtsCache(
  key: string,
  audio: Buffer,
  contentType: string,
  provider: string
) {
  if (TTS_CACHE.size >= TTS_CACHE_MAX) {
    const oldestKey = TTS_CACHE.keys().next().value;
    if (oldestKey) TTS_CACHE.delete(oldestKey);
  }
  TTS_CACHE.set(key, {
    audio,
    contentType,
    provider,
    expiresAt: Date.now() + TTS_CACHE_TTL_MS,
  });
}

function escapeXmlForSsml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Curated Gemini 3.8 TTS studio voices & concise delivery-only `speech_metadata.style` prompts.
 */
function buildGeminiVoiceConfig(
  tone: SpeechTone,
  voiceStyle: VoiceStyleMode,
  preset: VoiceStylePreset,
  userRate: number,
  explicitVoice?: string
): { voice: string; style: string } {
  const customVoiceId = process.env.GEMINI_MAKIMA_VOICE_ID?.trim();
  // Sweetest, softest, most silky kawaii anime-girl Gemini voices:
  // Leda (Youthful & kawaii) for Manja & Ceria, Achernar (Soft & silky) for Menggoda & Lembut, Despina (Smooth) for Fokus Belajar
  const voice =
    (explicitVoice && explicitVoice !== "auto" ? explicitVoice : null) ||
    customVoiceId ||
    (preset === "natural"
      ? "Despina"
      : preset === "alluring"
      ? "Achernar"
      : "Leda");

  const paceSuffix =
    userRate <= 0.86
      ? ", speaking slowly"
      : userRate >= 1.14
      ? ", slightly brisk"
      : "";

  const presetBaseStyle =
    voiceStyle === "natural_calm"
      ? "warm, calm, natural Indonesian female voice, gentle and clear"
      : preset === "natural"
      ? "warm, clear, calm Indonesian female teacher voice"
      : preset === "alluring"
      ? "soft, warm, gentle, unhurried Indonesian female voice"
      : "warm, cheerful, sweet, natural Indonesian female voice";

  const toneSuffixMap: Record<SpeechTone, string> = {
    calm: "",
    teasing: ", lightly playful and warm",
    affectionate: ", tender and caring",
    proud: ", bright and encouraging",
    comforting: ", soft and soothing",
    shy: ", gently shy and soft",
    sleepy: ", soft and relaxed",
    stern: ", calm and firm",
    surprised: ", brightly surprised",
  };

  const baseStyle = `${presetBaseStyle}${toneSuffixMap[tone] ?? ""}`;
  const style =
    paceSuffix && !baseStyle.includes("speaking slowly")
      ? `${baseStyle}${paceSuffix}`
      : baseStyle;

  return { voice, style };
}

/**
 * Formats Indonesian conversational text with authentic Gemini 3.8 inline vocal tags
 * (`<short pause>`, `<breath>`, `<chuckle>`, `<whispers>`) for realistic human cadence.
 */
function formatGeminiTranscript(text: string, tone: SpeechTone): string {
  let out = text
    .replace(/^Hehe[,.\s…]+/i, "<chuckle> ")
    .replace(/^Psst[,.\s…]+/i, "<whispers> Psst... <short pause> ")
    .replace(/^Hah[,.\s…]+/i, "<sigh> ")
    .replace(/\.\.\.\s*/g, "... <short pause> ")
    .replace(/\s+/g, " ")
    .trim();

  if (
    (tone === "affectionate" || tone === "comforting" || tone === "teasing") &&
    !out.startsWith("<") &&
    out.length > 20 &&
    /^(Hm|Duduk|Sini|Pelan)/i.test(out)
  ) {
    out = `<breath> ${out}`;
  }
  return out;
}

/**
 * Synthesizes realistic speech via official Gemini TTS (`POST /v1beta/interactions`)
 * using the project's single configured Gemini API key.
 */
async function synthesizeGeminiTts(
  text: string,
  tone: SpeechTone,
  voiceStyle: VoiceStyleMode,
  preset: VoiceStylePreset,
  userRate: number,
  resetCooldown = false,
  explicitVoice?: string
): Promise<
  | { ok: true; buffer: Buffer; modelUsed: string; voiceUsed: string }
  | { ok: false; reason: GeminiFailureReason; cooldownUntil: number | null }
> {
  if (resetCooldown) {
    geminiCooldownUntil = 0;
    geminiLastFailureReason = null;
  }

  const now = Date.now();
  if (geminiCooldownUntil > now && geminiLastFailureReason) {
    return {
      ok: false,
      reason: geminiLastFailureReason,
      cooldownUntil: geminiCooldownUntil,
    };
  }

  const apiKey = await getPrimaryGeminiApiKey();
  if (!apiKey) {
    geminiLastFailureReason = "no_key";
    return { ok: false, reason: "no_key", cooldownUntil: null };
  }

  const { voice, style } = buildGeminiVoiceConfig(
    tone,
    voiceStyle,
    preset,
    userRate,
    explicitVoice
  );
  const transcript = formatGeminiTranscript(text, tone);

  let sawRateLimit = false;
  let sawAuthError = false;

  for (const model of GEMINI_TTS_MODELS) {
    const isGemini38 = model.startsWith("gemini-3.8-");
    try {
      let res: Response;
      if (isGemini38) {
        res = await fetch(
          "https://generativelanguage.googleapis.com/v1beta/interactions",
          {
            method: "POST",
            headers: {
              "x-goog-api-key": apiKey,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model,
              input: [
                {
                  type: "user_input",
                  content: [
                    {
                      type: "text",
                      text: transcript,
                      annotations: [
                        {
                          type: "speech_metadata",
                          style,
                        },
                      ],
                    },
                  ],
                },
              ],
              response_format: { type: "audio" },
              generation_config: {
                speech_config: [{ voice }],
              },
            }),
            signal: AbortSignal.timeout(14_000),
          }
        );
      } else {
        // Classic Gemini 2.5 / 3.1 Preview TTS uses generateContent with responseModalities: ["AUDIO"]
        const indoDeliveryCue =
          preset === "natural"
            ? "tenang, jelas, dan natural seperti guru wanita Indonesia"
            : preset === "alluring"
            ? "sangat lembut, pelan, dan hangat seperti wanita Indonesia"
            : "ceria, lembut, hangat, dan natural seperti wanita Indonesia";
        res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
            model
          )}:generateContent`,
          {
            method: "POST",
            headers: {
              "x-goog-api-key": apiKey,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      text: `Ucapkan teks berikut dalam Bahasa Indonesia dengan suara ${indoDeliveryCue}:\n${text}`,
                    },
                  ],
                },
              ],
              generationConfig: {
                responseModalities: ["AUDIO"],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: {
                      voiceName: voice.startsWith("voice_") ? "Leda" : voice,
                    },
                  },
                },
              },
            }),
            signal: AbortSignal.timeout(14_000),
          }
        );
      }

      if (res.status === 401 || res.status === 403) {
        sawAuthError = true;
        break; // Invalid or reset API key — don't hammer remaining models
      }
      if (res.status === 429 || res.status === 503) {
        sawRateLimit = true;
        continue; // Try lighter Gemini TTS model (3.8-flash-lite-tts / 2.5-flash-preview-tts)
      }
      if (!res.ok) continue;

      const json = (await res.json()) as {
        output_audio?: { data?: string };
        steps?: {
          type?: string;
          content?: { type?: string; data?: string; mime_type?: string }[];
        }[];
        outputs?: { type?: string; data?: string; mime_type?: string }[];
        candidates?: {
          content?: {
            parts?: {
              inlineData?: { data?: string; mimeType?: string };
              inline_data?: { data?: string; mime_type?: string };
            }[];
          };
        }[];
      };

      let b64: string | undefined = json.output_audio?.data;
      if (!b64 && Array.isArray(json.steps)) {
        for (let i = json.steps.length - 1; i >= 0; i--) {
          const step = json.steps[i];
          if (step.type === "model_output" && Array.isArray(step.content)) {
            for (let j = step.content.length - 1; j >= 0; j--) {
              const item = step.content[j];
              if (item.type === "audio" && typeof item.data === "string") {
                b64 = item.data;
                break;
              }
            }
          }
          if (b64) break;
        }
      }
      if (!b64 && Array.isArray(json.outputs)) {
        const audioOut = json.outputs.find(
          (o) => o.type === "audio" && typeof o.data === "string"
        );
        b64 = audioOut?.data;
      }
      if (!b64 && Array.isArray(json.candidates)) {
        for (const cand of json.candidates) {
          const parts = cand.content?.parts ?? [];
          for (const part of parts) {
            const inline = part.inlineData ?? part.inline_data;
            if (inline?.data && typeof inline.data === "string") {
              b64 = inline.data;
              break;
            }
          }
          if (b64) break;
        }
      }

      if (b64) {
        const rawBuf = Buffer.from(b64, "base64");
        if (rawBuf.byteLength > 256) {
          geminiCooldownUntil = 0;
          geminiLastFailureReason = null;
          return {
            ok: true,
            buffer: ensureWavContainer(rawBuf, 24000),
            modelUsed: model,
            voiceUsed: voice,
          };
        }
      }
    } catch {
      continue;
    }
  }

  if (sawAuthError) {
    geminiLastFailureReason = "auth_error";
    geminiCooldownUntil = Date.now() + GEMINI_AUTH_ERROR_COOLDOWN_MS;
    return {
      ok: false,
      reason: "auth_error",
      cooldownUntil: geminiCooldownUntil,
    };
  }
  if (sawRateLimit) {
    geminiLastFailureReason = "rate_limit";
    geminiCooldownUntil = Date.now() + GEMINI_RATE_LIMIT_COOLDOWN_MS;
    return {
      ok: false,
      reason: "rate_limit",
      cooldownUntil: geminiCooldownUntil,
    };
  }

  geminiLastFailureReason = "unavailable";
  geminiCooldownUntil = Date.now() + 45_000;
  return {
    ok: false,
    reason: "unavailable",
    cooldownUntil: geminiCooldownUntil,
  };
}

/**
 * Single official ElevenLabs project API key (when configured).
 */
async function synthesizeElevenLabs(
  text: string,
  tone: SpeechTone,
  preset: VoiceStylePreset
): Promise<Buffer | null> {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) return null;

  const voiceId =
    process.env.ELEVENLABS_VOICE_ID?.trim() || "21m00Tcm4TlvDq8ikWAM";

  const styleMap: Record<SpeechTone, { stability: number; style: number }> = {
    calm: { stability: 0.48, style: 0.45 },
    teasing: { stability: 0.4, style: 0.6 },
    affectionate: { stability: 0.44, style: 0.56 },
    proud: { stability: 0.45, style: 0.54 },
    comforting: { stability: 0.52, style: 0.46 },
    shy: { stability: 0.42, style: 0.58 },
    sleepy: { stability: 0.56, style: 0.36 },
    stern: { stability: 0.62, style: 0.38 },
    surprised: { stability: 0.34, style: 0.66 },
  };
  const cfg = styleMap[tone] ?? styleMap.calm;
  const expressiveBoost = preset === "alluring" ? 0.06 : 0;

  try {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
      {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        body: JSON.stringify({
          text,
          model_id: "eleven_multilingual_v2",
          voice_settings: {
            stability: Math.max(0.32, cfg.stability - expressiveBoost),
            similarity_boost: 0.84,
            style: Math.min(0.75, cfg.style + expressiveBoost),
            use_speaker_boost: true,
          },
        }),
        signal: AbortSignal.timeout(12_000),
      }
    );

    if (!res.ok) return null;
    const arr = await res.arrayBuffer();
    return arr.byteLength > 256 ? Buffer.from(arr) : null;
  } catch {
    return null;
  }
}

// Serialize Edge TTS WebSocket calls so concurrent playback + prefetch requests
// never trigger Microsoft Edge's anti-concurrency `ws.onclose` drop.
let edgeTtsQueue: Promise<unknown> = Promise.resolve();

function runSerializedEdgeTts<T>(task: () => Promise<T>): Promise<T> {
  const next = edgeTtsQueue.then(task, task);
  edgeTtsQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

/**
 * Synthesizes a chunk with Microsoft Edge Neural TTS using a female neural voice
 * (`id-ID-GadisNeural` or `ms-MY-YasminNeural`).
 */
async function synthesizeEdgeChunk(
  chunk: ProsodySentenceChunk,
  edgeVoice: EdgeVoiceChoice
): Promise<Buffer | null> {
  const attemptOnce = async (): Promise<Buffer | null> => {
    try {
      const { MsEdgeTTS, OUTPUT_FORMAT } = await import("msedge-tts");

      const tts = new MsEdgeTTS({
        connectionTimeoutMs: 8500,
        synthesisTimeoutMs: 14000,
      });

      await tts.setMetadata(
        edgeVoice,
        OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3
      );

      const safeInput = escapeXmlForSsml(chunk.text);
      const { audioStream } = tts.toStream(safeInput, {
        rate: chunk.rateStr,
        pitch: chunk.pitchStr,
      });

      const chunks: Buffer[] = [];
      await new Promise<void>((resolve, reject) => {
        let idleTimer: ReturnType<typeof setTimeout> | null = null;
        const resetIdle = () => {
          if (idleTimer) clearTimeout(idleTimer);
          idleTimer = setTimeout(() => {
            try {
              audioStream.destroy();
              tts.close();
            } catch {}
            reject(new Error("Edge TTS idle timeout"));
          }, 11_000);
        };
        const maxTimer = setTimeout(() => {
          if (idleTimer) clearTimeout(idleTimer);
          try {
            audioStream.destroy();
            tts.close();
          } catch {}
          reject(new Error("Edge TTS max duration timeout"));
        }, 35_000);

        const clearAll = () => {
          if (idleTimer) clearTimeout(idleTimer);
          clearTimeout(maxTimer);
        };

        resetIdle();

        audioStream.on("data", (data: Buffer | Uint8Array) => {
          resetIdle();
          chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(data));
        });
        audioStream.on("end", () => {
          clearAll();
          try {
            tts.close();
          } catch {}
          resolve();
        });
        audioStream.on("error", (err) => {
          clearAll();
          try {
            tts.close();
          } catch {}
          reject(err);
        });
      });

      const combined = Buffer.concat(chunks);
      return combined.byteLength > 200 ? combined : null;
    } catch {
      return null;
    }
  };

  const backoffs = [0, 350];
  for (let i = 0; i < backoffs.length; i++) {
    if (backoffs[i] > 0) {
      await new Promise((r) => setTimeout(r, backoffs[i]));
    }
    const res = await attemptOnce();
    if (res) return res;
  }
  return null;
}

/**
 * Applies the Silky-Smooth Warm Studio FFmpeg polish chain (pure subtractive anti-cempreng EQ,
 * zero pitch-warping) and stitches chunks cleanly at 128kbps MP3.
 */
async function polishAndStitchWithFfmpeg(
  segments: { buffer: Buffer; pauseAfterMs: number }[]
): Promise<{ buffer: Buffer; polished: boolean }> {
  const rawConcat = Buffer.concat(segments.map((s) => s.buffer));
  const caps = await getFfmpegCapabilities();
  if (!caps.available || segments.length === 0) {
    return { buffer: rawConcat, polished: false };
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "makima-tts-"));
  try {
    const inputArgs: string[] = [];
    const filterParts: string[] = [];
    const concatLabels: string[] = [];

    for (let i = 0; i < segments.length; i++) {
      const segPath = path.join(tmpDir, `seg_${i}.mp3`);
      await fs.writeFile(segPath, segments[i].buffer);
      inputArgs.push("-i", segPath);

      filterParts.push(
        `[${i}:a]aformat=sample_rates=24000:channel_layouts=mono,` +
          `silenceremove=start_periods=1:start_duration=0.03:start_threshold=-50dB,` +
          `afade=t=in:st=0:d=0.014[s${i}]`
      );
      concatLabels.push(`[s${i}]`);

      if (i < segments.length - 1) {
        const pauseSec = Math.max(
          0.08,
          Math.min(0.14, segments[i].pauseAfterMs / 1000)
        ).toFixed(3);
        filterParts.push(
          `anullsrc=r=24000:cl=mono,atrim=duration=${pauseSec}[g${i}]`
        );
        concatLabels.push(`[g${i}]`);
      }
    }

    const totalStreams = concatLabels.length;
    const filterGraph =
      totalStreams === 1
        ? `[0:a]aformat=sample_rates=24000:channel_layouts=mono,${SILKY_WARM_POLISH_CHAIN}[out]`
        : `${filterParts.join(";")};` +
          `${concatLabels.join("")}concat=n=${totalStreams}:v=0:a=1[joined];` +
          `[joined]${SILKY_WARM_POLISH_CHAIN}[out]`;

    const outPath = path.join(tmpDir, "polished.mp3");
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        ...inputArgs,
        "-filter_complex",
        filterGraph,
        "-map",
        "[out]",
        "-ar",
        "24000",
        "-ac",
        "1",
        "-b:a",
        "128k",
        outPath,
      ],
      { timeout: 15_000 }
    );

    const polishedBuf = await fs.readFile(outPath);
    if (polishedBuf.byteLength > 256) {
      return { buffer: polishedBuf, polished: true };
    }
    return { buffer: rawConcat, polished: false };
  } catch {
    return { buffer: rawConcat, polished: false };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Primary Rp0 Gratis Server Neural TTS with user-selectable Edge voice model
 * + Silky-Smooth Warm anti-cempreng FFmpeg polish.
 */
async function synthesizeEdgeNeuralExpressive(
  humanizedText: string,
  vibe: VoiceVibePreset,
  edgeVoice: EdgeVoiceChoice,
  voiceStyle: VoiceStyleMode
): Promise<{ buffer: Buffer; polished: boolean } | null> {
  return runSerializedEdgeTts(async () => {
    const sentenceChunks = splitIntoProsodyChunks(
      humanizedText,
      vibe,
      voiceStyle
    );
    if (sentenceChunks.length === 0) return null;

    const synthesized: { buffer: Buffer; pauseAfterMs: number }[] = [];
    for (const chunk of sentenceChunks) {
      const buf = await synthesizeEdgeChunk(chunk, edgeVoice);
      if (buf) {
        synthesized.push({ buffer: buf, pauseAfterMs: chunk.pauseAfterMs });
      }
    }

    if (synthesized.length === 0) return null;
    return polishAndStitchWithFfmpeg(synthesized);
  });
}

const EDGE_VOICE_LABELS: Record<EdgeVoiceChoice, string> = {
  "id-ID-GadisNeural": "Edge Neural - Gadis (ID)",
  "ms-MY-YasminNeural": "Edge Neural - Yasmin (Lembut)",
};

export async function GET() {
  const [primaryKey, ffmpegCaps] = await Promise.all([
    getPrimaryGeminiApiKey(),
    getFfmpegCapabilities(),
  ]);
  const now = Date.now();
  const inCooldown = geminiCooldownUntil > now;
  return NextResponse.json(
    {
      geminiTtsAvailable: Boolean(primaryKey),
      geminiCooldownUntil: inCooldown ? geminiCooldownUntil : null,
      geminiLastReason: inCooldown ? geminiLastFailureReason : null,
      neuralAvailable: true,
      ffmpegAvailable: ffmpegCaps.available,
      elevenLabsAvailable: Boolean(process.env.ELEVENLABS_API_KEY?.trim()),
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}

export async function POST(req: Request) {
  try {
    const body = await req.json();

    // Support explicit cooldown reset request (e.g. user clicked "Coba Gemini Lagi" after token reset)
    if (body && body.action === "reset_gemini_cooldown") {
      geminiCooldownUntil = 0;
      geminiLastFailureReason = null;
      const primaryKey = await getPrimaryGeminiApiKey();
      return NextResponse.json({
        ok: true,
        geminiTtsAvailable: Boolean(primaryKey),
      });
    }

    const parsed = TtsRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { fallback: "web-speech", error: "Teks TTS tidak valid." },
        { status: 400 }
      );
    }

    const humanized = humanizeIndonesianTTS(parsed.data.text, 640);
    if (!humanized) {
      return NextResponse.json({ fallback: "web-speech" }, { status: 200 });
    }

    const tone = normalizeSpeechTone(parsed.data.speechTone);
    const {
      provider,
      voiceStyle,
      preset,
      geminiVoice,
      edgeVoice,
      vibePreset,
      rate,
      resetGeminiCooldown,
    } = parsed.data;
    const resolvedVibe = resolveVoiceVibePreset(vibePreset ?? preset, tone);
    const geminiVoiceTag = geminiVoice ?? "auto";
    const requestedProvider = provider === "custom" ? "auto" : provider;
    const cacheKey = `silky-warm-v8|${requestedProvider}|${geminiVoiceTag}|${edgeVoice}|${voiceStyle}|${resolvedVibe}|${tone}|${humanized}`;

    if (!resetGeminiCooldown) {
      const cached = readTtsCache(cacheKey);
      if (cached) {
        return new NextResponse(new Uint8Array(cached.audio), {
          status: 200,
          headers: {
            "Content-Type": cached.contentType,
            "Cache-Control": "private, max-age=300",
            "X-TTS-Provider": cached.provider,
            "X-TTS-Voice-Vibe": resolvedVibe,
            "X-TTS-Cache": "HIT",
          },
        });
      }
    }

    let fallbackReason: GeminiFailureReason | null = null;
    let fallbackCooldownUntil: number | null = null;

    // 1. Ultra-Natural Gemini Native Human Audio TTS (when auto/gemini & API key available)
    if (requestedProvider === "auto" || requestedProvider === "gemini") {
      const geminiRes = await synthesizeGeminiTts(
        humanized,
        tone,
        voiceStyle,
        preset,
        rate,
        Boolean(resetGeminiCooldown),
        geminiVoice
      );
      if (geminiRes.ok) {
        const geminiLabel = `Gemini TTS - ${geminiRes.voiceUsed} (${geminiRes.modelUsed})`;
        writeTtsCache(
          cacheKey,
          geminiRes.buffer,
          "audio/wav",
          geminiLabel
        );
        return new NextResponse(new Uint8Array(geminiRes.buffer), {
          status: 200,
          headers: {
            "Content-Type": "audio/wav",
            "Cache-Control": "private, max-age=300",
            "X-TTS-Provider": geminiLabel,
            "X-TTS-Voice-Vibe": resolvedVibe,
            "X-TTS-Polish": "gemini-native-human",
          },
        });
      }
      fallbackReason = geminiRes.reason;
      fallbackCooldownUntil = geminiRes.cooldownUntil;
    }

    // 2. ElevenLabs when explicitly requested
    if (requestedProvider === "elevenlabs") {
      const elevenBuffer = await synthesizeElevenLabs(humanized, tone, preset);
      if (elevenBuffer) {
        writeTtsCache(cacheKey, elevenBuffer, "audio/mpeg", "elevenlabs");
        return new NextResponse(new Uint8Array(elevenBuffer), {
          status: 200,
          headers: {
            "Content-Type": "audio/mpeg",
            "Cache-Control": "private, max-age=300",
            "X-TTS-Provider": "elevenlabs",
            "X-TTS-Voice-Vibe": resolvedVibe,
          },
        });
      }
    }

    // 3. Silky-Smooth Warm Rp0 Gratis Edge Neural TTS (user-selectable voice model + anti-cempreng EQ)
    const edgeRes = await synthesizeEdgeNeuralExpressive(
      humanized,
      resolvedVibe,
      edgeVoice,
      voiceStyle
    );
    if (edgeRes) {
      const baseLabel = EDGE_VOICE_LABELS[edgeVoice] ?? `Edge - ${edgeVoice}`;
      const providerTag = edgeRes.polished
        ? `${baseLabel} (Halus)`
        : baseLabel;
      writeTtsCache(
        `silky-warm-v8|neural|${geminiVoiceTag}|${edgeVoice}|${voiceStyle}|${resolvedVibe}|${tone}|${humanized}`,
        edgeRes.buffer,
        "audio/mpeg",
        providerTag
      );
      const headers: Record<string, string> = {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "private, max-age=300",
        "X-TTS-Provider": providerTag,
        "X-TTS-Voice-Vibe": resolvedVibe,
        "X-TTS-Polish": edgeRes.polished ? "ffmpeg-silky-warm" : "raw",
      };
      if (fallbackReason) headers["X-TTS-Fallback-Reason"] = fallbackReason;
      if (fallbackCooldownUntil) {
        headers["X-TTS-Cooldown-Until"] = String(fallbackCooldownUntil);
      }
      return new NextResponse(new Uint8Array(edgeRes.buffer), {
        status: 200,
        headers,
      });
    }

    // 4. Fallback gracefully to browser Web Speech API with reason metadata
    return NextResponse.json(
      {
        fallback: "web-speech",
        provider: "web-speech",
        fallbackReason,
        cooldownUntil: fallbackCooldownUntil,
      },
      { status: 200 }
    );
  } catch {
    return NextResponse.json(
      {
        fallback: "web-speech",
        provider: "web-speech",
        fallbackReason: "unavailable",
      },
      { status: 200 }
    );
  }
}
