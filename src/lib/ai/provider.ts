import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";

export type AIProviderName = "gemini" | "groq" | "ollama";

export interface ResolvedAIProvider {
  provider: AIProviderName;
  modelId: string;
  model: LanguageModel;
  supportsVision: boolean;
}

export interface AIProviderStatus {
  provider: AIProviderName;
  modelId: string;
  configured: boolean;
  supportsVision: boolean;
  hint: string;
}

export class AIProviderConfigError extends Error {
  public readonly provider: AIProviderName;
  public readonly missingEnvVar: string;

  constructor(provider: AIProviderName, missingEnvVar: string, message: string) {
    super(message);
    this.name = "AIProviderConfigError";
    this.provider = provider;
    this.missingEnvVar = missingEnvVar;
  }
}

function getGeminiApiKey(): string | undefined {
  return (
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    undefined
  );
}

function getGroqApiKey(): string | undefined {
  return process.env.GROQ_API_KEY?.trim() || undefined;
}

function parseProviderEnv(): AIProviderName | null {
  const raw = process.env.AI_PROVIDER?.trim().toLowerCase();
  if (raw === "gemini" || raw === "groq" || raw === "ollama") {
    return raw;
  }
  return null;
}

function pickActiveProvider(): AIProviderName {
  const explicit = parseProviderEnv();
  if (explicit) return explicit;

  // Default priority: Gemini -> Groq fallback -> Ollama local fallback
  if (getGeminiApiKey()) return "gemini";
  if (getGroqApiKey()) return "groq";
  if (process.env.OLLAMA_BASE_URL?.trim()) return "ollama";
  return "gemini";
}

export function getAIProviderStatus(): AIProviderStatus {
  const provider = pickActiveProvider();

  if (provider === "gemini") {
    const configured = Boolean(getGeminiApiKey());
    const modelId = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
    return {
      provider: "gemini",
      modelId,
      configured,
      supportsVision: true,
      hint: configured
        ? `Gemini (${modelId}) siap digunakan.`
        : "Set GOOGLE_GENERATIVE_AI_API_KEY di .env.local, atau gunakan 'Muat Modul Demo Instan'.",
    };
  }

  if (provider === "groq") {
    const configured = Boolean(getGroqApiKey());
    const modelId = process.env.GROQ_MODEL?.trim() || "llama-3.3-70b-versatile";
    return {
      provider: "groq",
      modelId,
      configured,
      supportsVision: Boolean(process.env.GROQ_VISION_MODEL?.trim()),
      hint: configured
        ? `Groq (${modelId}) siap digunakan.`
        : "Set GROQ_API_KEY di .env.local untuk memakai provider Groq.",
    };
  }

  const modelId = process.env.OLLAMA_MODEL?.trim() || "llama3.2";
  const baseURL = process.env.OLLAMA_BASE_URL?.trim() || "http://localhost:11434/v1";
  return {
    provider: "ollama",
    modelId,
    configured: true,
    supportsVision: true,
    hint: `Ollama lokal (${modelId}) di ${baseURL}. Pastikan daemon Ollama aktif.`,
  };
}

export function resolveAIModel(options?: { hasImage?: boolean }): ResolvedAIProvider {
  const provider = pickActiveProvider();
  const hasImage = Boolean(options?.hasImage);

  if (provider === "gemini") {
    const apiKey = getGeminiApiKey();
    if (!apiKey) {
      throw new AIProviderConfigError(
        "gemini",
        "GOOGLE_GENERATIVE_AI_API_KEY",
        "API key Gemini belum disetel. Tambahkan GOOGLE_GENERATIVE_AI_API_KEY di file .env.local (atau ganti AI_PROVIDER=groq / AI_PROVIDER=ollama), atau klik 'Muat Modul Demo Instan' untuk mencoba langsung tanpa API key."
      );
    }
    const modelId = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
    const google = createGoogleGenerativeAI({ apiKey });
    return {
      provider: "gemini",
      modelId,
      model: google(modelId),
      supportsVision: true,
    };
  }

  if (provider === "groq") {
    const apiKey = getGroqApiKey();
    if (!apiKey) {
      throw new AIProviderConfigError(
        "groq",
        "GROQ_API_KEY",
        "API key Groq belum disetel. Tambahkan GROQ_API_KEY di file .env.local, atau ubah AI_PROVIDER ke gemini / ollama."
      );
    }
    const baseURL =
      process.env.GROQ_BASE_URL?.trim() || "https://api.groq.com/openai/v1";
    const modelId =
      hasImage && process.env.GROQ_VISION_MODEL?.trim()
        ? process.env.GROQ_VISION_MODEL.trim()
        : process.env.GROQ_MODEL?.trim() || "llama-3.3-70b-versatile";
    const groq = createOpenAI({
      name: "groq",
      apiKey,
      baseURL,
    });
    return {
      provider: "groq",
      modelId,
      model: groq.chat(modelId),
      supportsVision: Boolean(process.env.GROQ_VISION_MODEL?.trim()),
    };
  }

  // Local Ollama via OpenAI-compatible Chat Completions endpoint
  const baseURL =
    process.env.OLLAMA_BASE_URL?.trim() || "http://localhost:11434/v1";
  const modelId =
    hasImage && process.env.OLLAMA_VISION_MODEL?.trim()
      ? process.env.OLLAMA_VISION_MODEL.trim()
      : process.env.OLLAMA_MODEL?.trim() || "llama3.2";
  const ollama = createOpenAI({
    name: "ollama",
    apiKey: process.env.OLLAMA_API_KEY?.trim() || "ollama",
    baseURL,
  });

  return {
    provider: "ollama",
    modelId,
    model: ollama.chat(modelId),
    supportsVision: true,
  };
}
