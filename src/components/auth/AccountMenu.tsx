"use client";

import { useEffect, useRef, useState } from "react";
import {
  Cloud,
  CloudOff,
  Compass,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  Maximize2,
  Minimize2,
  Moon,
  MoreHorizontal,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  User as UserIcon,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { useSettingsStore } from "@/store/useSettingsStore";

export interface AccountMenuAiStatus {
  connected: boolean;
  modeLabel: string;
  activeProvider: string;
  quotaRemaining: number;
  quotaLimit: number;
}

interface AccountMenuProps {
  aiStatus?: AccountMenuAiStatus | null;
  zenMode?: boolean;
  onToggleZen?: () => void;
  onOpenSettings?: () => void;
  onOpenLanding?: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "AL";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

/**
 * Compact `⋯` overflow menu for the top bar containing:
 * Mode Zen (Z), Status AI Cloud, Mode Tamu / Akun, Pengaturan, and Halaman Fitur.
 */
export function AccountMenu({
  aiStatus,
  zenMode = false,
  onToggleZen,
  onOpenSettings,
  onOpenLanding,
}: AccountMenuProps) {
  const {
    user,
    profile,
    syncState,
    syncMessage,
    lastSyncedAt,
    openAuthModal,
    signOut,
    syncNow,
  } = useAuth();

  const { appearance, updateAppearance } = useSettingsStore();
  const isLightTheme = appearance.theme === "light";

  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const aiStatusColor = aiStatus?.connected
    ? "var(--status-ok)"
    : "var(--status-warn)";

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        data-testid="topbar-more-btn"
        onClick={() => setMenuOpen((o) => !o)}
        aria-label="Menu lainnya, status AI, akun, dan pengaturan"
        aria-expanded={menuOpen}
        aria-controls="topbar-more-menu"
        title="Menu lainnya (Tema, Zen, AI Cloud, Akun, Pengaturan)"
        className="relative inline-flex h-11 w-11 sm:h-[38px] sm:w-[38px] shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        {aiStatus && (
          <span
            aria-hidden="true"
            className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: aiStatusColor }}
          />
        )}
      </button>

      {menuOpen && (
        <div
          id="topbar-more-menu"
          data-testid="topbar-more-menu"
          className="fixed right-3 top-16 z-50 w-[min(17rem,calc(100vw-1.5rem))] space-y-2.5 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-3 shadow-2xl sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-68"
        >
          {/* Account & Sync Summary */}
          <div className="space-y-2 border-b border-[var(--divider-subtle)] pb-2.5">
            {user && profile ? (
              <div className="flex items-center gap-2.5">
                {profile.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={profile.avatarUrl}
                    alt={profile.fullName}
                    className="h-8 w-8 shrink-0 rounded-lg border border-[var(--border-subtle)] object-cover"
                  />
                ) : (
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-bg)] font-mono text-[11px] font-bold text-white">
                    {getInitials(profile.fullName)}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-bold text-[var(--text-primary)]">
                    {profile.fullName}
                  </div>
                  <div className="truncate text-[10px] text-[var(--text-muted)]">
                    {profile.email}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                  <UserIcon className="h-3.5 w-3.5 text-[var(--highlight)]" />
                  <span>Mode Tamu</span>
                </span>
                <span className="rounded-md bg-[var(--surface-bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                  Offline Lokal
                </span>
              </div>
            )}

            {/* Status AI Cloud */}
            {aiStatus && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface-bg)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
                <span className="inline-flex items-center gap-1.5 truncate">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: aiStatusColor }}
                  />
                  <Sparkles className="h-3 w-3 shrink-0 text-[var(--highlight)]" />
                  <span className="truncate">{aiStatus.modeLabel}</span>
                </span>
                <span className="shrink-0 font-mono text-[10px] text-[var(--text-muted)]">
                  {aiStatus.quotaRemaining}/{aiStatus.quotaLimit}
                </span>
              </div>
            )}

            {user && (
              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                <span className="inline-flex items-center gap-1.5">
                  {syncState === "syncing" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--status-warn)]" />
                  ) : syncState === "synced" ? (
                    <Cloud
                      className="h-3.5 w-3.5"
                      style={{ color: "var(--status-ok)" }}
                    />
                  ) : (
                    <CloudOff className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  )}
                  <span>
                    {syncState === "syncing"
                      ? "Menyinkronkan..."
                      : syncState === "synced"
                      ? "Tersinkronisasi"
                      : "Menunggu sinkronisasi"}
                  </span>
                </span>
                {lastSyncedAt && (
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                    {new Date(lastSyncedAt).toLocaleTimeString("id-ID", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                )}
              </div>
            )}
            {syncMessage && user && (
              <p className="text-[10px] text-[var(--text-muted)]">
                {syncMessage}
              </p>
            )}
          </div>

          {/* Actions */}
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                updateAppearance({ theme: isLightTheme ? "obsidian" : "light" });
              }}
              className="flex min-h-[40px] w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-hover)]"
            >
              <span className="inline-flex items-center gap-2">
                {isLightTheme ? (
                  <Moon className="h-3.5 w-3.5 text-[var(--highlight)]" aria-hidden="true" />
                ) : (
                  <Sun className="h-3.5 w-3.5 text-[var(--highlight)]" aria-hidden="true" />
                )}
                <span>{isLightTheme ? "Mode Gelap" : "Mode Terang"}</span>
              </span>
              <span className="rounded bg-[var(--surface-bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                {isLightTheme ? "Light" : "Dark"}
              </span>
            </button>

            {onToggleZen && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onToggleZen();
                }}
                className="flex min-h-[40px] w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-hover)]"
              >
                <span className="inline-flex items-center gap-2">
                  {zenMode ? (
                    <Minimize2 className="h-3.5 w-3.5 text-[var(--highlight)]" aria-hidden="true" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5 text-[var(--highlight)]" aria-hidden="true" />
                  )}
                  <span>{zenMode ? "Keluar Mode Zen" : "Mode Zen"}</span>
                </span>
                <kbd className="rounded bg-[var(--surface-bg)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                  Z
                </kbd>
              </button>
            )}

            {onOpenSettings && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenSettings();
                }}
                className="flex min-h-[40px] w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-hover)]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--highlight)]" aria-hidden="true" />
                <span>Pengaturan</span>
              </button>
            )}

            {onOpenLanding && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenLanding();
                }}
                className="flex min-h-[40px] w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]"
              >
                <Compass className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                <span>Lihat Halaman Fitur</span>
              </button>
            )}

            <div className="my-1 border-t border-[var(--divider-subtle)]" />

            {user ? (
              <>
                <button
                  type="button"
                  disabled={syncState === "syncing"}
                  onClick={() => void syncNow("auto")}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      syncState === "syncing" ? "animate-spin" : ""
                    }`}
                  />
                  <span>Sinkronkan Sekarang</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    openAuthModal("set_password");
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-hover)]"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>Atur Password</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void signOut();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-rose-400 transition-colors hover:bg-rose-500/12"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Keluar Akun</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  openAuthModal("login");
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-bg)] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[var(--accent-hover)]"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Masuk / Daftar Akun</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
