"use client";

import { useEffect, useRef, useState } from "react";
import {
  Cloud,
  CloudOff,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  User as UserIcon,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "AL";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function AccountMenu() {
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

  if (!user || !profile) {
    return (
      <button
        type="button"
        onClick={() => openAuthModal("login")}
        aria-label="Masuk atau status Mode Tamu"
        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
      >
        <UserIcon className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Mode Tamu</span>
        <LogIn className="h-3 w-3 opacity-70 sm:hidden" />
      </button>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setMenuOpen((o) => !o)}
        aria-label="Menu akun pengguna"
        aria-expanded={menuOpen}
        className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-panel)] px-2 py-1 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-hover)]"
      >
        {profile.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={profile.avatarUrl}
            alt={profile.fullName}
            className="h-6 w-6 rounded-md object-cover border border-[var(--border-subtle)]"
          />
        ) : (
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--accent-bg)] font-mono text-[10px] font-bold text-[var(--accent-fg)]">
            {getInitials(profile.fullName)}
          </span>
        )}
        <span className="hidden sm:inline max-w-[110px] truncate">
          {profile.fullName}
        </span>
        <span
          className="h-2 w-2 rounded-full shrink-0"
          title={
            syncState === "synced"
              ? "Tersinkronisasi"
              : syncState === "syncing"
                ? "Menyinkronkan..."
                : "Offline"
          }
          style={{
            backgroundColor:
              syncState === "synced"
                ? "var(--status-ok)"
                : syncState === "syncing"
                  ? "var(--status-warn)"
                  : "var(--text-muted)",
          }}
        />
      </button>

      {menuOpen && (
        <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-panel)] p-3 shadow-2xl z-50 space-y-2.5">
          <div className="border-b border-[var(--border-subtle)] pb-2.5">
            <div className="truncate text-xs font-bold text-[var(--text-primary)]">
              {profile.fullName}
            </div>
            <div className="truncate font-mono text-[10px] text-[var(--text-muted)]">
              {profile.email}
            </div>
            <div className="mt-2 flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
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
              <span className="font-semibold">
                {syncState === "syncing"
                  ? "Menyinkronkan..."
                  : syncState === "synced"
                    ? "Tersinkronisasi"
                    : "Menunggu sinkronisasi"}
              </span>
            </div>
            {lastSyncedAt && (
              <div className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                Terakhir:{" "}
                {new Date(lastSyncedAt).toLocaleTimeString("id-ID", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </div>
            )}
            {syncMessage && (
              <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                {syncMessage}
              </p>
            )}
          </div>

          <div className="space-y-1">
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
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold text-[#ef4444] transition-colors hover:bg-[rgba(239,68,68,0.12)]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
