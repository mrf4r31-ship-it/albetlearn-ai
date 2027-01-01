import { NextResponse } from "next/server";
import { getAllGeminiApiKeys, getAllGroqApiKeys } from "@/lib/ai/provider";
import { resolveActorQuota } from "@/lib/ai/supabaseGuard";

export const runtime = "nodejs";
export const maxDuration = 25;
export const dynamic = "force-dynamic";

const MAX_AUDIO_BYTES = 4 * 1024 * 1024; // 4 MB safety cap (aman di bawah limit 4.5 MB Vercel)
const MIN_AUDIO_BYTES = 350; // Reject near-empty clicks / silent headers

const GEMINI_STT_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-3.5-flash",
] as const;

/** Common hallucinated whisper/LLM silence artifacts to strip cleanly */
const SILENCE_HALLUCINATION_RE =
  /^(?:\[?(?:hening|diam|silence|kosong|tidak ada suara|no speech|inaudible|musik|music|applause|blank_audio)\]?|terima kasih sudah menonton\.?|thank you for watching\.?|subtitles by.*|amara\.org.*|\.+|,+|-+|_+|\s*)$/i;

function normalizeAudioMimeForGemini(rawMime: string): string {
  const base = (rawMime || "audio/webm").split(";")[0].trim().toLowerCase();
  if (base === "audio/mp4" || base === "video/mp4" || base === "audio/x-m4a") {
    return "audio/m4a";
  }
  if (base === "video/webm") return "audio/webm";
  if (
    base === "audio/webm" ||
    base === "audio/ogg" ||
    base === "audio/wav" ||
    base === "audio/mp3" ||
    base === "audio/mpeg" ||
    base === "audio/aac" ||
    base === "audio/m4a" ||
    base === "audio/flac" ||
    base === "audio/opus"
  ) {
    return base;
  }
  return "audio/webm";
}

function extensionForMime(rawMime: string): string {
  const base = (rawMime || "audio/webm").split(";")[0].trim().toLowerCase();
  if (base.includes("mp4") || base.includes("m4a")) return "m4a";
  if (base.includes("ogg")) return "ogg";
  if (base.includes("wav")) return "wav";
  if (base.includes("mp3") || base.includes("mpeg")) return "mp3";
  if (base.includes("aac")) return "aac";
  return "webm";
}

function sanitizeTranscript(raw: string): string {
  const cleaned = raw
    .replace(/^["'`“”]+|["'`“”]+$/g, "")
    .replace(/^(?:transkrip|transcript|teks)\s*:\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "";
  if (SILENCE_HALLUCINATION_RE.test(cleaned)) return "";
  return cleaned;
}

async function transcribeWithGroqWhisper(
  audioBuffer: Buffer,
  mimeType: string,
  lang: string
): Promise<{ text: string; engine: string } | null> {
  const groqKeys = await getAllGroqApiKeys();
  if (groqKeys.length === 0) return null;

  const baseURL =
    process.env.GROQ_BASE_URL?.trim() || "https://api.groq.com/openai/v1";
  const ext = extensionForMime(mimeType);
  const cleanMime = (mimeType || "audio/webm").split(";")[0].trim() || "audio/webm";
  const isoLang = lang.toLowerCase().startsWith("en") ? "en" : "id";

  for (const apiKey of groqKeys.slice(0, 3)) {
    try {
      const form = new FormData();
      const blob = new Blob([new Uint8Array(audioBuffer)], { type: cleanMime });
      form.append("file", blob, `voice.${ext}`);
      form.append("model", "whisper-large-v3-turbo");
      form.append("language", isoLang);
      form.append("response_format", "json");
      form.append("temperature", "0");

      const res = await fetch(`${baseURL.replace(/\/$/, "")}/audio/transcriptions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        body: form,
        signal: AbortSignal.timeout(10_000),
      });

      if (!res.ok) continue;
      const data = (await res.json()) as { text?: string };
      const text = sanitizeTranscript(data?.text ?? "");
      return { text, engine: "groq:whisper-large-v3-turbo" };
    } catch {
      continue;
    }
  }
  return null;
}

async function transcribeWithGeminiAudio(
  audioBuffer: Buffer,
  mimeType: string,
  lang: string
): Promise<{ text: string; engine: string } | null> {
  const geminiKeys = await getAllGeminiApiKeys();
  if (geminiKeys.length === 0) return null;

  const geminiMime = normalizeAudioMimeForGemini(mimeType);
  const base64Audio = audioBuffer.toString("base64");
  const langHint = lang.toLowerCase().startsWith("en")
    ? "English (or Indonesian if spoken in Indonesian)"
    : "Bahasa Indonesia (termasuk istilah Inggris/kampus/sains bila diucapkan)";

  const prompt = [
    `Transkripsikan ucapan manusia pada audio ini ke teks murni dalam ${langHint}.`,
    "ATURAN KETAT:",
    "- Keluarkan HANYA teks persis apa yang diucapkan pengguna, tanpa tanda kutip, tanpa label, tanpa komentar tambahan.",
    "- Jika audio hanya berisi noise, hening, klik, napas, atau tidak ada ucapan manusia yang jelas, keluarkan string kosong.",
  ].join("\n");

  for (const apiKey of geminiKeys.slice(0, 3)) {
    for (const model of GEMINI_STT_MODELS) {
      try {
        const res = await fetch(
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
                    { text: prompt },
                    {
                      inlineData: {
                        mimeType: geminiMime,
                        data: base64Audio,
                      },
                    },
                  ],
                },
              ],
              generationConfig: {
                temperature: 0,
                maxOutputTokens: 256,
              },
            }),
            signal: AbortSignal.timeout(12_000),
          }
        );

        if (res.status === 401 || res.status === 403) {
          break; // Invalid key -> try next key
        }
        if (res.status === 429 || res.status === 503 || !res.ok) {
          continue; // Try next model
        }

        const json = (await res.json()) as {
          candidates?: {
            content?: {
              parts?: { text?: string }[];
            };
          }[];
        };

        const rawText =
          json.candidates?.[0]?.content?.parts
            ?.map((p) => p.text ?? "")
            .join(" ") ?? "";
        const text = sanitizeTranscript(rawText);
        return { text, engine: `gemini:${model}` };
      } catch {
        continue;
      }
    }
  }
  return null;
}

export async function POST(req: Request) {
  try {
    const actor = await resolveActorQuota(req);
    if (!actor.allowed) {
      return NextResponse.json(
        { error: "Kuota transkripsi harian tercapai." },
        { status: 429 }
      );
    }

    const contentType = req.headers.get("content-type") || "";
    let audioBuffer: Buffer | null = null;
    let mimeType = "audio/webm";
    let lang = "id-ID";

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("audio");
      const formLang = formData.get("lang");
      if (typeof formLang === "string" && formLang.trim()) {
        lang = formLang.trim();
      }
      if (file instanceof Blob) {
        mimeType = file.type || mimeType;
        audioBuffer = Buffer.from(await file.arrayBuffer());
      }
    } else if (contentType.includes("application/json")) {
      const body = (await req.json()) as {
        audioBase64?: string;
        mimeType?: string;
        lang?: string;
      };
      if (typeof body.lang === "string" && body.lang.trim()) {
        lang = body.lang.trim();
      }
      if (typeof body.mimeType === "string" && body.mimeType.trim()) {
        mimeType = body.mimeType.trim();
      }
      if (typeof body.audioBase64 === "string" && body.audioBase64.length > 0) {
        const cleanedB64 = body.audioBase64.replace(/^data:[^;]+;base64,/, "");
        audioBuffer = Buffer.from(cleanedB64, "base64");
      }
    } else {
      mimeType = contentType || "audio/webm";
      audioBuffer = Buffer.from(await req.arrayBuffer());
    }

    if (!audioBuffer || audioBuffer.byteLength < MIN_AUDIO_BYTES) {
      return NextResponse.json({ text: "", engine: "too-short" }, { status: 200 });
    }

    if (audioBuffer.byteLength > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { error: "Rekaman suara terlalu panjang (maks 4MB)." },
        { status: 413 }
      );
    }

    // 1. Primary ultra-fast STT: Groq Whisper Large v3 Turbo (~250ms) when Groq key exists
    const groqResult = await transcribeWithGroqWhisper(
      audioBuffer,
      mimeType,
      lang
    );
    if (groqResult) {
      return NextResponse.json(groqResult, {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      });
    }

    // 2. Native Gemini Multimodal Audio STT (uses existing project Gemini keys)
    const geminiResult = await transcribeWithGeminiAudio(
      audioBuffer,
      mimeType,
      lang
    );
    if (geminiResult) {
      return NextResponse.json(geminiResult, {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      });
    }

    return NextResponse.json(
      {
        error: "Layanan transkripsi suara server belum tersedia.",
        text: "",
      },
      { status: 503 }
    );
  } catch {
    return NextResponse.json(
      { error: "Gagal memproses audio suara.", text: "" },
      { status: 500 }
    );
  }
}
