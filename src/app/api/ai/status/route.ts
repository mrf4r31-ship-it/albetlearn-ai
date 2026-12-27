import { NextResponse } from "next/server";
import { getAIProviderStatus } from "@/lib/ai/provider";
import { resolveActorQuota } from "@/lib/ai/supabaseGuard";

export const maxDuration = 30;

export async function GET(request: Request) {
  const [providerStatus, quota] = await Promise.all([
    getAIProviderStatus(),
    resolveActorQuota(request),
  ]);

  return NextResponse.json({
    connected: providerStatus.connected,
    modeLabel: providerStatus.modeLabel,
    activeProvider: providerStatus.activeProvider,
    modelId: providerStatus.modelId,
    quotaRemaining: quota.remaining,
    quotaLimit: quota.limit,
    isGuest: quota.isGuest,
    ready: providerStatus.ready,
    engineLabel: providerStatus.engineLabel,
    provider: providerStatus.provider,
    supportsVision: providerStatus.supportsVision,
  });
}
