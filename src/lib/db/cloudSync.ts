"use client";

import { db } from "@/lib/db/dexie";
import { BackupFileSchema, importAlbetLearnBackup } from "@/lib/db/backup";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  computeLevelFromXp,
  useSettingsStore,
  type GamificationState,
  type PresetId,
  type SettingsConfig,
} from "@/store/useSettingsStore";

const LOCAL_UPDATED_AT_KEY = "albetlearn-local-updated-at-v1";

export interface CloudSyncPayload {
  schemaVersion: number;
  exportedAt: string;
  app: "AlbetLearn.ai";
  data: {
    modules: unknown[];
    nodes: unknown[];
    edges: unknown[];
    flashcards: unknown[];
    quizzes: unknown[];
    studyLogs: unknown[];
    moduleNotes?: unknown[];
    quickCaptures?: unknown[];
    tutorMessages?: unknown[];
    podcastScripts?: unknown[];
  };
  settings?: SettingsConfig & {
    activePreset: PresetId;
    gamification?: GamificationState;
  };
}

export interface CloudSyncResult {
  status: "pushed" | "pulled" | "up_to_date" | "skipped" | "error";
  updatedAt?: string;
  message?: string;
}

export function touchLocalUpdatedAt(timestamp: number = Date.now()): number {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(LOCAL_UPDATED_AT_KEY, String(timestamp));
    } catch {
      // Ignore storage quota errors
    }
  }
  return timestamp;
}

export function getLocalUpdatedAt(): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = window.localStorage.getItem(LOCAL_UPDATED_AT_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

async function buildLocalSnapshot(): Promise<{
  payload: CloudSyncPayload;
  hasLocalData: boolean;
  latestLocalMs: number;
}> {
  await db.open();
  const [
    modules,
    nodes,
    edges,
    flashcards,
    quizzes,
    studyLogs,
    moduleNotes,
    quickCaptures,
    tutorMessages,
    podcastScripts,
  ] = await Promise.all([
    db.modules.toArray(),
    db.nodes.toArray(),
    db.edges.toArray(),
    db.flashcards.toArray(),
    db.quizzes.toArray(),
    db.studyLogs.toArray(),
    db.moduleNotes.toArray(),
    db.quickCaptures.toArray(),
    db.tutorMessages.toArray(),
    db.podcastScripts.toArray(),
  ]);

  const settingsState = useSettingsStore.getState();
  const latestEntityMs = Math.max(
    0,
    ...modules.map((m) => m.updatedAt || m.createdAt || 0),
    ...nodes.map((n) => n.updatedAt || n.createdAt || 0),
    ...flashcards.map((f) => f.updatedAt || f.createdAt || 0),
    ...quizzes.map((q) => q.updatedAt || q.createdAt || 0),
    ...studyLogs.map((l) => l.createdAt || 0),
    ...moduleNotes.map((n) => n.updatedAt || n.createdAt || 0),
    ...quickCaptures.map((c) => c.updatedAt || c.createdAt || 0),
    ...tutorMessages.map((t) => t.createdAt || 0),
    ...podcastScripts.map((p) => p.updatedAt || p.createdAt || 0)
  );

  const storedTouch = getLocalUpdatedAt();
  const latestLocalMs = Math.max(storedTouch, latestEntityMs);
  const hasLocalData =
    modules.length > 0 ||
    studyLogs.length > 0 ||
    moduleNotes.length > 0 ||
    quickCaptures.length > 0 ||
    podcastScripts.length > 0;

  const payload: CloudSyncPayload = {
    schemaVersion: 5,
    exportedAt: new Date(latestLocalMs || Date.now()).toISOString(),
    app: "AlbetLearn.ai",
    data: {
      modules,
      nodes,
      edges,
      flashcards,
      quizzes,
      studyLogs,
      moduleNotes,
      quickCaptures,
      tutorMessages,
      podcastScripts,
    },
    settings: {
      activePreset: settingsState.activePreset,
      gamification: settingsState.gamification,
      learningModes: settingsState.learningModes,
      extraction: settingsState.extraction,
      cognitive: settingsState.cognitive,
      session: settingsState.session,
      appearance: settingsState.appearance,
    },
  };

  return { payload, hasLocalData, latestLocalMs };
}

function applySettingsSnapshot(
  settings?: SettingsConfig & {
    activePreset: PresetId;
    gamification?: GamificationState;
  }
) {
  if (!settings) return;
  useSettingsStore.setState((prev) => ({
    activePreset: settings.activePreset ?? prev.activePreset,
    gamification: settings.gamification
      ? {
          ...prev.gamification,
          ...settings.gamification,
          level: computeLevelFromXp(
            Number(settings.gamification.xp ?? prev.gamification.xp) || 0
          ),
        }
      : prev.gamification,
    learningModes: settings.learningModes
      ? { ...prev.learningModes, ...settings.learningModes }
      : prev.learningModes,
    extraction: settings.extraction
      ? { ...prev.extraction, ...settings.extraction }
      : prev.extraction,
    cognitive: settings.cognitive
      ? { ...prev.cognitive, ...settings.cognitive }
      : prev.cognitive,
    session: settings.session
      ? { ...prev.session, ...settings.session }
      : prev.session,
    appearance: settings.appearance
      ? { ...prev.appearance, ...settings.appearance }
      : prev.appearance,
  }));
}

/**
 * Synchronizes AlbetLearnDB + useSettingsStore with Supabase `user_sync_state`.
 * Compares `updated_at` timestamps so newer data is never overwritten blindly.
 */
export async function syncWithCloud(
  userId: string,
  options?: { forceDirection?: "auto" | "push" | "pull" }
): Promise<CloudSyncResult> {
  const supabase = createSupabaseBrowserClient();
  if (!supabase) {
    return { status: "skipped", message: "Mode offline lokal aktif." };
  }

  const direction = options?.forceDirection ?? "auto";

  try {
    const { payload: localPayload, hasLocalData, latestLocalMs } =
      await buildLocalSnapshot();

    const { data: remoteRow, error: fetchError } = await supabase
      .from("user_sync_state")
      .select("payload, updated_at")
      .eq("user_id", userId)
      .maybeSingle();

    if (fetchError) {
      return {
        status: "error",
        message: "Sinkronisasi cloud belum tersedia. Data tetap aman di perangkat ini.",
      };
    }

    const remoteUpdatedMs = remoteRow?.updated_at
      ? new Date(remoteRow.updated_at as string).getTime()
      : 0;
    const remotePayload = remoteRow?.payload as CloudSyncPayload | undefined;

    const shouldPull =
      direction === "pull" ||
      (direction === "auto" &&
        Boolean(remotePayload) &&
        remoteUpdatedMs > latestLocalMs + 1000);

    if (shouldPull && remotePayload) {
      const validated = BackupFileSchema.safeParse(remotePayload);
      if (!validated.success) {
        return {
          status: "error",
          message: "Format data cloud tidak valid; data lokal tetap dipertahankan.",
        };
      }
      await importAlbetLearnBackup(JSON.stringify(remotePayload));
      applySettingsSnapshot(remotePayload.settings);
      touchLocalUpdatedAt(remoteUpdatedMs || Date.now());
      return {
        status: "pulled",
        updatedAt:
          (remoteRow?.updated_at as string) || new Date().toISOString(),
        message: "Data terbaru dari cloud berhasil disinkronkan.",
      };
    }

    const shouldPush =
      direction === "push" ||
      (direction === "auto" &&
        (hasLocalData || latestLocalMs > 0) &&
        latestLocalMs >= remoteUpdatedMs);

    if (shouldPush) {
      const nowIso = new Date(Math.max(Date.now(), latestLocalMs)).toISOString();
      const { error: upsertError } = await supabase
        .from("user_sync_state")
        .upsert(
          {
            user_id: userId,
            payload: localPayload,
            updated_at: nowIso,
          },
          { onConflict: "user_id" }
        );

      if (upsertError) {
        return {
          status: "error",
          message: "Gagal mengunggah sinkronisasi. Data tetap tersimpan lokal.",
        };
      }

      touchLocalUpdatedAt(new Date(nowIso).getTime());
      return {
        status: "pushed",
        updatedAt: nowIso,
        message: "Progres & pengaturan tersinkronisasi ke cloud.",
      };
    }

    return {
      status: "up_to_date",
      updatedAt:
        (remoteRow?.updated_at as string) ||
        (latestLocalMs ? new Date(latestLocalMs).toISOString() : undefined),
      message: "Data lokal sudah paling baru.",
    };
  } catch {
    return {
      status: "error",
      message: "Koneksi cloud sedang tidak stabil. Data tetap aman di lokal.",
    };
  }
}
