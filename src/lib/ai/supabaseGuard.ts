import crypto from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const AUTHENTICATED_DAILY_QUOTA = 40;
export const GUEST_DAILY_QUOTA = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface AiActorQuota {
  actorKey: string;
  userId: string | null;
  isGuest: boolean;
  limit: number;
  used: number;
  remaining: number;
  allowed: boolean;
}

// In-memory fallback quota tracker when Supabase is not configured
const memoryUsageBuckets = new Map<string, number[]>();

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function extractClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "local-guest";
}

export function computeAiCacheKey(parts: (string | undefined | null)[]): string {
  const normalized = parts
    .map((p) => (p ?? "").trim())
    .join("||::||");
  return sha256(normalized);
}

export async function resolveActorQuota(request: Request): Promise<AiActorQuota> {
  let userId: string | null = null;

  try {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const { data } = await supabase.auth.getUser();
      userId = data.user?.id ?? null;
    }
  } catch {
    userId = null;
  }

  const isGuest = !userId;
  const limit = isGuest ? GUEST_DAILY_QUOTA : AUTHENTICATED_DAILY_QUOTA;
  const actorKey = userId
    ? `user:${userId}`
    : `guest:${sha256(extractClientIp(request))}`;

  const sinceIso = new Date(Date.now() - DAY_MS).toISOString();
  const admin = createSupabaseAdminClient();

  if (admin) {
    try {
      const result = await Promise.race([
        admin
          .from("ai_usage_logs")
          .select("id", { count: "exact", head: true })
          .eq("actor_key", actorKey)
          .gte("created_at", sinceIso),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
      ]);

      if (result && !result.error && typeof result.count === "number") {
        const used = result.count;
        const remaining = Math.max(0, limit - used);
        return {
          actorKey,
          userId,
          isGuest,
          limit,
          used,
          remaining,
          allowed: remaining > 0,
        };
      }
    } catch {
      // Fall through to memory bucket
    }
  }

  const cutoff = Date.now() - DAY_MS;
  const timestamps = (memoryUsageBuckets.get(actorKey) ?? []).filter(
    (t) => t >= cutoff
  );
  memoryUsageBuckets.set(actorKey, timestamps);

  const used = timestamps.length;
  const remaining = Math.max(0, limit - used);
  return {
    actorKey,
    userId,
    isGuest,
    limit,
    used,
    remaining,
    allowed: remaining > 0,
  };
}

export async function recordAiUsage(params: {
  actor: AiActorQuota;
  endpoint:
    | "ingest"
    | "quiz-gen"
    | "feynman"
    | "explain"
    | "chat"
    | "podcast"
    | "blurting"
    | "essay-grade"
    | "solve-steps";
  engineUsed: string;
}): Promise<number> {
  const { actor, endpoint, engineUsed } = params;
  const admin = createSupabaseAdminClient();

  if (admin) {
    try {
      await admin.from("ai_usage_logs").insert({
        actor_key: actor.actorKey,
        user_id: actor.userId,
        endpoint,
        engine_used: engineUsed,
        created_at: new Date().toISOString(),
      });
      return Math.max(0, actor.remaining - 1);
    } catch {
      // Fall through to memory tracker
    }
  }

  const now = Date.now();
  const cutoff = now - DAY_MS;
  const existing = (memoryUsageBuckets.get(actor.actorKey) ?? []).filter(
    (t) => t >= cutoff
  );
  existing.push(now);
  memoryUsageBuckets.set(actor.actorKey, existing);
  return Math.max(0, actor.limit - existing.length);
}

export async function readAiCache<T>(cacheKey: string): Promise<T | null> {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;

  try {
    const { data, error } = await admin
      .from("ai_cache")
      .select("response_payload")
      .eq("cache_key", cacheKey)
      .maybeSingle();

    if (error || !data?.response_payload) return null;
    return data.response_payload as T;
  } catch {
    return null;
  }
}

export async function writeAiCache(params: {
  cacheKey: string;
  endpoint: string;
  payload: unknown;
}): Promise<void> {
  const admin = createSupabaseAdminClient();
  if (!admin) return;

  try {
    await admin.from("ai_cache").upsert(
      {
        cache_key: params.cacheKey,
        endpoint: params.endpoint,
        response_payload: params.payload,
        created_at: new Date().toISOString(),
      },
      { onConflict: "cache_key" }
    );
  } catch {
    // Cache writes are strictly best-effort
  }
}
