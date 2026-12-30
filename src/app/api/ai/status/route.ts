import { NextResponse } from "next/server";
import { getAIProviderStatus } from "@/lib/ai/provider";
import { resolveActorQuota } from "@/lib/ai/supabaseGuard";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 30;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
  Pragma: "no-cache",
};

export async function GET(request: Request) {
  try {
    const [providerStatus, quota] = await Promise.all([
      getAIProviderStatus(),
      resolveActorQuota(request),
    ]);

    return NextResponse.json(
      {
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
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch {
    return NextResponse.json(
      {
        connected: false,
        modeLabel: "Mode Offline",
        activeProvider: "offline",
        modelId: null,
        quotaRemaining: 0,
        quotaLimit: 0,
        isGuest: true,
        ready: false,
        engineLabel: "Offline Fallback",
        provider: "offline",
        supportsVision: false,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }
}
