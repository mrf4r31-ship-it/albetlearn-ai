"use client";

import { useEffect } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[AlbetLearn UI Error]", error);
  }, [error]);

  return (
    <div className="flex min-h-dvh w-full items-center justify-center bg-[var(--surface-bg)] px-4 py-12 text-[var(--text-primary)]">
      <div className="bento-card w-full max-w-md space-y-4 p-6 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
          <AlertCircle className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
            Terjadi Gangguan Tampilan
          </h1>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            Data belajarmu tetap aman tersimpan di perangkat ini. Coba muat ulang
            tampilan untuk melanjutkan.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => reset()}
            className="btn-primary text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Coba Lagi</span>
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="btn-secondary text-xs"
          >
            <span>Muat Ulang Halaman</span>
          </button>
        </div>
      </div>
    </div>
  );
}
