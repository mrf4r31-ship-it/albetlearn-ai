import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type AIProviderName =
  | "gemini"
  | "groq"
  | "openrouter"
  | "ollama"
  | "smart-offline";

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
  connected: boolean;
  ready: boolean;
  activeProvider: AIProviderName;
  provider: AIProviderName;
  modelId: string;
  modeLabel: string;
  engineLabel: string;
  supportsVision: boolean;
}

interface PoolKeyRow {
  id: string;
  provider: string;
  api_key: string;
  model_id?: string | null;
  model?: string | null;
  priority: number;
  usage_count: number;
  is_active: boolean;
  cooldown_until: string | null;
}

const COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes
const OLLAMA_PROBE_TIMEOUT_MS = 1500;
const SUPABASE_POOL_TIMEOUT_MS = 3500;

function cleanEnv(value: string | undefined | null): string {
  if (!value) return "";
  let cleaned = value.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

function splitEnvKeys(...rawValues: (string | undefined)[]): string[] {
  const keys = new Set<string>();
  for (const raw of rawValues) {
    const cleaned = cleanEnv(raw);
    if (!cleaned) continue;
    for (const part of cleaned.split(/[\r\n,]+/)) {
      const k = cleanEnv(part);
      if (k) keys.add(k);
    }
  }
  return Array.from(keys);
}

const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const FALLBACK_GEMINI_MODEL = "gemini-3.5-flash";
const DEFAULT_GROQ_MODEL = "llama-3.1-8b-instant";
const DEFAULT_OPENROUTER_MODEL = "google/gemini-2.0-flash-001";

const DEPRECATED_MODEL_MAP: Record<
  "gemini" | "groq" | "openrouter",
  Record<string, string>
> = {
  gemini: {
    "gemini-2.5-flash": DEFAULT_GEMINI_MODEL,
    "gemini-2.5-flash-lite": DEFAULT_GEMINI_MODEL,
    "gemini-2.5-pro": FALLBACK_GEMINI_MODEL,
    "gemini-2.0-flash": DEFAULT_GEMINI_MODEL,
    "gemini-1.5-flash": DEFAULT_GEMINI_MODEL,
    "gemini-1.5-pro": FALLBACK_GEMINI_MODEL,
  },
  groq: {
    "llama-3.3-70b-versatile": DEFAULT_GROQ_MODEL,
    "llama3-70b-8192": DEFAULT_GROQ_MODEL,
    "llama3-8b-8192": DEFAULT_GROQ_MODEL,
  },
  openrouter: {
    "google/gemini-2.5-flash": DEFAULT_OPENROUTER_MODEL,
  },
};

/**
 * Automatically maps deprecated/legacy model names from Supabase `ai_provider_keys`
 * or server environment variables to active production models.
 */
export function normalizeModelId(
  provider: "gemini" | "groq" | "openrouter",
  rawModelId?: string | null
): string | undefined {
  const trimmed = cleanEnv(rawModelId);
  if (!trimmed) return undefined;
  const mapped = DEPRECATED_MODEL_MAP[provider][trimmed.toLowerCase()];
  return mapped ?? trimmed;
}

function resolveGeminiModelSequence(customModelId?: string | null): string[] {
  const normalized =
    normalizeModelId("gemini", customModelId) ||
    normalizeModelId("gemini", process.env.GEMINI_MODEL) ||
    DEFAULT_GEMINI_MODEL;

  const sequence = [normalized];
  if (normalized !== FALLBACK_GEMINI_MODEL) {
    sequence.push(FALLBACK_GEMINI_MODEL);
  }
  return sequence;
}

function isRateLimitError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return /429|RESOURCE_EXHAUSTED|rate[_\s-]?limit|quota|too many requests/i.test(
    msg
  );
}

/**
 * Produces a concise, secret-safe error summary for server-side logs.
 * Never includes API keys or authorization headers.
 */
function summarizeErrorForLog(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? "unknown error");
  return raw
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, "[redacted]")
    .replace(/gsk_[0-9A-Za-z_-]{10,}/g, "[redacted]")
    .replace(/sk-[0-9A-Za-z_-]{10,}/g, "[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
}

export function formatEngineDisplayLabel(engineUsed: string): string {
  const lower = engineUsed.toLowerCase();
  if (lower === "cache") return "Cache Instan";
  if (lower.startsWith("gemini")) return "AI Cloud (Gemini)";
  if (lower.startsWith("groq")) return "AI Cloud (Groq)";
  if (lower.startsWith("openrouter")) return "AI Cloud (OpenRouter)";
  if (lower.startsWith("ollama")) return "AI Lokal (Ollama)";
  return "Smart Engine Lokal";
}

function buildModelForProvider(
  provider: "gemini" | "groq" | "openrouter",
  apiKey: string,
  customModelId?: string | null,
  hasImage?: boolean
): Omit<ResolvedCandidate, "id" | "tier" | "usageCount"> {
  if (provider === "gemini") {
    const modelId =
      normalizeModelId("gemini", customModelId) ||
      normalizeModelId("gemini", process.env.GEMINI_MODEL) ||
      DEFAULT_GEMINI_MODEL;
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
      cleanEnv(process.env.GROQ_BASE_URL) || "https://api.groq.com/openai/v1";
    const visionModel = cleanEnv(process.env.GROQ_VISION_MODEL);
    const modelId =
      hasImage && visionModel
        ? visionModel
        : normalizeModelId("groq", customModelId) ||
          normalizeModelId("groq", process.env.GROQ_MODEL) ||
          DEFAULT_GROQ_MODEL;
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
    cleanEnv(process.env.OPENROUTER_BASE_URL) || "https://openrouter.ai/api/v1";
  const modelId =
    normalizeModelId("openrouter", customModelId) ||
    normalizeModelId("openrouter", process.env.OPENROUTER_MODEL) ||
    DEFAULT_OPENROUTER_MODEL;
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
 * Strictly bounded by a short timeout so a slow/misconfigured Supabase project
 * can never block Tier 2 server environment variable detection on Vercel.
 */
async function loadTier1PoolCandidates(
  hasImage: boolean
): Promise<ResolvedCandidate[]> {
  try {
    const admin = createSupabaseAdminClient();
    if (!admin) return [];

    const nowIso = new Date().toISOString();

    const queryPool = async (): Promise<{
      data: PoolKeyRow[] | null;
      error: { message: string; code?: string } | null;
    }> => {
      const primary = await admin
        .from("ai_provider_keys")
        .select(
          "id, provider, api_key, model_id, priority, usage_count, is_active, cooldown_until"
        )
        .eq("is_active", true)
        .or(`cooldown_until.is.null,cooldown_until.lt.${nowIso}`)
        .order("priority", { ascending: true })
        .order("usage_count", { ascending: true })
        .limit(12);

      // Compatibility fallback if the table uses column `model` instead of `model_id`
      if (
        primary.error &&
        (primary.error.code === "42703" ||
          /model_id/i.test(primary.error.message))
      ) {
        const legacy = await admin
          .from("ai_provider_keys")
          .select("*")
          .eq("is_active", true)
          .or(`cooldown_until.is.null,cooldown_until.lt.${nowIso}`)
          .order("priority", { ascending: true })
          .order("usage_count", { ascending: true })
          .limit(12);
        return {
          data: (legacy.data as PoolKeyRow[] | null) ?? null,
          error: legacy.error,
        };
      }

      return {
        data: (primary.data as PoolKeyRow[] | null) ?? null,
        error: primary.error,
      };
    };

    const result = await Promise.race([
      queryPool(),
      new Promise<null>((resolve) =>
        setTimeout(() => resolve(null), SUPABASE_POOL_TIMEOUT_MS)
      ),
    ]);

    if (!result) {
      console.warn(
        "[AlbetLearn AI] Tier 1 pool query timed out; falling back to server env."
      );
      return [];
    }

    const { data, error } = result;

    if (error || !Array.isArray(data)) {
      if (error) {
        console.warn(
          `[AlbetLearn AI] Tier 1 pool query skipped: ${summarizeErrorForLog(
            error.message
          )}`
        );
      }
      return [];
    }

    const candidates: ResolvedCandidate[] = [];
    for (const row of data) {
      const rawProv = cleanEnv(row.provider).toLowerCase();
      const prov = rawProv === "google" ? "gemini" : rawProv;
      if (prov !== "gemini" && prov !== "groq" && prov !== "openrouter") {
        continue;
      }
      const apiKey = cleanEnv(row.api_key);
      if (!apiKey) continue;

      const rowModel = row.model_id ?? row.model ?? null;

      if (prov === "gemini") {
        const geminiModels = resolveGeminiModelSequence(rowModel);
        for (const modelId of geminiModels) {
          const built = buildModelForProvider(
            "gemini",
            apiKey,
            modelId,
            hasImage
          );
          candidates.push({
            id: row.id,
            tier: 1,
            usageCount: row.usage_count ?? 0,
            ...built,
          });
        }
        continue;
      }

      const built = buildModelForProvider(prov, apiKey, rowModel, hasImage);
      if (hasImage && !built.supportsVision) continue;

      candidates.push({
        id: row.id,
        tier: 1,
        usageCount: row.usage_count ?? 0,
        ...built,
      });
    }
    return candidates;
  } catch (err) {
    console.warn(
      `[AlbetLearn AI] Tier 1 pool unreachable: ${summarizeErrorForLog(err)}`
    );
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
 * Tier 2: Server Environment Fallback.
 * Supports GOOGLE_GENERATIVE_AI_API_KEYS, GOOGLE_GENERATIVE_AI_API_KEY,
 * GEMINI_API_KEY, GOOGLE_API_KEY, GROQ_API_KEYS, GROQ_API_KEY, and OPENROUTER_API_KEY seamlessly.
 */
function readRuntimeEnv(key: string): string | undefined {
  return process.env[key];
}

function loadTier2EnvCandidates(hasImage: boolean): ResolvedCandidate[] {
  const list: ResolvedCandidate[] = [];

  try {
    const geminiKeys = splitEnvKeys(
      readRuntimeEnv("GOOGLE_GENERATIVE_AI_API_KEYS"),
      readRuntimeEnv("GOOGLE_GENERATIVE_AI_API_KEY"),
      readRuntimeEnv("GEMINI_API_KEY"),
      readRuntimeEnv("GOOGLE_API_KEY")
    );

    const geminiModels = resolveGeminiModelSequence(
      readRuntimeEnv("GEMINI_MODEL")
    );

    for (const key of geminiKeys) {
      for (const modelId of geminiModels) {
        list.push({
          tier: 2,
          ...buildModelForProvider("gemini", key, modelId, hasImage),
        });
      }
    }
  } catch (err) {
    console.warn(
      `[AlbetLearn AI] Tier 2 Gemini env load warning: ${summarizeErrorForLog(err)}`
    );
  }

  try {
    const groqKeys = splitEnvKeys(
      readRuntimeEnv("GROQ_API_KEYS"),
      readRuntimeEnv("GROQ_API_KEY")
    );
    for (const groqKey of groqKeys) {
      const built = buildModelForProvider("groq", groqKey, null, hasImage);
      if (!hasImage || built.supportsVision) {
        list.push({ tier: 2, ...built });
      }
    }
  } catch (err) {
    console.warn(
      `[AlbetLearn AI] Tier 2 Groq env load warning: ${summarizeErrorForLog(err)}`
    );
  }

  try {
    const openrouterKeys = splitEnvKeys(readRuntimeEnv("OPENROUTER_API_KEY"));
    for (const openrouterKey of openrouterKeys) {
      list.push({
        tier: 2,
        ...buildModelForProvider("openrouter", openrouterKey, null, hasImage),
      });
    }
  } catch (err) {
    console.warn(
      `[AlbetLearn AI] Tier 2 OpenRouter env load warning: ${summarizeErrorForLog(err)}`
    );
  }

  return list;
}

/**
 * Tier 3: Local Ollama probe with strict 1500ms timeout.
 */
async function probeTier3OllamaCandidate(): Promise<ResolvedCandidate | null> {
  const configuredUrl = process.env.OLLAMA_BASE_URL?.trim();
  const isVercel = process.env.VERCEL === "1";

  // Di Vercel Serverless, 127.0.0.1 Ollama tidak tersedia — lewati probe agar tidak membuang 1.5s latency
  if (
    isVercel &&
    (!configuredUrl ||
      /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?/i.test(
        configuredUrl
      ))
  ) {
    return null;
  }

  const baseRoot =
    configuredUrl?.replace(/\/v1\/?$/, "") || "http://127.0.0.1:11434";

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

const DEFAULT_PROVIDER_TIMEOUTS_MS: Record<
  Exclude<AIProviderName, "smart-offline">,
  number
> = {
  gemini: 32_000,
  groq: 14_000,
  openrouter: 14_000,
  ollama: 10_000,
};

async function runWithTimeoutBudget<T>(
  candidate: ResolvedCandidate,
  timeoutMs: number,
  task: (candidate: ResolvedCandidate, abortSignal: AbortSignal) => Promise<T>
): Promise<T> {
  const signal = AbortSignal.timeout(Math.max(1500, timeoutMs));
  let timerId: ReturnType<typeof setTimeout> | undefined;
  const hardTimeout = new Promise<never>((_, reject) => {
    timerId = setTimeout(() => {
      reject(
        new Error(
          `Timeout ${Math.round(timeoutMs / 1000)}s pada ${candidate.provider}/${candidate.modelId}`
        )
      );
    }, Math.max(2000, timeoutMs + 500));
  });

  try {
    return await Promise.race([task(candidate, signal), hardTimeout]);
  } finally {
    if (timerId !== undefined) clearTimeout(timerId);
  }
}

/**
 * Multi-Tier Zero-Config Router:
 * Tier 1 (Supabase Pool + 15m Cooldown Rotation) -> Tier 2 (Server Env incl. multi-key) ->
 * Tier 3 (Ollama Local 1500ms probe) -> Tier 4 (Deterministic Offline Smart Engine).
 * Enforces tiered AbortSignal timeouts & total deadline so Vercel serverless functions never 504.
 */
export async function executeWithAutoConnectAI<T>(options: {
  hasImage?: boolean;
  quotaAllowed: boolean;
  totalBudgetMs?: number;
  providerTimeoutsMs?: Partial<
    Record<Exclude<AIProviderName, "smart-offline">, number>
  >;
  task: (candidate: ResolvedCandidate, abortSignal: AbortSignal) => Promise<T>;
  offlineFallback: () => T;
}): Promise<AutoConnectResult<T>> {
  const {
    hasImage = false,
    quotaAllowed,
    totalBudgetMs = 50_000,
    providerTimeoutsMs,
    task,
    offlineFallback,
  } = options;

  if (!quotaAllowed) {
    return {
      data: offlineFallback(),
      engineUsed: "smart-local-engine",
      tier: 4,
    };
  }

  const deadline = Date.now() + Math.max(8_000, totalBudgetMs);
  const resolveTimeout = (candidate: ResolvedCandidate): number | null => {
    const remaining = deadline - Date.now();
    if (remaining < 3_500) return null;
    const configured =
      providerTimeoutsMs?.[candidate.provider] ??
      DEFAULT_PROVIDER_TIMEOUTS_MS[candidate.provider];
    return Math.min(configured, Math.max(3_000, remaining - 1_500));
  };

  // Tier 1: Supabase Pool
  const tier1 = await loadTier1PoolCandidates(hasImage);
  const cooledDownKeyIds = new Set<string>();
  for (const candidate of tier1) {
    if (candidate.id && cooledDownKeyIds.has(candidate.id)) {
      continue;
    }
    const timeoutMs = resolveTimeout(candidate);
    if (timeoutMs === null) {
      console.warn(
        "[AlbetLearn AI] Total time budget nearly exhausted; switching to Smart Engine Lokal."
      );
      break;
    }
    try {
      const data = await runWithTimeoutBudget(candidate, timeoutMs, task);
      if (candidate.id) {
        void incrementPoolKeyUsage(candidate.id, candidate.usageCount ?? 0);
      }
      return {
        data,
        engineUsed: `${candidate.provider}:${candidate.modelId}`,
        tier: 1,
      };
    } catch (err) {
      const safeErr = summarizeErrorForLog(err);
      console.warn(
        `[AlbetLearn AI] Tier 1 (${candidate.provider}/${candidate.modelId}) failover: ${safeErr}`
      );
      if (candidate.id && isRateLimitError(err)) {
        cooledDownKeyIds.add(candidate.id);
        await markPoolKeyCooldown(candidate.id, safeErr);
      }
    }
  }

  // Tier 2: Server Environment Fallback
  const tier2 = loadTier2EnvCandidates(hasImage);
  for (let i = 0; i < tier2.length; i++) {
    const candidate = tier2[i];
    const timeoutMs = resolveTimeout(candidate);
    if (timeoutMs === null) {
      console.warn(
        "[AlbetLearn AI] Total time budget nearly exhausted during Tier 2; switching to Smart Engine Lokal."
      );
      break;
    }
    try {
      const data = await runWithTimeoutBudget(candidate, timeoutMs, task);
      return {
        data,
        engineUsed: `${candidate.provider}:${candidate.modelId}`,
        tier: 2,
      };
    } catch (err) {
      console.warn(
        `[AlbetLearn AI] Tier 2 #${i + 1} (${candidate.provider}/${candidate.modelId}) failover: ${summarizeErrorForLog(
          err
        )}`
      );
    }
  }

  // Tier 3: Ollama Local Probe (1500ms)
  if (deadline - Date.now() >= 5_000) {
    const tier3 = await probeTier3OllamaCandidate();
    if (tier3) {
      const timeoutMs = resolveTimeout(tier3);
      if (timeoutMs !== null) {
        try {
          const data = await runWithTimeoutBudget(tier3, timeoutMs, task);
          return {
            data,
            engineUsed: `ollama:${tier3.modelId}`,
            tier: 3,
          };
        } catch (err) {
          console.warn(
            `[AlbetLearn AI] Tier 3 (ollama/${tier3.modelId}) failover: ${summarizeErrorForLog(
              err
            )}`
          );
        }
      }
    }
  }

  // Tier 4: Deterministic Offline Smart Engine (never fails, never 504s!)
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
      connected: true,
      ready: true,
      activeProvider: tier1[0].provider,
      provider: tier1[0].provider,
      modelId: tier1[0].modelId,
      modeLabel: "AI Cloud Siap",
      engineLabel: "AI Cloud Siap Digunakan",
      supportsVision: true,
    };
  }

  const tier2 = loadTier2EnvCandidates(false);
  if (tier2.length > 0) {
    return {
      connected: true,
      ready: true,
      activeProvider: tier2[0].provider,
      provider: tier2[0].provider,
      modelId: tier2[0].modelId,
      modeLabel: "AI Cloud Siap",
      engineLabel: "AI Siap Digunakan",
      supportsVision: tier2.some((c) => c.supportsVision),
    };
  }

  const tier3 = await probeTier3OllamaCandidate();
  if (tier3) {
    return {
      connected: true,
      ready: true,
      activeProvider: "ollama",
      provider: "ollama",
      modelId: tier3.modelId,
      modeLabel: "AI Lokal Siap",
      engineLabel: "AI Lokal Siap Digunakan",
      supportsVision: true,
    };
  }

  return {
    connected: false,
    ready: true,
    activeProvider: "smart-offline",
    provider: "smart-offline",
    modelId: "smart-local-engine",
    modeLabel: "Smart Engine Lokal",
    engineLabel: "Smart Engine Lokal Aktif",
    supportsVision: true,
  };
}

/**
 * Returns ALL configured Gemini API keys (comma-separated env keys + Tier-1
 * Supabase pool keys) for seamless multi-key rotation on 429 rate limits.
 */
export async function getAllGeminiApiKeys(): Promise<string[]> {
  const keys = new Set<string>(
    splitEnvKeys(
      readRuntimeEnv("GOOGLE_GENERATIVE_AI_API_KEYS"),
      readRuntimeEnv("GOOGLE_GENERATIVE_AI_API_KEY"),
      readRuntimeEnv("GEMINI_API_KEY"),
      readRuntimeEnv("GOOGLE_API_KEY")
    )
  );

  try {
    const supabase = createSupabaseAdminClient();
    if (supabase) {
      const nowIso = new Date().toISOString();
      const { data } = await supabase
        .from("ai_provider_keys")
        .select("api_key, provider, is_active, cooldown_until, priority")
        .in("provider", ["gemini", "google"])
        .eq("is_active", true)
        .order("priority", { ascending: true })
        .limit(10);
      for (const row of (data ?? []) as {
        api_key?: string;
        cooldown_until?: string | null;
      }[]) {
        if (row.cooldown_until && row.cooldown_until > nowIso) continue;
        const k = cleanEnv(row.api_key);
        if (k) keys.add(k);
      }
    }
  } catch {
    // Ignore Supabase lookup failure; env keys still work
  }

  return Array.from(keys);
}

/**
 * Fast Gemini API key resolver (checks runtime env immediately in 0ms,
 * falls back to Tier-1 Supabase pool only if env is absent).
 */
export async function getPrimaryGeminiApiKey(): Promise<string | null> {
  const envKeys = splitEnvKeys(
    readRuntimeEnv("GOOGLE_GENERATIVE_AI_API_KEYS"),
    readRuntimeEnv("GOOGLE_GENERATIVE_AI_API_KEY"),
    readRuntimeEnv("GEMINI_API_KEY"),
    readRuntimeEnv("GOOGLE_API_KEY")
  );
  if (envKeys.length > 0) return envKeys[0];

  const all = await getAllGeminiApiKeys();
  return all[0] ?? null;
}

/**
 * Returns ALL configured Groq API keys (env keys + Tier-1 Supabase pool keys)
 * for ultra-fast Whisper STT (`whisper-large-v3-turbo`) and streaming failover.
 */
export async function getAllGroqApiKeys(): Promise<string[]> {
  const keys = new Set<string>(
    splitEnvKeys(
      readRuntimeEnv("GROQ_API_KEYS"),
      readRuntimeEnv("GROQ_API_KEY")
    )
  );

  try {
    const supabase = createSupabaseAdminClient();
    if (supabase) {
      const nowIso = new Date().toISOString();
      const { data } = await supabase
        .from("ai_provider_keys")
        .select("api_key, provider, is_active, cooldown_until, priority")
        .eq("provider", "groq")
        .eq("is_active", true)
        .order("priority", { ascending: true })
        .limit(8);
      for (const row of (data ?? []) as {
        api_key?: string;
        cooldown_until?: string | null;
      }[]) {
        if (row.cooldown_until && row.cooldown_until > nowIso) continue;
        const k = cleanEnv(row.api_key);
        if (k) keys.add(k);
      }
    }
  } catch {
    // Ignore Supabase lookup failure; env keys still work
  }

  return Array.from(keys);
}

/**
 * Resolves the single fastest streaming model candidate with zero blocking
 * overhead when env keys are configured (ideal for <500ms voice chat TTFT).
 */
export async function getFastStreamingCandidate(): Promise<ResolvedCandidate | null> {
  const candidates = await getFastStreamingCandidates(1);
  return candidates[0] ?? null;
}

/**
 * Resolves an ordered list of fast streaming candidates for resilient real-time
 * voice-call failover when a primary key hits 429 rate limit or transient errors.
 */
export async function getFastStreamingCandidates(
  limit = 4
): Promise<ResolvedCandidate[]> {
  const out: ResolvedCandidate[] = [];
  const tier2 = loadTier2EnvCandidates(false);
  for (const c of tier2) {
    out.push(c);
    if (out.length >= limit) return out;
  }

  const tier1 = await loadTier1PoolCandidates(false);
  for (const c of tier1) {
    out.push(c);
    if (out.length >= limit) return out;
  }

  if (out.length < limit) {
    const tier3 = await probeTier3OllamaCandidate();
    if (tier3) out.push(tier3);
  }
  return out.slice(0, limit);
}
