import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type AIProviderName = "gemini" | "groq" | "openrouter" | "ollama" | "smart-offline";

export interface ResolvedCandidate {
  id?: string;
  tier: 1 | 2 | 3;
  provider: Exclude<AIProviderName, "smart-offline">;
  modelId: string;
  model: LanguageModel;
  supportsVision: boolean;
  usageCount?: number;
}

export interface AutoConnectResult<T> {
  data: T;
  engineUsed: string;
  tier: 1 | 2 | 3 | 4;
}

export interface AIProviderStatus {
  ready: boolean;
  provider: AIProviderName;
  modelId: string;
  engineLabel: string;
  supportsVision: boolean;
}

interface PoolKeyRow {
  id: string;
  provider: string;
  api_key: string;
  model_id: string | null;
  priority: number;
  usage_count: number;
  is_active: boolean;
  cooldown_until: string | null;
}

const COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes
const OLLAMA_PROBE_TIMEOUT_MS = 1500;

function isRateLimitError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return /429|RESOURCE_EXHAUSTED|rate[_\s-]?limit|quota|too many requests/i.test(
    msg
  );
}

function buildModelForProvider(
  provider: "gemini" | "groq" | "openrouter",
  apiKey: string,
  customModelId?: string | null,
  hasImage?: boolean
): Omit<ResolvedCandidate, "id" | "tier" | "usageCount"> {
  if (provider === "gemini") {
    const modelId =
      customModelId?.trim() ||
      process.env.GEMINI_MODEL?.trim() ||
      "gemini-2.5-flash";
    const google = createGoogleGenerativeAI({ apiKey });
    return {
      provider: "gemini",
      modelId,
      model: google(modelId),
      supportsVision: true,
    };
  }

  if (provider === "groq") {
    const baseURL =
      process.env.GROQ_BASE_URL?.trim() || "https://api.groq.com/openai/v1";
    const visionModel = process.env.GROQ_VISION_MODEL?.trim();
    const modelId =
      hasImage && visionModel
        ? visionModel
        : customModelId?.trim() ||
          process.env.GROQ_MODEL?.trim() ||
          "llama-3.3-70b-versatile";
    const groq = createOpenAI({ name: "groq", apiKey, baseURL });
    return {
      provider: "groq",
      modelId,
      model: groq.chat(modelId),
      supportsVision: Boolean(visionModel),
    };
  }

  // OpenRouter (OpenAI-compatible)
  const baseURL =
    process.env.OPENROUTER_BASE_URL?.trim() || "https://openrouter.ai/api/v1";
  const modelId =
    customModelId?.trim() ||
    process.env.OPENROUTER_MODEL?.trim() ||
    "google/gemini-2.0-flash-001";
  const openrouter = createOpenAI({ name: "openrouter", apiKey, baseURL });
  return {
    provider: "openrouter",
    modelId,
    model: openrouter.chat(modelId),
    supportsVision: true,
  };
}

/**
 * Tier 1: Fetch active, non-cooled-down keys from Supabase `ai_provider_keys`.
 */
async function loadTier1PoolCandidates(
  hasImage: boolean
): Promise<ResolvedCandidate[]> {
  const admin = createSupabaseAdminClient();
  if (!admin) return [];

  try {
    const nowIso = new Date().toISOString();
    const { data, error } = await admin
      .from("ai_provider_keys")
      .select("id, provider, api_key, model_id, priority, usage_count, is_active, cooldown_until")
      .eq("is_active", true)
      .or(`cooldown_until.is.null,cooldown_until.lt.${nowIso}`)
      .order("priority", { ascending: true })
      .order("usage_count", { ascending: true })
      .limit(10);

    if (error || !Array.isArray(data)) return [];

    const candidates: ResolvedCandidate[] = [];
    for (const row of data as PoolKeyRow[]) {
      const prov = row.provider?.trim().toLowerCase();
      if (prov !== "gemini" && prov !== "groq" && prov !== "openrouter") {
        continue;
      }
      if (!row.api_key?.trim()) continue;
      const built = buildModelForProvider(
        prov,
        row.api_key.trim(),
        row.model_id,
        hasImage
      );
      if (hasImage && !built.supportsVision) continue;

      candidates.push({
        id: row.id,
        tier: 1,
        usageCount: row.usage_count ?? 0,
        ...built,
      });
    }
    return candidates;
  } catch {
    return [];
  }
}

async function markPoolKeyCooldown(keyId: string, errMessage: string) {
  const admin = createSupabaseAdminClient();
  if (!admin) return;
  try {
    await admin
      .from("ai_provider_keys")
      .update({
        cooldown_until: new Date(Date.now() + COOLDOWN_MS).toISOString(),
        last_error: errMessage.slice(0, 280),
      })
      .eq("id", keyId);
  } catch {
    // Non-blocking
  }
}

async function incrementPoolKeyUsage(keyId: string, currentCount: number) {
  const admin = createSupabaseAdminClient();
  if (!admin) return;
  try {
    await admin
      .from("ai_provider_keys")
      .update({
        usage_count: currentCount + 1,
        last_error: null,
      })
      .eq("id", keyId);
  } catch {
    // Non-blocking
  }
}

/**
 * Tier 2: Server Environment Fallback (Gemini -> Groq -> OpenRouter).
 */
function loadTier2EnvCandidates(hasImage: boolean): ResolvedCandidate[] {
  const list: ResolvedCandidate[] = [];

  const geminiKey =
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() ||
    process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    list.push({
      tier: 2,
      ...buildModelForProvider("gemini", geminiKey, null, hasImage),
    });
  }

  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) {
    const built = buildModelForProvider("groq", groqKey, null, hasImage);
    if (!hasImage || built.supportsVision) {
      list.push({ tier: 2, ...built });
    }
  }

  const openrouterKey = process.env.OPENROUTER_API_KEY?.trim();
  if (openrouterKey) {
    list.push({
      tier: 2,
      ...buildModelForProvider("openrouter", openrouterKey, null, hasImage),
    });
  }

  return list;
}

/**
 * Tier 3: Local Ollama probe with strict 1500ms timeout.
 */
async function probeTier3OllamaCandidate(): Promise<ResolvedCandidate | null> {
  const baseRoot =
    process.env.OLLAMA_BASE_URL?.trim().replace(/\/v1\/?$/, "") ||
    "http://127.0.0.1:11434";

  try {
    const res = await fetch(`${baseRoot}/api/tags`, {
      method: "GET",
      signal: AbortSignal.timeout(OLLAMA_PROBE_TIMEOUT_MS),
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      models?: { name?: string }[];
    };
    const firstModel =
      process.env.OLLAMA_MODEL?.trim() || json.models?.[0]?.name?.trim();
    if (!firstModel) return null;

    const ollama = createOpenAI({
      name: "ollama",
      apiKey: process.env.OLLAMA_API_KEY?.trim() || "ollama",
      baseURL: `${baseRoot}/v1`,
    });

    return {
      tier: 3,
      provider: "ollama",
      modelId: firstModel,
      model: ollama.chat(firstModel),
      supportsVision: true,
    };
  } catch {
    return null;
  }
}

/**
 * Multi-Tier Zero-Config Router:
 * Tier 1 (Supabase Pool + 15m Cooldown Rotation) -> Tier 2 (Server Env) ->
 * Tier 3 (Ollama Local 1500ms probe) -> Tier 4 (Deterministic Offline Smart Engine).
 */
export async function executeWithAutoConnectAI<T>(options: {
  hasImage?: boolean;
  quotaAllowed: boolean;
  task: (candidate: ResolvedCandidate) => Promise<T>;
  offlineFallback: () => T;
}): Promise<AutoConnectResult<T>> {
  const { hasImage = false, quotaAllowed, task, offlineFallback } = options;

  if (!quotaAllowed) {
    return {
      data: offlineFallback(),
      engineUsed: "smart-local-engine",
      tier: 4,
    };
  }

  // Tier 1: Supabase Pool
  const tier1 = await loadTier1PoolCandidates(hasImage);
  for (const candidate of tier1) {
    try {
      const data = await task(candidate);
      if (candidate.id) {
        void incrementPoolKeyUsage(candidate.id, candidate.usageCount ?? 0);
      }
      return {
        data,
        engineUsed: `${candidate.provider}:${candidate.modelId}`,
        tier: 1,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (candidate.id && isRateLimitError(err)) {
        await markPoolKeyCooldown(candidate.id, msg);
      }
      // Rotate silently to next candidate
    }
  }

  // Tier 2: Server Environment Fallback
  const tier2 = loadTier2EnvCandidates(hasImage);
  for (const candidate of tier2) {
    try {
      const data = await task(candidate);
      return {
        data,
        engineUsed: `${candidate.provider}:${candidate.modelId}`,
        tier: 2,
      };
    } catch {
      // Rotate silently to next provider
    }
  }

  // Tier 3: Ollama Local Probe (1500ms)
  const tier3 = await probeTier3OllamaCandidate();
  if (tier3) {
    try {
      const data = await task(tier3);
      return {
        data,
        engineUsed: `ollama:${tier3.modelId}`,
        tier: 3,
      };
    } catch {
      // Fall through to Tier 4
    }
  }

  // Tier 4: Deterministic Offline Smart Engine (never fails!)
  return {
    data: offlineFallback(),
    engineUsed: "smart-local-engine",
    tier: 4,
  };
}

/**
 * Safe public status summary for UI badge (never exposes any secret key).
 */
export async function getAIProviderStatus(): Promise<AIProviderStatus> {
  const tier1 = await loadTier1PoolCandidates(false);
  if (tier1.length > 0) {
    return {
      ready: true,
      provider: tier1[0].provider,
      modelId: tier1[0].modelId,
      engineLabel: "AI Cloud Siap Digunakan",
      supportsVision: true,
    };
  }

  const tier2 = loadTier2EnvCandidates(false);
  if (tier2.length > 0) {
    return {
      ready: true,
      provider: tier2[0].provider,
      modelId: tier2[0].modelId,
      engineLabel: "AI Siap Digunakan",
      supportsVision: tier2.some((c) => c.supportsVision),
    };
  }

  const tier3 = await probeTier3OllamaCandidate();
  if (tier3) {
    return {
      ready: true,
      provider: "ollama",
      modelId: tier3.modelId,
      engineLabel: "AI Lokal Siap Digunakan",
      supportsVision: true,
    };
  }

  return {
    ready: true,
    provider: "smart-offline",
    modelId: "smart-local-engine",
    engineLabel: "Smart Engine Lokal Aktif",
    supportsVision: true,
  };
}
